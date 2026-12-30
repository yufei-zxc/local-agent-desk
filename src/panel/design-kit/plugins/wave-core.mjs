function freezeTree(value) {
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') freezeTree(child);
  }
  return Object.freeze(value);
}

export const WAVE_STYLES = freezeTree({
  wave:  { id: 'wave',  label: '平滑谐波' },
  peaks: { id: 'peaks', label: '多层峰峦' },
  slant: { id: 'slant', label: '几何折角' },
  curve: { id: 'curve', label: '柔弧贝塞尔' },
});

export const WAVE_PALETTES = freezeTree({
  jade: {
    id: 'jade', label: '翡翠薄雾', topColor: '#E1F6F0', bottomColor: '#FFFFFF',
    colors: ['#A3E8D5', '#55D1B4', '#10B395', '#078375'],
  },
  obsidian: {
    id: 'obsidian', label: '曜石暮色', topColor: '#303B50', bottomColor: '#101722',
    colors: ['#8594AC', '#62748F', '#455571', '#222E45'],
  },
  aurora: {
    id: 'aurora', label: '极光青蓝', topColor: '#E3F7FF', bottomColor: '#F8FAFF',
    colors: ['#9EE5F4', '#52C8E8', '#3098E3', '#4864D6'],
  },
  linen: {
    id: 'linen', label: '宣纸暖灰', topColor: '#F7F3EC', bottomColor: '#FFFDF9',
    colors: ['#E6DBC9', '#CFBFA9', '#B49D86', '#886F5D'],
  },
  sunset: {
    id: 'sunset', label: '晚霞珊瑚', topColor: '#FFEFE6', bottomColor: '#FFFDFC',
    colors: ['#FFD0AC', '#FFA180', '#FA786B', '#D95268'],
  },
});

export const MAX_PRESETS = 8;
const forbidden = ['__proto__', 'prototype', 'constructor'];

function isRecord(value) {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return (proto === null || proto === Object.prototype) &&
    !forbidden.some(key => Object.hasOwn(value, key));
}

// Only consume own data properties. In particular, don't run accessors or valueOf.
function own(record, key) {
  return Object.getOwnPropertyDescriptor(record, key)?.value;
}

function integer(value, min, max, fallback) {
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)) value = Number(value);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function color(value, fallback) {
  if (typeof value !== 'string' || !/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(value)) return fallback;
  const hex = value.length === 4 ? value.replace(/[a-f\d]/gi, '$&$&') : value;
  return hex.toUpperCase();
}

export function normalizeWaveConfig(config) {
  const data = isRecord(config) ? config : {};
  const read = key => own(data, key);
  const style = read('style');
  const palette = read('palette');
  const scheme = typeof palette === 'string' && Object.hasOwn(WAVE_PALETTES, palette)
    ? WAVE_PALETTES[palette] : WAVE_PALETTES.jade;
  return {
    style: typeof style === 'string' && Object.hasOwn(WAVE_STYLES, style) ? style : 'wave',
    palette: scheme.id,
    layers: integer(read('layers'), 1, 5, 4),
    width: integer(read('width'), 400, 2400, 1440),
    height: integer(read('height'), 48, 320, 180),
    amplitude: integer(read('amplitude'), 0, 100, 70),
    complexity: integer(read('complexity'), 1, 12, 4),
    seed: integer(read('seed'), 0, 0xFFFFFFFF, 2026),
    position: read('position') === 'top' ? 'top' : 'bottom',
    flipX: read('flipX') === true,
    gradient: read('gradient') !== false,
    topColor: color(read('topColor'), scheme.topColor),
    bottomColor: color(read('bottomColor'), scheme.bottomColor),
  };
}

