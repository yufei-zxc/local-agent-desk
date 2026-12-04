var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};

// src/protocol/task.mjs
import { isAbsolute } from "node:path";
import { randomUUID } from "node:crypto";
function normalizeTask(input, opts = {}) {
  const { workspaceRoot, strictAbsolute = true } = opts;
  if (!input || typeof input !== "object") {
    throw new TaskProtocolError("\u4EFB\u52A1\u5FC5\u987B\u662F\u5BF9\u8C61", "root");
  }
  const title = String(input.title ?? "").trim();
  if (!title) throw new TaskProtocolError("\u4EFB\u52A1\u7F3A\u5C11 title", "title");
  const brief = String(input.brief ?? input.prompt ?? "").trim();
  if (!brief) throw new TaskProtocolError("\u4EFB\u52A1\u7F3A\u5C11 brief\uFF08\u4E0B\u53D1\u7ED9\u6267\u884C\u6210\u5458\u7684\u6307\u4EE4\uFF09", "brief");
  const outputPath = String(input.outputPath ?? "").trim();
  if (!outputPath) {
    throw new TaskProtocolError("\u4EFB\u52A1\u7F3A\u5C11 outputPath\uFF08\u5426\u5219\u65E0\u6CD5\u673A\u5668\u6821\u9A8C\u4EA7\u7269\uFF09", "outputPath");
  }
  if (strictAbsolute && !isAbsolute(outputPath)) {
    throw new TaskProtocolError(`outputPath \u5FC5\u987B\u662F\u7EDD\u5BF9\u8DEF\u5F84\uFF1A${outputPath}`, "outputPath");
  }
  if (workspaceRoot && !isInside(outputPath, workspaceRoot)) {
    throw new TaskProtocolError(
      `outputPath \u8D8A\u754C\uFF1A${outputPath} \u4E0D\u5728\u5DE5\u4F5C\u76EE\u5F55 ${workspaceRoot} \u5185\uFF08\u6743\u9650\u6700\u5C0F\u5316\u7EA6\u675F\uFF09`,
      "outputPath"
    );
  }
  const permissionNeeded = String(input.permissionNeeded ?? "write");
  if (!(permissionNeeded in PERMISSION_LEVELS)) {
    throw new TaskProtocolError(`\u672A\u77E5\u6743\u9650\u7EA7\u522B\uFF1A${permissionNeeded}`, "permissionNeeded");
  }
  const acceptance = normalizeAcceptance(input.acceptance);
  return {
    taskId: String(input.taskId ?? `task-${randomUUID().slice(0, 8)}`),
    title,
    brief,
    // 能力需求必须保留 weight / minLevel：只做 map(String) 会把对象拍成 "[object Object]"，
    // 导致「能力等级门槛」在派单前就丢失（P2 测试实测踩到）。
    requiredCapabilities: normalizeRequirements(input.requiredCapabilities),
    permissionNeeded,
    outputPath: normalizePath(outputPath),
    acceptance,
    deadlineMs: Number.isFinite(input.deadlineMs) ? input.deadlineMs : 10 * 60 * 1e3,
    status: input.status ?? TASK_STATUS.PENDING,
    meta: input.meta && typeof input.meta === "object" ? input.meta : {}
  };
}
function normalizeRequirements(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const out = [];
  for (const item of list) {
    if (typeof item === "string") {
      if (item) out.push({ id: item, weight: 1, minLevel: 0 });
      continue;
    }
    if (item && typeof item === "object" && item.id) {
      const weight = Number(item.weight);
      const minLevel = Number(item.minLevel);
      out.push({
        id: String(item.id),
        weight: Number.isFinite(weight) && weight > 0 ? weight : 1,
        minLevel: Number.isFinite(minLevel) ? Math.min(1, Math.max(0, minLevel)) : 0
      });
    }
  }
  return out;
}
function normalizeAcceptance(raw) {
  const a = raw && typeof raw === "object" ? raw : {};
  const mustContain = asStringArray(a.mustContain);
  const mustMatch = asStringArray(a.mustMatch);
  const mustNotContain = asStringArray(a.mustNotContain);
  const minBytes = Number.isFinite(a.minBytes) ? a.minBytes : 1;
  return {
    minBytes,
    mustContain,
    mustMatch,
    mustNotContain,
    // 允许声明 JSON 产物：验收器会解析并检查顶层键
    requiredKeys: asStringArray(a.requiredKeys),
    encoding: a.encoding ?? "utf8"
  };
}
function asStringArray(v) {
  if (v === void 0 || v === null) return [];
  if (!Array.isArray(v)) return [String(v)];
  return v.map(String).filter((s) => s.length > 0);
}
function normalizePath(p) {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}
function isInside(child, root) {
  const c = normalizePath(child).toLowerCase();
  const r = normalizePath(root).toLowerCase();
  return c === r || c.startsWith(r.endsWith("/") ? r : r + "/");
}
function needsHumanApproval(task) {
  return PERMISSION_LEVELS[task.permissionNeeded] >= PERMISSION_LEVELS.irreversible;
}
var PERMISSION_LEVELS, TASK_STATUS, TaskProtocolError;
var init_task = __esm({
  "src/protocol/task.mjs"() {
    PERMISSION_LEVELS = { read: 0, write: 1, irreversible: 2 };
    TASK_STATUS = {
      PENDING: "pending",
      ASSIGNED: "assigned",
      RUNNING: "running",
      DONE: "done",
      FAILED: "failed",
      ABORTED: "aborted",
      REJECTED: "rejected"
      // 验收不通过
    };
    TaskProtocolError = class extends Error {
      constructor(message, field) {
        super(message);
        this.name = "TaskProtocolError";
        this.field = field;
      }
    };
  }
});

// src/drivers/MemberDriver.mjs
function assertDriver(driver) {
  const errors = [];
  if (!driver || typeof driver !== "object") {
    return { ok: false, errors: ["driver \u4E0D\u662F\u5BF9\u8C61"] };
  }
  for (const key of ["id", "kind"]) {
    if (typeof driver[key] !== "string" || !driver[key]) errors.push(`\u7F3A\u5C11\u5B57\u7B26\u4E32\u5B57\u6BB5 ${key}`);
  }
  for (const method of REQUIRED) {
    if (typeof driver[method] !== "function") errors.push(`\u7F3A\u5C11\u65B9\u6CD5 ${method}()`);
  }
  return { ok: errors.length === 0, errors };
}
function normalizeStatus(raw) {
  const s = String(raw ?? "").toLowerCase();
  if (["done", "success", "succeeded", "completed", "finished"].includes(s)) return "done";
  if (["failed", "error", "timeout", "cancelled", "canceled", "aborted"].includes(s)) return "failed";
  if (["running", "pending", "assigned", "working", "in_progress"].includes(s)) return "running";
  return "running";
}
async function waitForResult(driver, handle, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1e3;
  const intervalMs = opts.intervalMs ?? 500;
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    last = await driver.readResult(handle);
    if (opts.onTick) opts.onTick(last, Date.now() - started);
    if (normalizeStatus(last?.status) !== "running") return last;
    await sleep(intervalMs);
  }
  return {
    status: "failed",
    message: `\u8F6E\u8BE2\u8D85\u65F6\uFF08${Math.round(timeoutMs / 1e3)}s\uFF09`,
    timeout: true,
    last
  };
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
var MemberBase, REQUIRED;
var init_MemberDriver = __esm({
  "src/drivers/MemberDriver.mjs"() {
    init_task();
    MemberBase = class {
      /**
       * @param {object} spec
       * @param {string} spec.id
       * @param {string} spec.kind
       * @param {string[]|object} [spec.capabilities] 能力清单；字符串数组或 {能力: 等级} 表
       * @param {string} [spec.permissionLevel]
       * @param {number} [spec.cost] 相对成本指数，用于路由打分（默认 1）
       */
      constructor(spec) {
        if (!spec || !spec.id) throw new Error("driver \u5FC5\u987B\u6709 id");
        this.id = spec.id;
        this.kind = spec.kind ?? "unknown";
        this.capabilities = spec.capabilities ?? [];
        this.permissionLevel = spec.permissionLevel ?? "write";
        this.cost = Number.isFinite(Number(spec.cost)) && Number(spec.cost) > 0 ? Number(spec.cost) : 1;
        this._jobs = /* @__PURE__ */ new Map();
      }
      // eslint-disable-next-line no-unused-vars
      async health() {
        throw new Error(`${this.id}.health() \u672A\u5B9E\u73B0`);
      }
      // eslint-disable-next-line no-unused-vars
      async assign(task) {
        throw new Error(`${this.id}.assign() \u672A\u5B9E\u73B0`);
      }
      // eslint-disable-next-line no-unused-vars
      async readResult(handle) {
        throw new Error(`${this.id}.readResult() \u672A\u5B9E\u73B0`);
      }
      // eslint-disable-next-line no-unused-vars
      async abort(handle) {
        throw new Error(`${this.id}.abort() \u672A\u5B9E\u73B0`);
      }
    };
    REQUIRED = ["health", "assign", "readResult", "abort"];
  }
});

// src/drivers/MockDriver.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID as randomUUID2 } from "node:crypto";
function renderMockArtifact(task) {
  const acc = task.acceptance ?? {};
  const lines = [
    `# ${task.title}`,
    "",
    `> ${task.brief}`,
    "",
    "> \u26A0\uFE0F \u672C\u6587\u4EF6\u7531 MockDriver \u751F\u6210\uFF0C\u4EC5\u7528\u4E8E\u9A8C\u8BC1\u300C\u6D3E\u5355 \u2192 \u6267\u884C \u2192 \u9A8C\u6536\u300D\u94FE\u8DEF\uFF0C\u4E0D\u542B\u771F\u5B9E\u5206\u6790\u5185\u5BB9\u3002",
    ""
  ];
  const forbidden = acc.mustNotContain ?? [];
  for (const needle of acc.mustContain ?? []) {
    if (forbidden.some((f) => needle.includes(f))) continue;
    lines.push(`- ${needle}`);
  }
  for (const pattern of acc.mustMatch ?? []) {
    lines.push(`- \u6A21\u5F0F\u793A\u4F8B\uFF1A${pattern.replace(/[\\^$.*+?()[\]{}|]/g, "")}`);
  }
  lines.push("", `\u751F\u6210\u8005\uFF1AMockDriver`, `\u65F6\u95F4\uFF1A${(/* @__PURE__ */ new Date()).toISOString()}`, "");
  const requiredKeys = acc.requiredKeys ?? [];
  if (requiredKeys.length) {
    const obj = {};
    for (const k of requiredKeys) obj[k] = `mock-${k}`;
    return JSON.stringify(obj, null, 2) + "\n";
  }
  let text = lines.join("\n");
  const minBytes = Number.isFinite(acc.minBytes) ? acc.minBytes : 1;
  if (Buffer.byteLength(text, "utf8") < minBytes) {
    const filler = "\u672C\u6BB5\u4E3A\u6EE1\u8DB3\u6700\u5C0F\u4F53\u79EF\u8981\u6C42\u800C\u8865\u5145\u7684\u5360\u4F4D\u8BF4\u660E\uFF0C\u4E0D\u542B\u5B9E\u8D28\u7ED3\u8BBA\u3002\n";
    while (Buffer.byteLength(text, "utf8") < minBytes) text += filler;
  }
  return text;
}
var MockDriver;
var init_MockDriver = __esm({
  "src/drivers/MockDriver.mjs"() {
    init_MemberDriver();
    MockDriver = class extends MemberBase {
      /**
       * @param {object} spec
       * @param {string} spec.id
       * @param {number} [spec.latencyMs] 模拟执行耗时
       * @param {FaultMode} [spec.faultMode]
       * @param {string} [spec.persona]
       */
      constructor(spec) {
        super({
          id: spec.id,
          kind: "mock",
          capabilities: spec.capabilities ?? ["text", "file-write"],
          permissionLevel: spec.permissionLevel ?? "write",
          cost: spec.cost
        });
        this.latencyMs = Number.isFinite(spec.latencyMs) ? spec.latencyMs : 300;
        this.faultMode = spec.faultMode ?? "none";
        this.persona = spec.persona ?? "\u6A21\u62DF\u6267\u884C\u6210\u5458";
        this.calls = { health: 0, assign: 0, readResult: 0, abort: 0 };
      }
      async health() {
        this.calls.health++;
        if (this.faultMode === "fail") {
          return { ok: false, detail: "\u5185\u7F6E\u6545\u969C\uFF1A\u63A2\u6D3B\u5931\u8D25", meta: { faultMode: this.faultMode } };
        }
        return { ok: true, detail: `mock \u5C31\u7EEA\uFF08\u5EF6\u8FDF ${this.latencyMs}ms\uFF09`, meta: { persona: this.persona } };
      }
      async assign(task) {
        this.calls.assign++;
        const handle = {
          handleId: `mock-${randomUUID2().slice(0, 8)}`,
          taskId: task.taskId,
          driverId: this.id,
          assignedAt: Date.now(),
          faultMode: this.faultMode
        };
        this._jobs.set(handle.handleId, {
          handle,
          task,
          doneAt: Date.now() + this.latencyMs,
          artifactWritten: false,
          aborted: false
        });
        return handle;
      }
      async readResult(handle) {
        this.calls.readResult++;
        const job = this._jobs.get(handle?.handleId);
        if (!job) {
          return { status: "failed", message: `\u672A\u77E5\u53E5\u67C4 ${handle?.handleId}` };
        }
        if (job.aborted) {
          return { status: "failed", message: "\u5DF2\u88AB\u4E2D\u6B62", aborted: true };
        }
        const elapsed = Date.now() - job.handle.assignedAt;
        if (job.handle.faultMode === "timeout" && elapsed < 2e3) {
          return { status: "running", elapsedMs: elapsed };
        }
        if (job.handle.faultMode === "timeout") {
          return { status: "failed", message: "\u6A21\u62DF\u8D85\u65F6\uFF1A\u59CB\u7EC8\u672A\u5B8C\u6210", elapsedMs: elapsed };
        }
        if (Date.now() < job.doneAt) {
          return { status: "running", elapsedMs: elapsed, progress: Math.min(0.99, elapsed / this.latencyMs) };
        }
        if (job.handle.faultMode === "fail") {
          return { status: "failed", message: "\u6A21\u62DF\u6267\u884C\u5931\u8D25\uFF1A\u65E0\u6CD5\u8BBF\u95EE\u76EE\u6807\u76EE\u5F55", elapsedMs: elapsed };
        }
        if (job.handle.faultMode === "no-artifact") {
          return { status: "done", message: "\u5DF2\u5B8C\u6210\uFF08\u4F46\u6CA1\u6709\u5199\u4EFB\u4F55\u6587\u4EF6\uFF09", elapsedMs: elapsed, artifactPath: null };
        }
        if (!job.artifactWritten) {
          const content = job.handle.faultMode === "short-content" ? "\u77ED" : renderMockArtifact(job.task);
          mkdirSync(dirname(job.task.outputPath), { recursive: true });
          writeFileSync(job.task.outputPath, content, "utf8");
          job.artifactWritten = true;
        }
        return {
          status: "done",
          message: `\u5DF2\u751F\u6210 ${job.task.outputPath}`,
          artifactPath: job.task.outputPath,
          elapsedMs: elapsed,
          driverMeta: { persona: this.persona, faultMode: job.handle.faultMode }
        };
      }
      async abort(handle) {
        this.calls.abort++;
        const job = this._jobs.get(handle?.handleId);
        if (!job) return { ok: false, detail: "\u672A\u77E5\u53E5\u67C4" };
        job.aborted = true;
        return { ok: true, detail: "\u5DF2\u4E2D\u6B62" };
      }
    };
  }
});

