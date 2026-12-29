import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeSnapshot } from './design-kit/plugins/health-core.mjs';

const COLLECTOR_PATH = fileURLToPath(new URL('./scripts/collect-health-snapshot.ps1', import.meta.url));
const CACHE_TTL_MS = 30_000;
const EXEC_TIMEOUT_MS = 12_000;

function localDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function readJsonSafe(filePath) {
  try {
    if (!existsSync(filePath)) return null;
    const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

function readRoomPokeInfo(dshHome) {
  const today = localDateKey();
  const state = readJsonSafe(join(dshHome, 'room-poke-state.json'));
  const cfg = readJsonSafe(join(dshHome, 'room-poke-config.json'));

  const stateDate = typeof state?.['日期'] === 'string'
    ? state['日期']
    : (typeof state?.date === 'string' ? state.date : undefined);
  const rawCount = state?.['次数'] ?? state?.count;
  const count = stateDate === today && Number.isFinite(Number(rawCount)) && Number(rawCount) >= 0
    ? Math.floor(Number(rawCount))
    : 0;

  const rawCap = cfg?.['每日上限'] ?? cfg?.dailyCap;
  const dailyCap = Number.isFinite(Number(rawCap)) && Number(rawCap) > 0
    ? Math.floor(Number(rawCap))
    : 6;

  const rawEnabled = cfg?.['总开关'] ?? cfg?.enabled;
  const enabled = typeof rawEnabled === 'boolean' ? rawEnabled : undefined;

  return {
    date: today,
    count,
    dailyCap,
    ...(enabled === undefined ? {} : { enabled }),
  };
}

function runCollector(paths) {
  const args = [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-File', COLLECTOR_PATH,
    '-ClientSettingsPath', paths.clientSettings,
    '-SharedMemoryPath', paths.sharedMemory,
    '-SyncLogPath', paths.syncLog,
  ];
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      args,
      { timeout: EXEC_TIMEOUT_MS, maxBuffer: 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err) return reject(err);
        try {
          const text = String(stdout || '').replace(/^\uFEFF/, '').trim();
          resolve(JSON.parse(text));
        } catch (parseErr) {
          reject(parseErr);
        }
      },
    );
  });
}

export function createHealthSnapshotProvider() {
  const home = homedir();
  const dshHome = join(home, '.dsh');
  const paths = {
    clientSettings: join(home, 'AppData', 'Local', 'PPVPN', 'client-settings.json'),
    sharedMemory: join(dshHome, 'agent-collab', 'shared-memory', 'SHARED_MEMORY.md'),
    syncLog: join(dshHome, 'agent-collab', 'shared-memory', 'logs', 'sync-status.log'),
  };

  let cached = null;
  let cachedAt = 0;
  let inflight = null;

  return async function getHealthSnapshot() {
    const now = Date.now();
    if (cached && now - cachedAt < CACHE_TTL_MS) return cached;
    if (inflight) return inflight;
    inflight = (async () => {
      const raw = await runCollector(paths);
      const merged = {
        ...raw,
        roomPoke: readRoomPokeInfo(dshHome),
      };
      const normalized = normalizeSnapshot(merged);
      cached = normalized;
      cachedAt = Date.now();
      return normalized;
    })().finally(() => {
      inflight = null;
    });
    return inflight;
  };
}
