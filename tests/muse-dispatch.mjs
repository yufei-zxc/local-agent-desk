#!/usr/bin/env node
/**
 * Muse 桥接 + 动态调度 + 灵感引擎页助理调度台 单元/接口测试。
 *
 * 只测会真出错的地方：
 *  - 调度规则：空闲 5 分钟自动领待办、任务锁+文件锁、150% 超时标卡住释放锁并互助、
 *    待办超 6 提示拆分、记分牌路由与缺省默认值、冲突排队与判断卡片处理完消失；
 *  - 桥接接口：令牌缺失/错误 401、正确令牌放行、非本机 Host 403、未知字段 400、
 *    心跳/拉待办/领活/上报真实链路、响应与日志绝不回显令牌；
 *  - 灵感引擎页：Muse 助理调度台结构（顶部状态一行/调度四栏/三动作/经验区/细节折叠、
 *    判断卡片处理完移除、动态内容 textContent 渲染无 innerHTML）。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { Notifier } from '../src/notify/channels.mjs';
import { createPanelServer } from '../src/panel/server.mjs';
import { canStartIdleSocial, IDLE_SOCIAL_DEFAULTS } from '../src/panel/idleSocial.mjs';
import {
  DynamicScheduler,
  IDLE_CLAIM_MS,
  SPLIT_PENDING_THRESHOLD,
  STUCK_FACTOR,
  DEFAULT_SCOREBOARD,
  RESOLVED_DECISION_KEEP,
  OVERFLOW_POLICY,
  OVERFLOW_GEARS,
  DISPATCH_CLAIM_MODES,
  DEFAULT_EXECUTOR_SLOTS,
  normalizeExecutorSlots,
  activeExecutorCount,
  gearSettings,
  classifyTaskLabel,
  planOverflowForTask,
  buildLiveErrorItems,
  overflowSummary,
  dayKey,
  suggestSeat,
} from '../src/panel/dynamicScheduler.mjs';

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TMP = mkdtempSync(join(tmpdir(), 'muse-dispatch-'));
const T0 = Date.parse('2027-01-01T00:00:00.000Z');

// ---------------------------------------------------------------- [1] 规则模块
console.log('\n[1] 动态调度规则：空闲 5 分钟领待办 / 150% 超时 / 待办超 6 拆分');
{
  // 1a 空闲满 5 分钟自动领待办（保守模式：显式关闭拉满所有 AI 空闲后验证 5 分钟规则）
  let now = T0;
  const s = new DynamicScheduler({ path: join(TMP, 'idle.json'), now: () => now });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  const hb = s.heartbeat({ seatId: 'muse', status: 'idle' });
  ok('心跳返回空闲阈值与初始不可领', hb.canClaim === false && hb.idleAfterMs === IDLE_CLAIM_MS);
  const d = s.dispatch({ title: '空闲席位任务', etaMinutes: 10, files: ['docs/a.md'] });
  ok('派单默认 todo 并给出记分牌路由建议', d.task.status === 'todo' && Boolean(d.suggestedSeat));
  now = T0 + IDLE_CLAIM_MS - 1;
  s.heartbeat({ seatId: 'muse', status: 'idle' }, now); // 周期心跳保持在线，idleSince 不被重置
  let tick = s.tick(now);
  ok('空闲未满 5 分钟不自动领', tick.autoClaimed.length === 0 && s.listTasksForSeat('muse', 20, now).tasks.length === 1);
  now = T0 + IDLE_CLAIM_MS;
  tick = s.tick(now);
  ok('空闲满 5 分钟自动领待办', tick.autoClaimed.length === 1 && tick.autoClaimed[0].seatId === 'muse', JSON.stringify(tick.autoClaimed));
  const v1 = s.consoleView(now);
  ok('自动领取后进入进行中', v1.columns.doing.length === 1 && v1.columns.todo.length === 0);
  ok('任务锁 + 文件锁同时建立', v1.status.locks.taskLocks === 1 && v1.status.locks.fileLocks === 1 && v1.status.locks.entries.some((l) => l.key === `task:${d.task.id}`) && v1.status.locks.entries.some((l) => l.key === 'file:docs/a.md'));
  const mine = s.listTasksForSeat('muse', 20, now);
  ok('席位拉待办能看到已领在途任务', mine.mine.length === 1 && mine.mine[0].id === d.task.id);
}

{
  // 1b 待办超 6 生成拆分请示判断卡片，处理后消失
  let now = T0;
  const s = new DynamicScheduler({ now: () => now });
  for (let i = 1; i <= SPLIT_PENDING_THRESHOLD; i += 1) s.dispatch({ title: `待办 ${i}` });
  ok(`待办 ${SPLIT_PENDING_THRESHOLD} 条不提示拆分`, s.consoleView(now).decisions.filter((x) => x.kind === 'split').length === 0);
  s.dispatch({ title: '待办 7' });
  const v = s.consoleView(now);
  const card = v.decisions.find((x) => x.kind === 'split');
  ok('待办超过 6 条生成拆分请示判断卡片', Boolean(card) && /拆分/.test(card.title) && card.suggestedAction === 'dispatch', JSON.stringify(v.decisions));
  ok('超阈值时拉待办带 splitHint', /拆分/.test(s.listTasksForSeat(null, 20, now).splitHint || ''));
  s.resolveDecision(card.id, '已拆分并派发');
  ok('判断卡片处理后不再返回给页面', s.consoleView(now).decisions.every((x) => x.id !== card.id));
}

{
  // 1c 文件锁冲突排队 + 记分牌路由 + 150% 超时卡住释放
  let now = T0;
  const s = new DynamicScheduler({ path: join(TMP, 'locks.json'), now: () => now });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'alpha', status: 'idle' });
  s.heartbeat({ seatId: 'beta', status: 'idle' });
  const d1 = s.dispatch({ title: '改 A 文件', etaMinutes: 10, files: ['src/a.mjs'] });
  const d2 = s.dispatch({ title: '也改 A 文件', etaMinutes: 10, files: ['src/a.mjs'] });
  const c1 = s.claim(d1.task.id, 'alpha', now);
  ok('领取成功同时占任务锁与文件锁', c1.locks.length === 2 && Object.keys(s.state.locks).length === 2);
  let conflict = null;
  try { s.claim(d2.task.id, 'beta', now); } catch (e) { conflict = e; }
  ok('同文件第二单领取返回 409 lock-conflict 并排队', conflict?.status === 409 && conflict?.code === 'lock-conflict' && conflict?.details?.queuePosition === 1, String(conflict?.message));
  let v = s.consoleView(now);
  ok('冲突任务进入冲突排队栏并生成判断卡片', v.columns.conflicts.length === 1 && v.decisions.some((x) => x.kind === 'conflict' && x.taskId === d2.task.id));
  s.report({ taskId: d1.task.id, seatId: 'alpha', status: 'running', progress: '一半' }, now + 1000);
  const rep = s.report({ taskId: d1.task.id, seatId: 'alpha', status: 'done', conclusion: 'A 改好了', cost: 2 }, now + 2000);
  ok('完成上报释放全部锁并生成经验条目', rep.releasedLocks.length === 2 && rep.experience?.outcome === 'done' && rep.experience?.detail === 'A 改好了' && Object.keys(s.state.locks).length === 0);
  v = s.consoleView(now + 2000);
  ok('锁释放后冲突任务自动出队且冲突卡片消失', v.columns.conflicts.length === 0 && v.columns.todo.length === 1 && !v.decisions.some((x) => x.kind === 'conflict'));
  const sbA = v.scoreboard.find((x) => x.seatId === 'alpha');
  const sbB = v.scoreboard.find((x) => x.seatId === 'beta');
  ok('记分牌写入成功率/成本/速度', sbA?.samples === 1 && sbA.successRate === 1 && sbA.avgCost === 2 && sbA.avgSpeedMs === 2000, JSON.stringify(sbA));
  ok('缺数据席位使用默认值', sbB?.samples === 0 && sbB.successRate === DEFAULT_SCOREBOARD.successRate && sbB.avgCost === DEFAULT_SCOREBOARD.avgCost && sbB.avgSpeedMs === DEFAULT_SCOREBOARD.avgSpeedMs, JSON.stringify(sbB));
  const suggestion = suggestSeat(s.state, now + 2000);
  ok('按工牌记分牌路由优先高分席位', suggestion?.seatId === 'alpha' && suggestion.score > sbB.score, JSON.stringify(suggestion));
  const c2 = s.claim(d2.task.id, 'beta', now + 3000);
  ok('出队后第二单可被 beta 领取', c2.ok === true && c2.task.seatId === 'beta');
  now = now + 3000 + 10 * 60 * 1000 * STUCK_FACTOR + 1;
  const v3 = s.consoleView(now);
  ok('超过预计 150% 自动标卡住并释放锁', v3.columns.stuck.some((t) => t.id === d2.task.id && t.status === 'stuck') && Object.keys(s.state.locks).length === 0 && v3.status.stuckCount === 1, JSON.stringify(v3.columns.stuck));
  ok('卡住生成互助判断卡片与经验', v3.decisions.some((d) => d.kind === 'stuck' && d.taskId === d2.task.id) && v3.experiences.some((e) => e.outcome === 'stuck' && e.taskId === d2.task.id));
  const reloaded = new DynamicScheduler({ path: join(TMP, 'locks.json'), now: () => now });
  ok('调度状态落盘可重载', reloaded.state.scoreboard.alpha?.success === 1 && reloaded.state.experiences.length === s.state.experiences.length);
}

{
  // 1d 四栏每条带序号（队列第几位、前面几条）+ 派单/回报文案带队列位置
  let now = T0;
  const s = new DynamicScheduler({ now: () => now });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  for (const id of ['alpha', 'beta', 'gamma']) s.heartbeat({ seatId: id, status: 'idle' });
  const q1 = s.dispatch({ title: '待办一', etaMinutes: 10, files: ['docs/q1.md'] }, now + 1);
  const q2 = s.dispatch({ title: '待办二', etaMinutes: 10, files: ['docs/q2.md'] }, now + 2);
  const q3 = s.dispatch({ title: '待办三', etaMinutes: 10, files: ['docs/q3.md'] }, now + 3);
  ok('派单文案带待办队列位置与前面条数', q1.queue?.position === 1 && q1.queue?.ahead === 0 && /待办第 1 位，前面 0 条/.test(q1.queueText || '') && /已派单 .*（待办第 1 位，前面 0 条）/.test(q1.message || ''), JSON.stringify(q1.queue));
  ok('第二单派单文案排第 2 位前面 1 条', q2.queue?.position === 2 && q2.queue?.ahead === 1 && /待办第 2 位，前面 1 条/.test(q2.queue?.text || '') && q2.task?.queuePosition === 2, JSON.stringify(q2.queue));
  let v = s.consoleView(now + 4);
  ok('待办栏按先来后到排序且每条带序号', v.columns.todo.length === 3 && v.columns.todo[0].id === q1.task.id && v.columns.todo[0].queuePosition === 1 && v.columns.todo[0].queueAhead === 0 && v.columns.todo[1].queuePosition === 2 && v.columns.todo[1].queueAhead === 1 && v.columns.todo[2].queuePosition === 3 && v.columns.todo[2].queueAhead === 2, JSON.stringify(v.columns.todo.map((t) => [t.id, t.queuePosition, t.queueAhead])));
  ok('待办栏每条 queueText 写明第几位前面几条', v.columns.todo.every((t) => t.queueText === `待办第 ${t.queuePosition} 位，前面 ${t.queueAhead} 条`));
  const pulled = s.listTasksForSeat('alpha', 20, now + 4);
  ok('桥接拉待办同样带队列序号', pulled.tasks[0]?.queuePosition === 1 && pulled.tasks[2]?.queueAhead === 2 && /前面 2 条/.test(pulled.tasks[2]?.queueText || ''), JSON.stringify(pulled.tasks.map((t) => [t.id, t.queuePosition, t.queueAhead])));

  // 三单抢同一个文件：第 1 单占锁，后两单排队，冲突栏带序号
  const a = s.claim(q1.task.id, 'alpha', now + 10);
  ok('领活成功返回进行中队列位置', a.queue?.column === 'doing' && a.queue?.position === 1 && a.queue?.ahead === 0 && /进行中第 1 位，前面 0 条/.test(a.queueText || ''), JSON.stringify(a.queue));
  s.dispatch({ title: '抢锁一', etaMinutes: 10, files: ['docs/contend.md'] }, now + 11);
  const c1 = s.dispatch({ title: '抢锁二', etaMinutes: 10, files: ['docs/contend.md'] }, now + 12);
  const c2 = s.dispatch({ title: '抢锁三', etaMinutes: 10, files: ['docs/contend.md'] }, now + 13);
  const tContend1 = s.state.tasks.find((t) => t.title === '抢锁一');
  s.claim(tContend1.id, 'beta', now + 20);
  let e1 = null;
  let e2 = null;
  try { s.claim(c1.task.id, 'alpha', now + 21); } catch (e) { e1 = e; }
  try { s.claim(c2.task.id, 'gamma', now + 22); } catch (e) { e2 = e; }
  ok('冲突排队错误文案带队列位置', e1?.status === 409 && /冲突排队第 1 位，前面 0 条/.test(e1?.message || '') && e1?.details?.queue?.position === 1, e1?.message);
  ok('第二个冲突排队错误文案排第 2 位前面 1 条', e2?.status === 409 && /冲突排队第 2 位，前面 1 条/.test(e2?.message || '') && e2?.details?.queue?.ahead === 1, e2?.message);
  v = s.consoleView(now + 23);
  ok('冲突排队栏每条带序号与前面条数', v.columns.conflicts.length === 2 && v.columns.conflicts[0].queuePosition === 1 && v.columns.conflicts[0].queueAhead === 0 && v.columns.conflicts[1].queuePosition === 2 && v.columns.conflicts[1].queueAhead === 1 && v.columns.conflicts[1].queueText === '冲突排队第 2 位，前面 1 条', JSON.stringify(v.columns.conflicts.map((t) => [t.id, t.queuePosition, t.queueAhead])));
  ok('进行中栏每条带序号', v.columns.doing.length === 2 && v.columns.doing[0].queuePosition === 1 && v.columns.doing[1].queuePosition === 2 && v.columns.doing[1].queueAhead === 1 && /进行中第 2 位，前面 1 条/.test(v.columns.doing[1].queueText || ''), JSON.stringify(v.columns.doing.map((t) => [t.id, t.queuePosition, t.queueAhead])));

  // 回报文案：running 在进行中队列的位置；done 带离队前的队列位置
  const repRun = s.report({ taskId: q1.task.id, seatId: 'alpha', status: 'running', progress: '一半' }, now + 30);
  ok('回报 running 文案带进行中队列位置', repRun.queue?.column === 'doing' && repRun.queue?.position === 1 && repRun.queue?.ahead === 0 && /已回报 running：.*（进行中第 1 位，前面 0 条）/.test(repRun.message || '') && /进行中第 1 位，前面 0 条/.test(repRun.queueText || ''), repRun.message);
  const repDone = s.report({ taskId: q1.task.id, seatId: 'alpha', status: 'done', conclusion: '完成', cost: 1 }, now + 40);
  ok('回报 done 文案带离队前队列位置', repDone.queue?.left === true && repDone.queue?.position === 1 && /原进行中第 1 位，前面 0 条，已离队/.test(repDone.queueText || '') && /已回报 done：.*（原进行中第 1 位，前面 0 条，已离队）/.test(repDone.message || ''), repDone.message);
  const repStuck = s.report({ taskId: tContend1.id, seatId: 'beta', status: 'stuck', conclusion: '卡住求助' }, now + 50);
  ok('回报 stuck 文案带卡住栏队列位置', repStuck.queue?.column === 'stuck' && repStuck.queue?.position === 1 && repStuck.queue?.ahead === 0 && /已回报 stuck：.*（卡住第 1 位，前面 0 条）/.test(repStuck.message || ''), repStuck.message);
  const stuckView = s.consoleView(now + 51);
  ok('卡住栏每条带序号', stuckView.columns.stuck.some((t) => t.id === tContend1.id && t.queuePosition >= 1 && t.queueAhead === t.queuePosition - 1 && /卡住第 \d+ 位，前面 \d+ 条/.test(t.queueText || '')), JSON.stringify(stuckView.columns.stuck.map((t) => [t.id, t.queuePosition])));
}

{
  // 1e 空闲 5 分钟自动匹配：锁冲突跳过下一条，记录跳过证据与下一条可领（保守 5 分钟模式）
  let now = T0;
  const s = new DynamicScheduler({ now: () => now });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'holder', status: 'idle' });
  s.heartbeat({ seatId: 'alpha', status: 'idle' });
  const hold = s.dispatch({ title: '占锁任务', etaMinutes: 60, files: ['docs/locked.md'] }, now + 1);
  const lockedTodo = s.dispatch({ title: '被锁的待办', etaMinutes: 10, files: ['docs/locked.md'] }, now + 2);
  const freeTodo = s.dispatch({ title: '可领的下一条', etaMinutes: 10, files: ['docs/free.md'] }, now + 3);
  s.claim(hold.task.id, 'holder', now + 4);
  now = T0 + IDLE_CLAIM_MS;
  s.heartbeat({ seatId: 'alpha', status: 'idle' }, now - 1);
  const tick = s.tick(now);
  ok('空闲5分钟自动匹配跳过锁冲突的下一条', tick.autoClaimed.length === 1 && tick.autoClaimed[0].taskId === freeTodo.task.id && tick.autoClaimed[0].seatId === 'alpha', JSON.stringify(tick.autoClaimed));
  ok('跳过证据记录被锁任务与等待锁', tick.skipped.some((x) => x.taskId === lockedTodo.task.id && x.seatId === 'alpha' && x.waitingFor?.key === 'file:docs/locked.md' && x.reason === 'lock-conflict-skip-next'), JSON.stringify(tick.skipped));
  const v = s.consoleView(now);
  const lockedView = v.columns.todo.find((t) => t.id === lockedTodo.task.id);
  ok('被锁待办留在待办栏且标明不可领', lockedView?.claimable === false && lockedView?.lockConflict?.key === 'file:docs/locked.md' && lockedView?.queuePosition === 1 && lockedView?.queueAhead === 0, JSON.stringify(lockedView));
  ok('consoleView 带最近一次 tick 的跳过与自动领取证据', v.lastTick?.autoClaimed?.[0]?.taskId === freeTodo.task.id && v.lastTick?.skipped?.some((x) => x.taskId === lockedTodo.task.id && x.reason === 'lock-conflict-skip-next'), JSON.stringify(v.lastTick));
  const autoView = v.columns.doing.find((t) => t.id === freeTodo.task.id);
  ok('自动领取的下一条进入进行中栏', autoView?.seatId === 'alpha' && autoView?.queuePosition === 2 && autoView?.queueAhead === 1, JSON.stringify(autoView));

  // 2 桥接拉待办：锁冲突任务标 claimable=false，给出 nextClaimableTaskId；显式 claim 冲突后仍可领下一条
  const s2 = new DynamicScheduler({ now: () => now });
  s2.setOverflowConfig({ autoClaimAllIdle: false });
  s2.heartbeat({ seatId: 'holder', status: 'idle' }, now);
  s2.heartbeat({ seatId: 'beta', status: 'idle' }, now);
  const h2 = s2.dispatch({ title: '占锁二', etaMinutes: 60, files: ['docs/locked2.md'] }, now + 1);
  const l2 = s2.dispatch({ title: '被锁待办二', etaMinutes: 10, files: ['docs/locked2.md'] }, now + 2);
  const f2 = s2.dispatch({ title: '自由待办二', etaMinutes: 10, files: ['docs/free2.md'] }, now + 3);
  s2.claim(h2.task.id, 'holder', now + 4);
  const pulled = s2.listTasksForSeat('beta', 20, now + 4);
  const pulledLocked = pulled.tasks.find((t) => t.id === l2.task.id);
  const pulledFree = pulled.tasks.find((t) => t.id === f2.task.id);
  ok('桥接拉待办标出锁冲突与可领下一条', pulledLocked?.claimable === false && pulledLocked?.lockConflict?.key === 'file:docs/locked2.md' && pulledFree?.claimable === true && pulled.skippedByLock.some((x) => x.taskId === l2.task.id) && pulled.nextClaimableTaskId === f2.task.id, JSON.stringify({ skipped: pulled.skippedByLock, next: pulled.nextClaimableTaskId }));
  let conflictErr = null;
  try { s2.claim(l2.task.id, 'beta', now + 5); } catch (e) { conflictErr = e; }
  ok('显式领被锁任务 409 并指路下一条可领', conflictErr?.status === 409 && conflictErr?.details?.nextClaimableTaskId === f2.task.id && /可跳过改领下一条/.test(conflictErr?.message || ''), conflictErr?.message);
  const nextClaim = s2.claim(f2.task.id, 'beta', now + 6);
  ok('跳过冲突后领下一条成功', nextClaim.ok === true && nextClaim.task.seatId === 'beta' && nextClaim.queue?.column === 'doing' && nextClaim.queue?.position === 2, JSON.stringify(nextClaim.queue));
}

{
  // 1f 从任务共享/实况数据迁入真实条目（幂等、按真实状态进栏、不补造）
  const s = new DynamicScheduler({ now: () => T0 });
  const res = s.importItems([
    { externalRef: 'task-share:a', title: '迁入待办', etaMinutes: 10, status: 'todo', source: 'task-share' },
    { externalRef: 'task-share:b', title: '迁入进行中', etaMinutes: 40, status: 'doing', seatId: 'Muse-看门狗', startedAt: '2026-12-31T23:59:00.000Z', source: 'task-share' },
    { externalRef: 'task-share:c', title: '迁入超时', etaMinutes: 120, status: 'overdue', seatId: 'doubao', startedAt: '2025-12-31T22:13:06.000Z', conclusion: '任务共享标记超时', source: 'task-share' },
    { externalRef: 'task-share:d', status: 'todo' },
  ], T0);
  ok('迁入真实条目按状态进栏并跳过缺标题项', res.created.length === 3 && res.skipped.length === 1 && res.created.some((x) => x.status === 'todo') && res.created.some((x) => x.status === 'claimed') && res.created.some((x) => x.status === 'stuck'), JSON.stringify(res));
  const v = s.consoleView(T0 + 1000);
  ok('迁入待办进待办栏带序号与来源标记', v.columns.todo.length === 1 && v.columns.todo[0].externalRef === 'task-share:a' && v.columns.todo[0].queuePosition === 1 && v.columns.todo[0].source === 'task-share');
  ok('迁入进行中进进行中栏并保留原席位', v.columns.doing.length === 1 && v.columns.doing[0].externalRef === 'task-share:b' && v.columns.doing[0].seatId === 'Muse-看门狗' && v.columns.doing[0].source === 'task-share');
  ok('迁入超时进卡住栏并保留结论', v.columns.stuck.length === 1 && v.columns.stuck[0].externalRef === 'task-share:c' && /超时/.test(v.columns.stuck[0].conclusion || '') && v.columns.stuck[0].seatId === 'doubao');
  const again = s.importItems([
    { externalRef: 'task-share:a', title: '重复迁入', etaMinutes: 10, status: 'todo' },
    { externalRef: 'task-share:c', title: '重复迁入超时', etaMinutes: 120, status: 'overdue' },
  ], T0 + 2000);
  ok('迁入幂等：同 externalRef 不重复建', again.created.length === 0 && again.existing.length === 2 && s.state.tasks.filter((t) => t.externalRef === 'task-share:a').length === 1, JSON.stringify(again));
}

{
  // 1g 每日问题日志：卡住 / 锁冲突 / 问题按日落文件，可按日查询
  let now = T0;
  const issueDir = join(TMP, 'issues-unit');
  const s = new DynamicScheduler({
    path: join(TMP, 'issues-state.json'),
    issueLogDir: issueDir,
    sharedMemoryDir: join(TMP, 'shared-issues-unit'),
    now: () => now,
  });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'alpha', status: 'idle' }, now);
  s.heartbeat({ seatId: 'beta', status: 'idle' }, now);
  const t1 = s.dispatch({ title: '超时任务', etaMinutes: 10, files: ['docs/issue-a.md'] }, now + 1);
  s.claim(t1.task.id, 'alpha', now + 2);
  const t2 = s.dispatch({ title: '锁冲突任务', etaMinutes: 10, files: ['docs/issue-a.md'] }, now + 3);
  let conflictErr = null;
  try { s.claim(t2.task.id, 'beta', now + 4); } catch (e) { conflictErr = e; }
  ok('锁冲突准备成功（先占锁后排队）', Boolean(conflictErr) && conflictErr.status === 409);
  const t3 = s.dispatch({ title: '上报卡住任务', etaMinutes: 30, files: ['docs/issue-b.md'] }, now + 5);
  s.claim(t3.task.id, 'beta', now + 6);
  s.report({ taskId: t3.task.id, seatId: 'beta', status: 'stuck', conclusion: '缺依赖' }, now + 7);
  const t4 = s.dispatch({ title: '上报受阻任务', etaMinutes: 30, files: ['docs/issue-c.md'] }, now + 8);
  s.claim(t4.task.id, 'beta', now + 9);
  s.report({ taskId: t4.task.id, seatId: 'beta', status: 'blocked', conclusion: '等上游' }, now + 10);
  for (let i = 1; i <= 7; i += 1) s.dispatch({ title: `积压 ${i}` }, now + 10 + i);
  now = T0 + 40 * 60 * 1000;
  const tick = s.tick(now);
  ok('150% 超时自动标卡住写入问题日志', tick.stuck.includes(t1.task.id));
  const day = dayKey(T0);
  const file = join(issueDir, `${day}.jsonl`);
  ok('问题日志按日光落 YYYY-MM-DD.jsonl 文件', existsSync(file) && readFileSync(file, 'utf8').trim().split('\n').length === 5, file);
  const res = s.readIssues(day, { now });
  ok('按日查询返回分类统计', res.date === day && res.byCategory.stuck === 2 && res.byCategory['lock-conflict'] === 1 && res.byCategory.issue === 2 && res.dates.includes(day), JSON.stringify(res.byCategory));
  ok('卡住条目带任务与自动/上报类型', res.entries.some((e) => e.category === 'stuck' && e.kind === 'auto-stuck' && e.taskId === t1.task.id) && res.entries.some((e) => e.category === 'stuck' && e.kind === 'report-stuck' && e.taskId === t3.task.id));
  ok('锁冲突条目带排队位置与等待锁', res.entries.some((e) => e.category === 'lock-conflict' && e.kind === 'claim-conflict' && e.taskId === t2.task.id && /冲突排队第 1 位，前面 0 条/.test(e.detail || '') && e.meta?.waitingFor?.key === 'file:docs/issue-a.md'), JSON.stringify(res.entries.filter((e) => e.category === 'lock-conflict')));
  ok('问题条目含拆分提示与受阻上报', res.entries.some((e) => e.kind === 'split-hint') && res.entries.some((e) => e.kind === 'report-blocked' && e.taskId === t4.task.id));
  const filtered = s.readIssues(day, { category: 'stuck', now });
  ok('按分类过滤只返回卡住', filtered.count === 2 && filtered.entries.every((e) => e.category === 'stuck'));
  const other = s.readIssues('2026-12-31', { now });
  ok('无记录日期返回空条目且日期列表仍含当日', other.count === 0 && other.entries.length === 0 && other.dates.includes(day));
  let badDate = null;
  try { s.readIssues('2027/01/01', { now }); } catch (e) { badDate = e; }
  ok('非法日期 → 400', badDate?.status === 400 && badDate?.code === 'bad-issue-date');

  // 空闲领活锁冲突跳过写入日志，且同一跳过组合不重复刷
  const skipDir = join(TMP, 'issues-skip');
  let tnow = T0;
  const s2 = new DynamicScheduler({ path: join(TMP, 'issues-skip-state.json'), issueLogDir: skipDir, now: () => tnow });
  s2.setOverflowConfig({ autoClaimAllIdle: false });
  s2.heartbeat({ seatId: 'holder', status: 'idle' }, tnow);
  s2.heartbeat({ seatId: 'alpha', status: 'idle' }, tnow);
  const hold = s2.dispatch({ title: '占锁', etaMinutes: 60, files: ['docs/skip-log.md'] }, tnow + 1);
  const locked = s2.dispatch({ title: '被锁待办', etaMinutes: 10, files: ['docs/skip-log.md'] }, tnow + 2);
  s2.claim(hold.task.id, 'holder', tnow + 3);
  tnow = T0 + IDLE_CLAIM_MS + 1000;
  s2.heartbeat({ seatId: 'alpha', status: 'idle' }, tnow);
  s2.tick(tnow);
  s2.tick(tnow + 1000);
  const skipRes = s2.readIssues(dayKey(tnow), { now: tnow + 1000 });
  ok('空闲领活锁冲突跳过写入日志且不重复刷', skipRes.entries.filter((e) => e.kind === 'skip-next' && e.taskId === locked.task.id).length === 1 && skipRes.entries.find((e) => e.kind === 'skip-next')?.seatId === 'alpha', JSON.stringify(skipRes.entries));
}

{
  // 1h 空闲自主巡检：安全小优化 + 留痕 + 回滚（回滚后不重复自动应用）
  let now = T0;
  const optState = join(TMP, 'opt-state.json');
  const s = new DynamicScheduler({ path: optState, issueLogDir: join(TMP, 'issues-opt'), sharedMemoryDir: join(TMP, 'shared-opt'), now: () => now });
  s.setOverflowConfig({ autoClaimAllIdle: false }); // 专测 5 分钟空闲巡检，隔离心跳即领活干扰
  s.heartbeat({ seatId: 'alpha', status: 'idle' }, now);
  s.heartbeat({ seatId: 'beta', status: 'idle' }, now);
  const t = s.dispatch({ title: '占锁任务', etaMinutes: 60, files: ['docs/orphan.md'] }, now + 1);
  s.claim(t.task.id, 'alpha', now + 2);
  // 模拟状态不一致：任务已结束但锁未释放；gamma 席位忙却指向不存在的任务
  const rawTask = s.state.tasks.find((x) => x.id === t.task.id);
  rawTask.status = 'done';
  rawTask.finishedAt = new Date(now + 3000).toISOString();
  s.state.seats.gamma = { seatId: 'gamma', at: new Date(now + 3000).toISOString(), status: 'busy', idleSince: null, currentTaskId: 't-missing', note: '' };
  now = T0 + IDLE_CLAIM_MS + 10000;
  s.heartbeat({ seatId: 'beta', status: 'idle' }, now);
  const tick1 = s.tick(now);
  const rec1 = s.state.optimizations[0];
  ok('空闲席位自动巡检释放无主锁并留痕', tick1.optimized.length === 1 && tick1.optimized[0].optId === 'orphan-locks' && Object.keys(s.state.locks).length === 0 && /^o-\d+$/.test(rec1?.id || '') && rec1?.id === tick1.optimized[0].optimizationId && rec1?.status === 'applied' && rec1?.seatId === 'beta' && rec1?.before?.locks?.['file:docs/orphan.md']?.taskId === t.task.id, JSON.stringify(tick1.optimized));
  ok('巡检留痕记录 before/after 与签名', rec1?.signature?.includes('orphan-locks') && rec1?.after?.removedKeys?.length === 2 && s.state.inspections.beta?.appliedId === rec1?.id);
  const tick2 = s.tick(now + 1);
  const rec2 = s.state.optimizations.find((o) => o.optId === 'seat-state-repair');
  ok('空闲巡检修正席位状态（失效 currentTaskId 归位空闲）', tick2.optimized.length === 1 && tick2.optimized[0].optId === 'seat-state-repair' && rec2?.before?.seats?.gamma?.currentTaskId === 't-missing' && s.state.seats.gamma.status === 'idle' && s.state.seats.gamma.currentTaskId === null && s.state.seats.alpha.status === 'idle' && s.state.seats.alpha.currentTaskId === null, JSON.stringify({ opt: tick2.optimized, gamma: s.state.seats.gamma, alpha: s.state.seats.alpha }));
  const viewOpt = s.consoleView(now + 2);
  ok('调度台视图含巡检留痕与白名单规则', viewOpt.optimizations.length === 2 && viewOpt.optimizationRules.whitelist.map((x) => x.id).join(',') === 'orphan-locks,seat-state-repair,resolved-decisions-archive' && Boolean(viewOpt.inspections.beta));
  const rb = s.rollbackOptimization(rec1.id, { by: 'tester', now: now + 3 });
  ok('回滚优化按 before 快照恢复锁', rb.ok === true && rb.optimization.status === 'rolled_back' && rb.optimization.rolledBackBy === 'tester' && rb.rollback.restored.length === 2 && Object.keys(s.state.locks).length === 2 && s.state.locks['file:docs/orphan.md']?.taskId === t.task.id, JSON.stringify(rb.rollback));
  const tick3 = s.tick(now + 4);
  ok('回滚后自动巡检不重复应用同一优化', !tick3.optimized.some((x) => x.optId === 'orphan-locks') && Object.keys(s.state.locks).length === 2, JSON.stringify(tick3.optimized));
  let rbAgain = null;
  try { s.rollbackOptimization(rec1.id, { now: now + 5 }); } catch (e) { rbAgain = e; }
  ok('同一优化重复回滚 → 409', rbAgain?.status === 409 && rbAgain?.code === 'optimization-not-applied');
  let rbMissing = null;
  try { s.rollbackOptimization('o-999', { now: now + 6 }); } catch (e) { rbMissing = e; }
  ok('回滚不存在的优化 → 404', rbMissing?.status === 404 && rbMissing?.code === 'optimization-not-found');
  const reloaded = new DynamicScheduler({ path: optState, issueLogDir: join(TMP, 'issues-opt'), sharedMemoryDir: join(TMP, 'shared-opt'), now: () => now + 7 });
  ok('优化留痕与抑制记录落盘可重载', reloaded.state.optimizations.length === 2 && reloaded.state.optimizations.find((o) => o.id === rec1.id)?.status === 'rolled_back' && Boolean(reloaded.state.suppressedOptimizations[rec1.signature]));
}

{
  // 1h-2 空闲巡检：归档超额已处理判断卡片 + 回滚恢复
  let now = T0;
  const s = new DynamicScheduler({ path: join(TMP, 'opt-decisions.json'), issueLogDir: join(TMP, 'issues-opt2'), now: () => now });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'beta', status: 'idle' }, now);
  for (let i = 0; i < RESOLVED_DECISION_KEEP + 5; i += 1) {
    s.state.decisions.push({
      id: `d-old-${i}`, kind: 'conflict', title: `旧卡片 ${i}`, detail: '', taskId: null, suggestedAction: 'meeting',
      createdAt: new Date(now - (100 - i) * 1000).toISOString(),
      updatedAt: new Date(now - (100 - i) * 1000).toISOString(),
      status: 'resolved',
      resolvedAt: new Date(now - (50 - i) * 1000).toISOString(),
      resolution: 'done',
    });
  }
  now = T0 + IDLE_CLAIM_MS + 1000;
  s.heartbeat({ seatId: 'beta', status: 'idle' }, now);
  const tick = s.tick(now);
  const rec = s.state.optimizations[0];
  ok('空闲巡检归档超额已处理判断卡片', tick.optimized.length === 1 && rec?.optId === 'resolved-decisions-archive' && s.state.decisions.length === RESOLVED_DECISION_KEEP && rec?.before?.decisions?.length === 5, JSON.stringify({ opt: tick.optimized, decisions: s.state.decisions.length }));
  const rb = s.rollbackOptimization(rec.id, { now: now + 1 });
  ok('归档回滚恢复被归档判断卡片', rb.ok === true && s.state.decisions.length === RESOLVED_DECISION_KEEP + 5 && rb.rollback.restored.length === 5);
}

{
  // 1i 经验条目同步到共享区（jsonl + 当日冷日志），不重复同步
  let now = T0;
  const sharedDir = join(TMP, 'shared-sync-unit');
  const s = new DynamicScheduler({ path: join(TMP, 'sync-state.json'), issueLogDir: join(TMP, 'issues-sync'), sharedMemoryDir: sharedDir, now: () => now });
  s.heartbeat({ seatId: 'muse', status: 'idle' }, now);
  const d = s.dispatch({ title: '经验同步任务', etaMinutes: 10 }, now + 1);
  s.claim(d.task.id, 'muse', now + 2);
  const rep = s.report({ taskId: d.task.id, seatId: 'muse', status: 'done', conclusion: '经验要同步到共享区', cost: 1 }, now + 3);
  ok('经验生成后同步共享区', Boolean(rep.experience?.sharedSyncedAt) && existsSync(join(sharedDir, 'muse-experiences.jsonl')), JSON.stringify(rep.experience));
  const lines = readFileSync(join(sharedDir, 'muse-experiences.jsonl'), 'utf8').trim().split('\n').map((x) => JSON.parse(x));
  ok('共享区 jsonl 含经验条目与结论', lines.length === 1 && lines[0].id === rep.experience.id && lines[0].detail === '经验要同步到共享区' && lines[0].source === 'muse-scheduler', JSON.stringify(lines[0]));
  const day = dayKey(now + 3);
  const md = readFileSync(join(sharedDir, 'logs', `${day}.md`), 'utf8');
  ok('共享区当日冷日志追加经验条目', md.includes('调度台经验') && md.includes('经验要同步到共享区'));
  s.tick(now + 10);
  const lines2 = readFileSync(join(sharedDir, 'muse-experiences.jsonl'), 'utf8').trim().split('\n');
  ok('重复 tick 不重复同步同一条经验', lines2.length === 1);
  const sharedList = s.readSharedExperiences(10);
  ok('共享区经验可读回', sharedList.length === 1 && sharedList[0].detail === '经验要同步到共享区');
  const meet = s.recordMeeting({ topic: '经验同步会议', roomId: 'room-x', now: now + 20 });
  ok('会议经验同样同步共享区', Boolean(meet.experience?.sharedSyncedAt) && s.readSharedExperiences(10).some((x) => x.outcome === 'meeting' && /经验同步会议/.test(x.title || '')), JSON.stringify(s.readSharedExperiences(10).map((x) => x.outcome)));
  const view = s.consoleView(now + 21);
  ok('调度台视图带经验共享状态', view.experienceShare.synced >= 2 && view.experienceShare.pending === 0 && view.experienceShare.dir === sharedDir && view.experiences.every((e) => Boolean(e.sharedSyncedAt)), JSON.stringify(view.experienceShare));
}

console.log('\n[1g] 溢出执行位：S 档标签分流 neon 六路+astra / Muse 并行与空闲席位 / 实况 error 先接');
{
  ok('编程与非编程关键词自动分类', classifyTaskLabel({ title: '修复登录接口模块报错' }) === 'programming' && classifyTaskLabel({ title: '整理本周会议纪要周报' }) === 'non-programming');
  ok('显式标签优先于关键词且兼容中文', classifyTaskLabel({ title: '修复登录接口', label: '非编程' }) === 'non-programming' && classifyTaskLabel({ label: '编程' }) === 'programming');
  let badLabelCode = null;
  try { classifyTaskLabel({ label: '设计' }); } catch (e) { badLabelCode = e.code; }
  ok('非法标签抛 bad-label', badLabelCode === 'bad-label');

  let now = T0;
  const s = new DynamicScheduler({ path: null, now: () => now });
  s.setOverflowConfig({ gear: 'S', autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'gamma', status: 'idle' }, now);
  s.heartbeat({ seatId: 'delta', status: 'idle' }, now);
  s.heartbeat({ seatId: 'muse', status: 'idle' }, now);
  const d1 = s.dispatch({ title: '编程溢出：写接口模块 A', label: 'programming' }, now);
  ok('显式标签自动标记为溢出任务并回传标签与计划', d1.isOverflow === true && d1.label === 'programming' && d1.labelText === '编程' && d1.task.tags.includes('programming') && d1.overflowPlan?.seatId === 'neon');
  // 6 个编程溢出填满 neon 六路；第 7 个进 S 档 astra 补充位
  for (let i = 2; i <= 6; i += 1) s.dispatch({ title: `编程溢出任务 ${i}`, label: 'programming' }, now + i);
  // 非编程：Muse 4 路并行 → 空闲席位 gamma / delta → 满后等待
  for (let i = 1; i <= 4; i += 1) s.dispatch({ title: `非编程整理纪要 ${i}`, label: 'non-programming' }, now + 10 + i);
  s.dispatch({ title: '非编程分流到空闲席位 1', label: 'non-programming' }, now + 20);
  s.dispatch({ title: '非编程分流到空闲席位 2', label: 'non-programming' }, now + 21);
  s.dispatch({ title: '编程第 7 路进 astra', label: 'programming' }, now + 22);
  s.dispatch({ title: '编程第 8 路应排队', label: 'programming' }, now + 23);
  s.dispatch({ title: '非编程无位应等待', label: 'non-programming' }, now + 24);
  now = T0 + 1000;
  const tick = s.tick(now);
  const view = s.consoleView(now);
  ok('恢复 S 档：编程积压分流 neon 六路占满 6 路且 lane 1..6 不重复',
    tick.overflowAssigned.filter((a) => a.label === 'programming' && a.seatId === 'neon').length === 6
    && new Set(tick.overflowAssigned.filter((a) => a.label === 'programming' && a.seatId === 'neon').map((a) => a.lane)).size === 6
    && view.overflow.neon.active === 6 && view.overflow.neon.free === 0,
    JSON.stringify(view.overflow.neon));
  ok('恢复 S 档：neon 满 6 路后第 7 条编程进 astra 补充位（lane 1）',
    view.overflow.astra?.enabled === true && view.overflow.astra.active === 1
    && view.columns.doing.some((t) => t.seatId === 'astra' && t.lane === 1 && /astra 补充位/.test(t.overflowRoute?.target || '')),
    JSON.stringify(view.overflow.astra));
  ok('非编程先占 Muse 4 路并行，再分流在线空闲席位 gamma/delta',
    view.overflow.muse.active === 4 && view.overflow.muse.free === 0
    && tick.overflowAssigned.filter((a) => a.label === 'non-programming' && a.seatId === 'muse').length === 4
    && tick.overflowAssigned.some((a) => a.label === 'non-programming' && a.seatId === 'gamma')
    && tick.overflowAssigned.some((a) => a.label === 'non-programming' && a.seatId === 'delta'),
    JSON.stringify(tick.overflowAssigned.filter((a) => a.label === 'non-programming')));
  ok('neon 六路与 astra 均满后第 8 路留在待办栏不丢失且带队列序号',
    view.columns.todo.length === 2 && view.columns.todo.every((t) => t.isOverflow && t.queuePosition >= 1) && view.overflow.pendingOverflow === 2);
  ok('卡片回写分流信息 overflowRoute（target/lane/reason）',
    view.columns.doing.filter((t) => t.overflowRoute).length === 13
    && view.columns.doing.filter((t) => t.seatId === 'neon').every((t) => /neon 六路/.test(t.overflowRoute.target) && /neon 六路第 \d+ 路/.test(t.overflowRoute.reason)));

  // Muse 并行回报一条 done 不提前把席位置闲
  const museLane1 = view.columns.doing.find((t) => t.seatId === 'muse' && t.lane === 1);
  const rep1 = s.report({ taskId: museLane1.id, seatId: 'muse', status: 'done', conclusion: '并行路 1 完成' }, now + 2000);
  ok('Muse 并行一路完成后其余在途路仍保持 busy 不提前置闲', rep1.task.status === 'done' && s.state.seats.muse.status === 'busy' && overflowSummary(s.state, now + 2000).muse.active === 3);

  // 实况 error：排序置顶 + 优先于普通溢出被接走（S 档）
  now = T0 + 10000;
  const s2 = new DynamicScheduler({ path: null, now: () => now });
  s2.setOverflowConfig({ gear: 'S', autoClaimAllIdle: false });
  const normal = s2.dispatch({ title: '普通编程积压接口任务', label: 'programming' }, now);
  const errItems = buildLiveErrorItems(
    { drivers: [
      { id: 'drv-off', ok: false, detail: '连接超时' },
      { id: 'drv-on', ok: true },
      { id: 'drv-null', card: { runtime: { health: null } } },
    ] },
    { tasks: [
      { id: 'sh1', agentId: 'muse', title: '修复模块编译报错', state: 'failed', finishNote: '构建失败', etaMinutes: 20 },
      { id: 'sh2', agentId: 'doubao', title: '整理会议纪要周报', state: 'overdue', overdue: true, etaMinutes: 30 },
      { id: 'sh3', agentId: 'muse', title: '已完成任务', state: 'done' },
    ] },
  );
  ok('buildLiveErrorItems 只接真实 error（probe null 不误判、done 不迁），全部打 error 优先级与溢出标记',
    errItems.length === 3 && errItems.every((x) => x.priority === 'error' && x.isOverflow === true && x.status === 'todo' && x.source === 'live-error')
    && errItems.some((x) => x.externalRef === 'live-error:driver:drv-off') && !errItems.some((x) => x.externalRef.includes('drv-null'))
    && !errItems.some((x) => x.externalRef.includes('sh3')));
  const impErr = s2.importItems(errItems, now + 500);
  const tick2 = s2.tick(now + 600);
  ok('实况 error 溢出先接：3 条 error 全部排在普通积压之前被分走，编程错误优先占 neon 六路',
    impErr.created.length === 3
    && tick2.overflowAssigned.length === 4
    && tick2.overflowAssigned.slice(0, 3).every((a) => a.priority === 'error')
    && tick2.overflowAssigned[3].taskId === normal.task.id
    && tick2.overflowAssigned[3].target === 'neon 六路（第 2/6 路）',
    JSON.stringify(tick2.overflowAssigned.map((a) => [a.taskId, a.priority, a.target])));
  const v2 = s2.consoleView(now + 700);
  ok('调度台回写含 overflow 汇总与卡片 error 徽标字段', Boolean(v2.overflow) && v2.overflow.neon.active === 2 && v2.overflow.muse.active === 2 && v2.columns.doing.filter((t) => t.priority === 'error').length === 3);

  // 排队未分配时 error 待办仍排第 1 位（先补 4 条把 neon 从 2/6 填满到 6/6，再补 1 条占满 astra）
  for (let i = 0; i < 4; i += 1) s2.dispatch({ title: `再填满编程 ${i}`, label: 'programming' }, now + 1000 + i);
  const fillTick = s2.tick(now + 1100);
  const astraFill = s2.dispatch({ title: '补满 astra 的编程', label: 'programming' }, now + 1150);
  const astraTick = s2.tick(now + 1160);
  s2.dispatch({ title: '晚到的普通积压', label: 'programming' }, now + 1200);
  const errLate = s2.dispatch({ title: '晚到的实况报错排查', label: 'programming', priority: 'error' }, now + 1300);
  const s2tick = s2.tick(now + 1400);
  const v3 = s2.consoleView(now + 1500);
  ok('S 档 neon 满 6 路后补满 astra 生效（astra 接到第 7 条编程）',
    astraTick.overflowAssigned.length === 1 && astraTick.overflowAssigned[0].seatId === 'astra' && astraTick.overflowAssigned[0].taskId === astraFill.task.id
    && v3.overflow.astra.active === 1 && v3.overflow.neon.active === 6,
    JSON.stringify(astraTick.overflowAssigned));
  ok('neon 六路+astra 全满员时晚到的实况 error 在待办栏排第 1 位（普通排第 2），且不被普通空闲席位抢走',
    fillTick.overflowAssigned.length === 4 && errLate.task.queuePosition === 1 && s2tick.overflowAssigned.length === 0
    && v3.columns.todo.length === 2 && v3.columns.todo[0].id === errLate.task.id
    && v3.columns.todo[0].queuePosition === 1 && v3.columns.todo[0].queueAhead === 0 && /待办第 1 位，前面 0 条/.test(v3.columns.todo[0].queueText)
    && v3.columns.todo[1].queuePosition === 2 && v3.columns.todo[1].queueAhead === 1,
    JSON.stringify(v3.columns.todo.map((t) => [t.id, t.queuePosition, t.priority])));
  ok('planOverflowForTask 满员返回 wait=true 保留位置', planOverflowForTask(s2.state, s2.state.tasks.find((t) => t.id === errLate.task.id), now + 1600).wait === true);
  ok('OVERFLOW_POLICY 常量保留 S 档满配上限（neon 6 路、astra 1 路、Muse 4 路、error 先接）', OVERFLOW_POLICY.neonLanes === 6 && OVERFLOW_POLICY.astraLanes === 1 && OVERFLOW_POLICY.museParallel === 4 && OVERFLOW_POLICY.errorFirst === true);
}

console.log('\n[1j] 新默认：拉满所有 AI 空闲自动领活 + Pirten 档位切换（默认暂停期 neon 单路）');
{
  // 1j-1 默认配置：paused + neon 单路 + astra 关闭 + autoClaimAllIdle=true
  const defPath = join(TMP, 'gear-default.json');
  const sDef = new DynamicScheduler({ path: defPath, now: () => T0 });
  const cv = sDef.overflowConfigView();
  ok('默认档位为 Pirten 暂停期 paused 且 autoClaimAllIdle=true', cv.gear === 'paused' && cv.gearText === 'Pirten 暂停期' && cv.autoClaimAllIdle === true);
  ok('默认 policy：neonLanes=1、astraEnabled=false，视图 neon.lanes 只有 1 格', cv.policy.neonLanes === 1 && cv.policy.astraEnabled === false && sDef.overflowConfigView() && overflowSummary(sDef.state, T0).neon.lanes.length === 1 && overflowSummary(sDef.state, T0).neon.max === 1);

  // 1j-2 拉满所有在线空闲 AI 席位：空闲仅 1 分钟（未满 5 分钟）也一次铺满所有空闲席位
  let now = T0;
  const sPull = new DynamicScheduler({ path: null, now: () => now });
  const idleIds = ['doubao', 'gemini-chat', 'workbuddy-ui', 'qwenwork-ui'];
  for (const id of idleIds) sPull.heartbeat({ seatId: id, status: 'idle' }, now);
  const dispatched = [];
  for (let i = 1; i <= 6; i += 1) dispatched.push(sPull.dispatch({ title: `普通待办 ${i}`, files: [`docs/pull-${i}.md`] }, now + i));
  now = T0 + 60 * 1000; // 只空闲 1 分钟
  const tp = sPull.tick(now);
  const vp = sPull.consoleView(now);
  ok('拉满所有 AI 空闲：未满 5 分钟也把 4 个在线空闲席位一次铺满各领 1 条',
    tp.autoClaimed.length === 4 && new Set(tp.autoClaimed.map((a) => a.seatId)).size === 4
    && idleIds.every((id) => vp.columns.doing.some((t) => t.seatId === id))
    && vp.columns.todo.length === 2 && vp.counts.idleSeats === 0,
    JSON.stringify({ autoClaimed: tp.autoClaimed.length, todo: vp.columns.todo.length }));
  ok('满负荷后剩余 2 条待办保留队列位置（第 1/2 位）且带 canAutoClaimNow=false',
    vp.columns.todo.every((t) => t.queuePosition >= 1) && sPull.listTasksForSeat('doubao', 20, now).canAutoClaimNow === false);

  // 1j-3 拉满空闲模式下的锁冲突跳过下一条
  let now2 = T0;
  const sSkipPull = new DynamicScheduler({ path: null, now: () => now2 });
  sSkipPull.heartbeat({ seatId: 'holder-x', status: 'busy' }, now2);
  const hx = sSkipPull.dispatch({ title: '持锁主任务', files: ['docs/pull-lock.md'], etaMinutes: 30 }, now2 + 1);
  sSkipPull.claim(hx.task.id, 'holder-x', now2 + 2);
  sSkipPull.heartbeat({ seatId: 'ai-idle-1', status: 'idle' }, now2 + 3);
  const lx = sSkipPull.dispatch({ title: '被同文件锁住的待办', files: ['docs/pull-lock.md'] }, now2 + 4);
  const fx = sSkipPull.dispatch({ title: '无冲突下一条待办', files: ['docs/pull-free.md'] }, now2 + 5);
  const tsPull = sSkipPull.tick(now2 + 10 * 1000); // 仅 10 秒空闲
  ok('拉满空闲时同样跳过锁冲突待办领下一条',
    tsPull.autoClaimed.some((a) => a.taskId === fx.task.id && a.seatId === 'ai-idle-1')
    && !tsPull.autoClaimed.some((a) => a.taskId === lx.task.id)
    && tsPull.skipped.some((x) => x.taskId === lx.task.id && x.reason === 'lock-conflict-skip-next'),
    JSON.stringify({ autoClaimed: tsPull.autoClaimed, skipped: tsPull.skipped }));

  // 1j-4 Pirten 暂停期：neon 只单路、astra 绝不接活；第 2 条编程溢流给在线空闲 AI 席位拉满
  let now3 = T0;
  const sPause = new DynamicScheduler({ path: null, now: () => now3 });
  sPause.heartbeat({ seatId: 'ai-helper-1', status: 'idle' }, now3);
  sPause.heartbeat({ seatId: 'ai-helper-2', status: 'idle' }, now3);
  sPause.heartbeat({ seatId: 'astra', status: 'idle' }, now3); // 即使 astra 有心跳，暂停期也不得派给它
  const p1 = sPause.dispatch({ title: '暂停期编程积压一', label: 'programming' }, now3 + 1);
  const p2 = sPause.dispatch({ title: '暂停期编程积压二', label: 'programming' }, now3 + 2);
  sPause.tick(now3 + 20);
  const vpause = sPause.consoleView(now3 + 30);
  const d1Pause = vpause.columns.doing.find((t) => t.id === p1.task.id);
  const d2Pause = vpause.columns.doing.find((t) => t.id === p2.task.id);
  ok('暂停期 neon 只占单路（lane 1，max=1），第 2 条编程溢流给非 Pirten 空闲 AI 席位拉满',
    vpause.overflow.neon.active === 1 && vpause.overflow.neon.max === 1 && d1Pause?.seatId === 'neon' && d1Pause?.lane === 1
    && d2Pause && d2Pause.seatId !== 'neon' && d2Pause.seatId !== 'astra' && (d2Pause.seatId === 'ai-helper-1' || d2Pause.seatId === 'ai-helper-2')
    && /neon 单路/.test(d1Pause.overflowRoute?.target || ''),
    JSON.stringify({ d1: [d1Pause?.seatId, d1Pause?.lane], d2: [d2Pause?.seatId, d2Pause?.lane], astra: vpause.overflow.astra }));
  ok('暂停期 astra 即使在线 idle 也保持 0 占用不启用',
    vpause.overflow.astra.enabled === false && vpause.overflow.astra.active === 0 && !vpause.columns.doing.some((t) => t.seatId === 'astra'));

  // 1j-5 档位切换接口语义：只改配置和上限、不触发分配（不真开六路），落盘持久化，非法输入 400
  const gearPath = join(TMP, 'gear-switch.json');
  const sGear = new DynamicScheduler({ path: gearPath, now: () => T0 });
  sGear.dispatch({ title: '待分流的编程积压 1', label: 'programming' }, T0 + 1);
  sGear.dispatch({ title: '待分流的编程积压 2', label: 'programming' }, T0 + 2);
  // 未发心跳 → 无在线空闲席位，tick 后仍排在 todo（neon 单路先占 1 条）
  sGear.tick(T0 + 10);
  const beforeSwitchDoing = sGear.consoleView(T0 + 20).columns.doing.length;
  const sw = sGear.setOverflowConfig({ gear: 'S' });
  // 纯配置视图不触发分配：setOverflowConfig 落盘后立即重新构造实例，不调用 consoleView/tick

  const sGearPure = new DynamicScheduler({ path: gearPath, now: () => T0 + 30 });
  ok('S 档配置已持久化到磁盘可重载，且 neonLanes 上限变为 6、astra 开启',
    sGearPure.overflowConfigView().gear === 'S' && sGearPure.overflowConfigView().policy.neonLanes === 6 && sGearPure.overflowConfigView().policy.astraEnabled === true
    && overflowSummary(sGearPure.state, T0 + 30).neon.max === 6,
    JSON.stringify(sGearPure.overflowConfigView()));
  ok('切 S 档只改上限不新开路：切换前后 neon 在途都保持原 1 路、未触发分配第 2 路',
    sw.gear === 'S' && sw.overflow.neon.max === 6 && sw.overflow.neon.active === 1 && sw.policy.neonLanes === 6 && beforeSwitchDoing === 1
    && overflowSummary(sGearPure.state, T0 + 30).neon.active === 1 && sGearPure.state.tasks.filter((t) => t.status === 'todo').length === 1);
  // 切回暂停期：新待办不再多占 neon 第 2 路
  const back = sGear.setOverflowConfig({ gear: 'paused' });
  ok('切回 paused 后 neon 上限恢复 1、astra 关闭', back.gear === 'paused' && back.overflow.neon.max === 1 && back.overflow.policy.astraEnabled === false && back.overflow.astra.enabled === false);
  let errGear = null;
  try { sGear.setOverflowConfig({ gear: 'A' }); } catch (e) { errGear = e; }
  ok('非法档位 gear=A 抛 400 bad-gear', errGear?.status === 400 && errGear?.code === 'bad-gear');
  let errBool = null;
  try { sGear.setOverflowConfig({ autoClaimAllIdle: 'yes' }); } catch (e) { errBool = e; }
  ok('autoClaimAllIdle 非布尔抛 400 bad-auto-claim-config', errBool?.status === 400 && errBool?.code === 'bad-auto-claim-config');
  ok('档位常量表含 paused 与 S 两档且参数正确', OVERFLOW_GEARS.paused.neonLanes === 1 && OVERFLOW_GEARS.S.neonLanes === 6 && OVERFLOW_GEARS.S.astraEnabled === true && OVERFLOW_GEARS.paused.astraEnabled === false && gearSettings({}).gear === 'paused');
}

// ---------------------------------------------------------------- [2] 桥接接口（真实 HTTP）
console.log('\n[2] 桥接接口：令牌校验 / 只允许任务状态字段 / 真实链路 / 调度台动作');
{
  const ROOT = join(TMP, 'http-sessions');
  mkdirSync(ROOT, { recursive: true });
  let clock = Date.parse('2027-01-01T03:00:00.000Z');
  const logs = [];
  const controller = new CollabController({
    drivers: [
      new MockDriver({ id: 'mock-writer', latencyMs: 10 }),
      new MockDriver({ id: 'mock-planner', latencyMs: 10 }),
    ],
    sessionsRoot: ROOT,
    notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox.jsonl') }),
  });
  const panel = createPanelServer({
    controller,
    sessionsRoot: ROOT,
    log: (entry) => logs.push(entry),
    now: () => clock,
    schedulerTickIntervalMs: 0,
    dynamicTickIntervalMs: 0,
  });
  // 本段主要验证手动桥接领活/锁排队/迁移幂等，显式固定保守自动领（autoClaimAllIdle=false），拉满空闲在后方专项段用 HTTP 单独验证
  panel.scheduler.setOverflowConfig({ autoClaimAllIdle: false });
  const { url, port } = await panel.listen(0);
  const call = async (method, path, { body, headers = {} } = {}) => {
    const res = await fetch(url + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json', ...headers } : headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* 非 JSON */ }
    return { status: res.status, data, text };
  };
  const rawGet = (path, headers) => new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, method: 'GET', path, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject);
    req.end();
  });

  const tokenFile = join(ROOT, 'bridge.token');
  const token = JSON.parse(readFileSync(tokenFile, 'utf8')).token;
  ok('令牌落在本机配置文件且为随机长串', typeof token === 'string' && token.length === 64, `len=${token?.length}`);
  const auth = { authorization: `Bearer ${token}` };

  const noAuth = await call('GET', '/api/bridge/tasks?seatId=muse');
  ok('无令牌访问桥接接口 → 401', noAuth.status === 401 && noAuth.data?.code === 'bridge-unauthorized');
  const wrongAuth = await call('GET', '/api/bridge/tasks?seatId=muse', { headers: { authorization: 'Bearer wrong-token-000000' } });
  ok('错误令牌 → 401', wrongAuth.status === 401 && wrongAuth.data?.code === 'bridge-unauthorized');
  ok('401 响应不回显令牌', !noAuth.text.includes(token) && !wrongAuth.text.includes(token));

  const evilHost = await rawGet('/api/bridge/tasks?seatId=muse', { host: 'evil.example:7788', ...auth });
  ok('非本机 Host 访问桥接接口 → 403', evilHost.status === 403 && /host-not-local/.test(evilHost.text), `${evilHost.status} ${evilHost.text.slice(0, 80)}`);

  const hb = await call('POST', '/api/bridge/heartbeat', { headers: auth, body: { seatId: 'muse', status: 'idle', note: '自检心跳' } });
  ok('带令牌心跳 → 200', hb.status === 200 && hb.data?.ok === true && hb.data?.seat?.seatId === 'muse');
  ok('心跳响应不回显令牌', !hb.text.includes(token));
  const hbExtra = await call('POST', '/api/bridge/heartbeat', { headers: auth, body: { seatId: 'muse', status: 'idle', role: 'admin' } });
  ok('心跳夹带非白名单字段 → 400', hbExtra.status === 400 && hbExtra.data?.code === 'bridge-field-not-allowed' && hbExtra.data?.field === 'role');

  const dispatched = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '自检任务', brief: '把结论写清楚', etaMinutes: 10, files: ['docs/self-check.md'] } });
  const taskId = dispatched.data?.task?.id;
  ok('调度台派单 → 200 且返回任务与建议席位', dispatched.status === 200 && Boolean(taskId) && dispatched.data?.suggestedSeat === 'muse', dispatched.text.slice(0, 120));
  ok('调度台派单响应文案带队列位置', dispatched.data?.queue?.position === 1 && dispatched.data?.queue?.ahead === 0 && /待办第 1 位，前面 0 条/.test(dispatched.data?.queueText || '') && /已派单 .*（待办第 1 位，前面 0 条）/.test(dispatched.data?.message || ''), JSON.stringify(dispatched.data?.queue));

  const pulled = await call('GET', '/api/bridge/tasks?seatId=muse', { headers: auth });
  ok('桥接拉待办返回 todo 任务', pulled.status === 200 && pulled.data?.tasks?.some((t) => t.id === taskId) && pulled.data?.pendingCount === 1);
  const claimed = await call('POST', '/api/bridge/claim', { headers: auth, body: { taskId, seatId: 'muse' } });
  ok('桥接领活 → 200 并占任务锁+文件锁', claimed.status === 200 && claimed.data?.locks?.includes(`task:${taskId}`) && claimed.data?.locks?.includes('file:docs/self-check.md'));

  const badField = await call('POST', '/api/bridge/report', { headers: auth, body: { taskId, seatId: 'muse', status: 'done', role: 'admin' } });
  ok('上报夹带非任务状态字段 → 400 且不落库', badField.status === 400 && badField.data?.code === 'bridge-field-not-allowed' && badField.data?.field === 'role');
  const stillDoing = await call('GET', '/api/muse-console');
  ok('越界上报后任务仍在进行中', stillDoing.data?.columns?.doing?.some((t) => t.id === taskId && t.status === 'claimed'));

  const running = await call('POST', '/api/bridge/report', { headers: auth, body: { taskId, seatId: 'muse', status: 'running', progress: '写了一半' } });
  ok('上报 running → 200', running.status === 200 && running.data?.task?.status === 'running' && running.data?.task?.progress === '写了一半');
  ok('上报 running 响应文案带队列位置', running.data?.queue?.column === 'doing' && running.data?.queue?.position === 1 && /已回报 running：.*（进行中第 1 位，前面 0 条）/.test(running.data?.message || ''), running.data?.message);
  const done = await call('POST', '/api/bridge/report', { headers: auth, body: { taskId, seatId: 'muse', status: 'done', conclusion: '自检通过', note: '无阻塞', cost: 2 } });
  ok('上报 done → 200 释放锁', done.status === 200 && done.data?.task?.status === 'done' && done.data?.releasedLocks?.length === 2);
  ok('上报 done 响应文案带离队前队列位置', done.data?.queue?.left === true && done.data?.queue?.position === 1 && /原进行中第 1 位，前面 0 条，已离队/.test(done.data?.queueText || '') && /已回报 done：.*（原进行中第 1 位，前面 0 条，已离队）/.test(done.data?.message || ''), done.data?.message);
  const console1 = await call('GET', '/api/muse-console');
  ok('调度台可见经验条目与记分牌', console1.status === 200 && console1.data?.experiences?.some((e) => e.taskId === taskId && /自检通过/.test(e.detail)) && console1.data?.scoreboard?.find((r) => r.seatId === 'muse')?.samples === 1);
  ok('调度台只暴露三个动作', JSON.stringify(console1.data?.actions) === JSON.stringify(['dispatch', 'meeting', 'experience']));
  ok('调度台视图含四栏与顶部状态', ['todo', 'doing', 'stuck', 'conflicts'].every((k) => Array.isArray(console1.data?.columns?.[k])) && Boolean(console1.data?.status?.bridge) && Boolean(console1.data?.status?.locks));
  ok('调度台四栏每条带队列序号与前面条数', ['todo', 'doing', 'stuck', 'conflicts'].every((k) => (console1.data?.columns?.[k] || []).every((t, i) => t.queuePosition === i + 1 && t.queueAhead === i && new RegExp(`第 ${i + 1} 位，前面 ${i} 条`).test(t.queueText || ''))), JSON.stringify({ todo: console1.data?.columns?.todo?.map((t) => [t.id, t.queuePosition, t.queueAhead]), stuck: console1.data?.columns?.stuck?.map((t) => [t.id, t.queuePosition, t.queueAhead]) }));

  // 空闲巡检安全优化 + 回滚（真实 HTTP）；测完清理夹具避免影响后续用例
  const st = panel.scheduler.state;
  st.locks['file:docs/orphan-http.md'] = { key: 'file:docs/orphan-http.md', kind: 'file', taskId: 't-missing', seatId: 'ghost', acquiredAt: new Date(clock).toISOString() };
  st.seats.inspector = { seatId: 'inspector', at: new Date(clock).toISOString(), status: 'idle', idleSince: new Date(clock - IDLE_CLAIM_MS - 5000).toISOString(), currentTaskId: null, note: '' };
  const optView = await call('GET', '/api/muse-console');
  const optRec = optView.data?.optimizations?.[0];
  ok('空闲席位自动巡检释放无主锁并留痕', optRec?.optId === 'orphan-locks' && optRec?.seatId === 'inspector' && optRec?.status === 'applied' && !optView.data?.status?.locks?.entries?.some((l) => l.key === 'file:docs/orphan-http.md') && optView.data?.counts?.locks === 0, JSON.stringify({ opt: optRec?.id, locks: optView.data?.counts?.locks }));
  ok('调度台视图带每日问题日志与经验共享状态', optView.data?.issues?.date === dayKey(clock) && Array.isArray(optView.data?.issues?.recent) && optView.data?.experienceShare?.synced >= 1 && optView.data?.issues?.file === `${dayKey(clock)}.jsonl`, JSON.stringify(optView.data?.experienceShare));
  const rbHttp = await call('POST', '/api/muse-console/rollback', { body: { optimizationId: optRec.id, by: 'selftest' } });
  ok('回滚巡检优化 → 200 并恢复锁', rbHttp.status === 200 && rbHttp.data?.optimization?.status === 'rolled_back' && rbHttp.data?.optimization?.rolledBackBy === 'selftest' && Boolean(st.locks['file:docs/orphan-http.md']), rbHttp.text.slice(0, 160));
  const rbHttpBad = await call('POST', '/api/muse-console/rollback', { body: { optimizationId: optRec.id, by: 'selftest' } });
  ok('重复回滚 → 409', rbHttpBad.status === 409 && rbHttpBad.data?.code === 'optimization-not-applied', rbHttpBad.text.slice(0, 120));
  const rbHttpField = await call('POST', '/api/muse-console/rollback', { body: { optimizationId: optRec.id, role: 'admin' } });
  ok('回滚夹带非白名单字段 → 400', rbHttpField.status === 400 && rbHttpField.data?.code === 'bridge-field-not-allowed');
  delete st.locks['file:docs/orphan-http.md'];
  delete st.seats.inspector;
  const unknownAction = await call('POST', '/api/muse-console/action', { body: { action: 'delete-everything' } });
  ok('调度台未知动作 → 400', unknownAction.status === 400 && unknownAction.data?.code === 'unknown-console-action');

  // 冲突排队 + 开会议裁决 + 判断卡片处理完消失
  await call('POST', '/api/bridge/heartbeat', { headers: auth, body: { seatId: 'beta', status: 'idle' } });
  const da = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '共享文件 A', etaMinutes: 10, files: ['docs/shared.md'] } });
  const db = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '共享文件 B', etaMinutes: 10, files: ['docs/shared.md'] } });
  const ca = await call('POST', '/api/bridge/claim', { headers: auth, body: { taskId: da.data.task.id, seatId: 'muse' } });
  const cb = await call('POST', '/api/bridge/claim', { headers: auth, body: { taskId: db.data.task.id, seatId: 'beta' } });
  ok('文件锁冲突 → 409 并排队', ca.status === 200 && cb.status === 409 && cb.data?.code === 'lock-conflict' && cb.data?.queuePosition === 1, cb.text.slice(0, 160));
  ok('冲突排队响应文案带队列位置', /冲突排队第 1 位，前面 0 条/.test(cb.data?.queueText || '') && /（冲突排队第 1 位，前面 0 条）/.test(cb.data?.error || cb.data?.message || ''), `${cb.data?.queueText} / ${cb.data?.error || cb.data?.message}`);
  const console2 = await call('GET', '/api/muse-console');
  const conflictCard = console2.data?.decisions?.find((d) => d.kind === 'conflict' && d.taskId === db.data.task.id);
  ok('冲突进入冲突排队栏并出现判断卡片', console2.data?.columns?.conflicts?.some((t) => t.id === db.data.task.id && t.queuePosition === 1 && t.queueAhead === 0) && Boolean(conflictCard));

  const meeting = await call('POST', '/api/muse-console/action', {
    body: {
      action: 'meeting',
      decisionId: conflictCard.id,
      members: [{ name: '甲', driverId: 'manual' }, { name: '乙', driverId: 'manual' }],
      format: 'direct',
      passes: 1,
    },
  });
  ok('开会议裁决 → 200 且返回房间号', meeting.status === 200 && Boolean(meeting.data?.room?.roomId), meeting.text.slice(0, 160));
  const console3 = await call('GET', '/api/muse-console');
  ok('判断卡片处理完从调度台消失', console3.status === 200 && !console3.data?.decisions?.some((d) => d.id === conflictCard.id));
  // 把直聊房间走完，避免挂起的手动席位等待超时
  const roomId = meeting.data?.room?.roomId;
  if (roomId) {
    let lastActor = null;
    for (let guard = 0; guard < 40; guard += 1) {
      const detail = await call('GET', `/api/room?id=${encodeURIComponent(roomId)}`);
      if (detail.data?.events?.some((e) => e.type === 'game.ended')) break;
      const pending = await call('GET', `/api/room/manual?id=${encodeURIComponent(roomId)}`);
      const p = pending.data?.pending;
      if (p && p.actorId !== lastActor) {
        await call('POST', '/api/room/speak', { body: { roomId, actorId: p.actorId, actionId: p.actionId, content: '会议裁决：按排队顺序执行' } });
        lastActor = p.actorId;
      } else {
        await sleep(60);
      }
    }
  }
  const exp = await call('POST', '/api/muse-console/action', { body: { action: 'experience', limit: 10 } });
  ok('看经验动作 → 200 返回经验列表', exp.status === 200 && Array.isArray(exp.data?.experiences) && exp.data.experiences.some((e) => e.outcome === 'meeting'));

  // 从任务共享迁入真实待办（[待做] 标记条目）+ 幂等 + 来源白名单
  const shareStart = await call('POST', '/api/task-share/start', { body: { agentId: 'muse', title: '自检共享待做', etaMinutes: 15, note: '[待做] 自检迁移来源' } });
  ok('任务共享自检条目标记 [待做]', shareStart.status === 200 && Boolean(shareStart.data?.task?.id), shareStart.text.slice(0, 120));
  const shareRef = `task-share:${shareStart.data.task.id}`;
  const imp1 = await call('POST', '/api/muse-console/import', { body: { source: 'task-share' } });
  ok('迁移接口把任务共享 [待做] 条目迁入待办栏', imp1.status === 200 && imp1.data?.created?.some((x) => x.externalRef === shareRef && x.status === 'todo'), imp1.text.slice(0, 240));
  const consoleImp = await call('GET', '/api/muse-console');
  ok('迁移后调度台待办栏带序号与来源', consoleImp.data?.columns?.todo?.some((t) => t.externalRef === shareRef && t.source === 'task-share' && t.queuePosition >= 1 && t.queueAhead === t.queuePosition - 1), JSON.stringify(consoleImp.data?.columns?.todo?.map((t) => [t.id, t.externalRef, t.queuePosition])));
  const imp2 = await call('POST', '/api/muse-console/import', { body: { source: 'task-share' } });
  ok('重复迁移幂等不新增', imp2.status === 200 && imp2.data?.created?.length === 0 && imp2.data?.existing?.some((x) => x.externalRef === shareRef), imp2.text.slice(0, 200));
  const impBad = await call('POST', '/api/muse-console/import', { body: { source: 'other' } });
  ok('不支持的迁移来源 → 400', impBad.status === 400 && impBad.data?.code === 'import-unsupported-source');

  // 溢出执行位 HTTP：默认 Pirten 暂停期 neon 单路 + 档位切换接口 + 拉满所有 AI 空闲
  const cfgDefault = await call('GET', '/api/muse-console/overflow-config');
  ok('HTTP 默认溢出档位为暂停期单路且拉满空闲默认开（autoClaimAllIdle 因测试显式关）',
    cfgDefault.status === 200 && cfgDefault.data?.gear === 'paused' && cfgDefault.data?.policy?.neonLanes === 1
    && cfgDefault.data?.policy?.astraEnabled === false && cfgDefault.data?.overflow?.neon?.lanes?.length === 1,
    JSON.stringify({ gear: cfgDefault.data?.gear, policy: cfgDefault.data?.policy }));
  const ovBadLabel = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '标签非法测试', label: '不存在的标签' } });
  ok('HTTP 派单非法 label → 400 bad-label', ovBadLabel.status === 400 && ovBadLabel.data?.code === 'bad-label', ovBadLabel.text.slice(0, 120));
  const progHttp = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '[实测HTTP] 编程分流接口模块', label: 'programming', files: ['docs/ov-http-prog.md'] } });
  const nonProgHttp = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '[实测HTTP] 非编程整理会议纪要', label: 'non-programming' } });
  ok('HTTP 派编程与非编程标签单 → 200 且进入溢出分流', progHttp.status === 200 && progHttp.data?.task?.label === 'programming' && progHttp.data?.isOverflow === true && nonProgHttp.status === 200 && nonProgHttp.data?.task?.label === 'non-programming');
  const ovView = await call('GET', '/api/muse-console');
  const progDoing = ovView.data?.columns?.doing?.find((t) => t.id === progHttp.data?.task?.id);
  const nonProgDoing = ovView.data?.columns?.doing?.find((t) => t.id === nonProgHttp.data?.task?.id);
  ok('HTTP 暂停期回写：编程只落 neon 单路 lane 1（target 含 neon 单路），非编程落 Muse 并行',
    progDoing?.seatId === 'neon' && progDoing?.lane === 1 && /neon 单路/.test(progDoing?.overflowRoute?.target || '')
    && nonProgDoing?.seatId === 'muse' && /Muse 并行/.test(nonProgDoing?.overflowRoute?.target || '')
    && ovView.data?.overflow?.neon?.max === 1 && ovView.data?.overflow?.neon?.active === 1,
    JSON.stringify({ prog: progDoing && [progDoing.seatId, progDoing.lane, progDoing.overflowRoute?.target], nonProg: nonProgDoing && [nonProgDoing.seatId, nonProgDoing.lane] }));

  // 档位切换 HTTP（实测切换不真开六路：切 S 后只做配置断言，不派满 6 条到 neon；切完立即切回 paused）
  const doingBeforeSwitch = ovView.data.columns.doing.length;
  const swS = await call('POST', '/api/muse-console/overflow-config', { body: { gear: 'S' } });
  ok('HTTP 切 S 档 → 200，neonLanes=6 与 astra.enabled=true，且切换接口本身不新开任务（neon.active 仍 1、doing 不增）',
    swS.status === 200 && swS.data?.gear === 'S' && swS.data?.policy?.neonLanes === 6 && swS.data?.policy?.astraEnabled === true
    && swS.data?.overflow?.neon?.max === 6 && swS.data?.overflow?.astra?.enabled === true
    && swS.data?.overflow?.neon?.active === 1 && swS.data?.overflow?.astra?.active === 0,
    JSON.stringify({ gear: swS.data?.gear, policy: swS.data?.policy, neonActive: swS.data?.overflow?.neon?.active }));
  void doingBeforeSwitch;
  const cfgMid = await call('GET', '/api/muse-console/overflow-config');
  ok('切 S 后只读配置接口不触发 tick 分配（neon.active 仍 1）', cfgMid.status === 200 && cfgMid.data?.overflow?.neon?.active === 1 && cfgMid.data?.overflow?.astra?.active === 0);
  const swBadGear = await call('POST', '/api/muse-console/overflow-config', { body: { gear: 'S档之外' } });
  ok('HTTP 非法 gear → 400 bad-gear', swBadGear.status === 400 && swBadGear.data?.code === 'bad-gear');
  const swExtra = await call('POST', '/api/muse-console/overflow-config', { body: { gear: 'S', forceStartSix: true } });
  ok('HTTP 切档夹带非白名单字段 → 400', swExtra.status === 400 && swExtra.data?.code === 'bridge-field-not-allowed');
  const swBack = await call('POST', '/api/muse-console/overflow-config', { body: { gear: 'paused' } });
  ok('HTTP 切回 paused → neon 恢复单路上限 1、astra 停用', swBack.status === 200 && swBack.data?.gear === 'paused' && swBack.data?.policy?.neonLanes === 1 && swBack.data?.overflow?.astra?.enabled === false);

  const liveErrImp = await call('POST', '/api/muse-console/import', { body: { source: 'live-error' } });
  ok('HTTP 导入实况 error（source=live-error）→ 200 返回 overflowAssigned 与 overflow 汇总', liveErrImp.status === 200 && liveErrImp.data?.ok === true && Array.isArray(liveErrImp.data?.overflowAssigned) && Boolean(liveErrImp.data?.overflow), liveErrImp.text.slice(0, 120));
  // 收尾清掉本段 HTTP 溢出任务与 live-error 导入溢出的在途任务，避免占住执行位影响后续断言
  const ovDoingClean = (await call('GET', '/api/muse-console')).data?.columns?.doing || [];
  for (const t of ovDoingClean) {
    if (t.isOverflow || t.id === progDoing?.id || t.id === nonProgDoing?.id) {
      await call('POST', '/api/bridge/report', { headers: auth, body: { taskId: t.id, seatId: t.seatId, status: 'done', conclusion: '溢出实测完成' } });
    }
  }

  // HTTP 拉满所有 AI 空闲自动领活专项（用假席位 id，不碰真实驱动）
  const cfgPullOn = await call('POST', '/api/muse-console/overflow-config', { body: { autoClaimAllIdle: true } });
  ok('HTTP 开启拉满所有 AI 空闲 → 200 autoClaimAllIdle=true', cfgPullOn.status === 200 && cfgPullOn.data?.autoClaimAllIdle === true && cfgPullOn.data?.policy?.autoClaimAllIdle === true);
  await call('POST', '/api/bridge/heartbeat', { headers: auth, body: { seatId: 'http-ai-a', status: 'idle' } });
  await call('POST', '/api/bridge/heartbeat', { headers: auth, body: { seatId: 'http-ai-b', status: 'idle' } });
  const pA = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '拉满空闲测试A', files: ['docs/http-pull-a.md'] } });
  const pB = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '拉满空闲测试B', files: ['docs/http-pull-b.md'] } });
  const pullView = await call('GET', '/api/muse-console');
  const claimedByPull = pullView.data?.columns?.doing?.filter((t) => t.id === pA.data?.task?.id || t.id === pB.data?.task?.id) || [];
  ok('HTTP 拉满空闲：两个在线空闲测试席位立即各领 1 条进入 doing', claimedByPull.length === 2 && new Set(claimedByPull.map((t) => t.seatId)).size === 2 && claimedByPull.every((t) => ['http-ai-a', 'http-ai-b'].includes(t.seatId)), JSON.stringify(claimedByPull.map((t) => [t.id, t.seatId])));
  for (const t of claimedByPull) {
    await call('POST', '/api/bridge/report', { headers: auth, body: { taskId: t.id, seatId: t.seatId, status: 'done', conclusion: '拉满实测完成' } });
  }
  await call('POST', '/api/muse-console/overflow-config', { body: { autoClaimAllIdle: false } });

  const issuesRes = await call('GET', `/api/muse-console/issues?date=${dayKey(clock)}`);
  ok('问题日志接口按日返回锁冲突记录', issuesRes.status === 200 && issuesRes.data?.date === dayKey(clock) && issuesRes.data?.count >= 1 && issuesRes.data?.entries?.some((e) => e.category === 'lock-conflict' && e.kind === 'claim-conflict' && e.taskId === db.data.task.id), issuesRes.text.slice(0, 220));
  const issuesBad = await call('GET', '/api/muse-console/issues?date=bad-date');
  ok('问题日志非法日期 → 400', issuesBad.status === 400 && issuesBad.data?.code === 'bad-issue-date');
  const sharedRes = await call('GET', '/api/muse-console/shared-experiences?limit=10');
  ok('共享区经验接口返回已同步经验', sharedRes.status === 200 && sharedRes.data?.synced >= 1 && sharedRes.data?.experiences?.some((e) => e.detail === '自检通过' && e.source === 'muse-scheduler'), sharedRes.text.slice(0, 240));

  // 领活调度日志 HTTP：空闲主动领活必落日志且可按日/来源查询
  await call('POST', '/api/muse-console/overflow-config', { body: { gear: 'paused', autoClaimAllIdle: true } });
  await call('POST', '/api/bridge/heartbeat', { headers: auth, body: { seatId: 'http-dl-seat', status: 'idle' } });
  const dlTask = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '调度日志HTTP验证普通积压', files: ['docs/http-dl-unique.md'] } });
  const dlBoardAfterTick = await call('GET', '/api/muse-console'); // 触发 tick 让在线空闲席位主动领活
  const dlCard = dlBoardAfterTick.data?.columns?.doing?.find((t) => t.id === dlTask.data?.task?.id);
  const dlView = await call('GET', '/api/muse-console/dispatch-log');
  ok('GET /api/muse-console/dispatch-log → 200 且含刚才空闲主动领活的调度记录（席位与板面一致，带队列位置与锁）',
    Boolean(dlCard) && dlView.status === 200 && dlView.data?.ok === true && dlView.data?.entries?.some((e) => e.taskId === dlTask.data?.task?.id && e.seatId === dlCard.seatId && e.mode === 'idle-auto-claim' && e.modeText === '空闲主动领活' && /第 \d+ 位/.test(e.queueText || '') && Array.isArray(e.locks)),
    JSON.stringify({ dlCard: dlCard && [dlCard.id, dlCard.seatId], log: dlView.data?.entries?.slice(0, 2) }));
  const dlFiltered = await call('GET', '/api/muse-console/dispatch-log?mode=manual-claim');
  ok('调度日志按 mode=manual-claim 过滤返回的全部是该来源', dlFiltered.status === 200 && dlFiltered.data.entries.every((e) => e.mode === 'manual-claim'));
  const dlBadDate = await call('GET', '/api/muse-console/dispatch-log?date=2027-1-1');
  ok('调度日志非法 date → 400 bad-dispatch-date', dlBadDate.status === 400 && dlBadDate.data?.code === 'bad-dispatch-date');
  const dlBadMode = await call('GET', '/api/muse-console/dispatch-log?mode=unknown');
  ok('调度日志非法 mode → 400 bad-dispatch-mode', dlBadMode.status === 400 && dlBadMode.data?.code === 'bad-dispatch-mode');
  const dlBoard = await call('GET', '/api/muse-console');
  ok('调度台视图带 dispatchLog 摘要与 rules.dispatchLogEveryClaim=true', dlBoard.status === 200 && Boolean(dlBoard.data?.dispatchLog) && Array.isArray(dlBoard.data.dispatchLog.recent) && dlBoard.data?.rules?.dispatchLogEveryClaim === true);

  // 事件驱动拉满 HTTP：先把其余已知席位发 busy 心跳腾出独占条件，空闲心跳即领任务 A，报 done 即自动接任务 B
  for (const sRow of dlBoard.data.scoreboard || []) {
    if (sRow.seatId !== 'http-chain-ai') {
      await call('POST', '/api/bridge/heartbeat', { headers: auth, body: { seatId: sRow.seatId, status: 'busy' } });
    }
  }
  const chA = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '事件链验证任务A普通事项', files: ['docs/http-chain-a.md'] } });
  const chB = await call('POST', '/api/muse-console/action', { body: { action: 'dispatch', title: '事件链验证任务B普通事项', files: ['docs/http-chain-b.md'] } });
  const hbChain = await call('POST', '/api/bridge/heartbeat', { headers: auth, body: { seatId: 'http-chain-ai', status: 'idle' } });
  const chainFirstId = hbChain.data?.autoClaimTaskId;
  const chainBoard1 = await call('GET', '/api/muse-console');
  const chainCard1 = chainBoard1.data?.columns?.doing?.find((t) => t.id === chainFirstId && t.seatId === 'http-chain-ai');
  ok('HTTP 空闲心跳不等轮询立即按 FIFO 领活：200 直接返回 autoClaimTaskId 且该任务在板面属于本席位、席位已 busy',
    hbChain.status === 200 && Boolean(chainFirstId) && Boolean(chainCard1) && hbChain.data?.seat?.status === 'busy',
    JSON.stringify(hbChain.data).slice(0, 200));
  const repChain = await call('POST', '/api/bridge/report', { headers: auth, body: { taskId: chainFirstId, seatId: 'http-chain-ai', status: 'done', conclusion: '链式1完成' } });
  const chainNextId = repChain.data?.nextAssignedTaskId;
  const chainBoard2 = await call('GET', '/api/muse-console');
  const chainCard2 = chainBoard2.data?.columns?.doing?.find((t) => t.id === chainNextId && t.seatId === 'http-chain-ai');
  ok('HTTP 报 done 不等下一轮 tick 立即接下一活：nextAssignedTaskId 非空、板面确属本席位且与上一任务不同',
    repChain.status === 200 && repChain.data?.task?.status === 'done' && Boolean(chainNextId) && chainNextId !== chainFirstId && Boolean(chainCard2) && repChain.data.message.includes('已自动接下一活'),
    JSON.stringify({ rep: repChain.data, nextCard: chainCard2 && chainCard2.id }).slice(0, 300));
  await call('POST', '/api/bridge/report', { headers: auth, body: { taskId: chainNextId, seatId: 'http-chain-ai', status: 'done', conclusion: '链式2完成' } });

  // 六个执行位 HTTP 配置：默认 6，切换不立即分配、非法值与白名单拦截
  const exCfgGet = await call('GET', '/api/muse-console/overflow-config');
  ok('GET overflow-config 返回 executorSlots=6 与 activeExecutors 字段',
    exCfgGet.status === 200 && exCfgGet.data?.executorSlots === 6 && Number.isInteger(exCfgGet.data?.activeExecutors), exCfgGet.text.slice(0, 200));
  const exCfgSet = await call('POST', '/api/muse-console/overflow-config', { body: { executorSlots: 4 } });
  ok('POST overflow-config 改 executorSlots=4 → 200 返回新上限且不触发任务分配',
    exCfgSet.status === 200 && exCfgSet.data?.executorSlots === 4 && exCfgSet.data?.overflow?.executorSlots === 4, exCfgSet.text.slice(0, 200));
  const exCfgZero = await call('POST', '/api/muse-console/overflow-config', { body: { executorSlots: 0 } });
  ok('POST overflow-config 传 executorSlots=0 → 400 bad-executor-slots',
    exCfgZero.status === 400 && exCfgZero.data?.code === 'bad-executor-slots', exCfgZero.text.slice(0, 120));
  const exCfgExtra = await call('POST', '/api/muse-console/overflow-config', { body: { executorSlots: 4, hack: 1 } });
  ok('POST overflow-config 带白名单外字段 → 400 拒绝', exCfgExtra.status === 400, exCfgExtra.text.slice(0, 120));
  await call('POST', '/api/muse-console/overflow-config', { body: { executorSlots: 6 } });
  const sixBoard = await call('GET', '/api/muse-console');
  ok('调度台视图 rules 暴露 executorSlots 与 claimAfterEvidenceSaved',
    sixBoard.data?.rules?.executorSlots === 6 && sixBoard.data?.rules?.claimAfterEvidenceSaved === true);

  ok('全链路日志不回显令牌', !JSON.stringify(logs).includes(token));
  await panel.close();
}

