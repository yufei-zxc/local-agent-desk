const sheets = new WeakMap();

const dark = `
  --mlo-dark: 1;
  color-scheme: dark;
  --paper: #101716;
  --wash: #1b3029;
  --mist: #25261e;
  --mountain: #498473;
  --ink: #ebf5ec;
  --muted: #a1b9b2;
  --jade: #8bdfba;
  --primary: #89d9b7;
  --contrast: #0c3026;
  --panel: #192522f7;
  --surface: #22322f;
  --line: #374a44;
  --soft: #111c19;
  --selected: #223f35;
  --gold: #ffbe56;
  --error: #ffb492;
  --frame: linear-gradient(145deg, #273732, #101a18 56%, #101715);
  --tile: linear-gradient(150deg, #283e38, #172622);
  --lit: radial-gradient(circle at 49% 46%, #ffd579 12%, #ffb549 69%, #ed8e22);
  --aura: #ff9e3680;
  --depth: #0005;
`;

const css = `
.mlo {
  --mlo-dark: 0;
  color-scheme: light;
  --paper: #edf5f0;
  --wash: #d9ede4;
  --mist: #fbf8e9;
  --mountain: #428470;
  --ink: #153d34;
  --muted: #577269;
  --jade: #11664f;
  --primary: #12694f;
  --contrast: #fff;
  --panel: #fcfffcf2;
  --surface: #fff;
  --line: #d3e3da;
  --soft: #eaf2ed;
  --selected: #e2f3e9;
  --gold: #ecab37;
  --error: #ad411f;
  --frame: linear-gradient(140deg, #225449, #103b32 45%, #0d302a);
  --tile: linear-gradient(150deg, #306257, #1c483e 80%);
  --lit: radial-gradient(circle at 49% 46%, #ffe89b, #ffcf64 65%, #fac15a);
  --aura: #ffd47370;
  --depth: #174c371c;
  container: mlo / inline-size;
  position: relative;
  isolation: isolate;
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  min-width: 0;
  overflow: clip;
  background:
    radial-gradient(ellipse at 85% 9%, var(--mist), transparent 52%),
    radial-gradient(ellipse at 2% 16%, var(--wash), transparent 62%), var(--paper);
  color: var(--ink);
  font: 15px/1.5 system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  text-align: start;
  -webkit-tap-highlight-color: transparent;
}
@media (prefers-color-scheme: dark) {
  .mlo:not([data-appearance='light']):not([data-theme='light'] .mlo) { ${dark} }
}
:is([data-theme='dark'], [data-color-scheme='dark'], .dark) .mlo:not([data-appearance='light']),
.mlo[data-appearance='dark'] { ${dark} }
.mlo, .mlo *, .mlo *::before, .mlo *::after { box-sizing: border-box; }
.mlo [hidden] { display: none !important; }
.mlo :is(button, select) {
  margin: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  appearance: none;
  min-width: 0;
  touch-action: manipulation;
}
.mlo :is(button, select, input):focus-visible { outline: 3px solid var(--jade); outline-offset: 3px; }
.mlo button:disabled { opacity: .46; cursor: default; }
.mlo button:active:not(:disabled) { transform: scale(.97); }
.mlo-landscape {
  position: absolute;
  inset: auto 0 0;
  width: 100%;
  height: min(40%, 32cqi);
  z-index: -1;
  fill: var(--mountain);
  pointer-events: none;
}
.mlo-far { opacity: .055; }
.mlo-middle { opacity: .08; }
.mlo-near { opacity: .105; }
.mlo-water { fill: none; stroke: var(--paper); stroke-width: 1.5; opacity: .68; }
.mlo-content {
  width: min(100%, 944px);
  margin-inline: auto;
  padding: clamp(20px, 5cqi, 52px) min(4cqi, 36px);
  --control: clamp(40px, 5cqi, 46px);
  --gap: clamp(8px, 1.1cqi, 12px);
}
.mlo-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  row-gap: 10px;
  margin-bottom: clamp(20px, 3.3cqi, 32px);
}
.mlo-title, .mlo-tools, .mlo-line, .mlo-modes, .mlo-actions, .mlo-stars, .mlo-keys, .mlo-keys span {
  display: flex;
  align-items: center;
  gap: var(--gap);
}
.mlo-brand { width: 1.15em; height: 1.15em; font-size: clamp(26px, 4cqi, 35px); fill: var(--primary); }
.mlo-glint { fill: var(--gold); }
.mlo-title h2 {
  margin: 0;
  font: 750 clamp(26px, 4cqi, 35px)/1.25 'Songti SC', 'Source Han Serif SC', 'SimSun', serif;
  color: var(--ink);
  letter-spacing: .075em;
}
.mlo-intro { grid-column: 1/-1; color: var(--muted); font-size: 1em; margin: 0; line-height: 1.7; }
.mlo-icon {
  display: block;
  flex: none;
  width: 1.23em;
  height: 1.23em;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}
.mlo .mlo-button, .mlo .mlo-select {
  height: var(--control);
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-weight: 550;
  padding: 0 .9em;
  transition: transform .15s ease, opacity .15s ease;
}
.mlo .mlo-button {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: .42em;
  white-space: nowrap;
}
.mlo .mlo-button[aria-label] { flex: none; width: var(--control); padding: 0; }
.mlo-tools { --control: 40px; font-size: 14px; }
.mlo-tools .mlo-button { border-radius: 99px; background: var(--panel); color: var(--jade); }
.mlo-tools .mlo-button[aria-expanded='true'] { background: var(--selected); border-color: var(--jade); }
.mlo-tools .mlo-moon { display: block; opacity: calc(1 - var(--mlo-dark)); }
.mlo-tools .mlo-sun { position: absolute; opacity: var(--mlo-dark); }
.mlo-share-panel {
  grid-column: 1/-1;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 28px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 18px;
  padding: 16px 20px;
  --control: 40px;
}
.mlo-share-panel input {
  min-width: 0;
  width: 100%;
  height: var(--control);
  padding-inline: .8em;
  margin: 0;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--ink);
  font: 1em/1.4 ui-monospace, Consolas, monospace;
}
.mlo-share-panel input:read-only { background: var(--soft); user-select: all; }
.mlo-share-panel .mlo-button { flex: none; color: var(--jade); }
.mlo-share-panel [role='status'] { color: var(--jade); font-size: .9em; }
.mlo-share-panel [role='status']:not(:empty) { margin-top: 6px; }
.mlo-share-panel .mlo-line:has([aria-invalid='true']) + .mlo-import-status { color: var(--error); }
.mlo-record-box { position: relative; z-index: 3; }
.mlo-records {
  position: absolute;
  top: calc(100% + 10px);
  right: calc(-1 * (var(--control) + var(--gap)));
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: 0 12px 36px var(--depth);
  width: min(340px, 92cqi);
  padding: 10px 14px;
}
.mlo-records table { width: 100%; border-collapse: collapse; color: inherit; font-size: inherit; }
.mlo-records :is(th, td) { padding: 9px 2px; text-align: center; overflow-wrap: anywhere; }
.mlo-records th { font-size: .9em; font-weight: 500; color: var(--muted); }
.mlo-records td { border-top: 1px solid var(--line); }

.mlo-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.26fr) minmax(0, 1fr);
  gap: min(3.6cqi, 34px);
}
.mlo-stage { position: relative; align-self: center; }
.mlo-board {
  display: grid;
  grid-template-columns: repeat(var(--mlo-size), minmax(0, 1fr));
  grid-template-rows: repeat(var(--mlo-size), minmax(0, 1fr));
  width: 100%;
  aspect-ratio: 1;
  gap: 2.15%;
  padding: 4.5%;
  position: relative;
  border-radius: 6%;
  background: var(--frame);
  box-shadow: 0 18px 36px -8px #062d2340, 0 5px 0 #0a2923,
    inset 0 2px 2px #c8ffdf4f, inset 0 -1px 3px #08241d91;
  user-select: none;
}
.mlo-board::before {
  content: '';
  position: absolute;
  inset: 1.75%;
  border-radius: 4.6%;
  border: 1px solid #a9dcc13d;
  pointer-events: none;
}
.mlo .mlo-cell {
  position: relative;
  display: grid;
  place-items: center;
  border: 0;
  padding: 0;
  border-radius: 20%;
  background: var(--tile);
  box-shadow: inset 0 1.5px 1px #ccffef24, inset 0 -2px 4px #07241d4a,
    0 2px 3px #011d1699, 0 0 0 1px #001d164d;
  transition: transform .16s ease;
}
.mlo-cell::before, .mlo-cell::after, .mlo-lamp::before, .mlo-lamp::after {
  content: '';
  position: absolute;
  pointer-events: none;
  transition: opacity .2s ease;
}
.mlo-cell::before {
  inset: 0;
  border-radius: inherit;
  background: var(--lit);
  box-shadow: inset 0 1px 2px #fff9d3, inset 0 0 9px #fff1ab99,
    0 0 9px var(--aura), 0 0 24px -4px var(--aura);
  opacity: 0;
}
.mlo-lamp { position: relative; width: 38%; aspect-ratio: 1; pointer-events: none; }
.mlo-lamp::before {
  inset: 27%;
  border: clamp(1px, .22cqi, 2px) solid #add4c338;
  border-radius: 50%;
}
.mlo-lamp::after {
  inset: 0;
  background: #fffce2;
  clip-path: polygon(50% 0, 58% 27%, 66% 37%, 76% 43%, 100% 50%, 76% 57%, 66% 63%, 58% 73%, 50% 100%, 42% 73%, 34% 63%, 24% 57%, 0 50%, 24% 43%, 34% 37%, 42% 27%);
  opacity: 0;
}
.mlo-cell[aria-pressed='true']::before, .mlo-cell[aria-pressed='true'] .mlo-lamp::after { opacity: 1; }
.mlo-cell[aria-pressed='true'] .mlo-lamp::before { opacity: 0; }
.mlo-cell:is([data-hint='true'], [data-preview='true'])::after {
  inset: 7%;
  border-radius: 17%;
  border: 2px dashed #a2ffdebf;
  box-shadow: inset 0 0 10px #9cfcdc40;
}
.mlo-cell[data-hint='true']::after {
  border-color: #a2ffde;
  box-shadow: 0 0 10px #9cfcdcaa, inset 0 0 12px #9cfcdc55;
  animation: mlo-breathe 1.35s ease-in-out infinite alternate;
}
.mlo-cell[aria-pressed='true']:is([data-hint='true'], [data-preview='true'])::after { border-color: #145844d9; }
@keyframes mlo-breathe { to { opacity: .56; } }
.mlo .mlo-cell:focus-visible { outline: 2px solid #effff4; outline-offset: 2px; z-index: 1; }
.mlo .mlo-cell:active:not([aria-disabled='true']) { transform: scale(.92); }
.mlo .mlo-cell[aria-disabled='true'] { cursor: default; }
.mlo-won {
  position: absolute;
  inset: 0;
  margin: auto;
  width: fit-content;
  height: fit-content;
  max-width: 95%;
  padding: 1.2em 1.7em;
  border-radius: 20px;
  border: 1px solid #ffde875e;
  box-shadow: 0 8px 32px #021c15aa;
  background: #113a32f5;
  color: #fffbe6;
  text-align: center;
  z-index: 2;
  pointer-events: none;
  font-size: clamp(15px, 3cqi, 21px);
  animation: mlo-win .28s ease-out;
}
.mlo-won .mlo-stars { font-size: 1.4em; margin-bottom: .35em; }
.mlo-win-kind { display: block; margin-top: .4em; color: #ade7d1; font-size: .8em; letter-spacing: .12em; }
@keyframes mlo-win { from { transform: translateY(6px) scale(.96); opacity: 0; } }

.mlo-panel {
  min-width: 0;
  padding: clamp(16px, 2.5cqi, 24px) clamp(18px, 3cqi, 28px);
  border-radius: 24px;
  border: 1px solid var(--line);
  background: var(--panel);
  box-shadow: 0 12px 32px -8px var(--depth);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: clamp(8px, 1.2cqi, 12px);
}
.mlo-modes { gap: 2px; background: var(--soft); padding: 4px; border-radius: 14px; }
.mlo-panel .mlo-button { flex: 1; padding: 0 .45em; }
.mlo-modes .mlo-button {
  background: transparent;
  color: var(--muted);
  font-size: .92em;
  padding: 0 .16em;
  border: 0;
  height: calc(var(--control) - 6px);
  border-radius: 10px;
}
.mlo-modes .mlo-button[aria-pressed='true'] {
  color: var(--jade);
  background: var(--surface);
  box-shadow: 0 2px 7px var(--depth);
  font-weight: 700;
}
.mlo-label { color: var(--muted); margin-bottom: 8px; font-size: .9em; }
.mlo-line .mlo-button[aria-pressed] { font-size: 1.06em; letter-spacing: .06em; }
.mlo-line .mlo-button[aria-pressed='true'] {
  background: var(--selected);
  border-color: var(--jade);
  color: var(--jade);
  box-shadow: inset 0 0 0 .5px var(--jade);
}
.mlo-dropdown { position: relative; flex: 1.6; min-width: 0; }
.mlo-dropdown .mlo-icon { position: absolute; top: 0; bottom: 0; margin: auto; right: .85em; }
.mlo .mlo-select { width: 100%; padding-right: 2.3em; }
.mlo-tip { min-height: var(--control); display: flex; align-items: center; font-size: .94em; }
.mlo-daily {
  display: flex;
  align-items: center;
  gap: .5em;
  width: 100%;
  min-height: var(--control);
  padding: 0 .9em;
  color: var(--jade);
  background: var(--selected);
  border-radius: 12px;
}
.mlo-daily span { margin-left: auto; font-size: .88em; }
.mlo-summary { border-top: 1px solid var(--line); padding-top: clamp(12px, 1.8cqi, 18px); }
.mlo-score { display: grid; grid-template-columns: 1fr 1fr 1.22fr; align-items: center; }
.mlo-score > div { position: relative; text-align: center; }
.mlo-score > div + div::before {
  content: ''; position: absolute; left: 0; inset-block: 13%; width: 1px; background: var(--line);
}
.mlo-score strong, .mlo-score .mlo-stars {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 34px;
  margin-bottom: 4px;
}
.mlo-score strong { font-size: 1.9em; font-weight: 650; }
.mlo-score span { color: var(--muted); font-size: .88em; }
.mlo-stars { justify-content: center; gap: .14em; font-size: 1.15em; }
.mlo-star { stroke-width: 1.3; color: var(--line); fill: currentColor; }
.mlo-star[data-lit='true'] { color: var(--gold); }
.mlo-verdict {
  display: grid;
  place-items: center;
  min-height: 58px;
  color: var(--jade);
  background: var(--soft);
  font-size: 1.14em;
  font-weight: 600;
  border-radius: 12px;
}
.mlo-verdict[data-solvable='false'] { color: var(--error); }
.mlo-actions :is([data-action='hint'], [data-action='play'], [data-action='advance']) {
  flex: 1.22;
  background: var(--primary);
  border-color: transparent;
  color: var(--contrast);
  box-shadow: 0 3px 8px var(--depth);
}
.mlo-actions [data-action='play'] { flex: 1.55; }
.mlo-aids {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  color: var(--muted);
  font-size: .9em;
}
.mlo-aids .mlo-button {
  position: relative;
  flex: none;
  height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--jade);
}
.mlo-aids .mlo-button::after {
  content: '';
  width: 34px;
  height: 20px;
  border-radius: 999px;
  background: var(--line);
}
.mlo-aids .mlo-button::before {
  content: '';
  position: absolute;
  right: 17px;
  top: 9px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 1px 3px var(--depth);
  transition: transform .16s ease;
}
.mlo-aids [aria-pressed='true']::after { background: var(--primary); }
.mlo-aids [aria-pressed='true']::before { transform: translateX(14px); }
.mlo-keys {
  justify-content: center;
  flex-wrap: wrap;
  gap: 1em 1.8em;
  margin-top: 30px;
  font-size: 13px;
  color: var(--muted);
}
.mlo-keys span { gap: 4px; }
.mlo-keys kbd {
  display: inline-grid;
  place-items: center;
  min-width: 24px;
  height: 23px;
  padding-inline: 4px;
  background: var(--panel);
  border-radius: 5px;
  border: 1px solid var(--line);
  border-bottom-width: 2px;
  font: inherit;
}
.mlo-keys kbd:last-of-type { margin-right: 4px; }
@media (hover: hover) {
  .mlo .mlo-cell:hover:not([aria-disabled='true']):not(:active) { transform: translateY(-2px); }
  .mlo .mlo-button:not(:disabled):hover, .mlo .mlo-select:hover { border-color: var(--jade); }
  .mlo-modes .mlo-button:hover { color: var(--jade); }
  .mlo-actions .mlo-button:last-of-type:hover, .mlo-actions [data-action='hint']:hover { opacity: .9; }
}
@container mlo (max-width: 810px) {
  .mlo-content { font-size: 14px; }
  .mlo-panel { padding: 16px 18px; }
}
@container mlo (max-width: 735px) {
  .mlo-content { max-width: 504px; padding-inline: min(4cqi, 20px); }
  .mlo-layout { grid-template-columns: minmax(0, 1fr); gap: 22px; }
  .mlo-header { row-gap: 8px; margin-bottom: 16px; }
  .mlo-tools { --control: 36px; font-size: 13px; }
  .mlo-share-panel { grid-template-columns: minmax(0, 1fr); padding: 14px; }
  .mlo-panel { border-radius: 20px; gap: 15px; }
  .mlo-label { margin-bottom: 6px; }
  .mlo-summary { padding-top: 12px; }
  .mlo-keys { margin-top: 18px; }
}
@container mlo (max-width: 460px) {
  .mlo-tools .mlo-button[data-action='records'] { font-size: 0; width: var(--control); }
  .mlo-tools .mlo-trophy { font-size: 14px; }
}
@container mlo (max-width: 360px) {
  .mlo-content { font-size: 13px; --gap: 6px; }
  .mlo-panel { padding: 12px; }
  .mlo-actions .mlo-icon { display: none; }
  .mlo-title h2 { font-size: 21px; }
  .mlo-tools .mlo-button[data-action='share'] { font-size: 0; width: var(--control); }
  .mlo-tools .mlo-share { font-size: 14px; }
  .mlo-stars { gap: 0; }
}
@container mlo (max-width: 300px) {
  .mlo-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .mlo-share-panel { padding: 10px; }
  .mlo-share-panel input { padding-inline: .4em; }
  .mlo-daily span { display: none; }
}
@container mlo (max-width: 265px) {
  .mlo-content { font-size: 12px; --control: 34px; }
  .mlo-brand, .mlo-keys, .mlo-line .mlo-shuffle { display: none; }
  .mlo-panel { padding: 8px; }
  .mlo-line, .mlo-actions, .mlo-modes { flex-wrap: wrap; }
  .mlo-panel .mlo-button { min-width: max-content; }
  .mlo-score .mlo-stars { font-size: .95em; }
}
@media (pointer: coarse) { .mlo-keys { display: none; } }
@media (prefers-reduced-motion: reduce) {
  .mlo *, .mlo *::before, .mlo *::after { transition: none !important; animation: none !important; }
  .mlo button { transform: none !important; }
}
`;

export function injectLightsStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-mini-lights-out', '');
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
