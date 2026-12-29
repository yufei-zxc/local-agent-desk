const references = new WeakMap();

export function injectSrsStyles(doc) {
  let entry = references.get(doc);
  if (!entry) {
    const style = doc.createElement('style');
    style.setAttribute('data-md-flashcard-srs', '');
    style.textContent = css;
    (doc.head ?? doc.documentElement).append(style);
    entry = { style, count: 0 };
    references.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.style.remove();
      references.delete(doc);
    }
  };
}

const css = `
.md-srs {
  --surface: #fff; --canvas: #f5f8f8; --ink: #172d2c; --muted: #677a7a;
  --soft: #eff3f3; --line: #e1e9e8; --outline: #d5e1df; --selected: #e1f6ee;
  --accent: #078968; --jade: #058163; --strong: #037358; --wave: #69cdb1;
  --sky: #e9f8f3; --ridge1: #c5eade; --ridge2: #a2ddcc; --ridge3: #76c7b2;
  --ridge4: #3caa90; --ridge5: #178873; --red: #c24848; --orange: #b56a16;
  --blue: #387adc; --purple: #8059ce; --gold: #df9421; --hot: #f69539;
  --shadow: 0 3px 10px #133d3506, 0 1px 2px #133d3505;
  --code: ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace;
  container: srs / inline-size;
  position: relative; isolation: isolate; width: 100%; min-width: 0;
  background: var(--canvas); color: var(--ink); color-scheme: light;
  font: 14px/1.55 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC',
    'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif;
  font-variant-numeric: tabular-nums; text-align: left; overflow-wrap: anywhere;
}
.md-srs[data-mode=dark] {
  color-scheme: dark;
  --surface: #191f22; --canvas: #101416; --ink: #edf6f3; --muted: #a4b6b5;
  --soft: #242e31; --line: #2c383a; --outline: #38494a; --selected: #173e35;
  --accent: #0c906d; --jade: #52dcb3; --strong: #74ebc8; --wave: #289578;
  --sky: #16302e; --ridge1: #234c44; --ridge2: #2d6559; --ridge3: #318771;
  --ridge4: #18604e; --ridge5: #124537; --red: #ff8989; --orange: #f8b86c;
  --blue: #87b4fc; --purple: #ba9afa; --gold: #ffbc57; --hot: #ffb157;
  --shadow: 0 4px 14px #0002;
}
.md-srs, .md-srs *, .md-srs *::before, .md-srs *::after { box-sizing: border-box; }
.md-srs :is(h1,h2,p,pre) { margin: 0; color: inherit; }
.md-srs :is(button,input,textarea,select) { font: inherit; color: inherit; min-width: 0; margin: 0; }
.md-srs button { border: 0; background: none; padding: 0; cursor: pointer; text-transform: none; }
.md-srs button:disabled { opacity: .46; cursor: default; }
.md-srs :focus-visible { outline: 3px solid var(--jade); outline-offset: 3px; }
.md-srs .srs-icon { display: block; flex: none; width: 19px; height: 19px; }
.md-srs .srs-btn, .srs-controls, .srs-head, .srs-title, .srs-brand, .srs-streak-caption,
.srs-storage, .srs-metric, .srs-toolbar, .srs-tabs, .srs-tools, .srs-counter, .srs-face-head,
.srs-side-label, .srs-tags, .srs-review-actions, .srs-rate-title, .srs-row, .srs-dialog-head,
.srs-footer, .srs-shortcut { display: flex; align-items: center; gap: 8px; min-width: 0; }
.md-srs .srs-btn {
  justify-content: center; border-radius: 10px; font-weight: 550;
  line-height: 1.4; min-height: 38px; padding: 8px 14px; transition: transform .16s, opacity .16s;
}
.md-srs .srs-btn:hover:enabled { background: var(--soft); color: var(--ink); }
.md-srs .srs-btn:active:enabled { transform: scale(.975); }
.md-srs .srs-tool { flex: none; padding: 0; width: 36px; min-height: 36px; color: var(--muted); }
.md-srs .srs-primary, .md-srs .srs-danger {
  background: var(--accent); color: white; box-shadow: 0 2px 4px #06483612;
  min-height: 41px; padding: 10px 17px; font-weight: 600;
}
.md-srs .srs-primary:hover:enabled { background: #06795d; color: #fff; }
.md-srs .srs-danger { background: #be3f42; }
.md-srs .srs-danger:hover:enabled { background: #a32f34; color: white; }
.md-srs .srs-outline { background: var(--surface); border: 1px solid var(--outline); }
.srs-layout { display: grid; grid-template-columns: clamp(236px, 19cqw, 280px) minmax(0,1fr); min-height: var(--srs-min-height, min(100dvh, 800px)); }

/* Deck rail */
.srs-side {
  display: flex; flex-direction: column; min-width: 0; padding: 32px 18px 23px;
  background: var(--surface); border-right: 1px solid var(--line);
}
.srs-rail { display: contents; }
.srs-brand { gap: 12px; padding-inline: 10px; font-size: 21px; letter-spacing: .035em; }
.srs-brand strong { font-weight: 750; }
.srs-mark { flex: none; width: 40px; height: 40px; border-radius: 12px; background: #07966e; box-shadow: 0 3px 8px #07896825; }
.md-srs .srs-caption { margin: 44px 12px 14px; color: var(--muted); font-size: 13px; font-weight: 600; letter-spacing: .06em; }
.srs-decks { display: flex; flex-direction: column; gap: 6px; margin-bottom: 28px; }
.md-srs .srs-deck { justify-content: flex-start; padding: 13px 12px; width: 100%; text-align: left; gap: 11px; color: var(--muted); }
.srs-deck > span { min-width: 0; color: var(--ink); overflow-wrap: anywhere; }
.srs-deck[data-glyph=git] .srs-icon { color: var(--purple); }
.srs-deck[data-glyph=globe] .srs-icon { color: var(--blue); }
.srs-deck[data-glyph=code] .srs-icon { color: var(--jade); }
.srs-badge {
  margin-left: auto; font-size: 12px; min-width: 23px; padding: 2px 6px; text-align: center;
  background: var(--soft); color: var(--muted); border-radius: 7px; font-weight: 650;
}
.md-srs .srs-deck[aria-current=true], .md-srs .srs-deck[aria-current=true]:hover { background: var(--selected); }
.srs-deck[aria-current=true] > :is(span,.srs-icon) { color: var(--strong); font-weight: 650; }
.srs-deck[aria-current=true] .srs-badge { background: var(--accent); color: white; }
.md-srs .srs-new-deck { margin-top: 11px; border: 1px dashed var(--outline); min-height: 43px; color: var(--muted); }
.srs-forecast { margin: 0 4px 26px; padding: 19px 2px; border-block: 1px solid var(--line); }
.srs-forecast-head, .srs-row-title, .srs-reset-confirm { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.srs-forecast-head { margin: 0 3px 14px; }
.srs-forecast-head h2 { font-size: 13px; font-weight: 600; }
.srs-forecast-head span { color: var(--jade); font-size: 12px; font-weight: 600; }
.srs-columns { display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); }
.srs-day { display: grid; justify-items: center; gap: 6px; color: var(--muted); font-size: 11px; }
.srs-day strong { font-size: 12px; font-weight: 600; }
.srs-day:first-child { color: var(--jade); font-weight: 650; }
.srs-track { display: flex; align-items: flex-end; width: 52%; max-width: 22px; height: 62px; border-radius: 5px; background: var(--soft); overflow: hidden; }
.srs-bar { width: 100%; background: var(--jade); border-radius: inherit; opacity: .64; }
.srs-day:first-child .srs-bar { opacity: 1; }
.srs-streak, .srs-storage { order: 1; }
.srs-streak {
  margin-top: auto; position: relative; border-radius: 16px; min-height: 172px; overflow: hidden;
  padding: 17px 18px; background: var(--sky); color: var(--strong);
}
.srs-streak-caption { font-weight: 600; gap: 5px; }
.srs-streak-caption .srs-icon { color: var(--hot); margin-left: -3px; }
.srs-streak-value { margin-top: 1px; display: flex; align-items: baseline; gap: 6px; font-weight: 550; }
.srs-streak-value strong { font-size: 30px; line-height: 1.4; }
.srs-landscape { position: absolute; bottom: 0; left: 0; width: 100%; height: 61%; }
.srs-storage { justify-content: center; gap: 7px; margin-top: 22px; font-size: 12px; color: var(--muted); }
.srs-storage .srs-icon { width: 17px; height: 17px; }

/* Workspace and metrics */
.srs-main { width: 100%; max-width: 1270px; min-width: 0; margin: 0 auto; padding: clamp(26px, 4.1vh, 52px) clamp(26px, 4.3cqw, 74px) 42px; }
.srs-head, .srs-toolbar, .srs-face-head, .srs-dialog-head, .srs-shortcut { justify-content: space-between; }
.srs-head { flex-wrap: wrap; gap: 16px; }
.md-srs .srs-title h1 { font-size: clamp(24px, 2.1cqw, 32px); line-height: 1.35; letter-spacing: -.025em; font-weight: 720; }
.srs-controls { gap: 5px; }
.srs-controls .srs-tool .srs-icon { width: 21px; height: 21px; }
.srs-divider { height: 22px; width: 1px; background: var(--outline); margin: 0 13px 0 9px; }
.srs-metrics { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: clamp(12px,1.3cqw,21px); margin: clamp(22px, 3.2vh, 36px) 0 16px; }
.srs-metric, .srs-rows, .srs-empty, .md-srs .srs-face {
  background: var(--surface); border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow);
}
.srs-metric { padding: clamp(15px, 2.25vh, 24px) clamp(14px,1.7cqw,26px); gap: clamp(12px,1.1cqw,18px); }
.srs-metric-icon { display: grid; place-items: center; width: 44px; height: 44px; flex: none; border-radius: 13px; }
.srs-metric-icon .srs-icon { width: 23px; height: 23px; }
.srs-clock { color: var(--jade); background: var(--selected); }
.srs-layers { color: var(--blue); background: #508dfa19; }
.srs-award { color: var(--gold); background: #f5ac271b; }
.srs-chart { color: var(--purple); background: #9862eb19; }
.srs-metric-copy { display: grid; gap: 2px; font-size: 13px; font-weight: 500; color: var(--muted); }
.srs-metric-copy strong { font-size: 27px; font-weight: 680; line-height: 1.15; letter-spacing: -.02em; color: var(--ink); }
.srs-filters, .srs-filter-label, .srs-chips { display: flex; align-items: center; gap: 7px; }
.srs-filters { margin-bottom: 14px; font-size: 13px; color: var(--muted); }
.srs-filter-label { flex: none; margin-right: 5px; }
.srs-filter-label .srs-icon { width: 16px; height: 16px; }
.srs-chips { padding: 4px; min-width: 0; overflow-x: auto; scrollbar-width: thin; scrollbar-color: var(--outline) transparent; }
.md-srs .srs-chip { flex: none; min-height: 30px; padding: 4px 13px; border: 1px solid var(--line); background: var(--surface); border-radius: 20px; }
.md-srs .srs-chip:focus-visible { outline-offset: 1px; outline-width: 2px; }
.md-srs .srs-chip[aria-pressed=true], .md-srs .srs-chip[aria-pressed=true]:hover { color: var(--strong); background: var(--selected); border-color: var(--jade); }
.srs-toolbar { gap: 12px; margin-bottom: 18px; flex-wrap: wrap; }
.srs-tabs { padding: 4px; border-radius: 12px; background: var(--line); gap: 2px; }
.md-srs .srs-tabs button { color: var(--muted); min-height: 33px; padding: 7px 16px; border-radius: 9px; }
.srs-tabs .srs-icon, .srs-tools .srs-icon { width: 17px; height: 17px; }
.md-srs .srs-tabs button[aria-pressed=true], .md-srs .srs-tabs button[aria-pressed=true]:hover {
  color: var(--jade); background: var(--surface); box-shadow: 0 1px 5px #152f2b12; font-weight: 650;
}
.srs-tools { gap: 13px; flex-wrap: wrap; }
.srs-tools .srs-tool { border: 1px solid var(--line); background: var(--surface); }
.srs-counter { font-size: 14px; gap: 6px; font-weight: 550; color: var(--muted); }
.srs-counter strong { color: var(--ink); }
.srs-progress { display: block; appearance: none; width: clamp(88px,9cqw,140px); height: 6px; background: var(--line); border-radius: 4px; border: 0; accent-color: var(--jade); overflow: hidden; }
.srs-progress::-webkit-progress-bar { background: var(--line); }
.srs-progress::-webkit-progress-value { background: var(--jade); border-radius: 4px; }
.srs-progress::-moz-progress-bar { background: var(--jade); border-radius: 4px; }

/* Two offset sheets under the active card. */
.srs-review { border-radius: 22px; }
.srs-stack { position: relative; isolation: isolate; margin-bottom: 14px; }
.srs-stack::before, .srs-stack::after {
  content: ''; position: absolute; z-index: -1; height: 50%; border-radius: 21px;
  inset: auto 14px -8px; background: var(--surface); border: 1px solid var(--line);
  box-shadow: 0 4px 12px #133d3506;
}
.srs-stack::before { z-index: -2; bottom: -15px; left: 29px; right: 29px; }
.md-srs .srs-face {
  position: relative; display: flex; flex-direction: column; width: 100%; overflow: hidden;
  min-height: clamp(280px, 41vh, 510px); padding: 26px 30px; border-radius: 22px; gap: 0;
  color: var(--ink); cursor: pointer; box-shadow: 0 5px 14px #174a4008, 0 1px 3px #174a4006;
  animation: srs-in .24s ease-out;
}
.md-srs .srs-face:hover:enabled { background: var(--surface); border-color: var(--outline); }
.md-srs .srs-face:active:enabled { transform: scale(.997); }
.md-srs .srs-face[data-side=answer] { animation: srs-turn .29s ease-out; }
.srs-face-head { width: 100%; align-items: flex-start; position: relative; }
.srs-side-label { gap: 9px; color: var(--jade); font-weight: 600; flex: none; }
.srs-side-label strong { display: grid; place-items: center; font-size: 16px; width: 30px; height: 30px; background: var(--selected); border-radius: 9px; }
.srs-tags { flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.srs-tags span, .srs-row-status { background: var(--soft); color: var(--muted); font-size: 12px; border-radius: 7px; padding: 5px 10px; font-weight: 500; }
.srs-content {
  position: relative; display: flex; flex-direction: column; justify-content: center;
  flex: 1; padding: 40px 0 70px; width: min(94%, 880px); min-width: 0;
  font-size: clamp(23px, 2.04cqw, 32px); line-height: 1.65; font-weight: 650; text-align: center;
}
.srs-line { white-space: pre-wrap; overflow-wrap: anywhere; min-height: 1em; text-wrap: pretty; }
.srs-line code { font: 600 .94em/1.6 var(--code); color: var(--strong); background: var(--sky); border-radius: .28em; padding: .09em .23em; }
.md-srs .srs-content pre {
  font: 500 15px/1.65 var(--code); color: var(--strong); border-radius: 12px; flex: none;
  align-self: center; max-width: 100%; text-align: left; white-space: pre-wrap; overflow-wrap: anywhere;
  padding: 14px 20px; margin: 12px 0 0; background: var(--sky); tab-size: 2;
}
.srs-face[data-side=answer] .srs-content { font-size: clamp(18px, 1.56cqw, 24px); font-weight: 550; line-height: 1.8; }
.srs-waves { position: absolute; left: 0; bottom: -1px; width: 100%; height: clamp(72px, 12vh, 134px); opacity: .32; color: var(--wave); pointer-events: none; }
.srs-review-actions { justify-content: center; padding-top: 34px; gap: 14px; animation: srs-in .21s ease-out; }
.srs-review-actions .srs-primary { font-size: 16px; padding: 14px 28px; gap: 12px; min-height: 54px; border-radius: 13px; box-shadow: 0 5px 14px #00866521; }
.md-srs kbd { border: 1px solid var(--outline); font: 550 12px/1.5 var(--code); border-radius: 5px; padding: 1px 6px; }
.srs-primary kbd { background: #ffffff1c; color: white; border-color: #ffffff40; margin-left: 9px; }
.md-srs .srs-rate {
  width: min(22%, 161px); padding: 10px; flex-direction: column; gap: 4px;
  border: 1px solid var(--outline); border-radius: 12px; color: var(--tone); background: var(--surface);
}
.srs-rate[data-rating='1'] { --tone: var(--red); }
.srs-rate[data-rating='2'] { --tone: var(--orange); }
.srs-rate[data-rating='3'] { --tone: var(--jade); }
.srs-rate[data-rating='4'] { --tone: var(--blue); }
.md-srs .srs-rate:hover:enabled { color: var(--tone); border-color: var(--tone); background: var(--surface); transform: translateY(-2px); }
.srs-rate-title { font-size: 15px; }
.srs-rate small { color: var(--muted); font-size: 12px; }
.srs-empty { display: grid; justify-items: center; align-content: center; text-align: center; gap: 12px; padding: 45px 20px; min-height: 290px; }
.srs-empty .srs-icon { width: 54px; height: 54px; border-radius: 50%; background: var(--selected); color: var(--jade); padding: 12px; }
.srs-empty p { color: var(--muted); }

/* Management and dialogs */
.srs-rows { animation: srs-in .2s ease-out; }
.srs-rows .srs-empty { border: 0; box-shadow: none; }
.srs-row-title, .srs-row { padding: 16px 20px; font-size: 14px; }
.srs-row-title { padding-block: 11px; flex-wrap: wrap; min-height: 56px; }
.srs-row-title h2 { font-size: inherit; }
.md-srs .srs-reset { min-height: 34px; font-size: 13px; padding: 6px 9px; color: var(--muted); }
.md-srs .srs-reset:hover:enabled { color: var(--red); }
.srs-reset .srs-icon { width: 16px; height: 16px; }
.srs-reset-confirm { padding: 16px 20px; background: #f5ac2712; border-top: 1px solid var(--line); flex-wrap: wrap; }
.srs-reset-confirm p { flex: 1 1 320px; font-size: 13px; line-height: 1.7; }
.srs-reset-choices { display: flex; gap: 10px; margin-left: auto; flex-wrap: wrap; }
.srs-row { border-top: 1px solid var(--line); gap: 5px; }
.srs-row-copy { display: grid; min-width: 0; flex: 1; padding-right: 12px; gap: 4px; }
.srs-row-copy > *, .srs-sample { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.srs-row-copy span { color: var(--muted); font-size: 13px; }
.srs-row-status { margin-right: 10px; }
.md-srs .srs-dialog {
  position: fixed; inset: 0; padding: 24px; width: min(540px, 94vw); margin: auto; max-height: 90dvh; overflow-y: auto;
  color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 18px;
  box-shadow: 0 12px 70px #051e1933;
}
.srs-dialog[open] { animation: srs-in .18s ease-out; }
.srs-dialog::backdrop { background: #091b196b; }
.srs-dialog-head h2 { font-size: 20px; }
.srs-field { display: grid; grid-template-columns: 100%; gap: 6px; margin-top: 16px; font-weight: 550; }
.srs-field :is(input,textarea,select) {
  display: block; width: 100%; max-width: 100%; resize: vertical; padding: 10px 12px; font-weight: 400;
  background: var(--canvas); color: var(--ink); border: 1px solid var(--outline); border-radius: 9px;
}
.srs-field textarea[name=markdown] { font-family: var(--code); font-size: 13px; }
.srs-footer { margin-top: 24px; justify-content: flex-end; flex-wrap: wrap; }
.srs-footer .srs-danger-link { color: var(--red); margin-right: auto; padding-inline: 0; }
.md-srs .srs-note, .md-srs .srs-error, .srs-preview { margin-top: 14px; color: var(--muted); }
.md-srs .srs-error { color: var(--red); }
.srs-error:empty, .srs-toast:empty { display: none; }
.md-srs .srs-warning { color: var(--orange); }
.srs-preview { font-size: 13px; }
.srs-preview strong { color: var(--jade); }
.srs-shortcut { padding: 12px 0; border-bottom: 1px solid var(--line); }
.srs-toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); color: var(--surface); background: var(--ink); border-radius: 10px; padding: 10px 16px; z-index: 1; }

@keyframes srs-in { from { transform: translateY(6px); opacity: .55; } to { transform: translateY(0); opacity: 1; } }
@keyframes srs-turn { from { transform: perspective(1200px) rotateX(-16deg); opacity: .25; } to { transform: perspective(1200px) rotateX(0); opacity: 1; } }
@container srs (max-width: 1060px) {
  .srs-main { padding-inline: 25px; }
  .srs-metric { gap: 10px; padding: 15px 12px; }
  .srs-metric-icon { width: 35px; height: 35px; border-radius: 10px; }
  .srs-metric-icon .srs-icon { width: 19px; height: 19px; }
  .srs-metric-copy strong { font-size: 24px; }
}
@container srs (max-width: 900px) {
  .srs-layout { display: flex; flex-direction: column; }
  .srs-side { display: contents; }
  .srs-rail { display: flex; padding: 16px 24px; background: var(--surface); border-bottom: 1px solid var(--line); flex-wrap: wrap; align-items: center; gap: 14px; }
  .srs-forecast { order: 1; margin: 0 25px 24px; padding: 16px; background: var(--surface); border: 1px solid var(--line); border-radius: 16px; }
  .srs-forecast-head { margin-bottom: 8px; }
  .srs-day { font-size: 12px; }
  .srs-brand { padding: 0; font-size: 18px; gap: 8px; }
  .srs-mark { width: 32px; height: 32px; border-radius: 10px; }
  .md-srs .srs-caption, .srs-landscape { display: none; }
  .srs-decks { order: 3; flex-direction: row; flex-wrap: wrap; margin: 0; width: 100%; }
  .md-srs .srs-deck, .md-srs .srs-new-deck { width: auto; margin: 0; font-size: 13px; padding: 8px 10px; gap: 7px; min-height: 38px; }
  .srs-streak { min-height: 0; display: flex; gap: 7px; margin: 0 0 0 auto; padding: 5px 10px; font-size: 12px; }
  .srs-streak-value { margin: 0; gap: 3px; }
  .srs-streak-value strong { font-size: 13px; }
  .srs-storage { margin: 0; }
  .srs-main { padding-block: 23px 35px; }
  .srs-metrics { margin: 20px 0 12px; }
  .md-srs .srs-face { padding: 20px; min-height: clamp(280px, 40vh, 380px); }
}
@container srs (max-width: 640px) {
  .srs-rail, .srs-main { padding: 12px 16px; }
  .srs-rail { gap: 10px; }
  .srs-forecast { margin-inline: 16px; padding: 12px; }
  .srs-main { padding-bottom: 30px; }
  .srs-storage, .srs-divider, .srs-row-status { display: none; }
  .srs-decks { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); }
  .srs-deck > span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .md-srs .srs-deck, .md-srs .srs-new-deck { padding: 6px; gap: 5px; }
  .srs-deck .srs-icon { width: 16px; height: 16px; }
  .srs-badge { padding-inline: 4px; min-width: 19px; }
  .srs-head { gap: 8px; }
  .md-srs .srs-title h1 { font-size: 20px; }
  .srs-title, .srs-controls { gap: 2px; }
  .srs-controls { margin-left: auto; }
  .md-srs .srs-tool { width: 32px; min-height: 32px; }
  .srs-controls .srs-primary { min-height: 35px; font-size: 13px; gap: 4px; padding: 8px 10px; }
  .srs-metrics { gap: 7px; margin: 12px 0 6px; }
  .srs-metric { padding: 10px 2px; gap: 5px; border-radius: 12px; justify-content: center; flex-direction: column; text-align: center; }
  .srs-metric-icon { width: 27px; height: 27px; border-radius: 8px; }
  .srs-metric-icon .srs-icon { width: 16px; height: 16px; }
  .srs-metric-copy { font-size: 12px; gap: 0; }
  .srs-metric-copy strong { font-size: 21px; }
  .srs-filters { margin-bottom: 7px; gap: 2px; font-size: 12px; }
  .srs-filter-label { gap: 4px; }
  .srs-chips { gap: 5px; }
  .md-srs .srs-chip { padding-inline: 10px; }
  .srs-toolbar { margin-bottom: 12px; gap: 8px; }
  .srs-tabs { padding: 3px; }
  .md-srs .srs-tabs button, .srs-tools .srs-outline { font-size: 13px; padding: 6px 9px; gap: 5px; }
  .srs-tools { gap: 8px; }
  .srs-progress { width: 48px; height: 5px; }
  .md-srs .srs-face { padding: 16px; border-radius: 17px; min-height: clamp(222px, 31vh, 365px); }
  .srs-content { width: 100%; font-size: 20px; padding: 22px 0 40px; }
  .srs-face[data-side=answer] .srs-content { font-size: 16px; line-height: 1.6; }
  .md-srs .srs-content pre { padding: 10px; font-size: 13px; }
  .srs-tags span { font-size: 11px; padding: 4px 7px; }
  .srs-waves { height: 60px; }
  .srs-review-actions { gap: 7px; padding-top: 22px; }
  .srs-review-actions .srs-primary { padding: 12px 20px; min-height: 46px; font-size: 15px; }
  .md-srs .srs-rate { padding: 10px 3px; flex: 1; }
  .srs-rate-title { font-size: 13px; gap: 4px; }
  .srs-rate kbd { padding: 0 4px; }
  .srs-row, .srs-row-title, .srs-reset-confirm { padding: 12px; }
  .md-srs .srs-dialog { padding: 16px; }
}
@container srs (max-width: 400px) {
  .srs-rail, .srs-main { padding-inline: 12px; }
  .srs-forecast { margin-inline: 12px; }
  .srs-filter-label span { display: none; }
  .srs-controls .srs-primary { padding: 8px; }
  .srs-controls .srs-primary .srs-icon, .srs-progress { display: none; }
  .md-srs .srs-title h1 { font-size: 18px; }
  .srs-tabs .srs-icon { display: none; }
}
@container srs (max-width: 320px) {
  .srs-rate kbd, .srs-metric-icon { display: none; }
  .srs-metric-copy { font-size: 11px; }
  .srs-decks { grid-template-columns: minmax(0,1fr); }
  .srs-controls { flex-wrap: wrap; }
  .srs-review-actions { flex-wrap: wrap; }
  .md-srs .srs-rate { flex-basis: 40%; }
}
@container srs (max-width: 285px) {
  .srs-metrics { grid-template-columns: repeat(2,minmax(0,1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .md-srs *, .md-srs *::before, .md-srs *::after { animation: none !important; transition: none !important; }
  .md-srs .srs-btn:is(:active,:hover):enabled { transform: none; }
}
`;
