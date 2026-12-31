// 轻重搭配实测：node test-load-balance.mjs
import assert from 'node:assert';
import { assessSize, balanceBatch, balancedRound } from './load-balance.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const H = id => ({ id, etaMinutes: 60 }), L = id => ({ id, etaMinutes: 10 });

// assessSize：阈值边界/标签/显式标注
ok(assessSize({ etaMinutes: 30 }).size === 'heavy', 'eta=阈值算重');
ok(assessSize({ etaMinutes: 29 }).size === 'light', 'eta<阈值轻');
ok(assessSize({ etaMinutes: 5, tags: ['coding'] }).size === 'heavy', 'coding标签重');
ok(assessSize({ etaMinutes: 90, size: 'light' }).size === 'light', '显式标注优先');
ok(assessSize({ etaMinutes: 90 }, { heavyEtaMinutes: 120 }).size === 'light', '阈值可配置');
ok(assessSize({}).reason === 'no-eta-default-light', '无eta默认轻并记因');

// 全重队列只出一半
let r = balanceBatch([H('h1'), H('h2'), H('h3'), H('h4'), H('h5'), H('h6')]);
ok(r.batch.length === 3 && r.deferred.length === 3, '全重6只出3');
ok(r.deferred.every(d => d.reason === 'heavy-quota'), '延后原因heavy-quota');
ok(r.events.some(e => e.type === 'batch-balanced' && e.heavy === 3), '评估记日志');

// 轻重交错、重不相邻
r = balanceBatch([H('h1'), H('h2'), H('h3'), L('l1'), L('l2'), L('l3')]);
ok(r.batch.length === 6 && r.stats.heavy === 3 && r.stats.light === 3, '3重3轻全出');
ok(r.batch.every((t, i) => i === 0 || !(t.size === 'heavy' && r.batch[i - 1].size === 'heavy')), '重不相邻扎堆');
ok(r.batch[0].sizeReason && r.batch[0].size, '批次标注size/原因');

// 轻多重少不浪费槽位；单条重活不卡死
r = balanceBatch([H('h1'), L('l1'), L('l2'), L('l3'), L('l4'), L('l5')], { batchSize: 6 });
ok(r.batch.length === 6, '1重5轻全出');
r = balanceBatch([H('only')], { batchSize: 1 });
ok(r.batch.length === 1, '单槽重活可出');

// balancedRound 衔接：2席位、队列3重1轻 -> 只派1重1轻，余重延后，原建议形状不破
const now = Date.now();
const seats = [{ id: 's1', lastOkAt: now, free: true }, { id: 's2', lastOkAt: now, free: true }];
const tasks = [H('h1'), H('h2'), H('h3'), L('l1')].map(t => ({ ...t, title: t.id, status: 'queued', enqueuedAt: now }));
const round = balancedRound({ tasks, seats, locks: {}, now });
ok(round.suggestions.length === 2, '两席位两建议');
ok(round.suggestions.filter(s => s.size === 'heavy').length === 1, '建议至多一半重');
ok(round.suggestions.every(s => s.task && s.seat && 'rank' in s), '原建议字段保留');
ok(round.deferred.length === 2 && round.deferred.every(d => d.size === 'heavy'), '余重延后留队列');
ok(round.events.some(e => e.type === 'size-assessed') && round.events.some(e => e.type === 'match'), '评估+原事件并存');
// 无延后场景与原循环一致：1轻1席照常派
const round2 = balancedRound({ tasks: [{ ...L('l9'), title: 'l9', status: 'queued', enqueuedAt: now }], seats: [seats[0]], now });
ok(round2.suggestions[0]?.task === 'l9' && round2.deferred.length === 0, '轻活照常派不延后');
console.log(`PASS ${n} assertions (load-balance)`);
