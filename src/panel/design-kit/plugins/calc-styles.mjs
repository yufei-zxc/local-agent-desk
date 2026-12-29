const sheets = new WeakMap();

const dark = `
  color-scheme: dark;
  --uc-bg: #101513; --uc-panel: #191f1d; --uc-soft: #222b28; --uc-key: #26302d;
  --uc-text: #edf5f1; --uc-muted: #a1b3ac; --uc-line: #33413c;
  --uc-accent: #65e2b6; --uc-tint: #173e32; --uc-hover: #285544;
  --uc-danger: #ffac9f; --uc-blush: #412b2a; --uc-fill: #0b8462;
  --uc-shadow: 0 5px 18px rgb(0 0 0 / 15%);
`;

const css = `
.ufc {
  color-scheme: light;
  --uc-bg: #f3f7f5; --uc-panel: #fff; --uc-soft: #f3f6f5; --uc-key: #fff;
  --uc-text: #192f28; --uc-muted: #60746d; --uc-line: #dce7e2;
  --uc-accent: #047256; --uc-tint: #e3f6ee; --uc-hover: #ccf0e1;
  --uc-danger: #b3473a; --uc-blush: #fdf0ed; --uc-fill: #047857;
  --uc-shadow: 0 5px 20px rgb(23 65 50 / 5%);
  --uc-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  container: ufc / inline-size;
  position: relative;
  width: 100%; min-width: 0;
  background: var(--uc-bg); color: var(--uc-text);
  font: 14px/1.5 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left;
}
@media (prefers-color-scheme: dark) {
  .ufc:not(:where([data-theme="light"], [data-theme="jade"], [data-color-scheme="light"], .light) .ufc) { ${dark} }
}
:where([data-theme="dark"], [data-theme="obsidian"], [data-color-scheme="dark"], .dark) .ufc { ${dark} }
.ufc, .ufc * { box-sizing: border-box; }
.ufc [hidden] { display: none !important; }
.ufc :is(h2, h3, button, input, select) { margin: 0; color: inherit; font: inherit; letter-spacing: normal; }
.ufc button, .ufc input, .ufc select { min-width: 0; padding: 0; border: none; background: transparent; }
.ufc button {
  display: inline-flex; justify-content: center; align-items: center; gap: 7px;
  border-radius: 9px; cursor: pointer; white-space: nowrap; user-select: none;
  transition: transform 120ms ease, opacity 120ms ease;
}
.ufc button:disabled { cursor: default; opacity: .48; }
.ufc :focus-visible { outline: 3px solid var(--uc-accent); outline-offset: 2px; }
.ufc-icon, .ufc-wave { fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.ufc-icon { flex: none; width: 18px; height: 18px; stroke-width: 1.8; }
.ufc-shell { max-width: 1040px; margin: 0 auto; padding: clamp(12px, 3cqi, 28px); }
.ufc-header, .ufc-screen-bar, .ufc-hints, .ufc-side-header {
  display: flex; align-items: center; justify-content: space-between;
}
.ufc-header { gap: 16px; margin-bottom: 20px; }
.ufc .ufc-title { display: flex; align-items: center; gap: 11px; font-size: 22px; font-weight: 700; }
.ufc-title .ufc-icon { width: 38px; height: 38px; padding: 8px; border-radius: 12px; color: white; background: var(--uc-fill); }
.ufc-tabs, .ufc-groups {
  display: flex; gap: 4px; padding: 4px; border: 1px solid var(--uc-line); border-radius: 13px;
}
.ufc-tabs { background: var(--uc-panel); }
.ufc .ufc-tab, .ufc .ufc-group { flex: 1; min-height: 36px; color: var(--uc-muted); font-weight: 600; }
.ufc .ufc-tab { padding: 0 18px; }
.ufc .ufc-tab[aria-selected="true"] { background: var(--uc-fill); color: #fff; }
.ufc-layout { display: grid; grid-template-columns: minmax(0, 1.85fr) minmax(245px, 1fr); gap: 18px; }
.ufc-panel {
  min-width: 0; background: var(--uc-panel); border: 1px solid var(--uc-line);
  border-radius: 18px; box-shadow: var(--uc-shadow);
}
.ufc-main { display: flex; flex-direction: column; padding: clamp(14px, 2.4cqi, 24px); gap: 16px; }
.ufc-screen {
  position: relative; isolation: isolate; overflow: hidden; padding: 15px 20px 17px;
  border-radius: 13px; color: #fff; background: linear-gradient(113deg, #064a3e, #08664f 65%, #088462);
}
.ufc-screen::before {
  content: ''; position: absolute; inset: 0; z-index: -1;
  background-image: linear-gradient(#bcffe119 1px, transparent 1px), linear-gradient(90deg, #bcffe119 1px, transparent 1px);
  background-size: 24px 24px; mask-image: linear-gradient(90deg, transparent 10%, #000);
}
.ufc-wave {
  position: absolute; z-index: -1; width: 66%; height: 100%; right: 0; top: 0;
  color: #97ffda; stroke-width: 1.5; opacity: .32; mask-image: linear-gradient(90deg, transparent, #000 55%);
}
.ufc-screen-bar { font-size: 13px; font-weight: 500; color: #d2f7e9; }
.ufc .ufc-copy { padding: 5px 10px; border: 1px solid #ffffff38; background: #ffffff12; color: #fff; font-size: 12px; }
.ufc-copy .ufc-icon, .ufc-clear .ufc-icon { width: 15px; height: 15px; }
.ufc .ufc-copy:focus-visible { outline-color: #fff; }
.ufc-output {
  display: block; min-height: 54px; margin-top: 7px; overflow-x: auto; scrollbar-width: thin;
  font: 600 clamp(34px, 5cqi, 46px)/54px var(--uc-mono); white-space: nowrap; user-select: text;
}
.ufc-output small { margin-left: 10px; font-size: .52em; font-weight: 500; }
.ufc-compact { font-size: clamp(21px, 3.4cqi, 32px); }
.ufc-error { display: flex; align-items: center; font: inherit; font-size: 15px; font-weight: 500; white-space: normal; overflow-wrap: anywhere; }
.ufc-expression, .ufc .ufc-field :is(input, select) {
  display: flex; align-items: center; gap: 12px; width: 100%; height: 48px;
  padding: 0 13px; border: 1px solid var(--uc-line); background: var(--uc-soft); border-radius: 11px;
}
.ufc-expression:focus-within, .ufc .ufc-field :is(input, select):focus {
  border-color: var(--uc-accent); box-shadow: 0 0 0 3px var(--uc-tint); outline: none;
}
.ufc-expression > .ufc-icon { color: var(--uc-accent); width: 20px; height: 20px; }
.ufc-expression input { flex: 1; height: 100%; font: 17px var(--uc-mono); outline: none; }
.ufc-expression input::placeholder { font: 14px system-ui, sans-serif; color: var(--uc-muted); }
.ufc .ufc-erase { width: 34px; height: 34px; margin-right: -6px; color: var(--uc-muted); }
.ufc-erase .ufc-icon { width: 21px; height: 21px; }
.ufc-presets { margin: -6px 0; }
.ufc-presets summary { width: fit-content; padding: 3px 2px; color: var(--uc-accent); font-size: 13px; font-weight: 600; cursor: pointer; }
.ufc-preset-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 155px), 1fr)); gap: 7px; padding: 7px 0; }
.ufc .ufc-preset {
  flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 3px;
  padding: 9px 11px; color: var(--uc-accent); background: var(--uc-soft);
  font-size: 13px; font-weight: 600; text-align: left; white-space: normal;
}
.ufc-preset small { color: var(--uc-muted); font-size: 12px; font-weight: 400; }
.ufc-functions, .ufc-keys { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 9px; }
.ufc .ufc-key { height: 46px; font: 600 18px var(--uc-mono); border: 1px solid var(--uc-line); background: var(--uc-key); }
.ufc-functions .ufc-key { height: 34px; font-size: 13px; font-weight: 500; color: var(--uc-muted); background: var(--uc-soft); border-color: transparent; }
.ufc .ufc-constant { font-size: 16px; font-weight: 500; color: var(--uc-accent); }
.ufc .ufc-op { color: var(--uc-accent); background: var(--uc-tint); border-color: transparent; }
.ufc .ufc-reset { background: var(--uc-blush); color: var(--uc-danger); border-color: transparent; }
.ufc .ufc-equals { grid-column: span 2; color: #fff; background: var(--uc-fill); border-color: transparent; font-size: 24px; }
.ufc-hints { gap: 4px; flex-wrap: wrap; font-size: 12px; color: var(--uc-muted); }
.ufc-side { display: flex; flex-direction: column; }
.ufc-side-header { justify-content: flex-start; gap: 9px; min-height: 64px; padding: 0 18px; border-bottom: 1px solid var(--uc-line); }
.ufc-side-header > .ufc-icon { color: var(--uc-accent); width: 20px; height: 20px; }
.ufc-side-header h3 { font-size: 16px; font-weight: 650; }
.ufc .ufc-clear { padding: 6px; margin-left: auto; font-size: 13px; color: var(--uc-muted); }
.ufc-empty {
  flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
  min-height: 185px; padding: 20px 12px; gap: 6px; font-size: 13px; text-align: center; color: var(--uc-muted);
}
.ufc-empty .ufc-icon {
  width: 66px; height: 66px; padding: 17px; margin-bottom: 12px; color: var(--uc-accent);
  border-radius: 50%; background: var(--uc-tint); stroke-width: 1.5; box-shadow: 0 0 0 8px var(--uc-soft);
}
.ufc-empty strong { color: var(--uc-text); font-size: 15px; font-weight: 600; }
.ufc-history, .ufc-comparison { padding: 8px; }
.ufc-history { flex: 1 1 0; height: 0; min-height: 0; overflow-y: auto; scrollbar-width: thin; }
.ufc .ufc-record, .ufc .ufc-unit-row { width: 100%; padding: 12px; white-space: normal; text-align: left; }
.ufc .ufc-record { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: 5px; overflow-wrap: anywhere; }
.ufc-record span { font: 14px/1.4 var(--uc-mono); color: var(--uc-muted); max-width: 100%; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.ufc-record strong, .ufc-unit-row strong { font: 600 16px/1.4 var(--uc-mono); overflow-wrap: anywhere; }
.ufc-record strong { color: var(--uc-accent); }
.ufc-groups { flex-wrap: wrap; background: var(--uc-soft); border-color: transparent; }
.ufc .ufc-group { flex-basis: 42px; }
.ufc .ufc-group[aria-pressed="true"] { color: var(--uc-accent); background: var(--uc-panel); box-shadow: var(--uc-shadow); }
.ufc-numbers, .ufc-pair { display: flex; gap: 12px; align-items: flex-end; }
.ufc-field { display: flex; flex: 1; flex-direction: column; gap: 7px; min-width: 0; color: var(--uc-muted); font-size: 13px; }
.ufc .ufc-field :is(input, select) { color: var(--uc-text); font-size: 15px; }
.ufc .ufc-field input { font: 18px var(--uc-mono); }
.ufc .ufc-field select { cursor: pointer; }
.ufc .ufc-swap { width: 42px; height: 42px; margin-bottom: 3px; color: var(--uc-accent); background: var(--uc-tint); }
.ufc-unit-line { display: flex; gap: 4px; align-items: center; }
.ufc .ufc-unit-row { flex: 1; justify-content: space-between; min-height: 54px; padding: 8px 10px; }
.ufc-unit-row span { flex: none; }
.ufc-unit-row small { display: block; color: var(--uc-muted); font-size: 12px; }
.ufc-unit-row strong { text-align: right; }
.ufc .ufc-unit-row[aria-pressed="true"] { background: var(--uc-tint); color: var(--uc-accent); }
.ufc .ufc-copy-line { width: 34px; height: 36px; color: var(--uc-muted); }
.ufc-copy-line .ufc-icon { width: 16px; height: 16px; }
.ufc-toast {
  position: absolute; z-index: 1; bottom: 22px; left: 50%; transform: translateX(-50%);
  padding: 10px 18px; border-radius: 10px; background: var(--uc-text); color: var(--uc-panel);
  pointer-events: none; box-shadow: var(--uc-shadow); width: max-content; max-width: 92%;
}
@media (hover: hover) {
  .ufc button:enabled:hover { opacity: .85; }
  .ufc :is(.ufc-erase, .ufc-record, .ufc-clear:enabled, .ufc-unit-row[aria-pressed="false"]):hover { background: var(--uc-soft); }
  .ufc :is(.ufc-key:not(.ufc-equals, .ufc-reset), .ufc-swap, .ufc-preset, .ufc-copy-line:enabled):hover { background: var(--uc-hover); opacity: 1; }
}
@media (prefers-reduced-motion: no-preference) {
  .ufc button:enabled:active { transform: scale(.96); }
}
@media (prefers-reduced-motion: reduce) {
  .ufc button { transition: none; }
}
@container ufc (max-width: 720px) {
  .ufc-layout { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .ufc-history { flex: auto; height: auto; max-height: 290px; }
  .ufc-side-header { min-height: 54px; }
}
@container ufc (max-width: 500px) {
  .ufc-header { flex-direction: column; align-items: stretch; gap: 12px; margin-bottom: 12px; }
  .ufc .ufc-title { font-size: 19px; }
  .ufc-title .ufc-icon { width: 32px; height: 32px; padding: 6px; }
  .ufc .ufc-tab { padding: 0 6px; }
  .ufc-main { gap: 12px; padding: 12px; }
  .ufc-screen { padding: 12px 14px; }
  .ufc-functions, .ufc-keys { gap: 6px; }
  .ufc-functions .ufc-key { font-size: 12px; }
  .ufc-numbers, .ufc-pair { gap: 6px; }
  .ufc .ufc-field :is(input, select) { padding: 0 6px; font-size: 14px; }
  .ufc .ufc-swap { width: 32px; }
  .ufc-expression { gap: 6px; padding: 0 9px; }
  .ufc-expression input::placeholder { font-size: 12px; }
}
@container ufc (max-width: 390px) {
  .ufc .ufc-group { flex-basis: 22%; }
  .ufc-preset-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`;

/** 每份文档只注入一次；每个调用者持有一个可重复释放的引用。 */
export function injectCalcStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = doc.createElement('style');
    style.id = 'unit-formula-calc-styles';
    style.textContent = css;
    doc.head.appendChild(style);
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