// src/drivers/cdp.mjs
async function listTargets(endpoint = "http://127.0.0.1:9222", timeoutMs = 3e3) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${endpoint}/json`, { signal: ctrl.signal });
    if (!res.ok) throw new CdpError(`\u8C03\u8BD5\u7AEF\u53E3\u8FD4\u56DE HTTP ${res.status}`);
    return await res.json();
  } catch (error) {
    if (error.name === "AbortError") throw new CdpError(`\u8FDE\u63A5\u8C03\u8BD5\u7AEF\u53E3\u8D85\u65F6\uFF08${endpoint}\uFF09`);
    if (error instanceof CdpError) throw error;
    throw new CdpError(`\u65E0\u6CD5\u8FDE\u63A5\u8C03\u8BD5\u7AEF\u53E3 ${endpoint}\uFF1A${error.message}`);
  } finally {
    clearTimeout(timer);
  }
}
function pickTarget(targets, matcher) {
  const { type = "page", urlIncludes = [] } = matcher ?? {};
  return targets.find((t) => {
    if (type && t.type !== type) return false;
    const url = t.url ?? "";
    return urlIncludes.length === 0 || urlIncludes.some((s) => url.includes(s));
  }) ?? null;
}
var CdpError, CdpSession;
var init_cdp = __esm({
  "src/drivers/cdp.mjs"() {
    CdpError = class extends Error {
      constructor(message, detail) {
        super(message);
        this.name = "CdpError";
        this.detail = detail;
      }
    };
    CdpSession = class _CdpSession {
      constructor(wsUrl) {
        this.wsUrl = wsUrl;
        this.ws = null;
        this.seq = 0;
        this.pending = /* @__PURE__ */ new Map();
        this.closed = false;
      }
      static async connect(wsUrl, timeoutMs = 5e3) {
        const session = new _CdpSession(wsUrl);
        await session.#open(timeoutMs);
        return session;
      }
      #open(timeoutMs) {
        return new Promise((resolve4, reject) => {
          let settled = false;
          const ws = new WebSocket(this.wsUrl);
          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            try {
              ws.close();
            } catch {
            }
            reject(new CdpError(`WebSocket \u8FDE\u63A5\u8D85\u65F6\uFF08${this.wsUrl}\uFF09`));
          }, timeoutMs);
          ws.onopen = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            this.ws = ws;
            resolve4();
          };
          ws.onerror = (event) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(new CdpError(`WebSocket \u8FDE\u63A5\u5931\u8D25\uFF1A${event?.message ?? "unknown"}`));
          };
          ws.onclose = () => {
            this.closed = true;
            for (const [, resolver] of this.pending) {
              resolver({ error: { message: "\u8FDE\u63A5\u5DF2\u5173\u95ED" } });
            }
            this.pending.clear();
          };
          ws.onmessage = (event) => {
            let msg;
            try {
              msg = JSON.parse(event.data);
            } catch {
              return;
            }
            if (msg.id && this.pending.has(msg.id)) {
              this.pending.get(msg.id)(msg);
              this.pending.delete(msg.id);
            }
          };
        });
      }
      /** 发送 CDP 命令，带超时。 */
      send(method, params = {}, timeoutMs = 15e3) {
        if (!this.ws || this.closed) return Promise.reject(new CdpError("\u8FDE\u63A5\u672A\u5C31\u7EEA"));
        const id = ++this.seq;
        return new Promise((resolve4, reject) => {
          const timer = setTimeout(() => {
            this.pending.delete(id);
            reject(new CdpError(`CDP ${method} \u8D85\u65F6`));
          }, timeoutMs);
          this.pending.set(id, (msg) => {
            clearTimeout(timer);
            if (msg.error) reject(new CdpError(`CDP ${method} \u5931\u8D25\uFF1A${msg.error.message}`, msg.error));
            else resolve4(msg.result);
          });
          this.ws.send(JSON.stringify({ id, method, params }));
        });
      }
      /** 在页面上下文执行表达式，返回值直接给回（structured clone）。 */
      async evaluate(expression, { awaitPromise = false } = {}) {
        const result = await this.send("Runtime.evaluate", {
          expression,
          returnByValue: true,
          awaitPromise
        });
        if (result.exceptionDetails) {
          throw new CdpError(
            `\u9875\u9762\u811A\u672C\u5F02\u5E38\uFF1A${result.exceptionDetails.text}`,
            result.exceptionDetails.exception?.description
          );
        }
        return result.result?.value;
      }
      /** 聚焦元素并写入文本（contenteditable 必须走 insertText，直接设 innerText 不触发框架状态）。 */
      async insertTextInto(selector, text) {
        const focused = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return { ok: false };
      el.focus();
      const r = el.getBoundingClientRect();
      return { ok: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
        if (!focused?.ok) throw new CdpError(`\u672A\u627E\u5230\u8F93\u5165\u6846 ${selector}`);
        await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x: focused.x, y: focused.y, button: "left", clickCount: 1 });
        await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: focused.x, y: focused.y, button: "left", clickCount: 1 });
        await this.send("Input.insertText", { text });
      }
      /**
       * 按 testId / aria-label / 可见文字点击元素。
       * 匹配优先级：data-testid > aria-label 精确 > 文字精确 > 短文本包含。
       * 「短文本包含」限制了长度，防止点到包住整块侧边栏的父容器。
       */
      async clickByLabel({ ariaLabel, text, testId }, { exact = true } = {}) {
        const box = await this.evaluate(`(() => {
      const aria = ${JSON.stringify(ariaLabel ?? null)};
      const label = ${JSON.stringify(text ?? null)};
      const tid = ${JSON.stringify(testId ?? null)};
      const exact = ${exact};
      const els = [...document.querySelectorAll('button, a, [role="button"]')];
      const pick = () =>
        (tid && els.find((e) => e.getAttribute('data-testid') === tid)) ||
        (aria && els.find((e) => (e.getAttribute('aria-label') || '') === aria)) ||
        (aria && !exact && els.find((e) => (e.getAttribute('aria-label') || '').includes(aria))) ||
        (label && els.find((e) => (e.innerText || '').trim() === label)) ||
        (label && !exact && els.find((e) => {
          const t = (e.innerText || '').trim();
          return t.length <= 30 && t.includes(label);
        }));
      const match = pick();
      if (!match) return null;
      const r = match.getBoundingClientRect();
      return {
        x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
        w: Math.round(r.width), h: Math.round(r.height),
        disabled: Boolean(match.disabled) || match.getAttribute('aria-disabled') === 'true',
      };
    })()`);
        if (!box) return { ok: false, reason: "not-found" };
        if (box.disabled) return { ok: false, reason: "disabled" };
        if (box.w === 0 || box.h === 0) return { ok: false, reason: "not-visible" };
        await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
        await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
        return { ok: true, box };
      }
      /**
       * 探测元素是否存在及状态。
       * selected 判定三路兜底：aria-checked / aria-pressed / class 高亮。
       * （豆包的「本地电脑」无 aria 状态，只能靠 class 里的 highlight 标记）
       */
      async probe({ ariaLabel, text, testId }) {
        return this.evaluate(`(() => {
      const aria = ${JSON.stringify(ariaLabel ?? null)};
      const label = ${JSON.stringify(text ?? null)};
      const tid = ${JSON.stringify(testId ?? null)};
      const els = [...document.querySelectorAll('button, a, [role="button"]')];
      const match =
        (tid && els.find((e) => e.getAttribute('data-testid') === tid)) ||
        (aria && els.find((e) => (e.getAttribute('aria-label') || '') === aria)) ||
        (aria && els.find((e) => (e.getAttribute('aria-label') || '').includes(aria))) ||
        (label && els.find((e) => (e.innerText || '').trim() === label)) ||
        (label && els.find((e) => {
          const t = (e.innerText || '').trim();
          return t.length <= 30 && t.includes(label);
        }));
      if (!match) return { found: false };
      const cls = String(match.className || '');
      return {
        found: true,
        selected: match.getAttribute('aria-checked') === 'true'
          || match.getAttribute('aria-pressed') === 'true'
          || /highlight-weak-bg|is-selected|--active\\b/.test(cls),
        text: (match.innerText || '').trim().slice(0, 40),
        testId: match.getAttribute('data-testid'),
        expanded: match.getAttribute('aria-expanded'),
        hasPopup: match.getAttribute('aria-haspopup'),
      };
    })()`);
      }
      async screenshot() {
        const result = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
        return Buffer.from(result.data, "base64");
      }
      /**
       * 按键。用于「发送按钮在空输入时不在 DOM 里」的客户端（WorkBuddy 实测如此）：
       * 写入文本后按 Enter 提交，比等按钮出现再点更稳。
       * rawKeyDown + char + keyUp 三段是 TipTap/ProseMirror 认的组合，
       * 只发 keyDown 时部分编辑器不会触发提交。
       */
      async pressKey(key = "Enter") {
        const vk = key === "Enter" ? 13 : 0;
        const base = { key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
        await this.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
        await this.send("Input.dispatchKeyEvent", { type: "char", text: "\r", ...base });
        await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
      }
      async bodyText() {
        return this.evaluate(`document.body.innerText || ''`);
      }
      async url() {
        return this.evaluate(`location.href`);
      }
      close() {
        this.closed = true;
        try {
          this.ws?.close();
        } catch {
        }
      }
    };
  }
});

// src/assets.mjs
import { readFileSync } from "node:fs";
function embeddedAsset(name) {
  const v = globalThis.__COLLAB_ASSETS__?.[name];
  return typeof v === "string" ? v : null;
}
function readTextAsset(path, name) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    const emb = embeddedAsset(name);
    if (emb != null) return emb;
    throw error;
  }
}
var init_assets = __esm({
  "src/assets.mjs"() {
  }
});

// src/drivers/DoubaoDriver.mjs
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { randomUUID as randomUUID3 } from "node:crypto";
import { fileURLToPath } from "node:url";
function buildPrompt(task) {
  const lines = [
    task.brief,
    "",
    `\u3010\u4EA7\u7269\u8981\u6C42\u3011`,
    `- \u5FC5\u987B\u628A\u7ED3\u679C\u5199\u5165\u8FD9\u4E2A\u7EDD\u5BF9\u8DEF\u5F84\uFF1A${task.outputPath}`,
    `- \u4E0D\u8981\u53EA\u56DE\u590D\u6587\u5B57\u8BF4\u660E\uFF0C\u5FC5\u987B\u771F\u5B9E\u521B\u5EFA\u8BE5\u6587\u4EF6`
  ];
  const acc = task.acceptance ?? {};
  if (acc.minBytes > 1) lines.push(`- \u6587\u4EF6\u4E0D\u5C11\u4E8E ${acc.minBytes} \u5B57\u8282`);
  if (acc.mustContain?.length) lines.push(`- \u5185\u5BB9\u9700\u5305\u542B\uFF1A${acc.mustContain.join("\u3001")}`);
  return lines.join("\n");
}
function isWorking(text, markers = []) {
  return markers.some((m) => text.includes(m));
}
function inspectArtifact(path) {
  if (!path || !existsSync(path)) return { exists: false, size: 0 };
  try {
    const st = statSync(path);
    return { exists: st.isFile(), size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { exists: false, size: 0 };
  }
}
var SELECTORS_PATH, DoubaoDriver;
var init_DoubaoDriver = __esm({
  "src/drivers/DoubaoDriver.mjs"() {
    init_MemberDriver();
    init_cdp();
    init_assets();
    SELECTORS_PATH = fileURLToPath(new URL("./doubao-selectors.json", import.meta.url));
    DoubaoDriver = class extends MemberBase {
      /**
       * @param {object} [spec]
       * @param {string} [spec.id]
       * @param {string} [spec.selectorsPath]
       * @param {boolean} [spec.autoGrantPermission] 是否允许自动点「本地电脑/全部允许」
       */
      constructor(spec = {}) {
        super({
          id: spec.id ?? "doubao",
          kind: "doubao",
          capabilities: spec.capabilities ?? ["file-write", "local-exec", "gui-control"],
          permissionLevel: spec.permissionLevel ?? "write",
          cost: spec.cost
        });
        this.selectorsPath = spec.selectorsPath ?? SELECTORS_PATH;
        this.autoGrantPermission = spec.autoGrantPermission !== false;
        this.sel = null;
        this._selLoaded = null;
      }
      async #loadSelectors() {
        if (this.sel) return this.sel;
        if (!this._selLoaded) {
          this._selLoaded = readFile(this.selectorsPath, "utf8").catch(() => {
            const emb = embeddedAsset("doubao-selectors.json");
            if (emb == null) throw new CdpError(`\u9009\u62E9\u5668\u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A${this.selectorsPath}`);
            return emb;
          }).then((raw) => {
            this.sel = JSON.parse(raw);
            return this.sel;
          });
        }
        return this._selLoaded;
      }
      /** 连接目标页面（每次调用独立会话，避免长连接悬挂）。 */
      async #connect() {
        const sel = await this.#loadSelectors();
        const targets = await listTargets(sel.endpoint);
        const target = pickTarget(targets, sel.target);
        if (!target) {
          throw new CdpError(
            `\u672A\u627E\u5230\u8C46\u5305\u804A\u5929\u9875 target\uFF08\u671F\u671B url \u542B ${sel.target.urlIncludes.join(" / ")}\uFF09\u3002\u5F53\u524D targets\uFF1A${targets.map((t) => `${t.type}:${(t.url || "").slice(0, 50)}`).join(" | ") || "\u7A7A"}`
          );
        }
        const session = await CdpSession.connect(target.webSocketDebuggerUrl);
        await session.send("Page.enable");
        return { session, sel, target };
      }
      async health() {
        try {
          const { session, sel, target } = await this.#connect();
          try {
            const hasInput = await session.evaluate(
              `Boolean(document.querySelector(${JSON.stringify(sel.chat.inputSelector)}))`
            );
            const url = await session.url();
            if (!hasInput) {
              return { ok: false, detail: "\u9875\u9762\u5DF2\u8FDE\u63A5\u4F46\u672A\u627E\u5230\u8F93\u5165\u6846\uFF08\u53EF\u80FD\u4E0D\u5728\u5DE5\u4F5C\u6A21\u5F0F\uFF09", meta: { url } };
            }
            const env = await session.probe(sel.chat.envButton);
            const perm = await session.probe(sel.chat.permissionButton);
            const envSelected = Boolean(env?.selected);
            return {
              ok: true,
              detail: `\u8C46\u5305\u53EF\u9A71\u52A8\uFF08${envSelected ? "\u672C\u5730\u7535\u8111\u5DF2\u5C31\u7EEA" : "\u6267\u884C\u73AF\u5883\u672A\u786E\u8BA4"}\uFF09`,
              meta: {
                url,
                envFound: Boolean(env?.found),
                envSelected,
                permissionFound: Boolean(perm?.found),
                permissionText: perm?.text ?? null,
                permissionAll: /全部允许/.test(perm?.text ?? "")
              }
            };
          } finally {
            session.close();
          }
        } catch (error) {
          return { ok: false, detail: error.message, meta: { kind: error.name } };
        }
      }
      async assign(task) {
        const sel = await this.#loadSelectors();
        const timing = sel.timing;
        const steps = [];
        const { session } = await this.#connect();
        try {
          let hasInput = await session.evaluate(
            `Boolean(document.querySelector(${JSON.stringify(sel.chat.inputSelector)}))`
          );
          if (!hasInput) {
            const clicked = await session.clickByLabel(sel.chat.newTaskButton, { exact: false });
            steps.push({ step: "open-work-mode", ok: clicked.ok, reason: clicked.reason });
            await sleep(timing.afterClickMs);
            hasInput = await session.evaluate(
              `Boolean(document.querySelector(${JSON.stringify(sel.chat.inputSelector)}))`
            );
          }
          if (!hasInput) {
            throw new CdpError("\u65E0\u6CD5\u8FDB\u5165\u5DE5\u4F5C\u6A21\u5F0F\uFF1A\u70B9\u300C\u65B0\u5DE5\u4F5C\u4EFB\u52A1\u300D\u540E\u4ECD\u672A\u51FA\u73B0\u8F93\u5165\u6846");
          }
          steps.push({ step: "input-ready", ok: true });
          const env = await session.probe(sel.chat.envButton);
          if (!env?.found) {
            steps.push({ step: "env-local", ok: false, note: "\u672A\u627E\u5230\u300C\u672C\u5730\u7535\u8111\u300D\u6309\u94AE" });
          } else if (env.selected) {
            steps.push({ step: "env-local", ok: true, note: "\u5DF2\u5904\u4E8E\u672C\u5730\u7535\u8111" });
          } else if (!this.autoGrantPermission) {
            steps.push({ step: "env-local", ok: false, note: "\u672A\u9009\u4E2D\u672C\u5730\u7535\u8111\uFF0C\u4E14\u914D\u7F6E\u7981\u6B62\u81EA\u52A8\u5207\u6362" });
          } else {
            const clicked = await session.clickByLabel(sel.chat.envButton);
            await sleep(timing.afterClickMs);
            const after2 = await session.probe(sel.chat.envButton);
            const switched = Boolean(after2?.selected);
            steps.push({
              step: "env-local",
              ok: switched,
              clicked: clicked.ok,
              note: switched ? "\u5DF2\u5207\u5230\u672C\u5730\u7535\u8111" : "\u70B9\u51FB\u540E\u4ECD\u672A\u9009\u4E2D\uFF08\u53EF\u80FD\u662F\u4E0B\u62C9\u83DC\u5355\uFF0C\u9700\u4EBA\u5DE5\u9009\u62E9\uFF09"
            });
            if (!switched) {
              await session.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
              await session.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
              await sleep(300);
            }
            if (!switched && env.selected !== true) {
              throw new CdpError(`\u65E0\u6CD5\u786E\u8BA4\u5904\u4E8E\u300C\u672C\u5730\u7535\u8111\u300D\u6267\u884C\u73AF\u5883\uFF08\u6309\u94AE\u72B6\u6001\u672A\u77E5\uFF09\uFF0C\u5DF2\u4E2D\u6B62\u6D3E\u5355`);
            }
          }
          const perm = await session.probe(sel.chat.permissionButton);
          const permText = perm?.text ?? "";
          steps.push({
            step: "permission-check",
            ok: Boolean(perm?.found),
            permission: permText,
            note: /全部允许/.test(permText) ? "\u6743\u9650\u4E3A\u300C\u5168\u90E8\u5141\u8BB8\u300D" : `\u5F53\u524D\u6743\u9650\u4E3A\u300C${permText || "\u672A\u77E5"}\u300D\uFF0C\u672A\u81EA\u52A8\u5207\u6362\uFF08\u8BE5\u9879\u662F\u4E0B\u62C9\u83DC\u5355\uFF0C\u9700\u4EBA\u5DE5\u786E\u8BA4\uFF09`
          });
          const prompt = buildPrompt(task);
          await session.insertTextInto(sel.chat.inputSelector, prompt);
          await sleep(timing.afterInsertMs);
          const filled = await session.evaluate(
            `(document.querySelector(${JSON.stringify(sel.chat.inputSelector)})?.innerText || '').trim()`
          );
          if (!filled || filled.length < 10) {
            throw new CdpError("\u8F93\u5165\u6846\u5199\u5165\u5931\u8D25\uFF08\u5185\u5BB9\u4E3A\u7A7A\u6216\u8FC7\u77ED\uFF09");
          }
          steps.push({ step: "fill-prompt", ok: true, chars: filled.length });
          const sent = await session.clickByLabel(sel.chat.sendButton, { exact: true });
          if (!sent.ok) throw new CdpError(`\u70B9\u51FB\u53D1\u9001\u5931\u8D25\uFF1A${sent.reason}`);
          await sleep(timing.afterSendMs);
          const after = await session.evaluate(`(() => ({
        url: location.href,
        inputText: (document.querySelector(${JSON.stringify(sel.chat.inputSelector)})?.innerText || '').trim(),
        text: (document.body.innerText || '').slice(-1200),
      }))()`);
          const inputCleared = after.inputText.length === 0;
          const workingDetected = isWorking(after.text, sel.chat.workingMarkers);
          steps.push({
            step: "send",
            ok: inputCleared || workingDetected,
            inputCleared,
            url: after.url,
            workingDetected
          });
          const handle = {
            handleId: `doubao-${randomUUID3().slice(0, 8)}`,
            taskId: task.taskId,
            driverId: this.id,
            assignedAt: Date.now(),
            steps,
            sentOk: inputCleared || workingDetected
          };
          this._jobs.set(handle.handleId, { task, handle, aborted: false, deadline: Date.now() + (task.deadlineMs ?? timing.hardTimeoutMs) });
          return handle;
        } finally {
          session.close();
        }
      }
      async readResult(handle) {
        const job = this._jobs.get(handle?.handleId);
        if (!job) return { status: "failed", message: `\u672A\u77E5\u53E5\u67C4 ${handle?.handleId}` };
        if (job.aborted) return { status: "failed", message: "\u5DF2\u88AB\u4E2D\u6B62", aborted: true };
        const task = job.task;
        const sel = await this.#loadSelectors();
        const elapsed = Date.now() - job.handle.assignedAt;
        const deadline = job.deadline ?? job.handle.assignedAt + (task.deadlineMs ?? sel.timing.hardTimeoutMs);
        const artifact = inspectArtifact(task.outputPath);
        let working = false;
        let pageTail = "";
        let pageError = null;
        try {
          const conn = await this.#connect();
          try {
            const text = await conn.session.bodyText();
            pageTail = text.slice(-600);
            working = isWorking(text, sel.chat.workingMarkers);
            const done = sel.chat.doneMarkers?.some((m) => text.includes(m)) ?? false;
            if (done && working) working = false;
          } finally {
            conn.session.close();
          }
        } catch (error) {
          pageError = error.message;
        }
        if (artifact.exists && !working) {
          return {
            status: "done",
            message: `\u4EA7\u7269\u5DF2\u843D\u76D8\uFF08${artifact.size} \u5B57\u8282\uFF09`,
            artifactPath: task.outputPath,
            elapsedMs: elapsed,
            pageTail
          };
        }
        if (Date.now() > deadline) {
          return {
            status: "failed",
            message: `\u8D85\u65F6\uFF08${Math.round(elapsed / 1e3)}s\uFF09\u672A\u5B8C\u6210`,
            artifactPath: artifact.exists ? task.outputPath : null,
            elapsedMs: elapsed,
            pageTail
          };
        }
        return {
          status: "running",
          elapsedMs: elapsed,
          artifactExists: artifact.exists,
          working,
          pageError
        };
      }
      async abort(handle) {
        const job = this._jobs.get(handle?.handleId);
        if (!job) return { ok: false, detail: "\u672A\u77E5\u53E5\u67C4" };
        job.aborted = true;
        return { ok: true, detail: "\u5DF2\u505C\u6B62\u8DDF\u8E2A\uFF08\u8C46\u5305\u4FA7\u4EFB\u52A1\u53EF\u80FD\u4ECD\u5728\u8FD0\u884C\uFF0C\u9700\u4EBA\u5DE5\u786E\u8BA4\uFF09" };
      }
    };
  }
});

// src/drivers/driverUtils.mjs
import { existsSync as existsSync2, statSync as statSync2 } from "node:fs";
function buildPrompt2(task) {
  const lines = [
    task.brief,
    "",
    "\u3010\u4EA7\u7269\u8981\u6C42\u3011",
    `- \u5FC5\u987B\u628A\u7ED3\u679C\u5199\u5165\u8FD9\u4E2A\u7EDD\u5BF9\u8DEF\u5F84\uFF1A${task.outputPath}`,
    "- \u4E0D\u8981\u53EA\u56DE\u590D\u6587\u5B57\u8BF4\u660E\uFF0C\u5FC5\u987B\u771F\u5B9E\u521B\u5EFA\u8BE5\u6587\u4EF6",
    "- \u5B8C\u6210\u540E\u4E0D\u9700\u8981\u989D\u5916\u7684\u89E3\u91CA\uFF0C\u6587\u4EF6\u5185\u5BB9\u8981\u53EF\u76F4\u63A5\u4F7F\u7528"
  ];
  const acc = task.acceptance ?? {};
  if (acc.minBytes > 1) lines.push(`- \u6587\u4EF6\u4E0D\u5C11\u4E8E ${acc.minBytes} \u5B57\u8282`);
  if (acc.mustContain?.length) lines.push(`- \u5185\u5BB9\u9700\u5305\u542B\uFF1A${acc.mustContain.join("\u3001")}`);
  if (acc.mustMatch) lines.push(`- \u5185\u5BB9\u9700\u5339\u914D\u6B63\u5219\uFF1A${acc.mustMatch}`);
  return lines.join("\n");
}
function inspectArtifact2(path) {
  if (!path || !existsSync2(path)) return { exists: false, size: 0 };
  try {
    const st = statSync2(path);
    return { exists: st.isFile(), size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { exists: false, size: 0 };
  }
}
function isWorking2(text, markers = []) {
  if (!text) return false;
  return markers.some((m) => m && text.includes(m));
}
function isDone(text, markers = []) {
  if (!text) return false;
  return markers.some((m) => m && text.includes(m));
}
function checkSelectors(sel) {
  const missing = [];
  if (sel?._status !== "calibrated") missing.push("_status \u4E0D\u662F calibrated");
  if (!sel?.ui?.composer) missing.push("ui.composer \u4E3A\u7A7A");
  if (!sel?.ui?.sendButton && !sel?.ui?.sendKey) missing.push("ui.sendButton \u4E0E ui.sendKey \u81F3\u5C11\u586B\u4E00\u4E2A");
  if (!sel?.endpoint) missing.push("endpoint \u4E3A\u7A7A");
  return { ok: missing.length === 0, missing };
}
var init_driverUtils = __esm({
  "src/drivers/driverUtils.mjs"() {
  }
});

// src/drivers/WorkBuddyDriver.mjs
import { randomUUID as randomUUID4 } from "node:crypto";
import { fileURLToPath as fileURLToPath2 } from "node:url";
function sessionLockVerdict(text, lock) {
  if (!lock?.trackId) return { state: "unlocked" };
  if (typeof text !== "string") return { state: "unknown" };
  if (text.includes(lock.trackId)) return { state: "match" };
  return { state: lock.confirmed ? "switched" : "unknown" };
}
var SELECTORS_PATH2, WorkBuddyDriver;
var init_WorkBuddyDriver = __esm({
  "src/drivers/WorkBuddyDriver.mjs"() {
    init_MemberDriver();
    init_cdp();
    init_driverUtils();
    init_assets();
    SELECTORS_PATH2 = fileURLToPath2(new URL("./workbuddy-selectors.json", import.meta.url));
    WorkBuddyDriver = class extends MemberBase {
      /**
       * @param {object} [spec]
       * @param {string} [spec.id]
       * @param {string} [spec.selectorsPath]
       * @param {string} [spec.endpoint] 覆盖调试端口，便于换端口时不用改文件
       */
      constructor(spec = {}) {
        super({
          id: spec.id ?? "workbuddy",
          kind: "workbuddy",
          capabilities: spec.capabilities ?? {
            "file-write": 0.95,
            "local-exec": 0.95,
            "doc-gen": 0.9,
            "gui-control": 0.8
          },
          permissionLevel: spec.permissionLevel ?? "write",
          // 默认比豆包便宜：同样占桌面，但能产出文档/表格，不只是跑命令
          cost: spec.cost ?? 2.5
        });
        this.selectorsPath = spec.selectorsPath ?? SELECTORS_PATH2;
        this.endpointOverride = spec.endpoint ?? null;
        this._connectOverride = typeof spec.connect === "function" ? spec.connect : null;
        this.sel = null;
      }
      #loadSelectors() {
        if (this.sel) return this.sel;
        let text;
        try {
          text = readTextAsset(this.selectorsPath, "workbuddy-selectors.json");
        } catch {
          throw new CdpError(`\u9009\u62E9\u5668\u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A${this.selectorsPath}`);
        }
        this.sel = JSON.parse(text);
        if (this.endpointOverride) this.sel.endpoint = this.endpointOverride;
        return this.sel;
      }
      /** 连上目标页；每次独立会话，避免长连接悬挂。 */
      async #connect() {
        const sel = this.#loadSelectors();
        if (this._connectOverride) return this._connectOverride(sel);
        const targets = await listTargets(sel.endpoint);
        const target = pickTarget(targets, sel.target);
        if (!target) {
          throw new CdpError(
            `\u672A\u627E\u5230 WorkBuddy \u9875\u9762 target\uFF08\u671F\u671B url \u542B ${(sel.target.urlIncludes ?? []).join(" / ") || "\u4EFB\u610F"}\uFF09\u3002\u5F53\u524D\uFF1A${targets.map((t) => `${t.type}:${(t.url || "").slice(0, 50)}`).join(" | ") || "\u7A7A"}`
          );
        }
        const session = await CdpSession.connect(target.webSocketDebuggerUrl);
        await session.send("Page.enable");
        return { session, sel, target };
      }
      /** 轮询等输入框出现：新建任务会让输入区整块重挂载，不等就会撞在空档上。 */
      async #waitComposer(session, selector, timeoutMs = 8e3) {
        const deadline = Date.now() + timeoutMs;
        for (; ; ) {
          const ok = await session.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
          if (ok) return true;
          if (Date.now() > deadline) return false;
          await sleep(300);
        }
      }
      /** 校准是硬前置：没校准就不许派单，否则等于在用猜的选择器改写用户界面。 */
      #assertCalibrated(sel) {
        const check = checkSelectors(sel);
        if (!check.ok) {
          const err = new CdpError(`\u9009\u62E9\u5668\u672A\u6821\u51C6\uFF08${check.missing.join("\uFF1B")}\uFF09\u3002\u6309 ${this.selectorsPath} \u91CC\u7684 _howToCalibrate \u64CD\u4F5C`);
          err.code = "uncalibrated";
          throw err;
        }
      }
      async health() {
        try {
          const sel = this.#loadSelectors();
          try {
            this.#assertCalibrated(sel);
          } catch (error) {
            return { ok: false, detail: error.message, meta: { code: error.code } };
          }
          const { session } = await this.#connect();
          try {
            const hasComposer = await session.evaluate(
              `Boolean(document.querySelector(${JSON.stringify(sel.ui.composer)}))`
            );
            const url = await session.url();
            if (!hasComposer) {
              return { ok: false, detail: "\u5DF2\u8FDE\u4E0A\u9875\u9762\u4F46\u672A\u627E\u5230\u8F93\u5165\u6846\uFF08\u53EF\u80FD\u505C\u5728\u4E86\u975E\u4EFB\u52A1\u9875\uFF09", meta: { url } };
            }
            return {
              ok: true,
              detail: "WorkBuddy \u53EF\u9A71\u52A8",
              meta: { url, composer: sel.ui.composer }
            };
          } finally {
            session.close();
          }
        } catch (error) {
          return { ok: false, detail: error.message, meta: { kind: error.name } };
        }
      }
      async assign(task) {
        const sel = this.#loadSelectors();
        this.#assertCalibrated(sel);
        const timing = sel.timing ?? {};
        const steps = [];
        const { session } = await this.#connect();
        try {
          let hasComposer = await this.#waitComposer(session, sel.ui.composer, 3e3);
          steps.push({ step: "composer-check", ok: hasComposer });
          if ((sel.ui.alwaysNewTask || !hasComposer) && sel.ui.newTaskButton) {
            const clicked = await session.clickByLabel(sel.ui.newTaskButton, { exact: false });
            steps.push({ step: "new-task", ok: clicked.ok, reason: clicked.reason });
            if (clicked.ok) {
              await sleep(timing.afterClickMs ?? 600);
              hasComposer = await this.#waitComposer(session, sel.ui.composer, 1e4);
              steps.push({ step: "composer-after-new-task", ok: hasComposer });
            }
          }
          if (!hasComposer) {
            throw new CdpError("\u65E0\u6CD5\u8FDB\u5165\u4EFB\u52A1\u8F93\u5165\u9875\uFF1A\u8F93\u5165\u6846\u4E0D\u5B58\u5728\uFF0C\u4E14\u65B0\u5EFA\u5165\u53E3\u4E0D\u53EF\u7528");
          }
          const trackId = `wb-${randomUUID4().slice(0, 8)}`;
          const prompt = `${buildPrompt2(task)}
