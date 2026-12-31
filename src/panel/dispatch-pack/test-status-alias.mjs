// 状态别名全扫（2027-01-01）：各来源状态词 -> 账本状态映射完整性
import assert from 'node:assert';
import { adaptTask, ledger } from './index.mjs';
import { statusToColumn } from './ledger-sync.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
// 来源：账本/task-share/桥接/结论转任务/live-tracker/rescue原型
const TABLE = {
  queued: 'queued', claimed: 'claimed', running: 'running', blocked: 'blocked',
  done: 'done', dropped: 'dropped',               // 账本
  overdue: 'blocked', failed: 'blocked',          // task-share（overdue经state）
  pending: 'queued', in_progress: 'running', completed: 'done',
  cancelled: 'dropped', timeout: 'blocked',       // 桥接/结论
  paused: 'blocked',                              // live-tracker
  todo: 'queued', doing: 'running', waiting: 'queued',
  stuck: 'blocked', finished: 'done',             // rescue/旧原型
};
for (const [word, want] of Object.entries(TABLE)) {
  const got = adaptTask({ id: 'x', status: word }).status;
  ok(got === want, `${word}->${want}（实得${got}）`);
  ok(ledger.TASK_STATUSES.includes(got), `${word}落账本合法状态`);
  ok(statusToColumn({ status: got }) !== null || got === 'dropped', `${word}有栏位`);
}
// 未知状态不崩、原样保留待人工（不误派：循环只派queued）
ok(adaptTask({ id: 'x', status: 'mystery' }).status === 'mystery', '未知状态保留不误派');
ok(adaptTask({id:'x',priority:'mid'}).priority === 'normal', 'priority mid->normal');
console.log(`STATUS ALIAS PASS ${n} assertions（${Object.keys(TABLE).length}词全扫）`);
