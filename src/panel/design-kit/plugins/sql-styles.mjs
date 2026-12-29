const sheets = new WeakMap();

const obsidian = `
  color-scheme: dark;
  --sfl-bg: #101514;
  --sfl-panel: #181e1d;
  --sfl-subtle: #1d2523;
  --sfl-line: #303b38;
  --sfl-text: #edf5f1;
  --sfl-muted: #a3b4ad;
  --sfl-faint: #748880;
  --sfl-accent: #5de0b4;
  --sfl-fill: #43d5a5;
  --sfl-on-fill: #092d22;
  --sfl-tint: #15392f;
  --sfl-amber: #ffca80;
  --sfl-warm: #3e2d18;
  --sfl-shadow: none;
`;

const css = `
.sfl {
  color-scheme: light;
  --sfl-bg: #f5f8f7;
  --sfl-panel: #fff;
  --sfl-subtle: #f8faf9;
  --sfl-line: #dce6e1;
  --sfl-text: #142d26;
  --sfl-muted: #546d64;
  --sfl-faint: #899f95;
  --sfl-accent: #007454;
  --sfl-fill: #007e5e;
  --sfl-on-fill: white;
  --sfl-tint: #e2f6ed;
  --sfl-amber: #925008;
  --sfl-warm: #fff3db;
  --sfl-shadow: 0 2px 5px #10362905;
  --sfl-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  container: sfl / inline-size;
  display: flex; flex-direction: column; gap: 16px;
  min-width: 0; min-height: 100%; padding: clamp(14px, 2.5vw, 32px);
  background: var(--sfl-bg); color: var(--sfl-text);
  font: 14px/1.55 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
@media (prefers-color-scheme: dark) {
  .sfl:not(:where([data-theme='light'], [data-theme='jade'], [data-theme='emerald-jade'], .light) *) { ${obsidian} }
}
:is([data-theme='dark'], [data-theme='obsidian'], [data-theme='obsidian-black'], .dark, .theme-dark) .sfl { ${obsidian} }
.sfl, .sfl * { box-sizing: border-box; }
.sfl :is(h2, h3, p, pre) { margin: 0; }
.sfl h2 { font: inherit; font-size: 21px; font-weight: 700; line-height: 1.4; }
.sfl h3 { font: inherit; font-weight: 650; }
.sfl :where(button, select, textarea) { font: inherit; color: inherit; margin: 0; }
.sfl :is(button, select, input):focus-visible { outline: 2px solid var(--sfl-accent); outline-offset: 3px; }
.sfl-icon { display: block; width: 17px; height: 17px; flex-shrink: 0; }
.sfl-row, .sfl-button, .sfl-switch, .sfl-badge, .sfl-setting, .sfl-offline {
  display: flex; align-items: center; gap: 8px;
}
.sfl-heading, .sfl-bar, .sfl-pane-head, .sfl-foot, .sfl-check-head { justify-content: space-between; }
.sfl-heading { padding-block: 2px 4px; flex-wrap: wrap; }
.sfl-brand { gap: 11px; }
.sfl-logo {
  display: grid; place-items: center; width: 38px; height: 38px;
  border-radius: 11px; background: var(--sfl-fill); color: var(--sfl-on-fill);
}
.sfl-logo .sfl-icon { width: 24px; height: 24px; }
.sfl-lite {
  font: 700 10px/18px var(--sfl-mono); letter-spacing: 1px;
  padding: 0 6px; border: 1px solid var(--sfl-line); border-radius: 5px;
  color: var(--sfl-muted); background: var(--sfl-panel);
}
.sfl-offline { color: var(--sfl-muted); font-size: 12px; gap: 6px; }
.sfl-offline .sfl-icon, .sfl-pane-head .sfl-icon, .sfl-check .sfl-icon { color: var(--sfl-accent); }
.sfl-bar, .sfl-actions, .sfl-options, .sfl-check-head { flex-wrap: wrap; }
.sfl-bar { gap: 14px; }
.sfl-button, .sfl select {
  border: 1px solid var(--sfl-line); border-radius: 8px; min-height: 36px;
  padding: 6px 13px; background: var(--sfl-panel); font-size: 13px; font-weight: 550;
  cursor: pointer; white-space: nowrap; transition: transform 120ms ease, opacity 120ms ease;
}
.sfl-button:hover:enabled, .sfl select:hover { border-color: var(--sfl-accent); color: var(--sfl-accent); }
.sfl-button:active:enabled { transform: translateY(1px); }
.sfl-button:disabled { cursor: default; opacity: .52; }
.sfl-button.sfl-primary, .sfl-button.sfl-primary:hover {
  background: var(--sfl-fill); color: var(--sfl-on-fill); border-color: transparent; padding-inline: 18px;
}
.sfl-primary:hover:enabled { opacity: .88; }
.sfl-button.sfl-quiet { border-color: transparent; background: transparent; color: var(--sfl-muted); }
.sfl-options { gap: 10px 16px; color: var(--sfl-muted); font-size: 13px; }
.sfl select { min-height: 32px; padding: 3px 7px; color: var(--sfl-text); }
.sfl select.sfl-templates { max-width: 100%; font-weight: 600; color: var(--sfl-accent); }
.sfl-switch { position: relative; cursor: pointer; user-select: none; }
.sfl-switch input { position: absolute; width: 32px; height: 18px; margin: 0; opacity: 0; cursor: pointer; }
.sfl-track { width: 32px; height: 18px; background: var(--sfl-faint); border-radius: 12px; padding: 3px; }
.sfl-track::after {
  display: block; content: ''; width: 12px; height: 12px; border-radius: 50%; background: white;
  transition: transform 140ms ease;
}
.sfl-switch input:checked + .sfl-track { background: var(--sfl-fill); }
.sfl-switch input:checked + .sfl-track::after { transform: translateX(14px); }
.sfl-switch input:focus-visible + .sfl-track { outline: 2px solid var(--sfl-accent); outline-offset: 3px; }
.sfl-grid { flex: 1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.sfl-pane, .sfl-check {
  min-width: 0; background: var(--sfl-panel); border: 1px solid var(--sfl-line);
  border-radius: 13px; box-shadow: var(--sfl-shadow); overflow: hidden;
}
.sfl-pane { display: flex; flex-direction: column; }
.sfl-pane:focus-within { border-color: var(--sfl-accent); }
.sfl-pane-head, .sfl-check-head { min-height: 51px; padding: 9px 16px; border-bottom: 1px solid var(--sfl-line); }
.sfl-pane-head .sfl-button { min-height: 30px; padding: 4px 10px; font-size: 12px; gap: 6px; }
.sfl-pane-head .sfl-button .sfl-icon { width: 14px; height: 14px; color: inherit; }
.sfl-editor { display: flex; flex: 1; min-height: clamp(280px, 43vh, 640px); position: relative; }
.sfl-gutter { position: absolute; inset: 0 auto 0 0; width: 46px; overflow: hidden; background: var(--sfl-subtle); }
.sfl .sfl-lines, .sfl .sfl-code {
  font: 14px/24px var(--sfl-mono); white-space: pre; tab-size: 4; padding: 15px;
}
.sfl .sfl-lines { color: var(--sfl-faint); text-align: right; padding-inline: 0 12px; user-select: none; font-size: 12px; }
.sfl .sfl-code {
  position: absolute; inset: 0 0 0 46px; width: calc(100% - 46px); height: 100%;
  background: transparent; color: var(--sfl-text); caret-color: var(--sfl-accent);
  border: 0; outline: none; resize: none; overflow: auto; border-radius: 0;
}
.sfl-code::placeholder { color: var(--sfl-muted); opacity: .8; font: 13px/24px system-ui, sans-serif; }
.sfl-foot {
  min-height: 35px; padding: 7px 15px; color: var(--sfl-muted); font-size: 12px;
  border-top: 1px solid var(--sfl-line); font-variant-numeric: tabular-nums; flex-wrap: wrap;
}
.sfl-status { color: var(--sfl-accent); }
.sfl-comparison {
  padding: 2px 9px; border-radius: 6px; font-weight: 600;
  background: var(--sfl-tint); color: var(--sfl-accent);
}
.sfl-check-head { padding-inline: 18px; }
.sfl-badge { gap: 6px; background: var(--sfl-tint); color: var(--sfl-accent); font-size: 12px; font-weight: 600; padding: 2px 10px; border-radius: 20px; }
.sfl-badge::before { content: ''; width: 6px; height: 6px; background: currentColor; border-radius: 50%; }
.sfl-badge[data-state='write'], .sfl-alerts[data-warning='true'] { color: var(--sfl-amber); background: var(--sfl-warm); }
.sfl-badge[data-state='idle'] { color: var(--sfl-muted); background: var(--sfl-subtle); }
.sfl-count, .sfl-caption { color: var(--sfl-muted); font-size: 13px; }
.sfl-details { padding: 16px 18px; display: grid; gap: 12px; }
.sfl-tables { gap: 14px; align-items: baseline; }
.sfl-caption { flex-shrink: 0; }
.sfl-tags { flex-wrap: wrap; font-size: 13px; color: var(--sfl-muted); min-width: 0; }
.sfl-tag {
  font: 13px/1.6 var(--sfl-mono); color: var(--sfl-text); background: var(--sfl-subtle);
  border: 1px solid var(--sfl-line); border-radius: 5px; padding: 1px 8px; overflow-wrap: anywhere;
}
.sfl-alerts { font-size: 13px; color: var(--sfl-muted); }
.sfl-alerts[data-warning='true'] { border-radius: 8px; padding: 10px 12px; }
.sfl-alerts[data-warning='true'] .sfl-icon { color: inherit; }
.sfl-alerts .sfl-row + .sfl-row { margin-top: 6px; }
@container sfl (max-width: 900px) {
  .sfl-options { justify-content: space-between; width: 100%; }
}
@container sfl (max-width: 720px) {
  .sfl-grid { grid-template-columns: minmax(0, 1fr); }
  .sfl-editor { min-height: clamp(184px, 28vh, 320px); }
}
@container sfl (max-width: 520px) {
  .sfl-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container sfl (max-width: 420px) {
  .sfl-actions { gap: 5px; }
  .sfl-actions .sfl-button { padding-inline: 8px; gap: 4px; }
  .sfl-button .sfl-icon, .sfl-shortcut { display: none; }
  .sfl-pane-head, .sfl-check-head { padding-inline: 12px; }
  .sfl-offline { font-size: 11px; }
}
@media (prefers-reduced-motion: reduce) {
  .sfl *, .sfl *::after { transition: none; animation: none; }
}
`;

export function injectSqlStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = doc.createElement('style');
    style.setAttribute('data-sql-formatter-lite', '');
    style.textContent = css;
    (doc.head || doc.documentElement).appendChild(style);
    sheet = { style, users: 0 };
    sheets.set(doc, sheet);
  }
  sheet.users++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.users === 0) {
      sheet.style.parentNode?.removeChild(sheet.style);
      sheets.delete(doc);
    }
  };
}
