export const SNAPSHOT_FIELDS = Object.freeze([
  "id",
  "title",
  "topic",
  "score",
  "tags",
  "updatedAt",
]);

export const DIFF_FIELDS = Object.freeze([
  "score",
  "tags",
  "title",
  "topic",
  "updatedAt",
]);

export const DIFF_STATUSES = Object.freeze([
  "added",
  "changed",
  "removed",
  "unchanged",
]);

const EMPTY_ARRAY = Object.freeze([]);
const EMPTY_OBJECT = Object.freeze({});
const EMPTY_TAG_CHANGES = Object.freeze({
  added: EMPTY_ARRAY,
  removed: EMPTY_ARRAY,
});

const VALID_STATUS_SET = new Set(DIFF_STATUSES);
const VALID_DIFF_FIELD_SET = new Set(DIFF_FIELDS);

// Tracks module-constructed frozen snapshots and diff entries so internal
// composition APIs avoid redundant cloning while rejecting mutable external refs.
const TRUSTED_SNAPSHOTS = new WeakSet();
const TRUSTED_ENTRIES = new WeakSet();

function compareStrings(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function normalizeZero(value) {
  return value === 0 ? 0 : value;
}

function assertFiniteNumber(value, label) {
  if (typeof value !== "number") {
    throw new TypeError(`${label} must be a finite number`);
  }
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return normalizeZero(value);
}

function computeFiniteDelta(before, after, label) {
  const delta = after - before;
  if (!Number.isFinite(delta)) {
    throw new RangeError(`${label} delta overflowed to a non-finite number`);
  }
  return normalizeZero(delta);
}

function addFinite(left, right, label) {
  const total = left + right;
  if (!Number.isFinite(total)) {
    throw new RangeError(`${label} overflowed to a non-finite number`);
  }
  return normalizeZero(total);
}

function sumFiniteBalanced(values, label) {
  const positives = [];
  const negatives = [];
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v > 0) {
      positives.push(v);
    } else if (v < 0) {
      negatives.push(v);
    }
  }

  let p = 0;
  let n = 0;
  let total = 0;

  while (p < positives.length && n < negatives.length) {
    if (total >= 0) {
      total = addFinite(total, negatives[n], label);
      n += 1;
    } else {
      total = addFinite(total, positives[p], label);
      p += 1;
    }
  }
  while (p < positives.length) {
    total = addFinite(total, positives[p], label);
    p += 1;
  }
  while (n < negatives.length) {
    total = addFinite(total, negatives[n], label);
    n += 1;
  }

  return normalizeZero(total);
}

function readOwn(target, key) {
  return Object.hasOwn(target, key) ? target[key] : undefined;
}

const REGEXP_SOURCE_GET = Object.getOwnPropertyDescriptor(RegExp.prototype, "source")?.get;
const ARRAY_BUFFER_BYTE_LENGTH_GET = Object.getOwnPropertyDescriptor(
  ArrayBuffer.prototype,
  "byteLength"
)?.get;
const SHARED_ARRAY_BUFFER_BYTE_LENGTH_GET =
  typeof SharedArrayBuffer === "function"
    ? Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, "byteLength")?.get
    : undefined;

function hasSlot(fn, target) {
  if (typeof fn !== "function") {
    return false;
  }
  try {
    fn.call(target);
    return true;
  } catch {
    return false;
  }
}

function hasCollectionSlot(fn, target, probe) {
  try {
    fn.call(target, probe);
    return true;
  } catch {
    return false;
  }
}

