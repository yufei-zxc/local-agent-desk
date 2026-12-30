// All artwork is local. SVG backgrounds keep the ink and inlay sharp at any zoom.
function art(w, h, body) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const paths = {
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  down: 'M5 9l7 7 7-7',
  check: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 7-7',
  moves: 'M3 5h14m-3-3 3 3-3 3M21 19H7m3-3-3 3 3 3M3 12h18',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  par: 'M5 22V4m0 1q3-4 8-1t8-1v10q-4 3-8 1t-8 1',
  undo: 'M9 4 3 10l6 6M4 10h11a6 6 0 0 1 0 12h-3',
  hint: 'M9 17c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9ZM10 21h4M12 16v-5m-2-2 2 2 2-2',
  demo: 'M5 4v16l11-8ZM20 4v16',
  copy: 'M9 8h12v14H9ZM15 5V2H3v14h3',
  restart: 'M3 4v6h6M3 10a9 9 0 1 1 .8 6',
  exit: 'M3 5l9 6 9-6M3 13l9 6 9-6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  star: 'M12 1l3.4 7 7.5 1-5.5 5.5 1.3 7.5-6.7-3.5L5.3 22l1.3-7.5L1 9l7.5-1Z',
};
const iconStyles = Object.entries(paths).map(([name, d]) => {
  const mask = art(24, 24, `<path d="${d}" fill="${name === 'star' ? 'black' : 'none'}" stroke="black" stroke-width="${name === 'star' ? 1 : 1.9}" stroke-linecap="round" stroke-linejoin="round"/>`);
  return `.kj-game [data-icon="${name}"] { --kj-icon: ${mask} }`;
}).join('\n');

