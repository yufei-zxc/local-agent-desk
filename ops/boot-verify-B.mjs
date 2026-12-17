// 裁决 A 补充：区分「青色染色」与「整体淡出」；裁决 B：dots 作用域验证
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import zlib from 'node:zlib';
const require = createRequire(import.meta.url);
const PW = 'C:/Users/Lenovo/AppData/Local/Doubao/User Data/sandbox_runtime/.cache/node/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core';
const { chromium } = require(PW);

function dec(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), t = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; }
    else if (t === 'IDAT') idat.push(d); else if (t === 'IEND') break;
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), st = w * bpp, out = Buffer.alloc(h * st);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)], ln = raw.subarray(y * (st + 1) + 1, (y + 1) * (st + 1));
    for (let x = 0; x < st; x++) {
      const a = x >= bpp ? out[y * st + x - bpp] : 0, b = y ? out[(y - 1) * st + x] : 0, c = (x >= bpp && y) ? out[(y - 1) * st + x - bpp] : 0;
      let v = ln[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      out[y * st + x] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}
const px = (img, x, y) => { const i = Math.round(y) * img.w * img.bpp + Math.round(x) * img.bpp; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };

const F = JSON.parse(readFileSync('boot-shots/dark-probe.json', 'utf8'));
const m = F.find((f) => f.T === 1200).mark;
const cx = m[0] + m[2] / 2, cy = m[1] + m[3] / 2;
const pt = [cx - 28, cy - 28];

console.log('=== 裁决 A 补充：染色 vs 淡出（通道比值分析）===');
console.log('  青色染色会让 G 通道相对 R 上升；整体淡出（叠暗背景）三通道同比下降。');
const base = px(dec(readFileSync('boot-shots/dark-1200.png')), pt[0], pt[1]);
console.log(`  基准 1200ms = ${base.join(',')}`);
for (const T of ['1700', '1800']) {
  const p = px(dec(readFileSync(`boot-shots/dark-${T}.png`)), pt[0], pt[1]);
  const r = p.map((v, i) => (v / base[i]).toFixed(3));
  const spread = Math.max(...p.map((v, i) => v / base[i])) - Math.min(...p.map((v, i) => v / base[i]));
  console.log(`  ${T}ms = ${p.join(',')}  比值 R/G/B = ${r.join(' / ')}  比值离散度 = ${spread.toFixed(3)}`);
  console.log(`    → ${spread < 0.05 ? '三通道同比 = 纯 opacity 淡出（设计如此），无染色' : '通道不同比 = 存在染色'}`);
}
console.log('  对照（修复前 1700ms 155,150,242 → 139,152,230）：R 0.897 / G 1.013 / B 0.950 → G 上升 = 青色染色');

console.log('\n=== 裁决 B：dots 作用域 ===');
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.addInitScript(() => { try { localStorage.setItem('agent-collab-theme', 'dark'); } catch {} });
await page.goto('http://127.0.0.1:7788/', { waitUntil: 'load' });
await page.waitForTimeout(200);

const probe = (step) => page.evaluate((step) => {
  const boot = document.getElementById('boot');
  boot.dataset.step = step;
  void document.body.offsetHeight;
  const dots = [...boot.querySelectorAll('.boot-dots > i')];
  return dots.map((d) => {
    const cs = getComputedStyle(d);
    return { name: cs.animationName, dur: cs.animationDuration, delay: cs.animationDelay, tf: cs.transform };
  });
}, step);

for (const step of ['0', '1', '2', '3']) {
  const r = await probe(step);
  console.log(`  data-step="${step}"`);
  r.forEach((d, i) => console.log(`    dot${i + 1}: name=${d.name.padEnd(14)} dur=${d.dur.padEnd(6)} delay=${d.delay.padEnd(7)} tf=${d.tf}`));
}
console.log('  判定：step0 三颗点 animationName 必须全为 none（完全静止）');
const r0 = await probe('0');
console.log(`    → ${r0.every((d) => d.name === 'none') ? 'PASS（step0 静止）' : 'FAIL'}`);
const r1 = await probe('1');
console.log(`  判定：step1 三颗点都应在播 boot-dot-wave（0ms 立即生效）→ ${r1.every((d) => d.name === 'boot-dot-wave') ? 'PASS' : 'FAIL'}`);
const r2 = await probe('2');
console.log(`  判定：step2 延迟应为 0 / 110ms / 0 → 实测 ${r2.map((d) => d.delay).join(' / ')} ${r2[0].delay === '0s' && r2[1].delay === '0.11s' && r2[2].delay === '0s' ? 'PASS' : 'FAIL'}`);
const r3 = await probe('3');
console.log(`  判定：step3 延迟应为 0 / 110ms / 220ms → 实测 ${r3.map((d) => d.delay).join(' / ')} ${r3[0].delay === '0s' && r3[1].delay === '0.11s' && r3[2].delay === '0.22s' ? 'PASS' : 'FAIL'}`);

// is-done 收口
const done = await page.evaluate(() => {
  const boot = document.getElementById('boot');
  boot.dataset.step = '3';
  boot.classList.add('is-done');
  void document.body.offsetHeight;
  return [...boot.querySelectorAll('.boot-dots > i')].map((d) => getComputedStyle(d).animationName);
});
console.log(`  判定：is-done 时三颗点必须停 → ${done.every((n) => n === 'none') ? 'PASS' : 'FAIL'}（实测 ${done.join(',')}）`);

await browser.close();
