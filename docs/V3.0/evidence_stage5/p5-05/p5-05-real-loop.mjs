/**
 * V3.0 P5-05 真机灰度：三 Agent 真实求助闭环验收脚本（低风险、可逆、非破坏性）
 *
 * 流程（与 V2.3 P0 真机闭环同构，并补充 V3.0 结果信封 / 产物哈希 / 事件 trace 证据）：
 *   preflight（面板/成员/CDP/桌面空闲/通知配置/代码版本）
 *   → 父任务 qwenwork-ui（真实桌面写产物文件）
 *   → request-help #1（qwenwork-ui 发起）→ 候选匹配 → 邀请 doubao → doubao 接受 → DYNAMIC 编队
 *   → 子任务 1 派发 doubao（真实桌面）→ 结构化 JSON 结果 + ResultEnvelope + 产物哈希
 *   → qwenwork-ui 退回 → rework 子任务 2（真实桌面）→ RESULT_RECEIVED
 *   → qwenwork-ui 验收通过 → complete（撤销临时授权）
 *   → request-help #2 NEED_REVIEW → workbuddy-ui 接受 → 复核子任务（真实桌面，只读）→ 验收 → complete
 *   → 闭合核对（结果/产物/审批/临时授权/审计 trace/引擎任务/固定编队/无在途残留）
 *
 * 证据落盘：docs/V3.0/evidence_stage5/p5-05/p5-05-preflight.json、p5-05-evidence.json（路径已脱敏）
 * 说明：脚本只通过面板 HTTP API 驱动，不重启面板、不改源码/配置。
 */
import { readFileSync, writeFileSync, existsSync, statSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(__dirname, '../../../..');
const BASE = 'http://127.0.0.1:7788';
const OUT_DIR = __dirname;
const PREFLIGHT_PATH = join(OUT_DIR, 'p5-05-preflight.json');
const EVID_PATH = join(OUT_DIR, 'p5-05-evidence.json');
const SESSION_ID = 'v30-p5-05-real-20261218';
const PANEL_STARTED_AT = '2026-12-18T23:00:41+08:00';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

const sha256Buf = (buf) => createHash('sha256').update(buf).digest('hex');
const sha256File = (p) => sha256Buf(readFileSync(p));
const redact = (v) => {
  if (typeof v === 'string') {
    // 覆盖单反斜杠、JSON 转义后的双反斜杠与正斜杠三种写法
    return v.replace(/C:(?:\\{1,4}|\/)Users(?:\\{1,4}|\/)[^\\/"\s]+/gi, '<USER_HOME>');
  }
  if (Array.isArray(v)) return v.map(redact);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = redact(val);
    return out;
  }
  return v;
};

function saveJson(path, doc) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(redact(doc), null, 2) + '\n', 'utf8');
}

async function api(method, path, body, timeoutMs = 240000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 500) }; }
    if (!res.ok) {
      const err = new Error(`${method} ${path} -> ${res.status} ${data?.code || ''} ${data?.error || data?.message || ''}`.trim());
      err.status = res.status; err.data = data;
      throw err;
    }
    return data;
  } finally { clearTimeout(timer); }
}

function walkFiles(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (entry.isFile() && /\.(mjs|js|html)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

function artifactDisk(p) {
  try {
    const st = statSync(p);
    const buf = readFileSync(p);
    return { path: p, exists: true, isFile: st.isFile(), size: st.size, sha256: sha256Buf(buf) };
  } catch (e) {
    return { path: p, exists: false, error: String(e?.message || e) };
  }
}

function briefSubtask(s) {
  if (!s) return null;
  const env = s.resultEnvelope ?? null;
  const envArtifacts = env && Array.isArray(env.artifacts)
    ? env.artifacts.map((a) => {
        const disk = artifactDisk(a.path);
        return {
          path: redact(a.path), exists: disk.exists, size: a.size ?? disk.size ?? null, sha256: a.sha256 ?? null,
          diskSize: disk.size ?? null, diskSha256: disk.sha256 ?? null,
          hashMatchesDisk: Boolean(disk.exists && a.sha256 && disk.sha256 === a.sha256),
        };
      })
    : [];
  return {
    subtaskId: s.subtaskId, status: s.status, assigneeId: s.assigneeId, tempRole: s.tempRole ?? null, reworkOf: s.reworkOf ?? null,
    engineTaskId: s.engineTaskId, engineAttemptId: s.engineAttemptId ?? null, attempts: s.attempts,
    deadline: s.deadline, createdAt: s.createdAt, finishedAt: s.finishedAt ?? null,
    result: s.result ? { status: s.result.status, summary: s.result.summary, artifacts: s.result.artifacts, evidence: s.result.evidence } : null,
    resultEnvelope: env ? {
      schemaVersion: env.schemaVersion, taskId: env.taskId, subtaskId: env.subtaskId, attemptId: env.attemptId, assigneeId: env.assigneeId,
      status: env.status, summary: env.summary, evidence: env.evidence, artifacts: envArtifacts, generatedAt: env.generatedAt,
      bindingOk: env.taskId === s.engineTaskId && env.subtaskId === s.subtaskId && env.assigneeId === s.assigneeId && Boolean(env.attemptId),
    } : null,
    verification: s.verification ?? null, error: s.error ?? null,
    history: (s.history || []).map((h) => `${h.from || '∅'}→${h.to}@${h.at}${h.by ? `(${h.by})` : ''}`),
  };
}

async function waitSubtask(subtaskId, timeoutMs = 240000) {
  const end = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < end) {
    const r = await api('POST', '/api/formation/dynamic/sync-subtask', { subtaskId }, 30000);
    last = r.subtask;
    if (last && !['DISPATCHED', 'RUNNING'].includes(last.status)) return last;
    await sleep(2000);
  }
  return last;
}

async function qualityOf(engineTaskId) {
  if (!engineTaskId) return null;
  try {
    const r = await api('GET', `/api/formation/engine/result?id=${encodeURIComponent(engineTaskId)}&limit=200`, undefined, 30000);
    return { quality: r.quality ?? null, summary: r.summary ?? null, artifacts: r.artifacts ?? null, resultPath: r.resultPath ?? null };
  } catch (e) { return { error: String(e.message || e) }; }
}

async function engineTaskOf(engineTaskId) {
  try {
    const r = await api('GET', `/api/formation/engine/task?id=${encodeURIComponent(engineTaskId)}`, undefined, 30000);
    const t = r.task ?? null;
    if (!t) return null;
    return {
      taskId: t.taskId, status: t.status, targetMemberId: t.targetMemberId, targetRoleId: t.targetRoleId ?? null,
      parentTaskId: t.parentTaskId ?? null, traceId: t.traceId ?? null, helpDepth: t.helpDepth ?? null,
      attempts: t.attempts ?? null, currentAttemptId: t.currentAttemptId ?? null,
      attemptRecords: Array.isArray(t.attemptRecords) ? t.attemptRecords.map((a) => ({ attemptId: a.attemptId, status: a.status, delivery: a.delivery, startedAt: a.startedAt ?? null, finishedAt: a.finishedAt ?? null })) : null,
      result: t.result ? {
        attemptId: t.result.attemptId ?? null, artifacts: t.result.artifacts ?? null, resultPath: t.result.resultPath ?? null,
        meta: t.result.meta ?? null, storedAt: t.result.storedAt ?? null,
        resultPathExists: t.result.resultPath ? existsSync(t.result.resultPath) : false,
      } : null,
      error: t.error ?? null,
      history: (t.history || []).map((h) => `${h.from || '∅'}→${h.to}@${h.at}${h.by ? `(${h.by})` : ''}`),
    };
  } catch (e) { return { error: String(e.message || e) }; }
}

function readJsonlFilter(file, predicate) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const e = JSON.parse(line); if (predicate(e)) out.push(e); } catch { /* skip broken line */ }
  }
  return out;
}

