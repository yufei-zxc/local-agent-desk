const MAX_TIMESTAMP_MS = 8_640_000_000_000_000;

export const CONCLUSION_FIELDS = Object.freeze([
  'id',
  'title',
  'summary',
  'actions',
  'ownerId',
  'priority',
  'dueAt',
  'refs',
]);

export const DEFAULT_REQUIRED_FIELDS = Object.freeze(['id', 'title']);

export const DEFAULT_READINESS_WEIGHTS = Object.freeze({
  id: 10,
  title: 10,
  summary: 15,
  actions: 20,
  ownerId: 15,
  priority: 10,
  dueAt: 10,
  refs: 10,
});

export const PRIORITY_LABELS = Object.freeze({
  1: 'P1',
  2: 'P2',
  3: 'P3',
  4: 'P4',
  5: 'P5',
});

export const READINESS_THRESHOLDS = Object.freeze({
  ready: 85,
  partial: 50,
});

const PRIORITY_ALIAS_MAP = new Map([
  ['p1', 1],
  ['critical', 1],
  ['urgent', 1],
  ['p2', 2],
  ['high', 2],
  ['p3', 3],
  ['medium', 3],
  ['normal', 3],
  ['p4', 4],
  ['low', 4],
  ['p5', 5],
  ['minimal', 5],
]);

const KNOWN_FIELD_SET = new Set(CONCLUSION_FIELDS);

function getOwn(obj, key) {
  if (obj === null || typeof obj !== 'object') {
    return undefined;
  }
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (
    Array.isArray(value)
    || value instanceof Date
    || value instanceof Map
    || value instanceof Set
    || value instanceof RegExp
    || value instanceof Error
    || ArrayBuffer.isView(value)
    || value instanceof ArrayBuffer
  ) {
    return false;
  }
  return true;
}

function ensureOptionsObject(options) {
  if (options === undefined) {
    return {};
  }
  if (!isPlainObject(options)) {
    throw new TypeError('options must be a plain object');
  }
  return options;
}

function normalizeWhitespace(text) {
  return text.trim().replace(/\s+/g, ' ');
}

function normalizeZero(num) {
  return Object.is(num, -0) ? 0 : num;
}

function compareStrings(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function freezeMap(map) {
  const blockMutation = () => {
    throw new TypeError('Cannot mutate frozen Map snapshot');
  };
  Object.defineProperties(map, {
    set: { value: blockMutation, writable: false, enumerable: false, configurable: false },
    delete: { value: blockMutation, writable: false, enumerable: false, configurable: false },
    clear: { value: blockMutation, writable: false, enumerable: false, configurable: false },
  });
  return Object.freeze(map);
}

function deepFreeze(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);
  if (value instanceof Map) {
    return Object.isFrozen(value) ? value : freezeMap(value);
  }
  if (value instanceof Set) {
    return Object.freeze(value);
  }
  if (Array.isArray(value)) {
    if (!Object.isFrozen(value)) {
      for (let i = 0; i < value.length; i += 1) {
        deepFreeze(value[i], seen);
      }
      return Object.freeze(value);
    }
    return value;
  }
  if (!Object.isFrozen(value)) {
    for (const key of Object.keys(value)) {
      deepFreeze(value[key], seen);
    }
    return Object.freeze(value);
  }
  return value;
}

function parsePriorityInternal(value, fieldName) {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return {
        ok: false,
        code: 'NON_FINITE_NUMBER',
        message: `${fieldName} must be a finite number`,
        errorType: RangeError,
      };
    }
    if (!Number.isInteger(value) || value < 1 || value > 5) {
      return {
        ok: false,
        code: 'INVALID_PRIORITY',
        message: `${fieldName} must be an integer between 1 and 5`,
        errorType: RangeError,
      };
    }
    return { ok: true, value };
  }
  if (typeof value === 'string') {
    const normalized = normalizeWhitespace(value).toLowerCase();
    if (normalized === '') {
      return { ok: true, value: null };
    }
    if (PRIORITY_ALIAS_MAP.has(normalized)) {
      return { ok: true, value: PRIORITY_ALIAS_MAP.get(normalized) };
    }
    return {
      ok: false,
      code: 'INVALID_PRIORITY',
      message: `${fieldName} has unrecognized priority label`,
      errorType: RangeError,
    };
  }
  return {
    ok: false,
    code: 'INVALID_TYPE',
    message: `${fieldName} must be a finite integer (1-5) or priority label`,
    errorType: TypeError,
  };
}

function parseDueAtInternal(value, fieldName) {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return {
        ok: false,
        code: 'NON_FINITE_NUMBER',
        message: `${fieldName} must be a finite number`,
        errorType: RangeError,
      };
    }
    const truncated = Math.trunc(value);
    if (Math.abs(truncated) > MAX_TIMESTAMP_MS) {
      return {
        ok: false,
        code: 'OUT_OF_RANGE_DUE_AT',
        message: `${fieldName} exceeds valid timestamp bounds`,
        errorType: RangeError,
      };
    }
    return { ok: true, value: normalizeZero(truncated) };
  }
  if (value instanceof Date) {
    const time = value.getTime();
    if (!Number.isFinite(time)) {
      return {
        ok: false,
        code: 'NON_FINITE_NUMBER',
        message: `${fieldName} must be a valid finite Date`,
        errorType: RangeError,
      };
    }
    return { ok: true, value: normalizeZero(Math.trunc(time)) };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      return { ok: true, value: null };
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isFinite(parsed)) {
      return {
        ok: false,
        code: 'INVALID_DUE_AT',
        message: `${fieldName} must be a valid date string or finite timestamp`,
        errorType: RangeError,
      };
    }
    const truncated = Math.trunc(parsed);
    if (Math.abs(truncated) > MAX_TIMESTAMP_MS) {
      return {
        ok: false,
        code: 'OUT_OF_RANGE_DUE_AT',
        message: `${fieldName} exceeds valid timestamp bounds`,
        errorType: RangeError,
      };
    }
    return { ok: true, value: normalizeZero(truncated) };
  }
  return {
    ok: false,
    code: 'INVALID_TYPE',
    message: `${fieldName} must be a finite timestamp, Date, or ISO date string`,
    errorType: TypeError,
  };
}

