import { methods as calendarMethods } from '../calendar/methods/registry.js';
import { tools as calendarTools } from '../calendar/tools/registry.js';
import { methods as docsMethods } from '../docs/methods/registry.js';
import { tools as docsTools } from '../docs/tools/registry.js';
import { methods as driveMethods } from '../drive/methods/registry.js';
import { tools as driveTools } from '../drive/tools/registry.js';
import { methods as gmailMethods } from '../gmail/methods/registry.js';
import { tools as gmailTools } from '../gmail/tools/registry.js';
import { methods as sheetsMethods } from '../sheets/methods/registry.js';
import { tools as sheetsTools } from '../sheets/tools/registry.js';
import { methods as slidesMethods } from '../slides/methods/registry.js';
import { tools as slidesTools } from '../slides/tools/registry.js';
import type { services } from './dispatch.js';

/** One service's two registries, as far as counting needs them. */
type Registries = { tools: Record<string, unknown>; methods: Record<string, unknown> };

/**
 * The registries behind every marked count. Keyed by the dispatchable services,
 * so a service added to `dispatch.ts` does not compile until it is counted here.
 */
const registries: Record<(typeof services)[number], Registries> = {
  gmail: { tools: gmailTools, methods: gmailMethods },
  calendar: { tools: calendarTools, methods: calendarMethods },
  drive: { tools: driveTools, methods: driveMethods },
  docs: { tools: docsTools, methods: docsMethods },
  sheets: { tools: sheetsTools, methods: sheetsMethods },
  slides: { tools: slidesTools, methods: slidesMethods },
};

/**
 * The count behind each marker key: `<service>.tools`, `<service>.methods`,
 * and `<service>.operations` (their sum) per service, plus `suite.operations`
 * (every service's operations).
 */
export function operationCounts(byService: Record<string, Registries>): Record<string, number> {
  const counts: Record<string, number> = {};
  let suite = 0;
  for (const [service, { tools, methods }] of Object.entries(byService)) {
    const toolCount = Object.keys(tools).length;
    const methodCount = Object.keys(methods).length;
    counts[`${service}.tools`] = toolCount;
    counts[`${service}.methods`] = methodCount;
    counts[`${service}.operations`] = toolCount + methodCount;
    suite += toolCount + methodCount;
  }
  counts['suite.operations'] = suite;
  return counts;
}

/** The live counts `bun run capabilities` writes into the marked documents. */
export const counts = operationCounts(registries);

/**
 * Every document that carries marked counts, relative to the package root: the
 * two front-door documents, then each service's README and COVERAGE.
 */
export const documents = [
  'README.md',
  'ADOPTING.md',
  ...Object.keys(registries).flatMap((service) => [
    `src/${service}/README.md`,
    `src/${service}/COVERAGE.md`,
  ]),
];
