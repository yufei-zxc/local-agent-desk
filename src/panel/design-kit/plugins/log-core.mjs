export const LOG_LEVELS = Object.freeze(['ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE', 'UNKNOWN']);

export const SAMPLE_LOGS = `2026-06-18T09:12:00.000Z INFO 首页开始加载
{"time":"2026-06-18T09:12:00.125Z","level":"debug","module":"web","msg":"资源缓存命中 /assets/main.css","durationMs":4}
2026-06-18T09:12:01.024Z [TRACE] 渲染队列等待 8 ms
2026-06-18T09:12:02.516Z INFO GET /catalog 200 计时 86 ms
{"timestamp":"2026-06-18T09:12:04.190Z","level":"warn","service":"inventory","message":"库存查询超时，重试 1 次"}
2026-06-18T09:12:06.325Z [WARN] 库存查询超时，重试 2 次
2026-06-18T09:12:08.030Z ERROR 请求 /inventory 超时 3000 ms
    at loadInventory (catalog.js:48:12)
    at async renderList (catalog.js:72:5)
2026-06-18T09:12:08.036Z INFO 使用本地缓存渲染列表
2026-06-18T09:12:10.004Z DEBUG 资源缓存命中 /assets/main.css
2026-06-18T09:12:11.312Z INFO GET /catalog 200 计时 42 ms
{"time":"2026-06-18T09:12:13.242Z","level":"ERROR","source":"gateway","message":"请求 /inventory 超时 3500 ms","retry":2}
2026-06-18T09:12:14.020Z [WARN] 库存查询超时，重试 3 次
2026-06-18T09:12:14.040Z TRACE 渲染队列等待 16 ms
2026-06-18T09:12:17.281Z INFO GET /catalog 200 计时 56 ms
2026-06-18T09:12:18.060Z ERROR 请求 /inventory 超时 3200 ms
2026-06-18T09:12:20.131Z INFO 后端连接恢复
{"time":"2026-06-18T09:12:22.092Z","level":"info","service":"inventory","message":"库存缓存刷新完成","durationMs":32}
2026-06-18T09:12:24.000Z INFO GET /catalog 200 计时 34 ms
[DEBUG] 空闲资源回收完成`;

const isoPrefix = /^\[?(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?)\]?(?=\s|\[|$)\s*/i;
const levelPrefix = /^(?:\[([a-z]+)\]|(error|err|fatal|critical|warn(?:ing)?|info|debug|trace|unknown)\b)\s*(?:[:|]\s*|-\s+)?/i;
const continuation = /^(?:at\s|Caused by:|Suppressed:|Traceback \(|\.\.\. \d+ more|[\w.$]+(?:Error|Exception):)/;

function levelOf(value) {
  const level = typeof value === 'string' ? value.toUpperCase() : '';
  if (['FATAL', 'CRITICAL', 'ERR'].includes(level)) return 'ERROR';
  if (level === 'WARNING') return 'WARN';
  return LOG_LEVELS.includes(level) ? level : 'UNKNOWN';
}

function validTime(n) {
  return Number.isFinite(n) && Math.abs(n) <= 8.64e15;
}

function parseTime(value) {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d{10,13}$/.test(value))) {
    const n = Number(value);
    const ms = n >= 1e9 && n < 1e10 ? n * 1000 : n;
    return validTime(ms) ? ms : null;
  }
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value.replace(' ', 'T').replace(',', '.'));
  return validTime(ms) ? ms : null;
}

function parseLine(raw, line, previous) {
  const text = raw.trim();
  if (text.startsWith('{')) {
    try {
      const data = JSON.parse(text);
      const timestamp = parseTime(data.timestamp ?? data.time ?? data.ts ?? data['@timestamp']);
      const level = levelOf(data.level ?? data.severity ?? data.lvl ?? data.logLevel);
      const msg = data.message ?? data.msg ?? data.text ?? data.error;
      const entry = { line, timestamp, level, message: typeof msg === 'string' ? msg : text, raw, data };
      const source = [data.service, data.module, data.source].find(s => typeof s === 'string' && s.trim());
      if (source) entry.source = source.trim();
      return entry;
    } catch {
      // A malformed JSON line is still useful as plain text.
    }
  }
  const time = isoPrefix.exec(text);
  const rest = text.slice(time?.[0].length ?? 0);
  const prefix = levelPrefix.exec(rest);
  if (previous && !time) {
    if (previous.level === 'ERROR' && /^(?:Error|Exception):/.test(text)) return null;
    if (!prefix && (/^\s/.test(raw) || continuation.test(text))) return null;
  }
  return {
    line, timestamp: parseTime(time?.[1]), level: levelOf(prefix?.[1] ?? prefix?.[2]),
    message: rest.slice(prefix?.[0].length ?? 0), raw,
  };
}

