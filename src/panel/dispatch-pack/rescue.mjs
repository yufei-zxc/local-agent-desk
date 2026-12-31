// 卡住计时与互助（纯函数，零依赖不写盘）：
// - evaluate(task, now)：算运行耗时/超时线/卡住时长，空 startedAt 或空 etaMinutes 绝不误判 over150；
// - rescue(task, seats, now, opts)：默认只从「真探活可派」的空闲席位挑互助者（防假在线接互助），
//   无合格互助席位则返回 action:'help' 互助话题与求助文案（调用方决定是否开会议/派单）。
import { toMs, seatHealth } from './dispatch-data.mjs';

const isBlockedStatus = (s) => s === 'blocked' || s === 'stuck' || s === 'failed';

export function evaluate(task = {}, now = Date.now()) {
  if (!task || typeof task !== 'object') task = {};
  const tNow = Number.isFinite(now) ? now : Date.now();
  const startMs = toMs(task.startedAt ?? task.claimedAt);
  const etaMin = Number(task.etaMinutes);
  const etaMs = Number.isFinite(etaMin) && etaMin > 0 ? etaMin * 60000 : null;
  const elapsedMs = startMs != null ? Math.max(0, tNow - startMs) : null;

  if (isBlockedStatus(task.status)) {
    const refMs = toMs(task.blockedAt ?? task.stuckAt ?? task.finishedAt) ?? tNow;
    const stuckDurationMs = Math.max(0, tNow - refMs);
    const runElapsedMs = startMs != null ? Math.max(0, refMs - startMs) : elapsedMs;
    const overLimit = etaMs != null ? Math.round(etaMs * 1.5) : null;
    return {
      action: 'stuck',
      reason: task.blockedReason || 'stuck',
      elapsed: runElapsedMs != null ? runElapsedMs / 60000 : 0,
      elapsedMs: runElapsedMs,
      etaMs,
      stuckSinceMs: refMs,
      stuckDurationMs,
      overdueByMs: runElapsedMs != null && overLimit != null ? Math.max(0, runElapsedMs - overLimit) : 0,
    };
  }

  if (startMs == null || etaMs == null) {
    return {
      action: 'wait',
      reason: startMs == null ? 'no-started-at' : 'no-valid-eta',
      elapsed: elapsedMs != null ? elapsedMs / 60000 : 0,
      elapsedMs,
      etaMs,
      stuckDurationMs: 0,
      overdueByMs: 0,
    };
  }

  const limitMs = etaMs * 1.5;
  const ratio = Number((elapsedMs / etaMs).toFixed(3));
  if (elapsedMs > limitMs) {
    return {
      action: 'blocked',
      reason: 'over150',
      elapsed: elapsedMs / 60000,
      elapsedMs,
      etaMs,
      ratio,
      overdueByMs: Math.max(0, elapsedMs - Math.round(limitMs)),
      stuckDurationMs: 0,
    };
  }
  return {
    action: 'wait',
    reason: elapsedMs > etaMs ? 'over-eta-under-150' : 'within-eta',
    elapsed: elapsedMs / 60000,
    elapsedMs,
    etaMs,
    ratio,
    overdueByMs: 0,
    stuckDurationMs: 0,
  };
}

/**
 * 给卡住任务挑互助席位或转互助求助话题。
 * 默认真探活约束：候选必须 seatHealth(...).dispatchable 且具备真实响应/探活时间戳（lastOkAt/probeOkAt/lastProbeOkAt），
 * 纯 {idle:true} 无任何响应时间的「假在线」席位不派 switch。
 * opts.skipHealthCheck=true 仅由已自行过滤 seatHealth 的调用方（如 runDispatchRound）传入。
 */
export function rescue(task = {}, seats = [], now = Date.now(), opts = {}) {
  const tNow = Number.isFinite(now) ? now : Date.now();
  const originSeat = task.seatId ?? task.owner ?? null;
  const title = String(task.title || task.id || '未命名任务');
  const ev = task.status ? evaluate(task, tNow) : null;
  const stuckDurationMs = ev && ev.action === 'stuck'
    ? ev.stuckDurationMs
    : (task.stuckAt != null ? Math.max(0, tNow - toMs(task.stuckAt)) : 0);
  const hasRealResponse = (s) => toMs(s.lastOkAt ?? s.probeOkAt ?? s.lastProbeOkAt) != null || s.probeVerified === true;
  const pool = (Array.isArray(seats) ? seats : []).filter((s) => {
    const id = s?.id ?? s?.seatId ?? null;
    if (!id || id === originSeat) return false;
    if (s.idle === false || s.status === 'busy' || s.status === 'offline') return false;
    if (opts.skipHealthCheck) return true;
    if (!seatHealth(s, tNow, { staleMs: opts.staleMs ?? 5 * 60e3 }).dispatchable) return false;
    if (opts.allowUnverified === true) return true;
    return hasRealResponse(s);
  });
  const free = pool[0];
  const topic = `[互助] ${title}`;
  if (free) {
    const to = free.id ?? free.seatId;
    return {
      action: 'switch',
      to,
      helperSeatId: to,
      topic,
      decidedAt: tNow,
      stuckDurationMs,
      verifiedSeat: hasRealResponse(free),
      helpMessage: `请席位 ${to} 互助协助处理卡住任务「${title}」（原席位 ${originSeat || '未知'}，已卡住 ${Math.round(stuckDurationMs / 1000)} 秒）`,
    };
  }
  return {
    action: 'help',
    to: null,
    helperSeatId: null,
    topic,
    decidedAt: tNow,
    stuckDurationMs,
    verifiedSeat: false,
    reason: 'no-verified-idle-seat',
    helpMessage: `互助求助：任务「${title}」卡住（原席位 ${originSeat || '未知'}，卡住计时 ${Math.round(stuckDurationMs / 1000)} 秒），当前无真探活通过的可用空闲席位，请支援排查思路`,
  };
}

export function lockExpired(lock = {}, now = Date.now()) {
  const acq = toMs(lock.acquiredAt);
  const eta = Number(lock.etaMinutes);
  if (acq == null || !Number.isFinite(eta) || eta <= 0) return false;
  return now - acq > eta * 1.5 * 60000;
}
export function pickNext(tasks = [], seats = []) {
  const idle = (seats || []).filter((s) => s && s.idle !== false);
  return (tasks || []).filter((t) => t && t.status === 'todo').slice(0, idle.length);
}
export function requeue(tasks = [], recovered) {
  return [recovered, ...(tasks || []).filter((t) => t.id !== recovered.id)];
}
