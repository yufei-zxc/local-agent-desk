const sheets = new WeakMap();

const css = `
.ssc-app {
  --bg: #f4f7f8;
  --paper: #fff;
  --subtle: #f7f9fa;
  --ink: #192932;
  --body: #435462;
  --muted: #72818e;
  --soft: #98a5ae;
  --border: #e2e9eb;
  --field: #dce4e7;
  --accent: #09866c;
  --solid: #089779;
  --strong: #067a62;
  --tint: #e6f7f1;
  --selected: #bce9dc;
  --warning: #ae651c;
  --shadow: 0 2px 4px #20373e04, 0 5px 14px #20373e03;
  --gap: 20px;
  --radius: 16px;
  container: sparkline / inline-size;
  width: 100%; min-width: 0; min-height: 100%;
  color-scheme: light;
  background: var(--bg); color: var(--ink);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
}
.ssc-app[data-theme=dark] {
  color-scheme: dark;
  --bg: #101619; --paper: #192328; --subtle: #141e22;
  --ink: #edf5f6; --body: #c4d1d7; --muted: #9baeb8; --soft: #84969f;
  --border: #2b3a41; --field: #38494f;
  --accent: #61d8bc; --tint: #163c36; --selected: #226353;
  --warning: #f4bb72; --shadow: 0 2px 8px #0001;
}
.ssc-app, .ssc-app *, .ssc-app *::before, .ssc-app *::after { box-sizing: border-box; }
.ssc-app :is(h1,h2,dl,dd,dt,pre,p) { margin: 0; }
.ssc-app :is(button,select,input,textarea) {
  margin: 0; padding: 0; border: 0; border-radius: 0; background: none;
  color: inherit; font: inherit; min-width: 0; box-shadow: none;
}
.ssc-app button, .ssc-app select { cursor: pointer; }
.ssc-app button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  font-weight: 500; line-height: 1.4; white-space: nowrap;
  transition: transform 140ms ease, opacity 140ms ease;
}
.ssc-app button:not(:disabled):active { transform: scale(.97); }
.ssc-app button:disabled { cursor: default; opacity: .48; }
.ssc-app :is(button,select,input):focus-visible { outline: 2px solid var(--solid); outline-offset: 3px; }
.ssc-app [hidden] { display: none; }
.ssc-icon { flex: none; display: block; }
.ssc-header { background: var(--paper); border-bottom: 1px solid var(--border); }
.ssc-header-body, .ssc-main { width: min(1224px, 100% - 64px); margin-inline: auto; }
.ssc-header-body { height: 74px; display: flex; align-items: center; }
.ssc-logo {
  width: 39px; height: 39px; display: grid; place-items: center; border-radius: 12px; color: white;
  background: linear-gradient(145deg, #17b998, #04846b); box-shadow: 0 3px 7px #0089661f;
}
.ssc-app .ssc-brand { margin-left: 12px; font-size: 23px; line-height: 1.2; font-weight: 700; letter-spacing: -.7px; }
.ssc-subtitle { color: var(--body); font-size: 15px; font-weight: 500; display: flex; align-items: center; }
.ssc-subtitle::before, .ssc-privacy::after {
  content: ''; width: 1px; height: 19px; background: var(--field); margin: 0 17px;
}
.ssc-privacy { display: flex; align-items: center; gap: 6px; color: var(--muted); margin-left: auto; font-size: 13px; }
.ssc-privacy .ssc-icon { color: var(--accent); }
.ssc-privacy::after { margin: 0 12px 0 14px; }
.ssc-app .ssc-icon-btn { width: 34px; height: 34px; flex: none; border-radius: 9px; color: var(--body); }
.ssc-app .ssc-icon-btn:hover { color: var(--ink); background: var(--subtle); }
.ssc-main { padding: 28px 0 36px; }
.ssc-toolbar, .ssc-editor, .ssc-preview, .ssc-summary {
  min-width: 0; border: 1px solid var(--border); border-radius: var(--radius);
  background: var(--paper); box-shadow: var(--shadow);
}
.ssc-toolbar {
  display: grid; grid-template-columns: 1.6fr 1fr 1fr; align-items: center; padding: 16px 22px;
  margin-bottom: var(--gap);
}
.ssc-types, .ssc-palettes, .ssc-samples, .ssc-select-wrap { display: flex; align-items: center; min-width: 0; }
.ssc-types { gap: 6px; padding-right: 2.6cqi; }
.ssc-app .ssc-type { color: var(--body); flex: 1; height: 42px; border: 1px solid transparent; border-radius: 10px; gap: 8px; }
.ssc-type:hover { background: var(--subtle); }
.ssc-app .ssc-type[aria-pressed=true] { color: var(--accent); border-color: var(--selected); background: var(--tint); font-weight: 600; }
.ssc-palettes { justify-content: center; gap: 13px; height: 30px; border-inline: 1px solid var(--border); }
.ssc-caption { font-size: 13px; color: var(--body); white-space: nowrap; font-weight: 500; }
.ssc-palettes .ssc-caption { margin-right: 4px; }
.ssc-app .ssc-swatch {
  border: 2px solid transparent; background: var(--swatch) content-box; width: 32px; height: 32px;
  padding: 2px; color: white; border-radius: 50%;
}
.ssc-app .ssc-swatch:hover { transform: translateY(-2px); }
.ssc-swatch .ssc-icon { opacity: 0; }
.ssc-app .ssc-swatch[aria-pressed=true] { border-color: var(--swatch); }
.ssc-swatch[aria-pressed=true] .ssc-icon { opacity: 1; }
.ssc-samples { justify-content: flex-end; gap: 16px; }
.ssc-select-wrap { position: relative; width: min(208px, 70%); }
.ssc-select-wrap .ssc-icon { position: absolute; pointer-events: none; color: var(--muted); }
.ssc-select-wrap .ssc-icon:first-child { left: 13px; }
.ssc-select-wrap .ssc-icon:last-child { right: 12px; }
.ssc-app .ssc-select, .ssc-app .ssc-title-input {
  width: 100%; border: 1px solid var(--field); border-radius: 9px; color: var(--ink); background-color: var(--paper);
  padding: 0 12px; height: 40px; text-overflow: ellipsis;
}
.ssc-app .ssc-select { appearance: none; padding: 0 33px 0 38px; }
.ssc-app .ssc-select:hover { border-color: var(--soft); }
.ssc-workspace { display: grid; gap: var(--gap); grid-template-columns: minmax(310px, 29%) minmax(0, 1fr); }
.ssc-editor { padding: 20px 22px 16px; display: flex; flex-direction: column; }
.ssc-row, .ssc-status-row, .ssc-preview-head, .ssc-actions { display: flex; align-items: center; justify-content: space-between; }
.ssc-row { min-height: 27px; gap: 8px; }
.ssc-app .ssc-heading, .ssc-app .ssc-chart-title { font-size: 16px; line-height: 1.5; font-weight: 650; color: var(--ink); }
.ssc-heading { display: flex; gap: 8px; align-items: center; }
.ssc-heading .ssc-icon { color: var(--accent); }
.ssc-app .ssc-quiet, .ssc-app .ssc-link { color: var(--muted); gap: 5px; font-size: 13px; font-weight: 400; padding-block: 4px; }
.ssc-app .ssc-link { color: var(--accent); gap: 6px; font-weight: 500; }
.ssc-app .ssc-quiet:not(:disabled):hover, .ssc-app .ssc-link:not(:disabled):hover { color: var(--ink); }
.ssc-field {
  flex: 1 0 276px; display: flex; min-height: 0; margin-top: 15px; border-radius: 10px;
  border: 1px solid var(--field); overflow: hidden; background: var(--subtle);
}
.ssc-field:focus-within, .ssc-app .ssc-title-input:focus { outline: 0; border-color: var(--solid); box-shadow: 0 0 0 3px var(--tint); }
.ssc-app .ssc-lines, .ssc-app .ssc-input {
  font: 14px/21px 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  height: auto; min-height: 0; padding-block: 11px; letter-spacing: 0;
}
.ssc-app .ssc-lines {
  flex: none; padding-inline: 10px 12px; min-width: 41px; text-align: right; overflow: hidden; user-select: none;
  color: var(--soft); font-size: 12px; border-right: 1px solid var(--border); white-space: pre;
}
.ssc-app .ssc-input {
  flex: 1; padding-inline: 15px 8px; color: var(--ink); outline: none; resize: none; white-space: pre; overflow: auto;
  tab-size: 4; scrollbar-width: thin; scrollbar-color: var(--field) transparent;
}
.ssc-input::placeholder { white-space: pre-wrap; font: 13px/1.7 system-ui, sans-serif; color: var(--muted); }
.ssc-status-row { margin-top: 8px; font-size: 12px; gap: 4px; flex-wrap: wrap; }
.ssc-status-row .ssc-quiet { font-size: inherit; }
.ssc-status { display: flex; gap: 5px; align-items: center; color: var(--accent); }
.ssc-skipped { color: var(--muted); }
.ssc-skipped::before { content: '·'; margin: 0 7px 0 2px; }
.ssc-status[data-issue=true] .ssc-skipped, .ssc-warning { color: var(--warning); }
.ssc-warning:not(:empty) { margin-top: 4px; font-size: 12px; }
.ssc-title-field { display: grid; gap: 8px; padding-top: 17px; margin-top: 14px; border-top: 1px solid var(--border); font-weight: 500; }
.ssc-app .ssc-title-input { font-weight: 400; }
.ssc-toggles { display: grid; margin-top: 12px; }
.ssc-app .ssc-toggle { justify-content: flex-start; width: 100%; height: 38px; gap: 9px; color: var(--body); font-weight: 400; }
.ssc-toggle .ssc-icon { color: var(--muted); }
.ssc-track { margin-left: auto; width: 34px; height: 20px; border-radius: 20px; padding: 3px; background: #cbd4da; }
.ssc-app[data-theme=dark] .ssc-track { background: #50626c; }
.ssc-track::before { content: ''; display: block; width: 14px; height: 14px; border-radius: 50%; background: white; box-shadow: 0 1px 3px #142e4140; transition: transform .16s ease; }
.ssc-app .ssc-toggle[aria-checked=true] .ssc-track { background: var(--solid); }
.ssc-toggle[aria-checked=true] .ssc-track::before { transform: translateX(14px); }
.ssc-output { display: grid; min-width: 0; grid-template-rows: 1fr auto; gap: var(--gap); }
.ssc-preview { display: flex; flex-direction: column; }
.ssc-preview-head { gap: 14px; padding: 20px 18px 12px 25px; }
.ssc-app .ssc-chart-title { flex: 1; font-size: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ssc-live { font-size: 12px; color: var(--accent); display: inline-flex; align-items: center; gap: 8px; }
.ssc-live::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #11b48c; box-shadow: 0 0 0 4px var(--tint); }
.ssc-live::after { content: ''; width: 1px; height: 16px; background: var(--border); margin: 0 -6px 0 9px; }
.ssc-plot { margin: 3px 22px 19px; position: relative; min-height: 270px; flex: 1; }
.ssc-chart { position: absolute; inset: 0; display: block; width: 100%; height: 100%; overflow: visible; }
.ssc-chart text { pointer-events: none; }
.ssc-chart :is(circle,rect):hover { opacity: .8; }
.ssc-tip, .ssc-notice {
  z-index: 2; pointer-events: none; background: #132e36; color: white; border-radius: 8px; padding: 8px 12px;
  box-shadow: 0 4px 12px #132e3620; max-width: 100%; font-size: 13px;
}
.ssc-tip { position: absolute; left: 0; top: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ssc-actions { margin-top: auto; border-top: 1px solid var(--border); gap: 12px; padding: 17px 24px; }
.ssc-format { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 13px; margin-right: auto; }
.ssc-app .ssc-primary, .ssc-app .ssc-secondary { border-radius: 9px; padding: 0 17px; height: 39px; font-weight: 500; border: 1px solid var(--field); }
.ssc-app .ssc-secondary { color: var(--body); }
.ssc-app .ssc-primary { background: var(--solid); color: #fff; border-color: var(--solid); box-shadow: 0 2px 3px #117e6110; }
.ssc-app .ssc-secondary:not(:disabled):hover { border-color: var(--soft); background: var(--subtle); }
.ssc-app .ssc-primary:not(:disabled):hover { background: var(--strong); }
.ssc-summary { padding: 19px 24px 23px; }
.ssc-app .ssc-metrics { display: grid; grid-template-columns: .84fr 1fr 1fr 1.32fr 1fr 1fr; margin-top: 19px; }
.ssc-metric { min-width: 0; padding-left: clamp(12px, 1.8cqi, 28px); border-left: 1px solid var(--border); }
.ssc-metric:first-child { border-left: none; padding-left: 0; }
.ssc-metric dt { font-size: 13px; line-height: 18px; color: var(--muted); }
.ssc-metric dd { margin-top: 6px; font: 600 23px/1.24 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif; letter-spacing: -.45px; overflow-wrap: anywhere; }
.ssc-metric dd[data-trend=up] { color: var(--accent); }
.ssc-metric dd[data-trend=down] { color: #dc765e; }
.ssc-metric dd .ssc-icon { display: inline-block; vertical-align: middle; margin: -3px 5px 0 0; }
.ssc-app dialog { background: var(--paper); color: var(--ink); border: 1px solid var(--border); border-radius: var(--radius); padding: 22px; width: min(440px, 94%); box-shadow: 0 15px 60px #10283020; }
.ssc-app dialog::backdrop { background: #10242d66; }
.ssc-app .ssc-enlarged { width: min(1400px, 94%); padding: 0; }
.ssc-enlarged .ssc-preview { height: min(800px, 84vh); border: none; }
.ssc-app .ssc-manual { margin-top: 12px; width: 100%; height: 36vh; font: 13px/1.6 monospace; resize: none; }
.ssc-help { font-size: 13px; color: var(--body); }
.ssc-help strong { display: block; margin: 14px 0 4px; }
.ssc-help pre { background: var(--subtle); padding: 8px 12px; border-radius: 7px; white-space: pre-wrap; overflow-wrap: anywhere; }
.ssc-help p { margin-top: 12px; color: var(--muted); }
.ssc-notice { position: fixed; z-index: 20; bottom: 24px; left: 50%; transform: translateX(-50%); }
@container sparkline (max-width: 1090px) {
  .ssc-header-body, .ssc-main { width: calc(100% - 40px); --gap: 16px; }
  .ssc-toolbar { padding-inline: 14px; grid-template-columns: 1.55fr 1fr 1fr; }
  .ssc-types { gap: 3px; padding-right: 10px; }
  .ssc-app .ssc-type { gap: 5px; }
  .ssc-palettes { gap: 8px; }
  .ssc-samples { gap: 9px; }
  .ssc-editor, .ssc-summary { padding-inline: 18px; }
  .ssc-metric { padding-left: 12px; }
  .ssc-metric dd { font-size: 20px; }
  .ssc-metric dt { font-size: 12px; }
  .ssc-plot { margin-inline: 14px; }
}
@container sparkline (max-width: 930px) {
  .ssc-toolbar { grid-template-columns: 1fr 1fr; gap: 12px; }
  .ssc-types { grid-column: 1 / -1; padding: 0; }
  .ssc-palettes { justify-content: flex-start; border: none; padding-left: 6px; }
  .ssc-workspace { grid-template-columns: minmax(268px, 32%) minmax(0, 1fr); }
  .ssc-editor { padding-inline: 14px; }
  .ssc-preview-head { padding-inline: 16px 10px; }
  .ssc-app .ssc-chart-title { font-size: 18px; }
  .ssc-actions { padding-inline: 16px; gap: 8px; }
  .ssc-format { font-size: 12px; }
  .ssc-format .ssc-icon { display: none; }
  .ssc-app .ssc-metrics { grid-template-columns: repeat(3, 1fr); row-gap: 16px; margin-top: 14px; }
  .ssc-metric:nth-child(4) { padding-left: 0; border-left: none; }
  .ssc-summary { padding-block: 15px; }
  .ssc-metric dd { margin-top: 3px; }
  .ssc-plot { min-height: 236px; }
}
@container sparkline (max-width: 740px) {
  .ssc-header-body, .ssc-main { width: calc(100% - 28px); --gap: 14px; --radius: 13px; }
  .ssc-header-body { height: 63px; }
  .ssc-logo { width: 34px; height: 34px; border-radius: 10px; }
  .ssc-app .ssc-brand { font-size: 20px; margin-left: 9px; }
  .ssc-subtitle { font-size: 13px; }
  .ssc-subtitle::before { margin: 0 11px; }
  .ssc-privacy > *, .ssc-privacy::after { display: none; }
  .ssc-main { padding-top: 16px; }
  .ssc-workspace { grid-template-columns: minmax(0, 1fr); }
  .ssc-output { grid-row: 1; }
  .ssc-field { flex-basis: 214px; }
  .ssc-editor { padding: 16px; }
  .ssc-app .ssc-primary, .ssc-app .ssc-secondary { flex: 1; padding: 0 6px; }
  .ssc-format { display: none; }
  .ssc-plot { margin-inline: 10px; margin-bottom: 10px; }
  .ssc-preview-head { padding-block: 12px 6px; }
  .ssc-actions { padding-block: 12px; }
  .ssc-summary { padding-inline: 16px; }
}
@container sparkline (max-width: 520px) {
  .ssc-toolbar { padding: 11px; gap: 11px 6px; grid-template-columns: auto minmax(0,1fr); }
  .ssc-palettes { gap: 3px; padding: 0; }
  .ssc-caption { display: none; }
  .ssc-app .ssc-type { flex-direction: column; height: 57px; font-size: 12px; gap: 3px; }
  .ssc-select-wrap { width: 100%; }
  .ssc-app .ssc-select { font-size: 13px; padding-inline: 10px 23px; height: 35px; }
  .ssc-select-wrap .ssc-icon:first-child { display: none; }
  .ssc-select-wrap .ssc-icon:last-child { right: 7px; }
  .ssc-metric dd { font-size: 18px; }
  .ssc-metric dt { font-size: 11px; }
  .ssc-live { font-size: 11px; }
  .ssc-metric { padding-left: 9px; }
  .ssc-app .ssc-link { font-size: 12px; }
  .ssc-app .ssc-swatch { width: 29px; height: 29px; }
}
@container sparkline (max-width: 355px) {
  .ssc-subtitle, .ssc-live, .ssc-metric dd .ssc-icon { display: none; }
  .ssc-header-body, .ssc-main { width: calc(100% - 16px); }
  .ssc-app .ssc-metrics { grid-template-columns: 1fr 1fr; }
  .ssc-metric:nth-child(2n) { border-left: 1px solid var(--border); padding-left: 12px; }
  .ssc-metric:nth-child(odd) { border: 0; padding-left: 0; }
  .ssc-row, .ssc-actions { flex-wrap: wrap; }
  .ssc-app .ssc-heading { font-size: 14px; gap: 4px; }
  .ssc-app .ssc-primary, .ssc-app .ssc-secondary { font-size: 12px; }
}
@media (max-height: 840px) {
  @container sparkline (min-width: 931px) {
    .ssc-header-body { height: 62px; }
    .ssc-main { --gap: 14px; padding-block: 16px 14px; }
    .ssc-toolbar { padding-block: 10px; }
    .ssc-editor { padding-block: 15px 12px; }
    .ssc-field { margin-top: 10px; }
    .ssc-title-field { margin-top: 10px; padding-top: 13px; }
    .ssc-app .ssc-toggle { height: 34px; }
    .ssc-preview-head { padding-block: 14px 8px; }
    .ssc-actions, .ssc-summary { padding-block: 14px; }
    .ssc-app .ssc-metrics { margin-top: 14px; }
  }
}
@media (prefers-reduced-motion: reduce) {
  .ssc-app button, .ssc-track::before { transition: none; }
  .ssc-app button:not(:disabled):active, .ssc-app .ssc-swatch:hover { transform: none; }
}
`;

export function injectChartStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-svg-sparkline-chart', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).appendChild(style);
    entry = { style, refs: 0 };
    sheets.set(doc, entry);
  }
  entry.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.refs === 0) {
      entry.style.remove();
      sheets.delete(doc);
    }
  };
}
