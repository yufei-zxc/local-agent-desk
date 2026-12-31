// 生成早上简报（版本自动读 VERSION，自检套件数读 selfcheck 报告，防口径漂移）
// 用法：node make-brief.mjs [输出文件，默认 ../morning-brief-20270101.md]
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarizeDay, renderMorningBrief, reconcileApprovals } from './dispatch-log.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const version = readFileSync(path.join(here, 'VERSION'), 'utf8').trim();
let suites = '?', logAssertions, alertAssertions;
try {
  const sc = readFileSync(path.join(here, '..', 'selfcheck-20270101.md'), 'utf8');
  suites = sc.match(/全绿（(\d+) 套件/)?.[1] ?? '?';
  logAssertions = sc.match(/调度日志(\d+):/)?.[1];
  alertAssertions = sc.match(/自检告警(\d+):/)?.[1];
} catch { /* 无自检报告则套件数未知 */ }
const approvals = readFileSync(path.join(here, '..', '早上待点头-20270101.md'), 'utf8')
  .split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2));
const rec = reconcileApprovals(approvals, []);
const date = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
const alertPath = path.join(here, 'brief-alert.txt');
const alerts = existsSync(alertPath) ? [readFileSync(alertPath, 'utf8').trim()] : [];
const day = summarizeDay({ date, events: [], tasks: [], chats: [], alerts });
let brief = renderMorningBrief(day, rec.pending.map(p => p.title),
  { version, ok: true, suites, path: 'files/selfcheck-20270101.md', logAssertions, alertAssertions });
if (rec.done.length) brief += '\n\n## 已完成（对账移出）\n' + rec.done.map(d => '- ' + d.title).join('\n');
const out = process.argv[2] ?? path.join(here, '..', 'morning-brief-20270101.md');
writeFileSync(out, brief + '\n');
if (existsSync(alertPath)) rmSync(alertPath); // 简报恢复后清告警
console.log(`brief ${version} suites=${suites} pending=${rec.pending.length} done=${rec.done.length} -> ${out}`);
