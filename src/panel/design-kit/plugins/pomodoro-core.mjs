export const DEFAULT_DURATIONS = Object.freeze({ focus: 25, shortBreak: 5, longBreak: 15 });
export const CYCLE_SIZE = 4;
export const TASK_LIMIT = 120;

const MINUTE = 60_000;
const isMode = mode => typeof mode === 'string' && Object.hasOwn(DEFAULT_DURATIONS, mode);
const isTime = ms => Number.isSafeInteger(ms) && ms >= 0 && ms <= 8_640_000_000_000_000;
const taskText = text => typeof text === 'string' ? text.slice(0, TASK_LIMIT) : '';
const pad = n => String(n).padStart(2, '0');

function minutes(value, fallback) {
  if (typeof value === 'string' && value.trim()) value = Number(value);
  return Number.isFinite(value) ? Math.max(1, Math.min(120, Math.round(value))) : fallback;
}

function normalizeDurations(values, defaults) {
  return Object.fromEntries(Object.keys(DEFAULT_DURATIONS).map(mode =>
    [mode, minutes(values?.[mode], defaults[mode])]
  ));
}

function localDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatRemaining(ms) {
  const seconds = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

export function createState(options = {}) {
  const durations = normalizeDurations(options.durations, DEFAULT_DURATIONS);
  const mode = isMode(options.mode) ? options.mode : 'focus';
  return {
    mode, durations,
    status: 'idle',
    durationMs: durations[mode] * MINUTE,
    remainingMs: durations[mode] * MINUTE,
    endAtMs: null,
    completedInCycle: 0,
    task: taskText(options.task),
    soundEnabled: options.soundEnabled !== false,
    sessions: [],
  };
}

export function switchMode(state, mode) {
  if (!isMode(mode)) return state;
  const durationMs = state.durations[mode] * MINUTE;
  return { ...state, mode, status: 'idle', durationMs, remainingMs: durationMs, endAtMs: null };
}

export function resetTimer(state) {
  return switchMode(state, state.mode);
}

// Active phases keep their original length, including while paused.
export function setDurations(state, values) {
  const next = { ...state, durations: normalizeDurations(values, state.durations) };
  return state.status === 'idle' ? resetTimer(next) : next;
}

export function startTimer(state, nowMs) {
  if (state.status === 'running' || !isTime(nowMs)) return state;
  return { ...state, status: 'running', endAtMs: nowMs + state.remainingMs };
}

export function pauseTimer(state, nowMs) {
  if (state.status !== 'running' || !isTime(nowMs)) return state;
  const current = tick(state, nowMs);
  if (current.status !== 'running') return current;
  return { ...current, status: 'paused', endAtMs: null };
}

export function tick(state, nowMs) {
  if (state.status !== 'running' || !isTime(nowMs)) return state;
  // A delayed callback settles exactly one phase, on the day of its deadline.
  if (nowMs >= state.endAtMs) return completeCycle(state, state.endAtMs);
  const remainingMs = Math.min(state.durationMs, state.endAtMs - nowMs);
  return remainingMs === state.remainingMs ? state : { ...state, remainingMs };
}

export function skipPhase(state) {
  return switchMode(state, state.mode === 'focus' ? 'shortBreak' : 'focus');
}

function sessionFrom({ mode, completedAtMs, durationMs, task }) {
  if (!isMode(mode) || !isTime(completedAtMs) || !Number.isSafeInteger(durationMs)
      || durationMs <= 0 || durationMs > 120 * MINUTE) return null;
  return {
    date: localDay(new Date(completedAtMs)), completedAtMs, mode, durationMs,
    task: taskText(task).trim(),
  };
}

export function recordSession(state, { completedAtMs, mode = state.mode,
  durationMs = state.durationMs, task = state.task }) {
  const session = sessionFrom({ completedAtMs, mode, durationMs, task });
  return session ? { ...state, sessions: [...state.sessions, session] } : state;
}

export function completeCycle(state, completedAtMs) {
  if (!isTime(completedAtMs)) return state;
  const recorded = recordSession(state, { completedAtMs });
  if (state.mode !== 'focus') return switchMode(recorded, 'focus');
  const completedInCycle = (state.completedInCycle + 1) % CYCLE_SIZE;
  const next = completedInCycle === 0 ? 'longBreak' : 'shortBreak';
  return switchMode({ ...recorded, completedInCycle }, next);
}

export function getDailySummary(state, nowMs) {
  const day = new Date(nowMs);
  const today = localDay(day);
  const activeDays = new Set();
  let completedCount = 0;
  let focusMs = 0;
  for (const session of state.sessions) {
    if (session.mode !== 'focus') continue;
    activeDays.add(session.date);
    if (session.date === today) {
      completedCount++;
      focusMs += session.durationMs;
    }
  }
  // Walk local calendar days rather than subtracting 24h across DST changes.
  let streakDays = 0;
  day.setHours(12, 0, 0, 0);
  while (activeDays.has(localDay(day))) {
    streakDays++;
    day.setDate(day.getDate() - 1);
  }
  return { completedCount, focusMinutes: Math.floor(focusMs / MINUTE), streakDays };
}

function markdownTask(task) {
  // Keep each task on one list line, even for labels restored from storage.
  return (taskText(task).trim() || '未命名任务')
    .replace(/\s+/gu, ' ')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_{}\[\]()#!|~$]/g, '\\$&');
}

export function formatDailyReportMarkdown(state, date) {
  // Parse a calendar date locally rather than as UTC midnight.
  const day = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(`${date}T12:00:00`) : new Date(date);
  if (Number.isNaN(day.getTime())) throw new RangeError('无效的小报日期');
  const key = localDay(day);
  const { completedCount, focusMinutes, streakDays } = getDailySummary(state, day.getTime());
  const lines = [
    `# 专注小报 · ${key}`, '',
    `- 完成番茄：${completedCount} 个`,
    `- 专注时长：${focusMinutes} 分钟`,
    `- 连续专注：${streakDays} 天`, '',
    '## 已完成专注', '',
  ];
  const sessions = state.sessions.filter(s => s.mode === 'focus' && s.date === key)
    .sort((a, b) => a.completedAtMs - b.completedAtMs);
  for (const session of sessions) {
    const end = new Date(session.completedAtMs);
    const time = `${pad(end.getHours())}:${pad(end.getMinutes())}`;
    lines.push(`- ${time} · ${markdownTask(session.task)}（${Math.round(session.durationMs / MINUTE)} 分钟）`);
  }
  if (!sessions.length) lines.push('暂无已完成的专注。');
  return lines.join('\n');
}

export function getTopTasks(state, limit = 5) {
  if (!Number.isFinite(limit) || limit < 1) return [];
  const tasks = new Map();
  for (const session of state.sessions) {
    if (session.mode !== 'focus') continue;
    const task = taskText(session.task).trim();
    if (!task) continue;
    const entry = tasks.get(task) ?? { task, count: 0, last: 0 };
    entry.count++;
    entry.last = Math.max(entry.last, session.completedAtMs);
    tasks.set(task, entry);
  }
  return [...tasks.values()]
    .sort((a, b) => b.count - a.count || b.last - a.last)
    .slice(0, Math.floor(limit))
    .map(({ task, count }) => ({ task, count }));
}

export function serializeState(state) {
  return JSON.stringify(state);
}

export function deserializeState(raw) {
  let data;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return createState();
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return createState();

  const state = createState(data);
  if (Array.isArray(data.sessions)) {
    state.sessions = data.sessions.filter(Boolean).map(sessionFrom).filter(Boolean);
  }
  const count = data.completedInCycle;
  if (Number.isInteger(count) && count >= 0 && count < CYCLE_SIZE) state.completedInCycle = count;

  // Never infer a completed phase from missing or corrupt clock fields.
  if (!isMode(data.mode) || !['running', 'paused'].includes(data.status)) return state;
  const { durationMs, remainingMs, endAtMs } = data;
  if (!Number.isInteger(durationMs) || durationMs < MINUTE || durationMs > 120 * MINUTE
      || durationMs % MINUTE !== 0 || !Number.isInteger(remainingMs)
      || remainingMs <= 0 || remainingMs > durationMs) return state;
  if (data.status === 'running' && (!isTime(endAtMs) || endAtMs < remainingMs)) return state;
  return { ...state, status: data.status, durationMs, remainingMs,
    endAtMs: data.status === 'running' ? endAtMs : null };
}
