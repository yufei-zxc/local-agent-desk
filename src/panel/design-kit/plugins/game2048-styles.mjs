const sheets = new WeakMap();

// Light background / ink, obsidian background / ink.
const tiles = {
  2:    ['#fdfcff', '#544e78', '#383748', '#eeeaff'],
  4:    ['#c7f0e5', '#21655e', '#254e4b', '#a9f2dd'],
  8:    ['#ffe0ad', '#89511d', '#60452e', '#ffda9c'],
  16:   ['#ffbe98', '#7d351f', '#793f34', '#ffc1a4'],
  32:   ['#f59896', '#652337', '#81364f', '#ffd2d9'],
  64:   ['#bf496d', '#fff9fb', '#b54971', '#fff4f7'],
  128:  ['#aa80da', '#311747', '#714999', '#f5e8ff'],
  256:  ['#7757ce', '#ffffff', '#7859cd', '#ffffff'],
  512:  ['#4c68c5', '#ffffff', '#4669c1', '#ffffff'],
  1024: ['#247e8a', '#ffffff', '#217b85', '#f2ffff'],
  2048: ['#ffd262', '#663800', '#f4bd57', '#4a2700'],
};

function tilePalette(offset) {
  return Object.entries(tiles).map(([value, colors]) => `
    .m2048-tile[data-value="${value}"] {
      background: ${colors[offset]}; color: ${colors[offset + 1]};
    }`).join('');
}

const dark = `
  color-scheme: dark;
  --g-paper: #17171d; --g-ink: #f0eff9; --g-muted: #aaa9bf;
  --g-line: #34343f; --g-key: #25252f; --g-hover: #343440;
  --g-well: #0c0d12; --g-empty: #22232c; --g-gold: #ffc565;
  --g-accent: #b3a2ff; --g-shade: rgb(19 19 26 / 91%);
  ${tilePalette(2)}
`;

