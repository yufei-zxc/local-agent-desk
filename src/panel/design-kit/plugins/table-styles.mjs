const sheets = new WeakMap();

const light = `
  color-scheme: light;
  --mtc-bg: #f5f6fa; --mtc-surface: #fff; --mtc-soft: #f8f9fc;
  --mtc-line: #e2e5ee; --mtc-edge: #d7dbe7;
  --mtc-ink: #202435; --mtc-text: #393f55; --mtc-muted: #697187;
  --mtc-accent: #5a48d6; --mtc-tint: #efedff; --mtc-code: #343954;
  --mtc-green: #15976d; --mtc-error: #bd3948;
  --mtc-shadow: 0 2px 4px #19254405, 0 4px 16px #19254403;
`;

const dark = `
  color-scheme: dark;
  --mtc-bg: #101114; --mtc-surface: #191a1f; --mtc-soft: #1e2027;
  --mtc-line: #2c2f39; --mtc-edge: #3a3d49;
  --mtc-ink: #f3f3f8; --mtc-text: #dbdce6; --mtc-muted: #a1a6bb;
  --mtc-accent: #b0a4ff; --mtc-tint: #302b4b; --mtc-code: #dedff7;
  --mtc-green: #53d3a7; --mtc-error: #ff929e;
  --mtc-shadow: 0 3px 14px #0002;
`;

