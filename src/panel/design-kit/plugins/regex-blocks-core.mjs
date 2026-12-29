// Data shared by the palette and the compiler. User-supplied strings never become source code.
const readonlyList = items => Object.freeze(items.map(item => Object.freeze(item)));

export const BLOCK_TYPES = readonlyList([
  { type: 'start', label: '整行开头', symbol: '^', example: '^ABC', source: '^', meaning: '从整行的开头开始' },
  { type: 'end', label: '整行结尾', symbol: '$', example: 'ABC$', source: '$', meaning: '到整行的末尾结束' },
  { type: 'digit', label: '数字', symbol: '\\d', example: '7', source: '\\d', meaning: '匹配一个数字（0–9）' },
  { type: 'letter', label: '字母', symbol: 'Aa', example: 'B', source: '[A-Za-z]', meaning: '匹配一个英文字母' },
  { type: 'alnum', label: '字母数字', symbol: 'A1', example: 'a 或 7', source: '[A-Za-z0-9]', meaning: '匹配一个英文字母或数字' },
  { type: 'han', label: '汉字', symbol: '汉', example: '字', source: '[\\u3400-\\u4DBF\\u4E00-\\u9FFF]', meaning: '匹配一个常用汉字或扩展 A 区汉字' },
  { type: 'any', label: '任意字符', symbol: '.', example: '☆', source: '.', meaning: '匹配一个非换行字符' },
  { type: 'space', label: '空白', symbol: '\\s', example: '空格或制表符', source: '\\s', meaning: '匹配一个空白字符，包括换行' },
  { type: 'literal', label: '字面文本', symbol: 'Tt', example: 'TASK-' },
  { type: 'optional', label: '可选分组', symbol: '( )?', example: 'www.' },
  { type: 'prefix', label: '常用前缀', symbol: '://', example: 'https://' },
  { type: 'quantifier', label: '量词', symbol: '{n}', example: '恰好 4 次' },
]);

export const PREFIXES = Object.freeze(['https://', 'http://', 'www.', 'ftp://', '+86', '0x', '#', '@']);
export const MAX_SAMPLE_LENGTH = 4000;
export const BUILDER_RECIPES = readonlyList([
  {
    id: 'task-id', label: '任务编号', description: '固定前缀 TASK- 后接四位数字。', sample: 'TASK-0001',
    blocks: readonlyList([
      { type: 'start' }, { type: 'literal', text: 'TASK-' }, { type: 'digit' },
      { type: 'quantifier', mode: 'exact', count: 4 }, { type: 'end' },
    ]),
  },
  {
    id: 'han-label', label: '中文标签括号', description: '用中文方括号包住 2 至 8 个汉字。', sample: '【虚构标签】',
    blocks: readonlyList([
      { type: 'start' }, { type: 'literal', text: '【' }, { type: 'han' },
      { type: 'quantifier', mode: 'range', min: 2, max: 8 }, { type: 'literal', text: '】' }, { type: 'end' },
    ]),
  },
  {
    id: 'log-line', label: '日期前缀日志行', description: '日期外形 YYYY-MM-DD 后接空白和 1 至 120 个正文字符。',
    sample: '2099-01-01 DEMO 模拟日志',
    blocks: readonlyList([
      { type: 'start' }, { type: 'digit' }, { type: 'quantifier', mode: 'exact', count: 4 },
      { type: 'literal', text: '-' }, { type: 'digit' }, { type: 'quantifier', mode: 'exact', count: 2 },
      { type: 'literal', text: '-' }, { type: 'digit' }, { type: 'quantifier', mode: 'exact', count: 2 },
      { type: 'space' }, { type: 'any' }, { type: 'quantifier', mode: 'range', min: 1, max: 120 }, { type: 'end' },
    ]),
  },
]);

