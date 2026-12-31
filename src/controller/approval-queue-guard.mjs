import { createHash } from 'node:crypto';
import { types } from 'node:util';

const risks = new Set(['low', 'medium', 'high', 'critical']);
const finalStatus = { approve: 'approved', reject: 'rejected', expire: 'expired' };
const schemaVersion = 1;
const statFields = ['pending', 'approved', 'rejected', 'expired', 'conflictBlocked', 'auditSize'];
const pendingFields = ['id', 'sessionId', 'taskId', 'summary', 'risk', 'createdAt', 'expiresAt', 'status', 'version'];
const auditFields = ['event', 'at', 'id', 'risk', 'version'];

const isCount = value => Number.isSafeInteger(value) && value >= 0;
const isTtl = value => isCount(value) && value > 0;
const label = value => typeof value === 'string' ? value.trim() : '';
const isLabel = value => !!value && value === label(value);
const singleLine = value => value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim();
const failure = code => Object.freeze({ ok: false, code });
const success = record => Object.freeze({ ok: true, record });

// 仅直接展示短标识；含控制字符、自由文本或长数字串的值用稳定代号关联。
function auditLabel(value) {
  if (/^[\p{L}\p{N}_.-]{1,80}$/u.test(value) && !/\d{7,}/.test(value)) return value;
  const encoding = value.isWellFormed() ? 'utf8' : 'utf16le';
  return `ref:${createHash('sha256').update(value, encoding).digest('hex').slice(0, 16)}`;
}

// 仅读取自有数据属性。校验前不做解构、展开或 JSON 序列化，以免执行访问器。
function dataObject(input, required, optional = []) {
  if (!input || typeof input !== 'object' || types.isProxy(input)) return null;
  const proto = Object.getPrototypeOf(input);
  if (proto !== Object.prototype && proto !== null) return null;
  const copy = {};
  for (const key of Reflect.ownKeys(input)) {
    if (!required.includes(key) && !optional.includes(key)) return null;
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (!field.enumerable || !Object.hasOwn(field, 'value')) return null;
    copy[key] = field.value;
  }
  return required.every(key => Object.hasOwn(copy, key)) ? copy : null;
}

function dataArray(input, capacity = Infinity) {
  if (types.isProxy(input) || !Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype
    || input.length > capacity || Reflect.ownKeys(input).length !== input.length + 1) return null;
  const copy = [];
  for (let i = 0; i < input.length; i++) {
    const field = Object.getOwnPropertyDescriptor(input, i);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) return null;
    copy.push(field.value);
  }
  return copy;
}

function emptyState() {
  return {
    pending: new Map(), terminal: new Map(), audit: [], next: 0, lastAt: 0,
    totals: { approved: 0, rejected: 0, expired: 0, conflictBlocked: 0 },
  };
}

function lifetimeCount({ pending, totals }) {
  return pending.size + totals.approved + totals.rejected + totals.expired;
}

// 每个 ID 的奇数版本对应入队，偶数版本对应终态；审计环只保留历史的连续尾部。
function validHistory(state, exportedAt) {
  const latest = new Map();
  let completed = 0;
  for (const entries of [state.pending, state.terminal]) {
    for (const [id, record] of entries) {
      const key = auditLabel(id);
      if (latest.has(key)) return false;
      const { version, status, risk, createdAt } = record;
      latest.set(key, { version, status, risk, createdAt });
      completed += Math.floor(record.version / 2);
    }
  }
  const { approved, rejected, expired } = state.totals;
  if (!isCount(lifetimeCount(state)) || completed !== approved + rejected + expired) return false;

  const remaining = { approved, rejected, expired };
  let until = exportedAt;
  for (let i = state.audit.length - 1; i >= 0; i--) {
    const entry = state.audit[i];
    const record = latest.get(entry.id);
    if (!record || record.version !== entry.version || entry.version < 1 || !risks.has(entry.risk)
      || !isCount(entry.at) || entry.at > until) return false;
    until = entry.at;

    const decision = entry.event === 'approve' || entry.event === 'reject';
    if (Object.hasOwn(entry, 'actor') !== decision) return false;
    if (decision && (!isLabel(entry.actor) || (auditLabel(entry.actor) !== entry.actor
      && !/^ref:[0-9a-f]{16}$/.test(entry.actor)))) return false;
    if (entry.event === 'enqueue') {
      if (record.version % 2 !== 1 || record.risk !== entry.risk
        || (record.createdAt !== undefined && entry.at !== record.createdAt)) return false;
    } else {
      if (!decision && entry.event !== 'expire') return false;
      const status = finalStatus[entry.event];
      if (record.version % 2 !== 0 || (record.status && record.status !== status)) return false;
      remaining[status]--;
    }
    latest.set(entry.id, { version: record.version - 1, risk: entry.risk });
  }
  // 末次终态即使已被环淘汰，也必须在累计统计中有对应名额。
  for (const record of latest.values()) {
    if (record.status && record.status !== 'pending') remaining[record.status]--;
  }
  return Object.values(remaining).every(isCount);
}

