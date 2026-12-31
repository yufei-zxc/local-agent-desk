import { Buffer } from 'node:buffer';
import { lstatSync } from 'node:fs';
import path from 'node:path';

export const ERROR_CODES = Object.freeze({
  INVALID_ID: 'INVALID_ID',
  INVALID_PATH: 'INVALID_PATH',
  TRAVERSAL: 'TRAVERSAL',
  RESERVED_NAME: 'RESERVED_NAME',
  CONTROL_CHAR: 'CONTROL_CHAR',
  EMPTY: 'EMPTY',
  TOO_LONG: 'TOO_LONG',
});

const { INVALID_ID, INVALID_PATH, TRAVERSAL, RESERVED_NAME, CONTROL_CHAR, EMPTY, TOO_LONG } = ERROR_CODES;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;
const WINDOWS_INVALID = /[<>:"|?*]/g;
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/iu;
const DRIVE = /^[a-z]:/i;
const FILENAME_LIMIT = 120;
const FILENAME_BYTES = 255;

function fail(code, message) {
  return { ok: false, code, message };
}

export function validateSafeId(id, { maxLength = 96, allowDots = false } = {}) {
  if (typeof id !== 'string') return fail(INVALID_ID, '标识符必须是字符串');
  if (!Number.isSafeInteger(maxLength) || maxLength < 1) return fail(INVALID_ID, '长度上限无效');
  if (id.length > maxLength) return fail(TOO_LONG, '标识符过长');
  if (id.search(HIDDEN) !== -1) return fail(CONTROL_CHAR, '标识符含控制字符或不可见字符');
  if (!id.trim()) return fail(EMPTY, '标识符不能为空');
  if (DEVICE.test(id)) return fail(RESERVED_NAME, '标识符是保留设备名');
  if (!/^[\p{L}\p{N}_.-]+$/u.test(id) || id.endsWith('.') || id.includes('..') ||
      (allowDots !== true && id.includes('.'))) {
    return fail(INVALID_ID, '标识符含不允许的字符或点号');
  }
  return { ok: true, id };
}

export function decodePathSafely(rawPath, { maxDecodePasses = 3 } = {}) {
  if (typeof rawPath !== 'string') return fail(INVALID_PATH, '路径必须是字符串');
  if (!Number.isSafeInteger(maxDecodePasses) || maxDecodePasses < 0) {
    return fail(INVALID_PATH, '解码次数上限无效');
  }

  let decoded = rawPath;
  // 每轮成功解码都会缩短含百分号的字符串；最后一轮无需再试解一次。
  for (let pass = 0; decoded.includes('%'); pass++) {
    if (pass >= maxDecodePasses) return fail(INVALID_PATH, '路径编码嵌套过深');
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      return fail(INVALID_PATH, '路径的百分号编码无效');
    }
  }
  if (decoded.search(HIDDEN) !== -1) return fail(CONTROL_CHAR, '路径含控制字符或不可见字符');
  return { ok: true, decoded };
}

function segmentError(part) {
  if (part === '..') return fail(TRAVERSAL, '不允许上级目录段');
  if (part.includes('\\') || part.search(WINDOWS_INVALID) !== -1) {
    return fail(INVALID_PATH, '路径含反斜杠或非法文件名字符');
  }
  if (DEVICE.test(part)) return fail(RESERVED_NAME, '路径含保留设备名');
  if (/[.\s]$/u.test(part)) return fail(INVALID_PATH, '路径段不能以点或空白结尾');
  return null;
}

function decodeRelativePath(relativeInput, maxLength) {
  if (typeof relativeInput !== 'string') return fail(INVALID_PATH, '相对路径必须是字符串');
  if (!Number.isSafeInteger(maxLength) || maxLength < 1) return fail(INVALID_PATH, '长度上限无效');
  if (relativeInput.length > maxLength) return fail(TOO_LONG, '相对路径过长');

  const result = decodePathSafely(relativeInput);
  if (!result.ok) return result;
  const { decoded } = result;
  // 即使运行在 POSIX 上，也按 Windows 规则排除绝对路径、UNC 和盘符相对路径。
  if (path.win32.isAbsolute(decoded) || DRIVE.test(decoded)) {
    return fail(TRAVERSAL, '不允许绝对路径或盘符');
  }
  for (const part of decoded.split('/')) {
    if (!part || part === '.') continue;
    const error = segmentError(part);
    if (error) return error;
  }
  return result;
}

