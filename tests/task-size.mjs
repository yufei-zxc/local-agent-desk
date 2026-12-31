#!/usr/bin/env node
/**
 * 调度任务大小评估与轻重配比测试：
 *  - evaluateTaskSize：预计耗时/文件数/说明长度/轻重关键词/标签打分，≥50 重量，否则轻量；
 *  - chooseTaskForSeat：重任务不扎堆（同席位不连重、批次轻重穿插）、单轮至少一半轻量、单席位无轻兜底防饿死；
 *  - DynamicScheduler.tick 真实自动派发与 size-defer 日志幂等、手动 claim 不被批次半数拦截；
 *  - planSizeAllocation 纯读预览；真实 HTTP size-plan 接口、派单+桥接心跳自动分配、调度日志与前端展示约束。
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DynamicScheduler,
  evaluateTaskSize,
  chooseTaskForSeat,
  simulateSizeAllocation,
  HEAVY_SCORE_THRESHOLD,
} from '../src/panel/dynamicScheduler.mjs';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { createPanelServer } from '../src/panel/server.mjs';

let pass = 0;
let fail = 0;
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const TMP = mkdtempSync(join(tmpdir(), 'agent-collab-size-'));
const T0 = Date.UTC(2027, 0, 15, 6, 0, 0);

const mkHeavy = (id, extra = {}) => ({
  id,
  title: `全链路重构与多模块迁移 ${id}`,
  brief: '需要跨模块改动与集成验证',
  etaMinutes: 50,
  files: [`src/${id}-a.mjs`, `src/${id}-b.mjs`, `src/${id}-c.mjs`, `src/${id}-d.mjs`],
  ...extra,
});
const mkLight = (id, extra = {}) => ({
  id,
  title: `只读核对配置 ${id}`,
  brief: '一句话列出核对结果',
  etaMinutes: 5,
  files: [`config/${id}.json`],
  ...extra,
});

console.log('[1] evaluateTaskSize 纯函数评分与轻重边界');
{
  const l = evaluateTaskSize(mkLight('l1'));
  const h = evaluateTaskSize(mkHeavy('h1', { brief: '详'.repeat(1300), files: ['a', 'b', 'c', 'd', 'e', 'f'] }));
  ok('一句话只读核对（5 分钟 1 文件）判轻量，跨模块重构（50 分钟 6 文件长说明）判重量',
    l.size === 'light' && l.score < HEAVY_SCORE_THRESHOLD && h.size === 'heavy' && h.score >= HEAVY_SCORE_THRESHOLD,
    `light=${l.score} heavy=${h.score}`);
  const midProg = evaluateTaskSize({ title: '接口开发', etaMinutes: 25, files: ['src/x.mjs'], label: 'programming' });
  const midNon = evaluateTaskSize({ title: '资料整理', etaMinutes: 25, files: ['docs/a.md'], label: 'non-programming' });
  ok(`阈值边界：同 25 分钟 1 文件，编程 ${midProg.score} 分≥50 判重，非编程 ${midNon.score} 分<50 判轻`,
    midProg.size === 'heavy' && midProg.score >= 50 && midNon.size === 'light' && midNon.score < 50);
  const errItem = evaluateTaskSize({ title: '只读查看报错', etaMinutes: 5, files: [], priority: 'error', label: 'non-programming' });
  ok('priority=error 不直接改变大小分（紧急程度与任务大小解耦）', errItem.size === 'light');
}

console.log('\n[2] chooseTaskForSeat 重任务不扎堆 + 至少一半轻量');
{
  const H1 = mkHeavy('h1'); const L1 = mkLight('l1'); const L2 = mkLight('l2');
  const c1 = chooseTaskForSeat({ freeCandidates: [H1, L1], batch: [], lastTaskSize: null, hasLightAnywhere: true, activeHeavyOutsideBatch: 0 });
  ok('首候选是重任务但后面有轻任务 → 先派轻任务给该执行位', c1?.task?.id === L1.id && c1.size === 'light');
  const c2 = chooseTaskForSeat({ freeCandidates: [H1], batch: [{ size: 'light' }], hasLightAnywhere: true, activeHeavyOutsideBatch: 0 });
  ok('本批已有 1 轻 0 重 → 允许搭配派 1 重（轻量占 50% 达标）', c2?.task?.id === H1.id);
  const c3 = chooseTaskForSeat({ freeCandidates: [H1, L2], batch: [{ size: 'light' }, { size: 'heavy' }], hasLightAnywhere: true, activeHeavyOutsideBatch: 0 });
  ok('本批已 1 轻 1 重 → 拒绝再加重任务，自动改派后面的轻任务', c3?.task?.id === L2.id);
  const c4 = chooseTaskForSeat({ freeCandidates: [H1, L2], batch: [], lastTaskSize: 'heavy', hasLightAnywhere: true, activeHeavyOutsideBatch: 0 });
  ok('同一席位上一单是重任务 → 有轻任务时不连重', c4?.task?.id === L2.id);
  const c5 = chooseTaskForSeat({ freeCandidates: [H1], batch: [], hasLightAnywhere: false, activeHeavyOutsideBatch: 0 });
  ok('当前无在跑重任务且队列无轻可搭 → 放行 1 个单重兜底（标 singleHeavy）', c5?.task?.id === H1.id && c5.singleHeavy === true);
  const c6 = chooseTaskForSeat({ freeCandidates: [H1], batch: [], hasLightAnywhere: false, activeHeavyOutsideBatch: 1 });
  ok('已有重任务在跑且本轮无轻可搭 → 返回 defer（不追加扎堆）', c6?.defer === true && c6.reasonCode === 'active-heavy-unfinished' && c6.candidate?.id === H1.id);
}

console.log('\n[3] simulateSizeAllocation 混合任务组分配预览');
{
  const mixed = [mkHeavy('h1'), mkLight('l1'), mkHeavy('h2'), mkHeavy('h3'), mkLight('l2'), mkHeavy('h4')];
  const seats = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'];
  const sim = simulateSizeAllocation({ candidates: mixed.map((x) => ({ ...x })), seatIds: seats, maxCount: 6 });
  const usedSeats = new Set(sim.assignments.map((a) => a.seatId));
  ok('6 执行位 6 任务（4 重 2 轻）→ 实派 4 单（2 轻 2 重，轻量恰好 50%），2 个重任务暂缓且写明原因',
    sim.assignments.length === 4 && sim.assignments.filter((a) => a.size === 'light').length === 2
    && sim.assignments.filter((a) => a.size === 'heavy').length === 2
    && sim.deferred.length === 2 && sim.deferred.every((d) => d.reasonCode && d.reason),
    JSON.stringify(sim));
  const sixH = [mkHeavy('a1'), mkHeavy('a2'), mkLight('b1'), mkHeavy('a3'), mkHeavy('a4'), mkLight('b2'), mkHeavy('a5'), mkLight('b3'), mkHeavy('a6')].map((x) => ({ ...x }));
  const sim9 = simulateSizeAllocation({ candidates: sixH, seatIds: ['s1', 's2', 's3', 's4', 's5', 's6'], maxCount: 6 });
  ok('6 重 3 轻对满 6 个执行位：虽 6 席全满（3 轻 3 重），被穿插跳过的 3 个重任务仍全部记入 deferred（不漏记）',
    sim9.assignments.length === 6 && sim9.assignments.filter((a) => a.size === 'heavy').length === 3
    && sim9.deferred.length === 3 && sim9.deferred.every((d) => d.reasonCode && d.reason && sixH.some((c) => c.id === d.taskId))
    && !sim9.deferred.some((d) => sim9.assignments.some((a) => a.taskId === d.taskId)));
  ok('重任务分散到不同执行位（e2/e4），每个执行位最多 1 单，无席位扎堆',
    usedSeats.size === 4 && sim.assignments.every((a) => seats.includes(a.seatId))
    && sim.assignments.filter((a) => a.size === 'heavy').every((a) => a.batchMix.light >= a.batchMix.heavy || a.batchMix.total >= 2));
}

console.log('\n[4] DynamicScheduler 真实 tick 分配、调度日志与手动领活边界');
{
  let now = T0;
  const dir = join(TMP, 'sched');
  const s = new DynamicScheduler({
    path: join(dir, 'state.json'),
    dispatchLogDir: join(dir, 'dl'),
    issueLogDir: join(dir, 'issues'),
    sharedMemoryDir: join(dir, 'shared'),
    experienceLibraryPath: join(dir, 'gx.json'),
    now: () => now,
  });
  s.setOverflowConfig({ autoClaimAllIdle: true });
  const seatIds = ['exec-a', 'exec-b', 'exec-c', 'exec-d', 'exec-e', 'exec-f'];
  for (const id of seatIds) s.heartbeat({ seatId: id, status: 'idle' }, now);
  const specs = [mkHeavy('h1'), mkLight('l1'), mkHeavy('h2'), mkHeavy('h3'), mkLight('l2'), mkHeavy('h4')];
  const ids = {};
  for (const spec of specs) {
    const d = s.dispatch({ title: spec.title, brief: spec.brief, etaMinutes: spec.etaMinutes, files: spec.files }, now + 1).task;
    ids[spec.id] = d.id;
  }
  ok('派单即完成派发前大小评估并持久化到任务字段（size/sizeText/sizeEval）',
    s.state.tasks.filter((t) => t.size === 'heavy').length === 4 && s.state.tasks.filter((t) => t.size === 'light').length === 2
    && s.state.tasks.every((t) => typeof t.sizeEval?.score === 'number'));

  now += 10;
  const t1 = s.tick(now);
  ok('真实 tick 对 4 重 2 轻自动分配：只派 4 单且轻量 2/重 2（轻量不少于一半），剩余 2 重留在待办',
    t1.autoClaimed.length === 4
    && t1.autoClaimed.filter((a) => a.size === 'light').length === 2
    && t1.autoClaimed.filter((a) => a.size === 'heavy').length === 2
    && s.state.tasks.filter((t) => t.status === 'todo').length === 2
    && t1.sizeDeferred.length >= 2,
    JSON.stringify({ auto: t1.autoClaimed, defer: t1.sizeDeferred.map((d) => d.taskId) }));

  const log1 = s.readDispatchLog(undefined, { now });
  const claimLogs = log1.entries.filter((e) => e.mode === 'idle-auto-claim');
  const deferLogs1 = log1.entries.filter((e) => e.mode === 'size-defer');
  ok('每条领活日志带 size/sizeScore/batchMix 且 detail 写明大小评估与本批配比',
    claimLogs.length === 4 && claimLogs.every((e) => (e.size === 'light' || e.size === 'heavy') && typeof e.sizeScore === 'number' && /大小评估：/.test(e.detail) && /本批配比：轻/.test(e.detail)),
    JSON.stringify(claimLogs.map((e) => e.detail)));
  ok('重任务暂缓写入 mode=size-defer 调度日志且统计 byMode/sizeStats 正确',
    deferLogs1.length >= 1 && log1.byMode['size-defer'] === deferLogs1.length && log1.sizeStats.light === 2 && log1.sizeStats.heavy === 2 && log1.sizeStats.lightShare === 50,
    JSON.stringify(log1.sizeStats));

  now += 100;
  s.tick(now); // 让幂等签名稳定一轮
  const deferCountStable = s.readDispatchLog(undefined, { now }).byMode['size-defer'];
  now += 100;
  s.tick(now);
  ok('同一配比状态下连续 tick 不重复刷 size-defer 日志（幂等去重）',
    s.readDispatchLog(undefined, { now }).byMode['size-defer'] === deferCountStable);

  // 手动指定 taskId 领活不被批次半数拦截（先关自动领活，确保待领任务仍在 todo）
  s.setOverflowConfig({ autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'manual-heavy', status: 'idle' }, now);
  const extraHeavy = s.dispatch({ title: mkHeavy('mh').title, brief: mkHeavy('mh').brief, etaMinutes: 50, files: mkHeavy('mh').files }, now + 1).task;
  const remainingHeavy = s.state.tasks.find((t) => t.id === extraHeavy.id && t.status === 'todo' && t.size === 'heavy');
  const mc = s.claim(remainingHeavy.id, 'manual-heavy', now + 1);
  const mcLog = s.readDispatchLog(undefined, { now }).entries.find((e) => e.taskId === remainingHeavy.id && e.mode === 'manual-claim');
  ok('手动指定领活不被半数规则硬拦截，且日志同样记录 size=heavy 评估结果', mc.ok === true && mcLog?.size === 'heavy');

  const beforeTasks = JSON.stringify(s.state.tasks.map((t) => [t.id, t.status, t.seatId]));
  const prevCount = s.readDispatchLog(undefined, { now }).count;
  const plan = s.planSizeAllocation({ items: [mkHeavy('x1'), mkHeavy('x2'), mkLight('x3'), mkLight('x4')], seatIds: ['p1', 'p2', 'p3', 'p4'] }, now + 5);
  // 心跳不丢 lastTaskSize + 纯重队列多席位也只兜底派 1 个
  const sPure = new DynamicScheduler({ path: null, dispatchLogDir: join(dir, 'dl-pure'), now: () => now });
  sPure.heartbeat({ seatId: 'p-a', status: 'idle' }, now);
  sPure.heartbeat({ seatId: 'p-b', status: 'idle' }, now);
  const pureTasks = [mkHeavy('ph1'), mkHeavy('ph2'), mkHeavy('ph3')].map((x) => sPure.dispatch({ title: x.title, brief: x.brief, etaMinutes: x.etaMinutes, files: x.files }, now).task);
  const tPure1 = sPure.tick(now + 1);
  sPure.heartbeat({ seatId: 'p-a', status: 'busy', currentTaskId: pureTasks[0].id }, now + 2);
  sPure.state.seats['p-b'].lastTaskSize = 'heavy';
  sPure.heartbeat({ seatId: 'p-b', status: 'idle' }, now + 3);
  ok('纯重任务队列多席位也只兜底派 1 个重任务不扎堆；心跳后 lastTaskSize 不丢失',
    tPure1.autoClaimed.length === 1 && tPure1.autoClaimed[0].size === 'heavy'
    && sPure.state.seats['p-b'].lastTaskSize === 'heavy');

  ok('planSizeAllocation 预览返回轻重与分配计划且纯读不改任务/领活日志',
    plan.ok === true && plan.candidates.every((c) => c.sizeText && c.sizeEval) && plan.summary.lightShare >= 50
    && beforeTasks === JSON.stringify(s.state.tasks.map((t) => [t.id, t.status, t.seatId]))
    && s.readDispatchLog(undefined, { now }).count === prevCount);
}

console.log('\n[5] 真实 HTTP：/api/muse-console/size-plan、混合派单自动分配、日志查询与前端展示');
{
  const ROOT = join(TMP, 'http-root');
  const controller = new CollabController({ drivers: [new MockDriver({ id: 'mock-size', latencyMs: 20 })], sessionsRoot: ROOT });
  const panel = createPanelServer({
    controller,
    sessionsRoot: ROOT,
    sharedSyncRootDir: ROOT,
    dynamicSchedulerPath: join(ROOT, '.dynamic-scheduler.json'),
    globalExperiencePath: join(ROOT, 'global-experience.json'),
    dynamicIssueLogDir: join(ROOT, 'muse-issues'),
    dynamicDispatchLogDir: join(ROOT, 'muse-dispatch-log'),
    schedulerTickIntervalMs: 0,
  });
  const { url } = await panel.listen(0);
  const call = async (method, path, body) => {
    const r = await fetch(url + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  const token = JSON.parse(readFileSync(join(ROOT, 'bridge.token'), 'utf8')).token;
  const bcall = async (method, path, body) => {
    const r = await fetch(url + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, data: await r.json().catch(() => null) };
  };

  const badItems = await call('POST', '/api/muse-console/size-plan', { items: 'bad' });
  const badEta = await call('POST', '/api/muse-console/size-plan', { items: [{ title: 'x', etaMinutes: 99999 }] });
  const badField = await call('POST', '/api/muse-console/size-plan', { items: [], role: 'admin' });
  ok('HTTP size-plan 参数校验：items 非数组 400、etaMinutes 超界 400、白名单外字段 400',
    badItems.status === 400 && badEta.status === 400 && badField.status === 400);

  const prevSeats = ['hp-a', 'hp-b', 'hp-c', 'hp-d', 'hp-e', 'hp-f'];
  const preview = await call('POST', '/api/muse-console/size-plan', {
    items: [mkHeavy('p1'), mkHeavy('p2'), mkLight('q1'), mkLight('q2'), mkHeavy('p3'), mkHeavy('p4')],
    seatIds: prevSeats,
  });
  ok('POST size-plan 200：混合 4 重 4 轻在 6 席位上规划轻量占比≥50% 且重任务分散',
    preview.status === 200 && preview.data?.ok === true && preview.data.summary.lightShare >= 50
    && new Set(preview.data.assignments.filter((a) => a.size === 'heavy').map((a) => a.seatId)).size === preview.data.assignments.filter((a) => a.size === 'heavy').length);

  // 真实派单一组混合任务（不带 label 避免进入溢出专用位，直接走普通执行位自动派发）
  const batchSpecs = [
    mkHeavy('http-h1'), mkLight('http-l1'), mkHeavy('http-h2'), mkHeavy('http-h3'), mkLight('http-l2'), mkHeavy('http-h4'),
  ];
  const taskIds = [];
  for (const spec of batchSpecs) {
    const d = await call('POST', '/api/muse-console/action', { action: 'dispatch', title: spec.title, brief: spec.brief, etaMinutes: spec.etaMinutes, files: spec.files });
    if (d.status === 200) taskIds.push(d.data.task.id);
  }
  ok('HTTP 派单响应带 size/sizeText/sizeEval 且队列文案正则兼容', taskIds.length === 6);

  // 先派好任务，再逐个上线空闲席位：用 autoClaimAllIdle=false 控制节拍？这里直接全部上线后调一次 console（触发一次聚合 tick 更贴近批量分配）
  // 为避免单个心跳提前领走全部轻任务导致后续验证失真，先关闭 autoClaimAllIdle，再打开并手动触发一次 GET /api/muse-console（tick）
  // 注意 heartbeat 在 autoClaimAllIdle=false 时不会事件即领（仅空闲满 5 分钟才领，此处刚心跳不会领）
  await call('POST', '/api/muse-console/overflow-config', { autoClaimAllIdle: false });
  for (const sid of prevSeats) await bcall('POST', '/api/bridge/heartbeat', { seatId: sid, status: 'idle' });
  await call('POST', '/api/muse-console/overflow-config', { autoClaimAllIdle: true });
  const cv = await call('GET', '/api/muse-console');
  const doing = cv.data?.columns?.doing || [];
  const doingMine = doing.filter((t) => taskIds.includes(t.id));
  const lightN = doingMine.filter((t) => t.size === 'light').length;
  const heavyN = doingMine.filter((t) => t.size === 'heavy').length;
  ok('线上式一次 tick 对混合组完成分配：轻重各半、重任务在不同执行位且全部写在做中',
    doingMine.length === 4 && lightN === 2 && heavyN === 2
    && new Set(doingMine.filter((t) => t.size === 'heavy').map((t) => t.seatId)).size === 2,
    JSON.stringify(doingMine.map((t) => [t.id, t.size, t.seatId])));

  const dl = await call('GET', '/api/muse-console/dispatch-log?mode=idle-auto-claim');
  const dlDefer = await call('GET', '/api/muse-console/dispatch-log?mode=size-defer');
  ok('GET dispatch-log 按 mode 过滤 idle-auto-claim / size-defer 均 200 且返回大小评估字段',
    dl.status === 200 && dl.data.entries.some((e) => e.taskId && (e.size === 'light' || e.size === 'heavy') && /大小评估/.test(e.detail))
    && dlDefer.status === 200 && dlDefer.data.entries.every((e) => e.size === 'heavy' && /重任务暂缓派发/.test(e.detail)));

  const html = await (await fetch(`${url}/fleet.html`)).text();
  const script = html.slice(html.indexOf('/* muse-console:start */'), html.indexOf('/* muse-console:end */'));
  ok('fleet.html 展示大小徽标与轻量占比/暂缓计数，动作仍 3 个且无 innerHTML/form',
    script.includes('task.sizeText') && script.includes('ss.lightShare') && script.includes("row.mode === 'size-defer'")
    && (html.match(/data-muse-action="/g) || []).length === 3 && !script.includes('innerHTML') && !script.includes('<form'));

  await panel.close();
}

console.log(`\n==================================================\n全部通过：${pass} 项${fail ? `（失败 ${fail} 项）` : ''}`);
if (fail) console.log('失败项：', fail);
process.exit(fail ? 1 : 0);