const byType = new Map(BLOCK_TYPES.map(block => [block.type, block]));
const lineEscapes = { '\n': '\\n', '\r': '\\r', '\t': '\\t', '\u2028': '\\u2028', '\u2029': '\\u2029' };

export function escapeRegexLiteral(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\/\r\n\t\u2028\u2029]/g,
    char => lineEscapes[char] ?? `\\${char}`);
}

function repeatNumber(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return NaN;
  return /^\d{1,4}$/.test(value) ? Number(value) : NaN;
}

function repeatSpec(block) {
  switch (block.mode ?? 'exact') {
    case 'oneOrMore': return ['+', '前一项至少出现一次'];
    case 'zeroOrMore': return ['*', '前一项可出现零次或多次'];
    case 'exact': {
      const count = repeatNumber(block.count ?? 1);
      if (count <= MAX_SAMPLE_LENGTH) return [`{${count}}`, `前一项恰好出现 ${count} 次`];
      break;
    }
    case 'range': {
      const min = repeatNumber(block.min);
      const max = repeatNumber(block.max);
      if (min <= max && max <= MAX_SAMPLE_LENGTH) return [`{${min},${max}}`, `前一项出现 ${min} 至 ${max} 次`];
    }
  }
  return null;
}

export function compileBlocks(blocks, flags = '') {
  const { pattern, flags: normalized, explanation, warnings } = compileBlockDetails(blocks, flags);
  return { pattern, flags: normalized, explanation, warnings };
}

// Keep the source, labels and controls aligned even while a field is being edited.
export function compileBlockDetails(blocks, flags = '') {
  const parts = [];
  const explanation = [];
  const warnings = new Set();
  const normalized = [...'gimsu'].filter(flag => String(flags).includes(flag)).join('');
  if (normalized.length !== String(flags).length) warnings.add('已忽略重复或不支持的修饰符。');
  let previous = null;
  let openRepeats = 0;

  function skip(reason) {
    warnings.add(reason);
    parts.push('');
    explanation.push(`已跳过：${reason}`);
    previous = null;
  }

  for (const block of blocks) {
    const def = byType.get(block?.type);
    if (!def) {
      skip('无法识别这块积木。');
      continue;
    }
    const { type } = def;
    if ((type === 'start' && parts.length) || (previous === 'end' && type !== 'quantifier')) {
      warnings.add('行首和行尾通常放在整条表达式的两端。');
    }
    if (type === 'quantifier') {
      if (previous === 'optional' || previous === 'quantifier') {
        skip('相邻或嵌套量词容易引发回溯，请只保留一个。');
        continue;
      }
      if (!previous || previous === 'start' || previous === 'end') {
        skip('请把量词放在要重复的字符或文本后面。');
        continue;
      }
      const repeat = repeatSpec(block);
      if (!repeat) {
        skip('次数请填 0 至 4000 的整数，且下限不能大于上限。');
        continue;
      }
      if (previous === 'literal' || previous === 'prefix') {
        const text = parts.pop();
        parts.push(`(?:${text})`);
      }
      if (repeat[0] === '+' || repeat[0] === '*') {
        openRepeats++;
        if (previous === 'any' || openRepeats > 1) {
          warnings.add('匹配范围较宽，长文本可能产生较多回溯，建议限定重复次数。');
        }
      }
      parts.push(repeat[0]);
      explanation.push(repeat[1]);
    } else if (type === 'literal' || type === 'optional' || type === 'prefix') {
      const text = type === 'prefix' ? block.value ?? PREFIXES[0] : String(block.text ?? '');
      if (!text || (type === 'prefix' && !PREFIXES.includes(text))) {
        skip(type === 'prefix' ? '请选择列表中的前缀。' : '请填写要匹配的文本。');
        continue;
      }
      const escaped = escapeRegexLiteral(text);
      parts.push(type === 'optional' ? `(?:${escaped})?` : escaped);
      explanation.push(type === 'optional' ? `「${text}」整组可有可无` :
        type === 'prefix' ? `匹配前缀「${text}」` : `匹配文本「${text}」`);
    } else {
      parts.push(def.source);
      explanation.push(type === 'any' && normalized.includes('s') ? '匹配一个字符，包括换行' : def.meaning);
    }
    previous = type;
  }
  return { pattern: parts.join(''), flags: normalized, explanation, warnings: [...warnings], parts };
}

