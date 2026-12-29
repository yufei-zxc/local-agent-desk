const sheets = new WeakMap();

export function injectPixelStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = doc.createElement('style');
    style.setAttribute('data-pixel-art-pad', '');
    style.textContent = css;
    doc.head.append(style);
    sheet = { style, count: 0 };
    sheets.set(doc, sheet);
  }
  sheet.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.count === 0) {
      sheet.style.remove();
      sheets.delete(doc);
    }
  };
}

const css = `
.pap {
  --page: #f3f7f6;
  --panel: #fff;
  --text: #182927;
  --ink: #40514f;
  --muted: #6b7c7b;
  --line: #dfe7e5;
  --field: #f7f9f9;
  --rail: #eef3f2;
  --active: #ddf8ee;
  --green: #007c5e;
  --accent: #05966f;
  --primary: #008661;
  --hover: #007757;
  --stage: #f6f9f9;
  --dot: #d6e0df;
  --cell: #fff;
  --alt: #edf1f3;
  --grid: #52697726;
  --shadow: 0 2px 4px #15382f04, 0 6px 18px #15382f04;
  --mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --gap: clamp(16px, 2.4vh, 22px);
  --pad: clamp(17px, 2.65vh, 24px);
  --spacing: clamp(14px, 2.2vh, 20px);
  --top: clamp(20px, 10vh - 50px, 64px);
  color-scheme: light;
  container: pap / inline-size;
  width: 100%;
  min-height: 100%;
  background: var(--page);
  color: var(--text);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
  text-align: left;
}
.pap[data-theme='dark'] {
  color-scheme: dark;
  --page: #101617;
  --panel: #192223;
  --text: #eff8f6;
  --ink: #cedcda;
  --muted: #9dafad;
  --line: #324041;
  --field: #202c2d;
  --rail: #111a1b;
  --active: #143e34;
  --green: #62e8bc;
  --accent: #39d6a2;
  --stage: #121b1c;
  --dot: #2b393a;
  --cell: #303c41;
  --alt: #283338;
  --grid: #a8baca32;
  --shadow: 0 4px 15px #0001;
}
.pap, .pap * { box-sizing: border-box; }
.pap h1, .pap h2, .pap button, .pap input, .pap select { margin: 0; padding: 0; color: inherit; font: inherit; }
.pap svg {
  width: 19px;
  height: 19px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.85;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.pap img { display: block; object-fit: contain; image-rendering: pixelated; }
.pap button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 7px;
  white-space: nowrap;
  background: transparent;
  color: var(--ink);
  font-weight: 500;
  border: 0;
  border-radius: 8px;
  user-select: none;
  transition: transform 110ms ease, opacity 110ms ease;
}
.pap button, .pap select, .pap input:not([type='text']), .pap-settings label { cursor: pointer; }
.pap button:disabled { cursor: default; opacity: .39; }
.pap button:enabled:hover { background: var(--rail); }
.pap button:enabled:active { transform: scale(.96); }
.pap :focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.pap .pap-shell { width: min(1120px, 100% - 80px); margin: auto; padding: var(--top) 0; }
.pap .pap-header { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; }
.pap .pap-header img { width: 46px; height: 46px; }
.pap h1 { font-size: 25px; line-height: 1.3; font-weight: 750; letter-spacing: .02em; }
.pap .pap-en {
  border-left: 1px solid var(--line);
  padding-left: 16px;
  margin-left: 4px;
  color: var(--muted);
  font-size: 15px;
  font-weight: 500;
  letter-spacing: .01em;
}
.pap .pap-saved, .pap .pap-coords {
  display: inline-flex;
  gap: 7px;
  align-items: center;
  margin-left: auto;
  color: var(--muted);
  font-size: 13px;
}
.pap .pap-saved svg { color: var(--accent); width: 20px; height: 20px; }
.pap .pap-theme {
  margin-left: 8px;
  width: 38px;
  height: 38px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--panel);
  box-shadow: var(--shadow);
}
.pap .pap-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 338px;
  gap: var(--gap);
  min-height: clamp(586px, 100svh - 2 * var(--top) - 70px, 736px);
}
.pap .pap-card {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: var(--shadow);
}
.pap .pap-editor {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  container: editor / inline-size;
  overflow: hidden;
}
.pap .pap-toolbar, .pap .pap-footer {
  display: flex;
  align-items: center;
  padding: 14px 18px;
  gap: 5px;
}
.pap .pap-toolbar { border-bottom: 1px solid var(--line); padding-inline: 14px; gap: 4px; }
.pap .pap-control { height: 38px; padding: 0 9px; gap: 5px; }
.pap .pap-control[aria-pressed='true'] { color: var(--green); background: var(--active); font-weight: 600; }
.pap .pap-control[data-action='clear']:enabled:hover { color: #e24858; background: #e2485812; }
.pap .pap-divider { background: var(--line); height: 22px; width: 1px; margin: 0 5px; }
.pap .pap-end { margin-left: auto; }
.pap .pap-stage {
  container-type: size;
  display: grid;
  place-items: center;
  padding: clamp(24px, 3.6vh, 36px);
  background: radial-gradient(circle, var(--dot) .85px, transparent 1px) center / 16px 16px var(--stage);
}
.pap .pap-frame {
  width: min(100cqw, 100cqh);
  aspect-ratio: 1;
  border-radius: 8px;
  background: var(--panel);
  padding: 7px;
  box-shadow: 0 0 0 1px #38575212, 0 2px 5px #15382f0b, 0 12px 30px #15382f0f;
}
.pap .pap-board {
  display: grid;
  grid-template-columns: repeat(var(--pap-size), 1fr);
  grid-template-rows: repeat(var(--pap-size), 1fr);
  aspect-ratio: 1;
  box-shadow: 0 0 0 1px var(--grid);
  cursor: crosshair;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
}
.pap .pap-board > span { background-color: var(--cell); }
.pap .pap-board > .pap-alt { background-color: var(--alt); }
.pap .pap-board[data-grid='true'] > span { box-shadow: inset 1px 1px 0 var(--grid); }
.pap .pap-board > [data-cursor] { outline: 2px solid var(--accent); outline-offset: -2px; }
.pap .pap-footer {
  border-top: 1px solid var(--line);
  color: var(--ink);
  font-size: 13px;
  padding: 14px 23px;
  gap: 14px;
}
.pap .pap-size-label { font-weight: 500; }
.pap .pap-sizes { display: flex; padding: 3px; border-radius: 9px; background: var(--rail); }
.pap .pap-sizes button { min-width: 68px; height: 30px; color: var(--muted); border-radius: 6px; font: 500 13px var(--mono); }
.pap .pap-sizes button[aria-pressed='true'] {
  background: var(--panel);
  color: var(--green);
  font-weight: 700;
  box-shadow: 0 1px 4px #143a3021;
}
.pap .pap-coords { font: 13px var(--mono); white-space: pre; }
.pap .pap-coords svg { width: 16px; height: 16px; }
.pap .pap-sidebar { display: flex; flex-direction: column; gap: var(--gap); }
.pap .pap-sidebar .pap-card { display: flex; flex-direction: column; gap: var(--spacing); padding: var(--pad); }
.pap h2 { display: flex; align-items: center; gap: 9px; font-size: 16px; font-weight: 650; }
.pap h2 svg { color: var(--accent); width: 21px; height: 21px; stroke-width: 2; }
.pap .pap-swatches { display: grid; grid-template-columns: repeat(6, 1fr); gap: 12px 11px; }
.pap .pap-swatch { width: 100%; aspect-ratio: 1; border-radius: 10px; box-shadow: inset 0 0 0 1px #2339460d; color: #fff; }
.pap .pap-swatch:last-child { box-shadow: inset 0 0 0 1px #dbe3e8; }
.pap .pap-swatch[aria-pressed='true'] { outline: 2px solid var(--text); outline-offset: 2px; }
.pap .pap-swatch:enabled:hover { transform: translateY(-2px); }
.pap .pap-swatch svg { opacity: 0; stroke-width: 3; }
.pap .pap-swatch[aria-pressed='true'] svg { opacity: 1; }
.pap .pap-swatch:is(:nth-child(3), :nth-child(9), :nth-child(11), :nth-child(12)) { color: #203534; }
.pap .pap-custom {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-left: 11px;
  height: 43px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--field);
}
.pap .pap-custom:focus-within { border-color: var(--accent); }
.pap .pap-sample { width: 21px; height: 21px; border-radius: 5px; box-shadow: inset 0 0 0 1px #142e2d14; }
.pap .pap-hex { flex: 1; min-width: 0; font: 600 14px var(--mono); letter-spacing: .04em; background: none; border: 0; outline: 0; }
.pap .pap-picker {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 100%;
  padding: 0 13px;
  color: var(--ink);
  font-size: 13px;
}
.pap .pap-picker::before { content: ''; position: absolute; left: 0; height: 18px; width: 1px; background: var(--line); }
.pap .pap-picker:hover { color: var(--green); }
.pap .pap-picker svg { width: 16px; height: 16px; }
.pap .pap-picker input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; }
.pap .pap-stamp { flex: 1; }
.pap .pap-stamps, .pap .pap-actions { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
.pap .pap-stamps { flex: 1; }
.pap .pap-stamps button {
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 11px;
  gap: 6px;
  padding: 10px 0 12px;
  background: var(--field);
  font-size: 13px;
}
.pap .pap-stamps img { width: clamp(68px, 10vh, 96px); aspect-ratio: 1; transition: transform 140ms ease; }
.pap .pap-stamps button:enabled:hover { border-color: var(--accent); background: var(--active); color: var(--green); }
.pap .pap-stamps button:enabled:hover img { transform: translateY(-2px); }
.pap .pap-dimensions { margin-left: auto; font: 12px var(--mono); color: var(--muted); }
.pap .pap-sidebar .pap-export { gap: 12px; }
.pap .pap-compression {
  padding: 5px 4px;
  background: var(--active);
  color: var(--green);
  border-radius: 7px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: center;
  text-wrap: balance;
}
.pap .pap-settings, .pap .pap-settings label { display: flex; align-items: center; gap: 8px; }
.pap .pap-settings { justify-content: space-between; font-size: 13px; color: var(--ink); }
.pap .pap-settings select {
  background: var(--field);
  border: 1px solid var(--line);
  border-radius: 7px;
  padding: 0 8px;
  min-width: 71px;
  height: 34px;
  color: var(--text);
  font-size: 14px;
}
.pap .pap-settings input { width: 16px; height: 16px; accent-color: var(--primary); }
.pap .pap-actions { gap: 8px; }
.pap .pap-actions button { height: 38px; border: 1px solid var(--line); font-size: 13px; font-weight: 600; color: var(--text); border-radius: 9px; }
.pap .pap-actions svg { width: 17px; height: 17px; stroke-width: 2; }
.pap .pap-actions .pap-primary { grid-column: 1 / -1; height: 40px; font-size: 14px; background: var(--primary); border-color: var(--primary); color: #fff; }
.pap .pap-primary:enabled:hover { background: var(--hover); }
.pap .pap-toast {
  position: fixed;
  z-index: 10;
  bottom: 30px;
  left: 50%;
  transform: translateX(-50%);
  padding: 10px 20px;
  border-radius: 10px;
  background: var(--text);
  color: var(--panel);
  box-shadow: var(--shadow);
  pointer-events: none;
  transition: opacity 150ms ease, transform 150ms ease;
}
.pap .pap-toast:empty { opacity: 0; transform: translate(-50%, 6px); }
@media (max-height: 840px) {
  .pap { --gap: 14px; --pad: 15px; --spacing: 12px; --top: 16px; }
  .pap .pap-header { margin-bottom: 18px; }
  .pap .pap-stamps img { width: clamp(64px, 20vh - 76px, 80px); }
}
@media (max-height: 750px) {
  .pap .pap-stamps button { flex-direction: row; padding: 6px 0; }
  .pap .pap-stamps img { width: 54px; }
}
@container pap (max-width: 1080px) {
  .pap .pap-shell { width: calc(100% - 40px); }
  .pap .pap-workspace { grid-template-columns: minmax(0, 1fr) 308px; }
}
@container pap (max-width: 870px) {
  .pap .pap-shell { max-width: 720px; padding: 20px 0; }
  .pap .pap-header { margin-bottom: 18px; }
  .pap .pap-workspace { grid-template-columns: minmax(0, 1fr); min-height: 0; }
  .pap .pap-editor { grid-template-rows: auto auto auto; }
  .pap .pap-stage { height: min(580px, 96cqw); padding: 4cqw; }
  .pap .pap-sidebar { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pap .pap-export { grid-column: 1 / -1; }
  .pap .pap-sidebar .pap-card { padding: 18px; gap: 16px; }
}
@container pap (max-width: 630px) {
  .pap .pap-shell { width: calc(100% - 24px); max-width: 480px; padding: 14px 0; }
  .pap .pap-header { gap: 8px; margin-bottom: 14px; }
  .pap .pap-header img { width: 36px; height: 36px; }
  .pap h1 { font-size: 20px; }
  .pap .pap-en { display: none; }
  .pap .pap-theme { margin-left: 2px; width: 34px; height: 34px; }
  .pap .pap-saved { font-size: 12px; gap: 4px; }
  .pap .pap-sidebar { display: flex; }
  .pap .pap-workspace, .pap .pap-sidebar { gap: 14px; }
  .pap .pap-swatch { border-radius: 8px; }
}
@container editor (max-width: 745px) {
  .pap .pap-control[data-action='undo'] span, .pap .pap-control[data-action='clear'] span { display: none; }
  .pap .pap-toolbar { padding: 12px; gap: 3px; }
}
@container editor (max-width: 665px) {
  .pap .pap-control:not([data-tool]) span { display: none; }
}
@container editor (max-width: 600px) {
  .pap .pap-control span, .pap .pap-size-label { display: none; }
  .pap .pap-toolbar { justify-content: space-between; padding: 10px; gap: 0; }
  .pap .pap-control { padding: 0; width: min(8.7cqw, 42px); height: 36px; }
  .pap .pap-divider { margin: 0 2px; }
  .pap .pap-footer { gap: 6px; padding: 10px 12px; }
  .pap .pap-sizes button { min-width: 54px; height: 28px; font-size: 12px; }
  .pap .pap-coords { font-size: 12px; }
}
@container editor (max-width: 405px) {
  .pap .pap-toolbar { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; }
  .pap .pap-control { width: 100%; }
  .pap .pap-divider { display: none; }
}
@container editor (max-width: 335px) {
  .pap .pap-sizes button { min-width: 49px; }
  .pap .pap-coords svg { display: none; }
  .pap .pap-frame { padding: 4px; }
}
@media (prefers-reduced-motion: reduce) {
  .pap *, .pap *::before, .pap *::after { transition: none !important; }
}
`;
