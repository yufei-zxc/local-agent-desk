const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_PREVIEW_CAP = 50;
const MIN_TASK_LENGTH = 8;
const MAX_TASK_LENGTH_CAP = 500;
const MIN_SUMMARY_LENGTH = 32;
const MAX_SUMMARY_LENGTH_CAP = 1000;
const MAX_IDENTIFIER_LENGTH = 128;

export const DEFAULT_OPTIONS = Object.freeze({
  staleThresholdMs: 60_000,
  maxPreviewItems: 3,
  maxTaskLength: 80,
  maxSummaryLength: 200,
  roundProgress: false,
  sort: true,
});

const BUILTIN_STATE_ENTRIES = [
  ['error', Object.freeze({ state: 'error', label: 'Error', tone: 'danger', priority: 0, isKnown: true })],
  ['blocked', Object.freeze({ state: 'blocked', label: 'Blocked', tone: 'danger', priority: 1, isKnown: true })],
  ['waiting', Object.freeze({ state: 'waiting', label: 'Waiting', tone: 'warning', priority: 2, isKnown: true })],
  ['degraded', Object.freeze({ state: 'degraded', label: 'Degraded', tone: 'warning', priority: 3, isKnown: true })],
  ['running', Object.freeze({ state: 'running', label: 'Running', tone: 'info', priority: 4, isKnown: true })],
  ['starting', Object.freeze({ state: 'starting', label: 'Starting', tone: 'info', priority: 5, isKnown: true })],
  ['paused', Object.freeze({ state: 'paused', label: 'Paused', tone: 'neutral', priority: 6, isKnown: true })],
  ['idle', Object.freeze({ state: 'idle', label: 'Idle', tone: 'neutral', priority: 7, isKnown: true })],
  ['completed', Object.freeze({ state: 'completed', label: 'Completed', tone: 'success', priority: 8, isKnown: true })],
  ['offline', Object.freeze({ state: 'offline', label: 'Offline', tone: 'muted', priority: 9, isKnown: true })],
  ['unknown', Object.freeze({ state: 'unknown', label: 'Unknown', tone: 'neutral', priority: 10, isKnown: true })],
];

const BUILTIN_STATE_MAP = new Map(BUILTIN_STATE_ENTRIES);

const VALID_TONES = new Set(['danger', 'warning', 'info', 'success', 'neutral', 'muted']);

