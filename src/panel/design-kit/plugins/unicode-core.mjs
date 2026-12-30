export const GRAPHEME_LIMIT = 200;
const encoder = new TextEncoder();
const hex = (value, width = 0) => value.toString(16).toUpperCase().padStart(width, '0');
const unicodeHex = value => `U+${hex(value, 4)}`;
const byteHex = Array.from({ length: 256 }, (_, n) => hex(n, 2));

export const SAMPLE_TEXTS = Object.freeze([
  { label: '中文混排', text: '你好，Unicode! 🚀' },
  { label: '隐形字符', text: '你\u200B好\uFEFF，Web\u00A0👋' },
  { label: '复合 Emoji', text: '👩🏽‍💻 👨‍👩‍👧‍👦 🇨🇳 🏳️‍🌈' },
  { label: '全角与音标', text: 'ＡＢＣ\u3000Cafe\u0301 ①' },
].map(Object.freeze));

// Keep the detection and cleaning rules together. Ordinary spaces, TAB, LF,
// CR, combining accents and emoji presentation selectors are not dirt.
const issues = new Map();
function issue(cp, name, label, risk, kind = 'invisible') {
  issues.set(cp, { name, label, risk, kind });
}

issue(0x00AD, 'SHY', '软连字符', '换行时可能出现意外连字符。');
issue(0x034F, 'CGJ', '组合字素连接符', '可能改变组合标记的排序。');
issue(0x180E, 'MVS', '蒙古文元音分隔符', '不可见，可能影响蒙古文排版。');
issue(0x200B, 'ZWSP', '零宽空格', '看似相同的名称可能无法匹配。');
issue(0x200C, 'ZWNJ', '零宽非连接符', '阻止字符连写，可能影响搜索和比较。');
issue(0x200D, 'ZWJ', '零宽连接符', '可连接复合 Emoji；移除可能使其拆散。');
issue(0x2060, 'WJ', '单词连接符', '阻止换行，可能导致匹配失败。');
issue(0xFEFF, 'BOM', '字节序标记', '混入正文可能使首字段或标识符解析失败。');

for (const [cp, name, label] of [
  [0x00A0, 'NBSP', '不换行空格'], [0x2007, 'FIGSP', '数字空格'],
  [0x2009, 'THINSP', '细空格'], [0x200A, 'HAIRSP', '极细空格'],
  [0x202F, 'NNBSP', '窄不换行空格'], [0x3000, 'IDSP', '全角空格'],
]) issue(cp, name, label, '与普通空格编码不同，可能影响分词或对齐。', 'space');

for (const [cp, name, label] of [
  [0x061C, 'ALM', '阿拉伯字母标记'], [0x200E, 'LRM', '左至右标记'],
  [0x200F, 'RLM', '右至左标记'], [0x202A, 'LRE', '左至右嵌入'],
  [0x202B, 'RLE', '右至左嵌入'], [0x202C, 'PDF', '结束方向格式'],
  [0x202D, 'LRO', '左至右覆盖'], [0x202E, 'RLO', '右至左覆盖'],
  [0x2066, 'LRI', '左至右隔离'], [0x2067, 'RLI', '右至左隔离'],
  [0x2068, 'FSI', '首个强方向隔离'], [0x2069, 'PDI', '结束方向隔离'],
]) issue(cp, name, label, '双向控制符可能使显示顺序与实际存储顺序不同。', 'bidi');

const controlNames = 'NUL SOH STX ETX EOT ENQ ACK BEL BS HT LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US'.split(' ');
for (const cp of [...controlNames.keys(), 0x7F]) {
  if (![9, 10, 13].includes(cp)) {
    issue(cp, controlNames[cp] ?? 'DEL', '控制字符', '可能影响文本解析或终端显示。', 'control');
  }
}

export function detectInvisibleChars(text) {
  const matches = [];
  const counts = {};
  let index = 0;
  for (const char of text) {
    const cp = char.codePointAt(0);
    const info = issues.get(cp);
    if (info) {
      matches.push({ index, char, hex: unicodeHex(cp), ...info });
      counts[info.name] = (counts[info.name] ?? 0) + 1;
    }
    index += char.length;
  }
  return { matches, counts, total: matches.length };
}

