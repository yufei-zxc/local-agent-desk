import { Buffer } from 'node:buffer';

const claimedBodies = new WeakSet();
const maxTimerMs = 2 ** 31 - 1; // Node 会把更大的延迟重置为 1 ms。

function checkLimit(name, value, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new RangeError(`${name} 必须是 0 到 ${max} 之间的整数`);
  }
}

// 只移除本次操作注册的监听器，保留服务器及其他中间件的监听器。
function listen(target, handlers, cleanups) {
  const entries = Object.entries(handlers);
  cleanups.push(() => {
    for (const [event, handler] of entries) target.off(event, handler);
  });
  for (const [event, handler] of entries) target.on(event, handler);
}

export function parseContentLengthHeader(headerValue) {
  if (headerValue == null) return { valid: true, value: null };
  const fields = Array.isArray(headerValue) ? headerValue : [headerValue];
  const invalid = { valid: false, value: null };
  let value = null;
  for (const field of fields) {
    // Node 的响应头也可能直接给出数字。只允许 HTTP 的空格和水平制表符。
    if (typeof field !== 'string' && typeof field !== 'number') return invalid;
    for (const part of String(field).split(',')) {
      if (!/^[ \t]*[0-9]+[ \t]*$/.test(part)) return invalid;
      const n = Number(part);
      if (!Number.isSafeInteger(n) || (value !== null && value !== n)) return invalid;
      value = n;
    }
  }
  return { valid: value !== null, value };
}