function restore(snapshot, at, maxPending, maxAudit) {
  const data = dataObject(snapshot, ['schemaVersion', 'exportedAt', 'pending', 'terminal', 'stats', 'audit']);
  if (!data || data.schemaVersion !== schemaVersion || !isCount(data.exportedAt) || data.exportedAt > at) return null;
  const stats = dataObject(data.stats, statFields);
  if (!stats || !Object.values(stats).every(isCount)) return null;
  const pending = dataArray(data.pending, maxPending);
  const terminal = dataArray(data.terminal);
  const audit = dataArray(data.audit, maxAudit);
  if (!pending || !terminal || !audit || stats.pending !== pending.length || stats.auditSize !== audit.length) return null;

  const state = emptyState();
  for (const item of pending) {
    const record = dataObject(item, pendingFields);
    if (!record || !isLabel(record.id) || !isLabel(record.sessionId) || state.pending.has(record.id)
      || typeof record.taskId !== 'string' || typeof record.summary !== 'string' || !risks.has(record.risk)
      || record.status !== 'pending' || !isCount(record.version) || record.version % 2 !== 1
      || !Number.isSafeInteger(record.version + 1) || !isCount(record.createdAt) || !isCount(record.expiresAt)
      || record.createdAt > data.exportedAt || record.expiresAt <= data.exportedAt) return null;
    state.pending.set(record.id, Object.freeze(record));
  }
  for (const item of terminal) {
    const record = dataObject(item, ['id', 'status', 'version']);
    if (!record || !isLabel(record.id) || state.pending.has(record.id) || state.terminal.has(record.id)
      || !Object.values(finalStatus).includes(record.status) || !isCount(record.version)
      || record.version < 2 || record.version % 2 !== 0) return null;
    state.terminal.set(record.id, { status: record.status, version: record.version });
  }
  for (const item of audit) {
    const entry = dataObject(item, auditFields, ['actor']);
    if (!entry) return null;
    state.audit.push(Object.freeze(entry));
  }
  state.next = audit.length === maxAudit ? 0 : audit.length;
  for (const key of Object.keys(state.totals)) state.totals[key] = stats[key];
  return validHistory(state, data.exportedAt) ? state : null;
}

