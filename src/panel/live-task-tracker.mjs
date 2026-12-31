/**
 * opt-live-task-tracker
 *
 * Zero-dependency native ESM module for tracking live agent task progress records:
 *   { id, agentId, title, startedAt, etaMs, updatedAt, status, progress }
 *
 * Numeric policy:
 *   All numeric inputs are strictly validated and non-finite numbers (NaN, Infinity,
 *   -Infinity) or non-number values are consistently rejected with TypeError/RangeError.
 *   Finite progress values are clamped to [0, 100] and -0 is normalized to 0.
 *   Derived ratios and thresholds that overflow finite IEEE-754 range resolve to null
 *   instead of leaking Infinity or NaN.
 *
 * Safety & immutability:
 *   - Inputs are never mutated.
 *   - Returned records, evaluations, lists, queries, summaries, and snapshots are frozen.
 *   - Internal maps and null-prototype objects with Object.hasOwn protect against
 *     prototype-named keys (e.g. "__proto__", "constructor", "toString").
 */

export const SNAPSHOT_VERSION = 1;
export const PROGRESS_MIN = 0;
export const PROGRESS_MAX = 100;

export const TASK_STATUSES = Object.freeze([
  'queued',
  'running',
  'paused',
  'blocked',
  'completed',
  'failed',
  'cancelled',
]);

export const ACTIVE_STATUSES = Object.freeze([
  'queued',
  'running',
  'paused',
  'blocked',
]);

export const TERMINAL_STATUSES = Object.freeze([
  'completed',
  'failed',
  'cancelled',
]);

export const SEVERITY_LEVELS = Object.freeze([
  'critical',
  'high',
  'medium',
]);

export const DEFAULT_OPTIONS = Object.freeze({
  overdueRatio: 1.5,
  staleAfterMs: 60_000,
});

const VALID_STATUS_SET = new Set(TASK_STATUSES);
const TERMINAL_STATUS_SET = new Set(TERMINAL_STATUSES);

const ALLOWED_TRANSITIONS = new Map([
  ['queued', Object.freeze(['running', 'blocked', 'cancelled', 'failed'])],
  ['running', Object.freeze(['paused', 'blocked', 'completed', 'failed', 'cancelled'])],
  ['paused', Object.freeze(['running', 'blocked', 'cancelled', 'failed'])],
  ['blocked', Object.freeze(['running', 'paused', 'cancelled', 'failed'])],
  ['completed', Object.freeze([])],
  ['failed', Object.freeze([])],
  ['cancelled', Object.freeze([])],
]);

const ALLOWED_TRANSITION_SETS = new Map(
  Array.from(ALLOWED_TRANSITIONS.entries(), ([status, targets]) => [status, new Set(targets)]),
);

const SEVERITY_RANK = new Map([
  ['critical', 3],
  ['high', 2],
  ['medium', 1],
]);

function hasOwn(obj, key) {
  return obj !== null && typeof obj === 'object' && Object.hasOwn(obj, key);
}

function getOwn(obj, key) {
  return hasOwn(obj, key) ? obj[key] : undefined;
}

const OBJECT_TO_STRING = Object.prototype.toString;

function assertPlainObject(value, label) {
  if (value === null || typeof value !== 'object' || OBJECT_TO_STRING.call(value) !== '[object Object]') {
    throw new TypeError(`${label} must be a non-null plain object`);
  }
}

function assertFiniteNumber(value, label) {
  if (typeof value !== 'number') {
    throw new TypeError(`${label} must be a finite number`);
  }
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return value === 0 ? 0 : value;
}

function assertNonNegativeNumber(value, label) {
  const num = assertFiniteNumber(value, label);
  if (num < 0) {
    throw new RangeError(`${label} must be a non-negative finite number`);
  }
  return num;
}

function assertPositiveNumber(value, label) {
  const num = assertFiniteNumber(value, label);
  if (num <= 0) {
    throw new RangeError(`${label} must be a positive finite number`);
  }
  return num;
}

function assertNonNegativeInteger(value, label) {
  const num = assertNonNegativeNumber(value, label);
  if (!Number.isInteger(num) || !Number.isSafeInteger(num)) {
    throw new RangeError(`${label} must be a non-negative safe integer`);
  }
  return num;
}

function assertPositiveSafeInteger(value, label) {
  const num = assertPositiveNumber(value, label);
  if (!Number.isInteger(num) || !Number.isSafeInteger(num)) {
    throw new RangeError(`${label} must be a positive safe integer`);
  }
  return num;
}

function assertBoolean(value, label) {
  if (typeof value !== 'boolean') {
    throw new TypeError(`${label} must be a boolean`);
  }
  return value;
}

function assertNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value;
}

