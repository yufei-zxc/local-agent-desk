/**
 * V3.0 P2-13：公共 JSON 原子写 / 读取校验 / 备份抽象。
 *
 * 设计边界：
 *  - 不新建业务 Store，也不接管各领域的数据结构；只统一文件级读写行为。
 *  - 读取兼容旧 JSON：schema 由调用方传入，未传时不额外限制结构。
 *  - 写入先落同目录临时文件再 rename，失败清理临时文件并抛 JsonStoreError。
 *  - 所有错误只携带路径与原因，不吞掉调用方对损坏/失败的可观测处理。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export class JsonStoreError extends Error {
  constructor(message, { code = 'JSON_STORE_ERROR', path = null, cause = null } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'JsonStoreError';
    this.code = code;
    this.path = path;
    if (cause) this.cause = cause;
  }
}

let tmpSeq = 0;
/** 进程内损坏保护状态：按绝对路径索引，直到目标恢复为合法 JSON 或被明确移走。 */
const corruptJsonFiles = new Map();
const corruptKey = (file) => resolve(file);

function isCorruptionError(error) {
  return error instanceof JsonStoreError
    && (error.code === 'JSON_PARSE_FAILED' || error.code === 'JSON_SCHEMA_FAILED');
}

function recordJsonCorruption(file, error) {
  const key = corruptKey(file);
  const prev = corruptJsonFiles.get(key);
  let backupPath = prev?.backupPath ?? null;
  let backupError = prev?.backupError ?? null;
  if (!prev) {
    try {
      backupPath = backupJsonFile(file, { label: 'corrupt' });
    } catch (e) {
      backupError = String(e?.message ?? e).slice(0, 300);
    }
  }
  const record = {
    path: file,
    code: error?.code ?? 'JSON_CORRUPT',
    message: String(error?.message ?? error ?? 'JSON 文件损坏').slice(0, 500),
    detectedAt: prev?.detectedAt ?? new Date().toISOString(),
    backupPath,
    backupError,
  };
  corruptJsonFiles.set(key, record);
  if (error && typeof error === 'object') {
    error.corrupt = true;
    error.backupPath = backupPath;
    if (backupError) error.backupError = backupError;
  }
  return record;
}

/** 查询指定文件当前是否处于损坏保护状态；返回副本，不暴露内部可变对象。 */
export function getJsonCorruption(file) {
  if (!file || typeof file !== 'string') return null;
  const record = corruptJsonFiles.get(corruptKey(file));
  return record ? { ...record } : null;
}

function assertPath(file) {
  if (!file || typeof file !== 'string') {
    throw new JsonStoreError('缺少 JSON 文件路径', { code: 'JSON_PATH_INVALID' });
  }
}

/**
 * 校验 JSON 结构。schema 可以是：
 *  - 省略/null：不校验；
 *  - 函数 (data) => true | false | string | { ok, message }；
 *  - 任意对象：仅做非空对象校验（占位，复杂校验交给调用方函数）。
 */
export function validateJsonSchema(data, schema, { path = null } = {}) {
  if (!schema) return true;
  let verdict;
  try {
    if (typeof schema === 'function') verdict = schema(data);
    else verdict = Boolean(data && typeof data === 'object');
  } catch (e) {
    throw new JsonStoreError(`JSON 结构校验失败：${e?.message ?? e}`, {
      code: 'JSON_SCHEMA_FAILED', path, cause: e,
    });
  }
  if (verdict === true) return true;
  if (verdict && typeof verdict === 'object' && verdict.ok === true) return true;
  const detail = typeof verdict === 'string'
    ? verdict
    : (verdict && typeof verdict === 'object' && typeof verdict.message === 'string' ? verdict.message : '结构不符合 schema');
  throw new JsonStoreError(`JSON 结构校验失败：${detail}`, { code: 'JSON_SCHEMA_FAILED', path });
}

/**
 * 读取 JSON 文件。
 * 文件不存在返回 defaultValue（默认 null）；解析失败/结构非法抛 JsonStoreError。
 * 不自动改写损坏文件，由调用方决定记录错误、备份或重建。
 */