export function createApprovalQueue({
  defaultTtlMs = 1_800_000,
  maxPending = 200,
  maxAudit = 500,
  now = () => Date.now(),
} = {}) {
  if (!isTtl(defaultTtlMs)) throw new RangeError('defaultTtlMs must be a positive safe integer');
  if (!isCount(maxPending)) throw new RangeError('maxPending must be a non-negative safe integer');
  if (!isCount(maxAudit)) throw new RangeError('maxAudit must be a non-negative safe integer');
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  // 终态只保留状态和版本，审计环覆盖后仍能识别重试，复用 ID 时版本继续递增。
  let state = emptyState();

  function append(target, event, record, at) {
    if (maxAudit === 0) return;
    const entry = {
      event, at, id: auditLabel(record.id), risk: record.risk, version: record.version,
    };
    if (event === 'approve' || event === 'reject') entry.actor = auditLabel(record.actor);
    target.audit[target.next] = Object.freeze(entry);
    target.next = (target.next + 1) % maxAudit;
  }

  function finish(target, record, event, at, details) {
    const status = finalStatus[event];
    const version = record.version + 1;
    const result = Object.freeze({ ...record, status, version, ...details });
    target.pending.delete(record.id);
    target.terminal.set(record.id, { status, version });
    target.totals[status]++;
    append(target, event, result, at);
    return result;
  }

  function clock() {
    const at = now();
    if (!isCount(at)) throw new RangeError('now() must return a non-negative safe integer');
    return at;
  }

  // 同一次操作只采样一次时钟，系统时钟回拨时不倒退已观察到的时间。
  function sweep(target = state, time = clock()) {
    const at = Math.max(target.lastAt, time);
    target.lastAt = at;
    for (const record of target.pending.values()) {
      if (record.expiresAt <= at) finish(target, record, 'expire', at);
    }
    return at;
  }

  function enqueue(input = {}) {
    const { id, sessionId, taskId = '', summary = '', risk = 'medium', ttlMs = defaultTtlMs } = input ?? {};
    const key = label(id);
    const session = label(sessionId);
    if (!key) return failure('INVALID_ID');
    if (!session) return failure('INVALID_SESSION_ID');
    if (typeof taskId !== 'string') return failure('INVALID_TASK_ID');
    if (typeof summary !== 'string') return failure('INVALID_SUMMARY');
    if (!risks.has(risk)) return failure('INVALID_RISK');
    if (!isTtl(ttlMs)) return failure('INVALID_TTL');

    const createdAt = sweep();
    const { pending, terminal } = state;
    const expiresAt = createdAt + ttlMs;
    if (!Number.isSafeInteger(expiresAt)) return failure('INVALID_TTL');
    if (pending.has(key)) return failure('DUPLICATE_ID');
    if (pending.size >= maxPending) return failure('QUEUE_FULL');
    const version = (terminal.get(key)?.version ?? 0) + 1;
    // 给批准、拒绝或过期预留下一个安全整数，避免生成无法结束的待审批项。
    if (!Number.isSafeInteger(version + 1)) return failure('VERSION_EXHAUSTED');
    if (!Number.isSafeInteger(lifetimeCount(state) + 1)) return failure('COUNTER_EXHAUSTED');

    const record = Object.freeze({
      id: key, sessionId: session, taskId, summary, risk, createdAt, expiresAt,
      status: 'pending', version,
    });
    terminal.delete(key);
    pending.set(key, record);
    append(state, 'enqueue', record, createdAt);
    return success(record);
  }

  function decide(id, options = {}) {
    const { action, actor = 'user', note = '', expectedVersion } = options ?? {};
    if (action !== 'approve' && action !== 'reject') return failure('INVALID_ACTION');
    const operator = label(actor);
    if (!operator) return failure('INVALID_ACTOR');
    if (typeof note !== 'string') return failure('INVALID_NOTE');

    const key = label(id);
    const at = sweep();
    const { pending, terminal, totals } = state;
    const record = pending.get(key);
    if (!record) {
      const previous = terminal.get(key);
      if (!previous) return failure('NOT_FOUND');
      if (previous.status === 'expired') return failure('EXPIRED');
    }
    if (!record || (expectedVersion !== undefined && record.version !== expectedVersion)) {
      if (totals.conflictBlocked < Number.MAX_SAFE_INTEGER) totals.conflictBlocked++;
      return failure(record ? 'VERSION_CONFLICT' : 'ALREADY_DECIDED');
    }

    // 检查与提交之间没有异步边界；调用方只在成功后执行工作台动作。
    const cleanNote = singleLine(note).slice(0, 500).replace(/[\uD800-\uDBFF]$/, '');
    return success(finish(state, record, action, at, { actor: operator, note: cleanNote, decidedAt: at }));
  }

  function batchDecide(requests) {
    if (types.isProxy(requests) || !Array.isArray(requests)) throw new TypeError('requests must be an array');
    const results = [];
    let succeeded = 0;
    let conflictBlocked = 0;
    for (let i = 0; i < requests.length; i++) {
      const field = Object.getOwnPropertyDescriptor(requests, i);
      const request = dataObject(field?.value, ['id', 'action'], ['actor', 'note', 'expectedVersion']);
      const result = request ? decide(request.id, request) : failure('INVALID_REQUEST');
      if (result.ok) succeeded++;
      if (result.code === 'ALREADY_DECIDED' || result.code === 'VERSION_CONFLICT') conflictBlocked++;
      results.push(result);
    }
    const summary = Object.freeze({ succeeded, failed: results.length - succeeded, conflictBlocked });
    return Object.freeze({ results: Object.freeze(results), summary });
  }

  function listPending({ sessionId = null, risk = null } = {}) {
    sweep();
    const session = sessionId === null ? null : label(sessionId);
    const records = Array.from(state.pending.values()).filter(record =>
      (session === null || record.sessionId === session) && (risk === null || record.risk === risk)
    );
    records.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return Object.freeze(records);
  }

  function recentAudit(limit) {
    const { audit, next } = state;
    const count = isCount(limit) ? Math.min(limit, audit.length) : 0;
    // 从环中取最近 count 条，按写入先后返回。
    const start = next + audit.length - count;
    return Object.freeze(Array.from({ length: count }, (_, i) => audit[(start + i) % audit.length]));
  }

  function auditLog({ limit = 50 } = {}) {
    sweep();
    return recentAudit(limit);
  }

  function counts() {
    return Object.freeze({ pending: state.pending.size, ...state.totals, auditSize: state.audit.length });
  }

  function stats() {
    sweep();
    return counts();
  }

  function exportState() {
    const exportedAt = sweep();
    return Object.freeze({
      schemaVersion, exportedAt,
      pending: Object.freeze(Array.from(state.pending.values())),
      terminal: Object.freeze(Array.from(state.terminal, ([id, record]) => Object.freeze({ id, ...record }))),
      stats: counts(), audit: recentAudit(maxAudit),
    });
  }

  function importState(snapshot) {
    const at = clock();
    const candidate = restore(snapshot, at, maxPending, maxAudit);
    if (!candidate) return failure('INVALID_SNAPSHOT');
    // 停机期间的过期也只写入候选状态，最后一次性切换。
    sweep(candidate, at);
    state = candidate;
    return Object.freeze({ ok: true });
  }

  return Object.freeze({ enqueue, decide, batchDecide, listPending, auditLog, stats, exportState, importState });
}