function createFrozenNullObject(entries) {
  const out = Object.create(null);
  for (const [key, value] of entries) {
    Object.defineProperty(out, key, {
      value,
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
  return Object.freeze(out);
}

export const STATE_META = createFrozenNullObject(BUILTIN_STATE_ENTRIES);

function ownGet(obj, key) {
  if (obj === null || typeof obj !== 'object') {
    return undefined;
  }
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function normalizeZero(n) {
  return Object.is(n, -0) ? 0 : n;
}

function sanitizeInlineText(value, maxLength) {
  if (typeof value !== 'string') {
    return '';
  }
  const len = value.length;
  if (len === 0 || maxLength <= 0) {
    return '';
  }
  let out = '';
  let pendingSpace = false;
  let truncated = false;

  for (let i = 0; i < len; i++) {
    const code = value.charCodeAt(i);
    if (
      code <= 32
      || (code >= 0x7f && code <= 0x9f)
      || code === 0x2028
      || code === 0x2029
    ) {
      if (out.length > 0) {
        pendingSpace = true;
      }
      continue;
    }
    const needed = pendingSpace ? 2 : 1;
    if (out.length + needed > maxLength) {
      truncated = true;
      break;
    }
    if (pendingSpace) {
      out += ' ';
      pendingSpace = false;
    }
    out += value[i];
  }

  if (truncated) {
    if (maxLength <= 3) {
      return out.slice(0, maxLength);
    }
    return `${out.slice(0, maxLength - 3).trimEnd()}...`;
  }
  return out;
}

function normalizeIdentifier(value, fallback) {
  if (typeof value === 'string') {
    const cleaned = sanitizeInlineText(value, MAX_IDENTIFIER_LENGTH);
    return cleaned.length > 0 ? cleaned : fallback;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(normalizeZero(value));
  }
  return fallback;
}

function parseTimestamp(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? normalizeZero(value) : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? normalizeZero(ms) : null;
  }
  return null;
}

function clampThreshold(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return DEFAULT_OPTIONS.staleThresholdMs;
  }
  return normalizeZero(Math.min(MAX_SAFE, value));
}

function clampIntegerOption(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const floored = Math.floor(value);
  if (floored < min) return min;
  if (floored > max) return max;
  return normalizeZero(floored);
}

function formatFallbackLabel(stateKey) {
  const cleaned = sanitizeInlineText(stateKey, 64);
  if (cleaned.length === 0) {
    return 'Unknown';
  }
  return cleaned[0].toUpperCase() + cleaned.slice(1);
}

function readCustomStateEntry(stateMap, stateKey) {
  if (!stateMap) {
    return undefined;
  }
  if (stateMap instanceof Map) {
    return stateMap.get(stateKey);
  }
  if (typeof stateMap === 'object' && !Array.isArray(stateMap)) {
    return Object.hasOwn(stateMap, stateKey) ? stateMap[stateKey] : undefined;
  }
  return undefined;
}

export function clampProgress(value, options) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  let clamped;
  if (value <= 0) {
    clamped = 0;
  } else if (value >= 100) {
    clamped = 100;
  } else {
    clamped = value;
  }
  const shouldRound = Boolean(ownGet(options, 'round') ?? ownGet(options, 'roundProgress'));
  if (shouldRound) {
    clamped = Math.round(clamped);
  }
  return normalizeZero(clamped);
}

export function resolveStateMeta(state, options) {
  const rawNormalized = typeof state === 'string'
    ? sanitizeInlineText(state, 64).toLowerCase()
    : '';
  const stateKey = rawNormalized.length > 0 ? rawNormalized : 'unknown';

  const customMap = ownGet(options, 'stateMap');
  const custom = readCustomStateEntry(customMap, stateKey);

  if (custom && typeof custom === 'object') {
    const builtin = BUILTIN_STATE_MAP.get(stateKey);
    const rawLabel = ownGet(custom, 'label');
    const rawTone = ownGet(custom, 'tone');
    const rawPriority = ownGet(custom, 'priority');

    const label = typeof rawLabel === 'string' && sanitizeInlineText(rawLabel, 64).length > 0
      ? sanitizeInlineText(rawLabel, 64)
      : (builtin ? builtin.label : formatFallbackLabel(stateKey));
    const normalizedTone = typeof rawTone === 'string' ? rawTone.trim().toLowerCase() : '';
    const tone = VALID_TONES.has(normalizedTone)
      ? normalizedTone
      : (builtin ? builtin.tone : 'neutral');
    const priority = typeof rawPriority === 'number' && Number.isFinite(rawPriority)
      ? normalizeZero(Math.max(0, Math.min(1000, rawPriority)))
      : (builtin ? builtin.priority : 10);

    return Object.freeze({
      state: stateKey,
      label,
      tone,
      priority,
      isKnown: true,
    });
  }

  const builtin = BUILTIN_STATE_MAP.get(stateKey);
  if (builtin) {
    return builtin;
  }

  return Object.freeze({
    state: stateKey,
    label: formatFallbackLabel(stateKey),
    tone: 'neutral',
    priority: 10,
    isKnown: false,
  });
}

function formatAgeLabel(ageMs) {
  if (ageMs < 1000) {
    return 'just now';
  }
  const seconds = Math.floor(ageMs / 1000);
  if (seconds < 60) {
    return `${seconds}s ago`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function detectStale(updatedAt, now, options) {
  const thresholdMs = clampThreshold(ownGet(options, 'staleThresholdMs'));
  const updatedMs = parseTimestamp(updatedAt);
  const nowMs = parseTimestamp(now);

  if (updatedMs === null || nowMs === null) {
    return Object.freeze({
      isStale: false,
      ageMs: null,
      isFuture: false,
      futureByMs: 0,
      hasTimestamp: updatedMs !== null,
      thresholdMs,
      label: 'unknown',
    });
  }

  const rawDiff = nowMs - updatedMs;

  if (rawDiff === Infinity) {
    return Object.freeze({
      isStale: true,
      ageMs: MAX_SAFE,
      isFuture: false,
      futureByMs: 0,
      hasTimestamp: true,
      thresholdMs,
      label: formatAgeLabel(MAX_SAFE),
    });
  }

  if (rawDiff === -Infinity) {
    return Object.freeze({
      isStale: false,
      ageMs: 0,
      isFuture: true,
      futureByMs: MAX_SAFE,
      hasTimestamp: true,
      thresholdMs,
      label: 'ahead',
    });
  }

  if (rawDiff < 0) {
    const futureByMs = normalizeZero(Math.min(MAX_SAFE, Math.abs(rawDiff)));
    return Object.freeze({
      isStale: false,
      ageMs: 0,
      isFuture: true,
      futureByMs,
      hasTimestamp: true,
      thresholdMs,
      label: 'ahead',
    });
  }

  const ageMs = normalizeZero(Math.min(MAX_SAFE, rawDiff));
  const isStale = thresholdMs === 0 ? ageMs > 0 : ageMs >= thresholdMs;

  return Object.freeze({
    isStale,
    ageMs,
    isFuture: false,
    futureByMs: 0,
    hasTimestamp: true,
    thresholdMs,
    label: formatAgeLabel(ageMs),
  });
}

const QUEUE_LABEL_KEYS = ['label', 'name', 'title', 'id'];

function extractQueueItemLabel(item) {
  if (typeof item === 'string') {
    return sanitizeInlineText(item, 48);
  }
  if (typeof item === 'number' && Number.isFinite(item)) {
    return String(normalizeZero(item));
  }
  if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
    for (let i = 0; i < QUEUE_LABEL_KEYS.length; i++) {
      const candidate = ownGet(item, QUEUE_LABEL_KEYS[i]);
      if (typeof candidate === 'string') {
        const cleaned = sanitizeInlineText(candidate, 48);
        if (cleaned.length > 0) {
          return cleaned;
        }
      } else if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        return String(normalizeZero(candidate));
      }
    }
  }
  return '';
}

export function summarizeQueue(queue, options) {
  const maxPreview = clampIntegerOption(
    ownGet(options, 'maxPreviewItems'),
    DEFAULT_OPTIONS.maxPreviewItems,
    0,
    MAX_PREVIEW_CAP,
  );

  if (typeof queue === 'number') {
    if (!Number.isFinite(queue) || queue <= 0) {
      return Object.freeze({
        count: 0,
        preview: Object.freeze([]),
        overflow: 0,
        isEmpty: true,
        label: 'empty',
      });
    }
    const count = normalizeZero(Math.min(MAX_SAFE, Math.floor(queue)));
    return Object.freeze({
      count,
      preview: Object.freeze([]),
      overflow: count,
      isEmpty: count === 0,
      label: count === 0 ? 'empty' : `${count} queued`,
    });
  }

  if (!Array.isArray(queue) || queue.length === 0) {
    return Object.freeze({
      count: 0,
      preview: Object.freeze([]),
      overflow: 0,
      isEmpty: true,
      label: 'empty',
    });
  }

  let count = 0;
  const preview = [];
  const len = queue.length;

  for (let i = 0; i < len; i++) {
    if (!(i in queue)) {
      continue;
    }
    const label = extractQueueItemLabel(queue[i]);
    if (label.length === 0) {
      continue;
    }
    count += 1;
    if (preview.length < maxPreview) {
      preview.push(label);
    }
  }

  const overflow = Math.max(0, count - preview.length);
  let label;
  if (count === 0) {
    label = 'empty';
  } else if (preview.length === 0) {
    label = `${count} queued`;
  } else if (overflow > 0) {
    label = `${count} queued (${preview.join(', ')} +${overflow})`;
  } else {
    label = `${count} queued (${preview.join(', ')})`;
  }

  return Object.freeze({
    count,
    preview: Object.freeze(preview),
    overflow,
    isEmpty: count === 0,
    label,
  });
}

export function formatCardSummary(card, options) {
  if (card === null || typeof card !== 'object') {
    throw new TypeError('Card must be a non-null object');
  }
  const maxSummaryLength = clampIntegerOption(
    ownGet(options, 'maxSummaryLength'),
    DEFAULT_OPTIONS.maxSummaryLength,
    MIN_SUMMARY_LENGTH,
    MAX_SUMMARY_LENGTH_CAP,
  );
  const maxTaskLength = clampIntegerOption(
    ownGet(options, 'maxTaskLength'),
    DEFAULT_OPTIONS.maxTaskLength,
    MIN_TASK_LENGTH,
    MAX_TASK_LENGTH_CAP,
  );

  const stateLabel = sanitizeInlineText(ownGet(card, 'stateLabel'), 64) || 'Unknown';
  const name = sanitizeInlineText(ownGet(card, 'name'), MAX_IDENTIFIER_LENGTH)
    || sanitizeInlineText(ownGet(card, 'id'), MAX_IDENTIFIER_LENGTH)
    || 'unknown';
  const task = sanitizeInlineText(ownGet(card, 'task'), maxTaskLength);
  const progress = clampProgress(ownGet(card, 'progress'));
  const progressText = `${Math.round(progress)}%`;

  const queueObj = ownGet(card, 'queue');
  const queueCount = queueObj && typeof queueObj === 'object' && typeof ownGet(queueObj, 'count') === 'number' && Number.isFinite(ownGet(queueObj, 'count'))
    ? Math.max(0, Math.min(MAX_SAFE, Math.floor(ownGet(queueObj, 'count'))))
    : 0;

  const staleObj = ownGet(card, 'stale');
  const isStale = Boolean(staleObj && typeof staleObj === 'object' && ownGet(staleObj, 'isStale'));

  const details = [progressText];
  if (queueCount > 0) {
    details.push(`${queueCount} queued`);
  }
  if (isStale) {
    details.push('stale');
  }

  const head = task.length > 0
    ? `[${stateLabel}] ${name}: ${task}`
    : `[${stateLabel}] ${name}`;

  const rawSummary = `${head} (${details.join(', ')})`;
  return sanitizeInlineText(rawSummary, maxSummaryLength);
}

function buildIgnoreStaleSet(options) {
  const raw = ownGet(options, 'ignoreStaleStates');
  if (!raw) {
    return null;
  }
  const set = new Set();
  const list = raw instanceof Set || Array.isArray(raw) ? raw : [];
  for (const item of list) {
    if (typeof item === 'string') {
      const normalized = sanitizeInlineText(item, 64).toLowerCase();
      if (normalized.length > 0) {
        set.add(normalized);
      }
    }
  }
  return set.size > 0 ? set : null;
}

function toAgentCardInternal(record, now, options, ignoreStaleSet) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    throw new TypeError('Agent record must be a non-null plain object');
  }

  const maxTaskLength = clampIntegerOption(
    ownGet(options, 'maxTaskLength'),
    DEFAULT_OPTIONS.maxTaskLength,
    MIN_TASK_LENGTH,
    MAX_TASK_LENGTH_CAP,
  );

  const id = normalizeIdentifier(ownGet(record, 'id'), 'unknown');
  const name = normalizeIdentifier(ownGet(record, 'name'), id);
  const stateMeta = resolveStateMeta(ownGet(record, 'state'), options);
  const task = sanitizeInlineText(ownGet(record, 'task'), maxTaskLength);
  const progress = clampProgress(ownGet(record, 'progress'), options);
  const progressLabel = `${Math.round(progress)}%`;
  const updatedAt = parseTimestamp(ownGet(record, 'updatedAt'));

  let stale = detectStale(updatedAt, now, options);
  if (stale.isStale && ignoreStaleSet && ignoreStaleSet.has(stateMeta.state)) {
    stale = Object.freeze({
      ...stale,
      isStale: false,
    });
  }

  const queue = summarizeQueue(ownGet(record, 'queue'), options);
  const statePriority = stateMeta.priority;
  const attentionPriority = normalizeZero(statePriority * 2 + (stale.isStale ? 0 : 1));
  const needsAttention = stateMeta.tone === 'danger' || stateMeta.tone === 'warning' || stale.isStale;

  const baseCard = {
    id,
    name,
    state: stateMeta.state,
    stateLabel: stateMeta.label,
    tone: stateMeta.tone,
    statePriority,
    attentionPriority,
    needsAttention,
    task,
    progress,
    progressLabel,
    updatedAt,
    stale,
    queue,
  };

  const summary = formatCardSummary(baseCard, options);

  return Object.freeze({
    ...baseCard,
    summary,
  });
}

