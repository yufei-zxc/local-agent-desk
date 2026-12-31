#!/usr/bin/env node
/** 成本路由：轻走免费、重可走付费、免费全忙兜底、赶时间按分、tick 真接入。 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DynamicScheduler, costRoutePreview, seatCostTier } from '../src/panel/dynamicScheduler.mjs';

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.log(`  ✗ ${n} ${d}`); } };
const T0 = Date.UTC(2027, 0, 15, 6, 0, 0);
const seat = (id, at = T0, status = 'idle') => ({ seatId: id, at: new Date(at).toISOString(), status, idleSince: new Date(at).toISOString(), currentTaskId: null });
const light = { id: 'l1', title: '只读核对配置', brief: '一句话列出', etaMinutes: 5, files: ['a.json'] };
const heavy = { id: 'h1', title: '全链路重构多模块迁移', brief: '详'.repeat(600), etaMinutes: 50, files: ['a', 'b', 'c', 'd'] };

console.log('[1] 成本档位与预览');
{
  const state = { seats: { doubao: seat('doubao'), neon: seat('neon'), mystery: seat('mystery') }, tasks: [], scoreboard: {}, seatHistory: {} };
  ok('已知席位档位：豆包免费、neon付费、未知unknown',
    seatCostTier(state, 'doubao').tier === 'free' && seatCostTier(state, 'neon').tier === 'paid' && seatCostTier(state, 'mystery').tier === 'unknown');
  ok('轻任务推荐免费席位', costRoutePreview(state, light, T0).recommendedSeatId === 'doubao');
  ok('重任务推荐付费席位', costRoutePreview(state, heavy, T0).recommendedSeatId === 'neon');
  const busyFree = { ...state, tasks: [{ id: 'x', seatId: 'doubao', status: 'running' }, { id: 'y', seatId: 'mystery', status: 'running' }] };
  const fb = costRoutePreview(busyFree, light, T0);
  ok('免费全忙轻任务兜底付费并说明', fb.recommendedSeatId === 'neon' && /兜底/.test(fb.fallback || ''), JSON.stringify(fb));
  const noPaid = { seats: { doubao: seat('doubao') }, tasks: [], scoreboard: {}, seatHistory: {} };
  const fb2 = costRoutePreview(noPaid, heavy, T0);
  ok('无付费重任务兜底免费', fb2.recommendedSeatId === 'doubao' && /兜底/.test(fb2.fallback || ''));
  const urgentState = { seats: { doubao: seat('doubao'), neon: seat('neon') }, tasks: [], seatHistory: {},
    scoreboard: { doubao: { attempts: 10, success: 3, failed: 7, stuck: 0 }, neon: { attempts: 10, success: 10, failed: 0, stuck: 0 } } };
  ok('赶时间（error）按记分牌分优先不看成本',
    costRoutePreview(urgentState, { ...light, priority: 'error' }, T0).recommendedSeatId === 'neon');
  const measured = { seats: {}, tasks: [], seatHistory: {},
    scoreboard: { a: { costSamples: 3, totalCost: 0 }, b: { costSamples: 2, totalCost: 4 } } };
  ok('记分牌实测 avgCost 优先于名字', seatCostTier(measured, 'a').tier === 'free' && seatCostTier(measured, 'b').tier === 'paid' && seatCostTier(measured, 'b').avgCost === 2);
}

console.log('[2] tick 真接入：付费席位不抢轻任务');
{
  const dir = mkdtempSync(join(tmpdir(), 'cost-route-'));
  const s = new DynamicScheduler({ path: join(dir, 's.json'), now: () => T0 });
  s.setOverflowConfig({ autoClaimAllIdle: false });
  // neon 先心跳（空闲更久、排前），doubao 后心跳
  s.heartbeat({ seatId: 'neon', status: 'idle' }, T0 - 60000);
  s.heartbeat({ seatId: 'doubao', status: 'idle' }, T0 - 30000);
  const t = s.dispatch({ title: '只读核对配置', brief: '一句话列出', etaMinutes: 5 }, T0).task;
  s.setOverflowConfig({ autoClaimAllIdle: true });
  s.tick(T0);
  const after = s.state.tasks.find(x => x.id === t.id);
  ok('轻任务派给免费 doubao 而非先空闲的付费 neon', after.seatId === 'doubao', `seat=${after.seatId}`);
}
console.log(`\n全部通过：${pass} 项${fail ? `（失败 ${fail}）` : ''}`);
process.exit(fail ? 1 : 0);
