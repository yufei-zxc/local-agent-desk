const sheets = new WeakMap();

const light = `
  color-scheme: light;
  --prl-bg: #f8f9fc;
  --prl-card: #fff;
  --prl-soft: #f3f4f9;
  --prl-line: #dfe2ec;
  --prl-text: #22263a;
  --prl-sub: #636b80;
  --prl-ink: #573cbe;
  --prl-tint: #eeeaff;
  --prl-ring: #aa9aea;
  --prl-mark: #e3dcff;
  --prl-success: #13775e;
  --prl-dot: #21a17e;
  --prl-error: #b92d47;
  --prl-warn: #93530c;
  --prl-shadow: 0 1px 2px #1d1d4810;
`;

const dark = `
  color-scheme: dark;
  --prl-bg: #101014;
  --prl-card: #19191f;
  --prl-soft: #22222b;
  --prl-line: #353540;
  --prl-text: #ededf5;
  --prl-sub: #a4a5b8;
  --prl-ink: #c1afff;
  --prl-tint: #302849;
  --prl-ring: #8873cd;
  --prl-mark: #47366e;
  --prl-success: #6ddac1;
  --prl-dot: #46cba1;
  --prl-error: #ff8da0;
  --prl-warn: #f5b968;
  --prl-shadow: 0 1px 2px #0003;
`;