export function toAgentCard(record, now, options) {
  return toAgentCardInternal(record, now, options, buildIgnoreStaleSet(options));
}

function compareStrings(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function sortAgentCards(cards) {
  if (!Array.isArray(cards)) {
    throw new TypeError('Cards must be an array');
  }
  const len = cards.length;
  if (len <= 1) {
    return Object.freeze(cards.slice());
  }

  const decorated = new Array(len);
  for (let i = 0; i < len; i++) {
    const card = cards[i];
    const prioRaw = ownGet(card, 'attentionPriority');
    const prio = typeof prioRaw === 'number' && Number.isFinite(prioRaw) ? prioRaw : MAX_SAFE;
    const nameRaw = ownGet(card, 'name');
    const name = typeof nameRaw === 'string' ? nameRaw : '';
    const idRaw = ownGet(card, 'id');
    const id = typeof idRaw === 'string' ? idRaw : '';
    decorated[i] = {
      card,
      prio,
      nameLower: name.toLowerCase(),
      name,
      id,
      index: i,
    };
  }

  decorated.sort((a, b) => {
    if (a.prio !== b.prio) return a.prio < b.prio ? -1 : 1;
    const byNameLower = compareStrings(a.nameLower, b.nameLower);
    if (byNameLower !== 0) return byNameLower;
    const byName = compareStrings(a.name, b.name);
    if (byName !== 0) return byName;
    const byId = compareStrings(a.id, b.id);
    if (byId !== 0) return byId;
    return a.index - b.index;
  });

  const sorted = new Array(len);
  for (let i = 0; i < len; i++) {
    sorted[i] = decorated[i].card;
  }
  return Object.freeze(sorted);
}

export function groupAgentCardsByState(cards) {
  if (!Array.isArray(cards)) {
    throw new TypeError('Cards must be an array');
  }

  const buckets = new Map();
  const statePriorities = new Map();

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    const rawState = ownGet(card, 'state');
    const stateKey = typeof rawState === 'string' && rawState.length > 0 ? rawState : 'unknown';

    let list = buckets.get(stateKey);
    if (!list) {
      list = [];
      buckets.set(stateKey, list);
      const rawPrio = ownGet(card, 'statePriority');
      const prio = typeof rawPrio === 'number' && Number.isFinite(rawPrio)
        ? rawPrio
        : (BUILTIN_STATE_MAP.get(stateKey)?.priority ?? 10);
      statePriorities.set(stateKey, prio);
    }
    list.push(card);
  }

  const orderedKeys = Array.from(buckets.keys()).sort((a, b) => {
    const pa = statePriorities.get(a) ?? 10;
    const pb = statePriorities.get(b) ?? 10;
    if (pa !== pb) return pa < pb ? -1 : 1;
    return compareStrings(a, b);
  });

  const entries = new Array(orderedKeys.length);
  for (let i = 0; i < orderedKeys.length; i++) {
    const key = orderedKeys[i];
    entries[i] = [key, Object.freeze(buckets.get(key))];
  }
  return createFrozenNullObject(entries);
}

