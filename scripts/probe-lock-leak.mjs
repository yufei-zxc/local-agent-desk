// 隔离探针：确认 dispatch() 在「拿到 GUI 锁之后、controller.run 之前」抛异常会漏锁。
// 只读活项目源码，不写活项目任何文件；临时目录用完即删。
//
// 触发方式：把 sessionsRoot 指向一个「已存在的普通文件」，
// 于是 workbench.mjs 的 mkdirSync(artifactsDir, {recursive:true}) 必然抛 ENOTDIR/EEXIST。
// 该行位于 lock.acquire 之后、controller.run(...).catch 之前，没有 try 保护。

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch, GuiLock, JobRegistry } from '../src/panel/workbench.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'lockleak-'));
let exitCode = 0;

try {
  // sessionsRoot 是个文件，不是目录
  const notADir = join(tmp, 'i-am-a-file');
  writeFileSync(notADir, 'x', 'utf8');

  const lock = new GuiLock(join(tmp, '.gui-lock.json'));
  lock.init();

  const guiDriver = { id: 'workbuddy-ui', kind: 'workbuddy' };
  const controller = {
    drivers: [guiDriver],
    previewRoute: () => ({ picked: { driver: guiDriver } }),
    run: () => Promise.resolve({ ok: true }),
  };
  // 必须用真 JobRegistry：手写替身若缺 abort，dispatch 会抛 TypeError 顶替原始错误，
  // 探针只看锁状态就会给出假阳性的【已修复】（复审 M2 实测踩到）。
  const hub = { broadcast() {} };
  const jobs = new JobRegistry(hub);
  const log = () => {};

  console.log('派单前 lock.busy =', lock.snapshot().busy);

  let threw = null;
  try {
    dispatch({ controller, sessionsRoot: notADir, lock, jobs, hub, log }, {
      objective: '探针',
      sessionLabel: 'lockleak',
      tasks: [{
        taskId: 't1',
        title: '探针任务',
        brief: '不会真的执行',
        outputPath: 'out.md',
        requiredCapabilities: ['local-exec'],
      }],
    });
  } catch (e) {
    threw = e;
  }

  console.log('dispatch 是否抛异常 =', threw ? `是（${threw.code ?? threw.message}）` : '否');
  const after = lock.snapshot();
  console.log('派单后 lock.busy =', after.busy);
  if (after.busy) {
    console.log('  占用者 =', after.driverId, ' 会话 =', after.sessionId);
  }

  // 再派一单，看是不是被永久 409 挡住。
  // 注意：修复后 dispatch 在异常路径会重抛，所以这里必须包 try —— 否则探针自己会崩。
  let secondDesc = '';
  try {
    const second = dispatch({ controller, sessionsRoot: notADir, lock, jobs, hub, log }, {
      objective: '探针第二单',
      sessionLabel: 'lockleak2',
      tasks: [{
        taskId: 't2', title: '探针任务2', brief: 'x', outputPath: 'out2.md',
        requiredCapabilities: ['local-exec'],
      }],
    });
    secondDesc = `status=${second.status} ${second.payload?.code ?? ''}`;
  } catch (e) {
    secondDesc = `抛异常（${e.code ?? e.message}）—— 未被 409 挡住`;
  }
  console.log('第二单 =', secondDesc);
  console.log('第二单后 lock.busy =', lock.snapshot().busy);

  console.log('');
  // 判据必须同时要求「抛的是原始文件系统错误」，否则接口不匹配造成的 TypeError
  // 也会因为锁恰好已释放而被误判成修复成功。
  const isOriginalFsError = !!threw && ['ENOTDIR', 'ENOENT', 'EEXIST'].includes(threw.code);
  if (!isOriginalFsError && threw) {
    console.log(`【证据无效】抛出的不是原始文件系统错误，而是：${threw.message}`);
    exitCode = 4;
  } else if (threw && after.busy) {
    console.log('【缺陷存在】拿锁后同步段抛异常 → 锁未释放，后续 GUI 派单被永久 409 挡住。');
    exitCode = 1;
  } else if (!threw) {
    console.log('【未复现】mkdirSync 没抛异常，这个触发路径不成立，需另找。');
    exitCode = 2;
  } else {
    console.log('【已修复】异常路径下锁被正确释放，且原始错误未被顶替。');
    exitCode = 0;
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

process.exit(exitCode);