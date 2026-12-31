export const REASON_CODES = Object.freeze({
  INVALID_IDEA: 'INVALID_IDEA',
  LOW_SCORE: 'LOW_SCORE',
  LOW_NOVELTY: 'LOW_NOVELTY',
  HIGH_EFFORT: 'HIGH_EFFORT',
  DUPLICATE_TAG_COOLDOWN: 'DUPLICATE_TAG_COOLDOWN',
  DAILY_LIMIT_REACHED: 'DAILY_LIMIT_REACHED',
});

export const DEFAULT_OPTIONS = Object.freeze({
  minScore: 60,
  minNovelty: 0.3,
  maxEffort: 4,
  cooldownMs: 24 * 60 * 60 * 1000,
  dailyLimit: 5,
});

const REASON_CODE_LIST = Object.freeze(Object.values(REASON_CODES));

const SCORE_MIN = 0;
const SCORE_MAX = 100;
const NOVELTY_MIN = 0;
const NOVELTY_MAX = 1;
const EFFORT_MIN = 1;
const EFFORT_MAX = 5;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MIN_SAFE = -Number.MAX_SAFE_INTEGER;

const PRIORITY_WEIGHTS = Object.freeze({
  score: 0.5,
  novelty: 0.3,
  inverseEffort: 0.2,
});

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getOwn(obj, key) {
  if (!isRecord(obj)) {
    return undefined;
  }
  try {
    return Object.hasOwn(obj, key) ? obj[key] : undefined;
  } catch {
    return undefined;
  }
}

function safeArrayLength(arr) {
  try {
    const len = arr.length;
    if (typeof len !== 'number' || !Number.isFinite(len) || len <= 0) {
      return 0;
    }
    return Math.floor(Math.min(len, MAX_SAFE));
  } catch {
    return 0;
  }
}

function safeGetIndex(arr, index) {
  try {
    return arr[index];
  } catch {
    return undefined;
  }
}

function clampNumber(value, min, max, fallback) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return fallback;
  }
  let result = value;
  if (result === Infinity || result > max) {
    result = max;
  } else if (result === -Infinity || result < min) {
    result = min;
  }
  return result === 0 ? 0 : result;
}

function clampTimestamp(value, fallback) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return fallback;
  }
  return clampNumber(value, MIN_SAFE, MAX_SAFE, fallback);
}

function normalizeString(value, fallback = '') {
  if (typeof value !== 'string') {
    return fallback;
  }
  return value.trim();
}

function normalizeTags(rawTags) {
  if (!Array.isArray(rawTags)) {
    return [];
  }
  const len = safeArrayLength(rawTags);
  const seen = new Map();
  const normalized = [];
  for (let i = 0; i < len; i += 1) {
    const entry = safeGetIndex(rawTags, i);
    if (typeof entry !== 'string') {
      continue;
    }
    const tag = entry.trim().toLowerCase();
    if (tag.length === 0 || seen.has(tag)) {
      continue;
    }
    seen.set(tag, true);
    normalized.push(tag);
  }
  return normalized;
}

function normalizeOptions(rawOptions) {
  const opts = isRecord(rawOptions) ? rawOptions : null;
  const minScore = clampNumber(
    getOwn(opts, 'minScore'),
    SCORE_MIN,
    SCORE_MAX,
    DEFAULT_OPTIONS.minScore,
  );
  const minNovelty = clampNumber(
    getOwn(opts, 'minNovelty'),
    NOVELTY_MIN,
    NOVELTY_MAX,
    DEFAULT_OPTIONS.minNovelty,
  );
  const maxEffort = clampNumber(
    getOwn(opts, 'maxEffort'),
    EFFORT_MIN,
    EFFORT_MAX,
    DEFAULT_OPTIONS.maxEffort,
  );
  const cooldownMs = clampNumber(
    getOwn(opts, 'cooldownMs'),
    0,
    MAX_SAFE,
    DEFAULT_OPTIONS.cooldownMs,
  );
  const dailyLimit = Math.floor(
    clampNumber(
      getOwn(opts, 'dailyLimit'),
      0,
      MAX_SAFE,
      DEFAULT_OPTIONS.dailyLimit,
    ),
  );
  const rawNow = getOwn(opts, 'now');
  const nowFn = typeof rawNow === 'function' ? rawNow : () => Date.now();

  return Object.freeze({
    minScore,
    minNovelty,
    maxEffort,
    cooldownMs,
    dailyLimit,
    now: nowFn,
  });
}

