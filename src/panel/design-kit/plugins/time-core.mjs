const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const pad = (n, width = 2) => String(n).padStart(width, '0');

function invalidTime(error) {
  return { ok: false, ms: null, kind: null, error };
}

// 先校验日历，再交给 Date 解析偏移量，避免 2 月 30 日被静默进位。
const ISO_INPUT = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;

export function parseTimestampInput(raw) {
  const text = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
  if (!text) return invalidTime('请输入时间戳或 ISO 日期。');

  const timestamp = /^-?(\d{10}|\d{13})$/.exec(text);
  if (timestamp) {
    const seconds = timestamp[1].length === 10;
    return {
      ok: true, ms: Number(text) * (seconds ? 1000 : 1),
      kind: seconds ? 'seconds' : 'milliseconds', error: '',
    };
  }

  const match = ISO_INPUT.exec(text);
  if (!match) return invalidTime('请输入 10 位秒、13 位毫秒或 ISO 日期，例如 2026-01-01T09:00:00+08:00。');
  const [, y, m, d, hh, mm, ss = '00', fraction = '', suffix = ''] = match;
  const year = Number(y);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (m < 1 || m > 12 || d < 1 || d > days[m - 1]) return invalidTime('日期不存在，请检查年月日和闰年。');
  if (hh > 23 || mm > 59 || ss > 59) return invalidTime('时间超出范围，请检查时、分、秒。');

  const zone = suffix.toUpperCase().replace(/^([+-]\d\d)(\d\d)$/, '$1:$2');
  if (zone && zone !== 'Z' && (zone.slice(1, 3) > 23 || zone.slice(4) > 59)) {
    return invalidTime('时区偏移量无效，请使用 Z 或 ±HH:mm。');
  }
  const millis = fraction.padEnd(3, '0').slice(0, 3);
  const iso = hh === undefined ? text : `${y}-${m}-${d}T${hh}:${mm}:${ss}.${millis}${zone}`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return invalidTime('无法解析此 ISO 日期。');
  if (hh !== undefined && !zone) {
    const local = new Date(ms);
    if (local.getDate() !== Number(d) || local.getHours() !== Number(hh) || local.getMinutes() !== Number(mm)) {
      return invalidTime('此时间在本地时区不存在，请检查夏令时或指定时区偏移。');
    }
  }
  return { ok: true, ms, kind: 'iso', error: '' };
}

const RELATIVE_UNITS = [
  [365 * DAY, '年'], [30 * DAY, '个月'], [DAY, '天'],
  [60 * MINUTE, '小时'], [MINUTE, '分钟'], [1000, '秒'],
];

export function formatRelative(ms, nowMs = Date.now()) {
  const diff = ms - nowMs;
  const distance = Math.abs(diff);
  for (const [size, unit] of RELATIVE_UNITS) {
    if (distance >= size) return `${Math.floor(distance / size)} ${unit}${diff < 0 ? '前' : '后'}`;
  }
  return '刚刚';
}

function zoneFormatter(timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3,
  });
  return (date) => {
    const parts = {};
    for (const { type, value } of formatter.formatToParts(date)) parts[type] = value;
    return `${pad(parts.year, 4)}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}.${parts.fractionalSecond}`;
  };
}

const newYork = zoneFormatter('America/New_York');
const tokyo = zoneFormatter('Asia/Tokyo');
const shanghai = zoneFormatter('Asia/Shanghai');

