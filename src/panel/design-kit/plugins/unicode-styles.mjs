const documents = new WeakMap();

const jade = `
  color-scheme: light;
  --ue-bg: #f4f8f6; --ue-paper: #fff; --ue-inset: #f6f9f8;
  --ue-ink: #172e29; --ue-muted: #5d726c; --ue-line: #dce6e2; --ue-edge: #cbdad4;
  --ue-accent: #00765a; --ue-tint: #e0f5ec; --ue-solid: #007456; --ue-on: #fff;
  --ue-warn: #8a4904; --ue-warn-bg: #fff1d6; --ue-danger: #b42337; --ue-danger-bg: #ffe6ea;
  --ue-alt: #6444a2; --ue-alt-bg: #f0eafa; --ue-shadow: 0 2px 4px #11382904;
`;
const obsidian = `
  color-scheme: dark;
  --ue-bg: #0e1415; --ue-paper: #182021; --ue-inset: #11191a;
  --ue-ink: #e5f1ed; --ue-muted: #a1b6b0; --ue-line: #2c3939; --ue-edge: #40524f;
  --ue-accent: #68e2b7; --ue-tint: #193d34; --ue-solid: #66dfb2; --ue-on: #092a20;
  --ue-warn: #ffce83; --ue-warn-bg: #422f18; --ue-danger: #ff9ba8; --ue-danger-bg: #4b202b;
  --ue-alt: #d2baff; --ue-alt-bg: #352949; --ue-shadow: none;
`;

