const sheets = new WeakMap();

const dark = `
  color-scheme: dark;
  --page: #0e1314; --panel: #171d1e; --well: #101617; --track: #242c2d;
  --ink: #f0f6f4; --secondary: #a4b4b1; --line: #2c3736; --control: #394744;
  --jade: #57dfb6; --primary: #49d9aa; --on-primary: #072b20; --alert: #ff998d;
  --audit-pass: #57dfb6; --shadow: 0 2px 4px #0002;
`;

const css = `
.cse-app {
  container-type: inline-size;
  color-scheme: light;
  --page: #f4f8f7; --panel: #fff; --well: #fff; --track: #eff3f2;
  --ink: #172b27; --secondary: #647671; --line: #dfe9e5; --control: #cedbd6;
  --jade: #008663; --primary: #00845f; --on-primary: white; --alert: #bf3828;
  --audit-pass: #046e55; --shadow: 0 2px 4px #123b2c04, 0 5px 16px #123b2c03;
  --mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  width: 100%; min-width: 0; min-height: 100%;
  background: var(--page); color: var(--ink);
  font: 14px/1.5 system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left; letter-spacing: normal; -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  .cse-app:not([data-theme="light"] *, [data-theme="jade"] *, .theme-light *) { ${dark} }
}
:is([data-theme="dark"], [data-theme="obsidian"], .theme-dark, .dark) .cse-app { ${dark} }
.cse-app, .cse-app *, .cse-app *::before, .cse-app *::after { box-sizing: border-box; }
.cse-app :is(h2, h3, h4, pre) { margin: 0; padding: 0; }
.cse-app :is(button, input) {
  margin: 0; padding: 0; border: 0; min-width: 0; background: none; color: inherit;
  font: inherit; letter-spacing: inherit; text-transform: none;
}
.cse-app button {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  cursor: pointer; white-space: nowrap; transition: transform .16s ease;
}
.cse-app button:active { transform: scale(.97); }
.cse-app :is(button, pre):focus-visible { outline: 3px solid var(--jade); outline-offset: 3px; z-index: 1; }
.cse-app svg {
  display: block; flex: none; width: 17px; height: 17px; fill: none; stroke: currentColor;
  stroke-width: 1.85; stroke-linecap: round; stroke-linejoin: round;
}
.cse-workspace {
  --space: 24px; --gap: 20px;
  max-width: 1280px; margin: auto; padding: 28px 32px 32px;
}
.cse-header, .cse-row, .cse-heading, .cse-hint, .cse-input, .cse-presets, .cse-mode-title {
  display: flex; align-items: center;
}
.cse-header { gap: 13px; margin-bottom: 23px; }
.cse-logo {
  display: grid; place-items: center; width: 42px; height: 42px; border-radius: 12px;
  color: white; background: linear-gradient(140deg, #12b889, #007959);
  box-shadow: inset 0 1px 0 #ffffff42, 0 3px 7px #00835f20;
}
.cse-logo svg { width: 26px; height: 26px; }
.cse-title { color: var(--ink); font: 700 23px/1.3 system-ui, sans-serif; letter-spacing: .015em; }
.cse-subtitle {
  color: var(--secondary); font-size: 14px; line-height: 18px;
  margin-left: 3px; padding-left: 16px; border-left: 1px solid var(--control);
}
.cse-actions { display: flex; gap: 8px; }
.cse-app :is(.cse-reset, .cse-copy, .cse-download) {
  font-size: 13px; line-height: 1; font-weight: 600; padding: 0 15px; height: 36px; border-radius: 9px;
}
.cse-app .cse-reset { margin-left: auto; }
.cse-app :is(.cse-reset, .cse-download) {
  color: var(--secondary); border: 1px solid var(--line);
  background: var(--panel); box-shadow: var(--shadow);
}
.cse-app :is(.cse-reset, .cse-download):hover { color: var(--jade); border-color: currentColor; }
.cse-app .cse-copy { background: var(--primary); color: var(--on-primary); }
.cse-app .cse-copy:hover { background: color-mix(in srgb, var(--primary), var(--ink) 13%); }
.cse-panel {
  display: flex; flex-direction: column; min-width: 0; padding: var(--space);
  background: var(--panel); border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow);
}
.cse-controls {
  display: grid; grid-template-columns: .9fr 1fr minmax(256px, 1.2fr) 1.15fr;
  gap: clamp(20px, 3cqi, 44px); align-items: start;
  padding-bottom: 22px; margin-bottom: 19px; border-bottom: 1px solid var(--line);
}
.cse-field { min-width: 0; }
.cse-label { display: block; margin-bottom: 9px; font-size: 13px; font-weight: 600; }
.cse-input {
  gap: 10px; height: 42px; padding: 0 12px; border-radius: 9px;
  background: var(--well); border: 1px solid var(--control);
}
.cse-input:focus-within { border-color: var(--jade); box-shadow: 0 0 0 3px color-mix(in srgb, var(--jade) 13%, transparent); }
.cse-input:has([aria-invalid="true"]) { border-color: var(--alert); }
.cse-input .cse-text { flex: 1; width: 100%; outline: none; font: 500 15px/1.3 var(--mono); }
.cse-prefix { color: var(--secondary); font: 15px var(--mono); }
.cse-error:not(:empty) { display: block; font-size: 12px; color: var(--alert); padding-top: 5px; }
.cse-picker {
  display: grid; place-items: center; position: relative; flex: none;
  width: 28px; height: 28px; border-radius: 6px; margin-left: -5px; box-shadow: inset 0 0 0 1px #112d2414;
}
.cse-picker svg { width: 15px; height: 15px; }
.cse-picker .cse-color { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.cse-presets { justify-content: space-between; gap: 8px; height: 42px; padding: 0 4px; max-width: 300px; }
.cse-app .cse-preset {
  width: 26px; aspect-ratio: 1; border-radius: 50%; background: var(--chip); color: white;
  box-shadow: inset 0 0 0 1px #112d2412;
}
.cse-preset[aria-pressed="true"] { outline: 2px solid var(--chip); outline-offset: 2px; }
.cse-preset svg { width: 16px; height: 16px; stroke-width: 3; }
.cse-preset[aria-pressed="false"] svg { opacity: 0; }
.cse-curve { display: flex; padding: 4px; background: var(--track); border-radius: 10px; height: 42px; }
.cse-curve .cse-option { flex: 1; font-size: 13px; color: var(--secondary); border-radius: 7px; }
.cse-curve .cse-option:hover { color: var(--ink); }
.cse-curve .cse-option[aria-pressed="true"] {
  color: var(--jade); background: var(--panel); font-weight: 650; box-shadow: 0 1px 4px #061f191c;
}
.cse-row { justify-content: space-between; min-height: 28px; margin-bottom: 15px; }
.cse-heading { font: 650 17px/1.45 system-ui, sans-serif; gap: 9px; color: var(--ink); }
.cse-heading svg { width: 20px; height: 20px; color: var(--jade); }
.cse-hint { gap: 6px; font-size: 12px; color: var(--secondary); }
.cse-hint svg { width: 14px; height: 14px; }
.cse-scale { display: flex; gap: 5px; flex-wrap: wrap; }
.cse-app .cse-swatch {
  position: relative; flex: 1 1 0; flex-direction: column; align-items: flex-start; justify-content: space-between;
  height: clamp(108px, 10cqi, 134px); padding: 13px clamp(8px, .94cqi, 15px); border-radius: 10px;
  box-shadow: inset 0 0 0 1px #13261c0a; font: 600 15px/1.35 var(--mono);
}
.cse-swatch[data-step="500"]::after {
  content: ''; position: absolute; top: 17px; right: 12px; width: 10px; height: 10px;
  border: 1.5px solid currentColor; border-radius: 50%; background: currentColor; background-clip: content-box; padding: 2px;
}
.cse-hex { font-size: clamp(11px, 1cqi, 13px); font-weight: 500; }
.cse-swatch svg { opacity: 0; align-self: center; transition: opacity .16s; }
.cse-swatch:is(:hover, :focus-visible) svg { opacity: 1; }
@media (hover: hover) {
  .cse-app .cse-preset:hover { transform: translateY(-2px); }
  .cse-app .cse-swatch:hover { transform: translateY(-4px); box-shadow: inset 0 0 0 1px #13261c0a, 0 5px 10px #0f241916; }
}
.cse-output { display: grid; grid-template-columns: 1.1fr 1fr; gap: var(--gap); margin-top: var(--gap); }
.cse-output .cse-row { min-height: 36px; }
.cse-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.cse-mode {
  padding: 0 10px 10px; border-radius: 12px; background: var(--surface); color: var(--text);
  border: 1px solid var(--border); overflow: hidden;
}
.cse-app .cse-mode-title {
  gap: 8px; height: 50px; padding: 0 16px; margin: 0 -10px 10px;
  font-size: 14px; font-weight: 650; background: var(--surfaceAlt); border-bottom: 1px solid var(--border);
}
.cse-badge {
  margin-left: auto; font: 600 13px/24px system-ui, sans-serif; text-align: center;
  width: 33px; border-radius: 6px; background: var(--accent);
}
.cse-app .cse-token {
  width: 100%; height: 31px; justify-content: flex-start; gap: 9px; border-radius: 6px;
  padding: 0 6px; font: 12.5px/1.4 var(--mono);
}
.cse-app .cse-token:hover { background: var(--accentSoft); }
.cse-dot { height: 15px; width: 15px; border-radius: 4px; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 20%, transparent); }
.cse-token-value { margin-left: auto; color: var(--textMuted); font-size: 12px; }
.cse-audit { width: 100%; margin-top: 16px; table-layout: fixed; border-collapse: collapse; }
.cse-audit caption {
  border-top: 1px solid var(--line); padding: 13px 0 6px; text-align: left;
  color: var(--ink); font-size: 13px; font-weight: 600;
}
.cse-audit-summary { float: right; font-size: 12px; color: var(--audit-pass); }
.cse-audit th, .cse-audit td { padding: 3px 1px; text-align: center; }
.cse-audit th { font-size: 12px; font-weight: 500; color: var(--secondary); }
.cse-audit th:first-child { width: 38px; text-align: left; }
.cse-score {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-width: min(92px, 100%);
  padding: 4px; border-radius: 6px; background: color-mix(in srgb, currentColor 8%, var(--panel));
  color: var(--audit-pass); font: 600 11px/1.35 var(--mono); white-space: nowrap;
}
.cse-score strong { font: 650 11px/1.35 system-ui, sans-serif; }
.cse-audit [data-pass="false"] { color: var(--alert); }
.cse-editor {
  display: flex; flex-direction: column; flex: 1; min-height: 320px; border-radius: 12px; overflow: hidden;
  background: #111c20; color: #daebe8; border: 1px solid #ffffff0d;
}
.cse-format { display: flex; flex: none; gap: 24px; height: 50px; padding: 0 20px; background: #1b292d; border-bottom: 1px solid #314043; }
.cse-format .cse-option {
  font: 550 13px/1 system-ui, sans-serif; color: #afbfbe; height: 50px;
  border-bottom: 2px solid transparent; padding: 2px 4px 0;
}
.cse-format .cse-option:hover { color: white; }
.cse-format .cse-option[aria-pressed="true"] { color: #6de7bc; border-color: currentColor; }
.cse-format .cse-option:focus-visible, .cse-app .cse-pre:focus-visible { outline-color: #6de7bc; outline-offset: -4px; }
.cse-app .cse-pre {
  height: 0; flex: 1; padding: 11px 18px 14px; overflow: auto; scrollbar-width: thin; scrollbar-color: #526467 transparent;
  counter-reset: line; color: #ade4dd; background: transparent; white-space: pre;
}
.cse-pre, .cse-code { font: 13px/22px var(--mono); }
.cse-code { background: transparent; padding: 0; color: inherit; }
.cse-line::before {
  counter-increment: line; content: counter(line); display: inline-block; width: 3ch; text-align: right;
  margin-right: 19px; color: #718685; font-size: 12px; user-select: none;
}
.cse-literal { color: #f6d6a4; }
.cse-literal::before {
  content: ''; display: inline-block; width: .82em; height: .82em; margin-right: 6px; border-radius: 3px;
  background: var(--sample); box-shadow: inset 0 0 0 1px #ffffff36; vertical-align: -1px;
}
.cse-notice {
  position: fixed; z-index: 10; bottom: 24px; left: 50%; max-width: 94%; pointer-events: none;
  font-size: 13px; padding: 10px 18px; background: var(--ink); color: var(--panel);
  border-radius: 10px; box-shadow: 0 6px 22px #0002; opacity: 0; transform: translate(-50%, 6px);
  transition: opacity .15s, transform .15s;
}
.cse-notice[data-visible="true"] { opacity: 1; transform: translate(-50%, 0); }
@container (max-width: 1120px) {
  .cse-workspace { --space: 18px; --gap: 16px; padding: 22px; }
  .cse-controls { gap: 20px; }
  .cse-modes { gap: 10px; }
  .cse-app .cse-token { gap: 7px; font-size: 12px; }
}
@container (max-width: 959px) {
  .cse-output { grid-template-columns: minmax(0, 1fr); }
  .cse-controls { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 28px; }
  .cse-modes { gap: 14px; }
  .cse-app .cse-token { gap: 9px; font-size: 13px; }
}
@container (max-width: 839px) {
  .cse-app .cse-swatch { flex-basis: 15%; height: 92px; padding: 10px; }
  .cse-swatch[data-step="500"]::after { top: 14px; }
  .cse-hex { font-size: 12px; }
}
@container (max-width: 620px) {
  .cse-workspace { --space: 14px; --gap: 12px; padding: 16px 12px; }
  .cse-header { margin-bottom: 16px; gap: 10px; }
  .cse-logo { width: 36px; height: 36px; border-radius: 10px; }
  .cse-title { font-size: 19px; }
  .cse-subtitle { display: none; }
  .cse-controls { gap: 15px 12px; padding-bottom: 16px; margin-bottom: 13px; }
  .cse-presets { gap: 5px; }
  .cse-heading { font-size: 15px; gap: 6px; }
  .cse-hint { font-size: 11px; }
  .cse-row { margin-bottom: 11px; }
  .cse-app .cse-swatch { flex-basis: 22%; height: 88px; }
  .cse-app .cse-token { font-size: 12px; }
  .cse-format { gap: 0; justify-content: space-between; padding: 0 12px; }
  .cse-app .cse-pre { padding: 10px 8px; }
  .cse-line::before { margin-right: 10px; }
  .cse-code { font-size: 12px; }
}
@container (max-width: 510px) {
  .cse-app .cse-download { width: 36px; padding: 0; }
  .cse-download span { display: none; }
  .cse-audit th:first-child { width: 30px; }
  .cse-audit th { font-size: 11px; }
  .cse-score { flex-direction: column; gap: 1px; padding-inline: 0; }
  .cse-field:nth-child(n+3) { grid-column: 1 / -1; display: flex; gap: 12px; align-items: center; }
  .cse-field:nth-child(n+3) .cse-label { margin: 0; }
  .cse-curve, .cse-presets { flex: 1; }
  .cse-presets { height: 32px; max-width: 258px; }
  .cse-modes { grid-template-columns: minmax(0, 1fr); }
  .cse-app .cse-swatch { flex-basis: 30%; }
  .cse-input { gap: 6px; padding-right: 8px; }
  .cse-input .cse-text { font-size: 13px; }
}
@container (max-width: 360px) {
  .cse-controls { grid-template-columns: minmax(0, 1fr); }
  .cse-field:nth-child(n+3) { display: block; }
  .cse-field:nth-child(n+3) .cse-label { margin-bottom: 8px; }
  .cse-hint svg, .cse-header .cse-logo { display: none; }
  .cse-app .cse-swatch { padding-inline: 6px; }
  .cse-hex { font-size: 11px; }
}
@media (prefers-reduced-motion: reduce) {
  .cse-app *, .cse-app *::before, .cse-app *::after { transition: none !important; }
  .cse-app button:is(:hover, :active) { transform: none !important; }
}
`;

export function injectTokensStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = doc.createElement('style');
    style.setAttribute('data-color-scheme-exporter', '');
    style.textContent = css;
    doc.head.appendChild(style);
    sheet = { style, count: 0 };
    sheets.set(doc, sheet);
  }
  sheet.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.count === 0) {
      sheet.style.parentNode?.removeChild(sheet.style);
      sheets.delete(doc);
    }
  };
}
