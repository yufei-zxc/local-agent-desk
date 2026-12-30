function freezeTree(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeTree);
    Object.freeze(value);
  }
  return value;
}

export const CHART_TYPES = freezeTree([
  { id: 'line', label: '折线图' },
  { id: 'bar', label: '柱状图' },
  { id: 'scatter', label: '散点图' },
  { id: 'donut', label: '环形图' },
]);

export const CHART_PALETTES = freezeTree([
  { id: 'jade', label: '翡翠玉', colors: ['#0c9e80', '#67cbb1', '#388594', '#a3dfcf', '#f4bd79', '#8199b1'] },
  { id: 'slate', label: '黛青', colors: ['#596a8c', '#94a6c6', '#829bc0', '#5b989b', '#bfcce4', '#e1b69b'] },
  { id: 'amber', label: '琥珀', colors: ['#e59b36', '#f1bf6c', '#d67553', '#f7d598', '#b78b74', '#819e95'] },
  { id: 'ocean', label: '深海', colors: ['#4484df', '#72b4ed', '#686fbd', '#96d9ee', '#66bcb3', '#a8b1db'] },
]);

export const SAMPLE_DATASETS = freezeTree([
  {
    id: 'focus', title: '每日专注分钟', type: 'line',
    text: '06/01, 32\n06/02, 55\n06/03, 42\n06/04, 74\n06/05, 63\n06/06, 88\n06/07, 54\n06/08, 70\n06/09, 62\n06/10, 96\n06/11, 82\n06/12, 112',
  },
  {
    id: 'latency', title: '接口 P95 耗时（ms）', type: 'bar',
    text: 'label,value\n09:00,132\n10:00,165\n11:00,199\n12:00,154\n13:00,121\n14:00,145\n15:00,174\n16:00,183\n17:00,158\n18:00,114',
  },
  {
    id: 'tasks', title: '任务类别占比', type: 'donut',
    text: '产品设计,36\n研发,28\n测试,18\n文档,12\n其他,6',
  },
  {
    id: 'temperature', title: '实验温度曲线（°C）', type: 'scatter',
    text: 'x,y\n0,22.5\n2,23.6\n3,25.1\n5,24.2\n6,27.4\n8,28.9\n9,27.7\n11,30.8\n12,31.1\n14,30.4\n15,32.3\n17,34.6\n18,33.1\n20,35.8',
  },
]);

const LIMIT = 200;
const own = (obj, key) => obj != null && Object.hasOwn(obj, key);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function number(value) {
  if (typeof value === 'string' && decimal.test(value.trim())) value = Number(value);
  return Number.isFinite(value) ? value : null;
}

function text(value) {
  if (typeof value !== 'string' && !Number.isFinite(value)) return '';
  // XML 1.0 excludes isolated surrogates and most C0 controls.
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '')
    .replace(/\s+/gu, ' ').trim();
}

function readPoint(item, index, columns = 'auto') {
  let label, x, y;
  if (Array.isArray(item)) {
    if (item.length !== 2) return null;
    const first = item[0];
    label = text(first);
    if (!label) return null;
    if (columns !== 'label') {
      x = number(first);
      if (x === null && (columns === 'xy' || decimal.test(label) || /^[+-]?(infinity|nan)$/i.test(label))) return null;
    }
    y = number(item[1]);
  } else if (item && typeof item === 'object') {
    if (['__proto__', 'prototype', 'constructor'].some(key => own(item, key))) return null;
    if (own(item, 'x')) {
      x = number(item.x);
      if (x === null) return null;
    }
    if (own(item, 'label')) label = text(item.label);
    y = number(own(item, 'y') ? item.y : own(item, 'value') ? item.value : null);
  } else {
    y = number(item);
  }
  if (y === null) return null;
  x ??= index + 1;
  return { x, y, label: label || String(x) };
}

