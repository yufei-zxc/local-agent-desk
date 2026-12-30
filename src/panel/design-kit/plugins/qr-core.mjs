// QR Model 2, versions 1–6. Columns in both block tables are L, M, Q, H.
const LEVELS = ['L', 'M', 'Q', 'H'];
const FORMAT_LEVEL = [1, 0, 3, 2];
const TOTAL_WORDS = [26, 44, 70, 100, 134, 172];
const BLOCKS = [
  [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 2, 2],
  [1, 2, 2, 4], [1, 2, 4, 4], [2, 4, 4, 4],
];
const PARITY_WORDS = [
  [7, 10, 13, 17], [10, 16, 22, 28], [15, 26, 18, 22],
  [20, 18, 26, 16], [26, 24, 18, 22], [18, 16, 24, 28],
];

const DEFAULTS = { ecLevel: 'M', quietZone: 4, fg: '#000000', bg: '#FFFFFF', rounded: false };

export function getQrCapacity(version, ecLevel = DEFAULTS.ecLevel) {
  const v = version - 1;
  const level = LEVELS.indexOf(ecLevel);
  if (!Number.isInteger(version) || v < 0 || v >= TOTAL_WORDS.length) {
    throw new RangeError('二维码版本须为 1–6');
  }
  if (level < 0) throw new RangeError('纠错等级须为 L、M、Q 或 H');
  // 4 mode bits + 8 length bits + 4 terminator bits, including at capacity.
  return TOTAL_WORDS[v] - BLOCKS[v][level] * PARITY_WORDS[v][level] - 2;
}

function dataWords(bytes, count) {
  const words = new Uint8Array(count);
  words[0] = 0x40 | (bytes.length >>> 4);
  words[1] = bytes.length << 4;
  for (let i = 0; i < bytes.length; i++) {
    words[i + 1] |= bytes[i] >>> 4;
    words[i + 2] = bytes[i] << 4;
  }
  // The low nibble is already the terminator. Fill the remaining whole bytes.
  for (let i = bytes.length + 2; i < count; i++) {
    words[i] = (i - bytes.length) % 2 === 0 ? 0xec : 0x11;
  }
  return words;
}

function gfMultiply(a, b) {
  let product = 0;
  while (b) {
    if (b & 1) product ^= a;
    b >>>= 1;
    a <<= 1;
    if (a & 0x100) a ^= 0x11d;
  }
  return product;
}

// Highest coefficient first: g(x) = ∏ (x + α^i), α = 2.
function rsGenerator(degree) {
  const g = new Uint8Array(degree + 1);
  g[0] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = i + 1; j > 0; j--) g[j] ^= gfMultiply(g[j - 1], root);
    root = gfMultiply(root, 2);
  }
  return g;
}

function rsParity(data, generator) {
  const dividend = new Uint8Array(data.length + generator.length - 1);
  dividend.set(data);
  for (let i = 0; i < data.length; i++) {
    const factor = dividend[i];
    for (let j = 0; j < generator.length; j++) {
      dividend[i + j] ^= gfMultiply(factor, generator[j]);
    }
  }
  return dividend.subarray(data.length);
}

function interleave(words, blockCount, degree) {
  const generator = rsGenerator(degree);
  const shortSize = Math.floor(words.length / blockCount);
  const shortCount = blockCount - words.length % blockCount;
  const blocks = [];
  const parity = [];
  let offset = 0;
  for (let i = 0; i < blockCount; i++) {
    const length = shortSize + Number(i >= shortCount);
    const block = words.subarray(offset, offset + length);
    blocks.push(block);
    parity.push(rsParity(block, generator));
    offset += length;
  }
  // V5-Q/H have two different data block sizes; parity starts after all data.
  const result = [];
  for (let i = 0; i <= shortSize; i++) {
    for (const block of blocks) if (i < block.length) result.push(block[i]);
  }
  for (let i = 0; i < degree; i++) {
    for (const block of parity) result.push(block[i]);
  }
  return result;
}

function writeFormat(grid, level, mask) {
  const size = grid.length;
  const payload = (FORMAT_LEVEL[level] << 3) | mask;
  let remainder = payload << 10;
  for (let bit = 14; bit >= 10; bit--) {
    if (remainder & (1 << bit)) remainder ^= 0x537 << (bit - 10);
  }
  const bits = ((payload << 10) | remainder) ^ 0x5412;
  const at = i => (bits >>> i) & 1;
  for (let i = 0; i < 6; i++) grid[i][8] = at(i);
  grid[7][8] = at(6);
  grid[8][8] = at(7);
  grid[8][7] = at(8);
  for (let i = 9; i < 15; i++) grid[8][14 - i] = at(i);
  for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = at(i);
  for (let i = 8; i < 15; i++) grid[size - 15 + i][8] = at(i);
  grid[size - 8][8] = 1;
}

