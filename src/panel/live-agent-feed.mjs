const eventFields = ['agentId', 'phase', 'progress', 'summary', 'ts'];
const defaultStaleMs = 60000;

function nonEmptyText(value, name) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value.trim();
}

function checkInteger(value, name, min = 0) {
  if (typeof value !== 'number') {
    throw new TypeError(`${name} must be a number`);
  }
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${name} must be a safe integer >= ${min}`);
  }
}

export function normalizeAgentEvent(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('event must be an object');
  }
  for (const field of eventFields) {
    if (!Object.hasOwn(raw, field)) {
      throw new TypeError(`missing event field: ${field}`);
    }
  }

  const agentId = nonEmptyText(raw.agentId, 'agentId');
  const phase = nonEmptyText(raw.phase, 'phase');
  const { progress, summary, ts } = raw;
  if (typeof progress !== 'number') {
    throw new TypeError('progress must be a number');
  }
  if (!Number.isFinite(progress) || progress < 0 || progress > 100) {
    throw new RangeError('progress must be between 0 and 100');
  }
  if (typeof summary !== 'string') {
    throw new TypeError('summary must be a string');
  }
  checkInteger(ts, 'ts');
  return { agentId, phase, progress, summary: summary.trim(), ts };
}

// 保留 R1 快照的可枚举字段和 JSON 形状，同时让检测函数能读到进度时钟。
function withProgressClock(row, lastProgressTs, staleMs) {
  return Object.defineProperties(row, {
    lastProgressTs: { value: lastProgressTs },
    staleMs: { value: staleMs },
  });
}

function atTime(row, nowMs, staleMs) {
  const ageMs = Math.max(0, nowMs - row.ts);
  row.ageMs = ageMs;
  row.stale = ageMs > staleMs;
  return row;
}

export function createAgentFeed({ maxEvents = 500, staleMs = defaultStaleMs } = {}) {
  checkInteger(maxEvents, 'maxEvents', 1);
  checkInteger(staleMs, 'staleMs');

  const timeline = [];
  const agents = new Map();
  let totalIngested = 0;

  function ingest(raw) {
    const event = normalizeAgentEvent(raw);
    if (totalIngested === Number.MAX_SAFE_INTEGER) {
      throw new RangeError('totalIngested would exceed the safe integer limit');
    }

    // 全局最早的记录同时也是所属 Agent 的队首，淘汰和追加均为 O(1)。
    const slot = totalIngested % maxEvents;
    if (totalIngested >= maxEvents) {
      const expired = timeline[slot];
      const owner = agents.get(expired.event.agentId);
      owner.first = expired.next;
      if (!owner.first) owner.last = null;
    }

    let agent = agents.get(event.agentId);
    if (!agent) {
      agent = { latest: event, lastProgressTs: event.ts, first: null, last: null };
      agents.set(event.agentId, agent);
    } else if (event.ts >= agent.latest.ts) {
      if (event.phase !== agent.latest.phase || event.progress !== agent.latest.progress) {
        agent.lastProgressTs = event.ts;
      }
      agent.latest = event;
    }

    const node = { event, next: null };
    if (agent.last) agent.last.next = node;
    else agent.first = node;
    agent.last = node;
    timeline[slot] = node;
    totalIngested++;
    return { ...event };
  }

  function listByAgent(agentId) {
    const id = nonEmptyText(agentId, 'agentId');
    const events = [];
    for (let node = agents.get(id)?.first; node; node = node.next) {
      events.push({ ...node.event });
    }
    return events.sort((a, b) => a.ts - b.ts);
  }

  function latestSnapshot(nowMs = Date.now()) {
    checkInteger(nowMs, 'nowMs');
    return Array.from(agents.values(), ({ latest, lastProgressTs }) => {
      const row = atTime({ ...latest }, nowMs, staleMs);
      return withProgressClock(row, lastProgressTs, staleMs);
    }).sort((a, b) => b.ts - a.ts);
  }

  function stats() {
    const storedEvents = Math.min(totalIngested, maxEvents);
    return {
      maxEvents,
      staleMs,
      totalIngested,
      storedEvents,
      evictedEvents: totalIngested - storedEvents,
      agentCount: agents.size,
    };
  }

  return { ingest, listByAgent, latestSnapshot, stats };
}

// 外部事件数组和快照都走同一校验路径，仅复制已知的标量字段。
function* readRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError('snapshot must be an array');
  for (const raw of rows) {
    const row = normalizeAgentEvent(raw);
    if (Object.hasOwn(raw, 'ageMs')) {
      row.ageMs = raw.ageMs;
      checkInteger(row.ageMs, 'ageMs');
    }
    if (Object.hasOwn(raw, 'stale')) {
      row.stale = raw.stale;
      if (typeof row.stale !== 'boolean') throw new TypeError('stale must be a boolean');
    }
    const lastProgressTs = Object.hasOwn(raw, 'lastProgressTs') ? raw.lastProgressTs : row.ts;
    const staleMs = Object.hasOwn(raw, 'staleMs') ? raw.staleMs : defaultStaleMs;
    checkInteger(lastProgressTs, 'lastProgressTs');
    checkInteger(staleMs, 'staleMs');
    if (lastProgressTs > row.ts) throw new RangeError('lastProgressTs must not exceed ts');
    yield withProgressClock(row, lastProgressTs, staleMs);
  }
}

export function filterFeedByPhase(feed, phase) {
  const target = nonEmptyText(phase, 'phase');
  const rows = Array.isArray(feed) ? feed : feed?.latestSnapshot?.();
  const matches = [];
  for (const row of readRows(rows)) {
    if (row.phase === target) matches.push(row);
  }
  return matches;
}

export function detectStalledAgents(snapshot, nowMs = Date.now()) {
  checkInteger(nowMs, 'nowMs');
  const stalled = [];
  for (const row of readRows(snapshot)) {
    if (row.progress === 100 || nowMs < row.ts) continue;
    if (nowMs - row.lastProgressTs > row.staleMs) {
      stalled.push(atTime(row, nowMs, row.staleMs));
    }
  }
  return stalled;
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

function markdownCell(text) {
  // 不插入原始 HTML；竖线和反斜线均编码，避免反斜线抵消分隔符转义。
  return text
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]+/gu, ' ')
    .replace(/[&<>"'\\|`*_~\[\]()!@.:$#]/gu, ch => entities[ch] ?? `&#${ch.codePointAt(0)};`);
}

export function formatFeedMarkdown(snapshot) {
  const lines = [
    '| Agent | 阶段 | 进度 | 摘要 | 更新时间 (ms) | 事件状态 |',
    '| --- | --- | ---: | --- | ---: | --- |',
  ];
  for (const row of readRows(snapshot)) {
    const status = row.stale === undefined ? '—' : row.stale ? '已过期' : '有效';
    const cells = [
      markdownCell(row.agentId), markdownCell(row.phase), `${row.progress}%`,
      markdownCell(row.summary), row.ts, status,
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}