function hasExoticInternalSlot(value) {
  if (typeof Error.isError === "function" && Error.isError(value)) {
    return true;
  }
  return (
    hasSlot(Date.prototype.getTime, value) ||
    hasCollectionSlot(Map.prototype.has, value, undefined) ||
    hasCollectionSlot(Set.prototype.has, value, undefined) ||
    hasCollectionSlot(WeakMap.prototype.has, value, EMPTY_OBJECT) ||
    hasCollectionSlot(WeakSet.prototype.has, value, EMPTY_OBJECT) ||
    hasSlot(REGEXP_SOURCE_GET, value) ||
    hasSlot(ARRAY_BUFFER_BYTE_LENGTH_GET, value) ||
    hasSlot(SHARED_ARRAY_BUFFER_BYTE_LENGTH_GET, value) ||
    hasSlot(Number.prototype.valueOf, value) ||
    hasSlot(String.prototype.valueOf, value) ||
    hasSlot(Boolean.prototype.valueOf, value) ||
    hasSlot(BigInt.prototype.valueOf, value) ||
    hasSlot(Symbol.prototype.valueOf, value)
  );
}

function isSupportedRecordObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  if (ArrayBuffer.isView(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    if (
      value instanceof Date ||
      value instanceof RegExp ||
      value instanceof Map ||
      value instanceof Set ||
      value instanceof WeakMap ||
      value instanceof WeakSet ||
      value instanceof Error ||
      value instanceof Promise ||
      value instanceof ArrayBuffer ||
      (typeof SharedArrayBuffer === "function" && value instanceof SharedArrayBuffer) ||
      hasExoticInternalSlot(value)
    ) {
      return false;
    }
  }
  const tag = Object.prototype.toString.call(value);
  if (
    tag === "[object Date]" ||
    tag === "[object RegExp]" ||
    tag === "[object Map]" ||
    tag === "[object Set]" ||
    tag === "[object WeakMap]" ||
    tag === "[object WeakSet]" ||
    tag === "[object Error]" ||
    tag === "[object Promise]" ||
    tag === "[object ArrayBuffer]" ||
    tag === "[object SharedArrayBuffer]" ||
    tag === "[object Number]" ||
    tag === "[object String]" ||
    tag === "[object Boolean]" ||
    tag === "[object BigInt]" ||
    tag === "[object Symbol]"
  ) {
    return false;
  }
  return true;
}

function normalizeTags(rawTags, label = "tags", allowUndefined = true) {
  if (rawTags === undefined && allowUndefined) {
    return EMPTY_ARRAY;
  }
  if (!Array.isArray(rawTags)) {
    throw new TypeError(`${label} must be an array of strings`);
  }
  const len = rawTags.length;
  if (len === 0) {
    return EMPTY_ARRAY;
  }
  if (len === 1) {
    if (!Object.hasOwn(rawTags, 0)) {
      throw new TypeError(`${label}[0] must be a string`);
    }
    const only = rawTags[0];
    if (typeof only !== "string") {
      throw new TypeError(`${label}[0] must be a string`);
    }
    return Object.freeze([only]);
  }
  const copy = new Array(len);
  let strictlySorted = true;
  let prev = "";
  for (let i = 0; i < len; i += 1) {
    if (!Object.hasOwn(rawTags, i)) {
      throw new TypeError(`${label}[${i}] must be a string`);
    }
    const tag = rawTags[i];
    if (typeof tag !== "string") {
      throw new TypeError(`${label}[${i}] must be a string`);
    }
    if (i > 0 && strictlySorted && compareStrings(prev, tag) >= 0) {
      strictlySorted = false;
    }
    prev = tag;
    copy[i] = tag;
  }
  if (strictlySorted) {
    return Object.freeze(copy);
  }
  const unique = new Set(copy);
  const sorted = Array.from(unique).sort(compareStrings);
  return Object.freeze(sorted);
}

function areSortedTagsEqual(beforeTags, afterTags) {
  if (beforeTags === afterTags) {
    return true;
  }
  if (beforeTags.length !== afterTags.length) {
    return false;
  }
  for (let i = 0; i < beforeTags.length; i += 1) {
    if (beforeTags[i] !== afterTags[i]) {
      return false;
    }
  }
  return true;
}

