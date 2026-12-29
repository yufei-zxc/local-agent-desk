const sheets = new WeakMap();

function image(width, height, drawing) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${drawing}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// A static, transparent ink landscape. Subdivide the skyline with a fixed seed
// so that the ridges have finely broken edges without any runtime animation.
function landscape() {
  let seed = 246;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  function segment(x, y, u, v) {
    if (u - x < 5) return ` ${u} ${Math.round(v)}`;
    const mid = Math.round((x + u) / 2);
    const rise = (y + v) / 2 + (random() - 0.5) * Math.sqrt(u - x) * 1.65;
    return segment(x, y, mid, rise) + segment(mid, rise, u, v);
  }
  function ridge(color, bottom, heights) {
    let d = `M0 ${heights[0]}L`;
    for (let i = 1; i < heights.length; i++) {
      d += segment(50 * (i - 1), heights[i - 1], 50 * i, heights[i]);
    }
    return `<path fill="url(#${color})" d="${d}V${bottom}H0Z"/>`;
  }
  function wash(id, color, alpha) {
    return `<linearGradient id="${id}" x2="0" y2="1">
      <stop stop-color="${color}" stop-opacity="${alpha}"/>
      <stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient>`;
  }
  let grove = '';
  for (const right of [false, true]) {
    for (let i = 0; i < 78; i++) {
      const x = Math.round(random() * 220);
      const h = Math.round((6 + 50 * random() ** 3) * (1 - x / 238)) + 3;
      const y = Math.round(239 + x * 0.14 + random() * 12);
      const w = Math.round(0.36 * h);
      grove += `<use href="#pine" x="${right ? 1000 - x : x}" y="${y - h}" width="${w}" height="${h}"/>`;
    }
  }
  let water = '';
  for (let i = 0; i < 82; i++) {
    const x = Math.round(random() * 1000);
    const y = Math.round(275 + random() * 64);
    water += `M${x} ${y}h${Math.round(random() * 64 + 6)}`;
  }
  return image(1000, 360, `
    <defs>
      ${wash('far', '#b2e1d5', 0.42)}${wash('haze', '#90d4be', 0.55)}
      ${wash('mid', '#65bcab', 0.52)}${wash('near', '#43a58d', 0.54)}
      ${wash('bank', '#399784', 0.55)}${wash('lake', '#94dec8', 0.32)}
      <symbol id="pine" viewBox="0 0 20 56" preserveAspectRatio="none">
        <path d="M10 0 8 11 9 10 5 20 8 19 3 30 7 28 1 40 6 37 0 50 9 47 9 56 11 56 11 47 20 50 14 37 19 40 13 28 17 30 12 19 15 20 11 10 12 11Z"/>
      </symbol>
      <path id="bird" d="M0 0Q6 -2 10 3Q14 -5 23 -5Q15 -3 10 6Q6 1 0 0"/>
    </defs>
    ${ridge('far', 248, [128,143,129,154,157,123,145,160,186,211,215,216,207,162,154,127,140,119,140,147,134])}
    ${ridge('haze', 255, [157,166,143,163,183,165,171,207,217,218,232,234,225,194,177,165,174,158,129,153,157])}
    ${ridge('mid', 264, [136,150,177,198,190,203,218,223,253,256,262,262,235,215,204,210,188,177,158,175,146])}
    ${ridge('near', 282, [179,194,210,222,232,238,252,254,271,287,287,287,268,252,240,225,218,212,211,193,183])}
    <path fill="url(#lake)" d="M0 268H1000V360H0Z"/>
    <path stroke="#77bfae" stroke-width="1.2" opacity=".21" d="${water}"/>
    <path stroke="#fff" stroke-width="1.5" opacity=".67" transform="translate(-24 2)" d="${water}"/>
    <g opacity=".37" fill="#458f7c">${grove}</g>
    <path fill="url(#bank)" d="M0 232Q80 247 148 258T300 274L0 280ZM1000 232Q889 256 805 262T700 275L1000 283Z"/>
    <g fill="#438e7e" opacity=".69">
      <use href="#bird" transform="translate(718 93) rotate(-6) scale(.93)"/>
      <use href="#bird" transform="translate(755 72) rotate(9) scale(.67)"/>
      <use href="#bird" transform="translate(773 98) rotate(8) scale(.5)"/>
    </g>`);
}

