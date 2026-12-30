const installed = new WeakMap();

const dark = `
  color-scheme: dark;
  --bg: #101615; --panel: #19211f; --soft: #121b19; --line: #31423d;
  --ink: #eff8f5; --muted: #adbfba; --jade: #60dfb7; --tint: #163c32;
  --red: #ff939b; --orange: #ffd087; --blue: #92caff; --violet: #cbb0ff;
  --trace: #7fdbdf; --unknown: #c0c8d4; --bar: #42c69b; --danger: #fa7985;
`;

const styles = `
.lvf {
  color-scheme: light;
  --bg: #f2f7f5; --panel: #fff; --soft: #f6f9f8; --line: #dce6e2;
  --ink: #162f28; --muted: #536a62; --jade: #00694f; --tint: #e0f5ed;
  --red: #ac2037; --orange: #894900; --blue: #135aa3; --violet: #6743a5;
  --trace: #086971; --unknown: #515f73; --bar: #27ae87; --danger: #de4e61;
  --mono: ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace;
  container: log-viewer / inline-size;
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px;
  inline-size: 100%; padding: clamp(8px, 2%, 24px); border-radius: 16px;
  background: var(--bg); color: var(--ink); text-align: left;
  font: 14px/1.5 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
}
@media (prefers-color-scheme: dark) {
  .lvf:not([data-theme='light'] .lvf, [data-theme='jade'] .lvf) { ${dark} }
}
:is([data-theme='dark'], [data-theme='obsidian'], [data-color-scheme='dark'], .dark) .lvf { ${dark} }
.lvf, .lvf * { box-sizing: border-box; min-width: 0; }
.lvf [hidden] { display: none !important; }
.lvf [data-level='ERROR'] { --level: var(--red); }
.lvf [data-level='WARN'] { --level: var(--orange); }
.lvf [data-level='INFO'] { --level: var(--blue); }
.lvf [data-level='DEBUG'] { --level: var(--violet); }
.lvf [data-level='TRACE'] { --level: var(--trace); }
.lvf [data-level='UNKNOWN'] { --level: var(--unknown); }
.lvf h2, .lvf h3, .lvf p, .lvf pre { margin: 0; color: inherit; }
.lvf h2 { font-size: 21px; font-weight: 700; line-height: 1.35; }
.lvf h3 { font-size: 14px; line-height: 1.4; font-weight: 650; }
.lvf svg {
  flex: none; width: 16px; height: 16px; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}
.lvf :is(input, button, textarea, select) {
  font: inherit; color: inherit; background: transparent; margin: 0; padding: 0;
  border: 0; max-width: 100%; accent-color: var(--jade);
}
.lvf :is(button, select, summary, .lvf-check, input[type='checkbox']) { cursor: pointer; }
.lvf :is(button, select, summary, textarea, input):focus-visible,
.lvf :is(.lvf-search, .lvf-date):focus-within { outline: 2px solid var(--jade); outline-offset: 2px; }
.lvf .lvf-fields input:not([type='checkbox']) { outline: none; }
.lvf button { transition: transform .14s ease, opacity .14s ease; }
.lvf button:disabled { opacity: .45; cursor: default; }
.lvf button:enabled:active { transform: translateY(1px); }
.lvf :is(.lvf-header, .lvf-private, .lvf-toolbar, .lvf-caption, .lvf-actions, .lvf-meta, .lvf-fields,
  .lvf-levels, .lvf-check, .lvf-date, .lvf-search, .lvf-pager, .lvf-range, .lvf-key) {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
}
.lvf .lvf-header { gap: 11px; padding: 0 2px 3px; }
.lvf .lvf-logo {
  display: grid; place-items: center; background: #05785b; color: #fff;
  width: 36px; height: 36px; border-radius: 11px; box-shadow: 0 3px 8px #005f4820;
}
.lvf-logo svg { width: 23px; height: 23px; stroke-width: 2.2; }
.lvf .lvf-private { margin-left: auto; gap: 4px; color: var(--jade); font-size: 12px; }
.lvf .lvf-card {
  border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px;
  background: var(--panel); box-shadow: 0 2px 4px #032f2104;
}
.lvf .lvf-toolbar, .lvf .lvf-range { justify-content: space-between; }
.lvf .lvf-btn, .lvf .lvf-format {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border: 1px solid var(--line); border-radius: 8px; padding: 6px 11px;
  min-height: 34px; font-size: 13px; font-weight: 550; line-height: 1.4; background: var(--panel);
}
.lvf .lvf-format { padding-inline: 8px; }
.lvf .lvf-primary { background: #05785b; color: white; border-color: #05785b; }
.lvf .lvf-quiet { background: transparent; border-color: transparent; color: var(--muted); padding-inline: 7px; }
.lvf .lvf-btn:enabled:hover, .lvf .lvf-format:hover { border-color: var(--jade); color: var(--jade); background: var(--tint); }
.lvf .lvf-primary:enabled:hover { background: #006048; color: white; border-color: #006048; }
.lvf .lvf-source {
  display: block; width: 100%; height: 88px; resize: vertical; min-height: 64px;
  border-radius: 9px; border: 1px solid var(--line); margin-top: 10px; padding: 10px 12px;
  color: var(--ink); background: var(--soft); font: 12.5px/1.7 var(--mono); tab-size: 2;
}
.lvf ::placeholder { color: var(--muted); opacity: .9; }
.lvf .lvf-meta { margin-top: 7px; color: var(--muted); font-size: 12px; gap: 4px 10px; }
.lvf .lvf-limit { margin-left: auto; }
.lvf .lvf-warning { color: var(--orange); }
.lvf .lvf-status, .lvf .lvf-problem { margin-top: 8px; font-size: 13px; color: var(--jade); }
.lvf .lvf-problem, .lvf .lvf-status[data-kind='error'], .lvf [data-errors='true'] { color: var(--red); }
.lvf .lvf-search, .lvf .lvf-date {
  flex-wrap: nowrap; padding: 0 10px; height: 38px; border: 1px solid var(--line);
  border-radius: 8px; color: var(--muted); background: var(--soft); font-size: 13px;
}
.lvf .lvf-search { flex: 2 1 260px; }
.lvf .lvf-date { flex: 1 1 266px; }
.lvf .lvf-date > span, .lvf .lvf-check { flex: none; }
.lvf .lvf-search input[type='search'], .lvf .lvf-date input { flex: 1; width: 0; color: var(--ink); height: 100%; }
.lvf .lvf-date input { font-size: 12px; }
.lvf .lvf-check { gap: 5px; max-width: 100%; font-size: 13px; color: var(--muted); }
.lvf .lvf-check:has(:checked) { color: var(--jade); }
.lvf .lvf-search .lvf-check { border-left: 1px solid var(--line); padding-left: 10px; }
.lvf .lvf-check input { height: 15px; width: 15px; }
.lvf .lvf-levels .lvf-check { margin-inline: 5px; }
.lvf .lvf-origin { max-width: min(100%, 200px); text-overflow: ellipsis; }
.lvf .lvf-levels { margin-top: 12px; }
.lvf .lvf-chip {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border-radius: 20px; padding: 5px 11px; min-height: 30px; font: 600 12px/1.4 var(--mono);
  border: 1px solid var(--line); color: var(--muted); background: var(--panel);
}
.lvf .lvf-chip[data-level]::before, .lvf .lvf-key::before {
  content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor;
}
.lvf .lvf-chip[aria-pressed='true'] {
  color: var(--level, var(--jade));
  background: color-mix(in srgb, currentColor 7%, var(--panel));
  border-color: color-mix(in srgb, currentColor 26%, var(--panel));
}
.lvf .lvf-chip[data-action='all'][aria-pressed='true'] { color: var(--panel); background: var(--jade); border-color: var(--jade); }
.lvf .lvf-chip:hover { border-color: var(--level, var(--jade)); }
.lvf .lvf-count { flex: none; font-size: 12px; font-variant-numeric: tabular-nums; }
.lvf .lvf-overview { display: grid; grid-template-columns: .72fr 1.16fr 1.6fr; gap: 12px; }
.lvf .lvf-metrics { display: grid; grid-template-rows: 1fr 1fr; padding-block: 8px; }
.lvf .lvf-metric { display: grid; align-content: center; gap: 1px; padding: 6px 0; font-size: 13px; color: var(--muted); }
.lvf .lvf-metric + .lvf-metric { border-top: 1px solid var(--line); }
.lvf .lvf-number { line-height: 1.25; color: var(--jade); font-size: 25px; }
.lvf .lvf-total { color: var(--muted); font-size: 15px; }
.lvf .lvf-chart { display: flex; flex-direction: column; gap: 10px; }
.lvf .lvf-key { font-size: 12px; gap: 5px; color: var(--muted); }
.lvf .lvf-key::before { background: var(--danger); }
.lvf .lvf-bars { flex: 1; display: flex; gap: 4px; justify-content: center; min-height: 60px; }
.lvf .lvf-bucket { flex: 1; display: flex; align-items: end; max-width: 32px; background: var(--soft); border-radius: 4px; }
.lvf .lvf-bar { display: flex; align-items: end; width: 100%; border-radius: 4px; overflow: hidden; background: var(--bar); }
.lvf .lvf-bar-error { width: 100%; background: var(--danger); }
.lvf .lvf-range { color: var(--muted); font: 11px/1.3 var(--mono); }
.lvf .lvf-tag, .lvf .lvf-pattern .lvf-count {
  padding: 2px 7px; border-radius: 6px; font-size: 11px; font-weight: 650;
  color: var(--jade); background: var(--tint); line-height: 1.45;
}
.lvf .lvf-hot { display: flex; flex-direction: column; }
.lvf .lvf-hotlist { flex: 1; margin-top: 7px; display: flex; flex-direction: column; justify-content: center; }
.lvf .lvf-pattern { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 24px; text-align: left; }
.lvf .lvf-pattern:hover { color: var(--jade); background: var(--soft); }
.lvf .lvf-rank { flex: none; color: var(--muted); width: 14px; font: 12px var(--mono); }
.lvf .lvf-pattern-name, .lvf .lvf-message { flex: 1; font: 12.5px/1.6 var(--mono); white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.lvf .lvf-empty { color: var(--muted); font-size: 13px; padding: 16px 0; margin: auto; text-align: center; }
.lvf .lvf-list { margin-top: 12px; border-top: 1px solid var(--line); max-height: clamp(300px, 66vh, 760px); overflow: auto; }
.lvf .lvf-list > .lvf-empty { padding: 30px 0; }
.lvf .lvf-record { display: grid; grid-template-columns: 32px minmax(0, 1fr); align-items: start; }
.lvf .lvf-record + .lvf-record { border-top: 1px solid var(--line); }
.lvf .lvf-star { height: 38px; display: grid; place-items: center; color: var(--muted); border-radius: 6px; }
.lvf .lvf-star:focus-visible { outline-offset: -2px; }
.lvf .lvf-star:hover { background: var(--soft); color: var(--orange); }
.lvf .lvf-star[aria-pressed='true'] svg { stroke: var(--orange); fill: #f6b938; }
.lvf .lvf-row summary {
  display: grid; grid-template-columns: 16px 34px 96px 74px minmax(0, 1fr);
  align-items: center; gap: 10px; padding: 9px 4px; list-style: none; font: 12px/1.5 var(--mono);
}
.lvf .lvf-row summary::-webkit-details-marker { display: none; }
.lvf .lvf-row summary:hover, .lvf .lvf-row[open] { background: var(--soft); }
.lvf .lvf-row svg { color: var(--muted); transition: transform .16s ease; }
.lvf .lvf-row[open] svg { transform: rotate(90deg); }
.lvf .lvf-row time, .lvf .lvf-line, .lvf .lvf-muted { color: var(--muted); }
.lvf .lvf-badge {
  padding: 3px 6px; text-align: center; font: 700 12px/1.35 var(--mono); border-radius: 6px;
  color: var(--level); background: color-mix(in srgb, var(--level) 10%, var(--panel));
}
.lvf .lvf-row pre, .lvf .lvf-preview {
  padding: 12px 16px; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word;
  color: var(--ink); border-left: 3px solid var(--bar); max-height: 340px; overflow: auto; font: 12px/1.7 var(--mono);
}
.lvf .lvf-preview { margin-top: 12px; background: var(--soft); border-radius: 6px; }
.lvf .lvf-pager { justify-content: center; padding-top: 12px; border-top: 1px solid var(--line); font-size: 13px; }
@container log-viewer (max-width: 940px) {
  .lvf .lvf-search { flex-basis: 100%; }
  .lvf .lvf-overview { grid-template-columns: .7fr 1fr 1.3fr; }
}
@container log-viewer (max-width: 720px) {
  .lvf .lvf-card { padding: 12px; }
  .lvf .lvf-overview { grid-template-columns: 1fr 1.5fr; }
  .lvf .lvf-hot { grid-column: 1 / -1; }
  .lvf .lvf-row summary { grid-template-columns: 14px 34px 1fr 70px; gap: 5px; }
  .lvf .lvf-row .lvf-message { grid-column: 2 / -1; }
  .lvf .lvf-levels { gap: 6px; }
  .lvf .lvf-chip { padding: 5px 8px; }
  .lvf .lvf-actions { gap: 5px; }
}
@container log-viewer (max-width: 460px) {
  .lvf .lvf-overview { grid-template-columns: 1fr; }
  .lvf .lvf-metrics { grid-template-columns: 1fr 1fr; grid-template-rows: auto; }
  .lvf .lvf-metric + .lvf-metric { padding-left: 12px; border-top: 0; border-left: 1px solid var(--line); }
  .lvf .lvf-number { font-size: 22px; }
  .lvf .lvf-date { flex-basis: 100%; }
  .lvf .lvf-btn { padding-inline: 8px; }
  .lvf .lvf-header { gap: 6px; }
  .lvf h2 { font-size: 18px; }
}
@media (prefers-reduced-motion: reduce) {
  .lvf button, .lvf .lvf-row svg { transition: none; }
  .lvf button:enabled:active { transform: none; }
}
`;

export function injectLogStyles(doc) {
  let record = installed.get(doc);
  if (!record) {
    const style = doc.createElement('style');
    style.setAttribute('data-log-viewer-filter', '');
    style.textContent = styles;
    doc.head.append(style);
    record = { style, refs: 0 };
    installed.set(doc, record);
  }
  record.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--record.refs === 0) {
      record.style.remove();
      installed.delete(doc);
    }
  };
}
