const sheets = new WeakMap()

const dark = `
  color-scheme: dark;
  --sl-paper: #181d1e;
  --sl-cell: #1d2325;
  --sl-ink: #e9f1ef;
  --sl-muted: #a1b3b1;
  --sl-edge: #344042;
  --sl-rule: #394547;
  --sl-block: #839895;
  --sl-wash: #242e30;
  --sl-peer: #243739;
  --sl-match: #285249;
  --sl-mint: #213e39;
  --sl-jade: #71e1bf;
  --sl-focus: #157b67;
  --sl-danger: #ffad9d;
  --sl-blush: #502f30;
  --sl-shadow: 0 8px 32px #0002;
`

const css = `
.sudoku-lite {
  color-scheme: light;
  --sl-paper: #ffffff;
  --sl-cell: #ffffff;
  --sl-ink: #1a3432;
  --sl-muted: #5b716f;
  --sl-edge: #dce7e3;
  --sl-rule: #d5e2de;
  --sl-block: #66847e;
  --sl-wash: #f0f5f3;
  --sl-peer: #edf7f3;
  --sl-match: #c7efdf;
  --sl-mint: #e3f5ed;
  --sl-jade: #08745c;
  --sl-focus: #087760;
  --sl-danger: #b6362b;
  --sl-blush: #ffe8e3;
  --sl-shadow: 0 8px 32px #1348350a;
  width: 100%;
  max-width: 520px;
  max-width: clamp(380px, 100dvh - 278px, 520px);
  margin-inline: auto;
  container-type: inline-size;
  font: 14px/1.4 system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  color: var(--sl-ink);
  background: var(--sl-paper);
  border: 1px solid var(--sl-edge);
  border-radius: 20px;
  box-shadow: var(--sl-shadow);
}
@media (prefers-color-scheme: dark) {
  .sudoku-lite:not(:is(.light, [data-theme="light"], [data-theme^="jade"], [data-theme="emerald"], [data-color-scheme="light"]) *) {
    ${dark}
  }
}
:is(.dark, .theme-dark, [data-theme="dark"], [data-theme^="obsidian"], [data-color-scheme="dark"]) .sudoku-lite {
  ${dark}
}
.sudoku-lite, .sudoku-lite * { box-sizing: border-box; }
.sudoku-lite .sl-panel {
  display: flex;
  flex-direction: column;
  gap: clamp(10px, 3cqi, 16px);
  padding: clamp(10px, 4cqi, 21px);
}
.sudoku-lite button {
  appearance: none;
  min-width: 0;
  min-height: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 550;
  line-height: 1;
  cursor: pointer;
  touch-action: manipulation;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: transform 120ms ease, opacity 120ms ease;
}
.sudoku-lite button:focus-visible { outline: 2px solid var(--sl-jade); outline-offset: 2px; }
.sudoku-lite button:disabled { opacity: .42; cursor: default; }
.sudoku-lite button:not(.sl-cell):enabled:active { transform: scale(.96); }
.sudoku-lite svg { width: 18px; height: 18px; flex: none; }
.sudoku-lite :is(.sl-row, .sl-brand, .sl-clock, .sl-message, .sl-score) {
  display: flex;
  align-items: center;
  gap: 7px;
}
.sudoku-lite .sl-row { justify-content: space-between; gap: 12px; }
.sudoku-lite .sl-brand { gap: 10px; font-size: 21px; font-weight: 700; letter-spacing: .06em; }
.sudoku-lite .sl-logo {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 11px;
  background: linear-gradient(145deg, #17a882, #066c57);
  color: white;
}
.sudoku-lite .sl-logo svg { width: 27px; height: 27px; }
.sudoku-lite .sl-caption { color: var(--sl-muted); font: 600 10px/1.3 system-ui, sans-serif; letter-spacing: .14em; }
.sudoku-lite .sl-clock { font-size: 19px; font-weight: 600; letter-spacing: .035em; }
.sudoku-lite .sl-clock svg { color: var(--sl-jade); width: 20px; height: 20px; }
.sudoku-lite .sl-levels {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  flex: 1;
  padding: 4px;
  height: 40px;
  border-radius: 11px;
  color: var(--sl-muted);
  background: var(--sl-wash);
}
.sudoku-lite .sl-levels button[aria-pressed="true"] {
  color: var(--sl-jade);
  background: var(--sl-paper);
  border-radius: 8px;
  box-shadow: 0 1px 4px #0c3a301a;
  font-weight: 650;
}
.sudoku-lite .sl-toolbar { gap: 8px; }
.sudoku-lite :is(.sl-next, .sl-restart) {
  height: 40px;
  padding-inline: clamp(6px, 2.5cqi, 13px);
  border: 1px solid var(--sl-edge);
  white-space: nowrap;
}
.sudoku-lite .sl-restart { color: var(--sl-muted); }
.sudoku-lite .sl-next svg { color: var(--sl-jade); }
.sudoku-lite .sl-board {
  display: grid;
  grid-template: repeat(9, minmax(0, 1fr)) / repeat(9, minmax(0, 1fr));
  width: 100%;
  aspect-ratio: 1;
  border: 2px solid var(--sl-block);
  border-radius: 10px;
  overflow: hidden;
  background: var(--sl-cell);
}
.sudoku-lite .sl-cell {
  position: relative;
  border-radius: 0;
  font-size: clamp(15px, 5.1cqi, 28px);
  font-weight: 500;
  color: var(--sl-jade);
}
.sudoku-lite .sl-cell:not(:nth-child(9n)) { border-right: 1px solid var(--sl-rule); }
.sudoku-lite .sl-cell:nth-child(-n+72) { border-bottom: 1px solid var(--sl-rule); }
.sudoku-lite .sl-cell:nth-child(3n):not(:nth-child(9n)) { border-right: 2px solid var(--sl-block); }
.sudoku-lite .sl-cell:is(:nth-child(n+19):nth-child(-n+27), :nth-child(n+46):nth-child(-n+54)) {
  border-bottom: 2px solid var(--sl-block);
}
.sudoku-lite .sl-cell.is-fixed { color: var(--sl-ink); font-weight: 650; }
.sudoku-lite .sl-cell.is-peer { background: var(--sl-peer); }
.sudoku-lite .sl-cell.is-match { background: var(--sl-match); }
.sudoku-lite .sl-cell.is-conflict { background: var(--sl-blush); color: var(--sl-danger); }
.sudoku-lite .sl-cell.is-selected { background: var(--sl-focus); color: white; }
.sudoku-lite .sl-cell.is-selected.is-conflict { background: #b6362b; }
.sudoku-lite .sl-cell:focus-visible { outline: 2px solid currentColor; outline-offset: -4px; }
.sudoku-lite .sl-notes {
  position: absolute;
  inset: 1px;
  display: grid;
  grid-template: repeat(3, 1fr) / repeat(3, 1fr);
  place-items: center;
  color: var(--sl-muted);
  font-size: clamp(7px, 2.3cqi, 12px);
  font-weight: 550;
}
.sudoku-lite .is-selected .sl-notes { color: white; }
.sudoku-lite .sl-info {
  min-height: 38px;
  color: var(--sl-muted);
  font-size: 12px;
  margin-block: 2px;
  padding: 0 2px;
}
.sudoku-lite .sl-info svg { width: 16px; height: 16px; }
.sudoku-lite .sl-message svg { color: var(--sl-jade); }
.sudoku-lite .sl-info.is-error :is(.sl-message, .sl-message svg) { color: var(--sl-danger); }
.sudoku-lite .sl-info.is-solved {
  padding-inline: 10px;
  margin-block: 6px;
  min-height: 30px;
  background: var(--sl-mint);
  color: var(--sl-jade);
  font-weight: 600;
  border-radius: 8px;
  animation: sl-celebrate 360ms ease-out;
}
@keyframes sl-celebrate {
  from { transform: translateY(4px); opacity: 0; }
  to { transform: translateY(0); opacity: 1; }
}
.sudoku-lite .sl-digits, .sudoku-lite .sl-tools {
  display: grid;
  grid-template-columns: repeat(9, minmax(0, 1fr));
  gap: clamp(3px, 1.2cqi, 7px);
}
.sudoku-lite .sl-digits button {
  position: relative;
  height: clamp(38px, 10cqi, 50px);
  padding-top: 4px;
  font-size: clamp(18px, 4.8cqi, 25px);
  color: var(--sl-jade);
  background: var(--sl-mint);
}
.sudoku-lite .sl-count {
  position: absolute;
  top: 3px;
  right: 4px;
  font-size: clamp(9px, 2.2cqi, 11px);
  font-weight: 600;
}
.sudoku-lite .sl-digits button.is-exhausted { color: var(--sl-muted); background: var(--sl-wash); }
.sudoku-lite .sl-tools { grid-template-columns: repeat(4, minmax(0, 1fr)) minmax(0, 1.4fr); }
.sudoku-lite .sl-tools button { height: 40px; background: var(--sl-wash); }
.sudoku-lite .sl-tools button[aria-pressed="true"] { background: var(--sl-focus); color: white; }
@media (hover: hover) {
  .sudoku-lite :is(.sl-tools, .sl-digits) button:enabled:hover, .sudoku-lite :is(.sl-next, .sl-restart):hover {
    box-shadow: inset 0 0 0 1px var(--sl-jade);
  }
  .sudoku-lite .sl-cell:not(.is-selected):hover { box-shadow: inset 0 0 0 2px var(--sl-jade); }
}
@container (max-width: 395px) {
  .sudoku-lite .sl-tools button { flex-direction: column; gap: 3px; height: 48px; font-size: 12px; }
  .sudoku-lite .sl-count { top: 2px; right: 3px; }
}
@container (max-width: 365px) {
  .sudoku-lite .sl-caption { display: none; }
  .sudoku-lite .sl-next svg { display: none; }
  .sudoku-lite .sl-row { gap: 6px; }
  .sudoku-lite button { gap: 3px; font-size: 13px; }
  .sudoku-lite .sl-digits button { border-radius: 6px; }
}
@container (max-width: 300px) {
  .sudoku-lite .sl-toolbar { flex-wrap: wrap; }
  .sudoku-lite .sl-levels { flex-basis: 100%; }
  .sudoku-lite :is(.sl-next, .sl-restart) { flex: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .sudoku-lite button { transition: none; }
  .sudoku-lite button:not(.sl-cell):enabled:active { transform: none; }
  .sudoku-lite .sl-info.is-solved { animation: none; }
}
`

export function injectSudokuStyles(doc) {
  let sheet = sheets.get(doc)
  if (!sheet) {
    const style = doc.createElement('style')
    style.setAttribute('data-sudoku-lite', '')
    style.textContent = css
    doc.head.appendChild(style)
    sheet = { style, count: 0 }
    sheets.set(doc, sheet)
  }
  sheet.count++
  let released = false
  return () => {
    if (released) return
    released = true
    if (--sheet.count === 0) {
      sheet.style.remove()
      sheets.delete(doc)
    }
  }
}
