const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MAX_TIME = 2 ** 48 - 1;
const rangeChars = (start, count) => Array.from({ length: count }, (_, i) => String.fromCharCode(start + i)).join('');
export const DEFAULT_ALPHABET = rangeChars(65, 26) + rangeChars(97, 26) + rangeChars(48, 10);
export const ID_KINDS = Object.freeze(['uuid-v4', 'uuid-v7', 'ulid', 'short', 'snowflake']);
export const BATCH_FORMATS = Object.freeze(['lines', 'json', 'sql']);
export const DEFAULT_SNOWFLAKE_EPOCH = 1704067200000;
const MAX_DATE_MS = 8640000000000000;
const WORDS = `acorn apple apron arrow atlas autumn bamboo basket
beach bean bell berry bird blanket boat book
bowl bread breeze bridge brush bubble butter cabin
candle carrot castle cat cedar chair cherry cloud
clover coast coffee coral cotton creek cup daisy
deer dew dolphin dove drum duck dune earth
fern field finch flower forest fox frog garden
glass grape grass green grove guitar harbor hill
honey horse island jacket kite lake leaf lemon
light lily maple meadow milk moon moss mountain
nest ocean olive orange owl paper peach pear
pebble pencil piano pine plum pond rabbit rain
rainbow reed river rock rose sail sand shell
sky snow song spoon spring star stone summer
sun table tea tiger tree tulip turtle valley
water wave whale wheat willow wind window winter`.split(/\s+/);

function secureBytes(size) {
  const crypto = globalThis.crypto;
  if (typeof crypto?.getRandomValues !== 'function') {
    throw new Error('当前环境缺少安全随机源，请使用支持 Web Crypto 的环境。');
  }
  return crypto.getRandomValues(new Uint8Array(size));
}

// An injected byte array is a finite stream, including across retries and batch rows.
function byteReader(source = secureBytes) {
  let offset = 0;
  return size => {
    let bytes;
    if (source instanceof Uint8Array) {
      bytes = source.subarray(offset, offset + size);
      offset += size;
    } else if (typeof source === 'function') {
      bytes = source(size);
    }
    if (!(bytes instanceof Uint8Array) || bytes.length < size) {
      throw new TypeError(`随机源必须提供至少 ${size} 个字节的 Uint8Array。`);
    }
    return bytes.subarray(0, size);
  };
}

function checkTime(nowMs) {
  if (!Number.isInteger(nowMs) || nowMs < 0 || nowMs > MAX_TIME) {
    throw new RangeError(`时间戳必须是 0–${MAX_TIME} 范围内的整数毫秒值。`);
  }
}

function uuid(bytes, version) {
  bytes[6] = (bytes[6] & 0x0f) | (version << 4);
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function generateUuidV4(rngBytes) {
  return uuid(new Uint8Array(byteReader(rngBytes)(16)), 4);
}

export function generateUuidV7(nowMs = Date.now(), rngBytes) {
  checkTime(nowMs);
  const bytes = new Uint8Array(16);
  // Division keeps all 48 bits; JS bitwise operations truncate numbers to 32 bits.
  for (let i = 5; i >= 0; i--) {
    bytes[i] = nowMs % 256;
    nowMs = Math.floor(nowMs / 256);
  }
  bytes.set(byteReader(rngBytes)(10), 6);
  return uuid(bytes, 7);
}

export function generateUlid(nowMs = Date.now(), rngBytes) {
  checkTime(nowMs);
  let value = BigInt(nowMs);
  for (const byte of byteReader(rngBytes)(10)) value = (value << 8n) | BigInt(byte);
  let result = '';
  for (let i = 0; i < 26; i++) {
    result = CROCKFORD[Number(value & 31n)] + result;
    value >>= 5n;
  }
  return result;
}

function validMillis(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATE_MS;
}

// The high bit stays zero. Only individual fields, never the packed ID, use Number.
function snowflakeValue(nowMs, options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('雪花 ID 选项必须是对象。');
  }
  const { epochMs = DEFAULT_SNOWFLAKE_EPOCH, nodeId = 0, sequence = 0 } = options;
  if (!validMillis(epochMs)) throw new RangeError('纪元时间戳必须是有效的非负整数毫秒值。');
  if (!validMillis(nowMs) || nowMs < epochMs || nowMs - epochMs >= 2 ** 41) {
    throw new RangeError('时间戳必须为整数毫秒，不得早于纪元或超出 41 位相对时间范围。');
  }
  if (!Number.isInteger(nodeId) || nodeId < 0 || nodeId > 1023) {
    throw new RangeError('节点 ID（nodeId）必须是 0–1023 之间的整数。');
  }
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 4095) {
    throw new RangeError('序列号（sequence）必须是 0–4095 之间的整数。');
  }
  return (BigInt(nowMs - epochMs) << 22n) | (BigInt(nodeId) << 12n) | BigInt(sequence);
}