function readNow(nowFn) {
  try {
    const value = nowFn();
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return Date.now();
    }
    return clampTimestamp(value, Date.now());
  } catch {
    return Date.now();
  }
}

function normalizeIdea(rawIdea) {
  if (!isRecord(rawIdea)) {
    return null;
  }
  const id = normalizeString(getOwn(rawIdea, 'id'), '');
  const title = normalizeString(getOwn(rawIdea, 'title'), '');
  const score = clampNumber(getOwn(rawIdea, 'score'), SCORE_MIN, SCORE_MAX, SCORE_MIN);
  const novelty = clampNumber(getOwn(rawIdea, 'novelty'), NOVELTY_MIN, NOVELTY_MAX, NOVELTY_MIN);
  const effort = clampNumber(getOwn(rawIdea, 'effort'), EFFORT_MIN, EFFORT_MAX, EFFORT_MAX);
  const tags = normalizeTags(getOwn(rawIdea, 'tags'));
  const createdAt = clampTimestamp(getOwn(rawIdea, 'createdAt'), 0);
  const source = normalizeString(getOwn(rawIdea, 'source'), '');

  return {
    id,
    title,
    score,
    novelty,
    effort,
    tags,
    createdAt,
    source,
  };
}

function buildRecentTagMap(rawContext, currentTime, cooldownMs) {
  const recentTags = new Map();
  if (!isRecord(rawContext) || cooldownMs <= 0) {
    return recentTags;
  }
  const recentList = getOwn(rawContext, 'recentInitiatives');
  if (!Array.isArray(recentList)) {
    return recentTags;
  }
  const len = safeArrayLength(recentList);
  for (let i = 0; i < len; i += 1) {
    const item = safeGetIndex(recentList, i);
    if (!isRecord(item)) {
      continue;
    }
    const rawStartedAt = getOwn(item, 'startedAt');
    if (typeof rawStartedAt !== 'number' || !Number.isFinite(rawStartedAt)) {
      continue;
    }
    const age = currentTime - rawStartedAt;
    if (!Number.isFinite(age) || age < 0 || age >= cooldownMs) {
      continue;
    }
    const tags = normalizeTags(getOwn(item, 'tags'));
    for (let j = 0; j < tags.length; j += 1) {
      const tag = tags[j];
      const existing = recentTags.get(tag);
      if (existing === undefined || rawStartedAt > existing) {
        recentTags.set(tag, rawStartedAt);
      }
    }
  }
  return recentTags;
}

function readTodayCount(rawContext) {
  if (!isRecord(rawContext)) {
    return 0;
  }
  return Math.floor(clampNumber(getOwn(rawContext, 'todayCount'), 0, MAX_SAFE, 0));
}

function prepareContext(rawContext, currentTime, cooldownMs) {
  return {
    recentTagMap: buildRecentTagMap(rawContext, currentTime, cooldownMs),
    todayCount: readTodayCount(rawContext),
  };
}

function computePriority(score, novelty, effort) {
  const scoreNorm = score / SCORE_MAX;
  const noveltyNorm = novelty;
  const inverseEffortNorm = (EFFORT_MAX - effort) / (EFFORT_MAX - EFFORT_MIN);
  const weighted =
    (PRIORITY_WEIGHTS.score * scoreNorm +
      PRIORITY_WEIGHTS.novelty * noveltyNorm +
      PRIORITY_WEIGHTS.inverseEffort * inverseEffortNorm) *
    100;
  const rounded = Math.round(weighted * 100) / 100;
  return clampNumber(rounded, 0, 100, 0);
}

function evaluateWithPrepared(rawIdea, prepared, config) {
  const idea = normalizeIdea(rawIdea);
  if (idea === null) {
    return {
      result: {
        qualified: false,
        reasons: [REASON_CODES.INVALID_IDEA],
        priority: 0,
      },
      idea: null,
      overlappingTags: [],
      todayCount: prepared.todayCount,
    };
  }

  const reasons = [];
  if (idea.score < config.minScore) {
    reasons.push(REASON_CODES.LOW_SCORE);
  }
  if (idea.novelty < config.minNovelty) {
    reasons.push(REASON_CODES.LOW_NOVELTY);
  }
  if (idea.effort > config.maxEffort) {
    reasons.push(REASON_CODES.HIGH_EFFORT);
  }

  const overlappingTags = [];
  if (prepared.recentTagMap.size > 0 && idea.tags.length > 0) {
    for (let i = 0; i < idea.tags.length; i += 1) {
      const tag = idea.tags[i];
      if (prepared.recentTagMap.has(tag)) {
        overlappingTags.push(tag);
      }
    }
  }
  if (overlappingTags.length > 0) {
    reasons.push(REASON_CODES.DUPLICATE_TAG_COOLDOWN);
  }

  if (prepared.todayCount >= config.dailyLimit) {
    reasons.push(REASON_CODES.DAILY_LIMIT_REACHED);
  }

  const priority = computePriority(idea.score, idea.novelty, idea.effort);

  return {
    result: {
      qualified: reasons.length === 0,
      reasons,
      priority,
    },
    idea,
    overlappingTags,
    todayCount: prepared.todayCount,
  };
}

