const sheets = new WeakMap();

// The two margins are independent ink washes, so a narrow panel can crop them
// without stretching the mountains or the bamboo. All artwork is local.
function image(body, width = 560, height = 780) {
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(source)}")`;
}

function landscape(right) {
  let seed = right ? 235 : 176;
  function random(n) {
    seed = (seed * 16807) % 2147483647;
    return Math.floor(seed / 2147483647 * n);
  }
  // Subdivide a ridgeline into uneven brush edges, then let the ink fade below it.
  function ridge(heights, alpha, trees = false) {
    const points = [];
    function edge(x, y, u, v, spread) {
      if (u - x < 4) {
        points.push([x, y]);
        return;
      }
      const mid = (x + u) >> 1, h = ((y + v) >> 1) + random(spread * 2) - spread;
      edge(x, y, mid, h, spread * .64);
      edge(mid, h, u, v, spread * .64);
    }
    for (let i = 1; i < heights.length; i++) {
      edge((i - 1) * 50, heights[i - 1], i * 50, heights[i], 13);
    }
    const h = Math.max(...heights) + 104;
    const shape = `M0 ${h}L${points.join(' ')}L${points.at(-1)[0]} ${h}Z`;
    let marks = '';
    for (let i = 0; i < points.length; i += 3) {
      const [x, y] = points[i];
      const s = random(8) + 3;
      marks += `<path d="M${x} ${y}l${s} ${random(55)} -${s + 12} ${random(70)}Z" opacity=".09"/>`;
      if (trees && random(3)) marks += `<use href="#pine" transform="translate(${x} ${y + 6}) scale(.${s + 6})"/>`;
    }
    return `<g opacity="${alpha}"><path d="${shape}" fill="url(#wash)"/><path transform="translate(3 4)" d="${shape}" fill="url(#wash)" opacity=".25"/>${marks}</g>`;
  }
  const defs = `<defs>
    <linearGradient id="wash" x2="0" y2="1"><stop stop-color="#34655a"/><stop offset="1" stop-color="#819989" stop-opacity="0"/></linearGradient>
    <g id="pine"><path d="M-3 0Q5-47-4-94Q9-49 3 0"/>
    ${Array.from({ length: 11 }, (_, i) => {
      const w = 8 + i * 2, y = i * 6 - 93, x = random(9) - 5;
      return `<path d="M${x} ${y}l${-w} 12 7 -1 -5 5 ${w} -5 ${w - 2} 4 -6 -5 8 2Z"/>`;
    }).join('')}</g>
  </defs>`;
  let art = defs + '<g fill="#31584e">';
  if (!right) {
    art += '<circle cx="208" cy="230" r="52" fill="#db7951" opacity=".69"/>';
    for (const [x, y, s] of [[275, 168, .95], [305, 146, .7], [330, 154, .52], [255, 146, .48]]) {
      art += `<path transform="translate(${x} ${y}) scale(${s})" d="M-15-5Q-6-5 0 1Q7-8 17-8Q7-6 1 5L-2 4Q-4-1-15-5" opacity=".85"/>`;
    }
  } else art += '<g transform="translate(560) scale(-1 1)">';
  art += ridge([234, 248, 281, 263, 306, 271, 258, 305, 329, 339, 359, 384], .21);
  art += ridge([340, 305, 287, 346, 385, 348, 375, 339, 395, 420, 437], .33);
  art += ridge([307, 336, 376, 410, 429, 446, 418, 464, 484, 469, 492], .43, true);
  art += ridge([500, 476, 494, 486, 515, 530, 575, 592, 650], .4, true);
  art += ridge([423, 473, 511, 556, 595, 632, 668, 685], .73, true);
  if (!right) {
    // A small two-eaved pavilion on the near bank.
    art += `<g transform="translate(147 549)" fill="#244b41" opacity=".94">
      <path d="M-38 0H38L29-6H-29ZM-27-7V-41H-23V-7ZM27-7V-41H23V-7ZM-14-7V-41H-11V-7ZM14-7V-41H11V-7Z"/>
      <path d="M-45-46Q-30-39 0-63Q30-39 45-46L31-36H-31ZM-34-67Q-18-61 0-87Q18-61 34-67L21-58H-21ZM-18-60H-15V-46H-18ZM18-60H15V-46H18Z"/>
      <path d="M0-97V-80M-30-11H30M-31-16H31M-35-39V-32M35-39V-32" stroke="#244b41" stroke-width="2"/>
    </g>`;
  }
  for (const [x, y, scale] of [[4, 490, 1.24], [30, 498, .78], [64, 513, 1.02], [87, 536, .6], [99, 543, .4], [189, 583, .47], [205, 599, .74], [235, 621, .43]]) {
    art += `<use href="#pine" transform="translate(${x} ${y}) scale(${scale})" opacity=".82"/>`;
  }
  art += ridge([556, 580, 620, 670, 711, 737, 774], .75, true);
  if (right) art += `</g>${bamboo()}`;
  return image(`${art}</g>`);
}

