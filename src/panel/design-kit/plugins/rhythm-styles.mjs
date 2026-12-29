const documents = new WeakMap();

const light = `
  color-scheme: light;
  --rbp-bg: #f3f7f5;
  --rbp-surface: #fff;
  --rbp-ink: #142e28;
  --rbp-muted: #637870;
  --rbp-line: #dce7e2;
  --rbp-soft: #f4f7f6;
  --rbp-track: #e5ede9;
  --rbp-accent: #007d5d;
  --rbp-tint: #e7faf2;
  --rbp-outline: #86d9bb;
  --rbp-shadow: 0 3px 6px #173f2f04, 0 1px 2px #173f2f06;
`;

const dark = `
  color-scheme: dark;
  --rbp-bg: #0c1110;
  --rbp-surface: #161e1c;
  --rbp-ink: #eef6f3;
  --rbp-muted: #a1b5ad;
  --rbp-line: #2a3934;
  --rbp-soft: #1d2825;
  --rbp-track: #25332f;
  --rbp-accent: #65e5b8;
  --rbp-tint: #153d33;
  --rbp-outline: #348369;
  --rbp-shadow: 0 3px 8px #0002;
`;

const css = `
.rbp {
  ${light}
  container: rbp / inline-size;
  display: grid;
  justify-items: center;
  align-content: center;
  width: 100%;
  min-height: 100%;
  color: var(--rbp-ink);
  background: var(--rbp-bg);
  font: 14px/1.5 system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) { .rbp { ${dark} } }
:is([data-theme="light"], [data-theme="jade"], [data-theme="emerald"], .light) .rbp { ${light} }
:is([data-theme="dark"], [data-theme="obsidian"], .dark) .rbp { ${dark} }
.rbp, .rbp *, .rbp *::before, .rbp *::after { box-sizing: border-box; }
.rbp [hidden] { display: none !important; }
.rbp :where(button, input, h2, h3, kbd) {
  color: inherit; font: inherit; padding: 0; margin: 0; border: 0; background: none;
}
.rbp :where(button) {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  cursor: pointer; user-select: none; touch-action: manipulation; -webkit-tap-highlight-color: transparent;
}
.rbp :where(button:disabled) { cursor: default; opacity: .55; }
.rbp:focus-visible, .rbp :focus-visible { outline: 3px solid #16bf91; outline-offset: 3px; }
.rbp:focus-visible { outline-offset: -4px; }
.rbp-icon, .rbp-wave {
  display: block; flex: none; width: 1.25em; height: 1.25em; stroke: currentColor;
  stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.8;
}
.rbp-frame { width: min(100%, 1040px); min-width: 0; padding: clamp(16px, 4cqi, 40px); }
.rbp-header, .rbp-brand, .rbp-tabs, .rbp-stage-bar, .rbp-progress, .rbp-steps,
.rbp-card-head, .rbp-heading, .rbp-meters, .rbp-measure, .rbp-speed, .rbp-buttons, .rbp-dots {
  display: flex; align-items: center;
}
.rbp-header, .rbp-card-head, .rbp-stage-bar { justify-content: space-between; }
.rbp-header { gap: 16px; margin-bottom: clamp(18px, 2.6cqi, 28px); }
.rbp-brand { gap: 13px; }
.rbp-logo, .rbp-tap-icon { display: grid; place-items: center; width: 46px; height: 46px; border-radius: 14px; }
.rbp-logo {
  color: white; background: linear-gradient(145deg, #13b98a, #008b69 85%);
  box-shadow: 0 4px 12px #007d5d20, inset 0 1px #ffffff45;
}
.rbp-logo .rbp-icon { width: 29px; height: 29px; stroke-width: 2.1; }
.rbp-title { font-size: 22px; font-weight: 750; line-height: 1.35; letter-spacing: .02em; }
.rbp-subtitle { display: block; font-size: 10px; letter-spacing: .16em; text-transform: uppercase; font-weight: 650; color: var(--rbp-muted); margin-top: 2px; }
.rbp-tabs, .rbp-meters { padding: 4px; background: var(--rbp-track); border-radius: 14px; gap: 3px; }
.rbp-tab, .rbp-meter { color: var(--rbp-muted); font-weight: 600; border-radius: 10px; padding: 0 20px; min-height: 38px; }
.rbp-tab[aria-selected=true], .rbp-meter[aria-pressed=true] {
  background: var(--rbp-surface); color: var(--rbp-accent); box-shadow: 0 1px 4px #112c2318, 0 1px 1px #112c2308;
}
.rbp-tab .rbp-icon { width: 18px; height: 18px; }

/* Both instruments use the same signal surface and waveform. */
.rbp-stage {
  --stage: #092e29; --flare: #125448; --signal: #73f5c6; --soundwave: #30d49d;
  position: relative; isolation: isolate; display: block; width: 100%; height: clamp(318px, 37cqi, 368px);
  overflow: hidden; border-radius: 24px; text-align: center; color: #f6fffb;
  background: radial-gradient(ellipse at 50% 36%, var(--flare), transparent 72%), var(--stage);
  box-shadow: inset 0 0 0 1px #93ffdb1c, 0 10px 24px -14px #04291e55;
}
.rbp-stage::before {
  content: ''; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(circle, #d4ffeb1b .8px, transparent 1px) center / 18px 18px;
  mask-image: linear-gradient(90deg, black, transparent 48%, transparent 52%, black);
}
.rbp-wave {
  position: absolute; left: 0; top: 40%; transform: translateY(-50%); z-index: -1; pointer-events: none;
  color: var(--soundwave); width: 100%; height: 50%; stroke-width: 3.2; opacity: .64;
  mask-image: linear-gradient(to right, #0002, black 18%, transparent 41%, transparent 59%, black 82%, #0002);
}
.rbp-stage-bar { position: absolute; inset: 23px 26px auto; font-size: 13px; font-weight: 550; }
.rbp-status, .rbp-sound {
  display: inline-flex; align-items: center; gap: 8px; padding: 6px 13px; line-height: 18px;
  border-radius: 99px; color: #effff9; background: #ffffff10; box-shadow: inset 0 0 0 1px #ffffff18;
}
.rbp-status::before {
  content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--signal); box-shadow: 0 0 9px var(--signal);
}
.rbp-progress { gap: 12px; color: #e1f4ed; }
.rbp-steps { gap: 5px; }
.rbp-step { width: 22px; height: 5px; background: #ffffff35; border-radius: 5px; }
.rbp-step[data-state=done], .rbp-step[data-state=current] { background: var(--signal); }
.rbp-step[data-state=current] { box-shadow: 0 0 8px #99ffda50; }
.rbp-orb, .rbp-action, .rbp-hint { position: absolute; left: 50%; transform: translateX(-50%); }
.rbp-orb {
  top: 40%; width: clamp(74px, 9cqi, 88px); aspect-ratio: 1; border-radius: 50%;
  transform: translate(-50%, -50%); display: grid; place-items: center; color: var(--stage); background: var(--signal);
  box-shadow: inset 0 2px 1px #ffffff69, 0 0 0 10px #b6ffe418, 0 0 0 11px #b6ffe42e, 0 0 0 22px #b6ffe408, 0 0 0 23px #b6ffe415, 0 0 52px #43ffbb26;
}
.rbp-orb .rbp-icon { width: 49%; height: 49%; stroke-width: 1.9; }
.rbp-pad:is([data-phase=ready], [data-phase=go]) .rbp-orb path { fill: currentColor; stroke-width: 1.3; }
.rbp-action { top: 59%; font-weight: 730; font-size: clamp(26px, 3.5cqi, 32px); line-height: 1.35; letter-spacing: .02em; white-space: nowrap; }
.rbp-hint, .rbp-feedback { font-size: 14px; color: #c4ded6; }
.rbp-hint { top: 74%; display: flex; justify-content: center; align-items: center; gap: 7px; width: 100%; padding: 0 10px; }
.rbp-key { display: inline-flex; font-size: .9em; line-height: 1.6; border: 1px solid #ffffff47; border-bottom-width: 2px; border-radius: 6px; padding: 0 7px; color: #fff; background: #ffffff10; }
.rbp-pad[data-phase=waiting], .rbp-pad[data-phase=early] {
  --stage: #292723; --flare: #504332; --signal: #ffd397; --soundwave: #eda85c;
}
.rbp-pad:is([data-phase=waiting], [data-phase=early]) .rbp-hint { color: #f3dfc8; }
.rbp-pad[data-phase=go] { --stage: #008856; --flare: #02b576; --signal: #fff; --soundwave: #afffe0; }
.rbp-pad[data-phase=go] :is(.rbp-status, .rbp-progress, .rbp-hint, .rbp-key) { background-color: #00543480; color: white; border-radius: 12px; }
.rbp-pad[data-phase=go] .rbp-progress { padding: 5px 10px; }
.rbp-pad[data-phase=go] .rbp-hint { padding: 4px 12px; width: max-content; }

/* Readouts */
.rbp-cards { display: grid; grid-template-columns: 1.6fr 1fr; gap: 18px; margin-top: 20px; }
.rbp-card {
  min-width: 0; padding: clamp(16px, 2.5cqi, 25px); background: var(--rbp-surface);
  border-radius: 20px; border: 1px solid var(--rbp-line); box-shadow: var(--rbp-shadow);
}
.rbp-card-head { min-height: 26px; gap: 8px; margin-bottom: 18px; }
.rbp-heading { gap: 9px; font-size: 16px; line-height: 1.3; font-weight: 680; }
.rbp-heading .rbp-icon { color: var(--rbp-accent); width: 19px; height: 19px; stroke-width: 2; }
.rbp-caption, .rbp-unit, .rbp-reset { font-size: 13px; font-weight: 500; color: var(--rbp-muted); }
.rbp-heading .rbp-unit { font-size: 12px; padding: 1px 6px 2px; background: var(--rbp-soft); border-radius: 5px; }
.rbp-reset { gap: 5px; padding: 4px; border-radius: 5px; }
.rbp-reset .rbp-icon { width: 15px; height: 15px; }
.rbp-trials { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: clamp(5px, 1cqi, 11px); }
.rbp-trial, .rbp-metric { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; height: 80px; }
.rbp-trial { background: var(--rbp-soft); border: 1px solid transparent; border-radius: 12px; }
.rbp-trial-value { font-size: 21px; font-weight: 650; line-height: 1.35; }
.rbp-trial[data-state=next] .rbp-trial-value { color: var(--rbp-muted); opacity: .6; }
.rbp-trial[data-state=current] { background: var(--rbp-tint); border-color: var(--rbp-outline); color: var(--rbp-accent); }
.rbp-trial[data-state=current] .rbp-caption { color: inherit; font-weight: 600; }
.rbp-metrics { display: grid; grid-template-columns: 1fr 1fr; position: relative; }
.rbp-metrics::after { content: ''; position: absolute; inset: 18% 50% 18% auto; width: 1px; background: var(--rbp-line); }
.rbp-measure { gap: 6px; align-items: baseline; line-height: 1.15; }
.rbp-number { font-size: 26px; font-weight: 680; }

/* Tempo and beat feedback */
.rbp-tempo {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  height: auto; min-height: 350px; padding: 68px 14px 22px;
}
.rbp-sound { min-height: 34px; }
.rbp-tempo-value { display: flex; align-items: baseline; line-height: 1; gap: 10px; }
.rbp-bpm { font-size: clamp(62px, 8cqi, 84px); font-weight: 700; letter-spacing: -.045em; }
.rbp-bpm-unit { color: var(--signal); font-size: 17px; font-weight: 700; letter-spacing: .07em; }
.rbp-dots { gap: 24px; margin: 22px 0; height: 19px; }
.rbp-dot { position: relative; height: 14px; width: 14px; border-radius: 50%; background: #ffffff40; }
.rbp-dot:first-child { outline: 1px solid #73f5c693; outline-offset: 4px; }
.rbp-dot[data-active=true] { background: var(--signal); }
.rbp-dot[data-active=true]::after {
  content: ''; position: absolute; inset: 0; background: var(--signal); border-radius: inherit;
  animation: rbp-beat .27s ease-out both;
}
@keyframes rbp-beat { from { transform: scale(1); opacity: .72; } to { transform: scale(2.6); opacity: 0; } }
.rbp-feedback { line-height: 22px; }
.rbp-buttons { gap: 12px; margin-top: 22px; }
.rbp-play, .rbp-follow { min-height: 46px; padding: 0 21px; font-size: 15px; font-weight: 650; border-radius: 13px; }
.rbp-play { background: var(--signal); color: #073527; }
.rbp-follow { background: #ffffff10; border: 1px solid #ffffff36; }
.rbp-follow .rbp-key { font-size: 11px; font-weight: 500; }
.rbp-session {
  display: grid; grid-template-columns: 108px 136px 250px auto; align-items: center;
  margin-top: 20px; gap: 8px; color: #bedcd3; font-size: 12px;
}
.rbp-badge, .rbp-clear { min-height: 34px; border-radius: 10px; }
.rbp-badge { display: flex; align-items: center; justify-content: center; gap: 7px; background: #ffffff0e; }
.rbp-badge > span { font-size: 13px; font-weight: 600; color: #effff9; }
.rbp-badge .rbp-accuracy { color: var(--signal); }
.rbp-clear { padding: 0 8px; gap: 5px; }
.rbp-meters { padding: 3px; border-radius: 10px; }
.rbp-meter { font-size: 13px; border-radius: 7px; padding: 0 clamp(9px, 1.6cqi, 18px); min-height: 30px; }
.rbp-settings .rbp-card-head, .rbp-speed { margin-bottom: 8px; }
.rbp-speed { gap: 14px; min-height: 44px; }
.rbp-presets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.rbp-preset {
  flex-direction: column; gap: 2px; min-height: 54px; background: var(--rbp-soft);
  border: 1px solid transparent; border-radius: 11px; font-size: 13px; font-weight: 650;
}
.rbp-scene { color: var(--rbp-muted); font-size: 12px; font-weight: 400; }
.rbp-preset[aria-pressed=true] { color: var(--rbp-accent); background: var(--rbp-tint); border-color: var(--rbp-outline); }
.rbp-preset[aria-pressed=true] .rbp-scene { color: inherit; }
.rbp-slider {
  flex: 1; min-width: 0; height: 36px; cursor: pointer; appearance: none;
  background: linear-gradient(to right, var(--rbp-accent) var(--rbp-fill), var(--rbp-track) var(--rbp-fill)) center / 100% 6px no-repeat;
  accent-color: var(--rbp-accent);
}
.rbp-slider::-webkit-slider-thumb {
  appearance: none; width: 20px; height: 20px; border-radius: 50%; background: var(--rbp-accent);
  border: 3px solid var(--rbp-surface); box-shadow: 0 0 0 1px var(--rbp-line), 0 1px 5px #0a251f36;
}
.rbp-slider::-moz-range-thumb { width: 16px; height: 16px; background: var(--rbp-accent); border: 3px solid var(--rbp-surface); }
.rbp-tap { flex-direction: column; gap: 8px; }
.rbp-tap-icon { background: var(--rbp-tint); color: var(--rbp-accent); font-size: 20px; border-radius: 50%; }
.rbp-tap:active { background: var(--rbp-tint); }
@media (hover: hover) {
  .rbp-tab:hover, .rbp-reset:enabled:hover, .rbp-meter:hover { color: var(--rbp-accent); }
  .rbp-tap:hover, .rbp-preset:hover { border-color: var(--rbp-outline); }
  .rbp-follow:enabled:hover, .rbp-sound:enabled:hover, .rbp-clear:enabled:hover { background: #ffffff21; }
  .rbp-play:hover { background: #96ffda; }
  .rbp-pad:hover .rbp-orb { outline: 2px solid #ffffff8a; outline-offset: 3px; }
}
@media (prefers-reduced-motion: no-preference) {
  .rbp-orb { transition: transform .13s ease-out; }
  .rbp-pad:active .rbp-orb { transform: translate(-50%, -50%) scale(.94); }
  .rbp-tap:active .rbp-tap-icon { transform: scale(.93); }
}
@media (prefers-reduced-motion: reduce) {
  .rbp-dot[data-active=true]::after { animation: none; opacity: 0; }
  .rbp-dot[data-active=true] { background: #9cdec9; }
  .rbp-pad[data-phase=go] { --stage: #087553; --flare: #149166; }
}
@container rbp (max-width: 740px) {
  .rbp-cards { grid-template-columns: 1fr; gap: 14px; margin-top: 14px; }
  .rbp-tab { padding: 0 13px; }
  .rbp-card-head { margin-bottom: 12px; }
  .rbp-metric { height: 60px; }
  .rbp-trial { height: 72px; }
  .rbp-stage-bar { inset: 18px 18px auto; }
  .rbp-step { width: 15px; }
  .rbp-session { width: min(100%, 420px); grid-template-columns: 1fr 1.2fr auto; }
  .rbp-badge:nth-child(3) { grid-row: 2; grid-column: 1 / -1; }
  .rbp-clear { grid-area: 1 / 3; }
  .rbp-tap { display: grid; grid-template-columns: auto auto; gap: 4px 16px; text-align: left; }
  .rbp-tap-icon { grid-row: span 2; }
}
@container rbp (max-width: 560px) {
  .rbp-header { align-items: stretch; flex-direction: column; }
  .rbp-tab { flex: 1; padding: 0 4px; }
  .rbp-stage { border-radius: 18px; }
  .rbp-card { border-radius: 16px; }
  .rbp-stage-bar, .rbp-trial .rbp-caption { font-size: 12px; }
  .rbp-progress { gap: 8px; }
  .rbp-hint, .rbp-feedback { font-size: 13px; }
  .rbp-wave { width: 130%; left: -15%; stroke-width: 4; }
  .rbp-trial-value { font-size: 18px; }
  .rbp-play, .rbp-follow { padding: 0 14px; font-size: 14px; }
}
@container rbp (max-width: 390px) {
  .rbp-frame { padding: 12px; }
  .rbp-tab { font-size: 13px; }
  .rbp-card { padding: 14px 10px; }
  .rbp-heading { font-size: 15px; gap: 5px; }
  .rbp-steps, .rbp-follow .rbp-key { display: none; }
  .rbp-trial { border-radius: 8px; }
  .rbp-trial-value { font-size: 16px; }
  .rbp-meter { padding: 0 7px; }
  .rbp-presets, .rbp-session, .rbp-badge { gap: 4px; }
  .rbp-preset, .rbp-badge > span { font-size: 12px; }
  .rbp-tempo { padding-inline: 8px; }
  .rbp-clear { padding: 0 4px; }
  .rbp-clear .rbp-icon { display: none; }
  .rbp-buttons { gap: 8px; }
  .rbp-play, .rbp-follow { padding: 0 11px; }
}
`;

export function injectRhythmStyles(doc) {
  let entry = documents.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-reaction-beat-pad', '');
    style.textContent = css;
    doc.head.append(style);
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
