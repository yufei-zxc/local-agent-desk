const mounted = new WeakMap();

const light = `
  color-scheme: light;
  --eda-bg: #f3f8f6;
  --eda-surface: #fff;
  --eda-code: #f7faf9;
  --eda-border: #d9e6e1;
  --eda-text: #172f2a;
  --eda-sub: #566f68;
  --eda-accent: #047457;
  --eda-tint: #def6ed;
  --eda-primary: #047657;
  --eda-on-primary: #fff;
  --eda-error: #aa3240;
  --eda-error-bg: #ffeaeb;
  --eda-warn: #905106;
  --eda-warn-bg: #fff0cf;
  --eda-info: #265ca6;
  --eda-info-bg: #e6f0ff;
`;
const dark = `
  color-scheme: dark;
  --eda-bg: #101615;
  --eda-surface: #192220;
  --eda-code: #131b1a;
  --eda-border: #30413d;
  --eda-text: #e1f0eb;
  --eda-sub: #a0b9b0;
  --eda-accent: #72e1bc;
  --eda-tint: #163b32;
  --eda-primary: #64dbb3;
  --eda-on-primary: #073226;
  --eda-error: #ffa1a9;
  --eda-error-bg: #48262d;
  --eda-warn: #ffd08b;
  --eda-warn-bg: #43331d;
  --eda-info: #a2caff;
  --eda-info-bg: #1e344e;
`;

