import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REGISTRY = path.join(TOOL_DIR, "tasks-registry.json");

const MIN_USER_TURNS = 2;
const MIN_ASSISTANT_TURNS = 15;
const HANDOFF_WARN_TURNS = 74;
const HANDOFF_HARD_TURNS = 78;
const DUP_THRESHOLD = 0.55;
const WINDOWS_RETRY_ERRORS = new Set(["EACCES", "EBUSY", "EPERM"]);
const WAIT = new Int32Array(new SharedArrayBuffer(4));

class QualityError extends Error {}

function bigrams(text) {
  const clean = String(text || "")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
  const set = new Set();
  if (clean.length < 2) {
    if (clean) set.add(clean);
    return set;
  }
  for (let i = 0; i < clean.length - 1; i += 1) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

export function similarity(a, b) {
  const sa = bigrams(a);
  const sb = bigrams(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const g of sa) {
    if (sb.has(g)) inter += 1;
  }
  return inter / (sa.size + sb.size - inter);
}

function loadRegistry(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw new QualityError("无法读取任务登记表");
  }
  let items;
  try {
    items = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new QualityError("任务登记表不是有效的 JSON");
  }
  if (!Array.isArray(items) || !items.every(item => typeof item?.desc === "string")) {
    throw new QualityError("任务登记表必须是带有任务简介的记录数组");
  }
  return items;
}

function retry(action, retryable) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return action();
    } catch (error) {
      if (attempt >= 7 || !retryable(error)) throw error;
      Atomics.wait(WAIT, 0, 0, 20 * (attempt + 1));
    }
  }
}

function windowsRetry(error) {
  return process.platform === "win32" && WINDOWS_RETRY_ERRORS.has(error.code);
}

function removeTemporary(file) {
  try {
    retry(() => fs.unlinkSync(file), windowsRetry);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function saveRegistry(filePath, items) {
  const temporary = path.join(path.dirname(filePath), `.registry-${randomUUID()}.tmp`);
  const fd = fs.openSync(temporary, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, `${JSON.stringify(items, null, 2)}\n`, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    retry(() => fs.renameSync(temporary, filePath), windowsRetry);
  } catch (error) {
    removeTemporary(temporary);
    throw error;
  }
}

function withRegistryLock(filePath, action) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const lock = `${filePath}.lock`;
  let fd;
  try {
    fd = retry(() => fs.openSync(lock, "wx", 0o600), error => error.code === "EEXIST" || windowsRetry(error));
  } catch (error) {
    if (error.code === "EEXIST") throw new QualityError("任务登记表正被写入，或仍有登记锁");
    throw error;
  }
  try {
    return action();
  } finally {
    try {
      fs.closeSync(fd);
    } finally {
      removeTemporary(lock);
    }
  }
}

function validatedCount(value, flag) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new QualityError(`${flag} 必须是非负安全整数`);
  }
  return value;
}

function validatedThreshold(value) {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new QualityError("--threshold 必须是 0 到 1 之间的数字（含边界）");
  }
  return value;
}

function assistantCheck(value) {
  const base = { id: "assistant-turns", value };
  const label = `助手/工具轮次: ${value}`;
  if (value < MIN_ASSISTANT_TURNS) {
    return { ...base, status: "fail", message: `${label}（至少需要 ${MIN_ASSISTANT_TURNS} 轮，请在原会话继续补齐）` };
  }
  if (value >= HANDOFF_HARD_TURNS) {
    const status = value > HANDOFF_HARD_TURNS ? "fail" : "warn";
    return { ...base, status, message: `${label}（上限 ${HANDOFF_HARD_TURNS} 轮，请立即写入项目根目录 HANDOFF.md 后开新会话！）` };
  }
  if (value >= HANDOFF_WARN_TURNS) {
    return { ...base, status: "warn", message: `${label}（接近上限，请准备写入 HANDOFF.md）` };
  }
  return { ...base, status: "ok", message: `${label}（处于 ${MIN_ASSISTANT_TURNS}~${HANDOFF_HARD_TURNS} 健康区间）` };
}

function checkDuplicate(task, registry, record, threshold) {
  const base = { id: "deduplication", threshold };
  if (!task) return { ...base, status: "skip", message: "任务去重检查: 未传入 --task" };

  const inspect = () => {
    const items = loadRegistry(registry);
    let closest = null;
    let score = 0;
    for (const item of items) {
      const candidate = similarity(task, item.desc);
      if (!closest || candidate > score) {
        closest = item;
        score = candidate;
      }
    }
    const percent = `${(score * 100).toFixed(0)}%`;
    if (closest && score >= threshold) {
      return {
        ...base, status: "warn", score, recorded: false,
        message: `任务去重风险: 与历史任务相似度 ${percent} -> ${JSON.stringify(closest.desc.slice(0, 60))}`,
      };
    }
    if (record) {
      items.push({ createdAt: new Date().toISOString(), desc: task });
      saveRegistry(registry, items);
    }
    return {
      ...base, status: "ok", score, recorded: record,
      message: `任务去重检查: 通过（最高相似度 ${percent}）`,
    };
  };
  return record ? withRegistryLock(registry, inspect) : inspect();
}