function validFlags(flags) {
  return typeof flags === 'string' && /^[gimsu]*$/.test(flags) && new Set(flags).size === flags.length;
}

// Both directions use the same schema. Editing may temporarily leave invalid
// rows in the builder, but a saved plan must never silently drop one of them.
function planError(blocks, flags) {
  if (!validFlags(flags)) return '修饰符 flags 只能包含不重复的 g、i、m、s、u。';
  if (!Array.isArray(blocks) || !blocks.length || blocks.length > 256) return '方案应包含 1 至 256 块积木。';
  for (const [index, block] of blocks.entries()) {
    const at = `第 ${index + 1} 块积木：`;
    if (!byType.has(block?.type) || !Object.hasOwn(block, 'type')) return at + '未知的积木类型。';
    const keys = ['type'];
    if (block.type === 'literal' || block.type === 'optional') {
      keys.push('text');
      if (typeof block.text !== 'string' || !block.text || block.text.length > 1024 || /[\0\r\n]/.test(block.text)) {
        return at + '请填写 1 至 1024 个字符的单行文本。';
      }
    } else if (block.type === 'prefix') {
      keys.push('value');
      if (!PREFIXES.includes(block.value)) return at + '前缀不在可选列表中。';
    } else if (block.type === 'quantifier') {
      keys.push('mode');
      if (block.mode === 'range') keys.push('min', 'max');
      if (block.mode === 'exact' || block.mode === undefined) keys.push('count');
      if (block.mode === null || (keys.includes('count') && block.count == null) || !repeatSpec(block)) {
        return at + '量词无效，请检查类型及 0 至 4000 的次数范围。';
      }
    }
    if (Object.keys(block).some(key => !keys.includes(key))) return at + '包含不支持的字段。';
  }
  const { parts, pattern } = compileBlockDetails(blocks, flags);
  if (parts.includes('')) return '量词位置无效，请将它放在可重复的积木后面。';
  if (pattern.length > 4096) return '方案生成的表达式超过 4096 个字符。';
  return null;
}

export function exportBlocksJson(blocks, flags = '') {
  const error = planError(blocks, flags);
  if (error) throw new TypeError(error);
  return JSON.stringify({ version: 1, blocks, flags });
}

export function importBlocksJson(jsonText) {
  const fail = error => ({ ok: false, blocks: [], flags: '', error });
  if (typeof jsonText !== 'string' || jsonText.length > 65536) return fail('请提供不超过 65536 个字符的 JSON 文本。');
  let plan;
  try {
    plan = JSON.parse(jsonText);
  } catch {
    return fail('JSON 格式损坏，请检查引号、逗号和括号。');
  }
  if (!plan || typeof plan !== 'object' || Array.isArray(plan) ||
      Object.keys(plan).some(key => !['version', 'blocks', 'flags'].includes(key))) {
    return fail('方案 JSON 结构不正确，请使用积木方案格式。');
  }
  const { version = 1, blocks, flags = '' } = plan;
  if (version !== 1) return fail('不支持此积木方案版本。');
  const error = planError(blocks, flags);
  return error ? fail(error) : { ok: true, blocks, flags, error: null };
}

