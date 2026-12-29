const DEFAULT_LIMIT = 200;
export const HISTORY_LIMIT = 15;

export const BUILTIN_PRESETS = Object.freeze([
  { id: 'brackets', label: '方括号参数', source: String.raw`\[([^\[\]\r\n]+)\]|【([^【】\r\n]+)】`, flags: 'g' },
  { id: 'template', label: '模板变量', source: String.raw`\{\{\s*([^{}\s]+)\s*\}\}`, flags: 'g' },
  { id: 'markdown', label: 'Markdown 链接', source: String.raw`\[([^\]\r\n]+)\]\(([^\s)]+)\)`, flags: 'g' },
  { id: 'tag', label: '#标签', source: String.raw`#([\w\u3400-\u9fff-]+)`, flags: 'g' },
  { id: 'hex', label: 'HEX 色值', source: String.raw`#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})\b`, flags: 'gi' },
  { id: 'url', label: 'URL', source: String.raw`https?://[^\s<>"'()，。！？]+`, flags: 'gi' },
  { id: 'version', label: '版本号', source: String.raw`\bv?(\d+)\.(\d+)\.(\d+)(?:-[\w.-]+)?\b`, flags: 'gi' },
].map(Object.freeze));

// 将组头、分支符与「原子 + 可选量词」区分开。转义、字符类都作为单个原子。
const groupOrBranch = String.raw`\((?:\?(?:<[=!]|<[^>]+>|[ims-]*:|[=!]))?|\|`;
const escaped = String.raw`\\(?:[pP]\{[\w=]+\}|u\{[\da-fA-F]+\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|[\s\S])`;
const characterClass = String.raw`\[(?:\\[\s\S]|[^\]\\])*\]`;
const repeat = String.raw`([+*?]|\{(\d+)(?:,(\d*))?\})?\??`;
const tokenSource = String.raw`(${groupOrBranch})|(${escaped}|${characterClass}|[\s\S])${repeat}`;

// 只检查明显的歧义：重复组中缺少固定分隔符的重复、通配重复、互为前缀的分支。
function hasBacktrackingRisk(source, unicode) {
  const tokens = new RegExp(tokenSource, unicode ? 'gu' : 'g');
  const stack = [];
  let group;

  function finishBranch(end) {
    group.ambiguous ||= group.repeat && (!group.fixed || group.wildcard);
    group.branches.push(source.slice(group.start, end));
    group.repeat = group.fixed = group.wildcard = false;
  }

  for (const token of source.matchAll(tokens)) {
    const [raw, open, atom, quantifier, min, max] = token;
    if (open === '|') {
      if (group) {
        finishBranch(token.index);
        group.start = token.index + 1;
      }
      continue;
    }
    if (open) {
      stack.push(group);
      group = { start: token.index + raw.length, branches: [], ambiguous: false };
      continue;
    }
    if (!group) continue;

    const repeats = quantifier === '+' || quantifier === '*' ||
      (min !== undefined && (max === '' || Number(max ?? min) > 1));
    const variable = repeats && (min === undefined || max === '' ||
      (max !== undefined && Number(min) !== Number(max)));
    let nested = false;
    if (atom === ')') {
      finishBranch(token.index);
      const alternatives = group.branches.sort();
      nested = group.ambiguous || alternatives.some((part, i) =>
        i > 0 && alternatives[i - 1] && part.startsWith(alternatives[i - 1]));
      if (nested && repeats) return true;
      group = stack.pop();
      if (!group) continue;
    }
    if (variable || nested) {
      group.repeat = true;
      if (atom === '.') group.wildcard = true;
    } else if (quantifier !== '?' && min !== '0' && !['^', '$', '\\b', '\\B'].includes(atom)) {
      group.fixed = true;
    }
  }
  return false;
}

