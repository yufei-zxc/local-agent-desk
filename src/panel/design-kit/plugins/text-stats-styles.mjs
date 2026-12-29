const installed = new WeakMap();

// Decorative artwork is static, local and independent of the host's icon set.
const image = (box, drawing) => `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${drawing}</svg>`,
)}")`;
const waves = image('0 0 220 128', Array.from({ length: 15 }, (_, i) =>
  `<path d="M-8 ${90 + i * 5} C70 ${165 + i * 3} 145 ${18 + i * 9} 234 ${45 + i * 6}" fill="none" stroke="#b7ffe3" stroke-opacity=".24"/>`
).join(''));
const paper = image('0 0 160 112', `
  <ellipse cx="80" cy="99" rx="50" ry="5" fill="#559c83" opacity=".09"/>
  <path d="M39 77C6 68 16 42 28 50S12 78 37 87M123 38c33-12 32 25 5 27" fill="none" stroke="#8bcab5" stroke-dasharray="3 4"/>
  <g stroke-linecap="round" stroke-linejoin="round">
    <rect x="42" y="19" width="61" height="73" rx="7" transform="rotate(-12 72 56)" fill="#ccede0" stroke="#98d1bd"/>
    <g transform="rotate(6 82 54)">
      <path d="M60 12h37l15 15v59q0 7-7 7H60q-7 0-7-7V19q0-7 7-7Z" fill="#f5fffb" stroke="#78bda7" stroke-width="1.6"/>
      <path d="M97 12v10q0 5 5 5h10" stroke="#78bda7" fill="#daf3e9" stroke-width="1.6"/>
      <path d="M66 32h16" stroke="#40a486" stroke-width="4"/>
      <path d="M66 45h33M66 55h29M66 65h23M66 75h15" stroke="#b1ddcd" stroke-width="3"/>
    </g>
    <g transform="rotate(37 111 66)">
      <path d="M105 86V39q0-4 4-4h5q4 0 4 4v47l-6.5 11z" fill="#2ba480" stroke="#10795e" stroke-width="1.5"/>
      <path d="M105 86h13l-6.5 11Z" fill="#fff0cd" stroke="#10795e" stroke-width="1.5"/>
      <path d="M109 93h5l-2.5 4Z" fill="#10795e"/><path d="M109 52v29" stroke="#87dec1" stroke-width="2.5"/>
      <path d="M105 44h13" stroke="#c1f1de" stroke-width="5"/>
    </g>
    <path d="M26 24h10m-5-5v10m95 54h8m-4-4v8" stroke="#62bf9e" stroke-width="2"/>
    <path d="M123 10q0 7 7 7-7 0-7 7 0-7-7-7 7 0 7-7" fill="#69c7a5"/>
    <circle cx="44" cy="10" r="2" fill="#acdcca"/>
  </g>`);
const tags = image('0 0 100 54', `
  <g fill="#79b9a3" fill-opacity=".12" stroke="#79b9a3" stroke-opacity=".38">
    <rect x="5" y="3" width="35" height="20" rx="7"/><rect x="46" y="3" width="49" height="20" rx="7"/>
    <rect x="13" y="30" width="45" height="20" rx="7"/><rect x="64" y="30" width="23" height="20" rx="7"/>
  </g><path d="M15 13h15m26 0h29M23 40h25m25 0h5" stroke="#79b9a3" stroke-opacity=".55" stroke-linecap="round" stroke-width="3"/>`);

const dark = `
  color-scheme: dark;
  --wcr-bg: #111514; --wcr-surface: #1b211f; --wcr-soft: #242c29;
  --wcr-text: #ebf3ef; --wcr-sub: #b4c3bd; --wcr-muted: #9aada5; --wcr-line: #333e39;
  --wcr-accent: #65dcb2; --wcr-fill: #12825f; --wcr-tint: #1c3c31; --wcr-ring: #53d3a6;
  --wcr-shadow: 0 2px 5px #0002; --wcr-art: brightness(.86);`;

