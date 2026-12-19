// Independent live re-check of the "Restoring deleted tasks" section of src/tasks/COVERAGE.md.
// Not part of the repository. Usage: bun restore-pass.ts <checkout-root> <account>
// It works only inside a task list it creates, deletes that list at the end, and confirms
// the account's task-list inventory is unchanged. Every API response is logged in full.
const [root, account] = process.argv.slice(2);
if (!root || !account) throw new Error('usage: bun restore-pass.ts <checkout-root> <account>');
const { service } = await import(`${root}/src/tasks/service.ts`);
const client = await service.client(account);

type Task = Record<string, unknown>;
type Res = { status: number; data: Task | undefined; error?: string };
const log = (step: string, data: unknown) =>
  console.log(JSON.stringify({ at: new Date().toISOString(), step, data }));
const call = async (step: string, fn: () => Promise<{ status: number; data: unknown }>): Promise<Res> => {
  let res: Res;
  try {
    const r = await fn();
    res = { status: r.status, data: r.data === '' || r.data == null ? undefined : (r.data as Task) };
    log(step, { status: r.status, body: r.data === '' || r.data == null ? '<empty>' : r.data });
  } catch (e) {
    const err = e as { code?: unknown; status?: unknown; message?: string };
    res = { status: Number(err.code ?? err.status), data: undefined, error: err.message };
    log(step, { status: res.status, error: err.message });
  }
  return res;
};
const checks: { claim: string; pass: boolean; detail: unknown }[] = [];
const check = (claim: string, pass: boolean, detail: unknown = null) => {
  checks.push({ claim, pass, detail });
  log('check', { claim, pass, detail });
};
const has = (t: Task | undefined, k: string) => !!t && Object.hasOwn(t, k);
const CONST_POSITION = '00000000002147483647';
const restoreResponses: { name: string; patchPosition: unknown; patchHasParent: boolean; getPosition: unknown }[] = [];

const inventory = async () =>
  ((await client.tasklists.list({ maxResults: 100 })).data.items ?? []).map((l: { id?: string }) => l.id).sort();
const before = await inventory();
log('inventory:before', { count: before.length });

const made = await client.tasklists.insert({
  requestBody: { title: `gmcp-372-restore-recheck ${new Date().toISOString()}` },
});
const tasklist = made.data.id as string;
log('tasklists.insert', { status: made.status, id: tasklist, title: made.data.title });

const insert = async (name: string, requestBody: Task, q: Record<string, string> = {}) => {
  const r = await call(`${name}:insert`, () => client.tasks.insert({ tasklist, ...q, requestBody }));
  return r.data?.id as string;
};
const get = (name: string, task: string, when: string) =>
  call(`${name}:get:${when}`, () => client.tasks.get({ tasklist, task }));
const del = (name: string, task: string) =>
  call(`${name}:delete`, () => client.tasks.delete({ tasklist, task }));
const restore = async (name: string, task: string) => {
  const patch = await call(`${name}:patch:deleted=false`, () =>
    client.tasks.patch({ tasklist, task, requestBody: { deleted: false } }));
  const after = await get(name, task, 'after-restore');
  restoreResponses.push({
    name,
    patchPosition: patch.data?.position,
    patchHasParent: has(patch.data, 'parent'),
    getPosition: after.data?.position,
  });
  return { patch, after };
};
const listed = async (step: string, extra: Record<string, unknown> = {}) => {
  const r = await client.tasks.list({ tasklist, maxResults: 100, ...extra });
  const items = (r.data.items ?? []).map((t: Task) => ({
    id: t.id, title: t.title, parent: t.parent, position: t.position, deleted: t.deleted, status: t.status,
  }));
  log(step, { status: r.status, items });
  return items as { id: string; title: string; parent?: string; position: string; deleted?: boolean }[];
};

