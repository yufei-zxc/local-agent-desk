const MS_PER_DAY = 86_400_000;
const MAX_DATE_MS = 8_640_000_000_000_000;
const DEFAULT_MAX_TASKS = 10;
const MAX_TASKS_LIMIT = 10_000;
const DEFAULT_CONFIDENCE = 0.5;
const MIN_EFFORT = 1;
const MAX_EFFORT = 5;
const DEFAULT_EFFORT = 3;
const DEFAULT_DUE_IN_DAYS = 7;
const MAX_DUE_IN_DAYS = 3_650;

const VALID_PRIORITIES = new Set(['high', 'normal', 'low']);
const VALID_STATUSES = new Set(['pending', 'in_progress', 'completed', 'cancelled']);

function isObjectRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getOwn(obj, key) {
  if (!isObjectRecord(obj)) {
    return undefined;
  }
  try {
    return Object.hasOwn(obj, key) ? obj[key] : undefined;
  } catch {
    return undefined;
  }
}

function safeArrayGet(arr, index) {
  try {
    return Object.hasOwn(arr, index) ? arr[index] : undefined;
  } catch {
    return undefined;
  }
}

function normalizeZero(value) {
  return value === 0 ? 0 : value;
}

function readTrimmedString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeTitleKey(trimmedTitle) {
  return trimmedTitle.replace(/\s+/g, ' ').toLowerCase();
}

function sanitizeIdSegment(rawId, fallback) {
  const trimmed = readTrimmedString(rawId);
  if (!trimmed) {
    return fallback;
  }
  const normalized = trimmed.replace(/\s+/g, '-');
  return normalized.length > 0 ? normalized : fallback;
}

function clampNumber(value, min, max, fallback) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return normalizeZero(fallback);
  }
  if (value <= min) {
    return normalizeZero(min);
  }
  if (value >= max) {
    return normalizeZero(max);
  }
  return normalizeZero(value);
}

function resolveNow(options) {
  let rawNow = getOwn(options, 'now');
  if (typeof rawNow === 'function') {
    try {
      rawNow = rawNow();
    } catch {
      rawNow = Date.now();
    }
  } else if (rawNow instanceof Date) {
    try {
      rawNow = rawNow.getTime();
    } catch {
      rawNow = Date.now();
    }
  }

  const fallbackNow = Date.now();
  if (typeof rawNow !== 'number' || Number.isNaN(rawNow)) {
    return normalizeZero(Math.trunc(clampNumber(fallbackNow, 0, MAX_DATE_MS, 0)));
  }
  return normalizeZero(Math.trunc(clampNumber(rawNow, 0, MAX_DATE_MS, fallbackNow)));
}

function resolveLimit(rawLimit, defaultLimit) {
  if (typeof rawLimit !== 'number' || Number.isNaN(rawLimit)) {
    return defaultLimit;
  }
  return normalizeZero(
    Math.floor(clampNumber(rawLimit, 0, MAX_TASKS_LIMIT, defaultLimit)),
  );
}

function resolveDueAt(nowMs, rawDueInDays) {
  const days = clampNumber(rawDueInDays, 0, MAX_DUE_IN_DAYS, DEFAULT_DUE_IN_DAYS);
  const offsetMs = Math.round(days * MS_PER_DAY);
  if (offsetMs >= MAX_DATE_MS - nowMs) {
    return MAX_DATE_MS;
  }
  return normalizeZero(Math.trunc(clampNumber(nowMs + offsetMs, 0, MAX_DATE_MS, nowMs)));
}

function derivePriority(confidence, effort) {
  if (confidence >= 0.9 || (confidence >= 0.75 && effort <= 3)) {
    return 'high';
  }
  if (confidence < 0.4 || (confidence < 0.6 && effort >= 4)) {
    return 'low';
  }
  return 'normal';
}

