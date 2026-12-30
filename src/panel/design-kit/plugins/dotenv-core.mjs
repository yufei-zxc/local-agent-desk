const DEFAULT_LIMIT = 2000;
const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const UPPER_SNAKE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
const PORT = /(?:^|_)PORT$/i;
const BOOLEAN = /^(?:IS|HAS|USE|CAN|ENABLE|DISABLE|ALLOW|BOOL|BOOLEAN)(?:_|$)|(?:^|_)(?:ENABLED|DISABLED|BOOL|BOOLEAN|DEBUG)$/i;
const URL_KEY = /(?:^|_)(?:URL|URI)$/i;

const ISSUE_MESSAGES = {
  'missing-equals': '缺少赋值符号 =。',
  'invalid-key': '键名须以字母或下划线开头，只能包含字母、数字和下划线。',
  'unclosed-quote': '引号未闭合，请检查值的起止位置。',
  'trailing-content': '引号结束后只允许空白或注释。',
  'unquoted-space': '值中含空白，建议使用引号包裹。',
  'duplicate-key': '键名重复。',
  'line-limit': '超出行数上限，仅校验了部分内容。',
  'key-whitespace': '键名与 = 之间有空白，建议去除。',
  'key-case': '建议使用全大写蛇形命名 UPPER_SNAKE_CASE。',
  'invalid-port': '端口应为 1 到 65535 之间的整数。',
  'invalid-boolean': '布尔值建议使用 true、false、1 或 0。',
};

function issue(line, severity, code, message = ISSUE_MESSAGES[code]) {
  return { line, severity, code, message };
}

function typeHint(key, value) {
  if (PORT.test(key)) return 'port';
  if (BOOLEAN.test(key) || /^(?:true|false)$/i.test(value)) return 'bool';
  if (URL_KEY.test(key) || /^https?:\/\//i.test(value)) return 'url';
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return 'number';
  return 'text';
}

const ESCAPES = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };

// 仅在引号外识别注释。无引号值中的紧邻 # 可能是值的一部分。
function readValue(lines, start, rhs) {
  const trimmed = rhs.trimStart();
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'") {
    const index = rhs.search(/\s#/);
    const value = (index < 0 ? rhs : rhs.slice(0, index)).trim();
    const comment = index < 0 ? '' : rhs.slice(index + 1);
    return { value, quote: null, comment, end: start };
  }

  let value = '';
  let part = trimmed.slice(1);
  let end = start;
  for (;;) {
    let from = 0;
    for (let i = 0; i < part.length; i++) {
      if (part[i] === '\\' && i + 1 < part.length) {
        const next = part[++i];
        if (quote === '"' && Object.hasOwn(ESCAPES, next)) {
          value += part.slice(from, i - 1) + ESCAPES[next];
          from = i + 1;
        }
      } else if (part[i] === quote) {
        const tail = part.slice(i + 1).trimStart();
        if (tail && !tail.startsWith('#')) return { end, error: 'trailing-content' };
        return { value: value + part.slice(from, i), quote, comment: tail, end };
      }
    }
    if (quote === "'" || end + 1 >= lines.length) return { end, error: 'unclosed-quote' };
    value += part.slice(from) + '\n';
    part = lines[++end];
  }
}

