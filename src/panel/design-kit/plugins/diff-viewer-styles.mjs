const sheets = new WeakMap();

const light = `
  color-scheme: light;
  --qd-bg: #f7f8fb; --qd-panel: #fff; --qd-soft: #f1f3f8; --qd-line: #dfe3ec;
  --qd-fg: #20263a; --qd-muted: #626d82; --qd-dim: #8892a6;
  --qd-brand: #5145cd; --qd-accent: #5145cd; --qd-tint: #eeecff;
  --qd-add: #06744c; --qd-add-bg: #e6f8ef; --qd-add-mark: #aceacb;
  --qd-del: #b52d4c; --qd-del-bg: #ffeff1; --qd-del-mark: #ffc5ce;
  --qd-warn: #895305; --qd-warn-bg: #fff4d8;
`;

const dark = `
  color-scheme: dark;
  --qd-bg: #101116; --qd-panel: #181a21; --qd-soft: #22252f; --qd-line: #323644;
  --qd-fg: #e4e7f0; --qd-muted: #a7afc3; --qd-dim: #8993aa;
  --qd-brand: #6555dc; --qd-accent: #b6adff; --qd-tint: #302b50;
  --qd-add: #73e2b0; --qd-add-bg: #13332b; --qd-add-mark: #205c46;
  --qd-del: #ff99ac; --qd-del-bg: #3c202b; --qd-del-mark: #752f43;
  --qd-warn: #ffd687; --qd-warn-bg: #3a2e1d;
`;

