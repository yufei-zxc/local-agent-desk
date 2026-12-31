const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 10;
const MIN_PAGE_SIZE = 1;
const MAX_PAGE_SIZE = 100;

const ALL_SEARCH_FIELDS = Object.freeze(['title', 'summary', 'tags', 'content']);
const VALID_SEARCH_FIELDS = new Set(ALL_SEARCH_FIELDS);
const DISALLOWED_KEY_FIELDS = new Set(['__proto__', 'constructor', 'prototype']);
const DEFAULT_WEIGHTS = Object.freeze({
  title: 4,
  tags: 3,
  summary: 2,
  content: 1,
});
const MAX_WEIGHT = 10_000;
const MAX_SCORE = 1_000_000_000;
const MAX_TERM_OCCURRENCES = 6;
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;

function getOwn(obj, key) {
  return obj !== null && typeof obj === 'object' && Object.hasOwn(obj, key)
    ? obj[key]
    : undefined;
}

function normalizeOptions(options) {
  return options !== null && typeof options === 'object' && !Array.isArray(options)
    ? options
    : {};
}

function normalizeText(value) {
  return typeof value === 'string' ? value.toLowerCase() : '';
}

function normalizeStringList(list) {
  if (!Array.isArray(list)) {
    return [];
  }
  const normalized = [];
  for (let i = 0; i < list.length; i += 1) {
    if (!(i in list)) {
      continue;
    }
    const entry = list[i];
    if (typeof entry === 'string') {
      const cleaned = entry.trim().toLowerCase();
      if (cleaned.length > 0) {
        normalized.push(cleaned);
      }
    }
  }
  return normalized;
}

function cloneValue(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return seen.get(value);
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  if (Array.isArray(value)) {
    const copy = new Array(value.length);
    seen.set(value, copy);
    for (let i = 0; i < value.length; i += 1) {
      if (i in value) {
        copy[i] = cloneValue(value[i], seen);
      }
    }
    return copy;
  }
  if (value instanceof Set) {
    const copy = new Set();
    seen.set(value, copy);
    for (const entry of value) {
      copy.add(cloneValue(entry, seen));
    }
    return copy;
  }
  if (value instanceof Map) {
    const copy = new Map();
    seen.set(value, copy);
    for (const [k, v] of value.entries()) {
      copy.set(cloneValue(k, seen), cloneValue(v, seen));
    }
    return copy;
  }

  const copy = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
  seen.set(value, copy);
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    Object.defineProperty(copy, key, {
      value: cloneValue(value[key], seen),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}

function parseQuery(query) {
  if (typeof query !== 'string') {
    return { terms: [], fullPhrase: null };
  }
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return { terms: [], fullPhrase: null };
  }

  const termSet = new Set();
  const plainTokens = [];
  let hasQuotedPhrase = false;
  let i = 0;
  const len = trimmed.length;

  while (i < len) {
    while (i < len && /\s/.test(trimmed[i])) {
      i += 1;
    }
    if (i >= len) {
      break;
    }

    if (trimmed[i] === '"') {
      const closeIdx = trimmed.indexOf('"', i + 1);
      if (closeIdx !== -1) {
        const phrase = trimmed.slice(i + 1, closeIdx).trim().toLowerCase();
        if (phrase.length > 0) {
          termSet.add(phrase);
          hasQuotedPhrase = true;
        }
        i = closeIdx + 1;
        continue;
      }
      // Unclosed quote: skip the lone delimiter and tokenize the remainder normally.
      i += 1;
      continue;
    }

    const start = i;
    while (i < len && !/\s/.test(trimmed[i]) && trimmed[i] !== '"') {
      i += 1;
    }
    const token = trimmed.slice(start, i).toLowerCase();
    if (token.length > 0) {
      termSet.add(token);
      plainTokens.push(token);
    }
  }

  const terms = [...termSet];
  const fullPhrase =
    !hasQuotedPhrase && plainTokens.length >= 2 && terms.length >= 2
      ? plainTokens.join(' ')
      : null;

  return { terms, fullPhrase };
}

function normalizeStatuses(status, statuses) {
  const allowed = new Set();
  if (typeof status === 'string') {
    const cleaned = status.trim().toLowerCase();
    if (cleaned.length > 0) {
      allowed.add(cleaned);
    }
  }
  if (Array.isArray(statuses)) {
    for (let i = 0; i < statuses.length; i += 1) {
      if (!(i in statuses)) {
        continue;
      }
      const entry = statuses[i];
      if (typeof entry === 'string') {
        const cleaned = entry.trim().toLowerCase();
        if (cleaned.length > 0) {
          allowed.add(cleaned);
        }
      }
    }
  }
  return allowed;
}

function normalizeDateField(field) {
  if (typeof field !== 'string') {
    return 'createdAt';
  }
  const cleaned = field.trim().toLowerCase();
  if (cleaned === 'updatedat') {
    return 'updatedAt';
  }
  return 'createdAt';
}

function parseTimestamp(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? (ms === 0 ? 0 : ms) : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? (value === 0 ? 0 : value) : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? (ms === 0 ? 0 : ms) : null;
  }
  return null;
}

