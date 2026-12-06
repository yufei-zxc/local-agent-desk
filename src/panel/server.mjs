#!/usr/bin/env node
/**
 * 面板后端 —— 把 CLI 里那几个动作变成可点的东西。
 *
 * 为什么要有面板：P2 的批准队列落在 approvals.json 里，只能靠 `cli approvals <目录>`
 * 一处处翻。真正要人做决策的时候，「哪几条在等我、批了会发生什么、谁会接单」
 * 必须在一屏里看完，否则人工闸门会被绕过（大家都嫌麻烦直接 --approve）。
 *
 * 设计取舍：
 *  - 零依赖：只用 node:http，不引入 express/vite。这个项目的定位是「随手能跑起来的验证件」，
 *    多一个依赖就多一个装不上的理由；
 *  - 只读优先：除 /api/decide 之外全部是 GET，且 decide 必须显式带 sessionId + taskIds；
 *  - 路径防护：sessionId 只允许 [0-9A-Za-z_-]，解析后还要再校验落在 sessionsRoot 内，
 *    防止 /api/session?dir=../../ 把任意目录的 approvals.json 读出来；
 *  - 同一会话串行：resume 会真派单，双击按钮不能跑两遍，用一个 Promise 锁挡住；
 *  - 前端是同目录 index.html，同源 fetch，不需要 CORS。
 */
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TASK_STATUS } from '../protocol/task.mjs';
import { ApprovalStore, APPROVAL_STATUS } from '../controller/approvals.mjs';
import { normalizeTask } from '../protocol/task.mjs';
import { embeddedAsset } from '../assets.mjs';
import { GuiLock, SseHub, JobRegistry, dispatch, forwardEvent, readArtifactFile } from './workbench.mjs';
import { PresetStore, PresetError, expandPlan, ROLES } from './presets.mjs';
import { AgentTaskStore } from './agentTasks.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ID_PATTERN = /^[0-9A-Za-z_-]{1,80}$/;
const MAX_BODY = 1024 * 1024;

// ------------------------------------------------------------------ 会话读取

/** 安全解析会话目录：id 白名单 + 落在 root 内，双重校验。 */
export function resolveSessionDir(sessionsRoot, id) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    const err = new Error(`非法会话 id：${id}`);
    err.status = 400;
    err.code = 'bad-session-id';
    throw err;
  }
  const root = resolve(sessionsRoot);
  const dir = resolve(root, id);
  if (dir !== root && !dir.startsWith(root + sep)) {
    const err = new Error(`会话目录越界：${id}`);
    err.status = 400;
    err.code = 'path-escape';
    throw err;
  }
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    const err = new Error(`会话不存在：${id}`);
    err.status = 404;
    err.code = 'not-found';
    throw err;
  }
  return dir;
}

function readJsonSafe(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

/** 读账本尾部 N 行（账本会一直长，全量读进来没必要）。 */
export function readLedgerTail(dir, limit = 80) {
  const path = join(dir, 'ledger.jsonl');
  if (!existsSync(path)) return [];
  const text = readFileSync(path, 'utf8');
  const lines = text.split('\n').filter(Boolean);
  return lines.slice(-limit).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return { step: 'unparsable', raw: line.slice(0, 200) };
    }
  });
}

/** 会话摘要：列表页要的字段，避免为每一行读全量 results。 */
export function summarizeSession(dir) {
  const meta = readJsonSafe(join(dir, 'meta.json')) ?? {};
  const results = readJsonSafe(join(dir, 'results.json')) ?? [];
  const approvals = readJsonSafe(join(dir, 'approvals.json')) ?? [];
  const counts = {
    total: results.length,
    accepted: results.filter((r) => r.accepted).length,
    pending: results.filter((r) => r.status === TASK_STATUS.PENDING).length,
    // 阻塞单列：它是「成员说卡住了」，不该混进 failed 让人以为做坏了。
    blocked: results.filter((r) => r.status === TASK_STATUS.BLOCKED).length,
    failed: results.filter((r) => !r.accepted
      && r.status !== TASK_STATUS.PENDING
      && r.status !== TASK_STATUS.BLOCKED).length,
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
    hasSummary: existsSync(join(dir, 'summary.md')),
    // 有产物但没 results.json 说明还在跑（或中断），前端据此显示「运行中/未完成」
    running: results.length === 0,
  };
}