// Precompute the conclusion-level brief once so conversion stays O(|decisions| + |actionItems|).
function buildSharedBrief(summary, decisions) {
  const summaryText = readTrimmedString(summary);
  const decisionList = [];
  if (Array.isArray(decisions)) {
    for (let i = 0; i < decisions.length; i += 1) {
      const text = readTrimmedString(safeArrayGet(decisions, i));
      if (text.length > 0) {
        decisionList.push(text);
      }
    }
  }

  if (summaryText && decisionList.length > 0) {
    return `${summaryText} Decisions: ${decisionList.join('; ')}`;
  }
  if (summaryText) {
    return summaryText;
  }
  if (decisionList.length > 0) {
    return `Decisions: ${decisionList.join('; ')}`;
  }
  return '';
}

function convertConclusionInternal(conclusion, safeOptions, batchContext) {
  if (!isObjectRecord(conclusion)) {
    return { tasks: [], skipped: [], conclusionId: '' };
  }

  const conclusionId = sanitizeIdSegment(getOwn(conclusion, 'id'), 'conclusion');
  const actionItems = getOwn(conclusion, 'actionItems');
  if (!Array.isArray(actionItems)) {
    return { tasks: [], skipped: [], conclusionId };
  }

  const sourceTopicId = readTrimmedString(getOwn(conclusion, 'topicId')) || 'unknown';
  const sharedBrief = buildSharedBrief(
    getOwn(conclusion, 'summary'),
    getOwn(conclusion, 'decisions'),
  );
  const confidence = clampNumber(
    getOwn(conclusion, 'confidence'),
    0,
    1,
    DEFAULT_CONFIDENCE,
  );
  const maxTasks = resolveLimit(getOwn(safeOptions, 'maxTasks'), DEFAULT_MAX_TASKS);
  const nowMs = batchContext ? batchContext.nowMs : resolveNow(safeOptions);

  // Use Map rather than a plain object so prototype-named titles cannot collide.
  const seenTitles = new Map();
  const tasks = [];
  const skipped = [];

  for (let index = 0; index < actionItems.length; index += 1) {
    const item = safeArrayGet(actionItems, index);
    if (!isObjectRecord(item)) {
      skipped.push({ index, title: '', reason: 'invalid_item' });
      continue;
    }

    const title = readTrimmedString(getOwn(item, 'title'));
    if (!title) {
      skipped.push({ index, title: '', reason: 'empty_title' });
      continue;
    }

    const assigneeId = readTrimmedString(getOwn(item, 'ownerId'));
    if (!assigneeId) {
      skipped.push({ index, title, reason: 'missing_owner' });
      continue;
    }

    const normalizedTitle = normalizeTitleKey(title);
    if (
      seenTitles.has(normalizedTitle) ||
      (batchContext?.seenTitles && batchContext.seenTitles.has(normalizedTitle))
    ) {
      skipped.push({ index, title, reason: 'duplicate_title' });
      continue;
    }

    if (tasks.length >= maxTasks) {
      skipped.push({ index, title, reason: 'max_tasks_exceeded' });
      continue;
    }

    if (batchContext && batchContext.remainingTotalTasks <= 0) {
      skipped.push({ index, title, reason: 'max_total_tasks_exceeded' });
      continue;
    }

    seenTitles.set(normalizedTitle, index);
    if (batchContext?.seenTitles) {
      batchContext.seenTitles.set(normalizedTitle, index);
    }
    if (batchContext) {
      batchContext.remainingTotalTasks -= 1;
    }

    const effort = normalizeZero(
      Math.round(
        clampNumber(getOwn(item, 'effort'), MIN_EFFORT, MAX_EFFORT, DEFAULT_EFFORT),
      ),
    );
    const dueAt = resolveDueAt(nowMs, getOwn(item, 'dueInDays'));
    const priority = derivePriority(confidence, effort);
    const brief = sharedBrief || `Action item: ${title}`;

    tasks.push({
      id: `${conclusionId}-task-${index}`,
      title,
      brief,
      assigneeId,
      priority,
      effort,
      dueAt,
      status: 'pending',
      sourceTopicId,
    });
  }

  return { tasks, skipped, conclusionId };
}

