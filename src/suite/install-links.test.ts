import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pkg from '../../package.json' with { type: 'json' };
import { services } from './dispatch.js';

// The README's install links are written by hand; each must launch the
// front-door bin for one service, the way a registry client does.
const readme = readFileSync(join(import.meta.dir, '../../README.md'), 'utf8');

const launch = (service: string) => ({ command: 'npx', args: ['-y', pkg.name, service] });
const query = (value: unknown) => encodeURIComponent(JSON.stringify(value));

describe('README install links', () => {
  for (const service of services) {
    const name = `google-mcp-${service}`;

    test(`VS Code installs ${service} and prompts for the account`, () => {
      const config = {
        ...launch(service),
        env: { GOOGLE_MCP_ACCOUNT: '${input:google_mcp_account}' },
      };
      const inputs = [
        {
          type: 'promptString',
          id: 'google_mcp_account',
          description: 'Google account label given to google-mcp-doctor auth',
        },
      ];
      expect(readme).toContain(
        `(https://vscode.dev/redirect/mcp/install?name=${name}&config=${query(config)}&inputs=${query(inputs)})`,
      );
    });

    test(`Cursor installs ${service} with a placeholder account`, () => {
      const config = { ...launch(service), env: { GOOGLE_MCP_ACCOUNT: 'you@example.com' } };
      expect(readme).toContain(
        `(https://cursor.com/install-mcp?name=${name}&config=${encodeURIComponent(btoa(JSON.stringify(config)))})`,
      );
    });
  }

  test('there is one pair of links per service and no others', () => {
    expect(readme.match(/vscode\.dev\/redirect\/mcp\/install\?/g)).toHaveLength(services.length);
    expect(readme.match(/cursor\.com\/install-mcp\?/g)).toHaveLength(services.length);
  });
});