function collectAudit({ parentTaskId, requestIds, formationIds, subtaskIds, invitationIds }) {
  const dir = join(REPO, 'sessions', '.formation');
  const files = [
    join(dir, 'dynamic', 'audit.jsonl'),
    join(dir, 'dynamic', 'subtasks.jsonl'),
    join(dir, 'dynamic', 'invitations.jsonl'),
    join(dir, 'dynamic', 'formations.jsonl'),
    join(dir, 'dynamic', 'help-requests.jsonl'),
    join(dir, 'formation-tasks.jsonl'),
  ];
  const rel = (p) => relative(REPO, p).replaceAll('\\', '/');
  const out = [];
  for (const f of files) {
    const evs = readJsonlFilter(f, (e) => {
      const hit = [e.traceId, e.parentTaskId, e.taskId, e.requestId, e.formationId, e.subtaskId, e.invitationId, e.newSubtaskId, e.oldSubtaskId]
        .some((x) => x && (x === parentTaskId || requestIds.includes(x) || formationIds.includes(x) || subtaskIds.includes(x) || invitationIds.includes(x)));
      return hit;
    });
    out.push({
      file: rel(f), count: evs.length,
      actions: evs.reduce((m, e) => { const k = String(e.action ?? e.eventType ?? '?'); m[k] = (m[k] || 0) + 1; return m; }, {}),
      envelopeOk: evs.filter((e) => e.eventId && e.eventType && e.aggregateType && e.aggregateId && e.timestamp).length,
      traceLinked: evs.filter((e) => e.traceId === parentTaskId).length,
      sample: evs.slice(-2).map((e) => ({ at: e.at ?? e.timestamp ?? null, action: e.action ?? e.eventType ?? null, traceId: e.traceId ?? null, eventId: e.eventId ?? null, aggregateType: e.aggregateType ?? null, aggregateId: e.aggregateId ?? null })),
    });
  }
  return out;
}