function bamboo() {
  // Offset highlights and dark knots along each tapering culm.
  function stalk(x, y, angle, scale, opacity) {
    let sections = '';
    for (let i = 0; i < 7; i++) {
      const w = 14 - i * 1.48;
      sections += `<g transform="translate(${i * i * -.88} ${-117 * i}) rotate(${-i * .85})">
        <path d="M${-w} 1Q${-w + 3} -59 ${1 - w} -114L${w} -115Q${w - 3} -62 ${w} 0Z"/>
        <path d="M${1 - w} -2L${4 - w} -113L${7 - w} -110L${4 - w} -4Z" fill="#eee8c8" opacity=".24"/>
        <path d="M${-w - 3} -112Q${-w} -119 -2 -116L${w + 2} -120L${w + 3} -112L0 -114Z"/>
      </g>`;
    }
    return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})" opacity="${opacity}">${sections}</g>`;
  }
  const branch = `<defs><path id="leaf" d="M0 0C-6-8-46-17-87 0C-56-6-29 11 0 0Z"/>
    <g id="spray">
      <path d="M0 0Q-102-93-206-85Q-101-88 0 5M-49-37Q-94-100-118-118Q-89-99-46-37M-92-60Q-168-53-205-30Q-169-56-89-63M-140-78Q-176-128-218-132Q-174-124-145-78"/>
      ${[[-62,-45,-73,1],[-74,-72,82,.85],[-94,-95,27,1.18],[-104,-106,61,.8],[-128,-74,54,.87],[-134,-55,-55,.9],[-163,-47,-81,.72],[-186,-39,-24,1.15],[-175,-43,-52,1.45],[-180,-84,6,1.15],[-193,-85,-22,.93],[-179,-116,49,1],[-204,-129,12,1.17],[-153,-91,-7,.67]].map(([x,y,a,s]) => `<use href="#leaf" transform="translate(${x} ${y}) rotate(${a}) scale(${s})"/>`).join('')}
    </g></defs>`;
  return `${branch}<defs><linearGradient id="fade" x2="0" y2="1"><stop stop-color="white" stop-opacity="0"/><stop offset=".15" stop-color="white"/></linearGradient>
    <mask id="tips" maskUnits="userSpaceOnUse" x="0" y="0" width="560" height="780"><rect width="560" height="780" fill="url(#fade)"/></mask></defs>
    <g fill="#254f40" mask="url(#tips)">
    ${stalk(426, 782, 12, .88, .31)}${stalk(568, 801, -6, 1.1, .85)}${stalk(518, 819, 7, 1.03, .72)}
    ${[[552,260,28,.85,.36],[545,387,-32,.95,.36],[520,563,5,.99,.48],[554,708,-37,1.08,.55],[455,286,-9,1,.89],[455,286,-48,.68,.83],[472,400,57,.63,.9],[497,642,-5,1.14,.92],[506,647,-47,.82,.78],[555,744,54,.83,.92],[512,165,12,.73,.86]].map(([x,y,a,s,o]) => `<use href="#spray" transform="translate(${x} ${y}) rotate(${a}) scale(${s})" opacity="${o}"/>`).join('')}
  </g>`;
}

