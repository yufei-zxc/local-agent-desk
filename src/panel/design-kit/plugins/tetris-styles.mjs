const sheets = new WeakMap();

const svg = (view, body) => `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" preserveAspectRatio="none">${body}</svg>`,
)}")`;

// Each ridge dissolves into the paper below it. The small irregularities and pines
// are generated once, independent of the game's random stream.
function landscape() {
  let seed = 713;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  function ridge(heights, color, opacity, trees = false) {
    let path = 'M0 1020', forest = '', drift = 0;
    for (let x = 0; x < 1600; x += 4) {
      const i = Math.floor(x / 80), t = (x % 80) / 80;
      drift = drift * 0.84 + (rand() - 0.5) * 11;
      const y = Math.round(heights[i] * (1 - t) + heights[i + 1] * t + drift);
      path += `L${x} ${y}`;
      if (trees && rand() < 0.36 && (x < 390 || x > 1210)) {
        const height = Math.floor(8 + 48 * rand() ** 3);
        forest += `<use href="#pine" transform="translate(${x} ${y + 4}) scale(${height / 50})"/>`;
      }
    }
    return `<g opacity="${opacity}" fill="${color}"><path d="${path}L1600 ${heights.at(-1)}V1020Z" mask="url(#wash)"/>${forest}</g>`;
  }
  return svg('0 0 1600 1000', `
    <defs>
      <linearGradient id="fade" x2="0" y2="1"><stop stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
      <mask id="wash" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#fade)"/></mask>
      <path id="pine" d="M-1 0v-9l-12 2 4-4-7 1 11-9-8 1 8-8-6 1 7-8-4 1 6-9-2 1 4-10 5 11-3-2 6 9-5-1 7 8-5-1 8 9-9-3 11 9-6-1 4 5L1-9V0Z"/>
    </defs>
    <g fill="none" stroke="#406e63" stroke-linecap="round" opacity=".67">
      <path stroke-width="2.6" d="M247 311q10-3 17 5 5-11 17-14 M309 267q5-1 11 3 5-7 12-7"/>
      <path stroke-width="2" d="M211 350q7-1 12 3 3-7 10-8 M1362 389q5-1 10 3 3-6 9-7 M1395 364q8-2 14 4 4-8 12-9"/>
    </g>
    ${ridge([390,440,550,510,412,490,565,534,620,653,705,650,610,560,620,522,464,541,504,422,340], '#7bada3', .28)}
    ${ridge([575,522,594,619,550,665,638,683,720,680,740,791,720,733,630,587,640,538,615,509,536], '#568f83', .28)}
    ${ridge([602,652,699,658,734,715,795,730,818,757,784,854,777,830,790,698,752,680,632,669,606], '#488073', .34, true)}
    ${ridge([784,752,797,824,868,893,938,904,950,930,922,968,930,940,920,883,863,815,791,749,735], '#2d6659', .45, true)}
  `);
}

const grain = svg('0 0 150 150', `<filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".72" numOctaves="3" stitchTiles="stitch"/></filter><rect width="100%" height="100%" filter="url(#paper)" opacity=".095"/>`);
const flower = svg('0 0 24 24', `<g stroke="#fffef1" stroke-width="1.8" stroke-linejoin="round" fill="#fffef1" fill-opacity=".16"><path d="M12 20Q1 20 1 8q11 1 11 12ZM12 20q11 0 11-12-11 1-11 12Z"/><path d="M12 20Q4 12 12 2q8 10 0 18Z"/></g>`);
const mountains = landscape();

const light = `
  color-scheme:light; --paper:#eeefe6; --sky:#f9f7ef; --fog:#dce9df; --ink:#183e36; --text:#49645c;
  --accent:#267762; --faint:#6c847a; --stroke:#315d4a25; --panel:#fffef7df; --tint:#5a9a7a0c;
  --tool:#fffffa93; --solid:#fafaf2; --scene:1; --sun:.78; --shadow:#33584612; --key:#ffffff67;
`;
const dark = `
  color-scheme:dark; --paper:#0e1819; --sky:#11201f; --fog:#071213; --ink:#e5f1e8; --text:#bad0c7;
  --accent:#89d5b8; --faint:#99b2aa; --stroke:#bddfcc2c; --panel:#203230ed; --tint:#9ee4c908;
  --tool:#233636cb; --solid:#1b2b2a; --scene:.62; --sun:.68; --shadow:#0003; --key:#d1fff40c;
`;

