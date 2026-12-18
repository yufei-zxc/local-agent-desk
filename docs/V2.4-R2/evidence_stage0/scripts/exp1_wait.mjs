// 实验 1：连接器 30/60/120 秒等待超时（隔离面板 + 隔离 MCP stdio 代理 + MockDriver）
// 用法：node exp1_wait.mjs <waitSeconds> <outDir>
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeEnv, startMcpProxy, sleep, httpJson, sha256 } from './stage0_lib.mjs';

const waitSec = Number(process.argv[2] || 30);
const outDir = process.argv[3];
const waitMs = waitSec * 1000;
const record = { experiment: 'exp1_wait_timeout', waitSec, waitMs, startedAt: new Date().toISOString(), steps: [], assertions: {}, limits: [] };
const log = (k, v) => { record.steps.push({ at: new Date().toISOString(), [k]: v }); console.log(`[exp1 ${waitSec}s] ${k}: ${typeof v === 'string' ? v : JSON.stringify(v).slice(0, 400)}`); };

let env, mcp;
try {
  env = await makeEnv({ name: `exp1-w${waitSec}`, latencyMs: waitMs + 3000 });
  record.isolation = { tmpRoot: env.root, panelUrl: env.url, port: env.port, productionPortUntouched: env.port !== 7788, driverLatencyMs: env.latencyMs };
  log('env', { url: env.url, latencyMs: env.latencyMs });

  mcp = startMcpProxy(env);
  record.mcpProxy = { copyOfSourceSha256: mcp.sourceSha, proxyPath: mcp.proxyMcpPath, auditPath: mcp.proxyAuditPath };
  const { init, tools } = await mcp.init();
  record.assertions.mcpInitializeOk = init?.result?.serverInfo?.name === 'agent-collab-workspace';
  record.assertions.toolCount = tools.length;
  record.assertions.hasAskAgentAndGetResult = tools.includes('ask_agent') && tools.includes('get_result');
  log('mcp init', { server: init?.result?.serverInfo, tools });

  // 1) 以 waitMs = N 秒调用 ask_agent；任务总耗时 N+3 秒，预期在 N 秒边界返回“仍未完成”
  const key = `exp1-${waitSec}s-${Date.now()}`;
  const askArgs = { idempotencyKey: key, targetMemberId: 'mock-a', sessionId: 'exp1', title: `隔离实验1-${waitSec}s等待`, prompt: '隔离实验：验证 ask_agent 的 waitMs 等待超时行为，不涉及生产任务。', waitMs };
  const ask0 = Date.now();
  const ask = await mcp.callTool('ask_agent', askArgs, waitMs + 45000);
  const askWall = Date.now() - ask0;
  log('ask_agent(waitMs)', { wallMs: askWall, elapsedMs: ask.elapsedMs, isError: ask.isError, ok: ask.data?.ok, status: ask.data?.task?.status, taskId: ask.data?.task?.taskId, hasResult: ask.data?.result != null });
  Object.assign(record, {
    ask: {
      wallMs: askWall, elapsedMs: ask.elapsedMs, isError: ask.isError, rpcError: ask.error,
      ok: ask.data?.ok, deduplicated: ask.data?.deduplicated, taskId: ask.data?.task?.taskId,
      taskStatusAtReturn: ask.data?.task?.status, hasResultField: Object.prototype.hasOwnProperty.call(ask.data || {}, 'result'),
      resultSummaryAtIndex: ask.data?.result ? { status: ask.data?.result?.status, hasText: Boolean(ask.data?.result?.text || ask.data?.result?.output || ask.data?.result?.content) } : null,
    },
  });
  record.assertions.askOk = ask.isError === false && ask.data?.ok === true;
  record.assertions.returnedNearWaitBoundary = askWall >= waitMs - 500 && askWall <= waitMs + 8000;
  record.assertions.taskNotFinishedAtBoundary = ['queued', 'running'].includes(ask.data?.task?.status);
  record.assertions.mcpCallErrorSignal = ask.isError ? ask.data?.error || ask.raw : null;

  // 2) 同幂等键立即重试（waitMs=0）：应返回 deduplicated=true 且不新建任务
  const retry = await mcp.callTool('ask_agent', { ...askArgs, waitMs: 0 }, 20000);
  log('same-key retry', { elapsedMs: retry.elapsedMs, ok: retry.data?.ok, deduplicated: retry.data?.deduplicated, taskId: retry.data?.task?.taskId });
  record.retry = { elapsedMs: retry.elapsedMs, ok: retry.data?.ok, deduplicated: retry.data?.deduplicated, taskId: retry.data?.task?.taskId, sameTaskId: retry.data?.task?.taskId === ask.data?.task?.taskId };
  record.assertions.retryDeduplicatedSameTask = retry.data?.deduplicated === true && retry.data?.task?.taskId === ask.data?.task?.taskId;

  // 3) 等待任务自然完成，再用 get_result 查终态（验证等待超时后任务仍在推进）
  const taskId = ask.data?.task?.taskId;
  let final = null; const pollSeq = [];
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const r = await mcp.callTool('get_result', { taskId, limit: 2000 }, 15000);
    const st = r.data?.status ?? r.data?.task?.status ?? null;
    pollSeq.push({ t: Date.now() - ask0, elapsedMs: r.elapsedMs, isError: r.isError, status: st, ok: r.data?.ok });
    if (st === 'succeeded' || st === 'failed' || st === 'timeout' || st === 'cancelled') { final = r; break; }
    await sleep(500);
  }
  log('final poll', { polls: pollSeq.length, lastStatus: final?.data?.status ?? final?.data?.task?.status, dataKeys: Object.keys(final?.data || {}) });
  record.polls = pollSeq;
  record.final = final ? { status: final.data?.status ?? final.data?.task?.status, isError: final.isError, data: final.data } : null;
  record.assertions.taskEventuallySucceeded = (final?.data?.status ?? final?.data?.task?.status) === 'succeeded';

  // 4) 任务计数与审计文件
  const tj = JSON.parse(readFileSync(env.paths.enginePath, 'utf8'));
  record.taskCount = tj.tasks?.length ?? null;
  record.assertions.singleTaskOnly = (tj.tasks?.length ?? 0) === 1;
  record.proxyAuditExists = existsSync(mcp.proxyAuditPath);
  record.proxyAuditLines = record.proxyAuditExists ? readFileSync(mcp.proxyAuditPath, 'utf8').trim().split('\n').filter(Boolean).length : 0;
  record.mcpStderr = mcp.stderr.join('').slice(0, 500);
  record.assertions.mcpAliveAfter = mcp.child.exitCode === null;

  // 5) 确认未使用生产面板
  const health = await httpJson('http://127.0.0.1:7788/api/health');
  record.productionHealth = { status: health.status, ok: health.data?.ok, pid: health.data?.pid };
  record.assertions.productionPanelPidUnchanged = health.data?.pid === 30764;
} catch (e) {
  record.error = { message: e?.message ?? String(e), stack: (e?.stack ?? '').split('\n').slice(0, 5).join('\n') };
  console.error('[exp1] ERROR', record.error);
} finally {
  try { await mcp?.close(); } catch { /* ignore */ }
  try { await env?.panel?.close(); } catch { /* ignore */ }
  record.finishedAt = new Date().toISOString();
  record.limits.push('仅在隔离面板+隔离 MCP stdio 客户端实测；豆包客户端连接器自身的超时阈值本次未接入真机客户端，不在本实验结论内（E4 待真机确认）。');
  record.limits.push('MockDriver 模拟耗时，不涉及真实 GUI 事件循环/打字耗时差异。');
  if (outDir) writeFileSync(join(outDir, `exp1_${waitSec}s.json`), JSON.stringify(record, null, 2), 'utf8');
  console.log(`[exp1 ${waitSec}s] DONE json=${outDir ? join(outDir, `exp1_${waitSec}s.json`) : '(not saved)'}`);
}
process.exit(0);