const css = `
.prl { ${light} }
@media (prefers-color-scheme: dark) { .prl { ${dark} } }
:is(.light, [data-theme="light"], [data-color-scheme="light"]) .prl { ${light} }
:is(.dark, [data-theme="dark"], [data-theme="obsidian"], [data-theme="obsidian-black"], [data-color-scheme="dark"]) .prl { ${dark} }

.prl, .prl * { box-sizing: border-box; }
.prl {
  --prl-sans: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  --prl-code: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  --prl-primary: #6447d3;
  --prl-radius: 10px;
  width: 100%; min-width: 0; height: 100%; min-height: 0; overflow: auto;
  container: regex-lab / inline-size;
  background: var(--prl-bg); color: var(--prl-text);
  font: 13px/1.55 var(--prl-sans); text-align: left;
  scrollbar-color: var(--prl-line) transparent;
}
.prl [hidden], .prl :is(.prl-error, .prl-warning, .prl-notice):empty { display: none; }
.prl :is(h2, h3, pre, section) { padding: 0; margin: 0; color: inherit; }
.prl :is(input, textarea, button) {
  margin: 0; padding: 0; border: 0; border-radius: 0; min-width: 0;
  background: transparent; color: inherit; font: inherit;
}
.prl button {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  cursor: pointer; border-radius: 7px; white-space: nowrap;
  font-size: 12px; font-weight: 550; line-height: 1.5;
  transition: transform .14s ease, opacity .14s ease;
}
.prl button:active:not(:disabled) { transform: translateY(1px); }
.prl button:disabled { opacity: .45; cursor: default; }
.prl button:focus-visible, .prl .prl-flags input:focus-visible + span {
  outline: 2px solid var(--prl-ring); outline-offset: 2px;
}
.prl svg {
  width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor;
  stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.8;
}
.prl .prl-mono { font: 13px/1.7 var(--prl-code); }
.prl .prl-muted { font-size: 12px; color: var(--prl-sub); font-variant-numeric: tabular-nums; }
.prl .prl-body {
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 18px;
  max-width: 860px; margin: auto; padding: 20px 20px 28px;
}
.prl .prl-heading, .prl .prl-brand { display: flex; align-items: center; gap: 10px; }
.prl section > .prl-heading { min-height: 24px; margin-bottom: 8px; }
.prl .prl-heading > :first-child { margin-right: auto; }
.prl .prl-brand h2 { font: 680 17px/1.35 var(--prl-sans); letter-spacing: -.02em; }
.prl .prl-logo {
  display: grid; place-items: center; width: 32px; height: 32px; flex: none;
  border-radius: 10px; background: linear-gradient(135deg, #8066eb, #5838c4); color: white;
  box-shadow: 0 2px 4px #5138a82b;
}
.prl .prl-logo svg { width: 23px; height: 23px; stroke-width: 2.6; }
.prl .prl-title { font: 650 14px/1.5 var(--prl-sans); }
.prl .prl-quiet { min-height: 26px; color: var(--prl-sub); }
.prl .prl-quiet:hover, .prl .prl-quiet[aria-expanded="true"], .prl .prl-extract { color: var(--prl-ink); }
.prl .prl-favorites svg:last-child { width: 13px; transition: transform .16s ease; }
.prl .prl-favorites[aria-expanded="true"] svg:last-child { transform: rotate(180deg); }
.prl .prl-extract { padding: 3px 7px; background: var(--prl-tint); }
.prl .prl-extract:hover, .prl .prl-extract[aria-expanded="true"] { box-shadow: inset 0 0 0 1px var(--prl-ring); }

.prl .prl-chips { display: flex; flex-wrap: wrap; gap: 7px; }
.prl .prl-chip {
  padding: 4px 9px; background: var(--prl-card); color: var(--prl-sub);
  border: 1px solid var(--prl-line); border-radius: 20px; font-weight: 500;
}
.prl .prl-chip svg { width: 14px; height: 14px; }
.prl .prl-chip:hover, .prl .prl-chip[aria-pressed="true"] {
  color: var(--prl-ink); background: var(--prl-tint); border-color: var(--prl-ring);
}
.prl .prl-flags { display: flex; gap: 5px; }
.prl .prl-flags label { position: relative; cursor: pointer; }
.prl .prl-flags input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.prl .prl-flags span {
  display: grid; place-items: center; width: 25px; height: 25px; font: 600 13px var(--prl-code);
  border: 1px solid var(--prl-line); border-radius: 6px; background: var(--prl-card); color: var(--prl-sub);
}
.prl .prl-flags label:hover span { border-color: var(--prl-ring); }
.prl .prl-flags input:checked + span { background: var(--prl-primary); color: white; border-color: transparent; }
.prl .prl-snippets { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 3px 16px; margin-top: 5px; }
.prl :is(.prl-snippets, .prl-trial) svg { width: 14px; height: 14px; }
.prl .prl-manual { margin-top: 5px; user-select: all; }

.prl :is(.prl-field, .prl-text, .prl-card, .prl-output, .prl-manual) {
  border: 1px solid var(--prl-line); border-radius: var(--prl-radius);
  background: var(--prl-card); box-shadow: var(--prl-shadow);
}
.prl .prl-field { display: flex; align-items: center; gap: 7px; padding: 0 9px 0 13px; }
.prl .prl-field input { flex: 1; width: 100%; height: 40px; outline: none; }
.prl .prl-delim { color: var(--prl-ink); font-weight: 650; }
.prl .prl-save { width: 28px; height: 28px; flex: none; color: var(--prl-sub); }
.prl .prl-save svg { width: 18px; height: 18px; }
.prl .prl-save[aria-pressed="true"] svg { fill: #f9ba43; stroke: #c08311; }
.prl :is(.prl-save, .prl-remove):hover:not(:disabled) { color: var(--prl-ink); background: var(--prl-soft); }
.prl .prl-text { display: block; width: 100%; padding: 10px 13px; min-height: 78px; resize: vertical; outline: none; }
.prl :is(.prl-field:focus-within, .prl-text:focus) {
  border-color: var(--prl-ring); box-shadow: 0 0 0 3px var(--prl-tint);
}
.prl :is(input, textarea)::placeholder, .prl .prl-output:empty::before { color: var(--prl-sub); opacity: .85; }
.prl .prl-field.prl-invalid { border-color: var(--prl-error); }
.prl .prl-error, .prl .prl-warning { margin-top: 6px; font-size: 12px; overflow-wrap: anywhere; }
.prl .prl-error { color: var(--prl-error); }
.prl .prl-warning { color: var(--prl-warn); }

.prl .prl-card { overflow: hidden; }
.prl .prl-status { display: inline-flex; gap: 6px; align-items: center; color: var(--prl-sub); font-size: 12px; }
.prl .prl-found { color: var(--prl-success); font-weight: 600; }
.prl .prl-found::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--prl-dot); }
.prl :is(.prl-preview, .prl-filled, .prl-manual) {
  padding: 11px 13px; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2;
  max-height: 220px; min-height: 48px; overflow: auto;
}
.prl mark {
  background: var(--prl-mark); color: var(--prl-text); border-radius: 3px;
  box-shadow: inset 0 -2px var(--prl-ring); padding: 2px 0;
}
.prl mark.prl-current { background: var(--prl-primary); color: white; box-shadow: none; }
.prl mark.prl-zero { padding: 0; border-left: 2px solid var(--prl-ink); }
.prl mark.prl-zero.prl-current { border-color: var(--prl-dot); }
.prl :is(.prl-scroll, .prl-var-scroll, .prl-history) { max-height: 206px; overflow: auto; }
.prl .prl-scroll { border-top: 1px solid var(--prl-line); }
.prl .prl-vars { margin-top: 9px; }
.prl .prl-trial .prl-heading { padding: 8px 12px 0; border-top: 1px solid var(--prl-line); flex-wrap: wrap; }
.prl .prl-trial .prl-quiet { color: var(--prl-ink); }
.prl .prl-trial .prl-quiet:hover { text-decoration: underline; }
.prl .prl-filled { padding-top: 6px; }
.prl .prl-trial-value {
  width: 100%; min-width: 92px; padding: 5px 7px; border: 1px solid var(--prl-line);
  border-radius: 6px; background: var(--prl-bg);
}
.prl .prl-trial-value:focus { outline: 2px solid var(--prl-ring); outline-offset: 1px; }
.prl table { border-spacing: 0; width: 100%; text-align: left; font: 12px/1.5 var(--prl-code); color: inherit; }
.prl :is(th, td) { padding: 7px 12px; white-space: nowrap; text-align: left; }
.prl th { position: sticky; top: 0; z-index: 1; background: var(--prl-soft); color: var(--prl-sub); font: 550 12px var(--prl-sans); }
.prl td { max-width: 240px; overflow: hidden; text-overflow: ellipsis; border-top: 1px solid var(--prl-line); }
.prl .prl-scroll tr > :first-child { width: 1%; }
.prl .prl-vars td:is(:first-child, :last-child) { white-space: normal; overflow-wrap: anywhere; }
.prl .prl-vars td:nth-child(2) { width: 42%; }
.prl .prl-scroll tr:is(:hover, .prl-current) { background: var(--prl-tint); }
.prl .prl-jump { max-width: 100%; color: var(--prl-ink); font: inherit; vertical-align: top; }
.prl .prl-jump:hover { text-decoration: underline; }
.prl :is(.prl-load, .prl-jump) span { overflow: hidden; white-space: pre; text-overflow: ellipsis; }
.prl .prl-empty { color: var(--prl-sub); text-align: center; padding: 13px; font-size: 12px; }
.prl .prl-history-row { display: flex; padding: 5px 8px; align-items: center; gap: 5px; }
.prl .prl-history-row + .prl-history-row { border-top: 1px solid var(--prl-line); }
.prl .prl-load { flex: 1; justify-content: flex-start; padding: 2px 4px; }
.prl .prl-load:hover { color: var(--prl-ink); }
.prl .prl-remove { color: var(--prl-sub); flex: none; width: 26px; height: 26px; }

.prl .prl-primary { padding: 6px 11px; background: var(--prl-primary); color: white; box-shadow: var(--prl-shadow); }
.prl .prl-primary:hover:not(:disabled) { background: #5737c2; }
.prl .prl-primary svg { width: 15px; height: 15px; }
.prl .prl-replace { gap: 10px; }
.prl .prl-replace svg { color: var(--prl-sub); }
.prl .prl-output { margin-top: 8px; }
.prl .prl-output:empty::before { content: attr(data-empty); font-family: var(--prl-sans); }
.prl .prl-notice {
  position: sticky; bottom: 10px; z-index: 2; justify-self: center; padding: 7px 13px;
  background: var(--prl-text); color: var(--prl-bg); border-radius: 8px; font-size: 12px;
}
@container regex-lab (max-width: 420px) {
  .prl .prl-body { gap: 15px; padding: 14px 12px 22px; }
  .prl .prl-brand h2 { font-size: 15px; }
  .prl .prl-brand, .prl .prl-heading { gap: 6px; }
  .prl .prl-chip { padding: 4px 7px; }
  .prl .prl-chips { gap: 5px; }
  .prl :is(th, td) { padding: 6px 8px; }
}
@container regex-lab (max-width: 325px) {
  .prl .prl-heading > .prl-muted, .prl .prl-logo { display: none; }
}
@container regex-lab (max-width: 360px) {
  .prl .prl-trial .prl-muted { display: block; width: 100%; order: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .prl button, .prl .prl-favorites svg:last-child { transition: none; }
  .prl button:active:not(:disabled) { transform: none; }
}
`;

export function injectRegexStyles(doc) {
  let record = sheets.get(doc);
  if (!record) {
    const style = doc.createElement('style');
    style.id = 'prompt-regex-lab-styles';
    style.textContent = css;
    doc.head.appendChild(style);
    record = { style, count: 0 };
    sheets.set(doc, record);
  }
  record.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--record.count === 0) {
      record.style.remove();
      sheets.delete(doc);
    }
  };
}
