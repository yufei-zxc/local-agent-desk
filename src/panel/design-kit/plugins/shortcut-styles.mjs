const sheets = new WeakMap();

const light = `
  color-scheme: light;
  --ksd-bg: #f6f8f8;
  --ksd-panel: #fff;
  --ksd-ink: #182523;
  --ksd-secondary: #50605e;
  --ksd-muted: #6c7978;
  --ksd-border: #dfe6e5;
  --ksd-control: #d7e0de;
  --ksd-accent: #007d5a;
  --ksd-button: #008461;
  --ksd-hover: #006d50;
  --ksd-tint: #e3f6ee;
  --ksd-segment: #e9eeed;
  --ksd-star: #98a5a4;
  --ksd-gold: #d8900b;
  --ksd-shadow: 0 2px 4px #12392c06, 0 1px 2px #12392c04;
  --ksd-banner: linear-gradient(110deg, #e2f8ee, #d3f5e8 53%, #bdeedb);
  --ksd-banner-line: #bee9d9;
  --ksd-banner-ink: #104e3c;
  --ksd-banner-text: #39695b;
  --ksd-key: linear-gradient(#fff, #f4f6f6);
  --ksd-key-ink: #33413f;
  --ksd-key-rim: #cdd6d5;
  --ksd-key-base: #c4cecd;
  --ksd-key-highlight: #fff;
`;

const dark = `
  color-scheme: dark;
  --ksd-bg: #101414;
  --ksd-panel: #1b2121;
  --ksd-ink: #eff6f4;
  --ksd-secondary: #c0cfcb;
  --ksd-muted: #9eaeaa;
  --ksd-border: #303b39;
  --ksd-control: #3d4946;
  --ksd-accent: #68dfb4;
  --ksd-button: #007f5c;
  --ksd-hover: #008762;
  --ksd-tint: #1f4036;
  --ksd-segment: #252f2c;
  --ksd-star: #889995;
  --ksd-gold: #ffbf50;
  --ksd-shadow: 0 2px 4px #0002;
  --ksd-banner: linear-gradient(110deg, #123128, #164235 53%, #165141);
  --ksd-banner-line: #225846;
  --ksd-banner-ink: #d2fbee;
  --ksd-banner-text: #a2d8c6;
  --ksd-key: linear-gradient(#37423f, #2b3532);
  --ksd-key-ink: #ebf4f1;
  --ksd-key-rim: #4b5956;
  --ksd-key-base: #101514;
  --ksd-key-highlight: #ffffff12;
`;

