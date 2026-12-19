/**
 * The doctor's knowledge of the Google services this suite targets.
 *
 * Dependency direction is one-way: doctor knows services; services never import
 * doctor. To stay decoupled from each service's churning internals, a probe is
 * expressed against stable public surfaces only (`@googleapis/*` plus the shared
 * `authorizedClient`), not `src/<service>` code. Adding a service here is how the
 * doctor learns to check it.
 *
 * Scopes are attributed per service for reporting, but the canonical scope list
 * is `SCOPES` in `src/auth/config.ts` (services do not declare scopes locally).
 * `scopeRegistryDrift` (and its test) guards the two against silent drift.
 */
import { calendar } from '@googleapis/calendar';
import { docs } from '@googleapis/docs';
import { drive } from '@googleapis/drive';
import { gmail } from '@googleapis/gmail';
import { sheets } from '@googleapis/sheets';
import { authorizedClient } from '../auth/oauth.js';

/** A cheap, read-only call that proves a service's token + API actually work. */
export type ServiceProbe = (account: string) => Promise<string>;

export type ServiceInfo = {
  name: string;
  /** Google Cloud API identifier to enable (as `gcloud services enable` uses). */
  api: string;
  scopes: string[];
  implemented: boolean;
  probe?: ServiceProbe;
};

// Probe API versions duplicate each service's index.ts on purpose (doctor never
// imports service internals); when a service moves versions, move its probe too.

async function gmailProbe(account: string): Promise<string> {
  const client = gmail({ version: 'v1', auth: await authorizedClient(account) });
  const res = await client.users.getProfile({ userId: 'me' });
  return res.data.emailAddress ?? '(reachable)';
}

async function calendarProbe(account: string): Promise<string> {
  const client = calendar({ version: 'v3', auth: await authorizedClient(account) });
  const res = await client.calendars.get({ calendarId: 'primary' });
  return res.data.summary ?? res.data.timeZone ?? '(reachable)';
}

// Docs has neither an id-free read (listing is Drive's) nor a stable public
// sample document (Sheets' probe trick below does not transfer), so the probe
// reads a sentinel id: a clean 404 proves the token authenticated and the API
// is enabled (an auth failure is 401, a disabled API 403); anything else throws.
const DOCS_PROBE_SENTINEL = 'google-mcp-doctor-probe-sentinel';

function isNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const status =
    (error as { status?: unknown }).status ??
    (error as { response?: { status?: unknown } }).response?.status;
  return status === 404;
}

async function docsProbe(account: string): Promise<string> {
  const client = docs({ version: 'v1', auth: await authorizedClient(account) });
  try {
    await client.documents.get({ documentId: DOCS_PROBE_SENTINEL });
    return '(reachable)';
  } catch (error) {
    if (isNotFound(error)) return '(reachable)';
    throw error;
  }
}

async function driveProbe(account: string): Promise<string> {
  const client = drive({ version: 'v3', auth: await authorizedClient(account) });
  const res = await client.about.get({ fields: 'user(emailAddress)' });
  return res.data.user?.emailAddress ?? '(reachable)';
}

// The Sheets API has no id-free read (listing spreadsheets is Drive's job), so
// the probe reads Google's long-stable public sample spreadsheet (titled
// "Example Spreadsheet", used throughout the Sheets API docs). If Google ever
// unpublishes it, the probe fails loudly and this id gets replaced.
const SAMPLE_SPREADSHEET_ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';

async function sheetsProbe(account: string): Promise<string> {
  const client = sheets({ version: 'v4', auth: await authorizedClient(account) });
  const res = await client.spreadsheets.get({ spreadsheetId: SAMPLE_SPREADSHEET_ID });
  return res.data.properties?.title ?? '(reachable)';
}

