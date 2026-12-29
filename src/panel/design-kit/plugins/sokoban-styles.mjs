const sheets = new WeakMap();

const dark = `
  color-scheme: dark;
  --paper: #141b1d;
  --ink: #e2f3ec;
  --muted: #a3bbb4;
  --line: #344442;
  --key: #202c2d;
  --key-edge: #0b1112;
  --accent: #65e2b6;
  --wash: #1e4037;
  --solid: #087c5c;
  --stage: #0e1518;
  --dot: #314240;
  --tile: #354543;
  --seam: #2b3837;
  --stone: #586e72;
  --stone-top: #71898b;
  --stone-side: #35484e;
  --mortar: #1a2629;
  --gold: #ffbb48;
  --warn: #ffb5a2;
`;

const css = `
.msk {
  color-scheme: light;
  --paper: #fbfefb;
  --ink: #163c34;
  --muted: #58756e;
  --line: #d8e7df;
  --key: #fff;
  --key-edge: #cfdfd6;
  --accent: #087457;
  --wash: #e0f5eb;
  --solid: #078465;
  --stage: #e9f4ed;
  --dot: #cde3d7;
  --tile: #fbf5df;
  --seam: #e8dfc4;
  --stone: #668783;
  --stone-top: #8fae9f;
  --stone-side: #466661;
  --mortar: #345550;
  --gold: #ed9d24;
  --warn: #a44b31;
  container: sokoban / inline-size;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  max-width: 600px;
  max-height: 100%;
  overflow: auto;
  margin: auto;
  padding: clamp(12px, 3.5%, 22px);
  background: var(--paper);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 22px;
  font: 14px/1.45 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}
@media (prefers-color-scheme: dark) {
  .msk:not(:is([data-theme='light'], [data-theme*='jade'], .light) .msk) { ${dark} }
}
:is([data-theme='dark'], [data-theme*='obsidian'], [data-color-mode='dark'], .dark) .msk { ${dark} }
.msk *, .msk *::before, .msk *::after { box-sizing: border-box; }
.msk > * { flex: none; }
.msk svg { display: block; flex: none; width: 18px; height: 18px; pointer-events: none; }
.msk button {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--key);
  color: var(--ink);
  font: inherit;
  font-weight: 600;
  letter-spacing: normal;
  cursor: pointer;
  touch-action: manipulation;
  transition: transform 100ms ease, opacity 100ms ease;
}
.msk button:disabled { cursor: default; opacity: .43; }
.msk button:focus-visible, .msk .msk-board:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 3px;
}
@media (hover: hover) {
  .msk button:enabled:hover { border-color: var(--accent); transform: translateY(-1px); }
}
.msk button:enabled:active { transform: translateY(2px) scale(.97); }
.msk .msk-head, .msk .msk-stars, .msk .msk-stats, .msk .msk-stat, .msk .msk-status {
  display: flex;
  align-items: center;
}
.msk .msk-head { gap: 10px; flex-wrap: wrap; }
.msk .msk-logo {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  color: white;
  background: linear-gradient(145deg, #13aa80, #057251);
  border-radius: 11px;
  box-shadow: inset 0 -3px 0 #00382625;
}
.msk .msk-logo svg { width: 24px; height: 24px; }
.msk .msk-name { font-size: 21px; font-weight: 800; letter-spacing: .04em; }
.msk .msk-title { padding-left: 11px; border-left: 1px solid var(--line); color: var(--muted); }
.msk .msk-stars {
  gap: 5px;
  margin-left: auto;
  padding: 5px 10px;
  border-radius: 20px;
  color: var(--accent);
  background: var(--wash);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}
.msk .msk-stars svg, .msk .msk-stat:last-child svg { color: var(--gold); }
.msk .msk-levels { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 7px; }
.msk .msk-level { position: relative; min-height: 37px; font-size: 15px; }
.msk .msk-level svg {
  display: none;
  position: absolute;
  top: -6px;
  right: -4px;
  width: 16px;
  height: 16px;
  padding: 1px;
  color: var(--gold);
  background: var(--paper);
  border-radius: 50%;
}
.msk .msk-complete svg { display: block; }
.msk .msk-complete, .msk .msk-hint { background: var(--wash); color: var(--accent); }
.msk .msk-level[aria-pressed='true'], .msk .msk-next, .msk .msk-suggested {
  background: var(--solid);
  color: #fff;
  border-color: transparent;
  box-shadow: inset 0 -2px 0 #00382b33;
}
.msk .msk-stats { gap: 10px; justify-content: space-evenly; }
.msk .msk-stat { justify-content: center; gap: 6px; font-size: 13px; color: var(--muted); }
.msk .msk-stat svg { color: var(--accent); }
.msk .msk-value { color: var(--ink); font-size: 18px; font-weight: 750; }
.msk .msk-stat:last-child .msk-value { font-size: 14px; }

/* Static tiles and absolutely positioned sprites share the same grid size. */
.msk .msk-scene {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  gap: 17px;
  background: radial-gradient(var(--dot) .9px, transparent 1px) 0 0 / 14px 14px, var(--stage);
  padding: 22px clamp(10px, 4%, 24px) 12px;
  border: 1px solid var(--line);
  border-radius: 18px;
}
.msk .msk-board {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: repeat(var(--cols), 1fr);
  grid-template-rows: repeat(var(--rows), 1fr);
  width: min(100%, calc(58px * var(--cols)), calc(clamp(216px, 43vh, 400px) / var(--rows) * var(--cols)));
  aspect-ratio: var(--cols) / var(--rows);
  border-radius: 9px;
  background: var(--mortar);
  box-shadow: 0 2px 0 2px var(--mortar), 0 9px 18px #0d342523;
}
.msk .msk-wall, .msk .msk-target, .msk .msk-floor { position: relative; }
.msk .msk-wall {
  border: 1px solid var(--mortar);
  border-radius: 14%;
  background: var(--stone-side);
}
.msk .msk-wall::before {
  content: '';
  position: absolute;
  inset: 0 0 10%;
  border-radius: 13%;
  background: linear-gradient(150deg, var(--stone-top), var(--stone) 85%);
  box-shadow: inset 0 2px 0 #ffffff35, inset 1px 0 0 #ffffff18, inset 0 -2px 0 #12383417;
}
.msk .msk-wall:nth-child(4n + 2)::after {
  content: '';
  position: absolute;
  width: 20%;
  height: 8%;
  bottom: 27%;
  right: 17%;
  background: #16383925;
  border-radius: 10px;
  box-shadow: -4px -5px 0 -1px #16383920;
}
.msk .msk-target, .msk .msk-floor {
  background: var(--tile);
  box-shadow: inset 1px 1px 0 var(--seam), inset -1px -1px 0 #00000008;
}
.msk .msk-target { display: grid; place-items: center; }
.msk .msk-target::after, .msk .msk-status-play::before {
  content: '';
  border-radius: 50%;
  width: 55%;
  aspect-ratio: 1;
  background: radial-gradient(circle, var(--gold) 0 20%, #ffbd3022 22% 50%, var(--gold) 53% 67%, transparent 70%);
}
.msk .msk-piece {
  position: absolute;
  top: 0;
  left: 0;
  width: calc(100% / var(--cols));
  height: calc(100% / var(--rows));
  pointer-events: none;
  transition: transform 115ms ease-out;
}
.msk .msk-piece svg { width: 100%; height: 100%; }
.msk .msk-box { --wood: #ffbf65; --wood-side: #d78a38; --wood-ink: #8c5127; }
.msk .msk-home { --wood: #86e4aa; --wood-side: #40ad83; --wood-ink: #146e57; }
.msk .msk-stuck { --wood: #ffc2a0; --wood-side: #dc8665; --wood-ink: #9d5240; }
.msk .msk-home::after, .msk .msk-stuck::after {
  content: '✓';
  position: absolute;
  top: -2%;
  right: -1%;
  display: grid;
  place-items: center;
  background: #087657;
  width: 42%;
  aspect-ratio: 1;
  border-radius: 50%;
  border: 1px solid #f5fff8;
  color: white;
  font: 800 clamp(9px, 2.7cqw, 14px)/1 system-ui, sans-serif;
}
.msk .msk-stuck::after { content: '!'; background: #b9573c; }
.msk .msk-status {
  justify-content: center;
  gap: 7px;
  min-height: 21px;
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
}
.msk .msk-status-play { font-weight: 500; color: var(--muted); }
.msk .msk-status-play::before { width: 15px; }
.msk .msk-status-warn { color: var(--warn); }
.msk .msk-status-win { animation: msk-arrive 240ms ease-out; }
@keyframes msk-arrive {
  from { opacity: .3; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}
.msk .msk-tools { display: grid; grid-template-columns: repeat(3, 1fr) 1.2fr; gap: 8px; }
.msk .msk-tool { min-height: 42px; }
.msk .msk-next { flex-direction: row-reverse; }
.msk .msk-pad {
  display: grid;
  grid-template-columns: repeat(3, 56px);
  grid-template-rows: repeat(2, 43px);
  margin: 1px auto 4px;
  gap: 8px;
}
.msk .msk-arrow { box-shadow: 0 3px 0 var(--key-edge); border-radius: 13px; }
.msk .msk-arrow svg { width: 23px; height: 23px; }
.msk .msk-arrow:first-child { grid-column: 2; }
.msk .msk-arrow:nth-child(2) { grid-column: 1; }
.msk .msk-help { text-align: center; font-size: 12px; color: var(--muted); }
@container sokoban (max-width: 430px) {
  .msk .msk-levels { grid-auto-flow: row; grid-template-columns: repeat(5, 1fr); row-gap: 10px; }
}
@container sokoban (max-width: 390px) {
  .msk .msk-head, .msk .msk-tools { gap: 5px; }
  .msk .msk-stars { padding: 5px 7px; font-size: 12px; }
  .msk .msk-title { padding-left: 6px; }
  .msk .msk-stat svg { display: none; }
  .msk .msk-stats, .msk .msk-stat, .msk .msk-tool { gap: 4px; }
  .msk .msk-tool, .msk .msk-title { font-size: 13px; }
  .msk .msk-stat:last-child .msk-value { font-size: 13px; }
  .msk .msk-scene { padding: 15px 10px 9px; gap: 13px; }
}
@container sokoban (max-width: 340px) {
  .msk .msk-logo { display: none; }
  .msk .msk-name { font-size: 17px; }
}
@container sokoban (max-width: 305px) {
  .msk .msk-tool svg, .msk .msk-stars svg { display: none; }
  .msk .msk-stat { flex-direction: column; gap: 0; }
}
@media (max-height: 820px) {
  .msk { gap: 10px; padding-block: 12px; }
  .msk .msk-scene { padding-block: 14px 8px; gap: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .msk button, .msk .msk-piece { transition: none; }
  .msk .msk-status-win { animation: none; }
  .msk button:enabled:hover, .msk button:enabled:active { transform: none; }
}
`;

export function injectSokobanStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-mini-sokoban', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).append(style);
    entry = { style, refs: 0 };
    sheets.set(doc, entry);
  }
  entry.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.refs === 0) {
      entry.style.remove();
      sheets.delete(doc);
    }
  };
}