const css = `
.m2048 {
  color-scheme: light;
  --g-paper: #fefeff; --g-ink: #25263d; --g-muted: #686b83;
  --g-line: #e5e6f0; --g-key: #f6f6fb; --g-hover: #ededf8;
  --g-well: #d7daea; --g-empty: #e6e8f3; --g-gold: #ba7512;
  --g-accent: #6750cb; --g-shade: rgb(252 252 255 / 91%);
  container-type: inline-size;
  width: 100%; max-width: 424px; margin-inline: auto;
  padding: clamp(12px, 4%, 20px);
  border: 1px solid var(--g-line); border-radius: 24px;
  background: var(--g-paper); color: var(--g-ink);
  box-shadow: 0 8px 30px rgb(27 24 69 / 6%);
  font: 500 14px/1.4 system-ui, -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  user-select: none; -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
}
.m2048, .m2048 * { box-sizing: border-box; }
.m2048 [hidden] { display: none; }
.m2048:focus { outline: none; }
.m2048:focus-visible, .m2048 button:focus-visible {
  outline: 2px solid var(--g-accent); outline-offset: 2px;
}
.m2048-head, .m2048-title, .m2048-caption, .m2048-actions, .m2048-pad, .m2048-btn {
  display: flex; align-items: center; justify-content: center; gap: 8px;
}
.m2048-title {
  margin-right: auto; letter-spacing: -0.045em;
  font-size: clamp(22px, 7.5cqi, 29px); line-height: 1; font-weight: 800;
}
.m2048-mark { width: 1em; height: 1em; }
.m2048-icon { width: 16px; height: 16px; flex: none; }
.m2048 .m2048-btn {
  appearance: none; border: 1px solid var(--g-line); border-radius: 10px;
  background: var(--g-key); color: var(--g-ink);
  padding: 0 12px; height: 35px; margin: 0; gap: 5px;
  font: inherit; font-size: 13px; font-weight: 600; white-space: nowrap;
  cursor: pointer; touch-action: manipulation;
  transition: transform 100ms, opacity 100ms;
}
.m2048 .m2048-btn:hover:enabled { background: var(--g-hover); }
.m2048-head .m2048-btn { padding-inline: 9px; }
.m2048 .m2048-btn[aria-pressed="true"] {
  border-color: var(--g-accent); color: var(--g-accent); background: var(--g-hover);
}
.m2048 .m2048-primary { background: #6951cf; border-color: transparent; color: white; }
.m2048 .m2048-primary:hover:enabled { background: #5842b7; }
.m2048 .m2048-btn:active:enabled { transform: translateY(1px) scale(.96); }
.m2048 .m2048-btn:disabled { opacity: .45; cursor: default; }
.m2048-stats { display: grid; grid-template-columns: repeat(4, 1fr); margin: 5cqi 0 4.5cqi; }
.m2048-stat { min-width: 0; text-align: center; position: relative; }
.m2048-stat + .m2048-stat::before {
  content: ''; position: absolute; top: 12%; bottom: 12%; left: 0;
  border-left: 1px solid var(--g-line);
}
.m2048-caption { gap: 4px; color: var(--g-muted); font-size: 12px; }
.m2048-caption .m2048-icon { width: 14px; height: 14px; }
.m2048-stat:first-child .m2048-icon, .m2048-stat:first-child strong { color: var(--g-accent); }
.m2048-stat:nth-child(2) .m2048-icon { color: var(--g-gold); }
.m2048-stat strong {
  display: block; margin-top: 4px; line-height: 1.1; font-weight: 750;
  font-size: min(25px, 7.5cqi, calc(36cqi / var(--digits))); letter-spacing: -.025em;
}
.m2048-play { position: relative; }
.m2048-board {
  --gap: 2.35cqi;
  display: grid; grid-template: repeat(4, 1fr) / repeat(4, 1fr);
  width: 100%; aspect-ratio: 1; padding: var(--gap); gap: var(--gap);
  background: var(--g-well); border-radius: 5cqi;
  touch-action: none; cursor: grab;
}
.m2048-board:active { cursor: grabbing; }
.m2048-cell { position: relative; border-radius: 3cqi; background: var(--g-empty); }
.m2048-tile {
  position: absolute; inset: 0; display: grid; place-items: center;
  border-radius: inherit; background: #54408e; color: white;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 12%), 0 2px 3px rgb(36 26 85 / 7%);
  font-size: min(10.8cqi, calc(30cqi / var(--digits)));
  font-weight: 750; line-height: 1; letter-spacing: -.045em;
}
${tilePalette(0)}
@media (prefers-color-scheme: dark) {
  .m2048:not(:where([data-theme="light"], .light) *) { ${dark} }
}
:where(.dark, [data-theme="dark"], [data-theme="obsidian"], [data-theme="obsidian-black"]) .m2048 {
  ${dark}
}
.m2048-overlay {
  position: absolute; inset: 0; z-index: 3; border-radius: 5cqi;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 2cqi; background: var(--g-shade); animation: g2048-in 170ms ease-out;
}
.m2048-overlay > .m2048-icon { width: 12cqi; height: 12cqi; color: var(--g-gold); }
.m2048-message { font-size: 8cqi; letter-spacing: -.03em; }
.m2048-detail, .m2048-help { color: var(--g-muted); }
.m2048-actions { margin-top: 3cqi; }
.m2048-pad { gap: 2.4cqi; margin-top: 3cqi; }
.m2048-pad .m2048-btn {
  width: min(19cqi, 58px); height: clamp(35px, 11cqi, 41px); padding: 0;
  box-shadow: 0 2px 0 var(--g-line);
}
.m2048-pad .m2048-icon { width: 21px; height: 21px; }
.m2048-help { text-align: center; font-size: 12px; margin-top: 3.5cqi; }
@container (max-width: 355px) {
  .m2048-head .m2048-icon { display: none; }
}
@container (max-width: 285px) {
  .m2048-caption .m2048-icon { display: none; }
  .m2048 .m2048-btn { padding-inline: 8px; }
  .m2048-title, .m2048-head { gap: 5px; }
  .m2048-help { font-size: 11px; }
}
@container (max-width: 255px) {
  .m2048-mark { display: none; }
  .m2048-caption { font-size: 11px; }
  .m2048 .m2048-btn { padding-inline: 5px; font-size: 12px; }
}
@container (max-width: 200px) {
  .m2048-head { display: grid; grid-template-columns: 1fr 1fr; }
  .m2048-stats { grid-template-columns: 1fr 1fr; row-gap: 8px; }
  .m2048-stat:nth-child(3)::before { display: none; }
}
@media (max-height: 640px) {
  .m2048 { max-width: clamp(248px, 100dvh - 185px, 424px); padding: 10px 12px; }
  .m2048-stats { margin: 10px 0; }
  .m2048-pad { margin-top: 10px; }
  .m2048-help { margin-top: 8px; }
}
@keyframes g2048-slide {
  from {
    opacity: 1;
    transform: translate(calc((100% + var(--gap)) * var(--dx)), calc((100% + var(--gap)) * var(--dy)));
  }
  to { opacity: 1; transform: translate(0, 0); }
}
@keyframes g2048-in {
  from { opacity: 0; transform: scale(.85); }
  to { opacity: 1; transform: scale(1); }
}
@keyframes g2048-merge {
  0% { opacity: 0; transform: scale(.94); }
  35% { opacity: 1; transform: scale(1.1); }
  100% { opacity: 1; transform: scale(1); }
}
.m2048-slide { z-index: 1; animation: g2048-slide 110ms ease-out; }
.m2048-ghost { opacity: 0; }
.m2048-merged { animation: g2048-merge 150ms 95ms backwards; }
.m2048-spawn { animation: g2048-in 125ms 90ms backwards; }
@media (prefers-reduced-motion: reduce) {
  .m2048 * { animation: none !important; transition: none !important; }
  .m2048 .m2048-btn:active:enabled { transform: none; }
}
`;

export function injectGame2048Styles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.textContent = css;
    doc.head.append(style);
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
