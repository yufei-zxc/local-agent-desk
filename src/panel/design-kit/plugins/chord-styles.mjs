const styles = new WeakMap();

// Self-contained vector scenery: the music staff, mountains and trees share the
// same viewBox, so the sun stays round as the card changes width.
function landscape(night) {
  const color = (day, dark) => night ? dark : day;
  const trees = points => points.map(([x, y, h]) =>
    `<use href="#pine" transform="translate(${x} ${y}) scale(${h / 100})"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="620" height="260" viewBox="0 0 620 260">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stop-color="${color('#b9e9dc', '#133632')}"/>
        <stop offset=".68" stop-color="${color('#f4f8df', '#34635d')}"/>
      </linearGradient>
      <radialGradient id="light">
        <stop stop-color="${color('#fff6bf', '#a8ddd2')}" stop-opacity=".86"/>
        <stop offset="1" stop-color="${color('#fffad6', '#9eded4')}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="ridge" x2="0" y2="1">
        <stop stop-color="${color('#59bba2', '#225753')}"/>
        <stop offset="1" stop-color="${color('#b9e8ca', '#62998e')}"/>
      </linearGradient>
      <linearGradient id="near" x2=".9" y2=".7">
        <stop stop-color="${color('#46ac90', '#19443f')}"/>
        <stop offset="1" stop-color="${color('#0c7667', '#0b2c2b')}"/>
      </linearGradient>
      <path id="pine" d="M0-100 -4-79 -2-80 -8-67 -5-68 -12-52 -7-54 -15-37 -9-39 -20-20 -12-23 -24-5 -2-10 -2 0 H2 V-10 L23-6 11-25 18-21 9-39 15-36 7-54 12-51 4-68 8-66 2-80 4-79Z"/>
      <path id="line" d="M0 170C165 206 184 38 321 77S491 139 660-26"/>
      <g id="note"><ellipse rx="6.5" ry="4.6" transform="rotate(-22)"/><path d="M5-1v-22q4 6 10 7l-1 5-7-4v14Z"/></g>
      <path id="star" d="M0-6Q0 0 5 0Q0 0 0 6Q0 0-5 0Q0 0 0-6"/>
    </defs>
    <path fill="url(#sky)" d="M0 0h620v260H0z"/>
    <circle cx="448" cy="86" r="134" fill="url(#light)"/>
    <circle cx="448" cy="86" r="38" fill="${color('#fffce2', '#dbfff3')}"/>
    <g fill="white" opacity=".65">
      <path d="M366 100q50-1 65-6t41-1q4-6 23-5l60 2-83 3-8 3zM184 52l73-3q12-6 23-2l52 2z"/>
      <use href="#star" x="236" y="108"/><use href="#star" x="349" y="43"/><use href="#star" x="512" y="35"/>
      <use href="#star" x="582" y="85"/><circle cx="366" cy="68" r="2"/><circle cx="570" cy="36" r="1.7"/>
    </g>
    <g fill="none" stroke="${color('#389c83', '#beffeb')}" stroke-width="1" opacity=".23">
      <use href="#line"/><use href="#line" y="6"/><use href="#line" y="12"/><use href="#line" y="18"/><use href="#line" y="24"/>
    </g>
    <g fill="${color('#14846c', '#c5ffec')}" opacity=".76">
      <g transform="translate(284 88) rotate(-12)">
        <ellipse rx="8" ry="5.6" transform="rotate(-20)"/><ellipse cx="21" cy="-5" rx="8" ry="5.6" transform="rotate(-20 21 -5)"/>
        <path d="M5-1v-29l24-5v29h-3v-22L8-24v23Z"/>
      </g>
      <use href="#note" transform="translate(367 119) rotate(9) scale(.8)"/>
      <use href="#note" transform="translate(526 89) rotate(15) scale(1.28)"/>
    </g>
    <path fill="${color('#a8ddca', '#407771')}" d="M0 180L203 123Q245 99 285 132L317 151Q342 147 369 155L431 127 446 130 492 108 520 116Q563 91 590 100L620 95V260H0Z"/>
    <path fill="url(#ridge)" d="M0 141L219 158Q247 163 288 141T363 142Q445 185 501 142L558 112Q592 95 620 76V260H0Z"/>
    <path fill="${color('#e3f6de', '#5c8b80')}" opacity=".85" d="M214 181H601V260H220Z"/>
    <path fill="${color('#6dc2a4', '#346b62')}" d="M0 123Q114 86 208 130T362 172L442 189 323 188 399 202H0Z"/>
    <path fill="${color('#fffbe2', '#89bfb2')}" d="M424 184h90l-76 2 19 4-75 4 52 1-6 3 82 8-178 5 133-8-110-10 80-4z"/>
    <g fill="${color('#389f88', '#25564f')}">
      <path d="M620 107Q568 142 505 158Q486 164 464 176L430 182 521 181 457 195 531 207H620Z"/>
      ${trees([[498,164,22],[507,161,29],[517,158,22],[522,155,32],[535,154,29],[545,151,23],[553,148,39],[560,142,19],[569,141,35],[577,136,47],[588,128,32],[599,128,33],[608,126,50],[618,123,50]])}
    </g>
    <path fill="${color('#50b399', '#21514b')}" d="M0 157Q142 181 232 175T371 216L486 246 563 260H0Z"/>
    <path fill="url(#near)" d="M248 260Q346 223 430 217T548 176T620 145V260Z"/>
    <g fill="${color('#147f6e', '#113a36')}">
      ${trees([[428,224,20],[437,221,29],[448,218,22],[454,220,32],[468,219,28],[482,215,57],[494,213,32],[501,211,46],[511,207,34],[522,201,57],[534,199,38],[540,193,40],[553,187,72],[566,179,52],[576,172,44],[590,169,66],[606,163,59],[615,164,65]])}
      <path d="M392 260Q477 238 516 205T620 166V260Z"/>
    </g>
    <g fill="${color('#095f57', '#082925')}">
      <path d="M439 260Q500 243 538 226L620 188V260Z"/>
      ${trees([[532,233,49],[548,227,38],[564,220,78],[576,215,48],[593,207,106],[614,204,87]])}
    </g>
  </svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const light = `
  color-scheme: light;
  --bg: #f4f7f6; --paper: #fff; --text: #182e29; --muted: #657773; --faint: #72837e;
  --edge: #dfe7e4; --divider: #e7eeeb; --recess: #f0f4f2; --hover: #f3fbf7;
  --accent: #048263; --strong: #007759; --tint: #e4f7ef; --outline: #16a27c;
  --card: #e0f5ec; --title: #104c3e; --caption: #40675d; --tag: #c1ebda;
  --tile: #ffffffc9; --tile-edge: #ffffff9c; --shade: #153a2b0a;
  --scene: var(--day-scene); --show-moon: block; --show-sun: none;
`;
const dark = `
  color-scheme: dark;
  --bg: #0e1314; --paper: #181f20; --text: #eaf3ef; --muted: #a2b4b1; --faint: #9bafaa;
  --edge: #34403f; --divider: #2a3635; --recess: #101717; --hover: #1f322f;
  --accent: #57ddaf; --strong: #84e9c2; --tint: #153c32; --outline: #3fc89b;
  --card: #15372f; --title: #dbfff0; --caption: #baddd0; --tag: #245844;
  --tile: #234d43e8; --tile-edge: #ffffff14; --shade: #0002;
  --scene: var(--night-scene); --show-moon: none; --show-sun: block;
`;

const css = `
.mct {
  ${light}
  --day-scene: ${landscape(false)};
  --night-scene: ${landscape(true)};
  container: mct / inline-size;
  width: 100%; min-height: 100%; background: var(--bg); color: var(--text);
  font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased; text-align: left;
}
@media (prefers-color-scheme: dark) { .mct { ${dark} } }
:where([data-theme="light"], .light) .mct, .mct[data-theme="light"] { ${light} }
:where([data-theme="dark"], .dark) .mct, .mct[data-theme="dark"] { ${dark} }
.mct, .mct *, .mct *::before, .mct *::after { box-sizing: border-box; }
.mct [hidden] { display: none !important; }
.mct h2, .mct p { margin: 0; padding: 0; }
.mct h2 { display: flex; align-items: center; gap: 10px; font: inherit; font-size: 18px; font-weight: 650; line-height: 26px; color: var(--text); }
.mct h2 .mct-icon { width: 23px; height: 23px; color: var(--accent); }
.mct button {
  appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  cursor: pointer; background: transparent; border: 0; padding: 0; color: inherit; margin: 0;
  font: inherit; line-height: 1.2; border-radius: 10px; white-space: nowrap;
  transition: transform .14s ease, opacity .14s ease; -webkit-tap-highlight-color: transparent;
}
.mct button:active { transform: scale(.97); }
.mct button:focus-visible { outline: 3px solid var(--outline); outline-offset: 2px; z-index: 3; }
.mct .mct-icon { display: block; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.85; flex-shrink: 0; }
.mct .mct-icon-moon { display: var(--show-moon); }
.mct .mct-icon-sun { display: var(--show-sun); }
.mct .mct-header { background: var(--paper); border-bottom: 1px solid var(--edge); }
.mct .mct-bar, .mct .mct-workspace { max-width: 1140px; width: 92%; margin-inline: auto; }
.mct .mct-bar { display: grid; grid-template-columns: 1fr auto 1fr; min-height: 78px; }
.mct .mct-brand, .mct .mct-logo, .mct .mct-tools, .mct .mct-tabs, .mct .mct-legend, .mct .mct-hint { display: flex; align-items: center; }
.mct .mct-brand { gap: 12px; font-size: 22px; font-weight: 700; letter-spacing: .02em; }
.mct .mct-logo { justify-content: center; width: 41px; height: 41px; border-radius: 12px; color: #fff; background: linear-gradient(145deg,#14aa82,#00775e); box-shadow: 0 3px 7px #00644818; }
.mct .mct-logo .mct-icon { width: 26px; height: 26px; stroke-width: 1.7; }
.mct .mct-tabs { align-items: stretch; gap: 34px; }
.mct .mct-tab { color: var(--muted); font-size: 16px; font-weight: 550; position: relative; padding: 0 6px; border-radius: 0; }
.mct .mct-tab[aria-selected=true] { font-weight: 650; color: var(--accent); }
.mct .mct-tab[aria-selected=true]::after { content: ''; position: absolute; inset: auto 0 -1px; height: 3px; background: var(--accent); border-radius: 3px 3px 0 0; }
.mct .mct-tools { justify-content: end; gap: 18px; }
.mct .mct-sound { font-size: 14px; font-weight: 500; height: 40px; color: var(--muted); }
.mct .mct-switch { background: #94a49f88; padding: 3px; width: 36px; height: 21px; border-radius: 12px; margin-left: 2px; }
.mct .mct-switch::before { content: ''; display: block; background: #fff; width: 15px; height: 15px; border-radius: 50%; box-shadow: 0 1px 3px #001c1240; transition: transform .18s; }
.mct .mct-sound[aria-checked=true] .mct-switch { background: #06966e; }
.mct .mct-sound[aria-checked=true] .mct-switch::before { transform: translateX(15px); }
.mct .mct-sound[aria-checked=true] .mct-icon { color: var(--accent); }
.mct .mct-theme { width: 38px; height: 38px; color: var(--muted); border: 1px solid var(--edge); border-radius: 50%; }

.mct .mct-workspace {
  --gap: 22px; --pad: 26px;
  display: grid; grid-template-columns: clamp(278px, 29.3%, 334px) minmax(0, 1fr);
  grid-template-areas: 'settings card' 'settings piano'; grid-template-rows: auto 1fr;
  gap: var(--gap); padding-block: clamp(24px, 4.5vh, 48px);
}
.mct .mct-panel { border: 1px solid var(--edge); border-radius: 19px; background: var(--paper); box-shadow: 0 4px 16px var(--shade); min-width: 0; }
.mct .mct-settings { grid-area: settings; padding: var(--pad); display: flex; flex-direction: column; }
.mct .mct-title-row { display: flex; align-items: center; justify-content: space-between; }
.mct .mct-segments { background: var(--recess); padding: 3px; border-radius: 10px; display: flex; gap: 2px; }
.mct .mct-segments button { color: var(--muted); height: 28px; font-size: 14px; font-weight: 550; border-radius: 7px; }
.mct .mct-signs button { font: 600 19px/1 "Segoe UI Symbol", sans-serif; width: 39px; height: 27px; }
.mct .mct-segments [aria-pressed=true] { background: var(--paper); color: var(--accent); box-shadow: 0 1px 5px #102e2224; }
.mct .mct-inversion { margin-top: 18px; }
.mct .mct-inversions button { width: clamp(46px, 5cqi, 60px); }
.mct .mct-section { flex: 1; display: flex; flex-direction: column; margin-top: var(--pad); padding-top: var(--pad); border-top: 1px solid var(--divider); }
.mct .mct-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 11px; margin-top: 18px; }
.mct .mct-option { background: var(--paper); color: var(--text); border: 1px solid var(--edge); font-weight: 550; }
.mct .mct-option span { font-size: 14px; font-weight: 450; color: var(--faint); }
.mct .mct-option[aria-pressed=true] { border-color: var(--outline); background: var(--tint); color: var(--strong); font-weight: 650; }
.mct .mct-option[aria-pressed=true] span { color: inherit; font-weight: 550; }
.mct .mct-roots, .mct .mct-triads { grid-template-columns: repeat(4,minmax(0,1fr)); gap: 10px; }
.mct .mct-roots button { font-size: 17px; min-height: 44px; font-weight: 600; }
.mct .mct-roots [aria-pressed=true], .mct .mct-primary { background: #008466; color: white; border-color: transparent; box-shadow: 0 3px 6px #007c6024; }
.mct .mct-qualities { flex: 1; grid-auto-rows: minmax(40px,1fr); gap: 9px 11px; }
.mct .mct-qualities button { justify-content: space-between; padding-inline: clamp(12px, 1.45cqi, 20px); }
.mct .mct-scales { margin-top: 14px; gap: 9px; grid-auto-rows: minmax(39px,1fr); flex: 1; margin-bottom: 21px; }
.mct .mct-source { font-size: 13px; color: var(--muted); }
.mct .mct-triads { margin-top: 14px; }
.mct .mct-triads button { flex-direction: column; gap: 2px; min-height: 53px; font-size: 15px; }
.mct .mct-triads button span { font-size: 12px; }
.mct .mct-all .mct-icon { width: 16px; height: 16px; }

.mct .mct-card {
  grid-area: card; position: relative; overflow: hidden; isolation: isolate;
  background: var(--card); padding: 29px 34px 31px; border-color: var(--tile-edge);
  color: var(--title); container: chord / inline-size;
}
.mct .mct-card::before {
  content: ''; position: absolute; inset: 0; z-index: -1;
  background: var(--scene) right center / auto 100% no-repeat;
  mask-image: linear-gradient(90deg, transparent 28%, #000 62%);
}
.mct .mct-card-title, .mct .mct-composition, .mct .mct-tiles { display: flex; align-items: center; }
.mct .mct-card-title { gap: 18px; }
.mct .mct-symbol { font: 680 60px/1.12 "Segoe UI", -apple-system, sans-serif; letter-spacing: -.045em; }
.mct .mct-bass { font-size: .7em; color: var(--strong); margin-left: .06em; }
.mct .mct-inverted .mct-symbol { font-size: clamp(30px, 11.5cqi, 60px); }
.mct .mct-inverted .mct-badge { white-space: nowrap; }
.mct .mct-badge { font-size: 15px; font-weight: 600; padding: 5px 13px; border-radius: 18px; color: var(--strong); background: var(--tag); }
.mct .mct-description { margin: 8px 0 22px; font-size: 15px; color: var(--caption); line-height: 23px; }
.mct .mct-tiles { gap: 10px; }
.mct .mct-tile {
  display: grid; justify-items: center; align-content: center; gap: 2px; width: 64px; height: 66px;
  border-radius: 12px; border: 1px solid var(--tile-edge); background: var(--tile); box-shadow: 0 2px 5px var(--shade);
}
.mct .mct-tile b { font-size: 23px; font-weight: 650; line-height: 1.24; }
.mct .mct-tile span { font-size: 12px; color: var(--caption); }
.mct .mct-copy { font-size: 14px; font-weight: 550; color: var(--title); height: 38px; margin-left: 13px; gap: 6px; padding-inline: 8px; }
.mct .mct-copy .mct-icon { width: 17px; height: 17px; }
.mct .mct-scale-card .mct-tile { width: clamp(36px, 7cqi, 49px); }
.mct .mct-scale-card .mct-tiles { gap: 6px; }
.mct .mct-scale-card .mct-copy { background: var(--tile); }
@container chord (max-width: 570px) {
  .mct .mct-card-title { gap: 12px; }
  .mct .mct-symbol { font-size: 52px; }
  .mct .mct-tile { width: 55px; }
  .mct .mct-copy { background: var(--tile); }
  .mct .mct-copy span { display: none; }
}

.mct .mct-with-progressions {
  grid-template-areas: 'settings card' 'settings progression' 'settings piano';
  grid-template-rows: auto auto 1fr; row-gap: min(16px, var(--gap));
}
.mct .mct-progression {
  grid-area: progression; display: grid; align-items: center; gap: 10px 14px;
  grid-template-areas: 'heading templates templates' 'bars bars copy';
  grid-template-columns: auto 1fr auto; padding: 14px var(--pad);
}
.mct .mct-progression h2 { grid-area: heading; font-size: 16px; white-space: nowrap; }
.mct .mct-progression-key { color: var(--muted); font-size: 13px; font-weight: 500; }
.mct .mct-templates { grid-area: templates; justify-self: end; }
.mct .mct-templates button { font-size: 13px; padding-inline: clamp(6px, .95cqi, 13px); }
.mct .mct-bars { grid-area: bars; display: flex; gap: 26px; }
.mct .mct-bars button { position: relative; flex: 1; min-height: 36px; font-size: 16px; font-weight: 650; }
.mct .mct-bars span { font-size: 13px; }
.mct .mct-bars button + button::before {
  content: ''; position: absolute; left: -19px; width: 10px; height: 10px; background: var(--faint);
  clip-path: polygon(0 44%, 75% 44%, 45% 14%, 55% 4%, 100% 50%, 55% 96%, 45% 86%, 75% 56%, 0 56%);
}
.mct .mct-copy-progression { grid-area: copy; color: var(--strong); font-size: 14px; font-weight: 550; gap: 6px; height: 34px; padding-inline: 6px; }
.mct .mct-copy-progression .mct-icon { width: 16px; height: 16px; }
@container mct (min-width: 736px) {
  .mct .mct-with-progressions .mct-card { padding-block: 18px; }
  .mct .mct-with-progressions .mct-symbol { font-size: 46px; }
  .mct .mct-with-progressions .mct-description { margin: 4px 0 12px; }
  .mct .mct-with-progressions .mct-tile { height: 58px; }
  .mct .mct-with-progressions .mct-card::before { mask-image: linear-gradient(90deg, transparent 46%, #000 73%); }
  .mct .mct-with-progressions .mct-piano { padding-block: 20px; gap: 16px; }
  .mct .mct-with-progressions .mct-case { min-height: clamp(170px, 15.5cqi, 200px); }
}

.mct .mct-piano { grid-area: piano; padding: 24px var(--pad); display: flex; flex-direction: column; gap: 22px; }
.mct .mct-legend { gap: 18px; color: var(--muted); font-size: 13px; }
.mct .mct-legend span { display: flex; align-items: center; gap: 7px; }
.mct .mct-legend span::before { content: ''; width: 11px; height: 11px; background: #0b9874; border-radius: 3px; }
.mct .mct-legend .mct-member::before { background: #a3ead1; border: 1px solid #7ddabc; }
.mct .mct-case {
  display: flex; flex: 1; min-height: clamp(178px, 17.5cqi, 216px); padding: 9px 7px 7px;
  border-radius: 13px; background: linear-gradient(#36413f, #1a2221 18%, #2c3333);
  box-shadow: inset 0 1px 1px #ffffff4a, inset 0 -2px 2px #0007, 0 3px 7px #0c211b12;
}
.mct .mct-keys { width: 100%; position: relative; }
.mct .mct-key {
  position: absolute; left: var(--key-x); top: 0; align-items: center; flex-direction: column;
  justify-content: end; border: .65px solid #2f3736; gap: 9px; font-weight: 550; isolation: isolate;
  transition: transform .09s ease;
}
.mct .mct-white {
  height: 100%; width: calc(100% / 14); padding-bottom: 17px; border-radius: 3px 3px 6px 6px;
  background: linear-gradient(#dde2e0, #f8faf9 11%, #fff 78%, #f6f8f7); color: #677573;
  box-shadow: inset 0 -5px 0 #d7dddc, inset 0 -6px 0 #ebeeed, inset 0 3px 6px #0c1b171c;
  font-size: 15px;
}
.mct .mct-black {
  z-index: 1; width: 4.45%; margin-left: -2.225%; height: 61%; padding-bottom: 15px;
  background: linear-gradient(90deg, #161918, #383c3b 9%, #242827 86%, #0d1211);
  border-color: #121616; border-radius: 2px 2px 5px 5px; font-size: 12px; color: #d8dfdc;
  box-shadow: inset 0 -8px 1px #0b0e0d, inset 0 -10px 1px #525755, 1px 4px 4px #15231d55;
}
.mct .mct-white[data-tone=member] {
  color: #006149; background: linear-gradient(#7ed6b6, #bdf4e0 30%, #acedd5);
  box-shadow: inset 0 -5px 0 #73cbae, inset 0 -6px 0 #d1f9eb, inset 0 5px 5px #0079621c;
}
.mct .mct-white[data-tone=root] {
  color: #fff; background: linear-gradient(#007d61, #12a883 40%, #079574);
  box-shadow: inset 0 -5px 0 #016951, inset 0 -6px 0 #42bea3, inset 0 6px 5px #00372924;
}
.mct .mct-black[data-tone=member] {
  background: linear-gradient(90deg, #69c3a9, #aff5d9 11%, #8ce6c2 84%, #51b698); color: #00583f;
  box-shadow: inset 0 -8px 1px #278b6b, inset 0 -10px 1px #d6ffef, 1px 4px 4px #15231d55;
}
.mct .mct-black[data-tone=root] {
  background: linear-gradient(90deg, #01694d, #18ac85 14%, #049773 80%, #015541); color: #fff;
  box-shadow: inset 0 -8px 1px #014937, inset 0 -10px 1px #28c599, 1px 4px 4px #15231d55;
}
.mct .mct-key.is-active { font-weight: 700; }
.mct .mct-key.is-active::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
.mct .mct-key[data-tone=member]::before { background: #048967; }
.mct .mct-key::after { content: ''; position: absolute; inset: 0; opacity: 0; background: #27dbab; border-radius: inherit; z-index: -1; transition: opacity .1s; }
.mct .mct-key:active, .mct .mct-key.is-playing { transform: translateY(3px); }
.mct .mct-key:active::after, .mct .mct-key.is-playing::after { opacity: .44; }
.mct .mct-key:focus-visible { outline-offset: -3px; outline-color: #db9317; }
.mct .mct-actions { display: flex; align-items: center; gap: 12px; }
.mct .mct-feedback { margin-right: auto; color: var(--faint); font-size: 14px; }
.mct .mct-status { color: var(--strong); user-select: text; }
.mct .mct-hint { gap: 6px; }
.mct .mct-hint .mct-icon { width: 17px; height: 17px; }
.mct .mct-listen { font-size: 15px; height: 44px; padding-inline: 20px; font-weight: 600; }
.mct .mct-icon-play { width: 17px; height: 17px; fill: currentColor; }
.mct .mct-secondary { color: var(--strong); border: 1px solid var(--edge); }
@media (hover: hover) {
  .mct .mct-option[aria-pressed=false]:hover, .mct .mct-secondary:hover, .mct .mct-theme:hover { border-color: var(--outline); background: var(--hover); color: var(--accent); }
  .mct .mct-copy:hover { background: var(--tile); color: var(--accent); }
  .mct .mct-copy-progression:hover { background: var(--hover); }
  .mct .mct-tab:hover, .mct .mct-segments button:hover { color: var(--accent); }
  .mct .mct-primary:hover { background: #006f55; }
  .mct .mct-key:not(:active):not(.is-playing):hover::after { opacity: .14; }
}
@media (prefers-reduced-motion: reduce) {
  .mct *, .mct *::before, .mct *::after { transition: none !important; transform: none !important; }
  .mct .mct-sound[aria-checked=true] .mct-switch::before { margin-left: 15px; }
}
`;

const responsive = `
@container mct (max-width: 1040px) {
  .mct .mct-bar, .mct .mct-workspace { width: 95%; }
  .mct .mct-workspace { --pad: 19px; --gap: 16px; grid-template-columns: 263px minmax(0,1fr); }
  .mct .mct-bar { min-height: 69px; }
  .mct .mct-brand { font-size: 19px; gap: 8px; }
  .mct .mct-tabs { gap: 19px; }
  .mct .mct-tools { gap: 12px; }
  .mct .mct-card { padding-inline: 24px; }
  .mct .mct-card::before { mask-image: linear-gradient(90deg, transparent 25%, #000 78%); }
  .mct .mct-black { font-size: 10px; }
  .mct .mct-white { font-size: 13px; }
  .mct .mct-listen { padding-inline: 14px; }
  .mct .mct-feedback { font-size: 13px; }
}
@container mct (736px <= width <= 940px) {
  .mct .mct-progression-key { display: none; }
  .mct .mct-templates button { font-size: 12px; padding-inline: 5px; }
  .mct .mct-bars { gap: 18px; }
  .mct .mct-bars button { gap: 4px; font-size: 14px; }
  .mct .mct-bars button + button::before { left: -15px; }
}
@container mct (max-width: 835px) {
  .mct .mct-workspace { grid-template-columns: 244px minmax(0,1fr); --pad: 16px; --gap: 12px; }
  .mct .mct-tabs { gap: 10px; }
  .mct .mct-tab { font-size: 15px; }
  .mct .mct-actions { flex-wrap: wrap; justify-content: end; }
  .mct .mct-feedback { font-size: 12px; }
  .mct .mct-hint .mct-icon { display: none; }
  .mct .mct-listen { font-size: 14px; padding-inline: 10px; }
  .mct .mct-piano { gap: 18px; padding-block: 20px; }
  .mct .mct-qualities button { padding-inline: 9px; }
}
@media (max-height: 780px) {
  @container mct (min-width: 736px) {
    .mct .mct-bar { min-height: 68px; }
    .mct .mct-workspace { --pad: clamp(16px, 1.9cqi, 20px); --gap: min(1.5cqi, 18px); padding-block: 20px; }
    .mct .mct-roots, .mct .mct-qualities { margin-top: 16px; gap: 10px; }
    .mct .mct-roots button { min-height: 40px; }
    .mct .mct-qualities { grid-auto-rows: minmax(38px,1fr); }
    .mct .mct-scales { margin-bottom: 16px; }
    .mct .mct-triads button { min-height: 48px; }
    .mct .mct-card { padding-block: 21px; }
    .mct .mct-card::before { mask-image: linear-gradient(90deg, transparent 32%, #000 67%); }
    .mct .mct-piano { padding-block: 20px; gap: 18px; }
    .mct .mct-case { min-height: clamp(170px, 16cqi, 202px); }
    .mct .mct-with-progressions { row-gap: 12px; }
    .mct .mct-with-progressions .mct-card { padding-block: 12px; }
    .mct .mct-with-progressions .mct-card::before { mask-image: linear-gradient(90deg, transparent 50%, #000 75%); }
    .mct .mct-progression { padding-block: 10px; row-gap: 8px; }
    .mct .mct-with-progressions .mct-case { min-height: clamp(160px, 14cqi, 174px); }
  }
}
@media (max-height: 710px) {
  @container mct (min-width: 736px) {
    .mct .mct-bar { min-height: 56px; }
    .mct .mct-workspace { --pad: 14px; --gap: 12px; padding-block: 10px; row-gap: 10px; }
    .mct .mct-grid { margin-top: 10px; gap: 8px; }
    .mct .mct-roots button { min-height: 35px; }
    .mct .mct-qualities, .mct .mct-scales { grid-auto-rows: minmax(35px,1fr); }
    .mct .mct-inversion { margin-top: 12px; }
    .mct .mct-scales { margin-bottom: 12px; }
    .mct .mct-triads button { min-height: 43px; }
    .mct .mct-workspace .mct-card { padding-block: 10px; }
    .mct .mct-workspace .mct-card::before { mask-image: linear-gradient(90deg, transparent 55%, #000 78%); }
    .mct .mct-workspace .mct-symbol { font-size: 42px; }
    .mct .mct-workspace .mct-description { margin: 3px 0 9px; }
    .mct .mct-workspace .mct-tile { height: 53px; }
    .mct .mct-progression { padding-block: 8px; gap: 6px 12px; }
    .mct .mct-workspace .mct-piano { padding-block: 14px; gap: 12px; }
    .mct .mct-workspace .mct-case { min-height: 154px; }
    .mct .mct-listen { height: 39px; }
  }
}
@container mct (max-width: 735px) {
  .mct .mct-bar, .mct .mct-workspace { width: calc(100% - 28px); max-width: 580px; }
  .mct .mct-bar { grid-template-columns: 1fr auto; grid-template-rows: 62px 46px; }
  .mct .mct-logo, .mct .mct-theme { width: 34px; height: 34px; }
  .mct .mct-logo .mct-icon { width: 23px; height: 23px; }
  .mct .mct-tools { gap: 10px; }
  .mct .mct-tabs { grid-column: span 2; grid-row: 2; gap: 0; justify-content: space-around; }
  .mct .mct-tab { flex: 1; }
  .mct .mct-workspace { grid-template-areas: 'card' 'settings' 'piano'; grid-template-columns: 1fr; padding: 16px 0 24px; }
  .mct .mct-with-progressions { grid-template-areas: 'card' 'settings' 'progression' 'piano'; grid-template-rows: auto; }
  .mct .mct-progression { grid-template-areas: 'heading copy' 'templates templates' 'bars bars'; grid-template-columns: 1fr auto; padding-block: 10px 14px; gap: 8px; }
  .mct .mct-templates { justify-self: stretch; }
  .mct .mct-templates button { flex: 1; font-size: 12px; padding: 0; }
  .mct .mct-bars { gap: 14px; }
  .mct .mct-bars button { flex-direction: column; min-height: 48px; gap: 0; font-size: 15px; }
  .mct .mct-bars button + button::before { left: -13px; }
  .mct .mct-inversion { margin-top: 14px; }
  .mct .mct-inversions button { width: 56px; }
  .mct .mct-panel { border-radius: 15px; }
  .mct .mct-card { padding: 18px var(--pad); }
  .mct .mct-description { margin: 6px 0 14px; font-size: 13px; }
  .mct .mct-symbol { font-size: 44px; }
  .mct .mct-inverted .mct-symbol { font-size: clamp(29px, 10.6cqi, 44px); }
  .mct .mct-badge { font-size: 13px; padding: 4px 10px; }
  .mct .mct-tile { width: 48px; height: 56px; gap: 0; }
  .mct .mct-tile b { font-size: 19px; }
  .mct .mct-tile span { font-size: 11px; }
  .mct .mct-tiles { gap: 7px; }
  .mct .mct-scale-card .mct-tiles { gap: 4px; }
  .mct .mct-scale-card .mct-tile { width: clamp(26px, 10.6cqi, 44px); }
  .mct .mct-scale-card .mct-tile b { font-size: 16px; }
  .mct .mct-copy { margin-left: 8px; }
  .mct h2 { font-size: 16px; }
  .mct .mct-grid { margin-top: 10px; gap: 6px; }
  .mct .mct-roots { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .mct .mct-roots button { min-height: 35px; font-size: 15px; }
  .mct .mct-section { margin-top: 14px; padding-top: 0; border: 0; }
  .mct .mct-qualities { grid-template-columns: repeat(5, minmax(0,1fr)); grid-auto-rows: 47px; }
  .mct .mct-qualities button { flex-direction: column; gap: 0; justify-content: center; padding: 0; font-size: 14px; }
  .mct .mct-qualities span { font-size: 12px; }
  .mct .mct-scales { grid-template-columns: repeat(3, minmax(0,1fr)); margin-bottom: 14px; }
  .mct .mct-piano { padding-block: var(--pad); gap: 14px; }
  .mct .mct-legend { font-size: 12px; gap: 10px; }
  .mct .mct-case { min-height: clamp(140px, 36cqi, 182px); padding: 6px 4px 4px; border-radius: 9px; }
  .mct .mct-key { gap: 6px; font-size: 11px; padding-bottom: 12px; }
  .mct .mct-key.is-active::before { width: 6px; height: 6px; }
  .mct .mct-black { font-size: 9px; }
  .mct .mct-actions { gap: 8px; }
  .mct .mct-listen { height: 39px; flex: 1; }
}
@container mct (max-width: 470px) {
  .mct .mct-card::before { background-position: right -32px bottom; mask-image: linear-gradient(90deg, transparent 34%, #000 88%); }
  .mct .mct-feedback { width: 100%; text-align: center; order: 1; }
  .mct .mct-hint { justify-content: center; }
}
@container mct (max-width: 365px) {
  .mct .mct-workspace { --pad: 11px; }
  .mct .mct-brand { font-size: 17px; }
  .mct .mct-sound .mct-icon { display: none; }
  .mct .mct-tab { font-size: 14px; gap: 4px; }
  .mct .mct-scale-card .mct-tile { width: 10cqi; }
  .mct .mct-scale-card .mct-tile span { font-size: 10px; }
  .mct .mct-grid { gap: 4px; }
  .mct .mct-key { font-size: 10px; }
  .mct .mct-black { font-size: 8px; }
}
`;

export function injectChordStyles(doc) {
  let entry = styles.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-music-chord-trainer', '');
    style.textContent = css + responsive;
    (doc.head ?? doc.documentElement).appendChild(style);
    entry = { style, count: 0 };
    styles.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.style.remove();
      styles.delete(doc);
    }
  };
}