const raw = String.raw;
const octet = raw`(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)`;
const versionNumber = raw`(?:0|[1-9]\d*)`;
const preRelease = raw`(?:${versionNumber}|[0-9]*[A-Za-z-][0-9A-Za-z-]*)`;
// Avoid lookahead so the calendar check also works in grep -E.
const year = raw`(?:[1-9]\d{3}|0[1-9]\d{2}|00[1-9]\d|000[1-9])`;
const nonzeroMultipleOfFour = '(?:0[48]|[2468][048]|[13579][26])';
const leapYear = raw`(?:\d\d${nonzeroMultipleOfFour}|${nonzeroMultipleOfFour}00)`;
const pathSegment = '[A-Za-z0-9_~-][A-Za-z0-9._~-]*';

export const REGEX_PRESETS = readonlyList([
  {
    id: 'email', label: '邮箱地址', category: '联系与编号', flags: 'i',
    description: '常见英文邮箱格式，支持加号和多级域名。',
    pattern: raw`^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`,
    positive: ['demo+test', 'example.invalid'].join('@'), negative: ['demo..test', 'example.invalid'].join('@'),
  },
  {
    id: 'mobile', label: '手机号', category: '联系与编号', flags: '',
    description: '11 位大陆手机号格式，第二位为 3 至 9。',
    pattern: raw`^1[3-9]\d{9}$`, positive: '140' + '00000000', negative: '100' + '00000000',
  },
  {
    id: 'id18', label: '18 位格式', category: '联系与编号', flags: 'i',
    description: '17 位数字加一位数字或 X，仅检查外形。',
    pattern: raw`^\d{17}[0-9x]$`, positive: '00000000000000000X', negative: '00000000000000000Z',
  },
  {
    id: 'date', label: '日期 YYYY-MM-DD', category: '日期时间', flags: '',
    description: '四位年份的公历日期，区分大小月与闰年。',
    pattern: raw`^(?:${year}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-8]))|${leapYear}-02-29)$`,
    positive: '2400-02-29', negative: '2300-02-29',
  },
  {
    id: 'time', label: '时间 HH:mm', category: '日期时间', flags: '',
    description: '24 小时制，小时和分钟均为两位数。',
    pattern: raw`^(?:[01]\d|2[0-3]):[0-5]\d$`, positive: '00:07', negative: '24:00',
  },
  {
    id: 'ipv4', label: 'IPv4 地址', category: '网络地址', flags: '',
    description: '四段 0 至 255 的十进制数，不含多余前导零。',
    pattern: raw`^(?:${octet}\.){3}${octet}$`, positive: '192.0.2.42', negative: '192.0.2.256',
  },
  {
    id: 'port', label: '端口号', category: '网络地址', flags: '',
    description: '匹配 1 至 65535，不带前导零。',
    pattern: raw`^(?:[1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5])$`,
    positive: '65535', negative: '65536',
  },
  {
    id: 'hex', label: '十六进制颜色', category: '开发常用', flags: 'i',
    description: '以 # 开头的 3 位或 6 位 RGB 色值。',
    pattern: '^#(?:[0-9a-f]{3}|[0-9a-f]{6})$', positive: '#0ead88', negative: '#0ead8g',
  },
  {
    id: 'semver', label: 'SemVer 版本号', category: '开发常用', flags: '',
    description: '语义化版本号，支持预发布标识和构建信息。',
    pattern: raw`^${versionNumber}\.${versionNumber}\.${versionNumber}(?:-${preRelease}(?:\.${preRelease})*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$`,
    positive: '0.0.1-demo.1+test', negative: '0.0.1-demo.01',
  },
  {
    id: 'markdown', label: 'Markdown 标题', category: '文本格式', flags: 'm',
    description: '提取以 1 至 6 个 # 和空白开头的非空标题行。',
    pattern: raw`^#{1,6}[ \t]+\S[^\r\n]*$`, positive: '## 示例标题', negative: '####### 示例标题',
  },
  {
    id: 'chinese', label: '中文字符', category: '文本格式', flags: '',
    description: '仅含常用汉字和扩展 A 区汉字，不含标点。',
    pattern: `^${byType.get('han').source}+$`, positive: '虚构示例', negative: '虚构示例！',
  },
  {
    id: 'path', label: 'URL 安全路径', category: '网络地址', flags: '',
    description: '以 / 开头的简单 ASCII 路径，排除点开头的路径段及查询串。',
    pattern: `^/(?:${pathSegment}(?:/${pathSegment})*/?)?$`, positive: '/demo/test.svg', negative: '/demo/../test.svg',
  },
  {
    id: 'slug', label: 'Slug 短链接名', category: '开发常用', flags: '',
    description: '小写英文字母或数字组成的短名，段间用单个连字符连接。',
    pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', positive: 'demo-page-01', negative: 'demo--page',
  },
  {
    id: 'username', label: '用户名', category: '联系与编号', flags: '',
    description: '3 至 16 位，英文字母开头，可含数字和下划线。',
    pattern: raw`^[A-Za-z][A-Za-z0-9_]{2,15}$`, positive: 'demo_000', negative: '0_demo',
  },
  {
    id: 'zip', label: '邮编', category: '联系与编号', flags: '',
    description: '六位数字邮编格式，允许前导零。',
    pattern: raw`^\d{6}$`, positive: '000000', negative: '00000',
  },
  {
    id: 'html', label: 'HTML 标签匹配', category: '开发常用', flags: 'i',
    description: '匹配一对同名简单标签，内容为纯文本，不解析嵌套。',
    pattern: raw`^<([a-z][a-z0-9:-]*)(?:\s+[^<>]*)?>[^<>]*</\1>$`,
    positive: '<demo>示例</demo>', negative: '<demo>示例</test>',
  },
]);

