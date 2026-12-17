/**
 * P1-4：独立验收目录（快照隔离）。
 * 每次验收把待验收工作区复制到 sessions/.formation/acceptance/<runId>/workspace，
 * 机器验收在该快照内执行，原工作区只作为只读复制源；manifest.json 记录文件哈希与来源。
 * 诚实边界：这是目录隔离 + 哈希留证，不是 OS 级只读隔离（同用户进程仍可绕过）。
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const DEFAULT_EXCLUDES = ['node_modules', '.git', '.cache', '.dsh', 'backups'];
const sha256File = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const safeId = (s) => String(s ?? '').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 80) || `acc-${Date.now()}`;

export class AcceptanceSnapshotError extends Error {
  constructor(message, { code = 'acceptance-snapshot-error' } = {}) {
    super(message);
    this.name = 'AcceptanceSnapshotError';
    this.code = code;
  }
}

/**
 * 创建验收快照。
 * @param {{sourceRoot:string, acceptanceRoot:string, runId?:string, exclude?:string[]}} opts
 */
export function createAcceptanceSnapshot({ sourceRoot, acceptanceRoot, runId = null, exclude = [] } = {}) {
  if (!sourceRoot) throw new AcceptanceSnapshotError('缺少 sourceRoot');
  if (!acceptanceRoot) throw new AcceptanceSnapshotError('缺少 acceptanceRoot');
  const src = resolve(String(sourceRoot));
  if (!existsSync(src) || !statSync(src).isDirectory()) throw new AcceptanceSnapshotError(`待验收目录不存在：${src}`);
  const accRoot = resolve(String(acceptanceRoot));
  const id = safeId(runId ?? `acc-${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`);
  const snapshotRoot = join(accRoot, id);
  const workspaceRoot = join(snapshotRoot, 'workspace');
  if (existsSync(workspaceRoot)) throw new AcceptanceSnapshotError(`验收快照已存在：${workspaceRoot}`, { code: 'SNAPSHOT_EXISTS' });
  mkdirSync(workspaceRoot, { recursive: true });

  const excluded = new Set([...DEFAULT_EXCLUDES, ...(Array.isArray(exclude) ? exclude : [])].map((x) => String(x)));
  const files = [];
  const skipped = [];
  let totalBytes = 0;

  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, entry.name);
      const rel = relative(src, abs).split(sep).join('/');
      if (excluded.has(entry.name)) { skipped.push({ path: rel, reason: 'excluded' }); continue; }
      const st = lstatSync(abs);
      if (st.isSymbolicLink()) { skipped.push({ path: rel, reason: 'symlink' }); continue; }
      if (st.isDirectory()) { walk(abs); continue; }
      if (!st.isFile()) { skipped.push({ path: rel, reason: 'not-file' }); continue; }
      const dest = join(workspaceRoot, rel.split('/').join(sep));
      mkdirSync(join(dest, '..'), { recursive: true });
      copyFileSync(abs, dest);
      files.push({ path: rel, bytes: st.size, sha256: sha256File(abs) });
      totalBytes += st.size;
    }
  };
  walk(src);
  files.sort((a, b) => a.path.localeCompare(b.path));

  const manifest = {
    version: 1,
    runId: id,
    createdAt: new Date().toISOString(),
    sourceRoot: src,
    workspaceRoot,
    fileCount: files.length,
    totalBytes,
    files,
    skipped,
    note: '目录快照隔离 + 哈希留证，非 OS 级只读隔离',
  };
  const manifestPath = join(snapshotRoot, 'manifest.json');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  return { runId: id, snapshotRoot, workspaceRoot, manifestPath, manifest };
}
