// 全量一键跑：node test-all.mjs（原五套测试 + 整合层测试，任一失败退出码非0）
import { execFileSync } from 'node:child_process';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const orig = [
  ['../p0-dispatch-data/test.mjs', 'p0账本19'],
  ['../p0-dispatch-data/test-loop.mjs', '调度循环'],
  ['../p0-dispatch-data/test-overflow.mjs', '溢出5'],
  ['../../hidden_files/stuck-rescue-20270101/test.mjs', '自救6'],
  ['../../hidden_files/stuck-rescue-20270101/test2.mjs', '记分牌2'],
  ['./test-ledger-sync.mjs', '账本同步14'],
  ['./test-load-balance.mjs', '轻重搭配20'],
  ['./test-upgrade-scenario.mjs', '升级合跑14'],
  ['./test-fuzz-boundary.mjs', 'fuzz边界13'],
  ['./test-scoreboard-scenario.mjs', '记分牌场景7'],
  ['./test-dispatch-log.mjs', '调度日志34'],
  ['./test-stress.mjs', '大队列压测7'],
  ['./test-deferred-starvation.mjs', '延后饥饿6'],
  ['./test-bridge-align2.mjs', '桥接对齐11'],
  ['./test-backlog-split.mjs', '积压拆分8'],
  ['./test-split-conclusion.mjs', '拆分转结论7'],
  ['./test-longrun.mjs', '长跑100轮'],
  ['./test-terminal-residue.mjs', '终态残留11'],
  ['./test-status-alias.mjs', '状态别名59'],
  ['./test-file-conflict.mjs', '文件冲突4'],
  ['./test-bridge-align3.mjs', '桥接对齐3版5'],
  ['./test-bridge-fixes4.mjs', '桥接四修6'],
  ['./test-selfcheck-alert.mjs', '自检告警10'],
];
let pass = 0;
for (const [f, name] of orig) {
  const out = execFileSync(process.execPath, [path.join(here, f)], { encoding: 'utf8' }).trim().split('\n').pop();
  console.log(`ok ${name}: ${out}`); pass++;
}
// 整合层
const { runDispatchRound, adaptTask, adaptSeat, ledger, quotaBoard } = await import('./index.mjs');
const T = 1_800_000_000_000; let n = 0; const ok = (c, m) => { assert(c, m); n++; };
ok(adaptTask({ status: 'todo', eta: 10, seatId: 'a' }).status === 'queued', 'todo归一');
ok(adaptTask({ status: 'doing', eta: 10 }).etaMinutes === 10, 'eta归一');
ok(adaptSeat({ done: 8, failed: 2, free: true }).score.successRate === 0.8, '席位记分预计算');
ok(typeof ledger.pickSeat === 'function' && typeof quotaBoard.pickSeat === 'function', 'pickSeat冲突隔离');
// 端到端一轮：卡住回收+锁释放+空闲领活+溢出分流+自救建议
let stuck = ledger.transition(ledger.transition(
  ledger.makeTask({ id: 'stuck', title: 's', etaMinutes: 10, now: T }), 'claimed', T), 'running', T);
stuck = { ...stuck, files: ['a.mjs'], owner: 'old' };
const q = { ...ledger.makeTask({ id: 'q1', title: 'q', now: T }), files: ['a.mjs'], tags: ['coding'] };
const now = T + 16 * 60e3;
const r = runDispatchRound({ tasks: [stuck, q], locks: { 'a.mjs': 'stuck' }, now,
  seats: [{ id: 'free1', lastOkAt: now, free: true, done: 9, failed: 1 },
          { id: 'fake', lastOkAt: T - 9 * 60e3, free: true }] });
ok(r.tasks.find(t => t.id === 'stuck').status === 'blocked', '150%回收');
ok(r.events.some(e => e.type === 'lock-released' && e.file === 'a.mjs'), '锁释放事件'); // 派单后同文件重新上锁
ok(r.suggestions[0]?.task === 'q1' && r.suggestions[0]?.seat === 'free1', '空闲领活跳假在线');
ok(r.overflow.neon.join() === 'q1' && r.overflow.needSplit === false, '溢出分流');
ok(r.rescues[0]?.task === 'stuck' && r.rescues[0]?.action === 'switch', '自救换席位');
// 桥接 p0-adapter 形状一致性（2027-01-01 核查修复项）
ok(adaptTask({ status: 'completed' }).status === 'done', 'completed->done');
ok(adaptTask({ status: 'failed' }).status === 'blocked' && adaptTask({ status: 'timeout' }).status === 'blocked', 'failed/timeout->blocked');
ok(adaptTask({ estimatedMinutes: 15 }).etaMinutes === 15, 'estimatedMinutes->etaMinutes');
ok(adaptTask({ priority: 'high' }).priority === 'recovered' && adaptTask({ priority: 'medium' }).priority === 'normal', 'priority high/medium归一');
ok(adaptTask({ tags: ['coding'], labels: ['coding', 'urgent-x'] }).tags.join() === 'coding,urgent-x', 'tags+labels合并去重');
ok(adaptTask({ lockedBy: 'seat9' }).owner === 'seat9', 'lockedBy->owner');
ok(adaptTask({ createdAt: new Date(T).toISOString() }).enqueuedAt === T, 'ISO时间->epoch');
ok(adaptTask({ id: 42 }).id === '42', 'id字符串化');
const hb = adaptSeat({ agentId: 's1', timestamp: new Date(T).toISOString(), status: 'busy' }, T);
ok(hb.id === 's1' && hb.lastOkAt === T && hb.idle === false, '桥接心跳形状归一');
console.log(`ok 整合层: PASS ${n} assertions`);
console.log(`ALL PASS (${pass} suites + integration ${n})`);