// 校验和导出共用同一词法边界，跨行值内部的注释状文本不会成为独立注释。
function scan(text, maxLines, render) {
  const source = typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '';
  const limit = Number.isSafeInteger(maxLines) && maxLines >= 0 ? maxLines : DEFAULT_LIMIT;
  // 多读两段，区分末尾换行和实际超限的空行。
  const lines = source.split(/\r\n?|\n/, Math.min(limit + 2, 0xffffffff));
  const finalBreak = lines.length <= limit + 1 && lines.at(-1) === '';
  if (finalBreak) lines.pop();
  const truncated = lines.length > limit;
  if (truncated) lines.length = limit;

  const entries = [];
  const issues = [];
  const firstLine = new Map();
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    const rawLine = lines[i];
    const content = rawLine.trimStart();
    if (!content || content.startsWith('#')) {
      render?.(rawLine);
      continue;
    }

    const equals = content.indexOf('=');
    if (equals < 0) {
      issues.push(issue(line, 'error', 'missing-equals'));
      continue;
    }
    const left = content.slice(0, equals);
    const hasExport = /^export[\t ]+\S/.test(left);
    const key = (hasExport ? left.slice(6) : left).trim();
    // 即使键名非法，也要跳过整个值，避免将续行误判为配置或注释。
    const result = readValue(lines, i, content.slice(equals + 1));
    i = result.end;
    const valid = KEY.test(key);
    if (!valid) issues.push(issue(line, 'error', 'invalid-key'));
    if (result.error === 'unclosed-quote') {
      issues.push(issue(line, 'error', result.error));
      // 不将边界不明的后续文本带入模板。
      render = null;
      continue;
    }
    if (result.error === 'trailing-content') {
      issues.push(issue(line, 'error', result.error));
      continue;
    }
    if (!valid) continue;

    const { value, quote, comment } = result;
    if (!quote && /\s/.test(value)) {
      issues.push(issue(line, 'warning', 'unquoted-space'));
    }
    if (firstLine.has(key)) {
      issues.push(issue(line, 'warning', 'duplicate-key', `键名重复，首次出现在第 ${firstLine.get(key)} 行。`));
    } else {
      firstLine.set(key, line);
    }
    const entry = { line, key, value, quote, hasExport, rawLine };
    entries.push(entry);
    render?.(rawLine.slice(0, rawLine.length - content.length), entry, comment);
  }
  if (truncated) issues.push(issue(limit + 1, 'warning', 'line-limit', `超出 ${limit} 行上限，仅校验前 ${limit} 行。`));
  if (finalBreak && lines.length) render?.('');
  return { entries, issues, truncated };
}

export function parseDotenv(text, maxLines = DEFAULT_LIMIT) {
  return scan(text, maxLines);
}

export function generateExampleTemplate(text, options = {}) {
  const output = [];
  const { truncated } = scan(text, DEFAULT_LIMIT, (prefix, entry, comment) => {
    if (!entry) {
      output.push(prefix);
      return;
    }
    const hint = options?.showTypeHints === true ? ` # 示例: ${typeHint(entry.key, entry.value)}` : '';
    const suffix = comment ? ` ${comment}` : '';
    output.push(`${prefix}${entry.hasExport ? 'export ' : ''}${entry.key}=${hint}${suffix}`);
  });
  if (truncated) return '';
  return output.join(typeof text === 'string' && text.includes('\r\n') ? '\r\n' : '\n');
}

export function checkKeyNaming(entries) {
  const issues = [];
  for (const { line, key, value, rawLine } of entries) {
    if (key !== key.trim() || /^[^=]*\s=/.test(rawLine ?? '')) {
      issues.push(issue(line, 'info', 'key-whitespace'));
    }
    if (!UPPER_SNAKE.test(key.trim())) {
      issues.push(issue(line, 'info', 'key-case'));
    }
    if (!value) continue;
    if (PORT.test(key)) {
      if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
        issues.push(issue(line, 'warning', 'invalid-port'));
      }
    } else if (BOOLEAN.test(key) && !/^(?:true|false|0|1)$/i.test(value)) {
      issues.push(issue(line, 'warning', 'invalid-boolean'));
    }
  }
  return issues;
}

export function diffDotenv(templateParsed, targetParsed) {
  const groups = { missing: [], extra: [], empty: [], duplicated: [], matched: [] };
  const expected = new Map();
  const current = new Map();
  const duplicates = new Set();
  for (const { key, line } of templateParsed.entries) expected.set(key, line);
  for (const entry of targetParsed.entries) {
    if (current.has(entry.key)) duplicates.add(entry.key);
    current.set(entry.key, entry);
  }
  function record(status, key, line) {
    groups[status].push({ key, line, status });
  }
  for (const [key, line] of expected) {
    if (!current.has(key)) record('missing', key, line);
  }
  for (const [key, { value, line }] of current) {
    if (!expected.has(key)) record('extra', key, line);
    if (!value.trim()) record('empty', key, line);
    else if (expected.has(key)) record('matched', key, line);
    if (duplicates.has(key)) record('duplicated', key, line);
  }
  const summary = Object.fromEntries(Object.entries(groups).map(([name, items]) => [name, items.length]));
  return { ...groups, summary };
}

const REPORT_GROUPS = { missing: '缺失', extra: '多余', empty: '空值', duplicated: '重复键', matched: '已匹配' };
const LEVELS = { error: '错误', warning: '警告', info: '建议' };

function validKey(key) {
  return typeof key === 'string' && KEY.test(key);
}

