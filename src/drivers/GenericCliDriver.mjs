/**
 * GenericCliDriver —— 零依赖、无厂商绑定的通用 CLI 子进程驱动。
 *
 * 适用范围：任何能通过命令行接收 prompt 并输出文本或写入文件的本地 CLI Agent
 * （例如 opencode / claude / gemini / codex / 自定义脚本等）。
 *
 * 设计约束：
 *  - 默认归入非 GUI 池（pool = 'cli'），不占用真人桌面锁，可真并发；
 *    若某 CLI 确实依赖独占资源，可在配置里显式设置 resourceKey 或 pool: 'gui'；
 *  - 支持 {{prompt}} 与 {{outputPath}} 参数模板，也支持 promptMode: 'stdin'；
 *  - 零厂商硬编码，健康探活默认执行 healthArgs（默认 ['--version']），零 Token 消耗；
 *  - 超时或中止时清理整棵进程树（Windows 使用 taskkill /T /F；POSIX 以独立进程组启动并 kill 整组）。
 */
import { spawn as nodeSpawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { MemberBase } from './MemberDriver.mjs';
import { createMemoryLoader, composeSystemPrompt } from './driverUtils.mjs';

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_HEALTH_TIMEOUT_MS = 5_000;
const DEFAULT_HEALTH_TTL_MS = 5 * 60 * 1000;
const ANSI_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

function cleanText(raw, stripAnsi) {
  const s = String(raw ?? '');
  return stripAnsi ? s.replace(ANSI_RE, '') : s;
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/** POSIX 下子进程以 detached 启动、自身为进程组组长，孙进程继承同一进程组。 */
function detachedGroupOption() {
  return process.platform !== 'win32';
}

function killTree(child, pid) {
  const target = pid ?? child?.pid;
  if (!target) return false;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(target), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 4000 });
    } catch {
      try { child?.kill?.('SIGKILL'); } catch { /* 已经退出 */ }
    }
    return !isPidAlive(target);
  }
  // POSIX：向负 pid 发 SIGKILL 连带清理同进程组的孙进程；无该进程组（如注入的 spawn 未 detached）时回落单进程强杀
  let signaled = false;
  try {
    process.kill(-target, 'SIGKILL');
    signaled = true;
  } catch { /* 进程组不存在 */ }
  try {
    if (child?.kill) signaled = Boolean(child.kill('SIGKILL')) || signaled;
  } catch { /* 已经退出 */ }
  return signaled || !isPidAlive(target);
}

/**
 * 等待目标 pid 真正退出。SIGKILL 发出后子进程要等事件循环处理 SIGCHLD 回收，
 * 僵尸态下 kill(pid, 0) 仍返回存活；这里让出事件循环轮询，避免把已杀死的进程误判为未确认。
 */
async function waitForPidGone(pid, timeoutMs = 800) {
  const target = Number(pid);
  if (!Number.isInteger(target) || target <= 0) return true;
  const deadline = Date.now() + timeoutMs;
  while (isPidAlive(target)) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolveWait) => setTimeout(resolveWait, 10));
  }
  return true;
}

function formatPrompt(task, systemPrompt = '') {
  const parts = [];
  if (systemPrompt && String(systemPrompt).trim()) {
    parts.push(`【人设与风格要求】\n${String(systemPrompt).trim()}`);
  }
  if (task?.title) parts.push(`任务标题：${task.title}`);
  if (task?.brief) parts.push(String(task.brief));
  return parts.join('\n\n').trim();
}

