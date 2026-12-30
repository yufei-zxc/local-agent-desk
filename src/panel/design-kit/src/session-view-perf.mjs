// A fixed-order projection keeps both caches sensitive to the same card fields.
// Counts can be flat or nested. Ignore the insertion order of count names.
function sessionFields(s) {
  const fields = [
    s.id, s.objective, s.startedAt, s.pendingApprovals, s.hasSummary,
    s.running, s.accepted, s.failed, s.blocked, s.pending,
  ];
  const { counts } = s;
  if (counts && typeof counts === 'object') {
    for (const key of Object.keys(counts).sort()) fields.push(key, counts[key]);
  } else {
    fields.push(counts);
  }
  return fields;
}

function searchText(s, parsed) {
  const parts = [s.id, s.objective];
  if (typeof parsed === 'string') {
    parts.push(parsed);
  } else if (parsed && typeof parsed === 'object') {
    for (const value of Object.values(parsed)) {
      if (typeof value === 'string') parts.push(value);
    }
  }
  return parts.join(' ').toLowerCase();
}

/** get(session) returns the cached { parsed, hay } pair. Treat it as read-only. */
export function createSessionDisplayCache(parseFn, { maxEntries = 600 } = {}) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 0) {
    throw new RangeError('maxEntries must be a non-negative integer');
  }

  const cache = new WeakMap();
  // A FIFO ring of weak keys bounds live entries without retaining old snapshots.
  const keys = [];
  let cursor = 0;
  let hits = 0;
  let misses = 0;

  function get(s) {
    const entry = cache.get(s);
    const signature = JSON.stringify(sessionFields(s));
    if (entry && entry.signature === signature) {
      hits++;
      return entry.value;
    }

    misses++;
    const parsed = parseFn(s);
    const value = { parsed, hay: searchText(s, parsed) };
    if (maxEntries === 0) return value;

    if (!entry) {
      const oldest = keys[cursor]?.deref();
      if (oldest) cache.delete(oldest);
      keys[cursor] = new WeakRef(s);
      cursor = (cursor + 1) % maxEntries;
    }
    cache.set(s, { signature, value });
    return value;
  }

  return { get, stats: () => ({ hits, misses }) };
}

/** Compile once per query. Accept a lowercase hay string or a display cache entry. */
export function createSessionSearchMatcher(query) {
  const terms = String(query ?? '').toLowerCase().match(/\S+/g);
  if (!terms) return () => true;

  return entry => {
    const hay = typeof entry === 'string' ? entry : entry?.hay;
    if (typeof hay !== 'string') return false;
    for (const term of terms) {
      if (!hay.includes(term)) return false;
    }
    return true;
  };
}

/** JSON tuples preserve order and escape arbitrary delimiters in user text. */
export function computeSessionListSignature(list, {
  current = '', filter = 'all', query = '', expanded = false,
} = {}) {
  return JSON.stringify([current, filter, query, expanded, list.map(sessionFields)]);
}

/** A selection outside the first page gets one extra slot, not a second page. */
export function sliceVisibleSessions(list, {
  pageSize = 48, expanded = false, selectedId = '',
} = {}) {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new RangeError('pageSize must be a positive integer');
  }
  const total = list.length;
  const visible = list.slice(0, expanded ? total : pageSize);
  if (!expanded && total > pageSize && selectedId != null && selectedId !== '') {
    const index = list.findIndex(s => s.id === selectedId);
    if (index >= pageSize) visible.push(list[index]);
  }
  const remaining = total - visible.length;
  return { visible, total, remaining, truncated: remaining > 0 };
}

/** Mark real SSE updates and completed refreshes, never heartbeat messages. */
export function createSmartPollGate({ sseQuietMs = 4500, now = () => Date.now() } = {}) {
  let lastActivity = -Infinity;
  function markActivity() {
    lastActivity = now();
  }

  function shouldPoll({ connMode, hidden = false, busy = false } = {}) {
    if (hidden || busy) return false;
    return connMode !== 'sse' || now() - lastActivity >= sseQuietMs;
  }

  return { markSseEvent: markActivity, markRefresh: markActivity, shouldPoll };
}

/** One active refresh and at most one shared trailing batch. Gap is start-to-start. */
export function createRefreshCoalescer(fn, { minGapMs = 150 } = {}) {
  if (!Number.isFinite(minGapMs) || minGapMs < 0) {
    throw new RangeError('minGapMs must be a non-negative finite number');
  }

  let active;
  let pending;
  let timer;
  let lastStart = -Infinity;
  const counts = { triggers: 0, runs: 0, coalesced: 0, cancelled: 0 };

  async function run() {
    timer = undefined;
    const batch = pending;
    pending = undefined;
    active = batch.promise; // Set before invoking fn, including synchronous reentry.
    lastStart = Date.now();
    counts.runs++;
    try {
      batch.resolve(await fn());
    } catch (error) {
      batch.reject(error);
    } finally {
      active = undefined;
      schedule();
    }
  }

  function schedule() {
    if (active || !pending) return;
    const delay = lastStart + minGapMs - Date.now();
    if (!pending.immediate && delay > 0) timer = setTimeout(run, delay);
    else void run();
  }

  function trigger() {
    counts.triggers++;
    if (pending) {
      counts.coalesced++;
      return pending.promise;
    }
    const batch = { immediate: false };
    batch.promise = new Promise((resolve, reject) => {
      batch.resolve = resolve;
      batch.reject = reject;
    });
    pending = batch;
    schedule();
    return batch.promise;
  }

  function flush() {
    if (!pending) return active ?? Promise.resolve();
    const batch = pending;
    batch.immediate = true; // Bypass the gap, never the active request.
    clearTimeout(timer);
    schedule();
    return batch.promise;
  }

  function cancel() {
    if (!pending) return;
    clearTimeout(timer);
    timer = undefined;
    pending.resolve();
    pending = undefined;
    counts.cancelled++;
  }

  function stats() {
    return { ...counts, running: Boolean(active), pending: Boolean(pending) };
  }

  return { trigger, flush, cancel, stats };
}

export function createTrailingDebounce(fn, waitMs = 120) {
  let timer;
  let args;

  function cancel() {
    if (timer !== undefined) clearTimeout(timer);
    timer = args = undefined;
  }

  function flush() {
    if (timer === undefined) return;
    const latest = args;
    cancel(); // Clear before invoking fn so it can safely schedule the next call.
    return fn(...latest);
  }

  function call(...next) {
    cancel();
    args = next;
    timer = setTimeout(flush, waitMs);
  }

  return { call, flush, cancel, pending: () => timer !== undefined };
}
