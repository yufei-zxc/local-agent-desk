/**
 * 动态调度规则（Muse 助理调度台）—— 规则与状态都收在这个模块里，路由只做转发。
 *
 * 规则：
 *  1. 拉满所有 AI 空闲自动领活：心跳为 idle、在线且无在途任务的 AI 席位（默认不等 5 分钟），
 *     由 tick 拉满所有在线空闲席位各自动领一条可领 todo（锁冲突跳过试下一条）；
 *     可通过 overflow-config 关闭 autoClaimAllIdle 退回「空闲满 5 分钟才自动领」。
 *  2. 任务锁 + 文件锁：领取时同时占 task:<id> 与 file:<path>；预计时长 150% 未完成
 *     自动标 stuck、释放全部锁、置 helpSuggested（互助）并生成判断卡片；
 *  3. 待办超过 6 条：生成 split 判断卡片，提示拆分或请示；
 *  4. 按工牌记分牌路由：成功率 / 成本 / 速度综合打分，缺数据用默认值，不把新席位当零分；
 *  5. 冲突排队 + 会议裁决：文件锁被占时任务进入 queued 队列按 FIFO 排队，
 *     生成 conflict 判断卡片，可开会议裁决（卡片处理完即 resolved，不再返回给页面）；
 *  6. 每日问题日志：卡住 / 锁冲突 / 其他问题按本地日期追加到 issueLogDir/YYYY-MM-DD.jsonl，
 *     可用 readIssues(date) / GET /api/muse-console/issues 按日查询；
 *  7. 空闲自主巡检：空闲席位没有可领任务时做一次安全小优化（白名单：释放无主锁、修正席位状态、
 *     归档已处理判断卡片），每次改动写 before/after 留痕，可按留痕回滚（回滚后抑制同类自动重应用）；
 *  8. 经验同步共享：经验条目生成后追加同步到共享区（muse-experiences.jsonl + logs/YYYY-MM-DD.md），
 *     每条带 sharedSyncedAt 标记，重复 tick 不会重复写入。
 *  9. 全局经验库注入：领到任务（#assignToSeat）即从全局经验库按 T2→T1→T0 优先级注入 3~5 条带证据技巧
 *     到 task.experienceTips / experienceBlock；未领待办在拉取时附只读预览；条目 90 天未用自动淘汰。
 *
 * 时间戳全部由服务端时钟生成（可注入 now() 供测试），不信调用方传的时间。
 * 状态落盘 sessions/.dynamic-scheduler.json：原子写 + .bak，与 taskShare/pluginCatalog 一致。
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { GlobalExperienceLibrary } from './globalExperience.mjs';
import { evaluate as evaluateStuckRescue } from './dispatch-pack/rescue.mjs';

export const IDLE_CLAIM_MS = 5 * 60 * 1000;
export const STUCK_FACTOR = 1.5;
export const SPLIT_PENDING_THRESHOLD = 6;
// 调度台自动思考：解决慢（超过预计 100% 但未到 150% 卡住线）/ 久未回复（5 分钟无进展/状态回复）
export const SLOW_THINK_RATIO = 1.0;
export const NO_REPLY_THINK_MS = 5 * 60 * 1000;
export const MAX_THOUGHTS = 200;
// 溢出执行位基础常量：neonSeatId/neonLanes(6) 为恢复 S 档上限；当前实际上限由 gearSettings 按档位解析（默认 Pirten 暂停期 neon 单路）
export const OVERFLOW_POLICY = Object.freeze({
  neonSeatId: 'neon',
  neonLanes: 6,
  astraSeatId: 'astra',
  astraLanes: 1,
  museSeatId: 'muse',
  museParallel: 4,
  errorFirst: true,
});
// Pirten 档位配置：paused（暂停期，默认，neon 只单路、astra 不启用）/ S（恢复 S 档，neon 六路 + astra）
export const OVERFLOW_GEARS = Object.freeze({
  paused: Object.freeze({
    id: 'paused',
    label: 'Pirten 暂停期（neon 单路）',
    gearText: 'Pirten 暂停期',
    neonTag: 'neon 单路',
    neonLabel: '编程溢出分流 · neon 单路（Pirten 暂停期）',
    neonLanes: 1,
    astraEnabled: false,
    astraMax: 0,
  }),
  S: Object.freeze({
    id: 'S',
    label: '恢复 S 档（neon 六路 + astra）',
    gearText: '恢复 S 档',
    neonTag: 'neon 六路',
    neonLabel: '编程溢出分流 · neon 六路（恢复 S 档）',
    neonLanes: 6,
    astraEnabled: true,
    astraMax: 1,
  }),
});
export const DEFAULT_SCHEDULER_SETTINGS = Object.freeze({
  gear: 'paused',
  autoClaimAllIdle: true,
  executorSlots: 6,
});
export const DEFAULT_EXECUTOR_SLOTS = 6;
export const MAX_EXECUTOR_SLOTS = 12;

/** 专用溢出分流席位（不占用普通六个执行位的计数名额） */
export function dedicatedOverflowSeatIds() {
  return new Set([OVERFLOW_POLICY.neonSeatId, OVERFLOW_POLICY.museSeatId, OVERFLOW_POLICY.astraSeatId]);
}

/** 执行位上限校验：整数 1..MAX_EXECUTOR_SLOTS，非法抛 400。 */
export function normalizeExecutorSlots(input) {
  const n = Number(input);
  if (!Number.isInteger(n) || n < 1 || n > MAX_EXECUTOR_SLOTS) {
    throw new SchedulerError(`executorSlots 必须是 1..${MAX_EXECUTOR_SLOTS} 的整数`, 'executorSlots', 400, 'bad-executor-slots');
  }
  return n;
}

/** 当前普通执行位中有在途任务的席位数（不含 neon/muse/astra 专用溢出位）。 */
export function activeExecutorCount(state) {
  const dedicated = dedicatedOverflowSeatIds();
  const busy = new Set();
  for (const t of state?.tasks || []) {
    if (t && t.seatId && ACTIVE_STATES.has(t.status) && !dedicated.has(t.seatId)) busy.add(t.seatId);
  }
  return busy.size;
}

/** 档位归一：paused（暂停期）/ S（恢复 S 档）；非法非空值抛 400。 */
export function normalizeGear(input) {
  if (input === undefined || input === null || input === '') return null;
  const s = String(input).trim();
  if (['paused', 'pause', 'pirten-paused', '暂停期', 'pirten暂停期'].includes(s.toLowerCase())) return 'paused';
  if (['s', 's-tier', 'pirten-s'].includes(s.toLowerCase()) || s === 'S档' || s === '恢复S档') return 'S';
  throw new SchedulerError('gear 只能是 paused（Pirten 暂停期）或 S（恢复 S 档）', 'gear', 400, 'bad-gear');
}

export function gearSettings(state) {
  const raw = state?.settings || {};
  let gear = DEFAULT_SCHEDULER_SETTINGS.gear;
  try { gear = normalizeGear(raw.gear) || DEFAULT_SCHEDULER_SETTINGS.gear; } catch { gear = DEFAULT_SCHEDULER_SETTINGS.gear; }
  let executorSlots = DEFAULT_SCHEDULER_SETTINGS.executorSlots;
  try { if (raw.executorSlots !== undefined) executorSlots = normalizeExecutorSlots(raw.executorSlots); } catch { executorSlots = DEFAULT_SCHEDULER_SETTINGS.executorSlots; }
  return {
    gear,
    autoClaimAllIdle: raw.autoClaimAllIdle === undefined ? DEFAULT_SCHEDULER_SETTINGS.autoClaimAllIdle : raw.autoClaimAllIdle !== false,
    executorSlots,
  };
}

export function gearProfile(state) {
  return OVERFLOW_GEARS[gearSettings(state).gear] || OVERFLOW_GEARS.paused;
}

/** 所有当前在线、心跳 idle 且无在途任务的 AI 席位（不限 5 分钟），按空闲时长降序稳定排序。 */
export function idleOnlineSeats(state, now = Date.now()) {
  const out = [];
  for (const seat of Object.values(state?.seats || {})) {
    if (!seat || seat.status !== 'idle') continue;
    if (!seatIsOnline(state, seat.seatId, now)) continue;
    if (activeTaskOfSeat(state, seat.seatId)) continue;
    const idleMs = Math.max(0, now - (Date.parse(seat.idleSince || seat.at) || now));
    out.push({ seatId: seat.seatId, idleMs, idleSince: seat.idleSince || seat.at, at: seat.at, status: seat.status });
  }
  return out.sort((a, b) => b.idleMs - a.idleMs || a.seatId.localeCompare(b.seatId));
}
export const TASK_LABEL_TEXT = Object.freeze({
  programming: '编程',
  'non-programming': '非编程',
});
const PROGRAMMING_HINT = /编程|代码|函数|接口|模块|脚本|编译|调试|报错|仓库|提交|驱动开发|前端|后端|数据库|sql|测试用例|单测|构建|部署|重构|修复|bug|code|git\b|api\b|cli\b/i;
export const HEARTBEAT_TTL_MS = 2 * 60 * 1000;
export const DEFAULT_SCOREBOARD = Object.freeze({
  samples: 0,
  successRate: 0.5,
  avgCost: 1,
  avgSpeedMs: 60 * 1000,
});

export const TASK_STATES = Object.freeze({
  TODO: 'todo',
  QUEUED: 'queued',
  CLAIMED: 'claimed',
  RUNNING: 'running',
  STUCK: 'stuck',
  DONE: 'done',
  FAILED: 'failed',
  BLOCKED: 'blocked',
  CANCELLED: 'cancelled',
});
export const ACTIVE_STATES = new Set([TASK_STATES.CLAIMED, TASK_STATES.RUNNING]);
export const TERMINAL_STATES = new Set([
  TASK_STATES.DONE, TASK_STATES.FAILED, TASK_STATES.BLOCKED, TASK_STATES.STUCK, TASK_STATES.CANCELLED,
]);
export const REPORT_STATES = new Set([
  TASK_STATES.RUNNING, TASK_STATES.DONE, TASK_STATES.FAILED, TASK_STATES.BLOCKED, TASK_STATES.STUCK,
]);
const OUTCOME_LABEL = {
  done: '完成', failed: '失败', blocked: '受阻', stuck: '卡住', cancelled: '取消', meeting: '会议',
};
const MAX_TASKS = 200;
const MAX_EXPERIENCES = 100;
const MAX_DECISIONS = 120;
const MAX_ETA_MINUTES = 24 * 60;
export const MAX_OPTIMIZATIONS = 50;
export const RESOLVED_DECISION_KEEP = 20;
export const ISSUE_CATEGORIES = Object.freeze({
  STUCK: 'stuck',
  LOCK_CONFLICT: 'lock-conflict',
  ISSUE: 'issue',
});
const ISSUE_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
// 领活调度日志来源：所有真正领到任务的入口都收敛在 #assignToSeat 记日志（幂等重领不重复记）
export const DISPATCH_CLAIM_MODES = Object.freeze({
  'manual-claim': '手动桥接领活',
  'overflow-route': '溢出规则分配',
  'idle-auto-claim': '空闲主动领活',
  'think-helper': '思考帮手协助派活',
  'auto-think': '慢任务自动思考',
  'size-defer': '大小评估重任务暂缓',
  'rescue-assist': '卡住互助协助派活',
});

/** 卡住互助：自动挑互助席位时要求真探活 okAt 在 2 分钟内（第 3 件席位真探活共用同一 TTL）。 */
export const RESCUE_PROBE_TTL_MS = 2 * 60 * 1000;
export const MAX_PENDING_RESCUES = 100;
// 席位真探活：探活通过结果有效期（2 分钟）与一次性 nonce 挑战回执窗口（60 秒）
export const SEAT_PROBE_TTL_MS = 2 * 60 * 1000;
export const SEAT_PROBE_CHALLENGE_TTL_MS = 60 * 1000;

