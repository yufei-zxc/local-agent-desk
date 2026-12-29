const sheetRefs = new WeakMap();

// Static masks inherit the surrounding foreground color without an icon font.
function mask(path, solid = false) {
  const paint = solid ? 'fill="black" fill-rule="evenodd"' :
    'fill="none" stroke="black" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path ${paint} d="${path}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const icons = {
  tomato: mask('M12 6C4 3 0 9 1.7 15 3.2 21 9 23 12 22.4 16 23 21 20.6 22.4 15 24 8.4 19 3 12 6ZM5 13C4 12.8 4.2 10 6.5 9 8 8.5 8.4 10 7 10.7 5.8 11.4 6.2 13.1 5 13Z', true),
  sound: mask('M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14'),
  muted: mask('M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5'),
  settings: mask('M3 7h3m6 0h9M3 17h9m6 0h3M6 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0'),
  edit: mask('M15 5l4 4M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM13 20h8'),
  reset: mask('M3 5v6h6M3.3 11a9 9 0 1 1 1.5 6'),
  play: mask('M6 4.8Q6 2.2 8.3 3.6L20 10.7Q22 12 20 13.3L8.3 20.4Q6 21.8 6 19.2Z', true),
  pause: mask('M5 4h5v16H5zM14 4h5v16h-5z', true),
  skip: mask('M5 5l10 7-10 7zM19 5v14'),
  history: mask('M3 5v5h5M3.5 10a9 9 0 1 1 1 7M12 7v5l3 2'),
  cup: mask('M3 9h14v5a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zM17 10h2a3 3 0 0 1 0 6h-2M7 3v2m5-2v2'),
};

