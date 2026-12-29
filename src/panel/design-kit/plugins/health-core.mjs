/**
 * @typedef {'ok'|'warn'|'critical'} Level
 * @typedef {{name: string, cpuSeconds: number, memMb?: number}} Process
 * @typedef {{drive: string, freeGb: number, totalGb: number, freePct: number}} Disk
 * @typedef {object} Snapshot
 * @property {string} capturedAt
 * @property {{crashes24h: number, mode: 'compatible'|'enhanced'|'off'|'unknown', killSwitch: boolean, lastCrashModule?: string}} ppvpn
 * @property {{topProcesses: Process[]}} cpu
 * @property {Disk[]} disks
 * @property {{hotLines: number, maxLines: number, lastSyncAt?: string, lastSyncOk?: boolean, robocopyExit?: number, lastSyncError?: string}} sharedMemory
 * @property {{date?: string, count: number, dailyCap: number, enabled?: boolean}} roomPoke
 * @typedef {{key: string, label: string, level: Level, value: string, detail: string}} Check
 */

const modes = new Map([
  ['compatible', '兼容模式'], ['enhanced', '增强模式'], ['off', '已关闭'], ['unknown', '模式未知'],
]);
const levels = ['ok', 'warn', 'critical'];
const points = { ok: 0, warn: 10, critical: 25 };
const hour = 3_600_000;

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function text(value, limit = 120) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim().slice(0, limit);
}

function number(value) {
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())) value = Number(value);
  return Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER ? value : undefined;
}

function count(value, fallback = 0) {
  return Math.floor(number(value) ?? fallback);
}

function boolean(value) {
  if (typeof value === 'string') value = value.trim().toLowerCase();
  if (value === true || value === 1 || value === 'true') return true;
  if (value === false || value === 0 || value === 'false') return false;
  return undefined;
}

function validDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return false;
  const time = Date.parse(day);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day;
}

// Reject dates that Date.parse would silently roll over, e.g. February 30.
function iso(value) {
  if (typeof value !== 'string' || !validDay(value.slice(0, 10))) return undefined;
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.test(value)) return undefined;
  const time = Date.parse(value);
  if (Number.isFinite(time)) return new Date(time).toISOString();
}