export function formatTimeViews(ms, nowMs = Date.now()) {
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15 || !Number.isFinite(nowMs)) {
    throw new RangeError('请提供有效的毫秒时间戳。');
  }
  const date = new Date(ms);
  const iso = date.toISOString();
  const local = `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
  return {
    seconds: String(Math.floor(ms / 1000)), milliseconds: String(ms), local,
    utc: iso.slice(0, -1).replace('T', ' '), iso,
    newYork: newYork(date), tokyo: tokyo(date), shanghai: shanghai(date),
    relative: formatRelative(ms, nowMs),
  };
}

function checkedMs(ms) {
  if (!Number.isInteger(ms) || Math.abs(ms) > 8.64e15) {
    throw new RangeError('请提供有效的整数毫秒时间戳。');
  }
  return ms;
}

// 方向按 A → B 判断，分量按实际经过的时长拆分（一天固定 24 小时）。
export function diffTimestamps(msA, msB) {
  const diffMs = checkedMs(msB) - checkedMs(msA) || 0;
  if (!Number.isSafeInteger(diffMs)) throw new RangeError('时间差超出安全整数范围。');
  const absMs = Math.abs(diffMs);
  const direction = diffMs > 0 ? 'forward' : diffMs < 0 ? 'backward' : 'equal';
  const days = Math.floor(absMs / DAY);
  const hours = Math.floor(absMs % DAY / (60 * MINUTE));
  const minutes = Math.floor(absMs % (60 * MINUTE) / MINUTE);
  const seconds = Math.floor(absMs % MINUTE / 1000);
  const parts = [
    [days, '天'], [hours, '小时'], [minutes, '分钟'], [seconds, '秒'], [absMs % 1000, '毫秒'],
  ].filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}`);
  const summary = `相差 ${parts.join(' ') || '0 秒'}`;
  return { diffMs, absMs, direction, days, hours, minutes, seconds, summary };
}

export function getQuickAnchors(nowMs = Date.now()) {
  const now = new Date(checkedMs(nowMs));
  const today = now.getDate();
  // 在本地日历上移动日期，避免夏令时切换时按固定毫秒偏移一小时。
  function at(day, hour = 0) {
    const date = new Date(nowMs);
    date.setDate(day);
    return checkedMs(date.setHours(hour, 0, 0, 0));
  }
  return {
    now: nowMs,
    todayStart: at(today),
    tomorrow9: at(today + 1, 9),
    weekStart: at(today - (now.getDay() + 6) % 7),
    monthStart: at(1),
  };
}

export const CRON_PRESETS = Object.freeze([
  { label: '每 5 分钟', expr: '*/5 * * * *' },
  { label: '每小时整点', expr: '0 * * * *' },
  { label: '每天 09:00', expr: '0 9 * * *' },
  { label: '每天 00:00', expr: '0 0 * * *' },
  { label: '工作日 18:00', expr: '0 18 * * 1-5' },
  { label: '每周一 09:00', expr: '0 9 * * 1' },
].map(Object.freeze));

const FIELDS = [
  ['分钟', 0, 59], ['小时', 0, 23], ['日', 1, 31], ['月', 1, 12], ['星期', 0, 7],
];
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function parseField(text, index) {
  const [name, min, max] = FIELDS[index];
  const values = new Set();
  const add = (n) => values.add(index === 4 && n === 7 ? 0 : n);
  const wildcard = /^\*(?:\/(\d+))?$/.exec(text);
  if (wildcard) {
    const step = Number(wildcard[1] ?? 1);
    if (step < 1 || step > max) throw new Error(`${name}步长应为 1 至 ${max} 的整数。`);
    for (let n = min; n <= max; n += step) add(n);
    return { values, any: step === 1, step };
  }

  for (const item of text.split(',')) {
    const range = /^(\d+)(?:-(\d+))?$/.exec(item);
    if (!range) throw new Error(`${name}格式无效，请使用 *、*/n、数字、范围或逗号列表。`);
    const start = Number(range[1]);
    const end = Number(range[2] ?? range[1]);
    if (start < min || start > max || end < min || end > max) {
      throw new Error(`${name}必须在 ${min} 至 ${max} 之间。`);
    }
    if (start > end) throw new Error(`${name}范围的起点不能大于终点。`);
    for (let n = start; n <= end; n++) add(n);
  }
  return { values, any: false };
}

function list(field, label = String) {
  const numbers = [...field.values].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < numbers.length; i++) {
    const start = numbers[i];
    while (numbers[i + 1] === numbers[i] + 1) i++;
    const end = numbers[i];
    parts.push(start === end ? label(start) : `${label(start)}至${label(end)}`);
  }
  return parts.join('、');
}

