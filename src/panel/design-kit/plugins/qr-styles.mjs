const sheets = new WeakMap();

const light = `
  color-scheme: light;
  --qm-page: #f2f7f5; --qm-surface: #fff; --qm-soft: #f3f6f5;
  --qm-ink: #152d28; --qm-muted: #59716b; --qm-line: #dce7e2;
  --qm-accent: #00775b; --qm-tint: #e5f7ef; --qm-edge: #bbe7d5;
  --qm-button: #007b5e; --qm-on: #fff; --qm-warn: #9a520f; --qm-bad: #b53633;
  --qm-board: #f0f8f5; --qm-grid: #c7ded5;
  --qm-shadow: 0 3px 10px #154e3805, 0 1px 2px #154e3805;
`;
const dark = `
  color-scheme: dark;
  --qm-page: #0e1515; --qm-surface: #172120; --qm-soft: #202e2c;
  --qm-ink: #edf7f3; --qm-muted: #aac1ba; --qm-line: #30433f;
  --qm-accent: #62e1bb; --qm-tint: #143b32; --qm-edge: #245b4b;
  --qm-button: #56dcb2; --qm-on: #0b3027; --qm-warn: #ffbe74; --qm-bad: #ff9d95;
  --qm-board: #101b19; --qm-grid: #2d4841; --qm-shadow: 0 3px 12px #0002;
`;

