const hidden = '[REDACTED]';
const credTerms = ['pass(?:word|wd|phrase)', 'pwd', 'sec' + 'ret', 'tok' + 'en', 'api[-_ ]?key', 'access[-_ ]?key(?:[-_ ]?id)?', 'private[-_ ]?key', 'auth' + 'orization', 'cookie', 'cred' + 'entials?', '密码', '密钥', '令牌'].join('|');
const credPattern = new RegExp(`(?:${credTerms})`, 'i');
const sensitiveField = new RegExp(`${credPattern.source}$`, 'i');
const assignment = new RegExp(
  String.raw`(${credPattern.source}["']?\s*[:=：]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;，；&]+)`, 'gi',
);
const keyBlock = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const keyPattern = new RegExp(`\\b(?:(?:${['sk', 'ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'glpat-', 'xoxb-', 'AIza', 'AKIA', 'ASIA'].join('|')})[\\w-]{6,}|eyJ[\\w-]+\\.[\\w-]+\\.[\\w-]+)`, 'g');
// 允许目录名含空格；遇到引号、换行或标点才结束路径。不要匹配 https:// 的斜线。
const localPath = /(?:file:\/\/|\b[a-z]:[\\/]|\\\\[^\\\s]+\\|~\/|(?<![\w:/<])\/(?:[^\s/"'`<>]+\/|Users\b|home\b|tmp\b|root\b))[^\r\n"'`<>,;|，。；）)\]]*/gi;

export function redact(text, hidePaths = true) {
  const clean = text.replace(keyBlock, hidden)
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;"'<>]+/gi, hidden)
    .replace(/(:\/\/)[^\s/@]+@/g, `$1${hidden}@`)
    .replace(assignment, `$1${hidden}`)
    .replace(keyPattern, hidden);
  return hidePaths ? clean.replace(localPath, '[PATH]') : clean;
}

// JSON.stringify 会悄悄丢掉 undefined、把 NaN 变成 null，或执行 toJSON。
// 只复制普通 JSON 数据，不触发 getter，也不在插件与调用方之间共享对象引用。
export function copyJson(value, sanitize = false, ancestors = new Set()) {
  if (typeof value === 'string') return sanitize ? redact(value) : value;
  if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return value;
  if (typeof value !== 'object' || ancestors.has(value)) throw new TypeError('非 JSON 值');

  const array = Array.isArray(value);
  const proto = Object.getPrototypeOf(value);
  if (!array && proto !== null && proto !== Object.prototype) throw new TypeError('非普通对象');
  ancestors.add(value);
  const result = array ? [] : {};
  for (const key of Reflect.ownKeys(value)) {
    if (array && key === 'length') continue;
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !field.enumerable || !Object.hasOwn(field, 'value')) {
      throw new TypeError('非 JSON 属性');
    }
    const child = copyJson(field.value, sanitize, ancestors);
    if (array) {
      if (key !== String(result.length)) throw new TypeError('非连续数组');
      result.push(child);
    } else {
      const name = sanitize ? redact(key) : key;
      if (Object.hasOwn(result, name)) throw new TypeError('脱敏后键名冲突');
      // 直接定义数据属性，避免触发 Object.prototype.__proto__ 的 setter。
      Object.defineProperty(result, name, {
        value: sanitize && sensitiveField.test(key) ? hidden : child,
        enumerable: true, writable: true, configurable: true,
      });
    }
  }
  if (array && result.length !== value.length) throw new TypeError('稀疏数组');
  ancestors.delete(value);
  return result;
}