function describeCron([minute, hour, day, month, week]) {
  const calendar = [];
  if (!month.any) calendar.push(`每年 ${list(month)} 月`);
  const dates = [];
  if (!day.any) dates.push(`${month.any ? '每月 ' : ''}${list(day)} 日`);
  if (!week.any) dates.push(`每${list(week, (n) => WEEKDAYS[n])}`);
  if (dates.length) calendar.push(dates.join('或'));
  else if (!hour.any || !month.any) calendar.push('每天');

  const minutes = list(minute, (n) => pad(n));
  const hours = list(hour, (n) => pad(n));
  let clock;
  if (minute.step) {
    const period = minute.any ? '每分钟' : `每 ${minute.step} 分钟`;
    clock = hour.any ? period : `${hours} 时内${period}`;
  } else if (hour.values.size === 1 && minute.values.size === 1) {
    clock = `${hours}:${minutes}`;
  } else {
    const period = hour.any ? '每小时' : hour.step ? `每 ${hour.step} 小时` : `${hours} 时`;
    clock = minutes === '00' ? `${period}整点` : `${period}的 ${minutes} 分`;
  }
  return [...calendar, clock].join(' ') + (/\d$/.test(clock) ? ' 执行' : '执行一次');
}

// 32 年足够覆盖 5 个闰日（包括跨过不闰的世纪年），也为无解日期提供硬上限。
const MAX_SEARCH_DAYS = 32 * 366;

function findNextRuns([minute, hour, day, month, week], fromMs) {
  const runs = [];
  const first = (Math.floor(fromMs / MINUTE) + 1) * MINUTE;
  const cursor = new Date(fromMs);
  cursor.setHours(0, 0, 0, 0);
  for (let i = 0; i < MAX_SEARCH_DAYS && runs.length < 5; i++) {
    const start = cursor.getTime();
    const validMonth = month.values.has(cursor.getMonth() + 1);
    const dom = day.values.has(cursor.getDate());
    const dow = week.values.has(cursor.getDay());
    // 传统五段 Cron：日与星期均受限时满足其一即可。
    const validDay = day.any || week.any ? dom && dow : dom || dow;
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(0, 0, 0, 0);
    const end = cursor.getTime();
    if (!(end > start)) break;
    if (!validMonth || !validDay) continue;

    // 仅在匹配日按实际分钟推进，跳过夏令时缺失的时刻，保留回拨的两次触发。
    const time = new Date(Math.max(first, start));
    for (; time.getTime() < end && runs.length < 5; time.setTime(time.getTime() + MINUTE)) {
      if (hour.values.has(time.getHours()) && minute.values.has(time.getMinutes())) runs.push(time.getTime());
    }
  }
  return runs;
}

export function parseCron(expr, fromMs = Date.now()) {
  const fail = (error) => ({ ok: false, error, description: '', nextRuns: [] });
  if (typeof expr !== 'string' || expr.length > 512) return fail('请输入不超过 512 个字符的 Cron 表达式。');
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return fail('Cron 需要 5 个字段：分 时 日 月 星期。');
  const start = fromMs instanceof Date ? fromMs.getTime() : fromMs;
  if (!Number.isFinite(start) || Math.abs(start) > 8.64e15) return fail('起算时间无效。');
  let parsed;
  try {
    parsed = fields.map(parseField);
  } catch (error) {
    return fail(error.message);
  }
  return { ok: true, error: '', description: describeCron(parsed), nextRuns: findNextRuns(parsed, start) };
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const DURATION_MS = { ms: 1, s: 1000, min: MINUTE, h: 60 * MINUTE, d: DAY };

function quantity(value) {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw))) {
    throw new TypeError('请输入非负数。');
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new RangeError('请输入有限的非负数。');
  return n;
}

function scale(value, units, unit) {
  if (!Object.hasOwn(units, unit)) throw new RangeError('不支持此单位。');
  const base = value * units[unit];
  if (!Number.isFinite(base)) throw new RangeError('数值过大，请减小输入值。');
  return Object.fromEntries(Object.entries(units).map(([key, factor]) => [key, key === unit ? value : base / factor]));
}

const byteScale = (radix) => Object.fromEntries(BYTE_UNITS.map((unit, i) => [unit, radix ** i]));
const BINARY = byteScale(1024);
const DECIMAL = byteScale(1000);

export function convertBytes(value, unit) {
  const n = quantity(value);
  return { binary: scale(n, BINARY, unit), decimal: scale(n, DECIMAL, unit) };
}

export function convertDuration(value, unit) {
  return scale(quantity(value), DURATION_MS, unit);
}