export function convertConclusion(conclusion, options = {}) {
  const safeOptions = isObjectRecord(options) ? options : {};
  const { tasks, skipped } = convertConclusionInternal(conclusion, safeOptions, null);
  return { tasks, skipped };
}

export function convertConclusionsBatch(conclusions, options = {}) {
  if (!Array.isArray(conclusions)) {
    return {
      tasks: [],
      skipped: [],
      totalEffort: 0,
      processedCount: 0,
    };
  }

  const safeOptions = isObjectRecord(options) ? options : {};
  const dedupeAcrossConclusions = getOwn(safeOptions, 'dedupeAcrossConclusions') === true;
  const maxTotalTasks = resolveLimit(
    getOwn(safeOptions, 'maxTotalTasks'),
    MAX_TASKS_LIMIT,
  );
  const batchContext = {
    nowMs: resolveNow(safeOptions),
    seenTitles: dedupeAcrossConclusions ? new Map() : null,
    remainingTotalTasks: maxTotalTasks,
  };

  const tasks = [];
  const skipped = [];
  let processedCount = 0;

  for (let conclusionIndex = 0; conclusionIndex < conclusions.length; conclusionIndex += 1) {
    const conclusion = safeArrayGet(conclusions, conclusionIndex);
    if (!isObjectRecord(conclusion)) {
      skipped.push({
        conclusionIndex,
        conclusionId: '',
        index: -1,
        title: '',
        reason: 'invalid_conclusion',
      });
      continue;
    }

    processedCount += 1;
    const result = convertConclusionInternal(conclusion, safeOptions, batchContext);
    for (let i = 0; i < result.tasks.length; i += 1) {
      tasks.push(result.tasks[i]);
    }
    for (let i = 0; i < result.skipped.length; i += 1) {
      const entry = result.skipped[i];
      skipped.push({
        conclusionIndex,
        conclusionId: result.conclusionId,
        index: entry.index,
        title: entry.title,
        reason: entry.reason,
      });
    }
  }

  return {
    tasks,
    skipped,
    totalEffort: estimateTotalEffort(tasks),
    processedCount,
  };
}

export function estimateTotalEffort(tasks) {
  if (!Array.isArray(tasks)) {
    return 0;
  }

  let total = 0;
  for (let index = 0; index < tasks.length; index += 1) {
    const task = safeArrayGet(tasks, index);
    if (!isObjectRecord(task)) {
      continue;
    }
    const rawEffort = getOwn(task, 'effort');
    if (typeof rawEffort !== 'number' || Number.isNaN(rawEffort)) {
      continue;
    }
    const clampedEffort = clampNumber(rawEffort, 0, MAX_EFFORT, 0);
    if (clampedEffort >= Number.MAX_SAFE_INTEGER - total) {
      return Number.MAX_SAFE_INTEGER;
    }
    total += clampedEffort;
  }

  return normalizeZero(total);
}