// The Picker API has no id-free read (there is no sessions.list, and
// mediaItems.list needs a session), no public artifact to read, and no
// `@googleapis/*` client, so the probe sends one GET through the account's
// OAuth client for a sentinel session id. sessions.get documents a session
// that is missing or not owned by the user as NOT_FOUND, so only an HTTP 404
// whose Google error body says NOT_FOUND counts as reachable: it proves the
// token authenticated, carries the Picker scope, and the API is enabled, and
// it says nothing about any selection. A 404 without that body (a wrong path
// answers with an HTML page) is not the sentinel; it rethrows, like 401 (auth),
// 403 (disabled API, missing scope, expired session access), 429 (quota), and
// transport failures. The probe never creates a session: that is a write
// which hands the user a picking link.
const PHOTOS_PROBE_SENTINEL_URL =
  'https://photospicker.googleapis.com/v1/sessions/google-mcp-doctor-probe-sentinel';

function isPickerNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const response = (error as { response?: { status?: unknown; data?: unknown } }).response;
  if (response?.status !== 404) return false;
  const body = response.data as { error?: { status?: unknown } } | null | undefined;
  return body?.error?.status === 'NOT_FOUND';
}

async function photosProbe(account: string): Promise<string> {
  const client = await authorizedClient(account);
  try {
    await client.request({ method: 'GET', url: PHOTOS_PROBE_SENTINEL_URL });
    return '(reachable)';
  } catch (error) {
    if (isPickerNotFound(error)) return '(reachable)';
    throw error;
  }
}

const S = 'https://www.googleapis.com/auth/';

export const SERVICES: ServiceInfo[] = [
  {
    name: 'gmail',
    api: 'gmail.googleapis.com',
    scopes: ['https://mail.google.com/', `${S}gmail.settings.basic`],
    implemented: true,
    probe: gmailProbe,
  },
  {
    name: 'drive',
    api: 'drive.googleapis.com',
    scopes: [`${S}drive`],
    implemented: true,
    probe: driveProbe,
  },
  {
    name: 'sheets',
    api: 'sheets.googleapis.com',
    scopes: [`${S}spreadsheets`],
    implemented: true,
    probe: sheetsProbe,
  },
  {
    name: 'docs',
    api: 'docs.googleapis.com',
    scopes: [`${S}documents`],
    implemented: true,
    probe: docsProbe,
  },
  {
    name: 'slides',
    api: 'slides.googleapis.com',
    scopes: [`${S}presentations`],
    implemented: false,
  },
  {
    name: 'photos',
    api: 'photospicker.googleapis.com',
    scopes: [`${S}photospicker.mediaitems.readonly`],
    implemented: true,
    probe: photosProbe,
  },
  {
    name: 'tasks',
    api: 'tasks.googleapis.com',
    scopes: [`${S}tasks`],
    implemented: false,
  },
  {
    name: 'calendar',
    api: 'calendar-json.googleapis.com',
    scopes: [`${S}calendar`],
    implemented: true,
    probe: calendarProbe,
  },
  {
    name: 'meet',
    api: 'meet.googleapis.com',
    scopes: [
      `${S}meetings.space.created`,
      `${S}meetings.space.readonly`,
      `${S}meetings.space.settings`,
    ],
    implemented: false,
  },
  {
    name: 'chat',
    api: 'chat.googleapis.com',
    scopes: [
      `${S}chat.spaces`,
      `${S}chat.delete`,
      `${S}chat.memberships`,
      `${S}chat.messages`,
      `${S}chat.customemojis`,
      `${S}chat.users.availability`,
      `${S}chat.users.sections`,
      `${S}chat.users.readstate`,
      `${S}chat.users.spacesettings`,
    ],
    implemented: false,
  },
];

/** Every scope the suite expects, attributed across services. */
export function requiredScopes(): string[] {
  return SERVICES.flatMap((s) => s.scopes);
}

/** APIs to enable in Google Cloud, in `gcloud services enable` form. */
export function requiredApis(): string[] {
  return SERVICES.map((s) => s.api);
}

/**
 * Guard the per-service scope attribution against the canonical `SCOPES` union.
 * Returns the symmetric difference; empty means the two agree.
 */
export function scopeRegistryDrift(
  canonical: string[],
  declared: string[] = requiredScopes(),
): { missing: string[]; extra: string[] } {
  const have = new Set(declared);
  const truth = new Set(canonical);
  return {
    missing: [...truth].filter((s) => !have.has(s)),
    extra: [...have].filter((s) => !truth.has(s)),
  };
}
