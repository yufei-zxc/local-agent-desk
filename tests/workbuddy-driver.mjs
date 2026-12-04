#!/usr/bin/env node
/**
 * WorkBuddyDriver 验收（不依赖真实 UI）。
 *
 * 真实 UI 无法在测试里复现，所以这里只查「不需要 DOM 也能判定」的部分，
 * 重点是那条安全边界：**未校准时不许派单**。
 * 因为一旦用猜出来的选择器去点真实界面，可能点在「删除任务」上，比不工作更糟。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockDriver } from '../src/drivers/MockDriver.mjs';
import { WorkBuddyDriver } from '../src/drivers/WorkBuddyDriver.mjs';
import { createDrivers } from '../src/drivers/factory.mjs';
import { assertDriver } from '../src/drivers/MemberDriver.mjs';
import { checkSelectors, buildPrompt, inspectArtifact } from '../src/drivers/driverUtils.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { Notifier } from '../src/notify/channels.mjs';

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `实际 ${JSON.stringify(a)}`);

const TMP = mkdtempSync(join(tmpdir(), 'agent-collab-wb-'));

// 一个「已校准」的选择器文件：指向一个不存在的端口，用来测连接失败分支
const CALIBRATED = join(TMP, 'calibrated.json');
writeFileSync(CALIBRATED, JSON.stringify({
  _status: 'calibrated',
  endpoint: 'http://127.0.0.1:59223',
  target: { type: 'page', urlIncludes: [] },
  ui: { composer: '#composer', sendButton: { ariaLabel: '发送' } },
  markers: { working: ['正在生成'], done: ['已完成'] },
  timing: { hardTimeoutMs: 5000 },
}, null, 2), 'utf8');

const UNCALIBRATED = join(TMP, 'uncalibrated.json');
writeFileSync(UNCALIBRATED, JSON.stringify({
  _status: 'uncalibrated',
  endpoint: 'http://127.0.0.1:59223',
  ui: { composer: null, sendButton: null },
  markers: { working: [], done: [] },
}, null, 2), 'utf8');

const TASK = {
  taskId: 'task-wb',
  title: '整理一份说明',
  brief: '写一段说明。',
  outputPath: join(TMP, 'out.md'),
  acceptance: { minBytes: 20, mustContain: ['说明'] },
};

console.log('\n[1] 契约与工厂');
{
  const d = new WorkBuddyDriver({ selectorsPath: UNCALIBRATED });
  const check = assertDriver(d);
  ok('满足 MemberDriver 四方法契约', check.ok, check.errors.join('; '));
  eq('默认 id', d.id, 'workbuddy');
  eq('默认 kind', d.kind, 'workbuddy');
  ok('默认成本低于豆包（3）', d.cost < 3, `实际 ${d.cost}`);

  const { drivers, skipped } = createDrivers([{ id: 'workbuddy', kind: 'workbuddy', enabled: true }]);
  eq('工厂能实例化 workbuddy', drivers.map((x) => x.kind), ['workbuddy']);
  eq('无跳过项', skipped.length, 0);

  const off = createDrivers([{ id: 'workbuddy', kind: 'workbuddy', enabled: false }]);
  eq('enabled:false 被跳过', off.skipped.length, 1);
}

console.log('\n[2] 校准闸门（核心安全边界）');
{
  const uncal = new WorkBuddyDriver({ selectorsPath: UNCALIBRATED });
  const h = await uncal.health();
  eq('未校准时探活失败', h.ok, false);
  ok('失败原因说明未校准', /未校准|calibrated/.test(h.detail), h.detail);
  eq('带 uncalibrated 标记', h.meta.code, 'uncalibrated');

  let threw = null;
  try {
    await uncal.assign(TASK);
  } catch (error) {
    threw = error;
  }
  ok('未校准时拒绝派单', Boolean(threw));
  eq('拒绝原因 code=uncalibrated', threw?.code, 'uncalibrated');

  const cal = new WorkBuddyDriver({ selectorsPath: CALIBRATED });
  const h2 = await cal.health();
  eq('已校准但端口不通 → 探活失败而非崩溃', h2.ok, false);
  ok('失败原因是连不上调试端口', /无法连接|超时/.test(h2.detail), h2.detail);
}

console.log('\n[3] checkSelectors 校验');
{
  eq('空对象不合格', checkSelectors({}).ok, false);
  const missing = checkSelectors({ _status: 'uncalibrated', ui: {} }).missing;
  ok('列出缺失项', missing.length >= 3, JSON.stringify(missing));
  ok('合格对象通过', checkSelectors({
    _status: 'calibrated', endpoint: 'http://x', ui: { composer: '#a', sendButton: '#b' },
  }).ok);
  ok('只有 composer 缺 sendButton 不通过', !checkSelectors({
    _status: 'calibrated', endpoint: 'http://x', ui: { composer: '#a' },
  }).ok);
}

console.log('\n[4] 指令拼接与产物检查');
{
  const prompt = buildPrompt({ ...TASK, acceptance: { minBytes: 20, mustContain: ['说明', '结论'] } });
  ok('指令含绝对产物路径', prompt.includes(TASK.outputPath));
  ok('指令含体积要求', prompt.includes('20 字节'));
  ok('指令含关键词要求', prompt.includes('说明、结论'));
  ok('指令明确要求真建文件', /必须真实创建该文件/.test(prompt));

  const miss = inspectArtifact(join(TMP, 'nope.md'));
  eq('不存在的产物判为不存在', [miss.exists, miss.size], [false, 0]);
}

console.log('\n[5] 与路由联动：未校准成员被自动淘汰');
{
  const drivers = [
    new WorkBuddyDriver({ selectorsPath: UNCALIBRATED }),
    new MockDriver({ id: 'mock-writer', latencyMs: 10, capabilities: { 'file-write': 0.9 } }),
  ];
  const controller = new CollabController({
    drivers,
    sessionsRoot: join(TMP, 'sessions'),
    notifier: new Notifier({ channels: [{ type: 'json' }], outboxPath: join(TMP, 'outbox.jsonl') }),
  });
  const probes = await controller.probeDrivers();
  const wb = probes.find((p) => p.id === 'workbuddy');
  eq('探活里 workbuddy 不可用', wb.ok, false);

  const run = await controller.run({
    objective: '验证未校准成员不会被派单',
    skipDiscussion: true,
    sessionLabel: 'wb-gate',
    tasks: [{
      taskId: 'task-gate', title: '写要点', brief: '写要点。',
      requiredCapabilities: ['file-write'], permissionNeeded: 'write',
      acceptance: { minBytes: 20, mustContain: ['要点'] },
    }],
  });
  eq('任务被派给 mock 而非 workbuddy', run.results[0].driverId, 'mock-writer');
  ok('任务验收通过', run.results[0].accepted === true, run.results[0].reason);
}

rmSync(TMP, { recursive: true, force: true });

console.log('\n' + '='.repeat(50));
if (fail) {
  console.log(`失败 ${fail} 项：\n  - ${failures.join('\n  - ')}`);
  process.exitCode = 1;
} else {
  console.log(`全部通过：${pass} 项`);
}