// Only data/remainder cells are left at -1. This also identifies the modules
// that may be styled as dots without changing the functional patterns.
function functionGrid(size) {
  const grid = Array.from({ length: size }, () => Array(size).fill(-1));
  for (let i = 8; i < size - 8; i++) grid[i][6] = grid[6][i] = 1 - i % 2;
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let y = Math.max(0, cy - 4); y <= Math.min(size - 1, cy + 4); y++) {
      for (let x = Math.max(0, cx - 4); x <= Math.min(size - 1, cx + 4); x++) {
        const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
        grid[y][x] = Number(d !== 2 && d !== 4);
      }
    }
  }
  if (size > 21) {
    // For versions 2–6 the other three alignment centers overlap finders.
    const c = size - 7;
    for (let y = -2; y <= 2; y++) {
      for (let x = -2; x <= 2; x++) grid[c + y][c + x] = Number(Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }
  }
  writeFormat(grid, 0, 0);
  return grid;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
];

function maskedGrid(base, codewords, level, mask) {
  const grid = base.map(row => row.slice());
  const size = grid.length;
  writeFormat(grid, level, mask);
  let index = 0;
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--; // Skip the vertical timing column.
    for (let i = 0; i < size; i++) {
      const y = upward ? size - 1 - i : i;
      for (let x = right; x >= right - 1; x--) {
        if (grid[y][x] !== -1) continue;
        const word = codewords[index >>> 3] ?? 0; // Zero remainder bits, also masked.
        const bit = (word >>> (7 - index % 8)) & 1;
        grid[y][x] = bit ^ Number(MASKS[mask](x, y));
        index++;
      }
    }
    upward = !upward;
  }
  return grid;
}

function linePenalty(line) {
  let score = 0;
  const runs = [0]; // Alternating light and dark runs, starting on light.
  for (const bit of line) {
    if (bit !== (runs.length - 1) % 2) runs.push(0);
    const length = ++runs[runs.length - 1];
    if (length >= 5) score += length === 5 ? 3 : 1; // N1
  }
  // N3: 1:1:3:1:1 finder-like runs. The light margin counts at either end.
  if (runs.length % 2 === 0) runs.push(0);
  runs[0] += line.length;
  runs[runs.length - 1] += line.length;
  for (let i = 1; i + 5 < runs.length; i += 2) {
    const unit = runs[i];
    if (runs[i + 1] !== unit || runs[i + 2] !== 3 * unit ||
        runs[i + 3] !== unit || runs[i + 4] !== unit) continue;
    const before = runs[i - 1];
    const after = runs[i + 5];
    if (before >= 4 * unit && after >= unit) score += 40;
    if (after >= 4 * unit && before >= unit) score += 40;
  }
  return score;
}

function penalty(grid) {
  const size = grid.length;
  let score = 0;
  let dark = 0;
  for (let y = 0; y < size; y++) {
    score += linePenalty(grid[y]) + linePenalty(grid.map(row => row[y]));
    for (let x = 0; x < size; x++) {
      const bit = grid[y][x];
      dark += bit;
      if (x && y && grid[y - 1][x] === bit && grid[y][x - 1] === bit &&
          grid[y - 1][x - 1] === bit) score += 3; // N2
    }
  }
  const total = size * size;
  return score + 10 * Math.floor(Math.abs(20 * dark - 10 * total) / total); // N4
}

export function formatWifiPayload({ ssid = '', pass = '', security = 'WPA', hidden = false } = {}) {
  if (!['WPA', 'WEP', 'nopass'].includes(security)) {
    throw new RangeError('Wi-Fi 安全类型须为 WPA、WEP 或 nopass');
  }
  if (!ssid) return '';
  // One pass: never re-escape an inserted backslash or trim meaningful spaces.
  const escape = value => value.replace(/[\\;,:]/g, '\\$&');
  const password = security === 'nopass' ? '' : escape(pass);
  return `WIFI:T:${security};S:${escape(ssid)};P:${password};H:${hidden === true};;`;
}

