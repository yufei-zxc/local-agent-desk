const documents = new WeakMap();

const obsidian = `
  color-scheme: dark;
  --sip-bg: #101414;
  --sip-surface: #191e1e;
  --sip-soft: #222929;
  --sip-line: #303938;
  --sip-edge: #3c4645;
  --sip-text: #ecf4f1;
  --sip-second: #b6c3c0;
  --sip-muted: #93a5a1;
  --sip-accent: #57dcb3;
  --sip-pale: #1c3a32;
  --sip-warn: #ffc078;
  --sip-square-a: #202626;
  --sip-square-b: #252d2c;
  --sip-moon: none;
  --sip-sun: block;
`;

const css = `
.sip {
  color-scheme: light;
  --sip-bg: #f4f7f6;
  --sip-surface: #fff;
  --sip-soft: #f4f7f7;
  --sip-line: #e3eae8;
  --sip-edge: #d8e1df;
  --sip-text: #172d2a;
  --sip-second: #465d59;
  --sip-muted: #728581;
  --sip-accent: #007c60;
  --sip-pale: #e5f7f0;
  --sip-warn: #a15715;
  --sip-square-a: #fff;
  --sip-square-b: #f3f6f5;
  --sip-mono: ui-monospace, 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --sip-moon: block;
  --sip-sun: none;
  container: sip / inline-size;
  min-height: 100%;
  background: var(--sip-bg);
  color: var(--sip-text);
  font: 14px/1.5 system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
.sip[data-appearance="dark"], :is([data-theme="dark"], .dark) .sip[data-appearance="auto"] { ${obsidian} }
@media (prefers-color-scheme: dark) {
  .sip[data-appearance="auto"]:not(:is([data-theme="light"], .light) .sip) { ${obsidian} }
}
.sip *, .sip *::before, .sip *::after { box-sizing: border-box; }
.sip [hidden] { display: none !important; }
.sip :is(h1, h2, p, button, input, textarea) { margin: 0; }
.sip :is(button, input, textarea) { padding: 0; color: inherit; font: inherit; background: none; border: 0; }
.sip :is(input, textarea)::placeholder { color: var(--sip-muted); opacity: .9; }
.sip :is(button, a, input, textarea):focus-visible { outline: 3px solid #20bf9570; outline-offset: 3px; }
.sip .sip-button, .sip .sip-download {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  font-weight: 550;
  text-decoration: none;
  border-radius: 9px;
  cursor: pointer;
  white-space: nowrap;
  transition: transform .15s ease, opacity .15s ease;
}
.sip .sip-button:active, .sip .sip-download:active { transform: scale(.97); }
.sip .sip-glyph {
  display: block;
  width: 18px;
  height: 18px;
  flex: none;
  background: currentColor;
  -webkit-mask: var(--sip-mask) center / contain no-repeat;
  mask: var(--sip-mask) center / contain no-repeat;
}
.sip .sip-wrap { width: 100%; max-width: 1280px; padding-inline: 38px; margin-inline: auto; }
.sip .sip-header { background: var(--sip-surface); border-bottom: 1px solid var(--sip-line); }
.sip .sip-bar { height: 78px; display: flex; align-items: center; gap: 13px; }
.sip .sip-brand {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: linear-gradient(145deg, #11ae87, #00765b);
  color: white;
  box-shadow: 0 3px 8px #07654f1a, inset 0 1px 0 #ffffff35;
}
.sip .sip-logo-icon { width: 26px; height: 26px; }
.sip .sip-title { font-size: 21px; font-weight: 700; letter-spacing: -.4px; margin-right: auto; }
.sip .sip-local { color: var(--sip-muted); display: flex; align-items: center; gap: 6px; font-size: 13px; }
.sip .sip-local .sip-glyph { color: var(--sip-accent); width: 16px; height: 16px; }
.sip .sip-local::after { content: ''; width: 1px; height: 19px; background: var(--sip-line); margin-left: 14px; }
.sip .sip-theme { width: 36px; height: 36px; color: var(--sip-second); }
.sip .sip-theme:hover { background: var(--sip-soft); }
.sip .sip-moon-icon { display: var(--sip-moon); }
.sip .sip-sun-icon { display: var(--sip-sun); }
.sip .sip-primary { background: #008366; color: #fff; box-shadow: 0 2px 3px #08553f17; }
.sip .sip-primary:hover { background: #007457; }
.sip .sip-import { padding: 0 18px; height: 39px; }
.sip .sip-work {
  --pad: 23px;
  --gap: 14px;
  --toolbar: 70px;
  --row: 138px;
  --footer: 50px;
  --panel-height: calc(2px + 2 * var(--toolbar) + 3 * var(--row) + 2 * var(--gap) + var(--pad) + var(--footer));
  display: grid;
  grid-template-columns: minmax(0, 1fr) 344px;
  align-items: start;
  gap: 24px;
  padding-block: 32px;
}
.sip .sip-panel {
  min-width: 0;
  min-height: var(--panel-height);
  padding: 0 var(--pad) var(--pad);
  border: 1px solid var(--sip-line);
  border-radius: 17px;
  background: var(--sip-surface);
  box-shadow: 0 4px 12px #183d3405, 0 1px 2px #183d3405;
}
.sip .sip-library { display: flex; flex-direction: column; }
.sip .sip-top, .sip .sip-controls, .sip .sip-heading, .sip .sip-meta, .sip .sip-palette,
.sip .sip-weight, .sip .sip-footer, .sip .sip-original {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.sip .sip-top { height: var(--toolbar); border-bottom: 1px solid var(--sip-line); }
.sip .sip-tabs { display: flex; height: 100%; gap: 25px; }
.sip .sip-tab { position: relative; color: var(--sip-muted); font-size: 15px; }
.sip .sip-tab[aria-pressed="true"], .sip .sip-tab:hover { color: var(--sip-accent); }
.sip .sip-tab[aria-pressed="true"]::after {
  content: '';
  position: absolute;
  inset: auto 0 -1px;
  height: 3px;
  border-radius: 3px 3px 0 0;
  background: var(--sip-accent);
}
.sip .sip-count { padding: 1px 7px; font: 600 12px/18px var(--sip-mono); border-radius: 6px; background: var(--sip-soft); }
.sip [aria-pressed="true"] .sip-count { background: var(--sip-pale); }
.sip .sip-search-box {
  width: min(41%, 242px);
  height: 37px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 10px 0 12px;
  border: 1px solid var(--sip-line);
  border-radius: 9px;
  background: var(--sip-soft);
  color: var(--sip-muted);
}
.sip .sip-search-box:focus-within { border-color: var(--sip-accent); }
.sip .sip-search { min-width: 0; flex: 1; color: var(--sip-text); font-size: 13px; }
.sip .sip-search:focus-visible { outline: 0; }
.sip .sip-key {
  font: 13px/18px var(--sip-mono);
  width: 19px;
  text-align: center;
  border: 1px solid var(--sip-edge);
  border-radius: 5px;
  background: var(--sip-surface);
}
.sip .sip-importer { padding-top: 19px; }
.sip .sip-editor {
  display: block;
  width: 100%;
  resize: vertical;
  min-height: 80px;
  background: var(--sip-soft);
  border: 1px solid var(--sip-edge);
  padding: 12px;
  font: 13px/1.6 var(--sip-mono);
  border-radius: 10px;
}
.sip .sip-report { display: flex; align-items: center; gap: 7px; color: var(--sip-accent); font-size: 13px; margin-top: 10px; }
.sip .sip-report[data-warning="true"] { color: var(--sip-warn); }
.sip .sip-stats { overflow-wrap: anywhere; }
.sip .sip-clear { margin-left: auto; color: var(--sip-second); }
.sip .sip-controls, .sip .sip-tuning, .sip .sip-footer { color: var(--sip-second); font-size: 13px; font-weight: 500; }
.sip .sip-controls { height: var(--toolbar); }
.sip .sip-sizing, .sip .sip-backgrounds { display: flex; align-items: center; gap: 14px; white-space: nowrap; }
.sip .sip-range {
  width: clamp(100px, 14cqi, 198px);
  height: 5px;
  appearance: none;
  background: linear-gradient(to right, var(--sip-accent) var(--sip-progress), var(--sip-edge) var(--sip-progress));
  border-radius: 8px;
  cursor: pointer;
  accent-color: var(--sip-accent);
}
.sip .sip-range::-webkit-slider-thumb {
  appearance: none;
  width: 16px; height: 16px;
  border-radius: 50%;
  background: var(--sip-accent);
  border: 2px solid var(--sip-surface);
  box-shadow: 0 0 0 1px #14886f45, 0 1px 4px #033c3050;
}
.sip .sip-range::-moz-range-thumb {
  width: 13px; height: 13px;
  background: var(--sip-accent);
  border: 2px solid var(--sip-surface);
  border-radius: 50%;
}
.sip .sip-size, .sip .sip-dimensions {
  font: 500 12px/1.5 var(--sip-mono);
  padding: 4px 9px;
  background: var(--sip-soft);
  border-radius: 6px;
  white-space: nowrap;
  color: var(--sip-second);
}
.sip .sip-backgrounds { gap: 9px; }
.sip .sip-backgrounds > span { margin-right: 4px; }
.sip .sip-swatch { width: 27px; height: 27px; border: 1px solid var(--sip-edge); padding: 2px; border-radius: 7px; }
.sip .sip-swatch[aria-pressed="true"] { border-color: var(--sip-accent); box-shadow: 0 0 0 1px var(--sip-accent); }
.sip .sip-canvas {
  --cell: 10px;
  background-color: var(--sip-square-a);
  background-image: conic-gradient(var(--sip-square-b) 25%, transparent 0 50%, var(--sip-square-b) 0 75%, transparent 0);
  background-size: calc(2 * var(--cell)) calc(2 * var(--cell));
}
.sip .sip-swatch .sip-canvas { --cell: 5px; --sip-square-a: white; --sip-square-b: #c4d0ce; width: 100%; height: 100%; border-radius: 4px; }
.sip[data-bg="light"] .sip-panel :is(.sip-thumb, .sip-stage), .sip .sip-swatch[data-bg="light"] .sip-canvas { background: #fff; }
.sip[data-bg="dark"] .sip-panel :is(.sip-thumb, .sip-stage), .sip .sip-swatch[data-bg="dark"] .sip-canvas { background: #20282e; }
.sip .sip-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--gap); }
.sip .sip-tile {
  position: relative;
  height: var(--row);
  flex-direction: column;
  overflow: hidden;
  gap: 0;
  border-radius: 12px;
  border: 1px solid var(--sip-line);
  background: var(--sip-surface);
  color: var(--sip-second);
}
.sip .sip-tile:hover { transform: translateY(-2px); border-color: var(--sip-accent); }
.sip .sip-tile[aria-pressed="true"] {
  border-color: var(--sip-accent);
  box-shadow: 0 0 0 1px var(--sip-accent);
  color: var(--sip-accent);
  background: var(--sip-pale);
}
.sip .sip-thumb { width: 100%; flex: 1; display: grid; place-items: center; }
.sip .sip-thumb .sip-image { width: var(--sip-size); height: var(--sip-size); max-width: 100%; object-fit: contain; }
.sip .sip-tile .sip-check-icon {
  position: absolute;
  right: 9px;
  top: 9px;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: #008366;
  mask: none;
  opacity: 0;
  transition: opacity .15s ease;
}
.sip .sip-tile .sip-check-icon::after { content: ''; display: block; width: 100%; height: 100%; background: white; mask: var(--sip-mask) center / 76% no-repeat; }
.sip .sip-tile[aria-pressed="true"] .sip-check-icon { opacity: 1; }
.sip .sip-name, .sip .sip-tile-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sip .sip-tile-name { width: 100%; padding-inline: 6px; font: 500 13px/36px var(--sip-mono); }
.sip .sip-footer { margin-top: auto; height: var(--footer); padding-top: 16px; color: var(--sip-muted); }
.sip .sip-merge { height: 34px; padding: 0 12px; color: var(--sip-accent); background: var(--sip-pale); }
.sip .sip-merge .sip-glyph { width: 16px; height: 16px; }
.sip .sip-button:disabled { opacity: .5; cursor: default; }
.sip .sip-merge:enabled:hover, .sip .sip-reset:enabled:hover { text-decoration: underline; }
.sip .sip-info { position: sticky; top: 16px; display: flex; flex-direction: column; }
.sip .sip-heading { height: var(--toolbar); }
.sip .sip-subtitle { font-size: 17px; font-weight: 650; }
.sip .sip-download { font-size: 13px; color: var(--sip-accent); gap: 6px; }
.sip .sip-download:hover, .sip .sip-clear:hover { text-decoration: underline; }
.sip .sip-download-icon { width: 16px; height: 16px; }
.sip .sip-detail { display: flex; flex-direction: column; flex: 1; }
.sip .sip-stage { --cell: 12px; display: grid; place-items: center; border: 1px solid var(--sip-line); border-radius: 12px; min-height: 162px; flex: 1; }
.sip .sip-stage .sip-image { width: 112px; height: 112px; object-fit: contain; }
.sip .sip-meta { margin: 20px 0; }
.sip .sip-name { font: 650 19px/1.5 var(--sip-mono); letter-spacing: -.5px; }
.sip .sip-tuning { display: grid; gap: 14px; }
.sip .sip-palette { min-height: 30px; gap: 16px; padding-right: 4px; }
.sip .sip-palette > span { margin-right: auto; }
.sip .sip-dot { width: 22px; height: 22px; background: var(--sip-dot); border-radius: 50%; color: #fff; }
.sip .sip-dot:hover { transform: scale(1.08); }
.sip .sip-dot[aria-pressed="true"] { box-shadow: 0 0 0 2px var(--sip-surface), 0 0 0 3.5px var(--sip-dot); }
.sip .sip-dot .sip-glyph { width: 15px; height: 15px; opacity: 0; }
.sip .sip-dot[aria-pressed="true"] .sip-glyph { opacity: 1; }
.sip .sip-widths { display: flex; padding: 3px; border-radius: 9px; background: var(--sip-soft); }
.sip .sip-width { width: 57px; height: 26px; font: 600 13px var(--sip-mono); border-radius: 6px; }
.sip .sip-width:hover, .sip .sip-reset { color: var(--sip-accent); }
.sip .sip-width[aria-pressed="true"] { color: var(--sip-accent); background: var(--sip-surface); box-shadow: 0 1px 4px #183d341c; }
.sip .sip-box { font: 12px var(--sip-mono); overflow-wrap: anywhere; }
.sip .sip-actions { display: grid; gap: 11px; margin-top: 20px; padding-top: 20px; border-top: 1px solid var(--sip-line); }
.sip .sip-actions .sip-button { height: 44px; gap: 10px; }
.sip .sip-secondary { color: var(--sip-second); border: 1px solid var(--sip-edge); }
.sip .sip-secondary:hover { background: var(--sip-soft); color: var(--sip-accent); }
.sip .sip-empty { display: grid; gap: 13px; place-items: center; align-content: center; min-height: 230px; flex: 1; color: var(--sip-muted); }
.sip .sip-empty .sip-glyph { width: 32px; height: 32px; opacity: .65; }
.sip .sip-toast {
  position: fixed;
  z-index: 20;
  left: 50%; bottom: 30px;
  transform: translateX(-50%);
  color: var(--sip-surface);
  background: var(--sip-text);
  padding: 10px 20px;
  border-radius: 10px;
  box-shadow: 0 6px 18px #102b2520;
  pointer-events: none;
}
@container sip (max-width: 1100px) {
  .sip .sip-wrap { padding-inline: 22px; }
  .sip .sip-work { --pad: 18px; --gap: 11px; grid-template-columns: minmax(0, 1fr) 304px; gap: 18px; padding-block: 22px; }
  .sip .sip-tabs { gap: 17px; }
  .sip .sip-palette { gap: 13px; }
  .sip .sip-width { width: 53px; }
  .sip .sip-sizing { gap: 10px; }
}
@container sip (max-width: 930px) {
  .sip .sip-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sip .sip-tab { gap: 5px; font-size: 14px; }
  .sip .sip-tab .sip-glyph, .sip .sip-key { display: none; }
  .sip .sip-range { width: 92px; }
}
@container sip (max-width: 810px) {
  .sip .sip-work { grid-template-columns: minmax(0, 1fr); --panel-height: auto; --toolbar: 64px; --row: 140px; }
  .sip .sip-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .sip .sip-info { position: static; }
  .sip .sip-detail { display: grid; grid-template-columns: 1fr 1fr; column-gap: 22px; }
  .sip .sip-stage { grid-row: 1 / 4; }
  .sip .sip-meta { margin: 0 0 10px; }
  .sip .sip-actions { margin-top: 14px; padding-top: 14px; gap: 8px; }
  .sip .sip-actions .sip-button { height: 40px; }
}
@container sip (max-width: 620px) {
  .sip .sip-wrap { padding-inline: 14px; }
  .sip .sip-work { --pad: 14px; --gap: 9px; --row: 136px; gap: 14px; padding-block: 14px; }
  .sip .sip-bar { height: 64px; gap: 8px; }
  .sip .sip-brand { width: 32px; height: 32px; border-radius: 10px; }
  .sip .sip-logo-icon { width: 21px; height: 21px; }
  .sip .sip-title { font-size: 17px; }
  .sip .sip-local { display: none; }
  .sip .sip-import { padding-inline: 11px; font-size: 13px; height: 34px; gap: 6px; }
  .sip .sip-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sip .sip-detail { display: flex; }
  .sip .sip-stage { min-height: 195px; }
  .sip .sip-meta { margin: 16px 0; }
  .sip .sip-palette { gap: 13px; }
  .sip .sip-controls { gap: 8px; }
  .sip .sip-sizing { gap: 8px; }
  .sip .sip-backgrounds { gap: 7px; }
  .sip .sip-backgrounds > span { display: none; }
}
@container sip (max-width: 490px) {
  .sip .sip-top { height: auto; flex-direction: column; align-items: stretch; gap: 0; padding-bottom: 13px; }
  .sip .sip-tabs { height: 56px; justify-content: space-around; margin-bottom: 14px; border-bottom: 1px solid var(--sip-line); }
  .sip .sip-tab .sip-glyph { display: block; }
  .sip .sip-search-box { width: 100%; }
  .sip .sip-range { width: clamp(54px, 21cqi, 99px); }
  .sip .sip-tile-name { font-size: 12px; }
}
@container sip (max-width: 370px) {
  .sip .sip-import .sip-glyph, .sip .sip-sizing > span { display: none; }
  .sip .sip-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sip .sip-palette { gap: 7px; }
  .sip .sip-width { width: 46px; }
  .sip .sip-merge { padding-inline: 8px; gap: 5px; }
}
@media (prefers-reduced-motion: reduce) {
  .sip *, .sip *::before, .sip *::after { transition: none !important; transform: none !important; }
  .sip .sip-toast { left: 0; right: 0; width: fit-content; margin-inline: auto; }
}
`;

export function injectSvgStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-svg-icon-previewer', '');
    style.textContent = css;
    (doc.head || doc.documentElement).appendChild(style);
    entry = { style, count: 0 };
    documents.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.style.parentNode?.removeChild(entry.style);
      documents.delete(doc);
    }
  };
}
