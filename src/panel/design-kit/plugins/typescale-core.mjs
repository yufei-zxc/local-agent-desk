function deepFreeze(value) {
  if (!value || typeof value !== 'object') return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export const TYPE_RATIOS = deepFreeze([
  { name: '小二度', ratio: 1.067 },
  { name: '大二度', ratio: 1.125 },
  { name: '小三度', ratio: 1.200 },
  { name: '大三度', ratio: 1.250 },
  { name: '纯四度', ratio: 1.333 },
  { name: '增四度', ratio: 1.414 },
  { name: '纯五度', ratio: 1.500 },
  { name: '黄金比例', ratio: 1.618 },
]);

// The root rem is a property of the target environment, not of the scenario.
export const TYPOGRAPHY_PAIRINGS = deepFreeze([
  { id: 'dashboard', name: '仪表盘紧凑', config: {
    mobileBase: 14, desktopBase: 15, ratio: 1.125, minVw: 320, maxVw: 1280, lineHeightAdjust: -0.10,
  } },
  { id: 'document', name: '文档正文', config: {
    mobileBase: 16, desktopBase: 18, ratio: 1.200, minVw: 360, maxVw: 1440, lineHeightAdjust: 0.12,
  } },
  { id: 'magazine', name: '编辑杂志', config: {
    mobileBase: 17, desktopBase: 20, ratio: 1.250, minVw: 375, maxVw: 1440, lineHeightAdjust: 0.05,
  } },
  { id: 'poster', name: '展示海报', config: {
    mobileBase: 18, desktopBase: 22, ratio: 1.414, minVw: 360, maxVw: 1680, lineHeightAdjust: -0.12,
  } },
]);

export const SCALE_STEPS = deepFreeze([
  { step: 'xs',   exponent: -2, lineHeight: 1.65, letterSpacing:  0.025, advice: '辅助标注，避免用于重要信息' },
  { step: 'sm',   exponent: -1, lineHeight: 1.60, letterSpacing:  0.015, advice: '图注与次要说明' },
  { step: 'base', exponent:  0, lineHeight: 1.60, letterSpacing:  0,     advice: '正文与长段落阅读' },
  { step: 'lg',   exponent:  1, lineHeight: 1.50, letterSpacing:  0,     advice: '导语与强调段落' },
  { step: 'xl',   exponent:  2, lineHeight: 1.40, letterSpacing: -0.01,  advice: '小节标题' },
  { step: '2xl',  exponent:  3, lineHeight: 1.30, letterSpacing: -0.015, advice: '章节标题' },
  { step: '3xl',  exponent:  4, lineHeight: 1.20, letterSpacing: -0.02,  advice: '页面主标题' },
  { step: '4xl',  exponent:  5, lineHeight: 1.15, letterSpacing: -0.025, advice: '短句与展示大标题' },
]);

const limits = {
  desktopBase:      [14, 22, 18],
  mobileBase:       [13, 20, 16],
  ratio:            [1.05, 1.8, 1.25],
  minVw:            [280, 768, 360],
  maxVw:            [768, 1920, 1440],
  remBase:          [10, 24, 16],
  lineHeightAdjust: [-0.3, 0.3, 0],
};

const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);

function isRecord(value) {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return (proto === null || proto === Object.prototype) &&
    !Object.getOwnPropertyNames(value).some(key => forbidden.has(key));
}

// Only read own data properties. Inherited values and getters are not settings.
const own = (obj, key) => Object.getOwnPropertyDescriptor(obj, key)?.value;

export function normalizeTypeConfig(config) {
  const input = isRecord(config) ? config : {};
  const result = {};
  for (const [key, [low, high, fallback]] of Object.entries(limits)) {
    const raw = own(input, key);
    const number = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    result[key] = Number.isFinite(number) ? clamp(number, low, high) : fallback;
  }
  if (result.maxVw <= result.minVw) result.maxVw = result.minVw + 1;
  return result;
}

// Round only at CSS serialization, never while constructing adjacent steps.
const decimal = n => Number(n.toFixed(10)).toString();

