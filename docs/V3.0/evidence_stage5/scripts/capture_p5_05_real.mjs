import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const OUT = path.join(ROOT, 'docs', 'V3.0', 'evidence_stage5');
const REAL_DIR = path.join(OUT, 'p5_05_real_artifacts');
const PARENT_TASK_ID = 'ft-mxt51tp1-26251f';
const BASE = 'http://127.0.0.1:7788';
fs.mkdirSync(REAL_DIR, { recursive: true });

const redact = (v) => {
  if (typeof v === 'string') return v.replace(/[A-Za-z]:\\\\Users\\\\Lenovo/g, 'C:\\\\Users\\\\<redacted>').replace(/[A-Za-z]:\\Users\\Lenovo/g, 'C:\\Users\\<redacted>').replace(/[A-Za-z]:\/Users\/Lenovo/g, 'C:/Users/<redacted>');
  if (Array.isArray(v)) return v.map(redact);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redact(x)]));
  return v;
};
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const getJson = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.json();
};

const health = await getJson(`${BASE}/api/health`);
const overview = await getJson(`${BASE}/api/formation/dynamic/overview?parentTaskId=${encodeURIComponent(PARENT_TASK_ID)}&limit=20`);
const engine = await getJson(`${BASE}/api/formation/engine/tasks?limit=100`);
const tasks = (engine.tasks ?? []).filter((t) => t.traceId === PARENT_TASK_ID || t.taskId === PARENT_TASK_ID);
const taskIds = new Set(tasks.map((t) => t.taskId));

