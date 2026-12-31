// 本机接线预演（2027-01-01，desk-fresh 克隆形状模拟，不碰本体）
// 模拟宿主：task-share 任务形状(state/elapsedMs/etaMinutes) + drivers 席位形状
// -> 适配层 -> runDispatchRound，验证白天照包接的整条链。
import assert from 'node:assert';
import { runDispatchRound, adaptTask } from './index.mjs';
const now = Date.now(); let n = 0; const ok = (c, m) => { assert(c, m); n++; };
// 宿主 task-share 形状（live.html 实测字段：agentId/title/state/elapsedMs/etaMinutes/overdue）
const hostTasks = [
  { id: 't-run', agentId: 'doubao', title: '改代码', state: 'running', elapsedMs: 20 * 60e3, etaMinutes: 10, overdue: true },
  { id: 't-wait', agentId: null, title: '写文档', state: 'queued', elapsedMs: 0, etaMinutes: 15 },
  { id: 't-code', agentId: null, title: '修bug', state: 'queued', elapsedMs: 0, etaMinutes: 20, tags: ['coding'] },
];
// 宿主 drivers 形状（id/online/lastSeenAt 近似，真实字段白天核）
const hostSeats = [
  { id: 'workbuddy', online: true, lastSeenAt: now, free: true, done: 18, failed: 2 },
  { id: 'fake-online', online: true, lastSeenAt: now - 30 * 60e3, free: true, done: 99, failed: 0 },
];
// 宿主形状 -> 账本形状（接线时在调用处做这层 map，包内适配兜底别名）
const tasks = hostTasks.map(t => adaptTask({ ...t,
  status: t.state === 'overdue' ? 'running' : t.state,
  owner: t.agentId, startedAt: t.elapsedMs ? now - t.elapsedMs : null,
  enqueuedAt: now - (t.elapsedMs || 60e3) }));
const r = runDispatchRound({ tasks, seats: hostSeats, locks: {}, now, neonLanes: 1 });
ok(r.tasks.find(t => t.id === 't-run').status === 'blocked', '超150%回收blocked');
ok(r.rescues[0]?.action === 'switch' && r.rescues[0]?.to === 'workbuddy', '自救换到真空闲席位');
ok(r.suggestions.every(s => s.seat !== 'fake-online'), '假在线席位不派单');
ok(r.suggestions.length === 1 && r.suggestions[0].seat === 'workbuddy', '空闲领活一条');
ok(r.overflow.neon.join() === 't-code', '编程任务溢出neon单路');
ok(r.events.some(e => e.type === 'seat-skipped' && e.seat === 'fake-online'), '假在线事件落日志');
console.log(`REHEARSAL PASS ${n} assertions（宿主形状模拟链通，白天只剩三处字段实核）`);
