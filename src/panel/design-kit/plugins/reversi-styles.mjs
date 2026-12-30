const sheets = new WeakMap();
const landscape = new URL('./jade-landscape.svg', import.meta.url).href;
const grain = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180">
  <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".81" numOctaves="3" stitchTiles="stitch"/></filter>
  <path filter="url(#grain)" opacity=".6" d="M0 0h180v180H0z"/>
</svg>`);

const styles = `
.rj {
  --ink: #193b34; --muted: #6d7d72; --jade: #146552; --viridian: #126651;
  --paper: #f7f5e9; --surface: #fffcf2e8; --stroke: #b5ab8659; --gold: #bd9a58;
  --pale: #dfede0; --hair: #445d4733; --shadow: 0 4px 14px #4540250c, 0 1px 2px #4540250b;
  --serif: 'STKaiti', 'KaiTi', 'Kaiti SC', 'Songti SC', 'Noto Serif SC', serif;
  --black: radial-gradient(ellipse at 33% 21%, #676e6e 0%, #3b4040 16%, #212526 37%, #121415 62%, #090b0c 78%, #323838 96%);
  --white: radial-gradient(ellipse at 33% 22%, #fff 0%, #fffef6 35%, #f5f1df 61%, #d9d6c7 80%, #fffff6 96%);
  color-scheme: light; isolation: isolate; position: relative; container: jade / inline-size;
  display: flex; flex-direction: column; min-height: 100%; width: 100%; overflow: clip;
  color: var(--ink); background: radial-gradient(ellipse at 50% 18%, #fffcf2, transparent 65%), var(--paper);
  font: 15px/1.45 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, sans-serif;
  text-align: left; -webkit-tap-highlight-color: transparent; user-select: none;
}
.rj::before, .rj::after { content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none; }
.rj::before { background: url("${landscape}") center bottom / 100% 100% no-repeat; }
.rj::after { background: url("${grain}"); opacity: .24; mix-blend-mode: multiply; }
.rj[data-theme=dark] {
  color-scheme: dark; --ink: #eee8d7; --muted: #aec2b6; --jade: #91dcc2; --viridian: #237765;
  --paper: #0d1d1d; --surface: #182e2cf5; --stroke: #c4b58144; --gold: #caa96d;
  --pale: #265246; --hair: #c7d8c234; --shadow: 0 6px 22px #0002;
  background: radial-gradient(ellipse at 50% 15%, #203532, transparent 70%), var(--paper);
}
.rj[data-theme=dark]::before { opacity: .54; filter: saturate(.83) brightness(.5); }
.rj[data-theme=dark]::after { mix-blend-mode: screen; opacity: .1; }
.rj, .rj *, .rj *::before, .rj *::after { box-sizing: border-box; }
.rj [hidden] { display: none !important; }
.rj button, .rj select { appearance: none; margin: 0; border: 0; padding: 0; border-radius: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.rj button:disabled { opacity: .45; cursor: default; }
.rj :focus-visible { outline: 2px solid var(--jade); outline-offset: 2px; }
.rj .rj-button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; white-space: nowrap; border-radius: 9px; font-weight: 500; }
.rj .rj-button:active:not(:disabled) { transform: translateY(1px); }
.rj .rj-button:hover:not(:disabled, [aria-pressed=true]), .rj-field:hover { background-color: var(--pale); }
.rj-icon { flex: none; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
.rj-header, .rj-brand, .rj-nav, .rj-settings, .rj-modes, .rj-arena, .rj-actions, .rj-name, .rj-badge, .rj-ornament { display: flex; align-items: center; justify-content: center; }
.rj-header { position: relative; z-index: 2; justify-content: space-between; height: clamp(68px, 9svh, 84px); padding: 0 clamp(22px, 4.8cqw, 100px); border-bottom: 1px solid var(--hair); }
.rj-title { font: 700 29px/1 var(--serif); margin: 0 7px 0 12px; color: var(--ink); letter-spacing: .065em; }
.rj-logo {
  width: 42px; aspect-ratio: 1; position: relative; border-radius: 50%; transform: rotate(35deg);
  background: linear-gradient(to right, #1b7561, #095341 50%, #fffef2 50%);
  box-shadow: inset 0 0 0 1.5px #135b4b, 0 2px 5px #33482c19;
}
.rj-logo::before, .rj-logo::after { position: absolute; content: ''; width: 48%; aspect-ratio: 1; left: 26%; border-radius: 50%; }
.rj-logo::before { top: 3%; background: radial-gradient(circle, #115f4e 0 21%, #fffef2 24%); }
.rj-logo::after { bottom: 3%; background: radial-gradient(circle, #fffef2 0 21%, #095341 24%); }
.rj-seal { color: #fff8e5; background: #b94630; font: bold 16px/21px var(--serif); text-align: center; width: 21px; border-radius: 4px 3px 5px 3px; transform: rotate(-5deg); box-shadow: inset 0 0 0 1px #a4452e, inset 0 0 0 2px #ffead791; }
.rj-nav { gap: 7px; }
.rj-nav .rj-button { padding: 9px 13px; }
.rj-nav .rj-button:last-child { border-radius: 50%; padding: 10px; }
.rj-nav .rj-button:is([aria-pressed=true], [aria-expanded=true]) { background: var(--pale); color: var(--jade); }
.rj-divider { width: 1px; height: 20px; margin: 0 6px; background: var(--hair); }
.rj-sheet {
  position: absolute; right: clamp(12px, 4.8cqw, 100px); top: calc(100% - 4px); width: min(378px, 100cqw - 32px);
  padding: 20px; background: var(--paper); border-radius: 16px; border: 1px solid var(--stroke); box-shadow: 0 14px 45px #0d2f2638;
}
.rj-sheet .rj-heading { font-size: 20px; text-align: left; margin: 0 0 14px; }
.rj-sheet > .rj-button { position: absolute; top: 14px; right: 14px; padding: 7px; }
.rj-transcript { display: block; width: 100%; padding: 10px; font: 15px/1.6 ui-monospace, monospace; user-select: text; resize: vertical; background: var(--surface); color: var(--ink); border: 1px solid var(--hair); border-radius: 8px; }
.rj-feedback { color: var(--muted); font-size: 13px; margin: 10px 0 15px; }
.rj-sheet-actions { display: flex; gap: 10px; }
.rj-sheet-actions .rj-button { flex: 1; padding: 9px 0; border: 1px solid var(--hair); font-size: 14px; }
.rj-sheet-actions .rj-button:last-child { background: var(--viridian); color: #fffdf0; }
.rj-sheet-actions .rj-button:last-child:hover { background: #247c62; }

.rj-main {
  --size: min(650px, 100cqw - 416px, max(400px, 100svh - 258px));
  --bar: clamp(494px, var(--size), 554px);
  flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: clamp(17px, 2.65svh, 30px); padding: 16px 0 24px;
}
.rj-settings { gap: 12px; width: var(--bar); height: 47px; }
.rj-modes, .rj-field, .rj-actions { border: 1px solid var(--stroke); background: var(--surface); border-radius: 13px; box-shadow: var(--shadow); }
.rj-modes { padding: 4px; height: 100%; flex: 1; max-width: 285px; }
.rj-modes .rj-button { flex: 1; height: 100%; color: var(--muted); gap: 7px; }
.rj-modes .rj-button[aria-pressed=true], .rj-content .rj-button { background: linear-gradient(#ffffff0c, transparent), var(--viridian); color: #fffdf0; box-shadow: inset 0 1px 1px #fff2, 0 2px 5px #122a2140; }
.rj-field { display: flex; align-items: center; height: 100%; position: relative; }
.rj .rj-select { width: 100%; height: 100%; padding: 0 36px 0 41px; border-radius: inherit; font-weight: 500; }
.rj-select option { color: var(--ink); background: var(--paper); }
.rj-field .rj-icon, .rj-field .rj-stone { position: absolute; pointer-events: none; }
.rj-field .rj-level { left: 13px; width: 19px; stroke-width: 3; color: var(--jade); }
.rj-field .rj-down { right: 12px; width: 16px; stroke-width: 2; }
.rj-field .rj-stone { left: 14px; width: 18px; }

.rj-arena { gap: clamp(26px, 5.2cqw, 108px); }
.rj-card {
  position: relative; width: clamp(142px, 12.7cqw, 178px); padding: 29px 0 24px; border: 1px solid var(--stroke);
  border-radius: 18px; background: linear-gradient(130deg, #ffffff18, transparent), var(--surface);
  display: flex; flex-direction: column; justify-content: center; align-items: center;
  box-shadow: 0 10px 32px #173e3512, 0 1px 4px #5949220d;
}
.rj-card::before { content: ''; position: absolute; inset: 6px; border-radius: 12px; border: 1px solid var(--stroke); pointer-events: none; }
.rj-card.rj-active { border-color: var(--jade); box-shadow: 0 9px 36px #07543c21, 0 0 0 1px var(--jade); }
.rj-active::before { border-color: #40876e5c; }
.rj-card .rj-stone { width: 35%; margin-bottom: 17px; }
.rj-name { font: 700 19px/1.3 var(--serif); gap: 7px; }
.rj-player { font: 500 12px/20px 'Microsoft YaHei', sans-serif; color: var(--muted); background: #82857418; border-radius: 5px; padding: 0 6px; }
.rj-active .rj-player { color: var(--jade); background: var(--pale); }
.rj-count { margin: 6px 0 9px; font: 500 52px/1.06 Georgia, 'Times New Roman', serif; font-variant-numeric: lining-nums tabular-nums; letter-spacing: .02em; }
.rj-ornament { width: 70%; gap: 5px; opacity: .8; }
.rj-ornament::before, .rj-ornament::after { content: ''; height: 1px; flex: 1; background: linear-gradient(to right, transparent, var(--gold)); }
.rj-ornament::after { transform: rotate(180deg); }
.rj-ornament i { width: 5px; height: 5px; background: var(--gold); transform: rotate(45deg); }
.rj-badge { font-size: 14px; letter-spacing: .06em; margin-top: 13px; color: var(--muted); gap: 9px; }
.rj-active .rj-badge { color: var(--jade); font-weight: 600; }
.rj-badge::before { content: ''; display: block; width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: .45; }
.rj-active .rj-badge::before { opacity: 1; background: #279771; box-shadow: 0 0 0 4px #38a57422; }
.rj-pass .rj-badge { background: #be5d301c; padding: 2px 6px; border-radius: 5px; }

/* The outside and inside keylines share the same inset as the four scales. */
.rj-frame {
  --rim: 5.35%; position: relative; flex: none; width: var(--size); aspect-ratio: 1;
  border-radius: 3.1%; background: url("${grain}"), linear-gradient(140deg, #195b4b, #0a3c34 54%, #164e40);
  background-blend-mode: soft-light, normal;
  box-shadow: 0 4px 0 #072d27, 0 7px 9px #00312433, 0 19px 45px #103b3026, inset 0 0 0 1px #193e33, inset 0 2px 4px #93c1a483;
}
.rj-frame::before { content: ''; position: absolute; border: 1px solid #d5b871b5; border-radius: 2.5%; inset: .8%; pointer-events: none; }
.rj-scale { display: flex; position: absolute; font: 500 clamp(10px, var(--size) * .024, 16px)/1 Georgia, serif; color: #f1dcaa; }
.rj-scale span { display: grid; place-items: center; flex: 1; }
.rj-scale.rj-top, .rj-scale.rj-bottom { left: var(--rim); right: var(--rim); height: var(--rim); }
.rj-scale.rj-left, .rj-scale.rj-right { top: var(--rim); bottom: var(--rim); width: var(--rim); flex-direction: column; }
.rj-top { top: .28%; } .rj-bottom { bottom: .28%; } .rj-left { left: .28%; } .rj-right { right: .28%; }
.rj-corner { position: absolute; width: 2.4%; aspect-ratio: 1; border: solid #d6b771; border-width: 1px 0 0 1px; }
.rj-corner::before { content: ''; position: absolute; left: 32%; top: 32%; width: 45%; height: 45%; background: #dcbe7f; transform: rotate(45deg); }
.rj-corner.rj-top { top: 1.8%; left: 1.8%; } .rj-corner.rj-right { top: 1.8%; right: 1.8%; transform: rotate(90deg); }
.rj-corner.rj-bottom { bottom: 1.8%; right: 1.8%; transform: rotate(180deg); } .rj-corner.rj-left { bottom: 1.8%; left: 1.8%; transform: rotate(-90deg); }
.rj-board {
  --line: #064637a8; position: absolute; inset: var(--rim); display: grid; grid-template-rows: repeat(8, 1fr);
  background: url("${grain}"), radial-gradient(ellipse at 22% 8%, #57ac8c, transparent 70%), linear-gradient(145deg, #399475, #288168 65%, #318e71);
  background-blend-mode: soft-light, normal, normal; border-radius: .65%;
  box-shadow: 0 0 0 1px #133529, 0 0 0 2px #c7a662, inset 0 0 14px #00352347;
}
.rj[data-theme=dark] .rj-board {
  background: url("${grain}"), radial-gradient(ellipse at 24% 8%, #356e60, transparent 75%), linear-gradient(145deg, #245d4e, #184a41 74%, #225349);
  background-blend-mode: soft-light, normal, normal; --line: #95d5b650;
}
.rj[data-theme=dark] .rj-frame { background: url("${grain}"), linear-gradient(140deg, #183931, #091a19 60%, #152c28); background-blend-mode: soft-light, normal; }
.rj[data-theme=dark] .rj-c1 { outline: 1px solid #abcbc196; }
.rj-row { display: grid; grid-template-columns: repeat(8, 1fr); }
.rj .rj-cell { position: relative; display: grid; place-items: center; min-width: 0; min-height: 0; touch-action: manipulation; }
.rj-cell[aria-disabled=true] { cursor: default; }
.rj-row + .rj-row { box-shadow: inset 0 1px var(--line); }
.rj-cell + .rj-cell { box-shadow: inset 1px 0 var(--line); }
.rj-row:is(:nth-child(3), :nth-child(7)) .rj-cell:is(:nth-child(3), :nth-child(7))::before {
  content: ''; position: absolute; top: .5px; left: .5px; width: 9%; aspect-ratio: 1;
  border-radius: 50%; transform: translate(-50%, -50%); background: #104c3c;
}
.rj-cell:focus-visible { z-index: 1; outline: 2px solid #ffe495; outline-offset: -3px; }
.rj-cell.rj-mark, .rj-cell.rj-flipped { background: #d0ffc015; }
.rj-stone { display: block; position: relative; aspect-ratio: 1; border-radius: 50%; }
.rj-c1 { background: var(--black); box-shadow: inset 0 1px 1px #ffffff6b, inset 0 -2px 3px #0105038c, 0 2px 2px #001b1590, 1px 5px 6px #00171055; }
.rj-c2 { background: var(--white); box-shadow: inset 0 1px 2px white, inset 0 -2px 3px #857d604d, 0 2px 2px #162d2190, 1px 5px 6px #0017104a; }
.rj-cell .rj-stone { width: 81%; pointer-events: none; }
.rj-flip-count { position: absolute; top: 6%; right: 6%; padding: 0 .25em; min-width: 1.33em; text-align: center; border-radius: 5px; background: #043a3038; color: #efffe7d9; font: 500 clamp(10px, var(--size) * .021, 14px)/1.33 system-ui, sans-serif; pointer-events: none; }
.rj-ghost .rj-flip-count { opacity: 0; }
.rj-flipped .rj-stone { animation: rj-turn .3s ease-in-out; }
.rj-mark .rj-stone { animation: rj-play .2s ease-out; }
.rj-mark .rj-stone::after { content: ''; position: absolute; inset: 41%; background: #e75a3b; box-shadow: 0 0 0 1px #fff5dabb; border-radius: 50%; }
.rj-legal::after, .rj-ghost::after, .rj-suggest::after { content: ''; position: absolute; border-radius: 50%; width: 18%; aspect-ratio: 1; background: #d5ffdf9c; box-shadow: inset 0 0 0 1px #d2ffe743; }
.rj-cell.rj-ghost::after { width: 78%; background: var(--black); opacity: .51; }
.rj-board[data-turn='2'] .rj-ghost::after { background: var(--white); }
.rj-capture .rj-stone { outline: 2px solid #fbe29b; outline-offset: 1px; transform: scale(.91); }
.rj-suggest::after { width: 75%; border: 3px solid #ffdc79; background: radial-gradient(circle, #ffe3a0 16%, #ffe6a521 18%); box-shadow: 0 0 9px #ffdc7999; }
@keyframes rj-turn { 0% { transform: scaleX(.12); opacity: .45; } 70% { transform: scaleX(1.05); } 100% { transform: scaleX(1); opacity: 1; } }
@keyframes rj-play { from { transform: scale(1.12); opacity: .5; } to { transform: scale(1); opacity: 1; } }

.rj-actions { width: var(--bar); height: 61px; padding: 0 7px; gap: 1px; border-radius: 15px; }
.rj-actions .rj-button { position: relative; flex: 1 0 auto; height: 74%; padding: 0 7px; gap: 8px; }
.rj-actions .rj-button + .rj-button::before { content: ''; position: absolute; width: 1px; height: 45%; left: -1px; background: var(--hair); }
.rj-actions .rj-icon { color: var(--jade); }
.rj-review {
  display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; width: var(--bar); min-height: 47px; padding: 6px 16px;
  color: var(--jade); background: var(--surface); box-shadow: var(--shadow); border: 1px solid var(--stroke); border-radius: 13px; font-size: 14px;
}
.rj-progress { grid-area: 1 / 2; color: var(--muted); font-variant-numeric: tabular-nums; }
.rj-slider { grid-column: 1 / -1; width: 100%; margin: 0; height: 16px; cursor: pointer; accent-color: var(--viridian); }
.rj-steps .rj-button { gap: 4px; }
.rj-steps .rj-button:last-child { color: var(--jade); font-weight: 600; }
.rj-summary, .rj-result { color: var(--jade); font-weight: 500; font-size: 14px; }
.rj-review .rj-summary { grid-area: 1 / 1; font-size: inherit; }
.rj-live-summary { flex: 2 0 auto; text-align: center; }
.rj-result { text-align: center; margin: -12px 0 20px; }
.rj-switch { display: block; width: 32px; height: 18px; background: #909d96; padding: 3px; border-radius: 12px; }
.rj-switch::after { content: ''; background: #fff; display: block; width: 12px; height: 12px; border-radius: 50%; transition: transform .18s; }
[aria-checked=true] .rj-switch { background: var(--viridian); }
[aria-checked=true] .rj-switch::after { transform: translateX(14px); }
.rj-live { width: 1px; height: 1px; position: absolute; overflow: hidden; clip-path: inset(50%); }
.rj-dialog { background: var(--paper); color: inherit; border: 1px solid var(--gold); border-radius: 18px; width: min(390px, 92vw); padding: 0; box-shadow: 0 18px 72px #00171140; }
.rj-dialog::backdrop { background: #091e1b64; }
.rj-panel { padding: 26px; }
.rj-panel > .rj-button { position: absolute; right: 15px; top: 15px; padding: 6px; }
.rj-heading { font: 700 25px/1.3 var(--serif); margin: 0 0 20px; text-align: center; color: var(--jade); }
.rj-content { font-size: 14px; line-height: 1.9; }
.rj-content p:last-child { margin-bottom: 0; }
.rj-content .rj-button { padding: 7px 22px; display: flex; margin: auto; }
.rj-final { font-size: 24px; text-align: center; }
.rj-table { width: 100%; text-align: center; font: inherit; border-collapse: collapse; }
.rj-table th { color: var(--jade); background: var(--pale); }
.rj-table th, .rj-table td { padding: 6px; }

@container jade (min-width: 831px) and (max-width: 1030px) {
  .rj-main { --size: min(100cqw - 376px, max(400px, 100svh - 258px)); }
  .rj-arena { gap: 3.25cqw; }
}
@container jade (max-width: 830px) {
  .rj::before { background-size: auto 100%; background-position: right bottom; }
  .rj-main { --size: min(100cqw - 30px, max(375px, 100svh - 334px), 585px); --bar: min(100cqw - 30px, max(490px, var(--size))); }
  .rj-arena { width: var(--bar); display: grid; grid-template-columns: 1fr 1fr; gap: 16px; justify-items: center; }
  .rj-frame { grid-area: 2 / 1 / 3 / 3; }
  .rj-card { width: 100%; flex-direction: row; padding: 12px 8px; height: 78px; border-radius: 13px; display: grid; grid-template-columns: auto 1fr auto; grid-template-rows: 1fr 1fr; column-gap: 10px; }
  .rj-card::before { inset: 4px; border-radius: 9px; }
  .rj-card .rj-stone { grid-area: 1 / 1 / 3 / 2; width: 39px; margin: 0 0 0 8px; }
  .rj-count { grid-area: 1 / 3 / 3 / 4; font-size: 35px; margin: 0 8px 0 0; }
  .rj-name { font-size: 16px; gap: 4px; } .rj-player { font-size: 11px; padding: 0 4px; line-height: 17px; }
  .rj-ornament { display: none; } .rj-badge { margin: 0; font-size: 12px; gap: 7px; }
  .rj-badge::before { width: 5px; height: 5px; }
  .rj-header { height: 65px; }
}
@container jade (max-width: 740px) {
  .rj-nav { gap: 1px; } .rj-nav .rj-button, .rj-nav .rj-button:last-child { padding: 8px; }
  .rj-nav .rj-label, .rj-nav .rj-divider { display: none; }
}
@container jade (max-width: 540px) {
  .rj-header { padding: 0 12px; height: 60px; }
  .rj-title { font-size: clamp(18px, 5.5cqw, 24px); margin: 0 5px 0 8px; }
  .rj-seal { width: 17px; font-size: 12px; line-height: 17px; }
  .rj-logo { width: 32px; }
  .rj-nav .rj-button, .rj-nav .rj-button:last-child { padding: 6px; }
  .rj-sheet { right: 16px; padding: 16px; }
  .rj-review { font-size: 13px; padding: 9px 12px; gap: 6px; }
  .rj-main { --size: min(100cqw - 24px, max(328px, 100svh - 345px)); --bar: min(100cqw - 24px, 470px); gap: 16px; padding: 18px 0 26px; }
  .rj-settings { display: grid; grid-template-columns: 1fr 1fr; height: auto; gap: 10px; }
  .rj-modes { grid-column: 1 / 3; width: 100%; height: 44px; max-width: none; }
  .rj-field { height: 38px; font-size: 14px; } .rj .rj-select { text-align: center; padding: 0 26px; }
  .rj-field .rj-stone { width: 15px; } .rj-field .rj-level { width: 17px; }
  .rj-arena { gap: 15px 10px; }
  .rj-card { height: 68px; padding: 9px 5px; column-gap: 3px; }
  .rj-card .rj-stone { width: clamp(23px, 8cqw, 38px); margin-left: 5px; }
  .rj-name { font-size: 15px; gap: 2px; } .rj-player { padding: 0 2px; font-size: 10px; }
  .rj-count { font-size: clamp(24px, 7.3cqw, 32px); margin-right: 5px; }
  .rj-actions { height: 65px; padding: 0 3px; }
  .rj-actions .rj-button { flex: 1; flex-direction: column; height: 90%; padding: 0; font-size: 13px; gap: 5px; }
  .rj-actions .rj-button[role=switch] { flex-direction: column-reverse; gap: 7px; }
  .rj-steps .rj-button:last-child { flex: 1.26; }
  .rj-summary { font-size: clamp(11px, 3.2cqw, 14px); }
}
@container jade (max-width: 390px) {
  .rj-nav .rj-button, .rj-nav .rj-button:last-child { padding: 5px; }
  .rj-review { font-size: 12px; }
}
@container jade (max-width: 365px) {
  .rj-header { padding: 0 9px; } .rj-logo, .rj-player { display: none; }
  .rj-main { gap: 12px; padding: 12px 0 18px; } .rj-arena { row-gap: 12px; }
  .rj-badge { font-size: 10px; white-space: nowrap; } .rj-badge::before { display: none; }
  .rj-modes .rj-button { font-size: 13px; } .rj-nav .rj-button, .rj-nav .rj-button:last-child { padding: 4px; }
}
@media (prefers-reduced-motion: reduce) {
  .rj .rj-stone { animation: none; } .rj-switch::after { transition: none; }
}
`;

export function injectReversiStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const node = doc.createElement('style');
    node.setAttribute('data-mini-reversi-jade', '');
    node.textContent = styles;
    (doc.head ?? doc.documentElement).append(node);
    sheet = { node, count: 0 };
    sheets.set(doc, sheet);
  }
  sheet.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.count === 0) {
      sheet.node.remove();
      sheets.delete(doc);
    }
  };
}