function diffSortedUniqueTags(beforeTags, afterTags) {
  if (areSortedTagsEqual(beforeTags, afterTags)) {
    return {
      added: EMPTY_ARRAY,
      removed: EMPTY_ARRAY,
      unchanged: beforeTags,
      changed: false,
    };
  }

  const added = [];
  const removed = [];
  const unchanged = [];
  let i = 0;
  let j = 0;

  while (i < beforeTags.length && j < afterTags.length) {
    const cmp = compareStrings(beforeTags[i], afterTags[j]);
    if (cmp === 0) {
      unchanged.push(beforeTags[i]);
      i += 1;
      j += 1;
    } else if (cmp < 0) {
      removed.push(beforeTags[i]);
      i += 1;
    } else {
      added.push(afterTags[j]);
      j += 1;
    }
  }

  while (i < beforeTags.length) {
    removed.push(beforeTags[i]);
    i += 1;
  }

  while (j < afterTags.length) {
    added.push(afterTags[j]);
    j += 1;
  }

  return {
    added: added.length === 0 ? EMPTY_ARRAY : Object.freeze(added),
    removed: removed.length === 0 ? EMPTY_ARRAY : Object.freeze(removed),
    unchanged: unchanged.length === 0 ? EMPTY_ARRAY : Object.freeze(unchanged),
    changed: added.length > 0 || removed.length > 0,
  };
}

function tryReadDateIso(value) {
  if (value === null || typeof value !== "object") {
    return { isDate: false, iso: null };
  }
  let ms;
  try {
    ms = Date.prototype.getTime.call(value);
  } catch {
    return { isDate: false, iso: null };
  }
  if (!Number.isFinite(ms)) {
    throw new RangeError("updatedAt Date must represent a finite timestamp");
  }
  return { isDate: true, iso: Date.prototype.toISOString.call(value) };
}

function normalizeUpdatedAt(rawUpdatedAt) {
  if (rawUpdatedAt === undefined || rawUpdatedAt === null) {
    return null;
  }
  if (typeof rawUpdatedAt === "string") {
    return rawUpdatedAt;
  }
  if (typeof rawUpdatedAt === "number") {
    return assertFiniteNumber(rawUpdatedAt, "updatedAt");
  }
  const dateCheck = tryReadDateIso(rawUpdatedAt);
  if (dateCheck.isDate) {
    return dateCheck.iso;
  }
  throw new TypeError("updatedAt must be a string, finite number, valid Date, or null");
}

export function normalizeSnapshot(snapshot) {
  if (snapshot !== null && typeof snapshot === "object" && TRUSTED_SNAPSHOTS.has(snapshot)) {
    return snapshot;
  }
  if (!isSupportedRecordObject(snapshot)) {
    throw new TypeError("Snapshot must be a non-null plain object");
  }

  const rawId = readOwn(snapshot, "id");
  if (typeof rawId !== "string" || rawId.length === 0) {
    throw new TypeError("Snapshot id must be a non-empty string");
  }

  const rawTitle = readOwn(snapshot, "title");
  if (rawTitle !== undefined && typeof rawTitle !== "string") {
    throw new TypeError("Snapshot title must be a string");
  }

  const rawTopic = readOwn(snapshot, "topic");
  if (rawTopic !== undefined && typeof rawTopic !== "string") {
    throw new TypeError("Snapshot topic must be a string");
  }

  const rawScore = readOwn(snapshot, "score");
  const score = rawScore === undefined ? 0 : assertFiniteNumber(rawScore, "Snapshot score");

  const rawTags = readOwn(snapshot, "tags");
  const tags = normalizeTags(rawTags, "Snapshot tags");

  const rawUpdatedAt = readOwn(snapshot, "updatedAt");
  const updatedAt = normalizeUpdatedAt(rawUpdatedAt);

  const normalized = Object.freeze({
    id: rawId,
    title: rawTitle === undefined ? "" : rawTitle,
    topic: rawTopic === undefined ? "" : rawTopic,
    score,
    tags,
    updatedAt,
  });
  TRUSTED_SNAPSHOTS.add(normalized);
  return normalized;
}

