const sheets = new WeakMap();

const obsidian = `
  color-scheme: dark;
  --gc-bg: #101415; --gc-card: #191e20; --gc-well: #131819;
  --gc-line: #30393b; --gc-border: #3d4849; --gc-text: #eff5f3;
  --gc-dim: #acbbb8; --gc-muted: #94a5a3; --gc-icon: #82928f;
  --gc-accent: #62dfb2; --gc-selected: #16392f; --gc-select-border: #27785c;
  --gc-safe: #79ebbd; --gc-safe-bg: #183e32;
  --gc-caution: #ffd184; --gc-caution-bg: #432f18; --gc-caution-line: #654820;
  --gc-danger: #ffa29e; --gc-danger-bg: #44272a; --gc-danger-line: #71373c;
  --gc-star: #ffc959; --gc-shadow: none; --gc-console: #0b1012;
`;

const jade = `
  color-scheme: light;
  --gc-bg: #f5f8f7; --gc-card: #fff; --gc-well: #f7f9f9;
  --gc-line: #e2e9e7; --gc-border: #d5dfdc; --gc-text: #182b29;
  --gc-dim: #566966; --gc-muted: #677975; --gc-icon: #8d9e9a;
  --gc-accent: #047959; --gc-selected: #e9f9f2; --gc-select-border: #9fdfc5;
  --gc-safe: #087b57; --gc-safe-bg: #dff7eb;
  --gc-caution: #965500; --gc-caution-bg: #fff3da; --gc-caution-line: #f6deac;
  --gc-danger: #b7353e; --gc-danger-bg: #ffebeb; --gc-danger-line: #f4c6ca;
  --gc-star: #d99008; --gc-shadow: 0 2px 5px #19342d05, 0 1px 2px #19342d03;
  --gc-console: #142323;
`;