function syntaxMessage(message) {
  if (/unterminated character class/i.test(message)) return '字符类缺少右方括号 ]';
  if (/unterminated group/i.test(message)) return '分组缺少右括号 )';
  if (/unmatched/i.test(message)) return '括号不成对';
  if (/nothing to repeat/i.test(message)) return '量词前缺少可重复的内容';
  if (/out of order/i.test(message)) return '范围的起始值不能大于结束值';
  if (/capture group name/i.test(message)) return '请检查命名捕获组的名称是否有效且唯一';
  if (/escape/i.test(message)) return '请检查转义字符';
  if (/flags/i.test(message)) return '当前环境不支持所选标志';
  return '请检查括号、量词和转义符';
}

export function compilePattern(source, flags = '') {
  const fail = error => ({ ok: false, error, regex: null });
  if (typeof source !== 'string') return fail('正则表达式必须是字符串。');
  if (typeof flags !== 'string') return fail('正则标志必须是字符串。');
  const unique = [...new Set(flags)].join('');
  const invalid = unique.replace(/[dgimsuvy]/g, '');
  if (invalid) return fail(`无效的正则标志「${invalid}」，可用标志为 d、g、i、m、s、u、v、y。`);
  if (unique.includes('u') && unique.includes('v')) return fail('正则标志 u 和 v 不能同时使用。');

  let regex;
  try {
    regex = new RegExp(source, unique);
  } catch (error) {
    return fail(`正则语法错误：${syntaxMessage(error.message)}。`);
  }
  if (hasBacktrackingRisk(source, regex.unicode || regex.unicodeSets)) {
    return fail('存在灾难性回溯风险：请简化嵌套量词或消除重复分支的前缀歧义。');
  }
  return { ok: true, error: '', regex, flags: regex.flags };
}

export function findMatches(source, flags, text, limit = DEFAULT_LIMIT) {
  const { ok, error, regex } = compilePattern(source, flags);
  const matches = [];
  const result = { ok, error, matches, truncated: false };
  if (!ok) return result;
  const input = String(text ?? '');
  const cap = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : DEFAULT_LIMIT;

  let match;
  while ((match = regex.exec(input)) !== null) {
    // 多探测一次，恰好达到上限而没有更多匹配时不算截断。
    if (matches.length === cap) {
      result.truncated = true;
      break;
    }
    matches.push({
      index: match.index,
      end: match.index + match[0].length,
      text: match[0],
      groups: match.slice(1),
      namedGroups: { ...match.groups },
    });
    if (!regex.global) break;
    if (!match[0].length) {
      // 与 AdvanceStringIndex 一致：u / v 模式下不能停在代理对中间。
      const pair = (regex.unicode || regex.unicodeSets) && input.codePointAt(regex.lastIndex) > 0xffff;
      regex.lastIndex += pair ? 2 : 1;
    }
  }
  return result;
}