function normalizeDateRange(dateRange) {
  if (dateRange === null || typeof dateRange !== 'object' || Array.isArray(dateRange)) {
    return null;
  }
  const from = parseTimestamp(getOwn(dateRange, 'from'));
  const to = parseTimestamp(getOwn(dateRange, 'to'));
  if (from === null && to === null) {
    return null;
  }
  return {
    field: normalizeDateField(getOwn(dateRange, 'field')),
    from,
    to,
  };
}

function normalizeFields(fields) {
  const flags = Object.create(null);
  flags.title = false;
  flags.summary = false;
  flags.tags = false;
  flags.content = false;

  let count = 0;
  if (Array.isArray(fields)) {
    for (let i = 0; i < fields.length; i += 1) {
      if (!(i in fields)) {
        continue;
      }
      const entry = fields[i];
      if (typeof entry === 'string') {
        const cleaned = entry.trim().toLowerCase();
        if (VALID_SEARCH_FIELDS.has(cleaned) && !flags[cleaned]) {
          flags[cleaned] = true;
          count += 1;
        }
      }
    }
  }

  if (count === 0) {
    flags.title = true;
    flags.summary = true;
    flags.tags = true;
    flags.content = true;
  }

  return flags;
}

function normalizeQueryMode(queryMode) {
  if (typeof queryMode === 'string' && queryMode.trim().toLowerCase() === 'or') {
    return 'or';
  }
  return 'and';
}

function normalizeSort(sortBy, sortOrder) {
  let resolvedSortBy = 'none';
  if (typeof sortBy === 'string') {
    const cleaned = sortBy.trim().toLowerCase();
    if (cleaned === 'relevance') {
      resolvedSortBy = 'relevance';
    } else if (cleaned === 'title') {
      resolvedSortBy = 'title';
    } else if (cleaned === 'createdat') {
      resolvedSortBy = 'createdAt';
    } else if (cleaned === 'updatedat') {
      resolvedSortBy = 'updatedAt';
    }
  }

  let resolvedOrder = resolvedSortBy === 'title' ? 'asc' : 'desc';
  if (typeof sortOrder === 'string') {
    const cleanedOrder = sortOrder.trim().toLowerCase();
    if (cleanedOrder === 'asc' || cleanedOrder === 'desc') {
      resolvedOrder = cleanedOrder;
    }
  }

  return { sortBy: resolvedSortBy, sortOrder: resolvedOrder };
}

function normalizeWeights(weights) {
  const resolved = Object.create(null);
  resolved.title = DEFAULT_WEIGHTS.title;
  resolved.tags = DEFAULT_WEIGHTS.tags;
  resolved.summary = DEFAULT_WEIGHTS.summary;
  resolved.content = DEFAULT_WEIGHTS.content;

  if (weights !== null && typeof weights === 'object' && !Array.isArray(weights)) {
    for (const key of ALL_SEARCH_FIELDS) {
      const value = getOwn(weights, key);
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        resolved[key] = value > MAX_WEIGHT ? MAX_WEIGHT : value === 0 ? 0 : value;
      }
    }
  }
  return resolved;
}

function normalizeDedupeMode(dedupeById) {
  if (dedupeById === true) {
    return 'first';
  }
  if (typeof dedupeById === 'string') {
    const cleaned = dedupeById.trim().toLowerCase();
    if (cleaned === 'first' || cleaned === 'last') {
      return cleaned;
    }
  }
  return null;
}

function normalizeKeyField(keyField) {
  if (typeof keyField !== 'string') {
    return 'id';
  }
  const trimmed = keyField.trim();
  if (trimmed.length === 0 || DISALLOWED_KEY_FIELDS.has(trimmed)) {
    return 'id';
  }
  return trimmed;
}

function extractDedupeKey(item, keyField) {
  const raw = getOwn(item, keyField);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? `s:${trimmed}` : null;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return `n:${raw === 0 ? 0 : raw}`;
  }
  return null;
}

function dedupeItemsInternal(source, keep, keyField) {
  if (keep === 'last') {
    const lastIndexByKey = new Map();
    for (let i = 0; i < source.length; i += 1) {
      if (!(i in source)) {
        continue;
      }
      const key = extractDedupeKey(source[i], keyField);
      if (key !== null) {
        lastIndexByKey.set(key, i);
      }
    }
    const result = [];
    for (let i = 0; i < source.length; i += 1) {
      if (!(i in source)) {
        continue;
      }
      const key = extractDedupeKey(source[i], keyField);
      if (key === null || lastIndexByKey.get(key) === i) {
        result.push(source[i]);
      }
    }
    return result;
  }

  const seenKeys = new Set();
  const result = [];
  for (let i = 0; i < source.length; i += 1) {
    if (!(i in source)) {
      continue;
    }
    const key = extractDedupeKey(source[i], keyField);
    if (key === null) {
      result.push(source[i]);
    } else if (!seenKeys.has(key)) {
      seenKeys.add(key);
      result.push(source[i]);
    }
  }
  return result;
}

function clampInt(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const intValue = Math.trunc(value);
  if (intValue < min) {
    return min;
  }
  if (intValue > max) {
    return max;
  }
  return intValue === 0 ? 0 : intValue;
}

