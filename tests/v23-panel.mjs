#!/usr/bin/env node
/**
 * V2.3 WP-07/08/09：面板集成、功能开关、HTTP 全链路、MCP 桥接、固定编队隔离
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createPanelServer } from '../src/panel/server.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { Notifier } from '../src/notify/channels.mjs';

let pass = 0; let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`  ✓ ${name}`); }
  else { fail += 1; failures.push(`${name}${detail ? ' :: ' + detail : ''}`); console.log(`  ✗ ${name}${detail ? ' :: ' + detail : ''}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const TMP = mkdtempSync(join(tmpdir(), 'v23-panel-'));

function jsonDriver(id, caps) {
  const d = new MockDriver({ id, latencyMs: 2, capabilities: caps });
  let seq = 0;
  d.assign = async (task) => ({ handleId: `h-${id}-${++seq}`, taskId: task.taskId, driverId: id, assignedAt: Date.now() });
  d.readResult = async (handle) => ({ status: 'done', message: JSON.stringify({ status: 'COMPLETED', summary: `${id} 已完成 ${handle.taskId}`, artifacts: [], evidence: { driver: id } }), elapsedMs: 2, artifactPath: null });
  return d;
}

console.log('\n[1] WP-07/09 功能开关默认关闭 + 旧接口与页面入口');
const dir = join(TMP, 'main'); mkdirSync(dir, { recursive: true });
const sessionsRoot = join(dir, 'sessions'); mkdirSync(sessionsRoot, { recursive: true });
const cfgPath = join(dir, 'v23.json');
const dynamicDir = join(sessionsRoot, '.formation', 'dynamic');
writeFileSync(cfgPath, JSON.stringify({ enabled: false }), 'utf8');
const teamsPath = join(dir, 'teams.json');
const rolesPath = join(dir, 'roles.json');
writeFileSync(teamsPath, JSON.stringify({ version: 1, teams: [{ id: 'basic-default', name: '基础编队（默认）', status: 'template', version: 1, slots: [] }] }), 'utf8');
writeFileSync(rolesPath, JSON.stringify({ version: 1, roles: [] }), 'utf8');
const teamsHash = sha(teamsPath); const rolesHash = sha(rolesPath);

const caps = { analysis: 0.9, 'file-write': 0.9, 'local-exec': 0.8 };
const drivers = [jsonDriver('a1', caps), jsonDriver('a2', caps), jsonDriver('a3', caps)];
const controller = new CollabController({
  drivers, sessionsRoot,
  notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(dir, 'outbox.jsonl') }),
});
const panel = createPanelServer({
  controller, sessionsRoot, configDir: dir,
  rolesPath, teamsPath, agentsPath: join(dir, 'agents.json'),
  enginePath: join(dir, 'tasks.json'), workflowsPath: join(dir, 'workflows.json'),
  workspaceRoot: dir, presetsPath: join(dir, 'presets.json'),
  v23ConfigPath: cfgPath, dynamicDir,
  driverSpecs: drivers.map((d) => ({ id: d.id, kind: 'mock', enabled: true, capabilities: d.capabilities })),
});
const { url } = await panel.listen(0);
const call = async (method, path, body) => {
  const res = await fetch(url + path, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
};

{
  const ov = await call('GET', '/api/formation/dynamic/overview');
  ok('默认关闭：overview 返回 enabled=false 且 snapshot=null（无伪造数据）', ov.status === 200 && ov.data?.enabled === false && ov.data?.snapshot === null && !ov.data?.requests);
  const blk = await call('POST', '/api/formation/dynamic/request-help', { parentTaskId: 'p1', requesterId: 'a1', requiredCapabilities: ['file-write'], taskDescription: '测试', expectedOutput: '结果' });
  ok('关闭时写接口 403 FEATURE_DISABLED', blk.status === 403 && blk.data?.code === 'FEATURE_DISABLED');
  const oldAgents = await call('GET', '/api/formation/agents');
  const oldTeams = await call('GET', '/api/formation/teams');
  ok('关闭开关时旧接口正常（agents/teams 200）', oldAgents.status === 200 && oldTeams.status === 200 && (oldAgents.data?.agents ?? []).length === 3);
  const page = await fetch(url + '/formation-center.html').then((r) => r.text());
  ok('Formation Center 页面含动态协作入口与真实状态渲染函数', page.includes('data-view="dynamic"') && page.includes('id="view-dynamic"') && page.includes('loadDynamic') && page.includes('renderDynAll'));
  ok('关闭时没有产生任何动态协作持久化文件', !existsSync(dynamicDir));
}

console.log('\n[2] WP-09 灰度启用（改配置文件热生效，无需重启）');
writeFileSync(cfgPath, JSON.stringify({ enabled: true, invitationPolicy: { autoAccept: false, autoAcceptRiskLevels: ['low'], forbiddenRiskLevels: [] }, policy: { maxCollaboratorsPerRequest: 1, maxCollaboratorsPerParent: 3, maxRecruitmentsPerParent: 3, maxDepth: 2, maxBudgetUnits: 20, defaultTtlMs: 600000 } }), 'utf8');
let inviteeId = '';
let formationId = '';
let requestId = '';
{
  const ov = await call('GET', '/api/formation/dynamic/overview');
  ok('enabled=true 后同一进程无需重启即生效', ov.status === 200 && ov.data?.enabled === true && Array.isArray(ov.data?.requests));
  const st = await call('GET', '/api/formation/dynamic/settings');
  ok('策略设置读取真实配置', st.status === 200 && st.data?.invitationPolicy?.autoAccept === false && st.data?.policy?.maxCollaboratorsPerParent === 3);
  const saved = await call('POST', '/api/formation/dynamic/settings', { invitationPolicy: { autoAccept: false, autoAcceptRiskLevels: ['low'], forbiddenRiskLevels: ['high'] }, policy: { maxCollaboratorsPerParent: 4 }, invitationTtlMs: 120000 });
  const file = JSON.parse(readFileSync(cfgPath, 'utf8'));
  ok('策略设置保存白名单字段且不篡改 enabled', saved.status === 200 && saved.data?.policy?.maxCollaboratorsPerParent === 4 && saved.data?.invitationPolicy?.forbiddenRiskLevels?.[0] === 'high' && file.enabled === true && saved.data?.invitationTtlMs === 120000);
  // 越界值被 clamp
  const clamp = await call('POST', '/api/formation/dynamic/settings', { policy: { maxDepth: 99, maxBudgetUnits: -5 }, invitationPolicy: { autoAcceptRiskLevels: ['low', 'bogus', '<script>'] } });
  ok('设置越界/非法风险等级被收敛，不写坏配置', clamp.status === 200 && clamp.data?.policy?.maxDepth === 3 && clamp.data?.invitationPolicy?.autoAcceptRiskLevels?.join(',') === 'low');
}

console.log('\n[3] WP-08 真实 HTTP 闭环：求助→匹配→邀请→接受→临时编队→子任务→回传→验收→结束');
{
  await call('POST', '/api/formation/dynamic/settings', { policy: { maxCollaboratorsPerParent: 4, maxBudgetUnits: 20 }, invitationPolicy: { autoAccept: false, forbiddenRiskLevels: ['high'] } });
  const rq = await call('POST', '/api/formation/dynamic/request-help', { parentTaskId: 'p-http', requesterId: 'a1', reason: 'MISSING_CAPABILITY', requiredCapabilities: ['file-write'], requiredTools: ['file-write'], taskDescription: 'HTTP 全链路验证', expectedOutput: '结构化结果' });
  ok('HTTP 求助：REQUESTED→MATCHING→INVITING，带候选与理由', rq.status === 200 && rq.data?.ok === true && rq.data?.request?.status === 'INVITING' && rq.data?.invitation?.status === 'PENDING' && rq.data?.candidates?.length >= 2 && rq.data?.candidates?.[0]?.reasons?.length > 0);
  requestId = rq.data?.request?.requestId;
  inviteeId = rq.data?.invitation?.inviteeId;
  ok('邀请只发给非请求者且为在线成员', inviteeId && inviteeId !== 'a1' && ["a2", "a3"].includes(inviteeId));
  const acc = await call('POST', '/api/formation/dynamic/respond-invitation', { invitationId: rq.data.invitation.invitationId, response: 'ACCEPT', by: inviteeId });
  formationId = acc.data?.formation?.formationId;
  ok('HTTP 接受邀请：临时编队 type=DYNAMIC 且 ACTIVE', acc.status === 200 && acc.data?.formation?.type === 'DYNAMIC' && acc.data?.formation?.status === 'ACTIVE' && acc.data?.request?.status === 'ACTIVE');
  let dispatchErr = null;
  // 越权工具：请求只授权 file-write，临时权限无 local-exec（成员虽有 local-exec 能力也应按服务端权限拒绝）
  const bad = await call('POST', '/api/formation/dynamic/dispatch-subtask', { formationId, assigneeId: inviteeId, objective: '越权执行', expectedOutput: 'x', allowedTools: ['local-exec'] });
  ok('HTTP 子任务权限不足 → 403 SUBTASK_PERMISSION_DENIED', bad.status === 403 && bad.data?.code === 'SUBTASK_PERMISSION_DENIED');
  const ovAfterBad = await call('GET', '/api/formation/dynamic/overview');
  ok('被拒子任务不消耗预算（used 仍为 0）', ovAfterBad.data?.formations?.find((f) => f.formationId === formationId)?.budget?.used === 0, JSON.stringify(ovAfterBad.data?.formations?.find((f) => f.formationId === formationId)?.budget));
  const sub = await call('POST', '/api/formation/dynamic/dispatch-subtask', { formationId, assigneeId: inviteeId, objective: 'HTTP 子任务', expectedOutput: 'JSON 结果', allowedTools: ['file-write'], idempotencyKey: 'http-dyn-1' });
  ok('HTTP 派发动态子任务成功并复用引擎任务', sub.status === 200 && sub.data?.subtask?.subtaskId?.startsWith('ds-') && sub.data?.subtask?.engineTaskId?.startsWith('ft-'), `${sub.status} ${JSON.stringify(sub.data)}`);
  const subId = sub.data?.subtask?.subtaskId;
  if (!subId) { await panel.close(); console.log(`\n=== v23-panel: ${pass} 通过, ${fail} 失败 ===\n失败项：\n${failures.join('\n')}`); process.exit(1); }
  const dup = await call('POST', '/api/formation/dynamic/dispatch-subtask', { formationId, assigneeId: inviteeId, objective: 'HTTP 子任务', expectedOutput: 'JSON 结果', allowedTools: ['file-write'], idempotencyKey: 'http-dyn-1' });
  ok('重复幂等键不重复执行', dup.status === 200 && dup.data?.deduplicated === true && dup.data?.subtask?.subtaskId === subId);
  let cur = null;
  for (let i = 0; i < 80; i++) {
    const s = await call('POST', '/api/formation/dynamic/sync-subtask', { subtaskId: subId });
    cur = s.data?.subtask;
    if (cur && cur.status === 'RESULT_RECEIVED') break;
    await sleep(60);
  }
  ok('HTTP 同步到真实结构化结果 RESULT_RECEIVED', cur?.status === 'RESULT_RECEIVED' && cur?.result?.status === 'COMPLETED', JSON.stringify({ status: cur?.status, result: cur?.result, err: cur?.error }));
  const self = await call('POST', '/api/formation/dynamic/verify-subtask', { subtaskId: subId, accepted: true, by: inviteeId });
  ok('执行者自审被拒 → 403 SELF_VERIFY_FORBIDDEN', self.status === 403 && self.data?.code === 'SELF_VERIFY_FORBIDDEN');
  const ver = await call('POST', '/api/formation/dynamic/verify-subtask', { subtaskId: subId, accepted: true, by: 'local-operator', evidence: 'HTTP 核对通过' });
  ok('HTTP 验收通过 → VERIFIED', ver.status === 200 && ver.data?.subtask?.status === 'VERIFIED');
  const done = await call('POST', '/api/formation/dynamic/complete', { requestId, by: 'local-operator', reason: '协作目标达成' });
  ok('HTTP 受控完成：请求/编队 COMPLETED 且临时授权已撤销', done.status === 200 && done.data?.request?.status === 'COMPLETED' && done.data?.formations?.[0]?.status === 'COMPLETED' && Boolean(done.data?.formations?.[0]?.members?.[0]?.revokedAt));
  const aud = await call('GET', '/api/formation/dynamic/audit?limit=100');
  const text = JSON.stringify(aud.data?.events ?? []);
  ok('HTTP 审计可读且包含形成/派发/验收/结束事件', aud.status === 200 && ['collab.formed', 'subtask.dispatched', 'subtask.verified', 'collab.end'].every((k) => text.includes(k)));
  const fixed = await call('GET', '/api/formation/teams');
  ok('固定编队 basic-default 未被动态编队污染', sha(teamsPath) === teamsHash && sha(rolesPath) === rolesHash && fixed.data?.teams?.some((t) => t.id === 'basic-default'));
}

console.log('\n[4] WP-08 异常矩阵（HTTP）：无候选/权限门禁/策略禁止/撤销失败/取消');
{
  const none = await call('POST', '/api/formation/dynamic/request-help', { parentTaskId: 'p-none', requesterId: 'a1', requiredCapabilities: ['code-review'], taskDescription: '无候选能力', expectedOutput: 'x' });
  ok('能力不匹配 → NO_CANDIDATE + 请求 FAILED', none.status === 200 && none.data?.ok === false && none.data?.code === 'NO_CANDIDATE' && none.data?.request?.status === 'FAILED');
  const parent = await call('POST', '/api/formation/engine/ask', { idempotencyKey: 'http-parent-nohelp', targetMemberId: 'a1', targetRoleId: 'executor', title: '父任务', prompt: '受权限限制的父任务', requiresApproval: true });
  const parentId = parent.data?.task?.taskId;
  const snap = parent.data?.task?.permissionSnapshot;
  const denied = await call('POST', '/api/formation/dynamic/request-help', { parentTaskId: parentId, requesterId: 'a1', requiredCapabilities: ['file-write'], taskDescription: '父任务不允许求助', expectedOutput: 'x' });
  ok('父任务 canCallAgents=false → 403 HELP_PERMISSION_DENIED（先确认父快照确实禁止）', snap?.permissions?.canCallAgents === false && denied.status === 403 && denied.data?.code === 'HELP_PERMISSION_DENIED', JSON.stringify({ snap: snap?.permissions, st: denied.status, d: denied.data }));
  // 请求者与父任务执行成员不一致
  const mismatch = await call('POST', '/api/formation/dynamic/request-help', { parentTaskId: parentId, requesterId: 'a2', requiredCapabilities: ['file-write'], taskDescription: '冒充请求者', expectedOutput: 'x' });
  ok('请求者不是父任务执行成员 → 403 REQUESTER_MISMATCH 或 HELP_PERMISSION_DENIED', [403].includes(mismatch.status) && ['REQUESTER_MISMATCH', 'HELP_PERMISSION_DENIED'].includes(mismatch.data?.code));
  // 策略禁止高风险
  const forbid = await call('POST', '/api/formation/dynamic/request-help', { parentTaskId: 'p-risk', requesterId: 'a1', requiredCapabilities: ['file-write'], requiredTools: ['deploy'], taskDescription: '高风险发布', expectedOutput: 'x' });
  ok('策略禁止高风险（无成员具备该工具）→ NO_CANDIDATE 或 POLICY_FORBIDDEN', forbid.status === 200 && forbid.data?.code === 'NO_CANDIDATE' || (forbid.status === 403 && forbid.data?.code === 'POLICY_FORBIDDEN'), JSON.stringify({ st: forbid.status, code: forbid.data?.code }));
  // 无候选邀请拒绝/超时路径已由 core 测试覆盖；这里验证再次求助幂等与取消
  const rq2 = await call('POST', '/api/formation/dynamic/request-help', { parentTaskId: 'p-cancel', requesterId: 'a1', requiredCapabilities: ['file-write'], taskDescription: '取消验证', expectedOutput: 'x' });
  const c = await call('POST', '/api/formation/dynamic/cancel', { requestId: rq2.data?.request?.requestId, reason: 'HTTP 用户取消' });
  ok('HTTP 取消邀请中的协作：请求 CANCELLED 且未响应邀请取消', c.status === 200 && c.data?.request?.status === 'CANCELLED' && c.data?.formations?.length === 0);
  const ov = await call('GET', '/api/formation/dynamic/overview');
  ok('总览返回与持久化一致的请求/编队/子任务', ov.status === 200 && ov.data?.requests?.length >= 3 && ov.data?.formations?.some((f) => f.formationId === formationId && f.status === 'COMPLETED'));
}

console.log('\n[5] WP-08 MCP 工具桥接 + 面板断开时如实报错');
async function mcpTalk(panelUrl, calls) {
  const child = spawn(process.execPath, ['src/mcp/mcp-server.mjs'], { cwd: process.cwd(), env: { ...process.env, AGENT_COLLAB_PANEL_URL: panelUrl }, stdio: ['pipe', 'pipe', 'pipe'] });
  const rl = createInterface({ input: child.stdout });
  const pending = new Map();
  rl.on('line', (line) => { try { const msg = JSON.parse(line); if (msg.id != null && pending.has(msg.id)) { const r = pending.get(msg.id); pending.delete(msg.id); r(msg); } } catch { /* ignore */ } });
  let id = 0;
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const msgId = ++id; pending.set(msgId, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: msgId, method, params: params ?? {} }) + '\n');
    setTimeout(() => { if (pending.has(msgId)) { pending.delete(msgId); reject(new Error('mcp timeout ' + method)); } }, 8000);
  });
  try {
    const out = [];
    for (const c of calls) out.push(await rpc(c.method, c.params));
    return out;
  } finally { try { child.kill(); } catch { /* ignore */ } }
}
{
  const [list, statusCall, helpCall] = await mcpTalk(url, [
    { method: 'tools/list' },
    { method: 'tools/call', params: { name: 'dynamic_status', arguments: { limit: 10 } } },
    { method: 'tools/call', params: { name: 'request_help', arguments: { parentTaskId: 'p-mcp', requesterId: 'a2', requiredCapabilities: ['file-write'], taskDescription: 'MCP 发起求助', expectedOutput: '结果' } } },
  ]);
  const tools = (list.result?.tools ?? []).map((t) => t.name);
  ok('MCP tools/list 含 V2.3 全部动态协作工具', ['request_help', 'dynamic_status', 'respond_invitation', 'dispatch_dynamic_subtask', 'verify_dynamic_subtask', 'cancel_dynamic_collab'].every((n) => tools.includes(n)), tools.join(','));
  const sd = JSON.parse(statusCall.result?.content?.[0]?.text ?? '{}');
  ok('MCP dynamic_status 透出真实 enabled/requests', statusCall.result?.isError === false && sd.enabled === true && Array.isArray(sd.requests));
  const sh = JSON.parse(helpCall.result?.content?.[0]?.text ?? '{}');
  ok('MCP request_help 经面板真实创建求助请求', helpCall.result?.isError === false && sh.ok === true && Boolean(sh.request?.requestId) && sh.request?.status === 'INVITING');
  const [down] = await mcpTalk('http://127.0.0.1:1', [{ method: 'tools/call', params: { name: 'dynamic_status', arguments: {} } }]);
  const dd = JSON.parse(down.result?.content?.[0]?.text ?? '{}');
  ok('MCP 面板断开时返回可读错误（PANEL_UNREACHABLE），不伪造在线数据', down.result?.isError === true && dd.error === 'PANEL_UNREACHABLE');
}