export function generateSnowflakeId(nowMs = Date.now(), options = {}) {
  return snowflakeValue(nowMs, options).toString();
}

export function inspectSnowflakeId(input, epochMs = DEFAULT_SNOWFLAKE_EPOCH) {
  if (!validMillis(epochMs)) return { valid: false, reason: '纪元时间戳无效。' };
  if (typeof input !== 'string' || !/^\d+$/.test(input)) {
    return { valid: false, reason: '雪花 ID 必须是纯十进制数字字符串。' };
  }
  const digits = input.replace(/^0+(?=\d)/, '');
  const id = digits.length <= 19 ? BigInt(digits) : null;
  if (id === null || id >= (1n << 63n)) {
    return { valid: false, reason: '雪花 ID 超出 64 位有符号整数的非负范围。' };
  }
  const ms = epochMs + Number(id >> 22n);
  if (!validMillis(ms)) return { valid: false, reason: '解码时间戳超出有效日期范围。' };
  return {
    valid: true, ...timeFields(ms),
    nodeId: Number((id >> 12n) & 1023n), sequence: Number(id & 4095n),
  };
}

export function generateShortId(length = 12, alphabet = DEFAULT_ALPHABET, rngBytes) {
  if (!Number.isInteger(length) || length < 6 || length > 64) {
    throw new RangeError('短 ID 长度必须是 6–64 之间的整数。');
  }
  const chars = typeof alphabet === 'string' ? Array.from(alphabet) : [];
  if (chars.length < 2 || chars.length > 256 || /[\s\p{Cc}\p{Cs}]/u.test(alphabet)) {
    throw new RangeError('字符集需包含 2–256 个字符，不能包含空白或控制字符。');
  }
  if (new Set(chars).size !== chars.length) throw new Error('字符集不能包含重复字符。');
  return sample(chars, length, rngBytes).join('');
}

export function generatePassphrase(wordCount = 4, separator = '-', rngBytes) {
  if (!Number.isInteger(wordCount) || wordCount < 3 || wordCount > 16) {
    throw new RangeError('口令词数必须是 3–16 之间的整数。');
  }
  if (typeof separator !== 'string' || [...separator].length > 8 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(separator)) {
    throw new TypeError('分隔符必须是不超过 8 个字符的单行字符串，不能包含控制字符。');
  }
  return sample(WORDS, wordCount, rngBytes).join(separator);
}

function sample(items, length, rngBytes) {
  const read = byteReader(rngBytes);
  // Each residue must occur equally often in the accepted part of the byte range.
  const limit = 256 - (256 % items.length);
  const result = [];
  for (let round = 0; result.length < length; round++) {
    if (round >= 128) throw new Error('随机源持续提供不可用的字节，请检查随机源。');
    for (const byte of read(length - result.length)) {
      if (byte < limit) result.push(items[byte % items.length]);
    }
  }
  return result;
}

function timeFields(timestampMs) {
  return { timestampMs, isoTime: new Date(timestampMs).toISOString() };
}

function invalid(reason, kind = 'unknown') {
  return { kind, valid: false, reason };
}

export function inspectIdentifier(input) {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text) return invalid('请输入要识别的标识符。');
  if (/^\d{1,20}$/.test(text)) return { kind: 'snowflake', ...inspectSnowflakeId(text) };

  // Check the UUID prefix before the more permissive URL-safe short ID rule.
  if (/^.{8}-.{4}-.{4}-/.test(text)) {
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(text)) {
      return invalid('UUID 应由 8-4-4-4-12 位十六进制字符分段组成。', 'uuid');
    }
    const version = parseInt(text[14], 16);
    const versionValid = version === 4 || version === 7;
    const variantValid = (parseInt(text[19], 16) & 0xc) === 0x8;
    const result = {
      kind: versionValid ? `uuid-v${version}` : 'uuid',
      valid: versionValid && variantValid, version, versionValid, variantValid,
    };
    if (!versionValid) return { ...result, reason: '仅支持版本为 4 或 7 的 UUID。' };
    if (!variantValid) return { ...result, reason: 'UUID 变体无效，最高两位应为 10。' };
    if (version === 4) return result;
    const ms = parseInt(text.slice(0, 8) + text.slice(9, 13), 16);
    return { ...result, ...timeFields(ms) };
  }

  if (/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(text)) {
    const prefix = text.slice(0, 10).toUpperCase();
    let ms = 0;
    for (const char of prefix) ms = ms * 32 + CROCKFORD.indexOf(char);
    if (ms > MAX_TIME) return invalid('ULID 时间戳超出 48 位范围，首字符应为 0–7。', 'ulid');
    return { kind: 'ulid', valid: true, ...timeFields(ms) };
  }
  if (/^\d[a-z\d]{25}$/i.test(text)) {
    return invalid('ULID 含有非法字符，不能使用 I、L、O、U。', 'ulid');
  }
  if (/^(?:[\da-f]{2}){8,64}$/i.test(text)) {
    return { kind: 'hex', valid: true, bits: text.length * 4 };
  }
  if (/^[a-z\d_-]{6,64}$/i.test(text)) {
    return { kind: 'short', valid: true, length: text.length };
  }
  return invalid('无法识别，请检查标识符的长度、字符与分隔符。');
}

