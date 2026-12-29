const DEFAULT_BOX = '0 0 24 24';
const XMLNS = 'http://www.w3.org/2000/svg';
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };

function decodeXml(text) {
  return text.replace(/&(amp|quot|apos|lt|gt|#\d+|#x[\da-fA-F]+);/g, (_, key) => {
    if (key[0] !== '#') return ENTITIES[key];
    const n = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
      ? String.fromCodePoint(n) : '\uFFFD';
  }).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '\uFFFD');
}

function escapeXml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

// 只识别 SVG 所需的 XML 子集。游标只向前移动；不展开 DTD、外部实体或处理指令。
function readNodes(text, warnings) {
  if (typeof text !== 'string' || !text.trim()) {
    warnings.push('SVG 内容为空。');
    return [];
  }
  const root = { children: [] };
  const stack = [root];
  const tag = /<(\/?)([a-zA-Z_][\w:.-]*)/y;
  const attribute = /\s+([\w:.-]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)'|([^\s"'<>`=]+?)(?=\s|\/?>))/y;
  const end = /\s*(\/?)>/y;
  const voidEmbed = !/<\/embed\s*>/i.test(text);
  let pos = 0;
  function invalid() {
    warnings.push(`SVG 结构损坏或嵌套过深（位置 ${pos + 1}），已忽略该片段。`);
    return [];
  }

  while (pos < text.length) {
    const parent = stack.at(-1);
    if (text[pos] !== '<') {
      const next = text.indexOf('<', pos);
      const value = text.slice(pos, next < 0 ? text.length : next);
      if (value.trim() && parent === root) return invalid();
      parent.children.push(decodeXml(value));
      pos += value.length;
      continue;
    }
    const terminator = text.startsWith('<!--', pos) ? '-->' : text.startsWith('<?', pos) ? '?>'
      : text.startsWith('<![CDATA[', pos) ? ']]>' : null;
    if (terminator) {
      const next = text.indexOf(terminator, pos + 2);
      if (next < 0) return invalid();
      if (terminator === ']]>') parent.children.push(text.slice(pos + 9, next));
      pos = next + terminator.length;
      continue;
    }
    tag.lastIndex = pos;
    const match = tag.exec(text);
    if (!match) return invalid();
    const name = match[2].toLowerCase();
    const attrs = [];
    let cursor = tag.lastIndex;
    if (!match[1]) {
      attribute.lastIndex = cursor;
      for (let a; (a = attribute.exec(text));) {
        attrs.push([a[1].toLowerCase(), decodeXml(a[2] ?? a[3] ?? a[4])]);
        cursor = attribute.lastIndex;
      }
    }
    end.lastIndex = cursor;
    const ending = end.exec(text);
    if (!ending) return invalid();
    if (match[1]) {
      if (ending[1] || parent.name !== name) return invalid();
      parent.innerEnd = pos;
      stack.pop();
    } else {
      const node = { name, attrs, children: [], innerStart: end.lastIndex, innerEnd: end.lastIndex };
      parent.children.push(node);
      if (!ending[1] && !(name === 'embed' && voidEmbed)) {
        // 不解析被禁止的脚本或 HTML 子树，其中可能出现小于号或 HTML 空元素。
        if (['script', 'style', 'foreignobject', 'iframe', 'object'].includes(name)) {
          const close = new RegExp(`</${name}\\s*>`, 'ig');
          close.lastIndex = end.lastIndex;
          if (!close.exec(text)) return invalid();
          pos = close.lastIndex;
          continue;
        }
        if (stack.length > 64) return invalid();
        stack.push(node);
      }
    }
    pos = end.lastIndex;
  }
  return stack.length === 1 ? root.children : invalid();
}

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function viewBox(value) {
  if (typeof value !== 'string' || /,\s*,/.test(value)) return null;
  const parts = value.trim().split(/[\s,]+/);
  if (parts.length !== 4 || !parts.every(v => NUMBER.test(v) && Number.isFinite(+v))) return null;
  const ratio = parts[2] / parts[3];
  return +parts[2] > 0 && +parts[3] > 0 && Number.isFinite(ratio) && ratio > 0 ? parts.join(' ') : null;
}

export function parseSvgDimensions(value) {
  const [, , width, height] = (viewBox(value) || DEFAULT_BOX).split(' ').map(Number);
  return { width, height, aspectRatio: width / height };
}

function symbolNodes(nodes, symbols = []) {
  for (const node of nodes) {
    if (node.name === 'symbol') symbols.push(node);
    else if (['svg', 'g', 'defs'].includes(node.name)) symbolNodes(node.children, symbols);
  }
  return symbols;
}

function describe(node, warnings, innerMarkup) {
  const attrs = Object.fromEntries(node.attrs);
  const id = attrs.id?.trim() || (node.name === 'svg' ? 'custom' : '');
  if (!id) {
    warnings.push('已跳过缺少 id 的 symbol。');
    return null;
  }
  const box = viewBox(attrs.viewbox);
  const notes = box ? [] : [`${id} 缺少有效的 viewBox，已使用 ${DEFAULT_BOX}。`];
  warnings.push(...notes);
  return { id, viewBox: box || DEFAULT_BOX, innerMarkup, warnings: notes };
}

/** 原样提取内部标记；即便没有解析结果，仍可从数组的 .warnings 读取诊断。 */
export function parseSvgSymbols(svgText) {
  const warnings = [];
  const nodes = symbolNodes(readNodes(svgText, warnings));
  if (!nodes.length && !warnings.length) warnings.push('未找到 symbol 元素。');
  const result = nodes.map(node => describe(node, warnings, svgText.slice(node.innerStart, node.innerEnd))).filter(Boolean);
  return Object.defineProperty(result, 'warnings', { value: warnings });
}

const ELEMENTS = new Map(`svg symbol g defs title desc path circle ellipse rect line polyline polygon
  text tspan use image linearGradient radialGradient stop clipPath mask pattern`.split(/\s+/).map(v => [v.toLowerCase(), v]));
const ATTRS = new Map(`xmlns id viewBox preserveAspectRatio x y x1 x2 y1 y2 cx cy r rx ry fx fy fr dx dy
  width height d points transform fill fill-opacity fill-rule stroke stroke-opacity stroke-width stroke-linecap
  stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset color opacity clip-path clip-rule mask
  vector-effect pathLength gradientUnits gradientTransform spreadMethod offset stop-color stop-opacity
  clipPathUnits maskUnits maskContentUnits patternUnits patternContentUnits patternTransform href
  font-size font-weight text-anchor dominant-baseline`.split(/\s+/).map(v => [v.toLowerCase(), v]));
const ID = /^[\p{L}\p{N}_.-]+$/u;
const LOCAL_PAINT = /^url\(#[\p{L}\p{N}_.-]+\)$/u;
const COLOR = /^(?:#[\da-f]{3,4}|#[\da-f]{6}(?:[\da-f]{2})?|[a-z]+|(?:rgba?|hsla?)\([\d\s.,%+\-/]+\))$/i;
const RASTER = /^data:image\/(?:png|gif|jpeg|webp|avif);base64,[a-z\d+/]+={0,2}$/i;

function validAttribute(tag, key, value) {
  if (!ATTRS.has(key)) return false;
  switch (key) {
    case 'xmlns': return tag === 'svg' && value === XMLNS;
    case 'id': return ID.test(value);
    case 'viewbox': return !!viewBox(value);
    case 'href':
      if (tag === 'image') return RASTER.test(value);
      return ['use', 'lineargradient', 'radialgradient', 'pattern'].includes(tag)
        && value.startsWith('#') && ID.test(value.slice(1));
    case 'fill': case 'stroke': return COLOR.test(value) || LOCAL_PAINT.test(value);
    case 'color': case 'stop-color': return COLOR.test(value);
    case 'clip-path': case 'mask': return value === 'none' || LOCAL_PAINT.test(value);
    case 'transform': case 'gradienttransform': case 'patterntransform':
      return /^(?:(?:matrix|rotate|scale|skewX|skewY|translate)\([\d\s.,eE+\-]+\)[,\s]*)+$/.test(value);
    case 'd': return /^[MmZzLlHhVvCcSsQqTtAa\deE.,+\s-]*$/.test(value);
    default: return /^[a-z\d.,%+\s-]+$/i.test(value);
  }
}

// 重新构造白名单树；未知元素连同子树整体移除，不复制原始属性字符串。
function cleanTree(markup, overrideStroke = false) {
  const warnings = [];
  const nodes = readNodes(markup, warnings);
  let removedCount = warnings.length && typeof markup === 'string' && markup.trim() ? 1 : 0;
  function visit(children, parent) {
    const result = [];
    for (const node of children) {
      if (typeof node === 'string') {
        if (['title', 'desc', 'text', 'tspan'].includes(parent)) result.push(node);
        else if (node.trim()) removedCount++;
        continue;
      }
      if (!ELEMENTS.has(node.name)) {
        removedCount++;
        continue;
      }
      const attrs = [];
      const seen = new Set();
      for (let [key, value] of node.attrs) {
        if (key === 'xmlns:xlink' && value === 'http://www.w3.org/1999/xlink') continue;
        if (key === 'xlink:href') key = 'href';
        value = value.trim();
        if (seen.has(key) || !validAttribute(node.name, key, value)) {
          removedCount++;
          continue;
        }
        if (overrideStroke && (key === 'stroke' || key === 'stroke-width')) continue;
        seen.add(key);
        attrs.push([key, value]);
      }
      result.push({ name: node.name, attrs, children: visit(node.children, node.name) });
    }
    return result;
  }
  const clean = visit(nodes);
  if (removedCount) warnings.push(`已剔除 ${removedCount} 项不安全或不支持的内容。`);
  return { nodes: clean, removedCount, warnings };
}

function serialize(node) {
  if (typeof node === 'string') return escapeXml(node);
  const name = ELEMENTS.get(node.name);
  const attrs = node.attrs.map(([key, value]) => ` ${ATTRS.get(key)}="${escapeXml(value)}"`).join('');
  return node.children.length ? `<${name}${attrs}>${node.children.map(serialize).join('')}</${name}>` : `<${name}${attrs}/>`;
}

export function sanitizeSvgMarkup(markup) {
  const { nodes, removedCount, warnings } = cleanTree(markup);
  return { clean: nodes.map(serialize).join(''), removedCount, warnings };
}

/** 先清洗整个文档，再拆分图标，外层 svg / symbol 上的事件同样计入统计。 */
export function importSvgIcons(markup) {
  const { nodes, removedCount, warnings } = cleanTree(markup);
  const sources = symbolNodes(nodes);
  if (!sources.length && nodes.length === 1 && nodes[0].name === 'svg') sources.push(nodes[0]);
  const icons = [];
  for (const node of sources) {
    if (!node.children.length) continue;
    const attrs = node.attrs.filter(([key]) => !['xmlns', 'viewbox', 'width', 'height', 'id', 'preserveaspectratio'].includes(key));
    const body = attrs.length ? serialize({ name: 'g', attrs, children: node.children }) : node.children.map(serialize).join('');
    const icon = describe(node, warnings, body);
    if (icon) icons.push(icon);
  }
  if (!icons.length) warnings.push('未发现可用图标，请粘贴包含图形的 SVG 或 symbol。');
  return { icons, removedCount, warnings };
}

function dimension(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 24;
}

function paintAttributes(options) {
  const color = (v, fallback) => typeof v === 'string' && COLOR.test(v) ? v : fallback;
  const stroke = color(options.strokeColor, 'currentColor');
  const fill = color(options.fillColor, 'none');
  const width = Number(options.strokeWidth ?? 2);
  return `fill="${fill}" stroke="${stroke}" stroke-width="${Number.isFinite(width) && width >= 0 ? width : 2}" stroke-linecap="round" stroke-linejoin="round"`;
}

export function buildStandaloneSvg(symbol, options = {}) {
  const size = dimension(options.size);
  const { nodes } = cleanTree(symbol?.innerMarkup, options.overrideStroke);
  return `<svg xmlns="${XMLNS}" viewBox="${viewBox(symbol?.viewBox) || DEFAULT_BOX}" width="${size}" height="${size}" ${paintAttributes(options)}>${nodes.map(serialize).join('')}</svg>`;
}

function* attributes(nodes) {
  for (const node of nodes) {
    if (typeof node === 'string') continue;
    yield* node.attrs;
    yield* attributes(node.children);
  }
}

// 渐变、裁剪路径和 use 的片段引用共享整个 SVG 的 ID 空间，先分配再改写前向引用。
function scopeDefinitions(nodes, prefix, reserve) {
  const local = new Map();
  for (const attr of attributes(nodes)) {
    if (attr[0] !== 'id') continue;
    const old = attr[1];
    attr[1] = reserve(`${prefix}__${old}`);
    if (!local.has(old)) local.set(old, attr[1]);
  }
  if (!local.size) return;
  for (const attr of attributes(nodes)) {
    const [key, value] = attr;
    if (key === 'href' && value.startsWith('#')) {
      const target = local.get(value.slice(1));
      if (target) attr[1] = `#${target}`;
    } else if (LOCAL_PAINT.test(value)) {
      const target = local.get(value.slice(5, -1));
      if (target) attr[1] = `url(#${target})`;
    }
  }
}