function parseOptionalString(value, fieldName) {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return {
      ok: false,
      code: 'INVALID_TYPE',
      message: `${fieldName} must be a string`,
      errorType: TypeError,
    };
  }
  const normalized = normalizeWhitespace(value);
  return { ok: true, value: normalized === '' ? null : normalized };
}

function parseRefsInternal(value, fieldName) {
  if (value === undefined || value === null) {
    return { ok: true, value: [], set: new Set() };
  }
  if (!Array.isArray(value)) {
    return {
      ok: false,
      code: 'INVALID_TYPE',
      message: `${fieldName} must be an array`,
      errorType: TypeError,
    };
  }
  const seen = new Set();
  const out = [];
  for (let i = 0; i < value.length; i += 1) {
    const item = value[i];
    if (typeof item !== 'string') {
      return {
        ok: false,
        code: 'INVALID_TYPE',
        message: `${fieldName}[${i}] must be a string`,
        errorType: TypeError,
      };
    }
    const normalized = normalizeWhitespace(item);
    if (normalized === '') {
      return {
        ok: false,
        code: 'EMPTY_REF',
        message: `${fieldName}[${i}] must be a non-empty string`,
        errorType: TypeError,
      };
    }
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(normalized);
    }
  }
  return { ok: true, value: out, set: seen };
}

function parseSingleActionInternal(raw, index) {
  const fieldPrefix = `actions[${index}]`;

  if (typeof raw === 'string') {
    const title = normalizeWhitespace(raw);
    if (title === '') {
      return {
        ok: false,
        code: 'EMPTY_ACTION_TITLE',
        message: `${fieldPrefix} must be a non-empty string`,
        errorType: TypeError,
      };
    }
    return {
      ok: true,
      value: {
        id: null,
        title,
        titleLower: title.toLowerCase(),
        ownerId: null,
        priority: null,
        dueAt: null,
        status: null,
        refs: [],
        refsSet: new Set(),
        provided: {
          ownerId: false,
          priority: false,
          dueAt: false,
        },
      },
    };
  }

  if (!isPlainObject(raw)) {
    return {
      ok: false,
      code: 'INVALID_TYPE',
      message: `${fieldPrefix} must be a string or plain object`,
      errorType: TypeError,
    };
  }

  const hasTitle = Object.hasOwn(raw, 'title') && raw.title !== undefined;
  const rawTitle = hasTitle ? raw.title : getOwn(raw, 'text');
  if (typeof rawTitle !== 'string') {
    return {
      ok: false,
      code: 'MISSING_ACTION_TITLE',
      message: `${fieldPrefix}.title must be a non-empty string`,
      errorType: TypeError,
    };
  }
  const title = normalizeWhitespace(rawTitle);
  if (title === '') {
    return {
      ok: false,
      code: 'EMPTY_ACTION_TITLE',
      message: `${fieldPrefix}.title must be a non-empty string`,
      errorType: TypeError,
    };
  }

  const idResult = parseOptionalString(getOwn(raw, 'id'), `${fieldPrefix}.id`);
  if (!idResult.ok) return idResult;

  const hasOwnOwner = Object.hasOwn(raw, 'ownerId') && raw.ownerId !== undefined;
  const ownerResult = hasOwnOwner
    ? parseOptionalString(raw.ownerId, `${fieldPrefix}.ownerId`)
    : { ok: true, value: null };
  if (!ownerResult.ok) return ownerResult;

  const hasOwnPriority = Object.hasOwn(raw, 'priority') && raw.priority !== undefined;
  const priorityResult = hasOwnPriority
    ? parsePriorityInternal(raw.priority, `${fieldPrefix}.priority`)
    : { ok: true, value: null };
  if (!priorityResult.ok) return priorityResult;

  const hasOwnDueAt = Object.hasOwn(raw, 'dueAt') && raw.dueAt !== undefined;
  const dueAtResult = hasOwnDueAt
    ? parseDueAtInternal(raw.dueAt, `${fieldPrefix}.dueAt`)
    : { ok: true, value: null };
  if (!dueAtResult.ok) return dueAtResult;

  const statusResult = parseOptionalString(getOwn(raw, 'status'), `${fieldPrefix}.status`);
  if (!statusResult.ok) return statusResult;

  const refsResult = parseRefsInternal(getOwn(raw, 'refs'), `${fieldPrefix}.refs`);
  if (!refsResult.ok) return refsResult;

  return {
    ok: true,
    value: {
      id: idResult.value,
      title,
      titleLower: title.toLowerCase(),
      ownerId: ownerResult.value,
      priority: priorityResult.value,
      dueAt: dueAtResult.value,
      status: statusResult.value === null ? null : statusResult.value.toLowerCase(),
      refs: refsResult.value,
      refsSet: refsResult.set,
      provided: {
        ownerId: hasOwnOwner,
        priority: hasOwnPriority,
        dueAt: hasOwnDueAt,
      },
    },
  };
}

function mergeIntoInternalAction(target, incoming) {
  for (let i = 0; i < incoming.refs.length; i += 1) {
    const ref = incoming.refs[i];
    const key = ref.toLowerCase();
    if (!target.refsSet.has(key)) {
      target.refsSet.add(key);
      target.refs.push(ref);
    }
  }

  if (incoming.priority !== null) {
    target.priority = target.priority === null
      ? incoming.priority
      : Math.min(target.priority, incoming.priority);
  }

  if (incoming.dueAt !== null) {
    target.dueAt = target.dueAt === null
      ? incoming.dueAt
      : Math.min(target.dueAt, incoming.dueAt);
  }

  if (target.ownerId === null && incoming.ownerId !== null) {
    target.ownerId = incoming.ownerId;
  }
  if (target.id === null && incoming.id !== null) {
    target.id = incoming.id;
  }
  if (target.status === null && incoming.status !== null) {
    target.status = incoming.status;
  }

  target.provided.ownerId = target.provided.ownerId || incoming.provided.ownerId;
  target.provided.priority = target.provided.priority || incoming.provided.priority;
  target.provided.dueAt = target.provided.dueAt || incoming.provided.dueAt;

  return target;
}

