const DEFAULT_TITLE = "Untitled Topic";
const DEFAULT_SUMMARY = "No summary provided.";
const DEFAULT_SKILL = "general input";

const DEFAULT_MAX_TITLE_LENGTH = 80;
const MIN_TITLE_LENGTH = 1;
const MAX_TITLE_LENGTH = 200;

const DEFAULT_MAX_SUMMARY_LENGTH = 1000;
const MIN_SUMMARY_LENGTH = 1;
const MAX_SUMMARY_LENGTH = 4000;

const MAX_RAW_STRING_LENGTH = 65536;
const MAX_ID_LENGTH = 80;
const MAX_NAME_LENGTH = 80;
const MAX_SKILL_LENGTH = 80;
const MAX_TAG_LENGTH = 64;
const MAX_SKILLS_PER_AGENT = 20;

const DEFAULT_MAX_MENTIONS = 4;
const MIN_MENTIONS = 0;
const MAX_MENTIONS = 50;

const MIN_AGENDA_STEPS = 3;
const MAX_AGENDA_STEPS = 5;
const MAX_TAGS_IN_AGENDA = 5;

const DEFAULT_MAX_ROUNDS = 3;
const MIN_MAX_ROUNDS = 1;
const MAX_MAX_ROUNDS = 20;

const DEFAULT_TIME_LIMIT_MIN = 15;
const MIN_TIME_LIMIT_MIN = 1;
const MAX_TIME_LIMIT_MIN = 180;

const DEFAULT_MAX_BATCH_SIZE = 100;
const MIN_BATCH_SIZE = 0;
const MAX_BATCH_SIZE = 1000;

const MAX_ARRAY_SCAN = 50000;

const MIN_SCORE = 0;
const MAX_SCORE = 100;
const HIGH_SCORE_THRESHOLD = 70;

const STRICT_CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/;
const MESSAGE_CONTROL_RE = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/;

function safeIsArray(value) {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
}

function isPlainRecord(value) {
  if (value === null || typeof value !== "object") {
    return false;
  }
  try {
    return !Array.isArray(value);
  } catch {
    return false;
  }
}

function safeRawArrayLength(arr) {
  if (!safeIsArray(arr)) {
    return 0;
  }
  try {
    const len = arr.length;
    if (typeof len !== "number" || !Number.isFinite(len) || len <= 0) {
      return 0;
    }
    return Math.trunc(len);
  } catch {
    return 0;
  }
}

function safeArrayScanLimit(arr) {
  return Math.min(safeRawArrayLength(arr), MAX_ARRAY_SCAN);
}

function getOwn(obj, key) {
  if (obj === null || typeof obj !== "object") {
    return undefined;
  }
  try {
    if (!Object.hasOwn(obj, key)) {
      return undefined;
    }
    return obj[key];
  } catch {
    return undefined;
  }
}

function getArrayItem(arr, index) {
  if (!safeIsArray(arr)) {
    return undefined;
  }
  try {
    if (!Object.hasOwn(arr, index)) {
      return undefined;
    }
    return arr[index];
  } catch {
    return undefined;
  }
}

function sanitizeText(value, maxLength = MAX_RAW_STRING_LENGTH) {
  if (typeof value !== "string" || value.length === 0) {
    return "";
  }
  const bounded =
    value.length > MAX_RAW_STRING_LENGTH
      ? value.slice(0, MAX_RAW_STRING_LENGTH)
      : value;
  const cleaned = bounded
    .replace(/[\t\r\n]+/g, " ")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  return cleaned.slice(0, maxLength).trimEnd();
}

function clampInteger(value, fallback, min, max) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }
  if (value === Infinity) {
    return max;
  }
  if (value === -Infinity) {
    return min;
  }
  const truncated = Math.trunc(value);
  if (truncated < min) {
    return min;
  }
  if (truncated > max) {
    return max;
  }
  return truncated === 0 ? 0 : truncated;
}