// One record per line. A quoted CSV field may contain commas and doubled quotes.
function fields(line) {
  if (line.includes('\t')) return line.split('\t').map(s => s.trim());
  if (!line.includes('"')) return line.split(/[,，]/).map(s => s.trim());
  const result = [];
  let field = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (c === ',' || c === '，')) {
      result.push(field.trim());
      field = '';
    } else field += c;
  }
  return quoted ? [] : [...result, field.trim()];
}

export function parseChartInput(input, maxPoints = LIMIT) {
  const cap = Number.isFinite(maxPoints) ? clamp(Math.trunc(maxPoints), 0, LIMIT) : LIMIT;
  const result = { points: [], skipped: 0, skippedLines: [], truncated: false };
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return result;
  function add(item, row, columns) {
    const point = readPoint(item, result.points.length, columns);
    if (!point) {
      result.skipped++;
      if (result.skippedLines.length < 10) result.skippedLines.push(row);
    } else if (result.points.length >= cap) {
      result.truncated = true;
      return false;
    } else result.points.push(point);
    return true;
  }
  if (raw.startsWith('[') || raw.startsWith('{')) {
    let array;
    try { array = JSON.parse(raw); } catch { /* Incomplete JSON while typing. */ }
    if (!Array.isArray(array)) add(null, 1);
    else {
      for (const [i, item] of array.entries()) {
        if (!add(item, i + 1)) break;
      }
    }
    return result;
  }

  // A single comma-separated numeric row is a list. Multiple pairs are a table.
  const multiline = /[\r\n]/.test(raw);
  let columns = 'auto';
  let table = false;
  let row = 0, first = true;
  for (const match of input.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    row++;
    const line = match[0].trim();
    if (!line) continue;
    const parts = fields(line);
    if (first) {
      first = false;
      if (parts.length === 2 && /^(label|name|标签|名称|x)$/i.test(parts[0]) && /^(value|y|值|数值)$/i.test(parts[1])) {
        columns = parts[0].toLowerCase() === 'x' ? 'xy' : 'label';
        table = true;
        continue;
      }
      table = parts.length === 2 && (multiline || line.includes('\t') || number(parts[0]) === null);
    }
    if (table || parts.length === 0) {
      if (!add(parts, row, columns)) break;
    } else {
      for (const token of line.split(/[\s,，;；]+/)) {
        if (token && !add(token, row)) return result;
      }
    }
  }
  return result;
}

function validPoints(points, limit = Infinity) {
  const out = [];
  if (Array.isArray(points)) {
    for (const item of points) {
      const point = readPoint(item, out.length);
      if (point) out.push(point);
      if (out.length === limit) break;
    }
  }
  return out;
}

// Compensated summation keeps small contributions when positive and negative
// samples nearly cancel. Scale extreme inputs before differences or squares.
function sumOf(values) {
  let total = 0, correction = 0;
  for (const n of values) {
    const next = total + n;
    correction += Math.abs(total) >= Math.abs(n) ? (total - next) + n : (n - next) + total;
    total = next;
  }
  return total + correction;
}

function scaleFor(values) {
  const peak = values.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  return peak > 1e100 || (peak > 0 && peak < 1e-100) ? peak : 1;
}

const finite = n => Number.isNaN(n) ? 0 : clamp(n, -Number.MAX_VALUE, Number.MAX_VALUE);