export function readJsonFile(file, { schema = null, defaultValue = null } = {}) {
  assertPath(file);
  const key = corruptKey(file);
  if (!existsSync(file)) {
    corruptJsonFiles.delete(key);
    return defaultValue;
  }
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    throw new JsonStoreError(`JSON 读取失败：${e?.message ?? e}`, {
      code: 'JSON_READ_FAILED', path: file, cause: e,
    });
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    const err = new JsonStoreError(`JSON 解析失败：${e?.message ?? e}`, {
      code: 'JSON_PARSE_FAILED', path: file, cause: e,
    });
    recordJsonCorruption(file, err);
    throw err;
  }
  try {
    validateJsonSchema(data, schema, { path: file });
  } catch (e) {
    recordJsonCorruption(file, e);
    throw e;
  }
  corruptJsonFiles.delete(key);
  return data;
}

/**
 * 原子写 JSON：创建父目录 → 写同目录临时文件 → rename 覆盖。
 * schema 校验或序列化失败时不会触碰目标文件；rename 失败会清理临时文件。
 */
export function writeJsonAtomic(file, data, { schema = null, spacing = 2 } = {}) {
  assertPath(file);
  const key = corruptKey(file);
  if (existsSync(file)) {
    try {
      // 写入前先确认已存在目标是合法 JSON；损坏文件拒绝覆盖，正常文件可按原行为更新。
      readJsonFile(file, { schema });
    } catch (e) {
      if (isCorruptionError(e)) {
        throw new JsonStoreError(
          `目标 JSON 文件已损坏，拒绝覆盖（原始文件保持不变${e.backupPath ? `；损坏副本：${e.backupPath}` : ''}）：${e?.message ?? e}`,
          { code: 'JSON_CORRUPT_LOCKED', path: file, cause: e },
        );
      }
      // 非损坏类读取错误（例如目标是目录）继续走原写入流程，保持既有错误码兼容。
    }
  } else {
    corruptJsonFiles.delete(key);
  }
  validateJsonSchema(data, schema, { path: file });
  let text;
  try {
    text = JSON.stringify(data, null, spacing) + '\n';
  } catch (e) {
    throw new JsonStoreError(`JSON 序列化失败：${e?.message ?? e}`, {
      code: 'JSON_SERIALIZE_FAILED', path: file, cause: e,
    });
  }
  try {
    mkdirSync(dirname(file), { recursive: true });
  } catch (e) {
    throw new JsonStoreError(`JSON 目录创建失败：${e?.message ?? e}`, {
      code: 'JSON_WRITE_FAILED', path: file, cause: e,
    });
  }
  const tmp = `${file}.tmp-${process.pid}-${++tmpSeq}`;
  try {
    writeFileSync(tmp, text, 'utf8');
    renameSync(tmp, file);
  } catch (e) {
    try { rmSync(tmp, { force: true }); } catch { /* 清理失败不覆盖原始错误 */ }
    throw new JsonStoreError(`JSON 原子写入失败：${e?.message ?? e}`, {
      code: 'JSON_WRITE_FAILED', path: file, cause: e,
    });
  }
  corruptJsonFiles.delete(key);
  return file;
}

/**
 * 备份已存在的 JSON 文件到同目录或指定目录；文件不存在返回 null。
 * 默认文件名：`<原文件名>.bak-<UTC 时间戳>`，重名自动追加序号，不覆盖旧备份。
 */
export function backupJsonFile(file, { backupDir = null, label = 'bak' } = {}) {
  assertPath(file);
  if (!existsSync(file)) return null;
  const dir = backupDir || dirname(file);
  try {
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    const base = basename(file);
    let dest = join(dir, `${base}.${label}-${stamp}`);
    let seq = 1;
    while (existsSync(dest)) dest = join(dir, `${base}.${label}-${stamp}-${++seq}`);
    copyFileSync(file, dest);
    return dest;
  } catch (e) {
    throw new JsonStoreError(`JSON 备份失败：${e?.message ?? e}`, {
      code: 'JSON_BACKUP_FAILED', path: file, cause: e,
    });
  }
}