export function validateTask(task) {
  if (!isObjectRecord(task)) {
    return {
      valid: false,
      errors: ['task must be an object'],
    };
  }

  const errors = [];

  const id = getOwn(task, 'id');
  if (typeof id !== 'string' || id.trim().length === 0) {
    errors.push('id must be a non-empty string');
  }

  const title = getOwn(task, 'title');
  if (typeof title !== 'string' || title.trim().length === 0) {
    errors.push('title must be a non-empty string');
  }

  const brief = getOwn(task, 'brief');
  if (typeof brief !== 'string' || brief.trim().length === 0) {
    errors.push('brief must be a non-empty string');
  }

  const assigneeId = getOwn(task, 'assigneeId');
  if (typeof assigneeId !== 'string' || assigneeId.trim().length === 0) {
    errors.push('assigneeId must be a non-empty string');
  }

  const priority = getOwn(task, 'priority');
  if (typeof priority !== 'string' || !VALID_PRIORITIES.has(priority)) {
    errors.push('priority must be one of: high, normal, low');
  }

  const effort = getOwn(task, 'effort');
  if (
    typeof effort !== 'number' ||
    !Number.isFinite(effort) ||
    effort < MIN_EFFORT ||
    effort > MAX_EFFORT
  ) {
    errors.push('effort must be a finite number between 1 and 5');
  }

  const dueAt = getOwn(task, 'dueAt');
  if (
    typeof dueAt !== 'number' ||
    !Number.isFinite(dueAt) ||
    dueAt < 0 ||
    dueAt > MAX_DATE_MS
  ) {
    errors.push('dueAt must be a finite timestamp in milliseconds within valid bounds');
  }

  const status = getOwn(task, 'status');
  if (typeof status !== 'string' || !VALID_STATUSES.has(status)) {
    errors.push('status must be one of: pending, in_progress, completed, cancelled');
  }

  const sourceTopicId = getOwn(task, 'sourceTopicId');
  if (typeof sourceTopicId !== 'string' || sourceTopicId.trim().length === 0) {
    errors.push('sourceTopicId must be a non-empty string');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function groupTasksByAssignee(tasks) {
  const grouped = new Map();
  if (!Array.isArray(tasks)) {
    return grouped;
  }

  for (let index = 0; index < tasks.length; index += 1) {
    const task = safeArrayGet(tasks, index);
    if (!isObjectRecord(task)) {
      continue;
    }
    const assigneeId = readTrimmedString(getOwn(task, 'assigneeId'));
    if (!assigneeId) {
      continue;
    }
    let bucket = grouped.get(assigneeId);
    if (!bucket) {
      bucket = [];
      grouped.set(assigneeId, bucket);
    }
    bucket.push(task);
  }

  return grouped;
}

export function summarizeTasks(tasks) {
  const byPriority = { high: 0, normal: 0, low: 0 };
  const byStatus = { pending: 0, in_progress: 0, completed: 0, cancelled: 0 };

  if (!Array.isArray(tasks)) {
    return {
      totalTasks: 0,
      invalidTasks: 0,
      totalEffort: 0,
      byPriority,
      byStatus,
      earliestDueAt: null,
      latestDueAt: null,
      assigneeCount: 0,
    };
  }

  let totalTasks = 0;
  let invalidTasks = 0;
  let totalEffort = 0;
  let earliestDueAt = null;
  let latestDueAt = null;
  const assignees = new Set();

  for (let index = 0; index < tasks.length; index += 1) {
    const task = safeArrayGet(tasks, index);
    const check = validateTask(task);
    if (!check.valid) {
      invalidTasks += 1;
      continue;
    }

    totalTasks += 1;
    const effort = clampNumber(getOwn(task, 'effort'), 0, MAX_EFFORT, 0);
    if (effort >= Number.MAX_SAFE_INTEGER - totalEffort) {
      totalEffort = Number.MAX_SAFE_INTEGER;
    } else {
      totalEffort += effort;
    }

    const priority = getOwn(task, 'priority');
    byPriority[priority] += 1;

    const status = getOwn(task, 'status');
    byStatus[status] += 1;

    const dueAt = normalizeZero(getOwn(task, 'dueAt'));
    if (earliestDueAt === null || dueAt < earliestDueAt) {
      earliestDueAt = dueAt;
    }
    if (latestDueAt === null || dueAt > latestDueAt) {
      latestDueAt = dueAt;
    }

    const assigneeId = readTrimmedString(getOwn(task, 'assigneeId'));
    if (assigneeId) {
      assignees.add(assigneeId);
    }
  }

  return {
    totalTasks,
    invalidTasks,
    totalEffort: normalizeZero(totalEffort),
    byPriority,
    byStatus,
    earliestDueAt,
    latestDueAt,
    assigneeCount: assignees.size,
  };
}