function createItemTextReader(item) {
  let titleLower;
  let summaryLower;
  let tagsLower;
  let contentLower;

  return {
    getTitle() {
      if (titleLower === undefined) {
        titleLower = normalizeText(getOwn(item, 'title'));
      }
      return titleLower;
    },
    getSummary() {
      if (summaryLower === undefined) {
        summaryLower = normalizeText(getOwn(item, 'summary'));
      }
      return summaryLower;
    },
    getTags() {
      if (tagsLower === undefined) {
        tagsLower = [];
        const rawTags = getOwn(item, 'tags');
        if (Array.isArray(rawTags)) {
          for (let i = 0; i < rawTags.length; i += 1) {
            if (!(i in rawTags)) {
              continue;
            }
            const tag = rawTags[i];
            if (typeof tag === 'string' && tag.length > 0) {
              tagsLower.push(tag.toLowerCase());
            }
          }
        }
      }
      return tagsLower;
    },
    getContent() {
      if (contentLower === undefined) {
        contentLower = normalizeText(getOwn(item, 'content'));
      }
      return contentLower;
    },
  };
}

function createIndexedTextReader(record) {
  return {
    getTitle() {
      return record.titleLower;
    },
    getSummary() {
      return record.summaryLower;
    },
    getTags() {
      return record.tagsLower;
    },
    getContent() {
      return record.contentLower;
    },
  };
}

function anyTagIncludes(tags, term) {
  for (let i = 0; i < tags.length; i += 1) {
    if (tags[i].includes(term)) {
      return true;
    }
  }
  return false;
}

function termMatchesFields(reader, term, fieldFlags) {
  if (fieldFlags.title && reader.getTitle().includes(term)) {
    return true;
  }
  if (fieldFlags.summary && reader.getSummary().includes(term)) {
    return true;
  }
  if (fieldFlags.tags && anyTagIncludes(reader.getTags(), term)) {
    return true;
  }
  if (fieldFlags.content && reader.getContent().includes(term)) {
    return true;
  }
  return false;
}

function matchesQuery(reader, terms, queryMode, fieldFlags) {
  if (terms.length === 0) {
    return true;
  }
  if (queryMode === 'or') {
    for (let i = 0; i < terms.length; i += 1) {
      if (termMatchesFields(reader, terms[i], fieldFlags)) {
        return true;
      }
    }
    return false;
  }
  for (let i = 0; i < terms.length; i += 1) {
    if (!termMatchesFields(reader, terms[i], fieldFlags)) {
      return false;
    }
  }
  return true;
}

function matchesExcludeQuery(reader, excludeTerms, fieldFlags) {
  if (excludeTerms.length === 0) {
    return true;
  }
  for (let i = 0; i < excludeTerms.length; i += 1) {
    if (termMatchesFields(reader, excludeTerms[i], fieldFlags)) {
      return false;
    }
  }
  return true;
}

function matchesTagSet(itemTags, hasTagsArray, requiredTags, anyTags, excludedTags) {
  if (requiredTags.length === 0 && anyTags.length === 0 && excludedTags.length === 0) {
    return true;
  }
  if (!hasTagsArray) {
    return requiredTags.length === 0 && anyTags.length === 0;
  }
  for (let i = 0; i < requiredTags.length; i += 1) {
    if (!itemTags.has(requiredTags[i])) {
      return false;
    }
  }
  if (anyTags.length > 0) {
    let foundAny = false;
    for (let i = 0; i < anyTags.length; i += 1) {
      if (itemTags.has(anyTags[i])) {
        foundAny = true;
        break;
      }
    }
    if (!foundAny) {
      return false;
    }
  }
  for (let i = 0; i < excludedTags.length; i += 1) {
    if (itemTags.has(excludedTags[i])) {
      return false;
    }
  }
  return true;
}

function matchesTags(item, requiredTags, anyTags, excludedTags) {
  if (requiredTags.length === 0 && anyTags.length === 0 && excludedTags.length === 0) {
    return true;
  }
  const rawTags = getOwn(item, 'tags');
  if (!Array.isArray(rawTags)) {
    return requiredTags.length === 0 && anyTags.length === 0;
  }
  if (requiredTags.length > 0 && rawTags.length < requiredTags.length) {
    return false;
  }
  if (anyTags.length === 0 && excludedTags.length === 0 && requiredTags.length === 1) {
    const target = requiredTags[0];
    for (let i = 0; i < rawTags.length; i += 1) {
      if (!(i in rawTags)) {
        continue;
      }
      const tag = rawTags[i];
      if (typeof tag === 'string' && tag.trim().toLowerCase() === target) {
        return true;
      }
    }
    return false;
  }

  const itemTags = new Set(normalizeStringList(rawTags));
  return matchesTagSet(itemTags, true, requiredTags, anyTags, excludedTags);
}

function matchesStatusValue(normalizedStatus, allowedStatuses, excludedStatuses) {
  if (allowedStatuses.size === 0 && excludedStatuses.size === 0) {
    return true;
  }
  if (normalizedStatus === null) {
    return allowedStatuses.size === 0;
  }
  if (excludedStatuses.size > 0 && excludedStatuses.has(normalizedStatus)) {
    return false;
  }
  if (allowedStatuses.size > 0 && !allowedStatuses.has(normalizedStatus)) {
    return false;
  }
  return true;
}

function matchesStatus(item, allowedStatuses, excludedStatuses) {
  if (allowedStatuses.size === 0 && excludedStatuses.size === 0) {
    return true;
  }
  const rawStatus = getOwn(item, 'status');
  const normalizedStatus = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : null;
  return matchesStatusValue(normalizedStatus, allowedStatuses, excludedStatuses);
}

