/**
 * Zero-dependency deterministic session timeline builder.
 *
 * Numeric policy:
 * - All numeric inputs (`at`, `durationMs`, `options.idleGapThresholdMs`,
 *   `options.maxOverlaps`, `window.startAt`, `window.endAt`) must be
 *   typeof `"number"` and finite (`Number.isFinite`). Non-numbers throw `TypeError`;
 *   `NaN`, `Infinity`, `-Infinity`, negative durations/thresholds, non-integer or
 *   negative `maxOverlaps`, invalid windows, and arithmetic overflows throw `RangeError`.
 * - Negative zero (`-0`) is normalized to `0` across all inputs and derived metrics.
 */

export const DEFAULT_IDLE_GAP_THRESHOLD_MS = 30_000;

const VALID_SLICE_MODES = new Set(["clip", "intersect", "contained"]);

function normalizeZero(value) {
  return value === 0 ? 0 : value;
}

function assertFiniteResult(value, label) {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} resulted in a non-finite number`);
  }
  return normalizeZero(value);
}

function clampUnitRatio(value, label) {
  const finite = assertFiniteResult(value, label);
  if (finite <= 0) {
    return 0;
  }
  if (finite >= 1) {
    return 1;
  }
  return finite;
}

function compareCodeUnit(a, b) {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

const OBJECT_TO_STRING = Object.prototype.toString;

function isDisallowedObject(value) {
  return (
    Array.isArray(value) ||
    ArrayBuffer.isView(value) ||
    OBJECT_TO_STRING.call(value) !== "[object Object]"
  );
}

function assertPlainObject(value, label) {
  if (value === null || typeof value !== "object" || isDisallowedObject(value)) {
    throw new TypeError(`${label} must be a non-null plain object`);
  }
}

function readOwnString(obj, field, label) {
  if (!Object.hasOwn(obj, field)) {
    throw new TypeError(`${label}.${field} is required as an own property`);
  }
  const value = obj[field];
  if (typeof value !== "string") {
    throw new TypeError(`${label}.${field} must be a string`);
  }
  if (value.length === 0) {
    throw new RangeError(`${label}.${field} must be a non-empty string`);
  }
  return value;
}

function validateFiniteNumberValue(value, path, { nonNegative = false, safeInteger = false } = {}) {
  if (typeof value !== "number") {
    throw new TypeError(`${path} must be a number`);
  }
  if (!Number.isFinite(value)) {
    throw new RangeError(`${path} must be a finite number`);
  }
  if (nonNegative && value < 0) {
    throw new RangeError(`${path} must be greater than or equal to 0`);
  }
  if (safeInteger && !Number.isSafeInteger(value)) {
    throw new RangeError(`${path} must be a safe integer`);
  }
  return normalizeZero(value);
}

function readOwnFiniteNumber(obj, field, label, opts = {}) {
  if (!Object.hasOwn(obj, field)) {
    throw new TypeError(`${label}.${field} is required as an own property`);
  }
  return validateFiniteNumberValue(obj[field], `${label}.${field}`, opts);
}

function createSafeRecord(entries) {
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

function resolveOptions(options) {
  if (options === undefined) {
    return Object.freeze({
      idleGapThresholdMs: DEFAULT_IDLE_GAP_THRESHOLD_MS,
      maxOverlaps: null,
    });
  }
  assertPlainObject(options, "options");

  let idleGapThresholdMs = DEFAULT_IDLE_GAP_THRESHOLD_MS;
  if (Object.hasOwn(options, "idleGapThresholdMs")) {
    const rawThreshold = options.idleGapThresholdMs;
    if (rawThreshold !== undefined) {
      idleGapThresholdMs = validateFiniteNumberValue(rawThreshold, "options.idleGapThresholdMs", {
        nonNegative: true,
      });
    }
  }

  let maxOverlaps = null;
  if (Object.hasOwn(options, "maxOverlaps")) {
    const rawMaxOverlaps = options.maxOverlaps;
    if (rawMaxOverlaps !== undefined && rawMaxOverlaps !== null) {
      maxOverlaps = validateFiniteNumberValue(rawMaxOverlaps, "options.maxOverlaps", {
        nonNegative: true,
        safeInteger: true,
      });
    }
  }

  return Object.freeze({
    idleGapThresholdMs,
    maxOverlaps,
  });
}

function validateAndNormalizeEvent(event, index) {
  const label = index === undefined ? "event" : `events[${index}]`;
  assertPlainObject(event, label);

  const id = readOwnString(event, "id", label);
  const sessionId = readOwnString(event, "sessionId", label);
  const type = readOwnString(event, "type", label);
  const at = readOwnFiniteNumber(event, "at", label);
  const durationMs = readOwnFiniteNumber(event, "durationMs", label, { nonNegative: true });
  const endAt = assertFiniteResult(at + durationMs, `${label} endAt`);

  return Object.freeze({
    id,
    sessionId,
    type,
    at,
    durationMs,
    endAt,
  });
}

/**
 * Validates an event `{ id, sessionId, type, at, durationMs }` and returns a
 * frozen normalized snapshot with computed `endAt`.
 */
export function normalizeEvent(event) {
  return validateAndNormalizeEvent(event);
}

function compareIndexedEvents(a, b) {
  if (a.event.at !== b.event.at) {
    return a.event.at < b.event.at ? -1 : 1;
  }
  if (a.event.endAt !== b.event.endAt) {
    return a.event.endAt < b.event.endAt ? -1 : 1;
  }
  const typeCmp = compareCodeUnit(a.event.type, b.event.type);
  if (typeCmp !== 0) {
    return typeCmp;
  }
  const idCmp = compareCodeUnit(a.event.id, b.event.id);
  if (idCmp !== 0) {
    return idCmp;
  }
  return a.inputIndex - b.inputIndex;
}

function sortIndexedEventsInPlace(indexedEvents) {
  let alreadySorted = true;
  for (let i = 1; i < indexedEvents.length; i += 1) {
    if (compareIndexedEvents(indexedEvents[i - 1], indexedEvents[i]) > 0) {
      alreadySorted = false;
      break;
    }
  }
  if (!alreadySorted) {
    indexedEvents.sort(compareIndexedEvents);
  }
  return indexedEvents;
}

function computeMergedActiveDuration(orderedEvents) {
  let total = 0;
  let currentStart = orderedEvents[0].at;
  let currentEnd = orderedEvents[0].endAt;

  for (let i = 1; i < orderedEvents.length; i += 1) {
    const ev = orderedEvents[i];
    if (ev.at <= currentEnd) {
      if (ev.endAt > currentEnd) {
        currentEnd = ev.endAt;
      }
    } else {
      const span = assertFiniteResult(currentEnd - currentStart, "type activeInterval durationMs");
      total = assertFiniteResult(total + span, "type activeDurationMs");
      currentStart = ev.at;
      currentEnd = ev.endAt;
    }
  }

  const finalSpan = assertFiniteResult(currentEnd - currentStart, "type activeInterval durationMs");
  return assertFiniteResult(total + finalSpan, "type activeDurationMs");
}

function computeMaxConcurrency(orderedEvents) {
  if (orderedEvents.length === 0) {
    return 0;
  }

  let positiveCount = 0;
  for (let i = 0; i < orderedEvents.length; i += 1) {
    if (orderedEvents[i].endAt > orderedEvents[i].at) {
      positiveCount += 1;
    }
  }

  if (positiveCount === 0) {
    return 1;
  }

  const starts = new Float64Array(positiveCount);
  const ends = new Float64Array(positiveCount);
  let idx = 0;
  let endsSorted = true;
  let prevEnd = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < orderedEvents.length; i += 1) {
    const ev = orderedEvents[i];
    if (ev.endAt > ev.at) {
      starts[idx] = ev.at;
      ends[idx] = ev.endAt;
      if (ev.endAt < prevEnd) {
        endsSorted = false;
      }
      prevEnd = ev.endAt;
      idx += 1;
    }
  }

  if (!endsSorted) {
    ends.sort();
  }

  let i = 0;
  let j = 0;
  let current = 0;
  let peak = 1;

  // Starts are already sorted; process end points before start points on ties.
  while (i < positiveCount && j < positiveCount) {
    if (starts[i] < ends[j]) {
      current += 1;
      if (current > peak) {
        peak = current;
      }
      i += 1;
    } else {
      current -= 1;
      j += 1;
    }
  }

  return peak;
}

function buildSessionTypeAggregates(orderedEvents, totalEventDurationMs) {
  const grouped = new Map();

  for (const ev of orderedEvents) {
    let list = grouped.get(ev.type);
    if (list === undefined) {
      list = [];
      grouped.set(ev.type, list);
    }
    list.push(ev);
  }

  const sortedTypes = Array.from(grouped.keys());
  if (sortedTypes.length > 1) {
    sortedTypes.sort(compareCodeUnit);
  }

  const typeSummaries = [];
  const entries = [];
  const eventCount = orderedEvents.length;

  for (const type of sortedTypes) {
    const list = grouped.get(type);
    let totalDurationMs = 0;
    let minDurationMs = list[0].durationMs;
    let maxDurationMs = list[0].durationMs;
    const firstAt = list[0].at;
    let lastEndAt = list[0].endAt;

    for (const ev of list) {
      totalDurationMs = assertFiniteResult(totalDurationMs + ev.durationMs, `type "${type}" totalDurationMs`);
      if (ev.durationMs < minDurationMs) {
        minDurationMs = ev.durationMs;
      }
      if (ev.durationMs > maxDurationMs) {
        maxDurationMs = ev.durationMs;
      }
      if (ev.endAt > lastEndAt) {
        lastEndAt = ev.endAt;
      }
    }

    const activeDurationMs = computeMergedActiveDuration(list);
    const averageDurationMs = assertFiniteResult(totalDurationMs / list.length, `type "${type}" averageDurationMs`);
    const shareOfEventCount = clampUnitRatio(list.length / eventCount, `type "${type}" shareOfEventCount`);
    const shareOfDuration =
      totalEventDurationMs > 0
        ? clampUnitRatio(totalDurationMs / totalEventDurationMs, `type "${type}" shareOfDuration`)
        : 0;

    const aggregate = Object.freeze({
      type,
      count: list.length,
      totalDurationMs,
      activeDurationMs,
      minDurationMs,
      maxDurationMs,
      averageDurationMs,
      firstAt,
      lastEndAt,
      shareOfEventCount,
      shareOfDuration,
    });

    typeSummaries.push(aggregate);
    entries.push([type, aggregate]);
  }

  return {
    typeSummaries: Object.freeze(typeSummaries),
    byType: createSafeRecord(entries),
  };
}

function bitAdd(tree, size, index, delta) {
  let i = index;
  while (i <= size) {
    tree[i] += delta;
    i += i & -i;
  }
}

function bitQuery(tree, index) {
  let sum = 0;
  let i = index;
  while (i > 0) {
    sum += tree[i];
    i -= i & -i;
  }
  return sum;
}

function lowerBound1Based(sortedArr, len, target) {
  let lo = 0;
  let hi = len;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedArr[mid] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo + 1;
}

function upperBoundCount(sortedArr, len, target) {
  let lo = 0;
  let hi = len;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedArr[mid] <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function computeOverlapTotalsFast(orderedEvents, startedAt, spanMs) {
  let positiveCount = 0;
  for (let i = 0; i < orderedEvents.length; i += 1) {
    if (orderedEvents[i].endAt > orderedEvents[i].at) {
      positiveCount += 1;
    }
  }
  if (positiveCount <= 1) {
    return { overlapCount: 0, totalOverlapMs: 0 };
  }
  if (!(spanMs * positiveCount <= Number.MAX_SAFE_INTEGER)) {
    return null;
  }

  const rawEnds = new Float64Array(positiveCount);
  let writeIdx = 0;
  for (let i = 0; i < orderedEvents.length; i += 1) {
    const ev = orderedEvents[i];
    if (ev.endAt > ev.at) {
      rawEnds[writeIdx] = ev.endAt - startedAt;
      writeIdx += 1;
    }
  }
  rawEnds.sort();

  const uniqueEnds = new Float64Array(positiveCount);
  let uniqueLen = 0;
  for (let i = 0; i < positiveCount; i += 1) {
    if (i === 0 || rawEnds[i] !== rawEnds[i - 1]) {
      uniqueEnds[uniqueLen] = rawEnds[i];
      uniqueLen += 1;
    }
  }

  const bitCount = new Float64Array(uniqueLen + 1);
  const bitEndSum = new Float64Array(uniqueLen + 1);
  let insertedCount = 0;
  let overlapCount = 0;
  let totalOverlapMs = 0;

  for (let i = 0; i < orderedEvents.length; i += 1) {
    const ev = orderedEvents[i];
    if (ev.endAt <= ev.at) {
      continue;
    }

    const relAt = ev.at - startedAt;
    const relEnd = ev.endAt - startedAt;
    const endRank = lowerBound1Based(uniqueEnds, uniqueLen, relEnd);
    const expiredRank = upperBoundCount(uniqueEnds, uniqueLen, relAt);
    const prefixBeforeEndCount = bitQuery(bitCount, endRank - 1);

    let c1 = 0;
    let overlapPart1 = 0;
    if (expiredRank < endRank - 1) {
      const expiredCount = bitQuery(bitCount, expiredRank);
      c1 = prefixBeforeEndCount - expiredCount;
      if (c1 > 0) {
        const s1 = bitQuery(bitEndSum, endRank - 1) - bitQuery(bitEndSum, expiredRank);
        overlapPart1 = assertFiniteResult(s1 - c1 * relAt, "session totalOverlapMs");
      }
    }

    const c2 = insertedCount - prefixBeforeEndCount;
    const overlapPart2 =
      c2 > 0 ? assertFiniteResult(c2 * (relEnd - relAt), "session totalOverlapMs") : 0;

    overlapCount += c1 + c2;
    totalOverlapMs = assertFiniteResult(
      totalOverlapMs + overlapPart1 + overlapPart2,
      "session totalOverlapMs",
    );

    bitAdd(bitCount, uniqueLen, endRank, 1);
    bitAdd(bitEndSum, uniqueLen, endRank, relEnd);
    insertedCount += 1;
  }

  return { overlapCount, totalOverlapMs };
}

function buildSingleSessionReport(sessionId, indexedEvents, resolvedOptions) {
  const { idleGapThresholdMs, maxOverlaps } = resolvedOptions;
  sortIndexedEventsInPlace(indexedEvents);

  const eventCount = indexedEvents.length;
  const events = new Array(eventCount);
  for (let i = 0; i < eventCount; i += 1) {
    events[i] = indexedEvents[i].event;
  }

  const startedAt = events[0].at;
  let endedAt = events[0].endAt;
  let totalEventDurationMs = 0;

  for (let i = 0; i < eventCount; i += 1) {
    const ev = events[i];
    if (ev.endAt > endedAt) {
      endedAt = ev.endAt;
    }
    totalEventDurationMs = assertFiniteResult(totalEventDurationMs + ev.durationMs, "session totalEventDurationMs");
  }

  const spanMs = assertFiniteResult(endedAt - startedAt, "session spanMs");

  // Compute merged active intervals and idle gaps using the high-water mark.
  const activeIntervals = [];
  const gaps = [];
  const longIdleGaps = [];

  let intervalStart = events[0].at;
  let intervalEnd = events[0].endAt;
  let frontierEventId = events[0].id;
  let activeMs = 0;
  let idleMs = 0;

  for (let i = 1; i < eventCount; i += 1) {
    const ev = events[i];
    if (ev.at > intervalEnd) {
      const intervalDurationMs = assertFiniteResult(intervalEnd - intervalStart, "activeInterval durationMs");
      activeIntervals.push(
        Object.freeze({
          startAt: intervalStart,
          endAt: intervalEnd,
          durationMs: intervalDurationMs,
        }),
      );
      activeMs = assertFiniteResult(activeMs + intervalDurationMs, "session activeMs");

      const gapDurationMs = assertFiniteResult(ev.at - intervalEnd, "gap durationMs");
      const isLongIdle = gapDurationMs > idleGapThresholdMs;
      const gap = Object.freeze({
        fromEventId: frontierEventId,
        toEventId: ev.id,
        startAt: intervalEnd,
        endAt: ev.at,
        durationMs: gapDurationMs,
        isLongIdle,
      });
      gaps.push(gap);
      if (isLongIdle) {
        longIdleGaps.push(gap);
      }
      idleMs = assertFiniteResult(idleMs + gapDurationMs, "session idleMs");

      intervalStart = ev.at;
      intervalEnd = ev.endAt;
      frontierEventId = ev.id;
    } else if (ev.endAt >= intervalEnd) {
      intervalEnd = ev.endAt;
      frontierEventId = ev.id;
    }
  }

  const finalIntervalDurationMs = assertFiniteResult(intervalEnd - intervalStart, "activeInterval durationMs");
  activeIntervals.push(
    Object.freeze({
      startAt: intervalStart,
      endAt: intervalEnd,
      durationMs: finalIntervalDurationMs,
    }),
  );
  activeMs = assertFiniteResult(activeMs + finalIntervalDurationMs, "session activeMs");

  // Sweep active events to compute pairwise positive-duration overlaps deterministically.
  const overlaps = [];
  let overlapCount = 0;
  let totalOverlapMs = 0;

  const fastTotals =
    maxOverlaps === 0 ? computeOverlapTotalsFast(events, startedAt, spanMs) : null;

  if (fastTotals !== null) {
    overlapCount = fastTotals.overlapCount;
    totalOverlapMs = fastTotals.totalOverlapMs;
  } else {
    const activeSet = [];

    for (let i = 0; i < eventCount; i += 1) {
      const ev = events[i];
      if (ev.endAt <= ev.at) {
        continue;
      }

      let writeIdx = 0;
      const evAt = ev.at;
      const evEndAt = ev.endAt;
      const evId = ev.id;

      for (let j = 0; j < activeSet.length; j += 1) {
        const prev = activeSet[j];
        if (prev.endAt > evAt) {
          if (writeIdx !== j) {
            activeSet[writeIdx] = prev;
          }
          writeIdx += 1;

          const overlapEnd = prev.endAt < evEndAt ? prev.endAt : evEndAt;
          const overlapDurationMs = assertFiniteResult(overlapEnd - evAt, "overlap durationMs");
          if (overlapDurationMs > 0) {
            overlapCount += 1;
            totalOverlapMs = assertFiniteResult(totalOverlapMs + overlapDurationMs, "session totalOverlapMs");
            if (maxOverlaps === null || overlaps.length < maxOverlaps) {
              overlaps.push(
                Object.freeze({
                  firstEventId: prev.id,
                  secondEventId: evId,
                  startAt: evAt,
                  endAt: overlapEnd,
                  durationMs: overlapDurationMs,
                }),
              );
            }
          }
        }
      }
      activeSet.length = writeIdx;
      activeSet.push(ev);
    }
  }

  const activeRatio = spanMs > 0 ? clampUnitRatio(activeMs / spanMs, "session activeRatio") : 0;
  const redundantOverlapMs = assertFiniteResult(
    Math.max(0, totalEventDurationMs - activeMs),
    "session redundantOverlapMs",
  );
  const maxConcurrency = computeMaxConcurrency(events);
  const { byType, typeSummaries } = buildSessionTypeAggregates(events, totalEventDurationMs);

  return Object.freeze({
    sessionId,
    eventCount,
    startedAt,
    endedAt,
    spanMs,
    activeMs,
    idleMs,
    activeRatio,
    totalEventDurationMs,
    totalOverlapMs,
    redundantOverlapMs,
    maxConcurrency,
    gapCount: gaps.length,
    longIdleGapCount: longIdleGaps.length,
    hasLongIdleGap: longIdleGaps.length > 0,
    overlapCount,
    events: Object.freeze(events),
    activeIntervals: Object.freeze(activeIntervals),
    gaps: Object.freeze(gaps),
    longIdleGaps: Object.freeze(longIdleGaps),
    overlaps: Object.freeze(overlaps),
    byType,
    typeSummaries,
  });
}

function buildGlobalTypeAggregates(sessions, totalEventCount, totalEventDurationMs) {
  const globalMap = new Map();

  for (const session of sessions) {
    for (const agg of session.typeSummaries) {
      const existing = globalMap.get(agg.type);
      if (existing === undefined) {
        globalMap.set(agg.type, {
          type: agg.type,
          sessionCount: 1,
          count: agg.count,
          totalDurationMs: agg.totalDurationMs,
          activeDurationMs: agg.activeDurationMs,
          minDurationMs: agg.minDurationMs,
          maxDurationMs: agg.maxDurationMs,
          firstAt: agg.firstAt,
          lastEndAt: agg.lastEndAt,
        });
      } else {
        existing.sessionCount += 1;
        existing.count += agg.count;
        existing.totalDurationMs = assertFiniteResult(
          existing.totalDurationMs + agg.totalDurationMs,
          `global type "${agg.type}" totalDurationMs`,
        );
        existing.activeDurationMs = assertFiniteResult(
          existing.activeDurationMs + agg.activeDurationMs,
          `global type "${agg.type}" activeDurationMs`,
        );
        if (agg.minDurationMs < existing.minDurationMs) {
          existing.minDurationMs = agg.minDurationMs;
        }
        if (agg.maxDurationMs > existing.maxDurationMs) {
          existing.maxDurationMs = agg.maxDurationMs;
        }
        if (agg.firstAt < existing.firstAt) {
          existing.firstAt = agg.firstAt;
        }
        if (agg.lastEndAt > existing.lastEndAt) {
          existing.lastEndAt = agg.lastEndAt;
        }
      }
    }
  }

  const sortedTypes = Array.from(globalMap.keys());
  if (sortedTypes.length > 1) {
    sortedTypes.sort(compareCodeUnit);
  }

  const typeSummaries = [];
  const entries = [];

  for (const type of sortedTypes) {
    const acc = globalMap.get(type);
    const averageDurationMs = assertFiniteResult(acc.totalDurationMs / acc.count, `global type "${type}" averageDurationMs`);
    const shareOfEventCount =
      totalEventCount > 0 ? clampUnitRatio(acc.count / totalEventCount, `global type "${type}" shareOfEventCount`) : 0;
    const shareOfDuration =
      totalEventDurationMs > 0
        ? clampUnitRatio(acc.totalDurationMs / totalEventDurationMs, `global type "${type}" shareOfDuration`)
        : 0;

    const aggregate = Object.freeze({
      type: acc.type,
      sessionCount: acc.sessionCount,
      count: acc.count,
      totalDurationMs: acc.totalDurationMs,
      activeDurationMs: acc.activeDurationMs,
      minDurationMs: acc.minDurationMs,
      maxDurationMs: acc.maxDurationMs,
      averageDurationMs,
      firstAt: acc.firstAt,
      lastEndAt: acc.lastEndAt,
      shareOfEventCount,
      shareOfDuration,
    });

    typeSummaries.push(aggregate);
    entries.push([type, aggregate]);
  }

  return {
    typeSummaries: Object.freeze(typeSummaries),
    byType: createSafeRecord(entries),
  };
}

function buildFromNormalizedEvents(normalizedEvents, resolvedOptions) {
  const groupedBySession = new Map();

  for (let i = 0; i < normalizedEvents.length; i += 1) {
    const normalized = normalizedEvents[i];
    let bucket = groupedBySession.get(normalized.sessionId);
    if (bucket === undefined) {
      bucket = [];
      groupedBySession.set(normalized.sessionId, bucket);
    }
    bucket.push({ event: normalized, inputIndex: i });
  }

  const sortedSessionIds = Array.from(groupedBySession.keys());
  if (sortedSessionIds.length > 1) {
    sortedSessionIds.sort(compareCodeUnit);
  }

  const sessions = [];
  const sessionEntries = [];

  let totalSpanMs = 0;
  let totalActiveMs = 0;
  let totalIdleMs = 0;
  let totalEventDurationMs = 0;
  let gapCount = 0;
  let longIdleGapCount = 0;
  let overlapCount = 0;
  let sessionsWithLongIdleGapCount = 0;

  for (const sessionId of sortedSessionIds) {
    const report = buildSingleSessionReport(
      sessionId,
      groupedBySession.get(sessionId),
      resolvedOptions,
    );
    sessions.push(report);
    sessionEntries.push([sessionId, report]);

    totalSpanMs = assertFiniteResult(totalSpanMs + report.spanMs, "summary totalSpanMs");
    totalActiveMs = assertFiniteResult(totalActiveMs + report.activeMs, "summary totalActiveMs");
    totalIdleMs = assertFiniteResult(totalIdleMs + report.idleMs, "summary totalIdleMs");
    totalEventDurationMs = assertFiniteResult(
      totalEventDurationMs + report.totalEventDurationMs,
      "summary totalEventDurationMs",
    );
    gapCount += report.gapCount;
    longIdleGapCount += report.longIdleGapCount;
    overlapCount += report.overlapCount;
    if (report.hasLongIdleGap) {
      sessionsWithLongIdleGapCount += 1;
    }
  }

  const frozenSessions = Object.freeze(sessions);
  const { byType, typeSummaries } = buildGlobalTypeAggregates(
    frozenSessions,
    normalizedEvents.length,
    totalEventDurationMs,
  );

  const summary = Object.freeze({
    sessionCount: frozenSessions.length,
    eventCount: normalizedEvents.length,
    totalSpanMs,
    totalActiveMs,
    totalIdleMs,
    totalEventDurationMs,
    gapCount,
    longIdleGapCount,
    overlapCount,
    sessionsWithLongIdleGapCount,
    byType,
    typeSummaries,
  });

  return Object.freeze({
    options: resolvedOptions,
    summary,
    sessions: frozenSessions,
    sessionsById: createSafeRecord(sessionEntries),
  });
}

/**
 * Builds deterministic, deeply frozen per-session timeline reports from an array
 * of events `{ id, sessionId, type, at, durationMs }`.
 */
export function buildSessionTimelines(events, options = undefined) {
  if (!Array.isArray(events)) {
    throw new TypeError("events must be an array");
  }

  const resolvedOptions = resolveOptions(options);
  const normalizedEvents = new Array(events.length);
  for (let i = 0; i < events.length; i += 1) {
    normalizedEvents[i] = validateAndNormalizeEvent(events[i], i);
  }

  return buildFromNormalizedEvents(normalizedEvents, resolvedOptions);
}

/**
 * Convenience helper that builds a single frozen session timeline report.
 * Requires a non-empty events array where all events share the same `sessionId`.
 */
export function buildSessionTimeline(events, options = undefined) {
  const report = buildSessionTimelines(events, options);
  if (report.sessions.length === 0) {
    throw new RangeError("events must contain at least one event for buildSessionTimeline");
  }
  if (report.sessions.length > 1) {
    throw new RangeError(
      `buildSessionTimeline expects events from a single session, received ${report.sessions.length} sessions`,
    );
  }
  return report.sessions[0];
}

function resolveWindow(window) {
  assertPlainObject(window, "window");
  const startAt = readOwnFiniteNumber(window, "startAt", "window");
  const endAt = readOwnFiniteNumber(window, "endAt", "window");
  if (startAt > endAt) {
    throw new RangeError("window.startAt must be less than or equal to window.endAt");
  }
  assertFiniteResult(endAt - startAt, "window spanMs");

  let mode = "clip";
  if (Object.hasOwn(window, "mode")) {
    const rawMode = window.mode;
    if (rawMode !== undefined) {
      if (typeof rawMode !== "string") {
        throw new TypeError("window.mode must be a string");
      }
      if (!VALID_SLICE_MODES.has(rawMode)) {
        throw new RangeError(`window.mode must be one of "clip", "intersect", or "contained"`);
      }
      mode = rawMode;
    }
  }

  return Object.freeze({
    startAt,
    endAt,
    mode,
  });
}

/**
 * Filters or clips events to a finite time window `{ startAt, endAt, mode? }`
 * (`"clip"` | `"intersect"` | `"contained"`) and returns a deeply frozen
 * timeline report for the sliced window.
 */
export function sliceSessionTimelines(events, window, options = undefined) {
  if (!Array.isArray(events)) {
    throw new TypeError("events must be an array");
  }
  const resolvedWindow = resolveWindow(window);
  const resolvedOptions = resolveOptions(options);

  const { startAt, endAt, mode } = resolvedWindow;
  const slicedEvents = [];

  for (let i = 0; i < events.length; i += 1) {
    const ev = validateAndNormalizeEvent(events[i], i);

    if (mode === "contained") {
      if (ev.at >= startAt && ev.endAt <= endAt) {
        slicedEvents.push(ev);
      }
      continue;
    }

    const overlapsWindow =
      ev.durationMs === 0
        ? ev.at >= startAt && ev.at <= endAt
        : ev.at < endAt && ev.endAt > startAt;

    if (!overlapsWindow) {
      continue;
    }

    if (mode === "intersect") {
      slicedEvents.push(ev);
      continue;
    }

    const clippedAt = ev.at < startAt ? startAt : ev.at;
    const clippedEndAt = ev.endAt > endAt ? endAt : ev.endAt;
    const clippedDurationMs = assertFiniteResult(clippedEndAt - clippedAt, "clipped event durationMs");
    slicedEvents.push(
      Object.freeze({
        id: ev.id,
        sessionId: ev.sessionId,
        type: ev.type,
        at: clippedAt,
        durationMs: clippedDurationMs,
        endAt: clippedEndAt,
      }),
    );
  }

  const report = buildFromNormalizedEvents(slicedEvents, resolvedOptions);

  return Object.freeze({
    options: report.options,
    window: resolvedWindow,
    summary: report.summary,
    sessions: report.sessions,
    sessionsById: report.sessionsById,
  });
}

/**
 * Deterministically merges multiple multi-session or single-session timeline
 * reports into one unified, freshly recomputed frozen timeline report.
 */
export function mergeSessionTimelines(reports, options = undefined) {
  if (!Array.isArray(reports)) {
    throw new TypeError("reports must be an array");
  }
  const resolvedOptions = resolveOptions(options);

  const collectedEvents = [];

  for (let i = 0; i < reports.length; i += 1) {
    const entry = reports[i];
    const label = `reports[${i}]`;
    assertPlainObject(entry, label);

    if (Object.hasOwn(entry, "sessions")) {
      const entrySessions = entry.sessions;
      if (!Array.isArray(entrySessions)) {
        throw new TypeError(`${label}.sessions must be an array`);
      }
      for (let j = 0; j < entrySessions.length; j += 1) {
        const session = entrySessions[j];
        const sessionLabel = `${label}.sessions[${j}]`;
        assertPlainObject(session, sessionLabel);
        const expectedSessionId = readOwnString(session, "sessionId", sessionLabel);
        if (!Object.hasOwn(session, "events")) {
          throw new TypeError(`${sessionLabel}.events must be an own array`);
        }
        const sessionEvents = session.events;
        if (!Array.isArray(sessionEvents)) {
          throw new TypeError(`${sessionLabel}.events must be an own array`);
        }
        for (let k = 0; k < sessionEvents.length; k += 1) {
          const normalized = validateAndNormalizeEvent(sessionEvents[k], k);
          if (normalized.sessionId !== expectedSessionId) {
            throw new RangeError(
              `${sessionLabel}.events[${k}].sessionId "${normalized.sessionId}" does not match session "${expectedSessionId}"`,
            );
          }
          collectedEvents.push(normalized);
        }
      }
    } else if (Object.hasOwn(entry, "events") && Object.hasOwn(entry, "sessionId")) {
      const expectedSessionId = readOwnString(entry, "sessionId", label);
      const entryEvents = entry.events;
      if (!Array.isArray(entryEvents)) {
        throw new TypeError(`${label}.events must be an array`);
      }
      for (let k = 0; k < entryEvents.length; k += 1) {
        const normalized = validateAndNormalizeEvent(entryEvents[k], k);
        if (normalized.sessionId !== expectedSessionId) {
          throw new RangeError(
            `${label}.events[${k}].sessionId "${normalized.sessionId}" does not match session "${expectedSessionId}"`,
          );
        }
        collectedEvents.push(normalized);
      }
    } else {
      throw new TypeError(`${label} must be a session timeline report or multi-session timeline report`);
    }
  }

  return buildFromNormalizedEvents(collectedEvents, resolvedOptions);
}

function validateReportForCompare(report, label) {
  assertPlainObject(report, label);
  if (!Object.hasOwn(report, "summary")) {
    throw new TypeError(`${label}.summary is required as an own property`);
  }
  const rawSummary = report.summary;
  assertPlainObject(rawSummary, `${label}.summary`);

  const summary = {
    sessionCount: readOwnFiniteNumber(rawSummary, "sessionCount", `${label}.summary`, {
      nonNegative: true,
      safeInteger: true,
    }),
    eventCount: readOwnFiniteNumber(rawSummary, "eventCount", `${label}.summary`, {
      nonNegative: true,
      safeInteger: true,
    }),
    totalSpanMs: readOwnFiniteNumber(rawSummary, "totalSpanMs", `${label}.summary`, { nonNegative: true }),
    totalActiveMs: readOwnFiniteNumber(rawSummary, "totalActiveMs", `${label}.summary`, { nonNegative: true }),
    totalIdleMs: readOwnFiniteNumber(rawSummary, "totalIdleMs", `${label}.summary`, { nonNegative: true }),
    gapCount: readOwnFiniteNumber(rawSummary, "gapCount", `${label}.summary`, {
      nonNegative: true,
      safeInteger: true,
    }),
    longIdleGapCount: readOwnFiniteNumber(rawSummary, "longIdleGapCount", `${label}.summary`, {
      nonNegative: true,
      safeInteger: true,
    }),
    overlapCount: readOwnFiniteNumber(rawSummary, "overlapCount", `${label}.summary`, {
      nonNegative: true,
      safeInteger: true,
    }),
    sessionsWithLongIdleGapCount: readOwnFiniteNumber(
      rawSummary,
      "sessionsWithLongIdleGapCount",
      `${label}.summary`,
      { nonNegative: true, safeInteger: true },
    ),
  };

  if (!Object.hasOwn(report, "sessions")) {
    throw new TypeError(`${label}.sessions must be an own array`);
  }
  const rawSessions = report.sessions;
  if (!Array.isArray(rawSessions)) {
    throw new TypeError(`${label}.sessions must be an own array`);
  }

  const sessionMap = new Map();
  for (let i = 0; i < rawSessions.length; i += 1) {
    const raw = rawSessions[i];
    const sLabel = `${label}.sessions[${i}]`;
    assertPlainObject(raw, sLabel);
    const sessionId = readOwnString(raw, "sessionId", sLabel);
    if (sessionMap.has(sessionId)) {
      throw new RangeError(`${label}.sessions contains duplicate sessionId "${sessionId}"`);
    }
    if (!Object.hasOwn(raw, "events")) {
      throw new TypeError(`${sLabel}.events must be an own array`);
    }
    const rawEvents = raw.events;
    if (!Array.isArray(rawEvents)) {
      throw new TypeError(`${sLabel}.events must be an own array`);
    }

    const normalizedEvents = new Array(rawEvents.length);
    for (let j = 0; j < rawEvents.length; j += 1) {
      const ev = validateAndNormalizeEvent(rawEvents[j], j);
      if (ev.sessionId !== sessionId) {
        throw new RangeError(
          `${sLabel}.events[${j}].sessionId "${ev.sessionId}" does not match session "${sessionId}"`,
        );
      }
      normalizedEvents[j] = ev;
    }

    const startedAt = readOwnFiniteNumber(raw, "startedAt", sLabel);
    const endedAt = readOwnFiniteNumber(raw, "endedAt", sLabel);
    if (startedAt > endedAt) {
      throw new RangeError(`${sLabel}.startedAt must be less than or equal to endedAt`);
    }

    const activeRatio = readOwnFiniteNumber(raw, "activeRatio", sLabel, { nonNegative: true });
    if (activeRatio > 1) {
      throw new RangeError(`${sLabel}.activeRatio must be less than or equal to 1`);
    }

    sessionMap.set(sessionId, {
      sessionId,
      eventCount: readOwnFiniteNumber(raw, "eventCount", sLabel, { nonNegative: true, safeInteger: true }),
      startedAt,
      endedAt,
      spanMs: readOwnFiniteNumber(raw, "spanMs", sLabel, { nonNegative: true }),
      activeMs: readOwnFiniteNumber(raw, "activeMs", sLabel, { nonNegative: true }),
      idleMs: readOwnFiniteNumber(raw, "idleMs", sLabel, { nonNegative: true }),
      activeRatio,
      gapCount: readOwnFiniteNumber(raw, "gapCount", sLabel, { nonNegative: true, safeInteger: true }),
      longIdleGapCount: readOwnFiniteNumber(raw, "longIdleGapCount", sLabel, {
        nonNegative: true,
        safeInteger: true,
      }),
      overlapCount: readOwnFiniteNumber(raw, "overlapCount", sLabel, { nonNegative: true, safeInteger: true }),
      maxConcurrency: readOwnFiniteNumber(raw, "maxConcurrency", sLabel, { nonNegative: true, safeInteger: true }),
      events: normalizedEvents,
    });
  }

  return { summary, sessionMap };
}

function areComparedSessionsEqual(base, cand) {
  if (
    base.eventCount !== cand.eventCount ||
    base.startedAt !== cand.startedAt ||
    base.endedAt !== cand.endedAt ||
    base.spanMs !== cand.spanMs ||
    base.activeMs !== cand.activeMs ||
    base.idleMs !== cand.idleMs ||
    base.activeRatio !== cand.activeRatio ||
    base.gapCount !== cand.gapCount ||
    base.longIdleGapCount !== cand.longIdleGapCount ||
    base.overlapCount !== cand.overlapCount ||
    base.maxConcurrency !== cand.maxConcurrency ||
    base.events.length !== cand.events.length
  ) {
    return false;
  }

  for (let i = 0; i < base.events.length; i += 1) {
    const a = base.events[i];
    const b = cand.events[i];
    if (
      a.id !== b.id ||
      a.type !== b.type ||
      a.at !== b.at ||
      a.durationMs !== b.durationMs ||
      a.endAt !== b.endAt
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Compares two multi-session timeline reports and returns a deeply frozen,
 * prototype-safe deterministic diff across summary and per-session metrics.
 */
export function compareSessionTimelines(baselineReport, candidateReport) {
  const baseline = validateReportForCompare(baselineReport, "baselineReport");
  const candidate = validateReportForCompare(candidateReport, "candidateReport");

  const summaryDelta = Object.freeze({
    sessionCountDelta: assertFiniteResult(
      candidate.summary.sessionCount - baseline.summary.sessionCount,
      "summaryDelta.sessionCountDelta",
    ),
    eventCountDelta: assertFiniteResult(
      candidate.summary.eventCount - baseline.summary.eventCount,
      "summaryDelta.eventCountDelta",
    ),
    totalSpanMsDelta: assertFiniteResult(
      candidate.summary.totalSpanMs - baseline.summary.totalSpanMs,
      "summaryDelta.totalSpanMsDelta",
    ),
    totalActiveMsDelta: assertFiniteResult(
      candidate.summary.totalActiveMs - baseline.summary.totalActiveMs,
      "summaryDelta.totalActiveMsDelta",
    ),
    totalIdleMsDelta: assertFiniteResult(
      candidate.summary.totalIdleMs - baseline.summary.totalIdleMs,
      "summaryDelta.totalIdleMsDelta",
    ),
    gapCountDelta: assertFiniteResult(
      candidate.summary.gapCount - baseline.summary.gapCount,
      "summaryDelta.gapCountDelta",
    ),
    longIdleGapCountDelta: assertFiniteResult(
      candidate.summary.longIdleGapCount - baseline.summary.longIdleGapCount,
      "summaryDelta.longIdleGapCountDelta",
    ),
    overlapCountDelta: assertFiniteResult(
      candidate.summary.overlapCount - baseline.summary.overlapCount,
      "summaryDelta.overlapCountDelta",
    ),
    sessionsWithLongIdleGapCountDelta: assertFiniteResult(
      candidate.summary.sessionsWithLongIdleGapCount - baseline.summary.sessionsWithLongIdleGapCount,
      "summaryDelta.sessionsWithLongIdleGapCountDelta",
    ),
  });

  const allSessionIds = new Set([...baseline.sessionMap.keys(), ...candidate.sessionMap.keys()]);
  const sortedSessionIds = Array.from(allSessionIds).sort(compareCodeUnit);

  const addedSessionIds = [];
  const removedSessionIds = [];
  const commonSessionIds = [];
  const sessionDiffs = [];
  const sessionDiffEntries = [];

  for (const sessionId of sortedSessionIds) {
    const base = baseline.sessionMap.get(sessionId);
    const cand = candidate.sessionMap.get(sessionId);

    let diff;
    if (base === undefined) {
      addedSessionIds.push(sessionId);
      diff = Object.freeze({
        sessionId,
        status: "added",
        eventCountDelta: cand.eventCount,
        spanMsDelta: cand.spanMs,
        activeMsDelta: cand.activeMs,
        idleMsDelta: cand.idleMs,
        activeRatioDelta: cand.activeRatio,
        gapCountDelta: cand.gapCount,
        longIdleGapCountDelta: cand.longIdleGapCount,
        overlapCountDelta: cand.overlapCount,
        maxConcurrencyDelta: cand.maxConcurrency,
      });
    } else if (cand === undefined) {
      removedSessionIds.push(sessionId);
      diff = Object.freeze({
        sessionId,
        status: "removed",
        eventCountDelta: normalizeZero(-base.eventCount),
        spanMsDelta: normalizeZero(-base.spanMs),
        activeMsDelta: normalizeZero(-base.activeMs),
        idleMsDelta: normalizeZero(-base.idleMs),
        activeRatioDelta: normalizeZero(-base.activeRatio),
        gapCountDelta: normalizeZero(-base.gapCount),
        longIdleGapCountDelta: normalizeZero(-base.longIdleGapCount),
        overlapCountDelta: normalizeZero(-base.overlapCount),
        maxConcurrencyDelta: normalizeZero(-base.maxConcurrency),
      });
    } else {
      commonSessionIds.push(sessionId);
      const status = areComparedSessionsEqual(base, cand) ? "unchanged" : "changed";
      diff = Object.freeze({
        sessionId,
        status,
        eventCountDelta: assertFiniteResult(cand.eventCount - base.eventCount, `session "${sessionId}" eventCountDelta`),
        spanMsDelta: assertFiniteResult(cand.spanMs - base.spanMs, `session "${sessionId}" spanMsDelta`),
        activeMsDelta: assertFiniteResult(cand.activeMs - base.activeMs, `session "${sessionId}" activeMsDelta`),
        idleMsDelta: assertFiniteResult(cand.idleMs - base.idleMs, `session "${sessionId}" idleMsDelta`),
        activeRatioDelta: assertFiniteResult(cand.activeRatio - base.activeRatio, `session "${sessionId}" activeRatioDelta`),
        gapCountDelta: assertFiniteResult(cand.gapCount - base.gapCount, `session "${sessionId}" gapCountDelta`),
        longIdleGapCountDelta: assertFiniteResult(
          cand.longIdleGapCount - base.longIdleGapCount,
          `session "${sessionId}" longIdleGapCountDelta`,
        ),
        overlapCountDelta: assertFiniteResult(
          cand.overlapCount - base.overlapCount,
          `session "${sessionId}" overlapCountDelta`,
        ),
        maxConcurrencyDelta: assertFiniteResult(
          cand.maxConcurrency - base.maxConcurrency,
          `session "${sessionId}" maxConcurrencyDelta`,
        ),
      });
    }

    sessionDiffs.push(diff);
    sessionDiffEntries.push([sessionId, diff]);
  }

  return Object.freeze({
    summaryDelta,
    addedSessionIds: Object.freeze(addedSessionIds),
    removedSessionIds: Object.freeze(removedSessionIds),
    commonSessionIds: Object.freeze(commonSessionIds),
    sessions: Object.freeze(sessionDiffs),
    sessionsById: createSafeRecord(sessionDiffEntries),
  });
}
