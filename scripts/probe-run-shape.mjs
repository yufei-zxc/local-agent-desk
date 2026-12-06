// 探针：controller.run 的「返回值形状」异常时会不会漏锁。
//
// 收敛复审 R1 备案的预存路径：dispatch 直接对 controller.run(...) 的返回值调 .then，
// 若 run 返回非 thenable（undefined / 普通对象）或本身同步抛错，
// .then 这一步就抛在 try 之外 —— settle 从未被调用，锁与记录双双僵尸。
//
// 判据：锁仍 busy 或记录仍 running 即缺陷。

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch, GuiLock, JobRegistry } from '../src/panel/workbench.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.on('unhandledRejection', () => {});

async function scenario(name, run) {
  const tmp = mkdtempSync(join(tmpdir(), 'run-shape-'));
  try {
    const lock = new GuiLock(join(tmp, '.gui-lock.json'));
    lock.init();
    const jobs = new JobRegistry({ broadcast() {} });
    const driver = { id: 'workbuddy-ui', kind: 'workbuddy' };
    const logs = [];
    const controller = { drivers: [driver], previewRoute: () => ({ picked: { driver } }), run };
    let threw = null;
    try {
      dispatch({ controller, sessionsRoot: tmp, lock, jobs, hub: { broadcast() {} }, log: (e) => logs.push(e) }, {
        objective: name,
        sessionLabel: 'runshape',
        tasks: [{ taskId: 'r1', title: 'x', brief: 'x', outputPath: 'o.md', requiredCapabilities: ['local-exec'] }],
      });
    } catch (e) { threw = e?.message ?? String(e); }
    await sleep(200);
    const rec = jobs.list()[0];
    const busy = lock.snapshot().busy;
    console.log(`=== ${name} ===`);
    console.log('  同步抛出 =', threw);
    console.log('  phase =', rec?.phase, ' endedAt =', rec?.endedAt);
    console.log('  lock.busy =', busy);
    console.log('  日志 =', JSON.stringify(logs.map((l) => l.action)));
    return { busy, phase: rec?.phase };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const cases = [
  ['run 返回 undefined', () => undefined],
  ['run 返回普通对象', () => ({ ok: true })],
  ['run 同步抛错', () => { throw new Error('run 同步炸了'); }],
  ['run 返回 then getter 抛错的 thenable', () => ({ get then() { throw new Error('then getter 炸了'); } })],
];

const results = [];
for (const [name, run] of cases) results.push([name, await scenario(name, run)]);

const control = await scenario('对照：正常 Promise', () => Promise.resolve({ ok: true }));

console.log('');
const broken = results.filter(([, r]) => r.busy || r.phase === 'running');
let code = 0;
if (broken.length) {
  console.log(`【缺陷存在】${broken.length}/${results.length} 种畸形返回漏锁：`);
  for (const [n] of broken) console.log('  - ' + n);
  code = 1;
} else {
  console.log('【已修复】四种畸形返回都被收尾，锁已释放、记录已终结。');
}
if (control.busy || control.phase !== 'done') {
  console.log('【回归】正常 Promise 路径反而坏了。');
  code = 1;
}
process.exit(code);