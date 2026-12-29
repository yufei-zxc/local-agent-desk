const sheets = new WeakMap();

const light = `
  color-scheme: light;
  --ic4-bg: #f3f7f6;
  --ic4-card: #fff;
  --ic4-soft: #f5f8f7;
  --ic4-ink: #162d29;
  --ic4-label: #526761;
  --ic4-muted: #657b76;
  --ic4-line: #dfe9e5;
  --ic4-outline: #cbdad5;
  --ic4-accent: #007858;
  --ic4-fill: #008261;
  --ic4-strong: #006e52;
  --ic4-wash: #e5f7ef;
  --ic4-selected: #a1dac5;
  --ic4-net-bg: #d5f4e7;
  --ic4-net-fg: #006446;
  --ic4-net-dot: #10a77c;
  --ic4-host-bg: #e3ecff;
  --ic4-host-fg: #3159b1;
  --ic4-host-dot: #6189e5;
  --ic4-warn-bg: #fff6e4;
  --ic4-warn: #854e0c;
  --ic4-danger: #b62929;
  --ic4-shadow: 0 2px 5px #123d2b04, 0 1px 1px #123d2b04;
`;

const dark = `
  color-scheme: dark;
  --ic4-bg: #0f1315;
  --ic4-card: #191e21;
  --ic4-soft: #21282b;
  --ic4-ink: #edf5f2;
  --ic4-label: #bdcdca;
  --ic4-muted: #9aacaa;
  --ic4-line: #2e393b;
  --ic4-outline: #415153;
  --ic4-accent: #64dfb5;
  --ic4-fill: #007d5c;
  --ic4-strong: #008865;
  --ic4-wash: #163b32;
  --ic4-selected: #306e5d;
  --ic4-net-bg: #164538;
  --ic4-net-fg: #87ecc9;
  --ic4-net-dot: #35c89e;
  --ic4-host-bg: #25385b;
  --ic4-host-fg: #aac8ff;
  --ic4-host-dot: #7ba7ff;
  --ic4-warn-bg: #382d1c;
  --ic4-warn: #ffd58c;
  --ic4-danger: #ff9999;
  --ic4-shadow: 0 2px 5px #0002;
`;

