const installed = new WeakMap();

export function acquireSparkStyles(doc) {
  let ref = installed.get(doc);
  if (!ref) {
    const style = doc.createElement('style');
    style.setAttribute('data-workbench-idea-spark', '');
    style.textContent = styles;
    (doc.head ?? doc.documentElement).appendChild(style);
    ref = { style, users: 0 };
    installed.set(doc, ref);
  }
  ref.users++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--ref.users === 0) {
      ref.style.remove();
      installed.delete(doc);
    }
  };
}

const styles = `
.wis {
  --bg: #f7f8fc; --paper: #fff; --wash: #f6f7fb; --line: #e3e5ee; --border: #d9dce8;
  --ink: #202339; --copy: #484d66; --muted: #676d85; --faint: #858ba0;
  --brand: #6147d9; --primary: #6449df; --tint: #f0edff; --active: #5237c1;
  --wild: #6443d3; --opt: #245fc5; --bug: #a85314; --team: #087a70;
  --stop: #ad3045; --stop-bg: #fff0f2;
  --wild-bg: #ebe5ff; --opt-bg: #e4eeff; --bug-bg: #ffecd7; --team-bg: #dcf6f0;
  --card: #f3f0ff; --illustration: #7660e1; --veil: #ffffffba; --chip: #ffffff8a;
  --shadow: 0 2px 5px #24265b05; --lift: 0 3px 8px #492abd24;
  container: wis / inline-size; color-scheme: light; min-width: 0; width: 100%;
  color: var(--ink); background: var(--bg); text-align: left;
  font: 14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing: antialiased; overflow-wrap: anywhere; isolation: isolate;
}
:is([data-theme='obsidian'], [data-dk-theme='obsidian'], .obsidian) .wis, .wis[data-theme='obsidian'] {
  color-scheme: dark;
  --bg: #15161e; --paper: #20222d; --wash: #282b39; --line: #343847; --border: #43475a;
  --ink: #f2f1fc; --copy: #d1d3e5; --muted: #aab0c7; --faint: #939ab8;
  --brand: #b5a5ff; --primary: #6a50de; --tint: #372e56; --active: #d2c8ff;
  --wild: #bfaaff; --opt: #92bfff; --bug: #ffc089; --team: #80e0ce;
  --stop: #ffacb7; --stop-bg: #512b38;
  --wild-bg: #433566; --opt-bg: #243f68; --bug-bg: #553b2c; --team-bg: #184641;
  --card: #29253f; --illustration: #b6a5ff; --veil: #16172680; --chip: #18182945;
  --shadow: 0 2px 5px #0001; --lift: 0 3px 10px #0002;
}
.wis, .wis * { box-sizing: border-box; }
.wis [hidden] { display: none !important; }
.wis :where(h1,h2,p,form) { padding: 0; margin: 0; color: inherit; font: inherit; }
.wis :where(button,select,textarea,input) { margin: 0; font: inherit; color: inherit; letter-spacing: normal; min-width: 0; }
.wis :where(button,select,input,textarea):focus-visible { outline: 3px solid var(--brand); outline-offset: 2px; }
.wis .wis-panel { max-width: 960px; padding: 24px 26px 30px; margin: 0 auto; }
.wis .wis-icon { display: inline-block; flex-shrink: 0; vertical-align: middle; }
.wis .wis-line, .wis .wis-label, .wis .wis-title, .wis .wis-section-title, .wis .wis-chip, .wis .wis-kind {
  display: flex; align-items: center; gap: 8px; min-width: 0;
}
.wis .wis-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none;
  padding: 0 12px; min-height: 34px; background: var(--paper); color: var(--copy); box-shadow: none;
  border: 1px solid var(--border); border-radius: 8px; font-size: 13px; font-weight: 550;
  white-space: nowrap; line-height: 1.35; cursor: pointer; transition: transform .16s ease;
}
.wis .wis-btn:disabled { opacity: .65; cursor: default; }
.wis .wis-btn:not(:disabled):active { transform: scale(.98); }
.wis .wis-flat, .wis .wis-tab, .wis .wis-shuffle, .wis .wis-dismissed { background: transparent; border-color: transparent; padding-inline: 8px; }
.wis .wis-outline { color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, var(--paper)); }
.wis .wis-tinted, .wis .wis-tools [aria-expanded='true'] { color: var(--active); background: var(--tint); border-color: transparent; }
.wis .wis-primary { background: var(--primary); border-color: transparent; color: #fff; box-shadow: var(--lift); }
.wis .wis-header { justify-content: space-between; margin-bottom: 19px; }
.wis .wis-title { gap: 11px; font-size: 23px; font-weight: 720; line-height: 1.35; letter-spacing: -.45px; }
.wis .wis-logo { width: 36px; height: 36px; display: grid; place-items: center; flex: none; border-radius: 11px;
  background: linear-gradient(145deg,#9375ff,#5638d0); color: white; box-shadow: var(--lift); }
.wis .wis-logo path { fill: white; stroke-width: 1.5; }
.wis .wis-roll { min-height: 38px; gap: 8px; padding-inline: 16px; border-radius: 10px; font-size: 14px; font-weight: 600; }
.wis .wis-box, .wis .wis-hero, .wis .wis-auto { border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow); background: var(--paper); }
.wis [data-kind='wild'] { --kind: var(--wild); --soft: var(--wild-bg); }
.wis [data-kind='optimize'] { --kind: var(--opt); --soft: var(--opt-bg); }
.wis [data-kind='bug-hint'] { --kind: var(--bug); --soft: var(--bug-bg); }
.wis [data-kind='collab'] { --kind: var(--team); --soft: var(--team-bg); }
.wis .wis-hero {
  position: relative; isolation: isolate; padding: 22px 26px 19px; border-radius: 17px 17px 0 0;
  background: var(--card); background-image: radial-gradient(ellipse at 97% 15%, var(--soft),transparent 71%);
  border-color: color-mix(in srgb, var(--kind) 19%, var(--paper)); box-shadow: none;
}
.wis .wis-hero::before { content: ''; position: absolute; inset: 0; z-index: -2; border-radius: inherit; pointer-events: none;
  background: radial-gradient(circle,var(--illustration) .8px,transparent 1px) 0 0 / 15px 15px; opacity: .2;
  mask-image: radial-gradient(ellipse 42% 83% at 92% 13%, #000 16%, transparent 100%); }
.wis .wis-orbit { width: 24%; max-width: 214px; position: absolute; top: 4px; right: 3%; z-index: -1; color: var(--illustration); pointer-events: none; }
.wis [data-compact='true'] .wis-orbit { max-width: 118px; right: 5%; }
.wis .wis-meta { flex-wrap: wrap; color: var(--copy); font-size: 12px; column-gap: 15px; row-gap: 5px; }
.wis .wis-label { gap: 5px; }
.wis .wis-kind { background: var(--soft); color: var(--kind); border-radius: 7px; padding: 4px 9px; font-size: 13px; font-weight: 650; gap: 5px; }
.wis .wis-meta .wis-icon { color: var(--kind); }
.wis .wis-origin { color: var(--muted); }
.wis .wis-idea-title { font-size: clamp(20px, 3cqi, 26px); letter-spacing: -.4px; line-height: 1.45; font-weight: 720; margin: 13px 0 6px; }
.wis .wis-hero :is(.wis-meta,.wis-idea-title,.wis-description,.wis-chips) { max-width: 73%; }
.wis .wis-description { color: var(--copy); font-size: 14px; line-height: 1.8; white-space: pre-wrap; }
.wis .wis-chips { flex-wrap: wrap; margin-top: 11px; gap: 7px; }
.wis .wis-chip { background: var(--chip); color: var(--copy); border: 1px solid color-mix(in srgb,var(--kind) 14%, transparent);
  font-size: 12px; line-height: 1.5; gap: 4px; padding: 2px 8px; border-radius: 6px; }
.wis .wis-chip .wis-icon { color: var(--kind); }
.wis .wis-next { display: flex; align-items: baseline; gap: 8px; margin-top: 16px; background: var(--veil); padding: 11px 14px;
  border-radius: 10px; font-size: 13px; color: var(--copy); line-height: 1.75; white-space: pre-wrap; }
.wis .wis-next strong { flex: none; color: var(--kind); }
.wis .wis-next .wis-icon { align-self: flex-start; background: var(--kind); color: var(--paper); border-radius: 50%; margin-top: 3px; padding: 1px; }
.wis .wis-actions { margin-top: 17px; gap: 9px; flex-wrap: wrap; }
.wis .wis-actions :is(.wis-saved,.wis-done) { border-color: color-mix(in srgb, var(--kind) 20%, var(--paper)); }
.wis .wis-saved { color: var(--brand); }
.wis .wis-actions [aria-pressed='true'] { background: var(--brand); color: var(--paper); border-color: transparent; }
.wis .wis-actions .wis-done[aria-pressed='true'] { background: var(--team); }
.wis .wis-actions .wis-dismissed[aria-pressed='true'] { background: var(--muted); }
.wis .wis-shuffle, .wis .wis-save { margin-left: auto; color: var(--brand); }
.wis .wis-auto { min-height: 61px; padding: 11px 26px; gap: 12px; border-top: 0; border-radius: 0 0 16px 16px; font-size: 13px; }
.wis .wis-auto .wis-label { font-weight: 600; gap: 8px; }
.wis .wis-auto .wis-label .wis-icon { color: var(--brand); }
.wis .wis-toggle { width: 34px; height: 20px; min-height: 0; padding: 0; border-radius: 14px; border: none; background: var(--faint); justify-content: flex-start; }
.wis .wis-toggle::before { content: ''; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px #17182a3d;
  transform: translateX(2px); transition: transform .18s ease; }
.wis .wis-toggle[aria-checked='true'] { background: var(--primary); }
.wis .wis-toggle[aria-checked='true']::before { transform: translateX(16px); }
.wis .wis-countdown { color: var(--muted); font-size: 12px; margin-left: auto; font-variant-numeric: tabular-nums; white-space: nowrap; }
.wis .wis-toggle[aria-checked='true'] ~ .wis-countdown::before { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #28b583; vertical-align: 2px; margin-right: 7px; }
.wis .wis-field { height: 35px; border-radius: 8px; padding: 6px 10px; line-height: 1.55; font-size: 13px;
  border: 1px solid var(--border); color: var(--copy); background: var(--paper); width: 100%; max-width: 100%; }
.wis .wis-field::placeholder { color: var(--faint); opacity: 1; }
.wis select.wis-field { width: auto; cursor: pointer; flex: none; padding: 3px 7px; }
.wis textarea.wis-field { height: auto; display: block; resize: vertical; }
.wis .wis-auto select { height: 31px; font-size: 12px; }
.wis .wis-box { padding: 18px 22px; margin-top: 16px; }
.wis .wis-box.wis-console { padding: 10px 15px; margin: 0 0 14px; border-radius: 13px; }
.wis .wis-console-head { gap: 12px; font-size: 13px; }
.wis .wis-fold { padding-inline: 3px; color: var(--ink); font-size: 14px; font-weight: 650; }
.wis .wis-fold .wis-i-station { color: var(--brand); width: 19px; height: 19px; }
.wis .wis-fold .wis-i-down { color: var(--muted); transition: transform .16s ease; }
.wis .wis-fold[aria-expanded='true'] .wis-i-down { transform: rotate(180deg); }
.wis .wis-level, .wis .wis-route { flex: none; border-radius: 6px; padding: 3px 8px; font-size: 12px; white-space: nowrap; }
.wis .wis-level { color: var(--active); background: var(--tint); font-weight: 650; }
.wis .wis-level[data-level='L3'] { color: var(--bug); background: var(--bug-bg); }
.wis .wis-assistant { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--copy); }
.wis .wis-route { color: var(--team); background: var(--team-bg); font-family: ui-monospace, monospace; }
.wis .wis-stop { margin-left: auto; color: var(--stop); background: var(--stop-bg); border-color: transparent; min-height: 32px; }
.wis .wis-stop::before { content: ''; width: 8px; height: 8px; border-radius: 2px; background: currentColor; }
.wis .wis-stop[aria-pressed='true'] { color: var(--stop-bg); background: var(--stop); }
.wis .wis-console-body { margin-top: 10px; padding: 14px 3px 5px; border-top: 1px solid var(--line); display: grid; grid-template-columns: minmax(0,1fr); gap: 10px; }
.wis .wis-settings, .wis .wis-slot { display: grid; gap: 12px; align-items: end; grid-template-columns: 1.25fr 1.4fr .8fr .9fr auto; }
.wis .wis-slot { grid-template-columns: 1.2fr 1fr 1.2fr auto auto; }
.wis .wis-control-field { display: grid; gap: 4px; min-width: 0; color: var(--copy); font-size: 12px; }
.wis .wis-control-field select.wis-field { width: 100%; }
.wis .wis-control-field :is(.wis-toggle,input[type='checkbox']) { margin-block: 7px 8px; justify-self: center; }
.wis .wis-control-field input[type='checkbox'] { width: 20px; height: 20px; accent-color: var(--primary); cursor: pointer; }
.wis .wis-confirm, .wis .wis-red-lines { padding: 9px 12px; border-radius: 9px; font-size: 12px; }
.wis .wis-confirm { background: var(--bug-bg); color: var(--bug); flex-wrap: wrap; justify-content: flex-end; }
.wis .wis-confirm > span { flex: 1 1 240px; }
.wis .wis-red-lines { margin-bottom: 5px; color: var(--copy); background: var(--wash); }
.wis .wis-console-footer { flex-wrap: wrap; margin-top: 3px; }
.wis .wis-console-message { color: var(--active); font-size: 13px; }
.wis .wis-copy { white-space: normal; padding-block: 7px; max-width: 100%; }
.wis .wis-check { padding-block: 15px; }
.wis .wis-check > .wis-line { gap: 14px; flex-wrap: wrap; }
.wis .wis-check .wis-outline, .wis .wis-summary .wis-btn, .wis .wis-tools { margin-left: auto; }
.wis .wis-section-title { font-weight: 680; line-height: 1.5; font-size: 17px; gap: 9px; }
.wis .wis-check .wis-section-title { font-size: 15px; }
.wis .wis-section-title .wis-icon { color: var(--brand); }
.wis .wis-section-title .wis-i-pulse { color: var(--team); }
.wis .wis-subtle, .wis .wis-finding p { color: var(--muted); font-size: 13px; }
.wis .wis-summary, .wis .wis-finding { font-size: 13px; padding: 12px 0; border-top: 1px solid var(--line); justify-content: space-between; }
.wis .wis-summary { margin-top: 14px; color: var(--muted); padding-block: 7px; }
.wis .wis-finding:last-child { padding-bottom: 0; }
.wis .wis-finding p { margin-top: 3px; }
.wis .wis-library { padding-bottom: 6px; }
.wis .wis-library-top { flex-wrap: wrap; }
.wis .wis-progress { margin-top: 12px; flex-wrap: wrap; gap: 6px; font-size: 12px; font-variant-numeric: tabular-nums; }
.wis .wis-stat { padding: 2px 8px; color: var(--copy); background: var(--wash); border-radius: 7px; white-space: nowrap; }
.wis .wis-stat:first-child { color: var(--active); background: var(--tint); }
.wis .wis-stat:last-child { color: var(--team); background: var(--team-bg); font-weight: 600; }
.wis .wis-tools { gap: 4px; }
.wis .wis-filters { margin-top: 13px; gap: 10px; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.wis .wis-tabs { gap: 16px; margin-right: auto; }
.wis .wis-tab { position: relative; height: auto; min-height: 32px; padding: 4px 2px; color: var(--muted); font-weight: 500; background: transparent; border: 0; border-radius: 0; }
.wis .wis-tab[aria-pressed='true'] { font-weight: 650; color: var(--brand); }
.wis .wis-tab[aria-pressed='true']::after { content: ''; position: absolute; height: 3px; border-radius: 3px; background: currentColor; left: 0; right: 0; bottom: -12px; }
.wis .wis-search { position: relative; display: flex; flex: 0 1 218px; min-width: 0; }
.wis .wis-search .wis-icon { position: absolute; left: 10px; top: 9px; color: var(--faint); pointer-events: none; }
.wis .wis-search .wis-field { padding-left: 32px; }
.wis .wis-filters select { width: 112px; }
.wis .wis-record + .wis-record { border-top: 1px solid var(--line); }
.wis .wis-row { display: flex; align-items: center; gap: 14px; text-align: left; white-space: normal; width: 100%; height: auto; min-height: 62px; padding: 14px 4px; background: transparent; border: 0; border-radius: 8px; line-height: 1.5; }
.wis .wis-row-icon { display: grid; place-items: center; flex: none; height: 38px; width: 38px; color: var(--kind); background: var(--soft); border-radius: 10px; }
.wis .wis-row-info { flex: 1; min-width: 0; }
.wis .wis-row-info strong { display: block; font-size: 14px; font-weight: 600; line-height: 1.45; color: var(--ink); }
.wis .wis-row-caption { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; color: var(--muted); font-size: 12px; font-weight: 400; line-height: 1.45; margin-top: 5px; }
.wis .wis-row-caption span + span::before { content: '·'; margin-right: 6px; }
.wis .wis-status { font-size: 12px; font-weight: 500; background: var(--wash); color: var(--muted); border-radius: 6px; padding: 4px 8px; flex: none; }
.wis .wis-status-saved { color: var(--brand); background: var(--tint); }
.wis .wis-status-done { color: var(--team); background: var(--team-bg); }
.wis .wis-status-inbox { color: var(--opt); background: var(--opt-bg); }
.wis .wis-row > .wis-i-down { color: var(--muted); transition: transform .18s ease; }
.wis .wis-row[aria-expanded='true'] > .wis-i-down { transform: rotate(180deg); }
.wis .wis-expanded, .wis .wis-tool-panel { padding: 16px; margin-bottom: 12px; background: var(--wash); border-radius: 10px; }
.wis .wis-expanded .wis-field, .wis .wis-tool-panel, .wis .wis-feedback:not(:empty) { margin-top: 14px; }
.wis .wis-feedback { color: var(--active); font-size: 13px; }
.wis .wis-expanded .wis-actions { margin-top: 12px; }
.wis .wis-tags { color: var(--kind); font-size: 12px; margin-top: 8px; white-space: pre-wrap; }
.wis .wis-tool-panel:not([hidden]), .wis .wis-form { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); }
.wis .wis-tool-actions { justify-content: flex-end; flex-wrap: wrap; }
.wis .wis-file, .wis .wis-tool-actions .wis-field { flex: 1 1 140px; max-width: 100%; font-size: 13px; }
.wis .wis-empty, .wis .wis-more { display: flex; align-items: center; justify-content: center; gap: 6px; padding: 24px 0; color: var(--muted); font-size: 13px; }
.wis .wis-more { width: 100%; padding: 12px; }
.wis .wis-empty .wis-btn { color: var(--brand); }
@media (hover:hover) {
  .wis .wis-btn:not(:disabled,.wis-toggle,.wis-tab,.wis-row,.wis-primary,.wis-stop,[aria-pressed='true']):hover { color: var(--active); background: var(--tint); }
  .wis .wis-stop:hover { border-color: var(--stop); }
  .wis .wis-primary:not(:disabled):hover { background: #563ac9; color: #fff; transform: translateY(-1px); }
  .wis .wis-row:hover .wis-row-info strong, .wis .wis-tab:hover { color: var(--brand); }
}
@container wis (max-width: 730px) {
  .wis .wis-panel { padding: 18px 16px; }
  .wis .wis-console-head { gap: 7px; }
  .wis .wis-settings, .wis .wis-slot { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 9px; }
  .wis .wis-control-field:has(:is(.wis-toggle,input[type='checkbox'])) { display: flex; align-items: center; gap: 8px; }
  .wis .wis-slot .wis-btn { grid-column: 1/-1; }
  .wis .wis-hero { padding: 18px 20px; }
  .wis .wis-auto { padding-inline: 20px; }
  .wis .wis-orbit { top: 18px; right: 1%; }
  .wis .wis-box { padding-inline: 16px; margin-top: 13px; }
  .wis .wis-filters { flex-wrap: wrap; padding-bottom: 0; gap: 8px; }
  .wis .wis-search { flex: 1; }
  .wis .wis-tabs { order: 1; flex: 1 0 100%; gap: 24px; }
  .wis .wis-tab[aria-pressed='true']::after { bottom: -1px; }
  .wis .wis-check > .wis-line { gap: 7px; }
  .wis .wis-metric { flex-basis: 100%; order: 1; }
}
@container wis (max-width: 520px) {
  .wis .wis-panel { padding: 14px 10px; }
  .wis .wis-box.wis-console { padding: 9px 10px; margin-bottom: 12px; }
  .wis .wis-console-head { display: grid; grid-template-columns: auto minmax(0,1fr) auto; gap: 6px; }
  .wis .wis-fold { gap: 4px; font-size: 13px; padding: 0; }
  .wis .wis-assistant { grid-row: 2; grid-column: 1/3; padding-left: 2px; }
  .wis .wis-route { grid-row: 2; grid-column: 3; justify-self: end; }
  .wis .wis-level { justify-self: start; padding-inline: 5px; }
  .wis .wis-stop { padding-inline: 7px; font-size: 12px; gap: 4px; }
  .wis .wis-settings .wis-control-field:last-child { grid-column: 1/-1; }
  .wis .wis-copy { width: 100%; font-size: 12px; padding-inline: 5px; }
  .wis .wis-title { font-size: 18px; gap: 7px; }
  .wis .wis-header { margin-bottom: 14px; }
  .wis .wis-logo { width: 30px; height: 30px; border-radius: 9px; }
  .wis .wis-roll { padding: 0 10px; min-height: 34px; font-size: 13px; gap: 5px; }
  .wis .wis-hero { padding: 16px; }
  .wis .wis-hero :is(.wis-meta,.wis-idea-title,.wis-description,.wis-chips) { max-width: none; }
  .wis .wis-orbit { display: none; }
  .wis .wis-meta { gap: 8px; }
  .wis .wis-meta .wis-label { gap: 3px; }
  .wis .wis-idea-title { font-size: 19px; margin-top: 11px; }
  .wis .wis-description { font-size: 13px; }
  .wis .wis-next { padding: 10px; gap: 5px; display: block; }
  .wis .wis-next strong { margin-inline: 5px 8px; }
  .wis .wis-next .wis-icon { margin-top: -2px; }
  .wis .wis-actions { gap: 5px; margin-top: 13px; }
  .wis .wis-actions .wis-btn, .wis .wis-check .wis-outline { padding-inline: 7px; gap: 4px; font-size: 12px; }
  .wis .wis-auto { padding: 12px 14px; min-height: 54px; gap: 8px; flex-wrap: wrap; }
  .wis .wis-auto .wis-label { gap: 5px; }
  .wis .wis-auto select { padding-inline: 3px; }
  .wis .wis-countdown { font-size: 11px; }
  .wis .wis-box { padding-inline: 12px; }
  .wis .wis-section-title { font-size: 16px; gap: 6px; }
  .wis .wis-check .wis-section-title { font-size: 14px; }
  .wis .wis-tools { margin-left: 0; }
  .wis .wis-tabs { gap: 0; justify-content: space-between; }
  .wis .wis-row { gap: 8px; }
  .wis .wis-row-icon { width: 30px; height: 30px; }
  .wis .wis-row-caption span:nth-child(2) { display: none; }
  .wis .wis-status { padding: 3px 5px; }
  .wis .wis-expanded, .wis .wis-tool-panel { padding: 11px; }
  .wis .wis-filters select { width: 98px; }
  .wis .wis-file, .wis .wis-tool-actions .wis-field { flex-basis: 100%; }
}
@container wis (max-width: 380px) {
  .wis .wis-fold .wis-i-station { display: none; }
  .wis .wis-settings, .wis .wis-slot { grid-template-columns: minmax(0,1fr); }
  .wis .wis-hero { padding: 13px 12px; }
  .wis .wis-title { font-size: 16px; }
  .wis .wis-meta .wis-label .wis-icon, .wis .wis-auto .wis-icon, .wis .wis-toggle[aria-checked='true'] ~ .wis-countdown::before,
  .wis .wis-actions .wis-dismissed .wis-icon, .wis .wis-shuffle .wis-icon { display: none; }
  .wis .wis-actions .wis-btn { padding-inline: 5px; }
  .wis .wis-auto { padding-inline: 9px; column-gap: 5px; }
  .wis .wis-auto .wis-label { font-size: 12px; }
  .wis .wis-check > .wis-line { gap: 5px; }
  .wis .wis-form-head { flex-wrap: wrap; }
  .wis .wis-form-head select { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .wis *, .wis *::before, .wis *::after { transition: none !important; animation: none !important; }
  .wis .wis-btn:active, .wis .wis-btn:hover { transform: none !important; }
}
`;