const css = `
.eda { ${light} }
@media (prefers-color-scheme: dark) { .eda { ${dark} } }
:is([data-theme="light"], [data-theme="jade"], .theme-light, .light) .eda { ${light} }
:is([data-theme="dark"], [data-theme="obsidian"], .theme-dark, .dark) .eda { ${dark} }

.eda, .eda * { box-sizing: border-box; min-width: 0; }
.eda {
  --eda-mono: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  container: auditor / inline-size;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  width: 100%;
  max-width: 100%;
  padding: clamp(10px, 2.1vw, 28px);
  background: var(--eda-bg);
  color: var(--eda-text);
  font: 14px/1.55 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  overflow-wrap: anywhere;
}
.eda :is(h2, h3, h4, p, pre, textarea) { margin: 0; }
.eda :is(h2, h3, h4) { color: inherit; font-weight: 650; line-height: 1.4; }
.eda button { font: inherit; color: inherit; cursor: pointer; text-align: left; white-space: normal; }
.eda button:disabled { cursor: default; opacity: .52; }
.eda [hidden], .eda .eda-code[hidden], .eda-status:empty { display: none; }
.eda :is(button, input, select):focus-visible, .eda-toggle:has(:focus-visible) {
  outline: 2px solid var(--eda-accent); outline-offset: 2px;
}
.eda svg {
  width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}
.eda-row, .eda-actions, .eda-title, .eda-heading, .eda-safety, .eda-mode, .eda-filename {
  display: flex; align-items: center; flex-wrap: wrap; gap: 9px;
}
.eda-row { justify-content: space-between; }
.eda-header { gap: 14px; }
.eda-title { font-size: 22px; letter-spacing: -.02em; gap: 12px; }
.eda-mark {
  display: grid; place-items: center; width: 38px; height: 38px;
  border-radius: 11px; background: var(--eda-primary); color: var(--eda-on-primary);
}
.eda-mark svg { width: 23px; height: 23px; }
.eda .eda-button {
  display: inline-flex; justify-content: center; align-items: center; gap: 7px; max-width: 100%;
  background: var(--eda-surface); border: 1px solid var(--eda-border); border-radius: 8px;
  padding: 8px 13px; font-size: 13px; font-weight: 550; line-height: 1.35;
  transition: transform 130ms ease, opacity 130ms ease;
}
.eda .eda-button:enabled:hover { border-color: var(--eda-accent); transform: translateY(-1px); }
.eda .eda-button:enabled:active { transform: translateY(1px); opacity: .85; }
.eda .eda-accent { color: var(--eda-accent); }
.eda .eda-primary { color: var(--eda-on-primary); background: var(--eda-primary); border-color: transparent; }
.eda .eda-quiet { padding: 5px 7px; border-color: transparent; color: var(--eda-accent); background: transparent; }
.eda-banner {
  background: var(--eda-tint); color: var(--eda-accent); padding: 11px 15px; border-radius: 10px; font-size: 13px;
}
.eda-safety { flex-wrap: nowrap; }
.eda-safety svg, .eda-heading svg { width: 19px; height: 19px; color: var(--eda-accent); }
.eda-toggle {
  position: relative; display: inline-flex; align-items: center; gap: 7px; cursor: pointer;
  font-size: 13px; font-weight: 550; border-radius: 5px; color: var(--eda-text);
}
.eda-toggle input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; width: 100%; height: 100%; }
.eda-track { display: block; width: 32px; height: 18px; border-radius: 10px; background: var(--eda-sub); flex: none; }
.eda-track::after {
  content: ''; display: block; width: 14px; height: 14px; margin: 2px; background: var(--eda-surface);
  border-radius: 50%; transition: transform 150ms ease;
}
.eda-toggle input:checked + .eda-track { background: var(--eda-primary); }
.eda-toggle input:checked + .eda-track::after { transform: translateX(14px); }
.eda-status { font-size: 13px; color: var(--eda-accent); }
.eda-status[data-severity="error"] { color: var(--eda-error); }
.eda-columns { display: grid; gap: 14px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.eda-card {
  background: var(--eda-surface); border: 1px solid var(--eda-border); border-radius: 14px;
  padding: 17px; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 12px;
}
.eda-filename { font: 600 15px/1.5 var(--eda-mono); }
.eda-tag, .eda-badge { padding: 2px 7px; border-radius: 5px; font: 550 12px/1.5 system-ui, sans-serif; }
.eda-tag { background: var(--eda-bg); color: var(--eda-sub); }
.eda-source:last-child .eda-tag { background: var(--eda-tint); color: var(--eda-accent); }
.eda-editor, .eda-code {
  border: 1px solid var(--eda-border); border-radius: 9px; background: var(--eda-code); outline: none;
}
.eda-editor:focus-within, .eda-code:focus { border-color: var(--eda-accent); box-shadow: 0 0 0 2px var(--eda-tint); }
.eda-editor { position: relative; height: 194px; overflow: hidden; --gutter: 44px; }
.eda .eda-code, .eda .eda-gutter, .eda .eda-overlay {
  padding: 10px 12px; font: 13px/22px var(--eda-mono); tab-size: 2;
  color: var(--eda-text); white-space: pre; overflow-wrap: normal; text-align: left;
}
.eda .eda-code { display: block; width: 100%; height: 154px; overflow: auto; resize: vertical; }
.eda .eda-code::placeholder { color: var(--eda-sub); opacity: .84; }
.eda .eda-gutter, .eda .eda-overlay { pointer-events: none; overflow: hidden; background: transparent; border: 0; }
.eda .eda-gutter {
  position: absolute; inset: 0 auto 0 0; width: var(--gutter); padding-inline: 4px 8px; text-align: right;
  color: var(--eda-sub); border-right: 1px solid var(--eda-border); user-select: none;
}
.eda-editor .eda-code, .eda .eda-overlay {
  position: absolute; inset: 0 0 0 var(--gutter); width: calc(100% - var(--gutter)); height: 100%;
  border: 0; border-radius: 0; background: transparent; resize: none; box-shadow: none;
}
.eda .eda-overlay { opacity: 0; }
.eda[data-mask="true"] .eda-editor .eda-code:not(:focus):not(:placeholder-shown) { opacity: 0; }
.eda[data-mask="true"] .eda-code:not(:focus) + .eda-overlay { opacity: 1; }
.eda-source-foot, .eda-note { font-size: 12px; font-weight: 400; color: var(--eda-sub); }
.eda-heading { font-size: 16px; }
.eda-filter, .eda-format {
  max-width: 100%; padding: 7px 10px; border: 1px solid var(--eda-border); border-radius: 8px;
  background: var(--eda-code); color: var(--eda-text); font: inherit; font-size: 13px;
}
.eda-filter { flex: 1 1 175px; width: 175px; }
.eda-filter::placeholder { color: var(--eda-sub); }
.eda-format { cursor: pointer; }
.eda-report-footer { border-top: 1px solid var(--eda-border); padding-top: 12px; }
.eda-diff { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; align-items: start; }
.eda-group {
  display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr); border-radius: 9px;
  background: var(--eda-code); border: 1px solid var(--eda-border); padding: 10px 12px;
}
.eda-group h4 { font-size: 13px; color: var(--eda-sub); }
.eda-group strong { font-size: 20px; color: var(--eda-text); font-variant-numeric: tabular-nums; }
.eda-group[data-group="missing"]:has(.eda-key) strong { color: var(--eda-error); }
.eda-group[data-group="extra"]:has(.eda-key) strong { color: var(--eda-info); }
.eda-group:is([data-group="empty"], [data-group="duplicated"]):has(.eda-key) strong { color: var(--eda-warn); }
.eda-keys { display: flex; flex-wrap: wrap; gap: 6px; max-height: 106px; overflow-y: auto; padding: 2px; }
.eda .eda-key {
  display: inline-flex; align-items: baseline; gap: 6px; max-width: 100%; padding: 3px 6px; font: 12px/1.45 var(--eda-mono);
  background: var(--eda-surface); border: 1px solid var(--eda-border); border-radius: 5px; overflow-wrap: anywhere;
}
.eda-key small { flex: none; color: var(--eda-sub); font-size: 11px; }
.eda .eda-key:hover, .eda .eda-issue:hover { background: var(--eda-tint); }
.eda-subheading { font-size: 14px; margin-top: 2px; }
.eda-issues { max-height: 202px; overflow-y: auto; }
.eda .eda-issue {
  display: grid; align-items: center; grid-template-columns: auto minmax(105px, auto) 1fr;
  gap: 10px; width: 100%; border: 0; border-top: 1px solid var(--eda-border); background: transparent;
  padding: 8px 3px; font-size: 13px; overflow-wrap: anywhere;
}
.eda .eda-issue:focus-visible { outline-offset: -2px; }
.eda-location { font-size: 12px; color: var(--eda-sub); }
.eda-badge[data-severity="error"] { background: var(--eda-error-bg); color: var(--eda-error); }
.eda-badge[data-severity="warning"] { background: var(--eda-warn-bg); color: var(--eda-warn); }
.eda-badge[data-severity="info"] { background: var(--eda-info-bg); color: var(--eda-info); }
@container auditor (max-width: 720px) {
  .eda-columns { grid-template-columns: minmax(0, 1fr); }
  .eda-diff { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .eda-card { padding: 13px; }
  .eda-editor { height: 166px; }
  .eda-title { font-size: 19px; }
}
@container auditor (max-width: 440px) {
  .eda .eda-issue { grid-template-columns: auto 1fr; gap: 5px 9px; }
  .eda-issue > :last-child { grid-column: 1 / -1; }
  .eda-actions { gap: 6px; }
  .eda .eda-button { padding: 8px; font-size: 12px; }
  .eda-group { padding: 8px; }
  .eda .eda-key { flex-wrap: wrap; }
}
@container auditor (max-width: 280px) {
  .eda-diff { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .eda .eda-button, .eda-track::after { transition: none; }
  .eda .eda-button:enabled:is(:hover, :active) { transform: none; }
}
`;

export function injectDotenvStyles(doc) {
  let entry = mounted.get(doc);
  if (!entry) {
    const node = doc.createElement('style');
    node.setAttribute('data-env-dotenv-auditor', '');
    node.textContent = css;
    (doc.head ?? doc.documentElement).append(node);
    entry = { node, count: 0 };
    mounted.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.node.remove();
      mounted.delete(doc);
    }
  };
}
