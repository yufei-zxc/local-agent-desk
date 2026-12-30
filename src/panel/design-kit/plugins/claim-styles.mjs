const sheets = new WeakMap();

const css = `
.jdi {
  color-scheme: light dark;
  --canvas: light-dark(#f3f8f6, #101514);
  --card: light-dark(#fff, #191f1e);
  --well: light-dark(#f7f9fa, #121716);
  --ink: light-dark(#172e2a, #e5efed);
  --muted: light-dark(#59706d, #a0b5b1);
  --line: light-dark(#dae6e2, #303c39);
  --jade: light-dark(#04785d, #60dfb9);
  --green-bg: light-dark(#e4f6ef, #15392f);
  --blue: light-dark(#4957b9, #acb6ff);
  --amber: light-dark(#a45308, #ffc077);
  --amber-bg: light-dark(#fff2da, #402e1c);
  --red: light-dark(#b83e39, #ffa59b);
  --red-bg: light-dark(#fdebe8, #412522);
  --mono: ui-monospace, 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --space: clamp(12px, 2cqi, 20px);
  container: jdi / inline-size;
  box-sizing: border-box;
  width: 100%; min-width: 0;
  padding: clamp(12px, 2.4%, 32px);
  color: var(--ink); background: var(--canvas);
  font: 14px/1.55 system-ui, 'PingFang SC', 'Microsoft YaHei UI', sans-serif;
  overflow-wrap: anywhere;
  text-align: start;
  -webkit-font-smoothing: antialiased;
}
:where(.light, .theme-light, [data-theme='light'], [data-theme='jade'], [data-color-scheme='light']) .jdi { color-scheme: light; }
:where(.dark, .theme-dark, [data-theme='dark'], [data-theme='obsidian'], [data-color-scheme='dark']) .jdi { color-scheme: dark; }
.jdi *, .jdi *::before, .jdi *::after { box-sizing: border-box; min-width: 0; }
.jdi > * { max-width: 1260px; margin-inline: auto; }
.jdi :is(h2, h3, h4, pre, ul, dl, dd, textarea, button) { margin: 0; }
.jdi [hidden] { display: none !important; }
.jdi svg { display: block; width: 17px; height: 17px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.jdi :focus-visible { outline: 3px solid color-mix(in srgb, var(--jade) 45%, transparent); outline-offset: 2px; }
.jdi [data-level='info'] { --tone: var(--jade); --tint: var(--green-bg); }
.jdi [data-level='warn'] { --tone: var(--amber); --tint: var(--amber-bg); }
.jdi [data-level='error'] { --tone: var(--red); --tint: var(--red-bg); }
.jdi [data-level='empty'] { --tone: var(--muted); --tint: var(--well); }
.jdi :is(.jdi-bar, .jdi-tools, .jdi-title, .jdi-heading, .jdi-inline, .jdi-status) {
  display: flex; align-items: center; gap: 10px;
}
.jdi :is(.jdi-bar, .jdi-inline, .jdi-tools) { flex-wrap: wrap; }
.jdi .jdi-bar { justify-content: space-between; }
.jdi .jdi-top { margin-bottom: 18px; gap: 16px; }
.jdi .jdi-title { gap: 12px; }
.jdi h2 { font: inherit; font-size: clamp(20px, 2.1cqi, 25px); font-weight: 720; letter-spacing: -.035em; color: var(--ink); }
.jdi .jdi-logo {
  display: grid; place-items: center; flex: none; width: 40px; height: 40px;
  background: #04775e; border-radius: 12px; color: white;
  box-shadow: inset 0 1px 0 #ffffff40, 0 3px 7px #00644c1a;
}
.jdi .jdi-logo svg { width: 26px; height: 26px; stroke-width: 2.2; }
.jdi .jdi-heading { font: inherit; font-weight: 680; font-size: 16px; gap: 8px; color: var(--ink); }
.jdi .jdi-heading svg { color: var(--jade); width: 19px; height: 19px; }
.jdi .jdi-btn {
  appearance: none; display: inline-flex; justify-content: center; align-items: center;
  flex: none; max-width: 100%; gap: 6px; padding: 0 13px; min-height: 36px;
  color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 8px;
  cursor: pointer; font: inherit; font-size: 13px; font-weight: 570;
  transition: transform .14s ease, opacity .14s ease;
}
.jdi .jdi-btn:disabled { opacity: .45; cursor: default; }
.jdi .jdi-btn:enabled:hover { border-color: var(--jade); color: var(--jade); }
.jdi .jdi-btn:enabled:active { transform: translateY(1px); }
.jdi .jdi-btn[aria-pressed='true'] { color: var(--jade); background: var(--green-bg); border-color: color-mix(in srgb, var(--jade) 32%, var(--card)); }
.jdi .jdi-primary { background: #04785d; color: white; border-color: transparent; }
.jdi .jdi-primary:enabled:hover { color: white; background: #00654d; }
.jdi .jdi-group { display: flex; padding: 3px; background: color-mix(in srgb, var(--line) 56%, var(--canvas)); border-radius: 9px; }
.jdi .jdi-group .jdi-btn { min-height: 30px; padding-inline: 11px; font-size: 12px; color: var(--muted); background: transparent; border: 0; border-radius: 6px; }
.jdi .jdi-group .jdi-btn[aria-pressed='true'] { background: var(--card); color: var(--jade); box-shadow: 0 1px 4px #203d3620; }
.jdi .jdi-mask, .jdi .jdi-clear { background: transparent; padding: 0 4px; color: var(--muted); }
.jdi .jdi-mask, .jdi .jdi-clear, .jdi :is(.jdi-mask,.jdi-clear):enabled:hover { border-color: transparent; }
.jdi .jdi-mask { padding-inline-end: 10px; }
.jdi .jdi-switch { width: 32px; height: 18px; background: light-dark(#9aaea9, #576b65); padding: 3px; border-radius: 20px; margin-left: 2px; }
.jdi .jdi-switch::before { content: ''; display: block; background: #fff; width: 12px; height: 12px; border-radius: 50%; transition: transform .18s ease; }
.jdi [aria-checked='true'] .jdi-switch { background: #058365; }
.jdi [aria-checked='true'] .jdi-switch::before { transform: translateX(14px); }
.jdi .jdi-notice {
  display: flex; align-items: center; gap: 9px; padding: 11px 15px; margin-bottom: 16px;
  background: var(--green-bg); color: var(--jade); border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--jade) 18%, transparent); font-weight: 540; font-size: 13px;
}
.jdi .jdi-notice svg { width: 18px; height: 18px; }
.jdi .jdi-feedback:not(:empty) { color: var(--jade); font-size: 13px; margin-block: -3px 12px; }
.jdi .jdi-card { padding: var(--space); border-radius: 15px; border: 1px solid var(--line); background: var(--card); box-shadow: 0 2px 5px #12342c04; }
.jdi .jdi-entry { margin-bottom: 16px; padding-block: 16px 13px; }
.jdi .jdi-entry .jdi-btn { min-height: 30px; font-size: 12px; }
.jdi .jdi-entry .jdi-tools { gap: 7px; }
.jdi .jdi-clear { margin-inline-start: 6px; }
.jdi .jdi-clear svg { width: 15px; }
.jdi .jdi-size, .jdi .jdi-count { font: 12px var(--mono); color: var(--muted); }
.jdi .jdi-editor { position: relative; margin-block: 13px 10px; }
.jdi .jdi-input, .jdi .jdi-preview, .jdi .jdi-manual {
  display: block; width: 100%; padding: 12px 14px; min-height: 96px; height: 96px;
  border-radius: 9px; border: 1px solid var(--line); background: var(--well); color: var(--ink);
  font: 13px/1.72 var(--mono); word-break: break-all; white-space: pre-wrap; overflow-wrap: anywhere;
  resize: vertical; overflow-y: auto; scrollbar-gutter: stable;
}
.jdi .jdi-manual { height: 150px; margin: 0 auto 16px; }
.jdi .jdi-preview { display: none; position: absolute; inset: 0; height: 100%; background: transparent; border-color: transparent; overflow: hidden; pointer-events: none; }
.jdi .jdi-editor[data-preview='true']:not(:focus-within) .jdi-preview { display: block; }
.jdi .jdi-editor[data-preview='true']:not(:focus-within) .jdi-input { color: transparent; }
.jdi .jdi-input::placeholder { color: var(--muted); opacity: .78; }
.jdi .jdi-input[aria-invalid='true'] { border-color: var(--red); }
.jdi .jdi-head { color: var(--jade); }
.jdi .jdi-body { color: var(--blue); }
.jdi .jdi-sig { color: var(--amber); }
.jdi .jdi-legend { display: inline-flex; align-items: center; gap: 7px; font: 600 13px var(--mono); }
.jdi .jdi-legend::before { content: ''; background: currentColor; width: 8px; height: 8px; border-radius: 3px; }
.jdi .jdi-meta .jdi-inline { gap: 8px 20px; }
.jdi .jdi-meta .jdi-legend { font-weight: 500; font-size: 12px; }
.jdi .jdi-status { color: var(--tone); gap: 4px; font-size: 12px; }
.jdi .jdi-status svg { stroke-width: 2.5; }
.jdi .jdi-layout { display: grid; grid-template-columns: minmax(0, 1.06fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.jdi .jdi-stack { display: grid; gap: 16px; }
.jdi .jdi-part { margin-top: 16px; }
.jdi .jdi-json {
  background: var(--well); border: 1px solid var(--line); border-radius: 9px;
  margin-top: 9px; padding: 10px 14px; font: 13px/1.62 var(--mono); color: var(--muted);
  white-space: pre-wrap; overflow-wrap: anywhere; overflow: auto; max-height: 380px; tab-size: 2;
}
.jdi .jdi-json-key { color: var(--ink); }
.jdi .jdi-string { color: var(--jade); }
.jdi .jdi-number { color: var(--blue); }
.jdi .jdi-details { border-top: 1px solid var(--line); padding-top: 13px; margin-top: 16px; font-size: 13px; }
.jdi .jdi-details summary { cursor: pointer; color: var(--muted); font-weight: 560; }
.jdi .jdi-details dl { display: grid; grid-template-columns: auto 1fr; gap: 8px 18px; margin-top: 12px; }
.jdi .jdi-details dt { font: 13px/1.55 var(--mono); color: var(--jade); }
.jdi .jdi-compare summary { color: var(--jade); }
.jdi .jdi-compare[open] summary { margin-bottom: 12px; }
.jdi .jdi-diff-section { border-top: 1px solid var(--line); padding-top: 12px; margin-top: 12px; }
.jdi .jdi-diff-section .jdi-bar { font-size: 12px; font-variant-numeric: tabular-nums; }
.jdi .jdi-diff-list { margin-top: 9px; padding: 0 12px; border-radius: 9px; background: var(--well); max-height: 300px; overflow: auto; }
.jdi .jdi-diff-row { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(0, 2fr); align-items: baseline; gap: 6px 14px; padding: 9px 0; }
.jdi .jdi-diff-row + .jdi-diff-row { border-top: 1px solid var(--line); }
.jdi .jdi-diff-row code { font: 13px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.jdi .jdi-diff-row code:only-of-type { grid-column: 2 / -1; }
.jdi .jdi-zones .jdi-btn { min-height: 24px; padding-inline: 8px; }
.jdi .jdi-badge { display: inline-flex; align-items: center; font-weight: 560; font-size: 12px; line-height: 20px; padding: 2px 9px; border-radius: 20px; color: var(--tone); background: var(--tint); }
.jdi .jdi-meter { display: flex; gap: 12px; align-items: center; margin: 16px 0 4px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.jdi .jdi-meter span { flex: none; }
.jdi .jdi-progress { appearance: none; flex: 1; height: 7px; border-radius: 6px; overflow: hidden; background: var(--line); border: none; color: var(--tone); }
.jdi .jdi-progress::-webkit-progress-bar { background: var(--line); }
.jdi .jdi-progress::-webkit-progress-value { border-radius: 6px; background: var(--tone); }
.jdi .jdi-progress::-moz-progress-bar { border-radius: 6px; background: var(--tone); }
.jdi .jdi-points { margin-top: 13px; }
.jdi .jdi-point { position: relative; display: grid; align-items: center; grid-template-columns: 32px auto 1fr auto; gap: 8px; padding: 10px 0 10px 21px; font-size: 13px; }
.jdi .jdi-point:last-child { padding-bottom: 4px; }
.jdi .jdi-point::before { position: absolute; left: 1px; top: 16px; content: ''; height: 9px; width: 9px; border-radius: 50%; border: 2px solid var(--tone); }
.jdi .jdi-point:not(:last-child)::after { position: absolute; content: ''; top: 27px; bottom: -14px; left: 5px; width: 1px; background: var(--line); }
.jdi .jdi-point code { color: var(--ink); font: 600 13px var(--mono); }
.jdi .jdi-point time { color: var(--muted); font: 12px/1.5 var(--mono); }
.jdi .jdi-relative { text-align: end; font-size: 12px; color: var(--tone); }
.jdi .jdi-checks { list-style: none; padding: 0; margin-top: 11px; font-size: 13px; }
.jdi .jdi-checks li { padding-block: 12px; display: flex; align-items: baseline; gap: 11px; }
.jdi .jdi-checks li + li { border-top: 1px solid var(--line); }
.jdi .jdi-checks li:last-child { padding-bottom: 2px; }
.jdi .jdi-checks .jdi-badge { flex: none; padding: 1px 8px; border-radius: 6px; }
.jdi .jdi-muted { color: var(--muted); }
@container jdi (max-width: 1060px) {
  .jdi .jdi-point { grid-template-columns: 32px 1fr auto; gap: 2px 8px; }
  .jdi .jdi-point time { grid-row: 2; grid-column: 1 / -1; }
}
@container jdi (max-width: 760px) {
  .jdi .jdi-layout { grid-template-columns: minmax(0, 1fr); }
  .jdi .jdi-top { gap: 12px; }
  .jdi .jdi-tools { gap: 7px; }
  .jdi .jdi-entry .jdi-btn { padding-inline: 8px; }
  .jdi .jdi-clear { margin: 0; }
  .jdi .jdi-input { height: 118px; }
}
@container jdi (max-width: 500px) {
  .jdi .jdi-diff-row { grid-template-columns: auto minmax(0, 1fr); column-gap: 9px; }
  .jdi .jdi-diff-row code:last-child { grid-column: 2; }
  .jdi .jdi-btn { padding-inline: 9px; }
  .jdi .jdi-mask { padding-left: 0; }
  .jdi .jdi-top .jdi-tools { display: grid; grid-template-columns: 1fr 1fr; width: 100%; }
  .jdi .jdi-group .jdi-btn { padding-inline: 3px; font-size: 11px; flex: 1 1 auto; }
  .jdi .jdi-entry .jdi-tools { display: grid; grid-template-columns: 1fr 1fr; width: 100%; }
  .jdi .jdi-meta .jdi-inline { gap: 9px; }
  .jdi .jdi-meta .jdi-legend { font-size: 11px; gap: 4px; }
  .jdi .jdi-input { height: 141px; }
  .jdi .jdi-input, .jdi .jdi-preview, .jdi .jdi-json { padding-inline: 10px; font-size: 12px; }
  .jdi .jdi-bar { gap: 9px; }
}
@media (prefers-reduced-motion: reduce) {
  .jdi .jdi-btn, .jdi .jdi-switch::before { transition: none; }
  .jdi .jdi-btn:enabled:active { transform: none; }
}
`;

export function injectClaimStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = doc.createElement('style');
    style.setAttribute('data-jwt-decode-inspector', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).append(style);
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
