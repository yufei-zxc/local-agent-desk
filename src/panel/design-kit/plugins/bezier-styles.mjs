const sheets = new WeakMap();

export function injectBezierStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-svg-bezier-easing', '');
    style.textContent = styles;
    (doc.head ?? doc.documentElement).append(style);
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

const styles = `
.sbe-app {
  --sbe-bg: #f5f8f7;
  --sbe-surface: #fff;
  --sbe-ink: #172b28;
  --sbe-muted: #5a706c;
  --sbe-axis: #748b86;
  --sbe-stroke: #dfe8e5;
  --sbe-rule: #e8eeec;
  --sbe-subtle: #f3f6f5;
  --sbe-field: #f8faf9;
  --sbe-jade: #00a57b;
  --sbe-brand: #008364;
  --sbe-tint: #e7f8f1;
  --sbe-selected: #effbf6;
  --sbe-amber: #ef9841;
  --sbe-dash: #b6c9c2;
  --sbe-chart: #edf3f0;
  --sbe-shadow: 0 3px 8px #16382b04, 0 1px 2px #16382b04;
  --sbe-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  container: sbe / inline-size;
  position: relative;
  isolation: isolate;
  width: 100%;
  min-width: 0;
  color-scheme: light;
  background: var(--sbe-bg);
  color: var(--sbe-ink);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
}
.sbe-app[data-theme=dark] {
  color-scheme: dark;
  --sbe-bg: #0d1313;
  --sbe-surface: #151e1e;
  --sbe-ink: #edf5f2;
  --sbe-muted: #a4b8b4;
  --sbe-axis: #90a7a1;
  --sbe-stroke: #2c3b39;
  --sbe-rule: #253230;
  --sbe-subtle: #0e1717;
  --sbe-field: #111a1a;
  --sbe-jade: #32d5a3;
  --sbe-brand: #47dcb0;
  --sbe-tint: #163b32;
  --sbe-selected: #14332b;
  --sbe-amber: #ffb463;
  --sbe-dash: #46615a;
  --sbe-chart: #1d2a28;
  --sbe-shadow: 0 2px 8px #0001;
}
.sbe-app, .sbe-app * { box-sizing: border-box; }
.sbe-app :is(h1,h2,p,pre) { margin: 0; color: inherit; font: inherit; }
.sbe-app :is(button,input,select) {
  min-width: 0; margin: 0; padding: 0; border: 0; border-radius: 0;
  font: inherit; color: inherit; background: transparent; box-shadow: none;
}
.sbe-app :is(button,select,input[type=range]) { cursor: pointer; }
.sbe-app button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  line-height: 1.3; font-weight: 550; font-size: 13px; user-select: none;
}
.sbe-app :is(button,input,select,pre,textarea):focus-visible { outline: 2px solid var(--sbe-jade); outline-offset: 3px; }
.sbe-app button:disabled { opacity: .5; cursor: default; }
.sbe-app button:enabled:active { opacity: .76; }
.sbe-app svg { display: block; flex-shrink: 0; }
.sbe-app [hidden] { display: none !important; }
.sbe-layout { max-width: 1304px; padding: 32px; margin: auto; }
.sbe-header, .sbe-actions, .sbe-heading, .sbe-heading h2, .sbe-legend, .sbe-legend span,
.sbe-time, .sbe-lane-label, .sbe-lane-label > span:first-child, .sbe-recipe { display: flex; align-items: center; }
.sbe-header { gap: 13px; margin-bottom: 26px; }
.sbe-logo {
  width: 46px; height: 46px; color: white; border-radius: 14px;
  background: linear-gradient(145deg,#0cbb89,#007b60); box-shadow: 0 3px 7px #0082601a;
}
.sbe-brand h1 { font-size: 23px; line-height: 1.3; font-weight: 700; letter-spacing: .035em; }
.sbe-brand span { display: block; font-size: 10px; letter-spacing: .18em; color: var(--sbe-muted); font-weight: 600; margin-top: 2px; }
.sbe-actions { margin-left: auto; gap: 12px; }
.sbe-app :is(.sbe-theme,.sbe-library-toggle,.sbe-save,.sbe-copy,.sbe-replay,.sbe-reverse) {
  padding: 0 15px; min-height: 38px; background: var(--sbe-surface); border-radius: 9px;
  border: 1px solid var(--sbe-stroke); box-shadow: var(--sbe-shadow); white-space: nowrap;
}
.sbe-app :is(.sbe-theme,.sbe-library-toggle,.sbe-copy,.sbe-reverse):hover { border-color: var(--sbe-jade); color: var(--sbe-brand); }
.sbe-app .sbe-theme { padding: 0; width: 38px; color: var(--sbe-muted); }
.sbe-theme svg { width: 19px; height: 19px; }
.sbe-app .sbe-save { background: #008967; border-color: #008364; color: white; box-shadow: 0 2px 4px #00846516; }
.sbe-app .sbe-save:enabled:hover { background: #00795c; }
.sbe-library { position: relative; }
.sbe-library-toggle svg:last-child { color: var(--sbe-muted); width: 14px; }
.sbe-count { border-radius: 6px; padding: 1px 6px; color: var(--sbe-brand); background: var(--sbe-tint); font-size: 12px; }
.sbe-count:empty, .sbe-toast:empty { display: none; }
.sbe-recipes {
  position: absolute; z-index: 5; top: calc(100% + 9px); right: 0; padding: 12px; border-radius: 13px;
  width: min(335px, 92cqw); background: var(--sbe-surface); border: 1px solid var(--sbe-stroke);
  box-shadow: 0 8px 32px #08251f1c; overflow: auto; max-height: min(65vh, 520px);
}
.sbe-recipes strong, .sbe-recipes p { display: block; padding: 7px; color: var(--sbe-muted); font-size: 13px; }
.sbe-recipe-tools { display: flex; flex-wrap: wrap; gap: 7px; margin: 4px 0 11px; }
.sbe-recipe-tools button { flex: 1 0 auto; padding: 8px; border-radius: 7px; background: var(--sbe-subtle); font-size: 12px; color: var(--sbe-brand); }
.sbe-recipe-tools button:enabled:hover { background: var(--sbe-tint); }
.sbe-recipe-tools svg { width: 15px; height: 15px; }
.sbe-recipe-tools .sbe-import-json { color: white; background: #008364; }
.sbe-recipe-tools .sbe-import-json:hover:enabled { background: #00795c; }
.sbe-transfer { border-top: 1px solid var(--sbe-rule); }
.sbe-transfer p { padding: 8px 1px; font-size: 12px; }
.sbe-recipe-json {
  width: 100%; min-height: 74px; max-height: 35vh; resize: vertical; border: 1px solid var(--sbe-stroke);
  padding: 8px; background: var(--sbe-field); color: var(--sbe-ink); border-radius: 7px; font: 12px/1.5 var(--sbe-mono);
}
.sbe-transfer .sbe-import-error { color: #b63730; }
.sbe-app[data-theme=dark] .sbe-import-error { color: #ffaba4; }
.sbe-transfer .sbe-import-error:empty { display: none; }
.sbe-recipe { border-top: 1px solid var(--sbe-rule); padding: 6px 0; }
.sbe-app .sbe-restore { flex: 1; text-align: left; justify-content: flex-start; padding: 4px; gap: 9px; }
.sbe-restore span { min-width: 0; overflow-wrap: anywhere; }
.sbe-restore small { display: block; margin-top: 3px; color: var(--sbe-muted); font: 11px var(--sbe-mono); }
.sbe-restore .sbe-spark { width: 40px; color: var(--sbe-brand); }
.sbe-app .sbe-remove { color: var(--sbe-muted); padding: 8px; }
.sbe-app .sbe-remove:hover { color: #e46555; }
.sbe-app .sbe-restore:hover { color: var(--sbe-brand); }
.sbe-presets { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 12px; margin-bottom: 20px; }
.sbe-app .sbe-preset {
  flex-direction: column; position: relative; gap: 8px; padding: 13px 3px 14px; border-radius: 13px;
  border: 1px solid var(--sbe-stroke); background: var(--sbe-surface); color: var(--sbe-muted); box-shadow: var(--sbe-shadow);
}
.sbe-preset .sbe-spark { height: 42px; width: 72px; max-width: 85%; }
.sbe-app .sbe-preset:is(:hover,[aria-pressed=true]) { border-color: var(--sbe-jade); color: var(--sbe-brand); }
.sbe-app .sbe-preset[aria-pressed=true] { background: var(--sbe-selected); box-shadow: inset 0 0 0 .5px var(--sbe-jade); }
.sbe-tick {
  display: none; position: absolute; top: 9px; right: 9px; padding: 1px; background: #00966e; color: white; border-radius: 50%;
}
.sbe-tick svg { width: 12px; height: 12px; stroke-width: 3; }
.sbe-preset[aria-pressed=true] .sbe-tick { display: block; }
.sbe-workspace { display: grid; grid-template-columns: minmax(0, 1.13fr) minmax(0, 1fr); gap: 20px; }
.sbe-workspace > section {
  min-width: 0; padding: 22px 24px; border: 1px solid var(--sbe-stroke); border-radius: 17px;
  background: var(--sbe-surface); box-shadow: var(--sbe-shadow);
}
.sbe-heading { justify-content: space-between; gap: 10px; min-height: 34px; }
.sbe-heading h2 { font-size: 17px; gap: 9px; font-weight: 650; letter-spacing: .01em; }
.sbe-heading h2 svg { width: 21px; height: 21px; color: var(--sbe-brand); stroke-width: 1.9; }
.sbe-editor { grid-row: span 2; display: grid; grid-template-columns: minmax(0,1fr); grid-template-rows: auto minmax(300px, 1fr) auto auto; row-gap: 20px; }
.sbe-editor .sbe-heading { flex-wrap: wrap; }
.sbe-legend { gap: 14px; font-size: 12px; color: var(--sbe-muted); }
.sbe-compare-label { display: flex; align-items: center; gap: 6px; }
.sbe-legend span { gap: 6px; }
.sbe-legend span::before { content: ''; display: block; width: 21px; border-top: 3px solid var(--sbe-jade); border-radius: 2px; }
.sbe-compare-label span::before { border-top: 2px dashed var(--sbe-amber); }
.sbe-plot { width: 100%; height: 100%; min-height: 0; min-width: 0; contain: size; user-select: none; overflow: visible; }
.sbe-plot text { font: 11.5px var(--sbe-mono); fill: var(--sbe-axis); }
.sbe-grid path { fill: none; stroke-width: 1; }
.sbe-minor { stroke: var(--sbe-chart); }
.sbe-major { stroke: var(--sbe-stroke); }
.sbe-bounds { stroke: var(--sbe-dash); stroke-dasharray: 5 4; }
.sbe-curve, .sbe-comparison, .sbe-links { fill: none; stroke-linecap: round; }
.sbe-curve { stroke: var(--sbe-jade); stroke-width: 3.5; }
.sbe-comparison { stroke: var(--sbe-amber); stroke-width: 2.1; stroke-dasharray: 6 6; }
.sbe-links { stroke: var(--sbe-jade); stroke-width: 1.7; opacity: .72; }
.sbe-anchor { fill: var(--sbe-ink); stroke: var(--sbe-surface); stroke-width: 1.5; }
.sbe-handle { cursor: grab; outline: none; touch-action: none; }
.sbe-handle:active { cursor: grabbing; }
.sbe-halo { fill: var(--sbe-jade); opacity: .13; }
.sbe-handle:is(:hover,:focus-visible) .sbe-halo { opacity: .3; }
.sbe-grip { stroke: var(--sbe-jade); fill: var(--sbe-surface); stroke-width: 3; }
.sbe-handle text { font: 600 12px var(--sbe-mono); fill: var(--sbe-brand); paint-order: stroke; stroke: var(--sbe-surface); stroke-width: 3px; }
.sbe-fields { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 12px; }
.sbe-coordinate {
  display: flex; align-items: center; min-width: 0; height: 43px; padding: 0 10px 0 14px; gap: 8px;
  background: var(--sbe-field); border: 1px solid var(--sbe-stroke); border-radius: 9px;
  font: 14px var(--sbe-mono); font-variant-numeric: tabular-nums;
}
.sbe-coordinate:focus-within { border-color: var(--sbe-jade); box-shadow: 0 0 0 3px var(--sbe-tint); }
.sbe-coordinate span { color: var(--sbe-muted); }
.sbe-coordinate input { width: 100%; text-align: right; font-weight: 600; font-size: 15px; }
.sbe-coordinate input:focus-visible { outline: none; }
.sbe-coordinate input::-webkit-inner-spin-button { margin-left: 6px; }
.sbe-time { gap: 8px; font-size: 13px; font-weight: 550; color: var(--sbe-muted); padding-top: 18px; border-top: 1px solid var(--sbe-rule); }
.sbe-time input[type=range] {
  flex: 1; margin: 0 10px; appearance: none; height: 22px; border-radius: 6px;
  background: linear-gradient(to right, var(--sbe-jade) var(--sbe-percent), var(--sbe-stroke) var(--sbe-percent)) center/100% 5px no-repeat;
}
.sbe-time input::-webkit-slider-thumb {
  appearance: none; width: 17px; height: 17px; border: 3px solid var(--sbe-jade); background: var(--sbe-surface);
  border-radius: 50%; box-shadow: 0 1px 4px #11644825;
}
.sbe-time input::-moz-range-thumb { width: 12px; height: 12px; border: 3px solid var(--sbe-jade); border-radius: 50%; background: var(--sbe-surface); }
.sbe-time output { background: var(--sbe-tint); color: var(--sbe-brand); padding: 7px 9px; min-width: 76px; text-align: center; border-radius: 8px; font: 600 13px var(--sbe-mono); }
.sbe-app :is(.sbe-replay,.sbe-copy,.sbe-reverse) { font-size: 12.5px; min-height: 33px; padding: 0 11px; gap: 6px; border-radius: 8px; }
.sbe-app .sbe-replay { color: var(--sbe-brand); background: var(--sbe-tint); border-color: transparent; box-shadow: none; }
.sbe-app .sbe-replay:enabled:hover { border-color: var(--sbe-jade); }
.sbe-app :is(.sbe-copy,.sbe-replay,.sbe-reverse,.sbe-mode) svg { width: 16px; height: 16px; }
.sbe-modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin-top: 16px; padding: 4px; background: var(--sbe-subtle); border-radius: 10px; }
.sbe-app .sbe-mode { height: 32px; color: var(--sbe-muted); border-radius: 7px; }
.sbe-app .sbe-mode:hover { color: var(--sbe-brand); }
.sbe-app .sbe-mode[aria-pressed=true] { background: var(--sbe-surface); color: var(--sbe-brand); box-shadow: 0 1px 5px #173e3220; }
.sbe-tracks { display: grid; gap: 17px; margin-top: 18px; overflow: clip; overflow-clip-margin: 6px; }
.sbe-lane { --lane-color: var(--sbe-jade); --lane-shade: #008b6b; }
.sbe-lane + .sbe-lane { --lane-color: var(--sbe-amber); --lane-shade: #e48228; }
.sbe-lane-label { justify-content: space-between; min-height: 25px; font-size: 13px; font-weight: 550; }
.sbe-lane-label > span:first-child { gap: 8px; }
.sbe-lane-label > span:first-child::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--lane-color); }
.sbe-active-name { font-size: 12.5px; color: var(--sbe-brand); }
.sbe-picker { display: flex; align-items: center; position: relative; }
.sbe-picker select {
  appearance: none; field-sizing: content; border: 1px solid var(--sbe-stroke); border-radius: 7px; padding: 3px 26px 3px 10px;
  color: var(--sbe-muted); background: var(--sbe-surface); font-size: 12px; font-weight: 500;
}
.sbe-picker select:hover { border-color: var(--sbe-amber); }
.sbe-picker svg { position: absolute; right: 7px; pointer-events: none; width: 14px; height: 14px; color: var(--sbe-muted); }
.sbe-track { position: relative; margin: 9px var(--sbe-after) 1px var(--sbe-before); height: 30px; }
.sbe-track::before { content: ''; position: absolute; left: 15px; right: 15px; top: 50%; border-top: 2px dashed var(--sbe-stroke); }
.sbe-tracks[data-mode=translate] .sbe-track::after {
  content: ''; position: absolute; inset: 0 auto 0 0; width: 28px; border: 1px dashed var(--lane-color);
  border-radius: 9px; background: var(--sbe-surface); z-index: 0; opacity: .58;
}
.sbe-traveler { position: relative; width: 30px; margin: auto; z-index: 1; }
.sbe-tracks[data-mode=translate] .sbe-traveler { width: calc(100% - 30px); margin: 0; transform: translateX(100%); }
.sbe-tile {
  width: 30px; height: 30px; border-radius: 9px; background: linear-gradient(145deg, var(--lane-color) 20%, var(--lane-shade));
  box-shadow: inset 0 1px 1px #ffffff40, 0 2px 4px #153b3021;
}
.sbe-motion-note { margin-top: 14px !important; font-size: 12px !important; color: var(--sbe-muted) !important; }
.sbe-formats { display: flex; flex-wrap: wrap; gap: clamp(10px, 1.7cqw, 24px); margin: 9px 0 15px; border-bottom: 1px solid var(--sbe-rule); }
.sbe-app .sbe-format { min-height: 39px; position: relative; color: var(--sbe-muted); white-space: nowrap; font-size: 13px; letter-spacing: .005em; }
.sbe-app .sbe-format:is(:hover,[aria-pressed=true]) { color: var(--sbe-brand); }
.sbe-format[aria-pressed=true]::after { content: ''; position: absolute; bottom: -1px; width: 100%; height: 2px; border-radius: 2px; background: var(--sbe-jade); }
.sbe-app .sbe-source {
  height: 132px; overflow: auto; padding: 18px 20px; border: 1px solid #263735; border-radius: 11px; background: #152321;
  font: 13px/23px var(--sbe-mono); color: #e5f1ee; white-space: pre-wrap; overflow-wrap: anywhere;
  scrollbar-color: #475957 transparent; scrollbar-width: thin; tab-size: 2;
}
.sbe-source code { background: none; color: inherit; padding: 0; font: inherit; white-space: inherit; }
.sbe-source .sbe-string { color: #8ce7bf; }
.sbe-source .sbe-keyword { color: #8acdef; }
.sbe-source .sbe-number { color: #ffbf83; }
.sbe-toast {
  position: absolute; z-index: 7; top: 16px; left: 50%; transform: translateX(-50%); max-width: 90%;
  background: #142e28; color: white; padding: 10px 18px; border-radius: 10px; box-shadow: 0 5px 22px #112a251c; pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .sbe-app .sbe-traveler, .sbe-app .sbe-tile { animation: none !important; transition: none !important; }
}
@container sbe (max-width: 1120px) {
  .sbe-legend { order: 1; width: 100%; justify-content: space-between; }
  .sbe-formats { justify-content: space-between; gap: 5px; }
  .sbe-layout { padding: 24px 20px; }
  .sbe-presets { gap: 8px; }
  .sbe-app .sbe-preset { font-size: 12px; }
  .sbe-workspace { gap: 15px; }
  .sbe-workspace > section { padding: 18px; }
  .sbe-coordinate { padding: 0 6px 0 9px; gap: 3px; font-size: 12px; }
  .sbe-coordinate input { font-size: 14px; }
  .sbe-coordinate input::-webkit-inner-spin-button { margin-left: 1px; }
  .sbe-fields { gap: 7px; }
  .sbe-app .sbe-source { font-size: 12px; padding: 16px 13px; }
  .sbe-tick { top: 5px; right: 5px; }
}
@container sbe (max-width: 960px) {
  .sbe-presets { grid-template-columns: repeat(4, minmax(0,1fr)); }
  .sbe-app .sbe-preset { flex-direction: row; padding: 10px 4px; }
  .sbe-preset .sbe-spark { width: 44px; height: 30px; }
  .sbe-editor { row-gap: 14px; }
  .sbe-legend { gap: 10px; }
  .sbe-legend span::before { width: 15px; }
  .sbe-fields { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .sbe-coordinate { height: 35px; }
  .sbe-app .sbe-format { font-size: 12px; }
}
@container sbe (max-width: 810px) {
  .sbe-workspace { grid-template-columns: minmax(0,1fr); }
  .sbe-editor { grid-row: auto; grid-template-rows: auto clamp(280px, 55cqw, 400px) auto auto; }
  .sbe-app .sbe-preset { flex-direction: column; gap: 4px; }
  .sbe-preset .sbe-spark { width: 58px; height: 31px; }
  .sbe-fields { grid-template-columns: repeat(4, minmax(0,1fr)); }
  .sbe-app .sbe-source { height: auto; min-height: 128px; max-height: 225px; }
  .sbe-formats { justify-content: flex-start; gap: clamp(8px,3cqw,24px); }
  .sbe-header { margin-bottom: 18px; }
}
@container sbe (max-width: 610px) {
  .sbe-layout { padding: 18px 12px; }
  .sbe-header { flex-wrap: wrap; gap: 10px; position: relative; }
  .sbe-logo { width: 40px; height: 40px; border-radius: 11px; }
  .sbe-brand h1 { font-size: 20px; }
  .sbe-brand span { font-size: 9px; }
  .sbe-actions { width: 100%; margin: 4px 0 0; gap: 9px; }
  .sbe-actions .sbe-theme { position: absolute; right: 0; top: 2px; }
  .sbe-library { position: static; flex: 1; min-width: 0; }
  .sbe-actions .sbe-library-toggle, .sbe-actions .sbe-save { padding: 0 6px; width: 100%; min-height: 35px; font-size: 12px; gap: 5px; }
  .sbe-actions .sbe-save { flex: 1; }
  .sbe-recipes { right: auto; left: 0; width: min(335px,100%); }
  .sbe-workspace > section { padding: 15px; border-radius: 14px; }
  .sbe-heading h2 { font-size: 15px; gap: 6px; }
  .sbe-heading h2 svg { width: 18px; height: 18px; }
  .sbe-presets { margin-bottom: 14px; gap: 6px; }
  .sbe-app .sbe-preset { font-size: 11px; line-height: 1.2; border-radius: 9px; padding: 7px 2px; }
  .sbe-preset span:not(.sbe-tick) { min-height: 2.4em; display: grid; align-items: center; }
  .sbe-preset .sbe-spark { width: 46px; height: 28px; }
  .sbe-tick { top: 3px; right: 3px; }
  .sbe-tick svg { width: 10px; height: 10px; }
  .sbe-legend { font-size: 11px; flex-wrap: wrap; }
  .sbe-legend span { gap: 4px; }
  .sbe-legend span::before { width: 12px; }
  .sbe-time input[type=range] { margin: 0 3px; }
  .sbe-formats { justify-content: space-between; gap: 4px; }
}
@container sbe (max-width: 475px) {
  .sbe-fields { grid-template-columns: repeat(2, minmax(0,1fr)); }
  .sbe-plot text { font-size: 10px; }
  .sbe-app .sbe-format { font-size: 11px; }
  .sbe-app .sbe-mode { font-size: 12px; gap: 4px; }
}
@container sbe (max-width: 385px) {
  .sbe-formats { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); }
}
@container sbe (max-width: 355px) {
  .sbe-presets { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .sbe-app .sbe-preset { flex-direction: row; }
  .sbe-preset .sbe-spark { width: 30px; }
  .sbe-heading, .sbe-lane-label { flex-wrap: wrap; }
  .sbe-formats { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .sbe-time svg, .sbe-actions .sbe-library-toggle svg:last-child, .sbe-logo { display: none; }
  .sbe-time output { min-width: 60px; padding: 6px 4px; font-size: 12px; }
}
`;
