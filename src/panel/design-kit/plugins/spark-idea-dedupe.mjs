const DEFAULT_THRESHOLD = 0.6;
const DEFAULT_MIN_TOKEN_LENGTH = 1;

const DIACRITICS_RE = /[\u0300-\u036f]/g;
const NON_ALNUM_RE = /[^\p{L}\p{N}]+/gu;

function normalizeRaw(text) {
  if (text === null || text === undefined) {
    return "";
  }
  if (typeof text !== "string") {
    throw new TypeError("Expected text to be a string");
  }
  return text
    .normalize("NFKD")
    .replace(DIACRITICS_RE, "")
    .toLowerCase()
    .replace(NON_ALNUM_RE, " ")
    .trim();
}

function validateMinTokenLength(minTokenLength) {
  if (
    typeof minTokenLength !== "number" ||
    !Number.isSafeInteger(minTokenLength) ||
    minTokenLength < 1
  ) {
    throw new RangeError("minTokenLength must be a positive safe integer");
  }
  return minTokenLength;
}

function validateThreshold(threshold) {
  if (
    typeof threshold !== "number" ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    threshold > 1
  ) {
    throw new RangeError("threshold must be a finite number between 0 and 1");
  }
  return threshold;
}

function validateLimit(limit) {
  if (limit === undefined || limit === null) {
    return Number.POSITIVE_INFINITY;
  }
  if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError("limit must be a non-negative safe integer");
  }
  return limit;
}

function compileStopWords(stopWords) {
  if (stopWords === null || stopWords === undefined) {
    return null;
  }
  if (typeof stopWords === "string" || typeof stopWords[Symbol.iterator] !== "function") {
    throw new TypeError("stopWords must be an iterable of strings");
  }
  const normalizedSet = new Set();
  for (const word of stopWords) {
    const cleaned = normalizeRaw(word);
    if (!cleaned) {
      continue;
    }
    for (const part of cleaned.split(" ")) {
      if (part) {
        normalizedSet.add(part);
      }
    }
  }
  return normalizedSet.size > 0 ? normalizedSet : null;
}

function assertOptionsObject(options) {
  if (options === null || options === undefined) {
    return {};
  }
  if (typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError("options must be an object");
  }
  return options;
}

function parseNormalizeOptions(options) {
  const opts = assertOptionsObject(options);
  const minTokenLength =
    opts.minTokenLength === undefined
      ? DEFAULT_MIN_TOKEN_LENGTH
      : validateMinTokenLength(opts.minTokenLength);
  const stopWordsSet = compileStopWords(opts.stopWords);
  return { stopWordsSet, minTokenLength };
}

function tokenizeInternal(text, stopWordsSet, minTokenLength) {
  const cleaned = normalizeRaw(text);
  if (!cleaned) {
    return [];
  }
  const rawTokens = cleaned.split(" ");
  if (!stopWordsSet && minTokenLength === 1) {
    return rawTokens;
  }
  const filtered = [];
  for (const token of rawTokens) {
    if (token.length < minTokenLength) {
      continue;
    }
    if (stopWordsSet && stopWordsSet.has(token)) {
      continue;
    }
    filtered.push(token);
  }
  return filtered;
}

