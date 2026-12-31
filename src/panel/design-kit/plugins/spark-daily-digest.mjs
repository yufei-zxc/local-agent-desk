const MS_PER_DAY = 24 * 60 * 60 * 1000;
const VALID_STATUSES = ['inbox', 'saved', 'done', 'dismissed'];
const VALID_STATUS_SET = new Set(VALID_STATUSES);
const DEFAULT_TOP_N = 5;
const DEFAULT_CATEGORY_LIMIT = 5;
const DEFAULT_CATEGORY = 'uncategorized';

function isPlainRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getStartOfTodayLocal() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

function normalizeLimit(value, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.floor(value));
}

function normalizeCategory(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return DEFAULT_CATEGORY;
}

function safeToString(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  if (typeof value === 'symbol') {
    return value.description ?? '';
  }
  try {
    return String(value);
  } catch {
    return '';
  }
}

function normalizeScore(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return value === 0 ? 0 : value;
}

function normalizeCount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function compareStrings(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function mapToPlainObject(map) {
  const result = {};
  for (const [key, value] of map.entries()) {
    Object.defineProperty(result, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return result;
}

function escapeMarkdown(value) {
  return safeToString(value)
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/([\\`*_{}[\]()#+\-.!|~<>])/g, '\\$1');
}

function formatDateLocal(epochMs) {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) {
    return null;
  }
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function topCategories(entries, limit = DEFAULT_CATEGORY_LIMIT) {
  if (!Array.isArray(entries)) {
    return [];
  }

  const max = normalizeLimit(limit, DEFAULT_CATEGORY_LIMIT);
  if (max === 0) {
    return [];
  }

  const counts = new Map();
  for (const entry of entries) {
    if (!isPlainRecord(entry)) {
      continue;
    }
    const category = normalizeCategory(entry.category);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }

  return Array.from(counts.entries(), ([category, count]) => ({ category, count }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return compareStrings(a.category, b.category);
    })
    .slice(0, max);
}

export function buildDigest(entries, options) {
  const opts = isPlainRecord(options) ? options : {};
  const rawDayStart =
    typeof opts.dayStart === 'number' && Number.isFinite(opts.dayStart)
      ? opts.dayStart
      : getStartOfTodayLocal();
  const dayStart = rawDayStart === 0 ? 0 : rawDayStart;
  const dayEnd = dayStart + MS_PER_DAY;
  const topN = normalizeLimit(opts.topN, DEFAULT_TOP_N);

  const statusCounts = {
    inbox: 0,
    saved: 0,
    done: 0,
    dismissed: 0,
  };
  const categoryMap = new Map();
  const windowEntries = [];

  if (Array.isArray(entries)) {
    for (const entry of entries) {
      if (!isPlainRecord(entry)) {
        continue;
      }
      if (typeof entry.createdAt !== 'number' || !Number.isFinite(entry.createdAt)) {
        continue;
      }
      const createdAt = entry.createdAt === 0 ? 0 : entry.createdAt;
      if (createdAt < dayStart || createdAt >= dayEnd) {
        continue;
      }

      const status =
        typeof entry.status === 'string' && VALID_STATUS_SET.has(entry.status)
          ? entry.status
          : null;
      const category = normalizeCategory(entry.category);
      const score = normalizeScore(entry.score);
      const title = safeToString(entry.title);
      const id = safeToString(entry.id);

      if (status !== null) {
        statusCounts[status] += 1;
      }
      categoryMap.set(category, (categoryMap.get(category) ?? 0) + 1);

      windowEntries.push({
        id,
        title,
        category,
        status,
        createdAt,
        score,
      });
    }
  }

  const topIdeas =
    topN === 0
      ? []
      : windowEntries
          .slice()
          .sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
            const idOrder = compareStrings(a.id, b.id);
            if (idOrder !== 0) return idOrder;
            return compareStrings(a.title, b.title);
          })
          .slice(0, topN);

  const decided = statusCounts.done + statusCounts.dismissed;
  const adoptionRate = decided > 0 ? statusCounts.done / decided : null;

  return {
    dayStart,
    dayEnd,
    total: windowEntries.length,
    statusCounts,
    categoryCounts: mapToPlainObject(categoryMap),
    topIdeas,
    adoptionRate,
  };
}

export function digestToMarkdown(digest) {
  const data = isPlainRecord(digest) ? digest : {};
  const dateLabel = formatDateLocal(data.dayStart);
  const total = normalizeCount(data.total);
  const adoptionRate =
    typeof data.adoptionRate === 'number' &&
    Number.isFinite(data.adoptionRate) &&
    data.adoptionRate >= 0 &&
    data.adoptionRate <= 1
      ? data.adoptionRate === 0
        ? 0
        : data.adoptionRate
      : null;

  const rawStatuses = isPlainRecord(data.statusCounts) ? data.statusCounts : {};
  const statusLines = VALID_STATUSES.map((status) => {
    const count = Object.hasOwn(rawStatuses, status)
      ? normalizeCount(rawStatuses[status])
      : 0;
    return `- ${status}: ${count}`;
  });

  const categoryEntries = [];
  if (isPlainRecord(data.categoryCounts)) {
    for (const [category, count] of Object.entries(data.categoryCounts)) {
      categoryEntries.push({
        category,
        count: normalizeCount(count),
      });
    }
    categoryEntries.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return compareStrings(a.category, b.category);
    });
  }

  const rawTopIdeas = Array.isArray(data.topIdeas)
    ? data.topIdeas.filter((item) => isPlainRecord(item))
    : [];

  const heading = dateLabel ? `# Daily Digest (${dateLabel})` : '# Daily Digest';
  const adoptionText =
    adoptionRate === null ? 'N/A' : `${(adoptionRate * 100).toFixed(1)}%`;

  const lines = [
    heading,
    '',
    '## Summary',
    '',
    `- Total ideas: ${total}`,
    `- Adoption rate: ${adoptionText}`,
    '',
    '## Status Counts',
    '',
    ...statusLines,
    '',
    '## Categories',
    '',
  ];

  if (categoryEntries.length === 0) {
    lines.push('_No categories._');
  } else {
    for (const { category, count } of categoryEntries) {
      lines.push(`- ${escapeMarkdown(category)}: ${count}`);
    }
  }

  lines.push('', '## Top Ideas', '');

  if (rawTopIdeas.length === 0) {
    lines.push('_No ideas._');
  } else {
    rawTopIdeas.forEach((idea, index) => {
      const trimmedTitle = safeToString(idea.title).trim();
      const rawTitle = trimmedTitle.length > 0 ? trimmedTitle : 'Untitled';
      const escapedTitle = escapeMarkdown(rawTitle);
      const category = escapeMarkdown(normalizeCategory(idea.category));
      const status =
        typeof idea.status === 'string' && VALID_STATUS_SET.has(idea.status)
          ? idea.status
          : 'unknown';
      const score = normalizeScore(idea.score);
      lines.push(
        `${index + 1}. ${escapedTitle} (${category}, ${status}, score: ${score})`
      );
    });
  }

  return `${lines.join('\n')}\n`;
}
