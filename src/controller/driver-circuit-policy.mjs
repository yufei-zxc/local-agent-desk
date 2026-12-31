export const FAILURE_KINDS = Object.freeze({
  QUOTA: 'QUOTA',
  RATE_LIMIT: 'RATE_LIMIT',
  TRANSIENT: 'TRANSIENT',
  AUTH: 'AUTH',
  INVALID_INPUT: 'INVALID_INPUT',
  ABORTED: 'ABORTED',
  UNKNOWN: 'UNKNOWN',
});

const K = FAILURE_KINDS;
const DEFAULT_MS = { QUOTA: 900_000, RATE_LIMIT: 60_000, TRANSIENT: 30_000 };
const MAX_BACKOFF_MS = 30 * 60_000;
const SUMMARIES = {
  [K.QUOTA]: '额度耗尽',
  [K.RATE_LIMIT]: '请求受限',
  [K.TRANSIENT]: '暂时无法连接或服务不可用',
  [K.AUTH]: '鉴权失败，需人工处理',
  [K.INVALID_INPUT]: '请求参数无效',
  [K.ABORTED]: '操作已取消',
  [K.UNKNOWN]: '未识别的失败',
};

// 按优先级匹配。取消优先，额度型 429 不能落入普通限流策略。
const RULES = [
  {
    kind: K.ABORTED, statuses: [499],
    patterns: [
      /\b(?:abort ?err(?:or)?|aborted|cancell?ed|err cancel)\b/,
      /取消|(?:用户|主动|操作|请求)(?:已|主动)?中止/,
    ],
  },
  {
    kind: K.QUOTA, statuses: [402],
    patterns: [
      /\bquota (?:has been |is )?(?:exceeded|exhausted|depleted|reached|limit)\b/,
      /\b(?:exceeded (?:your |the )?(?:current )?|out of |over |insufficient )quota\b/,
      /\b(?:billing hard limit|payment required|insufficient (?:credits?|balance|funds))\b/,
      /\b(?:out of credits|credits? exhausted|credit balance (?:is )?too low)\b/,
      /(?:额度|配额|余额|用量).{0,8}(?:耗尽|用尽|用完|不足|超限|上限|超出|为零)/,
      /(?:超出|超过|耗尽).{0,6}(?:额度|配额)|欠费/,
    ],
  },
  {
    kind: K.INVALID_INPUT, statuses: [],
    patterns: [
      /\b(?:invalid (?:input|arguments?|param(?:eter)?s?|payload)|validation (?:error|failed)|context length exceeded)\b/,
      /(?:参数|输入|请求格式).{0,6}(?:错误|无效|不合法|不正确|有误|缺失)|(?:无效|非法|缺少).{0,4}(?:输入|参数)/,
    ],
  },
  {
    kind: K.AUTH, statuses: [401, 403, 407],
    patterns: [
      /\b(?:unauthorized|unauthenticated|forbidden|permission denied|access denied)\b/,
      /\bauth(?:entication|orization)? (?:error|failed|failure|required)\b/,
      /\b(?:(?:invalid|incorrect|expired) (?:api key|token|credentials?)|token (?:has )?expired)\b/,
      /(?:鉴权|认证|授权)(?:失败|错误)|未授权|权限不足|无权访问|拒绝访问/,
    ],
  },
  {
    kind: K.RATE_LIMIT, statuses: [429],
    patterns: [
      /\b(?:rate limit(?:ed|ing)?|too many requests|throttl(?:e|ed|ing))\b/,
      /限流|限速|(?:请求|访问|调用).{0,5}(?:频繁|过多|太多)|(?:频率|速率).{0,5}(?:限制|过高|超限)/,
    ],
  },
  {
    kind: K.INVALID_INPUT, statuses: [400, 404, 405, 413, 414, 415, 422, 431],
    patterns: [/bad request|invalid request|malformed request|unprocessable entity|missing required|请求无效|错误请求/],
  },
  {
    kind: K.TRANSIENT, statuses: [408, 425],
    patterns: [
      /\b(?:etimedout|econnreset|econnrefused|econnaborted|enetunreach|ehostunreach|eai again|enotfound|epipe)\b/,
      /\b(?:timeout|timed out|fetch failed|network error|socket hang up|connection (?:reset|refused))\b/,
      /\b(?:temporarily unavailable|service unavailable|bad gateway)\b/,
      /超时|网络(?:错误|异常|故障|抖动)|连接(?:重置|中断|失败)|暂时?不可用|服务不可用/,
    ],
  },
];

function read(value, key) {
  try {
    return value?.[key];
  } catch {
    return undefined;
  }
}

