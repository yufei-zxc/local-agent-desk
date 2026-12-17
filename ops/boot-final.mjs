// 收尾检查：控制台无报错（重点验 motion 的 TDZ）、降级路径、连续 refreshAll 不回退
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const PW = 'C:/Users/Lenovo/AppData/Local/Doubao/User Data/sandbox_runtime/.cache/node/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core';
const { chromium } = require(PW);

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });

async function scenario(name, opts) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message));
  await page.goto('http://127.0.0.1:7788/', { waitUntil: 'load' });
  await page.waitForTimeout(opts.wait ?? 3200);
  const st = await page.evaluate(() => ({
    bootHidden: document.getElementById('boot').hidden,
    isBooted: document.documentElement.classList.contains('is-booted'),
    isDone: document.getElementById('boot').classList.contains('is-done'),
    theme: document.documentElement.dataset.theme,
    bootDisplay: getComputedStyle(document.getElementById('boot')).display,
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  }));
  console.log(`\n--- ${name} ---`);
  console.log('  状态:', JSON.stringify(st));
  console.log(`  控制台错误: ${errs.length ? errs.join(' | ') : '无 → PASS'}`);
  await ctx.close();
  return { st, errs };
}

await scenario('dark 正常路径', {});
await scenario('prefers-reduced-motion: reduce', { reducedMotion: 'reduce', wait: 1200 });
await scenario('terminal 主题（#boot display:none）', { wait: 1200 });
await scenario('contrast 主题（全局 animation:none）', { wait: 1200 });

// 主题 = terminal / contrast 的场景要单独设 localStorage
for (const theme of ['terminal', 'contrast']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message));
  await page.addInitScript((t) => { try { localStorage.setItem('agent-collab-theme', t); } catch {} }, theme);
  await page.goto('http://127.0.0.1:7788/', { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  const st = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    bootDisplay: getComputedStyle(document.getElementById('boot')).display,
    bootHidden: document.getElementById('boot').hidden,
    isBooted: document.documentElement.classList.contains('is-booted'),
    animName: getComputedStyle(document.getElementById('boot')).animationName,
  }));
  console.log(`\n--- 主题 ${theme} ---`);
  console.log('  状态:', JSON.stringify(st));
  console.log(`  控制台错误: ${errs.length ? errs.join(' | ') : '无 → PASS'}`);
  await ctx.close();
}

// 连续 refreshAll：step 单调不回退、动效不重播
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message));
  await page.goto('http://127.0.0.1:7788/', { waitUntil: 'load' });
  await page.waitForTimeout(400);
  const seq = await page.evaluate(async () => {
    const boot = document.getElementById('boot');
    const out = [];
    out.push(boot.dataset.step);
    for (let i = 0; i < 6; i++) {
      if (typeof refreshAll === 'function') refreshAll();
      await new Promise((r) => setTimeout(r, 120));
      out.push(boot.dataset.step);
    }
    return out;
  });
  console.log('\n--- 连续 refreshAll ×6（boot 期间）---');
  console.log('  data-step 序列:', seq.join(' → '));
  const mono = seq.every((v, i) => i === 0 || Number(v) >= Number(seq[i - 1]));
  console.log(`  单调不回退: ${mono ? 'PASS' : 'FAIL'}；控制台错误: ${errs.length ? errs.join(' | ') : '无 → PASS'}`);
  await ctx.close();
}

await browser.close();
