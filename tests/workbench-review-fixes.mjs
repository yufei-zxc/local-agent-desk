#!/usr/bin/env node
/**
 * WorkBuddy 复审（20261206071609-review-merge）必改项的回归守卫。
 *
 * 覆盖本轮真实修掉的四处：
 *  Q7-A  异步收尾「取值本身抛错」→ settleSafe 必须仍然收尾并留日志（否则静默僵尸锁）；
 *  Q1    #notify 遇到非 Error 抛出（throw null）不得零日志，且日志要带 sessionId/driverId；
 *  Q4    同步段 abort / release 二次抛错必须留痕，且不得顶替原始错误；
 *  Q7-B  默认 taskId 跨会话撞键 → 仅在真会撞键时加会话前缀，正常单仍是 task-N。
 * 全部用假 driver / 假 hub，不碰真桌面、不写项目目录。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch, GuiLock, JobRegistry } from '../src/panel/workbench.mjs';

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

const TMP = mkdtempSync(join(tmpdir(), 'agent-collab-review-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GUI = { id: 'workbuddy-ui', kind: 'workbuddy' };

function env({ run, onChange, hub, driver } = {}) {
  const dir = mkdtempSync(join(TMP, 'case-'));
  const lock = new GuiLock(join(dir, '.gui-lock.json'), onChange ? { onChange } : {});
  lock.init();
  const logs = [];
  const h = hub ?? { broadcast() {} };
  const jobs = new JobRegistry(h, { log: (e) => logs.push(e) });
  const d = driver ?? GUI;
  const controller = {
    drivers: [d],
    previewRoute: () => ({ picked: { driver: d } }),
    run: run ?? (() => Promise.resolve({ ok: true })),
  };
  return {
    dir, lock, jobs, hub: h, logs, controller,
    deps: { controller, sessionsRoot: dir, lock, jobs, hub: h, log: (e) => logs.push(e) },
  };
}

function body(label, tasks) {
  return {
    objective: '复审必改项回归',
    sessionLabel: label,
    tasks: tasks ?? [{ title: 'x', brief: 'x', outputPath: 'o.md', requiredCapabilities: ['local-exec'] }],
  };
}

console.log('\n[1] Q7-A 异步收尾取值抛错仍须收尾（settleSafe）');
for (const [name, run, wantLog] of [
  ['resolve null', () => Promise.resolve(null), 'dispatch-settle-prepare-failed'],
  ['resolve undefined', () => Promise.resolve(undefined), 'dispatch-settle-prepare-failed'],
  ['reject null', () => Promise.reject(null), 'dispatch-run-failed'],
  ['reject 裸字符串', () => Promise.reject('炸了'), 'dispatch-run-failed'],
]) {
  const e = env({ run });
  const r = dispatch(e.deps, body('settle'));
  ok(`${name}：同步仍 200`, r.status === 200, String(r.status));
  await sleep(120);
  const rec = e.jobs.list()[0];
  ok(`${name}：记录已终结`, rec?.phase === 'failed' && rec?.endedAt, `${rec?.phase}/${rec?.endedAt}`);
  ok(`${name}：锁已释放`, e.lock.snapshot().busy === false);
  ok(`${name}：留下收尾日志`, e.logs.some((l) => l.action === wantLog),
    JSON.stringify(e.logs.map((l) => l.action)));
}

console.log('\n[2] Q7-A 非 Error 拒绝的错误文本不得丢失');
{
  const e = env({ run: () => Promise.reject('裸字符串错误') });
  dispatch(e.deps, body('errtext'));
  await sleep(120);
  const rec = e.jobs.list()[0];
  ok('error 记为原文而非 undefined', rec?.error === '裸字符串错误', String(rec?.error));
}
{
  const e = env({ run: () => Promise.reject(null) });
  dispatch(e.deps, body('errnull'));
  await sleep(120);
  const rec = e.jobs.list()[0];
  ok('reject null 也有可读 error', typeof rec?.error === 'string' && rec.error.length > 0, String(rec?.error));
}

console.log('\n[3] Q7-A 正常路径不受影响');
{
  const e = env({ run: () => Promise.resolve({ ok: true, pendingApprovals: [1, 2] }) });
  dispatch(e.deps, body('normal'));
  await sleep(120);
  const rec = e.jobs.list()[0];
  ok('正常单仍 done', rec?.phase === 'done', rec?.phase);
  ok('pendingApprovals 正确透传', rec?.pendingApprovals === 2, String(rec?.pendingApprovals));
  ok('锁已释放', e.lock.snapshot().busy === false);
  ok('正常路径不产生失败日志', !e.logs.some((l) => String(l.action).includes('failed')),
    JSON.stringify(e.logs.map((l) => l.action)));
}

console.log('\n[4] Q1 #notify 遇非 Error 抛出不得零日志');
for (const [name, thrown, want] of [
  ['throw null', null, 'null'],
  ['throw 字符串', '通知炸了', '通知炸了'],
  ['throw Error', new Error('普通错误'), '普通错误'],
]) {
  const logs = [];
  const lock = new GuiLock(join(mkdtempSync(join(TMP, 'notify-')), '.gui-lock.json'), {
    onChange: () => { throw thrown; },
    log: (e) => logs.push(e),
  });
  lock.init();
  logs.length = 0;
  lock.acquire({ sessionId: 's-notify', driverId: 'workbuddy-ui' });
  const entry = logs.find((l) => l.action === 'gui-lock-notify-failed');
  ok(`${name}：有日志`, Boolean(entry), JSON.stringify(logs));
  ok(`${name}：error 可读`, entry?.error === want, String(entry?.error));
  ok(`${name}：带 sessionId`, entry?.sessionId === 's-notify', String(entry?.sessionId));
  ok(`${name}：带 driverId`, entry?.driverId === 'workbuddy-ui', String(entry?.driverId));
  ok(`${name}：锁本身仍生效`, lock.snapshot().busy === true);
}

console.log('\n[5] Q4 同步段二次抛错须留痕且不顶替原错误');
{
  const e = env({ hub: { broadcast(evt) { if (evt === 'session.updated') throw new Error('会话广播失败'); } } });
  e.lock.release = () => { throw new Error('release-抛错'); };
  let threw = null;
  try { dispatch(e.deps, body('sync')); } catch (err) { threw = err; }
  ok('原始错误未被顶替', threw?.message === '会话广播失败', threw?.message);
  ok('release 失败已记日志', e.logs.some((l) => l.action === 'dispatch-release-failed'),
    JSON.stringify(e.logs.map((l) => l.action)));
  ok('记录已收尾', e.jobs.list()[0]?.phase === 'failed');
}
{
  const e = env({ hub: { broadcast(evt) { if (evt === 'session.updated') throw new Error('会话广播失败'); } } });
  e.jobs.abort = () => { throw new Error('abort-抛错'); };
  let threw = null;
  try { dispatch(e.deps, body('sync2')); } catch (err) { threw = err; }
  ok('abort 失败不顶替原错误', threw?.message === '会话广播失败', threw?.message);
  ok('abort 失败已记日志', e.logs.some((l) => l.action === 'dispatch-abort-failed'),
    JSON.stringify(e.logs.map((l) => l.action)));
  ok('abort 失败后仍执行 release', e.lock.snapshot().busy === false);
}

console.log('\n[6] Q7-B 默认 taskId 仅在真撞键时加会话前缀');
// 撞键只可能发生在「两个会话同时在跑」时。GUI 单彼此互斥（第二单必然 409），
// 所以这里用 mock 驱动 —— 它不占 GUI 锁，才构造得出并存的两个会话。
const MOCK = { id: 'mock-writer', kind: 'mock' };
{
  const e = env({ driver: MOCK, run: () => new Promise(() => {}) });   // 永不结束，保持 running
  const a = dispatch(e.deps, body('sessA'));
  const b = dispatch(e.deps, body('sessB'));
  ok('两个会话都建起来了', a.status === 200 && b.status === 200, `${a.status}/${b.status}`);
  const sA = a.payload.sessionId;
  const sB = b.payload.sessionId;
  ok('先一会话仍用 task-1（约定不变）', e.jobs.sessionOfTask('task-1') === sA,
    String(e.jobs.sessionOfTask('task-1')));
  ok('后一会话改用带前缀的 id', e.jobs.sessionOfTask(`${sB}-t1`) === sB,
    String(e.jobs.sessionOfTask(`${sB}-t1`)));
  ok('两会话事件不再互相错投', e.jobs.sessionOfTask('task-1') !== sB);
}
{
  const e = env({ run: () => Promise.resolve({ ok: true }) });
  const a = dispatch(e.deps, body('doneA'));
  await sleep(120);
  const b = dispatch(e.deps, body('doneB'));
  ok('前一会话已结束则不撞键，仍用 task-1',
    e.jobs.sessionOfTask('task-1') === b.payload.sessionId,
    String(e.jobs.sessionOfTask('task-1')));
  ok('前一会话记录未被改写', e.jobs.get(a.payload.sessionId)?.phase === 'done');
}
{
  const e = env({ driver: MOCK, run: () => new Promise(() => {}) });
  const t = [{ taskId: 'dup', title: 'x', brief: 'x', outputPath: 'o.md', requiredCapabilities: ['local-exec'] }];
  dispatch(e.deps, body('dupA', t));
  const b = dispatch(e.deps, body('dupB', t));
  ok('显式重名不改归属但必须留痕',
    e.logs.some((l) => l.action === 'job-taskid-collision' && l.taskId === 'dup'),
    JSON.stringify(e.logs.map((l) => l.action)));
  ok('撞键日志带 from/to', e.logs.some((l) => l.action === 'job-taskid-collision' && l.to === b.payload.sessionId));
}

rmSync(TMP, { recursive: true, force: true });

console.log('\n' + '='.repeat(50));
if (fail) {
  console.log(`失败 ${fail} 项：${failures.join(' / ')}`);
  console.log(`通过 ${pass} 项`);
  process.exit(1);
}
console.log(`全部通过：${pass} 项`);
process.exit(0);