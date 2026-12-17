// 找出所有真正命中 header / .col.left 的规则（含 @media 嵌套），按层叠顺序打印
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const PW = 'C:/Users/Lenovo/AppData/Local/Doubao/User Data/sandbox_runtime/.cache/node/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core';
const { chromium } = require(PW);

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:7788/', { waitUntil: 'load' });
await page.waitForTimeout(400);

const out = await page.evaluate(() => {
  // 关键：强制加上 is-booted，否则 html.is-booted 规则根本不匹配，测不出层叠结果
  document.documentElement.classList.add('is-booted');
  void document.body.offsetHeight;
  const targets = { header: document.querySelector('header'), left: document.querySelector('.col.left') };
  const res = { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, theme: document.documentElement.dataset.theme };
  res.computed = {};
  for (const [k, el] of Object.entries(targets)) {
    const cs = getComputedStyle(el);
    res.computed[k] = { name: cs.animationName, dur: cs.animationDuration, delay: cs.animationDelay, op: cs.opacity, tf: cs.transform };
  }
  const walk = (rules, prefix, out) => {
    for (const r of rules) {
      if (r.type === CSSRule.MEDIA_RULE) {
        if (!matchMedia(r.conditionText).matches) continue;   // 只看真正生效的媒体查询
        walk(r.cssRules, prefix + '@media ' + r.conditionText + ' { ', out); continue;
      }
      if (r.type === CSSRule.STYLE_RULE) {
        for (const [k, el] of Object.entries(targets)) {
          if (!el) continue;
          let m = false;
          try { m = el.matches(r.selectorText); } catch { m = false; }
          if (m && r.style.animation) out.push(`[${k}] ${prefix}${r.selectorText} { animation: ${r.style.animation}${r.style.getPropertyPriority('animation') ? ' !important' : ''} }`);
        }
      }
    }
  };
  res.hits = [];
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules, '', res.hits); } catch {} }
  return res;
});
console.log('reducedMotion =', out.reducedMotion, '| theme =', out.theme);
console.log('computed:', JSON.stringify(out.computed, null, 1));
console.log('\n命中的 animation 规则（按层叠顺序，已过滤未生效的 @media）：');
out.hits.forEach((h, i) => console.log(`${String(i).padStart(2)}. ${h}`));
await browser.close();
