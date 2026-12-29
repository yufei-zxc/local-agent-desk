const installations = new WeakMap();

const dark = `
  color-scheme: dark;
  --wa-bg: #101115; --wa-panel: #191b21; --wa-tint: #20232b; --wa-hover: #262933;
  --wa-line: #2e313c; --wa-text: #f0f1f6; --wa-sub: #b1b6c7; --wa-muted: #959caf;
  --wa-accent: #ada6ff; --wa-soft: #2e2a4d; --wa-button: #6558df;
  --wa-error: #ff858d; --wa-warn: #f4b658; --wa-info: #75b4ff; --wa-good: #56d8af;
  --wa-key: #96baff; --wa-string: #7bd6b4; --wa-number: #ffba84; --wa-literal: #c7a4ff;
`;

const css = `
.wsa {
  color-scheme: light;
  --wa-bg: #f6f7fb; --wa-panel: #fff; --wa-tint: #f8f9fc; --wa-hover: #f0f2f8;
  --wa-line: #e3e6ef; --wa-text: #1b2032; --wa-sub: #565f75; --wa-muted: #737d94;
  --wa-accent: #584bd6; --wa-soft: #efedff; --wa-button: #5b50da;
  --wa-error: #d44252; --wa-warn: #ba6b09; --wa-info: #3273d9; --wa-good: #138565;
  --wa-key: #2653b2; --wa-string: #087559; --wa-number: #b64e18; --wa-literal: #8442c0;
  --wa-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', 'PingFang SC', 'Microsoft YaHei', monospace;
  container: audit / inline-size;
  width: 100%; min-width: 0; background: var(--wa-bg); color: var(--wa-text);
  font: 14px/1.5 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif;
  text-align: left; font-variant-numeric: tabular-nums;
}
@media (prefers-color-scheme: dark) {
  .wsa:not(:where([data-theme='light'], .theme-light, .light) *) { ${dark} }
}
:where([data-theme='dark'], [data-theme*='obsidian'], [data-color-scheme='dark'], .dark, .theme-dark, .theme-obsidian, .obsidian-black) .wsa { ${dark} }
.wsa, .wsa *, .wsa *::before, .wsa *::after { box-sizing: border-box; }
.wsa [hidden] { display: none !important; }
.wsa :is(p, h2, h3, pre) { margin: 0; }
.wsa button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  padding: 0; border: 0; background: none; color: inherit; cursor: pointer;
  font: inherit; font-weight: 550; white-space: nowrap; user-select: none;
  transition: transform .15s ease, opacity .15s ease;
}
.wsa button:active { transform: translateY(1px); }
.wsa button:focus-visible { outline: 2px solid var(--wa-accent); outline-offset: 2px; }
.wsa .wa-icon { width: 17px; height: 17px; flex: none; }
.wsa .wa-frame { max-width: 1376px; margin: auto; padding: 30px 36px 32px; }
.wsa .wa-header, .wsa .wa-actions, .wsa .wa-brand, .wsa .wa-privacy, .wsa .wa-tabs,
.wsa .wa-filebar, .wsa .wa-file, .wsa .wa-footer, .wsa .wa-status, .wsa .wa-score,
.wsa .wa-score-heading, .wsa .wa-filters, .wsa .wa-location { display: flex; align-items: center; }
.wsa .wa-header, .wsa .wa-footer, .wsa .wa-filebar { justify-content: space-between; gap: 12px; }
.wsa .wa-brand { gap: 12px; }
.wsa .wa-logo {
  width: 42px; height: 42px; display: grid; place-items: center; border-radius: 12px;
  color: #fff; background: linear-gradient(135deg, #806fff, #5145cb);
  box-shadow: 0 3px 7px #5040c523, inset 0 1px 0 #ffffff40;
}
.wsa .wa-logo svg { width: 29px; height: 29px; }
.wsa .wa-brand h2 { font-size: 24px; font-weight: 700; letter-spacing: -.6px; color: inherit; }
.wsa .wa-actions { gap: 12px; }
.wsa .wa-privacy { color: var(--wa-sub); gap: 6px; margin-right: 10px; font-size: 13px; }
.wsa .wa-privacy svg { color: var(--wa-good); }
.wsa .wa-action {
  height: 40px; padding: 0 16px; border: 1px solid var(--wa-line); border-radius: 9px;
  background: var(--wa-panel); box-shadow: 0 1px 2px #16224b08;
}
.wsa .wa-action:hover { border-color: var(--wa-accent); color: var(--wa-accent); }
.wsa .wa-primary, .wsa .wa-primary:hover {
  color: white; background: var(--wa-button); border-color: transparent; box-shadow: 0 2px 4px #4836bc24;
}
.wsa .wa-primary:hover { opacity: .9; }
.wsa .wa-primary kbd { font: 12px/20px var(--wa-mono); padding: 0 5px; background: #ffffff24; border-radius: 4px; margin-left: 4px; }
.wsa .wa-tabs { border-bottom: 1px solid var(--wa-line); gap: 32px; margin: 21px 0 22px; }
.wsa .wa-tab { position: relative; height: 46px; color: var(--wa-sub); padding: 0 3px; }
.wsa .wa-tab:hover, .wsa .wa-tab[aria-selected='true'] { color: var(--wa-accent); }
.wsa .wa-tab[aria-selected='true']::after {
  content: ''; position: absolute; bottom: -1px; left: 0; right: 0; height: 3px;
  border-radius: 3px 3px 0 0; background: currentColor;
}
.wsa .wa-panels {
  display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(365px, 1fr); gap: 20px;
  height: clamp(520px, 100dvh - 194px, 880px);
}
.wsa .wa-card {
  min-height: 0; min-width: 0; display: flex; flex-direction: column; overflow: hidden;
  background: var(--wa-panel); border: 1px solid var(--wa-line); border-radius: 15px;
  box-shadow: 0 2px 5px #20295604, 0 4px 16px #20295603;
}
.wsa .wa-input { container: audit-input / inline-size; }
.wsa .wa-filebar { flex: none; padding: 0 19px; height: 56px; border-bottom: 1px solid var(--wa-line); }
.wsa .wa-file { gap: 9px; font: 600 14px var(--wa-mono); }
.wsa .wa-file .wa-icon { color: var(--wa-accent); width: 19px; height: 19px; }
.wsa .wa-load { color: var(--wa-sub); padding: 6px 8px; margin-right: -8px; border-radius: 6px; font-size: 13px; }
.wsa .wa-load:hover { color: var(--wa-accent); background: var(--wa-soft); }
.wsa .wa-index-option {
  display: inline-flex; align-items: center; gap: 6px; margin-left: auto; padding-block: 5px;
  cursor: pointer; font-size: 12px; color: var(--wa-sub); user-select: none;
}
.wsa .wa-index-option input { margin: 0; width: 15px; height: 15px; accent-color: var(--wa-accent); cursor: pointer; }
.wsa .wa-index-option:has(:checked) { color: var(--wa-accent); }
.wsa .wa-editor {
  --wa-line-height: 24px; --wa-gutter: 52px; position: relative; flex: 1; min-height: 0;
  display: grid; grid-template-columns: var(--wa-gutter) minmax(0, 1fr); direction: ltr;
}
.wsa .wa-gutter, .wsa .wa-source { position: relative; min-width: 0; overflow: hidden; }
.wsa .wa-gutter { color: var(--wa-muted); background: var(--wa-tint); border-right: 1px solid var(--wa-line); }
.wsa .wa-gutter pre, .wsa .wa-source pre, .wsa .wa-source textarea {
  position: absolute; inset: 0; display: block; width: 100%; height: 100%;
  margin: 0; border: 0; border-radius: 0; padding: 15px 18px; resize: none;
  font: 14px/var(--wa-line-height) var(--wa-mono); font-variant-ligatures: none; tab-size: 2;
  white-space: pre; word-wrap: normal; letter-spacing: normal; text-align: left; text-indent: 0;
  background: none; overflow: hidden; color: inherit;
}
.wsa .wa-gutter pre, .wsa .wa-source pre { overflow: visible; pointer-events: none; user-select: none; }
.wsa .wa-gutter pre { font-size: 12px; padding-inline: 0 12px; text-align: right; }
.wsa .wa-gutter span { display: inline-block; position: relative; width: 100%; }
.wsa .wa-gutter [data-level]::before {
  content: ''; position: absolute; left: 8px; top: calc(50% - 3px); width: 6px; height: 6px;
  border-radius: 50%; background: var(--level);
}
.wsa .wa-source textarea {
  overflow: auto; color: transparent; caret-color: var(--wa-text); outline: 0; box-shadow: none;
  scrollbar-color: var(--wa-line) transparent;
}
.wsa .wa-source textarea::selection { background: #8072ff44; color: transparent; }
.wsa .wa-editor:focus-within { box-shadow: inset 0 0 0 2px var(--wa-soft); }
.wsa .wa-key { color: var(--wa-key); }
.wsa .wa-string { color: var(--wa-string); }
.wsa .wa-number { color: var(--wa-number); }
.wsa .wa-literal { color: var(--wa-literal); }
.wsa .wa-comment { color: var(--wa-muted); }
.wsa .wa-footer { flex: none; height: 39px; padding: 0 17px; border-top: 1px solid var(--wa-line); color: var(--wa-sub); font-size: 12px; }
.wsa .wa-status { gap: 6px; }
.wsa .wa-status .wa-icon { width: 15px; height: 15px; }
.wsa .wa-position { display: flex; gap: 13px; }
.wsa .wa-position span + span { border-left: 1px solid var(--wa-line); padding-left: 13px; }
.wsa [data-level='error'] { --level: var(--wa-error); }
.wsa [data-level='warn'] { --level: var(--wa-warn); }
.wsa [data-level='info'] { --level: var(--wa-info); }
.wsa [data-level='good'] { --level: var(--wa-good); }
.wsa [data-level='pending'] { --level: var(--wa-muted); }
.wsa .wa-score { padding: 24px 24px 21px; gap: 19px; }
.wsa .wa-gauge { position: relative; width: 82px; height: 82px; display: grid; place-items: center; flex: none; }
.wsa .wa-gauge svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.wsa .wa-gauge strong { font: 700 27px/1 system-ui, sans-serif; letter-spacing: -1px; }
.wsa .wa-score-heading { gap: 10px; }
.wsa .wa-score h3 { font-size: 18px; font-weight: 650; color: inherit; }
.wsa .wa-badge { color: var(--level); background: color-mix(in srgb, var(--level) 10%, transparent); padding: 2px 9px; border-radius: 6px; font-size: 12px; font-weight: 600; }
.wsa .wa-summary { color: var(--wa-sub); margin-top: 5px; font-size: 13px; }
.wsa .wa-filters { flex-wrap: wrap; flex: none; padding: 0 22px 17px; gap: 7px; border-bottom: 1px solid var(--wa-line); }
.wsa .wa-chip { font-size: 13px; color: var(--wa-sub); background: var(--wa-tint); padding: 5px 11px; gap: 6px; border: 1px solid var(--wa-line); border-radius: 20px; }
.wsa .wa-chip[data-level]::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--level); }
.wsa .wa-chip:hover { background: var(--wa-hover); }
.wsa .wa-chip[aria-pressed='true'] { color: var(--wa-accent); background: var(--wa-soft); border-color: color-mix(in srgb, var(--wa-accent) 35%, transparent); }
.wsa .wa-chip span { font: 600 12px var(--wa-mono); }
.wsa .wa-list { flex: 1; min-height: 0; overflow: auto; scrollbar-color: var(--wa-line) transparent; }
.wsa .wa-item {
  display: grid; grid-template-columns: 20px 1fr auto; align-items: center; gap: 5px 10px;
  width: 100%; text-align: left; white-space: normal; padding: 17px 22px;
  border-bottom: 1px solid var(--wa-line); border-radius: 0; font-weight: 600;
}
.wsa .wa-item:focus-visible { outline-offset: -2px; }
.wsa .wa-item:hover { background: var(--wa-tint); }
.wsa .wa-item > .wa-icon { color: var(--level); width: 19px; height: 19px; }
.wsa .wa-location { gap: 4px; padding: 3px 7px; background: var(--wa-tint); color: var(--wa-sub); font: 500 12px/1.4 var(--wa-mono); border: 1px solid var(--wa-line); border-radius: 6px; }
.wsa .wa-location svg { width: 13px; height: 13px; }
.wsa .wa-item:hover .wa-location { color: var(--wa-accent); background: var(--wa-soft); }
.wsa .wa-detail { grid-column: 2 / -1; color: var(--wa-sub); font-size: 13px; font-weight: 400; line-height: 1.7; overflow-wrap: anywhere; }
.wsa .wa-empty { height: 100%; display: grid; place-content: center; justify-items: center; padding: 30px 12px; gap: 12px; color: var(--wa-sub); text-align: center; }
.wsa .wa-empty svg { width: 32px; height: 32px; color: var(--wa-muted); }
.wsa .wa-empty[data-level='good'] svg { color: var(--level); }
.wsa .wa-notice {
  position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 1000;
  width: max-content; max-width: 90%; color: var(--wa-panel); background: var(--wa-text);
  padding: 11px 19px; border-radius: 9px; box-shadow: 0 4px 20px #14142522;
}
@container audit (max-width: 1000px) {
  .wsa .wa-frame { padding: 22px 18px; }
  .wsa .wa-filters { gap: 6px; padding-inline: 14px; }
  .wsa .wa-chip { padding-inline: 9px; }
  .wsa .wa-item { padding-inline: 16px; }
  .wsa .wa-score { padding-inline: 16px; }
}
@container audit (max-width: 810px) {
  .wsa .wa-panels { height: auto; grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .wsa .wa-input { height: clamp(345px, 52dvh, 610px); }
  .wsa .wa-results { min-height: 310px; max-height: 650px; }
  .wsa .wa-primary kbd, .wsa .wa-privacy { display: none; }
  .wsa .wa-score { padding-block: 16px; }
  .wsa .wa-gauge { width: 68px; height: 68px; }
  .wsa .wa-gauge strong { font-size: 23px; }
}
@container audit (max-width: 550px) {
  .wsa .wa-frame { padding: 16px 10px; }
  .wsa .wa-brand { gap: 7px; }
  .wsa .wa-brand h2 { font-size: 19px; }
  .wsa .wa-logo { width: 33px; height: 33px; border-radius: 9px; }
  .wsa .wa-logo svg { width: 23px; height: 23px; }
  .wsa .wa-actions { gap: 7px; }
  .wsa .wa-action { height: 35px; padding-inline: 10px; font-size: 13px; }
  .wsa .wa-copy span { display: none; }
  .wsa .wa-tabs { margin: 12px 0 15px; gap: 0; justify-content: space-between; }
  .wsa .wa-tab { padding: 0 2px; font-size: 13px; gap: 5px; }
  .wsa .wa-tab svg { width: 15px; }
  .wsa .wa-filebar { height: 48px; padding-inline: 12px; }
  .wsa .wa-editor { --wa-gutter: 41px; --wa-line-height: 22px; }
  .wsa .wa-source pre, .wsa .wa-source textarea { padding-inline: 11px; font-size: 13px; }
  .wsa .wa-footer { padding-inline: 11px; }
  .wsa .wa-chip { font-size: 12px; padding-inline: 8px; gap: 4px; }
}
@container audit (max-width: 375px) {
  .wsa .wa-tab svg, .wsa .wa-chip[data-level]::before, .wsa .wa-position span + span { display: none; }
  .wsa .wa-header { flex-wrap: wrap; }
}
@container audit-input (max-width: 450px) {
  .wsa .wa-filebar { flex-wrap: wrap; row-gap: 2px; padding-block: 8px; height: auto; min-height: 48px; }
  .wsa .wa-index-option { order: 1; width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .wsa *, .wsa *::before, .wsa *::after { transition: none !important; animation: none !important; }
}
@media (forced-colors: active) {
  .wsa .wa-source pre { display: none; }
  .wsa .wa-source textarea { color: CanvasText; }
}
`;

export function injectAuditStyles(doc) {
  let installation = installations.get(doc);
  if (!installation) {
    const style = doc.createElement('style');
    style.setAttribute('data-workbench-static-audit', '');
    style.textContent = css;
    doc.head.appendChild(style);
    installation = { style, refs: 0 };
    installations.set(doc, installation);
  }
  installation.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--installation.refs === 0) {
      installation.style.remove();
      installations.delete(doc);
    }
  };
}
