#!/usr/bin/env node
/**
 * P0 第 3 件：席位真探活 —— 纯函数 + DynamicScheduler + 隔离真实 HTTP 测试
 * 运行：node tests/p0-seat-probe.mjs
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seatHealth } from '../src/panel/dispatch-pack/dispatch-data.mjs';
import { adaptSeat } from '../src/panel/dispatch-pack/index.mjs';
import {
  DynamicScheduler, seatProbeHealth, SEAT_PROBE_TTL_MS, SEAT_PROBE_CHALLENGE_TTL_MS,
} from '../src/panel/dynamicScheduler.mjs';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { createPanelServer } from '../src/panel/server.mjs';

let pass = 0;
let fail = 0;
function ok(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`✓ ${name}`); }
  else { fail += 1; console.log(`✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

const T0 = Date.parse('2027-01-01T09:00:00.000Z');
const SEC = 1000;

// [1] 纯函数：seatProbeHealth / seatHealth / adaptSeat
{
  const selfOnly = seatProbeHealth({ seatId: 's1', at: new Date(T0).toISOString(), status: 'idle' }, T0);
  ok('纯自报心跳在线：seatProbeHealth 判 verifiedOnline=false、presenceSource=self-report-only，不冒充真在线',
    selfOnly.verifiedOnline === false && selfOnly.presenceSource === 'self-report-only' && selfOnly.state === 'unverified-self-report' && selfOnly.dispatchableVerified === false);

  const okProbe = seatProbeHealth({ seatId: 's1', at: new Date(T0).toISOString(), status: 'idle', probe: { status: 'ok', okAt: new Date(T0 - 10 * SEC).toISOString(), source: 'challenge-ack' } }, T0);
  const staleProbe = seatProbeHealth({ seatId: 's1', at: new Date(T0).toISOString(), status: 'idle', probe: { status: 'ok', okAt: new Date(T0 - SEAT_PROBE_TTL_MS - 1).toISOString(), source: 'challenge-ack' } }, T0);
  ok('challenge-ack 在 TTL 内 verifiedOnline=true，超 TTL 后回落为 self-report-only',
    okProbe.verifiedOnline === true && okProbe.presenceSource === 'challenge-ack' && okProbe.dispatchableVerified === true && staleProbe.verifiedOnline === false && staleProbe.presenceSource === 'self-report-only' && staleProbe.reason === 'probe-stale');

  const expiredPending = seatProbeHealth({ seatId: 's1', at: new Date(T0).toISOString(), status: 'idle', probe: { status: 'pending', nonce: 'n-x', expiresAt: new Date(T0 - 1).toISOString() } }, T0);
  ok('pending 挑战超时未回执（tick 落盘前只读判定）：presenceSource=probe-failed 且 failReason=challenge-timeout、不再暴露 challenge',
    expiredPending.presenceSource === 'probe-failed' && expiredPending.failReason === 'challenge-timeout' && expiredPending.verifiedOnline === false && expiredPending.challenge === null);

  const vetoNow = seatHealth({ lastOkAt: T0, probeStatus: 'failed', probeCheckedAt: T0 - 1000 }, T0, { staleMs: 60e3, probeTtlMs: 60e3 });
  const vetoExpired = seatHealth({ lastOkAt: T0, probeStatus: 'failed', probeCheckedAt: T0 - 61e3 }, T0, { staleMs: 60e3, probeTtlMs: 60e3 });
  ok('seatHealth 探活失败一票否决：即使 lastOkAt=now 也 dispatchable=false(reason=probe-failed)，超 probeTtlMs 后恢复按 lastOkAt 判定',
    vetoNow.dispatchable === false && vetoNow.reason === 'probe-failed' && vetoExpired.dispatchable === true && vetoExpired.reason === 'ok');

  const hbIso = new Date(T0 - 3000).toISOString();
  const ad = adaptSeat({ seatId: 'bridge-1', status: 'idle', timestamp: hbIso }, T0);
  const adProbe = adaptSeat({ id: 'p-1', lastOkAt: T0 - 10000, heartbeatAt: hbIso, probe: { status: 'ok', okAt: new Date(T0 - 5000).toISOString(), checkedAt: new Date(T0 - 5000).toISOString() } }, T0);
  ok('adaptSeat 区分 lastHeartbeatAt 与 lastOkSource，并透传 probeStatus/probeOkAt/probeCheckedAt',
    ad.lastHeartbeatAt === T0 - 3000 && ad.lastOkSource === 'self-report-heartbeat' && ad.lastOkAt === T0 - 3000
    && adProbe.lastOkSource === 'lastOkAt' && adProbe.probeStatus === 'ok' && adProbe.probeOkAt === T0 - 5000 && adProbe.probeCheckedAt === T0 - 5000);
}

// [2] DynamicScheduler：挑战闭环、防重放、超时、driver probe、持久化与互助联动
const TMP = mkdtempSync(join(tmpdir(), 'p0-probe-'));
const DYN_PATH = join(TMP, 'dyn.json');
try {
  const s = new DynamicScheduler({ path: DYN_PATH, issueLogDir: join(TMP, 'issues'), dispatchLogDir: join(TMP, 'logs'), now: () => T0 });
  s.state.settings.autoClaimAllIdle = false;

  s.heartbeat({ seatId: 'seat-a', status: 'idle' }, T0);
  const p1 = s.probeSeatsNow({ seatIds: ['seat-a'] }, T0 + 1000);
  const nonce1 = p1.results[0]?.challenge?.nonce;
  ok('probeSeatsNow 无 driver 匹配时签发 pending 挑战（带 nonce 与 60s 过期时间），不改席位 status',
    p1.ok === true && p1.results[0].mode === 'bridge-challenge' && typeof nonce1 === 'string' && nonce1.length > 10
    && p1.results[0].probe.status === 'pending' && Date.parse(p1.results[0].probe.expiresAt) === T0 + 1000 + SEAT_PROBE_CHALLENGE_TTL_MS
    && p1.results[0].health.verifiedOnline === false && s.state.seats['seat-a'].status === 'idle');

  const p2 = s.probeSeatsNow({ seatIds: ['seat-a'] }, T0 + 2000);
  ok('重复发起探活复用未过期 nonce（reused=true，不顶掉在途挑战）', p2.results[0].reused === true && p2.results[0].challenge.nonce === nonce1);

  const ack = s.heartbeat({ seatId: 'seat-a', status: 'idle', probeNonce: nonce1 }, T0 + 3000);
  ok('正确 probeNonce 回执：probeAck.ok=true，probe.status=ok(source=challenge-ack)、nonce 已核销清除、写 lastRealResponseAt、verifiedOnline=true',
    ack.probeAck?.ok === true && ack.probeHealth?.verifiedOnline === true && ack.probeHealth?.presenceSource === 'challenge-ack'
    && ack.seat.probe?.status === 'ok' && ack.seat.probe.nonce === undefined && ack.probeChallenge === null && ack.seat.lastRealResponseAt === new Date(T0 + 3000).toISOString());

  const replay = s.heartbeat({ seatId: 'seat-a', status: 'idle', probeNonce: nonce1 }, T0 + 4000);
  ok('同一 nonce 重放第二次：probeAck.ok=false(no-pending-challenge-or-replay)，原有效探活结论不被破坏',
    replay.probeAck?.ok === false && replay.probeAck?.reason === 'no-pending-challenge-or-replay' && replay.probeHealth?.verifiedOnline === true && replay.seat.probe?.status === 'ok');

  const plainHb = s.heartbeat({ seatId: 'seat-a', status: 'idle' }, T0 + 5000);
  ok('后续普通自报心跳保留 probe 与 lastRealResponseAt（心跳重建对象不再丢探活记录）',
    plainHb.seat.probe?.status === 'ok' && plainHb.seat.lastRealResponseAt === new Date(T0 + 3000).toISOString() && plainHb.probeHealth?.verifiedOnline === true);

  // 错 nonce 判失败且一票否决后续自报心跳
  s.probeSeatsNow({ seatIds: ['seat-a'] }, T0 + 6000);
  const wrong = s.heartbeat({ seatId: 'seat-a', status: 'idle', probeNonce: 'wrong-nonce-xyz' }, T0 + 7000);
  const afterWrongHb = s.heartbeat({ seatId: 'seat-a', status: 'idle' }, T0 + 8000);
  ok('错 nonce 判 failed(nonce-mismatch) 且后续新自报心跳仍被一票否决（probe-failed）',
    wrong.probeAck?.ok === false && wrong.probeAck?.reason === 'nonce-mismatch' && wrong.seat.probe?.status === 'failed'
    && afterWrongHb.probeHealth?.presenceSource === 'probe-failed' && afterWrongHb.probeHealth?.verifiedOnline === false);

  // requestProbe 与超时落盘
  const reqP = s.heartbeat({ seatId: 'seat-timeout', status: 'idle', requestProbe: true }, T0 + 10000);
  const expNonce = reqP.probeChallenge?.nonce;
  const lateAck = s.heartbeat({ seatId: 'seat-timeout', status: 'idle', probeNonce: expNonce }, T0 + 10000 + SEAT_PROBE_CHALLENGE_TTL_MS);
  ok('requestProbe=true 主动请挑战返回 nonce；超时后即使正确 nonce 也拒收（challenge-expired）',
    typeof expNonce === 'string' && lateAck.probeAck?.ok === false && lateAck.probeAck?.reason === 'challenge-expired' && lateAck.seat.probe?.status === 'failed');

  const reqP2 = s.heartbeat({ seatId: 'seat-timeout2', status: 'idle', requestProbe: true }, T0 + 20000);
  const tk = s.tick(T0 + 20000 + SEAT_PROBE_CHALLENGE_TTL_MS + 5);
  const afterTick = s.heartbeat({ seatId: 'seat-timeout2', status: 'idle', probeNonce: reqP2.probeChallenge.nonce }, T0 + 20000 + SEAT_PROBE_CHALLENGE_TTL_MS + 10);
  ok('pending 超时由 tick 落盘为 failed(challenge-timeout) 且记入 challengeTimeouts；迟到 nonce 不可再用',
    tk.challengeTimeouts.includes('seat-timeout2') && s.state.seats['seat-timeout2'].probe.failReason === 'challenge-timeout'
    && afterTick.probeAck?.ok === false && afterTick.probeAck?.reason === 'no-pending-challenge-or-replay');

  // driver probe 路径与失败恢复（先心跳登记席位）
  s.heartbeat({ seatId: 'drv-ok', status: 'idle' }, T0 + 30500);
  s.heartbeat({ seatId: 'drv-bad', status: 'idle' }, T0 + 30500);
  const dpReal = s.probeSeatsNow({
    seatIds: ['drv-ok', 'drv-bad'],
    driverProbes: [{ id: 'drv-ok', ok: true, detail: 'ok' }, { id: 'drv-bad', ok: false, detail: 'driver exited 1' }],
  }, T0 + 31000);
  ok('已登记席位 driver probe：drv-ok 通过(driver-probe)、drv-bad 失败(probe-failed, detail记录)且心跳状态不被改动',
    dpReal.results[0].mode === 'driver-probe' && dpReal.results[0].health.verifiedOnline === true && dpReal.results[0].health.presenceSource === 'driver-probe'
    && dpReal.results[1].health.presenceSource === 'probe-failed' && dpReal.results[1].probe.failReason === 'driver-probe-failed'
    && s.state.seats['drv-bad'].status === 'idle');

  const dpRecover = s.probeSeatsNow({ seatIds: ['drv-bad'], driverProbes: [{ id: 'drv-bad', ok: true }] }, T0 + 32000);
  ok('探活失败后下一次探活成功立即解除一票否决', dpRecover.results[0].health.verifiedOnline === true && dpRecover.results[0].health.presenceSource === 'driver-probe');

  // 互助联动（独立干净调度器，避免其他用例候选串场）：探活失败一票否决、仅自报心跳不冒充真探活、verified 优先于空闲时长
  const sLink = new DynamicScheduler({ path: null, now: () => T0 });
  sLink.state.settings.autoClaimAllIdle = false;
  sLink.heartbeat({ seatId: 'origin-stuck', status: 'idle' }, T0 + 40000);
  sLink.heartbeat({ seatId: 'helper-selfonly', status: 'idle' }, T0 + 40100); // 空闲更久，但仅自报心跳
  sLink.heartbeat({ seatId: 'helper-failed', status: 'idle' }, T0 + 40200);
  sLink.probeSeatsNow({ seatIds: ['helper-failed'], driverProbes: [{ id: 'helper-failed', ok: false }] }, T0 + 40500);
  const stTask = sLink.dispatch({ title: '联动真探活的卡住任务', etaMinutes: 10, files: ['src/probe-link.mjs'] }, T0 + 41000);
  sLink.claim(stTask.task.id, 'origin-stuck', T0 + 41100);
  sLink.report({ taskId: stTask.task.id, seatId: 'origin-stuck', status: 'stuck', conclusion: '卡住等待互助' }, T0 + 41200);
  let rescueFailErr = null;
  try { sLink.rescueTaskNow(stTask.task.id, { seatId: 'helper-failed' }, T0 + 41500); } catch (e) { rescueFailErr = e; }
  const rNoVerified = sLink.rescueTaskNow(stTask.task.id, { allowHeartbeatFallback: false }, T0 + 41600);
  sLink.heartbeat({ seatId: 'helper-ok', status: 'idle' }, T0 + 41700); // 空闲更短，但真探活通过
  sLink.probeSeatsNow({ seatIds: ['helper-ok'], driverProbes: [{ id: 'helper-ok', ok: true }] }, T0 + 41800);
  const rPickVerified = sLink.rescueTaskNow(stTask.task.id, { allowHeartbeatFallback: false }, T0 + 41900);
  ok('互助联动：探活失败指定报 409 rescue-seat-probe-failed；无 verified 时即使有心跳候选也返回 help；有 verified 时优先选 verified',
    rescueFailErr?.status === 409 && rescueFailErr?.code === 'rescue-seat-probe-failed'
    && rNoVerified.action === 'help' && rNoVerified.seatId === null
    && rPickVerified.action === 'switch' && rPickVerified.seatId === 'helper-ok', JSON.stringify({ err: rescueFailErr?.code, a1: rNoVerified.action, a2: rPickVerified.action, to: rPickVerified.seatId }));
  s.heartbeat({ seatId: 'helper-verified', status: 'idle' }, T0 + 40000);

  // 持久化恢复
  s.probeSeatsNow({ seatIds: ['helper-verified'] }, T0 + 45000);
  const pNonce = s.state.seats['helper-verified'].probe.nonce;
  s.heartbeat({ seatId: 'helper-verified', status: 'idle', probeNonce: pNonce }, T0 + 45100);
  const reloaded = new DynamicScheduler({ path: DYN_PATH, now: () => T0 + 46000 });
  const viewR = reloaded.seatProbeView(T0 + 46000);
  ok('重启重载后探活结论持久化保留（helper-verified 仍 verifiedOnline，drv-bad 恢复 ok 保留）',
    viewR.items.find((i) => i.seatId === 'helper-verified')?.verifiedOnline === true && viewR.items.find((i) => i.seatId === 'drv-bad')?.verifiedOnline === true);
} finally {
  rmSync(TMP, { recursive: true, force: true });
}

// [3] 真实 HTTP：接口路由、bridge 白名单、token 校验与 driver probe 匹配
{
  const ROOT = mkdtempSync(join(tmpdir(), 'p0-probe-http-'));
  const controller = new CollabController({
    drivers: [new MockDriver({ id: 'mock-p0-probe', latencyMs: 10, capabilities: { 'file-write': 0.9 } })],
    sessionsRoot: ROOT,
  });
  const testToken = 'p0-probe-test-token-0123456789';
  const panel = createPanelServer({
    controller, sessionsRoot: ROOT,
    dynamicSchedulerPath: join(ROOT, '.dynamic-scheduler.json'),
    globalExperiencePath: join(ROOT, 'global-experience.json'),
    dynamicIssueLogDir: join(ROOT, 'muse-issues'),
    dynamicDispatchLogDir: join(ROOT, 'muse-dispatch-log'),
    bridgeToken: testToken,
    schedulerTickIntervalMs: 0,
  });
  const { url } = await panel.listen(0);
  const call = async (method, path, body, auth = false) => {
    const headers = { ...(body !== undefined ? { 'content-type': 'application/json' } : {}) };
    if (auth) headers.authorization = `Bearer ${testToken}`;
    const r = await fetch(url + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  try {
    await call('POST', '/api/muse-console/overflow-config', { autoClaimAllIdle: false });
    await call('POST', '/api/bridge/heartbeat', { seatId: 'http-p', status: 'idle' }, true);
    const view0 = await call('GET', '/api/muse-console/seat-probes');
    const sp = await call('POST', '/api/muse-console/seat-probe', { seatId: 'http-p', includeDrivers: false });
    const nonce = sp.data.results?.[0]?.challenge?.nonce;
    const spView = await call('GET', '/api/muse-console/seat-probes');
    const row = spView.data.items?.find((i) => i.seatId === 'http-p');
    ok('HTTP seat-probe 签发挑战 + GET seat-probes 只读展示 challengePending（verifiedOnline=false）',
      view0.status === 200 && sp.status === 200 && typeof nonce === 'string' && row?.challengePending === true && row?.verifiedOnline === false);

    const bt = await call('GET', '/api/bridge/tasks?seatId=http-p', undefined, true);
    const ackHb = await call('POST', '/api/bridge/heartbeat', { seatId: 'http-p', status: 'idle', probeNonce: bt.data.probeChallenge?.nonce }, true);
    const viewAfterAck = await call('GET', '/api/muse-console/seat-probes');
    ok('HTTP 完整桥接闭环：bridge/tasks 下发 nonce → bridge/heartbeat 带 probeNonce 核销 → seat-probes 变 verifiedOnline(challenge-ack)',
      bt.status === 200 && bt.data.probeChallenge?.nonce === nonce && ackHb.status === 200 && ackHb.data.probeAck?.ok === true
      && viewAfterAck.data.items.find((i) => i.seatId === 'http-p')?.verifiedOnline === true
      && viewAfterAck.data.items.find((i) => i.seatId === 'http-p')?.presenceSource === 'challenge-ack');

    const replayHb = await call('POST', '/api/bridge/heartbeat', { seatId: 'http-p', status: 'idle', probeNonce: nonce }, true);
    ok('HTTP 重放已核销 nonce：200 但 probeAck.ok=false 且 verifiedOnline 仍为 true',
      replayHb.status === 200 && replayHb.data.probeAck?.ok === false && replayHb.data.probeAck?.reason === 'no-pending-challenge-or-replay' && replayHb.data.probeHealth?.verifiedOnline === true);

    const badField = await call('POST', '/api/bridge/heartbeat', { seatId: 'http-p', status: 'idle', hack: 1 }, true);
    const badNonce = await call('POST', '/api/bridge/heartbeat', { seatId: 'http-p', probeNonce: '' }, true);
    const badSeat = await call('POST', '/api/muse-console/seat-probe', { seatId: 'ghost-not-exist', includeDrivers: false });
    const badIds = await call('POST', '/api/muse-console/seat-probe', { seatIds: [123] });
    ok('HTTP 负向校验：未知心跳字段 400、空 probeNonce 400、不存在席位 404、非法 seatIds 400',
      badField.status === 400 && badField.data.code === 'bridge-field-not-allowed'
      && badNonce.status === 400 && badNonce.data.code === 'bad-probe-nonce'
      && badSeat.status === 404 && badSeat.data.code === 'seat-not-found' && badIds.status === 400);

    await call('POST', '/api/bridge/heartbeat', { seatId: 'mock-p0-probe', status: 'idle' }, true);
    const dpHttp = await call('POST', '/api/muse-console/seat-probe', { seatId: 'mock-p0-probe' });
    ok('HTTP driver 真探活：seatId 命中 MockDriver(id=mock-p0-probe) 时走 mode=driver-probe 且 verifiedOnline=true',
      dpHttp.status === 200 && dpHttp.data.results?.[0]?.mode === 'driver-probe' && dpHttp.data.results?.[0]?.health?.verifiedOnline === true
      && dpHttp.data.results?.[0]?.health?.presenceSource === 'driver-probe', JSON.stringify(dpHttp.data.results?.[0]));
  } finally {
    await panel.close();
    rmSync(ROOT, { recursive: true, force: true });
  }
}

console.log(`\n全部通过：${pass} 项${fail ? `（未通过 ${fail} 项）` : ''}`);
process.exit(fail ? 1 : 0);
