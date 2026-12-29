// RGB uses 0–255; HSL uses degrees and percentages. Keep HSL unrounded.
const clamp = (n, max) => Math.min(max, Math.max(0, n));
const byte = n => Math.round(clamp(n, 255));
const hue = h => ((h % 360) + 360) % 360;

export function parseHex(value) {
  if (typeof value !== 'string') return null;
  const match = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const digits = match[1].length === 3 ? match[1].replace(/./g, '$&$&') : match[1];
  const n = Number.parseInt(digits, 16);
  return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r, g, b) {
  if (r && typeof r === 'object') ({ r, g, b } = r);
  if (![r, g, b].every(Number.isFinite)) return null;
  return '#' + [r, g, b].map(c => byte(c).toString(16).padStart(2, '0')).join('').toUpperCase();
}

const canonicalHex = value => rgbToHex(parseHex(value));

export function rgbToHsl(r, g, b) {
  if (r && typeof r === 'object') ({ r, g, b } = r);
  if (![r, g, b].every(Number.isFinite)) return null;
  [r, g, b] = [r, g, b].map(c => clamp(c, 255) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  if (!delta) return { h: 0, s: 0, l: l * 100 };
  let sector;
  if (max === r) sector = (g - b) / delta;
  else if (max === g) sector = (b - r) / delta + 2;
  else sector = (r - g) / delta + 4;
  return { h: hue(sector * 60), s: clamp(delta / (1 - Math.abs(2 * l - 1)), 1) * 100, l: l * 100 };
}

export function hslToRgb(h, s, l) {
  if (h && typeof h === 'object') ({ h, s, l } = h);
  if (![h, s, l].every(Number.isFinite)) return null;
  h = hue(h) / 60;
  s = clamp(s, 100) / 100;
  l = clamp(l, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = l - c / 2;
  const sectors = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]];
  const [r, g, b] = sectors[Math.floor(h)].map(v => byte((v + m) * 255));
  return { r, g, b };
}

function linear(channel) {
  const c = clamp(channel, 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function toSrgb(channel) {
  const c = clamp(channel, 1);
  return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
}

// WCAG 2.1, sRGB (the updated 0.04045 breakpoint gives the same result as
// 0.03928 for every 8-bit channel). Never round luminance or ratio for grading.
export function relativeLuminance(rgb) {
  if (!rgb || ![rgb.r, rgb.g, rgb.b].every(Number.isFinite)) return null;
  return 0.2126 * linear(rgb.r) + 0.7152 * linear(rgb.g) + 0.0722 * linear(rgb.b);
}

export function contrastRatio(hexA, hexB) {
  const a = relativeLuminance(parseHex(hexA));
  const b = relativeLuminance(parseHex(hexB));
  if (a === null || b === null) return null;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function gradeWcag(ratio) {
  const value = Number.isFinite(ratio) ? ratio : 0;
  const aaLarge = value >= 3;
  const aaNormal = value >= 4.5;
  const aaaNormal = value >= 7;
  const badge = aaaNormal ? 'AAA' : aaNormal ? 'AA' : aaLarge ? 'AA Large' : 'Fail';
  return { aaNormal, aaLarge, aaaNormal, aaaLarge: aaNormal, badge };
}

export function suggestTextColor(bgHex, candidates = ['#111317', '#FFFFFF']) {
  if (!parseHex(bgHex) || !Array.isArray(candidates)) return null;
  let best = null;
  for (const candidate of candidates) {
    const hex = canonicalHex(candidate);
    if (!hex) continue;
    const ratio = contrastRatio(bgHex, hex);
    if (gradeWcag(ratio).aaNormal && (!best || ratio > best.ratio)) best = { hex, ratio };
  }
  return best;
}

// Machado et al. (2009), severity 1.0. Apply to linear-light RGB, not sRGB bytes.
const VISION_MATRICES = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.011820, 0.042940, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.303900],
  ],
};

export function simulateColorBlind(hex, type) {
  const rgb = parseHex(hex);
  if (!rgb) return '#000000';
  if (type === 'achromatopsia') {
    const gray = toSrgb(relativeLuminance(rgb));
    return rgbToHex(gray, gray, gray);
  }
  if (typeof type !== 'string' || !Object.hasOwn(VISION_MATRICES, type)) return rgbToHex(rgb);
  const [r, g, b] = [rgb.r, rgb.g, rgb.b].map(linear);
  return rgbToHex(...VISION_MATRICES[type].map(([x, y, z]) => toSrgb(x * r + y * g + z * b)));
}

function preset(id, name, description, colors) {
  return Object.freeze({ id, name, description, baseHex: colors[0], colors: Object.freeze(colors) });
}

export const THEME_PRESETS = Object.freeze([
  preset('glacier', '冷冽蓝白银', '钴蓝配冰白与银灰，适合科技产品与数据看板。',
    ['#245BCD', '#85BCF5', '#F7FBFF', '#C1CBD8', '#1A2D49']),
  preset('jade', '温润翡翠玉', '翡翠绿配暖玉白与浅金，适合自然主题与生活品牌。',
    ['#13745B', '#6BB997', '#C2E4D1', '#FFF7E3', '#C78E45']),
  preset('obsidian', '曜石黑极简', '曜石黑配石墨灰与雾白，适合深色工具与作品集。',
    ['#111317', '#292C34', '#515865', '#A4ABB8', '#F5F6F8']),
]);

