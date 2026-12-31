import { Buffer } from 'node:buffer';

function singleLine(value) {
  return String(value).replace(/\r\n?|\n/g, '\\n').replaceAll('\0', '\\0');
}

function retryLine(ms) {
  if (!Number.isSafeInteger(ms) || ms < 0) {
    throw new RangeError('retry must be a non-negative safe integer');
  }
  return `retry: ${ms}\n`;
}

function encodeEvent({ event, id, data = '', retry }) {
  const wireId = id == null ? undefined : singleLine(id);
  let chunk = '';
  if (event != null) chunk += `event: ${singleLine(event)}\n`;
  if (wireId !== undefined) chunk += `id: ${wireId}\n`;
  if (retry !== undefined) chunk += retryLine(retry);

  const text = typeof data === 'string' ? data : JSON.stringify(data);
  if (text === undefined) throw new TypeError('data must be JSON serializable');
  chunk += `data: ${text.replace(/\r\n?|\n/g, '\ndata: ')}\n\n`;
  return { id: wireId, chunk };
}

export function formatSseEvent(message) {
  return encodeEvent(message).chunk;
}

function checkLimit(name, value, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new RangeError(`${name} must be an integer between 1 and ${max}`);
  }
}

function safely(cleanup) {
  try {
    cleanup();
  } catch {
    // 单个适配器的清理失败不能中断其他连接的清理。
  }
}

// 即使适配器不返回取消订阅函数，移除后旧回调也不再持有 hub。
function subscribe(client, method, listener) {
  const off = client[method](() => listener?.());
  return () => {
    listener = null;
    if (typeof off === 'function') off();
  };
}

const ping = { chunk: ': ping\n\n', bytes: 8 };

export function createSseFanoutHub({
  maxClients = 64,
  maxPendingBytes = 262144,
  heartbeatMs = 15000,
  writeTimeoutMs = 5000,
  maxReplay = 100,
} = {}) {
  checkLimit('maxClients', maxClients);
  checkLimit('maxPendingBytes', maxPendingBytes);
  checkLimit('heartbeatMs', heartbeatMs, 2147483647);
  checkLimit('writeTimeoutMs', writeTimeoutMs, 2147483647);
  checkLimit('maxReplay', maxReplay, 4294967295);

  const clients = new Map();
  const history = [];
  let cursor = 0;
  let nextId = 1;
  let heartbeat = null;
  let closing = false;
  const counters = {
    peakClients: 0,
    sentEvents: 0,
    deliveredFrames: 0,
    slowDropped: 0,
    maxClientsRejected: 0,
    writeErrors: 0,
    heartbeats: 0,
  };

  function active(entry) {
    return clients.get(entry.id) === entry;
  }

  function detach(entry, end = true) {
    if (!entry || !active(entry)) return false;
    clients.delete(entry.id);
    clearTimeout(entry.timer);
    entry.timer = null;
    entry.head = entry.tail = null;
    for (const off of entry.listeners) safely(off);
    entry.listeners.length = 0;
    if (end) safely(() => entry.client.end());
    return true;
  }

  function remove(clientId) {
    return detach(clients.get(clientId));
  }

  function dropSlow(entry) {
    if (active(entry)) {
      counters.slowDropped++;
      detach(entry);
    }
  }

  function send(entry, frame) {
    if (!active(entry)) return false;
    if (entry.timer !== null) {
      entry.queuedBytes += frame.bytes;
      if (entry.blockedBytes + entry.queuedBytes > maxPendingBytes) {
        dropSlow(entry);
        return false;
      }
      // 没有恢复信号时只累计字节，避免保留无法刷出的帧。
      if (!entry.client.onDrain) return false;
      const node = { frame, next: null };
      if (entry.tail) entry.tail.next = node;
      else entry.head = node;
      entry.tail = node;
      return true;
    }

    let writable;
    try {
      writable = entry.client.write(frame.chunk);
    } catch {
      counters.writeErrors++;
      detach(entry);
      return false;
    }
    counters.deliveredFrames++;
    // false 表示本帧已经交给底层，drain 后不能重发这帧。
    if (writable === false && active(entry)) {
      entry.blockedBytes = frame.bytes;
      if (entry.blockedBytes + entry.queuedBytes > maxPendingBytes) {
        dropSlow(entry);
      } else {
        entry.timer = setTimeout(() => dropSlow(entry), writeTimeoutMs);
        entry.timer.unref?.();
      }
    }
    return true;
  }

  function drain(entry) {
    if (entry.timer === null) return;
    clearTimeout(entry.timer);
    entry.timer = null;
    entry.blockedBytes = 0;
    while (entry.head && entry.timer === null) {
      const { frame, next } = entry.head;
      entry.head = next;
      if (!next) entry.tail = null;
      entry.queuedBytes -= frame.bytes;
      send(entry, frame);
    }
  }

  function add(client, { id, retryMs } = {}) {
    if (closing) return { ok: false, code: 'CLOSING' };
    if (clients.size >= maxClients) {
      counters.maxClientsRejected++;
      return { ok: false, code: 'MAX_CLIENTS' };
    }
    if (typeof client?.write !== 'function' || typeof client.end !== 'function') {
      throw new TypeError('client must provide write and end methods');
    }
    for (const name of ['onClose', 'onDrain']) {
      if (client[name] != null && typeof client[name] !== 'function') {
        throw new TypeError(`${name} must be a function`);
      }
    }
    if (id === undefined) {
      do {
        id = `client-${nextId++}`;
      } while (clients.has(id));
    }
    if (clients.has(id)) return { ok: false, code: 'DUPLICATE_ID' };

    const initial = retryMs === undefined ? null : `${retryLine(retryMs)}\n`;
    const entry = {
      id, client, listeners: [], timer: null,
      blockedBytes: 0, queuedBytes: 0, head: null, tail: null,
    };
    clients.set(id, entry);
    try {
      for (const [method, callback] of [
        ['onClose', () => detach(entry, false)],
        ['onDrain', () => drain(entry)],
      ]) {
        if (!client[method]) continue;
        const off = subscribe(client, method, callback);
        if (!active(entry)) {
          safely(off);
          return { ok: false, code: 'CLOSED' };
        }
        entry.listeners.push(off);
      }
    } catch (error) {
      detach(entry);
      throw error;
    }
    counters.peakClients = Math.max(counters.peakClients, clients.size);
    // 先注册 drain，再用正常的写入路径发送控制帧，避免重放绕过背压。
    if (initial !== null) {
      const sent = send(entry, { chunk: initial, bytes: Buffer.byteLength(initial) });
      if (!sent) return { ok: false, code: 'WRITE_ERROR' };
      if (!active(entry)) return { ok: false, code: 'CLOSED' };
    }
    return { ok: true, id };
  }

  function fanout(frame) {
    // 写入可能同步触发断开和重连，当前帧只发给开始时的连接。
    for (const entry of [...clients.values()]) send(entry, frame);
  }

  function broadcast(message) {
    const frame = encodeEvent(message);
    frame.bytes = Buffer.byteLength(frame.chunk);
    history[cursor] = frame;
    cursor = (cursor + 1) % maxReplay;
    counters.sentEvents++;
    fanout(frame);
  }

  function replaySince(clientId, lastEventId) {
    const entry = clients.get(clientId);
    if (!entry) return 0;
    const frames = history.slice(cursor).concat(history.slice(0, cursor));
    const id = lastEventId == null ? undefined : singleLine(lastEventId);
    const last = id === undefined ? -1 : frames.findLastIndex(frame => frame.id === id);
    let count = 0;
    for (let i = last + 1; i < frames.length; i++) {
      if (send(entry, frames[i])) count++;
      if (!active(entry)) break;
    }
    return count;
  }

  function startHeartbeat() {
    if (heartbeat !== null || closing) return;
    heartbeat = setInterval(() => {
      counters.heartbeats++;
      fanout(ping);
    }, heartbeatMs);
    heartbeat.unref?.();
  }

  function stopHeartbeat() {
    clearInterval(heartbeat);
    heartbeat = null;
  }

  function closeAll() {
    if (closing) return;
    closing = true;
    stopHeartbeat();
    for (const entry of clients.values()) detach(entry);
    history.length = 0;
    cursor = 0;
    closing = false;
  }

  function stats() {
    return { clients: clients.size, ...counters, replayStored: history.length };
  }

  function resetStats() {
    for (const key of Object.keys(counters)) counters[key] = 0;
    counters.peakClients = clients.size;
  }

  function hasClient(clientId) {
    return clients.has(clientId);
  }

  function listClientIds() {
    return [...clients.keys()];
  }

  return {
    add, remove, hasClient, listClientIds, broadcast, replaySince,
    startHeartbeat, stopHeartbeat, closeAll, stats, resetStats,
  };
}