function clampNumber(value, fallback, min, max) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }
  if (value === Infinity || value > max) {
    return max;
  }
  if (value === -Infinity || value < min) {
    return min;
  }
  return value === 0 ? 0 : value;
}

function capText(rawText, fallback, maxLength, defaultLimit, minLimit, maxLimit) {
  const clean = sanitizeText(rawText) || fallback;
  const limit = clampInteger(maxLength, defaultLimit, minLimit, maxLimit);
  if (clean.length <= limit) {
    return clean;
  }
  if (limit <= 3) {
    return clean.slice(0, limit);
  }
  const body = clean.slice(0, limit - 3).trimEnd();
  return `${body}...`;
}

function capTitle(rawTitle, maxLength) {
  return capText(
    rawTitle,
    DEFAULT_TITLE,
    maxLength,
    DEFAULT_MAX_TITLE_LENGTH,
    MIN_TITLE_LENGTH,
    MAX_TITLE_LENGTH
  );
}

function capSummary(rawSummary, maxLength) {
  return capText(
    rawSummary,
    DEFAULT_SUMMARY,
    maxLength,
    DEFAULT_MAX_SUMMARY_LENGTH,
    MIN_SUMMARY_LENGTH,
    MAX_SUMMARY_LENGTH
  );
}

function extractUniqueTags(idea, maxCount = MAX_TAGS_IN_AGENDA) {
  const rawTags = getOwn(idea, "tags");
  if (!safeIsArray(rawTags)) {
    return [];
  }
  const seen = new Map();
  const tags = [];
  const scanLimit = safeArrayScanLimit(rawTags);
  for (let i = 0; i < scanLimit; i += 1) {
    if (tags.length >= maxCount) {
      break;
    }
    const tag = sanitizeText(getArrayItem(rawTags, i), MAX_TAG_LENGTH);
    if (!tag) {
      continue;
    }
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, true);
      tags.push(tag);
    }
  }
  return tags;
}

function extractAgentSkills(agent) {
  const rawSkills = getOwn(agent, "skills");
  if (!safeIsArray(rawSkills)) {
    return [];
  }
  const seen = new Map();
  const skills = [];
  const scanLimit = safeArrayScanLimit(rawSkills);
  for (let i = 0; i < scanLimit; i += 1) {
    if (skills.length >= MAX_SKILLS_PER_AGENT) {
      break;
    }
    const skill = sanitizeText(getArrayItem(rawSkills, i), MAX_SKILL_LENGTH);
    if (!skill) {
      continue;
    }
    const key = skill.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, true);
      skills.push(skill);
    }
  }
  return skills;
}

function buildPreferredSkillsMap(options) {
  const rawPreferred = getOwn(options, "preferredSkills");
  if (!safeIsArray(rawPreferred)) {
    return null;
  }
  const map = new Map();
  const scanLimit = safeArrayScanLimit(rawPreferred);
  for (let i = 0; i < scanLimit; i += 1) {
    const skill = sanitizeText(getArrayItem(rawPreferred, i), MAX_SKILL_LENGTH);
    if (skill) {
      map.set(skill.toLowerCase(), true);
    }
  }
  return map.size > 0 ? map : null;
}

function resolveRules(safeOptions) {
  const rawRules = isPlainRecord(getOwn(safeOptions, "rules"))
    ? getOwn(safeOptions, "rules")
    : undefined;
  const rawMaxRounds =
    getOwn(safeOptions, "maxRounds") !== undefined
      ? getOwn(safeOptions, "maxRounds")
      : getOwn(rawRules, "maxRounds");
  const rawTimeLimitMin =
    getOwn(safeOptions, "timeLimitMin") !== undefined
      ? getOwn(safeOptions, "timeLimitMin")
      : getOwn(rawRules, "timeLimitMin");

  return {
    maxRounds: clampInteger(
      rawMaxRounds,
      DEFAULT_MAX_ROUNDS,
      MIN_MAX_ROUNDS,
      MAX_MAX_ROUNDS
    ),
    timeLimitMin: clampInteger(
      rawTimeLimitMin,
      DEFAULT_TIME_LIMIT_MIN,
      MIN_TIME_LIMIT_MIN,
      MAX_TIME_LIMIT_MIN
    )
  };
}