const light = `
  color-scheme: light;
  --mj-bg:#f7f5ea; --mj-panel:#fffdf5e6; --mj-solid:#fffdf5; --mj-soft:#ebece0;
  --mj-text:#173e35; --mj-muted:#586e61; --mj-line:#284c372f; --mj-jade:#126550;
  --mj-active:#165e4d; --mj-on:#fffef2; --mj-hover:#e1ece0; --mj-red:#b74030;
  --mj-path:#fff9e6; --mj-ink-a:#255d4d; --mj-ink-b:#15493e; --mj-ink-c:#103d34;
  --mj-bevel:#497262; --mj-trail:#56bca6; --mj-answer:#d48320;
  --mj-mist-a:#f9f9eb; --mj-mist-b:#adcbbe; --mj-frame:#f5edd3; --mj-gold:#aa8750;
  --mj-art:.93; --mj-wash:#bfd6c74a; --mj-shadow:#1a38241a;`;
const dark = `
  color-scheme: dark;
  --mj-bg:#101b1a; --mj-panel:#192c29ed; --mj-solid:#192c29; --mj-soft:#0e211f;
  --mj-text:#efefdb; --mj-muted:#b5cbbe; --mj-line:#b3dac935; --mj-jade:#83d9b4;
  --mj-active:#73cca9; --mj-on:#0c3026; --mj-hover:#244b41; --mj-red:#e57159;
  --mj-path:#122825; --mj-ink-a:#548c79; --mj-ink-b:#3c7769; --mj-ink-c:#396758;
  --mj-bevel:#6b9882; --mj-trail:#8fd9cb; --mj-answer:#ffbf61;
  --mj-mist-a:#152422; --mj-mist-b:#304841; --mj-frame:#263c34; --mj-gold:#cead70;
  --mj-art:.62; --mj-wash:#41695442; --mj-shadow:#0005;`;

