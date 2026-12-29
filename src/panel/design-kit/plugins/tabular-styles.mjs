const documents = new WeakMap();

const light = `
  color-scheme: light;
  --cj-bg: #f4f8f7; --cj-card: #fff; --cj-soft: #f2f6f5; --cj-line: #dce6e2;
  --cj-ink: #172e29; --cj-text: #405952; --cj-dim: #627771; --cj-hint: #7a8d87;
  --cj-green: #04785c; --cj-primary: #05775b; --cj-on: #fff; --cj-tint: #def5eb;
  --cj-rail: #c0cec9; --cj-fill: #23ac83; --cj-error: #b93836;
  --cj-shadow: 0 2px 5px #173e3006, 0 1px 2px #173e3005;
`;

const dark = `
  color-scheme: dark;
  --cj-bg: #101514; --cj-card: #191f1e; --cj-soft: #202926; --cj-line: #303d39;
  --cj-ink: #edf6f2; --cj-text: #c8d7d2; --cj-dim: #9aafa8; --cj-hint: #82968f;
  --cj-green: #62dfb7; --cj-primary: #43d5a5; --cj-on: #092b21; --cj-tint: #163d32;
  --cj-rail: #53635e; --cj-fill: #39c799; --cj-error: #ff9993;
  --cj-shadow: 0 2px 4px #0002;
`;