const css = `
.mtc { ${light} }
@media (prefers-color-scheme: dark) { .mtc { ${dark} } }
:is([data-theme="light"], [data-color-scheme="light"], .theme-light, .light) .mtc { ${light} }
:is([data-theme="dark"], [data-theme="obsidian"], [data-theme="obsidian-black"], [data-theme="black"], [data-color-scheme="dark"], .theme-dark, .dark) .mtc { ${dark} }

.mtc, .mtc *, .mtc *::before, .mtc *::after { box-sizing: border-box; }
.mtc {
  container: mtc / inline-size;
  isolation: isolate;
  width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: auto;
  background: var(--mtc-bg); color: var(--mtc-text);
  font: 14px/1.5 system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left; accent-color: var(--mtc-accent);
  scrollbar-color: var(--mtc-edge) transparent; scrollbar-width: thin;
}
.mtc [hidden] { display: none; }
.mtc :is(h2, h3, pre, button, textarea, input, table) { margin: 0; }
.mtc svg {
  display: block; flex: none; width: 16px; height: 16px;
  fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}
.mtc-layout { max-width: 1280px; margin: auto; padding: 20px; }
.mtc-head, .mtc-tools, .mtc-group, .mtc-tabs, .mtc-hints, .mtc-meta, .mtc-box, .mtc-pretty {
  display: flex; align-items: center;
}
.mtc-head { gap: 10px; margin-bottom: 18px; }
.mtc-logo {
  display: grid; place-items: center; width: 34px; height: 34px; flex: none;
  background: linear-gradient(145deg, #8974fc, #5942d3); border-radius: 10px;
  color: white; box-shadow: inset 0 1px 1px #ffffff40, 0 2px 5px #4c37aa24;
}
.mtc-logo svg { width: 22px; height: 22px; }
.mtc h2, .mtc h3 { color: var(--mtc-ink); font-family: inherit; line-height: 1.35; font-weight: 650; }
.mtc h2 { font-size: 18px; letter-spacing: -.3px; margin-right: auto; }
.mtc h3 { font-size: 15px; white-space: nowrap; }
.mtc-saved, .mtc-live { display: inline-flex; align-items: center; gap: 6px; }
.mtc-saved { margin-right: 4px; font-size: 12px; color: var(--mtc-muted); }
.mtc-saved::before, .mtc-live::before {
  content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--mtc-green);
}
.mtc-work, .mtc-inputs { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.mtc-panel {
  background: var(--mtc-surface); min-width: 0; border: 1px solid var(--mtc-line);
  border-radius: 13px; box-shadow: var(--mtc-shadow); overflow: hidden;
}
.mtc-tools { gap: 9px; padding: 13px 16px; flex-wrap: wrap; }
.mtc .mtc-button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none;
  height: 32px; padding: 0 11px; border-radius: 7px; border: 1px solid var(--mtc-edge);
  color: var(--mtc-text); background: var(--mtc-surface); cursor: pointer;
  font: inherit; font-weight: 500; font-size: 13px; line-height: 1; white-space: nowrap;
  transition: transform .12s ease, opacity .12s ease;
}
.mtc .mtc-button:hover:enabled { color: var(--mtc-accent); background: var(--mtc-tint); }
.mtc .mtc-button:active:enabled { transform: translateY(1px); }
.mtc .mtc-button:disabled { opacity: .48; cursor: not-allowed; }
.mtc .mtc-button:focus-visible, .mtc-code-area:focus-visible, .mtc-pretty input:focus-visible + span {
  outline: 2px solid var(--mtc-accent); outline-offset: -2px; z-index: 3;
}
.mtc .mtc-primary { background: #634fdb; border-color: #634fdb; color: #fff; min-width: 84px; }
.mtc .mtc-primary:hover:enabled { background: #5340c9; border-color: #5340c9; color: white; }
.mtc-count {
  border-radius: 5px; padding: 1px 7px; margin-right: auto; background: var(--mtc-tint);
  color: var(--mtc-accent); font-size: 12px; font-weight: 550; font-variant-numeric: tabular-nums;
}
.mtc-editor .mtc-tools { gap: 7px; }
.mtc-dimensions { display: flex; gap: 7px; }
.mtc .mtc-transpose { height: 29px; padding: 0 7px; }
.mtc-group .mtc-button { height: 29px; padding: 0 7px; gap: 3px; border-radius: 6px 0 0 6px; }
.mtc-group .mtc-button + .mtc-button { border-radius: 0 6px 6px 0; margin-left: -1px; }
.mtc-group svg { width: 14px; height: 14px; stroke-width: 2; }

.mtc-scroll { overflow: auto; max-height: clamp(200px, 40vh, 480px); scrollbar-width: thin; }
.mtc .mtc-grid {
  width: 100%; min-width: calc(36px + var(--mtc-cols) * 106px); border-collapse: separate;
  border-spacing: 0; border: none; table-layout: fixed; font-size: 13px; color: var(--mtc-text);
}
.mtc-grid :is(th, td) {
  padding: 0; vertical-align: middle; border: 0; border-top: 1px solid var(--mtc-line);
  border-right: 1px solid var(--mtc-line); background: var(--mtc-surface);
}
.mtc-grid tr > :last-child { border-right: 0; }
.mtc-grid thead th { position: sticky; top: 0; z-index: 2; background: var(--mtc-soft); font-weight: 600; color: var(--mtc-ink); }
.mtc-grid .mtc-index {
  position: sticky; left: 0; z-index: 1; width: 36px; background: var(--mtc-soft);
  font: 12px/1.5 ui-monospace, Consolas, monospace; color: var(--mtc-muted); text-align: center;
}
.mtc-grid thead .mtc-index { z-index: 3; }
.mtc-grid tr:focus-within .mtc-index { color: var(--mtc-accent); background: var(--mtc-tint); }
.mtc-grid :is(th, td):focus-within { box-shadow: inset 0 0 0 2px var(--mtc-accent); }
.mtc .mtc-cell, .mtc .mtc-paste {
  display: block; margin: 0; width: 100%; outline: none; color: inherit; font: inherit;
}
.mtc .mtc-cell {
  flex: 1 1 0; min-width: 0; min-height: 38px; max-height: 140px; field-sizing: content;
  padding: 9px 10px; resize: none; border: 0; border-radius: 0; background: transparent;
  text-align: inherit; line-height: 20px; overflow-wrap: anywhere; scrollbar-width: thin;
}
.mtc-grid thead .mtc-cell { padding: 11px 3px 11px 10px; }
.mtc :is(.mtc-align, .mtc-sort) {
  border: none; height: 26px; width: 23px; border-radius: 5px; padding: 0;
  color: var(--mtc-muted); background: transparent;
}
.mtc .mtc-sort { margin-right: 4px; }
.mtc-grid th[aria-sort] .mtc-sort { color: var(--mtc-accent); background: var(--mtc-tint); }
.mtc-align svg, .mtc-sort svg, .mtc-hints svg { width: 15px; height: 15px; }
.mtc-hints, .mtc-meta {
  border-top: 1px solid var(--mtc-line); padding: 9px 16px; font-size: 12px; color: var(--mtc-muted); gap: 6px;
}
.mtc-hints > :last-child, .mtc-meta > :last-child { margin-left: auto; }
.mtc-import { padding: 0 16px 16px; }
.mtc-import .mtc-tools { padding-left: 0; padding-right: 0; }
.mtc-detected { margin-right: auto; color: var(--mtc-muted); font-size: 12px; }
.mtc-error { color: var(--mtc-error); }
.mtc-import .mtc-button { color: var(--mtc-accent); background: var(--mtc-tint); border-color: transparent; }
.mtc-import .mtc-button:hover:enabled { border-color: var(--mtc-accent); }
.mtc .mtc-paste {
  min-height: 72px; padding: 10px 12px; resize: vertical; font-size: 13px; line-height: 20px;
  background: var(--mtc-soft); border: 1px dashed var(--mtc-edge); border-radius: 8px;
}
.mtc-paste::placeholder { color: var(--mtc-muted); opacity: 1; }
.mtc .mtc-paste:focus { border: 1px solid var(--mtc-accent); background: var(--mtc-surface); }

.mtc-export { display: flex; flex-direction: column; }
.mtc-export .mtc-tools { padding-bottom: 5px; }
.mtc-export h3 { margin-right: auto; }
.mtc-pretty {
  padding: 2px; border: 1px solid var(--mtc-line); border-radius: 8px;
  background: var(--mtc-soft); color: var(--mtc-muted); font-size: 12px;
}
.mtc-pretty label { position: relative; }
.mtc-pretty input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.mtc-pretty span { display: block; padding: 4px 9px; border-radius: 5px; line-height: 18px; white-space: nowrap; }
.mtc-pretty input:checked + span { background: var(--mtc-tint); color: var(--mtc-accent); font-weight: 600; }
.mtc-tabs { gap: 22px; overflow-x: auto; padding: 0 16px; scrollbar-width: thin; }
.mtc-tabs .mtc-button {
  height: 39px; padding: 0 1px; background: transparent; border: 0; border-radius: 0;
  border-bottom: 2px solid transparent; color: var(--mtc-muted); font-size: 13px;
}
.mtc-tabs .mtc-button:hover:enabled { background: transparent; }
.mtc-tabs [aria-selected="true"] { border-color: var(--mtc-accent); color: var(--mtc-accent); font-weight: 650; }
.mtc-code-area {
  display: flex; min-height: 148px; max-height: clamp(220px, 45vh, 520px); overflow: auto;
  background: var(--mtc-soft); color: var(--mtc-code); border-top: 1px solid var(--mtc-line);
  scrollbar-width: thin; tab-size: 10;
}
.mtc-code-area pre {
  flex: none; font: 13px/23px ui-monospace, 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  white-space: pre; overflow: visible; border: 0; background: transparent; color: inherit; padding: 14px;
}
.mtc-code-area .mtc-lines {
  position: sticky; left: 0; min-width: 40px; height: max-content; min-height: 100%; padding-left: 10px;
  padding-right: 10px; background: var(--mtc-soft); color: var(--mtc-muted); text-align: right;
  user-select: none; border-right: 1px solid var(--mtc-line);
}
.mtc-output { user-select: text; }
.mtc-notice {
  display: flex; justify-content: center; align-items: flex-end; position: sticky; bottom: 16px;
  height: 0; pointer-events: none; z-index: 5;
}
.mtc-notice span:not(:empty) {
  padding: 8px 14px; border-radius: 8px; font-size: 13px; background: var(--mtc-ink); color: var(--mtc-surface);
}

@container mtc (min-width: 940px) {
  .mtc-layout { padding: 26px; }
  .mtc-work { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 20px; }
  .mtc-code-area { flex: 1; contain: size; max-height: none; }
  .mtc-scroll { max-height: clamp(280px, 55vh, 660px); }
}
@container mtc (max-width: 500px) {
  .mtc-layout { padding: 12px; }
  .mtc-head { gap: 8px; margin-bottom: 12px; }
  .mtc h2 { font-size: 16px; }
  .mtc-logo { width: 30px; height: 30px; border-radius: 8px; }
  .mtc h3 { font-size: 14px; }
  .mtc-work, .mtc-inputs { gap: 12px; }
  .mtc-tools, .mtc-editor .mtc-tools { padding: 11px 12px; gap: 6px; }
  .mtc-dimensions { flex-basis: 100%; }
  .mtc-editor .mtc-group, .mtc-editor .mtc-group .mtc-button { flex: 1; }
  .mtc-import { padding: 0 12px 12px; }
  .mtc-tabs { padding: 0 12px; gap: 16px; }
  .mtc-group .mtc-button { padding: 0 6px; }
  .mtc-hints, .mtc-meta { padding: 8px 12px; }
  .mtc .mtc-grid { min-width: calc(28px + var(--mtc-cols) * 88px); }
  .mtc-grid .mtc-index { width: 28px; }
  .mtc .mtc-cell { padding-left: 6px; padding-right: 6px; }
  .mtc-grid thead .mtc-cell { padding-left: 4px; padding-right: 1px; }
  .mtc :is(.mtc-align, .mtc-sort) { width: 20px; }
  .mtc .mtc-sort { margin-right: 2px; }
  .mtc-code-area pre { font-size: 12px; padding: 10px; }
  .mtc-code-area .mtc-lines { min-width: 28px; padding: 10px 6px; }
}
@container mtc (max-width: 394px) {
  .mtc-saved, .mtc-hints > :last-child { display: none; }
  .mtc-count { padding: 1px 4px; }
  .mtc-tabs { justify-content: space-between; gap: 9px; }
  .mtc-head .mtc-button, .mtc-tools > .mtc-button { padding: 0 6px; font-size: 12px; }
  .mtc-group .mtc-button { padding: 0 4px; font-size: 12px; gap: 1px; }
  .mtc-detected, .mtc-pretty { font-size: 11px; }
  .mtc-pretty span { padding-inline: 6px; }
  .mtc-export .mtc-primary { min-width: 70px; }
}
@media (prefers-reduced-motion: reduce) {
  .mtc .mtc-button { transition: none; }
  .mtc .mtc-button:active:enabled { transform: none; }
}
`;

// A document or a shadow root can host multiple independently mounted drawers.
export function injectTableStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = (doc.ownerDocument ?? doc).createElement('style');
    style.setAttribute('data-markdown-table-craft', '');
    style.textContent = css;
    (doc.head ?? doc).appendChild(style);
    sheet = { style, refs: 0 };
    sheets.set(doc, sheet);
  }
  sheet.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.refs === 0) {
      sheet.style.remove();
      sheets.delete(doc);
    }
  };
}