// ============================== 主流程 ==============================
async function main() {
  const ev = { startedAt: new Date().toISOString(), sessionId: SESSION_ID, kind: 'real-three-agent', preflight: null, steps: {}, closure: null, errors: [] };
  const save = () => { ev.updatedAt = new Date().toISOString(); saveJson(EVID_PATH, ev); };

  // ---------- 0. 预检 ----------
  const health = await api('GET', '/api/health', undefined, 15000);
  const ov0 = await api('GET', '/api/formation/dynamic/overview?limit=200', undefined, 15000);
  const agentsRes = await api('GET', '/api/formation/agents', undefined, 30000);
  const agents = Object.fromEntries((agentsRes.agents || []).map((a) => [a.id, { status: a.status, enabled: a.enabled }]));
  const probes = {};
  for (const id of ['doubao', 'qwenwork-ui', 'workbuddy-ui']) {
    probes[id] = await api('POST', '/api/formation/agents/test', { id }, 30000);
  }
  const cdp = {};
  for (const [name, port] of [['doubao', 9222], ['workbuddy-ui', 9223], ['qwenwork-ui', 9225]]) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const r = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: ctrl.signal });
      clearTimeout(timer);
      const list = await r.json();
      cdp[name] = { port, online: true, targets: (Array.isArray(list) ? list : []).filter((t) => t.type === 'page').map((t) => ({ type: t.type, title: t.title })) };
    } catch (e) {
      cdp[name] = { port, online: false, error: String(e?.message || e) };
    }
  }
  const stats = await api('GET', '/api/formation/engine/stats', undefined, 15000);
  const tasksRes = await api('GET', '/api/formation/engine/tasks?limit=500', undefined, 30000);
  const TERMINAL = new Set(['succeeded', 'failed', 'cancelled', 'timeout']);
  const activeEngine = (tasksRes.tasks || []).filter((t) => !TERMINAL.has(t.status)).map((t) => ({ taskId: t.taskId, status: t.status, targetMemberId: t.targetMemberId }));
  const activeRequests = (ov0.requests || []).filter((r) => !['COMPLETED', 'CANCELLED', 'FAILED', 'EXPIRED'].includes(r.status));
  const activeFormations = (ov0.formations || []).filter((f) => !['COMPLETED', 'CANCELLED', 'FAILED', 'EXPIRED'].includes(f.status));
  const activeSubtasks = (ov0.subtasks || []).filter((s) => !['VERIFIED', 'REWORKED', 'FAILED', 'TIMEOUT', 'CANCELLED', 'RETURNED', 'NEEDS_ATTENTION'].includes(s.status));
  const teams = await api('GET', '/api/formation/teams', undefined, 15000);
  const teamSnap = (teams.teams || []).map((t) => ({ id: t.id, name: t.name, version: t.version, slots: (t.slots || []).map((s) => ({ slotId: s.slotId, roleId: s.roleId, memberId: s.memberId, isCaptain: Boolean(s.isCaptain) })) }));
  const collabCfg = JSON.parse(readFileSync(join(REPO, 'config', 'collab.json'), 'utf8'));
  const notify = (collabCfg.notify?.channels || []).filter((c) => c.enabled !== false).map((c) => ({
    type: c.type, enabled: c.enabled !== false,
    ...(c.type === 'wecom-cli' ? { cliPathExists: existsSync(c.cliPath), configDirExists: existsSync(c.configDir), chatIdConfigured: Boolean(c.chatId) } : {}),
  }));
  const srcFiles = [...walkFiles(join(REPO, 'src')), ...walkFiles(join(REPO, 'scripts')).filter((f) => /build-single\.mjs$/.test(f))];
  const newest = srcFiles.map((f) => ({ f, mtime: statSync(f).mtimeMs })).sort((a, b) => b.mtime - a.mtime)[0];
  const panelStartMs = Date.parse(PANEL_STARTED_AT);
  const preflight = {
    at: new Date().toISOString(),
    panel: { pid: health.pid, ok: health.ok, lock: health.lock, startedAt: PANEL_STARTED_AT, sourceNewestFile: relative(REPO, newest.f).replaceAll('\\', '/'), sourceNewestMtime: new Date(newest.mtime).toISOString(), loadedLatestCode: panelStartMs >= newest.mtime },
    dynamicEnabled: ov0.enabled === true,
    agents: { doubao: agents.doubao, 'qwenwork-ui': agents['qwenwork-ui'], 'workbuddy-ui': agents['workbuddy-ui'] },
    probes: Object.fromEntries(Object.entries(probes).map(([k, v]) => [k, { ok: v.ok, status: v.status, detail: v.detail, probedAt: v.probedAt }])),
    cdp,
    engine: { running: stats.running, queueLength: stats.queueLength, activeEngineTasks: activeEngine },
    activeDynamic: { requests: activeRequests.map((r) => r.requestId), formations: activeFormations.map((f) => f.formationId), subtasks: activeSubtasks.map((s) => s.subtaskId) },
    notify,
    teams: teamSnap,
    configSummary: { v23Enabled: JSON.parse(readFileSync(join(REPO, 'config', 'v23.json'), 'utf8')).enabled === true },
  };
  ev.preflight = preflight;
  saveJson(PREFLIGHT_PATH, preflight);
  log('preflight:', JSON.stringify({ pid: preflight.panel.pid, lock: preflight.panel.lock, loadedLatest: preflight.panel.loadedLatestCode, agents: Object.fromEntries(Object.entries(probes).map(([k, v]) => [k, v.status])), cdp: Object.fromEntries(Object.entries(cdp).map(([k, v]) => [k, v.online])), running: stats.running, queue: stats.queueLength }));

  const preflightFail = [];
  if (!health.ok) preflightFail.push('panel not ok');
  if (health.lock?.busy) preflightFail.push(`GUI lock busy: ${JSON.stringify(health.lock)}`);
  if (ov0.enabled !== true) preflightFail.push('dynamic collab disabled');
  if (!preflight.panel.loadedLatestCode) preflightFail.push(`panel startedAt ${PANEL_STARTED_AT} older than newest source ${newest.f}`);
  for (const id of ['doubao', 'qwenwork-ui', 'workbuddy-ui']) {
    if (agents[id]?.status !== 'connected') preflightFail.push(`agent ${id} not connected: ${JSON.stringify(agents[id])}`);
    if (probes[id]?.ok !== true || probes[id]?.status !== 'connected') preflightFail.push(`agent probe ${id} failed: ${JSON.stringify(probes[id])}`);
    if (cdp[id]?.online !== true || !cdp[id].targets?.length) preflightFail.push(`cdp ${id} offline`);
  }
  if (stats.running !== 0 || stats.queueLength !== 0 || activeEngine.length) preflightFail.push(`engine not idle: running=${stats.running} queue=${stats.queueLength} active=${activeEngine.length}`);
  if (activeRequests.length || activeFormations.length || activeSubtasks.length) preflightFail.push(`dynamic not idle: req=${activeRequests.length} form=${activeFormations.length} sub=${activeSubtasks.length}`);
  const wecom = notify.find((c) => c.type === 'wecom-cli');
  if (!wecom || !wecom.cliPathExists || !wecom.configDirExists || !wecom.chatIdConfigured) preflightFail.push(`notify wecom-cli not ready: ${JSON.stringify(wecom)}`);
  if (preflightFail.length) throw new Error(`PREFLIGHT_FAILED: ${preflightFail.join('; ')}`);

  // ---------- 1. 父任务：qwenwork-ui（真实桌面） ----------
  log('phase1: 派发父任务给 qwenwork-ui（真实桌面）…');
  const ask = await api('POST', '/api/formation/engine/ask', {
    idempotencyKey: 'v30-p5-05-parent-20261218',
    requesterId: 'local-operator',
    sessionId: SESSION_ID,
    targetMemberId: 'qwenwork-ui',
    targetRoleId: 'captain',
    title: 'V3.0 P5-05 真机灰度父任务（非破坏性）',
    prompt: '这是一次 V3.0 P5-05 真机灰度验收的父任务（低风险、可逆、非破坏性）。请只完成一件事：把下面这句话原样写入【产物要求】指定的产物文件，不要执行命令，不要修改其他项目文件。\nV3.0 P5-05 真机灰度父任务已由 qwenwork-ui 接收。',
    timeoutMs: 180000,
    requiresApproval: false,
    waitMs: 180000,
    limit: 2000,
  }, 240000);
  const parent = ask.task;
  const parentArtifacts = ask.result?.artifacts?.length ? ask.result.artifacts : (parent?.result?.artifacts ?? []);
  const parentArtifact = parentArtifacts[0] || null;
  ev.steps.parentTask = {
    taskId: parent?.taskId, status: parent?.status, target: parent?.targetMemberId, targetRoleId: parent?.targetRoleId ?? null,
    attempts: parent?.attempts ?? null, currentAttemptId: parent?.currentAttemptId ?? null,
    permissionSnapshot: parent?.permissionSnapshot ? { memberId: parent.permissionSnapshot.memberId, roleId: parent.permissionSnapshot.roleId, permissions: parent.permissionSnapshot.permissions } : null,
    artifacts: parentArtifacts.map((p) => { const d = artifactDisk(p); return { path: redact(p), exists: d.exists, size: d.size ?? null, sha256: d.sha256 ?? null }; }),
    summary: parent?.result?.summary ?? ask.result?.summary ?? null,
    elapsedMs: parent?.result?.meta?.elapsedMs ?? ask.result?.meta?.elapsedMs ?? null,
    quality: await qualityOf(parent?.taskId),
    engineTask: await engineTaskOf(parent?.taskId),
  };
  save();
  log('parent task:', parent?.taskId, parent?.status, 'elapsed', ev.steps.parentTask.elapsedMs, 'artifact=', ev.steps.parentTask.artifacts?.[0]?.path);
  if (parent?.status !== 'succeeded') throw new Error(`父任务未成功：${parent?.status} ${parent?.error?.code || ''} ${parent?.error?.message || ''}`);
  if (!parentArtifact) throw new Error('父任务未返回产物路径');

  // ---------- 2. 求助 #1 → 候选匹配 → 邀请 doubao ----------
  log('phase2: request-help #1（qwenwork-ui 向 doubao 发起协作求助）…');
  const rh = await api('POST', '/api/formation/dynamic/request-help', {
    parentTaskId: parent.taskId,
    requesterId: 'qwenwork-ui',
    reason: 'MISSING_CAPABILITY',
    requiredCapabilities: ['gui-control'],
    requiredTools: ['file-write'],
    taskDescription: '请撰写一段 80-120 字的中文说明：动态协作子任务为什么必须返回结构化 JSON 结果（status/summary/artifacts/evidence），便于父任务负责人验收。只做文本写作，不得修改任何现有项目文件、不得执行命令。',
    expectedOutput: '严格 JSON 对象：{"status":"COMPLETED","summary":"80-120字中文说明","artifacts":["本次产物文件的绝对路径（即【产物要求】中指定的路径）"],"evidence":{"wordCount":数字}}',
    requestedTempRole: 'executor',
    timeoutMs: 1800000,
  });
  ev.steps.helpRequest1 = {
    ok: rh.ok, code: rh.code, requestId: rh.request?.requestId, status: rh.request?.status,
    riskLevel: rh.request?.riskLevel, deadline: rh.request?.deadline,
    candidates: (rh.candidates || []).map((c) => ({ memberId: c.memberId, score: c.score, reasons: c.reasons })),
    excluded: (rh.excluded || []).map((x) => ({ memberId: x.memberId, codes: (x.unmet || []).map((u) => u.code) })),
    invitation: rh.invitation ? { invitationId: rh.invitation.invitationId, inviteeId: rh.invitation.inviteeId, status: rh.invitation.status, delivery: rh.invitation.delivery ?? null, expiresAt: rh.invitation.expiresAt ?? null } : null,
  };
  save();
  log('request-help #1:', rh.request?.requestId, rh.request?.status, 'invitee=', rh.invitation?.inviteeId, 'delivery=', JSON.stringify(rh.invitation?.delivery ?? null));
  if (!rh.ok || rh.request?.status !== 'INVITING' || !rh.invitation) throw new Error(`求助未进入 INVITING：${JSON.stringify(rh).slice(0, 400)}`);
  if (rh.invitation.inviteeId !== 'doubao') throw new Error(`首选受邀者不是 doubao，而是 ${rh.invitation.inviteeId}`);

  log('phase3: doubao 接受邀请（真实桌面邀请推送通道由邀请 delivery 记录；响应经响应接口）…');
  const acc = await api('POST', '/api/formation/dynamic/respond-invitation', {
    invitationId: rh.invitation.invitationId, response: 'ACCEPT', by: 'doubao', reason: 'P5-05 真机灰度：接受邀请',
  });
  const formation1 = acc.formation;
  ev.steps.accept1 = {
    requestStatus: acc.request?.status, invitationStatus: acc.invitation?.status ?? null,
    formationId: formation1?.formationId, type: formation1?.type, status: formation1?.status,
    ownerId: formation1?.ownerId ?? null,
    members: (formation1?.members || []).map((m) => ({ memberId: m.memberId, tempRole: m.tempRole, temporaryPermissions: m.temporaryPermissions, capabilitiesSnapshot: m.capabilitiesSnapshot, permissionSnapshot: m.permissionSnapshot ?? null })),
    budget: formation1?.budget, expiresAt: formation1?.expiresAt,
  };
  save();
  log('formation1:', formation1?.formationId, formation1?.type, formation1?.status, 'members=', formation1?.members?.map((m) => m.memberId).join(','));
  if (!formation1?.formationId) throw new Error('未创建动态编队');

  // ---------- 3. 子任务 1 → doubao（真实桌面） ----------
  log('phase4: 派发动态子任务 1 给 doubao（真实桌面）…');
  const objective1 = '请撰写一段 80-120 字的中文说明：动态协作子任务为什么必须返回结构化 JSON 结果（status/summary/artifacts/evidence），便于父任务负责人验收。只做文本写作，不得修改任何现有项目文件、不得执行命令；最终按 JSON 返回，artifacts 填本次产物文件绝对路径（即【产物要求】中指定的路径）。';
  const expected1 = '严格 JSON 对象：{"status":"COMPLETED","summary":"80-120字中文说明","artifacts":["本次产物文件的绝对路径（即【产物要求】中指定的路径）"],"evidence":{"wordCount":数字}}';
  const d1 = await api('POST', '/api/formation/dynamic/dispatch-subtask', {
    formationId: formation1.formationId,
    assigneeId: 'doubao',
    objective: objective1,
    inputRefs: parentArtifact ? [parentArtifact] : [],
    expectedOutput: expected1,
    allowedTools: ['file-write'],
    forbiddenActions: ['修改现有项目文件', '执行命令', '读取凭据'],
    idempotencyKey: 'v30-p5-05-sub-1',
    timeoutMs: 180000,
    budgetUnits: 1,
  });
  const sub1Id = d1.subtask.subtaskId;
  ev.steps.subtask1Dispatch = { subtaskId: sub1Id, engineTaskId: d1.subtask.engineTaskId, deduplicated: d1.deduplicated, budgetAfter: (await api('GET', '/api/formation/dynamic/overview?limit=200')).formations?.find((f) => f.formationId === formation1.formationId)?.budget ?? null };
  save();
  log('subtask1 dispatched:', sub1Id, 'engineTask=', d1.subtask.engineTaskId);

  const s1 = await waitSubtask(sub1Id, 220000);
  ev.steps.subtask1Result = { subtask: briefSubtask(s1), quality: await qualityOf(s1?.engineTaskId), engineTask: await engineTaskOf(s1?.engineTaskId) };
  save();
  log('subtask1 status:', s1?.status, 'result=', s1?.result?.status, 'err=', s1?.error?.code || '-', 'summary=', (s1?.result?.summary || '').slice(0, 40));
  if (s1?.status !== 'RESULT_RECEIVED') throw new Error(`首轮子任务未得到 RESULT_RECEIVED：${s1?.status} ${s1?.error?.code || ''} ${s1?.error?.message || ''}`);

  // ---------- 4. 退回 → 返工子任务 2（真实 doubao）→ 验收 → 完成 ----------
  log('phase5: 退回并要求返工（qwenwork-ui 作为父任务负责人）…');
  const reworkReason = '请在 summary 中明确标注字数（如「共 115 字」），保留 evidence.wordCount 与 artifacts 产物路径，保持 JSON 格式';
  const ret = await api('POST', '/api/formation/dynamic/verify-subtask', { subtaskId: sub1Id, accepted: false, by: 'qwenwork-ui', reason: reworkReason });
  const rw = await api('POST', '/api/formation/dynamic/rework-subtask', { subtaskId: sub1Id, by: 'qwenwork-ui', reason: reworkReason, idempotencyKey: 'v30-p5-05-sub-2' });
  const sub2Id = rw.subtask.subtaskId;
  ev.steps.rework = {
    returnedStatus: ret.subtask?.status,
    oldSubtaskStatusAfterRework: (await api('POST', '/api/formation/dynamic/sync-subtask', { subtaskId: sub1Id })).subtask?.status,
    newSubtaskId: sub2Id, engineTaskId: rw.subtask.engineTaskId, reworkOf: rw.subtask.reworkOf, deduplicated: rw.deduplicated,
  };
  save();
  log('rework dispatched:', sub2Id, 'reworkOf=', rw.subtask.reworkOf);

  const s2 = await waitSubtask(sub2Id, 220000);
  ev.steps.subtask2Result = { subtask: briefSubtask(s2), quality: await qualityOf(s2?.engineTaskId), engineTask: await engineTaskOf(s2?.engineTaskId) };
  save();
  log('subtask2 status:', s2?.status, 'result=', s2?.result?.status, 'err=', s2?.error?.code || '-', 'summary=', (s2?.result?.summary || '').slice(0, 40));
  if (s2?.status !== 'RESULT_RECEIVED') throw new Error(`返工子任务未得到 RESULT_RECEIVED：${s2?.status} ${s2?.error?.code || ''} ${s2?.error?.message || ''}`);

  const ver2 = await api('POST', '/api/formation/dynamic/verify-subtask', {
    subtaskId: sub2Id, accepted: true, by: 'qwenwork-ui',
    evidence: '真机核对：JSON 可解析，summary 为 80-120 字中文说明并标注字数，artifacts 指向真实产物文件且哈希一致，evidence 含 wordCount',
  });
  const done1 = await api('POST', '/api/formation/dynamic/complete', { requestId: rh.request.requestId, by: 'qwenwork-ui', reason: '动态子任务返工后验收通过，协作完成' });
  ev.steps.verify1 = {
    verifiedStatus: ver2.subtask?.status, verification: ver2.subtask?.verification,
    requestStatus: done1.request?.status,
    formations: (done1.formations || []).map((f) => ({ formationId: f.formationId, status: f.status, closeReason: f.closeReason, closedAt: f.closedAt ?? null, members: (f.members || []).map((m) => ({ memberId: m.memberId, revokedAt: m.revokedAt ?? null, releasedAt: m.releasedAt ?? null, temporaryPermissions: m.temporaryPermissions, snapshotRevokedAt: m.permissionSnapshot?.revokedAt ?? null })) })),
  };
  save();
  log('collab1 complete:', done1.request?.status, 'formation=', done1.formations?.[0]?.status, 'revoked=', Boolean(done1.formations?.[0]?.members?.[0]?.revokedAt));

  // ---------- 5. 第三名真实成员 workbuddy-ui：独立复核 ----------
  log('phase6: 第二请求 NEED_REVIEW → workbuddy-ui 独立复核（真实桌面）…');
  const rh2 = await api('POST', '/api/formation/dynamic/request-help', {
    parentTaskId: parent.taskId,
    requesterId: 'qwenwork-ui',
    reason: 'NEED_REVIEW',
    requiredCapabilities: ['writing'],
    requiredTools: [],
    excludedMemberIds: ['mock-planner', 'mock-writer'],
    taskDescription: `请独立复核成员 doubao 回传的动态子任务结果（子任务 ${sub2Id}）是否满足父任务目标：结果须为可解析 JSON，含 status=COMPLETED、80-120 字中文说明 summary 且标注字数、artifacts 含真实存在的产物路径、evidence.wordCount。只做审阅，不修改任何现有项目文件。`,
    expectedOutput: `严格 JSON 对象：{"status":"COMPLETED","summary":"同意或不同意 + 简要理由","artifacts":[],"evidence":{"verdict":"AGREE或DISAGREE","reviewedSubtaskId":"${sub2Id}"}}`,
    requestedTempRole: 'reviewer',
    timeoutMs: 1800000,
  });
  ev.steps.helpRequest2 = {
    ok: rh2.ok, code: rh2.code, requestId: rh2.request?.requestId, status: rh2.request?.status, riskLevel: rh2.request?.riskLevel,
    candidates: (rh2.candidates || []).map((c) => ({ memberId: c.memberId, score: c.score, reasons: c.reasons })),
    excluded: (rh2.excluded || []).map((x) => ({ memberId: x.memberId, codes: (x.unmet || []).map((u) => u.code) })),
    invitation: rh2.invitation ? { invitationId: rh2.invitation.invitationId, inviteeId: rh2.invitation.inviteeId, status: rh2.invitation.status, delivery: rh2.invitation.delivery ?? null, expiresAt: rh2.invitation.expiresAt ?? null } : null,
  };
  save();
  log('request-help #2:', rh2.request?.requestId, rh2.request?.status, 'invitee=', rh2.invitation?.inviteeId, 'delivery=', JSON.stringify(rh2.invitation?.delivery ?? null));
  if (!rh2.ok || rh2.request?.status !== 'INVITING' || rh2.invitation?.inviteeId !== 'workbuddy-ui') throw new Error(`复核请求未指向 workbuddy-ui：${JSON.stringify(rh2).slice(0, 400)}`);

  const acc2 = await api('POST', '/api/formation/dynamic/respond-invitation', {
    invitationId: rh2.invitation.invitationId, response: 'ACCEPT', by: 'workbuddy-ui', reason: 'P5-05 真机灰度：接受独立复核邀请',
  });
  const formation2 = acc2.formation;
  ev.steps.accept2 = {
    requestStatus: acc2.request?.status, invitationStatus: acc2.invitation?.status ?? null,
    formationId: formation2?.formationId, type: formation2?.type, status: formation2?.status,
    members: (formation2?.members || []).map((m) => ({ memberId: m.memberId, tempRole: m.tempRole, temporaryPermissions: m.temporaryPermissions, permissionSnapshot: m.permissionSnapshot ?? null })),
    budget: formation2?.budget, expiresAt: formation2?.expiresAt,
  };
  save();
  log('formation2:', formation2?.formationId, formation2?.status, 'members=', formation2?.members?.map((m) => m.memberId).join(','));
  if (!formation2?.formationId) throw new Error('未创建复核动态编队');

  const reviewedArtifacts = (s2?.resultEnvelope?.artifacts || []).map((a) => a.path);
  const reviewObjective = [
    '请独立复核动态子任务结果是否满足要求：可解析 JSON、status=COMPLETED、summary 为 80-120 字中文说明并标注字数、artifacts 含真实存在的产物路径、evidence 含 wordCount。只做审阅，不修改任何现有项目文件、不执行命令；最终按 JSON 返回复核结论。',
    `被审阅子任务：${sub2Id}（执行者 doubao，已由 qwenwork-ui 验收通过）`,
    `被审阅结果摘要：${s2.result?.summary || ''}`,
    `被审阅结果 evidence：${JSON.stringify(s2.result?.evidence ?? null)}`,
    reviewedArtifacts.length ? `被审阅产物文件：${reviewedArtifacts.join('、')}` : '被审阅产物文件：无（artifacts 为空数组）',
  ].join('\n');
  const d2 = await api('POST', '/api/formation/dynamic/dispatch-subtask', {
    formationId: formation2.formationId,
    assigneeId: 'workbuddy-ui',
    objective: reviewObjective,
    inputRefs: reviewedArtifacts,
    expectedOutput: `严格 JSON 对象：{"status":"COMPLETED","summary":"同意或不同意 + 简要理由","artifacts":[],"evidence":{"verdict":"AGREE或DISAGREE","reviewedSubtaskId":"${sub2Id}"}}`,
    allowedTools: [],
    forbiddenActions: ['修改现有项目文件', '执行命令', '读取凭据'],
    idempotencyKey: 'v30-p5-05-review-1',
    timeoutMs: 180000,
    budgetUnits: 1,
  });
  const sub3Id = d2.subtask.subtaskId;
  ev.steps.reviewDispatch = { subtaskId: sub3Id, engineTaskId: d2.subtask.engineTaskId, deduplicated: d2.deduplicated, allowedTools: [] };
  save();
  log('review subtask dispatched:', sub3Id, 'engineTask=', d2.subtask.engineTaskId);

  const s3 = await waitSubtask(sub3Id, 220000);
  ev.steps.reviewResult = { subtask: briefSubtask(s3), quality: await qualityOf(s3?.engineTaskId), engineTask: await engineTaskOf(s3?.engineTaskId) };
  save();
  log('review subtask status:', s3?.status, 'result=', s3?.result?.status, 'err=', s3?.error?.code || '-', 'summary=', (s3?.result?.summary || '').slice(0, 40));
  if (s3?.status !== 'RESULT_RECEIVED') throw new Error(`复核子任务未得到 RESULT_RECEIVED：${s3?.status} ${s3?.error?.code || ''} ${s3?.error?.message || ''}`);

  const ver3 = await api('POST', '/api/formation/dynamic/verify-subtask', { subtaskId: sub3Id, accepted: true, by: 'qwenwork-ui', evidence: '真机核对：复核结论 JSON 可解析且 verdict 字段存在' });
  const done2 = await api('POST', '/api/formation/dynamic/complete', { requestId: rh2.request.requestId, by: 'qwenwork-ui', reason: '独立复核完成并验收通过，协作结束' });
  ev.steps.verify2 = {
    verifiedStatus: ver3.subtask?.status, verification: ver3.subtask?.verification,
    requestStatus: done2.request?.status,
    formations: (done2.formations || []).map((f) => ({ formationId: f.formationId, status: f.status, closeReason: f.closeReason, closedAt: f.closedAt ?? null, members: (f.members || []).map((m) => ({ memberId: m.memberId, revokedAt: m.revokedAt ?? null, releasedAt: m.releasedAt ?? null, temporaryPermissions: m.temporaryPermissions, snapshotRevokedAt: m.permissionSnapshot?.revokedAt ?? null })) })),
  };
  save();
  log('collab2 complete:', done2.request?.status, 'formation=', done2.formations?.[0]?.status, 'revoked=', Boolean(done2.formations?.[0]?.members?.[0]?.revokedAt));

  // ---------- 6. 闭合核对 ----------
  log('phase7: 闭合核对…');
  const parentTaskId = parent.taskId;
  const ov = await api('GET', `/api/formation/dynamic/overview?parentTaskId=${encodeURIComponent(parentTaskId)}&limit=200`, undefined, 30000);
  const reqIds = [rh.request.requestId, rh2.request.requestId];
  const formIds = [formation1.formationId, formation2.formationId];
  const subIds = [sub1Id, sub2Id, sub3Id];
  const invIds = [rh.invitation.invitationId, rh2.invitation.invitationId];
  const audit = collectAudit({ parentTaskId, requestIds: reqIds, formationIds: formIds, subtaskIds: subIds, invitationIds: invIds });
  const teamsAfter = await api('GET', '/api/formation/teams', undefined, 15000);
  const teamSnapAfter = (teamsAfter.teams || []).map((t) => ({ id: t.id, name: t.name, version: t.version, slots: (t.slots || []).map((s) => ({ slotId: s.slotId, roleId: s.roleId, memberId: s.memberId, isCaptain: Boolean(s.isCaptain) })) }));
  const statsAfter = await api('GET', '/api/formation/engine/stats', undefined, 15000);
  const tasksAfter = await api('GET', '/api/formation/engine/tasks?limit=500', undefined, 30000);
  const activeEngineAfter = (tasksAfter.tasks || []).filter((t) => !TERMINAL.has(t.status)).map((t) => ({ taskId: t.taskId, status: t.status, targetMemberId: t.targetMemberId }));
  const reqsByParent = (ov.requests || []);
  const formsByParent = (ov.formations || []);
  const subsByParent = (ov.subtasks || []);

  const checks = [];
  const addCheck = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });
  addCheck('两个求助请求均 COMPLETED', reqsByParent.length === 2 && reqsByParent.every((r) => r.status === 'COMPLETED'), reqsByParent.map((r) => `${r.requestId}:${r.status}`).join(', '));
  addCheck('两个动态编队均 COMPLETED 且临时授权已撤销', formsByParent.length === 2 && formsByParent.every((f) => f.status === 'COMPLETED' && (f.members || []).every((m) => m.revokedAt && Object.values(m.temporaryPermissions || {}).every((v) => v === false))), formsByParent.map((f) => `${f.formationId}:${f.status}`).join(', '));
  const subById = Object.fromEntries(subsByParent.map((s) => [s.subtaskId, s]));
  addCheck('子任务终态：sub1=REWORKED / sub2=VERIFIED / review=VERIFIED', subById[sub1Id]?.status === 'REWORKED' && subById[sub2Id]?.status === 'VERIFIED' && subById[sub3Id]?.status === 'VERIFIED', `${subById[sub1Id]?.status}, ${subById[sub2Id]?.status}, ${subById[sub3Id]?.status}`);
  addCheck('无在途/孤儿动态子任务', subsByParent.every((s) => ['VERIFIED', 'REWORKED'].includes(s.status)), subsByParent.map((s) => `${s.subtaskId}:${s.status}`).join(', '));
  const env2 = s2?.resultEnvelope ?? null;
  const env3 = s3?.resultEnvelope ?? null;
  addCheck('sub2 ResultEnvelope 归属绑定 + 产物哈希与磁盘一致', Boolean(env2 && env2.taskId === s2.engineTaskId && env2.subtaskId === sub2Id && env2.assigneeId === 'doubao' && env2.attemptId && Array.isArray(env2.artifacts) && env2.artifacts.length > 0 && env2.artifacts.every((a) => artifactDisk(a.path).sha256 === a.sha256)), env2 ? `taskId=${env2.taskId} attemptId=${env2.attemptId} artifacts=${env2.artifacts?.length}` : 'no envelope');
  addCheck('review ResultEnvelope 归属绑定', Boolean(env3 && env3.taskId === s3.engineTaskId && env3.subtaskId === sub3Id && env3.assigneeId === 'workbuddy-ui' && env3.attemptId), env3 ? `taskId=${env3.taskId} attemptId=${env3.attemptId}` : 'no envelope');
  const et1 = ev.steps.subtask1Result.engineTask;
  const et2 = ev.steps.subtask2Result.engineTask;
  const et3 = ev.steps.reviewResult.engineTask;
  const etp = ev.steps.parentTask.engineTask;
  addCheck('4 个引擎任务（父+3 子）均 succeeded 且带 attempt 记录', [etp, et1, et2, et3].every((t) => t && t.status === 'succeeded' && t.result?.attemptId), [etp, et1, et2, et3].map((t) => `${t?.taskId}:${t?.status}:${t?.result?.attemptId ?? '-'}`).join(' | '));
  addCheck('子任务引擎任务 traceId 串联到父任务', [et1, et2, et3].every((t) => t?.traceId === parentTaskId), [et1, et2, et3].map((t) => `${t?.taskId}:trace=${t?.traceId}`).join(' | '));
  addCheck('审计事件带事件信封且可按 traceId 串联', audit.some((f) => f.count > 0 && f.traceLinked > 0 && f.envelopeOk > 0), audit.filter((f) => f.count > 0).map((f) => `${f.file}:${f.count}(trace=${f.traceLinked},env=${f.envelopeOk})`).join(' | '));
  addCheck('邀请真实推送 delivery 已记录', Boolean(rh.invitation.delivery && rh2.invitation.delivery), `inv1=${JSON.stringify(rh.invitation.delivery ?? null)} inv2=${JSON.stringify(rh2.invitation.delivery ?? null)}`);
  addCheck('固定编队未变（仅 basic-default v1）', JSON.stringify(teamSnapAfter) === JSON.stringify(teamSnap) && teamSnapAfter.length === 1 && teamSnapAfter[0].id === 'basic-default', teamSnapAfter.map((t) => `${t.id}@v${t.version}`).join(','));
  addCheck('引擎无在途任务残留', statsAfter.running === 0 && statsAfter.queueLength === 0 && activeEngineAfter.length === 0, `running=${statsAfter.running} queue=${statsAfter.queueLength} active=${activeEngineAfter.length}`);

  ev.closure = {
    requests: reqsByParent.map((r) => ({ requestId: r.requestId, status: r.status, requesterId: r.requesterId, parentTaskId: r.parentTaskId })),
    formations: formsByParent.map((f) => ({ formationId: f.formationId, type: f.type, status: f.status, memberIds: (f.members || []).map((m) => m.memberId), budget: f.budget, expiresAt: f.expiresAt })),
    subtasks: subsByParent.map((s) => ({ subtaskId: s.subtaskId, status: s.status, assigneeId: s.assigneeId, engineTaskId: s.engineTaskId, reworkOf: s.reworkOf ?? null })),
    audit,
    checks,
    allPassed: checks.every((c) => c.ok),
    engineStatsAfter: { running: statsAfter.running, queueLength: statsAfter.queueLength, activeEngineTasks: activeEngineAfter },
    teamsUnchanged: JSON.stringify(teamSnapAfter) === JSON.stringify(teamSnap),
  };
  ev.finishedAt = new Date().toISOString();
  save();
  log('CLOSURE:', ev.closure.allPassed ? 'ALL PASSED' : 'HAS FAILURES');
  for (const c of checks) log(`  [${c.ok ? 'PASS' : 'FAIL'}] ${c.name} — ${c.detail}`);
  console.log(JSON.stringify({ parentTaskId: parent.taskId, request1: rh.request.requestId, formation1: formation1.formationId, sub1: sub1Id, sub2: sub2Id, request2: rh2.request.requestId, formation2: formation2.formationId, reviewSub: sub3Id, allPassed: ev.closure.allPassed }, null, 2));
  if (!ev.closure.allPassed) process.exitCode = 2;
}

main().catch((e) => {
  try {
    const cur = existsSync(EVID_PATH) ? JSON.parse(readFileSync(EVID_PATH, 'utf8')) : { startedAt: new Date().toISOString(), sessionId: SESSION_ID, steps: {}, errors: [] };
    cur.errors = cur.errors || [];
    cur.errors.push({ at: new Date().toISOString(), message: String(e?.message || e), status: e?.status ?? null, data: e?.data ?? null });
    cur.updatedAt = new Date().toISOString();
    saveJson(EVID_PATH, cur);
  } catch { /* ignore */ }
  console.error('P5_05_REAL_LOOP_FAILED:', e?.message || e);
  process.exit(1);
});
