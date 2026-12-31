// 调度全链长跑模拟（2027-01-01）：100轮事件流不变量
import assert from 'node:assert';
import { balancedRound } from './load-balance.mjs';
import { groupByColumn } from './ledger-sync.mjs';
import { summarizeDay } from './dispatch-log.mjs';
let seed = 2027; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
let now = Date.now();
let queue = [], running = new Map(), doneCount = 0, idSeq = 0;
const allEvents = [];
const seats = Array.from({ length: 6 }, (_, i) => ({ id: 'seat-' + i, free: i % 2 === 0,
  done: 10, failed: 1, lastOkAt: now }));
for (let round = 0; round < 100; round++) {
  now += 60e3; // 每轮1分钟
  // 新任务到达 0-3 条
  for (let i = 0, k = Math.floor(rnd() * 4); i < k; i++)
    queue.push({ id: 't' + (idSeq++), title: '任务', status: 'queued',
      etaMinutes: 5 + Math.floor(rnd() * 60), enqueuedAt: now,
      tags: rnd() > .5 ? ['coding'] : ['文档'], files: ['f' + Math.floor(rnd() * 5) + '.mjs'] });
  // 席位心跳：随机1席假在线
  for (const s of seats) s.lastOkAt = rnd() > .15 ? now : now - 3600e3;
  const locks = {}; for (const [tid, t] of running) locks[t.files[0]] = tid;
  const r = balancedRound({ tasks: [...queue, ...running.values()], seats, locks, now, neonLanes: 1 });
  allEvents.push(...r.events);
  // 不变量
  const used = r.suggestions.map(s => s.seat);
  assert(new Set(used).size === used.length, `轮${round}一席多派`);
  assert(r.suggestions.every(s => seats.find(x => x.id === s.seat).lastOkAt > now - 5 * 60e3),
    `轮${round}派假在线`);
  const heavy = r.suggestions.filter(s => s.size === 'heavy').length;
  assert(r.suggestions.length <= 1 || heavy <= Math.ceil(r.suggestions.length / 2),
    `轮${round}重扎堆${heavy}/${r.suggestions.length}`);
  // 派单转running，延后回队列，卡住回收回队列(重试)
  const dispatched = new Set(r.suggestions.map(s => s.task));
  for (const s of r.suggestions) {
    const t = queue.find(q => q.id === s.task);
    if (t) running.set(t.id, { ...t, status: 'running', startedAt: now, owner: s.seat });
  }
  queue = r.deferred.map(d => ({ ...d.task, status: 'queued' }));
  for (const t of r.tasks) if (t.status === 'blocked' && running.has(t.id)) {
    running.delete(t.id); queue.push({ ...t, status: 'queued', enqueuedAt: now }); }
  // running 随机完成
  for (const [tid] of [...running]) if (rnd() > .5) { running.delete(tid); doneCount++; }
  // 四栏总数 = 存活任务（队列+running，延后已在队列）
  const cols = groupByColumn([...queue, ...running.values()]);
  const total = Object.values(cols.counts).reduce((a, b) => a + b, 0);
  assert(total === queue.length + running.size, `轮${round}四栏账不平${total}!=${queue.length + running.size}`);
}
const day = summarizeDay({ events: allEvents, tasks: [...queue, ...running.values()], date: '2027-01-01' });
console.log(`100轮长跑: 生成${idSeq} 完成${doneCount} 队列剩${queue.length} running${running.size} 事件${allEvents.length}`);
console.log('日报:', day.summary);
assert(doneCount > 50, '长跑有真实吞吐');
assert(idSeq === doneCount + queue.length + running.size, '总账平:生成=完成+存活');
console.log('LONGRUN PASS 100 rounds invariants');
