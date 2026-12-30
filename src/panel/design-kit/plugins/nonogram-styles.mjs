import { landscape, leaves, vista } from './nonogram-art.mjs';

const sheets = new WeakMap();
const dark = `
  color-scheme: dark;
  --sky: #0d1617; --wash: #102522; --mist: .34;
  --paper: #1b2b29; --card: #213733; --tile: #223a36;
  --text: #ebeee1; --jade: #96e2bc; --soft: #abc3b7; --gold: #dfbd84;
  --edge: #38534b; --rule: #38514b; --faint: #304740;
  --select: #224c3f; --select-edge: #7ed4ab; --clue: #263f39;
  --done: #78958a; --cell: #182b29; --line: #496960; --outline: #82b49e;
  --ink: linear-gradient(145deg, #94debb, #50ac90 70%, #41987f);
  --pencil: #81918f; --glow: #19342e; --shadow: #060e0d42;
  --hover: #2f5148; --stamp: #dc7964; --art: .59;
`;

const css = `
.nj-app {
  color-scheme: light;
  --sky: #f6f4e9; --wash: #dceae0; --mist: .57;
  --paper: #fffdf6; --card: #fffef9; --tile: #fffef7ed;
  --text: #193e35; --jade: #126653; --soft: #597268; --gold: #a47b41;
  --edge: #dddccc; --rule: #e2e5d8; --faint: #e9eee5;
  --select: #e2f1e5; --select-edge: #237963; --clue: #eaf1e7;
  --done: #829d8c; --cell: #fffcf4; --line: #aec4b9; --outline: #568374;
  --ink: linear-gradient(145deg, #3f987d, #207760 60%, #176853);
  --pencil: #b0b9b6; --glow: #fffdf4; --shadow: #294e3d15;
  --hover: #edf5e8; --stamp: #b94e38; --art: .92;
  --serif: 'Songti SC', STSong, 'Noto Serif CJK SC', 'Source Han Serif SC', SimSun, serif;
  --solid: linear-gradient(135deg,#237e67,#10604f);
  position: relative; isolation: isolate; container: jade / inline-size;
  width: 100%; min-width: 0; min-height: 100%; overflow: clip;
  display: flex; align-items: center; justify-content: center;
  font: 15px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  color: var(--text); text-align: left;
  background: radial-gradient(ellipse at 50% 28%, var(--glow), transparent 67%),
    linear-gradient(168deg,var(--sky) 45%,var(--wash));
}
@media (prefers-color-scheme:dark) {
  .nj-app:not(:is(.light, [data-theme=light], [data-color-scheme=light]) .nj-app) { ${dark} }
}
:is(.dark, [data-theme=dark], [data-color-scheme=dark]) .nj-app { ${dark} }
.nj-app, .nj-app *, .nj-app *::before, .nj-app *::after { box-sizing:border-box; }
.nj-app [hidden] { display: none !important; }
.nj-app::before, .nj-app::after {
  content:''; position:absolute; z-index:-1; pointer-events:none;
  background-repeat:no-repeat; background-size:100% 100%;
}
.nj-app::before { inset:0; background-image:${landscape}; opacity:var(--mist); }
.nj-app::after { top:-2%; left:clamp(-265px, 50% - 760px, -2%); width:340px; aspect-ratio:340/275; background-image:${leaves}; opacity:.42; }
.nj-app :is(h1,h2,p) { margin:0; padding:0; color:inherit; }
.nj-app h1,.nj-app h2 { font-family:var(--serif); font-weight:bold; line-height:1.24; }
.nj-app svg { width:1.24em; height:1.24em; flex:none; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
.nj-app button {
  margin:0; padding:0; min-width:0; min-height:0; cursor:pointer; touch-action:manipulation;
  appearance:none; background:none; border:none; border-radius:11px; color:inherit;
  display:flex; align-items:center; justify-content:center; gap:7px; white-space:nowrap;
  font:inherit; line-height:1.2; font-weight:600; text-align:center; letter-spacing:.04em;
  transition:transform .16s, opacity .16s;
}
.nj-app button:disabled { cursor:default; opacity:.42; }
.nj-app button:focus-visible { outline:3px solid var(--gold); outline-offset:3px; }
.nj-app button:active:not(:disabled) { transform:scale(.96); }
.nj-content { width:min(936px,94%); padding-block:clamp(22px,4vh,56px); }
.nj-header, .nj-brand, .nj-name, .nj-collection, .nj-title, .nj-caption, .nj-amount, .nj-tip { display:flex; align-items:center; }
.nj-header { gap:14px; padding:0 2px; }
.nj-brand { gap:14px; margin-right:auto; }
.nj-sprite { display:block; flex:none; width:44px; aspect-ratio:1; background:center/contain no-repeat; }
.nj-brand .nj-sprite { width:60px; }
.nj-name { gap:9px; }
.nj-name h1 { font-size:36px; font-weight:800; letter-spacing:.13em; }
.nj-seal { font:600 12px/1 var(--serif); writing-mode:vertical-rl; padding:3px 2px; letter-spacing:.1em; color:#fffae9; background:var(--stamp); border-radius:3px; transform:rotate(3deg); }
.nj-subtitle { margin:4px 0 0 2px; font:600 11px/1.3 Georgia, serif; color:var(--jade); letter-spacing:.37em; }
.nj-app .nj-collection { gap:8px; min-height:38px; margin-right:9px; font-size:14px; color:var(--soft); }
.nj-collection b { color:var(--jade); font-variant-numeric:tabular-nums; }
.nj-collection svg { font-size:16px; }
.nj-collection::after { content:''; width:7px; height:7px; border:solid currentColor; border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg); transition:transform .16s; }
.nj-collection[aria-expanded=true]::after { transform:translateY(2px) rotate(225deg); }
.nj-app .nj-collection[aria-expanded=true] { color:var(--jade); }
.nj-app :is(.nj-daily,.nj-help,.nj-close) { height:44px; padding-inline:19px; font-size:15px; border:1px solid var(--edge); background:var(--tile); box-shadow:0 2px 4px var(--shadow); }
.nj-app :is(.nj-daily,.nj-close,.nj-mode[aria-pressed=true]) { color:#fffef3; border-color:#116551; background:var(--solid); box-shadow:0 4px 9px #195d4921, inset 0 1px #ffffff21; }
.nj-daily[aria-pressed=true] { outline:2px solid var(--gold); outline-offset:3px; }
.nj-gallery { display:grid; grid-template-columns:repeat(8,minmax(0,1fr)); gap:12px; padding-block:26px 20px; }
.nj-app .nj-tile {
  position:relative; flex-direction:column; gap:7px; height:96px; border-radius:15px;
  border:1px solid var(--edge); background:var(--tile); color:var(--soft);
  letter-spacing:.09em; font-size:14px; box-shadow:0 3px 7px var(--shadow);
}
.nj-app .nj-tile[aria-pressed=true] {
  background:var(--select); border-color:var(--select-edge); color:var(--jade);
  box-shadow:inset 0 0 0 1px var(--select-edge),0 4px 10px var(--shadow);
}
.nj-badge { position:absolute; top:5px; right:6px; width:17px; height:17px; border-radius:50%; display:none; place-items:center; background:#258063; color:white; }
.nj-badge svg { width:14px; height:14px; stroke-width:3; }
.nj-lit .nj-badge { display:grid; }
.nj-silhouette { width:42px; aspect-ratio:1; mask:center/contain no-repeat; background:linear-gradient(var(--outline), var(--done)); opacity:.58; }
.nj-gallery.nj-expanded .nj-tile { flex-direction:column; gap:7px; height:126px; letter-spacing:.02em; font-size:14px; }
.nj-expanded .nj-thumbnail { width:40px; }
.nj-expanded .nj-best { color:var(--soft); font-size:12px; font-weight:400; font-variant-numeric:tabular-nums; letter-spacing:0; }
.nj-expanded .nj-lit .nj-best { color:var(--jade); }
.nj-panel {
  display:grid; grid-template-columns:56% 44%; align-items:stretch;
  border-radius:24px; background:var(--paper); border:1px solid var(--edge);
  box-shadow:0 15px 42px var(--shadow), 0 2px 5px var(--shadow); overflow:hidden;
}
.nj-play { grid-area:1/1; align-self:center; padding:clamp(22px,4cqi,40px); user-select:none; }
.nj-paper { container-type:inline-size; }
.nj-matrix {
  --gutter:15.5cqi; --gap:2cqi; --digit:5.2cqi;
  display:grid; grid-template-columns:var(--gutter) minmax(0,1fr);
  grid-template-rows:var(--gutter) auto; gap:var(--gap);
}
.nj-matrix.nj-large { --gutter:17cqi; --digit:3.39cqi; }
.nj-board, .nj-rows { display:grid; grid-template-rows:repeat(var(--n), minmax(0,1fr)); }
.nj-row, .nj-columns { display:grid; grid-template-columns:repeat(var(--n), minmax(0,1fr)); }
.nj-rows, .nj-columns { gap:0; }
.nj-corner { display:grid; place-items:center; }
.nj-corner i { width:28%; aspect-ratio:1; transform:rotate(45deg); color:var(--gold); box-shadow:0 0 0 1.4px currentColor; display:grid; place-items:center; }
.nj-corner i::before { content:''; width:49%; height:49%; background:currentColor; box-shadow:-2.85cqi 0,2.85cqi 0,0 -2.85cqi,0 2.85cqi; }
.nj-clue {
  position:relative; display:flex; align-items:center; justify-content:center;
  font:bold var(--digit)/1.07 'Segoe UI',Arial,sans-serif; gap:.4em;
  color:var(--text); background:var(--clue); border-radius:1.7cqi;
}
.nj-columns .nj-clue { flex-direction:column; gap:.12em; margin-inline:.55cqi; }
.nj-matrix:not(.nj-large) .nj-clue:has(span:nth-child(3)) { font-size:3.94cqi; }
.nj-rows .nj-clue { margin-block:.55cqi; }
.nj-large .nj-clue { border-radius:1.1cqi; }
.nj-large .nj-columns .nj-clue { margin-inline:.27cqi; }
.nj-large .nj-rows .nj-clue { margin-block:.27cqi; }
.nj-large:has(.nj-clue span:nth-child(5)) { --gutter:19cqi; }
.nj-large .nj-columns .nj-clue:has(span:nth-child(5)) { font-size:3cqi; gap:.06em; }
.nj-matrix { --guide: inset 0 0 0 1.5px var(--outline); }
${Array.from({ length: 10 }, (_, i) => `
.nj-matrix:has(.nj-row:nth-child(${i + 1}) .nj-cell:hover) .nj-rows .nj-clue:nth-child(${i + 1}),
.nj-matrix:has(.nj-cell:nth-child(${i + 1}):hover) .nj-columns .nj-clue:nth-child(${i + 1}),
.nj-matrix:has(.nj-board:focus-visible .nj-row:nth-child(${i + 1}) .nj-cursor) .nj-rows .nj-clue:nth-child(${i + 1}),
.nj-matrix:has(.nj-board:focus-visible .nj-cursor:nth-child(${i + 1})) .nj-columns .nj-clue:nth-child(${i + 1})
`).join(',')} { box-shadow:var(--guide); }
.nj-clue.nj-done { color:var(--done); background:var(--faint); }
.nj-done::after { content:''; position:absolute; right:.32em; bottom:.42em; width:.49em; height:.27em; transform:rotate(-45deg); border:solid var(--select-edge); border-width:0 0 .09em .09em; }
.nj-board {
  aspect-ratio:1; min-width:0; width:100%; touch-action:none; cursor:crosshair;
  box-shadow:0 0 0 2px var(--outline); background:var(--cell); outline:none; border-radius:1.4cqi;
  overflow:hidden; -webkit-tap-highlight-color:transparent;
}
.nj-board[aria-readonly=true] { cursor:default; }
.nj-cell { position:relative; min-width:0; }
.nj-cell:not(:last-child) { border-right:1px solid var(--line); }
.nj-row:not(:last-child) .nj-cell { border-bottom:1px solid var(--line); }
.nj-large .nj-cell:nth-child(5) { border-right:2px solid var(--outline); }
.nj-large .nj-row:nth-child(5) .nj-cell { border-bottom:2px solid var(--outline); }
.nj-cell::before { content:''; position:absolute; pointer-events:none; }
.nj-cell[data-state=filled]::before, .nj-ink, .nj-sample {
  inset:3%; border-radius:10%; background:var(--ink);
  box-shadow:inset 0 1px 2px #ffffff52, inset 0 -2px 3px #063f3529;
}
.nj-cell[data-state=cross]::before {
  width:48%; height:48%; inset:26%; color:var(--pencil);
  background:linear-gradient(45deg,transparent 46%,currentColor 47% 53%,transparent 54%),
    linear-gradient(-45deg,transparent 46%,currentColor 47% 53%,transparent 54%);
}
.nj-cell:not([data-state=blank])::before { animation:nj-ink .16s ease-out; }
.nj-board:focus-visible .nj-cursor::after { content:''; position:absolute; inset:1px; border:3px solid #d79a40; border-radius:9%; pointer-events:none; }
.nj-side {
  position:relative; margin-block:clamp(24px,4cqi,40px); padding-inline:clamp(24px,4cqi,42px);
  border-left:1px solid var(--rule); display:flex; flex-direction:column; justify-content:space-between; gap:18px;
}
.nj-side::before { content:''; width:9px; height:9px; position:absolute; left:-5px; top:50%; background:var(--gold); transform:rotate(45deg); box-shadow:0 0 0 5px var(--paper); opacity:.75; }
.nj-heading { position:relative; isolation:isolate; padding:5px 0; }
.nj-heading::after {
  content:''; position:absolute; z-index:-1; width:88%; right:-11%; top:-28%; height:165%; opacity:var(--art);
  background:${vista} right center/contain no-repeat;
  mask-image:linear-gradient(90deg, transparent 16%, black 76%),linear-gradient(black 40%, transparent 98%); mask-composite:intersect;
}
.nj-level { display:flex; align-items:center; gap:10px; font-size:14px; font-weight:600; color:var(--gold); letter-spacing:.1em; }
.nj-level::after { content:''; width:38px; height:1px; background:linear-gradient(90deg,currentColor,transparent); }
.nj-title { gap:12px; margin-top:7px; }
.nj-title h2 { font-size:clamp(24px,3.3cqi,32px); letter-spacing:.09em; }
.nj-size { background:var(--clue); color:var(--jade); font-size:13px; padding:2px 8px; line-height:1.5; border-radius:6px; white-space:nowrap; font-weight:600; }
.nj-stats { display:grid; grid-template-columns:1fr 1fr; row-gap:15px; }
.nj-stat + .nj-stat { padding-left:22%; border-left:1px solid var(--rule); }
.nj-caption { color:var(--soft); gap:6px; font-size:14px; }
.nj-stat strong { display:block; margin-top:5px; font:600 30px/1.18 'Segoe UI',Arial,sans-serif; letter-spacing:.025em; font-variant-numeric:tabular-nums; }
.nj-amount { align-items:baseline; gap:8px; }
.nj-total { font-size:17px; color:var(--soft); }
.nj-track { grid-column:1/-1; height:6px; border-radius:20px; overflow:hidden; background:var(--faint); }
.nj-bar { height:100%; border-radius:inherit; transform-origin:left; background:linear-gradient(90deg,#268368,#69b892); transition:transform .25s; }
.nj-modes { display:grid; grid-template-columns:1fr 1fr; gap:4px; padding:5px; border-radius:15px; background:var(--faint); }
.nj-app .nj-mode { height:46px; font-size:16px; gap:10px; color:var(--soft); }
.nj-mode svg { width:24px; height:24px; stroke-width:2.4; }
.nj-ink { display:block; width:16px; height:16px; border-radius:3px; }
.nj-mode[aria-pressed=true] .nj-ink { background:#f3fff2; }
.nj-actions { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px; margin-top:16px; }
.nj-actions button { height:47px; border:1px solid var(--edge); box-shadow:0 2px 3px var(--shadow); background:var(--card); font-size:14px; font-weight:500; }
.nj-actions svg { color:var(--jade); font-size:16px; }
.nj-actions .nj-hint svg { color:var(--gold); }
.nj-options, .nj-share-heading { display:flex; justify-content:space-between; align-items:center; }
.nj-options { margin-top:10px; }
.nj-options button { min-height:34px; gap:8px; font-size:13px; font-weight:500; color:var(--soft); }
.nj-options .nj-share { color:var(--jade); }
.nj-auto-cross::before { content:''; width:34px; height:20px; border-radius:12px; background:var(--line); }
.nj-app .nj-auto-cross { position:relative; }
.nj-auto-cross::after { content:''; position:absolute; left:3px; width:14px; height:14px; border-radius:50%; background:white; box-shadow:0 1px 3px #193e3538; transition:transform .18s; }
.nj-auto-cross[aria-checked=true]::before { background:var(--solid); }
.nj-auto-cross[aria-checked=true]::after { transform:translateX(14px); }
.nj-foot { min-height:76px; }
.nj-tips { padding-top:18px; border-top:1px solid var(--rule); color:var(--soft); font-size:13px; }
.nj-tip { gap:12px; white-space:nowrap; line-height:1.7; }
.nj-tip:last-child { margin-top:9px; }
.nj-touch { display:none; text-align:center; }
.nj-tip svg { font-size:16px; }
.nj-tip span + span::before { content:'·'; margin-right:12px; color:var(--gold); }
.nj-completion { display:flex; gap:12px; align-items:center; min-height:74px; padding:12px; border-radius:14px; background:var(--select); animation:nj-finish .34s ease-out; }
.nj-thumbnail { display:grid; grid-template-columns:repeat(var(--n),1fr); width:42px; aspect-ratio:1; flex:none; }
.nj-pixel { background:var(--accent); }
.nj-result { margin-right:auto; }
.nj-result strong { display:block; font-size:15px; }
.nj-result span { font-size:12px; color:var(--soft); }
.nj-app .nj-next { font-size:13px; flex-direction:row-reverse; gap:4px; color:var(--jade); min-height:36px; }
.nj-live { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
.nj-dialog { color:var(--text); background:var(--paper); border:1px solid var(--edge); padding:28px; border-radius:20px; width:min(90vw,400px); box-shadow:0 16px 44px #05271f38; }
.nj-dialog::backdrop { background:#092b2666; }
.nj-dialog p { margin-top:16px; line-height:1.8; }
.nj-edition { color:var(--gold); font-size:13px; letter-spacing:.08em; margin-bottom:6px; }
.nj-example { display:flex; align-items:center; justify-content:center; gap:4px; margin-top:20px; }
.nj-example strong { margin-right:7px; letter-spacing:.26em; }
.nj-example i { display:grid; width:32px; height:32px; place-items:center; font-style:normal; }
.nj-empty { border-radius:4px; border:1px solid var(--line); }
.nj-dialog .nj-close { margin:24px auto 0; width:100%; }
.nj-share-panel { width:min(94vw,460px); max-width:calc(100% - 16px); padding:clamp(16px,4vw,28px); }
.nj-share-heading .nj-dismiss { width:34px; height:34px; border-radius:50%; background:var(--faint); color:var(--soft); }
.nj-dismiss span { display:none; }
.nj-field-title, .nj-feedback { font-size:13px; color:var(--soft); margin:20px 0 7px; }
.nj-field { display:grid; grid-template-columns:minmax(0,1fr) 72px; gap:10px; }
.nj-field input { font:14px/1.4 Consolas,monospace; color:var(--text); background:var(--card); border:1px solid var(--edge); border-radius:9px; min-width:0; height:42px; padding:0 10px; }
.nj-field input:focus { outline:2px solid var(--select-edge); outline-offset:1px; }
.nj-field input[readonly] { background:var(--clue); color:var(--jade); }
.nj-field button { height:42px; color:var(--jade); border:1px solid var(--outline); font-size:14px; }
.nj-field .nj-import { color:#fffef3; background:var(--solid); border-color:#116551; }
.nj-feedback { margin:14px 0 0; min-height:1.5em; color:var(--jade); }
@media (max-width:420px) {
  .nj-field { grid-template-columns:minmax(0,1fr); }
  .nj-field input { font-size:clamp(11px,3.9vw,14px); padding-inline:6px; }
}
@keyframes nj-ink { from { opacity:.4; transform:scale(.73); } }
@keyframes nj-finish { from { opacity:0; transform:translateY(7px); } }
@media (hover:hover) {
  .nj-app button:not(:disabled):not([aria-pressed=true]):hover { transform:translateY(-2px); }
  .nj-app :is(.nj-tile,.nj-help,.nj-actions button):not(:disabled):hover { border-color:var(--outline); color:var(--jade); }
  .nj-board[aria-readonly=false] .nj-cell:hover { background:var(--hover); }
}
@media (max-height:790px) {
  .nj-content { width:min(896px,94%); padding-block:18px; }
  .nj-gallery { padding-block:18px 16px; }
  .nj-app .nj-tile { height:84px; gap:4px; }
}
@container jade (max-width:930px) {
  .nj-play { padding:3cqi; }
  .nj-side { padding-inline:3cqi; margin-block:3cqi; gap:14px; }
  .nj-tip { gap:8px; font-size:12px; }
  .nj-tip span + span::before { margin-right:8px; }
  .nj-actions { margin-top:12px; gap:7px; }
  .nj-actions button { gap:4px; }
  .nj-gallery { gap:8px; }
  .nj-heading::after { right:-8%; }
}
@container jade (max-width:760px) {
  .nj-content { max-width:590px; padding-block:20px; }
  .nj-header { gap:9px; }
  .nj-brand { gap:8px; }
  .nj-brand .nj-sprite { width:44px; }
  .nj-name h1 { font-size:26px; }
  .nj-subtitle { font-size:9px; letter-spacing:.28em; }
  .nj-seal { font-size:10px; }
  .nj-app .nj-collection { gap:5px; margin-right:2px; font-size:12px; }
  .nj-collection span { display:none; }
  .nj-app :is(.nj-help,.nj-daily) { height:38px; padding-inline:11px; font-size:13px; }
  .nj-gallery { gap:6px; padding-block:18px 12px; }
  .nj-gallery.nj-expanded { grid-template-columns:repeat(4,minmax(0,1fr)); }
  .nj-gallery.nj-expanded .nj-tile { height:106px; font-size:13px; gap:6px; }
  .nj-app .nj-tile { height:72px; font-size:12px; gap:3px; border-radius:10px; }
  .nj-tile .nj-sprite { width:34px; }
  .nj-badge { top:-3px; right:-3px; width:15px; height:15px; }
  .nj-panel { padding:20px; grid-template-columns:1fr 1fr; align-items:center; gap:18px 0; border-radius:18px; }
  .nj-side { display:contents; }
  .nj-side::before,.nj-heading::after,.nj-level::after { display:none; }
  .nj-heading { grid-area:1/1; padding:0; }
  .nj-level { font-size:12px; }
  .nj-title { margin-top:3px; gap:8px; }
  .nj-title h2 { font-size:21px; }
  .nj-size { font-size:11px; padding:2px 6px; }
  .nj-stats { grid-area:1/2; align-self:center; row-gap:5px; }
  .nj-stat strong { font-size:20px; margin:0; }
  .nj-stat + .nj-stat { padding-left:18%; }
  .nj-caption { font-size:11px; gap:4px; }
  .nj-track { height:4px; }
  .nj-total { font-size:13px; }
  .nj-amount { gap:4px; }
  .nj-play { grid-area:2/1/3/-1; padding:1px; width:100%; max-width:430px; justify-self:center; }
  .nj-tools { grid-area:3/1/4/-1; }
  .nj-foot { grid-area:4/1/5/-1; min-height:0; }
  .nj-tips { display:flex; flex-wrap:wrap; justify-content:space-evenly; gap:5px; padding-top:12px; }
  .nj-tip:last-child { margin:0; }
  .nj-app .nj-mode, .nj-actions button { height:41px; }
  .nj-options { margin-top:6px; margin-bottom:-7px; }
}
@container jade (max-width:510px) {
  .nj-content { padding-block:14px; }
  .nj-header { gap:6px; padding:0; }
  .nj-brand { gap:6px; }
  .nj-name { gap:4px; }
  .nj-name h1 { font-size:22px; letter-spacing:.06em; }
  .nj-subtitle { font-size:8px; letter-spacing:.16em; }
  .nj-brand .nj-sprite { width:36px; }
  .nj-seal { font-size:8px; }
  .nj-help span,.nj-collection::after { display:none; }
  .nj-app .nj-help { width:33px; height:33px; border-radius:50%; }
  .nj-help svg { width:17px; height:17px; }
  .nj-app .nj-daily { height:34px; padding-inline:9px; font-size:12px; gap:5px; }
  .nj-gallery { grid-template-columns:repeat(4, minmax(0,1fr)); padding-top:14px; }
  .nj-app .nj-tile { height:42px; flex-direction:row; gap:6px; }
  .nj-tile .nj-sprite { width:27px; }
  .nj-panel { padding:15px; gap:16px 0; }
  .nj-title h2 { font-size:19px; }
  .nj-app .nj-mode { font-size:14px; height:38px; }
  .nj-ink { width:14px; height:14px; }
  .nj-actions { margin-top:10px; }
  .nj-tip:last-child { display:none; }
}
@container jade (max-width:370px) {
  .nj-brand .nj-sprite,.nj-collection b { display:none; }
  .nj-app .nj-collection { width:30px; }
  .nj-gallery.nj-expanded { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .nj-gallery.nj-expanded .nj-tile { height:72px; display:grid; grid-template-columns:38px auto; gap:3px 8px; align-content:center; }
  .nj-expanded :is(.nj-thumbnail,.nj-silhouette) { width:36px; grid-row:span 2; }
  .nj-expanded .nj-best { font-size:11px; }
  .nj-panel { padding:12px; }
  .nj-app .nj-tile { gap:3px; }
  .nj-title { gap:4px; }
  .nj-title h2 { font-size:17px; letter-spacing:0; }
  .nj-stat strong { font-size:16px; }
  .nj-total, .nj-size { font-size:11px; }
  .nj-stat + .nj-stat { padding-left:10%; }
  .nj-completion { padding:8px; gap:6px; }
  .nj-next span { display:none; }
}
@container jade (max-width:280px) {
  .nj-daily svg,.nj-size,.nj-gallery:not(.nj-expanded) .nj-tile span,.nj-actions svg,.nj-tip svg,.nj-seal { display:none; }
  .nj-tip { font-size:10px; gap:4px; }
  .nj-tip span + span::before { margin-right:4px; }
  .nj-header { flex-wrap:wrap; }
}
@media (pointer:coarse) {
  .nj-tips .nj-tip { display:none; }
  .nj-touch { display:block; }
}
@media (prefers-reduced-motion:reduce) {
  .nj-app *, .nj-app *::before, .nj-app *::after { animation:none !important; transition:none !important; }
}
`;

export function injectNonogramStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-mini-nonogram-jade', '');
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
