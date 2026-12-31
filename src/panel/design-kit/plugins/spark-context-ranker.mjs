const MS_PER_DAY = 24 * 60 * 60 * 1000;
const TOKEN_REGEX = /\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu;
const DIGITS_ONLY_REGEX = /^\d+$/;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ITEM_TEXT_FIELDS = ['title', 'tags', 'keywords', 'summary', 'content', 'body', 'text'];
const TAG_LIKE_FIELDS = new Set(['tags', 'keywords']);
const MULTI_FIELD_CORROBORATION_FACTOR = 0.35;

export const DEFAULT_WEIGHTS = Object.freeze({
  keyword: 0.55,
  recency: 0.25,
  status: 0.2,
});

export const DEFAULT_STATUS_WEIGHTS = Object.freeze({
  pinned: 1.0,
  active: 0.9,
  in_progress: 0.85,
  open: 0.8,
  draft: 0.6,
  paused: 0.5,
  done: 0.4,
  completed: 0.4,
  archived: 0.2,
  dismissed: 0.1,
});

export const DEFAULT_FIELD_WEIGHTS = Object.freeze({
  title: 1.0,
  tags: 0.95,
  keywords: 0.95,
  summary: 0.85,
  content: 0.7,
  body: 0.7,
  text: 0.7,
});

const INTERNAL_STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'in',
  'on',
  'at',
  'to',
  'for',
  'of',
  'with',
  'by',
  'from',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'as',
  'it',
  'its',
  'this',
  'that',
  'these',
  'those',
  'into',
  'about',
  'over',
  'after',
  'before',
]);

const readonlyStopWords = new Set(INTERNAL_STOP_WORDS);
Object.defineProperties(readonlyStopWords, {
  add: {
    value() {
      throw new TypeError('DEFAULT_STOP_WORDS is read-only');
    },
  },
  delete: {
    value() {
      throw new TypeError('DEFAULT_STOP_WORDS is read-only');
    },
  },
  clear: {
    value() {
      throw new TypeError('DEFAULT_STOP_WORDS is read-only');
    },
  },
});

export const DEFAULT_STOP_WORDS = Object.freeze(readonlyStopWords);

