const sheets = new WeakMap();

// Each group defines the same foreground / background pair on both its filter and cards.
const dark = `
  color-scheme: dark;
  --hrf-canvas: #101516;
  --hrf-surface: #191f21;
  --hrf-soft: #232b2d;
  --hrf-line: #303a3c;
  --hrf-ink: #eef5f3;
  --hrf-body: #c0cdcb;
  --hrf-muted: #9bafad;
  --hrf-faint: #829694;
  --hrf-accent: #61dbb5;
  --hrf-tint: #143b32;
  --hrf-ring: #2a7963;
  --hrf-on: #26ae84;
  --hrf-star: #f8bd56;
  --hrf-info: #b8c9e2; --hrf-info-bg: #2b3647;
  --hrf-ok: #6cdfb3; --hrf-ok-bg: #163c31;
  --hrf-redirect: #83cafa; --hrf-redirect-bg: #19364b;
  --hrf-client: #ffc36c; --hrf-client-bg: #442f18;
  --hrf-server: #ffa1a1; --hrf-server-bg: #49272c;
  --hrf-shadow: 0 2px 4px #0002;
`;

const css = `
.hrf-app {
  color-scheme: light;
  --hrf-canvas: #f5f8f7;
  --hrf-surface: #fff;
  --hrf-soft: #eff4f3;
  --hrf-line: #dce6e2;
  --hrf-ink: #152c28;
  --hrf-body: #475d59;
  --hrf-muted: #607570;
  --hrf-faint: #879c96;
  --hrf-accent: #00785c;
  --hrf-tint: #e1f6ee;
  --hrf-ring: #87cdb7;
  --hrf-on: #008767;
  --hrf-star: #d7860a;
  --hrf-info: #4b6482; --hrf-info-bg: #e9eff7;
  --hrf-ok: #007852; --hrf-ok-bg: #dcf7eb;
  --hrf-redirect: #106da9; --hrf-redirect-bg: #e1f3ff;
  --hrf-client: #a25809; --hrf-client-bg: #fff0d8;
  --hrf-server: #bb3946; --hrf-server-bg: #ffe7e8;
  --hrf-shadow: 0 2px 4px rgb(19 61 48 / 4%);
  --hrf-mono: ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace;
  container: http-ref / inline-size;
  color: var(--hrf-ink);
  background: var(--hrf-canvas);
  font: 14px/1.55 system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left;
  width: 100%;
  min-width: 0;
  height: 100%;
  overflow: auto;
  scrollbar-color: var(--hrf-line) transparent;
}
@media (prefers-color-scheme: dark) {
  .hrf-app:not(:is([data-theme='light'], [data-theme='jade'], [data-color-scheme='light'], .light) *) { ${dark} }
}
:is([data-theme='dark'], [data-theme='obsidian'], [data-color-scheme='dark'], .dark) .hrf-app { ${dark} }
.hrf-app, .hrf-app * { box-sizing: border-box; }
.hrf-app [hidden] { display: none !important; }
.hrf-app :is(h2, h3, p, pre) { margin: 0; }
.hrf-app button, .hrf-app input {
  font: inherit;
  color: inherit;
  border: 0;
  border-radius: 0;
  background: transparent;
  margin: 0;
  padding: 0;
  appearance: none;
  box-shadow: none;
}
.hrf-app button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex: none;
  cursor: pointer;
  border-radius: 8px;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  transition: transform 120ms ease;
}
.hrf-app button:active { transform: scale(.97); }
.hrf-app button:focus-visible { outline: 2px solid var(--hrf-accent); outline-offset: -2px; }
.hrf-icon {
  width: 18px;
  height: 18px;
  flex: none;
  pointer-events: none;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.hrf-workspace { width: 100%; max-width: 1440px; margin: auto; padding: 26px 32px 36px; }
.hrf-heading, .hrf-tabs, .hrf-search, .hrf-filters, .hrf-groups, .hrf-card-head, .hrf-actions, .hrf-subtitle {
  display: flex;
  align-items: center;
}
.hrf-heading { gap: 12px; margin-bottom: 20px; flex-wrap: wrap; }
.hrf-logo {
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border-radius: 11px;
  background: linear-gradient(140deg, #0ba67c, #007659);
  box-shadow: 0 3px 8px #03765324, inset 0 1px 1px #ffffff40;
  color: white;
}
.hrf-logo .hrf-icon { width: 26px; height: 26px; stroke-width: 2.3; }
.hrf-heading .hrf-title { font-size: 22px; line-height: 1.3; font-weight: 700; letter-spacing: -.4px; }
.hrf-offline { display: inline-flex; align-items: center; gap: 6px; color: var(--hrf-muted); font-size: 12px; }
.hrf-offline::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #19b583; }
.hrf-tools { display: flex; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.hrf-tools button {
  padding: 7px 11px;
  gap: 8px;
  background: var(--hrf-surface);
  border: 1px solid var(--hrf-line);
  box-shadow: var(--hrf-shadow);
  color: var(--hrf-body);
}
.hrf-tools .hrf-export { color: var(--hrf-accent); min-width: 126px; }
.hrf-tools .hrf-export:disabled { opacity: .5; cursor: not-allowed; transform: none; }
.hrf-tools .hrf-export:enabled:hover { background: var(--hrf-tint); border-color: var(--hrf-ring); }
.hrf-manual { margin-bottom: 14px; }
.hrf-markdown {
  display: block;
  width: 100%;
  height: 150px;
  resize: vertical;
  border: 1px solid var(--hrf-ring);
  background: var(--hrf-surface);
  color: var(--hrf-ink);
  padding: 10px;
  border-radius: 8px;
  font: 12px/1.6 var(--hrf-mono);
}
.hrf-count {
  min-width: 21px;
  padding: 2px 6px;
  border-radius: 6px;
  color: var(--hrf-muted);
  background: var(--hrf-soft);
  font: 600 12px/16px var(--hrf-mono);
  text-align: center;
}
.hrf-tabs {
  gap: 24px;
  border-bottom: 1px solid var(--hrf-line);
  overflow-x: auto;
  scrollbar-width: thin;
}
.hrf-tabs .hrf-tab {
  position: relative;
  color: var(--hrf-muted);
  gap: 8px;
  border-radius: 0;
  font-size: 14px;
  font-weight: 600;
  padding: 11px 5px 14px;
}
.hrf-tab[aria-selected='true'], .hrf-tabs .hrf-tab:hover { color: var(--hrf-accent); }
.hrf-tab[aria-selected='true']::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 3px;
  border-radius: 3px 3px 0 0;
  background: var(--hrf-on);
}
.hrf-tab[aria-selected='true'] .hrf-count { color: var(--hrf-accent); background: var(--hrf-tint); }
.hrf-search {
  background: var(--hrf-surface);
  color: var(--hrf-muted);
  margin-top: 21px;
  padding: 0 15px;
  gap: 11px;
  height: 48px;
  box-shadow: var(--hrf-shadow);
  border: 1px solid var(--hrf-line);
  border-radius: 11px;
}
.hrf-search:focus-within { border-color: var(--hrf-accent); box-shadow: 0 0 0 3px var(--hrf-tint); }
.hrf-search > .hrf-icon { width: 20px; height: 20px; }
.hrf-search .hrf-input { flex: 1; min-width: 0; height: 100%; color: var(--hrf-ink); outline: none; }
.hrf-input::placeholder { color: var(--hrf-muted); opacity: .9; }
.hrf-input::-webkit-search-cancel-button { display: none; }
.hrf-search .hrf-clear { width: 28px; height: 28px; }
.hrf-shortcut {
  font: 13px/21px var(--hrf-mono);
  text-align: center;
  width: 23px;
  background: var(--hrf-canvas);
  border: 1px solid var(--hrf-line);
  border-radius: 5px;
}
.hrf-results { font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.hrf-filters { justify-content: space-between; gap: 10px; margin: 15px 0 20px; flex-wrap: wrap; }
.hrf-groups { gap: 8px; flex-wrap: wrap; }
.hrf-app [data-group='1xx'] { --tone: var(--hrf-info); --wash: var(--hrf-info-bg); }
.hrf-app [data-group='2xx'] { --tone: var(--hrf-ok); --wash: var(--hrf-ok-bg); }
.hrf-app [data-group='3xx'] { --tone: var(--hrf-redirect); --wash: var(--hrf-redirect-bg); }
.hrf-app [data-group='4xx'] { --tone: var(--hrf-client); --wash: var(--hrf-client-bg); }
.hrf-app [data-group='5xx'] { --tone: var(--hrf-server); --wash: var(--hrf-server-bg); }
.hrf-groups .hrf-group {
  border: 1px solid var(--hrf-line);
  padding: 6px 12px;
  background: var(--hrf-surface);
  color: var(--hrf-body);
  border-radius: 20px;
}
.hrf-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--tone); }
.hrf-family { font: 600 13px/1.4 var(--hrf-mono); }
.hrf-app :is(.hrf-group, .hrf-favorites):hover { border-color: var(--hrf-ring); }
.hrf-app :is(.hrf-group, .hrf-favorites)[aria-pressed='true'] {
  color: var(--hrf-accent);
  background: var(--hrf-tint);
  border-color: var(--hrf-ring);
}
.hrf-app .hrf-retry { color: var(--hrf-body); padding: 5px 1px; gap: 8px; }
.hrf-switch { border-radius: 20px; width: 31px; height: 18px; padding: 3px; background: var(--hrf-faint); }
.hrf-switch::before {
  content: '';
  display: block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: white;
  transition: transform 140ms ease;
}
.hrf-retry[aria-checked='true'] .hrf-switch { background: var(--hrf-on); }
.hrf-retry[aria-checked='true'] .hrf-switch::before { transform: translateX(13px); }
.hrf-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: start; }
.hrf-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: 13px;
  padding: 17px 18px 10px;
  border: 1px solid var(--hrf-line);
  box-shadow: var(--hrf-shadow);
  background: var(--hrf-surface);
  cursor: pointer;
  overflow-wrap: anywhere;
}
.hrf-card:hover, .hrf-card:focus-within { border-color: var(--hrf-ring); }
.hrf-card-head { gap: 12px; }
.hrf-badge {
  padding: 0 11px;
  min-width: 62px;
  height: 44px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  font: 700 21px/1 var(--hrf-mono);
  letter-spacing: -.5px;
  background: var(--wash, var(--hrf-tint));
  color: var(--tone, var(--hrf-accent));
  flex: none;
}
.hrf-card[data-group='header'] .hrf-badge { font-family: inherit; font-size: 13px; font-weight: 600; letter-spacing: 0; }
.hrf-card[data-group='mime'] .hrf-badge, .hrf-card[data-group='port'] .hrf-badge { font-size: 17px; }
.hrf-caption { min-width: 0; flex: 1; }
.hrf-card .hrf-name { font-size: 16px; font-weight: 650; line-height: 1.35; color: var(--hrf-ink); }
.hrf-subtitle { font-size: 12px; line-height: 18px; gap: 9px; margin-top: 3px; color: var(--hrf-muted); flex-wrap: wrap; }
.hrf-retryable { display: inline-flex; align-items: center; gap: 3px; color: var(--hrf-accent); }
.hrf-retryable .hrf-icon { width: 13px; height: 13px; }
.hrf-card .hrf-star { width: 32px; height: 32px; align-self: flex-start; margin: -4px -6px 0 0; color: var(--hrf-faint); }
.hrf-star .hrf-icon { width: 19px; height: 19px; }
.hrf-star:hover, .hrf-clear:hover { background: var(--hrf-soft); }
.hrf-app :is(.hrf-star:hover, .hrf-star[aria-pressed='true']) { color: var(--hrf-star); }
.hrf-app :is(.hrf-star, .hrf-favorites)[aria-pressed='true'] .hrf-icon { fill: currentColor; }
.hrf-card .hrf-summary {
  margin: 13px 0 12px;
  min-height: 3.2em;
  color: var(--hrf-body);
  font-size: 13px;
  line-height: 1.6;
}
.hrf-card[data-group='mime'] .hrf-summary { font-family: var(--hrf-mono); }
.hrf-actions { justify-content: space-between; border-top: 1px solid var(--hrf-soft); padding-top: 7px; margin-top: auto; }
.hrf-actions button { font-size: 12px; padding: 6px; gap: 5px; }
.hrf-actions .hrf-expand { color: var(--hrf-muted); margin-left: -6px; }
.hrf-actions :is(.hrf-copy, .hrf-curl, .hrf-close-export) { color: var(--hrf-accent); margin-right: -6px; }
.hrf-actions button:hover { color: var(--hrf-accent); background: var(--hrf-tint); }
.hrf-actions .hrf-icon { width: 15px; height: 15px; transition: transform 150ms ease; }
.hrf-expand[aria-expanded='true'] .hrf-icon { transform: rotate(180deg); }
.hrf-details { cursor: text; animation: hrf-reveal 140ms ease-out; padding: 7px 0; }
.hrf-details .hrf-tip { font-size: 13px; line-height: 1.7; color: var(--hrf-body); }
.hrf-details .hrf-actions, .hrf-manual .hrf-actions { border: 0; font-size: 12px; color: var(--hrf-muted); }
.hrf-details .hrf-actions + .hrf-code { margin-top: 4px; }
.hrf-details .hrf-code {
  margin-top: 10px;
  background: var(--hrf-soft);
  color: var(--hrf-ink);
  padding: 10px 12px;
  border-radius: 8px;
  font: 12px/1.7 var(--hrf-mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
@keyframes hrf-reveal { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: none; } }
.hrf-empty { grid-column: 1 / -1; display: grid; justify-items: center; gap: 12px; padding: 64px 0; color: var(--hrf-muted); }
.hrf-empty .hrf-icon { width: 30px; height: 30px; }
.hrf-empty .hrf-reset { color: var(--hrf-accent); padding: 6px 12px; background: var(--hrf-tint); }
@container http-ref (max-width: 1060px) {
  .hrf-workspace { padding: 22px; }
  .hrf-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 13px; }
  .hrf-groups { gap: 6px; }
  .hrf-groups .hrf-group { padding: 6px 9px; }
}
@container http-ref (max-width: 720px) {
  .hrf-workspace { padding: 17px; }
  .hrf-tabs { gap: 15px; }
  .hrf-tabs .hrf-tab { gap: 5px; }
  .hrf-tab .hrf-count, .hrf-shortcut { display: none; }
  .hrf-filters { margin: 12px 0 15px; }
  .hrf-card { padding: 15px 15px 9px; }
  .hrf-card-head { gap: 9px; }
}
@container http-ref (max-width: 630px) {
  .hrf-grid { grid-template-columns: minmax(0, 1fr); gap: 11px; }
  .hrf-heading { margin-bottom: 12px; gap: 8px; }
  .hrf-offline, .hrf-tab .hrf-icon { display: none; }
  .hrf-heading .hrf-title { font-size: 19px; }
  .hrf-tabs { justify-content: space-between; gap: 6px; }
  .hrf-tabs .hrf-tab { font-size: 13px; padding: 10px 3px; }
  .hrf-search { margin-top: 15px; gap: 7px; padding: 0 11px; height: 44px; }
  .hrf-card .hrf-summary { min-height: 0; }
}
@container http-ref (max-width: 480px) {
  .hrf-tools { width: 100%; }
  .hrf-tools button { flex: 1; }
}
@container http-ref (max-width: 390px) {
  .hrf-workspace { padding: 12px; }
  .hrf-logo { width: 30px; height: 30px; border-radius: 8px; }
  .hrf-app .hrf-favorites { padding: 6px; gap: 4px; font-size: 12px; }
  .hrf-favorites .hrf-count { display: none; }
  .hrf-badge { min-width: 50px; font-size: 18px; padding: 0 7px; }
}
@media (prefers-reduced-motion: reduce) {
  .hrf-app *, .hrf-app *::before, .hrf-app *::after { transition: none !important; animation: none !important; }
  .hrf-app button:active { transform: none; }
}
`;

/** Share a single stylesheet across mounts in the same document, including iframe hosts. */
export function injectHttpRefStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const node = doc.createElement('style');
    node.setAttribute('data-http-ref-styles', '');
    node.textContent = css;
    (doc.head ?? doc.documentElement).appendChild(node);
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
