const light = `
  color-scheme: light;
  --kmb-bg: #f6f9f8;
  --kmb-surface: #fff;
  --kmb-ink: #172f29;
  --kmb-muted: #596e68;
  --kmb-line: #dce6e2;
  --kmb-accent: #087653;
  --kmb-on-accent: #fff;
  --kmb-mint: #e3f6ed;
  --kmb-slate: #53667a;
  --kmb-blue: #265fb3;
  --kmb-amber: #90590c;
  --kmb-red: #b73240;
  --kmb-shadow: 0 2px 5px #163d2e09, 0 1px 2px #163d2e06;
`;

const dark = `
  color-scheme: dark;
  --kmb-bg: #101413;
  --kmb-surface: #1c2321;
  --kmb-ink: #e5efec;
  --kmb-muted: #a2b5ae;
  --kmb-line: #34403b;
  --kmb-accent: #62ddb0;
  --kmb-on-accent: #0b281f;
  --kmb-mint: #15392d;
  --kmb-slate: #b0c2d7;
  --kmb-blue: #8ebcff;
  --kmb-amber: #fac671;
  --kmb-red: #ff969d;
  --kmb-shadow: 0 2px 6px #0002;
`;

const css = `
.kmb {
  ${light}
  container: kanban-mini / inline-size;
  width: 100%; min-width: 0; padding: clamp(14px, 2.2vw, 32px);
  background: var(--kmb-bg); color: var(--kmb-ink); border-radius: 18px;
  font: 14px/1.5 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums;
}
@media (prefers-color-scheme: dark) { .kmb { ${dark} } }
:is([data-theme="dark"], [data-theme="obsidian"], .dark) .kmb { ${dark} }
:is([data-theme="light"], [data-theme="jade"], .light) .kmb { ${light} }
.kmb, .kmb *, .kmb *::before, .kmb *::after { box-sizing: border-box; }
.kmb [hidden] { display: none; }
.kmb :is(h2,h3,h4,p,form) { margin: 0; color: inherit; }
.kmb :is(input,select,textarea,button) {
  min-width: 0; margin: 0; font: inherit; color: inherit; line-height: 1.4; letter-spacing: normal;
}
.kmb :is(button,select) { cursor: pointer; touch-action: manipulation; }
.kmb :disabled { cursor: default; opacity: .48; }
.kmb :focus-visible { outline: 3px solid var(--kmb-accent); outline-offset: 2px; }
.kmb .kmb-icon {
  flex: none; display: block; width: 17px; height: 17px; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; pointer-events: none;
}
.kmb .kmb-icon-todo { stroke-dasharray: 3.7 3.37; }
.kmb .kmb-icon-board { width: 26px; height: 26px; fill: currentColor; stroke-width: .8; }
.kmb .kmb-sr {
  position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
}
.kmb :where(.kmb-header,.kmb-identity,.kmb-actions,.kmb-row,.kmb-metric,.kmb-progress-text,.kmb-lane h3) {
  display: flex; align-items: center; gap: 9px;
}
.kmb .kmb-header { justify-content: space-between; flex-wrap: wrap; gap: 14px; }
.kmb .kmb-header .kmb-actions { flex-wrap: wrap; }
.kmb .kmb-templates { width: 126px; }
.kmb .kmb-mark {
  display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px;
  background: var(--kmb-accent); color: var(--kmb-on-accent);
}
.kmb h2 { font-size: 23px; font-weight: 730; letter-spacing: .02em; }
.kmb .kmb-storage { color: var(--kmb-muted); font-size: 12px; margin-inline-start: 4px; }
.kmb .kmb-storage::before {
  content: ''; display: inline-block; width: 6px; height: 6px; margin: 0 6px 2px 0;
  border-radius: 50%; background: var(--kmb-accent);
}
.kmb .kmb-button, .kmb .kmb-input, .kmb .kmb-select select {
  appearance: none; border: 1px solid var(--kmb-line); border-radius: 10px; min-height: 44px;
  background: var(--kmb-surface); box-shadow: var(--kmb-shadow); padding: 0 13px;
}
.kmb .kmb-button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px; white-space: nowrap;
  font-size: 13px; font-weight: 560; transition: transform .15s ease, opacity .15s ease;
}
.kmb .kmb-button:enabled:hover { border-color: var(--kmb-accent); color: var(--kmb-accent); }
.kmb .kmb-button:enabled:active { transform: scale(.97); }
.kmb .kmb-primary, .kmb .kmb-primary:enabled:hover {
  background: var(--kmb-accent); border-color: var(--kmb-accent); color: var(--kmb-on-accent);
}
.kmb .kmb-primary:enabled:hover { opacity: .9; }
.kmb .kmb-danger:enabled:hover { color: var(--kmb-red); border-color: var(--kmb-red); }
.kmb .kmb-todo { --lane: var(--kmb-slate); }
.kmb .kmb-doing { --lane: var(--kmb-blue); }
.kmb .kmb-done { --lane: var(--kmb-accent); }
.kmb .kmb-summary {
  display: grid; grid-template-columns: minmax(200px, 1.6fr) repeat(3, 1fr); align-items: center;
  padding: 18px 0; margin: 22px 0 18px; border: 1px solid var(--kmb-line); border-radius: 15px;
  background: linear-gradient(105deg, var(--kmb-mint), var(--kmb-surface) 62%);
}
.kmb .kmb-completion { padding: 0 clamp(16px, 3cqi, 38px); }
.kmb .kmb-progress-text { justify-content: space-between; color: var(--kmb-accent); font-weight: 600; }
.kmb .kmb-progress-text strong { font-size: 22px; line-height: 1.2; }
.kmb .kmb-track { height: 7px; margin-top: 10px; border-radius: 8px; background: var(--kmb-line); overflow: hidden; }
.kmb .kmb-fill {
  height: 100%; background: var(--kmb-accent); border-radius: inherit;
  transform-origin: left; transform: scaleX(0); transition: transform .24s ease;
}
.kmb .kmb-metric { justify-content: center; border-inline-start: 1px solid var(--kmb-line); color: var(--kmb-muted); }
.kmb .kmb-metric strong { font-size: 24px; font-weight: 660; color: var(--kmb-ink); }
.kmb .kmb-metric .kmb-icon, .kmb .kmb-lane h3 .kmb-icon { color: var(--lane); width: 19px; height: 19px; }
.kmb .kmb-tools { display: grid; grid-template-columns: minmax(470px, 1.6fr) minmax(310px, 1fr); gap: 22px; }
.kmb .kmb-composer, .kmb .kmb-filters { display: flex; min-width: 0; gap: 8px; }
.kmb .kmb-input { width: 100%; }
.kmb .kmb-input::placeholder { color: var(--kmb-muted); opacity: .85; }
.kmb .kmb-input[aria-invalid="true"] { border-color: var(--kmb-red); }
.kmb .kmb-search { position: relative; min-width: 0; flex: 1; }
.kmb .kmb-search .kmb-input { padding-inline-start: 38px; }
.kmb .kmb-search .kmb-icon, .kmb .kmb-select .kmb-icon {
  position: absolute; top: 50%; left: 12px; transform: translateY(-50%); color: var(--kmb-muted);
}
.kmb .kmb-select { position: relative; flex: none; }
.kmb .kmb-select select { padding-inline: 35px 30px; width: 100%; font-size: 13px; }
.kmb .kmb-select .kmb-icon-down { left: auto; right: 10px; width: 14px; }
.kmb [data-priority="high"] { --priority: var(--kmb-red); }
.kmb [data-priority="medium"] { --priority: var(--kmb-amber); }
.kmb [data-priority="low"] { --priority: var(--kmb-blue); }
.kmb .kmb-select .kmb-icon-flag { color: var(--priority); }
.kmb .kmb-notice:not(:empty) { margin-top: 12px; color: var(--kmb-muted); }
.kmb .kmb-manual { display: flex; align-items: start; gap: 10px; margin-top: 10px; }
.kmb textarea.kmb-input { padding-block: 10px; min-height: 105px; resize: vertical; }
.kmb .kmb-columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-top: 20px; }
.kmb .kmb-lane {
  padding: 12px; min-width: 0; min-height: 298px; border: 1px solid var(--kmb-line); border-radius: 15px;
  background: color-mix(in srgb, var(--lane) 5%, var(--kmb-bg));
}
.kmb .kmb-lane h3 { flex-wrap: wrap; margin: 4px 4px 15px; font-weight: 650; font-size: 15px; }
.kmb .kmb-count {
  min-width: 24px; padding: 2px 8px; text-align: center; font-size: 13px; border-radius: 20px;
  color: var(--lane); background: color-mix(in srgb, var(--lane) 11%, transparent);
}
.kmb .kmb-wip {
  margin-inline-start: auto; padding: 3px 8px; border-radius: 7px;
  color: var(--kmb-muted); font-size: 12px; font-weight: 560; white-space: nowrap;
}
.kmb .kmb-wip[data-exceeded="true"], .kmb .kmb-wip-tip:not(:empty) {
  background: color-mix(in srgb, var(--kmb-amber) 10%, transparent); color: var(--kmb-amber);
}
.kmb .kmb-wip-tip:not(:empty) { margin: -4px 0 12px; padding: 8px 10px; font-size: 13px; border-radius: 8px; }
.kmb .kmb-list { display: grid; gap: 11px; grid-template-columns: minmax(0, 1fr); }
.kmb .kmb-empty {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px;
  min-height: 218px; color: var(--kmb-muted); font-size: 13px;
}
.kmb .kmb-sheet {
  position: relative; width: 70px; height: 50px; isolation: isolate; color: var(--lane);
  border-radius: 9px; background: color-mix(in srgb, var(--lane) 14%, transparent); transform: rotate(-8deg);
}
.kmb .kmb-sheet::before {
  content: ''; position: absolute; inset: 6px -5px -6px 5px; border-radius: inherit; transform: rotate(8deg);
  background: var(--kmb-surface); border: 1px solid var(--kmb-line); box-shadow: var(--kmb-shadow);
}
.kmb .kmb-sheet::after {
  content: ''; position: absolute; top: 26px; left: 36px; width: 27px; height: 3px; border-radius: 5px;
  background: currentColor; box-shadow: 0 8px; opacity: .28; transform: rotate(8deg);
}
.kmb .kmb-sheet .kmb-icon { position: absolute; top: 19px; left: 13px; transform: rotate(8deg); }
.kmb .kmb-card {
  min-width: 0; padding: 8px 14px 10px; border: 1px solid var(--kmb-line); border-radius: 12px;
  background: var(--kmb-surface); box-shadow: var(--kmb-shadow); overflow-wrap: anywhere;
}
.kmb .kmb-row { gap: 0; margin-inline-end: -8px; }
.kmb .kmb-row .kmb-select { margin-inline-end: auto; color: var(--priority); }
.kmb .kmb-row .kmb-select select {
  position: relative; z-index: 1; padding-inline: 30px 25px; background: transparent; box-shadow: none;
  font-size: 12px; font-weight: 600; border: 0;
}
.kmb .kmb-row .kmb-select option { background: var(--kmb-surface); color: var(--kmb-ink); }
.kmb .kmb-row .kmb-select::before {
  content: ''; position: absolute; inset: 8px 0; border-radius: 7px; background: currentColor; opacity: .1;
}
.kmb .kmb-row .kmb-select .kmb-icon { left: 9px; width: 15px; }
.kmb .kmb-row .kmb-select .kmb-icon-down { left: auto; right: 7px; color: inherit; }
.kmb .kmb-quiet { width: 44px; padding: 0; color: var(--kmb-muted); border: 0; box-shadow: none; background: none; }
.kmb .kmb-card h4 { font-size: 16px; font-weight: 620; margin: 5px 0 12px; }
.kmb .kmb-done h4 { text-decoration: line-through; color: var(--kmb-muted); }
.kmb .kmb-card p { font-size: 13px; white-space: pre-wrap; line-height: 1.65; color: var(--kmb-muted); margin: -4px 0 12px; }
.kmb .kmb-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 12px; }
.kmb .kmb-tags span { font-size: 12px; padding: 3px 7px; border-radius: 6px; background: var(--kmb-bg); color: var(--kmb-muted); }
.kmb .kmb-nav { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding-top: 10px; border-top: 1px solid var(--kmb-line); }
.kmb .kmb-nav .kmb-button { background: var(--kmb-bg); box-shadow: none; padding: 0 4px; }
.kmb .kmb-dialog {
  width: min(400px, 92vw); padding: 23px; color: inherit; border: 1px solid var(--kmb-line);
  border-radius: 16px; background: var(--kmb-surface); box-shadow: 0 20px 65px #0003;
}
.kmb .kmb-dialog::backdrop { background: #071b1766; }
.kmb .kmb-editor { display: grid; gap: 14px; }
.kmb .kmb-editor label { display: grid; gap: 6px; }
.kmb .kmb-error { color: var(--kmb-red); }
.kmb .kmb-error:empty { display: none; }
.kmb .kmb-editor .kmb-actions { justify-content: end; }

@container kanban-mini (max-width: 960px) {
  .kmb .kmb-header .kmb-actions { width: 100%; }
  .kmb .kmb-header .kmb-button { flex: 1 0 auto; padding: 0 8px; }
}
@container kanban-mini (max-width: 860px) {
  .kmb .kmb-tools { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .kmb .kmb-columns { gap: 10px; }
  .kmb .kmb-lane { padding: 9px; }
}
@container kanban-mini (max-width: 760px) {
  .kmb .kmb-columns { grid-template-columns: minmax(0, 1fr); }
  .kmb .kmb-lane { min-height: 0; padding: 12px; }
  .kmb .kmb-empty { min-height: 80px; flex-direction: row; }
  .kmb .kmb-sheet { transform: scale(.78) rotate(-8deg); }
}
@container kanban-mini (max-width: 650px) {
  .kmb .kmb-header .kmb-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .kmb .kmb-templates { width: 100%; grid-column: 1 / -1; }
}
@container kanban-mini (max-width: 580px) {
  .kmb .kmb-summary { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 15px 0; margin: 16px 0; padding: 14px 0; }
  .kmb .kmb-completion { grid-column: 1 / -1; }
  .kmb .kmb-metric { gap: 5px; font-size: 12px; }
  .kmb .kmb-completion + .kmb-metric { border: 0; }
  .kmb .kmb-metric strong { font-size: 18px; }
  .kmb .kmb-metric .kmb-icon { width: 15px; height: 15px; }
  .kmb .kmb-composer { flex-wrap: wrap; }
  .kmb .kmb-composer .kmb-input { flex-basis: 100%; }
  .kmb .kmb-composer .kmb-primary { flex: 1; }
  .kmb .kmb-input { font-size: 16px; }
}
@container kanban-mini (max-width: 320px) {
  .kmb .kmb-metric .kmb-icon, .kmb .kmb-header .kmb-button .kmb-icon { display: none; }
  .kmb .kmb-filters { flex-direction: column; }
}
@media (prefers-reduced-motion: reduce) {
  .kmb .kmb-button, .kmb .kmb-fill { transition: none; }
  .kmb .kmb-button:enabled:active { transform: none; }
}
`;

const documents = new WeakMap();

export function injectKanbanStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-kanban-mini-board', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).append(style);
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