export function formatCardPayload({ name = '', org = '', url = '', note = '' } = {}) {
  // Only the formatter may introduce a physical property boundary.
  const clean = value => value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '').trim();
  const text = value => clean(value).replace(/[\\;,]/g, '\\$&');
  const organization = text(org);
  const display = text(name) || organization;
  if (!display) return '';
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${display}`, `FN:${display}`];
  if (organization) lines.push(`ORG:${organization}`);
  const address = clean(url); // URL is a URI value, not a vCard TEXT value.
  if (address) lines.push(`URL:${address}`);
  const description = text(note);
  if (description) lines.push(`NOTE:${description}`);
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

export function encodeQrMatrix(text, { ecLevel = DEFAULTS.ecLevel, mask: forcedMask } = {}) {
  if (typeof text !== 'string') throw new TypeError('二维码内容须为字符串');
  if (forcedMask !== undefined && (!Number.isInteger(forcedMask) || forcedMask < 0 || forcedMask > 7)) {
    throw new RangeError('掩码编号须为 0–7');
  }
  const limit = getQrCapacity(6, ecLevel);
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > limit) {
    throw new RangeError(`内容过长：当前 ${bytes.length} 字节，V6-${ecLevel} 最多支持 ${limit} 字节。请缩短内容或降低纠错等级。`);
  }
  let version = 1;
  while (getQrCapacity(version, ecLevel) < bytes.length) version++;
  const maxBytes = getQrCapacity(version, ecLevel);
  const size = 17 + version * 4;
  const level = LEVELS.indexOf(ecLevel);
  const words = dataWords(bytes, maxBytes + 2);
  const stream = interleave(words, BLOCKS[version - 1][level], PARITY_WORDS[version - 1][level]);
  const base = functionGrid(size);
  let bestScore = Infinity;
  let mask, modules;
  for (const id of forcedMask === undefined ? MASKS.keys() : [forcedMask]) {
    const candidate = maskedGrid(base, stream, level, id);
    const score = penalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      mask = id;
      modules = candidate;
    }
  }
  return { version, size, ecLevel, mask, byteLength: bytes.length, maxBytes, modules };
}

function color(value, fallback) {
  if (typeof value !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) return fallback;
  return value.length === 4 ? '#' + [...value.slice(1)].map(c => c + c).join('') : value;
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function checkQrContrast(fgHex, bgHex) {
  const fg = luminance(color(fgHex, DEFAULTS.fg));
  const bg = luminance(color(bgHex, DEFAULTS.bg));
  const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  const reasons = [];
  if (ratio < 3) reasons.push('对比度低于 3:1');
  if (fg > bg) reasons.push('前景比背景亮');
  const warning = reasons.length ? `${reasons.join('、')}，可能影响扫码。建议使用深色码点和浅色背景。` : '';
  return { ratio, ok: !warning, warning };
}

function preferences(input) {
  // Read only own data properties. Never copy arbitrary keys, accessors or toJSON.
  const read = key => input && typeof input === 'object'
    ? Object.getOwnPropertyDescriptor(input, key)?.value : undefined;
  const level = read('ecLevel');
  const zone = read('quietZone');
  return {
    ecLevel: LEVELS.includes(level) ? level : DEFAULTS.ecLevel,
    quietZone: Number.isInteger(zone) && zone >= 2 && zone <= 6 ? zone : DEFAULTS.quietZone,
    fg: color(read('fg'), DEFAULTS.fg),
    bg: color(read('bg'), DEFAULTS.bg),
    rounded: read('rounded') === true,
  };
}

export function serializeQrPrefs(prefs) {
  return JSON.stringify(preferences(prefs));
}

export function deserializeQrPrefs(json) {
  try {
    return preferences(typeof json === 'string' ? JSON.parse(json) : null);
  } catch {
    return preferences(null);
  }
}

// SVG and Canvas consume the same horizontal runs in module coordinates.
export function getQrDrawing({ size, modules }, options = {}) {
  if (!Number.isInteger(size) || size < 1 || size > 41 || !Array.isArray(modules) ||
      modules.length !== size || modules.some(row => !Array.isArray(row) || row.length !== size)) {
    throw new TypeError('二维码矩阵尺寸无效');
  }
  const { quietZone, fg, bg, rounded } = preferences(options);
  const side = size + 2 * quietZone;
  const fixed = rounded && size >= 21 ? functionGrid(size) : null;
  const runs = [];
  const isDot = (x, y) => rounded && (!fixed || fixed[y][x] === -1);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size;) {
      if (modules[y][x] !== 1) { x++; continue; }
      const start = x;
      const dot = isDot(x, y);
      do { x++; } while (x < size && modules[y][x] === 1 && isDot(x, y) === dot);
      runs.push({ x: start + quietZone, y: y + quietZone, width: x - start, dot });
    }
  }
  return { side, fg, bg, rounded, runs };
}

// Attributes are shared with the namespace-aware DOM renderer, never parsed as markup.
export function getQrSvgParts(qr, options) {
  const { side, fg, bg, rounded, runs } = getQrDrawing(qr, options);
  const d = runs.map(({ x, y, width, dot }) => {
    if (!dot) return `M${x} ${y}h${width}v1h-${width}z`;
    const circle = 'a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0z';
    return `M${x} ${y}.5${circle}` + `m1 0${circle}`.repeat(width - 1);
  }).join('');
  return {
    svg: {
      xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${side} ${side}`,
      width: side * 16, height: side * 16, 'shape-rendering': rounded ? 'geometricPrecision' : 'crispEdges',
    },
    rect: { width: side, height: side, fill: bg },
    path: { fill: fg, d },
  };
}

function escapeXml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
  return String(value).replace(/[&<>"']/g, char => entities[char]);
}

export function exportQrSvg(qr, options) {
  const { svg, rect, path } = getQrSvgParts(qr, options);
  const attrs = obj => Object.entries(obj).map(([k, v]) => `${k}="${escapeXml(v)}"`).join(' ');
  return `<svg ${attrs(svg)}><rect ${attrs(rect)}/><path ${attrs(path)}/></svg>`;
}
