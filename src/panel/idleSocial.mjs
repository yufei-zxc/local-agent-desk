/**
 * 闲时社交：agent 都闲着时灵感引擎开小话题聊，聊出好想法转任务。
 * 护栏：夜间静默（00:30–08:00 不开）、虞溯不参与、每日上限、冷却。
 */
export const IDLE_SOCIAL_DEFAULTS = {
  quietStart: '00:30', quietEnd: '08:00', dailyLimit: 2, cooldownMinutes: 180,
  excludedSeats: [],
  // 班底：猫猫(Gemini)为主、gm为次常驻，Muse/豆包/WorkBuddy参与；虞溯最早的，只空闲/波谷经她同意进闲聊，不派活不峰值打扰。
  regulars: ['gemini-chat', 'gm', 'muse', 'doubao', 'workbuddy'],
  consentSeats: ['yusu', '小鱼儿'],
};
const mins = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export function inQuietHours(date, cfg = IDLE_SOCIAL_DEFAULTS) {
  const now = date.getHours() * 60 + date.getMinutes();
  const s = mins(cfg.quietStart), e = mins(cfg.quietEnd);
  return s <= e ? now >= s && now < e : now >= s || now < e;
}
/** @returns {{ok:boolean, reasons:string[]}} */
export function canStartIdleSocial({ now = new Date(), seats = [], todayCount = 0, lastStartedAt = null }, cfg = IDLE_SOCIAL_DEFAULTS) {
  const reasons = [];
  if (inQuietHours(now, cfg)) reasons.push('夜间静默');
  if (todayCount >= cfg.dailyLimit) reasons.push('今日已达上限');
  if (lastStartedAt && now - new Date(lastStartedAt) < cfg.cooldownMinutes * 60000) reasons.push('冷却中');
  const eligible = seats.filter(s => s.online && !s.busy && !cfg.excludedSeats.includes(s.id) && !cfg.excludedSeats.includes(s.name) && (!cfg.consentSeats.includes(s.id) && !cfg.consentSeats.includes(s.name) || s.consented === true));
  if (eligible.length < 2) reasons.push('闲着的在线席位不足 2');
  if (seats.some(s => s.busy)) reasons.push('有席位在忙');
  return { ok: reasons.length === 0, reasons, eligible: eligible.map(s => s.id) };
}
export function buildIdleTopic(idea) {
  return {
    topic: `[闲聊] ${idea?.title || '最近有什么好想法'}`,
    openingMessage: `闲时小聊：${idea?.detail || idea?.title || '聊聊最近协作里最顺手和最别扭的地方'}。聊出可执行的好想法就转成共享任务，没有也不勉强。`,
  };
}
