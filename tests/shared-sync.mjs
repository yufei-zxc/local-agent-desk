#!/usr/bin/env node
/**
 * 共享同步三触发测试：
 *  1) 入库触发（POST /api/experience-library → 经验库+AGENTS-SHARED 分册/规矩层，敏感特征只留本地）；
 *  2) 验收通过触发（report status=done → 提炼入库 / 同指纹合并复验 3 次升 T2 / 写分册与规矩层，failed 不触发）；
 *  3) 夜里汇总触发（00:30–08:00 窗口内 tick 自动跑一次、幂等、提炼 done 经验与思考共性、高频升 T2、90 天淘汰）；
 *  4) Pirten 新规 + 找帮手规矩同步规矩层（原硬边界一字不动、新分册登记索引、.bak-MMDD-HHMM 备份）；
 *  5) 面板「看新增」数据与 fleet.html 只读 textContent 约束、Muse 自主决定不生请示卡。
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SharedSyncEngine,
  PIR_NEW_RULES,
  HELPER_RULES,
  HELPER_SECTION_HEADING,
  GENERAL_SECTION_HEADING,
  upsertMarkedBlock,
  upsertHardRulesBlock,
  ensureIndexRow,
  tipFingerprint,
  shouldEnterRuleLayer,
  hasSensitivePattern,
  inferDomain,
} from '../src/panel/sharedSync.mjs';
import { GlobalExperienceLibrary } from '../src/panel/globalExperience.mjs';
import { DynamicScheduler } from '../src/panel/dynamicScheduler.mjs';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { createPanelServer } from '../src/panel/server.mjs';

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`  ✓ ${name}`); }
  else { fail += 1; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

const TMP = mkdtempSync(join(tmpdir(), 'agent-collab-shsync-'));
const ORIGINAL_AGENTS = [
  '# gm × Muse 协作共享文件',
  '更新：2026-12-31。两人相关事情都写这里。',
  '',
  '## 规矩层 · 硬边界（常带，更新索引页时不得删除）',
  '',
  '- 硬边界甲：改文件先备份',
  '- 硬边界乙：不贴密钥',
  '',
  '## 索引',
  '',
  '| 文件 | 原二级标题 | 层级标注 | 要点 |',
  '|---|---|---|---|',
  '| [sec-01](shared/sec-01.md) | 分工 | 规矩层 | 分工 |',
  '| [sec-03](shared/sec-03.md) | Pirten 规矩（通用） | 规矩层 · 硬边界 | 波次 |',
  '| [sec-08](shared/sec-08.md) | 客户端与调度链 | 经验层 | OpenCode |',
  '| [sec-18](shared/sec-18.md) | 3D 技巧区 | 参考层 | 打分 |',
  '',
  '## 维护约定',
  '',
  '- 本页只做索引与规矩层硬边界标注；「规矩层 · 硬边界（常带）」一节任何更新都不得删除。',
  '',
].join('\n');

function makeFakeRoot(name) {
  const root = join(TMP, name);
  mkdirSync(join(root, 'shared'), { recursive: true });
  writeFileSync(join(root, 'AGENTS-SHARED.md'), ORIGINAL_AGENTS, 'utf8');
  writeFileSync(join(root, 'shared', 'sec-03.md'), '## Pirten 规矩（通用）\n- 首轮就是完整真实任务并规划 R2，绝不单句探活/测连通。\n', 'utf8');
  writeFileSync(join(root, 'shared', 'sec-08.md'), '## 客户端与调度链\n- 原有调度链条目保留。\n', 'utf8');
  writeFileSync(join(root, 'shared', 'sec-18.md'), '## 3D 技巧区（2027-01-01 同步）\n- 原有 3D 条目保留。\n', 'utf8');
  return root;
}

console.log('[1] 纯函数：标记块、硬边界块、索引行幂等与不删原文');
{
  const b1 = upsertMarkedBlock('首行\n尾行\n', 'b1', ['- A', '- B']);
  const b2 = upsertMarkedBlock(b1, 'b1', ['- C']);
  ok('upsertMarkedBlock 原地替换标记块，块外字节与首尾行不动',
    b2.startsWith('首行') && b2.includes('- C') && !b2.includes('- A') && (b2.match(/muse-sync:b1:start/g) || []).length === 1);

  const h1 = upsertHardRulesBlock(ORIGINAL_AGENTS, ['- 规矩 R1']);
  const h2 = upsertHardRulesBlock(h1, ['- 规矩 R2']);
  ok('upsertHardRulesBlock 插在「## 索引」前、二次刷新小标题仍在、硬边界与维护约定原样保留',
    h2.indexOf('muse-sync:hard-rules:start') < h2.indexOf('## 索引')
      && h2.includes('### 自动同步规矩层')
      && h2.includes('- 规矩 R2') && !h2.includes('- 规矩 R1')
      && h2.includes('- 硬边界甲：改文件先备份') && h2.includes('- 硬边界乙：不贴密钥')
      && h2.includes('「规矩层 · 硬边界（常带）」一节任何更新都不得删除'));

  const i1 = ensureIndexRow(ORIGINAL_AGENTS, 'sec-19.md', '## 调度台找帮手与自动思考规矩', '规矩层', '找帮手');
  const i2 = ensureIndexRow(i1.content, 'sec-19.md', '## 调度台找帮手与自动思考规矩', '规矩层', '找帮手');
  ok('ensureIndexRow 首次追加 sec-19 索引行、重复调用幂等不重复加行', i1.added && !i2.added && (i2.content.match(/\]\(shared\/sec-19\.md\)/g) || []).length === 1);

  ok('tipFingerprint / shouldEnterRuleLayer / hasSensitivePattern / inferDomain 判定正确',
    tipFingerprint('推送用 HEAD:main，不推旧分支！') === tipFingerprint('推送用 headmain 不推旧分支')
      && shouldEnterRuleLayer({ domain: 'PIR', tier: 'T1', tags: [] }).enter === true
      && shouldEnterRuleLayer({ domain: '3D', tier: 'T1', tags: ['打分'] }).enter === false
      && hasSensitivePattern('配置 token = abcdefghijkl123456 后启动') === true
      && inferDomain('Pirten 波次额度复核') === 'PIR' && inferDomain('Blender 叠图打分') === '3D' && inferDomain('桥接接口超时') === 'WIRE');
}

console.log('[2] Pirten 新规 + 找帮手规矩同步规矩层（含备份、分册分配、重启幂等）');
{
  const root = makeFakeRoot('case-rules');
  const library = new GlobalExperienceLibrary({ path: join(root, 'sessions', 'gx.json'), seed: false });
  let now = new Date(2027, 0, 1, 5, 15, 0).getTime();
  const engine = new SharedSyncEngine({ rootDir: root, statePath: join(root, 'sessions', 'ss.json'), library, now: () => now });

  const r1 = engine.ensureInitialRules(now);
  const mdAfter1 = readFileSync(join(root, 'AGENTS-SHARED.md'), 'utf8');
  const r2 = engine.ensureInitialRules(now + 60000);
  const mdAfter2 = readFileSync(join(root, 'AGENTS-SHARED.md'), 'utf8');

  ok('首次落地写入 3 条 Pirten 新规与 4 条找帮手规矩到 AGENTS 规矩层自动块，原有硬边界与维护约定原样保留',
    r1.seeded === true && PIR_NEW_RULES.length === 3 && HELPER_RULES.length === 4
      && PIR_NEW_RULES.every((x) => mdAfter1.includes(x.text))
      && HELPER_RULES.every((x) => mdAfter1.includes(x.text))
      && mdAfter1.includes('- 硬边界甲：改文件先备份') && mdAfter1.includes('- 硬边界乙：不贴密钥')
      && mdAfter1.includes('「规矩层 · 硬边界（常带）」一节任何更新都不得删除'));

  const helperFile = engine.state.sectionMap.HELPER;
  const helperMd = readFileSync(join(root, 'shared', helperFile), 'utf8');
  const baks = readdirSync(join(root)).filter((f) => /^AGENTS-SHARED\.md\.bak-\d{4}-\d{4}$/.test(f));
  ok('按维护约定新建 sec-19 找帮手规矩分册并登记索引、sec-03 追加 Pirten 新规且首行原标题保留',
    helperFile === 'sec-19.md' && helperMd.startsWith(HELPER_SECTION_HEADING)
      && mdAfter1.includes('](shared/sec-19.md) |') && mdAfter1.includes('调度台找帮手与自动思考规矩')
      && readFileSync(join(root, 'shared', 'sec-03.md'), 'utf8').includes('[Pirten新规]'));
  ok('落地前做 .bak 与 .bak-MMDD-HHMM 备份，备份内容等于改前原文',
    baks.length === 1 && readFileSync(join(root, `${baks[0]}`), 'utf8') === ORIGINAL_AGENTS
      && readFileSync(join(root, 'AGENTS-SHARED.md.bak'), 'utf8').includes('规矩层'));
  ok('重复 ensureInitialRules 幂等（seeded=false，AGENTS-SHARED 字节不变）', r2.seeded === false && mdAfter1 === mdAfter2);

  // 重启引擎实例后仍认得已有分册与已同步状态
  const engineReload = new SharedSyncEngine({ rootDir: root, statePath: join(root, 'sessions', 'ss.json'), library, now: () => now });
  ok('重启加载 state 后 sectionMap 与 recentAdds 持久化不丢、不重复建 sec 分册', engineReload.state.sectionMap.HELPER === 'sec-19.md' && engineReload.view().recentAdds.length === 1);
}

console.log('[3] 触发 1（入库）：分册/规矩层自动分流、敏感拦截、幂等');
{
  const root = makeFakeRoot('case-ingest');
  const library = new GlobalExperienceLibrary({ path: join(root, 'sessions', 'gx.json'), seed: false });
  const now = new Date(2027, 0, 1, 6, 0, 0).getTime();
  const engine = new SharedSyncEngine({ rootDir: root, statePath: join(root, 'sessions', 'ss.json'), library, now: () => now });

  const pirItem = library.add({ domain: 'PIR', tier: 'T1', tags: ['档位'], tip: 'Pirten 暂停期 neon 只走单路不并发开六路', evidence: 'overflow-config 实测记录' }, now);
  const s1 = engine.onIngest(pirItem, now);
  const sec03 = readFileSync(join(root, 'shared', 'sec-03.md'), 'utf8');
  const ag1 = readFileSync(join(root, 'AGENTS-SHARED.md'), 'utf8');
  ok('入库 PIR 条目：自动写入 sec-03.md 且升入 AGENTS 规矩层，experience 记录 sharedSync 标记',
    s1.ruleLayer === true && s1.targets.includes('shared/sec-03.md') && sec03.includes(pirItem.tip)
      && ag1.includes(pirItem.tip) && library.state.items.find((x) => x.id === pirItem.id)?.sharedSync?.trigger === 'ingest');

  const d3Item = library.add({ domain: '3D', tier: 'T1', tags: ['叠图'], tip: '叠图比对先对齐轮廓再核色块差异定位偏差', evidence: '3D 实测记录第 12 次' }, now);
  const s2 = engine.onIngest(d3Item, now);
  const sec18 = readFileSync(join(root, 'shared', 'sec-18.md'), 'utf8');
  ok('入库普通 3D 技巧：写入 sec-18.md 分册、不塞进硬规矩常带块，decisionReason 写明理由',
    s2.ruleLayer === false && sec18.includes(d3Item.tip)
      && engine.view().recentAdds[0].title === d3Item.tip && engine.view().recentAdds[0].ruleLayer === false
      && engine.view().recentAdds[0].decisionReason.includes('对应领域分册')
      && !ag1.includes(d3Item.tip));

  const again = engine.onIngest(pirItem, now + 1000);
  ok('同一条目重复 onIngest 幂等跳过，ingest.count 只计真实触发次数', again.idempotent === true && engine.view().triggers.ingest.count === 2);

  const secretText = '启动时配置 token: abcdefghijklmnop12345678 即可连通';
  const secItem = library.add({ domain: 'WIRE', tier: 'T1', tip: secretText, evidence: '本地调试记录 ref-secret' }, now);
  const s3 = engine.onIngest(secItem, now);
  const agAfterSec = readFileSync(join(root, 'AGENTS-SHARED.md'), 'utf8');
  ok('命中敏感 token 特征的条目只留本地经验库，不写 AGENTS-SHARED 与分册，recentAdds 记录拦截原因',
    s3.guarded === true && !agAfterSec.includes('abcdefghijklmnop12345678')
      && !readFileSync(join(root, 'shared', 'sec-08.md'), 'utf8').includes('abcdefghijklmnop12345678')
      && library.state.items.some((x) => x.id === secItem.id) && engine.view().recentAdds[0].kind === 'experience-guarded');
}

console.log('[4] 触发 2（验收通过）：真实 scheduler report(done) 提炼入库、复验合并升 T2、failed 与幂等边界');
{
  const root = makeFakeRoot('case-accept');
  let now = new Date(2027, 0, 1, 10, 0, 0).getTime(); // 白天，非夜间汇总窗口
  const library = new GlobalExperienceLibrary({ path: join(root, 'sessions', 'gx.json'), seed: false, now: () => now });
  const engine = new SharedSyncEngine({
    rootDir: root, statePath: join(root, 'sessions', 'ss.json'), library, now: () => now,
    getSchedulerState: () => sched.state,
  });
  const sched = new DynamicScheduler({
    path: join(root, 'sessions', 'sched.json'),
    dispatchLogDir: join(root, 'dl'),
    issueLogDir: join(root, 'il'),
    sharedMemoryDir: join(root, 'sm'),
    experienceLibrary: library,
    sharedSync: engine,
    now: () => now,
  });
  sched.setOverflowConfig({ autoClaimAllIdle: false });
  sched.heartbeat({ seatId: 'worker-a', status: 'idle' }, now);

  const conclusion = '面板接口重启用 PowerShell Stop-Process 后核对 7788 监听 pid 一致';
  const results = [];
  for (let i = 1; i <= 3; i += 1) {
    const t = sched.dispatch({ title: `验收任务 ${i}`, brief: '验证面板重启示规矩', etaMinutes: 30, files: [`docs/a${i}.md`] }, now).task;
    sched.claim(t.id, 'worker-a', now);
    results.push(sched.report({ taskId: t.id, seatId: 'worker-a', status: 'done', conclusion }, now));
  }
  const libItems = library.state.items.filter((x) => x.source === 'acceptance-sync');
  const sec08 = readFileSync(join(root, 'shared', 'sec-08.md'), 'utf8');
  ok('前两次 done 首次入库 T1、第二次同指纹复验合并，第三次满 3 次自动升 T2',
    results[0].acceptanceSync?.mode === 'created' && results[1].acceptanceSync?.mode === 'merged'
      && libItems.length === 1 && libItems[0].verifiedCount === 3 && libItems[0].tier === 'T2'
      && libItems[0].evidence.includes(results[0].task.id) && sec08.includes(conclusion));

  const accCountBefore = engine.view().triggers.acceptance.count;
  const repeat = sched.report({ taskId: results[0].task.id, seatId: 'worker-a', status: 'done', conclusion }, now);
  const tFail = sched.dispatch({ title: '失败任务', etaMinutes: 30, files: ['docs/f.md'] }, now).task;
  sched.claim(tFail.id, 'worker-a', now);
  const failRep = sched.report({ taskId: tFail.id, seatId: 'worker-a', status: 'failed', conclusion: '编译报错未通过' }, now);
  ok('同任务重复报 done 幂等返回不重复同步；报 failed 不触发验收通过同步',
    repeat.idempotent === true && repeat.acceptanceSync === undefined && failRep.acceptanceSync === null
      && engine.view().triggers.acceptance.count === accCountBefore);

  const shortT = sched.dispatch({ title: '短结论验收任务', etaMinutes: 30, files: ['docs/s.md'] }, now).task;
  sched.claim(shortT.id, 'worker-a', now);
  const shortRep = sched.report({ taskId: shortT.id, seatId: 'worker-a', status: 'done', conclusion: '好' }, now);
  ok('结论过短（少于 6 字）Muse 自主决定只记验收台账不塞空经验进库',
    shortRep.acceptanceSync?.mode === 'ledger' && shortRep.acceptanceSync?.experienceId === null
      && engine.view().recentAdds[0].kind === 'acceptance-note'
      && sec08OrReload(readFileSync(join(root, 'shared', 'sec-08.md'), 'utf8'), shortT.id));

  ok('全程不生成审批请示判断卡（Muse 自主决定不用请示）', sched.state.decisions.filter((d) => d.kind === 'sync' || d.kind === 'experience-approval').length === 0);
}

function sec08OrReload(md, taskId) {
  return md.includes(`任务 ${taskId}`) && md.includes('[验收台账]');
}

console.log('[5] 触发 3（夜里汇总）：窗口外不跑、窗口内 tick 自动跑一次、提炼+合并+晋级+淘汰、白天 force 不占今夜名额');
{
  const root = makeFakeRoot('case-night');
  const noon = new Date(2027, 0, 2, 12, 0, 0).getTime();
  let now = noon;
  const library = new GlobalExperienceLibrary({ path: join(root, 'sessions', 'gx.json'), seed: false, now: () => now });
  // 高频引用待晋级条目 + 91 天未更新待淘汰条目
  const hot = library.add({ domain: 'WIRE', tier: 'T1', tip: '桥接心跳超时先查 health 再决定重启面板', evidence: '高频引用夹具' }, now - 86400000);
  library.state.items.find((x) => x.id === hot.id).useCount = 6;
  library.save();
  library.add({ domain: '3D', tier: 'T0', tags: ['旧'], tip: '九十天前未再使用的旧参考技巧条目', evidence: '旧条目出处' }, now - 91 * 86400000);

  const mockSchedState = {
    experiences: [
      { id: 'e-n1', taskId: 't-n1', outcome: 'done', title: '端口顺延排查', detail: '端口顺延先查 netstat 监听 pid 再杀旧进程不要盲杀看门狗', at: '2027-01-02T18:00:00.000Z' },
      { id: 'e-n2', taskId: 't-n2', outcome: 'done', title: '无结论完成', detail: '任务完成，未填写结论', at: '2027-01-02T18:10:00.000Z' },
    ],
    thoughts: [
      { id: 'th-n1', kind: 'no-reply', disposition: 'helper-seat' },
      { id: 'th-n2', kind: 'no-reply', disposition: 'helper-seat' },
    ],
  };
  const engine = new SharedSyncEngine({
    rootDir: root, statePath: join(root, 'sessions', 'ss.json'), library, now: () => now,
    getSchedulerState: () => mockSchedState,
  });

  ok('白天中午（窗口外）maybeRunNightly 返回 skipped 且不写库', engine.maybeRunNightly(noon).ran === false && library.state.items.filter((x) => x.source === 'nightly-sync').length === 0);

  const night1 = new Date(2027, 0, 3, 1, 30, 0).getTime(); // 本地 01:30 在 00:30–08:00 内
  const n1 = engine.runNightly(night1);
  const n2 = engine.runNightly(night1 + 120000);
  const sumMd = existsSecFile(root, GENERAL_SECTION_HEADING);
  ok('夜间窗口内首次汇总：提炼 1 条任务经验 + 1 条思考共性（跳过空结论）、高频 T1 升 T2、91 天旧条目淘汰',
    n1.ran === true && n1.summary.addedCount === 2 && n1.summary.promotedCount === 1 && n1.summary.retiredCount === 1
      && library.state.items.find((x) => x.id === hot.id)?.tier === 'T2'
      && library.state.items.some((x) => x.tip.includes('端口顺延先查 netstat') && x.evidence.includes('t-n1'))
      && library.state.items.some((x) => x.tip.includes('久未回复类慢任务在同一周期多次出现')));
  ok('汇总分册写入带 nightKey 的汇总行并登记索引；同一夜第二次运行幂等跳过',
    sumMd.includes('夜里汇总 2027-01-03') && readFileSync(join(root, 'AGENTS-SHARED.md'), 'utf8').includes('共享同步经验与每日汇总')
      && n2.ran === false && engine.view().triggers.nightly.count === 1);

  const day2 = new Date(2027, 0, 4, 14, 0, 0).getTime();
  const manualDay = engine.runNightly(day2, { force: true });
  ok('白天 force=true 手动可跑但不占用下一夜（2027-01-04 夜里）的自动窗口名额',
    manualDay.ran === true && engine.state.triggers.nightly.lastNightKey === '2027-01-03');

  // 真实 DynamicScheduler.tick 联动：另一夜窗口内由 tick 自动触发
  const root2 = makeFakeRoot('case-night-tick');
  let now2 = new Date(2027, 0, 5, 2, 15, 0).getTime();
  const lib2 = new GlobalExperienceLibrary({ path: join(root2, 'sessions', 'gx.json'), seed: false, now: () => now2 });
  const eng2 = new SharedSyncEngine({ rootDir: root2, statePath: join(root2, 'sessions', 'ss.json'), library: lib2, now: () => now2, getSchedulerState: () => sched2.state });
  const sched2 = new DynamicScheduler({
    path: join(root2, 'sessions', 'sched.json'), experienceLibrary: lib2, sharedSync: eng2, now: () => now2,
  });
  const tR = sched2.tick(now2);
  const tR2 = sched2.tick(now2 + 60000);
  ok('真实 DynamicScheduler.tick 在夜间静默窗口内自动触发夜里汇总一次，下一分钟 tick 幂等不再跑',
    tR.nightlySharedSync?.ran === true && tR2.nightlySharedSync?.ran === false && eng2.view().triggers.nightly.count === 1);
}

function existsSecFile(root, heading) {
  for (const f of readdirSync(join(root, 'shared'))) {
    const txt = readFileSync(join(root, 'shared', f), 'utf8');
    if (txt.includes(heading)) return txt;
  }
  return '';
}

console.log('[6] 真实 HTTP：三触发落库与 AGENTS-SHARED、看新增接口、页面与参数校验');
{
  const root = makeFakeRoot('http-root');
  const sessionsRoot = join(root, 'sessions');
  mkdirSync(sessionsRoot, { recursive: true });
  const httpNow = new Date(2027, 0, 2, 11, 30, 0).getTime(); // 白天固定时间，避免夜里自动触发干扰计数断言
  const controller = new CollabController({
    drivers: [new MockDriver({ id: 'mock-ss', latencyMs: 20, capabilities: { 'file-write': 0.9 } })],
    sessionsRoot,
  });
  const panel = createPanelServer({
    controller,
    sessionsRoot,
    sharedSyncRootDir: root,
    now: () => httpNow,
    schedulerTickIntervalMs: 0,
  });
  const { url } = await panel.listen(0);
  const token = JSON.parse(readFileSync(join(sessionsRoot, 'bridge.token'), 'utf8')).token;
  const call = async (method, path, body, auth = false) => {
    const headers = { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(auth ? { authorization: `Bearer ${token}` } : {}) };
    const r = await fetch(url + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null) };
  };

  const v0 = await call('GET', '/api/shared-sync');
  ok('GET /api/shared-sync 200：初始规矩已落地、三触发计数齐全、recentAdds 非空',
    v0.status === 200 && v0.data.ok && Boolean(v0.data.rules.initialSyncedAt)
      && typeof v0.data.triggers.ingest.count === 'number' && typeof v0.data.triggers.acceptance.count === 'number'
      && typeof v0.data.triggers.nightly.count === 'number' && v0.data.recentAdds.length >= 1);

  const addHttp = await call('POST', '/api/experience-library', {
    domain: 'PIR', tier: 'T2', tags: ['超时'], tip: 'Pirten 遇到 429 额度耗尽立即停止整批并记录当日实测额度', evidence: 'CI run 53037558588 相邻实测复盘',
  });
  ok('POST /api/experience-library 触发入库同步：响应带 sync.trigger=ingest 与 sharedSync 标记、规则层已写',
    addHttp.status === 200 && addHttp.data.sync?.trigger === 'ingest' && addHttp.data.item.sharedSync?.trigger === 'ingest'
      && readFileSync(join(root, 'AGENTS-SHARED.md'), 'utf8').includes('Pirten 遇到 429 额度耗尽立即停止整批'));

  await call('POST', '/api/muse-console/overflow-config', { autoClaimAllIdle: false });
  await call('POST', '/api/bridge/heartbeat', { seatId: 'http-seat-1', status: 'idle' }, true);
  const d = await call('POST', '/api/muse-console/action', { action: 'dispatch', title: 'HTTP 验收通过同步任务', brief: '验证桥接 done 自动入库', etaMinutes: 20, files: ['docs/http-ss.md'] });
  const taskId = d.data.task.id;
  const c = await call('POST', '/api/bridge/claim', { taskId, seatId: 'http-seat-1' }, true);
  const rep = await call('POST', '/api/bridge/report', { taskId, seatId: 'http-seat-1', status: 'done', conclusion: '调度台四栏看新增面板刷新即可看到三触发同步来源标签' }, true);
  const v1 = await call('GET', '/api/shared-sync?limit=20');
  const gxList = await call('GET', '/api/experience-library?limit=100');
  ok('桥接 heartbeat→claim→report(done) 触发验收通过同步：experienceId 入库、写分册、看新增含该任务',
    c.status === 200 && rep.status === 200 && rep.data.acceptanceSync?.trigger === 'acceptance' && Boolean(rep.data.acceptanceSync?.experienceId)
      && v1.data.triggers.acceptance.count === 1
      && gxList.data.items.some((x) => x.id === rep.data.acceptanceSync.experienceId && x.evidence.includes(taskId))
      && v1.data.recentAdds.some((r) => r.trigger === 'acceptance' && r.experienceId === rep.data.acceptanceSync.experienceId));

  const badTrigger = await call('POST', '/api/shared-sync/run', { trigger: 'weekly' });
  const badForce = await call('POST', '/api/shared-sync/run', { force: 'yes' });
  const daySkip = await call('POST', '/api/shared-sync/run', {});
  const dayForce = await call('POST', '/api/shared-sync/run', { trigger: 'nightly', force: true });
  ok('POST /api/shared-sync/run 参数校验 400；白天默认守窗口 ran=false、force=true 立即汇总 ran=true',
    badTrigger.status === 400 && badForce.status === 400
      && daySkip.status === 200 && daySkip.data.ran === false
      && dayForce.status === 200 && dayForce.data.ran === true);

  const mc = await call('GET', '/api/muse-console');
  const fleetHtml = readFileSync(new URL('../src/panel/fleet.html', import.meta.url), 'utf8');
  const script = fleetHtml.slice(fleetHtml.indexOf('/* muse-console:start */'), fleetHtml.indexOf('/* muse-console:end */'));
  ok('GET /api/muse-console 带 sharedSync 看新增数据；fleet.html 有只读新增折叠区、无 innerHTML、动作仍 3 个',
    mc.status === 200 && mc.data.sharedSync?.triggers?.acceptance?.count === 1
      && Array.isArray(mc.data.sharedSync.recentAdds) && mc.data.sharedSync.recentAdds.length >= 3
      && fleetHtml.includes('id="muse-shared-sync-fold"') && fleetHtml.includes('function renderSharedSync')
      && !/innerHTML/.test(script) && !fleetHtml.includes('<form')
      && (fleetHtml.match(/data-muse-action="/g) || []).length === 3);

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
process.exit(0);