function applyActionDefaults(action, defaults) {
  const defaultOwnerId = getOwn(defaults, 'ownerId') ?? null;
  const defaultPriority = getOwn(defaults, 'priority') ?? null;
  const defaultDueAt = getOwn(defaults, 'dueAt') ?? null;

  return {
    ...action,
    ownerId: action.provided.ownerId ? action.ownerId : defaultOwnerId,
    priority: action.provided.priority ? action.priority : defaultPriority,
    dueAt: action.provided.dueAt ? action.dueAt : defaultDueAt,
  };
}

function resolveRequiredFields(options) {
  const raw = getOwn(options, 'requiredFields');
  if (raw === undefined) {
    return DEFAULT_REQUIRED_FIELDS;
  }
  if (!Array.isArray(raw)) {
    throw new TypeError('options.requiredFields must be an array');
  }
  const seen = new Set();
  const fields = [];
  for (let i = 0; i < raw.length; i += 1) {
    const field = raw[i];
    if (typeof field !== 'string' || !KNOWN_FIELD_SET.has(field)) {
      throw new RangeError(`options.requiredFields[${i}] is not a valid conclusion field`);
    }
    if (!seen.has(field)) {
      seen.add(field);
      fields.push(field);
    }
  }
  return Object.freeze(fields);
}

function resolveWeights(options) {
  const raw = getOwn(options, 'weights');
  const weights = new Map();
  for (const field of CONCLUSION_FIELDS) {
    weights.set(field, DEFAULT_READINESS_WEIGHTS[field]);
  }
  if (raw === undefined) {
    return weights;
  }
  if (!isPlainObject(raw)) {
    throw new TypeError('options.weights must be a plain object');
  }
  for (const field of CONCLUSION_FIELDS) {
    if (Object.hasOwn(raw, field)) {
      const value = raw[field];
      if (typeof value !== 'number') {
        throw new TypeError(`options.weights.${field} must be a finite non-negative number`);
      }
      if (!Number.isFinite(value)) {
        throw new RangeError(`options.weights.${field} must be a finite number`);
      }
      if (value < 0) {
        throw new RangeError(`options.weights.${field} must be non-negative`);
      }
      weights.set(field, normalizeZero(value));
    }
  }
  let total = 0;
  for (const value of weights.values()) {
    total += value;
  }
  if (!Number.isFinite(total) || total <= 0) {
    throw new RangeError('options.weights must have a finite positive total weight');
  }
  return weights;
}

function stripActionInternalMeta(action) {
  return Object.freeze({
    id: action.id,
    title: action.title,
    ownerId: action.ownerId,
    priority: action.priority,
    dueAt: action.dueAt,
    status: action.status,
    refs: Object.freeze([...action.refs]),
  });
}

function compareNormalizedActions(a, b) {
  const aHasPriority = a.priority !== null;
  const bHasPriority = b.priority !== null;
  if (aHasPriority !== bHasPriority) {
    return aHasPriority ? -1 : 1;
  }
  if (aHasPriority && a.priority !== b.priority) {
    return a.priority < b.priority ? -1 : 1;
  }

  const aHasDue = a.dueAt !== null;
  const bHasDue = b.dueAt !== null;
  if (aHasDue !== bHasDue) {
    return aHasDue ? -1 : 1;
  }
  if (aHasDue && a.dueAt !== b.dueAt) {
    return a.dueAt < b.dueAt ? -1 : 1;
  }

  const titleCmp = compareStrings(a.titleLower, b.titleLower);
  if (titleCmp !== 0) return titleCmp;

  const exactTitleCmp = compareStrings(a.title, b.title);
  if (exactTitleCmp !== 0) return exactTitleCmp;

  const aId = a.id ?? '';
  const bId = b.id ?? '';
  return compareStrings(aId, bId);
}

function normalizeActionsWithMeta(actions, defaults = {}) {
  if (actions === undefined || actions === null) {
    return { items: [], rawCount: 0, deduplicatedCount: 0 };
  }
  if (!Array.isArray(actions)) {
    throw new TypeError('actions must be an array');
  }

  const cleanDefaults = {};
  if (isPlainObject(defaults)) {
    const defOwner = parseOptionalString(getOwn(defaults, 'ownerId'), 'defaults.ownerId');
    if (!defOwner.ok) throw new defOwner.errorType(defOwner.message);
    const defPriority = parsePriorityInternal(getOwn(defaults, 'priority'), 'defaults.priority');
    if (!defPriority.ok) throw new defPriority.errorType(defPriority.message);
    const defDueAt = parseDueAtInternal(getOwn(defaults, 'dueAt'), 'defaults.dueAt');
    if (!defDueAt.ok) throw new defDueAt.errorType(defDueAt.message);

    cleanDefaults.ownerId = defOwner.value;
    cleanDefaults.priority = defPriority.value;
    cleanDefaults.dueAt = defDueAt.value;
  } else if (defaults !== undefined) {
    throw new TypeError('defaults must be a plain object');
  }

  const byId = new Map();
  const byTitle = new Map();
  const ordered = [];

  for (let i = 0; i < actions.length; i += 1) {
    const parsed = parseSingleActionInternal(actions[i], i);
    if (!parsed.ok) {
      throw new parsed.errorType(parsed.message);
    }
    const item = parsed.value;
    const idKey = item.id !== null ? item.id.toLowerCase() : null;
    const titleKey = item.titleLower;

    let matchIndex = -1;
    if (idKey !== null && byId.has(idKey)) {
      matchIndex = byId.get(idKey);
    } else if (byTitle.has(titleKey)) {
      matchIndex = byTitle.get(titleKey);
    }

    if (matchIndex === -1) {
      const idx = ordered.length;
      ordered.push(item);
      byTitle.set(titleKey, idx);
      if (idKey !== null) {
        byId.set(idKey, idx);
      }
    } else {
      const merged = mergeIntoInternalAction(ordered[matchIndex], item);
      if (merged.id !== null) {
        byId.set(merged.id.toLowerCase(), matchIndex);
      }
      byTitle.set(merged.titleLower, matchIndex);
    }
  }

  const withDefaults = ordered.map((item) => applyActionDefaults(item, cleanDefaults));

  return {
    items: withDefaults,
    rawCount: actions.length,
    deduplicatedCount: actions.length - withDefaults.length,
  };
}

