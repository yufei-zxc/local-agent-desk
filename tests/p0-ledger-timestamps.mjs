// P0 第 1 件：账本字段时间戳 —— 单测 + 隔离真实 HTTP 验证
// 运行：node tests/p0-ledger-timestamps.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TaskShareStore } from '../src/panel/taskShare.mjs';
import { makeTask, transition, ledgerTimestamps, dataAge, toMs } from '../src/panel/dispatch-pack/dispatch-data.mjs';
import { taskShareToLedger, ledgerToTaskShare } from '../src/panel/dispatch-pack/ledger-sync.mjs';
import { normalizeTask } from '../src/panel/dispatch-pack/index.mjs';
import { DynamicScheduler } from '../src/panel/dynamicScheduler.mjs';

let passed = 0, failed = 0;
function ok(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`✓ ${name}`); }
  else { failed += 1; console.log(`✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

const T0 = Date.parse('2027-01-01T06:00:00.000Z');

// 1) toMs 与 dataAge：ISO 与数值统一解析，epoch 0 不误判无时间戳
ok('toMs 支持 epoch ms 与 ISO 字符串，非法值返回 null 而非 NaN',
  toMs(T0) === T0 && toMs('2027-01-01T06:00:00.000Z') === T0 && toMs('bad') === null && toMs(null) === null);
const age0 = dataAge(0, 5000);
const ageIso = dataAge('2027-01-01T05:58:00.000Z', T0);
ok('dataAge 识别 epoch 0 与 ISO 字符串并给出年龄标签',
  age0.ageMs === 5000 && age0.stale === false && age0.updatedAtMs === 0 && ageIso.ageMs === 120000 && ageIso.label === '2分钟前');

// 2) makeTask / transition 状态时间戳：不覆盖首次起点、写 blockedAt/doneAt/finishedAt/lastBlockedAt
const m0 = makeTask({ id: 'm1', title: '账本时间戳任务', now: T0 });
const c1 = transition(m0, 'claimed', T0 + 1000);
const r1 = transition(c1, 'running', T0 + 2000);
const r2 = transition(r1, 'blocked', T0 + 5000);
ok('makeTask 初始化全套时间戳字段（createdAt/enqueuedAt/blockedAt/doneAt 等）',
  m0.createdAt === T0 && m0.enqueuedAt === T0 && m0.blockedAt === null && m0.doneAt === null);
ok('claim→running 写 claimedAt/startedAt/heartbeatAt，转 blocked 写 blockedAt 且保留 blockedReason',
  c1.claimedAt === T0 + 1000 && r1.startedAt === T0 + 2000 && r1.heartbeatAt === T0 + 2000
    && r2.blockedAt === T0 + 5000 && r2.blockedReason === 'blocked' && r2.updatedAt === T0 + 5000);
const recovered = transition(r2, 'queued', T0 + 8000, { priority: 'recovered' });
ok('blocked 恢复 queued：清当前 blockedAt 入 lastBlockedAt、写 requeuedAt 不改动首次 enqueuedAt',
  recovered.blockedAt === null && recovered.lastBlockedAt === T0 + 5000 && recovered.requeuedAt === T0 + 8000
    && recovered.enqueuedAt === T0 && recovered.retryCount === 1);
const done = transition(transition(transition(recovered, 'claimed', T0 + 9000), 'running', T0 + 9500), 'done', T0 + 12000);
ok('done 写 finishedAt 与 doneAt；ledgerTimestamps 输出一致的双格式', done.doneAt === T0 + 12000 && done.finishedAt === T0 + 12000
  && ledgerTimestamps(done, T0 + 13000).doneAtMs === T0 + 12000 && ledgerTimestamps(done, T0 + 13000).iso.doneAt === new Date(T0 + 12000).toISOString());

// 3) taskShare 双向转换：startedAt 不漂移（原 bug 每次 now-elapsedMs 覆盖）
const now1 = T0 + 20 * 60e3;
const tsInput = { id: 9, agentId: 'doubao', title: '改代码', state: 'running', elapsedMs: 20 * 60e3, etaMinutes: 10 };
const ledA = taskShareToLedger(tsInput, now1);
const ledB = taskShareToLedger(tsInput, now1 + 5000);
ok('兼容旧形状（无 startedAt 仅 elapsedMs）：首次 startedAt = now - elapsedMs（原断言保留）',
  ledA.startedAt === now1 - 20 * 60e3);
ok('已有真实 startedAt 时优先用原始值，隔 5 秒转换两次 startedAt/updatedAt 零漂移',
  (() => {
    const fixed = { ...tsInput, startedAt: new Date(T0).toISOString(), updatedAt: new Date(T0 + 60000).toISOString() };
    const a = taskShareToLedger(fixed, now1), b = taskShareToLedger(fixed, now1 + 999999);
    return a.startedAt === T0 && b.startedAt === T0 && a.updatedAt === T0 + 60000 && b.updatedAt === T0 + 60000 && a.iso.startedAt === fixed.startedAt;
  })());
const back1 = ledgerToTaskShare({ id: '9', owner: 'doubao', title: 't', status: 'running', startedAt: T0, updatedAt: T0 + 60000, claimedAt: T0 + 100, heartbeatAt: T0 + 500, etaMinutes: 10 }, now1);
const back2 = taskShareToLedger(back1, now1 + 777777);
ok('ledger → task-share → ledger 往返 startedAtMs/claimedAtMs/heartbeatAtMs/updatedAtMs 完全无损且输出 ISO',
  back2.startedAt === T0 && back2.claimedAt === T0 + 100 && back2.heartbeatAt === T0 + 500 && back2.updatedAt === T0 + 60000
  && back1.startedAt === new Date(T0).toISOString() && back1.startedAtMs === T0);
ok('normalizeTask(adaptTask) 解析 blockedAt/finishedAt/doneAt/heartbeatAt（含 ISO 转 ms）',
  (() => {
    const n = normalizeTask({ id: 'x', title: 't', status: 'stuck', stuckAt: new Date(T0 + 100).toISOString(), finishedAt: new Date(T0 + 200).toISOString(), heartbeatAt: new Date(T0 + 50).toISOString() });
    return n.status === 'blocked' && n.blockedAt === T0 + 100 && n.finishedAt === T0 + 200 && n.doneAt === T0 + 200 && n.heartbeatAt === T0 + 50;
  })());

// 4) TaskShareStore 与 DynamicScheduler 持久化时间戳
const TMP = mkdtempSync(join(tmpdir(), 'p0-ledger-ts-'));
try {
  const store = new TaskShareStore(join(TMP, 'task-share.json'));
  const st = store.start({ agentId: 'doubao', title: '真实共享任务', etaMinutes: 5 });
  ok('TaskShareStore.start 写 createdAt/updatedAt/startedAt 且 ms 字段齐全',
    Boolean(st.createdAt && st.updatedAt && st.startedAt && st.createdAtMs === Date.parse(st.startedAt) && st.updatedAt === st.startedAt));
  const fin = store.finish({ id: st.id, status: 'done', note: '完成' });
  const fin2 = store.finish({ id: st.id, status: 'done', note: '重复完成不改时间' });
  ok('TaskShareStore.finish 写 finishedAt/updatedAt，重复 finish 幂等不动 updatedAt',
    Boolean(fin.finishedAt && fin.updatedAt === fin.finishedAt && fin.updatedAtMs >= st.updatedAtMs && fin2.updatedAt === fin.updatedAt));
  const reloaded = new TaskShareStore(join(TMP, 'task-share.json')).list({ limit: 10 }).tasks[0];
  ok('重启重载后 startedAt/finishedAt/updatedAt 与落盘前完全一致',
    reloaded.startedAt === st.startedAt && reloaded.finishedAt === fin.finishedAt && reloaded.updatedAt === fin.updatedAt);

  const sched = new DynamicScheduler({ path: join(TMP, 'dyn.json'), now: () => T0 });
  sched.heartbeat({ seatId: 'seat-a', status: 'idle' }, T0);
  const d = sched.dispatch({ title: '调度任务时间戳验证', etaMinutes: 10, files: ['src/x.mjs'] }, T0 + 1000);
  const cl = sched.claim(d.task.id, 'seat-a', T0 + 2000);
  const rp = sched.report({ taskId: d.task.id, seatId: 'seat-a', status: 'running', progress: '30%' }, T0 + 65000);
  ok('调度台任务 claim 写 heartbeatAt，report(running) 同步刷新 heartbeatAt 且不改 startedAt',
    cl.task.heartbeatAt === new Date(T0 + 2000).toISOString() && rp.task.heartbeatAt === new Date(T0 + 65000).toISOString()
    && rp.task.startedAt === new Date(T0 + 2000).toISOString() && rp.task.heartbeatAtMs === T0 + 65000);
  const viewAgain = sched.consoleView(T0 + 90000).columns.doing.find((t) => t.id === d.task.id);
  ok('纯读 consoleView 间隔 25 秒两次读取 updatedAt/heartbeatAt 不变（不随 now 漂移）',
    viewAgain && viewAgain.heartbeatAtMs === T0 + 65000 && viewAgain.updatedAtMs === rp.task.updatedAtMs && viewAgain.enqueuedAt === new Date(T0 + 1000).toISOString());

  // 5) 隔离真实 HTTP：/api/ledger/timestamps 与 task-share 接口
  const { createPanelServer } = await import('../src/panel/server.mjs');
  const { CollabController } = await import('../src/controller/CollabController.mjs');
  const { MockDriver } = await import('../src/drivers/MockDriver.mjs');
  const ROOT = join(TMP, 'sessions');
  const controller = new CollabController({
    drivers: [new MockDriver({ id: 'mock-p0', latencyMs: 5, capabilities: { 'file-write': 0.9 } })],
    sessionsRoot: ROOT,
  });
  const panel = createPanelServer({
    controller,
    sessionsRoot: ROOT,
    dynamicSchedulerPath: join(ROOT, '.dynamic-scheduler.json'),
    globalExperiencePath: join(ROOT, 'global-experience.json'),
    dynamicIssueLogDir: join(ROOT, 'muse-issues'),
    dynamicDispatchLogDir: join(ROOT, 'muse-dispatch-log'),
    schedulerTickIntervalMs: 0,
  });
  const { url } = await panel.listen(0);
  try {
    const http = async (method, path, body) => {
      const res = await fetch(`${url}${path}`, {
        method, headers: { 'content-type': 'application/json', 'x-bridge-token': 'test-bridge-token-p0' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, data: await res.json() };
    };
    const hs = await http('POST', '/api/task-share/start', { agentId: 'doubao', title: 'HTTP账本任务', etaMinutes: 5 });
    await new Promise((r) => setTimeout(r, 30));
    const q1 = await http('GET', '/api/ledger/timestamps?source=task-share');
    await new Promise((r) => setTimeout(r, 40));
    const q2 = await http('GET', '/api/ledger/timestamps?source=task-share');
    const item1 = q1.data.items?.find((x) => x.id === hs.data.task.id);
    const item2 = q2.data.items?.find((x) => x.id === hs.data.task.id);
    ok('HTTP GET /api/ledger/timestamps?source=task-share 返回 200 且间隔 40ms 两次读取 startedAt/updatedAt 完全相同',
      q1.status === 200 && Boolean(item1 && item2) && item1.startedAt === item2.startedAt && item1.startedAtMs === item2.startedAtMs
      && item1.updatedAt === item2.updatedAt && Date.parse(item1.iso.startedAt) === item1.startedAtMs && item1.dataAge.ageMs != null, JSON.stringify({ item1, item2 }));
    const badSrc = await http('GET', '/api/ledger/timestamps?source=nope');
    ok('HTTP source 非法值返回 400', badSrc.status === 400);
    const idx = await http('GET', '/api');
    ok('GET /api 路由清单含 /api/ledger/timestamps', idx.data.routes?.some((r) => r.path === '/api/ledger/timestamps'));
  } finally {
    await panel.close();
  }
} finally {
  rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n全部通过：${passed} 项${failed ? `（未通过 ${failed} 项）` : ''}`);
process.exit(failed ? 1 : 0);
