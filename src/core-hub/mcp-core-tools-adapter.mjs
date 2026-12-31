import { buildInvokeInputSchema, resolveInvokeArgs } from './invoke-args.mjs';

// 表中只有不可变的字符串值，冻结这一层即可。
export const ADAPTER_ERROR_CODES = Object.freeze({
  KILL_SWITCH: 'KILL_SWITCH',
  UNKNOWN_TOOL: 'UNKNOWN_TOOL',
  INVALID_ARGS: 'INVALID_ARGS',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  TIMEOUT: 'TIMEOUT',
  RATE_LIMITED: 'RATE_LIMITED',
  EXEC_ERROR: 'EXEC_ERROR',
});

const timedOut = Symbol('timedOut');
const WINDOW_MS = 60_000;

function tool(name, description, properties = {}, required = []) {
  return {
    name, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
  };
}

function isObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const identifier = /^\S+$/;

// 仅检查这四个元工具的字段；插件参数的内部结构由 hub 校验。
function inputError({ properties, required }, args) {
  if (!isObject(args)) return '参数必须是 JSON 对象。';
  for (const key of required) {
    if (!Object.hasOwn(args, key)) return `缺少参数 ${key}。`;
  }
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(properties, key)) return '包含未声明的参数。';
    const field = properties[key];
    const value = args[key];
    if (field.type === 'object' && !isObject(value)) return `参数 ${key} 必须是对象。`;
    if (Array.isArray(field.type)) {
      const okObj = field.type.includes('object') && isObject(value);
      const okArr = field.type.includes('array') && Array.isArray(value);
      if (!okObj && !okArr) return `参数 ${key} 必须是对象或数组。`;
    }
    if (field.type === 'string' && (typeof value !== 'string' || !identifier.test(value))) {
      return `参数 ${key} 必须是非空且不含空白的字符串。`;
    }
    if (field.enum && !field.enum.includes(value)) return `参数 ${key} 仅支持 ${field.enum.join('、')}。`;
  }
}

function error(text, code = ADAPTER_ERROR_CODES.EXEC_ERROR) {
  return { isError: true, code, content: [{ type: 'text', text }] };
}

function executionError(cause) {
  const denied = ADAPTER_ERROR_CODES.PERMISSION_DENIED;
  try {
    if (cause?.code === denied || cause?.error?.code === denied) {
      return error('权限不足，无法执行此操作。', denied);
    }
  } catch {
    // 插件抛出的对象可能带有会再次抛错的 getter。
  }
  return error('工具调用失败。');
}

function json(value) {
  if (value?.ok === false || value?.isError === true) return executionError(value);
  const text = JSON.stringify(value);
  if (text === undefined) return error('工具未返回有效结果。');
  return { content: [{ type: 'text', text }] };
}

