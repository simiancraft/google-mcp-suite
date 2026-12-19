import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderCounts } from '../lib/capabilities.js';
import { counts, documents, operationCounts } from './counts.js';
import { services } from './dispatch.js';

const root = join(import.meta.dir, '../..');
const read = (document: string) => readFileSync(join(root, document), 'utf8');

type Counts = Record<string, number>;
/** One rendering of the documents: the counts, and each document as a reader sees it. */
type Rendering = { counts: Counts; visible: (document: string) => string };

/** The count markers are HTML comments, so they do not render. */
const unmarked = (markdown: string) => markdown.replace(/<!-- count:[\w.]+ -->/g, '');

/** The committed documents, against the live registries. */
const committed: Rendering = { counts, visible: (document) => unmarked(read(document)) };

/** The documents as `bun run capabilities` would rewrite them from `from`. */
const regenerated = (from: Counts): Rendering => ({
  counts: from,
  visible: (document) => unmarked(renderCounts(read(document), from)),
});

/** The counts after one more entry lands in one of a service's registries. */
const grown = (service: string, registry: 'tools' | 'methods'): Counts => {
  const more = { ...counts };
  for (const key of [`${service}.${registry}`, `${service}.operations`, 'suite.operations']) {
    more[key] = (more[key] as number) + 1;
  }
  return more;
};

// The assertions on the text a reader sees. Each takes a rendering, so the
// same checks run on the committed documents and on the documents a grown
// registry would regenerate.

function expectReadmeTotals({ counts, visible }: Rendering) {
  const total = counts['suite.operations'];
  const readme = visible('README.md');
  expect(readme).toContain(`${total} self-describing operations`);
  expect(readme).toContain(`<strong>${total} operations</strong> ship today`);
}

function expectCapabilitiesLinkCounts({ counts, visible }: Rendering) {
  const readme = visible('README.md');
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
    expect({ service, count }).toEqual({
      service,
      count: counts[`${service}.operations`] as number,
    });
  }
}

function expectAdoptingCounts({ counts, visible }: Rendering) {
  const operations = (service: string) => counts[`${service}.operations`];
  const adopting = visible('ADOPTING.md');
  expect(adopting).toContain(`[${counts['suite.operations']} operations]`);
  expect(adopting).toContain(
    `Gmail (${operations('gmail')}), Calendar (${operations('calendar')}), Drive (${operations('drive')}), Sheets (${operations('sheets')}), and Docs (${operations('docs')})`,
  );
}

function expectServiceReadmeCount({ counts, visible }: Rendering, service: string) {
  const summary = visible(`src/${service}/README.md`).match(
    /^## Capabilities\s+(\d+) operations\b/m,
  );
  expect(summary?.[1]).toBe(String(counts[`${service}.operations`]));
}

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
  it('README totals match the registries', () => {
    expectReadmeTotals(committed);
  });

  it('every count beside a CAPABILITIES.md link matches its registry', () => {
    expectCapabilitiesLinkCounts(committed);
  });

  it('ADOPTING totals and per-service counts match the registries', () => {
    expectAdoptingCounts(committed);
  });
});

describe('service README operation counts', () => {
  for (const service of services) {
    it(`${service} capabilities match the registry count`, () => {
      expectServiceReadmeCount(committed, service);
    });
  }
});

// Regeneration alone must carry every checked count. A count marked with the
// wrong key passes above while the two keys happen to be equal (a service with
// no tools has as many methods as operations) and goes wrong the day they part.
describe('counts regenerated for a grown registry', () => {
  for (const service of services) {
    for (const registry of ['tools', 'methods'] as const) {
      it(`one more entry in ${service} ${registry} leaves every checked count right`, () => {
        const after = regenerated(grown(service, registry));
        expectReadmeTotals(after);
        expectCapabilitiesLinkCounts(after);
        expectAdoptingCounts(after);
        for (const each of services) expectServiceReadmeCount(after, each);
      });
    }
  }
});
