// 实验 3：结果回传与服务重启对账（隔离面板/临时目录/MockDriver；不碰生产会话与生产 7788）
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeEnv, openPanelOnRoot, startMcpProxy, sleep, httpJson, canon, sha256, sha256File } from './stage0_lib.mjs';

const outDir = process.argv[2];
const record = { experiment: 'exp3_result_restart_reconcile', startedAt: new Date().toISOString(), assertions: {}, steps: [], limits: [] };
const log = (k, v) => console.log(`[exp3] ${k}: ${typeof v === 'string' ? v : JSON.stringify(v).slice(0, 360)}`);
const readTasks = (paths) => {
  try { return JSON.parse(readFileSync(paths.enginePath, 'utf8')).tasks || []; } catch { return []; }
};
const taskBrief = (t) => t ? ({ taskId: t.taskId, status: t.status, attempts: t.attempts, error: t.error ? { code: t.error.code, message: t.error.message } : null, updatedAt: t.updatedAt, finishedAt: t.finishedAt ?? null }) : null;
const step = (name, data) => { record.steps.push({ at: new Date().toISOString(), name, ...data }); log(name, data); };
const diffDeep = (a, b, path = '', out = []) => {
  if (out.length >= 30) return out;
  if (a === b) return out;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    out.push({ path, a: a === undefined ? '<undefined>' : a, b: b === undefined ? '<undefined>' : b });
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) diffDeep(a?.[k], b?.[k], path ? `${path}.${k}` : k, out);
  return out;
};

