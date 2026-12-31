// 接线包1.3.0与桥接对齐复核（2027-01-01）：锁归一/deferred/事件
import assert from 'node:assert';
import { runDispatchRound, cycle } from './index.mjs';
import { balancedRound } from './load-balance.mjs';
import { fileLockState, ledgerTaskToBridge }
  from '../../../../neon-test/dispatch-bridge/src/p0-adapter.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
// 派单上锁后锁表为归一小写路径，桥接按归一路径查得到冲突
const r = runDispatchRound({ now, seats: [{ id: 'a', lastOkAt: now }], locks: {},
  tasks: [{ id: 'w1', title: '写', status: 'queued', enqueuedAt: now, files: ['SRC/App.mjs'] }] });
ok(r.locks['src/app.mjs'] === 'w1', '锁表归一小写');
ok(fileLockState({ id: 'x', files: [cycle.normPath('SRC/App.mjs')] }, r.locks).locked,
  '桥接用normPath查锁命中');
// deferred 任务桥接形状仍 pending（1.3.0回归）
const b = balancedRound({ now, locks: {}, seats: [{ id: 'a', lastOkAt: now }],
  tasks: Array.from({ length: 4 }, (_, i) => ({ id: 'h' + i, title: '重', status: 'queued',
    etaMinutes: 60, enqueuedAt: now - i, files: ['same.mjs'], tags: ['coding'] })) });
ok(b.suggestions.length === 1, '同文件只派一');
ok(b.deferred.every(d => ledgerTaskToBridge(d.task).status === 'pending'), 'deferred桥接pending');
ok(b.deferred.length === 3, '未派全进deferred不丢');
console.log(`BRIDGE ALIGN3 PASS ${n} assertions`);
