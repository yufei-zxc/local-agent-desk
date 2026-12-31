const DEFAULT_COUNT = 3;
const MIN_COUNT = 1;
const MAX_COUNT = 10;
const DEFAULT_MAX_CHARS = 4000;
const SECTION_SEPARATOR = '\n\n';
const ELLIPSIS = '...';
const MIN_TRUNCATED_CONTENT = ELLIPSIS.length + 1;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeGet(obj, key) {
  if (!isPlainObject(obj) || typeof key !== 'string' || FORBIDDEN_KEYS.has(key)) {
    return undefined;
  }
  try {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) {
      return undefined;
    }
    return obj[key];
  } catch {
    return undefined;
  }
}

function sanitizeString(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim();
}

function normalizeCount(rawCount) {
  if (typeof rawCount !== 'number' || !Number.isFinite(rawCount)) {
    return DEFAULT_COUNT;
  }
  const rounded = Math.round(rawCount);
  if (rounded < MIN_COUNT) {
    return MIN_COUNT;
  }
  if (rounded > MAX_COUNT) {
    return MAX_COUNT;
  }
  return rounded;
}

function normalizeMaxChars(rawMaxChars) {
  if (typeof rawMaxChars !== 'number' || Number.isNaN(rawMaxChars)) {
    return DEFAULT_MAX_CHARS;
  }
  if (rawMaxChars === Infinity) {
    return Infinity;
  }
  if (!Number.isFinite(rawMaxChars)) {
    return 0;
  }
  return Math.max(0, Math.floor(rawMaxChars));
}

function formatSection(section) {
  if (section.heading && section.content) {
    return `${section.heading}\n${section.content}`;
  }
  return section.heading || section.content;
}

function joinSections(sections) {
  return sections.map(formatSection).join(SECTION_SEPARATOR);
}

function safeSlice(str, maxLen) {
  if (maxLen <= 0 || str.length === 0) {
    return '';
  }
  let end = Math.min(str.length, maxLen);
  if (end > 0 && end < str.length) {
    const prev = str.charCodeAt(end - 1);
    const next = str.charCodeAt(end);
    // Avoid splitting a UTF-16 surrogate pair (e.g., emojis or astral characters).
    if (prev >= 0xd800 && prev <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      end -= 1;
    }
  }
  return str.slice(0, end);
}

function formatRecentIdeas(rawRecentIdeas) {
  if (!Array.isArray(rawRecentIdeas)) {
    return '';
  }
  const lines = [];
  const seen = new Set();
  for (let i = 0; i < rawRecentIdeas.length; i += 1) {
    const item = rawRecentIdeas[i];
    if (!isPlainObject(item)) {
      continue;
    }
    const title = sanitizeString(safeGet(item, 'title'));
    const category = sanitizeString(safeGet(item, 'category'));
    let line = '';
    let dedupeKey = '';
    if (title && category) {
      line = `- [${category}] ${title}`;
      dedupeKey = `title:${title.toLowerCase()}`;
    } else if (title) {
      line = `- ${title}`;
      dedupeKey = `title:${title.toLowerCase()}`;
    } else if (category) {
      line = `- [${category}] (untitled)`;
      dedupeKey = `line:${line.toLowerCase()}`;
    } else {
      continue;
    }
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    lines.push(line);
  }
  return lines.join('\n');
}

function buildInstructionContent(count) {
  const ideaWord = count === 1 ? 'idea' : 'ideas';
  const objectWord = count === 1 ? 'object' : 'objects';
  return [
    `Generate exactly ${count} ${ideaWord} based on the context provided.`,
    'Avoid duplicating any recent ideas if listed above.',
    `Return your response as a valid JSON array containing exactly ${count} ${objectWord}.`,
    'Each object must include the following string fields: "title", "category", "detail", and "nextStep".',
    'Output format: [{"title": "...", "category": "...", "detail": "...", "nextStep": "..."}]',
  ].join('\n');
}

export function estimateLength(text) {
  if (typeof text !== 'string') {
    return 0;
  }
  return text.length;
}