export function parseLogText(text, maxLines = 5000) {
  const entries = [];
  let totalLines = 0;
  const limit = Number.isFinite(maxLines) ? Math.max(0, Math.floor(maxLines)) : 5000;
  // Scan physical lines rather than allocating an array for the unparsed tail.
  for (const [part] of String(text ?? '').matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    if (!part) break;
    totalLines++;
    if (totalLines > limit) continue;
    const raw = part.replace(/[\r\n]+$/, '');
    if (!raw.trim()) continue;
    const previous = entries.at(-1);
    const entry = parseLine(raw, totalLines, previous);
    if (entry) entries.push(entry);
    else {
      previous.message += `\n${raw}`;
      previous.raw += `\n${raw}`;
    }
  }
  return { entries, truncated: totalLines > limit, totalLines };
}

// Match addresses first so a long hexadecimal mailbox stays a single <email>.
// The left guard prevents rescanning every suffix of a long non-address token.
const email = /(?<![\w.%+-])[\w.%+-]+@(?:[a-z\d-]+\.)+[a-z]{2,}(?![\w-])/gi;
const ipv4 = /(?<!\d\.)\b(?:\d{1,3}\.){3}\d{1,3}\b(?!\.\d)/g;
const uuid = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/gi;

export function redactLogText(text) {
  return String(text ?? '')
    .replace(email, '<email>')
    .replace(ipv4, address => address.split('.').every(octet => Number(octet) <= 255) ? '<ipv4>' : address)
    .replace(uuid, '<uuid>')
    .replace(/(?:0x)?[\da-f]{24,}/gi, '<hex>');
}

// Mask decoded JSON strings (including keys) before re-encoding. This also
// handles escaped characters in NDJSON and keeps raw, data and message in sync.
export function redactLogEntry(entry) {
  if (!entry.data) return { ...entry, raw: redactLogText(entry.raw), message: redactLogText(entry.message) };
  const newline = entry.raw.indexOf('\n');
  const head = newline < 0 ? entry.raw : entry.raw.slice(0, newline);
  const stack = newline < 0 ? '' : redactLogText(entry.raw.slice(newline));
  const json = head.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, token => {
    if (token[0] !== '"') return /\d{24}/.test(token) ? '"<hex>"' : token;
    const value = JSON.parse(token);
    const masked = redactLogText(value);
    return value === masked ? token : JSON.stringify(masked);
  });
  const result = parseLine(json, entry.line);
  result.raw += stack;
  result.message += stack;
  return result;
}