export function diffTags(beforeTags, afterTags) {
  const beforeNormalized = normalizeTags(beforeTags, "beforeTags", false);
  const afterNormalized = normalizeTags(afterTags, "afterTags", false);
  const result = diffSortedUniqueTags(beforeNormalized, afterNormalized);
  return Object.freeze(result);
}

function snapshotsEqual(left, right) {
  return (
    left.id === right.id &&
    left.title === right.title &&
    left.topic === right.topic &&
    left.score === right.score &&
    left.updatedAt === right.updatedAt &&
    areSortedTagsEqual(left.tags, right.tags)
  );
}

function indexSnapshots(list, listName) {
  if (!Array.isArray(list)) {
    throw new TypeError(`${listName} must be an array of snapshots`);
  }
  const byId = new Map();
  for (let i = 0; i < list.length; i += 1) {
    if (!Object.hasOwn(list, i)) {
      throw new TypeError(`${listName}[${i}] must be a snapshot object`);
    }
    const normalized = normalizeSnapshot(list[i]);
    if (byId.has(normalized.id)) {
      throw new Error(`Duplicate snapshot id "${normalized.id}" in ${listName}`);
    }
    byId.set(normalized.id, normalized);
  }
  return byId;
}

function buildAddedEntry(after) {
  const entry = Object.freeze({
    id: after.id,
    status: "added",
    before: null,
    after,
  });
  TRUSTED_ENTRIES.add(entry);
  return entry;
}

function buildRemovedEntry(before) {
  const entry = Object.freeze({
    id: before.id,
    status: "removed",
    before,
    after: null,
  });
  TRUSTED_ENTRIES.add(entry);
  return entry;
}

function buildUnchangedEntry(before, after) {
  const entry = Object.freeze({
    id: before.id,
    status: "unchanged",
    before,
    after,
  });
  TRUSTED_ENTRIES.add(entry);
  return entry;
}

function buildComparedEntry(before, after) {
  const id = before.id;
  const changedFields = [];
  const changes = {};
  const numericDeltas = {};
  let hasNumericDelta = false;
  let tagDiff = null;

  if (before.score !== after.score) {
    const delta = computeFiniteDelta(before.score, after.score, `score for "${id}"`);
    changes.score = Object.freeze({
      before: before.score,
      after: after.score,
      delta,
    });
    numericDeltas.score = delta;
    hasNumericDelta = true;
    changedFields.push("score");
  }

  if (!areSortedTagsEqual(before.tags, after.tags)) {
    tagDiff = diffSortedUniqueTags(before.tags, after.tags);
    changes.tags = Object.freeze({
      before: before.tags,
      after: after.tags,
      added: tagDiff.added,
      removed: tagDiff.removed,
    });
    changedFields.push("tags");
  }

  if (before.title !== after.title) {
    changes.title = Object.freeze({
      before: before.title,
      after: after.title,
    });
    changedFields.push("title");
  }

  if (before.topic !== after.topic) {
    changes.topic = Object.freeze({
      before: before.topic,
      after: after.topic,
    });
    changedFields.push("topic");
  }

  if (before.updatedAt !== after.updatedAt) {
    if (typeof before.updatedAt === "number" && typeof after.updatedAt === "number") {
      const delta = computeFiniteDelta(before.updatedAt, after.updatedAt, `updatedAt for "${id}"`);
      changes.updatedAt = Object.freeze({
        before: before.updatedAt,
        after: after.updatedAt,
        delta,
      });
      numericDeltas.updatedAt = delta;
      hasNumericDelta = true;
    } else {
      changes.updatedAt = Object.freeze({
        before: before.updatedAt,
        after: after.updatedAt,
      });
    }
    changedFields.push("updatedAt");
  }

  if (changedFields.length === 0) {
    return buildUnchangedEntry(before, after);
  }

  const tagChanges =
    tagDiff === null
      ? EMPTY_TAG_CHANGES
      : Object.freeze({
          added: tagDiff.added,
          removed: tagDiff.removed,
        });

  const entry = Object.freeze({
    id,
    status: "changed",
    before,
    after,
    changedFields: Object.freeze(changedFields),
    changes: Object.freeze(changes),
    tagChanges,
    numericDeltas: hasNumericDelta ? Object.freeze(numericDeltas) : EMPTY_OBJECT,
  });
  TRUSTED_ENTRIES.add(entry);
  return entry;
}

