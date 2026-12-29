const documents = new WeakMap();

const light = `
  color-scheme: light;
  --jy-bg: #f6f7fb; --jy-card: #fff; --jy-soft: #f8f9fc;
  --jy-fg: #1c2338; --jy-sub: #59627a; --jy-muted: #717b92; --jy-line: #dfe3ee;
  --jy-brand: #574bd4; --jy-button: #5b50d9; --jy-tint: #eeedff; --jy-ring: #6557ed33;
  --jy-ok: #087857; --jy-error: #bf3547; --jy-warn: #a65b05;
  --jy-key: #3559ba; --jy-string: #087657; --jy-number: #aa540c; --jy-literal: #8741bf;
  --jy-shadow: 0 2px 4px #1c234006, 0 1px 2px #1c234004;`;

const obsidian = `
  color-scheme: dark;
  --jy-bg: #101114; --jy-card: #191a1f; --jy-soft: #1e2026;
  --jy-fg: #eceef6; --jy-sub: #b9bfd0; --jy-muted: #969db1; --jy-line: #333641;
  --jy-brand: #b2aaff; --jy-button: #6255d9; --jy-tint: #302d50; --jy-ring: #9990ff38;
  --jy-ok: #65dcb5; --jy-error: #ff8e99; --jy-warn: #ffbf76;
  --jy-key: #96baff; --jy-string: #7ddbbc; --jy-number: #ffbd82; --jy-literal: #d3a1ff;
  --jy-shadow: 0 2px 5px #0002;`;

