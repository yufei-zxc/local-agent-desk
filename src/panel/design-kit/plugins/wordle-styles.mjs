const documents = new WeakMap();

export function injectWordleStyles(doc) {
  let record = documents.get(doc);
  if (!record) {
    const style = doc.createElement('style');
    style.id = 'mini-wordle-zh-styles';
    style.textContent = css;
    doc.head.appendChild(style);
    record = { style, refs: 0 };
    documents.set(doc, record);
  }
  record.refs++;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    if (--record.refs === 0) {
      record.style.remove();
      documents.delete(doc);
    }
  };
}

const css = `
.mw-app {
  --ink:#173e35; --muted:#506f65; --accent:#087e5c; --soft:#d8f5e6;
  --surface:#fff; --panel:#ffffffcf; --line:#c6e2d6; --rim:#b4d5c8;
  --green:#159664; --gold:#f1b542; --gray:#708885; --control:#ffffffad;
  --sky:linear-gradient(180deg,#d9f6f0 0%,#eafbf1 48%,#fffad9 90%);
  --shade:0 3px 0 #3b73560f,0 6px 14px #25603c08;
  position:relative; isolation:isolate; overflow:auto; container:mw / inline-size;
  display:flex; width:100%; height:100%; color:var(--ink); background:var(--sky);
  font:500 15px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  -webkit-tap-highlight-color:transparent; color-scheme:light;
}
.mw-app[data-theme="dark"] {
  --ink:#edfff8; --muted:#aec9c2; --accent:#67e2b2; --soft:#194638;
  --surface:#1c2b30; --panel:#18282cef; --line:#34494b; --rim:#3c5352;
  --green:#159260; --gold:#bf831c; --gray:#4c6067; --control:#1b3035dc;
  --sky:linear-gradient(180deg,#0c1218,#111f26 65%,#16403e);
  --shade:0 3px 0 #020a0c44,0 6px 14px #0001; color-scheme:dark;
}
.mw-app *, .mw-app { box-sizing:border-box }
.mw-app [hidden] { display:none!important }
.mw-app button {
  appearance:none; display:inline-flex; align-items:center; justify-content:center;
  margin:0; padding:0; border:0; background:none; color:inherit; font:inherit;
  cursor:pointer; user-select:none; touch-action:manipulation;
}
.mw-app button:focus-visible { outline:3px solid var(--accent); outline-offset:3px }
.mw-app button:active { transform:translateY(2px) }
.mw-app svg { flex:none; width:20px; height:20px }
.mw-app canvas { image-rendering:pixelated }
.mw-scene { position:absolute; inset:0; width:100%; height:100%; z-index:-1; pointer-events:none }
.mw-wrap {
  --space:clamp(5px,0.9vh,9px); --gap:clamp(4px,1.25cqw,7px);
  --tile:min(15.2cqw,clamp(38px,6.7vh,65px)); --key-h:clamp(36px,5.65vh,55px);
  width:min(550px,94%,max(496px,65vh)); margin:auto;
  padding:clamp(12px,2vh,36px) 0 clamp(22px,4vh,56px);
}
.mw-header, .mw-brand, .mw-tools, .mw-bar-line, .mw-numbers, .mw-stat, .mw-legend, .mw-sample,
.mw-dialog-head, .mw-actions, .mw-result-line { display:flex; align-items:center }
.mw-header, .mw-bar-line, .mw-dialog-head { justify-content:space-between }
.mw-header { margin:0 1px clamp(11px,1.8vh,20px) }
.mw-brand { gap:10px }
.mw-app .mw-title { margin:0; color:var(--ink); font-family:inherit;
  font-size:28px; line-height:1.25; font-weight:900; letter-spacing:1.5px }
.mw-sprout { width:50px; height:auto }
.mw-tools { gap:10px }
.mw-app .mw-icon {
  width:39px; height:39px; border-radius:12px; background:var(--control);
  border:1px solid var(--line); box-shadow:0 2px 0 #124d2c0a;
}
.mw-bar {
  position:relative; z-index:2; min-height:clamp(54px,6.5vh,58px); padding:8px 15px 8px 10px;
  background:var(--panel); border:1px solid var(--line); border-radius:16px; box-shadow:var(--shade);
  font-size:14px; white-space:nowrap;
}
.mw-modes { position:relative }
.mw-app .mw-mode, .mw-app .mw-menu-item {
  gap:7px; height:36px; padding:0 11px; font-weight:700; border-radius:10px;
}
.mw-app .mw-mode, .mw-menu-item[aria-pressed="true"] { color:var(--accent); background:var(--soft) }
.mw-mode svg, .mw-menu-item svg { width:16px; height:16px }
.mw-mode svg:last-child { width:14px }
.mw-mode[aria-expanded="true"] svg:last-child { transform:rotate(180deg) }
.mw-menu {
  position:absolute; left:-4px; top:calc(100% + 9px); padding:6px;
  background:var(--surface); border:1px solid var(--line); border-radius:13px;
  box-shadow:0 10px 28px #102b2330;
}
.mw-app .mw-menu-item { display:flex; width:100%; justify-content:flex-start; padding:0 14px }
.mw-categories {
  display:flex; gap:clamp(3px,1cqw,8px); align-items:center; margin-top:7px; padding-top:7px;
  border-top:1px solid var(--line); font-size:clamp(12px,3cqw,13px); color:var(--muted);
}
.mw-categories span { padding:0 5px; font-weight:600 }
.mw-app .mw-category { flex:1; height:30px; border-radius:9px; font-weight:650 }
.mw-app .mw-category[aria-pressed="true"] { color:var(--accent); background:var(--soft) }
.mw-numbers { gap:16px }
.mw-stat { gap:6px; color:var(--muted); font-size:13px }
.mw-stat b { font-size:16px; font-weight:750; color:var(--ink); font-variant-numeric:tabular-nums }
.mw-flame { width:17px; height:20px }
.mw-trophy { width:20px; height:19px }
.mw-app .mw-toggle { gap:9px; font-size:13px; font-weight:600; color:var(--muted) }
.mw-switch { width:34px; height:20px; border-radius:14px; background:var(--rim); padding:3px }
.mw-switch:before {
  content:''; display:block; width:14px; height:14px; border-radius:50%; background:white;
  box-shadow:0 1px 3px #1f483534; transition:transform .16s ease-out;
}
.mw-toggle[aria-checked="true"] { color:var(--accent) }
.mw-toggle[aria-checked="true"] .mw-switch { background:var(--green) }
.mw-toggle[aria-checked="true"] .mw-switch:before { transform:translateX(14px) }
.mw-play { outline:none; margin-top:clamp(16px,2.7vh,32px); user-select:none }
.mw-wrap[data-mode="random"] .mw-play { margin-top:clamp(12px,2vh,22px) }
.mw-board { width:max-content; margin:auto; cursor:text }
.mw-row { display:flex; gap:var(--space) }
.mw-row + .mw-row { margin-top:var(--space) }
.mw-cell {
  width:var(--tile); height:var(--tile); display:grid; place-items:center;
  background:var(--surface); border:2px solid var(--line); border-radius:clamp(8px,1.3vh,12px);
  box-shadow:0 2px 0 #2a765a17; color:var(--ink); position:relative;
  font:800 calc(var(--tile) * .53)/1 ui-rounded,"Trebuchet MS",system-ui,sans-serif;
}
.mw-cell[data-mark="filled"] { border-color:var(--accent); animation:mw-pop .12s ease-out }
.mw-cell[data-mark="cursor"] {
  border-color:var(--green); box-shadow:0 0 0 3px #27bd801a,0 2px 0 #21775620;
}
.mw-play:focus .mw-cell[data-mark="cursor"]:after {
  content:''; height:46%; width:2px; background:var(--green); animation:mw-caret 1.1s steps(2) infinite;
}
.mw-legend {
  justify-content:center; gap:clamp(14px,5cqw,30px); height:clamp(42px,6.7vh,68px);
  font-size:13px; font-weight:600; color:var(--muted);
}
.mw-sample { gap:7px }
.mw-sample i { width:14px; height:14px; border-radius:4px }
.mw-keyboard { display:grid; gap:calc(var(--gap) + 1px) }
.mw-key-row { display:flex; justify-content:center; gap:var(--gap) }
.mw-app .mw-key {
  flex:1 1 0; height:var(--key-h); min-width:0; background:var(--surface);
  border:1px solid var(--line); border-radius:10px; box-shadow:0 3px 0 var(--rim);
  font:750 clamp(15px,3.8cqw,19px)/1 ui-rounded,"Trebuchet MS",system-ui,sans-serif;
}
.mw-key-row:nth-child(2) { padding:0 calc((100% + var(--gap)) / 20) }
.mw-app .mw-key[data-key="Backspace"], .mw-app .mw-key[data-key="Enter"] { flex:1.58 }
.mw-app .mw-key[data-key="Enter"], .mw-app .mw-primary {
  background:#129769; color:#fff; border-color:#129769; box-shadow:0 3px 0 #097854;
}
.mw-key svg { width:23px; height:23px }
.mw-app [data-mark="correct"] { --tile-color:var(--green) }
.mw-app [data-mark="present"] { --tile-color:var(--gold) }
.mw-app [data-mark="absent"] { --tile-color:var(--gray) }
.mw-app :is([data-mark="correct"],[data-mark="present"],[data-mark="absent"]) {
  background:var(--tile-color); border-color:var(--tile-color); color:white;
  box-shadow:inset 0 -2px 0 #102c2414,0 2px 0 #102c2426;
}
.mw-app[data-theme="light"] [data-mark="present"] { color:#49330a }
.mw-reveal { animation:mw-flip .42s ease-out both; animation-delay:calc(var(--i) * 70ms) }
@keyframes mw-flip {
  0% { transform:rotateX(-85deg); opacity:0 }
  65% { transform:rotateX(9deg); opacity:1 }
  100% { transform:rotateX(0); opacity:1 }
}
@keyframes mw-pop { 50% { transform:scale(1.07) } }
@keyframes mw-caret { 50% { opacity:0 } }
.mw-result, .mw-dialog {
  border-radius:18px; background:var(--surface); border:1px solid var(--line); box-shadow:var(--shade);
}
.mw-result {
  text-align:center; padding:12px 16px; min-height:calc(3 * var(--key-h) + 2 * var(--gap) + 2px);
  display:flex; flex-direction:column; justify-content:center; gap:10px;
}
.mw-result-summary { display:grid; grid-template-columns:1fr 1fr; align-items:center }
.mw-outcome { display:grid; justify-items:center; gap:4px }
.mw-result-title { font-size:clamp(12px,3.3cqw,15px); font-weight:700; color:var(--accent) }
.mw-result-line { flex-direction:column; font-size:13px; color:var(--muted); user-select:text }
.mw-answer { letter-spacing:3px; font-size:24px; font-weight:850; line-height:1.15; color:var(--ink) }
.mw-average {
  background:var(--soft); color:var(--accent); border-radius:12px; padding:2px 10px;
  font-size:12px; font-weight:700; font-variant-numeric:tabular-nums;
}
.mw-mini-chart {
  display:grid; gap:3px; padding:0 clamp(8px,3cqw,20px); border-left:1px solid var(--line);
  color:var(--muted); font-variant-numeric:tabular-nums;
}
.mw-mini-chart .mw-dist { margin:0; gap:6px; font-size:12px; line-height:1.12 }
.mw-mini-chart .mw-meter { height:7px }
.mw-mini-chart [aria-current="true"] { color:var(--accent); font-weight:800 }
.mw-mini-chart [aria-current="true"] .mw-fill { background:var(--accent) }
.mw-actions { justify-content:center; gap:10px }
.mw-app .mw-action {
  border-radius:10px; font-size:14px; font-weight:650; padding:10px 15px; gap:6px;
}
.mw-app .mw-secondary { background:var(--soft); color:var(--accent) }
.mw-app .mw-action svg { width:17px; height:17px }
.mw-overlay {
  position:absolute; z-index:4; inset:0; display:grid; place-items:center;
  padding:14px; background:#0d302d55;
}
.mw-dialog { width:min(100%,380px); padding:22px; box-shadow:0 16px 54px #0d372f33 }
.mw-dialog-head { margin-bottom:20px; font-size:20px; font-weight:800 }
.mw-app .mw-close { width:32px; height:32px; border-radius:50%; color:var(--muted); background:var(--soft) }
.mw-dialog p { margin:12px 0; color:var(--muted); font-size:14px; line-height:1.75 }
.mw-help-row { display:flex; align-items:center; gap:12px; margin:14px 0; font-size:14px }
.mw-help-row b { display:grid; place-items:center; border-radius:7px; width:34px; height:34px; font-size:18px }
.mw-summary { display:flex; justify-content:space-between; margin-bottom:22px }
.mw-summary div { text-align:center; font-size:13px; color:var(--muted) }
.mw-summary b { display:block; font-size:23px; color:var(--ink) }
.mw-dist { display:flex; gap:10px; align-items:center; margin-top:9px; font-size:13px }
.mw-meter { flex:auto; border-radius:5px; overflow:hidden; background:var(--soft); height:12px }
.mw-fill { height:100%; background:var(--green); border-radius:inherit }
.mw-notice {
  position:absolute; z-index:3; top:24%; left:50%; transform:translateX(-50%);
  background:var(--ink); color:var(--surface); border-radius:12px; padding:10px 16px;
  font-size:14px; font-weight:600; white-space:nowrap; pointer-events:none;
}
@media (hover:hover) {
  .mw-app :is(.mw-icon,.mw-menu-item,.mw-category,.mw-key:not([data-mark]):not([data-key="Enter"])):hover {
    background:var(--soft); border-color:var(--rim); color:var(--accent);
  }
  .mw-app :is(.mw-action,.mw-mode,.mw-key[data-key="Enter"]):hover { opacity:.85 }
}
@container mw (max-width:510px) {
  .mw-wrap { --space:clamp(4px,1.65cqw,8px) }
  .mw-brand { gap:6px }
  .mw-app .mw-title { font-size:23px }
  .mw-sprout { width:42px }
  .mw-tools { gap:7px }
  .mw-app .mw-icon { width:35px; height:35px; border-radius:11px }
  .mw-bar { padding:7px; min-height:50px }
  .mw-app .mw-mode { font-size:13px; padding:0 7px; gap:4px; height:32px }
  .mw-numbers { gap:9px }
  .mw-stat { font-size:12px; gap:3px }
  .mw-stat b { font-size:14px }
  .mw-app .mw-toggle { gap:5px; font-size:12px }
  .mw-legend { font-size:12px }
  .mw-sample { gap:5px }
  .mw-sample i { width:12px; height:12px }
  .mw-app .mw-key { border-radius:7px }
  .mw-actions { gap:6px }
  .mw-app .mw-action { padding:9px; font-size:13px }
}
@container mw (max-width:374px) {
  .mw-stat span { display:none }
}
@container mw (max-width:414px) {
  .mw-app .mw-action svg { display:none }
  .mw-result { padding:10px 5px }
}
@container mw (max-width:340px) {
  .mw-mode svg:first-child, .mw-stat canvas { display:none }
  .mw-app .mw-title { font-size:20px }
  .mw-sprout { width:34px }
  .mw-numbers { gap:5px }
  .mw-legend { gap:10px }
  .mw-app .mw-action { padding:8px 6px }
}
@media (max-height:800px) {
  .mw-wrap[data-mode="random"] { --tile:min(15.2cqw,clamp(35px,6.2vh,50px)) }
  .mw-play:not([data-status="playing"]) .mw-legend { display:none }
  .mw-result { margin-top:14px }
}
@media (max-height:650px) {
  .mw-wrap { padding:8px 0 12px }
  .mw-categories { margin-top:4px; padding-top:4px }
  .mw-categories .mw-category { height:26px }
  .mw-result { padding:8px 5px; margin-top:10px; gap:6px }
  .mw-mini-chart { gap:1px }
  .mw-outcome { gap:1px }
  .mw-answer { font-size:21px }
}
@media (prefers-reduced-motion:reduce) {
  .mw-app *, .mw-app *:before, .mw-app *:after { animation:none!important; transition:none!important }
}
`;
