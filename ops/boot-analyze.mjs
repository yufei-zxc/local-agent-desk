// 分析确定性探针数据，输出 M1 / M4 / M6 与行为确认。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const THEME = process.argv[2] || 'dark';
const OUT = join(process.cwd(), 'boot-shots');
const F = JSON.parse(readFileSync(join(OUT, `${THEME}-probe.json`), 'utf8'));

console.log(`### theme=${THEME}  frames=${F.length}  T=0..${F[F.length - 1].T}ms 步长 100ms\n`);

// ---- 时间轴概览 ----
console.log('=== 时间轴 ===');
console.log('   T   step  done  booted hidden  bootOp  coreOp  fillScaleX  gridOp  gather  burst  okWash  flow  railOk  anims  pixDiff');
for (const f of F) {
  console.log(
    `${String(f.T).padStart(5)}  ${String(f.step).padStart(3)}  ${f.isDone ? ' Y ' : ' . '}  ${f.isBooted ? '  Y  ' : '  .  '}  ${f.hidden ? ' Y ' : ' . '}` +
    `  ${f.bootOpacity.toFixed(2)}   ${f.coreOpacity.toFixed(2)}   ${f.railFillScaleX.toFixed(4)}     ${f.gridOpacity.toFixed(2)}   ${f.gatherOpacity.toFixed(2)}   ${f.burstOpacity.toFixed(2)}   ${f.okWashOpacity.toFixed(2)}   ${f.railFlowOpacity.toFixed(2)}  ${f.railOkOpacity.toFixed(2)}  ${String(f.animCount).padStart(3)}  ${f.pixDiff === null ? '  -' : f.pixDiff}`
  );
}

// ---- M1 ----
// 排除 boot 已 hidden 的帧：display:none 会让 rect 变成 0×0，污染 min 值。
const VIS = F.filter((f) => !f.hidden);
const track = {};
const put = (k, r) => (track[k] ||= []).push(r);
for (const f of VIS) {
  put('mark', f.mark); put('rail', f.rail); put('core', f.core); put('stepText', f.stepRect);
  f.dots.forEach((d, i) => put('dot' + (i + 1), d.r));
  f.cols.forEach((c, i) => put('col' + i, c.r));
}
let m1 = { k: '', ext: 0, edge: 0 };
for (const [k, arr] of Object.entries(track)) {
  const w = arr.map((r) => r[2]), h = arr.map((r) => r[3]);
  const ext = Math.max(Math.max(...w) - Math.min(...w), Math.max(...h) - Math.min(...h));
  const edge = Math.max((Math.max(...w) - Math.min(...w)) / 2, (Math.max(...h) - Math.min(...h)) / 2);
  if (ext > m1.ext) m1 = { k, ext, edge };
}
// 伪元素环：宿主盒 88px，inset -2px → 92px（gather）/ inset -3px → 94px（burst）
const gS = VIS.map((f) => f.gatherScale), bS = VIS.map((f) => f.burstScale);
const gatherExt = 92 * (Math.max(...gS) - Math.min(...gS));
const burstExt = 94 * (Math.max(...bS) - Math.min(...bS));
const pingS = VIS.flatMap((f) => f.dots.map((d) => d.pingScale));
const pingExt = 8 * (Math.max(...pingS) - Math.min(...pingS));
const markS = VIS.map((f) => f.markScale);
const markExt = 88 * (Math.max(...markS) - Math.min(...markS));
const best = Math.max(gatherExt, burstExt, pingExt, markExt, m1.ext);
console.log('\n=== M1 单个元素最大位移量（阈值 ≥200px）===');
console.log(`  实测 DOM 元素最大外接框变化：${m1.k} = ${m1.ext.toFixed(1)}px（单侧边缘 ${m1.edge.toFixed(1)}px）`);
console.log(`  实测伪元素（getComputedStyle 读动画 transform）：`);
console.log(`    boot-gather 环  scale ${Math.min(...gS).toFixed(3)}→${Math.max(...gS).toFixed(3)}  外接框变化 ${gatherExt.toFixed(1)}px  单侧 ${(gatherExt / 2).toFixed(1)}px`);
console.log(`    boot-burst  环  scale ${Math.min(...bS).toFixed(3)}→${Math.max(...bS).toFixed(3)}  外接框变化 ${burstExt.toFixed(1)}px  单侧 ${(burstExt / 2).toFixed(1)}px`);
console.log(`    boot-dot-ping  scale ${Math.min(...pingS).toFixed(3)}→${Math.max(...pingS).toFixed(3)}  外接框变化 ${pingExt.toFixed(1)}px`);
console.log(`    boot-mark 入场 scale ${Math.min(...markS).toFixed(3)}→${Math.max(...markS).toFixed(3)}  外接框变化 ${markExt.toFixed(1)}px`);
console.log(`  最大值 ${best.toFixed(1)}px ≥ 200px → ${best >= 200 ? 'PASS' : 'FAIL'}`);

