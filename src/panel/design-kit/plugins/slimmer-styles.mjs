// 样式跟随挂载节点，既可放入普通抽屉，也可放入独立的影子根。
export const drawerStyles = `
.cs-drawer {
  --ink: #e4f1ea; --dim: #9bb8ac; --mint: #73e3b6; --gold: #eac785;
  --edge: #27473c; --deep: #071c17; --surface: #102c24;
  color-scheme: dark; color: var(--ink); background: #091f1a;
  background-image: radial-gradient(ellipse 95% 330px at 12% 0%, #16433677, transparent);
  font: 13px/1.5 system-ui, 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums; width: 100%; min-width: 0; isolation: isolate;
  container-type: inline-size;
}
.cs-drawer, .cs-drawer * { box-sizing: border-box; }
.cs-drawer [hidden] { display: none; }
.cs-drawer .cs-content { display: grid; grid-template-columns: minmax(0, 1fr); gap: 15px; padding: 16px; }
.cs-drawer :is(h2, h3, p, section, header, footer) { margin: 0; padding: 0; }
.cs-drawer :is(h2, h3) { display: flex; gap: 8px; align-items: center; color: var(--ink); line-height: 1.5; }
.cs-drawer h2 { font-size: 16px; font-weight: 650; letter-spacing: .02em; }
.cs-drawer h3 { font-size: 13px; font-weight: 650; }
.cs-drawer .muted { color: var(--dim); font-size: 12px; }
.cs-drawer .between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cs-drawer .field { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 12px; }
.cs-drawer .cs-icon { display: inline-block; position: relative; flex: none; pointer-events: none; }
.cs-drawer .cs-icon::before, .cs-drawer .cs-icon::after { content: ''; position: absolute; }
.cs-drawer .cs-emblem { width: 27px; height: 28px; margin-right: 2px; }
.cs-drawer .cs-emblem::before, .cs-drawer .cs-emblem::after {
  width: 15px; height: 15px; left: 5px; transform: scaleY(.61) rotate(45deg); border-radius: 3px;
}
.cs-drawer .cs-emblem::before { top: 9px; background: #287659; border: 1.5px solid var(--mint); }
.cs-drawer .cs-emblem::after { top: 2px; background: #123d31; border: 1.5px solid var(--gold); box-shadow: inset 0 0 0 4px #123d31, inset 0 0 0 9px var(--gold); }
.cs-drawer .cs-local { font-size: 11px; color: var(--mint); letter-spacing: .05em; }
.cs-drawer .cs-local::before { content: ''; display: inline-block; width: 6px; height: 6px; margin: 0 7px 1px 0; background: currentColor; border-radius: 50%; box-shadow: 0 0 0 4px #73e3b610; }
.cs-drawer .cs-dashboard {
  padding: 14px; border: 1px solid #427561; border-radius: 13px;
  background: linear-gradient(118deg, #194c3d, #10362d 60%, #16362b);
  box-shadow: inset 0 1px #a3f4cb12, 0 6px 15px #001a122e;
}
.cs-drawer .cs-stats { display: grid; grid-template-columns: 1fr 1fr .85fr; gap: 8px; }
.cs-drawer .cs-stats > div { min-width: 0; }
.cs-drawer .cs-stats .muted { color: #bbd7ca; }
.cs-drawer .cs-stats strong { display: block; font: 600 clamp(16px, 6cqi, 25px)/1.35 ui-monospace, monospace; letter-spacing: -.045em; overflow-wrap: anywhere; }
.cs-drawer .cs-stats > :nth-child(2) { color: var(--mint); }
.cs-drawer .cs-stats > :last-child { color: var(--gold); padding-left: 15px; border-left: 1px solid #cbb58245; }
.cs-drawer .cs-meter { display: block; width: 100%; height: 5px; margin: 11px 0; appearance: none; background: #08271f; border: 0; border-radius: 4px; overflow: hidden; }
.cs-drawer .cs-meter::-webkit-progress-bar { background: #08271f; }
.cs-drawer .cs-meter::-webkit-progress-value { background: linear-gradient(90deg, #29aa80, var(--mint)); }
.cs-drawer .cs-meter::-moz-progress-bar { background: var(--mint); }
.cs-drawer .cs-budget, .cs-drawer .cs-usage { flex-wrap: wrap; }
.cs-drawer .cs-usage { margin-bottom: 10px; color: var(--ink); font-size: 12px; }
.cs-drawer .cs-usage .muted { color: #bbd7ca; }
.cs-drawer .control {
  display: block; width: 100%; min-width: 0; height: 33px; padding: 6px 9px; margin: 0;
  border: 1px solid var(--edge); border-radius: 7px; background: var(--deep);
  font: inherit; color: var(--ink); box-shadow: none;
}
.cs-drawer .control::placeholder { color: #829d92; opacity: 1; }
.cs-drawer .cs-budget .control { width: 84px; height: 28px; padding: 3px 7px; border-color: #507261; color: var(--gold); font-weight: 600; }
.cs-drawer textarea.control { height: 106px; min-height: 76px; resize: vertical; white-space: pre-wrap; tab-size: 4; font: 12.5px/1.65 ui-monospace, monospace; }
.cs-drawer :is(button, select, summary, input[type=checkbox], .cs-checks label) { cursor: pointer; }
.cs-drawer :is(button, input, summary, textarea, select):focus-visible { outline: 2px solid var(--mint); outline-offset: 2px; }
.cs-drawer .btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; margin: 0; padding: 0; color: inherit; background: transparent; border: 0; border-radius: 7px; font: inherit; box-shadow: none; }
.cs-drawer .btn-small { height: 28px; font-size: 12px; }
.cs-drawer .btn-secondary { padding: 0 10px; color: var(--gold); border: 1px solid #92734588; background: #cfac5e0b; }
.cs-drawer .btn-secondary:hover { background: #cfac5e22; border-color: var(--gold); }
.cs-drawer .btn-primary { width: 100%; min-height: 41px; color: #152b21; font-weight: 700; border-radius: 9px; background: linear-gradient(110deg, #f2d79e, #d3ab65); box-shadow: inset 0 1px #ffeab9; }
.cs-drawer .btn-primary:hover:not(:disabled) { background: #f5d99d; }
.cs-drawer .btn:disabled { cursor: default; opacity: .58; }
.cs-drawer .cs-presets, .cs-drawer .cs-moves { display: inline-flex; align-items: center; }
.cs-drawer .cs-presets { gap: 4px; }
.cs-drawer .cs-chip { min-width: 36px; padding: 0 7px; background: #071c1780; color: #c6ded3; border: 1px solid #447260; border-radius: 16px; font-size: 11px; font-weight: 600; }
.cs-drawer .cs-chip:hover { border-color: var(--gold); }
.cs-drawer .cs-chip[aria-pressed=true] { color: #132d22; border-color: #ffe0a1; background: var(--gold); }
.cs-drawer .cs-actions { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
.cs-drawer .cs-actions .btn-secondary { font-size: 12px; }
.cs-drawer .cs-manual { margin-top: 9px; }
.cs-drawer .cs-plus, .cs-drawer .cs-cross { width: 12px; height: 12px; }
.cs-drawer .cs-cross { transform: rotate(45deg); }
.cs-drawer :is(.cs-plus, .cs-cross)::before { inset: 5px 0; background: currentColor; border-radius: 1px; }
.cs-drawer :is(.cs-plus, .cs-cross)::after { inset: 0 5px; background: currentColor; border-radius: 1px; }
.cs-drawer .cs-copy { width: 17px; height: 17px; }
.cs-drawer .cs-copy::before { inset: 4px 0 0 5px; border: 1.5px solid; border-radius: 3px; }
.cs-drawer .cs-copy::after { inset: 0 4px 4px 0; border: solid; border-width: 1.5px 0 0 1.5px; border-radius: 3px 0; }
.cs-drawer .cs-bar { margin-bottom: 9px; }
.cs-drawer .cs-count { padding: 0 6px; border-radius: 5px; color: var(--mint); background: #6df1bd14; font-size: 11px; }
.cs-drawer .cs-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; max-height: clamp(280px, 48vh, 430px); overflow-y: auto; scrollbar-width: thin; scrollbar-color: #427561 transparent; }
.cs-drawer .cs-card { background: var(--surface); border-radius: 10px; border: 1px solid var(--edge); padding: 5px 10px; }
.cs-drawer .cs-card:focus-within { border-color: #548e75; }
.cs-drawer .cs-fold { justify-content: flex-start; flex: 1; min-width: 0; padding: 6px 2px; }
.cs-drawer .cs-fold strong { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cs-drawer .cs-chevron { width: 7px; height: 7px; margin: 0 4px 0 1px; border: solid var(--dim); border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); }
.cs-drawer [aria-expanded=true] .cs-chevron, .cs-drawer details[open] .cs-chevron { transform: rotate(45deg) translateY(-1px); }
.cs-drawer .cs-moves .btn { width: 23px; }
.cs-drawer .cs-moves .btn:disabled { opacity: .28; }
.cs-drawer .cs-moves .btn:hover:not(:disabled) { background: #73e3b615; }
.cs-drawer .cs-moves .cs-chevron { margin: 0; border-color: var(--mint); }
.cs-drawer .cs-up .cs-chevron { transform: translateY(2px) rotate(225deg); }
.cs-drawer .cs-down .cs-chevron { transform: translateY(-2px) rotate(45deg); }
.cs-drawer .cs-badge { font-size: 11px; color: var(--dim); }
.cs-drawer .cs-included { color: var(--mint); }
.cs-drawer .cs-badge.cs-budget { color: var(--gold); }
.cs-drawer .cs-switch { flex: none; appearance: none; margin: 0 0 0 2px; padding: 3px; width: 29px; height: 17px; background: #42574f; border-radius: 12px; border: 0; }
.cs-drawer .cs-switch::before { content: ''; display: block; width: 11px; height: 11px; border-radius: 50%; background: var(--ink); }
.cs-drawer .cs-switch:checked { background: var(--mint); }
.cs-drawer .cs-switch:checked::before { background: #0e3528; transform: translateX(12px); }
.cs-drawer .cs-remove { color: var(--dim); width: 24px; margin-right: -4px; }
.cs-drawer .cs-remove:hover { background: #ffd1ad15; color: #ffc8a2; }
.cs-drawer .cs-editor { display: grid; grid-template-columns: minmax(0, 1fr) 91px; padding: 4px 0 6px; }
.cs-drawer .cs-editor textarea { grid-column: 1/-1; }
.cs-drawer .cs-checks { display: grid; grid-template-columns: repeat(2, 1fr); gap: 9px 12px; }
.cs-drawer .cs-checks input { margin: 0; width: 15px; height: 15px; accent-color: var(--mint); }
.cs-drawer .result { margin: 0; padding: 0; background: var(--surface); border: 1px solid var(--edge); border-radius: 9px; min-width: 0; }
.cs-drawer .result summary { padding: 10px 12px; list-style: none; }
.cs-drawer .result summary::-webkit-details-marker { display: none; }
.cs-drawer .result summary .muted { margin-left: auto; }
.cs-drawer .result textarea { height: 165px; border: 0; border-radius: 0 0 8px 8px; padding: 10px 12px; }
.cs-drawer .cs-import textarea { height: 110px; border-radius: 0; }
.cs-drawer .cs-import p { padding: 9px 12px; font-size: 11px; }
.cs-drawer .cs-import .cs-actions { padding: 0 12px 12px; grid-template-columns: 1fr 1fr; }
.cs-drawer .cs-replace { background: #17392e; border: 1px solid #37604f; }
.cs-drawer .cs-replace:hover { border-color: var(--mint); }
.cs-drawer .cs-feedback { text-align: center; font-size: 11px; margin-top: 7px; }
@container (max-width: 350px) {
  .cs-drawer .cs-content { padding: 10px; gap: 12px; }
  .cs-drawer .cs-dashboard { padding: 10px; }
  .cs-drawer .cs-stats > :last-child { padding-left: 8px; }
  .cs-drawer .cs-stats strong { font-size: 16px; }
  .cs-drawer .cs-row { gap: 5px; }
  .cs-drawer .cs-budget .control { width: 70px; }
  .cs-drawer .cs-presets { gap: 3px; }
  .cs-drawer .cs-chip { min-width: 30px; padding: 0 5px; }
  .cs-drawer .cs-actions .btn { font-size: 12px; }
  .cs-drawer .cs-actions .btn-secondary { padding: 0 6px; }
}
`;