const css = `
.wcr {
  color-scheme: light;
  --wcr-bg: #f4f7f6; --wcr-surface: #fff; --wcr-soft: #f5f8f7;
  --wcr-text: #192b26; --wcr-sub: #51655e; --wcr-muted: #6c8078; --wcr-line: #dfe8e4;
  --wcr-accent: #087c5b; --wcr-fill: #087e5e; --wcr-tint: #e6f6ef; --wcr-ring: #19a67b;
  --wcr-shadow: 0 2px 5px #1b493406; --wcr-art: none;
  container: wcr / inline-size;
  width: 100%; min-width: 0; box-sizing: border-box; isolation: isolate;
  padding: clamp(14px, 3%, 40px); background: var(--wcr-bg); color: var(--wcr-text);
  font: 14px/1.55 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums; text-align: left;
}
@media (prefers-color-scheme: dark) {
  .wcr:not(:where([data-theme='light'], [data-theme*='jade'], [data-mode='light'], .light) .wcr) { ${dark} }
}
:where([data-theme='dark'], [data-theme*='obsidian'], [data-mode='dark'], .dark) .wcr { ${dark} }
.wcr *, .wcr *::before, .wcr *::after { box-sizing: border-box; }
.wcr [hidden] { display: none !important; }
.wcr :is(h2, h3, input, button, textarea, progress) { margin: 0; padding: 0; font: inherit; color: inherit; }
.wcr :is(button, input, textarea) { appearance: none; background: none; border: 0; border-radius: 0; }
.wcr :is(button, input):focus-visible { outline: 2px solid var(--wcr-ring); outline-offset: 3px; }
.wcr .wcr-icon { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.wcr > :is(.wcr-header, .wcr-metrics, .wcr-body) { max-width: 1360px; margin-inline: auto; }
.wcr :is(.wcr-header, .wcr-row, .wcr-toolbar, .wcr-footer, .wcr-label) { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.wcr .wcr-header { margin-bottom: clamp(20px, 2.3cqi, 32px); flex-wrap: wrap; }
.wcr :is(.wcr-title, .wcr-heading, .wcr-actions, .wcr-tools, .wcr-details, .wcr-switch) { display: flex; align-items: center; gap: 10px; }
.wcr .wcr-title { font-size: clamp(20px, 2cqi, 26px); font-weight: 700; letter-spacing: .01em; gap: 13px; }
.wcr .wcr-logo { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 13px; background: linear-gradient(145deg, #13a67c, #00664c); color: #fff; box-shadow: 0 3px 7px #075a4521; }
.wcr .wcr-logo svg { width: 27px; height: 27px; stroke-width: 2; }
.wcr .wcr-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; white-space: nowrap;
  min-height: 40px; padding: 8px 16px; border: 1px solid var(--wcr-line); border-radius: 9px;
  font-weight: 500; line-height: 1.4; background: var(--wcr-surface); color: var(--wcr-sub);
  box-shadow: var(--wcr-shadow); cursor: pointer; transition: transform .15s ease, opacity .15s ease;
}
.wcr .wcr-btn:hover:enabled { color: var(--wcr-accent); border-color: var(--wcr-ring); }
.wcr .wcr-btn:active:enabled { transform: translateY(1px); }
.wcr .wcr-btn:disabled { opacity: .6; cursor: default; }
.wcr .wcr-primary { color: white; background: var(--wcr-fill); border-color: transparent; box-shadow: 0 2px 4px #08735422; }
.wcr .wcr-primary:hover:enabled { color: white; background: #056748; border-color: transparent; }
.wcr .wcr-panel { background: var(--wcr-surface); border: 1px solid var(--wcr-line); border-radius: 16px; box-shadow: var(--wcr-shadow); min-width: 0; }
.wcr .wcr-metrics { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: clamp(10px, 1.2cqi, 18px); margin-bottom: 20px; }
.wcr .wcr-card { display: flex; flex-direction: column; gap: 15px; padding: clamp(14px, 1.55cqi, 22px); }
.wcr .wcr-label { color: var(--wcr-sub); font-weight: 500; font-size: clamp(13px, 1.15cqi, 15px); gap: 4px; }
.wcr .wcr-label > * { color: var(--wcr-accent); }
.wcr .wcr-letter { font-size: 17px; font-weight: 600; line-height: 1; }
.wcr .wcr-amount { display: flex; align-items: baseline; gap: 6px; font-size: clamp(26px, 2.65cqi, 36px); line-height: 1.2; font-weight: 650; letter-spacing: -.03em; overflow-wrap: anywhere; }
.wcr .wcr-amount small { font-size: .5em; font-weight: 500; letter-spacing: 0; }
.wcr .wcr-card:first-child { background: ${waves} center/cover, linear-gradient(115deg, #00694f, #0e9370); border-color: transparent; color: white; }
.wcr .wcr-card:first-child .wcr-label, .wcr .wcr-card:first-child svg { color: #e1fff4; }
.wcr .wcr-slash { font-size: .75em; font-weight: 400; color: var(--wcr-muted); margin: 0 2px; }
.wcr .wcr-approx { font-size: .8em; font-weight: 500; color: var(--wcr-muted); }
.wcr .wcr-body { display: grid; grid-template-columns: minmax(0, 1fr) clamp(312px, 29%, 390px); gap: 20px; }
.wcr .wcr-editor, .wcr .wcr-side, .wcr .wcr-terms { display: flex; flex-direction: column; min-width: 0; }
.wcr .wcr-side { gap: 20px; }
.wcr .wcr-heading { font-size: 16px; font-weight: 650; }
.wcr .wcr-heading svg { color: var(--wcr-accent); width: 20px; height: 20px; }
.wcr .wcr-toolbar { padding: 14px 22px; min-height: 65px; border-bottom: 1px solid var(--wcr-line); flex-wrap: wrap; }
.wcr .wcr-quiet { background: none; box-shadow: none; padding: 6px 0; min-height: 32px; gap: 6px; border: 0; font-size: 13px; }
.wcr .wcr-quiet svg { width: 16px; height: 16px; }
.wcr .wcr-tools { gap: 16px; }
.wcr .wcr-tools::before { content: ''; order: 1; width: 1px; height: 14px; background: var(--wcr-line); }
.wcr .wcr-tools > :last-child { order: 2; }
.wcr .wcr-readability { padding: 3px 9px; border-radius: 7px; background: var(--wcr-tint); color: var(--wcr-accent); font-size: 12px; font-weight: 500; cursor: help; }
.wcr .wcr-readability[data-level='empty'] { background: var(--wcr-soft); color: var(--wcr-muted); }
.wcr .wcr-readability:is([data-level='long'], [data-level='dense']) { background: light-dark(#fff3dc, #42331c); color: light-dark(#905405, #ffcc7b); }
.wcr .wcr-page { position: relative; flex: 1; min-height: clamp(280px, 100dvh - 453px, 630px); }
.wcr .wcr-input { position: absolute; inset: 0; width: 100%; height: 100%; resize: none; padding: 20px 24px; font-size: 16px; line-height: 1.95; outline: none; caret-color: var(--wcr-accent); }
.wcr .wcr-input::placeholder { color: transparent; }
.wcr .wcr-input:focus::placeholder { color: var(--wcr-muted); }
.wcr .wcr-editor:focus-within { border-color: var(--wcr-ring); }
.wcr .wcr-hint, .wcr .wcr-no-terms { display: flex; align-items: center; justify-content: center; flex-direction: column; color: var(--wcr-muted); text-align: center; font-size: 13px; }
.wcr .wcr-hint { pointer-events: none; position: absolute; inset: 0; gap: 5px; transition: opacity .15s ease; }
.wcr .wcr-input:focus + .wcr-hint { opacity: 0; }
.wcr .wcr-hint strong { color: var(--wcr-sub); font-size: 16px; font-weight: 500; }
.wcr .wcr-paper { width: 150px; height: 105px; background: ${paper} center/contain no-repeat; margin-bottom: 10px; filter: var(--wcr-art); }
.wcr .wcr-footer { flex-wrap: wrap; padding: 17px 22px; border-top: 1px solid var(--wcr-line); font-size: 13px; color: var(--wcr-sub); }
.wcr .wcr-details { gap: 14px; font-size: 12px; color: var(--wcr-muted); }
.wcr .wcr-details .wcr-value { color: var(--wcr-sub); font-weight: 600; }
.wcr .wcr-switch, .wcr .wcr-toggle { cursor: pointer; }
.wcr .wcr-toggle { display: inline-flex; width: 34px; height: 20px; align-items: center; border-radius: 20px; padding: 3px; background: #a2b3ad; }
.wcr .wcr-toggle::after { content: ''; width: 14px; height: 14px; background: white; border-radius: 50%; box-shadow: 0 1px 2px #0a483333; transition: transform .18s ease; }
.wcr .wcr-toggle:checked { background: var(--wcr-fill); }
.wcr .wcr-toggle:checked::after { transform: translateX(14px); }
.wcr .wcr-reading-tools { flex-wrap: wrap; padding: 10px 22px; border-top: 1px solid var(--wcr-line); color: var(--wcr-sub); font-size: 13px; }
.wcr .wcr-speeds { display: flex; gap: 2px; padding: 3px; border-radius: 9px; background: var(--wcr-soft); }
.wcr .wcr-speed { min-height: 27px; padding: 3px 10px; font-size: 12px; border-radius: 6px; background: transparent; border: 0; box-shadow: none; }
.wcr .wcr-speed[aria-pressed='true'] { background: var(--wcr-surface); color: var(--wcr-accent); font-weight: 650; box-shadow: 0 1px 4px #163c3024; }
.wcr .wcr-chunk-toggle { margin-left: auto; }
.wcr .wcr-chunk-toggle[aria-expanded='true'] svg:last-child { transform: rotate(180deg); }
.wcr .wcr-chunk-count { font-size: 12px; color: var(--wcr-accent); }
.wcr .wcr-chunk-panel { padding: 0 22px 12px; font-size: 13px; }
.wcr .wcr-chunk-info, .wcr .wcr-chars { color: var(--wcr-muted); font-size: 12px; }
.wcr .wcr-chunk-info { padding: 4px 0 8px; }
.wcr .wcr-chunk-list { max-height: 215px; overflow: auto; overscroll-behavior: contain; }
.wcr .wcr-chunk { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto; align-items: center; gap: 12px; border-top: 1px solid var(--wcr-line); padding: 5px 2px; }
.wcr .wcr-chunk strong { font-weight: 600; }
.wcr .wcr-preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wcr-sub); }
.wcr .wcr-chunk .wcr-quiet { color: var(--wcr-accent); }
.wcr .wcr-goals, .wcr .wcr-terms { padding: clamp(18px, 1.8cqi, 24px); }
.wcr .wcr-percent, .wcr .wcr-top { font-size: 12px; font-weight: 650; padding: 3px 9px; color: var(--wcr-accent); background: var(--wcr-tint); border-radius: 7px; }
.wcr .wcr-top { background: var(--wcr-soft); color: var(--wcr-muted); letter-spacing: .05em; }
.wcr .wcr-goal-info { margin: 19px 0 9px; color: var(--wcr-muted); font-size: 13px; flex-wrap: wrap; align-items: baseline; }
.wcr .wcr-current { font-size: 24px; line-height: 1.3; font-weight: 650; color: var(--wcr-text); }
.wcr .wcr-progress { display: block; width: 100%; height: 9px; appearance: none; border: none; border-radius: 9px; overflow: hidden; background: var(--wcr-line); accent-color: var(--wcr-accent); }
.wcr .wcr-progress::-webkit-progress-bar { background: var(--wcr-line); }
.wcr .wcr-progress::-webkit-progress-value { background: var(--wcr-accent); border-radius: 9px; }
.wcr .wcr-progress::-moz-progress-bar { background: var(--wcr-accent); border-radius: 9px; }
.wcr .wcr-presets { margin-top: 20px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(85px, 1.5fr); gap: 7px; }
.wcr .wcr-preset, .wcr .wcr-custom-box { padding: 6px 3px; min-height: 35px; font-size: 13px; border: 1px solid var(--wcr-line); border-radius: 8px; box-shadow: none; }
.wcr .wcr-preset[aria-pressed='true'], .wcr .wcr-custom-box:focus-within, .wcr .wcr-custom-box:has(input:not(:placeholder-shown)) { color: var(--wcr-accent); background: var(--wcr-tint); border-color: var(--wcr-ring); }
.wcr .wcr-custom-box { display: flex; align-items: center; justify-content: center; color: var(--wcr-muted); cursor: text; }
.wcr .wcr-custom-box svg { width: 14px; height: 14px; }
.wcr .wcr-custom-box:has(input:not(:placeholder-shown)) svg { display: none; }
.wcr .wcr-custom, .wcr .wcr-custom:focus-visible { width: 62%; text-align: center; outline: 0; appearance: textfield; }
.wcr .wcr-custom:not(:placeholder-shown) { width: 100%; }
.wcr .wcr-custom::-webkit-inner-spin-button, .wcr .wcr-custom::-webkit-outer-spin-button { appearance: none; margin: 0; }
.wcr .wcr-custom::placeholder { color: var(--wcr-muted); }
.wcr .wcr-terms { flex: 1; min-height: 237px; }
.wcr .wcr-no-terms { flex: 1; gap: 14px; }
.wcr .wcr-tag-art { width: 90px; height: 49px; background: ${tags} center/contain no-repeat; }
.wcr .wcr-cloud { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px 8px; margin-top: 22px; }
.wcr .wcr-tag { display: inline-flex; align-items: center; max-width: 100%; gap: 8px; padding: 6px 10px; border-radius: 8px; font-weight: 500; font-size: 13px; overflow-wrap: anywhere; background: var(--wcr-soft); color: var(--wcr-sub); }
.wcr .wcr-tag b { font-size: 12px; font-weight: 600; opacity: .8; }
.wcr .wcr-mid { background: var(--wcr-tint); color: var(--wcr-accent); font-size: 14px; }
.wcr .wcr-high { background: var(--wcr-fill); color: #fff; font-size: 15px; }
.wcr .wcr-notice { position: fixed; z-index: 10; inset: auto 0 22px; margin: auto; width: fit-content; max-width: 90%; background: var(--wcr-text); color: var(--wcr-surface); padding: 10px 18px; border-radius: 10px; box-shadow: var(--wcr-shadow); }
@container wcr (max-width: 940px) {
  .wcr .wcr-metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); margin-bottom: 14px; }
  .wcr .wcr-card { gap: 8px; }
  .wcr .wcr-body, .wcr .wcr-side { gap: 14px; }
  .wcr .wcr-toolbar, .wcr .wcr-footer { padding: 12px 16px; }
  .wcr .wcr-reading-tools, .wcr .wcr-chunk-panel { padding-inline: 16px; }
  .wcr .wcr-speed { padding-inline: 7px; }
}
@container wcr (max-width: 720px) {
  .wcr .wcr-body { grid-template-columns: minmax(0, 1fr); }
  .wcr .wcr-side { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .wcr .wcr-page { min-height: 310px; }
  .wcr .wcr-header { gap: 18px; }
  .wcr .wcr-input { padding: 16px; }
}
@container wcr (max-width: 610px) {
  .wcr .wcr-side { grid-template-columns: minmax(0, 1fr); }
  .wcr .wcr-actions { width: 100%; }
  .wcr .wcr-actions button { flex: 1; padding: 8px; font-size: 13px; gap: 5px; }
  .wcr .wcr-card { padding: 13px 11px; border-radius: 12px; }
  .wcr .wcr-label > * { display: none; }
  .wcr .wcr-amount { font-size: 23px; gap: 4px; }
  .wcr .wcr-tools { gap: 10px; }
  .wcr .wcr-chunk { grid-template-columns: auto 1fr auto; gap: 0 10px; padding-bottom: 10px; }
  .wcr .wcr-preview { grid-column: 1 / -1; grid-row: 2; }
  .wcr .wcr-readability { padding-inline: 6px; }
  .wcr .wcr-heading { font-size: 15px; gap: 7px; }
  .wcr .wcr-terms { min-height: 200px; }
}
@container wcr (max-width: 335px) {
  .wcr .wcr-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .wcr .wcr-tools svg, .wcr .wcr-actions svg { display: none; }
  .wcr .wcr-presets { grid-template-columns: repeat(2, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .wcr .wcr-btn, .wcr .wcr-hint, .wcr .wcr-toggle::after { transition: none; }
  .wcr .wcr-btn:active:enabled { transform: none; }
}`;

export function injectTextStatsStyles(doc) {
  let entry = installed.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-word-counter-readability', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).appendChild(style);
    entry = { style, refs: 0 };
    installed.set(doc, entry);
  }
  entry.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.refs === 0) {
      entry.style.remove();
      installed.delete(doc);
    }
  };
}