function localDay(instant) {
  const date = new Date(instant);
  const pad = n => String(n).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function processes(rows) {
  const result = [];
  if (!Array.isArray(rows)) return result;
  for (const row of rows) {
    const name = text(row?.name);
    const cpuSeconds = number(row?.cpuSeconds);
    if (!name || cpuSeconds === undefined) continue;
    const item = { name, cpuSeconds };
    const memMb = number(row.memMb);
    if (memMb !== undefined) item.memMb = memMb;
    result.push(item);
  }
  return result.sort((a, b) => b.cpuSeconds - a.cpuSeconds).slice(0, 5);
}

function disks(rows) {
  const result = [];
  if (!Array.isArray(rows)) return result;
  for (const row of rows) {
    const drive = text(row?.drive, 32);
    const freeGb = number(row?.freeGb);
    const totalGb = number(row?.totalGb);
    if (!drive || !totalGb || freeGb === undefined || freeGb > totalGb) continue;
    result.push({ drive, freeGb, totalGb, freePct: (freeGb * 100) / totalGb });
  }
  return result;
}

/** Only copy known fields; derived values never come from the input. @returns {Snapshot} */
export function normalizeSnapshot(input) {
  const raw = record(input);
  const vpn = record(raw.ppvpn);
  const memory = record(raw.sharedMemory);
  const poke = record(raw.roomPoke);
  const mode = text(vpn.mode).toLowerCase();
  const ppvpn = {
    crashes24h: count(vpn.crashes24h),
    mode: modes.has(mode) ? mode : 'unknown',
    killSwitch: boolean(vpn.killSwitch) ?? false,
  };
  const moduleName = text(vpn.lastCrashModule);
  if (moduleName) ppvpn.lastCrashModule = moduleName;

  const sharedMemory = { hotLines: count(memory.hotLines), maxLines: count(memory.maxLines) || 200 };
  const syncAt = iso(memory.lastSyncAt);
  const syncOk = boolean(memory.lastSyncOk);
  const exit = number(memory.robocopyExit);
  const error = text(memory.lastSyncError, 240);
  if (syncAt) sharedMemory.lastSyncAt = syncAt;
  if (syncOk !== undefined) sharedMemory.lastSyncOk = syncOk;
  if (Number.isInteger(exit)) sharedMemory.robocopyExit = exit;
  if (error) sharedMemory.lastSyncError = error;

  const roomPoke = { count: count(poke.count), dailyCap: count(poke.dailyCap, 3) };
  if (validDay(poke.date)) roomPoke.date = poke.date;
  const enabled = boolean(poke.enabled);
  if (enabled !== undefined) roomPoke.enabled = enabled;

  return {
    capturedAt: iso(raw.capturedAt) ?? new Date().toISOString(),
    ppvpn,
    cpu: { topProcesses: processes(record(raw.cpu).topProcesses) },
    disks: disks(raw.disks),
    sharedMemory,
    roomPoke,
  };
}

function syncCheck(memory, now) {
  const { lastSyncAt, lastSyncOk, robocopyExit, lastSyncError } = memory;
  const elapsed = lastSyncAt ? now - Date.parse(lastSyncAt) : undefined;
  // Robocopy codes 0–7 are not failures. An explicit failure takes precedence over age.
  const failed = lastSyncOk === false || robocopyExit >= 8 || Boolean(lastSyncError);
  const stale = elapsed > 30 * hour;
  const known = lastSyncOk || robocopyExit !== undefined;
  const detail = [];
  if (stale) detail.push('已超过 30 小时');
  else if (elapsed < 0) detail.push('同步时间晚于当前时间');
  else if (elapsed !== undefined) {
    detail.push(elapsed >= hour ? `${Math.floor(elapsed / hour)} 小时前` : `${Math.floor(elapsed / 60000)} 分钟前`);
  } else detail.push('未提供同步时间');
  if (robocopyExit !== undefined) detail.push(`Robocopy ${robocopyExit}`);
  if (lastSyncError) detail.push(lastSyncError);
  return {
    key: 'sync', label: '记忆同步', level: failed ? 'critical' : stale ? 'warn' : 'ok',
    value: failed ? '同步失败' : stale ? '同步超时' : known ? '同步成功' : '状态未知',
    detail: detail.join(' · '),
  };
}

export function worstLevel(checks) {
  return levels.findLast(level => checks.some(check => check.level === level)) ?? 'ok';
}

export function diskLevel(freePct) {
  return freePct < 10 ? 'critical' : freePct < 20 ? 'warn' : 'ok';
}

/** @returns {{status: Level, score: number, checks: Check[]}} */
export function evaluateHealth(snapshot, now = Date.now()) {
  const { ppvpn, cpu, disks, sharedMemory, roomPoke } = normalizeSnapshot(snapshot);
  const time = typeof now === 'string' ? Date.parse(now) : Number(now);
  const crashes = ppvpn.crashes24h;
  const top = cpu.topProcesses[0];
  const busy = top?.cpuSeconds > 3600;
  const lowest = disks.reduce((min, disk) => !min || disk.freePct < min.freePct ? disk : min, null);
  const pct = lowest?.freePct;
  const lines = sharedMemory.hotLines;
  const capped = roomPoke.count >= roomPoke.dailyCap;
  const checks = [
    {
      key: 'ppvpn', label: 'PPVPN', level: crashes >= 3 ? 'critical' : crashes >= 1 ? 'warn' : 'ok',
      value: `${crashes} 次崩溃`,
      detail: `近 24 小时 · ${modes.get(ppvpn.mode)} · 断网保护${ppvpn.killSwitch ? '开启' : '关闭'}`
        + (ppvpn.lastCrashModule ? ` · ${ppvpn.lastCrashModule}` : ''),
    },
    {
      key: 'cpu', label: 'CPU', level: busy ? 'warn' : 'ok',
      value: top ? `${top.cpuSeconds} s` : '暂无数据',
      detail: top ? `${top.name} · ${busy ? '单进程累计超过 3600 秒' : '单进程累计最高'}` : '未提供进程记录',
    },
    {
      key: 'disks', label: '磁盘', level: diskLevel(pct),
      value: lowest ? `${Number(pct.toFixed(2))}% 可用` : '暂无数据',
      detail: lowest ? `${lowest.drive} 剩余 ${lowest.freeGb} / ${lowest.totalGb} GB` : '未提供有效磁盘记录',
    },
    {
      key: 'sharedMemory', label: '共享记忆', level: lines > 200 ? 'critical' : lines > 160 ? 'warn' : 'ok',
      value: `${lines} / ${sharedMemory.maxLines} 行`, detail: '热记忆超过 160 行提醒，超过 200 行告警',
    },
    syncCheck(sharedMemory, Number.isFinite(time) ? time : Date.now()),
    {
      key: 'roomPoke', label: '自动串门', level: 'ok', value: `${roomPoke.count} / ${roomPoke.dailyCap} 次`,
      detail: (roomPoke.enabled === false ? '已停用' : capped ? '已达每日上限' : '每日额度')
        + ' · 仅供参考，不计分',
    },
  ];
  const status = worstLevel(checks);
  const deduction = checks.reduce((sum, check) => sum + points[check.level], 0);
  return { status, score: Math.max(0, 100 - deduction), checks };
}

/** Parse a local wall-clock log time into UTC and return fields ready for sharedMemory. */
export function parseSyncLogLine(line) {
  if (typeof line !== 'string') return null;
  const trimmed = line.trim();
  if (/[\r\n]/.test(trimmed)) return null;
  const match = /^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)\]\s+SyncAntigravityMemory\s+(.+)$/i.exec(trimmed);
  if (!match) return null;
  const [, day, time, fields] = match;
  // A single-line input may strip newlines from a multi-line paste. Reject joined records.
  if (/\]\s+SyncAntigravityMemory\s/i.test(fields)) return null;
  const errorMatch = /(?:^|\s)(?:error|lastSyncError)=(.*)$/i.exec(fields);
  const data = errorMatch ? fields.slice(0, errorMatch.index) : fields;
  const values = new Map();
  for (const [, field, value] of data.matchAll(/(?:^|\s)(ok|robocopyExit|hotLines)=(\S*)/gi)) {
    const key = field.toLowerCase();
    if (values.has(key)) return null;
    values.set(key, value);
  }
  const lastSyncAt = iso(`${day}T${time}`);
  const lastSyncOk = boolean(values.get('ok'));
  const integer = key => /^\d+$/.test(values.get(key)) ? number(values.get(key)) : undefined;
  const robocopyExit = integer('robocopyexit');
  const hotLines = integer('hotlines');
  if (!lastSyncAt || lastSyncOk === undefined || robocopyExit === undefined || hotLines === undefined) return null;
  const result = { lastSyncAt, lastSyncOk, robocopyExit, hotLines };
  const error = text(errorMatch?.[1], 240);
  if (error) result.lastSyncError = error;
  return result;
}