export function formatMention(agent) {
  if (!isPlainRecord(agent)) {
    return "@unknown";
  }
  const rawId = sanitizeText(getOwn(agent, "id"), MAX_ID_LENGTH)
    .replace(/^@+/, "")
    .trim();
  const rawName = sanitizeText(getOwn(agent, "name"), MAX_NAME_LENGTH)
    .replace(/^@+/, "")
    .trim();
  const base = rawId || rawName;
  if (!base) {
    return "@unknown";
  }
  return `@${base.replace(/\s+/g, "-")}`;
}

export function selectAgents(agents, options = {}) {
  const safeOptions = isPlainRecord(options) ? options : {};
  const maxMentions = clampInteger(
    getOwn(safeOptions, "maxMentions"),
    DEFAULT_MAX_MENTIONS,
    MIN_MENTIONS,
    MAX_MENTIONS
  );

  if (!safeIsArray(agents) || maxMentions === 0) {
    return [];
  }

  const preferredMap = buildPreferredSkillsMap(safeOptions);
  const seenIds = new Map();
  const preferred = [];
  const remaining = [];
  const scanLimit = safeArrayScanLimit(agents);

  for (let i = 0; i < scanLimit; i += 1) {
    if (!preferredMap && remaining.length >= maxMentions) {
      break;
    }
    if (preferredMap && preferred.length >= maxMentions) {
      break;
    }

    const agent = getArrayItem(agents, i);
    if (!isPlainRecord(agent)) {
      continue;
    }

    const id = sanitizeText(getOwn(agent, "id"), MAX_ID_LENGTH)
      .replace(/^@+/, "")
      .trim();
    if (!id || seenIds.has(id)) {
      continue;
    }
    seenIds.set(id, true);

    const name = sanitizeText(getOwn(agent, "name"), MAX_NAME_LENGTH) || id;
    const skills = extractAgentSkills(agent);
    const firstSkill = skills.length > 0 ? skills[0] : DEFAULT_SKILL;
    const mention = formatMention(agent);

    const normalized = {
      id,
      name,
      mention,
      firstSkill,
      skills
    };

    if (preferredMap) {
      let matched = false;
      for (let j = 0; j < skills.length; j += 1) {
        if (preferredMap.has(skills[j].toLowerCase())) {
          matched = true;
          break;
        }
      }
      if (matched) {
        preferred.push(normalized);
      } else if (remaining.length < maxMentions) {
        remaining.push(normalized);
      }
    } else {
      remaining.push(normalized);
    }
  }

  if (!preferredMap) {
    return remaining;
  }

  const combined = preferred.slice(0, maxMentions);
  for (let i = 0; i < remaining.length && combined.length < maxMentions; i += 1) {
    combined.push(remaining[i]);
  }
  return combined;
}

export function buildAgenda(idea, options = {}) {
  const safeIdea = isPlainRecord(idea) ? idea : {};
  const safeOptions = isPlainRecord(options) ? options : {};

  const title = capTitle(
    getOwn(safeIdea, "title"),
    getOwn(safeOptions, "maxTitleLength")
  );
  const tags = extractUniqueTags(safeIdea, MAX_TAGS_IN_AGENDA);
  const score = clampNumber(
    getOwn(safeIdea, "score"),
    0,
    MIN_SCORE,
    MAX_SCORE
  );

  let defaultStepCount = MIN_AGENDA_STEPS;
  if (tags.length > 0) {
    defaultStepCount += 1;
  }
  if (score >= HIGH_SCORE_THRESHOLD) {
    defaultStepCount += 1;
  }
  defaultStepCount = clampInteger(
    defaultStepCount,
    MIN_AGENDA_STEPS,
    MIN_AGENDA_STEPS,
    MAX_AGENDA_STEPS
  );

  const requestedSteps =
    getOwn(safeOptions, "agendaSteps") !== undefined
      ? getOwn(safeOptions, "agendaSteps")
      : getOwn(safeOptions, "steps");
  const stepCount = clampInteger(
    requestedSteps,
    defaultStepCount,
    MIN_AGENDA_STEPS,
    MAX_AGENDA_STEPS
  );

  const steps = [];
  steps.push(`Align on goals and scope for "${title}".`);

  if (tags.length > 0) {
    const listedTags = tags.join(", ");
    steps.push(`Evaluate key trade-offs across tags: ${listedTags}.`);
  } else {
    steps.push("Evaluate core assumptions, constraints, and trade-offs.");
  }

  if (stepCount >= 4) {
    steps.push("Identify risks, edge cases, and validation criteria.");
  }

  if (stepCount >= 5) {
    steps.push("Prioritize milestones, dependencies, and success metrics.");
  }

  steps.push("Agree on next steps, owners, and follow-up actions.");
  return steps;
}

