const stylesByDocument = new WeakMap();

const dark = `
  color-scheme: dark;
  --bg: #101514; --surface: #191f1e; --subtle: #222b29; --raised: #2b3633;
  --ink: #edf5f2; --text: #ccd9d5; --muted: #99ada6; --line: #303b38; --edge: #404e49;
  --accent: #52dcb2; --strong: #087859; --tint: #143c32;
  --dot: #35423f; --guide: #436856; --cross: #9aafc1; --plot: #151c1b;
  --shadow: 0 2px 5px #0002; --code: #0c1216;
`;

const styles = `
.fgp {
  color-scheme: light;
  --bg: #f4f7f6; --surface: #fff; --subtle: #f2f5f4; --raised: #fff;
  --ink: #172721; --text: #35453f; --muted: #687b75; --line: #e1e8e5; --edge: #d6dfdc;
  --accent: #008365; --strong: #008465; --tint: #e9faf3;
  --plot: #fafcfb; --dot: #d8e3df; --guide: #a2cec0; --cross: #687e92;
  --shadow: 0 2px 4px #16382c05, 0 1px 2px #16382c03; --code: #172128;
  --sans: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  --mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --gutter: clamp(16px, 2.5%, 40px);
  container: fgp / inline-size;
  width: 100%; min-width: 0; background: var(--bg); color: var(--ink);
  font: 14px/1.5 var(--sans); text-align: left; -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  .fgp:not([data-theme]):not(:where([data-theme="light"], [data-theme="jade"], .light) .fgp) { ${dark} }
}
:where([data-theme="dark"], [data-theme="obsidian"], [data-color-mode="dark"], .dark) .fgp:not([data-theme="light"]),
.fgp[data-theme="dark"] { ${dark} }
.fgp, .fgp *, .fgp *::before, .fgp *::after { box-sizing: border-box; }
.fgp [hidden] { display: none !important; }
.fgp :is(h1,h2,p,pre) { margin: 0; padding: 0; }
.fgp :is(input,button,select) {
  margin: 0; padding: 0; min-width: 0; border: 0; border-radius: 0;
  color: inherit; background: none; box-shadow: none; font: inherit;
}
.fgp :is(button,select,input[type=checkbox],input[type=range]) { cursor: pointer; }
.fgp button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  line-height: 1.3; white-space: nowrap; font-weight: 550; border-radius: 7px;
  transition: transform .14s ease, opacity .14s ease;
}
.fgp button:not(:disabled):active { transform: scale(.98); }
.fgp :is(button,input,select):disabled { cursor: default; opacity: .35; }
.fgp :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.fgp .fgp-icon {
  width: 17px; height: 17px; flex: none; stroke: currentColor; fill: none;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; display: block;
}
.fgp h2 { display: flex; align-items: center; gap: 9px; font: 650 15px/1.5 var(--sans); color: var(--ink); }
.fgp h2 .fgp-icon { color: var(--accent); width: 18px; height: 18px; stroke-width: 2; }
.fgp-bar, .fgp-main { max-width: 1600px; margin: 0 auto; padding-inline: var(--gutter); }
.fgp-bar {
  height: 70px; position: relative; display: flex; align-items: center; justify-content: space-between;
  gap: 12px; background: var(--surface); border-bottom: 1px solid var(--line);
}
.fgp-brand, .fgp-tools, .fgp-status, .fgp-preview-tools, .fgp-code-actions { display: flex; align-items: center; }
.fgp-brand { gap: 12px; }
.fgp-mark {
  background: var(--strong); border-radius: 10px; color: #fff; width: 37px; height: 37px;
  display: grid; place-items: center; box-shadow: inset 0 1px 2px #ffffff45;
}
.fgp-mark .fgp-icon { width: 25px; height: 25px; stroke-width: 1.9; }
.fgp h1 { font: 700 21px/1.25 var(--sans); letter-spacing: .01em; white-space: nowrap; }
.fgp-subtitle { color: var(--muted); font-size: 14px; font-weight: 500; padding-left: 13px; border-left: 1px solid var(--edge); }
.fgp-tools { gap: 10px; color: var(--text); font-size: 13px; }
.fgp-status { color: var(--muted); font-size: 12px; gap: 6px; margin-right: 10px; }
.fgp-status svg { color: var(--accent); }
.fgp .fgp-tool, .fgp .fgp-square { height: 34px; padding: 0 12px; border: 1px solid var(--edge); background: var(--surface); }
.fgp .fgp-tool .fgp-icon:last-child { width: 13px; }
.fgp .fgp-square { padding: 0; width: 34px; }
.fgp .fgp-square .fgp-icon { width: 18px; height: 18px; }
.fgp :is(.fgp-tool,.fgp-square):not(:disabled):hover, .fgp .fgp-tool[aria-expanded=true] { color: var(--accent); background: var(--tint); }
.fgp-history { display: flex; border: 1px solid var(--edge); border-radius: 7px; }
.fgp-history .fgp-square { border: 0; height: 32px; width: 33px; border-radius: 6px 0 0 6px; }
.fgp-history .fgp-square + .fgp-square { border-left: 1px solid var(--edge); border-radius: 0 6px 6px 0; }
.fgp .fgp-primary { background: var(--strong); color: white; padding: 0 14px; height: 34px; font-size: 13px; }
.fgp .fgp-primary:hover { background: #006d54; }
.fgp-popover {
  position: absolute; z-index: 8; width: min(332px, 94%); right: var(--gutter); top: calc(100% - 5px);
  background: var(--surface); box-shadow: 0 12px 36px #0a211b20; padding: 14px;
  border: 1px solid var(--line); border-radius: 13px;
}
.fgp-save-row, .fgp-snapshot { display: flex; gap: 10px; }
.fgp-save-row input { border: 1px solid var(--edge); border-radius: 7px; flex: 1; font-size: 13px; padding-inline: 10px; }
.fgp-snapshot-list { max-height: 280px; overflow-y: auto; margin-top: 8px; }
.fgp-snapshot-list p { text-align: center; font-size: 13px; color: var(--muted); padding: 18px 0 10px; }
.fgp-snapshot { padding-top: 5px; }
.fgp-snapshot button:first-child { flex: 1; justify-content: flex-start; padding-inline: 8px; }
.fgp-snapshot button:first-child:hover { background: var(--subtle); }
.fgp-snapshot button span { overflow: hidden; text-overflow: ellipsis; }
.fgp-snapshot .fgp-square { border-color: transparent; }
.fgp-main { padding-block: 22px 30px; }
.fgp-presets { display: grid; grid-template-columns: repeat(6, minmax(0,1fr)); gap: 12px; margin-bottom: 20px; }
.fgp .fgp-preset {
  gap: clamp(9px, 1cqw, 16px); height: 72px; position: relative; background: var(--surface);
  border-radius: 12px; border: 1px solid var(--line); box-shadow: var(--shadow);
  font-size: clamp(12px, 1.03cqw, 14px); color: var(--text);
}
.fgp-preset svg { flex: none; width: clamp(40px, 4cqw, 56px); padding: 4px; border: 1px solid var(--line); border-radius: 6px; fill: var(--accent); }
.fgp-preset rect { opacity: .62; }
.fgp-preset rect:nth-child(even) { opacity: .32; }
.fgp-preset:is([data-preset=sidebar],[data-preset=center]) rect:first-child { opacity: .8; }
.fgp .fgp-preset:hover { border-color: var(--accent); transform: translateY(-2px); }
.fgp .fgp-preset[aria-pressed=true] {
  color: var(--accent); font-weight: 650; background: var(--tint); border-color: var(--accent);
  box-shadow: inset 0 0 0 .5px var(--accent);
}
.fgp-preset[aria-pressed=true] svg { border-color: var(--guide); background: var(--surface); }
.fgp-preset[aria-pressed=true] rect { opacity: .92; }
.fgp-workspace { display: grid; grid-template-columns: clamp(312px, 24cqw, 354px) minmax(0,1fr); gap: 20px; align-items: start; }
.fgp-panel { border: 1px solid var(--line); background: var(--surface); border-radius: 15px; box-shadow: var(--shadow); }
.fgp-inspector { min-width: 0; padding: 20px; }
.fgp-segment { padding: 4px; display: flex; gap: 3px; border-radius: 9px; background: var(--subtle); }
.fgp-segment button { color: var(--muted); padding: 0 13px; font-size: 13px; height: 29px; border-radius: 6px; }
.fgp-segment button:hover { color: var(--ink); }
.fgp-segment [aria-pressed=true] { background: var(--raised); color: var(--accent); box-shadow: 0 1px 4px #0b2a2220; }
.fgp-modes { margin-bottom: 22px; }
.fgp-modes button { flex: 1; height: 35px; font-size: 14px; font-weight: 600; }
.fgp-modes [aria-pressed=true] { color: #fff; background: var(--strong); }
.fgp-fields { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; }
.fgp-field, .fgp-item-heading { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.fgp-label { font: 13px/1.3 var(--mono); color: var(--text); }
.fgp-select { position: relative; width: 53%; }
.fgp-select select {
  appearance: none; display: block; height: 35px; width: 100%; padding: 0 26px 0 11px;
  font: 13px var(--mono); border-radius: 7px; background: var(--surface); border: 1px solid var(--edge); color: var(--ink);
}
.fgp-select select:hover { border-color: var(--accent); }
.fgp-select .fgp-icon { position: absolute; top: 50%; transform: translateY(-50%); right: 10px; pointer-events: none; width: 14px; color: var(--muted); }
.fgp-gap, .fgp-columns, .fgp-columns label { display: flex; align-items: center; gap: 11px; }
.fgp-gap { flex: 1; margin-left: 13px; min-width: 0; }
.fgp-gap input[type=range] {
  appearance: none; height: 30px; flex: 1;
  background: linear-gradient(to right, var(--accent) var(--fill), var(--line) var(--fill)) center / 100% 5px no-repeat;
}
.fgp-gap input::-webkit-slider-thumb {
  appearance: none; width: 15px; height: 15px; border-radius: 50%; border: 2px solid var(--surface);
  background: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 1px 3px #132d2450;
}
.fgp-gap input::-moz-range-thumb { width: 13px; height: 13px; border: 2px solid var(--surface); border-radius: 50%; background: var(--accent); }
.fgp-gap output { min-width: 62px; padding: 6px; font: 13px/1.5 var(--mono); border-radius: 7px; text-align: center; border: 1px solid var(--edge); }
.fgp-columns label { font-size: 12px; gap: 5px; color: var(--muted); cursor: pointer; }
.fgp-columns input { accent-color: var(--strong); }
.fgp-item-heading { margin-top: 21px; padding-top: 20px; border-top: 1px solid var(--line); }
.fgp-stepper { display: flex; align-items: center; border: 1px solid var(--edge); border-radius: 7px; }
.fgp-stepper button { width: 32px; height: 32px; color: var(--text); }
.fgp-stepper button:not(:disabled):hover { color: var(--accent); background: var(--tint); }
.fgp-stepper .fgp-icon { width: 15px; height: 15px; }
.fgp-stepper output { width: 41px; text-align: center; font: 13px/1.4 var(--mono); }
.fgp-tokens { display: grid; grid-template-columns: repeat(6,minmax(0,1fr)); gap: 7px; margin-top: 15px; }
.fgp-tokens button { font: 550 13px var(--mono); background: var(--subtle); height: 32px; color: var(--muted); border: 1px solid transparent; }
.fgp-tokens button:hover { color: var(--accent); }
.fgp-tokens button[aria-pressed=true] { color: var(--accent); background: var(--tint); border-color: var(--accent); }
.fgp-right { display: flex; min-width: 0; flex-direction: column; gap: 20px; }
.fgp-preview { overflow: hidden; }
.fgp-preview-header {
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 0 20px;
  height: 62px; border-bottom: 1px solid var(--line);
}
.fgp-live { width: 8px; height: 8px; margin: 0 3px; background: #0bb77f; border-radius: 50%; box-shadow: 0 0 0 4px var(--tint); }
.fgp-widths button { font: 550 12px var(--mono); }
.fgp-preview-tools { justify-content: flex-end; gap: 6px; }
.fgp-preview-tools button { border-color: transparent; color: var(--muted); }
.fgp-preview-tools button[aria-pressed=true] { color: var(--accent); background: var(--tint); }
.fgp-canvas {
  position: relative; height: clamp(320px, 25cqw, 390px); display: flex; justify-content: center;
  padding: 53px 4.5% 42px max(55px, 6%); background-color: var(--plot);
  background-image: radial-gradient(var(--dot) .9px, transparent 1px); background-size: 16px 16px;
}
.fgp-expanded { display: flex; flex-direction: column; position: fixed; inset: 14px; z-index: 999; box-shadow: 0 0 0 100vmax #08191480; }
.fgp-expanded .fgp-canvas { flex: 1; min-height: 0; }
.fgp-frame { position: relative; max-width: 100%; min-width: 0; }
.fgp-frame::before { content: ''; position: absolute; inset: -5px; border: 1px dashed var(--guide); border-radius: 10px; pointer-events: none; }
.fgp-axis {
  position: absolute; display: flex; align-items: center; gap: 10px; color: var(--accent);
  font: 550 11px/1.2 var(--sans); white-space: nowrap;
}
.fgp-axis i { background: currentColor; position: relative; flex: 1; opacity: .7; }
.fgp-axis i::after { content: ''; position: absolute; border: solid currentColor; border-width: 1.5px 1.5px 0 0; width: 6px; height: 6px; }
.fgp-x { top: -34px; height: 18px; inset-inline: 0; }
.fgp-x i { height: 1px; }
.fgp-x i::after { right: 0; top: -2.5px; transform: rotate(45deg); }
.fgp-y { left: -36px; width: 18px; inset-block: 0; flex-direction: column; }
.fgp-y span { writing-mode: vertical-rl; letter-spacing: 2px; }
.fgp-y i { width: 1px; }
.fgp-y i::after { bottom: 0; left: -2.5px; transform: rotate(135deg); }
.fgp-reverse i { transform: rotate(180deg); order: -1; }
.fgp-cross { color: var(--cross); }
.fgp-tracks { gap: 0; justify-content: space-around; overflow: hidden; }
.fgp-tracks span { text-align: center; flex: 1; font: 11px var(--mono); letter-spacing: 0; }
.fgp-tracks span + span { border-inline-start: 1px solid var(--guide); }
.fgp-no-guides .fgp-axis, .fgp-no-guides .fgp-frame::before { display: none; }
.fgp-size { position: absolute; right: 16px; bottom: 11px; font: 11px/1.4 var(--mono); color: var(--muted); background: var(--plot); }
.fgp-stage { container-type: inline-size; width: 100%; height: 100%; overflow: auto; padding: 8px; scrollbar-width: thin; }
.fgp .fgp-tile {
  --tile: #c4f2e2; --outline: #6bceb0; --number: #08775b;
  position: relative; display: block; min-width: 0; min-height: 0; max-width: 100%; max-height: 100%;
  border-radius: 10px; border: 1px solid var(--outline); background: var(--tile); color: var(--number);
}
.fgp-tile:nth-child(5n+2) { --tile: #dceafe; --outline: #97bdf6; --number: #3565aa; }
.fgp-tile:nth-child(5n+3) { --tile: #eae1ff; --outline: #c3abf6; --number: #7554b8; }
.fgp-tile:nth-child(5n+4) { --tile: #ffe7cb; --outline: #f6bb76; --number: #a65b1f; }
.fgp-tile:nth-child(5n+5) { --tile: #ffdfeb; --outline: #f5a9c6; --number: #ae456e; }
@supports (color: light-dark(white, black)) {
  .fgp .fgp-tile {
    background: light-dark(var(--tile), color-mix(in srgb, var(--number) 53%, var(--surface)));
    color: light-dark(var(--number), var(--tile));
    border-color: light-dark(var(--outline), color-mix(in srgb, var(--outline) 65%, var(--surface)));
  }
}
.fgp-tile::before { content: ''; display: block; width: clamp(66px, 13cqw, 132px); aspect-ratio: 1; max-width: 100%; max-height: 100%; }
.fgp-tile span {
  display: grid; place-items: center; position: absolute; inset: 0; overflow: hidden;
  font: 650 clamp(14px, 2.8cqw, 27px)/1 var(--mono); letter-spacing: -.05em;
}
.fgp .fgp-tile:hover { transform: translateY(-2px); }
.fgp .fgp-tile[aria-pressed=true] { outline: 2px solid var(--accent); outline-offset: 2px; z-index: 1; }
.fgp-tile[aria-pressed=true]::after {
  content: ''; position: absolute; inset: -7px; pointer-events: none;
  --handle: radial-gradient(circle, var(--surface) 2px, var(--accent) 2.5px 3.5px, transparent 4px);
  background: var(--handle) top left, var(--handle) bottom left, var(--handle) top right, var(--handle) bottom right;
  background-size: 8px 8px; background-repeat: no-repeat;
}
.fgp-output { container: fgp-code / inline-size; background: var(--code); border-radius: 15px; color: #e3ebf0; overflow: hidden; min-width: 0; }
.fgp-code-header { height: 57px; padding-inline: 20px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #ffffff1c; }
.fgp-formats { height: 100%; display: flex; align-items: stretch; gap: 24px; }
.fgp-formats button { position: relative; border-radius: 0; padding-inline: 3px; font-size: 13px; color: #a9b6bf; }
.fgp-formats button:hover { color: white; }
.fgp-formats [aria-pressed=true] { color: #68e4bb; }
.fgp-formats [aria-pressed=true]::after { content: ''; position: absolute; inset: auto 0 -1px; height: 2px; background: currentColor; }
.fgp-code-actions { gap: 10px; }
.fgp-code-actions button { padding: 0 12px; height: 32px; font-size: 12px; }
.fgp-code-actions .fgp-download { color: #d8e2e5; border: 1px solid #ffffff36; }
.fgp-code-actions .fgp-download:hover { background: #ffffff12; }
.fgp-code-actions .fgp-icon { width: 15px; height: 15px; }
.fgp-code-actions .fgp-primary { min-width: 94px; background: #078768; }
.fgp-code-actions .fgp-primary:hover { background: #059b76; }
.fgp-output pre { padding: 17px 22px 19px; overflow: auto; min-height: 231px; max-height: 365px; scrollbar-width: thin; }
.fgp-output code { display: block; font: 13px/22px var(--mono); background: transparent; color: inherit; white-space: pre; }
.fgp-line::before { display: inline-block; content: attr(data-line); width: 18px; margin-right: 24px; text-align: right; user-select: none; color: #79909c; }
.fgp-key { color: #99c8ff; }
.fgp-value { color: #f2c892; }
.fgp-selector { color: #75e1bc; }
.fgp-markup { color: #cdb8ff; }
.fgp-comment { color: #9fb1bb; }
.fgp-output[data-format=tailwind] code { white-space: pre-wrap; overflow-wrap: anywhere; color: #94e8ce; line-height: 2; }
.fgp-fallback { padding: 0 22px 18px; color: #b3c3cf; font-size: 12px; }
.fgp-notice {
  position: fixed; z-index: 1001; bottom: 24px; left: 50%; transform: translateX(-50%);
  color: white; background: #162f29; border-radius: 9px; padding: 10px 17px;
  box-shadow: 0 6px 18px #091d1640; text-align: center; max-width: 90%;
}
@container fgp (max-width: 1140px) {
  .fgp-presets { gap: 9px; }
  .fgp .fgp-preset { height: 82px; flex-direction: column; gap: 6px; }
  .fgp-workspace, .fgp-right { gap: 14px; }
  .fgp-widths button { padding-inline: 9px; }
}
@container fgp (max-width: 945px) {
  .fgp-workspace { grid-template-columns: 286px minmax(0, 1fr); }
  .fgp-inspector { padding: 15px; }
  .fgp-select select { padding-left: 8px; font-size: 12px; }
  .fgp-preview-header, .fgp-code-header { padding-inline: 13px; }
  .fgp-preview-header { grid-template-columns: 1fr auto; height: auto; padding-block: 11px; row-gap: 9px; }
  .fgp-widths { grid-row: 2; grid-column: span 2; }
  .fgp-widths button { flex: 1; }
  .fgp-canvas { padding-right: 20px; }
  .fgp-subtitle { display: none; }
}
@container fgp (max-width: 760px) {
  .fgp-bar { height: 60px; }
  .fgp-brand, .fgp-tools { gap: 7px; }
  .fgp-mark { width: 32px; height: 32px; }
  .fgp h1 { font-size: 18px; }
  .fgp-status { display: none; }
  .fgp .fgp-tool { padding-inline: 8px; }
  .fgp-main { padding-block: 14px; }
  .fgp-presets { grid-template-columns: repeat(3,minmax(0,1fr)); margin-bottom: 14px; gap: 7px; }
  .fgp .fgp-preset { height: 69px; font-size: 12px; gap: 4px; }
  .fgp-workspace { grid-template-columns: minmax(0,1fr); }
  .fgp-right { display: contents; }
  .fgp-inspector { display: contents; }
  .fgp-modes { order: -2; margin: 0; background: var(--surface); border: 1px solid var(--line); }
  .fgp-preview { order: -1; }
  .fgp-inspector > h2, .fgp-item-heading { margin: 0; padding: 14px 16px 0; border: 0; }
  .fgp-inspector > :not(.fgp-modes) { background: var(--surface); }
  .fgp-inspector > :is(h2,.fgp-item-heading) { border-radius: 12px 12px 0 0; }
  .fgp-fields, .fgp-tokens { padding: 14px 16px; margin: -14px 0 0; }
  .fgp-fields { border-radius: 0 0 12px 12px; }
  .fgp-tokens { grid-template-columns: repeat(6,minmax(0,1fr)); padding-bottom: 8px; }
  .fgp-canvas { height: 272px; padding: 46px 17px 36px 43px; }
  .fgp-y { left: -31px; }
  .fgp-x { top: -31px; }
  .fgp-widths button { padding-inline: 4px; }
  .fgp-label, .fgp-select select { font-size: 13px; }
  .fgp-tile span { font-size: 15px; }
  .fgp-code-header { padding-inline: 12px; }
  .fgp-output pre { padding-inline: 12px; }
  .fgp-line::before { margin-right: 14px; }
}
@container fgp (max-width: 480px) {
  .fgp .fgp-tool span, .fgp .fgp-tool svg:last-child { display: none; }
  .fgp-presets .fgp-preset { white-space: normal; font-size: 11px; }
  .fgp-widths button { gap: 4px; }
  .fgp-select { width: 54%; }
  .fgp-inspector .fgp-label, .fgp-select select { font-size: 12px; }
  .fgp-output code { font-size: 12px; }
}
@container fgp (max-width: 360px) {
  .fgp-main, .fgp-bar { padding-inline: 9px; }
  .fgp-widths .fgp-icon { display: none; }
  .fgp-presets .fgp-preset { height: 78px; padding-inline: 3px; }
  .fgp-field { flex-wrap: wrap; }
  .fgp-inspector .fgp-label { font-size: 11px; }
  .fgp-select select { font-size: 11px; padding-right: 16px; }
  .fgp-select .fgp-icon { right: 4px; }
  .fgp-tile span { font-size: 11px; }
  .fgp-mark { display: none; }
}
@container fgp-code (max-width: 590px) {
  .fgp-formats { gap: 12px; }
  .fgp-code-actions { gap: 5px; }
  .fgp-code-actions .fgp-download { padding-inline: 8px; }
  .fgp-code-actions .fgp-download span { display: none; }
}
@container fgp-code (max-width: 470px) {
  .fgp-code-actions .fgp-primary { min-width: 0; padding-inline: 9px; }
  .fgp-code-actions button span, .fgp-formats .fgp-icon { display: none; }
}
@container fgp-code (max-width: 335px) {
  .fgp-code-header { padding-inline: 7px; }
  .fgp-formats { gap: 6px; }
  .fgp-formats button { padding-inline: 2px; font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .fgp button { transition: none; }
  .fgp :is(.fgp-tile,.fgp-preset):hover, .fgp button:not(:disabled):active { transform: none; }
}
`;

export function injectLayoutStyles(doc) {
  let entry = stylesByDocument.get(doc);
  if (!entry) {
    const node = doc.createElement('style');
    node.setAttribute('data-flexbox-grid-playground', '');
    node.textContent = styles;
    doc.head.append(node);
    entry = { node, count: 0 };
    stylesByDocument.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.node.remove();
      stylesByDocument.delete(doc);
    }
  };
}