function computeReadinessFromPresence(presence, weights) {
  let earnedWeight = 0;
  let totalWeight = 0;
  const presentFields = [];
  const missingFields = [];

  for (const field of CONCLUSION_FIELDS) {
    const weight = weights.get(field);
    totalWeight += weight;
    if (presence.get(field)) {
      earnedWeight += weight;
      presentFields.push(field);
    } else {
      missingFields.push(field);
    }
  }

  const rawScore = Math.round((earnedWeight / totalWeight) * 100);
  const score = Math.min(100, Math.max(0, rawScore));
  let level = 'incomplete';
  if (score >= READINESS_THRESHOLDS.ready) {
    level = 'ready';
  } else if (score >= READINESS_THRESHOLDS.partial) {
    level = 'partial';
  }

  return Object.freeze({
    score,
    level,
    earnedWeight,
    totalWeight,
    presentFields: Object.freeze(presentFields),
    missingFields: Object.freeze(missingFields),
  });
}

export function normalizePriority(value, fieldName = 'priority') {
  const result = parsePriorityInternal(value, fieldName);
  if (!result.ok) {
    throw new result.errorType(result.message);
  }
  return result.value;
}

export function normalizeDueAt(value, fieldName = 'dueAt') {
  const result = parseDueAtInternal(value, fieldName);
  if (!result.ok) {
    throw new result.errorType(result.message);
  }
  return result.value;
}

export function validateConclusion(record, options = {}) {
  const opts = ensureOptionsObject(options);
  const requiredFields = resolveRequiredFields(opts);
  const errors = [];
  const erroredFields = new Set();
  const missingRequired = [];

  if (!isPlainObject(record)) {
    errors.push({
      field: 'record',
      code: 'INVALID_RECORD',
      message: 'conclusion record must be a plain object',
    });
    for (const field of requiredFields) {
      missingRequired.push(field);
    }
    return deepFreeze({
      valid: false,
      errors,
      missingRequired,
    });
  }

  const recordError = (field, code, message) => {
    errors.push({ field, code, message });
    erroredFields.add(field);
  };

  const parsedFields = new Map();

  const idRes = parseOptionalString(getOwn(record, 'id'), 'id');
  if (!idRes.ok) recordError('id', idRes.code, idRes.message);
  parsedFields.set('id', idRes.ok ? idRes.value : null);

  const titleRes = parseOptionalString(getOwn(record, 'title'), 'title');
  if (!titleRes.ok) recordError('title', titleRes.code, titleRes.message);
  parsedFields.set('title', titleRes.ok ? titleRes.value : null);

  const summaryRes = parseOptionalString(getOwn(record, 'summary'), 'summary');
  if (!summaryRes.ok) recordError('summary', summaryRes.code, summaryRes.message);
  parsedFields.set('summary', summaryRes.ok ? summaryRes.value : null);

  const ownerRes = parseOptionalString(getOwn(record, 'ownerId'), 'ownerId');
  if (!ownerRes.ok) recordError('ownerId', ownerRes.code, ownerRes.message);
  parsedFields.set('ownerId', ownerRes.ok ? ownerRes.value : null);

  const priorityRes = parsePriorityInternal(getOwn(record, 'priority'), 'priority');
  if (!priorityRes.ok) recordError('priority', priorityRes.code, priorityRes.message);
  parsedFields.set('priority', priorityRes.ok ? priorityRes.value : null);

  const dueAtRes = parseDueAtInternal(getOwn(record, 'dueAt'), 'dueAt');
  if (!dueAtRes.ok) recordError('dueAt', dueAtRes.code, dueAtRes.message);
  parsedFields.set('dueAt', dueAtRes.ok ? dueAtRes.value : null);

  const refsRes = parseRefsInternal(getOwn(record, 'refs'), 'refs');
  if (!refsRes.ok) recordError('refs', refsRes.code, refsRes.message);
  parsedFields.set('refs', refsRes.ok ? refsRes.value : []);

  const rawActions = getOwn(record, 'actions');
  let validActionsCount = 0;
  if (rawActions !== undefined && rawActions !== null) {
    if (!Array.isArray(rawActions)) {
      recordError('actions', 'INVALID_TYPE', 'actions must be an array');
    } else {
      for (let i = 0; i < rawActions.length; i += 1) {
        const actionRes = parseSingleActionInternal(rawActions[i], i);
        if (!actionRes.ok) {
          recordError(`actions[${i}]`, actionRes.code, actionRes.message);
        } else {
          validActionsCount += 1;
        }
      }
    }
  }
  parsedFields.set('actions', validActionsCount > 0 ? validActionsCount : null);

  for (const field of requiredFields) {
    const val = parsedFields.get(field);
    const isMissing = field === 'refs' ? !Array.isArray(val) || val.length === 0 : val === null;
    if (isMissing) {
      missingRequired.push(field);
      if (!erroredFields.has(field)) {
        recordError(field, 'REQUIRED_FIELD_MISSING', `${field} is required`);
      }
    }
  }

  return deepFreeze({
    valid: errors.length === 0,
    errors,
    missingRequired,
  });
}

export function normalizeActions(actions, defaults = {}) {
  const { items } = normalizeActionsWithMeta(actions, defaults);
  return Object.freeze(items.map(stripActionInternalMeta));
}

export function sortActions(actions) {
  if (!Array.isArray(actions)) {
    throw new TypeError('actions must be an array');
  }
  const normalized = [];
  for (let i = 0; i < actions.length; i += 1) {
    const parsed = parseSingleActionInternal(actions[i], i);
    if (!parsed.ok) {
      throw new parsed.errorType(parsed.message);
    }
    normalized.push(parsed.value);
  }
  normalized.sort(compareNormalizedActions);
  return Object.freeze(normalized.map(stripActionInternalMeta));
}