function isPathString(value) {
  return typeof value === 'string' && value.trim() !== '' && value.search(HIDDEN) === -1;
}

function subpathError(root, relative, paths) {
  if (!relative) return fail(TRAVERSAL, '不允许访问根目录本身');
  if (relative === '..' || relative.startsWith(`..${paths.sep}`) || paths.isAbsolute(relative)) {
    return fail(TRAVERSAL, '路径超出根目录');
  }
  // 非 Windows 主机上的盘符路径只进行 Windows 路径语义比较。
  if (paths !== path) return null;

  // 从可信根目录逐段检查，避免跟随链接。首个不存在的段之后可以是待创建的路径。
  let current = root;
  try {
    for (const part of relative.split(path.sep)) {
      current = path.join(current, part);
      const stat = lstatSync(current, { throwIfNoEntry: false });
      if (!stat) break;
      if (stat.isSymbolicLink()) return fail(TRAVERSAL, '路径含符号链接或目录联接');
    }
  } catch {
    return fail(INVALID_PATH, '无法检查路径');
  }
  return null;
}

export function isSubpathWithin(rootDir, targetPath) {
  for (const value of [rootDir, targetPath]) {
    if (!isPathString(value) || /^[\\/]{2}/.test(value) || /^[a-z]:(?![\\/])/i.test(value)) return false;
  }
  const paths = DRIVE.test(rootDir) || DRIVE.test(targetPath) ? path.win32 : path;
  const root = paths.resolve(rootDir);
  const relative = paths.relative(root, paths.resolve(targetPath));
  if (relative.split(paths.sep).some(segmentError)) return false;
  return subpathError(root, relative, paths) === null;
}

export function resolveSafeSubpath(rootDir, relativeInput, { allowRoot = false, maxLength = 240 } = {}) {
  if (!isPathString(rootDir)) return fail(INVALID_PATH, '根目录无效');
  const result = decodeRelativePath(relativeInput, maxLength);
  if (!result.ok) return result;
  if (!result.decoded && allowRoot !== true) return fail(EMPTY, '相对路径不能为空');

  const root = path.resolve(rootDir);
  const absolute = path.resolve(root, result.decoded);
  const relative = path.relative(root, absolute);
  if (relative || allowRoot !== true) {
    const error = subpathError(root, relative, path);
    if (error) return error;
  }
  return { ok: true, relative: relative.split(path.sep).join('/'), absolute };
}

