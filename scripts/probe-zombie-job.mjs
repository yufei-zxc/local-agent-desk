// 隔离探针：确认「锁泄漏已修」之后仍残留的僵尸任务记录缺陷。
// 触发：让 hub.broadcast 在 jobs.start 之后抛异常（即 session.updated 那次）。
// 预期缺陷：catch 只 release 锁，不回滚 JobRegistry，留下 phase='running' 的僵尸记录，
//           前端顶栏会一直显示「在跑」，且没有任何后续事件会把它收尾。

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch, GuiLock, JobRegistry } from '../src/panel/workbench.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'zombie-'));
let code = 0;
try {
  const lock = new GuiLock(join(tmp, '.gui-lock.json'));
  lock.init();

  let n = 0;
  const hub = {
    broadcast(evt) {
      n++;
      // 第 1 次是 jobs.start 内部的 job.phase（放行）；
      // 第 2 次是 dispatch 里的 session.updated（抛）。
      if (n === 2) throw new Error('模拟 SSE 广播失败');
    },
  };
  const jobs = new JobRegistry(hub);

  const guiDriver = { id: 'workbuddy-ui', kind: 'workbuddy' };
  const controller = {
    drivers: [guiDriver],
    previewRoute: () => ({ picked: { driver: guiDriver } }),
    run: () => Promise.resolve({ ok: true }),
  };

  let threw = null;
  try {
    dispatch({ controller, sessionsRoot: tmp, lock, jobs, hub, log: () => {} }, {
      objective: '僵尸记录探针',
      sessionLabel: 'zombie',
      tasks: [{
        taskId: 'z1', title: '探针', brief: '不会真跑', outputPath: 'o.md',
        requiredCapabilities: ['local-exec'],
      }],
    });
  } catch (e) { threw = e; }

  console.log('dispatch 抛异常 =', threw ? `是（${threw.message}）` : '否');
  console.log('锁 busy =', lock.snapshot().busy, '（应为 false，锁泄漏那条已修）');

  const recs = [...jobs.jobs.values()];
  console.log('JobRegistry 记录数 =', recs.length);
  for (const r of recs) {
    console.log(`  会话=${r.sessionId} phase=${r.phase} endedAt=${r.endedAt} error=${r.error}`);
  }

  const zombie = recs.filter((r) => r.phase === 'running');
  console.log('');
  if (zombie.length) {
    console.log(`【缺陷存在】残留 ${zombie.length} 条 phase=running 的僵尸记录，无人收尾，前端会一直显示「在跑」。`);
    code = 1;
  } else if (!threw) {
    console.log('【未复现】没触发异常，触发路径不成立。');
    code = 2;
  } else {
    console.log('【已修复】异常路径下任务记录已被正确收尾，无僵尸。');
    code = 0;
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);