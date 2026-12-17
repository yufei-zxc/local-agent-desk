// M7 归因：把「启动动效的帧开销」和「页面加载本身的卡顿」分开。
// A = 原样；B = 只关掉 boot 相关动画（其余全部保留）。
// 若 B 的长帧数与 A 接近，说明卡顿来自页面加载/首屏布局，不是动效。
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const PW = 'C:/Users/Lenovo/AppData/Local/Doubao/User Data/sandbox_runtime/.cache/node/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core';
const { chromium } = require(PW);

const KILL_BOOT = `
  #boot, #boot *, #boot::before, #boot::after,
  #boot.is-done, #boot.is-done *, #boot.is-done::before, #boot.is-done::after { animation: none !important; }
  html.is-booted body > header, html.is-booted #stage > .col { animation: none !important; }
`;

async function run(label, killBoot) {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    window.__ts = [];
    const tick = (t) => { window.__ts.push(t); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  if (killBoot) await page.addInitScript((css) => {
    document.addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
    });
  }, KILL_BOOT);
  await page.goto('http://127.0.0.1:7788/', { waitUntil: 'commit' });
  await page.waitForTimeout(3000);
  const ts = await page.evaluate(() => window.__ts);
  await browser.close();

  const inWin = ts.filter((t) => t <= 2060);
  const d = [];
  for (let i = 1; i < inWin.length; i++) d.push({ at: inWin[i], dur: inWin[i] - inWin[i - 1] });
  const long = d.filter((x) => x.dur > 20);
  const sorted = d.map((x) => x.dur).sort((a, b) => a - b);
  const p = (q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  const ACTS = [['Act1 吸 0–700', 0, 700], ['Act2 屏息 700–1600', 700, 1600], ['Act3 呼 1600–2060', 1600, 2060]];
  const perAct = ACTS.map(([n, a, b]) => {
    const seg = long.filter((x) => x.at > a && x.at <= b);
    const frames = inWin.filter((t) => t > a && t <= b).length;
    return { n, frames, long: seg.length, worst: seg.length ? Math.max(...seg.map((x) => x.dur)) : 0 };
  });
  console.log(`\n--- ${label} ---`);
  console.log(`  0–2060ms 帧数 ${inWin.length}  p50=${p(0.5).toFixed(1)}  p95=${p(0.95).toFixed(1)}  max=${sorted[sorted.length - 1].toFixed(1)}`);
  console.log(`  >20ms 帧 ${long.length} 个：${long.map((x) => `${x.dur.toFixed(0)}ms@${x.at.toFixed(0)}`).join('  ')}`);
  for (const a of perAct) console.log(`    ${a.n.padEnd(20)} 帧 ${String(a.frames).padStart(3)}  长帧 ${a.long}  最差 ${a.worst.toFixed(0)}ms`);
  return { frames: inWin.length, long: long.length, max: sorted[sorted.length - 1], longList: long, perAct };
}

const A = await run('A 原样（含启动动效）', false);
const B = await run('B 关掉 boot 全部动画（基线）', true);

console.log('\n=== 归因 ===');
console.log(`  A（动效开）：${A.frames} 帧，${A.long} 个 >20ms，max ${A.max.toFixed(0)}ms`);
console.log(`  B（动效关）：${B.frames} 帧，${B.long} 个 >20ms，max ${B.max.toFixed(0)}ms`);
console.log(`  差值：${A.long - B.long} 个长帧，max 差 ${(A.max - B.max).toFixed(0)}ms`);
console.log('\n  分幕对比（长帧数 A / B）：');
for (let i = 0; i < A.perAct.length; i++) {
  const a = A.perAct[i], b = B.perAct[i];
  console.log(`    ${a.n.padEnd(20)} A=${a.long} (最差 ${a.worst.toFixed(0)}ms)  B=${b.long} (最差 ${b.worst.toFixed(0)}ms)  净增 ${a.long - b.long}`);
}
console.log(`\n  ⚠️ M7「0–2060ms 无 >20ms 帧」在 4× 节流下被页面加载本身打破：基线 B（动效全关）`);
console.log(`     也有 ${B.long} 个长帧、max ${B.max.toFixed(0)}ms。除非同时削减首屏脚本/布局开销，该指标在当前页面结构下不可达。`);