export function sanitizeRelativeUrlPath(rawUrlPath, options = {}) {
  if (typeof rawUrlPath !== 'string') return fail(INVALID_PATH, '静态资源路径必须是字符串');
  if (!options || typeof options !== 'object') return fail(INVALID_PATH, '静态路由选项无效');
  const { maxLength = 240, allowedPrefixes = [] } = options;
  if (!Array.isArray(allowedPrefixes)) return fail(INVALID_PATH, '路径前缀白名单必须是数组');

  // 必须在任何 URL 规范化之前检查原始路径，以免上级目录段提前消失。
  const pathname = rawUrlPath.split(/[?#]/, 1)[0];
  const result = decodeRelativePath(pathname.replace(/^\//, ''), maxLength);
  if (!result.ok) return result;
  const relative = result.decoded;
  if (!relative) return fail(EMPTY, '静态资源路径不能为空');
  if (relative.includes('#') || relative.split('/').some(part => !part || part === '.')) {
    return fail(INVALID_PATH, '静态资源路径含非法段或片段分隔符');
  }
  if (allowedPrefixes.length && !allowedPrefixes.some(prefix => {
    if (typeof prefix !== 'string') return false;
    const base = prefix.replace(/^\/|\/$/g, '');
    return base !== '' && (relative === base || relative.startsWith(`${base}/`));
  })) {
    return fail(INVALID_PATH, '静态资源路径未命中允许的前缀');
  }
  return { ok: true, relative };
}

export function validateArtifactQuery(query = {}) {
  if (!query || typeof query !== 'object' || Array.isArray(query)) {
    return fail(INVALID_PATH, '产物查询参数必须是对象');
  }
  const { id, taskId, name } = query;
  if (id == null) return fail(EMPTY, '缺少会话 id');
  const session = validateSafeId(id);
  if (!session.ok) return fail(session.code, `会话 id：${session.message}`);
  if (taskId !== undefined) {
    const task = validateSafeId(taskId);
    if (!task.ok) return fail(task.code, `任务 taskId：${task.message}`);
  }

  // 查询参数已经由 HTTP 层解码。拒绝残余编码或需要改名的输入，避免读到另一个文件。
  if (name == null || name === '') return fail(EMPTY, '缺少产物文件名 name');
  if (typeof name !== 'string') return fail(INVALID_PATH, '产物文件名 name 必须是字符串');
  if (name.length > FILENAME_LIMIT || Buffer.byteLength(name) > FILENAME_BYTES) {
    return fail(TOO_LONG, '产物文件名 name 过长');
  }
  if (name.search(HIDDEN) !== -1) return fail(CONTROL_CHAR, '产物文件名 name 含控制字符或不可见字符');
  if (name === '.' || name === '..' || /[/\\]/.test(name)) return fail(TRAVERSAL, '产物文件名 name 不能是路径');
  if (/^[.\s]/u.test(name) || name.includes('%')) return fail(INVALID_PATH, '产物文件名 name 含非法前缀或编码');
  const error = segmentError(name);
  if (error) return fail(error.code, `产物文件名 name：${error.message}`);
  return { ok: true, id, name, taskId };
}

const DEFAULT_FILENAME = 'artifact.bin';

function trimName(name) {
  let first = 0;
  let end = name.length;
  while (first < end && /[.\s]/u.test(name[first])) first++;
  while (end > first && /[.\s]/u.test(name[end - 1])) end--;
  return name.slice(first, end);
}

// 同时满足 UTF-16 长度上限和常见文件系统的 255 字节分量限制，不切断代理对。
function fitPrefix(text, maxLength, maxBytes) {
  let end = 0;
  let bytes = 0;
  for (const char of text) {
    bytes += Buffer.byteLength(char);
    if (end + char.length > maxLength || bytes > maxBytes) break;
    end += char.length;
  }
  return text.slice(0, end);
}

function fitName(name, maxLength) {
  const suffix = path.extname(name);
  const ext = /^\.\s/u.test(suffix) ? '' : suffix;
  const stem = name.slice(0, name.length - ext.length);
  const bytesLeft = FILENAME_BYTES - Buffer.byteLength(ext);
  if (ext && ext.length < maxLength && bytesLeft > 0) {
    const prefix = fitPrefix(stem, maxLength - ext.length, bytesLeft);
    // 仅剩一个码元时，双码元的首字符不能拆分，改用占位符保留扩展名。
    return (trimName(prefix) || '_') + ext;
  }
  return trimName(fitPrefix(stem, maxLength, FILENAME_BYTES));
}

export function sanitizeFilename(input, options = {}) {
  const { fallback = DEFAULT_FILENAME, maxLength = FILENAME_LIMIT } = options ?? {};
  const limit = Number.isSafeInteger(maxLength) ? Math.max(1, maxLength) : FILENAME_LIMIT;
  for (const value of [input, fallback, DEFAULT_FILENAME]) {
    if (typeof value !== 'string') continue;
    const clean = value.replace(HIDDEN, '').replace(WINDOWS_INVALID, '').replace(/[/\\%]/g, '').trim();
    const base = /^\.[^.\s][^.]*$/u.test(clean) ? `_${clean}` : trimName(clean);
    const name = fitName(base, limit);
    if (!name) continue;
    // 截断本身也可能产生设备名，例如 CONsole.txt 缩短为 CON.txt。
    return DEVICE.test(name) ? fitName(`_${name}`, limit) : name;
  }
}
