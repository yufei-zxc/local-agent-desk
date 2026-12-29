const sheets = new WeakMap();

const jade = `
  color-scheme: light;
  --ms-paper: #ffffff;
  --ms-ink: #142f29;
  --ms-muted: #566f68;
  --ms-line: #d9e6df;
  --ms-tint: #f1f7f4;
  --ms-key: #f8fbf9;
  --ms-edge: #d4e2db;
  --ms-green: #007956;
  --ms-on-green: #fff;
  --ms-gold: #b87a13;
  --ms-shadow: 0 24px 60px #1c523819, 0 5px 14px #1c52380a;
`;

const obsidian = `
  color-scheme: dark;
  --ms-paper: #171e1d;
  --ms-ink: #edf8f3;
  --ms-muted: #a5bcb4;
  --ms-line: #34443f;
  --ms-tint: #202c29;
  --ms-key: #26332f;
  --ms-edge: #0d1513;
  --ms-green: #67e9b0;
  --ms-on-green: #092c21;
  --ms-gold: #ffc96c;
  --ms-shadow: 0 24px 64px #0004;
`;

const css = `
.mini-snake { ${jade} }
@media (prefers-color-scheme: dark) { .mini-snake { ${obsidian} } }
:where([data-theme="dark"], [data-theme="obsidian"], .dark) .mini-snake { ${obsidian} }
:where([data-theme="light"], [data-theme="jade"]) .mini-snake { ${jade} }

.mini-snake, .mini-snake * { box-sizing: border-box; }
.mini-snake [hidden] { display: none !important; }
.mini-snake {
  container: mini-snake / inline-size;
  width: min(100%, 516px);
  margin: auto;
  padding: clamp(12px, 4%, 22px);
  background: var(--ms-paper);
  color: var(--ms-ink);
  border: 1px solid var(--ms-line);
  border-radius: 26px;
  box-shadow: var(--ms-shadow);
  font: 14px/1.4 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  text-align: left;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}
.mini-snake:focus { outline: none; }
.mini-snake:focus-visible, .mini-snake :focus-visible {
  outline: 3px solid var(--ms-green);
  outline-offset: 3px;
}
.mini-snake :is(button, select) {
  color: inherit;
  font: inherit;
  font-weight: 650;
  margin: 0;
  cursor: pointer;
  touch-action: manipulation;
}
.mini-snake button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 38px;
  padding: 0 13px;
  border-radius: 11px;
  border: 1px solid var(--ms-line);
  background: var(--ms-paper);
  transition: transform 120ms ease, opacity 120ms ease;
  white-space: nowrap;
}
.mini-snake .ms-primary { background: var(--ms-green); color: var(--ms-on-green); border-color: transparent; }
.mini-snake svg { display: block; width: 18px; height: 18px; flex: none; pointer-events: none; }
.mini-snake :is(.ms-top, .ms-brand, .ms-actions, .ms-foot, .ms-pad, .ms-label, .ms-hint) {
  display: flex;
  align-items: center;
}
.mini-snake :is(.ms-top, .ms-foot) { justify-content: space-between; gap: 8px; }
.mini-snake .ms-brand { gap: 11px; }
.mini-snake .ms-brand svg { width: 44px; height: 44px; }
.mini-snake .ms-title { font-size: 21px; font-weight: 800; line-height: 1.25; letter-spacing: .03em; }
.mini-snake .ms-wordmark {
  margin-top: 3px;
  color: var(--ms-green);
  font: 700 10px/1.2 ui-monospace, Consolas, monospace;
  letter-spacing: .21em;
}
.mini-snake .ms-actions { gap: 8px; }
.mini-snake .ms-hud {
  display: grid;
  grid-template-columns: 1fr 1fr .95fr .95fr;
  margin: 19px 0 12px;
  padding: 13px 0;
  background: var(--ms-tint);
  border-radius: 14px;
}
.mini-snake .ms-stat { min-width: 0; padding: 0 15px; }
.mini-snake .ms-stat + .ms-stat { border-left: 1px solid var(--ms-line); }
.mini-snake .ms-label { font-size: 12px; font-weight: 550; color: var(--ms-muted); gap: 5px; white-space: nowrap; }
.mini-snake .ms-label svg { width: 15px; height: 15px; }
.mini-snake .ms-trophy { color: var(--ms-gold); }
.mini-snake .ms-number {
  display: block;
  margin-top: 5px;
  font: 750 clamp(18px, 5.7cqi, 27px)/28px ui-monospace, "SFMono-Regular", Consolas, monospace;
  letter-spacing: -.045em;
}
.mini-snake :is(.ms-score, .ms-combo) { color: var(--ms-green); }
.mini-snake .ms-choice { display: flex; align-items: center; position: relative; margin-top: 5px; }
.mini-snake .ms-choice select {
  width: 100%;
  height: 28px;
  padding: 0 16px 0 0;
  appearance: none;
  background: transparent;
  border: 0;
  border-radius: 4px;
  font-size: 16px;
}
.mini-snake .ms-choice option { background: var(--ms-paper); color: var(--ms-ink); }
.mini-snake .ms-choice svg { position: absolute; right: 0; width: 15px; color: var(--ms-muted); }
.mini-snake :is(.ms-tools, .ms-size, .ms-summary) {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}
.mini-snake .ms-tools { margin-bottom: 12px; font-size: 13px; }
.mini-snake .ms-size {
  min-height: 38px;
  border: 1px solid var(--ms-line);
  border-radius: 11px;
  padding: 0 10px;
  gap: 6px;
  cursor: pointer;
}
.mini-snake .ms-size .ms-choice { margin: 0; }
.mini-snake .ms-size select { height: 36px; font-size: inherit; }
.mini-snake .ms-daily {
  display: grid;
  grid-template-columns: auto auto;
  align-content: center;
  row-gap: 0;
  padding: 0 10px;
  color: var(--ms-green);
  background: var(--ms-tint);
}
.mini-snake .ms-daily svg { grid-row: 1 / 3; }
.mini-snake .ms-date { font: 600 10px/12px ui-monospace, Consolas, monospace; }
.mini-snake .ms-summary {
  margin-left: auto;
  color: var(--ms-muted);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.mini-snake .ms-combo {
  padding: 3px 8px;
  border-radius: 12px;
  background: var(--ms-tint);
  animation: ms-combo-in 180ms ease-out;
}
@keyframes ms-combo-in { from { opacity: 0; transform: translateY(3px); } }
.mini-snake .ms-board {
  position: relative;
  aspect-ratio: 1;
  overflow: hidden;
  border: 1px solid #0a201b;
  border-radius: 16px;
  background: #0d2b25;
  box-shadow: inset 0 2px 12px #0003;
  cursor: pointer;
  touch-action: manipulation;
}
.mini-snake[data-state="running"] .ms-board { cursor: default; }
.mini-snake .ms-grid {
  position: absolute;
  inset: 7px;
  display: grid;
  grid-template-columns: repeat(var(--ms-cols), 1fr);
  grid-template-rows: repeat(var(--ms-rows), 1fr);
  background: linear-gradient(#8bdcb717 1px, transparent 1px), linear-gradient(90deg, #8bdcb717 1px, transparent 1px);
  background-size: calc(100% / var(--ms-cols)) calc(100% / var(--ms-rows));
  border-right: 1px solid #8bdcb717;
  border-bottom: 1px solid #8bdcb717;
}
.mini-snake .ms-cell { position: relative; min-width: 0; min-height: 0; }
.mini-snake :is(.ms-body, .ms-head)::before {
  content: "";
  position: absolute;
  inset: 4%;
  border-radius: 24%;
  background: #43ed9e;
  box-shadow: inset 0 -2px 0 #0b90643d;
}
.mini-snake .ms-head::before {
  inset: 1%;
  border-radius: 25% 37% 37% 25%;
  background: radial-gradient(circle at 69% 29%, #092b24 8%, transparent 10%),
              radial-gradient(circle at 69% 71%, #092b24 8%, transparent 10%), #9affbb;
  box-shadow: 0 0 13px #2af2933d;
}
.mini-snake .ms-head::after {
  content: "";
  position: absolute;
  left: 98%; top: 45%; width: 22%; height: 10%;
  border-radius: 0 3px 3px 0;
  background: #ff8176;
}
.mini-snake .ms-up { transform: rotate(-90deg); }
.mini-snake .ms-down { transform: rotate(90deg); }
.mini-snake .ms-left { transform: rotate(180deg); }
.mini-snake .ms-cell svg {
  position: absolute;
  inset: 2%;
  width: 96%;
  height: 96%;
  filter: drop-shadow(0 0 6px #ff5f525c);
  animation: ms-breathe 1.8s ease-in-out infinite;
}
@keyframes ms-breathe { 50% { transform: scale(.9); opacity: .87; } }
.mini-snake .ms-notice {
  position: absolute; inset: 0;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 12px;
  background: #061c17bc;
  color: #f6fffb;
  text-align: center;
}
.mini-snake .ms-notice strong { font-size: clamp(20px, 6cqi, 28px); letter-spacing: .06em; }
.mini-snake .ms-detail { color: #b8ddd0; font-size: 13px; }
.mini-snake .ms-hint {
  gap: 9px;
  background: #173f34;
  border: 1px solid #3b6559;
  border-radius: 24px;
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 550;
  letter-spacing: .04em;
}
.mini-snake .ms-hint::before { content: ""; width: 7px; height: 7px; background: #78f5b3; border-radius: 50%; }
.mini-snake[data-state="ready"] .ms-notice { background: none; justify-content: flex-end; padding-bottom: 10%; }
.mini-snake .ms-touch { display: none; }
.mini-snake .ms-foot { margin-top: 18px; }
.mini-snake .ms-help {
  display: grid;
  grid-template-columns: auto auto;
  align-items: center;
  gap: 5px 9px;
  color: var(--ms-muted);
  font-size: 12px;
}
.mini-snake kbd {
  font: 600 11px/19px ui-monospace, Consolas, monospace;
  letter-spacing: .08em;
  text-align: center;
  padding: 0 6px;
  border: 1px solid var(--ms-line);
  border-radius: 5px;
  background: var(--ms-tint);
}
.mini-snake .ms-pad { gap: 9px; }
.mini-snake .ms-pad button {
  width: clamp(46px, 12cqi, 56px);
  height: 46px;
  padding: 0;
  color: var(--ms-ink);
  background: var(--ms-key);
  box-shadow: 0 3px 0 var(--ms-edge);
}
.mini-snake .ms-pad svg { width: 22px; height: 22px; }
@media (hover: hover) { .mini-snake button:hover { transform: translateY(-1px); opacity: .84; } }
.mini-snake button:active { transform: translateY(2px); }
@media (pointer: coarse) {
  .mini-snake .ms-keyboard, .mini-snake .ms-help { display: none; }
  .mini-snake .ms-touch { display: inline; }
  .mini-snake .ms-pad { flex: 1; }
  .mini-snake .ms-pad button { flex: 1; height: 54px; }
}
@container mini-snake (max-width: 420px) {
  .mini-snake .ms-summary { flex-direction: column; gap: 0; align-items: flex-end; }
  .mini-snake .ms-combo { padding: 0; background: none; }
  .mini-snake .ms-tools { gap: 6px; }
  .mini-snake :is(.ms-size, .ms-daily) { padding: 0 7px; }
}
@container mini-snake (max-width: 370px) {
  .mini-snake .ms-help { display: none; }
  .mini-snake .ms-pad, .mini-snake .ms-pad button { flex: 1; }
  .mini-snake .ms-stat { padding: 0 8px; }
  .mini-snake .ms-label { gap: 3px; }
  .mini-snake .ms-title { font-size: 18px; }
  .mini-snake .ms-brand { gap: 7px; }
  .mini-snake .ms-brand svg { width: 36px; height: 36px; }
  .mini-snake .ms-actions button { padding: 0 9px; }
  .mini-snake .ms-actions { gap: 5px; }
  .mini-snake .ms-hud { margin: 14px 0 10px; padding: 10px 0; }
  .mini-snake .ms-size > svg { display: none; }
  .mini-snake .ms-tools { font-size: 12px; margin-bottom: 10px; }
}
@container mini-snake (max-width: 305px) {
  .mini-snake .ms-actions span, .mini-snake .ms-label svg { display: none; }
  .mini-snake .ms-daily svg { display: none; }
  .mini-snake .ms-daily { grid-template-columns: auto; }
  .mini-snake .ms-tools { flex-wrap: wrap; }
  .mini-snake .ms-stat { padding: 0 5px; }
  .mini-snake .ms-choice select { font-size: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .mini-snake button, .mini-snake .ms-cell svg, .mini-snake .ms-combo { transition: none; animation: none; }
  .mini-snake button:is(:active, :hover) { transform: none; }
}
`;

export function injectSnakeStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const node = doc.createElement('style');
    node.setAttribute('data-mini-snake', '');
    node.textContent = css;
    doc.head.appendChild(node);
    sheet = { node, refs: 0 };
    sheets.set(doc, sheet);
  }
  sheet.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.refs === 0) {
      sheet.node.remove();
      sheets.delete(doc);
    }
  };
}
