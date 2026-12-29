// Text operations return a string on success. Errors never include the input.
const failure = error => ({ ok: false, error });
const invalidText = () => failure('请输入有效的 Unicode 文本，不能包含孤立的代理码元。');
const isText = text => typeof text === 'string' && !/[\uD800-\uDFFF]/u.test(text);

function decodeUtf8(bytes, source) {
  try {
    // Preserve a leading U+FEFF and reject invalid UTF-8 rather than inserting U+FFFD.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return failure(`${source} 解码后的内容不是有效的 UTF-8 文本。`);
  }
}

export function encodeBase64Utf8(text, { urlSafe = false } = {}) {
  if (!isText(text)) return invalidText();
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  // Bound the argument count even for large pasted inputs.
  for (let i = 0; i < bytes.length; i += 0x4000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  }
  const encoded = btoa(binary);
  return urlSafe ? encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : encoded;
}

export function encodeUrlSafeBase64Utf8(text) {
  return encodeBase64Utf8(text, { urlSafe: true });
}

export function decodeBase64Utf8(raw) {
  const invalid = () => failure('Base64 格式无效，请检查字符、长度和末尾的填充符。');
  if (typeof raw !== 'string') return invalid();
  const compact = raw.replace(/[\t\n\f\r ]/g, '');
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(compact) || (/[+/]/.test(compact) && /[-_]/.test(compact))) {
    return invalid();
  }
  const body = compact.replace(/=/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const padding = (4 - body.length % 4) % 4;
  if (padding === 3 || compact.length - body.length > padding) return invalid();

  const padded = body + '='.repeat(padding);
  let binary;
  try {
    binary = atob(padded);
    // atob also accepts non-zero unused bits in the final group.
    if (padding && btoa(binary.slice(-3 + padding)) !== padded.slice(-4)) return invalid();
  } catch {
    return invalid();
  }
  return decodeUtf8(Uint8Array.from(binary, c => c.charCodeAt(0)), 'Base64');
}

export function encodeUrlComponentSafe(text) {
  if (!isText(text)) return invalidText();
  return encodeURIComponent(text);
}

export function decodeUrlComponentSafe(raw) {
  if (!isText(raw)) return invalidText();
  try {
    return decodeURIComponent(raw);
  } catch {
    return failure('URL 编码无效，请检查百分号转义和 UTF-8 字节。');
  }
}

export function parseQueryParams(rawUrl) {
  if (typeof rawUrl !== 'string') return [];
  let [query] = rawUrl.trim().split('#', 1);
  // A bare query can itself contain a URL with a question mark in a value.
  if (!/^[^?&=/]*[=&]/.test(query)) {
    const start = query.indexOf('?');
    if (start >= 0) query = query.slice(start + 1);
    else if (/^(?:[a-z][\w+.-]*:|[^&=]*\/)/i.test(query)) return [];
  }
  return Array.from(new URLSearchParams(query), ([key, value]) => ({ key, value }));
}

export function buildQueryString(entries) {
  if (!Array.isArray(entries)) return failure('请提供查询参数数组。');
  const params = new URLSearchParams();
  for (const entry of entries) {
    const value = entry?.value ?? '';
    if (!isText(entry?.key) || !isText(value)) return failure('查询参数的键和值必须是有效的 Unicode 文本。');
    params.append(entry.key, value);
  }
  return params.toString();
}

function bytesToHex(bytes, spaced = false) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(spaced ? ' ' : '');
}

export function textToHex(text, { spaced = false } = {}) {
  if (!isText(text)) return invalidText();
  return bytesToHex(new TextEncoder().encode(text), spaced);
}

export function hexToText(raw) {
  if (typeof raw !== 'string' || !/^(?:[\da-f]{2}\s*)*$/i.test(raw.trimStart())) {
    return failure('Hex 格式无效，每个字节需要两位十六进制数字，空白只能出现在字节之间。');
  }
  const hex = raw.replace(/\s/g, '');
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return decodeUtf8(bytes, 'Hex');
}

