/**
 * V3.0 阶段 3（P3-01）配队编辑器截图基线。
 * 仅读取当前页面并保存截图，不修改产品代码；使用隔离临时 config/sessions 与 MockDriver。
 * 跑法：node docs/V3.0/evidence_stage3/capture-baseline.mjs [输出前缀]
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import net from 'node:net';

import { MockDriver } from '../../../src/drivers/MockDriver.mjs';
import { CollabController } from '../../../src/controller/CollabController.mjs';
import { Notifier } from '../../../src/notify/channels.mjs';
import { createPanelServer } from '../../../src/panel/server.mjs';
import { listTargets, pickTarget, CdpSession } from '../../../src/drivers/cdp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, 'screenshots');
const PREFIX = process.argv[2] || 'baseline';
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolvePort, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolvePort(port)); });
});

const TMP = mkdtempSync(join(tmpdir(), 'v3-p3-shot-'));
const SESSIONS = join(TMP, 'sessions');
const CONFIG = join(TMP, 'config');
mkdirSync(join(CONFIG, 'dynamic'), { recursive: true });
mkdirSync(SESSIONS, { recursive: true });

const CAPS = {
  a: { 'file-read': 0.9, 'file-write': 0.9, 'local-exec': 0.9, analysis: 0.85, planning: 0.8, 'code-review': 0.8, testing: 0.8, 'document-writing': 0.8 },
  b: { 'file-read': 0.85, 'file-write': 0.9, 'local-exec': 0.85, analysis: 0.7, testing: 0.75 },
  c: { analysis: 0.9, 'file-read': 0.9, 'code-review': 0.9, testing: 0.6 },
  d: { analysis: 0.8, planning: 0.85, 'document-writing': 0.8, 'file-read': 0.7 },
};
const SPECS = [
  { id: 'mock-a', name: '开发主力 A', kind: 'mock', enabled: true, capabilities: CAPS.a },
  { id: 'mock-b', name: '执行助手 B', kind: 'mock', enabled: true, capabilities: CAPS.b },
  { id: 'mock-c', name: '审查员 C', kind: 'mock', enabled: true, capabilities: CAPS.c },
  { id: 'mock-d', name: '规划师 D', kind: 'mock', enabled: true, capabilities: CAPS.d },
];
writeFileSync(join(CONFIG, 'teams.json'), JSON.stringify({
  version: 1,
  teams: [{
    id: 'team-dev', name: '开发交付队', description: '用于功能开发、测试与独立代码审查', status: 'template', version: 3,
    rules: { allowMultiPosition: false }, history: [], createdAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-18T10:00:00.000Z',
    slots: [
      { slotId: 'slot-captain', roleId: 'captain', memberId: 'mock-d', isCaptain: true, title: null },
      { slotId: 'slot-exec', roleId: 'executor', memberId: 'mock-a', isCaptain: false, title: null },
      { slotId: 'slot-review', roleId: 'code-reviewer', memberId: 'mock-c', isCaptain: false, title: null },
    ],
  }, {
    id: 'team-draft', name: '调研草稿', description: '待补审查位的草稿', status: 'draft', version: 1,
    rules: { allowMultiPosition: false }, history: [], createdAt: '2026-12-18T09:00:00.000Z', updatedAt: '2026-12-18T09:00:00.000Z',
    slots: [
      { slotId: 'slot-captain', roleId: 'captain', memberId: 'mock-d', isCaptain: true, title: null },
      { slotId: 'slot-review', roleId: 'code-reviewer', memberId: null, isCaptain: false, title: null },
    ],
  }],
}, null, 2));
writeFileSync(join(CONFIG, 'roles.json'), JSON.stringify({
  version: 1,
  roles: [{
    id: 'security-reviewer', name: '安全审查员（自定义）', preset: false,
    description: '检查权限边界与凭据暴露风险',
    responsibilities: '核对权限、密钥与危险命令风险并给出证据',
    whenToUse: '涉及系统配置、权限或凭据变更时',
    whenNotToUse: '纯样式改动',
    requiredCapabilities: ['analysis', 'file-read', 'code-review'],
    forbiddenActions: ['不得审查自己完成的工作'],
    permissions: { canWriteFiles: false, canRunCommands: false, canCallAgents: false, canReviewOthers: true, canApprove: false, hasVeto: false },
    updatedAt: '2026-12-18T08:00:00.000Z',
  }],
}, null, 2));
writeFileSync(join(CONFIG, 'agents.json'), JSON.stringify({
  version: 1,
  profiles: { 'mock-a': { displayName: '开发主力 A', strengths: '工程实现、自动化测试' }, 'mock-c': { displayName: '审查员 C', strengths: '代码审查、风险定位' } },
}, null, 2));

function findChrome() {
  const hit = CHROME_CANDIDATES.find((p) => existsSync(p));
  if (!hit) throw new Error('未找到 Chrome/Edge 可执行文件');
  return hit;
}

async function waitDebug(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return await res.json();
    } catch (e) { lastErr = e; }
    await sleep(200);
  }
  throw new Error('Chrome 调试端口未就绪：' + (lastErr?.message || 'timeout'));
}

let chrome = null;
let session = null;
let panel = null;
try {
  mkdirSync(OUT_DIR, { recursive: true });
  panel = createPanelServer({
    controller: new CollabController({
      drivers: SPECS.map((s) => new MockDriver({ id: s.id, latencyMs: 20, capabilities: s.capabilities })),
      sessionsRoot: SESSIONS,
      notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox.jsonl') }),
    }),
    sessionsRoot: SESSIONS,
    configDir: CONFIG,
    driverSpecs: SPECS,
  });
  const { url: base } = await panel.listen(0);
  const port = await freePort();
  const profileDir = join(TMP, 'chrome-profile');
  chrome = spawn(findChrome(), [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, '--window-size=1440,1000', 'about:blank',
  ], { stdio: 'ignore' });
  await waitDebug(port);
  const target = pickTarget(await listTargets(`http://127.0.0.1:${port}`), { type: 'page' });
  if (!target) throw new Error('未找到 Chrome page target');
  session = await CdpSession.connect(target.webSocketDebuggerUrl, 8000);
  await session.send('Page.enable');
  await session.send('Runtime.enable');
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  const shot = async (name) => {
    await sleep(350);
    const buf = await session.screenshot();
    const file = join(OUT_DIR, `${PREFIX}-${name}.png`);
    writeFileSync(file, buf);
    console.log(`saved ${file} (${buf.length} bytes)`);
  };

  await session.navigate(`${base}/formation-center.html`);
  await sleep(700);
  await shot('01-center-list');

  // 编辑器（专业式现状）
  await session.evaluate(`openEditor('team-dev')`);
  await sleep(300);
  await session.evaluate(`selectSlot('slot-review')`);
  await shot('02-editor-loaded');

  // 新建编队（空白草稿 + 默认队长槽）
  await session.evaluate(`backToList(); newTeam();`);
  await shot('03-editor-new');

  // 职位管理
  await session.evaluate(`switchView('roles')`, { awaitPromise: true });
  await sleep(350);
  await shot('04-roles');

  // 成员仓库
  await session.evaluate(`switchView('members')`, { awaitPromise: true });
  await sleep(350);
  await shot('05-members');

  // 旧版 formation.html（兼容入口）
  await session.navigate(`${base}/formation.html`);
  await sleep(700);
  await shot('06-legacy-formation');

  // 窄屏（编辑器响应式）
  await session.navigate(`${base}/formation-center.html`);
  await sleep(600);
  await session.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 1100, deviceScaleFactor: 1, mobile: false });
  await session.evaluate(`openEditor('team-dev')`);
  await sleep(350);
  await shot('07-editor-narrow-900');

  // 记录页面结构信息，供盘点文档核对
  const info = await session.evaluate(`(() => ({
    title: document.title,
    nav: [...document.querySelectorAll('#nav button')].map((b) => b.textContent.trim()),
    buttons: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter(Boolean),
    hasViewCenter: !!document.querySelector('#view-center'),
    width: innerWidth, height: innerHeight,
  }))()`);
  console.log('PAGE_INFO ' + JSON.stringify(info));
} finally {
  try { session?.close(); } catch { /* ignore */ }
  try { chrome?.kill('SIGKILL'); } catch { /* ignore */ }
  try { await panel?.close?.(); } catch { /* ignore */ }
  await sleep(300);
  try { rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
}