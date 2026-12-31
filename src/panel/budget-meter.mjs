const MAX_DATE_MS = 8_640_000_000_000_000;
const UNITS_PER_SEC_OVERFLOW_THRESHOLD = Number.MAX_VALUE / 1000;
const VALID_MODEL_SORTS = new Set(['modelId', 'totalUnits', 'totalDurationMs']);

export const DEFAULT_OPTIONS = Object.freeze({
  unitLimit: 1000,
  bucketMs: 3_600_000,
  bucketUnitLimit: null,
  bucketDurationLimitMs: null,
  sortModelsBy: 'modelId',
  modelUnitLimits: null,
  maxRecords: null,
});

function normalizeZero(value) {
  return value === 0 ? 0 : value;
}

function compareCodePoints(left, right) {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function assertNonEmptyString(value, fieldName) {
  if (typeof value !== 'string') {
    throw new TypeError(`${fieldName} must be a non-empty string`);
  }
  if (value.trim().length === 0) {
    throw new RangeError(`${fieldName} must not be empty or whitespace`);
  }
  return value;
}

function assertFiniteNonNegativeNumber(value, fieldName) {
  if (typeof value !== 'number') {
    throw new TypeError(`${fieldName} must be a finite non-negative number`);
  }
  if (!Number.isFinite(value)) {
    throw new RangeError(`${fieldName} must be a finite number`);
  }
  if (value < 0) {
    throw new RangeError(`${fieldName} must be greater than or equal to 0`);
  }
  return normalizeZero(value);
}

function assertFinitePositiveNumber(value, fieldName) {
  if (typeof value !== 'number') {
    throw new TypeError(`${fieldName} must be a finite positive number`);
  }
  if (!Number.isFinite(value)) {
    throw new RangeError(`${fieldName} must be a finite number`);
  }
  if (value <= 0) {
    throw new RangeError(`${fieldName} must be greater than 0`);
  }
  return normalizeZero(value);
}

function assertFiniteNonNegativeInteger(value, fieldName) {
  const checked = assertFiniteNonNegativeNumber(value, fieldName);
  if (!Number.isSafeInteger(checked)) {
    throw new RangeError(`${fieldName} must be a safe integer`);
  }
  return checked;
}

function assertFinitePositiveSafeInteger(value, fieldName) {
  const checked = assertFinitePositiveNumber(value, fieldName);
  if (!Number.isSafeInteger(checked)) {
    throw new RangeError(`${fieldName} must be a positive safe integer`);
  }
  return checked;
}

function assertFiniteUnitInterval(value, fieldName) {
  const checked = assertFiniteNonNegativeNumber(value, fieldName);
  if (checked > 1) {
    throw new RangeError(`${fieldName} must be between 0 and 1`);
  }
  return checked;
}

function safeAdd(left, right, fieldName) {
  const sum = left + right;
  if (!Number.isFinite(sum)) {
    throw new RangeError(`${fieldName} overflowed finite number range`);
  }
  return normalizeZero(sum);
}

function safeAddSafeInteger(left, right, fieldName) {
  const sum = left + right;
  if (!Number.isSafeInteger(sum)) {
    throw new RangeError(`${fieldName} overflowed safe integer range`);
  }
  return normalizeZero(sum);
}

function safeSubtract(left, right, fieldName) {
  const diff = left - right;
  if (!Number.isFinite(diff)) {
    throw new RangeError(`${fieldName} overflowed finite number range`);
  }
  return normalizeZero(diff);
}

function assertFiniteResult(value, fieldName) {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${fieldName} produced a non-finite number`);
  }
  return normalizeZero(value);
}

function computeUnitsPerSecond(totalUnits, totalDurationMs) {
  if (totalDurationMs === 0) {
    return 0;
  }
  const raw =
    totalUnits > UNITS_PER_SEC_OVERFLOW_THRESHOLD
      ? (totalUnits / totalDurationMs) * 1000
      : (totalUnits * 1000) / totalDurationMs;
  return assertFiniteResult(raw, 'unitsPerSecond');
}

function parseStartedAt(value, fieldName) {
  let ms;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new RangeError(`${fieldName} must be a finite timestamp`);
    }
    ms = value;
  } else if (value instanceof Date) {
    ms = value.getTime();
    if (!Number.isFinite(ms)) {
      throw new RangeError(`${fieldName} must be a valid Date`);
    }
  } else if (typeof value === 'string') {
    if (value.trim().length === 0) {
      throw new RangeError(`${fieldName} must not be empty`);
    }
    ms = Date.parse(value);
    if (!Number.isFinite(ms)) {
      throw new RangeError(`${fieldName} must be a valid timestamp string`);
    }
  } else {
    throw new TypeError(`${fieldName} must be a finite number, Date, or ISO timestamp string`);
  }

  if (Math.abs(ms) > MAX_DATE_MS) {
    throw new RangeError(`${fieldName} is outside valid Date timestamp bounds`);
  }

  return normalizeZero(ms);
}

function computeBucketStartFast(ms, width) {
  const bucketIndex = Math.floor(ms / width);
  const start = bucketIndex * width;
  const end = start + width;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !(end > start) ||
    Math.abs(start) > MAX_DATE_MS ||
    Math.abs(end) > MAX_DATE_MS
  ) {
    throw new RangeError('Computed time bucket is outside representable timestamp bounds');
  }
  return normalizeZero(start);
}

function createNullProtoDict(entries) {
  const dict = Object.create(null);
  for (const [key, value] of entries) {
    Object.defineProperty(dict, key, {
      value,
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
  return Object.freeze(dict);
}

function deepFreeze(root) {
  if (root === null || typeof root !== 'object') {
    return root;
  }
  const seen = new WeakSet();
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (seen.has(current)) {
      continue;
    }
    seen.add(current);
    if (!Object.isFrozen(current)) {
      Object.freeze(current);
    }
    const keys = Reflect.ownKeys(current);
    for (let i = 0; i < keys.length; i += 1) {
      const child = current[keys[i]];
      if (child !== null && typeof child === 'object' && !seen.has(child)) {
        stack.push(child);
      }
    }
  }
  return root;
}

function isPlainRecordObject(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !ArrayBuffer.isView(value) &&
    !(value instanceof Date) &&
    !(value instanceof RegExp) &&
    !(value instanceof Map) &&
    !(value instanceof Set) &&
    !(value instanceof WeakMap) &&
    !(value instanceof WeakSet) &&
    !(value instanceof Error) &&
    !(value instanceof Promise)
  );
}

function getOwnField(obj, prop) {
  return Object.hasOwn(obj, prop) ? obj[prop] : undefined;
}

function validateRecordValues(record) {
  if (!isPlainRecordObject(record)) {
    throw new TypeError('Run record must be a plain object');
  }

  const id = assertNonEmptyString(getOwnField(record, 'id'), 'record.id');
  const modelId = assertNonEmptyString(getOwnField(record, 'modelId'), 'record.modelId');
  const units = assertFiniteNonNegativeNumber(getOwnField(record, 'units'), 'record.units');
  const durationMs = assertFiniteNonNegativeNumber(getOwnField(record, 'durationMs'), 'record.durationMs');
  const startedAt = parseStartedAt(getOwnField(record, 'startedAt'), 'record.startedAt');
  const ok = getOwnField(record, 'ok');

  if (typeof ok !== 'boolean') {
    throw new TypeError('record.ok must be a boolean');
  }

  return { id, modelId, units, durationMs, startedAt, ok };
}

function normalizeModelUnitLimits(input) {
  const limits = new Map();
  if (input === undefined || input === null) {
    return limits;
  }
  if (input instanceof Map) {
    for (const [rawKey, rawLimit] of input.entries()) {
      const modelId = assertNonEmptyString(rawKey, 'modelUnitLimits key');
      const limit = assertFinitePositiveNumber(rawLimit, `modelUnitLimits[${modelId}]`);
      limits.set(modelId, limit);
    }
    return limits;
  }
  if (isPlainRecordObject(input)) {
    for (const key of Object.keys(input)) {
      if (!Object.hasOwn(input, key)) {
        continue;
      }
      const modelId = assertNonEmptyString(key, 'modelUnitLimits key');
      const limit = assertFinitePositiveNumber(input[key], `modelUnitLimits[${modelId}]`);
      limits.set(modelId, limit);
    }
    return limits;
  }
  throw new TypeError('options.modelUnitLimits must be a Map, plain object, or null/undefined');
}

function normalizeInternalConfig(options, baseConfig = null) {
  if (options !== undefined && options !== null && !isPlainRecordObject(options)) {
    throw new TypeError('options must be a plain object');
  }

  const opts = options ?? {};
  const hasOwn = (prop) => Object.hasOwn(opts, prop) && opts[prop] !== undefined;

  const unitLimit = hasOwn('unitLimit')
    ? assertFinitePositiveNumber(opts.unitLimit, 'options.unitLimit')
    : (baseConfig ? baseConfig.unitLimit : DEFAULT_OPTIONS.unitLimit);

  const bucketMs = hasOwn('bucketMs')
    ? assertFinitePositiveNumber(opts.bucketMs, 'options.bucketMs')
    : (baseConfig ? baseConfig.bucketMs : DEFAULT_OPTIONS.bucketMs);

  let rawBucketUnitLimit;
  if (hasOwn('bucketUnitLimit')) {
    rawBucketUnitLimit =
      opts.bucketUnitLimit === null
        ? null
        : assertFinitePositiveNumber(opts.bucketUnitLimit, 'options.bucketUnitLimit');
  } else {
    rawBucketUnitLimit = baseConfig ? baseConfig.rawBucketUnitLimit : DEFAULT_OPTIONS.bucketUnitLimit;
  }

  let bucketDurationLimitMs;
  if (hasOwn('bucketDurationLimitMs')) {
    bucketDurationLimitMs =
      opts.bucketDurationLimitMs === null
        ? null
        : assertFinitePositiveNumber(opts.bucketDurationLimitMs, 'options.bucketDurationLimitMs');
  } else {
    bucketDurationLimitMs = baseConfig
      ? baseConfig.bucketDurationLimitMs
      : DEFAULT_OPTIONS.bucketDurationLimitMs;
  }

  const sortModelsBy = hasOwn('sortModelsBy')
    ? opts.sortModelsBy
    : (baseConfig ? baseConfig.sortModelsBy : DEFAULT_OPTIONS.sortModelsBy);
  if (typeof sortModelsBy !== 'string' || !VALID_MODEL_SORTS.has(sortModelsBy)) {
    throw new RangeError(
      'options.sortModelsBy must be one of "modelId", "totalUnits", or "totalDurationMs"'
    );
  }

  const modelUnitLimits = hasOwn('modelUnitLimits')
    ? normalizeModelUnitLimits(opts.modelUnitLimits)
    : new Map(baseConfig ? baseConfig.modelUnitLimits : []);

  let maxRecords;
  if (hasOwn('maxRecords')) {
    maxRecords =
      opts.maxRecords === null
        ? null
        : assertFinitePositiveSafeInteger(opts.maxRecords, 'options.maxRecords');
  } else {
    maxRecords = baseConfig ? baseConfig.maxRecords : DEFAULT_OPTIONS.maxRecords;
  }

  return {
    unitLimit,
    bucketMs,
    rawBucketUnitLimit,
    bucketUnitLimit: rawBucketUnitLimit ?? unitLimit,
    bucketDurationLimitMs,
    sortModelsBy,
    modelUnitLimits,
    maxRecords,
  };
}

function toPublicConfig(internalConfig) {
  const sortedLimitEntries = Array.from(internalConfig.modelUnitLimits.entries()).sort((a, b) =>
    compareCodePoints(a[0], b[0])
  );
  return Object.freeze({
    unitLimit: internalConfig.unitLimit,
    bucketMs: internalConfig.bucketMs,
    bucketUnitLimit: internalConfig.bucketUnitLimit,
    bucketDurationLimitMs: internalConfig.bucketDurationLimitMs,
    sortModelsBy: internalConfig.sortModelsBy,
    modelUnitLimits: createNullProtoDict(sortedLimitEntries),
    maxRecords: internalConfig.maxRecords,
  });
}

export function getBucketStart(timestampMs, bucketMs = DEFAULT_OPTIONS.bucketMs) {
  const ms = parseStartedAt(timestampMs, 'timestampMs');
  const width = assertFinitePositiveNumber(bucketMs, 'bucketMs');
  return computeBucketStartFast(ms, width);
}

export function normalizeRunRecord(record) {
  return Object.freeze(validateRecordValues(record));
}

export function projectCapacity(input = {}) {
  if (!isPlainRecordObject(input)) {
    throw new TypeError('projectCapacity input must be a plain object');
  }

  const rawTotalUnits = getOwnField(input, 'totalUnits');
  const rawTotalDurationMs = getOwnField(input, 'totalDurationMs');
  const rawRunCount = getOwnField(input, 'runCount');
  const rawUnitLimit = getOwnField(input, 'unitLimit');

  const usedUnits = assertFiniteNonNegativeNumber(rawTotalUnits, 'totalUnits');
  const durationMs = assertFiniteNonNegativeNumber(
    rawTotalDurationMs === undefined ? 0 : rawTotalDurationMs,
    'totalDurationMs'
  );
  const count = assertFiniteNonNegativeInteger(rawRunCount, 'runCount');
  const limit = assertFinitePositiveNumber(
    rawUnitLimit === undefined ? DEFAULT_OPTIONS.unitLimit : rawUnitLimit,
    'unitLimit'
  );

  const remainingUnits = normalizeZero(Math.max(0, limit - usedUnits));
  const overageUnits = normalizeZero(Math.max(0, usedUnits - limit));
  const utilizationRatio = assertFiniteResult(usedUnits / limit, 'utilizationRatio');
  const utilizationPercent = assertFiniteResult(utilizationRatio * 100, 'utilizationPercent');
  const remainingRatio = assertFiniteResult(remainingUnits / limit, 'remainingRatio');
  const overBudget = usedUnits > limit;
  const averageUnitsPerRun = count === 0 ? 0 : assertFiniteResult(usedUnits / count, 'averageUnitsPerRun');

  let estimatedRemainingRuns;
  if (remainingUnits === 0) {
    estimatedRemainingRuns = 0;
  } else if (averageUnitsPerRun === 0) {
    estimatedRemainingRuns = null;
  } else {
    const rawRuns = Math.floor(remainingUnits / averageUnitsPerRun);
    estimatedRemainingRuns = Number.isFinite(rawRuns) ? normalizeZero(rawRuns) : null;
  }

  let estimatedRemainingDurationMs;
  if (remainingUnits === 0) {
    estimatedRemainingDurationMs = 0;
  } else if (usedUnits === 0 || durationMs === 0) {
    estimatedRemainingDurationMs = null;
  } else {
    let rawDuration = (remainingUnits / usedUnits) * durationMs;
    if (!Number.isFinite(rawDuration)) {
      rawDuration = remainingUnits * (durationMs / usedUnits);
    }
    estimatedRemainingDurationMs = Number.isFinite(rawDuration) ? normalizeZero(rawDuration) : null;
  }

  return Object.freeze({
    unitLimit: limit,
    usedUnits,
    remainingUnits,
    overageUnits,
    utilizationRatio,
    utilizationPercent,
    remainingRatio,
    overBudget,
    averageUnitsPerRun,
    estimatedRemainingRuns,
    estimatedRemainingDurationMs,
  });
}

function compareModels(left, right, sortModelsBy) {
  if (sortModelsBy === 'totalUnits') {
    if (right.totalUnits !== left.totalUnits) {
      return right.totalUnits - left.totalUnits;
    }
  } else if (sortModelsBy === 'totalDurationMs') {
    if (right.totalDurationMs !== left.totalDurationMs) {
      return right.totalDurationMs - left.totalDurationMs;
    }
  }
  return compareCodePoints(left.modelId, right.modelId);
}

function buildReportFromAccumulators(
  { runCount, successCount, failureCount, totalUnits, totalDurationMs, modelStatsMap, bucketStatsMap },
  internalConfig
) {
  const successRate = runCount === 0 ? 0 : assertFiniteResult(successCount / runCount, 'successRate');
  const averageUnitsPerRun =
    runCount === 0 ? 0 : assertFiniteResult(totalUnits / runCount, 'averageUnitsPerRun');
  const averageDurationMs =
    runCount === 0 ? 0 : assertFiniteResult(totalDurationMs / runCount, 'averageDurationMs');
  const unitsPerSecond = computeUnitsPerSecond(totalUnits, totalDurationMs);

  const summary = Object.freeze({
    runCount,
    successCount,
    failureCount,
    successRate,
    totalUnits,
    totalDurationMs,
    averageUnitsPerRun,
    averageDurationMs,
    unitsPerSecond,
  });

  const capacity = projectCapacity({
    totalUnits,
    totalDurationMs,
    runCount,
    unitLimit: internalConfig.unitLimit,
  });

  const byModel = Array.from(modelStatsMap.values(), (acc) => {
    const modelLimit = internalConfig.modelUnitLimits.has(acc.modelId)
      ? internalConfig.modelUnitLimits.get(acc.modelId)
      : null;
    const remainingUnits = modelLimit === null ? null : normalizeZero(Math.max(0, modelLimit - acc.totalUnits));
    const overageUnits = modelLimit === null ? 0 : normalizeZero(Math.max(0, acc.totalUnits - modelLimit));
    const overBudget = modelLimit !== null && acc.totalUnits > modelLimit;

    return Object.freeze({
      modelId: acc.modelId,
      runCount: acc.runCount,
      successCount: acc.successCount,
      failureCount: acc.failureCount,
      successRate: assertFiniteResult(acc.successCount / acc.runCount, 'model.successRate'),
      totalUnits: acc.totalUnits,
      totalDurationMs: acc.totalDurationMs,
      averageUnitsPerRun: assertFiniteResult(acc.totalUnits / acc.runCount, 'model.averageUnitsPerRun'),
      averageDurationMs: assertFiniteResult(acc.totalDurationMs / acc.runCount, 'model.averageDurationMs'),
      shareOfUnits: totalUnits === 0 ? 0 : assertFiniteResult(acc.totalUnits / totalUnits, 'model.shareOfUnits'),
      shareOfDuration:
        totalDurationMs === 0
          ? 0
          : assertFiniteResult(acc.totalDurationMs / totalDurationMs, 'model.shareOfDuration'),
      unitLimit: modelLimit,
      remainingUnits,
      overageUnits,
      overBudget,
    });
  }).sort((left, right) => compareModels(left, right, internalConfig.sortModelsBy));

  const modelsById = createNullProtoDict(byModel.map((entry) => [entry.modelId, entry]));

  const byBucket = Array.from(bucketStatsMap.values())
    .sort((left, right) => left.bucketStart - right.bucketStart)
    .map((acc) => {
      const unitLimit = internalConfig.bucketUnitLimit;
      const remainingUnits = normalizeZero(Math.max(0, unitLimit - acc.totalUnits));
      const overageUnits = normalizeZero(Math.max(0, acc.totalUnits - unitLimit));
      const utilizationRatio = assertFiniteResult(acc.totalUnits / unitLimit, 'bucket.utilizationRatio');
      const overUnitLimit = acc.totalUnits > unitLimit;
      const overDurationLimit =
        internalConfig.bucketDurationLimitMs !== null &&
        acc.totalDurationMs > internalConfig.bucketDurationLimitMs;
      const overBudget = overUnitLimit || overDurationLimit;
      const modelIds = Object.freeze(Array.from(acc.modelIdSet).sort(compareCodePoints));

      return Object.freeze({
        bucketStart: acc.bucketStart,
        bucketEnd: acc.bucketEnd,
        bucketStartIso: new Date(acc.bucketStart).toISOString(),
        bucketEndIso: new Date(acc.bucketEnd).toISOString(),
        runCount: acc.runCount,
        successCount: acc.successCount,
        failureCount: acc.failureCount,
        successRate: assertFiniteResult(acc.successCount / acc.runCount, 'bucket.successRate'),
        totalUnits: acc.totalUnits,
        totalDurationMs: acc.totalDurationMs,
        averageUnitsPerRun: assertFiniteResult(acc.totalUnits / acc.runCount, 'bucket.averageUnitsPerRun'),
        averageDurationMs: assertFiniteResult(acc.totalDurationMs / acc.runCount, 'bucket.averageDurationMs'),
        unitLimit,
        remainingUnits,
        overageUnits,
        utilizationRatio,
        overUnitLimit,
        overDurationLimit,
        overBudget,
        modelIds,
      });
    });

  const overBudgetBuckets = byBucket.filter((bucket) => bucket.overBudget);

  return deepFreeze({
    config: toPublicConfig(internalConfig),
    summary,
    capacity,
    byModel,
    modelsById,
    byBucket,
    overBudgetBuckets,
    overBudgetBucketCount: overBudgetBuckets.length,
  });
}

function accumulateRecords(iterable, internalConfig, alreadyNormalized) {
  let runCount = 0;
  let successCount = 0;
  let failureCount = 0;
  let totalUnits = 0;
  let totalDurationMs = 0;

  const modelStatsMap = new Map();
  const bucketStatsMap = new Map();
  const bucketWidth = internalConfig.bucketMs;

  for (const rawRecord of iterable) {
    const rec = alreadyNormalized ? rawRecord : validateRecordValues(rawRecord);

    runCount += 1;
    if (rec.ok) {
      successCount += 1;
    } else {
      failureCount += 1;
    }
    totalUnits = safeAdd(totalUnits, rec.units, 'totalUnits');
    totalDurationMs = safeAdd(totalDurationMs, rec.durationMs, 'totalDurationMs');

    let modelAcc = modelStatsMap.get(rec.modelId);
    if (!modelAcc) {
      modelAcc = {
        modelId: rec.modelId,
        runCount: 0,
        successCount: 0,
        failureCount: 0,
        totalUnits: 0,
        totalDurationMs: 0,
      };
      modelStatsMap.set(rec.modelId, modelAcc);
    }
    modelAcc.runCount += 1;
    if (rec.ok) {
      modelAcc.successCount += 1;
    } else {
      modelAcc.failureCount += 1;
    }
    modelAcc.totalUnits = safeAdd(modelAcc.totalUnits, rec.units, `model[${rec.modelId}].totalUnits`);
    modelAcc.totalDurationMs = safeAdd(
      modelAcc.totalDurationMs,
      rec.durationMs,
      `model[${rec.modelId}].totalDurationMs`
    );

    const bucketStart = computeBucketStartFast(rec.startedAt, bucketWidth);
    let bucketAcc = bucketStatsMap.get(bucketStart);
    if (!bucketAcc) {
      bucketAcc = {
        bucketStart,
        bucketEnd: normalizeZero(bucketStart + bucketWidth),
        runCount: 0,
        successCount: 0,
        failureCount: 0,
        totalUnits: 0,
        totalDurationMs: 0,
        modelIdSet: new Set(),
      };
      bucketStatsMap.set(bucketStart, bucketAcc);
    }
    bucketAcc.runCount += 1;
    if (rec.ok) {
      bucketAcc.successCount += 1;
    } else {
      bucketAcc.failureCount += 1;
    }
    bucketAcc.totalUnits = safeAdd(bucketAcc.totalUnits, rec.units, `bucket[${bucketStart}].totalUnits`);
    bucketAcc.totalDurationMs = safeAdd(
      bucketAcc.totalDurationMs,
      rec.durationMs,
      `bucket[${bucketStart}].totalDurationMs`
    );
    bucketAcc.modelIdSet.add(rec.modelId);
  }

  return buildReportFromAccumulators(
    {
      runCount,
      successCount,
      failureCount,
      totalUnits,
      totalDurationMs,
      modelStatsMap,
      bucketStatsMap,
    },
    internalConfig
  );
}

function assertIterable(value, fieldName) {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value[Symbol.iterator] !== 'function'
  ) {
    throw new TypeError(`${fieldName} must be an iterable`);
  }
}

function normalizeRecordsIterable(records) {
  assertIterable(records, 'records');
  const normalized = [];
  for (const record of records) {
    normalized.push(normalizeRunRecord(record));
  }
  return normalized;
}

export function evaluateBudget(records, options) {
  const internalConfig = normalizeInternalConfig(options);
  assertIterable(records, 'records');
  return accumulateRecords(records, internalConfig, false);
}

function compareNormalizedRecords(left, right) {
  if (left.startedAt !== right.startedAt) {
    return left.startedAt < right.startedAt ? -1 : 1;
  }
  const idCmp = compareCodePoints(left.id, right.id);
  if (idCmp !== 0) {
    return idCmp;
  }
  return compareCodePoints(left.modelId, right.modelId);
}

export function filterRunRecords(records, criteria) {
  assertIterable(records, 'records');
  if (criteria !== undefined && criteria !== null && !isPlainRecordObject(criteria)) {
    throw new TypeError('criteria must be a plain object');
  }

  const opts = criteria ?? {};
  const hasOwn = (prop) => Object.hasOwn(opts, prop) && opts[prop] !== undefined;

  const startAt =
    hasOwn('startAt') && opts.startAt !== null
      ? parseStartedAt(opts.startAt, 'criteria.startAt')
      : null;
  const endAt =
    hasOwn('endAt') && opts.endAt !== null
      ? parseStartedAt(opts.endAt, 'criteria.endAt')
      : null;
  if (startAt !== null && endAt !== null && endAt < startAt) {
    throw new RangeError('criteria.endAt must be greater than or equal to criteria.startAt');
  }

  let modelIdSet = null;
  if (hasOwn('modelIds') && opts.modelIds !== null) {
    assertIterable(opts.modelIds, 'criteria.modelIds');
    modelIdSet = new Set();
    for (const rawModelId of opts.modelIds) {
      modelIdSet.add(assertNonEmptyString(rawModelId, 'criteria.modelIds item'));
    }
  }

  let okFilter = null;
  if (hasOwn('ok') && opts.ok !== null) {
    if (typeof opts.ok !== 'boolean') {
      throw new TypeError('criteria.ok must be a boolean');
    }
    okFilter = opts.ok;
  }

  const minUnits =
    hasOwn('minUnits') && opts.minUnits !== null
      ? assertFiniteNonNegativeNumber(opts.minUnits, 'criteria.minUnits')
      : null;
  const maxUnits =
    hasOwn('maxUnits') && opts.maxUnits !== null
      ? assertFiniteNonNegativeNumber(opts.maxUnits, 'criteria.maxUnits')
      : null;
  if (minUnits !== null && maxUnits !== null && maxUnits < minUnits) {
    throw new RangeError('criteria.maxUnits must be greater than or equal to criteria.minUnits');
  }

  let shouldSort = false;
  if (hasOwn('sort')) {
    if (typeof opts.sort !== 'boolean') {
      throw new TypeError('criteria.sort must be a boolean');
    }
    shouldSort = opts.sort;
  }

  const matched = [];
  for (const rawRecord of records) {
    const rec = normalizeRunRecord(rawRecord);
    if (startAt !== null && rec.startedAt < startAt) {
      continue;
    }
    if (endAt !== null && rec.startedAt >= endAt) {
      continue;
    }
    if (modelIdSet !== null && !modelIdSet.has(rec.modelId)) {
      continue;
    }
    if (okFilter !== null && rec.ok !== okFilter) {
      continue;
    }
    if (minUnits !== null && rec.units < minUnits) {
      continue;
    }
    if (maxUnits !== null && rec.units > maxUnits) {
      continue;
    }
    matched.push(rec);
  }

  if (shouldSort) {
    matched.sort(compareNormalizedRecords);
  }

  return Object.freeze(matched);
}

function isReportLike(value) {
  return (
    isPlainRecordObject(value) &&
    Object.hasOwn(value, 'config') &&
    Object.hasOwn(value, 'summary') &&
    Object.hasOwn(value, 'capacity') &&
    Object.hasOwn(value, 'byModel') &&
    Object.hasOwn(value, 'byBucket')
  );
}

function validateReportShape(report, label = 'report') {
  if (!isPlainRecordObject(report)) {
    throw new TypeError(`${label} must be a report object`);
  }
  const config = getOwnField(report, 'config');
  const summary = getOwnField(report, 'summary');
  const capacity = getOwnField(report, 'capacity');
  const byModel = getOwnField(report, 'byModel');
  const byBucket = getOwnField(report, 'byBucket');

  if (!isPlainRecordObject(config)) {
    throw new TypeError(`${label}.config must be a plain object`);
  }
  if (!isPlainRecordObject(summary)) {
    throw new TypeError(`${label}.summary must be a plain object`);
  }
  if (!isPlainRecordObject(capacity)) {
    throw new TypeError(`${label}.capacity must be a plain object`);
  }
  if (!Array.isArray(byModel)) {
    throw new TypeError(`${label}.byModel must be an array`);
  }
  if (!Array.isArray(byBucket)) {
    throw new TypeError(`${label}.byBucket must be an array`);
  }

  const parsedConfig = normalizeInternalConfig(config);

  const runCount = assertFiniteNonNegativeInteger(getOwnField(summary, 'runCount'), `${label}.summary.runCount`);
  const successCount = assertFiniteNonNegativeInteger(
    getOwnField(summary, 'successCount'),
    `${label}.summary.successCount`
  );
  const failureCount = assertFiniteNonNegativeInteger(
    getOwnField(summary, 'failureCount'),
    `${label}.summary.failureCount`
  );
  if (successCount + failureCount !== runCount) {
    throw new RangeError(`${label}.summary successCount + failureCount must equal runCount`);
  }
  const totalUnits = assertFiniteNonNegativeNumber(
    getOwnField(summary, 'totalUnits'),
    `${label}.summary.totalUnits`
  );
  const totalDurationMs = assertFiniteNonNegativeNumber(
    getOwnField(summary, 'totalDurationMs'),
    `${label}.summary.totalDurationMs`
  );
  const successRate = assertFiniteUnitInterval(
    getOwnField(summary, 'successRate'),
    `${label}.summary.successRate`
  );
  const averageUnitsPerRun = assertFiniteNonNegativeNumber(
    getOwnField(summary, 'averageUnitsPerRun'),
    `${label}.summary.averageUnitsPerRun`
  );
  const averageDurationMs = assertFiniteNonNegativeNumber(
    getOwnField(summary, 'averageDurationMs'),
    `${label}.summary.averageDurationMs`
  );
  const unitsPerSecond = assertFiniteNonNegativeNumber(
    getOwnField(summary, 'unitsPerSecond'),
    `${label}.summary.unitsPerSecond`
  );

  const capUnitLimit = assertFinitePositiveNumber(
    getOwnField(capacity, 'unitLimit'),
    `${label}.capacity.unitLimit`
  );
  const capUsedUnits = assertFiniteNonNegativeNumber(
    getOwnField(capacity, 'usedUnits'),
    `${label}.capacity.usedUnits`
  );
  const capRemainingUnits = assertFiniteNonNegativeNumber(
    getOwnField(capacity, 'remainingUnits'),
    `${label}.capacity.remainingUnits`
  );
  const capOverageUnits = assertFiniteNonNegativeNumber(
    getOwnField(capacity, 'overageUnits'),
    `${label}.capacity.overageUnits`
  );
  const capUtilizationRatio = assertFiniteNonNegativeNumber(
    getOwnField(capacity, 'utilizationRatio'),
    `${label}.capacity.utilizationRatio`
  );
  const capUtilizationPercent = assertFiniteNonNegativeNumber(
    getOwnField(capacity, 'utilizationPercent'),
    `${label}.capacity.utilizationPercent`
  );
  const capOverBudget = getOwnField(capacity, 'overBudget');
  if (typeof capOverBudget !== 'boolean') {
    throw new TypeError(`${label}.capacity.overBudget must be a boolean`);
  }

  const seenModelIds = new Set();
  const models = byModel.map((entry, idx) => {
    if (!isPlainRecordObject(entry)) {
      throw new TypeError(`${label}.byModel[${idx}] must be a plain object`);
    }
    const modelId = assertNonEmptyString(getOwnField(entry, 'modelId'), `${label}.byModel[${idx}].modelId`);
    if (seenModelIds.has(modelId)) {
      throw new RangeError(`${label}.byModel contains duplicate modelId "${modelId}"`);
    }
    seenModelIds.add(modelId);
    const mRunCount = assertFiniteNonNegativeInteger(
      getOwnField(entry, 'runCount'),
      `${label}.byModel[${idx}].runCount`
    );
    const mSuccessCount = assertFiniteNonNegativeInteger(
      getOwnField(entry, 'successCount'),
      `${label}.byModel[${idx}].successCount`
    );
    const mFailureCount = assertFiniteNonNegativeInteger(
      getOwnField(entry, 'failureCount'),
      `${label}.byModel[${idx}].failureCount`
    );
    if (mRunCount <= 0 || mSuccessCount + mFailureCount !== mRunCount) {
      throw new RangeError(`${label}.byModel[${idx}] counts are inconsistent`);
    }
    const mTotalUnits = assertFiniteNonNegativeNumber(
      getOwnField(entry, 'totalUnits'),
      `${label}.byModel[${idx}].totalUnits`
    );
    const mTotalDurationMs = assertFiniteNonNegativeNumber(
      getOwnField(entry, 'totalDurationMs'),
      `${label}.byModel[${idx}].totalDurationMs`
    );
    const mSuccessRate = assertFiniteUnitInterval(
      getOwnField(entry, 'successRate'),
      `${label}.byModel[${idx}].successRate`
    );
    const mAvgDurationMs = assertFiniteNonNegativeNumber(
      getOwnField(entry, 'averageDurationMs'),
      `${label}.byModel[${idx}].averageDurationMs`
    );
    const mOverBudget = getOwnField(entry, 'overBudget');
    if (typeof mOverBudget !== 'boolean') {
      throw new TypeError(`${label}.byModel[${idx}].overBudget must be a boolean`);
    }

    return Object.freeze({
      modelId,
      runCount: mRunCount,
      successCount: mSuccessCount,
      failureCount: mFailureCount,
      successRate: mSuccessRate,
      totalUnits: mTotalUnits,
      totalDurationMs: mTotalDurationMs,
      averageUnitsPerRun: assertFiniteResult(mTotalUnits / mRunCount, `${label}.byModel[${idx}].averageUnitsPerRun`),
      averageDurationMs: mAvgDurationMs,
      overBudget: mOverBudget,
    });
  });

  const seenBucketStarts = new Set();
  const buckets = byBucket.map((entry, idx) => {
    if (!isPlainRecordObject(entry)) {
      throw new TypeError(`${label}.byBucket[${idx}] must be a plain object`);
    }
    const bucketStart = parseStartedAt(
      getOwnField(entry, 'bucketStart'),
      `${label}.byBucket[${idx}].bucketStart`
    );
    if (seenBucketStarts.has(bucketStart)) {
      throw new RangeError(`${label}.byBucket contains duplicate bucketStart ${bucketStart}`);
    }
    seenBucketStarts.add(bucketStart);
    const bucketEnd = parseStartedAt(
      getOwnField(entry, 'bucketEnd'),
      `${label}.byBucket[${idx}].bucketEnd`
    );
    if (!(bucketEnd > bucketStart) || bucketEnd !== normalizeZero(bucketStart + parsedConfig.bucketMs)) {
      throw new RangeError(`${label}.byBucket[${idx}].bucketEnd does not match bucketStart + bucketMs`);
    }
    const bRunCount = assertFiniteNonNegativeInteger(
      getOwnField(entry, 'runCount'),
      `${label}.byBucket[${idx}].runCount`
    );
    const bSuccessCount = assertFiniteNonNegativeInteger(
      getOwnField(entry, 'successCount'),
      `${label}.byBucket[${idx}].successCount`
    );
    const bFailureCount = assertFiniteNonNegativeInteger(
      getOwnField(entry, 'failureCount'),
      `${label}.byBucket[${idx}].failureCount`
    );
    if (bRunCount <= 0 || bSuccessCount + bFailureCount !== bRunCount) {
      throw new RangeError(`${label}.byBucket[${idx}] counts are inconsistent`);
    }
    const bTotalUnits = assertFiniteNonNegativeNumber(
      getOwnField(entry, 'totalUnits'),
      `${label}.byBucket[${idx}].totalUnits`
    );
    const bTotalDurationMs = assertFiniteNonNegativeNumber(
      getOwnField(entry, 'totalDurationMs'),
      `${label}.byBucket[${idx}].totalDurationMs`
    );
    const rawModelIds = getOwnField(entry, 'modelIds');
    if (!Array.isArray(rawModelIds)) {
      throw new TypeError(`${label}.byBucket[${idx}].modelIds must be an array`);
    }
    const modelIds = rawModelIds.map((id, idIdx) =>
      assertNonEmptyString(id, `${label}.byBucket[${idx}].modelIds[${idIdx}]`)
    );
    const bOverBudget = getOwnField(entry, 'overBudget');
    if (typeof bOverBudget !== 'boolean') {
      throw new TypeError(`${label}.byBucket[${idx}].overBudget must be a boolean`);
    }

    return Object.freeze({
      bucketStart,
      bucketEnd,
      bucketStartIso: new Date(bucketStart).toISOString(),
      bucketEndIso: new Date(bucketEnd).toISOString(),
      runCount: bRunCount,
      successCount: bSuccessCount,
      failureCount: bFailureCount,
      successRate: assertFiniteResult(bSuccessCount / bRunCount, `${label}.byBucket[${idx}].successRate`),
      totalUnits: bTotalUnits,
      totalDurationMs: bTotalDurationMs,
      averageUnitsPerRun: assertFiniteResult(bTotalUnits / bRunCount, `${label}.byBucket[${idx}].averageUnitsPerRun`),
      averageDurationMs: assertFiniteResult(
        bTotalDurationMs / bRunCount,
        `${label}.byBucket[${idx}].averageDurationMs`
      ),
      overBudget: bOverBudget,
      modelIds: Object.freeze(Array.from(new Set(modelIds)).sort(compareCodePoints)),
    });
  });

  return {
    config: parsedConfig,
    summary: {
      runCount,
      successCount,
      failureCount,
      successRate,
      totalUnits,
      totalDurationMs,
      averageUnitsPerRun,
      averageDurationMs,
      unitsPerSecond,
    },
    capacity: {
      unitLimit: capUnitLimit,
      usedUnits: capUsedUnits,
      remainingUnits: capRemainingUnits,
      overageUnits: capOverageUnits,
      utilizationRatio: capUtilizationRatio,
      utilizationPercent: capUtilizationPercent,
      overBudget: capOverBudget,
    },
    models,
    buckets,
  };
}

export function mergeBudgetReports(reports, options) {
  assertIterable(reports, 'reports');
  const validatedReports = [];
  let idx = 0;
  for (const report of reports) {
    validatedReports.push(validateReportShape(report, `reports[${idx}]`));
    idx += 1;
  }

  if (validatedReports.length === 0) {
    const emptyConfig = normalizeInternalConfig(options);
    return buildReportFromAccumulators(
      {
        runCount: 0,
        successCount: 0,
        failureCount: 0,
        totalUnits: 0,
        totalDurationMs: 0,
        modelStatsMap: new Map(),
        bucketStatsMap: new Map(),
      },
      emptyConfig
    );
  }

  const baseBucketMs = validatedReports[0].config.bucketMs;
  let hasBuckets = validatedReports[0].buckets.length > 0;
  for (let i = 1; i < validatedReports.length; i += 1) {
    if (validatedReports[i].config.bucketMs !== baseBucketMs) {
      throw new RangeError('Cannot merge reports with differing config.bucketMs values');
    }
    if (validatedReports[i].buckets.length > 0) {
      hasBuckets = true;
    }
  }

  const effectiveConfig = normalizeInternalConfig(options, validatedReports[0].config);
  if (hasBuckets && effectiveConfig.bucketMs !== baseBucketMs) {
    throw new RangeError('Cannot override bucketMs when merging reports that contain time buckets');
  }

  let runCount = 0;
  let successCount = 0;
  let failureCount = 0;
  let totalUnits = 0;
  let totalDurationMs = 0;

  const modelStatsMap = new Map();
  const bucketStatsMap = new Map();

  for (const rep of validatedReports) {
    runCount = safeAddSafeInteger(runCount, rep.summary.runCount, 'merged.runCount');
    successCount = safeAddSafeInteger(successCount, rep.summary.successCount, 'merged.successCount');
    failureCount = safeAddSafeInteger(failureCount, rep.summary.failureCount, 'merged.failureCount');
    totalUnits = safeAdd(totalUnits, rep.summary.totalUnits, 'merged.totalUnits');
    totalDurationMs = safeAdd(totalDurationMs, rep.summary.totalDurationMs, 'merged.totalDurationMs');

    for (const model of rep.models) {
      let acc = modelStatsMap.get(model.modelId);
      if (!acc) {
        acc = {
          modelId: model.modelId,
          runCount: 0,
          successCount: 0,
          failureCount: 0,
          totalUnits: 0,
          totalDurationMs: 0,
        };
        modelStatsMap.set(model.modelId, acc);
      }
      acc.runCount = safeAddSafeInteger(acc.runCount, model.runCount, `merged.model[${model.modelId}].runCount`);
      acc.successCount = safeAddSafeInteger(
        acc.successCount,
        model.successCount,
        `merged.model[${model.modelId}].successCount`
      );
      acc.failureCount = safeAddSafeInteger(
        acc.failureCount,
        model.failureCount,
        `merged.model[${model.modelId}].failureCount`
      );
      acc.totalUnits = safeAdd(acc.totalUnits, model.totalUnits, `merged.model[${model.modelId}].totalUnits`);
      acc.totalDurationMs = safeAdd(
        acc.totalDurationMs,
        model.totalDurationMs,
        `merged.model[${model.modelId}].totalDurationMs`
      );
    }

    for (const bucket of rep.buckets) {
      let acc = bucketStatsMap.get(bucket.bucketStart);
      if (!acc) {
        acc = {
          bucketStart: bucket.bucketStart,
          bucketEnd: bucket.bucketEnd,
          runCount: 0,
          successCount: 0,
          failureCount: 0,
          totalUnits: 0,
          totalDurationMs: 0,
          modelIdSet: new Set(),
        };
        bucketStatsMap.set(bucket.bucketStart, acc);
      }
      acc.runCount = safeAddSafeInteger(acc.runCount, bucket.runCount, `merged.bucket[${bucket.bucketStart}].runCount`);
      acc.successCount = safeAddSafeInteger(
        acc.successCount,
        bucket.successCount,
        `merged.bucket[${bucket.bucketStart}].successCount`
      );
      acc.failureCount = safeAddSafeInteger(
        acc.failureCount,
        bucket.failureCount,
        `merged.bucket[${bucket.bucketStart}].failureCount`
      );
      acc.totalUnits = safeAdd(
        acc.totalUnits,
        bucket.totalUnits,
        `merged.bucket[${bucket.bucketStart}].totalUnits`
      );
      acc.totalDurationMs = safeAdd(
        acc.totalDurationMs,
        bucket.totalDurationMs,
        `merged.bucket[${bucket.bucketStart}].totalDurationMs`
      );
      for (const modelId of bucket.modelIds) {
        acc.modelIdSet.add(modelId);
      }
    }
  }

  return buildReportFromAccumulators(
    {
      runCount,
      successCount,
      failureCount,
      totalUnits,
      totalDurationMs,
      modelStatsMap,
      bucketStatsMap,
    },
    effectiveConfig
  );
}

export function compareBudgetReports(baselineReport, currentReport) {
  const base = validateReportShape(baselineReport, 'baselineReport');
  const curr = validateReportShape(currentReport, 'currentReport');

  const summaryDelta = Object.freeze({
    runCountDelta: safeSubtract(curr.summary.runCount, base.summary.runCount, 'runCountDelta'),
    successCountDelta: safeSubtract(curr.summary.successCount, base.summary.successCount, 'successCountDelta'),
    failureCountDelta: safeSubtract(curr.summary.failureCount, base.summary.failureCount, 'failureCountDelta'),
    successRateDelta: safeSubtract(curr.summary.successRate, base.summary.successRate, 'successRateDelta'),
    totalUnitsDelta: safeSubtract(curr.summary.totalUnits, base.summary.totalUnits, 'totalUnitsDelta'),
    totalDurationMsDelta: safeSubtract(
      curr.summary.totalDurationMs,
      base.summary.totalDurationMs,
      'totalDurationMsDelta'
    ),
    averageUnitsPerRunDelta: safeSubtract(
      curr.summary.averageUnitsPerRun,
      base.summary.averageUnitsPerRun,
      'averageUnitsPerRunDelta'
    ),
    averageDurationMsDelta: safeSubtract(
      curr.summary.averageDurationMs,
      base.summary.averageDurationMs,
      'averageDurationMsDelta'
    ),
    unitsPerSecondDelta: safeSubtract(
      curr.summary.unitsPerSecond,
      base.summary.unitsPerSecond,
      'unitsPerSecondDelta'
    ),
  });

  const capacityDelta = Object.freeze({
    unitLimitDelta: safeSubtract(curr.capacity.unitLimit, base.capacity.unitLimit, 'unitLimitDelta'),
    usedUnitsDelta: safeSubtract(curr.capacity.usedUnits, base.capacity.usedUnits, 'usedUnitsDelta'),
    remainingUnitsDelta: safeSubtract(
      curr.capacity.remainingUnits,
      base.capacity.remainingUnits,
      'remainingUnitsDelta'
    ),
    overageUnitsDelta: safeSubtract(
      curr.capacity.overageUnits,
      base.capacity.overageUnits,
      'overageUnitsDelta'
    ),
    utilizationRatioDelta: safeSubtract(
      curr.capacity.utilizationRatio,
      base.capacity.utilizationRatio,
      'utilizationRatioDelta'
    ),
    utilizationPercentDelta: safeSubtract(
      curr.capacity.utilizationPercent,
      base.capacity.utilizationPercent,
      'utilizationPercentDelta'
    ),
    becameOverBudget: !base.capacity.overBudget && curr.capacity.overBudget,
    recoveredFromOverBudget: base.capacity.overBudget && !curr.capacity.overBudget,
  });

  const baseModels = new Map(base.models.map((m) => [m.modelId, m]));
  const currModels = new Map(curr.models.map((m) => [m.modelId, m]));
  const allModelIds = Array.from(new Set([...baseModels.keys(), ...currModels.keys()])).sort(compareCodePoints);

  const byModel = allModelIds.map((modelId) => {
    const b = baseModels.get(modelId) ?? null;
    const c = currModels.get(modelId) ?? null;

    let status;
    if (b === null) {
      status = 'added';
    } else if (c === null) {
      status = 'removed';
    } else if (
      b.runCount === c.runCount &&
      b.successCount === c.successCount &&
      b.failureCount === c.failureCount &&
      b.totalUnits === c.totalUnits &&
      b.totalDurationMs === c.totalDurationMs &&
      b.overBudget === c.overBudget
    ) {
      status = 'unchanged';
    } else {
      status = 'changed';
    }

    return Object.freeze({
      modelId,
      status,
      runCountDelta: safeSubtract(c ? c.runCount : 0, b ? b.runCount : 0, `model[${modelId}].runCountDelta`),
      totalUnitsDelta: safeSubtract(
        c ? c.totalUnits : 0,
        b ? b.totalUnits : 0,
        `model[${modelId}].totalUnitsDelta`
      ),
      totalDurationMsDelta: safeSubtract(
        c ? c.totalDurationMs : 0,
        b ? b.totalDurationMs : 0,
        `model[${modelId}].totalDurationMsDelta`
      ),
      successRateDelta: safeSubtract(
        c ? c.successRate : 0,
        b ? b.successRate : 0,
        `model[${modelId}].successRateDelta`
      ),
      averageDurationMsDelta: safeSubtract(
        c ? c.averageDurationMs : 0,
        b ? b.averageDurationMs : 0,
        `model[${modelId}].averageDurationMsDelta`
      ),
      baseline: b,
      current: c,
    });
  });

  const modelsById = createNullProtoDict(byModel.map((entry) => [entry.modelId, entry]));

  const baseOverMap = new Map(
    base.buckets.filter((bucket) => bucket.overBudget).map((bucket) => [bucket.bucketStart, bucket])
  );
  const currOverMap = new Map(
    curr.buckets.filter((bucket) => bucket.overBudget).map((bucket) => [bucket.bucketStart, bucket])
  );

  const newOverBudgetBuckets = Array.from(currOverMap.values())
    .filter((bucket) => !baseOverMap.has(bucket.bucketStart))
    .sort((left, right) => left.bucketStart - right.bucketStart);

  const resolvedOverBudgetBuckets = Array.from(baseOverMap.values())
    .filter((bucket) => !currOverMap.has(bucket.bucketStart))
    .sort((left, right) => left.bucketStart - right.bucketStart);

  return deepFreeze({
    summaryDelta,
    capacityDelta,
    byModel,
    modelsById,
    overBudgetBucketCountDelta: safeSubtract(currOverMap.size, baseOverMap.size, 'overBudgetBucketCountDelta'),
    newOverBudgetBuckets,
    resolvedOverBudgetBuckets,
  });
}

export function forecastBudgetBurn(input, options) {
  let validated;
  let unitLimitOverride = null;

  if (isReportLike(input)) {
    validated = validateReportShape(input, 'report');
    if (options !== undefined && options !== null) {
      if (!isPlainRecordObject(options)) {
        throw new TypeError('options must be a plain object');
      }
      if (Object.hasOwn(options, 'unitLimit') && options.unitLimit !== undefined) {
        unitLimitOverride = assertFinitePositiveNumber(options.unitLimit, 'options.unitLimit');
      }
    }
  } else {
    const report = evaluateBudget(input, options);
    validated = validateReportShape(report, 'report');
  }

  const bucketMs = validated.config.bucketMs;
  const effectiveUnitLimit = unitLimitOverride ?? validated.capacity.unitLimit;
  const usedUnits = validated.summary.totalUnits;
  const totalDurationMs = validated.summary.totalDurationMs;
  const remainingUnits = normalizeZero(Math.max(0, effectiveUnitLimit - usedUnits));
  const overBudget = usedUnits > effectiveUnitLimit;

  const sortedBuckets = validated.buckets.slice().sort((left, right) => left.bucketStart - right.bucketStart);
  const activeBucketCount = sortedBuckets.length;
  let overBudgetBucketCount = 0;
  let peakBucket = null;

  for (const bucket of sortedBuckets) {
    if (bucket.overBudget) {
      overBudgetBucketCount += 1;
    }
    if (peakBucket === null || bucket.totalUnits > peakBucket.totalUnits) {
      peakBucket = bucket;
    }
  }

  const overBudgetBucketRatio =
    activeBucketCount === 0
      ? 0
      : assertFiniteResult(overBudgetBucketCount / activeBucketCount, 'overBudgetBucketRatio');

  let spanBucketCount = 0;
  let lastBucketEnd = null;
  if (activeBucketCount > 0) {
    const first = sortedBuckets[0];
    const last = sortedBuckets[activeBucketCount - 1];
    lastBucketEnd = last.bucketEnd;
    const rawSpan = Math.round((last.bucketStart - first.bucketStart) / bucketMs) + 1;
    spanBucketCount = assertFiniteResult(rawSpan, 'spanBucketCount');
  }

  const averageUnitsPerActiveBucket =
    activeBucketCount === 0
      ? 0
      : assertFiniteResult(usedUnits / activeBucketCount, 'averageUnitsPerActiveBucket');
  const averageUnitsPerSpanBucket =
    spanBucketCount === 0
      ? 0
      : assertFiniteResult(usedUnits / spanBucketCount, 'averageUnitsPerSpanBucket');
  const averageDurationMsPerActiveBucket =
    activeBucketCount === 0
      ? 0
      : assertFiniteResult(totalDurationMs / activeBucketCount, 'averageDurationMsPerActiveBucket');

  let projectedRemainingBuckets;
  if (remainingUnits === 0) {
    projectedRemainingBuckets = 0;
  } else if (averageUnitsPerActiveBucket === 0) {
    projectedRemainingBuckets = null;
  } else {
    const rawBuckets = Math.floor(remainingUnits / averageUnitsPerActiveBucket);
    projectedRemainingBuckets = Number.isFinite(rawBuckets) ? normalizeZero(rawBuckets) : null;
  }

  let projectedExhaustionMs;
  if (remainingUnits === 0) {
    projectedExhaustionMs = 0;
  } else if (averageUnitsPerActiveBucket === 0) {
    projectedExhaustionMs = null;
  } else {
    let rawMs = (remainingUnits / averageUnitsPerActiveBucket) * bucketMs;
    if (!Number.isFinite(rawMs)) {
      rawMs = remainingUnits * (bucketMs / averageUnitsPerActiveBucket);
    }
    projectedExhaustionMs = Number.isFinite(rawMs) ? normalizeZero(rawMs) : null;
  }

  let projectedExhaustionAt = null;
  let projectedExhaustionIso = null;
  if (lastBucketEnd !== null && projectedExhaustionMs !== null) {
    const candidate = lastBucketEnd + projectedExhaustionMs;
    if (Number.isFinite(candidate) && Math.abs(candidate) <= MAX_DATE_MS) {
      projectedExhaustionAt = normalizeZero(candidate);
      projectedExhaustionIso = new Date(projectedExhaustionAt).toISOString();
    }
  }

  return deepFreeze({
    unitLimit: effectiveUnitLimit,
    usedUnits,
    remainingUnits,
    overBudget,
    bucketMs,
    activeBucketCount,
    spanBucketCount,
    overBudgetBucketCount,
    overBudgetBucketRatio,
    averageUnitsPerActiveBucket,
    averageUnitsPerSpanBucket,
    averageDurationMsPerActiveBucket,
    peakBucket,
    projectedRemainingBuckets,
    projectedExhaustionMs,
    lastBucketEnd,
    projectedExhaustionAt,
    projectedExhaustionIso,
  });
}

export class BudgetMeter {
  #config;
  #records;
  #head;
  #cachedDefaultReport;

  constructor(options) {
    this.#config = normalizeInternalConfig(options);
    this.#records = [];
    this.#head = 0;
    this.#cachedDefaultReport = null;
  }

  get size() {
    return this.#records.length - this.#head;
  }

  #compactIfNeeded() {
    const cap = this.#config.maxRecords;
    if (cap !== null && this.#head >= cap) {
      this.#records = this.#records.slice(this.#head);
      this.#head = 0;
    }
  }

  #activeRecords() {
    return this.#head === 0 ? this.#records : this.#records.slice(this.#head);
  }

  getConfig() {
    return toPublicConfig(this.#config);
  }

  getRecords() {
    return Object.freeze(this.#records.slice(this.#head));
  }

  record(runRecord) {
    const normalized = normalizeRunRecord(runRecord);
    this.#records.push(normalized);
    const cap = this.#config.maxRecords;
    if (cap !== null && this.#records.length - this.#head > cap) {
      this.#head = this.#records.length - cap;
      this.#compactIfNeeded();
    }
    this.#cachedDefaultReport = null;
    return normalized;
  }

  recordMany(records) {
    const normalizedBatch = normalizeRecordsIterable(records);
    if (normalizedBatch.length > 0) {
      const cap = this.#config.maxRecords;
      if (cap !== null && normalizedBatch.length >= cap) {
        this.#records = normalizedBatch.slice(normalizedBatch.length - cap);
        this.#head = 0;
      } else {
        for (let i = 0; i < normalizedBatch.length; i += 1) {
          this.#records.push(normalizedBatch[i]);
        }
        if (cap !== null && this.#records.length - this.#head > cap) {
          this.#head = this.#records.length - cap;
          this.#compactIfNeeded();
        }
      }
      this.#cachedDefaultReport = null;
    }
    return Object.freeze(normalizedBatch);
  }

  report(overrideOptions) {
    if (overrideOptions === undefined) {
      if (this.#cachedDefaultReport === null) {
        this.#cachedDefaultReport = accumulateRecords(this.#activeRecords(), this.#config, true);
      }
      return this.#cachedDefaultReport;
    }
    const effectiveConfig = normalizeInternalConfig(overrideOptions, this.#config);
    return accumulateRecords(this.#activeRecords(), effectiveConfig, true);
  }

  forecast(overrideOptions) {
    return forecastBudgetBurn(this.report(overrideOptions));
  }

  reset() {
    this.#records.length = 0;
    this.#head = 0;
    this.#cachedDefaultReport = null;
  }
}

export function createBudgetMeter(options) {
  return new BudgetMeter(options);
}
