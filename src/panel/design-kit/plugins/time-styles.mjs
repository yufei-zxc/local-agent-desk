const sheets = new WeakMap();

const light = `
  color-scheme: light;
  --tck-bg: #f5f7fa; --tck-panel: #fff; --tck-inset: #f7f9fb;
  --tck-line: #dee4eb; --tck-text: #182433; --tck-dim: #596878;
  --tck-accent: #006e63; --tck-tint: #e5f6f1; --tck-edge: #b6dfd4;
  --tck-danger: #ba313c; --tck-shadow: 0 2px 4px #21354d06;
`;

const dark = `
  color-scheme: dark;
  --tck-bg: #0e0f12; --tck-panel: #191b20; --tck-inset: #121418;
  --tck-line: #30333b; --tck-text: #f0f2f7; --tck-dim: #abb3c2;
  --tck-accent: #6be4ca; --tck-tint: #14332f; --tck-edge: #23574e;
  --tck-danger: #ff949b; --tck-shadow: 0 2px 4px #0002;
`;

const css = `
.tck {
  ${light}
  --tck-mono: ui-monospace, 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  position: relative; isolation: isolate; container: tck / inline-size;
  display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0;
  color: var(--tck-text); background: var(--tck-bg);
  font: 14px/1.5 system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums; text-align: start;
}
@media (prefers-color-scheme: dark) { .tck { ${dark} } }
:is(.dark, [data-theme='dark'], [data-theme='obsidian'], [data-theme='obsidian-black'], [data-color-scheme='dark']) .tck { ${dark} }
:is(.light, [data-theme='light'], [data-color-scheme='light']) .tck { ${light} }
.tck, .tck *, .tck *::before, .tck *::after { box-sizing: border-box; }
.tck [hidden] { display: none !important; }
.tck :is(button, input, select) { min-width: 0; margin: 0; font: inherit; color: inherit; }
.tck button {
  padding: 0; border: 0; background: transparent; cursor: pointer; text-align: inherit;
  transition: transform 120ms ease;
}
.tck button:active { transform: translateY(1px); }
.tck :is(button, summary):focus-visible { outline: 2px solid var(--tck-accent); outline-offset: -2px; }
.tck svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.tck-tabs {
  display: grid; flex: none; grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 0 8px;
  border-bottom: 1px solid var(--tck-line); background: var(--tck-panel);
}
.tck .tck-tab {
  position: relative; display: flex; align-items: center; justify-content: center;
  gap: 6px; min-height: 48px; color: var(--tck-dim); font-size: 13px; font-weight: 600;
}
.tck-tab::after {
  content: ''; position: absolute; bottom: 0; width: 64%; height: 3px;
  border-radius: 3px 3px 0 0; background: currentColor;
  transform: scaleX(.25); opacity: 0; transition: transform 160ms ease, opacity 160ms ease;
}
.tck .tck-tab:is(:hover, [aria-selected='true']) { color: var(--tck-accent); }
.tck-tab[aria-selected='true']::after { transform: scaleX(1); opacity: 1; }
.tck-body {
  min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 16px; flex: 1 1 auto;
  scrollbar-width: thin; scrollbar-color: var(--tck-line) transparent;
}
.tck-panel { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; max-width: 760px; margin: auto; }
.tck-card {
  min-width: 0; background: var(--tck-panel); border: 1px solid var(--tck-line);
  border-radius: 12px; box-shadow: var(--tck-shadow); overflow: hidden;
}
.tck-form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 14px; }
.tck-heading, .tck-between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.tck-heading { color: var(--tck-text); font-weight: 650; font-size: 14px; margin: 0; }
.tck-hint, .tck-between { color: var(--tck-dim); font-size: 12px; font-weight: 400; overflow-wrap: anywhere; }
.tck .tck-action {
  display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 5px;
  min-height: 30px; padding: 4px 9px; border-radius: 7px;
  color: var(--tck-accent); background: var(--tck-tint); font-size: 12px; font-weight: 600;
}
.tck .tck-action:hover { box-shadow: inset 0 0 0 1px var(--tck-edge); }
.tck .tck-input {
  width: 100%; height: 42px; padding: 8px 11px; border: 1px solid var(--tck-line);
  background: var(--tck-inset); border-radius: 8px; outline: none;
  font: 16px/1.4 var(--tck-mono); caret-color: var(--tck-accent);
}
.tck .tck-input::placeholder { color: var(--tck-dim); font-size: 13px; }
.tck .tck-input:focus { border-color: var(--tck-accent); box-shadow: 0 0 0 2px var(--tck-tint); }
.tck .tck-input[aria-invalid='true'] { border-color: var(--tck-danger); }
.tck-error { font-size: 13px; color: var(--tck-danger); overflow-wrap: anywhere; }
.tck-kind { display: inline-flex; align-items: center; gap: 6px; }
.tck-kind::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--tck-accent); }
.tck-relative { color: var(--tck-accent); font-weight: 600; }
.tck-section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 9px; }
.tck-stamps { display: grid; gap: 10px; grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr); }
.tck .tck-copy {
  display: grid; width: 100%; grid-template-columns: minmax(0, 1fr) auto; align-items: center;
  gap: 3px 8px; padding: 8px 14px; overflow-wrap: anywhere;
}
.tck .tck-copy + .tck-copy { border-top: 1px solid var(--tck-line); }
.tck-copy-label { display: flex; gap: 7px; flex-wrap: wrap; font-size: 12px; color: var(--tck-dim); }
.tck-copy-label small { font-size: 11px; }
.tck-copy-value { grid-row: 2; font: 14px/1.4 var(--tck-mono); user-select: text; }
.tck-copy svg { grid-column: 2; grid-row: 1 / span 2; color: var(--tck-dim); opacity: .7; transition: opacity 120ms ease; }
.tck .tck-copy:hover { background: var(--tck-inset); }
.tck-copy:is(:hover, :focus-visible) svg { color: var(--tck-accent); opacity: 1; }
.tck-stamps .tck-copy {
  background: var(--tck-tint); border: 1px solid var(--tck-edge); border-radius: 11px; padding: 11px 12px;
}
.tck-stamps .tck-copy + .tck-copy { border-top-color: var(--tck-edge); }
.tck-stamps .tck-copy:hover { background: var(--tck-tint); border-color: var(--tck-accent); }
.tck-stamps .tck-copy-label, .tck-stamps svg { color: var(--tck-accent); }
.tck-stamps .tck-copy-value { grid-column: 1 / -1; font-size: 16px; font-weight: 600; }
.tck-stamps svg { grid-row: 1; width: 14px; height: 14px; }
.tck-chips { display: flex; flex-wrap: wrap; gap: 7px; }
.tck .tck-chip {
  padding: 5px 10px; border-radius: 16px; font-size: 12px; color: var(--tck-dim);
  border: 1px solid var(--tck-line); background: var(--tck-panel);
}
.tck .tck-chip:is(:hover, [aria-pressed='true']) { color: var(--tck-accent); border-color: var(--tck-edge); background: var(--tck-tint); }
.tck-quick { display: grid; grid-template-columns: auto repeat(5, minmax(0, 1fr)); gap: 5px; align-items: center; }
.tck-quick .tck-chip {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  padding: 4px 1px; border-radius: 8px; line-height: 1.4; color: var(--tck-text);
}
.tck-quick small { color: var(--tck-dim); font: 11px/14px var(--tck-mono); }
.tck-quick svg { color: var(--tck-accent); width: 14px; height: 14px; }
.tck-diff summary { cursor: pointer; padding: 11px 14px; font-size: 13px; font-weight: 600; }
.tck-diff summary::marker, .tck-diff summary:hover { color: var(--tck-accent); }
.tck-diff .tck-form { padding-top: 0; gap: 8px; }
.tck-endpoint { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px; }
.tck-endpoint label { color: var(--tck-dim); font-size: 12px; }
.tck-endpoint .tck-input { height: 36px; font-size: 14px; padding: 6px 8px; }
.tck-explain {
  display: flex; gap: 9px; padding: 12px; border-radius: 10px; background: var(--tck-tint);
  color: var(--tck-accent); font-size: 13px; font-weight: 600; overflow-wrap: anywhere;
}
.tck-explain svg { margin-top: 2px; }
.tck-diff-output { flex-direction: column; gap: 3px; padding: 9px 12px; }
.tck-runs { list-style: none; margin: 0; padding: 0; }
.tck-run { display: flex; align-items: center; gap: 12px; padding: 12px 14px; font-size: 13px; }
.tck-run + .tck-run { border-top: 1px solid var(--tck-line); }
.tck-run time { flex: 1; font: 14px var(--tck-mono); }
.tck-index { color: var(--tck-dim); font: 12px var(--tck-mono); }
.tck-run:first-child :is(time, .tck-index) { color: var(--tck-accent); font-weight: 650; }
.tck-pair { display: grid; grid-template-columns: minmax(0, 1fr) 86px; gap: 8px; }
.tck-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12px; }
.tck-table :is(td, th) { padding: 8px; border-top: 1px solid var(--tck-line); text-align: right; word-break: break-all; }
.tck-table th { color: var(--tck-dim); font-weight: 500; }
.tck-table th:first-child { width: 20%; text-align: left; }
.tck-table thead { background: var(--tck-inset); }
.tck-table tbody th { font-family: var(--tck-mono); }
.tck-table tr[data-source] { background: var(--tck-tint); }
.tck-table tr[data-source] th { color: var(--tck-accent); font-weight: 700; }
.tck .tck-number { width: 100%; font: 13px/1.4 var(--tck-mono); text-align: right; }
.tck .tck-number:hover { color: var(--tck-accent); text-decoration: underline; }
.tck-toast {
  position: absolute; bottom: 14px; inset-inline: 12px; width: fit-content; max-width: calc(100% - 24px);
  margin: auto; padding: 8px 15px; background: var(--tck-text); color: var(--tck-bg);
  border-radius: 16px; font-size: 13px; pointer-events: none; box-shadow: var(--tck-shadow);
}
@container tck (max-width: 350px) {
  .tck-body { padding: 10px; }
  .tck-form { padding: 10px; }
  .tck .tck-copy { padding: 8px 10px; }
  .tck-stamps .tck-copy-value { font-size: 14px; }
  .tck-table :is(td, th) { padding: 8px 6px; }
  .tck .tck-number { font-size: 12px; }
}
@container tck (max-width: 370px) {
  .tck-quick { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .tck-quick .tck-hint { grid-column: 1 / -1; }
}
@container tck (max-width: 308px) { .tck-tab svg { display: none; } }
@container tck (max-width: 280px) {
  .tck-stamps { grid-template-columns: minmax(0, 1fr); }
  .tck-run { flex-wrap: wrap; gap: 6px; }
  .tck-heading { flex-wrap: wrap; }
}
@container tck (min-width: 580px) {
  .tck-zones { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tck-zones .tck-copy:nth-child(2) { border-top: 0; }
  .tck-zones .tck-copy:nth-child(even) { border-left: 1px solid var(--tck-line); }
}
@media (prefers-reduced-motion: reduce) {
  .tck button, .tck .tck-tab::after, .tck .tck-copy svg { transition: none; transform: none; }
  .tck button:active { transform: none; }
}
`;

export function injectTimeStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = doc.createElement('style');
    style.textContent = css;
    (doc.head || doc.documentElement).appendChild(style);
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
