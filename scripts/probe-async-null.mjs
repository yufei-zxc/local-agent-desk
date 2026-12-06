// 探针：异步收尾「取值本身抛错」时，会不会留下静默僵尸锁。
//
// 复审 Q7-A 指出：settle({ ok: result.ok }) 的参数求值在 settle 之外，
// 若 controller.run resolve 成 null（或 reject 成非 Error），取值即抛，
// settle 根本没被调用；双参 then 的 onErr 接不到 onOk 的错，
// 尾部 .catch(()=>{}) 又空吞 → phase 永停 running、锁永 busy、且零日志。
//
// 本探针用真实 dispatch 复现，判据三条同时成立才算缺陷：
//   锁仍 busy + 记录仍 running + 收尾无任何日志。

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch, GuiLock, JobRegistry } from '../src/panel/workbench.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const unhandled = [];
process.on('unhandledRejection', (e) => { unhandled.push(e?.message ?? String(e)); });

async function scenario(name, run) {
  const tmp = mkdtempSync(join(tmpdir(), 'async-null-'));
  try {
    const lock = new GuiLock(join(tmp, '.gui-lock.json'));
    lock.init();
    const hub = { broadcast() {} };
    const jobs = new JobRegistry(hub);
    const driver = { id: 'workbuddy-ui', kind: 'workbuddy' };
    const logs = [];
    const controller = { drivers: [driver], previewRoute: () => ({ picked: { driver } }), run };
    const r = dispatch({ controller, sessionsRoot: tmp, lock, jobs, hub, log: (e) => logs.push(e) }, {
      objective: name,
      sessionLabel: 'asyncnull',
      tasks: [{ taskId: 'n1', title: 'x', brief: 'x', outputPath: 'o.md', requiredCapabilities: ['local-exec'] }],
    });
    await sleep(250);
    const snap = lock.snapshot();
    const rec = jobs.list()[0];
    const settleLogs = logs.filter((l) => String(l.action ?? '').startsWith('dispatch-') && l.action !== 'dispatch');
    console.log(`=== ${name} ===`);
    console.log('  sync status =', r.status);
    console.log('  phase =', rec?.phase, ' endedAt =', rec?.endedAt, ' error =', rec?.error);
    console.log('  lock.busy =', snap.busy);
    console.log('  收尾日志 =', JSON.stringify(settleLogs.map((l) => l.action)));
    return { busy: snap.busy, phase: rec?.phase, settleLogs: settleLogs.length };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const g1 = await scenario('run resolves null', () => Promise.resolve(null));
const g2 = await scenario('run rejects null', () => Promise.reject(null));
const g3 = await scenario('control: normal resolve', () => Promise.resolve({ ok: true, pendingApprovals: [] }));

console.log('');
console.log('未处理拒绝数 =', unhandled.length);

const broken = (g) => g.busy === true && g.phase === 'running';
const silent = (g) => g.settleLogs === 0;
let code = 0;

if (broken(g1) || broken(g2)) {
  console.log('【缺陷存在】收尾取值抛错 → settle 未执行 → 锁永 busy、记录永 running。');
  if (silent(g1) || silent(g2)) console.log('  且收尾零日志，故障现场完全消失（尾部空 catch 吞掉）。');
  code = 1;
} else {
  console.log('【已修复】非规范 resolve/reject 也被收尾，锁已释放、记录已终结。');
  if (silent(g1) && silent(g2)) {
    console.log('  但收尾无日志：可观测性不足，仍应记日志。');
    code = 1;
  }
}
if (g3.busy || g3.phase !== 'done') {
  console.log('【回归】正常路径反而坏了。');
  code = 1;
}
process.exit(code);