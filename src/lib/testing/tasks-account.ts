import type { tasks_v1 } from '@googleapis/tasks';

/** A fake Google Tasks account: its lists in REST order, their tasks, and its default list. */
export type FakeTasksAccount = {
  lists: Record<string, tasks_v1.Schema$Task[]>;
  defaultList: string;
};

type Options = {
  /** REST page lengths; each defaults to the request's maxResults. */
  listsPerPage?: number;
  tasksPerPage?: number;
  /** Runs before each call is answered, with its 1-based number: throw to fail it, or change the account. */
  onCall?: (method: string, call: number) => void;
};

/**
 * A stub Tasks client over a fake account, never the network. It pages like
 * REST and records every call, and it deliberately ignores the show* flags and
 * date bounds: every row of a list comes back, so a handler's own filtering is
 * what a test observes, and the recorded params are what it asserts.
 */
export function fakeTasksClient(account: FakeTasksAccount, options: Options = {}) {
  const calls: [method: string, params: Record<string, unknown>][] = [];
  const record = (method: string, params: Record<string, unknown>) => {
    calls.push([method, params]);
    options.onCall?.(method, calls.length);
  };
  const page = <T>(rows: T[], length: number, pageToken: string | undefined) => {
    const start = Number(pageToken ?? 0);
    const end = start + length;
    return {
      items: rows.slice(start, end),
      ...(end < rows.length ? { nextPageToken: String(end) } : {}),
    };
  };
  const tasksOf = (tasklist: string) => {
    const rows = account.lists[tasklist];
    if (!rows) throw new Error(`Task list not found: ${tasklist}`);
    return rows;
  };
  const client = {
    tasklists: {
      get: async (params: { tasklist: string }) => {
        record('tasklists.get', params);
        return { data: { id: account.defaultList } };
      },
      list: async (params: { maxResults: number; pageToken?: string }) => {
        record('tasklists.list', params);
        const lists = Object.keys(account.lists).map((id) => ({ id }));
        return { data: page(lists, options.listsPerPage ?? params.maxResults, params.pageToken) };
      },
    },
    tasks: {
      list: async (params: { tasklist: string; maxResults: number; pageToken?: string }) => {
        record('tasks.list', params);
        const rows = tasksOf(params.tasklist);
        return { data: page(rows, options.tasksPerPage ?? params.maxResults, params.pageToken) };
      },
      get: async (params: { tasklist: string; task: string }) => {
        record('tasks.get', params);
        const task = tasksOf(params.tasklist).find(({ id }) => id === params.task);
        if (!task) throw new Error(`Task not found: ${params.task}`);
        return { data: task };
      },
    },
  } as unknown as tasks_v1.Tasks;
  return { client, calls };
}
