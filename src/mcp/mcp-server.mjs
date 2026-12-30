#!/usr/bin/env node
// V2 阶段 0-B：最小本地 MCP Server（零依赖，STDIO 传输）
// 只提供一个假工具 hello_workspace —— 不读写任何文件、不修改系统状态。
// 用途：验证豆包桌面客户端能否添加自定义连接器、发现工具、调用工具，并把结果收回当前对话。
//
// 启动方式（由豆包客户端「新建自定义连接器 → STDIO」拉起，或本地手测）：
//   node src/mcp/mcp-server.mjs
//
// 协议：JSON-RPC 2.0 over stdio，按行分隔（同时容忍 LSP 风格 Content-Length 头）。

import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_INFO = { name: 'agent-collab-workspace', version: '0.2.0' };
const DEFAULT_PROTOCOL = '2025-03-26';
const HERE = dirname(fileURLToPath(import.meta.url));
const IS_SINGLE = Boolean(globalThis.__COLLAB_ASSETS__);
const PROJECT_ROOT = IS_SINGLE ? HERE : resolve(HERE, '..', '..');

export const CORE_TOOL_NAMES = Object.freeze([
  'list_agents',
  'ask_agents',
  'get_task_status',
  'start_room',
  'get_room_status',
]);

export const CORE_HUB_TOOL_NAMES = Object.freeze([
  'wb_list_tools',
  'wb_describe_tool',
  'wb_invoke_tool',
  'wb_build_assistant_brief',
]);
const CORE_HUB_TOOL_SET = new Set(CORE_HUB_TOOL_NAMES);

let coreHubPromise = null;
async function ensureCoreHub() {
  if (IS_SINGLE) return null;
  if (!coreHubPromise) {
    coreHubPromise = (async () => {
      const pluginsDir = resolve(PROJECT_ROOT, 'src', 'panel', 'design-kit', 'plugins');
      if (!existsSync(pluginsDir)) return null;
      const { createWorkbenchCoreHub } = await import('../core-hub/index.mjs');
      const allowedPermission = String(process.env.AGENT_COLLAB_CORE_HUB_PERMISSION || 'L2').trim() || 'L2';
      return createWorkbenchCoreHub({
        pluginsDir,
        allowedPermission,
        onAudit: (entry) => audit({ event: 'core_hub', ...entry }),
      });
    })().catch(() => {
      coreHubPromise = null;
      return null;
    });
  }
  return coreHubPromise;
}

let configuredPanelUrl = null;

// 工作台面板地址：显式参数 > 环境变量 > sessions/.panel-port.json > 默认 7788
function panelBase() {
  if (configuredPanelUrl) return configuredPanelUrl;
  const envUrl = String(process.env.AGENT_COLLAB_PANEL_URL ?? '').trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  try {
    const envSessions = String(process.env.AGENT_COLLAB_SESSIONS ?? '').trim();
    const sessionsRoot = envSessions || join(PROJECT_ROOT, 'sessions');
    const f = join(sessionsRoot, '.panel-port.json');
    if (existsSync(f)) {
      const raw = JSON.parse(readFileSync(f, 'utf8'));
      const port = Number(raw?.port ?? raw);
      if (Number.isFinite(port) && port > 0) return `http://127.0.0.1:${port}`;
    }
  } catch { /* 回退默认端口 */ }
  return 'http://127.0.0.1:7788';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function panelRequest(method, path, body, timeoutMs = 15000) {
  let res;
  try {
    res = await fetch(panelBase() + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(Math.max(1000, timeoutMs)),
    });
  } catch (e) {
    const base = panelBase();
    let portHint = '7799';
    try { portHint = new URL(base).port || '7799'; } catch { /* ignore */ }
    return {
      ok: false,
      status: 0,
      data: {
        error: 'PANEL_UNREACHABLE',
        message: `工作台面板（端口 ${portHint}）未启动或不可达：${e?.message || e}。请先运行 scripts/start-workbench-7799.ps1 或执行 node agent-collab.single.mjs panel --port ${portHint} 后重试。`,
      },
    };
  }
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON */ }
  return { ok: res.ok, status: res.status, data: data ?? { error: 'BAD_RESPONSE', message: `HTTP ${res.status}` } };
}

// 调用审计日志：每次工具调用落一行 JSON，用于机械核对「客户端拿到的结果」与「服务端发出的结果」一致（P0-1）。
// 测试可通过 AGENT_COLLAB_MCP_AUDIT_LOG 指向临时文件，避免污染生产审计日志；未设置时保持原默认路径。
const envAuditLog = String(process.env.AGENT_COLLAB_MCP_AUDIT_LOG ?? '').trim();
const AUDIT_LOG = envAuditLog
  ? resolve(envAuditLog)
  : join(PROJECT_ROOT, 'logs', 'mcp-calls.jsonl');

