const documents = new WeakMap();

// A small, static contour drawing for the result strip, with no network requests.
const contours = Array.from({ length: 24 }, (_, i) =>
  `<path d="M0 ${80 + i * 4}C190 ${-75 + i * 12} 260 ${270 - i * 9} 460 ${84 - i * 4}S730 ${-10 + i * 9} 850 ${80 + i * 6}"/>`).join('');
const drawing = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 850 160" fill="none" stroke="#46e6b6" stroke-width=".85">${contours}</svg>`);

const styles = `
.rcb {
  color-scheme: light;
  --rb-canvas: light-dark(#f4f8f7, #0e1415);
  --rb-card: light-dark(#fff, #192122);
  --rb-soft: light-dark(#f7faf9, #141c1c);
  --rb-stroke: light-dark(#dfe8e5, #303e3d);
  --rb-faint: light-dark(#edf2f0, #263332);
  --rb-text: light-dark(#192e2a, #e6f2ee);
  --rb-body: light-dark(#384e4a, #c1d2cd);
  --rb-dim: light-dark(#697e79, #98aba6);
  --rb-brand: light-dark(#008761, #51e1b1);
  --rb-green: light-dark(#e5f8ef, #143d33);
  --rb-warning: light-dark(#975314, #ffbd82);
  --rb-wash: light-dark(#fff6e9, #3b2e22);
  --rb-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --rb-shadow: 0 2px 5px #103a3004, 0 5px 18px #103a3004;
  container: regex-builder / inline-size;
  width: 100%; min-height: 100%; height: 100%; overflow: auto; position: relative;
  color: var(--rb-text); background: var(--rb-canvas); text-align: left;
  font: 14px/1.55 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) { .rcb { color-scheme: dark } }
:where([data-theme='obsidian'], [data-theme='obsidian-black'], [data-theme='dark'], .dark, .theme-dark) .rcb { color-scheme: dark }
:where([data-theme='jade'], [data-theme='emerald'], [data-theme='light'], .light, .theme-light) .rcb { color-scheme: light }
.rcb[data-theme='dark'] { color-scheme: dark }
.rcb[data-theme='light'] { color-scheme: light }
.rcb, .rcb *, .rcb *::before, .rcb *::after { box-sizing: border-box }
.rcb [hidden] { display: none !important }
.rcb :is(h1,h2,p,ol) { padding: 0; margin: 0; font: inherit; color: inherit }
.rcb :is(button,textarea,select,input) { margin: 0; color: inherit; font: inherit; letter-spacing: normal }
.rcb code { font-family: var(--rb-mono); border: 0; padding: 0; background: none; color: inherit }
.rcb svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8;
  stroke-linecap: round; stroke-linejoin: round; flex: none; pointer-events: none }
.rcb .rb-button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none;
  padding: 0; background: transparent; border: 0; border-radius: 7px; box-shadow: none; color: var(--rb-dim);
  cursor: pointer; line-height: 1.4; white-space: nowrap; font-weight: 500; transition: transform .15s, opacity .15s }
.rcb .rb-button:disabled { opacity: .32; cursor: default }
.rcb .rb-button:active:not(:disabled) { transform: scale(.96) }
.rcb .rb-button:hover:not(:disabled) { color: var(--rb-brand) }
.rcb :is(button,textarea,input,select):focus-visible { outline: 2px solid #16bc8a; outline-offset: 2px }
.rcb .rb-header { border-bottom: 1px solid var(--rb-stroke); background: var(--rb-card) }
.rcb :is(.rb-toolbar,.rb-main) { width: 100%; max-width: 1392px; margin-inline: auto; padding-inline: clamp(20px, 3.8cqw, 56px) }
.rcb .rb-toolbar { display: flex; align-items: center; min-height: 76px; gap: 22px }
.rcb .rb-brand { display: flex; align-items: center; gap: 12px; white-space: nowrap }
.rcb .rb-brand h1 { font-size: 21px; font-weight: 720; letter-spacing: .5px }
.rcb .rb-logo { display: grid; place-items: center; width: 39px; height: 39px; border-radius: 12px;
  color: white; background: linear-gradient(140deg, #14bd8e, #008663); box-shadow: 0 3px 7px #05896320 }
.rcb .rb-logo svg { width: 26px; height: 26px; stroke-width: 1.65 }
.rcb .rb-tabs { display: flex; gap: 34px; margin-left: clamp(16px, 3cqw, 56px); align-self: stretch }
.rcb .rb-tabs .rb-button { position: relative; padding: 0 3px; gap: 9px; color: var(--rb-body); font-size: 15px; border-radius: 0 }
.rcb .rb-tabs .rb-button[aria-selected=true] { color: var(--rb-brand); font-weight: 650 }
.rcb .rb-tabs [aria-selected=true]::after { content: ''; background: var(--rb-brand); height: 3px;
  position: absolute; bottom: -1px; inset-inline: 0; border-radius: 3px 3px 0 0 }
.rcb .rb-help-button { margin-left: auto; font-size: 13px }
.rcb .rb-theme { width: 34px; height: 34px; color: var(--rb-body); background: var(--rb-soft); border: 1px solid var(--rb-stroke); border-radius: 10px }
.rcb .rb-main { padding-block: 28px 38px }
.rcb .rb-help { margin-bottom: 20px }
.rcb .rb-help p { margin-top: 8px; color: var(--rb-body) }
.rcb :is(.rb-shortcuts,.rb-recipes,.rb-exports) { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 13px }
.rcb .rb-shortcuts { justify-content: space-between; margin-bottom: 16px; gap: 12px 22px }
.rcb .rb-recipes > svg { color: var(--rb-brand) }
.rcb .rb-recipes strong { margin-right: 4px; font-weight: 600 }
.rcb .rb-recipes .rb-button { padding: 7px 12px; border: 1px solid var(--rb-stroke); color: var(--rb-body); background: var(--rb-card) }
.rcb .rb-recipes .rb-button:hover { border-color: var(--rb-brand); background: var(--rb-green) }
.rcb .rb-exports { gap: 4px 16px }
.rcb .rb-exports .rb-button { min-height: 30px; color: var(--rb-body) }
.rcb .rb-exports [data-action=json] { padding-left: 16px; border-left: 1px solid var(--rb-stroke); border-radius: 0 }
.rcb .rb-exports [data-action=import] { color: var(--rb-brand); font-weight: 600 }
.rcb .rb-import { margin-bottom: 16px }
.rcb .rb-import .rb-heading { margin-bottom: 12px }
.rcb .rb-import .rb-load { margin-right: 0; padding-inline: 10px }
.rcb .rb-output { display: flex; align-items: center; justify-content: space-between; gap: 26px; isolation: isolate;
  position: relative; overflow: hidden; min-height: 134px; padding: 26px 32px; border-radius: 17px;
  color: #f1fffa; background: linear-gradient(112deg, #102825 0%, #0b3530 62%, #0e302e 100%);
  box-shadow: 0 5px 12px #0c48340a, inset 0 0 0 1px #77debc14 }
.rcb .rb-output::before, .rcb .rb-output::after { content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none }
.rcb .rb-output::before { background: radial-gradient(#8aefcd33 .85px, transparent 1px) 0 0 / 17px 17px;
  mask-image: linear-gradient(90deg, transparent 5%, #000 65%, transparent) }
.rcb .rb-output::after { background: url('data:image/svg+xml,${drawing}') 68% center / 77% auto no-repeat;
  opacity: .23; mask-image: linear-gradient(90deg, transparent 18%, #000 51%, transparent 83%) }
.rcb .rb-expression { min-width: 0; flex: 1 }
.rcb .rb-output-label { display: flex; align-items: center; gap: 9px; color: #c1d9d3; font-size: 14px; font-weight: 500 }
.rcb .rb-output-label svg { color: #55e9b5; width: 19px; height: 19px }
.rcb .rb-pattern { display: block; margin-top: 11px; font-size: clamp(23px, 2.4cqw, 30px); font-weight: 600;
  letter-spacing: .4px; line-height: 1.35; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 7em; overflow: auto }
.rcb .rb-delimiter { color: #8fb3ae; font-weight: 400 }
.rcb .rb-placeholder { font-size: 17px; font-weight: 500; color: #bfdbd4 }
.rcb .rb-flag-text { color: #5eefbf }
.rcb .rb-output-actions, .rcb .rb-flags { display: flex; align-items: center; flex: none }
.rcb .rb-flags { color: #bcd2ce; gap: 7px; padding-right: 24px; margin-right: 24px; position: relative; font-size: 13px }
.rcb .rb-flags::after { content: ''; position: absolute; right: 0; height: 24px; width: 1px; background: #e7fff938 }
.rcb .rb-flags > span { margin-right: 5px }
.rcb .rb-flags .rb-button { width: 33px; height: 33px; background: #ffffff0d; border: 1px solid #ffffff33;
  color: #e4f4f0; font: 500 16px var(--rb-mono) }
.rcb .rb-flags .rb-button:is([aria-pressed=true],:hover:not(:disabled)) { color: #60efbf; border-color: #40dea69e; background: #13c08429 }
.rcb .rb-copy { padding: 0 19px; height: 43px; border-radius: 10px; gap: 9px; font-weight: 650; color: #063a2d; background: #54edb7 }
.rcb .rb-copy:hover:not(:disabled) { background: #7affce; color: #043026; transform: translateY(-1px) }
.rcb .rb-warning { margin-top: 14px; padding: 10px 16px; font-size: 13px; border-radius: 9px; background: var(--rb-wash); color: var(--rb-warning) }
.rcb .rb-board { margin-top: 22px; display: grid; grid-template-columns: minmax(270px,.96fr) minmax(418px,1.52fr) minmax(264px,1.12fr); gap: 20px; align-items: stretch }
.rcb .rb-card { min-width: 0; border: 1px solid var(--rb-stroke); border-radius: 16px; background: var(--rb-card); padding: 20px; box-shadow: var(--rb-shadow) }
.rcb .rb-heading { display: flex; align-items: center; min-height: 26px; gap: 9px; margin-bottom: 19px }
.rcb .rb-heading > svg { color: var(--rb-brand); width: 20px; height: 20px; stroke-width: 1.9 }
.rcb .rb-title { color: var(--rb-text); font-size: 16px; font-weight: 660; margin-right: auto }
.rcb .rb-heading .rb-button { font-size: 13px; padding: 3px; gap: 5px }
.rcb .rb-heading .rb-button svg { width: 15px; height: 15px }
.rcb .rb-muted { font-size: 12px; color: var(--rb-dim); font-weight: 400; font-variant-numeric: tabular-nums }
.rcb .rb-palette, .rcb .rb-assembly { display: flex; flex-direction: column }
.rcb .rb-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); grid-auto-rows: 1fr; gap: 11px; flex: 1 }
.rcb .rb-tile { justify-content: flex-start; gap: 9px; padding: 9px 10px; min-height: 59px; font-size: 13px;
  background: var(--rb-card); border: 1px solid var(--rb-stroke); color: var(--rb-body); border-radius: 10px }
.rcb .rb-tile:hover:not(:disabled) { border-color: var(--rb-brand); background: var(--rb-soft); transform: translateY(-2px); box-shadow: 0 3px 8px #078d6411 }
.rcb [data-tone='violet'] { --ink: light-dark(#7944c2,#ceb4ff); --tint: light-dark(#f1ebff,#35284c); --code: #cfacff }
.rcb [data-tone='blue'] { --ink: light-dark(#2d65cd,#98bcff); --tint: light-dark(#eaf2ff,#203658); --code: #89caff }
.rcb [data-tone='cyan'] { --ink: light-dark(#13799a,#6bdef4); --tint: light-dark(#e3f6fb,#173a46); --code: #7be5ff }
.rcb [data-tone='green'] { --ink: light-dark(#00815a,#6beabc); --tint: var(--rb-green); --code: #f1fffd }
.rcb [data-tone='amber'] { --ink: light-dark(#af5b0c,#ffc38e); --tint: light-dark(#fff0df,#483221); --code: #ffc679 }
.rcb .rb-pattern [data-tone] { color: var(--code) }
.rcb .rb-badge { display: inline-grid; flex: none; place-items: center; min-width: 32px; height: 32px; border-radius: 8px;
  font-size: 14px; font-weight: 650; background: var(--tint); color: var(--ink); white-space: pre; letter-spacing: -.3px }
.rcb [data-type='optional'] .rb-badge, .rcb .rb-row [data-tone='amber'] { font-size: 12px; letter-spacing: -.8px }
.rcb .rb-assembly { container: assembly / inline-size }
.rcb .rb-assembly .rb-title { margin-right: 0 }
.rcb .rb-count { color: var(--rb-brand); background: var(--rb-green); font: 600 12px/21px var(--rb-mono);
  padding-inline: 7px; min-width: 21px; text-align: center; border-radius: 6px; margin-right: auto }
.rcb .rb-rows { display: flex; flex-direction: column; gap: 11px; max-height: 445px; overflow: auto; padding: 3px; margin: -3px }
.rcb .rb-row { display: flex; flex: none; gap: 10px; align-items: center; border: 1px solid var(--rb-stroke);
  border-radius: 11px; padding: 10px 11px; min-height: 62px; background: var(--rb-soft) }
.rcb .rb-row:focus-within { border-color: var(--rb-brand) }
.rcb .rb-name { font-size: 14px; font-weight: 550; white-space: nowrap }
.rcb .rb-index { font: 12px var(--rb-mono); color: var(--rb-dim); margin-right: 1px }
.rcb .rb-config, .rcb .rb-row-tools { display: flex; align-items: center; color: var(--rb-dim) }
.rcb .rb-config { min-width: 0; gap: 6px; flex: 1; font-size: 13px }
.rcb .rb-field { border: 1px solid var(--rb-stroke); background: var(--rb-card); color: var(--rb-body);
  border-radius: 7px; outline-offset: 1px; padding-inline: 8px; height: 33px; min-width: 0; width: 100% }
.rcb select.rb-field { cursor: pointer; padding-left: 6px; padding-right: 0; max-width: 130px }
.rcb .rb-text { max-width: 182px; font: 14px var(--rb-mono) }
.rcb .rb-field[type=number] { max-width: 55px; text-align: center; padding: 0 2px; appearance: textfield; font-family: var(--rb-mono) }
.rcb .rb-field::-webkit-inner-spin-button, .rcb .rb-field::-webkit-outer-spin-button { appearance: none }
.rcb .rb-mode:has(+input) { max-width: 75px }
.rcb .rb-row-tools { flex: none; margin-left: auto }
.rcb .rb-row-tools .rb-button { width: 27px; height: 30px }
.rcb .rb-row-tools svg { width: 17px; height: 17px; stroke-width: 2 }
.rcb .rb-row-tools .rb-button:hover:not(:disabled) { background: var(--rb-green) }
.rcb .rb-row-tools [data-action=remove] { margin-left: 6px; position: relative }
.rcb .rb-row-tools [data-action=remove]::before { content: ''; background: var(--rb-stroke); position: absolute; width: 1px; height: 14px; left: -4px }
.rcb [data-action=remove]:hover:not(:disabled), .rcb [data-action=clear]:hover:not(:disabled) { color: light-dark(#c44343,#ff9797); background: light-dark(#fff2f2,#422d32) }
.rcb .rb-tip { display: flex; align-items: center; margin-top: auto; gap: 7px; font-size: 12px; color: var(--rb-dim); padding: 22px 0 2px }
.rcb .rb-tip svg { width: 16px; height: 16px; color: var(--rb-brand) }
.rcb .rb-empty { display: grid; justify-items: center; gap: 14px; padding: 66px 12px; margin-block: 3px;
  border-radius: 12px; color: var(--rb-dim); border: 1px dashed var(--rb-stroke) }
.rcb .rb-empty > svg { height: 32px; width: 32px }
.rcb .rb-empty .rb-button { color: var(--rb-brand) }
.rcb .rb-side { min-width: 0; display: flex; flex-direction: column; gap: 20px }
.rcb .rb-tester .rb-heading, .rcb .rb-translation .rb-heading { margin-bottom: 16px }
.rcb .rb-sample { resize: vertical; min-height: 72px; display: block; height: 92px; padding: 13px;
  width: 100%; border: 1px solid var(--rb-stroke); border-radius: 10px; background: var(--rb-soft); font: 15px/1.55 var(--rb-mono) }
.rcb .rb-status { margin-top: 12px; display: flex; align-items: center; gap: 7px; padding: 10px 12px; border-radius: 9px;
  background: var(--rb-soft); color: var(--rb-dim); font-size: 13px; line-height: 1.55; min-height: 42px }
.rcb .rb-status svg { width: 16px; height: 16px }
.rcb .rb-status[data-state=match] { color: var(--rb-brand); background: var(--rb-green); font-weight: 550 }
.rcb .rb-status[data-state=match] span { flex: none }
.rcb .rb-status code { margin-left: auto; overflow: hidden; white-space: pre; text-overflow: ellipsis; font-weight: 500 }
.rcb .rb-status:is([data-state=error],[data-state=miss]) { color: var(--rb-warning); background: var(--rb-wash) }
.rcb .rb-translation { flex: 1 }
.rcb .rb-explanation { display: grid; gap: 10px; list-style: none; max-height: 320px; overflow: auto }
.rcb .rb-line { display: grid; grid-template-columns: 62px 1fr; align-items: center; gap: 10px; color: var(--rb-body); font-size: 13px; overflow-wrap: anywhere }
.rcb .rb-line .rb-badge { display: block; min-width: 32px; max-width: 62px; height: 26px; font-size: 13px; line-height: 26px;
  border-radius: 6px; width: fit-content; text-align: center; padding-inline: 7px; overflow: hidden; text-overflow: ellipsis }
.rcb .rb-selected { grid-template-columns: 1fr 1fr; align-items: start }
.rcb .rb-selected .rb-sample { height: 150px }
.rcb .rb-preset-output .rb-pattern { font-size: 19px }
.rcb .rb-detail p { margin-bottom: 18px; color: var(--rb-body) }
.rcb .rb-example { display: flex; justify-content: flex-start; width: 100%; margin-top: 9px; padding: 12px; background: var(--rb-soft); gap: 14px }
.rcb .rb-example span { color: var(--rb-brand) }
.rcb .rb-example[data-action=negative] span { color: var(--rb-warning) }
.rcb .rb-example code { color: var(--rb-body); white-space: normal; overflow-wrap: anywhere }
.rcb .rb-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 22px }
.rcb .rb-filters .rb-button { padding: 9px 15px; border-radius: 10px; color: var(--rb-body); background: var(--rb-card); border: 1px solid var(--rb-stroke) }
.rcb .rb-filters [aria-pressed=true], .rcb .rb-filters .rb-button:hover:not(:disabled) { background: var(--rb-green); color: var(--rb-brand); border-color: var(--rb-brand) }
.rcb .rb-search { margin-left: auto; display: flex; align-items: center; gap: 8px; border: 1px solid var(--rb-stroke); background: var(--rb-card); color: var(--rb-dim); border-radius: 10px; padding: 8px 12px }
.rcb .rb-search input { background: transparent; color: var(--rb-text); border: none; padding: 0; width: 175px }
.rcb .rb-library { display: grid; grid-template-columns: repeat(auto-fill,minmax(min(332px,100%),1fr)); gap: 18px }
.rcb .rb-preset { display: flex; flex-direction: column }
.rcb .rb-category { font-size: 12px; color: var(--rb-dim) }
.rcb .rb-preset .rb-heading { margin-bottom: 10px }
.rcb .rb-preset p { flex: 1; color: var(--rb-body); font-size: 13px }
.rcb .rb-preview { display: block; margin-top: 16px; padding: 12px; border-radius: 8px; background: var(--rb-soft); color: var(--rb-body);
  font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.rcb .rb-actions { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 18px; font-size: 13px }
.rcb .rb-preset .rb-actions { gap: 10px; font-size: 12px }
.rcb .rb-snippet { color: var(--rb-body) }
.rcb .rb-load { padding: 8px 10px; background: var(--rb-green); color: var(--rb-brand); margin-right: auto; font-weight: 600 }
.rcb .rb-load:hover:not(:disabled) { box-shadow: inset 0 0 0 1px var(--rb-brand) }
.rcb .rb-load svg { width: 16px; height: 16px }
.rcb .rb-toast { position: fixed; bottom: 26px; left: 50%; z-index: 10; transform: translateX(-50%);
  background: #102e2a; color: white; padding: 10px 19px; border: 1px solid #2b5b51; border-radius: 10px; box-shadow: 0 5px 20px #0002 }
@container assembly (width < 420px) {
  .rcb .rb-row { gap: 7px; padding-inline: 8px }
  .rcb .rb-row-tools .rb-button { width: 24px }
  .rcb .rb-row:has(.rb-min) { flex-wrap: wrap }
  .rcb .rb-config:has(.rb-min) { order: 1; flex-basis: 100%; padding-left: 24px }
}
@container assembly (width < 360px) {
  .rcb .rb-row { flex-wrap: wrap }
  .rcb .rb-config:not(:empty) { order: 1; flex-basis: 100%; padding-left: 24px }
  .rcb .rb-config:empty { display: none }
  .rcb .rb-text { max-width: none }
}
@container regex-builder (width < 1160px) {
  .rcb :is(.rb-toolbar,.rb-main) { padding-inline: 22px }
  .rcb .rb-card { padding: 16px }
  .rcb .rb-board, .rcb .rb-side { gap: 14px }
  .rcb .rb-grid { gap: 8px }
  .rcb .rb-tile { padding: 8px; gap: 6px }
}
@container regex-builder (width < 1040px) {
  .rcb .rb-board:not(.rb-selected) { grid-template-columns: minmax(265px, .85fr) minmax(0, 1.55fr) }
  .rcb .rb-side { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr }
  .rcb .rb-output { padding: 23px; min-height: 120px }
  .rcb .rb-flags { margin-right: 14px; padding-right: 14px }
  .rcb .rb-filters { gap: 6px }
  .rcb .rb-filters .rb-button { padding: 9px }
}
@container regex-builder (width < 760px) {
  .rcb .rb-toolbar { min-height: 65px; gap: 12px }
  .rcb .rb-tabs { margin-left: 8px; gap: 16px }
  .rcb .rb-tabs .rb-button { font-size: 14px; gap: 6px }
  .rcb .rb-main { padding-block: 16px 24px }
  .rcb .rb-output { flex-wrap: wrap; gap: 16px; padding: 20px }
  .rcb .rb-expression { flex-basis: 100% }
  .rcb .rb-output-actions { width: 100%; justify-content: space-between; flex-wrap: wrap; row-gap: 8px }
  .rcb .rb-output-actions .rb-flags { border: 0; padding-right: 0; margin-right: 0 }
  .rcb .rb-flags::after { display: none }
  .rcb .rb-copy { height: 36px; padding: 0 14px }
  .rcb .rb-board:not(.rb-selected), .rcb .rb-selected { grid-template-columns: minmax(0, 1fr); margin-top: 14px }
  .rcb .rb-grid { grid-template-columns: repeat(4,minmax(0,1fr)) }
  .rcb .rb-tile { min-height: 49px }
  .rcb .rb-search { width: 100%; margin-top: 5px }
  .rcb .rb-search input { flex: 1; min-width: 0 }
}
@container regex-builder (width < 610px) {
  .rcb :is(.rb-toolbar,.rb-main) { padding-inline: 14px }
  .rcb .rb-toolbar { flex-wrap: wrap; padding-top: 13px; gap: 6px 12px }
  .rcb .rb-tabs { order: 1; flex-basis: 100%; margin: 0; height: 46px; gap: 22px }
  .rcb .rb-brand h1 { font-size: 18px }
  .rcb .rb-logo { width: 33px; height: 33px; border-radius: 10px }
  .rcb .rb-logo svg { width: 22px; height: 22px }
  .rcb .rb-grid { grid-template-columns: repeat(3,minmax(0,1fr)) }
  .rcb .rb-side { display: flex }
  .rcb .rb-heading { margin-bottom: 14px }
  .rcb .rb-card { padding: 14px; border-radius: 13px }
  .rcb .rb-actions { gap: 10px }
  .rcb .rb-exports { column-gap: 12px }
  .rcb .rb-exports [data-action=json] { padding-left: 0; border: 0 }
  .rcb .rb-recipes .rb-button { padding: 6px 9px }
}
@container regex-builder (width < 480px) {
  .rcb .rb-flags > span { display: none }
  .rcb .rb-flags { gap: 4px }
  .rcb .rb-flags .rb-button { width: clamp(25px, 8cqw, 33px); height: 32px }
}
@container regex-builder (width < 430px) {
  .rcb .rb-shortcuts { gap: 8px; margin-bottom: 10px }
  .rcb .rb-recipes strong { flex-basis: 80% }
  .rcb .rb-recipes .rb-button { padding-inline: 7px; font-size: 12px }
  .rcb .rb-exports { font-size: 12px; gap: 0 12px }
  .rcb .rb-preset .rb-load { flex-basis: 100% }
  .rcb .rb-preset .rb-actions { justify-content: space-between }
  .rcb .rb-grid { grid-template-columns: repeat(4,minmax(0,1fr)); gap: 6px }
  .rcb .rb-tile { flex-direction: column; justify-content: center; padding: 5px 0; font-size: 12px; gap: 3px }
  .rcb .rb-tile .rb-badge { height: 26px; min-width: 28px }
  .rcb .rb-output { padding: 16px }
  .rcb .rb-output-label { font-size: 13px }
  .rcb .rb-copy { height: 34px; font-size: 13px; padding-inline: 9px }
  .rcb .rb-tip { align-items: flex-start }
}
@media (prefers-reduced-motion: reduce) {
  .rcb .rb-button { transition: none }
  .rcb .rb-button:is(:active,:hover):not(:disabled) { transform: none }
}
`;

export function injectRegexBlocksStyles(doc) {
  let record = documents.get(doc);
  if (!record) {
    const node = doc.createElement('style');
    node.setAttribute('data-regex-cheat-builder', '');
    node.textContent = styles;
    (doc.head ?? doc.documentElement).append(node);
    record = { node, count: 0 };
    documents.set(doc, record);
  }
  record.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--record.count === 0) {
      record.node.remove();
      documents.delete(doc);
    }
  };
}
