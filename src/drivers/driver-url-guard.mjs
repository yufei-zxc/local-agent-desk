const INVALID_URL_CHAR = /[\s\x00-\x1f\x7f\\]/u;
const URL_KEY = /^(?:url|href|endpoint|pageUrl)$/i;
// 子串匹配同时覆盖 seedToken、q-signature、Authorization 等复合字段。
const SENSITIVE_KEY = /token|secret|password|cookie|auth|signature|account[-_]?snapshot|api[-_]?key|q-ak/i;

function parseDriverUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || INVALID_URL_CHAR.test(rawUrl)) return null;
  // 要求显式的协议和主机；本地 file:/// 路径允许空主机。
  if (!/^(?:[a-z][a-z\d+.-]*:\/\/[^/?#]|file:\/\/\/)/i.test(rawUrl)) return null;

  try {
    const url = new URL(rawUrl);
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

export function sanitizeDriverMetaUrl(rawUrl, { maxLength = 240 } = {}) {
  if (!Number.isSafeInteger(maxLength) || maxLength <= 0) return null;
  const url = parseDriverUrl(rawUrl);
  if (!url) return null;

  // URL 会为仅含主机的 HTTP(S) 地址补上 /，这里保留输入的尾斜杠形式。
  const bareHost = url.host && url.pathname === '/' && /^[^:]+:\/\/[^/?#]+(?:[?#]|$)/.test(rawUrl);
  const clean = bareHost ? url.href.slice(0, -1) : url.href;
  return clean.slice(0, maxLength);
}

export function redactSensitiveMeta(meta, options = {}) {
  const seen = new WeakMap();
  const pending = [];

  function copy(value) {
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(value)) return seen.get(value);

    const target = Array.isArray(value) ? new Array(value.length) : {};
    seen.set(value, target);
    pending.push([value, target]);
    return target;
  }

  const result = copy(meta);
  while (pending.length) {
    const [source, target] = pending.pop();
    for (const key of Object.keys(source)) {
      let value;
      if (SENSITIVE_KEY.test(key)) {
        value = '[REDACTED]';
      } else {
        const original = source[key];
        value = URL_KEY.test(key) && typeof original === 'string'
          ? sanitizeDriverMetaUrl(original, options)
          : copy(original);
      }
      // 将来自元数据的 __proto__ 也作为普通数据字段复制。
      Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
    }
  }
  return result;
}

export function extractChatBaseUrl(rawUrl, pathSegment = 'chat') {
  if (typeof pathSegment !== 'string' || !pathSegment || INVALID_URL_CHAR.test(pathSegment)
      || /[/?#]/.test(pathSegment)) return null;
  const url = parseDriverUrl(rawUrl);
  if (!url) return null;

  const parts = url.pathname.split('/');
  let index;
  try {
    index = parts.findIndex(part => decodeURIComponent(part) === pathSegment);
  } catch {
    return null;
  }
  if (index < 0) return null;
  url.pathname = parts.slice(0, index + 1).join('/') + '/';
  return url.href;
}

function matchesDoneMarker(delta, doneMarkers, hasDoneInDelta) {
  const markers = Array.isArray(doneMarkers) ? doneMarkers : [doneMarkers];
  if (markers.length) {
    return markers.some(marker => {
      if (typeof marker === 'string') return marker.length > 0 && delta.includes(marker);
      // 不读取或改变调用方正则的 lastIndex。
      return marker instanceof RegExp && new RegExp(marker).test(delta);
    });
  }
  return typeof hasDoneInDelta === 'function' ? hasDoneInDelta(delta) : hasDoneInDelta === true;
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function shouldFinishInlineCapture({
  fullText, beforeLen, promptLen, working, doneMarkers = [], hasDoneInDelta,
  stableCount = 0, minExtraChars = 10, minStable = 1,
} = {}) {
  if (working) return { done: false, reason: 'still-working' };
  const waiting = { done: false, reason: 'waiting' };
  if (typeof fullText !== 'string' || !isCount(beforeLen) || !isCount(promptLen)) return waiting;

  const delta = fullText.slice(beforeLen);
  if (delta.length <= promptLen) return waiting;
  if (matchesDoneMarker(delta, doneMarkers, hasDoneInDelta)) {
    return { done: true, reason: 'delta-done-marker' };
  }
  if (isCount(stableCount) && isCount(minStable) && isCount(minExtraChars)
      && stableCount >= minStable && delta.length > promptLen + minExtraChars) {
    return { done: true, reason: 'stable-extra' };
  }
  return waiting;
}