const OFFSETS = {
  analogous: [-60, -30, 0, 30, 60],
  complementary: [0, 180],
  triadic: [0, 120, 240],
  split: [0, 150, 210],
  monochrome: null,
};
export const HARMONY_MODES = Object.freeze(Object.keys(OFFSETS));

export function generateScale(baseHex, steps = 5) {
  const rgb = parseHex(baseHex);
  if (!rgb || !Number.isInteger(steps) || steps < 1 || steps > 256) return [];
  const { h, s, l } = rgbToHsl(rgb);
  // Anchor the exact input at the nearest step, including pure black and white.
  const pivot = Math.round((steps - 1) * l / 100);
  return Array.from({ length: steps }, (_, i) => {
    if (i === pivot) return rgbToHex(rgb);
    const lightness = i < pivot
      ? l * (i + 1) / (pivot + 1)
      : l + (100 - l) * (i - pivot) / (steps - pivot);
    return rgbToHex(hslToRgb(h, s, lightness));
  });
}

export function generateHarmony(baseHex, mode = 'analogous') {
  const rgb = parseHex(baseHex);
  if (!rgb || !HARMONY_MODES.includes(mode)) return [];
  const { h, s, l } = rgbToHsl(rgb);
  const offsets = OFFSETS[mode];
  // An achromatic input has no hue to rotate. Offer distinct shades instead.
  if (!offsets || !s) return generateScale(baseHex, offsets?.length ?? 5);
  return offsets.map(offset => rgbToHex(hslToRgb(h + offset, s, l)));
}

function paletteColors(palette) {
  const colors = Array.isArray(palette) ? palette : palette?.colors;
  return Array.isArray(colors) ? colors.map(canonicalHex).filter(Boolean) : [];
}

export function exportCssVars(palette, prefix = 'palette') {
  const colors = paletteColors(palette);
  if (!colors.length) return '';
  const name = String(prefix).trim().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'palette';
  const vars = colors.map((hex, i) => `  --${name}-${i + 1}: ${hex};`);
  return `:root {\n${vars.join('\n')}\n}`;
}

const HUE_NAMES = [
  ['朱红', 'red'], ['橙色', 'orange'], ['金黄', 'yellow'], ['黄绿', 'lime'],
  ['绿色', 'green'], ['翠绿', 'emerald'], ['青色', 'cyan'], ['天蓝', 'azure'],
  ['蓝色', 'blue'], ['紫色', 'violet'], ['洋红', 'magenta'], ['玫红', 'rose'],
];

function toneName({ h, s, l }) {
  if (l < 5) return ['墨黑', 'ink black'];
  if (l > 95) return ['雪白', 'snow white'];
  if (s < 10) return ['灰色', 'gray'];
  return HUE_NAMES[Math.round(h / 30) % 12];
}

export function exportPromptTone(palette) {
  const colors = paletteColors(palette);
  if (!colors.length) return '';
  const tones = colors.map(hex => rgbToHsl(parseHex(hex)));
  const mean = key => tones.reduce((sum, t) => sum + t[key], 0) / tones.length;
  const chromatic = tones.filter(t => t.s >= 10 && t.l >= 5 && t.l <= 95);
  const warm = chromatic.filter(t => t.h < 75 || t.h >= 315).length;
  const temperature = !chromatic.length ? ['中性灰调', 'neutral grayscale']
    : warm === chromatic.length ? ['暖色调', 'warm tones']
    : !warm ? ['冷色调', 'cool tones'] : ['冷暖对照', 'warm–cool contrast'];
  const light = mean('l');
  const saturation = mean('s');
  const lighting = light > 68 ? ['明亮通透', 'luminous high key']
    : light < 35 ? ['深邃低明度', 'deep low key'] : ['柔和中间调', 'soft midtones'];
  const intensity = saturation > 65 ? ['鲜明饱和', 'vivid saturation']
    : saturation < 30 ? ['低饱和', 'muted hues'] : ['自然饱和度', 'natural saturation'];
  const names = tones.map(toneName);
  const list = lang => colors.map((hex, i) => `${names[i][lang]} (${hex})`).join(lang ? ', ' : '、');
  return `色调：${temperature[0]}，${lighting[0]}，${intensity[0]}；配色：${list(0)}。\n` +
    `Color palette: ${temperature[1]}, ${lighting[1]}, ${intensity[1]}; ${list(1)}.`;
}

export const SAVED_LIMIT = 12;

// Newest first. A snapshot can also be imported as an array of HEX colors.
// Keep the mode only if it really reproduces the snapshot.
export function normalizeSavedPalettes(items) {
  if (!Array.isArray(items)) return [];
  const saved = [];
  const seen = new Set();
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const base = canonicalHex(item.baseHex);
    const generated = base && HARMONY_MODES.includes(item.mode) ? generateHarmony(base, item.mode) : [];
    const raw = Array.isArray(item) ? item : item.colors ?? generated;
    if (!Array.isArray(raw) || !raw.length || raw.length > 5) continue;
    const colors = paletteColors(raw);
    if (colors.length !== raw.length) continue;
    const key = colors.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    const baseHex = colors.includes(base) ? base : colors[0];
    saved.push({ baseHex, mode: key === generated.join(',') ? item.mode : null, colors });
    if (saved.length === SAVED_LIMIT) break;
  }
  return saved;
}

export function serializePalettes(items) {
  return JSON.stringify(normalizeSavedPalettes(items));
}

export function deserializePalettes(json) {
  if (typeof json !== 'string') return [];
  try {
    return normalizeSavedPalettes(JSON.parse(json));
  } catch {
    return [];
  }
}