\uFF08\u7CFB\u7EDF\u8DDF\u8E2A\u7801\uFF1A${trackId}\uFF0C\u4EC5\u7528\u4E8E\u4F1A\u8BDD\u6821\u9A8C\uFF0C\u65E0\u9700\u5199\u5165\u4EA7\u7269\uFF09`;
          await session.insertTextInto(sel.ui.composer, prompt);
          await sleep(timing.afterInsertMs ?? 400);
          const filled = await session.evaluate(
            `(document.querySelector(${JSON.stringify(sel.ui.composer)})?.innerText || '').trim()`
          );
          if (!filled || filled.length < 10) {
            throw new CdpError("\u8F93\u5165\u6846\u5199\u5165\u5931\u8D25\uFF08\u5185\u5BB9\u4E3A\u7A7A\u6216\u8FC7\u77ED\uFF09");
          }
          steps.push({ step: "fill-prompt", ok: true, chars: filled.length });
          const promptHead = prompt.slice(0, 24);
          const readComposer = async () => session.evaluate(
            `(document.querySelector(${JSON.stringify(sel.ui.composer)})?.innerText || '').trim()`
          );
          const stillHoldingPrompt = async () => (await readComposer()).includes(promptHead);
          const attempts = [];
          if (sel.ui.sendKey) {
            await session.pressKey(sel.ui.sendKey);
            await sleep(timing.afterSendMs ?? 1200);
            attempts.push({ via: "key", holding: await stillHoldingPrompt() });
          }
          if (attempts.at(-1)?.holding && sel.ui.sendButton) {
            const clicked = await session.clickByLabel(sel.ui.sendButton, { exact: true });
            await sleep(timing.afterSendMs ?? 1200);
            attempts.push({
              via: "button",
              clicked: clicked.ok,
              reason: clicked.reason,
              holding: await stillHoldingPrompt()
            });
          }
          steps.push({ step: "send-attempts", attempts });
          if (attempts.length === 0) {
            throw new CdpError("\u53D1\u9001\u5931\u8D25\uFF1A\u65E2\u6CA1\u6709\u53D1\u9001\u952E\u4E5F\u6CA1\u6709\u53D1\u9001\u6309\u94AE");
          }
          const after = await session.evaluate(`(() => ({
        url: location.href,
        inputText: (document.querySelector(${JSON.stringify(sel.ui.composer)})?.innerText || '').trim(),
        tail: (document.body.innerText || '').slice(-1200),
      }))()`);
          const inputCleared = !after.inputText.includes(promptHead);
          const workingDetected = isWorking2(after.tail, sel.markers?.working);
          steps.push({ step: "send", ok: inputCleared || workingDetected, inputCleared, workingDetected, url: after.url });
          if (!inputCleared && !workingDetected) {
            throw new CdpError("\u53D1\u9001\u672A\u751F\u6548\uFF1A\u6307\u4EE4\u4ECD\u5728\u8F93\u5165\u6846\u91CC\uFF0C\u4E14\u9875\u9762\u65E0\u6267\u884C\u6807\u8BB0");
          }
          const lockSeen = after.tail.includes(trackId);
          const sessionLock = { trackId, confirmed: lockSeen };
          steps.push({ step: "session-lock", ok: lockSeen, trackId });
          const handle = {
            handleId: `wb-${randomUUID4().slice(0, 8)}`,
            taskId: task.taskId,
            driverId: this.id,
            assignedAt: Date.now(),
            steps,
            url: after.url,
            sessionLock
          };
          this._jobs.set(handle.handleId, {
            task,
            handle,
            aborted: false,
            sessionLock,
            deadline: Date.now() + (task.deadlineMs ?? timing.hardTimeoutMs ?? 6e5)
          });
          return handle;
        } finally {
          session.close();
        }
      }
      async readResult(handle) {
        const job = this._jobs.get(handle?.handleId);
        if (!job) return { status: "failed", message: `\u672A\u77E5\u53E5\u67C4 ${handle?.handleId}` };
        if (job.aborted) return { status: "failed", message: "\u5DF2\u88AB\u4E2D\u6B62", aborted: true };
        const task = job.task;
        const sel = this.#loadSelectors();
        const timing = sel.timing ?? {};
        const elapsed = Date.now() - handle.assignedAt;
        const deadline = job.deadline ?? handle.assignedAt + (task.deadlineMs ?? timing.hardTimeoutMs ?? 6e5);
        const artifact = inspectArtifact2(task.outputPath);
        let working = false;
        let pageTail = "";
        let pageError = null;
        let fullText = null;
        try {
          const { session } = await this.#connect();
          try {
            const text = await session.bodyText();
            fullText = text;
            pageTail = text.slice(-600);
            working = isWorking2(text, sel.markers?.working);
            if (isDone(text, sel.markers?.done)) working = false;
          } finally {
            session.close();
          }
        } catch (error) {
          pageError = error.message;
        }
        const verdict = sessionLockVerdict(fullText, job.sessionLock);
        if (verdict.state === "match") job.sessionLock.confirmed = true;
        if (verdict.state === "switched") {
          return {
            status: "failed",
            message: "\u4F1A\u8BDD\u5DF2\u88AB\u5207\u6362\uFF0C\u65E0\u6CD5\u8BFB\u53D6\u4EFB\u52A1\u7ED3\u679C",
            sessionSwitched: true,
            artifactPath: artifact.exists ? task.outputPath : null,
            elapsedMs: elapsed,
            pageTail
          };
        }
        const freshArtifact = artifact.exists && artifact.mtimeMs >= handle.assignedAt - 2e3;
        if (freshArtifact) {
          const stable = job.lastMtime === artifact.mtimeMs ? (job.stableCount ?? 0) + 1 : 0;
          job.lastMtime = artifact.mtimeMs;
          job.stableCount = stable;
          if (!working || stable >= 2) {
            return {
              status: "done",
              message: `\u4EA7\u7269\u5DF2\u843D\u76D8\uFF08${artifact.size} \u5B57\u8282\uFF09`,
              artifactPath: task.outputPath,
              elapsedMs: elapsed,
              pageTail
            };
          }
        }
        if (Date.now() > deadline) {
          return {
            status: "failed",
            message: `\u8D85\u65F6\uFF08${Math.round(elapsed / 1e3)}s\uFF09\u672A\u5B8C\u6210`,
            artifactPath: artifact.exists ? task.outputPath : null,
            elapsedMs: elapsed,
            pageTail
          };
        }
        return { status: "running", elapsedMs: elapsed, artifactExists: artifact.exists, working, pageError };
      }
      async abort(handle) {
        const job = this._jobs.get(handle?.handleId);
        if (!job) return { ok: false, detail: "\u672A\u77E5\u53E5\u67C4" };
        job.aborted = true;
        const sel = this.#loadSelectors();
        if (!sel.ui?.stopButton) {
          return { ok: true, detail: "\u5DF2\u505C\u6B62\u8DDF\u8E2A\uFF08\u672A\u914D\u7F6E\u505C\u6B62\u6309\u94AE\uFF0CWorkBuddy \u4FA7\u4EFB\u52A1\u53EF\u80FD\u4ECD\u5728\u8FD0\u884C\uFF09" };
        }
        try {
          const { session } = await this.#connect();
          try {
            const text = await session.bodyText();
            const verdict = sessionLockVerdict(text, job.sessionLock);
            if (verdict.state === "match") job.sessionLock.confirmed = true;
            if (verdict.state === "switched") {
              return { ok: true, detail: "\u4F1A\u8BDD\u5DF2\u88AB\u5207\u6362\uFF0C\u672A\u70B9\u51FB\u505C\u6B62\uFF08\u907F\u514D\u505C\u6389\u5176\u4ED6\u4F1A\u8BDD\u7684\u4EFB\u52A1\uFF09\uFF0C\u5DF2\u505C\u6B62\u8DDF\u8E2A" };
            }
            const clicked = await session.clickByLabel(sel.ui.stopButton, { exact: false });
            return clicked.ok ? { ok: true, detail: "\u5DF2\u70B9\u51FB\u505C\u6B62\u5E76\u505C\u6B62\u8DDF\u8E2A" } : { ok: true, detail: `\u672A\u627E\u5230\u505C\u6B62\u6309\u94AE\uFF08${clicked.reason}\uFF09\uFF0C\u5DF2\u505C\u6B62\u8DDF\u8E2A` };
          } finally {
            session.close();
          }
        } catch (error) {
          return { ok: true, detail: `\u505C\u6B62\u64CD\u4F5C\u5931\u8D25\uFF08${error.message}\uFF09\uFF0C\u5DF2\u505C\u6B62\u8DDF\u8E2A` };
        }
      }
    };
  }
});

// src/drivers/credentials.mjs
import { createHash } from "node:crypto";
import { chmodSync, existsSync as existsSync3, readFileSync as readFileSync2, statSync as statSync3 } from "node:fs";
import { dirname as dirname2, join, resolve } from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";
function fingerprint(token) {
  if (!token) return null;
  return createHash("sha256").update(String(token)).digest("hex").slice(0, 8);
}
function inspectToken(raw) {
  const token = String(raw ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!token) return { ok: false, reason: "\u7A7A token" };
  if (/\s/.test(token)) return { ok: false, reason: "token \u4E2D\u542B\u6709\u7A7A\u767D\u5B57\u7B26\uFF08\u591A\u534A\u662F\u590D\u5236\u65F6\u5E26\u8FDB\u4E86\u6362\u884C\uFF09" };
  if (token.length < 16) return { ok: false, reason: `token \u592A\u77ED\uFF08${token.length} \u5B57\u7B26\uFF09\uFF0C\u51E0\u4E4E\u80AF\u5B9A\u4E0D\u5B8C\u6574` };
  if (/^(your|xxx|placeholder|test)/i.test(token)) return { ok: false, reason: "\u770B\u8D77\u6765\u662F\u5360\u4F4D\u7B26\uFF0C\u4E0D\u662F\u771F token" };
  return { ok: true, token };
}
function parseCredentialsFile(text) {
  const env = {};
  let token = null;
  let key = null;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const m = /^([A-Z][A-Z0-9_]*)\s*=\s*(.+)$/.exec(trimmed);
    if (m) {
      const [, k, v] = m;
      env[k] = v.trim();
      if (TOKEN_ENV_KEYS.includes(k) && !token) {
        token = env[k];
        key = k;
      }
      continue;
    }
    if (!token) token = trimmed;
  }
  if (!token) return null;
  for (const k of TOKEN_ENV_KEYS) delete env[k];
  return { token, key, env };
}
function loadToken({ env = process.env, file = DEFAULT_CREDENTIALS_PATH } = {}) {
  const filePath = file;
  const base = {
    token: null,
    source: null,
    key: null,
    fingerprint: null,
    env: {},
    filePath,
    fileExists: false,
    mode: null,
    problem: null
  };
  for (const key of TOKEN_ENV_KEYS) {
    const inspected2 = inspectToken(env?.[key]);
    if (inspected2.ok) {
      return {
        ...base,
        token: inspected2.token,
        source: "env",
        key,
        fingerprint: fingerprint(inspected2.token),
        fileExists: existsSync3(filePath)
      };
    }
  }
  if (!existsSync3(filePath)) {
    return { ...base, problem: `\u672A\u914D\u7F6E\u51ED\u636E\uFF1A${TOKEN_ENV_KEYS.join(" / ")} \u5747\u4E3A\u7A7A\uFF0C\u4E14 ${filePath} \u4E0D\u5B58\u5728` };
  }
  let text;
  let mode = null;
  try {
    text = readFileSync2(filePath, "utf8");
    mode = statSync3(filePath).mode & 511;
  } catch (error) {
    return { ...base, fileExists: true, problem: `\u51ED\u636E\u6587\u4EF6\u8BFB\u4E0D\u51FA\u6765\uFF1A${error.message}` };
  }
  const parsed = parseCredentialsFile(text);
  if (!parsed) return { ...base, fileExists: true, mode, problem: `\u51ED\u636E\u6587\u4EF6\u662F\u7A7A\u7684\uFF1A${filePath}` };
  const inspected = inspectToken(parsed.token);
  if (!inspected.ok) {
    return { ...base, fileExists: true, mode, problem: `\u51ED\u636E\u6587\u4EF6\u91CC\u7684 token \u4E0D\u53EF\u7528\uFF1A${inspected.reason}` };
  }
  return {
    ...base,
    token: inspected.token,
    source: "file",
    key: parsed.key,
    env: parsed.env,
    fingerprint: fingerprint(inspected.token),
    fileExists: true,
    mode
  };
}
function describeSource(cred) {
  if (!cred?.token) return "\u65E0\u51ED\u636E";
  const where = cred.source === "env" ? `\u73AF\u5883\u53D8\u91CF ${cred.key}` : `\u51ED\u636E\u6587\u4EF6 ${cred.filePath}`;
  return `${where}\uFF08\u6307\u7EB9 ${cred.fingerprint}\uFF09`;
}
var TOKEN_ENV_KEYS, PROJECT_ROOT, DEFAULT_CREDENTIALS_PATH;
var init_credentials = __esm({
  "src/drivers/credentials.mjs"() {
    TOKEN_ENV_KEYS = ["CODEBUDDY_AUTH_TOKEN", "CODEBUDDY_API_KEY"];
    PROJECT_ROOT = resolve(dirname2(fileURLToPath3(import.meta.url)), "..", "..");
    DEFAULT_CREDENTIALS_PATH = join(PROJECT_ROOT, ".credentials", "codebuddy-token");
  }
});

// src/drivers/WorkBuddyCliDriver.mjs
import { spawn as nodeSpawn, execFileSync } from "node:child_process";
import { existsSync as existsSync4 } from "node:fs";
import { mkdirSync as mkdirSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname3, join as join2 } from "node:path";
function parseCliOutput(stdout) {
  const raw = String(stdout ?? "").trim();
  if (!raw) return { ok: false, reason: "\u7A7A\u8F93\u51FA", text: "", json: null, raw };
  const tryParse = (s) => {
    try {
      const v = JSON.parse(s);
      return v && typeof v === "object" ? v : null;
    } catch {
      return null;
    }
  };
  let json = tryParse(raw);
  if (!json) {
    const lines = raw.split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line.startsWith("{") && !line.startsWith("[")) continue;
      const v = tryParse(line);
      if (v) {
        json = v;
        break;
      }
    }
  }
  if (!json) {
    return { ok: false, reason: "\u8F93\u51FA\u4E0D\u662F JSON", text: raw, json: null, raw };
  }
  return { ok: true, reason: null, text: extractText(json), json, raw };
}
function extractText(node, depth = 0) {
  if (node == null || depth > 6) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) {
    return node.map((n) => extractText(n, depth + 1)).filter(Boolean).join("\n").trim();
  }
  if (typeof node !== "object") return "";
  for (const key of ["result", "text", "content", "message", "output", "response"]) {
    if (key in node) {
      const got = extractText(node[key], depth + 1);
      if (got) return got;
    }
  }
  if (Array.isArray(node.messages)) return extractText(node.messages, depth + 1);
  return "";
}
function killTree(child, pid) {
  const target = pid ?? child?.pid;
  if (!target) return false;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/pid", String(target), "/T", "/F"], { stdio: "ignore" });
    } else {
      child.kill("SIGKILL");
    }
    return true;
  } catch {
    try {
      child.kill?.("SIGKILL");
    } catch {
    }
    return false;
  }
}
var DEFAULT_CLI_PATH, AUTH_PATTERN, AUTH_ENV_KEYS, AUTH_HINT, NO_CRED_HINT, WorkBuddyCliDriver;
var init_WorkBuddyCliDriver = __esm({
  "src/drivers/WorkBuddyCliDriver.mjs"() {
    init_MemberDriver();
    init_driverUtils();
    init_credentials();
    DEFAULT_CLI_PATH = process.env.WORKBUDDY_CLI_PATH ?? "C:/Users/Lenovo/AppData/Local/Programs/WorkBuddy/resources/app.asar.unpacked/cli/bin/codebuddy";
    AUTH_PATTERN = /Authentication required|Please use \/login|not logged in|未登录/i;
    AUTH_ENV_KEYS = ["CODEBUDDY_AUTH_TOKEN", "CODEBUDDY_API_KEY"];
    AUTH_HINT = "\u8BE5 CLI \u672A\u8BA4\u8BC1\u3002\u6CE8\u610F\uFF1A\u6B64\u5B89\u88C5\u5305\u53EA\u6709 lite \u6784\u5EFA\uFF0C\u6CA1\u6709\u4EA4\u4E92\u754C\u9762\uFF0C\u4E5F\u6CA1\u6709 /login \u53EF\u8F93\u3002\u4E24\u6761\u51FA\u8DEF\uFF1A\u2460\u6CE8\u5165 CODEBUDDY_AUTH_TOKEN \u6216 CODEBUDDY_API_KEY\uFF1B\u2461\u6539\u7528 CDP \u6210\u5458 workbuddy-ui";
    NO_CRED_HINT = "\u7F3A\u51ED\u636E\uFF0C\u672A\u6D3E\u5355\u3002\u6B64\u5B89\u88C5\u5305\u53EA\u6709 lite \u6784\u5EFA\u3001\u6CA1\u6709\u4EA4\u4E92\u754C\u9762\uFF08\u4E5F\u6CA1\u6709 /login\uFF09\uFF0C\u6240\u4EE5\u65E0\u6CD5\u81EA\u52A9\u767B\u5F55\u3002\u914D\u4E00\u4E2A\u5373\u53EF\uFF1Anpm run wb:set-token\uFF08\u6216\u8BBE CODEBUDDY_AUTH_TOKEN / CODEBUDDY_API_KEY\uFF09\uFF0C\u6216\u6539\u8D70 CDP \u6210\u5458 workbuddy-ui";
    WorkBuddyCliDriver = class extends MemberBase {
      /**
       * @param {object} [spec]
       * @param {string} [spec.cliPath] CLI 脚本路径
       * @param {string} [spec.nodePath] 用哪个 node 跑（默认当前进程）
       * @param {string} [spec.permissionMode] acceptEdits | bypassPermissions | dontAsk | default
       * @param {string} [spec.model] 指定模型 id
       * @param {string[]} [spec.extraArgs] 追加参数，如 ['--allowedTools','Read,Write,Edit']
       * @param {number} [spec.timeoutMs] 单任务硬超时
       * @param {number} [spec.healthTtlMs] 探活缓存时长（探活要花一次极小的模型调用）
       * @param {Function} [spec.spawn] 注入用，测试里替换掉真实子进程
       * @param {Function} [spec.kill] 注入用，测试里替换掉 taskkill（避免误杀真实 pid）
       */
      constructor(spec = {}) {
        super({
          id: spec.id ?? "workbuddy",
          kind: "workbuddy-cli",
          capabilities: spec.capabilities ?? {
            "file-write": 0.95,
            "local-exec": 0.9,
            "doc-gen": 0.92,
            "analysis": 0.9
          },
          permissionLevel: spec.permissionLevel ?? "write",
          // 比豆包（3）便宜：不占用真人桌面，但一次任务一个模型会话
          cost: spec.cost ?? 2
        });
        this.cliPath = spec.cliPath ?? DEFAULT_CLI_PATH;
        this.nodePath = spec.nodePath ?? process.execPath;
        this.permissionMode = spec.permissionMode ?? "acceptEdits";
        this.model = spec.model ?? null;
        this.extraArgs = Array.isArray(spec.extraArgs) ? spec.extraArgs : [];
        this.timeoutMs = Number(spec.timeoutMs) > 0 ? Number(spec.timeoutMs) : 20 * 60 * 1e3;
        this.healthTtlMs = Number(spec.healthTtlMs) > 0 ? Number(spec.healthTtlMs) : 5 * 60 * 1e3;
        this.probePrompt = spec.probePrompt ?? "\u53EA\u56DE\u590D\u4E24\u4E2A\u5B57\uFF1A\u5C31\u7EEA";
        this.extraEnv = {
          // 实测：这台机器设了 HTTP_PROXY 时，CLI 的 SetupGalileo → axios setProxy 会抛
          // `TypeError: Right-hand side of 'instanceof' is not callable`。关掉遥测可跳过该初始化。
          CODEBUDDY_CODE_ENABLE_TELEMETRY: "0",
          ...spec.env ?? {}
        };
        this.spawnFn = typeof spec.spawn === "function" ? spec.spawn : nodeSpawn;
        this.killFn = typeof spec.kill === "function" ? spec.kill : killTree;
        this.credentialsPath = spec.credentialsPath ?? DEFAULT_CREDENTIALS_PATH;
        this._healthCache = null;
        this._seq = 0;
      }
      /** 每次起来都重新解析，这样刚写入的凭据不需要重启任何东西就生效。 */
      #credentials() {
        return loadToken({ env: process.env, file: this.credentialsPath });
      }
      /** CLI 子进程的命令行。抽成方法，测试可直接断言参数拼装是否正确。 */
      buildArgs(prompt) {
        const args = [this.cliPath, "-p", prompt, "--output-format", "json"];
        if (this.permissionMode) args.push("--permission-mode", this.permissionMode);
        if (this.model) args.push("--model", this.model);
        args.push(...this.extraArgs);
        return args;
      }
      #assertCli() {
        if (!existsSync4(this.cliPath)) {
          const err = new Error(`CLI \u4E0D\u5B58\u5728\uFF1A${this.cliPath}\uFF08\u914D\u7F6E\u91CC\u6539 drivers[].cliPath\uFF09`);
          err.code = "cli_missing";
          throw err;
        }
      }
      /** 起一个 CLI 子进程，收集输出。不等待完成。 */
      #run(prompt, { cwd, timeoutMs }) {
        this.#assertCli();
        const args = this.buildArgs(prompt);
        const cred = this.#credentials();
        const env = { ...process.env, ...this.extraEnv, ...cred.env ?? {} };
        if (cred.token) {
          env[cred.key ?? "CODEBUDDY_API_KEY"] = cred.token;
        }
        const child = this.spawnFn(this.nodePath, args, {
          cwd,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
          env
        });
        const job = {
          child,
          pid: child.pid,
          stdout: [],
          stderr: [],
          exitCode: null,
          signal: null,
          spawnError: null,
          startedAt: Date.now(),
          deadline: Date.now() + timeoutMs,
          aborted: false
        };
        child.stdout?.on("data", (d) => job.stdout.push(Buffer.from(d)));
        child.stderr?.on("data", (d) => job.stderr.push(Buffer.from(d)));
        child.on?.("error", (e) => {
          job.spawnError = e;
          job.exitCode = -1;
        });
        child.on?.("close", (code, signal) => {
          job.exitCode = code ?? -1;
          job.signal = signal ?? null;
          job.exitedAt = Date.now();
        });
        return job;
      }
      /**
       * 探活。先做零成本的静态检查，再花一次极小的模型调用确认登录态，
       * 结果按 healthTtlMs 缓存——否则每轮路由都会打一次模型。
       */
      async health() {
        try {
          this.#assertCli();
        } catch (error) {
          return { ok: false, detail: error.message, meta: { code: error.code } };
        }
        const now = Date.now();
        if (this._healthCache && now - this._healthCache.at < this.healthTtlMs) {
          return { ...this._healthCache.value, cached: true };
        }
        const value = await this.#probeAuth();
        this._healthCache = { at: now, value };
        return value;
      }
      async #probeAuth() {
        const cred = this.#credentials();
        if (!cred.token) {
          return {
            ok: false,
            detail: `${NO_CRED_HINT}\u3002${cred.problem}`,
            meta: { code: "no_credentials", credentialsPath: cred.filePath }
          };
        }
        let job;
        try {
          job = this.#run(this.probePrompt, { cwd: process.cwd(), timeoutMs: 9e4 });
        } catch (error) {
          return { ok: false, detail: error.message, meta: { code: error.code ?? "spawn_failed" } };
        }
        const done = await this.#awaitExit(job, 9e4);
        const stdout = Buffer.concat(job.stdout).toString("utf8");
        const stderr = Buffer.concat(job.stderr).toString("utf8");
        const combined = `${stdout}
${stderr}`;
        if (job.spawnError) {
          return { ok: false, detail: `\u65E0\u6CD5\u542F\u52A8 CLI\uFF1A${job.spawnError.message}`, meta: { code: "spawn_failed" } };
        }
        if (AUTH_PATTERN.test(combined)) {
          const injectedEnvKeys = AUTH_ENV_KEYS.filter((k) => String(process.env[k] ?? "").trim());
          const detail = cred.token ? `\u51ED\u636E\u65E0\u6548\uFF08\u6765\u6E90\uFF1A${describeSource(cred)}\uFF09\uFF1A\u53EF\u80FD\u5DF2\u8FC7\u671F\u3001\u88AB\u540A\u9500\uFF0C\u6216\u4E0D\u662F WorkBuddy \u8FD9\u4E00\u5BB6\u7684 token` : AUTH_HINT;
          return {
            ok: false,
            detail,
            meta: {
              code: "auth_required",
              envKeys: injectedEnvKeys,
              source: cred.source,
              credential: cred.fingerprint
            }
          };
        }
        if (!done) {
          return { ok: false, detail: "\u63A2\u6D3B\u8D85\u65F6\uFF0890s \u65E0\u54CD\u5E94\uFF09", meta: { code: "timeout" } };
        }
        if (job.exitCode !== 0) {
          return {
            ok: false,
            detail: `CLI \u9000\u51FA\u7801 ${job.exitCode}\uFF1A${(stderr || stdout).trim().slice(-200) || "\u65E0\u8F93\u51FA"}`,
            meta: { code: "exit_nonzero" }
          };
        }
        return {
          ok: true,
          detail: "WorkBuddy CLI \u53EF\u9A71\u52A8",
          meta: { cli: this.cliPath, model: this.model ?? "\u9ED8\u8BA4", credential: cred.fingerprint }
        };
      }
      /** 对外暴露凭据状态（只有来源与指纹，绝不含 token 本身）。 */
      credentialsInfo() {
        const cred = this.#credentials();
        return {
          configured: Boolean(cred.token),
          source: describeSource(cred),
          fingerprint: cred.fingerprint,
          filePath: cred.filePath,
          fileExists: cred.fileExists,
          problem: cred.problem
        };
      }
      /** 轮询等待子进程退出（仅探活用；派单走 readResult）。 */
      async #awaitExit(job, timeoutMs) {
        const until = Date.now() + timeoutMs;
        while (Date.now() < until) {
          if (job.exitCode !== null || job.spawnError) return true;
          await new Promise((r) => setTimeout(r, 50));
        }
        this.killFn(job.child, job.pid);
        return false;
      }
      async assign(task) {
        if (!task?.outputPath) throw new Error("\u4EFB\u52A1\u7F3A\u5C11 outputPath\uFF0C\u62D2\u7EDD\u6D3E\u5355");
        const workspace = dirname3(task.outputPath);
        mkdirSync2(workspace, { recursive: true });
        const prompt = [
          "\u4F60\u5728\u65E0\u4EA4\u4E92\u7684\u81EA\u52A8\u6267\u884C\u73AF\u5883\u91CC\u8FD0\u884C\uFF1A\u6CA1\u6709\u4EBA\u80FD\u56DE\u7B54\u8FFD\u95EE\uFF0C\u4E0D\u8981\u63D0\u95EE\uFF0C\u76F4\u63A5\u505A\u5B8C\u3002",
          buildPrompt2(task),
          `- \u53EA\u5141\u8BB8\u5199\u5165 ${task.outputPath}\uFF0C\u4E0D\u8981\u4FEE\u6539\u5176\u5B83\u5DF2\u6709\u6587\u4EF6`,
          `- \u5DE5\u4F5C\u76EE\u5F55\uFF1A${workspace}`
        ].join("\n");
        const args = this.buildArgs(prompt);
        args.push("--add-dir", workspace);
        this.#assertCli();
        const cred = this.#credentials();
        if (!cred.token) {
          const error = new Error(NO_CRED_HINT);
          error.code = "no_credentials";
          throw error;
        }
        const child = this.spawnFn(this.nodePath, args, {
          cwd: workspace,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
          env: {
            ...process.env,
            ...this.extraEnv,
            ...cred.env ?? {},
            [cred.key ?? "CODEBUDDY_API_KEY"]: cred.token
          }
        });
        const handleId = `wbcli-${++this._seq}-${Date.now().toString(36)}`;
        const job = {
          child,
          pid: child.pid,
          stdout: [],
          stderr: [],
          exitCode: null,
          signal: null,
          spawnError: null,
          startedAt: Date.now(),
          deadline: Date.now() + (task.deadlineMs ?? this.timeoutMs),
          aborted: false,
          task,
          args
        };
        child.stdout?.on("data", (d) => job.stdout.push(Buffer.from(d)));
        child.stderr?.on("data", (d) => job.stderr.push(Buffer.from(d)));
        child.on?.("error", (e) => {
          job.spawnError = e;
          job.exitCode = -1;
        });
        child.on?.("close", (code, signal) => {
          job.exitCode = code ?? -1;
          job.signal = signal ?? null;
          job.exitedAt = Date.now();
        });
        const handle = { handleId, taskId: task.taskId, driverId: this.id, assignedAt: job.startedAt, pid: job.pid };
        this._jobs.set(handleId, job);
        return handle;
      }
      async readResult(handle) {
        const job = this._jobs.get(handle?.handleId);
        if (!job) return { status: "failed", message: `\u672A\u77E5\u53E5\u67C4 ${handle?.handleId}` };
        if (job.aborted) return { status: "failed", message: "\u5DF2\u88AB\u4E2D\u6B62", aborted: true };
        const elapsedMs = Date.now() - job.startedAt;
        const artifact = inspectArtifact2(job.task.outputPath);
        if (job.exitCode === null) {
          if (Date.now() > job.deadline) {
            this.killFn(job.child, job.pid);
            job.aborted = true;
            return {
              status: "failed",
              message: `\u8D85\u65F6\uFF08${Math.round(elapsedMs / 1e3)}s\uFF09\u5DF2\u7EC8\u6B62`,
              timeout: true,
              elapsedMs,
              artifactExists: artifact.exists
            };
          }
          return { status: "running", elapsedMs, artifactExists: artifact.exists, pid: job.pid };
        }
        const stdout = Buffer.concat(job.stdout).toString("utf8");
        const stderr = Buffer.concat(job.stderr).toString("utf8");
        const parsed = parseCliOutput(stdout);
        const rawPath = this.#dumpRaw(job.task, { stdout, stderr, parsed, exitCode: job.exitCode });
        if (job.spawnError) {
          return { status: "failed", message: `\u5B50\u8FDB\u7A0B\u542F\u52A8\u5931\u8D25\uFF1A${job.spawnError.message}`, elapsedMs };
        }
        if (job.exitCode !== 0) {
          const auth = AUTH_PATTERN.test(`${stdout}
${stderr}`);
          return {
            status: "failed",
            message: auth ? AUTH_HINT : `CLI \u9000\u51FA\u7801 ${job.exitCode}\uFF1A${(stderr || stdout).trim().slice(-240) || "\u65E0\u8F93\u51FA"}`,
            exitCode: job.exitCode,
            elapsedMs,
            rawPath,
            artifactExists: artifact.exists
          };
        }
        return {
          status: "done",
          message: artifact.exists ? `\u4EA7\u7269\u5DF2\u843D\u76D8\uFF08${artifact.size} \u5B57\u8282\uFF09` : "CLI \u6B63\u5E38\u9000\u51FA\u4F46\u4EA7\u7269\u4E0D\u5B58\u5728\uFF08\u4EA4\u7ED9\u9A8C\u6536\u5224\u5B9A\uFF09",
          text: parsed.ok ? parsed.text.slice(0, 4e3) : void 0,
          parseOk: parsed.ok,
          parseReason: parsed.reason,
          artifactPath: artifact.exists ? job.task.outputPath : null,
          artifactExists: artifact.exists,
          elapsedMs,
          rawPath
        };
      }
      /** 原始输出落盘：`<产物目录>/.driver/<taskId>.<时间>.log`。失败时这是唯一线索。 */
      #dumpRaw(task, payload) {
        try {
          const dir = join2(dirname3(task.outputPath), ".driver");
          mkdirSync2(dir, { recursive: true });
          const name = `${String(task.taskId).replace(/[^\w.-]/g, "_")}.${Date.now()}.log`;
          const path = join2(dir, name);
          writeFileSync2(path, [
            `# taskId: ${task.taskId}`,
            `# outputPath: ${task.outputPath}`,
            `# exitCode: ${payload.exitCode}`,
            `# parseOk: ${payload.parsed.ok} ${payload.parsed.reason ?? ""}`,
            "",
            "## stdout",
            payload.stdout,
            "",
            "## stderr",
            payload.stderr
          ].join("\n"), "utf8");
          return path;
        } catch {
          return null;
        }
      }
      async abort(handle) {
        const job = this._jobs.get(handle?.handleId);
        if (!job) return { ok: false, detail: "\u672A\u77E5\u53E5\u67C4" };
        if (job.exitCode !== null) return { ok: true, detail: "\u5DF2\u81EA\u884C\u9000\u51FA\uFF0C\u65E0\u9700\u4E2D\u6B62" };
        job.aborted = true;
        const killed = this.killFn(job.child, job.pid);
        return { ok: true, detail: killed ? `\u5DF2\u7EC8\u6B62\u8FDB\u7A0B\u6811 ${job.pid}` : `\u7EC8\u6B62\u5931\u8D25\uFF08${job.pid} \u53EF\u80FD\u5DF2\u9000\u51FA\uFF09` };
      }
    };
  }
});

// src/drivers/factory.mjs
function createDrivers(specs = []) {
  const drivers = [];
  const skipped = [];
  for (const spec of specs) {
    if (spec.enabled === false) {
      skipped.push({ id: spec.id ?? "(\u672A\u547D\u540D)", reason: "\u914D\u7F6E\u4E2D\u5DF2\u7981\u7528" });
      continue;
    }
    const factory = REGISTRY[spec.kind];
    if (!factory) {
      skipped.push({ id: spec.id ?? "(\u672A\u547D\u540D)", reason: `\u672A\u77E5 kind\uFF1A${spec.kind}` });
      continue;
    }
    let driver;
    try {
      driver = factory(spec);
    } catch (error) {
      skipped.push({ id: spec.id ?? "(\u672A\u547D\u540D)", reason: `\u5B9E\u4F8B\u5316\u5931\u8D25\uFF1A${error.message}` });
      continue;
    }
    const check = assertDriver(driver);
    if (!check.ok) {
      skipped.push({ id: driver.id, reason: `\u5951\u7EA6\u4E0D\u6EE1\u8DB3\uFF1A${check.errors.join("; ")}` });
      continue;
    }
    drivers.push(driver);
  }
  return { drivers, skipped };
}
var REGISTRY;
var init_factory = __esm({
  "src/drivers/factory.mjs"() {
    init_MockDriver();
    init_DoubaoDriver();
    init_WorkBuddyDriver();
    init_WorkBuddyCliDriver();
    init_MemberDriver();
    REGISTRY = {
      mock: (spec) => new MockDriver(spec),
      doubao: (spec) => new DoubaoDriver(spec),
      // 两条通往同一个应用的路：workbuddy = CDP 驱动界面；workbuddy-cli = 内置 CLI（推荐）
      workbuddy: (spec) => new WorkBuddyDriver(spec),
      "workbuddy-cli": (spec) => new WorkBuddyCliDriver(spec)
    };
  }
});