function createReasonCountsMap() {
  const map = new Map();
  for (let i = 0; i < REASON_CODE_LIST.length; i += 1) {
    map.set(REASON_CODE_LIST[i], 0);
  }
  return map;
}

function mapToPlainCounts(countsMap) {
  const out = {};
  for (const [code, count] of countsMap.entries()) {
    out[code] = count;
  }
  return out;
}

export function createInitiativeGate(options) {
  const config = normalizeOptions(options);
  const publicConfig = Object.freeze({
    minScore: config.minScore,
    minNovelty: config.minNovelty,
    maxEffort: config.maxEffort,
    cooldownMs: config.cooldownMs,
    dailyLimit: config.dailyLimit,
  });

  function evaluate(idea, context) {
    const currentTime = readNow(config.now);
    const prepared = prepareContext(context, currentTime, config.cooldownMs);
    return evaluateWithPrepared(idea, prepared, config).result;
  }

  function evaluateBatch(ideas, context) {
    if (!Array.isArray(ideas)) {
      return [];
    }
    const len = safeArrayLength(ideas);
    if (len === 0) {
      return [];
    }
    const currentTime = readNow(config.now);
    const prepared = prepareContext(context, currentTime, config.cooldownMs);
    const evaluated = new Array(len);
    for (let i = 0; i < len; i += 1) {
      const item = safeGetIndex(ideas, i);
      const { result } = evaluateWithPrepared(item, prepared, config);
      evaluated[i] = {
        idea: item,
        qualified: result.qualified,
        reasons: result.reasons,
        priority: result.priority,
      };
    }
    return evaluated.sort((a, b) => b.priority - a.priority);
  }

  function selectTop(ideas, context, limit) {
    if (!Array.isArray(ideas)) {
      return [];
    }
    const len = safeArrayLength(ideas);
    if (len === 0) {
      return [];
    }
    const currentTime = readNow(config.now);
    const prepared = prepareContext(context, currentTime, config.cooldownMs);
    const remainingDailyCapacity = Math.max(0, config.dailyLimit - prepared.todayCount);
    if (remainingDailyCapacity === 0) {
      return [];
    }

    let maxCount;
    if (limit === undefined || limit === null) {
      maxCount = remainingDailyCapacity;
    } else if (typeof limit !== 'number' || Number.isNaN(limit)) {
      maxCount = 0;
    } else {
      maxCount = Math.floor(clampNumber(limit, 0, remainingDailyCapacity, 0));
    }

    if (maxCount <= 0) {
      return [];
    }

    const candidates = [];
    for (let i = 0; i < len; i += 1) {
      const item = safeGetIndex(ideas, i);
      const evaluated = evaluateWithPrepared(item, prepared, config);
      if (evaluated.result.qualified) {
        candidates.push({
          idea: item,
          qualified: evaluated.result.qualified,
          reasons: evaluated.result.reasons,
          priority: evaluated.result.priority,
          normalizedTags: evaluated.idea ? evaluated.idea.tags : [],
        });
      }
    }

    if (candidates.length === 0) {
      return [];
    }

    candidates.sort((a, b) => b.priority - a.priority);

    const selected = [];
    const reservedTags = new Map();
    const enforceCooldown = config.cooldownMs > 0;

    for (let i = 0; i < candidates.length && selected.length < maxCount; i += 1) {
      const candidate = candidates[i];
      if (enforceCooldown && candidate.normalizedTags.length > 0) {
        let overlaps = false;
        for (let j = 0; j < candidate.normalizedTags.length; j += 1) {
          if (reservedTags.has(candidate.normalizedTags[j])) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) {
          continue;
        }
        for (let j = 0; j < candidate.normalizedTags.length; j += 1) {
          reservedTags.set(candidate.normalizedTags[j], true);
        }
      }
      selected.push({
        idea: candidate.idea,
        qualified: candidate.qualified,
        reasons: candidate.reasons,
        priority: candidate.priority,
      });
    }

    return selected;
  }

  function summarizeBatch(ideas, context) {
    const currentTime = readNow(config.now);
    const prepared = prepareContext(context, currentTime, config.cooldownMs);
    const remainingDailyCapacity = Math.max(0, config.dailyLimit - prepared.todayCount);
    const countsMap = createReasonCountsMap();

    if (!Array.isArray(ideas)) {
      return {
        total: 0,
        qualifiedCount: 0,
        rejectedCount: 0,
        remainingDailyCapacity,
        reasonCounts: mapToPlainCounts(countsMap),
        averagePriority: 0,
        topPriority: 0,
      };
    }

    const len = safeArrayLength(ideas);
    if (len === 0) {
      return {
        total: 0,
        qualifiedCount: 0,
        rejectedCount: 0,
        remainingDailyCapacity,
        reasonCounts: mapToPlainCounts(countsMap),
        averagePriority: 0,
        topPriority: 0,
      };
    }

    let qualifiedCount = 0;
    let rejectedCount = 0;
    let prioritySum = 0;
    let topPriority = 0;

    for (let i = 0; i < len; i += 1) {
      const item = safeGetIndex(ideas, i);
      const { result } = evaluateWithPrepared(item, prepared, config);
      if (result.qualified) {
        qualifiedCount += 1;
      } else {
        rejectedCount += 1;
        for (let j = 0; j < result.reasons.length; j += 1) {
          const code = result.reasons[j];
          countsMap.set(code, (countsMap.get(code) ?? 0) + 1);
        }
      }
      prioritySum += result.priority;
      if (result.priority > topPriority) {
        topPriority = result.priority;
      }
    }

    const averagePriority = clampNumber(
      Math.round((prioritySum / len) * 100) / 100,
      0,
      100,
      0,
    );

    return {
      total: len,
      qualifiedCount,
      rejectedCount,
      remainingDailyCapacity,
      reasonCounts: mapToPlainCounts(countsMap),
      averagePriority,
      topPriority,
    };
  }

  function explain(idea, context) {
    const currentTime = readNow(config.now);
    const prepared = prepareContext(context, currentTime, config.cooldownMs);
    const { result, idea: normalized, overlappingTags, todayCount } = evaluateWithPrepared(
      idea,
      prepared,
      config,
    );

    if (normalized === null) {
      return [
        'Idea <invalid>: rejected (priority 0)',
        `Rejected [${REASON_CODES.INVALID_IDEA}]: idea must be a non-null plain object.`,
      ];
    }

    const labelTitle = normalized.title || 'untitled';
    const labelId = normalized.id || 'unknown';
    const status = result.qualified ? 'qualified' : 'rejected';
    const lines = [
      `Idea "${labelTitle}" (${labelId}): ${status} (priority ${result.priority})`,
      `Metrics: score=${normalized.score} (min ${config.minScore}), novelty=${normalized.novelty} (min ${config.minNovelty}), effort=${normalized.effort} (max ${config.maxEffort})`,
    ];

    if (result.qualified) {
      lines.push('All gate checks passed.');
      return lines;
    }

    for (let i = 0; i < result.reasons.length; i += 1) {
      const code = result.reasons[i];
      if (code === REASON_CODES.LOW_SCORE) {
        lines.push(
          `Rejected [${code}]: score ${normalized.score} is below minimum ${config.minScore}.`,
        );
      } else if (code === REASON_CODES.LOW_NOVELTY) {
        lines.push(
          `Rejected [${code}]: novelty ${normalized.novelty} is below minimum ${config.minNovelty}.`,
        );
      } else if (code === REASON_CODES.HIGH_EFFORT) {
        lines.push(
          `Rejected [${code}]: effort ${normalized.effort} exceeds maximum ${config.maxEffort}.`,
        );
      } else if (code === REASON_CODES.DUPLICATE_TAG_COOLDOWN) {
        lines.push(
          `Rejected [${code}]: duplicate tag overlap within cooldown (${overlappingTags.join(', ')}).`,
        );
      } else if (code === REASON_CODES.DAILY_LIMIT_REACHED) {
        lines.push(
          `Rejected [${code}]: daily limit reached (${todayCount}/${config.dailyLimit}).`,
        );
      }
    }

    return lines;
  }

  function getConfig() {
    return publicConfig;
  }

  return Object.freeze({
    evaluate,
    evaluateBatch,
    selectTop,
    summarizeBatch,
    explain,
    getConfig,
  });
}