export function cleanInvisibleChars(text, { preserveEmojiZwj = true, normalizeSpaces = true } = {}) {
  let result = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    // All entries in the problem-character table are BMP code points.
    const cp = text.charCodeAt(i);
    const info = issues.get(cp);
    if (!info || (cp === 0x200D && preserveEmojiZwj)) continue;
    if (info.kind === 'space' && !normalizeSpaces) continue;
    result += text.slice(start, i) + (info.kind === 'space' ? ' ' : '');
    start = i + 1;
  }
  return result + text.slice(start);
}

export const CATEGORY_NAMES = Object.freeze({
  Lu: '大写字母', Ll: '小写字母', Lo: '其他字母', Nd: '十进制数字', So: '其他符号',
  Zs: '空格', Po: '其他标点', Mn: '非间距标记', Cf: '格式符', Cc: '控制符',
  Lt: '标题字母', Lm: '修饰字母', Mc: '间距标记', Me: '包围标记', Nl: '字母数字',
  No: '其他数字', Pc: '连接标点', Pd: '破折号', Ps: '起始标点', Pe: '结束标点',
  Pi: '前引号', Pf: '后引号', Sm: '数学符号', Sc: '货币符号', Sk: '修饰符号',
  Zl: '行分隔符', Zp: '段分隔符', Cs: '代理项', Co: '私用区', Cn: '未分配',
});
const categories = Object.keys(CATEGORY_NAMES).map(key => [key, new RegExp(`\\p{${key}}`, 'u')]);
const commonNames = new Map([
  [9, 'TAB'], [10, 'LINE FEED'], [13, 'CARRIAGE RETURN'], [32, 'SPACE'],
  [0x0300, 'COMBINING GRAVE ACCENT'], [0x0301, 'COMBINING ACUTE ACCENT'],
  [0x0308, 'COMBINING DIAERESIS'], [0xFE0F, 'VARIATION SELECTOR-16'],
  [0x1F600, 'GRINNING FACE'], [0x1F44B, 'WAVING HAND SIGN'], [0x1F680, 'ROCKET'],
  [0x1F468, 'MAN'], [0x1F469, 'WOMAN'], [0x1F4BB, 'PERSONAL COMPUTER'],
]);

function pointName(char, cp, category) {
  if (issues.has(cp)) return issues.get(cp).name;
  if (commonNames.has(cp)) return commonNames.get(cp);
  if (/[a-zA-Z]/.test(char)) return `LATIN ${category === 'Lu' ? 'CAPITAL' : 'SMALL'} LETTER ${char.toUpperCase()}`;
  if (/\p{Unified_Ideograph}/u.test(char)) return `CJK UNIFIED IDEOGRAPH-${hex(cp)}`;
  return `${CATEGORY_NAMES[category]} ${unicodeHex(cp)}`;
}

// A small, deliberately conservative set of ASCII lookalikes, not a full
// Unicode confusables database.
const lookalikes = /[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧοАВЕКМНОРСТУХІЈаеорсухіј\uFF01-\uFF5E]/u;

function inspectPoint(char) {
  const dec = char.codePointAt(0);
  const [category] = categories.find(([, re]) => re.test(char));
  const utf16Units = [char.charCodeAt(0)];
  if (char.length === 2) utf16Units.push(char.charCodeAt(1));
  return {
    hex: unicodeHex(dec), dec, name: pointName(char, dec, category), utf16Units,
    utf8Bytes: Array.from(encoder.encode(char)), category,
  };
}

function* pointSegments(text) {
  let index = 0;
  for (const segment of text) {
    yield { segment, index };
    index += segment.length;
  }
}

function segments(text) {
  return typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)
    : pointSegments(text);
}

function countItems(iterable) {
  let count = 0;
  for (const _ of iterable) count++;
  return count;
}

