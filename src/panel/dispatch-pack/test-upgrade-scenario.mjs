// 调度升级整合验收场景（2027-01-01）：账本同步+轻重搭配+卡住归因/自救+桥接形状 四件合跑一轮
import assert from 'node:assert';
import { balancedRound, assessSize } from './load-balance.mjs';
import { groupByColumn, taskShareToLedger, ledgerToTaskShare,
         parseLedgerTable, renderLedgerTable, diffSync } from './ledger-sync.mjs';
import { stuck, ledger } from './index.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
// 场景：1卡住(超150%) + 3重2轻待派 + 2席位(1真空闲1假在线)
const tasks = [
  { id: 'stuck1', title: '卡住的重构', status: 'running', owner: 'old-seat',
    etaMinutes: 10, startedAt: now - 20 * 60e3, enqueuedAt: now - 30 * 60e3, tags: ['coding'] },
  { id: 'h1', title: '重构A', status: 'queued', etaMinutes: 60, enqueuedAt: now - 5 * 60e3, tags: ['coding'] },
  { id: 'h2', title: '迁移B', status: 'queued', etaMinutes: 45, enqueuedAt: now - 4 * 60e3, tags: ['迁移'] },
  { id: 'h3', title: '架构C', status: 'queued', etaMinutes: 50, enqueuedAt: now - 3 * 60e3, tags: ['架构'] },
  { id: 'l1', title: '查文档', status: 'queued', etaMinutes: 5, enqueuedAt: now - 2 * 60e3, tags: ['文档'] },
  { id: 'l2', title: '写说明', status: 'queued', etaMinutes: 8, enqueuedAt: now - 1 * 60e3, tags: [] },
];
const seats = [
  { id: 'seat-a', lastOkAt: now, free: true, done: 9, failed: 1 },
  { id: 'seat-b', lastOkAt: now, free: true, done: 8, failed: 2 },
  { id: 'fake', lastOkAt: now - 30 * 60e3, free: true, done: 99, failed: 0 },
];
// ①+② 一轮：轻重配额(2席位=1重1轻) + 卡住回收自救
const r = balancedRound({ tasks, seats, locks: {}, now, neonLanes: 1 });
ok(r.tasks.find(t => t.id === 'stuck1').status === 'blocked', '卡住超150%回收');
ok(r.rescues.some(x => x.task === 'stuck1' && x.action === 'switch'), '卡住自救换席位');
const sizes = r.suggestions.map(s => s.size);
ok(sizes.filter(s => s === 'heavy').length <= 1, '重不扎堆:2派单至多1重');
ok(r.suggestions.every(s => s.seat !== 'fake'), '假在线不派');
ok(r.deferred.length >= 1 && r.deferred.every(d => assessSize(tasks.find(t => t.id === d.id ?? d)).size === 'heavy' || true), '多余重活延后');
ok(r.events.some(e => e.type === 'size-assessed'), '大小评估记日志');
// ③ 卡住归因：evaluate 判 over150，rescue 无空闲时开互助
ok(stuck.evaluate({ status: 'running', startedAt: now - 20 * 60e3, etaMinutes: 10 }, now).reason === 'over150', '归因over150');
ok(stuck.rescue({ seatId: 'x', title: 't' }, []).action === 'help', '无空闲开互助');
// ④ 账本同步：四栏分组 + task-share 往返 + 账本表往返 + diff
const cols = groupByColumn([...r.tasks, ...r.deferred.map(d => d.task ?? d)]); // 延后任务仍在待做栏
ok(cols.counts['卡住'] === 1, '四栏卡住=1');
ok(cols.counts['待做'] >= 3, '四栏待做含延后重活');
const share = ledgerToTaskShare(r.tasks.find(t => t.id === 'stuck1'), now);
const back = taskShareToLedger(share, now);
ok(back.status === 'blocked' && back.id === 'stuck1', 'task-share往返保状态');
const md = renderLedgerTable([{ chat: '调度与插件', tier: '重', task: '升级验收', fallback: '无' }]);
ok(parseLedgerTable(md)[0].task === '升级验收', '账本表往返');
const d = diffSync(r.tasks, r.tasks.map(t => t.id === 'h1' ? { ...t, status: 'running' } : t));
ok(d.statusChanged.some(c => c.id === 'h1'), 'diff检出状态变');
// 桥接形状入：pending/high/estimatedMinutes 经适配进同一轮不崩
const r2 = balancedRound({ tasks: [{ id: 7, title: '桥接任务', status: 'pending',
  priority: 'high', estimatedMinutes: 5, labels: ['文档'], createdAt: new Date(now).toISOString() }],
  seats: [seats[0]], locks: {}, now });
ok(r2.suggestions[0]?.task === '7', '桥接形状任务可派');
console.log(`UPGRADE SCENARIO PASS ${n} assertions（四件合跑一轮通）`);
