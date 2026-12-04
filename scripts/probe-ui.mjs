#!/usr/bin/env node
/**
 * 通用 CDP 界面探测器 —— 给「还没写过 driver 的 Electron 应用」用。
 *
 * 为什么需要它：driver 的选择器必须来自真实 DOM，不能靠猜。
 * 豆包那次的教训是「data-testid 优先、文字精确匹配、短文本包含要限长」——
 * 这些规则都是看了真实 DOM 才定下来的，凭空写出来的选择器一跑就点到父容器。
 *
 * 用法：
 *   node scripts/probe-ui.mjs --port 9223
 *   node scripts/probe-ui.mjs --port 9223 --filter workbuddy --out probe.json
 *   node scripts/probe-ui.mjs --port 9223 --shot probe.png      # 顺带截图
 *
 * 输出：targets 清单 + 每个页面里「可编辑元素 / 带 testid 的元素 / 按钮」三类候选，
 * 并按关键词给出建议（建议只是建议，落盘前要人看一眼）。
 */
import { writeFileSync } from 'node:fs';
import { listTargets, CdpSession } from '../src/drivers/cdp.mjs';

const argv = process.argv.slice(2);
function flag(name, fallback) {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const next = argv[i + 1];
  return next && !next.startsWith('--') ? next : true;
}

const PORT = Number(flag('port', 9222));
const FILTER = flag('filter', null);
const OUT = flag('out', null);
const SHOT = flag('shot', null);
const MAX_TEXT = 60;

const ENDPOINT = `http://127.0.0.1:${PORT}`;

function hint(items, patterns) {
  for (const [label, re] of patterns) {
    const hit = items.find((it) => re.test(`${it.testId ?? ''} ${it.ariaLabel ?? ''} ${it.text ?? ''} ${it.id ?? ''}`));
    if (hit) return { label, suggest: describe(hit) };
  }
  return null;
}

function describe(el) {
  if (!el) return null;
  const base = el.testId
    ? `[data-testid="${el.testId}"]`
    : el.id
      ? `#${el.id}`
      : el.ariaLabel
        ? `${el.tag}[aria-label="${el.ariaLabel}"]`
        : el.tag;
  return base;
}

const DUMP = `(() => {
  const MAX = ${MAX_TEXT};
  const rect = (el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top) }; };
  const info = (el) => {
    const r = rect(el);
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      testId: el.getAttribute('data-testid') || null,
      ariaLabel: el.getAttribute('aria-label') || null,
      role: el.getAttribute('role') || null,
      text: (el.innerText || el.value || '').trim().replace(/\\s+/g, ' ').slice(0, MAX) || null,
      className: (typeof el.className === 'string' ? el.className : '').slice(0, 100) || null,
      contentEditable: el.getAttribute('contenteditable') || null,
      visible: r.w > 0 && r.h > 0,
      ...r,
    };
  };

  const editable = [...document.querySelectorAll(
    '[contenteditable="true"], textarea, input[type="text"], input:not([type])'
  )].map(info);

  const testIds = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('[data-testid]')) {
    const tid = el.getAttribute('data-testid');
    if (!tid || seen.has(tid)) continue;
    seen.add(tid);
    const r = rect(el);
    testIds.push({ testId: tid, tag: el.tagName.toLowerCase(), text: (el.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 40) || null, visible: r.w > 0 && r.h > 0 });
  }

  const buttons = [...document.querySelectorAll('button, a, [role="button"]')].map(info)
    .filter((b) => b.visible);

  return {
    url: location.href,
    title: document.title,
    bodyTextHead: (document.body.innerText || '').slice(0, 800),
    editable, testIds, buttons,
  };
})()`;