function inspectSegment({ segment: char, index }) {
  const codePoints = Array.from(char, inspectPoint);
  return {
    index, char, codePoints,
    isInvisible: codePoints.some(({ dec }) => issues.has(dec)),
    isConfusable: lookalikes.test(char) || codePoints.some(({ dec }) => issues.get(dec)?.kind === 'space'),
    isNonBmp: codePoints.some(({ dec }) => dec > 0xFFFF),
  };
}

// Look up a hit outside the preview without expanding all preceding clusters.
export function inspectGraphemeAt(text, offset) {
  if (!Number.isInteger(offset) || offset < 0 || offset >= text.length) return null;
  const parts = segments(text);
  if (parts.containing) return inspectSegment(parts.containing(offset));
  for (const part of parts) {
    if (offset < part.index + part.segment.length) return inspectSegment(part);
  }
  return null;
}

export function inspectText(text, maxGraphemes = GRAPHEME_LIMIT) {
  const limit = Number.isFinite(maxGraphemes) ? Math.max(0, Math.min(GRAPHEME_LIMIT, Math.floor(maxGraphemes))) : GRAPHEME_LIMIT;
  const graphemes = [];
  let truncated = false;
  for (const segment of segments(text)) {
    if (graphemes.length >= limit) {
      truncated = true;
      break;
    }
    graphemes.push(inspectSegment(segment));
  }
  return {
    graphemes, truncated, codePointCount: countItems(text),
    utf16Length: text.length, utf8ByteLength: encoder.encode(text).length,
  };
}

const formats = ['js', 'json', 'html', 'css', 'utf8'];
const isSurrogate = cp => cp >= 0xD800 && cp <= 0xDFFF;

function scalar(cp, index) {
  if (cp > 0x10FFFF) throw new RangeError(`索引 ${index}：码点越界，最大为 U+10FFFF。`);
  if (isSurrogate(cp)) throw new SyntaxError(`索引 ${index}：孤立代理项 ${unicodeHex(cp)}，需要有效的代理对。`);
  return String.fromCodePoint(cp);
}

function encode(text, format) {
  if (format === 'utf8') {
    let output = '';
    for (const byte of encoder.encode(text)) output += `${byteHex[byte]} `;
    return output.trimEnd();
  }
  return text.replace(/./gsu, char => {
    const cp = char.codePointAt(0);
    switch (format) {
      case 'js': return `\\u{${hex(cp)}}`;
      case 'json': return char.replace(/./gs, unit => `\\u${hex(unit.charCodeAt(0), 4)}`);
      case 'html': return `&#x${hex(cp)};`;
      case 'css': return `\\${hex(cp, 6)}`;
    }
  });
}

function decodeBytes(text) {
  if (!/^(?:[\da-fA-F]{2}|\s)*$/.test(text)) throw new SyntaxError('请输入成对的 UTF-8 十六进制字节。');
  const bytes = Uint8Array.from(text.match(/[\da-fA-F]{2}/g) ?? [], pair => parseInt(pair, 16));
  try {
    // U+FEFF is part of the inspected data, even at byte offset zero.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new SyntaxError('无效的 UTF-8 序列，请检查字节或孤立代理项。');
  }
}

// Each replacement consumes exactly one token (including a paired JSON
// surrogate). Never interpret the output again as another layer of escapes.
function decodeUnicode(text) {
  const tokens = /\\u([dD][89aAbB][\da-fA-F]{2})\\u([dD][c-fC-F][\da-fA-F]{2})|\\u\{([\da-fA-F]+)\}|\\u([\da-fA-F]{4})|&#[xX]([\da-fA-F]+);|&#(\d+);|\\u|&#/g;
  return text.replace(tokens, (token, high, low, braced, unit, entity, decimal, index) => {
    if (high) return String.fromCharCode(parseInt(high, 16), parseInt(low, 16));
    if (decimal) return scalar(parseInt(decimal, 10), index);
    const digits = braced ?? unit ?? entity;
    if (digits) return scalar(parseInt(digits, 16), index);
    throw new SyntaxError(`索引 ${index}：${token} 转义格式不完整。`);
  });
}

