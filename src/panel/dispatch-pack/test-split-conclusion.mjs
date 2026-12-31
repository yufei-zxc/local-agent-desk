// 拆分提案接会议厅结论转任务形状实测（2027-01-01，用 desk-fresh 克隆真模块）
import assert from 'node:assert';
import { proposeBacklogSplit, splitProposalToConclusion } from './overflow.mjs';
import { convertConclusion, validateTask }
  from '../../../../desk-fresh/src/panel/design-kit/plugins/spark-conclusion-task.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const tasks = Array.from({ length: 10 }, (_, i) => ({ id: 't' + i, title: '任务' + i,
  status: 'queued', tags: [i < 6 ? 'coding' : '文档'] }));
const proposal = proposeBacklogSplit(tasks);
const conclusion = splitProposalToConclusion(proposal, { ownerId: '调度与插件' });
const { tasks: converted, skipped } = convertConclusion(conclusion);
ok(converted.length === proposal.groups.length, '每组转一条任务');
ok(skipped.length === 0, '无跳过');
ok(converted.every(t => t.status === 'pending' && t.assigneeId === '调度与插件'), 'pending+归属正确');
ok(converted.every(t => validateTask(t).valid), 'validateTask全过');
ok(converted[0].title.includes('coding'), '组标签进标题');
// 不拆时结论为空 actionItems，转换零任务不崩
const none = splitProposalToConclusion(proposeBacklogSplit(tasks.slice(0, 3)));
ok(convertConclusion(none).tasks.length === 0, '不拆零任务');
const big = splitProposalToConclusion(proposeBacklogSplit(
  Array.from({length:40},(_,i)=>({id:'b'+i,status:'queued',tags:['coding']}))));
ok(big.decisions.some(d => d.includes('分批转换')), '超10组警示分批');
console.log(`SPLIT->CONCLUSION PASS ${n} assertions`);
