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

// VS Code remembers a prompted input's answer by its ID, per profile or workspace,
// and fills it into every entry naming that ID, so each service prompts under its own.
const inputId = (service: string) => `google_mcp_${service}_account`;

describe('README install links', () => {
  for (const service of services) {
    const name = `google-mcp-${service}`;

    test(`VS Code installs ${service} and prompts for the account`, () => {
      const config = {
        ...launch(service),
        env: { GOOGLE_MCP_ACCOUNT: `\${input:${inputId(service)}}` },
      };
      const inputs = [
        {
          type: 'promptString',
          id: inputId(service),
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

  test('every VS Code link prompts under an input ID no other link uses', () => {
    const links = readme.matchAll(/\(https:\/\/vscode\.dev\/redirect\/mcp\/install\?([^)\s]+)\)/g);
    const ids = [...links].flatMap(([, search]) => {
      const inputs: { id: string }[] = JSON.parse(
        new URLSearchParams(search).get('inputs') ?? '[]',
      );
      return inputs.map(({ id }) => id);
    });
    expect(ids).toHaveLength(services.length);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
