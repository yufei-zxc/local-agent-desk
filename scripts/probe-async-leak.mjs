// 探针：异步路径（controller.run 的 then/catch）是否存在与 M1 同类的漏锁。
// 那两段是：jobs.finish(...) → lock.release(...)，finish 内部会 hub.broadcast。
// 若 finish 抛错，release 永不执行 → 锁泄漏。同步段与异步段现均已隔离修复。
// 注意：本探针只覆盖「finish 自身抛错」；「收尾取值抛错」另见 probe-async-null.mjs。

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch, GuiLock, JobRegistry } from '../src/panel/workbench.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'async-leak-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let code = 0;

// 记录未处理拒绝：Node 默认会因此终止进程，面板会直接挂掉。
// NO_REJECTION_LISTENER=1 时不装监听器 —— 用于子进程验证「进程是否真的崩」，
// 因为装了监听器就会阻止 Node 的默认终止行为，只测监听器会漏掉那一层。
const unhandled = [];
if (!process.env.NO_REJECTION_LISTENER) {
  process.on('unhandledRejection', (e) => { unhandled.push(e?.message ?? String(e)); });
}

try {
  const lock = new GuiLock(join(tmp, '.gui-lock.json'));
  lock.init();

  let failFinishBroadcast = false;
  const hub = {
    broadcast(evt) {
      // finish 会广播 job.phase；派单同步段的广播一律放行
      if (failFinishBroadcast && evt === 'job.phase') throw new Error('收尾广播失败');
    },
  };
  const jobs = new JobRegistry(hub);
  const driver = { id: 'workbuddy-ui', kind: 'workbuddy' };
  const controller = {
    drivers: [driver],
    previewRoute: () => ({ picked: { driver } }),
    run: () => Promise.resolve({ ok: true }),   // 走 .then 分支
  };

  const r = dispatch({ controller, sessionsRoot: tmp, lock, jobs, hub, log: () => {} }, {
    objective: '异步漏锁探针',
    sessionLabel: 'asyncleak',
    tasks: [{ taskId: 'b1', title: 'x', brief: 'x', outputPath: 'o.md', requiredCapabilities: ['local-exec'] }],
  });
  console.log('dispatch 同步返回 status =', r.status);
  console.log('跑完前 lock.busy =', lock.snapshot().busy);

  // 让 run 完成后的收尾广播失败
  failFinishBroadcast = true;
  await sleep(300);

  const snap = lock.snapshot();
  console.log('收尾后 lock.busy =', snap.busy);
  const rec = jobs.list()[0];
  console.log('任务记录 phase =', rec?.phase, ' endedAt =', rec?.endedAt);

  console.log('');
  console.log('未处理的 Promise 拒绝数 =', unhandled.length, unhandled.join(' / '));
  if (unhandled.length) {
    console.log('  → Node 默认对未处理拒绝是终止进程，真实面板会直接崩掉，不只是漏锁。');
  }
  if (snap.busy) {
    console.log('【缺陷存在】异步收尾路径 jobs.finish 抛错 → lock.release 未执行 → 锁泄漏。');
    console.log('  与同步段 M1 同类；异步段已加 settle 隔离，出现此结论说明隔离被破坏。');
    code = 1;
  } else {
    console.log('【不成立】异步路径锁已释放，无泄漏。');
    code = 0;
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);