export function scoreReadiness(input, options = {}) {
  if (!isPlainObject(input)) {
    throw new TypeError('input must be a plain object');
  }
  const opts = ensureOptionsObject(options);
  const weights = resolveWeights(opts);

  const idRes = parseOptionalString(getOwn(input, 'id'), 'id');
  if (!idRes.ok) throw new idRes.errorType(idRes.message);

  const titleRes = parseOptionalString(getOwn(input, 'title'), 'title');
  if (!titleRes.ok) throw new titleRes.errorType(titleRes.message);

  const summaryRes = parseOptionalString(getOwn(input, 'summary'), 'summary');
  if (!summaryRes.ok) throw new summaryRes.errorType(summaryRes.message);

  const ownerRes = parseOptionalString(getOwn(input, 'ownerId'), 'ownerId');
  if (!ownerRes.ok) throw new ownerRes.errorType(ownerRes.message);

  const priorityRes = parsePriorityInternal(getOwn(input, 'priority'), 'priority');
  if (!priorityRes.ok) throw new priorityRes.errorType(priorityRes.message);

  const dueAtRes = parseDueAtInternal(getOwn(input, 'dueAt'), 'dueAt');
  if (!dueAtRes.ok) throw new dueAtRes.errorType(dueAtRes.message);

  const refsRes = parseRefsInternal(getOwn(input, 'refs'), 'refs');
  if (!refsRes.ok) throw new refsRes.errorType(refsRes.message);

  const actionsMeta = normalizeActionsWithMeta(getOwn(input, 'actions'), {
    ownerId: ownerRes.value,
    priority: priorityRes.value,
    dueAt: dueAtRes.value,
  });

  const presence = new Map([
    ['id', idRes.value !== null],
    ['title', titleRes.value !== null],
    ['summary', summaryRes.value !== null],
    ['actions', actionsMeta.items.length > 0],
    ['ownerId', ownerRes.value !== null],
    ['priority', priorityRes.value !== null],
    ['dueAt', dueAtRes.value !== null],
    ['refs', refsRes.value.length > 0],
  ]);

  return computeReadinessFromPresence(presence, weights);
}

function computeMissingItems(packFields, actionItemsWithMeta) {
  const missing = [];
  for (const field of CONCLUSION_FIELDS) {
    const val = packFields.get(field);
    const absent = Array.isArray(val) ? val.length === 0 : val === null;
    if (absent) {
      missing.push(field);
    }
  }

  const packHasOwner = packFields.get('ownerId') !== null;
  const packHasPriority = packFields.get('priority') !== null;
  const packHasDueAt = packFields.get('dueAt') !== null;

  for (let i = 0; i < actionItemsWithMeta.length; i += 1) {
    const action = actionItemsWithMeta[i];
    const label = action.id ?? action.title;
    if (packHasOwner && action.ownerId === null) {
      missing.push(`action:${label}:ownerId`);
    }
    if (packHasPriority && action.priority === null) {
      missing.push(`action:${label}:priority`);
    }
    if (packHasDueAt && action.dueAt === null) {
      missing.push(`action:${label}:dueAt`);
    }
  }

  return Object.freeze(missing);
}

export function listMissingItems(pack) {
  if (!isPlainObject(pack)) {
    throw new TypeError('pack must be a plain object');
  }
  const existingMissing = getOwn(pack, 'missing');
  if (Array.isArray(existingMissing)) {
    const copy = [];
    for (let i = 0; i < existingMissing.length; i += 1) {
      if (typeof existingMissing[i] !== 'string') {
        throw new TypeError(`pack.missing[${i}] must be a string`);
      }
      copy.push(existingMissing[i]);
    }
    return Object.freeze(copy);
  }
  const readiness = scoreReadiness(pack);
  return Object.freeze([...readiness.missingFields]);
}

export function listMissingByPack(packs) {
  const list = isPlainObject(packs) && Array.isArray(getOwn(packs, 'packs'))
    ? packs.packs
    : packs;
  if (!Array.isArray(list)) {
    throw new TypeError('packs must be an array of handoff packs or a handoff pack bundle');
  }
  const result = new Map();
  for (let i = 0; i < list.length; i += 1) {
    const pack = list[i];
    if (!isPlainObject(pack)) {
      throw new TypeError(`packs[${i}] must be a handoff pack object`);
    }
    const idRes = parseOptionalString(getOwn(pack, 'id'), `packs[${i}].id`);
    if (!idRes.ok || idRes.value === null) {
      throw new TypeError(`packs[${i}].id must be a non-empty string`);
    }
    if (result.has(idRes.value)) {
      throw new RangeError(`Duplicate pack id: ${idRes.value}`);
    }
    result.set(idRes.value, listMissingItems(pack));
  }
  return freezeMap(result);
}

function formatDueAt(dueAt, dueFormat) {
  if (dueAt === null) {
    return '(unset)';
  }
  if (dueFormat === 'epoch') {
    return String(dueAt);
  }
  return new Date(dueAt).toISOString();
}