const hills = art(1600, 760, `
<defs>
  <filter id="ink" x="-5%" y="-5%" width="110%" height="110%">
    <feTurbulence type="fractalNoise" baseFrequency=".037 .065" numOctaves="4" result="noise"/>
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="20" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <linearGradient id="mist" x2="0" y2="1">
    <stop stop-color="#527c72"/><stop offset=".52" stop-color="#91aa96" stop-opacity=".64"/>
    <stop offset="1" stop-color="#d6dbba" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="cliff" x2=".18" y2="1">
    <stop stop-color="#23554e"/><stop offset=".55" stop-color="#467669" stop-opacity=".75"/>
    <stop offset="1" stop-color="#c1d1ba" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="sun" x2="0" y2="1">
    <stop stop-color="#db8764"/><stop offset="1" stop-color="#efb16f" stop-opacity=".55"/>
  </linearGradient>
  <path id="bird" d="M0 0Q8-1 14 7Q17 1 32-3Q22 1 15 11L12 10Q8 3 0 0"/>
  <path id="tree" d="M0 0l-1-10-4 2 3-6-3 1 3-6-1-2 3-10 3 12-1 1 3 6-3-2 4 7-5-3L1 0Z"/>
  <g id="grove">
    <use href="#tree" transform="scale(.7)"/><use href="#tree" x="7"/>
    <use href="#tree" transform="translate(13 2) scale(.5)"/><use href="#tree" transform="translate(18 -1) scale(.85)"/>
    <use href="#tree" transform="translate(24 1) scale(.65)"/><use href="#tree" x="31"/>
  </g>
  <g id="forest">
    <use href="#grove"/><use href="#grove" transform="translate(29 -4) scale(.8)"/>
    <use href="#grove" transform="translate(56 0) scale(1.15)"/><use href="#grove" transform="translate(91 0) scale(.7)"/>
  </g>
  <path id="roof" d="M-14 1Q-17 9-34 6L-26 11H26L34 6Q17 9 14 1L10-2H-10Z M-17 10H17V23H-17Z"/>
</defs>
<circle cx="288" cy="134" r="64" fill="url(#sun)" opacity=".74"/>
<path fill="#f5ebce" opacity=".66" d="M10 164Q300 146 428 164Q225 160 190 176L458 179L0 190Z"/>
<g fill="#3a5750" opacity=".77">
  <use href="#bird" transform="translate(362 99) rotate(-14) scale(.93)"/>
  <use href="#bird" transform="translate(415 63) rotate(-9) scale(.66)"/>
  <use href="#bird" transform="translate(450 86) rotate(6) scale(.46)"/>
  <use href="#bird" transform="translate(330 93) rotate(10) scale(.52)"/>
  <use href="#bird" transform="translate(1216 231) scale(.53)"/>
  <use href="#bird" transform="translate(1262 207) rotate(7) scale(.73)"/>
</g>
<g filter="url(#ink)">
  <g fill="url(#mist)" opacity=".39">
    <path d="M-10 160L39 138 77 162 97 146 152 216 206 195 236 222 261 218 303 250 335 244 396 299 425 278 456 315 562 285 680 368V489H-10Z"/>
    <path d="M1620 180L1550 208 1492 192 1459 254 1410 270 1380 264 1340 323 1312 298 1232 346 1180 320 1140 349 1020 401V525H1620Z"/>
  </g>
  <path fill="url(#mist)" opacity=".64" d="M-10 221L81 266 118 278 171 336 241 371 279 358 336 396 383 383 445 429 488 441 584 467V526H-10Z"/>
  <path fill="url(#mist)" opacity=".65" d="M1620 131L1576 111 1554 128 1536 119 1493 206 1483 252 1441 287 1424 327 1376 352 1345 412 1287 395 1235 409 1178 470 1032 482V545H1620Z"/>
  <path fill="url(#cliff)" opacity=".34" d="M1611 126L1578 111 1536 221 1509 322 1482 335 1421 459 1445 461 1471 424 1474 451 1518 349 1504 432 1621 497Z"/>
  <path fill="url(#mist)" opacity=".52" d="M1620 338Q1568 321 1548 337L1513 321 1454 382 1435 422 1401 400 1375 434 1355 417 1289 447 1262 473 1172 520 1021 546V629H1620Z"/>
  <path fill="url(#cliff)" opacity=".62" d="M-10 298L31 347 76 364 137 417 159 424 198 411 233 418 285 464 327 472 366 508 434 520 493 559V617H-10Z"/>
  <path fill="url(#mist)" opacity=".65" d="M-10 344L67 400 111 444 168 450 204 511 276 540 305 571 394 585V652H-10Z"/>
  <path fill="url(#cliff)" opacity=".8" d="M1620 388L1580 414 1538 480 1503 502 1478 542 1439 533 1412 544 1373 574 1281 606 1180 614V691H1620Z"/>
</g>
<g fill="#324f43" opacity=".7">
  <g transform="translate(190 359) scale(.8)">
    <path d="M0-41L3-20 13-9 30-5 21 0H-21L-30-5-13-9-3-20ZM-14-1H14V14H-14Z"/>
    <use href="#roof" transform="translate(0 11) scale(.9)"/><use href="#roof" y="29"/>
    <use href="#roof" transform="translate(0 49) scale(1.16)"/>
  </g>
  <use href="#forest" transform="translate(103 406) rotate(13) scale(.79)"/>
  <use href="#forest" transform="translate(205 419) rotate(25) scale(.65)"/>
  <use href="#forest" transform="translate(16 358) rotate(26) scale(.86)"/>
  <use href="#forest" transform="translate(1505 508) rotate(-46) scale(1.22)"/>
  <use href="#forest" transform="translate(1379 578) rotate(-17) scale(.73)"/>
  <use href="#forest" transform="translate(1448 543) scale(.57)"/>
</g>
<g stroke="#859b85" opacity=".6" fill="none">
  <path d="M37 607h248m-68 7h210m-131-13h73m45 27h97m-378 9h120m95 4h76m738-55h254m-173 10h76m75 26h233m-429 31h118m-38 7h30m78-12h46m-28 57h75m-184 20h160M214 718h153m-57-32h184m-62 52h120"/>
</g>
<g fill="#38594e" opacity=".87" transform="translate(1220 672)">
  <path d="M-62-11Q-40 0 42-7L58-14 39 0H-37Z M-20-8Q-16-31 3-26Q18-25 21-8L14-7Q8-25 3-9Z M-31-25l3 4 3 12-8 1 1-15Z M-35-24l6-6 6 6Z"/>
  <path d="M-29-19L-58 3" stroke="#38594e" stroke-width="1.8"/>
  <path opacity=".4" d="M-71 3H52L0 6 41 9H-28L12 6Z"/>
</g>
<g fill="#345e51" opacity=".79">
  <path filter="url(#ink)" d="M-10 524L98 580 143 644 217 659 290 729 425 778H-10ZM1620 545L1549 592 1499 673 1429 699 1281 785H1620Z"/>
  <use href="#forest" transform="translate(-24 519) rotate(31) scale(1.42 1.8)"/>
  <use href="#forest" transform="translate(88 598) rotate(33) scale(1.1 1.4)"/>
  <use href="#forest" transform="translate(159 653) rotate(15) scale(.67)"/>
  <use href="#forest" transform="translate(226 680) rotate(43) scale(.65)"/>
  <use href="#forest" transform="translate(1500 676) rotate(-46) scale(1.46 2.3)"/>
  <use href="#forest" transform="translate(1417 715) rotate(-24) scale(.87 1.32)"/>
</g>`);