function matchesTimestampRange(ts, dateRange) {
  if (dateRange === null) {
    return true;
  }
  if (ts === null) {
    return false;
  }
  if (dateRange.from !== null && ts < dateRange.from) {
    return false;
  }
  if (dateRange.to !== null && ts > dateRange.to) {
    return false;
  }
  return true;
}

function matchesDateRange(item, dateRange) {
  if (dateRange === null) {
    return true;
  }
  const ts = parseTimestamp(getOwn(item, dateRange.field));
  return matchesTimestampRange(ts, dateRange);
}

function isWordChar(ch) {
  return ch !== undefined && WORD_CHAR_RE.test(ch);
}

function scoreTextField(text, term, weight) {
  if (weight <= 0 || text.length === 0) {
    return 0;
  }
  const firstIdx = text.indexOf(term);
  if (firstIdx === -1) {
    return 0;
  }

  let count = 0;
  let hasFullWord = false;
  let hasWordStart = false;
  let searchPos = firstIdx;

  while (searchPos !== -1 && count < MAX_TERM_OCCURRENCES) {
    count += 1;
    const startOk = searchPos === 0 || !isWordChar(text[searchPos - 1]);
    if (startOk) {
      hasWordStart = true;
      const endPos = searchPos + term.length;
      if (endPos === text.length || !isWordChar(text[endPos])) {
        hasFullWord = true;
      }
    }
    searchPos = text.indexOf(term, searchPos + term.length);
  }

  let multiplier = 1.0;
  if (hasFullWord) {
    multiplier += 0.75;
  } else if (hasWordStart) {
    multiplier += 0.35;
  }

  const trimmedText = text.trim();
  if (trimmedText === term) {
    multiplier += 1.5;
  } else if (trimmedText.startsWith(term)) {
    multiplier += 0.5;
  }

  if (count > 1) {
    multiplier += Math.min(count - 1, MAX_TERM_OCCURRENCES - 1) * 0.2;
  }

  return multiplier * weight;
}

function scoreTagsField(tags, term, weight) {
  if (weight <= 0 || tags.length === 0) {
    return 0;
  }

  let bestMultiplier = 0;
  let matchingTagCount = 0;
  const seenNormalizedTags = new Set();

  for (let i = 0; i < tags.length; i += 1) {
    const rawTag = tags[i];
    const idx = rawTag.indexOf(term);
    if (idx === -1) {
      continue;
    }
    const trimmedTag = rawTag.trim();
    const dedupeKey = trimmedTag.length > 0 ? trimmedTag : rawTag;
    if (seenNormalizedTags.has(dedupeKey)) {
      continue;
    }
    seenNormalizedTags.add(dedupeKey);
    matchingTagCount += 1;

    let multiplier = 1.0;
    if (trimmedTag === term) {
      multiplier = 2.25;
    } else if (trimmedTag.startsWith(term)) {
      multiplier = 1.6;
    } else {
      const startOk = idx === 0 || !isWordChar(rawTag[idx - 1]);
      const endPos = idx + term.length;
      const endOk = endPos === rawTag.length || !isWordChar(rawTag[endPos]);
      if (startOk && endOk) {
        multiplier = 1.75;
      } else if (startOk) {
        multiplier = 1.35;
      }
    }
    if (multiplier > bestMultiplier) {
      bestMultiplier = multiplier;
    }
  }

  if (matchingTagCount === 0) {
    return 0;
  }

  const extraTagBonus = Math.min(matchingTagCount - 1, 3) * 0.15;
  return (bestMultiplier + extraTagBonus) * weight;
}

function scoreItemWithReader(reader, parsedQuery, fieldFlags, weights) {
  const { terms, fullPhrase } = parsedQuery;
  if (terms.length === 0) {
    return 0;
  }

  let score = 0;
  let matchedTerms = 0;

  for (let i = 0; i < terms.length; i += 1) {
    const term = terms[i];
    let termScore = 0;
    let termMatched = false;

    if (fieldFlags.title) {
      const s = scoreTextField(reader.getTitle(), term, weights.title);
      if (s > 0) {
        termScore += s;
        termMatched = true;
      } else if (weights.title === 0 && reader.getTitle().includes(term)) {
        termMatched = true;
      }
    }
    if (fieldFlags.tags) {
      const s = scoreTagsField(reader.getTags(), term, weights.tags);
      if (s > 0) {
        termScore += s;
        termMatched = true;
      } else if (weights.tags === 0 && anyTagIncludes(reader.getTags(), term)) {
        termMatched = true;
      }
    }
    if (fieldFlags.summary) {
      const s = scoreTextField(reader.getSummary(), term, weights.summary);
      if (s > 0) {
        termScore += s;
        termMatched = true;
      } else if (weights.summary === 0 && reader.getSummary().includes(term)) {
        termMatched = true;
      }
    }
    if (fieldFlags.content) {
      const s = scoreTextField(reader.getContent(), term, weights.content);
      if (s > 0) {
        termScore += s;
        termMatched = true;
      } else if (weights.content === 0 && reader.getContent().includes(term)) {
        termMatched = true;
      }
    }

    if (termMatched) {
      matchedTerms += 1;
      score += termScore;
      if (score >= MAX_SCORE) {
        score = MAX_SCORE;
      }
    }
  }

  if (matchedTerms === 0) {
    return 0;
  }

  if (terms.length > 1) {
    score += (matchedTerms / terms.length) * 4;
    if (matchedTerms === terms.length) {
      score += 2;
    }
  }

  if (fullPhrase !== null) {
    if (fieldFlags.title && weights.title > 0 && reader.getTitle().includes(fullPhrase)) {
      score += 1.5 * weights.title;
    }
    if (fieldFlags.summary && weights.summary > 0 && reader.getSummary().includes(fullPhrase)) {
      score += 1.0 * weights.summary;
    }
    if (fieldFlags.content && weights.content > 0 && reader.getContent().includes(fullPhrase)) {
      score += 0.75 * weights.content;
    }
  }

  if (!Number.isFinite(score) || score >= MAX_SCORE) {
    return MAX_SCORE;
  }
  const rounded = Math.round(score * 1e6) / 1e6;
  return rounded === 0 ? 0 : rounded;
}