function evaluate({ userTurns, assistantTurns, toolCalls, taskDesc = "", registryPath = DEFAULT_REGISTRY, record = false, threshold = DUP_THRESHOLD }) {
  validatedCount(userTurns, "--user");
  validatedCount(assistantTurns, "--assistant");
  validatedCount(toolCalls, "--tools");
  validatedThreshold(threshold);

  const userPassed = userTurns >= MIN_USER_TURNS;
  const toolsPassed = toolCalls >= 1;
  const assistant = assistantCheck(assistantTurns);
  const dedup = checkDuplicate(taskDesc.trim(), registryPath, record, threshold);
  return {
    ok: userPassed && assistant.status !== "fail" && toolsPassed && dedup.status !== "warn",
    checks: [
      {
        id: "user-turns", status: userPassed ? "ok" : "fail", value: userTurns,
        message: `用户有效提问轮数: ${userTurns}${userPassed ? "" : `（至少需要 ${MIN_USER_TURNS} 轮）`}`,
      },
      assistant,
      {
        id: "tool-calls", status: toolsPassed ? "ok" : "fail", value: toolCalls,
        message: `工具调用次数: ${toolCalls}${toolsPassed ? "" : "（需有真实文件读写或命令执行）"}`,
      },
      dedup,
      { id: "reminder", status: "note", message: "请去 Pirten 后台点击「刷新」确认状态；严禁误点「撤回」（撤回直接计入未通过）。" },
    ],
  };
}

function formatCheck({ status, message }) {
  return `[${status.toUpperCase()}]${status === "ok" ? "   " : " "}${message}`;
}

export function evaluateChecklist(options) {
  const { ok, checks } = evaluate(options);
  return { ok, checks: checks.map(formatCheck) };
}

const VALUE_FLAGS = new Set(["--user", "--assistant", "--tools", "--task", "--registry", "--threshold"]);
const SWITCH_FLAGS = new Set(["--record", "--list", "--json"]);

function parseArgs(argv) {
  const opts = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (opts.has(flag)) throw new QualityError("不能重复传入同一个选项");
    if (SWITCH_FLAGS.has(flag)) {
      opts.set(flag, true);
    } else if (VALUE_FLAGS.has(flag)) {
      const value = argv[++i];
      if (value === undefined || value.startsWith("--") || (!value.trim() && flag !== "--task")) {
        throw new QualityError(`${flag} 需要一个值`);
      }
      opts.set(flag, value);
    } else {
      throw new QualityError("无法识别的选项或位置参数");
    }
  }
  if (opts.has("--list") && [...opts.keys()].some(flag => !["--list", "--registry", "--json"].includes(flag))) {
    throw new QualityError("--list 只能与 --registry、--json 一同使用");
  }
  return opts;
}

function countOption(opts, flag) {
  const value = opts.get(flag) ?? "0";
  return /^\d+$/.test(value) ? Number(value) : NaN;
}

function main(argv) {
  const opts = parseArgs(argv);
  const json = opts.has("--json");
  const registry = path.resolve(opts.get("--registry") ?? DEFAULT_REGISTRY);
  if (opts.has("--list")) {
    const tasks = loadRegistry(registry);
    if (json) console.log(JSON.stringify({ tasks }));
    else if (!tasks.length) console.log("暂无已登记任务");
    else for (const [index, task] of tasks.entries()) {
      const date = typeof task.createdAt === "string" ? `${JSON.stringify(task.createdAt)} ` : "";
      console.log(`${index + 1}. ${date}${JSON.stringify(task.desc)}`);
    }
    return 0;
  }

  const limit = opts.get("--threshold") ?? String(DUP_THRESHOLD);
  const result = evaluate({
    userTurns: countOption(opts, "--user"),
    assistantTurns: countOption(opts, "--assistant"),
    toolCalls: countOption(opts, "--tools"),
    taskDesc: opts.get("--task"),
    registryPath: registry,
    record: opts.has("--record"),
    threshold: /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(limit) ? Number(limit) : NaN,
  });
  if (json) console.log(JSON.stringify(result));
  else for (const check of result.checks) console.log(formatCheck(check));
  return result.ok ? 0 : 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  try {
    process.exitCode = main(argv);
  } catch (error) {
    const message = error instanceof QualityError ? error.message : "任务登记表操作失败";
    console.error(argv.includes("--json") ? JSON.stringify({ ok: false, error: message }) : `ERROR: ${message}`);
    process.exitCode = 1;
  }
}