const css = `
.ic4 {
  ${light}
  --ic4-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --ic4-pad: 24px;
  --ic4-gap: 18px;
  container: ic4 / inline-size;
  width: 100%; min-width: 0; min-height: 100%;
  background: var(--ic4-bg); color: var(--ic4-ink);
  font: 14px/1.5 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums; text-align: left; overflow-wrap: anywhere;
}
@media (prefers-color-scheme: dark) { .ic4 { ${dark} } }
:is(.dark, [data-theme="dark"], [data-theme="obsidian"]) .ic4 { ${dark} }
:is(.light, [data-theme="light"], [data-theme="jade"]) .ic4 { ${light} }
.ic4, .ic4 *, .ic4 *::before, .ic4 *::after { box-sizing: border-box; }
.ic4 :is(h1, h2, h3, dl, dd, dt, p) { margin: 0; padding: 0; color: inherit; }
.ic4 [hidden] { display: none !important; }
.ic4 :is(button, input, textarea, select) {
  margin: 0; min-width: 0; max-width: 100%; font: inherit; letter-spacing: inherit; color: inherit;
}
.ic4 :is(button, select, input[type=range]) { cursor: pointer; }
.ic4 button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  padding: 0; background: none; border: 0; border-radius: 6px; line-height: 1.35;
  transition: transform .12s ease, opacity .12s ease;
}
.ic4 button:active:not(:disabled) { transform: translateY(1px); }
.ic4 :disabled { cursor: default; opacity: .55; }
.ic4 :focus-visible { outline: 3px solid var(--ic4-selected); outline-offset: 2px; }
.ic4 svg {
  display: block; width: 17px; height: 17px; flex: none; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linejoin: round; stroke-linecap: round;
}
.ic4 .ic4-workspace { max-width: 1184px; margin: 0 auto; padding: 28px 28px 36px; }
.ic4 .ic4-stack { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--ic4-gap); }
.ic4 .ic4-card {
  min-width: 0; padding: var(--ic4-pad); background: var(--ic4-card);
  border: 1px solid var(--ic4-line); border-radius: 16px; box-shadow: var(--ic4-shadow);
}
.ic4 :is(.ic4-header, .ic4-between, .ic4-title-group, .ic4-actions, .ic4-heading, .ic4-legends, .ic4-target) {
  display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
}
.ic4 :is(.ic4-header, .ic4-between) { justify-content: space-between; }
.ic4 .ic4-header { position: relative; margin-bottom: 4px; gap: 14px; }
.ic4 .ic4-title-group { gap: 12px; }
.ic4 .ic4-logo {
  display: grid; place-items: center; width: 42px; height: 42px; border-radius: 12px;
  background: var(--ic4-fill); color: white; box-shadow: 0 3px 8px #00826120;
}
.ic4 .ic4-logo svg { width: 26px; height: 26px; }
.ic4 h1 { font-size: 24px; line-height: 1.3; font-weight: 720; letter-spacing: -.03em; }
.ic4 .ic4-heading { font-size: 17px; line-height: 1.5; font-weight: 680; gap: 9px; }
.ic4 .ic4-heading svg { color: var(--ic4-accent); width: 19px; height: 19px; }
.ic4 .ic4-btn {
  font-size: 13px; font-weight: 560; padding: 0 14px; min-height: 37px; background: var(--ic4-card);
  border-radius: 9px; border: 1px solid var(--ic4-outline); box-shadow: var(--ic4-shadow);
}
.ic4 .ic4-btn:not(:disabled):is(:hover, [aria-expanded=true]) {
  color: var(--ic4-accent); border-color: var(--ic4-selected); background: var(--ic4-wash);
}
.ic4 .ic4-actions svg + svg, .ic4 .ic4-actions [data-action=report] svg:last-child { width: 14px; }
.ic4 .ic4-popover {
  position: absolute; z-index: 5; top: calc(100% + 9px); right: 0; width: min(280px, 100%);
  border: 1px solid var(--ic4-line); border-radius: 13px; padding: 8px; background: var(--ic4-card);
  box-shadow: 0 10px 36px #0a302422, 0 4px 10px #0a302410; animation: ic4-appear .14s ease-out;
}
.ic4 .ic4-popover .ic4-between { padding: 6px 10px 10px; }
.ic4 .ic4-downloads { width: min(200px, 100%); }
.ic4 .ic4-history-list { max-height: min(48vh, 392px); overflow: auto; }
.ic4 .ic4-item { display: flex; padding: 10px; justify-content: space-between; width: 100%; }
.ic4 .ic4-history-list .ic4-item { font-family: var(--ic4-mono); }
.ic4 .ic4-item span { font: 12px var(--ic4-mono); color: var(--ic4-muted); }
.ic4 .ic4-clear { color: var(--ic4-accent); font-size: 13px; }
.ic4 :is(.ic4-item, .ic4-clear, .ic4-copy, .ic4-tick, .ic4-canonical):hover {
  color: var(--ic4-accent); background: var(--ic4-wash);
}

.ic4 .ic4-editor { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 32px; }
.ic4 .ic4-row { display: flex; align-items: end; gap: 10px; }
.ic4 .ic4-field { flex: 1; display: grid; gap: 8px; min-width: 0; }
.ic4 :is(.ic4-field, .ic4-caption) { font-size: 14px; font-weight: 620; }
.ic4 .ic4-text, .ic4 .ic4-select {
  width: 100%; height: 40px; border: 1px solid var(--ic4-outline); border-radius: 9px;
  background: var(--ic4-card); font: 500 15px/1.25 var(--ic4-mono); padding: 0 12px;
}
.ic4 .ic4-text::placeholder { font: 13px system-ui, sans-serif; color: var(--ic4-muted); }
.ic4 .ic4-text:focus { outline: none; border-color: var(--ic4-accent); box-shadow: 0 0 0 3px var(--ic4-wash); }
.ic4 .ic4-text[aria-invalid=true] { border-color: var(--ic4-danger); }
.ic4 .ic4-error { color: var(--ic4-danger); font-size: 13px; margin-top: 8px; }
.ic4 .ic4-entry input { font-size: 19px; height: 46px; padding: 0 15px; font-weight: 600; }
.ic4 .ic4-primary, .ic4 .ic4-primary:not(:disabled):hover {
  min-height: 46px; padding: 0 23px; font-size: 15px; color: white; border-color: transparent;
  background: var(--ic4-fill); gap: 10px;
}
.ic4 .ic4-primary:not(:disabled):hover { background: var(--ic4-strong); }
.ic4 .ic4-samples { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 13px; }
.ic4 .ic4-sample {
  padding: 5px 8px; background: var(--ic4-soft); font: 12px/1.2 var(--ic4-mono); color: var(--ic4-label);
  border: 1px solid var(--ic4-line);
}
.ic4 .ic4-sample:is(:hover, [aria-pressed=true]) {
  color: var(--ic4-accent); border-color: var(--ic4-selected); background: var(--ic4-wash);
}
.ic4 .ic4-prefixes { border-left: 1px solid var(--ic4-line); padding-left: 32px; min-width: 0; }
.ic4 .ic4-prefix {
  font: 600 16px/1.5 var(--ic4-mono); background: var(--ic4-wash); color: var(--ic4-accent);
  border-radius: 6px; padding: 1px 9px;
}
.ic4 .ic4-slider {
  display: block; width: 100%; height: 26px; margin: 15px 0 8px; padding: 0; border: none;
  appearance: none; accent-color: var(--ic4-accent);
  background: linear-gradient(to right, var(--ic4-accent) var(--ic4-progress), var(--ic4-line) var(--ic4-progress)) center/100% 6px no-repeat;
}
.ic4 .ic4-slider::-webkit-slider-thumb {
  appearance: none; width: 18px; height: 18px; background: var(--ic4-card); border: 4px solid var(--ic4-accent);
  border-radius: 50%; box-shadow: 0 1px 4px #0c3b2530;
}
.ic4 .ic4-slider::-moz-range-thumb {
  width: 10px; height: 10px; background: var(--ic4-card); border: 4px solid var(--ic4-accent);
  border-radius: 50%; box-shadow: 0 1px 4px #0c3b2530;
}
.ic4 .ic4-ticks { display: flex; justify-content: space-between; margin: 0 -4px; }
.ic4 .ic4-tick { padding: 4px; color: var(--ic4-muted); font: 12px var(--ic4-mono); }

.ic4 .ic4-badge {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; font-size: 12px;
  color: var(--ic4-accent); background: var(--ic4-wash); border-radius: 16px; font-weight: 560;
}
.ic4 .ic4-badge::before { content: ''; width: 6px; height: 6px; background: var(--ic4-net-dot); border-radius: 50%; }
.ic4 .ic4-canonical { font: 600 14px var(--ic4-mono); color: var(--ic4-accent); padding: 5px 7px; }
.ic4 .ic4-canonical svg, .ic4 .ic4-copy svg { width: 15px; height: 15px; }
.ic4 .ic4-note {
  display: flex; gap: 9px; align-items: center; flex-wrap: wrap; margin-top: 16px;
  background: var(--ic4-warn-bg); color: var(--ic4-warn); padding: 10px 12px; border-radius: 9px; font-size: 13px;
}
.ic4 .ic4-note span { flex: 1 1 180px; }
.ic4 .ic4-normalize { text-decoration: underline; text-underline-offset: 3px; font-weight: 620; }
.ic4 .ic4-metrics {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 22px 0; margin: 24px 0;
}
.ic4 .ic4-metric:not(:nth-child(4n + 1)) { padding-left: var(--ic4-pad); border-left: 1px solid var(--ic4-line); }
.ic4 .ic4-metric dt { color: var(--ic4-label); font-size: 13px; margin-bottom: 4px; }
.ic4 .ic4-metric dd { display: flex; align-items: center; gap: 5px; }
.ic4 .ic4-value { font: 600 clamp(15px, 1.73cqi, 20px)/1.4 var(--ic4-mono); letter-spacing: -.035em; }
.ic4 [data-field=usableHosts], .ic4 [data-field=network] { color: var(--ic4-accent); }
.ic4 .ic4-copy { flex: none; color: var(--ic4-muted); width: 25px; height: 25px; }
.ic4 .ic4-binary { padding-top: 20px; border-top: 1px solid var(--ic4-line); }
.ic4 .ic4-binary h3 { font-size: 14px; font-weight: 620; }
.ic4 .ic4-legends { gap: 16px; }
.ic4 .ic4-legend { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ic4-label); }
.ic4 .ic4-legend::before { content: ''; background: var(--dot); width: 9px; height: 9px; border-radius: 3px; }
.ic4 .ic4-net { --bit-bg: var(--ic4-net-bg); --bit-fg: var(--ic4-net-fg); --dot: var(--ic4-net-dot); }
.ic4 .ic4-host { --bit-bg: var(--ic4-host-bg); --bit-fg: var(--ic4-host-fg); --dot: var(--ic4-host-dot); }
.ic4 .ic4-band {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; margin-top: 17px;
  font: 600 17px var(--ic4-mono);
}
.ic4 .ic4-octet { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 4px; text-align: center; }
.ic4 .ic4-bit {
  position: relative; display: grid; place-items: center; height: 37px;
  color: var(--bit-fg); background: var(--bit-bg); border-radius: 5px;
}
.ic4 :is(.ic4-boundary, .ic4-end)::before {
  content: ''; position: absolute; top: -5px; bottom: -5px; left: -3px;
  width: 2px; background: var(--ic4-ink); border-radius: 1px;
}
.ic4 .ic4-boundary:first-child::before { left: -9px; }
.ic4 .ic4-end::before { left: auto; right: -9px; }
.ic4 .ic4-octet-value { grid-column: 1 / -1; padding-top: 5px; font-weight: 500; font-size: 13px; color: var(--ic4-muted); }

.ic4 .ic4-tools { display: grid; grid-template-columns: minmax(0, 1.23fr) minmax(0, 1fr); gap: var(--ic4-gap); }
.ic4 .ic4-target { color: var(--ic4-label); font-size: 13px; }
.ic4 .ic4-select { width: auto; height: 33px; padding: 0 8px; font-size: 14px; font-weight: 600; color: var(--ic4-ink); }
.ic4 .ic4-stats { margin: 12px 0; font-size: 13px; color: var(--ic4-muted); }
.ic4 .ic4-table-wrap { max-height: 278px; overflow: auto; border: 1px solid var(--ic4-line); border-radius: 10px; }
.ic4 table { width: 100%; border-spacing: 0; text-align: left; color: var(--ic4-label); }
.ic4 :is(th, td) { padding: 10px 12px; text-align: left; }
.ic4 :is(th, td):last-child { text-align: right; }
.ic4 th { position: sticky; top: 0; z-index: 1; font-size: 12px; font-weight: 580; background: var(--ic4-soft); }
.ic4 td { font: 13px/1.5 var(--ic4-mono); border-top: 1px solid var(--ic4-line); }
.ic4 .ic4-subnet { color: var(--ic4-accent); text-align: left; font-weight: 600; }
.ic4 .ic4-subnet:hover { text-decoration: underline; }
.ic4 .ic4-detect-block { margin-top: 20px; }
.ic4 .ic4-detect-block + .ic4-detect-block { border-top: 1px solid var(--ic4-line); padding-top: 17px; }
.ic4 .ic4-detect-block label { font-weight: 520; color: var(--ic4-label); font-size: 13px; }
.ic4 .ic4-detect-block input { color: var(--ic4-ink); }
.ic4 .ic4-check { min-height: 40px; padding: 0 18px; color: var(--ic4-accent); border-color: var(--ic4-selected); }
.ic4 .ic4-status { display: flex; align-items: start; gap: 6px; margin-top: 8px; font-size: 13px; color: var(--ic4-muted); }
.ic4 .ic4-status svg { width: 15px; height: 15px; margin-top: 2px; }
.ic4 .ic4-status.ic4-error { color: var(--ic4-danger); }
.ic4 .ic4-match { color: var(--ic4-accent); }

.ic4 .ic4-aggregate { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--ic4-pad); }
.ic4 .ic4-source, .ic4 .ic4-output { min-width: 0; }
.ic4 .ic4-output { padding-left: var(--ic4-pad); border-left: 1px solid var(--ic4-line); }
.ic4 .ic4-modes { display: flex; flex-wrap: wrap; padding: 3px; background: var(--ic4-soft); border-radius: 10px; }
.ic4 .ic4-mode { min-height: 32px; padding: 5px 11px; color: var(--ic4-label); font-size: 14px; font-weight: 620; }
.ic4 .ic4-mode[aria-pressed=true] { color: var(--ic4-accent); background: var(--ic4-card); box-shadow: 0 1px 4px #0a302420; }
.ic4 .ic4-fill { color: var(--ic4-accent); padding: 5px 0; font-size: 13px; }
.ic4 .ic4-fill:hover { text-decoration: underline; }
.ic4 .ic4-mode:hover { color: var(--ic4-accent); }
.ic4 .ic4-source textarea {
  display: block; margin-top: 14px; padding: 10px 12px; height: 116px; min-height: 94px; resize: vertical; line-height: 1.55;
}
.ic4 .ic4-range { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 14px; }
.ic4 .ic4-range label { font-size: 13px; color: var(--ic4-label); }
.ic4 .ic4-range input { color: var(--ic4-ink); }
.ic4 .ic4-issues { margin-top: 10px; max-height: 106px; overflow: auto; font-size: 13px; color: var(--ic4-danger); }
.ic4 .ic4-count { font-size: 14px; font-weight: 620; }
.ic4 .ic4-blocks { display: flex; flex-wrap: wrap; gap: 8px; max-height: 180px; overflow: auto; margin: 11px -3px 0; padding: 3px; }
.ic4 .ic4-block {
  font: 600 13px/1.4 var(--ic4-mono); padding: 7px 10px; color: var(--ic4-accent);
  background: var(--ic4-wash); border: 1px solid var(--ic4-selected); border-radius: 7px;
}
.ic4 .ic4-block:hover { border-color: var(--ic4-accent); text-decoration: underline; }
.ic4 .ic4-hint { margin-top: 8px; color: var(--ic4-muted); font-size: 13px; }

.ic4 .ic4-manual textarea { padding: 10px; height: 86px; margin-top: 10px; resize: vertical; }
.ic4 .ic4-toast {
  position: fixed; z-index: 10; left: 50%; bottom: 24px; transform: translateX(-50%);
  width: max-content; max-width: 92vw; padding: 10px 16px; border-radius: 10px;
  color: var(--ic4-card); background: var(--ic4-ink); box-shadow: 0 4px 20px #0002; pointer-events: none;
}
@keyframes ic4-appear { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) {
  .ic4 *, .ic4 *::before, .ic4 *::after { animation: none !important; transition: none !important; }
  .ic4 button:active:not(:disabled) { transform: none; }
}
@container ic4 (max-width: 980px) {
  .ic4 .ic4-workspace { --ic4-pad: 19px; --ic4-gap: 14px; padding: 20px; }
  .ic4 .ic4-editor { gap: 20px; }
  .ic4 .ic4-prefixes { padding-left: 20px; }
  .ic4 .ic4-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ic4 .ic4-metric:nth-child(odd) { padding-left: 0; border: 0; }
  .ic4 .ic4-value { font-size: 18px; }
  .ic4 :is(th, td) { padding: 9px 7px; }
}
@container ic4 (max-width: 810px) {
  .ic4 :is(.ic4-editor, .ic4-tools, .ic4-aggregate) { grid-template-columns: minmax(0, 1fr); }
  .ic4 .ic4-output { padding: var(--ic4-pad) 0 0; border: 0; border-top: 1px solid var(--ic4-line); }
  .ic4 .ic4-prefixes { padding-left: 0; border: 0; }
  .ic4 .ic4-slider { margin: 6px 0 0; }
  .ic4 .ic4-band { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container ic4 (max-width: 610px) {
  .ic4 .ic4-workspace { --ic4-pad: 15px; --ic4-gap: 12px; padding: 16px 12px; }
  .ic4 .ic4-card { border-radius: 12px; }
  .ic4 h1 { font-size: 21px; }
  .ic4 .ic4-logo { width: 36px; height: 36px; border-radius: 10px; }
  .ic4 .ic4-actions { width: 100%; }
  .ic4 .ic4-actions > button { flex: 1 1 105px; }
  .ic4 .ic4-btn { padding: 0 11px; }
  .ic4 .ic4-editor { gap: 15px; }
  .ic4 .ic4-entry input { font-size: 16px; padding: 0 9px; }
  .ic4 .ic4-samples { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ic4 .ic4-sample { padding: 7px 3px; }
  .ic4 .ic4-value { font-size: clamp(12px, 3.35cqi, 17px); }
  .ic4 .ic4-copy { width: 21px; }
  .ic4 .ic4-metric dd { gap: 2px; }
  .ic4 .ic4-metrics { margin: 18px 0; gap: 16px 0; }
  .ic4 .ic4-bit { height: 32px; font-size: 15px; }
  .ic4 .ic4-octet { gap: 3px; }
  .ic4 .ic4-band { row-gap: 12px; }
  .ic4 .ic4-legends { gap: 10px; }
  .ic4 .ic4-note { gap: 6px; }
  .ic4 .ic4-table-wrap td { font-size: 12px; letter-spacing: -.025em; }
}
@container ic4 (max-width: 425px) {
  .ic4 :is(th, td):last-child { display: none; }
  .ic4 .ic4-range { grid-template-columns: minmax(0, 1fr); }
  .ic4 .ic4-mode { padding: 5px 7px; font-size: 13px; }
  .ic4 .ic4-mode svg { display: none; }
  .ic4 .ic4-primary svg { display: none; }
  .ic4 .ic4-canonical { padding-left: 0; }
  .ic4 .ic4-metric:not(:nth-child(4n + 1)) { padding-left: 7px; }
  .ic4 .ic4-metric:nth-child(odd) { padding-left: 0; }
}
@container ic4 (max-width: 350px) {
  .ic4 .ic4-workspace { --ic4-pad: 12px; padding: 12px 8px; }
  .ic4 .ic4-metrics, .ic4 .ic4-band { grid-template-columns: minmax(0, 1fr); }
  .ic4 .ic4-metric:nth-child(n) { padding: 0; border: 0; }
  .ic4 .ic4-value { font-size: 16px; }
  .ic4 .ic4-row { flex-wrap: wrap; }
  .ic4 .ic4-row > * { flex-basis: 100%; }
  .ic4 .ic4-tick:nth-child(even) { display: none; }
}
`;

export function injectCidrStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-plugin', 'ip-cidr-subnet-calc');
    style.textContent = css;
    (doc.head ?? doc.documentElement).appendChild(style);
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
