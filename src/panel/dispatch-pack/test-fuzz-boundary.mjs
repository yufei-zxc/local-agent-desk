// 接线包边界/fuzz补测（2027-01-01）：脏数据/空席位/锁冲突风暴，不崩不误派
import assert from 'node:assert';
import { runDispatchRound, adaptTask, adaptSeat } from './index.mjs';
import { balancedRound } from './load-balance.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
// 空输入
let r = runDispatchRound({ tasks: [], seats: [], locks: {}, now });
ok(r.suggestions.length === 0 && r.events.length === 0, '空输入不崩');
r = balancedRound({ tasks: [], seats: [], locks: {}, now });
ok(r.suggestions.length === 0, 'balancedRound空输入');
// 脏任务：缺字段/怪状态/负eta/字符串时间/重复id
const dirty = [
  {}, { id: null }, { id: 'a', status: '???', etaMinutes: -5 },
  { id: 'b', status: 'queued', etaMinutes: 'x', enqueuedAt: 'not-a-date', tags: 'coding' },
  { id: 'c', status: 'queued', etaMinutes: 10, enqueuedAt: now, files: 'x.mjs' },
  { id: 'c', status: 'queued', etaMinutes: 10, enqueuedAt: now },
];
try {
  r = runDispatchRound({ tasks: dirty, seats: [{ id: 's1', lastOkAt: now }], locks: {}, now });
  ok(true, '脏任务不崩');
  ok(r.suggestions.every(s => s.seat === 's1'), '脏数据不误派到不存在席位');
} catch (e) { ok(false, '脏任务崩了: ' + e.message); }
// 空席位/全假在线：只排队不派
r = runDispatchRound({ tasks: [{ id: 'q', title: 't', status: 'queued', enqueuedAt: now }],
  seats: [{ id: 'fake', lastOkAt: now - 3600e3 }], locks: {}, now });
ok(r.suggestions.length === 0, '全假在线不派单');
// 锁冲突风暴：50任务同文件+1持锁running，全部跳过不误派
const storm = [{ id: 'holder', title: 'h', status: 'running', etaMinutes: 600,
  startedAt: now, enqueuedAt: now, files: ['hot.mjs'] },
  ...Array.from({ length: 50 }, (_, i) => ({ id: 'w' + i, title: 'w', status: 'queued',
    etaMinutes: 10, enqueuedAt: now + i, files: ['hot.mjs'] }))];
r = runDispatchRound({ tasks: storm, seats: [{ id: 's1', lastOkAt: now }, { id: 's2', lastOkAt: now }],
  locks: { 'hot.mjs': 'holder' }, now });
ok(r.suggestions.length === 0, '锁冲突风暴全跳过');
ok(r.events.filter(e => e.type === 'lock-conflict-skip').length === 50, '50条冲突事件齐');
// 锁表脏数据：幽灵锁主应被释放
r = runDispatchRound({ tasks: [{ id: 'q', title: 't', status: 'queued', enqueuedAt: now, files: ['a.mjs'] }],
  seats: [{ id: 's1', lastOkAt: now }], locks: { 'a.mjs': 'ghost', 'b.mjs': null }, now });
ok(r.suggestions.length === 1, '幽灵锁释放后可派');
// 确定性 fuzz：随机任务/席位/锁，断言不变量
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let round = 0; round < 200; round++) {
  const seats = Array.from({ length: Math.floor(rnd() * 5) }, (_, i) =>
    ({ id: 's' + i, lastOkAt: now - Math.floor(rnd() * 20) * 60e3, free: rnd() > .5,
       done: Math.floor(rnd() * 20), failed: Math.floor(rnd() * 5) }));
  const tasks = Array.from({ length: Math.floor(rnd() * 12) }, (_, i) =>
    ({ id: 't' + i, title: 't', status: ['queued', 'running', 'blocked'][Math.floor(rnd() * 3)],
       etaMinutes: 5 + Math.floor(rnd() * 60), enqueuedAt: now - Math.floor(rnd() * 3600e3),
       startedAt: now - Math.floor(rnd() * 3600e3), tags: rnd() > .5 ? ['coding'] : [],
       files: rnd() > .5 ? ['f' + Math.floor(rnd() * 3) + '.mjs'] : [] }));
  const locks = {}; for (const t of tasks) if (t.status === 'running' && t.files.length) locks[t.files[0]] = t.id;
  const out = balancedRound({ tasks, seats, locks, now, neonLanes: 1 });
  const seatIds = new Set(seats.map(s => s.id));
  const usedSeats = out.suggestions.map(s => s.seat);
  assert(out.suggestions.every(s => seatIds.has(s.seat)), `round${round} 派到不存在席位`);
  assert(new Set(usedSeats).size === usedSeats.length, `round${round} 一席多派`);
  assert(out.suggestions.every(s => tasks.find(t => t.id === s.task)?.status === 'queued'),
    `round${round} 派了非queued任务`);
  const heavy = out.suggestions.filter(s => s.size === 'heavy').length;
  assert(heavy <= Math.max(1, Math.floor(out.suggestions.length / 2)) || out.suggestions.length <= 1,
    `round${round} 重扎堆 ${heavy}/${out.suggestions.length}`);
}
ok(true, 'fuzz 200轮不变量全过（不误派/一席一派/只派queued/重不扎堆）');
// adapt 脏输入
ok(adaptTask(null).status === 'queued', 'adaptTask null兜底');
ok(adaptSeat({}).lastOkAt === null, 'adaptSeat空兜底');
const bk = balancedRound({ now, locks: {}, neonLanes: 1, seats: [{ id: 'a', lastOkAt: now }],
  tasks: Array.from({ length: 10 }, (_, i) => ({ id: 'h' + i, title: '重', status: 'queued',
    etaMinutes: 60, enqueuedAt: now - i, tags: ['coding'] })) });
ok(bk.overflow.backlog === 10 && bk.overflow.needSplit === true, '溢出积压含延后任务');
ok(adaptSeat({ id: 'b', status: 'busy', timestamp: now }, now).busyUntil >= now + 60e3, 'busy席位至少挡1分钟');
console.log(`FUZZ/BOUNDARY PASS ${n} assertions`);
