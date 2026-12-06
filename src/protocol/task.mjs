/**
 * 任务协议 —— 派单的唯一合法形状。
 *
 * 设计要点：任务必须自带「可机器校验的产物约定」（outputPath + acceptance）。
 * 没有产物约定的任务不允许派单——这是 P0 验证出的核心教训：
 * 只回一句「我做好了」等于没做，必须有落盘文件供验收器核对。
 */
import { isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';

/** 权限级别，数值越大越危险；irreversible 强制人工批准。 */
export const PERMISSION_LEVELS = { read: 0, write: 1, irreversible: 2 };

/** 任务状态机。 */
export const TASK_STATUS = {
  PENDING: 'pending',
  ASSIGNED: 'assigned',
  RUNNING: 'running',
  DONE: 'done',
  FAILED: 'failed',
  ABORTED: 'aborted',
  REJECTED: 'rejected', // 验收不通过
  BLOCKED: 'blocked',   // 成员主动声明卡住（产物含 BLOCKED:），不是失败、不触发额度熔断
};

export class TaskProtocolError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'TaskProtocolError';
    this.field = field;
  }
}

/**
 * 校验并规范化一个任务。
 * @param {object} input 原始任务描述
 * @param {{workspaceRoot?: string, strictAbsolute?: boolean}} [opts]
 * @returns {object} 规范化后的任务
 */
export function normalizeTask(input, opts = {}) {
  const { workspaceRoot, strictAbsolute = true } = opts;
  if (!input || typeof input !== 'object') {
    throw new TaskProtocolError('任务必须是对象', 'root');
  }
  const title = String(input.title ?? '').trim();
  if (!title) throw new TaskProtocolError('任务缺少 title', 'title');

  const brief = String(input.brief ?? input.prompt ?? '').trim();
  if (!brief) throw new TaskProtocolError('任务缺少 brief（下发给执行成员的指令）', 'brief');

  const outputPath = String(input.outputPath ?? '').trim();
  if (!outputPath) {
    throw new TaskProtocolError('任务缺少 outputPath（否则无法机器校验产物）', 'outputPath');
  }
  if (strictAbsolute && !isAbsolute(outputPath)) {
    throw new TaskProtocolError(`outputPath 必须是绝对路径：${outputPath}`, 'outputPath');
  }
  if (workspaceRoot && !isInside(outputPath, workspaceRoot)) {
    throw new TaskProtocolError(
      `outputPath 越界：${outputPath} 不在工作目录 ${workspaceRoot} 内（权限最小化约束）`,
      'outputPath',
    );
  }

  const permissionNeeded = String(input.permissionNeeded ?? 'write');
  if (!(permissionNeeded in PERMISSION_LEVELS)) {
    throw new TaskProtocolError(`未知权限级别：${permissionNeeded}`, 'permissionNeeded');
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
    deadlineMs: Number.isFinite(input.deadlineMs) ? input.deadlineMs : 10 * 60 * 1000,
    status: input.status ?? TASK_STATUS.PENDING,
    meta: input.meta && typeof input.meta === 'object' ? input.meta : {},
    // 任务动态用：要改的项目目录与允许改动的路径。不填时只记录会话目录里的产物。
    // 这里是按清单返回字段的，新增字段必须显式写在这里，漏了不会报错，只会悄悄丢掉。
    workspace: normalizeWorkspace(input.workspace),
    allowedPaths: normalizeAllowedPaths(input.allowedPaths),
    // 由哪个位置做（例如 execute / review）：可选。有哪些位置、每个位置是哪个成员，由方案决定。
    role: normalizeRole(input.role),
  };
}

/**
 * 由哪个位置做：可选；填了必须是小写标识（字母、数字、短横线，最多 20 个字符）。
 * 这里不限制具体有哪几个位置，位置清单归方案管；写错格式在这里就拒绝。
 */
function normalizeRole(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw new TaskProtocolError('role 必须是字符串（由哪个位置做，例如 execute / review）', 'role');
  const value = raw.trim();
  if (!value) return null;
  if (!/^[a-z][a-z0-9-]{0,19}$/.test(value)) {
    throw new TaskProtocolError(`role 只能是小写字母开头的标识（字母、数字、短横线，最多 20 个字符）：${value}`, 'role');
  }
  return value;
}

/** 改动目录：可选；填了必须是绝对路径。返回 null 表示没填。 */
function normalizeWorkspace(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw new TaskProtocolError('workspace 必须是字符串（改动的项目目录）', 'workspace');
  const value = raw.trim();
  if (!value) return null;
  if (value.includes('\0') || !isAbsolute(value)) {
    throw new TaskProtocolError(`workspace 必须是绝对路径：${value}`, 'workspace');
  }
  return normalizePath(value);
}

/**
 * 允许改动的路径：可选；相对 workspace，可以填目录或文件。
 * 绝对路径和带 .. 的都拒绝，否则「允许范围」会变成一句空话。
 */
function normalizeAllowedPaths(raw) {
  if (raw === undefined || raw === null || raw === '') return [];
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length > 40) throw new TaskProtocolError('allowedPaths 最多 40 项', 'allowedPaths');
  const out = [];
  for (const item of list) {
    if (typeof item !== 'string') throw new TaskProtocolError('allowedPaths 每一项都必须是字符串', 'allowedPaths');
    const value = item.trim();
    if (!value) continue;
    const posix = normalizePath(value.replace(/\\/g, '/'));
    if (value.includes('\0') || isAbsolute(value) || /^[A-Za-z]:/.test(value) || posix.split('/').includes('..')) {
      throw new TaskProtocolError(`allowedPaths 必须是相对改动目录的路径，不能是绝对路径，也不能带 ..：${value}`, 'allowedPaths');
    }
    if (!out.includes(posix)) out.push(posix);
  }
  return out;
}

/**
 * 归一化能力需求：['file-write'] 或 [{id, weight, minLevel}]。
 * weight 用于加权匹配度，minLevel 是硬门槛（低于它直接淘汰）。
 * 老写法（纯字符串数组）等价于 weight=1 / minLevel=0，行为与 P1 一致。
 */
export function normalizeRequirements(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const out = [];
  for (const item of list) {
    if (typeof item === 'string') {
      if (item) out.push({ id: item, weight: 1, minLevel: 0 });
      continue;
    }
    if (item && typeof item === 'object' && item.id) {
      const weight = Number(item.weight);
      const minLevel = Number(item.minLevel);
      out.push({
        id: String(item.id),
        weight: Number.isFinite(weight) && weight > 0 ? weight : 1,
        minLevel: Number.isFinite(minLevel) ? Math.min(1, Math.max(0, minLevel)) : 0,
      });
    }
  }
  return out;
}

function normalizeAcceptance(raw) {  const a = raw && typeof raw === 'object' ? raw : {};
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
    encoding: a.encoding ?? 'utf8',
  };
}

function asStringArray(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return [String(v)];
  return v.map(String).filter((s) => s.length > 0);
}

function normalizePath(p) {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** 判断 child 是否位于 root 内（防路径穿越）。 */
export function isInside(child, root) {
  const c = normalizePath(child).toLowerCase();
  const r = normalizePath(root).toLowerCase();
  return c === r || c.startsWith(r.endsWith('/') ? r : r + '/');
}

/** 任务是否可安全自动执行（不可逆动作需人工批准）。 */
export function needsHumanApproval(task) {
  return PERMISSION_LEVELS[task.permissionNeeded] >= PERMISSION_LEVELS.irreversible;
}
