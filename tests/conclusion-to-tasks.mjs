#!/usr/bin/env node
/** 会议结论自动转任务：真起面板 HTTP 验证入队/防重复/空结论不入队。 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { Notifier } from '../src/notify/channels.mjs';
import { createPanelServer } from '../src/panel/server.mjs';

let pass = 0; let fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); } };

const TMP = mkdtempSync(join(tmpdir(), 'conclusion-to-tasks-'));
const ROOT = join(TMP, 'sessions');
function writeRoom(id, speeches) {
  const dir = join(ROOT, 'rooms', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'meta.json'), JSON.stringify({
    id, topic: `议题 ${id}`, rulesetId: 'groupchat', createdAt: 1700000000000,
    participants: [{ id: 'p1', name: '甲', driverId: 'mock-a' }, { id: 'p2', name: '乙', driverId: 'mock-b' }],
  }));
  const ev = (seq, type, payload = {}, extra = {}) => ({ seq, at: 1700000000000 + seq, type, actorId: null, audience: 'all', round: 1, phase: 'discussion', payload, ...extra });
  const events = [ev(1, 'room.created', { roomId: id }),
    ...speeches.map((content, i) => ev(2 + i, 'speech', { content }, { actorId: i % 2 ? 'p2' : 'p1' })),
    ev(2 + speeches.length, 'game.ended', {})];
  writeFileSync(join(dir, 'events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
}
writeRoom('room-x', ['先把接线做完', '再补回归测试']);
writeRoom('room-empty', []);

const controller = new CollabController({
  drivers: [new MockDriver({ id: 'mock-a', latencyMs: 1 }), new MockDriver({ id: 'mock-b', latencyMs: 1 })],
  sessionsRoot: ROOT,
  notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox.jsonl') }),
});
const panel = createPanelServer({ controller, sessionsRoot: ROOT, log: () => {}, schedulerTickIntervalMs: 0, dynamicTickIntervalMs: 0 });
panel.scheduler.setOverflowConfig({ autoClaimAllIdle: false });
const { url } = await panel.listen(0);
const call = async (method, path, body) => {
  const res = await fetch(url + path, { method, headers: { 'content-type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};

const first = await call('POST', '/api/room-conclusions/to-tasks', { roomId: 'room-x' });
ok('roomId 转任务 → 200 且入队 2 条', first.status === 200 && first.data?.created?.length === 2, JSON.stringify(first.data));
const tasks1 = panel.scheduler.state.tasks.filter((t) => t.sourceRoomId === 'room-x');
ok('任务带 sourceRoomId 标记且在 todo 队列', tasks1.length === 2 && tasks1.every((t) => t.status === 'todo' && t.externalRef.startsWith('room-conclusion:room-x:')));

const second = await call('POST', '/api/room-conclusions/to-tasks', { roomId: 'room-x' });
ok('同 roomId 再转 → 不重复入队，返回已转任务', second.status === 200 && second.data?.created?.length === 0 && second.data?.existing?.length === 2 && second.data?.duplicate === true, JSON.stringify(second.data));
ok('队列里仍只有 2 条该房间任务', panel.scheduler.state.tasks.filter((t) => t.sourceRoomId === 'room-x').length === 2);

const empty = await call('POST', '/api/room-conclusions/to-tasks', { roomId: 'room-empty' });
ok('空结论房间 → 不入队', empty.status === 200 && empty.data?.created?.length === 0 && panel.scheduler.state.tasks.filter((t) => t.sourceRoomId === 'room-empty').length === 0, JSON.stringify(empty.data));

const byText = await call('POST', '/api/room-conclusions/to-tasks', { text: '- 写周报\n- 整理发票', topic: '杂事' });
ok('text+topic 直接转 → 入队 2 条', byText.status === 200 && byText.data?.created?.length === 2, JSON.stringify(byText.data));
const byText2 = await call('POST', '/api/room-conclusions/to-tasks', { text: '- 写周报\n- 整理发票', topic: '杂事' });
ok('同 text 再转 → 不重复', byText2.data?.created?.length === 0 && byText2.data?.existing?.length === 2);

const bad = await call('POST', '/api/room-conclusions/to-tasks', {});
ok('缺 roomId 与 text → 400', bad.status === 400);
const missing = await call('POST', '/api/room-conclusions/to-tasks', { roomId: 'no-such-room' });
ok('房间不存在 → 404', missing.status === 404, JSON.stringify(missing.data));

await panel.close();
console.log(`\n${fail ? '失败' : '全部通过'}：${pass} 项通过，${fail} 项失败`);
process.exit(fail ? 1 : 0);
