const digits = /^[0-9]+$/;
const identifier = /^[0-9A-Za-z-]+$/;
const parts = ['major', 'minor', 'patch'];

function numericError(value) {
  if (value.length > 1 && value[0] === '0') return '数字不能有前导零';
  if (!Number.isSafeInteger(Number(value))) return '数字超过安全整数上限';
}

export function parseSemver(input) {
  const invalid = reason => ({ valid: false, reason });
  if (typeof input !== 'string' || !input) return invalid('请输入版本号');
  const version = input.startsWith('v') ? input.slice(1) : input;
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([^+]*))?(?:\+(.*))?$/.exec(version);
  if (!match) return invalid('格式应为 MAJOR.MINOR.PATCH，可附加 -预发布标识 和 +构建信息');

  const core = match.slice(1, 4);
  for (const value of core) {
    const reason = numericError(value);
    if (reason) return invalid(reason);
  }
  const prerelease = match[4]?.split('.') ?? [];
  const build = match[5]?.split('.') ?? [];
  for (const id of [...prerelease, ...build]) {
    if (!identifier.test(id)) return invalid('标识不能为空，且只能包含英文字母、数字和连字符');
  }
  for (const id of prerelease) {
    const reason = digits.test(id) && numericError(id);
    if (reason) return invalid(`预发布标识：${reason}`);
  }
  const [major, minor, patch] = core.map(Number);
  return { valid: true, raw: input, major, minor, patch, prerelease, build, version };
}

function requireVersion(input) {
  const parsed = parseSemver(input);
  if (!parsed.valid) throw new TypeError(parsed.reason);
  return parsed;
}

function compareParsed(a, b) {
  for (const part of parts) {
    if (a[part] !== b[part]) return a[part] < b[part] ? -1 : 1;
  }
  const left = a.prerelease;
  const right = b.prerelease;
  if (!left.length || !right.length) return Math.sign(right.length - left.length);
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const x = left[i];
    const y = right[i];
    if (x === y) continue;
    const xn = digits.test(x);
    const yn = digits.test(y);
    if (xn !== yn) return xn ? -1 : 1;
    if (xn) return Number(x) < Number(y) ? -1 : 1;
    return x < y ? -1 : 1; // ASCII order, independent of locale
  }
  return Math.sign(left.length - right.length);
}

export function compareSemver(a, b) {
  return compareParsed(requireVersion(a), requireVersion(b));
}

export function sortSemverList(versions, order = 'asc') {
  if (!['asc', 'desc'].includes(order)) throw new TypeError('排序方向应为 asc（升序）或 desc（降序）');
  const valid = [];
  const invalid = [];
  for (const raw of versions) {
    const parsed = parseSemver(raw);
    if (parsed.valid) valid.push(parsed);
    else invalid.push(raw);
  }
  // Reverse the comparison, not the array: keep ties stable in both directions.
  valid.sort(order === 'asc' ? compareParsed : (a, b) => compareParsed(b, a));
  return { sorted: valid.map(v => v.raw), invalid };
}

function increment(n) {
  if (n === Number.MAX_SAFE_INTEGER) throw new RangeError('升级后将超出安全整数上限');
  return n + 1;
}

function nextPrerelease(ids, preid) {
  if (preid !== undefined && (typeof preid !== 'string' || !identifier.test(preid) ||
      (digits.test(preid) && numericError(preid)))) {
    throw new TypeError('请输入单个有效的预发布标识，例如 rc');
  }
  if (!ids.length || (preid !== undefined && ids[0] !== preid)) return [preid ?? 'alpha', '0'];
  const next = [...ids];
  for (let i = next.length - 1; i >= 0; i--) {
    if (digits.test(next[i])) {
      next[i] = String(increment(Number(next[i])));
      return next;
    }
  }
  return [...next, '0'];
}

