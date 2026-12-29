const sheets = new WeakMap();

const light = `
  color-scheme: light;
  --mmm-bg: #f5f9f5;
  --mmm-horizon: #e3f1ea;
  --mmm-ink: #163c35;
  --mmm-muted: #58766e;
  --mmm-accent: #087963;
  --mmm-surface: rgba(255,255,255,.85);
  --mmm-pale: #e0eee7;
  --mmm-line: rgba(30,92,70,.13);
  --mmm-range: #4a9d86;
  --mmm-sun: #f8dca1;
  --mmm-face: #fffefa;
  --mmm-found: #dbf4e6;
  --mmm-frame: #79c7a8;
  --mmm-shadow: 0 5px 16px rgba(29,86,66,.06), 0 1px 2px rgba(29,86,66,.05);
`;
const dark = `
  color-scheme: dark;
  --mmm-bg: #101917;
  --mmm-horizon: #142923;
  --mmm-ink: #e4f5ec;
  --mmm-muted: #a0bbb1;
  --mmm-accent: #80debc;
  --mmm-surface: rgba(30,47,42,.94);
  --mmm-pale: #253d35;
  --mmm-line: rgba(171,224,201,.16);
  --mmm-range: #46947f;
  --mmm-sun: #c4dcd1;
  --mmm-face: #263734;
  --mmm-found: #204b3f;
  --mmm-frame: #4da88d;
  --mmm-shadow: 0 6px 18px rgba(0,0,0,.18);
  --mmm-icon-filter: brightness(1.58) saturate(.85);
  --mmm-back-top: #197863;
  --mmm-back-bottom: #0b514b;
`;