function finalizeReport(added, removed, changed, unchanged, items) {
  let totalFieldChanges = 0;
  let scoreDeltaSum = 0;
  let scoreDeltaOverflowed = false;
  let tagAdditions = 0;
  let tagRemovals = 0;

  for (let i = 0; i < changed.length; i += 1) {
    const entry = changed[i];
    totalFieldChanges += entry.changedFields.length;
    tagAdditions += entry.tagChanges.added.length;
    tagRemovals += entry.tagChanges.removed.length;

    if (Object.hasOwn(entry.numericDeltas, "score")) {
      const delta = entry.numericDeltas.score;
      if (!scoreDeltaOverflowed) {
        const next = scoreDeltaSum + delta;
        if (Number.isFinite(next)) {
          scoreDeltaSum = next;
        } else {
          scoreDeltaOverflowed = true;
        }
      }
    }
  }

  if (scoreDeltaOverflowed) {
    const deltas = [];
    for (let i = 0; i < changed.length; i += 1) {
      const entry = changed[i];
      if (Object.hasOwn(entry.numericDeltas, "score")) {
        deltas.push(entry.numericDeltas.score);
      }
    }
    scoreDeltaSum = sumFiniteBalanced(deltas, "summary.scoreDeltaSum");
  }

  const beforeCount = removed.length + changed.length + unchanged.length;
  const afterCount = added.length + changed.length + unchanged.length;

  const summary = Object.freeze({
    beforeCount,
    afterCount,
    totalCount: items.length,
    added: added.length,
    removed: removed.length,
    changed: changed.length,
    unchanged: unchanged.length,
    hasChanges: added.length > 0 || removed.length > 0 || changed.length > 0,
    totalFieldChanges,
    scoreDeltaSum: normalizeZero(scoreDeltaSum),
    tagAdditions,
    tagRemovals,
  });

  return Object.freeze({
    added: Object.freeze(added),
    removed: Object.freeze(removed),
    changed: Object.freeze(changed),
    unchanged: Object.freeze(unchanged),
    items: Object.freeze(items),
    summary,
  });
}

export function diffSnapshots(beforeList, afterList) {
  const beforeMap = indexSnapshots(beforeList, "beforeList");
  const afterMap = indexSnapshots(afterList, "afterList");

  const sortedIds = Array.from(beforeMap.keys());
  for (const id of afterMap.keys()) {
    if (!beforeMap.has(id)) {
      sortedIds.push(id);
    }
  }
  sortedIds.sort(compareStrings);

  const added = [];
  const removed = [];
  const changed = [];
  const unchanged = [];
  const items = [];

  for (let i = 0; i < sortedIds.length; i += 1) {
    const id = sortedIds[i];
    const before = beforeMap.get(id);
    const after = afterMap.get(id);

    if (before === undefined && after !== undefined) {
      const entry = buildAddedEntry(after);
      added.push(entry);
      items.push(entry);
      continue;
    }

    if (before !== undefined && after === undefined) {
      const entry = buildRemovedEntry(before);
      removed.push(entry);
      items.push(entry);
      continue;
    }

    const entry = buildComparedEntry(before, after);
    if (entry.status === "unchanged") {
      unchanged.push(entry);
    } else {
      changed.push(entry);
    }
    items.push(entry);
  }

  return finalizeReport(added, removed, changed, unchanged, items);
}

