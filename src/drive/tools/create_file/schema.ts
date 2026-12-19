import { z } from 'zod';
import { File } from '../../entities/File.js';

export const schema = {
  input: z
    .strictObject({
      title: z.string().describe('The title of the file.'),
      pregeneratedId: z
        .string()
        .optional()
        .describe(
          'Drive-generated ID for a blob or folder. Uploads require disableConversionToGoogleType to be true.',
        ),
      inheritedPermissionsDisabled: z
        .boolean()
        .optional()
        .describe('Set true to restrict the new folder to users with direct permissions.'),
      addAppProperties: z
        .array(File.shape.appProperties.unwrap().element.strict())
        .optional()
        .describe(
          'Properties to add to the file. Omit the value for a tag. Do not store secrets or personal data.',
        ),
      contentMimeType: z
        .string()
        .optional()
        .describe(
          'MIME type of the content being uploaded; required when providing content. ' +
            'Google-native types (e.g. application/vnd.google-apps.document) can be created ' +
            'without content.',
        ),
      textContent: z
        .string()
        .optional()
        .describe('UTF-8 text content to upload; cannot be set with base64Content.'),
      base64Content: z
        .string()
        .optional()
        .describe('Base64-encoded content for non-UTF8 data; cannot be set with textContent.'),
      parentId: z.string().optional().describe('Parent folder ID for the file.'),
      disableConversionToGoogleType: z
        .boolean()
        .optional()
        .describe(
          'Set true to retain the content MIME type instead of converting to a Google format ' +
            '(text/plain converts to Google Docs, text/csv to Google Sheets).',
        ),
    })
    .refine((args) => args.textContent === undefined || args.base64Content === undefined, {
      message: 'textContent and base64Content cannot both be set.',
      path: ['base64Content'],
    })
    .refine(
      (args) =>
        args.contentMimeType !== undefined ||
        (args.textContent === undefined && args.base64Content === undefined),
      {
        message: 'contentMimeType is required when providing content.',
        path: ['contentMimeType'],
      },
    )
    .refine(
      (args) =>
        args.pregeneratedId === undefined ||
        args.disableConversionToGoogleType === true ||
        (args.textContent === undefined && args.base64Content === undefined),
      {
        message: 'Uploads with pregeneratedId require disableConversionToGoogleType to be true.',
        path: ['disableConversionToGoogleType'],
      },
    )
    .refine(
      (args) =>
        args.pregeneratedId === undefined ||
        !args.contentMimeType?.startsWith('application/vnd.google-apps.') ||
        args.contentMimeType === 'application/vnd.google-apps.folder',
      {
        message: 'Native Google Workspace documents do not support pregeneratedId.',
        path: ['pregeneratedId'],
      },
    ),
  output: File,
};