// src/protocol/verifier.mjs
import { statSync as statSync4, readFileSync as readFileSync3, existsSync as existsSync5 } from "node:fs";
function verify(task) {
  const checks = [];
  const push = (name, ok2, detail) => checks.push({ name, ok: ok2, detail });
  const acc = task.acceptance ?? {};
  const path = task.outputPath;
  if (!existsSync5(path)) {
    push("\u4EA7\u7269\u5B58\u5728", false, `\u672A\u627E\u5230 ${path}`);
    return { ok: false, checks, verdict: "\u4EA7\u7269\u4E0D\u5B58\u5728" };
  }
  let stat;
  try {
    stat = statSync4(path);
  } catch (error) {
    push("\u4EA7\u7269\u53EF\u8BFB", false, `stat \u5931\u8D25\uFF1A${error.message}`);
    return { ok: false, checks, verdict: "\u4EA7\u7269\u4E0D\u53EF\u8BFB" };
  }
  if (!stat.isFile()) {
    push("\u4EA7\u7269\u662F\u6587\u4EF6", false, `${path} \u4E0D\u662F\u666E\u901A\u6587\u4EF6`);
    return { ok: false, checks, verdict: "\u4EA7\u7269\u7C7B\u578B\u4E0D\u7B26" };
  }
  push("\u4EA7\u7269\u5B58\u5728", true, `${stat.size} \u5B57\u8282`);
  const minBytes = Number.isFinite(acc.minBytes) ? acc.minBytes : 1;
  push("\u4F53\u79EF\u8FBE\u6807", stat.size >= minBytes, `${stat.size} >= ${minBytes} \u5B57\u8282`);
  let text = "";
  try {
    text = readFileSync3(path, acc.encoding ?? "utf8");
  } catch (error) {
    push("\u5185\u5BB9\u53EF\u89E3\u7801", false, `${acc.encoding ?? "utf8"} \u89E3\u7801\u5931\u8D25\uFF1A${error.message}`);
    return { ok: false, checks, verdict: "\u5185\u5BB9\u4E0D\u53EF\u89E3\u7801" };
  }
  for (const needle of acc.mustContain ?? []) {
    push(
      `\u5305\u542B\u300C${truncate(needle)}\u300D`,
      text.includes(needle),
      text.includes(needle) ? "\u5DF2\u547D\u4E2D" : "\u672A\u547D\u4E2D"
    );
  }
  for (const pattern of acc.mustMatch ?? []) {
    let ok2 = false;
    let detail = "";
    try {
      ok2 = new RegExp(pattern, "m").test(text);
      detail = ok2 ? `\u5339\u914D /${pattern}/` : `\u4E0D\u5339\u914D /${pattern}/`;
    } catch (error) {
      detail = `\u6B63\u5219\u975E\u6CD5\uFF1A${error.message}`;
    }
    push(`\u5339\u914D /${truncate(pattern)}/`, ok2, detail);
  }
  for (const needle of acc.mustNotContain ?? []) {
    const hit = text.includes(needle);
    push(`\u4E0D\u542B\u300C${truncate(needle)}\u300D`, !hit, hit ? "\u51FA\u73B0\u4E86\u7981\u6B62\u5185\u5BB9" : "\u672A\u51FA\u73B0");
  }
  const requiredKeys = acc.requiredKeys ?? [];
  if (requiredKeys.length) {
    try {
      const parsed = JSON.parse(text);
      for (const key of requiredKeys) {
        push(
          `JSON \u952E ${key}`,
          Object.hasOwn(parsed, key),
          Object.hasOwn(parsed, key) ? "\u5B58\u5728" : "\u7F3A\u5931"
        );
      }
    } catch (error) {
      push("JSON \u53EF\u89E3\u6790", false, error.message);
    }
  }
  const ok = checks.every((c) => c.ok);
  const failed = checks.filter((c) => !c.ok).map((c) => c.name);
  return {
    ok,
    checks,
    verdict: ok ? "\u9A8C\u6536\u901A\u8FC7" : `\u9A8C\u6536\u4E0D\u901A\u8FC7\uFF1A${failed.join("\u3001")}`
  };
}
function truncate(s, n = 24) {
  const str = String(s);
  return str.length > n ? str.slice(0, n) + "\u2026" : str;
}
var init_verifier = __esm({
  "src/protocol/verifier.mjs"() {
  }
});

// src/debateBridge.mjs
import { createRequire } from "node:module";
import { join as join3 } from "node:path";
function loadDebateCore(pluginRoot = DEFAULT_DEBATE_PLUGIN) {
  if (_core && _pluginRoot === pluginRoot) return _core;
  const barrel = require2(join3(pluginRoot, "dist", "index.js"));
  const templates = require2(join3(pluginRoot, "dist", "core", "templates.js"));
  const team = require2(join3(pluginRoot, "dist", "core", "team.js"));
  _pluginRoot = pluginRoot;
  _core = {
    core: barrel,
    TEAM_TEMPLATES: templates.TEAM_TEMPLATES,
    findTemplate: templates.findTemplate,
    buildDiscussionOverrides: team.buildDiscussionOverrides
  };
  return _core;
}
function builtinMockDiscussion(opts) {
  const objective = opts.objective ?? "(\u672A\u7ED9\u76EE\u6807)";
  const plan = [
    "# \u8BA8\u8BBA\u7EC8\u7A3F\uFF08\u5185\u7F6E mock \u9000\u5316\uFF1Adsh-debate core \u4E0D\u53EF\u7528\uFF09",
    "",
    `- [ ] \u6574\u7406\u300C${objective}\u300D\u7684\u65B9\u6848\u8981\u70B9\u6E05\u5355`,
    `- [ ] \u5217\u51FA\u300C${objective}\u300D\u7684\u98CE\u9669\u4E0E\u77ED\u677F`
  ].join("\n");
  return {
    ok: true,
    sessionId: `builtin-mock-${Date.now()}`,
    rounds: 1,
    decision: { category: "converged" },
    stopReason: "builtin-mock",
    plan,
    planVersion: 1,
    transcript: [{
      role: "moderator",
      speakerId: "builtin-mock",
      act: "summary",
      verdict: "converged",
      excerpt: "\u5185\u7F6E mock \u9000\u5316\uFF1Acore \u4E0D\u53EF\u7528\uFF0C\u76F4\u63A5\u751F\u6210\u5360\u4F4D\u7EC8\u7A3F\uFF0C\u975E\u771F\u5B9E\u6A21\u578B\u8BA8\u8BBA\u3002"
    }],
    members: [],
    fallback: "builtin-mock"
  };
}
async function runDiscussion(opts) {
  let coreBundle;
  try {
    coreBundle = loadDebateCore(opts.pluginRoot);
  } catch (error) {
    if (opts.allowBuiltinMock === false) {
      return { ok: false, error: `dsh-debate core \u4E0D\u53EF\u7528\uFF1A${error.message}` };
    }
    return builtinMockDiscussion(opts);
  }
  const { core, buildDiscussionOverrides } = coreBundle;
  const pluginRoot = opts.pluginRoot ?? DEFAULT_DEBATE_PLUGIN;
  const configPath = join3(pluginRoot, "config", "default.config.json");
  const base = core.loadConfig({ cwd: pluginRoot, configPath });
  if (base.code !== 0 || !base.data) {
    return { ok: false, error: `\u8BFB\u53D6\u57FA\u7840\u914D\u7F6E\u5931\u8D25\uFF1A${base.message ?? base.code}` };
  }
  const overrides = {
    objective: opts.objective,
    workspace: opts.workspace,
    mock: true
    // P1 全链路不依赖任何真实密钥
  };
  if (opts.maxRounds !== void 0) overrides.maxRounds = opts.maxRounds;
  const discussion = buildDiscussionOverrides(
    { templateId: opts.templateId, members: opts.members, maxRounds: opts.maxRounds },
    base.data
  );
  if (discussion.error) return { ok: false, error: discussion.error };
  Object.assign(overrides, discussion.overrides);
  const loaded = core.loadConfig({ cwd: pluginRoot, configPath, overrides });
  if (loaded.code !== 0 || !loaded.data) {
    return { ok: false, error: `\u7EC4\u88C5\u4F1A\u8BDD\u914D\u7F6E\u5931\u8D25\uFF1A${loaded.message ?? loaded.code}` };
  }
  const orchestrator = new core.DebateOrchestrator({ workspace: opts.workspace });
  const started = await orchestrator.start(loaded.data);
  if (started.code !== 0 || !started.data) {
    return { ok: false, error: `\u521B\u5EFA\u4F1A\u8BDD\u5931\u8D25\uFF1A${started.message ?? started.code}` };
  }
  const sessionId = started.data.sessionId;
  const run = await orchestrator.runUntilConverged({ sessionId });
  const state = orchestrator.status(sessionId);
  const plan = orchestrator.getPlan(sessionId);
  return {
    ok: run.code === 0,
    sessionId,
    rounds: state.data?.currentRound ?? null,
    decision: state.data?.lastDecision ?? null,
    stopReason: state.data?.stopReason ?? null,
    plan: plan.data?.content ?? "",
    planVersion: plan.data?.version ?? null,
    transcript: (state.data?.transcript ?? []).map((a) => ({
      role: a.role,
      speakerId: a.speakerId,
      act: a.act,
      verdict: a.verdict,
      excerpt: String(a.content ?? "").slice(0, 300)
    })),
    members: (loaded.data.members ?? []).map((m) => ({ id: m.id, name: m.name, moderator: Boolean(m.moderator) })),
    error: run.code === 0 ? void 0 : run.message ?? `\u8FD0\u884C\u8FD4\u56DE ${run.code}`
  };
}
var require2, DEFAULT_DEBATE_PLUGIN, _core, _pluginRoot;
var init_debateBridge = __esm({
  "src/debateBridge.mjs"() {
    require2 = createRequire(import.meta.url);
    DEFAULT_DEBATE_PLUGIN = process.env.DSH_DEBATE_PLUGIN ?? "C:/Users/Lenovo/.dsh/plugins-src/dsh-debate";
    _core = null;
    _pluginRoot = null;
  }
});

// src/notify/channels.mjs
import { appendFileSync, mkdirSync as mkdirSync3 } from "node:fs";
import { dirname as dirname4, join as join4 } from "node:path";
function normalizeMentions(raw) {
  const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out = [];
  for (const item of arr) {
    const v = typeof item === "string" ? item : item?.id ?? item?.userid;
    if (typeof v === "string" && v.trim()) out.push(v.trim());
  }
  return [...new Set(out)];
}
function truncateBytes(text, maxBytes) {
  const buf = Buffer.from(text, "utf8");
  if (buf.length <= maxBytes) return text;
  const suffix = "\n\u2026\uFF08\u5DF2\u622A\u65AD\uFF09";
  const budget = Math.max(0, maxBytes - Buffer.byteLength(suffix, "utf8"));
  const sliced = buf.subarray(0, budget).toString("utf8");
  return sliced.replace(/\uFFFD+$/, "") + suffix;
}
var MAX_MARKDOWN_BYTES, DEFAULT_TIMEOUT_MS, Notifier;
var init_channels = __esm({
  "src/notify/channels.mjs"() {
    MAX_MARKDOWN_BYTES = 3800;
    DEFAULT_TIMEOUT_MS = 8e3;
    Notifier = class {
      /**
       * @param {object} opts
       * @param {ChannelSpec[]} opts.channels
       * @param {string} [opts.outboxPath] json 通道落盘位置，也作为 wecom 失败后的降级落点
       * @param {string} [opts.panelUrl] 面板地址，逐条消息拼接深链用
       */
      constructor(opts) {
        this.channels = opts.channels?.length ? opts.channels : [{ type: "json" }];
        this.outboxPath = opts.outboxPath;
        this.panelUrl = opts.panelUrl ?? null;
        this.sent = [];
      }
      /** 拼面板深链；没有 panelUrl 就返回 null，由通道决定是否省略。 */
      #linkFor(meta) {
        if (!this.panelUrl) return null;
        const base = this.panelUrl.replace(/\/+$/, "");
        if (meta?.session) return `${base}/#session=${encodeURIComponent(meta.session)}`;
        return base;
      }
      /**
       * @param {{kind: string, title: string, text: string, meta?: object}} message
       */
      async send(message) {
        const envelope = {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          at: (/* @__PURE__ */ new Date()).toISOString(),
          kind: message.kind,
          title: message.title,
          text: message.text,
          meta: message.meta ?? {}
        };
        const results = [];
        for (const channel of this.channels) {
          let r;
          try {
            r = await this.#dispatch(channel, envelope);
          } catch (error) {
            r = { channel: channel.type, ok: false, error: error.message };
          }
          if (!r.ok && channel.type !== "json" && channel.type !== "console" && this.outboxPath) {
            try {
              mkdirSync3(dirname4(this.outboxPath), { recursive: true });
              appendFileSync(this.outboxPath, JSON.stringify({
                ...envelope,
                meta: { ...envelope.meta, deliveryFailed: { channel: channel.type, error: r.error ?? r.detail ?? "unknown" } }
              }) + "\n", "utf8");
              r.fallback = this.outboxPath;
            } catch {
            }
          }
          results.push(r);
        }
        this.sent.push({ envelope, results });
        return { envelope, results };
      }
      async #dispatch(channel, envelope) {
        switch (channel.type) {
          case "console":
            console.log(`
[\u901A\u77E5:${envelope.kind}] ${envelope.title}
${envelope.text}
`);
            return { channel: "console", ok: true };
          case "json": {
            const target = channel.path ?? this.outboxPath;
            if (!target) return { channel: "json", ok: false, error: "\u672A\u6307\u5B9A outbox \u8DEF\u5F84" };
            mkdirSync3(dirname4(target), { recursive: true });
            appendFileSync(target, JSON.stringify(envelope) + "\n", "utf8");
            return { channel: "json", ok: true, path: target };
          }
          case "wecom":
            return this.#sendWecom(channel, envelope);
          default:
            return { channel: channel.type, ok: false, error: `\u672A\u77E5\u901A\u9053 ${channel.type}` };
        }
      }
      async #sendWecom(channel, envelope) {
        const url = channel.webhook ?? process.env.WECOM_WEBHOOK_URL;
        if (!url) {
          return { channel: "wecom", ok: false, skipped: true, error: "\u672A\u914D\u7F6E webhook\uFF08WECOM_WEBHOOK_URL \u6216 channels[].webhook\uFF09" };
        }
        const link = this.#linkFor(envelope.meta);
        const lines = [`**${envelope.title}**`, envelope.text];
        if (envelope.kind === "approval") {
          lines.push("", "> \u4E0D\u53EF\u9006\u52A8\u4F5C\u5DF2\u6302\u8D77\uFF0C\u9700\u4EBA\u5DE5\u6279\u51C6\u540E\u624D\u6267\u884C");
        }
        if (link) lines.push("", `[\u6253\u5F00\u534F\u4F5C\u9762\u677F](${link})`);
        const content = truncateBytes(lines.join("\n"), MAX_MARKDOWN_BYTES);
        const markdown = { content };
        const mention = channel.mention ?? (envelope.kind === "approval" ? channel.mentionOnApproval ?? [] : []);
        const list = normalizeMentions(mention);
        if (list.length) {
          if (list.includes("@all")) markdown.mentioned_list = ["@all"];
          else markdown.mentioned_list = list;
        }
        if (channel.mentionMobile?.length) markdown.mentioned_mobile_list = channel.mentionMobile;
        const timeoutMs = channel.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        let res;
        try {
          res = await fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ msgtype: "markdown", markdown }),
            signal: AbortSignal.timeout(timeoutMs)
          });
        } catch (error) {
          const reason = error.name === "TimeoutError" ? `\u8D85\u65F6\uFF08${timeoutMs}ms\uFF09` : error.message;
          return { channel: "wecom", ok: false, error: reason };
        }
        const data = await res.json().catch(() => ({}));
        const errcode = data.errcode ?? 0;
        if (!res.ok || errcode !== 0) {
          return {
            channel: "wecom",
            ok: false,
            error: `HTTP ${res.status} errcode ${errcode}${data.errmsg ? ` ${data.errmsg}` : ""}`,
            errcode
          };
        }
        return { channel: "wecom", ok: true, mentioned: markdown.mentioned_list ?? [] };
      }
    };
  }
});

// src/controller/router.mjs
function normalizeCapabilities(raw) {
  const out = /* @__PURE__ */ new Map();
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") {
        if (item) out.set(item, 1);
      } else if (item && typeof item === "object" && item.id) {
        out.set(String(item.id), clamp01(item.level));
      }
    }
    return out;
  }
  if (typeof raw === "object") {
    for (const [key, value] of Object.entries(raw)) {
      if (key) out.set(key, clamp01(value));
    }
  }
  return out;
}
function normalizeWeights(raw) {
  const w = { ...DEFAULT_WEIGHTS, ...raw ?? {} };
  const fit = Number.isFinite(Number(w.fit)) ? Math.max(0, Number(w.fit)) : DEFAULT_WEIGHTS.fit;
  const availability = Number.isFinite(Number(w.availability)) ? Math.max(0, Number(w.availability)) : DEFAULT_WEIGHTS.availability;
  const cost = Number.isFinite(Number(w.cost)) ? Math.max(0, Number(w.cost)) : DEFAULT_WEIGHTS.cost;
  const sum = fit + availability + cost;
  if (sum <= 0) return { ...DEFAULT_WEIGHTS };
  return { fit: fit / sum, availability: availability / sum, cost: cost / sum };
}
function rankCandidates(opts) {
  const {
    task,
    drivers = [],
    healthOf = () => null,
    loadOf = () => 0,
    inFlightOf = () => 0,
    policy = {}
  } = opts;
  const weights = normalizeWeights(policy.weights);
  const maxConcurrent = Number.isFinite(Number(policy.maxConcurrent)) ? Number(policy.maxConcurrent) : 0;
  const requirements = normalizeRequirements(task?.requiredCapabilities);
  const totalWeight = requirements.reduce((s, r) => s + r.weight, 0);
  const rejected = [];
  const candidates = [];
  for (const driver of drivers) {
    const caps = normalizeCapabilities(driver.capabilities);
    const missing = requirements.filter((r) => !caps.has(r.id));
    if (missing.length) {
      rejected.push({ driverId: driver.id, reason: `\u7F3A\u80FD\u529B\uFF1A${missing.map((m) => m.id).join("\u3001")}` });
      continue;
    }
    const tooLow = requirements.filter((r) => (caps.get(r.id) ?? 0) < r.minLevel);
    if (tooLow.length) {
      rejected.push({
        driverId: driver.id,
        reason: `\u80FD\u529B\u4E0D\u8DB3\uFF1A${tooLow.map((r) => `${r.id} ${caps.get(r.id) ?? 0}<${r.minLevel}`).join("\u3001")}`
      });
      continue;
    }
    const health = healthOf(driver.id) ?? null;
    if (health && health.ok === false) {
      rejected.push({ driverId: driver.id, reason: `\u63A2\u6D3B\u5931\u8D25\uFF1A${health.detail ?? "\u4E0D\u53EF\u7528"}` });
      continue;
    }
    const inFlight = inFlightOf(driver.id) ?? 0;
    if (maxConcurrent > 0 && inFlight >= maxConcurrent) {
      rejected.push({ driverId: driver.id, reason: `\u5E76\u53D1\u5DF2\u6EE1\uFF08${inFlight}/${maxConcurrent}\uFF09` });
      continue;
    }
    const fit = totalWeight > 0 ? requirements.reduce((s, r) => s + r.weight * (caps.get(r.id) ?? 0), 0) / totalWeight : 1;
    const healthFactor = health?.ok === true ? 1 : UNPROBED_FACTOR;
    const headroom = maxConcurrent > 0 ? Math.max(0, 1 - inFlight / maxConcurrent) : 1;
    const load = loadOf(driver.id) ?? 0;
    const fairness = 1 / (1 + Math.max(0, load));
    const availability = healthFactor * headroom * fairness;
    const cost = Number.isFinite(Number(driver.cost)) && Number(driver.cost) > 0 ? Number(driver.cost) : 1;
    candidates.push({ driver, caps, fit, availability, healthFactor, headroom, fairness, load, inFlight, cost, health });
  }
  if (!candidates.length) {
    return { picked: null, ranked: [], rejected, weights, maxConcurrent };
  }
  const minCost = Math.min(...candidates.map((c) => c.cost));
  for (const c of candidates) {
    c.costScore = minCost / c.cost;
    c.score = weights.fit * c.fit + weights.availability * c.availability + weights.cost * c.costScore;
  }
  candidates.sort((a, b) => b.score - a.score || a.cost - b.cost || String(a.driver.id).localeCompare(String(b.driver.id)));
  const ranked = candidates.map((c) => ({
    driverId: c.driver.id,
    score: round4(c.score),
    fit: round4(c.fit),
    availability: round4(c.availability),
    cost: c.cost,
    costScore: round4(c.costScore),
    capabilityLevels: Object.fromEntries([...c.caps.entries()].map(([k, v]) => [k, round4(v)])),
    health: c.health?.ok === void 0 ? "\u672A\u63A2\u6D3B" : c.health.ok ? "ok" : "fail",
    note: `${c.driver.id}\uFF1Afit ${round4(c.fit)} \xD7 ${weights.fit} + avail ${round4(c.availability)} \xD7 ${weights.availability} + cost ${round4(c.costScore)} \xD7 ${weights.cost} = ${round4(c.score)}`
  }));
  const top = candidates[0];
  return {
    picked: {
      driver: top.driver,
      score: round4(top.score),
      fit: round4(top.fit),
      availability: round4(top.availability),
      cost: top.cost,
      health: top.health
    },
    ranked,
    rejected,
    weights,
    maxConcurrent
  };
}
var DEFAULT_WEIGHTS, UNPROBED_FACTOR, clamp01, round4;
var init_router = __esm({
  "src/controller/router.mjs"() {
    init_task();
    DEFAULT_WEIGHTS = { fit: 0.6, availability: 0.25, cost: 0.15 };
    UNPROBED_FACTOR = 0.75;
    clamp01 = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return 1;
      return Math.min(1, Math.max(0, n));
    };
    round4 = (v) => Math.round(v * 1e4) / 1e4;
  }
});

// src/controller/approvals.mjs
import { createHash as createHash2 } from "node:crypto";
import { existsSync as existsSync6, mkdirSync as mkdirSync4, readFileSync as readFileSync4, renameSync, writeFileSync as writeFileSync3 } from "node:fs";
import { dirname as dirname5, join as join5 } from "node:path";
function taskFingerprint(task) {
  const payload = [
    task?.taskId ?? "",
    task?.title ?? "",
    task?.brief ?? "",
    task?.outputPath ?? "",
    task?.permissionNeeded ?? ""
  ].join("\0");
  return createHash2("sha256").update(payload, "utf8").digest("hex").slice(0, 16);
}
var APPROVAL_STATUS, ApprovalError, ApprovalStore;
var init_approvals = __esm({
  "src/controller/approvals.mjs"() {
    APPROVAL_STATUS = {
      PENDING: "pending",
      APPROVED: "approved",
      REJECTED: "rejected"
    };
    ApprovalError = class extends Error {
      constructor(message, code) {
        super(message);
        this.name = "ApprovalError";
        this.code = code;
      }
    };
    ApprovalStore = class {
      /** @param {string} sessionDir 会话目录，approvals.json 落在这里 */
      constructor(sessionDir) {
        this.sessionDir = sessionDir;
        this.file = join5(sessionDir, "approvals.json");
      }
      list() {
        if (!existsSync6(this.file)) return [];
        try {
          const parsed = JSON.parse(readFileSync4(this.file, "utf8"));
          return Array.isArray(parsed) ? parsed : [];
        } catch (error) {
          throw new ApprovalError(`approvals.json \u635F\u574F\uFF1A${error.message}`, "corrupt");
        }
      }
      pending() {
        return this.list().filter((a) => a.status === APPROVAL_STATUS.PENDING);
      }
      get(taskId) {
        return this.list().find((a) => a.taskId === taskId) ?? null;
      }
      /**
       * 登记一条待批准任务。同一 taskId 已存在 pending 记录时幂等返回旧记录，
       * 避免重跑时刷出一堆重复待办。
       */
      open({ task, reason }) {
        const list = this.list();
        const existing = list.find((a) => a.taskId === task.taskId && a.status === APPROVAL_STATUS.PENDING);
        if (existing) return existing;
        const record = {
          approvalId: `ap-${taskFingerprint(task)}`,
          taskId: task.taskId,
          title: task.title,
          brief: task.brief,
          outputPath: task.outputPath,
          permissionNeeded: task.permissionNeeded,
          fingerprint: taskFingerprint(task),
          reason: reason ?? "\u4E0D\u53EF\u9006\u52A8\u4F5C\uFF0C\u9700\u4EBA\u5DE5\u6279\u51C6",
          status: APPROVAL_STATUS.PENDING,
          requestedAt: (/* @__PURE__ */ new Date()).toISOString(),
          decidedAt: null,
          decidedBy: null,
          note: null
        };
        list.push(record);
        this.#write(list);
        return record;
      }
      /**
       * 做出批准/拒绝决定。
       * @param {string} taskId
       * @param {{decision: 'approve'|'reject', note?: string, decidedBy?: string, task?: object}} opts
       *        task 传入时校验指纹，防任务内容在批准后被替换
       */
      decide(taskId, opts) {
        const { decision, note = null, decidedBy = null, task = null } = opts ?? {};
        if (!["approve", "reject"].includes(decision)) {
          throw new ApprovalError(`\u672A\u77E5\u51B3\u5B9A\uFF1A${decision}\uFF08\u53EA\u80FD\u662F approve / reject\uFF09`, "bad-decision");
        }
        const list = this.list();
        const record = list.find((a) => a.taskId === taskId);
        if (!record) {
          throw new ApprovalError(`\u4F1A\u8BDD\u91CC\u6CA1\u6709 taskId=${taskId} \u7684\u6279\u51C6\u8BB0\u5F55`, "not-found");
        }
        if (record.status !== APPROVAL_STATUS.PENDING) {
          throw new ApprovalError(`taskId=${taskId} \u5DF2\u662F ${record.status}\uFF0C\u4E0D\u80FD\u91CD\u590D\u51B3\u5B9A`, "already-decided");
        }
        if (task) {
          const actual = taskFingerprint(task);
          if (actual !== record.fingerprint) {
            throw new ApprovalError(
              `\u4EFB\u52A1\u5185\u5BB9\u4E0E\u5F85\u6279\u51C6\u65F6\u4E0D\u4E00\u81F4\uFF08\u6307\u7EB9 ${record.fingerprint} \u2192 ${actual}\uFF09\uFF0C\u62D2\u7EDD\u6267\u884C\uFF1B\u8BF7\u91CD\u65B0\u53D1\u8D77`,
              "fingerprint-mismatch"
            );
          }
        }
        record.status = decision === "approve" ? APPROVAL_STATUS.APPROVED : APPROVAL_STATUS.REJECTED;
        record.decidedAt = (/* @__PURE__ */ new Date()).toISOString();
        record.decidedBy = decidedBy;
        record.note = note;
        this.#write(list);
        return record;
      }
      #write(list) {
        mkdirSync4(dirname5(this.file), { recursive: true });
        const tmp = `${this.file}.tmp`;
        writeFileSync3(tmp, JSON.stringify(list, null, 2), "utf8");
        renameSync(tmp, this.file);
      }
    };
  }
});

