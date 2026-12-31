// 并发写同一文件冲突防护实测（2027-01-01，含镜像/等价路径）
import assert from 'node:assert';
import { runDispatchRound } from './index.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const now = Date.now();
const seats = [{ id: 'a', lastOkAt: now }, { id: 'b', lastOkAt: now }];
// 同文件两任务同轮：只派一条，另一条锁冲突跳过（派单即上锁的等价防护在调用方，
// 本轮内靠建议去重：同文件任务不得同轮双派）
let r = runDispatchRound({ now, seats, locks: {}, tasks: [
  { id: 'w1', title: '写A', status: 'queued', enqueuedAt: now, files: ['src/app.mjs'] },
  { id: 'w2', title: '也写A', status: 'queued', enqueuedAt: now + 1, files: ['src/app.mjs'] },
  { id: 'w3', title: '写B', status: 'queued', enqueuedAt: now + 2, files: ['src/b.mjs'] }] });
const dispatchedFiles = r.suggestions.map(s => s.task);
ok(!(dispatchedFiles.includes('w1') && dispatchedFiles.includes('w2')), '同文件不同轮双派');
ok(r.suggestions.length === 2, '异文件照常派');
// 镜像/等价路径：./src/app.mjs 与 src\app.mjs 与 src/app.mjs 视为同一文件
r = runDispatchRound({ now, seats, locks: { 'src/app.mjs': 'holder' }, tasks: [
  { id: 'holder', title: '持锁', status: 'running', etaMinutes: 600, startedAt: now, enqueuedAt: now, files: ['src/app.mjs'] },
  { id: 'm1', title: '镜像路径写', status: 'queued', enqueuedAt: now, files: ['./src/app.mjs'] },
  { id: 'm2', title: '反斜杠写', status: 'queued', enqueuedAt: now, files: ['src\\app.mjs'] }] });
ok(r.suggestions.length === 0, '等价路径锁冲突全拦');
r = runDispatchRound({ now, seats, locks: { 'SRC/App.mjs': 'holder' }, tasks: [
  { id: 'holder', title: '持锁', status: 'running', etaMinutes: 600, startedAt: now, enqueuedAt: now, files: ['SRC/App.mjs'] },
  { id: 'c1', title: '大小写写', status: 'queued', enqueuedAt: now, files: ['src/app.mjs'] }] });
ok(r.suggestions.length === 0, 'Windows大小写等价路径拦');
console.log(`FILE CONFLICT PASS ${n} assertions`);