export function truncateSections(sections, maxChars = DEFAULT_MAX_CHARS) {
  if (!Array.isArray(sections)) {
    return [];
  }

  const limit = normalizeMaxChars(maxChars);
  const working = [];

  for (let i = 0; i < sections.length; i += 1) {
    const raw = sections[i];
    if (!isPlainObject(raw)) {
      continue;
    }
    const rawKey = safeGet(raw, 'key');
    const heading = sanitizeString(safeGet(raw, 'heading'));
    const rawContent = safeGet(raw, 'content');
    const content = typeof rawContent === 'string' ? rawContent : '';
    const rawPriority = safeGet(raw, 'priority');
    const priority =
      typeof rawPriority === 'number' && Number.isFinite(rawPriority) ? rawPriority : 0;
    const required = safeGet(raw, 'required') === true;

    if (!heading && content.trim().length === 0) {
      continue;
    }

    const entry = {
      heading,
      content,
      priority,
      required,
    };
    if (typeof rawKey === 'string' && rawKey.length > 0) {
      entry.key = rawKey;
    }
    working.push(entry);
  }

  if (estimateLength(joinSections(working)) <= limit) {
    return working;
  }

  const candidates = [];
  for (let i = 0; i < working.length; i += 1) {
    if (!working[i].required) {
      candidates.push({ idx: i, priority: working[i].priority });
    }
  }

  // Truncate lower-priority sections first; break ties by trimming later sections first.
  candidates.sort((a, b) => a.priority - b.priority || b.idx - a.idx);

  const removed = new Set();
  const getActive = () => working.filter((_, index) => !removed.has(index));

  for (let i = 0; i < candidates.length; i += 1) {
    const { idx } = candidates[i];
    const currentLength = estimateLength(joinSections(getActive()));
    const excess = currentLength - limit;

    if (excess <= 0) {
      break;
    }

    const section = working[idx];
    if (section.content.length > 0) {
      const availableContentLen = section.content.length - excess;
      if (availableContentLen >= MIN_TRUNCATED_CONTENT) {
        const sliceLen = availableContentLen - ELLIPSIS.length;
        const sliced = safeSlice(section.content, sliceLen);
        const trimmed = sliced.trimEnd();
        const prefix = trimmed.length > 0 ? trimmed : sliced;
        if (prefix.length > 0) {
          working[idx] = {
            ...section,
            content: `${prefix}${ELLIPSIS}`,
          };
          break;
        }
      }
    }

    removed.add(idx);
  }

  return getActive();
}

export function composePrompt(context, options) {
  const safeContext = isPlainObject(context) ? context : null;
  const safeOptions = isPlainObject(options) ? options : null;

  const focus = sanitizeString(safeGet(safeContext, 'focus'));
  const fleetSummary = sanitizeString(safeGet(safeContext, 'fleetSummary'));
  const roomSummary = sanitizeString(safeGet(safeContext, 'roomSummary'));
  const recentIdeasText = formatRecentIdeas(safeGet(safeContext, 'recentIdeas'));
  const count = normalizeCount(safeGet(safeContext, 'count'));
  const maxChars = normalizeMaxChars(safeGet(safeOptions, 'maxChars'));

  const sections = [];

  if (focus) {
    sections.push({
      key: 'focus',
      heading: '## Focus',
      content: focus,
      priority: 40,
      required: false,
    });
  }

  if (fleetSummary) {
    sections.push({
      key: 'fleetSummary',
      heading: '## Fleet Summary',
      content: fleetSummary,
      priority: 30,
      required: false,
    });
  }

  if (roomSummary) {
    sections.push({
      key: 'roomSummary',
      heading: '## Room Summary',
      content: roomSummary,
      priority: 20,
      required: false,
    });
  }

  if (recentIdeasText) {
    sections.push({
      key: 'recentIdeas',
      heading: '## Recent Ideas',
      content: recentIdeasText,
      priority: 10,
      required: false,
    });
  }

  sections.push({
    key: 'instructions',
    heading: '## Instructions',
    content: buildInstructionContent(count),
    priority: 100,
    required: true,
  });

  const fitted = truncateSections(sections, maxChars);
  return joinSections(fitted);
}
