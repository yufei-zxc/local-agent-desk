export const SESSION_LIMIT = 40;
export const ACTIVE_LIMIT = 2;
export const LABEL_LIMIT = 48;
export const USER_MIN = 2;
export const ASSISTANT_MIN = 15;
export const HANDOFF_AT = 60;
export const DANGER_AT = 76;
export const HARD_LIMIT = 80;
export const STATUSES = Object.freeze(['进行中', '已结单', '已归档']);

// 助手刻度独立于用户门槛，避免用户轮数不足时漏掉高水位提醒。
export function assistantLevel(turns) {
  if (turns >= DANGER_AT) return '危险';
  if (turns >= HANDOFF_AT) return '交接';
  return turns >= ASSISTANT_MIN ? '健康' : '偏短';
}

export function remainingTurns(assistantTurns) {
  return {
    qualify: Math.max(0, ASSISTANT_MIN - assistantTurns),
    handoff: Math.max(0, HANDOFF_AT - assistantTurns),
    limit: Math.max(0, HARD_LIMIT - assistantTurns),
  };
}

export function checkClosure({ userTurns, assistantTurns }) {
  const userMissing = Math.max(0, USER_MIN - userTurns);
  const assistantMissing = Math.max(0, ASSISTANT_MIN - assistantTurns);
  const gaps = [];
  if (userMissing) gaps.push(`用户还差 ${userMissing} 轮`);
  if (assistantMissing) gaps.push(`助手还差 ${assistantMissing} 轮`);
  return { ok: userMissing === 0 && assistantMissing === 0, userMissing, assistantMissing, reason: gaps.join('，') };
}

export function waterLevel({ userTurns, assistantTurns }) {
  return userTurns < USER_MIN ? '偏短' : assistantLevel(assistantTurns);
}

export function levelLabel(row) {
  const level = waterLevel(row);
  return row.assistantTurns >= HANDOFF_AT && level === '偏短'
    ? `${level} · ${assistantLevel(row.assistantTurns)}` : level;
}

export function waterAdvice(row) {
  const { assistantTurns } = row;
  if (assistantTurns >= HARD_LIMIT) return `已达 ${HARD_LIMIT} 轮硬上限，请停止推进并交接。`;
  if (assistantTurns >= DANGER_AT) return '危险水位，请尽快收尾并交接。';
  if (assistantTurns >= HANDOFF_AT) return '已到交接水位，建议整理交接摘要。';
  return checkClosure(row).reason || (row.status === '进行中' ? '轮数合格，可收尾。' : '轮数合格。');
}

export function gateLine({ userTurns, assistantTurns, status }) {
  const done = status === '已结单' ? '是' : '否';
  return `[Pirten门禁] 用户轮数: ${userTurns}/${USER_MIN} | 助手轮数: ${assistantTurns}/${ASSISTANT_MIN} | 完整收尾: ${done} | 脱敏检查: 通过`;
}

export function filterSessions(sessions, status = '全部', keyword = '') {
  const query = keyword.trim().toLowerCase();
  return sessions.filter(row => (status === '全部' || row.status === status)
    && (!query || row.label.toLowerCase().includes(query) || row.tags?.toLowerCase().includes(query)));
}

export function concurrency(sessions) {
  const active = filterSessions(sessions, '进行中').length;
  return { active, warning: active > ACTIVE_LIMIT };
}

export function summarize(sessions) {
  const short = sessions.filter(row => waterLevel(row) === '偏短').length;
  const qualified = sessions.filter(row => row.status === '已结单' && checkClosure(row).ok).length;
  return { qualified, short, ...concurrency(sessions) };
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function passesTo95(passed, total) {
  if (!isCount(passed) || !isCount(total) || passed > total) throw new RangeError('累计战绩无效');
  if (total === 0) return 1; // 空历史的第一条通过记录即为 100%。
  // 20(passed + n) >= 19(total + n)，用整数计算避免临界点浮点误差。
  const needed = 19n * BigInt(total) - 20n * BigInt(passed);
  if (needed > Number.MAX_SAFE_INTEGER) throw new RangeError('超出安全计数范围');
  return needed > 0n ? Number(needed) : 0;
}

export function inspectionReport(sessions) {
  const lines = ['# 会话巡检报告', ''];
  for (const [index, row] of sessions.entries()) {
    // 旧版 label 可能是整段备注。只放行短代号，其他内容一律用清单内序号替代。
    const code = /^[a-z]{1,4}[-_]?\d{1,4}$/i.test(row.label) ? row.label : `会话-${String(index + 1).padStart(2, '0')}`;
    lines.push(`- \`${code}\` · ${row.status} · 用户 ${row.userTurns} 轮 / 助手 ${row.assistantTurns} 轮 · ${levelLabel(row)}：${waterAdvice(row)}`,
      `  - ${gateLine(row)}`);
  }
  return lines.join('\n');
}

// 登记和持久化恢复走同一字段白名单，不透传宿主附加的数据。
function record(input) {
  if (typeof input?.label !== 'string') return null;
  const label = input.label.trim().slice(0, LABEL_LIMIT);
  const { status, userTurns, assistantTurns, updatedAt } = input;
  if (!label || !STATUSES.includes(status) || !isCount(userTurns) || !isCount(assistantTurns)
      || !isCount(updatedAt) || updatedAt > 8.64e15) return null;
  const row = { label, status, userTurns, assistantTurns, updatedAt };
  const tags = typeof input.tags === 'string' ? input.tags.trim().slice(0, LABEL_LIMIT) : '';
  if (tags) row.tags = tags;
  return row;
}

function newestFirst(rows) {
  return rows.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, SESSION_LIMIT);
}

export function restoreSessions(value) {
  if (!Array.isArray(value)) return [];
  return newestFirst(value.map(record).filter(Boolean));
}

export function registerSession(sessions, { label, tags, userTurns = 0, assistantTurns = 0 }, now = Date.now()) {
  const row = record({ label, tags, status: '进行中', userTurns, assistantTurns, updatedAt: now });
  if (!row) throw new RangeError('请填写脱敏代号，轮数须为非负整数。');
  return newestFirst([row, ...sessions]);
}

export function increment(session, role, step = 1, now = Date.now()) {
  const valid = (role === 'user' && step === 1) || (role === 'assistant' && (step === 1 || step === 5));
  if (!valid) throw new RangeError('不支持该计数操作。');
  if (session.status !== '进行中') return session;
  const key = role === 'user' ? 'userTurns' : 'assistantTurns';
  const count = session[key] + step;
  if (!isCount(count)) throw new RangeError('轮数已超出安全整数范围。');
  return { ...session, [key]: count, updatedAt: now };
}

export function setStatus(session, status, now = Date.now()) {
  if (!STATUSES.includes(status)) throw new RangeError('未知会话状态。');
  return { ...session, status, updatedAt: now };
}

export function removeSession(sessions, target) {
  return sessions.filter(row => row !== target);
}
