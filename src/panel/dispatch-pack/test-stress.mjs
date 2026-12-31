// 大队列压测（2027-01-01）：500任务/32席位一轮调度耗时与正确性
import assert from 'node:assert';
import { balancedRound } from './load-balance.mjs';
import { groupByColumn } from './ledger-sync.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
let seed = 99; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const seats = Array.from({ length: 32 }, (_, i) => ({
  id: 'seat-' + i, lastOkAt: i < 28 ? now : now - 3600e3, // 4假在线
  free: i % 2 === 0, done: Math.floor(rnd() * 50), failed: Math.floor(rnd() * 10) }));
const tasks = Array.from({ length: 500 }, (_, i) => ({
  id: 't' + i, title: '任务' + i,
  status: i < 40 ? 'running' : i < 60 ? 'blocked' : 'queued',
  etaMinutes: 5 + Math.floor(rnd() * 90),
  enqueuedAt: now - Math.floor(rnd() * 7200e3),
  startedAt: now - Math.floor(rnd() * 7200e3),
  tags: rnd() > .5 ? ['coding'] : ['文档'],
  files: ['f' + Math.floor(rnd() * 50) + '.mjs'] }));
const locks = {}; for (const t of tasks) if (t.status === 'running') locks[t.files[0]] = t.id;
const t0 = performance.now();
const r = balancedRound({ tasks, seats, locks, now, neonLanes: 6 });
const ms = performance.now() - t0;
console.log(`500任务/32席位一轮: ${ms.toFixed(1)}ms 派单${r.suggestions.length} 延后${r.deferred.length} 事件${r.events.length}`);
ok(ms < 1000, `一轮<1s（实测${ms.toFixed(1)}ms）`);
ok(r.suggestions.length <= 28, '派单不超过真可派席位28');
ok(new Set(r.suggestions.map(s => s.seat)).size === r.suggestions.length, '一席一派');
ok(r.suggestions.every(s => !['seat-28','seat-29','seat-30','seat-31'].includes(s.seat)), '假在线零派单');
const heavy = r.suggestions.filter(s => s.size === 'heavy').length;
ok(heavy <= Math.ceil(r.suggestions.length / 2), `重不扎堆 ${heavy}/${r.suggestions.length}`);
const cols = groupByColumn([...r.tasks, ...r.deferred.map(d => d.task)]);
const total = Object.values(cols.counts).reduce((a, b) => a + b, 0);
ok(total === 500, `四栏总数=500（实测${total}）`);
// 连跑10轮稳定性
const t1 = performance.now();
for (let i = 0; i < 10; i++) balancedRound({ tasks, seats, locks, now: now + i * 1000, neonLanes: 6 });
console.log(`连跑10轮: ${(performance.now() - t1).toFixed(1)}ms`);
ok(performance.now() - t1 < 5000, '10轮<5s');
console.log(`STRESS PASS ${n} assertions`);
