const sheets = new WeakMap();

const jade = `
  color-scheme: light;
  --sck-bg: #f6f8f8;
  --sck-paper: #fff;
  --sck-ink: #172c2a;
  --sck-label: #435653;
  --sck-muted: #677a78;
  --sck-faint: #829592;
  --sck-line: #dfe7e5;
  --sck-edge: #d3dedb;
  --sck-green: #007e60;
  --sck-active: #009b72;
  --sck-soft: #e5f8ef;
  --sck-hero: linear-gradient(106deg, #f0fcf7 0%, #e8f9f2 58%, #d6f6e9 100%);
  --sck-rim: #c5eada;
  --sck-red: #b64843;
  --sck-warn: #fff0ed;
  --sck-shadow: 0 2px 4px rgb(29 70 61 / 3%);
`;

const obsidian = `
  color-scheme: dark;
  --sck-bg: #101514;
  --sck-paper: #19211f;
  --sck-ink: #ecf5f1;
  --sck-label: #c7d7d0;
  --sck-muted: #a1b4ad;
  --sck-faint: #8ba199;
  --sck-line: #2c3c38;
  --sck-edge: #3f544f;
  --sck-green: #67e5b6;
  --sck-active: #35c592;
  --sck-soft: #173c30;
  --sck-hero: linear-gradient(106deg, #172c27, #16342c 60%, #104432);
  --sck-rim: #285545;
  --sck-red: #ffaaa4;
  --sck-warn: #402926;
  --sck-shadow: 0 2px 5px rgb(0 0 0 / 12%);
`;