const css = `
.mmm-app { ${light} }
@media (prefers-color-scheme: dark) { .mmm-app { ${dark} } }
:is([data-theme="dark"], [data-color-scheme="dark"], .dark) .mmm-app { ${dark} }
:is([data-theme="light"], [data-color-scheme="light"], .light) .mmm-app {
  ${light}
  --mmm-icon-filter: none;
  --mmm-back-top: #14947b;
  --mmm-back-bottom: #08675c;
}
.mmm-app, .mmm-app *, .mmm-app *::before, .mmm-app *::after { box-sizing: border-box; }
.mmm-app {
  container: memory-match / inline-size;
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  width: 100%;
  min-height: 100%;
  overflow: hidden;
  background: radial-gradient(ellipse at 50% 10%, var(--mmm-bg) 24%, transparent 84%),
    linear-gradient(var(--mmm-bg), var(--mmm-horizon));
  color: var(--mmm-ink);
  font: 14px/1.4 system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
}
.mmm-app .mmm-landscape {
  position: absolute;
  inset: auto 0 0;
  width: 100%;
  height: auto;
  max-height: 92%;
  pointer-events: none;
  fill: var(--mmm-range);
  z-index: -1;
  mask-image: linear-gradient(to right, black, transparent 46% 54%, black);
}
.mmm-app .mmm-sun { fill: var(--mmm-sun); opacity: .56; }
.mmm-app .mmm-birds, .mmm-app .mmm-reflections {
  fill: none;
  stroke: var(--mmm-muted);
  stroke-width: 2;
  stroke-linecap: round;
  opacity: .42;
}
.mmm-app .mmm-reflections { stroke: var(--mmm-bg); opacity: .85; }
.mmm-app .mmm-game {
  width: min(calc(100% - 48px), clamp(480px, 72dvh, 676px));
  padding: clamp(18px, 3.2dvh, 36px) 0;
  --gap: clamp(14px, 2.5dvh, 26px);
  --radius: clamp(12px, 2cqi, 18px);
  --card-gap: clamp(8px, 2cqi, 16px);
  user-select: none;
}
.mmm-app button {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: inherit;
  font: inherit;
  font-weight: 600;
  line-height: 1;
  letter-spacing: normal;
  padding: 0;
  margin: 0;
  background: none;
  border: 0;
  box-shadow: none;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition: transform .16s ease;
}
.mmm-app button:focus-visible, .mmm-app .mmm-board:focus-visible {
  outline: 3px solid var(--mmm-accent);
  outline-offset: 3px;
}
.mmm-app button:active { transform: scale(.97); }
.mmm-app .mmm-icon, .mmm-app .mmm-symbol {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.85;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.mmm-app .mmm-header, .mmm-app .mmm-toolbar, .mmm-app .mmm-progress,
.mmm-app .mmm-footer, .mmm-app .mmm-hint { display: flex; align-items: center; }
.mmm-app .mmm-header { gap: 12px; margin-bottom: var(--gap); }
.mmm-app .mmm-logo { width: 44px; height: 44px; fill: var(--mmm-accent); }
.mmm-app .mmm-title {
  color: var(--mmm-ink);
  font: inherit;
  font-size: 28px;
  font-weight: 750;
  letter-spacing: .04em;
  margin: 0 auto 0 0;
  white-space: nowrap;
}
.mmm-app .mmm-daily, .mmm-app .mmm-restart {
  gap: 8px;
  padding: 0 17px;
  height: 42px;
  border-radius: 12px;
  border: 1px solid var(--mmm-line);
  background: var(--mmm-surface);
  color: var(--mmm-accent);
  box-shadow: var(--mmm-shadow);
}
.mmm-app .mmm-restart, .mmm-app .mmm-daily[aria-pressed="true"] {
  background: var(--mmm-accent);
  color: var(--mmm-bg);
}
.mmm-app .mmm-metrics {
  display: grid;
  grid-template-columns: 1fr 1fr 1.1fr 1.18fr;
  padding: clamp(12px, 1.9dvh, 19px) 0;
  border: 1px solid var(--mmm-line);
  border-radius: var(--radius);
  background: var(--mmm-surface);
  box-shadow: var(--mmm-shadow);
}
.mmm-app .mmm-metric {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 3px clamp(8px, 1.25dvh, 13px);
  padding-left: clamp(12px, 2.75dvh, 28px);
  --badge: var(--mmm-accent);
}
.mmm-app .mmm-metric + .mmm-metric { border-left: 1px solid var(--mmm-line); }
.mmm-app [data-metric="combo"] { --badge: #e88247; }
.mmm-app [data-metric="time"] { --badge: #438eb4; }
.mmm-app [data-metric="best"] { --badge: #cc9529; }
.mmm-app .mmm-badge {
  grid-row: 1 / 3;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--badge) 11%, transparent);
  color: var(--badge);
  border-radius: 50%;
  width: clamp(32px, 4.5dvh, 42px);
  aspect-ratio: 1;
}
.mmm-app .mmm-badge svg { width: 56%; height: 56%; }
.mmm-app .mmm-label { color: var(--mmm-muted); font-size: 13px; font-weight: 500; }
.mmm-app .mmm-value {
  font-size: clamp(20px, 2.8dvh, 26px);
  font-weight: 680;
  line-height: 1.1;
  letter-spacing: -.025em;
  white-space: nowrap;
}
.mmm-app [data-metric="best"] strong { font-size: 18px; }
.mmm-app .mmm-best-time { font-size: 12px; color: var(--mmm-muted); margin-left: 6px; }
.mmm-app .mmm-toolbar {
  container: memory-controls / inline-size;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin: var(--gap) 0 calc(var(--gap) * .78);
}
.mmm-app .mmm-levels {
  display: flex;
  border-radius: 12px;
  gap: 3px;
  padding: 4px;
  background: var(--mmm-pale);
}
.mmm-app .mmm-level {
  color: var(--mmm-muted);
  height: 33px;
  min-width: 70px;
  border-radius: 9px;
  font-weight: 500;
}
.mmm-app .mmm-level[aria-pressed="true"] {
  background: var(--mmm-surface);
  color: var(--mmm-accent);
  font-weight: 700;
  box-shadow: 0 1px 4px rgba(15,65,51,.14);
}
.mmm-app .mmm-preview {
  gap: 6px;
  min-width: 116px;
  height: 35px;
  color: var(--mmm-accent);
  font-size: 13px;
  border: 1px solid var(--mmm-line);
  border-radius: 10px;
}
.mmm-app .mmm-preview:enabled:hover { background: var(--mmm-surface); }
.mmm-app .mmm-preview:disabled { color: var(--mmm-muted); cursor: default; transform: none; }
.mmm-app .mmm-progress {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  justify-content: center;
  gap: 8px;
  padding: 7px 12px;
  border: 1px solid var(--mmm-line);
  border-radius: 20px;
  background: var(--mmm-surface);
  color: var(--mmm-muted);
  font-size: 13px;
  white-space: nowrap;
}
.mmm-app .mmm-count { color: var(--mmm-accent); font-size: 14px; }
.mmm-app .mmm-fill {
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--mmm-accent);
  opacity: .12;
  transform-origin: left;
  transition: transform .28s ease;
}
.mmm-app .mmm-board {
  display: grid;
  width: 100%;
  aspect-ratio: 1.22;
  grid-template-columns: repeat(var(--mmm-columns), minmax(0, 1fr));
  grid-auto-rows: minmax(0, 1fr);
  gap: var(--card-gap);
}
.mmm-app[data-difficulty="hard"] .mmm-board { gap: calc(var(--card-gap) * .76); --radius: 12px; }
.mmm-app .mmm-card {
  position: relative;
  min-width: 0;
  min-height: 0;
  border-radius: var(--radius);
  perspective: 720px;
}
.mmm-app .mmm-back, .mmm-app .mmm-face {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: inherit;
  overflow: hidden;
  backface-visibility: hidden;
  transition: transform .35s cubic-bezier(.28,.68,.25,1), opacity .25s ease;
}
.mmm-app .mmm-back {
  color: #fff2cb;
  background: linear-gradient(140deg, var(--mmm-back-top, #14947b), var(--mmm-back-bottom, #08675c));
  box-shadow: inset 0 1px 1px #ffffff42, inset 0 -2px 0 #003d3940,
    0 2px 3px #113e3221, 0 5px 10px #113e3212;
  transform: rotateY(0deg);
}
.mmm-app .mmm-back::before, .mmm-app .mmm-back::after {
  content: '';
  position: absolute;
  pointer-events: none;
}
.mmm-app .mmm-back::before {
  inset: 0;
  background: repeating-radial-gradient(ellipse 96% 82% at 110% -21%, transparent 0 6px, #c2fbe730 7px, transparent 8px) top right / 100% 50% no-repeat,
    repeating-radial-gradient(ellipse 96% 82% at -10% 121%, transparent 0 6px, #c2fbe730 7px, transparent 8px) bottom left / 100% 50% no-repeat;
  mask-image: linear-gradient(40deg, black, transparent 32% 68%, black);
}
.mmm-app .mmm-back::after {
  inset: 5%;
  border: 1px solid #d7f6cf6b;
  border-radius: calc(var(--radius) * .65);
}
.mmm-app .mmm-emblem { width: 57%; height: 62%; fill: currentColor; }
.mmm-app .mmm-face {
  flex-direction: column;
  gap: 6%;
  background: var(--mmm-face);
  border: 1px solid var(--mmm-line);
  opacity: 0;
  transform: rotateY(-180deg);
  box-shadow: var(--mmm-shadow);
}
.mmm-app .mmm-face .mmm-symbol { width: 55%; height: 53%; stroke-width: 2.3; filter: var(--mmm-icon-filter, none); }
.mmm-app .mmm-symbol path:first-child { fill: currentColor; fill-opacity: .13; }
.mmm-app .mmm-symbol-name { font-size: 13px; color: var(--mmm-ink); letter-spacing: .08em; }
.mmm-app .mmm-face .mmm-icon {
  position: absolute;
  top: 7%;
  right: 7%;
  padding: 2px;
  width: min(17%, 20px);
  height: auto;
  color: var(--mmm-bg);
  stroke-width: 3;
  background: var(--mmm-accent);
  border-radius: 50%;
  opacity: 0;
}
.mmm-app .mmm-card[aria-disabled="true"] { cursor: default; }
.mmm-app .mmm-card[aria-disabled="true"] .mmm-back { transform: rotateY(180deg); opacity: 0; }
.mmm-app .mmm-card[aria-disabled="true"] .mmm-face { transform: rotateY(0deg); opacity: 1; }
.mmm-app .mmm-card[data-state="matched"] .mmm-face {
  background: var(--mmm-found);
  border-color: var(--mmm-frame);
  box-shadow: none;
}
.mmm-app .mmm-card[data-state="matched"] .mmm-icon { opacity: 1; }
.mmm-app .mmm-footer {
  justify-content: center;
  margin-top: var(--gap);
  min-height: 24px;
  color: var(--mmm-muted);
  font-size: 13px;
}
.mmm-app .mmm-hint { gap: 4px; }
.mmm-app .mmm-hint[hidden] { display: none; }
.mmm-app .mmm-key {
  font: inherit;
  font-size: 12px;
  line-height: 20px;
  text-align: center;
  border: 1px solid var(--mmm-line);
  background: var(--mmm-surface);
  border-radius: 5px;
  min-width: 23px;
  padding: 0 5px;
}
.mmm-app .mmm-action { margin-left: 4px; }
.mmm-app .mmm-action:not(:last-child) { margin-right: 16px; }
.mmm-app .mmm-message { font-size: 15px; font-weight: 600; color: var(--mmm-accent); text-align: center; }
.mmm-app .mmm-stars { color: #d59a23; font-size: 18px; letter-spacing: .08em; }
@media (hover: hover) {
  .mmm-app .mmm-daily:hover, .mmm-app .mmm-restart:hover,
  .mmm-app .mmm-card[data-state="closed"]:hover { transform: translateY(-2px); }
  .mmm-app .mmm-level:hover { color: var(--mmm-accent); }
}
@media (max-height: 800px) {
  .mmm-app .mmm-best-time { display: none; }
}
@media (max-height: 710px) {
  .mmm-app .mmm-game { --gap: 12px; padding: 14px 0; width: min(calc(100% - 36px), max(430px, 69dvh)); }
  .mmm-app .mmm-metrics { padding: 10px 0; }
  .mmm-app .mmm-metric { padding-left: 10px; }
  .mmm-app .mmm-level { height: 28px; min-width: 62px; }
}
@container memory-match (max-width: 710px) {
  .mmm-app .mmm-game { --card-gap: 12px; }
  .mmm-app .mmm-metric { padding-left: 13px; gap: 3px 8px; }
  .mmm-app .mmm-best-time { display: none; }
  .mmm-app .mmm-badge { width: 32px; }
  .mmm-app .mmm-value { font-size: 21px; }
}
@container memory-match (max-width: 525px) {
  .mmm-app .mmm-game { width: calc(100% - 32px); --gap: 18px; --card-gap: 9px; }
  .mmm-app .mmm-header { gap: 8px; }
  .mmm-app .mmm-logo { width: 33px; height: 33px; }
  .mmm-app .mmm-title { font-size: 21px; }
  .mmm-app .mmm-daily, .mmm-app .mmm-restart { height: 36px; font-size: 13px; padding: 0 11px; gap: 6px; }
  .mmm-app .mmm-metric { grid-template-columns: 1fr; justify-items: center; padding: 0; }
  .mmm-app .mmm-badge { display: none; }
  .mmm-app .mmm-value { font-size: 19px; }
  .mmm-app .mmm-label, .mmm-app .mmm-symbol-name { font-size: 12px; }
  .mmm-app .mmm-level { min-width: 55px; height: 29px; font-size: 13px; }
  .mmm-app .mmm-message { font-size: 13px; }
  .mmm-app .mmm-board { aspect-ratio: .97; }
  .mmm-app[data-difficulty="hard"] .mmm-board { --radius: 9px; }
  .mmm-app[data-difficulty="hard"] .mmm-symbol-name { display: none; }
  .mmm-app[data-difficulty="hard"] .mmm-symbol { width: 80%; }
  .mmm-app .mmm-emblem { width: 69%; }
  .mmm-app .mmm-face .mmm-icon { width: 13px; }
}
@container memory-match (max-width: 365px) {
  .mmm-app .mmm-game { width: calc(100% - 20px); --card-gap: 6px; }
  .mmm-app .mmm-header { gap: 6px; }
  .mmm-app .mmm-title { font-size: 18px; }
  .mmm-app .mmm-daily, .mmm-app .mmm-restart { padding: 0 9px; }
  .mmm-app .mmm-logo, .mmm-app .mmm-header .mmm-icon { display: none; }
  .mmm-app .mmm-level { min-width: 46px; }
  .mmm-app .mmm-key { min-width: 18px; padding: 0 3px; }
  .mmm-app .mmm-action:not(:last-child) { margin-right: 4px; }
}
@container memory-controls (max-width: 550px) {
  .mmm-app .mmm-level { min-width: min(14cqi, 57px); }
  .mmm-app .mmm-caption { display: none; }
  .mmm-app .mmm-progress { padding: 7px 9px; }
  .mmm-app .mmm-count { font-size: 13px; }
}
@container memory-controls (max-width: 425px) {
  .mmm-app .mmm-preview { order: 1; flex-basis: 100%; height: 31px; }
}
@media (prefers-reduced-motion: reduce) {
  .mmm-app * { transition: none !important; }
  .mmm-app button:is(:hover, :active) { transform: none !important; }
}
`;

export function injectMemoryStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const node = doc.createElement('style');
    node.setAttribute('data-mini-memory-match', '');
    node.textContent = css;
    (doc.head ?? doc.documentElement).append(node);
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
