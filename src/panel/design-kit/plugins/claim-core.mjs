export const MAX_INPUT_BYTES = 16 * 1024;
export const LOCAL_NOTICE = '仅在本地浏览器解码结构，不联网、不验证真实签名有效性，请勿粘贴生产凭据';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
const algorithms = new Set([
  'HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512',
  'ES256', 'ES384', 'ES512', 'PS256', 'PS384', 'PS512', 'EdDSA', 'Ed25519',
]);

export function base64UrlEncodeUtf8(text) {
  if (typeof text !== 'string') throw new TypeError('待编码内容必须是字符串');
  const bytes = encoder.encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

// 签名可以是任意二进制数据，只检查编码，不按文本解释。
function decodeBytes(segment) {
  if (typeof segment !== 'string') throw new TypeError('Base64URL 段必须是字符串');
  if (/[^A-Za-z0-9_-]/.test(segment)) throw new Error('Base64URL 包含非法字符或填充符 =');
  if (segment.length % 4 === 1) throw new Error('Base64URL 长度错误');
  const normalized = segment.replaceAll('-', '+').replaceAll('_', '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  if (btoa(binary) !== padded) throw new Error('Base64URL 末尾填充位非零');
  return binary;
}

export function base64UrlDecodeUtf8(segment) {
  const binary = decodeBytes(segment);
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
  try {
    return decoder.decode(bytes);
  } catch {
    throw new Error('不是有效的 UTF-8 文本');
  }
}

function checkTree(value, depth = 0) {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('数字超出可表示范围');
  if (!value || typeof value !== 'object') return;
  if (depth >= 64) throw new Error('JSON 嵌套过深');
  for (const key of Object.keys(value)) {
    if (forbidden.has(key)) throw new Error('包含禁止的原型属性');
    checkTree(value[key], depth + 1);
  }
}

function parseObject(segment) {
  const text = base64UrlDecodeUtf8(segment);
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    // 引擎的语法错误可能包含原文片段。
    throw new Error('JSON 语法错误');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('必须是 JSON 对象');
  }
  checkTree(value);
  return value;
}

export function compactSegments(raw) {
  return raw.trim().replace(/^(?:Authorization\s*:\s*)?(?:Bearer|JWT)\s+/i, '').split('.');
}

const isNone = alg => typeof alg === 'string' && alg.trim().toLowerCase() === 'none';

export function parseCompactClaims(raw) {
  const fail = error => ({ valid: false, header: null, payload: null, signatureLength: 0, error });
  if (typeof raw !== 'string') return fail('请输入字符串');
  if (raw.length > MAX_INPUT_BYTES || encoder.encode(raw).length > MAX_INPUT_BYTES) {
    return fail('输入超过 16 KB 限制');
  }
  if (!raw.trim()) return fail('请输入令牌');
  const parts = compactSegments(raw);
  if (parts.length !== 3) return fail('令牌必须是以两个点分隔的三段式结构');
  const [head, body, signature] = parts;
  if (!head || !body) return fail('Header 和 Payload 段不能为空');
  let part = 'Header';
  try {
    const header = parseObject(head);
    part = 'Payload';
    const payload = parseObject(body);
    part = 'Signature';
    if (!signature && !isNone(header.alg)) return fail('Signature 段为空，仅 alg:none 可省略签名内容');
    decodeBytes(signature);
    return { valid: true, header, payload, signatureLength: signature.length, error: null };
  } catch (error) {
    return fail(`${part}：${error.message}`);
  }
}

const claims = {
  iss: ['签发方', '签发此令牌的实体'],
  sub: ['主体', '令牌所代表的用户或服务'],
  aud: ['受众', '预期接收此令牌的服务'],
  iat: ['签发时间', '令牌的签发时刻'],
  nbf: ['生效时间', '在此之前不应接受令牌'],
  exp: ['过期时间', '自此时刻起不应接受令牌'],
  jti: ['令牌标识', '用于区分不同令牌的唯一标识'],
  scope: ['权限范围', '声明的访问范围'],
};
const timeKeys = ['iat', 'nbf', 'exp'];

function toMs(value) {
  if (typeof value !== 'number') return null;
  const ms = value * 1000;
  return Math.abs(ms) <= 8.64e15 ? ms : null;
}

function duration(ms) {
  let seconds = Math.floor(Math.abs(ms) / 1000);
  const result = [];
  for (const [unit, size] of [['天', 86400], ['小时', 3600], ['分钟', 60], ['秒', 1]]) {
    const amount = Math.floor(seconds / size);
    if (amount) result.push(`${amount} ${unit}`);
    seconds %= size;
    if (result.length === 2) break;
  }
  return result.join(' ') || '0 秒';
}

function relativeTime(key, delta) {
  const span = duration(delta);
  if (key === 'exp') return delta <= 0 ? `已过期 ${span}` : `剩余 ${span}`;
  if (key === 'nbf') return delta <= 0 ? `已生效 ${span}` : `${span}后生效`;
  return delta <= 0 ? `${span}前签发` : `${span}后签发`;
}

function localTimestamp(date) {
  const pad = (value, width = 2) => String(value).padStart(width, '0');
  const year = date.getFullYear();
  const yyyy = year >= 0 && year <= 9999 ? pad(year, 4) : `${year < 0 ? '-' : '+'}${pad(Math.abs(year), 6)}`;
  // 按声明所在日期取偏移，跨夏令时边界时不能使用当前时刻的偏移。
  const offset = -date.getTimezoneOffset();
  const zone = `${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  return `${yyyy}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}${zone}`;
}

export function describeStandardClaims(payload, nowMs, { timeZone = 'utc' } = {}) {
  const result = [];
  for (const [key, [label, description]] of Object.entries(claims)) {
    if (!payload || !Object.hasOwn(payload, key)) continue;
    const value = payload[key];
    const entry = { key, label, description, value };
    if (timeKeys.includes(key)) {
      entry.ms = toMs(value);
      const date = entry.ms === null ? null : new Date(entry.ms);
      entry.iso = date?.toISOString() ?? null;
      entry.display = date && timeZone === 'local' ? localTimestamp(date) : entry.iso;
      entry.relative = entry.ms === null ? '时间格式无效' : relativeTime(key, entry.ms - nowMs);
    }
    result.push(entry);
  }
  return result;
}

function summarize(items) {
  const counts = { info: 0, warn: 0, error: 0 };
  for (const item of items) counts[item.level]++;
  const level = counts.error ? 'error' : counts.warn ? 'warn' : 'info';
  const title = { error: '发现风险', warn: '需要关注', info: '未发现明显异常' }[level];
  return { level, title, counts };
}

const nonempty = value => typeof value === 'string' && value.trim().length > 0;

export function auditClaims(parsed, nowMs) {
  const items = [];
  const add = (level, code, message) => items.push({ level, code, message });
  if (!parsed?.valid) {
    add('error', 'invalid', parsed?.error || '令牌结构无效');
  } else {
    const { header: { alg, kid }, payload } = parsed;
    if (isNone(alg)) add('error', 'alg-none', 'alg 为 none，令牌未声明签名保护');
    else if (!nonempty(alg)) add('error', 'alg-missing', '缺少有效的算法声明 alg');
    else if (!algorithms.has(alg)) add('warn', 'alg-unusual', 'alg 非典型，请核对服务端算法白名单');
    else add('info', 'alg-typical', 'alg 为常见算法，仅检查了声明');

    const exp = toMs(payload.exp);
    const nbf = toMs(payload.nbf);
    const iat = toMs(payload.iat);
    for (const key of timeKeys) {
      if (Object.hasOwn(payload, key) && toMs(payload[key]) === null) {
        add('error', `${key}-invalid`, `${key} 应为有效的 Unix 时间戳（秒）`);
      }
    }
    if (!Object.hasOwn(payload, 'exp')) add('warn', 'exp-missing', '缺少 exp，无法判断过期时间');
    else if (exp !== null) {
      if (exp <= nowMs) add('error', 'expired', 'exp 已过期');
      else if (exp - nowMs <= 300_000) add('warn', 'exp-soon', 'exp 即将到期，剩余不超过 5 分钟');
      else add('info', 'exp-active', 'exp 尚未到期');
      if (exp - (iat ?? nbf ?? nowMs) > 30 * 86400_000) {
        add('warn', 'lifetime-long', '声明的有效期超过 30 天');
      }
      if ((iat !== null && exp <= iat) || (nbf !== null && exp <= nbf)) {
        add('error', 'time-order', 'exp 必须晚于签发时间与生效时间');
      }
    }
    if (nbf !== null && nbf > nowMs) add('error', 'nbf-future', 'nbf 尚未生效');
    if (iat !== null && iat > nowMs) add('warn', 'iat-future', 'iat 来自未来，请检查时钟偏差');

    const identity = ['iss', 'sub', 'aud'];
    let complete = true;
    for (const key of identity) {
      const value = payload[key];
      if (nonempty(value) || (key === 'aud' && Array.isArray(value) && value.length && value.every(nonempty))) continue;
      complete = false;
      add('warn', `${key}-missing`, `缺少有效的${claims[key][0]} ${key}`);
    }
    if (complete) add('info', 'identity', 'iss、sub、aud 声明齐全');
    if (kid === undefined) add('info', 'kid-absent', '未提供可选的密钥标识 kid');
    else if (typeof kid !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(kid)) {
      add('warn', 'kid-format', 'kid 格式非典型，请核对字符与长度');
    } else add('info', 'kid-typical', 'kid 标识格式常规');
  }
  const priority = { error: 0, warn: 1, info: 2 };
  items.sort((a, b) => priority[a.level] - priority[b.level]);
  return Object.assign(items, { summary: summarize(items) });
}

export function encodeDemoCompact(header, payload, sigLabel = '结构演示') {
  return [JSON.stringify(header), JSON.stringify(payload), sigLabel].map(base64UrlEncodeUtf8).join('.');
}

export function buildSyntheticSample(kind, nowMs) {
  if (!['healthy', 'expired', 'weak-alg'].includes(kind)) throw new Error('未知的演示类型');
  const now = Math.floor(nowMs / 1000);
  const unsigned = kind === 'weak-alg';
  const iat = now - (kind === 'expired' ? 7200 : 900);
  const header = { alg: unsigned ? 'none' : 'HS256', typ: 'JWT' };
  const payload = {
    iss: 'demo-workbench', sub: '示例用户', aud: 'claim-inspector',
    iat, nbf: iat, exp: iat + 3600, jti: `demo-${kind}`, scope: 'demo:read',
  };
  return encodeDemoCompact(header, payload, unsigned ? '' : '仅为示意文本');
}

const sensitiveKeys = new Set(['sub', 'jti', 'sid', 'email', 'phone_number', 'preferred_username']);
const isSensitive = key => sensitiveKeys.has(key.toLowerCase());

// 在副本上掩码，不改变用于体检的原始声明。数组和嵌套对象采用同一规则。
export function maskClaims(value) {
  return JSON.parse(JSON.stringify(value, (key, item) => isSensitive(key) ? '••••••' : item));
}

const container = value => value !== null && typeof value === 'object';
const ownValue = (object, key) => object && Object.hasOwn(object, key) ? object[key] : undefined;

function equalJson(a, b) {
  if (a === b) return true;
  if (!container(a) || !container(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => equalJson(a[key], ownValue(b, key)));
}

function childPath(parent, key, array) {
  if (array) return `${parent}[${key}]`;
  // 区分单个含点的键与多层路径，空键也有唯一表示。
  if (!key || /[.\[\]\\\u0000-\u001f]/.test(key)) return `${parent}[${JSON.stringify(key)}]`;
  return parent ? `${parent}.${key}` : key;
}

const changeLabels = { added: '已新增', removed: '已移除', changed: '已变更' };

function diffGroup(left, right, maskSensitive) {
  const counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  const changes = [];

  function visit(a, b, path, sensitive) {
    // JSON 中不存在 undefined，故可用它区分缺失字段与显式 null。
    const comparable = a === undefined || b === undefined || Array.isArray(a) === Array.isArray(b);
    if (!sensitive && comparable && (a === undefined || container(a)) && (b === undefined || container(b))) {
      const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
      const array = Array.isArray(a ?? b);
      for (const key of keys) {
        visit(ownValue(a, key), ownValue(b, key), childPath(path, key, array), isSensitive(key));
      }
      if (keys.size || !path) return;
    }

    const status = a === undefined ? 'added' : b === undefined ? 'removed' : equalJson(a, b) ? 'unchanged' : 'changed';
    counts[status]++;
    if (status === 'unchanged') return;
    const entry = { path, status, label: changeLabels[status] };
    // 先比较再脱敏。敏感字段视作整体，既不展开其内部键名，也不返回原值。
    if (maskSensitive && sensitive) entry.masked = true;
    else {
      // 发生类型替换时，整个容器都可能出现在一侧，仍须遮盖其敏感子项。
      const visible = value => maskSensitive && container(value) ? maskClaims(value) : value;
      if (a !== undefined) entry.before = visible(a);
      if (b !== undefined) entry.after = visible(b);
    }
    changes.push(entry);
  }

  visit(left, right, '', false);
  return { counts, changes };
}

export function diffClaims(parsedA, parsedB, { maskSensitive = false } = {}) {
  if (!parsedA?.valid || !parsedB?.valid) throw new Error('请先提供两份结构有效的令牌');
  return {
    header: diffGroup(parsedA.header, parsedB.header, maskSensitive),
    payload: diffGroup(parsedA.payload, parsedB.payload, maskSensitive),
  };
}

export function exportClaimsReport(parsed, auditResult, format = 'markdown', { mask = false } = {}) {
  if (!parsed?.valid) throw new Error('请先输入结构有效的令牌');
  const { header, payload, signatureLength } = parsed;
  const summary = auditResult.summary ?? summarize(auditResult);
  const report = {
    notice: LOCAL_NOTICE,
    header: mask ? maskClaims(header) : header,
    payload: mask ? maskClaims(payload) : payload,
    signatureLength, summary, findings: [...auditResult],
  };
  if (format === 'json') return JSON.stringify(report, null, 2);
  if (format !== 'markdown') throw new Error('报告格式应为 markdown 或 json');
  const block = value => ['```json', JSON.stringify(value, null, 2), '```'].join('\n');
  const levels = { info: '信息', warn: '注意', error: '错误' };
  return [
    '# JWT 声明体检报告', `> ${LOCAL_NOTICE}`, `## 体检结果：${summary.title}`,
    report.findings.map(item => `- [${levels[item.level]}] ${item.message}`).join('\n'),
    '## Header', block(report.header), '## Payload', block(report.payload),
    `签名段长度：${signatureLength} 个字符（未验证签名）`,
  ].join('\n\n');
}

function preferences(input) {
  return {
    mask: input?.mask === true,
    format: input?.format === 'json' ? 'json' : 'markdown',
    timeZone: input?.timeZone === 'local' ? 'local' : 'utc',
  };
}

export function serializePrefs(prefs) {
  return JSON.stringify(preferences(prefs));
}

export function deserializePrefs(json) {
  try {
    return preferences(typeof json === 'string' ? JSON.parse(json) : null);
  } catch {
    return preferences(null);
  }
}
