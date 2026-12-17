// 实时测量：M7 帧率（4× CPU 节流）+ 行为 3（F 段动效在遮罩消失后才冲刷）+ 行为 5（主题切换不与 boot 叠加）
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const PW = 'C:/Users/Lenovo/AppData/Local/Doubao/User Data/sandbox_runtime/.cache/node/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core';
const { chromium } = require(PW);

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

// 在页面脚本之前装帧计时器 + 记录 launch-beam 何时被点亮
await page.addInitScript(() => {
  window.__frames = [];
  window.__beamOnAt = null;
  window.__bootHiddenAt = null;
  window.__flushAt = null;
  let last = null;
  const tick = (t) => {
    if (last !== null) window.__frames.push(t - last);
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // 观察 #launch-beam 的 .on 与 #boot 的 hidden
  const obs = () => {
    const beam = document.getElementById('launch-beam');
    const boot = document.getElementById('boot');
    if (beam && window.__beamOnAt === null && beam.classList.contains('on')) window.__beamOnAt = performance.now();
    if (boot && window.__bootHiddenAt === null && boot.hidden) window.__bootHiddenAt = performance.now();
    requestAnimationFrame(obs);
  };
  document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(obs));
  // 尽早排一个 F 段动效进队列，验证它被推迟到清场之后
  window.addEventListener('DOMContentLoaded', () => { setTimeout(() => { try { window.__earlyBeam && window.__earlyBeam(); } catch {} }, 30); });
});

await page.goto('http://127.0.0.1:7788/', { waitUntil: 'commit' });
// boot 期间触发一次派单光带（模拟 F 段动效排队）
await page.waitForFunction(() => typeof window.launchBeam === 'function' || document.getElementById('boot'), null, { timeout: 5000 });
await page.evaluate(() => { if (typeof launchBeam === 'function') launchBeam(); });
await page.waitForTimeout(3200);

const r = await page.evaluate(() => {
  const fr = window.__frames;
  const inWin = fr.slice(0, Math.max(1, Math.round(2060 / 16.7)));
  const sorted = [...inWin].sort((a, b) => a - b);
  const p = (q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  return {
    total: fr.length,
    windowFrames: inWin.length,
    max: Math.max(...inWin),
    p50: p(0.5), p95: p(0.95), p99: p(0.99),
    over20: inWin.filter((d) => d > 20).length,
    over33: inWin.filter((d) => d > 33.4).length,
    beamOnAt: window.__beamOnAt,
    bootHiddenAt: window.__bootHiddenAt,
    isBooted: document.documentElement.classList.contains('is-booted'),
    bootHidden: document.getElementById('boot').hidden,
  };
});

console.log('=== M7 帧率（4× CPU 节流，0–2060ms 窗口）===');
console.log(`  窗口内帧数 ${r.windowFrames}（理论 60fps ≈ ${Math.round(2060 / 16.7)}）`);
console.log(`  帧间隔 p50=${r.p50.toFixed(1)}ms  p95=${r.p95.toFixed(1)}ms  p99=${r.p99.toFixed(1)}ms  max=${r.max.toFixed(1)}ms`);
console.log(`  >20ms 的帧：${r.over20} 帧；>33.4ms（掉 1 帧）：${r.over33} 帧`);
console.log(`  判定：${r.over20 === 0 ? 'PASS（无 >20ms 帧）' : `FAIL（${r.over20} 帧 >20ms）`}`);

console.log('\n=== 行为 3：F 段动效在遮罩完全消失后才冲刷 ===');
console.log(`  #launch-beam.on 出现于 ${r.beamOnAt === null ? '未出现' : r.beamOnAt.toFixed(0) + 'ms'}`);
console.log(`  #boot.hidden    出现于 ${r.bootHiddenAt === null ? '未出现' : r.bootHiddenAt.toFixed(0) + 'ms'}`);
if (r.beamOnAt !== null && r.bootHiddenAt !== null) {
  const delta = r.beamOnAt - r.bootHiddenAt;
  console.log(`  beam 相对 hidden 的偏移：${delta.toFixed(0)}ms → ${delta >= -20 ? 'PASS（清场后才冲刷）' : 'FAIL（遮罩还在就播了）'}`);
}

console.log('\n=== 行为 5：主题切换的 theme-veil 不与 boot 叠加 ===');
const z = await page.evaluate(() => {
  const veilZ = (() => { const s = document.createElement('style'); s.textContent = 'html.theme-in::after{content:""}'; document.head.appendChild(s); document.documentElement.classList.add('theme-in'); const cs = getComputedStyle(document.documentElement, '::after'); const z = cs.zIndex; document.documentElement.classList.remove('theme-in'); s.remove(); return z; })();
  return { veilZ, bootZ: getComputedStyle(document.getElementById('boot')).zIndex };
});
console.log(`  theme-veil z-index = ${z.veilZ}；#boot z-index = ${z.bootZ}`);
console.log(`  判定：${Number(z.veilZ) < Number(z.bootZ) ? 'PASS（veil 在遮罩之下，boot 期间被完全盖住）' : 'FAIL'}`);

await browser.close();