function probeTsOf(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * 席位真探活健康判定（纯函数，不改席位状态）：
 * - 最近一次探活 status==='failed' 且未超 ttlMs：一票否决 verifiedOnline=false / presenceSource='probe-failed'（即使自报心跳刚更新也不认）；
 * - pending 挑战已超 expiresAt：presenceSource='challenge-timeout'，verifiedOnline=false（由 tick 落盘为 failed/challenge-timeout）；
 * - status==='ok' 且 okAt 在 ttlMs 内：verifiedOnline=true（presenceSource 为 driver-probe 或 challenge-ack，probeSource 记原始来源）；
 * - 其余仅有自报心跳的：presenceSource='self-report-only'（unverified-self-report），绝不把自报心跳冒充真探活通过；心跳也超 TTL 则 offline。
 */
export function seatProbeHealth(seat, now = Date.now(), opts = {}) {
  const ttlMs = Number.isFinite(Number(opts.ttlMs)) && Number(opts.ttlMs) > 0 ? Number(opts.ttlMs) : SEAT_PROBE_TTL_MS;
  const empty = (over) => ({
    verifiedOnline: false, dispatchableVerified: false, state: 'offline', presenceSource: 'unknown',
    probeStatus: null, probeSource: null, probeAgeMs: null, failReason: null,
    lastHeartbeatAt: null, heartbeatAgeMs: null, challenge: null, ...over,
  });
  if (!seat || typeof seat !== 'object') return empty({ reason: 'no-seat' });
  const p = seat.probe && typeof seat.probe === 'object' ? seat.probe : {};
  const hbMs = probeTsOf(seat.at);
  const hbAgeMs = hbMs == null ? null : Math.max(0, now - hbMs);
  const okMs = probeTsOf(p.okAt);
  const probeAgeMs = okMs == null ? null : Math.max(0, now - okMs);
  const failMs = probeTsOf(p.failedAt ?? p.checkedAt);
  const expMs = probeTsOf(p.expiresAt);
  const common = {
    probeStatus: p.status || null,
    probeSource: p.source || null,
    probeAgeMs,
    failReason: p.status === 'failed' ? (p.failReason || 'probe-failed') : null,
    lastHeartbeatAt: seat.at || null,
    heartbeatAgeMs: hbAgeMs,
    challenge: p.status === 'pending' && expMs != null && now < expMs ? { nonce: p.nonce || null, issuedAt: p.issuedAt || null, expiresAt: p.expiresAt } : null,
  };
  if (p.status === 'failed' && (failMs == null || now - failMs <= ttlMs)) {
    return empty({ ...common, state: 'offline', presenceSource: 'probe-failed', reason: p.failReason || 'probe-failed' });
  }
  if (p.status === 'pending' && expMs != null && now >= expMs) {
    return empty({
      ...common, state: 'offline',
      presenceSource: 'probe-failed', failReason: 'challenge-timeout', reason: 'challenge-timeout',
    });
  }
  if (p.status === 'ok' && probeAgeMs != null && probeAgeMs <= ttlMs) {
    const verified = true;
    return empty({
      ...common, verifiedOnline: verified, dispatchableVerified: seat.status === 'idle',
      state: seat.status === 'idle' ? 'verified-idle' : 'verified-busy',
      presenceSource: p.source === 'driver-probe' ? 'driver-probe' : 'challenge-ack', reason: 'probe-ok',
    });
  }
  if (hbAgeMs != null && hbAgeMs <= HEARTBEAT_TTL_MS) {
    return empty({
      ...common, state: 'unverified-self-report', presenceSource: 'self-report-only',
      reason: p.status === 'ok' ? 'probe-stale' : 'self-report-only',
    });
  }
  return empty({ ...common, state: 'offline', presenceSource: hbMs == null ? 'never-seen' : 'heartbeat-stale', reason: 'heartbeat-stale' });
}

/** 本地日期键：每日问题日志按本地日落到 issueLogDir/YYYY-MM-DD.jsonl。 */
export function dayKey(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const iso = (ms) => new Date(ms).toISOString();
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

export class SchedulerError extends Error {
  constructor(message, field = 'root', status = 400, code = 'scheduler-bad-request', details = null) {
    super(message);
    this.name = 'SchedulerError';
    this.field = field;
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

export function normalizeFiles(files) {
  if (!Array.isArray(files)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of files) {
    const f = str(typeof raw === 'string' ? raw : '', 300).replace(/\\/g, '/');
    if (!f || seen.has(f)) continue;
    seen.add(f);
    out.push(f);
    if (out.length >= 20) break;
  }
  return out;
}

export const fileLockKey = (file) => `file:${file}`;
export const taskLockKey = (taskId) => `task:${taskId}`;

export function taskLockKeys(task) {
  return [taskLockKey(task.id), ...normalizeFiles(task.files).map(fileLockKey)];
}

export function findLockConflicts(state, keys, taskId) {
  const conflicts = [];
  for (const key of keys) {
    const lock = state.locks[key];
    if (lock && lock.taskId !== taskId) {
      conflicts.push({
        key,
        ownerTaskId: lock.taskId,
        ownerSeatId: lock.seatId,
        acquiredAt: lock.acquiredAt,
      });
    }
  }
  return conflicts;
}

function acquireLocks(state, task, now) {
  const keys = taskLockKeys(task);
  const conflicts = findLockConflicts(state, keys, task.id);
  if (conflicts.length) return { ok: false, conflicts, keys };
  const at = iso(now);
  for (const key of keys) {
    state.locks[key] = {
      key,
      kind: key.startsWith('task:') ? 'task' : 'file',
      taskId: task.id,
      seatId: task.seatId ?? null,
      acquiredAt: at,
    };
  }
  return { ok: true, conflicts: [], keys };
}

function releaseLocksForTask(state, taskId) {
  const released = [];
  for (const [key, lock] of Object.entries(state.locks)) {
    if (lock?.taskId === taskId) {
      delete state.locks[key];
      released.push(key);
    }
  }
  return released;
}

export function effectiveStats(raw) {
  const attempts = Number(raw?.attempts) || 0;
  const success = Number(raw?.success) || 0;
  const failed = Number(raw?.failed) || 0;
  const stuck = Number(raw?.stuck) || 0;
  const costSamples = Number(raw?.costSamples) || 0;
  const timeSamples = Number(raw?.timeSamples) || 0;
  return {
    samples: attempts,
    attempts,
    success,
    failed,
    stuck,
    successRate: attempts > 0 ? success / attempts : DEFAULT_SCOREBOARD.successRate,
    avgCost: costSamples > 0 ? (Number(raw.totalCost) || 0) / costSamples : DEFAULT_SCOREBOARD.avgCost,
    avgSpeedMs: timeSamples > 0 ? (Number(raw.totalMs) || 0) / timeSamples : DEFAULT_SCOREBOARD.avgSpeedMs,
  };
}

export function scoreOfStats(raw) {
  const s = effectiveStats(raw);
  const costScore = Math.min(1, DEFAULT_SCOREBOARD.avgCost / Math.max(s.avgCost, 0.0001));
  const speedScore = Math.min(1, DEFAULT_SCOREBOARD.avgSpeedMs / Math.max(s.avgSpeedMs, 1000));
  return Number((0.5 * s.successRate + 0.25 * costScore + 0.25 * speedScore).toFixed(4));
}

export function seatIsOnline(state, seatId, now = Date.now()) {
  const seat = state.seats?.[seatId];
  if (!seat) return false;
  const at = Date.parse(seat.at);
  return Number.isFinite(at) && now - at <= HEARTBEAT_TTL_MS;
}

function activeTaskOfSeat(state, seatId) {
  return (state.tasks ?? []).find((t) => t.seatId === seatId && ACTIVE_STATES.has(t.status)) || null;
}

function activeTasksOfSeat(state, seatId) {
  return (state.tasks ?? []).filter((t) => t.seatId === seatId && ACTIVE_STATES.has(t.status));
}

/** 标签归一：支持 programming / non-programming / 编程 / 非编程；非法非空值抛 400。 */
export function normalizeTaskLabel(input) {
  if (input === undefined || input === null || input === '') return null;
  const s = String(input).trim();
  if (s === 'programming' || s === '编程') return 'programming';
  if (s === 'non-programming' || s === '非编程' || s === 'general') return 'non-programming';
  throw new SchedulerError('label 只能是 programming（编程）或 non-programming（非编程）', 'label', 400, 'bad-label');
}

export function classifyTaskLabel(input = {}) {
  const explicit = normalizeTaskLabel(input.label);
  if (explicit) return explicit;
  return PROGRAMMING_HINT.test(`${input.title || ''} ${input.brief || ''}`) ? 'programming' : 'non-programming';
}

export function taskLabelText(label) {
  return TASK_LABEL_TEXT[label] || TASK_LABEL_TEXT['non-programming'];
}

// ---------------------------------------------------------------- 任务大小评估与轻重配比
export const HEAVY_SCORE_THRESHOLD = 50;
export const TASK_SIZE_TEXT = Object.freeze({ light: '轻量', heavy: '重量' });
const HEAVY_WORD_RE = /重构|迁移|全链路|端到端|架构|多模块|压测|全量回归|批量|大型|集成改造|攻坚/;
const LIGHT_WORD_RE = /一句话|单句|只回|只读|查一下|核对|列出|改文案|翻译|格式|最小|简单|快报|汇总成一句/;

/**
 * 派发前大小评估（确定性纯函数，不调外部模型）：
 * 按预计耗时、文件数、说明长度、重/轻关键词与编程标签打分（0~100），≥50 判重量 heavy，否则轻量 light。
 */
export function evaluateTaskSize(input = {}) {
  const etaMinutes = Number.isFinite(Number(input.etaMinutes)) && Number(input.etaMinutes) > 0 ? Number(input.etaMinutes) : 10;
  const files = Array.isArray(input.files) ? input.files : (input.files ? [input.files] : []);
  const fileCount = files.filter(Boolean).length;
  const brief = String(input.brief || '');
  const text = `${input.title || ''} ${brief} ${(Array.isArray(input.tags) ? input.tags : []).join(' ')}`;
  const label = input.label === 'programming' || input.label === 'non-programming' ? input.label : classifyTaskLabel({ label: input.label, title: input.title, brief });
  const factors = [];
  let score = 0;
  if (etaMinutes >= 40) { score += 48; factors.push(`预计 ${etaMinutes} 分钟（长耗时 +48）`); }
  else if (etaMinutes >= 25) { score += 38; factors.push(`预计 ${etaMinutes} 分钟（中高耗时 +38）`); }
  else if (etaMinutes >= 15) { score += 22; factors.push(`预计 ${etaMinutes} 分钟（中等耗时 +22）`); }
  else { score += 8; factors.push(`预计 ${etaMinutes} 分钟（短耗时 +8）`); }
  if (fileCount >= 6) { score += 24; factors.push(`涉及 ${fileCount} 个文件（+24）`); }
  else if (fileCount >= 3) { score += 16; factors.push(`涉及 ${fileCount} 个文件（+16）`); }
  else if (fileCount >= 1) { score += 8; factors.push(`涉及 ${fileCount} 个文件（+8）`); }
  else { factors.push('未指定文件清单（+0）'); }
  if (brief.length >= 1200) { score += 12; factors.push(`说明 ${brief.length} 字（复杂度高 +12）`); }
  else if (brief.length >= 500) { score += 6; factors.push(`说明 ${brief.length} 字（+6）`); }
  if (HEAVY_WORD_RE.test(text)) { score += 16; factors.push('含重构/迁移/全链路/多模块等重任务特征（+16）'); }
  score += label === 'programming' ? 6 : -4;
  factors.push(label === 'programming' ? '编程任务（+6）' : '非编程任务（-4）');
  if (LIGHT_WORD_RE.test(text)) { score -= 16; factors.push('含只读/一句话/核对/最小改动等轻量特征（-16）'); }
  score = Math.max(0, Math.min(100, score));
  const size = score >= HEAVY_SCORE_THRESHOLD ? 'heavy' : 'light';
  return { size, sizeText: TASK_SIZE_TEXT[size], score, threshold: HEAVY_SCORE_THRESHOLD, factors, etaMinutes, fileCount };
}

/** 确保任务对象带 size/sizeText/sizeEval（兼容旧持久化任务懒回填）。 */
export function ensureTaskSize(task, now = Date.now()) {
  if (task.size !== 'light' && task.size !== 'heavy') {
    const ev = evaluateTaskSize(task);
    task.size = ev.size;
    task.sizeText = ev.sizeText;
    task.sizeEval = { score: ev.score, threshold: ev.threshold, factors: ev.factors, etaMinutes: ev.etaMinutes, fileCount: ev.fileCount, evaluatedAt: iso(now) };
  } else if (!task.sizeText) {
    task.sizeText = TASK_SIZE_TEXT[task.size];
  }
  return task;
}

/**
 * 单个空闲执行位的大小配比选任务（纯函数，被真实 tick 与预览接口共用）：
 * 1) 同一席位上一单是重任务且有轻任务可选 → 优先轻任务（不连重）；
 * 2) 批次半数轻量约束：加入本任务后本批须满足 轻量数 ≥ 重任务数，否则尝试本席位后续轻任务候选；
 * 3) 例外防饿死：仅当本批为空、普通执行位当前没有在跑重任务（activeHeavyOutsideBatch=0）且队列无任何轻任务可搭时，放行 1 个重任务（singleHeavy），
 *    本轮后续重任务仍受第 2 条约束不再叠加，保证无轻任务时也不会把多个重任务铺满执行位；
 * 4) 无法派则返回 defer（重任务保留待办原队列位置，不硬塞扎堆）。
 */
export function chooseTaskForSeat({
  freeCandidates = [],
  batch = [],
  lastTaskSize = null,
  hasLightAnywhere = false,
  activeHeavyOutsideBatch = 0,
} = {}) {
  if (!freeCandidates.length) return null;
  const sizeOf = (t) => (t.size === 'light' || t.size === 'heavy' ? t.size : evaluateTaskSize(t).size);
  let pool = freeCandidates;
  if (lastTaskSize === 'heavy') {
    const lightPool = freeCandidates.filter((t) => sizeOf(t) === 'light');
    if (lightPool.length) pool = lightPool;
  }
  const lightCount = (arr) => arr.filter((x) => x.size === 'light').length;
  for (const c of pool) {
    const sz = sizeOf(c);
    if (sz === 'light') return { task: c, size: 'light', singleHeavy: false, reasonNote: lastTaskSize === 'heavy' ? '上一单为重任务，本轮优先派轻任务交替' : null };
    const curLight = lightCount(batch);
    const curHeavy = batch.length - curLight;
    if (curLight >= curHeavy + 1) return { task: c, size: 'heavy', singleHeavy: false, reasonNote: '本批已有足够轻任务搭配（轻量不少于一半）' };
    if (batch.length === 0 && activeHeavyOutsideBatch === 0 && !hasLightAnywhere) {
      return { task: c, size: 'heavy', singleHeavy: true, reasonNote: '当前普通执行位无在跑重任务且队列无轻可搭，放行 1 个重任务兜底防饿死' };
    }
  }
  const heavyCand = freeCandidates.find((t) => sizeOf(t) === 'heavy');
  if (heavyCand) {
    const curLight = lightCount(batch);
    const curHeavy = batch.length - curLight;
    return {
      defer: true,
      candidate: heavyCand,
      reasonCode: activeHeavyOutsideBatch > 0 && batch.length === 0 ? 'active-heavy-unfinished' : batch.length === 0 ? 'heavy-without-light-mix' : 'heavy-exceeds-light-half',
      reason: activeHeavyOutsideBatch > 0 && batch.length === 0
        ? `普通执行位已有 ${activeHeavyOutsideBatch} 个重任务在跑且本轮无轻任务可搭配，重任务暂缓不扎堆`
        : batch.length === 0
          ? '本轮尚无轻任务打底（已有单重兜底或轻任务暂被锁占用），重任务不先扎堆占满执行位'
          : `本批已派轻 ${curLight}/重 ${curHeavy}，再派重任务会使重任务超过半数（违反至少一半轻量）`,
    };
  }
  return null;
}

/** 给定候选与执行位序列模拟一轮轻重配比分配（纯读，不修改传入任务状态），供 planSizeAllocation 预览与单测使用。 */
export function simulateSizeAllocation({ candidates = [], seatIds = [], lastTaskSizeBySeat = {}, isConflictFree = () => true, maxCount = seatIds.length, activeHeavyOutsideBatch = 0 } = {}) {
  const assignments = [];
  const deferredMap = new Map();
  const lockSkipped = [];
  const batch = [];
  for (let si = 0; si < seatIds.length && assignments.length < maxCount; si += 1) {
    const seatId = seatIds[si];
    const freeCandidates = [];
    for (const c of candidates) {
      if (batch.some((b) => b.task === c)) continue;
      if (!isConflictFree(c, seatId)) { lockSkipped.push({ taskId: c.id, seatId }); continue; }
      ensureTaskSize(c);
      freeCandidates.push(c);
    }
    const choice = chooseTaskForSeat({
      freeCandidates,
      batch,
      lastTaskSize: lastTaskSizeBySeat[seatId] || null,
      hasLightAnywhere: candidates.some((t) => ensureTaskSize(t).size === 'light'),
      activeHeavyOutsideBatch,
    });
    if (!choice) continue;
    if (choice.defer) {
      for (const c of freeCandidates.filter((x) => x.size === 'heavy')) {
        if (!deferredMap.has(c.id)) deferredMap.set(c.id, { taskId: c.id, title: c.title, size: 'heavy', sizeText: '重量', reasonCode: choice.reasonCode, reason: choice.reason, seatId });
      }
      continue;
    }
    const t = choice.task;
    for (const c of freeCandidates) {
      if (c.size === 'heavy' && c.id !== t.id && !deferredMap.has(c.id)) {
        deferredMap.set(c.id, { taskId: c.id, title: c.title, size: 'heavy', sizeText: '重量', reasonCode: 'size-balance-pass-over', reason: '本轮轻重配比优先派轻任务穿插（重任务不扎堆/轻量不少于一半），该重任务暂留待办等轻任务搭配', seatId });
      }
    }
    ensureTaskSize(t);
    batch.push({ task: t, size: t.size });
    const light = batch.filter((b) => b.size === 'light').length;
    const heavy = batch.length - light;
    assignments.push({
      taskId: t.id,
      title: t.title,
      seatId,
      size: t.size,
      sizeText: t.sizeText,
      sizeScore: t.sizeEval?.score ?? null,
      singleHeavy: Boolean(choice.singleHeavy),
      reasonNote: choice.reasonNote || null,
      batchMix: { light, heavy, total: batch.length, lightShare: Number(((light / batch.length) * 100).toFixed(1)) },
    });
  }
  const assignedIds = new Set(batch.map((b) => b.task.id));
  const deferred = [...deferredMap.values()].filter((d) => !assignedIds.has(d.taskId));
  return { assignments, deferred, lockSkipped: lockSkipped.slice(0, 50) };
}

/** 计算某溢出任务的路由计划（纯读，不改状态）。返回 { wait:false, seatId, lane, target, reason } 或 { wait:true, reason }。 */
export function planOverflowForTask(state, task, now = Date.now()) {
  const label = task.label || classifyTaskLabel(task);
  const labelText = taskLabelText(label);
  const errorPrefix = task.priority === 'error' ? '实况 error 先接；' : '';
  const prof = gearProfile(state);
  const cfg = gearSettings(state);
  if (label === 'programming') {
    const activeNeon = activeTasksOfSeat(state, OVERFLOW_POLICY.neonSeatId);
    if (activeNeon.length < prof.neonLanes) {
      const usedLanes = new Set(activeNeon.map((t) => Number(t.lane) || null).filter(Boolean));
      let laneNo = 1;
      while (usedLanes.has(laneNo) && laneNo <= prof.neonLanes) laneNo += 1;
      return {
        wait: false,
        label,
        labelText,
        gear: prof.id,
        seatId: OVERFLOW_POLICY.neonSeatId,
        lane: laneNo,
        laneKey: `neon-${laneNo}`,
        target: `${prof.neonTag}（第 ${laneNo}/${prof.neonLanes} 路）`,
        reason: `${errorPrefix}${labelText}任务分流到 ${prof.neonTag}第 ${laneNo} 路（${prof.gearText}）`,
      };
    }
    // S 档专属：neon 六路满后由 astra 补充位接 1 路（暂停期 astraEnabled=false 绝不分给 astra）
    if (prof.astraEnabled) {
      const activeAstra = activeTasksOfSeat(state, OVERFLOW_POLICY.astraSeatId);
      if (activeAstra.length < prof.astraMax) {
        const usedLanes = new Set(activeAstra.map((t) => Number(t.lane) || null).filter(Boolean));
        let laneNo = 1;
        while (usedLanes.has(laneNo) && laneNo <= prof.astraMax) laneNo += 1;
        return {
          wait: false,
          label,
          labelText,
          gear: prof.id,
          seatId: OVERFLOW_POLICY.astraSeatId,
          lane: laneNo,
          laneKey: `astra-${laneNo}`,
          target: `astra 补充位（S 档第 ${laneNo}/${prof.astraMax} 路）`,
          reason: `${errorPrefix}${prof.neonTag}已满，${labelText}任务分流到 astra 第 ${laneNo} 路（恢复 S 档）`,
        };
      }
    }
    // 拉满所有 AI 空闲：编程专用位（暂停期 neon 单路 / S 档 neon+astra）满后，溢给在线空闲 AI 席位（排除 Pirten 专用位 neon/astra 与 muse）
    if (cfg.autoClaimAllIdle) {
      const candidates = idleOnlineSeats(state, now)
        .filter((s) => s.seatId !== OVERFLOW_POLICY.neonSeatId && s.seatId !== OVERFLOW_POLICY.astraSeatId && s.seatId !== OVERFLOW_POLICY.museSeatId);
      if (candidates.length) {
        const pick = candidates[0].seatId;
        return {
          wait: false,
          label,
          labelText,
          gear: prof.id,
          seatId: pick,
          lane: null,
          laneKey: null,
          target: `空闲席位 ${pick}`,
          reason: `${errorPrefix}${prof.neonTag}已满（${activeNeon.length}/${prof.neonLanes}），${labelText}任务溢流拉满空闲席位 ${pick}`,
        };
      }
    }
    return { wait: true, label, labelText, reason: `${errorPrefix}${prof.neonTag}已满（${activeNeon.length}/${prof.neonLanes}）${prof.astraEnabled ? '且 astra 满' : ''}，溢出待办保留排队位置等待空位` };
  }
  const activeMuse = activeTasksOfSeat(state, OVERFLOW_POLICY.museSeatId);
  if (activeMuse.length < OVERFLOW_POLICY.museParallel) {
    const usedLanes = new Set(activeMuse.map((t) => Number(t.lane) || null).filter(Boolean));
    let laneNo = 1;
    while (usedLanes.has(laneNo) && laneNo <= OVERFLOW_POLICY.museParallel) laneNo += 1;
    return {
      wait: false,
      label,
      labelText,
      gear: prof.id,
      seatId: OVERFLOW_POLICY.museSeatId,
      lane: laneNo,
      laneKey: `muse-${laneNo}`,
      target: `Muse 并行（第 ${laneNo}/${OVERFLOW_POLICY.museParallel} 路）`,
      reason: `${errorPrefix}${labelText}任务分流到 Muse 并行第 ${laneNo} 路`,
    };
  }
  // Muse 并行满 → 在线空闲 AI 席位（排除 neon / astra / muse 专用位；按空闲时长降序、seatId 稳定排序）
  const candidates = idleOnlineSeats(state, now)
    .filter((s) => s.seatId !== OVERFLOW_POLICY.neonSeatId && s.seatId !== OVERFLOW_POLICY.museSeatId && s.seatId !== OVERFLOW_POLICY.astraSeatId);
  if (candidates.length) {
    const pick = candidates[0].seatId;
    return {
      wait: false,
      label,
      labelText,
      gear: prof.id,
      seatId: pick,
      lane: null,
      laneKey: null,
      target: `空闲席位 ${pick}`,
      reason: `${errorPrefix}${labelText}任务在 Muse 并行已满后分流到空闲席位 ${pick}`,
    };
  }
  return { wait: true, label, labelText, reason: `${errorPrefix}Muse 并行已满且暂无在线空闲席位，溢出待办保留排队位置` };
}

/** 从实况数据提取 error 溢出待办（驱动探活 ok=false；任务共享 overdue/failed），原终态不改，error 任务作为新溢出待办先接。 */
export function buildLiveErrorItems(driversInput, tasksInput) {
  const drivers = Array.isArray(driversInput) ? driversInput : (driversInput?.drivers || []);
  const tasks = Array.isArray(tasksInput) ? tasksInput : (tasksInput?.tasks || []);
  const items = [];
  for (const d of drivers) {
    const health = d?.card?.runtime?.health;
    const ok = typeof d?.ok === 'boolean' ? d.ok : (health ? Boolean(health.ok) : null);
    if (ok !== false) continue;
    const id = String(d.id || d.agentId || '').trim();
    if (!id) continue;
    items.push({
      externalRef: `live-error:driver:${id}`,
      title: `排查驱动离线：${id}`,
      brief: `实况 error：驱动 ${id} 探活未通过${d.detail ? `（${d.detail}）` : ''}`,
      status: 'todo',
      etaMinutes: 15,
      source: 'live-error',
      isOverflow: true,
      priority: 'error',
      conclusion: '实况 error 原始来源：驱动探活 health.ok=false',
    });
  }
  for (const t of tasks) {
    const st = String(t?.state || t?.status || '');
    const isErr = st === 'failed' || st === 'overdue' || t?.overdue === true;
    if (!isErr) continue;
    const id = String(t.id || '').trim();
    if (!id) continue;
    items.push({
      externalRef: `live-error:task:${id}`,
      title: `排查${st === 'failed' ? '失败' : '超时异常'}：${t.title}`,
      brief: `实况 error 来自任务共享：原执行者 ${t.agentId || '未知'}，原状态 ${st}，预计 ${t.etaMinutes || 10} 分钟；原记录开始于 ${t.startedAt || '未知'}，先接排查或续办，不直接覆盖原记录。`,
      status: 'todo',
      etaMinutes: Math.min(120, Math.max(5, Number(t.etaMinutes) || 15)),
      source: 'live-error',
      isOverflow: true,
      priority: 'error',
      conclusion: `实况 error 原始来源：任务共享 ${id}（${st}）`,
      note: t.finishNote || t.note || '',
    });
  }
  return items;
}

export function overflowSummary(state, now = Date.now()) {
  const prof = gearProfile(state);
  const cfg = gearSettings(state);
  const neonActive = activeTasksOfSeat(state, OVERFLOW_POLICY.neonSeatId);
  const astraActive = activeTasksOfSeat(state, OVERFLOW_POLICY.astraSeatId);
  const museActive = activeTasksOfSeat(state, OVERFLOW_POLICY.museSeatId);
  const lanes = Array.from({ length: prof.neonLanes }, (_, i) => {
    const no = i + 1;
    const t = neonActive.find((x) => Number(x.lane) === no) || null;
    return { lane: `neon-${no}`, no, taskId: t?.id || null, title: t?.title || null };
  });
  const pending = (state.tasks || []).filter((t) => t.status === TASK_STATES.TODO && t.isOverflow);
  return {
    gear: prof.id,
    gearText: prof.gearText,
    autoClaimAllIdle: cfg.autoClaimAllIdle,
    executorSlots: cfg.executorSlots,
    activeExecutors: activeExecutorCount(state),
    gears: Object.values(OVERFLOW_GEARS).map((g) => ({ id: g.id, label: g.label, neonLanes: g.neonLanes, astraEnabled: g.astraEnabled, astraMax: g.astraMax })),
    policy: {
      neonSeatId: OVERFLOW_POLICY.neonSeatId,
      neonLanes: prof.neonLanes,
      astraSeatId: OVERFLOW_POLICY.astraSeatId,
      astraEnabled: prof.astraEnabled,
      astraMax: prof.astraMax,
      museSeatId: OVERFLOW_POLICY.museSeatId,
      museParallel: OVERFLOW_POLICY.museParallel,
      errorFirst: OVERFLOW_POLICY.errorFirst,
      gear: prof.id,
      autoClaimAllIdle: cfg.autoClaimAllIdle,
    },
    neon: {
      label: prof.neonLabel,
      max: prof.neonLanes,
      active: neonActive.length,
      free: Math.max(0, prof.neonLanes - neonActive.length),
      lanes,
    },
    astra: {
      enabled: prof.astraEnabled,
      label: '编程溢出补充位 · astra',
      max: prof.astraMax,
      active: astraActive.length,
      free: prof.astraEnabled ? Math.max(0, prof.astraMax - astraActive.length) : 0,
    },
    muse: {
      label: '非编程分流 · Muse 并行',
      max: OVERFLOW_POLICY.museParallel,
      active: museActive.length,
      free: Math.max(0, OVERFLOW_POLICY.museParallel - museActive.length),
    },
    pendingOverflow: pending.length,
    pendingError: pending.filter((t) => t.priority === 'error').length,
    lastAssigned: Array.isArray(state.lastOverflow?.assigned) ? clone(state.lastOverflow.assigned) : [],
    lastAt: state.lastOverflow?.at || null,
  };
}

export function idleMsOfSeat(state, seatId, now = Date.now()) {
  const seat = state.seats?.[seatId];
  if (!seat || !seatIsOnline(state, seatId, now)) return 0;
  if (activeTaskOfSeat(state, seatId)) return 0;
  const since = Date.parse(seat.idleSince || seat.at);
  return Number.isFinite(since) ? Math.max(0, now - since) : 0;
}

export function idleSeats(state, now = Date.now()) {
  const out = [];
  for (const seat of Object.values(state.seats ?? {})) {
    const idleMs = idleMsOfSeat(state, seat.seatId, now);
    if (idleMs >= IDLE_CLAIM_MS) {
      out.push({
        seatId: seat.seatId,
        idleMs,
        idleSince: seat.idleSince || seat.at,
        at: seat.at,
        status: seat.status,
      });
    }
  }
  return out.sort((a, b) => b.idleMs - a.idleMs || a.seatId.localeCompare(b.seatId));
}


// ---------------------------------------------------------------- 席位健康预测 / 成本路由 / 手机通知（复用记分牌+心跳，补滚动历史）
export const SEAT_HISTORY_KEEP = 50;
export const MOBILE_NOTIFICATION_KEEP = 200;
const FREE_SEAT_RE = /doubao|workbuddy|qianwen|千问|豆包/i;
const PAID_SEAT_RE = /neon|astra|gemini|猫猫|dsh|muse|gpt|claude|deepseek/i;

function seatHistoryOf(state, seatId) {
  state.seatHistory = state.seatHistory && typeof state.seatHistory === 'object' ? state.seatHistory : {};
  const h = state.seatHistory[seatId] ??= { heartbeats: [], outcomes: [] };
  if (!Array.isArray(h.heartbeats)) h.heartbeats = [];
  if (!Array.isArray(h.outcomes)) h.outcomes = [];
  return h;
}
export function recordSeatHeartbeat(state, seatId, now = Date.now()) {
  if (!seatId) return;
  const h = seatHistoryOf(state, seatId);
  if (h.heartbeats.at(-1) !== now) h.heartbeats.push(now);
  if (h.heartbeats.length > SEAT_HISTORY_KEEP) h.heartbeats.splice(0, h.heartbeats.length - SEAT_HISTORY_KEEP);
}
export function recordSeatOutcome(state, seatId, status, now = Date.now()) {
  if (!seatId || !status) return;
  const h = seatHistoryOf(state, seatId);
  h.outcomes.push({ at: iso(now), status });
  if (h.outcomes.length > SEAT_HISTORY_KEEP) h.outcomes.splice(0, h.outcomes.length - SEAT_HISTORY_KEEP);
}

/** 席位健康预测（纯函数）：心跳间隔超 TTL 占比 + 最近心跳新鲜度 + 记分牌失败/卡住率 + 近期结果坏率 → 风险分/等级/可用性。 */
export function forecastSeatHealth(state, seatId, now = Date.now()) {
  const stats = effectiveStats(state?.scoreboard?.[seatId]);
  const hist = state?.seatHistory?.[seatId] || { heartbeats: [], outcomes: [] };
  const beats = (Array.isArray(hist.heartbeats) ? hist.heartbeats : []).filter(Number.isFinite).sort((a, b) => a - b);
  const gaps = beats.slice(1).map((t, i) => t - beats[i]);
  const gapBadShare = gaps.length ? gaps.filter((g) => g > HEARTBEAT_TTL_MS).length / gaps.length : 0;
  const seat = state?.seats?.[seatId] || null;
  const lastAt = seat ? Date.parse(seat.at) : (beats.at(-1) ?? NaN);
  const ageMs = Number.isFinite(lastAt) ? Math.max(0, now - lastAt) : null;
  const online = ageMs !== null && ageMs <= HEARTBEAT_TTL_MS;
  const badRate = stats.attempts > 0 ? (stats.failed + stats.stuck) / stats.attempts : 0;
  const recent = (Array.isArray(hist.outcomes) ? hist.outcomes : []).slice(-10);
  const recentBadRate = recent.length
    ? recent.filter((o) => ['failed', 'blocked', 'stuck', 'cancelled'].includes(o.status)).length / recent.length : 0;
  const factors = [];
  let risk = 0;
  risk += badRate * (stats.attempts >= 3 ? 45 : 20);
  if (stats.attempts) factors.push(`记分牌 ${stats.attempts} 单失败/卡住率 ${Math.round(badRate * 100)}%`);
  risk += recentBadRate * 25;
  if (recent.length) factors.push(`近期 ${recent.length} 单坏率 ${Math.round(recentBadRate * 100)}%`);
  risk += gapBadShare * 20;
  if (gaps.length) factors.push(`心跳间隔超 ${Math.round(HEARTBEAT_TTL_MS / 1000)}s 占比 ${Math.round(gapBadShare * 100)}%（${gaps.length} 个间隔）`);
  if (ageMs === null) { risk += 15; factors.push('无心跳记录'); }
  else if (!online) { risk += 40; factors.push(`最后心跳 ${Math.round(ageMs / 1000)}s 前，已离线`); }
  else if (ageMs > HEARTBEAT_TTL_MS / 2) { risk += 10; factors.push(`最后心跳 ${Math.round(ageMs / 1000)}s 前，接近 TTL`); }
  risk = Math.round(Math.max(0, Math.min(100, risk)));
  const enough = stats.attempts >= 3 || beats.length >= 3 || recent.length >= 3;
  const level = !enough && online ? 'unknown' : risk >= 60 ? 'high' : risk >= 35 ? 'medium' : 'low';
  return {
    seatId, online, ageMs, risk, level,
    levelText: { low: '低风险', medium: '中风险', high: '高风险', unknown: '样本不足' }[level],
    availability: Number((1 - risk / 100).toFixed(2)),
    attempts: stats.attempts, successRate: Number(stats.successRate.toFixed(3)),
    badRate: Number(badRate.toFixed(3)), recentBadRate: Number(recentBadRate.toFixed(3)),
    heartbeatSamples: beats.length, gapBadShare: Number(gapBadShare.toFixed(3)),
    factors,
  };
}
export function healthForecastView(state, now = Date.now()) {
  const ids = [...new Set([...Object.keys(state?.seats || {}), ...Object.keys(state?.scoreboard || {}), ...Object.keys(state?.seatHistory || {})])].sort();
  const seats = ids.map((id) => forecastSeatHealth(state, id, now))
    .sort((a, b) => b.risk - a.risk || a.seatId.localeCompare(b.seatId));
  return { at: iso(now), heartbeatTtlMs: HEARTBEAT_TTL_MS, seats,
    summary: { total: seats.length, high: seats.filter((s) => s.level === 'high').length,
      medium: seats.filter((s) => s.level === 'medium').length, unknown: seats.filter((s) => s.level === 'unknown').length } };
}

/** 席位成本档位：记分牌实测 avgCost 优先（有样本），无样本按已知席位名（豆包/WorkBuddy/千问免费，neon/astra/Gemini/DSH/Muse 付费），其余 unknown。 */
export function seatCostTier(state, seatId) {
  const raw = state?.scoreboard?.[seatId];
  const stats = effectiveStats(raw);
  if ((Number(raw?.costSamples) || 0) > 0) {
    return { tier: stats.avgCost <= 0.001 ? 'free' : 'paid', avgCost: Number(stats.avgCost.toFixed(4)), source: 'scoreboard' };
  }
  if (FREE_SEAT_RE.test(seatId)) return { tier: 'free', avgCost: 0, source: 'known-seat' };
  if (PAID_SEAT_RE.test(seatId)) return { tier: 'paid', avgCost: null, source: 'known-seat' };
  return { tier: 'unknown', avgCost: null, source: 'unknown' };
}
const TIER_RANK_LIGHT = { free: 0, unknown: 1, paid: 2 };
const TIER_RANK_HEAVY = { paid: 0, unknown: 1, free: 2 };

/** 成本路由预览（纯读）：轻任务免费优先、重任务付费优先、赶时间（error/urgent）按记分牌分优先；高风险席位有替代时避让，免费全忙/无付费时兜底不饿死。 */
export function costRoutePreview(state, task = {}, now = Date.now()) {
  const size = task.size === 'light' || task.size === 'heavy' ? task.size : evaluateTaskSize(task).size;
  const urgent = task.priority === 'error' || task.priority === 'high'
    || (Array.isArray(task.tags) && task.tags.some((t) => /urgent|赶时间|加急/i.test(String(t))));
  const idleIds = new Set(idleOnlineSeats(state, now).map((s) => s.seatId));
  const ids = [...new Set([...Object.keys(state?.seats || {}), ...Object.keys(state?.scoreboard || {})])].sort();
  const rows = ids.map((seatId) => {
    const f = forecastSeatHealth(state, seatId, now);
    const c = seatCostTier(state, seatId);
    const busy = Boolean(activeTaskOfSeat(state, seatId));
    const eligible = idleIds.has(seatId) && !busy;
    return { seatId, tier: c.tier, avgCost: c.avgCost, tierSource: c.source,
      risk: f.risk, level: f.level, online: f.online, busy, eligible,
      score: scoreOfStats(state?.scoreboard?.[seatId]),
      reason: !f.online ? '离线' : busy ? '忙碌' : !eligible ? '非空闲' : f.level === 'high' ? '高风险，有替代时避让' : '可接' };
  });
  const pool = rows.filter((r) => r.eligible);
  const safe = pool.filter((r) => r.level !== 'high');
  const use = safe.length ? safe : pool;
  const tierRank = size === 'heavy' ? TIER_RANK_HEAVY : TIER_RANK_LIGHT;
  const ranked = [...use].sort((a, b) => urgent
    ? b.score - a.score || a.risk - b.risk
    : tierRank[a.tier] - tierRank[b.tier] || b.score - a.score || a.risk - b.risk);
  const rec = ranked[0] || null;
  let fallback = null;
  if (rec && !safe.length && pool.length) fallback = '仅剩高风险席位，兜底派发防饿死';
  else if (rec && size === 'light' && rec.tier === 'paid') fallback = '免费席位全忙/离线，轻任务兜底走付费';
  else if (rec && size === 'heavy' && rec.tier === 'free') fallback = '付费席位全忙/离线，重任务兜底走免费';
  return { taskId: task.id || null, title: task.title || null, size, sizeText: TASK_SIZE_TEXT[size], urgent,
    recommendedSeatId: rec?.seatId || null,
    reason: rec ? (urgent ? `赶时间按记分牌分优先：${rec.seatId}` : `${size === 'heavy' ? '重任务付费优先' : '轻任务免费优先'}：${rec.seatId}（${rec.tier}）`) : '无空闲在线席位',
    fallback, candidates: rows };
}

/** 手机通知入队（只本机队列，不外发）：任务完成/失败/卡住/待点头。 */
export function pushMobileNotification(state, { kind, title, detail = '', taskId = null, seatId = null } = {}, now = Date.now()) {
  state.mobileNotifications = Array.isArray(state.mobileNotifications) ? state.mobileNotifications : [];
  const n = { id: `n-${++state.seq}`, kind: str(kind, 40) || 'info', title: str(title, 240),
    detail: str(detail, 500), taskId, seatId, at: iso(now), atMs: now };
  state.mobileNotifications.push(n);
  if (state.mobileNotifications.length > MOBILE_NOTIFICATION_KEEP) {
    state.mobileNotifications.splice(0, state.mobileNotifications.length - MOBILE_NOTIFICATION_KEEP);
  }
  return n;
}
export function mobileNotificationsSince(state, sinceRaw, now = Date.now()) {
  let sinceMs = 0;
  if (sinceRaw !== undefined && sinceRaw !== null && sinceRaw !== '') {
    sinceMs = /^\d+$/.test(String(sinceRaw).trim()) ? Number(sinceRaw) : Date.parse(String(sinceRaw));
    if (!Number.isFinite(sinceMs) || sinceMs < 0) throw new SchedulerError('since 须为 epoch ms 或 ISO 时间', 'since', 400, 'bad-since');
  }
  const all = Array.isArray(state?.mobileNotifications) ? state.mobileNotifications : [];
  const items = all.filter((n) => (Number(n.atMs) || Date.parse(n.at) || 0) > sinceMs).map(clone);
  return { at: iso(now), sinceMs, count: items.length, latestMs: all.length ? (Number(all.at(-1).atMs) || sinceMs) : sinceMs, items };
}

/** 按记分牌给在线席位打分排序；缺数据的席位用默认值，不是零分。 */
export function rankSeats(state, now = Date.now(), { idleOnly = false } = {}) {
  const rows = [];
  for (const seatId of Object.keys(state.seats ?? {})) {
    if (!seatIsOnline(state, seatId, now)) continue;
    const idleMs = idleMsOfSeat(state, seatId, now);
    if (idleOnly && idleMs < IDLE_CLAIM_MS) continue;
    const score = scoreOfStats(state.scoreboard?.[seatId]);
    const forecast = forecastSeatHealth(state, seatId, now);
    rows.push({
      seatId, score, forecast,
      adjustedScore: Number((score * (1 - forecast.risk / 250)).toFixed(4)),
      stats: effectiveStats(state.scoreboard?.[seatId]),
      idleMs,
    });
  }
  return rows.sort((a, b) => b.adjustedScore - a.adjustedScore || b.idleMs - a.idleMs || a.seatId.localeCompare(b.seatId));
}

export function suggestSeat(state, now = Date.now()) {
  const pick = (rows) => rows.find((r) => r.forecast?.level !== 'high') || rows[0] || null;
  const idle = rankSeats(state, now, { idleOnly: true });
  if (idle.length) return pick(idle);
  return pick(rankSeats(state, now));
}

export const THINK_KIND_TEXT = Object.freeze({
  'slow-progress': '解决慢（超预计未完成）',
  'no-reply': '久未回复（超时未报进展）',
});

/**
 * 慢任务思考分析（确定性纯函数，不调外部模型、可单测）：
 * 根据是否回复、席位心跳是否在线、已跑/预计比例、持锁情况、历史成功率与经验库技巧，
 * 产出「原因 causes + 解决方式 solutions + 是否确定 certain」。不确定项交由调用方执行找帮手。
 */
export function analyzeTaskThought({
  task,
  kind,
  now,
  seatOnline,
  seatLastAt,
  lockKeys = [],
  experienceTips = [],
  certain,
  noReplyThinkMs = NO_REPLY_THINK_MS,
} = {}) {
  const ref = Date.parse(task.claimedAt || task.startedAt || task.createdAt || '');
  const lastReplyMs = Date.parse(task.lastReportAt || task.claimedAt || task.startedAt || task.createdAt || '');
  const elapsedMin = Number.isFinite(ref) ? Math.max(0, (now - ref) / 60000) : 0;
  const silentMin = Number.isFinite(lastReplyMs) ? Math.max(0, (now - lastReplyMs) / 60000) : 0;
  const hbAgoSec = Date.parse(seatLastAt || '') ? Math.max(0, Math.round((now - Date.parse(seatLastAt)) / 1000)) : null;
  const etaMin = Number(task.etaMinutes) || 0;
  const pct = etaMin > 0 ? Math.round((elapsedMin / etaMin) * 100) : null;
  const kindText = THINK_KIND_TEXT[kind] || kind;

  const causes = [];
  if (kind === 'no-reply') {
    causes.push(`久未回复：距上次汇报/进展更新已 ${silentMin.toFixed(1)} 分钟（阈值 ${Math.round(noReplyThinkMs / 60000)} 分钟）`);
  }
  if (!seatOnline) {
    causes.push(`执行席位 ${task.seatId || '未知'} 心跳失联/离线（最后心跳 ${hbAgoSec === null ? '无记录' : `${hbAgoSec} 秒前`}，超 ${Math.round(HEARTBEAT_TTL_MS / 1000)} 秒 TTL 判离线）`);
  } else {
    causes.push(`执行席位 ${task.seatId || '未知'} 仍在线（${hbAgoSec} 秒前有心跳），但未在预期内闭环交付`);
  }
  if (pct !== null) {
    causes.push(`已运行 ${elapsedMin.toFixed(1)} 分钟 / 预计 ${etaMin} 分钟（达预计 ${pct}%，150% 卡住回收线为 ${Math.round(etaMin * STUCK_FACTOR * 10) / 10} 分钟）`);
  }
  if (task.progress && String(task.progress).trim()) {
    causes.push(`最近一次进展自述：「${String(task.progress).trim().slice(0, 80)}」${kind === 'slow-progress' && certain ? '——有在推进迹象，原因偏步骤耗时超预期' : '——该进展后无新回复，卡点原因不确定'}`);
  } else {
    causes.push('自领取以来从未上报 progress 进展明细，无法确认具体卡在哪一步');
  }
  if (lockKeys.length) causes.push(`当前仍占用 ${lockKeys.length} 把任务/文件锁（${lockKeys.slice(0, 3).join('、')}），原文件写锁尚未释放`);

  const solutions = [];
  for (const tip of (experienceTips || []).slice(0, 2)) {
    solutions.push(`按经验库技巧处置 [${tip.tier}][${tip.domain}]：${tip.tip}`);
  }
  if (!certain) {
    if (!seatOnline) {
      solutions.push('处置建议：优先派在线空闲普通席位接管排查/接手剩余工作，同时标记原席位离线异常，避免死等');
    } else {
      solutions.push('处置建议：派在线空闲席位并行复核卡点并协助排查（不抢原任务文件写锁），原席位继续保留现场');
    }
  } else {
    solutions.push('处置建议：原因偏明确（在线且有近期进展），先不另派帮手；要求原席位给出剩余步骤 ETA、收窄本轮交付范围按经验技巧先交可用版');
  }
  solutions.push('若超预计 150% 仍未完成，沿用既有卡住规则自动标 stuck、释放全部锁并转互助卡片');

  return {
    kind,
    kindText,
    certain: Boolean(certain),
    confidence: certain ? 'high' : 'low',
    causes: causes.slice(0, 5),
    solutions: solutions.slice(0, 5),
    experienceIds: (experienceTips || []).slice(0, 2).map((t) => t.id),
  };
}

export function taskView(task, now = Date.now()) {
  const started = Date.parse(task.claimedAt || task.startedAt || '');
  const ended = task.finishedAt ? Date.parse(task.finishedAt) : now;
  const elapsedMs = Number.isFinite(started) ? Math.max(0, ended - started) : null;
  const etaMs = (Number(task.etaMinutes) || 0) * 60000;
  const label = task.label || classifyTaskLabel(task);
  const heartbeatAt = task.heartbeatAt || task.lastReportAt || null;
  const enqueuedAt = task.enqueuedAt || task.queuedAt || task.createdAt || null;
  const blockedAt = task.blockedAt || task.stuckAt || (['stuck', 'blocked', 'failed'].includes(task.status) ? task.finishedAt : null) || null;
  const doneAt = task.doneAt || (task.status === TASK_STATES.DONE ? task.finishedAt : null) || null;
  const updatedAt = task.updatedAt || null;
  const toMsOrNull = (v) => { if (!v) return null; const n = Date.parse(v); return Number.isFinite(n) ? n : null; };
  const stuckEval = evaluateStuckRescue(task, now);
  const msMap = { createdAt: toMsOrNull(task.createdAt), enqueuedAt: toMsOrNull(enqueuedAt), claimedAt: toMsOrNull(task.claimedAt),
    startedAt: toMsOrNull(task.startedAt), heartbeatAt: toMsOrNull(heartbeatAt), updatedAt: toMsOrNull(updatedAt),
    blockedAt: toMsOrNull(blockedAt), finishedAt: toMsOrNull(task.finishedAt), doneAt: toMsOrNull(doneAt) };
  const isoMap = { createdAt: task.createdAt || null, enqueuedAt, claimedAt: task.claimedAt || null, startedAt: task.startedAt || null,
    heartbeatAt, updatedAt, blockedAt, finishedAt: task.finishedAt || null, doneAt };
  return {
    ...clone(task),
    label,
    labelText: taskLabelText(label),
    isOverflow: Boolean(task.isOverflow),
    priority: task.priority || null,
    lane: task.lane ?? null,
    files: normalizeFiles(task.files),
    enqueuedAt,
    heartbeatAt,
    blockedAt,
    doneAt,
    ...Object.fromEntries(Object.entries(msMap).map(([k, v]) => [`${k}Ms`, v])),
    iso: isoMap,
    elapsedMs,
    stuckSinceMs: stuckEval.action === 'stuck' ? stuckEval.stuckSinceMs : null,
    stuckDurationMs: stuckEval.action === 'stuck' ? stuckEval.stuckDurationMs : 0,
    overdueByMs: stuckEval.action === 'stuck' ? stuckEval.overdueByMs : (etaMs > 0 && elapsedMs != null ? Math.max(0, elapsedMs - Math.round(etaMs * STUCK_FACTOR)) : 0),
    overdueRatio: elapsedMs != null && etaMs > 0 ? Number((elapsedMs / etaMs).toFixed(2)) : null,
  };
}

/** 四栏有序队列的展示名与排序规则（FIFO：先进入队列的排前面，第 1 位最先被处理）。 */
const QUEUE_LABELS = Object.freeze({
  todo: '待办',
  doing: '进行中',
  stuck: '卡住',
  conflicts: '冲突排队',
});
const QUEUE_COLUMN_STATUSES = Object.freeze({
  todo: [TASK_STATES.TODO],
  doing: [TASK_STATES.CLAIMED, TASK_STATES.RUNNING],
  stuck: [TASK_STATES.STUCK, TASK_STATES.BLOCKED, TASK_STATES.FAILED],
  conflicts: [TASK_STATES.QUEUED],
});
const QUEUE_SORTERS = Object.freeze({
  // 实况 error（priority === 'error'）先接排最前，同级内按 FIFO
  todo: (a, b) => (Number(b.priority === 'error') - Number(a.priority === 'error')) || (Date.parse(a.createdAt) - Date.parse(b.createdAt)),
  doing: (a, b) => Date.parse(a.claimedAt || a.startedAt || a.createdAt) - Date.parse(b.claimedAt || b.startedAt || b.createdAt),
  stuck: (a, b) => Date.parse(a.stuckAt || a.finishedAt || a.updatedAt || '') - Date.parse(b.stuckAt || b.finishedAt || b.updatedAt || ''),
  conflicts: (a, b) => Date.parse(a.queuedAt || a.createdAt) - Date.parse(b.queuedAt || b.createdAt),
});

/** 队列槽位：第几位、前面几条，文案带位置。 */
export function queueSlot(column, position, ahead, total) {
  const label = QUEUE_LABELS[column] || column;
  return {
    column,
    label,
    position,
    ahead,
    total,
    text: `${label}第 ${position} 位，前面 ${ahead} 条`,
  };
}

function queuedTasks(state, column) {
  const statuses = QUEUE_COLUMN_STATUSES[column] || [];
  const sorter = QUEUE_SORTERS[column] || (() => 0);
  return (state.tasks ?? []).filter((t) => statuses.includes(t.status)).sort(sorter);
}

function slotOfTask(state, task, column) {
  const list = queuedTasks(state, column);
  const idx = list.findIndex((t) => t.id === task.id);
  if (idx < 0) return null;
  return queueSlot(column, idx + 1, idx, list.length);
}

function withQueue(view, slot) {
  if (!slot) return view;
  return {
    ...view,
    queueColumn: slot.column,
    queuePosition: slot.position,
    queueAhead: slot.ahead,
    queueTotal: slot.total,
    queueText: slot.text,
  };
}

const LEFT_QUEUE = Object.freeze({ column: null, label: '', position: null, ahead: null, total: 0, left: true, text: '已离队，不在四栏队列中' });

function emptyState() {
  return {
    version: 1,
    seq: 0,
    seats: {},
    tasks: [],
    locks: {},
    scoreboard: {},
    seatHistory: {},
    mobileNotifications: [],
    decisions: [],
    experiences: [],
    thoughts: [],
    pendingMeetingRequests: [],
    lastTick: null,
    optimizations: [],
    suppressedOptimizations: {},
    inspections: {},
    lastSkipIssueKeys: [],
    sizeDeferLogged: {},
    pendingRescues: [],
    settings: { gear: DEFAULT_SCHEDULER_SETTINGS.gear, autoClaimAllIdle: DEFAULT_SCHEDULER_SETTINGS.autoClaimAllIdle, executorSlots: DEFAULT_SCHEDULER_SETTINGS.executorSlots, autoRescueDispatch: false },
  };
}

const parseTimeOr = (v, fallback) => {
  const ms = Date.parse(String(v ?? ''));
  return Number.isFinite(ms) ? ms : fallback;
};

function addDecision(state, { kind, title, detail, taskId = null, suggestedAction = 'meeting' }, now, maxDecisions = MAX_DECISIONS) {
  const dup = state.decisions.find((d) => d.status === 'open' && d.kind === kind && (taskId ? d.taskId === taskId : true));
  if (dup) {
    dup.detail = detail;
    dup.updatedAt = iso(now);
    return { decision: dup, created: false };
  }
  const decision = {
    id: `d-${++state.seq}`,
    kind,
    title: str(title, 240),
    detail: str(detail, 1000),
    taskId,
    suggestedAction,
    createdAt: iso(now),
    updatedAt: iso(now),
    status: 'open',
    resolvedAt: null,
    resolution: null,
  };
  state.decisions.unshift(decision);
  if (kind !== 'stuck') pushMobileNotification(state, { kind: 'decision', title: `待点头：${decision.title}`, detail: decision.detail, taskId }, now);
  if (state.decisions.length > maxDecisions) {
    const resolved = state.decisions.filter((d) => d.status !== 'open');
    while (state.decisions.length > maxDecisions && resolved.length) {
      const victim = resolved.pop();
      const idx = state.decisions.indexOf(victim);
      if (idx >= 0) state.decisions.splice(idx, 1);
    }
  }
  return { decision, created: true };
}

function resolveDecisionsForTask(state, taskId, resolution, now) {
  const resolved = [];
  for (const d of state.decisions) {
    if (d.status === 'open' && d.taskId === taskId) {
      d.status = 'resolved';
      d.resolvedAt = iso(now);
      d.resolution = resolution;
      resolved.push(d);
    }
  }
  return resolved;
}

function updateScoreboard(state, task, now) {
  const sid = task.seatId;
  if (!sid) return null;
  const sb = state.scoreboard[sid] ??= {
    attempts: 0, success: 0, failed: 0, stuck: 0,
    costSamples: 0, totalCost: 0, timeSamples: 0, totalMs: 0,
  };
  if (task.scoredOutcome === task.status) return sb;
  const prev = task.scoredOutcome || null;
  if (prev) {
    // 卡住后迟到补报完成/失败：只调整结果分类，不重复计次数
    if (prev === 'stuck') sb.stuck = Math.max(0, sb.stuck - 1);
    else if (prev === 'done') sb.success = Math.max(0, sb.success - 1);
    else sb.failed = Math.max(0, sb.failed - 1);
  } else {
    sb.attempts += 1;
  }
  if (task.status === 'done') sb.success += 1;
  else if (task.status === 'stuck') sb.stuck += 1;
  else if (task.status === 'failed' || task.status === 'blocked' || task.status === 'cancelled') sb.failed += 1;
  task.scoredOutcome = task.status;
  recordSeatOutcome(state, sid, task.status, now);
  const cost = Number(task.cost);
  if (!task.costScored && Number.isFinite(cost) && cost >= 0) {
    task.costScored = true;
    sb.costSamples += 1;
    sb.totalCost += cost;
  }
  const start = Date.parse(task.claimedAt || task.startedAt || task.createdAt || '');
  const end = Date.parse(task.finishedAt || iso(now));
  if (!task.timeScored && Number.isFinite(start) && Number.isFinite(end) && end >= start) {
    task.timeScored = true;
    sb.timeSamples += 1;
    sb.totalMs += end - start;
  }
  return sb;
}

function addExperience(state, task, now, maxExperiences = MAX_EXPERIENCES) {
  const outcome = task.status;
  const exp = {
    id: `e-${++state.seq}`,
    taskId: task.id,
    seatId: task.seatId || null,
    outcome,
    title: `${OUTCOME_LABEL[outcome] || outcome}：${task.title}`,
    detail: task.conclusion || task.note || (outcome === 'done' ? '任务完成，未填写结论' : '任务未完成，未填写原因'),
    at: iso(now),
  };
  state.experiences.unshift(exp);
  if (state.experiences.length > maxExperiences) state.experiences.length = maxExperiences;
  return exp;
}

function promoteQueued(state, now) {
  const queued = state.tasks
    .filter((t) => t.status === TASK_STATES.QUEUED)
    .sort((a, b) => Date.parse(a.queuedAt || a.createdAt) - Date.parse(b.queuedAt || b.createdAt));
  const promoted = [];
  for (const task of queued) {
    const conflicts = findLockConflicts(state, taskLockKeys(task), task.id);
    if (conflicts.length) {
      task.waitingFor = conflicts[0];
      continue;
    }
    task.status = TASK_STATES.TODO;
    task.queuedAt = null;
    task.waitingFor = null;
    task.updatedAt = iso(now);
    resolveDecisionsForTask(state, task.id, '冲突解除，任务自动出队', now);
    promoted.push(task.id);
  }
  return promoted;
}

function evaluateSplit(state, now) {
  const pending = state.tasks.filter((t) => t.status === TASK_STATES.TODO || t.status === TASK_STATES.QUEUED).length;
  const open = state.decisions.find((d) => d.status === 'open' && d.kind === 'split');
  if (pending > SPLIT_PENDING_THRESHOLD) {
    const res = addDecision(state, {
      kind: 'split',
      title: `待办 ${pending} 条超过 ${SPLIT_PENDING_THRESHOLD} 条，请拆分或请示`,
      detail: `当前待办（含冲突排队）${pending} 条，超过 ${SPLIT_PENDING_THRESHOLD} 条阈值；建议拆分子任务、分批派发，或向上请示优先级。`,
      suggestedAction: 'dispatch',
    }, now);
    return { changed: res.created, created: res.created, decision: res.decision, pending };
  }
  if (open) {
    open.status = 'resolved';
    open.resolvedAt = iso(now);
    open.resolution = `待办回落到 ${pending} 条，无需拆分`;
    return { changed: true, created: false, decision: open, pending };
  }
  return { changed: false, created: false, decision: null, pending };
}

/**
 * 安全小优化白名单：只做纯清理/归位，不改任务语义、不动待办与进行中任务。
 * find 返回 candidate（含 signature/detail 与 apply 所需快照），apply 返回 { before, after } 供留痕与回滚。
 */
const SAFE_OPTIMIZATIONS = [
  {
    id: 'orphan-locks',
    title: '释放无主锁',
    description: '释放指向不存在或已结束任务的锁（只释放锁，不改任务状态）',
    find(state) {
      const removed = {};
      for (const [key, lock] of Object.entries(state.locks ?? {})) {
        const owner = (state.tasks ?? []).find((t) => t.id === lock?.taskId);
        if (!owner || !ACTIVE_STATES.has(owner.status)) removed[key] = clone(lock);
      }
      const keys = Object.keys(removed).sort();
      if (!keys.length) return null;
      return {
        signature: `orphan-locks:${keys.join(',')}`,
        keys,
        locks: removed,
        detail: `释放 ${keys.length} 把无主锁：${keys.join('、')}`,
      };
    },
    apply(state, cand) {
      for (const key of cand.keys) delete state.locks[key];
      return {
        before: { locks: clone(cand.locks) },
        after: { removedKeys: cand.keys.slice() },
      };
    },
    rollback(state, record) {
      const restored = [];
      const skipped = [];
      for (const [key, lock] of Object.entries(record.before?.locks || {})) {
        if (state.locks[key]) { skipped.push(key); continue; }
        state.locks[key] = clone(lock);
        restored.push(key);
      }
      return { restored, skipped };
    },
  },
  {
    id: 'seat-state-repair',
    title: '修正席位状态',
    description: '席位标记忙但无在途任务、或 currentTaskId 指向已结束任务时归位为空闲',
    find(state) {
      const prev = {};
      for (const [seatId, seat] of Object.entries(state.seats ?? {})) {
        if (!seat) continue;
        const curId = seat.currentTaskId || null;
        const curTask = curId ? (state.tasks ?? []).find((t) => t.id === curId) : null;
        const staleCurrent = Boolean(curId) && (!curTask || !ACTIVE_STATES.has(curTask.status));
        const busyWithoutTask = seat.status === 'busy' && !curId;
        if (!staleCurrent && !busyWithoutTask) continue;
        prev[seatId] = clone(seat);
      }
      const ids = Object.keys(prev).sort();
      if (!ids.length) return null;
      const parts = ids.map((sid) => `${sid}${prev[sid].currentTaskId ? `（清理失效任务 ${prev[sid].currentTaskId}）` : '（忙但无在途任务）'}`);
      return {
        signature: `seat-state-repair:${ids.map((sid) => `${sid}:${prev[sid].status}:${prev[sid].currentTaskId || ''}`).join('|')}`,
        seatIds: ids,
        beforeSeats: prev,
        detail: `修正 ${ids.length} 个席位状态：${parts.join('、')}，归位为空闲`,
      };
    },
    apply(state, cand, now) {
      for (const sid of cand.seatIds) {
        const seat = state.seats[sid];
        if (!seat) continue;
        seat.currentTaskId = null;
        if (seat.status === 'busy' || !seat.status) seat.status = 'idle';
        if (seat.status === 'idle' && !seat.idleSince) seat.idleSince = iso(now);
      }
      return {
        before: { seats: clone(cand.beforeSeats) },
        after: { seats: Object.fromEntries(cand.seatIds.map((sid) => [sid, clone(state.seats[sid])])) },
      };
    },
    rollback(state, record) {
      const restored = [];
      for (const [sid, seat] of Object.entries(record.before?.seats || {})) {
        state.seats[sid] = clone(seat);
        restored.push(sid);
      }
      return { restored };
    },
  },
  {
    id: 'resolved-decisions-archive',
    title: '归档已处理判断卡片',
    description: `已处理判断卡片超过 ${RESOLVED_DECISION_KEEP} 条时归档最旧的，保留最近 ${RESOLVED_DECISION_KEEP} 条`,
    find(state) {
      const resolved = (state.decisions ?? []).filter((d) => d.status !== 'open');
      if (resolved.length <= RESOLVED_DECISION_KEEP) return null;
      const sorted = resolved.slice().sort((a, b) => Date.parse(b.resolvedAt || b.updatedAt || b.createdAt || 0) - Date.parse(a.resolvedAt || a.updatedAt || a.createdAt || 0));
      const victims = sorted.slice(RESOLVED_DECISION_KEEP);
      const ids = victims.map((d) => d.id);
      return {
        signature: `resolved-decisions-archive:${ids.slice().sort().join(',')}`,
        decisionIds: ids,
        decisions: victims.map(clone),
        detail: `归档 ${ids.length} 条已处理判断卡片（保留最近 ${RESOLVED_DECISION_KEEP} 条）：${ids.join('、')}`,
      };
    },
    apply(state, cand) {
      const idSet = new Set(cand.decisionIds);
      state.decisions = state.decisions.filter((d) => !idSet.has(d.id));
      return { before: { decisions: clone(cand.decisions) }, after: { removedIds: cand.decisionIds.slice() } };
    },
    rollback(state, record) {
      const restored = [];
      for (const d of record.before?.decisions || []) {
        if (state.decisions.some((x) => x.id === d.id)) continue;
        state.decisions.push(clone(d));
        restored.push(d.id);
      }
      return { restored };
    },
  },
];
export const SAFE_OPTIMIZATION_KINDS = Object.freeze(SAFE_OPTIMIZATIONS.map((o) => ({ id: o.id, title: o.title, description: o.description })));

export class DynamicScheduler {
  /**
   * @param {{path?: string|null, issueLogDir?: string|null, dispatchLogDir?: string|null, sharedMemoryDir?: string|null, log?: Function, maxTasks?: number, maxExperiences?: number, maxDecisions?: number, now?: () => number}} [opts]
   */
  constructor(opts = {}) {
    this.path = opts.path || null;
    this.issueLogDir = opts.issueLogDir ?? (opts.path ? join(dirname(opts.path), 'muse-issues') : null);
    this.dispatchLogDir = opts.dispatchLogDir ?? (opts.path ? join(dirname(opts.path), 'muse-dispatch-log') : null);
    this.sharedMemoryDir = opts.sharedMemoryDir || null;
    this.sharedSyncedIds = null;
    this.log = opts.log ?? (() => {});
    this.maxTasks = Number.isFinite(opts.maxTasks) ? opts.maxTasks : MAX_TASKS;
    this.maxExperiences = Number.isFinite(opts.maxExperiences) ? opts.maxExperiences : MAX_EXPERIENCES;
    this.maxDecisions = Number.isFinite(opts.maxDecisions) ? opts.maxDecisions : MAX_DECISIONS;
    this.maxThoughts = Number.isFinite(opts.maxThoughts) ? opts.maxThoughts : MAX_THOUGHTS;
    this.slowThinkRatio = Number.isFinite(opts.slowThinkRatio) && opts.slowThinkRatio > 0 ? opts.slowThinkRatio : SLOW_THINK_RATIO;
    this.noReplyThinkMs = Number.isFinite(opts.noReplyThinkMs) && opts.noReplyThinkMs > 0 ? opts.noReplyThinkMs : NO_REPLY_THINK_MS;
    this.now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    this.experienceLibrary = opts.experienceLibrary || new GlobalExperienceLibrary({
      path: opts.experienceLibraryPath ?? (opts.path ? join(dirname(opts.path), 'global-experience.json') : null),
      now: this.now,
      log: this.log,
    });
    this.sharedSync = opts.sharedSync || null;
    this.state = emptyState();
    this.load();
  }

  load() {
    if (!this.path || !existsSync(this.path)) return this.state;
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8'));
      const base = emptyState();
      if (raw && typeof raw === 'object') {
        base.seq = Number.isFinite(raw.seq) ? raw.seq : 0;
        base.seats = raw.seats && typeof raw.seats === 'object' ? raw.seats : {};
        base.tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
        base.locks = raw.locks && typeof raw.locks === 'object' ? raw.locks : {};
        base.scoreboard = raw.scoreboard && typeof raw.scoreboard === 'object' ? raw.scoreboard : {};
        base.seatHistory = raw.seatHistory && typeof raw.seatHistory === 'object' ? raw.seatHistory : {};
        base.mobileNotifications = Array.isArray(raw.mobileNotifications) ? raw.mobileNotifications : [];
        base.decisions = Array.isArray(raw.decisions) ? raw.decisions : [];
        base.experiences = Array.isArray(raw.experiences) ? raw.experiences : [];
        base.thoughts = Array.isArray(raw.thoughts) ? raw.thoughts : [];
        base.pendingMeetingRequests = Array.isArray(raw.pendingMeetingRequests) ? raw.pendingMeetingRequests : [];
        base.lastTick = raw.lastTick && typeof raw.lastTick === 'object' ? raw.lastTick : null;
        base.lastOverflow = raw.lastOverflow && typeof raw.lastOverflow === 'object' ? raw.lastOverflow : null;
        base.optimizations = Array.isArray(raw.optimizations) ? raw.optimizations : [];
        base.suppressedOptimizations = raw.suppressedOptimizations && typeof raw.suppressedOptimizations === 'object' ? raw.suppressedOptimizations : {};
        base.inspections = raw.inspections && typeof raw.inspections === 'object' ? raw.inspections : {};
        base.lastSkipIssueKeys = Array.isArray(raw.lastSkipIssueKeys) ? raw.lastSkipIssueKeys : [];
        base.sizeDeferLogged = raw.sizeDeferLogged && typeof raw.sizeDeferLogged === 'object' ? raw.sizeDeferLogged : {};
        base.pendingRescues = Array.isArray(raw.pendingRescues) ? raw.pendingRescues : [];
        if (raw.settings && typeof raw.settings === 'object') base.settings.autoRescueDispatch = raw.settings.autoRescueDispatch === true;
        if (raw.settings && typeof raw.settings === 'object') {
          try { base.settings.gear = normalizeGear(raw.settings.gear) || DEFAULT_SCHEDULER_SETTINGS.gear; } catch { base.settings.gear = DEFAULT_SCHEDULER_SETTINGS.gear; }
          base.settings.autoClaimAllIdle = raw.settings.autoClaimAllIdle === undefined ? DEFAULT_SCHEDULER_SETTINGS.autoClaimAllIdle : raw.settings.autoClaimAllIdle !== false;
          try { base.settings.executorSlots = raw.settings.executorSlots === undefined ? DEFAULT_SCHEDULER_SETTINGS.executorSlots : normalizeExecutorSlots(raw.settings.executorSlots); } catch { base.settings.executorSlots = DEFAULT_SCHEDULER_SETTINGS.executorSlots; }
        }
      }
      this.state = base;
    } catch (error) {
      try { copyFileSync(this.path, `${this.path}.corrupt-${Date.now()}`); } catch { /* 不阻断 */ }
      this.log({ at: iso(this.now()), action: 'dynamic-scheduler-load-failed', error: error.message });
      this.state = emptyState();
    }
    return this.state;
  }

  /** 切换档位/拉满空闲配置（只改配置并落盘，绝不触发 tick 或分配任务 → 切 S 档不真开六路）。 */
  setOverflowConfig(input = {}) {
    const cfg = gearSettings(this.state);
    const nextGear = input.gear !== undefined ? normalizeGear(input.gear) : cfg.gear;
    if (input.autoClaimAllIdle !== undefined && typeof input.autoClaimAllIdle !== 'boolean') {
      throw new SchedulerError('autoClaimAllIdle 必须是布尔值 true/false', 'autoClaimAllIdle', 400, 'bad-auto-claim-config');
    }
    if (input.executorSlots !== undefined) normalizeExecutorSlots(input.executorSlots);
    const nextAuto = input.autoClaimAllIdle === undefined ? cfg.autoClaimAllIdle : input.autoClaimAllIdle;
    const nextSlots = input.executorSlots === undefined ? cfg.executorSlots : normalizeExecutorSlots(input.executorSlots);
    this.state.settings = { gear: nextGear || DEFAULT_SCHEDULER_SETTINGS.gear, autoClaimAllIdle: nextAuto, executorSlots: nextSlots };
    this.save();
    this.log({ at: iso(this.now()), action: 'overflow-config-change', gear: this.state.settings.gear, autoClaimAllIdle: nextAuto, executorSlots: nextSlots });
    return { ok: true, ...this.overflowConfigView(), overflow: overflowSummary(this.state, this.now()) };
  }

  /** 只读配置视图（纯读，不触发 tick / 分配）。 */
  overflowConfigView() {
    const cfg = gearSettings(this.state);
    const prof = OVERFLOW_GEARS[cfg.gear] || OVERFLOW_GEARS.paused;
    const summary = overflowSummary(this.state, this.now());
    return {
      gear: prof.id,
      gearText: prof.gearText,
      autoClaimAllIdle: cfg.autoClaimAllIdle,
      executorSlots: cfg.executorSlots,
      activeExecutors: activeExecutorCount(this.state),
      gears: summary.gears,
      policy: summary.policy,
    };
  }

  save() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    if (existsSync(this.path)) {
      try { copyFileSync(this.path, `${this.path}.bak`); } catch { /* 不阻断 */ }
    }
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    renameSync(tmp, this.path);
  }

  #trimTasks() {
    if (this.state.tasks.length <= this.maxTasks) return;
    const terminal = this.state.tasks.filter((t) => TERMINAL_STATES.has(t.status));
    while (this.state.tasks.length > this.maxTasks && terminal.length) {
      const victim = terminal.shift();
      const idx = this.state.tasks.indexOf(victim);
      if (idx >= 0) this.state.tasks.splice(idx, 1);
    }
  }

  heartbeat(input = {}, now = this.now()) {
    const seatId = str(input.seatId, 80);
    if (!seatId) throw new SchedulerError('缺少 seatId', 'seatId', 400, 'seat-required');
    const rawStatus = str(input.status || 'idle', 20);
    if (!['idle', 'busy', 'online'].includes(rawStatus)) {
      throw new SchedulerError(`不支持的心跳状态：${rawStatus}（可用：idle/busy/online）`, 'status', 400, 'bad-seat-status');
    }
    if (input.probeNonce !== undefined && input.probeNonce !== null) {
      if (typeof input.probeNonce !== 'string' || !input.probeNonce.trim() || input.probeNonce.length > 128) {
        throw new SchedulerError('probeNonce 须为 1~128 字符的非空字符串', 'probeNonce', 400, 'bad-probe-nonce');
      }
    }
    if (input.requestProbe !== undefined && typeof input.requestProbe !== 'boolean') {
      throw new SchedulerError('requestProbe 须为布尔值', 'requestProbe', 400, 'bad-request-probe');
    }
    const status = rawStatus === 'online' ? 'idle' : rawStatus;
    const prev = this.state.seats[seatId] || null;
    const idleSince = status === 'idle'
      ? (prev && prev.status === 'idle' && prev.idleSince ? prev.idleSince : iso(now))
      : null;
    let probe = prev?.probe && typeof prev.probe === 'object' ? { ...prev.probe } : null;
    let probeAck = null;
    if (input.probeNonce !== undefined && input.probeNonce !== null) {
      const sentNonce = input.probeNonce;
      if (probe && probe.status === 'pending' && probe.nonce) {
        const expMs = probeTsOf(probe.expiresAt);
        if (expMs != null && now >= expMs) {
          probe = { status: 'failed', checkedAt: iso(now), failedAt: iso(now), failReason: 'challenge-expired', source: probe.source || 'bridge-challenge', issuedAt: probe.issuedAt || null, failCount: (probe.failCount || 0) + 1 };
          probeAck = { ok: false, reason: 'challenge-expired' };
        } else if (sentNonce === probe.nonce) {
          probe = { status: 'ok', okAt: iso(now), checkedAt: iso(now), issuedAt: probe.issuedAt || iso(now), source: 'challenge-ack', failCount: probe.failCount || 0 };
          probeAck = { ok: true, reason: 'challenge-ack' };
        } else {
          probe = { status: 'failed', checkedAt: iso(now), failedAt: iso(now), failReason: 'nonce-mismatch', source: probe.source || 'bridge-challenge', issuedAt: probe.issuedAt || null, failCount: (probe.failCount || 0) + 1 };
          probeAck = { ok: false, reason: 'nonce-mismatch' };
        }
      } else {
        // 无未过期 pending 挑战（重复回执/重放/过期后迟到）：不篡改已有有效探活结论，明确回报原因
        probeAck = { ok: false, reason: 'no-pending-challenge-or-replay' };
      }
    }
    if (input.requestProbe === true) {
      probe = { status: 'pending', nonce: randomUUID(), issuedAt: iso(now), expiresAt: iso(now + SEAT_PROBE_CHALLENGE_TTL_MS), source: 'bridge-challenge' };
    }
    const seat = {
      seatId,
      at: iso(now),
      status,
      idleSince,
      currentTaskId: str(input.currentTaskId, 80) || null,
      lastTaskSize: prev?.lastTaskSize || null,
      note: str(input.note, 300),
    };
    if (probe) seat.probe = probe;
    if (prev?.lastRealResponseAt) seat.lastRealResponseAt = prev.lastRealResponseAt;
    if (probeAck?.ok) seat.lastRealResponseAt = iso(now);
    this.state.seats[seatId] = seat;
    recordSeatHeartbeat(this.state, seatId, now);
    // 拉满模式下空闲席位心跳即领活：不等 30 秒后台 tick、不等再来一轮 tasks 轮询
    const tickNow = [];
    if (status === 'idle' && gearSettings(this.state).autoClaimAllIdle) {
      const t = this.tick(now);
      for (const a of t.autoClaimed) if (a.seatId === seatId) tickNow.push(a.taskId);
      for (const a of t.overflowAssigned) if (a.seatId === seatId) tickNow.push(a.taskId);
    }
    const curSeat = this.state.seats[seatId];
    const idleMs = idleMsOfSeat(this.state, seatId, now);
    this.save();
    const autoClaimTaskId = tickNow[0] ?? null;
    const ph = seatProbeHealth(curSeat, now);
    return {
      seat: clone(curSeat),
      idleMs,
      canClaim: idleMs >= IDLE_CLAIM_MS,
      idleAfterMs: IDLE_CLAIM_MS,
      autoClaimTaskId,
      currentTaskId: curSeat.currentTaskId ?? null,
      probeAck,
      probeHealth: ph,
      probeChallenge: ph.challenge,
      message: autoClaimTaskId ? `空闲心跳即领活：已接 ${autoClaimTaskId}` : null,
    };
  }

  dispatch(input = {}, now = this.now()) {
    const title = str(input.title, 200);
    if (!title) throw new SchedulerError('缺少任务标题', 'title', 400, 'title-required');
    const etaRaw = input.etaMinutes === undefined || input.etaMinutes === null || input.etaMinutes === ''
      ? 10
      : Number(input.etaMinutes);
    if (!Number.isFinite(etaRaw) || etaRaw <= 0 || etaRaw > MAX_ETA_MINUTES) {
      throw new SchedulerError(`etaMinutes 必须是 1~${MAX_ETA_MINUTES} 的分钟数`, 'etaMinutes', 400, 'bad-eta');
    }
    const brief = str(input.brief, 4000);
    const label = classifyTaskLabel({ label: input.label, title, brief });
    const isOverflow = input.isOverflow === true || input.priority === 'error' || (input.label !== undefined && input.label !== null && input.label !== '');
    const tags = Array.isArray(input.tags)
      ? [...new Set(input.tags.map((t) => str(t, 30)).filter(Boolean))].slice(0, 8)
      : [];
    if (!tags.includes(label)) tags.push(label);
    const task = {
      id: `t-${++this.state.seq}`,
      title,
      brief,
      etaMinutes: etaRaw,
      files: normalizeFiles(input.files),
      source: str(input.source, 40) || 'console',
      label,
      isOverflow,
      priority: input.priority === 'error' ? 'error' : null,
      tags,
      lane: null,
      overflowRoute: null,
      requestedSeatId: str(input.seatId, 80) || null,
      seatId: null,
      status: TASK_STATES.TODO,
      createdAt: iso(now),
      updatedAt: iso(now),
      queuedAt: null,
      claimedAt: null,
      startedAt: null,
      heartbeatAt: null,
      finishedAt: null,
      waitingFor: null,
      queuedBy: null,
      conclusion: '',
      note: '',
      progress: '',
      cost: null,
      helpSuggested: false,
      stuckAt: null,
    };
    ensureTaskSize(task, now);
    this.state.tasks.unshift(task);
    if (this.experienceLibrary) {
      try {
        const preview = this.experienceLibrary.previewForTask(task, now);
        task.experienceTips = preview.tips;
        task.experienceBlock = preview.block;
        task.experiencePreview = true;
      } catch { /* 预览失败不阻断派单 */ }
    }
    this.#trimTasks();
    const suggestion = suggestSeat(this.state, now);
    const splitRes = evaluateSplit(this.state, now);
    if (splitRes.created) {
      this.recordIssue({
        category: ISSUE_CATEGORIES.ISSUE,
        kind: 'split-hint',
        taskId: task.id,
        taskTitle: task.title,
        detail: `待办（含冲突排队）${splitRes.pending} 条超过 ${SPLIT_PENDING_THRESHOLD} 条，提示拆分或请示`,
      }, now);
    }
    this.save();
    const todoList = queuedTasks(this.state, 'todo');
    const idx = todoList.findIndex((t) => t.id === task.id);
    const queue = queueSlot('todo', idx + 1, idx, todoList.length);
    const overflowPlan = isOverflow ? planOverflowForTask(this.state, task, now) : null;
    return {
      task: withQueue(taskView(task, now), queue),
      label,
      labelText: taskLabelText(label),
      isOverflow,
      overflowPlan,
      size: task.size,
      sizeText: task.sizeText,
      sizeEval: clone(task.sizeEval),
      suggestedSeat: suggestion?.seatId ?? null,
      routing: { ...(suggestion || {}), label, labelText: taskLabelText(label), overflowPlan, size: task.size, sizeText: task.sizeText, sizeEval: clone(task.sizeEval) },
      queue,
      queueText: queue.text,
      message: `已派单 ${task.id}（${queue.text}）· ${task.sizeText}（${task.sizeEval.score}分）`,
    };
  }

  /**
   * 从任务共享/实况数据迁入真实条目（幂等：同 externalRef 只建一次）。
   * 只带原始记录里的真实字段，不补造锁、不伪造进度；status 支持 todo/doing/running/stuck/overdue/blocked/failed/queued。
   */
  importItems(items, now = this.now()) {
    if (!Array.isArray(items)) throw new SchedulerError('items 必须是数组', 'items', 400, 'import-bad-request');
    if (items.length > 100) throw new SchedulerError('单次最多导入 100 条', 'items', 400, 'import-too-many');
    const STATUS_MAP = {
      todo: TASK_STATES.TODO,
      doing: TASK_STATES.CLAIMED,
      claimed: TASK_STATES.CLAIMED,
      running: TASK_STATES.RUNNING,
      stuck: TASK_STATES.STUCK,
      overdue: TASK_STATES.STUCK,
      blocked: TASK_STATES.BLOCKED,
      failed: TASK_STATES.FAILED,
      queued: TASK_STATES.QUEUED,
    };
    const created = [];
    const existing = [];
    const skipped = [];
    for (const raw of items) {
      const externalRef = str(raw?.externalRef, 200);
      const title = str(raw?.title, 200);
      if (!externalRef || !title) {
        skipped.push({ externalRef: externalRef || null, reason: '缺少 externalRef 或 title' });
        continue;
      }
      const prev = this.state.tasks.find((t) => t.externalRef === externalRef);
      if (prev) {
        existing.push({ id: prev.id, externalRef, status: prev.status });
        continue;
      }
      const statusKey = str(raw?.status, 20) || 'todo';
      const status = STATUS_MAP[statusKey];
      if (!status) {
        skipped.push({ externalRef, reason: `不支持的导入状态：${statusKey}` });
        continue;
      }
      const etaRaw = raw?.etaMinutes === undefined || raw?.etaMinutes === null || raw?.etaMinutes === ''
        ? 10
        : Number(raw.etaMinutes);
      const etaMinutes = Number.isFinite(etaRaw) && etaRaw > 0 && etaRaw <= MAX_ETA_MINUTES ? etaRaw : 10;
      const startedMs = parseTimeOr(raw?.startedAt, now);
      const finishedMs = parseTimeOr(raw?.finishedAt, now);
      const brief = str(raw?.brief, 4000);
      const label = classifyTaskLabel({ label: raw?.label, title, brief });
      const priority = raw?.priority === 'error' ? 'error' : null;
      const task = {
        id: `t-${++this.state.seq}`,
        title,
        brief,
        etaMinutes,
        files: normalizeFiles(raw?.files),
        source: str(raw?.source, 40) || 'migrated',
        label,
        isOverflow: raw?.isOverflow === true || priority === 'error',
        priority,
        tags: [label, ...(Array.isArray(raw?.tags) ? raw.tags.map((x) => str(x, 30)).filter(Boolean) : [])].filter((x, i, a) => a.indexOf(x) === i).slice(0, 8),
        lane: null,
        overflowRoute: null,
        externalRef,
        sourceRoomId: str(raw?.sourceRoomId, 100) || null,
        requestedSeatId: null,
        seatId: str(raw?.seatId, 80) || null,
        status,
        createdAt: iso(startedMs),
        updatedAt: iso(now),
        queuedAt: status === TASK_STATES.QUEUED ? iso(now) : null,
        claimedAt: status === TASK_STATES.CLAIMED || status === TASK_STATES.RUNNING ? iso(startedMs) : null,
        startedAt: status === TASK_STATES.CLAIMED || status === TASK_STATES.RUNNING ? iso(startedMs) : null,
        finishedAt: [TASK_STATES.STUCK, TASK_STATES.BLOCKED, TASK_STATES.FAILED].includes(status) ? iso(finishedMs) : null,
        waitingFor: null,
        queuedBy: null,
        conclusion: str(raw?.conclusion, 4000),
        note: str(raw?.note, 2000),
        progress: '',
        cost: null,
        helpSuggested: status === TASK_STATES.BLOCKED || status === TASK_STATES.STUCK,
        stuckAt: status === TASK_STATES.STUCK ? iso(parseTimeOr(raw?.stuckAt, finishedMs)) : null,
      };
      ensureTaskSize(task, now);
      this.state.tasks.push(task);
      created.push({ id: task.id, externalRef, status: task.status, title: task.title, size: task.size, sizeText: task.sizeText });
    }
    this.#trimTasks();
    const splitRes = evaluateSplit(this.state, now);
    if (splitRes.created) {
      this.recordIssue({
        category: ISSUE_CATEGORIES.ISSUE,
        kind: 'split-hint',
        detail: `待办（含冲突排队）${splitRes.pending} 条超过 ${SPLIT_PENDING_THRESHOLD} 条，提示拆分或请示`,
      }, now);
    }
    if (created.length) this.save();
    return { created, existing, skipped, migrated: created.length };
  }

  #assignToSeat(task, seatId, now, mode = 'manual-claim', sizeCtx = null) {
    ensureTaskSize(task, now);
    task.seatId = seatId;
    task.status = TASK_STATES.CLAIMED;
    task.claimedAt = iso(now);
    task.startedAt = iso(now);
    task.heartbeatAt = iso(now);
    task.updatedAt = iso(now);
    task.queuedAt = null;
    task.waitingFor = null;
    const lockRes = acquireLocks(this.state, task, now);
    if (!lockRes.ok) {
      // 理论上不会发生：调用前已查过冲突
      task.seatId = null;
      task.status = TASK_STATES.TODO;
      task.claimedAt = null;
      task.startedAt = null;
      task.heartbeatAt = null;
      return null;
    }
    const seat = this.state.seats[seatId];
    if (seat) {
      seat.status = 'busy';
      seat.currentTaskId = task.id;
      seat.idleSince = null;
      seat.lastTaskSize = task.size;
    }
    resolveDecisionsForTask(this.state, task.id, '任务已领取，冲突解除', now);
    if (this.experienceLibrary) {
      try {
        this.experienceLibrary.injectForTask(task, now);
      } catch (error) {
        this.log({ at: iso(now), action: 'global-experience-inject-failed', taskId: task.id, error: error.message });
      }
    }
    const doingSlot = slotOfTask(this.state, task, 'doing');
    this.recordDispatchLog({
      mode,
      taskId: task.id,
      taskTitle: task.title,
      seatId,
      lane: task.lane ?? null,
      label: task.label || null,
      priority: task.priority || null,
      size: task.size,
      sizeText: task.sizeText,
      sizeScore: task.sizeEval?.score ?? null,
      batchMix: sizeCtx ? { light: sizeCtx.batchLight ?? 0, heavy: sizeCtx.batchHeavy ?? 0 } : null,
      locks: lockRes.keys,
      queueText: doingSlot?.text || null,
      detail: `${DISPATCH_CLAIM_MODES[mode] || mode}：${seatId} 领到 ${task.id}（${task.title}），${doingSlot?.text || '进行中'}，锁 ${lockRes.keys.join('、') || '无'}｜大小评估：${task.sizeText}（${task.sizeEval?.score ?? '?'}分，${(task.sizeEval?.factors || []).slice(0, 2).join('；')}）${sizeCtx ? `｜本批配比：轻 ${sizeCtx.batchLight ?? 0}/重 ${sizeCtx.batchHeavy ?? 0}${sizeCtx.singleHeavy ? '（单执行位无轻搭配单重）' : ''}${sizeCtx.reasonNote ? '，' + sizeCtx.reasonNote : ''}` : ''}`,
    }, now);
    return lockRes.keys;
  }

  claim(taskIdInput, seatIdInput, now = this.now()) {
    const taskId = str(taskIdInput, 100);
    const seatId = str(seatIdInput, 80);
    if (!taskId) throw new SchedulerError('缺少 taskId', 'taskId', 400, 'task-required');
    if (!seatId) throw new SchedulerError('缺少 seatId', 'seatId', 400, 'seat-required');
    this.tick(now);
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new SchedulerError(`任务不存在：${taskId}`, 'taskId', 404, 'task-not-found');
    if (ACTIVE_STATES.has(task.status)) {
      if (task.seatId === seatId) {
        const slot = slotOfTask(this.state, task, 'doing');
        return {
          ok: true,
          task: withQueue(taskView(task, now), slot),
          locks: taskLockKeys(task),
          idempotent: true,
          queue: slot,
          queueText: slot?.text ?? null,
        };
      }
      throw new SchedulerError(`任务已被 ${task.seatId} 领取`, 'taskId', 409, 'task-claimed');
    }
    if (task.status !== TASK_STATES.TODO && task.status !== TASK_STATES.QUEUED) {
      throw new SchedulerError(`任务当前状态不可领取：${task.status}`, 'status', 409, 'task-not-available');
    }
    if (!seatIsOnline(this.state, seatId, now)) {
      throw new SchedulerError('席位未心跳或已离线，请先上报心跳', 'seatId', 409, 'seat-offline');
    }
    const conflicts = findLockConflicts(this.state, taskLockKeys(task), task.id);
    if (conflicts.length) {
      if (task.status !== TASK_STATES.QUEUED) {
        task.status = TASK_STATES.QUEUED;
        task.queuedAt = iso(now);
      }
      task.waitingFor = conflicts[0];
      task.queuedBy = seatId;
      task.updatedAt = iso(now);
      addDecision(this.state, {
        kind: 'conflict',
        title: `文件锁冲突：${task.title}`,
        detail: `${task.id} 需要 ${conflicts.map((c) => c.key).join('、')}，当前被 ${conflicts[0].ownerSeatId || '未知席位'} 的任务 ${conflicts[0].ownerTaskId} 占用；已按 FIFO 排队，可开会议裁决。`,
        taskId: task.id,
        suggestedAction: 'meeting',
      }, now, this.maxDecisions);
      this.save();
      const queued = this.state.tasks
        .filter((t) => t.status === TASK_STATES.QUEUED)
        .sort((a, b) => Date.parse(a.queuedAt || a.createdAt) - Date.parse(b.queuedAt || b.createdAt));
      const queuePosition = queued.findIndex((t) => t.id === task.id) + 1;
      const slot = queueSlot('conflicts', queuePosition, queuePosition - 1, queued.length);
      const nextClaimable = queuedTasks(this.state, 'todo')
        .find((t) => t.id !== task.id && !findLockConflicts(this.state, taskLockKeys(t), t.id).length) || null;
      this.recordIssue({
        category: ISSUE_CATEGORIES.LOCK_CONFLICT,
        kind: 'claim-conflict',
        taskId: task.id,
        taskTitle: task.title,
        seatId,
        detail: `文件锁冲突，任务已排队（${slot.text}）；等待 ${conflicts[0].ownerSeatId || '未知席位'} 的任务 ${conflicts[0].ownerTaskId} 占用 ${conflicts[0].key}`,
        meta: { keys: conflicts.map((c) => c.key), waitingFor: conflicts[0], queueText: slot.text, nextClaimableTaskId: nextClaimable?.id ?? null },
      }, now);
      throw new SchedulerError(`文件锁冲突，任务已排队（${slot.text}）；可跳过改领下一条${nextClaimable ? ` ${nextClaimable.id}` : '（当前无）'}`, 'files', 409, 'lock-conflict', {
        conflicts,
        queuePosition,
        waitingFor: conflicts[0],
        task: withQueue(taskView(task, now), slot),
        queue: slot,
        queueText: slot.text,
        nextClaimableTaskId: nextClaimable?.id ?? null,
      });
    }
    const locks = this.#assignToSeat(task, seatId, now);
    if (!locks) throw new SchedulerError('领取失败：锁冲突', 'files', 409, 'lock-conflict');
    evaluateSplit(this.state, now);
    this.save();
    const slot = slotOfTask(this.state, task, 'doing');
    return {
      ok: true,
      task: withQueue(taskView(task, now), slot),
      locks,
      idempotent: false,
      queue: slot,
      queueText: slot?.text ?? null,
    };
  }

  report(input = {}, now = this.now()) {
    const taskId = str(input.taskId, 100);
    const seatId = str(input.seatId, 80);
    const status = str(input.status, 20);
    if (!taskId) throw new SchedulerError('缺少 taskId', 'taskId', 400, 'task-required');
    if (!seatId) throw new SchedulerError('缺少 seatId', 'seatId', 400, 'seat-required');
    if (!REPORT_STATES.has(status)) {
      throw new SchedulerError(`不支持的上报状态：${status}（可用：running/done/failed/blocked/stuck）`, 'status', 400, 'bad-report-status');
    }
    // 正在主动上报的任务先排除出本轮「久未回复」思考，避免刚要汇报就先被派了帮手
    this.tick(now, { excludeTaskIds: [taskId] });
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new SchedulerError(`任务不存在：${taskId}`, 'taskId', 404, 'task-not-found');
    if (!task.seatId) throw new SchedulerError('任务尚未领取，不能上报', 'taskId', 409, 'task-not-claimed');
    if (task.seatId !== seatId) throw new SchedulerError(`任务由 ${task.seatId} 领取，不能由 ${seatId} 上报`, 'seatId', 409, 'seat-mismatch');
    if (TERMINAL_STATES.has(task.status)) {
      if (task.status === status) {
        return {
          ok: true,
          task: taskView(task, now),
          releasedLocks: [],
          experience: null,
          idempotent: true,
          queue: null,
          queueText: '已结束，不在四栏队列中',
          message: `已回报 ${status}：${task.id}（已结束，不在四栏队列中）`,
        };
      }
      const late = task.status === 'stuck' && (status === 'done' || status === 'failed');
      if (!late) {
        throw new SchedulerError(`任务已结束（${task.status}），不能再报 ${status}`, 'status', 409, 'task-already-finished');
      }
    }
    const beforeColumn = ['todo', 'doing', 'stuck', 'conflicts'].find((c) => QUEUE_COLUMN_STATUSES[c].includes(task.status)) || null;
    const beforeSlot = beforeColumn ? slotOfTask(this.state, task, beforeColumn) : null;
    const applyText = () => {
      if (input.conclusion !== undefined) task.conclusion = str(input.conclusion, 4000);
      if (input.note !== undefined) task.note = str(input.note, 2000);
      if (input.progress !== undefined) task.progress = str(input.progress, 500);
      task.lastReportAt = iso(now);
      task.heartbeatAt = iso(now);
      if (input.cost !== undefined && input.cost !== null && input.cost !== '') {
        const c = Number(input.cost);
        if (Number.isFinite(c) && c >= 0) task.cost = c;
      }
      task.updatedAt = iso(now);
    };
    if (status === 'running') {
      task.status = TASK_STATES.RUNNING;
      applyText();
      if (this.state.seats[seatId]) this.state.seats[seatId].at = iso(now);
      this.save();
      const slot = slotOfTask(this.state, task, 'doing');
      return {
        ok: true,
        task: withQueue(taskView(task, now), slot),
        releasedLocks: [],
        experience: null,
        queue: slot,
        queueText: slot?.text ?? null,
        message: `已回报 running：${task.id}（${slot?.text ?? '进行中'}）`,
      };
    }
    const wasStuck = task.status === 'stuck';
    task.status = status;
    task.finishedAt = iso(now);
    applyText();
    if (status === 'stuck' || status === 'blocked') task.helpSuggested = true;
    const releasedLocks = releaseLocksForTask(this.state, task.id);
    const seat = this.state.seats[seatId];
    if (seat) {
      seat.at = iso(now); // 来交活即证明在线：刷新心跳时间，避免长任务超 120s 心跳 TTL 被误判离线而接不到下一活
      const remaining = activeTasksOfSeat(this.state, seatId);
      if (remaining.length) {
        // Muse 并行位还有其他在途任务，不提前置闲
        seat.status = 'busy';
        if (seat.currentTaskId === task.id) seat.currentTaskId = remaining[0].id;
      } else if (seat.currentTaskId === task.id || seat.status === 'busy') {
        seat.status = 'idle';
        seat.currentTaskId = null;
        seat.idleSince = iso(now);
      }
    }
    updateScoreboard(this.state, task, now);
    if ((status === 'done' || status === 'failed') && this.experienceLibrary?.recordOutcome) {
      try { this.experienceLibrary.recordOutcome(task.id, status === 'done', now); } catch { /* 命中统计失败不阻断回报 */ }
    }
    const experience = addExperience(this.state, task, now, this.maxExperiences);
    pushMobileNotification(this.state, {
      kind: status === 'done' ? 'task-done' : status === 'failed' ? 'task-failed' : 'task-stuck',
      title: `${status === 'done' ? '任务完成' : status === 'failed' ? '任务失败' : '任务卡住'}：${task.title}`,
      detail: task.conclusion || task.note || '', taskId: task.id, seatId,
    }, now);
    if (status === 'stuck' || status === 'blocked') {
      task.stuckAt = task.stuckAt || iso(now);
      task.blockedAt = iso(now);
      task.blockedReason = str(input.conclusion || input.note || `report-${status}`, 200);
      addDecision(this.state, {
        kind: 'stuck',
        title: `任务卡住：${task.title}`,
        detail: `${seatId} 上报 ${status}${task.conclusion ? `：${task.conclusion}` : ''}；锁已释放，已登记卡住互助（可派互助席位或开会议互助）。`,
        taskId: task.id,
        suggestedAction: 'meeting',
      }, now, this.maxDecisions);
    }
    if (wasStuck) resolveDecisionsForTask(this.state, task.id, `迟到补报 ${status}`, now);
    // 慢任务思考卡片在任务进入终态时自动闭环（只关 kind=think，不影响其他类型判断卡）
    for (const d of this.state.decisions) {
      if (d.status === 'open' && d.kind === 'think' && d.taskId === task.id) {
        d.status = 'resolved';
        d.resolvedAt = iso(now);
        d.resolution = `任务已回报 ${status}，思考处置自动闭环`;
        d.updatedAt = iso(now);
      }
    }
    if (status === 'stuck') {
      this.recordIssue({
        category: ISSUE_CATEGORIES.STUCK,
        kind: 'report-stuck',
        taskId: task.id,
        taskTitle: task.title,
        seatId,
        detail: `${seatId} 上报 stuck${task.conclusion ? `：${task.conclusion}` : ''}`,
      }, now);
    } else if (status === 'blocked') {
      this.recordIssue({
        category: ISSUE_CATEGORIES.ISSUE,
        kind: 'report-blocked',
        taskId: task.id,
        taskTitle: task.title,
        seatId,
        detail: `${seatId} 上报 blocked${task.conclusion ? `：${task.conclusion}` : ''}`,
      }, now);
    } else if (status === 'failed') {
      this.recordIssue({
        category: ISSUE_CATEGORIES.ISSUE,
        kind: 'report-failed',
        taskId: task.id,
        taskTitle: task.title,
        seatId,
        detail: `${seatId} 上报 failed${task.conclusion ? `：${task.conclusion}` : ''}`,
      }, now);
    }
    // 卡住计时与互助：上报 stuck/blocked 登记互助待办；互助子任务 done 把结论回写原任务并关互助卡；原任务 done 关闭互助待办
    let rescueInfo = null;
    let rescueDelivery = null;
    if (status === 'stuck' || status === 'blocked') {
      rescueInfo = this.#registerStuckRescue(task, now, `report-${status}`);
    }
    if (status === 'done') {
      this.#closeRescuesOnDone(task, now);
      if (task.isRescue && task.parentTaskId) rescueDelivery = this.#recordRescueDelivery(task, now);
    }
    promoteQueued(this.state, now);
    const splitRes = evaluateSplit(this.state, now);
    if (splitRes.created) {
      this.recordIssue({
        category: ISSUE_CATEGORIES.ISSUE,
        kind: 'split-hint',
        detail: `待办（含冲突排队）${splitRes.pending} 条超过 ${SPLIT_PENDING_THRESHOLD} 条，提示拆分或请示`,
      }, now);
    }
    // 先把上一单调度证据收尾落盘（结论/记分牌/经验同步共享区/释放锁后的状态 save），再去领下一活
    this.syncExperiencesToShared(now);
    this.save();
    // 验收通过触发共享同步（只针对 done；failed/stuck/blocked 不触发；失败不影响回报本身）
    let acceptanceSync = null;
    if (status === 'done' && this.sharedSync) {
      try {
        acceptanceSync = this.sharedSync.onAcceptance({ task, experience, seatId }, now);
      } catch (error) {
        this.log({ at: iso(now), action: 'shared-sync-acceptance-failed', taskId: task.id, error: error?.message || String(error) });
        acceptanceSync = { ok: false, trigger: 'acceptance', error: error?.message || String(error) };
      }
    }
    // 调度证据收尾后立刻领下一活：席位刚释放且已刷新心跳，拉满模式下立即触发一轮自动领活补满六个执行位
    let nextAssignedTaskId = null;
    if (gearSettings(this.state).autoClaimAllIdle) {
      this.tick(now);
      const mineNow = activeTasksOfSeat(this.state, seatId);
      nextAssignedTaskId = mineNow[0]?.id ?? null;
    }
    const afterColumn = status === 'running'
      ? 'doing'
      : (['stuck', 'blocked', 'failed'].includes(status) ? 'stuck' : null);
    const afterSlot = afterColumn ? slotOfTask(this.state, task, afterColumn) : null;
    let queue;
    if (afterSlot) queue = { ...afterSlot, left: false };
    else if (beforeSlot) queue = { ...beforeSlot, left: true, text: `原${beforeSlot.text}，已离队` };
    else queue = LEFT_QUEUE;
    return {
      ok: true,
      task: withQueue(taskView(task, now), afterSlot || undefined),
      releasedLocks,
      experience,
      acceptanceSync,
      rescue: rescueInfo ? { id: rescueInfo.id, status: rescueInfo.status, stuckDurationMs: rescueInfo.stuckDurationMs } : (task.rescue || null),
      rescueDelivery,
      nextAssignedTaskId,
      queue,
      queueText: queue.text,
      message: `已回报 ${status}：${task.id}（${queue.text}）${nextAssignedTaskId ? `；已自动接下一活 ${nextAssignedTaskId}` : ''}`,
    };
  }

  /** 周期推进：150% 超时标卡住并释放锁、空闲 5 分钟席位自动领待办（锁冲突跳过下一条）、冲突队列出队、待办超 6 提示拆分。 */
  tick(now = this.now(), opts = {}) {
    const state = this.state;
    const result = { changed: false, stuck: [], autoClaimed: [], overflowAssigned: [], promoted: [], split: null, skipped: [], sizeDeferred: [], optimized: [], sharedSynced: 0, thoughts: [], rescues: [], challengeTimeouts: [] };
    // 0) 慢任务/久未回复自动思考（在 150% 判卡住之前、空闲自动领活之前执行；正在 report 的任务由 excludeTaskIds 排除）
    const thoughtRes = this.#scanThoughts(now, new Set(opts.excludeTaskIds || []));
    if (thoughtRes.length) {
      result.thoughts = thoughtRes;
      result.changed = true;
    }
    // 0b) 真探活 nonce 挑战超时未回执 → 落盘为 failed/challenge-timeout（清掉 nonce 防迟到重放）
    for (const [sid, seat] of Object.entries(state.seats || {})) {
      if (!seat?.probe || seat.probe.status !== 'pending') continue;
      const expMs = probeTsOf(seat.probe.expiresAt);
      if (expMs == null || now < expMs) continue;
      seat.probe = { status: 'failed', checkedAt: iso(now), failedAt: iso(now), failReason: 'challenge-timeout', source: seat.probe.source || 'bridge-challenge', issuedAt: seat.probe.issuedAt || null, failCount: (seat.probe.failCount || 0) + 1 };
      result.challengeTimeouts.push(sid);
      result.changed = true;
    }
    // 1) 150% 超时 → stuck + 释放锁 + 互助判断卡片 + 每日问题日志
    for (const task of state.tasks) {
      if (!ACTIVE_STATES.has(task.status)) continue;
      const ref = Date.parse(task.claimedAt || task.startedAt || task.createdAt || '');
      const etaMs = (Number(task.etaMinutes) || 0) * 60000;
      if (!Number.isFinite(ref) || etaMs <= 0) continue;
      if (now - ref <= etaMs * STUCK_FACTOR) continue;
      const released = releaseLocksForTask(state, task.id);
      const sid = task.seatId;
      task.status = TASK_STATES.STUCK;
      task.finishedAt = iso(now);
      task.updatedAt = iso(now);
      task.stuckAt = iso(now);
      task.blockedAt = iso(now);
      task.blockedReason = task.blockedReason || 'over-150%';
      task.helpSuggested = true;
      if (!task.conclusion) {
        task.conclusion = `超过预计时长 ${Math.round(STUCK_FACTOR * 100)}% 未完成，自动标卡住并释放锁`;
      }
      const seat = sid ? state.seats[sid] : null;
      if (seat) {
        const remaining = activeTasksOfSeat(state, sid);
        if (remaining.length) {
          seat.status = 'busy';
          if (seat.currentTaskId === task.id) seat.currentTaskId = remaining[0].id;
        } else if (seat.currentTaskId === task.id || seat.status === 'busy') {
          seat.status = 'idle';
          seat.currentTaskId = null;
          seat.idleSince = iso(now);
        }
      }
      updateScoreboard(state, task, now);
      addExperience(state, task, now, this.maxExperiences);
      const reg = this.#registerStuckRescue(task, now, 'auto-stuck-150');
      const stuckDetail = `${sid || '席位'} 超过预计 ${Math.round(STUCK_FACTOR * 100)}% 未完成，已标卡住并释放锁（${released.join('、') || '无锁'}），已登记卡住互助 ${reg.id}（候选互助席位：${reg.candidateSeatIds.join('、') || '暂无'}，可派互助席位或开会议互助）。`;
      addDecision(state, {
        kind: 'stuck',
        title: `任务卡住：${task.title}`,
        detail: stuckDetail,
        taskId: task.id,
        suggestedAction: 'meeting',
      }, now, this.maxDecisions);
      this.recordIssue({
        category: ISSUE_CATEGORIES.STUCK,
        kind: 'auto-stuck',
        taskId: task.id,
        taskTitle: task.title,
        seatId: sid || null,
        detail: stuckDetail,
        meta: { releasedLocks: released, etaMinutes: task.etaMinutes },
      }, now);
      pushMobileNotification(state, { kind: 'task-stuck', title: `任务卡住：${task.title}`, detail: stuckDetail, taskId: task.id, seatId: sid || null }, now);
      result.stuck.push(task.id);
      result.changed = true;
      if (state.settings.autoRescueDispatch === true) {
        const autoR = this.rescueTaskNow(task.id, { auto: true, allowHeartbeatFallback: false }, now);
        if (autoR.action === 'switch' && !autoR.alreadyActive) {
          result.rescues.push({ taskId: task.id, helperTaskId: autoR.helperTaskId, seatId: autoR.seatId });
          result.changed = true;
        }
      }
    }
    // 2) 冲突队列：锁释放后按 FIFO 出队
    const promoted = promoteQueued(state, now);
    if (promoted.length) {
      result.promoted.push(...promoted);
      result.changed = true;
    }
    // 2b) 溢出执行位分流（在普通 5 分钟空闲领活之前跑；待办已把 priority='error' 排最前 → 实况 error 先接）
    for (const candidate of queuedTasks(state, 'todo').filter((t) => t.isOverflow)) {
      const plan = planOverflowForTask(state, candidate, now);
      if (plan.wait) continue; // 执行位满：保留在待办栏原队列位置
      const conflicts = findLockConflicts(state, taskLockKeys(candidate), candidate.id);
      if (conflicts.length) {
        result.skipped.push({
          seatId: plan.seatId,
          taskId: candidate.id,
          title: candidate.title,
          waitingFor: conflicts[0],
          keys: conflicts.map((c) => c.key),
          reason: 'overflow-lock-conflict-skip',
        });
        continue; // 锁冲突不硬抢，跳过试下一条溢出任务
      }
      candidate.lane = plan.lane ?? null;
      const locks = this.#assignToSeat(candidate, plan.seatId, now, 'overflow-route');
      if (!locks) { candidate.lane = null; continue; }
      candidate.overflowRoute = {
        target: plan.target,
        seatId: plan.seatId,
        lane: plan.lane ?? null,
        laneKey: plan.laneKey || null,
        label: candidate.label,
        reason: plan.reason,
        at: iso(now),
      };
      candidate.updatedAt = iso(now);
      result.overflowAssigned.push({
        taskId: candidate.id,
        seatId: plan.seatId,
        lane: plan.lane ?? null,
        laneKey: plan.laneKey || null,
        label: candidate.label,
        labelText: taskLabelText(candidate.label),
        priority: candidate.priority || null,
        target: plan.target,
        reason: plan.reason,
        locks,
      });
      result.changed = true;
    }
    // 3) 拉满所有在线空闲 AI 席位主动接活（autoClaimAllIdle=true 默认：看全部待办积压、不等 5 分钟/不等点名派单；false 退回 5 分钟且只领普通待办）
    const idle = idleSeats(state, now);
    const autoAllIdle = gearSettings(state).autoClaimAllIdle;
    const claimSeats = autoAllIdle ? idleOnlineSeats(state, now) : idle;
    const dedicatedSeatIds = dedicatedOverflowSeatIds();
    const maxExecSlots = gearSettings(state).executorSlots;
    const sizeBatch = []; // 本轮普通执行位已派任务的大小序列 [{ taskId, size }]
    const passedHeavy = new Map(); // 本轮因轻重配比被穿插跳过的重任务候选 taskId -> { task, reasonCode, reason }
    const initialHeavyOutsideBatch = state.tasks.filter((t) => ACTIVE_STATES.has(t.status) && t.seatId && !dedicatedSeatIds.has(t.seatId) && ensureTaskSize(t, now).size === 'heavy').length;
    for (let seatIdx = 0; seatIdx < claimSeats.length; seatIdx += 1) {
      const seatRow = claimSeats[seatIdx];
      const isDedicated = dedicatedSeatIds.has(seatRow.seatId);
      // 六个普通执行位随时拉满：普通执行席位在跑数达到 executorSlots（默认 6）即停，多余待办留队列等补位
      if (autoAllIdle && !isDedicated && activeExecutorCount(state) >= maxExecSlots) continue;
      if (activeTaskOfSeat(state, seatRow.seatId)) continue;
      const allTodo = queuedTasks(state, 'todo');
      const todo = autoAllIdle ? allTodo : allTodo.filter((t) => !t.isOverflow);
      const freeCandidates = [];
      for (const candidate of todo) {
        ensureTaskSize(candidate, now);
        const conflicts = findLockConflicts(state, taskLockKeys(candidate), candidate.id);
        if (conflicts.length) {
          result.skipped.push({
            seatId: seatRow.seatId,
            taskId: candidate.id,
            title: candidate.title,
            waitingFor: conflicts[0],
            keys: conflicts.map((c) => c.key),
            reason: 'lock-conflict-skip-next',
          });
          continue;
        }
        freeCandidates.push(candidate);
      }
      if (!freeCandidates.length) continue;
      const hasLightAnywhere = todo.some((t) => ensureTaskSize(t, now).size === 'light');
      const choice = chooseTaskForSeat({
        freeCandidates,
        batch: sizeBatch,
        lastTaskSize: state.seats[seatRow.seatId]?.lastTaskSize || null,
        hasLightAnywhere,
        activeHeavyOutsideBatch: initialHeavyOutsideBatch,
      });
      if (!choice) continue;
      if (!choice.defer) {
        const later = claimSeats.slice(seatIdx + 1).filter((r) => !activeTaskOfSeat(state, r.seatId));
        const myRisk = forecastSeatHealth(state, seatRow.seatId, now);
        // 避让只在待办不够分时生效：积压够多时高风险/付费席位照常拉满，不闲置
        if (myRisk.level === 'high'
          && later.filter((r) => forecastSeatHealth(state, r.seatId, now).level !== 'high').length >= freeCandidates.length) continue;
        if (choice.task.size === 'light' && seatCostTier(state, seatRow.seatId).tier === 'paid'
          && later.filter((r) => seatCostTier(state, r.seatId).tier === 'free' && forecastSeatHealth(state, r.seatId, now).level !== 'high').length
            >= freeCandidates.filter((c) => c.size === 'light').length) continue;
      }
      if (choice.defer) {
        for (const c of freeCandidates.filter((x) => x.size === 'heavy')) {
          if (!passedHeavy.has(c.id)) passedHeavy.set(c.id, { task: c, reasonCode: choice.reasonCode, reason: choice.reason });
        }
        continue;
      }
      const next = choice.task;
      for (const c of freeCandidates) {
        if (c.size === 'heavy' && c.id !== next.id && !passedHeavy.has(c.id)) {
          passedHeavy.set(c.id, {
            task: c,
            reasonCode: 'size-balance-pass-over',
            reason: '本轮轻重配比优先派轻任务穿插（重任务不扎堆/轻量不少于一半），该重任务暂留待办等轻任务补足搭配',
          });
        }
      }
      ensureTaskSize(next, now);
      const batchLight = sizeBatch.filter((b) => b.size === 'light').length + (next.size === 'light' ? 1 : 0);
      const sizeCtx = {
        batchLight,
        batchHeavy: sizeBatch.length + 1 - batchLight,
        singleHeavy: Boolean(choice.singleHeavy),
        reasonNote: choice.reasonNote || null,
      };
      const locks = this.#assignToSeat(next, seatRow.seatId, now, 'idle-auto-claim', sizeCtx);
      if (!locks) continue;
      sizeBatch.push({ taskId: next.id, size: next.size });
      result.autoClaimed.push({ taskId: next.id, seatId: seatRow.seatId, locks, size: next.size, sizeText: next.sizeText, singleHeavy: Boolean(choice.singleHeavy) });
      result.changed = true;
    }
    // 3a) 大小评估重任务暂缓写调度日志（mode=size-defer）：收集本轮被轻重配比穿插跳过且仍留在待办的重任务，按签名幂等去重
    const finalBatchLight = sizeBatch.filter((b) => b.size === 'light').length;
    const finalBatchHeavy = sizeBatch.length - finalBatchLight;
    for (const [tid, info] of passedHeavy) {
      const cur = state.tasks.find((t) => t.id === tid);
      if (!cur || cur.status !== TASK_STATES.TODO || result.sizeDeferred.length >= 50) continue;
      result.sizeDeferred.push({
        taskId: cur.id,
        title: cur.title,
        size: 'heavy',
        sizeText: '重量',
        reasonCode: info.reasonCode,
        reason: info.reason,
        batchLight: finalBatchLight,
        batchHeavy: finalBatchHeavy,
        signature: `${info.reasonCode}|${finalBatchLight}|${finalBatchHeavy}`,
      });
    }
    if (result.sizeDeferred.length) {
      const deferMap = { ...(state.sizeDeferLogged || {}) };
      const todoIdSet = new Set(state.tasks.filter((t) => t.status === TASK_STATES.TODO).map((t) => t.id));
      for (const k of Object.keys(deferMap)) if (!todoIdSet.has(k)) delete deferMap[k];
      for (const d of result.sizeDeferred) {
        if (deferMap[d.taskId] === d.signature) continue;
        deferMap[d.taskId] = d.signature;
        const dt = state.tasks.find((t) => t.id === d.taskId);
        this.recordDispatchLog({
          mode: 'size-defer',
          taskId: d.taskId,
          taskTitle: d.title,
          seatId: null,
          size: 'heavy',
          sizeText: '重量',
          sizeScore: dt?.sizeEval?.score ?? null,
          detail: `重任务暂缓派发（重任务不扎堆/至少一半轻量）：${d.reason}；本批当前轻 ${d.batchLight}/重 ${d.batchHeavy}，任务保留待办队列位置等待轻任务搭配或后续执行位空出`,
        }, now);
        result.changed = true;
      }
      state.sizeDeferLogged = deferMap;
      result.changed = true;
    }
    // 3b) 空闲自主巡检：没领到任务（或无可领待办）的空闲席位做一次安全小优化，改动留痕可回滚
    for (const seatRow of idle) {
      if (activeTaskOfSeat(state, seatRow.seatId)) continue;
      const record = this.#runInspectionForSeat(seatRow.seatId, now);
      if (record) {
        result.optimized.push({ seatId: seatRow.seatId, optimizationId: record.id, optId: record.optId, title: record.title, detail: record.detail });
        result.changed = true;
      }
    }
    // 3c) 锁冲突跳过写入每日问题日志（同一跳过组合不重复刷日志）
    const skipKeys = result.skipped.map((x) => `${x.seatId}|${x.taskId}|${x.waitingFor?.key || ''}|${x.waitingFor?.ownerTaskId || ''}`);
    const prevSkip = new Set(state.lastSkipIssueKeys || []);
    for (const x of result.skipped) {
      const sig = `${x.seatId}|${x.taskId}|${x.waitingFor?.key || ''}|${x.waitingFor?.ownerTaskId || ''}`;
      if (prevSkip.has(sig)) continue;
      this.recordIssue({
        category: ISSUE_CATEGORIES.LOCK_CONFLICT,
        kind: 'skip-next',
        taskId: x.taskId,
        taskTitle: x.title,
        seatId: x.seatId,
        detail: `席位 ${x.seatId} 空闲自动领活跳过锁冲突任务 ${x.taskId}（等待 ${x.waitingFor?.ownerSeatId || '未知席位'} 的任务 ${x.waitingFor?.ownerTaskId || '?'} 占用 ${x.waitingFor?.key || ''}）`,
        meta: { waitingFor: x.waitingFor, keys: x.keys },
      }, now);
    }
    if (skipKeys.join('\n') !== (state.lastSkipIssueKeys || []).join('\n')) {
      state.lastSkipIssueKeys = skipKeys;
      result.changed = true;
    }
    // 4) 待办超 6 提示拆分请示（回落后自动关闭旧卡片）
    const split = evaluateSplit(state, now);
    result.split = split.decision;
    if (split.changed) result.changed = true;
    if (split.created) {
      this.recordIssue({
        category: ISSUE_CATEGORIES.ISSUE,
        kind: 'split-hint',
        detail: `待办（含冲突排队）${split.pending} 条超过 ${SPLIT_PENDING_THRESHOLD} 条，提示拆分或请示`,
      }, now);
    }
    if (result.overflowAssigned.length) {
      state.lastOverflow = { at: iso(now), assigned: result.overflowAssigned };
      result.changed = true;
    }
    if (result.skipped.length || result.autoClaimed.length || result.overflowAssigned.length || result.stuck.length || result.promoted.length || result.optimized.length || result.sizeDeferred.length) {
      state.lastTick = {
        at: iso(now),
        skipped: result.skipped,
        autoClaimed: result.autoClaimed,
        sizeDeferred: result.sizeDeferred,
        overflowAssigned: result.overflowAssigned,
        stuck: result.stuck,
        promoted: result.promoted,
        optimized: result.optimized,
      };
      result.changed = true;
    }
    // 5) 经验同步共享区（失败不阻断调度）
    const shared = this.syncExperiencesToShared(now);
    result.sharedSynced = shared.synced;
    if (shared.synced) result.changed = true;
    // 6) 夜里汇总触发：只在夜间静默窗口内且今夜未跑过时由 Muse 自主执行（本地写文件，不外呼模型）
    if (this.sharedSync) {
      try {
        const nightRes = this.sharedSync.maybeRunNightly(now);
        result.nightlySharedSync = nightRes.ran ? { ran: true, nightKey: nightRes.nightKey } : { ran: false };
        if (nightRes.ran) result.changed = true;
      } catch (error) {
        this.log({ at: iso(now), action: 'shared-sync-nightly-failed', error: error?.message || String(error) });
      }
    }
    if (result.changed) this.save();
    return result;
  }

  /** 派发前大小评估与分配预览（纯读不改状态、不派活）：传 items 评估拟定任务组，不传则评估当前 todo 队列对当前在线空闲普通执行位的分配。 */
  planSizeAllocation(opts = {}, now = this.now()) {
    const items = opts.items;
    let candidates;
    if (Array.isArray(items) && items.length) {
      if (items.length > 100) throw new SchedulerError('单次最多评估 100 条任务', 'items', 400, 'size-plan-too-many');
      candidates = items.map((raw, i) => {
        const title = str(raw?.title, 200) || `待评估任务 ${i + 1}`;
        const brief = str(raw?.brief, 4000);
        const etaRaw = raw?.etaMinutes === undefined || raw?.etaMinutes === null || raw?.etaMinutes === '' ? 10 : Number(raw.etaMinutes);
        if (!Number.isFinite(etaRaw) || etaRaw <= 0 || etaRaw > MAX_ETA_MINUTES) {
          throw new SchedulerError(`第 ${i + 1} 条 etaMinutes 必须是 1~${MAX_ETA_MINUTES} 的分钟数`, 'etaMinutes', 400, 'bad-eta');
        }
        const label = classifyTaskLabel({ label: raw?.label, title, brief });
        const pseudo = {
          id: str(raw?.id, 60) || `draft-${i + 1}`,
          title,
          brief,
          etaMinutes: etaRaw,
          files: normalizeFiles(raw?.files),
          label,
          tags: Array.isArray(raw?.tags) ? raw.tags.map((x) => str(x, 30)).filter(Boolean).slice(0, 8) : [label],
          priority: raw?.priority === 'error' ? 'error' : null,
          status: TASK_STATES.TODO,
          createdAt: iso(now + i),
        };
        ensureTaskSize(pseudo, now);
        return pseudo;
      });
      candidates.sort((a, b) => Number(b.priority === 'error') - Number(a.priority === 'error') || Date.parse(a.createdAt) - Date.parse(b.createdAt));
    } else {
      const limit = Math.max(1, Math.min(50, Number(opts.limit) || 30));
      candidates = queuedTasks(this.state, 'todo').slice(0, limit);
      for (const t of candidates) ensureTaskSize(t, now);
    }
    const dedicated = dedicatedOverflowSeatIds();
    let seatIds;
    if (Array.isArray(opts.seatIds) && opts.seatIds.length) {
      seatIds = [...new Set(opts.seatIds.map((s) => str(s, 80)).filter(Boolean))];
    } else {
      seatIds = idleOnlineSeats(this.state, now).map((s) => s.seatId).filter((id) => !dedicated.has(id));
    }
    const gear = gearSettings(this.state);
    const activeExec = activeExecutorCount(this.state);
    const hasExplicitSeats = Array.isArray(opts.seatIds) && opts.seatIds.length > 0;
    const maxCount = hasExplicitSeats ? Math.min(seatIds.length, gear.executorSlots) : Math.max(0, gear.executorSlots - activeExec);
    const seatOrderForSim = seatIds.slice(0, maxCount);
    const lastTaskSizeBySeat = {};
    for (const sid of seatOrderForSim) lastTaskSizeBySeat[sid] = this.state.seats[sid]?.lastTaskSize || null;
    const activeHeavyOutsideBatch = this.state.tasks.filter((t) => ACTIVE_STATES.has(t.status) && t.seatId && !dedicated.has(t.seatId) && ensureTaskSize(t, now).size === 'heavy').length;
    const sim = simulateSizeAllocation({
      candidates,
      seatIds: seatOrderForSim,
      lastTaskSizeBySeat,
      maxCount: seatOrderForSim.length,
      activeHeavyOutsideBatch,
      isConflictFree: (task) => findLockConflicts(this.state, taskLockKeys(task), task.id).length === 0,
    });
    const l = sim.assignments.filter((a) => a.size === 'light').length;
    const h = sim.assignments.filter((a) => a.size === 'heavy').length;
    return {
      ok: true,
      at: iso(now),
      rules: {
        heavyThreshold: HEAVY_SCORE_THRESHOLD,
        heavyText: '评分≥50 判重量：预计耗时、文件数、说明长度、重任务关键词、编程标签加权',
        mixRule: '重任务不扎堆（同席位上一单重优先派轻，批次内轻重穿插）；单轮多席位派发轻量数不少于重任务数；无轻可搭且仅剩 1 个执行位时单重兜底',
      },
      executorSlots: gear.executorSlots,
      activeExecutors: activeExec,
      seatIds,
      candidates: candidates.map((t) => ({ id: t.id, title: t.title, etaMinutes: t.etaMinutes, label: t.label, size: t.size, sizeText: t.sizeText, sizeEval: clone(t.sizeEval), queuePosition: t.queuePosition ?? null })),
      ...sim,
      summary: {
        candidateCount: candidates.length,
        seatCount: Math.min(seatIds.length, maxCount),
        assignedCount: sim.assignments.length,
        lightAssigned: l,
        heavyAssigned: h,
        lightShare: l + h > 0 ? Number(((l / (l + h)) * 100).toFixed(1)) : null,
        deferredCount: sim.deferred.length,
      },
    };
  }

  /**
   * 互助候选席位（排除原席位由调用方/内部共同保证、排除 neon/muse/astra 专用溢出位）：
   * 1) 真探活验证通过的 idle 普通席位优先（seat.probe.status==='ok' 且 okAt 在 RESCUE_PROBE_TTL_MS 内）；
   * 2) allowHeartbeatFallback=true 时，再用 120s 自报心跳在线的 idle 普通席位补足（带 verified:false 标记，不冒充真探活）。
   */
  #rescueCandidates(now, allowHeartbeatFallback = true, originSeatId = null) {
    const dedicated = dedicatedOverflowSeatIds();
    const base = idleOnlineSeats(this.state, now).filter((r) => r.seatId !== originSeatId && !dedicated.has(r.seatId));
    const out = [];
    for (const r of base) {
      const seat = this.state.seats[r.seatId];
      // 最近探活明确失败的席位一票否决：即使 allowHeartbeatFallback=true 也不作为互助候选
      if (seatProbeHealth(seat, now, { ttlMs: RESCUE_PROBE_TTL_MS }).presenceSource === 'probe-failed') continue;
      const verified = seatProbeHealth(seat, now, { ttlMs: RESCUE_PROBE_TTL_MS }).verifiedOnline;
      if (verified || allowHeartbeatFallback) out.push({ seatId: r.seatId, idleMs: r.idleMs, verified });
    }
    return out.sort((a, b) => Number(b.verified) - Number(a.verified) || b.idleMs - a.idleMs);
  }

  #stuckTimingOf(task, now) {
    const ev = evaluateStuckRescue(task, now);
    return {
      stuckAt: task.stuckAt || task.blockedAt || null,
      stuckSinceMs: ev.stuckSinceMs ?? null,
      stuckDurationMs: ev.action === 'stuck' ? ev.stuckDurationMs : 0,
      elapsedMs: ev.elapsedMs ?? null,
      overdueByMs: ev.overdueByMs ?? 0,
    };
  }

  /** 登记卡住互助待办（幂等：同一原任务最多一条 pending/assigned 活动记录，重复触发只刷新计时与候选不重复建行）。 */
  #registerStuckRescue(task, now, origin = 'manual') {
    const state = this.state;
    if (!task.stuckAt) task.stuckAt = task.blockedAt || task.finishedAt || iso(now);
    if (!task.blockedAt) task.blockedAt = task.stuckAt;
    const timing = this.#stuckTimingOf(task, now);
    const candidates = this.#rescueCandidates(now, true, task.seatId || null).slice(0, 5);
    let rec = state.pendingRescues.find((r) => r.taskId === task.id && (r.status === 'pending' || r.status === 'assigned')) || null;
    if (rec) {
      Object.assign(rec, { stuckDurationMs: timing.stuckDurationMs, overdueByMs: timing.overdueByMs, elapsedMs: timing.elapsedMs, candidateSeatIds: candidates.map((c) => c.seatId), updatedAt: iso(now) });
    } else {
      rec = {
        id: `rs-${++state.seq}`,
        taskId: task.id,
        title: task.title,
        originalSeatId: task.seatId || null,
        stuckAt: task.stuckAt,
        stuckDurationMs: timing.stuckDurationMs,
        elapsedMs: timing.elapsedMs,
        overdueByMs: timing.overdueByMs,
        origin,
        status: 'pending',
        candidateSeatIds: candidates.map((c) => c.seatId),
        helperTaskId: null,
        helpTopic: `[互助] ${task.title}`,
        helpRequestedAt: task.stuckAt,
        registeredAt: iso(now),
        createdAt: iso(now),
        updatedAt: iso(now),
        resolution: '',
        resolvedAt: null,
      };
      state.pendingRescues.unshift(rec);
      if (state.pendingRescues.length > MAX_PENDING_RESCUES) state.pendingRescues.length = MAX_PENDING_RESCUES;
    }
    task.rescue = {
      ...(task.rescue || {}),
      requestId: rec.id,
      status: rec.status,
      stuckDurationMs: timing.stuckDurationMs,
      candidateSeatIds: rec.candidateSeatIds,
      updatedAt: iso(now),
    };
    if (!Array.isArray(task.rescueNotes)) task.rescueNotes = [];
    return rec;
  }

  /** 互助子任务报 done：把互助结论回写到原任务 rescueNotes，关闭对应互助待办与 open 的 stuck 互助卡。 */
  #recordRescueDelivery(helperTask, now) {
    const state = this.state;
    const parent = state.tasks.find((t) => t.id === helperTask.parentTaskId);
    const resolution = `互助席位 ${helperTask.seatId} 经任务 ${helperTask.id} 交付方案：${str(helperTask.conclusion || '已协助处理', 200)}`;
    const delivery = { helperTaskId: helperTask.id, seatId: helperTask.seatId, conclusion: helperTask.conclusion || '', at: iso(now) };
    if (parent) {
      if (!Array.isArray(parent.rescueNotes)) parent.rescueNotes = [];
      parent.rescueNotes.unshift(delivery);
      if (parent.rescueNotes.length > 10) parent.rescueNotes.length = 10;
      parent.rescue = { ...(parent.rescue || {}), status: 'help-delivered', deliveredAt: iso(now), lastHelperTaskId: helperTask.id, lastHelperSeatId: helperTask.seatId };
      parent.updatedAt = iso(now);
    }
    for (const r of state.pendingRescues) {
      if (r.taskId === helperTask.parentTaskId && (r.status === 'pending' || r.status === 'assigned')) {
        r.status = 'resolved';
        r.resolvedAt = iso(now);
        r.updatedAt = iso(now);
        r.resolution = resolution;
        r.helperTaskId = r.helperTaskId || helperTask.id;
      }
    }
    let closedCards = 0;
    for (const d of state.decisions) {
      if (d.status === 'open' && d.kind === 'stuck' && d.taskId === helperTask.parentTaskId) {
        d.status = 'resolved';
        d.resolvedAt = iso(now);
        d.updatedAt = iso(now);
        d.resolution = resolution;
        closedCards += 1;
      }
    }
    this.recordIssue({
      category: ISSUE_CATEGORIES.ISSUE,
      kind: 'rescue-delivered',
      taskId: helperTask.parentTaskId,
      taskTitle: parent?.title || helperTask.title,
      seatId: helperTask.seatId,
      detail: `互助闭环：${resolution}（回写原任务 ${helperTask.parentTaskId} rescueNotes，自动关闭互助卡 ${closedCards} 张）`,
      meta: { helperTaskId: helperTask.id, helperSeatId: helperTask.seatId, closedCards },
    }, now);
    return { parentTaskId: helperTask.parentTaskId, parentFound: Boolean(parent), resolution, closedCards };
  }

  #closeRescuesOnDone(task, now) {
    for (const r of this.state.pendingRescues) {
      if (r.taskId === task.id && (r.status === 'pending' || r.status === 'assigned')) {
        r.status = 'closed';
        r.resolvedAt = iso(now);
        r.updatedAt = iso(now);
        r.resolution = '原任务已报 done，互助请求闭环';
      }
    }
    if (task.rescue) task.rescue = { ...task.rescue, status: 'closed', closedAt: iso(now) };
  }

  /**
   * 立即对卡住任务执行互助：优先真派互助子任务给可用空闲普通席位（mode=rescue-assist，写调度日志）；
   * 带原文件锁先试，全部候选锁冲突则退回只读排查互助（不占原文件写锁）；实在无可用席位返回 action:'help' 互助求助。
   * 幂等：已有活跃互助子任务时不重复派第二个。
   */
  rescueTaskNow(taskIdInput, opts = {}, now = this.now()) {
    const state = this.state;
    const taskId = str(taskIdInput, 100);
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) throw new SchedulerError(`任务不存在：${taskId}`, 'taskId', 404, 'task-not-found');
    if (!['stuck', 'blocked', 'failed'].includes(task.status)) {
      throw new SchedulerError(`任务 ${taskId} 当前状态为 ${task.status}，不是卡住/受阻状态，不能触发卡住互助`, 'taskId', 400, 'task-not-stuck');
    }
    if (!task.stuckAt) task.stuckAt = task.blockedAt || task.finishedAt || iso(now);
    task.blockedAt = task.blockedAt || task.stuckAt;
    const timing = this.#stuckTimingOf(task, now);
    const existingActive = state.tasks.find((t) => t && t.isRescue && t.parentTaskId === task.id && ACTIVE_STATES.has(t.status));
    if (existingActive) {
      this.#registerStuckRescue(task, now, opts.auto ? 'auto-tick' : 'manual');
      this.save();
      return {
        ok: true, action: 'switch', alreadyActive: true, helperTaskId: existingActive.id, seatId: existingActive.seatId,
        timing, record: state.pendingRescues.find((r) => r.taskId === task.id && ['pending', 'assigned'].includes(r.status)) || null,
        message: `原任务已有进行中的互助单 ${existingActive.id}（${existingActive.seatId}），不重复派单`,
      };
    }

    const originSeat = task.seatId || null;
    let candidates = [];
    if (opts.seatId) {
      const want = str(opts.seatId, 80);
      if (want === originSeat) throw new SchedulerError('互助席位不能与原卡住席位相同', 'seatId', 400, 'rescue-same-seat');
      if (dedicatedOverflowSeatIds().has(want)) throw new SchedulerError(`席位 ${want} 为溢出专用位，不做卡住互助目标席位`, 'seatId', 400, 'rescue-dedicated-seat');
      const st = state.seats[want];
      if (!st || !seatIsOnline(state, want, now)) throw new SchedulerError(`指定互助席位 ${want} 当前不在线（超心跳 TTL）`, 'seatId', 409, 'rescue-seat-offline');
      if (st.status !== 'idle' || activeTaskOfSeat(state, want)) throw new SchedulerError(`指定互助席位 ${want} 当前正忙（有在途任务）`, 'seatId', 409, 'rescue-seat-busy');
      const stPh = seatProbeHealth(st, now, { ttlMs: RESCUE_PROBE_TTL_MS });
      if (stPh.presenceSource === 'probe-failed') throw new SchedulerError(`指定互助席位 ${want} 最近探活失败（${stPh.failReason || 'probe-failed'}），拒绝派互助`, 'seatId', 409, 'rescue-seat-probe-failed');
      const verified = stPh.verifiedOnline;
      candidates = [{ seatId: want, idleMs: 0, verified }];
    } else {
      const allowHb = opts.allowHeartbeatFallback !== undefined ? opts.allowHeartbeatFallback !== false : opts.auto !== true;
      candidates = this.#rescueCandidates(now, allowHb, originSeat);
    }

    const eta = Math.max(5, Math.min(30, Math.round((Number(task.etaMinutes) || 15) / 2)));
    const makeHelper = (cand, readOnly) => ({
      id: `t-${++state.seq}`,
      title: `[互助] ${String(task.title || task.id).replace(/^\[互助\]\s*/, '')}`.slice(0, 200),
      brief: readOnly
        ? `互助处理卡住任务 ${task.id}（原席位 ${originSeat}，已卡住 ${Math.round(timing.stuckDurationMs / 1000)} 秒，原因：${task.conclusion || task.blockedReason || '超时卡住'}）。原文件锁暂被占用或转为只读协助：请只读排查根因并给出可执行解决步骤，回报 done 时写明方案（不要直接改原文件）。`
        : `互助接手处理卡住任务 ${task.id}（原席位 ${originSeat}，已卡住 ${Math.round(timing.stuckDurationMs / 1000)} 秒，原因：${task.conclusion || task.blockedReason || '超时卡住'}）。请在原文件基础上排查修复并回报 done 结论与解决步骤。原任务结论摘要：${String(task.conclusion || '').slice(0, 300)}`,
      etaMinutes: eta,
      files: readOnly ? [] : normalizeFiles(task.files),
      label: task.label || classifyTaskLabel(task),
      isOverflow: false,
      priority: null,
      tags: ['stuck-rescue'],
      lane: null,
      overflowRoute: null,
      parentTaskId: task.id,
      isHelper: true,
      isRescue: true,
      rescueOf: task.id,
      originalSeatId: originSeat,
      helpRequestedAt: task.stuckAt,
      rescueRequestedAt: iso(now),
      stuckDurationMsAtDispatch: timing.stuckDurationMs,
      readOnlyRescue: readOnly,
      externalRef: null,
      requestedSeatId: cand.seatId,
      seatId: null,
      status: TASK_STATES.TODO,
      createdAt: iso(now),
      updatedAt: iso(now),
      queuedAt: null,
      claimedAt: null,
      startedAt: null,
      heartbeatAt: null,
      finishedAt: null,
      waitingFor: null,
      queuedBy: null,
      conclusion: '',
      note: '',
      progress: '',
      cost: null,
      helpSuggested: false,
      stuckAt: null,
      thoughtKinds: [],
    });

    const passes = [{ readOnly: false }];
    if (opts.readOnlyFallback !== false) passes.push({ readOnly: true });
    for (const pass of passes) {
      for (const cand of candidates) {
        const helper = makeHelper(cand, pass.readOnly);
        if (findLockConflicts(state, taskLockKeys(helper), helper.id).length) continue;
        state.tasks.unshift(helper);
        const locks = this.#assignToSeat(helper, cand.seatId, now, 'rescue-assist');
        if (!locks) {
          state.tasks = state.tasks.filter((x) => x.id !== helper.id);
          continue;
        }
        const rec = this.#registerStuckRescue(task, now, opts.auto ? 'auto-tick' : 'manual');
        rec.status = 'assigned';
        rec.helperTaskId = helper.id;
        rec.candidateSeatId = cand.seatId;
        rec.helperVerifiedProbe = cand.verified;
        rec.readOnly = pass.readOnly;
        rec.assignedAt = iso(now);
        rec.updatedAt = iso(now);
        task.rescue = { ...(task.rescue || {}), status: 'assigned', requestId: rec.id, helperTaskId: helper.id, helperSeatId: cand.seatId, assignedAt: iso(now), rescueCount: (task.rescue?.rescueCount || 0) + 1, helperVerifiedProbe: cand.verified };
        this.save();
        return {
          ok: true, action: 'switch', alreadyActive: false, helperTaskId: helper.id, seatId: cand.seatId,
          readOnly: pass.readOnly, helperVerifiedProbe: cand.verified, locks, timing, record: rec,
          message: `卡住互助已派出：${cand.seatId} 领互助单 ${helper.id}（${pass.readOnly ? '只读排查，不占原文件锁' : '带原文件锁协助'}；原任务已卡住 ${Math.round(timing.stuckDurationMs / 1000)} 秒）`,
        };
      }
    }

    const rec = this.#registerStuckRescue(task, now, opts.auto ? 'auto-tick' : 'manual');
    task.rescue = { ...(task.rescue || {}), status: 'waiting-helper', updatedAt: iso(now) };
    const hasOpenStuckCard = state.decisions.some((d) => d.status === 'open' && d.kind === 'stuck' && d.taskId === task.id);
    if (!hasOpenStuckCard) {
      addDecision(state, {
        kind: 'stuck',
        title: `互助求助：${task.title}`,
        detail: `任务已卡住 ${Math.round(timing.stuckDurationMs / 1000)} 秒，当前无可用空闲互助席位；请开会议互助或稍后再派互助席位。`,
        taskId: task.id,
        suggestedAction: 'meeting',
      }, now, this.maxDecisions);
    }
    this.save();
    return {
      ok: true, action: 'help', helperTaskId: null, seatId: null, reason: 'no-available-rescue-seat',
      helpTopic: rec.helpTopic, timing, record: rec,
      message: `暂无可派互助席位（排除原席位与专用位后候选为空），已保留互助待办 ${rec.id} 与求助卡片`,
    };
  }

  /** 只读查询卡住互助记录（附实时卡住计时与关联互助子任务进展，不触发 tick 不改状态）。 */
  listRescues(opts = {}, now = this.now()) {
    const limitRaw = opts.limit == null ? 50 : Number(opts.limit);
    const limit = Math.max(1, Math.min(200, Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 50));
    const status = opts.status ? str(opts.status, 20) : null;
    const all = this.state.pendingRescues
      .filter((r) => !status || r.status === status)
      .slice(0, limit)
      .map((r) => {
        const orig = this.state.tasks.find((t) => t.id === r.taskId);
        const timing = orig ? this.#stuckTimingOf(orig, now) : { stuckDurationMs: r.stuckDurationMs };
        const helperTasks = this.state.tasks
          .filter((t) => t && t.isRescue && t.parentTaskId === r.taskId)
          .map((t) => ({ id: t.id, seatId: t.seatId, status: t.status, readOnly: Boolean(t.readOnlyRescue), conclusion: t.conclusion || '', createdAt: t.createdAt || null }));
        return {
          ...clone(r),
          liveStuckDurationMs: timing.stuckDurationMs,
          originalStatus: orig?.status || null,
          rescueNotes: Array.isArray(orig?.rescueNotes) ? clone(orig.rescueNotes) : [],
          helperTasks,
        };
      });
    const active = this.state.pendingRescues.filter((r) => r.status === 'pending' || r.status === 'assigned').length;
    const byStatus = {};
    for (const r of this.state.pendingRescues) byStatus[r.status] = (byStatus[r.status] || 0) + 1;
    return { count: all.length, total: this.state.pendingRescues.length, activeCount: active, byStatus, items: all };
  }

  /**
   * 发起席位真探活（写状态并落盘）：
   * - 若 opts.driverProbes 中有 id===seatId 的结果且 opts.includeDrivers!==false：直接采用真实 driver 探活结果（ok→probe.status='ok', source='driver-probe'；失败→'failed', failReason='driver-probe-failed'），driver 探活只证明驱动进程可响应，同时写 lastRealResponseAt；
   * - 否则签发一次性 bridge nonce 挑战（status='pending'，60s 过期）：已有未过期 pending 时复用原 nonce 不顶掉在途挑战；等待席位在心跳中带 probeNonce 回执。
   * 注意：不修改 seat.status、不触发任务领取。
   */
  probeSeatsNow(opts = {}, now = this.now()) {
    const state = this.state;
    const explicitSingle = opts.seatId !== undefined && opts.seatId !== null && String(opts.seatId).trim() !== '';
    let ids;
    if (explicitSingle) ids = [str(opts.seatId, 80)];
    else if (Array.isArray(opts.seatIds)) ids = [...new Set(opts.seatIds.map((s) => str(s, 80)).filter(Boolean))].slice(0, 50);
    else ids = Object.keys(state.seats || {}).slice(0, 200);
    if (explicitSingle && !state.seats[ids[0]]) {
      throw new SchedulerError(`席位不存在（尚未有过心跳或登记）：${ids[0]}`, 'seatId', 404, 'seat-not-found');
    }
    const useDrivers = opts.includeDrivers !== false && Array.isArray(opts.driverProbes);
    const results = [];
    for (const sid of ids) {
      const seat = state.seats[sid];
      if (!seat) {
        results.push({ seatId: sid, ok: false, mode: null, reason: 'seat-not-found' });
        continue;
      }
      const prevFailCount = Number(seat.probe?.failCount) || 0;
      const dp = useDrivers ? opts.driverProbes.find((d) => d && (d.id === sid || d.driverId === sid)) : null;
      let mode = 'bridge-challenge';
      let reused = false;
      if (dp) {
        mode = 'driver-probe';
        if (dp.ok === false) {
          seat.probe = {
            status: 'failed', checkedAt: iso(now), failedAt: iso(now), failReason: 'driver-probe-failed',
            source: 'driver-probe', driverId: dp.id || sid, failCount: prevFailCount + 1, detail: str(dp.detail || dp.error || '', 200),
          };
        } else {
          seat.probe = {
            status: 'ok', okAt: iso(now), checkedAt: iso(now), source: 'driver-probe', driverId: dp.id || sid, failCount: prevFailCount,
            detail: str(dp.detail || '', 200),
          };
          seat.lastRealResponseAt = iso(now);
        }
      } else {
        const existing = seat.probe && seat.probe.status === 'pending' ? seat.probe : null;
        const expMs = existing ? probeTsOf(existing.expiresAt) : null;
        if (existing && existing.nonce && expMs != null && now < expMs) {
          reused = true;
        } else {
          seat.probe = { status: 'pending', nonce: randomUUID(), issuedAt: iso(now), expiresAt: iso(now + SEAT_PROBE_CHALLENGE_TTL_MS), source: 'bridge-challenge', failCount: prevFailCount };
        }
      }
      const health = seatProbeHealth(seat, now);
      results.push({
        seatId: sid,
        ok: true,
        mode,
        reused,
        probe: clone(seat.probe),
        challenge: health.challenge,
        health,
      });
    }
    const allHealth = Object.values(state.seats || {}).map((s) => seatProbeHealth(s, now));
    this.save();
    const summary = {
      total: results.length,
      ok: results.filter((r) => r.ok !== false).length,
      driverProbe: results.filter((r) => r.mode === 'driver-probe').length,
      bridgeChallenge: results.filter((r) => r.mode === 'bridge-challenge').length,
      verifiedOnline: allHealth.filter((h) => h.verifiedOnline).length,
      selfReportOnly: allHealth.filter((h) => h.presenceSource === 'self-report-only').length,
      probeFailed: allHealth.filter((h) => h.presenceSource === 'probe-failed').length,
    };
    return { ok: true, at: iso(now), ttlMs: SEAT_PROBE_TTL_MS, challengeTtlMs: SEAT_PROBE_CHALLENGE_TTL_MS, count: results.length, summary, results };
  }

  /** 只读查询全部席位的真探活状态（不触发 tick、不改状态、不落盘）。 */
  seatProbeView(now = this.now()) {
    const items = Object.values(this.state.seats || {}).map((seat) => {
      const h = seatProbeHealth(seat, now);
      return {
        seatId: seat.seatId,
        seatStatus: seat.status || null,
        status: h.state,
        verifiedOnline: h.verifiedOnline,
        dispatchableVerified: h.dispatchableVerified && !activeTaskOfSeat(this.state, seat.seatId),
        presenceSource: h.presenceSource,
        reason: h.reason,
        probeStatus: h.probeStatus,
        probeSource: h.probeSource,
        probeAgeMs: h.probeAgeMs,
        failReason: h.failReason,
        lastHeartbeatAt: h.lastHeartbeatAt,
        heartbeatAgeMs: h.heartbeatAgeMs,
        lastRealResponseAt: seat.lastRealResponseAt || null,
        challengePending: Boolean(h.challenge),
      };
    }).sort((a, b) => Number(b.verifiedOnline) - Number(a.verifiedOnline) || String(a.seatId).localeCompare(String(b.seatId)));
    const summary = {
      total: items.length,
      verifiedOnline: items.filter((i) => i.verifiedOnline).length,
      dispatchableVerified: items.filter((i) => i.dispatchableVerified).length,
      unverifiedSelfReport: items.filter((i) => i.presenceSource === 'self-report-only').length,
      probeFailed: items.filter((i) => i.presenceSource === 'probe-failed').length,
      pendingChallenges: items.filter((i) => i.challengePending).length,
      offline: items.filter((i) => i.status === 'offline').length,
      ttlMs: SEAT_PROBE_TTL_MS,
      challengeTtlMs: SEAT_PROBE_CHALLENGE_TTL_MS,
    };
    return { at: iso(now), summary, items };
  }

  listTasksForSeat(seatIdInput, limitInput, now = this.now()) {
    this.tick(now);
    const seatId = str(seatIdInput, 80);
    const limit = Math.max(1, Math.min(50, Number(limitInput) || 20));
    const pendingCount = this.state.tasks.filter((t) => t.status === TASK_STATES.TODO).length;
    const queuedCount = this.state.tasks.filter((t) => t.status === TASK_STATES.QUEUED).length;
    const todoAll = queuedTasks(this.state, 'todo');
    const annotated = todoAll.map((t, i) => {
      const queue = queueSlot('todo', i + 1, i, todoAll.length);
      const conflicts = findLockConflicts(this.state, taskLockKeys(t), t.id);
      let experienceTips = t.experienceTips || null;
      if (!experienceTips && this.experienceLibrary) {
        try { experienceTips = this.experienceLibrary.previewForTask(t, now).tips; } catch { experienceTips = null; }
      }
      return {
        ...withQueue(taskView(t, now), queue),
        experienceTips,
        claimable: conflicts.length === 0,
        lockConflict: conflicts[0] ?? null,
      };
    });
    const tasks = annotated.slice(0, limit);
    const skippedByLock = annotated
      .filter((t) => !t.claimable)
      .map((t) => ({ taskId: t.id, title: t.title, waitingFor: t.lockConflict }));
    const nextClaimableTaskId = annotated.find((t) => t.claimable)?.id ?? null;
    const mine = seatId
      ? this.state.tasks
        .filter((t) => t.seatId === seatId && ACTIVE_STATES.has(t.status))
        .map((t) => taskView(t, now))
      : [];
    const seat = seatId ? this.state.seats[seatId] : null;
    const idleMs = seatId ? idleMsOfSeat(this.state, seatId, now) : 0;
    const splitHint = pendingCount + queuedCount > SPLIT_PENDING_THRESHOLD
      ? `待办 ${pendingCount + queuedCount} 条超过 ${SPLIT_PENDING_THRESHOLD} 条，请拆分或请示`
      : null;
    const ph = seat ? seatProbeHealth(seat, now) : null;
    return {
      seatId: seatId || null,
      seat: seat ? clone(seat) : null,
      probeHealth: ph,
      probeChallenge: ph?.challenge || null,
      online: seatId ? seatIsOnline(this.state, seatId, now) : null,
      idleMs,
      canClaim: idleMs >= IDLE_CLAIM_MS,
      canAutoClaimNow: Boolean(seat && seat.status === 'idle' && (idleMs >= IDLE_CLAIM_MS || gearSettings(this.state).autoClaimAllIdle) && !activeTaskOfSeat(this.state, seatId)),
      tasks,
      mine,
      pendingCount,
      queuedCount,
      splitHint,
      nextClaimableTaskId,
      skippedByLock,
    };
  }

  getDecision(idInput) {
    const id = str(idInput, 60);
    return this.state.decisions.find((d) => d.id === id) || null;
  }

  resolveDecision(idInput, resolution, now = this.now()) {
    const id = str(idInput, 60);
    if (!id) throw new SchedulerError('缺少 decisionId', 'decisionId', 400, 'decision-required');
    const decision = this.state.decisions.find((d) => d.id === id);
    if (!decision) throw new SchedulerError(`判断卡片不存在：${id}`, 'decisionId', 404, 'decision-not-found');
    if (decision.status !== 'open') return clone(decision);
    decision.status = 'resolved';
    decision.resolvedAt = iso(now);
    decision.resolution = str(resolution, 500) || '已处理';
    this.save();
    return clone(decision);
  }

  recordMeeting({ topic, roomId, decisionId = null, resolution = '', now = this.now() } = {}) {
    let decision = null;
    if (decisionId) decision = this.resolveDecision(decisionId, resolution || `已开会议 ${roomId || ''}`.trim(), now);
    const exp = {
      id: `e-${++this.state.seq}`,
      taskId: decision?.taskId ?? null,
      seatId: null,
      outcome: 'meeting',
      title: `会议裁决：${str(topic, 200) || '未命名会议'}`,
      detail: `已开会议${roomId ? ` ${roomId}` : ''}${resolution ? `（${resolution}）` : ''}`,
      at: iso(now),
    };
    this.state.experiences.unshift(exp);
    if (this.state.experiences.length > this.maxExperiences) this.state.experiences.length = this.maxExperiences;
    this.syncExperiencesToShared(now);
    this.save();
    return { decision, experience: exp };
  }

  listExperiences(limitInput) {
    const limit = Math.max(1, Math.min(100, Number(limitInput) || 30));
    return this.state.experiences.slice(0, limit).map(clone);
  }

  // ---------------------------------------------------------------- 每日问题日志
  issueLogFile(day) {
    return this.issueLogDir ? join(this.issueLogDir, `${day}.jsonl`) : null;
  }

  /** 记录一条问题：卡住 / 锁冲突 / 其他问题，按本地日期追加到 issueLogDir/YYYY-MM-DD.jsonl。 */
  recordIssue(input = {}, now = this.now()) {
    const day = dayKey(now);
    const validCategories = Object.values(ISSUE_CATEGORIES);
    const category = validCategories.includes(input.category) ? input.category : ISSUE_CATEGORIES.ISSUE;
    const entry = {
      at: iso(now),
      day,
      category,
      kind: str(input.kind, 60) || category,
      taskId: input.taskId ? str(input.taskId, 100) : null,
      taskTitle: input.taskTitle ? str(input.taskTitle, 200) : null,
      seatId: input.seatId ? str(input.seatId, 80) : null,
      detail: str(input.detail, 1000),
    };
    if (input.meta && typeof input.meta === 'object') entry.meta = clone(input.meta);
    if (this.issueLogDir) {
      try {
        mkdirSync(this.issueLogDir, { recursive: true });
        appendFileSync(this.issueLogFile(day), `${JSON.stringify(entry)}\n`, 'utf8');
      } catch (error) {
        this.log({ at: iso(now), action: 'muse-issue-log-failed', error: error.message });
      }
    }
    this.log({ at: iso(now), action: 'muse-issue', category: entry.category, kind: entry.kind, taskId: entry.taskId, detail: entry.detail });
    return entry;
  }

  listIssueDates() {
    if (!this.issueLogDir || !existsSync(this.issueLogDir)) return [];
    try {
      return readdirSync(this.issueLogDir)
        .filter((name) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name))
        .map((name) => name.slice(0, 10))
        .sort()
        .reverse();
    } catch { return []; }
  }

  /** 按日查询问题日志：返回该日条目（最新在前）、可选日期与分类统计。 */
  readIssues(dayInput, opts = {}) {
    const now = opts.now ?? this.now();
    const day = dayInput === undefined || dayInput === null || String(dayInput).trim() === '' ? dayKey(now) : String(dayInput).trim();
    if (!ISSUE_DAY_RE.test(day)) throw new SchedulerError('date 必须是 YYYY-MM-DD', 'date', 400, 'bad-issue-date');
    const category = opts.category ? String(opts.category).trim() : null;
    if (category && !Object.values(ISSUE_CATEGORIES).includes(category)) {
      throw new SchedulerError(`category 只能是 ${Object.values(ISSUE_CATEGORIES).join('/')}`, 'category', 400, 'bad-issue-category');
    }
    const limit = Math.max(1, Math.min(500, Number(opts.limit) || 200));
    const entries = [];
    const file = this.issueLogFile(day);
    if (file && existsSync(file)) {
      let text = '';
      try { text = readFileSync(file, 'utf8'); } catch (error) { this.log({ at: iso(now), action: 'muse-issue-read-failed', error: error.message }); }
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const e = JSON.parse(line);
          if (category && e?.category !== category) continue;
          entries.push(e);
        } catch { /* 跳过坏行 */ }
      }
    }
    const byCategory = { [ISSUE_CATEGORIES.STUCK]: 0, [ISSUE_CATEGORIES.LOCK_CONFLICT]: 0, [ISSUE_CATEGORIES.ISSUE]: 0 };
    for (const e of entries) if (byCategory[e.category] !== undefined) byCategory[e.category] += 1;
    return {
      date: day,
      dates: this.listIssueDates(),
      category: category || null,
      count: entries.length,
      byCategory,
      file: this.issueLogDir ? `${day}.jsonl` : null,
      entries: entries.slice(-limit).reverse(),
    };
  }

  // ---------------------------------------------------------------- 每日领活调度日志
  dispatchLogFile(day) {
    return this.dispatchLogDir ? join(this.dispatchLogDir, `${day}.jsonl`) : null;
  }

  /** 每次实际领到任务（#assignToSeat 成功加锁）追加一条到 dispatchLogDir/YYYY-MM-DD.jsonl；幂等重领不走这里。 */
  recordDispatchLog(input = {}, now = this.now()) {
    const day = dayKey(now);
    const mode = Object.prototype.hasOwnProperty.call(DISPATCH_CLAIM_MODES, input.mode) ? input.mode : 'manual-claim';
    const entry = {
      at: iso(now),
      day,
      mode,
      modeText: DISPATCH_CLAIM_MODES[mode],
      taskId: input.taskId ? str(input.taskId, 100) : null,
      taskTitle: input.taskTitle ? str(input.taskTitle, 200) : null,
      seatId: input.seatId ? str(input.seatId, 80) : null,
      lane: Number.isFinite(Number(input.lane)) && input.lane !== null ? Number(input.lane) : null,
      label: input.label ? str(input.label, 40) : null,
      priority: input.priority ? str(input.priority, 20) : null,
      size: input.size === 'light' || input.size === 'heavy' ? input.size : null,
      sizeText: input.sizeText ? str(input.sizeText, 10) : (input.size === 'heavy' ? '重量' : input.size === 'light' ? '轻量' : null),
      sizeScore: input.sizeScore !== null && input.sizeScore !== undefined && Number.isFinite(Number(input.sizeScore)) ? Number(input.sizeScore) : null,
      locks: Array.isArray(input.locks) ? input.locks.map((k) => str(k, 200)).filter(Boolean) : [],
      queueText: input.queueText ? str(input.queueText, 120) : null,
      detail: str(input.detail, 1000),
      ...(input.batchMix ? { batchMix: clone(input.batchMix) } : {}),
      ...(input.thought ? { thought: clone(input.thought) } : {}),
    };
    if (this.dispatchLogDir) {
      try {
        mkdirSync(this.dispatchLogDir, { recursive: true });
        appendFileSync(this.dispatchLogFile(day), `${JSON.stringify(entry)}\n`, 'utf8');
      } catch (error) {
        this.log({ at: iso(now), action: 'muse-dispatch-log-failed', error: error.message });
      }
    }
    this.log({ at: iso(now), action: 'muse-dispatch-claim', mode: entry.mode, taskId: entry.taskId, seatId: entry.seatId, queueText: entry.queueText });
    return entry;
  }

  // ---------------------------------------------------------------- 慢任务自动思考与找帮手
  /** 久未回复沉默阈值：不少于 5 分钟且不低于预计时长一半（避免长预计任务刚跑 5 分钟就过度抽调空闲席位）。 */
  #silentThresholdMs(task) {
    const etaMs = (Number(task.etaMinutes) || 0) * 60000;
    return Math.max(this.noReplyThinkMs, Number.isFinite(etaMs) && etaMs > 0 ? etaMs * 0.5 : 0);
  }

  /** 判定某任务当前命中的思考类型（未触发返回 null）。 */
  #detectThinkKind(task, now) {
    if (!ACTIVE_STATES.has(task.status)) return null;
    const ref = Date.parse(task.claimedAt || task.startedAt || task.createdAt || '');
    const etaMs = (Number(task.etaMinutes) || 0) * 60000;
    if (!Number.isFinite(ref)) return null;
    // 已超 150% 的交给既有 stuck 回收，不在慢任务思考里重复处置
    if (etaMs > 0 && now - ref > etaMs * STUCK_FACTOR) return null;
    const lastReplyMs = Date.parse(task.lastReportAt || task.claimedAt || task.startedAt || task.createdAt || '');
    const kinds = Array.isArray(task.thoughtKinds) ? task.thoughtKinds : [];
    if (Number.isFinite(lastReplyMs) && now - lastReplyMs >= this.#silentThresholdMs(task) && !kinds.includes('no-reply')) return 'no-reply';
    if (etaMs > 0 && now - ref > etaMs * this.slowThinkRatio && !kinds.includes('slow-progress')) return 'slow-progress';
    return null;
  }

  #scanThoughts(now, excludeTaskIds = new Set()) {
    const out = [];
    for (const task of [...this.state.tasks]) {
      if (!ACTIVE_STATES.has(task.status) || excludeTaskIds.has(task.id)) continue;
      const kind = this.#detectThinkKind(task, now);
      if (!kind) continue;
      out.push(this.#runThought(task, kind, now));
    }
    if (out.length) this.save();
    return out;
  }

  /** 立即对指定任务触发一次思考（force=true 可忽略阈值与同类型已思考限制，用于排查/手动发起；已结束任务不思考）。 */
  thinkTaskNow(taskIdInput, { force = false, now = this.now() } = {}) {
    const taskId = str(taskIdInput, 100);
    if (!taskId) throw new SchedulerError('缺少 taskId', 'taskId', 400, 'task-required');
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new SchedulerError(`任务不存在：${taskId}`, 'taskId', 404, 'task-not-found');
    if (!ACTIVE_STATES.has(task.status)) return { ok: true, thought: null, reason: 'task-not-active', taskId };
    let kind = this.#detectThinkKind(task, now);
    if (!kind && force) {
      const lastReplyMs = Date.parse(task.lastReportAt || task.claimedAt || task.startedAt || task.createdAt || '');
      kind = Number.isFinite(lastReplyMs) && now - lastReplyMs >= this.#silentThresholdMs(task) ? 'no-reply' : 'slow-progress';
    }
    if (!kind) return { ok: true, thought: null, reason: 'threshold-not-met', taskId };
    const record = this.#runThought(task, kind, now);
    this.save();
    return { ok: true, thought: clone(record), reason: null, taskId };
  }

  #runThought(task, kind, now) {
    const state = this.state;
    const seat = task.seatId ? state.seats[task.seatId] : null;
    const online = task.seatId ? seatIsOnline(state, task.seatId, now) : false;
    const lastReplyMs = Date.parse(task.lastReportAt || task.claimedAt || task.startedAt || task.createdAt || '');
    const silentFresh = Number.isFinite(lastReplyMs) && (now - lastReplyMs) < this.noReplyThinkMs;
    const certain = Boolean(online && kind === 'slow-progress' && task.progress && String(task.progress).trim() && silentFresh);

    let experienceTips = [];
    if (this.experienceLibrary) {
      try { experienceTips = this.experienceLibrary.selectForTask(task, { now }).tips; } catch { experienceTips = []; }
    }
    const lockKeys = taskLockKeys(task).filter((k) => state.locks[k]);
    const baseAnalysis = analyzeTaskThought({
      task, kind, now, seatOnline: online, seatLastAt: seat?.at || null, lockKeys, experienceTips, certain, noReplyThinkMs: this.#silentThresholdMs(task),
    });

    const record = {
      id: `th-${++state.seq}`,
      at: iso(now),
      kind,
      kindText: baseAnalysis.kindText,
      taskId: task.id,
      taskTitle: task.title,
      seatId: task.seatId || null,
      certain: baseAnalysis.certain,
      confidence: baseAnalysis.confidence,
      causes: baseAnalysis.causes,
      solutions: baseAnalysis.solutions,
      experienceIds: baseAnalysis.experienceIds,
      disposition: certain ? 'advise' : 'pending',
      helperTaskId: null,
      helperSeatId: null,
      meetingRequestId: null,
      decisionId: null,
    };

    // 不确定 → 找帮手：优先派在线空闲普通席位（不抢原任务文件写锁，不超额占普通执行位；已有活跃帮手时不重复加派）
    const hasActiveHelper = state.tasks.some((t) => t && t.isHelper && t.parentTaskId === task.id && ACTIVE_STATES.has(t.status));
    if (!certain && hasActiveHelper) {
      record.disposition = 'advise';
      record.existingHelperActive = true;
      record.solutions[0] = '该慢任务已有进行中的协助任务正在排查，不重复加派帮手；先沿用上述经验技巧推进并等待帮手回报';
    } else if (!certain) {
      const dedicated = dedicatedOverflowSeatIds();
      const maxExecSlots = gearSettings(state).executorSlots;
      const candidates = idleOnlineSeats(state, now).filter((r) =>
        r.seatId !== task.seatId && !dedicated.has(r.seatId) && activeExecutorCount(state) < maxExecSlots);
      for (const cand of candidates) {
        const helper = {
          id: `t-${++state.seq}`,
          title: `[思考协助] 排查 ${task.id} ${task.title}`.slice(0, 200),
          brief: `协助原任务 ${task.id}（原席位 ${task.seatId}）：\n原因：${record.causes.join('；')}\n建议：${record.solutions.slice(0, 2).join('；')}\n要求：只读排查/给解决建议并回报 running/done 结论，不要直接改原任务文件（原锁仍由 ${task.seatId} 持有）。`,
          etaMinutes: 5,
          files: [],
          source: 'auto-think',
          label: classifyTaskLabel({ title: task.title, brief: task.brief || '' }),
          isOverflow: false,
          priority: null,
          tags: ['think-helper'],
          lane: null,
          overflowRoute: null,
          parentTaskId: task.id,
          isHelper: true,
          thoughtId: record.id,
          thoughtKinds: [],
          lastThought: null,
          lastReportAt: null,
          requestedSeatId: cand.seatId,
          seatId: null,
          status: TASK_STATES.TODO,
          createdAt: iso(now),
          updatedAt: iso(now),
          queuedAt: null,
          claimedAt: null,
          startedAt: null,
          finishedAt: null,
          waitingFor: null,
          queuedBy: null,
          conclusion: '',
          note: '',
          progress: '',
          cost: null,
          helpSuggested: false,
          stuckAt: null,
          externalRef: null,
        };
        if (findLockConflicts(state, taskLockKeys(helper), helper.id).length) continue;
        state.tasks.unshift(helper);
        const locks = this.#assignToSeat(helper, cand.seatId, now, 'think-helper');
        if (!locks) {
          state.tasks = state.tasks.filter((x) => x.id !== helper.id);
          continue;
        }
        record.disposition = 'helper-seat';
        record.helperTaskId = helper.id;
        record.helperSeatId = cand.seatId;
        record.solutions[0] = `已派空闲席位 ${cand.seatId} 领协助任务 ${helper.id} 并行排查（${helper.title}；协助任务不占原任务文件写锁）`;
        this.log({ at: iso(now), action: 'muse-think-helper-assigned', taskId: task.id, helperTaskId: helper.id, seatId: cand.seatId });
        break;
      }
      // 无可用在线空闲席位可派 → 开会议求助（落持久化会议请求 + 判断卡片；由 server 层按需真实开房）
      if (record.disposition === 'pending') {
        record.disposition = 'meeting';
        const reqId = `mr-${++state.seq}`;
        record.meetingRequestId = reqId;
        record.solutions[0] = '当前无可用在线空闲普通席位可派帮手，已生成会议求助请求（可一键/显式开会议厅裁决接管、拆分或延期）';
        state.pendingMeetingRequests = state.pendingMeetingRequests || [];
        state.pendingMeetingRequests.unshift({
          id: reqId,
          thoughtId: record.id,
          taskId: task.id,
          decisionId: null, // 下方建卡片后回填
          topic: `[思考求助] ${task.title} 久未推进处置`,
          reason: record.causes.join('；'),
          status: 'pending',
          roomId: null,
          createdAt: iso(now),
          openedAt: null,
        });
        if (state.pendingMeetingRequests.length > 50) state.pendingMeetingRequests.length = 50;
      }
    }

    const dispositionText = record.disposition === 'advise'
      ? '较确定：给出原因与解决方案建议，暂不派帮手（可点卡片开会议讨论）'
      : record.disposition === 'helper-seat'
        ? `不确定找帮手：已派空闲席位 ${record.helperSeatId} 领协助任务 ${record.helperTaskId}`
        : `不确定找帮手：无空闲席位可派，已立会议求助请求 ${record.meetingRequestId}`;

    const cardDetail = `原因：${record.causes.join('；')}\n解决方式：${record.solutions.join('；')}\n处置：${dispositionText}`;
    const { decision } = addDecision(state, {
      kind: 'think',
      title: `[思考] ${record.kindText}：${task.title}`,
      detail: cardDetail,
      taskId: task.id,
      suggestedAction: 'meeting',
    }, now, this.maxDecisions);
    record.decisionId = decision.id;

    if (record.meetingRequestId) {
      const reqRow = state.pendingMeetingRequests.find((r) => r.id === record.meetingRequestId);
      if (reqRow) reqRow.decisionId = decision.id;
    }

    // 思考结论落调度日志（mode=auto-think，带结构化 thought 摘要，可按 mode 过滤）
    const doingSlot = slotOfTask(state, task, 'doing');
    const logEntry = this.recordDispatchLog({
      mode: 'auto-think',
      taskId: task.id,
      taskTitle: task.title,
      seatId: task.seatId,
      lane: task.lane ?? null,
      label: task.label || null,
      priority: task.priority || null,
      locks: lockKeys,
      queueText: doingSlot?.text || null,
      detail: `[思考 #${record.id}][${record.kindText}][置信 ${record.confidence}] 原因：${record.causes.join('；')} | 解决方式：${record.solutions.join('；')} | 处置：${dispositionText}`,
      thought: {
        id: record.id, kind, certain: record.certain, confidence: record.confidence,
        causes: record.causes, solutions: record.solutions, disposition: record.disposition,
        helperTaskId: record.helperTaskId, helperSeatId: record.helperSeatId, meetingRequestId: record.meetingRequestId, decisionId: record.decisionId,
      },
    }, now);
    record.dispatchLogAt = logEntry.at;

    task.thoughtKinds = [...new Set([...(Array.isArray(task.thoughtKinds) ? task.thoughtKinds : []), kind])];
    task.lastThought = clone(record);
    state.thoughts = state.thoughts || [];
    state.thoughts.unshift(record);
    if (state.thoughts.length > this.maxThoughts) state.thoughts.length = this.maxThoughts;
    return record;
  }

  listThoughts({ taskId, limit = 50 } = {}) {
    const tid = taskId ? String(taskId) : null;
    const n = Math.max(1, Math.min(200, Number(limit) || 50));
    return (this.state.thoughts || []).filter((t) => !tid || t.taskId === tid).slice(0, n).map(clone);
  }

  /** 返回待开会议请求（pending），供 server 层开房使用（纯读克隆，不改状态）。 */
  pendingThoughtMeetings() {
    return (this.state.pendingMeetingRequests || []).filter((r) => r.status === 'pending').map(clone);
  }

  /** 标记思考会议请求已开出房间：关闭对应思考卡片并写会议经验（复用 recordMeeting），返回更新后的请求。 */
  markThoughtMeetingOpened(requestId, roomId, now = this.now()) {
    const row = (this.state.pendingMeetingRequests || []).find((r) => r.id === requestId);
    if (!row) throw new SchedulerError(`会议请求不存在：${requestId}`, 'requestId', 404, 'meeting-request-not-found');
    if (row.status === 'opened' && row.roomId) return { ok: true, idempotent: true, request: clone(row) };
    row.status = 'opened';
    row.roomId = roomId || null;
    row.openedAt = iso(now);
    this.recordMeeting({
      topic: row.topic,
      roomId: row.roomId || '',
      decisionId: row.decisionId || null,
      resolution: row.roomId ? `已开会议 ${row.roomId}` : '已发起会议求助',
      now,
    });
    this.save();
    return { ok: true, idempotent: false, request: clone(row) };
  }

  listDispatchLogDates() {
    if (!this.dispatchLogDir || !existsSync(this.dispatchLogDir)) return [];
    try {
      return readdirSync(this.dispatchLogDir)
        .filter((name) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name))
        .map((name) => name.slice(0, 10))
        .sort()
        .reverse();
    } catch { return []; }
  }

  /** 按日查询领活调度日志：返回该日条目（最新在前）、可选来源筛选与统计。 */
  readDispatchLog(dayInput, opts = {}) {
    const now = opts.now ?? this.now();
    const day = dayInput === undefined || dayInput === null || String(dayInput).trim() === '' ? dayKey(now) : String(dayInput).trim();
    if (!ISSUE_DAY_RE.test(day)) throw new SchedulerError('date 必须是 YYYY-MM-DD', 'date', 400, 'bad-dispatch-date');
    const mode = opts.mode ? String(opts.mode).trim() : null;
    if (mode && !Object.prototype.hasOwnProperty.call(DISPATCH_CLAIM_MODES, mode)) {
      throw new SchedulerError(`mode 只能是 ${Object.keys(DISPATCH_CLAIM_MODES).join('/')}`, 'mode', 400, 'bad-dispatch-mode');
    }
    const limit = Math.max(1, Math.min(500, Number(opts.limit) || 200));
    const all = [];
    const file = this.dispatchLogFile(day);
    if (file && existsSync(file)) {
      let text = '';
      try { text = readFileSync(file, 'utf8'); } catch (error) { this.log({ at: iso(now), action: 'muse-dispatch-log-read-failed', error: error.message }); }
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try { all.push(JSON.parse(line)); } catch { /* 跳过坏行 */ }
      }
    }
    const byMode = {};
    for (const m of Object.keys(DISPATCH_CLAIM_MODES)) byMode[m] = 0;
    for (const e of all) {
      if (!Object.prototype.hasOwnProperty.call(byMode, e.mode)) byMode[e.mode] = 0;
      byMode[e.mode] += 1;
    }
    const assignedWithSize = all.filter((e) => (e.size === 'light' || e.size === 'heavy') && e.mode !== 'size-defer');
    const sizeLight = assignedWithSize.filter((e) => e.size === 'light').length;
    const sizeHeavy = assignedWithSize.filter((e) => e.size === 'heavy').length;
    const sizeStats = {
      light: sizeLight,
      heavy: sizeHeavy,
      lightShare: sizeLight + sizeHeavy > 0 ? Number(((sizeLight / (sizeLight + sizeHeavy)) * 100).toFixed(1)) : null,
      deferCount: byMode['size-defer'] || 0,
    };
    const filtered = mode ? all.filter((e) => e.mode === mode) : all;
    return {
      date: day,
      dates: this.listDispatchLogDates(),
      mode,
      count: filtered.length,
      totalDay: all.length,
      byMode,
      sizeStats,
      file: this.dispatchLogDir ? `${day}.jsonl` : null,
      entries: filtered.slice(-limit).reverse(),
    };
  }

  // ---------------------------------------------------------------- 经验同步共享区
  #sharedExperienceFile() {
    return this.sharedMemoryDir ? join(this.sharedMemoryDir, 'muse-experiences.jsonl') : null;
  }

  #ensureSharedIds() {
    if (this.sharedSyncedIds) return this.sharedSyncedIds;
    const ids = new Set();
    const file = this.#sharedExperienceFile();
    if (file && existsSync(file)) {
      try {
        for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
          if (!line.trim()) continue;
          try { const j = JSON.parse(line); if (j?.id) ids.add(j.id); } catch { /* 跳过坏行 */ }
        }
      } catch { /* 读失败按空集处理 */ }
    }
    this.sharedSyncedIds = ids;
    return ids;
  }

  /** 把尚未同步的经验条目追加到共享区（jsonl + 当日冷日志 md），每条经验只同步一次。 */
  syncExperiencesToShared(now = this.now()) {
    const pending = (this.state.experiences ?? []).filter((e) => e && e.id && !e.sharedSyncedAt);
    if (!this.sharedMemoryDir) return { synced: 0, failed: 0, pending: pending.length, dir: null };
    if (!pending.length) return { synced: 0, failed: 0, pending: 0, dir: this.sharedMemoryDir };
    const ids = this.#ensureSharedIds();
    const jsonlPath = this.#sharedExperienceFile();
    let synced = 0;
    let failed = 0;
    try {
      mkdirSync(this.sharedMemoryDir, { recursive: true });
      mkdirSync(join(this.sharedMemoryDir, 'logs'), { recursive: true });
    } catch (error) {
      this.log({ at: iso(now), action: 'muse-experience-share-failed', error: error.message });
      return { synced: 0, failed: pending.length, pending: pending.length, dir: this.sharedMemoryDir };
    }
    for (const exp of pending.slice().reverse()) {
      try {
        const line = {
          id: exp.id,
          taskId: exp.taskId ?? null,
          seatId: exp.seatId ?? null,
          outcome: exp.outcome || null,
          title: exp.title || '',
          detail: exp.detail || '',
          at: exp.at || iso(now),
          syncedAt: iso(now),
          source: 'muse-scheduler',
        };
        if (!ids.has(exp.id)) {
          appendFileSync(jsonlPath, `${JSON.stringify(line)}\n`, 'utf8');
          ids.add(exp.id);
        }
        const day = dayKey(now);
        const logPath = join(this.sharedMemoryDir, 'logs', `${day}.md`);
        if (!existsSync(logPath)) writeFileSync(logPath, `# ${day} 共享记忆冷日志\n\n`, 'utf8');
        appendFileSync(logPath, `- [调度台经验] ${line.title}：${line.detail}（${line.seatId || '调度台'}${line.taskId ? `，${line.taskId}` : ''}，${line.at}）\n`, 'utf8');
        exp.sharedSyncedAt = iso(now);
        synced += 1;
      } catch (error) {
        failed += 1;
        this.log({ at: iso(now), action: 'muse-experience-share-failed', error: error.message });
      }
    }
    return { synced, failed, pending: pending.length - synced, dir: this.sharedMemoryDir, jsonl: jsonlPath };
  }

  readSharedExperiences(limitInput) {
    const limit = Math.max(1, Math.min(200, Number(limitInput) || 30));
    const file = this.#sharedExperienceFile();
    if (!file || !existsSync(file)) return [];
    try {
      const out = [];
      for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
        if (!line.trim()) continue;
        try { out.push(JSON.parse(line)); } catch { /* 跳过坏行 */ }
      }
      return out.slice(-limit).reverse();
    } catch { return []; }
  }

  experienceShareView() {
    const list = this.state.experiences ?? [];
    const synced = list.filter((e) => e && e.sharedSyncedAt);
    const lastSyncedAt = synced.map((e) => e.sharedSyncedAt).sort().at(-1) ?? null;
    return {
      dir: this.sharedMemoryDir || null,
      jsonl: this.sharedMemoryDir ? 'muse-experiences.jsonl' : null,
      logsDir: this.sharedMemoryDir ? 'logs' : null,
      total: list.length,
      synced: synced.length,
      pending: list.length - synced.length,
      lastSyncedAt,
    };
  }

  // ---------------------------------------------------------------- 空闲自主巡检优化（安全小优化 + 留痕可回滚）
  listOptimizations(limitInput) {
    const limit = Math.max(1, Math.min(MAX_OPTIMIZATIONS, Number(limitInput) || 20));
    return (this.state.optimizations ?? []).slice(0, limit).map(clone);
  }

  #runInspectionForSeat(seatId, now) {
    const state = this.state;
    const checked = SAFE_OPTIMIZATIONS.map((o) => o.id);
    for (const def of SAFE_OPTIMIZATIONS) {
      const cand = def.find(state, now);
      if (!cand) continue;
      if (state.suppressedOptimizations?.[cand.signature]) continue;
      const snap = def.apply(state, cand, now);
      const record = {
        id: `o-${++state.seq}`,
        optId: def.id,
        title: def.title,
        detail: cand.detail,
        seatId,
        at: iso(now),
        signature: cand.signature,
        before: snap.before,
        after: snap.after,
        status: 'applied',
        rolledBackAt: null,
        rolledBackBy: null,
        rollbackResult: null,
      };
      state.optimizations.unshift(record);
      if (state.optimizations.length > MAX_OPTIMIZATIONS) state.optimizations.length = MAX_OPTIMIZATIONS;
      state.inspections[seatId] = { at: iso(now), checked, appliedId: record.id, optId: def.id, detail: cand.detail };
      return record;
    }
    state.inspections[seatId] = { at: iso(now), checked, appliedId: null, optId: null, detail: '巡检无异常，无需优化' };
    return null;
  }

  /** 空闲席位巡检：每个空闲且无在途任务的席位一轮最多应用一条白名单安全优化。 */
  runIdleInspection(now = this.now()) {
    const inspected = [];
    const applied = [];
    for (const row of idleSeats(this.state, now)) {
      if (activeTaskOfSeat(this.state, row.seatId)) continue;
      const record = this.#runInspectionForSeat(row.seatId, now);
      inspected.push({ seatId: row.seatId, appliedId: record?.id ?? null, optId: record?.optId ?? null });
      if (record) applied.push({ seatId: row.seatId, optimizationId: record.id, optId: record.optId, title: record.title, detail: record.detail });
    }
    if (applied.length) this.save();
    return { at: iso(now), inspected, applied };
  }

  rollbackOptimization(idInput, opts = {}) {
    const id = str(idInput, 60);
    if (!id) throw new SchedulerError('缺少 optimizationId', 'optimizationId', 400, 'optimization-id-required');
    const now = opts.now ?? this.now();
    const record = (this.state.optimizations ?? []).find((o) => o.id === id);
    if (!record) throw new SchedulerError(`优化留痕不存在：${id}`, 'optimizationId', 404, 'optimization-not-found');
    if (record.status !== 'applied') throw new SchedulerError(`优化记录 ${id} 已回滚，不能重复回滚`, 'optimizationId', 409, 'optimization-not-applied');
    const def = SAFE_OPTIMIZATIONS.find((o) => o.id === record.optId);
    if (!def) throw new SchedulerError(`未知优化类型：${record.optId}`, 'optimizationId', 400, 'optimization-unknown-kind');
    const rollbackResult = def.rollback(this.state, record, now);
    record.status = 'rolled_back';
    record.rolledBackAt = iso(now);
    record.rolledBackBy = str(opts.by, 80) || 'console';
    record.rollbackResult = rollbackResult;
    this.state.suppressedOptimizations[record.signature] = { at: iso(now), recordId: record.id, optId: record.optId };
    this.save();
    return { ok: true, optimization: clone(record), rollback: rollbackResult };
  }

  healthForecast(now = this.now()) { return healthForecastView(this.state, now); }
  costRoute(taskId, now = this.now()) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new SchedulerError(`任务不存在：${taskId}`, 'taskId', 404, 'task-not-found');
    return costRoutePreview(this.state, ensureTaskSize(task, now), now);
  }
  mobileNotifications(since, now = this.now()) { return mobileNotificationsSince(this.state, since, now); }

  consoleView(now = this.now()) {
    this.tick(now);
    const state = this.state;
    const tasks = state.tasks;
    const columnViews = (column) => {
      const list = queuedTasks(state, column);
      return list.map((t, i) => withQueue(taskView(t, now), queueSlot(column, i + 1, i, list.length)));
    };
    const columns = {
      todo: columnViews('todo').map((t) => {
        const conflicts = findLockConflicts(state, taskLockKeys(t), t.id);
        return { ...t, claimable: conflicts.length === 0, lockConflict: conflicts[0] ?? null };
      }),
      doing: columnViews('doing'),
      stuck: columnViews('stuck'),
      conflicts: columnViews('conflicts'),
    };
    const onlineSeats = Object.values(state.seats).filter((s) => seatIsOnline(state, s.seatId, now));
    const idle5m = idleSeats(state, now);
    const idle = idleOnlineSeats(state, now);
    const lockEntries = Object.values(state.locks).map(clone);
    const lastHeartbeatAt = onlineSeats
      .map((s) => s.at)
      .sort()
      .at(-1) ?? null;
    const decisions = state.decisions
      .filter((d) => d.status === 'open')
      .map(clone);
    const seatIds = [...new Set([...Object.keys(state.seats), ...Object.keys(state.scoreboard)])].sort();
    const scoreboard = seatIds.map((seatId) => ({
      seatId,
      online: seatIsOnline(state, seatId, now),
      idleMs: idleMsOfSeat(state, seatId, now),
      ...effectiveStats(state.scoreboard[seatId]),
      score: scoreOfStats(state.scoreboard[seatId]),
    }));
    const today = dayKey(now);
    const todayIssues = this.readIssues(today, { now });
    const todayDispatchLog = this.readDispatchLog(today, { now, limit: 10 });
    return {
      at: iso(now),
      status: {
        bridge: {
          onlineSeats: onlineSeats.map((s) => s.seatId),
          onlineCount: onlineSeats.length,
          lastHeartbeatAt,
          heartbeatTtlMs: HEARTBEAT_TTL_MS,
        },
        idleSeats: idle,
        idle5mSeats: idle5m,
        locks: {
          total: lockEntries.length,
          taskLocks: lockEntries.filter((l) => l.kind === 'task').length,
          fileLocks: lockEntries.filter((l) => l.kind === 'file').length,
          entries: lockEntries,
        },
        stuckCount: tasks.filter((t) => t.status === TASK_STATES.STUCK).length,
      },
      columns,
      decisions,
      overflow: overflowSummary(state, now),
      lastTick: state.lastTick ? clone(state.lastTick) : null,
      experiences: this.listExperiences(30),
      experienceShare: this.experienceShareView(),
      globalExperience: this.experienceLibrary ? this.experienceLibrary.summary(now) : null,
      globalExperienceItems: this.experienceLibrary ? this.experienceLibrary.list({ limit: 15, now }) : [],
      sharedSync: this.sharedSync ? this.sharedSync.view(20) : null,
      optimizations: this.listOptimizations(20),
      inspections: clone(state.inspections || {}),
      optimizationRules: { idleMs: IDLE_CLAIM_MS, whitelist: SAFE_OPTIMIZATION_KINDS },
      issues: {
        date: today,
        count: todayIssues.count,
        byCategory: todayIssues.byCategory,
        recent: todayIssues.entries.slice(0, 5),
        dates: todayIssues.dates,
        file: todayIssues.file,
      },
      dispatchLog: {
        date: today,
        count: todayDispatchLog.count,
        byMode: todayDispatchLog.byMode,
        sizeStats: todayDispatchLog.sizeStats,
        recent: todayDispatchLog.entries,
        modes: DISPATCH_CLAIM_MODES,
        file: todayDispatchLog.file,
      },
      taskSize: {
        heavyThreshold: HEAVY_SCORE_THRESHOLD,
        todoLight: tasks.filter((t) => t.status === TASK_STATES.TODO && (t.size || evaluateTaskSize(t).size) === 'light').length,
        todoHeavy: tasks.filter((t) => t.status === TASK_STATES.TODO && (t.size || evaluateTaskSize(t).size) === 'heavy').length,
      },
      rescueSummary: { active: this.listRescues({ limit: 1 }, now).activeCount, byStatus: this.listRescues({ limit: 1 }, now).byStatus, autoRescueDispatch: state.settings.autoRescueDispatch === true },
      probeSummary: this.seatProbeView(now).summary,
      rescues: this.listRescues({ limit: 10 }, now).items,
      thoughts: this.listThoughts({ limit: 20 }),
      pendingThoughtMeetings: this.pendingThoughtMeetings(),
      thoughtRules: {
        slowThinkRatio: this.slowThinkRatio,
        noReplyThinkMs: this.noReplyThinkMs,
        stuckFactor: STUCK_FACTOR,
        helperFirst: true,
        note: '超过预计 100%（慢）或沉默达 max(5分钟, 预计时长50%)（久未回复）且未达 150%：自动分析原因与解决方式（引用经验库）；有近期进展且在线判较确定只给建议，否则不确定先派在线空闲普通席位协助，无空闲席位可派则立会议求助请求',
      },
      scoreboard,
      counts: {
        todo: columns.todo.length,
        doing: columns.doing.length,
        stuck: columns.stuck.length,
        conflicts: columns.conflicts.length,
        locks: lockEntries.length,
        idleSeats: idle.length,
        onlineSeats: onlineSeats.length,
        stuckCount: tasks.filter((t) => t.status === TASK_STATES.STUCK).length,
        decisions: decisions.length,
        issuesToday: todayIssues.count,
      },
      rules: {
        idleClaimMs: IDLE_CLAIM_MS,
        autoClaimAllIdle: gearSettings(state).autoClaimAllIdle,
        overflowGear: gearSettings(state).gear,
        stuckFactor: STUCK_FACTOR,
        splitPendingThreshold: SPLIT_PENDING_THRESHOLD,
        dispatchLogEveryClaim: true,
        executorSlots: gearSettings(state).executorSlots,
        claimAfterEvidenceSaved: true,
        claimOnIdleHeartbeatAndReport: gearSettings(state).autoClaimAllIdle,
        heartbeatTtlMs: HEARTBEAT_TTL_MS,
        defaults: DEFAULT_SCOREBOARD,
      },
    };
  }
}