function hasSequence(text) {
  const lower = text.toLowerCase();
  for (const row of ['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']) {
    for (let i = 0; i <= row.length - 3; i++) {
      const part = row.slice(i, i + 3);
      if (lower.includes(part) || lower.includes([...part].reverse().join(''))) return true;
    }
  }
  return false;
}

export function estimatePasswordEntropy(input) {
  if (typeof input !== 'string') throw new TypeError('口令必须是字符串。');
  const chars = Array.from(input);
  const length = chars.length;
  // Fixed separators carry no randomness. Count independent word choices rather
  // than treating each letter of a known dictionary phrase as a random draw.
  const words = input.split('-');
  if (words.length >= 3 && words.length <= 16 && words.every(word => WORDS.includes(word))) {
    const bits = words.length * Math.log2(WORDS.length);
    const warnings = [];
    const repeated = repeatsBlock(input + '-');
    if (repeated) warnings.push('存在重复词组，建议重新独立抽取每个词。');
    if (bits < 96) warnings.push('建议增加到 14 个独立随机词，可达到 98 bit。');
    const strength = repeated ? '偏弱' : strengthFor(bits);
    return { length, wordCount: words.length, poolSize: WORDS.length, bits, strength, warnings };
  }
  let poolSize = 0;
  if (/[a-z]/.test(input)) poolSize += 26;
  if (/[A-Z]/.test(input)) poolSize += 26;
  if (/[0-9]/.test(input)) poolSize += 10;
  if (/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(input)) poolSize += 32;
  if (input.includes(' ')) poolSize++;
  poolSize += new Set(chars.filter(char => !/[ -~]/.test(char))).size;
  const bits = length ? Math.round(length * Math.log2(poolSize) * 10) / 10 : 0;
  const warnings = [];
  const repeated = /(.)\1{2}/su.test(input) || (length >= 4 && repeatsBlock(input));
  const digits = /^\d+$/.test(input);
  const sequence = hasSequence(input);
  const common = /password|passw0rd|qwerty|letmein|admin|iloveyou/i.test(input);
  if (repeated) warnings.push('存在重复字符或片段，建议改用独立随机字符。');
  if (digits) warnings.push('纯数字的字符池较小，建议加入字母和符号。');
  if (sequence) warnings.push('包含连续顺子或键盘序列，建议打乱顺序。');
  if (common) warnings.push('包含常见口令片段，建议避开常见单词。');
  if (length > 0 && length < 12) warnings.push('建议将随机口令延长至至少 12 位。');

  let strength = strengthFor(bits);
  if (bits >= 64 && (digits || sequence || repeated || common)) strength = '一般';
  if (common || (digits && sequence) || (repeated && new Set(chars).size < 4)) strength = '偏弱';
  return { length, poolSize, bits, strength, warnings };
}

function repeatsBlock(text) {
  return (text + text).indexOf(text, 1) < text.length;
}

function strengthFor(bits) {
  return bits < 40 ? '偏弱' : bits < 64 ? '一般' : bits < 96 ? '较强' : '很强';
}

export function generateBatch(kind, count, options = {}) {
  if (!ID_KINDS.includes(kind)) throw new RangeError('不支持的标识符类型。');
  if (!Number.isInteger(count) || count < 1 || count > 50) {
    throw new RangeError('生成数量必须是 1–50 之间的整数。');
  }
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('批量生成选项必须是对象。');
  }
  if (kind === 'snowflake') {
    const { nowMs = Date.now() } = options;
    const first = snowflakeValue(nowMs, options);
    if ((first & 4095n) + BigInt(count) > 4096n) {
      throw new RangeError('本批雪花 ID 的序列号将超过 4095，请减小起始序列号或数量。');
    }
    return Array.from({ length: count }, (_, i) => (first + BigInt(i)).toString());
  }
  const { nowMs, length, alphabet, rngBytes } = options;
  const read = byteReader(rngBytes);
  return Array.from({ length: count }, () => {
    switch (kind) {
      case 'uuid-v4': return generateUuidV4(read);
      case 'uuid-v7': return generateUuidV7(nowMs, read);
      case 'ulid': return generateUlid(nowMs, read);
      case 'short': return generateShortId(length, alphabet, read);
    }
  });
}

export function formatBatch(ids, format = 'lines') {
  if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) {
    throw new TypeError('待导出的标识符必须是字符串数组。');
  }
  switch (format) {
    case 'lines': return ids.join('\n');
    case 'json': return JSON.stringify(ids, null, 2);
    case 'sql': return ids.map(id => `'${id.replaceAll("'", "''")}'`).join(', ');
    default: throw new RangeError('不支持的导出格式。');
  }
}
