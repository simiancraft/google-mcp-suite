import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderCounts } from '../lib/capabilities.js';
import { counts, documents, operationCounts } from './counts.js';
import { services } from './dispatch.js';

const root = join(import.meta.dir, '../..');
const read = (document: string) => readFileSync(join(root, document), 'utf8');
/** The document as a reader sees it: the count markers are HTML comments, so they do not render. */
const visible = (document: string) => read(document).replace(/<!-- count:[\w.]+ -->/g, '');

const operations = (service: string) => counts[`${service}.operations`];
const total = counts['suite.operations'];

describe('operationCounts', () => {
  it('counts tools, methods, and their sum per service, and every operation for the suite', () => {
    const one = {};
    expect(
      operationCounts({
        alpha: { tools: { a: one }, methods: { b: one, c: one } },
        beta: { tools: {}, methods: { d: one } },
      }),
    ).toEqual({
      'alpha.tools': 1,
      'alpha.methods': 2,
      'alpha.operations': 3,
      'beta.tools': 0,
      'beta.methods': 1,
      'beta.operations': 1,
      'suite.operations': 4,
    });
  });

  it('counts every dispatchable service', () => {
    expect(Object.keys(counts).sort()).toEqual(
      [
        'suite.operations',
        ...services.flatMap((service) => [
          `${service}.tools`,
          `${service}.methods`,
          `${service}.operations`,
        ]),
      ].sort(),
    );
  });
});

// `bun run capabilities` writes these; a failure here means it was not rerun
// after a registry changed.
describe('marked operation counts', () => {
  for (const document of documents) {
    it(`${document} matches the registries`, () => {
      const markdown = read(document);
      expect(markdown).toContain('<!-- count:');
      expect(renderCounts(markdown, counts)).toBe(markdown);
    });

    // A line that begins with `<!--` is an HTML block: it drops out of its
    // paragraph, and the Markdown on it prints raw.
    it(`${document} opens no line with a marker`, () => {
      expect(read(document)).not.toMatch(/^\s*<!-- count:/m);
    });
  }
});

describe('front-door operation counts', () => {
  const readme = visible('README.md');
  const adopting = visible('ADOPTING.md');

  it('README totals match the registries', () => {
    expect(readme).toContain(`${total} self-describing operations`);
    expect(readme).toContain(`<strong>${total} operations</strong> ship today`);
  });

  it('every count beside a CAPABILITIES.md link matches its registry', () => {
    const links = [
      ...readme.matchAll(/href="\.\/src\/(\w+)\/CAPABILITIES\.md">(\d+)<\/a>/g),
      ...readme.matchAll(/\[(\d+)(?: operations)?\]\(\.\/src\/(\w+)\/CAPABILITIES\.md\)/g),
    ];
    expect(links.length).toBeGreaterThan(0);
    for (const match of links) {
      const [, first, second] = match;
      const [service, count] = /^\d+$/.test(first as string)
        ? [second as string, Number(first)]
        : [first as string, Number(second)];
      expect({ service, count }).toEqual({ service, count: operations(service) as number });
    }
  });

  it('ADOPTING totals and per-service counts match the registries', () => {
    expect(adopting).toContain(`[${total} operations]`);
    expect(adopting).toContain(
      `Gmail (${operations('gmail')}), Calendar (${operations('calendar')}), Drive (${operations('drive')}), Sheets (${operations('sheets')}), and Docs (${operations('docs')})`,
    );
  });
});

describe('service README operation counts', () => {
  for (const service of services) {
    it(`${service} capabilities match the registry count`, () => {
      const summary = visible(`src/${service}/README.md`).match(
        /^## Capabilities\s+(\d+) operations\b/m,
      );
      expect(summary?.[1]).toBe(String(operations(service)));
    });
  }
});