function waves() {
  const curves = Array.from({ length: 11 }, (_, i) =>
    `<path d="M-4 ${60 + i * 4} C55 ${56 + i * 4} 64 ${4 + i * 8} 121 ${45 + i * 4} S200 ${55 - i * 5} 260 ${24 + i * 3}"/>`);
  return image(240, 100, `<g fill="none" stroke="#47bc9e" stroke-width="1.35" opacity=".39">${curves.join('')}</g>`);
}

const horizon = image(240, 100, `
  <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#78bfdb"/><stop offset="1" stop-color="#78bfdb" stop-opacity="0"/></linearGradient></defs>
  <circle cx="142" cy="37" r="17" fill="#91d1e8" opacity=".48"/>
  <g fill="url(#sky)">
    <path opacity=".43" d="M0 83Q40 78 80 53T157 57T240 41V98H0Z"/>
    <path opacity=".56" d="M0 94C60 88 108 76 160 48S213 36 240 39V98H0Z"/>
    <path opacity=".59" d="M55 99C140 68 173 94 240 53V100H55Z"/>
  </g>
  <path fill="none" stroke="#68b5d1" stroke-width="1.6" opacity=".7" d="M75 32q5 0 8 4q3-6 9-6m3-9q4 0 6 3q3-4 7-4"/>`);