export function computeSummaryStats(points) {
  const data = validPoints(points);
  const count = data.length;
  if (!count) return { count, sum: 0, mean: 0, median: 0, min: 0, max: 0, range: 0, stdDev: 0, slope: 0, trend: 'flat' };
  const xs = data.map(p => p.x), ys = data.map(p => p.y);
  const sx = scaleFor(xs), sy = scaleFor(ys);
  const x = xs.map(v => v / sx), y = ys.map(v => v / sy);
  const total = sumOf(y);
  // Center relative to an observed value to retain small offsets on large baselines.
  function center(values) {
    const offsets = values.map(v => v - values[0]);
    const avg = sumOf(offsets) / count;
    return offsets.map(v => v - avg);
  }
  const dx = center(x), dy = center(y);
  const xx = sumOf(dx.map(v => v * v));
  const xy = sumOf(dx.map((v, i) => v * dy[i]));
  const slope = xx ? finite((xy / xx) * (sy / sx)) : 0;
  const stdDev = finite(Math.sqrt(sumOf(dy.map(v => v * v)) / count) * sy);
  ys.sort((a, b) => a - b);
  const min = ys[0], max = ys[count - 1], mid = Math.floor(count / 2);
  const pair = ys[mid - 1] + ys[mid];
  const median = count % 2 ? ys[mid] : Number.isFinite(pair) ? pair / 2 : ys[mid - 1] / 2 + ys[mid] / 2;
  return {
    count, sum: finite(total * sy), mean: min === max ? min : finite((total / count) * sy),
    median, min, max, range: finite(max - min), stdDev, slope,
    trend: slope > 0 ? 'up' : slope < 0 ? 'down' : 'flat',
  };
}

function preferences(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  const pick = (key, list) => own(source, key) && list.some(v => v.id === source[key]) ? source[key] : list[0].id;
  return {
    type: pick('type', CHART_TYPES), palette: pick('palette', CHART_PALETTES),
    grid: own(source, 'grid') && typeof source.grid === 'boolean' ? source.grid : true,
  };
}

export function serializeChartPrefs(prefs) {
  return JSON.stringify(preferences(prefs));
}

export function deserializeChartPrefs(json) {
  try { return preferences(JSON.parse(json)); } catch { return preferences(null); }
}

// Geometry and serialization share a small tree of SVG primitives. Attribute
// names, tag names, paint and references come exclusively from the renderer.
export function formatNumber(value, digits = 2) {
  if (!Number.isFinite(value) || value === 0) return '0';
  if (Math.abs(value) >= 1e6 || Math.abs(value) < 10 ** -digits) return value.toExponential(1).replace('.0e', 'e');
  return String(+value.toFixed(digits));
}

const round = n => Math.round(n * 100) / 100;
const node = (tag, attrs, children = []) => ({ tag, attrs, children });
function shorten(value, length) {
  const chars = Array.from(value);
  return chars.length > length ? chars.slice(0, Math.max(1, length - 1)).join('') + '…' : value;
}

function axis(values, includeZero) {
  const scale = scaleFor(values);
  let min = Math.min(...values) / scale, max = Math.max(...values) / scale;
  if (includeZero || Math.min(Math.abs(min), Math.abs(max)) < (max - min) / 2) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  const padding = Math.abs(max) * 0.1 || 1;
  if (min === max) { min -= padding; max += padding; }
  const span = max - min;
  // A few ULPs of variation on a large baseline cannot support regular ticks.
  if (span < Math.max(Math.abs(min), Math.abs(max)) * 1e-13) {
    min -= padding;
    max += padding;
  }
  const rough = (max - min) / 6;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find(v => v * magnitude >= rough) * magnitude;
  const start = Math.floor(min / step), end = Math.ceil(max / step);
  const ticks = Array.from({ length: end - start + 1 }, (_, i) => {
    const n = (start + i) * step;
    return { value: finite(n * scale), fraction: i / (end - start) };
  });
  return { ticks, position: value => (value / scale / step - start) / (end - start) };
}