export function listSessions(sessionsRoot) {
  if (!existsSync(sessionsRoot)) return [];
  return readdirSync(sessionsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && ID_PATTERN.test(d.name))
    .map((d) => join(sessionsRoot, d.name))
    .map(summarizeSession)
    .sort((a, b) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? '')));
}

/** 跨会话待审批队列：面板首屏就是这一坨。 */
export function listPendingApprovals(sessionsRoot) {
  const out = [];
  for (const s of listSessions(sessionsRoot)) {
    const store = new ApprovalStore(s.dir);
    for (const a of store.pending()) {
      out.push({
        sessionId: s.id,
        sessionDir: s.dir,
        objective: s.objective,
        ...a,
      });
    }
  }
  return out.sort((a, b) => String(a.requestedAt ?? '').localeCompare(String(b.requestedAt ?? '')));
}

// ------------------------------------------------------------------ HTTP 工具

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) {
      const err = new Error('请求体过大');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const err = new Error('请求体不是合法 JSON');
    err.status = 400;
    throw err;
  }
}

// ------------------------------------------------------------------ 服务

/**
 * @param {object} opts
 * @param {import('../controller/CollabController.mjs').CollabController} opts.controller
 * @param {string} opts.sessionsRoot
 * @param {(msg: object) => void} [opts.log]
 */