export function renderBrief(pack, options = {}) {
  if (!isPlainObject(pack)) {
    throw new TypeError('pack must be a plain object');
  }
  const opts = ensureOptionsObject(options);
  const dueFormat = getOwn(opts, 'dueFormat') ?? 'iso';
  if (dueFormat !== 'iso' && dueFormat !== 'epoch') {
    throw new RangeError('options.dueFormat must be "iso" or "epoch"');
  }
  const includeRefs = getOwn(opts, 'includeRefs') ?? true;
  if (typeof includeRefs !== 'boolean') {
    throw new TypeError('options.includeRefs must be a boolean');
  }
  const includeMissing = getOwn(opts, 'includeMissing') ?? true;
  if (typeof includeMissing !== 'boolean') {
    throw new TypeError('options.includeMissing must be a boolean');
  }

  const id = getOwn(pack, 'id') ?? '(missing)';
  const title = getOwn(pack, 'title') ?? '(untitled)';
  const ownerId = getOwn(pack, 'ownerId') ?? '(unassigned)';

  const priorityRes = parsePriorityInternal(getOwn(pack, 'priority'), 'priority');
  if (!priorityRes.ok) throw new priorityRes.errorType(priorityRes.message);
  const priorityText = priorityRes.value !== null && Object.hasOwn(PRIORITY_LABELS, String(priorityRes.value))
    ? PRIORITY_LABELS[priorityRes.value]
    : '(unset)';

  const dueAtRes = parseDueAtInternal(getOwn(pack, 'dueAt'), 'dueAt');
  if (!dueAtRes.ok) throw new dueAtRes.errorType(dueAtRes.message);
  const dueText = formatDueAt(dueAtRes.value, dueFormat);

  const summary = getOwn(pack, 'summary') ?? '(none)';
  const rawActions = getOwn(pack, 'actions');
  const actions = Array.isArray(rawActions) ? rawActions : [];
  const rawRefs = getOwn(pack, 'refs');
  const refs = Array.isArray(rawRefs) ? rawRefs : [];

  const ownReadiness = getOwn(pack, 'readiness');
  let readiness;
  if (isPlainObject(ownReadiness)) {
    const score = getOwn(ownReadiness, 'score');
    const level = getOwn(ownReadiness, 'level');
    if (typeof score !== 'number' || !Number.isFinite(score)) {
      throw new RangeError('pack.readiness.score must be a finite number');
    }
    if (typeof level !== 'string') {
      throw new TypeError('pack.readiness.level must be a string');
    }
    readiness = ownReadiness;
  } else {
    readiness = scoreReadiness(pack);
  }

  const missing = listMissingItems(pack);

  const lines = [
    `HANDOFF BRIEF: ${title}`,
    `ID: ${id}`,
    `Owner: ${ownerId}`,
    `Priority: ${priorityText}`,
    `Due: ${dueText}`,
    `Readiness: ${readiness.score}/100 (${readiness.level})`,
    '',
    'Summary:',
    summary,
    '',
    `Actions (${actions.length}):`,
  ];

  if (actions.length === 0) {
    lines.push('(none)');
  } else {
    for (let i = 0; i < actions.length; i += 1) {
      const action = actions[i];
      if (!isPlainObject(action)) {
        throw new TypeError(`actions[${i}] must be a plain object`);
      }
      const actPriorityRes = parsePriorityInternal(getOwn(action, 'priority'), `actions[${i}].priority`);
      if (!actPriorityRes.ok) throw new actPriorityRes.errorType(actPriorityRes.message);

      const actDueRes = parseDueAtInternal(getOwn(action, 'dueAt'), `actions[${i}].dueAt`);
      if (!actDueRes.ok) throw new actDueRes.errorType(actDueRes.message);

      const actOwnerVal = getOwn(action, 'ownerId');
      const actIdVal = getOwn(action, 'id');
      const actStatusVal = getOwn(action, 'status');
      const actTitleVal = getOwn(action, 'title') ?? '(untitled)';

      const actPriority = actPriorityRes.value !== null && Object.hasOwn(PRIORITY_LABELS, String(actPriorityRes.value))
        ? PRIORITY_LABELS[actPriorityRes.value]
        : 'unset';
      const actDue = actDueRes.value !== null
        ? formatDueAt(actDueRes.value, dueFormat)
        : 'no due';
      const actOwner = actOwnerVal ?? 'unassigned';
      const idSuffix = actIdVal !== null && actIdVal !== undefined ? ` (${actIdVal})` : '';
      const statusSuffix = actStatusVal !== null && actStatusVal !== undefined ? ` [${actStatusVal}]` : '';
      lines.push(`${i + 1}. [${actPriority} | ${actDue} | ${actOwner}] ${actTitleVal}${idSuffix}${statusSuffix}`);
    }
  }

  if (includeRefs) {
    lines.push('', `Refs (${refs.length}):`);
    if (refs.length === 0) {
      lines.push('(none)');
    } else {
      for (let i = 0; i < refs.length; i += 1) {
        lines.push(`- ${refs[i]}`);
      }
    }
  }

  if (includeMissing) {
    lines.push('', 'Missing:');
    if (missing.length === 0) {
      lines.push('None');
    } else {
      for (let i = 0; i < missing.length; i += 1) {
        lines.push(`- ${missing[i]}`);
      }
    }
  }

  return lines.join('\n');
}

export function buildHandoffPack(record, options = {}) {
  const opts = ensureOptionsObject(options);
  const validation = validateConclusion(record, opts);
  if (!validation.valid) {
    const first = validation.errors[0];
    const ErrorCtor = first.code === 'NON_FINITE_NUMBER'
      || first.code === 'INVALID_PRIORITY'
      || first.code === 'INVALID_DUE_AT'
      || first.code === 'OUT_OF_RANGE_DUE_AT'
      ? RangeError
      : TypeError;
    const err = new ErrorCtor(`Invalid conclusion record: ${first.message}`);
    err.code = first.code;
    err.errors = validation.errors;
    throw err;
  }

  const weights = resolveWeights(opts);

  const id = parseOptionalString(getOwn(record, 'id'), 'id').value;
  const title = parseOptionalString(getOwn(record, 'title'), 'title').value;
  const summary = parseOptionalString(getOwn(record, 'summary'), 'summary').value;
  const ownerId = parseOptionalString(getOwn(record, 'ownerId'), 'ownerId').value;
  const priority = parsePriorityInternal(getOwn(record, 'priority'), 'priority').value;
  const dueAt = parseDueAtInternal(getOwn(record, 'dueAt'), 'dueAt').value;
  const refs = Object.freeze(parseRefsInternal(getOwn(record, 'refs'), 'refs').value);

  const actionsMeta = normalizeActionsWithMeta(getOwn(record, 'actions'), {
    ownerId,
    priority,
    dueAt,
  });

  const sortedInternalActions = [...actionsMeta.items].sort(compareNormalizedActions);
  const actions = Object.freeze(sortedInternalActions.map(stripActionInternalMeta));

  const packFields = new Map([
    ['id', id],
    ['title', title],
    ['summary', summary],
    ['actions', actions],
    ['ownerId', ownerId],
    ['priority', priority],
    ['dueAt', dueAt],
    ['refs', refs],
  ]);

  const missing = computeMissingItems(packFields, sortedInternalActions);

  const presence = new Map([
    ['id', id !== null],
    ['title', title !== null],
    ['summary', summary !== null],
    ['actions', actions.length > 0],
    ['ownerId', ownerId !== null],
    ['priority', priority !== null],
    ['dueAt', dueAt !== null],
    ['refs', refs.length > 0],
  ]);

  const readiness = computeReadinessFromPresence(presence, weights);

  const stats = Object.freeze({
    rawActionCount: actionsMeta.rawCount,
    uniqueActionCount: actions.length,
    deduplicatedActionCount: actionsMeta.deduplicatedCount,
    refCount: refs.length,
  });

  const draftPack = {
    id,
    title,
    summary,
    ownerId,
    priority,
    dueAt,
    actions,
    refs,
    readiness,
    missing,
    stats,
  };

  const brief = renderBrief(draftPack, opts);

  return Object.freeze({
    ...draftPack,
    brief,
  });
}

