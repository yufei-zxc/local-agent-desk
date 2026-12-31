#!/usr/bin/env node
/** 经验注入命中率：注入记录 → 任务 done/failed 回报结算 → stats 命中率 + HTTP 只读接口。 */
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GlobalExperienceLibrary } from '../src/panel/globalExperience.mjs';
import { DynamicScheduler } from '../src/panel/dynamicScheduler.mjs';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { Notifier } from '../src/notify/channels.mjs';
import { createPanelServer } from '../src/panel/server.mjs';

let pass = 0; let fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); } };

const TMP = mkdtempSync(join(tmpdir(), 'experience-hit-rate-'));
const T0 = Date.UTC(2027, 0, 15, 6, 0, 0);
let clock = T0;

// [1] 库层：注入记录与结算
const lib = new GlobalExperienceLibrary({ path: join(TMP, 'gx.json'), now: () => clock });
const picked = lib.injectForTask({ id: 't-a', title: 'panel 接线重启', tags: ['panel'], label: 'programming' }, clock);
ok('注入返回条目且记录落库', picked.tips.length >= 3 && lib.stats().totalInjections === 1 && lib.stats().pending === 1);
ok('未结算时命中率为 null', lib.stats().hitRate === null);
lib.recordOutcome('t-a', true, clock);
let st = lib.stats();
ok('done 结算后命中率 1', st.hits === 1 && st.misses === 0 && st.hitRate === 1, JSON.stringify(st));
ok('按条目明细：注入条目 hits=1', picked.tips.every((t) => st.byEntry[t.id]?.injected === 1 && st.byEntry[t.id]?.hits === 1));
lib.recordOutcome('t-a', false, clock);
ok('重复结算幂等，不改已记结果', lib.stats().hits === 1 && lib.stats().misses === 0);
lib.injectForTask({ id: 't-b', title: 'panel 接线', tags: ['panel'] }, clock);
lib.recordOutcome('t-b', false, clock);
st = lib.stats();
ok('一中一失命中率 0.5', st.totalInjections === 2 && st.hitRate === 0.5, JSON.stringify(st));
// 持久化：重开同文件统计还在
const lib2 = new GlobalExperienceLibrary({ path: join(TMP, 'gx.json'), now: () => clock });
ok('统计随经验库文件持久化', lib2.stats().totalInjections === 2 && lib2.stats().hitRate === 0.5);

// [2] 调度器真路径：派单→领活注入→回报 done/failed 自动结算
const sched = new DynamicScheduler({ path: join(TMP, 'sched.json'), now: () => clock, log: () => {} });
sched.setOverflowConfig({ autoClaimAllIdle: false });
sched.heartbeat({ seatId: 'seat-1', status: 'idle' }, clock);
const d1 = sched.dispatch({ title: 'panel 接线核对', brief: '核对重启路径', etaMinutes: 10 }, clock);
sched.claim(d1.task.id, 'seat-1', clock);
ok('领活注入已记录', sched.experienceLibrary.stats().totalInjections === 1);
sched.report({ taskId: d1.task.id, seatId: 'seat-1', status: 'done', conclusion: '完成' }, clock);
ok('report done 自动记命中', sched.experienceLibrary.stats().hits === 1 && sched.experienceLibrary.stats().hitRate === 1);
const d2 = sched.dispatch({ title: 'panel 插件核对', brief: '核对 DOM', etaMinutes: 10 }, clock);
sched.claim(d2.task.id, 'seat-1', clock);
sched.report({ taskId: d2.task.id, seatId: 'seat-1', status: 'failed', conclusion: '失败' }, clock);
ok('report failed 自动记未命中，命中率 0.5', sched.experienceLibrary.stats().hitRate === 0.5, JSON.stringify(sched.experienceLibrary.stats()));

// [3] HTTP 只读接口
const ROOT = join(TMP, 'sessions');
mkdirSync(ROOT, { recursive: true });
const controller = new CollabController({
  drivers: [new MockDriver({ id: 'mock-a', latencyMs: 1 })],
  sessionsRoot: ROOT,
  notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox.jsonl') }),
});
const panel = createPanelServer({ controller, sessionsRoot: ROOT, log: () => {}, now: () => clock, schedulerTickIntervalMs: 0, dynamicTickIntervalMs: 0 });
panel.scheduler.setOverflowConfig({ autoClaimAllIdle: false });
const { url } = await panel.listen(0);
const call = async (method, path, body, headers = {}) => {
  const res = await fetch(url + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const before = await call('GET', '/api/experience/stats');
ok('GET /api/experience/stats 初始为零', before.status === 200 && before.data?.totalInjections === 0 && before.data?.hitRate === null, JSON.stringify(before.data));
const disp = await call('POST', '/api/muse-console/action', { action: 'dispatch', title: 'panel 接线任务', brief: 'x', etaMinutes: 10 });
const taskId = disp.data?.task?.id;
const { readFileSync } = await import('node:fs');
const token = JSON.parse(readFileSync(join(ROOT, 'bridge.token'), 'utf8')).token;
const auth = { authorization: `Bearer ${token}` };
await call('POST', '/api/bridge/heartbeat', { seatId: 'muse', status: 'idle' }, auth);
await call('POST', '/api/bridge/claim', { taskId, seatId: 'muse' }, auth);
await call('POST', '/api/bridge/report', { taskId, seatId: 'muse', status: 'done', conclusion: 'ok' }, auth);
const after = await call('GET', '/api/experience/stats');
ok('HTTP 全链路后命中率 1 且有条目明细', after.data?.totalInjections === 1 && after.data?.hitRate === 1 && Object.keys(after.data?.byEntry || {}).length >= 3, JSON.stringify(after.data));
await panel.close();

console.log(`\n${fail ? '失败' : '全部通过'}：${pass} 项通过，${fail} 项失败`);
process.exit(fail ? 1 : 0);
