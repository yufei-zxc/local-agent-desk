// 调度日志汇总实测（2027-01-01）
import assert from 'node:assert';
import { summarizeDay, renderDailyLog, renderMorningBrief, reconcileApprovals } from './dispatch-log.mjs';
import { balancedRound } from './load-balance.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
// 真跑一轮拿 events 喂汇总
const r = balancedRound({ now, locks: {}, seats: [
    { id: 'a', lastOkAt: now, free: true }, { id: 'fake', lastOkAt: now - 3600e3 }],
  tasks: [{ id: 'stuck1', title: '卡', status: 'running', etaMinutes: 10,
            startedAt: now - 20 * 60e3, enqueuedAt: now - 30 * 60e3 },
          { id: 'q1', title: '活', status: 'queued', etaMinutes: 5, enqueuedAt: now }] });
const day = summarizeDay({ events: r.events, tasks: r.tasks, date: '2027-01-01',
  chats: [{ name: '总控', messages: 1600 }, { name: '工作台', messages: 120 }] });
ok(day.counts['recovered-blocked'] === 1, '卡住回收计数');
ok(day.stuck[0].id === 'stuck1', '当前卡住清单');
ok(day.rotationTriggers.some(t => t.kind === 'chat-too-long'), '对话过长触发轮换');
ok(!day.rotationTriggers.some(t => t.chat === '工作台'), '短对话不触发');
// 反复卡住/假在线频发触发
const ev = [...Array(3)].map(() => ({ type: 'recovered-blocked', task: 'x' }))
  .concat([...Array(5)].map(() => ({ type: 'seat-skipped', seat: 'ghost', reason: 'stale-30m' })));
const d2 = summarizeDay({ events: ev, tasks: [], chats: [] });
ok(d2.rotationTriggers.some(t => t.kind === 'task-repeatedly-stuck'), '反复卡住触发');
ok(d2.rotationTriggers.some(t => t.kind === 'seat-fake-online'), '假在线频发触发');
ok(d2.problems[0].count === 5, '问题按次数排序');
// 空日不崩、日报可读
const empty = summarizeDay({});
ok(empty.problems.length === 0 && empty.rotationTriggers.length === 0, '空日汇总');
const md = renderDailyLog(day);
ok(md.includes('# 调度日报 2027-01-01') && md.includes('stuck1'), '日报markdown');
// 今晚真实事件（2027-01-01 旧总控轮换）：1600+条、报执行10/待5、实测全空闲
const tonight = summarizeDay({ date: '2027-01-01', events: [], tasks: [],
  claims: { running: 10, queued: 5 },
  chats: [{ name: '旧总控(主对话)', messages: 1600 }] });
ok(tonight.rotationTriggers.some(t => t.kind === 'chat-too-long'), '真实事件:对话过长触发');
ok(tonight.rotationTriggers.some(t => t.kind === 'ledger-mismatch'), '真实事件:假账触发');
console.log('TONIGHT REAL-EVENT TRIGGERS:', tonight.rotationTriggers.map(t => t.kind).join(','));
const brief = renderMorningBrief(tonight, [{ title: '归档候选33标ARCHIVED', owner: '调度与插件' }, '推送main']);
ok(brief.includes('## 早上待点头') && brief.includes('1. 归档候选33标ARCHIVED（调度与插件）'), '日报接待点头清单');
const brief2 = renderMorningBrief(tonight, ['推送main'],
  { version: '1.2.10', ok: true, suites: 20, path: 'files/selfcheck-20270101.md' });
ok(brief2.includes('夜间自检') && brief2.includes('selfcheck-20270101.md'), '自检进早上待点头引用');
const rec = reconcileApprovals(
  [{ title: '删Drive重复5组', keywords: ['重复5组删完'] }, '推送main'],
  ['重复5组删完（回收站可恢复），索引205→200']);
ok(rec.done.length === 1 && rec.pending.length === 1 && rec.stale, '待点头对账标过期');
const rec2 = reconcileApprovals(['[x] 已做','[ ] 推送main'], ['推送main已完成']);
ok(rec2.done.length === 1 && rec2.pending.length === 1, '勾选状态优先于关键词');
const alertDay = summarizeDay({ date: '2027-01-01', alerts: ['早上简报生成失败，口径可能过期'] });
ok(renderDailyLog(alertDay).includes('⚠️ 早上简报生成失败'), '简报失败告警进日报');
ok(renderMorningBrief(alertDay, []).startsWith('> ⚠️'), '告警进早上简报顶部');
// 告警横幅负测
ok(!renderMorningBrief(summarizeDay({ date: '2027-01-01' }), []).includes('⚠️'), '无告警无横幅');
ok(!renderMorningBrief(summarizeDay({ date: '2027-01-01', alerts: [] }), []).startsWith('>'), '空告警无横幅');
const oldDay = summarizeDay({ date: '2027-01-01' }); delete oldDay.alerts;
ok(!renderMorningBrief(oldDay, []).includes('⚠️') && renderDailyLog(oldDay).includes('告警'), '旧形状无alerts不崩');
ok(summarizeDay({ alerts: ['x', 'x'] }).alerts.length === 1, '重复告警去重');
const briefFail = renderMorningBrief(summarizeDay({ date: '2027-01-01' }), [],
  { version: '1.3.1', ok: false, suites: 24, path: 'x.md' });
ok(!briefFail.includes('已通') && briefFail.includes('❌'), '简报自检行失败负测');
const briefOk = renderMorningBrief(summarizeDay({ date: '2027-01-01' }), [],
  { version: '1.3.1', ok: true, suites: 24, path: 'x.md' });
ok(briefOk.includes('口径防漂移链已通'), '简报自检行全绿标已通');
ok(!briefOk.startsWith('> ⚠️') && !briefOk.includes('❌'), '简报文件负测无横幅无失败标');
ok(!briefOk.includes('断言'), '无logAssertions简报不编断言数');
const briefLog = renderMorningBrief(summarizeDay({ date: '2027-01-01' }), [],
  { version: '1.3.1', ok: true, suites: 24, path: 'x.md', logAssertions: '24' });
ok(briefLog.includes('调度日志24断言'), '有logAssertions简报带断言数');
ok(!briefLog.includes('自检告警'), '无alertAssertions简报不编10断言');
const briefAlert = renderMorningBrief(summarizeDay({ date: '2027-01-01' }), [],
  { version: '1.3.1', ok: true, suites: 24, path: 'x.md', logAssertions: '28', alertAssertions: '10' });
ok(briefAlert.includes('自检告警10断言'), '有alertAssertions简报带10断言');
ok(briefAlert.includes('调度日志28断言、自检告警10断言'), '简报双断言数同行');
ok(briefAlert.includes('24套件'), '简报套件数同行');
ok(briefAlert.includes('1.3.1'), '简报版本同行');
ok(briefAlert.includes('自检'), '简报自检段同行');
ok(briefAlert.includes('夜间自检'), '简报夜间自检段');
ok(briefAlert.includes('早上待点头'), '简报待点头段');
console.log(`DISPATCH LOG PASS ${n} assertions`);
