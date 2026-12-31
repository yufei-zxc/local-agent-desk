// 调度原型整合统一入口（2027-01-01 云端整合，白天本机照包接线）
// 五件套：p0账本(dispatch-data) / 循环(dispatch-loop) / 溢出(overflow)
//         自救(rescue) / 记分牌(scoreboard + quota-scoreboard)
// 纯逻辑零依赖：只出建议/事件，不派单、不写盘、不联网。执行由本机调用方做。
import * as data from './dispatch-data.mjs';
import * as loop from './dispatch-loop.mjs';
import * as overflow from './overflow.mjs';
import * as rescue from './rescue.mjs';
import * as board from './scoreboard.mjs';
import * as quota from './quota-scoreboard.mjs';
import * as sync from './ledger-sync.mjs';

export const ledger = data;      // makeTask/transition/rankQueue/staleTasks/dataAge/seatHealth
export const cycle = loop;       // runLoop/recoverTask
export const spill = overflow;   // routeOverflow
export const stuck = rescue;     // evaluate/rescue/lockExpired/pickNext/requeue
export const scoreboard = board; // score/route（免费优先，急活看成功率）
export const quotaBoard = quota;
export const ledgerSync = sync;  // 四栏分组/task-share映射/账本表往返/diff // seatScore/pickSeat（成功率+额度余量）
// 命名冲突已隔离：ledger.pickSeat=真探活首个可派；quotaBoard.pickSeat=记分最高者。勿混用。

// ---- 字段适配层：与桥接 p0-adapter.mjs 对齐（2027-01-01 核查后修）----
// 状态：桥接 pending/in_progress/completed/failed/timeout -> 账本 queued/running/done/blocked/blocked
const STATUS_ALIAS = { todo:'queued', pending:'queued', waiting:'queued',
  doing:'running', in_progress:'running', stuck:'blocked', failed:'blocked', timeout:'blocked',
  overdue:'blocked', paused:'blocked', archived:'dropped',
  finished:'done', completed:'done', cancelled:'dropped' };
// 优先级：桥接 high(=账本recovered)/medium(=normal) 反向归一，保排位不丢档
const PRIORITY_ALIAS = { high:'recovered', medium:'normal', mid:'normal' };
const toMs = v => v == null ? null
  : typeof v === 'number' && Number.isFinite(v) ? v
  : Number.isFinite(Date.parse(v)) ? Date.parse(v) : null; // ISO 字符串时间戳 -> epoch ms
export function adaptTask(t = {}) {
  if (!t || typeof t !== 'object') t = {};
  const tags = [...new Set([...(Array.isArray(t.tags)?t.tags:[]), ...(Array.isArray(t.labels)?t.labels:[])].map(String))]; // 与桥接 mergedLabels 一致：合并去重
  return { ...t,
    id: t.id == null ? t.id : String(t.id), // 桥接 id 恒为字符串，锁表比对防类型错位
    status: STATUS_ALIAS[t.status] ?? t.status ?? 'queued',
    priority: PRIORITY_ALIAS[t.priority] ?? t.priority ?? 'normal',
    etaMinutes: t.etaMinutes ?? t.estimatedMinutes ?? t.eta ?? t.etaMin ?? null,
    owner: t.owner ?? t.seatId ?? t.assignee ?? t.lockedBy ?? t.agentId ?? null,
    createdAt: toMs(t.createdAt),
    enqueuedAt: toMs(t.enqueuedAt ?? t.queuedAt ?? t.createdAt),
    claimedAt: toMs(t.claimedAt), startedAt: toMs(t.startedAt),
    heartbeatAt: toMs(t.heartbeatAt ?? t.lastReportAt), updatedAt: toMs(t.updatedAt),
    blockedAt: toMs(t.blockedAt ?? t.stuckAt), finishedAt: toMs(t.finishedAt), doneAt: toMs(t.doneAt ?? t.finishedAt),
    requeuedAt: toMs(t.requeuedAt),
    files: t.files ?? t.paths ?? [],
    tags };
}
// 席位：online/idle/free/done/failed/offline + lastOkAt 归一，并预计算 score{cost,successRate}
// 桥接心跳形状 {agentId,timestamp,status:'busy'} 亦可直接喂入
export function adaptSeat(s = {}, now = Date.now()) {
  if (!s || typeof s !== 'object') s = {};
  const done = s.done ?? s.success ?? 0, failed = s.failed ?? s.fail ?? 0;
  const total = done + failed;
  const lastOkAt = toMs(s.lastOkAt ?? s.lastSeenAt ?? s.heartbeatAt ?? s.timestamp);
  const p = s.probe && typeof s.probe === 'object' ? s.probe : null;
  const lastOkSource = s.lastOkAt != null ? 'lastOkAt' : (s.lastSeenAt != null ? 'lastSeenAt' : 'self-report-heartbeat');
  return { ...s, id: s.id ?? s.agentId ?? null, done, failed, offline: s.offline ?? 0,
    free: s.free ?? (s.cost === 0 || s.cost == null),
    idle: s.idle ?? (s.online !== false && s.status !== 'busy' && !(s.busyUntil > now)),
    busyUntil: toMs(s.busyUntil) ?? (s.status === 'busy' ? now + 300e3 : null), // 与桥接对齐+5m；ISO也解析
    lastOkAt,
    lastHeartbeatAt: toMs(s.lastHeartbeatAt ?? s.at ?? s.heartbeatAt ?? s.timestamp),
    lastOkSource,
    probeStatus: s.probeStatus ?? p?.status ?? null,
    probeOkAt: toMs(s.probeOkAt ?? p?.okAt),
    probeCheckedAt: toMs(s.probeCheckedAt ?? p?.checkedAt ?? p?.failedAt ?? p?.issuedAt),
    score: s.score ?? { cost: s.free === false ? (s.cost ?? 1) : 0,
                        successRate: total ? done / total : 0.5 } };
}

// ---- 一轮调度：适配 -> 循环(回收/锁/匹配) -> 溢出分流 -> 卡住自救建议 ----
// 入参 tasks/seats 可为本机原始形状；locks 为 {文件: 任务id}（形状待本机核，见 README）。
export function runDispatchRound({ tasks = [], seats = [], locks = {}, now = Date.now(), neonLanes = 1 } = {}) {
  const ts = tasks.map(adaptTask), ss = seats.map(s => adaptSeat(s, now));
  const r = loop.runLoop({ tasks: ts, seats: ss, locks, now });
  const spillPlan = overflow.routeOverflow(r.tasks, { neonLanes });
  // 本轮新回收的 blocked 任务 -> 自救建议：有空闲席位换席位，没有开互助话题
  const idleSeats = ss.filter(s => s.idle && data.seatHealth(s, now).dispatchable);
  const rescues = r.events.filter(e => e.type === 'recovered-blocked').map(e => {
    const t = r.tasks.find(x => x.id === e.task);
    return { task: e.task, ...rescue.rescue({ ...t, seatId: t.owner }, idleSeats, now, { skipHealthCheck: true }) };
  });
  return { tasks: r.tasks, suggestions: r.suggestions, locks: r.locks,
           events: r.events, overflow: spillPlan, rescues };
}
export { adaptTask as normalizeTask, adaptSeat as normalizeSeat };

// 标签分层：只有能力标签进桥接 required labels，描述性标签（文档等）不拦认领
export const CAPABILITY_TAGS = ['coding'];
export function bridgeLabels(task = {}) {
  const t = adaptTask(task);
  return t.tags.filter(tag => CAPABILITY_TAGS.includes(tag));
}
