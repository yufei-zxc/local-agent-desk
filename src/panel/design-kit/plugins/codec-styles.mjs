const sheets = new WeakMap();

const obsidian = `
  color-scheme: dark;
  --buc-bg: #101114;
  --buc-surface: #191b20;
  --buc-well: #22252c;
  --buc-line: #353943;
  --buc-text: #f0f2f7;
  --buc-muted: #a6afbf;
  --buc-accent: #a1b7ff;
  --buc-tint: #232f50;
  --buc-action: #395fd1;
  --buc-success: #6fdbb6;
  --buc-error: #ff999a;
`;

const css = `
.buc-workbench {
  color-scheme: light;
  --buc-bg: #f8f9fc;
  --buc-surface: #fff;
  --buc-well: #eaeef5;
  --buc-line: #d9dfea;
  --buc-text: #172239;
  --buc-muted: #5b6980;
  --buc-accent: #2f53bd;
  --buc-tint: #e7eeff;
  --buc-action: #345bcf;
  --buc-success: #107055;
  --buc-error: #b42338;
  container-type: inline-size;
  width: 100%;
  max-width: 760px;
  min-width: 0;
  margin: 0 auto;
  padding: 16px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  background: var(--buc-bg);
  color: var(--buc-text);
  font: 14px/1.5 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
@media (prefers-color-scheme: dark) {
  .buc-workbench:not(:is([data-theme="light"], .theme-light, [data-color-scheme="light"]) *) { ${obsidian} }
}
:is([data-theme="dark"], [data-theme="obsidian"], [data-theme="obsidian-black"],
    [data-color-scheme="dark"], .dark, .theme-dark, .theme-obsidian) .buc-workbench { ${obsidian} }
.buc-workbench, .buc-workbench * { box-sizing: border-box; }
.buc-workbench [hidden] { display: none !important; }
.buc-workbench :is(button, select, input, textarea) { margin: 0; font: inherit; color: inherit; }
.buc-workbench :is(button, select, input, summary) { cursor: pointer; }
.buc-workbench :is(button, select, input, summary):focus-visible {
  outline: 2px solid var(--buc-accent);
  outline-offset: 2px;
}
.buc-workbench button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 0;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  font-weight: 550;
  line-height: 1.4;
  transition: transform 120ms ease, opacity 120ms ease;
}
.buc-workbench button:disabled { opacity: .48; cursor: default; }
.buc-workbench button:enabled:active { transform: translateY(1px); }
.buc-workbench svg {
  width: 16px;
  height: 16px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.buc-heading, .buc-local, .buc-options, .buc-check, .buc-bar, .buc-summary, .buc-history li {
  display: flex;
  align-items: center;
  gap: 8px;
}
.buc-heading { flex-wrap: wrap; }
.buc-mark {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 9px;
  color: var(--buc-accent);
  background: var(--buc-tint);
}
.buc-mark svg { width: 21px; height: 21px; }
.buc-heading .buc-title { margin: 0; font-size: 17px; font-weight: 650; color: inherit; }
.buc-local { gap: 4px; margin-left: auto; font-size: 12px; color: var(--buc-success); }
.buc-tabs {
  display: grid;
  grid-template-columns: 1fr 1.4fr .8fr 1.16fr;
  gap: 2px;
  padding: 4px;
  border-radius: 11px;
  background: var(--buc-well);
}
.buc-tabs .buc-tab { padding: 7px 2px; font-size: 13px; color: var(--buc-muted); }
.buc-tabs .buc-tab:hover { color: var(--buc-text); }
.buc-tabs .buc-tab[aria-selected="true"] {
  color: var(--buc-accent);
  background: var(--buc-surface);
  box-shadow: 0 1px 4px #10163014;
}
.buc-panel { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.buc-options { flex-wrap: wrap; justify-content: space-between; min-height: 30px; font-size: 13px; }
.buc-check { cursor: pointer; gap: 6px; }
.buc-check input { width: 15px; height: 15px; accent-color: var(--buc-action); }
.buc-workbench .buc-format {
  padding: 4px 7px;
  border: 1px solid var(--buc-line);
  border-radius: 6px;
  background: var(--buc-surface);
  font-size: 13px;
}
.buc-hint, .buc-count { color: var(--buc-muted); font-size: 12px; }
.buc-count, .buc-total { font-variant-numeric: tabular-nums; }
.buc-field {
  min-width: 0;
  background: var(--buc-surface);
  border: 1px solid var(--buc-line);
  border-radius: 12px;
}
.buc-field:focus-within { border-color: var(--buc-accent); box-shadow: 0 0 0 2px var(--buc-tint); }
.buc-bar { padding: 6px 6px 4px 12px; flex-wrap: wrap; }
.buc-label { font-size: 13px; font-weight: 600; }
.buc-bar button { margin-left: auto; }
.buc-workbench .buc-link, .buc-workbench .buc-quiet { font-size: 13px; color: var(--buc-accent); }
.buc-workbench .buc-quiet { color: var(--buc-muted); }
.buc-workbench :is(.buc-link, .buc-quiet):enabled:hover { background: var(--buc-tint); color: var(--buc-accent); }
.buc-field .buc-area {
  display: block;
  width: 100%;
  min-height: 84px;
  height: clamp(110px, 17vh, 180px);
  padding: 4px 12px 12px;
  resize: vertical;
  border: 0;
  outline: 0;
  border-radius: 0 0 12px 12px;
  background: transparent;
  font: 14px/1.6 ui-monospace, 'SFMono-Regular', Consolas, monospace;
  tab-size: 2;
  overflow-wrap: anywhere;
}
.buc-field .buc-compact {
  display: block;
  width: 100%;
  min-width: 0;
  border: 0;
  border-radius: 0 0 12px 12px;
  padding: 4px 12px 10px;
  background: transparent;
  cursor: text;
  font: 13px/1.5 ui-monospace, Consolas, monospace;
}
.buc-field .buc-compact:focus-visible { outline: none; }
.buc-area::placeholder, .buc-compact::placeholder { font-family: system-ui, sans-serif; color: var(--buc-muted); opacity: .85; }
.buc-badge {
  margin-left: auto;
  padding: 2px 9px;
  border-radius: 10px;
  background: var(--buc-well);
  color: var(--buc-muted);
  font-size: 12px;
  font-weight: 600;
}
.buc-badge[data-state="match"] { color: var(--buc-success); background: #25bd8b1a; }
.buc-badge[data-state="mismatch"] { color: var(--buc-error); background: #ed50631a; }
.buc-actions { display: flex; gap: 8px; }
.buc-actions button { flex: 1; min-height: 38px; }
.buc-actions .buc-primary { background: var(--buc-action); color: #fff; }
.buc-actions .buc-primary:enabled:hover { opacity: .9; }
.buc-actions .buc-secondary { background: var(--buc-surface); border-color: var(--buc-line); }
.buc-actions .buc-secondary:enabled:hover { color: var(--buc-accent); border-color: currentColor; }
.buc-status { color: var(--buc-success); font-size: 13px; overflow-wrap: anywhere; }
.buc-status:empty { display: none; }
.buc-status[data-kind="error"] { color: var(--buc-error); }
.buc-recent { border-top: 1px solid var(--buc-line); font-size: 13px; }
.buc-summary { padding: 12px 2px 4px; font-weight: 600; list-style: none; }
.buc-summary::-webkit-details-marker { display: none; }
.buc-summary::after {
  content: '';
  margin: 0 5px 0 auto;
  width: 6px;
  height: 6px;
  border: solid var(--buc-muted);
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(45deg);
  transition: transform 150ms ease;
}
.buc-recent[open] .buc-summary::after { transform: rotate(225deg); }
.buc-total { padding: 1px 7px; background: var(--buc-well); border-radius: 10px; color: var(--buc-muted); font-size: 12px; }
.buc-history { margin: 4px 0 0; padding: 0; list-style: none; }
.buc-history li { justify-content: space-between; flex-wrap: wrap; padding: 8px 2px; border-top: 1px solid var(--buc-line); }
@container (max-width: 285px) {
  .buc-tabs { grid-template-columns: repeat(2, 1fr); }
  .buc-actions { gap: 4px; }
  .buc-actions button { padding-inline: 3px; font-size: 13px; }
}
@media (prefers-reduced-motion: reduce) {
  .buc-workbench button, .buc-summary::after { transition: none; }
  .buc-workbench button:enabled:active { transform: none; }
}
`;

export function injectCodecStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const node = doc.createElement('style');
    node.setAttribute('data-base64-url-codec', '');
    node.textContent = css;
    doc.head.appendChild(node);
    sheet = { node, count: 0 };
    sheets.set(doc, sheet);
  }
  sheet.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.count === 0) {
      sheet.node.remove();
      sheets.delete(doc);
    }
  };
}