// ---- M4 ----
const flat = (f) => {
  const o = []; const p = (k, v) => o.push([k, v]);
  p('bootOpacity', f.bootOpacity); p('coreOpacity', f.coreOpacity); p('markOpacity', f.markOpacity);
  p('markScale', f.markScale); p('markTx', f.markTx); p('markTy', f.markTy);
  p('railFillScaleX', f.railFillScaleX); p('railScaleY', f.railScaleY); p('stepOpacity', f.stepOpacity);
  p('gridOpacity', f.gridOpacity); p('okWashOpacity', f.okWashOpacity);
  p('gatherOpacity', f.gatherOpacity); p('burstOpacity', f.burstOpacity);
  p('railFlowOpacity', f.railFlowOpacity); p('railOkOpacity', f.railOkOpacity);
  p('step', f.step); p('stepText', f.stepText); p('isDone', f.isDone); p('hidden', f.hidden); p('isBooted', f.isBooted);
  p('gatherScale', f.gatherScale); p('burstScale', f.burstScale);
  const R = (n, r) => { p(n + '.x', r[0]); p(n + '.y', r[1]); p(n + '.w', r[2]); p(n + '.h', r[3]); };
  R('mark', f.mark); R('rail', f.rail); R('core', f.core); R('stepRect', f.stepRect);
  f.dots.forEach((d, i) => { R('dot' + i, d.r); p('dot' + i + '.o', d.o); p('dot' + i + '.sx', d.sx); p('dot' + i + '.sy', d.sy); p('dot' + i + '.ty', d.ty); p('dot' + i + '.ping', f.dotPing[i]); p('dot' + i + '.lit', f.dotLit[i]); p('dot' + i + '.pingScale', d.pingScale); });
  f.cols.forEach((c, i) => { R('col' + i, c.r); p('col' + i + '.o', c.o); p('col' + i + '.tx', c.tx); p('col' + i + '.ty', c.ty); });
  return o;
};
const keys = flat(F[0]).map((e) => e[0]);
const wins = [];
for (let i = 1; i < F.length; i++) {
  const a = flat(F[i - 1]), b = flat(F[i]); const d = [];
  for (let j = 0; j < a.length; j++) {
    if (typeof a[j][1] === 'number') { if (Math.abs(a[j][1] - b[j][1]) > 1e-4) d.push(keys[j]); }
    else if (a[j][1] !== b[j][1]) d.push(keys[j]);
  }
  wins.push({ from: F[i - 1].T, to: F[i].T, n: d.length, d, pix: F[i].pixDiff });
}
let run = 0, worst = { len: 0, start: 0 };
for (const w of wins) { if (w.n === 0) { run++; if (run > worst.len) worst = { len: run, start: w.from - (run - 1) * 100 }; } else run = 0; }
console.log('\n=== M4 最长「零变化」窗口（阈值 ≤300ms）===');
console.log('  窗口          变化属性数  像素差分');
for (const w of wins) console.log(`  ${String(w.from).padStart(4)}→${String(w.to).padStart(4)}ms  ${String(w.n).padStart(3)}  ${w.n === 0 ? '*** 零变化 ***' : ''} ${w.pix === null ? '-' : w.pix + ' px'}${w.n ? '  ' + w.d.slice(0, 5).join(',') + (w.d.length > 5 ? ' …' : '') : ''}`);
console.log(`  探针口径最长零变化窗口：${worst.len * 100}ms → ${worst.len * 100 <= 300 ? 'PASS' : 'FAIL'}`);
const zeroPix = wins.filter((w) => w.pix === 0);
console.log(`  像素口径零差分窗口：${zeroPix.length} 个${zeroPix.length ? ' → ' + zeroPix.map((w) => `${w.from}→${w.to}`).join(', ') : ' → PASS'}`);

// ---- M6 ----
console.log('\n=== M6 700ms 换气点（rail 在 700–780ms 速度 ≈ 0）===');
console.log('     T   scaleX     Δ/100ms   速度(px/s @280px)');
for (let i = 0; i < F.length; i++) {
  const d = i ? F[i].railFillScaleX - F[i - 1].railFillScaleX : 0;
  console.log(`  ${String(F[i].T).padStart(4)}  ${F[i].railFillScaleX.toFixed(4)}  ${(d >= 0 ? '+' : '') + d.toFixed(4)}   ${((d * 280) / 0.1).toFixed(1)}${F[i].T >= 600 && F[i].T <= 900 ? '  <<<' : ''}`);
}

console.log('\n=== 三栏入场 vs 遮罩退场（无白屏空档检查）===');
console.log('     T   遮罩op   header      left        mid         right');
for (const f of F.filter((x) => x.T >= 1500)) {
  const c = f.cols.map((x) => `op${x.o.toFixed(2)} t(${x.tx.toFixed(0)},${x.ty.toFixed(0)})`).join(' ');
  console.log(`  ${String(f.T).padStart(4)}   ${f.hidden ? 'hidden' : f.bootOpacity.toFixed(2)}   ${c}`);
}

// ---- 行为确认 ----
console.log('\n=== 行为确认 ===');
const at = (t) => F.find((f) => f.T === t);
console.log(`  1) rail 走满：1600ms scaleX=${at(1600).railFillScaleX.toFixed(4)}；1700ms=${at(1700).railFillScaleX.toFixed(4)}`);
console.log(`  2) 遮罩 2000ms opacity=${at(2000).bootOpacity.toFixed(3)}，2100ms opacity=${at(2100).bootOpacity.toFixed(3)} hidden=${at(2100).hidden}`);
const c21 = at(2100).cols;
console.log(`     2100ms 三栏：${c21.map((c, i) => `#${i} op=${c.o.toFixed(3)} tx=${c.tx.toFixed(1)} ty=${c.ty.toFixed(1)}`).join('  ')}`);
console.log(`  3) stepText 序列：${[...new Set(F.map((f) => f.stepText))].join(' → ')}`);
console.log(`  4) data-step 序列：${F.map((f) => f.step).join('')}（应单调）`);
const mono = F.every((f, i) => i === 0 || Number(f.step) >= Number(F[i - 1].step));
console.log(`     单调不回退：${mono ? 'PASS' : 'FAIL'}`);