export function createPanelServer(opts) {
  const { controller, sessionsRoot } = opts;
  const log = opts.log ?? (() => {});
  /** 同一会话的 resume 串行锁：双击「批准并续跑」不能跑两遍。 */
  const locks = new Map();

  // ---- 方案 / 团队预设。落盘位置默认跟会话根走，CLI 会显式指到 config/presets.json。
  const driverKindOf = (id) => controller.drivers.find((d) => d.id === id)?.kind ?? null;
  const presets = new PresetStore(opts.presetsPath ?? join(sessionsRoot, '.presets.json'), { log, driverKindOf });

  // ---- S1 工作台：GUI 派单锁 / SSE bus / 后台任务登记（编排核心零改动）
  const hub = new SseHub({ pingMs: opts.ssePingMs ?? 15000, log });
  const lock = new GuiLock(join(sessionsRoot, '.gui-lock.json'), {
    log,
    onChange: (snap) => hub.broadcast('job.phase', { sessionId: snap.sessionId ?? null, phase: snap.busy ? 'lock' : 'unlock', lock: snap }),
  });
  lock.init();
  const jobs = new JobRegistry(hub, { log });
  hub.start();
  // 豆包自己的执行步骤进度（与派给成员的 session 任务是两回事，分开存）
  const agentTasks = new AgentTaskStore(opts.agentTasksPath ?? join(sessionsRoot, '.agent-tasks.json'), {
    log,
    onChange: (run) => hub.broadcast('agentTasks.updated', { runId: run.id, progress: run.progress }),
  });
  // 包一层 onEvent：原有回调（CLI 打印等）照常先跑，工作台只追加转发，不改核心。
  const prevEvent = controller.onEvent;
  controller.onEvent = (evt) => {
    prevEvent(evt);
    forwardEvent(evt, { controller, jobs, hub, lock, log });
  };

  function withLock(key, fn) {
    const prev = locks.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    // 记住结果链条但不让异常冒泡成未处理拒绝
    locks.set(key, next.catch(() => {}));
    return next;
  }

  async function handleApi(req, res, url) {
    const { pathname } = url;
    const q = url.searchParams;

    if (req.method === 'GET' && pathname === '/api/health') {
      // pid 供启动器做存活校验：只认端口指纹会在进程将死时误判（复审 Q6）。
      return sendJson(res, 200, { ok: true, pid: process.pid, sessionsRoot, at: new Date().toISOString(), lock: lock.snapshot() });
    }

    if (req.method === 'GET' && pathname === '/api/lock') {
      return sendJson(res, 200, lock.snapshot());
    }

    if (req.method === 'GET' && pathname === '/api/stream') {
      hub.add(req, res);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/artifact') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      const r = readArtifactFile(dir, q.get('taskId'));
      if (r.headers) {
        res.writeHead(r.status, r.headers);
        return res.end(r.body);
      }
      return sendJson(res, r.status, r.payload);
    }

    // ---- 任务执行进度（豆包自己的拆解与完成状态） -------------------------
    if (req.method === 'GET' && pathname === '/api/agent-tasks') {
      const id = q.get('id');
      if (id) {
        const run = agentTasks.getRun(id);
        if (!run) return sendJson(res, 404, { error: `批次不存在：${id}` });
        return sendJson(res, 200, { run });
      }
      return sendJson(res, 200, { runs: agentTasks.listRuns(), current: agentTasks.currentRun() });
    }
    if (req.method === 'POST' && pathname === '/api/agent-tasks') {
      const body = await readBody(req);
      const run = agentTasks.push(body);
      log({ at: new Date().toISOString(), action: 'agent-tasks-push', runId: run.id, percent: run.progress.percent });
      return sendJson(res, 200, { ok: true, run });
    }
    if (req.method === 'POST' && pathname === '/api/agent-tasks/status') {
      const body = await readBody(req);
      const run = agentTasks.setStatus(String(body.runId ?? ''), String(body.taskId ?? ''), body.status, body.detail);
      return sendJson(res, 200, { ok: true, run });
    }

    // ---- 方案 / 团队预设 -------------------------------------------------
    if (req.method === 'GET' && pathname === '/api/presets') {
      return sendJson(res, 200, {
        teams: presets.listTeams(),
        plans: presets.listPlans(),
        roles: ROLES,
        // 前端「选产品」下拉的可选项：只列真实注册进来的成员，不硬编码
        products: controller.drivers.map((d) => ({ id: d.id, kind: d.kind })),
        presetsPath: presets.path,
      });
    }

    if (req.method === 'GET' && pathname === '/api/teams') {
      return sendJson(res, 200, { teams: presets.listTeams() });
    }
    if (req.method === 'POST' && pathname === '/api/teams') {
      const body = await readBody(req);
      const team = presets.upsertTeam(body);
      log({ at: new Date().toISOString(), action: 'team-saved', teamId: team.id });
      return sendJson(res, 200, { ok: true, team });
    }
    if (req.method === 'DELETE' && pathname === '/api/teams') {
      const gone = presets.deleteTeam(q.get('id'));
      if (!gone) return sendJson(res, 404, { error: `团队不存在：${q.get('id')}` });
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/plans') {
      return sendJson(res, 200, { plans: presets.listPlans() });
    }
    if (req.method === 'POST' && pathname === '/api/plans') {
      const body = await readBody(req);
      const plan = presets.upsertPlan(body);
      log({ at: new Date().toISOString(), action: 'plan-saved', planId: plan.id });
      return sendJson(res, 200, { ok: true, plan });
    }
    if (req.method === 'DELETE' && pathname === '/api/plans') {
      const gone = presets.deletePlan(q.get('id'));
      if (!gone) return sendJson(res, 404, { error: `方案不存在：${q.get('id')}` });
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/plans/clone') {
      const body = await readBody(req);
      const plan = presets.clonePlan(String(body.srcId ?? ''), String(body.id ?? ''), body.name);
      return sendJson(res, 200, { ok: true, plan });
    }

    /** 展开预览：让人在派单前看清「这份方案会下发成什么」，不建会话、不派单。 */
    if (req.method === 'GET' && pathname === '/api/plan-preview') {
      const plan = presets.getPlan(q.get('id'));
      if (!plan) return sendJson(res, 404, { error: `方案不存在：${q.get('id')}` });
      const team = plan.teamId ? presets.getTeam(plan.teamId) : null;
      // 没有模板任务时也要能预览：用户点预览就是想看「会注入什么」，
      // 这时候报错等于把唯一想看的东西藏起来。用一条示例任务兜底并显式标注。
      const sample = !plan.tasks?.length;
      const seed = sample
        ? { tasks: [{ title: '（示例任务）', brief: '（这里换成你派单时填的指令）' }] }
        : {};
      const out = expandPlan(plan, team, seed, { driverKindOf });
      return sendJson(res, 200, { planId: plan.id, teamId: team?.id ?? null, sample, ...out });
    }

    if (req.method === 'POST' && pathname === '/api/dispatch') {
      let body = await readBody(req);
      // 选了方案就先展开成任务契约，再走原有派单链路。
      // 展开在这里做而不是塞进 workbench.dispatch：派单核心一行不改，减少与待合并修复的冲突面。
      if (body && typeof body === 'object' && body.planId) {
        const plan = presets.getPlan(String(body.planId));
        if (!plan) return sendJson(res, 404, { error: `方案不存在：${body.planId}`, field: 'planId' });
        const teamId = body.teamId ?? plan.teamId;
        const team = teamId ? presets.getTeam(String(teamId)) : null;
        if (teamId && !team) return sendJson(res, 404, { error: `团队不存在：${teamId}`, field: 'teamId' });
        try {
          body = { ...expandPlan(plan, team, body, { driverKindOf }), sessionLabel: body.sessionLabel };
        } catch (error) {
          if (error instanceof PresetError) return sendJson(res, 400, { error: error.message, field: error.field });
          throw error;
        }
        log({ at: new Date().toISOString(), action: 'dispatch-plan', planId: plan.id, teamId: team?.id ?? null });
      }
      // 派单前强制探活一轮：health 缓存为空时路由按「未探活可用」只降权 0.75，
      // cost 最低的未校准成员仍会胜出（2026-12-06 实测 dsh 跑一半报选择器未校准）。
      // 这里先探活，让不合格成员落到「探活失败」硬约束上被真淘汰。
      await controller.probeDrivers();
      const r = dispatch({ controller, sessionsRoot, lock, jobs, hub, log }, body);
      return sendJson(res, r.status, r.payload);
    }

    if (req.method === 'GET' && pathname === '/api/sessions') {
      return sendJson(res, 200, { sessions: listSessions(sessionsRoot) });
    }

    if (req.method === 'GET' && pathname === '/api/approvals') {
      return sendJson(res, 200, { pending: listPendingApprovals(sessionsRoot) });
    }

    if (req.method === 'GET' && pathname === '/api/drivers') {
      const probes = await controller.probeDrivers();
      return sendJson(res, 200, { drivers: probes });
    }

    if (req.method === 'GET' && pathname === '/api/session') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      const meta = readJsonSafe(join(dir, 'meta.json')) ?? {};
      const store = new ApprovalStore(dir);
      const approvals = store.list();
      return sendJson(res, 200, {
        ...summarizeSession(dir),
        meta,
        tasks: readJsonSafe(join(dir, 'tasks.json')) ?? [],
        results: readJsonSafe(join(dir, 'results.json')) ?? [],
        approvals,
        pending: approvals.filter((a) => a.status === APPROVAL_STATUS.PENDING),
        ledger: readLedgerTail(dir, Number(q.get('tail') ?? 80)),
        summary: readTextSafe(join(dir, 'summary.md')),
        plan: readTextSafe(join(dir, 'plan.md')),
      });
    }

    if (req.method === 'GET' && pathname === '/api/route') {
      const dir = resolveSessionDir(sessionsRoot, q.get('id'));
      const taskId = q.get('taskId');
      const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
      const raw = tasks.find((t) => t.taskId === taskId);
      if (!raw) return sendJson(res, 404, { error: `会话里没有任务 ${taskId}` });
      const task = normalizeTask(raw, { workspaceRoot: dir, strictAbsolute: true });
      const decision = controller.previewRoute(task);
      return sendJson(res, 200, {
        taskId,
        picked: decision.picked
          ? {
              driverId: decision.picked.driver.id,
              score: decision.picked.score,
              fit: decision.picked.fit,
              availability: decision.picked.availability,
              cost: decision.picked.cost,
              healthOk: decision.picked.health?.ok ?? null,
              healthDetail: decision.picked.health?.detail ?? null,
            }
          : null,
        ranked: decision.ranked,
        rejected: decision.rejected,
      });
    }

    if (req.method === 'POST' && pathname === '/api/decide') {
      const body = await readBody(req);
      const dir = resolveSessionDir(sessionsRoot, body.sessionId);
      const taskIds = Array.isArray(body.taskIds) ? body.taskIds.filter((t) => typeof t === 'string') : [];
      const decision = body.decision === 'reject' ? 'reject' : 'approve';
      if (!taskIds.length) return sendJson(res, 400, { error: '需要至少一个 taskId' });

      // 只批准、不续跑：给「我不想现在跑，先把决定记下来」留个出口
      if (body.resume === false) {
        const store = new ApprovalStore(dir);
        const tasks = readJsonSafe(join(dir, 'tasks.json')) ?? [];
        const applied = [];
        for (const taskId of taskIds) {
          const task = tasks.find((t) => t.taskId === taskId);
          applied.push(store.decide(taskId, {
            decision,
            note: body.note ?? null,
            decidedBy: body.decidedBy ?? 'panel',
            task,
          }));
        }
        log({ at: new Date().toISOString(), action: 'decide-only', dir, taskIds, decision });
        return sendJson(res, 200, { ok: true, resumed: false, applied });
      }

      const result = await withLock(dir, () => controller.resume({
        sessionDir: dir,
        decisions: taskIds.map((taskId) => ({
          taskId,
          decision,
          decidedBy: body.decidedBy ?? 'panel',
          note: body.note ?? null,
        })),
      }));
      log({ at: new Date().toISOString(), action: 'decide+resume', dir, taskIds, decision });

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
          routing: r.routing ?? null,
        })),
        pendingApprovals: result.pendingApprovals?.length ?? 0,
        summaryPath: result.summaryPath,
      });
    }

    return sendJson(res, 404, { error: `未知接口 ${req.method} ${pathname}` });
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      return await serveStatic(req, res, url);
    } catch (error) {
      const status = error.status ?? 500;
      if (status >= 500) log({ at: new Date().toISOString(), error: error.message, path: url.pathname });
      return sendJson(res, status, { error: error.message, code: error.code ?? null, field: error.field ?? null });
    }
  });

  async function serveStatic(req, res, url) {
    const name = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    // 静态文件同样做白名单：只允许 panel 目录下的已知文件
    if (!/^[\w.-]+$/.test(name)) {
      return sendJson(res, 400, { error: '非法路径' });
    }
    const file = join(HERE, name);
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }[extname(name)] ?? 'application/octet-stream';
    if (!file.startsWith(resolve(HERE)) || !existsSync(file) || !statSync(file).isFile()) {
      // 单文件分发时磁盘上没有 panel 目录，回退内嵌页（白名单校验已在上面做过）
      const emb = embeddedAsset(`panel/${name}`);
      if (emb == null) return sendJson(res, 404, { error: `未找到 ${name}` });
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      return res.end(emb);
    }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    createReadStream(file).pipe(res);
  }

  return {
    server,
    sessionsRoot,
    /** S1 工作台组件暴露给测试/冒烟：锁快照、SSE 连接数、后台任务登记。 */
    workbench: { hub, lock, jobs, presets, agentTasks },
    /** @param {number} [port] 0 表示随机端口（测试用） */
    listen(port = 7788, host = '127.0.0.1') {
      return new Promise((ok, fail) => {
        server.once('error', fail);
        server.listen(port, host, () => {
          server.removeListener('error', fail);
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
    },
  };
}

function readTextSafe(path) {
  if (!existsSync(path)) return '';
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}