function stylesheet() {
  const grain = image(`<filter id="f"><feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#f)" opacity=".32"/>`, 164, 164);
  return `
.mj-app {${light}}
@media (prefers-color-scheme:dark) { .mj-app {${dark}} }
:is(.dark,[data-theme="dark"],[data-color-scheme="dark"]) .mj-app {${dark}}
:is(.light,[data-theme="light"],[data-color-scheme="light"]) .mj-app {${light}}
.mj-app, .mj-app * { box-sizing:border-box; }
.mj-app {
  container:jade / inline-size; width:100%; min-width:0; position:relative; isolation:isolate;
  color:var(--mj-text); font:14px/1.5 "PingFang SC","Microsoft YaHei",system-ui,sans-serif;
  background:radial-gradient(ellipse at 50% 25%,transparent 28%,var(--mj-wash)),var(--mj-bg);
}
.mj-scene {
  position:relative; overflow:hidden; z-index:0; padding:24px clamp(12px,3cqi,40px) 18px;
  min-height:100%; display:flex; flex-direction:column; align-items:center;
}
.mj-scene::before, .mj-scene::after {
  content:""; position:absolute; pointer-events:none; inset:0; z-index:-1;
}
.mj-scene::before {
  background:${landscape(false)} left bottom / min(43cqi,77vh) auto no-repeat,
             ${landscape(true)} right bottom / min(43cqi,77vh) auto no-repeat;
  opacity:var(--mj-art);
}
.mj-scene::after { background-image:${grain}; mix-blend-mode:multiply; opacity:.46; z-index:3; }
.mj-app button, .mj-app select {
  color:inherit; font:inherit; letter-spacing:.02em; white-space:nowrap; cursor:pointer;
  border:1px solid var(--mj-line); margin:0; background:var(--mj-panel); border-radius:9px;
  padding:0 15px; height:40px; min-width:0; touch-action:manipulation;
}
.mj-app button {
  display:inline-flex; align-items:center; justify-content:center; gap:7px;
  transition:transform .15s ease,opacity .15s ease;
}
.mj-app button:disabled { opacity:.5; cursor:default; }
.mj-app button:enabled:hover, .mj-app select:hover { background:var(--mj-hover); }
.mj-app button:enabled:active { transform:translateY(1px); }
.mj-app :focus-visible { outline:2px solid var(--mj-jade); outline-offset:3px; }
.mj-app .mj-icon { width:18px; height:18px; display:block; flex:none; }
.mj-header,.mj-tools { width:min(100%,1024px); display:flex; align-items:center; }
.mj-header { height:44px; gap:12px; }
.mj-brand { width:40px; height:40px; flex:none; transform:rotate(-3deg); }
.mj-app .mj-title {
  margin:0; font:700 39px/1 STXingkai,"Xingkai SC",STKaiti,KaiTi,"Songti SC",serif;
  letter-spacing:.09em; color:var(--mj-text); white-space:nowrap;
}
.mj-nav { display:flex; align-items:center; margin-left:auto; gap:15px; }
.mj-nav button { background:transparent; border:none; padding:0 7px; }
.mj-nav button + button { position:relative; }
.mj-nav button + button::before,.mj-metric + .mj-metric::before {
  content:""; position:absolute; left:-8px; height:16px; width:1px; background:var(--mj-line);
}
.mj-tools {
  margin-top:16px; padding:11px 16px; gap:12px; justify-content:space-between;
  background:var(--mj-panel); box-shadow:0 4px 16px #24372009,inset 0 1px #fff2;
  border:1px solid var(--mj-line); border-radius:15px;
}
.mj-sizes { background:var(--mj-soft); padding:3px; border-radius:10px; display:flex; }
.mj-sizes button { height:34px; gap:5px; padding:0 13px; border:0; border-radius:8px; background:none; }
.mj-dimension { font-size:12px; opacity:.85; letter-spacing:0; }
.mj-app .mj-sizes button[aria-pressed="true"], .mj-app button[data-action="random"] {
  background:var(--mj-active); color:var(--mj-on); box-shadow:0 2px 5px var(--mj-shadow);
}
.mj-app button[data-action="random"]:hover { opacity:.9; }
.mj-picker { position:relative; }
.mj-picker select { appearance:none; padding:0 35px 0 38px; width:100%; }
.mj-picker .mj-icon { position:absolute; left:13px; top:11px; pointer-events:none; }
.mj-picker .mj-icon:last-child { left:auto; right:10px; width:15px; }
.mj-app button[data-action="daily"][aria-pressed="true"], .mj-actions button[aria-pressed="true"] {
  color:var(--mj-jade); border-color:currentColor; background:var(--mj-hover);
}
.mj-app button[data-action="fog"] { background:none; border:none; padding:0 3px; }
.mj-toggle { display:flex; width:37px; flex:none; background:#9ca89f; padding:3px; border-radius:99px; margin-left:3px; }
.mj-toggle::after {
  content:""; width:15px; height:15px; background:white; box-shadow:0 1px 3px #0002;
  border-radius:50%; transition:transform .2s;
}
.mj-app [aria-checked="true"] .mj-toggle { background:var(--mj-active); }
.mj-app [aria-checked="true"] .mj-toggle::after { transform:translateX(16px); }
.mj-game { display:flex; align-items:center; flex-direction:column; width:min(100%,clamp(372px,100svh - 335px,738px)); }
.mj-meters { display:flex; align-items:center; justify-content:center; height:60px; width:100%; }
.mj-metric { flex:1; display:flex; align-items:center; justify-content:center; position:relative; gap:7px; white-space:nowrap; }
.mj-metric + .mj-metric::before { left:0; height:18px; }
.mj-metric .mj-icon,.mj-actions .mj-icon { color:var(--mj-jade); }
.mj-value { font:600 23px/1.1 Georgia,"Times New Roman",serif; font-variant-numeric:tabular-nums; }
.mj-par { font:italic 14px Georgia,serif; margin-left:-3px; color:var(--mj-muted); }
.mj-frame {
  position:relative; width:100%; aspect-ratio:1; padding:13px; border-radius:14px;
  background:linear-gradient(135deg,#fff3,transparent 50%),var(--mj-frame);
  border:1px solid var(--mj-gold); outline:1px solid color-mix(in srgb,var(--mj-gold) 56%, transparent);
  outline-offset:-6px; box-shadow:0 17px 38px -7px var(--mj-shadow),0 3px 7px var(--mj-shadow),inset 0 1px #fffc;
}
.mj-corner { position:absolute; width:20px; height:20px; color:var(--mj-gold); border:solid currentColor; border-width:2px 0 0 2px; border-radius:4px 0 0; pointer-events:none; }
.mj-corner::before { content:""; position:absolute; width:5px; height:5px; left:1px; top:1px; border:1px solid; }
.mj-corner:nth-of-type(1) { left:4px; top:4px; }
.mj-corner:nth-of-type(2) { right:4px; top:4px; transform:rotate(90deg); }
.mj-corner:nth-of-type(3) { right:4px; bottom:4px; transform:rotate(180deg); }
.mj-corner:nth-of-type(4) { left:4px; bottom:4px; transform:rotate(270deg); }
.mj-board,.mj-grid { display:block; width:100%; aspect-ratio:1; border-radius:6px; }
.mj-board { cursor:crosshair; touch-action:manipulation; user-select:none; background:var(--mj-ink-b); }
.mj-app .mj-board:focus-visible { outline-offset:2px; outline-width:1px; }
.mj-light { animation:mj-glow 1.25s ease-in-out infinite alternate; }
@keyframes mj-glow { from { opacity:.68; transform:scale(.86); } to { opacity:1; transform:scale(1.04); } }
.mj-review:not([hidden]) {
  width:100%; display:flex; align-items:center; gap:5px; margin-top:10px; height:20px;
  font-size:13px; font-variant-numeric:tabular-nums; color:var(--mj-muted); white-space:nowrap;
}
.mj-review .mj-icon { width:15px; }
.mj-review strong { color:var(--mj-jade); }
.mj-progress { flex:1; width:0; min-width:0; margin:0 9px; height:5px; appearance:none; border:none; border-radius:9px; overflow:hidden; background:var(--mj-line); }
.mj-progress::-webkit-progress-bar { background:transparent; }
.mj-progress::-webkit-progress-value { background:var(--mj-jade); }
.mj-progress::-moz-progress-bar { background:var(--mj-jade); }
.mj-actions { margin-top:9px; display:flex; gap:12px; width:100%; }
.mj-actions button { flex:1; height:42px; padding:0; box-shadow:0 2px 4px #132e1308; }
.mj-note { margin-top:10px; min-height:18px; display:flex; align-items:center; justify-content:center; gap:7px; font-size:12.5px; line-height:18px; color:var(--mj-muted); text-align:center; }
.mj-app .mj-note .mj-icon { width:17px; }
.mj-pad { display:none; margin-top:18px; grid-template-columns:repeat(3,54px); gap:5px; }
.mj-pad button { height:44px; }
.mj-pad .mj-label,.mj-dialog [data-action="close"] .mj-label { display:none; }
.mj-pad [data-action="up"] { grid-column:2; }
.mj-pad [data-action="left"] { grid-column:1; }
.mj-pad [data-action="left"] svg { transform:rotate(-90deg); }
.mj-pad [data-action="right"] svg { transform:rotate(90deg); }
.mj-pad [data-action="down"] svg { transform:rotate(180deg); }
.mj-completion:not([hidden]) {
  margin-top:9px; padding:3px 9px; min-height:50px; display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:0 12px;
  width:100%; border-radius:9px; background:var(--mj-active); color:var(--mj-on); animation:mj-arrive .3s ease-out;
}
.mj-completion:not([hidden]) ~ .mj-actions { margin-top:8px; }
.mj-completion:not([hidden]) ~ :is(.mj-note,.mj-pad) { display:none; }
.mj-stars { color:#fbd786; font-size:19px; letter-spacing:2px; text-shadow:0 1px 2px #6e461a94; }
.mj-recap { flex-basis:100%; text-align:center; font-size:12px; line-height:15px; }
@keyframes mj-arrive { from { transform:translateY(-6px); opacity:0; } }
.mj-dialog { color:var(--mj-text); background:var(--mj-solid); padding:26px; width:min(398px,92vw); border:1px solid var(--mj-line); border-radius:16px; box-shadow:0 12px 46px #07181530; }
.mj-dialog::backdrop { background:#0a221d70; }
.mj-dialog .mj-heading { margin:0 0 16px; font:700 24px STKaiti,KaiTi,serif; }
.mj-dialog [data-action="close"] { position:absolute; top:18px; right:18px; padding:0; width:36px; height:36px; border:none; background:none; }
.mj-caption { display:block; margin:16px 0 7px; font-weight:600; }
.mj-code-row,.mj-print-row,.mj-print-label { display:flex; align-items:center; gap:9px; }
.mj-code-row button { width:84px; padding:0; }
.mj-code {
  flex:1; min-width:0; height:40px; border:1px solid var(--mj-line); border-radius:8px;
  font:14px ui-monospace,monospace; color:var(--mj-text); background:var(--mj-solid); padding:0 10px;
}
.mj-code[readonly] { background:var(--mj-soft); cursor:text; }
.mj-code::placeholder { font:13px "Microsoft YaHei",sans-serif; color:var(--mj-muted); }
.mj-print-row { margin-top:20px; padding-top:18px; border-top:1px solid var(--mj-line); justify-content:space-between; }
.mj-print-label { cursor:pointer; gap:6px; }
.mj-print-label input { width:16px; height:16px; accent-color:var(--mj-jade); margin:0; }
.mj-print-row button,.mj-print-row button:enabled:hover { background:var(--mj-active); color:var(--mj-on); }
.mj-print-row button:enabled:hover { opacity:.9; }
.mj-share-status { margin-top:12px; min-height:20px; font-size:13px; color:var(--mj-muted); }
.mj-content strong { display:block; color:var(--mj-jade); margin-top:13px; }
.mj-content p { margin:4px 0; line-height:1.75; }
.mj-content small { display:block; color:var(--mj-muted); margin-top:16px; }
@media (max-height:780px) {
  @container jade (min-width:901px) {
    .mj-scene { padding-block:16px 12px; }
    .mj-header { height:40px; }
    .mj-tools { margin-top:12px; padding-block:8px; }
    .mj-meters { height:52px; }
    .mj-game { width:min(100%,max(362px,100svh - 290px)); }
    .mj-review:not([hidden]) { height:18px; margin-top:8px; }
    .mj-actions { margin-top:8px; }
    .mj-actions button { height:40px; }
    .mj-note { margin-top:8px; }
    .mj-scene:has(.mj-completion:not([hidden])) { padding-bottom:8px; }
    .mj-completion:not([hidden]),.mj-completion:not([hidden]) ~ .mj-actions { margin-top:7px; }
  }
}
@container jade (max-width:1000px) {
  .mj-tools { padding-inline:10px; gap:7px; }
  .mj-sizes button { padding:0 9px; }
  .mj-tools>button { padding-inline:10px; }
}
@container jade (max-width:900px) {
  .mj-tools { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); max-width:620px; }
  .mj-sizes { grid-column:span 2; }
  .mj-sizes button { flex:1; }
  .mj-header { max-width:620px; }
  .mj-picker select { text-align:center; }
  .mj-game { width:min(100%,clamp(372px,100svh - 382px,620px)); }
  .mj-scene::before { opacity:.47; }
}
@media (pointer:coarse) { .mj-pad { display:grid; } }
@container jade (max-width:600px) {
  .mj-scene { padding-block:16px; }
  .mj-scene::before { background-size:55cqi auto; opacity:.29; }
  .mj-header { height:36px; gap:7px; }
  .mj-app .mj-title { font-size:30px; letter-spacing:.05em; }
  .mj-brand { width:32px; height:32px; }
  .mj-nav { gap:5px; }
  .mj-nav button { gap:4px; font-size:13px; padding:0 4px; }
  .mj-nav button + button::before { display:none; }
  .mj-tools { margin-top:12px; padding:8px; }
  .mj-tools button,.mj-tools select,.mj-actions button { gap:5px; font-size:13px; padding:0; }
  .mj-picker .mj-icon:first-child,.mj-tools button[data-action="fog"] .mj-icon { display:none; }
  .mj-picker select { padding:0 20px 0 3px; }
  .mj-picker .mj-icon:last-child { right:5px; }
  .mj-toggle { margin:0; }
  .mj-meters { height:52px; }
  .mj-metric { font-size:13px; gap:4px; }
  .mj-value { font-size:20px; }
  .mj-par { margin-left:0; font-size:12px; }
  .mj-actions { gap:7px; margin-top:8px; }
  .mj-note { font-size:12px; }
  .mj-pad { display:grid; margin-top:10px; }
}
@container jade (max-width:540px) {
  .mj-sizes .mj-label,.mj-nav .mj-label { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
  .mj-nav button { width:34px; }
  .mj-nav .mj-icon { width:20px; height:20px; }
  .mj-dimension { font-size:13px; opacity:1; }
  .mj-metric .mj-icon { width:16px; }
  .mj-app button[data-action="fog"] { padding:0; gap:3px; }
  .mj-frame { padding:10px; }
  .mj-corner::before { height:3px; width:3px; }
}
@container jade (max-width:370px) {
  .mj-metric .mj-icon,.mj-tools .mj-icon,.mj-actions .mj-icon,.mj-note .mj-icon { display:none; }
  .mj-picker select { padding:0; appearance:auto; }
  .mj-tools { gap:4px; padding:5px; }
  .mj-tools button,.mj-tools select,.mj-actions button,.mj-dimension { font-size:12px; }
  .mj-value { font-size:18px; }
  .mj-review:not([hidden]) { font-size:12px; gap:3px; }
  .mj-progress { margin:0 3px; }
  .mj-dialog { padding:18px; }
  .mj-share,.mj-share button { font-size:13px; }
  .mj-code-row button { width:66px; }
  .mj-print-row button { padding:0 8px; }
  .mj-share .mj-icon { display:none; }
}
@container jade (max-width:320px) {
  .mj-tools { grid-template-columns:1fr 1fr 1.2fr; }
  .mj-app .mj-title { font-size:25px; }
  .mj-brand { width:28px; height:28px; }
  .mj-nav { gap:3px; }
  .mj-nav button { width:30px; }
  .mj-review .mj-icon { display:none; }
  .mj-completion:not([hidden]) { font-size:13px; column-gap:6px; }
}
@media (prefers-reduced-motion:reduce) {
  .mj-app *, .mj-app *::after { animation:none !important; transition:none !important; }
}`;
}

let css;
export function injectMazeStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const node = doc.createElement('style');
    node.setAttribute('data-mini-maze-jade', '');
    node.textContent = css ??= stylesheet();
    doc.head.append(node);
    entry = { node, refs: 0 };
    sheets.set(doc, entry);
  }
  entry.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.refs === 0) {
      entry.node.remove();
      sheets.delete(doc);
    }
  };
}