export function buildHandoffPacks(records, options = {}) {
  if (!Array.isArray(records)) {
    throw new TypeError('records must be an array');
  }
  const opts = ensureOptionsObject(options);

  const seenIds = new Set();
  const packs = [];
  const missingMap = new Map();
  let readyCount = 0;
  let partialCount = 0;
  let incompleteCount = 0;
  let scoreSum = 0;

  for (let i = 0; i < records.length; i += 1) {
    const pack = buildHandoffPack(records[i], opts);
    if (seenIds.has(pack.id)) {
      throw new RangeError(`Duplicate conclusion id: ${pack.id}`);
    }
    seenIds.add(pack.id);
    packs.push(pack);
    missingMap.set(pack.id, pack.missing);

    scoreSum += pack.readiness.score;
    if (pack.readiness.level === 'ready') {
      readyCount += 1;
    } else if (pack.readiness.level === 'partial') {
      partialCount += 1;
    } else {
      incompleteCount += 1;
    }
  }

  const missingByPack = freezeMap(missingMap);
  const averageReadiness = packs.length === 0 ? 0 : Math.round(scoreSum / packs.length);

  return Object.freeze({
    packs: Object.freeze(packs),
    missingByPack,
    summary: Object.freeze({
      totalPacks: packs.length,
      readyCount,
      partialCount,
      incompleteCount,
      averageReadiness,
    }),
  });
}

export function filterActions(packOrActions, criteria = {}) {
  let rawActions;
  if (Array.isArray(packOrActions)) {
    rawActions = packOrActions;
  } else if (isPlainObject(packOrActions)) {
    const ownActions = getOwn(packOrActions, 'actions');
    if (ownActions === undefined || ownActions === null) {
      rawActions = [];
    } else if (Array.isArray(ownActions)) {
      rawActions = ownActions;
    } else {
      throw new TypeError('pack.actions must be an array');
    }
  } else {
    throw new TypeError('packOrActions must be an array of actions or a handoff pack object');
  }

  const opts = ensureOptionsObject(criteria);

  const hasOwnerCriterion = Object.hasOwn(opts, 'ownerId') && opts.ownerId !== undefined;
  let ownerFilter = undefined;
  if (hasOwnerCriterion) {
    const ownerRes = parseOptionalString(opts.ownerId, 'criteria.ownerId');
    if (!ownerRes.ok) throw new ownerRes.errorType(ownerRes.message);
    ownerFilter = ownerRes.value;
  }

  const onlyUnassigned = getOwn(opts, 'onlyUnassigned') ?? false;
  if (typeof onlyUnassigned !== 'boolean') {
    throw new TypeError('criteria.onlyUnassigned must be a boolean');
  }

  const maxPriorityRes = parsePriorityInternal(getOwn(opts, 'maxPriority'), 'criteria.maxPriority');
  if (!maxPriorityRes.ok) throw new maxPriorityRes.errorType(maxPriorityRes.message);

  const minPriorityRes = parsePriorityInternal(getOwn(opts, 'minPriority'), 'criteria.minPriority');
  if (!minPriorityRes.ok) throw new minPriorityRes.errorType(minPriorityRes.message);

  const dueBeforeRes = parseDueAtInternal(getOwn(opts, 'dueBefore'), 'criteria.dueBefore');
  if (!dueBeforeRes.ok) throw new dueBeforeRes.errorType(dueBeforeRes.message);

  const dueAfterRes = parseDueAtInternal(getOwn(opts, 'dueAfter'), 'criteria.dueAfter');
  if (!dueAfterRes.ok) throw new dueAfterRes.errorType(dueAfterRes.message);

  const hasStatusCriterion = Object.hasOwn(opts, 'status') && opts.status !== undefined;
  let statusFilter = undefined;
  if (hasStatusCriterion) {
    const statusRes = parseOptionalString(opts.status, 'criteria.status');
    if (!statusRes.ok) throw new statusRes.errorType(statusRes.message);
    statusFilter = statusRes.value === null ? null : statusRes.value.toLowerCase();
  }

  const includeUnscheduled = getOwn(opts, 'includeUnscheduled') ?? false;
  if (typeof includeUnscheduled !== 'boolean') {
    throw new TypeError('criteria.includeUnscheduled must be a boolean');
  }

  const normalized = [];
  for (let i = 0; i < rawActions.length; i += 1) {
    const parsed = parseSingleActionInternal(rawActions[i], i);
    if (!parsed.ok) {
      throw new parsed.errorType(parsed.message);
    }
    const action = parsed.value;

    if (onlyUnassigned && action.ownerId !== null) {
      continue;
    }
    if (hasOwnerCriterion && action.ownerId !== ownerFilter) {
      continue;
    }
    if (maxPriorityRes.value !== null && (action.priority === null || action.priority > maxPriorityRes.value)) {
      continue;
    }
    if (minPriorityRes.value !== null && (action.priority === null || action.priority < minPriorityRes.value)) {
      continue;
    }
    if (dueBeforeRes.value !== null) {
      if (action.dueAt === null) {
        if (!includeUnscheduled) continue;
      } else if (action.dueAt > dueBeforeRes.value) {
        continue;
      }
    }
    if (dueAfterRes.value !== null) {
      if (action.dueAt === null) {
        if (!includeUnscheduled) continue;
      } else if (action.dueAt < dueAfterRes.value) {
        continue;
      }
    }
    if (hasStatusCriterion && action.status !== statusFilter) {
      continue;
    }

    normalized.push(action);
  }

  normalized.sort(compareNormalizedActions);
  return Object.freeze(normalized.map(stripActionInternalMeta));
}