export function toAgentCards(records, now, options) {
  if (!Array.isArray(records)) {
    throw new TypeError('Agent records must be an array');
  }
  const len = records.length;
  const ignoreStaleSet = buildIgnoreStaleSet(options);
  const built = new Array(len);
  for (let i = 0; i < len; i++) {
    built[i] = toAgentCardInternal(records[i], now, options, ignoreStaleSet);
  }
  const shouldSort = ownGet(options, 'sort') !== false;
  return shouldSort ? sortAgentCards(built) : Object.freeze(built);
}

function isBuiltCard(item) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    return false;
  }
  const stale = ownGet(item, 'stale');
  const queue = ownGet(item, 'queue');
  return typeof ownGet(item, 'attentionPriority') === 'number'
    && stale !== null && typeof stale === 'object' && !Array.isArray(stale)
    && typeof ownGet(stale, 'isStale') === 'boolean'
    && queue !== null && typeof queue === 'object' && !Array.isArray(queue)
    && typeof ownGet(queue, 'count') === 'number';
}

export function summarizeAgentFleet(cardsOrRecords, now, options) {
  if (!Array.isArray(cardsOrRecords)) {
    throw new TypeError('Input must be an array of cards or records');
  }

  const total = cardsOrRecords.length;
  if (total === 0) {
    return Object.freeze({
      total: 0,
      attentionCount: 0,
      staleCount: 0,
      totalQueued: 0,
      averageProgress: 0,
      countsByState: createFrozenNullObject([]),
      countsByTone: createFrozenNullObject([]),
      topAttentionId: null,
      summaryLine: '0 agents',
    });
  }

  const stateCounts = new Map();
  const toneCounts = new Map();
  let attentionCount = 0;
  let staleCount = 0;
  let totalQueued = 0;
  let runningMean = 0;

  let bestCard = null;
  let bestPrio = Infinity;
  let bestNameLower = '';
  let bestName = '';
  let bestId = '';

  const ignoreStaleSet = buildIgnoreStaleSet(options);

  for (let i = 0; i < total; i++) {
    const item = cardsOrRecords[i];
    const card = isBuiltCard(item) ? item : toAgentCardInternal(item, now, options, ignoreStaleSet);

    const stateKey = typeof ownGet(card, 'state') === 'string' && ownGet(card, 'state').length > 0
      ? ownGet(card, 'state')
      : 'unknown';
    stateCounts.set(stateKey, (stateCounts.get(stateKey) ?? 0) + 1);

    const toneKey = typeof ownGet(card, 'tone') === 'string' && ownGet(card, 'tone').length > 0
      ? ownGet(card, 'tone')
      : 'neutral';
    toneCounts.set(toneKey, (toneCounts.get(toneKey) ?? 0) + 1);

    if (ownGet(card, 'needsAttention')) {
      attentionCount += 1;
    }

    const staleObj = ownGet(card, 'stale');
    if (staleObj && typeof staleObj === 'object' && ownGet(staleObj, 'isStale')) {
      staleCount += 1;
    }

    const queueObj = ownGet(card, 'queue');
    const qCount = queueObj && typeof queueObj === 'object' ? ownGet(queueObj, 'count') : 0;
    if (typeof qCount === 'number' && Number.isFinite(qCount) && qCount > 0) {
      const safeAdd = Math.min(MAX_SAFE, Math.floor(qCount));
      totalQueued = safeAdd >= MAX_SAFE - totalQueued ? MAX_SAFE : totalQueued + safeAdd;
    }

    const progress = clampProgress(ownGet(card, 'progress'));
    runningMean += (progress - runningMean) / (i + 1);

    const prioRaw = ownGet(card, 'attentionPriority');
    const prio = typeof prioRaw === 'number' && Number.isFinite(prioRaw) ? prioRaw : MAX_SAFE;
    const name = typeof ownGet(card, 'name') === 'string' ? ownGet(card, 'name') : '';
    const nameLower = name.toLowerCase();
    const id = typeof ownGet(card, 'id') === 'string' ? ownGet(card, 'id') : '';

    const isBetter = bestCard === null
      || prio < bestPrio
      || (prio === bestPrio && (
        nameLower < bestNameLower
        || (nameLower === bestNameLower && (name < bestName || (name === bestName && id < bestId)))
      ));

    if (isBetter) {
      bestCard = card;
      bestPrio = prio;
      bestNameLower = nameLower;
      bestName = name;
      bestId = id;
    }
  }

  const averageProgress = normalizeZero(Math.round(runningMean * 100) / 100);
  const roundedAvg = Math.round(averageProgress);
  const agentWord = total === 1 ? 'agent' : 'agents';
  const summaryLine = `${total} ${agentWord}: ${attentionCount} attention, ${staleCount} stale, ${totalQueued} queued, avg ${roundedAvg}%`;

  return Object.freeze({
    total,
    attentionCount,
    staleCount,
    totalQueued,
    averageProgress,
    countsByState: createFrozenNullObject(stateCounts.entries()),
    countsByTone: createFrozenNullObject(toneCounts.entries()),
    topAttentionId: bestCard ? bestId : null,
    summaryLine,
  });
}