function audit(entry) {
  try {
    mkdirSync(dirname(AUDIT_LOG), { recursive: true });
    appendFileSync(AUDIT_LOG, JSON.stringify({ ts: new Date().toISOString(), pid: process.pid, ...entry }) + '\n', 'utf8');
  } catch {
    /* 审计日志失败不影响工具结果 */
  }
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function reply(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

const TOOL_DEFS = [
  {
    name: 'list_agents',
    description:
      '查看在线成员的 cost、pool、resourceKey、lockState、isMock 与能力。何时该用：自主决定把任务派给便宜/免费或空闲成员、或开会前确认可用成员（无需等用户点名；真实任务请勿选择 isMock: true 成员）。何时不用：单步问答、计算、已知概念。',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: '可选：任务会话 id；提供时额外返回该会话的编队快照' },
      },
      required: [],
      additionalProperties: true,
    },
  },
  {
    name: 'ask_agents',
    description:
      '向一个或多个成员并发派发独立子任务（自动生成 outputPath，遵守物理锁，depth=1 防递归）。何时该用（无需等用户点名）：独立子任务并行提速、省成本交给低 cost/免费真实成员（勿选 isMock: true 成员）、或做独立交叉核对。何时不用：一步能答的简单问题/计算/已知概念。传 waitMs 自动等待带回结果；不传立即返回 taskId。',
    inputSchema: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          description: '必填：并发派发的子任务列表',
          items: {
            type: 'object',
            properties: {
              agentId: { type: 'string', description: '必填：目标中立 Agent 标识（来自 list_agents）' },
              prompt: { type: 'string', description: '必填：子任务说明' },
              title: { type: 'string', description: '可选：子任务标题' },
              context: { type: 'string', description: '可选：任务背景与约束' },
              timeoutMs: { type: 'number', description: '可选：单子任务超时毫秒数' },
              outputPath: { type: 'string', description: '可选：产物路径，不传则自动生成' },
            },
            required: ['agentId', 'prompt'],
          },
        },
        waitMs: { type: 'number', description: '可选：最多等待毫秒数（上限 120000）；传 >0 时完成后自动带回全部子任务结果，不传则立即异步返回 taskId' },
        sessionId: { type: 'string', description: '可选：所属会话 id（用于产物归档目录）' },
        requesterId: { type: 'string', description: '可选：调用方标识，默认 caller' },
        depth: { type: 'number', description: '可选：当前求助深度，初次调用为 0；depth >= 1 将直接拒绝' },
        parentTaskId: { type: 'string', description: '可选：来源父任务/子任务 id（用于识别嵌套求助深度）' },
        idempotencyKey: { type: 'string', description: '可选：批次幂等键' },
      },
      required: ['tasks'],
      additionalProperties: true,
    },
  },
  {
    name: 'get_task_status',
    description:
      '查询 ask_agents 批次 taskId 的子任务状态（pending/running/succeeded/failed/timeout/unknown）、lockState、outputPath 与输出，支持 waitMs 等待完成。何时该用：异步派单后取回结果。何时不用：尚无 taskId 时。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '必填：ask_agents 返回的批次 taskId' },
        waitMs: { type: 'number', description: '可选：最多等待毫秒数（上限 120000），若未完成则等至完成或超时' },
        offset: { type: 'number', description: '可选：输出分页起始偏移，默认 0' },
        limit: { type: 'number', description: '可选：每个子任务输出最大字符数，默认 4000' },
      },
      required: ['taskId'],
      additionalProperties: true,
    },
  },
  {
    name: 'start_room',
    description:
      '发起多 Agent 会议室（direct / roundtable / quick / groupchat）或在已有群聊中继续发话/结束。群聊（format="groupchat"）支持 2–8 人自由对话、不限字数不限轮数：把主控 AI 自己加入 members（agentId="caller"）即可先抛问题开场，后续再次调用 start_room 传 roomId + message（配 waitMs）即可持续一问一答，传 action="end" 结束群聊；也可全选 AI 成员由 1 号位先提问自动多轮互聊。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '可选：已有群聊 roomId；传了则表示往该群聊发下一句（message）或结束（action="end"），不新建房间' },
        message: { type: 'string', description: '可选：与 roomId 搭配，向进行中的群聊发送下一条发言/提问（不限长度）' },
        action: { type: 'string', description: '可选：与 roomId 搭配，speak（默认发下一句）、invite（拉其他在线 AI 进群，配 members）或 end（结束群聊）' },
        topic: { type: 'string', description: '新建房间时的议题或群聊开场问题（groupchat 可留空，或直接写第一个问题自动发出）' },
        openingMessage: { type: 'string', description: '可选：groupchat 建房时由 1 号位发起者直接发出的开场问题' },
        format: { type: 'string', description: '可选：会议形式 direct（默认）/ roundtable / quick / groupchat（自由群聊）' },
        members: {
          type: 'array',
          description: '新建房间必填：参与成员列表（groupchat 2–8 人，其他 2–6 人），每项可为 { agentId, name?, title?, chair? } 或 agentId 字符串；agentId="caller" 表示由发起调用的 AI 自己占位发问',
          items: {
            oneOf: [
              { type: 'string' },
              {
                type: 'object',
                properties: {
                  agentId: { type: 'string', description: '执行者成员 id（兼容 driverId；caller/manual 表示发起方自控席位）' },
                  driverId: { type: 'string', description: '同 agentId' },
                  name: { type: 'string', description: '可选：展示名，默认同 agentId' },
                  title: { type: 'string', description: '可选：圆桌职位名' },
                  chair: { type: 'boolean', description: '可选：是否为圆桌主席' },
                  conversationId: { type: 'string', description: '可选：绑定会话 id' },
                },
              },
            ],
          },
        },
        passes: { type: 'number', description: '可选：direct/quick 每人发言遍数（1–3，默认 1）' },
        rounds: { type: 'number', description: '可选：roundtable 讨论轮数（1–5）；groupchat 轮数上限（0–30，0=不限一直聊，含 caller 时默认 0，全 AI 时默认 6）' },
        reviewRounds: { type: 'number', description: '可选：roundtable 总结轮数（1–3，默认 1）' },
        summarizer: { type: 'string', description: '可选：roundtable 收尾人名字或座位号' },
        waitMs: { type: 'number', description: '可选：最多等待毫秒数（上限 120000），groupchat 会等到本轮其他 AI 回复完轮回你时直接返回新发言' },
        seed: { type: 'number', description: '可选：随机种子' },
      },
      required: [],
      additionalProperties: true,
    },
  },
  {
    name: 'get_room_status',
    description:
      '按 roomId 查询会议室状态、简明结论（conclusion）、发言记录及脱敏后的 timeouts/failures，支持 waitMs 等到散会。何时该用：start_room 后获取讨论结论。何时不用：尚无 roomId 时。',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: '必填：start_room 返回的 roomId' },
        waitMs: { type: 'number', description: '可选：最多等待毫秒数（上限 120000），若未结束则等至结束或超时' },
      },
      required: ['roomId'],
      additionalProperties: true,
    },
  },
  {
    name: 'hello_workspace',
    description:
      '测试工具：返回工作台名称、当前时间、测试成功标识和一个每次调用都不同的随机测试码。不执行任何文件或系统修改。',
    inputSchema: {
      type: 'object',
      properties: {
        echo: { type: 'string', description: '可选：原样回传的文本' },
        delay_ms: {
          type: 'number',
          description: '可选：人为延迟毫秒数（用于探测客户端工具超时上限），上限 120000',
        },
      },
      required: [],
      additionalProperties: true,
    },
  },
  {
    name: 'ask_agent',
    description:
      '向工作台发起求助：把任务交给指定成员（或某会话编队中指定职位的成员）执行。必须带 idempotencyKey（同一请求重试要带同一个键，不会重复执行）。默认异步立即返回 task；可传 waitMs 同步等待到终态（最长 10 分钟，客户端可能超时，建议异步+get_result）。',
    inputSchema: {
      type: 'object',
      properties: {
        idempotencyKey: { type: 'string', description: '必填：幂等键（同一任务重复调用必须相同，避免重复执行）' },
        targetMemberId: { type: 'string', description: '目标成员 id（与 roleId 二选一）' },
        roleId: { type: 'string', description: '目标职位 id：从 sessionId 对应编队快照里找该职位槽的成员（与 targetMemberId 二选一）' },
        sessionId: { type: 'string', description: '所属任务会话 id（建议提供；用于编队路由与产物落盘）' },
        title: { type: 'string', description: '任务标题（简短）' },
        prompt: { type: 'string', description: '必填：完整任务说明' },
        context: { type: 'string', description: '任务背景、约束、已有进展（成员会收到完整背景）' },
        requesterId: { type: 'string', description: '求助方标识，默认 caller' },
        timeoutMs: { type: 'number', description: '执行超时毫秒数，默认 300000' },
        waitMs: { type: 'number', description: '可选：同步等待毫秒数；不传则立即返回 taskId' },
        parentTaskId: { type: 'string', description: '可选：父任务 id（受限二级求助：受最大层级/次数/环路限制）' },
        requiresApproval: { type: 'boolean', description: '可选：true 时先进入 waiting_approval，等人批准后再执行（写文件等高影响动作建议开启）' },
      },
      required: ['idempotencyKey', 'prompt'],
      additionalProperties: true,
    },
  },
  {
    name: 'get_result',
    description: '获取求助任务的状态与结果：返回摘要 + 分页正文（offset/limit）+ 全文文件路径。任务未结束时状态为 queued/running。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '必填：ask_agent 返回的 taskId' },
        offset: { type: 'number', description: '可选：正文起始字符偏移，默认 0' },
        limit: { type: 'number', description: '可选：本次返回最大字符数，默认 4000，最大 20000' },
      },
      required: ['taskId'],
      additionalProperties: true,
    },
  },
  {
    name: 'cancel_task',
    description: '取消一个排队中或执行中的求助任务（by 可选：取消方标识）。任务已是终态时返回 409 错误。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '必填：要取消的 taskId' },
        by: { type: 'string', description: '可选：取消方标识' },
      },
      required: ['taskId'],
      additionalProperties: true,
    },
  },
  {
    name: 'request_help',
    description: 'V2.3 自主求助：当自己缺少能力/工具或需要复核时，向工作台发起结构化求助；服务端会做权限校验、成员匹配、邀请或策略自动接受并创建临时动态编队。功能开关默认关闭，关闭时返回 FEATURE_DISABLED。',
    inputSchema: {
      type: 'object',
      properties: {
        parentTaskId: { type: 'string', description: '发起求助的父任务 id' },
        requesterId: { type: 'string', description: '求助方成员 id' },
        reason: { type: 'string', description: '求助原因：MISSING_CAPABILITY/MISSING_TOOL/NEED_REVIEW/TASK_COMPLEXITY/MEMBER_UNAVAILABLE' },
        requiredCapabilities: { type: 'array', items: { type: 'string' }, description: '需要的能力（硬条件）' },
        requiredTools: { type: 'array', items: { type: 'string' }, description: '需要协作方具备的工具权限（硬条件，禁止 * / admin 等绕过值）' },
        taskDescription: { type: 'string', description: '必填：任务目标说明' },
        expectedOutput: { type: 'string', description: '必填：期望产出' },
        constraints: { type: 'array', items: { type: 'string' }, description: '可选：任务约束（不得越权/不得修改范围等，写入请求并参与去重）' },
        idempotencyKey: { type: 'string', description: '可选：显式幂等键；同一键重复求助返回同一请求，不新增尝试次数' },
        priority: { type: 'string', description: '优先级 low/normal/high/urgent' },
        deadline: { type: 'string', description: '截止时间 ISO 字符串（可选）' },
        requestedTempRole: { type: 'string', description: '临时角色（只在动态编队内有效）' },
      },
      required: ['parentTaskId', 'requesterId', 'taskDescription', 'expectedOutput'],
      additionalProperties: true,
    },
  },
  {
    name: 'dynamic_status',
    description: 'V2.3 动态协作状态：读取功能开关与真实持久化的求助请求、邀请、临时编队、子任务和策略快照（只读真实状态，不伪造）。支持按 parentTaskId/requestId/subtaskId 过滤，供父 Agent 汇总子任务结果与产物证据。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '可选：每类最多返回条数，默认 50' },
        parentTaskId: { type: 'string', description: '可选：只查看该父任务关联的求助/邀请/编队/子任务结果' },
        requestId: { type: 'string', description: '可选：只查看该求助请求关联记录' },
        subtaskId: { type: 'string', description: '可选：只查看某个子任务及其所属请求/编队' },
      },
      required: [],
      additionalProperties: true,
    },
  },
  {
    name: 'respond_invitation',
    description: 'V2.3 响应动态协作邀请：ACCEPT 接受（服务端创建临时动态编队）或 REJECT 拒绝（服务端切下一候选或结束请求）。',
    inputSchema: {
      type: 'object',
      properties: {
        invitationId: { type: 'string', description: '必填：邀请 id' },
        response: { type: 'string', description: '必填：ACCEPT 或 REJECT' },
        by: { type: 'string', description: '响应方成员 id（默认取邀请的 inviteeId）' },
        reason: { type: 'string', description: '可选：响应说明' },
      },
      required: ['invitationId', 'response'],
      additionalProperties: true,
    },
  },
  {
    name: 'dispatch_dynamic_subtask',
    description: 'V2.3 动态子任务派发：在 ACTIVE 临时编队内向已接受邀请的协作成员派发子任务；服务端校验权限/循环/预算并复用 TaskEngine 幂等执行。',
    inputSchema: {
      type: 'object',
      properties: {
        formationId: { type: 'string', description: '必填：动态编队 id' },
        assigneeId: { type: 'string', description: '必填：执行成员 id（必须在该动态编队内）' },
        objective: { type: 'string', description: '必填：子任务目标' },
        inputRefs: { type: 'array', items: { type: 'string' }, description: '最小必要输入引用' },
        expectedOutput: { type: 'string', description: '必填：预期输出' },
        allowedTools: { type: 'array', items: { type: 'string' }, description: '允许使用的工具' },
        forbiddenActions: { type: 'array', items: { type: 'string' }, description: '禁止动作' },
        idempotencyKey: { type: 'string', description: '可选：幂等键' },
        timeoutMs: { type: 'number', description: '可选：超时毫秒' },
      },
      required: ['formationId', 'assigneeId', 'objective', 'expectedOutput'],
      additionalProperties: true,
    },
  },
  {
    name: 'verify_dynamic_subtask',
    description: 'V2.3 验证动态子任务结果：ACCEPT 通过或 REJECT 退回返工；必须由父任务负责人或独立验证人调用，执行者不能自审。',
    inputSchema: {
      type: 'object',
      properties: {
        subtaskId: { type: 'string', description: '必填：子任务 id' },
        accepted: { type: 'boolean', description: '必填：true 通过 / false 退回' },
        by: { type: 'string', description: '验证人 id（不能等于执行者）' },
        reason: { type: 'string', description: '可选：验证说明' },
        evidence: { type: 'string', description: '可选：验证证据' },
      },
      required: ['subtaskId', 'accepted'],
      additionalProperties: true,
    },
  },
  {
    name: 'cancel_dynamic_collab',
    description: 'V2.3 取消动态协作：停止新派单、撤销临时授权并保留审计；临时授权撤销失败会返回错误且不宣称结束。',
    inputSchema: {
      type: 'object',
      properties: {
        requestId: { type: 'string', description: '必填：求助请求 id' },
        by: { type: 'string', description: '取消方标识' },
        reason: { type: 'string', description: '可选：取消原因' },
        inFlight: { type: 'string', description: '可选：cancel（立即终止在途）或 wait（等在途任务结束后收尾）' },
      },
      required: ['requestId'],
      additionalProperties: true,
    },
  },
];

