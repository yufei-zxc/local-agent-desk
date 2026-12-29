const installed = new WeakMap();

const css = `
.mini-minesweeper {
  color-scheme: light;
  container: mini-minesweeper / inline-size;
  width: 100%;
  max-width: 456px;
  margin: auto;
  font: 14px/1.4 "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  --mm-panel: light-dark(#ffffff, #17191e);
  --mm-ink: light-dark(#1a3338, #edf6f6);
  --mm-muted: light-dark(#586e77, #adbac5);
  --mm-line: light-dark(#dce7e7, #30343c);
  --mm-soft: light-dark(#f0f5f5, #22262e);
  --mm-accent: light-dark(#087669, #70dfc9);
  --mm-mint: light-dark(#dcf6ee, #193f39);
  --mm-coral: light-dark(#c7444c, #ff9795);
  --mm-key-top: light-dark(#92e1cd, #377b77);
  --mm-key-base: light-dark(#72d1ba, #28625f);
  --mm-key-edge: light-dark(#48b09d, #174642);
  color: var(--mm-ink);
}
@media (prefers-color-scheme: dark) { .mini-minesweeper { color-scheme: dark; } }
:is([data-theme="light"], .light) .mini-minesweeper { color-scheme: light; }
:is([data-theme="dark"], [data-theme="obsidian"], [data-theme="obsidian-black"], .dark) .mini-minesweeper { color-scheme: dark; }

.mini-minesweeper *, .mini-minesweeper *::before { box-sizing: border-box; }
.mini-minesweeper button {
  display: inline-flex; align-items: center; justify-content: center;
  padding: 0; margin: 0; border: 0; min-width: 0; min-height: 0;
  appearance: none; background: none; color: inherit; font: inherit;
  cursor: pointer; touch-action: manipulation; user-select: none;
  transition: transform 120ms ease;
}
.mini-minesweeper button:focus-visible { outline: 3px solid light-dark(#2264cb, #96bbff); outline-offset: 1px; z-index: 1; }
.mini-minesweeper button:active { transform: scale(.95); }
.mini-minesweeper svg { display: block; width: 1em; height: 1em; flex: none; pointer-events: none; }
.mini-minesweeper .mm-panel {
  background: var(--mm-panel); border: 1px solid var(--mm-line);
  border-radius: 22px; padding: clamp(10px, 4.4cqi, 20px);
  box-shadow: 0 8px 32px #103d4910, 0 2px 5px #103d4906;
}
.mini-minesweeper .mm-header, .mini-minesweeper .mm-title,
.mini-minesweeper .mm-stat span, .mini-minesweeper .mm-note {
  display: flex; align-items: center;
}
.mini-minesweeper .mm-header { justify-content: space-between; gap: 6px; }
.mini-minesweeper .mm-title {
  margin: 0; gap: 9px; color: inherit; font-size: clamp(17px, 5cqi, 22px);
  font-weight: 750; letter-spacing: .035em;
}
.mini-minesweeper .mm-logo {
  display: grid; place-items: center; width: 1.72em; height: 1.72em;
  border-radius: 32%; background: var(--mm-mint); color: var(--mm-accent);
}
.mini-minesweeper .mm-logo svg { width: 70%; height: 70%; transform: rotate(-12deg); }
.mini-minesweeper .mm-mode { gap: 6px; font-size: 13px; font-weight: 550; min-height: 34px; border-radius: 8px; }
.mini-minesweeper .mm-mode svg { color: var(--mm-coral); font-size: 17px; }
.mini-minesweeper .mm-switch {
  width: 34px; height: 20px; margin-left: 2px; padding: 3px; border-radius: 12px;
  background: light-dark(#bdcacc, #59636e);
}
.mini-minesweeper .mm-switch::before {
  content: ''; display: block; width: 14px; height: 14px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 3px #152d3830; transition: transform 150ms ease;
}
.mini-minesweeper .mm-mode[aria-checked="true"] .mm-switch { background: #119a81; }
.mini-minesweeper .mm-mode[aria-checked="true"] .mm-switch::before { transform: translateX(14px); }
.mini-minesweeper .mm-choices {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2cqi; margin-top: 4cqi;
}
.mini-minesweeper .mm-levels {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;
  padding: 4px; border-radius: 13px; background: var(--mm-soft);
}
.mini-minesweeper .mm-levels button {
  gap: 6px; height: 34px; border-radius: 10px; color: var(--mm-muted); font-weight: 600;
}
.mini-minesweeper .mm-levels button[aria-pressed="true"] {
  color: var(--mm-accent); background: var(--mm-panel); box-shadow: 0 1px 4px #102c3826;
}
.mini-minesweeper .mm-size { font-size: 12px; font-weight: 500; }
.mini-minesweeper .mm-daily {
  gap: 5px; padding: 0 2.4cqi; border-radius: 13px; background: var(--mm-mint);
  color: var(--mm-accent); font-size: 13px; font-weight: 600;
}
.mini-minesweeper .mm-daily svg { font-size: 17px; }
.mini-minesweeper .mm-daily[aria-pressed="true"], .mini-minesweeper .mm-cell[data-face="start"] {
  background: var(--mm-accent); color: var(--mm-panel); box-shadow: none;
}
.mini-minesweeper .mm-status {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)) auto; align-items: center;
  margin: clamp(12px, 4cqi, 18px) 0; text-align: center;
}
.mini-minesweeper .mm-stat + .mm-stat { border-left: 1px solid var(--mm-line); }
.mini-minesweeper .mm-stat span { justify-content: center; gap: 5px; color: var(--mm-muted); font-size: 12px; }
.mini-minesweeper .mm-stat svg { font-size: 16px; }
.mini-minesweeper .mm-stat:nth-child(1) svg { color: var(--mm-coral); }
.mini-minesweeper .mm-stat:nth-child(2) svg { color: light-dark(#3673ce, #80b6ff); }
.mini-minesweeper .mm-stat:nth-child(3) svg { color: light-dark(#bf7c13, #f9bf59); }
.mini-minesweeper .mm-stat:nth-child(4) svg { color: var(--mm-accent); }
.mini-minesweeper .mm-stat:nth-child(4) span { overflow-wrap: anywhere; }
.mini-minesweeper .mm-stat b {
  display: block; margin-top: 3px; font-size: clamp(16px, 5cqi, 23px); line-height: 1.2;
}
.mini-minesweeper .mm-reset {
  margin: 0 1cqi 0 3cqi; width: 40px; height: 40px; border-radius: 12px;
  background: var(--mm-soft); color: var(--mm-accent); font-size: 21px;
}
.mini-minesweeper .mm-board {
  display: grid; grid-template-columns: repeat(var(--mm-cols), minmax(0, 1fr));
  padding: 2cqi; gap: clamp(3px, 1cqi, 5px); border-radius: 4cqi;
  background: light-dark(#dceeea, #101316); box-shadow: inset 0 1px 3px #132c3814;
  user-select: none;
}
.mini-minesweeper .mm-cell {
  width: 100%; aspect-ratio: 1; border-radius: calc(15cqi / var(--mm-cols));
  font: 750 clamp(12px, calc(42cqi / var(--mm-cols)), 30px)/1 system-ui, sans-serif;
  background: linear-gradient(var(--mm-key-top), var(--mm-key-base));
  box-shadow: inset 0 1px 0 #ffffff44, inset 0 -3px 0 var(--mm-key-edge), 0 1px 1px #133a3c16;
  -webkit-tap-highlight-color: transparent;
}
.mini-minesweeper .mm-cell[data-face="flag"] {
  color: var(--mm-coral); background: light-dark(#fffcf5, #42353b);
  --mm-key-edge: light-dark(#e1d6ca, #33262c);
}
.mini-minesweeper .mm-cell[data-face="blank"],
.mini-minesweeper .mm-cell[data-face="number"],
.mini-minesweeper .mm-cell[data-face="mine"] {
  background: light-dark(#f5fbfa, #22282e); box-shadow: none;
}
.mini-minesweeper .mm-cell[data-face="blank"] { opacity: .52; cursor: default; }
.mini-minesweeper .mm-cell[data-face="exploded"], .mini-minesweeper .mm-cell[data-face="wrong"] {
  color: var(--mm-coral); background: light-dark(#ffdfda, #502f38); box-shadow: none;
}
.mini-minesweeper .mm-cell[data-number="1"] { color: light-dark(#2767be, #89baff); }
.mini-minesweeper .mm-cell[data-number="2"] { color: light-dark(#087557, #6edab1); }
.mini-minesweeper .mm-cell[data-number="3"] { color: light-dark(#c03f53, #ff8d9d); }
.mini-minesweeper .mm-cell[data-number="4"] { color: light-dark(#7650b4, #c6a5ff); }
.mini-minesweeper .mm-cell[data-number="5"] { color: light-dark(#a55014, #ffad77); }
.mini-minesweeper .mm-cell[data-number="6"] { color: light-dark(#0c7387, #71d7e8); }
.mini-minesweeper .mm-cell[data-number="7"] { color: light-dark(#963f88, #ef9fde); }
.mini-minesweeper .mm-cell[data-number="8"] { color: light-dark(#47596c, #c0cddd); }
.mini-minesweeper .mm-board[aria-disabled="true"] .mm-cell { cursor: default; transform: none; }
.mini-minesweeper .mm-note {
  justify-content: center; gap: 6px; min-height: 34px; margin: 2.6cqi 0 -1cqi;
  color: var(--mm-muted); font-size: clamp(12px, 3cqi, 13px); text-align: center; border-radius: 10px;
}
.mini-minesweeper .mm-note svg { font-size: 16px; }
.mini-minesweeper .mm-note[data-kind="won"] { color: var(--mm-accent); background: var(--mm-mint); }
.mini-minesweeper .mm-note[data-kind="lost"] { color: var(--mm-coral); background: light-dark(#fff0ee, #38242c); }
.mini-minesweeper .mm-shortcuts {
  display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 3cqi;
  margin-top: 2cqi; color: var(--mm-muted); font-size: 11px;
}
.mini-minesweeper .mm-shortcuts kbd {
  display: inline-block; margin-right: 4px; padding: 1px 5px; border-radius: 5px;
  font: inherit; background: var(--mm-soft); box-shadow: 0 1px 0 var(--mm-line);
}
@container mini-minesweeper (max-width: 385px) {
  .mini-minesweeper .mm-size, .mini-minesweeper .mm-stat svg { display: none; }
}
@container mini-minesweeper (max-width: 340px) {
  .mini-minesweeper .mm-mode, .mini-minesweeper .mm-levels button, .mini-minesweeper .mm-daily { gap: 3px; font-size: 12px; }
  .mini-minesweeper .mm-stat span { font-size: 11px; }
  .mini-minesweeper .mm-reset { width: 32px; height: 32px; margin-left: 1cqi; }
}
@container mini-minesweeper (max-width: 270px) {
  .mini-minesweeper .mm-daily svg, .mini-minesweeper .mm-mode svg { display: none; }
  .mini-minesweeper .mm-stat b { font-size: 14px; }
}
@media (hover: hover) {
  .mini-minesweeper .mm-board[aria-disabled="false"] .mm-cell[data-face="covered"]:hover { transform: translateY(-2px); }
  .mini-minesweeper .mm-reset:hover { background: var(--mm-mint); }
  .mini-minesweeper .mm-levels button:hover { color: var(--mm-accent); }
}
@keyframes mm-reveal { from { transform: scale(.85); opacity: .35; } }
.mini-minesweeper .mm-cell:not([data-face="covered"]),
.mini-minesweeper .mm-note[data-kind="won"], .mini-minesweeper .mm-note[data-kind="lost"] {
  animation: mm-reveal 140ms ease-out;
}
@media (prefers-reduced-motion: reduce) {
  .mini-minesweeper *, .mini-minesweeper *::before {
    animation: none !important; transition: none !important;
  }
  .mini-minesweeper button { transform: none !important; }
}
`;

export function injectMinesStyles(doc) {
  let entry = installed.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.textContent = css;
    doc.head.appendChild(style);
    entry = { style, count: 0 };
    installed.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.style.remove();
      installed.delete(doc);
    }
  };
}