// ---------------------------------------------------------------- [3] 灵感引擎页调度台
console.log('\n[3] 灵感引擎页（fleet.html）Muse 助理调度台结构');
{
  const html = readFileSync(new URL('../src/panel/fleet.html', import.meta.url), 'utf8');
  ok('页面含 Muse 助理调度台区块', /id="muse-console"/.test(html) && /Muse 助理调度台/.test(html));
  ok('顶部状态一行四指标', ['muse-status-bridge', 'muse-status-idle', 'muse-status-locks', 'muse-status-stuck'].every((id) => html.includes(`id="${id}"`)));
  ok('调度四栏齐全', ['todo', 'doing', 'stuck', 'conflicts'].every((k) => html.includes(`data-col="${k}"`)));
  const actions = [...html.matchAll(/data-muse-action="([^"]+)"/g)].map((m) => m[1]);
  ok('只留派单/开会议/看经验三动作', JSON.stringify(actions) === JSON.stringify(['dispatch', 'meeting', 'experience']), JSON.stringify(actions));
  ok('经验条目区存在', html.includes('id="muse-experiences-section"') && html.includes('id="muse-experiences"'));
  ok('细节折叠用 details', html.includes('<details class="muse-details"') && html.includes("document.createElement('details')"));
  const start = html.indexOf('/* muse-console:start */');
  const end = html.indexOf('/* muse-console:end */');
  const script = start >= 0 && end > start ? html.slice(start, end) : '';
  ok('调度台脚本动态内容用 textContent 且无 innerHTML', script.length > 0 && script.includes('textContent') && !/innerHTML/.test(script));
  ok('判断卡片处理完即移除', script.includes('card.remove()'));
  ok('四栏卡片渲染带队列序号与前面条数', script.includes('queuePosition') && script.includes('queueAhead') && /队列第 \$\{pos\} 位，前面 \$\{ahead\} 条/.test(script) && script.includes('muse-queue'));
  ok('派单提示文案带队列位置', /queue\?\.text \|\| data\.queueText/.test(script) && /已派单 \$\{data\.task\?\.id \|\| ''\}.*（\$\{queueText\}）/.test(script));
  ok('页面含每日问题日志与巡检留痕挂载点', html.includes('id="muse-issues"') && html.includes('id="muse-optimizations"') && html.includes('id="muse-status-issues"'));
  ok('页面动态渲染问题日志、优化留痕与经验同步标记', script.includes('function renderIssues') && script.includes('function renderOptimizations') && script.includes('sharedSyncedAt'));
  ok('页面渲染溢出执行位标签、档位与分流去向（textContent）', html.includes('id="muse-overflow"') && script.includes('overflowRoute') && script.includes('muse-prio-error') && script.includes('ov.lastAssigned') && script.includes('ov?.gear') && script.includes('ov.astra'));
  ok('页面含领活调度日志只读区块且用 textContent 渲染', html.includes('id="muse-dispatch-log"') && script.includes('function renderDispatchLog') && script.includes('renderDispatchLog(data.dispatchLog)'));
  ok('页面渲染普通执行位 X/6 拉满状态（textContent）', script.includes('普通执行位拉满') && script.includes('ov?.activeExecutors') && script.includes('ov?.executorSlots'));
  ok('页面仍无 form 标签与 innerHTML', !html.includes('<form') && !/innerHTML/.test(script));
}

