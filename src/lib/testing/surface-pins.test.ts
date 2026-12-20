import { describe, expect, it } from 'bun:test';
import { z } from 'zod';
import { type AnyOperation, operation } from '../operation.js';
import { nonStrictObjectPaths, openInputDrift, openInputPaths } from './surface-pins.js';

const inputSchema = (input: z.ZodType) => z.toJSONSchema(input, { io: 'input' });

describe('nonStrictObjectPaths', () => {
  it('names every loose object node, at any depth', () => {
    const loose = inputSchema(
      z.strictObject({ criteria: z.object({ nested: z.object({ a: z.string() }) }) }),
    );
    expect(nonStrictObjectPaths(loose, 'op')).toEqual([
      'op.properties.criteria',
      'op.properties.criteria.properties.nested',
    ]);
  });

  it('returns nothing for a strict tree', () => {
    const strict = inputSchema(z.strictObject({ criteria: z.strictObject({ a: z.string() }) }));
    expect(nonStrictObjectPaths(strict, 'op')).toEqual([]);
  });

  it('names an object node that has no properties', () => {
    const struct = inputSchema(z.strictObject({ request: z.record(z.string(), z.unknown()) }));
    expect(nonStrictObjectPaths(struct, 'op')).toEqual(['op.properties.request']);
    expect(nonStrictObjectPaths({ type: 'object' }, 'op')).toEqual(['op']);
    expect(nonStrictObjectPaths({ type: 'object', additionalProperties: true }, 'op')).toEqual([
      'op',
    ]);
  });

  it('names a typed map, whose values are constrained but whose keys are not', () => {
    const map = inputSchema(z.strictObject({ labels: z.record(z.string(), z.string()) }));
    expect(nonStrictObjectPaths(map, 'op')).toEqual(['op.properties.labels']);
  });

  it('names open objects inside arrays, at any nesting', () => {
    const nested = inputSchema(
      z.strictObject({
        requests: z.array(z.record(z.string(), z.unknown())),
        groups: z.array(z.strictObject({ rows: z.array(z.array(z.object({ a: z.string() }))) })),
      }),
    );
    expect(nonStrictObjectPaths(nested, 'op')).toEqual([
      'op.properties.requests.items',
      'op.properties.groups.items.properties.rows.items.items',
    ]);
  });

  it('keeps walking below an open node', () => {
    const below = inputSchema(
      z.strictObject({
        byId: z.record(z.string(), z.object({ inner: z.record(z.string(), z.string()) })),
        strictById: z.record(z.string(), z.strictObject({ a: z.string() })),
      }),
    );
    expect(nonStrictObjectPaths(below, 'op')).toEqual([
      'op.properties.byId',
      'op.properties.byId.additionalProperties',
      'op.properties.byId.additionalProperties.properties.inner',
      'op.properties.strictById',
    ]);
  });
});

/** A fixture operation: only its input schema matters to the walk. */
const fixture = (input: z.ZodObject): AnyOperation<unknown> =>
  operation({
    description: 'A fixture.',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    source: 'https://example.com/fixture',
    schema: { input, output: z.object({}) },
    handler: async (_client: unknown, _args: Record<string, unknown>) => ({}),
  });

const struct = z.record(z.string(), z.unknown());

// The Sheets raw edit as #238 rules it: a strict wrapper and writeControl
// around request items forwarded as open Structs.
const updateSpreadsheet = z.strictObject({
  spreadsheetId: z.string(),
  requests: z.array(struct),
  writeControl: z.strictObject({ requiredRevisionId: z.string().optional() }).optional(),
});
const requestItems = 'update_spreadsheet.properties.requests.items';

describe('openInputPaths', () => {
  it('walks every operation of a surface and roots each path at its wire name, sorted', () => {
    const surface = {
      update_spreadsheet: fixture(updateSpreadsheet),
      patch_event: fixture(
        z.strictObject({
          extendedProperties: z.strictObject({
            shared: z.record(z.string(), z.string()),
            private: z.record(z.string(), z.string()),
          }),
        }),
      ),
      get_values: fixture(z.strictObject({ range: z.string() })),
    };
    expect(openInputPaths(surface)).toEqual([
      'patch_event.properties.extendedProperties.properties.private',
      'patch_event.properties.extendedProperties.properties.shared',
      requestItems,
    ]);
  });

  it('finds nothing on a strict surface', () => {
    expect(openInputPaths({ get_values: fixture(z.strictObject({ range: z.string() })) })).toEqual(
      [],
    );
  });
});

describe('openInputDrift', () => {
  const observed = openInputPaths({ update_spreadsheet: fixture(updateSpreadsheet) });

  it('passes on an exact match', () => {
    expect(observed).toEqual([requestItems]);
    expect(openInputDrift(observed, [requestItems])).toEqual({ unlisted: [], stale: [] });
    expect(openInputDrift([], [])).toEqual({ unlisted: [], stale: [] });
  });

  it('reports an open object with no entry', () => {
    expect(openInputDrift(observed, [])).toEqual({ unlisted: [requestItems], stale: [] });
  });

  it('reports an entry no open object answers to', () => {
    const tightened = openInputPaths({
      update_spreadsheet: fixture(updateSpreadsheet.extend({ requests: z.array(z.string()) })),
    });
    expect(openInputDrift(tightened, [requestItems])).toEqual({
      unlisted: [],
      stale: [requestItems],
    });
  });

  it('reports a mislocated entry from both sides', () => {
    const mislocated = 'update_spreadsheet.properties.requests';
    expect(openInputDrift(observed, [mislocated])).toEqual({
      unlisted: [requestItems],
      stale: [mislocated],
    });
  });

  it('does not let the listed field cover a loose sibling', () => {
    const looseSibling = openInputPaths({
      update_spreadsheet: fixture(
        updateSpreadsheet.extend({ writeControl: z.object({ requiredRevisionId: z.string() }) }),
      ),
    });
    expect(openInputDrift(looseSibling, [requestItems])).toEqual({
      unlisted: ['update_spreadsheet.properties.writeControl'],
      stale: [],
    });
  });

  it('does not let the listed field cover a loose wrapper', () => {
    const looseWrapper = openInputPaths({
      update_spreadsheet: fixture(z.object(updateSpreadsheet.shape)),
    });
    expect(openInputDrift(looseWrapper, [requestItems])).toEqual({
      unlisted: ['update_spreadsheet'],
      stale: [],
    });
  });
});