function compareStrings(a, b) {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function toFrozenNullProtoRecord(entries) {
  const record = Object.create(null);
  for (const [key, value] of entries) {
    Object.defineProperty(record, key, {
      value,
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
  return Object.freeze(record);
}

function createZeroStatusCounters() {
  const counts = Object.create(null);
  for (let i = 0; i < TASK_STATUSES.length; i += 1) {
    counts[TASK_STATUSES[i]] = 0;
  }
  return counts;
}

function freezeStatusCounters(counts) {
  const frozen = Object.create(null);
  for (let i = 0; i < TASK_STATUSES.length; i += 1) {
    const status = TASK_STATUSES[i];
    Object.defineProperty(frozen, status, {
      value: counts[status],
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
  return Object.freeze(frozen);
}

function normalizeOptions(options, base = DEFAULT_OPTIONS) {
  const baseMaxTasks = hasOwn(base, 'maxTasks') ? base.maxTasks : null;

  if (options === undefined) {
    if (baseMaxTasks !== null) {
      return Object.freeze({
        overdueRatio: base.overdueRatio,
        staleAfterMs: base.staleAfterMs,
        maxTasks: baseMaxTasks,
      });
    }
    return Object.freeze({
      overdueRatio: base.overdueRatio,
      staleAfterMs: base.staleAfterMs,
    });
  }
  assertPlainObject(options, 'options');

  const rawOverdueRatio = getOwn(options, 'overdueRatio');
  const overdueRatio = rawOverdueRatio !== undefined
    ? assertPositiveNumber(rawOverdueRatio, 'options.overdueRatio')
    : base.overdueRatio;

  const rawStaleAfterMs = getOwn(options, 'staleAfterMs');
  const staleAfterMs = rawStaleAfterMs !== undefined
    ? assertNonNegativeNumber(rawStaleAfterMs, 'options.staleAfterMs')
    : base.staleAfterMs;

  const rawMaxTasks = getOwn(options, 'maxTasks');
  let maxTasks = baseMaxTasks;
  if (rawMaxTasks === null) {
    maxTasks = null;
  } else if (rawMaxTasks !== undefined) {
    maxTasks = assertPositiveSafeInteger(rawMaxTasks, 'options.maxTasks');
  }

  if (maxTasks !== null) {
    return Object.freeze({
      overdueRatio,
      staleAfterMs,
      maxTasks,
    });
  }

  return Object.freeze({
    overdueRatio,
    staleAfterMs,
  });
}

function assertValidStatus(status, label = 'status') {
  if (typeof status !== 'string' || !VALID_STATUS_SET.has(status)) {
    throw new RangeError(`${label} must be one of: ${TASK_STATUSES.join(', ')}`);
  }
  return status;
}

function normalizeTaskRecord(input) {
  assertPlainObject(input, 'task');

  const id = assertNonEmptyString(getOwn(input, 'id'), 'task.id');
  const agentId = assertNonEmptyString(getOwn(input, 'agentId'), 'task.agentId');
  const title = assertNonEmptyString(getOwn(input, 'title'), 'task.title');
  const startedAt = assertNonNegativeNumber(getOwn(input, 'startedAt'), 'task.startedAt');
  const etaMs = assertNonNegativeNumber(getOwn(input, 'etaMs'), 'task.etaMs');

  const rawUpdatedAt = getOwn(input, 'updatedAt');
  const updatedAt = rawUpdatedAt !== undefined
    ? assertNonNegativeNumber(rawUpdatedAt, 'task.updatedAt')
    : startedAt;

  if (updatedAt < startedAt) {
    throw new RangeError('task.updatedAt must be greater than or equal to task.startedAt');
  }

  const rawStatus = getOwn(input, 'status');
  const status = rawStatus !== undefined
    ? assertValidStatus(rawStatus, 'task.status')
    : 'queued';

  const rawProgress = getOwn(input, 'progress');
  const progress = rawProgress !== undefined
    ? clampProgress(rawProgress)
    : PROGRESS_MIN;

  return Object.freeze({
    id,
    agentId,
    title,
    startedAt,
    etaMs,
    updatedAt,
    status,
    progress,
  });
}

function normalizeIterable(tasks, label = 'tasks') {
  if (
    tasks === null
    || tasks === undefined
    || typeof tasks === 'string'
    || OBJECT_TO_STRING.call(tasks) === '[object String]'
    || typeof tasks[Symbol.iterator] !== 'function'
  ) {
    throw new TypeError(`${label} must be an iterable collection`);
  }
  return tasks;
}

function computeOverdueThreshold(etaMs, overdueRatio) {
  const raw = etaMs * overdueRatio;
  if (!Number.isFinite(raw)) {
    return null;
  }
  return raw === 0 ? 0 : raw;
}

function computeElapsedRatio(elapsedMs, etaMs) {
  if (etaMs === 0) {
    return elapsedMs === 0 ? 0 : null;
  }
  const raw = elapsedMs / etaMs;
  if (!Number.isFinite(raw)) {
    return null;
  }
  return raw === 0 ? 0 : raw;
}

function createEvaluationRecord(
  task,
  validNow,
  elapsedMs,
  staleAgeMs,
  overdueThresholdMs,
  isActive,
  isTerminal,
  isOverdue,
  isStale,
  isBlocked,
) {
  const elapsedRatio = computeElapsedRatio(elapsedMs, task.etaMs);

  const reasons = [];
  if (isOverdue) {
    reasons.push('overdue');
  }
  if (isStale) {
    reasons.push('stale');
  }
  if (isBlocked) {
    reasons.push('blocked');
  }

  let severity = null;
  if (isActive && reasons.length > 0) {
    if ((isOverdue && isStale) || (isBlocked && (isOverdue || isStale))) {
      severity = 'critical';
    } else if (isOverdue || isBlocked) {
      severity = 'high';
    } else {
      severity = 'medium';
    }
  }

  const severityRank = severity === null ? 0 : SEVERITY_RANK.get(severity);

  return Object.freeze({
    task,
    now: validNow,
    elapsedMs,
    overdueThresholdMs,
    elapsedRatio,
    staleAgeMs,
    isActive,
    isTerminal,
    isOverdue,
    isStale,
    isBlocked,
    needsAttention: severity !== null,
    severity,
    severityRank,
    reasons: Object.freeze(reasons),
  });
}

function evaluateNormalizedTask(task, validNow, opts) {
  const elapsedMs = validNow > task.startedAt ? validNow - task.startedAt : 0;
  const staleAgeMs = validNow > task.updatedAt ? validNow - task.updatedAt : 0;
  const overdueThresholdMs = computeOverdueThreshold(task.etaMs, opts.overdueRatio);

  const isTerminal = TERMINAL_STATUS_SET.has(task.status);
  const isActive = !isTerminal;
  const isOverdue = isActive && overdueThresholdMs !== null && elapsedMs > overdueThresholdMs;
  const isStale = isActive && staleAgeMs > opts.staleAfterMs;
  const isBlocked = task.status === 'blocked';

  return createEvaluationRecord(
    task,
    validNow,
    elapsedMs,
    staleAgeMs,
    overdueThresholdMs,
    isActive,
    isTerminal,
    isOverdue,
    isStale,
    isBlocked,
  );
}

function compareAttentionItems(a, b) {
  if (b.severityRank !== a.severityRank) {
    return b.severityRank - a.severityRank;
  }
  if (a.task.startedAt !== b.task.startedAt) {
    return a.task.startedAt < b.task.startedAt ? -1 : 1;
  }
  return compareStrings(a.task.id, b.task.id);
}

function compareTasksDeterministic(a, b) {
  if (a.startedAt !== b.startedAt) {
    return a.startedAt < b.startedAt ? -1 : 1;
  }
  return compareStrings(a.id, b.id);
}

function normalizeStringFilter(value, label, validator) {
  if (typeof value === 'string') {
    return new Set([validator(value, label)]);
  }
  const iterable = normalizeIterable(value, label);
  const set = new Set();
  for (const item of iterable) {
    set.add(validator(item, label));
  }
  return set;
}

function normalizeQueryCriteria(criteria) {
  if (criteria === undefined) {
    return Object.freeze({
      agentIds: null,
      statuses: null,
      activeOnly: false,
      overdueOnly: false,
      staleOnly: false,
      minProgress: null,
      maxProgress: null,
      limit: null,
    });
  }
  assertPlainObject(criteria, 'criteria');

  const rawAgentId = getOwn(criteria, 'agentId');
  const agentIds = rawAgentId !== undefined
    ? normalizeStringFilter(rawAgentId, 'criteria.agentId', assertNonEmptyString)
    : null;

  const rawStatus = getOwn(criteria, 'status');
  const statuses = rawStatus !== undefined
    ? normalizeStringFilter(rawStatus, 'criteria.status', assertValidStatus)
    : null;

  const rawActiveOnly = getOwn(criteria, 'activeOnly');
  const activeOnly = rawActiveOnly !== undefined
    ? assertBoolean(rawActiveOnly, 'criteria.activeOnly')
    : false;

  const rawOverdueOnly = getOwn(criteria, 'overdueOnly');
  const overdueOnly = rawOverdueOnly !== undefined
    ? assertBoolean(rawOverdueOnly, 'criteria.overdueOnly')
    : false;

  const rawStaleOnly = getOwn(criteria, 'staleOnly');
  const staleOnly = rawStaleOnly !== undefined
    ? assertBoolean(rawStaleOnly, 'criteria.staleOnly')
    : false;

  const rawMinProgress = getOwn(criteria, 'minProgress');
  const minProgress = rawMinProgress !== undefined
    ? assertFiniteNumber(rawMinProgress, 'criteria.minProgress')
    : null;

  const rawMaxProgress = getOwn(criteria, 'maxProgress');
  const maxProgress = rawMaxProgress !== undefined
    ? assertFiniteNumber(rawMaxProgress, 'criteria.maxProgress')
    : null;

  if (minProgress !== null && maxProgress !== null && minProgress > maxProgress) {
    throw new RangeError('criteria.minProgress must be less than or equal to criteria.maxProgress');
  }

  const rawLimit = getOwn(criteria, 'limit');
  const limit = rawLimit !== undefined
    ? assertNonNegativeInteger(rawLimit, 'criteria.limit')
    : null;

  return Object.freeze({
    agentIds,
    statuses,
    activeOnly,
    overdueOnly,
    staleOnly,
    minProgress,
    maxProgress,
    limit,
  });
}

function buildAttentionListInternal(iterable, validNow, opts, shouldNormalize) {
  const items = [];
  const ratio = opts.overdueRatio;
  const staleAfterMs = opts.staleAfterMs;

  for (const rawTask of iterable) {
    const task = shouldNormalize ? normalizeTaskRecord(rawTask) : rawTask;
    if (TERMINAL_STATUS_SET.has(task.status)) {
      continue;
    }

    const elapsedMs = validNow > task.startedAt ? validNow - task.startedAt : 0;
    const staleAgeMs = validNow > task.updatedAt ? validNow - task.updatedAt : 0;
    const overdueThresholdMs = computeOverdueThreshold(task.etaMs, ratio);

    const isOverdue = overdueThresholdMs !== null && elapsedMs > overdueThresholdMs;
    const isStale = staleAgeMs > staleAfterMs;
    const isBlocked = task.status === 'blocked';

    if (!isOverdue && !isStale && !isBlocked) {
      continue;
    }

    items.push(createEvaluationRecord(
      task,
      validNow,
      elapsedMs,
      staleAgeMs,
      overdueThresholdMs,
      true,
      false,
      isOverdue,
      isStale,
      isBlocked,
    ));
  }

  items.sort(compareAttentionItems);
  return Object.freeze(items);
}

function buildHealthReportInternal(iterable, validNow, opts, shouldNormalize) {
  let total = 0;
  let active = 0;
  let terminal = 0;
  let overdue = 0;
  let stale = 0;
  let needsAttention = 0;

  const ratio = opts.overdueRatio;
  const staleAfterMs = opts.staleAfterMs;
  const statusCounts = createZeroStatusCounters();
  const agentBuckets = new Map();
  const attentionItems = [];

  for (const rawTask of iterable) {
    const task = shouldNormalize ? normalizeTaskRecord(rawTask) : rawTask;
    const isTerminal = TERMINAL_STATUS_SET.has(task.status);
    const isActive = !isTerminal;

    let isOverdue = false;
    let isStale = false;
    let taskNeedsAttention = false;

    if (isActive) {
      const elapsedMs = validNow > task.startedAt ? validNow - task.startedAt : 0;
      const staleAgeMs = validNow > task.updatedAt ? validNow - task.updatedAt : 0;
      const overdueThresholdMs = computeOverdueThreshold(task.etaMs, ratio);
      const isBlocked = task.status === 'blocked';
      isOverdue = overdueThresholdMs !== null && elapsedMs > overdueThresholdMs;
      isStale = staleAgeMs > staleAfterMs;
      taskNeedsAttention = isOverdue || isStale || isBlocked;

      if (taskNeedsAttention) {
        attentionItems.push(createEvaluationRecord(
          task,
          validNow,
          elapsedMs,
          staleAgeMs,
          overdueThresholdMs,
          true,
          false,
          isOverdue,
          isStale,
          isBlocked,
        ));
      }
    }

    total += 1;
    if (isActive) {
      active += 1;
    } else {
      terminal += 1;
    }
    if (isOverdue) {
      overdue += 1;
    }
    if (isStale) {
      stale += 1;
    }
    if (taskNeedsAttention) {
      needsAttention += 1;
    }

    statusCounts[task.status] += 1;

    let bucket = agentBuckets.get(task.agentId);
    if (bucket === undefined) {
      bucket = {
        total: 0,
        active: 0,
        terminal: 0,
        overdue: 0,
        stale: 0,
        needsAttention: 0,
        statusCounts: createZeroStatusCounters(),
      };
      agentBuckets.set(task.agentId, bucket);
    }

    bucket.total += 1;
    if (isActive) {
      bucket.active += 1;
    } else {
      bucket.terminal += 1;
    }
    if (isOverdue) {
      bucket.overdue += 1;
    }
    if (isStale) {
      bucket.stale += 1;
    }
    if (taskNeedsAttention) {
      bucket.needsAttention += 1;
    }
    bucket.statusCounts[task.status] += 1;
  }

  const sortedAgentIds = Array.from(agentBuckets.keys()).sort(compareStrings);
  const agentEntries = new Array(sortedAgentIds.length);
  for (let i = 0; i < sortedAgentIds.length; i += 1) {
    const agentId = sortedAgentIds[i];
    const bucket = agentBuckets.get(agentId);
    agentEntries[i] = [
      agentId,
      Object.freeze({
        total: bucket.total,
        active: bucket.active,
        terminal: bucket.terminal,
        overdue: bucket.overdue,
        stale: bucket.stale,
        needsAttention: bucket.needsAttention,
        byStatus: freezeStatusCounters(bucket.statusCounts),
      }),
    ];
  }

  const summary = Object.freeze({
    total,
    active,
    terminal,
    overdue,
    stale,
    needsAttention,
    byStatus: freezeStatusCounters(statusCounts),
    byAgent: toFrozenNullProtoRecord(agentEntries),
  });

  attentionItems.sort(compareAttentionItems);
  const attention = Object.freeze(attentionItems);

  return Object.freeze({
    now: validNow,
    options: opts,
    summary,
    attention,
    healthy: attention.length === 0,
    highestSeverity: attention.length > 0 ? attention[0].severity : null,
  });
}

function summarizeTasksInternal(iterable, validNow, opts, shouldNormalize) {
  let total = 0;
  let active = 0;
  let terminal = 0;
  let overdue = 0;
  let stale = 0;
  let needsAttention = 0;

  const ratio = opts.overdueRatio;
  const staleAfterMs = opts.staleAfterMs;
  const statusCounts = createZeroStatusCounters();
  const agentBuckets = new Map();

  for (const rawTask of iterable) {
    const task = shouldNormalize ? normalizeTaskRecord(rawTask) : rawTask;
    const isTerminal = TERMINAL_STATUS_SET.has(task.status);
    const isActive = !isTerminal;

    let isOverdue = false;
    let isStale = false;
    let taskNeedsAttention = false;

    if (isActive) {
      const elapsedMs = validNow > task.startedAt ? validNow - task.startedAt : 0;
      const staleAgeMs = validNow > task.updatedAt ? validNow - task.updatedAt : 0;
      const overdueThresholdMs = computeOverdueThreshold(task.etaMs, ratio);
      isOverdue = overdueThresholdMs !== null && elapsedMs > overdueThresholdMs;
      isStale = staleAgeMs > staleAfterMs;
      taskNeedsAttention = isOverdue || isStale || task.status === 'blocked';
    }

    total += 1;
    if (isActive) {
      active += 1;
    } else {
      terminal += 1;
    }
    if (isOverdue) {
      overdue += 1;
    }
    if (isStale) {
      stale += 1;
    }
    if (taskNeedsAttention) {
      needsAttention += 1;
    }

    statusCounts[task.status] += 1;

    let bucket = agentBuckets.get(task.agentId);
    if (bucket === undefined) {
      bucket = {
        total: 0,
        active: 0,
        terminal: 0,
        overdue: 0,
        stale: 0,
        needsAttention: 0,
        statusCounts: createZeroStatusCounters(),
      };
      agentBuckets.set(task.agentId, bucket);
    }

    bucket.total += 1;
    if (isActive) {
      bucket.active += 1;
    } else {
      bucket.terminal += 1;
    }
    if (isOverdue) {
      bucket.overdue += 1;
    }
    if (isStale) {
      bucket.stale += 1;
    }
    if (taskNeedsAttention) {
      bucket.needsAttention += 1;
    }
    bucket.statusCounts[task.status] += 1;
  }

  const sortedAgentIds = Array.from(agentBuckets.keys()).sort(compareStrings);
  const agentEntries = new Array(sortedAgentIds.length);
  for (let i = 0; i < sortedAgentIds.length; i += 1) {
    const agentId = sortedAgentIds[i];
    const bucket = agentBuckets.get(agentId);
    agentEntries[i] = [
      agentId,
      Object.freeze({
        total: bucket.total,
        active: bucket.active,
        terminal: bucket.terminal,
        overdue: bucket.overdue,
        stale: bucket.stale,
        needsAttention: bucket.needsAttention,
        byStatus: freezeStatusCounters(bucket.statusCounts),
      }),
    ];
  }

  return Object.freeze({
    total,
    active,
    terminal,
    overdue,
    stale,
    needsAttention,
    byStatus: freezeStatusCounters(statusCounts),
    byAgent: toFrozenNullProtoRecord(agentEntries),
  });
}

function queryTasksInternal(iterable, criteria, now, opts, shouldNormalize) {
  const normalizedCriteria = normalizeQueryCriteria(criteria);
  const needsNow = normalizedCriteria.overdueOnly || normalizedCriteria.staleOnly;
  const validNow = needsNow || now !== undefined
    ? assertNonNegativeNumber(now, 'now')
    : null;

  if (
    !shouldNormalize
    && (
      normalizedCriteria.limit === 0
      || (normalizedCriteria.agentIds !== null && normalizedCriteria.agentIds.size === 0)
      || (normalizedCriteria.statuses !== null && normalizedCriteria.statuses.size === 0)
    )
  ) {
    return Object.freeze([]);
  }

  const matched = [];
  const ratio = opts.overdueRatio;
  const staleAfterMs = opts.staleAfterMs;

  for (const rawTask of iterable) {
    const task = shouldNormalize ? normalizeTaskRecord(rawTask) : rawTask;

    if (normalizedCriteria.agentIds !== null && !normalizedCriteria.agentIds.has(task.agentId)) {
      continue;
    }
    if (normalizedCriteria.statuses !== null && !normalizedCriteria.statuses.has(task.status)) {
      continue;
    }
    if (normalizedCriteria.activeOnly && TERMINAL_STATUS_SET.has(task.status)) {
      continue;
    }
    if (normalizedCriteria.minProgress !== null && task.progress < normalizedCriteria.minProgress) {
      continue;
    }
    if (normalizedCriteria.maxProgress !== null && task.progress > normalizedCriteria.maxProgress) {
      continue;
    }
    if (normalizedCriteria.overdueOnly) {
      if (TERMINAL_STATUS_SET.has(task.status)) {
        continue;
      }
      const elapsedMs = validNow > task.startedAt ? validNow - task.startedAt : 0;
      const overdueThresholdMs = computeOverdueThreshold(task.etaMs, ratio);
      if (overdueThresholdMs === null || !(elapsedMs > overdueThresholdMs)) {
        continue;
      }
    }
    if (normalizedCriteria.staleOnly) {
      if (TERMINAL_STATUS_SET.has(task.status)) {
        continue;
      }
      const staleAgeMs = validNow > task.updatedAt ? validNow - task.updatedAt : 0;
      if (!(staleAgeMs > staleAfterMs)) {
        continue;
      }
    }

    matched.push(task);
  }

  matched.sort(compareTasksDeterministic);
  if (normalizedCriteria.limit !== null && matched.length > normalizedCriteria.limit) {
    matched.length = normalizedCriteria.limit;
  }
  return Object.freeze(matched);
}

export function clampProgress(value) {
  const num = assertFiniteNumber(value, 'progress');
  if (num <= PROGRESS_MIN) {
    return PROGRESS_MIN;
  }
  if (num >= PROGRESS_MAX) {
    return PROGRESS_MAX;
  }
  return num;
}

export function isValidStatus(status) {
  return typeof status === 'string' && VALID_STATUS_SET.has(status);
}

export function isTerminalStatus(status) {
  return typeof status === 'string' && TERMINAL_STATUS_SET.has(status);
}

export function getAllowedTransitions(status) {
  if (!isValidStatus(status)) {
    return Object.freeze([]);
  }
  return ALLOWED_TRANSITIONS.get(status);
}

export function canTransitionStatus(fromStatus, toStatus) {
  if (!isValidStatus(fromStatus) || !isValidStatus(toStatus)) {
    return false;
  }
  return ALLOWED_TRANSITION_SETS.get(fromStatus).has(toStatus);
}

export function computeElapsedMs(task, now) {
  const normalized = normalizeTaskRecord(task);
  const validNow = assertNonNegativeNumber(now, 'now');
  return validNow > normalized.startedAt ? validNow - normalized.startedAt : 0;
}

export function computeStaleAgeMs(task, now) {
  const normalized = normalizeTaskRecord(task);
  const validNow = assertNonNegativeNumber(now, 'now');
  return validNow > normalized.updatedAt ? validNow - normalized.updatedAt : 0;
}

export function isTaskOverdue(task, now, overdueRatio = DEFAULT_OPTIONS.overdueRatio) {
  const normalized = normalizeTaskRecord(task);
  const validNow = assertNonNegativeNumber(now, 'now');
  const ratio = assertPositiveNumber(overdueRatio, 'overdueRatio');
  if (TERMINAL_STATUS_SET.has(normalized.status)) {
    return false;
  }
  const threshold = computeOverdueThreshold(normalized.etaMs, ratio);
  if (threshold === null) {
    return false;
  }
  const elapsedMs = validNow > normalized.startedAt ? validNow - normalized.startedAt : 0;
  return elapsedMs > threshold;
}

export function isTaskStale(task, now, staleAfterMs = DEFAULT_OPTIONS.staleAfterMs) {
  const normalized = normalizeTaskRecord(task);
  const validNow = assertNonNegativeNumber(now, 'now');
  const threshold = assertNonNegativeNumber(staleAfterMs, 'staleAfterMs');
  if (TERMINAL_STATUS_SET.has(normalized.status)) {
    return false;
  }
  const staleAgeMs = validNow > normalized.updatedAt ? validNow - normalized.updatedAt : 0;
  return staleAgeMs > threshold;
}

export function evaluateTask(task, now, options) {
  const normalized = normalizeTaskRecord(task);
  const validNow = assertNonNegativeNumber(now, 'now');
  const opts = normalizeOptions(options);
  return evaluateNormalizedTask(normalized, validNow, opts);
}

export function buildAttentionList(tasks, now, options) {
  const iterable = normalizeIterable(tasks);
  const validNow = assertNonNegativeNumber(now, 'now');
  const opts = normalizeOptions(options);
  return buildAttentionListInternal(iterable, validNow, opts, true);
}

export function summarizeTasks(tasks, now, options) {
  const iterable = normalizeIterable(tasks);
  const validNow = assertNonNegativeNumber(now, 'now');
  const opts = normalizeOptions(options);
  return summarizeTasksInternal(iterable, validNow, opts, true);
}

export function queryTasks(tasks, criteria, now, options) {
  const iterable = normalizeIterable(tasks);
  const opts = normalizeOptions(options);
  return queryTasksInternal(iterable, criteria, now, opts, true);
}

export function buildHealthReport(tasks, now, options) {
  const iterable = normalizeIterable(tasks);
  const validNow = assertNonNegativeNumber(now, 'now');
  const opts = normalizeOptions(options);
  return buildHealthReportInternal(iterable, validNow, opts, true);
}

export function createTaskTracker(options) {
  const baseOptions = normalizeOptions(options);
  const maxTasks = hasOwn(baseOptions, 'maxTasks') ? baseOptions.maxTasks : null;
  const store = new Map();

  function requireTask(id) {
    assertNonEmptyString(id, 'id');
    const existing = store.get(id);
    if (existing === undefined) {
      throw new RangeError(`Task not found: ${id}`);
    }
    return existing;
  }

  function addTask(record) {
    const normalized = normalizeTaskRecord(record);
    if (store.has(normalized.id)) {
      throw new RangeError(`Task already exists: ${normalized.id}`);
    }
    if (maxTasks !== null && store.size >= maxTasks) {
      throw new RangeError(`Tracker capacity reached (maxTasks=${maxTasks})`);
    }
    store.set(normalized.id, normalized);
    return normalized;
  }

  function addTasks(records) {
    const iterable = normalizeIterable(records, 'records');
    const pending = [];
    const seenIds = new Set();

    for (const rawRecord of iterable) {
      if (maxTasks !== null && store.size + pending.length >= maxTasks) {
        throw new RangeError(`Batch exceeds tracker capacity (maxTasks=${maxTasks})`);
      }
      const normalized = normalizeTaskRecord(rawRecord);
      if (store.has(normalized.id) || seenIds.has(normalized.id)) {
        throw new RangeError(`Task already exists: ${normalized.id}`);
      }
      seenIds.add(normalized.id);
      pending.push(normalized);
    }

    for (let i = 0; i < pending.length; i += 1) {
      const item = pending[i];
      store.set(item.id, item);
    }

    return Object.freeze(pending);
  }

  function updateTask(id, patch) {
    const current = requireTask(id);
    assertPlainObject(patch, 'patch');

    if (TERMINAL_STATUS_SET.has(current.status)) {
      throw new RangeError(`Cannot update task "${id}" in terminal status "${current.status}"`);
    }

    const rawId = getOwn(patch, 'id');
    if (rawId !== undefined && rawId !== current.id) {
      throw new RangeError('Cannot change immutable field task.id');
    }

    const rawStartedAt = getOwn(patch, 'startedAt');
    if (rawStartedAt !== undefined && rawStartedAt !== current.startedAt) {
      throw new RangeError('Cannot change immutable field task.startedAt');
    }

    const rawAgentId = getOwn(patch, 'agentId');
    const nextAgentId = rawAgentId !== undefined
      ? assertNonEmptyString(rawAgentId, 'patch.agentId')
      : current.agentId;

    const rawTitle = getOwn(patch, 'title');
    const nextTitle = rawTitle !== undefined
      ? assertNonEmptyString(rawTitle, 'patch.title')
      : current.title;

    const rawEtaMs = getOwn(patch, 'etaMs');
    const nextEtaMs = rawEtaMs !== undefined
      ? assertNonNegativeNumber(rawEtaMs, 'patch.etaMs')
      : current.etaMs;

    const rawUpdatedAt = getOwn(patch, 'updatedAt');
    const nextUpdatedAt = rawUpdatedAt !== undefined
      ? assertNonNegativeNumber(rawUpdatedAt, 'patch.updatedAt')
      : current.updatedAt;

    if (nextUpdatedAt < current.startedAt) {
      throw new RangeError('patch.updatedAt must be greater than or equal to task.startedAt');
    }
    if (nextUpdatedAt < current.updatedAt) {
      throw new RangeError('patch.updatedAt must not move backwards before current task.updatedAt');
    }

    let nextStatus = current.status;
    const rawStatus = getOwn(patch, 'status');
    if (rawStatus !== undefined) {
      assertValidStatus(rawStatus, 'patch.status');
      if (rawStatus !== current.status && !canTransitionStatus(current.status, rawStatus)) {
        throw new RangeError(`Invalid status transition from "${current.status}" to "${rawStatus}"`);
      }
      nextStatus = rawStatus;
    }

    const rawProgress = getOwn(patch, 'progress');
    const nextProgress = rawProgress !== undefined
      ? clampProgress(rawProgress)
      : current.progress;

    const nextRecord = Object.freeze({
      id: current.id,
      agentId: nextAgentId,
      title: nextTitle,
      startedAt: current.startedAt,
      etaMs: nextEtaMs,
      updatedAt: nextUpdatedAt,
      status: nextStatus,
      progress: nextProgress,
    });

    store.set(current.id, nextRecord);
    return nextRecord;
  }

  function transitionStatus(id, nextStatus, details = {}) {
    const current = requireTask(id);
    assertPlainObject(details, 'details');
    assertValidStatus(nextStatus, 'nextStatus');

    if (!canTransitionStatus(current.status, nextStatus)) {
      throw new RangeError(`Invalid status transition from "${current.status}" to "${nextStatus}"`);
    }

    const rawDetailsStatus = getOwn(details, 'status');
    if (rawDetailsStatus !== undefined && rawDetailsStatus !== nextStatus) {
      throw new RangeError(`details.status ("${String(rawDetailsStatus)}") conflicts with nextStatus ("${nextStatus}")`);
    }

    const patch = Object.create(null);
    for (const key of ['id', 'startedAt', 'agentId', 'title', 'etaMs', 'updatedAt', 'progress']) {
      if (hasOwn(details, key)) {
        patch[key] = details[key];
      }
    }
    patch.status = nextStatus;

    return updateTask(id, patch);
  }

  function recordHeartbeat(id, updatedAt, progress) {
    assertNonNegativeNumber(updatedAt, 'updatedAt');
    const patch = progress === undefined
      ? { updatedAt }
      : { updatedAt, progress };
    return updateTask(id, patch);
  }

  function getTask(id) {
    if (typeof id !== 'string') {
      return undefined;
    }
    return store.get(id);
  }

  function hasTask(id) {
    if (typeof id !== 'string') {
      return false;
    }
    return store.has(id);
  }

  function removeTask(id) {
    if (typeof id !== 'string') {
      return false;
    }
    return store.delete(id);
  }

  function pruneTerminalTasks(beforeUpdatedAt) {
    const cutoff = beforeUpdatedAt !== undefined
      ? assertNonNegativeNumber(beforeUpdatedAt, 'beforeUpdatedAt')
      : null;

    const removedIds = [];
    for (const task of store.values()) {
      if (TERMINAL_STATUS_SET.has(task.status) && (cutoff === null || task.updatedAt <= cutoff)) {
        removedIds.push(task.id);
      }
    }

    for (let i = 0; i < removedIds.length; i += 1) {
      store.delete(removedIds[i]);
    }

    removedIds.sort(compareStrings);
    return Object.freeze({
      removedCount: removedIds.length,
      removedIds: Object.freeze(removedIds),
    });
  }

  function listTasks() {
    const snapshot = Array.from(store.values());
    snapshot.sort(compareTasksDeterministic);
    return Object.freeze(snapshot);
  }

  function queryTrackedTasks(criteria, now, overrides) {
    const opts = normalizeOptions(overrides, baseOptions);
    return queryTasksInternal(store.values(), criteria, now, opts, false);
  }

  function evaluateTrackedTask(id, now, overrides) {
    const task = requireTask(id);
    const validNow = assertNonNegativeNumber(now, 'now');
    const opts = normalizeOptions(overrides, baseOptions);
    return evaluateNormalizedTask(task, validNow, opts);
  }

  function getSummary(now, overrides) {
    const validNow = assertNonNegativeNumber(now, 'now');
    const opts = normalizeOptions(overrides, baseOptions);
    return summarizeTasksInternal(store.values(), validNow, opts, false);
  }

  function getAttentionList(now, overrides) {
    const validNow = assertNonNegativeNumber(now, 'now');
    const opts = normalizeOptions(overrides, baseOptions);
    return buildAttentionListInternal(store.values(), validNow, opts, false);
  }

  function getHealthReport(now, overrides) {
    const validNow = assertNonNegativeNumber(now, 'now');
    const opts = normalizeOptions(overrides, baseOptions);
    return buildHealthReportInternal(store.values(), validNow, opts, false);
  }

  function exportSnapshot() {
    return Object.freeze({
      version: SNAPSHOT_VERSION,
      options: baseOptions,
      tasks: listTasks(),
    });
  }

  function getOptions() {
    return baseOptions;
  }

  const tracker = {
    get size() {
      return store.size;
    },
    getOptions,
    addTask,
    addTasks,
    updateTask,
    transitionStatus,
    recordHeartbeat,
    getTask,
    hasTask,
    removeTask,
    pruneTerminalTasks,
    listTasks,
    queryTasks: queryTrackedTasks,
    evaluateTask: evaluateTrackedTask,
    getSummary,
    getAttentionList,
    getHealthReport,
    exportSnapshot,
  };

  return Object.freeze(tracker);
}

export function restoreTaskTracker(snapshot, optionOverrides) {
  assertPlainObject(snapshot, 'snapshot');

  const version = getOwn(snapshot, 'version');
  if (version !== SNAPSHOT_VERSION) {
    throw new RangeError(`Unsupported snapshot version: ${String(version)}`);
  }

  const rawSnapshotOptions = getOwn(snapshot, 'options');
  const snapshotOptions = rawSnapshotOptions !== undefined
    ? normalizeOptions(rawSnapshotOptions, DEFAULT_OPTIONS)
    : DEFAULT_OPTIONS;

  const finalOptions = normalizeOptions(optionOverrides, snapshotOptions);
  const rawTasks = getOwn(snapshot, 'tasks');
  const iterable = normalizeIterable(rawTasks, 'snapshot.tasks');

  const tracker = createTaskTracker(finalOptions);
  tracker.addTasks(iterable);
  return tracker;
}
