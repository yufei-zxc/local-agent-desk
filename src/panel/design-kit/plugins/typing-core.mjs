export const PASSAGES = Object.freeze({
  zh: Object.freeze([
    '风吹过竹林，也吹散了午后的倦意。',
    '慢慢敲下每一个字，让心安静下来。',
    '窗外的雨停了，屋檐还在轻轻滴水。',
    '山间有清风，手边有一杯温热的茶。',
    '抬头看一会儿云，再回来写下一行。',
    '晨光穿过树叶，在书页上缓缓移动。',
    '沿着溪水走一段，听远处的鸟鸣。',
    '不必追赶春天，花会一朵一朵地开。',
    '小舟划过湖心，水面又恢复了平静。',
    '夜色落在窗前，桌上亮起一盏小灯。',
  ]),
  en: Object.freeze([
    'Brevity is the soul of wit.',
    'Well done is better than well said.',
    'To thine own self be true.',
    'The best way out is always through.',
    'I think, therefore I am.',
    'A thing of beauty is a joy for ever.',
    'Fortune favors the bold.',
    'The mind is its own place.',
    'The journey of a thousand miles begins with one step.',
    'The readiness is all.',
  ]),
  code: Object.freeze([
    'const double = n => n * 2;',
    'const ids = rows.map(row => row.id);',
    'console.log("Hello, world!");',
    'const { name, color } = theme;',
    'const result = await response.json();',
    'if (items.length === 0) return [];',
    'git status --short',
    'node --test tests/typing-zen.test.mjs',
    'git log --oneline -n 5',
    'ls -la | head -n 10',
  ]),
  prompt: Object.freeze([
    'misty mountains, ink wash, soft morning light',
    'cinematic portrait, rim lighting, shallow depth of field',
    'quiet forest, sunbeams through leaves, fine film grain',
    'a tiny tea house, isometric view, warm window light',
    'watercolor landscape, muted tones, textured paper',
    'moonlit ocean, long exposure, silver reflections',
    'macro photography, dew on moss, creamy bokeh',
    'minimalist poster, negative space, bold geometric forms',
    'rainy city street, neon reflections, cinematic lighting',
    'botanical illustration, delicate linework, pastel palette',
  ]),
});

export function pickPassage(category = 'zh', rng = Math.random, previous) {
  const bank = Object.hasOwn(PASSAGES, category) ? PASSAGES[category] : PASSAGES.zh;
  const choices = previous == null ? bank : bank.filter(text => text !== previous);
  const index = Math.floor(rng() * choices.length);
  return choices[Math.min(index, choices.length - 1)] ?? choices[0];
}

export const CUSTOM_LIMIT = 300;

export function normalizeCustomPassage(text) {
  if (typeof text !== 'string') return '';
  const line = text.trim().replace(/\s+/gu, ' ');
  return Array.from(line).slice(0, CUSTOM_LIMIT).join('').trimEnd();
}

// 阅读区的标记与目标码点一一对应；多打的字符单独计错。
export function evaluateInput(target, input) {
  const typed = Array.from(input);
  let correct = 0;
  let streak = 0;
  const marks = Array.from(target, (char, index) => {
    if (index >= typed.length) return 'pending';
    if (typed[index] !== char) {
      streak = 0;
      return 'wrong';
    }
    correct++;
    streak++;
    return 'correct';
  });
  if (typed.length > marks.length) streak = 0;
  const errors = typed.length - correct;
  const done = marks.length > 0 && correct === marks.length && errors === 0;
  return { marks, correct, errors, streak, done };
}

export function computeStats({ target, input, elapsedMs }) {
  const { marks, correct, errors, done } = evaluateInput(target, input);
  const typed = correct + errors;
  const rate = elapsedMs > 0 ? (correct * 60_000) / elapsedMs : 0;
  const cpm = Number.isFinite(rate) ? Math.round(rate) : 0;
  return {
    cpm,
    wpm: Math.round(cpm / 5),
    accuracy: typed ? Math.round((correct / typed) * 100) : 100,
    progress: marks.length ? Math.round((correct / marks.length) * 100) : 0,
    errors,
    done,
  };
}

const HISTORY_LIMIT = 10;
const RECORD_CATEGORIES = [...Object.keys(PASSAGES), 'custom'];

function validNumber(value) {
  return Number.isFinite(value) && value >= 0;
}

function cleanRun(run) {
  if (!run || run.done === false || !validNumber(run.cpm)) return null;
  const { cpm, wpm = Math.round(cpm / 5), accuracy = 100, elapsedMs, timestamp } = run;
  if (!validNumber(wpm) || !validNumber(accuracy) || accuracy > 100) return null;
  const result = { cpm, wpm, accuracy };
  if (validNumber(elapsedMs)) result.elapsedMs = elapsedMs;
  if (validNumber(timestamp)) result.timestamp = timestamp;
  if (typeof run.isRecord === 'boolean') result.isRecord = run.isRecord;
  return result;
}

function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  const runs = [];
  for (const entry of history) {
    const run = cleanRun(entry);
    if (run) runs.push(run);
    if (runs.length === HISTORY_LIMIT) break;
  }
  return runs;
}

function faster(best, run) {
  return !best || run.cpm > best.cpm ? run : best;
}

export function getBestStats(records, category) {
  return RECORD_CATEGORIES.includes(category) ? records?.[category]?.best ?? null : null;
}

export function recordRun(records, category, stats) {
  const run = cleanRun(stats);
  if (!run || !RECORD_CATEGORIES.includes(category)) return records ?? {};
  const history = records?.[category]?.history ?? [];
  const best = faster(getBestStats(records, category), run);
  // 记录完成当时的判定，之后刷新最佳或淘汰旧成绩时不改写徽章。
  run.isRecord = best === run;
  return {
    ...records,
    [category]: {
      best,
      history: [run, ...history.slice(0, HISTORY_LIMIT - 1)],
    },
  };
}

export function deserializeRecords(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  const records = {};
  for (const category of RECORD_CATEGORIES) {
    const entry = data?.[category];
    if (!entry || typeof entry !== 'object') continue;
    const history = cleanHistory(entry.history);
    // 最佳纪录可以早于最近十次；若它已损坏，则从有效历史中恢复。
    const best = history.reduce(faster, cleanRun(entry.best));
    if (best) records[category] = { best, history };
  }
  return records;
}

export function serializeRecords(records) {
  return JSON.stringify(deserializeRecords(records));
}

const pad = number => String(number).padStart(2, '0');

export function formatDuration(ms) {
  return `${pad(Math.floor(ms / 60_000))}:${pad(Math.floor(ms / 1000) % 60)}`;
}

export function speedUnit(category) {
  return category === 'zh' || category === 'custom' ? 'cpm' : 'wpm';
}

export function formatHistorySummary(records, category) {
  if (!RECORD_CATEGORIES.includes(category)) return [];
  const unit = speedUnit(category);
  return cleanHistory(records?.[category]?.history).map(run => {
    const speed = `${run[unit]} ${unit.toUpperCase()}`;
    const elapsed = run.elapsedMs == null ? '—' : formatDuration(run.elapsedMs);
    const parts = [speed, `${run.accuracy}%`, `用时 ${elapsed}`];
    const date = new Date(run.timestamp);
    if (Number.isFinite(date.getTime())) {
      parts.push(`${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`);
    }
    return parts.join(' · ');
  });
}