const css = `
.qm-lab { ${light} }
@media (prefers-color-scheme: dark) { .qm-lab { ${dark} } }
:is(.light, [data-theme="light"], [data-theme="jade"], [data-color-mode="light"]) .qm-lab { ${light} }
:is(.dark, [data-theme="dark"], [data-theme="obsidian"], [data-color-mode="dark"]) .qm-lab { ${dark} }
.qm-lab {
  container: qr-lab / inline-size; width: 100%; min-width: 0; min-height: 100%;
  background: var(--qm-page); color: var(--qm-ink); text-align: start;
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
}
.qm-lab, .qm-lab *, .qm-lab *::before, .qm-lab *::after { box-sizing: border-box; }
.qm-lab * { min-width: 0; }
.qm-lab [hidden] { display: none !important; }
.qm-lab :is(h1, h2, dl, dd, input, button, textarea, select) { margin: 0; }
.qm-lab :is(input, button, textarea, select) { font: inherit; color: inherit; }
.qm-lab button {
  display: inline-flex; justify-content: center; align-items: center; gap: 6px;
  background: none; border: 1px solid transparent; padding: 0; cursor: pointer;
  border-radius: 9px; line-height: 1.4; transition: transform 120ms ease, opacity 120ms ease;
}
.qm-lab button:not(:disabled):hover { opacity: .82; }
.qm-lab button:not(:disabled):active { transform: scale(.97); }
.qm-lab button:disabled { opacity: .46; cursor: not-allowed; }
.qm-lab :is(button, input, textarea, select):focus-visible { outline: 2px solid var(--qm-accent); outline-offset: 3px; }
.qm-icon { flex: none; display: block; width: 1.15em; height: 1.15em; }
.qm-wrap { max-width: 1140px; margin-inline: auto; padding: clamp(16px, 3.4cqi, 40px); }
.qm-head, .qm-brand, .qm-privacy, .qm-row, .qm-title, .qm-line, .qm-shortcuts, .qm-capacity,
.qm-contrast, .qm-status { display: flex; align-items: center; gap: 8px; }
.qm-head, .qm-row { justify-content: space-between; flex-wrap: wrap; }
.qm-head { gap: 16px; margin-bottom: 26px; }
.qm-brand { gap: 14px; }
.qm-logo {
  display: grid; place-items: center; width: 50px; aspect-ratio: 1; flex: none;
  background: linear-gradient(140deg, #119b76, #00654f); color: white; border-radius: 15px;
  box-shadow: inset 0 1px 0 #ffffff38, 0 4px 10px #00765c1f;
}
.qm-logo .qm-icon { width: 30px; height: 30px; }
.qm-eyebrow { font: bold 11px/1.4 ui-monospace, Consolas, monospace; letter-spacing: .17em; color: var(--qm-accent); }
.qm-lab h1 { font-size: 24px; font-weight: 700; line-height: 1.35; letter-spacing: .01em; }
.qm-privacy, .qm-contrast {
  color: var(--qm-accent); background: var(--qm-tint); font-size: 12px; font-weight: 500;
}
.qm-privacy { padding: 8px 13px; border: 1px solid var(--qm-edge); border-radius: 10px; }
.qm-privacy .qm-icon { width: 17px; height: 17px; }
.qm-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); gap: 20px; }
.qm-tools { display: flex; flex-direction: column; gap: 18px; }
.qm-card, .qm-preview {
  border-radius: 18px; border: 1px solid var(--qm-line); box-shadow: var(--qm-shadow);
  padding: clamp(16px, 2.2cqi, 25px); background: var(--qm-surface);
}
.qm-card:last-child { flex: 1; }
.qm-lab .qm-title { font-size: 16px; line-height: 1.5; font-weight: 650; }
.qm-title .qm-icon { color: var(--qm-accent); width: 19px; height: 19px; }
.qm-capacity, .qm-status { font-size: 12px; color: var(--qm-muted); }
.qm-capacity { flex-wrap: wrap; gap: 6px; }
.qm-usage { background: var(--qm-tint); color: var(--qm-accent); font-weight: 600; padding: 2px 6px; border-radius: 6px; }
.qm-capacity[data-error="true"], .qm-capacity[data-error="true"] .qm-usage { color: var(--qm-bad); }
.qm-capacity[data-error="true"] .qm-usage { background: var(--qm-soft); }
.qm-card > .qm-segments { margin-top: 14px; }
.qm-template { display: grid; grid-template-columns: 1fr 1fr; gap: 11px 14px; margin-top: 13px; }
.qm-control { display: grid; gap: 5px; }
.qm-control :is(input, select) {
  width: 100%; height: 37px; padding-inline: 10px; font-size: 13px;
  background: var(--qm-surface); border: 1px solid var(--qm-line); border-radius: 8px;
}
.qm-control input:disabled { background: var(--qm-soft); }
.qm-control input::placeholder { color: var(--qm-muted); }
.qm-check { align-self: end; height: 37px; display: flex; align-items: center; gap: 7px; cursor: pointer; font-size: 13px; }
.qm-check input { accent-color: var(--qm-accent); width: 16px; height: 16px; }
.qm-lab textarea {
  display: block; width: 100%; min-height: 94px; padding: 12px 14px; margin-top: 16px;
  line-height: 1.65; background: var(--qm-surface); color: var(--qm-ink); border-radius: 11px;
  border: 1px solid var(--qm-line); resize: vertical; box-shadow: inset 0 1px 4px #0c493706;
}
.qm-lab textarea::placeholder { color: var(--qm-muted); }
.qm-lab textarea:focus-visible { border-color: var(--qm-accent); outline: 3px solid var(--qm-tint); outline-offset: 0; }
.qm-lab textarea[aria-invalid="true"] { border-color: var(--qm-bad); }
.qm-shortcuts { margin-top: 11px; flex-wrap: wrap; }
.qm-lab .qm-chip, .qm-lab .qm-plain { color: var(--qm-muted); padding-block: 5px; font-size: 12px; gap: 5px; }
.qm-lab .qm-chip { background: var(--qm-soft); padding-inline: 10px; border-radius: 7px; }
.qm-lab :is(.qm-chip, .qm-plain):hover { color: var(--qm-accent); }
.qm-shortcuts .qm-plain { margin-inline-start: auto; }
.qm-fields, .qm-field { display: grid; gap: 18px; }
.qm-fields { margin-top: 17px; }
.qm-field { gap: 9px; }
.qm-label { font-size: 13px; font-weight: 550; }
.qm-line { gap: 16px; }
.qm-line .qm-label { flex: none; }
.qm-segments, .qm-palette { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 4px; }
.qm-segments { flex: 1; padding: 4px; background: var(--qm-soft); border-radius: 11px; }
.qm-segments button { min-height: 35px; color: var(--qm-muted); border-radius: 8px; font-size: 13px; }
.qm-segments .qm-level { font-size: 14px; font-weight: 650; }
.qm-level small { font-size: 12px; font-weight: 400; }
.qm-segments [aria-pressed="true"] {
  color: var(--qm-accent); border-color: var(--qm-edge); background: var(--qm-surface);
  box-shadow: 0 1px 4px #083f3212; font-weight: 650;
}
.qm-shape .qm-icon { fill: currentColor; stroke-width: .4; }
.qm-range { flex: 1; height: 24px; cursor: pointer; accent-color: var(--qm-accent); }
.qm-zone { background: var(--qm-soft); border-radius: 7px; padding: 5px 10px; font-size: 12px; font-weight: 550; }
.qm-contrast { border-radius: 6px; padding: 3px 7px; gap: 4px; }
.qm-contrast .qm-icon, .qm-swatch .qm-icon { stroke-width: 2.6; }
.qm-contrast[data-warn="true"], .qm-warning { color: var(--qm-warn); font-size: 12px; }
.qm-contrast[data-warn="true"] .qm-icon { display: none; }
.qm-palette { gap: 8px; }
.qm-palette button { border-color: var(--qm-line); font-size: 13px; min-height: 39px; }
.qm-palette [aria-pressed="true"] { border-color: var(--qm-accent); background: var(--qm-tint); color: var(--qm-accent); }
.qm-swatch { flex: none; width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; color: white; }
.qm-swatch .qm-icon { width: 13px; height: 13px; }
[aria-pressed="false"] .qm-swatch .qm-icon { opacity: 0; }
.qm-preview { display: flex; flex-direction: column; gap: 20px; }
.qm-status::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.qm-status[data-ready="true"] { color: var(--qm-accent); }
.qm-status[data-ready="true"]::before { box-shadow: 0 0 0 4px var(--qm-tint); }
.qm-stage {
  display: grid; place-items: center; position: relative; flex: 1 0 auto; padding: 36px;
  background: radial-gradient(var(--qm-grid) .85px, transparent 1px) center / 15px 15px var(--qm-board);
  border: 1px solid var(--qm-line); border-radius: 13px; min-height: 320px;
}
.qm-frame {
  width: min(100%, 310px); aspect-ratio: 1; position: relative; background: #fff;
  box-shadow: 0 8px 24px #15383012, 0 1px 4px #1538300a; border-radius: 8px;
}
.qm-frame::before {
  content: ''; position: absolute; inset: -9px; border-radius: 14px; border: 2px solid var(--qm-accent);
  --corner: linear-gradient(#000 0 0);
  mask: var(--corner) top left, var(--corner) top right, var(--corner) bottom left, var(--corner) bottom right;
  mask-size: 23px 23px; mask-repeat: no-repeat;
}
.qm-frame svg { display: block; width: 100%; height: auto; border-radius: inherit; }
.qm-message { text-align: center; max-width: 280px; color: var(--qm-muted); line-height: 1.85; }
.qm-lab .qm-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); text-align: center; margin-block: 2px; }
.qm-meta > div + div { border-inline-start: 1px solid var(--qm-line); }
.qm-meta dt { color: var(--qm-muted); font-size: 12px; }
.qm-lab .qm-meta dd { font-size: 15px; font-weight: 650; margin-top: 4px; }
.qm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; padding-top: 20px; border-top: 1px solid var(--qm-line); }
.qm-actions:has(> [hidden]) .qm-primary { grid-column: 1 / -1; }
.qm-actions button { min-height: 42px; padding: 8px; font-weight: 550; font-size: 13px; }
.qm-actions .qm-icon { width: 17px; height: 17px; }
.qm-actions .qm-primary { color: var(--qm-on); background: var(--qm-button); box-shadow: 0 2px 4px #006e521c; }
.qm-actions .qm-secondary { border-color: var(--qm-line); }
.qm-lab .qm-manual { margin-top: 0; font: 12px/1.5 ui-monospace, Consolas, monospace; }
.qm-notice {
  position: absolute; inset-inline: 10px; bottom: 8px; margin: auto; width: fit-content;
  max-width: calc(100% - 20px); background: #173c33; color: white; font-size: 12px;
  padding: 7px 12px; border-radius: 8px; box-shadow: 0 2px 10px #0001; animation: qm-appear 150ms ease-out;
}
@keyframes qm-appear { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
@container qr-lab (max-width: 890px) {
  .qm-body { gap: 14px; }
  .qm-tools, .qm-preview { gap: 14px; }
  .qm-head { margin-bottom: 18px; }
  .qm-stage { padding: 28px; }
  .qm-palette { gap: 4px; }
  .qm-palette button, .qm-actions button { gap: 4px; font-size: 12px; padding-inline: 3px; }
}
@container qr-lab (max-width: 740px) {
  .qm-wrap { max-width: 560px; }
  .qm-body { grid-template-columns: minmax(0, 1fr); }
  .qm-head { gap: 14px; }
  .qm-privacy { width: 100%; }
  .qm-stage { min-height: 0; }
  .qm-message { padding-block: 60px; }
}
@container qr-lab (max-width: 400px) {
  .qm-wrap { padding: 12px; }
  .qm-card, .qm-preview { padding: 14px; border-radius: 14px; }
  .qm-line { gap: 8px; }
  .qm-shortcuts { gap: 5px; }
  .qm-lab .qm-chip { padding-inline: 6px; }
  .qm-palette { grid-template-columns: 1fr 1fr; grid-auto-flow: row; gap: 6px; }
  .qm-mode .qm-icon { display: none; }
  .qm-template { column-gap: 8px; }
  .qm-lab .qm-meta dd { font-size: 13px; }
  .qm-lab h1 { font-size: 21px; }
  .qm-segments button { gap: 4px; font-size: 12px; }
}
@container qr-lab (max-width: 320px) {
  .qm-template, .qm-actions { grid-template-columns: 1fr; }
  .qm-line { flex-wrap: wrap; }
  .qm-line .qm-segments { flex-basis: 100%; }
  .qm-segments .qm-level { flex-direction: column; gap: 0; }
  .qm-lab .qm-meta { grid-template-columns: 1fr 1fr; row-gap: 12px; }
  .qm-meta > div:nth-child(3) { border-inline-start: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .qm-lab button, .qm-lab .qm-notice { transition: none; animation: none; }
  .qm-lab button:not(:disabled):active { transform: none; }
}
`;

export function injectQrStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-plugin', 'svg-qr-matrix-lab');
    style.textContent = css;
    doc.head.appendChild(style);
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
