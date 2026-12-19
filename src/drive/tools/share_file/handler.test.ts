import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { share_file } from './index.js';
import { schema } from './schema.js';

const params = { fileId: 'F', supportsAllDrives: true };
const list = [
  'list',
  { ...params, fields: 'nextPageToken,permissions(id,type,emailAddress,role)' },
];
const email = { fileId: 'F', emailAddress: 'person@example.org', role: 'reader' } as const;
const link = { fileId: 'F', permissionId: 'anyoneWithLink', role: 'commenter' } as const;
const expirationTime = '2030-01-01T10:00:00+01:00';
const url = 'https://drive.google.com/open?id=F';

function fakeDrive(grant?: drive_v3.Schema$Permission, webViewLink: string | null = url) {
  const calls: unknown[] = [];
  const call =
    (name: string, data: unknown = {}) =>
    async (input: unknown) => {
      calls.push([name, input]);
      return { data };
    };
  const drive = {
    files: { get: call('get', { webViewLink }) },
    permissions: {
      list: async (input: drive_v3.Params$Resource$Permissions$List) =>
        call(
          'list',
          grant && !input.pageToken
            ? {
                permissions: [{ type: 'user', emailAddress: 'other@example.org' }],
                nextPageToken: 'next',
              }
            : { permissions: grant ? [grant] : [] },
        )(input),
      create: call('create'),
      update: call('update'),
    },
  } as unknown as drive_v3.Drive;
  return { drive, calls };
}

describe('share_file', () => {
  it('transcribes the GA source and hints', () => {
    expect(share_file.source).toBe(
      'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/share_file',
    );
    expect(share_file.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });
    expect(schema.input.safeParse({ ...email, role: 'owner' }).success).toBe(false);
    expect(schema.input.safeParse({ ...link, permissionId: 'other' }).success).toBe(false);
  });
  for (const [type, emailAddress, expiry] of [
    ['user', email.emailAddress, { expirationTime }],
    ['group', 'team@googlegroups.com', {}],
  ] as const) {
    it(`notifies a new ${type}`, async () => {
      const { drive, calls } = fakeDrive();
      const result = await handler(
        drive,
        schema.input.parse({ ...email, emailAddress, ...expiry }),
      );
      expect(calls).toStrictEqual([
        list,
        [
          'create',
          {
            ...params,
            sendNotificationEmail: true,
            requestBody: { type, emailAddress, role: 'reader', ...expiry },
          },
        ],
      ]);
      expect(schema.output.parse(result)).toEqual({});
    });
  }
  it('returns a browser link without enabling discovery or sending email', async () => {
    const { drive, calls } = fakeDrive();
    const result = await handler(drive, schema.input.parse(link));
    expect(calls).toStrictEqual([
      ['get', { ...params, fields: 'webViewLink' }],
      list,
      [
        'create',
        {
          ...params,
          requestBody: { type: 'anyone', role: 'commenter', allowFileDiscovery: false },
        },
      ],
    ]);
    expect(schema.output.parse(result)).toEqual({ shareableLink: url });
  });
  it('upgrades an existing public grant on a later page', async () => {
    const { drive, calls } = fakeDrive({ type: 'anyone', role: 'reader', id: 'P' });
    expect(schema.output.parse(await handler(drive, link))).toEqual({ shareableLink: url });
    expect(calls).toStrictEqual([
      ['get', { ...params, fields: 'webViewLink' }],
      list,
      [
        'list',
        {
          ...params,
          fields: 'nextPageToken,permissions(id,type,emailAddress,role)',
          pageToken: 'next',
        },
      ],
      ['update', { ...params, permissionId: 'P', requestBody: { role: 'commenter' } }],
    ]);
  });
  it('upgrades an existing email grant and sets expiration in one update', async () => {
    const { drive, calls } = fakeDrive({
      type: 'user',
      emailAddress: email.emailAddress,
      role: 'reader',
      id: 'P',
    });
    const input = schema.input.parse({ ...email, role: 'commenter', expirationTime });
    expect(schema.output.parse(await handler(drive, input))).toEqual({});
    expect(calls).toStrictEqual([
      list,
      [
        'list',
        {
          ...params,
          fields: 'nextPageToken,permissions(id,type,emailAddress,role)',
          pageToken: 'next',
        },
      ],
      [
        'update',
        { ...params, permissionId: 'P', requestBody: { role: 'commenter', expirationTime } },
      ],
    ]);
  });
  for (const role of ['reader', 'writer']) {
    it(`preserves the existing ${role} grant when a reader request sets expiration`, async () => {
      const { drive, calls } = fakeDrive({
        emailAddress: email.emailAddress.toUpperCase(),
        role,
        id: 'P',
      });
      await handler(drive, email);
      expect(calls).toHaveLength(2);
      const result = await handler(drive, { ...email, expirationTime });
      expect(schema.output.parse(result)).toEqual({});
      expect(calls).toHaveLength(5);
      expect(calls.at(-1)).toStrictEqual([
        'update',
        { ...params, permissionId: 'P', requestBody: { role, expirationTime } },
      ]);
    });
  }
  it('rejects invalid recipients and expiring public links before calling Drive', async () => {
    const { drive, calls } = fakeDrive();
    await expect(
      handler(drive, { fileId: 'F', role: 'reader', chatSpaceId: 'spaces/S' }),
    ).rejects.toThrow('Drive REST v3 Permission has no Chat space grantee');
    await expect(handler(drive, { fileId: 'F', role: 'reader' })).rejects.toThrow('exactly one');
    await expect(handler(drive, { ...email, ...link })).rejects.toThrow('exactly one');
    await expect(handler(drive, { ...link, expirationTime })).rejects.toThrow('cannot expire');
    expect(calls).toEqual([]);
  });
  it('fails before writing if link or grant metadata is missing', async () => {
    const missing = fakeDrive(undefined, null);
    await expect(handler(missing.drive, link)).rejects.toThrow('webViewLink');
    expect(missing.calls).toHaveLength(1);
    const incomplete = fakeDrive({ emailAddress: email.emailAddress });
    await expect(handler(incomplete.drive, email)).rejects.toThrow('existing Drive permission');
    expect(incomplete.calls).toHaveLength(2);
  });
});
