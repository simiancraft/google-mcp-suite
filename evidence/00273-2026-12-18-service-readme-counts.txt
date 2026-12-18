Head 10c097e6b75d84905530e06e323fea8d54f04834
Negative control in a detached copy of the head
git show HEAD^:src/docs/README.md > src/docs/README.md
bun test src/suite/counts.test.ts
bun test v1.4.4 (38afee6c8)

src/suite/counts.test.ts:
(pass) front-door operation counts > README totals match the registries [0.03ms]
(pass) front-door operation counts > every count beside a CAPABILITIES.md link matches its registry [0.19ms]
(pass) front-door operation counts > ADOPTING totals and per-service counts match the registries [0.02ms]
(pass) service README operation counts > gmail capabilities match the registry count [0.07ms]
(pass) service README operation counts > calendar capabilities match the registry count [0.02ms]
(pass) service README operation counts > drive capabilities match the registry count
(pass) service README operation counts > sheets capabilities match the registry count
59 | describe('service README operation counts', () => {
60 |   for (const [service, count] of Object.entries(counts)) {
61 |     it(`${service} capabilities match the registry count`, () => {
62 |       const markdown = readFileSync(join(root, 'src', service, 'README.md'), 'utf8');
63 |       const summary = markdown.match(/^## Capabilities\s+(\d+) operations\b/m);
64 |       expect(summary?.[1]).toBe(String(count));
                                ^
error: expect(received).toBe(expected)

Expected: "35"
Received: "9"

(fail) service README operation counts > docs capabilities match the registry count [0.12ms]

 7 pass
 1 fail
 27 expect() calls
Ran 8 tests across 1 file. [65.00ms]
Exit 1 (expected). Absolute stack path omitted.

Unmodified head
src/gmail/README.md:67 operations across threads, messages, drafts, labels, filters, and account
src/calendar/README.md:31 operations across events, calendars, the user's calendar list, sharing,
src/drive/README.md:35 operations: the toolset's search, listing, metadata, permissions read,
src/sheets/README.md:76 operations across spreadsheets, values, developer metadata, sheets, and
src/docs/README.md:35 operations cover document reads and creation (`get_document`,
bun test src/suite/counts.test.ts
bun test v1.4.4 (38afee6c8)

src/suite/counts.test.ts:
(pass) front-door operation counts > README totals match the registries [0.03ms]
(pass) front-door operation counts > every count beside a CAPABILITIES.md link matches its registry [0.18ms]
(pass) front-door operation counts > ADOPTING totals and per-service counts match the registries [0.02ms]
(pass) service README operation counts > gmail capabilities match the registry count [0.04ms]
(pass) service README operation counts > calendar capabilities match the registry count [0.02ms]
(pass) service README operation counts > drive capabilities match the registry count
(pass) service README operation counts > sheets capabilities match the registry count
(pass) service README operation counts > docs capabilities match the registry count

 8 pass
 0 fail
 27 expect() calls
Ran 8 tests across 1 file. [59.00ms]
Exit 0
bun test --coverage --coverage-reporter=lcov
Excerpt showing service checks and suite totals
bun test v1.4.4 (38afee6c8)
(pass) service README operation counts > gmail capabilities match the registry count [0.05ms]
(pass) service README operation counts > calendar capabilities match the registry count [0.01ms]
(pass) service README operation counts > drive capabilities match the registry count
(pass) service README operation counts > sheets capabilities match the registry count
(pass) service README operation counts > docs capabilities match the registry count

 1221 pass
 0 fail
 19459 expect() calls
Ran 1221 tests across 318 files. [3.05s]
Exit 0
