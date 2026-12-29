export const SCALE_STEPS = Object.freeze([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]);
export const BRAND_PRESETS = Object.freeze([
  { name: '翡翠', hex: '#10B981' }, { name: '深海蓝', hex: '#2563EB' },
  { name: '靛青', hex: '#6366F1' }, { name: '琥珀', hex: '#F59E0B' },
  { name: '玫瑰', hex: '#F43F5E' }, { name: '石墨', hex: '#475569' },
  { name: '极光青', hex: '#06B6D4' }, { name: '梅子紫', hex: '#A855F7' },
].map(Object.freeze));

const HEX = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

export function hexToRgb(hex) {
  if (typeof hex !== 'string' || !HEX.test(hex.trim())) {
    throw new TypeError('请输入有效的 HEX 颜色，格式为 #RGB 或 #RRGGBB。');
  }
  let digits = hex.trim().slice(1);
  if (digits.length === 3) digits = digits.replace(/./g, '$&$&');
  const value = Number.parseInt(digits, 16);
  return { r: value >> 16, g: (value >> 8) & 255, b: value & 255 };
}

export function rgbToHex(r, g, b) {
  const channels = [r, g, b];
  if (!channels.every(c => Number.isInteger(c) && c >= 0 && c <= 255)) {
    throw new RangeError('RGB 各通道必须是 0 到 255 之间的整数。');
  }
  return '#' + channels.map(c => c.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function hexToHsl(hex) {
  const { r, g, b } = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const sum = max + min;
  const l = sum * 100 / 510;
  if (!delta) return { h: 0, s: 0, l };

  // 保留通道精度，只在转回 8 位 sRGB 时舍入。
  let sector;
  if (max === r) sector = (g - b) / delta;
  else if (max === g) sector = 2 + (b - r) / delta;
  else sector = 4 + (r - g) / delta;
  const h = (sector < 0 ? sector + 6 : sector) * 60;
  const s = delta * 100 / Math.min(sum, 510 - sum);
  return { h, s, l };
}

export function hslToHex(h, s, l) {
  if (![h, s, l].every(Number.isFinite) || h < 0 || h > 360 || s < 0 || s > 100 || l < 0 || l > 100) {
    throw new RangeError('HSL 色相须为 0–360，饱和度和明度须为 0–100 的有限数值。');
  }
  const sector = (h % 360) / 60;
  const c = (1 - Math.abs(2 * l / 100 - 1)) * s / 100;
  const x = c * (1 - Math.abs(sector % 2 - 1));
  const m = l / 100 - c / 2;
  const channels = [
    [c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x],
  ][Math.floor(sector)];
  return rgbToHex(...channels.map(channel => Math.round((channel + m) * 255)));
}

function luminance({ r, g, b }) {
  const linear = byte => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

const INK = '#111827';
const WHITE = '#FFFFFF';
const INK_LUMINANCE = luminance(hexToRgb(INK));

function contrast(a, b) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const hexContrast = (a, b) => contrast(luminance(hexToRgb(a)), luminance(hexToRgb(b)));
const roundRatio = value => Number(value.toFixed(2));

export function contrastRatio(hexA, hexB) {
  return roundRatio(hexContrast(hexA, hexB));
}

// 以 500 为原点，分别表示往白、黑方向走过的剩余明度比例。
const DISTANCES = [0.95, 0.87, 0.73, 0.53, 0.28, 0, -0.16, -0.33, -0.5, -0.64, -0.8];
const CURVES = {
  vivid: { bend: 0.16, chroma: 1.16 },
  balanced: { bend: 0, chroma: 1 },
  muted: { bend: -0.16, chroma: 0.68 },
};

export function generateColorScale(baseHex, { curve = 'balanced' } = {}) {
  const { h, s, l } = hexToHsl(baseHex);
  if (typeof curve !== 'string' || !Object.hasOwn(CURVES, curve)) {
    throw new RangeError('未知风格曲线，请选择 vivid、balanced 或 muted。');
  }
  const { bend, chroma } = CURVES[curve];
  // 极端主色也要给两侧留出足够的 8 位通道空间，避免重复色阶。
  const anchor = Math.min(92, Math.max(8, l));
  const scale = [];
  const center = SCALE_STEPS.indexOf(500);
  function shade(index, neighbor) {
    const step = SCALE_STEPS[index];
    const distance = DISTANCES[index];
    const t = Math.abs(distance);
    const progress = t + bend * t * (1 - t);
    const lightness = anchor + (distance > 0 ? 100 - anchor : -anchor) * progress;
    const gain = 1 + (chroma - 1) * Math.min(1, t * 2.5);
    const target = Math.min(100, s * gain) * (1 - 0.3 * t * t);

    // 高饱和黄、绿等颜色降低饱和度后可能反而变暗。由中心向外，
    // 必要时逐步退回相邻色的饱和度，使量化后的相对亮度也保持有序。
    let saturation, hex, rgb, y;
    for (const weight of [1, 0.5, 0.25, 0.125, 0]) {
      saturation = target * weight + (neighbor?.saturation ?? s) * (1 - weight);
      hex = hslToHex(h, saturation, lightness);
      rgb = hexToRgb(hex);
      y = luminance(rgb);
      if (!neighbor || (distance > 0 ? y > neighbor.y : y < neighbor.y)) break;
    }
    const textColor = contrast(y, INK_LUMINANCE) >= contrast(y, 1) ? INK : WHITE;
    scale[index] = { step, hex, rgb, hsl: hexToHsl(hex), textColor };
    return { saturation, y };
  }
  const base = shade(center);
  for (const direction of [-1, 1]) {
    let neighbor = base;
    for (let i = center + direction; i >= 0 && i < SCALE_STEPS.length; i += direction) {
      neighbor = shade(i, neighbor);
    }
  }
  return scale;
}

export function normalizeTokenName(name) {
  if (typeof name !== 'string') return 'brand';
  const clean = name.toLowerCase().match(/[a-z0-9]+/g)?.join('-') || 'brand';
  // Sass 变量标识符不能以数字开头。
  return /^\d/.test(clean) ? `brand-${clean}` : clean;
}

export function buildSemanticTokens(scale, name) {
  if (!Array.isArray(scale) || scale.length !== SCALE_STEPS.length ||
      !SCALE_STEPS.every((step, i) => scale[i]?.step === step &&
        typeof scale[i].hex === 'string' && HEX.test(scale[i].hex))) {
    throw new TypeError('色阶必须按 50 至 950 的顺序提供完整的 11 个 HEX 颜色。');
  }
  const colors = Object.fromEntries(scale.map(({ step, hex }) => [step, hex]));
  const muted = (surface, steps) => {
    const y = luminance(hexToRgb(surface));
    const readable = steps.find(step => contrast(y, luminance(hexToRgb(colors[step]))) >= 4.5);
    return colors[readable ?? steps.at(-1)];
  };
  return {
    name: normalizeTokenName(name),
    light: {
      surface: WHITE, surfaceAlt: colors[50], border: colors[200],
      text: colors[950], textMuted: muted(WHITE, [700, 800, 900, 950]),
      accent: colors[600], accentHover: colors[700], accentSoft: colors[100],
    },
    dark: {
      surface: colors[950], surfaceAlt: colors[900], border: colors[800],
      text: colors[50], textMuted: muted(colors[950], [300, 200, 100, 50]),
      accent: colors[400], accentHover: colors[300], accentSoft: colors[800],
    },
  };
}

const CONTRAST_PAIRS = [
  ['text', 'surface'], ['textMuted', 'surface'], ['accent', 'surface'], ['text', 'surfaceAlt'],
];

export function auditSemanticContrast(scale, name) {
  const tokens = buildSemanticTokens(scale, name);
  const check = mode => CONTRAST_PAIRS.map(([foreground, background]) => {
    const value = hexContrast(mode[foreground], mode[background]);
    // WCAG 按未舍入的实测值判断，避免 4.499:1 被判为通过 AA。
    return { foreground, background, ratio: roundRatio(value), aa: value >= 4.5, aaa: value >= 7 };
  });
  const light = check(tokens.light);
  const dark = check(tokens.dark);
  return { light, dark, allAA: [...light, ...dark].every(item => item.aa) };
}

const kebab = key => key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());

function colorToken(hex) {
  const { r, g, b } = hexToRgb(hex);
  return {
    $type: 'color',
    $value: { colorSpace: 'srgb', components: [r / 255, g / 255, b / 255], hex },
  };
}

export function exportTokens(scale, name, format = 'css', { includeSemantic = true } = {}) {
  const { name: prefix, light, dark } = buildSemanticTokens(scale, name);
  const palette = scale.map(({ step, hex }) => [step, hex]);
  const byHex = new Map(scale.map(({ step, hex }) => [hex, step]));
  const roles = (mode, reference, literal = hex => hex) => Object.entries(mode).map(([role, hex]) => [
    role, byHex.has(hex) ? reference(byHex.get(hex)) : literal(hex),
  ]);

  switch (format) {
    case 'css': {
      const block = (selector, entries) => {
        const lines = entries.map(([key, value]) => `  --${prefix}-${kebab(String(key))}: ${value};`);
        return `${selector} {\n${lines.join('\n')}\n}`;
      };
      const ref = step => `var(--${prefix}-${step})`;
      if (!includeSemantic) return block(':root', palette);
      return block(':root', [...palette, ...roles(light, ref)]) + '\n\n' +
        block('[data-theme="dark"]', roles(dark, ref));
    }
    case 'tailwind':
      return JSON.stringify({ [prefix]: Object.fromEntries(palette) }, null, 2);
    case 'json': {
      const group = Object.fromEntries(palette.map(([step, hex]) => [step, colorToken(hex)]));
      if (includeSemantic) {
        const ref = step => ({ $type: 'color', $value: `{color.${prefix}.${step}}` });
        group.light = Object.fromEntries(roles(light, ref, colorToken));
        group.dark = Object.fromEntries(roles(dark, ref, colorToken));
      }
      return JSON.stringify({ color: { [prefix]: group } }, null, 2);
    }
    case 'scss': {
      const ref = step => `$${prefix}-${step}`;
      const lines = (entries, mode = '') => entries
        .map(([key, value]) => `$${prefix}-${mode}${kebab(String(key))}: ${value};`).join('\n');
      if (!includeSemantic) return lines(palette);
      return [lines(palette), lines(roles(light, ref)), lines(roles(dark, ref), 'dark-')].join('\n\n');
    }
    default:
      throw new RangeError('未知导出格式，请选择 css、tailwind、json 或 scss。');
  }
}