export function registerCoreToolsOnMcp({
  hub, buildBrief, defaultPermission = 'L2', killSwitchFn = () => false, onAudit,
  timeoutMs = 15_000, maxCallsPerMinute = 120,
}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 2_147_483_647) {
    throw new RangeError('timeoutMs 必须是 0 到 2147483647 之间的整数。');
  }
  if (!Number.isSafeInteger(maxCallsPerMinute) || maxCallsPerMinute < 0) {
    throw new RangeError('maxCallsPerMinute 必须是非负安全整数。');
  }

  const id = { type: 'string', minLength: 1, pattern: identifier.source, description: '插件工具 ID' };
  const tools = [
    tool('wb_list_tools', '列出当前权限可见的工具摘要，不含参数定义。'),
    tool('wb_describe_tool', '按 ID 查看单个工具的函数和参数定义。', { id }, ['id']),
    tool('wb_invoke_tool', '按 ID 和函数名调用工具，权限由宿主决定。', {
      id,
      fnName: { ...id, description: '要调用的函数名' },
      args: buildInvokeInputSchema(),
    }, ['id', 'fnName']),
    tool('wb_build_assistant_brief', '生成可发往云端的助手简报。', {
      mode: { type: 'string', enum: ['cloud'], default: 'cloud' },
    }),
  ];

  // 环形记录最近 N 次准入时间；满额时 next 指向最早的一次。
  const starts = [];
  let next = 0;
  function rateLimited() {
    if (maxCallsPerMinute === 0) return false;
    const now = Date.now();
    if (starts.length === maxCallsPerMinute && now - starts[next] < WINDOW_MS) return true;
    starts[next] = now;
    next = (next + 1) % maxCallsPerMinute;
    return false;
  }

  function getGuardStats() {
    const cutoff = Date.now() - WINDOW_MS;
    let callsInWindow = 0;
    for (const start of starts) if (start > cutoff) callsInWindow++;
    const snapshot = active => Object.freeze({
      callsInWindow, maxCallsPerMinute, timeoutMs, killSwitchActive: Boolean(active),
    });
    try {
      const active = killSwitchFn();
      return typeof active?.then === 'function'
        ? Promise.resolve(active).then(snapshot, () => snapshot(true))
        : snapshot(active);
    } catch {
      return snapshot(true);
    }
  }

  async function invoke({ id, fnName, args }, permission) {
    const resolved = resolveInvokeArgs(args);
    if (!resolved.ok) return error(resolved.message, ADAPTER_ERROR_CODES.INVALID_ARGS);
    const start = performance.now();
    let timer;
    let ok = false;
    try {
      const task = hub.invokeTool(id, fnName, resolved.args, { permissionLevel: permission, mode: resolved.mode });
      const result = timeoutMs === 0 ? await task : await Promise.race([
        task,
        new Promise(resolve => { timer = setTimeout(resolve, timeoutMs, timedOut); }),
      ]);
      if (result === timedOut) {
        return error(`工具调用超时（${timeoutMs} 毫秒），已停止等待。`, ADAPTER_ERROR_CODES.TIMEOUT);
      }
      const response = json(result);
      ok = !response.isError;
      return response;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      const ms = Math.round(performance.now() - start);
      try {
        await onAudit?.({ tool: 'wb_invoke_tool', id, fnName, ok, ms, permission });
      } catch {
        // 避免审计故障让调用方重试已执行的操作。
      }
    }
  }

  async function handleCall(name, args = {}, ctx) {
    try {
      if (await killSwitchFn()) return error('已触发急停，工具调用已暂停。', ADAPTER_ERROR_CODES.KILL_SWITCH);
      const definition = tools.find(t => t.name === name);
      if (!definition) return error('未知工具，请检查 MCP 工具名。', ADAPTER_ERROR_CODES.UNKNOWN_TOOL);
      const problem = inputError(definition.inputSchema, args);
      if (problem) return error(problem, ADAPTER_ERROR_CODES.INVALID_ARGS);

      const permissionLevel = ctx?.permissionLevel ?? defaultPermission;
      if (typeof permissionLevel !== 'string' || !identifier.test(permissionLevel)) {
        return error('宿主权限级别无效。', ADAPTER_ERROR_CODES.PERMISSION_DENIED);
      }
      if (rateLimited()) return error('调用过于频繁，请稍后重试。', ADAPTER_ERROR_CODES.RATE_LIMITED);
      switch (name) {
        case 'wb_list_tools': {
          const list = await hub.listTools({ permissionLevel });
          if (!Array.isArray(list)) return executionError(list);
          return json(list.map(({ id, name, description }) => ({ id, name, description })));
        }
        case 'wb_describe_tool': {
          const detail = await hub.describeTool(args.id, { permissionLevel });
          return detail == null ? error('工具不存在或无权查看。', ADAPTER_ERROR_CODES.UNKNOWN_TOOL) : json(detail);
        }
        case 'wb_invoke_tool':
          return await invoke(args, permissionLevel);
        case 'wb_build_assistant_brief':
          return json(await buildBrief({ mode: 'cloud', permissionLevel }));
      }
    } catch (cause) {
      return executionError(cause);
    }
  }

  return { tools, handleCall, getGuardStats };
}
