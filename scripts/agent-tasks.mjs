#!/usr/bin/env node
/**
 * 把「豆包的任务拆解与完成状态」推到工作台面板。
 *
 *   node scripts/agent-tasks.mjs push --file payload.json
 *   node scripts/agent-tasks.mjs set --run <runId> --task <taskId> --status completed
 *   node scripts/agent-tasks.mjs show [--run <runId>]
 *
 * payload.json 形状：
 *   { "id":"run-x", "title":"这次要干什么", "note":"可选",
 *     "tasks":[{"id":"t1","subject":"第一步","status":"pending","detail":"可选"}] }
 *
 * 端口不写死：面板绑不上 7788 会顺延到 7789..7797，这里扫一遍认「有 lock 字段」的指纹。
 */
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const cmd = args[0] ?? 'show';
function flag(name, fallback = null) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

async function findPanel(explicit) {
  const ports = explicit ? [Number(explicit)] : Array.from({ length: 10 }, (_, i) => 7788 + i);
  for (const p of ports) {
    try {
      const r = await fetch(`http://127.0.0.1:${p}/api/health`, { signal: AbortSignal.timeout(2000) });
      if (!r.ok) continue;
      const j = await r.json();
      if (j && Object.prototype.hasOwnProperty.call(j, 'lock')) return `http://127.0.0.1:${p}`;
    } catch { /* 换下一个端口 */ }
  }
  throw new Error('找不到在跑的面板（扫了 7788-7797）。先启动工作台。');
}

async function post(base, path, body) {
  const r = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `${r.status} ${r.statusText}`);
  return j;
}

const CN = { pending: '待办', in_progress: '进行中', completed: '已完成', blocked: '受阻', deleted: '已移除' };

function printRun(run) {
  const p = run.progress;
  console.log(`\n${run.title}  [${run.id}]`);
  console.log(`进度 ${p.completed}/${p.effective}（${p.percent}%）  进行中 ${p.running}  待办 ${p.pending}  受阻 ${p.blocked}`);
  run.tasks.forEach((t, i) => {
    console.log(`  ${String(i + 1).padStart(2)}. ${CN[t.status] ?? t.status}  ${t.subject}`);
  });
}

try {
  const base = await findPanel(flag('port'));
  if (cmd === 'push') {
    const file = flag('file');
    if (!file) throw new Error('push 需要 --file <payload.json>');
    const payload = JSON.parse(readFileSync(file, 'utf8'));
    const r = await post(base, '/api/agent-tasks', payload);
    printRun(r.run);
  } else if (cmd === 'set') {
    const runId = flag('run'); const taskId = flag('task'); const status = flag('status');
    if (!runId || !taskId || !status) throw new Error('set 需要 --run --task --status');
    const r = await post(base, '/api/agent-tasks/status', { runId, taskId, status, detail: flag('detail') });
    printRun(r.run);
  } else if (cmd === 'show') {
    const id = flag('run');
    const r = await fetch(`${base}/api/agent-tasks${id ? `?id=${encodeURIComponent(id)}` : ''}`, { signal: AbortSignal.timeout(10000) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? '读取失败');
    if (j.run) printRun(j.run);
    else if (j.current) printRun(j.current);
    else console.log('还没有任何执行批次');
  } else {
    throw new Error(`未知命令：${cmd}（可用 push / set / show）`);
  }
} catch (e) {
  console.error(`[agent-tasks] ${e.message}`);
  process.exit(1);
}