const styles = `
.ksd-shell { ${light} }
@media (prefers-color-scheme: dark) { .ksd-shell { ${dark} } }
:where([data-theme="light"], [data-theme="jade"], [data-color-scheme="light"], .light) .ksd-shell { ${light} }
:where([data-theme="dark"], [data-theme="obsidian"], [data-color-scheme="dark"], .dark) .ksd-shell { ${dark} }
.ksd-shell {
  container: ksd / inline-size;
  min-height: 100%;
  background: var(--ksd-bg);
  color: var(--ksd-ink);
  font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased;
}
.ksd-shell, .ksd-shell * { box-sizing: border-box; }
.ksd-shell [hidden] { display: none !important; }
.ksd-shell :is(h2,h3,p) { margin: 0; padding: 0; line-height: 1.5; color: inherit; }
.ksd-shell svg { flex: none; display: block; }
.ksd-shell button, .ksd-shell input, .ksd-shell textarea {
  color: inherit;
  font: inherit;
  background: none;
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
.ksd-shell button {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  line-height: 1.25;
  white-space: nowrap;
  border-radius: 9px;
  font-weight: 500;
  transition: transform .14s ease, opacity .14s ease;
}
.ksd-shell button:disabled { opacity: .55; cursor: not-allowed; }
.ksd-shell button:active:not(:disabled) { transform: translateY(1px); }
.ksd-shell :focus-visible { outline: 2px solid var(--ksd-accent); outline-offset: 3px; }
.ksd-page { max-width: 1280px; margin: 0 auto; padding: 30px clamp(22px, 4.3cqi, 60px) 48px; }
.ksd-header, .ksd-platforms, .ksd-tools, .ksd-search, .ksd-categories, .ksd-tabs, .ksd-card-bottom,
.ksd-label, .ksd-intro-title, .ksd-quiz, .ksd-controls, .ksd-keys, .ksd-feedback {
  display: flex;
  align-items: center;
}
.ksd-header { gap: 13px; margin-bottom: 24px; }
.ksd-exports { display: flex; gap: 8px; }
.ksd-exports .ksd-button { padding-inline: 13px; gap: 6px; }
.ksd-logo {
  background: linear-gradient(145deg, #0aad7e, #007755);
  border-radius: 12px;
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  color: #fff;
  box-shadow: 0 3px 7px #00865a20, inset 0 1px #ffffff38;
}
.ksd-shell .ksd-title { margin-right: auto; font-size: 25px; font-weight: 700; letter-spacing: .02em; }
.ksd-platforms { border-radius: 11px; padding: 4px; background: var(--ksd-segment); }
.ksd-shell .ksd-platform { height: 34px; border-radius: 8px; padding: 0 15px; color: var(--ksd-secondary); gap: 7px; }
.ksd-platform[aria-pressed="true"] { color: var(--ksd-accent); background: var(--ksd-panel); box-shadow: 0 1px 4px #0c362421; font-weight: 600; }
.ksd-shell .ksd-button, .ksd-shell .ksd-primary {
  height: 42px;
  padding: 0 17px;
  border: 1px solid var(--ksd-control);
  background: var(--ksd-panel);
  box-shadow: var(--ksd-shadow);
}
.ksd-shell .ksd-button:hover:not(:disabled), .ksd-shell .ksd-button[aria-pressed="true"] {
  color: var(--ksd-accent);
  border-color: var(--ksd-accent);
}
.ksd-shell .ksd-button[aria-pressed="true"] { background: var(--ksd-tint); }
.ksd-shell .ksd-primary {
  background: var(--ksd-button);
  color: white;
  height: 38px;
  font-weight: 600;
  border-color: #00634642;
  box-shadow: inset 0 1px #ffffff1c, 0 2px 4px #0045321c;
}
.ksd-shell .ksd-primary:hover:not(:disabled) { background: var(--ksd-hover); }
.ksd-practice {
  overflow: hidden;
  isolation: isolate;
  position: relative;
  background: var(--ksd-banner);
  border: 1px solid var(--ksd-banner-line);
  border-radius: 18px;
  color: var(--ksd-banner-ink);
}
.ksd-intro { padding: 23px 30px 24px; min-height: 160px; }
.ksd-intro::before, .ksd-intro::after {
  position: absolute;
  content: '';
  inset: 0;
  pointer-events: none;
  z-index: -1;
}
.ksd-intro::before {
  background: radial-gradient(circle, var(--ksd-accent) .9px, transparent 1.1px) 50% 50% / 14px 14px;
  opacity: .16;
  mask-image: linear-gradient(90deg, transparent 30%, black 80%);
}
.ksd-intro::after {
  background: repeating-radial-gradient(ellipse 52% 160% at 89% 158%, transparent 0 44px, #fff6 45px, transparent 46px 78px);
  mask-image: linear-gradient(105deg, transparent 37%, #0008 55%, black 100%);
  opacity: .65;
}
.ksd-practice-heading, .ksd-stats, .ksd-badge { display: flex; align-items: center; flex-wrap: wrap; }
.ksd-practice-heading { gap: 6px 14px; }
.ksd-stats { gap: 5px; font-size: 12px; color: var(--ksd-banner-text); font-variant-numeric: tabular-nums; }
.ksd-badge {
  gap: 5px;
  padding: 2px 8px;
  border-radius: 12px;
  border: 1px solid var(--ksd-banner-line);
  background: color-mix(in srgb, var(--ksd-panel) 60%, transparent);
}
.ksd-badge strong { color: var(--ksd-banner-ink); }
.ksd-shell .ksd-intro-title { gap: 10px; font-size: 21px; font-weight: 700; }
.ksd-intro-title svg { color: var(--ksd-accent); stroke-width: 2.25; }
.ksd-shell .ksd-intro-text { margin: 5px 0 17px; color: var(--ksd-banner-text); }
.ksd-intro .ksd-primary { gap: 12px; }

/* Sculpted, independently tilted caps, built from a rim, a face and a cast shadow. */
.ksd-art {
  position: absolute;
  right: 7.2%;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: 18px;
  user-select: none;
  pointer-events: none;
  font-family: 'Segoe UI', sans-serif;
}
.ksd-art > span:not(.ksd-art-plus) {
  --top: linear-gradient(158deg, #fff 24%, #f0f8f6);
  --rim: linear-gradient(105deg, #cbdfd8 0%, #ebf5f0 8%, #c2d9d2 82%, #a5c9bf 96%);
  --shine: #ffffffc9;
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  width: 94px;
  height: 79px;
  padding-bottom: 4px;
  border-radius: 15px;
  color: #375c54;
  font-size: 28px;
  font-weight: 650;
  letter-spacing: -.03em;
  transform: translateY(1px) rotate(-13deg) skewX(5deg);
  text-shadow: 0 1px #fff;
}
.ksd-art > span:not(.ksd-art-plus)::before, .ksd-art > span:not(.ksd-art-plus)::after {
  content: '';
  position: absolute;
  border-radius: inherit;
  z-index: -1;
}
.ksd-art > span:not(.ksd-art-plus)::before {
  inset: 5px -3px -11px -3px;
  background: var(--rim);
  box-shadow: inset 0 -2px 2px #003a2b13, 0 3px 3px #13583a16, 0 12px 15px -5px #004d3442, 0 23px 24px -11px #1473582b;
}
.ksd-art > span:not(.ksd-art-plus)::after {
  inset: -3px 0 4px;
  background: var(--top);
  box-shadow: inset 0 1px 2px 1px var(--shine), inset 1px -2px 3px #0034220f, 0 2px 3px #00342220;
}
.ksd-art > .ksd-cap-shift:not(.ksd-art-plus) {
  --top: linear-gradient(158deg, #32dba2 1%, #0ab884 48%, #00976f);
  --rim: linear-gradient(100deg, #009065, #09ac7e 6%, #00825b 85%, #006a4b 98%);
  --shine: #9dffdb85;
  transform: translateY(-9px) rotate(-8deg) skewX(7deg);
  color: #fff;
  width: 145px;
  height: 83px;
  gap: 8px;
  text-shadow: 0 1px 2px #005c4280;
}
.ksd-cap-shift svg { stroke-width: 2.2; }
.ksd-art > .ksd-cap-p:not(.ksd-art-plus) { width: 81px; transform: translateY(3px) rotate(10deg) skewX(-5deg); font-size: 33px; }
.ksd-art-plus { color: var(--ksd-accent); opacity: .65; font-size: 29px; font-weight: 500; }
.ksd-quiz { gap: 22px; justify-content: space-between; min-height: 160px; padding: 20px 26px; }
.ksd-capture { flex: 1; padding: 12px 16px; border: 1px dashed var(--ksd-accent); border-radius: 12px; cursor: pointer; }
.ksd-capture:focus { outline: 2px solid var(--ksd-accent); outline-offset: 2px; border-color: transparent; }
.ksd-context { color: var(--ksd-accent); font-weight: 600; font-size: 13px; }
.ksd-shell .ksd-task { font-size: 19px; margin: 3px 0; }
.ksd-feedback { gap: 10px; min-height: 34px; color: var(--ksd-banner-text); white-space: pre-wrap; flex-wrap: wrap; }
.ksd-controls { gap: 12px; color: var(--ksd-ink); }
.ksd-controls .ksd-button { height: 38px; }
.ksd-tools { margin: 23px 0 12px; gap: 12px; }
.ksd-search {
  flex: 1;
  gap: 11px;
  padding: 0 16px;
  min-width: 0;
  background: var(--ksd-panel);
  color: var(--ksd-muted);
  border: 1px solid var(--ksd-control);
  border-radius: 10px;
  box-shadow: var(--ksd-shadow);
}
.ksd-search:focus-within { border-color: var(--ksd-accent); box-shadow: 0 0 0 3px var(--ksd-tint); }
.ksd-search input { flex: 1; height: 44px; color: var(--ksd-ink); font-size: 15px; }
.ksd-search input:focus { outline: none; }
.ksd-search input::placeholder { color: var(--ksd-muted); opacity: .9; }
.ksd-tools .ksd-button { height: 46px; }
.ksd-favorite-count { font-size: 12px; font-weight: 700; color: var(--ksd-accent); }
.ksd-categories { gap: 16px; border-bottom: 1px solid var(--ksd-border); margin-bottom: 20px; justify-content: space-between; }
.ksd-tabs { overflow-x: auto; scrollbar-width: thin; gap: clamp(10px, 2.1cqi, 28px); }
.ksd-shell .ksd-tab {
  flex: none;
  position: relative;
  padding: 0 5px;
  height: 51px;
  border-radius: 0;
  color: var(--ksd-secondary);
  outline-offset: -3px;
}
.ksd-tab[aria-pressed="true"], .ksd-tab:hover { color: var(--ksd-accent); }
.ksd-tab[aria-pressed="true"] { font-weight: 650; }
.ksd-tab[aria-pressed="true"]::after { content: ''; position: absolute; bottom: 0; left: 0; right: 0; height: 3px; border-radius: 3px 3px 0 0; background: currentColor; }
.ksd-count { color: var(--ksd-muted); font-size: 13px; flex: none; }
.ksd-label [data-icon="vscode"] { color: #168bdd; }
.ksd-label [data-icon="browser"] { color: #3983db; }
.ksd-label [data-icon="windows"] { color: #8672df; }
.ksd-label [data-icon="git-cli"] { color: #ea6543; }
.ksd-label [data-icon="markdown"] { color: #7785ae; }
.ksd-label [data-icon="vim-basic"] { color: #22a076; }
.ksd-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.ksd-card {
  min-width: 0;
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 20px;
  border: 1px solid var(--ksd-border);
  border-radius: 14px;
  background: var(--ksd-panel);
  box-shadow: var(--ksd-shadow);
  transition: transform .16s ease;
}
.ksd-shell .ksd-card-title { padding-right: 28px; font-size: 17px; font-weight: 650; }
.ksd-shell .ksd-summary { font-size: 13px; color: var(--ksd-muted); margin: 6px 0 23px; }
.ksd-shell .ksd-icon-button { width: 34px; height: 34px; color: var(--ksd-secondary); }
.ksd-card .ksd-icon-button { position: absolute; top: 14px; right: 12px; color: var(--ksd-star); }
.ksd-card .ksd-icon-button svg { width: 20px; height: 20px; }
.ksd-icon-button:hover { background: var(--ksd-segment); }
.ksd-card .ksd-icon-button:is(:hover, [aria-pressed="true"]) { color: var(--ksd-gold); }
.ksd-shell [aria-pressed="true"] [data-icon="star"] { fill: currentColor; }
.ksd-card-bottom { margin-top: auto; gap: 12px; flex-wrap: wrap; justify-content: space-between; }
.ksd-label { gap: 5px; font-size: 12px; font-weight: 500; color: var(--ksd-muted); }
.ksd-keys { flex-wrap: wrap; gap: 7px; padding-bottom: 3px; }
.ksd-plus { color: var(--ksd-star); font-size: 14px; font-weight: 500; }
.ksd-shell kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 31px;
  min-width: 32px;
  white-space: pre;
  padding: 0 9px;
  border: 1px solid var(--ksd-key-rim);
  border-radius: 7px;
  color: var(--ksd-key-ink);
  background: var(--ksd-key);
  box-shadow: inset 0 1px 1px var(--ksd-key-highlight), 0 2px 0 var(--ksd-key-base), 0 3px 3px #0e221c14;
  font: 600 14px/1 'Segoe UI', -apple-system, 'Segoe UI Symbol', sans-serif;
}
.ksd-shell .ksd-literal { font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace; font-size: 13px; }
.ksd-empty { padding: 42px 8px; color: var(--ksd-muted); text-align: center; }
.ksd-empty svg { margin: auto; }
.ksd-shell .ksd-empty p { margin: 10px 0 20px; }
.ksd-toast {
  position: fixed;
  bottom: 28px;
  left: 50%;
  transform: translateX(-50%);
  padding: 12px 20px;
  z-index: 5;
  background: var(--ksd-ink);
  color: var(--ksd-panel);
  border-radius: 10px;
  box-shadow: var(--ksd-shadow);
}
.ksd-manual { display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin: 0 0 20px; }
.ksd-manual .ksd-output { width: 100%; min-height: 130px; border: 1px solid var(--ksd-control); background: var(--ksd-panel); border-radius: 10px; padding: 12px; }
@media (hover: hover) {
  .ksd-card:hover { transform: translateY(-2px); border-color: var(--ksd-control); box-shadow: 0 5px 14px #14392c0d; }
}
@container ksd (max-width: 1090px) {
  .ksd-page { padding-inline: 28px; }
  .ksd-card { padding: 18px; }
  .ksd-art { right: 4%; transform: translateY(-50%) scale(.87); transform-origin: right; }
  .ksd-tabs { gap: 12px; }
}
@container ksd (max-width: 960px) {
  .ksd-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .ksd-art { transform: translateY(-50%) scale(.7); }
  .ksd-quiz { gap: 12px; padding: 18px; }
  .ksd-controls { gap: 7px; }
  .ksd-categories { gap: 10px; }
}
@container ksd (max-width: 880px) {
  .ksd-categories { flex-wrap: wrap; padding: 4px 0 10px; gap: 8px; }
  .ksd-tabs { overflow: visible; flex-wrap: wrap; gap: 4px 8px; }
  .ksd-shell .ksd-tab { height: 34px; gap: 6px; border-radius: 7px; font-size: 13px; padding: 0 7px; }
  .ksd-tab[aria-pressed="true"] { background: var(--ksd-tint); }
  .ksd-tab[aria-pressed="true"]::after { display: none; }
  .ksd-tab svg { width: 16px; height: 16px; }
  .ksd-count { margin-left: 6px; }
}
@container ksd (min-width: 496px) and (max-width: 775px) {
  .ksd-intro .ksd-practice-heading { max-width: 52%; }
}
@container ksd (max-width: 810px) {
  .ksd-header { display: grid; grid-template-columns: auto 1fr auto; }
  .ksd-exports { grid-column: 1 / -1; }
  .ksd-exports .ksd-button { flex: 1; height: 36px; }
}
@container ksd (max-width: 775px) {
  .ksd-page { padding: 20px; }
  .ksd-shell .ksd-title { font-size: 21px; }
  .ksd-header { gap: 10px; margin-bottom: 18px; }
  .ksd-art { transform: translateY(-50%) scale(.56); }
  .ksd-shell .ksd-platform { padding: 0 10px; }
  .ksd-intro { padding: 20px; min-height: 0; }
  .ksd-shell .ksd-intro-text { max-width: 49%; }
  .ksd-quiz { flex-direction: column; align-items: stretch; }
  .ksd-controls { justify-content: flex-end; }
  .ksd-card-bottom { gap: 9px; }
  .ksd-card { padding: 16px; }
  .ksd-keys { gap: 5px; }
  .ksd-shell kbd { padding-inline: 7px; }
  .ksd-grid { gap: 12px; }
}
@container ksd (max-width: 640px) {
  .ksd-header { gap: 12px 10px; }
  .ksd-header .ksd-logo { width: 36px; height: 36px; border-radius: 10px; }
  .ksd-header .ksd-logo svg { width: 23px; }
  .ksd-header .ksd-button { padding: 0 10px; font-size: 13px; height: 36px; }
  .ksd-grid { grid-template-columns: minmax(0, 1fr); }
  .ksd-tools { margin: 16px 0 4px; gap: 8px; }
  .ksd-search { padding: 0 10px; gap: 7px; }
  .ksd-search input { height: 40px; font-size: 14px; }
  .ksd-tools .ksd-button { padding: 0 10px; height: 42px; gap: 6px; }
  .ksd-art { transform: translateY(-50%) scale(.46); }
  .ksd-categories { margin-bottom: 14px; }
  .ksd-count { font-size: 12px; }
  .ksd-shell .ksd-summary { margin-bottom: 18px; }
  .ksd-shell .ksd-card-title { font-size: 16px; }
  .ksd-page { padding: 16px; }
  .ksd-shell .ksd-intro-title { font-size: 19px; }
}
@container ksd (max-width: 495px) {
  .ksd-header { column-gap: 8px; }
  .ksd-shell .ksd-platform { height: 30px; font-size: 13px; padding-inline: 5px; gap: 4px; }
  .ksd-platform svg { width: 16px; }
  .ksd-practice-heading { column-gap: 9px; }
  .ksd-badge { padding-inline: 6px; }
  .ksd-intro { padding: 17px; }
  .ksd-shell .ksd-intro-text { max-width: 100%; font-size: 13px; margin: 4px 0 14px; }
  .ksd-art { top: auto; bottom: 2px; transform: scale(.37); transform-origin: bottom right; right: 6%; height: 144px; }
  .ksd-categories { padding-top: 8px; }
  .ksd-tabs { gap: 3px 5px; }
  .ksd-shell .ksd-title { font-size: 19px; }
  .ksd-shell .ksd-primary { padding: 0 12px; }
  .ksd-shell .ksd-controls .ksd-button { padding: 0 10px; }
  .ksd-favorite-count { display: none; }
}
@container ksd (max-width: 360px) {
  .ksd-page { padding: 12px; }
  .ksd-art { display: none; }
  .ksd-header .ksd-button svg, .ksd-tools .ksd-button svg, .ksd-platform svg { display: none; }
  .ksd-shell .ksd-title { font-size: 17px; }
  .ksd-quiz { padding: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .ksd-shell *, .ksd-shell *::before, .ksd-shell *::after { transition: none !important; animation: none !important; }
  .ksd-shell .ksd-card:hover, .ksd-shell button:active:not(:disabled) { transform: none; }
}
`;

export function injectShortcutStyles(doc) {
  let record = sheets.get(doc);
  if (!record) {
    const style = doc.createElement('style');
    style.setAttribute('data-keyboard-shortcut-deck', '');
    style.textContent = styles;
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