function compareNullableValues(aKey, bKey, aIndex, bIndex, dir) {
  if (aKey === null && bKey === null) {
    return aIndex - bIndex;
  }
  if (aKey === null) {
    return 1;
  }
  if (bKey === null) {
    return -1;
  }
  if (aKey < bKey) {
    return -1 * dir;
  }
  if (aKey > bKey) {
    return 1 * dir;
  }
  return aIndex - bIndex;
}

function parseSearchOptions(options) {
  const opts = normalizeOptions(options);
  const parsedQuery = parseQuery(getOwn(opts, 'query'));
  const parsedExclude = parseQuery(getOwn(opts, 'excludeQuery'));
  const queryMode = normalizeQueryMode(getOwn(opts, 'queryMode'));
  const fieldFlags = normalizeFields(getOwn(opts, 'fields'));

  const requiredTags = [...new Set(normalizeStringList(getOwn(opts, 'tags')))];
  const anyTags = [...new Set(normalizeStringList(getOwn(opts, 'anyTags')))];
  const excludedTags = [...new Set(normalizeStringList(getOwn(opts, 'excludeTags')))];

  const allowedStatuses = normalizeStatuses(getOwn(opts, 'status'), getOwn(opts, 'statuses'));
  const excludedStatuses = new Set(normalizeStringList(getOwn(opts, 'excludeStatuses')));

  const dateRange = normalizeDateRange(getOwn(opts, 'dateRange'));
  const { sortBy, sortOrder } = normalizeSort(getOwn(opts, 'sortBy'), getOwn(opts, 'sortOrder'));
  const dedupeMode = normalizeDedupeMode(getOwn(opts, 'dedupeById'));
  const needRelevanceScore = sortBy === 'relevance' && parsedQuery.terms.length > 0;
  const weights = needRelevanceScore ? normalizeWeights(getOwn(opts, 'weights')) : null;

  return {
    opts,
    parsedQuery,
    parsedExclude,
    queryMode,
    fieldFlags,
    requiredTags,
    anyTags,
    excludedTags,
    allowedStatuses,
    excludedStatuses,
    dateRange,
    sortBy,
    sortOrder,
    dedupeMode,
    needRelevanceScore,
    weights,
  };
}

function paginateAndClone(orderedItems, opts) {
  const total = orderedItems.length;
  const pageSize = clampInt(
    getOwn(opts, 'pageSize'),
    DEFAULT_PAGE_SIZE,
    MIN_PAGE_SIZE,
    MAX_PAGE_SIZE
  );
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const maxPage = totalPages > 0 ? totalPages : DEFAULT_PAGE;
  const page = clampInt(getOwn(opts, 'page'), DEFAULT_PAGE, DEFAULT_PAGE, maxPage);

  const start = (page - 1) * pageSize;
  const end = Math.min(start + pageSize, total);
  const pagedItems = [];
  for (let i = start; i < end; i += 1) {
    pagedItems.push(cloneValue(orderedItems[i]));
  }

  return {
    items: pagedItems,
    total,
    page,
    pageSize,
    totalPages,
  };
}

function formatFacetBuckets(countMap, topN) {
  const entries = [];
  for (const [value, count] of countMap.entries()) {
    entries.push({ value, count });
  }
  entries.sort((a, b) => {
    if (a.count !== b.count) {
      return b.count - a.count;
    }
    if (a.value < b.value) {
      return -1;
    }
    if (a.value > b.value) {
      return 1;
    }
    return 0;
  });
  if (typeof topN === 'number' && Number.isFinite(topN)) {
    const limit = Math.max(0, Math.trunc(topN));
    return entries.slice(0, limit);
  }
  return entries;
}

/**
 * Compute a deterministic weighted relevance score for a single archive item.
 *
 * @param {object} item
 * @param {string} query
 * @param {object} [options]
 * @param {string[]} [options.fields]
 * @param {{ title?: number, tags?: number, summary?: number, content?: number }} [options.weights]
 * @returns {number}
 */
export function scoreArchiveItem(item, query, options = {}) {
  if (item === null || typeof item !== 'object') {
    return 0;
  }
  const opts = normalizeOptions(options);
  const parsedQuery = parseQuery(query);
  if (parsedQuery.terms.length === 0) {
    return 0;
  }
  const fieldFlags = normalizeFields(getOwn(opts, 'fields'));
  const weights = normalizeWeights(getOwn(opts, 'weights'));
  const reader = createItemTextReader(item);
  return scoreItemWithReader(reader, parsedQuery, fieldFlags, weights);
}

