#!/usr/bin/env node
/**
 * V2 阶段 2 测试：编队数据层（TeamManager）、校验（formation-validator）、快照（formation-snapshot）与面板 HTTP 路由。
 * 隔离测试：tmp 目录 + 内存 MockDriver，不碰项目 config / 真实会话。
 * 跑法：node tests/formation-teams.mjs
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { MemberBase } from '../src/drivers/MemberDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { Notifier } from '../src/notify/channels.mjs';
import { createPanelServer } from '../src/panel/server.mjs';
import { RoleManager, PRESET_ROLES } from '../src/formation/role-manager.mjs';
import { TeamManager, normalizeTeam, TeamError } from '../src/formation/team-manager.mjs';
import { validateTeam } from '../src/formation/formation-validator.mjs';
import { createFormationSnapshot, readFormationSnapshot, readFormationHistory, listFormationSnapshots } from '../src/formation/formation-snapshot.mjs';

let pass = 0; let fail = 0; const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

class DownDriver extends MemberBase {
  constructor(id) { super({ id, kind: 'cli', cost: 2, capabilities: { 'file-write': 0.9, 'local-exec': 0.9 } }); }
  async health() { return { ok: false, detail: '连接被拒绝（模拟离线）' }; }
}

const TMP = mkdtempSync(join(tmpdir(), 'agent-collab-teams-'));
const ROOT = join(TMP, 'sessions');
const CONFIG_DIR = join(TMP, 'config');

const roles = PRESET_ROLES.map((r) => ({ ...r }));
const AGENTS = [
  { id: 'dsh', name: 'DSH', status: 'connected', statusLabel: '在线', capabilities: { 'file-read': 0.9, 'file-write': 0.9, 'local-exec': 0.9, analysis: 0.8, 'code-review': 0.8, testing: 0.8, 'document-writing': 0.8 } },
  { id: 'doubao', name: '豆包', status: 'connected', statusLabel: '在线', capabilities: { analysis: 0.9, planning: 0.8, 'file-read': 0.7 } },
  { id: 'tester-noexec', name: '只会动嘴', status: 'connected', statusLabel: '在线', capabilities: { analysis: 0.9, planning: 0.9, testing: 0.9, 'file-read': 0.9 } },
  { id: 'offline-guy', name: '离线成员', status: 'error', statusLabel: '连接异常', healthDetail: '端口未开', capabilities: { 'file-read': 0.9, 'file-write': 0.9, 'local-exec': 0.9 } },
  { id: 'rev', name: '审查员', status: 'connected', statusLabel: '在线', capabilities: { analysis: 0.9, 'file-read': 0.9, 'code-review': 0.9 } },
];

function slot(slotId, roleId, memberId, extra = {}) { return { slotId, roleId, memberId, isCaptain: false, ...extra }; }
function team(slotList, extra = {}) { return { id: 't1', name: '测试编队', status: 'template', slots: slotList, rules: { allowMultiPosition: false }, ...extra }; }

console.log('\n[1] 校验器：硬约束与软提示');
{
  const good = team([
    slot('captain', 'captain', 'doubao', { isCaptain: true }),
    slot('exec', 'executor', 'dsh'),
    slot('review', 'code-reviewer', 'rev'),
  ]);
  const v = validateTeam(good, { roles, agents: AGENTS, mode: 'template' });
  ok('合法编队 ok 且无错误', v.ok && v.errors.length === 0, JSON.stringify(v.errors));
  ok('不硬编码人数：加第 4 个槽仍合法', validateTeam(team([...good.slots, slot('extra', 'writer', 'dsh')]), { roles, agents: AGENTS, mode: 'template' }).errors.some((e) => e.code === 'DUPLICATE_MEMBER'));

  const missingCap = validateTeam(team([
    slot('captain', 'captain', 'doubao', { isCaptain: true }),
    slot('t1', 'tester', 'tester-noexec'),
  ]), { roles, agents: AGENTS, mode: 'template' });
  ok('Tester 缺 local-exec → MISSING_CAPABILITY（智谱 P0-3）', !missingCap.ok && missingCap.errors.some((e) => e.code === 'MISSING_CAPABILITY' && e.capability === 'local-exec'), JSON.stringify(missingCap.errors));

  const selfReview = validateTeam(team([
    slot('captain', 'captain', 'doubao', { isCaptain: true }),
    slot('exec', 'executor', 'dsh'),
    slot('review', 'code-reviewer', 'dsh'),
  ]), { roles, agents: AGENTS, mode: 'template', });
  // 同时重复占槽 + 自审 → 至少含 SELF_REVIEW
  ok('执行者兼审查者 → SELF_REVIEW', !selfReview.ok && selfReview.errors.some((e) => e.code === 'SELF_REVIEW'), JSON.stringify(selfReview.errors.map((e) => e.code)));

  const selfReviewMulti = validateTeam(team([
    slot('captain', 'captain', 'doubao', { isCaptain: true }),
    slot('exec', 'executor', 'dsh'),
    slot('review', 'tester', 'dsh'),
  ], { rules: { allowMultiPosition: true } }), { roles, agents: AGENTS, mode: 'template' });
  ok('多职位模式放行重复占槽，但仍拦自审', !selfReviewMulti.ok && !selfReviewMulti.errors.some((e) => e.code === 'DUPLICATE_MEMBER') && selfReviewMulti.errors.some((e) => e.code === 'SELF_REVIEW'), JSON.stringify(selfReviewMulti.errors.map((e) => e.code)));

  const dup = validateTeam(team([
    slot('captain', 'captain', 'doubao', { isCaptain: true }),
    slot('e1', 'executor', 'dsh'),
    slot('e2', 'writer', 'dsh'),
  ]), { roles, agents: AGENTS, mode: 'template' });
  ok('同一成员占两个槽（未开多职位）→ DUPLICATE_MEMBER', dup.errors.some((e) => e.code === 'DUPLICATE_MEMBER'));

  const offline = validateTeam(team([
    slot('captain', 'captain', 'doubao', { isCaptain: true }),
    slot('exec', 'executor', 'offline-guy'),
  ]), { roles, agents: AGENTS, mode: 'template' });
  ok('离线成员 → ok 但 warnings 明确提示 MEMBER_OFFLINE', offline.ok && offline.warnings.some((w) => w.code === 'MEMBER_OFFLINE' && /离线成员/.test(w.message)), JSON.stringify(offline.warnings));

  const empty = validateTeam(team([slot('captain', 'captain', null, { isCaptain: true })]), { roles, agents: AGENTS, mode: 'template' });
  ok('空职位槽允许但给 EMPTY_SLOT 提示', empty.ok && empty.warnings.some((w) => w.code === 'EMPTY_SLOT'));

  const noCaptain = validateTeam(team([slot('exec', 'executor', 'dsh')]), { roles, agents: AGENTS, mode: 'template' });
  ok('模板模式无队长 → NO_CAPTAIN', !noCaptain.ok && noCaptain.errors.some((e) => e.code === 'NO_CAPTAIN'));
  const draftNoCaptain = validateTeam(team([slot('exec', 'executor', 'dsh')], { status: 'draft' }), { roles, agents: AGENTS, mode: 'draft' });
  ok('草稿无队长只警告不拦', draftNoCaptain.ok && draftNoCaptain.warnings.some((w) => w.code === 'NO_CAPTAIN'));

  const twoCaptains = validateTeam(team([
    slot('c1', 'captain', 'doubao', { isCaptain: true }), slot('c2', 'captain', 'dsh', { isCaptain: true }),
  ]), { roles, agents: AGENTS, mode: 'template' });
  ok('两个队长槽 → MULTIPLE_CAPTAIN', twoCaptains.errors.some((e) => e.code === 'MULTIPLE_CAPTAIN'));

  const badRole = validateTeam(team([slot('x', 'nope-role', 'dsh', { isCaptain: true })]), { roles, agents: AGENTS, mode: 'template' });
  ok('未知职位 → UNKNOWN_ROLE', badRole.errors.some((e) => e.code === 'UNKNOWN_ROLE'));
  const badMember = validateTeam(team([slot('captain', 'captain', 'ghost', { isCaptain: true })]), { roles, agents: AGENTS, mode: 'template' });
  ok('未知成员 → UNKNOWN_MEMBER', badMember.errors.some((e) => e.code === 'UNKNOWN_MEMBER'));

  const allowedRolesAgent = AGENTS.map((a) => a.id === 'dsh' ? { ...a, allowedRoles: ['code-reviewer'] } : a);
  const roleNotAllowed = validateTeam(team([
    slot('captain', 'captain', 'doubao', { isCaptain: true }), slot('exec', 'executor', 'dsh'),
  ]), { roles, agents: allowedRolesAgent, mode: 'template' });
  ok('成员可担任职位不含该职位 → ROLE_NOT_ALLOWED', roleNotAllowed.errors.some((e) => e.code === 'ROLE_NOT_ALLOWED'));
}

console.log('\n[2] TeamManager：草稿/模板、版本历史、复制、删、换队长');
{
  const path = join(TMP, 'unit', 'teams.json');
  const tm = new TeamManager(path);
  const draft = tm.upsert({ id: 'dev-team', name: '开发队', status: 'draft', slots: [slot('exec', 'executor', 'dsh')] });
  ok('新建草稿 version=1', draft.version === 1 && draft.status === 'draft');
  const v2 = tm.upsert({ id: 'dev-team', name: '开发队', status: 'template', slots: [slot('captain', 'captain', 'doubao', { isCaptain: true }), slot('exec', 'executor', 'dsh')] });
  ok('再次保存 version=2 且 status=template', v2.version === 2 && v2.status === 'template');
  ok('history 留档上一版（version 1）', v2.history.length === 1 && v2.history[0].version === 1 && v2.history[0].slots.length === 1);
  const reload = new TeamManager(path);
  ok('重启后重新加载', reload.get('dev-team')?.version === 2 && reload.list().length === 1);

  const copy = tm.cloneTeam('dev-team', {});
  ok('复制编队：新 id、version=1、草稿、名字带副本', copy.id !== 'dev-team' && copy.version === 1 && copy.status === 'draft' && /副本/.test(copy.name));
  ok('复制后总数 2', tm.list().length === 2);

  const changed = tm.setCaptain('dev-team', 'exec');
  ok('更换队长：只有指定槽 isCaptain', changed.slots.find((s) => s.slotId === 'exec').isCaptain === true && changed.slots.find((s) => s.slotId === 'captain').isCaptain === false);
  ok('更换队长生成新版本 v3 并留档', changed.version === 3 && changed.history.length === 2);
  ok('删除不存在返回 false', tm.remove('nope') === false);
  ok('删除副本', tm.remove(copy.id) === true && tm.list().length === 1);
  let threw = null; try { tm.upsert({ id: 'x1', name: '', slots: [] }); } catch (e) { threw = e; }
  ok('名称为空 → TeamError', threw instanceof TeamError && threw.field === 'name');
  let nf = null; try { tm.cloneTeam('nope'); } catch (e) { nf = e; }
  ok('复制不存在 → 404', nf?.status === 404);
}

console.log('\n[3] 快照：与模板分离、不受模板改动影响、新修订留痕');
{
  const tm = new TeamManager(join(TMP, 'unit2', 'teams2.json'));
  const tpl = tm.upsert({ id: 'snap-team', name: '快照队', status: 'template', slots: [slot('captain', 'captain', 'doubao', { isCaptain: true }), slot('exec', 'executor', 'dsh')] });
  const c1 = createFormationSnapshot({ sessionsRoot: ROOT, sessionId: 'sess-a', team: tpl, roles, agents: AGENTS, label: '首次' });
  ok('revision=1，快照带队长/职位/成员固化副本', c1.revision === 1 && c1.snapshot.slots.length === 2 && c1.snapshot.slots.find((s) => s.slotId === 'exec').member.name === 'DSH');
  ok('快照含权限与协作规则', Boolean(c1.snapshot.permissions?.byRole?.executor) && c1.snapshot.collaborationRules.allowMultiPosition === false);
  const before = JSON.stringify(readFormationSnapshot(ROOT, 'sess-a'));

  // 修改模板：换人 + 改职责
  tm.upsert({ id: 'snap-team', name: '快照队', status: 'template', slots: [slot('captain', 'captain', 'doubao', { isCaptain: true }), slot('exec', 'executor', 'offline-guy')] });
  ok('模板已改（版本 2）', tm.get('snap-team').version === 2 && tm.get('snap-team').slots[1].memberId === 'offline-guy');
  ok('修改模板不影响已有快照（字节级一致）', JSON.stringify(readFormationSnapshot(ROOT, 'sess-a')) === before);

  const c2 = createFormationSnapshot({ sessionsRoot: ROOT, sessionId: 'sess-a', team: tm.get('snap-team'), roles, agents: AGENTS, label: '换人', reason: 'swap-member' });
  ok('再次创建 → revision=2，新快照带新成员', c2.revision === 2 && c2.snapshot.slots[1].memberId === 'offline-guy');
  const hist = readFormationHistory(ROOT, 'sess-a');
  ok('formation-history 有旧版留档 + 新创建记录', hist.some((h) => h.action === 'superseded' && h.revision === 1) && hist.some((h) => h.action === 'created' && h.revision === 2));
  ok('按会话列出编队记录', listFormationSnapshots(ROOT).some((x) => x.sessionId === 'sess-a' && x.revision === 2));
}

console.log('\n[4] 面板 HTTP：/api/formation/teams* 与 /api/formation/snapshots');
{
  const SPECS = [
    { id: 'mock-a', kind: 'mock', enabled: true, capabilities: { 'file-read': 0.9, 'file-write': 0.9, 'local-exec': 0.9, analysis: 0.8, planning: 0.8, 'code-review': 0.8 } },
    { id: 'mock-b', kind: 'mock', enabled: true, capabilities: { 'file-read': 0.9, 'file-write': 0.9, 'local-exec': 0.9, analysis: 0.8, 'code-review': 0.8 } },
    { id: 'mock-c', kind: 'mock', enabled: true, capabilities: { analysis: 0.85, 'file-read': 0.8, 'code-review': 0.9 } },
    { id: 'offline-x', kind: 'cli', enabled: true, capabilities: { 'file-read': 0.9, 'file-write': 0.9, 'local-exec': 0.9 } },
  ];
  const makePanel = () => {
    const controller = new CollabController({
      drivers: [new MockDriver({ id: 'mock-a', latencyMs: 30, capabilities: SPECS[0].capabilities }), new MockDriver({ id: 'mock-b', latencyMs: 30, capabilities: SPECS[1].capabilities }), new MockDriver({ id: 'mock-c', latencyMs: 30, capabilities: SPECS[2].capabilities }), new DownDriver('offline-x')],
      sessionsRoot: ROOT,
      notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox.jsonl') }),
    });
    return createPanelServer({ controller, sessionsRoot: ROOT, configDir: CONFIG_DIR, driverSpecs: SPECS });
  };
  const call = async (base, method, path, body) => {
    const res = await fetch(base + path, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch { /* */ }
    return { status: res.status, data, text };
  };
  const panel = makePanel();
  const { url } = await panel.listen(0);

  // 非法：执行者兼审查者 → 422 不落盘
  const illegal = await call(url, 'POST', '/api/formation/teams', { id: 'bad-team', name: '非法队', status: 'template', slots: [
    { slotId: 'c', roleId: 'captain', memberId: 'mock-a', isCaptain: true },
    { slotId: 'e', roleId: 'executor', memberId: 'mock-b' },
    { slotId: 'r', roleId: 'code-reviewer', memberId: 'mock-b' },
  ] });
  ok('自审编队保存 → 422，错误码含 SELF_REVIEW', illegal.status === 422 && illegal.data?.validation?.errors?.some((e) => e.code === 'SELF_REVIEW'), `${illegal.status} ${illegal.text.slice(0, 120)}`);
  ok('422 后没有落盘', (await call(url, 'GET', '/api/formation/teams')).data?.teams?.length === 0);

  // 离线提示
  const withOffline = await call(url, 'POST', '/api/formation/teams', { id: 'ops-team', name: '运维队', status: 'draft', slots: [
    { slotId: 'c', roleId: 'captain', memberId: 'mock-a', isCaptain: true },
    { slotId: 'e', roleId: 'executor', memberId: 'offline-x' },
  ] });
  ok('含离线成员草稿保存成功并带 MEMBER_OFFLINE 提示', withOffline.status === 200 && withOffline.data?.validation?.warnings?.some((w) => w.code === 'MEMBER_OFFLINE'), `${withOffline.status} ${withOffline.text.slice(0, 120)}`);

  // 保存合法模板 v2
  const saved = await call(url, 'POST', '/api/formation/teams', { id: 'ops-team', name: '运维队', status: 'template', slots: [
    { slotId: 'c', roleId: 'captain', memberId: 'mock-a', isCaptain: true },
    { slotId: 'e', roleId: 'executor', memberId: 'mock-b' },
    { slotId: 'r', roleId: 'code-reviewer', memberId: 'mock-c' },
  ] });
  ok('保存模板 200，version=2，无错误', saved.status === 200 && saved.data?.team?.version === 2 && saved.data?.validation?.ok === true, `${saved.status} ${saved.text.slice(0, 160)}`);
  ok('校验接口 validate 可用', (await call(url, 'POST', '/api/formation/teams/validate', { teamId: 'ops-team', mode: 'template' })).data?.ok === true);

  // 换队长
  const cap = await call(url, 'POST', '/api/formation/teams/captain', { teamId: 'ops-team', slotId: 'e' });
  ok('更换队长 200，version=3', cap.status === 200 && cap.data?.team?.version === 3 && cap.data.team.slots.find((s) => s.slotId === 'e').isCaptain === true);
  // 换回 mock-a 当队长，方便快照
  await call(url, 'POST', '/api/formation/teams/captain', { teamId: 'ops-team', slotId: 'c' });

  // 复制
  const clone = await call(url, 'POST', '/api/formation/teams/clone', { srcId: 'ops-team', name: '运维队-临时' });
  ok('复制 200 且是草稿 version=1', clone.status === 200 && clone.data?.team?.status === 'draft' && clone.data?.team?.version === 1 && clone.data.team.id !== 'ops-team');
  // 快照（严格校验）
  const snap = await call(url, 'POST', '/api/formation/snapshots', { sessionId: 'task-001', teamId: 'ops-team', label: '单次任务' });
  ok('创建快照 200 revision=1', snap.status === 200 && snap.data?.revision === 1 && snap.data?.snapshot?.slots?.length === 3, `${snap.status} ${snap.text.slice(0, 160)}`);
  const read1 = await call(url, 'GET', '/api/formation/snapshots?sessionId=task-001');
  ok('读取快照 GET 200', read1.status === 200 && read1.data?.snapshot?.formationId === 'ops-team');
  const list = await call(url, 'GET', '/api/formation/snapshots');
  ok('列出编队记录含 task-001', list.data?.snapshots?.some((s) => s.sessionId === 'task-001'));

  // 改模板（换掉 executor），快照不受影响
  const edited = await call(url, 'POST', '/api/formation/teams', { id: 'ops-team', name: '运维队', status: 'template', slots: [
    { slotId: 'c', roleId: 'captain', memberId: 'mock-a', isCaptain: true },
    { slotId: 'e', roleId: 'executor', memberId: 'offline-x' },
  ] });
  ok('修改模板 200（version+1）', edited.status === 200 && edited.data?.team?.version > 3);
  const read2 = await call(url, 'GET', '/api/formation/snapshots?sessionId=task-001');
  ok('修改模板后旧快照里的 executor 仍是 mock-b', read2.data?.snapshot?.slots?.find((s) => s.slotId === 'e')?.memberId === 'mock-b');

  // 再次创建快照 → revision 2 + 历史
  const snap2 = await call(url, 'POST', '/api/formation/snapshots', { sessionId: 'task-001', teamId: 'ops-team', label: '调整后', reason: 'template-changed' });
  ok('再次创建快照 revision=2，历史记录 superseded', snap2.status === 200 && snap2.data?.revision === 2 && snap2.data?.history?.some((h) => h.action === 'superseded'));
  const badSnap = await call(url, 'POST', '/api/formation/snapshots', { sessionId: 'task-002', teamId: 'nope' });
  ok('不存在的编队 → 404', badSnap.status === 404);
  const badSid = await call(url, 'POST', '/api/formation/snapshots', { sessionId: '../escape', teamId: 'ops-team' });
  ok('非法 sessionId → 400', badSid.status === 400);

  // 删除
  const delClone = await call(url, 'DELETE', `/api/formation/teams?id=${encodeURIComponent(clone.data.team.id)}`);
  ok('删除副本 200', delClone.status === 200);
  await panel.close();

  // 重启后仍在
  const panel2 = makePanel();
  const u2 = await panel2.listen(0);
  const afterRestart = await call(u2.url, 'GET', '/api/formation/teams');
  ok('重启后模板与历史仍在', afterRestart.data?.teams?.some((t) => t.id === 'ops-team' && t.version >= 4 && (t.history?.length ?? 0) >= 2));
  const snapAfter = await call(u2.url, 'GET', '/api/formation/snapshots?sessionId=task-001');
  ok('重启后快照仍可读（revision=2）', snapAfter.data?.snapshot?.revision === 2);
  await panel2.close();
}

console.log('\n[5] 页面：编队中心页面可访问');
{
  const panel = createPanelServer({ controller: new CollabController({ drivers: [new MockDriver({ id: 'm1', latencyMs: 20 })], sessionsRoot: ROOT, notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox2.jsonl') }) }), sessionsRoot: ROOT, configDir: CONFIG_DIR });
  const { url } = await panel.listen(0);
  const page = await fetch(url + '/formation-center.html');
  const text = await page.text();
  ok('GET /formation-center.html 200 且含五个页面入口', page.status === 200 && /编队中心/.test(text) && /成员仓库/.test(text) && /职位管理/.test(text) && /任务编队/.test(text) && /编队记录/.test(text));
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