// src/controller/CollabController.mjs
import { appendFileSync as appendFileSync2, existsSync as existsSync7, mkdirSync as mkdirSync5, readFileSync as readFileSync5, writeFileSync as writeFileSync4 } from "node:fs";
import { basename, join as join6 } from "node:path";
function serializeResult(r) {
  return {
    taskId: r.task?.taskId ?? r.taskId,
    title: r.task?.title ?? r.title,
    status: r.status,
    accepted: Boolean(r.accepted),
    reason: r.reason ?? null,
    driverId: r.driverId ?? r.handle?.driverId ?? null,
    approvalId: r.approvalId ?? null,
    routing: r.routing ? {
      driverId: r.routing.driverId,
      score: r.routing.score,
      fit: r.routing.fit,
      availability: r.routing.availability,
      cost: r.routing.cost,
      candidates: r.routing.candidates,
      rejected: r.routing.rejected
    } : null,
    verification: r.verification ?? null,
    elapsedMs: r.elapsedMs ?? null,
    driverCost: r.driverCost ?? null,
    wallMs: r.wallMs ?? null,
    desktopMs: r.desktopMs ?? null
  };
}
function costFields(driver, poll) {
  const wallMs = poll?.elapsedMs ?? null;
  const gui = driver?.kind === "doubao" || driver?.kind === "workbuddy";
  return { driverCost: driver?.cost ?? null, wallMs, desktopMs: gui ? wallMs : 0 };
}
function readJson(path) {
  if (!existsSync7(path)) return null;
  try {
    return JSON.parse(readFileSync5(path, "utf8"));
  } catch {
    return null;
  }
}
function readText(path) {
  if (!existsSync7(path)) return "";
  try {
    return readFileSync5(path, "utf8");
  } catch {
    return "";
  }
}
function planToTasks(plan) {
  if (!plan) return [];
  const tasks = [];
  const lines = String(plan).split(/\r?\n/);
  for (const line of lines) {
    const checkbox = line.match(/^\s*[-*]\s*\[\s*\]\s*(.+)$/);
    if (checkbox) {
      const title = checkbox[1].trim();
      if (title.length < 2) continue;
      tasks.push({
        taskId: `task-${tasks.length + 1}`,
        title,
        brief: title,
        requiredCapabilities: ["file-write"],
        permissionNeeded: "write",
        acceptance: { minBytes: 80, mustContain: [] }
      });
      continue;
    }
    const tagged = line.match(/^\s*TASK\s*[:：]\s*(.+)$/i);
    if (tagged) {
      const [title, brief] = tagged[1].split("|").map((s) => s?.trim());
      tasks.push({
        taskId: `task-${tasks.length + 1}`,
        title: title || brief,
        brief: brief || title,
        requiredCapabilities: ["file-write"],
        permissionNeeded: "write",
        acceptance: { minBytes: 80 }
      });
    }
  }
  return tasks;
}
function renderSummary({ objective, discussion, results, session }) {
  const lines = [
    `# \u534F\u4F5C\u603B\u7ED3`,
    "",
    `- \u76EE\u6807\uFF1A${objective}`,
    `- \u4F1A\u8BDD\uFF1A${session.id}`,
    `- \u65F6\u95F4\uFF1A${(/* @__PURE__ */ new Date()).toISOString()}`,
    discussion ? `- \u8BA8\u8BBA\u8F6E\u6B21\uFF1A${discussion.rounds ?? "-"}\uFF0C\u7EC8\u6B62\uFF1A${discussion.decision?.category ?? "-"}` : "- \u8BA8\u8BBA\uFF1A\u8DF3\u8FC7",
    "",
    "## \u4EFB\u52A1\u4E0E\u9A8C\u6536",
    "",
    "| # | \u4EFB\u52A1 | \u6267\u884C\u6210\u5458 | \u8DEF\u7531\u5206 | \u72B6\u6001 | \u9A8C\u6536 |",
    "|---|---|---|---|---|---|"
  ];
  results.forEach((r, i) => {
    const member = r.driverId ?? r.handle?.driverId ?? "-";
    const score = r.routing?.score != null ? r.routing.score.toFixed(2) : "-";
    const accepted = r.accepted ? "\u901A\u8FC7" : r.reason ?? "\u672A\u901A\u8FC7";
    lines.push(`| ${i + 1} | ${r.task.title} | ${member} | ${score} | ${r.status} | ${accepted} |`);
  });
  const pending = results.filter((r) => r.status === TASK_STATUS.PENDING);
  if (pending.length) {
    lines.push(
      "",
      "## \u5F85\u4EBA\u5DE5\u6279\u51C6",
      "",
      "\u4EE5\u4E0B\u4EFB\u52A1\u6D89\u53CA\u4E0D\u53EF\u9006\u52A8\u4F5C\uFF0C\u672A\u6279\u51C6\u524D\u4E0D\u4F1A\u6267\u884C\uFF1A",
      ""
    );
    for (const p of pending) {
      lines.push(`- \`${p.task.taskId}\` ${p.task.title}\uFF08\u6743\u9650\uFF1A${p.task.permissionNeeded}\uFF09`);
    }
    lines.push(
      "",
      "\u6279\u51C6\uFF1A`node src/cli.mjs approve <\u4F1A\u8BDD\u76EE\u5F55> <taskId>`",
      "\u62D2\u7EDD\uFF1A`node src/cli.mjs reject <\u4F1A\u8BDD\u76EE\u5F55> <taskId>`"
    );
  }
  lines.push("", "## \u4EA7\u7269", "");
  for (const r of results) {
    lines.push(`- \`${r.task.outputPath}\`${r.accepted ? "" : "\uFF08\u672A\u901A\u8FC7\u9A8C\u6536\uFF09"}`);
  }
  if (discussion?.plan) {
    lines.push("", "## \u8BA8\u8BBA\u7EC8\u7A3F", "", discussion.plan);
  }
  return lines.join("\n");
}
function buildNoticeText({ objective, results, summaryPath, session, panelUrl }) {
  const ok = results.filter((r) => r.accepted).length;
  const pending = results.filter((r) => r.status === TASK_STATUS.PENDING);
  const lines = [`\u76EE\u6807\uFF1A${objective}`, `\u9A8C\u6536\u901A\u8FC7\uFF1A${ok}/${results.length}`];
  if (pending.length) {
    lines.push(`\u5F85\u6279\u51C6\uFF08${pending.length}\uFF09\uFF1A${pending.map((p) => p.task.title).join("\u3001")}`);
    if (panelUrl) {
      const link = session?.id ? `${panelUrl.replace(/\/+$/, "")}/#session=${session.id}` : panelUrl;
      lines.push(`\u6279\u51C6\u5165\u53E3\uFF1A${link}`);
    } else if (session) {
      lines.push(`\u6279\u51C6\u5165\u53E3\uFF1A${session.dir}\uFF08cli approve / reject\uFF09`);
    }
  }
  const failed = results.filter((r) => !r.accepted && r.status !== TASK_STATUS.PENDING);
  if (failed.length) lines.push(`\u672A\u901A\u8FC7\uFF1A${failed.map((f) => `${f.task.title}\uFF08${f.reason}\uFF09`).join("\u3001")}`);
  lines.push(`\u603B\u7ED3\uFF1A${summaryPath}`);
  return lines.join("\n");
}
var CollabController;
var init_CollabController = __esm({
  "src/controller/CollabController.mjs"() {
    init_task();
    init_verifier();
    init_MemberDriver();
    init_debateBridge();
    init_channels();
    init_router();
    init_approvals();
    CollabController = class {
      /**
       * @param {object} opts
       * @param {Array} opts.drivers  已实例化的 driver 列表
       * @param {string} opts.sessionsRoot 会话根目录（自包含）
       * @param {Notifier} [opts.notifier]
       * @param {(evt: object) => void} [opts.onEvent] 进度回调（CLI/面板用）
       * @param {{maxConcurrent?: number, weights?: {fit?: number, availability?: number, cost?: number}}} [opts.routePolicy]
       */
      constructor(opts) {
        const problems = [];
        for (const d of opts.drivers ?? []) {
          const check = assertDriver(d);
          if (!check.ok) problems.push(`${d?.id ?? "(\u672A\u77E5)"}: ${check.errors.join("; ")}`);
        }
        if (problems.length) throw new Error(`driver \u5951\u7EA6\u4E0D\u6EE1\u8DB3\uFF1A
${problems.join("\n")}`);
        this.drivers = opts.drivers ?? [];
        this.sessionsRoot = opts.sessionsRoot;
        this.notifier = opts.notifier ?? new Notifier({ channels: [{ type: "console" }] });
        this.onEvent = opts.onEvent ?? (() => {
        });
        this.routePolicy = { maxConcurrent: 1, ...opts.routePolicy ?? {} };
        mkdirSync5(this.sessionsRoot, { recursive: true });
      }
      // ---------------------------------------------------------------- 讨论
      /**
       * 跑讨论。mock 模式无需密钥，P1 默认走这条。
       * @param {object} opts {objective, templateId, members, maxRounds, workspace}
       */
      async discuss(opts) {
        const result = await runDiscussion({
          objective: opts.objective,
          templateId: opts.templateId,
          members: opts.members,
          maxRounds: opts.maxRounds,
          workspace: opts.workspace ?? this.sessionsRoot,
          pluginRoot: opts.pluginRoot
        });
        this.onEvent({ type: "discussion", ok: result.ok, rounds: result.rounds, sessionId: result.sessionId });
        return result;
      }
      // ---------------------------------------------------------------- 主流程
      /**
       * 完整跑一次协作。
       * @param {object} input
       * @param {string} input.objective
       * @param {string} [input.templateId]
       * @param {Array} [input.members]
       * @param {number} [input.maxRounds]
       * @param {Array} [input.tasks] 显式任务清单；不给则从讨论终稿解析
       * @param {string} [input.sessionLabel]
       * @param {boolean} [input.approveIrreversible] 粗粒度放行全部不可逆动作（建议改用 resume 逐条批准）
       */
      async run(input) {
        const started = Date.now();
        const session = this.#createSession(input.sessionLabel);
        const ledger = (entry) => this.#ledger(session, entry);
        writeFileSync4(join6(session.dir, "meta.json"), JSON.stringify({
          sessionId: session.id,
          objective: input.objective,
          templateId: input.templateId ?? null,
          startedAt: session.startedAt,
          app: "agent-collab",
          version: 2
        }, null, 2), "utf8");
        ledger({ step: "session.created", dir: session.dir });
        this.onEvent({ type: "session", dir: session.dir });
        let discussion = null;
        if (input.skipDiscussion !== true) {
          discussion = await this.discuss({
            objective: input.objective,
            templateId: input.templateId,
            members: input.members,
            maxRounds: input.maxRounds,
            // core 内部固定写 <workspace>/.workbuddy/debate/sessions/<id>，
            // 这里传会话根即可，避免出现 debate/.workbuddy/debate 的重复嵌套
            workspace: session.dir,
            pluginRoot: input.pluginRoot
          });
          if (!discussion.ok) {
            ledger({ step: "discussion.failed", error: discussion.error });
            await this.notifier.send({
              kind: "failed",
              title: "\u8BA8\u8BBA\u9636\u6BB5\u5931\u8D25",
              text: discussion.error ?? "\u672A\u77E5\u9519\u8BEF",
              meta: { session: session.id }
            });
            return { ok: false, stage: "discussion", error: discussion.error, session };
          }
          writeFileSync4(join6(session.dir, "plan.md"), discussion.plan ?? "", "utf8");
          writeFileSync4(
            join6(session.dir, "transcript.json"),
            JSON.stringify(discussion.transcript ?? [], null, 2),
            "utf8"
          );
          ledger({ step: "discussion.done", rounds: discussion.rounds, decision: discussion.decision?.category });
          this.onEvent({ type: "discussion.done", rounds: discussion.rounds });
          writeFileSync4(join6(session.dir, "meta.json"), JSON.stringify({
            sessionId: session.id,
            objective: input.objective,
            templateId: input.templateId ?? null,
            startedAt: session.startedAt,
            app: "agent-collab",
            version: 2,
            discussion: {
              rounds: discussion.rounds ?? null,
              decision: discussion.decision?.category ?? null
            }
          }, null, 2), "utf8");
        }
        const rawTasks = input.tasks?.length ? input.tasks : planToTasks(discussion?.plan ?? "");
        if (!rawTasks.length) {
          const msg = "\u6CA1\u6709\u53EF\u6267\u884C\u4EFB\u52A1\uFF08\u8BA8\u8BBA\u7EC8\u7A3F\u672A\u89E3\u6790\u51FA\u4EFB\u52A1\uFF0C\u4E5F\u672A\u663E\u5F0F\u63D0\u4F9B tasks\uFF09";
          ledger({ step: "tasks.empty" });
          await this.notifier.send({ kind: "info", title: "\u65E0\u4E8B\u53EF\u505A", text: msg, meta: { session: session.id } });
          return { ok: true, stage: "no-tasks", session, discussion, tasks: [] };
        }
        const tasks = rawTasks.map((t, i) => {
          const taskId = t.taskId ?? `task-${i + 1}`;
          const withPath = t.outputPath ? { ...t, taskId } : { ...t, taskId, outputPath: join6(session.dir, "artifacts", `${taskId}.md`) };
          return normalizeTask(withPath, { workspaceRoot: session.dir, strictAbsolute: true });
        });
        writeFileSync4(join6(session.dir, "tasks.json"), JSON.stringify(tasks, null, 2), "utf8");
        ledger({ step: "tasks.decomposed", count: tasks.length });
        const results = [];
        for (const task of tasks) {
          results.push(await this.#executeOne(task, session, ledger, input));
        }
        writeFileSync4(
          join6(session.dir, "results.json"),
          JSON.stringify(results.map(serializeResult), null, 2),
          "utf8"
        );
        const summaryPath = this.#writeSummary(session, {
          objective: input.objective,
          discussion,
          results
        });
        const okCount = results.filter((r) => r.accepted).length;
        const pending = results.filter((r) => r.status === TASK_STATUS.PENDING);
        const kind = pending.length ? "approval" : okCount === results.length ? "done" : "partial";
        await this.notifier.send({
          kind,
          title: pending.length ? `\u6709 ${pending.length} \u4E2A\u4EFB\u52A1\u5F85\u4F60\u6279\u51C6` : `\u534F\u4F5C\u5B8C\u6210\uFF08${okCount}/${results.length} \u901A\u8FC7\u9A8C\u6536\uFF09`,
          text: buildNoticeText({ objective: input.objective, results, summaryPath, session, panelUrl: this.notifier.panelUrl }),
          meta: { session: session.id, okCount, total: results.length, pending: pending.length }
        });
        ledger({ step: "summary.written", path: summaryPath, okCount, total: results.length });
        return {
          ok: okCount === results.length && pending.length === 0,
          stage: "done",
          session,
          discussion,
          tasks,
          results,
          summaryPath,
          pendingApprovals: this.#approvalStore(session).pending(),
          elapsedMs: Date.now() - started
        };
      }
      // ---------------------------------------------------------------- 批准与续跑
      /** 只读列出某个会话的批准记录。 */
      listApprovals(sessionDir) {
        if (!sessionDir) throw new Error("listApprovals \u9700\u8981 sessionDir");
        const store = new ApprovalStore(sessionDir);
        const all = store.list();
        return {
          pending: all.filter((a) => a.status === APPROVAL_STATUS.PENDING),
          decided: all.filter((a) => a.status !== APPROVAL_STATUS.PENDING),
          all
        };
      }
      /**
       * 按人工决定续跑：只执行被批准的任务，被拒绝的记入结果，其余保持原状。
       *
       * @param {object} input
       * @param {string} input.sessionDir
       * @param {Array<{taskId: string, decision: 'approve'|'reject', note?: string, decidedBy?: string}>} input.decisions
       * @param {number} [input.pollIntervalMs]
       */
      async resume(input = {}) {
        const { sessionDir, decisions = [], pollIntervalMs } = input;
        if (!sessionDir) throw new Error("resume \u9700\u8981 sessionDir");
        const tasksPath = join6(sessionDir, "tasks.json");
        if (!existsSync7(tasksPath)) throw new Error(`\u4F1A\u8BDD\u7F3A\u5C11 tasks.json\uFF1A${sessionDir}`);
        const session = { id: basename(sessionDir), dir: sessionDir, startedAt: (/* @__PURE__ */ new Date()).toISOString() };
        const ledger = (entry) => this.#ledger(session, entry);
        const tasks = JSON.parse(readFileSync5(tasksPath, "utf8"));
        const store = this.#approvalStore(session);
        const meta = readJson(join6(sessionDir, "meta.json")) ?? {};
        ledger({ step: "resume.start", decisions: decisions.length });
        for (const d of decisions) {
          const task = tasks.find((t) => t.taskId === d.taskId);
          if (!task) throw new ApprovalError(`\u4F1A\u8BDD\u91CC\u6CA1\u6709\u4EFB\u52A1 ${d.taskId}`, "not-found");
          const rec = store.decide(d.taskId, {
            decision: d.decision,
            note: d.note,
            decidedBy: d.decidedBy,
            task
          });
          ledger({
            step: `approval.${rec.status}`,
            taskId: rec.taskId,
            by: rec.decidedBy,
            note: rec.note,
            fingerprint: rec.fingerprint
          });
          this.onEvent({ type: "approval.decided", taskId: rec.taskId, status: rec.status });
        }
        const prevPath = join6(sessionDir, "results.json");
        const prev = readJson(prevPath) ?? [];
        const byId = new Map(prev.map((r) => [r.taskId, r]));
        const approvedIds = /* @__PURE__ */ new Set();
        for (const task of tasks) {
          const rec = store.get(task.taskId);
          const old = byId.get(task.taskId);
          if (!rec) continue;
          if (old && old.status !== TASK_STATUS.PENDING) continue;
          if (rec.status === APPROVAL_STATUS.REJECTED) {
            byId.set(task.taskId, {
              taskId: task.taskId,
              title: task.title,
              status: TASK_STATUS.ABORTED,
              accepted: false,
              reason: `\u4EBA\u5DE5\u62D2\u7EDD${rec.note ? `\uFF1A${rec.note}` : ""}`,
              driverId: null,
              approvalId: rec.approvalId,
              decidedBy: rec.decidedBy,
              settledAt: (/* @__PURE__ */ new Date()).toISOString()
            });
            ledger({ step: "task.rejected-by-human", taskId: task.taskId, by: rec.decidedBy });
            this.onEvent({ type: "task.rejected", taskId: task.taskId });
            continue;
          }
          if (rec.status === APPROVAL_STATUS.APPROVED) approvedIds.add(task.taskId);
        }
        for (const task of tasks) {
          if (!approvedIds.has(task.taskId)) continue;
          ledger({ step: "task.approved-run", taskId: task.taskId });
          const r = await this.#executeOne(task, session, ledger, {
            approvedTaskIds: approvedIds,
            pollIntervalMs
          });
          byId.set(task.taskId, serializeResult(r));
        }
        const results = tasks.map((task) => {
          const r = byId.get(task.taskId);
          return r ? { ...r, task } : {
            task,
            status: TASK_STATUS.PENDING,
            accepted: false,
            reason: "\u4ECD\u672A\u6279\u51C6",
            driverId: null
          };
        });
        writeFileSync4(prevPath, JSON.stringify(results.map(serializeResult), null, 2), "utf8");
        const summaryPath = this.#writeSummary(session, {
          objective: meta.objective ?? "(\u672A\u8BB0\u5F55)",
          discussion: meta.discussion ? {
            rounds: meta.discussion.rounds,
            decision: meta.discussion.decision ? { category: meta.discussion.decision } : null,
            plan: readText(join6(sessionDir, "plan.md"))
          } : meta.templateId ? { plan: readText(join6(sessionDir, "plan.md")) } : null,
          results
        });
        const okCount = results.filter((r) => r.accepted).length;
        const stillPending = results.filter((r) => r.status === TASK_STATUS.PENDING);
        await this.notifier.send({
          kind: stillPending.length ? "approval" : okCount === results.length ? "done" : "partial",
          title: `\u7EED\u8DD1\u5B8C\u6210\uFF08${okCount}/${results.length} \u901A\u8FC7\u9A8C\u6536\uFF09`,
          text: buildNoticeText({ objective: meta.objective ?? "", results, summaryPath, session, panelUrl: this.notifier.panelUrl }),
          meta: { session: session.id, okCount, total: results.length, pending: stillPending.length }
        });
        ledger({ step: "resume.done", okCount, total: results.length, pending: stillPending.length });
        return {
          ok: okCount === results.length && stillPending.length === 0,
          stage: "resumed",
          session,
          tasks,
          results,
          summaryPath,
          pendingApprovals: store.pending()
        };
      }
      // ---------------------------------------------------------------- 单个任务
      async #executeOne(task, session, ledger, input = {}) {
        const preApproved = input.approveIrreversible === true || input.approvedTaskIds instanceof Set && input.approvedTaskIds.has(task.taskId);
        if (needsHumanApproval(task) && !preApproved) {
          const rec = this.#approvalStore(session).open({
            task,
            reason: `\u6743\u9650\u7EA7\u522B ${task.permissionNeeded}\uFF0C\u9700\u4EBA\u5DE5\u6279\u51C6`
          });
          ledger({
            step: "task.pending-approval",
            taskId: task.taskId,
            permission: task.permissionNeeded,
            approvalId: rec.approvalId,
            fingerprint: rec.fingerprint
          });
          this.onEvent({ type: "task.pending", taskId: task.taskId, approvalId: rec.approvalId });
          return {
            task,
            status: TASK_STATUS.PENDING,
            accepted: false,
            reason: "\u4E0D\u53EF\u9006\u52A8\u4F5C\u5F85\u4EBA\u5DE5\u6279\u51C6",
            approvalId: rec.approvalId
          };
        }
        const decision = this.#route(task);
        if (!decision.picked) {
          const detail = decision.rejected.map((r) => `${r.driverId}: ${r.reason}`).join("\uFF1B");
          ledger({
            step: "task.unroutable",
            taskId: task.taskId,
            required: task.requiredCapabilities,
            rejected: decision.rejected
          });
          return {
            task,
            status: TASK_STATUS.REJECTED,
            accepted: false,
            reason: `\u65E0\u6210\u5458\u53EF\u63A5\u5355\uFF08${detail || "\u6CA1\u6709\u53EF\u7528\u6210\u5458"}\uFF09`,
            routing: { rejected: decision.rejected }
          };
        }
        const { driver } = decision.picked;
        ledger({
          step: "task.assigned",
          taskId: task.taskId,
          driver: driver.id,
          capabilities: task.requiredCapabilities,
          healthOk: decision.picked.health?.ok ?? null,
          score: decision.picked.score,
          fit: decision.picked.fit,
          availability: decision.picked.availability,
          cost: decision.picked.cost,
          ranked: decision.ranked,
          rejected: decision.rejected
        });
        this.onEvent({ type: "task.assigned", taskId: task.taskId, driver: driver.id, score: decision.picked.score });
        const routing = {
          driverId: driver.id,
          score: decision.picked.score,
          fit: decision.picked.fit,
          availability: decision.picked.availability,
          cost: decision.picked.cost,
          candidates: decision.ranked,
          rejected: decision.rejected
        };
        this.#inFlight.set(driver.id, (this.#inFlight.get(driver.id) ?? 0) + 1);
        try {
          let handle;
          try {
            handle = await driver.assign(task);
          } catch (error) {
            ledger({ step: "task.assign-failed", taskId: task.taskId, error: error.message });
            return {
              task,
              status: TASK_STATUS.FAILED,
              accepted: false,
              reason: `\u6D3E\u5355\u5931\u8D25\uFF1A${error.message}`,
              driverId: driver.id,
              routing
            };
          }
          const poll = await waitForResult(driver, handle, {
            timeoutMs: task.deadlineMs,
            intervalMs: input.pollIntervalMs ?? 500,
            onTick: (r, elapsed) => this.onEvent({ type: "task.tick", taskId: task.taskId, elapsed, status: r?.status })
          });
          const status = normalizeStatus(poll?.status);
          if (status !== "done") {
            ledger({ step: "task.failed", taskId: task.taskId, detail: poll?.message, timeout: Boolean(poll?.timeout), ...costFields(driver, poll) });
            this.onEvent({ type: "task.failed", taskId: task.taskId });
            return {
              task,
              status: TASK_STATUS.FAILED,
              accepted: false,
              reason: poll?.message ?? "\u6267\u884C\u5931\u8D25",
              handle,
              driverId: driver.id,
              routing
            };
          }
          const check = verify(task);
          ledger({
            step: "task.verified",
            taskId: task.taskId,
            ok: check.ok,
            verdict: check.verdict,
            checks: check.checks,
            ...costFields(driver, poll)
          });
          this.onEvent({ type: "task.verified", taskId: task.taskId, ok: check.ok });
          return {
            task,
            status: check.ok ? TASK_STATUS.DONE : TASK_STATUS.REJECTED,
            accepted: check.ok,
            reason: check.ok ? "\u9A8C\u6536\u901A\u8FC7" : check.verdict,
            verification: check,
            handle,
            driverId: driver.id,
            routing,
            driverMeta: poll?.driverMeta ?? null,
            elapsedMs: poll?.elapsedMs ?? null,
            ...costFields(driver, poll)
          };
        } finally {
          const current = this.#inFlight.get(driver.id) ?? 1;
          this.#inFlight.set(driver.id, Math.max(0, current - 1));
        }
      }
      /**
       * 三因子路由：能力匹配 → 可用性 → 成本。
       * 硬约束（缺能力/能力不足/探活失败/并发满）先行淘汰，分数只在合格者之间排序。
       * 打分逻辑在 router.mjs，这里只负责把运行时状态喂进去并记负载。
       */
      #route(task) {
        const decision = rankCandidates({
          task,
          drivers: this.drivers,
          healthOf: (id) => this.#healthCache.get(id) ?? null,
          loadOf: (id) => this.#load.get(id) ?? 0,
          inFlightOf: (id) => this.#inFlight.get(id) ?? 0,
          policy: this.routePolicy
        });
        if (decision.picked) {
          const id = decision.picked.driver.id;
          this.#load.set(id, (this.#load.get(id) ?? 0) + 1);
        }
        return decision;
      }
      /** 只做打分不派单，供 CLI/面板预览「这次会派给谁」。 */
      previewRoute(task) {
        return rankCandidates({
          task,
          drivers: this.drivers,
          healthOf: (id) => this.#healthCache.get(id) ?? null,
          loadOf: (id) => this.#load.get(id) ?? 0,
          inFlightOf: (id) => this.#inFlight.get(id) ?? 0,
          policy: this.routePolicy
        });
      }
      /** 探活所有 driver，供调用方提前判断可用性。 */
      async probeDrivers() {
        const out = [];
        for (const driver of this.drivers) {
          try {
            const h = await driver.health();
            this.#healthCache.set(driver.id, h);
            out.push({ id: driver.id, kind: driver.kind, cost: driver.cost, ...h });
          } catch (error) {
            const h = { ok: false, detail: error.message };
            this.#healthCache.set(driver.id, h);
            out.push({ id: driver.id, kind: driver.kind, cost: driver.cost, ...h });
          }
        }
        return out;
      }
      #healthCache = /* @__PURE__ */ new Map();
      /** 累计派单数，用于公平性（避免全压在同一个成员身上）。 */
      #load = /* @__PURE__ */ new Map();
      /** 当前在执行数，用于并发上限。 */
      #inFlight = /* @__PURE__ */ new Map();
      /** 每个会话一个 ApprovalStore，避免重复读盘。 */
      #approvalStores = /* @__PURE__ */ new Map();
      // ---------------------------------------------------------------- 落盘
      #approvalStore(session) {
        if (!this.#approvalStores.has(session.dir)) {
          this.#approvalStores.set(session.dir, new ApprovalStore(session.dir));
        }
        return this.#approvalStores.get(session.dir);
      }
      #writeSummary(session, { objective, discussion, results }) {
        const summaryPath = join6(session.dir, "summary.md");
        const summary = renderSummary({ objective, discussion, results, session });
        writeFileSync4(summaryPath, summary, "utf8");
        return summaryPath;
      }
      #createSession(label) {
        const id = `${(/* @__PURE__ */ new Date()).toISOString().replace(/[-:T]/g, "").slice(0, 14)}-${(label ?? "collab").slice(0, 20)}`;
        const dir = join6(this.sessionsRoot, id);
        mkdirSync5(join6(dir, "artifacts"), { recursive: true });
        return { id, dir, startedAt: (/* @__PURE__ */ new Date()).toISOString() };
      }
      #ledger(session, entry) {
        const line = JSON.stringify({ at: (/* @__PURE__ */ new Date()).toISOString(), ...entry });
        appendFileSync2(join6(session.dir, "ledger.jsonl"), line + "\n", "utf8");
      }
    };
  }
});