function reportLine(line) {
  return Number.isSafeInteger(line) && line > 0 ? line : null;
}

export function buildMissingPatch(diff) {
  const keys = new Set();
  for (const item of diff?.missing ?? []) {
    const key = item?.key;
    if (validKey(key)) keys.add(key);
  }
  return Array.from(keys, key => `${key}=`).join('\n');
}

// 仅从已知规则重建说明。调用方传入的自由文本、原行和附加属性均不进入报告。
function reportIssues(items, fallback) {
  return items.map(({ line, key, severity, code, source }) => {
    const prefix = source === 'template' ? '模板：' : source === 'actual' ? '当前配置：' : '';
    const description = typeof code === 'string' && Object.hasOwn(ISSUE_MESSAGES, code) ? ISSUE_MESSAGES[code] : fallback;
    const level = typeof severity === 'string' && Object.hasOwn(LEVELS, severity) ? severity : 'info';
    const result = { line: reportLine(line), severity: level, message: prefix + description };
    if (validKey(key)) result.key = key;
    return result;
  });
}

export function exportAuditReport(diff, syntaxIssues = [], namingIssues = [], format = 'markdown') {
  const summary = {};
  const groups = {};
  for (const kind of Object.keys(REPORT_GROUPS)) {
    const rows = [];
    for (const item of diff?.[kind] ?? []) {
      const key = item?.key;
      if (validKey(key)) rows.push({ key, line: reportLine(item.line) });
    }
    groups[kind] = rows;
    summary[kind] = rows.length;
  }
  const syntax = reportIssues(syntaxIssues, '请检查赋值语法。');
  const naming = reportIssues(namingIssues, '请检查命名与格式。');
  summary.syntaxIssues = syntax.length;
  summary.namingIssues = naming.length;
  if (format === 'json') {
    return JSON.stringify({ summary, diff: groups, syntaxIssues: syntax, namingIssues: naming }, null, 2);
  }

  const counts = Object.entries(REPORT_GROUPS).map(([kind, label]) => `${label} ${summary[kind]}`);
  counts.push(`语法问题 ${syntax.length}`, `命名与格式 ${naming.length}`);
  const lines = ['# .env 体检报告', '', '## 汇总', '', counts.join(' · ')];
  for (const [kind, label] of Object.entries(REPORT_GROUPS)) {
    if (!groups[kind].length) continue;
    lines.push('', `## ${label}（${kind === 'missing' ? '模板' : '当前配置'}）`, '');
    for (const { key, line } of groups[kind]) lines.push(`- \`${key}\`${line ? ` · 第 ${line} 行` : ''}`);
  }
  for (const [label, items] of [['语法问题', syntax], ['命名与格式', naming]]) {
    lines.push('', `## ${label}`, '');
    if (!items.length) lines.push('无');
    for (const { line, key, severity, message } of items) {
      const position = line ? `第 ${line} 行 · ` : '';
      lines.push(`- ${LEVELS[severity]} · ${position}${key ? `\`${key}\` · ` : ''}${message}`);
    }
  }
  return lines.join('\n');
}

export function buildDemoPair() {
  return {
    template: [
      '# 应用', 'APP_NAME=', 'APP_PORT=', 'LOG_LEVEL=', '',
      '# 服务', 'API_BASE_URL=', 'ENABLE_METRICS=', 'CACHE_TTL_SECONDS=',
    ].join('\n'),
    actual: [
      '# 应用', 'APP_NAME="Garden Desk"', 'export APP_PORT=3000', 'LOG_LEVEL=info', 'LOG_LEVEL=debug', '',
      '# 服务', 'API_BASE_URL=https://example.invalid', 'ENABLE_METRICS=', 'UI_THEME=light', 'APP-MODE=local',
    ].join('\n'),
  };
}

function safePrefs(input) {
  const read = (name, fallback) => {
    const value = input && typeof input === 'object' ? Object.getOwnPropertyDescriptor(input, name)?.value : undefined;
    return typeof value === 'boolean' ? value : fallback;
  };
  return { showTypeHints: read('showTypeHints', false), maskValues: read('maskValues', true) };
}

export function serializePrefs(prefs) {
  return JSON.stringify(safePrefs(prefs));
}

export function deserializePrefs(json) {
  try {
    return safePrefs(typeof json === 'string' ? JSON.parse(json) : json);
  } catch {
    return safePrefs(null);
  }
}