export function computeClampFormula(minPx, maxPx, minVw, maxVw, remBase = 16) {
  if (![minPx, maxPx, minVw, maxVw, remBase].every(n => Number.isFinite(n) && n > 0) ||
      maxVw <= minVw) {
    throw new RangeError('字号、视口与 rem 基准必须为正数，且最大视口必须大于最小视口');
  }
  if (minPx === maxPx) return `${decimal(minPx / remBase)}rem`;

  // A larger mobile base gives a descending ramp; CSS bounds must still be ordered.
  const slope = (maxPx - minPx) / (maxVw - minVw);
  const intercept = (minPx - slope * minVw) / remBase;
  const low = decimal(Math.min(minPx, maxPx) / remBase);
  const high = decimal(Math.max(minPx, maxPx) / remBase);
  const preferred = `${decimal(intercept)}rem ${slope < 0 ? '-' : '+'} ${decimal(Math.abs(slope) * 100)}vw`;
  return `clamp(${low}rem, ${preferred}, ${high}rem)`;
}

export function interpolateTypeSize({ minPx, maxPx }, { minVw, maxVw }, width) {
  const progress = clamp((width - minVw) / (maxVw - minVw), 0, 1);
  return minPx + (maxPx - minPx) * progress;
}

function checkReadability(base, config) {
  const { minVw, maxVw } = config;
  const zoom = 2.5;
  // Page zoom shrinks the effective CSS viewport. The ratio of two piecewise
  // linear sizes reaches its minimum at a boundary of one of the two ramps.
  const size = width => interpolateTypeSize(base, config, width);
  const zoomRatio = Math.min(...[minVw, maxVw, minVw * zoom].map(width =>
    zoom * size(width / zoom) / size(width)));
  const vwShare = Math.max(0, (base.maxPx - base.minPx) * maxVw / (maxVw - minVw) / base.maxPx);
  const warnings = [];
  if (Math.min(base.minPx, base.maxPx) < 14) warnings.push('正文字号低于 14px，建议增大基准字号。');
  if (zoomRatio < 2 || vwShare >= 0.5) warnings.push('vw 占比过高，可能阻碍缩放。请减小字号差或扩大视口范围。');
  return { ok: warnings.length === 0, zoom, zoomRatio, vwShare, warnings };
}

export function computeTypeScale(input) {
  const config = normalizeTypeConfig(input);
  const { desktopBase, mobileBase, ratio, minVw, maxVw, remBase, lineHeightAdjust } = config;
  const steps = SCALE_STEPS.map(definition => {
    const factor = ratio ** definition.exponent;
    const minPx = mobileBase * factor;
    const maxPx = desktopBase * factor;
    return {
      ...definition, minPx, maxPx, minRem: minPx / remBase, maxRem: maxPx / remBase,
      lineHeight: Number(clamp(definition.lineHeight + lineHeightAdjust, 1.05, 2.1).toFixed(3)),
      clamp: computeClampFormula(minPx, maxPx, minVw, maxVw, remBase),
    };
  });
  return { config, steps, accessibility: checkReadability(steps.find(row => row.step === 'base'), config) };
}

export function exportTypeTokens(scale, format = 'css') {
  const { steps } = scale;
  if (format === 'scss') {
    const variables = steps.map(({ step, clamp, lineHeight, letterSpacing }) =>
      `$text-${step}: ${clamp};\n$text-${step}--line-height: ${lineHeight};\n$text-${step}--letter-spacing: ${letterSpacing}em;`);
    const entries = steps.map(({ step }) => `  "${step}": $text-${step},`);
    return `${variables.join('\n\n')}\n\n$type-scale: (\n${entries.join('\n')}\n);`;
  }
  if (format === 'json') {
    const typography = Object.fromEntries(steps.map(row => [row.step, {
      fontSize: { $type: 'string', $value: row.clamp },
      lineHeight: { $type: 'number', $value: row.lineHeight },
      letterSpacing: { $type: 'string', $value: `${row.letterSpacing}em` },
      $description: row.advice,
    }]));
    return JSON.stringify({ typography }, null, 2);
  }
  if (format !== 'css' && format !== 'tailwind') throw new RangeError(`不支持的导出格式：${format}`);
  const tw = format === 'tailwind';
  const blocks = steps.map(({ step, clamp, lineHeight, letterSpacing }) => {
    const key = part => tw ? `--text-${step}${part === 'font-size' ? '' : `--${part}`}` : `--${part}-${step}`;
    return `  ${key('font-size')}: ${clamp};\n  ${key('line-height')}: ${lineHeight};\n  ${key('letter-spacing')}: ${letterSpacing}em;`;
  });
  return `${tw ? '@theme' : ':root'} {\n${blocks.join('\n\n')}\n}`;
}