function markdown(value) {
  return text(value, 512).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_\[\]|~]/g, '\\$&');
}

export function formatMarkdownReport(snapshot, evaluation = evaluateHealth(snapshot)) {
  const { capturedAt } = normalizeSnapshot(snapshot);
  const badges = { ok: '🟢 正常', warn: '🟡 提醒', critical: '🔴 告警' };
  return [
    '## 每日电脑与记忆体检',
    `**${badges[evaluation.status]} · ${evaluation.score}/100** · ${capturedAt}`,
    '',
    ...evaluation.checks.map(check =>
      `- ${badges[check.level]} **${markdown(check.label)}**：${markdown(check.value)}（${markdown(check.detail)}）`),
  ].join('\n');
}

/** One summary per local calendar day. A newly saved entry replaces that day's summary. */
export function appendHistory(history, entry, maxDays = 14) {
  const byDay = new Map();
  for (const row of [...(Array.isArray(history) ? history : []), entry]) {
    const capturedAt = iso(row?.capturedAt);
    const date = validDay(row?.date) ? row.date : capturedAt && localDay(capturedAt);
    if (!date || !levels.includes(row.status) || !Number.isFinite(row.score)) continue;
    const summary = { date, score: Math.max(0, Math.min(100, Math.round(row.score))), status: row.status };
    if (capturedAt) summary.capturedAt = capturedAt;
    byDay.set(date, summary);
  }
  return [...byDay.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, count(maxDays, 14));
}

export function createSampleSnapshot() {
  const now = Date.now();
  return normalizeSnapshot({
    capturedAt: new Date(now).toISOString(),
    ppvpn: { crashes24h: 1, mode: 'compatible', killSwitch: true, lastCrashModule: 'demo-tunnel.dll' },
    cpu: { topProcesses: [
      { name: 'Demo Editor', cpuSeconds: 1280, memMb: 480 },
      { name: 'Sample Browser', cpuSeconds: 856, memMb: 720 },
      { name: 'Preview', cpuSeconds: 342, memMb: 150 },
    ] },
    disks: [
      { drive: 'C:', freeGb: 160, totalGb: 512 },
      { drive: 'D:', freeGb: 612, totalGb: 1024 },
    ],
    sharedMemory: {
      hotLines: 143, maxLines: 200, lastSyncAt: new Date(now - 45 * 60000).toISOString(),
      lastSyncOk: true, robocopyExit: 1,
    },
    roomPoke: { date: localDay(now), count: 2, dailyCap: 3, enabled: true },
  });
}
