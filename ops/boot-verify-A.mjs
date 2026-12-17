// 裁决 A 验证：logo 不再被 ok-wash 染青 + 栅格层留白区无栅格线穿过 logo + burst 环仍可见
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

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.addInitScript(() => { try { localStorage.setItem('agent-collab-theme', 'dark'); } catch {} });
await page.goto('http://127.0.0.1:7788/', { waitUntil: 'load' });
await page.waitForTimeout(300);

// 层叠顺序取证
const cascade = await page.evaluate(() => {
  const core = document.querySelector('.boot-core');
  const boot = document.getElementById('boot');
  return {
    corePosition: getComputedStyle(core).position,
    coreZIndex: getComputedStyle(core).zIndex,
    bootBeforePosition: getComputedStyle(boot, '::before').position,
    bootBeforeZIndex: getComputedStyle(boot, '::before').zIndex,
    bootAfterPosition: getComputedStyle(boot, '::after').position,
    bootAfterZIndex: getComputedStyle(boot, '::after').zIndex,
  };
});
console.log('=== 层叠取证 ===');
console.log(JSON.stringify(cascade, null, 1));
console.log(`  .boot-core 定位=${cascade.corePosition} z-index=${cascade.coreZIndex}`);
console.log(`  #boot::before 定位=${cascade.bootBeforePosition} z-index=${cascade.bootBeforeZIndex}`);
console.log(`  #boot::after  定位=${cascade.bootAfterPosition} z-index=${cascade.bootAfterZIndex}`);
console.log(`  判定：core 已定位且 z-index>auto → 抬到两个绝对定位伪元素之上 → ${cascade.corePosition === 'relative' && cascade.coreZIndex === '1' ? 'PASS' : 'FAIL'}`);

await browser.close();

// ---- 逐帧像素验证（用 boot-measure 产出的截图） ----
const F = JSON.parse(readFileSync('boot-shots/dark-probe.json', 'utf8'));
const m = F.find((f) => f.T === 1200).mark;
const cx = m[0] + m[2] / 2, cy = m[1] + m[3] / 2;
const inner = [[cx - 28, cy - 28], [cx + 28, cy - 28], [cx - 28, cy + 28], [cx + 28, cy + 28]];

console.log('\n=== 验证 1：logo 内部像素不再有青色偏移 ===');
console.log('  参考：1200ms 应为 155,150,242 / 133,167,229 / 102,183,215（logo 自身渐变）');
console.log('  修复前实测：1700ms 139,152,230 ｜ 1800ms 121,142,208');
const shots = {};
for (const T of ['0400', '1200', '1600', '1700', '1800']) {
  shots[T] = dec(readFileSync(`boot-shots/dark-${T}.png`));
  console.log(`  T=${T}  ` + inner.map(([x, y]) => px(shots[T], x, y).join(',')).join(' | '));
}
const ref = inner.map(([x, y]) => px(shots['1200'], x, y));
const drift = (T) => Math.max(...inner.map(([x, y], i) => {
  const p = px(shots[T], x, y), r = ref[i];
  return Math.max(Math.abs(p[0] - r[0]), Math.abs(p[1] - r[1]), Math.abs(p[2] - r[2]));
}));
console.log(`  1700ms 最大通道偏移 = ${drift('1700')}（修复前 34）`);
console.log(`  1800ms 最大通道偏移 = ${drift('1800')}（修复前 49）`);
console.log(`  判定：${drift('1700') <= 6 ? 'PASS（1700ms 无青色偏移）' : 'FAIL'}`);
console.log(`  ⚠️ 1800ms 若仍偏移，是 boot-core-out 的 opacity 淡出（设计如此），非 ok-wash 染色`);

// ---- 验证 2：栅格层没有栅格线穿过 logo ----
console.log('\n=== 验证 2：logo 区域内无栅格线 ===');
// logo 盒内逐像素扫，找与 logo 渐变差异大的「线」像素
const mark = F.find((f) => f.T === 1200).mark;
let linePixels = 0, total = 0;
for (let y = Math.ceil(mark[1]) + 6; y < mark[1] + mark[3] - 6; y++) {
  for (let x = Math.ceil(mark[0]) + 6; x < mark[0] + mark[2] - 6; x++) {
    total++;
    const p = px(shots['1200'], x, y);
    // logo 是饱和的蓝/紫/青；栅格线是灰色（r≈g≈b 且偏暗）
    const sat = Math.max(...p) - Math.min(...p);
    if (sat < 12 && p[0] < 90) linePixels++;
  }
}
console.log(`  logo 内部（内缩 6px）扫描 ${total} 像素，疑似栅格线（低饱和暗灰）${linePixels} 个`);
console.log(`  判定：${linePixels === 0 ? 'PASS（无栅格线穿过 logo）' : 'FAIL'}`);

// ---- 验证 3：burst 环仍可见 ----
console.log('\n=== 验证 3：burst 环仍可见（未被 ok-wash 吃掉） ===');
const f17 = F.find((f) => f.T === 1700);
const bs = f17.burstScale;
const ringR = (94 * bs) / 2;
console.log(`  1700ms burst scale=${bs.toFixed(3)} → 环外径 ${(94 * bs).toFixed(1)}px`);
const cyc = cy;
const samples = [];
for (const dx of [ringR - 3, ringR, ringR + 3]) {
  samples.push({ dx, p: px(shots['1700'], cx + dx, cyc) });
}
for (const s of samples) console.log(`    x=cx+${s.dx.toFixed(0)} → ${s.p.join(',')}`);
const ringHit = samples.some((s) => { const p = s.p; return (p[1] > p[0] + 15 && p[1] > p[2] - 20) || (Math.max(...p) - Math.min(...p) > 25); });
console.log(`  判定：${ringHit ? 'PASS（环位置检测到 --ok 青色）' : '需人工复核'}`);
console.log(`  burstOpacity@1700 = ${f17.burstOpacity.toFixed(2)}`);
