#!/usr/bin/env node
/** 手机实况通知：真 HTTP 事件入队（完成/卡住/待点头）、since 过滤、mobile.html 轮询。 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { createPanelServer } from '../src/panel/server.mjs';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.log(`  ✗ ${n} ${d}`); } };

const ROOT = mkdtempSync(join(tmpdir(), 'mobile-notify-'));
const controller = new CollabController({ drivers: [new MockDriver({ id: 'mock-m', latencyMs: 10 })], sessionsRoot: ROOT });
const panel = createPanelServer({ controller, sessionsRoot: ROOT, sharedSyncRootDir: ROOT,
  dynamicSchedulerPath: join(ROOT, '.s.json'), globalExperiencePath: join(ROOT, 'ge.json'),
  dynamicIssueLogDir: join(ROOT, 'issues'), dynamicDispatchLogDir: join(ROOT, 'dlog'), schedulerTickIntervalMs: 0 });
const { url } = await panel.listen(0);
const call = async (method, path, body, headers = {}) => {
  const r = await fetch(url + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const token = JSON.parse(readFileSync(join(ROOT, 'bridge.token'), 'utf8')).token;
const bcall = (m, p, b) => call(m, p, b, { authorization: `Bearer ${token}` });

await call('POST', '/api/muse-console/overflow-config', { autoClaimAllIdle: false });
const t1 = (await call('POST', '/api/muse-console/action', { action: 'dispatch', title: '只读核对甲', etaMinutes: 5 })).data.task;
const t2 = (await call('POST', '/api/muse-console/action', { action: 'dispatch', title: '只读核对乙', etaMinutes: 5 })).data.task;
await bcall('POST', '/api/bridge/heartbeat', { seatId: 'doubao', status: 'idle' });
await bcall('POST', '/api/bridge/claim', { taskId: t1.id, seatId: 'doubao' });
await bcall('POST', '/api/bridge/report', { taskId: t1.id, seatId: 'doubao', status: 'done', conclusion: '完成甲' });
await bcall('POST', '/api/bridge/claim', { taskId: t2.id, seatId: 'doubao' });
await bcall('POST', '/api/bridge/report', { taskId: t2.id, seatId: 'doubao', status: 'stuck', conclusion: '卡在乙' });
// 待点头：派满 7 条待办触发拆分判断卡
for (let i = 0; i < 7; i++) await call('POST', '/api/muse-console/action', { action: 'dispatch', title: `待办${i}`, etaMinutes: 5 });
await call('GET', '/api/muse-console');

const all = await call('GET', '/api/mobile/notifications');
const kinds = (all.data?.items || []).map(n => n.kind);
ok('通知入队含任务完成/卡住/待点头', all.status === 200 && kinds.includes('task-done') && kinds.includes('task-stuck') && kinds.includes('decision'),
  JSON.stringify(kinds));
const latest = all.data.latestMs;
const none = await call('GET', `/api/mobile/notifications?since=${latest}`);
ok('since=latest 返回空', none.data.count === 0);
const some = await call('GET', `/api/mobile/notifications?since=${latest - 1}`);
ok('since 过滤只返回其后通知', some.data.count >= 1 && some.data.items.every(n => n.atMs > latest - 1));
const bad = await call('GET', '/api/mobile/notifications?since=not-a-time');
ok('since 非法 400', bad.status === 400);
const html = await (await fetch(`${url}/mobile.html`)).text();
ok('mobile.html 轮询通知接口且无 innerHTML', html.includes('/api/mobile/notifications?since=') && html.includes('setInterval') && !html.includes('innerHTML'));
await panel.close();
console.log(`\n全部通过：${pass} 项${fail ? `（失败 ${fail}）` : ''}`);
process.exit(fail ? 1 : 0);