function normalizeReportEntry(rawEntry, index) {
  if (rawEntry !== null && typeof rawEntry === "object" && TRUSTED_ENTRIES.has(rawEntry)) {
    return rawEntry;
  }
  if (!isSupportedRecordObject(rawEntry)) {
    throw new TypeError(`report.items[${index}] must be a non-null plain object`);
  }

  const status = readOwn(rawEntry, "status");
  if (typeof status !== "string" || !VALID_STATUS_SET.has(status)) {
    throw new RangeError(`report.items[${index}].status is invalid`);
  }

  const id = readOwn(rawEntry, "id");
  if (typeof id !== "string" || id.length === 0) {
    throw new TypeError(`report.items[${index}].id must be a non-empty string`);
  }

  const rawBefore = readOwn(rawEntry, "before");
  const rawAfter = readOwn(rawEntry, "after");

  if (status === "added") {
    if (rawBefore !== null && rawBefore !== undefined) {
      throw new TypeError(`report.items[${index}].before must be null for added entry`);
    }
    const after = normalizeSnapshot(rawAfter);
    if (after.id !== id) {
      throw new Error(`report.items[${index}] id mismatch between entry and after snapshot`);
    }
    return buildAddedEntry(after);
  }

  if (status === "removed") {
    if (rawAfter !== null && rawAfter !== undefined) {
      throw new TypeError(`report.items[${index}].after must be null for removed entry`);
    }
    const before = normalizeSnapshot(rawBefore);
    if (before.id !== id) {
      throw new Error(`report.items[${index}] id mismatch between entry and before snapshot`);
    }
    return buildRemovedEntry(before);
  }

  const before = normalizeSnapshot(rawBefore);
  const after = normalizeSnapshot(rawAfter);
  if (before.id !== id || after.id !== id) {
    throw new Error(`report.items[${index}] id mismatch between entry and snapshots`);
  }

  const rebuilt = buildComparedEntry(before, after);
  if (rebuilt.status !== status) {
    throw new Error(
      `report.items[${index}] status "${status}" does not match snapshots (computed "${rebuilt.status}")`
    );
  }
  return rebuilt;
}

function extractReportEntries(report) {
  if (!isSupportedRecordObject(report)) {
    throw new TypeError("report must be a non-null plain object");
  }
  const rawItems = readOwn(report, "items");
  if (!Array.isArray(rawItems)) {
    throw new TypeError("report.items must be an array");
  }

  const seenIds = new Set();
  const entries = [];
  let alreadySorted = true;
  let prevId = null;

  for (let i = 0; i < rawItems.length; i += 1) {
    if (!Object.hasOwn(rawItems, i)) {
      throw new TypeError(`report.items[${i}] must be a diff entry object`);
    }
    const entry = normalizeReportEntry(rawItems[i], i);
    if (seenIds.has(entry.id)) {
      throw new Error(`Duplicate entry id "${entry.id}" in report.items`);
    }
    seenIds.add(entry.id);
    if (prevId !== null && compareStrings(prevId, entry.id) > 0) {
      alreadySorted = false;
    }
    prevId = entry.id;
    entries.push(entry);
  }

  if (!alreadySorted) {
    entries.sort((a, b) => compareStrings(a.id, b.id));
  }
  return entries;
}

function normalizeStringSetOption(rawList, label, allowedSet = null) {
  if (rawList === undefined) {
    return null;
  }
  if (!Array.isArray(rawList)) {
    throw new TypeError(`${label} must be an array of strings`);
  }
  const result = new Set();
  for (let i = 0; i < rawList.length; i += 1) {
    if (!Object.hasOwn(rawList, i)) {
      throw new TypeError(`${label}[${i}] must be a string`);
    }
    const value = rawList[i];
    if (typeof value !== "string") {
      throw new TypeError(`${label}[${i}] must be a string`);
    }
    if (allowedSet !== null && !allowedSet.has(value)) {
      throw new RangeError(`${label}[${i}] has unsupported value "${value}"`);
    }
    result.add(value);
  }
  return result;
}