// 只查看常用错误容器，不遍历任意对象，也不把对象强制转成字符串。
function errorSources(input) {
  const sources = [input, read(input, 'response'), read(input, 'cause')];
  for (const source of [...sources]) {
    if (!source) continue;
    const data = read(source, 'data');
    const body = read(source, 'body');
    sources.push(read(source, 'error'), data, read(data, 'error'), body, read(body, 'error'));
  }
  return sources.filter(value => typeof value === 'string' || (value && typeof value === 'object'));
}

function detectKind(sources) {
  const parts = [];
  let status;
  for (const source of sources) {
    if (typeof source === 'string') {
      parts.push(source);
      continue;
    }
    for (const key of ['status', 'statusCode', 'code', 'type', 'name', 'message', 'statusText', 'detail']) {
      const value = read(source, key);
      if (typeof value === 'string') parts.push(value);
      if (key === 'status' || key === 'statusCode' || key === 'code') {
        if ((typeof value === 'number' || typeof value === 'string') && /^[45]\d{2}$/.test(value)) {
          status ??= Number(value);
        }
      }
    }
  }

  const text = parts.join('\n').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[_-]+/g, ' ');
  const http = /(?:^|\bhttp(?:\/[\d.]+)?[: ]*|\b(?:status|error)(?: code)?[: ]+)([45]\d{2})\b/m;
  status ??= Number(http.exec(text)?.[1]);
  for (const { kind, statuses, patterns } of RULES) {
    if (statuses.includes(status) || patterns.some(pattern => pattern.test(text))) return kind;
  }
  return status >= 500 ? K.TRANSIENT : K.UNKNOWN;
}

function retryHeader(headers) {
  if (!headers || typeof headers !== 'object') return undefined;
  const direct = read(headers, 'retry-after') ?? read(headers, 'Retry-After');
  if (direct != null) return direct;
  try {
    if (typeof read(headers, 'get') === 'function') {
      const value = headers.get('retry-after') ?? headers.get('Retry-After');
      if (value != null) return value;
    }
    const key = Object.keys(headers).find(name => name.toLowerCase() === 'retry-after');
    if (key) return headers[key];
  } catch {
    // 不可信的响应头可以缺失或拒绝读取。
  }
}

function retryAfterMs(sources, timestamp) {
  for (const source of sources) {
    const header = retryHeader(read(source, 'headers')) ?? read(source, 'retryAfter');
    let ms = read(source, 'retryAfterMs');
    if (typeof header === 'number' || (typeof header === 'string' && /^\d+(?:\.\d+)?$/.test(header.trim()))) {
      ms = Math.ceil(Number(header) * 1000);
    } else if (typeof header === 'string' && /GMT$/i.test(header.trim())) {
      ms = Date.parse(header) - timestamp;
    }
    if (Number.isSafeInteger(ms) && ms >= 0 && Number.isSafeInteger(timestamp + ms)) return ms;
  }
}

function classify(input, timestamp, cooldowns) {
  const sources = errorSources(input);
  const kind = detectKind(sources);
  const hint = kind === K.RATE_LIMIT ? retryAfterMs(sources, timestamp) : undefined;
  return Object.freeze({
    kind,
    tripBreaker: kind !== K.ABORTED && kind !== K.INVALID_INPUT,
    retryable: kind === K.TRANSIENT || kind === K.RATE_LIMIT,
    cooldownHintMs: hint ?? cooldowns[kind === K.UNKNOWN ? K.TRANSIENT : kind] ?? 0,
    summary: SUMMARIES[kind],
  });
}

export function classifyFailure(errorLike) {
  return classify(errorLike, Date.now(), DEFAULT_MS);
}

function validId(id) {
  return typeof id === 'string' && /^[\p{L}\p{N}_@-][\p{L}\p{N}_.:@-]{0,127}$/u.test(id);
}

function closed(driverId) {
  if (!validId(driverId)) throw new TypeError('driverId 必须是有效的成员标识');
  return {
    driverId, state: 'closed', manual: false, consecutiveFailures: 0,
    lastFailureKind: null, cooldownMs: 0, openUntil: null, probesInFlight: 0,
  };
}

function locked(driverId, kind = null) {
  return {
    ...closed(driverId), state: 'open', manual: true,
    lastFailureKind: kind, consecutiveFailures: kind === K.AUTH ? 1 : 0,
  };
}

const countedKind = kind => kind === K.TRANSIENT || kind === K.UNKNOWN;
const nonnegativeInt = value => Number.isSafeInteger(value) && value >= 0;