export function convertEscapes(text, mode = 'encode', format = 'js') {
  if (mode && typeof mode === 'object') {
    format = mode.format ?? format;
    mode = mode.direction;
  }
  if (!formats.includes(format)) throw new RangeError('不支持的转义格式。');
  const invalid = text.search(/[\uD800-\uDFFF]/u);
  if (invalid >= 0) scalar(text.charCodeAt(invalid), invalid);
  if (mode === 'encode') return encode(text, format);
  if (mode !== 'decode') throw new RangeError('转换方向必须为 encode 或 decode。');
  if (format === 'utf8') return decodeBytes(text);
  if (format === 'css') {
    return text.replace(/\\([\da-fA-F]{1,6})(?:\r\n|[ \t\r\n\f])?|\\/g, (_, digits, index) => {
      if (!digits) throw new SyntaxError(`索引 ${index}：无效的 CSS 十六进制转义。`);
      return scalar(parseInt(digits, 16), index);
    });
  }
  return decodeUnicode(text);
}

export function normalizeUnicode(text, form = 'NFC') {
  if (!['NFC', 'NFD', 'NFKC', 'NFKD'].includes(form)) throw new RangeError('无效的 Unicode 正规化形式。');
  const normalized = text.normalize(form);
  const before = countItems(text);
  const after = countItems(normalized);
  return { form, text: normalized, before, after, delta: after - before, changed: normalized !== text };
}

// Full segmentation is reserved for an explicit export, never the input path.
// Only metadata is included; neither raw nor normalized content is interpolated.
export function buildDiagnosticReport(text) {
  const parts = segments(text);
  const graphemeCount = countItems(parts);
  const lines = [
    'Unicode · 批量诊断摘要',
    `字符数（码点）：${countItems(text)}`,
    `字素数：${graphemeCount}${parts.containing ? '' : '（按码点估算）'}`,
    `UTF-16 长度：${text.length}`,
    `UTF-8 字节数：${encoder.encode(text).length}`,
  ];
  if (graphemeCount > GRAPHEME_LIMIT) {
    lines.push(`解剖预览已截断至前 ${GRAPHEME_LIMIT} 个字素，摘要统计全文。`);
  }

  const { matches, total } = detectInvisibleChars(text);
  lines.push('', `隐形字符：${total}（UTF-16 索引，从 0 开始）`);
  if (!total) lines.push('未发现隐形字符。');
  const groups = new Map();
  for (const match of matches) {
    if (!groups.has(match.name)) groups.set(match.name, { match, positions: [] });
    groups.get(match.name).positions.push(match.index);
  }
  for (const { match, positions } of groups.values()) {
    const { name, label, hex, risk } = match;
    lines.push(`- ${name} ${hex} ${label} × ${positions.length}，索引：${positions.join('、')}。${risk}`);
  }

  lines.push('', '正规化对比（码点数）');
  for (const form of ['NFC', 'NFD', 'NFKC', 'NFKD']) {
    const { before, after, delta, changed } = normalizeUnicode(text, form);
    lines.push(`${form}：${before} → ${after}（差值 ${delta > 0 ? '+' : ''}${delta}，${changed ? '内容已变化' : '内容未变化'}）`);
  }
  return lines.join('\n');
}

function pickPrefs(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const format = Object.hasOwn(source, 'escapeFormat') && source.escapeFormat;
  return {
    escapeFormat: formats.includes(format) ? format : 'js',
    preserveEmojiZwj: !Object.hasOwn(source, 'preserveEmojiZwj') || source.preserveEmojiZwj !== false,
  };
}

export function serializePrefs(prefs) {
  return JSON.stringify(pickPrefs(prefs));
}

export function deserializePrefs(json) {
  try {
    return pickPrefs(typeof json === 'string' ? JSON.parse(json) : json);
  } catch {
    return pickPrefs(null);
  }
}