// Compile a bounded, non-backtracking matcher. Native RegExp validates syntax and
// tests individual character atoms only; it never runs a user expression on a log.
function compileSearch(source) {
  if (source.length > 256) throw new Error('表达式最多 256 个字符');
  new RegExp(source, 'iu');
  const tokens = source.match(/\(\?:|\[(?:\\.|[^\]\\])*\]|\\(?:u(?:\{[\da-fA-F]+\}|[\da-fA-F]{4})|x[\da-fA-F]{2}|c[a-zA-Z]|[pP]\{[^}]+\}|.)|\{\d+(?:,\d*)?\}|./gsu);
  let pos = 0, size = 0;
  function state(fields) {
    if (++size > 512) throw new Error('表达式展开后过长');
    return { seen: 0, ...fields };
  }

  // Each fragment is a function taking its continuation and returning its start.
  function repeat(fragment, quantifier) {
    const [from, to] = quantifier.slice(1, -1).split(',');
    const min = quantifier === '+' ? 1 : Number(from);
    const max = quantifier === '?' ? 1 : quantifier.startsWith('{')
      ? (to === '' ? Infinity : Number(to ?? from)) : Infinity;
    if (min > 256 || (max !== Infinity && max > 256)) throw new Error('重复次数过大');
    return next => {
      if (max === Infinity) {
        const loop = state({ branches: [next] });
        loop.branches.push(fragment(loop));
        next = loop;
      } else {
        for (let i = min; i < max; i++) next = state({ branches: [next, fragment(next)] });
      }
      for (let i = 0; i < min; i++) next = fragment(next);
      return next;
    };
  }

  function expression() {
    const branches = [];
    while (true) {
      const parts = [];
      while (pos < tokens.length && tokens[pos] !== ')' && tokens[pos] !== '|') {
        const token = tokens[pos++];
        let fragment;
        if (token === '(' || token === '(?:') {
          if (tokens[pos] === '?') throw new Error('不支持环视或命名分组');
          fragment = expression();
          pos++; // closing parenthesis, already syntax-checked
        } else if (/^\\[1-9k]/.test(token)) {
          throw new Error('不支持反向引用');
        } else if (['^', '$', '\\b', '\\B'].includes(token)) {
          fragment = next => state({ boundary: token, next });
        } else {
          const atom = new RegExp(token, 'iu');
          fragment = next => state({ atom, next });
        }
        if (/^[*+?{]/.test(tokens[pos] ?? '')) {
          fragment = repeat(fragment, tokens[pos++]);
          if (tokens[pos] === '?') pos++; // greedy and lazy have the same boolean result
        }
        parts.push(fragment);
      }
      branches.push(next => parts.reduceRight((tail, build) => build(tail), next));
      if (tokens[pos] !== '|') break;
      pos++;
    }
    // Count groups too, including empty groups under nested repetitions.
    return next => state({ branches: branches.map(build => build(next)) });
  }

  const accept = state({});
  const start = expression()(accept);
  let step = 0, budget = 16_000_000;
  return text => {
    let active = [], pending = [];
    for (let i = 0; ; ) {
      const ch = i < text.length ? String.fromCodePoint(text.codePointAt(i)) : '';
      step++;
      active.push(start);
      while (active.length) {
        const node = active.pop();
        if (node === accept) return true;
        if (node.seen === step) continue;
        node.seen = step;
        if (--budget < 0) throw new Error('匹配工作量超限，请缩小范围或简化表达式');
        if (node.branches) active.push(...node.branches);
        else if (node.atom) {
          if (ch && node.atom.test(ch)) pending.push(node.next);
        } else {
          const b = node.boundary;
          const ok = b === '^' ? i === 0 : b === '$' ? !ch
            : (/\w/iu.test(text[i - 1] ?? '') !== /\w/iu.test(ch)) === (b === '\\b');
          if (ok) active.push(node.next);
        }
      }
      if (!ch) return false;
      i += ch.length;
      [active, pending] = [pending, active];
    }
  };
}

const variable = /<ipv4>|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|\b(?:0x)?[\da-f]{8,}\b|\d+(?:\.\d+)?/gi;
function patternOf(message) {
  const newline = message.indexOf('\n');
  const first = newline < 0 ? message : message.slice(0, newline);
  return first.trim().replace(variable, value => {
    if (value === '<ipv4>') return value;
    if (value.includes('-')) return '<uuid>';
    return /[a-fx]/i.test(value) ? '<hex>' : '<num>';
  });
}

function searchFor(query, regex) {
  if (!query) return () => true;
  const keyword = query.toLowerCase();
  const test = regex ? compileSearch(query) : text => text.toLowerCase().includes(keyword);
  const normalized = !regex && /<(num|hex|uuid)>/.test(keyword);
  const masked = !regex && /<(email|ipv4|hex|uuid)>/.test(keyword);
  return entry => test(entry.message) || (entry.raw && entry.raw !== entry.message && test(entry.raw))
    || (normalized && test(patternOf(entry.message))) || (masked && test(patternOf(redactLogText(entry.message))));
}

function emptyCounts() {
  return Object.fromEntries(LOG_LEVELS.map(level => [level, 0]));
}

