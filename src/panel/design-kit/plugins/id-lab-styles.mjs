const documents = new WeakMap();

const jade = `
  color-scheme: light;
  --idl-bg: #f4f8f6;
  --idl-card: #fff;
  --idl-ink: #142e28;
  --idl-dim: #5d706a;
  --idl-muted: #6c8079;
  --idl-line: #dbe6e1;
  --idl-soft: #f2f6f4;
  --idl-green: #08755b;
  --idl-tint: #e6f7ef;
  --idl-edge: #59b89c;
  --idl-main: #08795c;
  --idl-track: #d8e5df;
  --idl-fail: #b93737;
  --idl-warn: #955c09;
  --idl-shadow: 0 4px 16px #17392e06, 0 1px 2px #17392e05;
`;
const obsidian = `
  color-scheme: dark;
  --idl-bg: #101414;
  --idl-card: #191f1f;
  --idl-ink: #e8f2ee;
  --idl-dim: #a6bbb3;
  --idl-muted: #92a69f;
  --idl-line: #303d39;
  --idl-soft: #222b29;
  --idl-green: #72dfb7;
  --idl-tint: #183a30;
  --idl-edge: #419d80;
  --idl-main: #0b795d;
  --idl-track: #374640;
  --idl-fail: #ff9896;
  --idl-warn: #e8ba64;
  --idl-shadow: 0 4px 16px #0002;
`;

