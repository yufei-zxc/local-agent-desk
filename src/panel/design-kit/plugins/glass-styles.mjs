const documents = new WeakMap();

export function injectGlassStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-css-gradient-glass', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).append(style);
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

const css = `
.cgg {
  --cgg-dark: 0;
  --page: #f3f7f6;
  --surface: #fff;
  --inset: #f1f5f4;
  --ink: #192b29;
  --sub: #657773;
  --muted: #81918e;
  --line: #e1e9e6;
  --stroke: #dce5e2;
  --accent: #00896b;
  --soft: #eafaf4;
  --track: #e4ece9;
  --shadow: 0 5px 18px rgba(24,64,53,.035), 0 1px 3px rgba(24,64,53,.025);
  color-scheme: light;
  container: cgg / inline-size;
  position: relative;
  isolation: isolate;
  width: 100%;
  min-height: 100%;
  background: var(--page);
  color: var(--ink);
  font: 14px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
  text-align: left;
}
.cgg[data-scheme=dark], [data-theme=dark] .cgg[data-scheme=auto], .dark .cgg[data-scheme=auto],
.cgg[data-scheme=auto][data-system=dark]:not([data-theme=light] *) {
  --cgg-dark: 1;
  --cgg-moon: none;
  --cgg-sun: block;
  --page: #101817;
  --surface: #192321;
  --inset: #101a18;
  --ink: #edf6f3;
  --sub: #b1c2bd;
  --muted: #96a8a2;
  --line: #2a3834;
  --stroke: #3b4b46;
  --accent: #56e2b9;
  --soft: #153b31;
  --track: #354540;
  --shadow: 0 5px 18px rgba(0,0,0,.09);
  color-scheme: dark;
}
.cgg, .cgg *, .cgg *::before, .cgg *::after { box-sizing: border-box; }
.cgg [hidden] { display: none !important; }
.cgg :is(button, input, select) {
  font: inherit;
  color: inherit;
  border: none;
  background: none;
  margin: 0;
  padding: 0;
  min-width: 0;
  outline: none;
}
.cgg :is(button, input[type=range], select) { cursor: pointer; }
.cgg button:disabled { opacity: .4; cursor: not-allowed; }
.cgg :is(button, select, input[type=range]):focus-visible, .cgg :is(.cgg-number, .cgg-color):focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.cgg .cgg-icon {
  display: block;
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
}
.cgg .cgg-button, .cgg .cgg-select {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: var(--surface);
  border: 1px solid var(--stroke);
  border-radius: 10px;
  height: 42px;
  padding: 0 15px;
  font-weight: 550;
  white-space: nowrap;
  transition: transform .16s ease, opacity .16s ease;
}
.cgg .cgg-button:enabled:hover { border-color: var(--accent); color: var(--accent); }
.cgg .cgg-button:enabled:active { transform: scale(.97); }
.cgg .cgg-workspace {
  max-width: 1264px;
  padding: clamp(24px, 4.5vh, 58px) 32px 32px;
  margin: auto;
}
.cgg .cgg-header { display: flex; align-items: center; gap: 12px; margin: 0 0 28px; }
.cgg .cgg-brand, .cgg .cgg-card-mark { position: relative; width: 48px; height: 48px; flex: none; }
.cgg .cgg-brand::before, .cgg .cgg-brand::after,
.cgg .cgg-card-mark::before, .cgg .cgg-card-mark::after {
  content: ''; position: absolute; width: 75%; height: 75%; border-radius: 28%;
}
.cgg .cgg-brand::before {
  top: 3%; left: 3%; transform: rotate(-12deg);
  background: linear-gradient(140deg, #66efbb, #00ae86 54%, #007961);
  box-shadow: 0 4px 8px #0186632b;
}
.cgg .cgg-brand::after {
  right: 2%; bottom: 2%; transform: rotate(9deg);
  background: linear-gradient(145deg, #b4ffe1a8, #00aa8b98);
  border: 1px solid #d7ffefc9;
  box-shadow: inset 0 0 0 1px #fff3, 0 4px 10px #0b765626;
  -webkit-backdrop-filter: blur(5px); backdrop-filter: blur(5px);
}
.cgg .cgg-title { margin-right: auto; }
.cgg .cgg-title h1 { color: inherit; font: inherit; font-size: 24px; font-weight: 700; line-height: 1.3; letter-spacing: .01em; margin: 0; }
.cgg .cgg-title span { display: block; margin-top: 2px; color: var(--sub); font-size: 13px; letter-spacing: .035em; }
.cgg .cgg-header button { box-shadow: var(--shadow); border-radius: 12px; }
.cgg .cgg-header button[data-action=theme] { width: 42px; padding: 0; }
.cgg .cgg-header .cgg-icon-dice { transform: rotate(-16deg); stroke-width: 2; }
.cgg .cgg-header .cgg-icon-moon { display: var(--cgg-moon, block); }
.cgg .cgg-header .cgg-icon-sun { display: var(--cgg-sun, none); }
.cgg .cgg-layout { display: grid; grid-template-columns: minmax(0, 1fr) clamp(360px, 33cqw, 400px); gap: 24px; }
.cgg .cgg-showcase { display: grid; grid-template-rows: minmax(400px, 1fr) auto; min-width: 0; gap: 22px; }
.cgg .cgg-presets, .cgg .cgg-panel {
  min-width: 0;
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 20px;
  box-shadow: var(--shadow);
  padding: 24px;
}

/* Decorative glass spheres live outside the exported gradient and can be hidden. */
.cgg .cgg-canvas {
  position: relative;
  overflow: hidden;
  border-radius: 20px;
  box-shadow: inset 0 0 0 1px rgba(0,60,50,.045), var(--shadow);
  background: #38d5ae;
  container: cgg-canvas / inline-size;
}
.cgg .cgg-canvas:fullscreen { border-radius: 0; }
.cgg .cgg-stage { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }
.cgg .cgg-tools { position: absolute; inset: 18px 18px auto; display: flex; align-items: center; gap: 8px; }
.cgg .cgg-tools .cgg-button, .cgg .cgg-live {
  display: inline-flex; align-items: center; gap: 8px; color: #132e2a;
  background: rgba(255,255,255,.58); border: 1px solid rgba(255,255,255,.38);
  -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
}
.cgg .cgg-tools .cgg-button { width: 36px; height: 36px; padding: 0; }
.cgg .cgg-tools .cgg-button:hover { background: #fffe; border-color: transparent; color: #007b60; }
.cgg .cgg-live { font-size: 12px; font-weight: 550; border-radius: 30px; padding: 7px 13px; margin-right: auto; }
.cgg .cgg-live::before { content: ''; border-radius: 50%; width: 7px; height: 7px; background: #04af7e; box-shadow: 0 0 0 3px #04af7e1c; }
.cgg .cgg-orb {
  position: absolute;
  border-radius: 50%;
  overflow: hidden;
  aspect-ratio: 1;
  background:
    radial-gradient(ellipse 46% 36% at 28% 14%, #fff9 0%, #fff2 46%, transparent 82%),
    radial-gradient(circle at 40% 40%, transparent 32%, #003b4924 57%, #0924401e 64%, transparent 71%),
    radial-gradient(circle at 65% 76%, #fff5, #ffffff06 42%, #ffffff29 70%, #fff9 91%),
    linear-gradient(135deg, #fff5, #ffffff0a 52%, #00344418);
  box-shadow:
    inset 2px 3px 6px #ffffffa6, inset -3px -4px 6px #cfffff80,
    inset 9px 10px 20px #fff4, inset -10px -14px 28px #0134361a,
    8px 20px 36px #00494226;
}
.cgg .cgg-orb::before {
  content: ''; position: absolute; inset: 4% 4% 5%; border-radius: 50%;
  transform: rotate(-40deg);
  background: radial-gradient(ellipse 33% 12% at 50% 7%, #ffffffba, transparent 93%),
              radial-gradient(ellipse 30% 10% at 46% 97%, #ffffffa3, transparent 96%);
}
.cgg .cgg-orb::after {
  content: ''; position: absolute; inset: 2%; border-radius: 50%;
  background: radial-gradient(ellipse 8% 22% at 94% 57%, #ffffff59, transparent 90%),
              radial-gradient(ellipse 12% 19% at 14% 73%, #c6fff947, transparent);
  box-shadow: inset -2px -2px 2px #fffa;
}
.cgg .cgg-large { width: 36%; left: 6%; bottom: 6%; }
.cgg .cgg-medium { width: 30%; right: 8%; top: 8%; }
.cgg .cgg-small { width: 9.5%; right: 16%; bottom: 12%; }
.cgg .cgg-card {
  position: relative;
  width: min(372px, 74%);
  padding: 28px 30px 30px;
  pointer-events: auto;
  font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.cgg .cgg-card-top, .cgg .cgg-recommendation, .cgg .cgg-badge { display: flex; align-items: center; }
.cgg .cgg-card-top { justify-content: space-between; margin-bottom: 38px; }
.cgg .cgg-card-mark { width: 42px; height: 42px; }
.cgg .cgg-card-mark::before, .cgg .cgg-card-mark::after { border: 1.5px solid #fffd; box-shadow: 0 3px 9px #0035330e; }
.cgg .cgg-card-mark::before { top: 0; left: 0; transform: rotate(-12deg); background: linear-gradient(135deg, #fffe, #ffffff7a); }
.cgg .cgg-card-mark::after { bottom: 0; right: 0; transform: rotate(10deg); background: #fff3; -webkit-backdrop-filter: blur(5px); backdrop-filter: blur(5px); }
.cgg .cgg-badge {
  font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; gap: 6px;
  padding: 6px 11px; border-radius: 30px; background: #ffffff4d; border: 1px solid #ffffff4d;
}
.cgg .cgg-badge[data-light-text=true] { background: #071b2399; }
.cgg .cgg-badge .cgg-icon { width: 15px; height: 15px; stroke-width: 2.5; }
.cgg .cgg-card-title { font-size: 36px; font-weight: 600; letter-spacing: -.045em; line-height: 1.18; }
.cgg .cgg-recommendation { gap: 7px; margin-top: 13px; font-size: 13px; }
.cgg .cgg-recommendation span { opacity: .78; font-weight: 500; }
.cgg .cgg-recommendation i { background: currentColor; width: 12px; height: 12px; border-radius: 50%; margin-left: 5px; }
.cgg .cgg-recommendation strong { font: 550 14px/1.4 'SFMono-Regular', Consolas, monospace; letter-spacing: .02em; }
@container cgg-canvas (max-width: 490px) {
  .cgg .cgg-card { padding: 22px; width: min(340px, 83%); }
  .cgg .cgg-card-title { font-size: clamp(21px, 8cqw, 32px); }
  .cgg .cgg-card-top { margin-bottom: 26px; }
  .cgg .cgg-large { width: 46%; left: -7%; }
  .cgg .cgg-medium { width: 40%; right: 2%; top: 12%; }
  .cgg .cgg-small { width: 13%; right: 6%; bottom: 9%; }
  .cgg .cgg-tools { inset: 13px 13px auto; }
}

/* Preset strip */
.cgg .cgg-heading { display: flex; align-items: center; gap: 9px; font-size: 16px; line-height: 22px; font-weight: 650; margin: 0 0 18px; color: inherit; }
.cgg .cgg-heading .cgg-icon { width: 20px; height: 20px; color: var(--accent); }
.cgg .cgg-swatches { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 14px; }
.cgg .cgg-swatches button {
  display: flex; flex-direction: column; height: auto; gap: 10px;
  border: 0; padding: 0; color: var(--sub); font-size: 13px; font-weight: 500;
}
.cgg .cgg-sample {
  position: relative; width: 100%; height: 54px; border-radius: 10px;
  box-shadow: inset 0 0 0 1px #0027190a;
  transition: transform .16s ease;
}
.cgg .cgg-swatches button:hover .cgg-sample { transform: translateY(-2px); }
.cgg .cgg-swatches [aria-pressed=true] { color: var(--accent); font-weight: 650; }
.cgg .cgg-swatches [aria-pressed=true] .cgg-sample { outline: 2px solid var(--accent); outline-offset: 2px; }
.cgg .cgg-sample .cgg-icon { display: none; }
.cgg [aria-pressed=true] .cgg-sample .cgg-icon {
  display: block; position: absolute; bottom: 6px; right: 6px;
  width: 18px; height: 18px; background: #fff; color: #087b61;
  border-radius: 50%; padding: 2px; stroke-width: 3;
}

/* Controls */
.cgg .cgg-panel { display: flex; flex-direction: column; font-weight: 550; }
.cgg .cgg-tabs, .cgg .cgg-types { display: flex; gap: 10px; }
.cgg .cgg-tabs { padding: 4px; background: var(--inset); border-radius: 12px; margin-bottom: 24px; gap: 4px; }
.cgg .cgg-tabs button, .cgg .cgg-types button { flex: 1; padding: 0; color: var(--sub); }
.cgg .cgg-tabs button { height: 38px; border-radius: 9px; border: 0; background: transparent; }
.cgg .cgg-tabs [aria-selected=true] { background: var(--surface); color: var(--accent); box-shadow: 0 1px 5px #0f37271c; font-weight: 650; }
.cgg .cgg-types { margin: 11px 0 20px; }
.cgg .cgg-types [aria-pressed=true] { border-color: var(--accent); background: var(--soft); color: var(--accent); }
.cgg .cgg-types i { height: 16px; width: 16px; border-radius: 4px; box-shadow: inset 0 0 0 1px #0001; }
.cgg .cgg-types .cgg-type-linear { background: linear-gradient(135deg, currentColor, transparent); }
.cgg .cgg-types .cgg-type-radial { background: radial-gradient(circle, transparent, currentColor 76%); border-radius: 50%; }
.cgg .cgg-types .cgg-type-conic { background: conic-gradient(currentColor, transparent); border-radius: 50%; }
.cgg .cgg-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cgg .cgg-number, .cgg .cgg-color {
  display: flex; align-items: center; gap: 7px;
  border: 1px solid var(--stroke); border-radius: 9px; background: var(--surface);
  padding: 0 12px; height: 42px; min-width: 0;
  font: 500 14px/1 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
}
.cgg .cgg-number { width: 88px; }
.cgg .cgg-control .cgg-number { height: 32px; width: 78px; padding: 0 10px; border-radius: 8px; }
.cgg .cgg-number span { color: var(--sub); font: 400 13px/1 'Segoe UI', sans-serif; }
.cgg .cgg-number input, .cgg .cgg-color input { width: 100%; height: 100%; }
.cgg .cgg-number input { appearance: textfield; text-align: right; }
.cgg .cgg-number input::-webkit-inner-spin-button, .cgg .cgg-number input::-webkit-outer-spin-button { -webkit-appearance: none; }
.cgg .cgg-radial { min-height: 60px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cgg .cgg-radial .cgg-select { flex: 1; }
.cgg .cgg-radial .cgg-number { width: 30%; padding: 0 9px; gap: 2px; }
.cgg .cgg-select { font-weight: 450; padding: 0 10px; }
.cgg input[type=range] {
  display: block;
  width: 100%;
  height: 20px;
  appearance: none;
  -webkit-appearance: none;
  --cgg-ink: var(--accent);
}
.cgg .cgg-control input[type=range] {
  margin-top: 8px;
  background: linear-gradient(to right, var(--accent) var(--cgg-progress), var(--track) var(--cgg-progress)) center / 100% 6px no-repeat;
  clip-path: inset(-10px -8px round 10px);
}
.cgg input[type=range]::-webkit-slider-thumb {
  appearance: none; -webkit-appearance: none;
  box-sizing: border-box; width: 18px; height: 18px;
  border: 3px solid #fff; border-radius: 50%; background: var(--cgg-ink);
  box-shadow: 0 1px 5px #14372f38, 0 0 0 1px #14372f0d;
  cursor: grab; pointer-events: auto;
}
.cgg input[type=range]::-moz-range-thumb {
  box-sizing: border-box; width: 18px; height: 18px;
  border: 3px solid #fff; border-radius: 50%; background: var(--cgg-ink);
  box-shadow: 0 1px 5px #14372f38, 0 0 0 1px #14372f0d;
  cursor: grab; pointer-events: auto;
}
.cgg .cgg-stops-heading { border-top: 1px solid var(--line); padding-top: 18px; margin-top: 20px; gap: 6px; }
.cgg .cgg-stops-heading > span { margin-right: auto; white-space: nowrap; }
.cgg .cgg-stops-heading button { height: 30px; border: 0; background: var(--inset); color: var(--sub); padding: 0 7px; gap: 4px; font-size: 13px; border-radius: 8px; }
.cgg .cgg-stops-heading button[data-action=add-stop] { background: var(--soft); color: var(--accent); padding: 0 10px; }
.cgg .cgg-stops-heading button:hover { opacity: .8; }
.cgg .cgg-stops-heading .cgg-icon { width: 16px; height: 16px; stroke-width: 2; }
.cgg .cgg-rail { position: relative; margin: 20px 10px; border-radius: 8px; height: 14px; box-shadow: inset 0 0 0 1px #0027190a; }
.cgg .cgg-rail input[type=range] { position: absolute; left: -11px; top: -4px; width: calc(100% + 22px); height: 22px; pointer-events: none; }
.cgg .cgg-rail input[data-selected=true] { z-index: 1; }
.cgg .cgg-rail input::-webkit-slider-thumb { width: 22px; height: 22px; box-shadow: 0 1px 5px #14372f4d, 0 0 0 1px #14372f1f; }
.cgg .cgg-rail input::-moz-range-thumb { width: 22px; height: 22px; box-shadow: 0 1px 5px #14372f4d, 0 0 0 1px #14372f1f; }
.cgg .cgg-rail input[data-selected=true]::-webkit-slider-thumb { outline: 2px solid var(--accent); }
.cgg .cgg-rail input[data-selected=true]::-moz-range-thumb { outline: 2px solid var(--accent); }
.cgg .cgg-rows { display: flex; flex-direction: column; gap: 10px; max-height: 206px; overflow-y: auto; margin: -4px; padding: 4px; scrollbar-width: thin; }
.cgg .cgg-stop-row { display: flex; gap: 12px; align-items: center; }
.cgg .cgg-stop-row .cgg-number { width: 94px; padding-inline: 8px; gap: 4px; }
.cgg .cgg-color { padding-left: 8px; gap: 12px; flex: 1; }
.cgg .cgg-chip { position: relative; width: 26px; height: 26px; border-radius: 7px; box-shadow: inset 0 0 0 1px #001d1512; flex: none; }
.cgg .cgg-chip input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.cgg .cgg-stop-row[data-selected=true] .cgg-color { border-color: var(--accent); }
.cgg .cgg-stop-row button { border: 0; width: 30px; height: 36px; padding: 0; flex: none; color: var(--muted); }
.cgg .cgg-stop-row button:enabled:hover { color: #e15a5a; background: #e15a5a12; }
.cgg .cgg-glass-panel { display: grid; gap: 13px; }
.cgg .cgg-glass-panel .cgg-color { flex: 0 1 148px; }
.cgg .cgg-glass-panel .cgg-control input[type=range] { margin-top: 0; }
.cgg .cgg-actions {
  display: grid; grid-template-columns: 1fr 1fr; gap: 12px;
  margin-top: auto; padding-top: 46px; position: relative;
}
.cgg .cgg-actions::before { content: ''; position: absolute; top: 24px; left: 0; right: 0; height: 1px; background: var(--line); }
.cgg .cgg-actions .cgg-button { padding: 0 6px; font-size: 13px; gap: 7px; }
.cgg .cgg-actions .cgg-button:first-child {
  background: #008d6e; border-color: #008d6e;
  box-shadow: 0 3px 7px rgba(0,137,107,.13); color: #fff;
}
.cgg .cgg-actions .cgg-button:first-child:hover { background: #007f63; color: #fff; }
.cgg .cgg-toast {
  position: fixed; z-index: 10; bottom: 26px; left: 50%; transform: translateX(-50%);
  border-radius: 12px; padding: 12px 18px; box-shadow: 0 5px 18px #00211c26;
  color: var(--surface); background: var(--ink); font-weight: 550;
}

@container cgg (max-width: 1120px) {
  .cgg .cgg-workspace { padding: 24px; }
  .cgg .cgg-layout, .cgg .cgg-showcase { gap: 18px; }
  .cgg .cgg-presets, .cgg .cgg-panel { padding: 20px; }
  .cgg .cgg-swatches { gap: 10px; }
  .cgg .cgg-swatches button { font-size: 12px; }
}
@container cgg (max-width: 940px) {
  .cgg .cgg-swatches { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
  .cgg .cgg-sample { height: 42px; }
}
@container cgg (max-width: 825px) {
  .cgg .cgg-layout { grid-template-columns: minmax(0, 1fr); }
  .cgg .cgg-showcase { grid-template-rows: clamp(330px, 65cqw, 430px) auto; }
  .cgg .cgg-workspace { max-width: 720px; padding: 20px; }
  .cgg .cgg-header { margin-bottom: 20px; }
  .cgg .cgg-swatches { grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 10px; }
  .cgg .cgg-sample { height: 48px; }
}
@container cgg (max-width: 580px) {
  .cgg .cgg-header { gap: 8px; }
  .cgg .cgg-title h1 { font-size: 18px; }
  .cgg .cgg-title span { font-size: 11px; }
  .cgg .cgg-brand { width: 36px; height: 36px; }
  .cgg .cgg-header button { padding: 0 10px; gap: 6px; font-size: 13px; height: 36px; }
  .cgg .cgg-header button[data-action=theme] { width: 36px; }
  .cgg .cgg-workspace { padding: 16px 12px; }
  .cgg .cgg-presets, .cgg .cgg-panel { padding: 16px; border-radius: 16px; }
  .cgg .cgg-layout, .cgg .cgg-showcase { gap: 14px; }
  .cgg .cgg-heading { margin-bottom: 13px; }
  .cgg .cgg-swatches { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .cgg .cgg-swatches button { gap: 6px; }
  .cgg .cgg-sample { height: 36px; border-radius: 8px; }
  .cgg .cgg-stop-row { gap: 8px; }
  .cgg .cgg-actions { gap: 8px; }
}
@container cgg (max-width: 370px) {
  .cgg .cgg-brand { display: none; }
  .cgg .cgg-stops-heading > span, .cgg .cgg-actions .cgg-icon { display: none; }
  .cgg .cgg-stop-row .cgg-number { width: 84px; padding-inline: 6px; font-size: 13px; }
}
@media (max-height: 840px) {
  @container cgg (min-width: 826px) {
    .cgg .cgg-workspace { padding-block: 20px; }
    .cgg .cgg-header, .cgg .cgg-tabs { margin-bottom: 20px; }
    .cgg .cgg-panel { padding-block: 20px; }
    .cgg .cgg-stops-heading { padding-top: 14px; margin-top: 16px; }
    .cgg .cgg-rail { margin-block: 16px; }
    .cgg .cgg-rows { gap: 8px; }
    .cgg .cgg-glass-panel { gap: 10px; }
    .cgg .cgg-actions { padding-top: 36px; }
    .cgg .cgg-actions::before { top: 18px; }
  }
}
@media (prefers-reduced-motion: reduce) {
  .cgg .cgg-button, .cgg .cgg-sample { transition: none; }
  .cgg .cgg-button:enabled:active, .cgg .cgg-swatches button:hover .cgg-sample { transform: none; }
}
`;
