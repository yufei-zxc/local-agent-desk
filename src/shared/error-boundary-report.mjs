import { createHash } from 'node:crypto';
import nodeProcess from 'node:process';
import { types } from 'node:util';

const blocked = Symbol('unreadable');
const nativeStackGetter = Object.getOwnPropertyDescriptor(new Error(), 'stack')?.get;
const prepareStackTrace = Object.getOwnPropertyDescriptor(Error, 'prepareStackTrace')?.value;

function isObject(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

// 配置、普通对象和传输数据只读自有属性；仅原生错误和实例方法需要沿原型查找。
function field(object, key, inherited = false) {
  for (let depth = 0; isObject(object); depth++) {
    if (depth >= 16 || types.isProxy(object)) return blocked;
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (descriptor) {
      return object !== Object.prototype && Object.hasOwn(descriptor, 'value') ? descriptor.value : blocked;
    }
    if (!inherited) return;
    object = Object.getPrototypeOf(object);
  }
}

function limit(value, fallback) {
  return Number.isSafeInteger(value) ? Math.max(0, value) : fallback;
}

function clean(value, maxLength) {
  // 不对外部对象做隐式字符串转换，避免调用 toString / Symbol.toPrimitive。
  if (!['string', 'number', 'bigint', 'boolean'].includes(typeof value)) return '';
  return String(value)
    .replace(/\x1b\[[\d;?]*[ -/]*[@-~]/g, '')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .replace(/(?:\b[a-z]:[\\/]*)?[\\/](?:users|home|profiles|用户|documents(?: |%20)and(?: |%20)settings)[\\/]+[^\\/:"*?<>|]+/gi, '~')
    .replace(/\/(?:var\/)?root(?=\/|$)/gi, '~')
    .replace(/\b[a-z]:[\\/]+[^\\/:"*?<>|\s]*/gi, '~')
    .trim()
    .slice(0, maxLength).trimEnd();
}

function messageOf(error, maxLength) {
  if (maxLength === 0) return '';
  if (error == null) return String(error).slice(0, maxLength);
  const seen = new Set();
  // 仅在外层没有可用消息时追溯 cause，不把整个异常图带入报告。
  for (let depth = 0; depth < 8 && error != null && !seen.has(error); depth++) {
    const text = clean(isObject(error) ? field(error, 'message', types.isNativeError(error)) : error, maxLength);
    if (text) return text;
    seen.add(error);
    error = field(error, 'cause');
  }
  return 'Unknown error'.slice(0, maxLength).trimEnd();
}

function stackOf(error) {
  if (!isObject(error) || types.isProxy(error)) return '';
  const descriptor = Object.getOwnPropertyDescriptor(error, 'stack');
  if (!descriptor) return '';
  if (Object.hasOwn(descriptor, 'value')) return typeof descriptor.value === 'string' ? descriptor.value : '';

  // V8 的原生 stack 是惰性访问器，格式化首行时还会读取 name 和 message。
  if (!nativeStackGetter || descriptor.get !== nativeStackGetter || !types.isNativeError(error)) return '';
  if (field(Error, 'prepareStackTrace') !== prepareStackTrace) return '';
  for (const key of ['name', 'message']) {
    const value = field(error, key, true);
    if (value !== undefined && typeof value !== 'string') return '';
  }
  try {
    const stack = nativeStackGetter.call(error);
    return typeof stack === 'string' ? stack : '';
  } catch {
    return '';
  }
}

export function normalizeErrorEvent(err, options = {}) {
  const maxStackLines = limit(field(options, 'maxStackLines'), 8);
  const maxMessageLen = limit(field(options, 'maxMessageLen'), 400);
  const stackLines = [];
  if (maxStackLines) {
    for (const [line] of stackOf(err).matchAll(/[^\r\n\u2028\u2029]+/g)) {
      const text = clean(line, 400);
      if (text) stackLines.push(text);
      if (stackLines.length === maxStackLines) break;
    }
  }
  return {
    name: clean(field(err, 'name', types.isNativeError(err)), 80) || 'Error',
    code: clean(field(err, 'code'), 64),
    source: clean(field(options, 'source'), 120) || 'unknown',
    message: messageOf(err, maxMessageLen),
    stackLines,
  };
}

function skeleton(message) {
  return message
    // 先处理带标签的 ID，保留标签，只替换值。
    .replace(/(\b(?:(?:request|req|trace|span|session|task|job|user|order|correlation)[_ -]?)?(?:id|uuid|guid)\b(?:\s*[:=#]\s*|\s+)["']?)[\w-]+/gi, '$1#')
    .replace(/(\b(?:req|request|trace|span|session)\s*[:=#]\s*)[\w-]+/gi, '$1#')
    .replace(/\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/gi, '#')
    .replace(/\d{1,2}:\d{2}:\d{2}(?:\.\d+)?/g, '#')
    .replace(/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/gi, '#')
    // 数字先归一，再折叠含数字的标识符和纯十六进制串。
    .replace(/\d+(?:\.\d+)?/g, '0')
    .replace(/\b(?:[a-z]*0[a-z0]*|[a-f]{8,})\b/gi, '#');
}

export function computeErrorFingerprint(normalized) {
  const text = key => {
    const value = field(normalized, key);
    return typeof value === 'string' ? value : '';
  };
  const parts = [text('source'), text('name'), text('code'), skeleton(text('message'))];
  // 逐个编码字符串，避免数组继承的 toJSON 改写指纹输入。
  const encoded = `[${parts.map(part => JSON.stringify(part)).join(',')}]`;
  return createHash('sha256').update(encoded).digest('hex').slice(0, 12);
}

function copySample(sample) {
  return { ...sample, stackLines: [...sample.stackLines] };
}

function copyBucket(bucket) {
  return { ...bucket, sample: copySample(bucket.sample), sources: [...bucket.sources] };
}

// 仅遍历本模块按固定结构新建的数据，不递归访问或冻结调用方的对象图。
function freezeCopy(value) {
  if (isObject(value)) {
    for (const child of Object.values(value)) freezeCopy(child);
    Object.freeze(value);
  }
  return value;
}

const snapshotVersion = 1;
const maxStoredMessage = 65_536;
const maxStoredLines = 256;

function check(condition, fieldName) {
  if (!condition) throw new TypeError(`无效的错误摘要或快照：${fieldName}`);
}

// 严格传输格式：只接受完整的自有数据属性，禁止多余键、访问器、代理和自定义原型。
function shape(value, keys) {
  check(value !== null && typeof value === 'object' && !types.isProxy(value), '对象');
  const proto = Object.getPrototypeOf(value);
  check(proto === Object.prototype || proto === null, '原型');
  check(Reflect.ownKeys(value).length === keys.length, '字段数量');
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    check(descriptor?.enumerable && Object.hasOwn(descriptor, 'value'), key);
  }
}

function readList(value, max, readItem) {
  check(!types.isProxy(value) && Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype, '数组');
  if (value.length > max) throw new RangeError(`数组长度超出上限 ${max}`);
  check(Reflect.ownKeys(value).length === value.length + 1, '数组字段');
  const items = [];
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, i);
    check(descriptor?.enumerable && Object.hasOwn(descriptor, 'value'), '数组元素');
    items.push(readItem(descriptor.value));
  }
  return items;
}

function readText(value, max, allowEmpty = false) {
  check(typeof value === 'string' && (allowEmpty || value.length > 0) && value.length <= max
    && clean(value, max) === value, '未清洗或超长文本');
  return value;
}

function readSample(sample) {
  shape(sample, ['source', 'name', 'code', 'message', 'stackLines']);
  return {
    source: readText(sample.source, 120),
    name: readText(sample.name, 80),
    code: readText(sample.code, 64, true),
    message: readText(sample.message, maxStoredMessage, true),
    stackLines: readList(sample.stackLines, maxStoredLines, line => readText(line, 400)),
  };
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function readBucket(raw, strict) {
  if (strict) shape(raw, ['fingerprint', 'count', 'firstSeenAt', 'lastSeenAt', 'sample', 'sources']);
  const fingerprint = field(raw, 'fingerprint');
  const count = field(raw, 'count');
  check(typeof fingerprint === 'string' && fingerprint.length > 0, 'fingerprint');
  check(isCount(count) && count > 0, 'count');
  const bucket = { fingerprint, count };
  const firstSeenAt = field(raw, 'firstSeenAt');
  const lastSeenAt = field(raw, 'lastSeenAt');
  if (strict || firstSeenAt !== undefined || lastSeenAt !== undefined) {
    check(Number.isFinite(firstSeenAt) && Number.isFinite(lastSeenAt) && firstSeenAt <= lastSeenAt, '时间范围');
    check(count !== 1 || firstSeenAt === lastSeenAt, '单次记录时间');
    bucket.firstSeenAt = firstSeenAt;
    bucket.lastSeenAt = lastSeenAt;
  }
  const sample = field(raw, 'sample');
  const sources = field(raw, 'sources');
  if (strict || sample !== undefined) bucket.sample = readSample(sample);
  if (strict || sources !== undefined) bucket.sources = readList(sources, 1, source => readText(source, 120));
  if (strict) {
    check(fingerprint === computeErrorFingerprint(bucket.sample), '桶指纹与样本不匹配');
    check(bucket.sources[0] === bucket.sample.source, 'sources');
  }
  return bucket;
}

function indexBuckets(list, max, strict) {
  const index = new Map();
  for (const bucket of readList(list, max, raw => readBucket(raw, strict))) {
    check(!index.has(bucket.fingerprint), '重复指纹');
    index.set(bucket.fingerprint, bucket);
  }
  return index;
}

export function diffErrorSummaries(prevSummary, currSummary) {
  const index = summary => indexBuckets(field(summary, 'buckets') ?? [], Infinity, false);
  const prev = index(prevSummary);
  const curr = index(currSummary);
  const result = { added: [], regressed: [], improved: [], resolved: [] };
  for (const [fingerprint, bucket] of curr) {
    const prevCount = prev.get(fingerprint)?.count ?? 0;
    const currCount = bucket.count;
    const delta = currCount - prevCount;
    if (delta === 0) continue;
    const group = !prevCount ? result.added : delta > 0 ? result.regressed : result.improved;
    group.push({ ...bucket, prevCount, currCount, delta });
  }
  for (const [fingerprint, bucket] of prev) {
    if (!curr.has(fingerprint)) {
      result.resolved.push({ ...bucket, prevCount: bucket.count, currCount: 0, delta: -bucket.count });
    }
  }
  return freezeCopy(result);
}

function readSnapshot(snapshot, maxBuckets, maxRecentSamples) {
  shape(snapshot, ['version', 'totalCount', 'bucketCount', 'evictedCount', 'buckets', 'recentSamples']);
  const { version, totalCount, bucketCount, evictedCount } = snapshot;
  check(version === snapshotVersion, 'version');
  check(isCount(totalCount) && isCount(evictedCount) && evictedCount <= totalCount, '累计次数');
  const buckets = indexBuckets(snapshot.buckets, maxBuckets, true);
  check(bucketCount === buckets.size, 'bucketCount');
  let remaining = totalCount - evictedCount;
  for (const bucket of buckets.values()) {
    remaining -= bucket.count;
    check(remaining >= 0, '桶计数超出总数');
    bucket.sources = new Set(bucket.sources);
  }
  check(remaining === 0, '计数不守恒');
  const recentSamples = readList(snapshot.recentSamples, Math.min(maxRecentSamples, totalCount), entry => {
    shape(entry, ['fingerprint', 'seenAt', 'sample']);
    const sample = readSample(entry.sample);
    check(entry.fingerprint === computeErrorFingerprint(sample), '最近样本指纹');
    check(Number.isFinite(entry.seenAt), 'seenAt');
    return { fingerprint: entry.fingerprint, seenAt: entry.seenAt, sample };
  });
  // 最近样本可能跨越淘汰和同指纹重建。倒序核对每个驻留桶最近的一段记录。
  const order = [...buckets.values()];
  const matched = new Map();
  let missing = 0;
  for (let i = recentSamples.length - 1; i >= 0; i--) {
    const { fingerprint, seenAt } = recentSamples[i];
    const bucket = buckets.get(fingerprint);
    const hits = matched.get(fingerprint) ?? 0;
    if (!bucket || hits === bucket.count) {
      check(++missing <= evictedCount, '最近样本计数');
      continue;
    }
    if (!hits) check(order.pop() === bucket && seenAt === bucket.lastSeenAt, '最近样本与 LRU 顺序');
    if (hits + 1 === bucket.count) check(seenAt === bucket.firstSeenAt, '首次记录时间');
    matched.set(fingerprint, hits + 1);
  }
  return { buckets, recentSamples, totalCount, evictedCount };
}

export function createErrorAggregator(options = {}) {
  const maxBuckets = limit(field(options, 'maxBuckets'), 200);
  const maxRecentSamples = limit(field(options, 'maxRecentSamples'), 5);
  const clock = field(options, 'now');
  const now = typeof clock === 'function' ? clock : () => Date.now();
  let buckets = new Map();
  let recentSamples = [];
  let totalCount = 0;
  let evictedCount = 0;

  function record(err, opts) {
    if (totalCount === Number.MAX_SAFE_INTEGER) throw new RangeError('累计次数已达安全整数上限');
    const sample = normalizeErrorEvent(err, opts);
    const fingerprint = computeErrorFingerprint(sample);
    const time = now();
    if (!Number.isFinite(time)) throw new TypeError('now() 必须返回有限的时间戳');
    const previous = buckets.get(fingerprint);
    const seenAt = Math.max(time, previous?.firstSeenAt ?? time);
    const bucket = previous ?? {
      fingerprint, count: 0, firstSeenAt: seenAt, lastSeenAt: seenAt, sample, sources: new Set(),
    };
    bucket.count++;
    bucket.lastSeenAt = seenAt;
    bucket.sources.add(sample.source);
    totalCount++;

    // Map 的插入顺序就是出现顺序；同毫秒的多次记录也能正确淘汰。
    buckets.delete(fingerprint);
    buckets.set(fingerprint, bucket);
    if (buckets.size > maxBuckets) {
      const oldest = buckets.keys().next().value;
      evictedCount += buckets.get(oldest).count;
      buckets.delete(oldest);
    }
    if (maxRecentSamples) {
      recentSamples.push({ fingerprint, seenAt, sample });
      if (recentSamples.length > maxRecentSamples) recentSamples.shift();
    }
    return copyBucket(bucket);
  }

  function topErrors(n = 10) {
    return [...buckets.values()].reverse()
      .sort((a, b) => b.count - a.count)
      .slice(0, limit(n, 10))
      .map(copyBucket);
  }

  function snapshotOf(orderedBuckets) {
    return {
      totalCount,
      bucketCount: buckets.size,
      evictedCount,
      buckets: orderedBuckets,
      recentSamples: recentSamples.map(entry => ({ ...entry, sample: copySample(entry.sample) })),
    };
  }

  function summary() {
    return snapshotOf(topErrors(buckets.size));
  }

  function exportBuckets() {
    // 保留 Map 从最久到最近的顺序，不能从排行或时间戳重建同毫秒的 LRU。
    const data = snapshotOf(Array.from(buckets.values(), copyBucket));
    for (const { sample } of [...data.buckets, ...data.recentSamples]) {
      if (sample.message.length > maxStoredMessage || sample.stackLines.length > maxStoredLines) {
        throw new RangeError('样本超出快照上限');
      }
    }
    return freezeCopy({ version: snapshotVersion, ...data });
  }

  function importBuckets(snapshot) {
    // 校验、复制全部完成再一次性替换状态，失败时旧数据仍可用。
    ({ buckets, recentSamples, totalCount, evictedCount } = readSnapshot(snapshot, maxBuckets, maxRecentSamples));
  }

  function reset() {
    buckets.clear();
    recentSamples.length = 0;
    totalCount = evictedCount = 0;
  }

  return { record, topErrors, summary, reset, exportBuckets, importBuckets };
}

const rejectionObservers = new WeakSet();

// 只有显式指定这两种命令行模式时，单独监听拒绝也不会改变 Node 的退出规则。
function canObserveStandalone() {
  const args = nodeProcess.execArgv;
  const i = args.findLastIndex(arg => /^--unhandled[-_]rejections(?:=|$)/.test(arg));
  if (i < 0) return false;
  const mode = args[i].split('=')[1] ?? args[i + 1];
  return mode === 'warn' || mode === 'none';
}

export function installProcessErrorHooks(options = {}) {
  const aggregator = field(options, 'aggregator');
  const provided = field(options, 'processLike');
  const emitter = provided === undefined ? globalThis.process : provided;
  const source = clean(field(options, 'source'), 120) || 'node';
  const record = field(aggregator, 'record', true);
  const on = field(emitter, 'on', true);
  const off = field(emitter, 'off', true) ?? field(emitter, 'removeListener', true);
  if (typeof record !== 'function' || typeof on !== 'function' || typeof off !== 'function') {
    throw new TypeError('需要 aggregator.record 和 processLike.on、off 或 removeListener');
  }

  const rejection = 'unhandledRejection';
  const subscriptions = new Map();
  let disposed = false;

  function capture(error) {
    if (disposed) return;
    try {
      Reflect.apply(record, aggregator, [error, { source }]);
    } catch {
      // 诊断失败不能替换正在上报的异常或中断宿主的其他监听器。
    }
  }

  function listen(event, handler) {
    subscriptions.set(event, handler);
    Reflect.apply(on, emitter, [event, handler]);
  }

  function remove(event) {
    const handler = subscriptions.get(event);
    if (!handler) return;
    subscriptions.delete(event);
    Reflect.apply(off, emitter, [event, handler]);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const event of subscriptions.keys()) remove(event);
  }

  // Node 默认会把无人处理的拒绝提升为未捕获异常。成为唯一的 rejection
  // 监听器会阻止这个过程，因此只在宿主已有处理器时旁听，其他时候由 monitor 采集。
  function hasHostHandler() {
    return nodeProcess.listeners(rejection).some(handler => !rejectionObservers.has(handler));
  }

  try {
    listen('uncaughtExceptionMonitor', capture);
    if (emitter !== nodeProcess || canObserveStandalone()) {
      listen(rejection, capture);
    } else {
      rejectionObservers.add(capture);
      listen('newListener', (event, handler) => {
        if (!disposed && event === rejection && !rejectionObservers.has(handler) && !subscriptions.has(rejection)) {
          listen(rejection, capture);
        }
      });
      listen('removeListener', (event, handler) => {
        if (!disposed && event === rejection && !rejectionObservers.has(handler) && !hasHostHandler()) {
          remove(rejection);
        }
      });
      if (hasHostHandler()) listen(rejection, capture);
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return dispose;
}

function cell(value) {
  return clean(value, 400)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\|`*_~!\[\]()]/g, '\\$&')
    .replace(/:(?=\/\/)/g, '&#58;').replace(/\b(www)\./gi, '$1&#46;').replaceAll('@', '&#64;');
}

export function formatErrorReportMarkdown(aggregatorOrSummary, options = {}) {
  const summarize = field(aggregatorOrSummary, 'summary');
  const summary = typeof summarize === 'function' ? Reflect.apply(summarize, aggregatorOrSummary, []) : aggregatorOrSummary;
  const total = limit(field(summary, 'totalCount'), 0);
  if (!total) return '暂无错误记录。';

  const topN = limit(field(options, 'topN'), 10);
  const buckets = field(summary, 'buckets');
  const size = !types.isProxy(buckets) && Array.isArray(buckets) ? buckets.length : 0;
  const evicted = limit(field(summary, 'evictedCount'), 0);
  const lines = [
    '## 错误聚合摘要', '',
    `累计 **${total}** 次错误，当前 **${size}** 个指纹，已淘汰 **${evicted}** 次错误。`,
  ];
  if (topN && size) {
    lines.push('', '| 指纹 | 次数 | 来源 | 类型 | 错误码 | 消息 |', '| --- | ---: | --- | --- | --- | --- |');
    for (let i = 0; i < Math.min(size, topN); i++) {
      const bucket = field(buckets, i);
      const sample = field(bucket, 'sample');
      const cells = [field(bucket, 'fingerprint'), field(bucket, 'count'), field(sample, 'source'),
        field(sample, 'name'), field(sample, 'code'), field(sample, 'message')];
      lines.push(`| ${cells.map(cell).join(' | ')} |`);
    }
  }
  return lines.join('\n');
}