function setHeaders(res, status, headers) {
  res.statusCode = status;
  if (typeof res.setHeader === 'function') {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  } else {
    res.writeHead(status, headers);
  }
}

export function attachHttpClient(hub, req, res, { id, lastEventId, retryMs = 3000 } = {}) {
  if (req.aborted || req.socket?.destroyed || res.destroyed || res.writableEnded) {
    return { ok: false, code: 'CLOSED' };
  }
  let started = false;
  let detached = false;

  function end() {
    if (!res.destroyed && !res.writableEnded) res.end();
  }

  const client = {
    write(chunk) {
      // 首次写入发生在 hub 接纳连接后，满额时仍能发送 JSON 响应。
      if (!started) {
        started = true;
        setHeaders(res, 200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders?.();
      }
      if (detached || res.destroyed || res.writableEnded) throw new Error('Response closed');
      return res.write(chunk);
    },
    end,
    onClose(close) {
      function abort() {
        if (detached) return;
        close();
        safely(end);
      }
      function requestClosed() {
        // Node 也会在请求体正常读完时发出 close，此时响应仍可持续推送。
        if (req.complete && !req.aborted && req.socket?.destroyed === false) return;
        abort();
      }
      req.on('close', requestClosed);
      req.on('error', abort);
      res.on('close', close);
      res.on('finish', close);
      res.on('error', abort);
      return () => {
        detached = true;
        req.off('close', requestClosed);
        req.off('error', abort);
        res.off('close', close);
        res.off('finish', close);
        res.off('error', abort);
      };
    },
    onDrain(drain) {
      res.on('drain', drain);
      return () => res.off('drain', drain);
    },
  };

  const result = hub.add(client, { id, retryMs });
  if (!result.ok) {
    if (!started && !detached) {
      setHeaders(res, result.code === 'DUPLICATE_ID' ? 409 : 503, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(result));
    }
    return result;
  }

  const cursor = lastEventId ?? req.headers?.['last-event-id'];
  if (cursor != null && cursor !== '') hub.replaySince(result.id, cursor);
  if (detached) return { ok: false, code: 'CLOSED' };
  return {
    ...result,
    detach: () => !detached && hub.remove(result.id),
  };
}