const presetSources = new Set(REGEX_PRESETS.map(preset => preset.pattern));

// Convert the builder's JS dialect to line-oriented ERE. Consume escapes as
// tokens so a literal backslash followed by "d" stays literal.
function grepSource(source) {
  const classes = { d: '0-9', s: '[:space:]', w: '[:alnum:]_' };
  const han = byType.get('han').source;
  const unsupported = () => { throw new TypeError('此语法不能直接转换为单行 grep ERE 片段。'); };
  let inClass = false;
  let result = '';
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (!inClass && source.startsWith(han, i)) {
      result += '[\u3400-\u4DBF\u4E00-\u9FFF]';
      i += han.length - 1;
    } else if (!inClass && source.startsWith(raw`[^\r\n]`, i)) {
      result += '.';
      i += 6;
    } else if (!inClass && source.startsWith('(?', i)) {
      if (source[i + 2] !== ':') unsupported();
      result += '(';
      i += 2;
    } else if (ch === '\\') {
      const key = source[++i];
      const body = classes[key.toLowerCase()];
      if (body) {
        const negative = key === key.toUpperCase();
        if (negative && inClass) unsupported();
        result += inClass ? body : `[${negative ? '^' : ''}${body}]`;
      } else if (key === '/') result += '/';
      else if (key === 't') result += '\t';
      else if (/[a-zA-Z0]/.test(key)) unsupported();
      else result += `\\${key}`;
    } else {
      if (ch === '[') inClass = true;
      if (ch === ']') inClass = false;
      result += ch;
    }
  }
  return result;
}

export function formatCodeSnippet(pattern, flags = '', lang = 'js') {
  if (typeof pattern !== 'string' || pattern.includes('\0') || pattern.length > 4096 || !validFlags(flags)) {
    throw new TypeError('请检查正则表达式长度、内容和修饰符。');
  }
  let regex;
  try {
    regex = new RegExp(pattern, flags);
  } catch {
    throw new TypeError('正则表达式无效，无法生成片段。');
  }
  if (lang === 'js') return `const regex = ${regex};`;
  if (lang === 'python') {
    const options = ['re.ASCII'];
    if (flags.includes('i')) options.push('re.IGNORECASE');
    if (flags.includes('m')) options.push('re.MULTILINE');
    if (flags.includes('s')) options.push('re.DOTALL');
    const quoted = JSON.stringify(pattern).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
    return `import re; regex = re.compile(${quoted}, ${options.join(' | ')})`;
  }
  if (lang === 'grep') {
    const options = (flags.includes('i') ? ' -i' : '') + (flags.includes('g') ? ' -o' : '');
    const quoted = grepSource(regex.source).replaceAll("'", "'\\''");
    return `grep -E${options} -- '${quoted}'`;
  }
  throw new TypeError('片段语言仅支持 js、python 或 grep。');
}

