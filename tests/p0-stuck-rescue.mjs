#!/usr/bin/env node
/**
 * P0 第 2 件：卡住计时互助 —— 单测 + 隔离真实 HTTP 测试
 * 运行：node tests/p0-stuck-rescue.mjs
 */
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluate, rescue, lockExpired } from '../src/panel/dispatch-pack/rescue.mjs';
import { DynamicScheduler, taskView } from '../src/panel/dynamicScheduler.mjs';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { createPanelServer } from '../src/panel/server.mjs';

let pass = 0;
let fail = 0;
function ok(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`✓ ${name}`); }
  else { fail += 1; console.log(`✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

const T0 = Date.parse('2027-01-01T07:00:00.000Z');
const MIN = 60000;

// [1] 纯函数：卡住计时与假在线拦截
{
  ok('空 startedAt 不再误判 over150（返回 wait/no-started-at）',
    (() => { const r = evaluate({ status: 'running', etaMinutes: 10 }, T0); return r.action === 'wait' && r.reason === 'no-started-at'; })());
  ok('空/0 etaMinutes 不再误判 over150（返回 wait/no-valid-eta）',
    (() => { const r = evaluate({ status: 'running', startedAt: T0 - 60 * MIN, etaMinutes: null }, T0); return r.action === 'wait' && r.reason === 'no-valid-eta'; })());
  const over = evaluate({ status: 'running', startedAt: T0 - 20 * MIN, etaMinutes: 10 }, T0);
  ok('运行 20 分钟/预计 10 分钟判 over150，overdueByMs=5分钟', over.action === 'blocked' && over.reason === 'over150' && over.overdueByMs === 5 * MIN && over.elapsed === 20);
  const stuckEv = evaluate({ status: 'stuck', startedAt: T0 - 30 * MIN, stuckAt: T0 - 4 * MIN, etaMinutes: 10, conclusion: '卡死' }, T0 + 2 * MIN);
  ok('卡住状态输出精确卡住计时 stuckDurationMs（含 now 增长）与已运行耗时', stuckEv.action === 'stuck' && stuckEv.stuckDurationMs === 6 * MIN && stuckEv.elapsedMs === 26 * MIN);
  ok('lockExpired 缺 acquiredAt 或 etaMinutes 时返回 false 不误释放锁',
    lockExpired({ etaMinutes: 10 }, T0) === false && lockExpired({ acquiredAt: T0 - 20 * MIN, etaMinutes: 0 }, T0) === false && lockExpired({ acquiredAt: T0 - 20 * MIN, etaMinutes: 10 }, T0) === true);

  const fakeOnly = rescue({ seatId: 's-origin', title: '卡住任务' }, [{ id: 'fake-1', idle: true }], T0);
  ok('纯 idle:true 无响应时间的假在线席位不被选为互助对象 → action=help',
    fakeOnly.action === 'help' && fakeOnly.to === null && fakeOnly.reason === 'no-verified-idle-seat');
  const pickReal = rescue({ seatId: 's-origin', title: '卡住任务', stuckAt: new Date(T0 - 90e3).toISOString() }, [
    { id: 's-origin', lastOkAt: T0, status: 'idle' },
    { id: 'helper-1', lastOkAt: T0 - 10e3, status: 'idle' },
  ], T0);
  ok('互助选人排除原席位、优先有真实响应时间的在线席位并返回卡住秒数与求助文案',
    pickReal.action === 'switch' && pickReal.to === 'helper-1' && pickReal.verifiedSeat === true && pickReal.stuckDurationMs === 90000 && pickReal.helpMessage.includes('互助'));
}

// [2] DynamicScheduler 卡住计时 + 互助登记 + 派单 + 回执闭环
const TMP = mkdtempSync(join(tmpdir(), 'p0-rescue-'));
try {
  const s = new DynamicScheduler({ path: join(TMP, 'dyn.json'), issueLogDir: join(TMP, 'issues'), dispatchLogDir: join(TMP, 'logs'), now: () => T0 });
  s.state.settings.autoClaimAllIdle = false; // 聚焦互助本身，避免交活后自动接走其他测试任务
  const now = T0;
  s.heartbeat({ seatId: 'origin-seat', status: 'idle' }, now);
  s.heartbeat({ seatId: 'helper-seat', status: 'idle' }, now);
  const d = s.dispatch({ title: '需要互助的编译修复任务', brief: '改 src/p0-compile.mjs 并跑通编译', etaMinutes: 10, files: ['src/p0-compile.mjs'] }, now + 1000);
  s.claim(d.task.id, 'origin-seat', now + 2000);
  const repStuck = s.report({ taskId: d.task.id, seatId: 'origin-seat', status: 'stuck', conclusion: '编译器报宏展开死循环，自己解不开' }, now + 60000);
  ok('report(stuck) 补齐 stuckAt/blockedAt、自动登记 pendingRescues 且释放原文件锁',
    Boolean(s.state.tasks.find((t) => t.id === d.task.id).stuckAt) && repStuck.rescue?.status === 'pending' && s.listRescues().total === 1 && Object.keys(s.state.locks).length === 0);
  const tView1 = taskView(s.state.tasks.find((t) => t.id === d.task.id), now + 70000);
  const tView2 = taskView(s.state.tasks.find((t) => t.id === d.task.id), now + 100000);
  ok('taskView 卡住计时 stuckDurationMs 随 now 增长（卡了 10s → 40s）', tView1.stuckDurationMs === 10000 && tView2.stuckDurationMs === 40000, JSON.stringify({ a: tView1.stuckDurationMs, b: tView2.stuckDurationMs }));

  // 默认 autoRescueDispatch=false：tick 不自动占锁派互助
  s.tick(now + 110000);
  ok('默认 autoRescueDispatch=false 时 stuck 任务保持原状态不自动派单占锁', Object.keys(s.state.locks).length === 0 && s.listRescues().total === 1);

  // 指定离线/在忙/原席位负向
  let sameErr = null, offlineErr = null, nonStuckErr = null;
  try { s.rescueTaskNow(d.task.id, { seatId: 'origin-seat' }, now + 120000); } catch (e) { sameErr = e; }
  try { s.rescueTaskNow(d.task.id, { seatId: 'ghost-seat' }, now + 120000); } catch (e) { offlineErr = e; }
  const other = s.dispatch({ title: '另一个轻量核对', etaMinutes: 5 }, now + 121000);
  try { s.rescueTaskNow(other.task.id, {}, now + 121001); } catch (e) { nonStuckErr = e; }
  ok('负向校验：指定原席位 400、离线互助席位 409、非卡住任务 400',
    sameErr?.status === 400 && sameErr?.code === 'rescue-same-seat' && offlineErr?.status === 409 && nonStuckErr?.code === 'task-not-stuck');

  // 自动挑互助席位：排除原席位与专用位，派真实互助子任务占原文件锁并写 mode=rescue-assist 日志
  const r1 = s.rescueTaskNow(d.task.id, {}, now + 120000);
  ok('rescueTaskNow 自动挑中 helper-seat 派出互助子任务（原文件锁归互助单）',
    r1.action === 'switch' && r1.alreadyActive === false && r1.seatId === 'helper-seat' && r1.helperTaskId !== d.task.id
    && r1.locks.includes('file:src/p0-compile.mjs') && s.state.locks['file:src/p0-compile.mjs']?.taskId === r1.helperTaskId, JSON.stringify(r1));
  const rAgain = s.rescueTaskNow(d.task.id, {}, now + 121000);
  ok('重复触发互助幂等：返回 alreadyActive=true 不派第二个互助单',
    rAgain.alreadyActive === true && rAgain.helperTaskId === r1.helperTaskId && s.state.tasks.filter((t) => t.isRescue && t.parentTaskId === d.task.id).length === 1);
  const logPage = s.readDispatchLog(null, { mode: 'rescue-assist', now: now + 121000 });
  ok('互助派单写入调度日志 mode=rescue-assist', logPage.count === 1 && logPage.entries[0].taskId === r1.helperTaskId && logPage.entries[0].modeText === '卡住互助协助派活');

  // 互助结论回执闭环
  const hd = s.report({ taskId: r1.helperTaskId, seatId: 'helper-seat', status: 'done', conclusion: '根因是宏递归未收敛，改成深度上限 8 后编译通过' }, now + 180000);
  const origAfter = s.state.tasks.find((t) => t.id === d.task.id);
  const rsList = s.listRescues({ status: 'resolved' }, now + 180000);
  ok('互助子任务报 done：结论回写原任务 rescueNotes、互助单记录 resolved、原任务 stuck 互助卡自动关闭',
    hd.rescueDelivery?.parentTaskId === d.task.id && hd.rescueDelivery?.closedCards >= 1
    && origAfter.rescueNotes?.[0]?.conclusion.includes('深度上限 8') && origAfter.rescue?.status === 'help-delivered'
    && rsList.count === 1 && !s.state.decisions.some((x) => x.status === 'open' && x.kind === 'stuck' && x.taskId === d.task.id), JSON.stringify({ del: hd.rescueDelivery, notes: origAfter.rescueNotes, rs: rsList.count }));

  // 文件被第三方占用时自动退只读互助
  const d2 = s.dispatch({ title: '第二个卡住任务', etaMinutes: 10, files: ['src/locked-by-other.mjs'] }, now + 200000);
  s.heartbeat({ seatId: 'origin-seat', status: 'idle' }, now + 200500);
  s.claim(d2.task.id, 'origin-seat', now + 201000);
  s.report({ taskId: d2.task.id, seatId: 'origin-seat', status: 'stuck', conclusion: '逻辑卡住' }, now + 202000);
  const blocker = s.dispatch({ title: '第三方正占着该文件', etaMinutes: 60, files: ['src/locked-by-other.mjs'] }, now + 203000);
  s.heartbeat({ seatId: 'seat-blocker', status: 'idle' }, now + 203500);
  s.claim(blocker.task.id, 'seat-blocker', now + 204000);
  const rReadOnly = s.rescueTaskNow(d2.task.id, {}, now + 210000);
  ok('原文件被第三方持锁时自动退只读互助（成功派出且不占原文件写锁）',
    rReadOnly.action === 'switch' && rReadOnly.readOnly === true && !rReadOnly.locks.some((k) => k.startsWith('file:')) && rReadOnly.message.includes('只读'), JSON.stringify({ action: rReadOnly.action, locks: rReadOnly.locks, readOnly: rReadOnly.readOnly }));
  // 清掉 blocker 锁与只读互助，保持后续测试干净
  s.report({ taskId: rReadOnly.helperTaskId, seatId: rReadOnly.seatId, status: 'done', conclusion: '已给只读排查思路' }, now + 220000);
  s.report({ taskId: blocker.task.id, seatId: 'seat-blocker', status: 'done', conclusion: '测完' }, now + 221000);
  s.report({ taskId: d.task.id, seatId: 'origin-seat', status: 'done', conclusion: '已按互助方案修好' }, now + 222000);
  s.report({ taskId: d2.task.id, seatId: 'origin-seat', status: 'done', conclusion: '测完' }, now + 223000);
  ok('原任务报 done 后所有关联互助待办关闭（无遗留 pending/assigned）', s.listRescues().activeCount === 0);

  // 150% 自动卡住也登记互助，无可用席位时返回 action:'help'
  const sEmpty = new DynamicScheduler({ path: null, now: () => now });
  sEmpty.heartbeat({ seatId: 'only-origin', status: 'idle' }, now);
  const o1 = sEmpty.dispatch({ title: '独占席位的超时任务', etaMinutes: 10, files: ['src/only.mjs'] }, now);
  sEmpty.claim(o1.task.id, 'only-origin', now);
  const tk = sEmpty.tick(now + 16 * MIN);
  const noHelper = sEmpty.rescueTaskNow(o1.task.id, { allowHeartbeatFallback: true }, now + 16 * MIN + 100);
  ok('150% 超时自动 stuck 已登记互助；无其他空闲席位时互助返回 action:help 且不丢互助卡',
    tk.stuck.includes(o1.task.id) && sEmpty.listRescues().total === 1 && noHelper.action === 'help' && noHelper.helpTopic.startsWith('[互助]') && sEmpty.state.decisions.some((x) => x.status === 'open' && x.kind === 'stuck' && x.taskId === o1.task.id));

  // 重启重载持久化
  const sReload = new DynamicScheduler({ path: join(TMP, 'dyn.json'), now: () => now + 300000 });
  ok('重启重载后互助记录与 rescueNotes 持久化保留', sReload.listRescues().total >= 2 && sReload.state.tasks.find((t) => t.id === d.task.id)?.rescueNotes?.length === 1);
} finally {
  rmSync(TMP, { recursive: true, force: true });
}

// [3] 真实 HTTP：POST /api/muse-console/rescue 与 GET /api/muse-console/rescues
{
  const ROOT = mkdtempSync(join(tmpdir(), 'p0-rescue-http-'));
  const controller = new CollabController({
    drivers: [new MockDriver({ id: 'mock-p0-rescue', latencyMs: 10, capabilities: { 'file-write': 0.9 } })],
    sessionsRoot: ROOT,
  });
  const testToken = 'p0-rescue-test-token-0123456789';
  const panel = createPanelServer({
    controller, sessionsRoot: ROOT,
    dynamicSchedulerPath: join(ROOT, '.dynamic-scheduler.json'),
    globalExperiencePath: join(ROOT, 'global-experience.json'),
    dynamicIssueLogDir: join(ROOT, 'muse-issues'),
    dynamicDispatchLogDir: join(ROOT, 'muse-dispatch-log'),
    bridgeToken: testToken,
    schedulerTickIntervalMs: 0,
  });
  const { url } = await panel.listen(0);
  const call = async (method, path, body, auth = false) => {
    const headers = { ...(body !== undefined ? { 'content-type': 'application/json' } : {}) };
    if (auth) headers.authorization = `Bearer ${testToken}`;
    const r = await fetch(url + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  try {
    await call('POST', '/api/muse-console/overflow-config', { autoClaimAllIdle: false });
    await call('POST', '/api/bridge/heartbeat', { seatId: 'http-origin', status: 'idle' }, true);
    await call('POST', '/api/bridge/heartbeat', { seatId: 'http-helper', status: 'idle' }, true);
    const dis = await call('POST', '/api/muse-console/action', { action: 'dispatch', title: 'HTTP卡住互助验证任务', brief: '测试卡住互助', etaMinutes: 5, files: ['tmp/p0-http-rescue.mjs'] });
    const taskId = dis.data?.task?.id || dis.data?.taskId;
    await call('POST', '/api/bridge/claim', { taskId, seatId: 'http-origin' }, true);
    const stuckRep = await call('POST', '/api/bridge/report', { taskId, seatId: 'http-origin', status: 'stuck', conclusion: 'HTTP卡住等互助' }, true);
    await new Promise((r) => setTimeout(r, 20));
    const listP = await call('GET', '/api/muse-console/rescues?status=pending');
    ok('HTTP 报 stuck 后 GET /api/muse-console/rescues 返回该任务的 pending 互助记录与卡住计时',
      stuckRep.status === 200 && listP.status === 200 && listP.data.items.some((x) => x.taskId === taskId && x.status === 'pending' && typeof x.liveStuckDurationMs === 'number'));

    const rs = await call('POST', '/api/muse-console/rescue', { taskId });
    ok('HTTP POST /api/muse-console/rescue 真实派出互助子任务给 http-helper（不抢原席位）',
      rs.status === 200 && rs.data.action === 'switch' && rs.data.seatId === 'http-helper' && Boolean(rs.data.helperTaskId), JSON.stringify(rs.data));

    const helperDone = await call('POST', '/api/bridge/report', { taskId: rs.data.helperTaskId, seatId: 'http-helper', status: 'done', conclusion: '已修复死循环宏并验证通过' }, true);
    const listR = await call('GET', '/api/muse-console/rescues?status=resolved');
    ok('HTTP 互助单报 done 后 GET /api/muse-console/rescues?status=resolved 查到结论回执',
      helperDone.status === 200 && listR.status === 200 && listR.data.items.some((x) => x.taskId === taskId && x.rescueNotes.some((n) => n.conclusion.includes('死循环宏'))));

    const b1 = await call('POST', '/api/muse-console/rescue', {});
    const b2 = await call('POST', '/api/muse-console/rescue', { taskId: 't-not-exist' });
    const b3 = await call('GET', '/api/muse-console/rescues?status=bad');
    const b4 = await call('GET', '/api/muse-console/rescues?limit=0');
    ok('HTTP 参数负向校验：缺 taskId 400、不存在任务 404、非法 status 400、非法 limit 400',
      b1.status === 400 && b2.status === 404 && b3.status === 400 && b4.status === 400, JSON.stringify([b1.status, b2.status, b3.status, b4.status]));
  } finally {
    await panel.close();
    rmSync(ROOT, { recursive: true, force: true });
  }
}

console.log(`\n全部通过：${pass} 项${fail ? `（未通过 ${fail} 项）` : ''}`);
process.exit(fail ? 1 : 0);