const css = `
.bft-app {
  --ink: #183e36; --secondary: #516d66; --muted: #657a74;
  --accent: #047e5b; --bright: #13a779; --selected: #e9f9f1; --outline: #56c19a;
  --surface: #fff; --edge: #dce9e4; --line: #deebe5; --hover: #f6fbf8;
  --track: #f0f5f2; --switch: #cbd8d3; --shadow: 0 8px 30px #1a573b09, 0 2px 5px #1a573b03;
  --sky: #fff; --mist: #bcf2dc52; --outer: #64d5ac47; --rim: #45b997a6;
  --orb: radial-gradient(ellipse at 49% 42%, #f9fffc 5%, #e9fff6d6 44%, transparent 74%),
    linear-gradient(150deg, #adefda, #8feaca 57%, #61cfae);
  --orb-shadow: inset 0 2px 9px #ffffff9c, 0 0 27px #5ed5af52;
  --dial: clamp(244px, 31.5vh, 308px);
  --air: clamp(22px, 3vh, 32px);
  width: 100%; max-width: 960px; margin: 0 auto; container: breath / inline-size;
  color-scheme: light; color: var(--ink); text-align: left; isolation: isolate;
  font: 14px/1.5 "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased;
}
.bft-app[data-theme="dark"] {
  color-scheme: dark; --ink: #e3f6ef; --secondary: #b0c7be; --muted: #92aca2;
  --accent: #6de6bc; --bright: #53d8a6; --selected: #143e33; --outline: #44bb93;
  --surface: #141e1d; --edge: #2a3c37; --line: #32423e; --hover: #1c2c28;
  --track: #0c1513; --switch: #41564f; --shadow: 0 10px 36px #0002;
  --sky: #141e1d; --mist: #18765d38; --outer: #56d3ab42; --rim: #4eca9e9e;
  --orb: radial-gradient(ellipse at 49% 43%, #132c29 2%, #164035 51%, #23765c 81%, #2a9774);
  --orb-shadow: inset 0 0 18px #84fdd732, 0 0 35px #25e4a330;
}
.bft-app, .bft-app * { box-sizing: border-box; }
.bft-app [hidden] { display: none !important; }
.bft-app button {
  margin: 0; padding: 0; border: 0; appearance: none; background: none; cursor: pointer;
  font: inherit; color: inherit; display: inline-flex; align-items: center; justify-content: center;
  transition: background-color .16s, border-color .16s, color .16s, box-shadow .16s;
  touch-action: manipulation; white-space: nowrap;
}
.bft-app :is(button, input):focus-visible { outline: 3px solid var(--outline); outline-offset: 3px; }
.bft-app button:disabled { cursor: default; }
.bft-app svg {
  display: block; width: 21px; height: 21px; flex: none; fill: none; stroke: currentColor;
  stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.8;
}
.bft-header, .bft-title, .bft-presets, .bft-goal-row, .bft-actions, .bft-goals,
.bft-eye-tip, .bft-legend, .bft-stat, .bft-step { display: flex; align-items: center; }
.bft-header { gap: 22px; margin: 0 2px 22px; }
.bft-title { gap: 11px; margin: 0 auto 0 0; font-size: 25px; font-weight: 650; letter-spacing: .055em; color: var(--ink); }
.bft-title svg { width: 40px; height: 40px; margin-top: 3px; fill: #1cb285; stroke: none; }
.bft-title path:nth-child(2) { fill: #64cba7; }
.bft-title path:last-child { fill: #0a9474; }
.bft-app .bft-sound { gap: 9px; height: 40px; font-weight: 500; color: var(--secondary); }
.bft-switch { padding: 3px; width: 37px; margin-left: 2px; border-radius: 16px; background: var(--switch); }
.bft-switch::after {
  content: ''; display: block; width: 15px; height: 15px; border-radius: 50%; background: #fff;
  box-shadow: 0 1px 3px #132c2426;
}
.bft-sound[aria-checked="true"] .bft-switch { background: #11a978; }
.bft-sound[aria-checked="true"] .bft-switch::after { margin-left: auto; }
.bft-app .bft-theme { width: 40px; height: 40px; border-radius: 50%; color: var(--secondary); background: var(--surface); border: 1px solid var(--edge); }
.bft-panel, .bft-stat {
  background: var(--surface); border: 1px solid var(--edge); border-radius: 26px;
  box-shadow: var(--shadow); overflow: hidden;
}
.bft-panel { padding: 24px 0 30px; }
.bft-presets { gap: 14px; margin: 0 28px; }
.bft-app .bft-preset {
  gap: 14px; height: 68px; flex: 1; border: 1px solid var(--line); border-radius: 15px;
  color: var(--secondary); text-align: left;
}
.bft-preset svg { width: 25px; height: 25px; stroke-width: 1.65; }
.bft-preset-copy { display: grid; gap: 1px; }
.bft-preset-name { font-weight: 600; font-size: 15px; letter-spacing: .03em; }
.bft-pattern { color: var(--muted); font-size: 13px; line-height: 1.3; letter-spacing: .07em; }
.bft-app .bft-preset[aria-pressed="true"] {
  color: var(--accent); background: var(--selected); border-color: var(--outline);
  box-shadow: inset 0 0 0 .5px var(--outline);
}
.bft-preset[aria-pressed="true"] .bft-pattern { color: var(--accent); }
.bft-custom .bft-preset-name { display: flex; gap: 2px; align-items: center; justify-content: center; }
.bft-custom .bft-preset-name svg { width: 14px; height: 14px; stroke-width: 2; }
.bft-custom[aria-expanded="true"] .bft-preset-name svg { transform: rotate(180deg); }
.bft-app .bft-custom[aria-expanded="true"] { border-color: var(--outline); }
.bft-custom .bft-pattern { letter-spacing: 0; }
.bft-editor {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)) auto; align-items: center;
  gap: 12px; margin: 14px 28px 0; padding: 14px 18px; border-radius: 15px;
  background: var(--hover); border: 1px solid var(--line); color: var(--secondary);
}
.bft-field { display: flex; align-items: center; justify-content: center; gap: 7px; white-space: nowrap; }
.bft-seconds {
  width: 64px; min-width: 0; height: 36px; padding: 0 5px; text-align: center; font: inherit;
  background: var(--surface); color: var(--ink); border: 1px solid var(--edge); border-radius: 9px;
}
.bft-suffix { color: var(--muted); font-size: 13px; }
.bft-app .bft-apply {
  border-radius: 10px; background: var(--accent); color: var(--surface); padding: 0 18px;
  height: 38px; font-weight: 600;
}
.bft-scene {
  position: relative; display: grid; place-items: center; isolation: isolate; padding: var(--air) 0;
  background: radial-gradient(ellipse 60% 52% at center, var(--mist), transparent);
}
.bft-scene::before {
  content: ''; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(ellipse 33% 65% at center, var(--sky) 24%, transparent 100%),
    linear-gradient(to top, var(--sky), transparent 16%), ${landscape()} center / 100% 100% no-repeat;
}
.bft-app[data-theme="dark"] .bft-scene::before { opacity: .34; }
.bft-dial {
  width: var(--dial); aspect-ratio: 1; position: relative; display: flex; flex-direction: column;
  align-items: center; justify-content: center; border-radius: 50%; border: 1px solid var(--outer);
  box-shadow: 0 0 0 11px var(--mist), 0 0 50px var(--mist); isolation: isolate;
  font-size: calc(var(--dial) / 14); line-height: 1.25;
  background: radial-gradient(circle, var(--sky) 45%, var(--mist) 82%);
}
.bft-dial::before, .bft-hand, .bft-halo { position: absolute; inset: 5%; border-radius: 50%; }
.bft-dial::before { content: ''; border: 1.5px solid var(--rim); }
.bft-halo { z-index: -1; inset: 9%; background: var(--orb); box-shadow: var(--orb-shadow); }
.bft-hand::before {
  content: ''; display: block; position: absolute; width: .59em; height: .59em; border-radius: 50%;
  background: var(--bright); box-shadow: 0 0 0 3px var(--sky), 0 1px 8px #048c6640;
  top: calc(1px - .295em); left: calc(50% - .295em);
}
.bft-phase { font-size: 1.08em; font-weight: 600; color: var(--accent); letter-spacing: .09em; padding-left: .09em; }
.bft-counter { position: relative; margin: .22em 0 .51em; line-height: 1.1; }
.bft-number { font-size: 3.5em; font-weight: 550; letter-spacing: -.04em; }
.bft-unit { position: absolute; left: calc(100% + .48em); bottom: .52em; font-size: .82em; color: var(--secondary); }
.bft-round { font-size: max(.72em, 13px); color: var(--secondary); letter-spacing: .035em; }
.bft-legend { min-height: 24px; gap: 14px; justify-content: center; color: var(--secondary); }
.bft-step { position: relative; gap: 14px; }
.bft-step:not(:last-child)::after { content: ''; width: 25px; height: 1px; background: var(--line); }
.bft-step.is-current { color: var(--accent); font-weight: 650; }
.bft-step.is-current::before { content: ''; position: absolute; left: -10px; width: 5px; height: 5px; border-radius: 50%; background: var(--bright); }
.bft-goal-row, .bft-eye-tip { margin-top: 24px; gap: 16px; justify-content: center; color: var(--secondary); min-height: 40px; }
.bft-eye-tip { color: var(--accent); gap: 8px; }
.bft-eye-tip svg { width: 18px; }
.bft-goals { background: var(--track); padding: 4px; border-radius: 12px; gap: 2px; }
.bft-app .bft-goal { width: 66px; height: 32px; border-radius: 9px; font-weight: 500; }
.bft-app .bft-goal[aria-pressed="true"] {
  color: var(--accent); background: var(--surface); box-shadow: 0 1px 5px #123c2a1a; font-weight: 650;
}
.bft-actions { gap: 14px; justify-content: center; margin-top: 22px; }
.bft-actions button { height: 52px; border-radius: 28px; font-size: 16px; font-weight: 600; letter-spacing: .03em; gap: 9px; }
.bft-app .bft-primary {
  width: 218px; background: linear-gradient(110deg, #0b9d72, #058562 30%, #00835f 75%, #068f69); color: #fff;
  box-shadow: 0 6px 15px #009c7129;
}
.bft-primary svg { fill: currentColor; stroke-width: .7; width: 19px; }
.bft-app .bft-reset { width: 118px; border: 1px solid var(--edge); color: var(--secondary); font-weight: 500; }
.bft-reset svg { width: 19px; }
.bft-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 18px; }
.bft-stat { position: relative; isolation: isolate; padding: 0 28px; height: 106px; border-radius: 20px; gap: 17px; }
.bft-stat::after {
  content: ''; position: absolute; inset: 0 0 0 43%; z-index: -1; background: ${waves()} right bottom / 100% 95% no-repeat;
  mask-image: linear-gradient(to right, transparent, black 55%);
}
.bft-eyes::after { background-image: ${horizon}; }
.bft-app[data-theme="dark"] .bft-stat::after { opacity: .6; }
.bft-badge { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; background: var(--selected); color: var(--accent); }
.bft-badge svg { width: 26px; height: 26px; stroke-width: 1.75; }
.bft-eyes .bft-badge { background: #79c6ea30; color: #318aad; }
.bft-app[data-theme="dark"] .bft-eyes .bft-badge { color: #92dcf9; }
.bft-stat-copy { color: var(--secondary); }
.bft-stat-label { font-weight: 500; margin-bottom: 2px; }
.bft-stat-count { color: var(--ink); font-size: 29px; font-weight: 600; line-height: 1.15; margin-right: 3px; }
.bft-streak {
  display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 20px;
  color: var(--accent); background: var(--selected); font-size: 12px; font-weight: 500; white-space: nowrap;
}
.bft-streak svg { width: 15px; height: 15px; }
.bft-announcement { position: absolute; overflow: hidden; width: 1px; height: 1px; clip-path: inset(50%); }
@media (hover: hover) {
  .bft-app :is(.bft-theme, .bft-preset[aria-pressed="false"], .bft-reset):hover { background: var(--hover); border-color: var(--outline); }
  .bft-app :is(.bft-sound, .bft-goal:enabled):hover { color: var(--accent); }
  .bft-app .bft-primary:hover { background: #067a59; box-shadow: 0 7px 20px #009c7140; }
}
@media (max-height: 825px) {
  .bft-header { margin-bottom: 16px; }
  .bft-panel { padding: 18px 0 22px; }
  .bft-app .bft-preset { height: 60px; }
  .bft-goal-row, .bft-eye-tip, .bft-actions { margin-top: 17px; }
  .bft-actions button { height: 48px; }
  .bft-stats { margin-top: 15px; }
  .bft-stat { height: 88px; }
}
@media (max-height: 745px) {
  .bft-app { --dial: 226px; --air: 20px; }
}
@container breath (max-width: 710px) {
  .bft-presets { gap: 8px; margin: 0 14px; }
  .bft-app .bft-preset { gap: 8px; }
  .bft-editor { margin: 12px 14px 0; padding: 12px; gap: 9px; }
  .bft-field { display: grid; grid-template-columns: 1fr auto; gap: 4px; font-size: 13px; }
  .bft-seconds { grid-area: 2 / 1 / 3 / 3; width: 100%; }
  .bft-suffix { grid-area: 1 / 2; }
  .bft-app .bft-apply { align-self: end; height: 36px; }
  .bft-stat { padding: 0 18px; gap: 12px; }
  .bft-stat::after { left: 54%; background-size: 100% 72%; }
  .bft-scene::before { opacity: .72; }
}
@container breath (max-width: 630px) {
  .bft-stat { height: 110px; }
  .bft-breaths { padding-bottom: 30px; }
  .bft-streak { position: absolute; bottom: 9px; left: 50%; transform: translateX(-50%); padding: 3px 8px; }
}
@container breath (max-width: 540px) {
  .bft-title { font-size: 20px; gap: 6px; }
  .bft-title svg { width: 32px; height: 32px; }
  .bft-header { gap: 14px; margin: 0 1px 14px; }
  .bft-app .bft-theme { width: 35px; height: 35px; }
  .bft-app .bft-sound { font-size: 13px; gap: 6px; }
  .bft-sound svg { display: none; }
  .bft-panel { border-radius: 21px; padding: 14px 0 22px; }
  .bft-presets { gap: 5px; margin: 0 10px; }
  .bft-app .bft-preset { flex-direction: column; gap: 4px; height: 78px; border-radius: 12px; text-align: center; }
  .bft-preset svg { width: 21px; height: 21px; }
  .bft-preset-name { font-size: clamp(12px, 3.45cqi, 14px); letter-spacing: 0; }
  .bft-pattern { font-size: 11px; letter-spacing: .025em; }
  .bft-editor { grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 10px 10px 0; padding: 10px; gap: 8px; }
  .bft-seconds { font-size: 16px; }
  .bft-app .bft-apply { grid-column: 1 / -1; }
  .bft-scene { --dial: min(67cqi, 270px); padding: 28px 0 23px; }
  .bft-scene::before { background-size: 100% 100%, 100% 100%, 100% 77%; background-position: bottom; }
  .bft-legend, .bft-step { gap: 3.3cqi; font-size: clamp(12px, 3.55cqi, 14px); }
  .bft-step:not(:last-child)::after { width: 3cqi; }
  .bft-goal-row, .bft-eye-tip { margin-top: 17px; gap: 10px; font-size: 13px; }
  .bft-app .bft-goal { width: min(15cqi, 62px); }
  .bft-actions { margin-top: 18px; gap: 10px; }
  .bft-actions button { height: 48px; font-size: 15px; gap: 6px; }
  .bft-app .bft-primary { width: 51%; }
  .bft-app .bft-reset { width: 29%; }
  .bft-stats { gap: 10px; margin-top: 12px; }
  .bft-stat { border-radius: 17px; gap: 10px; padding-inline: 4cqi; justify-content: center; }
  .bft-stat::after { opacity: .58; left: 61%; background-size: 140px 58%; }
  .bft-badge { width: 38px; height: 38px; }
  .bft-badge svg { width: 21px; height: 21px; }
  .bft-stat-copy { font-size: 13px; }
  .bft-stat-count { font-size: 24px; }
}
@container breath (max-width: 330px) {
  .bft-header { gap: 7px; }
  .bft-title { font-size: 17px; }
  .bft-presets { display: grid; grid-template-columns: 1fr 1fr; }
  .bft-app .bft-preset { flex-direction: row; height: 54px; gap: 7px; }
  .bft-app .bft-custom { grid-column: 1 / -1; height: 40px; }
  .bft-custom .bft-preset-copy { display: flex; gap: 8px; align-items: center; }
  .bft-legend, .bft-step { gap: 2cqi; }
  .bft-step.is-current::before { display: none; }
  .bft-stat { padding-inline: 3cqi; gap: 7px; }
  .bft-stat::after { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .bft-app button { transition: none; }
  .bft-app .bft-halo, .bft-app .bft-hand { transform: none !important; opacity: 1 !important; }
}
`;

export function injectBreathStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = doc.createElement('style');
    style.setAttribute('data-breath-focus-timer', '');
    style.textContent = css;
    doc.head.appendChild(style);
    sheet = { style, refs: 0 };
    sheets.set(doc, sheet);
  }
  sheet.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.refs === 0) {
      sheet.style.remove();
      sheets.delete(doc);
    }
  };
}