const css = `
.idlab {
  ${jade}
  --idl-mono: ui-monospace, 'Cascadia Code', 'SFMono-Regular', Consolas, monospace;
  container: idlab / inline-size;
  width: 100%; min-height: 100%;
  background: var(--idl-bg); color: var(--idl-ink);
  font: 14px/1.55 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) { .idlab { ${obsidian} } }
:where(.light, [data-theme='light'], [data-theme*='jade' i], [data-color-scheme='light']) .idlab { ${jade} }
:where(.dark, [data-theme='dark'], [data-theme*='obsidian' i], [data-color-scheme='dark']) .idlab { ${obsidian} }
.idlab, .idlab *, .idlab *::before, .idlab *::after { box-sizing: border-box; }
.idlab [hidden] { display: none !important; }
.idlab :where(h2, h3, p, dl, dd, ol, ul) { margin: 0; padding: 0; }
.idlab :where(button, input) { color: inherit; font: inherit; margin: 0; min-width: 0; }
.idlab button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  border: 0; padding: 0; background: none; font-weight: 550; cursor: pointer;
  transition: transform 130ms ease, opacity 130ms ease;
}
.idlab button:active:not(:disabled) { transform: scale(.97); }
.idlab button:disabled { cursor: default; opacity: .45; }
.idlab :where(input, button):focus-visible { outline: 2px solid var(--idl-green); outline-offset: 3px; }
.idlab .idl-icon {
  width: 17px; height: 17px; flex-shrink: 0; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}
.idlab .idl-shell { max-width: 1140px; margin: auto; padding: clamp(16px, 3.5cqi, 40px); }
.idlab .idl-inline, .idlab .idl-between { display: flex; align-items: center; gap: 10px; }
.idlab .idl-between { justify-content: space-between; }
.idlab .idl-header { flex-wrap: wrap; margin-bottom: 22px; }
.idlab .idl-header .idl-inline { gap: 14px; }
.idlab .idl-logo {
  display: grid; place-items: center; width: 48px; height: 48px; border-radius: 15px;
  color: white; background: linear-gradient(145deg, #13a77d, #05654f); box-shadow: 0 4px 12px #05785824;
}
.idlab .idl-logo .idl-icon { width: 31px; height: 31px; stroke-width: 1.6; }
.idlab h2 { color: var(--idl-ink); font-size: 23px; letter-spacing: -.4px; line-height: 1.35; font-weight: 700; }
.idlab .idl-header p { margin-top: 3px; font-size: 12px; color: var(--idl-dim); letter-spacing: .9px; }
.idlab .idl-local, .idlab .idl-valid {
  display: inline-flex; gap: 6px; align-items: center; color: var(--idl-green); background: var(--idl-tint);
  font-size: 12px; font-weight: 550; border-radius: 20px; padding: 6px 11px;
}
.idlab .idl-local .idl-icon { width: 15px; height: 15px; }
.idlab .idl-tabs { display: flex; gap: 28px; border-bottom: 1px solid var(--idl-line); margin-bottom: 22px; }
.idlab .idl-tab { color: var(--idl-dim); padding: 10px 3px 13px; position: relative; font-size: 15px; }
.idlab .idl-tab:is([aria-selected=true], :hover) { color: var(--idl-green); }
.idlab .idl-tab[aria-selected=true]::after {
  content: ''; position: absolute; inset: auto 0 -1px; height: 3px; border-radius: 3px 3px 0 0;
  background: var(--idl-green);
}
.idlab .idl-panel { display: grid; gap: 20px; animation: idl-enter 180ms ease-out; }
@keyframes idl-enter { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
.idlab .idl-generator { grid-template-columns: clamp(286px, 31cqi, 338px) minmax(0, 1fr); }
.idlab .idl-inspector { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.idlab .idl-card {
  min-width: 0; background: var(--idl-card); border: 1px solid var(--idl-line);
  border-radius: 16px; box-shadow: var(--idl-shadow);
}
.idlab .idl-controls, .idlab .idl-tool { display: flex; flex-direction: column; padding: 22px; gap: 20px; }
.idlab .idl-heading {
  display: flex; align-items: center; gap: 9px; font-size: 16px; font-weight: 650; color: var(--idl-ink);
}
.idlab .idl-heading .idl-icon { color: var(--idl-green); width: 19px; height: 19px; }
.idlab .idl-field, .idlab .idl-custom label { display: grid; gap: 9px; font-size: 13px; font-weight: 550; }
.idlab .idl-hint { font-size: 12px; font-weight: 400; color: var(--idl-dim); line-height: 1.65; }
.idlab .idl-choices { display: grid; }
.idlab .idl-kind { grid-template-columns: 1fr 1fr; gap: 8px; }
.idlab .idl-kind [data-value=snowflake] { grid-column: 1 / -1; }
.idlab .idl-node { grid-column: 1 / -1; grid-template-columns: 1fr 88px; align-items: center; }
.idlab .idl-tool > .idl-between { flex-wrap: wrap; }
.idlab .idl-option { min-height: 36px; border-radius: 8px; font-size: 13px; color: var(--idl-dim); }
.idlab .idl-option:hover { color: var(--idl-green); }
.idlab .idl-kind .idl-option { border: 1px solid var(--idl-line); }
.idlab .idl-kind .idl-option::before {
  content: ''; width: 12px; height: 12px; border: 1px solid var(--idl-muted); border-radius: 50%;
}
.idlab .idl-kind [aria-pressed=true] {
  color: var(--idl-green); background: var(--idl-tint); border-color: var(--idl-edge);
}
.idlab .idl-kind [aria-pressed=true]::before { border: 4px solid var(--idl-green); }
.idlab .idl-format { grid-template-columns: repeat(3, 1fr); padding: 4px; border-radius: 10px; background: var(--idl-soft); }
.idlab .idl-format .idl-option { min-height: 30px; border-radius: 7px; }
.idlab .idl-format [aria-pressed=true] { color: var(--idl-green); background: var(--idl-card); box-shadow: 0 1px 4px #122d251a; }
.idlab .idl-custom { display: grid; grid-template-columns: 68px minmax(0, 1fr); gap: 10px; }
.idlab .idl-input:not([type=range]) {
  width: 100%; background: var(--idl-card); border: 1px solid var(--idl-line); border-radius: 9px;
  padding: 10px 12px; color: var(--idl-ink); font: 14px/1.5 var(--idl-mono);
}
.idlab .idl-custom .idl-input:not([type=range]) { padding: 8px; font-size: 12px; }
.idlab .idl-input::placeholder { color: var(--idl-muted); font-family: system-ui, sans-serif; opacity: 1; }
.idlab .idl-badge {
  min-width: 26px; text-align: center; padding: 2px 8px; border-radius: 7px;
  font: 600 13px/1.5 var(--idl-mono); color: var(--idl-green); background: var(--idl-tint);
}
.idlab input[type=range] {
  appearance: none; cursor: pointer; width: 100%; height: 18px; padding: 0; border: none;
  background: linear-gradient(to right, var(--idl-green) var(--idl-fill), var(--idl-track) var(--idl-fill)) center / 100% 5px no-repeat;
}
.idlab input[type=range]::-webkit-slider-thumb {
  appearance: none; width: 16px; height: 16px; background: var(--idl-card); border-radius: 50%;
  border: 4px solid var(--idl-green); box-shadow: 0 1px 4px #0c392c22;
}
.idlab input[type=range]::-moz-range-thumb {
  width: 8px; height: 8px; background: var(--idl-card); border-radius: 50%; border: 4px solid var(--idl-green);
}
.idlab .idl-limits { font: 12px/1 var(--idl-mono); color: var(--idl-muted); margin-top: -4px; }
.idlab .idl-primary, .idlab .idl-secondary { border-radius: 9px; font-weight: 600; }
.idlab .idl-primary { margin-top: auto; background: var(--idl-main); color: white; min-height: 42px; }
.idlab .idl-primary:hover { background: #06634c; }
.idlab .idl-secondary { background: var(--idl-tint); color: var(--idl-green); font-size: 13px; padding: 8px 13px; }
.idlab .idl-secondary:hover:not(:disabled) { box-shadow: inset 0 0 0 1px var(--idl-edge); }
.idlab .idl-results { overflow: hidden; display: flex; flex-direction: column; }
.idlab .idl-results-head { padding: 16px 22px; border-bottom: 1px solid var(--idl-line); flex-wrap: wrap; }
.idlab .idl-rows { list-style: none; max-height: 440px; overflow: auto; overscroll-behavior: contain; }
.idlab .idl-row {
  display: grid; grid-template-columns: 22px minmax(0, 1fr) 32px; gap: 12px; align-items: center;
  padding: 10px 18px 10px 22px; min-height: 56px;
}
.idlab .idl-row + .idl-row { border-top: 1px solid var(--idl-line); }
.idlab .idl-row:hover { background: var(--idl-soft); }
.idlab .idl-index { font: 12px/1 var(--idl-mono); color: var(--idl-muted); user-select: none; }
.idlab .idl-code { font: 14px/1.65 var(--idl-mono); overflow-wrap: anywhere; user-select: all; color: var(--idl-ink); }
.idlab .idl-rows[data-format=json]::before, .idlab .idl-rows[data-format=json]::after {
  display: block; padding: 3px 44px; font-family: var(--idl-mono); color: var(--idl-green);
}
.idlab .idl-rows[data-format=json]::before { content: '['; }
.idlab .idl-rows[data-format=json]::after { content: ']'; }
.idlab .idl-action { width: 32px; height: 32px; border-radius: 8px; color: var(--idl-muted); }
.idlab .idl-action:hover { background: var(--idl-tint); color: var(--idl-green); }
.idlab .idl-footer { margin-top: auto; padding: 13px 22px; font-size: 12px; border-top: 1px solid var(--idl-line); color: var(--idl-dim); }
.idlab .idl-status { color: var(--idl-green); }
.idlab .idl-error, .idlab .idl-status[data-state=error] { color: var(--idl-fail); }
.idlab .idl-results .idl-error { padding: 20px; }
.idlab .idl-link { color: var(--idl-green); font-size: 12px; }
.idlab .idl-link:hover { text-decoration: underline; }
.idlab .idl-clearable { position: relative; }
.idlab .idl-clearable .idl-input:not([type=range]) { padding-right: 42px; }
.idlab .idl-clearable .idl-action { position: absolute; top: 50%; right: 6px; translate: 0 -50%; }
.idlab .idl-decoded { border-top: 1px solid var(--idl-line); padding-top: 20px; }
.idlab .idl-empty { display: grid; justify-items: center; padding: 36px 0; gap: 12px; color: var(--idl-dim); text-align: center; font-size: 13px; }
.idlab .idl-empty .idl-icon { width: 38px; height: 38px; stroke-width: 1.3; color: var(--idl-edge); }
.idlab .idl-details { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 14px 20px; margin-top: 20px; font-size: 13px; }
.idlab .idl-details dt, .idlab .idl-metrics dt { color: var(--idl-dim); }
.idlab .idl-details dd { font: 14px/1.5 var(--idl-mono); overflow-wrap: anywhere; }
.idlab .idl-meter { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.idlab .idl-meter span { height: 6px; border-radius: 3px; background: var(--idl-track); }
.idlab .idl-strength { color: var(--idl-muted); }
.idlab [data-level='1'] { color: var(--idl-fail); }
.idlab [data-level='2'] { color: var(--idl-warn); }
.idlab [data-level='3'], .idlab [data-level='4'] { color: var(--idl-green); }
.idlab .idl-meter[data-level='1'] span:first-child, .idlab .idl-meter[data-level='2'] span:nth-child(-n+2),
.idlab .idl-meter[data-level='3'] span:nth-child(-n+3), .idlab .idl-meter[data-level='4'] span { background: currentColor; }
.idlab .idl-metrics { display: grid; grid-template-columns: repeat(3, 1fr); border-radius: 10px; padding: 14px 0; background: var(--idl-soft); text-align: center; }
.idlab .idl-metrics div + div { border-left: 1px solid var(--idl-line); }
.idlab .idl-metrics dt { font-size: 12px; }
.idlab .idl-metrics dd { font: 600 19px/1.5 var(--idl-mono); margin-top: 3px; }
.idlab .idl-tips { display: grid; gap: 5px; padding-left: 18px; font-size: 13px; }
.idlab .idl-tips li::marker { color: var(--idl-green); }

@container idlab (max-width: 810px) {
  .idlab .idl-panel { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .idlab .idl-controls { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: center; gap: 16px; }
  .idlab .idl-controls > :is(.idl-heading, .idl-field:first-of-type, .idl-custom, .idl-primary) { grid-column: 1 / -1; }
}
@container idlab (min-width: 521px) and (max-width: 810px) {
  .idlab .idl-kind { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .idlab .idl-kind [data-value=snowflake] { grid-column: auto; }
}
@container idlab (max-width: 520px) {
  .idlab .idl-controls { display: flex; align-items: stretch; }
  .idlab .idl-controls, .idlab .idl-tool { padding: 16px; }
  .idlab .idl-kind { grid-template-columns: 1fr 1fr; }
  .idlab .idl-results-head, .idlab .idl-footer { padding: 13px 16px; }
  .idlab .idl-row { gap: 6px; grid-template-columns: 18px minmax(0, 1fr) 32px; padding: 8px 10px 8px 16px; }
  .idlab .idl-code { font-size: 13px; }
  .idlab .idl-tabs { gap: 18px; margin-bottom: 16px; }
  .idlab .idl-tab { font-size: 14px; }
  .idlab .idl-header { margin-bottom: 14px; }
  .idlab .idl-local { padding: 5px 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .idlab .idl-panel { animation: none; }
  .idlab button { transition: none; }
  .idlab button:active:not(:disabled) { transform: none; }
}
`;

export function injectIdLabStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-id-lab-styles', '');
    style.textContent = css;
    doc.head.append(style);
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
