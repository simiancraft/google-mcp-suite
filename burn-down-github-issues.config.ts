/**
 * Repository config for the burn-down-github-issues skill
 * (https://github.com/simiancraft/simiancraft-skills), which works this repository's issues through
 * draft pull requests. Everything true of this repository lives here. Run from the repo root:
 *
 *   bun run <skill-dir>/loop.ts --dry-run
 */
export default {
  /** main-protection requires this check; Release and Codecov's statuses are not required. */
  requiredChecks: ['Lint, Typecheck, Build, Test'],

  /** Installed apps that open a check suite on every push and run nothing in it (queued, zero runs, on #117). */
  idleCheckSuiteApps: ['expo', 'simiancraft-banana-bot', 'claude'],

  /** The backlog reaches back to June 2026; every open issue is in scope. */
  ageDays: 3650,
  maxPoints: 3,
  concurrency: 2,

  seats: {
    appraiser: 'codex:gpt-6-astra',
    confirmer: 'claude:claude-opus-5-5',
    callback: 'codex:gpt-6-astra',
    worker: 'codex:gpt-6-astra',
    reviewer: 'claude:claude-opus-5-5',
    walker: 'claude:claude-opus-5-5',
    carver: 'claude:claude-opus-5-5',
    carveConfirmer: 'codex:gpt-6-astra',
  },
  panel: {
    seats: ['claude:claude-fable-5-2', 'claude:claude-opus-5-5', 'codex:gpt-6-astra'],
    maxPanels: 2,
    effort: 'high',
  },

  project: {
    name: 'google-mcp-suite',
    repo: 'simiancraft/google-mcp-suite',
    remote: 'origin',
    baseBranch: 'main',
    evidenceBranch: '__evidence_locker__',
    checkCommand: 'bun run check',
    installCommand: 'bun install --frozen-lockfile',
    conventionDocs: ['AGENTS.md', 'EXTENDING.md', 'ADDING-A-SERVICE.md', 'CONTRIBUTING.md'],
    sizingScale:
      'the Fibonacci point scale (1, 2, 3, 5, 8, ...), where 1 is one operation folder (schema, handler, index, and test) with its docs and 2 is a few operations on one resource',
    sharedServices: [
      'the personal, simiancraft, and orisan Google accounts (never used for live passes)',
      'the npm registry',
      'the google-mcp-host process on this machine',
    ],
    portBase: 44000,
    portSpan: 1000,
    /** Source imports are relative, written with the `.js` tsc emits; there are no path aliases. */
    pathAliases: [],
    sourceExtensions: ['.ts'],
    alwaysInvalidates: [
      'package.json',
      'bun.lock',
      'bunfig.toml',
      'tsconfig',
      'biome.jsonc',
      'knip.json',
      'codecov.yml',
      '.releaserc.json',
      '.github/workflows/',
    ],
    /** semantic-release rewrites the changelog on every releasing merge; the version bump is recognized automatically. */
    releaseArtifacts: ['CHANGELOG.md'],
    touchPaths: {
      migration: [],
      ci: ['.github/workflows/', '.releaserc.json'],
    },
    worktreeRoot: '../.google-mcp-suite-loop',
  },
};