export function mergeHandoffPacks(packs, options = {}) {
  if (!Array.isArray(packs) || packs.length === 0) {
    throw new RangeError('packs must be a non-empty array of handoff packs or conclusion records');
  }
  const opts = ensureOptionsObject(options);

  const summarySeparator = getOwn(opts, 'summarySeparator') ?? ' | ';
  if (typeof summarySeparator !== 'string') {
    throw new TypeError('options.summarySeparator must be a string');
  }

  const overrideIdRes = parseOptionalString(getOwn(opts, 'id'), 'options.id');
  if (!overrideIdRes.ok) throw new overrideIdRes.errorType(overrideIdRes.message);

  const overrideTitleRes = parseOptionalString(getOwn(opts, 'title'), 'options.title');
  if (!overrideTitleRes.ok) throw new overrideTitleRes.errorType(overrideTitleRes.message);

  const normalizedPacks = [];
  const sourceIds = [];
  const summaries = [];
  const summarySet = new Set();
  const refs = [];
  const refsSet = new Set();
  const combinedActions = [];

  let mergedOwnerId = null;
  let mergedPriority = null;
  let mergedDueAt = null;

  const sourceBuildOptions = {};
  if (Object.hasOwn(opts, 'weights')) sourceBuildOptions.weights = opts.weights;
  if (Object.hasOwn(opts, 'dueFormat')) sourceBuildOptions.dueFormat = opts.dueFormat;
  if (Object.hasOwn(opts, 'includeRefs')) sourceBuildOptions.includeRefs = opts.includeRefs;
  if (Object.hasOwn(opts, 'includeMissing')) sourceBuildOptions.includeMissing = opts.includeMissing;

  for (let i = 0; i < packs.length; i += 1) {
    const pack = buildHandoffPack(packs[i], sourceBuildOptions);
    normalizedPacks.push(pack);
    sourceIds.push(pack.id);

    if (pack.summary !== null) {
      const key = pack.summary.toLowerCase();
      if (!summarySet.has(key)) {
        summarySet.add(key);
        summaries.push(pack.summary);
      }
    }

    if (mergedOwnerId === null && pack.ownerId !== null) {
      mergedOwnerId = pack.ownerId;
    }
    if (pack.priority !== null) {
      mergedPriority = mergedPriority === null ? pack.priority : Math.min(mergedPriority, pack.priority);
    }
    if (pack.dueAt !== null) {
      mergedDueAt = mergedDueAt === null ? pack.dueAt : Math.min(mergedDueAt, pack.dueAt);
    }

    for (let r = 0; r < pack.refs.length; r += 1) {
      const ref = pack.refs[r];
      const key = ref.toLowerCase();
      if (!refsSet.has(key)) {
        refsSet.add(key);
        refs.push(ref);
      }
    }

    for (let a = 0; a < pack.actions.length; a += 1) {
      combinedActions.push(pack.actions[a]);
    }
  }

  const mergedId = overrideIdRes.value ?? normalizedPacks[0].id;
  const mergedTitle = overrideTitleRes.value ?? normalizedPacks[0].title;
  const mergedSummary = summaries.length > 0 ? summaries.join(summarySeparator) : null;

  const mergedPack = buildHandoffPack(
    {
      id: mergedId,
      title: mergedTitle,
      summary: mergedSummary,
      ownerId: mergedOwnerId,
      priority: mergedPriority,
      dueAt: mergedDueAt,
      actions: combinedActions,
      refs,
    },
    opts,
  );

  return Object.freeze({
    ...mergedPack,
    mergedFrom: Object.freeze(sourceIds),
  });
}

export function renderBundleBrief(packsOrBundle, options = {}) {
  const opts = ensureOptionsObject(options);
  const titleRes = parseOptionalString(getOwn(opts, 'title'), 'options.title');
  if (!titleRes.ok) throw new titleRes.errorType(titleRes.message);
  const headerTitle = titleRes.value ?? 'HANDOFF BUNDLE';

  const separator = getOwn(opts, 'separator') ?? '\n\n---\n\n';
  if (typeof separator !== 'string') {
    throw new TypeError('options.separator must be a string');
  }

  const onlyIncomplete = getOwn(opts, 'onlyIncomplete') ?? false;
  if (typeof onlyIncomplete !== 'boolean') {
    throw new TypeError('options.onlyIncomplete must be a boolean');
  }

  const dueFormat = getOwn(opts, 'dueFormat') ?? 'iso';
  if (dueFormat !== 'iso' && dueFormat !== 'epoch') {
    throw new RangeError('options.dueFormat must be "iso" or "epoch"');
  }
  const includeRefs = getOwn(opts, 'includeRefs') ?? true;
  if (typeof includeRefs !== 'boolean') {
    throw new TypeError('options.includeRefs must be a boolean');
  }
  const includeMissing = getOwn(opts, 'includeMissing') ?? true;
  if (typeof includeMissing !== 'boolean') {
    throw new TypeError('options.includeMissing must be a boolean');
  }

  const list = isPlainObject(packsOrBundle) && Array.isArray(getOwn(packsOrBundle, 'packs'))
    ? packsOrBundle.packs
    : packsOrBundle;
  if (!Array.isArray(list)) {
    throw new TypeError('packsOrBundle must be an array of handoff packs or a handoff pack bundle');
  }

  let readyCount = 0;
  let partialCount = 0;
  let incompleteCount = 0;
  let scoreSum = 0;
  const renderedBriefs = [];

  for (let i = 0; i < list.length; i += 1) {
    const pack = list[i];
    if (!isPlainObject(pack)) {
      throw new TypeError(`packs[${i}] must be a handoff pack object`);
    }
    const ownReadiness = getOwn(pack, 'readiness');
    const readiness = isPlainObject(ownReadiness) ? ownReadiness : scoreReadiness(pack);
    const score = getOwn(readiness, 'score');
    const level = getOwn(readiness, 'level');
    if (typeof score !== 'number' || !Number.isFinite(score)) {
      throw new RangeError(`packs[${i}].readiness.score must be a finite number`);
    }

    scoreSum += score;
    if (level === 'ready') {
      readyCount += 1;
    } else if (level === 'partial') {
      partialCount += 1;
    } else {
      incompleteCount += 1;
    }

    if (!onlyIncomplete || level !== 'ready') {
      renderedBriefs.push(renderBrief(pack, { dueFormat, includeRefs, includeMissing }));
    }
  }

  const averageReadiness = list.length === 0 ? 0 : Math.round(scoreSum / list.length);
  const header = [
    headerTitle,
    `Packs: ${list.length} (ready: ${readyCount}, partial: ${partialCount}, incomplete: ${incompleteCount})`,
    `Average Readiness: ${averageReadiness}/100`,
  ].join('\n');

  if (renderedBriefs.length === 0) {
    return `${header}\n\n(none)`;
  }

  return `${header}${separator}${renderedBriefs.join(separator)}`;
}