const bamboo = art(500, 365, `
<defs>
  <path id="leaf" d="M0 0 Q18 30 105 26Q51 10 40 5Q22-2 0 0"/>
  <g id="spray"><use href="#leaf" transform="rotate(38)"/><use href="#leaf" transform="rotate(66) scale(.94)"/>
    <use href="#leaf" transform="rotate(-8) scale(.79)"/><use href="#leaf" transform="rotate(106) scale(.76)"/></g>
</defs>
<g fill="#385d48">
  <g opacity=".28" transform="translate(468 -13) scale(-1 1)">
    <path d="M-41 0Q84 80 265 28Q91 74-31 0M33 23Q123 56 177 98Q112 53 33 27"/>
    <use href="#spray" transform="translate(241 34) rotate(-26)"/>
    <use href="#spray" transform="translate(165 88) rotate(-12)"/>
    <use href="#spray" transform="translate(105 55) scale(1.2)"/>
  </g>
  <g opacity=".78" transform="translate(511 0) scale(-1 1)">
    <path d="M-10 14L92 67 191 91Q256 118 342 127Q260 117 190 86L95 61-5 1ZM83 61Q164 41 239-27Q158 37 82 55M192 89Q258 161 341 175Q251 150 201 90M98 66Q148 152 145 234Q152 146 104 65M91 63Q70 117 2 151Q67 113 86 61"/>
    <use href="#spray" transform="translate(328 125) rotate(-29) scale(.92)"/>
    <use href="#spray" transform="translate(251 108) rotate(-49) scale(.86)"/>
    <use href="#spray" transform="translate(288 157) rotate(-6) scale(.89)"/>
    <use href="#spray" transform="translate(192 88) rotate(-47) scale(.73)"/>
    <use href="#spray" transform="translate(148 213) rotate(25) scale(1.16)"/>
    <use href="#spray" transform="translate(131 138) rotate(10)"/>
    <use href="#spray" transform="translate(35 130) rotate(37) scale(1.33)"/>
    <use href="#spray" transform="translate(168 20) rotate(-25) scale(.72)"/>
  </g>
</g>`);

function grain(frequency, opacity, octaves = 3) {
  return art(220, 220, `<filter id="n"><feTurbulence baseFrequency="${frequency}" numOctaves="${octaves}" type="fractalNoise" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><path fill="#aaa" d="M0 0h220v220H0Z" opacity="${opacity}" filter="url(#n)"/>`);
}
const paper = grain('.76', .32);
const wood = grain('.009 .31', .56);
const verticalWood = grain('.31 .009', .55);
const jade = grain('.021 .034', .57, 5);

