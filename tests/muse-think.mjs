#!/usr/bin/env node
/**
 * 调度台自动思考测试（调度台加思考）：
 *  久未回复 / 解决慢自动思考原因与解决方式（引用经验库），不确定找帮手（派空闲普通席位协助 / 无空闲席位立会议求助），
 *  思考结论落调度日志（mode=auto-think）与判断卡片（kind=think），含幂等、150% 边界、report 排除、持久化与真实 HTTP 开房。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DynamicScheduler, NO_REPLY_THINK_MS, SLOW_THINK_RATIO } from '../src/panel/dynamicScheduler.mjs';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { createPanelServer } from '../src/panel/server.mjs';

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TMP = mkdtempSync(join(tmpdir(), 'agent-collab-think-'));
const T0 = Date.UTC(2027, 0, 10, 4, 0, 0);

console.log('[1] 久未回复（5 分钟无进展且席位离线）→ 不确定，自动派在线空闲普通席位做帮手');
{
  let now = T0;
  const dir = join(TMP, 'case1');
  const s = new DynamicScheduler({
    path: join(dir, 'state.json'),
    dispatchLogDir: join(dir, 'dl'),
    issueLogDir: join(dir, 'issues'),
    sharedMemoryDir: join(dir, 'shared'),
    experienceLibraryPath: join(dir, 'gx.json'),
    now: () => now,
  });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'w-slow', status: 'idle' }, now);
  const t1 = s.dispatch({ title: '慢任务：实现大数据排序模块', etaMinutes: 10, files: ['src/slow-sort.mjs'] }, now).task;
  s.claim(t1.id, 'w-slow', now);

  // 帮手席位上线并保持在线空闲（只到第 5 分钟才心跳上线，避免一开始就被 w-slow 之外的逻辑影响）
  now += 5 * 60000 + 10 * 1000; // 5 分 10 秒后：超 5 分钟未回复，且原席位超 120s 心跳 TTL 离线
  s.heartbeat({ seatId: 'w-helper', status: 'idle' }, now);

  const r = s.tick(now);
  const taskAfter = s.state.tasks.find((t) => t.id === t1.id);
  const th = s.listThoughts({ taskId: t1.id })[0];
  ok('tick 思考结果进入返回值，任务仍在 doing（5 分钟未达 150%=15 分钟，不误判卡住）',
    r.thoughts.length === 1 && taskAfter.status === 'claimed' && s.consoleView(now).columns.doing.some((x) => x.id === t1.id));

  ok('思考结论包含多条原因（久未回复+席位离线+锁占用）与多条解决方式（引用经验库技巧）',
    th && th.kind === 'no-reply' && th.certain === false && th.confidence === 'low'
      && th.causes.length >= 3 && th.causes.some((c) => c.includes('心跳失联')) && th.causes.some((c) => c.includes('仍占用'))
      && th.solutions.length >= 2 && th.experienceIds.length >= 1,
    JSON.stringify(th?.causes));

  ok('不确定找帮手：自动创建协助任务并真实派给在线空闲席位 w-helper，不抢原文件锁',
    th.disposition === 'helper-seat' && th.helperSeatId === 'w-helper' && Boolean(th.helperTaskId)
      && (() => {
        const ht = s.state.tasks.find((x) => x.id === th.helperTaskId);
        return ht && ht.status === 'claimed' && ht.seatId === 'w-helper' && ht.parentTaskId === t1.id
          && ht.files.length === 0 && ht.isHelper === true
          && s.state.locks[`file:src/slow-sort.mjs`]?.taskId === t1.id;
      })());

  const dl = s.readDispatchLog(undefined, { mode: 'auto-think', now });
  const card = s.state.decisions.find((d) => d.taskId === t1.id && d.kind === 'think' && d.status === 'open');
  ok('思考结论落调度日志（mode=auto-think 可查，带结构化 thought 与原因/方案 detail）',
    dl.count === 1 && dl.entries[0].taskId === t1.id && dl.entries[0].thought?.disposition === 'helper-seat'
      && dl.entries[0].detail.includes('原因：') && dl.entries[0].detail.includes('解决方式：')
      && dl.byMode['auto-think'] === 1);
  ok('生成 kind=think 判断卡片（detail 含原因与解决方式与处置，suggestedAction=meeting）',
    Boolean(card) && card.detail.includes('原因：') && card.detail.includes('解决方式：') && card.suggestedAction === 'meeting');

  now += 60000;
  const r2 = s.tick(now);
  ok('同类型幂等：1 分钟后再 tick 不重复思考、不重复派帮手、不重复建卡、不重复写思考日志',
    r2.thoughts.length === 0 && s.listThoughts({ taskId: t1.id }).length === 1
      && s.readDispatchLog(undefined, { mode: 'auto-think', now }).count === 1
      && s.state.decisions.filter((d) => d.taskId === t1.id && d.kind === 'think' && d.status === 'open').length === 1);

  // 持久化重载不重复思考
  const reloaded = new DynamicScheduler({ path: s.path, dispatchLogDir: join(dir, 'dl'), now: () => now });
  ok('重启重载保留 thoughtKinds / thoughts / 帮手关联，重载后再 tick 仍不重复思考',
    reloaded.listThoughts({ taskId: t1.id }).length === 1
      && (reloaded.state.tasks.find((t) => t.id === t1.id)?.thoughtKinds || []).includes('no-reply')
      && reloaded.tick(now).thoughts.length === 0);

  // 推进到第 10.5 分钟（超预计 100% 但 <15 分钟 150%）触发 slow-progress 新类型思考：已有活跃帮手不重复加派
  now = T0 + 10.5 * 60000;
  const r3 = s.tick(now);
  const slowTh = s.listThoughts({ taskId: t1.id }).find((x) => x.kind === 'slow-progress');
  ok('已有活跃帮手时新类型（slow-progress）思考只更新方案建议（existingHelperActive），不叠派第二个帮手',
    r3.thoughts.some((x) => x.kind === 'slow-progress' && x.disposition === 'advise' && x.existingHelperActive === true)
      && Boolean(slowTh)
      && s.state.tasks.filter((t) => t.isHelper && t.parentTaskId === t1.id).length === 1,
    JSON.stringify(r3.thoughts.map((x) => ({ kind: x.kind, disp: x.disposition, ex: x.existingHelperActive }))));

  // 原慢任务报 done 进入终态 → 关联思考卡自动 resolved，不再挂 open 列表
  const doneRep = s.report({ taskId: t1.id, seatId: 'w-slow', status: 'done', conclusion: '已按思考与帮手结论完成' }, now);
  ok('任务报终态 done 后，其思考判断卡片自动 resolved 闭环（从调度台 open 卡片消失）',
    doneRep.ok && s.getDecision(th.decisionId).status === 'resolved'
      && !s.consoleView(now).decisions.some((d) => d.id === th.decisionId));
}

console.log('\n[2] 解决慢（100%~150%）且近期在线有进展 → 较确定：给方案建议不派帮手');
{
  let now = T0;
  const s = new DynamicScheduler({
    path: join(TMP, 'case2-state.json'),
    dispatchLogDir: join(TMP, 'case2-dl'),
    experienceLibraryPath: join(TMP, 'case2-gx.json'),
    now: () => now,
  });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'w-ok', status: 'idle' }, now);
  s.heartbeat({ seatId: 'idle-other', status: 'idle' }, now); // 空闲帮手席位在线，但较确定时也不应派它
  const t2 = s.dispatch({ title: '解决慢任务：3D 参考图部位打分调优', etaMinutes: 10, files: ['src/score3d.mjs'] }, now).task;
  s.claim(t2.id, 'w-ok', now);
  now += 9.5 * 60000;
  s.report({ taskId: t2.id, seatId: 'w-ok', status: 'running', progress: '正在跑最后 2 个打分模块，预计 1 分钟收尾' }, now);
  now += 1.5 * 60000; // 第 11 分钟：超预计 10 分钟（110%），距上次汇报仅 1.5 分钟且在线

  const r = s.tick(now);
  const th = s.listThoughts({ taskId: t2.id })[0];
  ok('第 11 分钟触发 slow-progress 思考（kind=slow-progress，位于 100%~150% 窗口）',
    r.thoughts.length === 1 && th.kind === 'slow-progress' && t2.id && s.state.tasks.find((x) => x.id === t2.id).status === 'running');
  ok('较确定（certain=true/confidence=high）：给出原因与经验库方案建议，disposition=advise 不派帮手不建会议请求',
    th.certain === true && th.confidence === 'high' && th.disposition === 'advise' && th.helperTaskId === null
      && th.meetingRequestId === null && th.solutions.some((x) => x.includes('经验库技巧'))
      && s.state.tasks.find((x) => x.parentTaskId === t2.id) === undefined
      && s.listThoughts({ taskId: t2.id }).length === 1);
  ok('常量默认值符合规格：SLOW_THINK_RATIO=1.0，NO_REPLY_THINK_MS=5 分钟',
    SLOW_THINK_RATIO === 1.0 && NO_REPLY_THINK_MS === 5 * 60000);
}

console.log('\n[3] 不确定且无在线空闲席位可派 → 立会议求助请求；openMeeting 可真实开会议厅房间');
{
  let now = T0;
  const s = new DynamicScheduler({
    path: join(TMP, 'case3-state.json'),
    dispatchLogDir: join(TMP, 'case3-dl'),
    experienceLibraryPath: join(TMP, 'case3-gx.json'),
    now: () => now,
  });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'only-w', status: 'idle' }, now);
  const t3 = s.dispatch({ title: '慢任务无空闲帮手：排查看板卡顿根因', etaMinutes: 10, files: ['src/board.mjs'] }, now).task;
  s.claim(t3.id, 'only-w', now);
  now += 5 * 60000 + 5000;
  const r = s.tick(now);
  const th = s.listThoughts({ taskId: t3.id })[0];
  ok('无在线空闲席位可派 → disposition=meeting、生成 meetingRequestId，pendingThoughtMeetings 含该项且带 decisionId',
    r.thoughts.length === 1 && th.disposition === 'meeting' && th.helperTaskId === null
      && Boolean(th.meetingRequestId) && Boolean(th.decisionId)
      && s.pendingThoughtMeetings().some((m) => m.id === th.meetingRequestId && m.decisionId === th.decisionId && m.status === 'pending'));

  // 持久化会议请求重载仍在
  const re = new DynamicScheduler({ path: s.path, dispatchLogDir: join(TMP, 'case3-dl'), now: () => now });
  ok('待开会议求助请求落盘可重载，且原思考卡片保持 open 等开会处理',
    re.pendingThoughtMeetings().length === 1 && Boolean(re.getDecision(th.decisionId)));

  // report 正在汇报的任务不被误判久未回复
  const t4 = s.dispatch({ title: '第 5 分钟刚要交进展的任务', etaMinutes: 10, files: ['src/rep.mjs'] }, now).task;
  s.heartbeat({ seatId: 'rep-w', status: 'idle' }, now);
  s.claim(t4.id, 'rep-w', now);
  now += 5 * 60000 + 2000;
  const rep = s.report({ taskId: t4.id, seatId: 'rep-w', status: 'running', progress: '已跑到 70%' }, now);
  ok('任务在超时未回复边界主动 report running：排除本轮久未回复思考，不误派帮手、lastReportAt 刷新',
    rep.ok && s.listThoughts({ taskId: t4.id }).length === 0
      && !s.state.tasks.some((t) => t.parentTaskId === t4.id)
      && s.state.tasks.find((t) => t.id === t4.id).lastReportAt === new Date(now).toISOString());


  // 150% 边界：超 150% 的任务直接走 stuck 回收而非慢思考窗口
  const s4 = new DynamicScheduler({
    path: join(TMP, 'case150-state.json'),
    dispatchLogDir: join(TMP, 'case150-dl'),
    experienceLibraryPath: join(TMP, 'case150-gx.json'),
    now: () => now,
  });
  s4.setOverflowConfig({ autoClaimAllIdle: false });
  s4.heartbeat({ seatId: 's150', status: 'idle' }, now);
  const t150 = s4.dispatch({ title: '直接超 150% 任务', etaMinutes: 10, files: [] }, now).task;
  s4.claim(t150.id, 's150', now);
  now += 16 * 60000;
  const r150 = s4.tick(now);
  ok('超 150% 任务沿用既有 stuck 回收（不落入慢思考窗口重复派帮手）',
    r150.stuck.includes(t150.id) && s4.listThoughts({ taskId: t150.id }).length === 0);

  // 长预计任务沉默阈值 = max(5 分钟, 预计时长×50%)：60 分钟任务 5 分钟未回复不触发，30 分钟未回复触发
  let n5 = T0;
  const s5 = new DynamicScheduler({
    path: join(TMP, 'case-eta60.json'),
    dispatchLogDir: join(TMP, 'case-eta60-dl'),
    experienceLibraryPath: join(TMP, 'case-eta60-gx.json'),
    now: () => n5,
  });
  s5.setOverflowConfig({ autoClaimAllIdle: false });
  s5.heartbeat({ seatId: 'w60', status: 'idle' }, n5);
  const t60 = s5.dispatch({ title: '预计 60 分钟的大任务', etaMinutes: 60, files: [] }, n5).task;
  s5.claim(t60.id, 'w60', n5);
  n5 = T0 + 5 * 60000;
  s5.tick(n5);
  const notYet = s5.listThoughts({ taskId: t60.id }).length === 0;
  n5 = T0 + 30.2 * 60000;
  s5.tick(n5);
  ok('久未回复阈值取 max(5min, eta×50%)：60 分钟任务第 5 分钟不打扰，第 30.2 分钟触发思考',
    notYet && s5.listThoughts({ taskId: t60.id }).length === 1 && s5.listThoughts({ taskId: t60.id })[0].kind === 'no-reply');
}

console.log('\n[4] 真实 HTTP：/api/muse-console/think 与 thoughts、调度日志筛选、真实开会议厅房间');
{
  const ROOT = join(TMP, 'http-sessions');
  const controller = new CollabController({
    drivers: [new MockDriver({ id: 'mock-think', latencyMs: 50, capabilities: { 'file-write': 0.9 } })],
    sessionsRoot: ROOT,
  });
  const panel = createPanelServer({
    controller,
    sessionsRoot: ROOT,
    dynamicSchedulerPath: join(ROOT, '.dynamic-scheduler.json'),
    globalExperiencePath: join(ROOT, 'global-experience.json'),
    dynamicIssueLogDir: join(ROOT, 'muse-issues'),
    dynamicDispatchLogDir: join(ROOT, 'muse-dispatch-log'),
    schedulerTickIntervalMs: 0, // 测试手动触发，避免后台定时器干扰
  });
  const { url } = await panel.listen(0);
  const call = async (method, path, body) => {
    const r = await fetch(url + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  const token = JSON.parse(readFileSync(join(ROOT, 'bridge.token'), 'utf8')).token;
  const bcall = async (method, path, body) => {
    const r = await fetch(url + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return { status: r.status, data: await r.json().catch(() => null) };
  };

  const badField = await call('POST', '/api/muse-console/think', { bad: 1 });
  const badLimit = await call('GET', '/api/muse-console/thoughts?limit=0');
  const missTask = await call('POST', '/api/muse-console/think', { taskId: 't-not-exist' });
  ok('HTTP 参数校验：白名单外字段 400、limit=0 400、taskId 不存在 404',
    badField.status === 400 && badLimit.status === 400 && missTask.status === 404);

  // 关掉自动拉满，手动造一单久未回复慢任务，再 force 触发思考
  await call('POST', '/api/muse-console/overflow-config', { autoClaimAllIdle: false });
  await bcall('POST', '/api/bridge/heartbeat', { seatId: 'http-slow', status: 'idle' });
  const d = await call('POST', '/api/muse-console/action', { action: 'dispatch', title: '[HTTP思考实测] 接口慢响应排查', brief: 'HTTP 实测慢任务思考原因与方案', etaMinutes: 10, files: ['src/http-slow.mjs'] });
  const tid = d.data.task.id;
  await bcall('POST', '/api/bridge/claim', { taskId: tid, seatId: 'http-slow' });

  const thRes = await call('POST', '/api/muse-console/think', { taskId: tid, force: true });
  ok('POST /api/muse-console/think force=true → 200 返回思考原因/解决方式/判断卡片 decisions',
    thRes.status === 200 && thRes.data.thoughtCount === 1
      && thRes.data.thoughts[0].taskId === tid && thRes.data.thoughts[0].solutions.length >= 2
      && thRes.data.decisions[0]?.kind === 'think' && thRes.data.decisions[0]?.taskId === tid,
    JSON.stringify(thRes.data).slice(0, 200));

  const logRes = await call('GET', '/api/muse-console/dispatch-log?mode=auto-think');
  ok('GET /api/muse-console/dispatch-log?mode=auto-think → 200 且能查到刚才思考条目（byMode 统计正确）',
    logRes.status === 200 && logRes.data.count === 1 && logRes.data.entries[0].taskId === tid
      && logRes.data.byMode['auto-think'] === 1 && Boolean(logRes.data.entries[0].thought));

  // 无在线空闲席位派帮手场景：当前只有 http-slow 在忙（已超 TTL 离线，且无其他 idle 席位）→ 第一次 think 可能已走了 meeting
  const thoughtsNow = await call('GET', `/api/muse-console/thoughts?taskId=${encodeURIComponent(tid)}`);
  ok('GET /api/muse-console/thoughts 按 taskId 查到思考记录并返回 thoughtRules',
    thoughtsNow.status === 200 && thoughtsNow.data.thoughts.some((x) => x.id === thRes.data.thoughts[0].id)
      && thoughtsNow.data.rules.noReplyThinkMs === 300000);

  const meetingReq = thRes.data.thoughts[0].disposition === 'meeting'
    ? thRes.data.thoughts[0].meetingRequestId
    : (await call('POST', '/api/muse-console/think', {})).data.pendingThoughtMeetings?.[0]?.id;
  const openRes = await call('POST', '/api/muse-console/think', {
    openMeeting: true,
    format: 'direct',
    passes: 1,
    members: [{ name: '甲', driverId: 'manual' }, { name: '乙', driverId: 'manual' }],
  });
  ok('POST think openMeeting=true + manual 成员 → 真实开出会议厅房间（roomId 非空、pending 清空）',
    openRes.status === 200 && openRes.data.openedMeetings.length >= 1
      && openRes.data.openedMeetings.every((m) => Boolean(m.roomId))
      && openRes.data.pendingThoughtMeetings.length === 0,
    JSON.stringify(openRes.data).slice(0, 300));

  const openCards = await call('GET', '/api/muse-console');
  ok('会议开出后对应思考判断卡片已 resolved（不再出现在调度台 open 卡片中）',
    openRes.data.openedMeetings.every((m) => !openCards.data.decisions.some((d) => d.taskId === m.taskId && d.kind === 'think')));

  // 主动结束测试房间并轮询等 game.ended 真正落盘（runner finally 清掉超时 timer 后测试进程才能自然退出）
  for (const om of openRes.data.openedMeetings) {
    await call('POST', '/api/room/end', { roomId: om.roomId, reason: '思考会议求助验证完毕，测试收尾' });
    for (let guard = 0; guard < 50; guard += 1) {
      const detail = await call('GET', `/api/room?id=${encodeURIComponent(om.roomId)}`);
      if (detail.data?.events?.some((e) => e.type === 'game.ended') || detail.data?.meta?.status === 'ended') break;
      await sleep(100);
    }
  }

  const html = readFileSync(new URL('../src/panel/fleet.html', import.meta.url), 'utf8');
  const script = html.slice(html.indexOf('/* muse-console:start */'), html.indexOf('/* muse-console:end */'));
  ok('fleet.html 调度日志区显示思考来源计数与思考详情行，仍只用 textContent 无 innerHTML',
    script.includes('思考帮手') && script.includes('自动思考') && script.includes("row.mode === 'auto-think'") && !/innerHTML/.test(script)
      && (html.match(/data-muse-action="/g) || []).length === 3);

  await panel.close();
}

for (let i = 0; i < 20; i += 1) {
  try { rmSync(TMP, { recursive: true, force: true }); break; } catch (e) {
    if (i === 19) console.warn('临时目录清理失败（不影响测试结论）：' + e.message);
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
  }
}
console.log('\n' + '='.repeat(50));
if (fail) {
  console.log(`失败 ${fail} 项：\n  - ${failures.join('\n   - ')}`);
  process.exit(1);
}
console.log(`全部通过：${pass} 项`);
// 开会议会产生手动席位轮询句柄，与 presets-api / mcp-stdio 等测试一致显式退出
process.exit(fail ? 1 : 0);
