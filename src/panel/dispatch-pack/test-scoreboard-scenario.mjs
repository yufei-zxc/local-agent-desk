// 记分牌免费优先路由场景实测（2027-01-01）
import assert from 'node:assert';
import { scoreboard, quotaBoard, runDispatchRound } from './index.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
// 场景席位：免费高成功 / 免费低成功 / 付费满分 / 免费离线
const seats = [
  { id: 'free-good', online: true, idle: true, free: true, done: 18, failed: 2, offline: 0, lastOkAt: now },
  { id: 'free-weak', online: true, idle: true, free: true, done: 4, failed: 6, offline: 1, lastOkAt: now },
  { id: 'paid-best', online: true, idle: true, free: false, done: 20, failed: 0, offline: 0, lastOkAt: now },
  { id: 'free-off', online: false, idle: true, free: true, done: 20, failed: 0, offline: 5, lastOkAt: now - 3600e3 },
];
// 非急：免费优先，免费里挑分高者，付费满分也不抢
ok(scoreboard.route(seats, false).id === 'free-good', '非急免费优先挑高分免费');
// 急活：成功率优先，付费满分胜出
ok(scoreboard.route(seats, true).id === 'paid-best', '急活成功率优先');
// 全免费离线/忙：无可派返回 null 不误派
ok(scoreboard.route(seats.map(s => ({ ...s, online: false })), false) === null, '全离线null');
ok(scoreboard.route(seats.map(s => ({ ...s, idle: false })), true) === null, '全忙null');
// 额度版：额度耗尽的免费席位被额度充足者反超
const q = quotaBoard.pickSeat([
  { id: 'free-empty', online: true, done: 20, failed: 0, quotaLeft: 0 },
  { id: 'paid-full', online: true, done: 16, failed: 4, quotaLeft: 1 },
]);
ok(q.id === 'paid-full', '额度耗尽让位');
// 整合轮：免费席位先领活，假在线免费不领
const r = runDispatchRound({
  tasks: [{ id: 't1', title: 'a', status: 'queued', enqueuedAt: now },
          { id: 't2', title: 'b', status: 'queued', enqueuedAt: now + 1 }],
  seats, locks: {}, now });
ok(r.suggestions[0].seat === 'free-good', '整合轮免费高分先领');
ok(r.suggestions.every(s => s.seat !== 'free-off'), '离线免费不领活');
console.log(`SCOREBOARD SCENARIO PASS ${n} assertions`);
