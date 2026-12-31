// 账本同步实测：node test-ledger-sync.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { groupByColumn, statusToColumn, taskShareToLedger, ledgerToTaskShare,
  parseLedgerTable, renderLedgerTable, diffSync } from './ledger-sync.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = 1_800_000_000_000;
// 四栏分组 + overdue 进卡住 + dropped 不进栏
const g = groupByColumn([
  { id: '1', status: 'running' }, { id: '2', status: 'claimed' },
  { id: '3', status: 'queued' }, { id: '4', status: 'blocked' },
  { id: '5', status: 'running', overdue: true }, { id: '6', state: 'overdue' },
  { id: '7', status: 'done' }, { id: '8', status: 'dropped' }]);
ok(g.counts['在做'] === 2 && g.counts['待做'] === 1 && g.counts['卡住'] === 3 && g.counts['已完成'] === 1, '四栏计数');
ok(g.dropped.length === 1 && statusToColumn({ status: 'dropped' }) === null, 'dropped不进栏');
// task-share <-> 账本往返
const ts = { id: 9, agentId: 'doubao', title: '改代码', state: 'overdue', elapsedMs: 20 * 60e3, etaMinutes: 10, overdue: true };
const led = taskShareToLedger(ts, now);
ok(led.id === '9' && led.owner === 'doubao' && led.status === 'blocked' && led.blockedReason === 'over-150%', 'overdue->blocked');
ok(led.startedAt === now - 20 * 60e3, 'elapsedMs->startedAt');
const back = ledgerToTaskShare({ id: '9', owner: 'doubao', title: '改代码', status: 'running', startedAt: now - 20 * 60e3, etaMinutes: 10 }, now);
ok(back.state === 'overdue' && back.overdue && back.overdueByMs === 5 * 60e3, '账本running超150%->overdue');
ok(ledgerToTaskShare({ status: 'done' }, now).state === 'done', 'done往返');
// markdown 表往返不丢（含管道符转义）
const rows = [{ chat: '调度与插件', tier: '重', task: '接线包|整合', fallback: '跳过' },
              { chat: '桥接看门狗', tier: '轻', task: '联调', fallback: 'task-share卡住继续跳过' }];
assert.deepEqual(parseLedgerTable(renderLedgerTable(rows)), rows); n++;
// 真账本文件解析
const real = parseLedgerTable(readFileSync(new URL('../../../../dispatch-ledger-20270101.md', import.meta.url), 'utf8'));
ok(real.length >= 6 && real[0].chat === '工作台推进' && real[0].tier === '重', '真账本表解析');
ok(parseLedgerTable(renderLedgerTable(real)).length === real.length, '真账本往返行数一致');
// diff
const d = diffSync(
  [{ id: 'a', title: 'A', status: 'running' }, { id: 'b', title: 'B', status: 'queued' }, { id: 'c', title: 'C', status: 'done' }],
  [{ id: 'a', title: 'A', state: 'overdue' }, { id: 'c', title: 'C', state: 'done' }, { id: 'd', title: 'D', state: 'running' }]);
ok(d.added.map(t => t.id).join() === 'd' && d.removed.map(t => t.id).join() === 'b', 'diff增删');
ok(d.statusChanged.length === 1 && d.statusChanged[0].from === '在做' && d.statusChanged[0].to === '卡住', 'diff状态变');
ok(d.unchanged === 1 && !d.inSync, 'diff未变计数');
ok(diffSync([{ id: 'x', status: 'done' }], [{ id: 'x', state: 'done' }]).inSync, '一致时inSync');
ok(groupByColumn([{ id: 'd1', status: 'done', overdue: true }]).counts['已完成'] === 1, 'done+overdue残留进已完成');
console.log(`PASS ${n} assertions`);