function buildNormalizedSet(input) {
  if (typeof input === 'string') {
    const cleaned = sanitizeInlineText(input, 64).toLowerCase();
    return cleaned.length > 0 ? new Set([cleaned]) : null;
  }
  if (Array.isArray(input) || input instanceof Set) {
    const set = new Set();
    for (const item of input) {
      if (typeof item === 'string') {
        const cleaned = sanitizeInlineText(item, 64).toLowerCase();
        if (cleaned.length > 0) {
          set.add(cleaned);
        }
      }
    }
    return set.size > 0 ? set : null;
  }
  return null;
}

export function filterAgentCards(cards, criteria) {
  if (!Array.isArray(cards)) {
    throw new TypeError('Cards must be an array');
  }
  if (criteria === undefined || criteria === null) {
    return Object.freeze(cards.slice());
  }
  if (typeof criteria !== 'object' || Array.isArray(criteria)) {
    throw new TypeError('Filter criteria must be an object');
  }

  const statesSet = buildNormalizedSet(ownGet(criteria, 'states'));
  const tonesSet = buildNormalizedSet(ownGet(criteria, 'tones'));
  const staleOnly = ownGet(criteria, 'staleOnly') === true;
  const freshOnly = ownGet(criteria, 'freshOnly') === true;
  const attentionOnly = ownGet(criteria, 'attentionOnly') === true;

  const rawMinProgress = ownGet(criteria, 'minProgress');
  const minProgress = typeof rawMinProgress === 'number' && Number.isFinite(rawMinProgress)
    ? rawMinProgress
    : null;
  const rawMaxProgress = ownGet(criteria, 'maxProgress');
  const maxProgress = typeof rawMaxProgress === 'number' && Number.isFinite(rawMaxProgress)
    ? rawMaxProgress
    : null;
  const rawMinQueue = ownGet(criteria, 'minQueue');
  const minQueue = typeof rawMinQueue === 'number' && Number.isFinite(rawMinQueue)
    ? rawMinQueue
    : null;

  const rawQuery = ownGet(criteria, 'query');
  const query = typeof rawQuery === 'string'
    ? sanitizeInlineText(rawQuery, 128).toLowerCase()
    : '';

  if (staleOnly && freshOnly) {
    return Object.freeze([]);
  }
  if (minProgress !== null && maxProgress !== null && minProgress > maxProgress) {
    return Object.freeze([]);
  }

  const matched = [];
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    if (card === null || typeof card !== 'object') {
      continue;
    }

    if (statesSet) {
      const cardState = typeof ownGet(card, 'state') === 'string' ? ownGet(card, 'state').toLowerCase() : '';
      if (!statesSet.has(cardState)) continue;
    }
    if (tonesSet) {
      const cardTone = typeof ownGet(card, 'tone') === 'string' ? ownGet(card, 'tone').toLowerCase() : '';
      if (!tonesSet.has(cardTone)) continue;
    }

    const staleObj = ownGet(card, 'stale');
    const isStale = Boolean(staleObj && typeof staleObj === 'object' && ownGet(staleObj, 'isStale'));
    if (staleOnly && !isStale) continue;
    if (freshOnly && isStale) continue;

    if (attentionOnly && ownGet(card, 'needsAttention') !== true) continue;

    const progress = clampProgress(ownGet(card, 'progress'));
    if (minProgress !== null && progress < minProgress) continue;
    if (maxProgress !== null && progress > maxProgress) continue;

    const queueObj = ownGet(card, 'queue');
    const queueCount = queueObj && typeof queueObj === 'object' && typeof ownGet(queueObj, 'count') === 'number' && Number.isFinite(ownGet(queueObj, 'count'))
      ? ownGet(queueObj, 'count')
      : 0;
    if (minQueue !== null && queueCount < minQueue) continue;

    if (query.length > 0) {
      const id = typeof ownGet(card, 'id') === 'string' ? ownGet(card, 'id').toLowerCase() : '';
      const name = typeof ownGet(card, 'name') === 'string' ? ownGet(card, 'name').toLowerCase() : '';
      const task = typeof ownGet(card, 'task') === 'string' ? ownGet(card, 'task').toLowerCase() : '';
      const stateLabel = typeof ownGet(card, 'stateLabel') === 'string' ? ownGet(card, 'stateLabel').toLowerCase() : '';
      const summary = typeof ownGet(card, 'summary') === 'string' ? ownGet(card, 'summary').toLowerCase() : '';
      if (
        !id.includes(query)
        && !name.includes(query)
        && !task.includes(query)
        && !stateLabel.includes(query)
        && !summary.includes(query)
      ) {
        continue;
      }
    }

    matched.push(card);
  }

  return Object.freeze(matched);
}

