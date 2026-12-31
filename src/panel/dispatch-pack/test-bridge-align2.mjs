// 新字段(deferred/日志事件)与桥接形状对齐复核（2027-01-01）
import assert from 'node:assert';
import { balancedRound } from './load-balance.mjs';
import { summarizeDay } from './dispatch-log.mjs';
import { ledgerTaskToBridge, bridgeStartToLedger, fileLockState }
  from '../../../../neon-test/dispatch-bridge/src/p0-adapter.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
const r = balancedRound({ now, locks: {}, seats: [{ id: 'a', lastOkAt: now, free: true }],
  tasks: [
    { id: 'h1', title: '重1', status: 'queued', etaMinutes: 60, enqueuedAt: now - 2000, tags: ['coding'] },
    { id: 'h2', title: '重2', status: 'queued', etaMinutes: 60, enqueuedAt: now - 1000, tags: ['coding'] },
    { id: 'l1', title: '轻1', status: 'queued', etaMinutes: 5, enqueuedAt: now, tags: ['文档'] }] });
// deferred 任务喂桥接转换：应为 pending、字段齐、extra size 不污染
ok(r.deferred.length >= 1, '有延后任务');
for (const d of r.deferred) {
  const b = ledgerTaskToBridge(d.task);
  ok(b.status === 'pending' && b.id === String(d.task.id), 'deferred->bridge pending');
  ok(!('size' in b) && !('sizeReason' in b), 'size标注不进桥接形状');
  ok(Array.isArray(b.labels), 'labels数组');
}
// suggestions 任务喂桥接 start 回写：形状可被 bridgeStartToLedger 吃
const s = r.suggestions[0];
const start = bridgeStartToLedger({ agentId: s.seat, estimatedMinutes: 30, startedAt: new Date(now).toISOString() }, now);
ok(start.status === 'running' && start.owner === s.seat, '派单->桥接start回写');
// 日志事件类型与汇总器对齐：balancedRound events 全被 summarizeDay 计数、无未知丢失
const day = summarizeDay({ events: r.events, tasks: r.tasks });
const total = Object.values(day.counts).reduce((a, b) => a + b, 0);
ok(total === r.events.length, '事件计数不丢');
ok(r.events.every(e => typeof e.type === 'string'), '事件都有type');
// 锁形状与桥接 fileLockState 一致
ok(fileLockState({ id: 'x', files: ['a.mjs'] }, { 'a.mjs': 'y' }).locked === true, '锁表形状一致');
console.log(`BRIDGE ALIGN2 PASS ${n} assertions`);