function filigree(w, h, color, center = '') {
  const curl = '<path d="M0 18V0H18V5H6V13H13V9H10M4 18H0M18 0V4"/>';
  return art(w, h, `<g fill="none" stroke="${color}" stroke-width="1.25">
    <rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="3"/>
    <g transform="translate(3 3)">${curl}</g><g transform="translate(${w - 3} 3) scale(-1 1)">${curl}</g>
    <g transform="translate(3 ${h - 3}) scale(1 -1)">${curl}</g><g transform="translate(${w - 3} ${h - 3}) scale(-1)">${curl}</g>
    ${center}</g>`);
}
const seal = filigree(200, 200, '#f4d48a', `
  <circle cx="100" cy="100" r="78" opacity=".56"/><circle cx="100" cy="100" r="73" opacity=".63"/>
  <path id="knot" d="M59 53H86Q94 53 94 46T86 41Q81 46 87 48M141 53H114Q106 53 106 46T114 41Q119 46 113 48M70 59H93L100 66 107 59H130M100 56V33M95 39L100 33 105 39"/>
  <use href="#knot" transform="rotate(180 100 100)"/>`);
const ornament = art(96, 28, '<path d="M0 16H52L58 10 64 16 58 22 52 16M66 16H79A6 6 0 1 0 73 10H47A4 4 0 1 1 51 6H7M64 22H89" stroke="#b99857" stroke-width="1.5" fill="none"/>');

const dark = `
  color-scheme: dark; --kj-paper:#15201f; --kj-center:#233733; --kj-edge:#101716;
  --kj-ink:#e1e9da; --kj-soft:#c0cbbb; --kj-jade:#99ddc4; --kj-gold:#d5b984;
  --kj-line:#957d50a1; --kj-btn:#34423b; --kj-light:#414e46; --kj-sky:.38; --kj-bamboo:.8;
  --kj-frame-shadow:#020907aa; --kj-glint:#ffffff1a;
`;
const light = `
  color-scheme: light; --kj-paper:#f5efdf; --kj-center:#fffaf0; --kj-edge:#e9dfc1;
  --kj-ink:#293f34; --kj-soft:#625d47; --kj-jade:#125943; --kj-gold:#916730;
  --kj-line:#b39968b5; --kj-btn:#f2e6ca; --kj-light:#fffaf0; --kj-sky:.96; --kj-bamboo:.84;
  --kj-frame-shadow:#42260e47; --kj-glint:#fff9e9;
`;

