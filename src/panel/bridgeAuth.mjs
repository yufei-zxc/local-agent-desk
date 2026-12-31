/**
 * Muse 桥接鉴权与字段白名单。
 *
 * 令牌只存本机配置（默认 sessions/bridge.token，已被 .gitignore 的 *.token 覆盖），
 * 首次启动自动生成 64 位十六进制随机串，文件权限 0600；不进仓库、不进日志、不在任何接口回显。
 * 桥接接口只接受任务状态字段：未知字段直接 400，避免借任务上报改配置/权限。
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export class BridgeError extends Error {
  constructor(message, { status = 400, code = 'bridge-bad-request', field = null } = {}) {
    super(message);
    this.name = 'BridgeError';
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

/**
 * 读取本机令牌文件；不存在或损坏则生成新令牌并原子落盘。
 * overrideToken 仅供测试/嵌入场景显式注入，不落盘。
 */
export function loadOrCreateBridgeToken(path, overrideToken = null) {
  if (typeof overrideToken === 'string' && overrideToken.trim().length >= 16) {
    return overrideToken.trim();
  }
  if (path && existsSync(path)) {
    try {
      const raw = readFileSync(path, 'utf8').trim();
      if (raw.startsWith('{')) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.token === 'string' && parsed.token.length >= 16) return parsed.token;
      } else if (raw.length >= 16 && !/\s/.test(raw)) {
        return raw;
      }
    } catch {
      // 损坏则重新生成，旧令牌失效
    }
  }
  const token = randomBytes(32).toString('hex');
  if (path) {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, token, createdAt: new Date().toISOString() }, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    renameSync(tmp, path);
    try { chmodSync(path, 0o600); } catch { /* Windows 上可能不支持，忽略 */ }
  }
  return token;
}

export function extractBridgeToken(req) {
  const auth = String(req.headers?.authorization ?? '').trim();
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (m) return m[1].trim();
  const header = String(req.headers?.['x-bridge-token'] ?? '').trim();
  return header || '';
}

export function verifyBridgeToken(req, expected) {
  if (typeof expected !== 'string' || expected.length < 16) return false;
  const presented = extractBridgeToken(req);
  if (!presented) return false;
  const a = createHash('sha256').update(presented).digest();
  const b = createHash('sha256').update(expected).digest();
  try { return timingSafeEqual(a, b); } catch { return false; }
}

export function isLoopbackAddress(addr) {
  const s = String(addr ?? '');
  return s === '127.0.0.1' || s === '::1' || s === '::ffff:127.0.0.1';
}

/** 只允许白名单字段；发现未知字段直接拒绝（不静默吞掉，便于调用方发现越界写入）。 */
export function assertAllowedFields(body, allowed, label = '任务状态') {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BridgeError('请求体必须是 JSON 对象', { status: 400, code: 'bridge-bad-body' });
  }
  const allowedSet = new Set(allowed);
  const unknown = Object.keys(body).filter((k) => !allowedSet.has(k));
  if (unknown.length) {
    throw new BridgeError(`桥接接口只接受${label}字段，不支持：${unknown.join('、')}`, {
      status: 400,
      code: 'bridge-field-not-allowed',
      field: unknown[0],
    });
  }
  return body;
}
