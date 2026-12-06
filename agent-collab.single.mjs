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
    meta: input.meta && typeof input.meta === "object" ? input.meta : {},
    // 任务动态用：要改的项目目录与允许改动的路径。不填时只记录会话目录里的产物。
    // 这里是按清单返回字段的，新增字段必须显式写在这里，漏了不会报错，只会悄悄丢掉。
    workspace: normalizeWorkspace(input.workspace),
    allowedPaths: normalizeAllowedPaths(input.allowedPaths),
    // 由哪个位置做（例如 execute / review）：可选。有哪些位置、每个位置是哪个成员，由方案决定。
    role: normalizeRole(input.role),
    // 依赖：同批次内先做哪几条。不写就是独立任务，行为与以前完全一致。
    dependsOn: normalizeDependsOn(input.dependsOn),
    // 上游没通过时怎么办：skip（默认，直接跳过）或 continue（照跑，适合收尾/汇总类）
    onUpstreamFail: normalizeOnUpstreamFail(input.onUpstreamFail)
  };
}
function normalizeDependsOn(raw) {
  if (raw === void 0 || raw === null || raw === "") return [];
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length > 20) throw new TaskProtocolError("dependsOn \u6700\u591A 20 \u6761", "dependsOn");
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") throw new TaskProtocolError("dependsOn \u6BCF\u4E00\u9879\u90FD\u5FC5\u987B\u662F\u5B57\u7B26\u4E32\uFF08\u540C\u6279\u6B21\u7684 taskId\uFF09", "dependsOn");
    const value = item.trim();
    if (!value) continue;
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(value)) {
      throw new TaskProtocolError(`dependsOn \u91CC\u7684\u4EFB\u52A1\u7F16\u53F7\u4E0D\u5408\u6CD5\uFF1A${value}`, "dependsOn");
    }
    if (!out.includes(value)) out.push(value);
  }
  return out;
}
function normalizeOnUpstreamFail(raw) {
  if (raw === void 0 || raw === null || raw === "") return "skip";
  const value = String(raw).trim();
  if (value !== "skip" && value !== "continue") {
    throw new TaskProtocolError(`onUpstreamFail \u53EA\u80FD\u662F skip \u6216 continue\uFF1A${value}`, "onUpstreamFail");
  }
  return value;
}
function normalizeRole(raw) {
  if (raw === void 0 || raw === null || raw === "") return null;
  if (typeof raw !== "string") throw new TaskProtocolError("role \u5FC5\u987B\u662F\u5B57\u7B26\u4E32\uFF08\u7531\u54EA\u4E2A\u4F4D\u7F6E\u505A\uFF0C\u4F8B\u5982 execute / review\uFF09", "role");
  const value = raw.trim();
  if (!value) return null;
  if (!/^[a-z][a-z0-9-]{0,19}$/.test(value)) {
    throw new TaskProtocolError(`role \u53EA\u80FD\u662F\u5C0F\u5199\u5B57\u6BCD\u5F00\u5934\u7684\u6807\u8BC6\uFF08\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u77ED\u6A2A\u7EBF\uFF0C\u6700\u591A 20 \u4E2A\u5B57\u7B26\uFF09\uFF1A${value}`, "role");
  }
  return value;
}
function normalizeWorkspace(raw) {
  if (raw === void 0 || raw === null || raw === "") return null;
  if (typeof raw !== "string") throw new TaskProtocolError("workspace \u5FC5\u987B\u662F\u5B57\u7B26\u4E32\uFF08\u6539\u52A8\u7684\u9879\u76EE\u76EE\u5F55\uFF09", "workspace");
  const value = raw.trim();
  if (!value) return null;
  if (value.includes("\0") || !isAbsolute(value)) {
    throw new TaskProtocolError(`workspace \u5FC5\u987B\u662F\u7EDD\u5BF9\u8DEF\u5F84\uFF1A${value}`, "workspace");
  }
  return normalizePath(value);
}
function normalizeAllowedPaths(raw) {
  if (raw === void 0 || raw === null || raw === "") return [];
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length > 40) throw new TaskProtocolError("allowedPaths \u6700\u591A 40 \u9879", "allowedPaths");
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") throw new TaskProtocolError("allowedPaths \u6BCF\u4E00\u9879\u90FD\u5FC5\u987B\u662F\u5B57\u7B26\u4E32", "allowedPaths");
    const value = item.trim();
    if (!value) continue;
    const posix = normalizePath(value.replace(/\\/g, "/"));
    if (value.includes("\0") || isAbsolute(value) || /^[A-Za-z]:/.test(value) || posix.split("/").includes("..")) {
      throw new TaskProtocolError(`allowedPaths \u5FC5\u987B\u662F\u76F8\u5BF9\u6539\u52A8\u76EE\u5F55\u7684\u8DEF\u5F84\uFF0C\u4E0D\u80FD\u662F\u7EDD\u5BF9\u8DEF\u5F84\uFF0C\u4E5F\u4E0D\u80FD\u5E26 ..\uFF1A${value}`, "allowedPaths");
    }
    if (!out.includes(posix)) out.push(posix);
  }
  return out;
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
function validateTaskGraph(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return tasks;
  const indexById = /* @__PURE__ */ new Map();
  tasks.forEach((t, i) => {
    const id = String(t.taskId);
    if (indexById.has(id)) {
      throw new TaskProtocolError(`\u4EFB\u52A1\u7F16\u53F7\u91CD\u590D\uFF1A${id}`, "taskId", i);
    }
    indexById.set(id, i);
  });
  for (let i = 0; i < tasks.length; i++) {
    const deps = Array.isArray(tasks[i].dependsOn) ? tasks[i].dependsOn : [];
    for (const dep of deps) {
      if (dep === tasks[i].taskId) {
        throw new TaskProtocolError(`\u4EFB\u52A1\u4E0D\u80FD\u4F9D\u8D56\u81EA\u5DF1\uFF1A${dep}`, "dependsOn", i);
      }
      if (!indexById.has(dep)) {
        throw new TaskProtocolError(`\u4EFB\u52A1 ${tasks[i].taskId} \u4F9D\u8D56\u7684 ${dep} \u4E0D\u5B58\u5728`, "dependsOn", i);
      }
    }
  }
  const indeg = tasks.map((t) => Array.isArray(t.dependsOn) ? t.dependsOn.length : 0);
  const next = /* @__PURE__ */ new Map();
  tasks.forEach((t) => {
    for (const dep of Array.isArray(t.dependsOn) ? t.dependsOn : []) {
      if (!next.has(dep)) next.set(dep, []);
      next.get(dep).push(t.taskId);
    }
  });
  const queue = tasks.filter((_, i) => indeg[i] === 0).map((t) => t.taskId);
  let seen = 0;
  while (queue.length) {
    const id = queue.shift();
    seen++;
    for (const n of next.get(id) ?? []) {
      const j = indexById.get(n);
      indeg[j]--;
      if (indeg[j] === 0) queue.push(n);
    }
  }
  if (seen !== tasks.length) {
    const cycle = findCycle(tasks, indexById);
    throw new TaskProtocolError(`\u4F9D\u8D56\u6210\u73AF\uFF1A${cycle.join(" \u2192 ")}`, "dependsOn", indexById.get(cycle[0]) ?? 0);
  }
  return tasks;
}
function findCycle(tasks, indexById) {
  const state = /* @__PURE__ */ new Map();
  const stack = [];
  const visit = (id) => {
    state.set(id, 1);
    stack.push(id);
    for (const dep of tasks[indexById.get(id)]?.dependsOn ?? []) {
      const s = state.get(dep) ?? 0;
      if (s === 1) {
        const at = stack.indexOf(dep);
        return [...stack.slice(at), dep];
      }
      if (s === 0) {
        const found = visit(dep);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };
  for (const t of tasks) {
    if ((state.get(t.taskId) ?? 0) === 0) {
      const found = visit(t.taskId);
      if (found) return found;
    }
  }
  return ["(\u65E0\u6CD5\u5B9A\u4F4D)"];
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
      REJECTED: "rejected",
      // 验收不通过
      BLOCKED: "blocked",
      // 成员主动声明卡住（产物含 BLOCKED:），不是失败、不触发额度熔断
      SKIPPED: "skipped"
      // 上游未通过/被拒 → 这条没执行；不算失败，也不进通过率分母
    };
    TaskProtocolError = class extends Error {
      constructor(message, field, index = null) {
        super(message);
        this.name = "TaskProtocolError";
        this.field = field;
        this.index = index;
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

// src/drivers/driverUtils.mjs
import { existsSync, statSync } from "node:fs";
function buildPrompt(task) {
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
  lines.push(...REPORT_PROMPT_LINES);
  return lines.join("\n");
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
function isWorking(text, markers = []) {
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
var REPORT_PROMPT_LINES;
var init_driverUtils = __esm({
  "src/drivers/driverUtils.mjs"() {
    REPORT_PROMPT_LINES = [
      "",
      "\u3010\u56DE\u62A5\u8981\u6C42\u3011",
      "- \u4EA7\u7269\u6700\u540E\u52A0\u4E00\u8282 `## \u56DE\u62A5`\uFF0C\u91CC\u9762\u4E24\u884C\uFF1A`\u7ED3\u8BBA\uFF1A<\u4E00\u53E5\u8BDD>` \u548C `\u9057\u7559\uFF1A<\u6CA1\u6709\u5C31\u5199 \u65E0>`",
      "- \u5982\u679C\u4F60\u4E0D\u786E\u5B9A\u6216\u505A\u4E0D\u4E0B\u53BB\uFF0C\u5728\u4EA7\u7269\u91CC\u5199\u4E00\u884C `BLOCKED: <\u5361\u4F4F\u7684\u539F\u56E0>`\uFF0C\u4E0D\u8981\u786C\u51D1\u4E00\u4E2A\u7ED3\u679C"
    ];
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
  const { type = "page", urlIncludes = [], urlExcludes = [] } = matcher ?? {};
  return targets.find((t) => {
    if (type && t.type !== type) return false;
    const url = t.url ?? "";
    if (urlExcludes.some((s) => url.includes(s))) return false;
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
        return new Promise((resolve6, reject) => {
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
            resolve6();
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
        return new Promise((resolve6, reject) => {
          const timer = setTimeout(() => {
            this.pending.delete(id);
            reject(new CdpError(`CDP ${method} \u8D85\u65F6`));
          }, timeoutMs);
          this.pending.set(id, (msg) => {
            clearTimeout(timer);
            if (msg.error) reject(new CdpError(`CDP ${method} \u5931\u8D25\uFF1A${msg.error.message}`, msg.error));
            else resolve6(msg.result);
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
import { existsSync as existsSync2, statSync as statSync2 } from "node:fs";
import { readFile } from "node:fs/promises";
import { randomUUID as randomUUID3 } from "node:crypto";
import { fileURLToPath } from "node:url";
function buildPrompt2(task) {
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
  lines.push(...REPORT_PROMPT_LINES);
  return lines.join("\n");
}
function isWorking2(text, markers = []) {
  return markers.some((m) => text.includes(m));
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
var SELECTORS_PATH, DoubaoDriver;
var init_DoubaoDriver = __esm({
  "src/drivers/DoubaoDriver.mjs"() {
    init_MemberDriver();
    init_driverUtils();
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
          const prompt = buildPrompt2(task);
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
          const workingDetected = isWorking2(after.text, sel.chat.workingMarkers);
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
        const artifact = inspectArtifact2(task.outputPath);
        let working = false;
        let pageTail = "";
        let pageError = null;
        try {
          const conn = await this.#connect();
          try {
            const text = await conn.session.bodyText();
            pageTail = text.slice(-600);
            working = isWorking2(text, sel.chat.workingMarkers);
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

// src/drivers/WorkBuddyDriver.mjs
import { randomUUID as randomUUID4 } from "node:crypto";
import { fileURLToPath as fileURLToPath2 } from "node:url";
function sessionLockVerdict(text, lock, currentUrl = null) {
  if (!lock) return { state: "unlocked" };
  if (lock.mode === "url") {
    if (!lock.url || typeof currentUrl !== "string") return { state: "unknown" };
    if (currentUrl === lock.url) return { state: "match" };
    return { state: lock.confirmed ? "switched" : "unknown" };
  }
  if (!lock.trackId) return { state: "unlocked" };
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
          // kind 可覆盖：同一套 CDP 驱动逻辑也用于其它 Electron 应用（如 dsh），
          // 换的是选择器文件与端口，不是驱动实现。
          kind: spec.kind ?? "workbuddy",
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
            `\u672A\u627E\u5230 ${sel.name ?? "WorkBuddy"} \u9875\u9762 target\uFF08\u671F\u671B url \u542B ${(sel.target.urlIncludes ?? []).join(" / ") || "\u4EFB\u610F"}\uFF09\u3002\u5F53\u524D\uFF1A${targets.map((t) => `${t.type}:${(t.url || "").slice(0, 50)}`).join(" | ") || "\u7A7A"}`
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
              detail: `${sel.name ?? "WorkBuddy"} \u53EF\u9A71\u52A8`,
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
          const prompt = `${buildPrompt(task)}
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
          const workingDetected = isWorking(after.tail, sel.markers?.working);
          steps.push({ step: "send", ok: inputCleared || workingDetected, inputCleared, workingDetected, url: after.url });
          if (!inputCleared && !workingDetected) {
            throw new CdpError("\u53D1\u9001\u672A\u751F\u6548\uFF1A\u6307\u4EE4\u4ECD\u5728\u8F93\u5165\u6846\u91CC\uFF0C\u4E14\u9875\u9762\u65E0\u6267\u884C\u6807\u8BB0");
          }
          const lockMode = sel.session?.mode === "url" ? "url" : "text";
          let lockedUrl = after.url;
          if (lockMode === "url") {
            let last = after.url;
            let stable = 0;
            for (let i = 0; i < 12; i += 1) {
              await sleep(400);
              const current = await session.url().catch(() => last);
              if (current && current !== last) {
                last = current;
                stable = 0;
              } else {
                stable += 1;
                if (stable >= 2) break;
              }
            }
            lockedUrl = last;
          }
          const lockSeen = after.tail.includes(trackId);
          const sessionLock = lockMode === "url" ? { mode: "url", url: lockedUrl, confirmed: true } : { trackId, confirmed: lockSeen };
          steps.push({ step: "session-lock", ok: lockMode === "url" ? Boolean(lockedUrl) : lockSeen, trackId, mode: lockMode, url: lockMode === "url" ? lockedUrl : void 0 });
          const handle = {
            handleId: `wb-${randomUUID4().slice(0, 8)}`,
            taskId: task.taskId,
            driverId: this.id,
            assignedAt: Date.now(),
            steps,
            url: lockedUrl,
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
        const artifact = inspectArtifact(task.outputPath);
        let working = false;
        let pageTail = "";
        let pageError = null;
        let fullText = null;
        let currentUrl = null;
        try {
          const { session } = await this.#connect();
          try {
            currentUrl = await session.url().catch(() => null);
            const text = await session.bodyText();
            fullText = text;
            pageTail = text.slice(-600);
            working = isWorking(text, sel.markers?.working);
            if (isDone(text, sel.markers?.done)) working = false;
          } finally {
            session.close();
          }
        } catch (error) {
          pageError = error.message;
        }
        const verdict = sessionLockVerdict(fullText, job.sessionLock, currentUrl);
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
        const now2 = Date.now();
        if (this._healthCache && now2 - this._healthCache.at < this.healthTtlMs) {
          return { ...this._healthCache.value, cached: true };
        }
        const value = await this.#probeAuth();
        this._healthCache = { at: now2, value };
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
          buildPrompt(task),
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
        const artifact = inspectArtifact(job.task.outputPath);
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
      "workbuddy-cli": (spec) => new WorkBuddyCliDriver(spec),
      // DSH 也是 Electron，复用同一套 CDP 驱动，只换选择器文件与端口（9224）。
      // 没有 CLI：app.asar.unpacked 里只有 libreoffice-kit 与日志导出，主程序在 app.asar 内。
      dsh: (spec) => new WorkBuddyDriver({ ...spec, kind: "dsh" }),
      // 千问办公也是 Electron；复用 CDP 驱动，选择器/端口单独配。
      qwenwork: (spec) => new WorkBuddyDriver({ ...spec, kind: "qwenwork" })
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
    return { ok: false, checks, blocked: false, blockedReason: null, reportMissing: false, verdict: "\u4EA7\u7269\u4E0D\u5B58\u5728" };
  }
  let stat;
  try {
    stat = statSync4(path);
  } catch (error) {
    push("\u4EA7\u7269\u53EF\u8BFB", false, `stat \u5931\u8D25\uFF1A${error.message}`);
    return { ok: false, checks, blocked: false, blockedReason: null, reportMissing: false, verdict: "\u4EA7\u7269\u4E0D\u53EF\u8BFB" };
  }
  if (!stat.isFile()) {
    push("\u4EA7\u7269\u662F\u6587\u4EF6", false, `${path} \u4E0D\u662F\u666E\u901A\u6587\u4EF6`);
    return { ok: false, checks, blocked: false, blockedReason: null, reportMissing: false, verdict: "\u4EA7\u7269\u7C7B\u578B\u4E0D\u7B26" };
  }
  push("\u4EA7\u7269\u5B58\u5728", true, `${stat.size} \u5B57\u8282`);
  const minBytes = Number.isFinite(acc.minBytes) ? acc.minBytes : 1;
  push("\u4F53\u79EF\u8FBE\u6807", stat.size >= minBytes, `${stat.size} >= ${minBytes} \u5B57\u8282`);
  let text = "";
  try {
    text = readFileSync3(path, acc.encoding ?? "utf8");
  } catch (error) {
    push("\u5185\u5BB9\u53EF\u89E3\u7801", false, `${acc.encoding ?? "utf8"} \u89E3\u7801\u5931\u8D25\uFF1A${error.message}`);
    return { ok: false, checks, blocked: false, blockedReason: null, reportMissing: false, verdict: "\u5185\u5BB9\u4E0D\u53EF\u89E3\u7801" };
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
  const blocked = detectBlocked(text);
  const reportMissing = !hasReportSection(text);
  return {
    ok,
    checks,
    verdict: ok ? "\u9A8C\u6536\u901A\u8FC7" : `\u9A8C\u6536\u4E0D\u901A\u8FC7\uFF1A${failed.join("\u3001")}`,
    blocked: blocked.blocked,
    blockedReason: blocked.reason,
    reportMissing
  };
}
function detectBlocked(text) {
  if (typeof text !== "string" || !text) return { blocked: false, reason: null };
  const m = BLOCKED_RE.exec(text);
  if (!m) return { blocked: false, reason: null };
  let reason = (m[1] ?? "").trim();
  if (!reason) {
    const after = text.slice(m.index + m[0].length).split(/\r?\n/);
    reason = (after.find((l) => l.trim()) ?? "").trim();
  }
  return { blocked: true, reason: reason || "\u6210\u5458\u58F0\u660E\u963B\u585E\uFF08\u672A\u5199\u539F\u56E0\uFF09" };
}
function hasReportSection(text) {
  return typeof text === "string" && REPORT_SECTION_RE.test(text);
}
function truncate(s, n = 24) {
  const str3 = String(s);
  return str3.length > n ? str3.slice(0, n) + "\u2026" : str3;
}
var BLOCKED_RE, REPORT_SECTION_RE;
var init_verifier = __esm({
  "src/protocol/verifier.mjs"() {
    BLOCKED_RE = /^[ \t]*BLOCKED:[ \t]*(.*)$/im;
    REPORT_SECTION_RE = /^[ \t]*#{1,6}[ \t]*回报[ \t]*$/m;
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
    policy = {},
    excludeKinds = [],
    excludeDriverIds = [],
    preferDriverId = null,
    circuitOf = () => null
  } = opts;
  const weights = normalizeWeights(policy.weights);
  const maxConcurrent = Number.isFinite(Number(policy.maxConcurrent)) ? Number(policy.maxConcurrent) : 0;
  const requirements = normalizeRequirements(task?.requiredCapabilities);
  const totalWeight = requirements.reduce((s, r) => s + r.weight, 0);
  const rejected = [];
  const candidates = [];
  const excluded = Array.isArray(excludeKinds) ? excludeKinds : [];
  const excludedIds = Array.isArray(excludeDriverIds) ? excludeDriverIds : [];
  for (const driver of drivers) {
    if (excluded.length && excluded.includes(driver.kind)) {
      rejected.push({ driverId: driver.id, reason: `\u5DF2\u6392\u9664\uFF1Akind=${driver.kind}` });
      continue;
    }
    if (excludedIds.includes(driver.id)) {
      rejected.push({ driverId: driver.id, reason: "\u672C\u8F6E\u5DF2\u5360\u7528\uFF08\u5E76\u884C\u8C03\u5EA6\uFF09" });
      continue;
    }
    const caps = normalizeCapabilities(driver.capabilities);
    const circuit = circuitOf(driver.id) ?? null;
    if (circuit?.tripped) {
      const mins = Math.max(1, Math.ceil((circuit.remainingMs ?? 0) / 6e4));
      rejected.push({
        driverId: driver.id,
        reason: `\u5DF2\u7194\u65AD\uFF1A\u989D\u5EA6\u7C7B\u5931\u8D25\uFF08${circuit.reason ?? "\u79EF\u5206/\u989D\u5EA6\u4E0D\u8DB3"}\uFF09\uFF0C\u51B7\u5374\u5269\u4F59\u7EA6 ${mins} \u5206\u949F`
      });
      continue;
    }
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
    const load = Math.max(0, Number(loadOf(driver.id)) || 0);
    const fairness = 1 - FAIRNESS_MAX_PENALTY * (load / (load + FAIRNESS_HALF_LOAD));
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
  const prefer = preferDriverId ? String(preferDriverId) : null;
  candidates.sort((a, b) => {
    if (prefer) {
      const ap = String(a.driver.id) === prefer ? 1 : 0;
      const bp = String(b.driver.id) === prefer ? 1 : 0;
      if (ap !== bp) return bp - ap;
    }
    return b.score - a.score || a.cost - b.cost || String(a.driver.id).localeCompare(String(b.driver.id));
  });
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
var DEFAULT_WEIGHTS, UNPROBED_FACTOR, FAIRNESS_MAX_PENALTY, FAIRNESS_HALF_LOAD, clamp01, round4;
var init_router = __esm({
  "src/controller/router.mjs"() {
    init_task();
    DEFAULT_WEIGHTS = { fit: 0.6, availability: 0.25, cost: 0.15 };
    UNPROBED_FACTOR = 0.75;
    FAIRNESS_MAX_PENALTY = 0.1;
    FAIRNESS_HALF_LOAD = 3;
    clamp01 = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return 1;
      return Math.min(1, Math.max(0, n));
    };
    round4 = (v) => Math.round(v * 1e4) / 1e4;
  }
});

// src/controller/circuitBreaker.mjs
function resolveCooldownMs(explicit, env = process.env) {
  for (const v of [explicit, env?.AGENT_COLLAB_CIRCUIT_COOLDOWN_MS]) {
    if (v === void 0 || v === null || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  return DEFAULT_COOLDOWN_MS;
}
var CREDIT_FAILURE_RE, DEFAULT_COOLDOWN_MS, CircuitBreaker;
var init_circuitBreaker = __esm({
  "src/controller/circuitBreaker.mjs"() {
    CREDIT_FAILURE_RE = /积分|额度|credits|insufficient|quota/i;
    DEFAULT_COOLDOWN_MS = 30 * 60 * 1e3;
    CircuitBreaker = class {
      #tripped = /* @__PURE__ */ new Map();
      // driverId -> {reason, trippedAt, expiresAt, cooldownMs, hits}
      constructor(opts = {}) {
        this.cooldownMs = resolveCooldownMs(opts.cooldownMs, opts.env);
        this.pattern = opts.pattern instanceof RegExp ? opts.pattern : CREDIT_FAILURE_RE;
        this.now = typeof opts.now === "function" ? opts.now : () => Date.now();
      }
      /**
       * 记一次失败。只有失败信息匹配额度模式才熔断；其它失败不影响路由。
       * @returns {{tripped: boolean, matched: boolean, state: object|null}}
       */
      noteFailure(driverId, reason) {
        const text = typeof reason === "string" ? reason : reason?.message ?? String(reason ?? "");
        if (!driverId || !this.pattern.test(text)) return { tripped: false, matched: false, state: null };
        const t = this.now();
        const prev = this.#tripped.get(driverId);
        const state = {
          driverId,
          reason: text.slice(0, 300),
          trippedAt: prev?.trippedAt ?? t,
          expiresAt: t + this.cooldownMs,
          cooldownMs: this.cooldownMs,
          hits: (prev?.hits ?? 0) + 1
        };
        this.#tripped.set(driverId, state);
        return { tripped: true, matched: true, state: this.stateOf(driverId) };
      }
      /**
       * 成功一次即解除自动熔断：额度恢复后不该继续罚它。
       * 手动熔断不解除：那是人下的判断，熔断之前就在跑的任务跑成功，说明不了额度已恢复，
       * 只能等冷却到期或手动解除。
       */
      noteSuccess(driverId) {
        if (this.#tripped.get(driverId)?.manual === true) return false;
        return this.#tripped.delete(driverId);
      }
      /** 读时惰性过期：到期即删，不需要重启也不需要定时器。 */
      stateOf(driverId) {
        const s = this.#tripped.get(driverId);
        if (!s) return null;
        const remainingMs = s.expiresAt - this.now();
        if (remainingMs <= 0) {
          this.#tripped.delete(driverId);
          return null;
        }
        return {
          tripped: true,
          reason: s.reason,
          trippedAt: new Date(s.trippedAt).toISOString(),
          expiresAt: new Date(s.expiresAt).toISOString(),
          cooldownMs: s.cooldownMs,
          remainingMs,
          hits: s.hits,
          manual: s.manual === true
        };
      }
      isTripped(driverId) {
        return this.stateOf(driverId) !== null;
      }
      /** 供 /api/drivers 展示：未熔断的成员返回 {tripped:false}，字段恒在，前端不用判 undefined。 */
      describe(driverId) {
        return this.stateOf(driverId) ?? { tripped: false };
      }
      /**
       * 手动熔断：不等这个成员自己失败一次，由人立刻把它挡住一段时间。
       * 用途是已知的额度不足或行为异常。与自动熔断共用状态和到期规则，解除同样走 reset。
       * @returns {object|null} 熔断后的状态；driverId 为空时返回 null
       */
      trip(driverId, reason, cooldownMs) {
        if (!driverId) return null;
        const n = Number(cooldownMs);
        const ms = Number.isFinite(n) && n > 0 ? Math.floor(n) : this.cooldownMs;
        const t = this.now();
        const why = typeof reason === "string" ? reason.trim().slice(0, 200) : "";
        this.#tripped.set(driverId, {
          driverId,
          reason: `\u624B\u52A8\u7194\u65AD\uFF1A${why || "\u672A\u586B\u5199\u539F\u56E0"}`,
          trippedAt: t,
          expiresAt: t + ms,
          cooldownMs: ms,
          hits: 1,
          manual: true
        });
        return this.stateOf(driverId);
      }
      list() {
        const out = [];
        for (const id of [...this.#tripped.keys()]) {
          const s = this.stateOf(id);
          if (s) out.push({ driverId: id, ...s });
        }
        return out;
      }
      /** 解除熔断（手动或到期后的清理都走这里）。不写盘。不带 driverId 时解除全部。 */
      reset(driverId) {
        if (driverId === void 0) {
          this.#tripped.clear();
          return true;
        }
        return this.#tripped.delete(driverId);
      }
    };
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

// src/controller/Scheduler.mjs
function poolOfDriver(driver) {
  if (!driver) return null;
  if (driver.pool === POOL.GUI || driver.pool === POOL.CLI) return driver.pool;
  const kind = driver.kind;
  return kind === "mock" || kind === "workbuddy-cli" ? POOL.CLI : POOL.GUI;
}
function isFailedStatus(status) {
  return status === "failed" || status === "rejected" || status === "aborted" || status === "blocked" || status === "skipped";
}
var POOL, TaskScheduler;
var init_Scheduler = __esm({
  "src/controller/Scheduler.mjs"() {
    POOL = { GUI: "gui", CLI: "cli" };
    TaskScheduler = class {
      /**
       * @param {object} opts
       * @param {Array} opts.tasks 已规范化的任务
       * @param {(task: object, ctx: {driverId: string|null}) => Promise<object>} opts.execute
       * @param {(task: object) => ({driverId: string|null, pool: string}|null)} opts.preview 路由预览
       * @param {{parallel?: boolean, cliMax?: number, guiMax?: number}} [opts.limits]
       * @param {(task: object, reason: string, upstreamId: string) => object} opts.onSkip 生成 skipped 结果
       * @param {(task: object, waitingFor: string[]) => object} [opts.onWait] 生成「等上游批准」结果
       * @param {(result: object) => void} [opts.onSettled] 每条任务结束后的回调（不等待）
       * @param {(task: object) => boolean} [opts.isWrite] 是否写任务（决定同目录串行）
       * @param {(task: object) => string|null} [opts.workspaceOf]
       */
      constructor(opts) {
        this.tasks = opts.tasks;
        this.execute = opts.execute;
        this.preview = opts.preview;
        this.limits = {
          parallel: opts.limits?.parallel === true,
          cliMax: Math.max(1, Number(opts.limits?.cliMax) || 2),
          guiMax: Math.max(1, Number(opts.limits?.guiMax) || 1)
        };
        this.onSkip = opts.onSkip;
        this.onWait = opts.onWait ?? ((task, waitingFor) => ({
          task,
          status: "pending",
          accepted: false,
          reason: `\u7B49\u4E0A\u6E38\u6279\u51C6\uFF1A${waitingFor.join("\u3001")}`
        }));
        this.onSettled = opts.onSettled ?? (() => {
        });
        this.isWrite = opts.isWrite ?? ((task) => task.permissionNeeded !== "read");
        this.workspaceOf = opts.workspaceOf ?? ((task) => task.workspace ?? null);
      }
      async run() {
        const tasks = this.tasks;
        const n = tasks.length;
        const results = new Array(n).fill(null);
        const indexById = new Map(tasks.map((t, i) => [t.taskId, i]));
        const running = /* @__PURE__ */ new Map();
        const slots = { [POOL.CLI]: 0, [POOL.GUI]: 0 };
        const workspaceUsers = /* @__PURE__ */ new Map();
        const busyDrivers = /* @__PURE__ */ new Set();
        const maxTotal = this.limits.parallel ? this.limits.cliMax + this.limits.guiMax : 1;
        const settledCount = () => results.reduce((s, r) => s + (r ? 1 : 0), 0);
        const depStatus = (id) => {
          const i = indexById.get(id);
          if (i === void 0) return "missing";
          return results[i] ? results[i].status : "waiting";
        };
        outer:
          while (settledCount() < n) {
            let changed = true;
            while (changed) {
              changed = false;
              for (let i = 0; i < n; i++) {
                if (results[i]) continue;
                const deps = Array.isArray(tasks[i].dependsOn) ? tasks[i].dependsOn : [];
                if (!deps.length) continue;
                const statuses = deps.map((d) => ({ id: d, status: depStatus(d) }));
                if (statuses.some((s) => s.status === "waiting")) continue;
                const failed = statuses.find((s) => isFailedStatus(s.status));
                if (failed && tasks[i].onUpstreamFail !== "continue") {
                  results[i] = this.onSkip(tasks[i], `\u4E0A\u6E38 ${failed.id} \u672A\u901A\u8FC7`, failed.id);
                  this.onSettled(results[i]);
                  changed = true;
                }
              }
            }
            const forced = running.size === 0 && settledCount() < n;
            let started = 0;
            for (let i = 0; i < n; i++) {
              if (results[i] || running.has(i)) continue;
              if (running.size >= maxTotal) break;
              const deps = Array.isArray(tasks[i].dependsOn) ? tasks[i].dependsOn : [];
              const depStates = deps.map(depStatus);
              if (depStates.some((s) => s === "waiting")) continue;
              const notDone = depStates.find((s) => s !== "done");
              if (notDone === "pending") continue;
              if (notDone && tasks[i].onUpstreamFail !== "continue") continue;
              const pv = this.preview ? this.preview(tasks[i], { busyDriverIds: [...busyDrivers] }) : null;
              if (!pv && running.size > 0) continue;
              const pool = pv?.pool === POOL.GUI ? POOL.GUI : POOL.CLI;
              const cap = pool === POOL.GUI ? this.limits.guiMax : this.limits.cliMax;
              if (slots[pool] >= cap) continue;
              const ws = this.workspaceOf(tasks[i]);
              const write = this.isWrite(tasks[i]);
              if (write && ws && (workspaceUsers.get(ws) ?? 0) > 0) continue;
              slots[pool] += 1;
              if (write && ws) workspaceUsers.set(ws, (workspaceUsers.get(ws) ?? 0) + 1);
              if (pv?.driverId) busyDrivers.add(pv.driverId);
              started += 1;
              const task = tasks[i];
              const p = Promise.resolve().then(() => this.execute(task, { driverId: pv?.driverId ?? null })).catch((error) => ({
                task,
                status: "failed",
                accepted: false,
                reason: `\u6267\u884C\u5F02\u5E38\uFF1A${error?.message ?? String(error)}`,
                driverId: null
              })).then((r) => {
                results[i] = r;
                this.onSettled(r);
              }).finally(() => {
                slots[pool] -= 1;
                if (write && ws) workspaceUsers.set(ws, Math.max(0, (workspaceUsers.get(ws) ?? 1) - 1));
                if (pv?.driverId) busyDrivers.delete(pv.driverId);
                running.delete(i);
              });
              running.set(i, p);
            }
            if (running.size === 0) {
              if (started === 0) break outer;
              continue;
            }
            await Promise.race([...running.values()]);
          }
        for (let i = 0; i < n; i++) {
          if (results[i]) continue;
          const deps = Array.isArray(tasks[i].dependsOn) ? tasks[i].dependsOn : [];
          const waitingFor = deps.filter((d) => depStatus(d) === "pending");
          results[i] = this.onWait(tasks[i], waitingFor.length ? waitingFor : deps);
          this.onSettled(results[i]);
        }
        return results;
      }
    };
  }
});

// src/controller/CollabController.mjs
import { appendFileSync as appendFileSync2, existsSync as existsSync7, mkdirSync as mkdirSync5, readFileSync as readFileSync5, writeFileSync as writeFileSync4 } from "node:fs";
import { basename, join as join6 } from "node:path";
function createSessionDir(sessionsRoot, label, { create = true } = {}) {
  const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[-:T.Z]/g, "").slice(0, 17);
  const base = `${stamp}-${(label ?? "collab").slice(0, 20)}`;
  let id = base;
  let n = 1;
  while (existsSync7(join6(sessionsRoot, id))) {
    id = `${base}-${n}`;
    n += 1;
  }
  const dir = join6(sessionsRoot, id);
  if (create) mkdirSync5(join6(dir, "artifacts"), { recursive: true });
  return { id, dir, startedAt: (/* @__PURE__ */ new Date()).toISOString() };
}
function serializeResult(r) {
  return {
    taskId: r.task?.taskId ?? r.taskId,
    title: r.task?.title ?? r.title,
    status: r.status,
    accepted: Boolean(r.accepted),
    reason: r.reason ?? null,
    skippedReason: typeof r.skippedReason === "string" && r.skippedReason ? r.skippedReason : null,
    reply: typeof r.reply === "string" && r.reply ? r.reply : null,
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
  const gui = driver?.kind === "doubao" || driver?.kind === "workbuddy" || driver?.kind === "qwenwork";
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
  const pending = results.filter((r) => r.status === TASK_STATUS.PENDING && r.approvalId);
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
  const skipped = results.filter((r) => r.status === TASK_STATUS.SKIPPED);
  if (skipped.length) {
    lines.push(
      "",
      "## \u8DF3\u8FC7\uFF08\u4E0A\u6E38\u672A\u901A\u8FC7\uFF09",
      "",
      "\u8FD9\u4E9B\u4EFB\u52A1\u6CA1\u6709\u6267\u884C\uFF0C\u4E5F\u4E0D\u7B97\u5931\u8D25\uFF1A",
      ""
    );
    for (const s of skipped) {
      lines.push(`- \`${s.task.taskId}\` ${s.task.title} \u2014 ${s.skippedReason ?? s.reason ?? "\u4E0A\u6E38\u672A\u901A\u8FC7"}`);
    }
  }
  const blocked = results.filter((r) => r.status === TASK_STATUS.BLOCKED);
  if (blocked.length) {
    lines.push(
      "",
      "## \u963B\u585E\uFF08\u6210\u5458\u81EA\u8FF0\u5361\u4F4F\uFF0C\u975E\u5931\u8D25\uFF09",
      "",
      "\u8FD9\u4E9B\u4EFB\u52A1\u7684\u6210\u5458\u4E3B\u52A8\u58F0\u660E\u4E86 BLOCKED\uFF0C\u9700\u8981\u4EBA\u5DE5\u770B\u4E00\u773C\u539F\u56E0\uFF0C\u4E0D\u662F\u628A\u6D3B\u505A\u574F\u4E86\uFF1A",
      ""
    );
    for (const b of blocked) {
      lines.push(`- \`${b.task.taskId}\` ${b.task.title} \u2014 ${b.reason ?? "\u672A\u5199\u539F\u56E0"}`);
    }
  }
  lines.push("", "## \u4EA7\u7269", "");
  for (const r of results) {
    const note = r.accepted ? "" : r.status === TASK_STATUS.SKIPPED ? "\uFF08\u8DF3\u8FC7\uFF0C\u672A\u6267\u884C\uFF09" : r.status === TASK_STATUS.BLOCKED ? "\uFF08\u963B\u585E\uFF09" : "\uFF08\u672A\u901A\u8FC7\u9A8C\u6536\uFF09";
    lines.push(`- \`${r.task.outputPath}\`${note}`);
  }
  if (discussion?.plan) {
    lines.push("", "## \u8BA8\u8BBA\u7EC8\u7A3F", "", discussion.plan);
  }
  return lines.join("\n");
}
function buildNoticeText({ objective, results, summaryPath, session, panelUrl }) {
  const ok = results.filter((r) => r.accepted).length;
  const skipped = results.filter((r) => r.status === TASK_STATUS.SKIPPED);
  const total = results.length - skipped.length;
  const pending = results.filter((r) => r.status === TASK_STATUS.PENDING && r.approvalId);
  const lines = [`\u76EE\u6807\uFF1A${objective}`, `\u9A8C\u6536\u901A\u8FC7\uFF1A${ok}/${total}${skipped.length ? `\uFF0C\u8DF3\u8FC7 ${skipped.length}` : ""}`];
  if (pending.length) {
    lines.push(`\u5F85\u6279\u51C6\uFF08${pending.length}\uFF09\uFF1A${pending.map((p) => p.task.title).join("\u3001")}`);
    if (panelUrl) {
      const link = session?.id ? `${panelUrl.replace(/\/+$/, "")}/#session=${session.id}` : panelUrl;
      lines.push(`\u6279\u51C6\u5165\u53E3\uFF1A${link}`);
    } else if (session) {
      lines.push(`\u6279\u51C6\u5165\u53E3\uFF1A${session.dir}\uFF08cli approve / reject\uFF09`);
    }
  }
  const failed = results.filter((r) => !r.accepted && r.status !== TASK_STATUS.PENDING && r.status !== TASK_STATUS.SKIPPED);
  if (failed.length) lines.push(`\u672A\u901A\u8FC7\uFF1A${failed.map((f) => `${f.task.title}\uFF08${f.reason}\uFF09`).join("\u3001")}`);
  if (skipped.length) lines.push(`\u8DF3\u8FC7\uFF1A${skipped.map((s) => s.task.title).join("\u3001")}`);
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
    init_circuitBreaker();
    init_approvals();
    init_Scheduler();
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
        this.schedulerLimits = {
          parallel: opts.scheduler?.parallel === true,
          cliMax: Math.max(1, Number(opts.scheduler?.cliMax) || 2),
          guiMax: Math.max(1, Number(opts.scheduler?.guiMax) || 1)
        };
        this.circuit = opts.circuit ?? new CircuitBreaker({
          cooldownMs: this.routePolicy.circuitCooldownMs ?? opts.circuitCooldownMs
        });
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
       * @param {{id: string, dir: string, startedAt: string}} [input.session] 预建会话（S1 工作台钩子：
       *   派单接口要先同步返回 sessionId，故允许外部用 createSessionDir 建好目录再传入；不给则内部自建）
       * @param {boolean} [input.approveIrreversible] 粗粒度放行全部不可逆动作（建议改用 resume 逐条批准）
       * @param {string|Function} [input.driverId] 指定成员：整张单共用一个成员编号；也可以是「任务 → 成员编号或 null」的函数，按任务分别指定
       * @param {{beforeAssign?: Function, afterTask?: Function}} [input.hooks] 可选挂钩，默认不执行任何操作：
       *   beforeAssign({task, driver, session}) 在成员接单之前调用，可以返回一个替换后的任务（例如指令前面带上进度摘要）；
       *   afterTask({task, result, session}) 在每条任务结束后调用，不等待
       */
      async run(input) {
        const started = Date.now();
        const session = input.session ?? this.#createSession(input.sessionLabel);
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
        validateTaskGraph(tasks);
        writeFileSync4(join6(session.dir, "tasks.json"), JSON.stringify(tasks, null, 2), "utf8");
        ledger({ step: "tasks.decomposed", count: tasks.length });
        const preferOf = (task) => (typeof input.driverId === "function" ? input.driverId(task) : input.driverId) ?? null;
        const results = await new TaskScheduler({
          tasks,
          limits: this.schedulerLimits,
          preview: (task, ctx = {}) => {
            const d = this.previewRoute(task, input.excludeKinds, preferOf(task), ctx.busyDriverIds ?? []);
            return { driverId: d.picked?.driver?.id ?? null, pool: poolOfDriver(d.picked?.driver) ?? "cli" };
          },
          execute: (task, ctx) => this.#executeOne(task, session, ledger, {
            ...input,
            // 预览已经算过会派给谁：锁住它，避免并行时同一成员被两条任务同时挑中
            driverId: ctx.driverId ?? preferOf(task)
          }),
          onSkip: (task, reason, upstreamId) => {
            ledger({ step: "task.skipped", taskId: task.taskId, upstreamId, reason });
            this.onEvent({ type: "task.skipped", taskId: task.taskId, upstreamId, reason, sessionId: session.id });
            return {
              task,
              status: TASK_STATUS.SKIPPED,
              accepted: false,
              reason,
              skippedReason: reason,
              driverId: null
            };
          },
          onWait: (task, waitingFor) => ({
            task,
            status: TASK_STATUS.PENDING,
            accepted: false,
            reason: `\u7B49\u4E0A\u6E38\u6279\u51C6\uFF1A${waitingFor.join("\u3001")}`,
            driverId: null
          }),
          onSettled: (r) => this.#afterTask(r, session, ledger, input)
        }).run();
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
        const skipped = results.filter((r) => r.status === TASK_STATUS.SKIPPED);
        const effectiveTotal = results.length - skipped.length;
        const pending = results.filter((r) => r.status === TASK_STATUS.PENDING && r.approvalId);
        const allOk = pending.length === 0 && okCount === effectiveTotal;
        const kind = pending.length ? "approval" : allOk ? "done" : "partial";
        await this.notifier.send({
          kind,
          title: pending.length ? `\u6709 ${pending.length} \u4E2A\u4EFB\u52A1\u5F85\u4F60\u6279\u51C6` : `\u534F\u4F5C\u5B8C\u6210\uFF08${okCount}/${effectiveTotal} \u901A\u8FC7\u9A8C\u6536${skipped.length ? `\uFF0C\u8DF3\u8FC7 ${skipped.length}` : ""}\uFF09`,
          text: buildNoticeText({ objective: input.objective, results, summaryPath, session, panelUrl: this.notifier.panelUrl }),
          meta: { session: session.id, okCount, total: effectiveTotal, pending: pending.length, skipped: skipped.length }
        });
        ledger({ step: "summary.written", path: summaryPath, okCount, total: effectiveTotal, skipped: skipped.length });
        return {
          ok: allOk,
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
       * @param {string[]} [input.excludeKinds] 同 run：要排除的成员类型。不传表示不排除（保持原来的行为）
       * @param {string|Function} [input.driverId] 同 run：指定成员，可以是「任务 → 成员编号」的函数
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
          this.onEvent({ type: "approval.decided", taskId: rec.taskId, status: rec.status, sessionId: session.id });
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
            this.onEvent({ type: "task.rejected", taskId: task.taskId, sessionId: session.id });
            continue;
          }
          if (rec.status === APPROVAL_STATUS.APPROVED) approvedIds.add(task.taskId);
        }
        const statusOf = (id) => byId.has(id) ? byId.get(id).status : "waiting";
        const markSkipped = (task, reason, upstreamId) => {
          ledger({ step: "task.skipped", taskId: task.taskId, upstreamId, reason });
          this.onEvent({ type: "task.skipped", taskId: task.taskId, upstreamId, reason, sessionId: session.id });
          return {
            taskId: task.taskId,
            title: task.title,
            status: TASK_STATUS.SKIPPED,
            accepted: false,
            reason,
            skippedReason: reason,
            driverId: null
          };
        };
        let progressed = true;
        while (progressed) {
          progressed = false;
          for (const task of tasks) {
            const existing = byId.get(task.taskId);
            if (existing && existing.status !== TASK_STATUS.PENDING) continue;
            const deps = Array.isArray(task.dependsOn) ? task.dependsOn : [];
            const depStatuses = deps.map(statusOf);
            if (depStatuses.some((s) => s === "waiting")) continue;
            const failed = deps.find((d, i) => isFailedStatus(depStatuses[i]));
            if (failed && task.onUpstreamFail !== "continue") {
              byId.set(task.taskId, markSkipped(task, `\u4E0A\u6E38 ${failed} \u672A\u901A\u8FC7`, failed));
              progressed = true;
              continue;
            }
            if (depStatuses.some((s) => s === "pending")) continue;
            if (!approvedIds.has(task.taskId)) continue;
            ledger({ step: "task.approved-run", taskId: task.taskId });
            const r = await this.#executeOne(task, session, ledger, {
              approvedTaskIds: approvedIds,
              pollIntervalMs,
              hooks: input.hooks,
              // 续跑时沿用派单时的成员指定（含按任务的位置），否则批准后重跑的任务会换人
              excludeKinds: input.excludeKinds,
              driverId: input.driverId
            });
            byId.set(task.taskId, serializeResult(r));
            this.#afterTask(r, session, ledger, input);
            progressed = true;
          }
        }
        const results = tasks.map((task) => {
          const r = byId.get(task.taskId);
          if (r) return { ...r, task };
          const deps = Array.isArray(task.dependsOn) ? task.dependsOn : [];
          const waiting = deps.filter((d) => statusOf(d) === "pending");
          return {
            task,
            status: TASK_STATUS.PENDING,
            accepted: false,
            driverId: null,
            reason: waiting.length ? `\u7B49\u4E0A\u6E38\u6279\u51C6\uFF1A${waiting.join("\u3001")}` : "\u4ECD\u672A\u6279\u51C6"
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
        const skipped = results.filter((r) => r.status === TASK_STATUS.SKIPPED);
        const effectiveTotal = results.length - skipped.length;
        const stillPending = results.filter((r) => r.status === TASK_STATUS.PENDING && r.approvalId);
        const allOk = stillPending.length === 0 && okCount === effectiveTotal;
        await this.notifier.send({
          kind: stillPending.length ? "approval" : allOk ? "done" : "partial",
          title: `\u7EED\u8DD1\u5B8C\u6210\uFF08${okCount}/${effectiveTotal} \u901A\u8FC7\u9A8C\u6536${skipped.length ? `\uFF0C\u8DF3\u8FC7 ${skipped.length}` : ""}\uFF09`,
          text: buildNoticeText({ objective: meta.objective ?? "", results, summaryPath, session, panelUrl: this.notifier.panelUrl }),
          meta: { session: session.id, okCount, total: effectiveTotal, pending: stillPending.length, skipped: skipped.length }
        });
        ledger({ step: "resume.done", okCount, total: effectiveTotal, pending: stillPending.length, skipped: skipped.length });
        return {
          ok: allOk,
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
          this.onEvent({ type: "task.pending", taskId: task.taskId, approvalId: rec.approvalId, sessionId: session.id });
          return {
            task,
            status: TASK_STATUS.PENDING,
            accepted: false,
            reason: "\u4E0D\u53EF\u9006\u52A8\u4F5C\u5F85\u4EBA\u5DE5\u6279\u51C6",
            approvalId: rec.approvalId
          };
        }
        const prefer = typeof input.driverId === "function" ? input.driverId(task) : input.driverId;
        const decision = this.#route(task, input.excludeKinds, prefer);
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
        this.onEvent({ type: "task.assigned", taskId: task.taskId, driver: driver.id, score: decision.picked.score, sessionId: session.id });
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
            handle = await driver.assign(await this.#beforeAssign(task, driver, session, ledger, input));
          } catch (error) {
            ledger({ step: "task.assign-failed", taskId: task.taskId, error: error.message });
            const reason = `\u6D3E\u5355\u5931\u8D25\uFF1A${error.message}`;
            this.#noteCircuit(driver, reason, session, task);
            return {
              task,
              status: TASK_STATUS.FAILED,
              accepted: false,
              reason,
              driverId: driver.id,
              routing
            };
          }
          const poll = await waitForResult(driver, handle, {
            timeoutMs: task.deadlineMs,
            intervalMs: input.pollIntervalMs ?? 500,
            onTick: (r, elapsed) => this.onEvent({ type: "task.tick", taskId: task.taskId, elapsed, status: r?.status, sessionId: session.id })
          });
          const status = normalizeStatus(poll?.status);
          if (status !== "done") {
            ledger({ step: "task.failed", taskId: task.taskId, detail: poll?.message, timeout: Boolean(poll?.timeout), ...costFields(driver, poll) });
            this.onEvent({ type: "task.failed", taskId: task.taskId, sessionId: session.id });
            const reason = poll?.message ?? "\u6267\u884C\u5931\u8D25";
            this.#noteCircuit(driver, reason, session, task);
            return {
              task,
              status: TASK_STATUS.FAILED,
              accepted: false,
              reason,
              handle,
              driverId: driver.id,
              routing
            };
          }
          const reply = String(poll?.text ?? poll?.pageTail ?? "").trim().slice(0, 4e3);
          const check = verify(task);
          ledger({
            step: "task.verified",
            taskId: task.taskId,
            ok: check.ok,
            verdict: check.verdict,
            checks: check.checks,
            ...costFields(driver, poll)
          });
          this.onEvent({ type: "task.verified", taskId: task.taskId, ok: check.ok, sessionId: session.id });
          if (check.reportMissing) {
            ledger({
              step: "artifact.report-format-missing",
              level: "warning",
              taskId: task.taskId,
              path: task.outputPath,
              detail: "\u4EA7\u7269\u7F3A\u5C11\u300C## \u56DE\u62A5\u300D\u4E00\u8282\uFF08\u7ED3\u8BBA/\u9057\u7559\uFF09\uFF0C\u4E0D\u5F71\u54CD\u9A8C\u6536"
            });
          }
          if (check.blocked) {
            const reason = check.blockedReason ?? "\u6210\u5458\u58F0\u660E\u963B\u585E";
            ledger({
              step: "task.blocked",
              taskId: task.taskId,
              reason,
              acceptanceOk: check.ok,
              ...costFields(driver, poll)
            });
            this.onEvent({ type: "task.blocked", taskId: task.taskId, reason, sessionId: session.id });
            return {
              task,
              status: TASK_STATUS.BLOCKED,
              accepted: false,
              reason,
              reply: reply || null,
              verification: check,
              handle,
              driverId: driver.id,
              routing,
              driverMeta: poll?.driverMeta ?? null,
              elapsedMs: poll?.elapsedMs ?? null,
              ...costFields(driver, poll)
            };
          }
          if (check.ok) this.circuit.noteSuccess(driver.id);
          else this.#noteCircuit(driver, check.verdict, session, task);
          return {
            task,
            status: check.ok ? TASK_STATUS.DONE : TASK_STATUS.REJECTED,
            accepted: check.ok,
            reason: check.ok ? "\u9A8C\u6536\u901A\u8FC7" : check.verdict,
            reply: reply || null,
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
       * 成员接单之前的挂钩（可选）。面板用它把进度摘要放到指令前面。
       * 挂钩出错时照原任务派单并留痕：摘要只是辅助信息，不能因为拿不到就不派活。
       * 返回的只用于下发给成员，验收、账本、结果里记的仍是原任务。
       */
      async #beforeAssign(task, driver, session, ledger, input) {
        const hook = input?.hooks?.beforeAssign;
        if (typeof hook !== "function") return task;
        try {
          const out = await hook({ task, driver, session });
          return out && typeof out === "object" ? out : task;
        } catch (error) {
          ledger({ step: "task.context-failed", level: "warning", taskId: task.taskId, error: error?.message ?? String(error) });
          return task;
        }
      }
      /** 每条任务结束后的挂钩（可选）。不等待，出错只留痕。 */
      #afterTask(result, session, ledger, input) {
        const hook = input?.hooks?.afterTask;
        if (typeof hook !== "function") return;
        try {
          const out = hook({ task: result.task, result, session });
          if (out && typeof out.then === "function") {
            out.then(void 0, (error) => {
              ledger({ step: "task.after-hook-failed", level: "warning", taskId: result?.task?.taskId, error: error?.message ?? String(error) });
            });
          }
        } catch (error) {
          ledger({ step: "task.after-hook-failed", level: "warning", taskId: result?.task?.taskId, error: error?.message ?? String(error) });
        }
      }
      /**
       * 三因子路由：能力匹配 → 可用性 → 成本。
       * 硬约束（缺能力/能力不足/探活失败/并发满）先行淘汰，分数只在合格者之间排序。
       * 打分逻辑在 router.mjs，这里只负责把运行时状态喂进去并记负载。
       */
      #route(task, excludeKinds = [], preferDriverId = null) {
        const decision = rankCandidates({
          task,
          drivers: this.drivers,
          healthOf: (id) => this.#healthCache.get(id) ?? null,
          loadOf: (id) => this.#load.get(id) ?? 0,
          inFlightOf: (id) => this.#inFlight.get(id) ?? 0,
          policy: this.routePolicy,
          excludeKinds,
          preferDriverId,
          circuitOf: (id) => this.circuit.stateOf(id)
        });
        if (decision.picked) {
          const id = decision.picked.driver.id;
          this.#load.set(id, (this.#load.get(id) ?? 0) + 1);
        }
        return decision;
      }
      /** 只做打分不派单，供 CLI/面板预览「这次会派给谁」。 */
      previewRoute(task, excludeKinds = [], preferDriverId = null, excludeDriverIds = []) {
        return rankCandidates({
          task,
          drivers: this.drivers,
          healthOf: (id) => this.#healthCache.get(id) ?? null,
          loadOf: (id) => this.#load.get(id) ?? 0,
          inFlightOf: (id) => this.#inFlight.get(id) ?? 0,
          policy: this.routePolicy,
          excludeKinds,
          excludeDriverIds,
          preferDriverId,
          circuitOf: (id) => this.circuit.stateOf(id)
        });
      }
      /** 探活所有 driver，供调用方提前判断可用性。 */
      async probeDrivers() {
        const out = [];
        for (const driver of this.drivers) {
          const circuit = this.circuit.describe(driver.id);
          try {
            const h = await driver.health();
            this.#healthCache.set(driver.id, h);
            out.push({ id: driver.id, kind: driver.kind, cost: driver.cost, ...h, circuit });
          } catch (error) {
            const h = { ok: false, detail: error.message };
            this.#healthCache.set(driver.id, h);
            out.push({ id: driver.id, kind: driver.kind, cost: driver.cost, ...h, circuit });
          }
        }
        return out;
      }
      /**
       * 失败信息命中额度模式才熔断，并留痕（账本 + SSE）。
       * 只改内存状态，不写 config、不做持久化禁用。
       */
      #noteCircuit(driver, reason, session, task) {
        let r;
        try {
          r = this.circuit.noteFailure(driver.id, reason);
        } catch {
          return;
        }
        if (!r?.tripped) return;
        try {
          this.#ledger(session, {
            step: "driver.circuit-tripped",
            taskId: task?.taskId,
            driverId: driver.id,
            reason: r.state?.reason,
            expiresAt: r.state?.expiresAt,
            cooldownMs: r.state?.cooldownMs
          });
          this.onEvent({
            type: "driver.circuit-tripped",
            sessionId: session?.id,
            driverId: driver.id,
            reason: r.state?.reason,
            expiresAt: r.state?.expiresAt
          });
        } catch {
        }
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
        return createSessionDir(this.sessionsRoot, label);
      }
      #ledger(session, entry) {
        const line = JSON.stringify({ at: (/* @__PURE__ */ new Date()).toISOString(), ...entry });
        appendFileSync2(join6(session.dir, "ledger.jsonl"), line + "\n", "utf8");
        this.onEvent({ type: "ledger.append", sessionId: session.id, entry: { at: (/* @__PURE__ */ new Date()).toISOString(), ...entry } });
      }
    };
  }
});

// src/panel/activity.mjs
import { appendFileSync as appendFileSync3, existsSync as existsSync8, readFileSync as readFileSync6, readdirSync, statSync as statSync5 } from "node:fs";
import { createHash as createHash3 } from "node:crypto";
import { execFile } from "node:child_process";
import { join as join7, relative, resolve as resolve2 } from "node:path";
import { promisify } from "node:util";
function hhmm(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}
function appendActivity(sessionDir, record) {
  if (!sessionDir || typeof sessionDir !== "string") throw new Error("appendActivity \u9700\u8981\u4F1A\u8BDD\u76EE\u5F55");
  if (!record || typeof record !== "object" || !KINDS.has(record.kind)) {
    throw new Error(`\u672A\u77E5\u7684\u52A8\u6001\u7C7B\u578B\uFF1A${record?.kind ?? "(\u7A7A)"}`);
  }
  const line = JSON.stringify({ at: (/* @__PURE__ */ new Date()).toISOString(), ...record }) + "\n";
  appendFileSync3(join7(sessionDir, ACTIVITY_FILE), line, "utf8");
  return record;
}
function readActivity(sessionDir) {
  const file = join7(sessionDir, ACTIVITY_FILE);
  if (!existsSync8(file)) return [];
  const out = [];
  for (const line of readFileSync6(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      if (rec && typeof rec === "object") out.push(rec);
    } catch {
    }
  }
  return out;
}
function extractConclusion(text) {
  if (typeof text !== "string" || !text) return "";
  const lines = text.split(/\r?\n/);
  let inside2 = false;
  for (const line of lines) {
    if (/^#{1,6}\s*回报/.test(line.trim())) {
      inside2 = true;
      continue;
    }
    if (inside2 && /^#{1,6}\s/.test(line.trim())) break;
    if (!inside2) continue;
    const m = line.match(/^\s*(?:[-*]\s*)?(?:\*\*)?结论(?:\*\*)?\s*[:：]\s*(.+)$/);
    if (m) return m[1].trim().replace(/\*\*/g, "").slice(0, 200);
  }
  return "";
}
function scopeOf(task, sessionDir) {
  const workspace = task?.workspace ? resolve2(task.workspace) : join7(sessionDir, "artifacts");
  const allowedPaths = Array.isArray(task?.allowedPaths) ? task.allowedPaths.map(toPosix) : [];
  const rel = toPosix(relative(workspace, sessionDir));
  const ignore = rel && !rel.startsWith("..") ? [`${rel.replace(/\/+$/, "")}/`] : [];
  return { workspace, allowedPaths, ignore, explicit: Boolean(task?.workspace) };
}
function isIgnored(path, ignore) {
  return ignore.some((pre) => path === pre || path.startsWith(pre));
}
function countLines(buf) {
  if (buf.length === 0) return 0;
  if (buf.subarray(0, 8e3).includes(0)) return null;
  let lines = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] === 10) lines++;
  return buf[buf.length - 1] === 10 ? lines : lines + 1;
}
function readSmall(abs, budget) {
  const st = statSync5(abs, { throwIfNoEntry: false });
  if (!st || !st.isFile()) return null;
  if (st.size > MAX_HASH_BYTES || budget.left <= 0) {
    return { hash: `size:${st.size}`, lines: null };
  }
  try {
    const buf = readFileSync6(abs);
    budget.left -= buf.length;
    return { hash: createHash3("sha1").update(buf).digest("hex"), lines: countLines(buf) };
  } catch {
    return null;
  }
}
async function snapshotGit(scope) {
  const { workspace } = scope;
  let top = scope.repo?.top;
  let prefix = scope.repo?.prefix;
  if (top === void 0) {
    const out = (await execFileAsync("git", ["-C", workspace, "rev-parse", "--show-toplevel", "--show-prefix"], GIT_OPTS)).stdout.split(/\r?\n/);
    top = toPosix((out[0] ?? "").trim());
    prefix = toPosix((out[1] ?? "").trim());
  }
  const run = (args) => execFileAsync("git", ["-c", "core.quotepath=false", "-C", top, ...args], GIT_OPTS);
  const pathspec = prefix ? [prefix.replace(/\/$/, "")] : ["."];
  const toRel = (raw) => {
    const p = toPosix(raw.trim());
    if (prefix && !p.startsWith(prefix)) return null;
    return prefix ? p.slice(prefix.length) : p;
  };
  const statusOf = (xy) => {
    const [x, y] = xy;
    if (y === "D") return "D";
    if (x === "?" || y === "?") return "?";
    if (x === "A" || y === "A") return "A";
    if (x === "D") return "D";
    return "M";
  };
  const files = /* @__PURE__ */ new Map();
  const renames = /* @__PURE__ */ new Map();
  let truncated = false;
  let commit = null;
  let trackedChanged = false;
  const { stdout: statusOut } = await run(["status", "--porcelain=v2", "--branch", "-uall", "--", ...pathspec]);
  for (const line of statusOut.split(/\r?\n/)) {
    if (!line) continue;
    const kind = line[0];
    if (kind === "#") {
      if (line.startsWith("# branch.oid ")) {
        const oid = line.slice("# branch.oid ".length).trim();
        commit = oid && oid !== "(initial)" ? oid.slice(0, 7) : null;
      }
      continue;
    }
    let status;
    let raw;
    let renamedFrom = null;
    if (kind === "?") {
      status = "?";
      raw = line.slice(2);
    } else if (kind === "1" || kind === "u") {
      const parts = line.split(" ");
      status = statusOf(parts[1] ?? "");
      raw = parts.slice(kind === "1" ? 8 : 10).join(" ");
    } else if (kind === "2") {
      const rest2 = line.split(" ").slice(9).join(" ");
      const tab = rest2.indexOf("	");
      status = statusOf(line.split(" ")[1] ?? "");
      raw = tab < 0 ? rest2 : rest2.slice(0, tab);
      renamedFrom = tab < 0 ? null : toRel(rest2.slice(tab + 1));
    } else {
      continue;
    }
    const path = toRel(raw);
    if (!path || isIgnored(path, scope.ignore)) continue;
    if (files.size >= MAX_SNAPSHOT_FILES) {
      truncated = true;
      break;
    }
    if (status !== "?") trackedChanged = true;
    files.set(path, { status, added: null, deleted: null, lines: null });
    if (renamedFrom) renames.set(path, renamedFrom);
  }
  if (trackedChanged) {
    try {
      const { stdout: numOut } = await run(["diff", "--numstat", "HEAD", "--", ...pathspec]);
      for (const line of numOut.split(/\r?\n/)) {
        const [a, d, raw] = line.split("	");
        if (raw === void 0) continue;
        const moved = /^(.*)\{.* => (.*)\}(.*)$/.exec(raw);
        const p = moved ? `${moved[1]}${moved[2]}${moved[3]}` : raw;
        const entry = files.get(toRel(p));
        if (!entry) continue;
        if (a === "-" || d === "-") {
          entry.binary = true;
          continue;
        }
        entry.added = Number(a) || 0;
        entry.deleted = Number(d) || 0;
      }
    } catch {
    }
  }
  const budget = { left: MAX_TOTAL_HASH_BYTES };
  for (const [path, entry] of files) {
    if (entry.status !== "?") continue;
    const info = readSmall(join7(workspace, path), budget);
    if (info) entry.lines = info.lines;
  }
  return { mode: "git", root: top, prefix, files, renames, commit, truncated, error: null };
}
function snapshotHash(scope) {
  const { workspace } = scope;
  const files = /* @__PURE__ */ new Map();
  const budget = { left: MAX_TOTAL_HASH_BYTES };
  let truncated = false;
  let visited = 0;
  const add = (rel, abs) => {
    const info = readSmall(abs, budget);
    if (!info) return true;
    if (files.size >= MAX_SNAPSHOT_FILES) {
      truncated = true;
      return false;
    }
    files.set(rel, { status: "?", hash: info.hash, lines: info.lines });
    return true;
  };
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (++visited > MAX_WALK_ENTRIES) {
        truncated = true;
        return;
      }
      if (ent.isSymbolicLink()) continue;
      const abs = join7(dir, ent.name);
      const rel = toPosix(relative(workspace, abs));
      if (isIgnored(rel, scope.ignore)) continue;
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) walk(abs);
        continue;
      }
      if (!add(rel, abs)) return;
    }
  };
  walk(workspace);
  return { mode: "hash", root: workspace, files, commit: null, truncated, error: null };
}
async function takeSnapshot(scope) {
  const { workspace } = scope;
  let st = null;
  try {
    st = statSync5(workspace, { throwIfNoEntry: false });
  } catch {
    st = null;
  }
  if (!st || !st.isDirectory()) {
    return { mode: null, root: workspace, files: /* @__PURE__ */ new Map(), commit: null, truncated: false, error: `\u6539\u52A8\u76EE\u5F55\u4E0D\u5B58\u5728\u6216\u4E0D\u662F\u76EE\u5F55\uFF1A${workspace}` };
  }
  try {
    return await snapshotGit(scope);
  } catch (gitError) {
    const fallbackReason = gitError?.code === "ENOENT" ? "\u672C\u673A\u6CA1\u6709 git\uFF0C\u6539\u7528\u6587\u4EF6\u54C8\u5E0C" : `\u6539\u52A8\u76EE\u5F55\u6309 git \u8BFB\u53D6\u5931\u8D25\uFF08${String(gitError?.stderr ?? gitError?.message ?? "").trim().split("\n")[0].slice(0, 120)}\uFF09\uFF0C\u6539\u7528\u6587\u4EF6\u54C8\u5E0C`;
    try {
      return { ...snapshotHash(scope), fallbackReason };
    } catch (error) {
      return { mode: null, root: workspace, files: /* @__PURE__ */ new Map(), commit: null, truncated: false, error: `${fallbackReason}\uFF1B\u54C8\u5E0C\u91C7\u96C6\u4E5F\u5931\u8D25\uFF1A${error?.message ?? String(error)}` };
    }
  }
}
function inScope(path, allowedPaths) {
  if (!allowedPaths?.length) return true;
  return allowedPaths.some((p) => path === p || path.startsWith(`${p}/`));
}
function diffSnapshots(before, after, allowedPaths = []) {
  const files = [];
  const outOfScope = [];
  const renamedFrom = new Map(after?.renames ?? []);
  const renamedAway = new Set(renamedFrom.values());
  const linesOf = (e) => e.added ?? e.lines ?? 0;
  const live = (e) => e.status !== "D";
  const keys = /* @__PURE__ */ new Set([...before?.files?.keys() ?? [], ...after?.files?.keys() ?? []]);
  for (const path of keys) {
    const b = before?.files?.get(path) ?? null;
    const a = after?.files?.get(path) ?? null;
    let change = null;
    if (b && !a) {
      if (after?.mode === "git") {
        if (renamedAway.has(path)) continue;
        change = { path, status: "reverted", added: 0, deleted: 0 };
      } else {
        change = { path, status: "deleted", added: 0, deleted: b.lines ?? 0 };
      }
    } else if (!b && a) {
      if (!live(a)) change = { path, status: "deleted", added: 0, deleted: 0 };
      else if (renamedFrom.has(path)) change = { path, status: "renamed", from: renamedFrom.get(path), added: a.added ?? 0, deleted: a.deleted ?? 0 };
      else change = { path, status: a.status === "A" || a.status === "?" ? "added" : "modified", added: a.added ?? a.lines ?? 0, deleted: a.deleted ?? 0 };
    } else if (b && a) {
      if (after?.mode === "git") {
        if (live(b) !== live(a) || linesOf(a) !== linesOf(b) || (a.deleted ?? 0) !== (b.deleted ?? 0)) {
          if (!live(a)) change = { path, status: "deleted", added: 0, deleted: 0 };
          else if (!live(b)) change = { path, status: "added", added: linesOf(a), deleted: 0 };
          else change = { path, status: "modified", added: Math.max(0, linesOf(a) - linesOf(b)), deleted: Math.max(0, (a.deleted ?? 0) - (b.deleted ?? 0)) };
        }
      } else if (b.hash !== a.hash) {
        change = {
          path,
          status: "modified",
          added: Math.max(0, (a.lines ?? 0) - (b.lines ?? 0)),
          deleted: Math.max(0, (b.lines ?? 0) - (a.lines ?? 0))
        };
      }
    }
    if (!change) continue;
    if (inScope(path, allowedPaths)) files.push(change);
    else outOfScope.push(path);
  }
  const byPath = (x, y) => x.path.localeCompare(y.path);
  files.sort(byPath);
  outOfScope.sort((x, y) => x.localeCompare(y));
  return { files, outOfScope };
}
function formatChange(change) {
  const name = change.path;
  if (change.status === "added") return `${name}\uFF08\u65B0\u589E${change.added ? ` ${change.added} \u884C` : ""}\uFF09`;
  if (change.status === "deleted") return `${name}\uFF08\u5220\u9664\uFF09`;
  if (change.status === "reverted") return `${name}\uFF08\u5DF2\u8FD8\u539F\uFF09`;
  if (change.status === "renamed") {
    return `${name}\uFF08\u7531 ${change.from} \u6539\u540D${change.added || change.deleted ? `\uFF0C\u53E6\u6709\u4FEE\u6539 +${change.added} \u2212${change.deleted}` : ""}\uFF09`;
  }
  return `${name}\uFF08\u4FEE\u6539 +${change.added} \u2212${change.deleted}\uFF09`;
}
function withSummary(task, summary) {
  if (!summary) return task;
  return { ...task, brief: `${summary}

---

${task.brief}` };
}
function renderTaskBlock({ task, rec }, { foldFiles, withConclusion }) {
  const label = rec.kind === "change" ? rec.acceptance === "passed" ? "\u9A8C\u6536\u901A\u8FC7" : "\u9A8C\u6536\u4E0D\u901A\u8FC7" : rec.kind === "blocked" ? `\u53D7\u963B\uFF1A${rec.summary ?? "\u672A\u5199\u539F\u56E0"}` : `\u5931\u8D25\uFF1A${rec.summary ?? "\u672A\u5199\u539F\u56E0"}`;
  const lines = [`- ${task.taskId} ${task.title}\uFF08${rec.actor ?? "\u65E0\u6210\u5458"}\uFF0C${hhmm(rec.at)}\uFF0C${label}\uFF09`];
  if (rec.collectError) lines.push("  \u6539\u52A8\uFF1A\u91C7\u96C6\u5931\u8D25\uFF1A" + rec.collectError);
  else if (rec.files?.length) {
    lines.push(`  \u6539\u52A8\uFF1A${foldFiles && rec.files.length > 5 ? `\u5171 ${rec.files.length} \u4E2A\u6587\u4EF6\uFF0C\u524D 5 \u4E2A\uFF1A${rec.files.slice(0, 5).map(formatChange).join("\u3001")}` : rec.files.map(formatChange).join("\u3001")}`);
  }
  if (rec.outOfScope?.length) lines.push(`  \u26A0 \u6539\u4E86\u5141\u8BB8\u8303\u56F4\u4E4B\u5916\u7684\u6587\u4EF6\uFF1A${rec.outOfScope.join("\u3001")}`);
  if (withConclusion && rec.kind === "change") lines.push(`  \u7ED3\u8BBA\uFF1A${rec.summary || "\u672A\u63D0\u4F9B\u8BF4\u660E"}`);
  if (withConclusion && rec.reportPath) lines.push(`  \u62A5\u544A\uFF1A${rec.reportPath}`);
  return lines.join("\n");
}
function buildSummary({ objective, tasks = [], activity = [], currentTaskId = null }) {
  const settled = /* @__PURE__ */ new Map();
  const notes = [];
  for (const rec of activity) {
    if (rec.kind === "change" || rec.kind === "blocked" || rec.kind === "failed") settled.set(rec.taskId, rec);
    else if (rec.kind === "decision" && rec.decision === "reject") {
      settled.set(rec.taskId, { kind: "failed", at: rec.at, actor: rec.actor, summary: `\u4EBA\u5DE5\u62D2\u7EDD${rec.summary ? `\uFF1A${rec.summary}` : ""}` });
    } else if (rec.kind === "note") notes.push(rec);
  }
  const done = [];
  const problems = [];
  for (const task of tasks) {
    const rec = settled.get(task.taskId);
    if (!rec) continue;
    (rec.kind === "change" ? done : problems).push({ task, rec });
  }
  const rest2 = tasks.filter((t) => !settled.has(t.taskId));
  const approved = new Set(activity.filter((r) => r.kind === "decision" && r.decision === "approve").map((r) => r.taskId));
  const current = tasks.find((t) => t.taskId === currentTaskId) ?? null;
  if (!done.length && !problems.length && !notes.length && !current?.workspace && !current?.allowedPaths?.length) return "";
  const render = ({ foldFiles, withConclusion }) => {
    const lines = [SUMMARY_HEAD, `\u4F1A\u8BDD\u76EE\u6807\uFF1A${objective || "\uFF08\u672A\u8BB0\u5F55\uFF09"}`];
    lines.push("\u5DF2\u5B8C\u6210\uFF1A");
    if (!done.length) lines.push("\uFF08\u8FD8\u6CA1\u6709\uFF09");
    for (const item of done) lines.push(renderTaskBlock(item, { foldFiles, withConclusion }));
    if (problems.length) {
      lines.push("\u53D7\u963B\u6216\u5931\u8D25\uFF1A");
      for (const item of problems) lines.push(renderTaskBlock(item, { foldFiles, withConclusion }));
    }
    const parts = [];
    for (const t of rest2) {
      let tag = "\u672A\u6D3E";
      if (t.taskId === currentTaskId) tag = "\u672C\u6B21\u6D3E\u7ED9\u4F60";
      else if (approved.has(t.taskId)) tag = "\u5DF2\u6279\u51C6\uFF0C\u5F85\u7EED\u8DD1";
      parts.push(`${t.taskId} ${t.title}\uFF08${tag}\uFF09`);
    }
    if (parts.length) lines.push(`\u672A\u5B8C\u6210\uFF1A${parts.join("\u3001")}`);
    if (notes.length) {
      lines.push("\u4EBA\u5DE5\u7559\u8A00\uFF1A");
      for (const n of notes.slice(-10)) lines.push(`- ${n.summary}\uFF08${n.actor ?? "\u672A\u7F72\u540D"}\uFF0C${hhmm(n.at)}\uFF09`);
    }
    const currentTask = tasks.find((t) => t.taskId === currentTaskId) ?? null;
    if (currentTask?.workspace) lines.push(`\u6539\u52A8\u76EE\u5F55\uFF1A${currentTask.workspace}`);
    if (currentTask?.allowedPaths?.length) {
      lines.push(`\u672C\u6B21\u5141\u8BB8\u6539\u52A8\u7684\u8303\u56F4\uFF1A${currentTask.allowedPaths.join("\u3001")}\u3002\u8303\u56F4\u4E4B\u5916\u7684\u6539\u52A8\u4F1A\u88AB\u8BB0\u5F55\u5E76\u6807\u51FA\u6765\uFF0C\u6CA1\u6709\u5FC5\u8981\u7684\u4E0D\u8981\u6539\u3002`);
    } else if (currentTask?.workspace) {
      lines.push(`\u672C\u6B21\u5141\u8BB8\u6539\u52A8\u7684\u8303\u56F4\uFF1A${currentTask.workspace} \u4E0B\u7684\u4EFB\u4F55\u6587\u4EF6\u3002`);
    }
    return lines.join("\n");
  };
  let text = render({ foldFiles: false, withConclusion: true });
  if (text.length > MAX_SUMMARY_CHARS) text = render({ foldFiles: true, withConclusion: true });
  if (text.length > MAX_SUMMARY_CHARS) text = render({ foldFiles: true, withConclusion: false });
  if (text.length > MAX_SUMMARY_CHARS) {
    text = `${text.slice(0, MAX_SUMMARY_CHARS - 40)}
\u2026\uFF08\u6458\u8981\u8FC7\u957F\u5DF2\u622A\u65AD\uFF0C\u5B8C\u6574\u8BB0\u5F55\u89C1\u4F1A\u8BDD\u76EE\u5F55\u7684 ${ACTIVITY_FILE}\uFF09`;
  }
  return text;
}
function readJsonSafe(path, fallback = null) {
  if (!existsSync8(path)) return fallback;
  try {
    return JSON.parse(readFileSync6(path, "utf8"));
  } catch {
    return fallback;
  }
}
var execFileAsync, ACTIVITY_FILE, MAX_SUMMARY_CHARS, MAX_SNAPSHOT_FILES, MAX_WALK_ENTRIES, MAX_HASH_BYTES, MAX_TOTAL_HASH_BYTES, SKIP_DIRS, ACTIVITY_KINDS, KINDS, GIT_OPTS, SUMMARY_HEAD, toPosix, ActivityTracker;
var init_activity = __esm({
  "src/panel/activity.mjs"() {
    execFileAsync = promisify(execFile);
    ACTIVITY_FILE = "activity.jsonl";
    MAX_SUMMARY_CHARS = 4e3;
    MAX_SNAPSHOT_FILES = 2e3;
    MAX_WALK_ENTRIES = 2e4;
    MAX_HASH_BYTES = 2 * 1024 * 1024;
    MAX_TOTAL_HASH_BYTES = 64 * 1024 * 1024;
    SKIP_DIRS = /* @__PURE__ */ new Set([".git", "node_modules"]);
    ACTIVITY_KINDS = ["assigned", "change", "blocked", "failed", "note", "decision"];
    KINDS = new Set(ACTIVITY_KINDS);
    GIT_OPTS = { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 3e4 };
    SUMMARY_HEAD = "\u3010\u8FDB\u5EA6\u5171\u4EAB\uFF5C\u5F00\u59CB\u524D\u5148\u8BFB\u3011";
    toPosix = (p) => String(p).replace(/\\/g, "/");
    ActivityTracker = class {
      constructor({ log = () => {
      } } = {}) {
        this.log = log;
        this.#baselines = /* @__PURE__ */ new Map();
        this.#queue = Promise.resolve();
      }
      #baselines;
      #queue;
      /** 改动目录 → {top, prefix}。git 仓库的位置在一次派单里不会变，不必每条任务都查。 */
      #repos = /* @__PURE__ */ new Map();
      /** 所有快照排同一条队列：先后顺序清楚了，前后两次相减才有意义。 */
      #enqueue(fn) {
        const next = this.#queue.then(fn, fn);
        this.#queue = next.catch(() => {
        });
        return next;
      }
      /**
       * 等已经排队的快照全部做完。收尾之后要读改动记录的调用方（例如自动派审查单）先等它，
       * 否则执行会话刚结束时改动记录可能还没写完，读到的清单会是空的。
       */
      idle() {
        return this.#queue.then(() => void 0, () => void 0);
      }
      #warn(action, error, task) {
        try {
          this.log({ at: (/* @__PURE__ */ new Date()).toISOString(), action, taskId: task?.taskId ?? null, error: error?.message ?? String(error) });
        } catch {
        }
      }
      /**
       * 成员接单前：记一条分派、做第一次快照、返回进度摘要。
       * 任何一步出错都返回空串，调用方照常派单。
       * @returns {Promise<string>} 进度摘要；拿不到时为空串
       */
      async beforeAssign({ task, driver, session }) {
        try {
          try {
            appendActivity(session.dir, { kind: "assigned", taskId: task.taskId, actor: driver?.id ?? null });
          } catch (error) {
            this.#warn("activity-assigned-failed", error, task);
          }
          const scope = scopeOf(task, session.dir);
          scope.repo = this.#repos.get(scope.workspace) ?? null;
          const snap = await this.#enqueue(() => takeSnapshot(scope));
          if (snap.mode === "git" && !scope.repo) this.#repos.set(scope.workspace, { top: snap.root, prefix: snap.prefix });
          this.#baselines.set(task.taskId, { snap, scope, sessionDir: session.dir });
          return buildSummary({
            objective: readJsonSafe(join7(session.dir, "meta.json"), {})?.objective ?? "",
            tasks: readJsonSafe(join7(session.dir, "tasks.json"), []) ?? [],
            activity: readActivity(session.dir),
            currentTaskId: task.taskId
          });
        } catch (error) {
          this.#warn("activity-before-assign-failed", error, task);
          return "";
        }
      }
      /**
       * 任务结束后：排队补一次快照，和第一次相减，落一条改动记录。不等待。
       * 待批准的任务没有执行，不记。
       */
      settle({ task, result, session }) {
        if (!result || result.status === "pending") return Promise.resolve();
        const base = this.#baselines.get(task.taskId) ?? null;
        this.#baselines.delete(task.taskId);
        const snapshot = {
          taskId: task.taskId,
          title: task.title,
          actor: result.driverId ?? null,
          reason: result.reason ?? null,
          ran: Boolean(base)
        };
        return this.#enqueue(async () => {
          let files = [];
          let outOfScope = [];
          let collectError = null;
          let commit = null;
          try {
            if (base) {
              const after = await takeSnapshot(base.scope);
              if (base.snap.error || after.error) collectError = base.snap.error ?? after.error;
              else ({ files, outOfScope } = diffSnapshots(base.snap, after, base.scope.allowedPaths));
              if (base.snap.commit) commit = { before: base.snap.commit, after: after.commit ?? null };
            }
            let summary = "";
            if (result.verification && existsSync8(task.outputPath)) {
              summary = extractConclusion(readFileSync6(task.outputPath, "utf8"));
            }
            const blocked = result.status === "blocked";
            appendActivity(session.dir, {
              kind: blocked ? "blocked" : result.verification ? "change" : "failed",
              taskId: snapshot.taskId,
              actor: snapshot.actor,
              summary: summary || (snapshot.reason ?? "\u672A\u63D0\u4F9B\u8BF4\u660E"),
              files,
              outOfScope,
              commit,
              reportPath: result.verification ? task.outputPath : null,
              acceptance: blocked ? "blocked" : result.accepted ? "passed" : "failed",
              collectError
            });
          } catch (error) {
            this.#warn("activity-settle-failed", error, task);
          }
        });
      }
    };
  }
});

// src/panel/workbench.mjs
import { existsSync as existsSync9, mkdirSync as mkdirSync6, readFileSync as readFileSync7, renameSync as renameSync2, statSync as statSync6, writeFileSync as writeFileSync5 } from "node:fs";
import { basename as basename2, extname, isAbsolute as isAbsolute2, join as join8, relative as relative2, resolve as resolve3, sep } from "node:path";
import { execFile as execFile2 } from "node:child_process";
import { promisify as promisify2 } from "node:util";
function readJsonSafe2(path, fallback = null) {
  if (!existsSync9(path)) return fallback;
  try {
    return JSON.parse(readFileSync7(path, "utf8"));
  } catch {
    return fallback;
  }
}
function inside(child, root) {
  const c = resolve3(child);
  const r = resolve3(root);
  return c === r || c.startsWith(r + sep);
}
function capabilityEligible(driver, task) {
  const caps = driver.capabilities;
  for (const req of task.requiredCapabilities ?? []) {
    const level = Array.isArray(caps) ? caps.includes(req.id) ? 1 : 0 : Number(caps?.[req.id] ?? 0);
    if (!(level >= (req.minLevel ?? 0))) return false;
  }
  return true;
}
function dispatch({ controller, sessionsRoot, lock, jobs, hub, log, agentTasks = null }, body, hooks = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { status: 400, payload: { error: "\u8BF7\u6C42\u4F53\u5FC5\u987B\u662F\u5BF9\u8C61", field: "root" } };
  }
  if (!Array.isArray(body.tasks) || !body.tasks.length) {
    return { status: 400, payload: { error: "tasks \u5FC5\u987B\u662F\u975E\u7A7A\u6570\u7EC4", field: "tasks" } };
  }
  if (body.objective != null && typeof body.objective !== "string") {
    return { status: 400, payload: { error: "objective \u5FC5\u987B\u662F\u5B57\u7B26\u4E32", field: "objective" } };
  }
  const objective = String(body.objective ?? "").trim() || "\u5DE5\u4F5C\u53F0\u6D3E\u5355";
  const label = typeof body.sessionLabel === "string" && body.sessionLabel.trim() ? body.sessionLabel.trim().slice(0, 20) : "workbench";
  const session = createSessionDir(sessionsRoot, label, { create: false });
  const artifactsDir = join8(session.dir, "artifacts");
  const tasks = [];
  for (let i = 0; i < body.tasks.length; i++) {
    const raw = body.tasks[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { status: 400, payload: { error: `tasks[${i}] \u5FC5\u987B\u662F\u5BF9\u8C61`, field: "root", index: i } };
    }
    const defaultName = `task-${i + 1}`;
    let taskId = String(raw.taskId ?? defaultName);
    if (raw.taskId == null) {
      const owner = jobs.taskIndex.get(taskId);
      if (owner && owner !== session.id) {
        taskId = `${session.id}-t${i + 1}`;
      }
    }
    let outputPath = String(raw.outputPath ?? "").trim();
    if (!outputPath) {
      outputPath = join8(artifactsDir, `${raw.taskId == null ? defaultName : taskId}.md`);
    } else if (!isAbsolute2(outputPath)) {
      if (outputPath.includes(":")) {
        return { status: 400, payload: { error: `tasks[${i}].outputPath \u76F8\u5BF9\u8DEF\u5F84\u4E0D\u80FD\u5E26\u76D8\u7B26\uFF1A${outputPath}`, field: "outputPath", index: i } };
      }
      const resolved = resolve3(artifactsDir, outputPath);
      if (!inside(resolved, artifactsDir)) {
        return { status: 400, payload: { error: `tasks[${i}].outputPath \u76F8\u5BF9\u8DEF\u5F84\u8D8A\u754C\uFF1A${outputPath}`, field: "outputPath", index: i } };
      }
      outputPath = resolved;
    }
    const scope = {
      workspace: raw.workspace ?? body.workspace ?? void 0,
      allowedPaths: raw.allowedPaths ?? body.allowedPaths ?? void 0
    };
    try {
      tasks.push(normalizeTask({ ...raw, taskId, outputPath, ...scope }, { workspaceRoot: session.dir, strictAbsolute: true }));
    } catch (error) {
      if (error instanceof TaskProtocolError) {
        return { status: 400, payload: { error: error.message, field: error.field ?? "root", index: i } };
      }
      throw error;
    }
  }
  try {
    validateTaskGraph(tasks);
  } catch (error) {
    if (error instanceof TaskProtocolError) {
      return {
        status: 400,
        payload: { error: error.message, field: error.field ?? "dependsOn", index: error.index ?? null }
      };
    }
    throw error;
  }
  const excludeKinds = body.excludeMocks === false ? [] : ["mock"];
  const preferDriverId = body.driverId ? String(body.driverId) : null;
  let anyRole = false;
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    if (!task.role) continue;
    if (!task.meta?.roles || typeof task.meta.roles !== "object") {
      return {
        status: 400,
        payload: {
          error: `\u4EFB\u52A1 ${task.taskId} \u5199\u4E86\u4F4D\u7F6E\u300C${task.role}\u300D\uFF0C\u4F46\u8FD9\u6B21\u6D3E\u5355\u6CA1\u6709\u9009\u65B9\u6848\uFF0C\u5BF9\u5E94\u4E0D\u5230\u6210\u5458`,
          field: "role",
          index: i
        }
      };
    }
    anyRole = true;
  }
  const preferOf = (task) => (task.role ? task.meta.roles[task.role] ?? preferDriverId : preferDriverId) || null;
  let gui = false;
  let guiDriver = null;
  for (const task of tasks) {
    const decision = controller.previewRoute(task, excludeKinds, preferOf(task));
    const kind = decision.picked?.driver?.kind;
    if (kind && GUI_KINDS.has(kind)) {
      gui = true;
      guiDriver = decision.picked.driver.id;
      break;
    }
    if (!decision.picked) {
      const elig = controller.drivers.find((d) => GUI_KINDS.has(d.kind) && !excludeKinds.includes(d.kind) && capabilityEligible(d, task));
      if (elig) {
        gui = true;
        guiDriver = elig.id;
        break;
      }
    }
  }
  if (gui) {
    const acq = lock.acquire({ driverId: guiDriver, sessionId: session.id });
    if (!acq.ok) {
      return {
        status: 409,
        payload: {
          error: `\u684C\u9762\u6B63\u88AB ${acq.blockedBy} \u5360\u7528\uFF08\u4F1A\u8BDD ${acq.sessionId}\uFF09\uFF0CGUI \u6D3E\u5355\u4E32\u884C`,
          code: "gui-busy",
          blockedBy: acq.blockedBy,
          busySince: acq.busySince
        }
      };
    }
  }
  const safeLog = (action, error) => {
    try {
      log({ at: (/* @__PURE__ */ new Date()).toISOString(), action, sessionId: session.id, error: error?.message ?? String(error) });
    } catch {
    }
  };
  try {
    mkdirSync6(artifactsDir, { recursive: true });
    writeFileSync5(join8(session.dir, "tasks.json"), JSON.stringify(tasks, null, 2), "utf8");
    jobs.start({
      sessionId: session.id,
      dir: session.dir,
      taskCount: tasks.length,
      taskIds: tasks.map((t) => t.taskId),
      gui,
      driverId: guiDriver
    });
    hub.broadcast("session.updated", { sessionId: session.id });
    log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "dispatch", sessionId: session.id, taskCount: tasks.length, gui });
  } catch (error) {
    try {
      jobs.abort(session.id, { error: error?.message ?? String(error) });
    } catch (e) {
      safeLog("dispatch-abort-failed", e);
    }
    try {
      lock.release(session.id);
    } catch (e) {
      safeLog("dispatch-release-failed", e);
    }
    throw error;
  }
  try {
    agentTasks?.startRun({
      id: `dispatch-${session.id}`,
      title: objective,
      note: `\u6D3E\u5355\u4F1A\u8BDD ${session.id}`,
      tasks: tasks.map((t) => ({ id: t.taskId, subject: t.title, status: "pending" }))
    });
  } catch (error) {
    safeLog("dispatch-agent-tasks-failed", error);
  }
  const review = body.autoReview;
  if (review && typeof review === "object" && review.driverId) {
    try {
      writeFileSync5(join8(session.dir, "auto-review.json"), JSON.stringify({
        state: "pending",
        driverId: String(review.driverId).slice(0, 80),
        duty: typeof review.duty === "string" ? review.duty.slice(0, 600) : "",
        forbid: typeof review.forbid === "string" ? review.forbid.slice(0, 600) : "",
        handoff: Array.isArray(review.handoff) ? review.handoff.map((s) => String(s).slice(0, 600)).slice(0, 12) : [],
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      }, null, 2), "utf8");
    } catch (error) {
      safeLog("dispatch-auto-review-save-failed", error);
    }
  }
  const settle = (opts) => {
    try {
      jobs.finish(session.id, opts);
    } catch (error) {
      safeLog("dispatch-finish-failed", error);
    }
    try {
      lock.release(session.id);
    } catch (error) {
      safeLog("dispatch-release-failed", error);
    }
    try {
      hooks.onSettled?.(session.id, opts);
    } catch (error) {
      safeLog("dispatch-onsettled-failed", error);
    }
  };
  const settleSafe = (compute) => {
    let opts;
    try {
      opts = compute();
    } catch (error) {
      let msg = "settle-prepare-failed";
      try {
        msg = error?.message ?? String(error);
      } catch {
      }
      if (typeof msg !== "string") msg = "settle-prepare-failed";
      opts = { ok: false, error: msg };
      safeLog("dispatch-settle-prepare-failed", { message: msg });
    }
    settle(opts);
  };
  let pending = null;
  try {
    const runHooks = typeof hooks.beforeAssign === "function" || typeof hooks.afterTask === "function" ? { beforeAssign: hooks.beforeAssign, afterTask: hooks.afterTask } : void 0;
    pending = Promise.resolve(controller.run({
      objective,
      tasks,
      session,
      skipDiscussion: body.skipDiscussion ?? true,
      approveIrreversible: false,
      excludeKinds,
      // 有任务写了位置时按任务分别指定成员，否则沿用整张单指定一个成员的做法
      driverId: anyRole ? preferOf : preferDriverId,
      ...runHooks ? { hooks: runHooks } : {}
    }));
  } catch (error) {
    settleSafe(() => ({ ok: false, error: error?.message ?? String(error) }));
    safeLog("dispatch-run-failed", error);
  }
  if (pending) {
    pending.then(
      (result) => {
        settleSafe(() => ({ ok: result.ok, pendingApprovals: result.pendingApprovals?.length ?? 0 }));
      },
      (error) => {
        settleSafe(() => ({ ok: false, error: error?.message ?? String(error) }));
        safeLog("dispatch-run-failed", error);
      }
      // 尾部不再空吞：残余异常必须留痕，否则故障现场彻底消失（复审 Q7-A）。
    ).catch((error) => {
      safeLog("dispatch-tail-failed", error);
    });
  }
  return { status: 200, payload: { sessionId: session.id, taskCount: tasks.length } };
}
function rolePreferenceOfTask(task) {
  if (!task?.role) return null;
  return task.meta?.roles?.[task.role] ?? null;
}
function forwardEvent(evt, { controller, jobs, hub, lock, log }) {
  if (!evt || typeof evt !== "object") return;
  if (evt.type === "ledger.append") {
    hub.broadcast("ledger.append", { sessionId: evt.sessionId, entry: evt.entry });
    if (evt.entry?.step === "task.assigned") {
      const driverId = evt.driver ?? evt.entry?.driver;
      const kind = controller.drivers.find((d) => d.id === driverId)?.kind;
      const snap = lock.snapshot();
      if (kind && GUI_KINDS.has(kind) && snap.busy && snap.sessionId !== evt.sessionId) {
        hub.broadcast("job.phase", {
          sessionId: evt.sessionId,
          phase: "warning",
          reason: "gui-lock-conflict",
          driverId
        });
        log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "gui-lock-conflict", sessionId: evt.sessionId, driverId });
      }
    }
    return;
  }
  if (evt.type === "session") {
    hub.broadcast("session.updated", { sessionId: String(evt.dir).split(/[\\/]/).pop() });
    return;
  }
  const sessioned = ["task.verified", "task.pending", "task.rejected", "task.failed", "approval.decided"];
  if (sessioned.includes(evt.type)) {
    const sessionId = evt.sessionId ?? jobs.sessionOfTask(evt.taskId);
    if (sessionId) hub.broadcast("session.updated", { sessionId });
  }
}
function readArtifactFile(sessionDir, taskId) {
  if (typeof taskId !== "string" || !taskId) {
    return { status: 400, payload: { error: "\u9700\u8981 taskId \u53C2\u6570", field: "taskId" } };
  }
  const tasks = readJsonSafe2(join8(sessionDir, "tasks.json")) ?? [];
  const raw = tasks.find((t) => t.taskId === taskId) ?? tasks.find((t) => typeof t.outputPath === "string" && basename2(t.outputPath).toLowerCase() === `${taskId}.md`.toLowerCase());
  if (!raw) return { status: 404, payload: { error: `\u4F1A\u8BDD\u91CC\u6CA1\u6709\u4EFB\u52A1 ${taskId}` } };
  const file = resolve3(String(raw.outputPath ?? ""));
  if (!inside(file, sessionDir)) {
    return { status: 403, payload: { error: `\u4EA7\u7269\u8DEF\u5F84\u8D8A\u754C\uFF1A${raw.outputPath}`, code: "path-escape" } };
  }
  if (!existsSync9(file) || !statSync6(file).isFile()) {
    return { status: 404, payload: { error: `\u4EA7\u7269\u4E0D\u5B58\u5728\uFF1A${raw.outputPath}` } };
  }
  const ext = extname(file).toLowerCase();
  if (BINARY_EXTS.has(ext)) {
    return { status: 415, payload: { error: `\u4E8C\u8FDB\u5236\u4EA7\u7269\uFF08${ext}\uFF09\u672C\u9636\u6BB5\u4E0D\u652F\u6301\u5728\u7EBF\u8BFB\u53D6`, code: "binary-unsupported" } };
  }
  const buf = readFileSync7(file);
  if (buf.subarray(0, 8192).includes(0)) {
    return { status: 415, payload: { error: "\u4EA7\u7269\u542B NUL \u5B57\u8282\uFF0C\u5224\u4E3A\u4E8C\u8FDB\u5236\uFF0C\u672C\u9636\u6BB5\u4E0D\u652F\u6301\u5728\u7EBF\u8BFB\u53D6", code: "binary-unsupported" } };
  }
  const truncated = buf.length > ARTIFACT_LIMIT;
  return {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...truncated ? { "x-truncated": "1" } : {}
    },
    body: buf.subarray(0, ARTIFACT_LIMIT).toString("utf8")
  };
}
async function readTaskDiff(sessionDir, taskId) {
  if (typeof taskId !== "string" || !taskId) {
    return { status: 400, payload: { error: "\u9700\u8981 taskId \u53C2\u6570", field: "taskId" } };
  }
  const tasks = readJsonSafe2(join8(sessionDir, "tasks.json")) ?? [];
  const task = tasks.find((t) => t.taskId === taskId) ?? tasks.find((t) => typeof t.outputPath === "string" && basename2(t.outputPath).toLowerCase() === `${taskId}.md`.toLowerCase());
  if (!task) return { status: 404, payload: { error: `\u4F1A\u8BDD\u91CC\u6CA1\u6709\u4EFB\u52A1 ${taskId}` } };
  if (!task.workspace) {
    return { status: 200, payload: { base: null, files: [], reason: "no-workspace", message: "\u8FD9\u6761\u4EFB\u52A1\u6CA1\u6709\u586B\u6539\u52A8\u76EE\u5F55\uFF0C\u53EA\u6709\u4F1A\u8BDD\u4EA7\u7269\uFF0C\u6CA1\u6709 git \u57FA\u7EBF" } };
  }
  const workspace = resolve3(String(task.workspace));
  if (!existsSync9(workspace) || !statSync6(workspace).isDirectory()) {
    return { status: 200, payload: { base: null, files: [], reason: "no-workspace", message: `\u6539\u52A8\u76EE\u5F55\u4E0D\u5B58\u5728\uFF1A${task.workspace}` } };
  }
  const changes = readActivity(sessionDir).filter((r) => r.kind === "change" && r.taskId === taskId).sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")));
  const last = changes[changes.length - 1];
  const changed = Array.isArray(last?.files) ? last.files : [];
  if (!changed.length) {
    return { status: 200, payload: { base: "git HEAD", files: [], reason: "no-changes", message: "\u52A8\u6001\u91CC\u6CA1\u6709\u6539\u52A8\u6587\u4EF6\u8BB0\u5F55" } };
  }
  let top;
  try {
    const out = await execFileAsync2("git", ["-C", workspace, "rev-parse", "--show-toplevel"], GIT_DIFF_OPTS);
    top = String(out.stdout ?? "").trim();
  } catch (error) {
    const hint = error?.code === "ENOENT" ? "\u672C\u673A\u6CA1\u6709 git" : "\u6539\u52A8\u76EE\u5F55\u4E0D\u662F git \u4ED3\u5E93";
    return { status: 200, payload: { base: null, files: [], reason: "not-a-git-repo", message: `${hint}\uFF0C\u6CA1\u6709\u57FA\u7EBF\u53EF\u5BF9\u6BD4` } };
  }
  if (!top) return { status: 200, payload: { base: null, files: [], reason: "not-a-git-repo", message: "\u53D6\u4E0D\u5230\u4ED3\u5E93\u6839\u76EE\u5F55" } };
  const paths = changed.slice(0, 40).map((f) => relative2(top, resolve3(workspace, String(f.path ?? ""))).replace(/\\/g, "/")).filter((p) => p && !p.startsWith("..") && !isAbsolute2(p));
  if (!paths.length) {
    return { status: 200, payload: { base: "git HEAD", files: [], reason: "no-changes", message: "\u6539\u52A8\u6587\u4EF6\u90FD\u5728\u4ED3\u5E93\u5916\uFF0C\u65E0\u6CD5\u5BF9\u6BD4" } };
  }
  let diff = "";
  try {
    const out = await execFileAsync2("git", ["-c", "core.quotepath=false", "-C", top, "diff", "--no-color", "HEAD", "--", ...paths], GIT_DIFF_OPTS);
    diff = String(out.stdout ?? "");
  } catch (error) {
    return { status: 200, payload: { base: "git HEAD", files: [], reason: "git-failed", message: `git diff \u5931\u8D25\uFF1A${error?.message ?? String(error)}`.slice(0, 300) } };
  }
  const blocks = diff.split(/^(?=diff --git )/m).filter((b) => b.trim());
  const files = blocks.map((block) => {
    const m = /^diff --git a\/(.+?) b\/(.+)$/m.exec(block);
    return { path: (m?.[2] ?? "?").replace(/\\/g, "/"), diff: block };
  });
  if (!files.length) {
    return { status: 200, payload: { base: "git HEAD", files: [], reason: "no-diff", message: "\u5DE5\u4F5C\u533A\u4E0E HEAD \u65E0\u5DEE\u5F02\uFF08\u53EF\u80FD\u5DF2\u63D0\u4EA4\u6216\u5DF2\u8FD8\u539F\uFF09" } };
  }
  let truncated = false;
  let used = 0;
  const capped = [];
  for (const f of files) {
    if (used + f.diff.length > DIFF_LIMIT) {
      truncated = true;
      const left = Math.max(0, DIFF_LIMIT - used);
      if (left > 200) capped.push({ path: f.path, diff: f.diff.slice(0, left) });
      break;
    }
    used += f.diff.length;
    capped.push(f);
  }
  return { status: 200, payload: { base: "git HEAD", files: capped, truncated, reason: null } };
}
var GUI_KINDS, ARTIFACT_LIMIT, DIFF_LIMIT, GIT_DIFF_OPTS, execFileAsync2, BINARY_EXTS, GuiLock, SseHub, JobRegistry;
var init_workbench = __esm({
  "src/panel/workbench.mjs"() {
    init_task();
    init_CollabController();
    init_activity();
    GUI_KINDS = /* @__PURE__ */ new Set(["doubao", "workbuddy", "qwenwork", "dsh"]);
    ARTIFACT_LIMIT = 256 * 1024;
    DIFF_LIMIT = 200 * 1024;
    GIT_DIFF_OPTS = { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 15e3 };
    execFileAsync2 = promisify2(execFile2);
    BINARY_EXTS = /* @__PURE__ */ new Set([
      ".png",
      ".jpg",
      ".jpeg",
      ".gif",
      ".webp",
      ".bmp",
      ".ico",
      ".pdf",
      ".zip",
      ".gz",
      ".tar",
      ".7z",
      ".rar",
      ".exe",
      ".dll",
      ".so",
      ".dylib",
      ".woff",
      ".woff2",
      ".ttf",
      ".otf",
      ".mp3",
      ".mp4",
      ".wav",
      ".avi",
      ".mov"
    ]);
    GuiLock = class {
      constructor(lockPath, { pid = process.pid, log = () => {
      }, onChange = () => {
      } } = {}) {
        this.lockPath = lockPath;
        this.pid = pid;
        this.log = log;
        this.onChange = onChange;
        this.state = null;
      }
      init() {
        const saved = readJsonSafe2(this.lockPath);
        if (!saved || typeof saved !== "object") return;
        if (saved.pid === this.pid) {
          this.state = null;
        } else {
          let alive = false;
          try {
            process.kill(saved.pid, 0);
            alive = true;
          } catch {
            alive = false;
          }
          this.state = alive ? saved : null;
        }
        if (!this.state) this.#persist();
      }
      snapshot() {
        return this.state ? { busy: true, driverId: this.state.driverId, sessionId: this.state.sessionId, busySince: this.state.busySince, pid: this.state.pid } : { busy: false };
      }
      acquire({ driverId, sessionId }) {
        if (this.state) {
          return { ok: false, blockedBy: this.state.driverId, busySince: this.state.busySince, sessionId: this.state.sessionId };
        }
        this.state = { driverId, sessionId, busySince: (/* @__PURE__ */ new Date()).toISOString(), pid: this.pid };
        this.#persist();
        this.#notify("acquire", this.snapshot());
        return { ok: true };
      }
      /** 只释放自己持有的锁：别的会话结束不能误放当前占用。 */
      release(sessionId) {
        if (this.state && this.state.sessionId === sessionId) {
          const snap = this.snapshot();
          this.state = null;
          this.#persist();
          this.#notify("release", snap);
        }
      }
      /** 面板进程退出时释放本进程的锁，避免留下死锁文件。 */
      releaseProcess() {
        if (this.state && this.state.pid === this.pid) {
          const snap = this.snapshot();
          this.state = null;
          this.#persist();
          this.#notify("releaseProcess", snap);
        }
      }
      /**
       * 通知是纯副作用：锁状态此时已定（内存 + 落盘都已完成），
       * onChange 抛错既不能回滚锁，也不该让调用方误判 acquire/release 失败。
       * 不隔离的话：acquire 处抛错会在 dispatch 的 try 之外逃逸 → 锁泄漏；
       * release 处抛错会阻断调用方后续收尾 → 漏锁 / 顶替原错误。
       */
      #notify(where, snap) {
        try {
          this.onChange(this.snapshot());
        } catch (error) {
          try {
            const s = snap ?? this.snapshot();
            this.log({
              at: (/* @__PURE__ */ new Date()).toISOString(),
              action: "gui-lock-notify-failed",
              where,
              sessionId: s.sessionId ?? null,
              driverId: s.driverId ?? null,
              error: error?.message ?? String(error)
            });
          } catch {
          }
        }
      }
      #persist() {
        try {
          const tmp = `${this.lockPath}.tmp-${this.pid}`;
          writeFileSync5(tmp, JSON.stringify(this.state ?? null, null, 2), "utf8");
          renameSync2(tmp, this.lockPath);
        } catch (error) {
          this.log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "gui-lock-persist-failed", error: error?.message ?? String(error) });
        }
      }
    };
    SseHub = class {
      constructor({ pingMs = 15e3, maxBuffered = 1024 * 1024, log = () => {
      } } = {}) {
        this.pingMs = pingMs;
        this.maxBuffered = maxBuffered;
        this.log = log;
        this.clients = /* @__PURE__ */ new Set();
        this.timer = null;
      }
      start() {
        if (this.timer) return;
        this.timer = setInterval(() => {
          for (const res of [...this.clients]) this.#write(res, ": ping\n\n");
        }, this.pingMs);
        this.timer.unref?.();
      }
      add(req, res) {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-store",
          connection: "keep-alive",
          "x-accel-buffering": "no"
        });
        res.write("retry: 3000\n\n");
        this.clients.add(res);
        const drop = () => this.remove(res);
        req.on("close", drop);
        res.on("close", drop);
        res.on("error", drop);
      }
      remove(res) {
        if (!this.clients.delete(res)) return;
        try {
          res.end();
        } catch {
        }
      }
      broadcast(type, payload) {
        const frame = `event: ${type}
data: ${JSON.stringify(payload)}

`;
        for (const res of [...this.clients]) this.#write(res, frame);
      }
      #write(res, frame) {
        if (res.writableLength > this.maxBuffered) {
          this.log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "sse-client-dropped", reason: "backpressure" });
          this.clients.delete(res);
          try {
            res.destroy();
          } catch {
          }
          return;
        }
        try {
          res.write(frame);
        } catch {
          this.remove(res);
        }
      }
      close() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        for (const res of [...this.clients]) this.remove(res);
      }
      get size() {
        return this.clients.size;
      }
    };
    JobRegistry = class {
      constructor(hub, { log = () => {
      } } = {}) {
        this.hub = hub;
        this.log = log;
        this.jobs = /* @__PURE__ */ new Map();
        this.taskIndex = /* @__PURE__ */ new Map();
      }
      start({ sessionId, dir, taskCount, taskIds, gui, driverId }) {
        const rec = {
          sessionId,
          dir,
          taskCount,
          gui,
          driverId,
          phase: "running",
          startedAt: (/* @__PURE__ */ new Date()).toISOString(),
          endedAt: null,
          error: null,
          pendingApprovals: 0
        };
        this.jobs.set(sessionId, rec);
        for (const id of taskIds ?? []) {
          const prev = this.taskIndex.get(id);
          if (prev && prev !== sessionId && this.jobs.get(prev)?.phase === "running") {
            this.log({
              at: (/* @__PURE__ */ new Date()).toISOString(),
              action: "job-taskid-collision",
              taskId: id,
              from: prev,
              to: sessionId
            });
          }
          this.taskIndex.set(id, sessionId);
        }
        this.hub.broadcast("job.phase", rec);
        return rec;
      }
      finish(sessionId, { ok, error = null, pendingApprovals = 0 }) {
        const rec = this.jobs.get(sessionId);
        if (!rec) return null;
        rec.phase = ok ? "done" : "failed";
        rec.endedAt = (/* @__PURE__ */ new Date()).toISOString();
        rec.error = error;
        rec.pendingApprovals = pendingApprovals;
        try {
          this.hub.broadcast("job.phase", rec);
        } catch {
        }
        try {
          this.hub.broadcast("session.updated", { sessionId });
        } catch {
        }
        return rec;
      }
      /**
       * 派单同步段失败时回滚：start 已登记但 run 永不启动，
       * 不收尾就会留下 phase='running' 的僵尸记录，前端顶栏一直显示「在跑」。
       * 与 finish 的区别：abort 额外清理 taskIndex，避免 sessionOfTask 指向一个从未跑过的会话。
       * 对不存在的记录返回 null（start 自身抛错时记录可能尚未建立），不抛异常。
       */
      abort(sessionId, { error = null } = {}) {
        const rec = this.jobs.get(sessionId);
        if (!rec) return null;
        rec.phase = "failed";
        rec.endedAt = (/* @__PURE__ */ new Date()).toISOString();
        rec.error = error;
        rec.pendingApprovals = 0;
        for (const [taskId, sid] of this.taskIndex) {
          if (sid === sessionId) this.taskIndex.delete(taskId);
        }
        try {
          this.hub.broadcast("job.phase", rec);
        } catch {
        }
        try {
          this.hub.broadcast("session.updated", { sessionId });
        } catch {
        }
        return rec;
      }
      sessionOfTask(taskId) {
        return this.taskIndex.get(taskId) ?? null;
      }
      get(sessionId) {
        return this.jobs.get(sessionId) ?? null;
      }
      list() {
        return [...this.jobs.values()];
      }
    };
  }
});

// src/panel/presets.mjs
import { existsSync as existsSync10, mkdirSync as mkdirSync7, readFileSync as readFileSync8, renameSync as renameSync3, writeFileSync as writeFileSync6, copyFileSync } from "node:fs";
import { dirname as dirname6, isAbsolute as isAbsolute3, join as join9 } from "node:path";
function builtinThreeRoles() {
  return {
    id: "builtin-three-roles",
    name: "\u4E09\u4F4D\u7F6E\u5206\u5DE5\uFF08\u4E00\u4E2A\u6279\u3001\u4E00\u4E2A\u505A\u3001\u4E00\u4E2A\u67E5\uFF09",
    builtin: true,
    note: "\u6765\u81EA docs/\u65B0\u65B9\u6848-\u89D2\u8272\u5206\u5DE5-20261206.md\u3002\u4EBA\u9000\u5230\u6700\u540E\u4E00\u73AF\u53EA\u770B\u7ED3\u8BBA\uFF1B\u4E09\u4E2A\u4F4D\u7F6E\u4E0D\u517C\u4EFB\u3002",
    objective: "",
    // 角色位默认留空由团队填；这里只声明「谁该站哪个位置」的语义与建议成员。
    roles: {
      decide: { driverId: null, model: "", suggest: "\u4EBA\u5DE5\uFF08\u54E5\u54E5\uFF09\uFF1B\u6210\u719F\u540E DSH\uFF08\u5C0F\u9C7C\u513F\uFF09", duty: "\u5B9A\u65B9\u6848\u3001\u780D\u8303\u56F4\u3001\u6D3E\u5355\u3001\u6838\u9A8C\u540E\u5408\u5165", forbid: "\u4E0D\u4EB2\u624B\u5199\u4EE3\u7801\u2014\u2014\u5199\u4E86\u5C31\u6CA1\u6CD5\u5BA1\u81EA\u5DF1" },
      execute: { driverId: null, model: "", suggest: "doubao", duty: "\u6309\u5951\u7EA6\u5199\u4EE3\u7801\u3001\u8DD1\u6D4B\u8BD5\u3001\u81EA\u9A8C", forbid: "\u4E0D\u81EA\u5DF1\u5BA3\u5E03\u300C\u53EF\u4EE5\u5408\u4E86\u300D" },
      review: { driverId: null, model: "", suggest: "workbuddy-ui", duty: "\u8BFB diff\u3001\u8DD1\u771F\u673A\u3001\u6311\u6BDB\u75C5\u3001\u7ED9\u6700\u5C0F\u6539\u6CD5", forbid: "\u4E0D\u52A8\u4E00\u884C\u4EE3\u7801\uFF0C\u53EA\u51FA\u610F\u89C1" }
    },
    allowFallbackReview: true,
    // 过渡期：审查位空缺时裁决方兜底，但必须记风险
    gates: [
      { id: "doubao-ready", label: "\u8C46\u5305\uFF1A9222 \u901A + \u5DE5\u4F5C\u6A21\u5F0F\u80FD\u63A5\u5355", how: "\u6D3E\u4E00\u6761\u6700\u5C0F\u6D3B\uFF08\u8BFB\u76EE\u5F55\u5199\u62A5\u544A\uFF09\uFF0C\u4EA7\u7269\u843D\u76D8\u4E14\u80FD\u88AB\u673A\u5668\u9A8C\u6536", driverId: "doubao", kind: "health", onFail: "\u4E0D\u5207" },
      { id: "workbuddy-credit", label: "WorkBuddy\uFF1A9223 \u901A + \u79EF\u5206\u4F59\u989D > 0", how: "health() \u53EA\u67E5\u7AEF\u53E3\u548C\u8F93\u5165\u6846\uFF0C\u67E5\u4E0D\u51FA\u79EF\u5206\uFF0C\u5FC5\u987B\u4EBA\u5DE5\u786E\u8BA4", driverId: "workbuddy-ui", kind: "manual", onFail: "\u5BA1\u67E5\u4F4D\u7A7A\u7F3A\uFF0C\u88C1\u51B3\u65B9\u515C\u5E95" },
      { id: "dsh-ready", label: "DSH\uFF1A\u80FD\u8BFB\u5199\u9879\u76EE\u76EE\u5F55 + \u80FD\u8C03 /api/dispatch", how: "\u8C03\u4E00\u6B21\u63A5\u53E3\uFF0C\u770B\u4F1A\u8BDD\u771F\u5EFA\u8D77\u6765", driverId: "dsh", kind: "manual", onFail: "\u4E0D\u5207" }
    ],
    rules: [
      "\u4E09\u4E2A\u4F4D\u7F6E\u4E0D\u517C\u4EFB\uFF0C\u5C24\u5176\u6267\u884C\u8005\u4E0D\u80FD\u540C\u65F6\u662F\u5BA1\u67E5\u8005\u2014\u2014\u90A3\u662F\u81EA\u5DF1\u7ED9\u81EA\u5DF1\u76D6\u7AE0\u3002",
      "\u5408\u5165\u6743\u53EA\u5728\u88C1\u51B3\u65B9\uFF1A\u6267\u884C\u65B9\u8BF4\u300C\u505A\u5B8C\u4E86\u300D\u4E0D\u7B97\uFF0C\u5BA1\u67E5\u65B9\u8BF4\u300C\u53EF\u4EE5\u300D\u4E5F\u4E0D\u7B97\uFF0C\u88C1\u51B3\u65B9\u6838\u8FC7\u624D\u7B97\u3002",
      "\u5951\u7EA6\u5B9A\u4E86\u4E0D\u6539\uFF1B\u4E2D\u9014\u8981\u6539\u8303\u56F4\uFF0C\u56DE\u5230\u51FA\u5951\u7EA6\u90A3\u4E00\u6B65\u91CD\u51FA\uFF0C\u4E0D\u80FD\u53E3\u5934\u52A0\u7801\u3002",
      "\u9700\u4FEE\u6539 \u2192 \u56DE\u5230\u6267\u884C\uFF0C\u540C\u4E00\u4EFD\u5951\u7EA6\u5185\u5FAA\u73AF\uFF0C\u4E0D\u7B97\u65B0\u4EFB\u52A1\u3002",
      "\u4E09\u6761\u5C31\u7EEA\u95E8\u69DB\u6709\u4E00\u6761\u4E0D\u901A\uFF0C\u5C31\u4E0D\u5207\u65B0\u65B9\u6848\u3002",
      "\u9632\u81EA\u6307\uFF1ADSH \u8981\u4E48\u53EA\u5F53\u63A7\u5236\u5668\uFF08\u4E0D\u8FDB drivers\u3001\u4E0D\u8FDB\u8DEF\u7531\uFF09\uFF0C\u8981\u4E48\u5F53\u6267\u884C\u6210\u5458\u4F46\u63A7\u5236\u5668\u5FC5\u987B\u662F\u4EBA\u3002\u4E24\u8005\u4E0D\u80FD\u540C\u65F6\u6210\u7ACB\u3002",
      "\u5BA1\u67E5\u65AD\u6863\u8D85\u8FC7 3 \u5929\u8BB0\u8FDB\u98CE\u9669\u6E05\u5355\uFF0C\u4E0D\u8BB8\u9ED8\u8BA4\u300C\u6CA1\u95EE\u9898\u300D\u3002",
      "\u8C46\u5305\u4E0D\u53EF\u7528\u65F6\u4EFB\u52A1\u6302\u8D77\uFF0C\u4E0D\u6362\u4EBA\u91CD\u505A\uFF08\u6362\u4EBA\u7B49\u4E8E\u4E22\u4E0A\u4E0B\u6587\uFF09\u3002"
    ],
    handoff: {
      execute: [
        "diff\uFF08\u539F\u6587\uFF0C\u4E0D\u662F\u8F6C\u8FF0\uFF09",
        "\u6D4B\u8BD5\u547D\u4EE4 + \u539F\u59CB\u8F93\u51FA\uFF08\u4E0D\u8BB8\u5199\u300C\u5168\u90E8\u901A\u8FC7\u300D\u4EE3\u66FF\u8F93\u51FA\uFF09",
        "\u81EA\u9A8C\u8BB0\u5F55\uFF1A\u8DD1\u4E86\u4EC0\u4E48\u3001\u770B\u5230\u4EC0\u4E48",
        "\u5982\u5B9E\u6E05\u5355\uFF1A\u6CA1\u9A8C\u8BC1\u7684\u90E8\u5206\u663E\u5F0F\u6807\u6CE8\u300C\u672A\u9A8C\u8BC1\u300D"
      ],
      review: [
        "\u7ED3\u8BBA\uFF1A\u53EF\u5408 / \u9700\u4FEE\u6539 / \u6253\u56DE",
        "\u6BCF\u6761\u95EE\u9898\uFF1A\u4F4D\u7F6E + \u8BC1\u636E + \u6700\u5C0F\u6539\u6CD5",
        "\u590D\u6838\u65B9\u5F0F\uFF1A\u522B\u4EBA\u600E\u4E48\u81EA\u5DF1\u9A8C\u4E00\u904D"
      ]
    },
    fallback: [
      { when: "WorkBuddy \u6CA1\u79EF\u5206", then: "\u5BA1\u67E5\u4F4D\u7A7A\u7F3A\uFF0C\u88C1\u51B3\u65B9\u4E34\u65F6\u517C\u5BA1\u67E5\uFF1B\u4E0D\u8BB8\u8DF3\u8FC7\u5BA1\u67E5\u76F4\u63A5\u5408" },
      { when: "\u8C46\u5305\u4E0D\u53EF\u7528", then: "\u4EFB\u52A1\u6302\u8D77\uFF0C\u4E0D\u6362\u4EBA\u91CD\u505A" },
      { when: "\u684C\u9762\u88AB\u5360\u7528", then: "\u8D70\u5DF2\u6709 GUI \u9501\uFF0C\u6392\u961F\u4E0D\u62A2\u5360" },
      { when: "\u5BA1\u67E5\u65AD\u6863\u8D85\u8FC7 3 \u5929", then: "\u8BB0\u8FDB\u98CE\u9669\u6E05\u5355\uFF0C\u4E0D\u8BB8\u9ED8\u8BA4\u300C\u6CA1\u95EE\u9898\u300D" }
    ],
    tasks: [],
    teamId: null,
    updatedAt: null
  };
}
function str(v, max = 4e3) {
  return String(v ?? "").trim().slice(0, max);
}
function strArray(v, max = 40) {
  if (!Array.isArray(v)) return [];
  return v.map((s) => str(s, 600)).filter(Boolean).slice(0, max);
}
function modelEnforceable(driverKind) {
  return MODEL_ENFORCEABLE_KINDS.has(String(driverKind ?? ""));
}
function normalizeMember(raw, field) {
  if (!raw || typeof raw !== "object") throw new PresetError(`${field} \u5FC5\u987B\u662F\u5BF9\u8C61`, field);
  const driverId = str(raw.driverId, 80);
  if (!driverId) throw new PresetError(`${field}.driverId \u4E0D\u80FD\u4E3A\u7A7A`, `${field}.driverId`);
  return {
    driverId,
    model: str(raw.model, 120),
    role: ROLES.includes(raw.role) ? raw.role : null,
    enabled: raw.enabled !== false
  };
}
function normalizeTeam(raw) {
  if (!raw || typeof raw !== "object") throw new PresetError("\u56E2\u961F\u5FC5\u987B\u662F\u5BF9\u8C61", "root");
  const id = str(raw.id, 64);
  if (!PRESET_ID.test(id)) throw new PresetError(`\u56E2\u961F id \u975E\u6CD5\uFF1A${id}\uFF08\u5B57\u6BCD\u5F00\u5934\uFF0C\u4EC5\u5B57\u6BCD\u6570\u5B57_-\uFF09`, "id");
  const name = str(raw.name, 80);
  if (!name) throw new PresetError("\u56E2\u961F\u7F3A\u5C11\u540D\u79F0", "name");
  const members = Array.isArray(raw.members) ? raw.members.map((m, i) => normalizeMember(m, `members[${i}]`)) : [];
  if (!members.length) throw new PresetError("\u56E2\u961F\u81F3\u5C11\u8981\u9009\u4E00\u4E2A\u4EA7\u54C1\uFF08\u6210\u5458\uFF09", "members");
  const seen = /* @__PURE__ */ new Set();
  for (const m of members) {
    if (seen.has(m.driverId)) throw new PresetError(`\u540C\u4E00\u4E2A\u4EA7\u54C1\u4E0D\u80FD\u9009\u4E24\u6B21\uFF1A${m.driverId}`, "members");
    seen.add(m.driverId);
  }
  return { id, name, note: str(raw.note, 600), members, updatedAt: raw.updatedAt ?? null };
}
function normalizeRole2(raw, key) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    driverId: str(r.driverId, 80) || null,
    model: str(r.model, 120),
    suggest: str(r.suggest, 200),
    duty: str(r.duty, 400),
    forbid: str(r.forbid, 400)
  };
}
function normalizeTaskTemplate(raw, i) {
  if (!raw || typeof raw !== "object") throw new PresetError(`tasks[${i}] \u5FC5\u987B\u662F\u5BF9\u8C61`, `tasks[${i}]`);
  const title = str(raw.title, 200);
  if (!title) throw new PresetError(`tasks[${i}] \u7F3A\u6807\u9898`, `tasks[${i}].title`);
  const workspace = str(raw.workspace, 1e3);
  if (workspace && !isAbsolute3(workspace)) throw new PresetError(`tasks[${i}].workspace \u5FC5\u987B\u662F\u7EDD\u5BF9\u8DEF\u5F84\uFF1A${workspace}`, `tasks[${i}].workspace`);
  const allowedPaths = [];
  for (const item of Array.isArray(raw.allowedPaths) ? raw.allowedPaths : []) {
    const rawItem = String(item ?? "").trim();
    const value = rawItem.replace(/\\/g, "/").replace(/\/+$/, "");
    if (!value) continue;
    if (isAbsolute3(rawItem) || /^[A-Za-z]:/.test(value) || value.split("/").includes("..")) {
      throw new PresetError(`tasks[${i}].allowedPaths \u5FC5\u987B\u662F\u76F8\u5BF9\u6539\u52A8\u76EE\u5F55\u7684\u8DEF\u5F84\uFF0C\u4E0D\u80FD\u662F\u7EDD\u5BF9\u8DEF\u5F84\uFF0C\u4E5F\u4E0D\u80FD\u5E26 ..\uFF1A${item}`, `tasks[${i}].allowedPaths`);
    }
    if (!allowedPaths.includes(value)) allowedPaths.push(value);
  }
  const role = str(raw.role, 20).toLowerCase();
  if (role && !ROLES.includes(role)) throw new PresetError(`tasks[${i}].role \u53EA\u80FD\u662F ${ROLES.join(" / ")}`, `tasks[${i}].role`);
  return {
    title,
    brief: str(raw.brief, 8e3),
    caps: strArray(raw.caps, 12),
    permission: ["read", "write", "irreversible"].includes(raw.permission) ? raw.permission : "write",
    output: str(raw.output, 300),
    minBytes: Number.isFinite(Number(raw.minBytes)) && Number(raw.minBytes) > 0 ? Number(raw.minBytes) : 1,
    mustContain: strArray(raw.mustContain, 20),
    workspace,
    allowedPaths,
    role
  };
}
function normalizePlan(raw) {
  if (!raw || typeof raw !== "object") throw new PresetError("\u65B9\u6848\u5FC5\u987B\u662F\u5BF9\u8C61", "root");
  const id = str(raw.id, 64);
  if (!PRESET_ID.test(id)) throw new PresetError(`\u65B9\u6848 id \u975E\u6CD5\uFF1A${id}\uFF08\u5B57\u6BCD\u5F00\u5934\uFF0C\u4EC5\u5B57\u6BCD\u6570\u5B57_-\uFF09`, "id");
  const name = str(raw.name, 80);
  if (!name) throw new PresetError("\u65B9\u6848\u7F3A\u5C11\u540D\u79F0", "name");
  const rolesRaw = raw.roles && typeof raw.roles === "object" ? raw.roles : {};
  const roles = {};
  for (const k of ROLES) roles[k] = normalizeRole2(rolesRaw[k], k);
  const plan = {
    id,
    name,
    builtin: false,
    note: str(raw.note, 1200),
    objective: str(raw.objective, 600),
    roles,
    allowFallbackReview: raw.allowFallbackReview === true,
    gates: Array.isArray(raw.gates) ? raw.gates.slice(0, 20).map((g, i) => ({
      id: str(g?.id, 64) || `gate-${i + 1}`,
      label: str(g?.label, 300),
      how: str(g?.how, 600),
      driverId: str(g?.driverId, 80) || null,
      kind: g?.kind === "health" ? "health" : "manual",
      onFail: str(g?.onFail, 200)
    })) : [],
    rules: strArray(raw.rules, 30),
    handoff: {
      execute: strArray(raw.handoff?.execute, 12),
      review: strArray(raw.handoff?.review, 12)
    },
    fallback: Array.isArray(raw.fallback) ? raw.fallback.slice(0, 20).map((f) => ({
      when: str(f?.when, 200),
      then: str(f?.then, 400)
    })) : [],
    tasks: Array.isArray(raw.tasks) ? raw.tasks.slice(0, 20).map(normalizeTaskTemplate) : [],
    teamId: str(raw.teamId, 64) || null,
    updatedAt: raw.updatedAt ?? null
  };
  const v = validatePlanRoles(plan);
  if (v) throw new PresetError(v.message, v.field);
  return plan;
}
function validatePlanRoles(plan) {
  const d = plan.roles?.decide?.driverId;
  const e = plan.roles?.execute?.driverId;
  const r = plan.roles?.review?.driverId;
  if (e && r && e === r) {
    return { field: "roles.review", message: `\u94C1\u5F8B\uFF1A\u6267\u884C\u4E0E\u5BA1\u67E5\u4E0D\u80FD\u662F\u540C\u4E00\u4E2A\u4EBA\uFF08${e}\uFF09\u3002\u81EA\u5DF1\u7ED9\u81EA\u5DF1\u76D6\u7AE0\u4E0D\u7B97\u5BA1\u67E5\u3002` };
  }
  if (d && e && d === e) {
    return { field: "roles.decide", message: `\u94C1\u5F8B\uFF1A\u88C1\u51B3\u4E0E\u6267\u884C\u4E0D\u80FD\u662F\u540C\u4E00\u4E2A\u4EBA\uFF08${d}\uFF09\u3002\u5199\u4E86\u5C31\u6CA1\u6CD5\u5BA1\u81EA\u5DF1\u3002` };
  }
  if (d && r && d === r && !plan.allowFallbackReview) {
    return { field: "roles.review", message: `\u88C1\u51B3\u4E0E\u5BA1\u67E5\u540C\u4E3A ${d}\uFF1A\u53EA\u6709\u5F00\u542F\u300C\u5BA1\u67E5\u4F4D\u7A7A\u7F3A\u65F6\u88C1\u51B3\u65B9\u515C\u5E95\u300D\u624D\u5141\u8BB8\uFF0C\u4E14\u5FC5\u987B\u8BB0\u98CE\u9669\u3002` };
  }
  return null;
}
function evaluateGates(plan, { health = {}, confirms = {} } = {}) {
  const done = confirms?.[plan.id] ?? {};
  return (plan.gates ?? []).map((g) => {
    const conf = done[g.id] ?? null;
    if (g.kind === "health") {
      const h = g.driverId ? health[g.driverId] ?? null : null;
      return {
        ...g,
        ok: Boolean(h?.ok),
        detail: h ? h.ok ? h.detail ?? "\u63A2\u6D3B\u901A\u8FC7" : `\u63A2\u6D3B\u5931\u8D25\uFF1A${h.detail ?? "\u4E0D\u53EF\u7528"}` : "\u8FD8\u6CA1\u6709\u8FD9\u4E2A\u6210\u5458\u7684\u63A2\u6D3B\u7ED3\u679C",
        confirmedBy: null,
        confirmedAt: null
      };
    }
    return {
      ...g,
      ok: Boolean(conf),
      detail: conf ? `${conf.by} \u4E8E ${conf.at} \u786E\u8BA4` : "\u7B49\u5F85\u4EBA\u5DE5\u786E\u8BA4",
      confirmedBy: conf?.by ?? null,
      confirmedAt: conf?.at ?? null
    };
  });
}
function expandPlan(plan, team, body = {}, opts = {}) {
  void opts;
  const roleLines = [];
  const modelNotes = [];
  for (const key of ROLES) {
    const role = plan.roles?.[key];
    if (!role?.driverId) continue;
    const label = ROLE_LABELS[key];
    roleLines.push(`- ${label}\uFF1A${role.driverId}${role.model ? `\uFF08\u6A21\u578B ${role.model}\uFF09` : ""}`);
    if (role.duty) roleLines.push(`  \u804C\u8D23\uFF1A${role.duty}`);
    if (role.forbid) roleLines.push(`  \u7981\u6B62\uFF1A${role.forbid}`);
    if (role.model) modelNotes.push(`${label} ${role.driverId}\uFF1A${role.model}`);
  }
  const handoffLines = [];
  if (plan.handoff?.execute?.length) {
    handoffLines.push("\u6267\u884C\u65B9\u4EA4\u4ED8\u5FC5\u987B\u5305\u542B\u56DB\u6837\uFF1A");
    plan.handoff.execute.forEach((s, i) => handoffLines.push(`${i + 1}. ${s}`));
  }
  if (plan.handoff?.review?.length) {
    handoffLines.push("\u5BA1\u67E5\u65B9\u56DE\u590D\u5FC5\u987B\u5305\u542B\u4E09\u6837\uFF1A");
    plan.handoff.review.forEach((s, i) => handoffLines.push(`${i + 1}. ${s}`));
  }
  const preamble = [
    plan.rules?.length ? `\u3010\u94C1\u5F8B\u3011
${plan.rules.map((r) => `- ${r}`).join("\n")}` : "",
    roleLines.length ? `\u3010\u89D2\u8272\u5206\u5DE5\u3011
${roleLines.join("\n")}` : "",
    modelNotes.length ? `\u3010\u6A21\u578B\u6807\u6CE8\u3011\uFF08\u4EC5\u8BB0\u5F55\u4E0E\u663E\u793A\uFF0C\u7CFB\u7EDF\u4E0D\u4EE3\u4E3A\u5207\u6362\uFF09
${modelNotes.map((s) => `- ${s}`).join("\n")}` : "",
    handoffLines.length ? `\u3010\u4EA4\u63A5\u683C\u5F0F\u3011
${handoffLines.join("\n")}` : ""
  ].filter(Boolean).join("\n\n");
  const srcTasks = Array.isArray(body.tasks) && body.tasks.length ? body.tasks : (plan.tasks ?? []).map((t) => ({
    title: t.title,
    brief: t.brief,
    requiredCapabilities: t.caps,
    permissionNeeded: t.permission,
    ...t.output ? { outputPath: t.output } : {},
    acceptance: { minBytes: t.minBytes, mustContain: t.mustContain },
    ...t.workspace ? { workspace: t.workspace } : {},
    ...t.allowedPaths?.length ? { allowedPaths: t.allowedPaths } : {},
    ...t.role ? { role: t.role } : {}
  }));
  if (!srcTasks.length) {
    throw new PresetError("\u8BE5\u65B9\u6848\u6CA1\u6709\u4EFB\u52A1\u6A21\u677F\uFF0C\u8BF7\u5728\u6D3E\u5355\u8868\u5355\u91CC\u81F3\u5C11\u586B\u4E00\u4E2A\u4EFB\u52A1", "tasks");
  }
  const tasks = srcTasks.map((t, i) => {
    const brief = [preamble, String(t.brief ?? "").trim()].filter(Boolean).join("\n\n---\n\n");
    const acceptance = { ...t.acceptance ?? {} };
    const anchors = [];
    if (plan.handoff?.execute?.length) anchors.push("diff", "\u539F\u59CB\u8F93\u51FA", "\u672A\u9A8C\u8BC1");
    const must = Array.isArray(acceptance.mustContain) ? acceptance.mustContain.slice() : [];
    for (const a of anchors) if (!must.includes(a)) must.push(a);
    if (must.length) acceptance.mustContain = must;
    const role = String(t.role ?? "").trim().toLowerCase() || "execute";
    if (!ROLES.includes(role)) throw new PresetError(`\u4EFB\u52A1 ${i + 1} \u7684\u4F4D\u7F6E\u53EA\u80FD\u662F ${ROLES.join(" / ")}\uFF0C\u73B0\u5728\u5199\u7684\u662F\u300C${t.role}\u300D`, `tasks[${i}].role`);
    return {
      ...t,
      role,
      brief,
      acceptance,
      meta: {
        ...t.meta ?? {},
        planId: plan.id,
        planName: plan.name,
        teamId: team?.id ?? null,
        roles: Object.fromEntries(ROLES.map((k) => [k, plan.roles?.[k]?.driverId ?? null])),
        models: Object.fromEntries(ROLES.map((k) => [k, plan.roles?.[k]?.model || null])),
        index: i
      }
    };
  });
  const objective = String(body.objective ?? "").trim() || plan.objective || plan.name;
  const reviewer = plan.roles?.review?.driverId || null;
  const wantsReview = body.autoReview !== false && Boolean(reviewer) && tasks.some((t) => t.role !== "review");
  return {
    objective,
    tasks,
    skipDiscussion: body.skipDiscussion ?? true,
    planId: plan.id,
    teamId: team?.id ?? null,
    ...typeof body.excludeMocks === "boolean" ? { excludeMocks: body.excludeMocks } : {},
    ...body.driverId ? { driverId: String(body.driverId) } : {},
    ...typeof body.workspace === "string" && body.workspace.trim() ? { workspace: body.workspace } : {},
    ...Array.isArray(body.allowedPaths) ? { allowedPaths: body.allowedPaths } : {},
    ...wantsReview ? {
      autoReview: {
        driverId: reviewer,
        duty: str(plan.roles.review.duty, 600),
        forbid: str(plan.roles.review.forbid, 600),
        handoff: plan.handoff?.review ?? []
      }
    } : {}
  };
}
var PRESET_ID, ROLES, ROLE_LABELS, MODEL_ENFORCEABLE_KINDS, PresetError, BUILTIN_PLANS, PresetStore;
var init_presets = __esm({
  "src/panel/presets.mjs"() {
    PRESET_ID = /^[A-Za-z][0-9A-Za-z_-]{0,63}$/;
    ROLES = ["decide", "execute", "review"];
    ROLE_LABELS = { decide: "\u88C1\u51B3 / \u6D3E\u53D1", execute: "\u6267\u884C", review: "\u5BA1\u67E5" };
    MODEL_ENFORCEABLE_KINDS = /* @__PURE__ */ new Set(["workbuddy-cli"]);
    PresetError = class extends Error {
      constructor(message, field) {
        super(message);
        this.name = "PresetError";
        this.field = field ?? "root";
        this.status = 400;
      }
    };
    BUILTIN_PLANS = [builtinThreeRoles];
    PresetStore = class {
      /**
       * @param {string} path presets.json 绝对路径
       * @param {{log?: Function, driverKindOf?: (id:string)=>string|null}} [opts]
       */
      constructor(path, opts = {}) {
        this.path = path;
        this.log = opts.log ?? (() => {
        });
        this.driverKindOf = opts.driverKindOf ?? (() => null);
        this.data = { version: 1, teams: [], plans: [], gateConfirms: {} };
        this.load();
      }
      load() {
        if (!existsSync10(this.path)) return this.data;
        try {
          const raw = JSON.parse(readFileSync8(this.path, "utf8"));
          this.data = {
            version: 1,
            teams: Array.isArray(raw.teams) ? raw.teams : [],
            plans: Array.isArray(raw.plans) ? raw.plans : [],
            gateConfirms: raw.gateConfirms && typeof raw.gateConfirms === "object" && !Array.isArray(raw.gateConfirms) ? raw.gateConfirms : {}
          };
        } catch (error) {
          try {
            copyFileSync(this.path, `${this.path}.corrupt-${Date.now()}`);
          } catch {
          }
          this.log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "presets-load-failed", error: error.message, path: this.path });
          this.data = { version: 1, teams: [], plans: [], gateConfirms: {} };
        }
        return this.data;
      }
      /** 原子写：先写 .tmp 再 rename，覆盖前留 .bak。 */
      save() {
        mkdirSync7(dirname6(this.path), { recursive: true });
        if (existsSync10(this.path)) {
          try {
            copyFileSync(this.path, `${this.path}.bak`);
          } catch {
          }
        }
        const tmp = `${this.path}.tmp`;
        writeFileSync6(tmp, JSON.stringify(this.data, null, 2), "utf8");
        renameSync3(tmp, this.path);
        return this.data;
      }
      // ---- 团队
      listTeams() {
        return this.data.teams.map((t) => this.decorateTeam(t));
      }
      getTeam(id) {
        const t = this.data.teams.find((x) => x.id === id);
        return t ? this.decorateTeam(t) : null;
      }
      decorateTeam(t) {
        return {
          ...t,
          members: t.members.map((m) => ({
            ...m,
            kind: this.driverKindOf(m.driverId),
            modelEnforceable: modelEnforceable(this.driverKindOf(m.driverId))
          }))
        };
      }
      upsertTeam(raw) {
        const team = normalizeTeam(raw);
        team.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        const i = this.data.teams.findIndex((t) => t.id === team.id);
        if (i >= 0) this.data.teams[i] = team;
        else this.data.teams.push(team);
        this.save();
        return this.decorateTeam(team);
      }
      deleteTeam(id) {
        const i = this.data.teams.findIndex((t) => t.id === id);
        if (i < 0) return false;
        const used = this.data.plans.filter((p) => p.teamId === id).map((p) => p.id);
        if (used.length) throw new PresetError(`\u56E2\u961F\u88AB\u65B9\u6848\u5F15\u7528\uFF0C\u4E0D\u80FD\u5220\uFF1A${used.join(", ")}`, "teamId");
        this.data.teams.splice(i, 1);
        this.save();
        return true;
      }
      // ---- 方案（内置只读）
      listPlans() {
        return [...BUILTIN_PLANS.map((f) => f()), ...this.data.plans];
      }
      getPlan(id) {
        const b = BUILTIN_PLANS.map((f) => f()).find((p) => p.id === id);
        if (b) return b;
        return this.data.plans.find((p) => p.id === id) ?? null;
      }
      upsertPlan(raw) {
        const id = str(raw?.id, 64);
        if (BUILTIN_PLANS.some((f) => f().id === id)) {
          throw new PresetError("\u5185\u7F6E\u65B9\u6848\u53EA\u8BFB\uFF0C\u8BF7\u7528\u300C\u590D\u5236\u4E3A\u81EA\u5B9A\u4E49\u300D\u518D\u6539", "id");
        }
        const plan = normalizePlan(raw);
        if (plan.teamId && !this.data.teams.some((t) => t.id === plan.teamId)) {
          throw new PresetError(`\u7ED1\u5B9A\u7684\u56E2\u961F\u4E0D\u5B58\u5728\uFF1A${plan.teamId}`, "teamId");
        }
        plan.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        const i = this.data.plans.findIndex((p) => p.id === plan.id);
        if (i >= 0) this.data.plans[i] = plan;
        else this.data.plans.push(plan);
        this.save();
        return plan;
      }
      deletePlan(id) {
        if (BUILTIN_PLANS.some((f) => f().id === id)) throw new PresetError("\u5185\u7F6E\u65B9\u6848\u4E0D\u53EF\u5220\u9664", "id");
        const i = this.data.plans.findIndex((p) => p.id === id);
        if (i < 0) return false;
        this.data.plans.splice(i, 1);
        this.save();
        return true;
      }
      /** 复制内置（或任意）方案为可编辑的自定义方案。 */
      clonePlan(srcId, newId, newName) {
        const src = this.getPlan(srcId);
        if (!src) throw new PresetError(`\u6E90\u65B9\u6848\u4E0D\u5B58\u5728\uFF1A${srcId}`, "id");
        return this.upsertPlan({ ...src, id: newId, name: newName ?? `${src.name}\uFF08\u526F\u672C\uFF09`, builtin: false });
      }
      // ---- 就绪门槛的人工确认
      /** 全部确认记录：{ 方案 id: { 门槛 id: { by, at } } }。 */
      gateConfirms() {
        return this.data.gateConfirms ?? (this.data.gateConfirms = {});
      }
      #findGate(planId, gateId) {
        const plan = this.getPlan(planId);
        if (!plan) throw new PresetError(`\u65B9\u6848\u4E0D\u5B58\u5728\uFF1A${planId}`, "planId");
        const gate = (plan.gates ?? []).find((g) => g.id === gateId);
        if (!gate) throw new PresetError(`\u65B9\u6848 ${planId} \u91CC\u6CA1\u6709\u95E8\u69DB ${gateId}`, "gateId");
        return gate;
      }
      /** 记下「某人于某时确认这条门槛已满足」。只对需要人工确认的门槛有意义，但不强拦。 */
      confirmGate(planId, gateId, by) {
        this.#findGate(planId, gateId);
        const table = this.gateConfirms();
        const planTable = table[planId] && typeof table[planId] === "object" ? table[planId] : table[planId] = {};
        const rec = { by: String(by ?? "").trim().slice(0, 80) || "\u672A\u7F72\u540D", at: (/* @__PURE__ */ new Date()).toISOString() };
        planTable[gateId] = rec;
        this.save();
        return rec;
      }
      unconfirmGate(planId, gateId) {
        this.#findGate(planId, gateId);
        const planTable = this.gateConfirms()[planId];
        if (planTable) delete planTable[gateId];
        this.save();
      }
    };
  }
});

// src/panel/agentTasks.mjs
import { existsSync as existsSync11, mkdirSync as mkdirSync8, readFileSync as readFileSync9, renameSync as renameSync4, writeFileSync as writeFileSync7, copyFileSync as copyFileSync2 } from "node:fs";
import { dirname as dirname7 } from "node:path";
function normalizeStatus2(s) {
  const v = str2(s, 20);
  if (!v) return "pending";
  if (!RUN_TASK_STATUS.includes(v)) {
    throw new AgentTaskError(`\u672A\u77E5\u72B6\u6001\uFF1A${v}\uFF08\u53EF\u7528\uFF1A${RUN_TASK_STATUS.join("/")}\uFF09`, "status");
  }
  return v;
}
function progressOf(run) {
  const tasks = run?.tasks ?? [];
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === "completed").length;
  const deleted = tasks.filter((t) => t.status === "deleted").length;
  const running = tasks.filter((t) => t.status === "in_progress").length;
  const blocked = tasks.filter((t) => t.status === "blocked").length;
  const pending = tasks.filter((t) => t.status === "pending").length;
  const effective = total - deleted;
  const percent = effective > 0 ? Math.round(completed / effective * 100) : 0;
  return { total, completed, deleted, running, blocked, pending, effective, percent, allDone: effective > 0 && completed === effective };
}
var RUN_TASK_STATUS, AgentTaskError, str2, now, AgentTaskStore;
var init_agentTasks = __esm({
  "src/panel/agentTasks.mjs"() {
    RUN_TASK_STATUS = ["pending", "in_progress", "completed", "blocked", "deleted"];
    AgentTaskError = class extends Error {
      constructor(message, field) {
        super(message);
        this.name = "AgentTaskError";
        this.field = field ?? "root";
        this.status = 400;
      }
    };
    str2 = (v, max = 500) => String(v ?? "").trim().slice(0, max);
    now = () => (/* @__PURE__ */ new Date()).toISOString();
    AgentTaskStore = class {
      /**
       * @param {string} path 落盘路径
       * @param {{log?: Function, onChange?: Function, maxRuns?: number}} [opts]
       */
      constructor(path, opts = {}) {
        this.path = path;
        this.log = opts.log ?? (() => {
        });
        this.onChange = opts.onChange ?? (() => {
        });
        this.maxRuns = opts.maxRuns ?? 30;
        this.data = { version: 1, runs: [] };
        this.load();
      }
      load() {
        if (!existsSync11(this.path)) return this.data;
        try {
          const raw = JSON.parse(readFileSync9(this.path, "utf8"));
          this.data = { version: 1, runs: Array.isArray(raw.runs) ? raw.runs : [] };
        } catch (error) {
          try {
            copyFileSync2(this.path, `${this.path}.corrupt-${Date.now()}`);
          } catch {
          }
          this.log({ at: now(), action: "agent-tasks-load-failed", error: error.message });
          this.data = { version: 1, runs: [] };
        }
        return this.data;
      }
      save() {
        mkdirSync8(dirname7(this.path), { recursive: true });
        if (existsSync11(this.path)) {
          try {
            copyFileSync2(this.path, `${this.path}.bak`);
          } catch {
          }
        }
        const tmp = `${this.path}.tmp`;
        writeFileSync7(tmp, JSON.stringify(this.data, null, 2), "utf8");
        renameSync4(tmp, this.path);
      }
      #emit(run) {
        this.save();
        try {
          this.onChange(this.decorate(run));
        } catch (e) {
          this.log({ at: now(), action: "agent-tasks-notify-failed", error: e.message });
        }
      }
      decorate(run) {
        return { ...run, progress: progressOf(run) };
      }
      listRuns() {
        return this.data.runs.map((r) => this.decorate(r));
      }
      getRun(id) {
        const r = this.data.runs.find((x) => x.id === id);
        return r ? this.decorate(r) : null;
      }
      currentRun() {
        const r = this.data.runs[0];
        return r ? this.decorate(r) : null;
      }
      /** 新建批次（同 id 视为重置该批次的任务清单）。 */
      startRun({ id, title, note = "", tasks = [] }) {
        const rid = str2(id, 80);
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(rid)) throw new AgentTaskError(`\u6279\u6B21 id \u975E\u6CD5\uFF1A${rid}`, "id");
        const t = str2(title, 200);
        if (!t) throw new AgentTaskError("\u6279\u6B21\u7F3A\u5C11\u6807\u9898", "title");
        const run = { id: rid, title: t, note: str2(note, 1e3), createdAt: now(), updatedAt: now(), tasks: [] };
        const i = this.data.runs.findIndex((x) => x.id === rid);
        if (i >= 0) this.data.runs.splice(i, 1);
        this.data.runs.unshift(run);
        if (this.data.runs.length > this.maxRuns) this.data.runs.length = this.maxRuns;
        if (tasks.length) this.#merge(run, tasks);
        this.#emit(run);
        return this.decorate(run);
      }
      /** 按 id 合并任务：保住时间戳与顺序，只更新传入的字段。 */
      #merge(run, incoming) {
        if (!Array.isArray(incoming)) throw new AgentTaskError("tasks \u5FC5\u987B\u662F\u6570\u7EC4", "tasks");
        incoming.forEach((raw, idx) => {
          if (!raw || typeof raw !== "object") throw new AgentTaskError(`tasks[${idx}] \u5FC5\u987B\u662F\u5BF9\u8C61`, `tasks[${idx}]`);
          const tid = str2(raw.id, 80);
          if (!tid) throw new AgentTaskError(`tasks[${idx}] \u7F3A\u5C11 id`, `tasks[${idx}].id`);
          const status = normalizeStatus2(raw.status);
          let t = run.tasks.find((x) => x.id === tid);
          if (!t) {
            t = { id: tid, subject: "", status: "pending", detail: "", activeForm: "", createdAt: now(), startedAt: null, endedAt: null };
            run.tasks.push(t);
          }
          if (raw.subject != null) t.subject = str2(raw.subject, 300);
          if (raw.detail != null) t.detail = str2(raw.detail, 2e3);
          if (raw.activeForm != null) t.activeForm = str2(raw.activeForm, 120);
          if (!t.subject) t.subject = tid;
          this.#transition(t, status);
        });
        run.updatedAt = now();
      }
      /** 状态迁移：时间戳由迁移推导，不信调用方传的时间。 */
      #transition(t, status) {
        if (status === t.status) return;
        if (status === "in_progress" && !t.startedAt) t.startedAt = now();
        if (status === "completed") {
          if (!t.startedAt) t.startedAt = now();
          t.endedAt = now();
        }
        if (status !== "completed" && status !== "deleted") t.endedAt = null;
        t.status = status;
      }
      syncTasks(runId, tasks) {
        const run = this.data.runs.find((x) => x.id === runId);
        if (!run) throw new AgentTaskError(`\u6279\u6B21\u4E0D\u5B58\u5728\uFF1A${runId}`, "id");
        this.#merge(run, tasks);
        this.#emit(run);
        return this.decorate(run);
      }
      setStatus(runId, taskId, status, detail) {
        return this.syncTasks(runId, [{ id: taskId, status, ...detail != null ? { detail } : {} }]);
      }
      /** 便捷入口：没有批次就按标题建一个，有就合并。供脚本一条命令推送。 */
      push({ id, title, note, tasks }) {
        const existing = this.data.runs.find((x) => x.id === id);
        if (!existing) return this.startRun({ id, title: title ?? id, note, tasks: tasks ?? [] });
        if (title) existing.title = str2(title, 200);
        if (note != null) existing.note = str2(note, 1e3);
        this.#merge(existing, tasks ?? []);
        this.#emit(existing);
        return this.decorate(existing);
      }
    };
  }
});

// src/panel/autoReview.mjs
import { existsSync as existsSync12, readFileSync as readFileSync10, writeFileSync as writeFileSync8 } from "node:fs";
import { join as join10 } from "node:path";
function buildReviewBody({ execSessionId, objective, tasks = [], results = [], activity = [], autoReview }) {
  const resultOf = new Map(results.map((r) => [r.taskId, r]));
  const changeOf = new Map(activity.filter((r) => r.kind === "change").map((r) => [r.taskId, r]));
  const scope = tasks.find((t) => t.workspace) ?? null;
  const deliver = [];
  let commit = null;
  for (const t of tasks) {
    const r = resultOf.get(t.taskId) ?? {};
    const c = changeOf.get(t.taskId) ?? null;
    const state = r.accepted ? "\u9A8C\u6536\u901A\u8FC7" : r.status === "pending" ? "\u5F85\u6279\u51C6" : r.status ? `\u6CA1\u6709\u901A\u8FC7\uFF08${r.status}\uFF09` : "\u6CA1\u6709\u6267\u884C";
    deliver.push(`- ${t.taskId} ${t.title}\uFF08${r.driverId ?? "\u6CA1\u6709\u6D3E\u7ED9\u6210\u5458"}\uFF0C${state}\uFF09`);
    const conclusion = t.outputPath && existsSync12(t.outputPath) ? extractConclusion(readFileSync10(t.outputPath, "utf8")) : "";
    if (conclusion) deliver.push(`  \u7ED3\u8BBA\uFF1A${conclusion}`);
    if (c?.collectError) deliver.push(`  \u6539\u52A8\uFF1A\u91C7\u96C6\u5931\u8D25\uFF1A${c.collectError}`);
    else if (c?.files?.length) {
      deliver.push(`  \u6539\u52A8\uFF1A${c.files.slice(0, MAX_LIST).map(formatChange).join("\u3001")}${c.files.length > MAX_LIST ? ` \u7B49 ${c.files.length} \u4E2A\u6587\u4EF6` : ""}`);
    }
    if (c?.outOfScope?.length) deliver.push(`  \u8303\u56F4\u5916\u7684\u6539\u52A8\uFF1A${c.outOfScope.slice(0, MAX_LIST).join("\u3001")}`);
    if (c?.commit?.after) commit = c.commit.after;
    if (t.outputPath) deliver.push(`  \u62A5\u544A\uFF1A${t.outputPath}`);
  }
  const handoff = (autoReview?.handoff ?? []).map((s, i) => `${i + 1}. ${s}`).join("\n");
  const brief = [
    "\u4F60\u662F\u672C\u6B21\u4EFB\u52A1\u7684\u5BA1\u67E5\u65B9\u3002\u53EA\u8BFB\u4E0D\u6539\uFF1A\u4E0D\u8981\u4FEE\u6539\u4EFB\u4F55\u9879\u76EE\u6587\u4EF6\uFF0C\u53EA\u4EA7\u51FA\u4E00\u4EFD\u5BA1\u67E5\u62A5\u544A\u3002",
    autoReview?.forbid ? `\u4F60\u7684\u7981\u6B62\u4E8B\u9879\uFF1A${autoReview.forbid}` : "",
    autoReview?.duty ? `\u4F60\u7684\u804C\u8D23\uFF1A${autoReview.duty}` : "",
    "\n\u3010\u5BA1\u67E5\u5BF9\u8C61\u3011",
    `\u6267\u884C\u4F1A\u8BDD\uFF1A${execSessionId}`,
    `\u76EE\u6807\uFF1A${objective}`,
    scope ? `\u6539\u52A8\u76EE\u5F55\uFF1A${scope.workspace}${scope.allowedPaths?.length ? `\uFF08\u5141\u8BB8\u6539\u52A8\uFF1A${scope.allowedPaths.join("\u3001")}\uFF09` : ""}` : "\u6539\u52A8\u76EE\u5F55\uFF1A\u6267\u884C\u65F6\u6CA1\u6709\u586B\u5199\uFF0C\u8BF7\u4EE5\u5404\u4EFB\u52A1\u62A5\u544A\u91CC\u7ED9\u51FA\u7684\u8DEF\u5F84\u4E3A\u51C6",
    commit ? `\u6267\u884C\u7ED3\u675F\u65F6\u7684\u63D0\u4EA4\u53F7\uFF1A${commit}\u3002\u5148\u770B git status \u548C git diff\uFF1B\u6CA1\u6709\u672A\u63D0\u4EA4\u7684\u6539\u52A8\uFF0C\u5C31\u5BF9\u6BD4\u8FD9\u4E2A\u63D0\u4EA4\u53F7\u4E4B\u524D\u7684\u53D8\u5316\u3002` : "",
    "\n\u3010\u6267\u884C\u65B9\u4EA4\u4ED8\u3011",
    ...deliver,
    "\n\u8BF7\u9010\u6761\u6253\u5F00\u62A5\u544A\u6838\u5BF9\uFF1A\u62A5\u544A\u91CC\u5E94\u6709 diff \u539F\u6587\u3001\u6D4B\u8BD5\u547D\u4EE4\u548C\u539F\u59CB\u8F93\u51FA\u3001\u6CA1\u9A8C\u8BC1\u7684\u90E8\u5206\u3002\u4E0A\u9762\u5217\u51FA\u7684\u6539\u52A8\u662F\u9762\u677F\u81EA\u52A8\u91C7\u96C6\u7684\uFF0C\u548C\u62A5\u544A\u5BF9\u4E0D\u4E0A\u65F6\u4EE5\u5B9E\u9645\u6587\u4EF6\u4E3A\u51C6\uFF0C\u5E76\u5199\u8FDB\u95EE\u9898\u3002",
    handoff ? `
\u3010\u5BA1\u67E5\u65B9\u56DE\u590D\u5FC5\u987B\u5305\u542B\u3011
${handoff}` : "",
    "\n\u3010\u8BF7\u56DE\u7B54\u3011",
    "1. \u7ED3\u8BBA\uFF1A\u53EF\u5408 / \u9700\u4FEE\u6539 / \u6253\u56DE\uFF0C\u4E09\u9009\u4E00\uFF0C\u5E76\u7528\u4E00\u53E5\u8BDD\u8BF4\u660E\u7406\u7531\u3002",
    "2. \u6BCF\u6761\u95EE\u9898\uFF1A\u4F4D\u7F6E + \u8BC1\u636E + \u6700\u5C0F\u6539\u6CD5\u3002\u6CA1\u6709\u95EE\u9898\u5C31\u5199\u300C\u65E0\u300D\u3002",
    "3. \u590D\u6838\u65B9\u5F0F\uFF1A\u522B\u4EBA\u600E\u6837\u81EA\u5DF1\u9A8C\u8BC1\u4F60\u7684\u4E3B\u8981\u610F\u89C1\u3002",
    "\n\u3010\u56DE\u590D\u683C\u5F0F\u3011\u62A5\u544A\u5FC5\u987B\u5305\u542B\u4E0B\u9762\u4E09\u8282\uFF0C\u6807\u9898\u6587\u5B57\u539F\u6837\u4FDD\u7559\uFF1A",
    ...REVIEW_SECTIONS
  ].filter(Boolean).join("\n");
  return {
    objective: `\u5BA1\u67E5\uFF1A${objective}`,
    sessionLabel: "review",
    skipDiscussion: true,
    // 审查不能交给模拟成员
    excludeMocks: true,
    driverId: autoReview.driverId,
    tasks: [{
      taskId: "review",
      title: `\u5BA1\u67E5\uFF1A${String(objective).slice(0, 40)}`,
      brief,
      requiredCapabilities: [],
      // 审查方只读不改。权限级别只用于「要不要人工批准」，不会限制成员能做什么，这里如实写成只读
      permissionNeeded: "read",
      ...scope ? { workspace: scope.workspace, allowedPaths: scope.allowedPaths ?? [] } : {},
      outputPath: "review.md",
      acceptance: { minBytes: 200, mustContain: REVIEW_SECTIONS.slice() },
      deadlineMs: 20 * 60 * 1e3,
      meta: { kind: "review", ofSession: execSessionId }
    }]
  };
}
var REVIEW_SECTIONS, RETRY_DELAYS_MS, MAX_LIST, sleep2, AutoReviewer;
var init_autoReview = __esm({
  "src/panel/autoReview.mjs"() {
    init_activity();
    REVIEW_SECTIONS = ["## \u7ED3\u8BBA", "## \u95EE\u9898", "## \u590D\u6838\u65B9\u5F0F"];
    RETRY_DELAYS_MS = [0, 5e3, 2e4, 6e4];
    MAX_LIST = 40;
    sleep2 = (ms) => new Promise((resolve6) => {
      const timer = setTimeout(resolve6, ms);
      timer.unref?.();
    });
    AutoReviewer = class {
      /**
       * @param {object} deps
       * @param {(body: object) => ({status: number, payload: object})|Promise<object>} deps.dispatch 派单函数，返回同 workbench.dispatch
       * @param {(task: object, driverId: string) => string|null} deps.pickPreview 路由预览：这条任务现在会派给谁
       * @param {(sessionId: string) => object|null} deps.readSession 读执行会话：{dir, objective, tasks, results, activity, autoReview}
       * @param {(dir: string, record: object) => void} deps.note 往执行会话的动态里追加一条记录
       * @param {(entry: object) => void} [deps.log]
       * @param {(ms: number) => Promise<void>} [deps.delay] 等待函数，测试时替换
       */
      constructor({ dispatch: dispatch2, pickPreview, readSession, note, log = () => {
      }, delay = sleep2 }) {
        this.dispatch = dispatch2;
        this.pickPreview = pickPreview;
        this.readSession = readSession;
        this.note = note;
        this.log = log;
        this.delay = delay;
      }
      /**
       * 执行会话收尾后调用。不抛错：出错只记日志，返回 null。
       * 返回的 promise 在重试结束后才完成，调用方不必等待。
       *
       * @param {string} sessionId 执行会话号
       * @param {{ok: boolean, error?: string, pendingApprovals?: number}} opts 收尾结果
       * @param {{tracker?: {idle(): Promise<void>}, waitLimitMs?: number}} [extra]
       *   tracker 是这一单的任务动态采集器：先等它把排队的改动快照做完，再读改动记录；最多等 waitLimitMs
       */
      onSettled(sessionId, opts = {}, { tracker = null, waitLimitMs = 15e3 } = {}) {
        return this.#handle(String(sessionId), opts, { tracker, waitLimitMs }).catch((error) => {
          this.log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "auto-review-failed", sessionId, error: error?.message ?? String(error) });
          return null;
        });
      }
      async #handle(sessionId, opts, { tracker, waitLimitMs }) {
        if (tracker?.idle) await Promise.race([tracker.idle(), this.delay(waitLimitMs)]);
        const info = this.readSession(sessionId);
        const config = info?.autoReview;
        if (!info || !config?.driverId) return null;
        if (config.state === "dispatched") return null;
        if (opts.pendingApprovals > 0) {
          this.#skip(info, `\u8FD8\u6709 ${opts.pendingApprovals} \u6761\u4EFB\u52A1\u5F85\u6279\u51C6`);
          return null;
        }
        if (!opts.ok) {
          this.#skip(info, `\u6267\u884C\u6CA1\u6709\u5168\u90E8\u901A\u8FC7${opts.error ? `\uFF1A${String(opts.error).slice(0, 200)}` : ""}`);
          return null;
        }
        const body = buildReviewBody({
          execSessionId: sessionId,
          objective: info.objective || sessionId,
          tasks: info.tasks ?? [],
          results: info.results ?? [],
          activity: info.activity ?? [],
          autoReview: config
        });
        const task = body.tasks[0];
        for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
          const wait = RETRY_DELAYS_MS[attempt];
          if (wait > 0) await this.delay(wait);
          const picked = this.pickPreview(task, config.driverId);
          if (picked !== config.driverId) {
            this.#skip(info, `\u5BA1\u67E5\u4F4D\u6210\u5458 ${config.driverId} \u73B0\u5728\u63A5\u4E0D\u4E86\u5355\uFF08\u4F1A\u6D3E\u7ED9 ${picked ?? "\u6CA1\u6709\u53EF\u9009\u7684\u6210\u5458"}\uFF09\uFF0C\u6CA1\u6709\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355`);
            return null;
          }
          const r = await this.dispatch(body);
          if (r.status === 200) {
            this.#save(info.dir, { state: "dispatched", reviewSessionId: r.payload?.sessionId ?? null, dispatchedAt: (/* @__PURE__ */ new Date()).toISOString() });
            this.#note(info.dir, `\u6267\u884C\u5168\u90E8\u901A\u8FC7\uFF0C\u5DF2\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355\uFF1A\u4F1A\u8BDD ${r.payload?.sessionId ?? "?"}\uFF08\u5BA1\u67E5\u6210\u5458 ${config.driverId}\uFF09`);
            this.log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "auto-review-dispatched", sessionId, reviewSessionId: r.payload?.sessionId ?? null });
            return r.payload;
          }
          if (r.status !== 409) {
            this.#save(info.dir, { state: "failed", error: String(r.payload?.error ?? r.status).slice(0, 300), failedAt: (/* @__PURE__ */ new Date()).toISOString() });
            this.#note(info.dir, `\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355\u6CA1\u6709\u6210\u529F\uFF1A${String(r.payload?.error ?? r.status).slice(0, 200)}`);
            return null;
          }
        }
        const why = `\u684C\u9762\u4E00\u76F4\u88AB\u5360\u7528\uFF0C\u91CD\u8BD5 ${RETRY_DELAYS_MS.length} \u6B21\u540E\u653E\u5F03`;
        this.#save(info.dir, { state: "failed", error: why, failedAt: (/* @__PURE__ */ new Date()).toISOString() });
        this.#note(info.dir, `\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355\u6CA1\u6709\u6210\u529F\uFF1A${why}`);
        return null;
      }
      /** 没有派审查单的原因写进会话目录和动态，之后批准续跑再通过时还会再试。 */
      #skip(info, why) {
        this.#save(info.dir, { state: "skipped", reason: why, skippedAt: (/* @__PURE__ */ new Date()).toISOString() });
        this.#note(info.dir, `\u6CA1\u6709\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355\uFF1A${why}`);
      }
      #save(dir, patch) {
        const file = join10(dir, "auto-review.json");
        let prev = {};
        try {
          prev = JSON.parse(readFileSync10(file, "utf8"));
        } catch {
        }
        writeFileSync8(file, JSON.stringify({ ...prev, ...patch }, null, 2), "utf8");
      }
      #note(dir, summary) {
        try {
          this.note(dir, { kind: "note", taskId: null, actor: "\u9762\u677F", summary });
        } catch (error) {
          this.log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "auto-review-note-failed", dir, error: error?.message ?? String(error) });
        }
      }
    };
  }
});

// src/panel/server.mjs
import { createReadStream, existsSync as existsSync13, readFileSync as readFileSync11, readdirSync as readdirSync2, statSync as statSync7 } from "node:fs";
import { createServer } from "node:http";
import { extname as extname2, join as join11, resolve as resolve4, sep as sep2 } from "node:path";
import { fileURLToPath as fileURLToPath4 } from "node:url";
function checkRequestSource(req) {
  const host = String(req.headers.host ?? "");
  if (!LOCAL_HOST.test(host)) {
    return { status: 403, payload: { error: `Host \u4E0D\u662F\u672C\u673A\u5730\u5740\uFF1A${host}`, code: "host-not-local" } };
  }
  const origin = req.headers.origin;
  if (origin !== void 0 && origin !== `http://${host}`) {
    return { status: 403, payload: { error: "\u8BF7\u6C42\u6765\u6E90\u4E0D\u662F\u672C\u673A\u9762\u677F", code: "origin-mismatch", origin: String(origin).slice(0, 200) } };
  }
  if (req.headers["sec-fetch-site"] === "cross-site") {
    return { status: 403, payload: { error: "\u4E0D\u63A5\u53D7\u8DE8\u7AD9\u8BF7\u6C42", code: "cross-site" } };
  }
  if (["POST", "PUT", "PATCH"].includes(req.method)) {
    const type = String(req.headers["content-type"] ?? "").trim();
    if (!/^application\/json(\s*;|$)/i.test(type)) {
      return {
        status: 415,
        payload: { error: "\u5199\u8BF7\u6C42\u53EA\u63A5\u53D7 application/json", code: "content-type", received: type.slice(0, 100) || "(\u672A\u5E26 content-type)" }
      };
    }
  }
  return null;
}
function resolveSessionDir(sessionsRoot, id) {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    const err = new Error(`\u975E\u6CD5\u4F1A\u8BDD id\uFF1A${id}`);
    err.status = 400;
    err.code = "bad-session-id";
    throw err;
  }
  const root = resolve4(sessionsRoot);
  const dir = resolve4(root, id);
  if (dir !== root && !dir.startsWith(root + sep2)) {
    const err = new Error(`\u4F1A\u8BDD\u76EE\u5F55\u8D8A\u754C\uFF1A${id}`);
    err.status = 400;
    err.code = "path-escape";
    throw err;
  }
  if (!existsSync13(dir) || !statSync7(dir).isDirectory()) {
    const err = new Error(`\u4F1A\u8BDD\u4E0D\u5B58\u5728\uFF1A${id}`);
    err.status = 404;
    err.code = "not-found";
    throw err;
  }
  return dir;
}
function readJsonSafe3(path, fallback = null) {
  if (!existsSync13(path)) return fallback;
  try {
    return JSON.parse(readFileSync11(path, "utf8"));
  } catch {
    return fallback;
  }
}
function readLedgerTail(dir, limit = 80) {
  const path = join11(dir, "ledger.jsonl");
  if (!existsSync13(path)) return [];
  const text = readFileSync11(path, "utf8");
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
  const meta = readJsonSafe3(join11(dir, "meta.json")) ?? {};
  const results = readJsonSafe3(join11(dir, "results.json")) ?? [];
  const approvals = readJsonSafe3(join11(dir, "approvals.json")) ?? [];
  const counts = {
    total: results.length,
    accepted: results.filter((r) => r.accepted).length,
    pending: results.filter((r) => r.status === TASK_STATUS.PENDING).length,
    // 阻塞单列：它是「成员说卡住了」，不该混进 failed 让人以为做坏了。
    blocked: results.filter((r) => r.status === TASK_STATUS.BLOCKED).length,
    failed: results.filter((r) => !r.accepted && r.status !== TASK_STATUS.PENDING && r.status !== TASK_STATUS.BLOCKED).length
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
    hasSummary: existsSync13(join11(dir, "summary.md")),
    // 有产物但没 results.json 说明还在跑（或中断），前端据此显示「运行中/未完成」
    running: results.length === 0
  };
}
function describeJob(sessionsRoot, jobs, lock, id) {
  const dir = resolveSessionDir(sessionsRoot, id);
  const sessionId = dir.split(/[\\/]/).pop();
  const rec = jobs.get(sessionId);
  if (rec) {
    const { dir: _dir, ...rest2 } = rec;
    return { ...rest2, source: "memory" };
  }
  const meta = readJsonSafe3(join11(dir, "meta.json")) ?? {};
  const tasks = readJsonSafe3(join11(dir, "tasks.json")) ?? [];
  const results = readJsonSafe3(join11(dir, "results.json"));
  const approvals = readJsonSafe3(join11(dir, "approvals.json")) ?? [];
  const snap = lock.snapshot();
  const lockedHere = Boolean(snap.busy && snap.sessionId === sessionId);
  const settled = Array.isArray(results) && results.length > 0;
  return {
    sessionId,
    phase: settled ? results.every((r) => r.accepted) ? "done" : "failed" : lockedHere ? "running" : "interrupted",
    source: "inferred",
    startedAt: meta.startedAt ?? null,
    endedAt: null,
    error: null,
    pendingApprovals: approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING).length,
    taskCount: tasks.length,
    gui: null,
    driverId: lockedHere ? snap.driverId : null,
    note: "\u9762\u677F\u91CD\u542F\u540E\u6267\u884C\u767B\u8BB0\u4F1A\u4E22\u5931\uFF0C\u8FD9\u91CC\u7684\u9636\u6BB5\u662F\u6309\u4F1A\u8BDD\u6587\u4EF6\u63A8\u65AD\u7684"
  };
}
function syncProgressFromLedger(agentTasks, sessionId, entry) {
  if (!agentTasks || !entry || typeof entry.taskId !== "string" || !entry.taskId) return false;
  let status;
  let detail;
  switch (entry.step) {
    case "task.assigned":
      status = "in_progress";
      detail = `\u6210\u5458 ${entry.driver}`;
      break;
    case "task.pending":
      status = "in_progress";
      detail = "\u7B49\u5F85\u4EBA\u5DE5\u6279\u51C6";
      break;
    case "task.unroutable":
      status = "blocked";
      detail = `\u65E0\u4EBA\u63A5\u5355\uFF1A${(entry.rejected ?? []).map((r) => `${r.driverId}\uFF08${r.reason}\uFF09`).join("\uFF1B") || "\u6CA1\u6709\u53EF\u7528\u6210\u5458"}`;
      break;
    case "task.assign-failed":
      status = "blocked";
      detail = `\u6D3E\u5355\u5931\u8D25\uFF1A${entry.error ?? ""}`;
      break;
    case "task.failed":
      status = "blocked";
      detail = entry.timeout ? "\u6267\u884C\u8D85\u65F6" : `\u6267\u884C\u5931\u8D25\uFF1A${entry.detail ?? ""}`;
      break;
    case "task.blocked":
      status = "blocked";
      detail = `\u6210\u5458\u58F0\u660E\u53D7\u963B\uFF1A${entry.reason ?? ""}`;
      break;
    case "task.verified":
      if (entry.ok) {
        status = "completed";
        detail = entry.verdict ?? "\u9A8C\u6536\u901A\u8FC7";
      } else {
        status = "blocked";
        detail = `\u9A8C\u6536\u4E0D\u901A\u8FC7\uFF1A${entry.verdict ?? ""}`;
      }
      break;
    default:
      return false;
  }
  agentTasks.setStatus(`dispatch-${sessionId}`, entry.taskId, status, String(detail).slice(0, 300));
  return true;
}
function listSessions(sessionsRoot) {
  if (!existsSync13(sessionsRoot)) return [];
  return readdirSync2(sessionsRoot, { withFileTypes: true }).filter((d) => d.isDirectory() && ID_PATTERN.test(d.name)).map((d) => join11(sessionsRoot, d.name)).map(summarizeSession).sort((a, b) => String(b.startedAt ?? "").localeCompare(String(a.startedAt ?? "")));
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
  const resuming = /* @__PURE__ */ new Set();
  const driverKindOf = (id) => controller.drivers.find((d) => d.id === id)?.kind ?? null;
  const presets = new PresetStore(opts.presetsPath ?? join11(sessionsRoot, ".presets.json"), { log, driverKindOf });
  const hub = new SseHub({ pingMs: opts.ssePingMs ?? 15e3, log });
  const lock = new GuiLock(join11(sessionsRoot, ".gui-lock.json"), {
    log,
    onChange: (snap) => hub.broadcast("job.phase", { sessionId: snap.sessionId ?? null, phase: snap.busy ? "lock" : "unlock", lock: snap })
  });
  lock.init();
  const jobs = new JobRegistry(hub, { log });
  hub.start();
  const agentTasks = new AgentTaskStore(opts.agentTasksPath ?? join11(sessionsRoot, ".agent-tasks.json"), {
    log,
    onChange: (run) => hub.broadcast("agentTasks.updated", { runId: run.id, progress: run.progress })
  });
  const prevEvent = controller.onEvent;
  controller.onEvent = (evt) => {
    prevEvent(evt);
    forwardEvent(evt, { controller, jobs, hub, lock, log });
    if (evt?.type === "ledger.append" && typeof evt.sessionId === "string") {
      try {
        syncProgressFromLedger(agentTasks, evt.sessionId, evt.entry);
      } catch (error) {
        log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "progress-sync-failed", sessionId: evt.sessionId, error: error?.message ?? String(error) });
      }
    }
  };
  function withLock(key, fn) {
    const prev = locks.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    locks.set(key, next.catch(() => {
    }));
    return next;
  }
  function activityHooks() {
    const tracker = new ActivityTracker({ log });
    const hooks = {
      beforeAssign: async (ctx) => withSummary(ctx.task, await tracker.beforeAssign(ctx)),
      // 控制核心不等待这个挂钩，这里的拒绝必须在内部接住，不能变成未处理拒绝
      afterTask: (ctx) => {
        tracker.settle(ctx).catch((error) => log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "activity-settle-failed", error: error?.message ?? String(error) }));
      }
    };
    hooks.tracker = tracker;
    return hooks;
  }
  const autoReview = new AutoReviewer({
    dispatch: async (body) => {
      await controller.probeDrivers();
      return dispatch({ controller, sessionsRoot, lock, jobs, hub, log, agentTasks }, body, activityHooks());
    },
    pickPreview: (task, driverId) => controller.previewRoute(task, ["mock"], driverId)?.picked?.driver?.id ?? null,
    readSession: (sessionId) => {
      const dir = resolveSessionDir(sessionsRoot, sessionId);
      if (!existsSync13(join11(dir, "tasks.json"))) return null;
      const file = join11(dir, "auto-review.json");
      let config = null;
      try {
        config = JSON.parse(readFileSync11(file, "utf8"));
      } catch {
      }
      return {
        dir,
        objective: (readJsonSafe3(join11(dir, "meta.json")) ?? {}).objective ?? "",
        tasks: readJsonSafe3(join11(dir, "tasks.json")) ?? [],
        results: readJsonSafe3(join11(dir, "results.json")) ?? [],
        activity: readActivity(dir),
        autoReview: config
      };
    },
    note: (dir, record) => appendActivity(dir, record),
    log
  });
  async function handleApi(req, res, url) {
    const { pathname } = url;
    const q = url.searchParams;
    if (req.method === "GET" && pathname === "/api/health") {
      return sendJson(res, 200, { ok: true, pid: process.pid, sessionsRoot, at: (/* @__PURE__ */ new Date()).toISOString(), lock: lock.snapshot() });
    }
    if (req.method === "GET" && pathname === "/api/lock") {
      return sendJson(res, 200, lock.snapshot());
    }
    if (req.method === "GET" && pathname === "/api/job") {
      return sendJson(res, 200, describeJob(sessionsRoot, jobs, lock, q.get("id")));
    }
    if (req.method === "GET" && pathname === "/api/stream") {
      hub.add(req, res);
      return;
    }
    if (req.method === "GET" && pathname === "/api/artifact") {
      const dir = resolveSessionDir(sessionsRoot, q.get("id"));
      if (q.get("mode") === "diff") {
        const r2 = await readTaskDiff(dir, q.get("taskId"));
        return sendJson(res, r2.status, r2.payload);
      }
      const r = readArtifactFile(dir, q.get("taskId"));
      if (r.headers) {
        res.writeHead(r.status, r.headers);
        return res.end(r.body);
      }
      return sendJson(res, r.status, r.payload);
    }
    if (req.method === "GET" && pathname === "/api/agent-tasks") {
      const id = q.get("id");
      if (id) {
        const run = agentTasks.getRun(id);
        if (!run) return sendJson(res, 404, { error: `\u6279\u6B21\u4E0D\u5B58\u5728\uFF1A${id}` });
        return sendJson(res, 200, { run });
      }
      return sendJson(res, 200, { runs: agentTasks.listRuns(), current: agentTasks.currentRun() });
    }
    if (req.method === "POST" && pathname === "/api/agent-tasks") {
      const body = await readBody(req);
      const run = agentTasks.push(body);
      log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "agent-tasks-push", runId: run.id, percent: run.progress.percent });
      return sendJson(res, 200, { ok: true, run });
    }
    if (req.method === "POST" && pathname === "/api/agent-tasks/status") {
      const body = await readBody(req);
      const run = agentTasks.setStatus(String(body.runId ?? ""), String(body.taskId ?? ""), body.status, body.detail);
      return sendJson(res, 200, { ok: true, run });
    }
    if (req.method === "GET" && pathname === "/api/presets") {
      return sendJson(res, 200, {
        teams: presets.listTeams(),
        plans: presets.listPlans(),
        roles: ROLES,
        // 前端「选产品」下拉的可选项：只列真实注册进来的成员，不硬编码
        products: controller.drivers.map((d) => ({ id: d.id, kind: d.kind })),
        presetsPath: presets.path,
        // 就绪门槛的人工确认记录：{ 方案 id: { 门槛 id: { by, at } } }
        gateConfirms: presets.gateConfirms()
      });
    }
    if (req.method === "POST" && pathname === "/api/gates/confirm") {
      const body = await readBody(req);
      const confirm = presets.confirmGate(String(body.planId ?? ""), String(body.gateId ?? ""), body.by);
      log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "gate-confirmed", planId: String(body.planId), gateId: String(body.gateId), by: confirm.by });
      try {
        hub.broadcast("presets.changed", { reason: "gate-confirmed" });
      } catch {
      }
      return sendJson(res, 200, { ok: true, confirm });
    }
    if (req.method === "DELETE" && pathname === "/api/gates/confirm") {
      presets.unconfirmGate(String(q.get("planId") ?? ""), String(q.get("gateId") ?? ""));
      try {
        hub.broadcast("presets.changed", { reason: "gate-unconfirmed" });
      } catch {
      }
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === "GET" && pathname === "/api/teams") {
      return sendJson(res, 200, { teams: presets.listTeams() });
    }
    if (req.method === "POST" && pathname === "/api/teams") {
      const body = await readBody(req);
      const team = presets.upsertTeam(body);
      log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "team-saved", teamId: team.id });
      return sendJson(res, 200, { ok: true, team });
    }
    if (req.method === "DELETE" && pathname === "/api/teams") {
      const gone = presets.deleteTeam(q.get("id"));
      if (!gone) return sendJson(res, 404, { error: `\u56E2\u961F\u4E0D\u5B58\u5728\uFF1A${q.get("id")}` });
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === "GET" && pathname === "/api/plans") {
      return sendJson(res, 200, { plans: presets.listPlans() });
    }
    if (req.method === "POST" && pathname === "/api/plans") {
      const body = await readBody(req);
      const plan = presets.upsertPlan(body);
      log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "plan-saved", planId: plan.id });
      return sendJson(res, 200, { ok: true, plan });
    }
    if (req.method === "DELETE" && pathname === "/api/plans") {
      const gone = presets.deletePlan(q.get("id"));
      if (!gone) return sendJson(res, 404, { error: `\u65B9\u6848\u4E0D\u5B58\u5728\uFF1A${q.get("id")}` });
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === "POST" && pathname === "/api/plans/clone") {
      const body = await readBody(req);
      const plan = presets.clonePlan(String(body.srcId ?? ""), String(body.id ?? ""), body.name);
      return sendJson(res, 200, { ok: true, plan });
    }
    if (req.method === "GET" && pathname === "/api/plan-preview") {
      const plan = presets.getPlan(q.get("id"));
      if (!plan) return sendJson(res, 404, { error: `\u65B9\u6848\u4E0D\u5B58\u5728\uFF1A${q.get("id")}` });
      const team = plan.teamId ? presets.getTeam(plan.teamId) : null;
      const sample = !plan.tasks?.length;
      const seed = sample ? { tasks: [{ title: "\uFF08\u793A\u4F8B\u4EFB\u52A1\uFF09", brief: "\uFF08\u8FD9\u91CC\u6362\u6210\u4F60\u6D3E\u5355\u65F6\u586B\u7684\u6307\u4EE4\uFF09" }] } : {};
      const out = expandPlan(plan, team, seed, { driverKindOf });
      const probes = Object.fromEntries((await controller.probeDrivers()).map((p) => [p.id, p]));
      const gates = evaluateGates(plan, { health: probes, confirms: presets.gateConfirms() });
      return sendJson(res, 200, { planId: plan.id, teamId: team?.id ?? null, sample, gates, ...out });
    }
    if (req.method === "POST" && pathname === "/api/dispatch") {
      let body = await readBody(req);
      if (body && typeof body === "object" && body.planId) {
        const plan = presets.getPlan(String(body.planId));
        if (!plan) return sendJson(res, 404, { error: `\u65B9\u6848\u4E0D\u5B58\u5728\uFF1A${body.planId}`, field: "planId" });
        const teamId = body.teamId ?? plan.teamId;
        const team = teamId ? presets.getTeam(String(teamId)) : null;
        if (teamId && !team) return sendJson(res, 404, { error: `\u56E2\u961F\u4E0D\u5B58\u5728\uFF1A${teamId}`, field: "teamId" });
        try {
          body = { ...expandPlan(plan, team, body, { driverKindOf }), sessionLabel: body.sessionLabel };
        } catch (error) {
          if (error instanceof PresetError) return sendJson(res, 400, { error: error.message, field: error.field });
          throw error;
        }
        log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "dispatch-plan", planId: plan.id, teamId: team?.id ?? null });
      }
      await controller.probeDrivers();
      const hooks = activityHooks();
      const r = dispatch({ controller, sessionsRoot, lock, jobs, hub, log, agentTasks }, body, {
        ...hooks,
        onSettled: (sessionId, opts2) => {
          autoReview.onSettled(sessionId, opts2, { tracker: hooks.tracker });
        }
      });
      return sendJson(res, r.status, r.payload);
    }
    if (req.method === "GET" && pathname === "/api/sessions") {
      const sessions = listSessions(sessionsRoot).map((s) => ({
        ...s,
        // 文件推不出的「现在是否在跑」由执行登记补上；登记只在本次面板进程内有效
        job: jobs.get(s.id) ? { phase: jobs.get(s.id).phase, pendingApprovals: jobs.get(s.id).pendingApprovals } : null
      }));
      return sendJson(res, 200, { sessions });
    }
    if (req.method === "GET" && pathname === "/api/approvals") {
      return sendJson(res, 200, { pending: listPendingApprovals(sessionsRoot) });
    }
    if (req.method === "GET" && pathname === "/api/drivers") {
      const probes = await controller.probeDrivers();
      return sendJson(res, 200, { drivers: probes });
    }
    if (req.method === "POST" && pathname === "/api/drivers/circuit") {
      const body = await readBody(req);
      const driverId = String(body.driverId ?? "");
      if (!controller.drivers.some((d) => d.id === driverId)) {
        return sendJson(res, 400, { error: `\u6CA1\u6709\u8FD9\u4E2A\u6210\u5458\uFF1A${driverId || "(\u7A7A)"}`, field: "driverId" });
      }
      const action = body.action === "trip" || body.action === "reset" ? body.action : null;
      if (!action) return sendJson(res, 400, { error: "action \u53EA\u80FD\u662F trip\uFF08\u7194\u65AD\uFF09\u6216 reset\uFF08\u89E3\u9664\uFF09", field: "action" });
      let circuit;
      if (action === "reset") {
        controller.circuit.reset(driverId);
        circuit = controller.circuit.describe(driverId);
      } else {
        circuit = controller.circuit.trip(driverId, body.reason, body.cooldownMs);
      }
      log({
        at: (/* @__PURE__ */ new Date()).toISOString(),
        action: action === "reset" ? "circuit-reset" : "circuit-trip",
        driverId,
        by: String(body.by ?? "").slice(0, 80) || null,
        reason: body.reason ?? null
      });
      try {
        hub.broadcast("drivers.changed", { driverId, action, circuit });
      } catch {
      }
      return sendJson(res, 200, { ok: true, action, driverId, circuit });
    }
    if (req.method === "GET" && pathname === "/api/session") {
      const dir = resolveSessionDir(sessionsRoot, q.get("id"));
      const meta = readJsonSafe3(join11(dir, "meta.json")) ?? {};
      const store = new ApprovalStore(dir);
      const approvals = store.list();
      const tasks = readJsonSafe3(join11(dir, "tasks.json")) ?? [];
      return sendJson(res, 200, {
        ...summarizeSession(dir),
        meta,
        tasks,
        // 依赖边由 tasks.json 现算，不另存文件：老会话没有 dependsOn 就是空数组
        dependencies: tasks.flatMap((t) => (Array.isArray(t.dependsOn) ? t.dependsOn : []).map((from) => ({ from, to: t.taskId }))),
        results: readJsonSafe3(join11(dir, "results.json")) ?? [],
        approvals,
        pending: approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING),
        ledger: readLedgerTail(dir, Number(q.get("tail") ?? 80)),
        summary: readTextSafe(join11(dir, "summary.md")),
        plan: readTextSafe(join11(dir, "plan.md")),
        activity: readActivity(dir),
        autoReview: readJsonSafe3(join11(dir, "auto-review.json"))
      });
    }
    if (req.method === "POST" && pathname === "/api/session/notes") {
      const body = await readBody(req);
      const text = String(body.text ?? "").trim();
      if (!text) return sendJson(res, 400, { error: "\u7559\u8A00\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A", field: "text" });
      if (text.length > 2e3) return sendJson(res, 400, { error: "\u7559\u8A00\u6700\u591A 2000 \u5B57", field: "text" });
      const dir = resolveSessionDir(sessionsRoot, body.sessionId);
      const taskId = typeof body.taskId === "string" ? body.taskId.slice(0, 80) : null;
      if (taskId) {
        const tasks = readJsonSafe3(join11(dir, "tasks.json")) ?? [];
        if (!tasks.some((t) => t.taskId === taskId)) return sendJson(res, 404, { error: `\u4F1A\u8BDD\u91CC\u6CA1\u6709\u4EFB\u52A1 ${taskId}`, field: "taskId" });
      }
      const note = appendActivity(dir, {
        kind: "note",
        taskId: taskId || null,
        // 署名只作提示：本机的调用方共用一个面板，面板分不出是谁写的
        actor: String(body.by ?? "").trim().slice(0, 40) || "\u672A\u7F72\u540D",
        summary: text
      });
      log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "session-note", sessionId: body.sessionId, taskId: note.taskId, by: note.actor });
      try {
        hub.broadcast("session.updated", { sessionId: body.sessionId });
      } catch {
      }
      return sendJson(res, 200, { ok: true, note });
    }
    if (req.method === "GET" && pathname === "/api/route") {
      const dir = resolveSessionDir(sessionsRoot, q.get("id"));
      const taskId = q.get("taskId");
      const tasks = readJsonSafe3(join11(dir, "tasks.json")) ?? [];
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
        const tasks = readJsonSafe3(join11(dir, "tasks.json")) ?? [];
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
        for (const taskId of taskIds) {
          appendActivity(dir, {
            kind: "decision",
            taskId,
            decision,
            actor: String(body.decidedBy ?? "panel").slice(0, 40),
            summary: typeof body.note === "string" && body.note ? body.note.slice(0, 500) : ""
          });
        }
        return sendJson(res, 200, { ok: true, resumed: false, applied });
      }
      if (resuming.has(dir)) {
        return sendJson(res, 409, {
          error: "\u8FD9\u4E2A\u4F1A\u8BDD\u5DF2\u6709\u4E00\u6B21\u7EED\u8DD1\u5728\u6267\u884C\uFF0C\u7B49\u5B83\u7ED3\u675F\u518D\u63D0\u4EA4\uFF1B\u8FDB\u5EA6\u7528 GET /api/job \u67E5\u8BE2",
          code: "resume-in-progress",
          sessionId: body.sessionId
        });
      }
      resuming.add(dir);
      const resumeSessionId = dir.split(/[\\/]/).pop();
      try {
        jobs.start({ sessionId: resumeSessionId, dir, taskCount: taskIds.length, taskIds, gui: null, driverId: null });
        const sessionTasks = readJsonSafe3(join11(dir, "tasks.json")) ?? [];
        const hasRole = sessionTasks.some((t) => t?.role);
        const resumeHooks = activityHooks();
        const result = await withLock(dir, () => controller.resume({
          sessionDir: dir,
          decisions: taskIds.map((taskId) => ({
            taskId,
            decision,
            decidedBy: body.decidedBy ?? "panel",
            note: body.note ?? null
          })),
          hooks: resumeHooks,
          ...hasRole ? { driverId: rolePreferenceOfTask } : {}
        }));
        for (const taskId of taskIds) {
          appendActivity(dir, {
            kind: "decision",
            taskId,
            decision,
            actor: String(body.decidedBy ?? "panel").slice(0, 40),
            summary: typeof body.note === "string" && body.note ? body.note.slice(0, 500) : ""
          });
        }
        log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "decide+resume", dir, taskIds, decision });
        const pendingApprovals = result.pendingApprovals?.length ?? 0;
        jobs.finish(resumeSessionId, { ok: result.ok, pendingApprovals });
        autoReview.onSettled(resumeSessionId, { ok: result.ok, pendingApprovals }, { tracker: resumeHooks.tracker });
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
          pendingApprovals,
          summaryPath: result.summaryPath
        });
      } catch (error) {
        try {
          jobs.abort(resumeSessionId, { error: error?.message ?? String(error) });
        } catch (e) {
          log({ at: (/* @__PURE__ */ new Date()).toISOString(), action: "resume-abort-failed", error: e?.message ?? String(e) });
        }
        throw error;
      } finally {
        resuming.delete(dir);
      }
    }
    return sendJson(res, 404, { error: `\u672A\u77E5\u63A5\u53E3 ${req.method} ${pathname}` });
  }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        const blocked = checkRequestSource(req);
        if (blocked) return sendJson(res, blocked.status, blocked.payload);
      }
      if (req.method === "GET" && url.pathname === "/api") {
        return sendJson(res, 200, {
          ok: true,
          note: "\u5199\u8BF7\u6C42\u53EA\u63A5\u53D7 application/json\uFF1B\u5E26 Origin \u7684\u8BF7\u6C42\uFF0COrigin \u5FC5\u987B\u662F\u672C\u673A\u9762\u677F\u5730\u5740",
          routes: API_ROUTES
        });
      }
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
      return await serveStatic(req, res, url);
    } catch (error) {
      const status = error.status ?? 500;
      if (status >= 500) log({ at: (/* @__PURE__ */ new Date()).toISOString(), error: error.message, path: url.pathname });
      return sendJson(res, status, { error: error.message, code: error.code ?? null, field: error.field ?? null });
    }
  });
  async function serveStatic(req, res, url) {
    const name = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
    if (!/^[\w.-]+$/.test(name)) {
      return sendJson(res, 400, { error: "\u975E\u6CD5\u8DEF\u5F84" });
    }
    const file = join11(HERE, name);
    const type = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" }[extname2(name)] ?? "application/octet-stream";
    if (!file.startsWith(resolve4(HERE)) || !existsSync13(file) || !statSync7(file).isFile()) {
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
    /** S1 工作台组件暴露给测试/冒烟：锁快照、SSE 连接数、后台任务登记。 */
    workbench: { hub, lock, jobs, presets, agentTasks },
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
      return new Promise((ok) => {
        hub.close();
        lock.releaseProcess();
        server.close(() => ok());
      });
    }
  };
}
function readTextSafe(path) {
  if (!existsSync13(path)) return "";
  try {
    return readFileSync11(path, "utf8");
  } catch {
    return "";
  }
}
var HERE, ID_PATTERN, MAX_BODY, API_ROUTES, LOCAL_HOST;
var init_server = __esm({
  "src/panel/server.mjs"() {
    init_task();
    init_approvals();
    init_task();
    init_assets();
    init_workbench();
    init_presets();
    init_agentTasks();
    init_activity();
    init_autoReview();
    HERE = fileURLToPath4(new URL(".", import.meta.url));
    ID_PATTERN = /^[0-9A-Za-z_-]{1,80}$/;
    MAX_BODY = 1024 * 1024;
    API_ROUTES = [
      { method: "GET", path: "/api", desc: "\u63A5\u53E3\u6E05\u5355\uFF08\u5C31\u662F\u672C\u54CD\u5E94\uFF09\u3002query\u3001body \u5217\u51FA\u8BE5\u63A5\u53E3\u7528\u5230\u7684\u53C2\u6570\u540D" },
      { method: "GET", path: "/api/health", desc: "\u5B58\u6D3B\u63A2\u6D4B\uFF1A\u8FDB\u7A0B\u53F7\u3001\u4F1A\u8BDD\u6839\u76EE\u5F55\u3001\u684C\u9762\u9501\u5FEB\u7167" },
      { method: "GET", path: "/api/sessions", desc: "\u4F1A\u8BDD\u6458\u8981\u5217\u8868\u3002\u6BCF\u6761\u5E26 job\uFF1A\u672C\u9762\u677F\u8FDB\u7A0B\u767B\u8BB0\u8FC7\u7684\u6267\u884C\u9636\u6BB5\uFF0C\u6CA1\u6709\u5219\u4E3A null" },
      { method: "GET", path: "/api/session", query: ["id", "tail"], desc: "\u5355\u4E2A\u4F1A\u8BDD\uFF1A\u4EFB\u52A1\u3001\u7ED3\u679C\u3001\u6279\u51C6\u8BB0\u5F55\u3001\u8D26\u672C\u5C3E\u90E8\u3001\u603B\u7ED3\u3001\u8BA8\u8BBA\u7EC8\u7A3F\u3001\u52A8\u6001 activity\uFF08\u8C01\u5206\u6D3E\u3001\u8C01\u6539\u4E86\u54EA\u4E9B\u6587\u4EF6\u3001\u53D7\u963B\u6216\u5931\u8D25\u3001\u7559\u8A00\u3001\u4EBA\u5DE5\u51B3\u5B9A\uFF09\u3001autoReview\uFF08\u6267\u884C\u901A\u8FC7\u540E\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355\u7684\u72B6\u6001\uFF0C\u6CA1\u6709\u8981\u6C42\u81EA\u52A8\u5BA1\u67E5\u65F6\u4E3A null\uFF09" },
      { method: "POST", path: "/api/session/notes", body: ["sessionId", "text", "by", "taskId"], desc: "\u7ED9\u4F1A\u8BDD\u5199\u4E00\u6761\u7559\u8A00\u3002\u4EBA\u548C agent \u90FD\u80FD\u5199\uFF1B\u7F72\u540D\u53EA\u662F\u63D0\u793A\uFF0C\u4E0D\u4EE3\u8868\u8EAB\u4EFD\u3002\u4E0B\u4E00\u4F4D\u6210\u5458\u63A5\u5355\u65F6\u4F1A\u5728\u6307\u4EE4\u5F00\u5934\u770B\u5230" },
      { method: "GET", path: "/api/job", query: ["id"], desc: "\u4E00\u5F20\u5355\u8DD1\u5230\u54EA\u4E00\u6B65\u3002phase \u53D6 running\u3001done\u3001failed\u3001interrupted \u4E4B\u4E00\uFF1BpendingApprovals \u662F\u7B49\u5F85\u4EBA\u5DE5\u6279\u51C6\u7684\u6570\u91CF" },
      { method: "GET", path: "/api/approvals", desc: "\u6240\u6709\u4F1A\u8BDD\u91CC\u7B49\u5F85\u6279\u51C6\u7684\u4EFB\u52A1" },
      { method: "GET", path: "/api/route", query: ["id", "taskId"], desc: "\u8DEF\u7531\u9884\u89C8\uFF1A\u8FD9\u5F20\u4EFB\u52A1\u4F1A\u6D3E\u7ED9\u8C01\uFF0C\u5176\u4ED6\u6210\u5458\u4E3A\u4EC0\u4E48\u88AB\u6DD8\u6C70" },
      { method: "GET", path: "/api/drivers", desc: "\u6210\u5458\u5217\u8868\u4E0E\u63A2\u6D3B\u7ED3\u679C\uFF0C\u6BCF\u9879\u5E26 circuit\uFF08\u662F\u5426\u7194\u65AD\u3001\u4F55\u65F6\u6062\u590D\u3001\u662F\u4E0D\u662F\u624B\u52A8\u7194\u65AD\uFF09" },
      { method: "POST", path: "/api/drivers/circuit", body: ["driverId", "action", "reason", "cooldownMs"], desc: "\u624B\u52A8\u7194\u65AD\u6216\u89E3\u9664\u67D0\u4E2A\u6210\u5458\u3002action \u53D6 trip\uFF08\u7194\u65AD\uFF09\u6216 reset\uFF08\u89E3\u9664\uFF09" },
      { method: "GET", path: "/api/lock", desc: "\u684C\u9762\u5360\u7528\u60C5\u51B5" },
      { method: "GET", path: "/api/stream", desc: "\u4E8B\u4EF6\u6D41\uFF08SSE\uFF09\uFF1Aledger.append\u3001job.phase\u3001session.updated\u3001agentTasks.updated" },
      { method: "GET", path: "/api/artifact", query: ["id", "taskId", "mode"], desc: "\u8BFB\u53D6\u4EFB\u52A1\u4EA7\u7269\u7684\u6587\u672C\uFF08256KB \u622A\u65AD\uFF09\uFF1Bmode=diff \u65F6\u8FD4\u56DE\u8BE5\u4EFB\u52A1\u6539\u52A8\u76F8\u5BF9 git HEAD \u7684\u7EDF\u4E00 diff\uFF08\u975E git \u76EE\u5F55\u660E\u786E\u8FD4\u56DE\u65E0\u57FA\u7EBF\uFF09" },
      { method: "POST", path: "/api/dispatch", body: ["objective", "tasks", "planId", "teamId", "sessionLabel", "driverId", "excludeMocks", "skipDiscussion", "workspace", "allowedPaths", "autoReview"], desc: "\u6D3E\u5355\u3002\u8BF7\u6C42\u8FD4\u56DE\u65F6\u6267\u884C\u5DF2\u5728\u540E\u53F0\u5F00\u59CB\uFF0C\u8FDB\u5EA6\u7528 /api/job \u67E5\u3002\u9ED8\u8BA4\u4E0D\u6D3E\u7ED9\u6A21\u62DF\u6210\u5458\uFF0C\u6F14\u7EC3\u65F6\u4F20 excludeMocks:false\u3002workspace \u662F\u8981\u6539\u7684\u9879\u76EE\u76EE\u5F55\uFF08\u7EDD\u5BF9\u8DEF\u5F84\uFF09\uFF0CallowedPaths \u662F\u5141\u8BB8\u6539\u52A8\u7684\u76F8\u5BF9\u8DEF\u5F84\uFF0C\u4E24\u8005\u90FD\u53EF\u5199\u5728\u5355\u6761\u4EFB\u52A1\u91CC\uFF1B\u4EFB\u52A1\u7ED3\u675F\u540E\u4F1A\u8BB0\u5F55\u6539\u4E86\u54EA\u4E9B\u6587\u4EF6\u3002\u5355\u6761\u4EFB\u52A1\u53EF\u4EE5\u5199 role\uFF08\u7531\u54EA\u4E2A\u4F4D\u7F6E\u505A\uFF1Adecide\u3001execute\u3001review\uFF09\uFF0C\u4F4D\u7F6E\u5BF9\u5E94\u7684\u6210\u5458\u53D6\u81EA\u6240\u9009\u65B9\u6848\u3002\u9009\u4E86\u65B9\u6848\u4E14\u65B9\u6848\u6709\u5BA1\u67E5\u6210\u5458\u65F6\uFF0C\u6267\u884C\u5168\u90E8\u901A\u8FC7\u540E\u81EA\u52A8\u53E6\u53D1\u4E00\u5F20\u5BA1\u67E5\u5355\uFF1B\u4F20 autoReview:false \u5173\u95ED" },
      { method: "POST", path: "/api/decide", body: ["sessionId", "taskIds", "decision", "decidedBy", "note", "resume"], desc: "\u6279\u51C6\u6216\u62D2\u7EDD\u4EFB\u52A1\u3002resume \u4E0D\u662F false \u65F6\uFF0C\u7B49\u540E\u7EED\u8DD1\u7ED3\u675F\u624D\u8FD4\u56DE\uFF1B\u540C\u4E00\u4F1A\u8BDD\u5DF2\u6709\u7EED\u8DD1\u5728\u6267\u884C\u65F6\u8FD4\u56DE 409\uFF0Ccode \u4E3A resume-in-progress" },
      { method: "GET", path: "/api/agent-tasks", query: ["id"], desc: "\u52A9\u624B\u81EA\u5DF1\u7684\u4EFB\u52A1\u62C6\u89E3\u4E0E\u8FDB\u5EA6" },
      { method: "POST", path: "/api/agent-tasks", body: ["id", "title", "note", "tasks"], desc: "\u65B0\u5EFA\u6216\u5408\u5E76\u4E00\u4E2A\u8FDB\u5EA6\u6279\u6B21" },
      { method: "POST", path: "/api/agent-tasks/status", body: ["runId", "taskId", "status", "detail"], desc: "\u66F4\u65B0\u4E00\u6761\u8FDB\u5EA6\u7684\u72B6\u6001" },
      { method: "GET", path: "/api/presets", desc: "\u65B9\u6848\u3001\u56E2\u961F\u3001\u89D2\u8272\u4F4D\u548C\u5DF2\u6CE8\u518C\u7684\u6210\u5458" },
      { method: "GET", path: "/api/teams", desc: "\u56E2\u961F\u5217\u8868" },
      { method: "POST", path: "/api/teams", body: ["id", "name", "members"], desc: "\u65B0\u5EFA\u6216\u4FEE\u6539\u56E2\u961F" },
      { method: "DELETE", path: "/api/teams", query: ["id"], desc: "\u5220\u9664\u56E2\u961F" },
      { method: "GET", path: "/api/plans", desc: "\u65B9\u6848\u5217\u8868" },
      { method: "POST", path: "/api/plans", body: ["id", "name", "objective", "teamId", "roles", "rules", "handoff", "tasks"], desc: "\u65B0\u5EFA\u6216\u4FEE\u6539\u65B9\u6848" },
      { method: "DELETE", path: "/api/plans", query: ["id"], desc: "\u5220\u9664\u65B9\u6848" },
      { method: "POST", path: "/api/plans/clone", body: ["srcId", "id", "name"], desc: "\u590D\u5236\u65B9\u6848" },
      { method: "GET", path: "/api/plan-preview", query: ["id"], desc: "\u65B9\u6848\u5C55\u5F00\u9884\u89C8\uFF1A\u4F1A\u4E0B\u53D1\u6210\u54EA\u4E9B\u4EFB\u52A1\uFF0C\u4E0D\u5EFA\u4F1A\u8BDD\u3002gates \u7ED9\u51FA\u6BCF\u6761\u5C31\u7EEA\u95E8\u69DB\u662F\u5426\u901A\u8FC7" },
      { method: "POST", path: "/api/gates/confirm", body: ["planId", "gateId", "by"], desc: "\u786E\u8BA4\u65B9\u6848\u7684\u4E00\u6761\u5C31\u7EEA\u95E8\u69DB\u5DF2\u6EE1\u8DB3\uFF08\u7528\u4E8E\u7CFB\u7EDF\u67E5\u4E0D\u51FA\u6765\u7684\u9879\u76EE\uFF0C\u4F8B\u5982\u79EF\u5206\u4F59\u989D\uFF09" },
      { method: "DELETE", path: "/api/gates/confirm", query: ["planId", "gateId"], desc: "\u53D6\u6D88\u4E00\u6761\u95E8\u69DB\u786E\u8BA4" }
    ];
    LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/;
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
      _keys: ["$comment", "version", "sessionsRoot", "routePolicy", "scheduler", "panel", "notify", "drivers"],
      routePolicy: {
        _keys: ["$comment", "maxConcurrent", "weights"],
        weights: { _keys: ["fit", "availability", "cost"] }
      },
      // 调度：parallel=false 时逐条串行；cliMax/guiMax 是分池并发上限
      scheduler: { _keys: ["$comment", "parallel", "cliMax", "guiMax"] },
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
import { existsSync as existsSync14, mkdirSync as mkdirSync9, readFileSync as readFileSync12, writeFileSync as writeFileSync9 } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { dirname as dirname8, join as join12, resolve as resolve5 } from "node:path";
import { fileURLToPath as fileURLToPath5 } from "node:url";
function loadConfig() {
  const candidates = [
    process.env.AGENT_COLLAB_CONFIG,
    join12(ROOT, "config", "collab.json"),
    join12(process.cwd(), "config", "collab.json")
  ].filter(Boolean);
  let rawText = null;
  let configDir = join12(ROOT, "config");
  let embedded = false;
  for (const p of candidates) {
    if (existsSync14(p)) {
      rawText = readFileSync12(p, "utf8");
      configDir = dirname8(resolve5(p));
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
    // 配置目录要带出来：方案/团队预设落在 config/presets.json，与 collab.json 同处，
    // 单文件分发时 configDir 就是产物所在目录，不会写到用户 cwd 里去。
    configDir,
    sessionsRoot: process.env.AGENT_COLLAB_SESSIONS ?? resolve5(configDir, raw.sessionsRoot ?? (embedded ? "./sessions" : "../sessions")),
    panel: { port: 7788, host: "127.0.0.1", ...raw.panel ?? {} }
  };
}
function buildController(config, { verbose = true } = {}) {
  const { drivers, skipped } = createDrivers(config.drivers);
  if (skipped.length && verbose) {
    console.log("\u5DF2\u8DF3\u8FC7\u6210\u5458\uFF1A");
    for (const s of skipped) console.log(`  - ${s.id}\uFF1A${s.reason}`);
  }
  const outbox = join12(config.sessionsRoot, "outbox.jsonl");
  const panelUrl = config.panel?.enabled === false ? null : `http://${config.panel.host}:${config.panel.port}`;
  const channels = (config.notify?.channels ?? [{ type: "json" }]).filter((c) => c.enabled !== false).map((c) => c.type === "json" ? { ...c, path: outbox } : c);
  const notifier = new Notifier({ channels, outboxPath: outbox, panelUrl });
  const controller = new CollabController({
    drivers,
    sessionsRoot: config.sessionsRoot,
    notifier,
    routePolicy: config.routePolicy,
    // 调度开关：不配就是串行（与旧行为一致）
    scheduler: config.scheduler,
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
    spec = JSON.parse(readFileSync12(resolve5(tasksPath), "utf8"));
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
\u8D26\u672C\uFF1A${join12(result.session.dir, "ledger.jsonl")}`);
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
  return new Promise((resolve6) => {
    const s = createNetServer();
    s.once("error", () => resolve6(false));
    s.listen(port, host, () => s.close(() => resolve6(true)));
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
    presetsPath: join12(config.configDir ?? join12(ROOT, "config"), "presets.json"),
    log: (entry) => {
      if (!entry || entry.action === "dispatch") return;
      const tail = entry.error ?? JSON.stringify(entry);
      console.error(`[panel] ${entry.action ?? "event"} ${tail}`);
    }
  });
  const info = await panel.listen(actual, host);
  if (actual !== base) console.log(`\u7AEF\u53E3 ${base} \u88AB\u5360\u7528\uFF0C\u9762\u677F\u6539\u7528 ${actual}`);
  const portFile = join12(config.sessionsRoot, ".panel-port.json");
  try {
    mkdirSync9(config.sessionsRoot, { recursive: true });
    writeFileSync9(portFile, JSON.stringify({
      port: actual,
      url: info.url,
      pid: process.pid,
      startedAt: (/* @__PURE__ */ new Date()).toISOString()
    }, null, 2));
  } catch (error) {
    console.error(`[panel] \u7AEF\u53E3\u6587\u4EF6\u5199\u5165\u5931\u8D25\uFF08${portFile}\uFF09\uFF1A${error?.message ?? error}`);
  }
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
    HERE2 = dirname8(fileURLToPath5(import.meta.url));
    ROOT = resolve5(HERE2, "..");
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
globalThis.__COLLAB_ASSETS__ = { "config/collab.json": '{\r\n  "$comment": "agent-collab \u8FD0\u884C\u914D\u7F6E\u3002sessionsRoot \u76F8\u5BF9\u672C\u6587\u4EF6\u89E3\u6790\uFF0C\u4FDD\u8BC1\u81EA\u5305\u542B\u3002drivers \u91CC\u6BCF\u4E2A\u6761\u76EE\u5BF9\u5E94\u4E00\u4E2A\u6267\u884C\u6210\u5458\uFF1Acapabilities \u4E3A {\u80FD\u529B: \u7B49\u7EA70..1}\uFF0Ccost \u4E3A\u76F8\u5BF9\u6210\u672C\u6307\u6570\uFF08\u8D8A\u5C0F\u8D8A\u4FBF\u5B9C\uFF09\u3002",\r\n  "version": 2,\r\n  "sessionsRoot": "../sessions",\r\n  "routePolicy": {\r\n    "maxConcurrent": 1,\r\n    "weights": { "fit": 0.6, "availability": 0.25, "cost": 0.15 }\r\n  },\r\n  "scheduler": {\r\n    "parallel": false,\r\n    "cliMax": 2,\r\n    "guiMax": 1,\r\n    "$comment": "parallel=false \u65F6\u9010\u6761\u4E32\u884C\uFF08\u65E7\u884C\u4E3A\uFF09\u3002\u5F00\u4E86\u4EE5\u540E\uFF1AGUI \u6210\u5458\u56FA\u5B9A 1 \u4E2A\uFF08\u62A2\u771F\u4EBA\u684C\u9762\uFF09\uFF0CCLI \u6210\u5458\u6700\u591A cliMax \u4E2A\uFF1B\u540C\u4E00\u6539\u52A8\u76EE\u5F55\u7684\u5199\u4EFB\u52A1\u4ECD\u7136\u4E32\u884C\u3002"\r\n  },\r\n  "panel": {\r\n    "port": 7788,\r\n    "host": "127.0.0.1",\r\n    "$comment": "\u53EA\u76D1\u542C\u56DE\u73AF\u5730\u5740\uFF1A\u9762\u677F\u80FD\u6279\u51C6\u4E0D\u53EF\u9006\u52A8\u4F5C\uFF0C\u4E0D\u8BE5\u66B4\u9732\u5230\u5C40\u57DF\u7F51\u3002\u7AEF\u53E3\u5360\u7528\u4F1A\u81EA\u52A8\u987A\u5EF6\u3002"\r\n  },\r\n  "notify": {\r\n    "channels": [\r\n      { "type": "json" },\r\n      { "type": "console" },\r\n      {\r\n        "type": "wecom",\r\n        "enabled": false,\r\n        "$comment": "\u542F\u7528\u524D\u628A enabled \u6539 true\uFF0C\u5E76\u8BBE WECOM_WEBHOOK_URL\uFF1BmentionOnApproval \u586B\u4F01\u4E1A\u5FAE\u4FE1 userid\uFF0C\u6536\u5230\u5F85\u6279\u51C6\u901A\u77E5\u65F6 @ \u5230\u4EBA\u3002",\r\n        "mentionOnApproval": [],\r\n        "timeoutMs": 8000\r\n      }\r\n    ]\r\n  },\r\n  "drivers": [\r\n    {\r\n      "id": "mock-planner",\r\n      "kind": "mock",\r\n      "latencyMs": 200,\r\n      "persona": "\u89C4\u5212\u578B\u6210\u5458",\r\n      "cost": 1,\r\n      "capabilities": { "text": 0.9, "file-write": 0.8, "planning": 0.95 }\r\n    },\r\n    {\r\n      "id": "mock-writer",\r\n      "kind": "mock",\r\n      "latencyMs": 400,\r\n      "persona": "\u5199\u4F5C\u578B\u6210\u5458",\r\n      "cost": 1.2,\r\n      "capabilities": { "text": 0.95, "file-write": 0.95, "writing": 0.95 }\r\n    },\r\n    {\r\n      "id": "doubao",\r\n      "kind": "doubao",\r\n      "enabled": true,\r\n      "cost": 3,\r\n      "autoGrantPermission": true,\r\n      "capabilities": { "file-write": 0.9, "local-exec": 0.9, "gui-control": 0.85 },\r\n      "$comment": "\u771F\u8DD1\u524D\u628A enabled \u6539\u4E3A true\uFF1B\u9700\u8C46\u5305\u4EE5 --remote-debugging-port=9222 \u542F\u52A8\u4E14\u5904\u4E8E\u5DE5\u4F5C\u6A21\u5F0F\u3002cost \u9AD8\u662F\u56E0\u4E3A\u5B83\u5360\u7528\u771F\u4EBA\u684C\u9762\u3002"\r\n    },\r\n    {\r\n      "id": "workbuddy",\r\n      "kind": "workbuddy-cli",\r\n      "enabled": false,\r\n      "cost": 2,\r\n      "permissionMode": "acceptEdits",\r\n      "timeoutMs": 1200000,\r\n      "capabilities": { "file-write": 0.95, "local-exec": 0.9, "doc-gen": 0.92, "analysis": 0.9 },\r\n      "$comment": "\u975E\u4EA4\u4E92\u8DEF\u7EBF\uFF1A\u5185\u7F6E codebuddy CLI\uFF08-p + JSON \u8F93\u51FA + --add-dir \u9650\u5B9A\u53EF\u5199\u76EE\u5F55\uFF09\u3002\u8BE5\u5B89\u88C5\u5305\u53EA\u6709 lite \u6784\u5EFA\u3001\u6CA1\u6709\u4EA4\u4E92\u754C\u9762\uFF0C\u56E0\u6B64\u51ED\u636E\u5FC5\u987B\u5916\u90E8\u63D0\u4F9B\uFF1Anpm run wb:set-token \u5199\u5165 .credentials/codebuddy-token\uFF08\u9700\u540C\u65F6\u5E26 CODEBUDDY_INTERNET_ENVIRONMENT=internal\uFF0C\u5426\u5219\u4E2D\u56FD\u7248\u4F1A\u8BA4\u8BC1\u5931\u8D25\uFF09\u3002\u672A\u914D\u51ED\u636E\u65F6\u9759\u6001\u5224\u5931\u8D25\u3001\u4E0D\u542F\u5B50\u8FDB\u7A0B\u3001\u8DEF\u7531\u81EA\u52A8\u8DF3\u8FC7\u3002\u8BCA\u65AD\uFF1Anpm run wb:diagnose\u3002"\r\n    },\r\n    {\r\n      "id": "workbuddy-ui",\r\n      "kind": "workbuddy",\r\n      "enabled": true,\r\n      "cost": 3,\r\n      "capabilities": { "file-write": 0.95, "local-exec": 0.95, "doc-gen": 0.9, "gui-control": 0.8 },\r\n      "$comment": "\u5DF2\u63A5\u901A\uFF082026-12-04 14:36 \u771F\u673A\u9A8C\u8BC1\u901A\u8FC7\uFF09\u3002\u524D\u7F6E\uFF1AWorkBuddy \u4EE5 --remote-debugging-port=9223 \u542F\u52A8\uFF08\u53CC\u51FB wb-restart-with-cdp.cmd\uFF0C\u6BCF\u6B21\u91CD\u542F\u5E94\u7528\u540E\u90FD\u8981\u91CD\u8DD1\uFF09\uFF0C\u9009\u62E9\u5668\u5DF2 calibrated\u3002\u786C\u7EA6\u675F\uFF1A\u5E94\u7528\u53EA\u6709 1 \u4E2A renderer \u9875\u9762\uFF0Cdriver \u4E0E\u7528\u6237\u5171\u4EAB\u540C\u4E00\u89C6\u56FE\u2014\u2014\u6D3E\u5355\u671F\u95F4\u4E0D\u5F97\u5207\u6362\u4F1A\u8BDD\uFF0C\u5426\u5219 readResult \u4F1A\u8BFB\u5230\u522B\u7684\u4F1A\u8BDD\u3002\u6539\u7248\u540E\u91CD\u8DD1 scripts/probe-ui.mjs \u91CD\u65B0\u6821\u51C6\u3002"\r\n    },\r\n    {\r\n      "id": "qwenwork-ui",\r\n      "kind": "qwenwork",\r\n      "enabled": true,\r\n      "cost": 3,\r\n      "endpoint": "http://127.0.0.1:9225",\r\n      "selectorsPath": "C:/Users/Lenovo/.dsh/agent-collab/src/drivers/qwenwork-selectors.json",\r\n      "capabilities": { "file-write": 0.92, "local-exec": 0.9, "doc-gen": 0.9, "gui-control": 0.85 },\r\n      "$comment": "\u5343\u95EE\u529E\u516C\uFF08QwenWork 2.4.4\uFF09\u3002\u524D\u7F6E\uFF1AQwenWorkCN.exe --remote-debugging-port=9225\uFF08Launcher.exe \u4E0D\u8F6C\u53D1\u8C03\u8BD5\u53C2\u6570\uFF09\uFF1B\u9009\u62E9\u5668\u5DF2 calibrated\uFF0C\u4F1A\u8BDD\u9501\u7528 URL \u7684 chat id\u3002"\r\n    },\r\n    {\r\n      "id": "dsh",\r\n      "kind": "dsh",\r\n      "enabled": false,\r\n      "cost": 2,\r\n      "capabilities": { "file-write": 0.9, "local-exec": 0.9, "doc-gen": 0.95, "gui-control": 0.8 },\r\n      "selectorsPath": "C:/Users/Lenovo/.dsh/agent-collab/src/drivers/dsh-selectors.json",\r\n      "endpoint": "http://127.0.0.1:9224",\r\n      "$comment": "\u5BA1\u67E5/\u65B9\u6848\u6210\u5458\u3002WorkBuddy \u79EF\u5206\u8017\u5C3D\u540E\u7531 DSH \u63A5\u624B\u8BBE\u8BA1\u4E0E\u4EE3\u7801\u5BA1\u67E5\u3002doc-gen 0.95 \u9AD8\u4E8E workbuddy-ui \u7684 0.9\uFF0C\u65B9\u6848\u7C7B\u4EFB\u52A1\u4F18\u5148\u8DEF\u7531\u5230\u5B83\u3002\u590D\u7528 WorkBuddyDriver\uFF08DSH \u4E5F\u662F Electron\uFF0C\u4E14\u65E0 CLI\uFF09\u3002\u524D\u7F6E\uFF1ADSH \u4EE5 --remote-debugging-port=9224 \u542F\u52A8\uFF08\u684C\u9762\u300C\u542F\u52A8DSH\uFF08\u534F\u4F5C\uFF09\u300D\uFF09\uFF0C\u4E14 dsh-selectors.json \u5FC5\u987B calibrated\u2014\u2014\u672A\u6821\u51C6\u65F6 health \u8FD4\u56DE false\u3001\u8DEF\u7531\u81EA\u52A8\u8DF3\u8FC7\uFF0C\u4E0D\u4F1A\u8BEF\u6D3E\u3002"\r\n    }\r\n  ]\r\n}\r\n', "doubao-selectors.json": '{\n  "$comment": "\u8C46\u5305\u5BA2\u6237\u7AEF CDP \u9009\u62E9\u5668\u4E0E\u7B49\u5F85\u53C2\u6570\u3002P0 \u5B9E\u6D4B\uFF082026-12-04\uFF09\u786E\u8BA4\u7684\u7A33\u5B9A\u951A\u70B9\uFF0CUI \u6539\u7248\u65F6\u53EA\u6539\u8FD9\u91CC\uFF0C\u4E0D\u6539 driver \u4EE3\u7801\u3002",\n  "version": 1,\n  "endpoint": "http://127.0.0.1:9222",\n  "target": {\n    "type": "page",\n    "urlIncludes": ["doubao-chat/chat"]\n  },\n  "chat": {\n    "inputSelector": ".ProseMirror",\n    "sendButton": { "ariaLabel": "\u53D1\u9001" },\n    "workingMarkers": ["\u6B63\u5728\u5DE5\u4F5C\u4E2D", "\u751F\u6210\u4E2D", "\u6267\u884C\u4E2D", "\u6B63\u5728\u6267\u884C"],\n    "doneMarkers": ["\u5171\u7528\u65F6", "\u5DF2\u5B8C\u6210", "\u8017\u65F6"],\n    "envButton": { "text": "\u672C\u5730\u7535\u8111", "testId": "chat_input_action_mode" },\n    "permissionButton": { "ariaLabel": "\u5168\u90E8\u5141\u8BB8", "text": "\u5168\u90E8\u5141\u8BB8" },\n    "newTaskButton": { "text": "\u65B0\u5DE5\u4F5C\u4EFB\u52A1" },\n    "workTab": { "text": "\u5DE5\u4F5C" }\n  },\n  "timing": {\n    "afterClickMs": 1200,\n    "afterInsertMs": 400,\n    "afterSendMs": 2000,\n    "pollIntervalMs": 3000,\n    "hardTimeoutMs": 600000\n  }\n}\n', "workbuddy-selectors.json": '{\n  "_status": "calibrated",\n  "_calibratedAt": "2026-12-04T14:26:00+08:00",\n  "_target": "WorkBuddy 5.11.3 / Electron 37.10.3 / Chrome 138\uFF08\u5B9E\u6D4B\u4E8E 127.0.0.1:9223\uFF09",\n  "_reverified": "2026-12-05 \u5728 5.12.3 \u4E0A\u91CD\u63A2\uFF08scripts/probe-ui.mjs --port 9223\uFF09\uFF1A\u53EF\u7F16\u8F91\u5143\u7D20\u6574\u9875\u4ECD 1 \u4E2A\u3001\u300C\u65B0\u5EFA\u4EFB\u52A1\u300D\u3001aria-label=\u53D1\u9001\u3001data-testid \u4ECD\u53EA\u6709 titlebar-row\uFF0C\u951A\u70B9\u5168\u90E8\u6CBF\u7528\uFF0C\u672A\u6539\u9009\u62E9\u5668\u3002\u6CE8\u610F 5.12.3 \u8D77\u771F\u5B9E\u4E3B\u7A0B\u5E8F\u662F versions/<ver>/WorkBuddy-app.exe\uFF0C\u9876\u5C42 WorkBuddy.exe \u53EA\u662F\u542F\u52A8\u58F3\u3001\u4E0D\u8F6C\u53D1\u8C03\u8BD5\u53C2\u6570\u3002",\n  "_howCalibrated": [\n    "\u542F\u52A8\uFF1A\u53CC\u51FB wb-restart-with-cdp.cmd\uFF08\u5148\u6740\u8FDB\u7A0B\u518D\u5E26 --remote-debugging-port=9223 \u91CD\u542F\uFF0C\u5E76\u81EA\u68C0\u7AEF\u53E3\uFF09",\n    "\u63A2\u6D4B\uFF1Anode scripts/probe-ui.mjs --port 9223 --shot probe-workbuddy.png",\n    "\u590D\u6838\uFF1Anode scripts/_inspect.mjs\uFF08\u8F93\u5165\u6846\u5019\u9009\u3001\u8F93\u5165\u533A\u6309\u94AE\u3001\u9875\u811A\u6807\u8BB0\u4E00\u6B21\u6027\u5217\u51FA\uFF09"\n  ],\n  "_evidence": {\n    "composer": "\u9996\u9875\u4E0E\u4F1A\u8BDD\u9875\u5171\u7528\u540C\u4E00\u4E2A\u53EF\u7F16\u8F91\u5143\u7D20 div[contenteditable=true]\uFF08class _editable_1cxd2_1\uFF09\uFF0C\u6574\u9875\u53EA\u6709 1 \u4E2A\u3002\u9996\u9875\u6CA1\u6709\u4EFB\u4F55 data-testid \u951A\u70B9\uFF08\u6574\u9875\u4EC5 titlebar-row\uFF09\uFF0C\u6240\u4EE5\u9009\u62E9\u5668\u4E0D\u80FD\u4F9D\u8D56 conversation-input",\n    "sendButton": "\u7A7A\u8F93\u5165\u65F6\u8F93\u5165\u533A\u6CA1\u6709\u53D1\u9001\u6309\u94AE\uFF0856x32 \u90A3\u4E2A\u662F\u8FDE\u63A5\u5668 chip\uFF09\uFF0C\u56E0\u6B64\u4EE5 Enter \u63D0\u4EA4\u4E3A\u4E3B\u3001\u6309\u94AE\u4E3A\u515C\u5E95",\n    "newTask": "\u4FA7\u680F\u300C\u65B0\u5EFA\u4EFB\u52A1\u300D\u6309\u94AE\uFF0C\u6587\u5B57\u7CBE\u786E\u5339\u914D\uFF1B\u70B9\u51FB\u540E\u89C6\u56FE\u5207\u5230\u9996\u9875\uFF08\u6807\u9898 WorkBuddy, \u6211\u5E2E\u4F60\uFF09",\n    "stop": "\u8FD0\u884C\u4E2D\u51FA\u73B0 aria-label=\u505C\u6B62 \u7684 32x32 \u6309\u94AE",\n    "markers": "\u8FD0\u884C\u4E2D\u9875\u811A text=\u6B63\u5728\u6267\u884C\u547D\u4EE4/\u5DF2\u6D88\u8017\uFF1B\u7ED3\u675F\u540E\u53D8\u4E3A \u5171\u6D88\u8017\uFF08conversation-finished-footer\uFF09\u3002\u6CE8\u610F\u4E24\u4E2A\u9875\u811A\u4F1A\u540C\u65F6\u5B58\u5728\u4E8E DOM\uFF0C\u5224\u5B9A\u65F6 done \u9700\u538B\u8FC7 working"\n  },\n  "endpoint": "http://127.0.0.1:9223",\n  "target": {\n    "type": "page",\n    "urlIncludes": ["renderer/index"],\n    "urlExcludes": ["windowKind=settings", "windowAppId=settings"]\n  },\n  "ui": {\n    "composer": "div[contenteditable=\\"true\\"]",\n    "sendKey": "Enter",\n    "sendButton": { "ariaLabel": "\u53D1\u9001" },\n    "newTaskButton": { "text": "\u65B0\u5EFA\u4EFB\u52A1" },\n    "stopButton": { "ariaLabel": "\u505C\u6B62" },\n    "alwaysNewTask": false\n  },\n  "markers": {\n    "working": ["\u6B63\u5728\u6267\u884C\u547D\u4EE4", "\u601D\u8003\u4E2D", "\u6B63\u5728\u6267\u884C", "\u6B63\u5728\u751F\u6210"],\n    "done": ["\u5171\u6D88\u8017"]\n  },\n  "timing": {\n    "afterClickMs": 800,\n    "afterInsertMs": 500,\n    "afterSendMs": 2500,\n    "pollIntervalMs": 3000,\n    "hardTimeoutMs": 900000\n  }\n}\n', "qwenwork-selectors.json": '{\n  "_status": "calibrated",\n  "name": "\u5343\u95EE\u529E\u516C",\n  "_calibratedAt": "2026-12-07T00:35:00+08:00",\n  "_target": "\u5343\u95EE\u529E\u516C 2.4.4-26120201 / Electron\uFF08\u5B9E\u6D4B\u4E8E 127.0.0.1:9225\uFF09",\n  "_howCalibrated": [\n    "\u542F\u52A8\uFF1AQwenWorkCN.exe --remote-debugging-port=9225\uFF08Launcher.exe \u4E0D\u8F6C\u53D1\u8C03\u8BD5\u53C2\u6570\uFF0C\u5FC5\u987B\u76F4\u63A5\u542F\u52A8\u7248\u672C\u76EE\u5F55\u91CC\u7684\u4E3B\u7A0B\u5E8F\uFF09",\n    "\u63A2\u6D4B\uFF1ACDP /json \u53EA\u6709 1 \u4E2A page\uFF0CURL \u542B out/renderer/index.html#windowId=main",\n    "\u6838\u5BF9\uFF1Acontenteditable \u8F93\u5165\u6846 1 \u4E2A\uFF0Caria-label=\u63CF\u8FF0\u4EFB\u52A1\uFF0C\u8F93\u5165/\u8C03\u7528\u6280\u80FD\uFF1B\u53D1\u9001\u6309\u94AE aria-label=\u53D1\u9001\u6D88\u606F\uFF1B\u65B0\u4EFB\u52A1\u6309\u94AE aria-label=\u65B0\u4EFB\u52A1"\n  ],\n  "_evidence": {\n    "composer": "\u6574\u9875\u552F\u4E00\u7684 div[contenteditable=\\"true\\"][role=\\"textbox\\"]\uFF0Caria-label=\u63CF\u8FF0\u4EFB\u52A1\uFF0C\u8F93\u5165/\u8C03\u7528\u6280\u80FD",\n    "sendButton": "\u7A7A\u8F93\u5165\u65F6 aria-label=\u53D1\u9001\u6D88\u606F \u7684\u6309\u94AE\u4E3A disabled\uFF1BEnter \u4E3A\u4E3B\u3001\u6309\u94AE\u4E3A\u515C\u5E95",\n    "newTask": "\u5DE6\u4E0A\u89D2 aria-label=\u65B0\u4EFB\u52A1\uFF1B\u70B9\u51FB\u540E\u56DE\u5230\u9996\u9875\uFF08\u6709\u4EC0\u4E48\u9700\u8981\u6211\u641E\u5B9A\u7684\uFF1F\uFF09",\n    "stop": "\u8FD0\u884C\u4E2D\u51FA\u73B0 aria-label=\u505C\u6B62 \u7684\u6309\u94AE",\n    "markers": "\u4EFB\u52A1\u5B8C\u6210\u9875\u811A\u663E\u793A\u300C\u4EFB\u52A1\u5DF2\u5B8C\u6210\u300D\uFF1B\u8FD0\u884C\u4E2D\u4F1A\u51FA\u73B0\u300C\u601D\u8003\u4E2D / \u6B63\u5728\u6267\u884C\u300D\u7B49\u6587\u6848"\n  },\n  "endpoint": "http://127.0.0.1:9225",\n  "session": {\n    "mode": "url"\n  },\n  "target": {\n    "type": "page",\n    "urlIncludes": ["out/renderer/index"],\n    "urlExcludes": ["windowKind=settings", "windowAppId=settings"]\n  },\n  "ui": {\n    "composer": "div[contenteditable=\\"true\\"][role=\\"textbox\\"]",\n    "sendKey": "Enter",\n    "sendButton": { "ariaLabel": "\u53D1\u9001\u6D88\u606F" },\n    "newTaskButton": { "ariaLabel": "\u65B0\u4EFB\u52A1" },\n    "stopButton": { "ariaLabel": "\u505C\u6B62" },\n    "alwaysNewTask": true\n  },\n  "markers": {\n    "working": ["\u6B63\u5728\u6267\u884C\u547D\u4EE4", "\u601D\u8003\u4E2D", "\u6B63\u5728\u6267\u884C", "\u6B63\u5728\u751F\u6210"],\n    "done": ["\u4EFB\u52A1\u5DF2\u5B8C\u6210"]\n  },\n  "timing": {\n    "afterClickMs": 800,\n    "afterInsertMs": 400,\n    "afterSendMs": 1500,\n    "pollIntervalMs": 3000,\n    "hardTimeoutMs": 600000\n  }\n}\n', "panel/index.html": `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>agent-collab \xB7 \u534F\u4F5C\u9762\u677F</title>
<style>
  :root {
    --bg: #0f1115;
    --panel: #16181d;
    --panel-2: #1b1e24;
    --line: #262a32;
    --text: #e6e8eb;
    --muted: #8b929e;
    --dim: #5f6672;
    --ok: #3fb950;
    --warn: #d29922;
    --bad: #f85149;
    --accent: #4c8dff;
    --mono: ui-monospace, "SF Mono", "Cascadia Mono", Consolas, monospace;
    /* ---- v3 \u8BBE\u8BA1\u7A3F\uFF1A\u4ECE\u6563\u843D\u5B57\u9762\u91CF\u63D0\u53D6\u7684\u53D8\u91CF ---- */
    --row-hover: #22262e;
    --row-active: #1a1f2a;
    --line-2: #3a4050;
    --ok-bg: #12210f;  --ok-line: #23482c;    --ok-text: #7ee787;
    --warn-bg: #241d0c; --warn-line: #4a3a12; --warn-text: #e3b341;
    --bad-bg: #2a1414;  --bad-line: #4a2020;  --bad-text: #ff7b72;
    --accent-bg: #1f3a63; --accent-line: #2d5590; --accent-text: #cfe2ff;
    --font-ui: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  --fs-banner: 12.5px;
    --fs-body: 13px; --fs-h1: 14px; --fs-sec: 12px; --fs-mono: 12px; --fs-pill: 11px; --fs-table: 11.5px;
    --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 20px;
    --radius: 6px; --radius-card: 8px;
    --header-h: 48px;
  }
  * { box-sizing: border-box; }
  /* hidden \u5C5E\u6027\u5FC5\u987B\u538B\u8FC7\u7EC4\u4EF6\u81EA\u5DF1\u7684 display\uFF08banner/drawer \u662F flex\uFF09\uFF0C\u5426\u5219\u7A7A\u6A2A\u5E45\u5E38\u663E\u6321\u70B9\u51FB */
  [hidden] { display: none !important; }
  html, body { margin: 0; height: 100%; }
  body {
    background: var(--bg); color: var(--text);
    font: var(--fs-body)/1.6 var(--font-ui);
    -webkit-font-smoothing: antialiased;
    display: flex; flex-direction: column; overflow: hidden;
  }
  a { color: var(--accent); text-decoration: none; }
  button {
    font: inherit; color: var(--text); cursor: pointer;
    background: var(--panel-2); border: 1px solid var(--line);
    border-radius: 6px; padding: 5px 11px; transition: .15s;
  }
  button:hover:not(:disabled) { border-color: var(--line-2); background: var(--row-hover); }
  button:disabled { opacity: .45; cursor: not-allowed; }
  button.primary { background: var(--accent-bg); border-color: var(--accent-line); color: var(--accent-text); }
  button.primary:hover:not(:disabled) { background: #26477a; }
  button.danger { color: #ffb4ae; border-color: #4a2a2a; }
  button.danger:hover:not(:disabled) { background: #2c1c1c; }
  button.ghost { background: transparent; }
  code, .mono { font-family: var(--mono); font-size: 12px; }
  input, select, textarea {
    font: inherit; color: var(--text); background: var(--panel-2);
    border: 1px solid var(--line); border-radius: 6px; padding: 5px 8px;
  }
  input:focus, select:focus, textarea:focus { outline: none; border-color: #2d5590; }
  input.invalid, textarea.invalid { border-color: var(--bad); }
  label.chk { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); }

  header {
    flex: none; height: var(--header-h); z-index: 10;
    display: flex; align-items: center; gap: 12px;
    padding: 0 16px; background: rgba(15,17,21,.94);
    border-bottom: 1px solid var(--line); backdrop-filter: blur(8px);
  }
  header h1 { margin: 0; font-size: var(--fs-h1); font-weight: 600; letter-spacing: .3px; }
  header .sep { color: var(--dim); }
  header .meta { color: var(--muted); font-size: var(--fs-sec); }
  header .spacer { flex: 1; }
  /* \u6210\u5458\u63A2\u6D3B\u6458\u8981\uFF1A\u7A84\u7A97\u53E3\u4E0B\u4E0D\u80FD\u628A\u6309\u94AE\u6324\u51FA\u53EF\u89C6\u533A */
  header #drivers { max-width: 360px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { width: 6px; height: 6px; border-radius: 50%; display: inline-block; margin-right: 5px; vertical-align: 1px; }
  .dot.ok { background: var(--ok); box-shadow: 0 0 6px rgba(63,185,80,.6); }
  .dot.bad { background: var(--bad); }
  .dot.warn { background: var(--warn); }
  #drivers .tripped { color: var(--warn); }
  /* \u53F3\u680F\u6210\u5458\u72B6\u6001\uFF1A\u5361\u7247\u800C\u4E0D\u662F\u8868\u683C\uFF0C360px \u5185\u80FD\u4E00\u884C\u8BFB\u5B8C id \u4E0E\u72B6\u6001 */
  .mcard { padding: 9px 12px; border-bottom: 1px solid var(--line); }
  .mcard:last-child { border-bottom: 0; }
  .mcard .m1 { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .mcard .m1 b { font-weight: 600; font-size: 12.5px; }
  .mcard .m2 { color: var(--dim); font-size: var(--fs-pill); margin-top: 2px; word-break: break-word; }
  .mcard .m3 { display: flex; align-items: center; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
  .mcard .m3 .fp { flex: 1; min-width: 0; }
  .prow.gate { grid-template-columns: 16px 1fr auto; margin-bottom: 8px; }
  .prow.gate .dot { margin: 0; margin-top: 5px; }

  /* ---- S1\uFF1A\u684C\u9762\u5360\u7528\u6A2A\u5E45 / \u8FDE\u63A5\u6A21\u5F0F ---- */
  #gui-banner {
    padding: 8px 20px; background: #241d0c; border-bottom: 1px solid #4a3a12;
    color: #e3b341; font-size: var(--fs-banner); display: flex; gap: 10px; align-items: center;
  }
  #gui-banner .mono { color: #c9a13b; }
  #conn-mode.ok { color: #7ee787; border-color: #23482c; background: #12210f; }
  #conn-mode.warn { color: #e3b341; border-color: #4a3a12; background: #241d0c; }
  #conn-mode.bad { color: #ff7b72; border-color: #4a2020; background: #2a1414; }

  /* ---- v3 \u4E09\u680F\u5E03\u5C40\uFF1A\u9876\u680F\u4E4B\u4E0B\u6574\u9875\u4E0D\u6EDA\uFF0C\u6EDA\u52A8\u53EA\u53D1\u751F\u5728\u5404\u680F\u5185\u90E8 ---- */
  #stage {
    flex: 1; min-height: 0; display: grid; overflow: auto;
    grid-template-columns: 280px minmax(560px, 1fr) 360px;
    gap: var(--sp-3); padding: var(--sp-3) var(--sp-4);
  }
  .col { min-height: 0; display: flex; flex-direction: column; gap: 10px; }
  .col-head {
    display: flex; align-items: center; gap: 8px; flex: none; margin: 0;
    font-size: var(--fs-sec); font-weight: 600; color: var(--muted);
    text-transform: uppercase; letter-spacing: .8px;
  }
  .count {
    background: var(--panel-2); border: 1px solid var(--line); border-radius: 10px;
    padding: 0 7px; font-size: var(--fs-pill); color: var(--text);
    letter-spacing: 0; text-transform: none; font-weight: 400;
  }
  .pane {
    background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius-card);
    min-height: 0; display: flex; flex-direction: column;
  }
  .pane > .pane-head {
    flex: none; display: flex; align-items: center; gap: 8px; padding: 9px 12px;
    font-size: var(--fs-sec); font-weight: 600; color: var(--muted);
    text-transform: uppercase; letter-spacing: .6px; border-bottom: 1px solid var(--line);
  }
  .pane > .pane-body { flex: 1; min-height: 0; overflow: auto; }
  .pane.grow { flex: 1; }
  #agent-sec { flex: none; }
  #agent-sec details > summary {
    cursor: pointer; color: var(--muted); font-size: var(--fs-sec); font-weight: 600;
    text-transform: uppercase; letter-spacing: .8px;
    display: flex; align-items: center; gap: 8px; padding: 2px 0 6px;
  }
  #agent-sec details[open] > summary { margin-bottom: 8px; }
  #agent-run-card { padding: 12px 14px; }
  .mid .board-pane { flex: 0 0 auto; max-height: 46%; }
  .mid .detail-pane { flex: 1; }
  .mid .detail-pane > .pane-body { overflow: hidden; }
  #detail { height: 100%; display: flex; flex-direction: column; min-height: 0; }
  #detail .detail-head, #detail .tabs { flex: none; }
  #detail .tab-body { flex: 1; min-height: 0; overflow: auto; }
  .right .approvals-pane { flex: 1; }
  .right #members-sec { flex: 0 0 auto; max-height: 56%; }

  /* \u6D3E\u5355 / \u65B9\u6848\u9762\u677F\uFF1A\u4ECE\u9876\u680F\u5524\u51FA\u65F6\u5360\u6EE1\u5185\u5BB9\u533A\u66FF\u4EE3\u4E09\u680F\uFF0C\u8FD4\u56DE\u5373\u56DE\u5230\u4E09\u680F */
  #panel-zone { flex: 1; min-height: 0; overflow: auto; padding: var(--sp-4) var(--sp-4) 40px; }
  #panel-zone > section { max-width: 1180px; margin: 0 auto 22px; }
  #panel-zone section > h2 {
    margin: 0 0 10px; font-size: var(--fs-sec); font-weight: 600; color: var(--muted);
    text-transform: uppercase; letter-spacing: .8px;
    display: flex; align-items: center; gap: 8px;
  }
  #panel-zone section > h2 .count { font-size: var(--fs-pill); }
  #panel-zone .back { margin-left: auto; }

  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }
  .empty { padding: 22px; text-align: center; color: var(--dim); }

  /* ---- \u5F85\u5BA1\u6279\u961F\u5217 ---- */
  .approval { border-left: 3px solid var(--warn); }
  .approval + .approval { margin-top: 8px; }
  .approval .head { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; }
  .approval .title { font-weight: 600; }
  .approval .sub { color: var(--muted); font-size: 12px; margin-top: 2px; }
  .approval .brief {
    margin: 8px 0 0; padding: 8px 10px; background: var(--panel-2);
    border-radius: 5px; color: #c2c8d0; font-size: 12px; white-space: pre-wrap;
  }
  .approval .acts { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
  .fp { font-family: var(--mono); font-size: 11px; color: var(--dim); }

  /* ---- \u4F1A\u8BDD\u5217\u8868\uFF08\u5DE6\u680F\u5361\u7247\uFF09 ---- */
  .session { padding: 9px 12px; border-bottom: 1px solid var(--line); cursor: pointer; }
  .session:last-child { border-bottom: 0; }
  .session:hover { background: var(--row-hover); }
  .session.active { background: var(--row-active); box-shadow: inset 2px 0 0 var(--accent); }
  .session .obj { display: block; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .session .s2 { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
  .session .s3 { display: flex; gap: 8px; margin-top: 3px; color: var(--dim); font-size: var(--fs-pill); }
  .session .time { font-family: var(--mono); white-space: nowrap; }
  .session .sid { font-family: var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pill {
    font-size: 11px; padding: 1px 7px; border-radius: 9px;
    border: 1px solid var(--line); color: var(--muted); white-space: nowrap;
  }
  .pill.ok { color: #7ee787; border-color: #23482c; background: #12210f; }
  .pill.warn { color: #e3b341; border-color: #4a3a12; background: #241d0c; }
  .pill.bad { color: #ff7b72; border-color: #4a2020; background: #2a1414; }

  /* ---- S1\uFF1A\u6D3E\u5355\u8868\u5355 ---- */
  #dispatch-card { padding: 14px; }
  #dispatch-card .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
  #dispatch-card .row > label { color: var(--muted); font-size: 12px; }
  #dispatch-card input[type="text"] { flex: 1; min-width: 220px; }
  .ftask { border: 1px solid var(--line); border-radius: 6px; padding: 10px; margin-bottom: 8px; background: var(--panel-2); }
  .ftask .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .ftask .grid .full { grid-column: 1 / -1; }
  .ftask label { display: block; color: var(--dim); font-size: 11px; margin-bottom: 2px; }
  .ftask input, .ftask select, .ftask textarea { width: 100%; }
  .ftask textarea { min-height: 54px; resize: vertical; }
  .ftask .head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .ftask .head .n { color: var(--muted); font-size: 12px; flex: 1; }
  #dispatch-err { color: #ffb4ae; font-size: 12px; margin-top: 8px; white-space: pre-wrap; }
  #json-mode { width: 100%; min-height: 220px; font-family: var(--mono); font-size: 12px; }

  /* ---- S1\uFF1A\u4EFB\u52A1\u770B\u677F ---- */
  .board { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; padding: 10px; }
  .bcol { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; min-height: 120px; }
  .bcol > h3 {
    margin: 0; padding: 8px 12px; font-size: 11px; font-weight: 600; color: var(--muted);
    border-bottom: 1px solid var(--line); letter-spacing: .6px;
    display: flex; justify-content: space-between; align-items: center;
  }
  .bcol > h3 .count { color: var(--dim); font-family: var(--mono); }
  .bcol .body { padding: 8px; display: flex; flex-direction: column; gap: 8px; }
  .tcard {
    border: 1px solid var(--line); border-radius: 6px; padding: 8px 10px;
    background: var(--panel-2); cursor: pointer; transition: .15s;
  }
  .tcard:hover { border-color: #3a4050; }
  .tcard .t { font-weight: 600; font-size: 12.5px; }
  .tcard .s { color: var(--dim); font-size: 11px; margin-top: 2px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .tcard.run { border-left: 3px solid var(--accent); }
  .tcard.await { border-left: 3px solid var(--warn); }
  .tcard.good { border-left: 3px solid var(--ok); }
  .tcard.bad { border-left: 3px solid var(--bad); }

  /* ---- S1\uFF1A\u4EA7\u7269\u62BD\u5C49 ---- */
  #drawer {
    position: fixed; top: 0; right: 0; bottom: 0; width: min(640px, 94vw); z-index: 40;
    background: var(--panel); border-left: 1px solid var(--line);
    box-shadow: -12px 0 32px rgba(0,0,0,.45); display: flex; flex-direction: column;
  }
  /* \u534A\u900F\u660E\u906E\u7F69\uFF1A\u62BD\u5C49\u5F00\u7740\u65F6\u538B\u4F4F\u4E09\u680F\uFF0C\u70B9\u4E00\u4E0B\u5373\u5173\uFF08\u8BBE\u8BA1\u7A3F 1.1\uFF09 */
  #drawer-mask { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 39; }
  #drawer .head { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
  #drawer .head .t { flex: 1; font-weight: 600; }
  #drawer .body { padding: 14px 16px; overflow: auto; }
  #drawer h4 { margin: 14px 0 6px; font-size: 11px; color: var(--muted); letter-spacing: .6px; text-transform: uppercase; }
  #drawer h4:first-child { margin-top: 0; }
  #drawer pre.art {
    margin: 0; padding: 10px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 6px;
    white-space: pre-wrap; word-break: break-word; max-height: 300px; overflow: auto;
    font-family: var(--mono); font-size: 12px; color: #c2c8d0;
  }

  /* ---- \u4EA7\u7269 / \u6539\u52A8\uFF08M3\uFF09 ---- */
  #drawer .art-tabs { display: flex; gap: 6px; margin: 2px 0 8px; }
  #drawer .art-tabs .tab {
    border: 1px solid var(--line); border-radius: 6px; padding: 4px 10px;
    background: transparent; color: var(--muted); font-size: 12px; cursor: pointer;
  }
  #drawer .art-tabs .tab.on { background: var(--panel-2); color: var(--text); }
  #drawer .md-body {
    background: var(--panel-2); border: 1px solid var(--line); border-radius: 6px;
    padding: 10px 12px; font-size: 12.5px; line-height: 1.6; max-height: 420px; overflow: auto;
  }
  #drawer .md-body h3, #drawer .md-body h4, #drawer .md-body h5, #drawer .md-body h6 {
    margin: 10px 0 6px; font-size: 13px; color: var(--text); text-transform: none; letter-spacing: 0;
  }
  #drawer .md-body p { margin: 6px 0; }
  #drawer .md-body ul, #drawer .md-body ol { margin: 6px 0; padding-left: 18px; }
  #drawer .md-body code { background: rgba(110, 118, 129, .22); padding: 0 4px; border-radius: 3px; }
  #drawer .md-body pre.code { background: #0d1117; padding: 8px; border-radius: 6px; overflow: auto; }
  #drawer .md-body a { color: #58a6ff; }
  #drawer .diff {
    margin: 0; background: var(--panel-2); border: 1px solid var(--line); border-radius: 6px;
    max-height: 420px; overflow: auto; font-family: var(--mono); font-size: 11.5px;
  }
  #drawer .diff span { display: block; white-space: pre-wrap; word-break: break-word; padding: 0 6px; }
  #drawer .diff .add { background: rgba(46, 160, 67, .16); color: #7ee787; }
  #drawer .diff .del { background: rgba(248, 81, 73, .14); color: #ffa198; }
  #drawer .diff .hunk { color: #79c0ff; }
  #drawer details { margin: 6px 0; }
  #drawer details summary { cursor: pointer; color: var(--muted); font-size: 11.5px; padding: 2px 0; }
  #drawer .link { background: none; border: 0; color: #58a6ff; cursor: pointer; padding: 0 2px; font: inherit; }

  /* ---- \u8BE6\u60C5 ---- */
  .detail-head { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--line); }
  .detail-head .obj { font-weight: 600; flex: 1; }
  .tabs { display: flex; gap: 2px; padding: 8px 10px 0; border-bottom: 1px solid var(--line); }
  .tab {
    padding: 5px 12px; border-radius: 6px 6px 0 0; color: var(--muted);
    font-size: 12px; border: 1px solid transparent; border-bottom: 0;
  }
  .tab.on { color: var(--text); background: var(--panel-2); border-color: var(--line); }
  .tab-body { padding: 12px 14px; }

  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { color: var(--dim); font-weight: 500; font-size: 11px; text-transform: uppercase; letter-spacing: .5px; }
  tr:last-child td { border-bottom: 0; }
  td.mono { font-family: var(--mono); font-size: 11.5px; color: #c2c8d0; }

  .checks { margin: 4px 0 0; padding-left: 14px; color: var(--muted); font-size: 11.5px; }
  .checks li { list-style: none; margin-left: -14px; }
  .checks .y { color: var(--ok); }
  .checks .n { color: var(--bad); }

  .ledger { font-family: var(--mono); font-size: 11.5px; max-height: 340px; overflow: auto; }
  .ledger div { padding: 3px 0; border-bottom: 1px dashed #1f2228; color: #9aa2ae; }
  .ledger div:last-child { border-bottom: 0; }
  .ledger .t { color: var(--dim); margin-right: 8px; }
  .ledger .s { color: #7aa2f7; }

  /* ---- \u4EFB\u52A1\u52A8\u6001\uFF1A\u65F6\u95F4\u7EBF\uFF08\u4EFB\u52A1\u62BD\u5C49\u91CC\u53EA\u770B\u8FD9\u4E00\u6761\u4EFB\u52A1\u7684\uFF0C\u4F1A\u8BDD\u8BE6\u60C5\u91CC\u770B\u6574\u4E2A\u4F1A\u8BDD\u7684\uFF09 ---- */
  .timeline { max-height: 420px; overflow: auto; }
  .tl { display: flex; gap: 10px; padding: 7px 0; border-bottom: 1px dashed #1f2228; }
  .tl:last-child { border-bottom: 0; }
  .tl .when { flex: none; width: 58px; color: var(--dim); font-family: var(--mono); font-size: 11px; padding-top: 3px; }
  .tl .what { flex: 1; min-width: 0; }
  .tl .l1 { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .tl .who { color: var(--muted); font-size: 12px; }
  .tl .sum { color: #c2c8d0; font-size: 12px; margin-top: 2px; white-space: pre-wrap; word-break: break-word; }
  .tl .files, .tl .oos, .tl .err { color: var(--muted); font-size: 11.5px; margin-top: 2px; word-break: break-word; }
  .tl .oos { color: #e3b341; }
  .tl .err { color: #ff7b72; }
  .tcard .chg { color: var(--muted); font-size: 11px; }
  select.invalid { border-color: var(--bad); }
  .note-box { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
  .note-box input[type="text"] { flex: 1; min-width: 220px; }
  .note-box input#note-by { flex: none; width: 150px; }

  .route-box { background: var(--panel-2); border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; margin-top: 8px; }
  .route-row { display: flex; gap: 10px; padding: 3px 0; font-family: var(--mono); font-size: 11.5px; }
  .route-row .id { width: 130px; color: #c2c8d0; }
  .route-row .num { width: 58px; color: var(--muted); }
  .route-row.pick .id { color: var(--ok); font-weight: 600; }
  .route-row.rej .id { color: var(--dim); text-decoration: line-through; }

  pre.plan {
    margin: 0; padding: 12px; background: var(--panel-2); border-radius: 6px;
    white-space: pre-wrap; word-break: break-word; max-height: 420px; overflow: auto;
    font-family: var(--mono); font-size: 12px; color: #c2c8d0;
  }

  #toast {
    position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%) translateY(20px);
    background: #22262e; border: 1px solid #3a4050; border-radius: 8px;
    padding: 9px 16px; font-size: 12.5px; opacity: 0; pointer-events: none;
    transition: .22s; z-index: 50; max-width: 80vw;
  }
  #toast.on { opacity: 1; transform: translateX(-50%) translateY(0); }
  #toast.err { border-color: #5a2626; background: #2a1616; color: #ffb4ae; }
  /* ---- \u65B9\u6848 / \u56E2\u961F\u9884\u8BBE ---- */
  #presets-sec .card { padding: 12px 14px; margin-bottom: 10px; }
  #presets-sec .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
  #presets-sec .row > label { color: var(--muted); font-size: 12px; }
  .pgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .pbox { border: 1px solid var(--line); border-radius: 6px; padding: 10px; background: var(--panel-2); }
  .pbox > h4 { margin: 0 0 8px; font-size: 12px; color: var(--muted); font-weight: 600; }
  .prow { display: grid; grid-template-columns: 22px 1fr 1fr; gap: 8px; align-items: center; margin-bottom: 6px; }
  .prow.role { grid-template-columns: 92px 1fr 1fr; }
  .prow label { color: var(--dim); font-size: 11px; }
  .prow input[type=text], .prow select { width: 100%; }
  .pnote { color: var(--dim); font-size: 11px; margin: 6px 0 0; line-height: 1.6; }
  .pfield { margin-bottom: 8px; }
  .pfield > label { display: block; color: var(--dim); font-size: 11px; margin-bottom: 2px; }
  .pfield input, .pfield select, .pfield textarea { width: 100%; }
  .pfield textarea { min-height: 60px; resize: vertical; font-family: var(--mono); font-size: 12px; }
  .ro-badge { color: #e3b341; border: 1px solid #4a3a12; background: #241d0c; border-radius: 10px; padding: 1px 8px; font-size: 11px; }
  #preset-err { color: #ffb4ae; font-size: 12px; min-height: 16px; margin-top: 6px; white-space: pre-wrap; }
  #dispatch-card .plan-row { border-top: 1px solid var(--line); padding-top: 10px; }
  /* ---- \u4EFB\u52A1\u6267\u884C\u53EF\u89C6\u5316 ---- */
  #agent-run-card { padding: 12px 14px; }
  .arun-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
  .arun-title { font-size: 14px; font-weight: 600; }
  .arun-note { color: var(--dim); font-size: 12px; }
  .abar { height: 8px; border-radius: 5px; background: var(--panel-2); border: 1px solid var(--line); overflow: hidden; margin: 6px 0 4px; }
  .abar > i { display: block; height: 100%; background: linear-gradient(90deg,#2ea043,#7ee787); transition: width .35s ease; }
  .abar.busy > i { background: linear-gradient(90deg,#1f6feb,#58a6ff); }
  .astats { color: var(--muted); font-size: 12px; display: flex; gap: 12px; flex-wrap: wrap; }
  .atasks { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
  .atask { display: grid; grid-template-columns: 26px 76px 1fr auto; gap: 10px; align-items: start;
           border: 1px solid var(--line); border-radius: 6px; padding: 8px 10px; background: var(--panel-2); }
  .atask.running { border-color: #2d5590; background: #131c2b; }
  .atask.done { opacity: .72; }
  .atask .num { color: var(--dim); font-family: var(--mono); font-size: 12px; text-align: right; }
  .atask .subj { font-size: 13px; }
  .atask .det { color: var(--dim); font-size: 11px; margin-top: 2px; }
  .atask .dur { color: var(--dim); font-family: var(--mono); font-size: 11px; white-space: nowrap; }
  .abadge { font-size: 11px; border-radius: 10px; padding: 1px 8px; border: 1px solid var(--line); text-align: center; }
  .abadge.pending { color: var(--muted); }
  .abadge.in_progress { color: #58a6ff; border-color: #2d5590; background: #101a29; }
  .abadge.completed { color: #7ee787; border-color: #23482c; background: #12210f; }
  .abadge.blocked { color: #e3b341; border-color: #4a3a12; background: #241d0c; }
  .abadge.deleted { color: var(--dim); text-decoration: line-through; }
  #agent-history { margin-top: 10px; }
  #agent-history summary { cursor: pointer; color: var(--muted); font-size: 12px; }
  #agent-history .hitem { display: flex; gap: 10px; align-items: center; padding: 5px 0; border-bottom: 1px solid var(--line); font-size: 12px; }
</style>
</head>
<body>
<header>
  <h1>agent-collab</h1>
  <span class="sep">/</span>
  <span class="meta" id="root-label">\u8FDE\u63A5\u4E2D\u2026</span>
  <span class="pill" id="conn-mode">\u8FDE\u63A5\u4E2D</span>
  <span class="spacer"></span>
  <span class="meta" id="drivers"></span>
  <button class="primary" data-act="new-dispatch">\u65B0\u5EFA\u534F\u4F5C</button>
  <button class="ghost" data-act="toggle-presets">\u65B9\u6848 / \u56E2\u961F</button>
  <button class="ghost" id="refresh">\u5237\u65B0</button>
</header>
<div id="gui-banner" hidden></div>

<div id="stage">
  <aside class="col left">
    <div class="col-head">\u4F1A\u8BDD <span class="count" id="session-count">0</span></div>
    <div class="pane grow">
      <div class="pane-body" id="sessions"><div class="empty">\u52A0\u8F7D\u4E2D\u2026</div></div>
    </div>
  </aside>

  <section class="col mid">
    <section id="agent-sec">
      <details id="agent-fold">
        <summary>\u4EFB\u52A1\u6267\u884C <span class="count" id="agent-percent">\u2014</span></summary>
        <div class="card" id="agent-run-card"><div class="empty">\u8FD8\u6CA1\u6709\u6267\u884C\u6279\u6B21</div></div>
      </details>
    </section>

    <div class="pane board-pane">
      <div class="pane-head">\u4EFB\u52A1\u770B\u677F <span class="count" id="board-session">\u672A\u9009\u4F1A\u8BDD</span><span class="count" id="job-count">0</span></div>
      <div class="pane-body"><div class="board" id="board"></div></div>
    </div>

    <div class="pane detail-pane" id="detail-section" hidden>
      <div class="pane-body"><div id="detail"></div></div>
    </div>
  </section>

  <aside class="col right">
    <div class="pane" id="members-sec">
      <div class="pane-head">\u6210\u5458\u72B6\u6001\uFF08\u63A2\u6D3B\u4E0E\u7194\u65AD\uFF09</div>
      <div class="pane-body" id="members-body"></div>
    </div>
    <div class="pane approvals-pane">
      <div class="pane-head">\u5F85\u5BA1\u6279 <span class="count" id="pending-count">0</span></div>
      <div class="pane-body" id="approvals"></div>
    </div>
  </aside>
</div>

<div id="panel-zone" hidden>
  <section id="dispatch-sec">
    <h2>\u65B0\u5EFA\u534F\u4F5C <button class="ghost back" data-act="close-panel">\u8FD4\u56DE\u770B\u677F</button></h2>
<div class="card" id="dispatch-card">
      <div class="row">
        <label>\u76EE\u6807</label>
        <input type="text" id="f-objective" placeholder="\u8FD9\u6B21\u534F\u4F5C\u8981\u8FBE\u6210\u4EC0\u4E48\uFF08\u4E00\u53E5\u8BDD\uFF09">
        <label class="chk"><input type="checkbox" id="f-skip" checked> \u8DF3\u8FC7\u8BA8\u8BBA</label>
        <label class="chk" title="\u9ED8\u8BA4\u4E0D\u52FE\u9009\uFF1A\u771F\u5B9E\u4EFB\u52A1\u4E0D\u6D3E\u7ED9\u6A21\u62DF\u6210\u5458\u3002\u53EA\u9A8C\u8BC1\u94FE\u8DEF\u3001\u4E0D\u4EA7\u751F\u771F\u5B9E\u7ED3\u679C\u65F6\u624D\u52FE\u9009"><input type="checkbox" id="f-allow-mock"> \u5141\u8BB8\u6A21\u62DF\u6210\u5458</label>
        <button class="ghost" data-act="mode-form" id="btn-mode-form">\u8868\u5355\u6A21\u5F0F</button>
        <button class="ghost" data-act="mode-json" id="btn-mode-json">JSON \u6A21\u5F0F</button>
      </div>
      <div class="row plan-row">
        <label>\u7528\u65B9\u6848</label>
        <select id="f-plan"></select>
        <label>\u56E2\u961F</label>
        <select id="f-team"></select>
        <button class="ghost" data-act="apply-plan">\u5957\u7528\u65B9\u6848\u6A21\u677F</button>
        <span class="sub" id="f-plan-hint" style="color:var(--dim);font-size:11px"></span>
      </div>
      <div class="row">
        <label class="chk" title="\u9009\u4E86\u65B9\u6848\u624D\u751F\u6548\uFF1A\u6267\u884C\u7684\u4EFB\u52A1\u5168\u90E8\u9A8C\u6536\u901A\u8FC7\u540E\uFF0C\u9762\u677F\u6309\u65B9\u6848\u91CC\u5BA1\u67E5\u4F4D\u7F6E\u7684\u6210\u5458\u53E6\u6D3E\u4E00\u5F20\u5BA1\u67E5\u5355\u3002\u5BA1\u67E5\u5355\u7B49\u6267\u884C\u7ED3\u675F\u3001\u684C\u9762\u5360\u7528\u89E3\u9664\u540E\u518D\u6D3E"><input type="checkbox" id="f-auto-review" checked> \u6267\u884C\u901A\u8FC7\u540E\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355</label>
      </div>
      <div class="row">
        <label title="\u8981\u6539\u7684\u9879\u76EE\u76EE\u5F55\uFF0C\u586B\u7EDD\u5BF9\u8DEF\u5F84\u3002\u586B\u4E86\u4EE5\u540E\uFF0C\u6BCF\u6761\u4EFB\u52A1\u7ED3\u675F\u4F1A\u8BB0\u5F55\u6539\u4E86\u54EA\u4E9B\u6587\u4EF6\uFF0C\u4E0B\u4E00\u4F4D\u6210\u5458\u63A5\u5355\u65F6\u80FD\u770B\u5230\u8FD9\u4E9B\u8BB0\u5F55">\u6539\u52A8\u76EE\u5F55</label>
        <input type="text" id="f-workspace" placeholder="\u53EF\u9009\u3002\u8981\u6539\u7684\u9879\u76EE\u76EE\u5F55\u7684\u7EDD\u5BF9\u8DEF\u5F84\u3002\u4E0D\u586B\u65F6\u53EA\u8BB0\u5F55\u4F1A\u8BDD\u91CC\u65B0\u5199\u7684\u4EA7\u7269">
        <label title="\u76F8\u5BF9\u6539\u52A8\u76EE\u5F55\u7684\u8DEF\u5F84\uFF0C\u9017\u53F7\u5206\u9694\u3002\u6539\u4E86\u8303\u56F4\u4E4B\u5916\u7684\u6587\u4EF6\u4F1A\u88AB\u8BB0\u5F55\u5E76\u6807\u51FA\u6765">\u5141\u8BB8\u6539\u52A8</label>
        <input type="text" id="f-allowed" placeholder="\u53EF\u9009\u3002\u76F8\u5BF9\u6539\u52A8\u76EE\u5F55\uFF0C\u9017\u53F7\u5206\u9694\uFF0C\u4F8B\u5982 src/, docs/\u3002\u4E0D\u586B\u8868\u793A\u6574\u4E2A\u76EE\u5F55">
      </div>
      <div id="form-mode">
        <div id="form-rows"></div>
        <div class="row">
          <button class="ghost" data-act="add-task">+ \u52A0\u4E00\u4E2A\u4EFB\u52A1</button>
          <span class="spacer" style="flex:1"></span>
          <button class="primary" data-act="submit">\u63D0\u4EA4\u6D3E\u5355</button>
        </div>
      </div>
      <div id="json-wrap" hidden>
        <textarea id="json-mode" spellcheck="false"></textarea>
        <div class="row" style="margin-top:8px">
          <span class="spacer" style="flex:1"></span>
          <button class="primary" data-act="submit">\u63D0\u4EA4\u6D3E\u5355</button>
        </div>
      </div>
      <div id="dispatch-err"></div>
    </div>
  </section>

<section id="presets-sec" hidden>
    <h2>\u65B9\u6848\u4E0E\u56E2\u961F <span class="count" id="preset-count">0</span> <button class="ghost back" data-act="close-panel">\u8FD4\u56DE\u770B\u677F</button></h2>

    <div class="card" id="team-card">
      <div class="row">
        <label>\u56E2\u961F</label>
        <select id="team-pick"></select>
        <button class="ghost" data-pact="team-new">+ \u65B0\u5EFA\u56E2\u961F</button>
        <span style="flex:1"></span>
        <button class="ghost danger" data-pact="team-del">\u5220\u9664</button>
        <button class="primary" data-pact="team-save">\u4FDD\u5B58\u56E2\u961F</button>
      </div>
      <div class="pfield"><label>\u56E2\u961F\u540D\u79F0</label><input type="text" id="team-name" placeholder="\u4F8B\u5982\uFF1A\u4E3B\u529B\u56E2\u961F"></div>
      <div class="pbox">
        <h4>\u9009\u4EA7\u54C1\u4E0E\u6A21\u578B\uFF08\u6A21\u578B\u4EC5\u4F5C\u6807\u6CE8\u663E\u793A\uFF0C\u7CFB\u7EDF\u4E0D\u4EE3\u4E3A\u5207\u6362\uFF09</h4>
        <div id="team-members"></div>
        <p class="pnote">\u52FE\u9009\u672C\u6B21\u8981\u7528\u5230\u7684\u4EA7\u54C1\uFF0C\u53F3\u4FA7\u586B\u8BE5\u6210\u5458\u4F7F\u7528\u7684\u6A21\u578B\u540D\u3002GUI \u6210\u5458\u6CA1\u6709\u6A21\u578B\u5207\u6362\u63A5\u53E3\uFF0C\u8FD9\u91CC\u53EA\u8BB0\u5F55\u4E0E\u663E\u793A\uFF0C\u6D3E\u5355\u65F6\u968F\u4EFB\u52A1\u4E00\u8D77\u7559\u6863\u3002</p>
      </div>
    </div>

    <div class="card" id="plan-card">
      <div class="row">
        <label>\u65B9\u6848</label>
        <select id="plan-pick"></select>
        <span id="plan-ro"></span>
        <button class="ghost" data-pact="plan-clone">\u590D\u5236\u4E3A\u81EA\u5B9A\u4E49</button>
        <button class="ghost" data-pact="plan-new">+ \u65B0\u5EFA\u65B9\u6848</button>
        <span style="flex:1"></span>
        <button class="ghost" data-pact="plan-preview">\u9884\u89C8\u4E0B\u53D1\u5185\u5BB9</button>
        <button class="ghost danger" data-pact="plan-del">\u5220\u9664</button>
        <button class="primary" data-pact="plan-save">\u4FDD\u5B58\u65B9\u6848</button>
      </div>
      <div class="pgrid">
        <div>
          <div class="pfield"><label>\u65B9\u6848\u540D\u79F0</label><input type="text" id="plan-name"></div>
          <div class="pfield"><label>\u9ED8\u8BA4\u76EE\u6807\uFF08\u6D3E\u5355\u65F6\u6CA1\u586B\u76EE\u6807\u5C31\u7528\u5B83\uFF09</label><input type="text" id="plan-objective"></div>
          <div class="pfield"><label>\u7ED1\u5B9A\u56E2\u961F</label><select id="plan-team"></select></div>
          <div class="pbox">
            <h4>\u4E09\u4E2A\u4F4D\u7F6E\uFF08\u5FEB\u6377\u9009\u5DF2\u914D\u7F6E\u6210\u5458\u4E0E\u6A21\u578B\uFF09</h4>
            <div id="plan-roles"></div>
            <label class="chk" style="margin-top:6px"><input type="checkbox" id="plan-fallback"> \u5BA1\u67E5\u4F4D\u7A7A\u7F3A\u65F6\uFF0C\u5141\u8BB8\u88C1\u51B3\u65B9\u4E34\u65F6\u515C\u5E95\u5BA1\u67E5</label>
            <p class="pnote">\u6267\u884C\u4E0E\u5BA1\u67E5\u4E0D\u80FD\u662F\u540C\u4E00\u4E2A\u4EBA\uFF0C\u88C1\u51B3\u4E0E\u6267\u884C\u4E5F\u4E0D\u80FD\u662F\u540C\u4E00\u4E2A\u4EBA \u2014\u2014 \u8FD9\u4E24\u6761\u670D\u52A1\u7AEF\u5F3A\u5236\uFF0C\u5B58\u4E0D\u8FDB\u53BB\u3002</p>
          </div>
        </div>
        <div>
          <div class="pfield"><label>\u94C1\u5F8B\uFF08\u4E00\u884C\u4E00\u6761\uFF0C\u4F1A\u5199\u8FDB\u6BCF\u6761\u4EFB\u52A1\u6307\u4EE4\uFF09</label><textarea id="plan-rules" spellcheck="false"></textarea></div>
          <div class="pfield"><label>\u6267\u884C\u65B9\u4EA4\u63A5\uFF08\u4E00\u884C\u4E00\u6761\uFF09</label><textarea id="plan-handoff-e" spellcheck="false"></textarea></div>
          <div class="pfield"><label>\u5BA1\u67E5\u65B9\u4EA4\u63A5\uFF08\u4E00\u884C\u4E00\u6761\uFF09</label><textarea id="plan-handoff-r" spellcheck="false"></textarea></div>
        </div>
      </div>
      <div class="pbox" style="margin-top:10px">
        <h4>\u4EFB\u52A1\u6A21\u677F\uFF08\u6D3E\u5355\u65F6\u53EF\u76F4\u63A5\u5957\u7528\uFF09</h4>
        <div id="plan-tasks"></div>
        <button class="ghost" data-pact="plan-add-task" style="margin-top:6px">+ \u52A0\u4E00\u4E2A\u6A21\u677F\u4EFB\u52A1</button>
      </div>
      <div class="pbox" id="plan-gates-box" style="margin-top:10px" hidden>
        <h4>\u5C31\u7EEA\u95E8\u69DB</h4>
        <div id="plan-gates"></div>
        <p class="pnote">\u6807\u300C\u63A2\u6D3B\u300D\u7684\u95E8\u69DB\u6BCF\u6B21\u5237\u65B0\u65F6\u91CD\u65B0\u63A2\u6D4B\u6210\u5458\u80FD\u4E0D\u80FD\u8FDE\u4E0A\u3002\u6807\u300C\u4EBA\u5DE5\u786E\u8BA4\u300D\u7684\u95E8\u69DB\u7CFB\u7EDF\u67E5\u4E0D\u51FA\u6765\uFF08\u4F8B\u5982\u79EF\u5206\u4F59\u989D\uFF09\uFF0C\u7531\u4F60\u786E\u8BA4\uFF0C\u8BB0\u4E0B\u786E\u8BA4\u4EBA\u548C\u65F6\u95F4\u3002\u95E8\u69DB\u6CA1\u901A\u8FC7\u4E0D\u4F1A\u963B\u6B62\u6D3E\u5355\uFF0C\u53EA\u5728\u8FD9\u91CC\u63D0\u793A\u3002</p>
      </div>
      <div id="preset-err"></div>
      <div id="plan-preview-out"></div>
    </div>
  </section>
</div>

<div id="drawer-mask" hidden></div>
<aside id="drawer" hidden>
  <div class="head">
    <span class="t" id="drawer-title">\u4EFB\u52A1</span>
    <button class="ghost" data-act="close-drawer">\u5173\u95ED</button>
  </div>
  <div class="body" id="drawer-body"></div>
</aside>

<div id="toast"></div>

<script>
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// \u8D26\u672C\u548C\u6279\u51C6\u8BB0\u5F55\u90FD\u662F ISO/UTC \u4E32\uFF0C\u76F4\u63A5\u663E\u793A\u4F1A\u8BA9\u4EBA\u5BF9\u4E0D\u4E0A\u672C\u5730\u65F6\u95F4
const fmtTime = (iso) => {
  if (!iso) return '\u2014';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const p = (n) => String(n).padStart(2, '0');
  return \`\${p(d.getMonth() + 1)}-\${p(d.getDate())} \${p(d.getHours())}:\${p(d.getMinutes())}:\${p(d.getSeconds())}\`;
};
let current = null;      // \u5F53\u524D\u4F1A\u8BDD id
let currentTab = 'tasks';
let busy = false;
let timer = null;

// ---- S1 \u72B6\u6001\uFF1A\u5355\u5411\u6570\u636E\u6D41\u3002SSE/\u8F6E\u8BE2\u53EA\u6539\u72B6\u6001\u6216\u89E6\u53D1 refreshAll\uFF0C\u6E32\u67D3\u51FD\u6570\u4E92\u4E0D\u8C03\u7528\u3002
let detailData = null;          // \u5F53\u524D\u4F1A\u8BDD\u7684 /api/session \u5FEB\u7167
// sessionId -> Map(taskId -> {phase, driverId})\u3002\u4E0D\u6309 current \u8FC7\u6EE4\u5199\u5165\uFF1A
// SSE \u7684 assigned \u4E8B\u4EF6\u53EF\u80FD\u5148\u4E8E submit \u62FF\u5230 sessionId \u5230\u8FBE\uFF0C\u6309 current \u8FC7\u6EE4\u4F1A\u4E22\u8FD0\u884C\u6001\u3002
const liveBySession = new Map();
function liveFor(sessionId) {
  if (!liveBySession.has(sessionId)) liveBySession.set(sessionId, new Map());
  return liveBySession.get(sessionId);
}
let lockInfo = { busy: false }; // GUI \u684C\u9762\u5360\u7528
let connMode = 'poll';          // sse | poll | offline
let formTasks = [newFormTask()];
let formMode = 'form';
let formErr = null;             // {field, index, message}
let es = null;
let esRetry = null;
let refreshScheduled = false;

function newFormTask() {
  return { title: '', brief: '', caps: 'file-write', permission: 'write', role: 'execute', output: '', minBytes: '1', mustContain: '', workspace: '', allowed: '' };
}
/** \u9017\u53F7\u6216\u6362\u884C\u5206\u9694\u7684\u8DEF\u5F84\u6E05\u5355 \u2192 \u6570\u7EC4\u3002 */
const splitPaths = (s) => String(s ?? '').split(/[,\uFF0C\\n]/).map((x) => x.trim()).filter(Boolean);

// ---- \u4EFB\u52A1\u52A8\u6001\uFF1A\u8BB0\u5F55\u600E\u4E48\u663E\u793A
/** \u4EFB\u52A1\u7684\u4F4D\u7F6E\uFF1A\u7531\u65B9\u6848\u91CC\u7684\u54EA\u4E2A\u4F4D\u7F6E\u505A\u3002\u548C presets.mjs \u7684 ROLES \u4E00\u81F4\u3002 */
const ROLES = ['decide', 'execute', 'review'];
const ROLE_LABEL = { decide: '\u88C1\u51B3', execute: '\u6267\u884C', review: '\u5BA1\u67E5' };
const ACTIVITY_KIND = { assigned: ['\u5206\u6D3E', ''], change: ['\u6539\u52A8', ''], blocked: ['\u53D7\u963B', 'warn'], failed: ['\u5931\u8D25', 'bad'], note: ['\u7559\u8A00', ''], decision: ['\u4EBA\u5DE5\u51B3\u5B9A', ''] };

/** \u53D6\u4E00\u5929\u91CC\u7684\u65F6\u523B\uFF08\u65F6:\u5206:\u79D2\uFF09\u3002\u8D26\u672C\u548C\u52A8\u6001\u8BB0\u5F55\u7684\u65F6\u95F4\u90FD\u662F ISO \u4E32\uFF0C\u76F4\u63A5\u663E\u793A\u4F1A\u5BF9\u4E0D\u4E0A\u672C\u5730\u65F6\u95F4\u3002 */
const clock = (iso) => fmtTime(iso).slice(6);

/** \u6BCF\u6761\u4EFB\u52A1\u6700\u8FD1\u4E00\u6B21\u7684\u6539\u52A8\u8BB0\u5F55\uFF1A\u770B\u677F\u5361\u7247\u548C\u62BD\u5C49\u90FD\u7528\u5B83\u3002\u540E\u9762\u7684\u8BB0\u5F55\u8986\u76D6\u524D\u9762\u7684\u3002 */
function changesByTask(activity) {
  const map = new Map();
  for (const r of activity ?? []) if (r.kind === 'change') map.set(r.taskId, r);
  return map;
}

/** \u65F6\u95F4\u7EBF\uFF0C\u65B0\u7684\u5728\u4E0A\u3002\u6BCF\u6761\u8BB0\u5F55\uFF1A\u65F6\u95F4\u3001\u7C7B\u578B\u3001\u8C01\u3001\u8BF4\u660E\u3001\u6539\u4E86\u54EA\u4E9B\u6587\u4EF6\u3001\u8303\u56F4\u5916\u7684\u6539\u52A8\u3002 */
function renderTimeline(records) {
  if (!records?.length) return '<div class="empty" style="padding:14px">\u8FD8\u6CA1\u6709\u52A8\u6001\u8BB0\u5F55</div>';
  const rows = records.slice().reverse().map((r) => {
    const [label, cls] = ACTIVITY_KIND[r.kind] ?? [String(r.kind ?? '\u672A\u77E5'), ''];
    let head = \`<span class="pill\${cls ? ' ' + cls : ''}">\${esc(label)}</span>\`;
    if (r.kind === 'change') {
      const verdict = r.acceptance === 'passed' ? ['\u9A8C\u6536\u901A\u8FC7', 'ok'] : (r.acceptance === 'blocked' ? ['\u53D7\u963B', 'warn'] : ['\u9A8C\u6536\u4E0D\u901A\u8FC7', 'bad']);
      head = \`<span class="pill \${verdict[1]}">\${esc(label)} \xB7 \${verdict[0]}</span>\`;
    } else if (r.kind === 'decision') {
      head = \`<span class="pill\${r.decision === 'reject' ? ' bad' : ' ok'}">\${esc(r.decision === 'reject' ? '\u62D2\u7EDD' : '\u6279\u51C6')}</span>\`;
    }
    const who = r.kind === 'assigned'
      ? \`<span class="who">\u6D3E\u7ED9 <span class="mono">\${esc(r.actor ?? '\u6CA1\u6709\u6210\u5458')}</span></span>\`
      : (r.actor ? \`<span class="who"><span class="mono">\${esc(r.actor)}</span></span>\` : '');
    const lines = [];
    if (r.kind === 'note' || r.kind === 'blocked' || r.kind === 'failed') {
      if (r.summary) lines.push(\`<div class="sum">\${esc(r.summary)}</div>\`);
    } else if (r.kind === 'decision') {
      if (r.summary) lines.push(\`<div class="sum">\${esc(r.summary)}</div>\`);
    } else if (r.kind === 'change') {
      // \u8BF4\u660E\u53EA\u5728\u62A5\u544A\u91CC\u6210\u5458\u81EA\u5DF1\u5199\u4E86\u7ED3\u8BBA\u65F6\u624D\u662F\u7ED3\u8BBA\uFF1B\u5176\u4F59\u60C5\u51B5\u662F\u9A8C\u6536\u539F\u56E0\u6216\u300C\u672A\u63D0\u4F9B\u8BF4\u660E\u300D\uFF0C\u7167\u539F\u6837\u663E\u793A\uFF0C\u4E0D\u51A0\u4EE5\u300C\u7ED3\u8BBA\u300D
      if (r.summary) lines.push(\`<div class="sum">\${esc(r.summary)}</div>\`);
      if (r.collectError) lines.push(\`<div class="err">\u6539\u52A8\uFF1A\u91C7\u96C6\u5931\u8D25\uFF1A\${esc(r.collectError)}</div>\`);
      else if (r.files?.length) {
        const shown = r.files.slice(0, 8).map(formatChange).join('\u3001');
        lines.push(\`<div class="files">\u6539\u52A8\uFF1A\${r.files.length > 8 ? \`\u5171 \${r.files.length} \u4E2A\u6587\u4EF6\uFF0C\u524D 8 \u4E2A\uFF1A\` : ''}\${esc(shown)}</div>\`);
      }
      if (r.outOfScope?.length) lines.push(\`<div class="oos">\u26A0 \u6539\u4E86\u5141\u8BB8\u8303\u56F4\u4E4B\u5916\u7684\u6587\u4EF6\uFF1A\${esc(r.outOfScope.slice(0, 20).join('\u3001'))}\${r.outOfScope.length > 20 ? \` \u7B49 \${r.outOfScope.length} \u4E2A\` : ''}</div>\`);
      if (r.commit?.after) lines.push(\`<div class="files">\u4EFB\u52A1\u7ED3\u675F\u65F6\u7684\u63D0\u4EA4\u53F7\uFF1A<span class="mono">\${esc(String(r.commit.after).slice(0, 12))}</span></div>\`);
      if (r.reportPath) lines.push(\`<div class="files">\u62A5\u544A\uFF1A<span class="mono">\${esc(r.reportPath)}</span></div>\`);
    }
    return \`<div class="tl"><span class="when">\${esc(clock(r.at))}</span>
      <div class="what"><div class="l1">\${head}\${who}\${r.taskId ? \`<span class="mono" style="color:#5f6672">\${esc(r.taskId)}</span>\` : ''}</div>\${lines.join('')}</div></div>\`;
  });
  return '<div class="timeline">' + rows.join('') + '</div>';
}

/** \u6587\u4EF6\u6E05\u5355\u7684\u663E\u793A\u5199\u6CD5\uFF0C\u548C activity.mjs \u7684 formatChange \u4FDD\u6301\u4E00\u81F4\uFF08\u53D1\u7ED9\u6210\u5458\u7684\u8FDB\u5EA6\u6458\u8981\u7528\u7684\u5C31\u662F\u5B83\uFF09\u3002 */
function formatChange(c) {
  const name = c.path;
  if (c.status === 'added') return \`\${name}\uFF08\u65B0\u589E\${c.added ? \` \${c.added} \u884C\` : ''}\uFF09\`;
  if (c.status === 'deleted') return \`\${name}\uFF08\u5220\u9664\uFF09\`;
  if (c.status === 'reverted') return \`\${name}\uFF08\u5DF2\u8FD8\u539F\uFF09\`;
  if (c.status === 'renamed') return \`\${name}\uFF08\u7531 \${c.from} \u6539\u540D\${c.added || c.deleted ? \`\uFF0C\u53E6\u6709\u4FEE\u6539 +\${c.added} \u2212\${c.deleted}\` : ''}\uFF09\`;
  return \`\${name}\uFF08\u4FEE\u6539 +\${c.added} \u2212\${c.deleted}\uFF09\`;
}

/** \u81EA\u52A8\u5BA1\u67E5\u7684\u72B6\u6001\uFF1A\u6267\u884C\u4F1A\u8BDD\u7684\u8BE6\u60C5\u5934\u90E8\u663E\u793A\u3002 */
function autoReviewPill(ar) {
  if (!ar) return '';
  if (ar.state === 'dispatched') {
    return \`<span class="pill ok">\u5DF2\u6D3E\u5BA1\u67E5\u5355</span>\${ar.reviewSessionId ? \`<button class="ghost" data-act="open-review" data-id="\${esc(ar.reviewSessionId)}">\u67E5\u770B\u5BA1\u67E5\u4F1A\u8BDD</button>\` : ''}\`;
  }
  if (ar.state === 'skipped') return \`<span class="pill warn" title="\${esc(ar.reason ?? '')}">\u672A\u6D3E\u5BA1\u67E5\u5355</span><span class="fp">\${esc(ar.reason ?? '')}</span>\`;
  if (ar.state === 'failed') return \`<span class="pill bad" title="\${esc(ar.error ?? '')}">\u5BA1\u67E5\u5355\u6CA1\u6709\u6D3E\u6210</span><span class="fp">\${esc(ar.error ?? '')}</span>\`;
  return '<span class="pill">\u6267\u884C\u901A\u8FC7\u540E\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355</span>';
}

function toast(msg, isErr) {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'on' + (isErr ? ' err' : '');
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = isErr ? 'err' : ''; }, 4000);
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || (res.status + ' ' + res.statusText));
    e.status = res.status;
    e.field = data.field;
    e.index = data.index;
    e.data = data;
    throw e;
  }
  return data;
}

const statusPill = (r) => {
  if (r.accepted) return '<span class="pill ok">\u901A\u8FC7</span>';
  if (r.status === 'pending') return '<span class="pill warn">\u5F85\u6279\u51C6</span>';
  // blocked \u662F\u6210\u5458\u4E3B\u52A8\u8BF4\u300C\u5361\u4F4F\u4E86\u300D\uFF0C\u4E0D\u662F\u505A\u574F\u4E86\uFF1A\u9EC4\u8272\u8B66\u62A5\uFF0C\u4E0D\u662F\u7EA2\u8272\u5931\u8D25\uFF08\u670D\u52A1\u7AEF\u4E5F\u4E0D\u6263\u7194\u65AD\uFF09
  if (r.status === 'blocked') return '<span class="pill warn">\u53D7\u963B</span>';
  // \u8DF3\u8FC7\u662F\u300C\u4E0A\u6E38\u6CA1\u901A\u8FC7\u300D\uFF0C\u4E0D\u662F\u8FD9\u6761\u505A\u9519\u4E86\uFF1A\u7070\u8272\uFF0C\u4E0D\u8FDB\u5931\u8D25\u7EDF\u8BA1
  if (r.status === 'skipped') return '<span class="pill">\u5DF2\u8DF3\u8FC7</span>';
  if (r.status === 'done') return '<span class="pill ok">\u5B8C\u6210</span>';
  if (r.status === 'aborted') return '<span class="pill bad">\u5DF2\u62D2\u7EDD</span>';
  return '<span class="pill bad">' + esc(r.status) + '</span>';
};

// ---------------------------------------------------------------- \u5F85\u5BA1\u6279\u961F\u5217

async function loadApprovals() {
  const { pending } = await api('/api/approvals');
  $('pending-count').textContent = pending.length;
  const box = $('approvals');
  if (!pending.length) {
    box.innerHTML = '<div class="card empty">\u6CA1\u6709\u5F85\u6279\u51C6\u7684\u4E0D\u53EF\u9006\u52A8\u4F5C\u3002\u8BA8\u8BBA\u4EA7\u51FA\u7684\u53EA\u8BFB/\u5199\u5165\u4EFB\u52A1\u4F1A\u76F4\u63A5\u6267\u884C\u3002</div>';
    return;
  }
  box.innerHTML = pending.map((a) => \`
    <div class="card approval" data-task="\${esc(a.taskId)}" data-session="\${esc(a.sessionId)}">
      <div class="head">
        <div style="flex:1">
          <div class="title">\${esc(a.title)}</div>
          <div class="sub">
            <span class="mono">\${esc(a.taskId)}</span> \xB7 \u6743\u9650 <b>\${esc(a.permissionNeeded)}</b>
            \xB7 \u4F1A\u8BDD \${esc(a.sessionId)} \xB7 \u63D0\u8BF7\u4E8E \${fmtTime(a.requestedAt)}
          </div>
          <div class="brief">\${esc(a.brief || '\uFF08\u65E0\u6307\u4EE4\u63CF\u8FF0\uFF09')}</div>
          <div class="sub" style="margin-top:6px">
            \u4EA7\u7269 <span class="fp">\${esc(a.outputPath)}</span><br>
            \u6307\u7EB9 <span class="fp">\${esc(a.fingerprint)}</span> \xB7 \u6279\u51C6\u65F6\u6821\u9A8C\uFF0C\u5185\u5BB9\u88AB\u6539\u52A8\u5219\u62D2\u7EDD\u6267\u884C
          </div>
          <div class="acts">
            <button class="primary" data-act="approve">\u6279\u51C6\u5E76\u7EED\u8DD1</button>
            <button class="danger" data-act="reject">\u62D2\u7EDD</button>
            <button class="ghost" data-act="route">\u8DEF\u7531\u9884\u89C8</button>
            <button class="ghost" data-act="open">\u6253\u5F00\u4F1A\u8BDD</button>
          </div>
        </div>
      </div>
      <div class="route-slot"></div>
    </div>\`).join('');
}

async function decide(sessionId, taskIds, decision) {
  if (busy) return;
  busy = true;
  document.querySelectorAll('button').forEach((b) => (b.disabled = true));
  toast(decision === 'approve' ? '\u5DF2\u63D0\u4EA4\u6279\u51C6\uFF0C\u6B63\u5728\u7EED\u8DD1\u2026' : '\u5DF2\u63D0\u4EA4\u62D2\u7EDD\u2026');
  try {
    const r = await api('/api/decide', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, taskIds, decision, decidedBy: 'panel' }),
    });
    const ok = (r.results || []).filter((x) => x.accepted).length;
    toast(\`\u7EED\u8DD1\u5B8C\u6210\uFF1A\${ok}/\${(r.results || []).length} \u901A\u8FC7\u9A8C\u6536\` + (r.pendingApprovals ? \`\uFF0C\u4ECD\u6709 \${r.pendingApprovals} \u6761\u5F85\u6279\u51C6\` : ''));
    await refreshAll();
  } catch (e) {
    toast('\u5931\u8D25\uFF1A' + e.message, true);
  } finally {
    busy = false;
    document.querySelectorAll('button').forEach((b) => (b.disabled = false));
  }
}

$('approvals').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-act]');
  if (!btn) return;
  const card = btn.closest('.approval');
  const sessionId = card.dataset.session;
  const taskId = card.dataset.task;
  const act = btn.dataset.act;

  if (act === 'approve') return decide(sessionId, [taskId], 'approve');
  if (act === 'reject') return decide(sessionId, [taskId], 'reject');
  if (act === 'open') { current = sessionId; currentTab = 'tasks'; return refreshAll(); }

  if (act === 'route') {
    const slot = card.querySelector('.route-slot');
    if (slot.dataset.on === '1') { slot.innerHTML = ''; slot.dataset.on = '0'; return; }
    slot.innerHTML = '<div class="route-box" style="margin:10px 14px">\u8BA1\u7B97\u4E2D\u2026</div>';
    slot.dataset.on = '1';
    try {
      const d = await api(\`/api/route?id=\${encodeURIComponent(sessionId)}&taskId=\${encodeURIComponent(taskId)}\`);
      slot.innerHTML = \`<div class="route-box" style="margin:10px 14px">\${renderRoute(d)}</div>\`;
    } catch (e) {
      slot.innerHTML = \`<div class="route-box" style="margin:10px 14px;color:#ffb4ae">\${esc(e.message)}</div>\`;
    }
  }
});

function renderRoute(d) {
  const rows = [];
  if (d.picked) {
    rows.push(\`<div class="route-row pick">
      <span class="id">\u2192 \${esc(d.picked.driverId)}</span>
      <span class="num">\${d.picked.score?.toFixed(3)}</span>
      <span style="color:#8b929e">\u5C06\u6D3E\u7ED9 \xB7 fit \${d.picked.fit} \xB7 avail \${d.picked.availability} \xB7 cost \${d.picked.cost}
      \${d.picked.healthOk === false ? ' \xB7 <span style="color:#f85149">\u63A2\u6D3B\u5931\u8D25</span>' : ''}</span>
    </div>\`);
  } else {
    rows.push('<div class="route-row rej"><span class="id">\u65E0\u53EF\u63A5\u5355\u6210\u5458</span></div>');
  }
  // \u4E2D\u6807\u8005\u5DF2\u5728\u4E0A\u9762\u9AD8\u4EAE\uFF0C\u6392\u540D\u8868\u91CC\u8DF3\u8FC7\uFF0C\u907F\u514D\u540C\u4E00\u4E2A id \u8FDE\u51FA\u4E24\u884C
  for (const c of d.ranked || []) {
    if (d.picked && c.driverId === d.picked.driverId) continue;
    rows.push(\`<div class="route-row">
      <span class="id">\${esc(c.driverId)}</span>
      <span class="num">\${c.score}</span>
      <span style="color:#5f6672">fit \${c.fit} \xB7 avail \${c.availability} \xB7 cost \${c.cost}</span>
    </div>\`);
  }
  for (const r of d.rejected || []) {
    rows.push(\`<div class="route-row rej">
      <span class="id">\${esc(r.driverId)}</span>
      <span class="num">\u2014</span>
      <span style="color:#5f6672">\u6DD8\u6C70\uFF1A\${esc(r.reason)}</span>
    </div>\`);
  }
  return \`<div class="sub" style="margin-bottom:6px">\u6253\u5206 = fit\xD70.6 + availability\xD70.25 + cost\xD70.15\uFF0C\u786C\u7EA6\u675F\u5148\u6DD8\u6C70</div>\` + rows.join('');
}

// ---------------------------------------------------------------- \u4F1A\u8BDD\u5217\u8868

async function loadSessions() {
  const { sessions } = await api('/api/sessions');
  $('session-count').textContent = sessions.length;
  const box = $('sessions');
  if (!sessions.length) {
    box.innerHTML = '<div class="empty">\u8FD8\u6CA1\u6709\u4F1A\u8BDD\u3002\u70B9\u53F3\u4E0A\u89D2\u300C\u65B0\u5EFA\u534F\u4F5C\u300D\u6D3E\u4E00\u5355\uFF0C\u6216\u8DD1 <code>node src/cli.mjs demo</code>\u3002</div>';
    return;
  }
  box.innerHTML = sessions.map((s) => {
    const c = s.counts || {};
    const pills = [];
    if (s.pendingApprovals) pills.push(\`<span class="pill warn">\u5F85\u6279 \${s.pendingApprovals}</span>\`);
    if (c.accepted) pills.push(\`<span class="pill ok">\u901A\u8FC7 \${c.accepted}/\${c.total ?? c.accepted}</span>\`);
    if (c.failed) pills.push(\`<span class="pill bad">\u672A\u8FC7 \${c.failed}</span>\`);
    if (c.blocked) pills.push(\`<span class="pill warn">\u53D7\u963B \${c.blocked}</span>\`);
    if (s.running) pills.push('<span class="pill">\u8FD0\u884C\u4E2D</span>');
    return \`<div class="session\${s.id === current ? ' active' : ''}" data-id="\${esc(s.id)}" title="\${esc(s.dir ?? s.id)}">
      <span class="obj">\${esc(s.objective || s.id)}</span>
      <span class="s2">\${pills.join(' ')}</span>
      <span class="s3"><span class="time">\${fmtTime(s.startedAt)}</span><span class="sid">\${esc(s.id)}</span></span>
    </div>\`;
  }).join('');
}

$('sessions').addEventListener('click', (ev) => {
  const row = ev.target.closest('.session');
  if (!row) return;
  current = row.dataset.id;
  currentTab = 'tasks';
  refreshAll();
});

// ---------------------------------------------------------------- \u8BE6\u60C5

async function loadDetail() {
  if (!current) { detailData = null; return; }
  const sec = $('detail-section');
  sec.hidden = false;
  const box = $('detail');
  // \u81EA\u52A8\u5237\u65B0\u4F1A\u628A\u8BE6\u60C5\u6574\u5757\u91CD\u7ED8\u3002\u7559\u8A00\u6846\u91CC\u6CA1\u53D1\u51FA\u53BB\u7684\u5185\u5BB9\u3001\u5149\u6807\u4F4D\u7F6E\u548C\u52A8\u6001\u5217\u8868\u7684\u6EDA\u52A8\u4F4D\u7F6E\u8981\u7559\u7740\uFF0C
  // \u5426\u5219\u7559\u8A00\u6253\u5230\u4E00\u534A\u5C31\u88AB\u6E05\u7A7A\uFF08\u771F\u673A\u4E0A\u6BCF 5 \u79D2\u5237\u65B0\u4E00\u6B21\uFF09\u3002
  const noteText = $('note-text');
  const draft = {
    text: noteText?.value ?? '',
    by: $('note-by')?.value ?? '',
    focus: document.activeElement?.id ?? null,
    caret: noteText?.selectionStart ?? null,
    scroll: box.querySelector('.timeline')?.scrollTop ?? null,
  };
  try {
    const d = await api('/api/session?id=' + encodeURIComponent(current));
    detailData = d;
    // \u4E2D\u9014\u8FDB\u5165/\u5237\u65B0\u9875\u9762\u65F6 SSE \u5386\u53F2\u4E8B\u4EF6\u5DF2\u9519\u8FC7\uFF1A\u7528\u8D26\u672C\u5C3E\u64AD\u79CD\u8FD0\u884C\u6001\uFF0C\u770B\u677F\u4E0D\u81F3\u4E8E\u5168\u843D\u300C\u5F85\u6D3E\u300D
    if (!d.results?.length && liveFor(current).size === 0) {
      for (const e of d.ledger ?? []) putLive(current, e);
    }
    box.innerHTML = renderDetail(d);
    if (currentTab !== 'activity') return;
    if (draft.text || draft.focus === 'note-text' || draft.focus === 'note-by') {
      if ($('note-text') && draft.text) $('note-text').value = draft.text;
      if ($('note-by') && draft.by) $('note-by').value = draft.by;
      const target = draft.focus ? $(draft.focus) : null;
      if (target) {
        target.focus();
        if (draft.focus === 'note-text' && draft.caret != null) { try { target.setSelectionRange(draft.caret, draft.caret); } catch { /* \u4E0D\u662F\u6587\u672C\u6846\u65F6\u5FFD\u7565 */ } }
      }
    }
    if (draft.scroll != null) { const tl = box.querySelector('.timeline'); if (tl) tl.scrollTop = draft.scroll; }
  } catch (e) {
    detailData = null;
    box.innerHTML = \`<div class="empty" style="color:#ffb4ae">\${esc(e.message)}</div>\`;
  }
}

function renderDetail(d) {
  const tabs = [
    ['tasks', '\u4EFB\u52A1\u4E0E\u9A8C\u6536'],
    ['activity', '\u52A8\u6001'],
    ['ledger', '\u8D26\u672C'],
    ['approvals', '\u6279\u51C6\u8BB0\u5F55'],
    ['plan', '\u8BA8\u8BBA\u7EC8\u7A3F'],
  ];
  const c = d.counts || {};
  const head = \`<div class="detail-head">
    <span class="obj">\${esc(d.objective || d.id)}</span>
    <span class="mono" style="color:#5f6672">\${esc(d.id)}</span>
    \${c.accepted ? \`<span class="pill ok">\u901A\u8FC7 \${c.accepted}/\${c.total}</span>\` : ''}
    \${d.pending?.length ? \`<span class="pill warn">\u5F85\u6279 \${d.pending.length}</span>\` : ''}
    \${autoReviewPill(d.autoReview)}
    <button class="ghost" id="reload-detail">\u91CD\u65B0\u52A0\u8F7D</button>
  </div>
  <div class="tabs">\${tabs.map(([k, label]) =>
    \`<span class="tab\${k === currentTab ? ' on' : ''}" data-tab="\${k}">\${label}</span>\`).join('')}</div>
  <div class="tab-body" id="tab-body">\${renderTab(d)}</div>\`;
  return head;
}

function renderTab(d) {
  if (currentTab === 'activity') {
    // \u7559\u8A00\u4F1A\u5199\u8FDB\u52A8\u6001\uFF0C\u4E0B\u4E00\u4F4D\u6210\u5458\u63A5\u5355\u65F6\u968F\u8FDB\u5EA6\u6458\u8981\u6536\u5230\u3002\u7F72\u540D\u53EA\u662F\u63D0\u793A\uFF0C\u9762\u677F\u5206\u4E0D\u51FA\u662F\u8C01\u5199\u7684
    const noteBox = \`<div class="note-box">
      <input type="text" id="note-text" maxlength="2000" placeholder="\u7ED9\u6B63\u5728\u6267\u884C\u6216\u63A5\u4E0B\u6765\u63A5\u5355\u7684\u6210\u5458\u7559\u8A00\uFF08\u6700\u591A 2000 \u5B57\uFF09">
      <input type="text" id="note-by" maxlength="40" placeholder="\u7F72\u540D\uFF08\u53EF\u4E0D\u586B\uFF09" value="\${esc(operatorName())}">
      <button class="primary" data-act="post-note">\u7559\u8A00</button>
    </div>\`;
    const n = (d.activity ?? []).length;
    return noteBox + \`<div class="sub" style="margin-bottom:4px">\u5171 \${n} \u6761\uFF0C\u65B0\u7684\u5728\u4E0A\u3002\u6539\u52A8\u6E05\u5355\u662F\u9762\u677F\u5728\u6BCF\u6761\u4EFB\u52A1\u7ED3\u675F\u65F6\u81EA\u52A8\u91C7\u96C6\u7684</div>\` + renderTimeline(d.activity);
  }

  if (currentTab === 'ledger') {
    if (!d.ledger?.length) return '<div class="empty">\u8D26\u672C\u4E3A\u7A7A</div>';
    return '<div class="ledger">' + d.ledger.map((e) => {
      const t = (e.at || '').slice(11, 19);
      const { at, step, ...rest } = e;
      const detail = Object.keys(rest).length ? ' ' + JSON.stringify(rest) : '';
      return \`<div><span class="t">\${esc(t)}</span><span class="s">\${esc(step)}</span>\${esc(detail.slice(0, 220))}</div>\`;
    }).join('') + '</div>';
  }

  if (currentTab === 'approvals') {
    if (!d.approvals?.length) return '<div class="empty">\u6CA1\u6709\u4E0D\u53EF\u9006\u52A8\u4F5C\uFF0C\u65E0\u9700\u6279\u51C6</div>';
    return \`<table><thead><tr><th>\u72B6\u6001</th><th>\u4EFB\u52A1</th><th>\u6743\u9650</th><th>\u51B3\u5B9A\u4EBA</th><th>\u65F6\u95F4</th><th>\u6307\u7EB9</th></tr></thead><tbody>
      \${d.approvals.map((a) => \`<tr>
        <td>\${a.status === 'pending' ? '<span class="pill warn">\u5F85\u6279</span>'
          : a.status === 'approved' ? '<span class="pill ok">\u5DF2\u6279\u51C6</span>'
          : '<span class="pill bad">\u5DF2\u62D2\u7EDD</span>'}</td>
        <td>\${esc(a.title)}<div class="fp">\${esc(a.taskId)}</div></td>
        <td class="mono">\${esc(a.permissionNeeded)}</td>
        <td>\${esc(a.decidedBy || '\u2014')}\${a.note ? \`<div class="fp">\${esc(a.note)}</div>\` : ''}</td>
        <td class="mono">\${fmtTime(a.decidedAt || a.requestedAt)}</td>
        <td class="fp">\${esc(a.fingerprint)}</td>
      </tr>\`).join('')}
    </tbody></table>\`;
  }

  if (currentTab === 'plan') {
    if (!d.plan) return '<div class="empty">\u672C\u4F1A\u8BDD\u8DF3\u8FC7\u4E86\u8BA8\u8BBA</div>';
    return \`<pre class="plan">\${esc(d.plan)}</pre>\`;
  }

  // tasks
  if (!d.results?.length) {
    return \`<div class="empty">\u8FD8\u6CA1\u6709\u7ED3\u679C\${d.tasks?.length ? '\uFF08\u4EFB\u52A1\u5DF2\u62C6\u89E3\uFF0C\u6267\u884C\u4E2D\u6216\u4E2D\u65AD\uFF09' : ''}</div>\`;
  }
  const roleOf = new Map((d.tasks ?? []).map((t) => [t.taskId, t.role]));
  return \`<table><thead><tr><th>#</th><th>\u4EFB\u52A1</th><th>\u6210\u5458</th><th>\u8DEF\u7531\u5206</th><th>\u72B6\u6001</th><th>\u9A8C\u6536</th></tr></thead><tbody>
    \${d.results.map((r, i) => {
      const checks = (r.verification?.checks || []).map((c) =>
        \`<li><span class="\${c.ok ? 'y' : 'n'}">\${c.ok ? '\u2713' : '\u2717'}</span> \${esc(c.name)}\uFF1A\${esc(c.detail)}</li>\`).join('');
      return \`<tr>
        <td class="mono">\${i + 1}</td>
        <td>\${esc(r.title)}<div class="fp">\${esc(r.taskId)}\${roleOf.get(r.taskId) ? \` \xB7 \${ROLE_LABEL[roleOf.get(r.taskId)] ?? ''}\` : ''}</div>
          \${checks ? \`<ul class="checks">\${checks}</ul>\` : ''}</td>
        <td class="mono">\${esc(r.driverId || '\u2014')}</td>
        <td class="mono">\${r.routing?.score != null ? r.routing.score : '\u2014'}</td>
        <td>\${statusPill(r)}</td>
        <td style="color:#8b929e">\${esc(r.reason || '')}</td>
      </tr>\`;
    }).join('')}
  </tbody></table>\`;
}

$('detail').addEventListener('click', async (ev) => {
  const tab = ev.target.closest('.tab');
  if (tab) { currentTab = tab.dataset.tab; loadDetail(); return; }
  if (ev.target.id === 'reload-detail') loadDetail();
  const review = ev.target.closest('button[data-act="open-review"]');
  if (review) { current = review.dataset.id; currentTab = 'tasks'; refreshAll(); return; }
  if (ev.target.closest('button[data-act="post-note"]')) postNote();
});

/** \u5F80\u5F53\u524D\u4F1A\u8BDD\u7559\u4E00\u6761\u8A00\u3002\u5185\u5BB9\u548C\u7F72\u540D\u539F\u6837\u4EA4\u7ED9\u63A5\u53E3\uFF0C\u63A5\u53E3\u8D1F\u8D23\u957F\u5EA6\u6821\u9A8C\u548C\u843D\u76D8\u3002 */
async function postNote() {
  const text = $('note-text')?.value.trim() ?? '';
  if (!text) { toast('\u7559\u8A00\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A', true); return; }
  const btn = $('detail').querySelector('button[data-act="post-note"]');
  if (btn) btn.disabled = true;
  try {
    await api('/api/session/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: current, text, by: $('note-by')?.value.trim() || '' }),
    });
    toast('\u5DF2\u7559\u8A00\uFF0C\u4E0B\u4E00\u4F4D\u63A5\u5355\u7684\u6210\u5458\u4F1A\u5728\u6307\u4EE4\u5F00\u5934\u770B\u5230');
    // \u53D1\u51FA\u53BB\u7684\u5185\u5BB9\u4E0D\u518D\u7B97\u8349\u7A3F\uFF1A\u5148\u6E05\u7A7A\u8F93\u5165\u6846\uFF0C\u518D\u91CD\u7ED8\uFF08\u91CD\u7ED8\u4F1A\u628A\u6CA1\u53D1\u51FA\u53BB\u7684\u8349\u7A3F\u539F\u6837\u653E\u56DE\u53BB\uFF09
    if ($('note-text')) $('note-text').value = '';
    await loadDetail();
  } catch (e) {
    toast('\u7559\u8A00\u5931\u8D25\uFF1A' + e.message, true);
    if (btn) btn.disabled = false;
  }
}

// ---------------------------------------------------------------- S1 \u9876\u680F\uFF1A\u8FDE\u63A5\u6A21\u5F0F / \u684C\u9762\u5360\u7528

function renderConn() {
  const el = $('conn-mode');
  const map = { sse: ['SSE \u5B9E\u65F6', 'ok'], poll: ['5s \u8F6E\u8BE2', 'warn'], offline: ['\u79BB\u7EBF', 'bad'] };
  const [label, cls] = map[connMode] ?? map.poll;
  el.textContent = label;
  el.className = 'pill ' + cls;
}

function renderBanner() {
  const el = $('gui-banner');
  el.hidden = !lockInfo.busy;
  if (lockInfo.busy) {
    el.innerHTML = \`<span>\u684C\u9762\u5360\u7528\u4E2D\uFF1AGUI \u6D3E\u5355\u4E32\u884C\uFF0C\u7B2C\u4E8C\u5355\u4F1A\u88AB 409 \u6321\u4F4F</span>
      <span class="mono">\${esc(lockInfo.driverId)}</span>
      <span>\u4F1A\u8BDD <span class="mono">\${esc(lockInfo.sessionId)}</span></span>
      <span>\u81EA \${fmtTime(lockInfo.busySince)}</span>\`;
  }
}

async function loadLock() {
  lockInfo = await api('/api/lock');
}

// ---------------------------------------------------------------- S1 \u770B\u677F

/** \u5217\u5F52\u5C5E\uFF1Aresults \u662F\u7EC8\u6001\u6743\u5A01\uFF1B\u8FD0\u884C\u6001\u9760 SSE \u8D26\u672C\u63A8\u7684 liveMap\u3002
 *  \u8BBE\u8BA1\u7A3F\uFF08v3 \u7B2C 1.3 \u8282\uFF09\uFF1Aapproval \u5355\u72EC\u8FDB\u300C\u5F85\u6279\u51C6\u300D\u5217\uFF0C\u300C\u5F85\u9A8C\u6536\u300D\u4E0D\u518D\u5355\u5217\uFF0Cverifying \u7559\u5728\u300C\u6267\u884C\u4E2D\u300D\u3002 */
function columnOf(task, result, live) {
  if (result) {
    if (result.accepted) return 'done';
    if (result.status === 'pending') return 'await'; // \u5F85\u6279\u51C6
    return 'done'; // failed / rejected / aborted \u90FD\u8FDB\u5DF2\u7ED3\u675F\u5217\uFF0C\u7528\u7EA2pill\u533A\u5206
  }
  const phase = live?.phase;
  if (phase === 'approval') return 'await';
  if (phase === 'running' || phase === 'verifying') return 'run';
  if (phase === 'accepted' || phase === 'rejected' || phase === 'failed' || phase === 'aborted') return 'done';
  return 'todo';
}

function renderBoard() {
  const box = $('board');
  $('board-session').textContent = current ?? '\u672A\u9009\u4F1A\u8BDD';
  const cols = [
    ['todo', '\u5F85\u6D3E'], ['run', '\u6267\u884C\u4E2D'], ['await', '\u5F85\u6279\u51C6'], ['done', '\u5DF2\u7ED3\u675F'],
  ];
  if (!detailData?.tasks?.length) {
    box.innerHTML = cols.map(([k, label]) =>
      \`<div class="bcol"><h3>\${label}<span class="count">0</span></h3><div class="body"><div class="empty" style="padding:14px">\u2014</div></div></div>\`).join('');
    return;
  }
  const results = new Map((detailData.results ?? []).map((r) => [r.taskId, r]));
  const liveMap = liveFor(current);
  const changes = changesByTask(detailData.activity);
  const statusById = new Map([...results].map(([id, r]) => [id, r.status]));
  const buckets = { todo: [], run: [], await: [], done: [] };
  for (const t of detailData.tasks) {
    const r = results.get(t.taskId);
    const live = liveMap.get(t.taskId);
    buckets[columnOf(t, r, live)].push({ t, r, live });
  }
  box.innerHTML = cols.map(([k, label]) => \`
    <div class="bcol"><h3>\${label}<span class="count">\${buckets[k].length}</span></h3>
      <div class="body">\${buckets[k].map(({ t, r, live }) => {
        const cls = r ? (r.accepted ? 'good' : (r.status === 'skipped' ? '' : (r.status === 'pending' || r.status === 'blocked' ? 'await' : 'bad')))
          : (live?.phase === 'running' || live?.phase === 'verifying' ? 'run' : (live?.phase === 'approval' ? 'await' : ''));
        const pill = r ? statusPill(r)
          : live?.phase === 'running' ? '<span class="pill">\u6267\u884C\u4E2D</span>'
          : live?.phase === 'verifying' ? '<span class="pill warn">\u5F85\u9A8C\u6536</span>'
          : live?.phase === 'approval' ? '<span class="pill warn">\u5F85\u6279\u51C6</span>'
          : '<span class="pill">\u5F85\u6D3E</span>';
        // \u4F9D\u8D56\uFF1A\u8FD8\u6CA1\u7ED3\u675F\u7684\u4E0A\u6E38\u76F4\u63A5\u5199\u5728\u5361\u7247\u4E0A\uFF0C\u4E0D\u7528\u70B9\u8FDB\u62BD\u5C49\u624D\u77E5\u9053\u5728\u7B49\u8C01
        const depList = Array.isArray(t.dependsOn) ? t.dependsOn : [];
        const depChip = depList.length
          ? \`<span class="pill" title="\u4F9D\u8D56\uFF1A\${esc(depList.join('\u3001'))}">\u4F9D\u8D56 \${depList.length}</span>\` : '';
        const waitingOn = r ? [] : depList.filter((id) => statusById.get(id) !== 'done');
        const waitChip = waitingOn.length
          ? \`<span class="pill" title="\u4E0A\u6E38\u8FD8\u6CA1\u7ED3\u675F">\u7B49 \${esc(waitingOn.join('\u3001'))}</span>\` : '';
        // \u6539\u52A8\u6587\u4EF6\u6570\u6765\u81EA\u4EFB\u52A1\u7ED3\u675F\u65F6\u91C7\u96C6\u7684\u8BB0\u5F55\uFF1B\u6539\u4E86\u5141\u8BB8\u8303\u56F4\u4E4B\u5916\u7684\u6587\u4EF6\u65F6\u7528\u9EC4\u8272\u6807\u51FA\u6765
        const c = changes.get(t.taskId);
        const changed = c ? (c.collectError
          ? \`<span class="chg" style="color:#ff7b72">\u6539\u52A8\uFF1A\u91C7\u96C6\u5931\u8D25</span>\`
          : \`\${c.files?.length ? \`<span class="chg">\u6539\u52A8 \${c.files.length} \u4E2A\u6587\u4EF6</span>\` : ''}\${c.outOfScope?.length ? \`<span class="pill warn" title="\${esc(c.outOfScope.slice(0, 20).join('\u3001'))}">\u8303\u56F4\u5916 \${c.outOfScope.length}</span>\` : ''}\`) : '';
        return \`<div class="tcard \${cls}" data-task="\${esc(t.taskId)}">
          <div class="t">\${esc(t.title)}</div>
          <div class="s"><span class="mono">\${esc(t.taskId)}</span>\${pill}\${depChip}\${waitChip}
            \${r?.driverId || live?.driverId ? \`<span class="mono">\${esc(r?.driverId || live?.driverId)}</span>\` : ''}\${changed}</div>
        </div>\`;
      }).join('') || '<div class="empty" style="padding:14px">\u2014</div>'}</div>
    </div>\`).join('');
}

$('board').addEventListener('click', (ev) => {
  const card = ev.target.closest('.tcard');
  if (!card || !current) return;
  openDrawer(card.dataset.task);
});

// ---------------------------------------------------------------- S1 \u4EA7\u7269\u62BD\u5C49

// ---------------------------------------------------------------- \u4EA7\u7269\u6E32\u67D3\uFF08M3\uFF09

/**
 * \u6781\u7B80 Markdown\uFF1A\u5148\u8F6C\u4E49\u518D\u66FF\u6362\uFF0C\u7981\u539F\u59CB HTML\uFF1B\u94FE\u63A5\u5F3A\u5236\u65B0\u7A97\u53E3 + noopener\u3002
 * \u53EA\u652F\u6301\u6807\u9898\u3001\u5217\u8868\u3001\u4EE3\u7801\u5757\u3001\u884C\u5185\u4EE3\u7801\u3001\u7C97\u4F53\u3001\u94FE\u63A5\u2014\u2014\u591F\u770B\u62A5\u544A\uFF0C\u4E0D\u8FFD\u6C42\u5B8C\u6574\u8BED\u6CD5\u3002
 */
function renderMarkdown(src) {
  const inline = (s) => esc(s)
    .replace(/\`([^\`]+)\`/g, '<code>$1</code>')
    .replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>')
    .replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const lines = String(src ?? '').replace(/\\r\\n/g, '\\n').split('\\n');
  const out = [];
  let inCode = false;
  let list = null; // 'ul' | 'ol'
  const closeList = () => { if (list) { out.push(\`</\${list}>\`); list = null; } };
  for (const line of lines) {
    if (/^\`\`\`/.test(line.trim())) {
      closeList();
      if (inCode) { out.push('</code></pre>'); inCode = false; } else { out.push('<pre class="code"><code>'); inCode = true; }
      continue;
    }
    if (inCode) { out.push(esc(line)); continue; }
    const h = /^(#{1,4})\\s+(.*)$/.exec(line);
    if (h) { closeList(); const n = h[1].length + 2; out.push(\`<h\${n}>\${inline(h[2])}</h\${n}>\`); continue; }
    const ul = /^\\s*[-*]\\s+(.*)$/.exec(line);
    const ol = /^\\s*\\d+[.)]\\s+(.*)$/.exec(line);
    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) { closeList(); out.push(\`<\${kind}>\`); list = kind; }
      out.push(\`<li>\${inline((ul ?? ol)[1])}</li>\`);
      continue;
    }
    closeList();
    if (!line.trim()) continue;
    out.push(\`<p>\${inline(line)}</p>\`);
  }
  closeList();
  if (inCode) out.push('</code></pre>');
  return out.join('\\n');
}

/** \u7EDF\u4E00 diff\uFF1A\u6309\u884C\u7740\u8272\uFF0C<details> \u6309\u6587\u4EF6\u6298\u53E0\u3002 */
function renderDiff(payload) {
  if (!payload || payload.reason) {
    return \`<div class="empty" style="padding:10px">\${esc(payload?.message || payload?.reason || '\u6CA1\u6709\u53EF\u663E\u793A\u7684 diff')}</div>\`;
  }
  const files = Array.isArray(payload.files) ? payload.files : [];
  const body = files.map((f) => {
    const lines = String(f.diff ?? '').split('\\n').map((line) => {
      let cls = '';
      if (line.startsWith('@@')) cls = 'hunk';
      else if (line.startsWith('+') && !line.startsWith('+++')) cls = 'add';
      else if (line.startsWith('-') && !line.startsWith('---')) cls = 'del';
      return \`<span class="\${cls}">\${esc(line) || ' '}</span>\`;
    }).join('');
    return \`<details open><summary class="mono">\${esc(f.path)}</summary><pre class="diff">\${lines}</pre></details>\`;
  }).join('');
  const note = payload.truncated ? '<div class="sub" style="color:#e3b341">diff \u5DF2\u622A\u65AD\u5230 200KB</div>' : '';
  return \`<div class="sub" style="color:#8b929e;margin-bottom:4px">\u57FA\u7EBF\uFF1A\${esc(payload.base || 'git HEAD')}</div>\${body}\${note}\`;
}

async function openDrawer(taskId) {
  const d = detailData;
  const task = d?.tasks?.find((t) => t.taskId === taskId);
  const result = d?.results?.find((r) => r.taskId === taskId);
  $('drawer-title').textContent = task?.title ?? taskId;
  setDrawer(true);
  const body = $('drawer-body');
  const checks = (result?.verification?.checks || []).map((c) =>
    \`<li><span class="\${c.ok ? 'y' : 'n'}">\${c.ok ? '\u2713' : '\u2717'}</span> \${esc(c.name)}\uFF1A\${esc(c.detail)}</li>\`).join('');
  // \u8FD9\u4E00\u6761\u4EFB\u52A1\u7684\u52A8\u6001\uFF1A\u5206\u6D3E\u3001\u6539\u52A8\u3001\u53D7\u963B\u3001\u5931\u8D25\uFF0C\u4EE5\u53CA\u522B\u4EBA\u9488\u5BF9\u8FD9\u6761\u4EFB\u52A1\u7559\u7684\u8A00
  const records = (d?.activity ?? []).filter((r) => r.taskId === taskId);
  // \u6210\u5458\u5728\u804A\u5929\u91CC\u56DE\u7684\u539F\u8BDD\uFF08\u8001\u4F1A\u8BDD\u6CA1\u6709\u8FD9\u4E2A\u5B57\u6BB5\uFF0C\u5C31\u6574\u5757\u4E0D\u663E\u793A\uFF09
  const replyBlock = result?.reply
    ? '<h4>\u6210\u5458\u56DE\u590D</h4><pre class="art">' + esc(result.reply) + '</pre>'
    : '';
  // \u4E0A\u4E0B\u6E38\uFF1A\u76F4\u63A5\u7ED9\u53EF\u70B9\u7684\u4EFB\u52A1\u53F7\uFF0C\u7701\u5F97\u81EA\u5DF1\u5728\u770B\u677F\u91CC\u627E
  const deps = Array.isArray(task?.dependsOn) ? task.dependsOn : [];
  const downstream = (d?.tasks ?? [])
    .filter((t) => Array.isArray(t.dependsOn) && t.dependsOn.includes(taskId))
    .map((t) => t.taskId);
  const jump = (id) => \`<button class="link" data-jump="\${esc(id)}">\${esc(id)}</button>\`;
  const relBlock = (deps.length || downstream.length)
    ? \`<h4>\u4E0A\u4E0B\u6E38</h4><div class="sub">\u4E0A\u6E38\uFF1A\${deps.length ? deps.map(jump).join('\u3001') : '\u65E0'}\u3000\u4E0B\u6E38\uFF1A\${downstream.length ? downstream.map(jump).join('\u3001') : '\u65E0'}</div>\`
    : '';
  body.innerHTML = \`
    <h4>\u9A8C\u6536\u660E\u7EC6</h4>
    \${checks ? \`<ul class="checks">\${checks}</ul>\` : '<div class="empty" style="padding:10px">\u5C1A\u672A\u9A8C\u6536\uFF08\u6267\u884C\u4E2D\u6216\u4E2D\u65AD\uFF09</div>'}
    \${result?.reason ? \`<div class="sub" style="color:#8b929e;margin-top:6px">\${esc(result.reason)}</div>\` : ''}
    \${replyBlock}
    \${relBlock}
    <h4>\u52A8\u6001</h4><div class="sub" style="margin-bottom:4px">\u8FD9\u6761\u4EFB\u52A1\u7684\u5206\u6D3E\u3001\u6539\u52A8\u548C\u7559\u8A00\uFF0C\u65B0\u7684\u5728\u4E0A\u3002\u6574\u4E2A\u4F1A\u8BDD\u7684\u52A8\u6001\u5728\u4F1A\u8BDD\u8BE6\u60C5\u7684\u300C\u52A8\u6001\u300D\u6807\u7B7E\u9875</div>\${renderTimeline(records)}
    <h4>\u4EA7\u7269 / \u6539\u52A8</h4>
    <div class="art-tabs">
      <button class="tab on" data-art="body">\u6B63\u6587</button>
      <button class="tab" data-art="diff">\u6539\u52A8 diff</button>
    </div>
    <div id="art-slot"><div class="empty" style="padding:10px">\u8BFB\u53D6\u4E2D\u2026</div></div>
    <div id="diff-slot" hidden><div class="empty" style="padding:10px">\u8BFB\u53D6\u4E2D\u2026</div></div>
    <h4>\u8DEF\u7531\u7B97\u5F0F</h4><div id="route-slot"><div class="empty" style="padding:10px">\u8BA1\u7B97\u4E2D\u2026</div></div>\`;
  const [art, route] = await Promise.allSettled([
    fetch(\`/api/artifact?id=\${encodeURIComponent(current)}&taskId=\${encodeURIComponent(taskId)}\`).then(async (res) => {
      const text = await res.text();
      if (!res.ok) {
        let msg = text;
        try { msg = JSON.parse(text).error; } catch { /* \u4FDD\u7559\u539F\u6587 */ }
        throw new Error(\`\${res.status} \${msg}\`);
      }
      return { text, truncated: res.headers.get('x-truncated') === '1' };
    }),
    // \u5386\u53F2\u4EFB\u52A1\u7528 results \u91CC\u51BB\u7ED3\u7684\u8DEF\u7531\u7B97\u5F0F\uFF1B\u5B9E\u65F6 /api/route \u53EA\u4F5C\u65E0\u7ED3\u679C\u65F6\u7684\u9884\u89C8\u515C\u5E95
    // \uFF08load \u662F\u8FDB\u7A0B\u5185\u7D2F\u8BA1\u91CF\uFF0C\u4E8B\u540E\u91CD\u7B97\u4F1A\u548C\u5F53\u65F6\u6D3E\u5355\u4E0D\u7B26\uFF09\u3002
    result?.routing
      ? Promise.resolve({
          picked: {
            driverId: result.routing.driverId, score: result.routing.score, fit: result.routing.fit,
            availability: result.routing.availability, cost: result.routing.cost,
          },
          ranked: result.routing.candidates, rejected: result.routing.rejected, frozen: true,
        })
      : api(\`/api/route?id=\${encodeURIComponent(current)}&taskId=\${encodeURIComponent(taskId)}\`),
  ]);
  const artSlot = $('art-slot');
  const routeSlot = $('route-slot');
  if (artSlot) {
    const isMd = /\\.md$/i.test(task?.outputPath ?? '');
    artSlot.innerHTML = art.status === 'fulfilled'
      ? (isMd
        ? \`<div class="md-body">\${renderMarkdown(art.value.text)}</div>\`
        : \`<pre class="art">\${esc(art.value.text)}</pre>\`)
        + (art.value.truncated ? '<div class="sub" style="color:#e3b341">\u5DF2\u622A\u65AD\u5230 256KB\uFF08X-Truncated: 1\uFF09</div>' : '')
      : \`<div class="empty" style="padding:10px;color:#ffb4ae">\${esc(art.reason?.message ?? art.reason)}</div>\`;
  }
  if (routeSlot) {
    routeSlot.innerHTML = route.status === 'fulfilled'
      ? \`<div class="route-box">\${renderRoute(route.value)}</div>\${route.value.frozen ? '' : '<div class="sub" style="color:#8b929e">\u5B9E\u65F6\u9884\u89C8\uFF1A\u8BE5\u4EFB\u52A1\u5C1A\u65E0\u7ED3\u679C\uFF0C\u7B97\u5F0F\u968F\u5F53\u524D\u8D1F\u8F7D\u53D8\u5316</div>'}\`
      : \`<div class="empty" style="padding:10px;color:#ffb4ae">\${esc(route.reason?.message ?? route.reason)}</div>\`;
  }

  // \u4EA7\u7269\u4E24\u4E2A\u6807\u7B7E\uFF1A\u6B63\u6587 / \u6539\u52A8 diff\u3002diff \u61D2\u52A0\u8F7D\uFF0C\u6CA1\u70B9\u5C31\u4E0D\u8DD1 git\u3002
  const artTabs = body.querySelectorAll('[data-art]');
  const diffSlot = $('diff-slot');
  let diffLoaded = false;
  artTabs.forEach((btn) => {
    btn.onclick = async () => {
      const toDiff = btn.dataset.art === 'diff';
      artTabs.forEach((b) => b.classList.toggle('on', b === btn));
      if (artSlot) artSlot.hidden = toDiff;
      if (diffSlot) diffSlot.hidden = !toDiff;
      if (!toDiff || diffLoaded) return;
      diffLoaded = true;
      diffSlot.innerHTML = '<div class="empty" style="padding:10px">\u8BFB\u53D6\u4E2D\u2026</div>';
      try {
        const data = await api(\`/api/artifact?id=\${encodeURIComponent(current)}&taskId=\${encodeURIComponent(taskId)}&mode=diff\`);
        diffSlot.innerHTML = renderDiff(data);
      } catch (error) {
        diffSlot.innerHTML = \`<div class="empty" style="padding:10px;color:#ffb4ae">\${esc(error.message)}</div>\`;
      }
    };
  });
  // \u4E0A\u4E0B\u6E38\u8DF3\u8F6C
  body.querySelectorAll('[data-jump]').forEach((el) => {
    el.onclick = () => openDrawer(el.dataset.jump);
  });
}

function setDrawer(open) {
  $('drawer').hidden = !open;
  $('drawer-mask').hidden = !open;
}

$('drawer').addEventListener('click', (ev) => {
  if (ev.target.closest('button[data-act="close-drawer"]')) setDrawer(false);
});
$('drawer-mask').addEventListener('click', () => setDrawer(false));

// ---------------------------------------------------------------- S1 \u6D3E\u5355\u8868\u5355

function renderFormRows() {
  $('form-rows').innerHTML = formTasks.map((t, i) => {
    const inv = (k) => (formErr && formErr.index === i && formErr.field === k ? ' invalid' : '');
    return \`<div class="ftask" data-idx="\${i}">
      <div class="head"><span class="n">\u4EFB\u52A1 \${i + 1}</span>
        \${formTasks.length > 1 ? \`<button class="ghost danger" data-act="del-task">\u5220\u9664</button>\` : ''}</div>
      <div class="grid">
        <div><label>\u6807\u9898 *</label><input type="text" data-k="title" class="\${inv('title')}" value="\${esc(t.title)}"></div>
        <div><label>\u4EA7\u7269\u6587\u4EF6\u540D\uFF08\u843D\u5728\u672C\u4F1A\u8BDD artifacts/ \u5185\uFF09</label><input type="text" data-k="output" class="\${inv('outputPath')}" value="\${esc(t.output)}" placeholder="report.md\uFF08\u7559\u7A7A\u7528 task-N.md\uFF09"></div>
        <div class="full"><label>\u6307\u4EE4 brief *</label><textarea data-k="brief" class="\${inv('brief')}">\${esc(t.brief)}</textarea></div>
        <div><label>\u80FD\u529B\uFF08\u9017\u53F7\u5206\u9694\uFF09</label><input type="text" data-k="caps" value="\${esc(t.caps)}"></div>
        <div><label>\u6743\u9650</label><select data-k="permission" class="\${inv('permissionNeeded')}">
          \${['read', 'write', 'irreversible'].map((p) => \`<option value="\${p}"\${p === t.permission ? ' selected' : ''}>\${p}</option>\`).join('')}
        </select></div>
        <div><label title="\u9009\u4E86\u65B9\u6848\u624D\u751F\u6548\uFF1A\u6309\u8FD9\u4E2A\u4F4D\u7F6E\u627E\u5230\u65B9\u6848\u91CC\u5BF9\u5E94\u7684\u6210\u5458\u3002\u6CA1\u9009\u65B9\u6848\u65F6\u4E0D\u53D1\u9001\u8FD9\u4E00\u9879">\u4F4D\u7F6E\uFF08\u7528\u4E86\u65B9\u6848\u624D\u751F\u6548\uFF09</label><select data-k="role" class="\${inv('role')}">
          \${ROLES.map((k) => \`<option value="\${k}"\${k === (ROLES.includes(t.role) ? t.role : 'execute') ? ' selected' : ''}>\${ROLE_LABEL[k]}</option>\`).join('')}
        </select></div>
        <div><label>\u6700\u5C0F\u5B57\u8282</label><input type="text" data-k="minBytes" value="\${esc(t.minBytes)}"></div>
        <div><label>\u5FC5\u987B\u5305\u542B\uFF08\u9017\u53F7\u5206\u9694\uFF09</label><input type="text" data-k="mustContain" value="\${esc(t.mustContain)}"></div>
        <div><label>\u6539\u52A8\u76EE\u5F55\uFF08\u7559\u7A7A\u7528\u6574\u5F20\u5355\u7684\uFF09</label><input type="text" data-k="workspace" class="\${inv('workspace')}" value="\${esc(t.workspace)}" placeholder="\u7EDD\u5BF9\u8DEF\u5F84"></div>
        <div><label>\u5141\u8BB8\u6539\u52A8\uFF08\u7559\u7A7A\u7528\u6574\u5F20\u5355\u7684\uFF09</label><input type="text" data-k="allowed" class="\${inv('allowedPaths')}" value="\${esc(t.allowed)}" placeholder="\u76F8\u5BF9\u6539\u52A8\u76EE\u5F55\uFF0C\u9017\u53F7\u5206\u9694"></div>
      </div>
    </div>\`;
  }).join('');
}

function buildPayload() {
  const tasks = formTasks.map((t) => ({
    title: t.title.trim(),
    brief: t.brief.trim(),
    requiredCapabilities: t.caps.split(',').map((s) => s.trim()).filter(Boolean),
    permissionNeeded: t.permission,
    ...(t.output.trim() ? { outputPath: t.output.trim() } : {}),
    acceptance: {
      minBytes: Number(t.minBytes) || 1,
      mustContain: t.mustContain.split(',').map((s) => s.trim()).filter(Boolean),
    },
    // \u5355\u6761\u4EFB\u52A1\u53EF\u4EE5\u6709\u81EA\u5DF1\u7684\u6539\u52A8\u8303\u56F4\uFF1B\u6CA1\u586B\u7684\u7531\u670D\u52A1\u7AEF\u7528\u6574\u5F20\u5355\u7684
    ...(t.workspace.trim() ? { workspace: t.workspace.trim() } : {}),
    ...(splitPaths(t.allowed).length ? { allowedPaths: splitPaths(t.allowed) } : {}),
    // \u6CA1\u9009\u65B9\u6848\u65F6\u4F4D\u7F6E\u6CA1\u6709\u4F9D\u636E\uFF0C\u4E0D\u53D1\u9001\uFF1B\u670D\u52A1\u7AEF\u5BF9\u300C\u5199\u4E86\u4F4D\u7F6E\u5374\u6CA1\u9009\u65B9\u6848\u300D\u8FD4\u56DE 400
    ...($('f-plan').value && ROLES.includes(t.role) ? { role: t.role } : {}),
  }));
  return {
    objective: $('f-objective').value.trim(),
    skipDiscussion: $('f-skip').checked,
    tasks,
    ...($('f-workspace').value.trim() ? { workspace: $('f-workspace').value.trim() } : {}),
    ...(splitPaths($('f-allowed').value).length ? { allowedPaths: splitPaths($('f-allowed').value) } : {}),
    // \u9009\u4E86\u65B9\u6848\u5C31\u5E26\u4E0A\uFF0C\u670D\u52A1\u7AEF\u8D1F\u8D23\u6CE8\u5165\u94C1\u5F8B\u4E0E\u4EA4\u63A5\u683C\u5F0F\uFF08\u524D\u7AEF\u4E0D\u91CD\u590D\u6CE8\u5165\uFF09
    ...($('f-plan').value ? { planId: $('f-plan').value } : {}),
    ...($('f-team').value ? { teamId: $('f-team').value } : {}),
    // \u9009\u4E86\u65B9\u6848\u3001\u53C8\u53D6\u6D88\u4E86\u300C\u6267\u884C\u901A\u8FC7\u540E\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355\u300D\u65F6\u624D\u5199 autoReview:false\uFF1B\u52FE\u9009\u65F6\u4E0D\u5199\uFF0C\u7531\u670D\u52A1\u7AEF\u6309\u65B9\u6848\u51B3\u5B9A
    ...($('f-plan').value && !$('f-auto-review').checked ? { autoReview: false } : {}),
    // \u670D\u52A1\u7AEF\u9ED8\u8BA4\u4E0D\u6D3E\u7ED9\u6A21\u62DF\u6210\u5458\uFF1B\u53EA\u6709\u52FE\u9009\u300C\u5141\u8BB8\u6A21\u62DF\u6210\u5458\u300D\u65F6\u624D\u653E\u5F00
    ...($('f-allow-mock').checked ? { excludeMocks: false } : {}),
  };
}

/** \u5BA2\u6237\u7AEF\u5148\u6821\u9A8C\u4E00\u904D\u5E38\u89C1\u9519\uFF0C\u670D\u52A1\u7AEF\u4ECD\u662F\u552F\u4E00\u6743\u5A01\uFF08400 \u5E26 field/index \u56DE\u663E\uFF09\u3002 */
function clientValidate(payload) {
  if (!Array.isArray(payload.tasks) || !payload.tasks.length) return { field: 'tasks', message: '\u81F3\u5C11\u4E00\u4E2A\u4EFB\u52A1' };
  for (let i = 0; i < payload.tasks.length; i++) {
    const t = payload.tasks[i];
    if (!t.title) return { field: 'title', index: i, message: \`\u4EFB\u52A1 \${i + 1} \u7F3A\u6807\u9898\` };
    if (!t.brief) return { field: 'brief', index: i, message: \`\u4EFB\u52A1 \${i + 1} \u7F3A\u6307\u4EE4 brief\` };
    if (t.outputPath) {
      if (/^[A-Za-z]:[\\\\/]/.test(t.outputPath) || t.outputPath.startsWith('\\\\\\\\')) {
        return { field: 'outputPath', index: i, message: \`\u4EFB\u52A1 \${i + 1}\uFF1A\u8BF7\u586B\u6587\u4EF6\u540D\u6216\u76F8\u5BF9\u5B50\u8DEF\u5F84\uFF0C\u7EDD\u5BF9\u8DEF\u5F84\u7531\u670D\u52A1\u7AEF\u843D\u5728\u4F1A\u8BDD\u76EE\u5F55\u5185\` };
      }
      if (t.outputPath.includes(':') || t.outputPath.split(/[\\\\/]/).includes('..')) {
        return { field: 'outputPath', index: i, message: \`\u4EFB\u52A1 \${i + 1}\uFF1A\u4EA7\u7269\u8DEF\u5F84\u4E0D\u80FD\u5E26\u76D8\u7B26\u6216 ..\` };
      }
    }
  }
  return null;
}

function showFormErr(err) {
  formErr = err;
  $('dispatch-err').textContent = err ? err.message : '';
  renderFormRows();
}

async function submitDispatch() {
  let payload;
  if (formMode === 'json') {
    try {
      payload = JSON.parse($('json-mode').value);
    } catch (e) {
      showFormErr({ field: 'json', message: 'JSON \u89E3\u6790\u5931\u8D25\uFF1A' + e.message });
      return;
    }
  } else {
    payload = buildPayload();
  }
  const cv = clientValidate(payload);
  if (cv) { showFormErr(cv); return; }
  showFormErr(null);
  try {
    const r = await api('/api/dispatch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    toast(\`\u5DF2\u6D3E\u5355\uFF1A\${r.taskCount} \u4E2A\u4EFB\u52A1\uFF0C\u4F1A\u8BDD \${r.sessionId}\`);
    current = r.sessionId;
    currentTab = 'tasks';
    closePanels();
    await refreshAll();
  } catch (e) {
    if (e.status === 409) {
      toast(\`\u684C\u9762\u88AB\u5360\u7528\uFF1A\${e.data?.blockedBy ?? '?'} \u81EA \${fmtTime(e.data?.busySince)}\uFF0CGUI \u6D3E\u5355\u4E32\u884C\`, true);
      await loadLock();
      renderBanner();
      return;
    }
    showFormErr({ field: e.field ?? 'root', index: e.index, message: e.message });
  }
}

$('dispatch-card').addEventListener('input', (ev) => {
  const input = ev.target.closest('[data-k]');
  if (!input) return;
  const row = input.closest('.ftask');
  if (!row) return;
  formTasks[Number(row.dataset.idx)][input.dataset.k] = input.value;
});

$('dispatch-card').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === 'add-task') { formTasks.push(newFormTask()); renderFormRows(); return; }
  if (act === 'del-task') {
    const row = btn.closest('.ftask');
    formTasks.splice(Number(row.dataset.idx), 1);
    renderFormRows();
    return;
  }
  if (act === 'mode-json') {
    formMode = 'json';
    $('json-mode').value = JSON.stringify(buildPayload(), null, 2);
    $('form-mode').hidden = true;
    $('json-wrap').hidden = false;
    return;
  }
  if (act === 'mode-form') {
    if (formMode === 'json') {
      try {
        const p = JSON.parse($('json-mode').value);
        if (Array.isArray(p.tasks)) {
          formTasks = p.tasks.map((t) => ({
            title: t.title ?? '', brief: t.brief ?? '',
            caps: (t.requiredCapabilities ?? []).map((c) => (typeof c === 'string' ? c : c.id)).join(', '),
            permission: t.permissionNeeded ?? 'write',
            role: ROLES.includes(t.role) ? t.role : 'execute',
            output: t.outputPath ?? '', minBytes: String(t.acceptance?.minBytes ?? 1),
            mustContain: (t.acceptance?.mustContain ?? []).join(', '),
            workspace: t.workspace ?? '', allowed: (t.allowedPaths ?? []).join(', '),
          }));
          if (typeof p.workspace === 'string') $('f-workspace').value = p.workspace;
          if (Array.isArray(p.allowedPaths)) $('f-allowed').value = p.allowedPaths.join(', ');
          // JSON \u91CC\u5199\u4E86 autoReview \u624D\u6539\u52FE\u9009\u6846\uFF1B\u6CA1\u5199\u76F8\u5F53\u4E8E\u9ED8\u8BA4\u52FE\u9009
          if (p.autoReview === false) $('f-auto-review').checked = false;
          else if (p.autoReview === true) $('f-auto-review').checked = true;
        }
      } catch { toast('JSON \u4E0D\u5408\u6CD5\uFF0C\u4FDD\u7559\u8868\u5355\u539F\u5185\u5BB9', true); return; }
    }
    formMode = 'form';
    $('form-mode').hidden = false;
    $('json-wrap').hidden = true;
    renderFormRows();
    return;
  }
  if (act === 'apply-plan') { applyPlanTemplate(); return; }
  if (act === 'submit') submitDispatch();
});

$('f-plan').addEventListener('change', updatePlanHint);

/** \u9762\u677F\u533A\uFF1A\u6D3E\u5355 / \u65B9\u6848\u4E0E\u56E2\u961F\u4ECE\u9876\u680F\u5524\u51FA\u65F6\u5360\u6EE1\u5185\u5BB9\u533A\uFF0C\u66FF\u4EE3\u4E09\u680F\uFF1B\u300C\u8FD4\u56DE\u770B\u677F\u300D\u56DE\u5230\u4E09\u680F\u3002 */
function closePanels() {
  $('panel-zone').hidden = true;
  $('stage').hidden = false;
}

function openPanel(which) {
  $('panel-zone').hidden = false;
  $('stage').hidden = true;
  $('dispatch-sec').hidden = which !== 'dispatch';
  $('presets-sec').hidden = which !== 'presets';
}

$('panel-zone').addEventListener('click', (ev) => {
  if (ev.target.closest('button[data-act="close-panel"]')) closePanels();
});

document.querySelector('header').addEventListener('click', (ev) => {
  const t = ev.target.closest('button[data-act="toggle-presets"]');
  if (t) {
    const open = $('panel-zone').hidden || $('presets-sec').hidden;
    if (open) { openPanel('presets'); loadPresets(); } else closePanels();
    return;
  }
  const btn = ev.target.closest('button[data-act="new-dispatch"]');
  if (!btn) return;
  const open = $('panel-zone').hidden || $('dispatch-sec').hidden;
  if (!open) { closePanels(); return; }
  openPanel('dispatch');
  renderFormRows();
  renderDispatchPickers();
});

// ---------------------------------------------------------------- \u4EFB\u52A1\u6267\u884C\u53EF\u89C6\u5316

let agentRuns = [];
let agentCurrent = null;
const A_CN = { pending: '\u5F85\u529E', in_progress: '\u8FDB\u884C\u4E2D', completed: '\u5DF2\u5B8C\u6210', blocked: '\u53D7\u963B', deleted: '\u5DF2\u79FB\u9664' };

function fmtDur(ms) {
  if (ms == null) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return \`\${s}s\`;
  const m = Math.floor(s / 60);
  if (m < 60) return \`\${m}m\${String(s % 60).padStart(2, '0')}s\`;
  return \`\${Math.floor(m / 60)}h\${String(m % 60).padStart(2, '0')}m\`;
}
function taskElapsed(t) {
  if (!t.startedAt) return null;
  const start = Date.parse(t.startedAt);
  if (Number.isNaN(start)) return null;
  const end = t.endedAt ? Date.parse(t.endedAt) : Date.now();
  return Math.max(0, end - start);
}

async function loadAgentTasks() {
  try {
    const d = await api('/api/agent-tasks');
    agentRuns = d.runs ?? [];
    agentCurrent = d.current ?? null;
    renderAgentTasks();
  } catch { /* \u8FDB\u5EA6\u8BFB\u53D6\u5931\u8D25\u4E0D\u5F71\u54CD\u4E3B\u6D41\u7A0B */ }
}

function renderAgentTasks() {
  const card = $('agent-run-card');
  if (!agentCurrent) {
    $('agent-percent').textContent = '\u2014';
    card.innerHTML = '<div class="empty">\u8FD8\u6CA1\u6709\u6267\u884C\u6279\u6B21\u3002\u8C46\u5305\u63A5\u5230\u9700\u6C42\u540E\u4F1A\u5728\u8FD9\u91CC\u5217\u51FA\u62C6\u89E3\u4E0E\u5B8C\u6210\u60C5\u51B5\u3002</div>';
    return;
  }
  const r = agentCurrent;
  const p = r.progress;
  $('agent-percent').textContent = \`\${p.percent}%\`;
  // \u6709\u6279\u6B21\u5728\u8DD1\u65F6\u81EA\u52A8\u5C55\u5F00\uFF1B\u6536\u8D77\u7531\u4EBA\u51B3\u5B9A\uFF0C\u8FD9\u91CC\u4E0D\u5F3A\u5236\u5173\u95ED
  if (!p.allDone) $('agent-fold').open = true;
  const rows = r.tasks.map((t, i) => \`<div class="atask \${t.status === 'in_progress' ? 'running' : ''} \${t.status === 'completed' ? 'done' : ''}" data-tid="\${esc(t.id)}">
    <span class="num">\${i + 1}</span>
    <span class="abadge \${esc(t.status)}">\${A_CN[t.status] ?? esc(t.status)}</span>
    <span><span class="subj">\${esc(t.subject)}</span>\${t.detail ? \`<div class="det">\${esc(t.detail)}</div>\` : ''}</span>
    <span class="dur" data-start="\${esc(t.startedAt ?? '')}" data-end="\${esc(t.endedAt ?? '')}">\${fmtDur(taskElapsed(t))}</span>
  </div>\`).join('');
  const history = agentRuns.slice(1);
  card.innerHTML = \`
    <div class="arun-head">
      <span class="arun-title">\${esc(r.title)}</span>
      <span class="arun-note">\${esc(r.note ?? '')}</span>
    </div>
    <div class="abar \${p.allDone ? '' : 'busy'}"><i style="width:\${p.percent}%"></i></div>
    <div class="astats">
      <span>\u5B8C\u6210 \${p.completed}/\${p.effective}</span>
      <span>\u8FDB\u884C\u4E2D \${p.running}</span>
      <span>\u5F85\u529E \${p.pending}</span>
      \${p.blocked ? \`<span style="color:#e3b341">\u53D7\u963B \${p.blocked}</span>\` : ''}
      \${p.deleted ? \`<span>\u5DF2\u79FB\u9664 \${p.deleted}</span>\` : ''}
      <span style="color:var(--dim)">\u66F4\u65B0\u4E8E \${fmtTime(r.updatedAt)}</span>
    </div>
    <div class="atasks">\${rows}</div>
    \${history.length ? \`<details id="agent-history"><summary>\u5386\u53F2\u6279\u6B21\uFF08\${history.length}\uFF09</summary>
      \${history.map((h) => \`<div class="hitem"><span style="flex:1">\${esc(h.title)}</span>
        <span style="color:var(--dim)">\${h.progress.completed}/\${h.progress.effective}</span>
        <span class="abadge \${h.progress.allDone ? 'completed' : 'pending'}">\${h.progress.percent}%</span></div>\`).join('')}
    </details>\` : ''}\`;
}

// \u8FDB\u884C\u4E2D\u7684\u4EFB\u52A1\u8017\u65F6\u6BCF\u79D2\u8D70\u5B57\uFF1A\u53EA\u6539\u6587\u672C\uFF0C\u4E0D\u6574\u5757\u91CD\u7ED8\uFF0C\u907F\u514D\u6253\u65AD\u7528\u6237\u5C55\u5F00\u7684\u5386\u53F2\u6279\u6B21
setInterval(() => {
  document.querySelectorAll('#agent-run-card .dur').forEach((el) => {
    const start = el.dataset.start;
    if (!start) return;
    const s = Date.parse(start);
    if (Number.isNaN(s)) return;
    const e = el.dataset.end ? Date.parse(el.dataset.end) : Date.now();
    el.textContent = fmtDur(Math.max(0, e - s));
  });
}, 1000);

// ---------------------------------------------------------------- \u65B9\u6848 / \u56E2\u961F\u9884\u8BBE

let presetsData = { teams: [], plans: [], products: [], roles: ['decide', 'execute', 'review'] };
let teamDraft = null;
let planDraft = null;
const ROLE_CN = { decide: '\u88C1\u51B3 / \u6D3E\u53D1', execute: '\u6267\u884C', review: '\u5BA1\u67E5' };
const uid = (p) => \`\${p}-\${Date.now().toString(36)}\${Math.random().toString(36).slice(2, 5)}\`;

function presetError(msg) { $('preset-err').textContent = msg || ''; }

async function loadPresets() {
  try {
    presetsData = await api('/api/presets');
  } catch (e) { presetError('\u9884\u8BBE\u8BFB\u53D6\u5931\u8D25\uFF1A' + e.message); return; }
  $('preset-count').textContent = presetsData.teams.length + presetsData.plans.length;
  if (!teamDraft) teamDraft = presetsData.teams[0] ? structuredClone(presetsData.teams[0]) : newTeamDraft();
  if (!planDraft) planDraft = presetsData.plans[0] ? structuredClone(presetsData.plans[0]) : newPlanDraft();
  renderPresets();
  renderDispatchPickers();
  await loadGates(planDraft?.id);
}

// ---- \u5C31\u7EEA\u95E8\u69DB\uFF1A\u6BCF\u6761\u95E8\u69DB\u8FC7\u6CA1\u8FC7\uFF0C\u7531\u670D\u52A1\u7AEF\u5224\u5B9A\uFF08\u63A2\u6D3B\u7C7B\u770B\u6210\u5458\u72B6\u6001\uFF0C\u4EBA\u5DE5\u786E\u8BA4\u7C7B\u770B\u786E\u8BA4\u8BB0\u5F55\uFF09

let gateCache = {}; // \u65B9\u6848 id -> \u95E8\u69DB\u72B6\u6001\u6570\u7EC4

async function loadGates(planId) {
  if (!planId) { renderGates(); return; }
  try {
    const d = await api('/api/plan-preview?id=' + encodeURIComponent(planId));
    gateCache[planId] = d.gates ?? [];
  } catch {
    // \u65B9\u6848\u8FD8\u6CA1\u4FDD\u5B58\uFF08\u6216\u5DF2\u5220\u9664\uFF09\u65F6\u6CA1\u6709\u95E8\u69DB\u53EF\u67E5\uFF1A\u6309\u300C\u672A\u5237\u65B0\u300D\u663E\u793A\u65B9\u6848\u91CC\u5217\u51FA\u7684\u95E8\u69DB
    gateCache[planId] = null;
  }
  renderGates();
}

function renderGates() {
  const box = $('plan-gates-box');
  const el = $('plan-gates');
  const plan = planDraft;
  const cached = plan ? gateCache[plan.id] : null;
  const gates = cached ?? ((plan?.gates ?? []).map((g) => ({ ...g, ok: false, detail: '\u72B6\u6001\u8FD8\u6CA1\u5237\u65B0' })));
  box.hidden = !gates.length;
  if (!gates.length) { el.innerHTML = ''; return; }
  el.innerHTML = gates.map((g) => {
    const manual = g.kind !== 'health';
    const action = manual
      ? (g.ok
        ? \`<button class="ghost" data-gact="unconfirm">\u53D6\u6D88\u786E\u8BA4</button>\`
        : '<button class="ghost" data-gact="confirm">\u6211\u5DF2\u786E\u8BA4</button>')
      : '<button class="ghost" data-gact="recheck">\u91CD\u65B0\u63A2\u6D3B</button>';
    return \`<div class="prow gate" data-gid="\${esc(g.id)}">
      <span class="dot \${g.ok ? 'ok' : 'warn'}"></span>
      <span>
        <span>\${esc(g.label || g.id)}</span> <span class="fp">\${manual ? '\u4EBA\u5DE5\u786E\u8BA4' : '\u63A2\u6D3B'}\${g.driverId ? \` \xB7 \${esc(g.driverId)}\` : ''}</span>
        \${g.how ? \`<div class="fp">\${esc(g.how)}</div>\` : ''}
        <div class="fp">\${esc(g.detail || '')}</div>
      </span>
      \${action}
    </div>\`;
  }).join('') + \`<p class="pnote">\u5DF2\u901A\u8FC7 \${gates.filter((g) => g.ok).length} / \${gates.length}</p>\`;
}

function newTeamDraft() {
  return { id: uid('team'), name: '', members: [], _new: true };
}
function newPlanDraft() {
  return {
    id: uid('plan'), name: '', objective: '', builtin: false, teamId: null, allowFallbackReview: false,
    roles: { decide: { driverId: '', model: '' }, execute: { driverId: '', model: '' }, review: { driverId: '', model: '' } },
    rules: [], handoff: { execute: [], review: [] }, gates: [], fallback: [], tasks: [], _new: true,
  };
}

/** \u56E2\u961F\u91CC\u5DF2\u914D\u7F6E\u7684\u6A21\u578B\uFF0C\u4F9B\u65B9\u6848\u8BBE\u7F6E\u5FEB\u6377\u9009\u62E9\u3002 */
function teamModels() {
  const t = presetsData.teams.find((x) => x.id === (planDraft?.teamId || teamDraft?.id));
  const set = new Set();
  for (const m of t?.members ?? []) if (m.model) set.add(m.model);
  return [...set];
}
function teamMemberIds() {
  const t = presetsData.teams.find((x) => x.id === planDraft?.teamId);
  return t ? t.members.filter((m) => m.enabled !== false).map((m) => m.driverId) : null;
}

function renderPresets() {
  // \u56E2\u961F\u4E0B\u62C9
  const tOpts = presetsData.teams.map((t) => \`<option value="\${esc(t.id)}"\${t.id === teamDraft.id ? ' selected' : ''}>\${esc(t.name)}</option>\`);
  if (teamDraft._new) tOpts.unshift(\`<option value="\${esc(teamDraft.id)}" selected>\uFF08\u65B0\u5EFA\u56E2\u961F\uFF09</option>\`);
  $('team-pick').innerHTML = tOpts.join('') || '<option value="">\uFF08\u8FD8\u6CA1\u6709\u56E2\u961F\uFF09</option>';
  $('team-name').value = teamDraft.name ?? '';

  // \u4EA7\u54C1 + \u6A21\u578B\uFF1A\u53EA\u5217\u771F\u5B9E\u6CE8\u518C\u7684\u6210\u5458
  $('team-members').innerHTML = presetsData.products.map((p) => {
    const m = teamDraft.members.find((x) => x.driverId === p.id);
    return \`<div class="prow" data-driver="\${esc(p.id)}">
      <input type="checkbox" data-tk="enabled"\${m ? ' checked' : ''}>
      <span style="font-size:12px">\${esc(p.id)} <span style="color:var(--dim)">(\${esc(p.kind)})</span></span>
      <input type="text" data-tk="model" placeholder="\u6A21\u578B\u540D\uFF08\u4EC5\u6807\u6CE8\uFF09" value="\${esc(m?.model ?? '')}">
    </div>\`;
  }).join('') || '<div class="empty">\u6CA1\u6709\u53EF\u7528\u4EA7\u54C1</div>';

  // \u65B9\u6848\u4E0B\u62C9
  const pOpts = presetsData.plans.map((p) => \`<option value="\${esc(p.id)}"\${p.id === planDraft.id ? ' selected' : ''}>\${esc(p.name)}\${p.builtin ? '\uFF08\u5185\u7F6E\uFF09' : ''}</option>\`);
  if (planDraft._new) pOpts.unshift(\`<option value="\${esc(planDraft.id)}" selected>\uFF08\u65B0\u5EFA\u65B9\u6848\uFF09</option>\`);
  $('plan-pick').innerHTML = pOpts.join('');
  $('plan-ro').innerHTML = planDraft.builtin ? '<span class="ro-badge">\u5185\u7F6E\u53EA\u8BFB \xB7 \u590D\u5236\u540E\u53EF\u6539</span>' : '';
  $('plan-name').value = planDraft.name ?? '';
  $('plan-objective').value = planDraft.objective ?? '';
  $('plan-fallback').checked = planDraft.allowFallbackReview === true;
  $('plan-team').innerHTML = ['<option value="">\uFF08\u4E0D\u7ED1\u5B9A\uFF09</option>']
    .concat(presetsData.teams.map((t) => \`<option value="\${esc(t.id)}"\${t.id === planDraft.teamId ? ' selected' : ''}>\${esc(t.name)}</option>\`)).join('');
  $('plan-rules').value = (planDraft.rules ?? []).join('\\n');
  $('plan-handoff-e').value = (planDraft.handoff?.execute ?? []).join('\\n');
  $('plan-handoff-r').value = (planDraft.handoff?.review ?? []).join('\\n');

  // \u89D2\u8272\u4F4D\uFF1A\u6210\u5458\u4F18\u5148\u6765\u81EA\u7ED1\u5B9A\u56E2\u961F\uFF1B\u6A21\u578B\u7528 datalist \u5FEB\u6377\u9009
  const allowed = teamMemberIds();
  const pool = allowed ?? presetsData.products.map((p) => p.id);
  const models = teamModels();
  const dl = \`<datalist id="dl-models">\${models.map((m) => \`<option value="\${esc(m)}">\`).join('')}</datalist>\`;
  $('plan-roles').innerHTML = presetsData.roles.map((k) => {
    const r = planDraft.roles?.[k] ?? { driverId: '', model: '' };
    const opts = ['<option value="">\uFF08\u672A\u6307\u5B9A\uFF09</option>']
      .concat(pool.map((id) => \`<option value="\${esc(id)}"\${id === r.driverId ? ' selected' : ''}>\${esc(id)}</option>\`));
    // \u5DF2\u9009\u4F46\u4E0D\u5728\u56E2\u961F\u91CC\u7684\u6210\u5458\u8981\u4FDD\u7559\uFF0C\u5426\u5219\u4E00\u6E32\u67D3\u5C31\u88AB\u62B9\u6389
    if (r.driverId && !pool.includes(r.driverId)) opts.push(\`<option value="\${esc(r.driverId)}" selected>\${esc(r.driverId)}\uFF08\u4E0D\u5728\u8BE5\u56E2\u961F\uFF09</option>\`);
    return \`<div class="prow role" data-role="\${k}">
      <label>\${ROLE_CN[k]}</label>
      <select data-rk="driverId">\${opts.join('')}</select>
      <input type="text" list="dl-models" data-rk="model" placeholder="\u6A21\u578B\uFF08\u5FEB\u6377\u9009\uFF09" value="\${esc(r.model ?? '')}">
    </div>\`;
  }).join('') + dl + (allowed ? '' : '<p class="pnote">\u672A\u7ED1\u5B9A\u56E2\u961F\uFF0C\u6210\u5458\u5019\u9009\u4E3A\u5168\u90E8\u5DF2\u6CE8\u518C\u4EA7\u54C1\u3002</p>');

  renderPlanTasks();
  // \u5185\u7F6E\u53EA\u8BFB\uFF1A\u7981\u7528\u7F16\u8F91\u63A7\u4EF6\uFF0C\u907F\u514D\u7528\u6237\u767D\u586B\u4E00\u904D\u518D\u88AB\u670D\u52A1\u7AEF\u62D2
  const ro = planDraft.builtin === true;
  $('plan-card').querySelectorAll('input,select,textarea').forEach((el) => {
    if (el.id === 'plan-pick') return;
    el.disabled = ro;
  });
  $('plan-card').querySelectorAll('button[data-pact]').forEach((b) => {
    const a = b.dataset.pact;
    b.disabled = (ro && (a === 'plan-save' || a === 'plan-del' || a === 'plan-add-task'));
  });
}

function renderPlanTasks() {
  const ts = planDraft.tasks ?? [];
  $('plan-tasks').innerHTML = ts.map((t, i) => \`<div class="ftask" data-pidx="\${i}">
    <div class="head"><span class="n">\u6A21\u677F\u4EFB\u52A1 \${i + 1}</span>
      <button class="ghost danger" data-pact="plan-del-task">\u5220\u9664</button></div>
    <div class="grid">
      <div><label>\u6807\u9898</label><input type="text" data-pk="title" value="\${esc(t.title)}"></div>
      <div><label title="\u7531\u65B9\u6848\u91CC\u7684\u54EA\u4E2A\u4F4D\u7F6E\u505A\uFF0C\u4E0D\u5199\u6309\u300C\u6267\u884C\u300D\u7B97">\u4F4D\u7F6E</label><select data-pk="role">
        \${ROLES.map((k) => \`<option value="\${k}"\${k === (ROLES.includes(t.role) ? t.role : 'execute') ? ' selected' : ''}>\${ROLE_LABEL[k]}</option>\`).join('')}
      </select></div>
      <div><label>\u80FD\u529B\uFF08\u9017\u53F7\u5206\u9694\uFF09</label><input type="text" data-pk="caps" value="\${esc((t.caps ?? []).join(', '))}"></div>
      <div class="full"><label>\u6307\u4EE4 brief</label><textarea data-pk="brief">\${esc(t.brief)}</textarea></div>
      <div><label>\u6700\u5C0F\u5B57\u8282</label><input type="text" data-pk="minBytes" value="\${esc(t.minBytes ?? 1)}"></div>
      <div><label>\u5FC5\u987B\u5305\u542B\uFF08\u9017\u53F7\u5206\u9694\uFF09</label><input type="text" data-pk="mustContain" value="\${esc((t.mustContain ?? []).join(', '))}"></div>
      <div><label>\u6539\u52A8\u76EE\u5F55\uFF08\u53EF\u9009\uFF0C\u7EDD\u5BF9\u8DEF\u5F84\uFF09</label><input type="text" data-pk="workspace" value="\${esc(t.workspace ?? '')}" placeholder="\u7559\u7A7A\u5219\u6D3E\u5355\u65F6\u586B"></div>
      <div><label>\u5141\u8BB8\u6539\u52A8\uFF08\u53EF\u9009\uFF0C\u9017\u53F7\u5206\u9694\uFF09</label><input type="text" data-pk="allowedPaths" value="\${esc((t.allowedPaths ?? []).join(', '))}" placeholder="\u76F8\u5BF9\u6539\u52A8\u76EE\u5F55\uFF0C\u4F8B\u5982 src/, docs/"></div>
    </div>
  </div>\`).join('') || '<div class="empty" style="padding:12px">\u8FD8\u6CA1\u6709\u6A21\u677F\u4EFB\u52A1\uFF0C\u6D3E\u5355\u65F6\u624B\u586B\u4E5F\u53EF\u4EE5</div>';
}

/** \u6D3E\u5355\u5361\u7247\u91CC\u7684\u65B9\u6848 / \u56E2\u961F\u4E0B\u62C9\u3002 */
function renderDispatchPickers() {
  const cur = $('f-plan').value;
  $('f-plan').innerHTML = ['<option value="">\uFF08\u4E0D\u7528\u65B9\u6848\uFF09</option>']
    .concat(presetsData.plans.map((p) => \`<option value="\${esc(p.id)}">\${esc(p.name)}\${p.builtin ? '\uFF08\u5185\u7F6E\uFF09' : ''}</option>\`)).join('');
  if (cur) $('f-plan').value = cur;
  const curT = $('f-team').value;
  $('f-team').innerHTML = ['<option value="">\uFF08\u8DDF\u968F\u65B9\u6848\uFF09</option>']
    .concat(presetsData.teams.map((t) => \`<option value="\${esc(t.id)}">\${esc(t.name)}</option>\`)).join('');
  if (curT) $('f-team').value = curT;
  updatePlanHint();
}

function updatePlanHint() {
  const p = presetsData.plans.find((x) => x.id === $('f-plan').value);
  if (!p) { $('f-plan-hint').textContent = ''; return; }
  const reviewer = p.roles?.review?.driverId;
  const auto = !reviewer
    ? '\u3002\u65B9\u6848\u7684\u5BA1\u67E5\u4F4D\u7F6E\u6CA1\u6709\u6307\u5B9A\u6210\u5458\uFF0C\u4E0D\u4F1A\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355'
    : (!$('f-auto-review').checked ? '' : \`\u3002\u6267\u884C\u901A\u8FC7\u540E\u81EA\u52A8\u6D3E\u5BA1\u67E5\u5355\u7ED9 \${reviewer}\`);
  $('f-plan-hint').textContent = \`\u5C06\u6CE8\u5165 \${p.rules?.length ?? 0} \u6761\u94C1\u5F8B\u4E0E\u4EA4\u63A5\u683C\u5F0F\${p.tasks?.length ? \`\uFF0C\u542B \${p.tasks.length} \u4E2A\u6A21\u677F\u4EFB\u52A1\` : '\uFF08\u65E0\u6A21\u677F\u4EFB\u52A1\uFF0C\u9700\u624B\u586B\uFF09'}\${auto}\`;
}
$('f-auto-review').addEventListener('change', updatePlanHint);

/** \u5957\u7528\u6A21\u677F\uFF1A\u53EA\u586B\u539F\u59CB\u6A21\u677F\uFF0C\u4E0D\u586B\u5C55\u5F00\u540E\u7684 brief \u2014\u2014 \u5C55\u5F00\u7531\u670D\u52A1\u7AEF\u505A\uFF0C\u907F\u514D\u94C1\u5F8B\u6CE8\u5165\u4E24\u904D\u3002 */
function applyPlanTemplate() {
  const p = presetsData.plans.find((x) => x.id === $('f-plan').value);
  if (!p) { toast('\u5148\u9009\u4E00\u4E2A\u65B9\u6848', true); return; }
  if (!$('f-objective').value.trim() && p.objective) $('f-objective').value = p.objective;
  if (p.tasks?.length) {
    formTasks = p.tasks.map((t) => ({
      title: t.title ?? '', brief: t.brief ?? '',
      caps: (t.caps ?? []).join(', '), permission: t.permission ?? 'write',
      role: ROLES.includes(t.role) ? t.role : 'execute',
      output: t.output ?? '', minBytes: String(t.minBytes ?? 1),
      mustContain: (t.mustContain ?? []).join(', '),
      workspace: t.workspace ?? '', allowed: (t.allowedPaths ?? []).join(', '),
    }));
    renderFormRows();
    toast(\`\u5DF2\u5957\u7528\u300C\${p.name}\u300D\u7684 \${p.tasks.length} \u4E2A\u6A21\u677F\u4EFB\u52A1\`);
  } else {
    toast(\`\u300C\${p.name}\u300D\u6CA1\u6709\u6A21\u677F\u4EFB\u52A1\uFF0C\u8BF7\u624B\u586B\u4EFB\u52A1\uFF1B\u94C1\u5F8B\u4E0E\u4EA4\u63A5\u4F1A\u5728\u6D3E\u5355\u65F6\u81EA\u52A8\u6CE8\u5165\`);
  }
}

async function saveTeam() {
  const members = [];
  $('team-members').querySelectorAll('.prow').forEach((row) => {
    const on = row.querySelector('[data-tk="enabled"]').checked;
    if (!on) return;
    members.push({ driverId: row.dataset.driver, model: row.querySelector('[data-tk="model"]').value.trim() });
  });
  const payload = { id: teamDraft.id, name: $('team-name').value.trim(), members };
  try {
    const r = await api('/api/teams', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    presetError('');
    toast(\`\u56E2\u961F\u300C\${r.team.name}\u300D\u5DF2\u4FDD\u5B58\`);
    teamDraft = structuredClone(r.team);
    await loadPresets();
  } catch (e) { presetError(e.message); toast(e.message, true); }
}

function collectPlanDraft() {
  const roles = {};
  $('plan-roles').querySelectorAll('.prow.role').forEach((row) => {
    roles[row.dataset.role] = {
      driverId: row.querySelector('[data-rk="driverId"]').value || null,
      model: row.querySelector('[data-rk="model"]').value.trim(),
    };
  });
  const lines = (v) => v.split('\\n').map((s) => s.trim()).filter(Boolean);
  return {
    ...planDraft,
    name: $('plan-name').value.trim(),
    objective: $('plan-objective').value.trim(),
    teamId: $('plan-team').value || null,
    allowFallbackReview: $('plan-fallback').checked,
    roles,
    rules: lines($('plan-rules').value),
    handoff: { execute: lines($('plan-handoff-e').value), review: lines($('plan-handoff-r').value) },
    tasks: planDraft.tasks ?? [],
  };
}

async function savePlan() {
  const payload = collectPlanDraft();
  try {
    const r = await api('/api/plans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    presetError('');
    toast(\`\u65B9\u6848\u300C\${r.plan.name}\u300D\u5DF2\u4FDD\u5B58\`);
    planDraft = structuredClone(r.plan);
    await loadPresets();
  } catch (e) { presetError(e.message); toast(e.message, true); }
}

$('presets-sec').addEventListener('input', (ev) => {
  const el = ev.target;
  // \u6240\u6709\u53EF\u7F16\u8F91\u5B57\u6BB5\u90FD\u5FC5\u987B\u5373\u65F6\u5199\u56DE draft\u3002
  // \u4E0D\u5199\u56DE\u4F1A\u771F\u4E22\u6570\u636E\uFF1A\u5207\u300C\u7ED1\u5B9A\u56E2\u961F\u300D\u7B49\u64CD\u4F5C\u4F1A\u89E6\u53D1 renderPresets \u91CD\u7ED8\uFF0C
  // \u91CD\u7ED8\u662F\u4ECE draft \u53D6\u503C\u7684\uFF0C\u53EA\u5728\u4FDD\u5B58\u65F6\u8BFB DOM \u7B49\u4E8E\u628A\u4E2D\u9014\u8F93\u5165\u5168\u62B9\u6389\uFF08\u771F\u673A\u5B9E\u6D4B lost=true\uFF09\u3002
  const lines = (v) => v.split('\\n').map((s) => s.trim()).filter(Boolean);
  if (el.id === 'team-name') { teamDraft.name = el.value; return; }
  if (el.id === 'plan-name') { planDraft.name = el.value; return; }
  if (el.id === 'plan-objective') { planDraft.objective = el.value; return; }
  if (el.id === 'plan-rules') { planDraft.rules = lines(el.value); return; }
  if (el.id === 'plan-handoff-e') { planDraft.handoff.execute = lines(el.value); return; }
  if (el.id === 'plan-handoff-r') { planDraft.handoff.review = lines(el.value); return; }
  const rRow = el.closest('.prow.role');
  if (rRow && el.dataset.rk === 'model') {
    const k = rRow.dataset.role;
    planDraft.roles[k] = { ...(planDraft.roles[k] ?? {}), model: el.value };
    return;
  }
  const tRow = el.closest('.prow[data-driver]');
  if (tRow && el.dataset.tk === 'model') {
    const id = tRow.dataset.driver;
    const m = teamDraft.members.find((x) => x.driverId === id);
    if (m) m.model = el.value;
    return;
  }
  const pTask = el.closest('.ftask[data-pidx]');
  // \u4E0B\u62C9\u6846\u5728\u90E8\u5206\u6D4F\u89C8\u5668\u91CC\u53EA\u89E6\u53D1 change\u3001\u4E0D\u89E6\u53D1 input\uFF1A\u4E24\u5904\u90FD\u5199\u56DE\uFF0C\u91CD\u590D\u5199\u5165\u540C\u4E00\u4E2A\u503C\u6CA1\u6709\u526F\u4F5C\u7528
  if (pTask && el.dataset.pk) {
    const t = planDraft.tasks[Number(pTask.dataset.pidx)];
    const k = el.dataset.pk;
    if (!t) return;
    if (k === 'caps' || k === 'mustContain' || k === 'allowedPaths') t[k] = el.value.split(',').map((s) => s.trim()).filter(Boolean);
    else if (k === 'minBytes') t[k] = Number(el.value) || 1;
    else if (k === 'role') t[k] = ROLES.includes(el.value) ? el.value : 'execute';
    else t[k] = el.value;
  }
});

$('presets-sec').addEventListener('change', (ev) => {
  const el = ev.target;
  const pTaskSel = el.closest('.ftask[data-pidx]');
  if (pTaskSel && el.dataset.pk) {
    const t = planDraft.tasks[Number(pTaskSel.dataset.pidx)];
    if (t && el.dataset.pk === 'role') { t.role = ROLES.includes(el.value) ? el.value : 'execute'; return; }
  }
  if (el.id === 'team-pick') {
    const t = presetsData.teams.find((x) => x.id === el.value);
    teamDraft = t ? structuredClone(t) : newTeamDraft();
    renderPresets();
    return;
  }
  if (el.id === 'plan-pick') {
    const p = presetsData.plans.find((x) => x.id === el.value);
    planDraft = p ? structuredClone(p) : newPlanDraft();
    $('plan-preview-out').innerHTML = '';
    presetError('');
    renderPresets();
    loadGates(planDraft.id).catch(() => {});
    return;
  }
  if (el.id === 'plan-team') { planDraft.teamId = el.value || null; renderPresets(); return; }
  if (el.id === 'plan-fallback') { planDraft.allowFallbackReview = el.checked; return; }
  const tRow = el.closest('.prow[data-driver]');
  if (tRow && el.dataset.tk === 'enabled') {
    const id = tRow.dataset.driver;
    if (el.checked) {
      if (!teamDraft.members.some((x) => x.driverId === id)) teamDraft.members.push({ driverId: id, model: '' });
    } else {
      teamDraft.members = teamDraft.members.filter((x) => x.driverId !== id);
    }
    return;
  }
  const rRow = el.closest('.prow.role');
  if (rRow && el.dataset.rk === 'driverId') {
    planDraft.roles[rRow.dataset.role] = { ...(planDraft.roles[rRow.dataset.role] ?? {}), driverId: el.value || null };
  }
});

$('presets-sec').addEventListener('click', async (ev) => {
  // \u5C31\u7EEA\u95E8\u69DB\u7684\u6309\u94AE\u4E0D\u8D70 data-pact\uFF1A\u786E\u8BA4\u4E0D\u662F\u4FEE\u6539\u65B9\u6848\uFF0C\u5185\u7F6E\u53EA\u8BFB\u65B9\u6848\u4E5F\u80FD\u786E\u8BA4
  const gBtn = ev.target.closest('button[data-gact]');
  if (gBtn) {
    const gateId = gBtn.closest('.prow.gate')?.dataset.gid;
    const act = gBtn.dataset.gact;
    if (act === 'recheck') { await loadGates(planDraft.id); return; }
    if (!gateId || !planDraft?.id) return;
    let by = operatorName();
    if (act === 'confirm') {
      const entered = window.prompt('\u786E\u8BA4\u4EBA\u7F72\u540D\uFF08\u4F1A\u8BB0\u4E0B\u540D\u5B57\u548C\u65F6\u95F4\uFF09', by);
      if (entered === null) return; // \u70B9\u4E86\u53D6\u6D88\uFF1A\u4E0D\u8BB0\u5F55
      by = entered;
      try { localStorage.setItem('collab-operator', by); } catch { /* \u5B58\u4E0D\u4E86\u5C31\u53EA\u5728\u672C\u6B21\u751F\u6548 */ }
    }
    gBtn.disabled = true;
    try {
      if (act === 'confirm') {
        await api('/api/gates/confirm', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ planId: planDraft.id, gateId, by }),
        });
        toast('\u5DF2\u8BB0\u5F55\u786E\u8BA4');
      } else {
        await api(\`/api/gates/confirm?planId=\${encodeURIComponent(planDraft.id)}&gateId=\${encodeURIComponent(gateId)}\`, { method: 'DELETE' });
        toast('\u5DF2\u53D6\u6D88\u786E\u8BA4');
      }
    } catch (e) {
      toast(e.message, true);
      gBtn.disabled = false;
      return;
    }
    await loadGates(planDraft.id);
    return;
  }
  const btn = ev.target.closest('button[data-pact]');
  if (!btn) return;
  const act = btn.dataset.pact;
  if (act === 'team-new') { teamDraft = newTeamDraft(); renderPresets(); return; }
  if (act === 'team-save') { await saveTeam(); return; }
  if (act === 'team-del') {
    try {
      await api('/api/teams?id=' + encodeURIComponent(teamDraft.id), { method: 'DELETE' });
      toast('\u56E2\u961F\u5DF2\u5220\u9664'); teamDraft = null; await loadPresets();
    } catch (e) { presetError(e.message); toast(e.message, true); }
    return;
  }
  if (act === 'plan-new') { planDraft = newPlanDraft(); presetError(''); renderPresets(); return; }
  if (act === 'plan-save') { await savePlan(); return; }
  if (act === 'plan-del') {
    try {
      await api('/api/plans?id=' + encodeURIComponent(planDraft.id), { method: 'DELETE' });
      toast('\u65B9\u6848\u5DF2\u5220\u9664'); planDraft = null; await loadPresets();
    } catch (e) { presetError(e.message); toast(e.message, true); }
    return;
  }
  if (act === 'plan-clone') {
    const id = uid('plan');
    try {
      const r = await api('/api/plans/clone', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ srcId: planDraft.id, id, name: \`\${planDraft.name}\uFF08\u526F\u672C\uFF09\` }),
      });
      toast('\u5DF2\u590D\u5236\u4E3A\u81EA\u5B9A\u4E49\u65B9\u6848\uFF0C\u53EF\u4EE5\u6539\u4E86');
      planDraft = structuredClone(r.plan);
      await loadPresets();
    } catch (e) { presetError(e.message); toast(e.message, true); }
    return;
  }
  if (act === 'plan-add-task') {
    planDraft.tasks = planDraft.tasks ?? [];
    planDraft.tasks.push({ title: '', brief: '', caps: ['file-write'], permission: 'write', role: 'execute', output: '', minBytes: 1, mustContain: [], workspace: '', allowedPaths: [] });
    renderPlanTasks();
    return;
  }
  if (act === 'plan-del-task') {
    const row = btn.closest('.ftask[data-pidx]');
    planDraft.tasks.splice(Number(row.dataset.pidx), 1);
    renderPlanTasks();
    return;
  }
  if (act === 'plan-preview') {
    try {
      const d = await api('/api/plan-preview?id=' + encodeURIComponent(planDraft.id));
      // \u9884\u89C8\u54CD\u5E94\u91CC\u5E26\u7740\u95E8\u69DB\u72B6\u6001\uFF0C\u987A\u624B\u5237\u65B0\uFF0C\u7701\u4E00\u6B21\u8BF7\u6C42
      gateCache[planDraft.id] = d.gates ?? [];
      renderGates();
      $('plan-preview-out').innerHTML = \`<div class="pbox" style="margin-top:10px">
        <h4>\u4E0B\u53D1\u9884\u89C8\uFF08\${d.tasks.length} \u4E2A\u4EFB\u52A1\uFF0C\u4E0D\u4F1A\u5EFA\u4F1A\u8BDD\uFF09\${d.sample ? ' \xB7 \u8BE5\u65B9\u6848\u65E0\u6A21\u677F\u4EFB\u52A1\uFF0C\u4E0B\u9762\u7528\u793A\u4F8B\u4EFB\u52A1\u6F14\u793A\u6CE8\u5165\u5185\u5BB9' : ''}</h4>
        <pre class="art">\${esc(d.tasks[0]?.brief ?? '')}</pre></div>\`;
    } catch (e) { presetError(e.message); toast(e.message, true); }
  }
});

// ---------------------------------------------------------------- S1 SSE

function scheduleRefresh() {
  if (refreshScheduled) return;
  refreshScheduled = true;
  setTimeout(() => { refreshScheduled = false; refreshAll(); }, 250);
}

/** SSE \u8D26\u672C\u4E8B\u4EF6 \u2192 \u8FD0\u884C\u6001\u3002\u53EA\u6539\u72B6\u6001\uFF0C\u5237\u65B0\u7EDF\u4E00\u8D70 refreshAll\u3002 */
function putLive(sessionId, entry) {
  if (!sessionId || !entry?.taskId) return;
  const map = liveFor(sessionId);
  const step = entry.step;
  const prev = map.get(entry.taskId) ?? {};
  if (step === 'task.assigned') map.set(entry.taskId, { ...prev, phase: 'running', driverId: entry.driver });
  else if (step === 'task.tick') map.set(entry.taskId, { ...prev, phase: entry.status === 'done' ? 'verifying' : 'running' });
  else if (step === 'task.verified') map.set(entry.taskId, { ...prev, phase: entry.ok ? 'accepted' : 'rejected' });
  else if (step === 'task.pending') map.set(entry.taskId, { ...prev, phase: 'approval' });
  else if (step === 'task.failed') map.set(entry.taskId, { ...prev, phase: 'failed' });
  else if (step === 'task.rejected') map.set(entry.taskId, { ...prev, phase: 'aborted' });
  // \u4F1A\u8BDD\u7EA7\u8FD0\u884C\u6001\u53EA\u7559\u6700\u8FD1 20 \u573A\uFF0C\u907F\u514D\u957F\u5F00\u9875\u9762\u65E0\u9650\u6DA8
  if (liveBySession.size > 20) liveBySession.delete(liveBySession.keys().next().value);
}

function connectSSE() {
  if (es) return;
  try {
    es = new EventSource('/api/stream');
  } catch {
    connMode = 'poll';
    renderConn();
    return;
  }
  es.onopen = () => { connMode = 'sse'; renderConn(); };
  es.addEventListener('ledger.append', (e) => {
    try { const d = JSON.parse(e.data); putLive(d.sessionId, d.entry); } catch { /* \u574F\u5E27\u5FFD\u7565 */ }
    scheduleRefresh();
  });
  es.addEventListener('job.phase', (e) => {
    try {
      const d = JSON.parse(e.data);
      if (d.lock) { lockInfo = d.lock; renderBanner(); }
      if (d.phase === 'warning') toast(\`\u544A\u8B66\uFF1A\${d.reason}\uFF08\${d.driverId}\uFF09\`, true);
    } catch { /* \u574F\u5E27\u5FFD\u7565 */ }
    scheduleRefresh();
  });
  es.addEventListener('session.updated', () => scheduleRefresh());
  es.addEventListener('agentTasks.updated', () => { loadAgentTasks(); });
  // \u624B\u52A8\u7194\u65AD\u3001\u95E8\u69DB\u786E\u8BA4\u4E4B\u540E\u670D\u52A1\u7AEF\u4F1A\u53D1\u8FD9\u4E24\u79CD\u4E8B\u4EF6\uFF0C\u8FD9\u91CC\u53EA\u5237\u65B0\u5BF9\u5E94\u7684\u533A\u5757
  es.addEventListener('drivers.changed', () => { loadDrivers().catch(() => {}); });
  es.addEventListener('presets.changed', () => { loadGates(planDraft?.id).catch(() => {}); });
  es.onerror = () => {
    // SSE \u4E0D\u53EF\u7528 \u2192 \u9000\u56DE 5s \u8F6E\u8BE2\uFF08\u73B0\u6709\u903B\u8F91\u4FDD\u7559\uFF09\uFF0C15s \u540E\u5C1D\u8BD5\u91CD\u8FDE
    es.close();
    es = null;
    connMode = 'poll';
    renderConn();
    clearTimeout(esRetry);
    esRetry = setTimeout(connectSSE, 15000);
  };
}

// ---------------------------------------------------------------- \u542F\u52A8

let driversData = [];

async function loadDrivers() {
  try {
    const { drivers } = await api('/api/drivers');
    driversData = drivers ?? [];
    // \u7194\u65AD\u7684\u6210\u5458\u7528\u9EC4\u8272\u6807\u51FA\uFF0C\u5E76\u628A\u539F\u56E0\u548C\u6062\u590D\u65F6\u95F4\u653E\u8FDB\u60AC\u505C\u63D0\u793A
    $('drivers').innerHTML = driversData.map((d) => {
      const c = d.circuit ?? { tripped: false };
      const cls = c.tripped ? 'warn' : (d.ok ? 'ok' : 'bad');
      const tip = c.tripped ? \`\u5DF2\u7194\u65AD\uFF1A\${c.reason}\uFF0C\${fmtTime(c.expiresAt)} \u6062\u590D\` : \`\${d.ok ? '\u53EF\u7528' : '\u4E0D\u53EF\u7528'} \${d.detail || ''}\`;
      return \`<span class="\${c.tripped ? 'tripped' : ''}" title="\${esc(tip)}"><span class="dot \${cls}"></span>\${esc(d.id)}\${c.tripped ? '\uFF08\u7194\u65AD\uFF09' : ''}</span>\`;
    }).join('&nbsp;&nbsp;');
    $('drivers').title = driversData.map((d) => \`\${d.id}(\${d.kind}) \${d.ok ? '\u53EF\u7528' : '\u4E0D\u53EF\u7528'} \${d.detail || ''}\`).join('\\n');
    if (!driversData.length) $('drivers').textContent = '\u672A\u914D\u7F6E\u6210\u5458';
    renderMembers();
  } catch { /* \u9A71\u52A8\u63A2\u6D3B\u5931\u8D25\u4E0D\u5F71\u54CD\u4E3B\u6D41\u7A0B */ }
}

function renderMembers() {
  const el = $('members-body');
  if (!el) return;
  if (!driversData.length) { el.innerHTML = '<div class="empty">\u6CA1\u6709\u914D\u7F6E\u6210\u5458</div>'; return; }
  // \u53F3\u680F 360px\uFF1A\u5361\u7247\u5F62\u6001\uFF0C\u4E00\u884C\u8BFB id/\u7C7B\u578B/cost\uFF0C\u7B2C\u4E8C\u884C detail\uFF0C\u7B2C\u4E09\u884C\u7194\u65AD\u4E0E\u64CD\u4F5C
  el.innerHTML = driversData.map((d) => {
    const c = d.circuit ?? { tripped: false };
    const state = c.tripped
      ? \`<span class="pill warn">\${c.manual ? '\u624B\u52A8\u7194\u65AD' : '\u5DF2\u7194\u65AD'}</span>
         <span class="fp">\${esc(c.reason || '')}\${c.expiresAt ? \` \xB7 \${fmtTime(c.expiresAt)} \u6062\u590D\` : ''}</span>\`
      : '<span class="fp">\u672A\u7194\u65AD</span>';
    return \`<div class="mcard" data-driver="\${esc(d.id)}">
      <div class="m1">
        <span class="dot \${d.ok ? 'ok' : 'bad'}"></span>
        <b class="mono">\${esc(d.id)}</b>
        <span class="pill">\${esc(d.kind)}</span>
        <span class="fp">cost \${esc(d.cost ?? '\u2014')}</span>
      </div>
      \${d.detail ? \`<div class="m2" title="\${esc(d.detail)}">\${esc(d.detail)}</div>\` : ''}
      <div class="m3">\${state}<span style="flex:1"></span>\${c.tripped
        ? '<button class="ghost" data-mact="reset">\u89E3\u9664</button>'
        : '<button class="ghost" data-mact="trip">\u7194\u65AD</button>'}</div>
    </div>\`;
  }).join('');
}

/** \u64CD\u4F5C\u4EBA\u7F72\u540D\uFF1A\u95E8\u69DB\u786E\u8BA4\u548C\u624B\u52A8\u7194\u65AD\u90FD\u8BB0\u8FD9\u4E2A\u540D\u5B57\u3002\u53EA\u5B58\u5728\u672C\u673A\u6D4F\u89C8\u5668\u91CC\u3002 */
function operatorName() {
  try { return localStorage.getItem('collab-operator') || ''; } catch { return ''; }
}

$('members-sec').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-mact]');
  if (!btn) return;
  const driverId = btn.closest('[data-driver]')?.dataset.driver;
  const act = btn.dataset.mact;
  let reason = null;
  if (act === 'trip') {
    reason = window.prompt(\`\u7194\u65AD \${driverId} \u7684\u539F\u56E0\uFF08\u4F1A\u663E\u793A\u5728\u6210\u5458\u72B6\u6001\u91CC\uFF0C\u522B\u4EBA\u80FD\u770B\u5230\u4E3A\u4EC0\u4E48\uFF09\`, '');
    if (reason === null) return;
  }
  btn.disabled = true;
  try {
    await api('/api/drivers/circuit', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ driverId, action: act, reason, by: operatorName() }),
    });
    toast(act === 'trip' ? \`\u5DF2\u7194\u65AD \${driverId}\uFF1A\u51B7\u5374\u671F\u5185\u4E0D\u4F1A\u6D3E\u5355\u7ED9\u5B83\` : \`\u5DF2\u89E3\u9664 \${driverId} \u7684\u7194\u65AD\`);
  } catch (e) {
    toast(e.message, true);
    btn.disabled = false;
    return;
  }
  await loadDrivers();
});

async function refreshAll() {
  try {
    await Promise.all([loadApprovals(), loadSessions(), loadDrivers(), loadLock(), loadAgentTasks()]);
    if (current) await loadDetail();
    else detailData = null;
    renderBoard();
    renderBanner();
    renderConn();
    $('job-count').textContent = (detailData?.tasks ?? []).length;
    $('root-label').textContent = '\u5DF2\u8FDE\u63A5';
    if (connMode === 'offline') { connMode = es ? 'sse' : 'poll'; renderConn(); }
  } catch (e) {
    connMode = 'offline';
    renderConn();
    $('root-label').textContent = '\u8FDE\u63A5\u5931\u8D25\uFF1A' + e.message;
    toast(e.message, true);
  }
}

$('refresh').addEventListener('click', refreshAll);

// \u901A\u77E5\u91CC\u7684\u6DF1\u94FE\u5F62\u5982 /#session=<id>\uFF1A\u8FDB\u6765\u76F4\u63A5\u5B9A\u4F4D\u5230\u8BE5\u4F1A\u8BDD\uFF0C\u7701\u4E00\u6B21\u70B9\u51FB
function applyHash() {
  const m = location.hash.match(/session=([0-9A-Za-z_-]+)/);
  if (!m) return false;
  current = m[1];
  refreshAll();
  return true;
}
window.addEventListener('hashchange', applyHash);

refreshAll().then(() => { applyHash(); connectSSE(); loadPresets(); });
// 5s \u8F6E\u8BE2\u515C\u5E95\uFF1ASSE \u5728\u7EBF\u65F6\u53EA\u8865\u63A2\u6D3B/\u9501\uFF08\u4E8B\u4EF6\u5DF2\u9A71\u52A8\u5237\u65B0\uFF09\uFF0CSSE \u6389\u4E86\u5168\u91CF\u8F6E\u8BE2\u3002
timer = setInterval(() => {
  if (busy || document.visibilityState !== 'visible') return;
  if (connMode === 'sse') { loadDrivers().catch(() => {}); loadLock().then(renderBanner).catch(() => {}); loadAgentTasks().catch(() => {}); }
  else refreshAll();
}, 5000);
</script>
</body>
</html>` };
await init_cli().then(() => cli_exports);