const css = `
.mtc {
  ${light}
  isolation:isolate; position:relative; display:grid; place-items:center; container:mtc / inline-size;
  width:100%; min-height:100%; overflow:clip; font:14px/1.5 system-ui,'PingFang SC','Microsoft YaHei',sans-serif;
  color:var(--ink); background:${grain},linear-gradient(155deg,var(--sky),transparent 58%),linear-gradient(var(--paper) 38%,var(--fog));
  background-size:150px 150px,cover,cover; --serif:'Songti SC','STSong','Noto Serif CJK SC','SimSun',serif;
}
@media (prefers-color-scheme:dark) { .mtc { ${dark} } }
:is([data-theme=dark],[data-color-mode=dark],.dark) .mtc { ${dark} }
:is([data-theme=light],[data-color-mode=light],.light) .mtc { ${light} }
.mtc *, .mtc *::before, .mtc *::after { box-sizing:border-box }
.mtc :is(h2,h3,h4,p) { margin:0; color:inherit }
.mtc::before,.mtc-sun { position:absolute; pointer-events:none; z-index:-1 }
.mtc::before { content:''; inset:0; background:${mountains} center bottom/100% 100% no-repeat; opacity:var(--scene) }
.mtc-sun { width:clamp(52px,6.1cqw,108px); aspect-ratio:1; top:21%; left:9.1%; border-radius:50%; opacity:var(--sun);
  background:${grain},linear-gradient(#df8970,#f3b793); box-shadow:0 0 46px #f4a68838 }
.mtc-layout {
  --unit:clamp(22px,min(4cqw,(100svh - 184px)/20),35px); --side:clamp(158px,5.84 * var(--unit),204px);
  --gap:clamp(16px,3cqw,28px); --pad:clamp(17px,var(--unit) * .72,25px);
  --radius:18px; width:max-content; padding:26px 0; user-select:none; -webkit-user-select:none;
}
.mtc-icon { flex:none; width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linejoin:round; stroke-linecap:round }
.mtc-header,.mtc-title,.mtc-heading,.mtc-stat,.mtc-button,.mtc-key,.mtc-keys,.mtc-touch { display:flex; align-items:center }
.mtc-header { min-height:48px; gap:12px; margin:0 0 24px }
.mtc .mtc-title { gap:13px; margin-right:auto; font:700 32px/1.2 var(--serif); letter-spacing:.13em }
.mtc-icon-emblem { width:44px; height:44px; color:var(--accent); stroke-width:1.65 }
.mtc-icon-emblem path { fill:none }
.mtc-seal { border-radius:4px; background:#b85742; color:#fff9e8; font:600 14px/22px var(--serif); text-align:center;
  letter-spacing:0; width:22px; box-shadow:inset 0 0 0 2px #b85742,inset 0 0 0 3px #ffead28c; transform:rotate(-5deg); margin-left:-5px }
.mtc-button {
  font:inherit; font-weight:550; line-height:1.3; appearance:none; cursor:pointer; touch-action:manipulation;
  color:var(--ink); background:var(--tool); border:1px solid var(--stroke); border-radius:13px; justify-content:center;
  padding:0 12px; gap:9px; transition:transform .16s,opacity .16s; box-shadow:0 3px 8px var(--shadow); -webkit-tap-highlight-color:transparent;
}
.mtc-button:disabled { opacity:.6; cursor:default }
.mtc-button:focus-visible,.mtc-board:focus-visible { outline:2px solid var(--accent); outline-offset:4px }
.mtc-tool { height:40px; gap:8px; font-size:14px; border-radius:24px; padding:0 16px; box-shadow:none }
.mtc-tool:has(> svg:only-child) { width:40px; padding:0 }
.mtc-tool .mtc-icon { width:18px; height:18px }
.mtc-settings { color:var(--accent); font-variant-numeric:tabular-nums }
.mtc-settings:disabled { opacity:1; color:var(--text); background:var(--tint) }
@media (hover:hover) { .mtc-button:enabled:hover { transform:translateY(-2px); border-color:var(--accent) } }
.mtc-button:enabled:active { transform:scale(.96) }
.mtc-field {
  display:grid; grid-template-columns:var(--side) calc(var(--unit) * 10 + 14px) var(--side);
  grid-template-rows:57% 1fr auto; height:calc(var(--unit) * 20 + 14px); column-gap:var(--gap);
}
.mtc-panel {
  min-height:0; padding:var(--pad); background:linear-gradient(150deg,var(--tint),transparent),var(--panel);
  border:1px solid var(--stroke); border-radius:var(--radius); display:flex; flex-direction:column;
  box-shadow:0 10px 30px var(--shadow),inset 0 1px 0 #ffffff21;
}
.mtc .mtc-heading { gap:9px; font-size:16px; font-weight:600; line-height:24px; letter-spacing:.08em }
.mtc-heading .mtc-icon,.mtc-stat .mtc-icon { color:var(--accent) }
.mtc-stats { grid-area:1/1/2/2; justify-content:space-between }
.mtc-stat { gap:8px; color:var(--text); font-size:14px; font-weight:500 }
.mtc-stat .mtc-icon { width:17px; height:17px }
.mtc-value { margin-left:auto; font:600 19px/1.25 ui-rounded,'Segoe UI',sans-serif; font-variant-numeric:tabular-nums; color:var(--ink) }
.mtc-best .mtc-icon { color:#c9974d }
.mtc-score { display:block; position:relative; padding-bottom:calc(var(--unit) * .57); border-bottom:1px solid var(--stroke);
  font-weight:550; letter-spacing:.07em; color:var(--text) }
.mtc-score .mtc-value { display:block; letter-spacing:-.025em; font-size:calc(var(--unit) * 7.5 / var(--digits)); color:var(--accent); margin-top:5px }
.mtc-hold { grid-area:2/1/4/2; margin-top:var(--gap) }
.mtc-next { grid-area:1/3/3/4 }
.mtc-next .mtc-heading { margin-bottom:5px }
.mtc-slot { display:grid; place-items:center; container-type:size; flex:1; min-height:0; transition:opacity .2s }
.mtc-slot + .mtc-slot { border-top:1px dashed var(--stroke) }
.mtc-hold .mtc-slot { margin-top:var(--pad); background:var(--tint); border:1px dashed var(--stroke); border-radius:12px }
.mtc-hold .mtc-icon-lotus { width:47px; height:47px; color:var(--accent); stroke-width:1.15; opacity:.32 }
.mtc-slot[data-used=true] { opacity:.5 }
.mtc-shape { --mini:min(23cqw,28cqh,28px); display:grid; grid-auto-rows:var(--mini); grid-auto-columns:var(--mini); filter:drop-shadow(0 3px 3px var(--shadow)) }
.mtc-shape .mtc-jade { border-radius:calc(var(--mini) * .17); box-shadow:inset 0 1px 1px #fff8,inset 0 -2px 1px #153e3930,0 0 0 .65px #244d411a }
.mtc-actions { grid-area:3/3/4/4; display:grid; gap:13px; padding-top:var(--gap) }
.mtc-actions .mtc-button { height:clamp(46px,var(--unit) * 1.78,60px); font-size:16px; letter-spacing:.04em }
.mtc-primary { background:linear-gradient(115deg,#287963,#145a4d); border-color:#225d4a; box-shadow:0 5px 14px #13554630,inset 0 1px #ffffff26; color:#fffef6 }
.mtc-icon-play,.mtc-icon-pause { stroke:none; fill:currentColor }
.mtc-restart { background:var(--panel) }
.mtc-board {
  grid-area:1/2/4/3; width:100%; height:100%; outline:none; overflow:hidden; position:relative; padding:7px;
  border-radius:var(--radius); background:linear-gradient(150deg,#36574e,#192e29);
  box-shadow:0 16px 30px #0a332524,0 3px 7px #0a322522,inset 0 1px 1px #f5ffef4d;
}
.mtc-grid {
  width:100%; height:100%; position:relative; display:grid; grid-template:repeat(20,1fr)/repeat(10,1fr);
  background:radial-gradient(ellipse at 55% 28%,#213e38,#142f2b 68%,#112823); border-radius:calc(var(--radius) - 6px);
  box-shadow:0 0 0 1px #87b1a350,inset 0 1px 12px #091c1740; overflow:hidden;
}
.mtc-grid::before {
  content:''; position:absolute; inset:0; pointer-events:none;
  background:linear-gradient(to right,#ceffe611 1px,transparent 1px),linear-gradient(to bottom,#ceffe611 1px,transparent 1px);
  background-size:10% 5%;
}
.mtc-cell { min-width:0; min-height:0; position:relative; margin:1px; border-radius:calc(var(--unit) * .17) }
.mtc-jade {
  background:linear-gradient(145deg,#fff4,transparent 48%,#19412d0e),var(--jade);
  box-shadow:inset 0 1.5px 1px #fff8,inset 0 -2px 1px #0d322741,inset 0 0 0 1px #ffffff30;
}
.mtc-jade::before { content:''; position:absolute; inset:9%; border:1px solid #fffff027; border-radius:inherit }
.mtc-flower::after { content:''; position:absolute; inset:16%; background:${flower} center/contain no-repeat; filter:drop-shadow(0 1px 1px #28554627) }
.mtc-ghost { border:1.5px dashed var(--jade); background:color-mix(in srgb,var(--jade) 11%,transparent); opacity:.81 }
.mtc-shade:not([hidden]) { position:absolute; inset:6px; display:flex; flex-direction:column; align-items:center; justify-content:center;
  gap:12px; color:#fffdf2; border-radius:12px; background:#0b241fce; animation:mtc-fade .18s ease-out }
.mtc-shade strong { font:600 28px/1.6 var(--serif); letter-spacing:.12em }
.mtc-shade .mtc-icon { color:#b6e5ce; width:40px; height:40px }
.mtc-shade span { color:#d2e6db }
.mtc[data-status=paused] .mtc-board { cursor:pointer }
.mtc-keys { justify-content:space-between; height:26px; margin:20px 0 0; font-size:13px; color:var(--text) }
.mtc-key { gap:4px }
.mtc-key span { margin-left:3px }
.mtc kbd { display:inline-grid; place-items:center; min-width:25px; height:24px; padding:0 6px; color:var(--ink); font:500 13px/1 system-ui,sans-serif;
  background:var(--key); border-radius:6px; border:1px solid var(--stroke); box-shadow:0 1px 0 var(--stroke) }
.mtc-heading kbd { margin-left:auto; color:var(--text); letter-spacing:0 }
.mtc-touch { display:none; gap:6px; margin-top:14px }
.mtc-pad { flex:1; flex-direction:column; height:58px; border-radius:10px; padding:0; gap:4px; font-size:11px; touch-action:none }
.mtc-pad .mtc-icon { width:22px; height:22px }
.mtc-dialog { width:min(410px,90vw); margin:auto; padding:clamp(16px,5vw,26px); border:1px solid var(--stroke); background:var(--solid);
  color:var(--ink); font-size:14px; line-height:1.85; border-radius:21px; box-shadow:0 16px 84px #0a191935 }
.mtc-dialog[open] { animation:mtc-fade .18s ease-out }
.mtc-dialog::backdrop { background:#0e28235e }
.mtc-help .mtc-tool { float:right }
.mtc-dialog h3 { font:700 24px/40px var(--serif); letter-spacing:.08em }
.mtc-dialog h4 { margin:16px 0 2px; font-size:16px; color:var(--accent) }
.mtc-dialog p { margin-top:9px; color:var(--text) }
.mtc-help .mtc-history { border-top:1px solid var(--stroke); padding-top:14px; margin-top:18px; font-size:13px; white-space:pre-line; overflow-wrap:anywhere }
.mtc-choices,.mtc-setup-actions { display:flex; gap:8px; margin-top:8px }
.mtc-setup .mtc-button { flex:1; height:44px; border-radius:11px; padding:0 4px }
.mtc-choices .mtc-button { box-shadow:none; font-size:15px }
.mtc-choices [aria-pressed=true] { color:var(--accent); border-color:currentColor; background:color-mix(in srgb,var(--accent) 10%,var(--solid)); font-weight:700 }
.mtc-setup .mtc-speed { font-size:13px; font-variant-numeric:tabular-nums }
.mtc-setup-actions { margin-top:22px }
@keyframes mtc-fade { from { opacity:0; transform:translateY(4px) } }
@media (pointer:coarse) {
  .mtc-touch { display:flex } .mtc-keys { display:none }
  .mtc-layout { --unit:clamp(22px,min(4cqw,(100svh - 210px)/20),35px) }
}
@container mtc (max-width:679px) {
  .mtc-sun { top:8%; left:65%; width:42px }
  .mtc-layout { --unit:clamp(16px,min(5.65cqw,(100svh - 256px)/20),26px); --side:min(30cqw,max(100px,5.7 * var(--unit)));
    --gap:clamp(7px,2.8cqw,.58 * var(--unit)); --pad:clamp(6px,2.6cqw,.45 * var(--unit)); --radius:13px; padding:14px 0 }
  .mtc-header { min-height:38px; margin-bottom:13px; gap:7px }
  .mtc .mtc-title { font-size:clamp(18px,5.5cqw,26px); gap:8px; letter-spacing:.08em }
  .mtc-icon-emblem { width:30px; height:30px }
  .mtc-seal { font-size:11px; line-height:18px; width:18px; margin-left:0 }
  .mtc-tool { height:34px; font-size:12px; padding:0 9px; gap:5px }
  .mtc-tool:has(> svg:only-child),.mtc-guide { width:34px; padding:0 }
  .mtc-guide span,.mtc-settings .mtc-icon { display:none }
  .mtc-header .mtc-settings { padding:0 7px }
  .mtc-header .mtc-title { font-size:clamp(17px,min(5cqw,var(--unit)),24px) }
  .mtc-field { grid-template-columns:calc(var(--unit) * 10 + 10px) var(--side); grid-template-rows:64px 1fr 1.95fr auto;
    height:calc(var(--unit) * 20 + 74px + var(--gap)); gap:var(--gap) }
  .mtc-board { grid-area:2/1/5/2; padding:5px }
  .mtc-stats { grid-area:1/1/2/3; flex-direction:row; align-items:center; padding:6px }
  .mtc-stat { display:flex; flex:1; gap:2px; flex-direction:column; font-size:11px; letter-spacing:0; padding:0; border:0 }
  .mtc-stat .mtc-icon,.mtc-heading kbd,.mtc-keys { display:none }
  .mtc-score,.mtc-best { flex:1.3 }
  .mtc-stat .mtc-value { font-size:17px; margin:0 }
  .mtc-hold { grid-area:2/2/3/3; margin:0 }
  .mtc-next { grid-area:3/2/4/3 }
  .mtc-hold .mtc-slot { margin-top:4px; border:0 }
  .mtc-hold .mtc-icon-lotus { width:min(28px,90cqh); height:min(28px,90cqh) }
  .mtc .mtc-heading { font-size:13px; line-height:18px; gap:5px; letter-spacing:0; margin-bottom:0 }
  .mtc-heading .mtc-icon,.mtc-actions .mtc-icon { width:15px; height:15px }
  .mtc-actions { grid-area:4/2/5/3; gap:7px; padding:0 }
  .mtc-actions .mtc-button { height:clamp(35px,11cqw,46px); font-size:clamp(12px,3.3cqw,15px); letter-spacing:0; padding:0; gap:5px; border-radius:10px }
  .mtc-touch { display:flex }
  .mtc-cell { margin:.75px }
  .mtc-shade strong { font-size:22px }
  .mtc-shade span { font-size:12px }
}
@container mtc (max-width:345px) {
  .mtc-header .mtc-seal,.mtc-actions .mtc-icon,.mtc-blooms { display:none }
  .mtc-header .mtc-tool:not(.mtc-settings) { width:30px; padding:0 }
  .mtc-header { gap:4px }
  .mtc .mtc-title { gap:5px }
  .mtc-stat .mtc-value { font-size:14px }
}
@media (prefers-reduced-motion:reduce) {
  .mtc *, .mtc *::before, .mtc *::after { transition:none!important; animation:none!important }
}
`;

export function injectTetrisStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-mini-tetris-calm', '');
    style.textContent = css;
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
