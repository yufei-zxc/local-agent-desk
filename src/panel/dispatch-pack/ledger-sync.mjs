// 总控账本 ↔ 工作台四栏 字段同步（纯逻辑零依赖，不写盘不联网）
// 账本状态 queued/claimed/running/blocked/done/dropped
// 四栏 在做/待做/卡住/已完成；task-share state running/overdue/done/failed
export const COLUMNS = ['在做', '待做', '卡住', '已完成'];

// 单任务落哪栏；overdue（flag 或 state）优先进卡住，dropped 不进栏返回 null
export function statusToColumn(task = {}) {
  const s = task.status ?? task.state;
  if (s === 'done' || s === 'completed') return '已完成'; // 终态优先，overdue残留标记不误入卡住
  if (s === 'dropped' || s === 'cancelled') return null;
  if (task.overdue || task.state === 'overdue') return '卡住';
  if (s === 'running' || s === 'claimed') return '在做';
  if (s === 'queued' || s === 'pending' || s === 'todo') return '待做';
  if (s === 'blocked' || s === 'failed') return '卡住';
  return null; // dropped/未知不进栏
}
export function groupByColumn(tasks = []) {
  const cols = Object.fromEntries(COLUMNS.map(c => [c, []]));
  const dropped = [];
  for (const t of tasks) {
    const c = statusToColumn(t);
    if (c) cols[c].push(t); else dropped.push(t);
  }
  return { ...cols, dropped,
    counts: Object.fromEntries(COLUMNS.map(c => [c, cols[c].length])) };
}
export const columnToStatus = col =>
  ({ '在做': 'running', '待做': 'queued', '卡住': 'blocked', '已完成': 'done' })[col] ?? null;

// task-share 形状 -> 账本任务
export function taskShareToLedger(t = {}, now = Date.now()) {
  const status = t.state === 'done' || t.state === 'completed' ? 'done' // 终态优先于overdue残留
    : t.state === 'overdue' || t.overdue ? 'blocked'
    : t.state === 'failed' ? 'blocked'
    : t.state === 'running' ? 'running' : 'queued';
  return { id: t.id == null ? t.id : String(t.id), title: t.title ?? null,
    owner: t.agentId ?? t.owner ?? null, status,
    blockedReason: status === 'blocked' ? (t.overdue || t.state === 'overdue' ? 'over-150%' : 'failed') : null,
    etaMinutes: t.etaMinutes ?? null,
    startedAt: t.elapsedMs != null ? now - t.elapsedMs : (t.startedAt ?? null),
    enqueuedAt: t.enqueuedAt ?? t.createdAt ?? null, updatedAt: now };
}
// 账本任务 -> task-share 形状（overdue 读时算：running 且超 eta 150%）
export function ledgerToTaskShare(t = {}, now = Date.now()) {
  const elapsedMs = t.startedAt != null ? Math.max(0, now - t.startedAt) : null;
  const overdue = t.status === 'running' && elapsedMs != null && t.etaMinutes
    ? elapsedMs > t.etaMinutes * 60e3 * 1.5 : false;
  const state = overdue ? 'overdue'
    : t.status === 'done' ? 'done'
    : t.status === 'blocked' ? 'failed'
    : t.status === 'dropped' ? 'dropped'
    : t.status === 'running' || t.status === 'claimed' ? 'running' : 'queued';
  return { id: t.id, agentId: t.owner ?? null, title: t.title, state,
    elapsedMs, etaMinutes: t.etaMinutes ?? null, overdue,
    overdueByMs: overdue ? elapsedMs - Math.round(t.etaMinutes * 60e3 * 1.5) : 0 };
}

// ---- 总控账本 markdown 任务表（对话|档|任务|备选）解析+生成，往返不丢 ----
const esc = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const unesc = s => s.trim().replace(/\\\|/g, '|');
export function parseLedgerTable(md = '') {
  const rows = [];
  for (const line of String(md).split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(unesc);
    if (cells.length < 4) continue;
    if (cells[0] === '对话' || /^[-: ]+$/.test(cells[0])) continue; // 表头/分隔行
    rows.push({ chat: cells[0], tier: cells[1], task: cells[2], fallback: cells[3] });
  }
  return rows;
}
export function renderLedgerTable(rows = []) {
  return ['| 对话 | 档 | 任务 | 备选/卡住跳 |', '|---|---|---|---|',
    ...rows.map(r => `| ${esc(r.chat)} | ${esc(r.tier)} | ${esc(r.task)} | ${esc(r.fallback)} |`)].join('\n');
}

// ---- 同步 diff：账本侧 vs 四栏侧，按 id（无 id 用 title）对齐 ----
// added=四栏有账本无（待入账），removed=账本有四栏无（待清/待派），statusChanged=两边都有但落栏不同
export function diffSync(ledgerTasks = [], boardTasks = []) {
  const key = t => String(t.id ?? t.title ?? '');
  const L = new Map(ledgerTasks.map(t => [key(t), t]));
  const B = new Map(boardTasks.map(t => [key(t), t]));
  const added = [], removed = [], statusChanged = []; let unchanged = 0;
  for (const [k, b] of B) {
    if (!L.has(k)) { added.push(b); continue; }
    const from = statusToColumn(L.get(k)), to = statusToColumn(b);
    if (from !== to) statusChanged.push({ id: k, title: b.title ?? L.get(k).title, from, to });
    else unchanged++;
  }
  for (const [k, l] of L) if (!B.has(k)) removed.push(l);
  return { added, removed, statusChanged, unchanged,
    inSync: !added.length && !removed.length && !statusChanged.length };
}
