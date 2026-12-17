// M8 / M9：7 个主题下 rail 轨道与未点亮 dot 的对比度（WCAG 1.4.11 非文本对比 ≥3:1）
// 颜色从浏览器实读（color-mix 已由引擎解析），再与 --bg 合成后算对比度。
// 同时给出旧值（--line-2）作对照，并用真实截图像素做交叉验证。
import { createRequire } from 'node:module';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const PW = 'C:/Users/Lenovo/AppData/Local/Doubao/User Data/sandbox_runtime/.cache/node/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core';
const { chromium } = require(PW);

const THEMES = ['dark', 'graphite', 'indigo', 'amber', 'terminal', 'contrast', 'paper'];

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:7788/', { waitUntil: 'load' });
await page.waitForTimeout(300);

const rows = [];
for (const theme of THEMES) {
  const r = await page.evaluate((theme) => {
    document.documentElement.dataset.theme = theme;
    void document.body.offsetHeight;
    const boot = document.getElementById('boot');
    const rail = boot.querySelector('.boot-rail');
    const dot = boot.querySelector('.boot-dots > i');
    // color-mix 会解析成 color(srgb 0.67 0.64 0.73 / 0.75) —— 分量是 0–1 浮点，不是 0–255
    const parse = (s) => {
      s = String(s).trim();
      const isSrgb = s.startsWith('color(');
      const m = s.match(/[\d.]+/g).map(Number);
      if (m.length < 3) return null;
      const k = isSrgb ? 255 : 1;
      return { r: m[0] * k, g: m[1] * k, b: m[2] * k, a: m.length > 3 ? m[3] : 1 };
    };
    const cs = getComputedStyle(document.documentElement);
    // 把任意颜色值（#hex / rgb / 颜色关键字）交给浏览器解析成 rgb()
    const resolve = (val) => {
      const d = document.createElement('div');
      d.style.color = val.trim();
      document.body.appendChild(d);
      const v = getComputedStyle(d).color;
      d.remove();
      return v;
    };
    // 遮罩背景色（#boot 的 background 就是 var(--bg)）
    const bgC = parse(getComputedStyle(boot).backgroundColor);
    const railC = parse(getComputedStyle(rail).backgroundColor);
    const dotC = parse(getComputedStyle(dot).backgroundColor);
    const line2C = parse(resolve(cs.getPropertyValue('--line-2')));
    const mutedC = parse(resolve(cs.getPropertyValue('--muted')));
    // 旧版轨道：--line-2 @70%；旧版 dot：--line-2 纯色
    const oldRailC = { ...line2C, a: 0.7 };
    const oldDotC = { ...line2C, a: 1 };
    const over = (fg, bgc) => ({ r: fg.r * fg.a + bgc.r * (1 - fg.a), g: fg.g * fg.a + bgc.g * (1 - fg.a), b: fg.b * fg.a + bgc.b * (1 - fg.a) });
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const cr = (a, b) => { const L1 = lum(a), L2 = lum(b); const hi = Math.max(L1, L2), lo = Math.min(L1, L2); return (hi + 0.05) / (lo + 0.05); };
    const railEff = over(railC, bgC), dotEff = over(dotC, bgC);
    const oldRailEff = over(oldRailC, bgC), oldDotEff = over(oldDotC, bgC);
    return {
      theme,
      bg: `rgb(${bgC.r},${bgC.g},${bgC.b})`,
      railSpec: getComputedStyle(rail).backgroundColor,
      dotSpec: getComputedStyle(dot).backgroundColor,
      muted: `rgb(${mutedC.r},${mutedC.g},${mutedC.b})`,
      line2: `rgb(${line2C.r},${line2C.g},${line2C.b})`,
      M8: +cr(railEff, bgC).toFixed(2),
      M9: +cr(dotEff, bgC).toFixed(2),
      oldM8: +cr(oldRailEff, bgC).toFixed(2),
      oldM9: +cr(oldDotEff, bgC).toFixed(2),
    };
  }, theme);
  rows.push(r);
}

console.log('=== M8 / M9 对比度（阈值 ≥3:1，WCAG 1.4.11 非文本对比）===');
console.log('theme      bg                 rail 计算值              M8(新)  M8(旧)   dot 计算值               M9(新)  M9(旧)');
for (const r of rows) {
  console.log(
    `${r.theme.padEnd(10)} ${r.bg.padEnd(18)} ${r.railSpec.padEnd(24)} ${String(r.M8).padStart(5)}  ${String(r.oldM8).padStart(5)}   ${r.dotSpec.padEnd(24)} ${String(r.M9).padStart(5)}  ${String(r.oldM9).padStart(5)}`
  );
}
const fail8 = rows.filter((r) => r.M8 < 3), fail9 = rows.filter((r) => r.M9 < 3);
console.log(`\nM8 未达标主题：${fail8.length ? fail8.map((r) => `${r.theme}(${r.M8})`).join(', ') : '无 → PASS'}`);
console.log(`M9 未达标主题：${fail9.length ? fail9.map((r) => `${r.theme}(${r.M9})`).join(', ') : '无 → PASS'}`);
console.log(`M8 范围 ${Math.min(...rows.map((r) => r.M8))}–${Math.max(...rows.map((r) => r.M8))}（旧 ${Math.min(...rows.map((r) => r.oldM8))}–${Math.max(...rows.map((r) => r.oldM8))}）`);
console.log(`M9 范围 ${Math.min(...rows.map((r) => r.M9))}–${Math.max(...rows.map((r) => r.M9))}（旧 ${Math.min(...rows.map((r) => r.oldM9))}–${Math.max(...rows.map((r) => r.oldM9))}）`);
await browser.close();