fs.writeFileSync(path.join(OUT, 'p5_05_real_overview.sanitized.json'), JSON.stringify(redact(overview), null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(OUT, 'p5_05_real_tasks.sanitized.json'), JSON.stringify(redact({ ok: engine.ok, capturedAt: new Date().toISOString(), tasks }), null, 2) + '\n', 'utf8');

const artifactPaths = new Set();
for (const t of tasks) for (const a of t.result?.artifacts ?? []) artifactPaths.add(a);
for (const s of overview.subtasks ?? []) for (const a of s.resultEnvelope?.artifacts ?? []) if (a.path) artifactPaths.add(a.path);
const artifacts = [];
for (const p of artifactPaths) {
  if (!fs.existsSync(p)) { artifacts.push({ basename: path.basename(p), exists: false, path: redact(p) }); continue; }
  const raw = fs.readFileSync(p, 'utf8');
  const safe = redact(raw);
  const target = path.join(REAL_DIR, path.basename(p));
  fs.writeFileSync(target, safe, 'utf8');
  const buf = Buffer.from(safe, 'utf8');
  artifacts.push({ basename: path.basename(p), exists: true, path: redact(p), bytes: buf.length, sha256: sha256(buf), originalBytes: Buffer.byteLength(raw, 'utf8'), originalSha256: sha256(Buffer.from(raw, 'utf8')) });
}

const req = overview.requests ?? [];
const forms = overview.formations ?? [];
const subs = overview.subtasks ?? [];
const invs = overview.invitations ?? [];
const parent = tasks.find((t) => t.taskId === PARENT_TASK_ID);
const reviewSub = subs.find((s) => s.subtaskId === 'ds-mxt567n8-e61370');
const reworkSub = subs.find((s) => s.subtaskId === 'ds-mxt535fy-f3513d');
const firstSub = subs.find((s) => s.subtaskId === 'ds-mxt52i3x-a63ce8');
const allMembers = new Set([parent?.targetMemberId, ...subs.map((s) => s.assigneeId), ...forms.flatMap((f) => (f.members ?? []).map((m) => m.memberId))].filter(Boolean));
const mockExecuted = tasks.some((t) => /^mock/i.test(t.targetMemberId ?? '')) || subs.some((s) => /^mock/i.test(s.assigneeId ?? ''));
const permissions = forms.flatMap((f) => (f.members ?? []).map((m) => ({ memberId: m.memberId, tempRole: m.tempRole, revokedAt: m.revokedAt ?? null, canWriteFiles: m.permissionSnapshot?.permissions?.canWriteFiles ?? null, canReviewOthers: m.permissionSnapshot?.permissions?.canReviewOthers ?? null })));
const checks = {
  parentSucceeded: parent?.status === 'succeeded' && parent?.targetMemberId === 'qwenwork-ui',
  threeDistinctRealMembers: allMembers.size === 3 && ['qwenwork-ui', 'doubao', 'workbuddy-ui'].every((m) => allMembers.has(m)),
  noMockExecuted: !mockExecuted,
  requestsCompleted: req.length === 2 && req.every((r) => r.status === 'COMPLETED'),
  formationsCompleted: forms.length === 2 && forms.every((f) => f.status === 'COMPLETED'),
  invitationsAccepted: invs.length === 2 && invs.every((i) => i.status === 'ACCEPTED' && i.delivery?.ok === true),
  reworkFlowClosed: firstSub?.status === 'REWORKED' && reworkSub?.status === 'VERIFIED' && reworkSub?.reworkOf === firstSub?.subtaskId && reworkSub?.verification?.accepted === true,
  independentReviewPassed: reviewSub?.status === 'VERIFIED' && reviewSub?.result?.evidence?.verdict === 'AGREE' && reviewSub?.result?.evidence?.reviewedSubtaskId === reworkSub?.subtaskId,
  permissionsRevoked: permissions.length > 0 && permissions.every((p) => Boolean(p.revokedAt)),
  traceUnified: tasks.length === 4 && tasks.every((t) => t.traceId === PARENT_TASK_ID),
  engineTasksAllSucceeded: tasks.length === 4 && tasks.every((t) => t.status === 'succeeded'),
  lockIdle: health?.lock?.busy === false,
  artifactsAllExist: artifacts.length >= 4 && artifacts.every((a) => a.exists),
};
const summary = {
  capturedAt: new Date().toISOString(),
  parentTaskId: PARENT_TASK_ID,
  panel: { pid: health.pid, at: health.at, lockBusy: health.lock?.busy },
  members: [...allMembers],
  requests: req.map((r) => ({ requestId: r.requestId, requesterId: r.requesterId, status: r.status, reason: r.reason, formationId: r.formationId, candidates: (r.candidates ?? []).map((c) => c.memberId), excludedMock: (r.excluded ?? []).filter((e) => /^mock/i.test(e.memberId)).map((e) => e.memberId) })),
  invitations: invs.map((i) => ({ invitationId: i.invitationId, inviteeId: i.inviteeId, status: i.status, respondedBy: i.respondedBy, delivery: { ok: i.delivery?.ok, channel: i.delivery?.channel } })),
  formations: forms.map((f) => ({ formationId: f.formationId, type: f.type, status: f.status, ownerId: f.ownerId, revokedAt: f.members?.map((m) => m.revokedAt ?? null) })),
  subtasks: subs.map((s) => ({ subtaskId: s.subtaskId, assigneeId: s.assigneeId, status: s.status, engineTaskId: s.engineTaskId, reworkOf: s.reworkOf ?? null, accepted: s.verification?.accepted ?? null, verdict: s.result?.evidence?.verdict ?? null })),
  engineTasks: tasks.map((t) => ({ taskId: t.taskId, targetMemberId: t.targetMemberId, status: t.status, traceId: t.traceId, attemptId: t.currentAttemptId, elapsedMs: t.result?.meta?.elapsedMs ?? null, formatValid: t.result?.meta?.formatValid ?? null })),
  permissions,
  artifacts,
  checks,
  allChecksPassed: Object.values(checks).every(Boolean),
};
fs.writeFileSync(path.join(OUT, 'p5_05_real_summary.json'), JSON.stringify(redact(summary), null, 2) + '\n', 'utf8');
console.log(JSON.stringify(redact({ allChecksPassed: summary.allChecksPassed, checks, members: summary.members, subtasks: summary.subtasks, artifacts: artifacts.map((a) => ({ basename: a.basename, bytes: a.bytes, sha256: a.sha256 })) }), null, 2));
process.exit(summary.allChecksPassed ? 0 : 1);