/**
 * Deduplicate archive items by id (or safe keyField) without mutating inputs
 * and returning defensively cloned items.
 *
 * @param {Array<object>} items
 * @param {object} [options]
 * @param {'first'|'last'} [options.keep='first']
 * @param {string} [options.keyField='id']
 * @returns {Array<object>}
 */
export function dedupeArchiveItems(items, options = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }
  const opts = normalizeOptions(options);
  const keep = normalizeDedupeMode(getOwn(opts, 'keep')) ?? 'first';
  const keyField = normalizeKeyField(getOwn(opts, 'keyField'));
  const deduped = dedupeItemsInternal(items, keep, keyField);
  return deduped.map((item) => cloneValue(item));
}

/**
 * Search, filter, rank/sort, and paginate inspiration archive items without mutating inputs
 * or exposing mutable references to source items.
 *
 * @param {Array<object>} items
 * @param {object} [options]
 * @param {string} [options.query]
 * @param {'and'|'or'} [options.queryMode='and']
 * @param {string} [options.excludeQuery]
 * @param {string[]} [options.fields]
 * @param {string[]} [options.tags]
 * @param {string[]} [options.anyTags]
 * @param {string[]} [options.excludeTags]
 * @param {string} [options.status]
 * @param {string[]} [options.statuses]
 * @param {string[]} [options.excludeStatuses]
 * @param {{ field?: 'createdAt'|'updatedAt', from?: string|number|Date, to?: string|number|Date }} [options.dateRange]
 * @param {'none'|'relevance'|'title'|'createdAt'|'updatedAt'} [options.sortBy='none']
 * @param {'asc'|'desc'} [options.sortOrder]
 * @param {{ title?: number, tags?: number, summary?: number, content?: number }} [options.weights]
 * @param {boolean|'first'|'last'} [options.dedupeById=false]
 * @param {number} [options.page=1]
 * @param {number} [options.pageSize=10]
 * @returns {{ items: Array<object>, total: number, page: number, pageSize: number, totalPages: number }}
 */
export function searchArchive(items, options = {}) {
  const rawSource = Array.isArray(items) ? items : [];
  const parsed = parseSearchOptions(options);
  const source =
    parsed.dedupeMode !== null
      ? dedupeItemsInternal(rawSource, parsed.dedupeMode, 'id')
      : rawSource;

  const needTextReader =
    parsed.parsedQuery.terms.length > 0 || parsed.parsedExclude.terms.length > 0;

  const matched = [];
  for (let i = 0; i < source.length; i += 1) {
    if (!(i in source)) {
      continue;
    }
    const item = source[i];
    if (!matchesStatus(item, parsed.allowedStatuses, parsed.excludedStatuses)) {
      continue;
    }
    if (!matchesDateRange(item, parsed.dateRange)) {
      continue;
    }
    if (!matchesTags(item, parsed.requiredTags, parsed.anyTags, parsed.excludedTags)) {
      continue;
    }
    if (needTextReader) {
      const reader = createItemTextReader(item);
      if (!matchesExcludeQuery(reader, parsed.parsedExclude.terms, parsed.fieldFlags)) {
        continue;
      }
      if (!matchesQuery(reader, parsed.parsedQuery.terms, parsed.queryMode, parsed.fieldFlags)) {
        continue;
      }
      if (parsed.needRelevanceScore) {
        matched.push({
          item,
          index: i,
          score: scoreItemWithReader(reader, parsed.parsedQuery, parsed.fieldFlags, parsed.weights),
        });
        continue;
      }
    }
    matched.push(item);
  }

  let orderedItems;
  if (parsed.needRelevanceScore) {
    const dir = parsed.sortOrder === 'asc' ? 1 : -1;
    matched.sort((a, b) => compareNullableValues(a.score, b.score, a.index, b.index, dir));
    orderedItems = matched.map((entry) => entry.item);
  } else if (parsed.sortBy === 'title') {
    const dir = parsed.sortOrder === 'desc' ? -1 : 1;
    const decorated = matched.map((item, index) => {
      const rawTitle = getOwn(item, 'title');
      const cleaned = typeof rawTitle === 'string' ? rawTitle.trim().toLowerCase() : '';
      return { item, index, key: cleaned.length > 0 ? cleaned : null };
    });
    decorated.sort((a, b) => compareNullableValues(a.key, b.key, a.index, b.index, dir));
    orderedItems = decorated.map((entry) => entry.item);
  } else if (parsed.sortBy === 'createdAt' || parsed.sortBy === 'updatedAt') {
    const dir = parsed.sortOrder === 'asc' ? 1 : -1;
    const decorated = matched.map((item, index) => ({
      item,
      index,
      key: parseTimestamp(getOwn(item, parsed.sortBy)),
    }));
    decorated.sort((a, b) => compareNullableValues(a.key, b.key, a.index, b.index, dir));
    orderedItems = decorated.map((entry) => entry.item);
  } else {
    orderedItems = matched;
  }

  return paginateAndClone(orderedItems, parsed.opts);
}

/**
 * Compute deterministic tag and status facet counts across archive items matching
 * the provided filter options.
 *
 * @param {Array<object>} items
 * @param {object} [options]
 * @param {number} [options.topN]
 * @returns {{ total: number, tags: Array<{ value: string, count: number }>, statuses: Array<{ value: string, count: number }> }}
 */
