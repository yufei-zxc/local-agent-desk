#!/usr/bin/env node
/**
 * 全局经验库测试：
 *  格式（一条一技巧+证据、领域编号、标签≤3、T0/T1/T2）、T2 优先注入 3~5 条、90 天淘汰、
 *  派活全路径（手动 claim / 空闲自动领 / 交活链式领 / 桥接拉待办）注入与真实 HTTP 路由。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EXPERIENCE_TIERS,
  GlobalExperienceLibrary,
  INJECT_MAX,
  INJECT_MIN,
  MAX_AGE_MS,
  MAX_TAGS,
  SEED_EXPERIENCES,
} from '../src/panel/globalExperience.mjs';
import { DynamicScheduler } from '../src/panel/dynamicScheduler.mjs';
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

const TMP = mkdtempSync(join(tmpdir(), 'agent-collab-gx-'));
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2027, 0, 10, 2, 0, 0); // 固定时钟（UTC 2027-01-10）
const expectThrow = (fn, code) => {
  try { fn(); return null; } catch (e) { return e?.code === code ? e : new Error(`期望 code=${code}，实际 ${e?.code || e?.message}`); }
};
const isTierOrdered = (tips) => {
  const rank = { T2: 0, T1: 1, T0: 2 };
  return tips.every((t, i) => i === 0 || rank[tips[i - 1].tier] <= rank[t.tier]);
};

console.log('[1] 条目格式与种子（一条一技巧带证据、领域编号、标签≤3、T0/T1/T2）');
{
  ok('常量规则：分级 T0/T1/T2、标签上限 3、90 天 TTL、注入区间 3~5',
    EXPERIENCE_TIERS.join(',') === 'T2,T1,T0' && MAX_TAGS === 3 && MAX_AGE_MS === 90 * DAY && INJECT_MIN === 3 && INJECT_MAX === 5);

  const lib = new GlobalExperienceLibrary({ path: join(TMP, 'seed.json'), now: () => T0 });
  const domains = {};
  for (const it of lib.list()) domains[it.domain] = (domains[it.domain] || 0) + 1;
  ok('首次创建自动播种 15 条，覆盖 3D(3) / PIR(5) / WIRE(4) / IDEA(3) 四领域',
    lib.summary().active === 15 && domains['3D'] === 3 && domains.PIR === 5 && domains.WIRE === 4 && domains.IDEA === 3,
    JSON.stringify(domains));
  ok('每条种子都满足「一条一技巧 + 非空证据 + 标签≤3 + 合法分级 + 领域编号」',
    SEED_EXPERIENCES.every((s) => s.tip.length >= 6 && s.evidence.length >= 4 && s.tags.length >= 1 && s.tags.length <= 3
      && ['T0', 'T1', 'T2'].includes(s.tier) && s.domain.length >= 2));

  ok('无证据拒绝入库（evidence-required）',
    expectThrow(() => lib.add({ domain: 'PIR', tip: '这是一条测试技巧做法', tags: ['a'] }), 'evidence-required') instanceof Error);
  const tagsErr = expectThrow(() => lib.add({ domain: 'PIR', tip: '这是一条测试技巧做法', tags: ['a', 'b', 'c', 'd'], evidence: 'test-ref' }), 'tags-too-many');
  ok('标签 4 个被拒绝（tags-too-many）', tagsErr instanceof Error, String(tagsErr?.code || tagsErr?.message));
  ok('标签重复去重后≤3 可入库；小写领域编号归一为大写；默认分级 T1',
    (() => {
      const it = lib.add({ domain: 'pir', tip: '测试前必须先跑真实 handler 验证功能', tags: ['a', 'a', 'b'], evidence: 'tests/global-experience.mjs' });
      return it.domain === 'PIR' && it.tags.length === 2 && it.tier === 'T1';
    })());
  ok('tier=T3 拒绝（bad-tier）', expectThrow(() => lib.add({ domain: '3D', tier: 'T3', tip: '测试技巧内容六个字', evidence: 'test-src' }), 'bad-tier') instanceof Error);
  ok('领域编号含空格/非法字符拒绝（bad-domain）', expectThrow(() => lib.add({ domain: '3 D x', tip: '测试技巧内容六个字', evidence: 'test-src' }), 'bad-domain') instanceof Error);
  ok('tip 过短（非一条完整技巧）拒绝（tip-required）', expectThrow(() => lib.add({ domain: '3D', tip: '短', evidence: 'test-src' }), 'tip-required') instanceof Error);
  ok('白名单外字段拒绝（unexpected-field）', expectThrow(() => lib.add({ domain: '3D', tip: '测试技巧内容六个字', evidence: 'test-src', hack: 1 }), 'unexpected-field') instanceof Error);
}

console.log('\n[2] T2 优先与派活注入 3~5 条');
{
  let clock = T0;
  const lib = new GlobalExperienceLibrary({ path: join(TMP, 'inject.json'), now: () => clock, seed: false });
  lib.add({ domain: 'PIR', tier: 'T0', tags: ['Pirten'], tip: 'T0 参考经验：额度数据用前复核当日仪表盘', evidence: 'shared/sec-06.md' }, clock);
  lib.add({ domain: 'PIR', tier: 'T1', tags: ['Pirten'], tip: 'T1 规范经验：派活前过 topic-gate 与 preflight', evidence: 'shared/sec-15.md' }, clock);
  lib.add({ domain: '3D', tier: 'T1', tags: ['3D'], tip: 'T1 叠图规范：叠图定位像素偏差后再改模型', evidence: 'shared/sec-18.md' }, clock);
  lib.add({ domain: '3D', tier: 'T2', tags: ['3D', '打分'], tip: 'T2 核心技巧：部位百分制打分且 90 分合格', evidence: 'shared/sec-18.md' }, clock);
  lib.add({ domain: 'PIR', tier: 'T2', tags: ['Pirten'], tip: 'T2 核心纪律：R1 与 R2 双轮闭环才算完成', evidence: 'shared/sec-03.md' }, clock);
  lib.add({ domain: 'WIRE', tier: 'T2', tags: ['panel'], tip: 'T2 接线技巧：杀 panel 后用 spawn-panel 拉起', evidence: '实测记录' }, clock);
  lib.add({ domain: 'IDEA', tier: 'T2', tags: ['联想'], tip: 'T2 联想技巧：灵感发起→会议话题→编队任务', evidence: 'shared/sec-17.md' }, clock);

  const prev = lib.previewForTask({ title: '3D 参考图还原打分', brief: '按部位打分' });
  ok('注入严格 T2→T1→T0 排序（即使先入库的是 T0/T1）', isTierOrdered(prev.tips), prev.tips.map((t) => t.tier).join(','));
  ok('同 tier 内相关度优先（3D 任务的 3D T2 排在 PIR T2 前）', prev.tips[0].domain === '3D', prev.tips.map((t) => t.domain).join(','));
  ok('库内 ≥5 条时默认注入 5 条（在 3~5 内），且 max 参数也不能突破 5 上限',
    prev.count === 5 && prev.tips.length === 5 && lib.selectForTask({ title: '3D' }, { max: 50 }).count === INJECT_MAX);

  // active 只有 4 条
  const lib4 = new GlobalExperienceLibrary({ path: join(TMP, 'only4.json'), now: () => clock, seed: false });
  for (let i = 1; i <= 4; i += 1) lib4.add({ domain: 'PIR', tier: i % 2 ? 'T2' : 'T1', tags: ['Pirten'], tip: `第 ${i} 条测试技巧做法说明`, evidence: 'test-evidence' });
  const p4 = lib4.previewForTask({ title: '任意任务' });
  ok('库内 4 条时注入 4 条（仍在 3~5 区间）且无缺口 shortfall=0', p4.count === 4 && p4.shortfall === 0);

  const lib2 = new GlobalExperienceLibrary({ path: join(TMP, 'only2.json'), now: () => clock, seed: false });
  lib2.add({ domain: '3D', tier: 'T2', tip: '技巧一条不硬凑数量', tags: [], evidence: 'test-ref' });
  lib2.add({ domain: '3D', tier: 'T1', tip: '技巧两条不硬凑数量', tags: [], evidence: 'test-ref' });
  const p2 = lib2.previewForTask({ title: '任意任务' });
  ok('库内仅 2 条时按实际给 2 条并如实标 shortfall=1（不编造凑数）', p2.count === 2 && p2.shortfall === 1);

  const task = { id: 't-x', title: '3D 打分任务', tags: ['3D'] };
  const inj = lib.injectForTask(task, clock);
  ok('injectForTask 写入 experienceTips / experienceBlock / experienceCount 并累加 useCount',
    task.experienceTips.length === inj.count && task.experienceCount === inj.count
      && task.experienceBlock.includes('【全局经验库注入') && task.experienceBlock.includes('（证据：')
      && task.experienceTips.every((t) => t.evidence && lib.list().find((x) => x.id === t.id)?.useCount === 1));

  // 90 天淘汰
  const oldBase = clock - 91 * DAY;
  const libAge = new GlobalExperienceLibrary({ path: join(TMP, 'age.json'), now: () => clock, seed: false });
  const freshUsed = libAge.add({ domain: 'PIR', tier: 'T1', tip: '久未更新但最近刚用过的技巧', evidence: 'test-ref' }, oldBase);
  libAge.injectForTask({ id: 't-use' }, clock - 5 * DAY); // 5 天前刚注入使用
  // 上面 injectForTask 会选唯一一条 freshUsed 并更新 lastUsedAt
  libAge.add({ domain: '3D', tier: 'T2', tip: '八十九天前未使用的条目', evidence: 'test-ref' }, clock - 89 * DAY);
  libAge.add({ domain: '3D', tier: 'T2', tip: '九十一天前未使用的条目', evidence: 'test-ref' }, clock - 91 * DAY);
  const pruned = libAge.pruneExpired(clock);
  const after = libAge.list({ includeRetired: true });
  ok('90 天淘汰：91 天未用条目转 retired 带原因；89 天条目不淘汰',
    pruned.length === 1 && pruned[0].tip === '九十一天前未使用的条目'
      && after.find((x) => x.tip === '九十一天前未使用的条目')?.status === 'retired'
      && Boolean(after.find((x) => x.tip === '九十一天前未使用的条目')?.retireReason)
      && after.find((x) => x.tip === '八十九天前未使用的条目')?.status === 'active',
    JSON.stringify(pruned.map((x) => x.tip)));
  ok('按最近使用时间（lastUsedAt）算：91 天前建但 5 天前用过的条目不淘汰',
    after.find((x) => x.id === freshUsed.id)?.status === 'active');
  ok('淘汰条目不再被注入或出现在默认列表，落盘重载后仍 retired 且不重复塞种子',
    !libAge.selectForTask({}).tips.some((t) => t.id === pruned[0].id)
      && libAge.list().length === 2
      && (() => {
        const re = new GlobalExperienceLibrary({ path: join(TMP, 'age.json'), now: () => clock });
        return re.summary().total === 3 && re.summary().retired === 1 && re.summary().active === 2;
      })());
}

console.log('\n[3] 与 DynamicScheduler 集成：全派活路径带经验注入');
{
  let clock = T0;
  const dir = join(TMP, 'sched');
  const libPath = join(dir, 'global-experience.json');
  const statePath = join(dir, 'state.json');
  const lib = new GlobalExperienceLibrary({ path: libPath, now: () => clock });
  const s = new DynamicScheduler({ path: statePath, experienceLibrary: lib, now: () => clock });

  const d1 = s.dispatch({ title: '3D 参考图打分验收', brief: '按部位打分', files: ['docs/3d.md'] }, clock).task;
  ok('派单建待办自带只读预览 experienceTips（3~5 条，预览不计 useCount）',
    d1.experienceTips.length >= INJECT_MIN && d1.experienceTips.length <= INJECT_MAX
      && lib.summary().active === 15 && lib.list().every((x) => x.useCount === 0));

  const s2 = new DynamicScheduler({
    path: join(dir, 'state2.json'),
    experienceLibrary: new GlobalExperienceLibrary({ path: join(dir, 'lib2.json'), now: () => clock }),
    now: () => clock,
  });
  s2.setOverflowConfig({ autoClaimAllIdle: false });
  s2.heartbeat({ seatId: 'm-seat', status: 'idle' }, clock);
  const todoTask = s2.dispatch({ title: 'Pirten R1 R2 模块开发', files: ['docs/pir.md'] }, clock).task;
  const c1 = s2.claim(todoTask.id, 'm-seat', clock);
  ok('手动 claim 领到后正式注入 experienceTips（3~5 条且 T2 在前），taskView 带 experienceBlock',
    c1.task.experienceTips.length >= 3 && c1.task.experienceTips.length <= 5
      && isTierOrdered(c1.task.experienceTips)
      && typeof c1.task.experienceBlock === 'string' && !c1.task.experiencePreview
      && s2.state.tasks.find((t) => t.id === todoTask.id).experienceInjectedAt === new Date(clock).toISOString());

  // 空闲自动领活注入
  s2.setOverflowConfig({ autoClaimAllIdle: true });
  const autoTask = s2.dispatch({ title: '接线修复 panel 重启脚本', files: ['docs/wire.md'] }, clock).task;
  const hb = s2.heartbeat({ seatId: 'auto-seat', status: 'idle' }, clock);
  const autoAssigned = s2.state.tasks.find((t) => t.id === hb.autoClaimTaskId);
  ok('空闲心跳自动领到活后同样注入 3~5 条经验', hb.autoClaimTaskId === autoTask.id && autoAssigned.experienceTips?.length >= 3 && autoAssigned.experienceTips?.length <= 5);

  // 链式 report 领下一活也带经验
  s2.dispatch({ title: '联想灵感转编队任务第三单', files: ['docs/idea.md'] }, clock);
  const rep = s2.report({ taskId: autoAssigned.id, seatId: 'auto-seat', status: 'done', conclusion: '完成接线' }, clock + 1000);
  const nextT = s2.state.tasks.find((t) => t.id === rep.nextAssignedTaskId);
  ok('交活完成链式领下一活：nextAssignedTaskId 对应任务也带经验注入',
    Boolean(rep.nextAssignedTaskId) && nextT?.seatId === 'auto-seat' && nextT.experienceTips?.length >= 3);

  // 桥接拉待办预览
  s2.setOverflowConfig({ autoClaimAllIdle: false });
  s2.dispatch({ title: '3D 叠图偏差定位待办', files: ['docs/p3d.md'] }, clock);
  const listed = s2.listTasksForSeat('m-seat', 20, clock + 2000);
  ok('桥接 listTasksForSeat 每条待办都带 experienceTips 预览（3~5 条）',
    listed.tasks.length >= 1 && listed.tasks.every((t) => Array.isArray(t.experienceTips) && t.experienceTips.length >= 3 && t.experienceTips.length <= 5));
}

console.log('\n[4] 真实 HTTP 接口与持久化文件');
{
  const ROOT = join(TMP, 'http-sessions');
  const controller = new CollabController({
    drivers: [new MockDriver({ id: 'mock-gx', latencyMs: 50, capabilities: { 'file-write': 0.9 } })],
    sessionsRoot: ROOT,
  });
  const gxPath = join(ROOT, 'global-experience.json');
  const panel = createPanelServer({
    controller,
    sessionsRoot: ROOT,
    globalExperiencePath: gxPath,
    dynamicSchedulerPath: join(ROOT, '.dynamic-scheduler.json'),
    dynamicIssueLogDir: join(ROOT, 'muse-issues'),
    dynamicDispatchLogDir: join(ROOT, 'muse-dispatch-log'),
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

  const g1 = await call('GET', '/api/experience-library');
  ok('GET /api/experience-library 200，带 summary.rules（标签≤3 / 3~5 注入 / 90 天）与 T2 优先 items',
    g1.status === 200 && g1.data.ok && g1.data.summary.rules.maxTags === 3 && g1.data.summary.rules.ttlDays === 90
      && g1.data.summary.rules.injectMin === 3 && g1.data.summary.rules.injectMax === 5
      && g1.data.items.length === 15 && isTierOrdered(g1.data.items));

  const addOk = await call('POST', '/api/experience-library', {
    domain: 'wire', tier: 'T2', tags: ['git', 'push'], tip: '推送当前分支到远端 main 用 git push origin HEAD:main 避免推陈旧本地 main', evidence: '2027-01-01 CI run 53032807388 推送实测',
  });
  ok('POST /api/experience-library 合法新增 200，领域归一大写并落盘 global-experience.json',
    addOk.status === 200 && addOk.data.item.domain === 'WIRE' && JSON.parse(readFileSync(gxPath, 'utf8')).items.some((x) => x.id === addOk.data.item.id));

  const addTags4 = await call('POST', '/api/experience-library', { domain: 'PIR', tip: '测试四个标签拦截', tags: ['1', '2', '3', '4'], evidence: 'test-ref' });
  const addNoEv = await call('POST', '/api/experience-library', { domain: 'PIR', tip: '测试无证据拦截', tags: ['a'] });
  const addExtra = await call('POST', '/api/experience-library', { domain: 'PIR', tip: '测试多余字段拦截', evidence: 'test-ref', bad: 1 });
  ok('HTTP 层校验：4 标签 400(tags-too-many)、无证据 400、白名单外字段 400',
    addTags4.status === 400 && addTags4.data.code === 'tags-too-many'
      && addNoEv.status === 400 && addNoEv.data.code === 'evidence-required'
      && addExtra.status === 400 && addExtra.data.code === 'bridge-field-not-allowed');

  const filterRes = await call('GET', '/api/experience-library?tier=T2&domain=3D');
  ok('GET /api/experience-library 按 tier+domain 过滤生效', filterRes.status === 200 && filterRes.data.items.every((x) => x.tier === 'T2' && x.domain === '3D') && filterRes.data.items.length >= 1);

  const m1 = await call('GET', '/api/experience-library/match?title=3D%20%E6%89%93%E5%88%86');
  const m404 = await call('GET', '/api/experience-library/match?taskId=t-999999');
  ok('GET /api/experience-library/match 预览 3~5 条带 block；不存在 taskId 返回 404',
    m1.status === 200 && m1.data.tips.length >= 3 && m1.data.tips.length <= 5 && m1.data.block.includes('T2') && m404.status === 404);

  const pruneEmpty = await call('POST', '/api/experience-library/prune', {});
  const pruneBad = await call('POST', '/api/experience-library/prune', { force: true });
  ok('POST /api/experience-library/prune 空体 200 幂等返回 retiredCount，带多余字段 400',
    pruneEmpty.status === 200 && pruneEmpty.data.retiredCount === 0 && pruneBad.status === 400);

  const mc = await call('GET', '/api/muse-console');
  const html = readFileSync(new URL('../src/panel/fleet.html', import.meta.url), 'utf8');
  const script = html.slice(html.indexOf('/* muse-console:start */'), html.indexOf('/* muse-console:end */'));
  ok('GET /api/muse-console 带 globalExperience 摘要；fleet.html 含只读全局经验区且无 innerHTML、不增 data-muse-action',
    mc.status === 200 && mc.data.globalExperience?.active >= 15
      && html.includes('id="muse-global-experiences"') && !html.includes('<form') && !/innerHTML/.test(script)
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