const css = `
.pf-panel {
  --pf-surface: var(--color-surface, #ffffff);
  --pf-subtle: var(--color-surface-muted, #f5f5f3);
  --pf-raised: #fff;
  --pf-text: var(--color-text-primary, #232522);
  --pf-muted: var(--color-text-secondary, #686c68);
  --pf-border: var(--color-border, #e4e5e1);
  --pf-track: #e9eae6;
  --pf-marker: #ced1cb;
  --pf-focus: #d83e2c;
  --pf-short: #147563;
  --pf-long: #425dbb;
  --pf-accent: var(--pf-focus);
  --pf-on-accent: #fff;
  --pf-fruit: #ef503a;
  --pf-leaf: #31845a;
  color-scheme: light;
  container-type: inline-size;
  width: 100%; height: 100%; min-height: 0; overflow: auto; overscroll-behavior: contain;
  background: var(--pf-surface); color: var(--pf-text);
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  text-align: left; font-variant-numeric: tabular-nums;
}
:is([data-theme="dark"], [data-theme="obsidian"], [data-theme="obsidian-black"], [data-theme="曜石黑"]) .pf-panel {
  --pf-surface: var(--color-surface, #141517);
  --pf-subtle: var(--color-surface-muted, #202225);
  --pf-raised: #34363b;
  --pf-text: var(--color-text-primary, #f4f4f3);
  --pf-muted: var(--color-text-secondary, #a9adb3);
  --pf-border: var(--color-border, #34363b);
  --pf-track: #313338;
  --pf-marker: #505359;
  --pf-focus: #ff806d;
  --pf-short: #68d6bb;
  --pf-long: #9caeff;
  --pf-on-accent: #161719;
  --pf-fruit: #ff715e;
  --pf-leaf: #66c995;
  color-scheme: dark;
}
.pf-panel[data-mode="shortBreak"] { --pf-accent: var(--pf-short); }
.pf-panel[data-mode="longBreak"] { --pf-accent: var(--pf-long); }
.pf-panel, .pf-panel * { box-sizing: border-box; }
.pf-panel [hidden] { display: none !important; }
.pf-panel :is(h2, h3, dl, dt, dd, ol, li, form, input, button) { margin: 0; padding: 0; }
.pf-panel :is(input, button) {
  min-width: 0; border: 0; border-radius: 0; color: inherit; background: transparent;
  font: inherit; letter-spacing: inherit; box-shadow: none;
}
.pf-panel button {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  cursor: pointer; line-height: 1.3; white-space: nowrap; touch-action: manipulation;
}
.pf-panel button:focus-visible, .pf-panel .pf-field input:focus-visible, .pf-task:focus-within {
  outline: 2px solid var(--pf-accent); outline-offset: 2px;
}
.pf-body { max-width: 520px; margin: 0 auto; padding: 18px clamp(14px, 5.6cqi, 28px) 26px; }
.pf-header, .pf-row, .pf-cycle, .pf-task, .pf-record, .pf-empty { display: flex; align-items: center; }
.pf-row { justify-content: space-between; gap: 8px; }
.pf-header { gap: 4px; }
.pf-panel .pf-title { margin: 0 auto 0 5px; font-size: 18px; font-weight: 700; line-height: 1.4; }
.pf-panel .pf-heading { font-size: 15px; font-weight: 650; line-height: 1.5; }
.pf-caption, .pf-cycle, .pf-empty { font-size: 12px; color: var(--pf-muted); }
.pf-icon { position: relative; display: inline-block; width: 19px; height: 19px; flex: none; }
.pf-icon::before, .pf-icon[data-icon="tomato"]::after {
  content: ""; position: absolute; inset: 0; background: currentColor;
  -webkit-mask: var(--pf-glyph) center / contain no-repeat;
  mask: var(--pf-glyph) center / contain no-repeat;
}
${Object.entries(icons).map(([name, url]) => `.pf-icon[data-icon="${name}"] { --pf-glyph: ${url}; }`).join('\n')}
.pf-icon[data-icon="tomato"] { color: var(--pf-fruit); }
.pf-icon[data-icon="tomato"]::after {
  --pf-glyph: ${mask('M11 5Q9 3 11 1L13 1Q12 3 13 5 16 3 20 4L15 6Q17 7 17 9L12 7 8 10 9 7 4 6Q6 3 11 5Z', true)};
  color: var(--pf-leaf);
}
.pf-header > .pf-icon { width: 26px; height: 26px; }
.pf-panel .pf-icon-button { width: 36px; height: 36px; color: var(--pf-muted); border-radius: 10px; }
.pf-panel .pf-icon-button:is(:hover, [aria-expanded="true"]) {
  background: var(--pf-subtle); color: var(--pf-text);
}
.pf-panel .pf-drawer {
  margin-top: 14px; padding: 14px; border: 1px solid var(--pf-border);
  background: var(--pf-subtle); border-radius: 14px;
}
.pf-panel .pf-link { color: var(--pf-accent); font-size: 12px; font-weight: 600; min-height: 28px; }
.pf-fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 12px 0 14px; }
.pf-field { color: var(--pf-muted); font-size: 12px; }
.pf-panel .pf-field input {
  display: block; margin-top: 5px; width: 100%; height: 36px; padding: 0 6px;
  border: 1px solid var(--pf-border); border-radius: 8px; font-size: 15px;
  background: var(--pf-surface); color: var(--pf-text); text-align: center;
}
.pf-panel .pf-save { padding: 7px 16px; background: var(--pf-text); color: var(--pf-surface); border-radius: 8px; }
.pf-modes {
  display: grid; grid-template-columns: repeat(3, 1fr); background: var(--pf-subtle);
  gap: 3px; padding: 4px; margin-top: 19px; border-radius: 12px;
}
.pf-panel .pf-mode { height: 34px; border-radius: 9px; color: var(--pf-muted); font-weight: 550; }
.pf-panel .pf-mode:hover { color: var(--pf-text); }
.pf-panel .pf-mode[aria-pressed="true"] {
  background: var(--pf-raised); color: var(--pf-accent); font-weight: 650;
  box-shadow: 0 1px 4px rgb(0 0 0 / 11%), 0 0 0 1px rgb(0 0 0 / 3%);
}
.pf-clock {
  margin: 24px 0 32px; text-align: center; white-space: nowrap;
  font: 600 76px/1.12 "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  font-size: min(24cqi, 110px); letter-spacing: -.065em; padding-right: .065em;
}
.pf-clock[data-wide="true"] { font-size: min(21cqi, 98px); }
.pf-track { position: relative; background: var(--pf-track); height: 6px; border-radius: 6px; }
.pf-track::before {
  content: ""; position: absolute; left: 0; bottom: 11px; width: 100%; height: 8px;
  background: linear-gradient(to right, var(--pf-marker) 1px, transparent 1px) left bottom / calc((100% - 1px) / 10) 100% repeat-x,
    linear-gradient(to right, var(--pf-border) 1px, transparent 1px) left bottom / calc((100% - 1px) / 50) 45% repeat-x;
}
.pf-fill { height: 100%; border-radius: inherit; background: var(--pf-accent); transform-origin: left; transform: scaleX(0); }
.pf-cycle { gap: 4px; margin-top: 12px; min-height: 20px; }
.pf-cycle .pf-icon { width: 16px; height: 16px; }
.pf-cycle .pf-pending { --pf-fruit: var(--pf-marker); --pf-leaf: var(--pf-marker); }
.pf-count { margin-left: 4px; white-space: nowrap; font-weight: 550; }
.pf-message { text-align: right; margin-left: auto; }
.pf-task {
  gap: 10px; height: 44px; margin: 24px 0 14px; padding: 0 13px; border: 1px solid var(--pf-border);
  border-radius: 11px; color: var(--pf-muted); cursor: text;
}
.pf-task .pf-icon { width: 17px; height: 17px; }
.pf-panel .pf-task input { flex: 1; height: 100%; outline: none; color: var(--pf-text); }
.pf-task input::placeholder { color: var(--pf-muted); opacity: 1; }
.pf-shortcuts { display: flex; flex-wrap: wrap; gap: 6px; margin: -5px 0 14px; }
.pf-panel .pf-chip {
  display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis;
  padding: 5px 10px; border-radius: 999px; font-size: 12px; color: var(--pf-muted);
  background: var(--pf-subtle); border: 1px solid var(--pf-border);
}
.pf-panel .pf-chip:hover { color: var(--pf-accent); border-color: currentColor; }
.pf-actions { display: grid; grid-template-columns: 46px 1fr 46px; gap: 10px; }
.pf-actions .pf-icon-button { width: 46px; height: 46px; border: 1px solid var(--pf-border); color: var(--pf-text); }
.pf-panel .pf-toggle {
  height: 46px; background: var(--pf-accent); color: var(--pf-on-accent);
  border-radius: 11px; font-size: 16px; font-weight: 650;
}
.pf-toggle .pf-icon { width: 18px; height: 18px; }
.pf-panel :is(.pf-toggle, .pf-link, .pf-save):hover { opacity: .88; }
.pf-summary { margin: 26px 0 24px; padding-top: 20px; border-top: 1px solid var(--pf-border); }
.pf-today { flex-wrap: wrap; }
.pf-today .pf-caption { margin-right: auto; }
.pf-today .pf-link:disabled { opacity: .6; cursor: progress; }
.pf-copy-status:not(:empty) { margin-top: 10px; }
.pf-manual { text-align: right; }
.pf-panel .pf-report {
  display: block; width: 100%; margin: 8px 0 4px; padding: 10px; resize: vertical;
  border: 1px solid var(--pf-border); border-radius: 9px; background: var(--pf-surface);
  color: var(--pf-text); font: 13px/1.6 monospace; text-align: left; outline-color: var(--pf-accent);
}
.pf-panel .pf-stats {
  display: grid; grid-template-columns: repeat(3, 1fr); align-items: center;
  background: var(--pf-subtle); border-radius: 14px; margin-top: 12px; padding: 16px 0;
}
.pf-stat { display: flex; flex-direction: column-reverse; align-items: center; gap: 4px; }
.pf-stat + .pf-stat { border-left: 1px solid var(--pf-border); }
.pf-value { font-size: 24px; line-height: 1.2; font-weight: 650; }
.pf-panel .pf-records { list-style: none; margin-top: 5px; }
.pf-empty { min-height: 72px; gap: 8px; justify-content: center; }
.pf-record { min-height: 44px; gap: 10px; font-size: 13px; }
.pf-record + .pf-record { border-top: 1px solid var(--pf-border); }
.pf-record .pf-icon { width: 17px; height: 17px; color: var(--pf-short); }
.pf-record .pf-icon[data-icon="tomato"] { color: var(--pf-fruit); }
.pf-record-name { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.pf-record time { min-width: 40px; text-align: right; white-space: nowrap; }
@container (max-width: 300px) {
  .pf-cycle { flex-wrap: wrap; }
  .pf-message { width: 100%; text-align: left; }
  .pf-actions { gap: 6px; grid-template-columns: 40px 1fr 40px; }
  .pf-actions .pf-icon-button { width: 40px; }
  .pf-panel .pf-toggle { font-size: 14px; gap: 4px; }
  .pf-panel .pf-heading { font-size: 14px; }
  .pf-panel .pf-drawer { padding: 10px; }
  .pf-record { gap: 6px; }
}
@media (prefers-reduced-motion: no-preference) {
  .pf-panel button { transition: transform 120ms ease, opacity 120ms ease; }
  .pf-panel button:active { transform: scale(.97); }
  .pf-fill { transition: transform 240ms linear; }
  .pf-drawer { animation: pf-reveal 150ms ease-out; }
  @keyframes pf-reveal { from { opacity: 0; transform: translateY(-5px); } to { opacity: 1; transform: translateY(0); } }
}
@media (prefers-reduced-motion: reduce) {
  .pf-panel *, .pf-panel *::before, .pf-panel *::after { animation: none !important; transition: none !important; }
}
`;

export function injectPomodoroStyles(doc) {
  let entry = sheetRefs.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-pomodoro-focus', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).appendChild(style);
    entry = { style, count: 0 };
    sheetRefs.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.style.remove();
      sheetRefs.delete(doc);
    }
  };
}
