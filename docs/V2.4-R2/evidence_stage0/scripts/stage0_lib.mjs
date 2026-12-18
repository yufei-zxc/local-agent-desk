// V2.4-R2 阶段 0 隔离实验公共库（不修改仓库任何文件；所有数据写入系统临时目录）
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

export const REPO = 'C:/Users/Lenovo/.dsh/agent-collab';
const mod = async (rel) => import(pathToFileURL(REPO + '/' + rel).href);
const { createPanelServer } = await mod('src/panel/server.mjs');
const { CollabController } = await mod('src/controller/CollabController.mjs');
const { MockDriver } = await mod('src/drivers/MockDriver.mjs');
const { Notifier } = await mod('src/notify/channels.mjs');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const sha256File = (p) => sha256(readFileSync(p));
export const canon = (v) => JSON.stringify(sortObj(v));
function sortObj(v) {
  if (Array.isArray(v)) return v.map(sortObj);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = sortObj(v[k]);
    return o;
  }
  return v;
}

/**
 * 创建隔离面板环境（系统临时目录 + 随机端口 + MockDriver）
 */
export async function makeEnv({ name, latencyMs = 300, tag = '' }) {
  const root = mkdtempSync(join(tmpdir(), `v24r2-${name}-`));
  return openPanelOnRoot({ root, latencyMs, tag });
}

/** 在已有隔离目录上（重新）打开面板，用于模拟“服务重启” */
export async function openPanelOnRoot({ root, latencyMs = 300, tag = '', memberId = 'mock-a' }) {
  const sessionsRoot = join(root, 'sessions');
  mkdirSync(sessionsRoot, { recursive: true });
  const cfgPath = join(root, 'v23.json');
  if (!existsSync(cfgPath)) writeFileSync(cfgPath, JSON.stringify({ enabled: false }), 'utf8');
  const teamsPath = join(root, 'teams.json');
  const rolesPath = join(root, 'roles.json');
  if (!existsSync(teamsPath)) writeFileSync(teamsPath, JSON.stringify({ version: 1, teams: [{ id: 'basic-default', name: '基础编队（默认）', status: 'template', version: 1, slots: [] }] }), 'utf8');
  if (!existsSync(rolesPath)) writeFileSync(rolesPath, JSON.stringify({ version: 1, roles: [] }), 'utf8');
  const driver = new MockDriver({ id: memberId, latencyMs, capabilities: { 'file-write': 0.9, analysis: 0.8 } });
  const notifier = new Notifier({ channels: [{ type: 'json' }], outboxPath: join(root, 'outbox.jsonl') });
  const controller = new CollabController({ drivers: [driver], sessionsRoot, notifier });
  const paths = {
    root, sessionsRoot, configDir: root, rolesPath, teamsPath,
    agentsPath: join(root, 'agents.json'), enginePath: join(root, 'tasks.json'),
    workflowsPath: join(root, 'workflows.json'), workspaceRoot: root,
    presetsPath: join(root, 'presets.json'), v23ConfigPath: cfgPath,
    dynamicDir: join(sessionsRoot, '.formation', 'dynamic'),
    resultsDir: join(sessionsRoot, '.formation', 'results'),
  };
  const panel = createPanelServer({
    controller, sessionsRoot, configDir: root, rolesPath, teamsPath,
    agentsPath: paths.agentsPath, enginePath: paths.enginePath,
    workflowsPath: paths.workflowsPath, workspaceRoot: root, presetsPath: paths.presetsPath,
    v23ConfigPath: cfgPath, dynamicDir: paths.dynamicDir,
    notifyChannels: [{ type: 'json' }],
    driverSpecs: [{ id: memberId, kind: 'mock', enabled: true, capabilities: driver.capabilities }],
  });
  const { url } = await panel.listen(0);
  const port = Number(new URL(url).port);
  if (port === 7788) throw new Error('随机端口撞上生产端口 7788，拒绝运行');
  return { root, paths, url, port, panel, driver, latencyMs, tag, startedAt: new Date().toISOString(), startedAtMs: Date.now() };
}

/** 启动隔离 MCP 代理（复制一份 mcp-server.mjs 到临时目录，避免写生产 logs/mcp-calls.jsonl） */
export function startMcpProxy(env) {
  const proxyDir = join(env.root, 'proxy');
  const proxyMcp = join(proxyDir, 'src', 'mcp', 'mcp-server.mjs');
  mkdirSync(join(proxyDir, 'src', 'mcp'), { recursive: true });
  mkdirSync(join(proxyDir, 'logs'), { recursive: true });
  const src = join(REPO, 'src', 'mcp', 'mcp-server.mjs');
  copyFileSync(src, proxyMcp);
  const srcSha = sha256File(src);
  const copySha = sha256File(proxyMcp);
  if (srcSha !== copySha) throw new Error('MCP 代理副本哈希不一致');
  const child = spawn(process.execPath, [proxyMcp], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, AGENT_COLLAB_PANEL_URL: env.url, AGENT_COLLAB_SESSIONS: env.paths.sessionsRoot },
  });
  const rl = createInterface({ input: child.stdout });
  const pending = new Map();
  let nextId = 1;
  rl.on('line', (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return; }
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); p(msg); }
  });
  const stderr = [];
  child.stderr.on('data', (d) => stderr.push(String(d)));
  const rpc = (method, params, timeoutMs = 20000) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`rpc timeout: ${method} (${timeoutMs}ms)`)); }, timeoutMs);
    pending.set(id, (m) => { clearTimeout(timer); resolve(m); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const notify = (method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }) + '\n');
  const client = {
    child, rpc, notify, stderr,
    proxyMcpPath: proxyMcp, proxyAuditPath: join(proxyDir, 'logs', 'mcp-calls.jsonl'),
    sourceSha: srcSha,
    async init() {
      const init = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'v24r2-stage0-harness', version: '0' } });
      notify('notifications/initialized');
      const list = await rpc('tools/list', {});
      return { init, tools: (list.result?.tools || []).map((t) => t.name) };
    },
    async callTool(name, args, timeoutMs = 20000) {
      const t0 = Date.now();
      const resp = await rpc('tools/call', { name, arguments: args }, timeoutMs);
      const elapsedMs = Date.now() - t0;
      let data = null, raw = resp?.result?.content?.[0]?.text ?? null;
      try { data = raw != null ? JSON.parse(raw) : null; } catch { data = null; }
      return { elapsedMs, isError: resp?.result?.isError === true, data, raw, error: resp?.error ?? null };
    },
    async close() {
      try { child.kill(); } catch { /* ignore */ }
    },
  };
  return client;
}

export async function httpJson(url, method = 'GET', body) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  return { status: res.status, data };
}

/** 生产基线文件清单哈希（实验前后各一次，证明未触碰生产） */
export const PROD_BASELINE_FILES = [
  'config/collab.json', 'config/v23.json', 'config/roles.json', 'config/teams.json',
  'sessions/.formation/tasks.json',
  'sessions/.formation/dynamic/requests.json', 'sessions/.formation/dynamic/invitations.json',
  'sessions/.formation/dynamic/formations.json', 'sessions/.formation/dynamic/subtasks.json',
  'logs/mcp-calls.jsonl',
];
export function prodBaseline() {
  const out = {};
  for (const f of PROD_BASELINE_FILES) {
    const p = join(REPO, f);
    out[f] = existsSync(p) ? { bytes: readFileSync(p).length, sha256: sha256File(p) } : { missing: true };
  }
  return out;
}