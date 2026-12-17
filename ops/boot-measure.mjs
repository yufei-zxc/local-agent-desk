// 启动动效逐帧验收（确定性版）
//
// 为什么不用 CDP 虚拟时间 + 实时截图：截图一张 1440×900 PNG 要几十 ms 真实时间，
// 而 CSS 动画走的是真实合成器时钟，虚拟时间只管 JS —— 两者错位，量出来的 rail
// 曲线毫无意义（第一版就把 700ms 的第一段量成了 100ms 走完）。
//
// 正确做法：虚拟化 JS 时钟（performance.now / setTimeout / setInterval / rAF / Date），
// 每推进一步就把所有 CSSAnimation pause() 并按「虚拟创建时刻」重设 currentTime。
// 动画被 pause 后真实时间流逝不再影响结果，截图再慢也无妨。
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const PW = 'C:/Users/Lenovo/AppData/Local/Doubao/User Data/sandbox_runtime/.cache/node/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core';
const { chromium } = require(PW);

const THEME = process.argv[2] || 'dark';
const DATA_AT = Number(process.argv[3] ?? 100);   // 数据到达的虚拟时刻（快路径 100ms）
const T_END = Number(process.argv[4] ?? 2100);    // 慢路径要看硬上限 2600 + 退场 460，需要更长
const URL = 'http://127.0.0.1:7788/';
const W = 1440, H = 900;
const STEP = 100;
const OUT = join(process.cwd(), 'boot-shots');
mkdirSync(OUT, { recursive: true });

// ---------- 最小 PNG 解码（只处理 8bit RGB/RGBA，非隔行） ----------
function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : (() => { throw new Error('unsupported colorType ' + ct); })();
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y ? out[(y - 1) * stride + x] : 0;
      const c = (x >= bpp && y) ? out[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}
function diffCount(A, B) {
  let n = 0;
  for (let i = 0; i < A.data.length; i += A.bpp) {
    if (A.data[i] !== B.data[i] || A.data[i + 1] !== B.data[i + 1] || A.data[i + 2] !== B.data[i + 2]) n++;
  }
  return n;
}

// ---------- 页面内：虚拟时钟 + 动画时间轴接管 ----------
const INIT = (dataAt) => {
  let now = 0;
  const realPerfNow = performance.now.bind(performance);
  const base = Date.now();
  performance.now = () => now;
  Date.now = () => base + now;
  let seq = 1;
  const timers = new Map();
  const add = (fn, ms, rep) => { const id = seq++; timers.set(id, { fn, at: now + Math.max(0, ms), rep }); return id; };
  window.setTimeout = (fn, ms, ...a) => add(fn, ms ?? 0, 0);
  window.setInterval = (fn, ms, ...a) => add(fn, ms ?? 0, ms ?? 0);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => add(() => fn(now), 16, 0);
  window.cancelAnimationFrame = (id) => { timers.delete(id); };

  // 动画登记簿：首次出现时记下虚拟创建时刻，之后按 (now - created) 设 currentTime
  const created = new WeakMap();
  window.__bootSeek = (T) => {
    now = T;
    // 1) 触发到期的虚拟定时器
    for (let guard = 0; guard < 10000; guard++) {
      let due = null;
      for (const [id, t] of timers) if (t.at <= now && (due === null || t.at < due.at)) due = [id, t];
      if (!due) break;
      timers.delete(due[0]);
      try { due[1].fn(); } catch (e) { console.error('timer err', e); }
      if (due[1].rep) timers.set(due[0], { ...due[1], at: now + due[1].rep });
    }
    // 2) 强制样式刷新，让新选择器（data-step 变化）生成新动画
    void document.body.offsetHeight;
    getComputedStyle(document.documentElement).opacity;
    // 3) 暂停全部动画并对齐到虚拟时间轴
    const anims = document.getAnimations();
    for (const a of anims) {
      if (!created.has(a)) { created.set(a, now); a.pause(); }
      const t = now - created.get(a);
      try { a.currentTime = t; } catch {}
      a.pause();
    }
    return anims.length;
  };
  window.__bootReleaseData = () => { window.__releaseData && window.__releaseData(); };
  window.__dataAt = dataAt;
};

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--force-device-scale-factor=1', '--hide-scrollbars'],
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.addInitScript((t) => { try { localStorage.setItem('agent-collab-theme', t); } catch {} }, THEME);
await page.addInitScript(INIT, DATA_AT);