// src/panel/server.mjs
import { createReadStream, existsSync as existsSync8, readFileSync as readFileSync6, readdirSync, statSync as statSync5 } from "node:fs";
import { createServer } from "node:http";
import { extname, join as join7, resolve as resolve2, sep } from "node:path";
import { fileURLToPath as fileURLToPath4 } from "node:url";
function resolveSessionDir(sessionsRoot, id) {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    const err = new Error(`\u975E\u6CD5\u4F1A\u8BDD id\uFF1A${id}`);
    err.status = 400;
    err.code = "bad-session-id";
    throw err;
  }
  const root = resolve2(sessionsRoot);
  const dir = resolve2(root, id);
  if (dir !== root && !dir.startsWith(root + sep)) {
    const err = new Error(`\u4F1A\u8BDD\u76EE\u5F55\u8D8A\u754C\uFF1A${id}`);
    err.status = 400;
    err.code = "path-escape";
    throw err;
  }
  if (!existsSync8(dir) || !statSync5(dir).isDirectory()) {
    const err = new Error(`\u4F1A\u8BDD\u4E0D\u5B58\u5728\uFF1A${id}`);
    err.status = 404;
    err.code = "not-found";
    throw err;
  }
  return dir;
}
function readJsonSafe(path, fallback = null) {
  if (!existsSync8(path)) return fallback;
  try {
    return JSON.parse(readFileSync6(path, "utf8"));
  } catch {
    return fallback;
  }
}
function readLedgerTail(dir, limit = 80) {
  const path = join7(dir, "ledger.jsonl");
  if (!existsSync8(path)) return [];
  const text = readFileSync6(path, "utf8");
  const lines = text.split("\n").filter(Boolean);
  return lines.slice(-limit).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return { step: "unparsable", raw: line.slice(0, 200) };
    }
  });
}
function summarizeSession(dir) {
  const meta = readJsonSafe(join7(dir, "meta.json")) ?? {};
  const results = readJsonSafe(join7(dir, "results.json")) ?? [];
  const approvals = readJsonSafe(join7(dir, "approvals.json")) ?? [];
  const counts = {
    total: results.length,
    accepted: results.filter((r) => r.accepted).length,
    pending: results.filter((r) => r.status === TASK_STATUS.PENDING).length,
    failed: results.filter((r) => !r.accepted && r.status !== TASK_STATUS.PENDING).length
  };
  const pending = approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING);
  return {
    id: dir.split(/[\\/]/).pop(),
    dir,
    objective: meta.objective ?? null,
    templateId: meta.templateId ?? null,
    startedAt: meta.startedAt ?? null,
    discussion: meta.discussion ?? null,
    counts,
    pendingApprovals: pending.length,
    hasSummary: existsSync8(join7(dir, "summary.md")),
    // 有产物但没 results.json 说明还在跑（或中断），前端据此显示「运行中/未完成」
    running: results.length === 0
  };
}
function listSessions(sessionsRoot) {
  if (!existsSync8(sessionsRoot)) return [];
  return readdirSync(sessionsRoot, { withFileTypes: true }).filter((d) => d.isDirectory() && ID_PATTERN.test(d.name)).map((d) => join7(sessionsRoot, d.name)).map(summarizeSession).sort((a, b) => String(b.startedAt ?? "").localeCompare(String(a.startedAt ?? "")));
}
function listPendingApprovals(sessionsRoot) {
  const out = [];
  for (const s of listSessions(sessionsRoot)) {
    const store = new ApprovalStore(s.dir);
    for (const a of store.pending()) {
      out.push({
        sessionId: s.id,
        sessionDir: s.dir,
        objective: s.objective,
        ...a
      });
    }
  }
  return out.sort((a, b) => String(a.requestedAt ?? "").localeCompare(String(b.requestedAt ?? "")));
}
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body)
  });
  res.end(body);
}
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) {
      const err = new Error("\u8BF7\u6C42\u4F53\u8FC7\u5927");
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const err = new Error("\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON");
    err.status = 400;
    throw err;
  }
}
function createPanelServer(opts) {
  const { controller, sessionsRoot } = opts;
  const log = opts.log ?? (() => {
  });
  const locks = /* @__PURE__ */ new Map();
  function withLock(key, fn) {
    const prev = locks.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    locks.set(key, next.catch(() => {
    }));
    return next;
  }
  async function handleApi(req, res, url) {
    const { pathname } = url;
    const q = url.searchParams;
    if (req.method === "GET" && pathname === "/api/health") {
      return sendJson(res, 200, { ok: true, sessionsRoot, at: (/* @__PURE__ */ new Date()).toISOString() });
    }
    if (req.method === "GET" && pathname === "/api/sessions") {
      return sendJson(res, 200, { sessions: listSessions(sessionsRoot) });
    }
    if (req.method === "GET" && pathname === "/api/approvals") {
      return sendJson(res, 200, { pending: listPendingApprovals(sessionsRoot) });
    }
    if (req.method === "GET" && pathname === "/api/drivers") {
      const probes = await controller.probeDrivers();
      return sendJson(res, 200, { drivers: probes });
    }
    if (req.method === "GET" && pathname === "/api/session") {
      const dir = resolveSessionDir(sessionsRoot, q.get("id"));
      const meta = readJsonSafe(join7(dir, "meta.json")) ?? {};
      const store = new ApprovalStore(dir);
      const approvals = store.list();
      return sendJson(res, 200, {
        ...summarizeSession(dir),
        meta,
        tasks: readJsonSafe(join7(dir, "tasks.json")) ?? [],
        results: readJsonSafe(join7(dir, "results.json")) ?? [],
        approvals,
        pending: approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING),
        ledger: readLedgerTail(dir, Number(q.get("tail") ?? 80)),
        summary: readTextSafe(join7(dir, "summary.md")),
        plan: readTextSafe(join7(dir, "plan.md"))
      });
    }
    if (req.method === "GET" && pathname === "/api/route") {
      const dir = resolveSessionDir(sessionsRoot, q.get("id"));
      const taskId = q.get("taskId");
      const tasks = readJsonSafe(join7(dir, "tasks.json")) ?? [];
      const raw = tasks.find((t) => t.taskId === taskId);
      if (!raw) return sendJson(res, 404, { error: `\u4F1A\u8BDD\u91CC\u6CA1\u6709\u4EFB\u52A1 ${taskId}` });
      const task = normalizeTask(raw, { workspaceRoot: dir, strictAbsolute: true });
      const decision = controller.previewRoute(task);
      return sendJson(res, 200, {
        taskId,
        picked: decision.picked ? {
          driverId: decision.picked.driver.id,
          score: decision.picked.score,
          fit: decision.picked.fit,
          availability: decision.picked.availability,
          cost: decision.picked.cost,
          healthOk: decision.picked.health?.ok ?? null,
          healthDetail: decision.picked.health?.detail ?? null
        } : null,
        ranked: decision.ranked,
        rejected: decision.rejected
      });
    }
    if (req.method === "POST" && pathname === "/api/decide") {
      const body = await readBody(req);
      const dir = resolveSessionDir(sessionsRoot, body.sessionId);
      const taskIds = Array.isArray(body.taskIds) ? body.taskIds.filter((t) => typeof t === "string") : [];
      const decision = body.decision === "reject" ? "reject" : "approve";
      if (!taskIds.length) return sendJson(res, 400, { error: "\u9700\u8981\u81F3\u5C11\u4E00\u4E2A taskId" });
      if (body.resume === false) {
        const store = new ApprovalStore(dir);
        const tasks = readJsonSafe(join7(dir, "tasks.json")) ?? [];
        const applied = [];
        for (const taskId of taskIds) {
          const task = tasks.find((t) => t.taskId === taskId);
          applied.push(store.decide(taskId, {
            decision,
            note: body.note ?? null,
            decidedBy: body.decidedBy ?? "panel",
            task
          }));
        }
        log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "decide-only", dir, taskIds, decision });
        return sendJson(res, 200, { ok: true, resumed: false, applied });
      }
      const result = await withLock(dir, () => controller.resume({
        sessionDir: dir,
        decisions: taskIds.map((taskId) => ({
          taskId,
          decision,
          decidedBy: body.decidedBy ?? "panel",
          note: body.note ?? null
        }))
      }));
      log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "decide+resume", dir, taskIds, decision });
      return sendJson(res, 200, {
        ok: result.ok,
        resumed: true,
        session: { id: result.session.id, dir: result.session.dir },
        results: (result.results ?? []).map((r) => ({
          taskId: r.task.taskId,
          title: r.task.title,
          status: r.status,
          accepted: r.accepted,
          reason: r.reason,
          driverId: r.driverId ?? null,
          routing: r.routing ?? null
        })),
        pendingApprovals: result.pendingApprovals?.length ?? 0,
        summaryPath: result.summaryPath
      });
    }
    return sendJson(res, 404, { error: `\u672A\u77E5\u63A5\u53E3 ${req.method} ${pathname}` });
  }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
      return await serveStatic(req, res, url);
    } catch (error) {
      const status = error.status ?? 500;
      if (status >= 500) log({ at: (/* @__PURE__ */ new Date()).toISOString(), error: error.message, path: url.pathname });
      return sendJson(res, status, { error: error.message, code: error.code ?? null });
    }
  });
  async function serveStatic(req, res, url) {
    const name = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
    if (!/^[\w.-]+$/.test(name)) {
      return sendJson(res, 400, { error: "\u975E\u6CD5\u8DEF\u5F84" });
    }
    const file = join7(HERE, name);
    const type = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" }[extname(name)] ?? "application/octet-stream";
    if (!file.startsWith(resolve2(HERE)) || !existsSync8(file) || !statSync5(file).isFile()) {
      const emb = embeddedAsset(`panel/${name}`);
      if (emb == null) return sendJson(res, 404, { error: `\u672A\u627E\u5230 ${name}` });
      res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
      return res.end(emb);
    }
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    createReadStream(file).pipe(res);
  }
  return {
    server,
    sessionsRoot,
    /** @param {number} [port] 0 表示随机端口（测试用） */
    listen(port = 7788, host = "127.0.0.1") {
      return new Promise((ok, fail) => {
        server.once("error", fail);
        server.listen(port, host, () => {
          server.removeListener("error", fail);
          const { port: actual } = server.address();
          ok({ port: actual, url: `http://${host}:${actual}` });
        });
      });
    },
    close() {
      return new Promise((ok) => server.close(() => ok()));
    }
  };
}
function readTextSafe(path) {
  if (!existsSync8(path)) return "";
  try {
    return readFileSync6(path, "utf8");
  } catch {
    return "";
  }
}
var HERE, ID_PATTERN, MAX_BODY;
var init_server = __esm({
  "src/panel/server.mjs"() {
    init_task();
    init_approvals();
    init_task();
    init_assets();
    HERE = fileURLToPath4(new URL(".", import.meta.url));
    ID_PATTERN = /^[0-9A-Za-z_-]{1,80}$/;
    MAX_BODY = 1024 * 1024;
  }
});

// src/configSchema.mjs
function keyLocations(raw) {
  const loc = /* @__PURE__ */ new Map();
  const stack = [];
  let i = 0;
  let line = 1;
  const top = () => stack[stack.length - 1];
  const childPath = (c) => c.kind === "obj" ? c.path ? `${c.path}.${c.pendingKey}` : c.pendingKey : `${c.path}[${c.idx}]`;
  while (i < raw.length) {
    const c = raw[i];
    if (c === "\n") {
      line++;
      i++;
      continue;
    }
    if (c === '"') {
      const startLine = line;
      let j = i + 1;
      let out = "";
      while (j < raw.length) {
        const ch = raw[j];
        if (ch === "\\") {
          out += raw[j + 1] ?? "";
          j += 2;
          continue;
        }
        if (ch === '"') break;
        if (ch === "\n") line++;
        out += ch;
        j++;
      }
      let k = j + 1;
      while (k < raw.length && /\s/.test(raw[k])) {
        if (raw[k] === "\n") line++;
        k++;
      }
      const t = top();
      if (raw[k] === ":" && t && t.kind === "obj") {
        const path = t.path ? `${t.path}.${out}` : out;
        if (!loc.has(path)) loc.set(path, startLine);
        t.pendingKey = out;
      }
      i = j + 1;
      continue;
    }
    if (c === "{" || c === "[") {
      const t = top();
      stack.push({ kind: c === "{" ? "obj" : "arr", path: t ? childPath(t) : "", idx: 0, pendingKey: null });
      if (t && t.kind === "obj") t.pendingKey = null;
      i++;
      continue;
    }
    if (c === "}" || c === "]") {
      stack.pop();
      i++;
      continue;
    }
    if (c === ",") {
      const t = top();
      if (t && t.kind === "arr") t.idx++;
      i++;
      continue;
    }
    i++;
  }
  return loc;
}
function validateConfig(raw, rawText = "") {
  const loc = rawText ? keyLocations(rawText) : /* @__PURE__ */ new Map();
  const errors = [];
  const walk = (node, schema, path) => {
    if (!schema || schema._free) return;
    if (Array.isArray(node)) {
      if (schema._arr) node.forEach((el, i) => walk(el, schema._arr, `${path}[${i}]`));
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const key of Object.keys(node)) {
      const p = path ? `${path}.${key}` : key;
      if (!schema._keys.includes(key)) {
        errors.push({ path: p, line: loc.get(p) ?? null, message: "\u672A\u77E5\u952E" });
        continue;
      }
      walk(node[key], schema[key], p);
    }
  };
  walk(raw, SCHEMA, "");
  return errors;
}
function formatConfigErrors(errors) {
  return errors.map((e) => `  \u884C ${e.line ?? "?"}: \u672A\u77E5\u952E ${e.path}`).join("\n");
}
var DRIVER_KEYS, SCHEMA;
var init_configSchema = __esm({
  "src/configSchema.mjs"() {
    DRIVER_KEYS = [
      "$comment",
      "id",
      "kind",
      "enabled",
      "cost",
      "capabilities",
      "permissionLevel",
      "latencyMs",
      "faultMode",
      "persona",
      // mock
      "selectorsPath",
      "autoGrantPermission",
      "endpoint",
      // doubao / workbuddy-ui
      "cliPath",
      "nodePath",
      "permissionMode",
      "model",
      "extraArgs",
      "timeoutMs",
      "healthTtlMs",
      "probePrompt",
      "env"
      // workbuddy-cli
    ];
    SCHEMA = {
      _keys: ["$comment", "version", "sessionsRoot", "routePolicy", "panel", "notify", "drivers"],
      routePolicy: {
        _keys: ["$comment", "maxConcurrent", "weights"],
        weights: { _keys: ["fit", "availability", "cost"] }
      },
      panel: { _keys: ["$comment", "port", "host", "enabled"] },
      notify: {
        _keys: ["$comment", "channels"],
        channels: { _arr: { _keys: ["$comment", "type", "enabled", "path", "mentionOnApproval", "timeoutMs"] } }
      },
      drivers: {
        _arr: {
          _keys: DRIVER_KEYS,
          capabilities: { _free: true },
          env: { _free: true }
        }
      }
    };
  }
});

// src/cli.mjs
var cli_exports = {};
import { existsSync as existsSync9, readFileSync as readFileSync7 } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { dirname as dirname6, join as join8, resolve as resolve3 } from "node:path";
import { fileURLToPath as fileURLToPath5 } from "node:url";
function loadConfig() {
  const candidates = [
    process.env.AGENT_COLLAB_CONFIG,
    join8(ROOT, "config", "collab.json"),
    join8(process.cwd(), "config", "collab.json")
  ].filter(Boolean);
  let rawText = null;
  let configDir = join8(ROOT, "config");
  let embedded = false;
  for (const p of candidates) {
    if (existsSync9(p)) {
      rawText = readFileSync7(p, "utf8");
      configDir = dirname6(resolve3(p));
      break;
    }
  }
  if (rawText == null) {
    rawText = embeddedAsset("config/collab.json");
    if (rawText == null) throw new Error(`\u627E\u4E0D\u5230\u914D\u7F6E\uFF1A${candidates.join(" / ")}\uFF0C\u4E14\u65E0\u5185\u5D4C\u9ED8\u8BA4`);
    configDir = ROOT;
    embedded = true;
  }
  const raw = JSON.parse(rawText);
  const errs = validateConfig(raw, rawText);
  if (errs.length) throw new Error(`\u914D\u7F6E schema \u6821\u9A8C\u5931\u8D25\uFF1A
${formatConfigErrors(errs)}`);
  return {
    ...raw,
    sessionsRoot: process.env.AGENT_COLLAB_SESSIONS ?? resolve3(configDir, raw.sessionsRoot ?? (embedded ? "./sessions" : "../sessions")),
    panel: { port: 7788, host: "127.0.0.1", ...raw.panel ?? {} }
  };
}
function buildController(config, { verbose = true } = {}) {
  const { drivers, skipped } = createDrivers(config.drivers);
  if (skipped.length && verbose) {
    console.log("\u5DF2\u8DF3\u8FC7\u6210\u5458\uFF1A");
    for (const s of skipped) console.log(`  - ${s.id}\uFF1A${s.reason}`);
  }
  const outbox = join8(config.sessionsRoot, "outbox.jsonl");
  const panelUrl = config.panel?.enabled === false ? null : `http://${config.panel.host}:${config.panel.port}`;
  const channels = (config.notify?.channels ?? [{ type: "json" }]).filter((c) => c.enabled !== false).map((c) => c.type === "json" ? { ...c, path: outbox } : c);
  const notifier = new Notifier({ channels, outboxPath: outbox, panelUrl });
  const controller = new CollabController({
    drivers,
    sessionsRoot: config.sessionsRoot,
    notifier,
    routePolicy: config.routePolicy,
    onEvent: verbose ? (evt) => {
      if (evt.type === "discussion.done") console.log(`  \u8BA8\u8BBA\u5B8C\u6210\uFF1A${evt.rounds} \u8F6E`);
      if (evt.type === "task.assigned") console.log(`  \u6D3E\u5355 \u2192 ${evt.driver}\uFF08${evt.taskId}\uFF0C\u5F97\u5206 ${evt.score}\uFF09`);
      if (evt.type === "task.verified") console.log(`  \u9A8C\u6536 ${evt.ok ? "\u901A\u8FC7" : "\u4E0D\u901A\u8FC7"}\uFF08${evt.taskId}\uFF09`);
      if (evt.type === "task.failed") console.log(`  \u6267\u884C\u5931\u8D25\uFF08${evt.taskId}\uFF09`);
      if (evt.type === "task.pending") console.log(`  \u5F85\u6279\u51C6\uFF08${evt.taskId}\uFF0C${evt.approvalId}\uFF09`);
      if (evt.type === "task.rejected") console.log(`  \u4EBA\u5DE5\u62D2\u7EDD\uFF08${evt.taskId}\uFF09`);
    } : () => {
    }
  });
  return { controller, drivers, skipped, outbox };
}
function parseFlags(argv) {
  const flags2 = {};
  const rest2 = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      rest2.push(a);
      continue;
    }
    const body = a.slice(2);
    const eq = body.indexOf("=");
    if (eq >= 0) {
      flags2[body.slice(0, eq)] = body.slice(eq + 1);
      continue;
    }
    const next = argv[i + 1];
    if (next !== void 0 && !next.startsWith("--")) {
      flags2[body] = next;
      i++;
    } else {
      flags2[body] = true;
    }
  }
  return { flags: flags2, rest: rest2 };
}
async function cmdDrivers() {
  const config = loadConfig();
  const { controller, outbox, skipped } = buildController(config, { verbose: false });
  const probes = await controller.probeDrivers();
  console.log("\u6210\u5458\u63A2\u6D3B\uFF1A");
  for (const p of probes) {
    console.log(`  ${p.ok ? "\u2713" : "\u2717"} ${p.id}${p.kind === "mock" ? " [\u6A21\u62DF]" : ""}\uFF08${p.kind}\uFF0Ccost ${p.cost ?? 1}\uFF09\u2014 ${p.detail ?? ""}`);
  }
  if (!probes.length) console.log("  \uFF08\u914D\u7F6E\u91CC\u6CA1\u6709\u542F\u7528\u4EFB\u4F55\u6210\u5458\uFF09");
  if (skipped.length) {
    console.log("\n\u5DF2\u7981\u7528/\u8DF3\u8FC7\u7684\u6210\u5458\uFF1A");
    for (const s of skipped) console.log(`  - ${s.id}\uFF1A${s.reason}`);
  }
  console.log(`
\u4F1A\u8BDD\u76EE\u5F55\uFF1A${config.sessionsRoot}`);
  console.log(`\u901A\u77E5\u843D\u76D8\uFF1A${outbox}`);
}
async function cmdRoute() {
  const config = loadConfig();
  const { controller } = buildController(config, { verbose: false });
  await controller.probeDrivers();
  console.log("\n\u8DEF\u7531\u9884\u89C8\uFF08\u53EA\u6253\u5206\uFF0C\u4E0D\u6D3E\u5355\uFF09\uFF1A\n");
  for (const t of [...MOCK_TASKS, APPROVAL_TASK]) {
    const d = controller.previewRoute(t);
    console.log(`\u25B8 ${t.title}\uFF5C\u9700\u8981\uFF1A${normalizeRequirements(t.requiredCapabilities).map((r) => r.id).join("\u3001") || "\uFF08\u65E0\uFF09"}`);
    if (!d.picked) {
      console.log("  \u2717 \u65E0\u53EF\u63A5\u5355\u6210\u5458");
    } else {
      console.log(`  \u2192 ${d.picked.driver.id}\uFF08\u5F97\u5206 ${d.picked.score}\uFF09`);
    }
    for (const c of d.ranked) {
      console.log(`    ${c.driverId.padEnd(14)} score ${String(c.score).padEnd(7)} fit ${String(c.fit).padEnd(6)} avail ${String(c.availability).padEnd(6)} cost ${c.cost}`);
    }
    for (const r of d.rejected) {
      console.log(`    \u6DD8\u6C70 ${r.driverId.padEnd(11)} ${r.reason}`);
    }
    console.log("");
  }
}
async function cmdDiscuss(objective) {
  const config = loadConfig();
  const { controller } = buildController(config);
  const r = await controller.discuss({ objective, workspace: config.sessionsRoot });
  if (!r.ok) {
    console.error("\u8BA8\u8BBA\u5931\u8D25\uFF1A", r.error);
    process.exitCode = 1;
    return;
  }
  console.log(`
\u4F1A\u8BDD\uFF1A${r.sessionId}\uFF5C\u8F6E\u6B21\uFF1A${r.rounds}\uFF5C\u7EC8\u6B62\uFF1A${r.decision?.category ?? "-"}`);
  console.log("\n--- \u7EC8\u7A3F ---\n");
  console.log(r.plan?.slice(0, 2e3) || "(\u7A7A)");
}
async function cmdMock(argv) {
  const { flags: flags2 } = parseFlags(argv);
  const config = loadConfig();
  const { controller, outbox } = buildController(config);
  const skipDiscussion = Boolean(flags2["no-discussion"]);
  const tasks = flags2["with-approval"] ? [...MOCK_TASKS, APPROVAL_TASK] : [...MOCK_TASKS];
  console.log(`
=== mock \u5168\u94FE\u8DEF\uFF08${skipDiscussion ? "\u8DF3\u8FC7\u8BA8\u8BBA" : "\u542B\u8BA8\u8BBA"}${flags2["with-approval"] ? "\uFF0C\u542B\u6279\u51C6\u95F8\u95E8" : ""}\uFF09===
`);
  const result = await controller.run({
    objective: "\u8BC4\u4F30\u628A\u8BA8\u8BBA\u7ED3\u8BBA\u8F6C\u5316\u4E3A\u53EF\u6267\u884C\u4EFB\u52A1\u7684\u534F\u4F5C\u65B9\u6848",
    templateId: "tech-selection",
    maxRounds: 2,
    tasks,
    sessionLabel: "mock-demo",
    skipDiscussion
  });
  if (!result.ok && result.stage === "discussion") {
    console.error("\u5931\u8D25\uFF1A", result.error);
    process.exitCode = 1;
    return;
  }
  printResults(result);
  if (result.pendingApprovals?.length) {
    console.log(`
\u5F85\u6279\u51C6 ${result.pendingApprovals.length} \u6761\uFF1A`);
    for (const p of result.pendingApprovals) {
      console.log(`  \xB7 ${p.taskId}\uFF5C${p.title}\uFF5C${p.permissionNeeded}\uFF5C\u6307\u7EB9 ${p.fingerprint}`);
    }
    console.log(`
\u6279\u51C6\uFF1Anode src/cli.mjs approve ${result.session.dir} ${result.pendingApprovals.map((p) => p.taskId).join(" ")}`);
  }
  if (flags2.approve && result.pendingApprovals?.length) {
    console.log("\n=== \u81EA\u52A8\u6279\u51C6\u5E76\u7EED\u8DD1\uFF08\u6F14\u793A\u7528\uFF09===\n");
    const resumed = await controller.resume({
      sessionDir: result.session.dir,
      decisions: result.pendingApprovals.map((p) => ({
        taskId: p.taskId,
        decision: "approve",
        decidedBy: "cli-demo",
        note: "mock \u6F14\u793A\u81EA\u52A8\u6279\u51C6"
      }))
    });
    printResults(resumed);
  }
  console.log(`\u901A\u77E5\uFF1A${outbox}`);
}
async function cmdRun(argv) {
  const { flags: flags2, rest: rest2 } = parseFlags(argv);
  const tasksPath = rest2[0] ?? flags2.tasks;
  if (!tasksPath) {
    console.error("\u7528\u6CD5\uFF1Anode src/cli.mjs run <tasks.json> [--label \u540D] [--no-discussion] [--approve]");
    process.exitCode = 1;
    return;
  }
  let spec;
  try {
    spec = JSON.parse(readFileSync7(resolve3(tasksPath), "utf8"));
  } catch (error) {
    console.error(`\u8BFB\u53D6\u4EFB\u52A1\u6587\u4EF6\u5931\u8D25\uFF1A${error.message}`);
    process.exitCode = 1;
    return;
  }
  const tasks = Array.isArray(spec) ? spec : spec.tasks;
  if (!Array.isArray(tasks) || !tasks.length) {
    console.error("tasks.json \u5FC5\u987B\u662F\u4EFB\u52A1\u6570\u7EC4\uFF0C\u6216\u542B\u975E\u7A7A tasks \u6570\u7EC4\u7684\u5BF9\u8C61");
    process.exitCode = 1;
    return;
  }
  const config = loadConfig();
  const { controller, outbox } = buildController(config);
  const result = await controller.run({
    objective: (Array.isArray(spec) ? null : spec.objective) ?? "\u663E\u5F0F\u4EFB\u52A1\u6E05\u5355\u6D3E\u5355",
    templateId: Array.isArray(spec) ? void 0 : spec.templateId,
    maxRounds: Array.isArray(spec) ? void 0 : spec.maxRounds,
    tasks,
    sessionLabel: flags2.label ?? (Array.isArray(spec) ? null : spec.sessionLabel) ?? "run",
    skipDiscussion: flags2["no-discussion"] === true || !Array.isArray(spec) && spec.skipDiscussion === true,
    approveIrreversible: flags2.approve === true
  });
  if (!result.ok && result.stage === "discussion") {
    console.error("\u5931\u8D25\uFF1A", result.error);
    process.exitCode = 1;
    return;
  }
  printResults(result);
  console.log(`
\u8D26\u672C\uFF1A${join8(result.session.dir, "ledger.jsonl")}`);
  console.log(`\u603B\u7ED3\uFF1A${result.summaryPath}`);
  console.log(`\u901A\u77E5\uFF1A${outbox}`);
  if (result.pendingApprovals?.length) {
    console.log(`
\u5F85\u6279\u51C6 ${result.pendingApprovals.length} \u6761\uFF1A`);
    for (const p of result.pendingApprovals) console.log(`  \xB7 ${p.taskId}\uFF5C${p.title}\uFF5C${p.permissionNeeded}`);
    console.log(`
\u6279\u51C6\uFF1Anode src/cli.mjs approve ${result.session.dir} ${result.pendingApprovals.map((p) => p.taskId).join(" ")}`);
  }
  if (!result.ok) process.exitCode = 1;
}
function printResults(result) {
  console.log(`
=== \u7ED3\u679C ===`);
  console.log(`\u4F1A\u8BDD\u76EE\u5F55\uFF1A${result.session?.dir}`);
  console.log(`\u4EFB\u52A1\u6570\uFF1A${result.tasks?.length ?? 0}`);
  for (const r of result.results ?? []) {
    const score = r.routing?.score != null ? `\uFF0C\u8DEF\u7EBF\u5206 ${r.routing.score}` : "";
    console.log(`  ${r.accepted ? "\u2713" : "\u2717"} ${r.task.title} \u2192 ${r.status}\uFF08${r.reason}${score}\uFF09`);
    if (r.verification) {
      for (const c of r.verification.checks) {
        console.log(`      ${c.ok ? "\xB7" : "\xD7"} ${c.name}: ${c.detail}`);
      }
    }
  }
}
async function cmdApprovals(dir) {
  if (!dir) {
    console.error("\u7528\u6CD5\uFF1Anode src/cli.mjs approvals <\u4F1A\u8BDD\u76EE\u5F55>");
    process.exitCode = 1;
    return;
  }
  const store = new ApprovalStore(dir);
  const all = store.list();
  if (!all.length) {
    console.log("\u8BE5\u4F1A\u8BDD\u6CA1\u6709\u6279\u51C6\u8BB0\u5F55\uFF08\u53EF\u80FD\u6CA1\u6709\u4E0D\u53EF\u9006\u4EFB\u52A1\uFF09");
    return;
  }
  for (const a of all) {
    const decided = a.status === "pending" ? "" : `\uFF08${a.decidedBy ?? "\u672A\u77E5"}\uFF0C${a.decidedAt}${a.note ? `\uFF0C${a.note}` : ""}\uFF09`;
    console.log(`[${a.status}] ${a.taskId}\uFF5C${a.title}\uFF5C\u6743\u9650 ${a.permissionNeeded}${decided}`);
    console.log(`          \u6307\u7EB9 ${a.fingerprint}\uFF5C\u4EA7\u7269 ${a.outputPath}`);
  }
}
async function cmdResume(dir, flags2) {
  if (!dir) {
    console.error("\u7528\u6CD5\uFF1Anode src/cli.mjs resume <\u4F1A\u8BDD\u76EE\u5F55>");
    process.exitCode = 1;
    return;
  }
  const config = loadConfig();
  const { controller } = buildController(config);
  const resumed = await controller.resume({ sessionDir: dir, decisions: [] });
  printResults(resumed);
  if (resumed.pendingApprovals?.length) {
    console.log(`
\u4ECD\u6709 ${resumed.pendingApprovals.length} \u6761\u5F85\u6279\u51C6`);
  }
}
async function cmdDecide(dir, ids, decision, flags2) {
  if (!dir || !ids.length) {
    console.error(`\u7528\u6CD5\uFF1Anode src/cli.mjs ${decision} <\u4F1A\u8BDD\u76EE\u5F55> <taskId...> [--by \u540D\u5B57] [--note \u5907\u6CE8]`);
    process.exitCode = 1;
    return;
  }
  const config = loadConfig();
  const { controller } = buildController(config);
  const decidedBy = typeof flags2.by === "string" ? flags2.by : process.env.USERNAME ?? "human";
  const note = typeof flags2.note === "string" ? flags2.note : null;
  const resumed = await controller.resume({
    sessionDir: dir,
    decisions: ids.map((taskId) => ({ taskId, decision, decidedBy, note }))
  });
  printResults(resumed);
  if (resumed.pendingApprovals?.length) {
    console.log(`
\u4ECD\u6709 ${resumed.pendingApprovals.length} \u6761\u5F85\u6279\u51C6`);
  }
}
function probePort(port, host) {
  return new Promise((resolve4) => {
    const s = createNetServer();
    s.once("error", () => resolve4(false));
    s.listen(port, host, () => s.close(() => resolve4(true)));
  });
}
async function startPanel(config, port) {
  const base = Number(port) || config.panel.port;
  const host = config.panel.host;
  let actual = null;
  for (let i = 0; i < 10; i++) {
    if (await probePort(base + i, host)) {
      actual = base + i;
      break;
    }
  }
  if (!actual) throw new Error(`\u7AEF\u53E3 ${base} \u8D77\u8FDE\u7EED 10 \u4E2A\u90FD\u88AB\u5360\u7528\uFF0C\u8BF7\u7528 --port \u6307\u5B9A\u522B\u7684`);
  config.panel.port = actual;
  const { controller } = buildController(config, { verbose: false });
  const panel = createPanelServer({
    controller,
    sessionsRoot: config.sessionsRoot,
    log: (entry) => {
      if (entry.error) console.error(`[panel] ${entry.error}`);
    }
  });
  const info = await panel.listen(actual, host);
  if (actual !== base) console.log(`\u7AEF\u53E3 ${base} \u88AB\u5360\u7528\uFF0C\u9762\u677F\u6539\u7528 ${actual}`);
  return { panel, url: info.url, port: actual, controller };
}
function banner(url) {
  console.log(`
\u534F\u4F5C\u9762\u677F\uFF1A${url}`);
  console.log("  \u5F85\u5BA1\u6279\u961F\u5217 / \u8DEF\u7531\u9884\u89C8 / \u4E00\u952E\u6279\u51C6\u7EED\u8DD1\uFF0CCtrl+C \u9000\u51FA\n");
}
async function cmdPanel(flags2) {
  const config = loadConfig();
  const { url } = await startPanel(config, flags2.port);
  banner(url);
  await new Promise(() => {
  });
}
async function cmdDemo(argv) {
  const { flags: flags2 } = parseFlags(argv);
  const config = loadConfig();
  const skipDiscussion = Boolean(flags2["no-discussion"]);
  const withPanel = !flags2["no-panel"];
  console.log("\n=== \u5B8C\u6574\u6F14\u793A ===");
  console.log(`\u4F1A\u8BDD\u6839\u76EE\u5F55\uFF1A${config.sessionsRoot}
`);
  const panelInfo = withPanel ? await startPanel(config, flags2.port) : null;
  const controller = panelInfo ? panelInfo.controller : buildController(config, { verbose: false }).controller;
  controller.onEvent = (evt) => {
    if (evt.type === "discussion.done") console.log(`  \u8BA8\u8BBA\u5B8C\u6210\uFF1A${evt.rounds} \u8F6E`);
    if (evt.type === "task.assigned") console.log(`  \u6D3E\u5355 \u2192 ${evt.driver}\uFF08${evt.taskId}\uFF0C\u5F97\u5206 ${evt.score}\uFF09`);
    if (evt.type === "task.verified") console.log(`  \u9A8C\u6536 ${evt.ok ? "\u901A\u8FC7" : "\u4E0D\u901A\u8FC7"}\uFF08${evt.taskId}\uFF09`);
    if (evt.type === "task.pending") console.log(`  \u5F85\u6279\u51C6\uFF08${evt.taskId}\uFF09`);
  };
  const probes = await controller.probeDrivers();
  for (const p of probes) console.log(`  ${p.ok ? "\u2713" : "\u2717"} ${p.id}\uFF08${p.kind}\uFF09\uFF1A${p.detail ?? ""}`);
  console.log(`
--- \u8DD1\u4E00\u6B21\u534F\u4F5C\uFF08${skipDiscussion ? "\u8DF3\u8FC7\u8BA8\u8BBA" : "\u542B\u8BA8\u8BBA"}\uFF0C\u542B\u4E0D\u53EF\u9006\u4EFB\u52A1\uFF09---`);
  const result = await controller.run({
    objective: "\u8BC4\u4F30\u628A\u8BA8\u8BBA\u7ED3\u8BBA\u8F6C\u5316\u4E3A\u53EF\u6267\u884C\u4EFB\u52A1\u7684\u534F\u4F5C\u65B9\u6848",
    templateId: "tech-selection",
    maxRounds: 2,
    tasks: [...MOCK_TASKS, APPROVAL_TASK],
    sessionLabel: "demo",
    skipDiscussion
  });
  printResults(result);
  console.log(`
\u603B\u7ED3\uFF1A${result.summaryPath}`);
  if (result.pendingApprovals?.length) {
    console.log(`\u5F85\u6279\u51C6 ${result.pendingApprovals.length} \u6761 \u2014\u2014 \u9762\u677F\u91CC\u53EF\u4E00\u952E\u6279\u51C6\u7EED\u8DD1`);
  }
  if (panelInfo) {
    banner(`${panelInfo.url}/#session=${result.session.id}`);
    await new Promise(() => {
    });
  } else {
    console.log("\n\uFF08--no-panel\uFF1A\u4E0D\u8D77\u9762\u677F\uFF09");
  }
}
var HERE2, ROOT, MOCK_TASKS, APPROVAL_TASK, cmd, rest, flags, positional;
var init_cli = __esm({
  async "src/cli.mjs"() {
    init_factory();
    init_CollabController();
    init_approvals();
    init_router();
    init_channels();
    init_server();
    init_configSchema();
    init_assets();
    HERE2 = dirname6(fileURLToPath5(import.meta.url));
    ROOT = resolve3(HERE2, "..");
    MOCK_TASKS = [
      {
        title: "\u751F\u6210\u65B9\u6848\u8981\u70B9\u6E05\u5355",
        brief: "\u628A\u8BA8\u8BBA\u7EC8\u7A3F\u7684\u6838\u5FC3\u7ED3\u8BBA\u6574\u7406\u6210 5 \u6761\u4EE5\u5185\u7684\u8981\u70B9\u6E05\u5355\uFF0C\u4F9B\u4EBA\u5DE5\u590D\u6838\u3002",
        requiredCapabilities: ["file-write"],
        permissionNeeded: "write",
        acceptance: { minBytes: 120, mustContain: ["\u8981\u70B9"] }
      },
      {
        title: "\u751F\u6210\u98CE\u9669\u4E0E\u77ED\u677F\u5206\u6790",
        brief: "\u5217\u51FA\u672C\u65B9\u6848\u6700\u53EF\u80FD\u5931\u8D25\u7684\u4E09\u4E2A\u98CE\u9669\u70B9\u53CA\u5E94\u5BF9\u63AA\u65BD\u3002",
        requiredCapabilities: ["file-write"],
        permissionNeeded: "write",
        acceptance: { minBytes: 120, mustContain: ["\u98CE\u9669"] }
      }
    ];
    APPROVAL_TASK = {
      taskId: "task-archive",
      title: "\u5F52\u6863\u5E76\u6E05\u7406\u4E34\u65F6\u76EE\u5F55",
      brief: "\u628A D:/agent-collab-test \u4E0B\u7684\u4E2D\u95F4\u4EA7\u7269\u5F52\u6863\u5230 archive \u5B50\u76EE\u5F55\u5E76\u5220\u9664\u539F\u6587\u4EF6\u3002",
      requiredCapabilities: ["file-write"],
      permissionNeeded: "irreversible",
      acceptance: { minBytes: 40, mustContain: ["\u5F52\u6863"] }
    };
    [, , cmd, ...rest] = process.argv;
    ({ flags, rest: positional } = parseFlags(rest));
    switch (cmd) {
      case "drivers":
        await cmdDrivers();
        break;
      case "route":
        await cmdRoute();
        break;
      case "discuss":
        await cmdDiscuss(rest.join(" ") || "\u9A8C\u8BC1\u8BA8\u8BBA\u94FE\u8DEF");
        break;
      case "mock":
        await cmdMock(rest);
        break;
      case "run":
        await cmdRun(rest);
        break;
      case "approvals":
        await cmdApprovals(positional[0]);
        break;
      case "resume":
        await cmdResume(positional[0], flags);
        break;
      case "approve":
        await cmdDecide(positional[0], positional.slice(1), "approve", flags);
        break;
      case "reject":
        await cmdDecide(positional[0], positional.slice(1), "reject", flags);
        break;
      case "panel":
        await cmdPanel(flags);
        break;
      case "demo":
        await cmdDemo(rest);
        break;
      default:
        console.log(`\u7528\u6CD5\uFF1A
  node src/cli.mjs drivers                          \u63A2\u6D3B\u6210\u5458
  node src/cli.mjs route                            \u9884\u89C8\u8DEF\u7531\u6253\u5206\uFF08\u4E0D\u6D3E\u5355\uFF09
  node src/cli.mjs discuss "\u95EE\u9898"                    \u8DD1\u4E00\u573A\u8BA8\u8BBA
  node src/cli.mjs mock                             \u8DD1 mock \u5168\u94FE\u8DEF
  node src/cli.mjs run <tasks.json>                 \u6D3E\u81EA\u5DF1\u7684\u4EFB\u52A1\u6E05\u5355\uFF08--label / --no-discussion / --approve\uFF09
  node src/cli.mjs mock --no-discussion             \u8DF3\u8FC7\u8BA8\u8BBA\u53EA\u9A8C\u6D3E\u5355\u94FE\u8DEF
  node src/cli.mjs mock --with-approval             \u542B\u6279\u51C6\u95F8\u95E8\u6F14\u793A
  node src/cli.mjs mock --with-approval --approve   \u95F8\u95E8\u6F14\u793A\u540E\u81EA\u52A8\u6279\u51C6\u7EED\u8DD1
  node src/cli.mjs approvals <\u4F1A\u8BDD\u76EE\u5F55>              \u5217\u51FA\u6279\u51C6\u8BB0\u5F55
  node src/cli.mjs approve <\u4F1A\u8BDD\u76EE\u5F55> <taskId...>    \u6279\u51C6\u5E76\u7EED\u8DD1
  node src/cli.mjs reject  <\u4F1A\u8BDD\u76EE\u5F55> <taskId...>    \u62D2\u7EDD\u5E76\u8BB0\u5165\u7ED3\u679C
  node src/cli.mjs resume  <\u4F1A\u8BDD\u76EE\u5F55>                \u53EA\u6267\u884C\u5DF2\u6279\u51C6\u7684\u4EFB\u52A1
  node src/cli.mjs panel  [--port 7788]             \u542F\u52A8\u534F\u4F5C\u9762\u677F
  node src/cli.mjs demo   [--port 7788]             \u5B8C\u6574\u6F14\u793A\uFF08\u8DD1\u94FE\u8DEF + \u5F00\u9762\u677F\uFF09`);
        break;
    }
  }
});