function textResult(obj, isError = false) {
  return {
    content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }],
    isError,
  };
}

const SKIPPED_SPEECH_PLACEHOLDERS = new Set([
  '（本席未响应，已跳过）',
  '（超时未响应，本席跳过）',
]);

async function callTool(name, args = {}, { mode = 'full' } = {}) {
  if (CORE_HUB_TOOL_SET.has(name)) {
    if (mode === 'minimal') {
      return textResult({ ok: false, code: 'MODE_EXCLUDED', error: `minimal 模式未启用第三核工具：${name}` }, true);
    }
    const coreHub = await ensureCoreHub();
    if (!coreHub) {
      return textResult({ ok: false, code: 'CORE_HUB_UNAVAILABLE', error: '第三核插件引擎当前不可用（单文件模式或插件目录缺失）。' }, true);
    }
    const res = await coreHub.mcp.handleCall(name, args);
    return { content: res.content, isError: Boolean(res.isError), ...(res.code ? { code: res.code } : {}) };
  }

  if (name === 'hello_workspace') {
    const testId = randomUUID().slice(0, 8);
    const delay = Math.min(Math.max(Number(args.delay_ms) || 0, 0), 120_000);
    audit({ event: 'call', tool: name, args, test_id: testId, delay_ms: delay });
    if (delay > 0) await sleep(delay);
    const payload = {
      ok: true,
      workspace: 'agent-collab',
      tool: 'hello_workspace',
      time: new Date().toISOString(),
      test_id: testId,
      ...(typeof args.echo === 'string' ? { echo: args.echo } : {}),
    };
    audit({ event: 'result', tool: name, test_id: testId, delay_ms: delay });
    return textResult(payload);
  }

  audit({ event: 'call', tool: name, args });
  if (name === 'list_agents') {
    const params = new URLSearchParams();
    if (args.sessionId) params.set('sessionId', String(args.sessionId));
    if (mode === 'minimal' && !args.includeMeta) params.set('compact', '1');
    const qs = params.toString() ? `?${params.toString()}` : '';
    const r = await panelRequest('GET', `/api/formation/engine/roster${qs}`);
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok });
    return textResult(r.data, !r.ok);
  }
  if (name === 'ask_agent') {
    if (!args.idempotencyKey) return textResult({ ok: false, error: 'idempotencyKey 必填：同一请求重试要带同一个键' }, true);
    if (!args.prompt) return textResult({ ok: false, error: 'prompt 必填：请写完整任务说明' }, true);
    let targetMemberId = args.targetMemberId ? String(args.targetMemberId) : '';
    if (!targetMemberId && args.roleId) {
      if (!args.sessionId) return textResult({ ok: false, error: '用 roleId 指定成员时必须同时提供 sessionId（用于读取编队快照）' }, true);
      const roster = await panelRequest('GET', `/api/formation/engine/roster?sessionId=${encodeURIComponent(String(args.sessionId))}`);
      if (!roster.ok) return textResult(roster.data, true);
      const slot = (roster.data?.snapshot?.slots ?? []).find((s) => s.roleId === args.roleId && s.memberId);
      if (!slot) return textResult({ ok: false, error: `编队快照里没有已指派成员的职位槽：roleId=${args.roleId}（请先用 list_agents 查看编队，或直接传 targetMemberId）` }, true);
      targetMemberId = slot.memberId;
    }
    if (!targetMemberId) return textResult({ ok: false, error: 'targetMemberId 或 roleId 必须提供一个' }, true);
    const body = {
      idempotencyKey: String(args.idempotencyKey),
      targetMemberId,
      targetRoleId: args.roleId ? String(args.roleId) : undefined,
      sessionId: args.sessionId ? String(args.sessionId) : undefined,
      title: args.title ? String(args.title) : undefined,
      prompt: String(args.prompt),
      context: args.context != null ? String(args.context) : undefined,
      requesterId: args.requesterId ? String(args.requesterId) : 'caller',
      timeoutMs: args.timeoutMs,
      waitMs: args.waitMs,
      parentTaskId: args.parentTaskId ? String(args.parentTaskId) : undefined,
      requiresApproval: Boolean(args.requiresApproval),
    };
    const waitMs = Math.max(0, Math.min(Number(args.waitMs) || 0, 600000));
    const r = await panelRequest('POST', '/api/formation/engine/ask', body, waitMs + 20000);
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, taskId: r.data?.task?.taskId ?? null, deduplicated: r.data?.deduplicated ?? null });
    return textResult(r.data, !r.ok);
  }
  if (name === 'get_result') {
    const id = args.taskId || args.id;
    if (!id) return textResult({ ok: false, error: 'taskId 必填' }, true);
    const params = new URLSearchParams({ id: String(id) });
    if (args.offset !== undefined) params.set('offset', String(args.offset));
    if (args.limit !== undefined) params.set('limit', String(args.limit));
    const r = await panelRequest('GET', `/api/formation/engine/result?${params.toString()}`);
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, taskId: String(id) });
    return textResult(r.data, !r.ok);
  }
  if (name === 'cancel_task') {
    const id = args.taskId || args.id;
    if (!id) return textResult({ ok: false, error: 'taskId 必填' }, true);
    const r = await panelRequest('POST', '/api/formation/engine/cancel', { id: String(id), by: args.by ? String(args.by) : 'caller' });
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, taskId: String(id) });
    return textResult(r.data, !r.ok);
  }
  if (name === 'ask_agents') {
    const depth = args.depth === undefined || args.depth === null ? 0 : Number(args.depth);
    if (!Number.isFinite(depth) || depth < 0) {
      return textResult({ ok: false, code: 'BAD_DEPTH', error: 'depth 必须是非负整数' }, true);
    }
    if (Math.floor(depth) >= 1) {
      const rejected = {
        ok: false,
        code: 'HELP_DEPTH_EXCEEDED',
        depth: Math.floor(depth),
        error: `求助深度超限（depth=${Math.floor(depth)}）：仅允许 depth=0 发起并发求助（子任务携带 depth=1），禁止递归调用 ask_agents`,
      };
      audit({ event: 'result', tool: name, status: 409, ok: false, code: rejected.code, depth: rejected.depth });
      return textResult(rejected, true);
    }
    if (!Array.isArray(args.tasks) || args.tasks.length === 0) {
      return textResult({ ok: false, code: 'MISSING_TASKS', error: 'tasks 必须是非空数组' }, true);
    }
    const waitMs = Math.max(0, Math.min(Number(args.waitMs) || 0, 120000));
    const body = {
      tasks: args.tasks,
      sessionId: args.sessionId ? String(args.sessionId) : undefined,
      requesterId: args.requesterId ? String(args.requesterId) : 'caller',
      depth: Math.floor(depth),
      parentTaskId: args.parentTaskId ? String(args.parentTaskId) : undefined,
      idempotencyKey: args.idempotencyKey ? String(args.idempotencyKey) : undefined,
      ...(waitMs > 0 ? { waitMs } : {}),
    };
    const r = await panelRequest('POST', '/api/formation/engine/ask-batch', body, waitMs > 0 ? waitMs + 15000 : 15000);
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, taskId: r.data?.taskId ?? null, count: Array.isArray(args.tasks) ? args.tasks.length : 0 });
    return textResult(r.data, !r.ok);
  }
  if (name === 'get_task_status') {
    const id = args.taskId || args.id;
    if (!id) return textResult({ ok: false, code: 'MISSING_TASK_ID', error: 'taskId 必填' }, true);
    const waitMs = Math.max(0, Math.min(Number(args.waitMs) || 0, 120000));
    const params = new URLSearchParams({ id: String(id) });
    if (args.offset !== undefined) params.set('offset', String(args.offset));
    if (args.limit !== undefined) params.set('limit', String(args.limit));
    if (waitMs > 0) params.set('waitMs', String(waitMs));
    // minimal 5 件套默认仅返回脱敏相对产物标识；仅 --full 本地兼容模式显式请求本机路径
    if (mode === 'full') params.set('localPath', '1');
    const r = await panelRequest('GET', `/api/formation/engine/batch-status?${params.toString()}`, undefined, waitMs > 0 ? waitMs + 15000 : 15000);
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, taskId: String(id) });
    return textResult(r.data, !r.ok);
  }
  if (name === 'start_room') {
    const existingRoomId = String(args.roomId ?? '').trim();
    if (existingRoomId) {
      const act = String(args.action ?? 'speak').trim().toLowerCase();
      const message = String(args.message ?? args.content ?? args.topic ?? '').trim();
      const isEnd = act === 'end' || message === '/end' || message === '/结束';
      if (isEnd) {
        const er = await panelRequest('POST', '/api/room/end', { roomId: existingRoomId, reason: 'endedByCaller' }, 15000);
        audit({ event: 'result', tool: name, status: er.status, ok: er.ok, roomId: existingRoomId, action: 'end' });
        return textResult(er.data, !er.ok);
      }
      let inviteResult = null;
      if (act === 'invite') {
        const inviteMembers = Array.isArray(args.members) ? args.members : (args.member ? [args.member] : []);
        if (!inviteMembers.length) {
          return textResult({ ok: false, code: 'MISSING_MEMBERS', error: 'invite 必须提供 members（至少 1 位要邀请的 AI，例如 [{"agentId":"opencode-chat","name":"轻聊搭子"}]）' }, true);
        }
        const ir = await panelRequest('POST', '/api/room/invite', { roomId: existingRoomId, members: inviteMembers }, 20000);
        audit({ event: 'result', tool: name, status: ir.status, ok: ir.ok, roomId: existingRoomId, action: 'invite', count: inviteMembers.length });
        if (!ir.ok) return textResult(ir.data, true);
        inviteResult = ir.data;
        if (!message) return textResult(inviteResult, false);
      }
      if (!message) {
        return textResult({ ok: false, code: 'MISSING_MESSAGE', error: '续聊时必须传 message（要发送的内容），或传 action="invite" 邀人、action="end" 结束群聊' }, true);
      }
      const before = await panelRequest('GET', `/api/room?id=${encodeURIComponent(existingRoomId)}`, undefined, 15000);
      if (!before.ok) return textResult(before.data, true);
      const prevEvents = Array.isArray(before.data?.events) ? before.data.events : [];
      const afterSeq = prevEvents.length ? (prevEvents[prevEvents.length - 1]?.seq ?? 0) : 0;
      const sr = await panelRequest('POST', '/api/room/speak', {
        roomId: existingRoomId,
        content: message,
        autoPending: true,
      }, 15000);
      if (!sr.ok) {
        audit({ event: 'result', tool: name, status: sr.status, ok: false, roomId: existingRoomId, action: 'speak' });
        return textResult(sr.data, true);
      }
      const waitMs = args.waitMs === undefined ? 60000 : Math.max(0, Math.min(Number(args.waitMs) || 0, 120000));
      if (waitMs <= 0) {
        audit({ event: 'result', tool: name, status: 200, ok: true, roomId: existingRoomId, action: 'speak' });
        return textResult({ ok: true, roomId: existingRoomId, submitted: true, status: 'running' }, false);
      }
      const qs = new URLSearchParams({ id: existingRoomId, waitMs: String(waitMs), waitTurn: '1', afterSeq: String(afterSeq + 1) });
      const polled = await panelRequest('GET', `/api/room?${qs.toString()}`, undefined, waitMs + 15000);
      if (!polled.ok) return textResult(polled.data, true);
      const detail = polled.data ?? {};
      const events = Array.isArray(detail.events) ? detail.events : [];
      const participants = Array.isArray(detail.room?.participants) ? detail.room.participants : [];
      const nameOf = new Map(participants.map((p) => [p.id, p.name]));
      const ended = events.some((e) => e.type === 'game.ended');
      const newSpeeches = events
        .filter((e) => e.type === 'speech' && (e.seq ?? 0) > afterSeq)
        .map((e) => ({
          seq: e.seq,
          round: e.round ?? 0,
          actorId: e.actorId ?? null,
          actorName: e.actorId ? (nameOf.get(e.actorId) ?? e.actorId) : null,
          content: e.payload?.content ?? '',
        }));
      audit({ event: 'result', tool: name, status: 200, ok: true, roomId: existingRoomId, action: 'speak', newSpeeches: newSpeeches.length });
      return textResult({
        ok: true,
        roomId: existingRoomId,
        ...(inviteResult ? { invited: inviteResult.added } : {}),
        status: ended ? 'ended' : (detail.run?.live ? 'running' : 'stopped'),
        done: ended,
        waitingForCaller: Boolean(detail.manualPending),
        round: events.length ? (events[events.length - 1]?.round ?? 0) : 0,
        newSpeeches,
      }, false);
    }

    const format = String(args.format ?? 'direct').trim() || 'direct';
    const topic = String(args.topic ?? '').trim() || (format === 'groupchat' ? '自由群聊' : '');
    if (!topic) return textResult({ ok: false, code: 'MISSING_TOPIC', error: 'topic 必填' }, true);
    const minMembers = format === 'groupchat' ? 1 : 2;
    if (!Array.isArray(args.members) || args.members.length < minMembers) {
      return textResult({ ok: false, code: 'BAD_MEMBERS', error: `members 必须是至少包含 ${minMembers} 位成员的数组` }, true);
    }
    const members = args.members.map((m, idx) => {
      if (typeof m === 'string') {
        const id = m.trim();
        return {
          name: id || `成员${idx + 1}`,
          driverId: id,
          title: format === 'roundtable' ? `成员${idx + 1}` : '',
        };
      }
      const driverId = String(m?.agentId ?? m?.driverId ?? '').trim();
      const name = String(m?.name ?? driverId).trim() || `成员${idx + 1}`;
      const title = m?.title != null && String(m.title).trim()
        ? String(m.title).trim()
        : (format === 'roundtable' ? (m?.chair ? '主席' : `成员${idx + 1}`) : '');
      return {
        name,
        driverId,
        title,
        ...(m?.chair ? { chair: true } : {}),
        ...(m?.conversationId ? { conversationId: String(m.conversationId) } : {}),
      };
    });
    const body = {
      topic,
      format,
      members,
      ...(args.openingMessage !== undefined ? { openingMessage: String(args.openingMessage) } : {}),
      ...(args.passes !== undefined ? { passes: Number(args.passes) } : {}),
      ...(args.rounds !== undefined ? { rounds: Number(args.rounds) } : {}),
      ...(args.reviewRounds !== undefined ? { reviewRounds: Number(args.reviewRounds) } : {}),
      ...(args.summarizer !== undefined ? { summarizer: args.summarizer } : {}),
      ...(args.seed !== undefined ? { seed: Number(args.seed) } : {}),
    };
    const r = await panelRequest('POST', '/api/rooms', body, 20000);
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, roomId: r.data?.roomId ?? null, format });
    if (!r.ok) return textResult(r.data, true);
    const waitMs = Math.max(0, Math.min(Number(args.waitMs) || 0, 120000));
    if (waitMs > 0 && r.data?.roomId) {
      const qs = new URLSearchParams({ id: r.data.roomId, waitMs: String(waitMs), ...(format === 'groupchat' ? { waitTurn: '1', afterSeq: '4' } : {}) });
      const polled = await panelRequest('GET', `/api/room?${qs.toString()}`, undefined, waitMs + 15000);
      if (polled.ok) {
        const detail = polled.data ?? {};
        const events = Array.isArray(detail.events) ? detail.events : [];
        const participants = Array.isArray(detail.room?.participants) ? detail.room.participants : [];
        const nameOf = new Map(participants.map((p) => [p.id, p.name]));
        const ended = events.some((e) => e.type === 'game.ended');
        const speeches = events
          .filter((e) => e.type === 'speech')
          .map((e) => ({
            seq: e.seq,
            round: e.round ?? 0,
            actorId: e.actorId ?? null,
            actorName: e.actorId ? (nameOf.get(e.actorId) ?? e.actorId) : null,
            content: e.payload?.content ?? '',
          }));
        return textResult({
          ok: true,
          ...r.data,
          status: ended ? 'ended' : (detail.run?.live ? 'running' : 'stopped'),
          done: ended,
          waitingForCaller: Boolean(detail.manualPending),
          speeches,
        }, false);
      }
    }
    return textResult({ ok: true, status: 'running', ...r.data }, false);
  }
  if (name === 'get_room_status') {
    const roomId = String(args.roomId ?? args.id ?? '').trim();
    if (!roomId) return textResult({ ok: false, code: 'MISSING_ROOM_ID', error: 'roomId 必填' }, true);
    const waitMs = Math.max(0, Math.min(Number(args.waitMs) || 0, 120000));
    const qs = new URLSearchParams({ id: roomId });
    if (waitMs > 0) qs.set('waitMs', String(waitMs));
    if (args.waitTurn === true || args.waitTurn === 1 || args.waitTurn === '1') qs.set('waitTurn', '1');
    if (args.afterSeq !== undefined && Number(args.afterSeq) > 0) qs.set('afterSeq', String(Number(args.afterSeq)));
    const r = await panelRequest('GET', `/api/room?${qs.toString()}`, undefined, waitMs > 0 ? waitMs + 15000 : 15000);
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, roomId });
    if (!r.ok) return textResult(r.data, true);
    const detail = r.data ?? {};
    const events = Array.isArray(detail.events) ? detail.events : [];
    const participants = Array.isArray(detail.room?.participants) ? detail.room.participants : [];
    const nameOf = new Map(participants.map((p) => [p.id, p.name]));
    const endedEvent = [...events].reverse().find((e) => e.type === 'game.ended') ?? null;
    const latest = events.length ? events[events.length - 1] : null;
    const speeches = events
      .filter((e) => {
        if (e.type !== 'speech') return false;
        if (e.payload?.failed === true || e.payload?.timeout === true) return false;
        const c = String(e.payload?.content ?? '').trim();
        if (!c || SKIPPED_SPEECH_PLACEHOLDERS.has(c)) return false;
        return true;
      })
      .map((e) => ({
        seq: e.seq,
        round: e.round ?? 0,
        phase: e.phase ?? null,
        actorId: e.actorId ?? null,
        actorName: e.actorId ? (nameOf.get(e.actorId) ?? e.actorId) : null,
        content: e.payload?.content ?? '',
        at: e.at ?? null,
      }));
    const done = Boolean(endedEvent);
    const conclusionObj = detail.conclusion && typeof detail.conclusion === 'object' ? detail.conclusion : null;
    const timeouts = Array.isArray(detail.timeouts) ? detail.timeouts : (Array.isArray(detail.run?.timeouts) ? detail.run.timeouts : []);
    const failures = Array.isArray(detail.failures) ? detail.failures : (Array.isArray(detail.run?.failures) ? detail.run.failures : []);
    return textResult({
      ok: true,
      roomId: detail.room?.id ?? roomId,
      topic: detail.room?.topic ?? null,
      format: detail.room?.format ?? null,
      status: done ? 'ended' : (detail.run?.live ? 'running' : 'stopped'),
      done,
      waitingForCaller: Boolean(detail.manualPending),
      endedReason: endedEvent?.payload?.reason ?? null,
      conclusion: conclusionObj?.text ?? '',
      conclusionMeta: conclusionObj,
      timeouts,
      failures,
      round: latest?.round ?? 0,
      latestSeq: latest?.seq ?? 0,
      speechCount: speeches.length,
      speeches,
      participants,
      run: detail.run ?? { live: false },
      events,
    }, false);
  }

  if (name === 'request_help') {
    const missing = ['parentTaskId', 'requesterId', 'taskDescription', 'expectedOutput'].filter((k) => !args[k]);
    if (missing.length) return textResult({ ok: false, error: `缺少必填字段：${missing.join(', ')}` }, true);
    const r = await panelRequest('POST', '/api/formation/dynamic/request-help', {
      parentTaskId: String(args.parentTaskId), requesterId: String(args.requesterId),
      reason: args.reason ? String(args.reason) : undefined,
      requiredCapabilities: Array.isArray(args.requiredCapabilities) ? args.requiredCapabilities : undefined,
      requiredTools: Array.isArray(args.requiredTools) ? args.requiredTools : undefined,
      taskDescription: String(args.taskDescription), expectedOutput: String(args.expectedOutput),
      constraints: Array.isArray(args.constraints) ? args.constraints : undefined,
      idempotencyKey: args.idempotencyKey ? String(args.idempotencyKey) : undefined,
      priority: args.priority ? String(args.priority) : undefined,
      deadline: args.deadline ? String(args.deadline) : undefined,
      requestedTempRole: args.requestedTempRole ? String(args.requestedTempRole) : undefined,
    });
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, requestId: r.data?.request?.requestId ?? null, code: r.data?.code ?? r.data?.error ?? null });
    return textResult(r.data, !r.ok);
  }
  if (name === 'dynamic_status') {
    const params = new URLSearchParams();
    for (const k of ['limit', 'parentTaskId', 'requestId', 'subtaskId']) {
      if (args[k] !== undefined && args[k] !== null && args[k] !== '') params.set(k, String(args[k]));
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    const r = await panelRequest('GET', `/api/formation/dynamic/overview${qs}`);
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, enabled: r.data?.enabled ?? null });
    return textResult(r.data, !r.ok);
  }
  if (name === 'respond_invitation') {
    if (!args.invitationId) return textResult({ ok: false, error: 'invitationId 必填' }, true);
    const response = String(args.response ?? '').toUpperCase();
    if (!['ACCEPT', 'REJECT', 'ACCEPTED', 'REJECTED'].includes(response)) return textResult({ ok: false, error: 'response 必须是 ACCEPT 或 REJECT' }, true);
    const r = await panelRequest('POST', '/api/formation/dynamic/respond-invitation', {
      invitationId: String(args.invitationId), response,
      by: args.by ? String(args.by) : undefined, reason: args.reason ? String(args.reason) : undefined,
    });
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, invitationId: String(args.invitationId), code: r.data?.code ?? r.data?.error ?? null });
    return textResult(r.data, !r.ok);
  }
  if (name === 'dispatch_dynamic_subtask') {
    const missing = ['formationId', 'assigneeId', 'objective', 'expectedOutput'].filter((k) => !args[k]);
    if (missing.length) return textResult({ ok: false, error: `缺少必填字段：${missing.join(', ')}` }, true);
    const r = await panelRequest('POST', '/api/formation/dynamic/dispatch-subtask', {
      formationId: String(args.formationId), assigneeId: String(args.assigneeId),
      objective: String(args.objective), expectedOutput: String(args.expectedOutput),
      inputRefs: Array.isArray(args.inputRefs) ? args.inputRefs : undefined,
      allowedTools: Array.isArray(args.allowedTools) ? args.allowedTools : undefined,
      forbiddenActions: Array.isArray(args.forbiddenActions) ? args.forbiddenActions : undefined,
      idempotencyKey: args.idempotencyKey ? String(args.idempotencyKey) : undefined,
      timeoutMs: args.timeoutMs, budgetUnits: args.budgetUnits,
    });
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, subtaskId: r.data?.subtask?.subtaskId ?? null });
    return textResult(r.data, !r.ok);
  }
  if (name === 'verify_dynamic_subtask') {
    if (!args.subtaskId) return textResult({ ok: false, error: 'subtaskId 必填' }, true);
    if (typeof args.accepted !== 'boolean') return textResult({ ok: false, error: 'accepted 必须是 true 或 false' }, true);
    const r = await panelRequest('POST', '/api/formation/dynamic/verify-subtask', {
      subtaskId: String(args.subtaskId), accepted: args.accepted,
      by: args.by ? String(args.by) : 'caller', reason: args.reason ? String(args.reason) : undefined, evidence: args.evidence ?? undefined,
    });
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, subtaskId: String(args.subtaskId) });
    return textResult(r.data, !r.ok);
  }
  if (name === 'cancel_dynamic_collab') {
    if (!args.requestId) return textResult({ ok: false, error: 'requestId 必填' }, true);
    const r = await panelRequest('POST', '/api/formation/dynamic/cancel', {
      requestId: String(args.requestId), by: args.by ? String(args.by) : 'caller', reason: args.reason ? String(args.reason) : undefined,
      inFlight: args.inFlight ? String(args.inFlight) : undefined,
    });
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, requestId: String(args.requestId) });
    return textResult(r.data, !r.ok);
  }

  audit({ event: 'unknown_tool', tool: String(name) });
  return textResult(`未知工具：${name}（可用：hello_workspace / list_agents / ask_agent / get_result / cancel_task / ask_agents / get_task_status / start_room / get_room_status / request_help / dynamic_status / respond_invitation / dispatch_dynamic_subtask / verify_dynamic_subtask / cancel_dynamic_collab / wb_list_tools / wb_describe_tool / wb_invoke_tool / wb_build_assistant_brief）`, true);
}