const css = `
.qdv {
  ${light}
  container: qdv / inline-size;
  box-sizing: border-box; display: flex; flex-direction: column; gap: 14px;
  width: 100%; height: 100%; min-height: 0; padding: clamp(12px, 2vw, 20px);
  overflow: auto; background: var(--qd-bg); color: var(--qd-fg);
  font: 13px/1.55 system-ui, 'Segoe UI', 'Microsoft YaHei', sans-serif;
  --qd-code: ui-monospace, 'Cascadia Code', 'SFMono-Regular', Consolas, monospace;
  font-variant-numeric: tabular-nums; text-align: left; isolation: isolate;
}
@media (prefers-color-scheme: dark) { .qdv { ${dark} } }
:is([data-theme='light'], .theme-light, .light) .qdv { ${light} }
:is([data-theme='dark'], [data-theme='obsidian'], [data-theme='obsidian-black'], .theme-dark, .dark) .qdv { ${dark} }
.qdv *, .qdv *::before, .qdv *::after { box-sizing: border-box; }
.qdv [hidden] { display: none !important; }
.qdv h2, .qdv h3, .qdv p { padding: 0; margin: 0; color: inherit; font: inherit; }
.qdv svg { display: block; flex: none; width: 16px; height: 16px; }
.qdv :focus-visible { outline: 2px solid var(--qd-accent); outline-offset: 2px; }
.qdv-header, .qdv-options, .qdv-result-head, .qdv-editor-head {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;
}
.qdv-header, .qdv-options, .qdv-editors { flex: none; }
.qdv .qdv-title, .qdv-actions, .qdv-views, .qdv-flags, .qdv-flag, .qdv-summary, .qdv-label {
  display: flex; align-items: center; gap: 8px;
}
.qdv .qdv-title { font-size: 17px; font-weight: 680; letter-spacing: .01em; }
.qdv-title svg { width: 32px; height: 32px; padding: 6px; border-radius: 9px; color: var(--qd-accent); background: var(--qd-tint); }
.qdv-actions { gap: 3px; flex-wrap: wrap; }
.qdv button {
  display: inline-flex; justify-content: center; align-items: center; gap: 6px;
  min-width: 0; min-height: 32px; margin: 0; padding: 6px 10px;
  border: 0; border-radius: 7px; background: transparent; color: var(--qd-muted);
  font: inherit; font-weight: 550; line-height: 1.4; white-space: nowrap;
  cursor: pointer; transition: transform .14s ease, opacity .14s ease;
}
.qdv button:enabled:hover { color: var(--qd-fg); background: var(--qd-soft); }
.qdv button:enabled:active { transform: translateY(1px); }
.qdv button:disabled { cursor: default; opacity: .48; }
.qdv .qdv-sample { color: var(--qd-accent); }
.qdv .qdv-clear:enabled:hover { color: var(--qd-del); background: var(--qd-del-bg); }
.qdv-editors { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.qdv-editor, .qdv-result {
  min-width: 0; overflow: hidden; background: var(--qd-panel);
  border: 1px solid var(--qd-line); border-radius: 12px;
}
.qdv-editor { display: flex; flex-direction: column; }
.qdv-editor:focus-within { border-color: var(--qd-accent); box-shadow: 0 0 0 2px var(--qd-tint); }
.qdv-editor-head { padding: 9px 13px; border-bottom: 1px solid var(--qd-line); gap: 4px; }
.qdv-label { gap: 6px; font-weight: 600; }
.qdv-label::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--qd-del); }
.qdv-right .qdv-label::before { background: var(--qd-add); }
.qdv-count { color: var(--qd-muted); font-size: 12px; }
.qdv textarea {
  display: block; width: 100%; margin: 0; padding: 12px 13px; resize: vertical;
  border: 0; border-radius: 0; outline: none; background: transparent; color: var(--qd-fg);
  font: 13px/1.65 var(--qd-code); tab-size: 2; caret-color: var(--qd-accent);
}
.qdv-editor textarea { height: clamp(116px, 22vh, 230px); min-height: 82px; flex: 1 0 auto; }
.qdv textarea::placeholder { font: 13px/1.65 system-ui, sans-serif; color: var(--qd-dim); opacity: 1; }
.qdv-views { gap: 2px; padding: 3px; border-radius: 9px; background: var(--qd-soft); }
.qdv-views button { min-height: 29px; padding: 5px 10px; }
.qdv-views button[aria-pressed='true'], .qdv-views button[aria-pressed='true']:hover {
  background: var(--qd-panel); box-shadow: 0 1px 4px #0f172a18; color: var(--qd-accent);
}
.qdv-flags { flex-wrap: wrap; gap: 8px 16px; }
.qdv-flag { gap: 6px; color: var(--qd-muted); cursor: pointer; white-space: nowrap; }
.qdv-flag:hover, .qdv-flag:has(:checked) { color: var(--qd-fg); }
.qdv-flag input { margin: 0; width: 15px; height: 15px; accent-color: var(--qd-brand); cursor: pointer; }
.qdv .qdv-notice { flex: none; padding: 8px 12px; border-radius: 8px; background: var(--qd-warn-bg); color: var(--qd-warn); }
.qdv-result { display: flex; flex-direction: column; flex: 1 0 260px; min-height: 260px; }
.qdv-result-head { flex: none; border-bottom: 1px solid var(--qd-line); padding: 10px 13px; row-gap: 8px; }
.qdv-summary { flex-wrap: wrap; gap: 6px; }
.qdv-summary h3 { font-weight: 650; font-size: 14px; margin-right: 4px; }
.qdv-badge { font: 600 12px/1.6 var(--qd-code); padding: 1px 7px; border-radius: 6px; }
.qdv-added { background: var(--qd-add-bg); color: var(--qd-add); }
.qdv-removed { background: var(--qd-del-bg); color: var(--qd-del); }
.qdv-unchanged { color: var(--qd-muted); font-size: 12px; margin-left: 3px; }
.qdv-similarity { background: var(--qd-tint); color: var(--qd-accent); white-space: nowrap; }
.qdv-navigation { display: flex; align-items: center; gap: 3px; margin-left: auto; }
.qdv-navigation button { min-height: 28px; padding: 4px 6px; gap: 3px; font-size: 12px; }
.qdv-position { min-width: 4ch; text-align: center; color: var(--qd-muted); font-size: 12px; white-space: nowrap; }
.qdv-export { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)) auto; gap: 8px; flex: 1 0 100%; }
.qdv-export input {
  min-width: 0; width: 100%; height: 32px; padding: 4px 8px; border-radius: 6px;
  background: var(--qd-bg); border: 1px solid var(--qd-line); color: var(--qd-fg); font: 12px var(--qd-code);
}
.qdv-export input:focus { border-color: var(--qd-accent); }
.qdv button.qdv-copy, .qdv button.qdv-copy:hover { min-width: 146px; background: var(--qd-brand); color: white; }
.qdv button.qdv-copy:enabled:hover { opacity: .88; }
.qdv-manual { flex: none; padding: 10px 13px; border-bottom: 1px solid var(--qd-line); color: var(--qd-muted); }
.qdv-manual textarea { height: 100px; background: var(--qd-soft); border-radius: 6px; }
.qdv-manual textarea:focus { outline: 1px solid var(--qd-accent); }
.qdv-output { overflow: auto; min-height: 0; flex: 1 1 auto; scrollbar-gutter: stable; }
.qdv-output:focus-visible { outline-offset: -2px; }
.qdv-empty {
  display: flex; flex-direction: column; justify-content: center; align-items: center;
  min-height: 155px; height: 100%; padding: 14px; gap: 10px; text-align: center; color: var(--qd-muted);
}
.qdv-empty svg { width: 44px; height: 44px; padding: 10px; color: var(--qd-accent); background: var(--qd-tint); border-radius: 13px; }
.qdv-grid { position: relative; font: 13px/1.7 var(--qd-code); tab-size: 2; --qd-number: 3.8em; }
.qdv-hunk[aria-current='true'] { outline: 2px solid var(--qd-accent); outline-offset: -2px; }
.qdv-pair, .qdv-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.qdv-pair > :last-child, .qdv-columns > :last-child { border-left: 1px solid var(--qd-line); }
.qdv-columns { position: sticky; top: 0; z-index: 1; background: var(--qd-soft); color: var(--qd-muted); }
.qdv-columns span { padding: 5px 12px; font: 12px/1.5 system-ui, sans-serif; }
.qdv-line { display: grid; grid-template-columns: repeat(2, var(--qd-number)) 1.7em minmax(0, 1fr); }
.qdv-pair .qdv-line { grid-template-columns: var(--qd-number) 1.6em minmax(0, 1fr); }
.qdv-blank { background: var(--qd-soft); }
.qdv-num, .qdv-sign { user-select: none; text-align: right; color: var(--qd-dim); padding: 2px .55em 2px 0; }
.qdv-num { background: #8080900a; border-right: 1px solid #80809026; }
.qdv-sign { padding-right: 0; text-align: center; font-weight: 700; }
.qdv-code { padding: 2px .7em 2px 0; white-space: pre-wrap; overflow-wrap: anywhere; unicode-bidi: plaintext; }
.qdv-add { background: var(--qd-add-bg); }
.qdv-remove { background: var(--qd-del-bg); }
.qdv-add :is(.qdv-num, .qdv-sign) { color: var(--qd-add); }
.qdv-remove :is(.qdv-num, .qdv-sign) { color: var(--qd-del); }
.qdv-add .qdv-mark { background: var(--qd-add-mark); border-radius: 3px; }
.qdv-remove .qdv-mark { background: var(--qd-del-mark); border-radius: 3px; }
.qdv-eof { color: var(--qd-muted); user-select: none; margin-left: 6px; }
.qdv-gap { padding: 3px 12px; background: var(--qd-soft); color: var(--qd-muted); text-align: center; font-size: 12px; user-select: none; }
@container qdv (max-width: 540px) {
  .qdv-options { gap: 8px; }
  .qdv-flags { gap: 8px 12px; }
  .qdv-actions button { padding: 5px 7px; }
  .qdv-actions svg { display: none; }
  .qdv-editors { gap: 8px; }
  .qdv-editor-head, .qdv-result-head { padding: 8px; }
  .qdv-editor textarea { padding: 8px; }
  .qdv-grid { font-size: 12px; --qd-number: 3em; }
  .qdv-num { padding-right: .3em; }
  .qdv-unchanged, .qdv-navigation button span { display: none; }
  .qdv-export { gap: 5px; }
  .qdv-export input { padding-inline: 5px; }
}
@container qdv (max-width: 380px) {
  .qdv .qdv-title { font-size: 15px; gap: 5px; }
  .qdv-title svg { width: 26px; height: 26px; padding: 4px; }
  .qdv-actions { gap: 0; }
  .qdv-header, .qdv-result-head { gap: 4px; }
  .qdv-editor-head, .qdv-flags, .qdv-actions button { font-size: 12px; }
  .qdv-summary { gap: 3px; }
  .qdv-summary h3 { display: none; }
  .qdv-badge { padding-inline: 4px; }
  .qdv-export { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .qdv button.qdv-copy { grid-column: 1 / -1; min-width: 0; font-size: 12px; padding-inline: 7px; }
  .qdv-pair .qdv-line { grid-template-columns: var(--qd-number) 1.2em minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .qdv button { transition: none; }
  .qdv button:enabled:active { transform: none; }
}
`;

export function injectDiffViewerStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = doc.createElement('style');
    style.setAttribute('data-quick-diff-viewer', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).appendChild(style);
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