export function isJsonContentType(headerValue) {
  if (Array.isArray(headerValue) && headerValue.length === 1) headerValue = headerValue[0];
  if (typeof headerValue !== 'string') return false;
  const media = /^[ \t]*application\/(?:[a-z0-9][a-z0-9!#$&^_.+-]*\+json|json)[ \t]*/i.exec(headerValue);
  if (!media) return false;

  // 连续匹配完整参数，不能跳过伪造的类型后缀、空参数或第二个媒体类型。
  const parameter = /;[ \t]*([!#$%&'*+.^_`|~a-z0-9-]+)[ \t]*=[ \t]*(?:([!#$%&'*+.^_`|~a-z0-9-]+)|"((?:[^"\\\x00-\x1f\x7f]|\\[\t -~])*)")[ \t]*/iy;
  const seen = new Set();
  parameter.lastIndex = media[0].length;
  while (parameter.lastIndex < headerValue.length) {
    const match = parameter.exec(headerValue);
    if (!match) return false;
    const name = match[1].toLowerCase();
    if (seen.has(name)) return false;
    seen.add(name);
    if (name === 'charset' && (match[2] ?? match[3]).toLowerCase() !== 'utf-8') return false;
  }
  return true;
}

export function classifyHttpPayloadError(err) {
  const code = typeof err === 'string' ? err : err?.code;
  const status = err?.status ?? err?.statusCode;

  if (status === 413 || err?.type === 'entity.too.large' || [
    'PAYLOAD_TOO_LARGE', 'BODY_TOO_LARGE', 'ERR_BODY_TOO_LARGE', 'ERR_PAYLOAD_TOO_LARGE',
    'ERR_BUFFER_TOO_LARGE', 'ERR_STRING_TOO_LONG',
  ].includes(code)) {
    return { status: 413, code: 'PAYLOAD_TOO_LARGE', message: '请求体超过大小限制。' };
  }
  if (status === 408 || err?.name === 'TimeoutError' || [
    'REQUEST_TIMEOUT', 'BODY_TIMEOUT', 'ETIMEDOUT', 'ESOCKETTIMEDOUT', 'ERR_HTTP_REQUEST_TIMEOUT',
    'ERR_REQUEST_TIMEOUT', 'ERR_SOCKET_TIMEOUT',
  ].includes(code)) {
    return { status: 408, code: 'REQUEST_TIMEOUT', message: '请求处理超时。' };
  }
  if (status === 499 || err?.name === 'AbortError' || err?.type === 'request.aborted' || [
    'CLIENT_ABORTED', 'REQUEST_ABORTED', 'ABORT_ERR', 'ECONNRESET', 'ECONNABORTED',
    'EPIPE', 'ERR_STREAM_PREMATURE_CLOSE', 'ERR_STREAM_DESTROYED',
  ].includes(code)) {
    return { status: 499, code: 'CLIENT_ABORTED', message: '客户端已断开连接。' };
  }
  if (code === 'INVALID_UTF8' || code === 'ERR_ENCODING_INVALID_ENCODED_DATA') {
    return { status: 400, code: 'INVALID_UTF8', message: '请求体不是有效的 UTF-8。' };
  }
  if (code === 'INVALID_CONTENT_LENGTH') {
    return { status: 400, code, message: '请求体长度声明无效。' };
  }
  if (code === 'EMPTY_BODY') {
    return { status: 400, code, message: '请求体不能为空。' };
  }
  if (code === 'BODY_ALREADY_READ') {
    return { status: 400, code, message: '请求体已开始读取或已读完。' };
  }
  if (code === 'INVALID_JSON' || err?.name === 'SyntaxError' || err?.type === 'entity.parse.failed') {
    return { status: 400, code: 'INVALID_JSON', message: '请求体不是有效的 JSON。' };
  }
  return { status: 400, code: 'BODY_READ_ERROR', message: '无法读取请求体。' };
}

function failure(err) {
  return { ok: false, ...classifyHttpPayloadError(err) };
}

export async function readBoundedJsonBody(req, {
  maxBytes = 1048576, timeoutMs = 15000, allowEmpty = false, signal,
} = {}) {
  checkLimit('maxBytes', maxBytes);
  checkLimit('timeoutMs', timeoutMs, maxTimerMs);
  if (claimedBodies.has(req)) return failure('BODY_ALREADY_READ');
  claimedBodies.add(req);
  if (req.aborted || req.readableAborted || (!req.readableEnded && (req.destroyed || req.closed))) {
    return failure('CLIENT_ABORTED');
  }
  if (req.readableEnded || req.readableDidRead) return failure('BODY_ALREADY_READ');
  const headers = req.headersDistinct ?? req.headers;
  const length = parseContentLengthHeader(headers?.['content-length']);
  if (!length.valid || (length.value !== null && headers['transfer-encoding'] != null)) {
    return failure('INVALID_CONTENT_LENGTH');
  }
  if (length.value > maxBytes) return failure('PAYLOAD_TOO_LARGE');
  if (signal?.aborted) return failure(signal.reason);
  if (timeoutMs === 0) return failure('REQUEST_TIMEOUT');

  return new Promise((resolve) => {
    const cleanups = [];
    let settled = false;
    let buffer = Buffer.alloc(0);
    let bytes = 0;
    const timer = setTimeout(() => fail('REQUEST_TIMEOUT'), timeoutMs);

    function finish(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const cleanup of cleanups) cleanup();
      // 移除 data 监听器不会自动退出 flowing 模式。保留连接供上层回送错误。
      if (!result.ok && !req.readableEnded && !req.destroyed) req.pause?.();
      resolve(result);
    }

    function fail(err) {
      finish(failure(err));
    }

    function onData(chunk) {
      const text = typeof chunk === 'string';
      if (!text && !(chunk instanceof Uint8Array)) return fail('BODY_READ_ERROR');
      const next = bytes + Buffer.byteLength(chunk);
      if (next > maxBytes) return fail('PAYLOAD_TOO_LARGE');
      if (text && !chunk.isWellFormed()) return fail('INVALID_UTF8');

      // 按需扩容，避免为大量短分块保留同样多的对象或底层大缓冲区。
      if (next > buffer.length) {
        const size = Math.min(maxBytes, Math.max(4096, next, buffer.length * 2));
        const larger = Buffer.alloc(size);
        buffer.copy(larger, 0, 0, bytes);
        buffer = larger;
      }
      if (text) buffer.write(chunk, bytes);
      else buffer.set(chunk, bytes);
      bytes = next;
    }

    function onEnd() {
      if (length.value !== null && length.value !== bytes) return fail('INVALID_CONTENT_LENGTH');
      if (bytes === 0) {
        return allowEmpty ? finish({ ok: true, value: null, bytes }) : fail('EMPTY_BODY');
      }
      try {
        const json = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytes));
        finish({ ok: true, value: JSON.parse(json), bytes });
      } catch (err) {
        fail(err);
      }
    }

    const disconnected = () => fail('CLIENT_ABORTED');
    if (signal) {
      const cancel = () => fail(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      cleanups.push(() => signal.removeEventListener('abort', cancel));
    }
    // data 最后注册：Readable 可能立即开始推送数据。
    listen(req, {
      aborted: disconnected, abort: disconnected, close: disconnected,
      error: fail, end: onEnd, data: onData,
    }, cleanups);
  });
}

export function createRequestDeadlineGuard({ defaultTimeoutMs = 30000, now = () => Date.now() } = {}) {
  checkLimit('defaultTimeoutMs', defaultTimeoutMs, maxTimerMs);
  const deadline = now() + defaultTimeoutMs;
  const controller = new AbortController();
  const { signal } = controller;
  const callbacks = new Set();
  let disposed = false;
  let timer;

  function expire() {
    if (disposed || signal.aborted) return;
    clearTimeout(timer);
    controller.abort(new DOMException('请求处理超时。', 'TimeoutError'));
    for (const callback of callbacks) {
      callbacks.delete(callback);
      callback();
    }
  }

  function remaining() {
    if (disposed || signal.aborted) return 0;
    const left = Math.max(0, deadline - now());
    if (left === 0) expire();
    return left;
  }

  if (defaultTimeoutMs === 0) expire();
  else {
    timer = setTimeout(expire, defaultTimeoutMs);
    timer.unref?.();
  }

  return {
    signal,
    get remainingMs() { return remaining(); },
    get isExpired() {
      remaining();
      return signal.aborted;
    },
    onTimeout(fn) {
      if (typeof fn !== 'function') throw new TypeError('超时回调必须是函数');
      remaining();
      if (!disposed) {
        if (signal.aborted) fn();
        else callbacks.add(fn);
      }
      return () => callbacks.delete(fn);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      callbacks.clear();
    },
  };
}

// IncomingMessage 正常读完也会触发 close，此时响应可能仍在生成。
function watchExchange(req, res, cleanups, finish, disconnect, readError = disconnect) {
  function requestClosed() {
    if (!res || req.aborted || req.readableAborted || !(req.complete || req.readableEnded)) {
      disconnect();
    }
  }

  if (req) {
    const events = { aborted: disconnect, abort: disconnect, error: readError, close: requestClosed };
    if (!res) events.end = finish;
    listen(req, events, cleanups);
  }
  if (res) listen(res, { finish, close: disconnect, error: disconnect }, cleanups);
  if (res?.writableFinished) finish();
  else if (req?.aborted || req?.readableAborted || res?.destroyed || res?.closed) disconnect();
  else if (req?.destroyed || req?.closed || req?.readableEnded) requestClosed();
}

export function createActiveRequestTracker({ maxConcurrent = 128 } = {}) {
  checkLimit('maxConcurrent', maxConcurrent);
  let active = 0;
  const waiters = new Set();
  const snapshot = () => ({ active, limit: maxConcurrent });

  function track(req, res) {
    if (active >= maxConcurrent) return { accepted: false, ...snapshot() };
    active++;
    let released = false;
    const cleanups = [];

    function release() {
      if (released) return false;
      released = true;
      for (const cleanup of cleanups.splice(0)) cleanup();
      active--;
      if (active === 0) {
        for (const done of waiters) done(true);
      }
      return true;
    }

    watchExchange(req, res, cleanups, release, release);
    return { accepted: true, ...snapshot(), release };
  }

  function waitForDrain(timeoutMs = 30000) {
    checkLimit('timeoutMs', timeoutMs, maxTimerMs);
    if (active === 0 || timeoutMs === 0) return Promise.resolve(active === 0);
    return new Promise((resolve) => {
      function done(drained) {
        waiters.delete(done);
        clearTimeout(timer);
        resolve(drained);
      }
      const timer = setTimeout(() => done(false), timeoutMs);
      waiters.add(done);
    });
  }

  return { track, snapshot, waitForDrain };
}

function validRequestLine(method, target) {
  if (typeof method !== 'string' || !/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(method)) return false;
  if (method === 'OPTIONS' && target === '*') return true;
  // 本地服务只接受站内路径，不用不受信任的 Host 构造 URL。
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//') ||
      /[\x00-\x20\x7f#\\]/.test(target) || !target.isWellFormed()) return false;
  try {
    return !/[\x00-\x1f\x7f]/.test(decodeURI(target));
  } catch {
    return false;
  }
}

function responseEnded(res) {
  return res.writableEnded || res.writableFinished || res.destroyed || res.closed;
}

function sendError(res, { status, code, message }) {
  if (responseEnded(res)) return;
  if (status === 499 || res.headersSent) {
    res.destroy?.();
    return;
  }
  try {
    const json = JSON.stringify({ code, message });
    res.removeHeader?.('Transfer-Encoding');
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(json),
      Connection: 'close',
    });
    res.end(json);
  } catch {
    // 连接在写入时关闭，不能再尝试写一个错误响应。
    res.destroy?.();
  }
}

export function createHttpGuardMiddleware({
  maxConcurrent = 128, maxBodyBytes = 1048576, bodyTimeoutMs = 15000, requestTimeoutMs = 30000,
} = {}) {
  checkLimit('maxBodyBytes', maxBodyBytes);
  checkLimit('bodyTimeoutMs', bodyTimeoutMs, maxTimerMs);
  checkLimit('requestTimeoutMs', requestTimeoutMs, maxTimerMs);
  const tracker = createActiveRequestTracker({ maxConcurrent });

  function run(req, res, handler) {
    if (responseEnded(res) || res.headersSent) return Promise.resolve();
    const slot = tracker.track();
    if (!slot.accepted) {
      sendError(res, { status: 503, code: 'SERVER_BUSY', message: '服务繁忙，请稍后重试。' });
      return Promise.resolve();
    }

    const guard = createRequestDeadlineGuard({ defaultTimeoutMs: requestTimeoutMs });
    const cancel = new AbortController();
    const signal = AbortSignal.any([guard.signal, cancel.signal]);
    const cleanups = [];
    const { promise, resolve } = Promise.withResolvers();
    let settled = false;
    let reading = false;

    // 结算不依赖 handler 是否响应取消，迟到的返回值和异常都不会再触碰响应。
    function complete(problem) {
      if (settled) return;
      settled = true;
      guard.dispose();
      for (const cleanup of cleanups.splice(0)) cleanup();
      if (reading || problem) cancel.abort();
      if (problem) sendError(res, problem);
      slot.release();
      resolve();
    }

    async function dispatch() {
      if (!validRequestLine(req.method, req.url)) {
        return complete({ status: 400, code: 'INVALID_REQUEST', message: '请求方法或路径无效。' });
      }
      const headers = req.headersDistinct ?? req.headers ?? {};
      const requiresJson = ['POST', 'PUT', 'PATCH'].includes(req.method);
      let body = null;
      let bytes = 0;
      if (requiresJson || headers['content-length'] != null || headers['transfer-encoding'] != null) {
        const type = headers['content-type'];
        if (type != null && !isJsonContentType(type)) {
          return complete({ status: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: '仅接受 UTF-8 JSON。' });
        }
        reading = true;
        const result = await readBoundedJsonBody(req, {
          maxBytes: maxBodyBytes, timeoutMs: bodyTimeoutMs, allowEmpty: !requiresJson, signal,
        });
        reading = false;
        if (settled || guard.isExpired) return;
        if (!result.ok) return complete(result);
        body = result.value;
        bytes = result.bytes;
      }

      const value = await handler(req, res, { body, bytes, signal });
      if (settled || guard.isExpired) return;
      if (!responseEnded(res) && !res.headersSent) {
        if (value === undefined) res.end();
        else {
          const json = JSON.stringify(value);
          res.writeHead(res.statusCode ?? 200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(json);
        }
      }
      // 真实 ServerResponse 可能仍在冲刷数据，等待 finish 或 close。
      if (res.writableFinished || (res.writableEnded && res.writableFinished === undefined)) complete();
    }

    watchExchange(req, res, cleanups, () => complete(),
      () => complete(classifyHttpPayloadError('CLIENT_ABORTED')),
      (err) => complete(classifyHttpPayloadError(err)));
    guard.onTimeout(() => complete(classifyHttpPayloadError('REQUEST_TIMEOUT')));
    if (!settled) {
      dispatch().catch((err) => {
        if (settled || guard.isExpired) return;
        const problem = classifyHttpPayloadError(err);
        complete(problem.code === 'BODY_READ_ERROR'
          ? { status: 500, code: 'INTERNAL_ERROR', message: '请求处理失败。' }
          : problem);
      });
    }
    return promise;
  }

  return { run, snapshot: tracker.snapshot, waitForDrain: tracker.waitForDrain };
}