export const MAX_PRESETS = 8;
const previewFonts = ['sans', 'serif', 'mono'];

function cleanPresets(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  for (const item of list) {
    if (result.length >= MAX_PRESETS) break;
    if (!isRecord(item)) continue;
    const name = own(item, 'name');
    const config = own(item, 'config');
    if (typeof name !== 'string' || !name.trim() || !isRecord(config)) continue;
    const preset = { name: name.trim().slice(0, 40), config: normalizeTypeConfig(config) };
    const text = own(item, 'previewText');
    const width = own(item, 'previewVw');
    const font = own(item, 'font');
    if (typeof text === 'string') preset.previewText = text.slice(0, 120);
    if (Number.isFinite(width)) preset.previewVw = clamp(width, preset.config.minVw, preset.config.maxVw);
    if (previewFonts.includes(font)) preset.font = font;
    result.push(preset);
  }
  return result;
}

export function serializeTypePresets(list) {
  return JSON.stringify(cleanPresets(list));
}

function parsePresetJson(json) {
  if (typeof json !== 'string') throw new TypeError('需要 JSON 文本');
  return JSON.parse(json, (key, value) => {
    if (forbidden.has(key)) throw new TypeError('备份含有禁止的字段');
    return value;
  });
}

export function deserializeTypePresets(json) {
  try {
    return cleanPresets(parsePresetJson(json));
  } catch {
    return [];
  }
}

// Unlike recovery from storage, a user import must never truncate, skip or
// silently repair entries. Only accept a complete backup before replacing data.
export function parseTypePresetBackup(json) {
  let list;
  try {
    list = parsePresetJson(json);
  } catch (error) {
    if (error instanceof TypeError) throw error;
    throw new SyntaxError('JSON 格式错误，请粘贴完整的方案备份');
  }
  if (!Array.isArray(list) || !list.length || list.length > MAX_PRESETS) {
    throw new RangeError(`备份必须是含 1–${MAX_PRESETS} 套方案的数组`);
  }
  const fields = ['name', 'config', 'previewText', 'previewVw', 'font'];
  const keys = Object.keys(limits);
  return list.map((item, i) => {
    const fail = reason => { throw new TypeError(`第 ${i + 1} 套方案：${reason}`); };
    if (!isRecord(item) || Object.keys(item).some(key => !fields.includes(key))) fail('字段不正确');
    const name = own(item, 'name');
    const config = own(item, 'config');
    if (typeof name !== 'string' || !name.trim() || name.length > 40) fail('名称应为 1–40 个字符');
    if (!isRecord(config) || Object.keys(config).length !== keys.length) fail('排版参数不完整');
    const normalized = normalizeTypeConfig(config);
    for (const key of keys) {
      if (own(config, key) !== normalized[key]) fail(`${key} 缺失、类型错误或超出范围`);
    }
    const text = own(item, 'previewText');
    const width = own(item, 'previewVw');
    const font = own(item, 'font');
    if (text !== undefined && (typeof text !== 'string' || text.length > 120)) fail('预览文本无效');
    if (width !== undefined && (!Number.isFinite(width) || width < config.minVw || width > config.maxVw)) fail('预览视口无效');
    if (font !== undefined && !previewFonts.includes(font)) fail('预览字体无效');
    return { ...item, name: name.trim() };
  });
}
