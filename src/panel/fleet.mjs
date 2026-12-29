/**
 * 编队视图：把各会话账本读成「谁在什么时候干了什么」。
 *
 * 只读，不派单、不改账本。
 * 数据源只有两处：sessions/<sessionId>/ledger.jsonl（权威）与 meta.json（标题）。
 * 不读 results.json：那是会话末尾一次性覆盖的投影，中途看不到进度。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { driverLabel } from '../shared/driverMeta.mjs';

/** 成员显示名。配置里没有的 driver 原样显示 id，不猜中文名。 */
function sanitizeFleetText(raw, maxLen = 140) {
  if (raw == null) return null;
  let text = String(raw).trim();
  if (!text) return null;
  text = text
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/gi, '[REDACTED]')
    .replace(/\b(api[_-]?key|token|secret|password)\s*[:=]\s*['"]?[^\s'",;}{]+/gi, '$1=[REDACTED]')
    .replace(/(?<![A-Za-z0-9_])[A-Za-z]:(?:\\|\/(?!\/))[^\s"'`<>|;]+/g, '[路径已脱敏]')
    .replace(/\/(?:Users|home|tmp|var|etc|opt)\/[^\s"'`<>|;]+/g, '[路径已脱敏]');
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
}

const DRIVER_LABELS = {
  doubao: '豆包',
  'workbuddy-ui': 'WorkBuddy',
  'qwenwork-ui': '千问办公',
  dsh: 'DSH',
  manual: '本人',
  'mock-planner': 'x1',
  'mock-writer': 'x2',
};

const TERMINAL = {
  'task.verified': (e) => (e.ok === false ? 'rejected' : 'done'),
  'task.failed': () => 'failed',
  'task.blocked': () => 'blocked',
  'task.assign-failed': () => 'failed',
  'task.skipped': () => 'skipped',
  'task.pending-approval': () => 'pending',
  'task.unrouted': () => 'unrouted',
  'task.unroutable': () => 'unrouted',
};

/**
 * 读最近若干会话的账本。
 *
 * 会话目录名以时间戳开头（20261207113156924-...），字典序即时间序，
 * 所以直接切尾部，不 stat 每个目录——156 个目录全 stat 会拖慢这个接口。
 */
export function readFleet(sessionsRoot, { limit = 80, labelOf = null } = {}) {
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 300) : 80;
  let names = [];
  try {
    names = readdirSync(sessionsRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== 'rooms')
      .map((d) => d.name)
      .sort();
  } catch {
    return { ok: true, from: null, to: null, sessions: [], lanes: [], tasks: [], counted: 0 };
  }
  const picked = names.slice(-safeLimit);
  const sessions = [];
  const tasks = [];
  const skipped = { noLedger: 0, badLines: 0 };

  for (const sessionId of picked) {
    const dir = join(sessionsRoot, sessionId);
    const ledgerPath = join(dir, 'ledger.jsonl');
    if (!existsSync(ledgerPath)) {
      skipped.noLedger += 1;
      continue;
    }
    let label = sessionId;
    try {
      const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
      label = String(meta.objective ?? meta.label ?? sessionId).trim() || sessionId;
    } catch {
      // meta 缺失不影响泳道图：标题退化成会话 id
    }
    let raw = '';
    try {
      raw = readFileSync(ledgerPath, 'utf8');
    } catch {
      skipped.noLedger += 1;
      continue;
    }
    const sessionStart = parseDirTime(sessionId);
    const byTask = new Map();
    let firstAt = null;
    let lastAt = null;

    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        skipped.badLines += 1;
        continue;
      }
      const at = Date.parse(e.at);
      if (!Number.isFinite(at)) continue;
      if (firstAt === null || at < firstAt) firstAt = at;
      if (lastAt === null || at > lastAt) lastAt = at;

      if (e.step === 'task.assigned' && e.taskId) {
        // 同一 taskId 重派时以最后一次为准（resume 会重新 assigned）
        byTask.set(e.taskId, {
          taskId: e.taskId,
          sessionId,
          sessionLabel: label,
          driverId: e.driver ?? null,
          start: at,
          end: null,
          status: 'running',
          ms: null,
          verdict: null,
        });
        continue;
      }
      const statusOf = TERMINAL[e.step];
      if (!statusOf || !e.taskId) continue;
      let task = byTask.get(e.taskId);
      if (!task) {
        task = {
          taskId: e.taskId,
          sessionId,
          sessionLabel: label,
          driverId: e.driver ?? null,
          start: at,
          end: at,
          status: 'running',
          ms: null,
          verdict: null,
        };
        byTask.set(e.taskId, task);
      }
      task.end = at;
      task.status = statusOf(e);
      task.ms = Number.isFinite(e.wallMs) ? e.wallMs : (task.start ? at - task.start : null);
      task.verdict = sanitizeFleetText(e.verdict ?? e.reason ?? e.detail ?? null, 140);
    }

    sessions.push({
      sessionId,
      label,
      startedAt: firstAt ?? sessionStart,
      endedAt: lastAt,
      taskCount: byTask.size,
    });
    for (const task of byTask.values()) tasks.push(task);
  }

  // 合并 ask_agents 与 ask_agent（ft-*）持久化任务（不改动原 ledger 泳道语义，重启后 /api/fleet 看全全部任务）
  const seenEngineTaskIds = new Set(tasks.map((x) => x.taskId));
  const engineFiles = [
    { file: join(sessionsRoot, '.formation', 'ask-agents-tasks.json'), defaultSid: '_ask_agents' },
    { file: join(sessionsRoot, '.formation', 'tasks.json'), defaultSid: '_formation_engine' },
  ];
  const askSessions = new Map();
  for (const { file, defaultSid } of engineFiles) {
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      const rawTasks = Array.isArray(parsed?.tasks) ? parsed.tasks : [];
      const tailTasks = rawTasks.slice(-(safeLimit * 3));
      for (const t of tailTasks) {
        if (!t || !t.taskId || seenEngineTaskIds.has(t.taskId)) continue;
        seenEngineTaskIds.add(t.taskId);
        const start = Date.parse(t.startedAt ?? t.createdAt);
        if (!Number.isFinite(start)) continue;
        const end = t.finishedAt ? Date.parse(t.finishedAt) : null;
        const safeEnd = Number.isFinite(end) ? end : null;
        let status = 'pending';
        if (t.status === 'succeeded') status = 'done';
        else if (t.status === 'running') status = 'running';
        else if (t.status === 'queued' || t.status === 'waiting_approval') status = 'pending';
        else if (t.error?.code === 'DELIVERY_UNKNOWN') status = 'blocked';
        else status = 'failed';
        const sid = t.sessionId ? String(t.sessionId) : defaultSid;
        tasks.push({
          taskId: t.taskId,
          sessionId: sid,
          sessionLabel: String(t.title ?? sid).trim() || sid,
          driverId: t.targetMemberId ?? null,
          start,
          end: safeEnd,
          status,
          ms: (safeEnd !== null ? Math.max(0, safeEnd - start) : null),
          verdict: sanitizeFleetText(t.error?.message ?? t.result?.summary ?? null, 140),
        });
        const prev = askSessions.get(sid);
        if (!prev) {
          askSessions.set(sid, {
            sessionId: sid,
            label: String(t.title ?? sid).trim() || sid,
            startedAt: start,
            endedAt: safeEnd,
            taskCount: 1,
          });
        } else {
          prev.startedAt = Math.min(prev.startedAt, start);
          if (safeEnd !== null) prev.endedAt = prev.endedAt === null ? safeEnd : Math.max(prev.endedAt, safeEnd);
          prev.taskCount += 1;
        }
      }
    } catch { /* 存储缺失或损坏时不影响原有账本视图 */ }
  }
  for (const s of askSessions.values()) sessions.push(s);

  const times = tasks.flatMap((t) => [t.start, t.end ?? t.start]).filter(Number.isFinite);
  const from = times.length ? Math.min(...times) : null;
  const to = times.length ? Math.max(...times) : null;

  // 泳道：按成员归组，组内按开始时间排；没有成员的任务落进「未指派」
  const laneMap = new Map();
  for (const task of tasks) {
    const key = task.driverId ?? 'unassigned';
    if (!laneMap.has(key)) {
      laneMap.set(key, {
        driverId: key,
        name: (typeof labelOf === 'function' ? labelOf(key) : null) ?? driverLabel(key),
        tasks: [],
        done: 0,
        failed: 0,
        totalMs: 0,
      });
    }
    const lane = laneMap.get(key);
    lane.tasks.push(task);
    if (task.status === 'done') lane.done += 1;
    if (task.status === 'failed' || task.status === 'unrouted' || task.status === 'rejected') lane.failed += 1;
    if (Number.isFinite(task.ms)) lane.totalMs += task.ms;
  }
  const lanes = [...laneMap.values()]
    .map((lane) => ({
      ...lane,
      tasks: lane.tasks.sort((a, b) => a.start - b.start),
      avgMs: lane.tasks.length ? Math.round(lane.totalMs / lane.tasks.length) : 0,
    }))
    .sort((a, b) => b.tasks.length - a.tasks.length);

  return {
    ok: true,
    from,
    to,
    sessions,
    lanes,
    tasks,
    counted: { sessions: sessions.length, tasks: tasks.length, scanned: picked.length, ...skipped },
  };
}

/** 目录名形如 20261207113156924-contract-v2，前 17 位是时间戳。 */
function parseDirTime(name) {
  const m = /^(\d{8})(\d{9})/.exec(String(name ?? ''));
  if (!m) return null;
  const [, d, hms] = m;
  const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${hms.slice(0, 2)}:${hms.slice(2, 4)}:${hms.slice(4, 6)}.${hms.slice(6, 9)}`;
  const at = Date.parse(`${iso}Z`);
  return Number.isFinite(at) ? at : null;
}
