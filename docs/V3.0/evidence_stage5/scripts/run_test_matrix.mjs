import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const OUT_DIR = path.join(ROOT, 'docs', 'V3.0', 'evidence_stage5');
const LOG_DIR = path.join(OUT_DIR, 'suites');
fs.mkdirSync(LOG_DIR, { recursive: true });

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const chain = pkg.scripts.test.split(' && ').map((s) => s.trim()).filter(Boolean);
const standalone = [
  'node tests/task-engine-state.mjs',
  'node tests/task-engine-recovery.mjs',
  'node tests/task-engine-reliability.mjs',
];
const suites = [
  ...chain.map((cmd, i) => ({ id: `npm-${String(i + 1).padStart(2, '0')}`, group: 'npm-test-chain', cmd })),
  ...standalone.map((cmd, i) => ({ id: `v3-extra-${String(i + 1).padStart(2, '0')}`, group: 'v3-standalone', cmd })),
];

function parseCounts(text) {
  const out = {};
  const m1 = text.match(/(\d+)\s*通过[，,\s]+(\d+)\s*失败/);
  if (m1) { out.pass = Number(m1[1]); out.fail = Number(m1[2]); }
  const m2 = text.match(/全部通过[：:]\s*(\d+)\s*项/);
  if (m2 && out.pass === undefined) { out.pass = Number(m2[1]); out.fail = 0; }
  const m3 = text.match(/(\d+)\s*passed[^0-9]+(\d+)\s*failed/i);
  if (m3 && out.pass === undefined) { out.pass = Number(m3[1]); out.fail = Number(m3[2]); }
  return out;
}

const results = [];
for (const s of suites) {
  const parts = s.cmd.split(/\s+/);
  const bin = parts.shift();
  const started = Date.now();
  const r = spawnSync(bin === 'node' ? process.execPath : bin, parts, {
    cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024, shell: false,
    env: { ...process.env, NO_COLOR: '1' },
  });
  const durationMs = Date.now() - started;
  const stdout = r.stdout ?? '';
  const stderr = r.stderr ?? '';
  const combined = [stdout, stderr].filter(Boolean).join('\n');
  const logName = `${s.id}.log`;
  fs.writeFileSync(path.join(LOG_DIR, logName), `$ ${s.cmd}\n[exit=${r.status ?? 'null'} signal=${r.signal ?? ''} durationMs=${durationMs}]\n\n${combined}\n`, 'utf8');
  const counts = parseCounts(combined);
  const lines = combined.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const summary = lines.filter((l) => /通过|失败|passed|failed|PASS|FAIL|exit/i.test(l)).slice(-3);
  results.push({
    id: s.id, group: s.group, cmd: s.cmd, exitCode: r.status,
    signal: r.signal ?? null, timedOut: Boolean(r.error?.code === 'ETIMEDOUT'),
    durationMs, log: `suites/${logName}`, ...counts, summary,
  });
  console.log(`${s.id} exit=${r.status} ${durationMs}ms ${counts.pass !== undefined ? `${counts.pass} pass/${counts.fail} fail` : ''} :: ${s.cmd}`);
}

const totalMs = results.reduce((n, r) => n + r.durationMs, 0);
const doc = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  repo: ROOT,
  npmTestChainSuites: chain.length,
  v3StandaloneSuites: standalone.length,
  totalSuites: results.length,
  passedSuites: results.filter((r) => r.exitCode === 0).length,
  failedSuites: results.filter((r) => r.exitCode !== 0).length,
  totalDurationMs: totalMs,
  results,
};
fs.writeFileSync(path.join(OUT_DIR, 'matrix.json'), JSON.stringify(doc, null, 2) + '\n', 'utf8');
const md = [
  '# 阶段 5 测试矩阵（原始运行摘要）',
  '',
  `- 生成时间：${doc.generatedAt}`,
  `- 环境：${doc.platform} / Node ${doc.node}`,
  `- package.json test 链：${doc.npmTestChainSuites} 套；V3.0 独立补充：${doc.v3StandaloneSuites} 套；合计 ${doc.totalSuites} 套`,
  `- 通过套件：${doc.passedSuites}；失败套件：${doc.failedSuites}；累计耗时：${(doc.totalDurationMs / 1000).toFixed(2)}s`,
  '',
  '| 编号 | 套件命令 | 退出码 | 耗时(ms) | 断言摘要 | 日志 |',
  '|---|---|---|---:|---|---|',
  ...results.map((r) => `| ${r.id} | \`${r.cmd}\` | ${r.exitCode} | ${r.durationMs} | ${r.pass !== undefined ? `${r.pass} 通过 / ${r.fail} 失败` : (r.summary.at(-1) || '').replaceAll('|', '/')} | \`${r.log}\` |`),
  '',
].join('\n');
fs.writeFileSync(path.join(OUT_DIR, 'matrix-summary.md'), md, 'utf8');
console.log(`\nMATRIX total=${doc.totalSuites} passed=${doc.passedSuites} failed=${doc.failedSuites} duration=${totalMs}ms`);
process.exit(doc.failedSuites ? 1 : 0);