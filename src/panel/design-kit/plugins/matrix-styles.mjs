const sheets = new WeakMap();

export function injectMatrixStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-matrix-calc-lite', '');
    style.textContent = styles;
    doc.head.appendChild(style);
    entry = { style, count: 0 };
    sheets.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.style.remove();
      sheets.delete(doc);
    }
  };
}

const obsidian = `
  color-scheme: dark;
  --page: #101413;
  --panel: #191e1d;
  --field: #111615;
  --segment: #242d2a;
  --line: #303a37;
  --field-line: #37433f;
  --ink: #edf5f2;
  --secondary: #b0bfba;
  --subtle: #97aba4;
  --bracket: #869d96;
  --accent: #5be4b8;
  --action: #007b5e;
  --action-hover: #008a69;
  --tint: #203c33;
  --shadow: 0 2px 5px #0002;
  --moon: none;
  --sun: block;
`;

const styles = `
.mcl {
  color-scheme: light;
  --page: #f4f7f6;
  --panel: #fff;
  --field: #f7f9f8;
  --segment: #e6ecea;
  --line: #dfe7e4;
  --field-line: #dce5e1;
  --ink: #162824;
  --secondary: #53635e;
  --subtle: #768882;
  --bracket: #59716a;
  --accent: #007b5c;
  --action: #008361;
  --action-hover: #006e52;
  --tint: #e0f5ed;
  --shadow: 0 2px 4px #10382805, 0 1px 2px #10382804;
  --moon: block;
  --sun: none;
  --mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --math: 'Times New Roman', 'Cambria Math', serif;
  --gutter: 32px;
  --gap: 20px;
  container: matrix-lite / inline-size;
  width: 100%;
  min-height: 100%;
  background: var(--page);
  color: var(--ink);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  .mcl:not([data-theme]):not([data-theme='light'] *) { ${obsidian} }
}
:is(.dark, [data-theme='dark'], [data-theme='obsidian']) .mcl:not([data-theme]), .mcl[data-theme='dark'] { ${obsidian} }
.mcl, .mcl *, .mcl *::before, .mcl *::after { box-sizing: border-box; }
.mcl [hidden], .mcl .mcl-badge:empty { display: none !important; }
.mcl :is(h1, h2, p, pre) { margin: 0; padding: 0; }
.mcl :is(button, input, select) { font: inherit; color: inherit; margin: 0; }
.mcl .mcl-button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  appearance: none; padding: 0 9px; height: 34px; white-space: nowrap;
  border: 0; border-radius: 7px; background: transparent; box-shadow: none;
  color: var(--secondary); font-weight: 500; line-height: 1; cursor: pointer;
  transition: transform 120ms ease, opacity 120ms ease;
}
.mcl .mcl-button:hover, .mcl .mcl-button[aria-expanded=true] { background: var(--tint); color: var(--accent); }
.mcl .mcl-button:active:not(:disabled) { transform: scale(.97); }
.mcl .mcl-button:disabled { opacity: .5; cursor: default; }
.mcl :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.mcl .mcl-icon { display: block; width: 17px; height: 17px; flex: none; }
.mcl .mcl-down { width: 14px; height: 14px; }
.mcl [aria-expanded=true] .mcl-down { transform: rotate(180deg); }
.mcl .mcl-divider { width: 1px; height: 17px; background: var(--field-line); margin: 0 10px; }
.mcl .mcl-wrap { width: min(1120px, 100% - 2 * var(--gutter)); margin-inline: auto; }
.mcl .mcl-header { border-bottom: 1px solid var(--line); background: var(--panel); }
.mcl .mcl-bar { display: flex; height: 72px; align-items: center; }
.mcl .mcl-mark {
  display: grid; place-items: center; width: 38px; height: 38px; margin-right: 12px; border-radius: 11px;
  background: linear-gradient(135deg, #10aa80, #007556); color: white;
  box-shadow: inset 0 1px 0 #ffffff30, 0 2px 4px #00836119;
}
.mcl .mcl-logo { width: 24px; height: 24px; }
.mcl h1 { color: var(--ink); font-size: 21px; font-weight: 700; letter-spacing: .02em; line-height: 1.2; }
.mcl .mcl-lite {
  color: var(--accent); background: var(--tint); border-radius: 5px; margin: 1px auto 0 10px;
  padding: 3px 7px; font: 700 11px/1.28 'Segoe UI', sans-serif; letter-spacing: .08em;
}
.mcl .mcl-bar .mcl-icon:not(.mcl-logo) { width: 19px; height: 19px; }
.mcl [data-action=theme] { width: 34px; padding: 0; margin-right: -5px; }
.mcl .mcl-moon { display: var(--moon); }
.mcl .mcl-sun { display: var(--sun); }
.mcl .mcl-main { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); padding: 28px 0 36px; }
.mcl .mcl-toolbar, .mcl .mcl-controls, .mcl .mcl-result-heading, .mcl .mcl-formats { display: flex; align-items: center; }
.mcl .mcl-toolbar > .mcl-grid { color: var(--accent); width: 18px; height: 18px; }
.mcl .mcl-size-label { font-weight: 600; font-size: 15px; margin: 0 16px 0 8px; }
.mcl .mcl-sizes { display: flex; padding: 4px; margin-right: auto; gap: 2px; background: var(--segment); border-radius: 10px; }
.mcl .mcl-sizes .mcl-button { width: 72px; height: 31px; font-size: 14px; font-weight: 600; }
.mcl .mcl-sizes [aria-pressed=true] { color: var(--accent); background: var(--panel); box-shadow: 0 1px 4px #15271d18; }
.mcl .mcl-toolbar [data-action=reset] { margin-right: -6px; }
.mcl .mcl-pair, .mcl .mcl-output { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.mcl .mcl-pair { gap: var(--gap); }
.mcl .mcl-card { background: var(--panel); border-radius: 16px; border: 1px solid var(--line); box-shadow: var(--shadow); }
.mcl .mcl-editor { display: flex; flex-direction: column; padding: 18px 24px 29px; }
.mcl h2 { font-size: 17px; font-weight: 650; color: inherit; line-height: 1.4; }
.mcl .mcl-badge {
  font: 500 12px/1.4 var(--mono); padding: 3px 7px 2px; background: var(--field);
  border-radius: 5px; color: var(--subtle); margin: 1px auto 0 10px; white-space: nowrap;
}
.mcl .mcl-controls { margin: 0 -8px 20px 0; }
.mcl .mcl-controls .mcl-menu { margin-left: auto; }
.mcl .mcl-controls .mcl-badge { margin-right: 0; }
.mcl .mcl-controls .mcl-button { font-size: 13px; gap: 6px; }
.mcl .mcl-controls [data-action=presets] { border: 1px solid var(--line); margin-right: 8px; padding: 0 10px; height: 30px; }
.mcl .mcl-menu { position: relative; }
.mcl .mcl-dropdown {
  position: absolute; z-index: 5; right: 0; top: calc(100% + 8px); border-radius: 12px;
  background: var(--panel); border: 1px solid var(--line); box-shadow: 0 8px 30px #132b2221;
  animation: mcl-appear 140ms ease-out;
}
.mcl .mcl-presets { padding: 5px; width: 190px; }
.mcl .mcl-presets .mcl-button { justify-content: space-between; width: 100%; height: 38px; color: var(--ink); }
.mcl .mcl-presets small { font: 12px var(--mono); color: var(--subtle); }
.mcl .mcl-help-panel { width: min(315px, 100cqi - 40px); padding: 18px; }
.mcl .mcl-help-panel p { font-size: 13px; line-height: 1.8; margin-top: 8px; color: var(--secondary); }
.mcl .mcl-brackets {
  display: grid; position: relative; text-align: center;
  grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
}
.mcl .mcl-brackets::before, .mcl .mcl-brackets::after {
  content: ''; position: absolute; inset-block: 0; width: 11px; pointer-events: none;
  border: 2px solid var(--bracket);
}
.mcl .mcl-brackets::before { left: 0; border-right: 0; border-radius: 3px 0 0 3px; }
.mcl .mcl-brackets::after { right: 0; border-left: 0; border-radius: 0 3px 3px 0; }
.mcl .mcl-editor .mcl-grid {
  width: min(100%, var(--cols) * 102px + 24px); align-self: center; gap: 10px;
  padding: 6px 18px; margin-block: auto;
}
.mcl .mcl-cell {
  appearance: none; min-width: 0; width: 100%; height: 44px; padding: 0 4px; text-align: center;
  border-radius: 8px; border: 1px solid var(--field-line); color: var(--ink); background: var(--field);
  font: 500 18px/1 var(--mono); font-variant-numeric: tabular-nums; box-shadow: none;
}
.mcl .mcl-cell::placeholder { color: var(--subtle); opacity: .6; }
.mcl .mcl-cell:hover { border-color: var(--bracket); }
.mcl .mcl-cell:focus { border-color: var(--accent); outline: 0; background: var(--panel); box-shadow: 0 0 0 3px var(--tint); }
.mcl .mcl-calculation { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.mcl .mcl-properties { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; font-size: 13px; }
.mcl .mcl-properties strong { margin-right: 3px; font-weight: 600; }
.mcl .mcl-property {
  padding: 3px 9px; border-radius: 6px; background: var(--segment); color: var(--secondary);
  font-size: 12px; font-variant-numeric: tabular-nums;
}
.mcl .mcl-property b { font: 600 13px var(--mono); color: var(--ink); }
.mcl .mcl-property:is([data-property=isSymmetric], [data-property=isSingular]) {
  background: var(--tint); color: var(--accent);
}
.mcl .mcl-operations { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); gap: 12px; }
.mcl .mcl-operations .mcl-button {
  background: var(--panel); border: 1px solid var(--field-line); border-radius: 11px;
  color: var(--ink); height: 52px; box-shadow: var(--shadow);
}
.mcl .mcl-operations .mcl-button:hover { border-color: var(--accent); color: var(--accent); }
.mcl .mcl-operations .mcl-button[aria-pressed=true] {
  color: #fff; background: var(--action); border-color: var(--action); box-shadow: 0 3px 7px #0076531a;
}
.mcl .mcl-math { font: 20px/1.15 var(--math); white-space: pre; }
.mcl .mcl-math i { font-style: italic; }
.mcl .mcl-output { overflow: hidden; }
.mcl .mcl-preview {
  position: relative; isolation: isolate; overflow: hidden; display: flex; flex-direction: column;
  padding: 23px 26px 25px; color: white;
  background: linear-gradient(115deg, #09463e, #065842 64%, #077459);
}
.mcl .mcl-preview::before {
  content: ''; position: absolute; inset: 0; z-index: -1; opacity: .055;
  background-image: linear-gradient(90deg, #ccfff1 1px, transparent 1px), linear-gradient(#ccfff1 1px, transparent 1px);
  background-size: 28px 28px;
}
.mcl .mcl-surface {
  position: absolute; right: -15%; bottom: -4%; width: 86%; z-index: -1; pointer-events: none;
  color: #75ffce; opacity: .5; mask-image: linear-gradient(110deg, transparent 18%, #0003 49%, #000 80%);
}
.mcl .mcl-preview .mcl-badge { background: #baffdf21; color: #bcf5df; }
.mcl .mcl-equation {
  display: flex; flex: 1; justify-content: safe center; align-items: center; gap: 20px;
  overflow: auto; min-height: 146px; padding: 12px 0; scrollbar-width: thin;
}
.mcl .mcl-equation .mcl-math, .mcl .mcl-equals { font: 28px/1 var(--math); }
.mcl .mcl-equals { color: #b5e5d8; }
.mcl .mcl-values {
  --bracket: #a2e2ce;
  flex: none; grid-template-columns: repeat(var(--cols), minmax(24px, max-content));
  gap: 12px 18px; padding: 9px 18px; font: 500 21px/1.2 var(--mono);
}
.mcl .mcl-values::before, .mcl .mcl-values::after { width: 9px; }
.mcl .mcl-scalar { font: 500 28px/1.4 var(--mono); }
.mcl .mcl-error { line-height: 1.8; }
.mcl .mcl-exporter { display: flex; flex-direction: column; gap: 15px; padding: 19px 23px 22px; }
.mcl .mcl-formats { gap: 24px; }
.mcl .mcl-formats [data-action=format] { padding: 0; font-weight: 600; position: relative; background: none; }
.mcl .mcl-formats [aria-pressed=true] { color: var(--accent); }
.mcl .mcl-formats [aria-pressed=true]::after {
  content: ''; position: absolute; bottom: -1px; left: 0; width: 100%; height: 2px; background: currentColor; border-radius: 2px;
}
.mcl .mcl-formats [data-action=copy] { margin-left: auto; padding: 0 15px; background: var(--action); color: white; border-radius: 8px; }
.mcl .mcl-formats [data-action=copy]:hover { background: var(--action-hover); }
.mcl .mcl-code-box {
  position: relative; display: flex; background: var(--field); border: 1px solid var(--line);
  border-radius: 10px; min-height: 145px; flex: 1;
}
.mcl .mcl-code {
  width: 100%; color: var(--ink); padding: 13px 17px; font: 14px/1.65 var(--mono); overflow: auto;
  tab-size: 5; white-space: pre; scrollbar-width: thin; cursor: text; user-select: text;
}
.mcl .mcl-token { color: var(--accent); }
.mcl .mcl-environment {
  position: absolute; top: 10px; right: 10px; border-radius: 6px; padding: 3px 5px;
  background: var(--panel); border: 1px solid var(--line); color: var(--secondary); font: 12px/1.3 var(--mono); cursor: pointer;
}
.mcl .mcl-notice {
  position: fixed; bottom: 22px; margin: 0 auto; inset-inline: 12px; z-index: 10; width: fit-content;
  max-width: calc(100% - 24px); display: flex; align-items: center; gap: 10px; padding: 11px 18px; border-radius: 10px;
  background: var(--ink); color: var(--panel); box-shadow: 0 5px 22px #10292124; animation: mcl-appear 150ms ease-out;
}
@keyframes mcl-appear { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) {
  .mcl .mcl-button, .mcl .mcl-notice, .mcl .mcl-dropdown { transition: none; animation: none; }
  .mcl .mcl-button:active:not(:disabled) { transform: none; }
}
@container matrix-lite (min-width: 1000px) {
  @media (min-height: 850px) {
    .mcl .mcl-main { padding-top: 36px; gap: 24px; }
    .mcl .mcl-editor { padding-block: 21px 34px; }
    .mcl .mcl-controls { margin-bottom: 25px; }
    .mcl .mcl-cell { height: 48px; }
    .mcl .mcl-exporter { padding: 23px 26px 26px; gap: 18px; }
  }
}
@container matrix-lite (min-width: 761px) {
  @media (max-height: 800px) {
    .mcl .mcl-bar { height: 64px; }
    .mcl .mcl-main { padding-block: 20px; gap: 16px; }
    .mcl .mcl-editor { padding-block: 15px 23px; }
    .mcl .mcl-controls { margin-bottom: 16px; }
  }
  @media (max-height: 740px) {
    .mcl .mcl-cell { height: 40px; }
    .mcl .mcl-operations .mcl-button { height: 46px; }
    .mcl .mcl-exporter { padding-block: 16px; gap: 11px; }
  }
}
@container matrix-lite (max-width: 900px) {
  .mcl .mcl-wrap { --gutter: 20px; --gap: 14px; }
  .mcl .mcl-editor { padding: 16px 18px 24px; }
  .mcl .mcl-operations { gap: 8px; }
  .mcl .mcl-operations .mcl-math { font-size: 18px; }
  .mcl .mcl-preview, .mcl .mcl-exporter { padding: 18px; }
  .mcl .mcl-formats { gap: 16px; }
  .mcl .mcl-equation { gap: 12px; }
  .mcl .mcl-values { column-gap: 10px; padding-inline: 12px; }
}
@container matrix-lite (max-width: 760px) {
  .mcl .mcl-controls [data-action=paste] span, .mcl .mcl-controls [data-action=clear] span { display: none; }
  .mcl .mcl-controls [data-action=presets] { margin-right: 3px; }
  .mcl .mcl-output { grid-template-columns: minmax(0, 1fr); }
  .mcl .mcl-surface { width: min(430px, 85%); right: -10%; }
  .mcl .mcl-operations .mcl-button { height: 46px; padding: 0; }
}
@container matrix-lite (max-width: 640px) {
  .mcl .mcl-wrap { --gutter: 14px; --gap: 13px; }
  .mcl .mcl-bar { height: 60px; }
  .mcl h1 { font-size: 18px; }
  .mcl .mcl-mark { width: 34px; height: 34px; margin-right: 9px; }
  .mcl .mcl-divider { margin: 0 5px; }
  .mcl [data-action=help] span, .mcl .mcl-toolbar > .mcl-grid, .mcl .mcl-size-label { display: none; }
  .mcl .mcl-help-panel { right: -33px; }
  .mcl .mcl-main { padding: 17px 0; }
  .mcl .mcl-sizes .mcl-button { width: 57px; font-size: 13px; }
  .mcl .mcl-toolbar > .mcl-button { gap: 5px; padding: 0 6px; font-size: 13px; }
  .mcl .mcl-pair { grid-template-columns: minmax(0, 1fr); }
  .mcl .mcl-editor { padding: 11px 16px 17px; }
  .mcl .mcl-controls { margin-bottom: 10px; }
  .mcl h2 { font-size: 16px; }
  .mcl .mcl-editor .mcl-grid { gap: 7px; padding: 4px 14px; }
  .mcl .mcl-cell { font-size: 16px; height: 37px; }
  .mcl .mcl-properties { gap: 5px; }
  .mcl .mcl-property { padding-inline: 7px; }
  .mcl .mcl-operations { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .mcl .mcl-operations .mcl-button { height: 41px; }
  .mcl .mcl-equation .mcl-math, .mcl .mcl-equals { font-size: 23px; }
  .mcl .mcl-values { font-size: 18px; }
  .mcl .mcl-equation { min-height: 120px; }
  .mcl .mcl-code { font-size: 13px; padding-inline: 11px; }
  .mcl .mcl-code-box { min-height: 135px; }
}
@container matrix-lite (min-width: 370px) and (max-width: 640px) {
  .mcl .mcl-controls [data-action=paste] span, .mcl .mcl-controls [data-action=clear] span { display: inline; }
  .mcl .mcl-controls .mcl-badge { display: none; }
}
@container matrix-lite (max-width: 400px) {
  .mcl .mcl-sizes .mcl-button { width: 50px; }
  .mcl .mcl-toolbar [data-action=reset] span { display: none; }
  .mcl .mcl-formats { gap: 12px; }
  .mcl .mcl-formats .mcl-button { font-size: 13px; }
  .mcl .mcl-formats [data-action=copy] { padding: 0 10px; }
  .mcl .mcl-exporter, .mcl .mcl-preview { padding: 14px; }
  .mcl .mcl-presets { left: -90px; right: auto; }
}
`;