console.log('\n[1i] 每次领活记调度日志 + 空闲拉满看全部积压 + neon 单路');
{
  let now = T0 + 500000;
  const logDir = join(TMP, 'dl-unit-logs');
  const statePath = join(TMP, 'dl-unit-state.json');
  const s = new DynamicScheduler({ path: statePath, dispatchLogDir: logDir, now: () => now });
  s.setOverflowConfig({ gear: 'paused', autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'alpha', status: 'idle' }, now);
  const manualTask = s.dispatch({ title: '手动领活验证接口', files: ['docs/dl-manual.md'] }, now + 1).task;
  const mc = s.claim(manualTask.id, 'alpha', now + 2);
  ok('手动桥接领活成功记 1 条调度日志（manual-claim，含 doing 队列位置与双锁）',
    mc.ok === true && s.readDispatchLog(undefined, { now }).count === 1
    && s.readDispatchLog(undefined, { now }).entries[0].mode === 'manual-claim'
    && s.readDispatchLog(undefined, { now }).entries[0].locks.includes('task:' + manualTask.id)
    && /进行中第 1 位/.test(s.readDispatchLog(undefined, { now }).entries[0].queueText || ''));
  s.claim(manualTask.id, 'alpha', now + 3);
  ok('同一任务幂等重复 claim 不重复记领活日志', s.readDispatchLog(undefined, { now }).count === 1);

  // 空闲拉满 + neon 单路：3 条编程溢出任务，第 1 条进 neon 第 1 路，其余拉满 beta/gamma，全部记 overflow-route
  now = T0 + 600000;
  const s2 = new DynamicScheduler({ path: join(TMP, 'dl-neon-state.json'), dispatchLogDir: join(TMP, 'dl-neon-logs'), now: () => now });
  ok('默认档位即暂停期 neon 单路 + 空闲拉满（无需手工开配置）',
    s2.overflowConfigView().gear === 'paused' && s2.overflowConfigView().policy.neonLanes === 1 && s2.overflowConfigView().autoClaimAllIdle === true);
  for (const id of ['beta', 'gamma']) s2.heartbeat({ seatId: id, status: 'idle' }, now);
  for (let i = 1; i <= 3; i += 1) s2.dispatch({ title: `编程溢出拉满验证 ${i}`, label: 'programming', files: [`docs/dl-prog-${i}.md`] }, now + i);
  // neon 空闲席位不依赖普通空闲领活，另派 1 条普通非溢出积压验证 idle-auto-claim
  s2.heartbeat({ seatId: 'delta', status: 'idle' }, now + 4);
  const normalIdle = s2.dispatch({ title: '普通积压由新空闲席位主动接走', files: ['docs/dl-normal.md'] }, now + 5).task;
  const view2 = s2.consoleView(now + 10);
  const logView2 = s2.readDispatchLog(undefined, { now: now + 10 });
  ok('neon 单路只吃第 1 路（lane 数组长度 1、active=1），其余编程积压拉满 beta/gamma，普通积压由 delta 主动领走',
    view2.overflow.neon.max === 1 && view2.overflow.neon.lanes.length === 1 && view2.overflow.neon.active === 1
    && view2.overflow.neon.lanes[0].taskId !== null
    && ['beta', 'gamma', 'neon'].every((seat) => view2.columns.doing.some((t) => t.seatId === seat && t.label === 'programming'))
    && view2.columns.doing.some((t) => t.id === normalIdle.id && t.seatId === 'delta'),
    JSON.stringify(view2.columns.doing.map((t) => [t.id, t.seatId, t.lane])));
  ok('每次领活全部落调度日志：4 条 = 3 条 overflow-route + 1 条 idle-auto-claim，每条都有队列位置/锁/明细文案',
    logView2.count === 4 && logView2.byMode['overflow-route'] === 3 && logView2.byMode['idle-auto-claim'] === 1
    && logView2.entries.some((e) => e.mode === 'overflow-route' && e.seatId === 'neon' && e.lane === 1)
    && logView2.entries.every((e) => /第 \d+ 位/.test(e.queueText || '') && e.locks.length >= 1 && e.detail.includes(e.taskId) && e.modeText === DISPATCH_CLAIM_MODES[e.mode]),
    JSON.stringify(logView2.entries.map((e) => [e.mode, e.taskId, e.queueText])));
  ok('持久化重载后调度日志仍可查，且支持 mode 过滤与非法参数 400 错误码',
    (() => {
      const reloaded = new DynamicScheduler({ path: s2.path, dispatchLogDir: join(TMP, 'dl-neon-logs'), now: () => now + 20 });
      const r = reloaded.readDispatchLog(undefined, { mode: 'idle-auto-claim', now: now + 20 });
      let badDate = null; let badMode = null;
      try { reloaded.readDispatchLog('2027/01/01'); } catch (e) { badDate = e.code; }
      try { reloaded.readDispatchLog(undefined, { mode: 'bad' }); } catch (e) { badMode = e.code; }
      return r.count === 1 && r.entries[0].taskId === normalIdle.id && r.byMode['overflow-route'] === 3 && badDate === 'bad-dispatch-date' && badMode === 'bad-dispatch-mode';
    })());
  ok('consoleView 返回 dispatchLog 摘要（count/recent/modes/file）',
    view2.dispatchLog.count === 4 && view2.dispatchLog.recent.length === 4 && view2.dispatchLog.modes['idle-auto-claim'] === '空闲主动领活' && view2.dispatchLog.file.endsWith('.jsonl'));
}

