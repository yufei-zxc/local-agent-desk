#!/usr/bin/env node
/** 席位健康预测：历史构造分级、选席避让高风险、滚动记录落盘、HTTP 接口。 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DynamicScheduler, forecastSeatHealth, suggestSeat, rankSeats } from '../src/panel/dynamicScheduler.mjs';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { createPanelServer } from '../src/panel/server.mjs';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.log(`  ✗ ${n} ${d}`); } };
const T0 = Date.UTC(2027, 0, 15, 6, 0, 0);
const seat = (id, at) => ({ seatId: id, at: new Date(at).toISOString(), status: 'idle', idleSince: new Date(at).toISOString(), currentTaskId: null });

console.log('[1] 预测分级');
{
  const state = { seats: { good: seat('good', T0), bad: seat('bad', T0), fresh: seat('fresh', T0) }, tasks: [],
    scoreboard: {
      good: { attempts: 10, success: 10, failed: 0, stuck: 0, costSamples: 0, totalCost: 0, timeSamples: 0, totalMs: 0 },
      bad: { attempts: 10, success: 2, failed: 5, stuck: 3, costSamples: 0, totalCost: 0, timeSamples: 0, totalMs: 0 },
    },
    seatHistory: {
      good: { heartbeats: [T0 - 60000, T0 - 30000, T0], outcomes: Array(5).fill({ at: '', status: 'done' }) },
      bad: { heartbeats: [T0 - 900000, T0 - 600000, T0], outcomes: Array(5).fill({ at: '', status: 'failed' }) },
    } };
  const g = forecastSeatHealth(state, 'good', T0);
  const b = forecastSeatHealth(state, 'bad', T0);
  const f = forecastSeatHealth(state, 'fresh', T0);
  ok('好席位低风险、坏席位高风险、新席位样本不足', g.level === 'low' && b.level === 'high' && f.level === 'unknown',
    JSON.stringify([g, b, f].map(x => [x.seatId, x.risk, x.level])));
  ok('可用性与风险互补且带依据', b.availability < g.availability && b.factors.length >= 2);
  const off = forecastSeatHealth(state, 'good', T0 + 10 * 60000);
  ok('心跳过期判离线且风险上升', off.online === false && off.risk > g.risk);
  const ranked = rankSeats(state, T0);
  ok('rankSeats 降权后好席位在坏席位前', ranked[0].seatId === 'good' && ranked.at(-1).seatId === 'bad');
  ok('suggestSeat 避开高风险', suggestSeat(state, T0).seatId === 'good');
  const onlyBad = { ...state, seats: { bad: seat('bad', T0) } };
  ok('只剩高风险时兜底不饿死', suggestSeat(onlyBad, T0).seatId === 'bad');
}

console.log('[2] 滚动记录随持久化');
{
  const dir = mkdtempSync(join(tmpdir(), 'seat-health-'));
  const path = join(dir, 'sched.json');
  let now = T0;
  const s = new DynamicScheduler({ path, now: () => now });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  s.heartbeat({ seatId: 'doubao', status: 'idle' }, now);
  now += 30000; s.heartbeat({ seatId: 'doubao', status: 'idle' }, now);
  const t = s.dispatch({ title: '只读核对', etaMinutes: 5 }, now).task;
  s.claim(t.id, 'doubao', now);
  s.report({ taskId: t.id, seatId: 'doubao', status: 'done', conclusion: 'ok' }, now + 1000);
  const s2 = new DynamicScheduler({ path, now: () => now });
  ok('心跳与结果滚动记录重载后仍在',
    s2.state.seatHistory.doubao.heartbeats.length === 2 && s2.state.seatHistory.doubao.outcomes.at(-1).status === 'done');
  ok('healthForecast 视图含该席位', s2.healthForecast(now).seats.some(x => x.seatId === 'doubao'));
}

console.log('[3] HTTP 接口');
{
  const ROOT = mkdtempSync(join(tmpdir(), 'seat-health-http-'));
  const controller = new CollabController({ drivers: [new MockDriver({ id: 'mock-h', latencyMs: 10 })], sessionsRoot: ROOT });
  const panel = createPanelServer({ controller, sessionsRoot: ROOT, dynamicSchedulerPath: join(ROOT, '.s.json'), schedulerTickIntervalMs: 0 });
  const { url } = await panel.listen(0);
  const r = await fetch(`${url}/api/seats/health-forecast`);
  const d = await r.json();
  ok('GET /api/seats/health-forecast 200 带 summary', r.status === 200 && d.ok && d.summary && Array.isArray(d.seats));
  await panel.close();
}
console.log(`\n全部通过：${pass} 项${fail ? `（失败 ${fail}）` : ''}`);
process.exit(fail ? 1 : 0);
