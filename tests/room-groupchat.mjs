#!/usr/bin/env node
/**
 * 群聊（groupchat）专项测试：
 *  1. 规则集核心：2 人与 4 人群聊、不限字数、无限轮次连续跑 5 轮、显示名 + 12 条上下文、发起者 action=end 收尾；
 *  2. 面板建房 + 自动把 caller/manual 排到 1 号位 + topic 自动作为开场问题 + waitTurn 等待本轮 AI 回复；
 *  3. 通过 MCP start_room 建房（format=groupchat）+ 带 roomId 连续追问两轮 + action=end 结束，且保持 5 个核心工具不变；
 *  4. 全 AI 群聊（无 caller 席位）支持多轮自由聊天与 /api/room/end 随时优雅停止；
 *  5. ManualAgent 在 RoomRunner 极短 stepTimeoutMs 下不被强杀跳过。
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import {
  groupchat,
  RoomRunner,
  ScriptedAgent,
  ROOM_FORMATS,
  getRoomFormat,
  buildPrompt,
  viewFor,
  createRoom,
  ManualAgent,
} from '../src/room/index.mjs';
import { MemberBase } from '../src/drivers/MemberDriver.mjs';
import { CollabController } from '../src/controller/CollabController.mjs';
import { Notifier } from '../src/notify/channels.mjs';
import { createPanelServer } from '../src/panel/server.mjs';
import { CORE_TOOL_NAMES } from '../src/mcp/mcp-server.mjs';

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`  ✓ ${name}${detail ? ` (${detail})` : ''}`); }
  else { fail += 1; failures.push(`${name}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

class ChatAiDriver extends MemberBase {
  constructor(id, replyFn) {
    super({ id, kind: 'cli', cost: 0, pool: 'cli', capabilities: ['text', 'file-write'] });
    this.replyFn = replyFn;
    this.prompts = [];
  }
  async health() { return { ok: true, detail: `${this.id} ready` }; }
  async assign(task) {
    this.prompts.push(String(task.brief ?? ''));
    const text = JSON.stringify({ action: 'speak', content: this.replyFn(this.prompts.length, task.brief) });
    mkdirSync(dirname(task.outputPath), { recursive: true });
    writeFileSync(task.outputPath, text, 'utf8');
    const handle = { handleId: `${this.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` };
    this._jobs.set(handle.handleId, { artifactPath: task.outputPath, text });
    return handle;
  }
  async readResult(h) {
    const j = this._jobs.get(h.handleId);
    return { status: 'done', artifactPath: j.artifactPath, text: j.text };
  }
  async abort() { return { ok: true, confirmed: true }; }
}

function connectMcp(panelUrl) {
  const proc = spawn(process.execPath, ['src/cli.mjs', 'mcp', '--panel-url', panelUrl], {
    cwd: join(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..'),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const rl = createInterface({ input: proc.stdout });
  const pending = new Map();
  let seq = 0;
  rl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    } catch { /* ignore */ }
  });
  const rpc = (method, params) => new Promise((res, rej) => {
    seq += 1;
    const id = seq;
    const t = setTimeout(() => rej(new Error(`RPC timeout ${method}`)), 15000);
    pending.set(id, (m) => { clearTimeout(t); res(m); });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const callTool = async (name, args) => {
    const res = await rpc('tools/call', { name, arguments: args });
    const text = res?.result?.content?.[0]?.text ?? '';
    return { isError: Boolean(res?.result?.isError), data: JSON.parse(text) };
  };
  const close = () => new Promise((r) => {
    proc.once('exit', () => r());
    try { proc.stdin.end(); } catch {}
    setTimeout(() => { try { proc.kill(); } catch {} r(); }, 1500);
  });
  return { rpc, callTool, close };
}

const TMP = mkdtempSync(join(tmpdir(), 'agent-collab-groupchat-'));

try {
  console.log('\n[1] 规则集注册与基础行为（2 人 & 4 人、不限字数、无限轮次直到 end）');
  {
    ok('ROOM_FORMATS 注册了 groupchat', ROOM_FORMATS.some((f) => f.id === 'groupchat'));
    const fmt = getRoomFormat('groupchat');
    ok('groupchat 支持 1–8 人且可在面板建房', fmt?.minPlayers === 1 && fmt?.maxPlayers === 8 && fmt?.panelCreate === true);
    ok('核心 MCP 工具数保持 5 个', CORE_TOOL_NAMES.length === 5, CORE_TOOL_NAMES.join(','));

    const longText = '这是一段超长自由聊天内容：' + '随便展开脑洞讨论不限字数！'.repeat(40);
    let rCount = 0;
    const runner = new RoomRunner({
      ruleset: groupchat,
      agents: new Map([
        ['p1', new ScriptedAgent({
          id: 'p1',
          fallback: ({ view }) => {
            rCount += 1;
            if (rCount > 5) return { action: 'end', reason: 'chatDone' };
            return { action: 'speak', content: rCount === 1 ? longText : `第${view.room.round}轮追问：你怎么看？` };
          },
        })],
        ['p2', new ScriptedAgent({ id: 'p2', fallback: ({ view }) => ({ action: 'speak', content: `Gemini 回应第${view.room.round}轮` }) })],
        ['p3', new ScriptedAgent({ id: 'p3', fallback: ({ view }) => ({ action: 'speak', content: `轻聊搭子插嘴第${view.room.round}轮` }) })],
        ['p4', new ScriptedAgent({ id: 'p4', fallback: ({ view }) => ({ action: 'speak', content: `豆包接梗第${view.room.round}轮` }) })],
      ]),
      roomId: 'gc-unit-1',
    });
    runner.start({
      topic: '自由群聊',
      participants: [
        { id: 'p1', name: '虞溯', seat: 1 },
        { id: 'p2', name: 'Gemini', seat: 2 },
        { id: 'p3', name: '轻聊搭子', seat: 3 },
        { id: 'p4', name: '豆包', seat: 4 },
      ],
      config: { maxRounds: 0 },
    });
    const out = await runner.run({ maxSteps: 100 });
    const speeches = runner.state.events.filter((e) => e.type === 'speech');
    ok('4 人无限群聊连续跑 5 轮后由发起者 end 优雅结束', out.status === 'ended' && out.reason === 'chatDone' && speeches.length === 20, `speeches=${speeches.length}`);
    ok('超长发言完整保留无截断', speeches[0].payload.content === longText, `len=${speeches[0].payload.content.length}`);

    // 上下文检查：包含真实名字与完整片段（远超 50 字）
    const { state } = createRoom({
      ruleset: groupchat,
      topic: '自由群聊',
      participants: [{ id: 'p1', name: '虞溯', seat: 1 }, { id: 'p2', name: 'Gemini', seat: 2 }],
      config: { openingMessage: longText },
      roomId: 'gc-prompt-1',
    });
    const view = viewFor(state, groupchat, 'p2');
    view.viewerId = 'p2';
    const prompt = buildPrompt(view, groupchat);
    ok('prompt 显示真实名字「虞溯」而非 p1', prompt.includes('R1 发言 虞溯：'));
    ok('prompt 保留长上下文（> 200 字）且不含 240 字限制', prompt.length > 350 && !prompt.includes('约 240 字'));
  }

  console.log('\n[2] 面板 + MCP start_room 建房、自动 1 号位、续聊两轮与优雅结束');
  {
    const ai1 = new ChatAiDriver('gemini-chat', (n, brief) => `Gemini第${n}次接话（收到虞溯的问句：${brief.includes('键盘') ? '键盘' : '猫'}）`);
    const ai2 = new ChatAiDriver('opencode-chat', (n) => `轻聊搭子第${n}次吐槽，反问虞溯下一步想玩啥？`);
    const sessionsRoot = join(TMP, 'sessions-mcp');
    const controller = new CollabController({
      drivers: [ai1, ai2],
      sessionsRoot,
      notifier: new Notifier({ channels: [] }),
    });
    const panel = createPanelServer({
      controller,
      sessionsRoot,
      driverSpecs: [
        { id: 'gemini-chat', kind: 'cli' },
        { id: 'opencode-chat', kind: 'cli' },
      ],
    });
    await new Promise((r) => panel.server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${panel.server.address().port}`;
    const mcp = connectMcp(url);

    try {
      await mcp.rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
      // 故意把 caller 放第 2 位，验证自动排到 1 号位先发问
      const r1 = await mcp.callTool('start_room', {
        format: 'groupchat',
        topic: '如果猫当产品经理会先砍掉什么功能？',
        members: [
          { agentId: 'gemini-chat', name: 'Gemini' },
          { agentId: 'caller', name: '虞溯' },
          { agentId: 'opencode-chat', name: '轻聊搭子' },
        ],
        waitMs: 15000,
      });
      ok('MCP start_room 建群成功并返回首轮 AI 回复', !r1.isError && r1.data?.ok && r1.data?.waitingForCaller === true, JSON.stringify({ status: r1.data?.status, speeches: r1.data?.speeches?.length }));
      ok('caller 自动排到 1 号位发出开场问题，随后两位 AI 依次回复',
        r1.data?.speeches?.length === 3
        && r1.data.speeches[0].actorName === '虞溯'
        && r1.data.speeches[1].actorName === 'Gemini'
        && r1.data.speeches[2].actorName === '轻聊搭子',
        r1.data?.speeches?.map((s) => s.actorName).join('→'));

      const roomId = r1.data.roomId;
      // 第 2 轮：主 AI 虞溯用同一个 start_room(roomId + message) 续聊追问
      const r2 = await mcp.callTool('start_room', {
        roomId,
        message: '哈哈那要是猫要求把键盘加热到40度怎么办？',
        waitMs: 15000,
      });
      ok('MCP start_room(roomId+message) 第 2 轮续聊成功且返回新回复',
        !r2.isError && r2.data?.ok && r2.data?.waitingForCaller === true && r2.data?.newSpeeches?.length === 3,
        JSON.stringify({ round: r2.data?.round, count: r2.data?.newSpeeches?.length }));
      ok('第 2 轮 Gemini 收到了包含「键盘」的新上下文', r2.data?.newSpeeches?.[1]?.content?.includes('键盘'));

      // 第 3 轮：主动结束群聊
      const rEnd = await mcp.callTool('start_room', { roomId, action: 'end' });
      ok('MCP start_room(roomId+action=end) 结束群聊成功', !rEnd.isError && rEnd.data?.ok);
      await new Promise((r) => setTimeout(r, 450));
      const st = await mcp.callTool('get_room_status', { roomId });
      ok('结束后 get_room_status 显示 ended 且共 6 条发言', st.data?.status === 'ended' && st.data?.speechCount === 6, `status=${st.data?.status} count=${st.data?.speechCount}`);

      // 2 人全 AI 群聊（rounds=4 自动跑完）
      const rAuto = await mcp.callTool('start_room', {
        format: 'groupchat',
        topic: '全 AI 自由互怼 4 轮',
        rounds: 4,
        members: [
          { agentId: 'gemini-chat', name: 'Gemini' },
          { agentId: 'opencode-chat', name: '轻聊搭子' },
        ],
      });
      ok('2 人全 AI 群聊创建成功', !rAuto.isError && Boolean(rAuto.data?.roomId));
      const stAuto = await mcp.callTool('get_room_status', { roomId: rAuto.data.roomId, waitMs: 15000 });
      ok('2 人全 AI 群聊完整跑满 4 轮（8 条发言）不中途断掉', stAuto.data?.status === 'ended' && stAuto.data?.speechCount === 8, `count=${stAuto.data?.speechCount}`);

      // [新] 1 人发起者空群 + 发起 AI 动态邀请 Gemini + 一步邀人并开聊 + 中途再邀轻聊搭子
      const emptyGcRes = await fetch(`${url}/api/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: '自由群聊',
          format: 'groupchat',
          rounds: 0,
          waitForOpening: true,
          members: [{ name: '虞溯', driverId: 'caller' }],
        }),
      }).then((r) => r.json());
      ok('面板可开 1 人发起 AI 待机群聊（waitForOpening）', emptyGcRes.ok && emptyGcRes.participants?.length === 1, emptyGcRes.roomId);

      // 发起 AI 一步完成「邀请 Gemini + 发第一句开场问题」
      const inv1 = await mcp.callTool('start_room', {
        roomId: emptyGcRes.roomId,
        action: 'invite',
        members: [{ agentId: 'gemini-chat', name: 'Gemini' }],
        message: '嗨 Gemini，我刚建了个群，如果猫当产品经理会砍啥功能？',
        waitMs: 15000,
      });
      ok('发起 AI 通过 start_room(action=invite+message) 一步邀人并开聊',
        !inv1.isError && inv1.data?.ok && inv1.data?.invited?.length === 1 && inv1.data?.newSpeeches?.length === 2,
        JSON.stringify({ invited: inv1.data?.invited?.map((x) => x.name), speeches: inv1.data?.newSpeeches?.map((s) => s.actorName) }));

      // 中途再邀请轻聊搭子加入，下一轮 3 人同桌发言
      const inv2 = await mcp.callTool('start_room', {
        roomId: emptyGcRes.roomId,
        action: 'invite',
        members: [{ agentId: 'opencode-chat', name: '轻聊搭子' }],
      });
      ok('聊到一半还能动态再邀第 3 位 AI 进群', !inv2.isError && inv2.data?.ok && inv2.data?.participants?.length === 3);

      const rNext = await mcp.callTool('start_room', {
        roomId: emptyGcRes.roomId,
        message: '欢迎轻聊搭子进群！键盘加热到40度你怎么看？',
        waitMs: 15000,
      });
      ok('新邀请的 AI 立刻参与本轮群聊（3 人依次发言）',
        !rNext.isError && rNext.data?.newSpeeches?.length === 3
        && rNext.data.newSpeeches[2].actorName === '轻聊搭子',
        rNext.data?.newSpeeches?.map((s) => s.actorName).join('→'));

      const endInv = await mcp.callTool('start_room', { roomId: emptyGcRes.roomId, action: 'end' });
      ok('动态邀人群聊优雅结束', !endInv.isError && endInv.data?.ok);
    } finally {
      await mcp.close();
      panel.server.close();
    }
  }

  console.log('\n[3] ManualAgent 在短 stepTimeoutMs 下不被强跳');
  {
    const dir = join(TMP, 'manual-timeout-check');
    const runner = new RoomRunner({
      ruleset: groupchat,
      stepTimeoutMs: 120, // 极短的 AI 超时，但不能影响 ManualAgent
      agents: new Map([
        ['p1', new ManualAgent({ id: 'p1', roomDir: dir, pollMs: 30, timeoutMs: 5000 })],
        ['p2', new ScriptedAgent({ id: 'p2', fallback: () => ({ action: 'speak', content: 'AI 收到' }) })],
      ]),
      roomId: 'gc-manual-no-skip',
    });
    runner.start({
      topic: '自由群聊',
      participants: [{ id: 'p1', name: '虞溯', seat: 1 }, { id: 'p2', name: 'Gemini', seat: 2 }],
      config: { maxRounds: 1 },
    });
    const runPromise = runner.run({ maxSteps: 10 });
    // 等 250ms（超过 stepTimeoutMs=120ms），确认没有被跳过，再提交发言
    await new Promise((r) => setTimeout(r, 250));
    ok('超过 stepTimeoutMs 后 ManualAgent 仍在耐心等待（0 超时跳过）', runner.timeouts.length === 0 && runner.state.status === 'running');
    const { readFileSync } = await import('node:fs');
    const pending = JSON.parse(readFileSync(join(dir, 'manual', 'pending.json'), 'utf8'));
    writeFileSync(join(dir, 'manual', 'action.json'), JSON.stringify({
      actionId: pending.actionId,
      actorId: 'p1',
      action: 'speak',
      content: '等我喝完水再来问问题',
    }), 'utf8');
    const done = await runPromise;
    ok('手动提交后正常推进并完结且 0 超时', done.status === 'ended' && done.timeouts.length === 0);
  }
} finally {
  rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n${'='.repeat(50)}`);
if (fail) {
  console.log(`失败 ${fail} 项 / 通过 ${pass} 项：\n  - ${failures.join('\n  - ')}`);
  process.exit(1);
}
console.log(`全部通过：${pass} 项`);
