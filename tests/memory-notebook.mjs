/**
 * 轻量本地记事本（memoryFile / memoryMaxChars）单元测试。
 * 跑法：node tests/memory-notebook.mjs
 */
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMemoryLoader, composeSystemPrompt, appendRoomNote } from '../src/drivers/driverUtils.mjs';
import { GenericCliDriver } from '../src/drivers/GenericCliDriver.mjs';
import { OpenAICompatibleDriver } from '../src/drivers/OpenAICompatibleDriver.mjs';
import { createDrivers } from '../src/drivers/factory.mjs';
import { validateConfig } from '../src/configSchema.mjs';

let pass = 0;
let fail = 0;
const ok = (cond, name) => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}`); }
};

const dir = mkdtempSync(join(tmpdir(), 'agent-collab-mem-'));

try {
  console.log('\n[1] createMemoryLoader 缓存、热更新与截断');
  const missingLoader = createMemoryLoader(join(dir, 'not-exist.md'));
  ok(missingLoader() === '', '文件不存在时返回空串不报错');

  const notePath = join(dir, 'notes.md');
  writeFileSync(notePath, '# 头部画像\n- 称呼 yufei\n', 'utf8');
  const loader = createMemoryLoader(notePath, 500);
  ok(loader().includes('称呼 yufei'), '首次读取命中内容');

  // 修改文件并推进 mtime 确认热加载生效
  writeFileSync(notePath, '# 头部画像\n- 称呼 yufei\n- 新增：劝睡同盟\n', 'utf8');
  const future = new Date(Date.now() + 2000);
  utimesSync(notePath, future, future);
  ok(loader().includes('劝睡同盟'), '文件改动后免重启自动热加载');

  // 超预算时保留头+尾
  const bigPath = join(dir, 'big.md');
  writeFileSync(bigPath, `HEAD_MARKER_${'A'.repeat(600)}_MID_${'B'.repeat(600)}_TAIL_MARKER`, 'utf8');
  const bigLoader = createMemoryLoader(bigPath, 400);
  const sliced = bigLoader();
  ok(sliced.length <= 420 && sliced.includes('HEAD_MARKER') && sliced.includes('TAIL_MARKER'), '超预算保留头部核心画像与尾部最新记事');

  const merged = composeSystemPrompt('你是猫猫', '记住劝睡同盟');
  ok(merged.includes('你是猫猫') && merged.includes('长期记忆与记事本') && merged.includes('记住劝睡同盟'), 'composeSystemPrompt 正确拼接');
  ok(composeSystemPrompt('你是猫猫', '') === '你是猫猫', '无记忆时原样返回人设');

  console.log('\n[2] GenericCliDriver 与 OpenAICompatibleDriver 注入');
  const cliCaptured = [];
  const fakeSpawn = (_cmd, args) => {
    cliCaptured.push(args.join(' '));
    const child = new EventEmitter();
    child.pid = 42424;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    queueMicrotask(() => {
      child.stdout.emit('data', Buffer.from('{"action":"speak","content":"记住了"}'));
      child.emit('close', 0);
    });
    return child;
  };
  const cliDrv = new GenericCliDriver({
    id: 'gemini-chat',
    command: 'fake-agy',
    args: ['-p', '{{prompt}}'],
    systemPrompt: '你是猫猫',
    memoryFile: notePath,
    memoryMaxChars: 4000,
    spawn: fakeSpawn,
  });
  await cliDrv.assign({ taskId: 't1', brief: '聊聊今天' });
  ok(cliCaptured[0]?.includes('劝睡同盟') && cliCaptured[0]?.includes('你是猫猫'), 'GenericCliDriver.assign 注入记事本');
  const inl = await cliDrv.inlineCapture({ prompt: '快聊一句' });
  ok(inl.ok && cliCaptured[1]?.includes('劝睡同盟'), 'GenericCliDriver.inlineCapture 注入记事本');

  const oaiPayloads = [];
  const fakeFetch = async (_url, init) => {
    oaiPayloads.push(JSON.parse(init.body));
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '收到' } }] }),
    };
  };
  const oaiDrv = new OpenAICompatibleDriver({
    id: 'gemini-api',
    baseUrl: 'https://example.com/v1',
    model: 'gemini-test',
    systemPrompt: '你是猫猫',
    memoryFile: notePath,
    fetch: fakeFetch,
  });
  await oaiDrv.inlineCapture({ prompt: '你好' });
  ok(oaiPayloads[0]?.messages?.[0]?.role === 'system' && oaiPayloads[0].messages[0].content.includes('劝睡同盟'), 'OpenAICompatibleDriver.inlineCapture 注入记事本');

  console.log('\n[3] createDrivers 相对路径解析与 schema 校验');
  const { drivers } = createDrivers([
    { id: 'g', kind: 'cli', command: 'echo', memoryFile: 'notes.md', memoryMaxChars: 4000 },
  ], { baseDir: dir });
  ok(drivers.length === 1 && drivers[0].memoryFile === notePath, 'createDrivers 按 baseDir 解析相对 memoryFile');

  const cfgErrs = validateConfig({
    version: 2,
    drivers: [{ id: 'g', kind: 'cli', command: 'echo', memoryFile: 'gemini-chat-notes.md', memoryMaxChars: 8000 }],
  });
  ok(cfgErrs.length === 0, 'configSchema 允许 memoryFile 与 memoryMaxChars');

  console.log('\n[4] appendRoomNote 追加、去重与空房跳过');
  const autoNote = join(dir, 'auto-notes.md');
  const emptyRes = appendRoomNote(autoNote, { roomId: 'r-empty', topic: '空房', speeches: [{ name: 'A', content: '超时', timeout: true }] });
  ok(!emptyRes.appended && !existsSync(autoNote), '无有效发言时跳过不落盘');

  const add1 = appendRoomNote(autoNote, {
    roomId: 'room-1',
    topic: '测试话题',
    participants: [{ name: '虞溯' }, { name: 'Gemini' }],
    speeches: [
      { name: '虞溯', content: '第一句开场' },
      { name: 'Gemini', content: '中间一句' },
      { name: '虞溯', content: '倒数第二句' },
      { name: 'Gemini', content: '最后收尾句' },
    ],
    at: Date.UTC(2026, 11, 26, 14, 0),
  });
  const after1 = readFileSync(autoNote, 'utf8');
  ok(add1.appended && after1.includes('<!-- room:room-1 -->') && after1.includes('第一句开场') && after1.includes('最后收尾句'), 'appendRoomNote 写入规范摘要并带去重标记');

  const add2 = appendRoomNote(autoNote, {
    roomId: 'room-1',
    topic: '测试话题',
    speeches: [{ name: '虞溯', content: '重复写' }],
  });
  ok(!add2.appended && add2.reason === 'duplicate', '同一 roomId 不重复追加');

  console.log(`\n${'='.repeat(50)}`);
  if (fail) { console.log(`失败 ${fail} 项 / 通过 ${pass} 项`); process.exit(1); }
  console.log(`全部通过：${pass} 项`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