function safeClone(value, seen = new WeakMap()) {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (seen.has(value)) {
    return seen.get(value);
  }
  if (Array.isArray(value)) {
    const copy = new Array(value.length);
    seen.set(value, copy);
    for (let i = 0; i < value.length; i += 1) {
      if (Object.hasOwn(value, i)) {
        copy[i] = safeClone(value[i], seen);
      }
    }
    return copy;
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  if (value instanceof Set) {
    const copy = new Set();
    seen.set(value, copy);
    for (const item of value) {
      copy.add(safeClone(item, seen));
    }
    return copy;
  }
  if (value instanceof Map) {
    const copy = new Map();
    seen.set(value, copy);
    for (const [k, v] of value) {
      copy.set(safeClone(k, seen), safeClone(v, seen));
    }
    return copy;
  }
  const proto = Object.getPrototypeOf(value);
  const copy = proto === null ? Object.create(null) : {};
  seen.set(value, copy);
  for (const key of Object.keys(value)) {
    Object.defineProperty(copy, key, {
      value: safeClone(value[key], seen),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}

function maybeClone(value, shouldClone) {
  return shouldClone ? safeClone(value) : value;
}

function normalizeScore(score) {
  if (typeof score !== "number" || !Number.isFinite(score)) {
    throw new TypeError("Idea score must be a finite number");
  }
  return score === 0 ? 0 : score;
}

function compareScoresDesc(aScore, bScore) {
  if (aScore > bScore) {
    return -1;
  }
  if (aScore < bScore) {
    return 1;
  }
  return 0;
}

function compareEntriesByRank(a, b) {
  const scoreCmp = compareScoresDesc(a.score, b.score);
  if (scoreCmp !== 0) {
    return scoreCmp;
  }
  return a.index - b.index;
}

/**
 * Normalize text by folding case, stripping diacritics and punctuation,
 * collapsing whitespace, and optionally filtering stop words or short tokens.
 *
 * @param {string | null | undefined} text
 * @param {{ stopWords?: Iterable<string>, minTokenLength?: number }} [options]
 * @returns {string}
 */
export function normalizeText(text, options = {}) {
  const { stopWordsSet, minTokenLength } = parseNormalizeOptions(options);
  return tokenizeInternal(text, stopWordsSet, minTokenLength).join(" ");
}

/**
 * Split normalized text into an array of tokens.
 *
 * @param {string | null | undefined} text
 * @param {{ stopWords?: Iterable<string>, minTokenLength?: number }} [options]
 * @returns {string[]}
 */
export function tokenize(text, options = {}) {
  const { stopWordsSet, minTokenLength } = parseNormalizeOptions(options);
  return tokenizeInternal(text, stopWordsSet, minTokenLength);
}

function jaccardFromSets(setA, setB) {
  if (setA.size === 0 || setB.size === 0) {
    return 0;
  }
  const [smaller, larger] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  let intersection = 0;
  for (const token of smaller) {
    if (larger.has(token)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) {
    return 0;
  }
  const ratio = intersection / union;
  return ratio > 1 ? 1 : ratio < 0 ? 0 : ratio;
}

/**
 * Compute token Jaccard similarity in [0, 1] between two texts after normalization.
 * Returns 0 if either text produces no tokens.
 *
 * @param {string | null | undefined} textA
 * @param {string | null | undefined} textB
 * @param {{ stopWords?: Iterable<string>, minTokenLength?: number }} [options]
 * @returns {number}
 */
export function similarity(textA, textB, options = {}) {
  const { stopWordsSet, minTokenLength } = parseNormalizeOptions(options);
  const setA = new Set(tokenizeInternal(textA, stopWordsSet, minTokenLength));
  const setB = new Set(tokenizeInternal(textB, stopWordsSet, minTokenLength));
  return jaccardFromSets(setA, setB);
}

function defaultGetText(idea) {
  if (typeof idea === "string") {
    return idea;
  }
  if (idea && typeof idea === "object") {
    if (Object.hasOwn(idea, "text") && typeof idea.text === "string") {
      return idea.text;
    }
    const hasTitle = Object.hasOwn(idea, "title") && typeof idea.title === "string";
    const hasDesc = Object.hasOwn(idea, "description") && typeof idea.description === "string";
    if (hasTitle && hasDesc) {
      return `${idea.title} ${idea.description}`;
    }
    if (hasTitle) {
      return idea.title;
    }
    if (Object.hasOwn(idea, "summary") && typeof idea.summary === "string") {
      return idea.summary;
    }
  }
  return "";
}

function defaultGetScore(idea) {
  if (idea && typeof idea === "object" && Object.hasOwn(idea, "score")) {
    const raw = idea.score;
    if (raw !== undefined && raw !== null) {
      return normalizeScore(raw);
    }
  }
  return 0;
}

function defaultGetId(idea, index) {
  if (idea && typeof idea === "object" && Object.hasOwn(idea, "id")) {
    const raw = idea.id;
    if (raw !== undefined && raw !== null) {
      return raw;
    }
  }
  return index;
}

function hasExplicitIdValue(idea, customGetId, resolvedId) {
  if (customGetId) {
    return resolvedId !== undefined && resolvedId !== null;
  }
  if (idea && typeof idea === "object" && Object.hasOwn(idea, "id")) {
    return idea.id !== undefined && idea.id !== null;
  }
  return false;
}

function formatId(id) {
  if (typeof id === "string") {
    return `"${id}"`;
  }
  if (typeof id === "number" || typeof id === "bigint" || typeof id === "boolean") {
    return `#${id}`;
  }
  if (typeof id === "symbol") {
    return String(id);
  }
  if (id === null || id === undefined) {
    return "#unknown";
  }
  try {
    return `#${String(id)}`;
  } catch {
    return "#object";
  }
}

function parseDedupeConfig(options) {
  const opts = assertOptionsObject(options);
  const threshold =
    opts.threshold === undefined ? DEFAULT_THRESHOLD : validateThreshold(opts.threshold);

  const dropEmpty = opts.dropEmpty === undefined ? false : opts.dropEmpty;
  if (typeof dropEmpty !== "boolean") {
    throw new TypeError("dropEmpty must be a boolean");
  }

  const preserveOrder = opts.preserveOrder === undefined ? false : opts.preserveOrder;
  if (typeof preserveOrder !== "boolean") {
    throw new TypeError("preserveOrder must be a boolean");
  }

  const dedupeById = opts.dedupeById === undefined ? true : opts.dedupeById;
  if (typeof dedupeById !== "boolean") {
    throw new TypeError("dedupeById must be a boolean");
  }

  const clone = opts.clone === undefined ? true : opts.clone;
  if (typeof clone !== "boolean") {
    throw new TypeError("clone must be a boolean");
  }

  const getText = opts.getText === undefined ? defaultGetText : opts.getText;
  if (typeof getText !== "function") {
    throw new TypeError("getText must be a function");
  }

  const getScore = opts.getScore === undefined ? defaultGetScore : opts.getScore;
  if (typeof getScore !== "function") {
    throw new TypeError("getScore must be a function");
  }

  const hasCustomGetId = opts.getId !== undefined;
  const getId = hasCustomGetId ? opts.getId : defaultGetId;
  if (typeof getId !== "function") {
    throw new TypeError("getId must be a function");
  }

  const { stopWordsSet, minTokenLength } = parseNormalizeOptions(opts);

  return {
    threshold,
    dropEmpty,
    preserveOrder,
    dedupeById,
    clone,
    getText,
    getScore,
    getId,
    hasCustomGetId,
    stopWordsSet,
    minTokenLength,
  };
}

function buildEntry(idea, index, config) {
  const score = normalizeScore(config.getScore(idea, index));
  const rawText = config.getText(idea, index);
  const tokens = tokenizeInternal(rawText, config.stopWordsSet, config.minTokenLength);
  const id = config.getId(idea, index);
  return {
    idea: maybeClone(idea, config.clone),
    index,
    id,
    hasExplicitId: hasExplicitIdValue(idea, config.hasCustomGetId, id),
    score,
    normalizedText: tokens.join(" "),
    tokenSet: new Set(tokens),
  };
}

function addEntryToTokenIndex(tokenIndex, entry) {
  for (const token of entry.tokenSet) {
    let bucket = tokenIndex.get(token);
    if (!bucket) {
      bucket = new Set();
      tokenIndex.set(token, bucket);
    }
    bucket.add(entry);
  }
}

function removeEntryFromTokenIndex(tokenIndex, entry) {
  for (const token of entry.tokenSet) {
    const bucket = tokenIndex.get(token);
    if (bucket) {
      bucket.delete(entry);
      if (bucket.size === 0) {
        tokenIndex.delete(token);
      }
    }
  }
}

function computeOverlaps(tokenIndex, tokenSet) {
  const overlaps = new Map();
  for (const token of tokenSet) {
    const bucket = tokenIndex.get(token);
    if (!bucket) {
      continue;
    }
    for (const candidate of bucket) {
      overlaps.set(candidate, (overlaps.get(candidate) || 0) + 1);
    }
  }
  return overlaps;
}

function isBetterCandidate(candidate, sim, bestMatch, bestSimilarity) {
  if (bestMatch === null) {
    return true;
  }
  if (sim > bestSimilarity) {
    return true;
  }
  if (sim < bestSimilarity) {
    return false;
  }
  if (candidate.score > bestMatch.score) {
    return true;
  }
  if (candidate.score < bestMatch.score) {
    return false;
  }
  return candidate.index < bestMatch.index;
}

function createEmptyRemovedRecord(entry, shouldClone) {
  return {
    idea: maybeClone(entry.idea, shouldClone),
    reason: "Normalized text is empty (no indexable tokens)",
    reasonCode: "empty_text",
    duplicateOf: null,
    keptIdea: null,
    similarity: 0,
    score: entry.score,
    keptScore: null,
  };
}

function createDuplicateRemovedRecord(entry, match, sim, threshold, reasonCodeOverride, shouldClone) {
  let reasonCode = reasonCodeOverride;
  if (!reasonCode) {
    reasonCode =
      entry.normalizedText === match.normalizedText ? "exact_duplicate" : "similar_duplicate";
  }
  const simFormatted = sim.toFixed(2);
  const thresholdFormatted = threshold.toFixed(2);
  let reason;
  if (reasonCode === "duplicate_id") {
    reason = `Duplicate id ${formatId(entry.id)} of kept idea ${formatId(match.id)} (score ${entry.score} <= ${match.score})`;
  } else if (reasonCode === "exact_duplicate") {
    reason = `Exact normalized text duplicate of kept idea ${formatId(match.id)} (similarity ${simFormatted}, score ${entry.score} <= ${match.score})`;
  } else {
    reason = `Token Jaccard similarity ${simFormatted} >= threshold ${thresholdFormatted} with kept idea ${formatId(match.id)} (score ${entry.score} <= ${match.score})`;
  }

  return {
    idea: maybeClone(entry.idea, shouldClone),
    reason,
    reasonCode,
    duplicateOf: match.id,
    keptIdea: maybeClone(match.idea, shouldClone),
    similarity: sim,
    score: entry.score,
    keptScore: match.score,
  };
}

function runDedupeInternal(ideas, config) {
  if (!Array.isArray(ideas)) {
    throw new TypeError("ideas must be an array");
  }

  const entries = new Array(ideas.length);
  for (let index = 0; index < ideas.length; index += 1) {
    const idea = Object.hasOwn(ideas, index) ? ideas[index] : undefined;
    entries[index] = buildEntry(idea, index, config);
  }

  entries.sort(compareEntriesByRank);

  const keptEntries = [];
  const removedItems = [];
  const tokenIndex = new Map();
  const keptById = new Map();
  let firstNonEmptyKept = null;

  for (const entry of entries) {
    if (entry.tokenSet.size === 0) {
      if (config.dropEmpty) {
        removedItems.push({
          index: entry.index,
          keptEntry: null,
          record: createEmptyRemovedRecord(entry, config.clone),
        });
        continue;
      }
      if (config.dedupeById && entry.hasExplicitId && keptById.has(entry.id)) {
        const idMatch = keptById.get(entry.id);
        removedItems.push({
          index: entry.index,
          keptEntry: idMatch,
          record: createDuplicateRemovedRecord(
            entry,
            idMatch,
            0,
            config.threshold,
            "duplicate_id",
            config.clone,
          ),
        });
        continue;
      }
      keptEntries.push(entry);
      if (config.dedupeById && entry.hasExplicitId && !keptById.has(entry.id)) {
        keptById.set(entry.id, entry);
      }
      continue;
    }

    let bestMatch = null;
    let bestSimilarity = -1;

    const overlaps = computeOverlaps(tokenIndex, entry.tokenSet);
    for (const [candidate, intersection] of overlaps) {
      const union = entry.tokenSet.size + candidate.tokenSet.size - intersection;
      const sim = union === 0 ? 0 : intersection / union;
      if (sim < config.threshold) {
        continue;
      }
      if (isBetterCandidate(candidate, sim, bestMatch, bestSimilarity)) {
        bestMatch = candidate;
        bestSimilarity = sim;
      }
    }

    if (bestMatch === null && config.threshold === 0 && firstNonEmptyKept !== null) {
      bestMatch = firstNonEmptyKept;
      bestSimilarity = 0;
    }

    if (bestMatch !== null) {
      removedItems.push({
        index: entry.index,
        keptEntry: bestMatch,
        record: createDuplicateRemovedRecord(
          entry,
          bestMatch,
          bestSimilarity,
          config.threshold,
          null,
          config.clone,
        ),
      });
    } else if (config.dedupeById && entry.hasExplicitId && keptById.has(entry.id)) {
      const idMatch = keptById.get(entry.id);
      const sim = jaccardFromSets(entry.tokenSet, idMatch.tokenSet);
      removedItems.push({
        index: entry.index,
        keptEntry: idMatch,
        record: createDuplicateRemovedRecord(
          entry,
          idMatch,
          sim,
          config.threshold,
          "duplicate_id",
          config.clone,
        ),
      });
    } else {
      keptEntries.push(entry);
      addEntryToTokenIndex(tokenIndex, entry);
      if (firstNonEmptyKept === null) {
        firstNonEmptyKept = entry;
      }
      if (config.dedupeById && entry.hasExplicitId && !keptById.has(entry.id)) {
        keptById.set(entry.id, entry);
      }
    }
  }

  if (config.preserveOrder) {
    keptEntries.sort((a, b) => a.index - b.index);
    removedItems.sort((a, b) => a.index - b.index);
  }

  return { keptEntries, removedItems };
}

/**
 * Deduplicate scored ideas using normalized token Jaccard similarity,
 * keeping the highest-scored item from each duplicate group.
 *
 * @template T
 * @param {T[]} ideas
 * @param {{
 *   threshold?: number,
 *   stopWords?: Iterable<string>,
 *   minTokenLength?: number,
 *   dropEmpty?: boolean,
 *   preserveOrder?: boolean,
 *   dedupeById?: boolean,
 *   clone?: boolean,
 *   getText?: (idea: T, index: number) => string,
 *   getScore?: (idea: T, index: number) => number,
 *   getId?: (idea: T, index: number) => string | number
 * }} [options]
 * @returns {{
 *   kept: T[],
 *   removed: Array<{
 *     idea: T,
 *     reason: string,
 *     reasonCode: "exact_duplicate" | "similar_duplicate" | "duplicate_id" | "empty_text",
 *     duplicateOf: string | number | null,
 *     keptIdea: T | null,
 *     similarity: number,
 *     score: number,
 *     keptScore: number | null
 *   }>
 * }}
 */
export function dedupeIdeas(ideas, options = {}) {
  const config = parseDedupeConfig(options);
  const { keptEntries, removedItems } = runDedupeInternal(ideas, config);

  return {
    kept: keptEntries.map((entry) => maybeClone(entry.idea, config.clone)),
    removed: removedItems.map((item) => item.record),
  };
}

/**
 * Group ideas into duplicate clusters anchored by their highest-scored representative.
 *
 * @template T
 * @param {T[]} ideas
 * @param {Parameters<typeof dedupeIdeas>[1]} [options]
 * @returns {{
 *   clusters: Array<{
 *     id: string | number,
 *     representative: T,
 *     members: T[],
 *     duplicates: Array<ReturnType<typeof dedupeIdeas>["removed"][number]>,
 *     size: number
 *   }>,
 *   dropped: Array<ReturnType<typeof dedupeIdeas>["removed"][number]>
 * }}
 */
export function clusterIdeas(ideas, options = {}) {
  const config = parseDedupeConfig(options);
  const { keptEntries, removedItems } = runDedupeInternal(ideas, config);

  const clusterByEntry = new Map();
  const clusters = keptEntries.map((entry) => {
    const rep = maybeClone(entry.idea, config.clone);
    const cluster = {
      id: entry.id,
      representative: rep,
      members: [maybeClone(entry.idea, config.clone)],
      duplicates: [],
      size: 1,
    };
    clusterByEntry.set(entry, cluster);
    return cluster;
  });

  const dropped = [];
  for (const item of removedItems) {
    if (item.keptEntry === null) {
      dropped.push(item.record);
      continue;
    }
    const cluster = clusterByEntry.get(item.keptEntry);
    if (cluster) {
      cluster.duplicates.push(item.record);
      cluster.members.push(maybeClone(item.record.idea, config.clone));
      cluster.size = cluster.members.length;
    }
  }

  return { clusters, dropped };
}

/**
 * Find ideas in a collection whose normalized token Jaccard similarity to a query
 * meets or exceeds the threshold, ordered by similarity descending, score descending,
 * then original index ascending.
 *
 * @template T
 * @param {string | T} query
 * @param {T[]} ideas
 * @param {{
 *   threshold?: number,
 *   limit?: number,
 *   stopWords?: Iterable<string>,
 *   minTokenLength?: number,
 *   clone?: boolean,
 *   getText?: (idea: T, index: number) => string,
 *   getScore?: (idea: T, index: number) => number,
 *   getId?: (idea: T, index: number) => string | number
 * }} [options]
 * @returns {Array<{
 *   idea: T,
 *   id: string | number,
 *   index: number,
 *   similarity: number,
 *   score: number,
 *   isExact: boolean
 * }>}
 */
export function findSimilarIdeas(query, ideas, options = {}) {
  if (!Array.isArray(ideas)) {
    throw new TypeError("ideas must be an array");
  }
  const opts = assertOptionsObject(options);
  const config = parseDedupeConfig(opts);
  const limit = validateLimit(opts.limit);

  if (limit === 0 || ideas.length === 0) {
    return [];
  }

  const queryRaw = typeof query === "string" || query == null ? query : config.getText(query, -1);
  const queryTokens = tokenizeInternal(queryRaw, config.stopWordsSet, config.minTokenLength);
  if (queryTokens.length === 0) {
    return [];
  }
  const queryNormalized = queryTokens.join(" ");
  const querySet = new Set(queryTokens);

  const matches = [];
  for (let index = 0; index < ideas.length; index += 1) {
    const idea = Object.hasOwn(ideas, index) ? ideas[index] : undefined;
    const score = normalizeScore(config.getScore(idea, index));
    const rawText = config.getText(idea, index);
    const tokens = tokenizeInternal(rawText, config.stopWordsSet, config.minTokenLength);
    if (tokens.length === 0) {
      continue;
    }
    const tokenSet = new Set(tokens);
    const sim = jaccardFromSets(querySet, tokenSet);
    if (sim < config.threshold) {
      continue;
    }
    const normalized = tokens.join(" ");
    matches.push({
      idea: maybeClone(idea, config.clone),
      id: config.getId(idea, index),
      index,
      similarity: sim,
      score,
      isExact: normalized === queryNormalized,
    });
  }

  matches.sort((a, b) => {
    if (b.similarity !== a.similarity) {
      return b.similarity > a.similarity ? 1 : -1;
    }
    const scoreCmp = compareScoresDesc(a.score, b.score);
    if (scoreCmp !== 0) {
      return scoreCmp;
    }
    return a.index - b.index;
  });

  return Number.isFinite(limit) ? matches.slice(0, limit) : matches;
}

/**
 * Create an incremental, stateful idea deduplicator that preserves highest-scored
 * candidates across streaming add/addMany calls and returns isolated snapshots.
 *
 * @template T
 * @param {Parameters<typeof dedupeIdeas>[1]} [options]
 */
export function createDeduper(options = {}) {
  const config = parseDedupeConfig(options);

  let nextIndex = 0;
  const keptEntries = new Set();
  const removedItems = [];
  const tokenIndex = new Map();
  const keptById = new Map();

  function cloneRemovedRecord(record) {
    return {
      idea: maybeClone(record.idea, config.clone),
      reason: record.reason,
      reasonCode: record.reasonCode,
      duplicateOf: record.duplicateOf,
      keptIdea: maybeClone(record.keptIdea, config.clone),
      similarity: record.similarity,
      score: record.score,
      keptScore: record.keptScore,
    };
  }

  function findMatchesForEntry(entry) {
    const matched = new Map(); // keptEntry -> { sim, viaIdOnly }

    if (entry.tokenSet.size > 0) {
      const overlaps = computeOverlaps(tokenIndex, entry.tokenSet);
      for (const [candidate, intersection] of overlaps) {
        const union = entry.tokenSet.size + candidate.tokenSet.size - intersection;
        const sim = union === 0 ? 0 : intersection / union;
        if (sim >= config.threshold) {
          matched.set(candidate, { sim, viaIdOnly: false });
        }
      }
      if (matched.size === 0 && config.threshold === 0) {
        let bestZero = null;
        for (const candidate of keptEntries) {
          if (candidate.tokenSet.size === 0) {
            continue;
          }
          if (bestZero === null || compareEntriesByRank(candidate, bestZero) < 0) {
            bestZero = candidate;
          }
        }
        if (bestZero !== null) {
          matched.set(bestZero, { sim: 0, viaIdOnly: false });
        }
      }
    }

    if (config.dedupeById && entry.hasExplicitId && keptById.has(entry.id)) {
      const idMatch = keptById.get(entry.id);
      if (!matched.has(idMatch)) {
        const sim = jaccardFromSets(entry.tokenSet, idMatch.tokenSet);
        matched.set(idMatch, { sim, viaIdOnly: true });
      }
    }

    return matched;
  }

  function keepEntry(entry) {
    keptEntries.add(entry);
    if (entry.tokenSet.size > 0) {
      addEntryToTokenIndex(tokenIndex, entry);
    }
    if (config.dedupeById && entry.hasExplicitId) {
      keptById.set(entry.id, entry);
    }
  }

  function unkeepEntry(entry) {
    keptEntries.delete(entry);
    if (entry.tokenSet.size > 0) {
      removeEntryFromTokenIndex(tokenIndex, entry);
    }
    if (config.dedupeById && entry.hasExplicitId && keptById.get(entry.id) === entry) {
      keptById.delete(entry.id);
    }
  }

  function addEntry(entry) {
    if (entry.tokenSet.size === 0 && config.dropEmpty) {
      const record = createEmptyRemovedRecord(entry, config.clone);
      removedItems.push({ index: entry.index, score: entry.score, record });
      return {
        status: "removed",
        idea: maybeClone(entry.idea, config.clone),
        replaced: [],
        removedRecord: cloneRemovedRecord(record),
      };
    }

    const matches = findMatchesForEntry(entry);
    let blockingBest = null;
    let blockingSim = -1;
    let blockingViaIdOnly = false;

    for (const [candidate, info] of matches) {
      const candidateWins =
        candidate.score > entry.score ||
        (candidate.score === entry.score && candidate.index < entry.index);
      if (!candidateWins) {
        continue;
      }
      if (blockingBest === null) {
        blockingBest = candidate;
        blockingSim = info.sim;
        blockingViaIdOnly = info.viaIdOnly;
      } else if (!info.viaIdOnly && blockingViaIdOnly) {
        blockingBest = candidate;
        blockingSim = info.sim;
        blockingViaIdOnly = false;
      } else if (info.viaIdOnly === blockingViaIdOnly) {
        if (isBetterCandidate(candidate, info.sim, blockingBest, blockingSim)) {
          blockingBest = candidate;
          blockingSim = info.sim;
        }
      }
    }

    if (blockingBest !== null) {
      const record = createDuplicateRemovedRecord(
        entry,
        blockingBest,
        blockingSim,
        config.threshold,
        blockingViaIdOnly ? "duplicate_id" : null,
        config.clone,
      );
      removedItems.push({ index: entry.index, score: entry.score, record });
      return {
        status: "removed",
        idea: maybeClone(entry.idea, config.clone),
        replaced: [],
        removedRecord: cloneRemovedRecord(record),
      };
    }

    const replacedRecords = [];
    const toDemote = Array.from(matches.entries()).sort((a, b) =>
      compareEntriesByRank(a[0], b[0]),
    );
    for (const [demoted, info] of toDemote) {
      unkeepEntry(demoted);
      const record = createDuplicateRemovedRecord(
        demoted,
        entry,
        info.sim,
        config.threshold,
        info.viaIdOnly ? "duplicate_id" : null,
        config.clone,
      );
      removedItems.push({ index: demoted.index, score: demoted.score, record });
      replacedRecords.push(cloneRemovedRecord(record));
    }

    keepEntry(entry);
    return {
      status: "kept",
      idea: maybeClone(entry.idea, config.clone),
      replaced: replacedRecords,
      removedRecord: null,
    };
  }

  return {
    add(idea) {
      const index = nextIndex;
      nextIndex += 1;
      const entry = buildEntry(idea, index, config);
      return addEntry(entry);
    },

    addMany(ideas) {
      if (!Array.isArray(ideas)) {
        throw new TypeError("ideas must be an array");
      }
      const batchEntries = new Array(ideas.length);
      for (let i = 0; i < ideas.length; i += 1) {
        const idea = Object.hasOwn(ideas, i) ? ideas[i] : undefined;
        const index = nextIndex;
        nextIndex += 1;
        batchEntries[i] = buildEntry(idea, index, config);
      }

      batchEntries.sort(compareEntriesByRank);

      const batchKept = [];
      const batchRemoved = [];
      for (const entry of batchEntries) {
        const outcome = addEntry(entry);
        if (outcome.status === "kept") {
          batchKept.push(outcome.idea);
          for (const rep of outcome.replaced) {
            batchRemoved.push(rep);
          }
        } else if (outcome.removedRecord) {
          batchRemoved.push(outcome.removedRecord);
        }
      }

      return {
        added: ideas.length,
        kept: batchKept,
        removed: batchRemoved,
      };
    },

    snapshot() {
      const keptList = Array.from(keptEntries);
      const removedList = removedItems.slice();

      if (config.preserveOrder) {
        keptList.sort((a, b) => a.index - b.index);
        removedList.sort((a, b) => a.index - b.index);
      } else {
        keptList.sort(compareEntriesByRank);
        removedList.sort((a, b) => {
          const scoreCmp = compareScoresDesc(a.score, b.score);
          if (scoreCmp !== 0) {
            return scoreCmp;
          }
          return a.index - b.index;
        });
      }

      return {
        kept: keptList.map((entry) => maybeClone(entry.idea, config.clone)),
        removed: removedList.map((item) => cloneRemovedRecord(item.record)),
      };
    },

    stats() {
      return {
        total: nextIndex,
        kept: keptEntries.size,
        removed: removedItems.length,
      };
    },

    clear() {
      nextIndex = 0;
      keptEntries.clear();
      removedItems.length = 0;
      tokenIndex.clear();
      keptById.clear();
    },
  };
}
