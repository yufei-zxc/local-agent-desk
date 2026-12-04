/**
 * P0-A 真机验收：会话锁定校验。
 * 流程：派一个真任务 → 确认 running → 故意切到别的会话 → readResult 必须
 * 在一次轮询内返回 failed（sessionSwitched），而不是 running/done。
 * 有真实副作用：新建一个 WorkBuddy 会话并消耗额度（任务很小，会自行跑完）。
 * 全程写 wb-lock-test.log，截图在 .driver-shots/。
 */
import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { WorkBuddyDriver } from '../src/drivers/WorkBuddyDriver.mjs';
import { listTargets, pickTarget, CdpSession } from '../src/drivers/cdp.mjs';

const LOG = 'wb-lock-test.log';
const SHOT_DIR = '.driver-shots';
const OUTPUT = 'D:/agent-collab-test/wb/lock-check.md';
mkdirSync(dirname(OUTPUT), { recursive: true });
mkdirSync(SHOT_DIR, { recursive: true });
writeFileSync(LOG, '');
const log = (...a) => {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${a.map(String).join(' ')}`;
  console.log(line);
  appendFileSync(LOG, `${line}\n`);
};

async function withPage(fn) {
  const t = pickTarget(await listTargets('http://127.0.0.1:9223'), { type: 'page', urlIncludes: ['renderer/index'] });
  const s = await CdpSession.connect(t.webSocketDebuggerUrl);
  await s.send('Page.enable');
  try { return await fn(s); } finally { s.close(); }
}
const shot = (name) => withPage(async (s) => {
  const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${SHOT_DIR}/${name}.png`, Buffer.from(data, 'base64'));
  log(`截图 ${name}.png`);
}).catch((e) => log(`截图失败 ${name}: ${e.message}`));

// 侧栏「最近」列表里的会话标题：按文档顺序取「最近」标记之后、时间标签之外的叶子文本。
// 不能全页乱取——会把「编辑(E)」这类菜单项当标题点出去。
const recentTitles = () => withPage((s) => s.evaluate(`(() => {
  const leaves = [...document.querySelectorAll('*')].filter(e =>
    e.children.length === 0 && (e.innerText || '').trim().length > 0);
  const texts = leaves.map(e => (e.innerText || '').trim());
  const start = texts.indexOf('最近');
  if (start < 0) return [];
  const out = [];
  for (let i = start + 1; i < texts.length && out.length < 8; i++) {
    const t = texts[i];
    if (/^查看更多/.test(t)) break;
    if (/^\\d+\\s*(分钟|小时|天)前$/.test(t)) continue;
    if (t.length >= 8) out.push(t);
  }
  return out;
})()`));

async function clickTitle(title) {
  return withPage(async (s) => {
    const box = await s.evaluate(`(() => {
      const t = ${JSON.stringify(title)};
      const el = [...document.querySelectorAll('*')].find(e =>
        e.children.length === 0 && (e.innerText || '').trim() === t);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    if (!box) return false;
    await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    return true;
  });
}

const driver = new WorkBuddyDriver({ id: 'workbuddy-ui', endpoint: 'http://127.0.0.1:9223' });
const health = await driver.health();
log('探活:', health.ok, health.detail);
if (!health.ok) process.exit(1);

const before = await recentTitles();
const task = {
  taskId: 'wb-lock',
  title: '会话锁定验收',
  brief: '请写一段 50 字以上的中文说明：为什么多会话共用一个界面时，读取任务结果前必须先确认会话身份。',
  outputPath: OUTPUT,
  acceptance: { minBytes: 100, mustContain: ['会话'] },
  requiredCapabilities: ['file-write'],
};
log('派单中...');
const handle = await driver.assign(task);
const trackId = handle.sessionLock?.trackId;
log('跟踪码:', trackId, '锁已确认:', handle.sessionLock?.confirmed);
await shot('lock-01-after-send');

const r1 = await driver.readResult(handle);
log('第一次轮询:', r1.status, '| sessionSwitched:', r1.sessionSwitched ?? false);
if (r1.status !== 'running') { log('预期 running，实际异常，中止'); process.exit(2); }

// 取一个派单前就存在的旧会话标题，切过去
const oldTitle = before[0];
if (!oldTitle) { log('找不到可切换的旧会话标题，中止'); process.exit(2); }
log('切换到旧会话:', oldTitle);
const clicked = await clickTitle(oldTitle);
log('点击结果:', clicked);
await new Promise(r => setTimeout(r, 1500));
await shot('lock-02-switched');

const r2 = await driver.readResult(handle);
log('切走后轮询:', JSON.stringify({ status: r2.status, sessionSwitched: r2.sessionSwitched, message: r2.message }));
const pass = r2.status === 'failed' && r2.sessionSwitched === true && /会话已被切换/.test(r2.message ?? '');
log(pass ? '验收通过：一次轮询内显式失败 ✓' : '验收失败 ✗');

// 尽量切回任务会话（新出现的标题），把界面还原
const after = await recentTitles();
const newTitle = after.find(t => !before.includes(t));
if (newTitle) { await clickTitle(newTitle); log('已切回任务会话:', newTitle); }
await shot('lock-03-restored');
process.exit(pass ? 0 : 3);