const css = `
.cjwb {
  ${light}
  display: block; width: 100%; min-width: 0; container-type: inline-size;
  font: 14px/1.5 system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left; color: var(--cj-ink); font-variant-numeric: tabular-nums;
}
@media (prefers-color-scheme: dark) { .cjwb { ${dark} } }
:is([data-theme='light'], [data-theme='jade'], [data-theme='emerald'], .light) .cjwb { ${light} }
:is([data-theme='dark'], [data-theme='obsidian'], .dark) .cjwb { ${dark} }
.cjwb *, .cjwb *::before, .cjwb *::after { box-sizing: border-box; }
.cjwb [hidden] { display: none !important; }
.cjwb h2, .cjwb h3 { margin: 0; color: var(--cj-ink); font-size: 14px; font-weight: 650; line-height: 1.4; }
.cjwb .cj-title { font-size: 20px; letter-spacing: -.35px; }
.cjwb svg {
  flex: none; width: 16px; height: 16px; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}
.cjwb :is(button, input, select, textarea) { font: inherit; color: inherit; margin: 0; }
.cjwb :is(button, input, select, textarea):focus-visible { outline: 2px solid var(--cj-fill); outline-offset: 2px; }
.cjwb .cj-shell { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 22px; background: var(--cj-bg); border-radius: 16px; }
.cjwb :is(.cj-head, .cj-tools, .cj-bar, .cj-foot, .cj-column) {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
.cjwb :is(.cj-group, .cj-private, .cj-settings, .cj-actions, .cj-option, .cj-modes, .cj-sql-options) {
  display: flex; align-items: center; gap: 9px;
}
.cjwb .cj-mark {
  width: 36px; height: 36px; border-radius: 11px; display: grid; place-items: center;
  background: var(--cj-primary); color: var(--cj-on); margin-right: 2px;
}
.cjwb .cj-mark svg { width: 23px; height: 23px; stroke-width: 2; }
.cjwb .cj-private { color: var(--cj-green); font-size: 12px; gap: 5px; }
.cjwb .cj-tools { flex-wrap: wrap; gap: 12px; }
.cjwb .cj-modes { padding: 4px; gap: 3px; border-radius: 10px; background: var(--cj-line); }
.cjwb .cj-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  appearance: none; border: 0; background: transparent; cursor: pointer; border-radius: 7px;
  padding: 7px 9px; line-height: 18px; font-size: 13px; font-weight: 550; white-space: nowrap;
  color: var(--cj-text); transition: transform .14s ease, opacity .14s ease;
}
.cjwb .cj-btn:enabled:hover { background: var(--cj-soft); color: var(--cj-green); }
.cjwb .cj-btn:enabled:active { transform: translateY(1px); }
.cjwb .cj-btn:disabled { opacity: .48; cursor: default; }
.cjwb .cj-btn[aria-pressed='true'] { color: var(--cj-green); background: var(--cj-tint); }
.cjwb .cj-modes .cj-btn { flex: 1; padding: 8px 15px; }
.cjwb .cj-modes .cj-btn[aria-pressed='true'] { background: var(--cj-card); color: var(--cj-green); box-shadow: 0 1px 3px #0a34261a; }
.cjwb .cj-primary, .cjwb .cj-primary:enabled:hover { background: var(--cj-primary); color: var(--cj-on); padding-inline: 12px; }
.cjwb .cj-primary:enabled:hover { opacity: .88; }
.cjwb .cj-settings { flex-wrap: wrap; gap: 12px 20px; font-size: 13px; color: var(--cj-text); }
.cjwb .cj-option { gap: 7px; cursor: pointer; white-space: nowrap; }
.cjwb :is(.cj-select, .cj-table-name, .cj-filter) {
  border: 1px solid var(--cj-line); border-radius: 7px; padding: 5px 9px;
  min-height: 33px; background: var(--cj-card); color: var(--cj-ink);
}
.cjwb .cj-select { cursor: pointer; }
.cjwb .cj-switch {
  appearance: none; cursor: pointer; border: 0; background: var(--cj-rail); padding: 3px;
  border-radius: 18px; width: 32px; height: 19px; display: block;
}
.cjwb .cj-switch::before {
  content: ''; display: block; width: 13px; height: 13px; background: #fff; border-radius: 50%;
  box-shadow: 0 1px 3px #0002; transition: transform .16s ease;
}
.cjwb .cj-switch:checked { background: var(--cj-primary); }
.cjwb .cj-switch:checked::before { transform: translateX(13px); background: var(--cj-on); }
.cjwb .cj-editors { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.cjwb .cj-card {
  min-width: 0; border: 1px solid var(--cj-line); background: var(--cj-card); border-radius: 13px;
  box-shadow: var(--cj-shadow); overflow: hidden;
}
.cjwb .cj-editor { display: flex; flex-direction: column; }
.cjwb .cj-editor:focus-within { border-color: var(--cj-fill); }
.cjwb .cj-bar { min-height: 55px; padding: 10px 14px 10px 17px; border-bottom: 1px solid var(--cj-line); flex-wrap: wrap; }
.cjwb .cj-tag, .cjwb .cj-type {
  font-size: 11px; line-height: 18px; padding: 1px 6px; font-weight: 600;
  color: var(--cj-green); background: var(--cj-tint); border-radius: 5px;
}
.cjwb .cj-actions { flex-wrap: wrap; gap: 4px; }
.cjwb .cj-actions .cj-btn:not(.cj-primary) { padding-inline: 7px; }
.cjwb .cj-text {
  width: 100%; flex: 1 0 232px; min-height: 0; border: none; resize: none; padding: 16px;
  font: 13px/1.8 ui-monospace, 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  background: transparent; color: var(--cj-ink); tab-size: 4; border-radius: 0; white-space: pre;
}
.cjwb .cj-text:focus-visible { outline-offset: -2px; }
.cjwb .cj-text::placeholder { color: var(--cj-hint); opacity: 1; }
.cjwb .cj-sql-options { padding: 9px 16px; background: var(--cj-soft); color: var(--cj-dim); font-size: 12px; flex-wrap: wrap; }
.cjwb .cj-table-name { width: 125px; }
.cjwb .cj-foot { font-size: 12px; color: var(--cj-dim); padding: 9px 16px; border-top: 1px solid var(--cj-line); }
.cjwb .cj-foot > :last-child { flex: none; }
.cjwb .cj-status { overflow-wrap: anywhere; }
.cjwb .cj-status::before { display: inline-block; content: ''; width: 6px; height: 6px; background: currentColor; border-radius: 50%; margin: 0 7px 2px 0; }
.cjwb .cj-status[data-state='ok'], .cjwb .cj-preview .cj-group svg { color: var(--cj-green); }
.cjwb .cj-status[data-state='error'] { color: var(--cj-error); }
.cjwb .cj-summary { color: var(--cj-dim); font-size: 12px; }
.cjwb .cj-filter { width: 164px; font-size: 13px; margin-right: 5px; }
.cjwb .cj-filter::placeholder { color: var(--cj-dim); }
.cjwb .cj-preview .cj-text { display: block; height: 130px; border-bottom: 1px solid var(--cj-line); }
.cjwb .cj-scroll { max-height: 365px; overflow: auto; }
.cjwb .cj-empty { display: flex; gap: 10px; flex-direction: column; align-items: center; padding: 36px 12px; color: var(--cj-dim); font-size: 13px; text-align: center; }
.cjwb .cj-empty svg { width: 30px; height: 30px; stroke-width: 1.3; opacity: .65; }
.cjwb table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; color: var(--cj-text); }
.cjwb :is(th, td) {
  text-align: left; padding: 10px 16px; white-space: pre; max-width: 330px;
  text-overflow: ellipsis; overflow: hidden; border: 0; border-bottom: 1px solid var(--cj-line);
}
.cjwb th { position: sticky; top: 0; background: var(--cj-soft); color: var(--cj-ink); font-weight: 600; }
.cjwb tbody tr:last-child td { border-bottom: none; }
.cjwb tbody tr:hover { background: var(--cj-soft); }
.cjwb .cj-index { text-align: center; font-size: 12px; width: 48px; color: var(--cj-dim); border-right: 1px solid var(--cj-line); }
.cjwb .cj-column-name {
  position: relative; padding: 1px 19px 1px 0; border: 0; background: transparent; cursor: pointer;
  text-align: left; overflow: hidden; text-overflow: ellipsis; max-width: 235px; white-space: nowrap;
}
.cjwb .cj-column-name::after { content: '↕'; position: absolute; right: 1px; color: var(--cj-dim); }
.cjwb .cj-column-name:hover, .cjwb [aria-sort] .cj-column-name { color: var(--cj-green); }
.cjwb [aria-sort='ascending'] .cj-column-name::after { content: '↑'; color: inherit; }
.cjwb [aria-sort='descending'] .cj-column-name::after { content: '↓'; color: inherit; }
.cjwb .cj-type { font-size: 11px; font-weight: 500; }
.cjwb .cj-stat { margin-top: 5px; font-size: 12px; color: var(--cj-dim); font-weight: 400; }
.cjwb .cj-track { height: 3px; margin: 7px 0 2px; background: var(--cj-line); border-radius: 3px; overflow: hidden; }
.cjwb .cj-fill { height: 100%; background: var(--cj-fill); }
.cjwb [data-hide-stats='true'] :is(.cj-stat, .cj-type) { display: none; }
@container (max-width: 800px) {
  .cjwb .cj-shell { gap: 12px; padding: 14px; }
  .cjwb .cj-editors { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .cjwb .cj-text { flex-basis: 178px; }
  .cjwb .cj-modes, .cjwb .cj-settings { width: 100%; }
  .cjwb .cj-settings { justify-content: space-between; }
}
@container (max-width: 470px) {
  .cjwb .cj-shell { padding: 10px; }
  .cjwb .cj-title { font-size: 16px; }
  .cjwb .cj-mark { width: 29px; height: 29px; }
  .cjwb .cj-private { gap: 3px; font-size: 11px; }
  .cjwb .cj-bar { padding: 8px 10px; gap: 5px; min-height: 48px; }
  .cjwb .cj-group, .cjwb .cj-option { gap: 5px; }
  .cjwb .cj-settings { gap: 10px; font-size: 12px; }
  .cjwb .cj-settings .cj-option:first-child { width: 100%; }
  .cjwb .cj-select { flex: 1; }
  .cjwb .cj-actions .cj-btn, .cjwb .cj-modes .cj-btn { padding-inline: 6px; font-size: 12px; }
  .cjwb .cj-preview .cj-group { flex-wrap: wrap; }
  .cjwb .cj-preview .cj-actions { width: 100%; }
  .cjwb .cj-filter { flex: 1; min-width: 95px; width: 0; }
  .cjwb .cj-editor .cj-actions svg { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .cjwb .cj-btn, .cjwb .cj-switch::before { transition: none; }
  .cjwb .cj-btn:enabled:active { transform: none; }
}
`;

export function injectTabularStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-csv-json-workbench', '');
    style.textContent = css;
    doc.head.appendChild(style);
    entry = { style, count: 0 };
    documents.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.style.remove();
      documents.delete(doc);
    }
  };
}