console.log('\n[6] WP-09 回滚验证：关闭开关后旧系统继续运行、动态接口恢复关闭');
{
  const raw = JSON.parse(readFileSync(cfgPath, 'utf8'));
  raw.enabled = false;
  writeFileSync(cfgPath, JSON.stringify(raw), 'utf8');
  const ov = await call('GET', '/api/formation/dynamic/overview');
  ok('关闭开关后 overview 立即恢复 enabled=false', ov.status === 200 && ov.data?.enabled === false && ov.data?.snapshot === null);
  const old = await call('GET', '/api/formation/agents');
  const teams = await call('GET', '/api/formation/teams');
  ok('关闭开关后旧固定编队链路仍正常', old.status === 200 && teams.status === 200 && (old.data?.agents ?? []).length === 3);
  const blk = await call('POST', '/api/formation/dynamic/request-help', { parentTaskId: 'p-after', requesterId: 'a1', requiredCapabilities: ['file-write'], taskDescription: 'x', expectedOutput: 'y' });
  ok('关闭后动态写接口重新拒绝 403 FEATURE_DISABLED', blk.status === 403 && blk.data?.code === 'FEATURE_DISABLED');
  ok('动态协作数据目录存在且为独立目录（未写 config/teams.json / roles.json / agents.json profiles）', existsSync(join(dynamicDir, 'requests.json')) && sha(teamsPath) === teamsHash && sha(rolesPath) === rolesHash);
}

await panel.close();
console.log(`\n=== v23-panel: ${pass} 通过, ${fail} 失败 ===`);
if (fail) console.log('失败项：\n' + failures.join('\n'));
try { rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(fail ? 1 : 0);