import { Buffer, constants } from 'node:buffer';
import { spawn } from 'node:child_process';
import { addAbortListener } from 'node:events';
import { StringDecoder } from 'node:string_decoder';

const encoder = new TextEncoder();
const TERMINATE_GRACE_MS = 250;
const FINAL_DRAIN_MS = 250;
const USE_PROCESS_GROUP = process.platform !== 'win32';

function checkObject(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${name} must be an object`);
  }
}

function checkByteLimit(value, name) {
  if (!Number.isSafeInteger(value) || value < 0 || value > constants.MAX_STRING_LENGTH) {
    throw new RangeError(`${name} must be an integer from 0 to ${constants.MAX_STRING_LENGTH}`);
  }
}

function checkSignal(signal) {
  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    throw new TypeError('signal must be an AbortSignal');
  }
}

function outputStats(receivedBytes = 0, maxBytes = 0, chunks = 0) {
  const retainedBytes = Math.min(receivedBytes, maxBytes);
  return {
    receivedBytes,
    retainedBytes,
    droppedBytes: receivedBytes - retainedBytes,
    truncated: receivedBytes > maxBytes,
    chunks,
  };
}

function decodeUtf8(bytes, wrapped) {
  // 跳过开头的残字。两段共享解码器，环形接缝处无需复制或截断字符。
  let start = 0;
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
  if (start === bytes.length) return wrapped ? decodeUtf8(wrapped) : '';
  const decoder = new StringDecoder('utf8');
  const text = decoder.write(bytes.subarray(start));
  // 不调用 end()，以免未收齐的尾字变为替换字符。
  return wrapped ? text + decoder.write(wrapped) : text;
}

export function createBoundedOutputCollector(options = {}) {
  checkObject(options, 'options');
  const { maxBytes = 131072, mode = 'tail' } = options;
  checkByteLimit(maxBytes, 'maxBytes');
  if (!['head', 'tail', 'head-tail'].includes(mode)) {
    throw new RangeError('mode must be head, tail or head-tail');
  }

  // 前缀区只填一次，剩余空间作为环形尾区。两区共享一个固定容量的缓冲区。
  const storage = Buffer.alloc(maxBytes);
  const headSize = mode === 'head' ? maxBytes : mode === 'tail' ? 0 : Math.floor(maxBytes / 2);
  const tailSize = maxBytes - headSize;
  let cursor = 0;
  let receivedBytes = 0;
  let chunks = 0;

  function append(bytes) {
    const prefix = Math.min(bytes.length, Math.max(0, headSize - receivedBytes));
    if (prefix) storage.set(bytes.subarray(0, prefix), receivedBytes);
    receivedBytes += bytes.length;

    const length = bytes.length - prefix;
    if (!length || !tailSize) return;
    if (length >= tailSize) {
      storage.set(bytes.subarray(-tailSize), headSize);
      cursor = 0;
      return;
    }

    const first = Math.min(length, tailSize - cursor);
    storage.set(bytes.subarray(prefix, prefix + first), headSize + cursor);
    if (first < length) storage.set(bytes.subarray(prefix + first), headSize);
    cursor = (cursor + length) % tailSize;
  }

  function push(chunk) {
    if (chunk instanceof Uint8Array) {
      append(chunk);
    } else if (typeof chunk === 'string') {
      // 分段编码，避免为超长字符串再分配一份等大的字节副本。
      const block = Buffer.alloc(Math.min(chunk.length * 3, 16384));
      for (let offset = 0; offset < chunk.length;) {
        const { read, written } = encoder.encodeInto(chunk.slice(offset), block);
        append(block.subarray(0, written));
        offset += read;
      }
    } else {
      throw new TypeError('chunk must be a string, Buffer or Uint8Array');
    }
    chunks++;
  }

  function clear() {
    storage.fill(0);
    cursor = 0;
    receivedBytes = 0;
    chunks = 0;
  }

  // 只有写满之后，cursor 才指向尾区中最早保留的字节。
  function fullTailParts() {
    const ring = storage.subarray(headSize);
    return cursor === 0 ? [ring] : [ring.subarray(cursor), ring.subarray(0, cursor)];
  }

  function peekBytes() {
    if (receivedBytes <= maxBytes) return Buffer.from(storage.subarray(0, receivedBytes));
    return Buffer.concat([storage.subarray(0, headSize), ...fullTailParts()]);
  }

  function toString() {
    if (receivedBytes <= maxBytes || mode === 'head' || !maxBytes) {
      return decodeUtf8(storage.subarray(0, Math.min(receivedBytes, maxBytes)));
    }

    const tail = decodeUtf8(...fullTailParts());
    if (mode === 'tail') return tail;

    const head = decodeUtf8(storage.subarray(0, headSize));
    return `${head}\n... [${receivedBytes - maxBytes} bytes omitted] ...\n${tail}`;
  }

  function stats() {
    return outputStats(receivedBytes, maxBytes, chunks);
  }

  return { push, toString, stats, clear, peekBytes };
}

function prepareCommand(command, args = [], options = {}) {
  checkObject(options, 'options');
  const { timeoutMs = 10000, maxOutputBytes = 65536, signal, cwd, env, onChunk } = options;
  if (typeof command !== 'string' || !command.trim() || command.includes('\0')) {
    throw new TypeError('command must be a non-empty string without null bytes');
  }
  if (!Array.isArray(args)) throw new TypeError('args must be an array');
  for (const arg of args) {
    if (typeof arg !== 'string' || arg.includes('\0')) {
      throw new TypeError('args must contain only strings without null bytes');
    }
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647) {
    throw new RangeError('timeoutMs must be an integer from 1 to 2147483647');
  }
  checkByteLimit(maxOutputBytes, 'maxOutputBytes');
  checkSignal(signal);
  if (onChunk !== undefined && typeof onChunk !== 'function') {
    throw new TypeError('onChunk must be a function');
  }
  if (cwd !== undefined && (typeof cwd !== 'string' || !cwd || cwd.includes('\0'))) {
    throw new TypeError('cwd must be a non-empty string without null bytes');
  }
  if (env !== undefined) {
    checkObject(env, 'env');
    for (const [key, value] of Object.entries(env)) {
      if (key.includes('\0') || (value !== undefined && (typeof value !== 'string' || value.includes('\0')))) {
        throw new TypeError('env must contain strings without null bytes');
      }
    }
  }
  return { command, args: args.slice(), timeoutMs, maxOutputBytes, signal, cwd, env, onChunk };
}

async function notifyChunk(onChunk, stream, text) {
  try {
    await onChunk({ stream, text });
  } catch {
    // 旁路回调的同步异常和异步拒绝都不影响排空管道。
  }
}

export async function runBoundedCommand(command, args = [], options = {}) {
  return executeCommand(prepareCommand(command, args, options));
}

function executeCommand({ command, args, timeoutMs, maxOutputBytes, signal, cwd, env, onChunk }) {
  const started = performance.now();
  const stdout = createBoundedOutputCollector({ maxBytes: maxOutputBytes });
  const stderr = createBoundedOutputCollector({ maxBytes: maxOutputBytes });

  return new Promise((resolve) => {
    let child;
    let timer;
    let abortSubscription;
    let stopReason;
    let errorCode;
    let finished = false;

    function finish(code = null, exitSignal = null) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      abortSubscription?.[Symbol.dispose]();
      child?.stdout?.destroy();
      child?.stderr?.destroy();
      resolve({
        ok: code === 0 && !stopReason && !errorCode,
        code,
        signal: exitSignal,
        stdout: stdout.toString(),
        stderr: stderr.toString(),
        timedOut: stopReason === 'timeout',
        aborted: stopReason === 'abort',
        elapsedMs: Math.round(performance.now() - started),
        stdoutStats: stdout.stats(),
        stderrStats: stderr.stats(),
        ...(errorCode && { errorCode }),
      });
    }

    function onError(error) {
      if (finished || errorCode) return;
      errorCode = error.code ?? 'ERR_CHILD_PROCESS';
      stderr.push(error.message);
      if (!child?.pid) finish();
      else stop('error');
    }

    function collect(stream, collector) {
      const pipe = child[stream];
      if (!pipe) return;
      pipe.on('error', onError);
      if (!onChunk) {
        pipe.on('data', collector.push);
        return;
      }
      const decoder = new StringDecoder('utf8');
      pipe.on('data', (bytes) => {
        collector.push(bytes);
        const text = decoder.write(bytes);
        if (text) void notifyChunk(onChunk, stream, text);
      });
    }

    // 只向本次 spawn 创建的独立 POSIX 进程组发送信号。
    function signalGroup(name) {
      if (!USE_PROCESS_GROUP || !(child.pid > 1)) return false;
      try {
        process.kill(-child.pid, name);
        return true;
      } catch (error) {
        if (error.code !== 'ESRCH') onError(error);
        return false;
      }
    }

    function terminate(name) {
      const exited = child.exitCode !== null || child.signalCode !== null;
      const sentToGroup = signalGroup(name);
      if (!sentToGroup && !exited) {
        try {
          child.kill(name);
        } catch (error) {
          onError(error);
        }
      }
      if (exited && (!sentToGroup || name === 'SIGKILL')) {
        finish(child.exitCode, child.signalCode);
        return;
      }
      if (name === 'SIGTERM') {
        timer = setTimeout(terminate, TERMINATE_GRACE_MS, 'SIGKILL');
      } else {
        timer = setTimeout(() => {
          child.unref();
          finish(child.exitCode, child.signalCode);
        }, FINAL_DRAIN_MS);
      }
    }

    function stop(reason) {
      if (finished || stopReason) return;
      stopReason = reason;
      clearTimeout(timer);
      terminate('SIGTERM');
    }

    if (signal?.aborted) {
      stopReason = 'abort';
      finish();
      return;
    }
    try {
      child = spawn(command, args, {
        shell: false,
        detached: USE_PROCESS_GROUP,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        cwd,
        env,
      });
    } catch (error) {
      onError(error);
      return;
    }

    child.on('error', onError);
    child.once('close', (code, exitSignal) => {
      // 主进程先退出时，仍给忽略 SIGTERM 的同组后继进程保留强制清理机会。
      if (stopReason && signalGroup(0)) return;
      finish(code, exitSignal);
    });
    collect('stdout', stdout);
    collect('stderr', stderr);
    timer = setTimeout(() => stop('timeout'), timeoutMs);
    if (signal) abortSubscription = addAbortListener(signal, () => stop('abort'));
  });
}

function skippedResult(skipReason) {
  return {
    ok: false, skipped: true, skipReason,
    code: null, signal: null, stdout: '', stderr: '',
    timedOut: false, aborted: skipReason === 'aborted', elapsedMs: 0,
    stdoutStats: outputStats(), stderrStats: outputStats(),
  };
}

export async function runBoundedBatch(commands, options = {}) {
  checkObject(options, 'options');
  const { concurrency = 2, signal, stopOnFailure = false } = options;
  if (!Array.isArray(commands)) throw new TypeError('commands must be an array');
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new RangeError('concurrency must be a positive integer');
  }
  checkSignal(signal);
  if (typeof stopOnFailure !== 'boolean') throw new TypeError('stopOnFailure must be a boolean');

  // 先校验整批规格，避免部分启动后才发现参数错误。
  const jobs = Array.from(commands, (spec) => {
    checkObject(spec, 'command spec');
    return prepareCommand(spec.command, spec.args, spec.options);
  });
  const results = new Array(jobs.length);
  let next = 0;
  let failed = false;

  async function worker() {
    while (next < jobs.length && !signal?.aborted && !(stopOnFailure && failed)) {
      const index = next++;
      const job = jobs[index];
      if (signal) job.signal = job.signal ? AbortSignal.any([signal, job.signal]) : signal;
      const result = await executeCommand(job);
      results[index] = result;
      if (!result.ok) failed = true;
    }
  }

  const workers = Math.min(concurrency, jobs.length);
  await Promise.all(Array.from({ length: workers }, worker));
  const reason = signal?.aborted ? 'aborted' : 'stopOnFailure';
  for (; next < jobs.length; next++) results[next] = skippedResult(reason);
  return results;
}