function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let n = Math.imul(seed ^ (seed >>> 15), seed | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

// Normalized points. Cubic runs use [start, handle, handle, end, ...], so
// reversing the whole sequence also exchanges the two handles of each span.
function outline(c, layer, random, phase) {
  const { style, complexity, layers } = c;
  const depth = layers === 1 ? 0.5 : layer / (layers - 1);
  const center = 0.5 + (depth - 0.5) * (0.33 + layers * 0.032);
  const scale = c.amplitude / 100 * (layers === 1 ? 0.43 : 0.26);
  const points = [];
  const add = (x, y) => points.push([x, Math.max(0.01, Math.min(0.99, center + y * scale))]);

  if (style === 'wave') {
    const frequency = 2 * Math.PI * (0.52 + complexity * 0.165 + random() * 0.09);
    const offset = phase - depth * 1.68 + random() * 0.3;
    const overtone = random() * 2 * Math.PI;
    const count = complexity + 5;
    // Cubic Hermite interpolation of two harmonics, with shared tangents.
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const angle = frequency * t + offset;
      const y = 0.84 * Math.sin(angle) + 0.16 * Math.sin(2 * angle + overtone);
      const slope = (0.84 * Math.cos(angle) + 0.32 * Math.cos(2 * angle + overtone)) * frequency / (3 * count);
      if (i) add(t - 1 / (3 * count), y - slope);
      add(t, y);
      if (i < count) add(t + 1 / (3 * count), y + slope);
    }
  } else if (style === 'curve') {
    const count = Math.ceil(complexity / 4);
    let y = random() * 0.6 - 0.75;
    add(0, y);
    for (let i = 0; i < count; i++) {
      const bend = (1 - (i % 2) * 2) * (0.62 + random() * 0.32 + complexity / 36);
      add((i + 0.15 + random() * 0.22) / count, y + bend * 1.42);
      y = random() * 0.6 - 0.75;
      add((i + 0.65 + random() * 0.2) / count, y + bend * 1.42);
      add((i + 1) / count, y);
    }
  } else {
    const peaks = style === 'peaks';
    const count = peaks ? 2 * complexity + 2 : 1 + Math.ceil(complexity / 3);
    for (let i = 0; i <= count; i++) {
      const spread = peaks ? 0.7 : 0.36 + complexity * 0.043;
      const t = i === 0 || i === count ? i / count : (i + (random() - 0.5) * spread) / count;
      const sign = i % 2 ? -1 : 1;
      const y = peaks ? sign * (0.3 + random() * 0.68) : sign * (0.68 + random() * 0.3);
      add(t, y);
    }
  }
  return points;
}

function pathData(c, points) {
  const cubic = c.style === 'wave' || c.style === 'curve';
  const top = c.position === 'top';
  const edge = top ? 0 : c.height;
  if (c.flipX) points.reverse();
  const coords = points.map(([x, y]) => {
    const px = Math.round(x * c.width * 100);
    const py = Math.round(y * c.height * 100);
    return `${(c.flipX ? c.width * 100 - px : px) / 100} ${(top ? c.height * 100 - py : py) / 100}`;
  });
  let d = `M${coords[0]}`;
  for (let i = 1; i < coords.length; i += cubic ? 3 : 1) {
    d += cubic ? ` C${coords[i]} ${coords[i + 1]} ${coords[i + 2]}` : ` L${coords[i]}`;
  }
  return `${d} L${c.width} ${edge} L0 ${edge} Z`;
}

function gradientId(c) {
  if (c.layers !== 1) return `swd-${c.palette}`;
  const edge = c.position === 'top' ? c.topColor : c.bottomColor;
  return `swd-${c.palette}-${c.position}-${edge.slice(1)}`;
}

function modelFrom(c) {
  const random = seededRandom(c.seed);
  const phase = random() * 2 * Math.PI - Math.PI;
  const colors = WAVE_PALETTES[c.palette].colors;
  const edge = c.position === 'top' ? c.topColor : c.bottomColor;
  const gradientStops = !c.gradient ? [] : [
    { offset: '0%', color: colors[2] },
    { offset: '100%', color: c.layers === 1 ? edge : colors[3] },
  ];
  const layers = Array.from({ length: c.layers }, (_, index) => {
    const front = index === c.layers - 1;
    const accent = index === c.layers - 2;
    let fill = front ? edge : colors[accent ? 3 : index];
    if (c.gradient && (accent || c.layers === 1)) fill = `url(#${gradientId(c)})`;
    const opacity = c.layers === 5 && index === 2 && c.gradient ? 0.65 : 1;
    return { d: pathData(c, outline(c, index, random, phase)), fill, opacity };
  });
  return { viewBox: `0 0 ${c.width} ${c.height}`, width: c.width, height: c.height, layers, gradientStops };
}

export function buildWaveModel(config) {
  return modelFrom(normalizeWaveConfig(config));
}

