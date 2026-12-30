const styles = new WeakMap();

export function injectTypescaleStyles(doc) {
  let entry = styles.get(doc);
  if (!entry) {
    const node = doc.createElement('style');
    node.setAttribute('data-font-scale-type-lab', '');
    node.textContent = css;
    doc.head.append(node);
    entry = { node, count: 0 };
    styles.set(doc, entry);
  }
  entry.count++;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    if (--entry.count === 0) {
      entry.node.remove();
      styles.delete(doc);
    }
  };
}

const css = `
.ftl {
  --bg: #f5f7f6; --panel: #fff; --ink: #192421; --sample: #15201d;
  --sub: #52615c; --quiet: #687772; --line: #dfe6e2; --hair: #eaf0ed;
  --soft: #f6f8f7; --track: #e3eae7; --accent: #008567; --accent-ink: #00795d;
  --mint: #e7f7f1; --wash: #f1faf6; --bar: #80b6a4; --pill: #e2f4ec;
  --warning: #935907; --warm: #fff7e8; --shade: 0 2px 4px #192e2604, 0 1px 2px #192e2603;
  --mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  --gutter: clamp(22px, 3.4%, 52px);
  container: type-lab / inline-size;
  background: var(--bg); color: var(--ink); color-scheme: light;
  font: 14px/1.5 var(--sans); text-align: left; letter-spacing: normal;
  width: 100%; min-width: 0; min-height: 100%; isolation: isolate;
  -webkit-font-smoothing: antialiased;
}
.ftl[data-theme=dark] {
  --bg: #0d1111; --panel: #161c1b; --ink: #eef5f2; --sample: #f3f7f5;
  --sub: #b8c6c1; --quiet: #96a7a1; --line: #303c38; --hair: #26302e;
  --soft: #1d2523; --track: #34423e; --accent: #40caa2; --accent-ink: #69dfbe;
  --mint: #13382d; --wash: #152c25; --bar: #5c9987; --pill: #1d4337;
  --warning: #ffcb79; --warm: #32281a; --shade: none; color-scheme: dark;
}
.ftl, .ftl *, .ftl *::before, .ftl *::after { box-sizing: border-box; }
.ftl [hidden] { display: none !important; }
.ftl :is(h1,h2,p) { font-family: inherit; color: inherit; margin: 0; }
.ftl h1 { font-size: 21px; font-weight: 700; line-height: 1.2; letter-spacing: .02em; }
.ftl h2 { font-size: 16px; font-weight: 650; line-height: 1.5; }
.ftl :is(button,input,textarea,select) {
  font: inherit; color: inherit; padding: 0; margin: 0; min-width: 0; min-height: 0;
  background: none; border: none; box-shadow: none; letter-spacing: inherit;
}
.ftl :is(button,select,input[type=range]) { cursor: pointer; }
.ftl :is(button,select) { text-transform: none; }
.ftl :focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.ftl :is(input,textarea)::placeholder { color: var(--quiet); }
.ftl .ftl-icon {
  width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.7;
  stroke-linecap: round; stroke-linejoin: round; vertical-align: middle; pointer-events: none;
}
.ftl .ftl-btn {
  border: 1px solid var(--line); border-radius: 8px; background: var(--panel);
  display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;
  gap: 8px; padding: 0 15px; min-height: 38px; color: var(--ink); font-weight: 500;
  font-size: 14px; line-height: 1.2; transition: transform .15s, opacity .15s;
}
.ftl .ftl-btn:hover { color: var(--accent-ink); border-color: var(--bar); background: var(--wash); }
.ftl .ftl-btn:active { transform: translateY(1px); }
.ftl .ftl-btn:disabled { opacity: .5; cursor: default; }
.ftl .ftl-primary { background: #008264; color: white; border-color: #008264; }
.ftl .ftl-primary:hover { background: #006d53; color: white; border-color: #006d53; }
.ftl .ftl-ghost { color: var(--quiet); background: transparent; border-color: transparent; }
.ftl .ftl-ghost:hover { border-color: transparent; background: var(--mint); }
.ftl .ftl-square { padding: 0; width: 34px; min-height: 34px; flex: none; }
.ftl-wrap { width: 100%; max-width: 1504px; padding-inline: var(--gutter); margin-inline: auto; }
.ftl-header { background: var(--panel); border-bottom: 1px solid var(--line); }
.ftl-head-inner, .ftl-actions { display: flex; align-items: center; gap: 12px; }
.ftl-head-inner { min-height: 76px; }
.ftl-logo {
  position: relative; display: grid; place-items: center; flex: none; width: 39px; height: 39px;
  border-radius: 11px; background: #008264; color: white; padding-right: 2px;
  font: bold 23px/1 Georgia, 'Times New Roman', serif; letter-spacing: -.06em;
}
.ftl-logo::before, .ftl-logo::after {
  content: ''; position: absolute; inset-inline: 5px; height: 1px; background: #c0f9e875;
}
.ftl-logo::before { top: 11px; }
.ftl-logo::after { bottom: 10px; }
.ftl-subtitle { color: var(--quiet); border-left: 1px solid var(--line); padding-left: 14px; line-height: 18px; }
.ftl-actions { margin-left: auto; }
.ftl-actions .ftl-square { color: var(--sub); }
.ftl-divider { width: 1px; height: 20px; background: var(--line); margin-right: 6px; }
.ftl-main { padding-block: 24px 32px; }
.ftl-ratios { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 12px; }
.ftl .ftl-ratio {
  display: flex; justify-content: space-between; align-items: center; text-align: left;
  padding: 14px 16px; gap: 6px; background: var(--panel); border: 1px solid var(--line);
  border-radius: 11px; box-shadow: var(--shade); font-weight: 600; font-size: 14px;
  transition: transform .16s ease;
}
.ftl .ftl-ratio:hover { transform: translateY(-2px); border-color: var(--bar); }
.ftl-ratio-value { display: block; color: var(--quiet); margin-top: 6px; font: 14px/1.25 var(--mono); }
.ftl-bars { display: flex; gap: 3px; height: 32px; align-items: flex-end; color: var(--bar); }
.ftl-bars i { width: 5px; background: currentColor; border-radius: 2px 2px 1px 1px; }
.ftl-bars i:nth-child(1) { opacity: .38; }
.ftl-bars i:nth-child(2) { opacity: .53; }
.ftl-bars i:nth-child(3) { opacity: .68; }
.ftl-bars i:nth-child(4) { opacity: .83; }
.ftl .ftl-ratio[aria-pressed=true] {
  background: var(--mint); color: var(--accent-ink); border-color: var(--accent);
  box-shadow: inset 0 0 0 .5px var(--accent);
}
.ftl-ratio[aria-pressed=true] :is(.ftl-bars,.ftl-ratio-value) { color: var(--accent); }
.ftl-grid { display: grid; grid-template-columns: clamp(282px, 23.5%, 324px) minmax(0, 1fr); gap: 22px; margin-top: 22px; }
.ftl-card { min-width: 0; border-radius: 14px; background: var(--panel); border: 1px solid var(--line); box-shadow: var(--shade); }
.ftl-control {
  display: flex; flex-direction: column; gap: 23px; padding: 20px 22px 22px;
  align-self: start; justify-content: space-between; min-height: min(100%, 780px);
}
.ftl-pairings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin-top: 12px; }
.ftl-pairings .ftl-btn { padding-inline: 4px; min-height: 34px; font-size: 13px; color: var(--sub); gap: 6px; }
.ftl-pairings .ftl-icon { width: 15px; height: 15px; }
.ftl-pairings [aria-pressed=true] { background: var(--mint); color: var(--accent-ink); border-color: var(--bar); }
.ftl-control-title, .ftl-field-top, .ftl-check-title { display: flex; align-items: center; gap: 9px; }
.ftl-control-title > .ftl-icon { color: var(--accent); width: 20px; height: 20px; }
.ftl .ftl-reset { margin-left: auto; min-height: 32px; padding: 0 4px; font-size: 13px; gap: 5px; }
.ftl-reset .ftl-icon { width: 15px; height: 15px; }
.ftl-fields { display: grid; grid-template-columns: minmax(0,1fr); gap: 19px; }
.ftl-extra { border-top: 1px solid var(--hair); padding-top: 21px; gap: 21px; }
.ftl-field { font-weight: 500; color: var(--sub); min-width: 0; }
.ftl-field-top { justify-content: space-between; }
.ftl-box {
  display: flex; gap: 6px; align-items: center; color: var(--quiet); background: var(--panel);
  padding: 0 10px; width: 87px; height: 33px; font-size: 12px; font-weight: 400;
  border: 1px solid var(--line); border-radius: 7px; cursor: text;
}
.ftl-box:focus-within, .ftl-preview-editor:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--mint); }
.ftl .ftl-number { flex: 1; width: 0; color: var(--ink); font: 14px/1.25 var(--mono); appearance: textfield; text-align: right; outline: none; }
.ftl-number::-webkit-inner-spin-button, .ftl-number::-webkit-outer-spin-button { appearance: none; margin: 0; }
.ftl-box span:empty { display: none; }
.ftl-bounds { display: flex; gap: 10px; align-items: center; color: var(--quiet); margin-top: 10px; }
.ftl-bounds .ftl-box { flex: 1; width: 0; }
.ftl-bounds .ftl-number { text-align: left; }
.ftl .ftl-range {
  display: block; appearance: none; width: 100%; height: 20px; border-radius: 4px; margin-top: 7px;
  --rail: linear-gradient(to right, var(--accent) var(--ftl-fill), var(--track) var(--ftl-fill));
}
.ftl-range::-webkit-slider-runnable-track { background: var(--rail); height: 5px; border-radius: 10px; }
.ftl-range::-moz-range-track { background: var(--rail); height: 5px; border-radius: 10px; }
.ftl-range::-webkit-slider-thumb {
  appearance: none; height: 16px; width: 16px; margin-top: -5.5px; border-radius: 50%; background: var(--accent);
  border: 2px solid var(--panel); box-shadow: 0 0 0 1px #00826433, 0 1px 4px #10362b33; transition: transform .15s;
}
.ftl-range::-moz-range-thumb {
  height: 12px; width: 12px; border-radius: 50%; background: var(--accent); border: 2px solid var(--panel);
  box-shadow: 0 0 0 1px #00826433, 0 1px 4px #10362b33; transition: transform .15s;
}
.ftl-range:active::-webkit-slider-thumb { transform: scale(1.15); }
.ftl-range:active::-moz-range-thumb { transform: scale(1.15); }
.ftl-check { background: var(--wash); border-radius: 10px; padding: 14px; color: var(--accent-ink); }
.ftl-check-title { font-size: 14px; font-weight: 600; gap: 6px; }
.ftl-check-title span { background: var(--pill); border-radius: 20px; padding: 2px 9px; font-size: 12px; margin-left: auto; }
.ftl-check p { font-size: 12.5px; line-height: 1.65; color: var(--sub); margin-top: 7px; }
.ftl-check[data-status=warn] { background: var(--warm); color: var(--warning); }
.ftl-check[data-status=warn] span { background: #e9ae3a24; }
.ftl-waterfall { display: grid; grid-template-rows: auto 1fr; grid-template-columns: minmax(0, 1fr); overflow: hidden; }
.ftl-views { display: flex; align-items: center; gap: 24px; padding-inline: 24px; border-bottom: 1px solid var(--hair); }
.ftl-views .ftl-btn {
  padding: 0; min-height: 54px; border-radius: 0; border: 0; border-bottom: 2px solid transparent;
  color: var(--quiet); font-weight: 600;
}
.ftl-views .ftl-btn:hover { color: var(--accent-ink); background: transparent; border-color: transparent; }
.ftl-views .ftl-btn[aria-pressed=true] { border-color: var(--accent); color: var(--accent-ink); }
.ftl-summary { margin-left: auto; color: var(--quiet); font: 12px/1.5 var(--mono); }
.ftl-surface { display: grid; grid-template-columns: minmax(0, 1fr); }
.ftl-reading { padding: 38px 6%; border-top: 1px solid var(--hair); }
.ftl-article { width: min(100%, 36em); margin-inline: auto; overflow-wrap: anywhere; color: var(--sample); }
.ftl-article::before { content: ''; display: block; width: 38px; height: 4px; background: var(--accent); margin-bottom: 1.2em; }
.ftl-article :is(h1,h2) { text-wrap: balance; }
.ftl-article h1 { margin-bottom: .6em; }
.ftl-article h2 { margin: 1.3em 0 .5em; font-weight: 600; }
.ftl-article p { text-wrap: pretty; }
.ftl-article small { display: block; margin-top: 2em; padding-top: 1em; border-top: 1px solid var(--line); color: var(--quiet); }
.ftl-toolbar { display: flex; gap: 30px; padding: 20px 24px; align-items: center; }
.ftl-preview-editor {
  flex: 1; min-width: 0; display: flex; gap: 10px; align-items: center; height: 40px;
  padding: 0 12px; border: 1px solid var(--line); border-radius: 8px; color: var(--quiet);
}
.ftl .ftl-preview-input { color: var(--ink); height: 100%; flex: 1; width: 0; outline: none; }
.ftl-font-picker { display: flex; align-items: center; position: relative; border-left: 1px solid var(--line); padding-left: 12px; }
.ftl .ftl-font { appearance: none; padding-right: 20px; color: var(--sub); font-size: 13px; }
.ftl-font option { background: var(--panel); color: var(--ink); }
.ftl-font-picker .ftl-icon { width: 14px; height: 14px; position: absolute; right: 0; }
.ftl-viewport { display: flex; align-items: center; width: 42%; gap: 8px; font-size: 13px; white-space: nowrap; color: var(--sub); }
.ftl-viewport .ftl-range { flex: 1; margin: 0 4px 0 6px; }
.ftl-width { color: var(--accent-ink); font: 600 13px/1.5 var(--mono); min-width: 7ch; text-align: right; }
.ftl-table { table-layout: fixed; border-collapse: collapse; border-spacing: 0; width: 100%; margin: 0; color: var(--ink); }
.ftl-table :is(th,td) { padding: 0; border: 0; text-align: center; vertical-align: middle; font-weight: 400; }
.ftl-table :is(th,td):first-child { width: 91px; }
.ftl-table :is(th,td):nth-child(2) { text-align: left; }
.ftl-table :is(th,td):nth-child(3) { width: 110px; text-align: right; padding-right: 20px; }
.ftl-table :is(th,td):nth-child(4) { width: 66px; }
.ftl-table :is(th,td):last-child { width: 80px; }
.ftl-table thead { background: var(--soft); color: var(--quiet); }
.ftl-table thead th { height: 40px; font-size: 13px; font-weight: 500; }
.ftl-table tr { border-block: 1px solid var(--hair); }
.ftl-table tr:last-child { border-bottom: 0; }
.ftl-table tbody :is(th,td) { padding-block: 14px; }
.ftl-step {
  display: inline-block; min-width: 42px; border-radius: 6px; padding: 4px 7px; background: var(--soft);
  color: var(--sub); font: 600 13px/1.35 var(--mono);
}
.ftl-table tr[data-step=base] { background: var(--wash); }
.ftl-table tr[data-step=base] .ftl-step { color: #fff; background: #008264; }
.ftl-sample {
  display: block; overflow: hidden; white-space: pre; text-overflow: ellipsis; color: var(--sample);
  font-family: var(--sans); padding-block: .12em; margin-block: -.12em;
}
.ftl-table[data-font=serif] .ftl-sample, .ftl-article[data-font=serif] { font-family: Georgia, 'Songti SC', SimSun, serif; }
.ftl-table[data-font=mono] .ftl-sample, .ftl-article[data-font=mono] { font-family: var(--mono); }
.ftl-px, .ftl-rem, .ftl-lh { font: 13px/1.45 var(--mono); }
.ftl-px, .ftl-rem { display: block; }
.ftl-px { font-weight: 600; }
.ftl-rem { font-size: 12px; margin-top: 2px; color: var(--quiet); }
.ftl-lh { color: var(--sub); }
.ftl-table .ftl-icon { width: 17px; height: 17px; }
.ftl-dialog {
  background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 16px;
  width: min(600px, 94vw); max-width: none; max-height: 88dvh; box-shadow: 0 18px 56px #00100833;
  padding: 0; margin: auto; overflow: auto; overscroll-behavior: contain;
}
.ftl-dialog::backdrop { background: #0c1b1866; }
.ftl-dialog-head, .ftl-footer, .ftl-save, .ftl-scheme, .ftl-tabs { display: flex; align-items: center; gap: 10px; }
.ftl-dialog-head { padding: 16px 22px; justify-content: space-between; border-bottom: 1px solid var(--line); }
.ftl-dialog-body { padding: 22px; }
.ftl-footer { justify-content: flex-end; margin-top: 18px; }
.ftl-tabs { background: var(--soft); width: fit-content; border-radius: 9px; padding: 4px; gap: 2px; margin-bottom: 16px; }
.ftl-tabs .ftl-btn { min-height: 32px; background: none; font-size: 13px; border-color: transparent; color: var(--sub); }
.ftl-tabs [aria-pressed=true] { background: var(--panel); color: var(--accent-ink); border-color: var(--line); box-shadow: var(--shade); }
.ftl .ftl-code, .ftl .ftl-name { display: block; border-radius: 8px; border: 1px solid var(--line); }
.ftl .ftl-code { width: 100%; resize: vertical; height: min(42dvh, 370px); background: var(--soft); padding: 14px; font: 13px/1.65 var(--mono); }
.ftl .ftl-offscreen { position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; }
.ftl .ftl-name { padding-inline: 12px; flex: 1; height: 38px; }
.ftl-backup-tools { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.ftl-backup-tools .ftl-btn { min-height: 32px; padding-inline: 10px; gap: 6px; font-size: 13px; color: var(--sub); }
.ftl-backup-tools .ftl-icon { width: 15px; height: 15px; }
.ftl-backup-tools [aria-expanded=true] { background: var(--mint); color: var(--accent-ink); border-color: var(--bar); }
.ftl-import { margin-top: 14px; font-size: 13px; color: var(--sub); }
.ftl-import .ftl-import-json { margin-block: 10px 6px; height: 116px; color: var(--ink); }
.ftl-import .ftl-import-status { color: var(--warning); }
.ftl-import .ftl-footer { margin-top: 10px; }
.ftl .ftl-count { margin-block: 16px 10px; font-size: 13px; color: var(--quiet); }
.ftl-scheme { border-top: 1px solid var(--hair); padding-block: 12px; }
.ftl-scheme > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.ftl-scheme strong, .ftl-scheme small { display: block; }
.ftl-scheme small { color: var(--quiet); font: 12px/1.6 var(--mono); }
.ftl-scheme .ftl-square:hover { color: #cb4141; background: #eb555518; }
.ftl-toast {
  position: fixed; z-index: 1; right: 20px; bottom: 24px; max-width: calc(100% - 40px);
  border-radius: 9px; padding: 11px 18px; font-size: 14px; background: var(--ink); color: var(--panel);
  box-shadow: 0 6px 24px #00100818; pointer-events: none;
}
@container type-lab (max-width: 1260px) {
  .ftl-wrap { padding-inline: 24px; }
  .ftl-grid { grid-template-columns: 260px minmax(0, 1fr); gap: 16px; margin-top: 16px; }
  .ftl-control { padding-inline: 18px; }
  .ftl-ratios { gap: 8px; }
  .ftl .ftl-ratio { padding: 12px; }
  .ftl-bars { gap: 2px; height: 28px; }
  .ftl-bars i { width: 4px; }
  .ftl-views { padding-inline: 16px; }
  .ftl-toolbar { gap: 16px; padding-inline: 16px; }
  .ftl-table :is(th,td):first-child { width: 72px; }
  .ftl-table :is(th,td):nth-child(3) { width: 92px; padding-right: 10px; }
  .ftl-table :is(th,td):nth-child(4) { width: 52px; }
  .ftl-table :is(th,td):last-child { width: 62px; }
}
@container type-lab (min-width: 981px) and (max-width: 1110px) {
  .ftl .ftl-ratio { padding-inline: 9px; }
  .ftl-bars i { width: 3px; }
}
@container type-lab (max-width: 1140px) {
  .ftl-sample { white-space: pre-wrap; text-wrap: balance; overflow-wrap: anywhere; max-height: calc(2lh + .24em); }
}
@container type-lab (max-width: 980px) {
  .ftl-grid { grid-template-columns: minmax(0, 1fr); }
  .ftl-ratios { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .ftl .ftl-ratio { padding: 9px 14px; }
  .ftl-ratio-value { margin-top: 2px; font-size: 13px; }
  .ftl-control { gap: 15px; padding-block: 14px; }
  .ftl-control-head { display: flex; align-items: center; gap: 24px; }
  .ftl-control-title { flex: 1; }
  .ftl-pairings { margin: 0; grid-template-columns: repeat(4, 1fr); }
  .ftl-pairings .ftl-btn { padding-inline: 10px; }
  .ftl-fields { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; }
  .ftl-extra { padding-top: 15px; align-items: center; }
  .ftl-check { display: flex; align-items: center; gap: 12px; padding: 10px 12px; }
  .ftl-check-title { flex: none; }
  .ftl-check p { margin-top: 0; }
}
@container type-lab (max-width: 740px) {
  .ftl-wrap { padding-inline: 14px; }
  .ftl-head-inner { min-height: 62px; gap: 8px; }
  .ftl-logo { width: 34px; height: 34px; font-size: 21px; border-radius: 9px; }
  .ftl h1 { font-size: 18px; }
  .ftl-subtitle, .ftl-divider { display: none; }
  .ftl-actions { gap: 6px; }
  .ftl-actions .ftl-btn { min-height: 34px; padding: 0 10px; font-size: 13px; gap: 5px; }
  .ftl-main { padding-block: 14px; }
  .ftl-grid { margin-top: 12px; gap: 12px; }
  .ftl-control { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 12px 22px; padding: 12px 15px; }
  .ftl-control-head, .ftl-check { grid-column: 1 / -1; }
  .ftl-control-head { display: block; }
  .ftl-pairings { margin-top: 8px; }
  .ftl-pairings .ftl-btn { padding-inline: 0; }
  .ftl-fields { grid-template-columns: minmax(0,1fr); gap: 12px; }
  .ftl-extra { border: 0; padding: 0; align-content: space-between; }
  .ftl-bounds { margin-top: 6px; gap: 5px; }
  .ftl-box { padding-inline: 7px; gap: 3px; width: 74px; }
  .ftl .ftl-number { font-size: 13px; }
  .ftl-field { font-size: 13px; }
  .ftl-toolbar { flex-direction: column; align-items: stretch; gap: 14px; padding: 15px; }
  .ftl-views { gap: 16px; }
  .ftl-views .ftl-btn { min-height: 46px; }
  .ftl-reading { padding: 26px 5%; }
  .ftl-preview-editor { flex: none; }
  .ftl-viewport { width: 100%; }
  .ftl-table :is(th,td):first-child { width: 62px; }
  .ftl-table :is(th,td):last-child { width: 50px; }
  .ftl-table :is(th,td):nth-child(3) { width: 84px; padding-right: 6px; }
  .ftl-table tbody :is(th,td) { padding-block: 10px; }
}
@container type-lab (max-width: 620px) {
  .ftl-sample { max-height: calc(3lh + .24em); }
}
@container type-lab (max-width: 530px) {
  .ftl-summary, .ftl-pairings .ftl-icon { display: none; }
  .ftl-pairings { gap: 5px; }
  .ftl-pairings .ftl-btn { font-size: 12px; }
  .ftl-views { justify-content: space-around; padding-inline: 10px; gap: 6px; }
  .ftl-views .ftl-btn { gap: 5px; font-size: 13px; }
  .ftl-actions .ftl-btn:not(.ftl-primary) span, .ftl-bars { display: none; }
  .ftl-actions .ftl-btn:not(.ftl-primary) { width: 34px; padding: 0; }
  .ftl .ftl-ratio { justify-content: center; text-align: center; font-size: 13px; padding: 7px 2px; }
  .ftl-ratios { gap: 6px; }
  .ftl-control { gap: 12px; padding: 12px; }
  .ftl-check { display: block; }
  .ftl-check p { margin-top: 4px; }
  .ftl-field-top { gap: 4px; }
  .ftl-box { width: 65px; font-size: 11px; padding-inline: 5px; }
  .ftl-bounds .ftl-number { font-size: 12px; }
  .ftl-table, .ftl-table tbody { display: block; }
  .ftl-table thead { position: absolute; clip-path: inset(100%); width: 1px; height: 1px; overflow: hidden; }
  .ftl-table tbody tr {
    display: grid; grid-template-columns: auto 1fr auto auto; gap: 6px 10px;
    padding: 8px 12px 16px; align-items: center;
  }
  .ftl-table tbody tr :is(th,td):nth-child(n) { padding: 0; width: auto; min-width: 0; }
  .ftl-table tbody td:nth-child(2) { grid-row: 2; grid-column: 1 / -1; }
  .ftl-table tbody td:nth-child(3) { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .ftl-lh::before { content: '行高 '; }
  .ftl-step, .ftl-px, .ftl-lh, .ftl-rem { font-size: 12px; }
  .ftl-rem { margin: 0; }
  .ftl-step { min-width: 36px; padding-inline: 3px; }
  .ftl-dialog-body, .ftl-dialog-head { padding: 14px; }
  .ftl-dialog .ftl-btn { font-size: 13px; padding-inline: 8px; gap: 4px; }
  .ftl-tabs { width: 100%; }
  .ftl-tabs .ftl-btn { flex: 1; padding-inline: 1px; }
  .ftl-backup-tools { gap: 5px; }
  .ftl-backup-tools .ftl-btn { flex: 1; padding-inline: 3px; }
}
@container type-lab (max-width: 385px) {
  .ftl-wrap { padding-inline: 8px; }
  .ftl-actions .ftl-btn span, .ftl-box span { display: none; }
  .ftl-actions .ftl-btn { width: 34px; padding: 0; }
  .ftl-control { padding: 10px; }
  .ftl-field { font-size: 12px; }
  .ftl-field-top { flex-wrap: wrap; }
  .ftl-box { width: 54px; }
  .ftl-bounds .ftl-box { width: 0; }
  .ftl-table tbody tr { padding-inline: 8px; column-gap: 5px; }
  .ftl-px, .ftl-lh, .ftl-rem { font-size: 11px; }
  .ftl-preview-editor { gap: 6px; padding-inline: 8px; }
  .ftl-font-picker { padding-left: 6px; }
  .ftl-pairings, .ftl-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ftl-pairings .ftl-icon { display: block; }
  .ftl-backup-tools .ftl-icon, .ftl-save .ftl-icon { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .ftl *, .ftl *::before, .ftl *::after { transition: none !important; animation: none !important; }
  .ftl .ftl-btn:active, .ftl .ftl-ratio:hover { transform: none; }
  .ftl-range:active::-webkit-slider-thumb { transform: none; }
  .ftl-range:active::-moz-range-thumb { transform: none; }
}
`;