export function escapeUnicode(text) {
  if (!isText(text)) return invalidText();
  // Work in UTF-16 code units so astral characters produce paired \uXXXX escapes.
  return text.replace(/\\|[^\x20-\x7e]/g, c =>
    c === '\\' ? '\\\\' : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function isScalar(n) {
  return n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff);
}

export function unescapeUnicode(raw) {
  if (typeof raw !== 'string') return invalidText();
  let invalid = false;
  const text = raw.replace(/\\\\|\\u(?:\{([\da-fA-F]{1,6})\}|([\da-fA-F]{4}))|\\u/g, (match, point, unit) => {
    if (match === '\\\\') return '\\';
    if (unit) return String.fromCharCode(parseInt(unit, 16));
    const code = parseInt(point, 16);
    if (isScalar(code)) return String.fromCodePoint(code);
    invalid = true;
    return '';
  });
  if (invalid || !isText(text)) return failure('Unicode 转义无效，请检查码点范围和代理对。');
  return text;
}

const namedEntities = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' });
const htmlEscapes = Object.freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' });
const entityPattern = /&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#[xX][\da-fA-F]+);/g;

function decodeEntity(entity) {
  const name = entity.slice(1, -1);
  if (!name.startsWith('#')) return namedEntities[name];
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
  return code !== 0 && isScalar(code) ? String.fromCodePoint(code) : entity;
}

export function escapeHtmlEntities(text) {
  if (!isText(text)) return invalidText();
  // Match complete entities first, so already escaped text is not escaped twice.
  const tokens = new RegExp(`${entityPattern.source}|[&<>"']`, 'g');
  return text.replace(tokens, token => {
    if (token.length === 1) return htmlEscapes[token];
    return decodeEntity(token) === token ? '&amp;' + token.slice(1) : token;
  });
}

export function unescapeHtmlEntities(raw) {
  if (!isText(raw)) return invalidText();
  return raw.replace(entityPattern, decodeEntity);
}

async function digestHex(algorithm, text) {
  if (!isText(text)) return invalidText();
  try {
    const subtle = globalThis.crypto?.subtle;
    if (typeof subtle?.digest !== 'function') {
      return failure(`当前环境不支持 ${algorithm}，请在支持 Web Crypto 的 HTTPS 或 localhost 页面中使用。`);
    }
    const bytes = new TextEncoder().encode(text);
    const digest = await subtle.digest(algorithm, bytes);
    return bytesToHex(new Uint8Array(digest));
  } catch {
    return failure(`当前环境无法计算 ${algorithm} 摘要，请检查 Web Crypto 是否可用。`);
  }
}

export function sha256Hex(text) {
  return digestHex('SHA-256', text);
}

export function sha512Hex(text) {
  return digestHex('SHA-512', text);
}

export function formatHashComparison(a, b) {
  if (!isText(a) || !isText(b) || !a.trim() || !b.trim()) return '待比对';
  return a.trim().toLowerCase() === b.trim().toLowerCase() ? '一致' : '不一致';
}

export const HISTORY_LIMIT = 10;
export const HISTORY_LABELS = Object.freeze({
  'base64-encode': 'Base64 编码',
  'base64-urlsafe': 'URL-safe 编码',
  'base64-decode': 'Base64 解码',
  'url-encode': 'URL 编码',
  'url-decode': 'URL 解码',
  'url-parse': '解析查询参数',
  'unicode-encode': 'Unicode 转义',
  'unicode-decode': 'Unicode 还原',
  'html-encode': 'HTML 实体转义',
  'html-decode': 'HTML 实体还原',
  'hex-encode': 'UTF-8 转 Hex',
  'hex-decode': 'Hex 转文本',
  sha256: 'SHA-256 摘要',
  sha512: 'SHA-512 摘要',
});

function cleanHistory(items) {
  const clean = [];
  if (!Array.isArray(items)) return clean;
  for (const item of items) {
    if (typeof item?.type !== 'string' || !Object.hasOwn(HISTORY_LABELS, item.type)) continue;
    // Only lengths/counts may cross the storage boundary, never a text preview.
    if (typeof item.summary !== 'string' || !/^\d{1,10} → \d{1,10} (字符|项)$/.test(item.summary)) continue;
    clean.push({ type: item.type, summary: item.summary });
    if (clean.length === HISTORY_LIMIT) break;
  }
  return clean;
}

export function serializeHistory(items) {
  return JSON.stringify(cleanHistory(items));
}

export function deserializeHistory(raw) {
  if (typeof raw !== 'string' || raw.length > 16_384) return [];
  try {
    return cleanHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}
