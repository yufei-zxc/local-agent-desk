// 积压超6拆分/请示逻辑实测（2027-01-01）
import assert from 'node:assert';
import { proposeBacklogSplit, routeOverflow } from './overflow.mjs';
import { balancedRound } from './load-balance.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const mk = (id, tag) => ({ id, title: id, status: 'queued', tags: tag ? [tag] : [] });
// 恰6不拆、7拆
ok(proposeBacklogSplit(Array.from({length:6},(_,i)=>mk('t'+i))).needSplit === false, '6不拆');
const seven = proposeBacklogSplit(Array.from({length:7},(_,i)=>mk('t'+i)));
ok(seven.needSplit === true && seven.requiresApproval === true, '7拆且须请示');
ok(seven.groups.every(g => g.taskIds.length <= 3), '每组≤3');
ok(seven.groups.flatMap(g => g.taskIds).length === 7, '拆分不丢任务');
// 按标签分组
const mixed = proposeBacklogSplit([mk('c1','coding'),mk('c2','coding'),mk('c3','coding'),mk('c4','coding'),
  mk('d1','文档'),mk('d2','文档'),mk('x1')]);
ok(mixed.groups.filter(g => g.tag === 'coding').length === 2, 'coding4条拆2组');
ok(mixed.proposal.includes('不自动开'), '提案明示不自动开');
// 与 routeOverflow needSplit 口径一致
const tasks = Array.from({length:8},(_,i)=>mk('q'+i,'coding'));
ok(routeOverflow(tasks).needSplit === proposeBacklogSplit(tasks).needSplit, '口径一致');
// 整合轮积压含延后触发请示（接上轮修复）
const now = Date.now();
const r = balancedRound({ now, locks: {}, seats: [{ id: 'a', lastOkAt: now }],
  tasks: Array.from({length:10},(_,i)=>({ id:'h'+i, title:'重', status:'queued',
    etaMinutes:60, enqueuedAt:now-i, tags:['coding'] })) });
const all = [...r.tasks, ...r.deferred.map(d => ({ ...d.task, status: 'queued' }))];
ok(proposeBacklogSplit(all).needSplit === true, '整合轮积压触发拆分请示');
console.log(`BACKLOG SPLIT PASS ${n} assertions`);