// 仅提取已知标量，校验状态间的约束，绝不复用外部对象。
function restore(record, timestamp, threshold) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return;
  const {
    driverId, state, manual, consecutiveFailures: count, lastFailureKind: kind,
    cooldownMs, openUntil, probesInFlight,
  } = record;
  if (!validId(driverId) || !nonnegativeInt(count) || !nonnegativeInt(cooldownMs)
    || typeof manual !== 'boolean' || probesInFlight !== 0) return;

  if (manual) {
    if (state !== 'open' || openUntil !== null || cooldownMs !== 0) return;
    if (kind === K.AUTH ? count !== 1 : kind !== null || count !== 0) return;
  } else if (state === 'closed') {
    if (openUntil !== null || cooldownMs !== 0 || count >= threshold) return;
    if (count === 0 ? kind !== null : !countedKind(kind)) return;
  } else {
    if (count === 0 || !(countedKind(kind) || kind === K.QUOTA || kind === K.RATE_LIMIT)) return;
    if (cooldownMs === 0 && kind !== K.RATE_LIMIT) return;
    if (state === 'open') {
      if (!nonnegativeInt(openUntil) || openUntil <= timestamp) return;
      if (openUntil < cooldownMs || openUntil - timestamp > cooldownMs) return;
    } else if (state !== 'half-open' || openUntil !== null) return;
  }
  return {
    driverId, state, manual, consecutiveFailures: count, lastFailureKind: kind,
    cooldownMs, openUntil, probesInFlight: 0,
  };
}

export function createPolicyCircuitBreaker({
  failureThreshold = 3,
  quotaCooldownMs = DEFAULT_MS.QUOTA,
  rateLimitCooldownMs = DEFAULT_MS.RATE_LIMIT,
  transientCooldownMs = DEFAULT_MS.TRANSIENT,
  halfOpenMaxProbes = 1,
  now = () => Date.now(),
} = {}) {
  const sizes = { failureThreshold, quotaCooldownMs, rateLimitCooldownMs, transientCooldownMs, halfOpenMaxProbes };
  for (const [key, value] of Object.entries(sizes)) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError(`${key} 必须为正安全整数`);
  }
  if (typeof now !== 'function') throw new TypeError('now 必须是函数');
  function clock() {
    const time = now();
    if (!nonnegativeInt(time)) throw new RangeError('now 必须返回非负安全整数毫秒值');
    return time;
  }

  const cooldowns = { QUOTA: quotaCooldownMs, RATE_LIMIT: rateLimitCooldownMs, TRANSIENT: transientCooldownMs };
  const states = new Map();

  function current(driverId, timestamp) {
    const entry = states.get(driverId) ?? closed(driverId);
    if (entry.state === 'open' && !entry.manual && timestamp >= entry.openUntil) {
      entry.state = 'half-open';
      entry.openUntil = null;
    }
    return entry;
  }

  // 选路和执行共用门禁判断。只在实际派发时占用探针，拒绝原因使用同一时刻的状态。
  function canDispatch(driverId, { reserve = true, onBlocked } = {}) {
    const timestamp = clock();
    const entry = current(driverId, timestamp);
    if (entry.state === 'closed') return true;
    if (entry.state === 'half-open' && entry.probesInFlight < halfOpenMaxProbes) {
      if (reserve) entry.probesInFlight++;
      return true;
    }
    onBlocked?.(Object.freeze({
      id: driverId, state: entry.state, manual: entry.manual, kind: entry.lastFailureKind,
      retryAfterMs: entry.openUntil === null ? null : entry.openUntil - timestamp,
    }));
    return false;
  }

  function manualReset(driverId) {
    states.set(driverId, closed(driverId));
  }

  function manualTrip(driverId) {
    states.set(driverId, locked(driverId));
  }

  function noteSuccess(driverId) {
    const entry = current(driverId, clock());
    if (entry.state === 'closed' || entry.probesInFlight > 0) manualReset(driverId);
  }

  function noteFailure(driverId, errorLike) {
    const timestamp = clock();
    const failure = classify(errorLike, timestamp, cooldowns);
    const { kind, cooldownHintMs } = failure;
    const entry = current(driverId, timestamp);
    if (entry.manual) return failure;
    if (kind === K.AUTH) {
      states.set(driverId, locked(driverId, kind));
      return failure;
    }

    const probing = entry.state === 'half-open';
    if (probing && entry.probesInFlight === 0) return failure;
    if (!failure.tripBreaker) {
      if (probing) entry.probesInFlight--;
      else if (entry.state === 'closed') manualReset(driverId);
      return failure;
    }

    // 已在途的请求只能延长既有熔断，不能提前解除或缩短它。
    if (entry.state === 'open' && (countedKind(kind) || timestamp + cooldownHintMs <= entry.openUntil)) {
      return failure;
    }
    const count = entry.lastFailureKind === kind ? Math.min(entry.consecutiveFailures + 1, Number.MAX_SAFE_INTEGER) : 1;
    if (!probing && countedKind(kind) && count < failureThreshold) {
      states.set(driverId, { ...entry, lastFailureKind: kind, consecutiveFailures: count });
      return failure;
    }

    const cooldownMs = probing
      ? Math.min(MAX_BACKOFF_MS, Math.max(entry.cooldownMs * 2, cooldownHintMs))
      : cooldownHintMs;
    const openUntil = timestamp + cooldownMs;
    if (!Number.isSafeInteger(openUntil)) throw new RangeError('冷却截止时间超出安全整数范围');
    states.set(driverId, {
      driverId, state: 'open', manual: false, consecutiveFailures: count,
      lastFailureKind: kind, cooldownMs, openUntil, probesInFlight: 0,
    });
    return failure;
  }

  function describe(driverId) {
    return Object.freeze({ ...current(driverId, clock()) });
  }

  function summary() {
    const timestamp = clock();
    const counts = { total: states.size, closed: 0, open: 0, halfOpen: 0, manualLocked: 0 };
    for (const id of states.keys()) {
      const { state, manual } = current(id, timestamp);
      counts[state === 'half-open' ? 'halfOpen' : state]++;
      if (manual) counts.manualLocked++;
    }
    return Object.freeze(counts);
  }

  function snapshots(persist) {
    const timestamp = clock();
    return Object.freeze(Array.from(states.keys(), driverId => {
      const copy = { ...current(driverId, timestamp) };
      // 探针属于当前进程，重启后不会再收到它们的结果。
      if (persist) copy.probesInFlight = 0;
      return Object.freeze(copy);
    }));
  }

  function importSnapshot(snap) {
    if (read(snap, 'version') !== 1) return 0;
    const records = read(snap, 'states');
    const timestamp = clock();
    let imported = 0;
    try {
      if (!Array.isArray(records)) return 0;
      for (let i = 0; i < records.length; i++) {
        let entry;
        try {
          entry = restore(records[i], timestamp, failureThreshold);
        } catch {
          continue;
        }
        if (!entry) continue;
        const local = states.get(entry.driverId);
        if (local?.manual || local?.probesInFlight) continue;
        states.set(entry.driverId, entry);
        imported++;
      }
    } catch {
      // 损坏的数组也可能在读取长度时抛错，保留此前成功恢复的项。
    }
    return imported;
  }

  return Object.freeze({
    canDispatch, noteFailure, noteSuccess, manualTrip, manualReset, describe, summary,
    listStates: () => snapshots(false),
    exportSnapshot: () => Object.freeze({ version: 1, states: snapshots(true) }),
    importSnapshot,
  });
}

