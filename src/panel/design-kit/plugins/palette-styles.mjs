const light = `
  color-scheme: light;
  --cps-page: #f5f6fa; --cps-surface: #fff; --cps-raised: #fff;
  --cps-track: #f0f1f6; --cps-line: #e1e3eb; --cps-stroke: #d8dbe6;
  --cps-ink: #202332; --cps-muted: #61677b; --cps-accent: #5745d5;
  --cps-primary: #6150df; --cps-tint: #eeecff;
  --cps-pass: #087754; --cps-pass-bg: #e2f7ee;
  --cps-fail: #bd394a; --cps-fail-bg: #ffedf1;
  --cps-warn: #915400; --cps-warn-bg: #fff1d5;
  --cps-shadow: 0 2px 5px #20234a05, 0 4px 14px #20234a03;
`;

const dark = `
  color-scheme: dark;
  --cps-page: #101115; --cps-surface: #1a1b21; --cps-raised: #393946;
  --cps-track: #111217; --cps-line: #2b2d36; --cps-stroke: #3b3d49;
  --cps-ink: #f1f1f7; --cps-muted: #acafc1; --cps-accent: #c2baff;
  --cps-primary: #6654df; --cps-tint: #302b52;
  --cps-pass: #61deaf; --cps-pass-bg: #163c33;
  --cps-fail: #ff8d9b; --cps-fail-bg: #47262e;
  --cps-warn: #f9c775; --cps-warn-bg: #47371d;
  --cps-shadow: 0 3px 12px #0002;
`;