const css = `
.uei {
  ${jade}
  --ue-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  container: uei / inline-size;
  width: 100%; min-width: 0; padding: clamp(10px, 2.2%, 26px);
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px;
  color: var(--ue-ink); background: var(--ue-bg);
  font: 14px/1.5 system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left; overflow-wrap: anywhere; font-variant-numeric: tabular-nums;
}
@media (prefers-color-scheme: dark) { .uei { ${obsidian} } }
:is([data-theme='light'], [data-theme='jade'], .light) .uei { ${jade} }
:is([data-theme='dark'], [data-theme='obsidian'], [data-color-scheme='dark'], .dark) .uei { ${obsidian} }
.uei, .uei *, .uei *::before { box-sizing: border-box; min-width: 0; }
.uei [hidden] { display: none !important; }
.uei :is(h1,h2,h3,dl,dd) { margin: 0; }
.uei svg {
  width: 1.15em; height: 1.15em; flex: none; color: inherit; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}
.uei :is(h1,h2,h3) { display: flex; align-items: center; gap: 8px; color: var(--ue-ink); font-weight: 650; }
.uei h1 { font-size: 21px; letter-spacing: -.4px; gap: 11px; }
.uei h2 { font-size: 16px; }
.uei h3 { font-size: 13px; font-weight: 550; }
.uei :is(h2,h3) svg { color: var(--ue-accent); }
.uei .uei-brand {
  display: grid; place-items: center; flex: none; width: 37px; height: 37px;
  border-radius: 11px; background: var(--ue-solid); color: var(--ue-on);
}
.uei .uei-muted { color: var(--ue-muted); font-size: 12px; }
.uei :is(button,select,textarea,input) { margin: 0; color: inherit; font: inherit; max-width: 100%; }
.uei :is(button,select) {
  font-size: 13px; font-weight: 550; line-height: 1.4; padding: 6px 11px;
  border: 1px solid var(--ue-line); border-radius: 7px; cursor: pointer; background: var(--ue-paper);
}
.uei button {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  transition: transform .12s ease, opacity .12s ease;
}
.uei button:active:not(:disabled) { transform: translateY(1px); }
.uei button:disabled { opacity: .45; cursor: default; }
.uei :is(button,select,textarea,input):focus-visible { outline: 2px solid var(--ue-accent); outline-offset: 2px; }
.uei :is(.uei-header,.uei-line,.uei-samples,.uei-options,.uei-format,.uei-toggle) {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
}
.uei :is(.uei-header,.uei-line) { justify-content: space-between; }
.uei .uei-header { gap: 12px; padding-block: 2px; }
.uei .uei-samples > span { margin-right: 3px; }
.uei .uei-sample { color: var(--ue-muted); }
.uei .uei-sample[aria-pressed=true], .uei .uei-sample:hover {
  color: var(--ue-accent); border-color: var(--ue-accent); background: var(--ue-tint);
}
.uei .uei-clear { background: transparent; border-color: transparent; color: var(--ue-muted); }
.uei .uei-clear:hover:not(:disabled) { color: var(--ue-danger); background: var(--ue-danger-bg); }
.uei .uei-panel {
  border: 1px solid var(--ue-line); border-radius: 13px; background: var(--ue-paper); box-shadow: var(--ue-shadow);
}
.uei .uei-stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); overflow: hidden; }
.uei .uei-stat { position: relative; padding: 14px clamp(12px, 2.3cqw, 30px); }
.uei .uei-stat + .uei-stat::before {
  content: ''; position: absolute; left: 0; top: 22%; bottom: 22%; border-left: 1px solid var(--ue-line);
}
.uei dt { display: flex; align-items: center; gap: 5px; font-size: 13px; color: var(--ue-muted); }
.uei dd { font: 600 26px/1.35 var(--ue-mono); letter-spacing: -.8px; margin-top: 4px; }
.uei .uei-stat:first-child dd { color: var(--ue-accent); }
.uei .uei-warning { background: var(--ue-warn-bg); color: var(--ue-warn); }
.uei .uei-warning dt { color: inherit; }
.uei .uei-stat.uei-warning::before { display: none; }
.uei .uei-locate {
  font: inherit; letter-spacing: inherit; gap: 8px; padding: 0; background: transparent; border: 0;
  opacity: 1; vertical-align: top;
}
.uei .uei-locate:not(:disabled)::after { content: ''; position: absolute; inset: 0; }
.uei .uei-locate:active:not(:disabled) { transform: none; }
.uei .uei-locate svg { width: 17px; height: 17px; transition: transform .12s ease; }
.uei .uei-locate:disabled svg { display: none; }
.uei .uei-locate:hover svg { transform: translateX(2px); }
.uei .uei-panels {
  position: relative; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 396px), 1fr)); gap: 16px;
}
.uei :is(.uei-input,.uei-conversion) {
  display: flex; flex-direction: column; gap: 12px; padding: 18px 20px;
}
.uei .uei-primary { background: var(--ue-solid); color: var(--ue-on); border-color: transparent; padding-inline: 14px; }
.uei .uei-primary:hover:not(:disabled) { opacity: .87; }
.uei :is(textarea,.uei-preview) {
  font: 15px/1.65 var(--ue-mono); overflow-wrap: anywhere; white-space: pre-wrap; unicode-bidi: isolate;
  tab-size: 4; scrollbar-width: thin;
}
.uei textarea { width: 100%; display: block; resize: none; background: transparent; border: none; }
.uei textarea::placeholder { color: var(--ue-muted); opacity: .85; font-size: 13px; }
.uei .uei-source {
  flex: 1 0 106px; min-height: 106px; padding: 12px 14px; font-size: 17px; background: var(--ue-paper);
  border: 1px solid var(--ue-edge); border-radius: 8px;
}
.uei .uei-source:focus { border-color: var(--ue-accent); outline: 2px solid var(--ue-tint); outline-offset: 0; }
.uei .uei-preview-head { margin-top: 2px; }
.uei .uei-preview {
  padding: 12px; min-height: 58px; max-height: 138px; overflow: auto;
  background: var(--ue-inset); border-radius: 8px; line-height: 2;
}
.uei .uei-marker {
  display: inline; vertical-align: 1px; font: 600 12px/1.5 var(--ue-mono); padding: 2px 5px; margin: 0 3px;
  border: 1px solid currentColor; border-radius: 6px;
}
.uei .uei-marker:hover { text-decoration: underline; }
.uei .uei-detail { color: var(--ue-muted); font-size: 12px; }
.uei .uei-detail:empty, .uei .uei-notice:empty { display: none; }
.uei .uei-options { column-gap: 20px; margin-top: auto; }
.uei .uei-toggle { cursor: pointer; color: var(--ue-muted); font-size: 13px; gap: 7px; }
.uei .uei-toggle input { width: 15px; height: 15px; accent-color: var(--ue-solid); cursor: pointer; }
.uei .uei-format { gap: 12px; }
.uei select { padding: 5px 8px; color: var(--ue-accent); }
.uei .uei-tabs { display: inline-flex; flex-wrap: wrap; padding: 3px; background: var(--ue-inset); border-radius: 8px; }
.uei .uei-tabs button { flex: auto; padding: 4px 10px; border-color: transparent; color: var(--ue-muted); background: transparent; }
.uei .uei-tabs button:hover { color: var(--ue-accent); }
.uei .uei-tabs [aria-pressed=true] {
  color: var(--ue-accent); background: var(--ue-paper); border-color: var(--ue-line); border-radius: 6px;
  box-shadow: 0 1px 3px #102e2410;
}
.uei .uei-output {
  display: flex; align-items: start; gap: 4px; padding: 8px;
  border: 1px solid var(--ue-line); border-radius: 8px; background: var(--ue-inset);
}
.uei .uei-output textarea { flex: 1; height: 66px; padding: 2px 4px; color: var(--ue-accent); font-size: 14px; }
.uei .uei-output textarea[aria-invalid=true] { color: var(--ue-danger); }
.uei .uei-copy { padding: 5px 8px; font-size: 12px; color: var(--ue-muted); }
.uei .uei-copy:hover:not(:disabled) { color: var(--ue-accent); border-color: currentColor; }
.uei .uei-normal-head { padding-top: 14px; border-top: 1px solid var(--ue-line); margin-top: 2px; }
.uei .uei-normal-head + .uei-output textarea { height: 44px; color: var(--ue-ink); }
.uei .uei-conversion > .uei-muted { margin-top: -4px; }
.uei .uei-notice {
  position: absolute; bottom: 6px; left: 50%; transform: translateX(-50%); pointer-events: none;
  width: max-content; max-width: 95%; background: var(--ue-ink); color: var(--ue-paper);
  border-radius: 8px; padding: 8px 14px; font-size: 13px;
}
.uei .uei-anatomy { overflow: hidden; }
.uei .uei-anatomy > .uei-line { padding: 16px 20px; }
.uei .uei-export { color: var(--ue-accent); background: var(--ue-tint); border-color: transparent; }
.uei .uei-export:hover { border-color: currentColor; }
.uei .uei-report { padding: 0 20px 16px; }
.uei .uei-report-text {
  height: 220px; margin-top: 8px; padding: 12px; resize: vertical; font-size: 13px;
  background: var(--ue-inset); border: 1px solid var(--ue-line); border-radius: 8px;
}
.uei .uei-anatomy > .uei-hit-controls { padding-block: 8px; background: var(--ue-inset); }
.uei .uei-hit-position { color: var(--ue-accent); font: 600 13px/1.5 var(--ue-mono); }
.uei .uei-empty { text-align: center; padding: 36px 14px; color: var(--ue-muted); }
.uei .uei-scroll { max-height: 540px; overflow: auto; scrollbar-width: thin; }
.uei table { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; color: inherit; }
.uei :is(td,th) { padding: 10px 8px; text-align: left; border-top: 1px solid var(--ue-line); }
.uei th {
  position: sticky; top: 0; z-index: 1; background: var(--ue-inset); color: var(--ue-muted); font-size: 12px; font-weight: 550;
}
.uei th:first-child { width: 8%; }
.uei th:nth-child(2) { width: 12%; }
.uei :is(th,td):first-child { padding-left: 20px; color: var(--ue-muted); }
.uei td { font: 13px/22px var(--ue-mono); white-space: pre-wrap; vertical-align: middle; }
.uei tbody tr:hover { background: var(--ue-inset); }
.uei tbody tr.uei-hit { background: var(--ue-tint); box-shadow: inset 3px 0 var(--ue-accent); scroll-margin-top: 44px; }
.uei .uei-glyph {
  display: inline-block; max-width: 100%; min-width: min(36px, 100%); padding: 5px 7px; border-radius: 7px;
  text-align: center; font: 550 17px/24px system-ui, sans-serif; background: var(--ue-inset); unicode-bidi: isolate;
}
.uei .uei-points { color: var(--ue-accent); font-weight: 600; }
.uei .uei-tags { display: flex; gap: 4px; flex-wrap: wrap; color: var(--ue-muted); }
.uei .uei-tag, .uei .uei-glyph:is(.uei-invisible,.uei-space,.uei-bidi,.uei-control) {
  padding: 2px 7px; border-radius: 5px; font: 550 12px/19px system-ui, sans-serif;
}
.uei :is(.uei-invisible,.uei-space) { color: var(--ue-warn); background: var(--ue-warn-bg); }
.uei :is(.uei-bidi,.uei-control) { color: var(--ue-danger); background: var(--ue-danger-bg); }
.uei .uei-confusable { color: var(--ue-alt); background: var(--ue-alt-bg); }
.uei .uei-extra { color: var(--ue-accent); background: var(--ue-tint); }
@container uei (max-width: 760px) {
  .uei .uei-header { flex-direction: column; align-items: start; }
  .uei .uei-stats { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .uei .uei-stat { grid-column: span 2; padding: 10px 12px; }
  .uei .uei-stat:nth-child(n+4) { grid-column: span 3; border-top: 1px solid var(--ue-line); }
  .uei .uei-stat:nth-child(4)::before { display: none; }
  .uei dd { font-size: 22px; }
  .uei table, .uei tbody { display: block; }
  .uei thead { display: none; }
  .uei tbody tr {
    display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; gap: 8px;
    border-top: 1px solid var(--ue-line); padding: 14px;
  }
  .uei tbody td, .uei tbody td:first-child { display: block; padding: 0; border: 0; }
  .uei td::before { display: block; content: attr(data-label); color: var(--ue-muted); font: 12px/1.6 system-ui,sans-serif; }
  .uei td:nth-child(2) { grid-area: 1 / 1; }
  .uei td:nth-child(2)::before { display: none; }
  .uei td:last-child { grid-column: 1 / -1; }
  .uei td:last-child::before { display: none; }
}
@container uei (max-width: 480px) {
  .uei h1 { font-size: 18px; }
  .uei :is(.uei-input,.uei-conversion,.uei-anatomy > .uei-line) { padding: 13px; }
  .uei .uei-samples { gap: 6px; }
  .uei :is(.uei-sample,.uei-clear,.uei-tabs button) { padding: 5px 7px; font-size: 12px; }
  .uei .uei-samples > span { display: none; }
  .uei .uei-stat { padding: 9px 8px; }
  .uei .uei-report { padding-inline: 13px; }
  .uei .uei-anatomy > .uei-line { gap: 10px; }
  .uei .uei-hit-controls .uei-format { gap: 6px; }
  .uei .uei-export, .uei .uei-hit-controls button { min-height: 36px; }
  .uei dt { font-size: 12px; }
  .uei .uei-options { column-gap: 10px; }
  .uei .uei-toggle { font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .uei button, .uei .uei-locate svg { transition: none; }
  .uei button:active:not(:disabled), .uei .uei-locate:hover svg { transform: none; }
}
`;

export function injectUnicodeStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-unicode-escape-inspector', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).append(style);
    entry = { style, refs: 0 };
    documents.set(doc, entry);
  }
  entry.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.refs === 0) {
      entry.style.remove();
      documents.delete(doc);
    }
  };
}