export class GenericCliDriver extends MemberBase {
  constructor(spec = {}) {
    super({
      id: spec.id,
      kind: spec.kind ?? 'cli',
      name: spec.name,
      capabilities: spec.capabilities ?? ['text', 'file-write'],
      permissionLevel: spec.permissionLevel ?? 'write',
      cost: spec.cost ?? 0.5,
      pool: spec.pool === 'gui' ? 'gui' : 'cli',
      ...(Object.prototype.hasOwnProperty.call(spec, 'resourceKey') ? { resourceKey: spec.resourceKey } : {}),
    });
    this.command = String(spec.command ?? '').trim();
    this.baseArgs = Array.isArray(spec.args) ? spec.args.map(String) : [];
    this.healthArgs = Array.isArray(spec.healthArgs) ? spec.healthArgs.map(String) : ['--version'];
    this.promptMode = spec.promptMode === 'stdin' ? 'stdin' : 'arg';
    this.outputMode = spec.outputMode === 'file' ? 'file' : 'stdout';
    this.cwd = spec.cwd ? String(spec.cwd).trim() : null;
    this.timeoutMs = Number(spec.timeoutMs) > 0 ? Number(spec.timeoutMs) : DEFAULT_TIMEOUT_MS;
    this.healthTimeoutMs = Number(spec.healthTimeoutMs) > 0 ? Number(spec.healthTimeoutMs) : DEFAULT_HEALTH_TIMEOUT_MS;
    this.healthTtlMs = Number(spec.healthTtlMs) > 0 ? Number(spec.healthTtlMs) : DEFAULT_HEALTH_TTL_MS;
    this.extraEnv = spec.env && typeof spec.env === 'object' ? { ...spec.env } : {};
    this.systemPrompt = typeof spec.systemPrompt === 'string' ? spec.systemPrompt.trim() : '';
    this.memoryFile = typeof spec.memoryFile === 'string' ? spec.memoryFile.trim() : '';
    this.memoryMaxChars = Number(spec.memoryMaxChars) > 0 ? Math.floor(Number(spec.memoryMaxChars)) : undefined;
    this._readMemory = createMemoryLoader(this.memoryFile, this.memoryMaxChars);
    this.stripAnsi = spec.stripAnsi !== false;
    this.spawnFn = typeof spec.spawn === 'function' ? spec.spawn : nodeSpawn;
    this.killFn = typeof spec.kill === 'function' ? spec.kill : killTree;
    this._healthCache = null;
  }

