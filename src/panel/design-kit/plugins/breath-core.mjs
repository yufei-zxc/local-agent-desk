const breathPhases = [
  ['inhale', '吸气'], ['hold', '屏息'], ['exhale', '呼气'], ['rest', '停顿'],
];

function preset(id, label, durations) {
  const names = id === 'eye20' ? [['gaze', '远眺']] : breathPhases;
  const phases = durations.map((seconds, i) => Object.freeze({
    id: names[i][0], label: names[i][1], seconds,
  })).filter(phase => phase.seconds > 0);
  return Object.freeze({
    id, label, phases: Object.freeze(phases),
    pattern: id === 'eye20' ? '20-20-20' : phases.map(p => p.seconds).join('-'),
    cycleSeconds: durations.reduce((sum, seconds) => sum + seconds, 0),
  });
}

export const BREATH_PRESETS = Object.freeze({
  box: preset('box', '箱式专注', [4, 4, 4, 4]),
  relax478: preset('relax478', '放松减压', [4, 7, 8, 0]),
  calm24: preset('calm24', '快速平复', [2, 0, 4, 0]),
  eye20: preset('eye20', '护眼远眺', [20]),
});

const defaultCustom = { inhale: 4, hold: 2, exhale: 6, rest: 0 };
const isPreset = id => id === 'custom' || (typeof id === 'string' && Object.hasOwn(BREATH_PRESETS, id));

// Persist named fields, including zeroes: 4-2-6 and 4-2-6 with a skipped
// hold instead of a skipped rest must remain distinguishable.
export function customRhythmValues(input) {
  const values = {};
  for (const [id] of breathPhases) {
    const raw = input?.[id];
    const n = typeof raw === 'string' ? Number(raw) : raw;
    const min = id === 'inhale' || id === 'exhale' ? 1 : 0;
    values[id] = Number.isFinite(n) ? Math.max(min, Math.min(30, Math.round(n))) : min;
  }
  return values;
}

export function normalizeCustomRhythm(input) {
  const values = customRhythmValues(input);
  return preset('custom', '自定义', breathPhases.map(([id]) => values[id]));
}

// Derive the entire display from one elapsed time. Work per tick is bounded by
// the number of phases, even if the tab has been suspended for hours.
function atElapsed(state, elapsedMs) {
  const { phases, cycleSeconds } = state.rhythm;
  const cycleMs = cycleSeconds * 1000;
  const limit = state.targetCycles ? state.targetCycles * cycleMs : Infinity;
  const done = elapsedMs >= limit;
  elapsedMs = Math.min(elapsedMs, limit);
  const inCycle = done ? cycleMs : elapsedMs % cycleMs;
  let inPhase = inCycle;
  let phaseIndex = 0;
  while (phaseIndex < phases.length - 1 && inPhase >= phases[phaseIndex].seconds * 1000) {
    inPhase -= phases[phaseIndex++].seconds * 1000;
  }
  const phase = phases[phaseIndex];
  return {
    ...state, elapsedMs,
    status: done ? 'completed' : state.status,
    startedAtMs: done ? null : state.startedAtMs,
    completedCycles: Math.floor(elapsedMs / cycleMs),
    cycleProgress: inCycle / cycleMs,
    phaseIndex, phase: phase.id, phaseLabel: phase.label,
    phaseProgress: inPhase / (phase.seconds * 1000),
    remainingSeconds: Math.ceil(phase.seconds - inPhase / 1000),
  };
}

// A target of zero means free practice. Eye breaks default to one 20s session.
export function createBreathState(presetId = 'box', targetCycles) {
  let customRhythm;
  if (presetId && typeof presetId === 'object') {
    const options = presetId;
    presetId = options.presetId ?? options.id ?? 'box';
    targetCycles = options.targetCycles ?? targetCycles;
    customRhythm = options.customRhythm;
    if (presetId === 'custom' && Array.isArray(options.phases)) {
      customRhythm = Object.fromEntries(options.phases.map(p => [p.id, p.seconds]));
    }
  }
  if (!isPreset(presetId)) presetId = 'box';
  const rhythm = presetId === 'custom'
    ? normalizeCustomRhythm(customRhythm ?? defaultCustom)
    : BREATH_PRESETS[presetId];
  if (targetCycles === undefined) targetCycles = presetId === 'eye20' ? 1 : 0;
  return resetBreath({
    rhythm,
    targetCycles: Number.isSafeInteger(targetCycles) && targetCycles > 0 ? targetCycles : 0,
  });
}