export function buildSvgSprite(symbols, options) {
  const warnings = [];
  const entries = [];
  const ids = new Set();
  const next = new Map();
  function reserve(base) {
    let id = base;
    let suffix = next.get(base) || 2;
    while (ids.has(id)) id = `${base}-${suffix++}`;
    next.set(base, suffix);
    ids.add(id);
    return id;
  }

  for (const [index, symbol] of (Array.isArray(symbols) ? symbols : []).entries()) {
    const result = cleanTree(symbol?.innerMarkup, options?.overrideStroke);
    const label = `第 ${index + 1} 个图标`;
    for (const message of result.warnings) warnings.push(`${label}：${message}`);
    if (!result.nodes.length) {
      warnings.push(`${label}没有可合并的内容，已跳过。`);
      continue;
    }
    const original = typeof symbol.id === 'string' ? symbol.id.trim() : '';
    const base = ID.test(original) ? original : `icon-${index + 1}`;
    const id = reserve(base);
    if (!ID.test(original)) warnings.push(`${label}缺少有效 ID，已命名为 ${id}。`);
    else if (id !== base) warnings.push(`ID ${base} 重复，已重命名为 ${id}。`);
    const box = viewBox(symbol.viewBox);
    if (!box) warnings.push(`${id} 缺少有效的 viewBox，已使用 ${DEFAULT_BOX}。`);
    scopeDefinitions(result.nodes, id, reserve);
    const paint = options ?? (BUILTIN_ICON_PRESETS.includes(symbol) ? {} : null);
    const attrs = paint ? ` ${paintAttributes(paint)}` : '';
    entries.push(`<symbol id="${id}" viewBox="${box || DEFAULT_BOX}"${attrs}>${result.nodes.map(serialize).join('')}</symbol>`);
  }
  if (!entries.length) warnings.push('没有可合并的图标。');
  const sprite = `<svg xmlns="${XMLNS}" style="display:none">${entries.join('')}</svg>`;
  return { sprite, count: entries.length, warnings };
}

