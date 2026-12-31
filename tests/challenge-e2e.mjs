#!/usr/bin/env node
/**
 * 两小时挑战综合端到端验证（不改动既有测试文件）：
 *  1. 自主求助与并行派活：list_agents 携带 cost/pool/resourceKey/lockState、
 *     ask_agents 可选 waitMs 自动带回结果、outputPath 自动生成、depth=1 拒绝、
 *     物理锁超时进入 unknown 态且无竞态（立即返回 status=unknown、abortConfirmed=false、
 *     阻断同 resourceKey 后续派发、不影响其他独立锁/CLI、probe/manual 可确定性恢复）。
 *  2. 会议室：3 方会议中 1 位成员故障/报错/超时，其余 2 位正常发言、
 *     EventBus room.* seq 严格单调递增、会议收尾 ended、返回简明 conclusion 与 failures/timeouts。
 *  3. 最小 MCP 入口与单文件产物：在无 config/collab.json 的空临时目录干净启动
 *     `node agent-collab.single.mjs mcp`，默认只暴露 5 个核心工具并完成全链路闭环；
 *     对产物做路径/密钥泄漏扫描。
 *  4. 成员配置中立：GenericCliDriver（kind: cli）真子进程执行、OpenAICompatibleDriver、
 *     桌面共享锁（desktop:global）严格串行（maxActive=1）且 API/CLI 无锁并发，config/collab.example.json 过 schema。
 *  5. 只读网页：源码与单文件模式 `/fleet.html` 与 `/room.html` 返回 200，
 *     `/api/formation/engine/batches`、`/api/formation/engine/locks`、`/api/rooms`、`/api/room` 数据齐全且含 conclusion。
 */
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { MemberBase } from '../src/drivers/MemberDriver.mjs';
import { createDrivers, GenericCliDriver } from '../src/drivers/factory.mjs';
import { isPidAlive } from '../src/drivers/GenericCliDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { Notifier } from '../src/notify/channels.mjs';
import { createPanelServer, sanitizePublicRoomMessage } from '../src/panel/server.mjs';
import { validateConfig } from '../src/configSchema.mjs';
import { LOCK_STATE, ResourceLockManager, invokeAgent, resolveAutoOutputPath } from '../src/core/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const BUNDLE = join(ROOT, 'agent-collab.single.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}${detail ? ` (${detail})` : ''}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