export function getArchiveFacets(items, options = {}) {
  const rawSource = Array.isArray(items) ? items : [];
  const parsed = parseSearchOptions(options);
  const source =
    parsed.dedupeMode !== null
      ? dedupeItemsInternal(rawSource, parsed.dedupeMode, 'id')
      : rawSource;

  const needTextReader =
    parsed.parsedQuery.terms.length > 0 || parsed.parsedExclude.terms.length > 0;
  const tagCounts = new Map();
  const statusCounts = new Map();
  let total = 0;

  for (let i = 0; i < source.length; i += 1) {
    if (!(i in source)) {
      continue;
    }
    const item = source[i];
    if (!matchesStatus(item, parsed.allowedStatuses, parsed.excludedStatuses)) {
      continue;
    }
    if (!matchesDateRange(item, parsed.dateRange)) {
      continue;
    }
    if (!matchesTags(item, parsed.requiredTags, parsed.anyTags, parsed.excludedTags)) {
      continue;
    }
    if (needTextReader) {
      const reader = createItemTextReader(item);
      if (!matchesExcludeQuery(reader, parsed.parsedExclude.terms, parsed.fieldFlags)) {
        continue;
      }
      if (!matchesQuery(reader, parsed.parsedQuery.terms, parsed.queryMode, parsed.fieldFlags)) {
        continue;
      }
    }

    total += 1;
    const rawTags = getOwn(item, 'tags');
    if (Array.isArray(rawTags)) {
      const uniqueItemTags = new Set(normalizeStringList(rawTags));
      for (const tag of uniqueItemTags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
    const rawStatus = getOwn(item, 'status');
    if (typeof rawStatus === 'string') {
      const cleanedStatus = rawStatus.trim().toLowerCase();
      if (cleanedStatus.length > 0) {
        statusCounts.set(cleanedStatus, (statusCounts.get(cleanedStatus) ?? 0) + 1);
      }
    }
  }

  const topN = getOwn(parsed.opts, 'topN');
  return {
    total,
    tags: formatFacetBuckets(tagCounts, topN),
    statuses: formatFacetBuckets(statusCounts, topN),
  };
}

/**
 * Build a reusable, snapshot-isolated search index for fast repeated searches
 * and facet queries over large archives.
 *
 * @param {Array<object>} items
 * @param {object} [options]
 * @param {boolean|'first'|'last'} [options.dedupeById=false]
 * @returns {{ readonly size: number, search: (options?: object) => { items: Array<object>, total: number, page: number, pageSize: number, totalPages: number }, facets: (options?: object) => { total: number, tags: Array<{ value: string, count: number }>, statuses: Array<{ value: string, count: number }> } }}
 */
export function createArchiveIndex(items, options = {}) {
  const rawSource = Array.isArray(items) ? items : [];
  const initOpts = normalizeOptions(options);
  const initDedupe = normalizeDedupeMode(getOwn(initOpts, 'dedupeById'));
  const baseItems =
    initDedupe !== null ? dedupeItemsInternal(rawSource, initDedupe, 'id') : rawSource;

  const records = [];
  for (let i = 0; i < baseItems.length; i += 1) {
    if (!(i in baseItems)) {
      continue;
    }
    const snapshot = cloneValue(baseItems[i]);
    const titleLower = normalizeText(getOwn(snapshot, 'title'));
    const titleTrimmed = titleLower.trim();
    const rawTags = getOwn(snapshot, 'tags');
    const hasTagsArray = Array.isArray(rawTags);
    const tagsLower = [];
    const tagSet = new Set();
    if (hasTagsArray) {
      for (let j = 0; j < rawTags.length; j += 1) {
        if (!(j in rawTags)) {
          continue;
        }
        const tag = rawTags[j];
        if (typeof tag === 'string' && tag.length > 0) {
          const lower = tag.toLowerCase();
          tagsLower.push(lower);
          const cleaned = lower.trim();
          if (cleaned.length > 0) {
            tagSet.add(cleaned);
          }
        }
      }
    }
    const rawStatus = getOwn(snapshot, 'status');
    const statusNorm = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : null;

    records.push({
      item: snapshot,
      idKey: extractDedupeKey(snapshot, 'id'),
      titleLower,
      titleSortKey: titleTrimmed.length > 0 ? titleTrimmed : null,
      summaryLower: normalizeText(getOwn(snapshot, 'summary')),
      contentLower: normalizeText(getOwn(snapshot, 'content')),
      tagsLower,
      tagSet,
      hasTagsArray,
      statusNorm,
      createdAtTs: parseTimestamp(getOwn(snapshot, 'createdAt')),
      updatedAtTs: parseTimestamp(getOwn(snapshot, 'updatedAt')),
    });
  }

  function selectActiveRecords(dedupeMode) {
    if (dedupeMode === null) {
      return records;
    }
    if (dedupeMode === 'last') {
      const lastIndexByKey = new Map();
      for (let i = 0; i < records.length; i += 1) {
        const key = records[i].idKey;
        if (key !== null) {
          lastIndexByKey.set(key, i);
        }
      }
      const selected = [];
      for (let i = 0; i < records.length; i += 1) {
        const key = records[i].idKey;
        if (key === null || lastIndexByKey.get(key) === i) {
          selected.push(records[i]);
        }
      }
      return selected;
    }
    const seen = new Set();
    const selected = [];
    for (let i = 0; i < records.length; i += 1) {
      const key = records[i].idKey;
      if (key === null) {
        selected.push(records[i]);
      } else if (!seen.has(key)) {
        seen.add(key);
        selected.push(records[i]);
      }
    }
    return selected;
  }

  function search(searchOptions = {}) {
    const parsed = parseSearchOptions(searchOptions);
    const activeRecords = selectActiveRecords(parsed.dedupeMode);
    const needTextReader =
      parsed.parsedQuery.terms.length > 0 || parsed.parsedExclude.terms.length > 0;

    const matched = [];
    for (let i = 0; i < activeRecords.length; i += 1) {
      const record = activeRecords[i];
      if (!matchesStatusValue(record.statusNorm, parsed.allowedStatuses, parsed.excludedStatuses)) {
        continue;
      }
      if (parsed.dateRange !== null) {
        const ts =
          parsed.dateRange.field === 'updatedAt' ? record.updatedAtTs : record.createdAtTs;
        if (!matchesTimestampRange(ts, parsed.dateRange)) {
          continue;
        }
      }
      if (
        !matchesTagSet(
          record.tagSet,
          record.hasTagsArray,
          parsed.requiredTags,
          parsed.anyTags,
          parsed.excludedTags
        )
      ) {
        continue;
      }
      if (needTextReader) {
        const reader = createIndexedTextReader(record);
        if (!matchesExcludeQuery(reader, parsed.parsedExclude.terms, parsed.fieldFlags)) {
          continue;
        }
        if (!matchesQuery(reader, parsed.parsedQuery.terms, parsed.queryMode, parsed.fieldFlags)) {
          continue;
        }
        if (parsed.needRelevanceScore) {
          matched.push({
            item: record.item,
            index: i,
            score: scoreItemWithReader(
              reader,
              parsed.parsedQuery,
              parsed.fieldFlags,
              parsed.weights
            ),
          });
          continue;
        }
      }
      matched.push(record);
    }

    let orderedItems;
    if (parsed.needRelevanceScore) {
      const dir = parsed.sortOrder === 'asc' ? 1 : -1;
      matched.sort((a, b) => compareNullableValues(a.score, b.score, a.index, b.index, dir));
      orderedItems = matched.map((entry) => entry.item);
    } else if (parsed.sortBy === 'title') {
      const dir = parsed.sortOrder === 'desc' ? -1 : 1;
      const decorated = matched.map((record, index) => ({
        item: record.item,
        index,
        key: record.titleSortKey,
      }));
      decorated.sort((a, b) => compareNullableValues(a.key, b.key, a.index, b.index, dir));
      orderedItems = decorated.map((entry) => entry.item);
    } else if (parsed.sortBy === 'createdAt' || parsed.sortBy === 'updatedAt') {
      const dir = parsed.sortOrder === 'asc' ? 1 : -1;
      const useUpdated = parsed.sortBy === 'updatedAt';
      const decorated = matched.map((record, index) => ({
        item: record.item,
        index,
        key: useUpdated ? record.updatedAtTs : record.createdAtTs,
      }));
      decorated.sort((a, b) => compareNullableValues(a.key, b.key, a.index, b.index, dir));
      orderedItems = decorated.map((entry) => entry.item);
    } else {
      orderedItems = matched.map((record) => record.item);
    }

    return paginateAndClone(orderedItems, parsed.opts);
  }

  function facets(facetOptions = {}) {
    const parsed = parseSearchOptions(facetOptions);
    const activeRecords = selectActiveRecords(parsed.dedupeMode);
    const needTextReader =
      parsed.parsedQuery.terms.length > 0 || parsed.parsedExclude.terms.length > 0;
    const tagCounts = new Map();
    const statusCounts = new Map();
    let total = 0;

    for (let i = 0; i < activeRecords.length; i += 1) {
      const record = activeRecords[i];
      if (!matchesStatusValue(record.statusNorm, parsed.allowedStatuses, parsed.excludedStatuses)) {
        continue;
      }
      if (parsed.dateRange !== null) {
        const ts =
          parsed.dateRange.field === 'updatedAt' ? record.updatedAtTs : record.createdAtTs;
        if (!matchesTimestampRange(ts, parsed.dateRange)) {
          continue;
        }
      }
      if (
        !matchesTagSet(
          record.tagSet,
          record.hasTagsArray,
          parsed.requiredTags,
          parsed.anyTags,
          parsed.excludedTags
        )
      ) {
        continue;
      }
      if (needTextReader) {
        const reader = createIndexedTextReader(record);
        if (!matchesExcludeQuery(reader, parsed.parsedExclude.terms, parsed.fieldFlags)) {
          continue;
        }
        if (!matchesQuery(reader, parsed.parsedQuery.terms, parsed.queryMode, parsed.fieldFlags)) {
          continue;
        }
      }

      total += 1;
      for (const tag of record.tagSet) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
      if (record.statusNorm !== null && record.statusNorm.length > 0) {
        statusCounts.set(record.statusNorm, (statusCounts.get(record.statusNorm) ?? 0) + 1);
      }
    }

    const topN = getOwn(parsed.opts, 'topN');
    return {
      total,
      tags: formatFacetBuckets(tagCounts, topN),
      statuses: formatFacetBuckets(statusCounts, topN),
    };
  }

  return Object.freeze({
    get size() {
      return records.length;
    },
    search,
    facets,
  });
}