export function formatApprovalSummaryMarkdown(statsObj) {
  const count = key => {
    const value = statsObj?.[key];
    return isCount(value) ? value : 0;
  };
  return `**审批队列** · 待审批 ${count('pending')} · 已批准 ${count('approved')} · 已拒绝 ${count('rejected')}`
    + ` · 已过期 ${count('expired')} · 冲突拦截 ${count('conflictBlocked')} · 审计 ${count('auditSize')}`;
}

function markdownText(value) {
  if (typeof value !== 'string') return '';
  return singleLine(value)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
    .replace(/[\\|`\[\]()*_!~]/g, '\\$&')
    .replaceAll(':', '&#58;').replaceAll('@', '&#64;').replace(/\bwww\./gi, 'www&#46;');
}

const riskNames = { low: '低', medium: '中', high: '高', critical: '严重' };

export function formatApprovalTableMarkdown(items, { title = '待审批队列' } = {}) {
  const heading = `### ${markdownText(title) || '待审批队列'}\n\n`;
  const rows = [];
  const list = !types.isProxy(items) && Array.isArray(items) ? items : [];
  for (let i = 0; i < list.length; i++) {
    const item = Object.getOwnPropertyDescriptor(list, i)?.value;
    if (!item || typeof item !== 'object' || types.isProxy(item)) continue;
    const field = name => Object.getOwnPropertyDescriptor(item, name)?.value;
    if (Object.hasOwn(item, 'status') && field('status') !== 'pending') continue;
    const id = markdownText(field('id'));
    if (!id) continue;
    const risk = field('risk');
    const version = field('version');
    const expiresAt = field('expiresAt');
    const cells = [id, risks.has(risk) ? riskNames[risk] : '未知',
      isCount(version) && version > 0 ? version : '—', isCount(expiresAt) ? expiresAt : '—'];
    rows.push(`| ${cells.join(' | ')} |`);
  }
  if (!rows.length) return `${heading}暂无待审批项。`;
  return `${heading}| 审批 ID | 风险 | 版本 | 到期时间（毫秒） |\n| --- | --- | ---: | ---: |\n${rows.join('\n')}`;
}
