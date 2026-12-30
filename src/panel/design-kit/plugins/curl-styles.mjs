const documents = new WeakMap();

const light = `
  color-scheme: light;
  --cf-bg: #f2f7f5; --cf-panel: #fff; --cf-inset: #f5f8f7;
  --cf-ink: #142e28; --cf-soft: #536c64; --cf-line: #dbe6e1;
  --cf-jade: #057457; --cf-tint: #e2f5ed; --cf-on: #fff;
  --cf-warn: #884a09; --cf-amber: #fff2d9; --cf-error: #b12b33;
  --cf-shadow: 0 2px 5px #0b473606, 0 6px 20px #0b473605;`;

const dark = `
  color-scheme: dark;
  --cf-bg: #0e1213; --cf-panel: #181e20; --cf-inset: #121719;
  --cf-ink: #e5f2ee; --cf-soft: #a2b7b0; --cf-line: #2e393b;
  --cf-jade: #64dfb9; --cf-tint: #153a31; --cf-on: #082a23;
  --cf-warn: #ffcb89; --cf-amber: #3d3020; --cf-error: #ff999d;
  --cf-shadow: 0 3px 16px #0002;`;

const css = `
.cfc {${light}
  container: cfc / inline-size; width: 100%; min-width: 0; max-width: 100%;
  background: var(--cf-bg); color: var(--cf-ink); border-radius: 16px;
  font: 14px/1.55 system-ui, 'Microsoft YaHei', sans-serif;
  --cf-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  overflow-wrap: anywhere; text-align: left;
}
@media (prefers-color-scheme: dark) { .cfc {${dark}} }
:is([data-theme="light"], [data-theme="jade"], [data-theme="emerald"], [data-theme="emerald-jade"], .light) .cfc {${light}}
:is([data-theme="dark"], [data-theme="obsidian"], [data-theme="obsidian-black"], [data-color-scheme="dark"], .dark) .cfc {${dark}}
.cfc, .cfc * { box-sizing: border-box; min-width: 0; }
.cfc :is(h2,h3,h4,dl,dd,pre,p) { margin: 0; }
.cfc svg {
  display: block; width: 1.2em; height: 1.2em; flex: none; fill: none;
  stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}
.cfc :is(button,input,textarea,pre):focus-visible { outline: 2px solid var(--cf-jade); outline-offset: 2px; }
.cfc-top, .cfc-row, .cfc-title, .cfc-safety, .cfc-actions, .cfc-samples,
.cfc-switch, .cfc-file, .cfc-route, .cfc-risks, .cfc-risk, .cfc-group-title {
  display: flex; align-items: center; gap: 8px;
}
.cfc-top, .cfc-row { justify-content: space-between; flex-wrap: wrap; }
.cfc-top { padding: 22px 22px 18px; gap: 14px; }
.cfc .cfc-title { font-size: 16px; font-weight: 650; line-height: 1.4; color: var(--cf-ink); }
.cfc .cfc-top .cfc-title { gap: 12px; font-size: 21px; letter-spacing: .02em; }
.cfc-title svg { color: var(--cf-jade); }
.cfc-top .cfc-title svg {
  width: 38px; height: 38px; padding: 8px; border-radius: 12px;
  background: var(--cf-jade); color: var(--cf-on);
}
.cfc-safety { flex-wrap: wrap; padding: 8px 12px; font-size: 12px; border-radius: 9px; color: var(--cf-jade); background: var(--cf-tint); }
.cfc-safety span { color: var(--cf-soft); }
.cfc-layout {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 395px), 1fr));
  gap: 16px; padding: 0 22px 22px;
}
.cfc-left, .cfc-card, .cfc-summary { display: flex; flex-direction: column; gap: 15px; }
.cfc-card {
  background: var(--cf-panel); border: 1px solid var(--cf-line); border-radius: 15px;
  padding: 18px; box-shadow: var(--cf-shadow);
}
.cfc-card > .cfc-row:first-child { min-height: 34px; }
.cfc .cfc-btn {
  display: inline-flex; justify-content: center; align-items: center; gap: 6px; margin: 0;
  background: transparent; color: var(--cf-soft); border: 1px solid transparent;
  padding: 7px 12px; font: 550 13px/1.4 system-ui, sans-serif; border-radius: 8px;
  white-space: normal; cursor: pointer; transition: transform .15s, opacity .15s;
}
.cfc .cfc-quiet { padding-inline: 5px; }
.cfc .cfc-primary { background: var(--cf-jade); color: var(--cf-on); }
.cfc .cfc-outline { border-color: var(--cf-line); color: var(--cf-ink); }
.cfc .cfc-btn:disabled { cursor: default; opacity: .45; }
.cfc .cfc-btn:enabled:active { transform: scale(.97); }
.cfc-samples, .cfc-risks, .cfc-actions { flex-wrap: wrap; }
.cfc-samples { color: var(--cf-soft); font-size: 12px; gap: 6px; }
.cfc-samples > span { margin-right: 2px; }
.cfc .cfc-sample { font-size: 12px; padding: 5px 8px; background: var(--cf-inset); border-color: var(--cf-line); }
.cfc .cfc-input {
  display: block; width: 100%; max-width: 100%; height: 176px; min-height: 112px;
  resize: vertical; font: 13px/1.75 var(--cf-mono); tab-size: 2; color: var(--cf-ink);
  background: var(--cf-inset); padding: 13px 14px; margin: 0; border-radius: 10px;
  border: 1px solid var(--cf-line); white-space: pre-wrap; overflow-wrap: anywhere;
}
.cfc-meta { color: var(--cf-soft); font-size: 12px; margin-top: -5px; }
.cfc-status, .cfc-notice { overflow-wrap: anywhere; }
.cfc-status::before { content: ''; display: inline-block; margin: 0 7px 2px 1px; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.cfc-status[data-state="ok"], .cfc-notice { color: var(--cf-jade); }
.cfc-status[data-state="warn"] { color: var(--cf-warn); }
.cfc [data-state="error"] { color: var(--cf-error); }
.cfc-size { font: 12px/1.5 var(--cf-mono); margin-left: auto; }
.cfc-report { flex: 1; }
.cfc-switch { cursor: pointer; color: var(--cf-soft); font-size: 13px; }
.cfc .cfc-check {
  appearance: none; flex: none; position: relative; margin: 0; cursor: pointer; width: 34px;
  height: 20px; padding: 0; background: var(--cf-soft); border: none; border-radius: 20px;
}
.cfc-check::after {
  content: ''; position: absolute; left: 3px; top: 3px; width: 14px; height: 14px;
  border-radius: 50%; background: var(--cf-panel); transition: transform .18s;
}
.cfc .cfc-check:checked { background: var(--cf-jade); }
.cfc .cfc-check:checked::after { transform: translateX(14px); background: var(--cf-on); }
.cfc-route { align-items: baseline; font: 12.5px/1.65 var(--cf-mono); }
.cfc-method { max-width: 35%; padding: 2px 8px; border-radius: 6px; background: var(--cf-tint); color: var(--cf-jade); }
.cfc-url, .cfc-list :is(dt,dd) { unicode-bidi: isolate; }
.cfc-risk { background: var(--cf-amber); color: var(--cf-warn); border-radius: 7px; font-size: 12px; padding: 5px 8px; gap: 5px; }
.cfc-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); gap: 14px; }
.cfc-group { padding-top: 13px; border-top: 1px solid var(--cf-line); }
.cfc .cfc-group-title { font-size: 13px; font-weight: 600; margin-bottom: 9px; }
.cfc-count { font: 12px/18px var(--cf-mono); background: var(--cf-inset); color: var(--cf-soft); text-align: center; padding: 0 6px; border-radius: 6px; }
.cfc-empty { color: var(--cf-soft); font-size: 13px; }
.cfc-list {
  display: grid; gap: 6px 12px; grid-template-columns: fit-content(44%) minmax(0,1fr);
  max-height: 180px; overflow: auto; font: 12px/1.6 var(--cf-mono);
}
.cfc-list dt { color: var(--cf-soft); }
.cfc-list dd { white-space: pre-wrap; }
.cfc-markdown {
  white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.65 var(--cf-mono);
  padding: 12px; max-height: 240px; overflow: auto; user-select: all;
  border-radius: 9px; border: 1px solid var(--cf-line); background: var(--cf-inset);
}
.cfc-targets {
  display: flex; flex-wrap: wrap; gap: 3px;
  padding: 4px; background: var(--cf-inset); border-radius: 10px;
}
.cfc .cfc-tab { flex: 1 1 auto; padding: 7px 3px; font-size: 12.5px; border-radius: 7px; }
.cfc .cfc-tab[aria-pressed="true"] {
  color: var(--cf-jade); background: var(--cf-panel); box-shadow: 0 1px 4px #0c33251b;
  border-color: var(--cf-line); font-weight: 650;
}
.cfc-viewer {
  flex: 1; display: flex; flex-direction: column; background: #101c1c; color: #dcefe8;
  border-radius: 11px; border: 1px solid #ffffff14; overflow: hidden;
}
.cfc-filebar { font: 12px/1.6 var(--cf-mono); color: #9fbab3; background: #192928; border-bottom: 1px solid #ffffff12; padding: 11px 16px; }
.cfc-file { color: #c6dcd5; }
.cfc-file svg { color: #73dfba; }
.cfc .cfc-preview {
  padding: 18px; min-height: 285px; max-height: 68vh; white-space: pre-wrap; flex: 1;
  overflow: auto; overflow-wrap: anywhere; background: transparent; color: inherit;
  font: 13px/1.8 var(--cf-mono); tab-size: 2; text-align: left; border: none;
}
.cfc .cfc-preview:focus-visible { outline: 2px solid #73dfba; outline-offset: -3px; }
.cfc-preview:empty::before { content: '等待有效的 curl 命令…'; color: #9fbab3; }
.cfc-notice { font-size: 13px; }
.cfc-notice:empty, .cfc-summary:empty { display: none; }
@media (hover: hover) {
  .cfc .cfc-btn:enabled:hover { transform: translateY(-1px); }
  .cfc .cfc-btn:not(.cfc-primary):enabled:hover { background: var(--cf-tint); color: var(--cf-jade); }
}
@container cfc (max-width: 560px) {
  .cfc-top { padding: 15px 10px 12px; gap: 10px; }
  .cfc-safety { width: 100%; gap: 5px; }
  .cfc-layout { padding: 0 10px 10px; gap: 10px; }
  .cfc-card { padding: 12px; gap: 12px; }
  .cfc-left { gap: 10px; }
  .cfc .cfc-preview, .cfc .cfc-input { font-size: 12px; padding: 12px; }
}
@container cfc (max-width: 420px) {
  .cfc .cfc-tab { flex-basis: max(28%, 78px); }
  .cfc-actions { gap: 5px; }
  .cfc .cfc-actions button { padding-inline: 7px; }
  .cfc .cfc-title { font-size: 15px; }
}
@media (prefers-reduced-motion: reduce) {
  .cfc .cfc-btn, .cfc .cfc-check::after { transition: none; }
  .cfc .cfc-btn:enabled:hover, .cfc .cfc-btn:enabled:active { transform: none; }
}`;

export function injectCurlStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-curl-fetch-converter', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).appendChild(style);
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