const css = `
.gcb-app {
  ${jade}
  --gc-mono: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --gc-pad: clamp(18px, 2.2cqi, 30px);
  container: git-builder / inline-size;
  width: 100%; min-width: 0; min-height: 100%; box-sizing: border-box;
  padding: clamp(16px, 2.5vw, 32px);
  color: var(--gc-text); background: var(--gc-bg);
  font: 14px/1.55 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC',
    'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif;
  text-align: left; -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  .gcb-app { ${obsidian} }
}
:is(.light, [data-theme='light'], [data-theme='jade'], [data-theme='emerald'],
    [data-color-scheme='light'], [data-mode='light']) .gcb-app { ${jade} }
:is(.dark, [data-theme='dark'], [data-theme='obsidian'], [data-theme='obsidian-black'],
    [data-color-scheme='dark'], [data-mode='dark']) .gcb-app { ${obsidian} }
.gcb-app *, .gcb-app *::before, .gcb-app *::after { box-sizing: border-box; }
.gcb-app [hidden] { display: none !important; }
.gcb-app :is(h1,h2,h3,p,pre) { margin: 0; padding: 0; color: inherit; }
.gcb-app :is(button,input) {
  font: inherit; line-height: 1.45; color: inherit; margin: 0; padding: 0;
  border: 0; background: transparent; box-shadow: none; border-radius: 0;
}
.gcb-app button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  cursor: pointer; font-weight: 550; white-space: nowrap;
  transition: transform .14s ease, opacity .14s ease;
}
.gcb-app button:active:not(:disabled) { transform: translateY(1px); }
.gcb-app button:disabled { opacity: .5; cursor: not-allowed; }
.gcb-app button:focus-visible { outline: 2px solid var(--gc-accent); outline-offset: -2px; }
.gcb-app svg {
  flex: 0 0 auto; width: 17px; height: 17px; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}
.gcb-app kbd {
  display: inline-grid; place-items: center; min-width: 19px; padding: 1px 5px;
  background: var(--gc-card); border: 1px solid var(--gc-border); border-radius: 5px;
  color: var(--gc-muted); font: 12px/1.4 var(--gc-mono);
}
.gcb-app > * { max-width: 1240px; margin-inline: auto; }
.gcb-header, .gcb-groups, .gcb-dialect, .gcb-intro, .gcb-settings, .gcb-bar,
.gcb-info, .gcb-search-box, .gcb-caption, .gcb-row, .gcb-shortcut, .gcb-notice,
.gcb-app .gcb-subtitle, .gcb-app .gcb-recipe-title {
  display: flex; align-items: center;
}
.gcb-header { gap: 13px; }
.gcb-logo, .gcb-symbol {
  display: grid; place-items: center; flex-shrink: 0;
  width: 44px; height: 44px; border-radius: 13px;
}
.gcb-logo {
  color: white; background: linear-gradient(140deg, #16b884, #047858);
  box-shadow: 0 4px 10px #008e6024, inset 0 1px #ffffff38;
}
.gcb-logo svg { width: 26px; height: 26px; stroke-width: 2; transform: rotate(-12deg); }
.gcb-app .gcb-title { margin-right: auto; font-size: 25px; font-weight: 700; line-height: 1.25; letter-spacing: -.6px; }
.gcb-shell-label { color: var(--gc-dim); font-size: 13px; }
.gcb-dialect {
  background: var(--gc-card); padding: 4px; gap: 3px; border-radius: 11px;
  border: 1px solid var(--gc-border); box-shadow: var(--gc-shadow);
}
.gcb-app .gcb-shell { padding: 7px 14px; border-radius: 7px; color: var(--gc-dim); font-size: 13px; }
.gcb-app .gcb-shell:hover { background: var(--gc-well); color: var(--gc-accent); }
.gcb-app .gcb-shell[aria-pressed='true'] { background: #087e5f; color: white; box-shadow: 0 1px 3px #08382b22; }
.gcb-app .gcb-shell:focus-visible { outline-color: #50d6ab; }
.gcb-app .gcb-export {
  min-width: 126px; padding: 9px 11px; border-radius: 9px; font-size: 13px;
  background: var(--gc-card); color: var(--gc-accent); border: 1px solid var(--gc-select-border);
}
.gcb-app .gcb-export:hover:not(:disabled) { background: var(--gc-selected); }
.gcb-manual { display: block; margin-top: 14px; color: var(--gc-dim); font-size: 13px; }
.gcb-markdown {
  display: block; width: 100%; margin-top: 6px; padding: 10px; border-radius: 8px; resize: vertical;
  border: 1px solid var(--gc-border); background: var(--gc-card); color: var(--gc-text); font: 13px/1.5 var(--gc-mono);
}
.gcb-groups {
  margin-top: 18px; gap: clamp(10px, 2.2cqi, 34px); overflow-x: auto; scrollbar-width: thin;
  border-bottom: 1px solid var(--gc-border);
}
.gcb-app .gcb-group {
  position: relative; flex: 0 0 auto; padding: 14px 4px 15px; color: var(--gc-dim); border-radius: 2px;
}
.gcb-app .gcb-group:hover { color: var(--gc-accent); }
.gcb-app .gcb-group[aria-pressed='true'] { color: var(--gc-accent); font-weight: 650; }
.gcb-group::after {
  position: absolute; bottom: 0; left: 0; right: 0; height: 3px; content: '';
  background: var(--gc-accent); border-radius: 3px 3px 0 0; transform: scaleX(0); transition: transform .16s ease;
}
.gcb-group[aria-pressed='true']::after { transform: scaleX(1); }
.gcb-group:last-child { margin-left: auto; }
.gcb-number {
  padding: 2px 7px; min-width: 22px; border-radius: 6px; background: var(--gc-line);
  text-align: center; font: 600 12px/1.4 var(--gc-mono); color: var(--gc-dim);
}
.gcb-main {
  display: grid; grid-template-columns: clamp(290px, 30%, 355px) minmax(0,1fr);
  align-items: start; gap: clamp(16px, 2cqi, 26px); margin-top: 22px;
}
.gcb-library, .gcb-editor, .gcb-empty {
  border-radius: 16px; border: 1px solid var(--gc-line); background: var(--gc-card);
  box-shadow: var(--gc-shadow);
}
.gcb-library { display: flex; flex-direction: column; max-height: clamp(500px, 100dvh - 205px, 765px); overflow: hidden; }
.gcb-library-head { padding: 19px 18px 14px; border-bottom: 1px solid var(--gc-line); }
.gcb-app .gcb-subtitle { gap: 8px; font-size: 15px; font-weight: 650; line-height: 1.5; }
.gcb-library-head .gcb-number { background: var(--gc-selected); color: var(--gc-accent); }
.gcb-risk-summary { display: flex; gap: 5px; margin-left: auto; font-variant-numeric: tabular-nums; }
.gcb-risk-summary .gcb-badge { font-size: 12px; padding: 2px 6px; }
.gcb-search-box {
  gap: 9px; margin-top: 13px; padding: 0 10px; color: var(--gc-muted); cursor: text;
  background: var(--gc-well); border: 1px solid var(--gc-line); border-radius: 9px;
}
.gcb-app .gcb-search { min-width: 0; flex: 1; height: 38px; font-size: 13px; color: var(--gc-text); outline: 0; }
.gcb-search::placeholder { color: var(--gc-muted); opacity: 1; }
.gcb-list {
  padding: 10px; min-height: 0; overflow: auto; scrollbar-width: thin;
  scrollbar-color: var(--gc-border) transparent; overscroll-behavior: contain;
}
.gcb-row { position: relative; background: var(--gc-card); border-radius: 10px; border: 1px solid transparent; }
.gcb-row + .gcb-row { margin-top: 3px; }
.gcb-row:hover { background: var(--gc-well); }
.gcb-row[data-active='true'] { background: var(--gc-selected); border-color: var(--gc-select-border); }
.gcb-app .gcb-pick {
  display: flex; flex-direction: column; align-items: stretch; min-width: 0; flex: 1;
  text-align: left; gap: 5px; padding: 12px 0 12px 12px; border-radius: 9px;
}
.gcb-caption { gap: 8px; }
.gcb-row-title { overflow: hidden; text-overflow: ellipsis; font-size: 14px; font-weight: 600; }
.gcb-row[data-active='true'] .gcb-row-title, .gcb-row[data-active='true'] .gcb-syntax { color: var(--gc-accent); }
.gcb-syntax { overflow: hidden; text-overflow: ellipsis; font: 12.5px/1.4 var(--gc-mono); color: var(--gc-muted); }
.gcb-app .gcb-star { flex: 0 0 34px; height: 34px; margin: 0 5px 0 2px; border-radius: 8px; color: var(--gc-icon); }
.gcb-star svg { width: 18px; height: 18px; stroke-width: 1.65; transition: transform .16s ease; }
.gcb-app .gcb-star:hover, .gcb-app .gcb-star[aria-pressed='true'] { color: var(--gc-star); }
.gcb-star:hover svg { transform: scale(1.1); }
.gcb-star[aria-pressed='true'] svg { fill: currentColor; }
.gcb-badge {
  display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; border-radius: 6px;
  font-size: 11px; font-weight: 550; line-height: 1.45; padding: 2px 7px; white-space: nowrap;
}
.gcb-badge::before { content: ''; width: 5px; height: 5px; background: currentColor; border-radius: 50%; }
.gcb-badge[data-risk='safe'] { background: var(--gc-safe-bg); color: var(--gc-safe); }
.gcb-badge[data-risk='caution'] { background: var(--gc-caution-bg); color: var(--gc-caution); }
.gcb-badge[data-risk='danger'] { background: var(--gc-danger-bg); color: var(--gc-danger); }
.gcb-app .gcb-empty-note { color: var(--gc-muted); text-align: center; padding: 8px 16px 32px; }
.gcb-empty { display: grid; justify-items: center; align-content: center; gap: 10px; padding: 64px 20px; text-align: center; }
.gcb-empty > svg { width: 30px; height: 30px; color: var(--gc-muted); margin-bottom: 8px; }
.gcb-app .gcb-show-all { padding: 8px 16px; border-radius: 8px; margin-top: 6px; color: var(--gc-accent); background: var(--gc-selected); }
.gcb-detail { min-width: 0; }
.gcb-editor { padding: var(--gc-pad); }
.gcb-intro { gap: 15px; border-bottom: 1px solid var(--gc-line); padding-bottom: 22px; }
.gcb-symbol { background: var(--gc-selected); color: var(--gc-accent); width: 48px; height: 48px; }
.gcb-symbol svg { width: 24px; height: 24px; }
.gcb-editor[data-risk='danger'] .gcb-symbol { background: var(--gc-danger-bg); color: var(--gc-danger); }
.gcb-app .gcb-recipe-title { flex-wrap: wrap; gap: 6px 10px; font-size: 20px; font-weight: 680; line-height: 1.4; outline: 0; }
.gcb-recipe-title .gcb-badge { font-size: 12px; padding: 3px 9px; }
.gcb-app .gcb-summary { color: var(--gc-dim); font-size: 13.5px; margin-top: 5px; }
.gcb-notice {
  align-items: flex-start; gap: 10px; margin-top: 18px; padding: 13px 15px; border-radius: 10px;
  color: var(--gc-caution); background: var(--gc-caution-bg); border: 1px solid var(--gc-caution-line);
  font-size: 13px; line-height: 1.65;
}
.gcb-notice > svg { margin-top: 2px; }
.gcb-editor[data-risk='danger'] .gcb-notice {
  background: var(--gc-danger-bg); border-color: var(--gc-danger-line); color: var(--gc-danger);
}
.gcb-app .gcb-safer {
  padding: 7px 10px; margin-top: 10px; border: 1px solid var(--gc-select-border); border-radius: 7px;
  background: var(--gc-card); color: var(--gc-accent); font-size: 13px; white-space: normal; text-align: left;
}
.gcb-safer:hover { background: var(--gc-selected); }
.gcb-settings { margin: 21px 0 16px; justify-content: space-between; }
.gcb-settings .gcb-subtitle svg { color: var(--gc-accent); width: 19px; height: 19px; }
.gcb-app .gcb-reset { color: var(--gc-muted); font-size: 12.5px; gap: 5px; padding: 4px; border-radius: 5px; }
.gcb-reset:hover { color: var(--gc-accent); }
.gcb-reset svg { width: 15px; height: 15px; }
.gcb-fields { display: grid; gap: 18px; }
.gcb-field { display: grid; gap: 7px; min-width: 0; }
.gcb-field-label { font-size: 13.5px; font-weight: 550; }
.gcb-field-label::after { content: ' *'; color: var(--gc-danger); }
.gcb-app .gcb-input {
  height: 42px; min-width: 0; width: 100%; font: 14px var(--gc-mono); padding: 0 13px;
  background: var(--gc-well); border-radius: 8px; border: 1px solid var(--gc-border); outline: 0;
}
.gcb-app .gcb-input:focus, .gcb-search-box:focus-within {
  background: var(--gc-card); border-color: var(--gc-accent); box-shadow: 0 0 0 3px var(--gc-selected);
}
.gcb-hint { font-size: 12.5px; color: var(--gc-muted); }
.gcb-app .gcb-input[aria-invalid='true'] { border-color: var(--gc-danger); box-shadow: 0 0 0 3px var(--gc-danger-bg); }
.gcb-input[aria-invalid='true'] + .gcb-hint, .gcb-feedback[data-status='error'] { color: var(--gc-danger); }
.gcb-terminal {
  color: #effaf6; background: var(--gc-console); border-radius: 16px; overflow: hidden;
  border: 1px solid #ffffff09; margin-top: 20px; box-shadow: 0 5px 14px #0a322d10;
}
.gcb-bar { gap: 9px; padding: 15px var(--gc-pad); border-bottom: 1px solid #ffffff18; }
.gcb-bar > svg { color: #6be3b7; width: 21px; height: 21px; stroke-width: 2.3; }
.gcb-shell-name { font: 12px/1.45 var(--gc-mono); padding: 3px 8px; color: #bbcecb; background: #ffffff0e; border-radius: 5px; }
.gcb-app .gcb-copy {
  margin-left: auto; background: #56e0b0; color: #09382c; padding: 9px 15px; border-radius: 8px;
  font-weight: 650; font-size: 13.5px;
}
.gcb-copy:hover:not(:disabled) { background: #86edc7; }
.gcb-app .gcb-copy:focus-visible { outline-color: white; outline-offset: 2px; }
.gcb-app .gcb-pre {
  display: flex; align-items: baseline; padding: 26px var(--gc-pad) 32px; gap: 13px;
  white-space: pre-wrap; overflow-wrap: anywhere; font: 15px/1.8 var(--gc-mono);
}
.gcb-pre::before { content: '❯'; color: #6be3b7; user-select: none; }
.gcb-pre[data-invalid='true']::after { content: '请先修正参数'; color: #ffc1bd; font-size: 14px; }
.gcb-command { font: inherit; user-select: text; min-width: 0; }
.gcb-git { color: #6be3b7; font-weight: bold; }
.gcb-flag { color: #a4cafa; }
.gcb-args { color: #ffda94; }
.gcb-info { gap: 7px; padding: 14px 3px; color: var(--gc-muted); font-size: 12.5px; }
.gcb-info > svg, .gcb-feedback[data-status='success'] { color: var(--gc-accent); }
.gcb-shortcut { margin-left: auto; gap: 6px; white-space: nowrap; }
.gcb-checklist {
  --gc-check: var(--gc-accent);
  padding: 15px var(--gc-pad); border: 1px solid var(--gc-line); border-radius: 13px;
  background: var(--gc-card); color: var(--gc-dim); font-size: 13px;
}
.gcb-checklist .gcb-subtitle { flex-wrap: wrap; font-size: 14px; color: var(--gc-text); }
.gcb-checklist svg, .gcb-steps li::marker { color: var(--gc-check); }
.gcb-steps { padding-left: 21px; margin: 7px 0 0; line-height: 1.7; }
.gcb-steps li + li { margin-top: 3px; }
.gcb-reminder { font-size: 12px; font-weight: 550; }
.gcb-checklist[data-risk='caution'] { --gc-check: var(--gc-caution); }
.gcb-checklist[data-risk='danger'] {
  --gc-check: var(--gc-danger);
  border-color: var(--gc-danger-line); background: var(--gc-danger-bg); color: var(--gc-text);
}
.gcb-checklist[data-risk='danger'] .gcb-subtitle { color: var(--gc-danger); }
@container git-builder (max-width: 880px) {
  .gcb-groups { gap: 14px; }
  .gcb-app .gcb-group { gap: 5px; padding-inline: 2px; }
  .gcb-shortcut { display: none; }
  .gcb-intro { align-items: flex-start; }
  .gcb-symbol { width: 39px; height: 39px; }
}
@container git-builder (max-width: 730px) {
  .gcb-main { grid-template-columns: minmax(0,1fr); margin-top: 15px; }
  .gcb-library { max-height: 276px; }
  .gcb-library-head { display: flex; gap: 12px; align-items: center; padding: 12px; }
  .gcb-list { padding: 6px; }
  .gcb-app .gcb-pick { padding-block: 8px; gap: 3px; }
  .gcb-search-box { margin: 0; flex: 1; min-width: 0; }
  .gcb-shell-label, .gcb-search-box kbd, .gcb-risk-summary { display: none; }
  .gcb-groups { margin-top: 10px; }
  .gcb-app .gcb-title { font-size: 21px; }
  .gcb-logo { height: 38px; width: 38px; border-radius: 11px; }
  .gcb-app .gcb-shell { padding-inline: 10px; }
  .gcb-app .gcb-recipe-title { font-size: 18px; }
}
@container git-builder (max-width: 640px) {
  .gcb-header { flex-wrap: wrap; gap: 10px; }
  .gcb-dialect { width: 100%; order: 1; }
  .gcb-app .gcb-shell { flex: 1; padding-inline: 3px; }
  .gcb-app .gcb-export { min-width: 112px; padding: 8px; font-size: 12px; gap: 5px; }
}
@container git-builder (max-width: 490px) {
  .gcb-groups { margin-top: 4px; }
  .gcb-app .gcb-group { font-size: 13px; }
  .gcb-library-head .gcb-subtitle, .gcb-shell-name, .gcb-symbol { display: none; }
  .gcb-library { max-height: 234px; }
  .gcb-intro { padding-bottom: 15px; }
  .gcb-settings { margin: 15px 0 12px; }
  .gcb-bar { padding: 12px 14px; gap: 6px; }
  .gcb-app .gcb-copy { padding: 8px 10px; }
  .gcb-app .gcb-pre { font-size: 14px; padding: 19px 14px 23px; gap: 7px; }
}
@container git-builder (max-width: 330px) {
  .gcb-logo { display: none; }
  .gcb-app .gcb-title { font-size: 18px; }
}
@media (prefers-reduced-motion: reduce) {
  .gcb-app *, .gcb-app *::before, .gcb-app *::after { transition: none !important; animation: none !important; }
}
`;

export function injectGitCmdStyles(doc) {
  let entry = sheets.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-git-cmd-styles', '');
    style.textContent = css;
    doc.head.appendChild(style);
    entry = { style, count: 0 };
    sheets.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.style.remove();
      sheets.delete(doc);
    }
  };
}