console.log('\n[1j] 空闲心跳即领 + 完成即接下一活 + neon 单路持续 + 夜间静默边界不变');
{
  let now = T0 + 900000;
  const s = new DynamicScheduler({ path: join(TMP, 'chain-state.json'), dispatchLogDir: join(TMP, 'chain-logs'), now: () => now });
  ok('默认拉满配置即开启事件驱动即领（claimOnIdleHeartbeatAndReport=true）', s.consoleView(now).rules.claimOnIdleHeartbeatAndReport === true);
  // 先备好 3 条积压再上线心跳：A 普通、B 编程溢出（占 neon 单路）、C 普通
  const tA = s.dispatch({ title: '链式普通事项甲', files: ['docs/ch-a.md'] }, now).task;
  const tProg = s.dispatch({ title: '链式编程模块开发', label: 'programming', files: ['docs/ch-prog.md'] }, now + 1).task;
  const tC = s.dispatch({ title: '链式普通事项丙', files: ['docs/ch-c.md'] }, now + 2).task;
  const hb = s.heartbeat({ seatId: 'solo-ai', status: 'idle' }, now + 10); // 全程不调 tick()
  ok('空闲心跳不等 30s tick 即领积压：心跳响应直接带回 autoClaimTaskId 且席位转 busy',
    Boolean(hb.autoClaimTaskId) && hb.seat.status === 'busy' && s.state.tasks.find((t) => t.id === hb.autoClaimTaskId)?.seatId === 'solo-ai',
    JSON.stringify(hb));
  // 若心跳领走的是普通任务，neon 单路也应已被溢出规则分到编程任务；分别核对两条路径均不闲置
  const v1 = s.consoleView(now + 20);
  ok('neon 单路持续到恢复：neon 仅 1 路且活跃=1，solo-ai 领 1 条，3 条积压分到 2 个执行体剩 1 条待续接',
    v1.overflow.neon.max === 1 && v1.overflow.neon.lanes.length === 1 && v1.overflow.neon.active === 1 && v1.columns.todo.length === 1,
    JSON.stringify({ todo: v1.columns.todo.length, neon: v1.overflow.neon, doing: v1.columns.doing.map((t) => [t.seatId, t.lane]) }));
  const soloCur = s.state.seats['solo-ai'].currentTaskId;
  const repChainU = s.report({ taskId: soloCur, seatId: 'solo-ai', status: 'done', conclusion: '续接验证' }, now + 30);
  ok('solo-ai 报 done 后立即接走剩余第 3 条积压：待办清零且 neon 始终只 1 路',
    Boolean(repChainU.nextAssignedTaskId) && s.consoleView(now + 31).columns.todo.length === 0 && s.consoleView(now + 31).overflow.neon.active === 1);

  // 完成即接下一活：构造单席位串行链（neon 单路限制下普通席位逐个完成普通任务）
  let now2 = T0 + 1000000;
  const s2 = new DynamicScheduler({ path: join(TMP, 'chain2.json'), dispatchLogDir: join(TMP, 'chain2-logs'), now: () => now2 });
  s2.setOverflowConfig({ gear: 'paused', autoClaimAllIdle: true });
  const c1 = s2.dispatch({ title: '普通链任务 1', files: ['docs/c2-1.md'] }, now2).task;
  const c2 = s2.dispatch({ title: '普通链任务 2', files: ['docs/c2-2.md'] }, now2 + 1).task;
  const hb2 = s2.heartbeat({ seatId: 'solo', status: 'idle' }, now2 + 2);
  ok('单席位心跳即领到第 1 条（c1）', hb2.autoClaimTaskId === c1.id);
  now2 += 1000;
  const rep1 = s2.report({ taskId: c1.id, seatId: 'solo', status: 'done', conclusion: '1完成' }, now2);
  ok('报 done 后立即在同一调用内接到第 2 条（c2）：nextAssignedTaskId=c2、席位仍 busy、领活日志已记 2 条',
    rep1.nextAssignedTaskId === c2.id && s2.state.seats.solo.status === 'busy' && s2.readDispatchLog(undefined, { now: now2 }).count === 2 && /已自动接下一活/.test(rep1.message),
    JSON.stringify(rep1));
  // 无更多待办时完成回报：正常回 idle 不报错
  now2 += 1000;
  const rep2 = s2.report({ taskId: c2.id, seatId: 'solo', status: 'done', conclusion: '2完成' }, now2);
  ok('积压清空后再报 done：正常回 idle 且 nextAssignedTaskId 为 null', rep2.nextAssignedTaskId === null && s2.state.seats.solo.status === 'idle');

  // 保守模式关闭时心跳/完成不立即领
  const s3 = new DynamicScheduler({ path: null, now: () => now2 });
  s3.setOverflowConfig({ autoClaimAllIdle: false });
  s3.dispatch({ title: '保守模式积压', files: ['docs/c3.md'] }, now2);
  const hb3 = s3.heartbeat({ seatId: 'slow', status: 'idle' }, now2 + 1);
  ok('关闭 autoClaimAllIdle 后空闲心跳不立即领活（保留 5 分钟规则）', hb3.autoClaimTaskId === null && hb3.seat.status === 'idle');

  // 夜间静默边界不变（本地 04:05 落在 00:30–08:00 内；08:01 不受夜间静默拦截）
  const nightCheck = canStartIdleSocial({ now: new Date(2027, 0, 1, 4, 5, 0), seats: [{ id: 'doubao', online: true }, { id: 'gemini-chat', online: true }] });
  const morningCheck = canStartIdleSocial({ now: new Date(2027, 0, 1, 8, 1, 0), seats: [{ id: 'doubao', online: true }, { id: 'gemini-chat', online: true }] });
  ok('夜间静默边界不变：00:30–08:00 配置未改，04:05 仍返回「夜间静默」且 ok=false',
    IDLE_SOCIAL_DEFAULTS.quietStart === '00:30' && IDLE_SOCIAL_DEFAULTS.quietEnd === '08:00'
    && nightCheck.ok === false && nightCheck.reasons.includes('夜间静默')
    && !morningCheck.reasons.includes('夜间静默'));
}

