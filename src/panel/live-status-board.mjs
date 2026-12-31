const levels = {
  error:   { priority: 4, severity: 'critical' },
  stuck:   { priority: 3, severity: 'critical' },
  stale:   { priority: 2, severity: 'warning' },
  running: { priority: 1, severity: 'ok' },
  idle:    { priority: 0, severity: 'ok' },
};

const statusOrder = Object.keys(levels).sort((a, b) => levels[b].priority - levels[a].priority);
const alertOrder = statusOrder.filter(status => levels[status].severity !== 'ok');
const healthLabels = { ok: '正常', warning: '警告', critical: '严重' };

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function* records(items) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (isRecord(item)) yield item;
  }
}

function field(record, key) {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isNonNegativeInt(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function ageMs(now, timestamp) {
  return isNonNegativeInt(timestamp) ? Math.max(0, now - timestamp) : null;
}

function statusOf(card) {
  const status = field(card, 'status');
  return typeof status === 'string' && Object.hasOwn(levels, status) ? status : null;
}

function healthOf(counts) {
  const highest = statusOrder.find(status => counts[status] > 0);
  return highest ? levels[highest].severity : 'ok';
}

// 仅保留标量字段，不冻结调用方的对象，也不将其嵌套引用带入快照。
function makeCard(source, { id, status, heartbeatAgeMs, progressAgeMs, error }) {
  const card = {
    id,
    name: text(field(source, 'name')) || id,
    status,
    ...levels[status],
    heartbeatAgeMs: isNonNegativeInt(heartbeatAgeMs) ? heartbeatAgeMs : null,
    progressAgeMs: isNonNegativeInt(progressAgeMs) ? progressAgeMs : null,
    error: text(error) || null,
  };
  const team = text(field(source, 'team'));
  if (team) card.team = team;
  return Object.freeze(card);
}

function copyCard(source, status) {
  const id = text(field(source, 'id'));
  if (!id) return null;
  return makeCard(source, {
    id, status,
    heartbeatAgeMs: field(source, 'heartbeatAgeMs'),
    progressAgeMs: field(source, 'progressAgeMs'),
    error: field(source, 'error'),
  });
}

function bucketsFor(order) {
  return Object.fromEntries(order.map(status => [status, []]));
}

/** 从席位快照生成只读卡片，按优先级降序排列，同级保留原顺序。 */
export function buildStatusCards(
  agents,
  { now = Date.now(), staleMs = 60_000, stuckMs = 180_000 } = {},
) {
  if (![now, staleMs, stuckMs].every(isNonNegativeInt)) {
    throw new RangeError('now, staleMs and stuckMs must be non-negative safe integers');
  }

  const buckets = bucketsFor(statusOrder);
  for (const agent of records(agents)) {
    const id = text(field(agent, 'id'));
    if (!id) continue;

    const error = text(field(agent, 'error')) || null;
    const state = error ? 'error' : (field(agent, 'status') ?? 'idle');
    if (state !== 'running' && state !== 'idle' && state !== 'error') continue;

    const heartbeatAgeMs = ageMs(now, field(agent, 'lastHeartbeatAt'));
    // 只有运行中的任务需要检测进展；仅上报心跳时，以心跳作为进展依据。
    const progressAgeMs = state === 'running'
      ? ageMs(now, field(agent, 'lastProgressAt')) ?? heartbeatAgeMs
      : null;

    let status = state;
    if (progressAgeMs !== null && progressAgeMs >= stuckMs) {
      status = 'stuck';
    } else if (state !== 'error' && (heartbeatAgeMs === null || heartbeatAgeMs >= staleMs)) {
      status = 'stale';
    }

    buckets[status].push(makeCard(agent, { id, status, heartbeatAgeMs, progressAgeMs, error }));
  }

  return Object.freeze(Object.values(buckets).flat());
}

/** 只依赖有效的 status 字段，不要求卡片已排序。 */
export function summarizeBoardCounts(cards) {
  const counts = { total: 0, running: 0, idle: 0, stale: 0, stuck: 0, error: 0 };
  for (const card of records(cards)) {
    const status = statusOf(card);
    if (!status) continue;
    counts[status]++;
    counts.total++;
  }
  return Object.freeze({ ...counts, health: healthOf(counts) });
}

/** 组名是外部数据，用无原型字典保留所有合法名称。组内沿用输入顺序。 */
export function groupCardsByTeam(cards) {
  const groups = Object.create(null);
  for (const source of records(cards)) {
    const status = statusOf(source);
    if (!status) continue;
    const card = copyCard(source, status);
    if (!card) continue;
    const team = field(card, 'team') ?? 'ungrouped';
    (groups[team] ??= []).push(card);
  }
  for (const group of Object.values(groups)) Object.freeze(group);
  return Object.freeze(groups);
}

/** 接受乱序卡片；每档最多保留 limit 个候选，不按照外部 priority 排序。 */
export function pickTopAlerts(cards, { limit = 5 } = {}) {
  if (!isNonNegativeInt(limit)) throw new RangeError('limit must be a non-negative safe integer');
  if (limit === 0) return Object.freeze([]);

  const buckets = bucketsFor(alertOrder);
  for (const source of records(cards)) {
    const status = statusOf(source);
    if (!status || !Object.hasOwn(buckets, status)) continue;
    const bucket = buckets[status];
    if (bucket.length === limit) continue;
    const card = copyCard(source, status);
    if (card) bucket.push(card);
    if (buckets[alertOrder[0]].length === limit) break;
  }
  const alerts = Object.values(buckets).flat();
  if (alerts.length > limit) alerts.length = limit;
  return Object.freeze(alerts);
}

/** 根据五项有效计数重算总数和健康度，确保摘要只有一行。 */
export function formatBoardLine(counts) {
  const values = Object.create(null);
  const source = isRecord(counts) ? counts : {};
  let total = 0n;
  for (const status of statusOrder) {
    const n = field(source, status);
    values[status] = isNonNegativeInt(n) ? n : 0;
    // 单项是安全整数时，五项之和仍可能超出 Number 的精确范围。
    total += BigInt(values[status]);
  }
  const { running, idle, stale, stuck, error } = values;
  return `总计 ${total}｜运行中 ${running}｜空闲 ${idle}｜心跳异常 ${stale}｜停滞 ${stuck}｜错误 ${error}｜健康度：${healthLabels[healthOf(values)]}`;
}
