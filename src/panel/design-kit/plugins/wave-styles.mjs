const documents = new WeakMap();

const dark = `
  color-scheme:dark;
  --page:#101617; --surface:#192123; --soft:#202a2c; --border:#303c3e; --line:#334043;
  --ink:#eff8f7; --body:#d9e4e3; --muted:#9bafaf; --icon:#b7c9c8; --faint:#8a9e9f;
  --accent:#51daba; --active:#153c35; --track:#39484a; --thumb:#1a282a;
  --code:#141d1e; --tag:#58dec0; --attr:#a3c9ff; --value:#efbd95;
  --shadow:0 2px 8px #0001;
`;

const styles = `
.swd-app {
  color-scheme:light;
  --page:#f4f7f7; --surface:#fff; --soft:#f4f7f7; --border:#dce4e4; --line:#e7edec;
  --ink:#182827; --body:#344746; --muted:#687b7a; --icon:#506362; --faint:#839491;
  --accent:#008b73; --active:#eafaf5; --track:#e4ebea; --thumb:#fff;
  --code:#f6f8f9; --tag:#048775; --attr:#486299; --value:#af5b31;
  --shadow:0 2px 5px #15393004,0 1px 2px #15393003;
  --mono:'SFMono-Regular',Consolas,'Liberation Mono',monospace;
  --pad:clamp(24px,3.6%,64px); --gap:22px;
  container:swd-shell / inline-size;
  width:100%; min-width:0; min-height:100%; isolation:isolate;
  font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;
  background:var(--page); color:var(--body); text-align:left; -webkit-font-smoothing:antialiased;
}
@media(prefers-color-scheme:dark) {
  .swd-app:not([data-theme=light] *) { ${dark} }
}
:is([data-theme=dark],.dark) .swd-app { ${dark} }
.swd-app,.swd-app *,.swd-app *::before,.swd-app *::after { box-sizing:border-box }
.swd-app [hidden] { display:none !important }
.swd-app :where(h1,h2,p,pre,hr) { margin:0 }
.swd-app :where(button,input) {
  min-width:0; min-height:0; margin:0; padding:0; color:inherit; background:none;
  font:inherit; border:none; border-radius:0; box-shadow:none; letter-spacing:normal;
}
.swd-app button {
  display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;
  gap:7px; cursor:pointer; white-space:nowrap; font-weight:500; line-height:1.25;
  transition:transform .14s ease, opacity .14s ease;
}
.swd-app button:active { transform:scale(.97) }
.swd-app :focus-visible { outline:2px solid var(--accent); outline-offset:3px }
.swd-app .swd-icon { width:18px; height:18px; flex:none; display:block }
.swd-header { border-bottom:1px solid var(--border); background:var(--surface) }
.swd-header-inner,.swd-grid {
  width:calc(100% - var(--pad) * 2); max-width:1360px; margin-inline:auto;
}
.swd-header-inner,.swd-brand,.swd-actions,.swd-toolbar,.swd-title,.swd-tools,.swd-panel-title,
.swd-row,.swd-export-bar,.swd-tabs,.swd-recipe,.swd-field,.swd-number,.swd-color { display:flex; align-items:center }
.swd-header-inner { min-height:76px; justify-content:space-between; gap:12px }
.swd-brand { gap:13px }
.swd-logo { display:block; width:40px; height:40px; flex:none }
.swd-name { font-size:21px; letter-spacing:-.5px; font-weight:700; line-height:1.35; color:var(--ink) }
.swd-actions { position:relative; gap:12px }
.swd-app :is(.swd-button,.swd-primary,.swd-square,.swd-ghost) {
  height:38px; border:1px solid transparent; border-radius:9px; padding-inline:15px;
}
.swd-app .swd-button { border-color:var(--border); background:var(--surface); box-shadow:0 1px 2px #122e2905 }
.swd-app .swd-primary { background:#008c74; color:white; font-weight:600; box-shadow:0 1px 2px #025d4b1c }
.swd-app .swd-primary:hover { background:#007c66 }
.swd-app [data-action=presets] .swd-icon:last-child { width:15px; margin-left:3px }
.swd-app .swd-square { height:32px; width:32px; color:var(--icon); padding-inline:0; border-radius:7px }
.swd-square .swd-icon { width:19px; height:19px }
.swd-app .swd-ghost { font-size:13px; color:var(--icon); height:32px; padding-inline:7px; border-radius:7px }
.swd-app :is(.swd-button,.swd-square,.swd-ghost):hover { background:var(--soft); color:var(--ink) }
.swd-app :is(.swd-square[aria-pressed=true],.swd-button[aria-expanded=true]) { background:var(--active); color:var(--accent) }
.swd-grid {
  display:grid; grid-template-columns:minmax(0,1fr) clamp(340px,28%,380px);
  grid-template-rows:auto minmax(226px,1fr); gap:var(--gap); padding-block:26px 32px;
}
.swd-preview,.swd-panel,.swd-export,.swd-recipes {
  min-width:0; background:var(--surface); border:1px solid var(--border);
  border-radius:16px; box-shadow:var(--shadow);
}
.swd-preview,.swd-export { container:swd-work / inline-size; display:flex; flex-direction:column }
.swd-preview { overflow:hidden }
.swd-toolbar { min-height:62px; gap:13px; padding:0 17px 0 23px; border-bottom:1px solid var(--line) }
.swd-title { color:var(--ink); font-size:16px; line-height:1.4; font-weight:650; gap:9px; white-space:nowrap }
.swd-title .swd-icon { width:20px; height:20px; color:var(--accent); stroke-width:2 }
.swd-live { width:8px; height:8px; background:#0bb68c; border-radius:50%; box-shadow:0 0 0 4px #0bb68c18; margin:0 3px }
.swd-dimensions {
  font:12px/1.4 var(--mono); color:var(--muted); white-space:nowrap;
  padding:4px 9px; background:var(--soft); border-radius:6px;
}
.swd-tools { margin-left:auto; gap:4px }
.swd-separator { height:17px; width:1px; background:var(--border); margin:0 6px }
.swd-preview[data-expanded=true] {
  position:fixed; inset:5%; z-index:10; box-shadow:0 0 0 100vmax #071d22a8; overflow:auto;
}
.swd-scene {
  /* Scale very tall dividers inside the mock site so dragging never moves the controls. */
  --display-height:min(var(--wave-height),calc(135px + var(--wave-height) * .25));
  display:flex; flex:1 0 auto; flex-direction:column; overflow:hidden; position:relative;
  height:clamp(395px,46cqi,430px); user-select:none;
}
.swd-sky { position:relative; flex:1 0 0; display:flex; align-items:center; min-height:0 }
.swd-hero { margin-left:8%; padding-top:4.5cqi; position:relative; z-index:1 }
.swd-headline {
  font:normal 500 clamp(28px,7.35cqi,86px)/1.1 Georgia,'Times New Roman',serif;
  white-space:nowrap; letter-spacing:-.047em;
}
.swd-headline em { font-weight:inherit; font-family:inherit; color:var(--scene-accent) }
.swd-subtitle { margin-top:clamp(7px,1.25cqi,16px); font-size:clamp(11px,1.76cqi,21px); color:inherit; opacity:.72 }
.swd-landscape { position:absolute; width:min(49%,490px); height:auto; right:0; bottom:calc(var(--display-height) * -.08); transform:translateY(36.55%); pointer-events:none }
.swd-wave { flex:none; height:var(--display-height); line-height:0 }
.swd-scene[data-position=top] .swd-landscape { width:min(39%,330px); right:5%; bottom:0; transform:translateY(9%) }
.swd-scene[data-position=top] .swd-wave { position:relative }
.swd-wave > svg,.swd-thumb > svg { display:block; position:relative; width:100%; height:100% }
.swd-bottom { position:relative; display:flex; justify-content:space-between; align-items:center; padding:0 8% 2%; height:clamp(72px,9.4cqi,108px); flex:none }
.swd-feature { display:flex; align-items:center; gap:1.65cqi; width:28% }
.swd-feature-icon { display:grid; place-items:center; width:clamp(30px,5cqi,56px); aspect-ratio:1; border-radius:28%; background:color-mix(in srgb,currentColor 10%,transparent) }
.swd-feature-icon .swd-icon { width:53%; height:53%; stroke-width:1.65 }
.swd-skeleton { display:grid; flex:1; gap:clamp(6px,1.05cqi,12px); color:#869699 }
.swd-skeleton::before,.swd-skeleton::after { content:''; background:currentColor; border-radius:10px; height:clamp(5px,1cqi,11px); opacity:.22 }
.swd-skeleton::before { width:65%; opacity:.35 }
.swd-skeleton::after { height:clamp(4px,.78cqi,9px) }
.swd-panel {
  grid-area:1/2/3/3; padding:20px 23px 23px; font-size:14px; font-weight:500;
  display:flex; flex-direction:column; justify-content:space-between;
}
.swd-panel-title,.swd-row { justify-content:space-between; gap:8px }
.swd-panel-title .swd-ghost { padding-right:0; color:var(--muted); gap:5px }
.swd-panel-title .swd-icon { width:17px; height:17px }
.swd-panel-title .swd-title .swd-icon { width:20px; height:20px }
.swd-choices,.swd-palettes,.swd-pair { display:grid; gap:9px; grid-template-columns:repeat(4,minmax(0,1fr)) }
.swd-choices { margin:16px 0 21px }
.swd-app .swd-choice {
  flex-direction:column; gap:9px; height:71px; font-size:13px; font-weight:500;
  border:1px solid var(--border); border-radius:10px; color:var(--icon);
}
.swd-choice svg { width:70%; max-width:49px; height:21px; color:var(--faint) }
.swd-app .swd-choice:hover { background:var(--soft) }
.swd-app .swd-choice[aria-pressed=true] { background:var(--active); border-color:var(--accent); color:var(--accent); font-weight:600; box-shadow:inset 0 0 0 .5px var(--accent) }
.swd-choice[aria-pressed=true] svg { color:inherit }
.swd-muted { color:var(--muted); font-size:13px; font-weight:400 }
.swd-palettes { margin:10px -3px 0; grid-template-columns:repeat(5,minmax(0,1fr)); gap:6px }
.swd-app .swd-palette { height:36px; padding:3px; border-radius:9px }
.swd-palette:hover { transform:translateY(-2px) }
.swd-palette[aria-pressed=true] { box-shadow:inset 0 0 0 2px var(--accent) }
.swd-sample { width:100%; height:100%; border-radius:6px; box-shadow:inset 0 0 0 1px #24323208 }
.swd-app .swd-rule { border:0; border-top:1px solid var(--line); margin:20px 0 }
.swd-slider + .swd-slider { margin-top:13px }
.swd-number,.swd-color {
  min-width:0; font:13px/1.25 var(--mono); color:var(--body); border-radius:7px;
  background:var(--surface); border:1px solid var(--border); height:36px; gap:6px; padding:0 10px;
}
.swd-number span { color:var(--muted); font:12px/1.2 Arial,sans-serif }
.swd-slider .swd-number { width:64px; height:26px; gap:4px; justify-content:center; padding:0 6px; background:var(--soft); border-color:transparent }
.swd-slider .swd-number input { text-align:center; width:4ch }
.swd-slider .swd-number:has(span) input { text-align:right; width:3.2ch }
.swd-number input,.swd-hex { appearance:textfield; -moz-appearance:textfield; width:100%; height:100% }
.swd-number input::-webkit-inner-spin-button,.swd-number input::-webkit-outer-spin-button { -webkit-appearance:none; margin:0 }
.swd-number:focus-within,.swd-color:focus-within { border-color:var(--accent); box-shadow:0 0 0 3px #10aa8a12 }
.swd-app :is(.swd-number input,.swd-hex,.swd-picker):focus-visible { outline:none }
.swd-app .swd-range {
  appearance:none; display:block; width:100%; height:17px; margin-top:5px;
  accent-color:var(--accent); cursor:pointer;
  --rail:linear-gradient(to right,var(--accent) var(--progress),var(--track) var(--progress));
}
.swd-range::-webkit-slider-runnable-track { background:var(--rail); border-radius:8px; height:5px }
.swd-range::-moz-range-track { background:var(--rail); border-radius:8px; height:5px }
.swd-range::-webkit-slider-thumb {
  appearance:none; width:16px; height:16px; border-radius:50%; margin-top:-5.5px;
  background:var(--thumb); border:2.5px solid var(--accent); box-shadow:0 1px 3px #15302a22;
}
.swd-range::-moz-range-thumb {
  width:11px; height:11px; background:var(--thumb); border:2.5px solid var(--accent);
  border-radius:50%; box-shadow:0 1px 3px #15302a22;
}
.swd-pair { grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px }
.swd-slider + .swd-pair { margin-top:17px }
.swd-field { flex-direction:column; align-items:stretch; gap:8px }
.swd-color { padding-left:8px; gap:9px }
.swd-app .swd-picker { flex:none; appearance:none; width:20px; height:20px; border-radius:5px; overflow:hidden; cursor:pointer; border:1px solid var(--border) }
.swd-picker::-webkit-color-swatch-wrapper { padding:0 }
.swd-picker::-webkit-color-swatch { border:none }
.swd-picker::-moz-color-swatch { border:none }
.swd-app .swd-gradient { margin-top:21px; justify-content:space-between; width:100% }
.swd-switch { width:36px; height:21px; background:var(--track); border-radius:16px; padding:3px }
.swd-switch::after { content:''; display:block; height:15px; width:15px; border-radius:50%; background:#fff; box-shadow:0 1px 3px #15302a26; transition:transform .16s ease }
.swd-gradient[aria-checked=true] .swd-switch { background:var(--accent) }
.swd-gradient[aria-checked=true] .swd-switch::after { transform:translateX(15px) }
.swd-export { padding:18px 21px 20px; gap:15px }
.swd-export-bar { gap:14px; flex-wrap:wrap }
.swd-size { font:11.5px/1.45 var(--mono); padding:3px 7px; background:var(--active); color:var(--accent); border-radius:6px }
.swd-export-bar .swd-actions { margin-left:auto; gap:10px }
.swd-export-bar :is(.swd-button,.swd-primary) { height:35px; font-size:13px; padding:0 12px; border-radius:8px }
.swd-export-bar .swd-actions .swd-icon { width:16px; height:16px }
.swd-tabs { padding:3px; background:var(--soft); border-radius:9px; gap:2px; flex-wrap:wrap }
.swd-app .swd-tab { font-size:12px; color:var(--muted); height:29px; padding:0 10px; border-radius:6px }
.swd-app .swd-tab:hover { color:var(--ink) }
.swd-app .swd-tab[aria-pressed=true] { color:var(--accent); background:var(--surface); font-weight:600; box-shadow:0 1px 4px #142e2b17 }
.swd-code-box {
  display:flex; flex-direction:column; flex:1 0 140px; height:0; overflow:hidden;
  background:var(--code); border:1px solid var(--line); border-radius:10px;
}
.swd-size-hint { color:var(--muted); padding:6px 12px; font-size:12px; border-bottom:1px solid var(--line) }
.swd-app .swd-pre {
  flex:1; min-height:0; padding:13px 0 15px;
  overflow:auto; scrollbar-width:thin; scrollbar-color:var(--border) transparent;
}
.swd-code { font:12.5px/1.85 var(--mono); counter-reset:line; display:block; min-width:100%; width:max-content; white-space:pre; background:none; padding:0 18px 0 0 }
.swd-line { display:block; counter-increment:line }
.swd-line::before {
  content:counter(line); display:inline-block; width:45px; padding-right:17px; text-align:right;
  color:var(--faint); user-select:none; position:sticky; left:0; background:var(--code);
}
.swd-tag { color:var(--tag) }
.swd-attr { color:var(--attr) }
.swd-value { color:var(--value) }
.swd-recipes {
  position:absolute; z-index:5; top:calc(100% + 10px); right:0; width:min(365px,calc(100cqi - 28px));
  max-height:70vh; overflow:auto; padding:16px; box-shadow:0 8px 32px #0d31261c;
}
.swd-recipes .swd-ghost { color:var(--accent); padding:0 3px }
.swd-transfer { margin-top:12px }
.swd-transfer .swd-pair { gap:9px }
.swd-transfer .swd-pair button { font-size:13px; height:35px; padding:0 4px; gap:5px }
.swd-transfer .swd-icon { width:15px; height:15px }
.swd-transfer .swd-rule { margin:16px 0 9px }
.swd-transfer .swd-muted { margin-bottom:13px; font-size:12px }
.swd-json {
  display:block; width:100%; min-height:96px; margin:8px 0; padding:9px; resize:vertical;
  border-radius:8px; border:1px solid var(--border); background:var(--code); color:var(--ink);
  font:12px/1.55 var(--mono); overflow-wrap:anywhere;
}
.swd-json[readonly] { min-height:64px }
.swd-import-feedback { margin:0 0 12px; font-size:13px; color:light-dark(#b43731,#ffaaa1) }
.swd-empty { color:var(--muted); text-align:center; padding:24px 0 12px; font-size:13px }
.swd-recipe { margin-top:12px; border-top:1px solid var(--line); padding-top:12px; gap:8px }
.swd-app .swd-load { flex:1; text-align:left; gap:11px; justify-content:flex-start }
.swd-load:hover { color:var(--accent) }
.swd-app [data-action=delete]:hover { color:#d3464c }
.swd-thumb { width:56px; height:38px; flex:none; border:1px solid var(--border); border-radius:6px; overflow:hidden }
.swd-info { display:grid; min-width:0; gap:5px; font-size:13px }
.swd-info > * { overflow:hidden; text-overflow:ellipsis }
.swd-info small { color:var(--muted); font-size:11px }
.swd-toast {
  position:fixed; z-index:20; bottom:28px; left:50%; transform:translateX(-50%);
  border-radius:10px; padding:11px 20px; color:white; background:#173a35; max-width:95%;
  box-shadow:0 3px 18px #10231d24; animation:swd-appear .16s ease-out;
}
@keyframes swd-appear { from { opacity:0; transform:translate(-50%,7px) } }
@media(max-height:820px) and (min-width:981px) {
  .swd-header-inner { min-height:66px }
  .swd-grid { padding-block:18px; gap:18px; grid-template-rows:auto minmax(194px,1fr) }
  .swd-panel { padding-block:15px 18px }
  .swd-choices { margin-block:11px 15px }
  .swd-app .swd-rule { margin-block:14px }
  .swd-slider + .swd-slider { margin-top:9px }
  .swd-slider + .swd-pair,.swd-app .swd-gradient { margin-top:12px }
  .swd-scene { height:clamp(365px,43cqi,400px) }
  .swd-toolbar { min-height:54px }
  .swd-app .swd-code-box { flex-basis:115px }
}
@container swd-shell (max-width:980px) {
  .swd-grid { grid-template-columns:minmax(0,1fr); grid-template-rows:auto auto auto; max-width:820px; gap:16px; padding-block:18px }
  .swd-panel { grid-area:auto; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px 24px }
  .swd-panel-title,.swd-choices,.swd-panel > .swd-row,.swd-palettes,.swd-panel > .swd-rule,.swd-gradient { grid-column:1/-1 }
  .swd-choices,.swd-palettes,.swd-slider + .swd-slider,.swd-slider + .swd-pair,.swd-app .swd-gradient,.swd-app .swd-rule { margin:0 }
  .swd-palettes { margin-top:-8px }
  .swd-pair + .swd-rule { display:none }
  .swd-header-inner { min-height:68px; max-width:820px }
}
@container swd-shell (max-width:680px) {
  .swd-grid,.swd-header-inner { width:calc(100% - 28px) }
  .swd-brand { gap:8px }
  .swd-logo { width:32px; height:32px }
  .swd-name { font-size:16px }
  .swd-header .swd-actions { gap:7px }
  .swd-header .swd-actions > button { height:34px; width:34px; padding:0 }
  .swd-header .swd-actions > button > .swd-button-text,.swd-header [data-action=presets] .swd-icon:last-child { display:none }
  .swd-panel { display:flex; padding:15px; gap:15px }
  .swd-pair { gap:10px }
  .swd-app .swd-choice { height:63px }
  .swd-app .swd-palette { height:33px }
  .swd-color { gap:6px; padding:0 6px }
  .swd-app .swd-hex { font-size:12px }
  .swd-export { padding:14px; gap:12px }
}
@container swd-work (max-width:780px) {
  .swd-export-bar { gap:12px }
  .swd-tabs { order:1; width:100% }
  .swd-app .swd-tab { flex:auto; padding:0 6px }
}
@container swd-work (max-width:664px) {
  .swd-scene { height:345px }
  .swd-toolbar { gap:8px; min-height:54px; padding:0 10px 0 15px }
  .swd-tools { gap:1px }
  .swd-separator { margin:0 3px }
}
@container swd-work (max-width:520px) {
  .swd-dimensions,.swd-tools .swd-button-text { display:none }
  .swd-title { font-size:14px; gap:7px }
  .swd-hero { margin-left:6%; padding-top:2cqi }
  .swd-landscape { width:48% }
  .swd-bottom { padding:0 6% 3%; height:60px }
  .swd-scene { height:284px; --display-height:min(calc(var(--wave-height) * .72),calc(94px + var(--wave-height) * .2)) }
  .swd-app .swd-square { width:30px }
  .swd-export-bar .swd-actions { gap:6px }
  .swd-export-bar :is(.swd-button,.swd-primary) { padding:0 8px; font-size:12px; gap:5px; height:32px }
  .swd-code { font-size:11.5px }
}
@container swd-work (max-width:398px) {
  .swd-export-bar .swd-button-text { display:none }
  .swd-size { font-size:11px; padding:3px 5px }
}
@container swd-work (max-width:320px) {
  .swd-subtitle,.swd-separator { display:none }
  .swd-headline { font-size:8.4cqi }
  .swd-app .swd-tab { font-size:11px; padding:0 4px }
}
@container swd-work (max-width:280px) {
  .swd-tabs { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) }
  .swd-export-bar .swd-title .swd-icon { display:none }
  .swd-export-bar { gap:7px }
}
@media(prefers-reduced-motion:reduce) {
  .swd-app *,.swd-app *::before,.swd-app *::after { transition:none!important; animation:none!important }
  .swd-app button:active,.swd-app .swd-palette:hover { transform:none }
}
`;

export function injectWaveStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const node = doc.createElement('style');
    node.setAttribute('data-svg-wave-divider', '');
    node.textContent = styles;
    (doc.head || doc.documentElement).appendChild(node);
    entry = { node, count: 0 };
    documents.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.node.remove();
      documents.delete(doc);
    }
  };
}