try {
  // ---- 1. Core sequence on A (notes and a due date), with exactly three top-level tasks.
  const A = await insert('A', { title: 'recheck A', notes: 'recheck notes', due: '2027-01-15T00:00:00.000Z' });
  const B = await insert('B', { title: 'recheck B' }, { previous: A });
  const C = await insert('C', { title: 'recheck C' }, { previous: B });

  const a0 = await get('A', A, 'before-delete');
  const l0 = await listed('list:default:before-delete');
  const aDel = await del('A', A);
  check('tasks.delete returns 204 with an empty body', aDel.status === 204 && aDel.data === undefined);
  const a1 = await get('A', A, 'after-delete');
  const kept = (x: Res, y: Res, keys: string[]) =>
    Object.fromEntries(keys.map((k) => [k, x.data?.[k] === y.data?.[k] && (k === 'completed' || x.data?.[k] !== undefined)]));
  const a1kept = kept(a0, a1, ['id', 'title', 'notes', 'due', 'status']);
  check('tasks.get after delete: 200, deleted true, title/notes/due/status intact',
    a1.status === 200 && a1.data?.deleted === true && Object.values(a1kept).every(Boolean), a1kept);
  const l1 = await listed('list:default:after-delete');
  const l1d = await listed('list:showDeleted:after-delete', { showDeleted: true });
  check('tasks.list omits the deleted task unless showDeleted is true',
    l0.some((t) => t.id === A) && !l1.some((t) => t.id === A) && l1d.some((t) => t.id === A && t.deleted === true));
  const aR = await restore('A', A);
  check('tasks.patch {deleted:false} returns 200', aR.patch.status === 200);
  const a2kept = kept(a0, aR.after, ['id', 'selfLink', 'title', 'notes', 'due', 'status']);
  check('tasks.get after restore: 200, no deleted flag, same id/selfLink/title/notes/due/status',
    aR.after.status === 200 && !has(aR.after.data, 'deleted') && Object.values(a2kept).every(Boolean),
    { ...a2kept, deletedKeyPresent: has(aR.after.data, 'deleted') });
  const l2 = await listed('list:default:after-restore');
  check('tasks.list returns the restored task by default again', l2.some((t) => t.id === A));

  // ---- 2. Position: the third of three top-level tasks comes back first.
  const posBefore = await listed('position:top-level:before');
  const order = (items: { id: string; parent?: string; position: string }[], ids: Record<string, string>, parent?: string) =>
    items.filter((t) => t.parent === parent && Object.values(ids).includes(t.id))
      .sort((x, y) => x.position.localeCompare(y.position))
      .map((t) => Object.entries(ids).find(([, v]) => v === t.id)?.[0]);
  const topIds = { A, B, C };
  const orderBefore = order(posBefore, topIds);
  await del('C', C);
  await restore('C', C);
  const posAfter = await listed('position:top-level:after');
  const orderAfter = order(posAfter, topIds);
  check('third of three top-level tasks comes back first',
    orderBefore.length === 3 && orderBefore[2] === 'C' && orderAfter[0] === 'C' && orderAfter.length === 3,
    { orderBefore, orderAfter });

  // ---- 3. A repeat on a task that is not deleted still writes.
  const r0 = await get('A', A, 'before-repeat');
  const rP = await call('A:patch:deleted=false:repeat', () =>
    client.tasks.patch({ tasklist, task: A, requestBody: { deleted: false } }));
  const r1 = await get('A', A, 'after-repeat');
  const same = (k: string) => r0.data?.[k] === r1.data?.[k];
  check('repeat patch on a live task: 200, fields unchanged, new updated and etag',
    rP.status === 200 && ['id', 'title', 'notes', 'due', 'status', 'position', 'selfLink'].every(same) &&
      !has(r1.data, 'deleted') && !same('updated') && !same('etag'),
    { updatedBefore: r0.data?.updated, updatedAfter: r1.data?.updated, etagChanged: !same('etag') });

  // ---- 4. A completed task keeps its status and completion time.
  const D = await insert('D', { title: 'recheck D', status: 'completed' }, { previous: C });
  const d0 = await get('D', D, 'before-delete');
  await del('D', D);
  const d1 = await get('D', D, 'after-delete');
  const dR = await restore('D', D);
  check('completed task: deleted read and restored read keep status completed and the completion time',
    d0.data?.status === 'completed' && typeof d0.data?.completed === 'string' &&
      d1.data?.deleted === true && d1.data?.status === 'completed' &&
      dR.after.data?.status === 'completed' && dR.after.data?.completed === d0.data?.completed &&
      !has(dR.after.data, 'deleted') && dR.after.data?.id === D,
    { completedBefore: d0.data?.completed, completedAfter: dR.after.data?.completed });

  // ---- 5. Subtasks: the patch response leaves parent out; the second of two comes back first.
  const P = await insert('P', { title: 'recheck P (parent)' }, { previous: C });
  const S1 = await insert('S1', { title: 'recheck S1' }, { parent: P });
  const S2 = await insert('S2', { title: 'recheck S2' }, { parent: P, previous: S1 });
  const subIds = { S1, S2 };
  const subBefore = order(await listed('subtasks:before'), subIds, P);
  await del('S2', S2);
  const s2d = await get('S2', S2, 'after-delete');
  const s2R = await restore('S2', S2);
  const subAfter = order(await listed('subtasks:after-S2-restore'), subIds, P);
  check('deleted subtask reads without parent', s2d.data?.deleted === true && !has(s2d.data, 'parent'));
  check('subtask restore: patch response omits parent, the following get returns it',
    s2R.patch.status === 200 && !has(s2R.patch.data, 'parent') && s2R.after.data?.parent === P);
  check('second of two subtasks comes back first under its parent',
    subBefore.join() === 'S1,S2' && subAfter.join() === 'S2,S1', { subBefore, subAfter });

  // ---- 6. Deleting a parent deletes its subtasks; restoring it does not restore them.
  await del('P', P);
  const s1pd = await get('S1', S1, 'after-parent-delete');
  const s2pd = await get('S2', S2, 'after-parent-delete');
  check('deleting a parent marks its subtasks deleted (and they read without parent)',
    s1pd.data?.deleted === true && s2pd.data?.deleted === true && !has(s1pd.data, 'parent') && !has(s2pd.data, 'parent'));
  const pR = await restore('P', P);
  const s1pr = await get('S1', S1, 'after-parent-restore');
  const s2pr = await get('S2', S2, 'after-parent-restore');
  check('restoring the parent leaves its subtasks deleted',
    !has(pR.after.data, 'deleted') && s1pr.data?.deleted === true && s2pr.data?.deleted === true);
  const s1R = await restore('S1', S1);
  check('subtask restored after its parent returns under that parent',
    !has(s1R.after.data, 'deleted') && s1R.after.data?.parent === P && !has(s1R.patch.data, 'parent'),
    { patchHasParent: has(s1R.patch.data, 'parent'), getParentIsP: s1R.after.data?.parent === P });

  // ---- 7. A subtask restored while its parent is deleted comes back top-level and stays there.
  const Q = await insert('Q', { title: 'recheck Q (parent)' }, { previous: P });
  const R = await insert('R', { title: 'recheck R' }, { parent: Q });
  await del('Q', Q);
  const rR = await restore('R', R);
  const qd = await get('Q', Q, 'while-R-restored');
  check('subtask restored while its parent is deleted returns as a top-level task',
    qd.data?.deleted === true && rR.after.status === 200 && !has(rR.after.data, 'deleted') && !has(rR.after.data, 'parent'));
  const qR = await restore('Q', Q);
  const rAfterQ = await get('R', R, 'after-parent-restore');
  check('restoring the parent afterward does not nest it again',
    !has(qR.after.data, 'deleted') && !has(rAfterQ.data, 'deleted') && !has(rAfterQ.data, 'parent'));

  // ---- 8. patch {deleted:true} deletes.
  const bT = await call('B:patch:deleted=true', () =>
    client.tasks.patch({ tasklist, task: B, requestBody: { deleted: true } }));
  const bG = await get('B', B, 'after-patch-true');
  const lB = await listed('list:default:after-patch-true');
  check('patch {deleted:true} returns 200 and removes the task from the default listing',
    bT.status === 200 && bG.data?.deleted === true && !lB.some((t) => t.id === B));

  // ---- 9. The patch response is not the restored task (all restores of this pass).
  log('restores', restoreResponses);
  check(`every restore's patch response reported position ${CONST_POSITION} while the following get did not`,
    restoreResponses.every((r) => r.patchPosition === CONST_POSITION && r.getPosition !== CONST_POSITION),
    { restores: restoreResponses.length, patchPositions: [...new Set(restoreResponses.map((r) => r.patchPosition))] });
} finally {
  // Cleanup: only the list this pass created, which removes its tasks with it.
  const gone = await call('cleanup:tasklists.delete', () => client.tasklists.delete({ tasklist }));
  const still = await call('cleanup:tasklists.get', () => client.tasklists.get({ tasklist }));
  const after = await inventory();
  log('inventory:after', { count: after.length });
  check('cleanup: the list this pass made is gone (delete 204, get 404) and the inventory matches the one before',
    gone.status === 204 && still.status === 404 && JSON.stringify(after) === JSON.stringify(before) && !after.includes(tasklist));
}
const failed = checks.filter((c) => !c.pass);
log('summary', { checks: checks.length, passed: checks.length - failed.length, failed: failed.map((c) => c.claim) });
process.exit(failed.length ? 1 : 0);
