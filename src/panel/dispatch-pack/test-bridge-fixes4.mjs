// 桥接4处包侧问题修复实测（2027-01-01，源 dispatch-bridge HANDOFF pack-align）
import assert from 'node:assert';
import { adaptSeat, ledger, bridgeLabels } from './index.mjs';
import { balancedRound } from './load-balance.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
// 1 deferred-not-in-tasks: allTasks 并集不丢账
const r = balancedRound({ now, locks: {}, seats: [{ id: 'a', lastOkAt: now }],
  tasks: Array.from({ length: 5 }, (_, i) => ({ id: 'h' + i, title: '重', status: 'queued',
    etaMinutes: 60, enqueuedAt: now - i, tags: ['coding'] })) });
ok(r.allTasks.length === 5, 'allTasks并集=5不丢deferred');
ok(new Set(r.allTasks.map(t => t.id)).size === 5, 'allTasks无重复');
// 2 busyUntil horizon +5m 与桥接对齐
ok(adaptSeat({ id: 'b', status: 'busy', timestamp: now }, now).busyUntil === now + 300e3, 'busy+5m');
// 3 busyUntil ISO 解析
const isoSeat = adaptSeat({ id: 'b', lastOkAt: now, busyUntil: new Date(now + 120e3).toISOString() }, now);
ok(typeof isoSeat.busyUntil === 'number' && !ledger.seatHealth(isoSeat, now).dispatchable, 'ISO busyUntil解析且挡派');
// 4 tags 分层：描述性标签不进 required labels
ok(bridgeLabels({ tags: ['coding', '文档', '重构'] }).join() === 'coding', '只能力标签进桥接');
ok(bridgeLabels({ labels: ['文档'] }).length === 0, '纯描述标签零拦');
console.log(`BRIDGE FIXES4 PASS ${n} assertions`);