const css = `
.cps-studio {
  ${light}
  --cps-mono: ui-monospace, 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  container: palette-studio / inline-size;
  width: 100%; min-width: 0; background: var(--cps-page); color: var(--cps-ink);
  font: 14px/1.5 system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  text-align: left; isolation: isolate;
}
@media (prefers-color-scheme: dark) { .cps-studio { ${dark} } }
:where([data-theme='light'], .theme-light, .light) .cps-studio { ${light} }
:where([data-theme='dark'], [data-theme='obsidian'], [data-theme='obsidian-black'], .theme-dark, .dark) .cps-studio { ${dark} }
.cps-studio, .cps-studio * { box-sizing: border-box; }
.cps-studio [hidden] { display: none !important; }
.cps-studio :is(h2,h3,p) { margin: 0; padding: 0; color: inherit; }
.cps-studio :is(h2,h3) { display: flex; align-items: center; gap: 8px; font-family: inherit; font-weight: 700; line-height: 1.4; }
.cps-studio h2 { font-size: 19px; letter-spacing: .02em; }
.cps-studio h3 { font-size: 15px; }
.cps-studio :is(button,input,textarea,select) {
  min-width: 0; border: 0; margin: 0; padding: 0; color: inherit; background: none; font: inherit;
}
.cps-studio button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  font-size: 13px; font-weight: 550; cursor: pointer; white-space: nowrap;
  border-radius: 8px; transition: transform .14s ease;
}
.cps-studio button:active { transform: scale(.97); }
.cps-studio button:disabled { cursor: wait; opacity: .65; }
.cps-studio :is(button, textarea, select):focus-visible { outline: 2px solid var(--cps-accent); outline-offset: 2px; z-index: 1; }
.cps-studio svg { width: 17px; height: 17px; display: block; flex: none; }
.cps-studio .cps-logo { width: 33px; height: 33px; }
.cps-studio .cps-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.cps-shell {
  --pad: clamp(12px, 4.3cqi, 22px); --gap: clamp(12px, 3.6cqi, 18px);
  max-width: 620px; padding: var(--pad); margin: 0 auto;
}
.cps-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cps-header { margin: 1px 1px var(--gap); }
.cps-studio .cps-folder { color: var(--cps-muted); padding: 7px 4px; }
.cps-folder svg:last-child { width: 14px; transition: transform .18s ease; }
.cps-folder[aria-expanded=true] svg:last-child { transform: rotate(180deg); }
.cps-count {
  font: 600 12px/19px var(--cps-mono); min-width: 20px; padding: 0 5px;
  background: var(--cps-tint); color: var(--cps-accent); border-radius: 10px;
}
.cps-panels { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); }
.cps-card {
  background: var(--cps-surface); border: 1px solid var(--cps-line); border-radius: 16px;
  box-shadow: var(--cps-shadow); padding: var(--pad); min-width: 0;
}
.cps-palette, .cps-contrast { display: flex; flex-direction: column; gap: var(--gap); }
.cps-main { justify-content: flex-start; gap: 12px; }
.cps-studio .cps-random { margin-left: auto; padding: 8px 4px; color: var(--cps-accent); }
.cps-input {
  display: flex; align-items: center; min-width: 0; gap: 9px; height: 40px; padding: 5px;
  border-radius: 9px; border: 1px solid var(--cps-stroke); background: var(--cps-surface);
}
.cps-input:focus-within { border-color: var(--cps-accent); box-shadow: 0 0 0 3px var(--cps-tint); }
.cps-chip {
  position: relative; width: 30px; height: 28px; flex: none; border-radius: 6px;
  display: grid; place-items: center; box-shadow: inset 0 0 0 1px #16192718;
}
.cps-chip svg { width: 16px; height: 16px; }
.cps-chip input { position: absolute; inset: 0; width: 100%; height: 100%; cursor: pointer; opacity: 0; }
.cps-studio .cps-hex { font: 600 14px/1.3 var(--cps-mono); outline: none; flex: 1; width: 8ch; }
.cps-main .cps-input { width: 133px; }
.cps-modes {
  display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); border-radius: 10px;
  padding: 4px; background: var(--cps-track); color: var(--cps-muted);
}
.cps-modes button { font-size: clamp(11px, 3.2cqi, 13px); height: 31px; border-radius: 7px; }
.cps-modes [aria-pressed=true] {
  color: var(--cps-accent); background: var(--cps-raised); font-weight: 650;
  box-shadow: 0 1px 4px #1316421c, 0 0 1px #13164222;
}
.cps-presets { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 6px; }
.cps-studio .cps-preset {
  min-height: 31px; border: 1px solid var(--cps-line); border-radius: 18px;
  font-size: clamp(11px, 3.1cqi, 13px); font-weight: 500; gap: 5px;
}
.cps-studio .cps-preset[aria-pressed=true] {
  background: var(--cps-tint); border-color: var(--cps-accent); color: var(--cps-accent);
}
.cps-dot {
  flex: none; width: 11px; height: 11px; border-radius: 50%;
  box-shadow: 0 0 0 1px var(--cps-stroke);
}
.cps-tools { font-size: 12px; color: var(--cps-muted); margin-bottom: 8px; }
.cps-tools label { display: flex; align-items: center; gap: 6px; }
.cps-tools select {
  cursor: pointer; padding: 3px 6px; border: 1px solid var(--cps-stroke); border-radius: 7px;
  color: var(--cps-ink); background: var(--cps-surface); height: 28px;
}
.cps-swatches { display: flex; }
.cps-studio .cps-swatch {
  flex: 1; flex-direction: column; gap: 9px; color: var(--cps-muted);
  font: 600 clamp(10px, 3.2cqi, 13px)/1.35 var(--cps-mono);
}
.cps-sample {
  width: 100%; height: clamp(94px, 30cqi, 158px); position: relative;
  display: grid; place-items: center; box-shadow: inset 0 0 0 1px #11132808;
}
.cps-swatch:first-child .cps-sample { border-radius: 11px 0 0 11px; }
.cps-swatch:last-child .cps-sample { border-top-right-radius: 11px; border-bottom-right-radius: 11px; }
.cps-origin::after {
  content: ''; position: absolute; bottom: 11px; width: 7px; height: 7px;
  border: 2px solid white; border-radius: 50%; box-shadow: 0 1px 4px #10122538, inset 0 1px 4px #10122528;
}
.cps-sample svg {
  background: #16172a88; color: white; border-radius: 9px; width: 32px; height: 32px; padding: 7px;
  opacity: 0; transform: translateY(4px); transition: opacity .16s ease, transform .16s ease;
}
.cps-swatch:is(:hover,:focus-visible) svg { opacity: 1; transform: translateY(0); }
.cps-actions { display: grid; grid-template-columns: 1fr 1.12fr 1fr; gap: 8px; }
.cps-studio .cps-btn { min-height: 38px; border: 1px solid var(--cps-stroke); }
.cps-studio .cps-save { background: var(--cps-primary); color: white; border-color: transparent; }
.cps-save[aria-pressed=true] svg { fill: currentColor; }
.cps-manual { font-size: 13px; }
.cps-manual textarea { font: 12px/1.6 var(--cps-mono); width: 100%; padding: 8px; background: var(--cps-track); resize: vertical; }
.cps-heading { flex-wrap: wrap; }
.cps-heading h3 svg { color: var(--cps-accent); width: 19px; height: 19px; }
.cps-standard { color: var(--cps-muted); font-size: 11px; }
.cps-result { display: flex; align-items: center; gap: 7px; margin-left: auto; }
.cps-ratio { font: 700 19px/1.35 var(--cps-mono); letter-spacing: -.04em; }
.cps-badge { padding: 2px 7px; border-radius: 6px; font-size: 12px; font-weight: 700; background: var(--tone-bg); }
.cps-studio [data-tone=pass] { color: var(--cps-pass); --tone-bg: var(--cps-pass-bg); }
.cps-studio [data-tone=large] { color: var(--cps-warn); --tone-bg: var(--cps-warn-bg); }
.cps-studio [data-tone=fail] { color: var(--cps-fail); --tone-bg: var(--cps-fail-bg); }
.cps-pair { display: grid; grid-template-columns: minmax(0,1fr) auto minmax(0,1fr); align-items: end; gap: 9px; }
.cps-caption { font-size: 12px; color: var(--cps-muted); margin-bottom: 5px; }
.cps-studio .cps-link { font-size: 11px; gap: 2px; padding: 2px 4px; border-radius: 5px; }
.cps-link svg { width: 14px; height: 14px; }
.cps-link[aria-pressed=true] { color: var(--cps-accent); background: var(--cps-tint); }
.cps-studio .cps-icon { width: 32px; height: 32px; color: var(--cps-muted); }
.cps-studio .cps-swap { margin-bottom: 4px; background: var(--cps-track); border-radius: 50%; }
.cps-preview {
  display: flex; flex: 1; align-items: center; justify-content: center; gap: 18px;
  min-height: 88px; border: 1px solid var(--cps-line); border-radius: 10px;
}
.cps-preview > span { font: 600 40px/1.15 Georgia, 'Times New Roman', serif; letter-spacing: -.06em; }
.cps-preview > div { border-left: 1px solid currentColor; padding-left: 18px; }
.cps-preview strong { font-size: 15px; letter-spacing: .04em; }
.cps-preview p { font-size: 13px; margin-top: 2px; }
.cps-grades { display: grid; grid-template-columns: 1fr 1fr; font-size: 12px; color: var(--cps-muted); }
.cps-grades > div { display: flex; align-items: center; justify-content: space-evenly; gap: 3px; }
.cps-grades > div + div { border-left: 1px solid var(--cps-line); }
.cps-check { display: inline-flex; align-items: center; gap: 2px; font-weight: 650; }
.cps-check svg { width: 14px; height: 14px; stroke-width: 2.7; }
.cps-studio .cps-suggest {
  padding: 0 12px; background: var(--cps-tint); color: var(--cps-accent); border-color: transparent;
}
.cps-studio .cps-suggest:hover { border-color: var(--cps-accent); }
.cps-choice { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; font: 600 12px var(--cps-mono); }
.cps-shelf { margin-bottom: var(--gap); padding-block: 8px; max-height: 248px; overflow-y: auto; }
.cps-shelf p { padding-block: 8px; text-align: center; font-size: 13px; color: var(--cps-muted); }
.cps-shelf .cps-load { flex: 1; justify-content: start; gap: 12px; padding: 6px 3px; }
.cps-strip { display: flex; flex: 1; max-width: 150px; height: 26px; overflow: hidden; border-radius: 6px; border: 1px solid var(--cps-line); }
.cps-strip span { flex: 1; }
.cps-toast { display: flex; justify-content: center; align-items: end; position: sticky; bottom: 20px; height: 0; pointer-events: none; z-index: 2; }
.cps-toast span:not(:empty) { font-size: 13px; padding: 8px 16px; border-radius: 9px; background: var(--cps-ink); color: var(--cps-surface); box-shadow: var(--cps-shadow); }
@media (hover:hover) {
  .cps-studio button:not(.cps-save,.cps-swatch):hover { color: var(--cps-accent); background: var(--cps-tint); }
  .cps-studio .cps-save:hover { background: #5140ce; }
  .cps-studio .cps-swatch:hover { color: var(--cps-ink); }
}
@container palette-studio (max-width: 375px) {
  .cps-shell { --pad: 11px; --gap: 12px; }
  .cps-standard { font-size: 10px; }
  .cps-heading { gap: 5px; }
  .cps-ratio { font-size: 17px; }
  .cps-input, .cps-pair, .cps-actions { gap: 5px; }
  .cps-studio .cps-hex { font-size: 13px; }
  .cps-studio .cps-btn { font-size: 12px; gap: 4px; }
  .cps-chip { width: 25px; height: 26px; }
  .cps-main .cps-input { width: 112px; }
  .cps-grades { font-size: 11px; }
  .cps-check { gap: 0; }
}
@container palette-studio (max-width: 338px) {
  .cps-standard { display: none; }
}
@container palette-studio (max-width: 315px) {
  .cps-shell { --pad: 8px; }
  .cps-studio h2 { font-size: 16px; }
  .cps-folder > svg:first-child, .cps-btn svg, .cps-link svg { display: none; }
  .cps-pair .cps-hex { font-size: 12px; }
  .cps-pair .cps-chip { width: 20px; }
  .cps-grades { grid-template-columns: 1fr; gap: 6px; }
  .cps-grades > div + div { border: 0; }
  .cps-modes button { font-size: 10px; }
  .cps-presets { gap: 4px; }
  .cps-studio .cps-preset { gap: 3px; }
  .cps-preset .cps-dot { width: 8px; height: 8px; }
  .cps-tools { font-size: 11px; }
}
@container palette-studio (min-width: 810px) {
  .cps-shell { max-width: 1100px; --pad: 20px; --gap: 16px; }
  .cps-panels { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cps-studio .cps-swatch { font-size: 12px; }
  .cps-contrast { gap: 21px; }
}
@media (prefers-reduced-motion: reduce) {
  .cps-studio *, .cps-studio *::before, .cps-studio *::after { transition: none !important; }
  .cps-studio button:active { transform: none; }
}
`;

const documents = new WeakMap();

export function injectPaletteStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-color-palette-studio', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).appendChild(style);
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