export function filterLogEntries(entries, options = {}) {
  const levels = new Set(options.levels ?? LOG_LEVELS);
  const window = options.timeWindow ?? options;
  const { start, end } = window;
  const hasStart = validTime(start), hasEnd = validTime(end);
  const matches = [], counts = emptyCounts();
  if (hasStart && hasEnd && start > end) return { entries: [], counts, error: '开始时间不能晚于结束时间' };
  try {
    const test = searchFor(String(options.query ?? options.keyword ?? ''), options.regex ?? options.useRegex);
    for (const entry of entries) {
      if (options.source && entry.source !== options.source) continue;
      if (options.starredOnly && !options.starredLines?.has(entry.line)) continue;
      if (hasStart || hasEnd) {
        if (!validTime(entry.timestamp) || (hasStart && entry.timestamp < start) || (hasEnd && entry.timestamp > end)) continue;
      }
      if (!test(entry)) continue;
      counts[entry.level]++;
      if (levels.has(entry.level)) matches.push(entry);
    }
    return { entries: matches, counts, error: null };
  } catch (err) {
    return { entries: [], counts: emptyCounts(), error: `正则表达式错误：${err.message}` };
  }
}

export function computeLogStats(entries) {
  const counts = emptyCounts(), patterns = new Map();
  let start = null, end = null, timed = 0;
  for (const { level, timestamp, message } of entries) {
    counts[level]++;
    if (validTime(timestamp)) {
      timed++;
      if (start === null || timestamp < start) start = timestamp;
      if (end === null || timestamp > end) end = timestamp;
    }
    const pattern = patternOf(message);
    if (pattern) patterns.set(pattern, (patterns.get(pattern) ?? 0) + 1);
  }
  const durationMs = timed ? end - start : 0;
  const histogram = [];
  if (timed) {
    const width = Math.ceil((durationMs + 1) / Math.min(12, timed));
    for (let t = start; t <= end; t += width) {
      histogram.push({ start: t, end: Math.min(end, t + width - 1), count: 0, errors: 0 });
    }
    for (const entry of entries) {
      if (!validTime(entry.timestamp)) continue;
      const bin = histogram[Math.floor((entry.timestamp - start) / width)];
      bin.count++;
      if (entry.level === 'ERROR') bin.errors++;
    }
  }
  const topPatterns = [...patterns].filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([pattern, count]) => ({ pattern, count }));
  const total = entries.length;
  return { total, counts, errorRate: total ? counts.ERROR / total : 0, start, end, durationMs, histogram, topPatterns };
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[\s\x00-\x1f]*[=+\-@＝＋－＠]|^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function exportFilteredLogs(entries, format = 'text') {
  if (format === 'json') return JSON.stringify(entries, null, 2);
  if (format === 'csv') {
    const rows = entries.map(({ line, timestamp, level, message }) => [
      line, validTime(timestamp) ? new Date(timestamp).toISOString() : '', level, message,
    ].map(csvCell).join(','));
    return ['line,timestamp,level,message', ...rows].join('\r\n');
  }
  return entries.map(entry => entry.raw ?? entry.message).join('\n');
}

function cleanPrefs(input) {
  const prefs = { levels: [...LOG_LEVELS], regex: false, timeWindow: 'all' };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return prefs;
  if (Object.hasOwn(input, 'levels') && Array.isArray(input.levels)) {
    const levels = LOG_LEVELS.filter(level => input.levels.includes(level));
    if (levels.length || !input.levels.length) prefs.levels = levels;
  }
  prefs.regex = Object.hasOwn(input, 'regex') && input.regex === true;
  const win = Object.hasOwn(input, 'timeWindow') && input.timeWindow;
  if (win && typeof win === 'object' && !Array.isArray(win)) {
    const start = Object.hasOwn(win, 'start') && validTime(win.start) ? win.start : null;
    const end = Object.hasOwn(win, 'end') && validTime(win.end) ? win.end : null;
    if ((start !== null || end !== null) && (start === null || end === null || start <= end)) {
      prefs.timeWindow = { start, end };
    }
  }
  return prefs;
}

export function serializeLogFilterPrefs(prefs) {
  return JSON.stringify(cleanPrefs(prefs));
}

export function deserializeLogFilterPrefs(json) {
  try {
    return cleanPrefs(JSON.parse(json));
  } catch {
    return cleanPrefs(null);
  }
}