export function filterDiffReport(report, criteria = undefined) {
  const entries = extractReportEntries(report);

  if (criteria !== undefined && !isSupportedRecordObject(criteria)) {
    throw new TypeError("criteria must be a plain object when provided");
  }

  const statusSet =
    criteria === undefined
      ? null
      : normalizeStringSetOption(readOwn(criteria, "statuses"), "criteria.statuses", VALID_STATUS_SET);
  const idSet =
    criteria === undefined
      ? null
      : normalizeStringSetOption(readOwn(criteria, "ids"), "criteria.ids");
  const topicSet =
    criteria === undefined
      ? null
      : normalizeStringSetOption(readOwn(criteria, "topics"), "criteria.topics");
  const tagSet =
    criteria === undefined
      ? null
      : normalizeStringSetOption(readOwn(criteria, "tags"), "criteria.tags");
  const fieldSet =
    criteria === undefined
      ? null
      : normalizeStringSetOption(readOwn(criteria, "fields"), "criteria.fields", VALID_DIFF_FIELD_SET);

  let minAbsScoreDelta = null;
  if (criteria !== undefined) {
    const rawMinDelta = readOwn(criteria, "minAbsScoreDelta");
    if (rawMinDelta !== undefined) {
      const finite = assertFiniteNumber(rawMinDelta, "criteria.minAbsScoreDelta");
      if (finite < 0) {
        throw new RangeError("criteria.minAbsScoreDelta must be non-negative");
      }
      minAbsScoreDelta = finite;
    }
  }

  const added = [];
  const removed = [];
  const changed = [];
  const unchanged = [];
  const items = [];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];

    if (statusSet !== null && !statusSet.has(entry.status)) {
      continue;
    }
    if (idSet !== null && !idSet.has(entry.id)) {
      continue;
    }
    if (topicSet !== null) {
      const matchesBefore = entry.before !== null && topicSet.has(entry.before.topic);
      const matchesAfter = entry.after !== null && topicSet.has(entry.after.topic);
      if (!matchesBefore && !matchesAfter) {
        continue;
      }
    }
    if (tagSet !== null) {
      let matchesTag = false;
      if (entry.before !== null) {
        for (let t = 0; t < entry.before.tags.length; t += 1) {
          if (tagSet.has(entry.before.tags[t])) {
            matchesTag = true;
            break;
          }
        }
      }
      if (!matchesTag && entry.after !== null) {
        for (let t = 0; t < entry.after.tags.length; t += 1) {
          if (tagSet.has(entry.after.tags[t])) {
            matchesTag = true;
            break;
          }
        }
      }
      if (!matchesTag) {
        continue;
      }
    }
    if (fieldSet !== null) {
      if (entry.status !== "changed") {
        continue;
      }
      let matchesField = false;
      for (let f = 0; f < entry.changedFields.length; f += 1) {
        if (fieldSet.has(entry.changedFields[f])) {
          matchesField = true;
          break;
        }
      }
      if (!matchesField) {
        continue;
      }
    }
    if (minAbsScoreDelta !== null) {
      if (entry.status !== "changed" || !Object.hasOwn(entry.numericDeltas, "score")) {
        continue;
      }
      if (Math.abs(entry.numericDeltas.score) < minAbsScoreDelta) {
        continue;
      }
    }

    if (entry.status === "added") {
      added.push(entry);
    } else if (entry.status === "removed") {
      removed.push(entry);
    } else if (entry.status === "changed") {
      changed.push(entry);
    } else {
      unchanged.push(entry);
    }
    items.push(entry);
  }

  return finalizeReport(added, removed, changed, unchanged, items);
}