async function handle(msg, activeTools, mode = 'full') {
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;

  switch (method) {
    case 'initialize': {
      const proto = params?.protocolVersion || DEFAULT_PROTOCOL;
      reply(id, {
        protocolVersion: proto,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });
      return;
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return; // 通知不回包
    case 'ping':
      reply(id, {});
      return;
    case 'tools/list': {
      if (mode === 'minimal') {
        reply(id, { tools: activeTools });
        return;
      }
      const coreHub = await ensureCoreHub();
      const tools = coreHub ? [...activeTools, ...coreHub.mcp.tools] : activeTools;
      reply(id, { tools });
      return;
    }
    case 'tools/call': {
      const { name, arguments: args } = params || {};
      if (!name) {
        reply(id, textResult('缺少工具名 name', true));
        return;
      }
      const res = await callTool(name, args || {}, { mode });
      reply(id, res);
      return;
    }
    case 'resources/list':
      reply(id, { resources: [] });
      return;
    case 'prompts/list':
      reply(id, { prompts: [] });
      return;
    default:
      if (isNotification) return;
      replyError(id, -32601, `Method not found: ${method}`);
  }
}

export function startMcpServer({ panelUrl = null, mode = 'full', onClose = null } = {}) {
  configuredPanelUrl = panelUrl ? String(panelUrl).replace(/\/+$/, '') : null;
  const coreSet = new Set(CORE_TOOL_NAMES);
  const activeTools = mode === 'minimal'
    ? TOOL_DEFS.filter((t) => coreSet.has(t.name))
    : TOOL_DEFS;
  let closing = false;
  let buf = '';
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const finishClose = async () => {
    if (closing) return;
    closing = true;
    try { rl.close(); } catch { /* ignore */ }
    if (typeof onClose === 'function') {
      try { await onClose(); } catch { /* ignore */ }
    }
  };
  rl.on('line', (line) => {
    const t = line.trim();
    if (!t) return;
    // 容忍 Content-Length 头
    if (/^content-length:/i.test(t)) {
      buf = '';
      return;
    }
    if (/^content-type:/i.test(t)) return;
    let text = t;
    if (!text.startsWith('{')) {
      buf += t;
      text = buf;
    }
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return; // 可能是分片的头，等下一行
    }
    buf = '';
    if (Array.isArray(msg)) {
      for (const m of msg) {
        if (m && m.jsonrpc && m.method) Promise.resolve(handle(m, activeTools, mode)).catch((e) => {
          if (m.id !== undefined) replyError(m.id, -32603, String(e?.message || e));
        });
      }
      return;
    }
    if (!msg || msg.jsonrpc !== '2.0' || !msg.method) return;
    Promise.resolve(handle(msg, activeTools, mode)).catch((e) => {
      if (msg.id !== undefined && msg.id !== null) replyError(msg.id, -32603, String(e?.message || e));
    });
  });
  rl.on('close', () => {
    void finishClose().finally(() => process.exit(0));
  });
  return { close: finishClose };
}

const isDirectMain = !IS_SINGLE
  && Boolean(process.argv[1])
  && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectMain) {
  const mode = process.env.AGENT_COLLAB_MCP_MODE
    || (process.argv.includes('--minimal') ? 'minimal' : 'full');
  startMcpServer({ mode });
}