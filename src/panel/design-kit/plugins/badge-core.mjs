// All dimensions are in SVG user units. No font, canvas or DOM is needed.
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

export const BADGE_STYLES = freeze([
  { id: 'flat', name: '扁平经典', radius: 2 },
  { id: 'rounded', name: '温润圆角', radius: 11 },
  { id: 'jade', name: '翡翠双框', radius: 5 },
  { id: 'outline', name: '极简描边', radius: 4 },
]);

// Primary paints the value, secondary the label.
export const BADGE_PALETTES = freeze([
  { id: 'jade', name: '翡翠绿', primary: '#108461', secondary: '#34434b' },
  { id: 'ink', name: '墨黑', primary: '#222830', secondary: '#525d69' },
  { id: 'ocean', name: '深海蓝', primary: '#266eb4', secondary: '#304460' },
  { id: 'amber', name: '琥珀金', primary: '#f2b84e', secondary: '#493e36' },
  { id: 'coral', name: '珊瑚红', primary: '#c84b53', secondary: '#533f4a' },
  { id: 'slate', name: '黛青', primary: '#55648e', secondary: '#30384d' },
]);

// Original, unfilled 16 × 16 line drawings, also used by the icon picker.
export const BADGE_ICONS = freeze({
  check: 'M2.5 8.2 6.2 12 13.5 4.2',
  code: 'M5 4 1.5 8 5 12M11 4 14.5 8 11 12M9.5 2 6.5 14',
  star: 'M8 1.4 10 5.6 14.6 6.2 11.2 9.5 12 14.1 8 11.9 4 14.1 4.8 9.5 1.4 6.2 6 5.6Z',
  shield: 'M8 1.4 13.5 3.5V7Q13.5 12 8 14.6 2.5 12 2.5 7V3.5ZM5.5 7.6 7.4 9.5 10.7 6',
  leaf: 'M13.8 2.1Q11 3.3 7.4 3.5C1.6 4 1.5 11.7 6.5 12.8 12.8 14.2 14.2 7 13.8 2.1ZM2 14 9.5 6.8',
  bolt: 'M9.4 1.2 2.7 9H7L6.4 14.8 13.3 6.7H9Z',
  lock: 'M3 7H13V14H3ZM5 7V5C5 1 11 1 11 5V7M8 10V11.4',
  heart: 'M8 13.8 2.8 8.7C-1.2 4.2 4.5-0.5 8 4.1 11.5-0.5 17.2 4.2 13.2 8.7Z',
});

export const BADGE_PRESETS = freeze([
  { label: 'Tests', value: '24/24', icon: 'check', style: 'flat', palette: 'jade' },
  { label: 'Audit', value: '100/100', icon: 'shield', style: 'flat', palette: 'ocean' },
  { label: 'Zero', value: 'Dep', icon: 'bolt', style: 'rounded', palette: 'amber' },
  { label: 'Pure', value: 'ESM', icon: 'code', style: 'rounded', palette: 'slate' },
  { label: 'Offline', value: 'Ready', icon: 'leaf', style: 'jade', palette: 'jade' },
  { label: 'Version', value: 'v2.3', icon: 'star', style: 'flat', palette: 'coral' },
  { label: 'CI', value: 'Passing', icon: 'check', style: 'rounded', palette: 'jade' },
  { label: 'License', value: 'MIT', icon: 'lock', style: 'outline', palette: 'ink' },
]);

export const TRAY_LIMIT = 8;
export const TEXT_LIMIT = 40;
const SVG_NS = 'http://www.w3.org/2000/svg';

// Approximate semibold Arial advances in em. Full-width glyphs occupy one em;
// combining marks and variation selectors add no advance.
const advances = new Map();
for (const [width, chars] of [
  [0.278, " ijlI.,'/\\"], [0.333, 'ft!():;[]-'], [0.39, 'r{}'],
  [0.5, 'z"'], [0.556, '0123456789aceksvxyJ$#_'], [0.611, 'bdghnopquLFTZ?'],
  [0.667, 'EPSVXY'], [0.722, 'ABCDHKNRU&'], [0.778, 'wGOQ'],
  [0.833, 'M%'], [0.889, 'm'], [0.95, 'W@'],
]) {
  for (const char of chars) advances.set(char, width);
}