export const DEFAULT_HALF_LIFE_DAYS = 14;
export const DEFAULT_STATUS_FALLBACK = 0.5;
export const DEFAULT_PHRASE_BOOST = 0.15;
export const DEFAULT_PREFIX_MATCH_WEIGHT = 0.65;
export const DEFAULT_MIN_PREFIX_LENGTH = 3;
export const DEFAULT_TAG_AFFINITY_BOOST = 0.1;
export const DEFAULT_STOP_WORD_WEIGHT = 0.25;

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function getOwn(obj, key) {
  return hasOwn(obj, key) ? obj[key] : undefined;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPlainObject(value) {
  if (!isRecord(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function clamp01(value) {
  if (!isFiniteNumber(value) || value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function defineDataProperty(target, key, value) {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

function cloneSafe(value, seen = null) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  if (Array.isArray(value)) {
    const tracker = seen ?? new WeakMap();
    if (tracker.has(value)) return tracker.get(value);
    const copy = new Array(value.length);
    tracker.set(value, copy);
    for (let i = 0; i < value.length; i += 1) {
      if (hasOwn(value, i)) {
        copy[i] = cloneSafe(value[i], tracker);
      }
    }
    return copy;
  }
  if (value instanceof Set) {
    const tracker = seen ?? new WeakMap();
    if (tracker.has(value)) return tracker.get(value);
    const copy = new Set();
    tracker.set(value, copy);
    for (const entry of value) {
      copy.add(cloneSafe(entry, tracker));
    }
    return copy;
  }
  if (value instanceof Map) {
    const tracker = seen ?? new WeakMap();
    if (tracker.has(value)) return tracker.get(value);
    const copy = new Map();
    tracker.set(value, copy);
    for (const [k, v] of value) {
      copy.set(cloneSafe(k, tracker), cloneSafe(v, tracker));
    }
    return copy;
  }
  if (isPlainObject(value)) {
    const tracker = seen ?? new WeakMap();
    if (tracker.has(value)) return tracker.get(value);
    const proto = Object.getPrototypeOf(value);
    const copy = proto === null ? Object.create(null) : {};
    tracker.set(value, copy);
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      defineDataProperty(copy, key, cloneSafe(value[key], tracker));
    }
    return copy;
  }
  return value;
}

function normalizeStatusKey(status) {
  if (typeof status !== 'string') return '';
  return status.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function parseTimestampMs(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (isFiniteNumber(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function resolveNowMs(now) {
  if (now === undefined || now === null) {
    return Date.now();
  }
  const parsed = parseTimestampMs(now);
  return parsed === null ? Date.now() : parsed;
}

function buildStatusWeightMap(customStatusWeights) {
  const map = Object.create(null);
  for (const [key, value] of Object.entries(DEFAULT_STATUS_WEIGHTS)) {
    map[key] = value;
  }
  if (isRecord(customStatusWeights)) {
    for (const [key, value] of Object.entries(customStatusWeights)) {
      const normalized = normalizeStatusKey(key);
      if (normalized && !DANGEROUS_KEYS.has(normalized) && isFiniteNumber(value)) {
        map[normalized] = clamp01(value);
      }
    }
  }
  return map;
}

function resolveFieldWeights(customFieldWeights) {
  const map = Object.create(null);
  for (let i = 0; i < ITEM_TEXT_FIELDS.length; i += 1) {
    const field = ITEM_TEXT_FIELDS[i];
    map[field] = DEFAULT_FIELD_WEIGHTS[field];
  }
  if (isRecord(customFieldWeights)) {
    for (const [key, value] of Object.entries(customFieldWeights)) {
      const normalized = typeof key === 'string' ? key.trim().toLowerCase() : '';
      if (
        normalized &&
        !DANGEROUS_KEYS.has(normalized) &&
        hasOwn(DEFAULT_FIELD_WEIGHTS, normalized) &&
        isFiniteNumber(value)
      ) {
        map[normalized] = clamp01(value);
      }
    }
  }
  return map;
}

function resolveWeights(customWeights) {
  const raw = {
    keyword: DEFAULT_WEIGHTS.keyword,
    recency: DEFAULT_WEIGHTS.recency,
    status: DEFAULT_WEIGHTS.status,
  };
  if (isRecord(customWeights)) {
    for (const key of ['keyword', 'recency', 'status']) {
      const val = getOwn(customWeights, key);
      if (isFiniteNumber(val)) {
        raw[key] = val <= 0 ? 0 : val;
      }
    }
  }

  const maxWeight = Math.max(raw.keyword, raw.recency, raw.status);
  if (maxWeight <= 0) {
    return { keyword: 0, recency: 0, status: 0, total: 0 };
  }

  const rawTotal = raw.keyword + raw.recency + raw.status;
  if (Number.isFinite(rawTotal) && rawTotal >= 1e-300) {
    return {
      keyword: raw.keyword / rawTotal,
      recency: raw.recency / rawTotal,
      status: raw.status / rawTotal,
      total: 1,
    };
  }

  // Rescale by maxWeight to avoid IEEE-754 overflow or subnormal underflow
  const sk = raw.keyword / maxWeight;
  const sr = raw.recency / maxWeight;
  const ss = raw.status / maxWeight;
  const scaledTotal = sk + sr + ss;
  return {
    keyword: sk / scaledTotal,
    recency: sr / scaledTotal,
    status: ss / scaledTotal,
    total: 1,
  };
}

function tokenizeString(str) {
  if (typeof str !== 'string' || !str) return null;
  return str.toLowerCase().match(TOKEN_REGEX);
}

function addBigramsFromTokens(tokens, targetSet) {
  for (let i = 0; i < tokens.length - 1; i += 1) {
    targetSet.add(`${tokens[i]}\0${tokens[i + 1]}`);
  }
}

/**
 * Extracts normalized lowercase tokens from a string or array of strings.
 * Splits ASCII/Unicode words on punctuation and tokenizes Han characters individually
 * so partial overlap works reliably without external dependencies.
 */
export function tokenize(input) {
  if (typeof input === 'string') {
    const matches = tokenizeString(input);
    return matches ? matches.slice() : [];
  }
  if (Array.isArray(input)) {
    const tokens = [];
    for (let i = 0; i < input.length; i += 1) {
      const matches = tokenizeString(input[i]);
      if (matches) {
        for (let j = 0; j < matches.length; j += 1) {
          tokens.push(matches[j]);
        }
      }
    }
    return tokens;
  }
  return [];
}

function ingestQueryValue(value, tokens, bigrams, tagTokens, isTagField) {
  if (typeof value === 'string') {
    const matches = tokenizeString(value);
    if (!matches) return;
    for (let i = 0; i < matches.length; i += 1) {
      const token = matches[i];
      tokens.add(token);
      if (isTagField) tagTokens.add(token);
    }
    if (matches.length > 1) {
      addBigramsFromTokens(matches, bigrams);
    }
    return;
  }
  if (Array.isArray(value) || value instanceof Set) {
    for (const entry of value) {
      const matches = tokenizeString(entry);
      if (!matches) continue;
      for (let i = 0; i < matches.length; i += 1) {
        const token = matches[i];
        tokens.add(token);
        if (isTagField) tagTokens.add(token);
      }
      if (matches.length > 1) {
        addBigramsFromTokens(matches, bigrams);
      }
    }
  }
}

function buildQueryTokenWeights(tokens, dampenStopWords, stopWordWeight) {
  const tokenWeights = new Map();
  if (tokens.size === 0) {
    return tokenWeights;
  }

  let hasContentWord = false;
  if (dampenStopWords) {
    for (const token of tokens) {
      if (!INTERNAL_STOP_WORDS.has(token)) {
        hasContentWord = true;
        break;
      }
    }
  }

  for (const token of tokens) {
    const weight =
      dampenStopWords && hasContentWord && INTERNAL_STOP_WORDS.has(token) ? stopWordWeight : 1;
    tokenWeights.set(token, weight);
  }
  return tokenWeights;
}

function extractQueryProfile(context, prepared) {
  const tokens = new Set();
  const bigrams = new Set();
  const tagTokens = new Set();

  if (typeof context === 'string' || Array.isArray(context) || context instanceof Set) {
    ingestQueryValue(context, tokens, bigrams, tagTokens, false);
  } else if (isRecord(context)) {
    for (const field of ['query', 'text', 'keywords', 'tags']) {
      if (hasOwn(context, field)) {
        ingestQueryValue(context[field], tokens, bigrams, tagTokens, TAG_LIKE_FIELDS.has(field));
      }
    }
  }

  const tokenWeights = buildQueryTokenWeights(
    tokens,
    prepared.dampenStopWords,
    prepared.stopWordWeight,
  );

  return { tokens, tokenWeights, bigrams, tagTokens };
}

function ingestPlainInputProfile(input, collectBigrams) {
  const tokenMap = new Map();
  const bigrams = new Set();
  const tagTokens = new Set();

  const processEntry = (entry) => {
    const matches = tokenizeString(entry);
    if (!matches) return;
    for (let i = 0; i < matches.length; i += 1) {
      const token = matches[i];
      if (!tokenMap.has(token)) {
        tokenMap.set(token, { bestWeight: 1, fieldCount: 1, inTagField: false, fields: null });
      }
    }
    if (collectBigrams && matches.length > 1) {
      addBigramsFromTokens(matches, bigrams);
    }
  };

  if (typeof input === 'string') {
    processEntry(input);
  } else if (Array.isArray(input) || input instanceof Set) {
    for (const entry of input) {
      processEntry(entry);
    }
  }

  return { tokenMap, bigrams, tagTokens, byFirstChar: null };
}

function extractItemProfile(item, fieldWeights, collectBigrams, trackFields = false) {
  const tokenMap = new Map();
  const bigrams = new Set();
  const tagTokens = new Set();

  if (!isRecord(item)) {
    return { tokenMap, bigrams, tagTokens, byFirstChar: null };
  }

  for (let f = 0; f < ITEM_TEXT_FIELDS.length; f += 1) {
    const field = ITEM_TEXT_FIELDS[f];
    if (!hasOwn(item, field)) continue;

    const rawValue = item[field];
    const weight = fieldWeights[field];
    const isTagField = TAG_LIKE_FIELDS.has(field);
    const seenInField = new Set();

    const recordMatches = (matches) => {
      for (let i = 0; i < matches.length; i += 1) {
        const token = matches[i];
        if (isTagField) tagTokens.add(token);
        if (!seenInField.has(token)) {
          seenInField.add(token);
          const existing = tokenMap.get(token);
          if (existing) {
            existing.fieldCount += 1;
            if (weight > existing.bestWeight) existing.bestWeight = weight;
            if (isTagField) existing.inTagField = true;
            if (trackFields && existing.fields) existing.fields.add(field);
          } else {
            tokenMap.set(token, {
              bestWeight: weight,
              fieldCount: 1,
              inTagField: isTagField,
              fields: trackFields ? new Set([field]) : null,
            });
          }
        }
      }
      if (collectBigrams && matches.length > 1) {
        addBigramsFromTokens(matches, bigrams);
      }
    };

    if (typeof rawValue === 'string') {
      const matches = tokenizeString(rawValue);
      if (matches) recordMatches(matches);
    } else if (Array.isArray(rawValue)) {
      for (let i = 0; i < rawValue.length; i += 1) {
        const matches = tokenizeString(rawValue[i]);
        if (matches) recordMatches(matches);
      }
    }
  }

  return { tokenMap, bigrams, tagTokens, byFirstChar: null };
}

function getPrefixBucket(itemProfile, firstChar) {
  if (itemProfile.byFirstChar === null) {
    const index = new Map();
    for (const [token, info] of itemProfile.tokenMap) {
      if (DIGITS_ONLY_REGEX.test(token) || token.length === 0) continue;
      const ch = token[0];
      let list = index.get(ch);
      if (!list) {
        list = [];
        index.set(ch, list);
      }
      list.push([token, info]);
    }
    itemProfile.byFirstChar = index;
  }
  return itemProfile.byFirstChar.get(firstChar) ?? null;
}

function extractItemTimestampMs(item) {
  if (!isRecord(item)) {
    return null;
  }
  for (const field of ['updatedAt', 'timestamp', 'createdAt']) {
    if (hasOwn(item, field)) {
      const parsed = parseTimestampMs(item[field]);
      if (parsed !== null) {
        return parsed;
      }
    }
  }
  return null;
}

function effectiveFieldScore(info, isDirectTagMatch) {
  let fieldScore = info.bestWeight;
  if (isDirectTagMatch) {
    fieldScore = Math.max(fieldScore, 1);
  } else if (info.fieldCount >= 2) {
    fieldScore += (1 - fieldScore) * MULTI_FIELD_CORROBORATION_FACTOR;
  }
  return fieldScore;
}

function findBestPrefixMatch(queryToken, itemProfile, prefixMatchWeight, minPrefixLength) {
  if (
    prefixMatchWeight <= 0 ||
    queryToken.length < minPrefixLength ||
    DIGITS_ONLY_REGEX.test(queryToken)
  ) {
    return null;
  }

  const bucket = getPrefixBucket(itemProfile, queryToken[0]);
  if (!bucket) return null;

  const minReverseLength = Math.max(4, minPrefixLength);
  let bestQuality = 0;
  let bestWeightedScore = 0;
  let bestToken = null;
  let bestInfo = null;

  for (let i = 0; i < bucket.length; i += 1) {
    const [itemToken, info] = bucket[i];

    let lenRatio = 0;
    if (itemToken.startsWith(queryToken)) {
      lenRatio = queryToken.length / itemToken.length;
    } else if (
      itemToken.length >= minReverseLength &&
      queryToken.startsWith(itemToken) &&
      itemToken.length / queryToken.length >= 0.5
    ) {
      lenRatio = itemToken.length / queryToken.length;
    } else {
      continue;
    }

    const quality = prefixMatchWeight * (0.5 + 0.5 * lenRatio);
    const weighted = quality * effectiveFieldScore(info, false);
    if (weighted > bestWeightedScore) {
      bestWeightedScore = weighted;
      bestQuality = quality;
      bestToken = itemToken;
      bestInfo = info;
    }
  }

  if (bestWeightedScore <= 0) return null;
  return { quality: bestQuality, weightedScore: bestWeightedScore, matchedToken: bestToken, info: bestInfo };
}

function scoreKeywordProfile(itemProfile, queryProfile, idfWeights, prepared, collectDetails = false) {
  if (queryProfile.tokens.size === 0 || itemProfile.tokenMap.size === 0) {
    return collectDetails
      ? {
          score: 0,
          matchedKeywords: [],
          exactMatches: [],
          prefixMatches: [],
          matchedFields: [],
          phraseRatio: 0,
          tagAffinityRatio: 0,
        }
      : { score: 0, matchedKeywords: [] };
  }

  const matchedKeywords = [];
  const exactMatches = collectDetails ? [] : null;
  const prefixMatches = collectDetails ? [] : null;
  const matchedFieldsSet = collectDetails ? new Set() : null;

  let totalQueryWeight = 0;
  let matchedQueryWeight = 0;
  let effectiveOverlap = 0;

  for (const qToken of queryProfile.tokens) {
    const baseWeight = queryProfile.tokenWeights.get(qToken) ?? 1;
    const idfMultiplier = idfWeights ? (idfWeights.get(qToken) ?? 1) : 1;
    const qWeight = baseWeight * idfMultiplier;
    totalQueryWeight += qWeight;

    const exactInfo = itemProfile.tokenMap.get(qToken);
    if (exactInfo) {
      const isDirectTagMatch = exactInfo.inTagField && queryProfile.tagTokens.has(qToken);
      const fieldScore = effectiveFieldScore(exactInfo, isDirectTagMatch);
      matchedQueryWeight += qWeight * fieldScore;
      effectiveOverlap += 1;
      matchedKeywords.push(qToken);
      if (collectDetails) {
        exactMatches.push(qToken);
        if (exactInfo.fields) {
          for (const f of exactInfo.fields) matchedFieldsSet.add(f);
        }
      }
    } else {
      const prefixHit = findBestPrefixMatch(
        qToken,
        itemProfile,
        prepared.prefixMatchWeight,
        prepared.minPrefixLength,
      );
      if (prefixHit) {
        matchedQueryWeight += qWeight * prefixHit.weightedScore;
        effectiveOverlap += prefixHit.quality;
        matchedKeywords.push(qToken);
        if (collectDetails) {
          prefixMatches.push({
            queryToken: qToken,
            matchedToken: prefixHit.matchedToken,
            quality: prefixHit.quality,
          });
          if (prefixHit.info && prefixHit.info.fields) {
            for (const f of prefixHit.info.fields) matchedFieldsSet.add(f);
          }
        }
      }
    }
  }

  if (matchedKeywords.length === 0 || !Number.isFinite(totalQueryWeight) || totalQueryWeight <= 0) {
    return collectDetails
      ? {
          score: 0,
          matchedKeywords: [],
          exactMatches: [],
          prefixMatches: [],
          matchedFields: [],
          phraseRatio: 0,
          tagAffinityRatio: 0,
        }
      : { score: 0, matchedKeywords: [] };
  }

  matchedKeywords.sort();

  const weightedCoverage = clamp01(matchedQueryWeight / totalQueryWeight);
  const unionSize = queryProfile.tokens.size + itemProfile.tokenMap.size - effectiveOverlap;
  const jaccard = unionSize > 0 ? clamp01(effectiveOverlap / unionSize) : 0;
  let score = clamp01(0.8 * weightedCoverage + 0.2 * jaccard);

  let phraseRatio = 0;
  if (
    prepared.phraseBoost > 0 &&
    queryProfile.bigrams.size > 0 &&
    itemProfile.bigrams.size > 0
  ) {
    let matchedBigrams = 0;
    for (const bigram of queryProfile.bigrams) {
      if (itemProfile.bigrams.has(bigram)) {
        matchedBigrams += 1;
      }
    }
    if (matchedBigrams > 0) {
      phraseRatio = matchedBigrams / queryProfile.bigrams.size;
      if (score < 1) {
        score = clamp01(score + prepared.phraseBoost * phraseRatio * (1 - score));
      }
    }
  }

  let tagAffinityRatio = 0;
  if (
    prepared.tagAffinityBoost > 0 &&
    queryProfile.tagTokens.size > 0 &&
    itemProfile.tagTokens.size > 0
  ) {
    let matchedTags = 0;
    for (const tagToken of queryProfile.tagTokens) {
      if (itemProfile.tagTokens.has(tagToken)) {
        matchedTags += 1;
      }
    }
    if (matchedTags > 0) {
      tagAffinityRatio = matchedTags / queryProfile.tagTokens.size;
      if (score < 1) {
        score = clamp01(score + prepared.tagAffinityBoost * tagAffinityRatio * (1 - score));
      }
    }
  }

  if (!collectDetails) {
    return { score, matchedKeywords };
  }

  exactMatches.sort();
  prefixMatches.sort((a, b) => (a.queryToken < b.queryToken ? -1 : a.queryToken > b.queryToken ? 1 : 0));
  const matchedFields = Array.from(matchedFieldsSet).sort();

  return {
    score,
    matchedKeywords,
    exactMatches,
    prefixMatches,
    matchedFields,
    phraseRatio,
    tagAffinityRatio,
  };
}

function prepareKeywordOptions(options = {}) {
  const opts = isRecord(options) ? options : {};
  const fieldWeightsVal = getOwn(opts, 'fieldWeights');
  const phraseBoostVal = getOwn(opts, 'phraseBoost');
  const prefixMatchWeightVal = getOwn(opts, 'prefixMatchWeight');
  const minPrefixLengthVal = getOwn(opts, 'minPrefixLength');
  const tagAffinityBoostVal = getOwn(opts, 'tagAffinityBoost');
  const dampenStopWordsVal = getOwn(opts, 'dampenStopWords');
  const stopWordWeightVal = getOwn(opts, 'stopWordWeight');
  const useIdfVal = getOwn(opts, 'useIdf');

  return {
    fieldWeights: resolveFieldWeights(fieldWeightsVal),
    phraseBoost: isFiniteNumber(phraseBoostVal)
      ? clamp01(phraseBoostVal)
      : DEFAULT_PHRASE_BOOST,
    prefixMatchWeight: isFiniteNumber(prefixMatchWeightVal)
      ? clamp01(prefixMatchWeightVal)
      : DEFAULT_PREFIX_MATCH_WEIGHT,
    minPrefixLength:
      isFiniteNumber(minPrefixLengthVal) && minPrefixLengthVal >= 1
        ? Math.min(Math.floor(minPrefixLengthVal), Number.MAX_SAFE_INTEGER)
        : DEFAULT_MIN_PREFIX_LENGTH,
    tagAffinityBoost: isFiniteNumber(tagAffinityBoostVal)
      ? clamp01(tagAffinityBoostVal)
      : DEFAULT_TAG_AFFINITY_BOOST,
    dampenStopWords: typeof dampenStopWordsVal === 'boolean' ? dampenStopWordsVal : true,
    stopWordWeight: isFiniteNumber(stopWordWeightVal)
      ? clamp01(stopWordWeightVal)
      : DEFAULT_STOP_WORD_WEIGHT,
    useIdf: typeof useIdfVal === 'boolean' ? useIdfVal : true,
  };
}

/**
 * Computes keyword overlap in [0, 1] using a weighted blend of query coverage (80%)
 * and Jaccard similarity (20%), enhanced with stop-word dampening, prefix matching,
 * and contiguous phrase boost.
 */
export function computeKeywordOverlap(itemInput, queryInput, options = {}) {
  const kwOpts = prepareKeywordOptions(options);
  const queryProfile = extractQueryProfile(queryInput, kwOpts);
  const collectBigrams = kwOpts.phraseBoost > 0 && queryProfile.bigrams.size > 0;
  const itemProfile = ingestPlainInputProfile(itemInput, collectBigrams);
  return scoreKeywordProfile(itemProfile, queryProfile, null, kwOpts);
}

function computeAgeDays(tsMs, nowMs) {
  // Dividing before subtraction prevents IEEE-754 overflow for extreme finite timestamps
  const deltaDays = nowMs / MS_PER_DAY - tsMs / MS_PER_DAY;
  if (!Number.isFinite(deltaDays)) {
    return deltaDays > 0 ? Infinity : 0;
  }
  return deltaDays <= 0 ? 0 : deltaDays;
}

function computeRecencyScorePrepared(timestamp, nowMs, halfLifeDays, missingRecencyScore) {
  const tsMs = parseTimestampMs(timestamp);
  if (tsMs === null) {
    return missingRecencyScore;
  }
  const ageDays = computeAgeDays(tsMs, nowMs);
  if (ageDays <= 0) {
    return 1;
  }
  const exponent = ageDays / halfLifeDays;
  if (!Number.isFinite(exponent)) {
    return 0;
  }
  return clamp01(Math.pow(0.5, exponent));
}

/**
 * Computes exponential half-life freshness decay in [0, 1].
 */
export function computeRecencyScore(timestamp, options = {}) {
  const opts = isRecord(options) ? options : {};
  const nowMs = resolveNowMs(getOwn(opts, 'now'));
  const halfLifeVal = getOwn(opts, 'halfLifeDays');
  const halfLifeDays =
    isFiniteNumber(halfLifeVal) && halfLifeVal > 0 ? halfLifeVal : DEFAULT_HALF_LIFE_DAYS;
  const missingVal = getOwn(opts, 'missingRecencyScore');
  const missingRecencyScore = isFiniteNumber(missingVal) ? clamp01(missingVal) : 0;

  return computeRecencyScorePrepared(timestamp, nowMs, halfLifeDays, missingRecencyScore);
}

function computeStatusWeightFromMap(status, map, fallback) {
  const key = normalizeStatusKey(status);
  if (!key || DANGEROUS_KEYS.has(key)) {
    return fallback;
  }
  return hasOwn(map, key) ? map[key] : fallback;
}

/**
 * Computes normalized status weight in [0, 1].
 */
export function computeStatusWeight(status, options = {}) {
  const opts = isRecord(options) ? options : {};
  const map = buildStatusWeightMap(getOwn(opts, 'statusWeights'));
  const fallbackVal = getOwn(opts, 'defaultStatusWeight');
  const fallback = isFiniteNumber(fallbackVal) ? clamp01(fallbackVal) : DEFAULT_STATUS_FALLBACK;

  return computeStatusWeightFromMap(status, map, fallback);
}

function scoreWithPreparedOptions(item, itemProfile, queryProfile, idfWeights, prepared, cloneItem = true) {
  let keyword = 0;
  let matchedKeywords = [];
  if (queryProfile.tokens.size > 0) {
    const profile =
      itemProfile ??
      extractItemProfile(
        item,
        prepared.fieldWeights,
        prepared.phraseBoost > 0 && queryProfile.bigrams.size > 0,
      );
    const overlap = scoreKeywordProfile(profile, queryProfile, idfWeights, prepared);
    keyword = overlap.score;
    matchedKeywords = overlap.matchedKeywords;
  }

  const tsMs = extractItemTimestampMs(item);
  const recency = computeRecencyScorePrepared(
    tsMs,
    prepared.nowMs,
    prepared.halfLifeDays,
    prepared.missingRecencyScore,
  );

  const statusValue = isRecord(item) ? getOwn(item, 'status') : undefined;
  const status = computeStatusWeightFromMap(statusValue, prepared.statusMap, prepared.statusFallback);

  const w = prepared.weights;
  const score =
    w.total === 0 ? 0 : clamp01(w.keyword * keyword + w.recency * recency + w.status * status);

  return {
    item: cloneItem ? cloneSafe(item) : item,
    score,
    breakdown: {
      keyword,
      recency,
      status,
    },
    matchedKeywords,
  };
}

function prepareOptions(options = {}) {
  const opts = isRecord(options) ? options : {};
  const nowMs = resolveNowMs(getOwn(opts, 'now'));
  const halfLifeVal = getOwn(opts, 'halfLifeDays');
  const halfLifeDays =
    isFiniteNumber(halfLifeVal) && halfLifeVal > 0 ? halfLifeVal : DEFAULT_HALF_LIFE_DAYS;
  const missingVal = getOwn(opts, 'missingRecencyScore');
  const missingRecencyScore = isFiniteNumber(missingVal) ? clamp01(missingVal) : 0;
  const statusMap = buildStatusWeightMap(getOwn(opts, 'statusWeights'));
  const defaultStatusVal = getOwn(opts, 'defaultStatusWeight');
  const statusFallback = isFiniteNumber(defaultStatusVal)
    ? clamp01(defaultStatusVal)
    : DEFAULT_STATUS_FALLBACK;
  const minScoreVal = getOwn(opts, 'minScore');
  const limitVal = getOwn(opts, 'limit');
  const dedupeVal = getOwn(opts, 'deduplicateById');
  const kwOpts = prepareKeywordOptions(opts);

  return {
    nowMs,
    halfLifeDays,
    missingRecencyScore,
    statusMap,
    statusFallback,
    weights: resolveWeights(getOwn(opts, 'weights')),
    minScore: isFiniteNumber(minScoreVal) ? minScoreVal : null,
    limit: isFiniteNumber(limitVal)
      ? Math.min(Math.floor(limitVal), Number.MAX_SAFE_INTEGER)
      : null,
    deduplicateById: typeof dedupeVal === 'boolean' ? dedupeVal : false,
    ...kwOpts,
  };
}

function extractItemDedupeKey(item) {
  if (!isRecord(item) || !hasOwn(item, 'id')) {
    return null;
  }
  const id = item.id;
  if (typeof id === 'string' && id.length > 0) {
    return `s:${id}`;
  }
  if (isFiniteNumber(id)) {
    return `n:${id}`;
  }
  return null;
}

function deduplicateScoredEntries(entries) {
  const seenIds = new Set();
  const deduped = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const key = extractItemDedupeKey(entry.result.item);
    if (key === null) {
      deduped.push(entry);
    } else if (!seenIds.has(key)) {
      seenIds.add(key);
      deduped.push(entry);
    }
  }
  return deduped;
}

function finalizeRankedResults(scored, prepared) {
  const filtered =
    prepared.minScore === null
      ? scored
      : scored.filter((entry) => entry.result.score >= prepared.minScore);

  filtered.sort((a, b) => {
    if (b.result.score !== a.result.score) {
      return b.result.score - a.result.score;
    }
    return a.index - b.index;
  });

  const unique = prepared.deduplicateById ? deduplicateScoredEntries(filtered) : filtered;
  const sliced = prepared.limit === null ? unique : unique.slice(0, prepared.limit);

  const output = new Array(sliced.length);
  for (let i = 0; i < sliced.length; i += 1) {
    const res = sliced[i].result;
    output[i] = {
      item: cloneSafe(res.item),
      score: res.score,
      breakdown: {
        keyword: res.breakdown.keyword,
        recency: res.breakdown.recency,
        status: res.breakdown.status,
      },
      matchedKeywords: res.matchedKeywords.slice(),
    };
  }
  return output;
}

function computeIdfWeightsFromProfiles(profiles, queryTokens) {
  const dfCounts = new Map();
  for (const qToken of queryTokens) {
    dfCounts.set(qToken, 0);
  }
  for (let i = 0; i < profiles.length; i += 1) {
    const tokenMap = profiles[i].tokenMap;
    for (const qToken of queryTokens) {
      if (tokenMap.has(qToken)) {
        dfCounts.set(qToken, dfCounts.get(qToken) + 1);
      }
    }
  }
  const idfWeights = new Map();
  const totalDocs = profiles.length;
  for (const [token, df] of dfCounts) {
    idfWeights.set(token, 1 + Math.log((totalDocs + 1) / (df + 1)));
  }
  return idfWeights;
}

/**
 * Scores a single context item against the given query/context.
 */
export function scoreContextItem(item, context = '', options = {}) {
  const prepared = prepareOptions(options);
  const queryProfile = extractQueryProfile(context, prepared);
  return scoreWithPreparedOptions(item, null, queryProfile, null, prepared, true);
}

/**
 * Scores a single context item and returns detailed scoring diagnostics
 * alongside the exact same score, breakdown, and matchedKeywords as scoreContextItem.
 */
export function explainContextScore(item, context = '', options = {}) {
  const prepared = prepareOptions(options);
  const queryProfile = extractQueryProfile(context, prepared);

  let overlap = {
    score: 0,
    matchedKeywords: [],
    exactMatches: [],
    prefixMatches: [],
    matchedFields: [],
    phraseRatio: 0,
    tagAffinityRatio: 0,
  };

  if (queryProfile.tokens.size > 0) {
    const profile = extractItemProfile(
      item,
      prepared.fieldWeights,
      prepared.phraseBoost > 0 && queryProfile.bigrams.size > 0,
      true,
    );
    overlap = scoreKeywordProfile(profile, queryProfile, null, prepared, true);
  }

  const tsMs = extractItemTimestampMs(item);
  const ageDays = tsMs === null ? null : computeAgeDays(tsMs, prepared.nowMs);
  const recency = computeRecencyScorePrepared(
    tsMs,
    prepared.nowMs,
    prepared.halfLifeDays,
    prepared.missingRecencyScore,
  );

  const statusValue = isRecord(item) ? getOwn(item, 'status') : undefined;
  const normalizedStatus = normalizeStatusKey(statusValue);
  const resolvedStatus =
    normalizedStatus && !DANGEROUS_KEYS.has(normalizedStatus) ? normalizedStatus : null;
  const status = computeStatusWeightFromMap(statusValue, prepared.statusMap, prepared.statusFallback);

  const w = prepared.weights;
  const keywordContribution = w.total === 0 ? 0 : w.keyword * overlap.score;
  const recencyContribution = w.total === 0 ? 0 : w.recency * recency;
  const statusContribution = w.total === 0 ? 0 : w.status * status;
  const score =
    w.total === 0 ? 0 : clamp01(keywordContribution + recencyContribution + statusContribution);

  return {
    item: cloneSafe(item),
    score,
    breakdown: {
      keyword: overlap.score,
      recency,
      status,
    },
    matchedKeywords: overlap.matchedKeywords,
    details: {
      weights: {
        keyword: w.keyword,
        recency: w.recency,
        status: w.status,
      },
      weightedContributions: {
        keyword: keywordContribution,
        recency: recencyContribution,
        status: statusContribution,
      },
      exactMatches: overlap.exactMatches,
      prefixMatches: overlap.prefixMatches,
      matchedFields: overlap.matchedFields,
      phraseRatio: overlap.phraseRatio,
      tagAffinityRatio: overlap.tagAffinityRatio,
      ageDays,
      resolvedStatus,
    },
  };
}

/**
 * Scores and stably sorts context items in descending order of relevance score.
 * Does not mutate the input array or its items, and returns defensive clones.
 */
export function rankContextItems(items, context = '', options = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }

  const prepared = prepareOptions(options);
  if (prepared.limit !== null && prepared.limit <= 0) {
    return [];
  }

  const queryProfile = extractQueryProfile(context, prepared);
  const collectBigrams = prepared.phraseBoost > 0 && queryProfile.bigrams.size > 0;
  const computeIdf =
    prepared.useIdf && items.length >= 2 && queryProfile.tokens.size >= 2;

  let profiles = null;
  let idfWeights = null;

  if (computeIdf) {
    profiles = new Array(items.length);
    for (let i = 0; i < items.length; i += 1) {
      profiles[i] = extractItemProfile(items[i], prepared.fieldWeights, collectBigrams);
    }
    idfWeights = computeIdfWeightsFromProfiles(profiles, queryProfile.tokens);
  }

  const scored = new Array(items.length);
  for (let i = 0; i < items.length; i += 1) {
    scored[i] = {
      index: i,
      result: scoreWithPreparedOptions(
        items[i],
        profiles ? profiles[i] : null,
        queryProfile,
        idfWeights,
        prepared,
        false,
      ),
    };
  }

  return finalizeRankedResults(scored, prepared);
}

/**
 * Ranks the same item corpus against multiple context queries efficiently,
 * pre-extracting item profiles once and using a single consistent `now` snapshot.
 */
export function rankContextBatch(items, contexts, options = {}) {
  if (!Array.isArray(contexts) || contexts.length === 0) {
    return [];
  }

  const prepared = prepareOptions(options);
  if (!Array.isArray(items) || items.length === 0 || (prepared.limit !== null && prepared.limit <= 0)) {
    return contexts.map(() => []);
  }

  const queryProfiles = new Array(contexts.length);
  let anyBigrams = false;
  let anyTokens = false;
  for (let c = 0; c < contexts.length; c += 1) {
    const qp = extractQueryProfile(contexts[c], prepared);
    queryProfiles[c] = qp;
    if (qp.tokens.size > 0) anyTokens = true;
    if (prepared.phraseBoost > 0 && qp.bigrams.size > 0) anyBigrams = true;
  }

  const profiles = anyTokens ? new Array(items.length) : null;
  const recencyScores = new Array(items.length);
  const statusScores = new Array(items.length);

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (profiles) {
      profiles[i] = extractItemProfile(item, prepared.fieldWeights, anyBigrams);
    }
    const tsMs = extractItemTimestampMs(item);
    recencyScores[i] = computeRecencyScorePrepared(
      tsMs,
      prepared.nowMs,
      prepared.halfLifeDays,
      prepared.missingRecencyScore,
    );
    const statusValue = isRecord(item) ? getOwn(item, 'status') : undefined;
    statusScores[i] = computeStatusWeightFromMap(
      statusValue,
      prepared.statusMap,
      prepared.statusFallback,
    );
  }

  const w = prepared.weights;
  const results = new Array(contexts.length);

  for (let c = 0; c < contexts.length; c += 1) {
    const qp = queryProfiles[c];
    const idfWeights =
      prepared.useIdf && items.length >= 2 && qp.tokens.size >= 2
        ? computeIdfWeightsFromProfiles(profiles, qp.tokens)
        : null;

    const scored = new Array(items.length);
    for (let i = 0; i < items.length; i += 1) {
      let keyword = 0;
      let matchedKeywords = [];
      if (qp.tokens.size > 0) {
        const overlap = scoreKeywordProfile(profiles[i], qp, idfWeights, prepared);
        keyword = overlap.score;
        matchedKeywords = overlap.matchedKeywords;
      }
      const recency = recencyScores[i];
      const status = statusScores[i];
      const score =
        w.total === 0 ? 0 : clamp01(w.keyword * keyword + w.recency * recency + w.status * status);

      scored[i] = {
        index: i,
        result: {
          item: items[i],
          score,
          breakdown: { keyword, recency, status },
          matchedKeywords,
        },
      };
    }

    results[c] = finalizeRankedResults(scored, prepared);
  }

  return results;
}

function mergeRecordField(baseVal, overrideVal) {
  if (isRecord(baseVal) && isRecord(overrideVal)) {
    const merged = Object.create(null);
    for (const [k, v] of Object.entries(baseVal)) {
      if (!DANGEROUS_KEYS.has(k)) merged[k] = v;
    }
    for (const [k, v] of Object.entries(overrideVal)) {
      if (!DANGEROUS_KEYS.has(k)) merged[k] = v;
    }
    return merged;
  }
  return overrideVal;
}

function mergeOptions(baseOpts, overrideOpts) {
  const hasBase = isRecord(baseOpts);
  const hasOverride = isRecord(overrideOpts);
  if (!hasBase && !hasOverride) return {};
  if (!hasBase) return cloneSafe(overrideOpts);
  if (!hasOverride) return cloneSafe(baseOpts);

  const merged = cloneSafe(baseOpts);
  const nestedMergeKeys = new Set(['weights', 'statusWeights', 'fieldWeights']);
  for (const [key, value] of Object.entries(overrideOpts)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    if (nestedMergeKeys.has(key) && hasOwn(merged, key)) {
      defineDataProperty(merged, key, mergeRecordField(merged[key], value));
    } else {
      defineDataProperty(merged, key, cloneSafe(value));
    }
  }
  return merged;
}

function exportPlainMap(nullProtoMap) {
  const out = {};
  for (const [k, v] of Object.entries(nullProtoMap)) {
    out[k] = v;
  }
  return out;
}

/**
 * Creates a reusable ranker with defensively captured default options.
 * Mutating input options or returned results/configs cannot affect the ranker.
 */
export function createContextRanker(defaultOptions = {}) {
  const capturedDefaults = isRecord(defaultOptions) ? cloneSafe(defaultOptions) : {};

  return Object.freeze({
    score(item, context = '', overrideOptions = {}) {
      return scoreContextItem(item, context, mergeOptions(capturedDefaults, overrideOptions));
    },
    rank(items, context = '', overrideOptions = {}) {
      return rankContextItems(items, context, mergeOptions(capturedDefaults, overrideOptions));
    },
    rankBatch(items, contexts, overrideOptions = {}) {
      return rankContextBatch(items, contexts, mergeOptions(capturedDefaults, overrideOptions));
    },
    explain(item, context = '', overrideOptions = {}) {
      return explainContextScore(item, context, mergeOptions(capturedDefaults, overrideOptions));
    },
    getConfig() {
      const prepared = prepareOptions(capturedDefaults);
      return {
        weights: {
          keyword: prepared.weights.keyword,
          recency: prepared.weights.recency,
          status: prepared.weights.status,
        },
        halfLifeDays: prepared.halfLifeDays,
        missingRecencyScore: prepared.missingRecencyScore,
        defaultStatusWeight: prepared.statusFallback,
        statusWeights: exportPlainMap(prepared.statusMap),
        fieldWeights: exportPlainMap(prepared.fieldWeights),
        phraseBoost: prepared.phraseBoost,
        prefixMatchWeight: prepared.prefixMatchWeight,
        minPrefixLength: prepared.minPrefixLength,
        tagAffinityBoost: prepared.tagAffinityBoost,
        dampenStopWords: prepared.dampenStopWords,
        stopWordWeight: prepared.stopWordWeight,
        useIdf: prepared.useIdf,
        deduplicateById: prepared.deduplicateById,
        minScore: prepared.minScore,
        limit: prepared.limit,
      };
    },
  });
}
