const styleRecords = new WeakMap();

export const GOMOKU_STYLE_TEXT = `
.mini-gomoku-zen {
  --mgz-page: #f4efe5;
  --mgz-panel: rgba(255, 252, 245, .86);
  --mgz-panel-strong: #fffaf0;
  --mgz-ink: #2a2824;
  --mgz-muted: #766f63;
  --mgz-border: rgba(67, 57, 43, .18);
  --mgz-accent: #177c69;
  --mgz-accent-soft: rgba(23, 124, 105, .15);
  --mgz-board: #e3b970;
  --mgz-board-edge: #a8763f;
  --mgz-grid: rgba(61, 42, 24, .76);
  --mgz-black: #181817;
  --mgz-black-edge: #050505;
  --mgz-white: #fffaf0;
  --mgz-white-edge: #b9ab95;
  --mgz-win: #c84b3b;
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  color: var(--mgz-ink);
  background: var(--mgz-page);
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.45;
  color-scheme: light dark;
}

.mini-gomoku-zen *,
.mini-gomoku-zen *::before,
.mini-gomoku-zen *::after {
  box-sizing: border-box;
}

.mgz-app {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(220px, 280px);
  gap: 1rem;
  align-items: start;
  width: min(100%, 1080px);
  margin: 0 auto;
  padding: 1rem;
}

.mgz-header {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .8rem;
  padding: .8rem 1rem;
  border: 1px solid var(--mgz-border);
  border-radius: 16px;
  background: var(--mgz-panel);
  box-shadow: 0 8px 28px rgba(55, 43, 28, .07);
}

.mgz-title {
  display: flex;
  align-items: baseline;
  gap: .65rem;
  margin: 0;
  font-size: clamp(1.05rem, 2vw, 1.35rem);
  letter-spacing: .04em;
}

.mgz-subtitle {
  color: var(--mgz-muted);
  font-size: .78rem;
  font-weight: 400;
  letter-spacing: .08em;
}

.mgz-toolbar,
.mgz-field-row,
.mgz-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .5rem;
}

.mgz-review-progress {
  display: block;
  margin-top: .35rem;
  color: var(--mgz-muted);
  font-size: .78rem;
  text-align: right;
}

.mgz-card input[type="range"] {
  display: block;
  width: 100%;
  margin-top: .7rem;
  accent-color: var(--mgz-accent);
}

.mgz-notation summary {
  cursor: pointer;
  color: var(--mgz-muted);
  font-size: .78rem;
  font-weight: 700;
  letter-spacing: .08em;
}

.mgz-notation textarea {
  display: block;
  width: 100%;
  min-height: 4.4rem;
  margin: .7rem 0;
  padding: .5rem;
  resize: vertical;
  border: 1px solid var(--mgz-border);
  border-radius: 8px;
  color: var(--mgz-ink);
  background: var(--mgz-panel-strong);
  font: .82rem ui-monospace, SFMono-Regular, Consolas, monospace;
  line-height: 1.5;
}

.mgz-field {
  display: grid;
  gap: .2rem;
  color: var(--mgz-muted);
  font-size: .72rem;
  letter-spacing: .04em;
}

.mgz-field select,
.mgz-button {
  min-height: 2.2rem;
  border: 1px solid var(--mgz-border);
  border-radius: 9px;
  color: var(--mgz-ink);
  background: var(--mgz-panel-strong);
  font: inherit;
}

.mgz-field select {
  min-width: 6.2rem;
  padding: .3rem 1.6rem .3rem .55rem;
}

.mgz-button {
  padding: .42rem .72rem;
  cursor: pointer;
}

.mgz-button:hover {
  border-color: var(--mgz-accent);
  background: var(--mgz-accent-soft);
}

.mgz-button:focus-visible,
.mgz-field select:focus-visible,
.mgz-board:focus-visible {
  outline: 3px solid rgba(23, 124, 105, .4);
  outline-offset: 3px;
}

.mgz-board-panel {
  min-width: 0;
  display: grid;
  justify-items: center;
  gap: .65rem;
}

.mgz-board-shell {
  width: min(100%, 680px);
  max-width: 100%;
  aspect-ratio: 1;
  padding: clamp(.35rem, 1.7vw, .85rem);
  border: 1px solid var(--mgz-board-edge);
  border-radius: 18px;
  background: var(--mgz-board);
  box-shadow: inset 0 0 0 1px rgba(255, 246, 210, .38), 0 13px 30px rgba(83, 53, 26, .15);
}

.mgz-board {
  display: block;
  width: 100%;
  height: 100%;
  max-width: 100%;
  overflow: visible;
  border-radius: 10px;
  touch-action: manipulation;
  user-select: none;
}

.mgz-board-grid {
  stroke: var(--mgz-grid);
  stroke-width: 1.2;
}

.mgz-board-coordinate {
  fill: var(--mgz-grid);
  font-size: 12px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: middle;
  pointer-events: none;
}

.mgz-star {
  fill: var(--mgz-grid);
  pointer-events: none;
}

.mgz-cell-hit {
  fill: transparent;
  cursor: pointer;
}

.mgz-stone {
  pointer-events: none;
  stroke-width: 1.6;
  transform-box: fill-box;
  transform-origin: center;
  animation: mgz-stone-in .18s ease-out both;
}

.mgz-stone-black {
  fill: var(--mgz-black);
  stroke: var(--mgz-black-edge);
}

.mgz-stone-white {
  fill: var(--mgz-white);
  stroke: var(--mgz-white-edge);
}

.mgz-last-move {
  fill: none;
  stroke: var(--mgz-accent);
  stroke-width: 2.6;
  opacity: .95;
  pointer-events: none;
}

.mgz-win-line {
  fill: none;
  stroke: var(--mgz-win);
  stroke-width: 5;
  stroke-linecap: round;
  opacity: .9;
  pointer-events: none;
}

.mgz-ai-hint {
  fill: var(--mgz-accent-soft);
  stroke: var(--mgz-accent);
  stroke-width: 2.2;
  stroke-dasharray: 5 4;
  opacity: .9;
  pointer-events: none;
}

.mgz-cursor {
  fill: none;
  stroke: var(--mgz-accent);
  stroke-width: 1.7;
  opacity: .48;
  pointer-events: none;
}

.mgz-board-note {
  margin: 0;
  color: var(--mgz-muted);
  font-size: .8rem;
  text-align: center;
}

.mgz-side {
  display: grid;
  gap: .75rem;
  min-width: 0;
}

.mgz-card {
  padding: .85rem;
  border: 1px solid var(--mgz-border);
  border-radius: 14px;
  background: var(--mgz-panel);
  box-shadow: 0 8px 22px rgba(55, 43, 28, .05);
}

.mgz-card-title {
  margin: 0 0 .55rem;
  color: var(--mgz-muted);
  font-size: .75rem;
  font-weight: 700;
  letter-spacing: .1em;
  text-transform: uppercase;
}

.mgz-turn {
  display: flex;
  align-items: center;
  gap: .55rem;
  margin: 0;
  font-weight: 700;
}

.mgz-turn-swatch {
  width: 1rem;
  height: 1rem;
  border: 1px solid var(--mgz-black-edge);
  border-radius: 50%;
  background: var(--mgz-black);
}

.mgz-turn-swatch[data-color="2"] {
  border-color: var(--mgz-white-edge);
  background: var(--mgz-white);
}

.mgz-count,
.mgz-message,
.mgz-records {
  color: var(--mgz-muted);
  font-size: .84rem;
}

.mgz-message {
  min-height: 1.3em;
  margin: .35rem 0 0;
}

.mgz-records {
  display: grid;
  gap: .35rem;
  margin: 0;
}

.mgz-record-line {
  display: flex;
  justify-content: space-between;
  gap: .6rem;
}

.mgz-record-line strong {
  color: var(--mgz-ink);
  font-variant-numeric: tabular-nums;
}

@keyframes mgz-stone-in {
  from { opacity: 0; transform: scale(.74); }
  to { opacity: 1; transform: scale(1); }
}

@media (prefers-color-scheme: dark) {
  .mini-gomoku-zen:not(.mgz-theme-light) {
    --mgz-page: #17191a;
    --mgz-panel: rgba(32, 36, 37, .94);
    --mgz-panel-strong: #252a2b;
    --mgz-ink: #f1eee5;
    --mgz-muted: #b8b6ac;
    --mgz-border: rgba(239, 233, 216, .18);
    --mgz-accent: #61d0b7;
    --mgz-accent-soft: rgba(97, 208, 183, .16);
    --mgz-board: #9b7045;
    --mgz-board-edge: #d5a975;
    --mgz-grid: rgba(30, 22, 16, .82);
    --mgz-black: #070808;
    --mgz-black-edge: #000;
    --mgz-white: #f7f4e9;
    --mgz-white-edge: #a9a696;
    --mgz-win: #ff7d70;
  }
}

.mini-gomoku-zen.mgz-theme-dark {
  --mgz-page: #17191a;
  --mgz-panel: rgba(32, 36, 37, .94);
  --mgz-panel-strong: #252a2b;
  --mgz-ink: #f1eee5;
  --mgz-muted: #b8b6ac;
  --mgz-border: rgba(239, 233, 216, .18);
  --mgz-accent: #61d0b7;
  --mgz-accent-soft: rgba(97, 208, 183, .16);
  --mgz-board: #9b7045;
  --mgz-board-edge: #d5a975;
  --mgz-grid: rgba(30, 22, 16, .82);
  --mgz-black: #070808;
  --mgz-black-edge: #000;
  --mgz-white: #f7f4e9;
  --mgz-white-edge: #a9a696;
  --mgz-win: #ff7d70;
}

@media (max-width: 760px) {
  .mgz-app {
    grid-template-columns: minmax(0, 1fr);
    padding: .65rem;
  }

  .mgz-header,
  .mgz-side {
    grid-column: 1;
  }

  .mgz-toolbar {
    width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mini-gomoku-zen *,
  .mini-gomoku-zen *::before,
  .mini-gomoku-zen *::after {
    animation-duration: .001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .001ms !important;
  }
}
`;

function appendToDocument(doc, node) {
  const parent = doc.head || doc.documentElement || doc.body;
  if (!parent || typeof parent.appendChild !== 'function') return false;
  parent.appendChild(node);
  return true;
}

/**
 * Install the stylesheet once per document. Each caller receives an
 * idempotent release function; the style node is removed after the last
 * caller releases it.
 */
export function injectGomokuStyles(doc = globalThis.document) {
  if (!doc || typeof doc.createElement !== 'function') return () => {};
  let record = styleRecords.get(doc);
  if (!record) {
    const node = doc.createElement('style');
    node.setAttribute?.('data-mini-gomoku-zen', 'true');
    node.textContent = GOMOKU_STYLE_TEXT;
    appendToDocument(doc, node);
    record = { node, count: 0 };
    styleRecords.set(doc, record);
  }
  record.count += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    record.count -= 1;
    if (record.count <= 0) {
      if (record.node.parentNode && typeof record.node.parentNode.removeChild === 'function') {
        record.node.parentNode.removeChild(record.node);
      } else if (typeof record.node.remove === 'function') {
        record.node.remove();
      }
      styleRecords.delete(doc);
    }
  };
}

