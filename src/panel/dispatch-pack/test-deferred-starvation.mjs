// 延后重任务下一轮补派+饥饿防护实测（2027-01-01）
import assert from 'node:assert';
import { balancedRound, balanceBatch } from './load-balance.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
const seats = [{ id: 'a', lastOkAt: now, free: true }, { id: 'b', lastOkAt: now, free: true }];
// 第1轮：3重1轻2席位 -> 派1重1轻，延后2重
let queue = [
  { id: 'h1', title: '重1', status: 'queued', etaMinutes: 60, enqueuedAt: now - 3000, tags: ['coding'] },
  { id: 'h2', title: '重2', status: 'queued', etaMinutes: 60, enqueuedAt: now - 2000, tags: ['coding'] },
  { id: 'h3', title: '重3', status: 'queued', etaMinutes: 60, enqueuedAt: now - 1000, tags: ['coding'] },
  { id: 'l1', title: '轻1', status: 'queued', etaMinutes: 5, enqueuedAt: now, tags: ['文档'] },
];
let r = balancedRound({ tasks: queue, seats, locks: {}, now });
ok(r.suggestions.length === 2 && r.deferred.length === 2, '第1轮派2延后2');
// 第2轮：延后重任务+新轻活补派，最老重任务优先
queue = [...r.deferred.map(d => ({ ...d.task, status: 'queued' })),
  { id: 'l2', title: '轻2', status: 'queued', etaMinutes: 5, enqueuedAt: now + 1000, tags: ['文档'] }];
r = balancedRound({ tasks: queue, seats, locks: {}, now: now + 60000 });
ok(r.suggestions.some(s => s.task === 'h2'), '第2轮最老延后重任务补派');
ok(r.suggestions.length === 2, '第2轮派满2');
// 第3轮：剩1重+1轻全派完，无饥饿残留
queue = [...r.deferred.map(d => ({ ...d.task, status: 'queued' })),
  { id: 'l3', title: '轻3', status: 'queued', etaMinutes: 5, enqueuedAt: now + 2000, tags: ['文档'] }];
r = balancedRound({ tasks: queue, seats, locks: {}, now: now + 120000 });
ok(r.suggestions.length === 2 && r.deferred.length === 0, '第3轮清完');
// 饥饿防护：轻活持续涌入10轮，老重任务不得被饿死（每轮至少1重槽且最老优先）
let heavy = { id: 'old-heavy', title: '老重', status: 'queued', etaMinutes: 90,
  enqueuedAt: now - 7200e3, tags: ['coding'] };
let dispatchedAtRound = -1;
for (let round = 0; round < 10; round++) {
  const lights = Array.from({ length: 4 }, (_, i) => ({ id: `L${round}-${i}`, title: '轻',
    status: 'queued', etaMinutes: 5, enqueuedAt: now + round * 1000 + i, tags: ['文档'] }));
  const rr = balancedRound({ tasks: [heavy, ...lights], seats, locks: {}, now: now + round * 60000 });
  if (rr.suggestions.some(s => s.task === 'old-heavy')) { dispatchedAtRound = round; break; }
}
ok(dispatchedAtRound === 0, `老重任务首轮即派（第${dispatchedAtRound}轮），不饥饿`);
// balanceBatch 重任务挑选按入队序（最老先占重槽）
const b = balanceBatch([
  { id: 'new-h', etaMinutes: 60, enqueuedAt: now, tags: ['coding'] },
  { id: 'old-h', etaMinutes: 60, enqueuedAt: now - 9999, tags: ['coding'] },
  { id: 'l', etaMinutes: 5, enqueuedAt: now, tags: ['文档'] }], { batchSize: 2 });
ok(b.batch.some(t => t.id === 'old-h'), '重槽最老优先');
console.log(`DEFERRED/STARVATION PASS ${n} assertions`);