async function main() {
  console.log(`\n探测 ${ENDPOINT}\n`);
  let targets;
  try {
    targets = await listTargets(ENDPOINT, 3000);
  } catch (error) {
    console.error(`✗ ${error.message}`);
    console.error(`\n如果应用没开调试端口，需要带参数重启。例如：`);
    console.error(`  WorkBuddy.exe --remote-debugging-port=${PORT}`);
    console.error(`  （必须先完全退出应用，单实例锁会让新参数失效）\n`);
    process.exitCode = 1;
    return;
  }

  console.log(`发现 ${targets.length} 个 target：`);
  for (const t of targets) {
    console.log(`  [${t.type}] ${(t.title || '(无标题)').slice(0, 40)}  ${(t.url || '').slice(0, 90)}`);
  }

  const pages = targets.filter((t) => t.type === 'page');
  const chosen = FILTER
    ? pages.filter((t) => `${t.url} ${t.title}`.toLowerCase().includes(String(FILTER).toLowerCase()))
    : pages;
  if (!chosen.length) {
    console.error(`\n✗ 没有匹配的 page target${FILTER ? `（filter=${FILTER}）` : ''}`);
    process.exitCode = 1;
    return;
  }

  const report = [];
  for (const t of chosen) {
    console.log(`\n${'='.repeat(60)}\n▸ ${t.title || '(无标题)'}\n  ${t.url}\n`);
    let session;
    try {
      session = await CdpSession.connect(t.webSocketDebuggerUrl);
      await session.send('Page.enable');
      const data = await session.evaluate(DUMP);

      console.log(`可编辑元素 ${data.editable.length} 个：`);
      for (const e of data.editable) {
        console.log(`  ${JSON.stringify(describe(e))}  可见=${e.visible} ${e.w}x${e.h} contenteditable=${e.contentEditable}`);
      }
      if (!data.editable.length) console.log('  （无）');

      console.log(`\n带 data-testid 的元素 ${data.testIds.length} 个（前 30）：`);
      for (const e of data.testIds.slice(0, 30)) {
        console.log(`  ${e.testId}  <${e.tag}> ${e.visible ? '' : '[不可见] '}${e.text ?? ''}`);
      }
      if (!data.testIds.length) console.log('  （无 —— 说明该应用不用 testid，只能靠 aria-label / 文字）');

      const named = data.buttons.filter((b) => b.ariaLabel || b.text);
      console.log(`\n按钮（有名字的 ${named.length} 个，前 40）：`);
      for (const b of named.slice(0, 40)) {
        const label = b.ariaLabel ? `aria=${JSON.stringify(b.ariaLabel)}` : '';
        const text = b.text ? `text=${JSON.stringify(b.text)}` : '';
        console.log(`  <${b.tag}> ${label} ${text}  ${b.w}x${b.h}`);
      }

      const suggestions = {
        input: hint(data.editable, [
          ['contenteditable 且可见', /contenteditable/i],
          ['textarea/input', /.*/],
        ]),
        send: hint(named, [
          ['发送', /发送|send|submit/i],
          ['箭头/播放类', /arrow|play|plane/i],
        ]),
        newTask: hint(named, [
          ['新任务/新建', /新建任务|新任务|new task|new chat|新建对话/i],
          ['加号', /新建|new|\+/i],
        ]),
      };
      console.log('\n建议选择器（需人工确认，别直接信）：');
      for (const [k, v] of Object.entries(suggestions)) {
        console.log(`  ${k.padEnd(8)} ${v ? `${v.suggest}   ← 来自「${v.label}」` : '未找到'}`);
      }

      if (SHOT) {
        const buf = await session.screenshot();
        writeFileSync(String(SHOT), buf);
        console.log(`\n截图：${SHOT}（${buf.length} 字节）`);
      }

      report.push({ target: { title: t.title, url: t.url }, ...data, suggestions });
    } catch (error) {
      console.error(`  ✗ ${error.message}`);
    } finally {
      session?.close();
    }
  }

  if (OUT) {
    writeFileSync(String(OUT), JSON.stringify(report, null, 2), 'utf8');
    console.log(`\n完整报告：${OUT}`);
  }
}

await main();