export function bumpSemver(input, releaseType, preid) {
  const current = requireVersion(input);
  let { major, minor, patch } = current;
  const isPre = current.prerelease.length > 0;
  let next = [];
  switch (releaseType) {
    case 'major':
    case 'premajor':
      if (releaseType === 'premajor' || !isPre || minor || patch) major = increment(major);
      minor = patch = 0;
      break;
    case 'minor':
    case 'preminor':
      if (releaseType === 'preminor' || !isPre || patch) minor = increment(minor);
      patch = 0;
      break;
    case 'patch':
    case 'prepatch':
    case 'prerelease':
      if (releaseType === 'prepatch' || !isPre) patch = increment(patch);
      break;
    case 'release':
      break;
    default:
      throw new TypeError('不支持的升级类型');
  }
  if (releaseType.startsWith('pre')) {
    next = nextPrerelease(releaseType === 'prerelease' ? current.prerelease : [], preid);
  }
  return `${major}.${minor}.${patch}` + (next.length ? `-${next.join('.')}` : '');
}

// A partial version denotes a prefix. Keep its precision so that ^0, ^0.0
// and ^0.0.0 can have distinct upper bounds without incrementing MAX_SAFE_INTEGER.
function rangeOperand(token) {
  const full = parseSemver(token);
  if (full.valid) return { base: full, precision: 3 };
  const fields = token.replace(/^v/, '').split('.');
  if (fields.length > 3) return null;
  const values = [];
  for (const field of fields) {
    if (/^[xX*]$/.test(field)) break;
    if (!digits.test(field) || numericError(field)) return null;
    values.push(Number(field));
  }
  if (fields.slice(values.length).some(field => !/^[xX*]$/.test(field))) return null;
  const [major = 0, minor = 0, patch = 0] = values;
  return { base: { major, minor, patch, prerelease: [] }, precision: values.length };
}

function hasPrefix(v, base, length) {
  return parts.slice(0, length).every(part => v[part] === base[part]);
}

function comparator(op, { base, precision }) {
  const lower = v => compareParsed(v, base) >= 0;
  const prefix = v => hasPrefix(v, base, precision);
  switch (op) {
    case '^': {
      const fixed = base.major ? 1 : base.minor ? 2 : 3;
      return v => lower(v) && hasPrefix(v, base, Math.min(fixed, precision));
    }
    case '~': return v => lower(v) && hasPrefix(v, base, Math.min(2, precision));
    case '>=': return lower;
    case '<': return v => !lower(v);
    case '>': return precision === 3 ? v => compareParsed(v, base) > 0 : v => lower(v) && !prefix(v);
    case '<=': return precision === 3 ? v => compareParsed(v, base) <= 0 : v => !lower(v) || prefix(v);
    default: return precision === 3 ? v => compareParsed(v, base) === 0 : prefix;
  }
}

// Compile once for batch testing. An invalid branch invalidates the whole range.
function compileParsedRange(range) {
  if (typeof range !== 'string') return null;
  const alternatives = [];
  for (const clause of range.split('||')) {
    const tokens = clause.trim().split(/\s+/);
    const checks = [];
    const allowedPre = [];
    for (let i = 0; i < tokens.length; i++) {
      const [, op = '', rest] = /^(>=|<=|[~^<>=])?(.*)$/.exec(tokens[i]);
      const value = rest || tokens[++i];
      if (!value) return null;
      const operand = rangeOperand(value);
      if (!operand) return null;
      checks.push(comparator(op, operand));
      if (operand.base.prerelease.length) allowedPre.push(operand.base);
    }
    alternatives.push(v => checks.every(test => test(v)) &&
      (!v.prerelease.length || allowedPre.some(base => hasPrefix(v, base, 3))));
  }
  return v => v.valid && alternatives.some(test => test(v));
}

export function compileRange(range) {
  const test = compileParsedRange(range);
  return test && (version => test(parseSemver(version)));
}

export function satisfiesRange(version, range) {
  return compileRange(range)?.(version) ?? false;
}