function invertTrustedChangedEntry(entry) {
  const changes = {};
  const numericDeltas = {};
  let hasNumericDelta = false;

  for (let i = 0; i < entry.changedFields.length; i += 1) {
    const field = entry.changedFields[i];
    const change = entry.changes[field];
    if (field === "score") {
      const delta = normalizeZero(-change.delta);
      changes.score = Object.freeze({
        before: change.after,
        after: change.before,
        delta,
      });
      numericDeltas.score = delta;
      hasNumericDelta = true;
    } else if (field === "tags") {
      changes.tags = Object.freeze({
        before: change.after,
        after: change.before,
        added: change.removed,
        removed: change.added,
      });
    } else if (field === "updatedAt" && Object.hasOwn(change, "delta")) {
      const delta = normalizeZero(-change.delta);
      changes.updatedAt = Object.freeze({
        before: change.after,
        after: change.before,
        delta,
      });
      numericDeltas.updatedAt = delta;
      hasNumericDelta = true;
    } else {
      changes[field] = Object.freeze({
        before: change.after,
        after: change.before,
      });
    }
  }

  const tagChanges =
    entry.tagChanges === EMPTY_TAG_CHANGES
      ? EMPTY_TAG_CHANGES
      : Object.freeze({
          added: entry.tagChanges.removed,
          removed: entry.tagChanges.added,
        });

  const inverted = Object.freeze({
    id: entry.id,
    status: "changed",
    before: entry.after,
    after: entry.before,
    changedFields: entry.changedFields,
    changes: Object.freeze(changes),
    tagChanges,
    numericDeltas: hasNumericDelta ? Object.freeze(numericDeltas) : EMPTY_OBJECT,
  });
  TRUSTED_ENTRIES.add(inverted);
  return inverted;
}

export function invertDiffReport(report) {
  const entries = extractReportEntries(report);

  const added = [];
  const removed = [];
  const changed = [];
  const unchanged = [];
  const items = [];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.status === "added") {
      const inverted = buildRemovedEntry(entry.after);
      removed.push(inverted);
      items.push(inverted);
    } else if (entry.status === "removed") {
      const inverted = buildAddedEntry(entry.before);
      added.push(inverted);
      items.push(inverted);
    } else if (entry.status === "unchanged") {
      const inverted = buildUnchangedEntry(entry.after, entry.before);
      unchanged.push(inverted);
      items.push(inverted);
    } else {
      const inverted = TRUSTED_ENTRIES.has(entry)
        ? invertTrustedChangedEntry(entry)
        : buildComparedEntry(entry.after, entry.before);
      changed.push(inverted);
      items.push(inverted);
    }
  }

  return finalizeReport(added, removed, changed, unchanged, items);
}

export function applyDiff(beforeList, report) {
  const stateMap = indexSnapshots(beforeList, "beforeList");
  const entries = extractReportEntries(report);

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const id = entry.id;

    if (entry.status === "added") {
      if (stateMap.has(id)) {
        throw new Error(`Cannot apply added snapshot "${id}": id already exists in beforeList`);
      }
      stateMap.set(id, entry.after);
      continue;
    }

    const existing = stateMap.get(id);
    if (existing === undefined) {
      throw new Error(`Cannot apply ${entry.status} snapshot "${id}": id not found in beforeList`);
    }
    if (!snapshotsEqual(existing, entry.before)) {
      throw new Error(`Cannot apply ${entry.status} snapshot "${id}": before snapshot mismatch`);
    }

    if (entry.status === "removed") {
      stateMap.delete(id);
    } else if (entry.status === "changed") {
      stateMap.set(id, entry.after);
    }
  }

  const sortedIds = Array.from(stateMap.keys()).sort(compareStrings);
  const result = new Array(sortedIds.length);
  for (let i = 0; i < sortedIds.length; i += 1) {
    result[i] = stateMap.get(sortedIds[i]);
  }
  return Object.freeze(result);
}