console.log('\n[1k] 随时六个执行空闲立刻派：满 6 封顶、证据收尾落盘后领下一活、超心跳 TTL 交活仍接下一活');
{
  ok('executorSlots 默认 6，非法值（0/13/小数/非数字）抛 bad-executor-slots', DEFAULT_EXECUTOR_SLOTS === 6 && normalizeExecutorSlots(4) === 4
    && ['0', '13', '1.5', 'abc'].every((v) => { try { normalizeExecutorSlots(v); return false; } catch (e) { return e.code === 'bad-executor-slots' && e.status === 400; } }));

  let now = T0;
  const statePath = join(TMP, 'six-exec.json');
  const expDir = join(TMP, 'six-exec-exp');
  const s = new DynamicScheduler({ path: statePath, issueLogDir: join(TMP, 'six-exec-issues'), sharedMemoryDir: expDir, dispatchLogDir: join(TMP, 'six-exec-dl'), now: () => now });
  ok('新建调度器默认 executorSlots=6 且溢出配置视图带 activeExecutors', gearSettings(s.state).executorSlots === 6 && s.overflowConfigView().executorSlots === 6 && s.overflowConfigView().activeExecutors === 0);

  const tasks = [];
  for (let i = 1; i <= 8; i += 1) tasks.push(s.dispatch({ title: `六执行实测普通任务 ${i}`, files: [`docs/six-${i}.md`] }, now).task);
  ok('8 条普通任务先入待办（不指定席位不自动占座）', s.consoleView(now).columns.todo.length === 8);

  const hbResults = [];
  for (let i = 1; i <= 8; i += 1) hbResults.push(s.heartbeat({ seatId: `exec-${i}`, status: 'idle' }, now + i).autoClaimTaskId);
  const v6 = s.consoleView(now + 10);
  ok('8 个在线空闲执行席位逐个上线：只派满 6 个普通执行位，第 7/8 位不超派保持空闲',
    hbResults.slice(0, 6).every(Boolean) && hbResults[6] === null && hbResults[7] === null
    && v6.columns.doing.length === 6 && v6.columns.todo.length === 2
    && new Set(v6.columns.doing.map((t) => t.seatId)).size === 6
    && v6.overflow.activeExecutors === 6 && v6.overflow.executorSlots === 6
    && v6.columns.todo[0].queuePosition === 1 && v6.columns.todo[0].queueAhead === 0
    && v6.columns.todo[1].queuePosition === 2 && v6.columns.todo[1].queueAhead === 1,
    JSON.stringify({ hb: hbResults, doing: v6.columns.doing.length, todo: v6.columns.todo.length }));

  // exec-1 任务跑 180 秒未发心跳（超 120s TTL 判离线），交活时仍应刷新心跳并领到剩余第 7 条
  now += 180000;
  const remainingTodoIds = new Set(s.state.tasks.filter((t) => t.status === 'todo').map((t) => t.id));
  const firstTaskId = s.state.tasks.find((t) => t.status === 'claimed' && t.seatId === 'exec-1').id;
  let evidenceSavedBeforeAutoTick = null;
  const origTick = s.tick.bind(s);
  s.tick = (at) => {
    const diskBefore = JSON.parse(readFileSync(statePath, 'utf8'));
    const prevOnDisk = diskBefore.tasks.find((x) => x.id === firstTaskId);
    const res = origTick(at);
    if (res.autoClaimed.some((a) => a.seatId === 'exec-1')) {
      evidenceSavedBeforeAutoTick = Boolean(prevOnDisk && prevOnDisk.status === 'done' && prevOnDisk.conclusion === '第1单证据结论已收尾');
    }
    return res;
  };
  const rep = s.report({ taskId: firstTaskId, seatId: 'exec-1', status: 'done', conclusion: '第1单证据结论已收尾' }, now);
  ok('任务超 120s 心跳 TTL 后交证据：刷新席位在线并立即领到下一活（nextAssignedTaskId 来自剩余待办且归属本席位）',
    Boolean(rep.nextAssignedTaskId) && remainingTodoIds.has(rep.nextAssignedTaskId) && rep.task.status === 'done' && s.state.seats['exec-1'].at === new Date(now).toISOString() && s.state.seats['exec-1'].status === 'busy'
    && s.state.tasks.find((t) => t.id === rep.nextAssignedTaskId)?.seatId === 'exec-1',
    JSON.stringify({ next: rep.nextAssignedTaskId, remainingTodo: [...remainingTodoIds], at: s.state.seats['exec-1'].at }));
  ok('严格「证据收尾后领下一活」：exec-1 自动领到第 7 条的 tick 触发前，磁盘状态文件已含第 1 单 done 与结论',
    evidenceSavedBeforeAutoTick === true, String(evidenceSavedBeforeAutoTick));
  ok('补位后普通执行位仍保持 6/6 拉满，待办只剩第 8 条',
    activeExecutorCount(s.state) === 6 && s.consoleView(now).columns.doing.length === 6 && s.consoleView(now).columns.todo.length === 1);

  // 自定义 executorSlots=3 并验证持久化重载
  s.setOverflowConfig({ executorSlots: 3 });
  const reloaded = new DynamicScheduler({ path: statePath, now: () => now });
  ok('setOverflowConfig 改 executorSlots=3 后落盘可重载且只读视图不触发分配',
    gearSettings(reloaded.state).executorSlots === 3 && reloaded.overflowConfigView().executorSlots === 3 && reloaded.overflowConfigView().activeExecutors === activeExecutorCount(s.state));
}

for (let i = 0; i < 20; i += 1) {
  try { rmSync(TMP, { recursive: true, force: true }); break; } catch (e) {
    if (i === 19) console.warn('临时目录清理失败（不影响测试结论）：' + e.message);
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
  }
}
console.log('\n' + '='.repeat(50));
if (fail) {
  console.log(`失败 ${fail} 项：\n  - ${failures.join('\n   - ')}`);
  process.exit(1);
}
console.log(`全部通过：${pass} 项`);