// 拦住数据请求，改为在指定的虚拟时刻放行 —— 这样「数据多快到」是可控变量
let release;
const gate = new Promise((r) => { release = r; });
await page.route('**/api/**', async (route) => {
  await gate;
  await route.continue();
});
await page.exposeFunction('__releaseData', () => { release(); });

await page.goto(URL, { waitUntil: 'commit' });

const probe = () => {
  const op = (el, ps) => parseFloat(getComputedStyle(el, ps || null).opacity);
  const rect = (el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
  const m = (el) => new DOMMatrixReadOnly(getComputedStyle(el).transform);
  const boot = document.getElementById('boot');
  const core = boot.querySelector('.boot-core');
  const mark = boot.querySelector('.boot-mark');
  const rail = boot.querySelector('.boot-rail');
  const fill = rail.querySelector('i');
  const dots = [...boot.querySelectorAll('.boot-dots > i')];
  const step = document.getElementById('boot-step');
  const cols = ['header', '.col.left', '.col.mid', '.col.right'].map((s) => document.querySelector(s)).filter(Boolean);
  const mm = m(mark);
  // 伪元素的动画 transform 可以直接用 getComputedStyle(el, '::x') 读到（已含动画插值）
  const pm = (el, ps) => { const t = getComputedStyle(el, ps).transform; return t === 'none' ? 1 : new DOMMatrixReadOnly(t).a; };
  return {
    t: performance.now(),
    step: boot.dataset.step, hidden: boot.hidden,
    isDone: boot.classList.contains('is-done'),
    isBooted: document.documentElement.classList.contains('is-booted'),
    stepText: step.textContent,
    bootOpacity: op(boot), coreOpacity: op(core),
    core: rect(core), mark: rect(mark), markOpacity: op(mark),
    markScale: mm.a, markTx: mm.e, markTy: mm.f,
    rail: rect(rail), railScaleY: m(rail).d,
    railFillScaleX: m(fill).a,
    gatherScale: pm(mark, '::before'), burstScale: pm(mark, '::after'),
    dots: dots.map((d) => ({ r: rect(d), o: op(d), sx: m(d).a, sy: m(d).d, ty: m(d).f, pingScale: pm(d, '::before') })),
    stepRect: rect(step), stepOpacity: op(step),
    cols: cols.map((c) => ({ r: rect(c), o: op(c), tx: m(c).e, ty: m(c).f })),
    gridOpacity: op(boot, '::before'), okWashOpacity: op(boot, '::after'),
    gatherOpacity: op(mark, '::before'), burstOpacity: op(mark, '::after'),
    railFlowOpacity: op(rail, '::before'), railOkOpacity: op(rail, '::after'),
    dotPing: dots.map((d) => op(d, '::before')), dotLit: dots.map((d) => op(d, '::after')),
    animCount: document.getAnimations().length,
  };
};

const frames = [];
let prevPng = null, released = false;
for (let T = 0; T <= T_END; T += STEP) {
  if (!released && T >= DATA_AT) { released = true; await page.evaluate(() => window.__releaseData()); await page.waitForTimeout(120); }
  await page.evaluate((t) => { window.__bootSeek(t); }, T);
  await page.evaluate((t) => { window.__bootSeek(t); }, T);   // 二次：让新生成的动画也登记进来
  const data = await page.evaluate(probe);
  const file = join(OUT, `${THEME}-${String(T).padStart(4, '0')}.png`);
  const png = await page.screenshot({ path: file });
  const img = decodePng(png);
  data.pixDiff = prevPng ? diffCount(prevPng, img) : null;
  prevPng = img;
  frames.push({ T, file, ...data });
}

writeFileSync(join(OUT, `${THEME}-probe.json`), JSON.stringify(frames, null, 1));
console.log(`theme=${THEME} dataAt=${DATA_AT}ms frames=${frames.length} -> ${OUT}`);
await browser.close();