function buildTopicWithPrecomputed(safeIdea, safeOptions, selectedAgents, baseRules) {
  const title = capTitle(
    getOwn(safeIdea, "title"),
    getOwn(safeOptions, "maxTitleLength")
  );
  const summary = capSummary(
    getOwn(safeIdea, "summary"),
    getOwn(safeOptions, "maxSummaryLength")
  );

  const mentions = selectedAgents.map((entry) => entry.id);

  const messageLines = [summary];
  for (let i = 0; i < selectedAgents.length; i += 1) {
    const entry = selectedAgents[i];
    messageLines.push(
      `${entry.mention}: Please share input on ${entry.firstSkill}.`
    );
  }
  const openingMessage = messageLines.join("\n");

  const agenda = buildAgenda(safeIdea, safeOptions);
  const rules = {
    maxRounds: baseRules.maxRounds,
    timeLimitMin: baseRules.timeLimitMin
  };

  return {
    title,
    openingMessage,
    mentions,
    agenda,
    rules
  };
}

export function buildTopic(idea, agents, options = {}) {
  const safeIdea = isPlainRecord(idea) ? idea : {};
  const safeOptions = isPlainRecord(options) ? options : {};
  const selectedAgents = selectAgents(agents, safeOptions);
  const baseRules = resolveRules(safeOptions);

  return buildTopicWithPrecomputed(safeIdea, safeOptions, selectedAgents, baseRules);
}

export function buildTopicsBatch(ideas, agents, options = {}) {
  if (!safeIsArray(ideas)) {
    return [];
  }
  const safeOptions = isPlainRecord(options) ? options : {};
  const maxBatchSize = clampInteger(
    getOwn(safeOptions, "maxBatchSize"),
    DEFAULT_MAX_BATCH_SIZE,
    MIN_BATCH_SIZE,
    MAX_BATCH_SIZE
  );
  if (maxBatchSize === 0) {
    return [];
  }

  const dedupeIdeas = getOwn(safeOptions, "dedupeIdeas") === true;
  const seenIdeaIds = dedupeIdeas ? new Map() : null;
  const selectedAgents = selectAgents(agents, safeOptions);
  const baseRules = resolveRules(safeOptions);

  const results = [];
  const scanLimit = safeArrayScanLimit(ideas);

  for (let i = 0; i < scanLimit; i += 1) {
    if (results.length >= maxBatchSize) {
      break;
    }
    const rawIdea = getArrayItem(ideas, i);
    const safeIdea = isPlainRecord(rawIdea) ? rawIdea : {};

    if (seenIdeaIds) {
      const ideaId = sanitizeText(getOwn(safeIdea, "id"), MAX_ID_LENGTH);
      if (ideaId) {
        if (seenIdeaIds.has(ideaId)) {
          continue;
        }
        seenIdeaIds.set(ideaId, true);
      }
    }

    results.push(
      buildTopicWithPrecomputed(safeIdea, safeOptions, selectedAgents, baseRules)
    );
  }

  return results;
}