// A small shared SVG description keeps DOM rendering and file exports identical.
// The preview supplies its own background so the mock hero can sit behind the waves.
export function waveSvgTree(config, { previewId, fluid = false } = {}) {
  const c = normalizeWaveConfig(config);
  const { viewBox, width, height, layers, gradientStops } = modelFrom(c);
  const children = [];
  const id = previewId || gradientId(c);
  if (gradientStops.length) {
    const direction = c.layers > 1 ? { x2: '100%', y2: '0%' }
      : { x2: '0%', y1: c.position === 'top' ? '100%' : '0%', y2: c.position === 'top' ? '0%' : '100%' };
    children.push(['defs', {}, [
      ['linearGradient', { id, ...direction }, gradientStops.map(({ offset, color }) =>
        ['stop', { offset, 'stop-color': color }])],
    ]]);
  }
  if (!previewId) {
    children.push(['rect', { width, height, fill: c.position === 'top' ? c.bottomColor : c.topColor }]);
  }
  for (const { d, fill, opacity } of layers) {
    children.push(['path', { d, fill: fill.startsWith('url(') ? `url(#${id})` : fill, opacity }]);
  }
  return ['svg', {
    xmlns: 'http://www.w3.org/2000/svg', viewBox, width: fluid ? '100%' : width, height,
    preserveAspectRatio: 'none',
  }, children];
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '{': '&#123;', '}': '&#125;' };
function serializeNode([tag, attrs, children], indent = '', jsx = false) {
  const attributes = Object.entries(attrs).map(([key, value]) => {
    const name = jsx && key === 'stop-color' ? 'stopColor' : key;
    const escaped = String(value).replace(/[&<>"'{}]/g, char => entities[char]);
    return ` ${name}="${escaped}"`;
  }).join('');
  const start = `${indent}<${tag}${attributes}`;
  if (!children) return `${start} />`;
  const content = children.map(child => serializeNode(child, indent + '  ', jsx)).join('\n');
  return `${start}>\n${content}\n${indent}</${tag}>`;
}

export function exportWaveSvg(config) {
  return serializeNode(waveSvgTree(config));
}

export function estimateSvgSize(svgText) {
  const bytes = new TextEncoder().encode(typeof svgText === 'string' ? svgText : '').byteLength;
  const label = bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(2)} KB`;
  const hint = bytes > 4096 ? 'SVG 超过 4 KB，可减少层数或降低复杂度。' : '';
  return { bytes, label, hint };
}

export function exportWaveCss(config) {
  const c = normalizeWaveConfig(config);
  const uri = encodeURIComponent(exportWaveSvg(c)).replace(/[!'()*]/g, s => `%${s.charCodeAt(0).toString(16)}`);
  return `.wave-divider {
  width: 100%;
  height: ${c.height}px;
  background-image: url("data:image/svg+xml,${uri}");
  background-repeat: no-repeat;
  background-size: 100% 100%;
}`;
}

export function exportWaveHtml(config) {
  const svg = serializeNode(waveSvgTree(config, { fluid: true }), '  ');
  return `<div aria-hidden="true" style="line-height:0;overflow:hidden">\n${svg}\n</div>`;
}

export function exportWaveReact(config) {
  const tree = waveSvgTree(config, { fluid: true });
  tree[1]['aria-hidden'] = 'true';
  tree[1].display = 'block';
  return `export default function WaveDivider() {\n  return (\n${serializeNode(tree, '    ', true)}\n  );\n}`;
}

function cleanPresets(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  for (let i = 0; i < Math.min(list.length, MAX_PRESETS); i++) {
    const item = own(list, i);
    if (!isRecord(item) || !isRecord(own(item, 'config'))) continue;
    const name = own(item, 'name');
    if (typeof name !== 'string' || !/^[\p{L}\p{N} ·_#-]{1,48}$/u.test(name) || !name.trim()) continue;
    result.push({ name: name.trim(), config: normalizeWaveConfig(own(item, 'config')) });
  }
  return result;
}

export function serializeWavePresets(list) {
  return JSON.stringify(cleanPresets(list));
}

function readPresetJson(json) {
  if (typeof json !== 'string' || json.length > 65536) throw new TypeError('Invalid preset data');
  return JSON.parse(json, (key, value) => {
    if (forbidden.includes(key)) throw new TypeError('Invalid preset key');
    return value;
  });
}

export function deserializeWavePresets(json) {
  try {
    return cleanPresets(readPresetJson(json));
  } catch {
    return [];
  }
}

// Storage recovery may salvage records. An explicit import must instead reject
// the whole batch if any entry would be dropped, truncated or silently repaired.
export function parseWavePresetBackup(json) {
  const raw = readPresetJson(json);
  if (!Array.isArray(raw) || !raw.length) throw new TypeError('Expected a non-empty preset array');
  if (raw.length > MAX_PRESETS) throw new RangeError('Too many presets');
  const items = cleanPresets(raw);
  if (items.length !== raw.length) throw new TypeError('Invalid preset');
  for (const [i, item] of raw.entries()) {
    if (Object.keys(item).length !== 2) throw new TypeError('Unexpected preset field');
    const normalized = items[i].config;
    for (const [key, value] of Object.entries(item.config)) {
      const expected = key === 'topColor' || key === 'bottomColor' ? color(value, null) : value;
      if (!Object.hasOwn(normalized, key) || normalized[key] !== expected) throw new TypeError('Invalid preset setting');
    }
  }
  return items;
}