export function resetBreath({ rhythm, targetCycles }) {
  return atElapsed({ presetId: rhythm.id, rhythm, targetCycles, status: 'idle', startedAtMs: null }, 0);
}

export function startBreath(state, nowMs) {
  if (state.status === 'running' || !Number.isFinite(nowMs)) return state;
  if (state.status === 'completed') state = resetBreath(state);
  // Move the time origin on resume, never adding paused time to elapsedMs.
  return { ...state, status: 'running', startedAtMs: nowMs - state.elapsedMs };
}

export function advanceBreath(state, nowMs) {
  if (state.status !== 'running' || !Number.isFinite(nowMs)) return state;
  const elapsedMs = nowMs - state.startedAtMs;
  return elapsedMs > state.elapsedMs ? atElapsed(state, elapsedMs) : state;
}

export function pauseBreath(state, nowMs) {
  const current = advanceBreath(state, nowMs);
  return current.status === 'running'
    ? { ...current, status: 'paused', startedAtMs: null }
    : current;
}

export function localDay(when) {
  const date = new Date(when);
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;

function summary(day) {
  return { breathCycles: count(day?.breathCycles), eyeBreaks: count(day?.eyeBreaks) };
}

export function getTodaySummary(data, when) {
  return summary(data?.days?.[localDay(when)]);
}

// The keys already denote local calendar days. Walk them as calendar dates,
// without converting local midnight to a timestamp or assuming 24-hour days.
function calendarDay(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const date = new Date(`${key}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(key) ? date : null;
}

export function getBreathStreak(data, todayKey) {
  const cursor = calendarDay(todayKey);
  if (!cursor) return 0;
  let streak = 0;
  let key = todayKey;
  while (true) {
    const { breathCycles, eyeBreaks } = summary(data?.days?.[key]);
    if (breathCycles || eyeBreaks) streak++;
    else if (key !== todayKey) return streak;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    key = cursor.toISOString().slice(0, 10);
  }
}

export function recordCycle(data, presetId, when, amount = 1) {
  if (!isPreset(presetId) || !count(amount) || !Number.isFinite(new Date(when).getTime())) return data;
  const key = localDay(when);
  const day = summary(data?.days?.[key]);
  const field = presetId === 'eye20' ? 'eyeBreaks' : 'breathCycles';
  day[field] = Math.min(Number.MAX_SAFE_INTEGER, day[field] + amount);
  return { ...data, days: { ...data?.days, [key]: day } };
}

// Batch missed completions by *local* day, including days with a DST change.
// Use the previous running anchor: a completed/paused state has cleared it.
export function recordCompletedCycles(data, previous, current) {
  if (previous.status !== 'running' || previous.presetId !== current.presetId) return data;
  const period = previous.rhythm.cycleSeconds * 1000;
  let next = previous.completedCycles + 1;
  while (next <= current.completedCycles) {
    const end = previous.startedAtMs + next * period;
    const midnight = new Date(end);
    midnight.setHours(24, 0, 0, 0);
    const amount = Math.min(current.completedCycles - next + 1, Math.ceil((midnight - end) / period));
    data = recordCycle(data, previous.presetId, end, amount);
    next += amount;
  }
  return data;
}

function cleanData(raw) {
  const days = {};
  if (raw?.days && typeof raw.days === 'object' && !Array.isArray(raw.days)) {
    for (const [key, value] of Object.entries(raw.days)) {
      if (calendarDay(key) && value && typeof value === 'object') days[key] = summary(value);
    }
  }
  const settings = raw?.settings;
  return {
    version: 1, days,
    settings: {
      presetId: isPreset(settings?.presetId) ? settings.presetId : 'box',
      customRhythm: customRhythmValues(settings?.customRhythm ?? defaultCustom),
      targetCycles: [0, 3, 5, 10].includes(settings?.targetCycles) ? settings.targetCycles : 5,
      sound: settings?.sound === true,
      theme: ['light', 'dark'].includes(settings?.theme) ? settings.theme : 'auto',
    },
  };
}

export function serializeBreathData(data) {
  return JSON.stringify(cleanData(data));
}

export function deserializeBreathData(raw) {
  try {
    return cleanData(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    return cleanData(null);
  }
}
