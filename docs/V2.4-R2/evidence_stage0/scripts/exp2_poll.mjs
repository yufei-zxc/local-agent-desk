// 实验 2：未完成任务连续查询（隔离面板 + 隔离 MCP stdio 代理 + MockDriver 延迟 6s）
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeEnv, startMcpProxy, sleep, httpJson, canon, sha256 } from './stage0_lib.mjs';

const outDir = process.argv[2];
const record = { experiment: 'exp2_unfinished_polling', startedAt: new Date().toISOString(), polls: [], assertions: {}, limits: [] };
const log = (k, v) => console.log(`[exp2] ${k}: ${typeof v === 'string' ? v : JSON.stringify(v).slice(0, 360)}`);
const diskState = (enginePath) => {
  try {
    const j = JSON.parse(readFileSync(enginePath, 'utf8'));
    const t = j.tasks?.[0];
    return t ? { status: t.status, attempts: t.attempts, updatedAt: t.updatedAt, createdAt: t.createdAt } : null;
  } catch { return null; }
};

let env, mcp;
try {
  env = await makeEnv({ name: 'exp2-poll', latencyMs: 6000 });
  record.isolation = { tmpRoot: env.root, panelUrl: env.url, port: env.port, productionPortUntouched: env.port !== 7788, driverLatencyMs: env.latencyMs };
  mcp = startMcpProxy(env);
  record.mcpProxy = { copyOfSourceSha256: mcp.sourceSha, proxyAuditPath: mcp.proxyAuditPath };
  await mcp.init();

  const key = `exp2-${Date.now()}`;
  const ask = await mcp.callTool('ask_agent', { idempotencyKey: key, targetMemberId: 'mock-a', sessionId: 'exp2', title: '隔离实验2-连续查询', prompt: '隔离实验：验证未完成任务连续查询 get_result 的稳定性。', waitMs: 0 }, 20000);
  const taskId = ask.data?.task?.taskId;
  log('ask waitMs=0', { elapsedMs: ask.elapsedMs, ok: ask.data?.ok, status: ask.data?.task?.status, taskId });
  record.ask = { elapsedMs: ask.elapsedMs, ok: ask.data?.ok, status: ask.data?.task?.status, taskId, isError: ask.isError };
  record.assertions.askReturnsImmediately = ask.isError === false && ask.data?.ok === true && ask.elapsedMs < 3000 && ['queued', 'running'].includes(ask.data?.task?.status);
  record.assertions.taskIdExists = typeof taskId === 'string' && taskId.length > 0;

  const t0 = Date.now();
  let terminal = null;
  const seq = [];
  for (let i = 0; i < 40; i++) {
    const r = await mcp.callTool('get_result', { taskId, limit: 1200 }, 15000);
    const d = r.data || {};
    const dsk = diskState(env.paths.enginePath);
    const item = {
      n: i + 1, tMs: Date.now() - t0, elapsedMs: r.elapsedMs, isError: r.isError, ok: d.ok,
      status: d.status ?? d.task?.status ?? null, attempts: d.attempts ?? d.task?.attempts ?? null,
      hasOutput: Boolean(d.output || d.text || d.content), outputChars: (d.output || d.text || d.content || '').length,
      resultPath: d.resultPath ?? null, updatedAt: d.updatedAt ?? null,
      disk: dsk,
    };
    record.polls.push(item); seq.push(`${item.status}`);
    if (['succeeded', 'failed', 'timeout', 'cancelled'].includes(item.status)) { terminal = { r, item }; break; }
    await sleep(400);
  }
  log('poll sequence', { count: record.polls.length, sequence: seq.join('→'), lastT: record.polls.at(-1)?.tMs });
  record.statusSequence = seq;
  record.assertions.reachedTerminalWithinTimeout = Boolean(terminal) && terminal.item.status === 'succeeded';
  // 查询期间 attempts 始终为 1；查询动作本身不产生重复执行
  record.assertions.attemptsAlwaysOne = record.polls.every((p) => p.attempts === 1);
  // 未完成阶段返回字段稳定：同一状态内 updatedAt 不因查询变化
  const byStatus = new Map();
  for (const p of record.polls) { if (!byStatus.has(p.status)) byStatus.set(p.status, new Set()); byStatus.get(p.status).add(p.updatedAt); }
  record.updatedAtSetsByStatus = Object.fromEntries([...byStatus].map(([k, v]) => [k, [...v]]));
  record.assertions.queryDoesNotRewriteTask = [...byStatus.entries()].every(([k, v]) => v.size === 1);
  // 未完成阶段：除最后一次成功外，不得提前出现 output
  const nonTerminalPolls = record.polls.filter((p) => p.status !== 'succeeded');
  record.assertions.unfinishedHasNoFinalOutput = nonTerminalPolls.every((p) => p.hasOutput === false);

  // 终态后连续 3 次 get_result 必须返回完全一致的结果（幂等稳定）
  const finals = [];
  for (let i = 0; i < 3; i++) {
    const r = await mcp.callTool('get_result', { taskId, limit: 1200 }, 15000);
    finals.push({ isError: r.isError, hash: sha256(canon(r.data)), ok: r.data?.ok, status: r.data?.status, isFinal: r.data?.isFinal });
  }
  record.finalRepeats = finals;
  record.assertions.finalRepeatsStable = finals.every((f) => f.isError === false && f.hash === finals[0].hash);
  log('final repeats', finals);

  // 任务文件里仍然只有 1 条任务
  const tj = JSON.parse(readFileSync(env.paths.enginePath, 'utf8'));
  record.taskCount = tj.tasks?.length ?? null;
  record.assertions.singleTaskOnly = (tj.tasks?.length ?? 0) === 1;

  // 边界：查询不存在的 taskId
  const unknown = await mcp.callTool('get_result', { taskId: 'ft-does-not-exist-000000' }, 15000);
  log('unknown task query', { isError: unknown.isError, status: unknown.data?.status, raw: unknown.raw?.slice(0, 200) });
  record.unknownTaskQuery = { isError: unknown.isError, rpcError: unknown.error, data: unknown.data, raw: unknown.raw?.slice(0, 400) };

  // 生产面板只读探活（确认唯一 PID）
  const health = await httpJson('http://127.0.0.1:7788/api/health');
  record.productionHealth = { status: health.status, ok: health.data?.ok, pid: health.data?.pid };
  record.assertions.productionPanelPidUnchanged = health.data?.pid === 30764;
  record.mcpStderr = mcp.stderr.join('').slice(0, 500);
} catch (e) {
  record.error = { message: e?.message ?? String(e), stack: (e?.stack ?? '').split('\n').slice(0, 5).join('\n') };
  console.error('[exp2] ERROR', record.error);
} finally {
  try { await mcp?.close(); } catch { /* ignore */ }
  try { await env?.panel?.close(); } catch { /* ignore */ }
  record.finishedAt = new Date().toISOString();
  record.limits.push('连续查询间隔 400ms、共 40 次上限；未做高并发同时查询（仅单客户端串行）。');
  record.limits.push('MockDriver 6s 延迟为模拟值，未涉及真实 GUI 成员。');
  if (outDir) writeFileSync(join(outDir, 'exp2_polling.json'), JSON.stringify(record, null, 2), 'utf8');
  console.log('[exp2] DONE');
}
process.exit(0);