class PhysicalWindowDriver extends MemberBase {
  constructor(id, { latencyMs = 200, resourceKey, hang = false, tracker = null } = {}) {
    super({ id, kind: 'doubao', cost: 3, pool: 'gui', capabilities: ['text', 'file-write'], ...(resourceKey !== undefined ? { resourceKey } : {}) });
    this.latencyMs = latencyMs;
    this.hang = hang;
    this.tracker = tracker;
    this.working = false;
  }
  async health() { return { ok: true, detail: `${this.id} ok`, meta: { working: this.working } }; }
  async assign(task) {
    if (this.tracker) {
      this.tracker.active += 1;
      this.tracker.maxActive = Math.max(this.tracker.maxActive, this.tracker.active);
    }
    const handle = { handleId: `${this.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, assignedAt: Date.now() };
    this._jobs.set(handle.handleId, { task, doneAt: Date.now() + this.latencyMs, done: false, aborted: false });
    return handle;
  }
  async readResult(handle) {
    const j = this._jobs.get(handle?.handleId);
    if (!j) return { status: 'failed', message: 'missing handle' };
    if (j.aborted) return { status: 'failed', message: 'aborted' };
    if (this.hang || Date.now() < j.doneAt) return { status: 'running' };
    if (!j.done) {
      j.done = true;
      mkdirSync(dirname(j.task.outputPath), { recursive: true });
      writeFileSync(j.task.outputPath, JSON.stringify({ action: 'speak', content: `${this.id} 完成 ${j.task.title}` }), 'utf8');
      if (this.tracker) this.tracker.active = Math.max(0, this.tracker.active - 1);
    }
    return { status: 'done', artifactPath: j.task.outputPath, message: `${this.id} ok` };
  }
  async abort(handle) {
    const j = this._jobs.get(handle?.handleId);
    if (j && !j.done) {
      j.aborted = true;
      j.done = true;
      if (this.tracker) this.tracker.active = Math.max(0, this.tracker.active - 1);
    }
    // 物理窗口未确认停止，不带 confirmed: true
    return { ok: true, detail: '已停止跟踪（客户端侧任务可能仍在运行，需人工确认）' };
  }
}

class JsonSpeakMockDriver extends MemberBase {
  constructor(id, { fail = false, delayMs = 30, cost = 0.2, tracker = null } = {}) {
    super({ id, kind: 'mock', cost, pool: 'cli', capabilities: ['text', 'file-write'] });
    this.fail = fail;
    this.delayMs = delayMs;
    this.tracker = tracker;
  }
  async health() { return { ok: true, detail: `${this.id} ready` }; }
  async assign(task) {
    if (this.tracker) {
      this.tracker.active += 1;
      this.tracker.maxActive = Math.max(this.tracker.maxActive, this.tracker.active);
    }
    const handle = { handleId: `${this.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` };
    this._jobs.set(handle.handleId, { task, doneAt: Date.now() + this.delayMs, released: false });
    return handle;
  }
  async readResult(handle) {
    const j = this._jobs.get(handle?.handleId);
    if (!j) return { status: 'failed', message: 'missing' };
    if (Date.now() < j.doneAt) return { status: 'running' };
    if (this.tracker && !j.released) {
      j.released = true;
      this.tracker.active = Math.max(0, this.tracker.active - 1);
    }
    if (this.fail) return { status: 'failed', message: `${this.id} boom` };
    const text = JSON.stringify({ action: 'speak', content: `${this.id} 观点：支持轻量并行的最小方案。` });
    mkdirSync(dirname(j.task.outputPath), { recursive: true });
    writeFileSync(j.task.outputPath, text, 'utf8');
    return { status: 'done', artifactPath: j.task.outputPath, text };
  }
  async abort() { return { ok: true, confirmed: true, detail: 'aborted' }; }
}

class PlainTextRoomDriver extends MemberBase {
  constructor(id) {
    super({ id, kind: 'mock', cost: 0.1, pool: 'cli', capabilities: ['text', 'file-write'] });
  }
  async health() { return { ok: true, detail: 'ok' }; }
  async assign(task) {
    const handle = { handleId: `${this.id}-${Date.now()}` };
    this._jobs.set(handle.handleId, { task });
    return handle;
  }
  async readResult(handle) {
    const j = this._jobs.get(handle?.handleId);
    const text = '直接给出纯文本观点：建议先稳住核心并发与容错路径。';
    mkdirSync(dirname(j.task.outputPath), { recursive: true });
    writeFileSync(j.task.outputPath, text, 'utf8');
    return { status: 'done', artifactPath: j.task.outputPath, text };
  }
  async abort() { return { ok: true, confirmed: true, detail: 'ok' }; }
}

function connectMcp(cmd, args, env, cwd) {
  const proc = spawn(cmd, args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  const stderrChunks = [];
  proc.stderr.on('data', (d) => stderrChunks.push(String(d)));
  const rl = createInterface({ input: proc.stdout });
  const pending = new Map();
  let seq = 0;
  rl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    } catch { /* 非 JSON 行会破坏协议，交由测试断言 */ }
  });
  const rpc = (method, params) => new Promise((resolveRpc, rejectRpc) => {
    seq += 1;
    const id = seq;
    const timer = setTimeout(() => rejectRpc(new Error(`RPC timeout: ${method} (stderr=${stderrChunks.join('').slice(-200)})`)), 20000);
    pending.set(id, (msg) => { clearTimeout(timer); resolveRpc(msg); });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const callTool = async (name, toolArgs = {}) => {
    const res = await rpc('tools/call', { name, arguments: toolArgs });
    const text = res?.result?.content?.[0]?.text ?? '';
    let data = null;
    try { data = JSON.parse(text); } catch { /* ignore */ }
    return { isError: Boolean(res?.result?.isError), data, text };
  };
  const close = async () => {
    await new Promise((r) => {
      const t = setTimeout(() => { try { proc.kill(); } catch { /* ignore */ } r(); }, 2500);
      proc.once('exit', (code) => { clearTimeout(t); r(code); });
      try { proc.stdin.end(); } catch { /* ignore */ }
    });
  };
  return { proc, rpc, callTool, close, stderr: () => stderrChunks.join('') };
}

const TMP = mkdtempSync(join(tmpdir(), 'agent-collab-challenge-'));

try {
  console.log('\n[1] 配置中立与 GenericCliDriver 真子进程执行');
  {
    const exText = readFileSync(join(ROOT, 'config', 'collab.example.json'), 'utf8');
    const exErrs = validateConfig(JSON.parse(exText), exText);
    ok('config/collab.example.json 通过 schema 校验（0 未知键）', exErrs.length === 0, JSON.stringify(exErrs));

    const { drivers, skipped } = createDrivers([
      {
        id: 'cli-node',
        kind: 'cli',
        cost: 0.1,
        pool: 'cli',
        command: process.execPath,
        args: ['-e', 'console.log("CLI_OK:" + process.argv[1])', '{{prompt}}'],
        healthArgs: ['--version'],
      },
      {
        id: 'api-mocked-fetch',
        kind: 'openai-compatible',
        cost: 0.5,
        baseUrl: 'http://127.0.0.1:1/v1',
        model: 'demo-model',
        apiKeyEnv: 'NONEXISTENT_TEST_KEY',
      },
    ]);
    ok('factory 支持同时创建 generic cli 与 openai-compatible 驱动', drivers.length === 2 && skipped.length === 0);
    const cli = drivers[0];
    const h = await cli.health();
    ok('GenericCliDriver.health() 零 token 探活成功', h.ok === true, h.detail);
    const outPath = join(TMP, 'cli-out.md');
    const handle = await cli.assign({ taskId: 'cli-1', title: '测试标题', brief: 'hello-cli', outputPath: outPath });
    let r = null;
    for (let i = 0; i < 40; i += 1) {
      r = await cli.readResult(handle);
      if (r.status !== 'running') break;
      await sleep(30);
    }
    ok('GenericCliDriver 真实子进程输出落盘并返回 done', r?.status === 'done' && String(r.text).includes('CLI_OK:') && existsSync(outPath), r?.text);
  }

  console.log('\n[2] 核心一 & 核心二 & 只读网页（源码面板 + 物理锁无竞态 unknown + 会议室容错/conclusion）');
  let panel = null;
  let mcp = null;
  try {
    const tracker = { active: 0, maxActive: 0 };
    const sessionsRoot = join(TMP, 'sessions-main');
    const hangWin = new PhysicalWindowDriver('win-hang', { hang: true, resourceKey: 'desktop:hang' });
    const shA = new PhysicalWindowDriver('desk-a', { latencyMs: 180, resourceKey: 'desktop:shared', tracker });
    const shB = new PhysicalWindowDriver('desk-b', { latencyMs: 180, resourceKey: 'desktop:shared', tracker });
    const fastTracker = { active: 0, maxActive: 0 };
    const cliFast1 = new JsonSpeakMockDriver('cli-free-1', { delayMs: 260, cost: 0.1, tracker: fastTracker });
    const cliFast2 = new JsonSpeakMockDriver('cli-free-2', { delayMs: 260, cost: 0.1, tracker: fastTracker });
    const cliFail = new JsonSpeakMockDriver('cli-fail', { fail: true, delayMs: 40, cost: 0.1 });
    const plainSpeaker = new PlainTextRoomDriver('plain-free');
    const drivers = [cliFast1, cliFast2, cliFail, plainSpeaker, hangWin, shA, shB];

    const busRoomEvents = [];
    const controller = new CollabController({
      drivers,
      sessionsRoot,
      notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox-main.jsonl') }),
    });
    controller.events.on('*', (ev) => {
      if (String(ev?.type ?? '').startsWith('room.')) busRoomEvents.push(ev);
    });
    panel = createPanelServer({
      controller,
      driverSpecs: drivers.map((d) => ({
        id: d.id,
        kind: d.kind,
        cost: d.cost,
        pool: d.pool,
        enabled: true,
        ...(d.resourceKey !== undefined ? { resourceKey: d.resourceKey } : {}),
      })),
      sessionsRoot,
      configDir: join(TMP, 'cfg-main'),
      engineTimeoutMs: 8000,
      dynamicTickIntervalMs: 0,
    });
    const srv = await panel.listen(0);

    mcp = connectMcp(
      process.execPath,
      [join(ROOT, 'src', 'cli.mjs'), 'mcp', '--panel-url', srv.url],
      { ...process.env, AGENT_COLLAB_SESSIONS: sessionsRoot, AGENT_COLLAB_MCP_AUDIT_LOG: join(TMP, 'audit-main.jsonl') },
      ROOT,
    );
    await mcp.rpc('initialize', { protocolVersion: '2025-03-26' });
    const toolsRes = await mcp.rpc('tools/list', {});
    const tools = toolsRes.result?.tools ?? [];
    const toolNames = tools.map((t) => t.name);
    ok('最小 MCP 入口默认暴露恰好 5 个核心工具', toolNames.length === 5 && ['list_agents', 'ask_agents', 'get_task_status', 'start_room', 'get_room_status'].every((n) => toolNames.includes(n)), toolNames.join(','));
    const askDesc = tools.find((t) => t.name === 'ask_agents')?.description ?? '';
    ok('ask_agents 描述写清何时该用与何时不用', askDesc.includes('何时该用') && askDesc.includes('何时不用') && askDesc.includes('省') && askDesc.includes('交叉核对'));

    const roster = await mcp.callTool('list_agents', {});
    const c1 = roster.data?.agents?.find((a) => a.id === 'cli-free-1');
    const h1 = roster.data?.agents?.find((a) => a.id === 'win-hang');
    ok('list_agents 返回 cost/pool/resourceKey/lockState', c1?.cost === 0.1 && c1?.pool === 'cli' && h1?.resourceKey === 'desktop:hang' && h1?.lockState === 'idle', JSON.stringify({ c1: { cost: c1?.cost, pool: c1?.pool, lockState: c1?.lockState }, h1: { resourceKey: h1?.resourceKey, lockState: h1?.lockState } }));

    // ask_agents 带 waitMs 自动返回 + 并行耗时
    const t0 = Date.now();
    const wRes = await mcp.callTool('ask_agents', {
      waitMs: 5000,
      tasks: [
        { agentId: 'cli-free-1', title: '并行A', prompt: '输出A' },
        { agentId: 'cli-free-2', title: '并行B', prompt: '输出B' },
      ],
    });
    const wElapsed = Date.now() - t0;
    // 真并发改用夹具并发计数（maxActive===2）直接判定；墙钟只做上限兜底（CI 共享 runner 调度抖动曾把 260ms 任务拖到 741ms，580ms 阈值会误杀）
    ok('ask_agents(waitMs) 自动等到完成并带回两份结果（真并发且 outputPath 不泄本机绝对路径）', wRes.data?.done === true && wRes.data?.status === 'succeeded' && fastTracker.maxActive === 2 && wElapsed < 2500 && wRes.data?.subtasks?.every((s) => s.outputPath && !isAbsolute(s.outputPath) && existsSync(join(sessionsRoot, s.outputPath))), `elapsed=${wElapsed}ms maxActive=${fastTracker.maxActive}`);

    // 物理锁共享串行
    const shRes = await mcp.callTool('ask_agents', {
      waitMs: 5000,
      tasks: [
        { agentId: 'desk-a', title: '桌面A', prompt: 'A' },
        { agentId: 'desk-b', title: '桌面B', prompt: 'B' },
      ],
    });
    ok('桌面共享物理锁（desktop:shared）严格串行 maxActive=1', shRes.data?.status === 'succeeded' && tracker.maxActive === 1, `maxActive=${tracker.maxActive}`);

    // 负向实测：物理锁超时无竞态进入 unknown，状态如实报告 unknown + abortConfirmed=false + lockState=unknown
    hangWin.working = true;
    const unkRes = await mcp.callTool('ask_agents', {
      waitMs: 5000,
      tasks: [
        { agentId: 'win-hang', title: '挂死窗口', prompt: '不会完成', timeoutMs: 220 },
        { agentId: 'cli-free-1', title: '独立CLI', prompt: '不应受影响', timeoutMs: 3000 },
      ],
    });
    const uSub = unkRes.data?.subtasks?.find((s) => s.agentId === 'win-hang');
    const cSub = unkRes.data?.subtasks?.find((s) => s.agentId === 'cli-free-1');
    ok('物理锁超时立即进入 unknown 态且不拖垮并发 CLI（abortConfirmed=false）', unkRes.data?.status === 'partial' && uSub?.status === 'unknown' && uSub?.abortConfirmed === false && uSub?.lockState === LOCK_STATE.UNKNOWN && cSub?.status === 'succeeded', JSON.stringify({ batch: unkRes.data?.status, u: { status: uSub?.status, lockState: uSub?.lockState, abortConfirmed: uSub?.abortConfirmed }, c: cSub?.status }));

    const blockedRes = await mcp.callTool('ask_agents', {
      waitMs: 3000,
      tasks: [{ agentId: 'win-hang', title: '二次派发', prompt: '应被 unknown 挡住' }],
    });
    ok('unknown 锁挡住同 resourceKey 后续派发', blockedRes.data?.subtasks?.[0]?.error?.code === 'RESOURCE_LOCK_UNKNOWN');

    // 3 方会议：1 报错（cli-fail）+ 1 纯文本兜底（plain-free）+ 1 正常 JSON（cli-free-1）
    const rmStart = await mcp.callTool('start_room', {
      topic: '三方容错讨论验证',
      format: 'direct',
      passes: 1,
      members: [
        { agentId: 'cli-free-1', name: '席位甲' },
        { agentId: 'cli-fail', name: '席位乙' },
        { agentId: 'plain-free', name: '席位丙' },
      ],
    });
    const rmId = rmStart.data?.roomId;
    const rmDone = await mcp.callTool('get_room_status', { roomId: rmId, waitMs: 8000 });
    const rmEvents = busRoomEvents.filter((e) => e.roomId === rmId);
    const seqStrict = rmEvents.length > 0 && rmEvents.every((e, i) => e.seq === i + 1);
    ok('三方会议单点报错不拖垮全场，其余 2 席发言且纯文本兜底生效（speechCount 只计真实发言）', rmDone.data?.done === true && rmDone.data?.status === 'ended' && rmDone.data?.speechCount === 2 && String(rmDone.data?.conclusion).includes('席位甲') && String(rmDone.data?.conclusion).includes('席位丙'), `speechCount=${rmDone.data?.speechCount}, conclusion=${rmDone.data?.conclusion?.slice(0, 120)}`);
    ok('会议完成后仍保留 failures 留痕且 EventBus seq 严格递增', Array.isArray(rmDone.data?.failures) && rmDone.data.failures.length >= 1 && seqStrict, `failures=${rmDone.data?.failures?.length}, events=${rmEvents.length}`);

    // 只读网页验证
    const fleetRes = await fetch(`${srv.url}/fleet.html`);
    const fleetText = await fleetRes.text();
    const roomRes = await fetch(`${srv.url}/room.html`);
    const roomText = await roomRes.text();
    const batchesRes = await fetch(`${srv.url}/api/formation/engine/batches`).then((r) => r.json());
    const locksRes = await fetch(`${srv.url}/api/formation/engine/locks`).then((r) => r.json());
    const roomDetail = await fetch(`${srv.url}/api/room?id=${encodeURIComponent(rmId)}`).then((r) => r.json());
    ok('只读网页 /fleet.html 与 /room.html 200 且含批次/锁/会议结论视图', fleetRes.status === 200 && roomRes.status === 200 && fleetText.includes('/api/formation/engine/batches') && fleetText.includes('/api/rooms') && roomText.includes('brief-conclusion'));
    ok('只读接口返回持久化批次、unknown 锁与会议结论（无 driverId 泄漏）',
      batchesRes.ok === true
      && batchesRes.batches.length >= 3
      && locksRes.locks?.['desktop:hang']?.state === 'unknown'
      && Boolean(roomDetail.conclusion?.text)
      && (roomDetail.turns ?? []).every((t) => t.driverId === null)
      && (roomDetail.room?.participants ?? []).every((p) => !('driverId' in p))
      && !String(roomDetail.conclusion?.text ?? '').includes('cli-fail')
      && !JSON.stringify(roomDetail.room ?? {}).includes('cli-fail')
      && !JSON.stringify(roomDetail.events ?? []).includes('cli-fail'),
      JSON.stringify({ batches: batchesRes.batches?.length, lock: locksRes.locks?.['desktop:hang']?.state, conclusion: roomDetail.conclusion?.text }));
  } finally {
    if (mcp) await mcp.close();
    if (panel) await panel.close();
  }

  console.log('\n[3] 单文件产物干净启动（无 config/collab.json）与泄漏扫描');
  {
    ok('工作树内不存在 config/collab.json（缺配置构建负向条件）', !existsSync(join(ROOT, 'config', 'collab.json')));
    ok('agent-collab.single.mjs 产物存在', existsSync(BUNDLE));
    const bundleText = readFileSync(BUNDLE, 'utf8');
    const localUser = userInfo().username;
    const leakChecks = [
      ['Windows 个人用户路径（排除 Default/<user>）', /[A-Za-z]:[\\/]+Users[\\/]+(?!<user>|Default\b)[^\\/\s"']+/i.test(bundleText)],
      ['Unix 用户路径（排除 <user>）', /\/(?:Users|home)\/(?!<user>)[A-Za-z0-9._-]+\//i.test(bundleText)],
      ['当前系统用户名路径', localUser ? new RegExp(`[\\\\/]${localUser.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\\\/]`, 'i').test(bundleText) : false],
      ['OpenAI/DeepSeek sk- 密钥形态', /\bsk-[A-Za-z0-9]{16,}\b/.test(bundleText)],
      ['Bearer 真实令牌', /\bBearer\s+(?!\[REDACTED\])[A-Za-z0-9._-]{20,}/.test(bundleText)],
    ];
    for (const [label, leaked] of leakChecks) {
      ok(`产物无泄漏：${label}`, !leaked);
    }
    const envSecretNames = ['DEEPSEEK_API_KEY', 'JFLOW_API_KEY', 'OPENAI_API_KEY'];
    for (const nm of envSecretNames) {
      const val = process.env[nm];
      if (val && val.length >= 8) ok(`产物不含环境变量 ${nm} 值`, !bundleText.includes(val));
    }

    const isoDir = join(TMP, 'iso-mcp');
    mkdirSync(isoDir, { recursive: true });
    const isoBundle = join(isoDir, 'agent-collab.single.mjs');
    copyFileSync(BUNDLE, isoBundle);
    const isoMcp = connectMcp(
      process.execPath,
      [isoBundle, 'mcp'],
      { ...process.env, AGENT_COLLAB_PANEL_URL: '', AGENT_COLLAB_SESSIONS: join(isoDir, 'sessions'), AGENT_COLLAB_MCP_AUDIT_LOG: join(isoDir, 'mcp-audit.jsonl') },
      isoDir,
    );
    try {
      const init = await isoMcp.rpc('initialize', { protocolVersion: '2025-03-26' });
      const list = await isoMcp.rpc('tools/list', {});
      const names = (list.result?.tools ?? []).map((t) => t.name);
      ok('单文件空目录 mcp 干净启动并仅暴露 5 个核心工具', init.result?.serverInfo?.name === 'agent-collab-workspace' && names.length === 5, names.join(','));
      const la = await isoMcp.callTool('list_agents', {});
      ok('单文件 mcp list_agents 可用且含内嵌默认成员', !la.isError && Array.isArray(la.data?.agents) && la.data.agents.length >= 2);
      const batch = await isoMcp.callTool('ask_agents', {
        waitMs: 5000,
        tasks: [
          { agentId: 'mock-planner', prompt: '规划要点' },
          { agentId: 'mock-writer', prompt: '写作要点' },
        ],
      });
      ok('单文件 mcp ask_agents(waitMs) 闭环成功', batch.data?.done === true && batch.data?.status === 'succeeded');
      const room = await isoMcp.callTool('start_room', {
        topic: '单文件会议室冒烟',
        format: 'direct',
        passes: 1,
        members: ['mock-planner', 'mock-writer'],
      });
      const rDone = await isoMcp.callTool('get_room_status', { roomId: room.data?.roomId, waitMs: 5000 });
      ok('单文件 mcp start_room + get_room_status 闭环成功', Boolean(room.data?.roomId) && rDone.data?.done === true && rDone.data?.status === 'ended', JSON.stringify({ roomId: room.data?.roomId, done: rDone.data?.done, status: rDone.data?.status, speechCount: rDone.data?.speechCount, conclusion: rDone.data?.conclusion }));
    } finally {
      await isoMcp.close();
    }

    // 空字符串环境变量负向实测：AGENT_COLLAB_SESSIONS="" / AGENT_COLLAB_CONFIG="" / AGENT_COLLAB_PANEL_URL=""
    const isoEmpty = join(TMP, 'iso-empty-env');
    mkdirSync(isoEmpty, { recursive: true });
    const isoEmptyBundle = join(isoEmpty, 'agent-collab.single.mjs');
    copyFileSync(BUNDLE, isoEmptyBundle);
    const emptyEnvMcp = connectMcp(
      process.execPath,
      [isoEmptyBundle, 'mcp'],
      { ...process.env, AGENT_COLLAB_PANEL_URL: '', AGENT_COLLAB_CONFIG: '', AGENT_COLLAB_SESSIONS: '', AGENT_COLLAB_MCP_AUDIT_LOG: '' },
      isoEmpty,
    );
    try {
      const init2 = await emptyEnvMcp.rpc('initialize', { protocolVersion: '2025-03-26' });
      const list2 = await emptyEnvMcp.rpc('tools/list', {});
      const badUnknown = await emptyEnvMcp.callTool('ask_agents', { waitMs: 3000, tasks: [{ agentId: 'no-such-xyz', prompt: 'hi' }] });
      ok('空字符串环境变量不崩溃且无堆栈报错', init2.result?.serverInfo?.name === 'agent-collab-workspace' && (list2.result?.tools?.length ?? 0) === 5 && badUnknown.data?.subtasks?.[0]?.error?.code === 'MEMBER_OFFLINE' && !String(badUnknown.text).includes('at '), badUnknown.data?.subtasks?.[0]?.error?.message);
    } finally {
      await emptyEnvMcp.close();
    }
  }

  console.log('\n[4] 脱敏负向测试、重启回归、超时竞态/孤儿进程与 XSS/长报错防护');
  {
    // 4a. GET /api/room failures[].message / turns[].error 彻底脱敏
    const dirtyId = 'secret-vendor-driver-99';
    class DirtyFailDriver extends MemberBase {
      constructor() { super({ id: dirtyId, kind: 'mock', cost: 0.1, pool: 'cli', capabilities: ['text', 'file-write'] }); }
      async health() { return { ok: true, detail: 'ok' }; }
      async assign() { return { handleId: 'dirty-1' }; }
      async readResult() {
        return {
          status: 'failed',
          message: `driver ${dirtyId} failed reading C:\\Users\\alice\\secret\\file.txt and /home/alice/.ssh/key token=abc123456 sk-1234567890abcdef1234 Bearer secret_token_12345678`,
        };
      }
      async abort() { return { ok: true, confirmed: true, detail: 'ok' }; }
    }
    const sanitized = sanitizePublicRoomMessage(
      `boom ${dirtyId} C:\\Users\\alice\\secret\\key.pem /home/alice/.env sk-1234567890abcdef1234 Bearer secret_token_12345678`,
      { driverIds: [dirtyId] },
    );
    ok('sanitizePublicRoomMessage 剥离 driverId/路径/密钥/令牌', !sanitized.includes(dirtyId) && !sanitized.includes('alice') && !sanitized.includes('sk-1234567890abcdef1234') && !sanitized.includes('secret_token_12345678'), sanitized);

    const restartRoot = join(TMP, 'sessions-restart');
    const mkRestartPanel = () => {
      const ds = [
        new DirtyFailDriver(),
        new JsonSpeakMockDriver('peer-a', { delayMs: 80, cost: 0.1 }),
        new JsonSpeakMockDriver('peer-b', { delayMs: 80, cost: 0.1 }),
      ];
      const ctrl = new CollabController({
        drivers: ds,
        sessionsRoot: restartRoot,
        notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox-restart.jsonl') }),
      });
      return createPanelServer({
        controller: ctrl,
        driverSpecs: ds.map((d) => ({ id: d.id, kind: d.kind, cost: d.cost, pool: d.pool, enabled: true })),
        sessionsRoot: restartRoot,
        configDir: join(TMP, 'cfg-restart'),
        engineTimeoutMs: 8000,
        dynamicTickIntervalMs: 0,
      });
    };

    const p1 = mkRestartPanel();
    let persistedSubtaskId = '';
    let persistedRoomId = '';
    try {
      const s1 = await p1.listen(0);
      const b1 = await fetch(`${s1.url}/api/formation/engine/ask-batch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          waitMs: 5000,
          tasks: [
            { agentId: 'peer-a', title: '重启测试<script>alert(1)</script>', prompt: 'hello' },
            { agentId: 'peer-b', title: '重启测试B <img src=x onerror=alert(1)>', prompt: 'world' },
          ],
        }),
      }).then((r) => r.json());
      persistedSubtaskId = b1.subtasks?.[0]?.subtaskId ?? '';
      ok('重启前并发批次创建并完成', b1.done === true && b1.status === 'succeeded' && Boolean(persistedSubtaskId));

      const rm1 = await fetch(`${s1.url}/api/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: '脱敏与XSS测试 <script>alert(1)</script>',
          format: 'direct',
          passes: 1,
          members: [
            { name: '甲', driverId: dirtyId },
            { name: '乙', driverId: 'peer-a' },
            { name: '丙', driverId: 'peer-b' },
          ],
        }),
      }).then((r) => r.json());
      persistedRoomId = rm1.roomId;
      const rd1 = await fetch(`${s1.url}/api/room?id=${encodeURIComponent(persistedRoomId)}&waitMs=8000`).then((r) => r.json());
      const rdRaw = JSON.stringify(rd1);
      ok('GET /api/room 全文不含 driverId/个人路径/sk-/Bearer',
        !rdRaw.includes(dirtyId)
        && !rdRaw.includes('alice')
        && !rdRaw.includes('sk-1234567890abcdef1234')
        && !rdRaw.includes('secret_token_12345678')
        && (rd1.failures?.length ?? 0) >= 1,
        JSON.stringify(rd1.failures));
    } finally {
      await p1.close();
    }

    // 4b. 模拟重启面板进程：全新实例挂载同一 sessionsRoot
    const p2 = mkRestartPanel();
    try {
      const s2 = await p2.listen(0);
      const fleetJson = await fetch(`${s2.url}/api/fleet`).then((r) => r.json());
      const batchesJson = await fetch(`${s2.url}/api/formation/engine/batches`).then((r) => r.json());
      const roomJson = await fetch(`${s2.url}/api/room?id=${encodeURIComponent(persistedRoomId)}`).then((r) => r.json());
      const fleetPage = await fetch(`${s2.url}/fleet.html`).then((r) => r.text());
      const roomPage = await fetch(`${s2.url}/room.html`).then((r) => r.text());
      const depthRes = await fetch(`${s2.url}/api/formation/engine/ask-batch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ parentTaskId: persistedSubtaskId, tasks: [{ agentId: 'peer-a', prompt: 'nested' }] }),
      });
      const depthBody = await depthRes.json();
      ok('重启后 /api/fleet 与 /api/formation/engine/batches 保留并发记录', fleetJson.ok === true && (fleetJson.tasks?.length ?? 0) >= 2 && (fleetJson.lanes?.length ?? 0) >= 2 && (batchesJson.batches?.length ?? 0) >= 1, JSON.stringify({ fleetTasks: fleetJson.tasks?.length, lanes: fleetJson.lanes?.length, batches: batchesJson.batches?.length }));
      ok('重启后 /api/room 保留发言/conclusion/脱敏 failures', Boolean(roomJson.conclusion?.text) && (roomJson.failures?.length ?? 0) >= 1 && !JSON.stringify(roomJson).includes(dirtyId));
      ok('重启后 parentTaskId depth=1 拦截依然生效', depthRes.status === 409 && depthBody.code === 'HELP_DEPTH_EXCEEDED');
      ok('只读页面安全转义/防撑爆/无写操作按钮', fleetPage.includes('safeCls(') && fleetPage.includes('overflow-wrap: anywhere') && fleetPage.includes('<details><summary class="ro-err-sum">') && !fleetPage.includes('data-act="new-dispatch"') && !fleetPage.includes('<form') && roomPage.includes('overflow-wrap:anywhere'));
    } finally {
      await p2.close();
    }

    // 4c. 顽固子进程 + 孙子进程超时清理（0 孤儿）
    const gcPidFile = join(TMP, 'grandchild.pid');
    const stubbornCode = `
      const { spawn } = require('node:child_process');
      const { writeFileSync } = require('node:fs');
      process.on('SIGTERM', () => {});
      const gc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      writeFileSync(process.argv[1], String(gc.pid));
      setInterval(() => {}, 1000);
    `;
    const stubbornCli = new GenericCliDriver({
      id: 'stubborn-cli',
      kind: 'cli',
      command: process.execPath,
      args: ['-e', stubbornCode, gcPidFile],
      timeoutMs: 300,
    });
    const stHandle = await stubbornCli.assign({ taskId: 'st-1', title: 'stubborn', brief: '', outputPath: join(TMP, 'st.md') });
    let gcPid = 0;
    for (let i = 0; i < 40; i += 1) {
      if (existsSync(gcPidFile)) { gcPid = Number(readFileSync(gcPidFile, 'utf8').trim()); break; }
      await sleep(30);
    }
    const childPid = stHandle.pid;
    const ab = await stubbornCli.abort(stHandle);
    await sleep(150);
    const childAliveAfter = isPidAlive(childPid);
    const gcAliveAfter = gcPid > 0 ? isPidAlive(gcPid) : false;
    ok('GenericCliDriver abort 强杀忽略 SIGTERM 的子进程与孙子进程（0 孤儿）', ab.ok === true && ab.confirmed === true && !childAliveAfter && !gcAliveAfter, JSON.stringify({ childPid, gcPid, childAliveAfter, gcAliveAfter, ab }));

    // 4d. 物理锁慢 health(350ms) + 慢 abort(1800ms) + 短 timeout(220ms) 无竞态
    class SlowAbortWin extends MemberBase {
      constructor() { super({ id: 'slow-abort-win', kind: 'doubao', pool: 'gui', resourceKey: 'desktop:slow-abort', capabilities: ['text'] }); }
      async health() { await sleep(350); return { ok: true, detail: 'ready', meta: { working: true } }; }
      async assign() { return { handleId: 'sa-1' }; }
      async readResult() { return { status: 'running' }; }
      async abort() { await sleep(1800); return { ok: true, detail: '可能仍在运行' }; }
    }
    const saDriver = new SlowAbortWin();
    const saLocks = new ResourceLockManager();
    const saRes = await invokeAgent(
      saDriver,
      { agentId: saDriver.id, taskId: 'sa-t1', prompt: 'slow abort', timeoutMs: 220 },
      { sessionsRoot: join(TMP, 'sa-sessions'), resourceKey: 'desktop:slow-abort', locks: saLocks, pollIntervalMs: 30 },
    );
    ok('慢 health + 慢 abort 下物理锁仍稳健进入 unknown 且不放锁', saRes.status === 'unknown' && saRes.abortConfirmed === false && saLocks.get('desktop:slow-abort').state === LOCK_STATE.UNKNOWN);

    // 4e. kill 失败时进程仍存活 -> abort 返回 confirmed:false 且物理锁保持 unknown
    const unkillableCli = new GenericCliDriver({
      id: 'unkillable-cli',
      kind: 'cli',
      resourceKey: 'desktop:unkillable',
      command: process.execPath,
      args: ['-e', 'setInterval(() => {}, 1000)'],
      kill: () => false,
    });
    const ukLocks = new ResourceLockManager();
    const ukRes = await invokeAgent(
      unkillableCli,
      { agentId: unkillableCli.id, taskId: 'uk-t1', prompt: 'unkillable', timeoutMs: 180 },
      { sessionsRoot: join(TMP, 'uk-sessions'), resourceKey: 'desktop:unkillable', locks: ukLocks, pollIntervalMs: 30 },
    );
    // 手动清理测试进程避免残留
    for (const j of unkillableCli._jobs.values()) { try { process.kill(j.pid, 'SIGKILL'); } catch { /* ignore */ } }
    ok('kill 失败且进程存活时 abortConfirmed=false 且物理锁保持 unknown', ukRes.status === 'unknown' && ukRes.abortConfirmed === false && ukLocks.get('desktop:unkillable').state === LOCK_STATE.UNKNOWN);

    // 4f. ask-batch 未传 item.timeoutMs 时必须尊重驱动自身 timeoutMs（而非静默回退 300s）
    const slowCli = new GenericCliDriver({
      id: 'cli-short-cap',
      kind: 'cli',
      pool: 'cli',
      command: process.execPath,
      args: ['-e', 'setInterval(() => {}, 1000)'],
      timeoutMs: 250,
    });
    const capRoot = join(TMP, 'sessions-cap');
    const capCtrl = new CollabController({
      drivers: [slowCli],
      sessionsRoot: capRoot,
      notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox-cap.jsonl') }),
    });
    const capPanel = createPanelServer({
      controller: capCtrl,
      driverSpecs: [{ id: slowCli.id, kind: 'cli', pool: 'cli', timeoutMs: 250, enabled: true }],
      sessionsRoot: capRoot,
      configDir: join(TMP, 'cfg-cap'),
      engineTimeoutMs: 60000,
      dynamicTickIntervalMs: 0,
    });
    try {
      const capSrv = await capPanel.listen(0);
      const tCap0 = Date.now();
      const capRes = await fetch(`${capSrv.url}/api/formation/engine/ask-batch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ waitMs: 5000, tasks: [{ agentId: 'cli-short-cap', prompt: 'hang' }] }),
      }).then((r) => r.json());
      const capMs = Date.now() - tCap0;
      ok('ask-batch 未传 task.timeoutMs 时尊重 driver.timeoutMs 快速超时终止', capRes.done === true && capRes.subtasks?.[0]?.status === 'timeout' && capMs < 4000, `elapsed=${capMs}ms status=${capRes.subtasks?.[0]?.status}`);
    } finally {
      await capPanel.close();
    }

    // 4g. OpenAICompatibleDriver 形态（responseText + message 含路径）与 >4500 字截断产物不泄路径不双拼
    class OaiShapeDriver extends MemberBase {
      constructor(id, body) {
        super({ id, kind: 'openai-compatible', cost: 0.2, pool: 'cli', capabilities: ['text'] });
        this.body = body;
      }
      async health() { return { ok: true, detail: 'ok' }; }
      async assign(task) {
        const h = { handleId: `${this.id}-${Date.now()}` };
        this._jobs.set(h.handleId, { task });
        return h;
      }
      async readResult(handle) {
        const j = this._jobs.get(handle?.handleId);
        mkdirSync(dirname(j.task.outputPath), { recursive: true });
        writeFileSync(j.task.outputPath, this.body, 'utf8');
        return {
          status: 'done',
          message: `已生成 C:\\Users\\alice\\secret\\${j.task.taskId}.md`,
          responseText: this.body.slice(0, 4000),
          artifactPath: j.task.outputPath,
        };
      }
      async abort() { return { ok: true, confirmed: true, detail: 'ok' }; }
    }
    const oaiShort = await invokeAgent(
      new OaiShapeDriver('oai-short', '短正文回答：STM32 DMA2 不冲突。'),
      { agentId: 'oai-short', taskId: 'oai-s1', prompt: 'check' },
      { sessionsRoot: join(TMP, 'oai-sessions') },
    );
    const longBody = `头标-${'A'.repeat(4400)}-尾标`;
    const oaiLong = await invokeAgent(
      new OaiShapeDriver('oai-long', longBody),
      { agentId: 'oai-long', taskId: 'oai-l1', prompt: 'long' },
      { sessionsRoot: join(TMP, 'oai-sessions') },
    );
    ok('OpenAICompatibleDriver 形态输出无「已生成」/本机路径/双拼分隔符',
      oaiShort.status === 'succeeded'
      && oaiShort.text === '短正文回答：STM32 DMA2 不冲突。'
      && !oaiShort.text.includes('alice')
      && !oaiShort.text.includes('已生成')
      && !oaiShort.text.includes('\n\n---\n\n')
      && oaiLong.status === 'succeeded'
      && oaiLong.text === longBody
      && !oaiLong.text.includes('\n\n---\n\n'),
      JSON.stringify({ shortLen: oaiShort.text.length, longLen: oaiLong.text.length }));

    // 4h. GenericCliDriver promptMode:'stdin' 对秒退/ENOENT 不触发 EPIPE 崩溃；panel.close() 强杀子+孙进程
    const stdinFastExit = new GenericCliDriver({
      id: 'stdin-fast-exit',
      kind: 'cli',
      promptMode: 'stdin',
      command: process.execPath,
      args: ['-e', 'process.exit(0)'],
      timeoutMs: 2000,
    });
    const stdinMissing = new GenericCliDriver({
      id: 'stdin-missing',
      kind: 'cli',
      promptMode: 'stdin',
      command: 'definitely-no-such-binary-xyz-999',
      args: [],
      timeoutMs: 2000,
    });
    const stExitH = await stdinFastExit.assign({ taskId: 'se-1', brief: 'x'.repeat(65536), outputPath: join(TMP, 'se.md') });
    let stExitR = null;
    for (let i = 0; i < 40; i += 1) {
      stExitR = await stdinFastExit.readResult(stExitH);
      if (stExitR.status !== 'running') break;
      await sleep(30);
    }
    const stMissH = await stdinMissing.assign({ taskId: 'sm-1', brief: 'hello', outputPath: join(TMP, 'sm.md') });
    let stMissR = null;
    for (let i = 0; i < 40; i += 1) {
      stMissR = await stdinMissing.readResult(stMissH);
      if (stMissR.status !== 'running') break;
      await sleep(30);
    }
    const closeGcFile = join(TMP, 'close-gc.pid');
    const closeCli = new GenericCliDriver({
      id: 'close-kill-cli',
      kind: 'cli',
      command: process.execPath,
      args: ['-e', `const {spawn}=require('node:child_process');const {writeFileSync}=require('node:fs');const gc=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});writeFileSync(process.argv[1],String(gc.pid));setInterval(()=>{},1000);`, closeGcFile],
      timeoutMs: 10000,
    });
    const clRoot = join(TMP, 'sessions-close');
    const clPanel = createPanelServer({
      controller: new CollabController({
        drivers: [closeCli],
        sessionsRoot: clRoot,
        notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox-close.jsonl') }),
      }),
      driverSpecs: [{ id: closeCli.id, kind: 'cli', pool: 'cli', enabled: true }],
      sessionsRoot: clRoot,
      configDir: join(TMP, 'cfg-close'),
      engineTimeoutMs: 15000,
      dynamicTickIntervalMs: 0,
    });
    let clChildPid = 0;
    let clGcPid = 0;
    try {
      const clSrv = await clPanel.listen(0);
      await fetch(`${clSrv.url}/api/formation/engine/ask-batch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tasks: [{ agentId: 'close-kill-cli', prompt: 'stay alive' }] }),
      });
      for (let i = 0; i < 50; i += 1) {
        if (existsSync(closeGcFile)) { clGcPid = Number(readFileSync(closeGcFile, 'utf8').trim()); break; }
        await sleep(30);
      }
      for (const j of closeCli._jobs.values()) clChildPid = j.pid;
    } finally {
      await clPanel.close();
    }
    await sleep(150);
    ok('stdin 秒退/ENOENT 不崩溃且 panel.close() 强杀运行中子+孙进程（0 孤儿）',
      stExitR?.status === 'done'
      && stMissR?.status === 'failed'
      && clChildPid > 0
      && clGcPid > 0
      && !isPidAlive(clChildPid)
      && !isPidAlive(clGcPid),
      JSON.stringify({ stExit: stExitR?.status, stMiss: stMissR?.status, clChildPid, clGcPid }));

    // 4i. /api/formation/engine/batches、/api/fleet、/api/formation/engine/locks 脱敏验证
    class LeakyBatchDriver extends MemberBase {
      constructor() { super({ id: 'leaky-batch-drv', kind: 'mock', cost: 0.1, pool: 'cli', capabilities: ['text'] }); }
      async health() { return { ok: true, detail: 'ok' }; }
      async assign() { return { handleId: 'lb-1' }; }
      async readResult() {
        return { status: 'failed', message: 'boom at C:\\Users\\alice\\secret.txt sk-1234567890abcdef1234 Bearer secret_token_12345678' };
      }
      async abort() { return { ok: true, confirmed: true, detail: 'ok' }; }
    }
    const lkRoot = join(TMP, 'sessions-leak-api');
    const lkPanel = createPanelServer({
      controller: new CollabController({
        drivers: [new LeakyBatchDriver()],
        sessionsRoot: lkRoot,
        notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox-lk.jsonl') }),
      }),
      driverSpecs: [{ id: 'leaky-batch-drv', kind: 'mock', cost: 0.1, pool: 'cli', enabled: true }],
      sessionsRoot: lkRoot,
      configDir: join(TMP, 'cfg-lk'),
      engineTimeoutMs: 5000,
      dynamicTickIntervalMs: 0,
    });
    try {
      const lkSrv = await lkPanel.listen(0);
      await fetch(`${lkSrv.url}/api/formation/engine/ask-batch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ waitMs: 3000, tasks: [{ agentId: 'leaky-batch-drv', prompt: 'fail leaky' }] }),
      });
      const bPub = JSON.stringify(await fetch(`${lkSrv.url}/api/formation/engine/batches`).then((r) => r.json()));
      const fPub = JSON.stringify(await fetch(`${lkSrv.url}/api/fleet`).then((r) => r.json()));
      const lPub = JSON.stringify(await fetch(`${lkSrv.url}/api/formation/engine/locks`).then((r) => r.json()));
      const leaked = [bPub, fPub, lPub].some((s) =>
        /alice/i.test(s)
        || /sk-1234567890abcdef1234/.test(s)
        || /secret_token_12345678/.test(s)
        || /[A-Za-z]:\\\\/.test(s)
        || /[A-Za-z]:\//.test(s),
      );
      ok('/api/formation/engine/batches、/api/fleet、/api/formation/engine/locks 均 0 本机路径/0 密钥', !leaked, JSON.stringify({ bLen: bPub.length, fLen: fPub.length }));
    } finally {
      await lkPanel.close();
    }

    // 4j. 会议室尊重 driver.timeoutMs（挂死席位配 250ms 时快速跳过完结）
    class RoomHangDriver extends MemberBase {
      constructor() { super({ id: 'room-hang-250', kind: 'cli', cost: 0.1, pool: 'cli', capabilities: ['text'] }); this.timeoutMs = 250; }
      async health() { return { ok: true, detail: 'ok' }; }
      async assign() { return { handleId: 'rh-1' }; }
      async readResult() { return { status: 'running' }; }
      async abort() { return { ok: true, confirmed: true, detail: 'aborted' }; }
    }
    const rmCapRoot = join(TMP, 'sessions-room-cap');
    const rmCapDrivers = [
      new RoomHangDriver(),
      new JsonSpeakMockDriver('rm-ok-1', { delayMs: 40 }),
      new JsonSpeakMockDriver('rm-ok-2', { delayMs: 40 }),
    ];
    const rmCapPanel = createPanelServer({
      controller: new CollabController({
        drivers: rmCapDrivers,
        sessionsRoot: rmCapRoot,
        notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox-rmcap.jsonl') }),
      }),
      driverSpecs: rmCapDrivers.map((d) => ({ id: d.id, kind: d.kind, pool: d.pool, enabled: true, ...(d.timeoutMs ? { timeoutMs: d.timeoutMs } : {}) })),
      sessionsRoot: rmCapRoot,
      configDir: join(TMP, 'cfg-rmcap'),
      engineTimeoutMs: 60000,
      dynamicTickIntervalMs: 0,
    });
    try {
      const rcSrv = await rmCapPanel.listen(0);
      const tRc0 = Date.now();
      const rcStart = await fetch(`${rcSrv.url}/api/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: '短超时会议室验证',
          format: 'direct',
          passes: 1,
          members: [
            { name: '挂死席', driverId: 'room-hang-250' },
            { name: '正常甲', driverId: 'rm-ok-1' },
            { name: '正常乙', driverId: 'rm-ok-2' },
          ],
        }),
      }).then((r) => r.json());
      const rcDone = await fetch(`${rcSrv.url}/api/room?id=${encodeURIComponent(rcStart.roomId)}&waitMs=5000`).then((r) => r.json());
      const rcMs = Date.now() - tRc0;
      const rcEnded = (rcDone.events ?? []).some((e) => e.type === 'game.ended');
      ok('会议室尊重 driver.timeoutMs 快速跳过超时席位并完结',
        rcEnded && (rcDone.timeouts?.length ?? 0) >= 1 && rcMs < 5000 && Boolean(rcDone.conclusion?.text),
        `elapsed=${rcMs}ms timeouts=${rcDone.timeouts?.length}`);
    } finally {
      await rmCapPanel.close();
    }

    // 4k. 通过 node:vm 提取并执行 fleet.html / room.html 真实 esc() 与 safeCls() 防 XSS
    const extractHelpers = (html) => {
      const escM = html.match(/const esc = [^\n]+;/);
      const clsM = html.match(/const safeCls = [^\n]+;/);
      if (!escM || !clsM) throw new Error('missing esc or safeCls');
      const ctx = {};
      vm.createContext(ctx);
      vm.runInContext(`${escM[0]}\n${clsM[0]}\nglobalThis.esc = esc; globalThis.safeCls = safeCls;`, ctx);
      return { esc: ctx.esc, safeCls: ctx.safeCls };
    };
    const fh = extractHelpers(readFileSync(join(ROOT, 'src', 'panel', 'fleet.html'), 'utf8'));
    const rh = extractHelpers(readFileSync(join(ROOT, 'src', 'panel', 'room.html'), 'utf8'));
    const xssPayloads = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '" onmouseover="alert(1)',
      `${'超长错误'.repeat(150)}\n`.repeat(12),
    ];
    let xssOk = true;
    for (const payload of xssPayloads) {
      for (const h of [fh, rh]) {
        const e = h.esc(payload);
        const c = h.safeCls(payload);
        if (/<script|<img|"/i.test(e)) xssOk = false;
        if (/[^a-zA-Z0-9_-]/.test(c)) xssOk = false;
      }
    }
    ok('node:vm 实测 fleet.html 与 room.html 的 esc()/safeCls() 完全防御 XSS 与属性逃逸', xssOk);

    // 4l. ask-batch timeoutMs=1e12 不溢出 & signal abort 后 waitForResult 立即停止轮询
    const ovRoot = join(TMP, 'sessions-overflow');
    const ovCtrl = new CollabController({
      drivers: [new JsonSpeakMockDriver('ov-drv', { delayMs: 80 })],
      sessionsRoot: ovRoot,
      notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox-ov.jsonl') }),
    });
    const ovPanel = createPanelServer({
      controller: ovCtrl,
      driverSpecs: [{ id: 'ov-drv', kind: 'mock', pool: 'cli', enabled: true }],
      sessionsRoot: ovRoot,
      configDir: join(TMP, 'cfg-ov'),
      dynamicTickIntervalMs: 0,
    });
    try {
      const ovSrv = await ovPanel.listen(0);
      const ovRes = await fetch(`${ovSrv.url}/api/formation/engine/ask-batch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ waitMs: 3000, tasks: [{ agentId: 'ov-drv', prompt: 'no overflow', timeoutMs: 1e12 }] }),
      }).then((r) => r.json());
      ok('ask-batch 钳制超大 timeoutMs(1e12) 不触发 32-bit 溢出误超时', ovRes.done === true && ovRes.status === 'succeeded');
    } finally {
      await ovPanel.close();
    }

    let readCount = 0;
    class PollCountDriver extends MemberBase {
      constructor() { super({ id: 'poll-cnt', kind: 'mock', pool: 'cli', capabilities: ['text'] }); }
      async health() { return { ok: true, detail: 'ok' }; }
      async assign() { return { handleId: 'pc-1' }; }
      async readResult() { readCount += 1; return { status: 'running' }; }
      async abort() { return { ok: true, confirmed: true, detail: 'ok' }; }
    }
    const ac = new AbortController();
    const pcPromise = invokeAgent(
      new PollCountDriver(),
      { agentId: 'poll-cnt', taskId: 'pc-t1', prompt: 'abort me', timeoutMs: 5000, signal: ac.signal },
      { sessionsRoot: join(TMP, 'pc-sessions'), pollIntervalMs: 25 },
    );
    await sleep(90);
    ac.abort('cancelled');
    await pcPromise;
    const countAfterAbort = readCount;
    await sleep(160);
    ok('signal abort 后 waitForResult 立即停止后台轮询', readCount === countAfterAbort, `afterAbort=${countAfterAbort}, later=${readCount}`);

    // 4m. cost:0 免费成员不被误改成 cost:1（MemberDriver + agentCard + /api/formation/engine/roster + router 无 NaN）
    const freeDriver = new GenericCliDriver({
      id: 'free-zero-cost',
      kind: 'cli',
      cost: 0,
      pool: 'cli',
      command: process.execPath,
      args: ['-e', 'console.log("ok")'],
    });
    const paidDriver = new GenericCliDriver({
      id: 'paid-half-cost',
      kind: 'cli',
      cost: 0.5,
      pool: 'cli',
      command: process.execPath,
      args: ['-e', 'console.log("ok")'],
    });
    const zRoot = join(TMP, 'sessions-zero-cost');
    const zCtrl = new CollabController({
      drivers: [freeDriver, paidDriver],
      sessionsRoot: zRoot,
      notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox-z.jsonl') }),
    });
    const zPanel = createPanelServer({
      controller: zCtrl,
      driverSpecs: [
        { id: freeDriver.id, kind: 'cli', cost: 0, pool: 'cli', enabled: true },
        { id: paidDriver.id, kind: 'cli', cost: 0.5, pool: 'cli', enabled: true },
      ],
      sessionsRoot: zRoot,
      configDir: join(TMP, 'cfg-z'),
      dynamicTickIntervalMs: 0,
    });
    try {
      const zSrv = await zPanel.listen(0);
      const zRoster = await fetch(`${zSrv.url}/api/formation/engine/roster`).then((r) => r.json());
      const zItem = (zRoster.agents ?? []).find((a) => a.id === 'free-zero-cost');
      const zCard = zCtrl.agentDirectory?.get?.('free-zero-cost') ?? null;
      await zCtrl.probeDrivers();
      const zRoute = zCtrl.previewRoute({ taskId: 'z-t1', title: 'free route', brief: 'check', requiredCapabilities: ['text'] });
      ok('cost=0 免费成员在驱动/工牌/list_agents 中保持为 0 且路由优先无 NaN',
        freeDriver.cost === 0
        && zItem?.cost === 0
        && (!zCard || zCard.execution?.cost === 0)
        && zRoute.picked?.driver?.id === 'free-zero-cost'
        && Number.isFinite(zRoute.picked?.score),
        JSON.stringify({ drvCost: freeDriver.cost, rosterCost: zItem?.cost, cardCost: zCard?.execution?.cost, picked: zRoute.picked?.driver?.id, score: zRoute.picked?.score }));
    } finally {
      await zPanel.close();
    }

    // 4n. Bug 1/2/3/5/6/7/8/9/10 专项回归：幂等 outputPath + 保留 URL 脱敏 + 双锁同步 + mock 降权 + quick 快速失败 + fleet 含 ask_agent + compact list_agents
    {
      // Bug 1: resolveAutoOutputPath 相对 sessionsRoot 返回绝对路径且二次调用幂等、无双层嵌套
      const pFirst = resolveAutoOutputPath({ sessionsRoot: join(TMP, 'rel-base'), sessionId: 'batch-idemp', taskId: 's1' });
      const pSecond = resolveAutoOutputPath({ sessionsRoot: join(TMP, 'rel-base'), sessionId: 'batch-idemp', taskId: 's1', outputPath: pFirst });
      ok('resolveAutoOutputPath 始终返回绝对路径且幂等无双层嵌套',
        isAbsolute(pFirst) && pFirst === pSecond && !pSecond.includes('artifacts\\sessions\\') && !pSecond.includes('artifacts/sessions/'),
        JSON.stringify({ same: pFirst === pSecond, abs: isAbsolute(pFirst) }));

      // Bug 7: 脱敏正则保留 http:// / https:// URL，同时仍剥离 Windows/Unix 绝对路径
      const urlSan = sanitizePublicRoomMessage('无法连接调试端口 http://127.0.0.1:9225 与 https://api.example.com/v1；读取 C:\\Users\\alice\\secret.txt 失败', { driverIds: [] });
      ok('脱敏正则保留 http/https URL 且剥离本机路径',
        urlSan.includes('http://127.0.0.1:9225') && urlSan.includes('https://api.example.com/v1') && !urlSan.includes('alice') && urlSan.includes('[路径已脱敏]'),
        urlSan);

      // Bug 2 + 5 + 6 + 8 + 9 + 10 综合面板回归
      const regRoot = join(TMP, 'sessions-reg-10');
      const guiSlow = new PhysicalWindowDriver('gui-real', { latencyMs: 420, resourceKey: 'window:gui-real' });
      const mockCheap = new MockDriver({ id: 'mock-cheap', latencyMs: 30, cost: 0.1, capabilities: { text: 0.9, 'file-write': 0.9 } });
      const mockPeer = new MockDriver({ id: 'mock-peer', latencyMs: 30, cost: 0.2, capabilities: { text: 0.9, 'file-write': 0.9 } });
      const regDrivers = [mockCheap, mockPeer, guiSlow];
      const regCtrl = new CollabController({
        drivers: regDrivers,
        sessionsRoot: regRoot,
        notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox-reg10.jsonl') }),
      });
      await regCtrl.probeDrivers();
      // Bug 5: 真实成员（cost=3）默认优先于便宜 mock（cost=0.1），除非显式 preferDriverId 指向 mock
      const routeDefault = regCtrl.previewRoute({ taskId: 'r-def', title: 'real first', brief: 'x', requiredCapabilities: ['text'] });
      const routeExplicitMock = regCtrl.previewRoute({ taskId: 'r-mock', title: 'mock explicit', brief: 'x', requiredCapabilities: ['text'] }, [], 'mock-cheap');
      ok('默认路由真实成员优先于低价 mock，显式指定时仍可命中 mock',
        routeDefault.picked?.driver?.id === 'gui-real' && routeExplicitMock.picked?.driver?.id === 'mock-cheap',
        JSON.stringify({ def: routeDefault.picked?.driver?.id, explicit: routeExplicitMock.picked?.driver?.id }));

      const regPanel = createPanelServer({
        controller: regCtrl,
        driverSpecs: regDrivers.map((d) => ({
          id: d.id, kind: d.kind, cost: d.cost, pool: d.pool ?? (d.kind === 'mock' ? 'cli' : 'gui'), enabled: true,
          ...(d.resourceKey !== undefined ? { resourceKey: d.resourceKey } : {}),
        })),
        sessionsRoot: regRoot,
        configDir: join(TMP, 'cfg-reg10'),
        engineTimeoutMs: 10000,
        dynamicTickIntervalMs: 0,
      });
      try {
        const regSrv = await regPanel.listen(0);
        // Bug 10: compact=1 精简 list_agents 且真实成员排在 mock 之前并标 isMock:true
        const fullRoster = await fetch(`${regSrv.url}/api/formation/engine/roster`).then((r) => r.json());
        const compactRoster = await fetch(`${regSrv.url}/api/formation/engine/roster?compact=1`).then((r) => r.json());
        ok('roster compact=1 去掉 roles/modes、体积显著缩小且真实成员排在 isMock 之前',
          !('roles' in compactRoster)
          && !('modes' in compactRoster)
          && JSON.stringify(compactRoster).length < JSON.stringify(fullRoster).length
          && compactRoster.agents?.[0]?.id === 'gui-real'
          && compactRoster.agents?.[0]?.isMock === false
          && compactRoster.agents?.some((a) => a.id === 'mock-cheap' && a.isMock === true),
          JSON.stringify({ fullLen: JSON.stringify(fullRoster).length, compactLen: JSON.stringify(compactRoster).length, order: compactRoster.agents?.map((a) => a.id) }));

        // Bug 2: ask_agent 占用 GUI 时，/roster 同步报 lockState=locked 且并发 ask_agents 被互斥不抢占（串行执行）
        const ask1 = await fetch(`${regSrv.url}/api/formation/engine/ask`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ idempotencyKey: 'lock-sync-1', targetMemberId: 'gui-real', prompt: 'hold gui' }),
        }).then((r) => r.json());
        await sleep(80);
        const rosterDuring = await fetch(`${regSrv.url}/api/formation/engine/roster?compact=1`).then((r) => r.json());
        const healthDuring = await fetch(`${regSrv.url}/api/health`).then((r) => r.json());
        const guiDuring = (rosterDuring.agents ?? []).find((a) => a.id === 'gui-real');
        const batchWhileLocked = fetch(`${regSrv.url}/api/formation/engine/ask-batch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ waitMs: 5000, tasks: [{ agentId: 'gui-real', prompt: 'wait for gui' }] }),
        }).then((r) => r.json());
        const [resBatch] = await Promise.all([batchWhileLocked]);
        const ask1End = await fetch(`${regSrv.url}/api/formation/engine/result?id=${encodeURIComponent(ask1.task?.taskId)}`).then((r) => r.json());
        ok('双锁打通：ask_agent 占位时 /roster 同步显示 locked 且 ask_agents 串行排队不抢占',
          healthDuring.lock?.busy === true
          && guiDuring?.lockState === 'locked'
          && resBatch.done === true
          && resBatch.status === 'succeeded'
          && ask1End.status === 'succeeded',
          JSON.stringify({ healthBusy: healthDuring.lock?.busy, lockState: guiDuring?.lockState, batchStatus: resBatch.status, ask1Status: ask1End.status }));

        // Bug 6: batch-status 0 本机绝对路径（含 outputPath / artifacts / output）
        const bsRes = await fetch(`${regSrv.url}/api/formation/engine/batch-status?id=${encodeURIComponent(resBatch.taskId)}`).then((r) => r.json());
        const bsRaw = JSON.stringify(bsRes);
        const bsNoAbs = !/[A-Za-z]:\\\\/.test(bsRaw) && !/[A-Za-z]:\//.test(bsRaw) && !isAbsolute(String(bsRes.subtasks?.[0]?.outputPath ?? ''));
        ok('batch-status 严格脱敏（outputPath/artifacts/output 均不含本机绝对路径）', bsNoAbs, String(bsRes.subtasks?.[0]?.outputPath ?? ''));

        // Bug 9: /api/fleet 合并展示 ask_agent 派出的 ft-* 任务，且 fleet.html 含 unknown 解锁按钮、room.html 默认隐藏建房
        const fleetMerged = await fetch(`${regSrv.url}/api/fleet`).then((r) => r.json());
        const fHtml = await fetch(`${regSrv.url}/fleet.html`).then((r) => r.text());
        const rHtml = await fetch(`${regSrv.url}/room.html`).then((r) => r.text());
        ok('/api/fleet 合并 ask_agent ft-* 任务，fleet.html 含 unknown 释放按钮，room.html 默认只读隐藏建房',
          (fleetMerged.tasks ?? []).some((t) => t.taskId === ask1.task?.taskId)
          && fHtml.includes('释放卡死锁')
          && fHtml.includes('/api/formation/engine/locks/reset')
          && rHtml.includes('id="create-room" type="button" hidden')
          && rHtml.includes('ROOM_EDIT_MODE'));

        // Bug 8: start_room format=quick 配 mock 成员立即返回 INLINE_UNSUPPORTED（无重试、speechCount=0）
        const tQ0 = Date.now();
        const qStart = await fetch(`${regSrv.url}/api/rooms`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            topic: 'quick mock 立即失败校验',
            format: 'quick',
            passes: 1,
            members: [
              { name: '模拟甲', driverId: 'mock-cheap' },
              { name: '模拟乙', driverId: 'mock-peer' },
            ],
          }),
        }).then((r) => r.json());
        const qMcp = connectMcp(
          process.execPath,
          [join(ROOT, 'src', 'cli.mjs'), 'mcp', '--panel-url', regSrv.url],
          { ...process.env, AGENT_COLLAB_SESSIONS: regRoot, AGENT_COLLAB_MCP_AUDIT_LOG: join(TMP, 'audit-reg10.jsonl') },
          ROOT,
        );
        try {
          await qMcp.rpc('initialize', { protocolVersion: '2025-03-26' });
          const qStat = await qMcp.callTool('get_room_status', { roomId: qStart.roomId, waitMs: 5000 });
          const qMs = Date.now() - tQ0;
          const allInlineUnsup = (qStat.data?.failures ?? []).length >= 2
            && qStat.data.failures.every((f) => f.code === 'INLINE_UNSUPPORTED');
          ok('start_room format=quick 配不支持 inlineCapture 的成员立即 INLINE_UNSUPPORTED、无重试、speechCount=0',
            qStat.data?.done === true
            && qStat.data?.speechCount === 0
            && allInlineUnsup
            && qMs < 3000,
            JSON.stringify({ elapsedMs: qMs, speechCount: qStat.data?.speechCount, codes: qStat.data?.failures?.map((f) => f.code) }));
        } finally {
          await qMcp.close();
        }
      } finally {
        await regPanel.close();
      }
    }
  }
} finally {
  for (let i = 0; i < 15; i += 1) {
    try { rmSync(TMP, { recursive: true, force: true }); break; } catch { await sleep(100); }
  }
}

console.log('\n' + '='.repeat(50));
if (fail) {
  console.log(`失败 ${fail} 项：\n  - ${failures.join('\n  - ')}`);
  process.exit(1);
}
console.log(`全部通过：${pass} 项`);