function getCardStaleFlag(card) {
  const staleObj = ownGet(card, 'stale');
  return Boolean(staleObj && typeof staleObj === 'object' && ownGet(staleObj, 'isStale'));
}

function getCardQueueCount(card) {
  const queueObj = ownGet(card, 'queue');
  const count = queueObj && typeof queueObj === 'object' ? ownGet(queueObj, 'count') : 0;
  return typeof count === 'number' && Number.isFinite(count) ? count : 0;
}

export function diffAgentCardSnapshots(previousCards, nextCards) {
  if (!Array.isArray(previousCards) || !Array.isArray(nextCards)) {
    throw new TypeError('Both previousCards and nextCards must be arrays');
  }

  const prevById = new Map();
  for (let i = 0; i < previousCards.length; i++) {
    const card = previousCards[i];
    if (card !== null && typeof card === 'object') {
      const id = normalizeIdentifier(ownGet(card, 'id'), '');
      if (id.length > 0) {
        prevById.set(id, card);
      }
    }
  }

  const nextById = new Map();
  for (let i = 0; i < nextCards.length; i++) {
    const card = nextCards[i];
    if (card !== null && typeof card === 'object') {
      const id = normalizeIdentifier(ownGet(card, 'id'), '');
      if (id.length > 0) {
        nextById.set(id, card);
      }
    }
  }

  const added = [];
  const removed = [];
  const changed = [];
  const unchangedIds = [];

  for (const [id, nextCard] of nextById.entries()) {
    const prevCard = prevById.get(id);
    if (!prevCard) {
      added.push(nextCard);
      continue;
    }

    const fields = [];
    if (ownGet(prevCard, 'name') !== ownGet(nextCard, 'name')) fields.push('name');
    if (ownGet(prevCard, 'state') !== ownGet(nextCard, 'state')) fields.push('state');
    if (ownGet(prevCard, 'tone') !== ownGet(nextCard, 'tone')) fields.push('tone');
    if (ownGet(prevCard, 'task') !== ownGet(nextCard, 'task')) fields.push('task');
    if (clampProgress(ownGet(prevCard, 'progress')) !== clampProgress(ownGet(nextCard, 'progress'))) fields.push('progress');
    if (getCardStaleFlag(prevCard) !== getCardStaleFlag(nextCard)) fields.push('stale');
    if (getCardQueueCount(prevCard) !== getCardQueueCount(nextCard)) fields.push('queueCount');
    if (ownGet(prevCard, 'summary') !== ownGet(nextCard, 'summary')) fields.push('summary');

    if (fields.length > 0) {
      changed.push(Object.freeze({
        id,
        previous: prevCard,
        next: nextCard,
        fields: Object.freeze(fields),
      }));
    } else {
      unchangedIds.push(id);
    }
  }

  for (const [id, prevCard] of prevById.entries()) {
    if (!nextById.has(id)) {
      removed.push(prevCard);
    }
  }

  const hasChanges = added.length > 0 || removed.length > 0 || changed.length > 0;
  const summaryLine = hasChanges
    ? `${added.length} added, ${removed.length} removed, ${changed.length} changed, ${unchangedIds.length} unchanged`
    : `no changes (${unchangedIds.length} unchanged)`;

  return Object.freeze({
    added: Object.freeze(added),
    removed: Object.freeze(removed),
    changed: Object.freeze(changed),
    unchangedIds: Object.freeze(unchangedIds),
    hasChanges,
    summaryLine,
  });
}