export function toSvgDataUri(svgText, mode = 'utf8') {
  const text = String(svgText);
  if (mode === 'base64') {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return `data:image/svg+xml;base64,${btoa(binary)}`;
  }
  if (mode !== 'utf8') throw new RangeError('编码模式必须为 utf8 或 base64。');
  const encoded = encodeURIComponent(text.toWellFormed ? text.toWellFormed() : text)
    .replace(/[!'()*]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
  return `data:image/svg+xml;charset=utf-8,${encoded}`;
}

export function formatCssBackgroundSnippet(dataUri, size = 24) {
  const px = `${dimension(size)}px`;
  const uri = String(dataUri).replaceAll('\\', '\\\\').replaceAll('"', '\\"').replace(/[\r\n\f]/g, '');
  return `width: ${px};\nheight: ${px};\nbackground-image: url("${uri}");\nbackground-size: ${px} ${px};\nbackground-position: center;\nbackground-repeat: no-repeat;`;
}

const shapes = {
  sparkles: '<path d="M10 3.5 12.3 10 19 12.5 12.3 15 10 21.5 7.7 15 1 12.5 7.7 10Z"/><path d="M19 2v5m-2.5-2.5h5M20 17v4m-2-2h4"/>',
  bolt: '<path d="M13.5 2 4 14h7l-.5 8L20 10h-7Z"/>',
  compass: '<circle cx="12" cy="12" r="9.5"/><path d="m16.5 7.5-2.8 6.2-6.2 2.8 2.8-6.2Z"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7Z"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/>',
  shield: '<path d="M12 2c3 2 6 3 8 3v6c0 5-3.8 9-8 11-4.2-2-8-6-8-11V5c2 0 5-1 8-3Z"/><polyline points="8.5 11.5 11 14 15.5 9.5"/>',
  clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 6v6l4 2.5"/>',
  bookmark: '<path d="M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-4-7 4Z"/>',
  terminal: '<rect x="2" y="4" width="20" height="16" rx="3"/><polyline points="6 9 9 12 6 15"/><path d="M12 15h5"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.9-6.2-3.3-6.2 3.3L7 14.2 2 9.3l6.9-1Z"/>',
  heart: '<path d="M12 21C9 18 2 13.5 2 8.5A5.5 5.5 0 0 1 12 5.3a5.5 5.5 0 0 1 10 3.2C22 13.5 15 18 12 21Z"/>',
  link: '<path d="m9 15 6-6m-5.5-.5 3.6-3.6a4.25 4.25 0 1 1 6 6l-3.6 3.6m-1 1-3.6 3.6a4.25 4.25 0 1 1-6-6l3.6-3.6"/>',
  flame: '<path d="M13 2c.5 6-5 6.5-4 11-2-1-2.8-2.8-3-4-4.5 7 0 13 6 13s9-5 7.5-10C18.5 8.5 16 5 13 2Z"/><path d="M12 22c-1.8 0-3-1.3-3-3 0-2 2-3 3-5 1 2 3 3 3 5 0 1.7-1.2 3-3 3Z"/>',
};

export const BUILTIN_ICON_PRESETS = Object.freeze(Object.entries(shapes).map(([id, innerMarkup]) =>
  Object.freeze({ id, viewBox: DEFAULT_BOX, innerMarkup, warnings: Object.freeze([]) })
));