// 在已收集的匹配上展开 JS 替换标记，避免原生全局 replace 越过匹配上限。
function expandReplacement(template, match, input) {
  const { text, index, end, groups, namedGroups } = match;
  const tokens = Object.keys(namedGroups).length
    ? /\$(\$|&|`|'|\d{1,2}|<[^>]*>)/g
    : /\$(\$|&|`|'|\d{1,2})/g;
  return template.replace(tokens, (raw, key) => {
    if (key === '$') return '$';
    if (key === '&') return text;
    if (key === '`') return input.slice(0, index);
    if (key === "'") return input.slice(end);
    if (key.startsWith('<')) {
      const name = key.slice(1, -1);
      return Object.hasOwn(namedGroups, name) ? namedGroups[name] ?? '' : '';
    }
    if (+key > 0 && +key <= groups.length) return groups[+key - 1] ?? '';
    if (key.length === 2 && +key[0] > 0 && +key[0] <= groups.length) {
      return (groups[+key[0] - 1] ?? '') + key[1];
    }
    return raw;
  });
}

export function previewReplace(source, flags, text, replacement = '', limit = DEFAULT_LIMIT) {
  const input = String(text ?? '');
  const template = String(replacement);
  const found = findMatches(source, flags, input, limit);
  const parts = [];
  let cursor = 0;
  for (const match of found.matches) {
    parts.push(input.slice(cursor, match.index), expandReplacement(template, match, input));
    cursor = match.end;
  }
  parts.push(input.slice(cursor));
  return { ...found, result: parts.join(''), count: found.matches.length };
}

const varName = String.raw`\s*([\p{L}_$][\p{L}\p{M}\p{N}_$.-]*)\s*`;
const placeholder = new RegExp(String.raw`\{\{${varName}\}\}|\[${varName}\]|(?<!\{)\{${varName}\}(?!\})`, 'gu');

export function extractPromptVars(text) {
  const variables = new Map();
  for (const match of String(text ?? '').matchAll(placeholder)) {
    const key = match[1] ?? match[2] ?? match[3];
    if (!variables.has(key)) variables.set(key, { name: key, count: 0, positions: [] });
    const entry = variables.get(key);
    entry.count++;
    entry.positions.push(match.index);
  }
  return [...variables.values()];
}

export function fillPromptVars(text, values) {
  const remaining = new Set();
  let filledCount = 0;
  // 回调返回值按原文插入，不展开 $& 等替换标记，也不再次扫描填入的占位符。
  const filled = String(text ?? '').replace(placeholder, (raw, double, square, single) => {
    const key = double ?? square ?? single;
    const value = values != null && Object.hasOwn(values, key) ? values[key] : undefined;
    if (value == null || value === '') {
      remaining.add(key);
      return raw;
    }
    filledCount++;
    return String(value);
  });
  return { text: filled, filledCount, remainingKeys: [...remaining] };
}

// JSON 双引号字符串在 JS 和 Python 中都可用。额外转义行分隔符和 HTML 结束标签。
function quoteSource(source) {
  return JSON.stringify(source).replace(/<(?=\/)|[\u2028\u2029]/g,
    ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

// 跳过字符类和字面转义，只改写两种引擎共有的命名组与反向引用。
const pythonGroups = new RegExp(String.raw`${characterClass}|\\k<([\p{ID_Continue}]+)>|${escaped}|\(\?<([\p{ID_Continue}]+)>`, 'gu');
const pythonFlags = { i: 're.IGNORECASE', m: 're.MULTILINE', s: 're.DOTALL' };

export function exportRegexSnippet(source, flags, lang) {
  const compiled = compilePattern(source, flags);
  if (!compiled.ok) return '';
  if (lang === 'js') return `const regex = new RegExp(${quoteSource(source)}, "${compiled.flags}");`;
  if (lang !== 'python') return '';

  const pattern = source.replace(pythonGroups, (raw, ref, name) => {
    if (name) return `(?P<${name}>`;
    if (ref) return `(?P=${ref})`;
    return raw;
  });
  const options = [...compiled.flags].map(flag => pythonFlags[flag]).filter(Boolean).join(' | ');
  return `import re\n\npattern = re.compile(${quoteSource(pattern)}${options ? `, ${options}` : ''})`;
}

function cleanHistory(entries) {
  const history = [];
  if (!Array.isArray(entries)) return history;
  const seen = new Set();
  for (const entry of entries) {
    if (typeof entry?.source !== 'string' || !entry.source || typeof entry.flags !== 'string') continue;
    const compiled = compilePattern(entry.source, entry.flags);
    if (!compiled.ok) continue;
    const key = `${compiled.flags}:${entry.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    history.push({ source: entry.source, flags: compiled.flags });
    if (history.length === HISTORY_LIMIT) break;
  }
  return history;
}

export function serializeHistory(entries) {
  return JSON.stringify(cleanHistory(entries));
}

export function deserializeHistory(raw) {
  try {
    return cleanHistory(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    return [];
  }
}