export function pickHealthyDriver(breaker, candidateIds, { preferredId = '' } = {}) {
  if (!Array.isArray(candidateIds)) throw new TypeError('candidateIds 必须是成员标识数组');
  const ids = [...new Set(candidateIds)];
  const preferredIndex = ids.indexOf(preferredId);
  if (preferredIndex > 0) {
    ids.splice(preferredIndex, 1);
    ids.unshift(preferredId);
  }

  const reasons = [];
  let retryAfterMs = null;
  const preview = {
    reserve: false,
    onBlocked(reason) {
      reasons.push(reason);
      const wait = reason.retryAfterMs;
      if (wait !== null && (retryAfterMs === null || wait < retryAfterMs)) retryAfterMs = wait;
    },
  };
  for (const id of ids) {
    if (breaker.canDispatch(id, preview)) return Object.freeze({ ok: true, id });
  }
  return Object.freeze({ ok: false, id: null, retryAfterMs, reasons: Object.freeze(reasons) });
}

export async function wrapWithCircuit(breaker, driverId, fn) {
  if (typeof fn !== 'function') throw new TypeError('fn 必须是函数');
  let retryAfterMs = null;
  const allowed = breaker.canDispatch(driverId, {
    onBlocked(reason) { retryAfterMs = reason.retryAfterMs; },
  });
  if (!allowed) {
    throw Object.assign(new Error('熔断门禁拒绝派发'), { code: 'CIRCUIT_OPEN', retryAfterMs });
  }

  let value;
  try {
    value = await fn();
  } catch (error) {
    try {
      breaker.noteFailure(driverId, error);
    } catch {
      // 回报异常不能替换调用方需要判断的原始错误。
    }
    throw error;
  }
  breaker.noteSuccess(driverId);
  return value;
}