const css = `
.sck {
  ${jade}
  --sck-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  container-type: inline-size;
  width: 100%; min-height: 100%; padding: 28px clamp(16px, 3vw, 44px) 36px;
  color: var(--sck-ink); background: var(--sck-bg);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left; -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) { .sck { ${obsidian} } }
:is([data-theme='light'], [data-theme='jade'], [data-theme='emerald'], .light) .sck { ${jade} }
:is([data-theme='dark'], [data-theme='obsidian'], .dark) .sck { ${obsidian} }
.sck, .sck *, .sck *::before, .sck *::after { box-sizing: border-box; }
.sck [hidden] { display: none !important; }
.sck :is(h1, h2, p, pre, input, textarea, select, button) { margin: 0; }
.sck button {
  border: 0; border-radius: 0; padding: 0; background: none; font: inherit; color: inherit;
  appearance: none; cursor: pointer; text-align: inherit; text-transform: none;
  transition: transform .16s ease, opacity .16s ease;
}
.sck button:disabled { opacity: .56; cursor: not-allowed; }
.sck button:focus-visible { outline: 3px solid var(--sck-active); outline-offset: 3px; }
.sck button:active:not(:disabled) { transform: translateY(1px); }
.sck .sck-icon { flex: none; display: block; width: 1.3em; height: 1.3em; }
.sck .sck-code { font-family: var(--sck-mono); }
.sck-body { max-width: 1120px; margin: 0 auto; }
.sck-header, .sck-line, .sck-heading, .sck-tabs, .sck-tile-label, .sck-results, .sck-actions {
  display: flex; align-items: center;
}
.sck-header { gap: 12px; }
.sck-mark {
  width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center;
  background: linear-gradient(140deg, #0cbc89, #00815f); color: white; font-size: 19px;
  box-shadow: 0 3px 7px rgb(0 134 96 / 14%), inset 0 1px 0 rgb(255 255 255 / 22%);
}
.sck h1 { font-size: 23px; line-height: 1.25; font-weight: 700; letter-spacing: -.6px; }
.sck .sck-btn, .sck .sck-tab, .sck .sck-link {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  white-space: nowrap; color: var(--sck-label); font-size: 13px; font-weight: 500;
}
.sck .sck-btn {
  min-height: 35px; padding: 6px 13px; border-radius: 9px; background: var(--sck-paper);
  border: 1px solid var(--sck-edge); box-shadow: var(--sck-shadow);
}
.sck-header .sck-btn { margin-left: auto; }
.sck .sck-btn:not(:disabled):hover, .sck .sck-btn[aria-expanded='true'] {
  color: var(--sck-green); border-color: var(--sck-active);
}
.sck-tabs { margin: 16px 0 22px; border-bottom: 1px solid var(--sck-line); gap: 30px; }
.sck .sck-tab { position: relative; padding: 12px 3px; color: var(--sck-muted); font-size: 15px; gap: 8px; }
.sck .sck-tab:hover, .sck .sck-tab[aria-selected='true'] { color: var(--sck-green); }
.sck .sck-tab[aria-selected='true'] { font-weight: 650; }
.sck .sck-tab::after {
  content: ''; position: absolute; inset: auto 0 -1px; height: 3px; border-radius: 3px 3px 0 0;
  background: var(--sck-active); transform: scaleX(0); transition: transform .16s ease;
}
.sck .sck-tab[aria-selected='true']::after { transform: scaleX(1); }
.sck .sck-card {
  background: var(--sck-paper); border-radius: 14px;
  border: 1px solid var(--sck-line); box-shadow: var(--sck-shadow); min-width: 0;
}
.sck-guide { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; padding: 20px; margin-bottom: 18px; }
.sck-guide p { margin-top: 5px; color: var(--sck-muted); font-size: 13px; line-height: 1.75; }
.sck-hero {
  position: relative; isolation: isolate; overflow: hidden; background: var(--sck-hero);
  border: 1px solid var(--sck-rim); border-radius: 15px; padding: 24px 26px;
}
.sck-art {
  pointer-events: none; position: absolute; z-index: -1; right: 0; top: 50%; transform: translateY(-50%);
  width: 42%; max-height: 112%; mask-image: linear-gradient(to right, transparent, black 28%);
}
.sck-hero-fields { display: grid; grid-template-columns: minmax(0, 1.9fr) minmax(170px, 1fr); gap: 20px; width: min(58%, 580px); }
.sck .sck-field { min-width: 0; display: flex; flex-direction: column; gap: 7px; margin: 0; color: var(--sck-label); font-size: 13px; font-weight: 500; }
.sck-hero .sck-field { font-size: 14px; color: var(--sck-ink); font-weight: 600; gap: 9px; }
.sck-line { gap: 10px; }
.sck-badge, .sck-tally, .sck-chip {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  background: var(--sck-soft); color: var(--sck-green); border-radius: 6px; padding: 3px 8px;
  font-size: 12px; font-weight: 500; line-height: 1.45;
}
.sck-badge { font-size: 11px; border-radius: 20px; padding: 2px 8px; background: rgb(12 177 125 / 12%); }
.sck-badge::before { content: ''; background: currentColor; width: 6px; height: 6px; border-radius: 50%; }
.sck .sck-input {
  display: block; width: 100%; min-width: 0; height: 39px; padding: 9px 12px;
  color: var(--sck-ink); background: var(--sck-paper); border: 1px solid var(--sck-edge); border-radius: 8px;
  font: 14px/19px var(--sck-mono); resize: none; outline: none; box-shadow: inset 0 1px 2px rgb(24 64 48 / 2%);
}
.sck .sck-input::placeholder { color: var(--sck-faint); opacity: 1; }
.sck .sck-input:focus { border-color: var(--sck-active); box-shadow: 0 0 0 3px rgb(0 176 122 / 13%); }
.sck .sck-input[aria-invalid='true'] { border-color: var(--sck-red); }
.sck-hero .sck-input { height: 45px; padding: 10px 14px; border-radius: 9px; font-size: 16px; }
.sck-tag { position: relative; }
.sck-tag .sck-input { padding-left: 44px; font-size: 19px; font-weight: 600; }
.sck-tag .sck-icon { position: absolute; top: 50%; transform: translateY(-50%); left: 15px; color: var(--sck-green); pointer-events: none; }
.sck .sck-error { color: var(--sck-red); font-size: 13px; }
.sck-hero .sck-error { display: block; margin-top: 9px; }
.sck-panel { margin-top: 23px; animation: sck-in .18s ease-out; }
@keyframes sck-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
.sck-heading { gap: 14px; min-height: 26px; }
.sck h2 {
  margin-right: auto; font-size: 17px; line-height: 1.4; font-weight: 650;
  display: flex; align-items: center; gap: 9px;
}
.sck h2 .sck-icon { color: var(--sck-active); height: 21px; width: 21px; }
.sck-hint { font-size: 13px; color: var(--sck-muted); }
.sck-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 13px; gap: 13px; }
.sck .sck-tile {
  padding: 16px 18px; text-align: left; display: flex; flex-direction: column; gap: 10px; border-radius: 12px;
}
.sck .sck-tile:not(:disabled):hover {
  transform: translateY(-2px); border-color: var(--sck-active); box-shadow: 0 5px 16px rgb(25 139 103 / 9%);
}
.sck-tile-label { width: 100%; gap: 8px; font-size: 13px; font-weight: 550; color: var(--sck-label); }
.sck-tile-label .sck-code { font-weight: 400; color: var(--sck-muted); font-size: 12px; }
.sck-tile-label .sck-icon { margin-left: auto; color: var(--sck-faint); }
.sck-tile:hover .sck-icon { color: var(--sck-green); }
.sck-tile-value { font: 600 21px/1.35 var(--sck-mono); letter-spacing: -.5px; overflow-wrap: anywhere; }
.sck-tools, .sck-log { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 5fr); gap: 18px; }
.sck-tools { margin-top: 22px; }
.sck-tool { display: flex; flex-direction: column; padding: 20px 22px; gap: 16px; }
.sck-compare-fields, .sck-range-fields { display: grid; align-items: end; grid-template-columns: 1fr auto 1fr; gap: 10px; }
.sck .sck-swap { width: 37px; min-height: 39px; padding: 6px; box-shadow: none; color: var(--sck-muted); }
.sck-range-fields { grid-template-columns: minmax(125px, 2fr) minmax(0, 3fr); gap: 14px; }
.sck-comparison, .sck-suggestion {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 14px;
  min-height: 39px; padding: 9px 10px; border-radius: 8px; background: var(--sck-soft); color: var(--sck-green);
  font-size: 13px; overflow-wrap: anywhere;
}
.sck-comparison .sck-code, .sck-suggestion .sck-code { font-size: 15px; font-weight: 600; }
.sck-results { flex-wrap: wrap; gap: 8px; min-height: 39px; }
.sck-range .sck-heading { flex-wrap: wrap; gap: 8px 12px; }
.sck-range .sck-tally { color: var(--sck-muted); background: none; padding: 0; }
.sck-highest {
  border-radius: 6px; padding: 4px 9px; background: #007958; color: white;
  font-size: 12px; font-weight: 600; overflow-wrap: anywhere;
}
.sck-tally:empty, .sck-highest:empty { display: none; }
.sck-chip { font: 500 13px/1.45 var(--sck-mono); padding: 5px 9px; overflow-wrap: anywhere; max-width: 100%; }
.sck-chip .sck-icon { width: 15px; height: 15px; stroke-width: 2.4; }
.sck-badge[data-invalid='true'], .sck-miss { background: var(--sck-warn); color: var(--sck-red); }
.sck-log { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sck-log .sck-heading { min-height: 35px; flex-wrap: wrap; }
.sck .sck-link { padding: 3px 0; color: var(--sck-green); }
.sck .sck-link:hover { text-decoration: underline; }
.sck-composer {
  display: grid; grid-column: 1 / -1; align-items: center; gap: 12px; padding: 16px 22px;
  grid-template-columns: auto minmax(112px, .8fr) minmax(130px, 1fr) auto minmax(0, 2.4fr) auto;
}
.sck-composer h2 { font-size: 15px; }
.sck-composer .sck-btn { min-height: 39px; color: var(--sck-green); border-color: var(--sck-rim); background: var(--sck-soft); }
.sck-breaking { display: flex; align-items: center; gap: 6px; color: var(--sck-label); font-size: 13px; cursor: pointer; }
.sck .sck-checkbox { width: 16px; height: 16px; accent-color: var(--sck-active); cursor: pointer; }
.sck-composer .sck-error { grid-column: 1 / -1; }
.sck-composer .sck-error:empty { display: none; }
.sck-log textarea.sck-input, .sck-markdown { font: 14px/1.85 var(--sck-mono); padding: 16px; }
.sck-log textarea.sck-input { height: 280px; resize: vertical; flex: 1 0 auto; min-height: 160px; }
.sck-actions { gap: 12px; justify-content: space-between; flex-wrap: wrap; }
.sck .sck-primary { background: #008260; color: white; padding: 9px 17px; border-color: #008260; }
.sck .sck-primary:not(:disabled):hover { background: #006f50; color: white; }
.sck-log .sck-markdown {
  background: var(--sck-bg); color: var(--sck-ink); border-radius: 9px; flex: 1 1 auto;
  height: 280px; white-space: pre-wrap; overflow-wrap: anywhere; overflow: auto; user-select: text;
}
.sck:has(.sck-btn:disabled) .sck-markdown { color: var(--sck-muted); }
.sck-toast {
  position: fixed; inset: auto 50% 24px auto; z-index: 20; max-width: 90%; transform: translateX(50%);
  background: var(--sck-ink); color: var(--sck-paper); padding: 10px 18px; border-radius: 10px;
  box-shadow: 0 4px 18px rgb(0 0 0 / 15%); overflow-wrap: anywhere; pointer-events: none;
}
@container (max-width: 880px) {
  .sck-tools, .sck-log { grid-template-columns: 1fr; }
  .sck-composer { grid-template-columns: auto 116px 1fr auto; padding: 16px; }
  .sck-composer [name='commit-summary'] { grid-column: 1 / -2; }
  .sck-tiles { gap: 10px; }
  .sck .sck-tile { padding: 14px; }
  .sck-tile-label { gap: 5px; }
  .sck-tile-value { font-size: 18px; }
  .sck-hero-fields { width: 67%; }
  .sck-art { right: -6%; }
}
@container (max-width: 720px) {
  .sck-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sck-hero-fields { width: 100%; grid-template-columns: minmax(0, 1fr) minmax(140px, .7fr); gap: 12px; }
  .sck-hero { padding: 18px; }
  .sck-art { display: none; }
  .sck-guide { grid-template-columns: 1fr; gap: 12px; }
  .sck-tool { padding: 18px; }
}
@container (max-width: 560px) {
  .sck-range .sck-heading { gap: 7px; }
  .sck-highest { order: 1; }
  .sck-composer { grid-template-columns: minmax(0, 1fr) 118px; gap: 10px; padding: 14px; }
  .sck-breaking { grid-row: 1; grid-column: 2; justify-self: end; }
}
@container (max-width: 460px) {
  .sck-header { gap: 8px; }
  .sck-mark { width: 32px; height: 32px; font-size: 16px; border-radius: 9px; }
  .sck h1 { font-size: 18px; }
  .sck h2 { font-size: 16px; gap: 6px; }
  .sck-tabs { gap: 18px; margin: 9px 0 16px; }
  .sck .sck-tab { font-size: 14px; }
  .sck .sck-btn { padding: 6px 9px; font-size: 12px; }
  .sck-hero, .sck-tool { padding: 14px; }
  .sck-hero-fields { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
  .sck-hero .sck-input { padding: 9px 10px; font-size: 15px; }
  .sck-tag .sck-icon { display: none; }
  .sck-tile-label { align-items: flex-start; flex-direction: column; gap: 2px; position: relative; }
  .sck-tile-label .sck-icon { position: absolute; right: 0; top: 1px; }
  .sck .sck-tile { padding: 12px; gap: 7px; }
  .sck-tile-value { font-size: 17px; }
  .sck-range-fields { grid-template-columns: 1fr; }
  .sck-hint { font-size: 12px; }
  .sck-line { gap: 5px; }
}
@container (max-width: 345px) {
  .sck-hero-fields { grid-template-columns: 1fr; }
  .sck-header .sck-icon, .sck-preview .sck-hint { display: none; }
  .sck-mark .sck-icon { display: block; }
  .sck-compare-fields { gap: 5px; }
}
@media (prefers-reduced-motion: reduce) {
  .sck *, .sck *::before, .sck *::after { transition: none !important; animation: none !important; }
  .sck button:not(:disabled):is(:hover, :active) { transform: none !important; }
}
`;

export function injectSemverStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const element = doc.createElement('style');
    element.setAttribute('data-semver-changelog-kit', '');
    element.textContent = css;
    doc.head.appendChild(element);
    sheet = { element, refs: 0 };
    sheets.set(doc, sheet);
  }
  sheet.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.refs === 0) {
      sheet.element.remove();
      sheets.delete(doc);
    }
  };
}