// A bounded tangent at each knot prevents smoothing from overshooting extrema.
function linePath(coords) {
  const slopes = coords.slice(1).map((p, i) => {
    const dx = p.x - coords[i].x;
    return dx > 0 ? (p.y - coords[i].y) / dx : null;
  });
  const tangents = coords.map((_, i) => {
    const a = slopes[i - 1], b = slopes[i];
    if (i === 0) return b ?? 0;
    if (i === coords.length - 1) return a ?? 0;
    return a * b > 0 ? 2 * a * b / (a + b) : 0;
  });
  let d = `M ${coords[0].x} ${coords[0].y}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1], next = coords[i];
    const dx = (next.x - prev.x) / 3;
    d += dx <= 0 ? ` L ${next.x} ${next.y}`
      : ` C ${round(prev.x + dx)} ${round(prev.y + tangents[i - 1] * dx)} ${round(next.x - dx)} ${round(next.y - tangents[i] * dx)} ${next.x} ${next.y}`;
  }
  return d;
}

function cartesian(ctx, data, options) {
  const { model, top, ink, muted, rule, colors, label, mark } = ctx;
  const { width, height, type, elements } = model;
  const color = colors[0], bar = type === 'bar', line = type === 'line';
  const yAxis = axis(data.map(p => p.y), bar);
  const yTicks = yAxis.ticks.map(t => formatNumber(t.value, 4));
  const left = Math.max(32, ...yTicks.map(v => v.length * 7 + 16));
  const right = width - (width < 400 ? 12 : 22);
  const yTop = top + (options.showLabels ? 24 : 13), bottom = height - 32;
  const chartWidth = right - left, chartHeight = bottom - yTop;
  const yAt = f => round(bottom - f * chartHeight);
  const baseline = yAt(clamp(yAxis.position(0), 0, 1));
  const xs = data.map(p => p.x), scale = scaleFor(xs);
  const low = Math.min(...xs) / scale, high = Math.max(...xs) / scale;
  const step = chartWidth / data.length;
  const coords = data.map((p, i) => ({
    x: round(bar ? left + (i + 0.5) * step : left + (high === low ? 0.5 : (p.x / scale - low) / (high - low)) * chartWidth),
    y: yAt(yAxis.position(p.y)),
  }));
  yAxis.ticks.forEach(({ fraction, value }, i) => {
    const y = yAt(fraction);
    if (ctx.grid || (bar && value === 0)) {
      elements.push(node('line', { x1: left, x2: right, y1: y, y2: y, stroke: rule,
        'stroke-dasharray': i && !(bar && value === 0) ? '4 5' : 'none' }));
    }
    label(left - 13, y + 4, yTicks[i], muted, 12, 'end');
  });

  const sorted = coords.map((p, i) => ({ ...p, i })).sort((a, b) => a.x - b.x);
  let lastX = -Infinity;
  const gap = width < 480 ? 48 : 58;
  const last = sorted.at(-1).x;
  for (const { x, i } of sorted) {
    if (x - lastX < gap || (x !== last && last - x < gap && lastX !== -Infinity)) continue;
    const str = shorten(data[i].label, /[^\x00-\x7f]/.test(data[i].label) ? 4 : 7);
    const half = Math.min(gap / 2, str.length * 6);
    label(clamp(x, half, width - half), bottom + 23, str, muted, 12);
    lastX = x;
  }
  if (line && coords.length > 1) {
    const d = linePath(coords);
    if (options.fill !== false) {
      const id = `sparkline-area-${Number.isSafeInteger(options.instance) ? options.instance : 0}`;
      elements.unshift(node('defs', {}, [node('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, [
        node('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.29 }),
        node('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0.025 }),
      ])]));
      elements.push(node('path', { d: `${d} L ${coords.at(-1).x} ${baseline} L ${coords[0].x} ${baseline} Z`, fill: `url(#${id})` }));
    }
    elements.push(node('path', { d, fill: 'none', stroke: color, 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }
  coords.forEach(({ x, y }, i) => {
    const point = data[i];
    if (bar) {
      const w = Math.min(60, step * 0.64);
      mark('rect', { x: round(x - w / 2), y: Math.min(y, baseline), width: round(w), height: round(Math.max(1, Math.abs(baseline - y))),
        rx: round(Math.min(5, w / 4)), fill: color, 'fill-opacity': 0.88 }, point);
    } else if (line) {
      mark('circle', { cx: x, cy: y, r: step < 14 ? 1.6 : 4, fill: step < 14 ? color : ctx.paper, stroke: color, 'stroke-width': step < 14 ? 0 : 2.4 }, point);
    } else {
      mark('circle', { cx: x, cy: y, r: step < 10 ? 3.5 : 5.5, fill: color, 'fill-opacity': 0.78, stroke: color }, point);
    }
    if (options.showLabels) {
      label(clamp(x, 26, width - 26), y - 10, formatNumber(point.y), ink, 11);
    }
  });
}

function donut(ctx, data, options) {
  const { model, colors, top, rule, ink, muted, label, mark } = ctx;
  const { width, height, elements, legend } = model;
  const positive = data.filter(p => p.y > 0);
  const scale = scaleFor(positive.map(p => p.y));
  const total = sumOf(positive.map(p => p.y / scale));
  const stacked = width < 430 && height - top >= 230;
  const space = height - top;
  const limit = clamp(Math.floor((stacked ? space * 0.45 : space - 8) / 23), 2, colors.length);
  const slices = positive.map(p => ({ label: p.label, weight: p.y / scale }));
  if (slices.length > limit) {
    const rest = slices.splice(limit - 1);
    slices.push({ label: '其他', weight: sumOf(rest.map(s => s.weight)) });
  }
  const row = stacked ? 23 : Math.min(36, (space - 8) / Math.max(1, slices.length));
  const legendHeight = slices.length * row;
  const cx = width * (stacked || !slices.length ? 0.5 : 0.27);
  const cy = top + (space - (stacked ? legendHeight : 0)) / 2;
  const radius = round(Math.min(cx, cy - top) * 0.73);
  const thickness = round(radius * 0.4);
  const lx = stacked ? 16 : width * 0.55, end = width - (stacked ? 16 : width * 0.06);
  const ly = stacked ? height - legendHeight : top + (space - legendHeight) / 2;
  const ring = { cx: round(cx), cy: round(cy), r: radius, fill: 'none', 'stroke-width': thickness };
  if (!slices.length) elements.push(node('circle', { ...ring, stroke: rule }));
  let angle = -Math.PI / 2;
  const location = a => `${round(cx + Math.cos(a) * radius)} ${round(cy + Math.sin(a) * radius)}`;
  slices.forEach(({ weight, label: name }, i) => {
    const color = colors[i], share = weight / total, value = finite(weight * scale);
    const percent = `${formatNumber(100 * share, 1)}%`;
    const span = Math.PI * 2 * share, gap = Math.min(span * 0.1, 1.6 / radius);
    const point = { label: name, y: value };
    if (slices.length === 1) mark('circle', { ...ring, stroke: color }, point);
    else {
      const d = `M ${location(angle + gap)} A ${radius} ${radius} 0 ${span - 2 * gap > Math.PI ? 1 : 0} 1 ${location(angle + span - gap)}`;
      mark('path', { d, fill: 'none', stroke: color, 'stroke-width': thickness }, point);
    }
    angle += span;
    legend.push({ label: name, value, percent, color });
    const y = round(ly + (i + 0.5) * row);
    elements.push(node('circle', { cx: round(lx), cy: y, r: 5, fill: color }));
    const info = options.showLabels && end - lx > 155 ? `${formatNumber(value)} · ${percent}` : percent;
    label(lx + 14, y + 4, shorten(name, Math.max(2, Math.floor((end - lx - 20 - info.length * 7) / 13))), ink, 12, 'start');
    label(end, y + 4, info, muted, 12, 'end');
  });
  const display = formatNumber(finite(total * scale));
  label(cx, cy - 5, '合计', muted, 12);
  label(cx, cy + 21, display, ink, clamp(radius * 2 / display.length, 10, 24), 'middle', 650);
}

export function buildChartModel(points, options = {}) {
  const data = validPoints(points, LIMIT);
  const { type, grid, palette } = preferences(options);
  const colors = CHART_PALETTES.find(p => p.id === palette).colors;
  const width = clamp(Math.round(number(options.width) ?? 800), 240, 4096);
  const height = clamp(Math.round(number(options.height) ?? 320), 180, 4096);
  const model = { type, width, height, viewBox: `0 0 ${width} ${height}`, elements: [], labels: [], legend: [] };
  const { dark } = options;
  const ink = dark ? '#e8f1f2' : '#1c2d38', muted = dark ? '#9baeb8' : '#748493';
  const rule = dark ? '#35454c' : '#dfe7e9', paper = dark ? '#192328' : '#ffffff';
  function label(x, y, value, fill, size, anchor = 'middle', weight = 400) {
    model.labels.push({ tag: 'text', attrs: { x: round(x), y: round(y), 'text-anchor': anchor, fill, 'font-size': round(size), 'font-weight': weight }, text: value });
  }
  function mark(tag, attrs, point) {
    model.elements.push({ ...node(tag, attrs), hint: `${point.label}：${formatNumber(point.y, 4)}` });
  }
  const title = text(options.title), top = title ? 40 : 0;
  if (title) label(12, 24, shorten(title, Math.floor((width - 24) / 18)), ink, 18, 'start', 650);
  const ctx = { model, grid, colors, ink, muted, rule, paper, top, label, mark };
  if (!data.length) label(width / 2, (height + top) / 2, '暂无有效数据', muted, 14);
  else if (type === 'donut') donut(ctx, data, options);
  else cartesian(ctx, data, options);
  return model;
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const escapeXml = value => String(value).replace(/[&<>"']/g, c => entities[c]);

function serializeNode({ tag, attrs, children, text: content, hint }) {
  const attributes = Object.entries(attrs).map(([k, v]) => `${k}="${escapeXml(v)}"`).join(' ');
  const start = attributes ? `<${tag} ${attributes}` : `<${tag}`;
  const body = content !== undefined ? escapeXml(content) : hint ? `<title>${escapeXml(hint)}</title>` : children.map(serializeNode).join('');
  return body ? `${start}>${body}</${tag}>` : `${start}/>`;
}

export function exportChartSvg(points, options = {}) {
  const model = buildChartModel(points, options);
  const title = text(options.title) || CHART_TYPES.find(t => t.id === model.type).label;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${model.width}" height="${model.height}" viewBox="${model.viewBox}" role="img" font-family="system-ui, sans-serif">`,
    `  <title>${escapeXml(title)}</title>`,
    ...[...model.elements, ...model.labels].map(item => `  ${serializeNode(item)}`),
    '</svg>',
  ].join('\n');
}

function markdown(value) {
  return text(value).replace(/[!"#$%&'()*+\-./:;<=>?@[\\\]^_`{|}~]/g, c => `&#${c.charCodeAt(0)};`);
}

export function exportStatsMarkdown(stats, points, title) {
  const data = validPoints(points);
  const s = stats ?? computeSummaryStats(data);
  const fmt = n => formatNumber(n, 4);
  const extreme = n => {
    const first = data.find(p => p.y === n);
    return fmt(n) + (first ? `（${markdown(first.label)}）` : '');
  };
  const rows = [
    ['样本数', fmt(s.count)], ['总和', fmt(s.sum)], ['均值', fmt(s.mean)], ['中位数', fmt(s.median)],
    ['最小值', extreme(s.min)], ['最大值', extreme(s.max)], ['极差', fmt(s.range)], ['标准差', fmt(s.stdDev)],
    ['趋势斜率', fmt(s.slope)], ['趋势', s.trend === 'up' ? '上升' : s.trend === 'down' ? '下降' : '平稳'],
  ];
  return [`## ${markdown(title) || '数据统计摘要'}`, '', '| 指标 | 数值 |', '| :--- | ---: |',
    ...rows.map(([name, value]) => `| ${name} | ${value} |`), ''].join('\n');
}