// single-entry.mjs
globalThis.__COLLAB_ASSETS__ = { "config/collab.json": '{\r\n  "$comment": "agent-collab \u8FD0\u884C\u914D\u7F6E\u3002sessionsRoot \u76F8\u5BF9\u672C\u6587\u4EF6\u89E3\u6790\uFF0C\u4FDD\u8BC1\u81EA\u5305\u542B\u3002drivers \u91CC\u6BCF\u4E2A\u6761\u76EE\u5BF9\u5E94\u4E00\u4E2A\u6267\u884C\u6210\u5458\uFF1Acapabilities \u4E3A {\u80FD\u529B: \u7B49\u7EA70..1}\uFF0Ccost \u4E3A\u76F8\u5BF9\u6210\u672C\u6307\u6570\uFF08\u8D8A\u5C0F\u8D8A\u4FBF\u5B9C\uFF09\u3002",\r\n  "version": 2,\r\n  "sessionsRoot": "../sessions",\r\n  "routePolicy": {\r\n    "maxConcurrent": 1,\r\n    "weights": { "fit": 0.6, "availability": 0.25, "cost": 0.15 }\r\n  },\r\n  "panel": {\r\n    "port": 7788,\r\n    "host": "127.0.0.1",\r\n    "$comment": "\u53EA\u76D1\u542C\u56DE\u73AF\u5730\u5740\uFF1A\u9762\u677F\u80FD\u6279\u51C6\u4E0D\u53EF\u9006\u52A8\u4F5C\uFF0C\u4E0D\u8BE5\u66B4\u9732\u5230\u5C40\u57DF\u7F51\u3002\u7AEF\u53E3\u5360\u7528\u4F1A\u81EA\u52A8\u987A\u5EF6\u3002"\r\n  },\r\n  "notify": {\r\n    "channels": [\r\n      { "type": "json" },\r\n      { "type": "console" },\r\n      {\r\n        "type": "wecom",\r\n        "enabled": false,\r\n        "$comment": "\u542F\u7528\u524D\u628A enabled \u6539 true\uFF0C\u5E76\u8BBE WECOM_WEBHOOK_URL\uFF1BmentionOnApproval \u586B\u4F01\u4E1A\u5FAE\u4FE1 userid\uFF0C\u6536\u5230\u5F85\u6279\u51C6\u901A\u77E5\u65F6 @ \u5230\u4EBA\u3002",\r\n        "mentionOnApproval": [],\r\n        "timeoutMs": 8000\r\n      }\r\n    ]\r\n  },\r\n  "drivers": [\r\n    {\r\n      "id": "mock-planner",\r\n      "kind": "mock",\r\n      "latencyMs": 200,\r\n      "persona": "\u89C4\u5212\u578B\u6210\u5458",\r\n      "cost": 1,\r\n      "capabilities": { "text": 0.9, "file-write": 0.8, "planning": 0.95 }\r\n    },\r\n    {\r\n      "id": "mock-writer",\r\n      "kind": "mock",\r\n      "latencyMs": 400,\r\n      "persona": "\u5199\u4F5C\u578B\u6210\u5458",\r\n      "cost": 1.2,\r\n      "capabilities": { "text": 0.95, "file-write": 0.95, "writing": 0.95 }\r\n    },\r\n    {\r\n      "id": "doubao",\r\n      "kind": "doubao",\r\n      "enabled": true,\r\n      "cost": 3,\r\n      "autoGrantPermission": true,\r\n      "capabilities": { "file-write": 0.9, "local-exec": 0.9, "gui-control": 0.85 },\r\n      "$comment": "\u771F\u8DD1\u524D\u628A enabled \u6539\u4E3A true\uFF1B\u9700\u8C46\u5305\u4EE5 --remote-debugging-port=9222 \u542F\u52A8\u4E14\u5904\u4E8E\u5DE5\u4F5C\u6A21\u5F0F\u3002cost \u9AD8\u662F\u56E0\u4E3A\u5B83\u5360\u7528\u771F\u4EBA\u684C\u9762\u3002"\r\n    },\r\n    {\r\n      "id": "workbuddy",\r\n      "kind": "workbuddy-cli",\r\n      "enabled": false,\r\n      "cost": 2,\r\n      "permissionMode": "acceptEdits",\r\n      "timeoutMs": 1200000,\r\n      "capabilities": { "file-write": 0.95, "local-exec": 0.9, "doc-gen": 0.92, "analysis": 0.9 },\r\n      "$comment": "\u975E\u4EA4\u4E92\u8DEF\u7EBF\uFF1A\u5185\u7F6E codebuddy CLI\uFF08-p + JSON \u8F93\u51FA + --add-dir \u9650\u5B9A\u53EF\u5199\u76EE\u5F55\uFF09\u3002\u8BE5\u5B89\u88C5\u5305\u53EA\u6709 lite \u6784\u5EFA\u3001\u6CA1\u6709\u4EA4\u4E92\u754C\u9762\uFF0C\u56E0\u6B64\u51ED\u636E\u5FC5\u987B\u5916\u90E8\u63D0\u4F9B\uFF1Anpm run wb:set-token \u5199\u5165 .credentials/codebuddy-token\uFF08\u9700\u540C\u65F6\u5E26 CODEBUDDY_INTERNET_ENVIRONMENT=internal\uFF0C\u5426\u5219\u4E2D\u56FD\u7248\u4F1A\u8BA4\u8BC1\u5931\u8D25\uFF09\u3002\u672A\u914D\u51ED\u636E\u65F6\u9759\u6001\u5224\u5931\u8D25\u3001\u4E0D\u542F\u5B50\u8FDB\u7A0B\u3001\u8DEF\u7531\u81EA\u52A8\u8DF3\u8FC7\u3002\u8BCA\u65AD\uFF1Anpm run wb:diagnose\u3002"\r\n    },\r\n    {\r\n      "id": "workbuddy-ui",\r\n      "kind": "workbuddy",\r\n      "enabled": true,\r\n      "cost": 3,\r\n      "capabilities": { "file-write": 0.95, "local-exec": 0.95, "doc-gen": 0.9, "gui-control": 0.8 },\r\n      "$comment": "\u5DF2\u63A5\u901A\uFF082026-12-04 14:36 \u771F\u673A\u9A8C\u8BC1\u901A\u8FC7\uFF09\u3002\u524D\u7F6E\uFF1AWorkBuddy \u4EE5 --remote-debugging-port=9223 \u542F\u52A8\uFF08\u53CC\u51FB wb-restart-with-cdp.cmd\uFF0C\u6BCF\u6B21\u91CD\u542F\u5E94\u7528\u540E\u90FD\u8981\u91CD\u8DD1\uFF09\uFF0C\u9009\u62E9\u5668\u5DF2 calibrated\u3002\u786C\u7EA6\u675F\uFF1A\u5E94\u7528\u53EA\u6709 1 \u4E2A renderer \u9875\u9762\uFF0Cdriver \u4E0E\u7528\u6237\u5171\u4EAB\u540C\u4E00\u89C6\u56FE\u2014\u2014\u6D3E\u5355\u671F\u95F4\u4E0D\u5F97\u5207\u6362\u4F1A\u8BDD\uFF0C\u5426\u5219 readResult \u4F1A\u8BFB\u5230\u522B\u7684\u4F1A\u8BDD\u3002\u6539\u7248\u540E\u91CD\u8DD1 scripts/probe-ui.mjs \u91CD\u65B0\u6821\u51C6\u3002"\r\n    }\r\n  ]\r\n}\r\n', "doubao-selectors.json": '{\n  "$comment": "\u8C46\u5305\u5BA2\u6237\u7AEF CDP \u9009\u62E9\u5668\u4E0E\u7B49\u5F85\u53C2\u6570\u3002P0 \u5B9E\u6D4B\uFF082026-12-04\uFF09\u786E\u8BA4\u7684\u7A33\u5B9A\u951A\u70B9\uFF0CUI \u6539\u7248\u65F6\u53EA\u6539\u8FD9\u91CC\uFF0C\u4E0D\u6539 driver \u4EE3\u7801\u3002",\n  "version": 1,\n  "endpoint": "http://127.0.0.1:9222",\n  "target": {\n    "type": "page",\n    "urlIncludes": ["doubao-chat/chat"]\n  },\n  "chat": {\n    "inputSelector": ".ProseMirror",\n    "sendButton": { "ariaLabel": "\u53D1\u9001" },\n    "workingMarkers": ["\u6B63\u5728\u5DE5\u4F5C\u4E2D", "\u751F\u6210\u4E2D", "\u6267\u884C\u4E2D", "\u6B63\u5728\u6267\u884C"],\n    "doneMarkers": ["\u5171\u7528\u65F6", "\u5DF2\u5B8C\u6210", "\u8017\u65F6"],\n    "envButton": { "text": "\u672C\u5730\u7535\u8111", "testId": "chat_input_action_mode" },\n    "permissionButton": { "ariaLabel": "\u5168\u90E8\u5141\u8BB8", "text": "\u5168\u90E8\u5141\u8BB8" },\n    "newTaskButton": { "text": "\u65B0\u5DE5\u4F5C\u4EFB\u52A1" },\n    "workTab": { "text": "\u5DE5\u4F5C" }\n  },\n  "timing": {\n    "afterClickMs": 1200,\n    "afterInsertMs": 400,\n    "afterSendMs": 2000,\n    "pollIntervalMs": 3000,\n    "hardTimeoutMs": 600000\n  }\n}\n', "workbuddy-selectors.json": '{\n  "_status": "calibrated",\n  "_calibratedAt": "2026-12-04T14:26:00+08:00",\n  "_target": "WorkBuddy 5.11.3 / Electron 37.10.3 / Chrome 138\uFF08\u5B9E\u6D4B\u4E8E 127.0.0.1:9223\uFF09",\n  "_howCalibrated": [\n    "\u542F\u52A8\uFF1A\u53CC\u51FB wb-restart-with-cdp.cmd\uFF08\u5148\u6740\u8FDB\u7A0B\u518D\u5E26 --remote-debugging-port=9223 \u91CD\u542F\uFF0C\u5E76\u81EA\u68C0\u7AEF\u53E3\uFF09",\n    "\u63A2\u6D4B\uFF1Anode scripts/probe-ui.mjs --port 9223 --shot probe-workbuddy.png",\n    "\u590D\u6838\uFF1Anode scripts/_inspect.mjs\uFF08\u8F93\u5165\u6846\u5019\u9009\u3001\u8F93\u5165\u533A\u6309\u94AE\u3001\u9875\u811A\u6807\u8BB0\u4E00\u6B21\u6027\u5217\u51FA\uFF09"\n  ],\n  "_evidence": {\n    "composer": "\u9996\u9875\u4E0E\u4F1A\u8BDD\u9875\u5171\u7528\u540C\u4E00\u4E2A\u53EF\u7F16\u8F91\u5143\u7D20 div[contenteditable=true]\uFF08class _editable_1cxd2_1\uFF09\uFF0C\u6574\u9875\u53EA\u6709 1 \u4E2A\u3002\u9996\u9875\u6CA1\u6709\u4EFB\u4F55 data-testid \u951A\u70B9\uFF08\u6574\u9875\u4EC5 titlebar-row\uFF09\uFF0C\u6240\u4EE5\u9009\u62E9\u5668\u4E0D\u80FD\u4F9D\u8D56 conversation-input",\n    "sendButton": "\u7A7A\u8F93\u5165\u65F6\u8F93\u5165\u533A\u6CA1\u6709\u53D1\u9001\u6309\u94AE\uFF0856x32 \u90A3\u4E2A\u662F\u8FDE\u63A5\u5668 chip\uFF09\uFF0C\u56E0\u6B64\u4EE5 Enter \u63D0\u4EA4\u4E3A\u4E3B\u3001\u6309\u94AE\u4E3A\u515C\u5E95",\n    "newTask": "\u4FA7\u680F\u300C\u65B0\u5EFA\u4EFB\u52A1\u300D\u6309\u94AE\uFF0C\u6587\u5B57\u7CBE\u786E\u5339\u914D\uFF1B\u70B9\u51FB\u540E\u89C6\u56FE\u5207\u5230\u9996\u9875\uFF08\u6807\u9898 WorkBuddy, \u6211\u5E2E\u4F60\uFF09",\n    "stop": "\u8FD0\u884C\u4E2D\u51FA\u73B0 aria-label=\u505C\u6B62 \u7684 32x32 \u6309\u94AE",\n    "markers": "\u8FD0\u884C\u4E2D\u9875\u811A text=\u6B63\u5728\u6267\u884C\u547D\u4EE4/\u5DF2\u6D88\u8017\uFF1B\u7ED3\u675F\u540E\u53D8\u4E3A \u5171\u6D88\u8017\uFF08conversation-finished-footer\uFF09\u3002\u6CE8\u610F\u4E24\u4E2A\u9875\u811A\u4F1A\u540C\u65F6\u5B58\u5728\u4E8E DOM\uFF0C\u5224\u5B9A\u65F6 done \u9700\u538B\u8FC7 working"\n  },\n  "endpoint": "http://127.0.0.1:9223",\n  "target": {\n    "type": "page",\n    "urlIncludes": ["renderer/index"]\n  },\n  "ui": {\n    "composer": "div[contenteditable=\\"true\\"]",\n    "sendKey": "Enter",\n    "sendButton": { "ariaLabel": "\u53D1\u9001" },\n    "newTaskButton": { "text": "\u65B0\u5EFA\u4EFB\u52A1" },\n    "stopButton": { "ariaLabel": "\u505C\u6B62" },\n    "alwaysNewTask": true\n  },\n  "markers": {\n    "working": ["\u6B63\u5728\u6267\u884C\u547D\u4EE4", "\u601D\u8003\u4E2D", "\u6B63\u5728\u6267\u884C", "\u6B63\u5728\u751F\u6210"],\n    "done": ["\u5171\u6D88\u8017"]\n  },\n  "timing": {\n    "afterClickMs": 800,\n    "afterInsertMs": 500,\n    "afterSendMs": 2500,\n    "pollIntervalMs": 3000,\n    "hardTimeoutMs": 900000\n  }\n}\n', "panel/index.html": `<!DOCTYPE html>\r
<html lang="zh-CN">\r
<head>\r
<meta charset="utf-8">\r
<meta name="viewport" content="width=device-width, initial-scale=1">\r
<title>agent-collab \xB7 \u534F\u4F5C\u9762\u677F</title>\r
<style>\r
  :root {\r
    --bg: #0f1115;\r
    --panel: #16181d;\r
    --panel-2: #1b1e24;\r
    --line: #262a32;\r
    --text: #e6e8eb;\r
    --muted: #8b929e;\r
    --dim: #5f6672;\r
    --ok: #3fb950;\r
    --warn: #d29922;\r
    --bad: #f85149;\r
    --accent: #4c8dff;\r
    --mono: ui-monospace, "SF Mono", "Cascadia Mono", Consolas, monospace;\r
  }\r
  * { box-sizing: border-box; }\r
  html, body { margin: 0; height: 100%; }\r
  body {\r
    background: var(--bg); color: var(--text);\r
    font: 13px/1.6 -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;\r
    -webkit-font-smoothing: antialiased;\r
  }\r
  a { color: var(--accent); text-decoration: none; }\r
  button {\r
    font: inherit; color: var(--text); cursor: pointer;\r
    background: var(--panel-2); border: 1px solid var(--line);\r
    border-radius: 6px; padding: 5px 11px; transition: .15s;\r
  }\r
  button:hover:not(:disabled) { border-color: #3a4050; background: #22262e; }\r
  button:disabled { opacity: .45; cursor: not-allowed; }\r
  button.primary { background: #1f3a63; border-color: #2d5590; color: #cfe2ff; }\r
  button.primary:hover:not(:disabled) { background: #26477a; }\r
  button.danger { color: #ffb4ae; border-color: #4a2a2a; }\r
  button.danger:hover:not(:disabled) { background: #2c1c1c; }\r
  button.ghost { background: transparent; }\r
  code, .mono { font-family: var(--mono); font-size: 12px; }\r
\r
  header {\r
    position: sticky; top: 0; z-index: 10;\r
    display: flex; align-items: center; gap: 14px;\r
    padding: 12px 20px; background: rgba(15,17,21,.92);\r
    border-bottom: 1px solid var(--line); backdrop-filter: blur(8px);\r
  }\r
  header h1 { margin: 0; font-size: 14px; font-weight: 600; letter-spacing: .3px; }\r
  header .sep { color: var(--dim); }\r
  header .meta { color: var(--muted); font-size: 12px; }\r
  header .spacer { flex: 1; }\r
  .dot { width: 6px; height: 6px; border-radius: 50%; display: inline-block; margin-right: 5px; vertical-align: 1px; }\r
  .dot.ok { background: var(--ok); box-shadow: 0 0 6px rgba(63,185,80,.6); }\r
  .dot.bad { background: var(--bad); }\r
  .dot.warn { background: var(--warn); }\r
\r
  main { padding: 18px 20px 60px; max-width: 1180px; margin: 0 auto; }\r
  section { margin-bottom: 22px; }\r
  section > h2 {\r
    margin: 0 0 10px; font-size: 12px; font-weight: 600; color: var(--muted);\r
    text-transform: uppercase; letter-spacing: .8px;\r
    display: flex; align-items: center; gap: 8px;\r
  }\r
  section > h2 .count {\r
    background: var(--panel-2); border: 1px solid var(--line); border-radius: 10px;\r
    padding: 0 7px; font-size: 11px; color: var(--text); letter-spacing: 0;\r
  }\r
\r
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }\r
  .empty { padding: 22px; text-align: center; color: var(--dim); }\r
\r
  /* ---- \u5F85\u5BA1\u6279\u961F\u5217 ---- */\r
  .approval { border-left: 3px solid var(--warn); }\r
  .approval + .approval { margin-top: 8px; }\r
  .approval .head { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; }\r
  .approval .title { font-weight: 600; }\r
  .approval .sub { color: var(--muted); font-size: 12px; margin-top: 2px; }\r
  .approval .brief {\r
    margin: 8px 0 0; padding: 8px 10px; background: var(--panel-2);\r
    border-radius: 5px; color: #c2c8d0; font-size: 12px; white-space: pre-wrap;\r
  }\r
  .approval .acts { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }\r
  .fp { font-family: var(--mono); font-size: 11px; color: var(--dim); }\r
\r
  /* ---- \u4F1A\u8BDD\u5217\u8868 ---- */\r
  .session {\r
    display: flex; align-items: center; gap: 12px; padding: 10px 14px;\r
    border-bottom: 1px solid var(--line); cursor: pointer;\r
  }\r
  .session:last-child { border-bottom: 0; }\r
  .session:hover { background: var(--panel-2); }\r
  .session.active { background: #1a1f2a; box-shadow: inset 2px 0 0 var(--accent); }\r
  .session .obj { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\r
  .session .time { color: var(--dim); font-family: var(--mono); font-size: 11px; }\r
  .pill {\r
    font-size: 11px; padding: 1px 7px; border-radius: 9px;\r
    border: 1px solid var(--line); color: var(--muted); white-space: nowrap;\r
  }\r
  .pill.ok { color: #7ee787; border-color: #23482c; background: #12210f; }\r
  .pill.warn { color: #e3b341; border-color: #4a3a12; background: #241d0c; }\r
  .pill.bad { color: #ff7b72; border-color: #4a2020; background: #2a1414; }\r
\r
  /* ---- \u8BE6\u60C5 ---- */\r
  .detail-head { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--line); }\r
  .detail-head .obj { font-weight: 600; flex: 1; }\r
  .tabs { display: flex; gap: 2px; padding: 8px 10px 0; border-bottom: 1px solid var(--line); }\r
  .tab {\r
    padding: 5px 12px; border-radius: 6px 6px 0 0; color: var(--muted);\r
    font-size: 12px; border: 1px solid transparent; border-bottom: 0;\r
  }\r
  .tab.on { color: var(--text); background: var(--panel-2); border-color: var(--line); }\r
  .tab-body { padding: 12px 14px; }\r
\r
  table { width: 100%; border-collapse: collapse; }\r
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }\r
  th { color: var(--dim); font-weight: 500; font-size: 11px; text-transform: uppercase; letter-spacing: .5px; }\r
  tr:last-child td { border-bottom: 0; }\r
  td.mono { font-family: var(--mono); font-size: 11.5px; color: #c2c8d0; }\r
\r
  .checks { margin: 4px 0 0; padding-left: 14px; color: var(--muted); font-size: 11.5px; }\r
  .checks li { list-style: none; margin-left: -14px; }\r
  .checks .y { color: var(--ok); }\r
  .checks .n { color: var(--bad); }\r
\r
  .ledger { font-family: var(--mono); font-size: 11.5px; max-height: 340px; overflow: auto; }\r
  .ledger div { padding: 3px 0; border-bottom: 1px dashed #1f2228; color: #9aa2ae; }\r
  .ledger div:last-child { border-bottom: 0; }\r
  .ledger .t { color: var(--dim); margin-right: 8px; }\r
  .ledger .s { color: #7aa2f7; }\r
\r
  .route-box { background: var(--panel-2); border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; margin-top: 8px; }\r
  .route-row { display: flex; gap: 10px; padding: 3px 0; font-family: var(--mono); font-size: 11.5px; }\r
  .route-row .id { width: 130px; color: #c2c8d0; }\r
  .route-row .num { width: 58px; color: var(--muted); }\r
  .route-row.pick .id { color: var(--ok); font-weight: 600; }\r
  .route-row.rej .id { color: var(--dim); text-decoration: line-through; }\r
\r
  pre.plan {\r
    margin: 0; padding: 12px; background: var(--panel-2); border-radius: 6px;\r
    white-space: pre-wrap; word-break: break-word; max-height: 420px; overflow: auto;\r
    font-family: var(--mono); font-size: 12px; color: #c2c8d0;\r
  }\r
\r
  #toast {\r
    position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%) translateY(20px);\r
    background: #22262e; border: 1px solid #3a4050; border-radius: 8px;\r
    padding: 9px 16px; font-size: 12.5px; opacity: 0; pointer-events: none;\r
    transition: .22s; z-index: 50; max-width: 80vw;\r
  }\r
  #toast.on { opacity: 1; transform: translateX(-50%) translateY(0); }\r
  #toast.err { border-color: #5a2626; background: #2a1616; color: #ffb4ae; }\r
</style>\r
</head>\r
<body>\r
<header>\r
  <h1>agent-collab</h1>\r
  <span class="sep">/</span>\r
  <span class="meta" id="root-label">\u8FDE\u63A5\u4E2D\u2026</span>\r
  <span class="spacer"></span>\r
  <span class="meta" id="drivers"></span>\r
  <button class="ghost" id="refresh">\u5237\u65B0</button>\r
</header>\r
\r
<main>\r
  <section>\r
    <h2>\u5F85\u5BA1\u6279\u961F\u5217 <span class="count" id="pending-count">0</span></h2>\r
    <div id="approvals"></div>\r
  </section>\r
\r
  <section>\r
    <h2>\u4F1A\u8BDD <span class="count" id="session-count">0</span></h2>\r
    <div class="card" id="sessions"><div class="empty">\u52A0\u8F7D\u4E2D\u2026</div></div>\r
  </section>\r
\r
  <section id="detail-section" hidden>\r
    <h2>\u4F1A\u8BDD\u8BE6\u60C5</h2>\r
    <div class="card" id="detail"></div>\r
  </section>\r
</main>\r
\r
<div id="toast"></div>\r
\r
<script>\r
const $ = (id) => document.getElementById(id);\r
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));\r
// \u8D26\u672C\u548C\u6279\u51C6\u8BB0\u5F55\u90FD\u662F ISO/UTC \u4E32\uFF0C\u76F4\u63A5\u663E\u793A\u4F1A\u8BA9\u4EBA\u5BF9\u4E0D\u4E0A\u672C\u5730\u65F6\u95F4\r
const fmtTime = (iso) => {\r
  if (!iso) return '\u2014';\r
  const d = new Date(iso);\r
  if (Number.isNaN(d.getTime())) return String(iso);\r
  const p = (n) => String(n).padStart(2, '0');\r
  return \`\${p(d.getMonth() + 1)}-\${p(d.getDate())} \${p(d.getHours())}:\${p(d.getMinutes())}:\${p(d.getSeconds())}\`;\r
};\r
let current = null;      // \u5F53\u524D\u4F1A\u8BDD id\r
let currentTab = 'tasks';\r
let busy = false;\r
let timer = null;\r
\r
function toast(msg, isErr) {\r
  const el = $('toast');\r
  el.textContent = msg;\r
  el.className = 'on' + (isErr ? ' err' : '');\r
  clearTimeout(el._t);\r
  el._t = setTimeout(() => { el.className = isErr ? 'err' : ''; }, 4000);\r
}\r
\r
async function api(path, opts) {\r
  const res = await fetch(path, opts);\r
  const data = await res.json().catch(() => ({}));\r
  if (!res.ok) throw new Error(data.error || (res.status + ' ' + res.statusText));\r
  return data;\r
}\r
\r
const statusPill = (r) => {\r
  if (r.accepted) return '<span class="pill ok">\u901A\u8FC7</span>';\r
  if (r.status === 'pending') return '<span class="pill warn">\u5F85\u6279\u51C6</span>';\r
  if (r.status === 'done') return '<span class="pill ok">\u5B8C\u6210</span>';\r
  if (r.status === 'aborted') return '<span class="pill bad">\u5DF2\u62D2\u7EDD</span>';\r
  return '<span class="pill bad">' + esc(r.status) + '</span>';\r
};\r
\r
// ---------------------------------------------------------------- \u5F85\u5BA1\u6279\u961F\u5217\r
\r
async function loadApprovals() {\r
  const { pending } = await api('/api/approvals');\r
  $('pending-count').textContent = pending.length;\r
  const box = $('approvals');\r
  if (!pending.length) {\r
    box.innerHTML = '<div class="card empty">\u6CA1\u6709\u5F85\u6279\u51C6\u7684\u4E0D\u53EF\u9006\u52A8\u4F5C\u3002\u8BA8\u8BBA\u4EA7\u51FA\u7684\u53EA\u8BFB/\u5199\u5165\u4EFB\u52A1\u4F1A\u76F4\u63A5\u6267\u884C\u3002</div>';\r
    return;\r
  }\r
  box.innerHTML = pending.map((a) => \`\r
    <div class="card approval" data-task="\${esc(a.taskId)}" data-session="\${esc(a.sessionId)}">\r
      <div class="head">\r
        <div style="flex:1">\r
          <div class="title">\${esc(a.title)}</div>\r
          <div class="sub">\r
            <span class="mono">\${esc(a.taskId)}</span> \xB7 \u6743\u9650 <b>\${esc(a.permissionNeeded)}</b>\r
            \xB7 \u4F1A\u8BDD \${esc(a.sessionId)} \xB7 \u63D0\u8BF7\u4E8E \${fmtTime(a.requestedAt)}\r
          </div>\r
          <div class="brief">\${esc(a.brief || '\uFF08\u65E0\u6307\u4EE4\u63CF\u8FF0\uFF09')}</div>\r
          <div class="sub" style="margin-top:6px">\r
            \u4EA7\u7269 <span class="fp">\${esc(a.outputPath)}</span><br>\r
            \u6307\u7EB9 <span class="fp">\${esc(a.fingerprint)}</span> \xB7 \u6279\u51C6\u65F6\u6821\u9A8C\uFF0C\u5185\u5BB9\u88AB\u6539\u52A8\u5219\u62D2\u7EDD\u6267\u884C\r
          </div>\r
          <div class="acts">\r
            <button class="primary" data-act="approve">\u6279\u51C6\u5E76\u7EED\u8DD1</button>\r
            <button class="danger" data-act="reject">\u62D2\u7EDD</button>\r
            <button class="ghost" data-act="route">\u8DEF\u7531\u9884\u89C8</button>\r
            <button class="ghost" data-act="open">\u6253\u5F00\u4F1A\u8BDD</button>\r
          </div>\r
        </div>\r
      </div>\r
      <div class="route-slot"></div>\r
    </div>\`).join('');\r
}\r
\r
async function decide(sessionId, taskIds, decision) {\r
  if (busy) return;\r
  busy = true;\r
  document.querySelectorAll('button').forEach((b) => (b.disabled = true));\r
  toast(decision === 'approve' ? '\u5DF2\u63D0\u4EA4\u6279\u51C6\uFF0C\u6B63\u5728\u7EED\u8DD1\u2026' : '\u5DF2\u63D0\u4EA4\u62D2\u7EDD\u2026');\r
  try {\r
    const r = await api('/api/decide', {\r
      method: 'POST',\r
      headers: { 'content-type': 'application/json' },\r
      body: JSON.stringify({ sessionId, taskIds, decision, decidedBy: 'panel' }),\r
    });\r
    const ok = (r.results || []).filter((x) => x.accepted).length;\r
    toast(\`\u7EED\u8DD1\u5B8C\u6210\uFF1A\${ok}/\${(r.results || []).length} \u901A\u8FC7\u9A8C\u6536\` + (r.pendingApprovals ? \`\uFF0C\u4ECD\u6709 \${r.pendingApprovals} \u6761\u5F85\u6279\u51C6\` : ''));\r
    await refreshAll();\r
  } catch (e) {\r
    toast('\u5931\u8D25\uFF1A' + e.message, true);\r
  } finally {\r
    busy = false;\r
    document.querySelectorAll('button').forEach((b) => (b.disabled = false));\r
  }\r
}\r
\r
$('approvals').addEventListener('click', async (ev) => {\r
  const btn = ev.target.closest('button[data-act]');\r
  if (!btn) return;\r
  const card = btn.closest('.approval');\r
  const sessionId = card.dataset.session;\r
  const taskId = card.dataset.task;\r
  const act = btn.dataset.act;\r
\r
  if (act === 'approve') return decide(sessionId, [taskId], 'approve');\r
  if (act === 'reject') return decide(sessionId, [taskId], 'reject');\r
  if (act === 'open') { current = sessionId; currentTab = 'tasks'; return loadDetail(); }\r
\r
  if (act === 'route') {\r
    const slot = card.querySelector('.route-slot');\r
    if (slot.dataset.on === '1') { slot.innerHTML = ''; slot.dataset.on = '0'; return; }\r
    slot.innerHTML = '<div class="route-box" style="margin:10px 14px">\u8BA1\u7B97\u4E2D\u2026</div>';\r
    slot.dataset.on = '1';\r
    try {\r
      const d = await api(\`/api/route?id=\${encodeURIComponent(sessionId)}&taskId=\${encodeURIComponent(taskId)}\`);\r
      slot.innerHTML = \`<div class="route-box" style="margin:10px 14px">\${renderRoute(d)}</div>\`;\r
    } catch (e) {\r
      slot.innerHTML = \`<div class="route-box" style="margin:10px 14px;color:#ffb4ae">\${esc(e.message)}</div>\`;\r
    }\r
  }\r
});\r
\r
function renderRoute(d) {\r
  const rows = [];\r
  if (d.picked) {\r
    rows.push(\`<div class="route-row pick">\r
      <span class="id">\u2192 \${esc(d.picked.driverId)}</span>\r
      <span class="num">\${d.picked.score?.toFixed(3)}</span>\r
      <span style="color:#8b929e">\u5C06\u6D3E\u7ED9 \xB7 fit \${d.picked.fit} \xB7 avail \${d.picked.availability} \xB7 cost \${d.picked.cost}\r
      \${d.picked.healthOk === false ? ' \xB7 <span style="color:#f85149">\u63A2\u6D3B\u5931\u8D25</span>' : ''}</span>\r
    </div>\`);\r
  } else {\r
    rows.push('<div class="route-row rej"><span class="id">\u65E0\u53EF\u63A5\u5355\u6210\u5458</span></div>');\r
  }\r
  // \u4E2D\u6807\u8005\u5DF2\u5728\u4E0A\u9762\u9AD8\u4EAE\uFF0C\u6392\u540D\u8868\u91CC\u8DF3\u8FC7\uFF0C\u907F\u514D\u540C\u4E00\u4E2A id \u8FDE\u51FA\u4E24\u884C\r
  for (const c of d.ranked || []) {\r
    if (d.picked && c.driverId === d.picked.driverId) continue;\r
    rows.push(\`<div class="route-row">\r
      <span class="id">\${esc(c.driverId)}</span>\r
      <span class="num">\${c.score}</span>\r
      <span style="color:#5f6672">fit \${c.fit} \xB7 avail \${c.availability} \xB7 cost \${c.cost}</span>\r
    </div>\`);\r
  }\r
  for (const r of d.rejected || []) {\r
    rows.push(\`<div class="route-row rej">\r
      <span class="id">\${esc(r.driverId)}</span>\r
      <span class="num">\u2014</span>\r
      <span style="color:#5f6672">\u6DD8\u6C70\uFF1A\${esc(r.reason)}</span>\r
    </div>\`);\r
  }\r
  return \`<div class="sub" style="margin-bottom:6px">\u6253\u5206 = fit\xD70.6 + availability\xD70.25 + cost\xD70.15\uFF0C\u786C\u7EA6\u675F\u5148\u6DD8\u6C70</div>\` + rows.join('');\r
}\r
\r
// ---------------------------------------------------------------- \u4F1A\u8BDD\u5217\u8868\r
\r
async function loadSessions() {\r
  const { sessions } = await api('/api/sessions');\r
  $('session-count').textContent = sessions.length;\r
  const box = $('sessions');\r
  if (!sessions.length) {\r
    box.innerHTML = '<div class="empty">\u8FD8\u6CA1\u6709\u4F1A\u8BDD\u3002\u8DD1\u4E00\u6B21 <code>node src/cli.mjs demo</code> \u5C31\u6709\u4E86\u3002</div>';\r
    return;\r
  }\r
  box.innerHTML = sessions.map((s) => {\r
    const c = s.counts || {};\r
    const pills = [];\r
    if (s.pendingApprovals) pills.push(\`<span class="pill warn">\u5F85\u6279 \${s.pendingApprovals}</span>\`);\r
    if (c.accepted) pills.push(\`<span class="pill ok">\u901A\u8FC7 \${c.accepted}</span>\`);\r
    if (c.failed) pills.push(\`<span class="pill bad">\u672A\u8FC7 \${c.failed}</span>\`);\r
    if (s.running) pills.push('<span class="pill">\u8FD0\u884C\u4E2D</span>');\r
    return \`<div class="session\${s.id === current ? ' active' : ''}" data-id="\${esc(s.id)}">\r
      <span class="time">\${fmtTime(s.startedAt)}</span>\r
      <span class="obj">\${esc(s.objective || s.id)}</span>\r
      \${pills.join(' ')}\r
      <span class="mono" style="color:#5f6672">\${esc(s.id)}</span>\r
    </div>\`;\r
  }).join('');\r
}\r
\r
$('sessions').addEventListener('click', (ev) => {\r
  const row = ev.target.closest('.session');\r
  if (!row) return;\r
  current = row.dataset.id;\r
  currentTab = 'tasks';\r
  loadSessions();\r
  loadDetail();\r
});\r
\r
// ---------------------------------------------------------------- \u8BE6\u60C5\r
\r
async function loadDetail() {\r
  if (!current) return;\r
  const sec = $('detail-section');\r
  sec.hidden = false;\r
  const box = $('detail');\r
  try {\r
    const d = await api('/api/session?id=' + encodeURIComponent(current));\r
    box.innerHTML = renderDetail(d);\r
  } catch (e) {\r
    box.innerHTML = \`<div class="empty" style="color:#ffb4ae">\${esc(e.message)}</div>\`;\r
  }\r
}\r
\r
function renderDetail(d) {\r
  const tabs = [\r
    ['tasks', '\u4EFB\u52A1\u4E0E\u9A8C\u6536'],\r
    ['ledger', '\u8D26\u672C'],\r
    ['approvals', '\u6279\u51C6\u8BB0\u5F55'],\r
    ['plan', '\u8BA8\u8BBA\u7EC8\u7A3F'],\r
  ];\r
  const c = d.counts || {};\r
  const head = \`<div class="detail-head">\r
    <span class="obj">\${esc(d.objective || d.id)}</span>\r
    <span class="mono" style="color:#5f6672">\${esc(d.id)}</span>\r
    \${c.accepted ? \`<span class="pill ok">\u901A\u8FC7 \${c.accepted}/\${c.total}</span>\` : ''}\r
    \${d.pending?.length ? \`<span class="pill warn">\u5F85\u6279 \${d.pending.length}</span>\` : ''}\r
    <button class="ghost" id="reload-detail">\u91CD\u65B0\u52A0\u8F7D</button>\r
  </div>\r
  <div class="tabs">\${tabs.map(([k, label]) =>\r
    \`<span class="tab\${k === currentTab ? ' on' : ''}" data-tab="\${k}">\${label}</span>\`).join('')}</div>\r
  <div class="tab-body" id="tab-body">\${renderTab(d)}</div>\`;\r
  return head;\r
}\r
\r
function renderTab(d) {\r
  if (currentTab === 'ledger') {\r
    if (!d.ledger?.length) return '<div class="empty">\u8D26\u672C\u4E3A\u7A7A</div>';\r
    return '<div class="ledger">' + d.ledger.map((e) => {\r
      const t = (e.at || '').slice(11, 19);\r
      const { at, step, ...rest } = e;\r
      const detail = Object.keys(rest).length ? ' ' + JSON.stringify(rest) : '';\r
      return \`<div><span class="t">\${esc(t)}</span><span class="s">\${esc(step)}</span>\${esc(detail.slice(0, 220))}</div>\`;\r
    }).join('') + '</div>';\r
  }\r
\r
  if (currentTab === 'approvals') {\r
    if (!d.approvals?.length) return '<div class="empty">\u6CA1\u6709\u4E0D\u53EF\u9006\u52A8\u4F5C\uFF0C\u65E0\u9700\u6279\u51C6</div>';\r
    return \`<table><thead><tr><th>\u72B6\u6001</th><th>\u4EFB\u52A1</th><th>\u6743\u9650</th><th>\u51B3\u5B9A\u4EBA</th><th>\u65F6\u95F4</th><th>\u6307\u7EB9</th></tr></thead><tbody>\r
      \${d.approvals.map((a) => \`<tr>\r
        <td>\${a.status === 'pending' ? '<span class="pill warn">\u5F85\u6279</span>'\r
          : a.status === 'approved' ? '<span class="pill ok">\u5DF2\u6279\u51C6</span>'\r
          : '<span class="pill bad">\u5DF2\u62D2\u7EDD</span>'}</td>\r
        <td>\${esc(a.title)}<div class="fp">\${esc(a.taskId)}</div></td>\r
        <td class="mono">\${esc(a.permissionNeeded)}</td>\r
        <td>\${esc(a.decidedBy || '\u2014')}\${a.note ? \`<div class="fp">\${esc(a.note)}</div>\` : ''}</td>\r
        <td class="mono">\${fmtTime(a.decidedAt || a.requestedAt)}</td>\r
        <td class="fp">\${esc(a.fingerprint)}</td>\r
      </tr>\`).join('')}\r
    </tbody></table>\`;\r
  }\r
\r
  if (currentTab === 'plan') {\r
    if (!d.plan) return '<div class="empty">\u672C\u4F1A\u8BDD\u8DF3\u8FC7\u4E86\u8BA8\u8BBA</div>';\r
    return \`<pre class="plan">\${esc(d.plan)}</pre>\`;\r
  }\r
\r
  // tasks\r
  if (!d.results?.length) {\r
    return \`<div class="empty">\u8FD8\u6CA1\u6709\u7ED3\u679C\${d.tasks?.length ? '\uFF08\u4EFB\u52A1\u5DF2\u62C6\u89E3\uFF0C\u6267\u884C\u4E2D\u6216\u4E2D\u65AD\uFF09' : ''}</div>\`;\r
  }\r
  return \`<table><thead><tr><th>#</th><th>\u4EFB\u52A1</th><th>\u6210\u5458</th><th>\u8DEF\u7531\u5206</th><th>\u72B6\u6001</th><th>\u9A8C\u6536</th></tr></thead><tbody>\r
    \${d.results.map((r, i) => {\r
      const checks = (r.verification?.checks || []).map((c) =>\r
        \`<li><span class="\${c.ok ? 'y' : 'n'}">\${c.ok ? '\u2713' : '\u2717'}</span> \${esc(c.name)}\uFF1A\${esc(c.detail)}</li>\`).join('');\r
      return \`<tr>\r
        <td class="mono">\${i + 1}</td>\r
        <td>\${esc(r.title)}<div class="fp">\${esc(r.taskId)}</div>\r
          \${checks ? \`<ul class="checks">\${checks}</ul>\` : ''}</td>\r
        <td class="mono">\${esc(r.driverId || '\u2014')}</td>\r
        <td class="mono">\${r.routing?.score != null ? r.routing.score : '\u2014'}</td>\r
        <td>\${statusPill(r)}</td>\r
        <td style="color:#8b929e">\${esc(r.reason || '')}</td>\r
      </tr>\`;\r
    }).join('')}\r
  </tbody></table>\`;\r
}\r
\r
$('detail').addEventListener('click', (ev) => {\r
  const tab = ev.target.closest('.tab');\r
  if (tab) { currentTab = tab.dataset.tab; loadDetail(); return; }\r
  if (ev.target.id === 'reload-detail') loadDetail();\r
});\r
\r
// ---------------------------------------------------------------- \u542F\u52A8\r
\r
async function loadDrivers() {\r
  try {\r
    const { drivers } = await api('/api/drivers');\r
    const up = drivers.filter((d) => d.ok).length;\r
    $('drivers').innerHTML = drivers.map((d) =>\r
      \`<span class="dot \${d.ok ? 'ok' : 'bad'}"></span>\${esc(d.id)}\`).join('&nbsp;&nbsp;');\r
    $('drivers').title = drivers.map((d) => \`\${d.id}(\${d.kind}) \${d.ok ? '\u53EF\u7528' : '\u4E0D\u53EF\u7528'} \${d.detail || ''}\`).join('\\n');\r
    if (!drivers.length) $('drivers').textContent = '\u672A\u914D\u7F6E\u6210\u5458';\r
  } catch { /* \u9A71\u52A8\u63A2\u6D3B\u5931\u8D25\u4E0D\u5F71\u54CD\u4E3B\u6D41\u7A0B */ }\r
}\r
\r
async function refreshAll() {\r
  try {\r
    await Promise.all([loadApprovals(), loadSessions(), loadDrivers()]);\r
    if (current) await loadDetail();\r
    $('root-label').textContent = '\u5DF2\u8FDE\u63A5';\r
  } catch (e) {\r
    $('root-label').textContent = '\u8FDE\u63A5\u5931\u8D25\uFF1A' + e.message;\r
    toast(e.message, true);\r
  }\r
}\r
\r
$('refresh').addEventListener('click', refreshAll);\r
\r
// \u901A\u77E5\u91CC\u7684\u6DF1\u94FE\u5F62\u5982 /#session=<id>\uFF1A\u8FDB\u6765\u76F4\u63A5\u5B9A\u4F4D\u5230\u8BE5\u4F1A\u8BDD\uFF0C\u7701\u4E00\u6B21\u70B9\u51FB\r
function applyHash() {\r
  const m = location.hash.match(/session=([0-9A-Za-z_-]+)/);\r
  if (!m) return false;\r
  current = m[1];\r
  loadSessions();\r
  loadDetail();\r
  return true;\r
}\r
window.addEventListener('hashchange', applyHash);\r
\r
refreshAll().then(applyHash);\r
// 5s \u8F6E\u8BE2\uFF1A\u53EA\u6709\u9875\u9762\u53EF\u89C1\u65F6\u624D\u62C9\uFF0C\u907F\u514D\u540E\u53F0\u6807\u7B7E\u7A7A\u8F6C\r
timer = setInterval(() => {\r
  if (!busy && document.visibilityState === 'visible') refreshAll();\r
}, 5000);\r
</script>\r
</body>\r
</html>\r
` };
await init_cli().then(() => cli_exports);
