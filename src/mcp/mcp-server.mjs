#!/usr/bin/env node
// V2 阶段 0-B：最小本地 MCP Server（零依赖，STDIO 传输）
// 只提供一个假工具 hello_workspace —— 不读写任何文件、不修改系统状态。
// 用途：验证豆包桌面客户端能否添加自定义连接器、发现工具、调用工具，并把结果收回当前对话。
//
// 启动方式（由豆包客户端「新建自定义连接器 → STDIO」拉起，或本地手测）：
//   node C:\Users\Lenovo\.dsh\agent-collab\src\mcp\mcp-server.mjs
//
// 协议：JSON-RPC 2.0 over stdio，按行分隔（同时容忍 LSP 风格 Content-Length 头）。

import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_INFO = { name: 'agent-collab-workspace', version: '0.2.0' };
const DEFAULT_PROTOCOL = '2025-03-26';
const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// 工作台面板地址：优先环境变量，其次 sessions/.panel-port.json，最后默认 7788（阶段 3 起 MCP 工具都转发给面板执行）
function panelBase() {
  if (process.env.AGENT_COLLAB_PANEL_URL) return String(process.env.AGENT_COLLAB_PANEL_URL).replace(/\/+$/, '');
  try {
    const sessionsRoot = process.env.AGENT_COLLAB_SESSIONS || join(PROJECT_ROOT, 'sessions');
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
    return { ok: false, status: 0, data: { error: 'PANEL_UNREACHABLE', message: `工作台面板不可达（${panelBase()}）：${e?.message || e}。请确认面板已启动。` } };
  }
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON */ }
  return { ok: res.ok, status: res.status, data: data ?? { error: 'BAD_RESPONSE', message: `HTTP ${res.status}` } };
}

// 调用审计日志：每次工具调用落一行 JSON，用于机械核对「客户端拿到的结果」与「服务端发出的结果」一致（P0-1）。
const AUDIT_LOG = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'logs', 'mcp-calls.jsonl');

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
    name: 'list_agents',
    description:
      '查询当前可用的协作成员、职位，以及（可选）某会话已固化的编队快照（队长/各职位槽成员）。状态为实时探活结果，离线/禁用会如实列出。',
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
        requesterId: { type: 'string', description: '求助方标识，默认 doubao-captain' },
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
];

function textResult(obj, isError = false) {
  return {
    content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }],
    isError,
  };
}

async function callTool(name, args = {}) {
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
    const qs = args.sessionId ? `?sessionId=${encodeURIComponent(String(args.sessionId))}` : '';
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
      requesterId: args.requesterId ? String(args.requesterId) : 'doubao-captain',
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
    const r = await panelRequest('POST', '/api/formation/engine/cancel', { id: String(id), by: args.by ? String(args.by) : 'doubao-captain' });
    audit({ event: 'result', tool: name, status: r.status, ok: r.ok, taskId: String(id) });
    return textResult(r.data, !r.ok);
  }

  audit({ event: 'unknown_tool', tool: String(name) });
  return textResult(`未知工具：${name}（可用：hello_workspace / list_agents / ask_agent / get_result / cancel_task）`, true);
}

async function handle(msg) {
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
    case 'tools/list':
      reply(id, { tools: TOOL_DEFS });
      return;
    case 'tools/call': {
      const { name, arguments: args } = params || {};
      if (!name) {
        reply(id, textResult('缺少工具名 name', true));
        return;
      }
      const res = await callTool(name, args || {});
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

let buf = '';
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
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
      if (m && m.jsonrpc && m.method) Promise.resolve(handle(m)).catch((e) => {
        if (m.id !== undefined) replyError(m.id, -32603, String(e?.message || e));
      });
    }
    return;
  }
  if (!msg || msg.jsonrpc !== '2.0' || !msg.method) return;
  Promise.resolve(handle(msg)).catch((e) => {
    if (msg.id !== undefined && msg.id !== null) replyError(msg.id, -32603, String(e?.message || e));
  });
});
rl.on('close', () => process.exit(0));