const css = `
.jyi {
  ${light}
  --jy-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  position: relative; isolation: isolate; container-type: inline-size;
  width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: auto;
  font: 14px/1.55 system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left; color: var(--jy-fg); background: var(--jy-bg);
}
@media (prefers-color-scheme: dark) { .jyi { ${obsidian} } }
:is([data-theme='light'], [data-color-scheme='light'], .theme-light, .light) .jyi { ${light} }
:is([data-theme='dark'], [data-theme='obsidian'], [data-theme='obsidian-black'],
    [data-color-scheme='dark'], .theme-dark, .theme-obsidian, .dark) .jyi { ${obsidian} }
.jyi, .jyi * { box-sizing: border-box; }
.jyi [hidden] { display: none !important; }
.jyi :is(pre, code, h2, h3, ol, p) { margin: 0; padding: 0; border: 0; background: none; color: inherit; }
.jyi :is(button, input, select, textarea) {
  margin: 0; padding: 0; font: inherit; color: inherit; border: 0; background: none; box-shadow: none;
}
.jyi :focus-visible { outline: 2px solid var(--jy-brand); outline-offset: 2px; }
.jyi svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.jyi-shell { max-width: 1440px; min-height: 100%; margin: auto; padding: 20px; display: flex; flex-direction: column; }
.jyi-header, .jyi-tabs, .jyi-bar, .jyi-foot, .jyi-status, .jyi-query-title, .jyi-field, .jyi-label {
  display: flex; align-items: center; gap: 8px; min-width: 0;
}
.jyi-header { gap: 5px; }
.jyi-logo {
  display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; margin-right: 5px;
  color: white; background: linear-gradient(140deg, #8075fa, #5142cc); box-shadow: 0 3px 8px var(--jy-ring);
}
.jyi-logo svg { width: 22px; height: 22px; stroke-width: 2.2; }
.jyi .jyi-title { font-size: 18px; font-weight: 680; letter-spacing: -.35px; }
.jyi-spacer { flex: 1; }
.jyi .jyi-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none;
  min-height: 30px; padding: 5px 9px; border-radius: 7px; white-space: nowrap;
  font-size: 13px; font-weight: 550; line-height: 20px; color: var(--jy-sub); cursor: pointer;
  transition: transform .12s ease, opacity .12s ease;
}
.jyi .jyi-btn:hover:not(:disabled) { background: var(--jy-tint); color: var(--jy-brand); }
.jyi .jyi-btn:active:not(:disabled) { transform: translateY(1px); }
.jyi .jyi-btn:disabled { opacity: .48; cursor: default; }
.jyi .jyi-primary, .jyi .jyi-primary:hover:not(:disabled) { color: white; background: var(--jy-button); padding-inline: 12px; }
.jyi .jyi-primary:hover:not(:disabled) { opacity: .9; }
.jyi .jyi-outline, .jyi .jyi-btn[aria-pressed='true'] { color: var(--jy-brand); background: var(--jy-tint); }
.jyi .jyi-copy-query { font-size: 12px; min-height: 27px; padding-block: 3px; }
.jyi .jyi-icon { padding: 3px; min-width: 26px; min-height: 26px; color: var(--jy-muted); }
.jyi-tabs { margin: 14px 0 16px; gap: 22px; border-bottom: 1px solid var(--jy-line); }
.jyi .jyi-tab { position: relative; padding: 9px 2px 11px; border-radius: 0; font-size: 14px; }
.jyi .jyi-tab:hover:not(:disabled), .jyi .jyi-tab[aria-selected='true'] { color: var(--jy-brand); background: none; }
.jyi-tab::after {
  content: ''; position: absolute; inset: auto 0 -1px; height: 2px; border-radius: 2px; background: currentColor;
  transform: scaleX(.4); opacity: 0; transition: transform .16s ease, opacity .16s ease;
}
.jyi-tab[aria-selected='true']::after { transform: scaleX(1); opacity: 1; }
.jyi-panel, .jyi-output, .jyi-editor, .jyi-results { display: flex; flex-direction: column; min-width: 0; }
.jyi-panel { flex: 1 0 auto; gap: 16px; }
.jyi-editors { display: grid; grid-template-columns: minmax(0, 1fr); flex: 1.5 0 314px; gap: 14px; min-width: 0; }
.jyi-panel:not(.jyi-compare) .jyi-editors { flex-basis: 358px; }
.jyi-compare .jyi-editors { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.jyi-output { flex: 1 0 258px; gap: 14px; }
.jyi-compare .jyi-output { flex-basis: 208px; }
.jyi-card { background: var(--jy-card); border: 1px solid var(--jy-line); border-radius: 12px; box-shadow: var(--jy-shadow); overflow: hidden; }
.jyi-bar { min-height: 48px; padding: 8px 13px; flex-wrap: wrap; border-bottom: 1px solid var(--jy-line); }
.jyi-toolbar { gap: 5px 12px; padding-inline: 10px; }
.jyi-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; max-width: 100%; }
.jyi-tools:first-child { flex-grow: 1; }
.jyi .jyi-indent {
  margin-left: auto; font-size: 12px; color: var(--jy-sub); background: var(--jy-soft); cursor: pointer;
  border: 1px solid var(--jy-line); border-radius: 6px; padding: 4px; min-height: 28px;
}
.jyi-side { font-weight: 600; }
.jyi-editor:focus-within, .jyi-field:focus-within { border-color: var(--jy-brand); box-shadow: 0 0 0 3px var(--jy-ring); }
.jyi-code { flex: 1; min-height: 218px; display: flex; }
.jyi .jyi-lines { position: relative; flex: none; min-width: 38px; font: 13px/22px var(--jy-mono); overflow: hidden; text-align: right; color: var(--jy-muted); background: var(--jy-soft); }
.jyi-layer { flex: 1; min-width: 0; position: relative; overflow: hidden; }
.jyi .jyi-source, .jyi .jyi-mirror, .jyi .jyi-gutter, .jyi .jyi-result-code {
  padding: 12px 14px; white-space: pre; overflow-wrap: normal; word-break: normal; tab-size: 2;
  font: 13px/22px var(--jy-mono); font-variant-ligatures: none; letter-spacing: normal;
}
.jyi .jyi-gutter, .jyi .jyi-mirror { pointer-events: none; user-select: none; overflow: visible; }
.jyi .jyi-gutter { position: absolute; right: 1ch; top: 0; padding-inline: 0; }
.jyi .jyi-mirror { position: absolute; top: 0; left: 0; width: max-content; }
.jyi .jyi-source {
  position: absolute; inset: 0; width: 100%; height: 100%; resize: none; overflow: auto;
  color: transparent; caret-color: var(--jy-fg); outline: none; border-radius: 0;
}
.jyi .jyi-source::selection { background: var(--jy-ring); }
.jyi .jyi-source::placeholder, .jyi .jyi-path::placeholder { color: var(--jy-muted); opacity: 1; }
.jyi .jyi-key { color: var(--jy-key); }
.jyi .jyi-string { color: var(--jy-string); }
.jyi .jyi-number { color: var(--jy-number); }
.jyi .jyi-literal { color: var(--jy-literal); }
.jyi-foot { border-top: 1px solid var(--jy-line); min-height: 36px; padding: 4px 10px 4px 13px; font-size: 12px; }
.jyi-status { flex: 1; flex-wrap: wrap; gap: 3px 12px; color: var(--jy-muted); }
.jyi-valid, .jyi-invalid { display: inline-flex; align-items: center; gap: 5px; }
.jyi-valid { color: var(--jy-ok); }
.jyi .jyi-invalid, .jyi .jyi-before { color: var(--jy-error); }
.jyi-status svg { width: 14px; height: 14px; }
.jyi .jyi-label { font-size: 14px; font-weight: 650; line-height: 22px; }
.jyi-query-title { justify-content: space-between; flex-wrap: wrap; gap: 2px 8px; margin-bottom: 7px; }
.jyi-hint { color: var(--jy-muted); font-size: 12px; }
.jyi-field {
  padding: 5px 8px 5px 12px; min-height: 40px; background: var(--jy-card); color: var(--jy-muted);
  border: 1px solid var(--jy-line); box-shadow: var(--jy-shadow); border-radius: 9px;
}
.jyi .jyi-path { min-width: 0; flex: 1; font: 13px/24px var(--jy-mono); color: var(--jy-fg); outline: none; }
.jyi .jyi-path[aria-invalid='true'] { color: var(--jy-error); }
.jyi-results { flex: 1; }
.jyi-result-bar svg { color: var(--jy-brand); }
.jyi-badge { padding: 2px 7px; border-radius: 5px; color: var(--jy-brand); background: var(--jy-tint); font-size: 12px; font-weight: 550; }
.jyi-badge:empty { display: none; }
.jyi-preview { flex: 1 1 0px; min-height: 118px; height: 0; overflow: auto; }
.jyi-preview:focus-visible { outline-offset: -2px; }
.jyi .jyi-result-code { width: max-content; min-width: 100%; }
.jyi .jyi-message { padding: 20px 14px; font-size: 13px; overflow-wrap: anywhere; }
.jyi .jyi-message:not(.jyi-invalid) { color: var(--jy-muted); }
.jyi-diff { padding: 11px 14px; display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 12px; }
.jyi-diff + .jyi-diff { border-top: 1px solid var(--jy-line); }
.jyi-tag { font-size: 12px; font-weight: 650; white-space: nowrap; }
.jyi-diff code { font: 13px/1.6 var(--jy-mono); overflow-wrap: anywhere; white-space: pre-wrap; }
.jyi-added .jyi-tag, .jyi .jyi-after { color: var(--jy-ok); }
.jyi-removed .jyi-tag { color: var(--jy-error); }
.jyi-changed .jyi-tag { color: var(--jy-warn); }
.jyi .jyi-location { min-width: 0; color: var(--jy-fg); }
.jyi-values { margin-left: auto; min-width: 0; color: var(--jy-sub); }
.jyi-notice {
  position: sticky; bottom: 16px; z-index: 1; width: fit-content; max-width: 95%; margin: -40px auto 0;
  padding: 8px 14px; border-radius: 8px; font-size: 13px; pointer-events: none;
  background: var(--jy-fg); color: var(--jy-card); box-shadow: var(--jy-shadow);
}
@container (min-width: 920px) {
  .jyi-shell { padding: 24px; }
  .jyi-panel:not(.jyi-compare) { flex-direction: row; gap: 20px; }
  .jyi-panel:not(.jyi-compare) .jyi-editors { flex: 1.2 1 0; min-height: 410px; }
  .jyi-panel:not(.jyi-compare) .jyi-output { flex: 1 1 0; }
}
@container (max-width: 539px) {
  .jyi-shell { padding: 13px; }
  .jyi-header { gap: 2px; }
  .jyi .jyi-btn:not(.jyi-tab, .jyi-icon) { padding-inline: 7px; gap: 4px; }
  .jyi-tabs { margin: 8px 0 12px; }
  .jyi-toolbar { padding: 7px; gap: 4px; }
  .jyi-tools { gap: 1px; }
  .jyi-toolbar .jyi-btn:not(.jyi-primary) svg { display: none; }
  .jyi-compare .jyi-lines, .jyi-compare .jyi-stats { display: none; }
  .jyi-compare .jyi-mirror, .jyi-compare .jyi-source { padding-inline: 8px; font-size: 12px; }
  .jyi-panel, .jyi-editors, .jyi-output { gap: 12px; }
  .jyi-result-bar { padding-inline: 9px; gap: 5px; }
}
@container (max-width: 389px) {
  .jyi-shell { padding-inline: 9px; }
  .jyi .jyi-title { font-size: 16px; }
  .jyi-toolbar .jyi-btn svg, .jyi-hint, .jyi-result-bar .jyi-label svg { display: none; }
  .jyi .jyi-toolbar .jyi-btn:not(.jyi-tab, .jyi-icon) { font-size: 12px; padding-inline: 5px; }
  .jyi .jyi-indent { font-size: 11px; padding-inline: 1px; }
  .jyi .jyi-lines { min-width: 29px; }
  .jyi .jyi-mirror, .jyi .jyi-source { padding-inline: 9px; }
  .jyi-compare .jyi-editors { grid-template-columns: minmax(0, 1fr); flex-basis: auto; }
  .jyi-compare .jyi-code { min-height: 168px; }
}
@media (forced-colors: active) {
  .jyi .jyi-mirror { display: none; }
  .jyi .jyi-source { color: CanvasText; }
}
@media (prefers-reduced-motion: reduce) {
  .jyi .jyi-btn, .jyi .jyi-tab::after { transition: none; }
  .jyi .jyi-btn:active:not(:disabled) { transform: none; }
}
`;

export function injectJsonStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-json-inspector', '');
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
