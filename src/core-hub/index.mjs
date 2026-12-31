import { createCoreToolsHub, CORE_TOOLS_CATALOG, buildAssistantBrief } from './core-tools-hub.mjs';
import { registerCoreToolsOnMcp, ADAPTER_ERROR_CODES } from './mcp-core-tools-adapter.mjs';
import * as invokeArgs from './invoke-args.mjs';
import * as taskPipeline from './task-pipeline.mjs';
import * as taskLinkGuard from './task-link-guard.mjs';

export { CORE_TOOLS_CATALOG, buildAssistantBrief, ADAPTER_ERROR_CODES, invokeArgs, taskPipeline, taskLinkGuard };

/**
 * 统一装配第三多功能重核：49 个纯无头核心工具 + 4 个精简 MCP 元工具 + 6 步任务状态机。
 * 零后台常驻进程、按需加载，不拖慢会议厅与总工作台轻量双核心首屏。
 */
export function createWorkbenchCoreHub({
  pluginsDir,
  allowedPermission = 'L2',
  killSwitchFn = () => false,
  timeoutMs = 15000,
  maxCallsPerMinute = 120,
  onAudit,
} = {}) {
  const hub = createCoreToolsHub({ pluginsDir, allowedPermission });
  const mcpHubBridge = {
    listTools: ({ permissionLevel } = {}) => hub.list({ permission: permissionLevel }),
    describeTool: (id) => hub.describe(id),
    invokeTool: (id, fnName, args, opts = {}) => {
      const resolved = Array.isArray(args) ? { ok: true, args } : invokeArgs.resolveInvokeArgs(args);
      if (!resolved.ok) return Promise.resolve({ ok: false, code: resolved.code, message: resolved.message });
      return hub.invoke(id, fnName, resolved.args, { callerPermission: opts.permissionLevel });
    },
  };
  const mcp = registerCoreToolsOnMcp({
    hub: mcpHubBridge,
    buildBrief: (opts = {}) => hub.buildAssistantBrief({ ...opts, isCloud: true }),
    defaultPermission: allowedPermission,
    killSwitchFn,
    timeoutMs,
    maxCallsPerMinute,
    onAudit,
  });
  return Object.freeze({ hub, mcp, taskPipeline });
}