export function estimateTextWidth(text, fontSize = 11) {
  let em = 0;
  for (const char of String(text ?? '')) {
    if (/[\p{M}\p{Cc}\p{Cf}]/u.test(char)) continue;
    if (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{1b000}-\u{1b2ff}\u{1f000}-\u{1faff}\u{20000}-\u{3ffff}]/u.test(char)) {
      em += 1;
    } else {
      em += advances.get(char) ?? 0.6;
    }
  }
  return Math.ceil(em * (Number.isFinite(fontSize) ? Math.max(0, fontSize) : 11));
}

function cleanText(value, fallback) {
  if (Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') return fallback;
  const text = value.replace(/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\ufffe\uffff]/gu, '').trim();
  let result = '';
  let length = 0;
  for (const char of text) {
    if (++length > TEXT_LIMIT) break;
    result += char;
  }
  return result.trimEnd();
}

export function normalizeHex(value, fallback = null) {
  if (typeof value !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) return fallback;
  const hex = value.toLowerCase();
  return hex.length === 4 ? hex.replace(/[0-9a-f]/g, '$&$&') : hex;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeBadgeConfig(config) {
  // Do not merge input or read inherited attributes (including polluted ones).
  const read = key => isRecord(config) ? Object.getOwnPropertyDescriptor(config, key)?.value : undefined;
  const palette = BADGE_PALETTES.find(p => p.id === read('palette')) ?? BADGE_PALETTES[0];
  const style = BADGE_STYLES.find(s => s.id === read('style')) ?? BADGE_STYLES[0];
  const icon = read('icon');
  return {
    label: cleanText(read('label'), BADGE_PRESETS[0].label),
    value: cleanText(read('value'), BADGE_PRESETS[0].value),
    icon: typeof icon === 'string' && Object.hasOwn(BADGE_ICONS, icon) ? icon : '',
    style: style.id,
    palette: palette.id,
    primary: normalizeHex(read('primary'), palette.primary),
    secondary: normalizeHex(read('secondary'), palette.secondary),
  };
}

function rgb(hex) {
  return [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
}

function ink(hex) {
  const [r, g, b] = rgb(hex).map(c => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.179 ? '#101418' : '#fff';
}

function tint(hex, factor) {
  return '#' + rgb(hex).map(c => Math.round(factor > 0 ? c + (255 - c) * factor : c * (1 + factor))
    .toString(16).padStart(2, '0')).join('');
}

// A small SVG node description keeps the DOM preview and XML exporter identical.
function node(tag, attrs, ...children) {
  return { tag, attrs, children };
}

function layout(input) {
  const { label, value, icon, primary, secondary, style } = normalizeBadgeConfig(input);
  const { radius } = BADGE_STYLES.find(s => s.id === style);
  const frame = style === 'jade' ? 2 : 0;
  const outline = style === 'outline';
  const pad = style === 'rounded' ? 10 : 8;
  const iconWidth = icon ? (label ? 18 : 14) : 0;
  const lw = estimateTextWidth(label);
  const rw = estimateTextWidth(value);
  const split = pad * 2 + iconWidth + lw;
  const w = split + pad * 2 + rw;
  const width = w + 2 * frame;
  const height = 22 + 2 * frame;
  const name = [label, value].filter(Boolean).join(': ') || 'Badge';
  const parts = [];
  const r = radius;
  // Two flush halves, without IDs, clip paths or references to external resources.
  parts.push(node('path', {
    fill: outline ? tint(secondary, 0.94) : secondary,
    d: `M${split} 0H${r}Q0 0 0 ${r}V${22 - r}Q0 22 ${r} 22H${split}Z`,
  }), node('path', {
    fill: outline ? tint(primary, 0.92) : primary,
    d: `M${split} 0H${w - r}Q${w} 0 ${w} ${r}V${22 - r}Q${w} 22 ${w - r} 22H${split}Z`,
  }));
  if (frame || outline) {
    parts.push(node('rect', {
      x: 0.5 - frame, y: 0.5 - frame, width: width - 1, height: height - 1,
      rx: r + frame, fill: 'none', stroke: primary,
    }));
    if (outline) parts.push(node('path', { d: `M${split + 0.5} 1V21`, stroke: primary }));
  }
  const textColor = hex => outline ? tint(hex, -0.52) : ink(hex);
  if (icon) {
    parts.push(node('path', {
      transform: `translate(${pad} 4) scale(.875)`, d: BADGE_ICONS[icon],
      fill: 'none', stroke: textColor(secondary), 'stroke-width': 1.8,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }));
  }
  function text(content, x, length, color) {
    if (!length) return;
    parts.push(node('text', {
      x, y: 15, fill: textColor(color), textLength: length, lengthAdjust: 'spacingAndGlyphs',
    }, content));
  }
  text(label, pad + iconWidth, lw, secondary);
  text(value, split + pad, rw, primary);
  return { name, width, height, frame, parts };
}

function compose(badges, gap) {
  const height = Math.max(22, ...badges.map(b => b.height));
  const name = badges.map(b => b.name).join(' · ') || 'Badges';
  let x = 0;
  const groups = badges.map(b => {
    const dx = x + b.frame;
    const dy = (height - b.height) / 2 + b.frame;
    x += b.width + gap;
    return node('g', dx || dy ? { transform: `translate(${dx} ${dy})` } : {}, ...b.parts);
  });
  const width = Math.max(1, x - gap);
  return node('svg', {
    xmlns: SVG_NS, width, height, viewBox: `0 0 ${width} ${height}`,
    role: 'img', 'aria-label': name, 'font-family': 'Arial, PingFang SC, Microsoft YaHei, sans-serif',
    'font-size': 11, 'font-weight': 600,
  }, node('title', {}, name), ...groups);
}

export function badgeSvgTree(config) {
  return compose([layout(config)], 0);
}

export function badgeRowSvgTree(configs, gap = 8) {
  const spacing = Number.isFinite(gap) ? Math.min(64, Math.max(0, Math.round(gap))) : 8;
  const items = Array.isArray(configs) ? configs.slice(0, TRAY_LIMIT).filter(isRecord) : [];
  return compose(items.map(layout), spacing);
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
function escapeXml(str) {
  return String(str).replace(/[&<>"']/g, ch => entities[ch]);
}

function xml(tree) {
  if (typeof tree === 'string') return escapeXml(tree);
  const { tag, attrs, children } = tree;
  const attributes = Object.entries(attrs).map(([key, val]) => ` ${key}="${escapeXml(val)}"`).join('');
  const start = `<${tag}${attributes}`;
  return children.length ? `${start}>${children.map(xml).join('')}</${tag}>` : `${start}/>`;
}

export function exportBadgeSvg(config) {
  return xml(badgeSvgTree(config));
}

export function exportBadgeRowSvg(configs, gap = 8) {
  return xml(badgeRowSvgTree(configs, gap));
}

export function exportBadgeSnippet(config, format = 'svg') {
  const tree = badgeSvgTree(config);
  const svg = xml(tree);
  if (format !== 'markdown' && format !== 'html') return svg;
  const name = tree.attrs['aria-label'];
  const uri = 'data:image/svg+xml,' + encodeURIComponent(svg).replace(/[!'()*]/g,
    ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
  if (format === 'html') return `<img src="${uri}" alt="${escapeXml(name)}">`;
  const alt = escapeXml(name).replace(/[\\[\]()`*_!~|]/g, '\\$&');
  return `![${alt}](${uri})`;
}

function cleanTray(list) {
  if (!Array.isArray(list)) return [];
  const tray = [];
  for (const item of list.slice(0, TRAY_LIMIT)) {
    if (!isRecord(item) || ['__proto__', 'prototype', 'constructor'].some(k => Object.hasOwn(item, k))) return [];
    const proto = Object.getPrototypeOf(item);
    if (proto !== null && proto !== Object.prototype) return [];
    // A tray entry is a flat record. Reject damaged text fields and nested payloads.
    if (Object.values(item).some(v => v !== null && typeof v === 'object')) return [];
    for (const key of ['label', 'value']) {
      if (!Object.hasOwn(item, key) || (typeof item[key] !== 'string' && !Number.isFinite(item[key]))) return [];
    }
    tray.push(normalizeBadgeConfig(item));
  }
  return tray;
}

export function serializeBadgeTray(list) {
  return JSON.stringify(cleanTray(list));
}

export function deserializeBadgeTray(json) {
  if (typeof json !== 'string' || json.length > 65536) return [];
  try {
    return cleanTray(JSON.parse(json));
  } catch {
    return [];
  }
}