const css = `
.kj-game {
  ${light}
  --kj-brush: 'STKaiti','KaiTi','Kaiti SC','BiauKai','FangSong','Noto Serif CJK SC','Songti SC',serif;
  position:relative; isolation:isolate; display:flex; width:100%; min-height:100%;
  padding:14px clamp(10px,4%,28px); overflow:hidden; box-sizing:border-box;
  background: radial-gradient(ellipse at 50% 41%,var(--kj-center) 5%,transparent 71%),
    linear-gradient(135deg,var(--kj-edge) -20%,var(--kj-paper) 42%,var(--kj-paper) 68%,var(--kj-edge));
  font: 16px/1.4 system-ui,'Microsoft YaHei',sans-serif; color:var(--kj-ink); text-align:center;
}
@media (prefers-color-scheme:dark) { .kj-game { ${dark} } }
:is([data-theme='dark'],[data-color-scheme='dark'],.theme-dark,.dark) .kj-game { ${dark} }
:is([data-theme='light'],[data-color-scheme='light'],.theme-light,.light) .kj-game { ${light} }
.kj-game::before,.kj-game::after {
  content:''; pointer-events:none; position:absolute; inset:0; z-index:-1;
}
.kj-game::before {
  background: ${hills} center bottom / max(100%,880px) min(82%,max(540px,50vw)) no-repeat;
  opacity:var(--kj-sky);
}
.kj-game::after {
  background: ${bamboo} right top / clamp(150px,32%,620px) auto no-repeat, ${paper};
  mix-blend-mode:multiply; opacity:var(--kj-bamboo);
}
.kj-game *,.kj-game *::before,.kj-game *::after { box-sizing:border-box }
.kj-game [hidden] { display:none!important }
.kj-game button { appearance:none; border:0; padding:0; margin:0; cursor:pointer; font:inherit; color:inherit; background:none; -webkit-tap-highlight-color:transparent }
.kj-game button:disabled { cursor:default }
.kj-game :focus-visible,.kj-picker:focus-within { outline:3px solid var(--kj-jade); outline-offset:4px }
.kj-panel {
  margin:auto; position:relative; width:min(100%,clamp(256px,calc(48.5svh - 10px),470px));
  container-type:inline-size; flex:none; user-select:none;
}
.kj-game .kj-heading,.kj-levels,.kj-picker,.kj-stats,.kj-metric,.kj-game .kj-action,.kj-controls,.kj-stars,.kj-message {
  display:flex; align-items:center; justify-content:center;
}
.kj-game .kj-heading { gap:2cqw; color:var(--kj-jade); line-height:1.2 }
.kj-game .kj-heading::before,.kj-game .kj-heading::after {
  content:''; width:11cqw; height:4cqw; background:${ornament} center/100% 100% no-repeat;
}
.kj-game .kj-heading::after { transform:scaleX(-1) }
.kj-game .kj-title {
  font: bold 11.8cqw/1.18 var(--kj-brush); letter-spacing:.05em; margin:0; color:inherit;
  white-space:nowrap; text-shadow:0 2px var(--kj-glint);
}
.kj-seal {
  font:bold 3cqw/1 var(--kj-brush); writing-mode:vertical-rl; padding:.3em .2em;
  letter-spacing:.08em; border-radius:12%; box-shadow:inset 0 0 0 1px #b34431,inset 0 0 0 2px #ffdfaf;
  background:#ad3c2b; color:#fff1cb; transform:rotate(4deg); margin-inline:-1.7cqw 0;
}
.kj-levels { gap:5.2cqw; margin-top:4cqw }
.kj-picker { position:relative; gap:2.2cqw; line-height:1; border-radius:5px }
.kj-ordinal { color:var(--kj-gold); font-size:clamp(12px,3.65cqw,17px); font-weight:600; letter-spacing:.06em }
.kj-game .kj-level-name { font:bold clamp(16px,5cqw,24px)/1.2 var(--kj-brush); letter-spacing:.08em; color:var(--kj-ink) }
.kj-level-name::before { content:'·'; margin-right:2cqw; color:var(--kj-gold) }
.kj-picker .kj-select { position:absolute; inset:0; margin:0; width:100%; height:100%; opacity:0; cursor:pointer; font-size:16px }
.kj-icon { display:inline-block; width:1.16em; height:1.16em; flex:none; background:currentColor; mask:var(--kj-icon) center/contain no-repeat }
${iconStyles}
.kj-picker .kj-icon { font-size:clamp(11px,3.25cqw,15px); color:var(--kj-jade) }
.kj-game .kj-levels .kj-action {
  width:clamp(30px,8cqw,38px); aspect-ratio:1; font-size:clamp(14px,4cqw,18px);
  border:1px solid var(--kj-line); border-radius:50%; color:var(--kj-jade);
  box-shadow:inset 0 1px var(--kj-glint); background:color-mix(in srgb,var(--kj-light) 65%,transparent);
}
.kj-stats { margin:3.6cqw auto 2.8cqw; height:max(26px,7cqw); color:var(--kj-soft); font-variant-numeric:tabular-nums }
.kj-metric { font-size:clamp(12px,3.55cqw,16px); gap:1.35cqw; width:31% }
.kj-metric:nth-child(2) { width:38%; border-inline:1px solid var(--kj-line) }
.kj-metric strong { font:600 clamp(15px,4.8cqw,22px)/1.1 'Segoe UI',system-ui,sans-serif; font-variant-numeric:tabular-nums; color:var(--kj-jade) }
.kj-metric .kj-icon { color:var(--kj-gold) }

/* The frame and the playfield share a 4:5 aspect ratio. The bottom rail is cut out. */
.kj-frame {
  position:relative; width:100%; aspect-ratio:4/5; border-radius:4.6% / 3.68%;
  box-shadow:0 1.1cqw 1cqw -.5cqw var(--kj-frame-shadow),0 3cqw 6cqw -1.3cqw var(--kj-frame-shadow);
}
.kj-rim,.kj-inlays { position:absolute; inset:0; border-radius:inherit; pointer-events:none }
.kj-rim {
  background:${wood},linear-gradient(140deg,#c3834c,#86411d 30%,#ac6c37 57%,#75421e 93%); background-blend-mode:soft-light;
  border:1px solid #673815; box-shadow:inset 0 2px 1px #ffde92,inset 1px 0 2px #ebad66,inset 0 -1cqw 0 #502912,inset 0 -1.55cqw .4cqw #864418;
  clip-path:polygon(0 0,100% 0,100% 100%,73.1% 100%,73.1% 95%,26.9% 95%,26.9% 100%,0 100%);
}
.kj-inlays {
  inset:1.2% 1.1% 2%; border-radius:3.8% / 3%; border:1px solid #ffcf808c;
  clip-path:polygon(0 0,100% 0,100% 100%,74% 100%,74% 95%,26% 95%,26% 100%,0 100%);
}
.kj-board {
  position:absolute; inset:3.8%; border-radius:1.2cqw; touch-action:none; outline:none;
  background:linear-gradient(90deg,#31180844 1px,transparent 1px) 0 0/25% 100%,linear-gradient(#31180844 1px,transparent 1px) 0 0/100% 20%,${wood},linear-gradient(113deg,#674127,#482818);
  background-blend-mode:multiply,multiply,overlay,normal;
  box-shadow:0 0 0 .52cqw #45220d,0 .35cqw 0 .5cqw #ecad62,inset 0 .9cqw 2.1cqw #210f09bb;
}
.kj-game .kj-board:focus-visible { outline-offset:4.7cqw }
.kj-exit {
  display:grid; place-items:center; position:absolute; left:26.9%; width:46.2%; bottom:0; height:4.2%; color:#ffdc8d;
  background:radial-gradient(ellipse at 50% 100%,#aa672c,transparent 73%),linear-gradient(#50311b,#60391e 61%,#392011);
  box-shadow:inset .65cqw 0 .4cqw #321a0a,inset -.65cqw 0 .4cqw #321a0a;
}
.kj-exit .kj-icon { width:5.6cqw; height:5.1cqw }
.kj-exit::before,.kj-exit::after { content:''; position:absolute; width:33%; height:1px; background:linear-gradient(90deg,transparent,#ffc677); left:6%; top:45% }
.kj-exit::after { left:61%; transform:scaleX(-1) }
.kj-game .kj-block {
  position:absolute; left:0; top:0; display:grid; place-items:center; touch-action:none; outline:none;
  transition:transform 155ms cubic-bezier(.2,.7,.25,1); border-radius:2.5cqw; cursor:grab;
}
.kj-face {
  --edge:#e2a35c; --light:#ffdf9e; --base:#975326; --foot:#693814;
  --trim:${filigree(98, 202, '#8b4f21')};
  color:#54280f; position:absolute; inset:.61cqw .61cqw .91cqw; border-radius:2cqw; pointer-events:none;
  display:grid; place-items:center;
  background:${verticalWood},linear-gradient(115deg,#f7cf8d,#e3a75c 50%,#efbd77 89%,#ce8946);
  background-blend-mode:soft-light,normal;
  border:1px solid var(--base);
  box-shadow:inset 0 .55cqw .25cqw var(--light),inset .42cqw 0 .25cqw var(--edge),inset -.36cqw -.6cqw .24cqw var(--base),
    inset 0 0 0 .85cqw var(--edge),0 .52cqw 0 var(--foot),0 .88cqw .65cqw #1f0e09bc;
  text-shadow:0 .27cqw var(--light);
}
.kj-face::before,.kj-face::after { content:''; position:absolute; border-radius:1.3cqw; pointer-events:none }
.kj-face::before { inset:.94cqw; background:var(--trim) center/100% 100% no-repeat; opacity:.68 }
.kj-face::after { inset:-.38cqw; border:.49cqw solid #fff4aa; box-shadow:0 0 2cqw #ffcd59,inset 0 0 2.7cqw #fff4aa; opacity:0 }
.kj-inscription { font:bold 9.2cqw/1 var(--kj-brush); position:relative }
[data-kind='tall'] .kj-inscription { writing-mode:vertical-rl; letter-spacing:.25em; padding-top:.25em }
.kj-game [data-kind='across'] .kj-face {
  --edge:#bd713c; --light:#ffcb83; --base:#7b3716; --foot:#52250f;
  --trim:${filigree(202, 98, '#ffcd88')};
  background-image:${wood},linear-gradient(135deg,#d88a4b,#a24c25 66%,#c67439);
  color:#fff0c3; text-shadow:0 .35cqw #662509;
}
[data-kind='across'] .kj-inscription { letter-spacing:.22em; padding-left:.22em }
.kj-game [data-kind='pawn'] .kj-face {
  --edge:#f2d7a6; --light:#fffbe0; --base:#be8c4e; --foot:#996235;
  --trim:${filigree(98, 98, '#b7823d')};
  color:#7f471e; background-image:${wood},linear-gradient(140deg,#fff6d6,#f6dfb3 67%,#ebc68a);
}
[data-kind='pawn'] .kj-inscription { font-size:9cqw }
.kj-game [data-kind='jade'] .kj-face {
  --edge:#379a78; --light:#90dbb1; --base:#075440; --foot:#063327;
  --trim:${seal}; color:#ffe8a7; text-shadow:0 .45cqw .18cqw #063c2d,0 0 1.5cqw #0b503b;
  background-image:${jade},radial-gradient(ellipse at 20% 84%,#4eb18e99,transparent 52%),
    radial-gradient(ellipse at 90% 12%,#5cb39591,transparent 50%),linear-gradient(125deg,#47b78e,#08664e 33%,#075842 74%,#26a581);
  background-blend-mode:overlay,normal,normal,normal;
}
[data-kind='jade'] .kj-face::before { opacity:.92 }
[data-kind='jade'] .kj-inscription { font-size:12.3cqw; letter-spacing:.08em; padding-left:.08em }
.kj-block.kj-dragging { z-index:3; transition:none; cursor:grabbing }
.kj-chosen .kj-face::after,.kj-block:focus-visible .kj-face::after,.kj-dragging .kj-face::after { opacity:1 }
.kj-suggested .kj-face::after { opacity:1; animation:kj-glow 1.3s ease-in-out infinite alternate }
@keyframes kj-glow { from { opacity:.52 } to { opacity:1 } }
.kj-block .kj-icon {
  position:absolute; pointer-events:none; width:7cqw; height:7cqw; background:#ffea99; mask:none;
  box-shadow:0 0 3cqw #ffdb75,0 1px 4px #632; border:1px solid #fff6bc; border-radius:50%;
}
.kj-block .kj-icon::before { content:''; position:absolute; inset:5%; background:#154b37; mask:var(--kj-icon) center/contain no-repeat }
.kj-block [data-direction='左'] { left:-2.2cqw; transform:rotate(180deg) }
.kj-block [data-direction='右'] { right:-2.2cqw }
.kj-block [data-direction='上'] { top:-2.2cqw; transform:rotate(-90deg) }
.kj-block [data-direction='下'] { bottom:-2.2cqw; transform:rotate(90deg) }

.kj-controls { gap:3cqw; margin-top:5.7cqw }
.kj-game .kj-controls .kj-action,.kj-game .kj-finish .kj-action {
  gap:1.8cqw; flex:1; height:clamp(42px,11.8cqw,56px); border:1px solid var(--kj-line); border-radius:2.7cqw;
  background:linear-gradient(var(--kj-light),var(--kj-btn)); box-shadow:0 .55cqw 0 #89653555, 0 1cqw 2cqw #42260e14,inset 0 1px var(--kj-glint);
  color:var(--kj-ink); font-weight:600; font-size:clamp(15px,4.1cqw,20px); letter-spacing:.06em;
}
.kj-game .kj-controls [data-action='hint'],.kj-game .kj-finish .kj-action {
  background:linear-gradient(#287d60,#11533f); border-color:#114b3b; color:#fff2ca;
  box-shadow:0 .55cqw 0 #0d3d2e,0 1cqw 2cqw #42260e27,inset 0 1px #70ad90;
}
.kj-tools { position:relative; display:flex; justify-content:center; align-items:center; margin-top:2.4cqw }
.kj-game .kj-tools .kj-action {
  min-height:max(36px,9cqw); width:39%; gap:1.6cqw; color:var(--kj-jade);
  font-size:clamp(13px,3.65cqw,17px); letter-spacing:.06em; border-radius:2cqw;
}
.kj-tools::before {
  content:''; position:absolute; left:50%; height:1em; border-left:1px solid var(--kj-line);
}
.kj-game .kj-notation {
  display:block; width:100%; resize:vertical; margin-top:2.5cqw; padding:.5em .75em;
  border:1px solid var(--kj-line); border-radius:2cqw; color:var(--kj-ink); background:var(--kj-light);
  font:16px/1.5 ui-monospace,monospace; user-select:text; -webkit-user-select:text;
}
.kj-game .kj-action:disabled { opacity:.6 }
.kj-game .kj-action:enabled:active { transform:translateY(2px) }
@media(hover:hover) {
  .kj-game .kj-action:enabled:hover { filter:brightness(1.07) }
  .kj-block:enabled:hover .kj-face { filter:brightness(1.055) }
}
.kj-message { gap:2.8cqw; margin-top:.9cqw; color:var(--kj-soft); font-size:clamp(12px,3.35cqw,16px); letter-spacing:.04em; text-shadow:0 1px var(--kj-center) }
.kj-message::before,.kj-message::after { content:''; height:1px; width:9%; background:linear-gradient(90deg,transparent,var(--kj-line)) }
.kj-message::after { transform:scaleX(-1) }
.kj-finish {
  position:absolute; top:22%; left:11%; width:78%; padding:6cqw; color:var(--kj-ink);
  border-radius:4cqw; border:1px solid var(--kj-line); outline:1px solid var(--kj-line); outline-offset:-1.5cqw;
  background:${paper},var(--kj-center); box-shadow:0 3cqw 15cqw #170a03a1; animation:kj-arrive 230ms ease-out;
}
@keyframes kj-arrive { from { transform:translateY(10px); opacity:0 } to { transform:none; opacity:1 } }
.kj-stars { font-size:6.5cqw; gap:2cqw; color:var(--kj-line); margin-bottom:2cqw }
.kj-stars .kj-icon:nth-child(2) { transform:translateY(-1cqw) scale(1.15) }
.kj-stars .kj-lit { color:#db9a30 }
.kj-congrats { color:var(--kj-jade); font:bold 8cqw/1.3 var(--kj-brush); letter-spacing:.1em }
.kj-completion { margin-top:1cqw; color:var(--kj-gold); font-size:clamp(13px,3.8cqw,18px); letter-spacing:.16em; font-weight:600 }
.kj-game .kj-result { font-size:clamp(13px,4cqw,20px); margin:1.8cqw 0 4cqw }
.kj-game .kj-finish .kj-action { flex-direction:row-reverse; margin:auto; padding:0 5cqw }
@container (max-width:320px) {
  .kj-metric { gap:.75cqw } .kj-metric .kj-icon { display:none } .kj-message { letter-spacing:0 }
  .kj-levels { gap:2cqw } .kj-message::before,.kj-message::after { display:none }
}
@media (prefers-reduced-motion: reduce) {
  .kj-game .kj-block,.kj-game .kj-suggested .kj-face::after,.kj-game .kj-finish { animation:none; transition:none }
}
`;

const documents = new WeakMap();

export function injectKlotskiStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-mini-klotski-jade', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).appendChild(style);
    entry = { style, count: 0 };
    documents.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.style.remove();
      documents.delete(doc);
    }
  };
}