// Conservative preflight for custom expressions. Skip escapes and classes, and
// track whether a group contains a choice or repeat before allowing a suffix.
// This is a guard for the builder's small grammar, not a general RegExp timeout.
function excessiveBacktracking(source, flags, length) {
  if (presetSources.has(source)) return false;
  // An unanchored expression may have to try again at each input position.
  const anchored = source.startsWith('^') && !flags.includes('m') && !source.includes('|');
  const budget = anchored ? 1000000 : Math.max(length + 1, 4000000 / (length + 1));
  const groups = [false];
  let inClass = false;
  let complexAtom = false;
  let choices = 1;
  let expanded = 1;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\') {
      if (!inClass && /[1-9k]/.test(source[i + 1])) return true;
      i++;
      complexAtom = false;
    } else if (inClass) {
      if (ch === ']') inClass = false;
    } else if (ch === '[') {
      inClass = true;
      complexAtom = false;
    } else if (ch === '(') {
      if (source.startsWith('(?:', i)) i += 2;
      else if (source[i + 1] === '?') return true;
      groups.push(false);
      complexAtom = false;
    } else if (ch === ')') {
      complexAtom = groups.pop();
      if (complexAtom) groups[groups.length - 1] = true;
    } else if (ch === '|') {
      groups[groups.length - 1] = true;
      choices *= 2;
      complexAtom = false;
    } else {
      const range = ch === '{' && /^\{(\d+)(?:,(\d*))?\}/.exec(source.slice(i));
      if (range || ch === '*' || ch === '+' || ch === '?') {
        if (complexAtom) return true;
        const min = range ? Number(range[1]) : Number(ch === '+');
        const max = range ? Number(range[2] ?? min) : ch === '?' ? 1 : length;
        const open = range && range[2] === '';
        if (min > MAX_SAMPLE_LENGTH || max > MAX_SAMPLE_LENGTH) return true;
        expanded += min;
        choices *= 1 + Math.max(0, Math.min(length, open ? length : max) - min);
        groups[groups.length - 1] = true;
        if (range) i += range[0].length - 1;
        if (source[i + 1] === '?') i++;
      }
      complexAtom = false;
    }
    if (choices > budget || expanded > 16000) return true;
  }
  return false;
}

export function testPatternSafely(pattern, flags = '', sample = '') {
  const fail = error => ({ ok: false, matches: [], error });
  if (typeof sample !== 'string' || sample.length > MAX_SAMPLE_LENGTH) {
    return fail('试测文本最多 4000 个字符，请缩短后再试。');
  }
  if (typeof pattern !== 'string' || pattern.length > 4096) return fail('表达式过长，请控制在 4096 个字符以内。');
  if (!validFlags(flags)) {
    return fail('正则修饰符无效，请使用不重复的 g、i、m、s、u。');
  }
  try {
    const regex = new RegExp(pattern, flags);
    if (excessiveBacktracking(pattern, flags, sample.length)) {
      return fail('表达式结构较复杂，已暂停试测以避免过多回溯。请简化分组或量词。');
    }
    const matches = flags.includes('g') ? sample.match(regex) ?? [] : regex.exec(sample)?.slice(0, 1) ?? [];
    return { ok: true, matches, error: null };
  } catch {
    return fail('正则表达式无效，请检查括号、转义和量词的位置。');
  }
}