  #useShell() {
    return process.platform === 'win32' && /\.(cmd|bat)$/i.test(this.command);
  }

  buildArgs(prompt, outputPath = '') {
    let usedPromptPlaceholder = false;
    const out = this.baseArgs.map((arg) => {
      let next = arg;
      if (next.includes('{{prompt}}')) {
        usedPromptPlaceholder = true;
        next = next.split('{{prompt}}').join(prompt);
      }
      if (next.includes('{{outputPath}}')) {
        next = next.split('{{outputPath}}').join(outputPath);
      }
      return next;
    });
    if (this.promptMode === 'arg' && !usedPromptPlaceholder && prompt) {
      out.push(prompt);
    }
    return out;
  }

  async health() {
    if (!this.command) {
      return { ok: false, detail: '配置无效：未配置 command', meta: { code: 'invalid-config' } };
    }
    const now = Date.now();
    if (this._healthCache && now - this._healthCache.at < this.healthTtlMs) {
      return { ...this._healthCache.value, cached: true };
    }
    const value = await new Promise((resolveProbe) => {
      let settled = false;
      const done = (v) => { if (!settled) { settled = true; resolveProbe(v); } };
      let child;
      let timer = null;
      const stdout = [];
      const stderr = [];
      try {
        child = this.spawnFn(this.command, this.healthArgs, {
          cwd: this.cwd || undefined,
          env: { ...process.env, ...this.extraEnv },
          windowsHide: true,
          detached: detachedGroupOption(),
          shell: this.#useShell(),
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (err) {
        done({ ok: false, detail: `无法启动命令：${err?.message ?? String(err)}`, meta: { code: 'spawn-failed' } });
        return;
      }
      timer = setTimeout(() => {
        try { this.killFn(child, child?.pid); } catch { /* ignore */ }
        done({ ok: false, detail: `探活超时（${this.healthTimeoutMs}ms）`, meta: { code: 'timeout' } });
      }, this.healthTimeoutMs);
      timer.unref?.();
      child.stdout?.on('data', (d) => stdout.push(Buffer.from(d)));
      child.stderr?.on('data', (d) => stderr.push(Buffer.from(d)));
      child.on?.('error', (err) => {
        clearTimeout(timer);
        done({ ok: false, detail: `命令不可用：${err?.message ?? String(err)}`, meta: { code: 'spawn-error' } });
      });
      child.on?.('close', (code) => {
        clearTimeout(timer);
        const text = cleanText(Buffer.concat(code === 0 ? stdout : (stderr.length ? stderr : stdout)).toString('utf8'), this.stripAnsi).trim();
        if (code === 0) {
          done({ ok: true, detail: `cli 就绪${text ? `（${text.slice(0, 80)}）` : ''}`, meta: { command: this.command } });
        } else {
          done({ ok: false, detail: `探活退出码 ${code}${text ? `：${text.slice(0, 120)}` : ''}`, meta: { code: 'exit-nonzero', exitCode: code } });
        }
      });
    });
    if (value.ok) this._healthCache = { at: now, value };
    return value;
  }

  async assign(task) {
    if (!this.command) {
      const err = new Error('配置无效：未配置 command');
      err.code = 'invalid-config';
      throw err;
    }
    const effectiveSystem = composeSystemPrompt(this.systemPrompt, this._readMemory());
    const prompt = formatPrompt(task, effectiveSystem);
    const outputPath = task?.outputPath ? String(task.outputPath) : '';
    const args = this.buildArgs(prompt, outputPath);
    if (outputPath) mkdirSync(dirname(outputPath), { recursive: true });
    const useStdin = this.promptMode === 'stdin';
    const child = this.spawnFn(this.command, args, {
      cwd: this.cwd || (outputPath ? dirname(outputPath) : undefined),
      env: { ...process.env, ...this.extraEnv },
      windowsHide: true,
      detached: detachedGroupOption(),
      shell: this.#useShell(),
      stdio: [useStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    if (useStdin && child.stdin) {
      child.stdin.on?.('error', () => {});
      try {
        child.stdin.write(prompt, 'utf8');
        child.stdin.end();
      } catch { /* ignore */ }
    }
    const handleId = `cli-${randomUUID().slice(0, 8)}`;
    const job = {
      child,
      pid: child.pid,
      stdout: [],
      stderr: [],
      exitCode: null,
      spawnError: null,
      aborted: false,
      startedAt: Date.now(),
      deadline: Date.now() + (Number(task?.deadlineMs) > 0 ? Number(task.deadlineMs) : this.timeoutMs),
      task,
    };
    child.stdout?.on('data', (d) => job.stdout.push(Buffer.from(d)));
    child.stderr?.on('data', (d) => job.stderr.push(Buffer.from(d)));
    child.on?.('error', (err) => { job.spawnError = err; job.exitCode = -1; });
    child.on?.('close', (code) => { job.exitCode = code ?? -1; });
    const handle = { handleId, taskId: task?.taskId ?? null, driverId: this.id, assignedAt: job.startedAt, pid: job.pid };
    this._jobs.set(handleId, job);
    return handle;
  }

  async readResult(handle) {
    const job = this._jobs.get(handle?.handleId);
    if (!job) return { status: 'failed', message: `未知句柄 ${handle?.handleId}` };
    if (job.aborted) return { status: 'failed', message: '已被中止', aborted: true };
    const elapsedMs = Date.now() - job.startedAt;
    if (job.exitCode === null) {
      if (Date.now() > job.deadline) {
        const killed = Boolean(this.killFn(job.child, job.pid));
        job.timedOutKilled = killed && await waitForPidGone(job.pid);
        return { status: 'failed', message: `超时（${Math.round(elapsedMs / 1000)}s）${job.timedOutKilled ? '已终止' : '未能确认终止'}`, timeout: true, elapsedMs };
      }
      return { status: 'running', elapsedMs, pid: job.pid };
    }
    const stdoutText = cleanText(Buffer.concat(job.stdout).toString('utf8'), this.stripAnsi).trim();
    const stderrText = cleanText(Buffer.concat(job.stderr).toString('utf8'), this.stripAnsi).trim();
    if (job.spawnError) {
      return { status: 'failed', message: `CLI 启动失败：${job.spawnError.message}`, elapsedMs };
    }
    if (job.exitCode !== 0) {
      return {
        status: 'failed',
        message: `CLI 退出码 ${job.exitCode}：${(stderrText || stdoutText || '无输出').slice(-240)}`,
        exitCode: job.exitCode,
        elapsedMs,
      };
    }
    const outputPath = job.task?.outputPath ?? null;
    let artifactPath = null;
    let finalText = stdoutText;
    if (outputPath) {
      if (this.outputMode === 'file' && existsSync(outputPath)) {
        artifactPath = outputPath;
        try {
          const fText = readFileSync(outputPath, 'utf8').trim();
          if (fText) finalText = fText;
        } catch { /* ignore */ }
      } else if (stdoutText) {
        mkdirSync(dirname(outputPath), { recursive: true });
        writeFileSync(outputPath, stdoutText, 'utf8');
        artifactPath = outputPath;
      } else if (existsSync(outputPath)) {
        artifactPath = outputPath;
        try { finalText = readFileSync(outputPath, 'utf8').trim(); } catch { /* ignore */ }
      }
    }
    return {
      status: 'done',
      message: '已完成',
      text: finalText.slice(0, 4000),
      artifactPath,
      elapsedMs,
    };
  }

  async abort(handle) {
    const job = this._jobs.get(handle?.handleId);
    if (!job) return { ok: false, confirmed: false, detail: '未知句柄' };
    if (job.exitCode !== null) return { ok: true, confirmed: true, detail: '已自行退出，无需中止' };
    if (job.timedOutKilled && !isPidAlive(job.pid)) {
      job.aborted = true;
      return { ok: true, confirmed: true, detail: `已确认进程树终止 ${job.pid}` };
    }
    job.aborted = true;
    const killed = Boolean(this.killFn(job.child, job.pid));
    const gone = killed ? await waitForPidGone(job.pid) : false;
    const confirmed = killed && gone;
    return {
      ok: confirmed,
      confirmed,
      detail: confirmed ? `已终止进程树 ${job.pid}` : `进程可能仍在运行，未确认终止（pid=${job.pid}）`,
    };
  }

  abortAll() {
    let killedCount = 0;
    for (const job of this._jobs.values()) {
      if (job.exitCode === null && !job.aborted) {
        job.aborted = true;
        killedCount += 1;
        try { this.killFn(job.child, job.pid); } catch { /* ignore */ }
      }
    }
    return killedCount;
  }

  async inlineCapture({ prompt, timeoutMs } = {}) {
    if (!this.command) return { ok: false, reason: '未配置 command' };
    const limit = Number(timeoutMs) > 0 ? Number(timeoutMs) : this.timeoutMs;
    const started = Date.now();
    const rawPrompt = String(prompt ?? '');
    const effectiveSystem = composeSystemPrompt(this.systemPrompt, this._readMemory());
    const fullPrompt = effectiveSystem
      ? `【人设与风格要求】\n${effectiveSystem}\n\n${rawPrompt}`
      : rawPrompt;
    const args = this.buildArgs(fullPrompt, '');
    const useStdin = this.promptMode === 'stdin';
    return new Promise((resolveCap) => {
      let settled = false;
      const done = (v) => { if (!settled) { settled = true; resolveCap(v); } };
      let child;
      let timer = null;
      const stdout = [];
      const stderr = [];
      try {
        child = this.spawnFn(this.command, args, {
          cwd: this.cwd || undefined,
          env: { ...process.env, ...this.extraEnv },
          windowsHide: true,
          detached: detachedGroupOption(),
          shell: this.#useShell(),
          stdio: [useStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        });
      } catch (err) {
        done({ ok: false, elapsedMs: Date.now() - started, reason: err?.message ?? String(err) });
        return;
      }
      if (useStdin && child.stdin) {
        child.stdin.on?.('error', () => {});
        try {
          child.stdin.write(fullPrompt, 'utf8');
          child.stdin.end();
        } catch { /* ignore */ }
      }
      timer = setTimeout(() => {
        try { this.killFn(child, child?.pid); } catch { /* ignore */ }
        done({ ok: false, elapsedMs: Date.now() - started, reason: `超时（${limit}ms）` });
      }, limit);
      timer.unref?.();
      child.stdout?.on('data', (d) => stdout.push(Buffer.from(d)));
      child.stderr?.on('data', (d) => stderr.push(Buffer.from(d)));
      child.on?.('error', (err) => {
        clearTimeout(timer);
        done({ ok: false, elapsedMs: Date.now() - started, reason: err?.message ?? String(err) });
      });
      child.on?.('close', (code) => {
        clearTimeout(timer);
        const out = cleanText(Buffer.concat(stdout).toString('utf8'), this.stripAnsi).trim();
        const err = cleanText(Buffer.concat(stderr).toString('utf8'), this.stripAnsi).trim();
        if (code === 0) {
          done({ ok: true, text: out, elapsedMs: Date.now() - started });
        } else {
          done({ ok: false, elapsedMs: Date.now() - started, reason: `退出码 ${code}${err || out ? `：${(err || out).slice(-200)}` : ''}` });
        }
      });
    });
  }
}
