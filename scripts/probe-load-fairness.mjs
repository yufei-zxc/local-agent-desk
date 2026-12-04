/**
 * 隔离探针：用真实 config + 真实 router，复现「连派第二单被误路由」。
 * 不碰 GUI、不派单、无副作用。只算分。
 */
import { readFileSync } from 'node:fs';
import { rankCandidates, FAIRNESS_MAX_PENALTY, FAIRNESS_HALF_LOAD } from '../src/controller/router.mjs';
import { normalizeTask } from '../src/protocol/task.mjs';

const cfg = JSON.parse(readFileSync(new URL('../config/collab.json', import.meta.url), 'utf8'));
const drivers = cfg.drivers.filter((d) => d.enabled !== false);

console.log('启用成员：');
for (const d of drivers) {
  console.log(`  ${d.id.padEnd(14)} kind=${String(d.kind).padEnd(12)} cost=${d.cost} caps=${JSON.stringify(d.capabilities)}`);
}

const task = normalizeTask({
  taskId: 'probe',
  title: '探针任务',
  brief: '写文件',
  requiredCapabilities: ['file-write'],
  outputPath: 'C:/Users/Lenovo/.dsh/agent-collab/sessions/probe/artifacts/probe.md',
  acceptance: { minBytes: 10 },
}, { sessionDir: 'C:/Users/Lenovo/.dsh/agent-collab/sessions/probe' });

const healthOf = (id) => ({ ok: true, detail: 'probe' });

function show(label, loadMap) {
  const d = rankCandidates({
    task,
    drivers,
    healthOf,
    loadOf: (id) => loadMap[id] ?? 0,
    inFlightOf: () => 0,
    policy: cfg.routePolicy,
  });
  console.log(`\n--- ${label} ---`);
  console.log(`  picked = ${d.picked?.driver.id ?? 'null'}`);
  for (const c of d.ranked) {
    console.log(`    ${c.driverId.padEnd(14)} score=${String(c.score).padEnd(7)} fit=${String(c.fit).padEnd(5)} avail=${String(c.availability).padEnd(7)} cost=${c.cost}`);
  }
  for (const r of d.rejected) console.log(`    [淘汰] ${r.driverId} — ${r.reason}`);
  return d;
}

console.log('\n权重:', JSON.stringify(cfg.routePolicy.weights), ' maxConcurrent:', cfg.routePolicy.maxConcurrent);

const a = show('第一单：所有成员 load=0', {});
const b = show('第二单：workbuddy-ui 已完成 1 单（load=1），其余 0', { 'workbuddy-ui': 1 });
const c = show('第十单：workbuddy-ui load=9', { 'workbuddy-ui': 9 });

console.log('\n=== 判定 ===');
console.log(`第一单接单者 : ${a.picked?.driver.id}`);
console.log(`第二单接单者 : ${b.picked?.driver.id}`);
console.log(`第十单接单者 : ${c.picked?.driver.id}`);
console.log(`连派是否换人 : ${a.picked?.driver.id !== b.picked?.driver.id ? '是（复现）' : '否'}`);

const fitGap = 0.6 * Math.abs(0.95 - 0.9);
const availPenalty = 0.25 * (1 - (1 - FAIRNESS_MAX_PENALTY * (1 / (1 + FAIRNESS_HALF_LOAD))));
const maxPenalty = 0.25 * FAIRNESS_MAX_PENALTY;
console.log(`\nfit 差带来的分差      : ${fitGap.toFixed(4)}`);
console.log(`load=1 的 avail 罚分  : ${availPenalty.toFixed(4)}`);
console.log(`罚分理论上界(load→∞)  : ${maxPenalty.toFixed(4)}`);
console.log(`罚分是否压过能力差    : ${availPenalty > fitGap ? '是 ← 会误路由' : '否'}`);
console.log(`上界是否仍压不过能力差: ${maxPenalty > fitGap ? '是 ← 上界设太大' : '否 ← 不变式成立'}`);

// ---- S1 真实场景：任务要 local-exec，mock 缺这项被淘汰，只剩两个 GUI 成员 ----
const guiTask = normalizeTask({
  taskId: 'probe-gui',
  title: '探针任务（GUI）',
  brief: '本机执行并写文件',
  requiredCapabilities: ['local-exec'],
  outputPath: 'C:/Users/Lenovo/.dsh/agent-collab/sessions/probe/artifacts/probe-gui.md',
  acceptance: { minBytes: 10 },
}, { sessionDir: 'C:/Users/Lenovo/.dsh/agent-collab/sessions/probe' });

function showGui(label, loadMap) {
  const d = rankCandidates({
    task: guiTask, drivers, healthOf,
    loadOf: (id) => loadMap[id] ?? 0,
    inFlightOf: () => 0,
    policy: cfg.routePolicy,
  });
  console.log(`\n--- ${label} ---`);
  console.log(`  picked = ${d.picked?.driver.id ?? 'null'}`);
  for (const c of d.ranked) {
    console.log(`    ${c.driverId.padEnd(14)} score=${String(c.score).padEnd(7)} fit=${String(c.fit).padEnd(5)} avail=${c.availability}`);
  }
  for (const r of d.rejected) console.log(`    [淘汰] ${r.driverId} — ${r.reason}`);
  return d;
}

console.log('\n================ S1 真实场景（requiredCapabilities: local-exec）================');
const g1 = showGui('第一单 load 全 0', {});
const g2 = showGui('第二单 workbuddy-ui load=1', { 'workbuddy-ui': 1 });
console.log('\n=== S1 场景判定 ===');
console.log(`第一单: ${g1.picked?.driver.id}   第二单: ${g2.picked?.driver.id}`);
console.log(`连派换人: ${g1.picked?.driver.id !== g2.picked?.driver.id ? '是 ← 与 S1-REPORT §3.5 一致' : '否'}`);