// The batch view needs per-version results; a maximum-only scan needs constant space.
function scanRange(versions, range, includeResults) {
  const test = compileParsedRange(range);
  if (!test) return null;
  let highest = null;
  let matched = 0;
  const results = includeResults ? [] : null;
  for (const version of versions) {
    const parsed = parseSemver(version);
    const pass = test(parsed);
    if (pass) {
      matched++;
      if (!highest || compareParsed(parsed, highest) > 0) highest = parsed;
    }
    results?.push({ version, valid: parsed.valid, pass });
  }
  return { results, matched, highest: highest?.raw ?? null };
}

export function analyzeRange(versions, range) {
  return scanRange(versions, range, true);
}

export function maxSatisfyingVersion(versions, range) {
  return scanRange(versions, range, false)?.highest ?? null;
}

const sections = [
  ['breaking', '破坏性变更'], ['feat', '新增功能'], ['fix', '问题修复'],
  ['perf', '性能优化'], ['docs', '文档更新'], ['refactor', '代码重构'],
  ['test', '测试'], ['chore', '日常维护'],
];

export const commitTypes = Object.freeze(sections.map(([type]) => type).filter(type => type !== 'breaking'));

export function parseConventionalCommit(line) {
  if (typeof line !== 'string') return null;
  const match = /^([a-z]+)(?:\(([^()\r\n\u2028\u2029]+)\))?(!)?:[ \t]+(.+)$/.exec(line.trim());
  if (!match || !commitTypes.includes(match[1]) || (match[2] && !match[2].trim())) return null;
  const [, type, scope = '', bang, description] = match;
  return { type, scope: scope.trim(), breaking: !!bang, description };
}

export function formatConventionalCommit(options) {
  const { type, scope = '', breaking = false, summary } = options ?? {};
  if (!commitTypes.includes(type)) throw new TypeError(`提交类型应为 ${commitTypes.join('、')} 之一`);
  if (typeof scope !== 'string' || /[()\r\n\u2028\u2029]/.test(scope)) {
    throw new TypeError('提交范围应为单行文本，不能包含括号');
  }
  if (typeof breaking !== 'boolean') throw new TypeError('破坏性标记应为布尔值');
  if (typeof summary !== 'string' || !summary.trim()) throw new TypeError('提交摘要不能为空');
  if (/[\r\n\u2028\u2029]/.test(summary)) throw new TypeError('提交摘要不能包含换行');
  const area = scope.trim();
  return `${type}${area ? `(${area})` : ''}${breaking ? '!' : ''}: ${summary.trim()}`;
}

export function buildChangelogMarkdown(version, dateStr, commitLines, { autoBump = false } = {}) {
  const current = requireVersion(version);
  const lines = typeof commitLines === 'string' ? commitLines.split(/\r?\n/) : commitLines;
  if (!Array.isArray(lines)) throw new TypeError('提交记录须为字符串或行数组');
  const groups = Object.fromEntries(sections.map(([key]) => [key, []]));
  const ignored = [];
  let count = 0;
  for (const line of lines) {
    if (typeof line === 'string' && !line.trim()) continue;
    const commit = parseConventionalCommit(line);
    if (!commit) {
      ignored.push(line);
      continue;
    }
    groups[commit.breaking ? 'breaking' : commit.type].push(commit);
    count++;
  }
  const suggestedBump = groups.breaking.length ? 'major' : groups.feat.length ? 'minor'
    : groups.fix.length || groups.perf.length ? 'patch' : null;
  const target = autoBump && suggestedBump ? bumpSemver(version, suggestedBump) : current.version;
  const output = [`## [${target}] - ${dateStr}`];
  for (const [key, title] of sections) {
    if (!groups[key].length) continue;
    output.push('', `### ${title}`, '');
    for (const { scope, description } of groups[key]) {
      output.push(`- ${scope ? `**${scope}**: ` : ''}${description}`);
    }
  }
  return { markdown: output.join('\n') + '\n', version: target, suggestedBump, groups, count, ignored };
}
