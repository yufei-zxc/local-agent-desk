const documents = new WeakMap();

const jade = `
  color-scheme: light;
  --panel: #fff;
  --page: #f3f7f5;
  --ink: #172e28;
  --muted: #60746e;
  --border: #dfe9e4;
  --accent: #08745b;
  --fill: #139572;
  --soft: #e5f6ee;
  --selected: #cbecdf;
  --track: #e0ebe6;
  --shadow: 0 3px 10px #173d3005;
`;
const obsidian = `
  color-scheme: dark;
  --panel: #191f1e;
  --page: #101413;
  --ink: #edf7f2;
  --muted: #a1b5ae;
  --border: #2c3935;
  --accent: #79dfba;
  --fill: #54cca1;
  --soft: #1c382e;
  --selected: #2b5a48;
  --track: #36463f;
  --shadow: 0 3px 10px #0001;
`;

const css = `
.fas-app {
  ${jade}
  container: ambient / inline-size;
  width: 100%; min-height: 100%;
  font: 14px/1.5 system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  color: var(--ink); background: var(--page);
}
@media (prefers-color-scheme: dark) { .fas-app { ${obsidian} } }
:is(.light,[data-theme='light'],[data-theme='jade']) .fas-app { ${jade} }
:is(.dark,[data-theme='dark'],[data-theme='obsidian']) .fas-app { ${obsidian} }
.fas-app, .fas-app * { box-sizing: border-box; }
.fas-app :is(button,input,h2,h3) { font: inherit; color: inherit; margin: 0; padding: 0; }
.fas-app button {
  display: inline-flex; align-items: center; justify-content: center; flex: none; gap: 9px;
  border: 0; border-radius: 10px; background: none; cursor: pointer; white-space: nowrap;
  transition: transform .18s ease, opacity .18s ease;
}
.fas-app button:active { transform: scale(.97); }
.fas-app button:disabled { opacity: .65; cursor: wait; }
.fas-app :is(button,input,textarea):focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.fas-app svg { display: block; flex: none; }
.fas-board {
  max-width: 944px; margin: 0 auto; padding: 20px;
  display: flex; flex-direction: column; gap: 14px;
}
.fas-hero {
  --night: #062f2b; --sky: #125654; --mist: #9cd7bc; --sun: #fff9d6;
  --ridge: #509f8e; --hill: #287970; --far: #11534d; --near: #063631; --water: #61b09b;
  --accent: #b1ffdc; --track: #ffffff45; --fill: #adf6d5;
  position: relative; isolation: isolate; border-radius: 20px;
  display: flex; flex-direction: column; align-items: flex-start;
  padding: 26px 32px 28px; overflow: hidden; color: #fff; background: var(--night);
}
.fas-hero[data-scene='reading'] {
  --night: #16373d; --sky: #49747b; --mist: #bdd6d3; --sun: #ebfffb;
  --ridge: #709e9e; --hill: #4a8383; --far: #306061; --near: #173f40; --water: #8eb3b0;
}
.fas-hero[data-scene='nap'] {
  --night: #313e32; --sky: #da996e; --mist: #ffe2a3; --sun: #fffbdb;
  --ridge: #cc936a; --hill: #9c7963; --far: #605e4d; --near: #333d32; --water: #e0ac78;
}
.fas-hero[data-scene='ocean'] {
  --night: #09273a; --sky: #175281; --mist: #92cdde; --sun: #e6faff;
  --ridge: #4685a9; --hill: #2e698d; --far: #144568; --near: #0c3047; --water: #569fc1;
}
.fas-scene {
  position: absolute; inset: 0; z-index: -1; pointer-events: none; overflow: clip;
  background: linear-gradient(180deg, var(--sky), var(--mist) 67%);
}
.fas-scene::after {
  content: ''; position: absolute; inset: 0;
  background: linear-gradient(90deg, var(--night) max(12%, 100% - 590px), transparent max(66%, 100% - 219px));
}
.fas-landscape { position: absolute; right: 0; height: 100%; width: auto; }
.fas-rain, .fas-hero[data-scene='nap'] .fas-stars, .fas-hero[data-scene='reading'] .fas-stars { display: none; }
.fas-hero[data-scene='reading'] .fas-rain { display: block; }
.fas-eyebrow, .fas-controls, .fas-wave { display: flex; align-items: center; }
.fas-eyebrow { font-size: 13px; font-weight: 600; letter-spacing: 1px; color: #cbf8e8; }
.fas-wave { gap: 3px; margin-right: 9px; height: 21px; }
.fas-bar { width: 3px; height: 9px; background: #92efc7; border-radius: 4px; }
.fas-bar:nth-child(2) { height: 16px; animation-delay: -.48s; }
.fas-bar:nth-child(3) { height: 21px; animation-delay: -.36s; }
.fas-bar:nth-child(4) { height: 14px; animation-delay: -.24s; }
.fas-bar:nth-child(5) { height: 7px; animation-delay: -.12s; }
.fas-breath { transform-box: fill-box; transform-origin: center; opacity: .12; }
@media (prefers-reduced-motion: no-preference) {
  .fas-hero[data-playing='true'] .fas-breath { animation: fas-breathe 6s ease-in-out infinite; }
  .fas-hero[data-playing='true'] .fas-bar { animation-name: fas-wave; animation-duration: 2.4s; animation-iteration-count: infinite; }
}
@keyframes fas-breathe { 50% { transform: scale(1.42); opacity: .24; } }
@keyframes fas-wave { 50% { transform: scaleY(.58); opacity: .75; } }
.fas-status { margin-left: 13px; padding-left: 13px; border-left: 1px solid #fff5; font-weight: 400; letter-spacing: .5px; line-height: 1; }
.fas-app .fas-title {
  margin: 10px 0 22px; font-size: 32px; line-height: 1.35; letter-spacing: .05em; font-weight: 650;
  max-width: 70%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.fas-controls { width: min(100%, 382px); gap: 12px; }
.fas-app .fas-play { color: #09382d; background: #a0f3ce; border-radius: 30px; height: 44px; padding: 0 22px; font-weight: 650; }
.fas-app .fas-play:hover { background: #baffe0; }
.fas-play svg { width: 17px; height: 17px; }
.fas-app .fas-mute { width: 36px; height: 36px; margin-left: 5px; border-radius: 50%; }
.fas-app .fas-mute:hover { background: #ffffff20; }
.fas-controls button[aria-pressed='true'] svg:first-of-type,
.fas-controls button[aria-pressed='false'] svg:last-of-type { display: none; }
.fas-controls .fas-value { color: #fff; min-width: 40px; font-weight: 500; }
.fas-presets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.fas-app .fas-preset, .fas-mixer, .fas-timer {
  border: 1px solid var(--border); background: var(--panel); border-radius: 16px; box-shadow: var(--shadow);
}
.fas-app .fas-preset { height: 58px; border-radius: 13px; font-size: 15px; font-weight: 550; }
.fas-preset svg, .fas-subtitle svg, .fas-timer-info svg { color: var(--accent); }
.fas-app .fas-preset:hover { border-color: var(--fill); transform: translateY(-1px); }
.fas-app .fas-preset[aria-pressed='true'] {
  background: var(--soft); color: var(--accent); border-color: var(--fill); box-shadow: inset 0 0 0 1px var(--selected);
}
.fas-mixer { padding: 14px 24px 12px; }
.fas-heading, .fas-timer { display: flex; align-items: center; justify-content: space-between; }
.fas-heading { padding-bottom: 10px; border-bottom: 1px solid var(--border); margin-bottom: 4px; }
.fas-app .fas-subtitle { display: flex; align-items: center; gap: 10px; font-size: 17px; font-weight: 650; }
.fas-app .fas-reset { font-size: 13px; gap: 6px; height: 32px; color: var(--muted); }
.fas-app .fas-reset:hover { color: var(--accent); }
.fas-reset svg { width: 16px; height: 16px; }
.fas-track { display: grid; grid-template-columns: 38px 150px 1fr 48px; align-items: center; min-height: 58px; gap: 14px; }
.fas-track-icon { display: grid; place-items: center; height: 38px; border-radius: 12px; background: var(--soft); color: var(--accent); }
.fas-track-info, .fas-timer-text { display: flex; flex-direction: column; gap: 1px; }
.fas-track-name { font-size: 15px; font-weight: 600; }
.fas-description { font-size: 12px; color: var(--muted); }
.fas-value { color: var(--ink); text-align: right; font-size: 14px; font-weight: 550; }
.fas-app .fas-range {
  --line: linear-gradient(to right, var(--fill) var(--progress), var(--track) var(--progress));
  appearance: none; cursor: pointer; height: 32px; width: 100%; min-width: 0;
  background: none; border: none; border-radius: 8px; accent-color: var(--fill);
}
.fas-range::-webkit-slider-runnable-track { height: 6px; border-radius: 6px; background: var(--line); }
.fas-range::-moz-range-track { height: 6px; border-radius: 6px; background: var(--line); }
.fas-range::-webkit-slider-thumb {
  appearance: none; width: 16px; height: 16px; margin-top: -5px; background: white;
  border-radius: 50%; border: 3px solid var(--fill); box-shadow: 0 1px 5px #07392e29; transition: transform .15s ease;
}
.fas-range::-moz-range-thumb {
  width: 10px; height: 10px; background: white; border-radius: 50%;
  border: 3px solid var(--fill); box-shadow: 0 1px 5px #07392e29; transition: transform .15s ease;
}
.fas-range:hover::-webkit-slider-thumb { transform: scale(1.13); }
.fas-range:hover::-moz-range-thumb { transform: scale(1.13); }
.fas-library { border-top: 1px solid var(--border); margin-top: 8px; padding-top: 12px; }
.fas-library [hidden] { display: none; }
.fas-toolbar, .fas-editor, .fas-recipe { display: flex; align-items: center; gap: 8px; }
.fas-toolbar { flex-wrap: wrap; }
.fas-toolbar .fas-subtitle { margin-right: auto; font-size: 15px; }
.fas-toolbar svg { width: 19px; }
.fas-count, .fas-notice { color: var(--muted); font-size: 13px; font-weight: 500; }
.fas-notice:not(:empty) { margin-top: 10px; }
.fas-library button { height: 34px; padding-inline: 10px; font-size: 13px; font-weight: 550; }
.fas-library button:disabled { cursor: not-allowed; }
.fas-library .fas-secondary, .fas-library .fas-tool { color: var(--muted); }
.fas-library :is(.fas-primary,button:hover,.fas-apply[aria-pressed='true']) { background: var(--soft); color: var(--accent); }
.fas-library .fas-primary:hover { background: var(--selected); }
.fas-editor, .fas-exchange, .fas-scene-list { margin-top: 12px; }
.fas-library :is(.fas-name,.fas-json) {
  color: var(--ink); background: var(--page); border: 1px solid var(--border); border-radius: 10px;
  width: 100%; min-width: 0; font: inherit; padding: 8px 10px;
}
.fas-library .fas-json { display: block; resize: vertical; margin-bottom: 8px; font-size: 13px; overflow-wrap: anywhere; }
.fas-exchange .fas-primary { margin-left: auto; }
.fas-scene-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.fas-recipe { padding: 3px; border-radius: 12px; gap: 2px; border: 1px solid var(--border); }
.fas-library .fas-apply { display: block; flex: 1; text-align: left; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.fas-library .fas-tool { width: 32px; padding: 0; }
.fas-tool svg { width: 16px; }
.fas-timer { padding: 17px 24px; gap: 12px; }
.fas-timer-info { display: flex; align-items: center; gap: 12px; }
.fas-countdown { color: var(--accent); font-size: 15px; }
.fas-options { display: grid; grid-template-columns: repeat(4,1fr); padding: 4px; border-radius: 12px; background: var(--page); }
.fas-app .fas-option { min-height: 34px; padding: 0 15px; color: var(--muted); font-size: 13px; font-weight: 550; border-radius: 9px; }
.fas-app .fas-option:hover { color: var(--accent); }
.fas-app .fas-option[aria-pressed='true'] { color: var(--accent); background: var(--panel); box-shadow: 0 1px 5px #0d392518; }
@container ambient (max-width: 670px) {
  .fas-board { padding: 12px; gap: 12px; }
  .fas-hero { padding: 22px; }
  .fas-scene::after { background: linear-gradient(90deg, var(--night), transparent 78%), linear-gradient(0deg, var(--night), transparent 56%); }
  .fas-landscape { right: -48px; }
  .fas-presets { gap: 8px; }
  .fas-app .fas-preset { font-size: 14px; gap: 6px; }
  .fas-track { grid-template-columns: 38px 102px 1fr 42px; gap: 10px; }
  .fas-mixer, .fas-timer { padding-inline: 16px; }
  .fas-scene-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .fas-timer { flex-direction: column; align-items: stretch; padding-block: 14px; }
  .fas-timer-text { flex: 1; flex-direction: row; align-items: center; justify-content: space-between; }
  .fas-app .fas-option { padding: 0 5px; }
}
@container ambient (max-width: 500px) {
  .fas-board { padding: 10px; gap: 10px; }
  .fas-hero { padding: 18px; }
  .fas-landscape { right: -72px; }
  .fas-app .fas-title { font-size: 26px; margin-bottom: 24px; }
  .fas-controls { gap: 6px; }
  .fas-app .fas-play { height: 40px; gap: 6px; padding: 0 14px; }
  .fas-app .fas-mute { margin: 0; }
  .fas-app .fas-preset { height: 70px; flex-direction: column; font-size: 13px; gap: 4px; }
  .fas-track { grid-template-columns: 32px 48px 1fr 39px; gap: 8px; min-height: 50px; }
  .fas-track-icon { height: 32px; border-radius: 10px; }
  .fas-track-icon svg { width: 20px; }
  .fas-track-name { font-size: 14px; }
  .fas-track-info .fas-description { display: none; }
  .fas-scene-list { grid-template-columns: minmax(0, 1fr); }
  .fas-library button:not(.fas-tool) { padding-inline: 7px; }
  .fas-toolbar, .fas-editor { gap: 4px; }
  .fas-toolbar .fas-subtitle svg { display: none; }
  .fas-value { font-size: 13px; }
  .fas-timer-info { gap: 8px; }
  .fas-app .fas-subtitle { font-size: 16px; gap: 7px; }
}
@container ambient (max-width: 335px) {
  .fas-presets { grid-template-columns: repeat(2,1fr); }
  .fas-app .fas-preset { height: 44px; flex-direction: row; }
  .fas-timer-text .fas-description, .fas-controls .fas-value { display: none; }
  .fas-app .fas-option { padding: 0; font-size: 12px; }
  .fas-toolbar .fas-subtitle { width: 100%; }
  .fas-mixer, .fas-timer, .fas-hero { padding-inline: 11px; }
}
@media (prefers-reduced-motion: reduce) {
  .fas-app *, .fas-app button, .fas-hero[data-playing='true'] .fas-bar { animation: none; transition: none; }
  .fas-app button:is(:hover,:active), .fas-app .fas-preset:hover { transform: none; }
  .fas-app .fas-range::-webkit-slider-thumb { transition: none; transform: none; }
  .fas-app .fas-range::-moz-range-thumb { transition: none; transform: none; }
}
`;

export function injectAmbientStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-focus-ambient-sound', '');
    style.textContent = css;
    doc.head.appendChild(style);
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
