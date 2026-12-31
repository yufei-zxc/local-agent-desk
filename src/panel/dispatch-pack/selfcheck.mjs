// 接线包夜间自检（2027-01-01）：跑全测+长跑，生成自检报告 markdown
// 用法：node selfcheck.mjs [输出文件]；不传则打印。退出码随测试结果。
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
export function renderSelfCheck({ version, date, suites, pass, failures = [], approvals = null, alerts = [] }) {
  return [`# 接线包夜间自检 ${date}`, '',
    `- 版本：${version}`,
    `- 结果：${failures.length ? '❌ 有失败' : '✅ 全绿'}（${suites} 套件，断言见下）`,
    `- 套件明细：`, ...pass.map(p => `  - ${p}`),
    ...(failures.length ? ['- 失败：', ...failures.map(f => `  - ${f}`)] : []),
    ...(alerts.length ? ['', '## 告警（已去重）', ...[...new Set(alerts)].map(a => `- ⚠️ ${a}`)] : []),
    ...(approvals ? ['', '## 待点头对账',
      `- 待点头 ${approvals.pending.length} 条 / 已完成移出 ${approvals.done.length} 条${approvals.stale ? '（清单含过期项已对账）' : ''}`,
      ...approvals.pending.map(a => `  - ${/^\[ \]/.test(a.title) ? a.title : '[ ] ' + a.title}`)] : []),
    '', '## 待白天/等点头',
    '- 本机三处字段实核（eta/状态、锁表、lastOkAt）',
    '- 插件实时数 GET /api/plugin-catalog 复核',
    '- 归档候选标记、feedback-store 二选一、推送（等 yufei 点头）',
  ].join('\n');
}
export function checkDrift(md, { suites, version, logActual, alertActual, file = 'doc' }) {
  const drift = [];
  for (const m of md.matchAll(/(\d+) ?套件/g))
    if (Number(m[1]) !== suites) drift.push(`${file} 写${m[1]}套件，自检${suites}`);
  for (const m of md.matchAll(/调度日志 ?(\d+) ?断言/g))
    if (logActual && m[1] !== logActual) drift.push(`${file} 写调度日志${m[1]}断言，实际${logActual}`);
  for (const m of md.matchAll(/自检告警 ?(\d+) ?断言/g))
    if (alertActual && m[1] !== alertActual) drift.push(`${file} 写自检告警${m[1]}断言，实际${alertActual}`);
  for (const m of md.matchAll(/v(1\.\d+\.\d+)/g))
    if (m[1] !== version) drift.push(`${file} 写v${m[1]}，实际v${version}`);
  return [...new Set(drift)];
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = readFileSync(path.join(here, 'VERSION'), 'utf8').trim();
  let out = '', failures = [];
  try { out = execFileSync(process.execPath, [path.join(here, 'test-all.mjs')], { encoding: 'utf8' }); }
  catch (e) { out = String(e.stdout ?? ''); failures.push('test-all 失败: ' + String(e.stderr ?? '').slice(0, 300)); }
  const pass = out.split('\n').filter(l => l.startsWith('ok ')).map(l => l.slice(3));
  let approvals = null;
  try {
    const { reconcileApprovals } = await import('./dispatch-log.mjs');
    const md = readFileSync(path.join(here, '..', '早上待点头-20270101.md'), 'utf8');
    approvals = reconcileApprovals(md.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2)), []);
  } catch { /* 无清单文件则跳过对账段 */ }
  // 口径核查：总单/索引/简报套件数与自检不一致则告警
  const drift = [];
  for (const f of ['daytime-wiring-master-20270101.md', 'tonight-artifacts-index-20270101.md']) {
    try {
      const md = readFileSync(path.join(here, '..', f), 'utf8');
      const logActual = pass.find(x => x.startsWith('调度日志'))?.match(/调度日志(\d+):/)?.[1];
      const alertActual = pass.find(x => x.startsWith('自检告警'))?.match(/自检告警(\d+):/)?.[1];
      drift.push(...checkDrift(md, { suites: pass.length, version, logActual, alertActual, file: f }));
    } catch (e) { if (e.code !== 'ENOENT') failures.push(`口径核查异常 ${f}: ${e.message}`); }
  }
  if (drift.length) {
    failures.push('口径漂移: ' + [...new Set(drift)].join('；'));
    writeFileSync(path.join(here, 'brief-alert.txt'), '口径漂移: ' + [...new Set(drift)].join('；') + '\n');
  }
  const report = renderSelfCheck({ version, date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }),
    suites: pass.length, pass, failures, approvals,
    alerts: (() => { try { return [readFileSync(path.join(here, 'brief-alert.txt'), 'utf8').trim()]; } catch { return []; } })() });
  if (process.argv[2]) writeFileSync(process.argv[2], report + '\n');
  // 自检后顺手刷新早上简报，口径与自检同源防漂移
  try { execFileSync(process.execPath, [path.join(here, 'make-brief.mjs')], { encoding: 'utf8' }); }
  catch { writeFileSync(path.join(here, 'brief-alert.txt'), '早上简报生成失败，口径可能过期\n'); console.error('make-brief 失败'); process.exitCode = 1; }
  console.log(report);
  process.exit(failures.length ? 1 : 0);
}