let env, mcp;
try {
  // ---------- A. 结果回传（MCP 同步等待拿到终态与结果） ----------
  env = await makeEnv({ name: 'exp3-restart', latencyMs: 300 });
  const root = env.root, paths = env.paths;
  record.isolation = { tmpRoot: root, port: env.port, productionPortUntouched: env.port !== 7788, driverLatencyMs: env.latencyMs };
  mcp = startMcpProxy(env);
  record.mcpProxy = { copyOfSourceSha256: mcp.sourceSha };
  await mcp.init();
  const keyA = `exp3-A-${Date.now()}`;
  const askA = await mcp.callTool('ask_agent', { idempotencyKey: keyA, targetMemberId: 'mock-a', sessionId: 'exp3', title: '隔离实验3-结果回传A', prompt: '隔离实验：结果回传与服务重启对账（A 任务）。', waitMs: 30000 }, 45000);
  const taskA_id = askA.data?.task?.taskId;
  const resA = askA.data?.result;
  const taskA_pre = readTasks(paths).find((t) => t.taskId === taskA_id);
  const artifactA = resA?.artifacts?.[0] || taskA_pre?.result?.artifacts?.[0] || join(paths.sessionsRoot, 'exp3', 'artifacts', `${taskA_id}.md`);
  record.partA = {
    mcpAsk: { elapsedMs: askA.elapsedMs, isError: askA.isError, ok: askA.data?.ok, taskId: taskA_id, taskStatus: askA.data?.task?.status, resultStatus: resA?.status, resultOk: resA?.ok, hasOutput: Boolean(resA?.output), outputChars: (resA?.output || '').length, resultPath: resA?.resultPath ?? null, isFinal: resA?.isFinal },
    taskInDisk: taskBrief(taskA_pre),
    resultHash: resA ? sha256(canon(resA)) : null,
    outputHash: sha256(resA?.output || ''),
    taskHashPre: taskA_pre ? sha256(canon(taskA_pre)) : null,
    artifactPath: artifactA, artifactExists: Boolean(artifactA && existsSync(artifactA)), artifactSha256: artifactA && existsSync(artifactA) ? sha256File(artifactA) : null,
    resultPathExists: Boolean(resA?.resultPath && existsSync(resA.resultPath)), resultFileSha256: resA?.resultPath && existsSync(resA.resultPath) ? sha256File(resA.resultPath) : null,
  };
  step('A result returned', record.partA.mcpAsk);
  record.assertions.A_askSucceeded = askA.isError === false && resA?.status === 'succeeded' && Boolean(resA?.output);
  record.assertions.A_artifactExists = record.partA.artifactExists === true;
  record.assertions.A_taskStatusSucceeded = taskA_pre?.status === 'succeeded' && taskA_pre?.attempts === 1;

  // 关闭 MCP 与面板，模拟服务下线
  await mcp.close(); mcp = null;
  await env.panel.close();
  step('A closed panel', { pidGone: true });

  // ---------- B. 重启后对账：已落盘结果、产物、幂等键必须一致 ----------
  const env2 = await openPanelOnRoot({ root, latencyMs: 8000 });
  env = env2;
  const mcp2 = startMcpProxy(env2);
  mcp = mcp2;
  await mcp2.init();
  const getPost = await mcp2.callTool('get_result', { taskId: taskA_id, limit: 4000 }, 15000);
  const taskA_post = readTasks(paths).find((t) => t.taskId === taskA_id);
  const postHash = sha256(canon(getPost.data));
  record.partA.resultKeys = resA ? Object.keys(resA) : null;
  record.resultDiffPreVsPost = diffDeep(resA, getPost.data);
  record.partB = {
    newPanel: { url: env2.url, port: env2.port, startedAt: env2.startedAt },
    getResult: { elapsedMs: getPost.elapsedMs, isError: getPost.isError, ok: getPost.data?.ok, status: getPost.data?.status, hash: postHash, matchesPreRestart: postHash === record.partA.resultHash },
    taskInDisk: taskBrief(taskA_post), taskHashPost: taskA_post ? sha256(canon(taskA_post)) : null, taskHashEqual: taskA_post ? sha256(canon(taskA_post)) === record.partA.taskHashPre : false,
    artifactExistsAfter: Boolean(record.partA.artifactPath && existsSync(record.partA.artifactPath)),
    artifactShaEqual: Boolean(record.partA.artifactPath && existsSync(record.partA.artifactPath) && sha256File(record.partA.artifactPath) === record.partA.artifactSha256),
    resultFileExistsAfter: Boolean(record.partA.mcpAsk.resultPath && existsSync(record.partA.mcpAsk.resultPath)),
    resultFileShaEqual: Boolean(record.partA.mcpAsk.resultPath && existsSync(record.partA.mcpAsk.resultPath) && sha256File(record.partA.mcpAsk.resultPath) === record.partA.resultFileSha256),
  };
  step('B post-restart reconcile', { hashMatch: record.partB.getResult.matchesPreRestart, taskHashEqual: record.partB.taskHashEqual, artifactShaEqual: record.partB.artifactShaEqual });
  record.assertions.B_resultHashStable = postHash === record.partA.resultHash;
  record.assertions.B_artifactHashStable = record.partB.artifactShaEqual === true;
  record.assertions.B_taskRecordUnchanged = record.partB.taskHashEqual === true;

  const dedup = await mcp2.callTool('ask_agent', { idempotencyKey: keyA, targetMemberId: 'mock-a', sessionId: 'exp3', title: '隔离实验3-结果回传A', prompt: '隔离实验：结果回传与服务重启对账（A 任务）。', waitMs: 0 }, 15000);
  record.partB.dedupAfterRestart = { isError: dedup.isError, ok: dedup.data?.ok, deduplicated: dedup.data?.deduplicated, taskId: dedup.data?.task?.taskId, sameTask: dedup.data?.task?.taskId === taskA_id };
  record.assertions.B_idempotencySurvivesRestart = dedup.isError === false && dedup.data?.deduplicated === true && dedup.data?.task?.taskId === taskA_id;
  step('B idempotency after restart', record.partB.dedupAfterRestart);

  // ---------- C. 在途任务 + 排队任务在“服务意外重启”后的对账 ----------
  const keyB = `exp3-B-${Date.now()}`, keyD = `exp3-D-${Date.now()}`;
  const askB = await mcp2.callTool('ask_agent', { idempotencyKey: keyB, targetMemberId: 'mock-a', sessionId: 'exp3', title: '隔离实验3-在途B', prompt: '隔离实验：在途任务 B（会被重启打断）。', waitMs: 0 }, 15000);
  const taskB_id = askB.data?.task?.taskId;
  await sleep(250);
  const askD = await mcp2.callTool('ask_agent', { idempotencyKey: keyD, targetMemberId: 'mock-a', sessionId: 'exp3', title: '隔离实验3-排队D', prompt: '隔离实验：排队任务 D（B 占用成员时应排队）。', waitMs: 0 }, 15000);
  const taskD_id = askD.data?.task?.taskId;
  await sleep(300);
  const beforeCrash = readTasks(paths);
  record.partC_preCrash = {
    B: { taskId: taskB_id, askStatus: askB.data?.task?.status },
    D: { taskId: taskD_id, askStatus: askD.data?.task?.status },
    disk: { B: taskBrief(beforeCrash.find((t) => t.taskId === taskB_id)), D: taskBrief(beforeCrash.find((t) => t.taskId === taskD_id)) },
  };
  record.assertions.C_queuedTaskWasQueuedBeforeCrash = (beforeCrash.find((t) => t.taskId === taskD_id)?.status === 'queued');
  step('C before crash', record.partC_preCrash.disk);

  // 模拟进程突然消失：先冻结旧实例的 driver 轮询（等价于旧进程已死，不再有任何内存回调写盘），再关闭 HTTP 服务
  env2.driver.readResult = async () => ({ status: 'running', elapsedMs: 0 });
  await mcp2.close(); mcp = null;
  await env2.panel.close();
  const afterKillOnDisk = readTasks(paths);
  record.partC_diskAfterKill = { B: taskBrief(afterKillOnDisk.find((t) => t.taskId === taskB_id)), D: taskBrief(afterKillOnDisk.find((t) => t.taskId === taskD_id)) };
  step('C disk right after kill', record.partC_diskAfterKill);

  // 重启面板（新 MockDriver，延迟 300ms）
  const env3 = await openPanelOnRoot({ root, latencyMs: 300 });
  env = env3;
  const mcp3 = startMcpProxy(env3);
  mcp = mcp3;
  await mcp3.init();
  await sleep(200);
  const afterRestart0 = readTasks(paths);
  const B0 = afterRestart0.find((t) => t.taskId === taskB_id);
  const D0 = afterRestart0.find((t) => t.taskId === taskD_id);
  record.partC_afterRestart0 = { panel: { url: env3.url, port: env3.port }, B: taskBrief(B0), B_full_error: B0?.error ?? null, D: taskBrief(D0) };
  step('C after restart (t+0.2s)', { B: record.partC_afterRestart0.B, D: record.partC_afterRestart0.D });

  await sleep(1500);
  const afterRestart15 = readTasks(paths);
  const B15 = afterRestart15.find((t) => t.taskId === taskB_id);
  const D15 = afterRestart15.find((t) => t.taskId === taskD_id);
  record.partC_afterRestart15 = { B: taskBrief(B15), D: taskBrief(D15) };
  step('C after restart (t+1.7s，未触发新请求)', { B: record.partC_afterRestart15.B, D: record.partC_afterRestart15.D });

  record.assertions.C_runningTaskMarkedFailedWithRestartError = B15?.status === 'failed' && Boolean(B15?.error);
  record.assertions.C_queuedTaskStuckWithoutNewTrigger = D15?.status === 'queued';

  // 再发 1 个新任务 E（waitMs=0），观察排队中的 D 是否被顺带调度
  const keyE = `exp3-E-${Date.now()}`;
  const askE = await mcp3.callTool('ask_agent', { idempotencyKey: keyE, targetMemberId: 'mock-a', sessionId: 'exp3', title: '隔离实验3-新任务E', prompt: '隔离实验：触发新一轮调度。', waitMs: 0 }, 15000);
  const taskE_id = askE.data?.task?.taskId;
  await sleep(1800);
  const afterE = readTasks(paths);
  record.partC_afterNewAsk = {
    E: taskBrief(afterE.find((t) => t.taskId === taskE_id)),
    D: taskBrief(afterE.find((t) => t.taskId === taskD_id)),
    B: taskBrief(afterE.find((t) => t.taskId === taskB_id)),
  };
  step('C after new ask E', record.partC_afterNewAsk);
  record.assertions.C_newAskTriggersStuckQueue = afterE.find((t) => t.taskId === taskD_id)?.status === 'succeeded';

  // 汇总任务数
  record.finalTaskCount = afterE.length;
  // 生产只读探活
  const health = await httpJson('http://127.0.0.1:7788/api/health');
  record.productionHealth = { status: health.status, ok: health.data?.ok, pid: health.data?.pid };
  record.assertions.productionPanelPidUnchanged = health.data?.pid === 30764;
  record.mcpStderr = mcp3.stderr.join('').slice(0, 300);
} catch (e) {
  record.error = { message: e?.message ?? String(e), stack: (e?.stack ?? '').split('\n').slice(0, 6).join('\n') };
  console.error('[exp3] ERROR', record.error);
} finally {
  try { await mcp?.close(); } catch { /* ignore */ }
  try { await env?.panel?.close(); } catch { /* ignore */ }
  record.finishedAt = new Date().toISOString();
  record.limits.push('“服务重启”通过关闭 createPanelServer 实例并新建实例模拟，不是 kill 进程；关闭前冻结了旧实例的 driver 轮询，避免已死进程的内存回调再写盘，效果等价于进程崩溃后的持久化现场。');
  record.limits.push('仅覆盖 TaskEngine 任务，不涉及 dynamic collab 的 requests/subtasks 对账（本轮未启用动态模块，动态路径留给后续阶段）。');
  record.limits.push('MockDriver 产物为模拟 Markdown 文件，未涉及真实 Agent 的桌面产物。');
  if (outDir) writeFileSync(join(outDir, 'exp3_restart.json'), JSON.stringify(record, null, 2), 'utf8');
  console.log('[exp3] DONE');
}
process.exit(0);