export function validateTopic(topic) {
  const errors = [];
  if (!isPlainRecord(topic)) {
    return { valid: false, errors: ["Topic must be a plain object."] };
  }

  const title = getOwn(topic, "title");
  if (typeof title !== "string" || title.trim().length === 0) {
    errors.push("title must be a non-empty string.");
  } else if (title.length > MAX_TITLE_LENGTH) {
    errors.push(`title must not exceed ${MAX_TITLE_LENGTH} characters.`);
  } else if (STRICT_CONTROL_RE.test(title)) {
    errors.push("title must not contain control characters.");
  }

  const openingMessage = getOwn(topic, "openingMessage");
  if (typeof openingMessage !== "string" || openingMessage.trim().length === 0) {
    errors.push("openingMessage must be a non-empty string.");
  } else if (MESSAGE_CONTROL_RE.test(openingMessage)) {
    errors.push("openingMessage must not contain control characters.");
  }

  const mentions = getOwn(topic, "mentions");
  if (!safeIsArray(mentions)) {
    errors.push("mentions must be an array.");
  } else {
    const mentionsLength = safeRawArrayLength(mentions);
    if (mentionsLength > MAX_MENTIONS) {
      errors.push(`mentions must not exceed ${MAX_MENTIONS} items.`);
    }
    const seenMentions = new Map();
    const scanLimit = safeArrayScanLimit(mentions);
    for (let i = 0; i < scanLimit; i += 1) {
      const mention = getArrayItem(mentions, i);
      if (typeof mention !== "string" || mention.trim().length === 0) {
        errors.push(`mentions[${i}] must be a non-empty string.`);
        break;
      }
      if (STRICT_CONTROL_RE.test(mention)) {
        errors.push(`mentions[${i}] must not contain control characters.`);
        break;
      }
      if (seenMentions.has(mention)) {
        errors.push(`mentions contains duplicate id "${mention}".`);
        break;
      }
      seenMentions.set(mention, true);
    }
  }

  const agenda = getOwn(topic, "agenda");
  if (!safeIsArray(agenda)) {
    errors.push("agenda must be an array.");
  } else {
    const agendaLength = safeRawArrayLength(agenda);
    if (agendaLength < MIN_AGENDA_STEPS || agendaLength > MAX_AGENDA_STEPS) {
      errors.push(
        `agenda must contain between ${MIN_AGENDA_STEPS} and ${MAX_AGENDA_STEPS} steps.`
      );
    }
    const scanLimit = safeArrayScanLimit(agenda);
    for (let i = 0; i < scanLimit; i += 1) {
      const step = getArrayItem(agenda, i);
      if (typeof step !== "string" || step.trim().length === 0) {
        errors.push(`agenda[${i}] must be a non-empty string.`);
        break;
      }
      if (STRICT_CONTROL_RE.test(step)) {
        errors.push(`agenda[${i}] must not contain control characters.`);
        break;
      }
    }
  }

  const rules = getOwn(topic, "rules");
  if (!isPlainRecord(rules)) {
    errors.push("rules must be a plain object.");
  } else {
    const maxRounds = getOwn(rules, "maxRounds");
    if (
      typeof maxRounds !== "number" ||
      !Number.isInteger(maxRounds) ||
      maxRounds < MIN_MAX_ROUNDS ||
      maxRounds > MAX_MAX_ROUNDS
    ) {
      errors.push(
        `rules.maxRounds must be an integer between ${MIN_MAX_ROUNDS} and ${MAX_MAX_ROUNDS}.`
      );
    }

    const timeLimitMin = getOwn(rules, "timeLimitMin");
    if (
      typeof timeLimitMin !== "number" ||
      !Number.isInteger(timeLimitMin) ||
      timeLimitMin < MIN_TIME_LIMIT_MIN ||
      timeLimitMin > MAX_TIME_LIMIT_MIN
    ) {
      errors.push(
        `rules.timeLimitMin must be an integer between ${MIN_TIME_LIMIT_MIN} and ${MAX_TIME_LIMIT_MIN}.`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
