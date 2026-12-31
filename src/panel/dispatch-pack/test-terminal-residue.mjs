// 终态残留全扫（2027-01-01）：done/dropped 带 overdue/lock/busyUntil 残留不得误判
import assert from 'node:assert';
import { groupByColumn, taskShareToLedger, ledgerToTaskShare } from './ledger-sync.mjs';
import { runDispatchRound, adaptSeat, ledger, stuck } from './index.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
// overdue 残留
ok(groupByColumn([{ id: 'a', status: 'done', overdue: true }]).counts['已完成'] === 1, 'done+overdue进已完成');
ok(taskShareToLedger({ id: 'a', state: 'done', overdue: true }, now).status === 'done', 'taskShare done+overdue不转blocked');
ok(ledgerToTaskShare({ id: 'a', status: 'done', startedAt: now - 9999e3, etaMinutes: 1 }, now).overdue === false, 'done不算overdue');
ok(groupByColumn([{ id: 'b', status: 'dropped', overdue: true }]).dropped.length === 1, 'dropped+overdue不进栏');
// lock 残留：done 任务持锁应释放，queued 同文件可派
const r = runDispatchRound({ now, locks: { 'x.mjs': 'done1' },
  seats: [{ id: 's1', lastOkAt: now }],
  tasks: [{ id: 'done1', title: '完', status: 'done', enqueuedAt: now - 9999, files: ['x.mjs'] },
          { id: 'q1', title: '活', status: 'queued', enqueuedAt: now, files: ['x.mjs'] }] });
ok(r.suggestions[0]?.task === 'q1', 'done残留锁释放可派');
ok(r.events.some(e => e.type === 'lock-released'), '残留锁释放事件');
// busyUntil 残留：过去的 busyUntil 不挡派单，未来的挡
ok(ledger.seatHealth(adaptSeat({ id: 's', lastOkAt: now, busyUntil: now - 1000 }, now), now).dispatchable, '过期busyUntil不挡');
ok(!ledger.seatHealth(adaptSeat({ id: 's', lastOkAt: now, busyUntil: now + 60000 }, now), now).dispatchable, '未过期busyUntil挡');
// stale 残留：done 超时不算 stale，rescue 不回收终态
ok(!ledger.staleTasks([{ id: 'a', status: 'done', startedAt: 0, etaMinutes: 1 }], now).includes('a'), 'done不stale');
ok(stuck.evaluate({ status: 'done', startedAt: 0, etaMinutes: 1 }, now).action === 'wait', 'rescue不回收done');
ok(ledgerToTaskShare({ id: 'b', status: 'dropped' }, now).state === 'dropped', 'dropped不伪装queued');
console.log(`TERMINAL RESIDUE PASS ${n} assertions`);
