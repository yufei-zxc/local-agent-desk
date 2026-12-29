const styles = new WeakMap();

export function injectTypingStyles(doc) {
  let entry = styles.get(doc);
  if (!entry) {
    const node = doc.createElement('style');
    node.setAttribute('data-typing-zen', '');
    node.textContent = css;
    doc.head.appendChild(node);
    entry = { node, count: 0 };
    styles.set(doc, entry);
  }
  entry.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.node.remove();
      styles.delete(doc);
    }
  };
}

const css = `
.typing-zen {
  color-scheme: light;
  --tz-bg: light-dark(#f4f6f1, #101312);
  --tz-paper: light-dark(#fefefa, #191d1c);
  --tz-ink: light-dark(#253b34, #e4ebe6);
  --tz-dim: light-dark(#67766e, #a2b2a9);
  --tz-line: light-dark(#dfe6de, #323c38);
  --tz-soft: light-dark(#e7ede6, #222a27);
  --tz-accent: light-dark(#316b56, #97ceb3);
  --tz-on-accent: light-dark(#fff, #10281f);
  --tz-correct: light-dark(#258362, #82d4ac);
  --tz-wrong: light-dark(#b43c2d, #ff9581);
  --tz-glow: light-dark(#3572511c, #97ceb31c);
  --tz-gold: light-dark(#a87934, #dfbb7a);
  --tz-shadow: light-dark(#1738270a, #0002);
  box-sizing: border-box; min-height: 100%; width: 100%; padding: clamp(14px, 4%, 48px);
  display: grid; grid-template-columns: minmax(0, 1fr); align-content: safe center;
  color: var(--tz-ink); background: var(--tz-bg); isolation: isolate;
  font: 15px/1.5 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums; text-align: left;
}
@media (prefers-color-scheme: dark) { .typing-zen { color-scheme: dark; } }
:is(.dark, .theme-dark, [data-theme='dark'], [data-theme='obsidian']) .typing-zen { color-scheme: dark; }
:is(.light, .theme-light, [data-theme='light']) .typing-zen { color-scheme: light; }
.typing-zen[data-theme='dark'] { color-scheme: dark; }
.typing-zen[data-theme='light'] { color-scheme: light; }
.typing-zen *, .typing-zen *::before, .typing-zen *::after { box-sizing: border-box; }
.typing-zen [hidden] { display: none !important; }
.typing-zen .tz-wrap { width: min(100%, 960px); margin: auto; container-type: inline-size; }
.typing-zen :is(button, summary) {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  color: inherit; border: 0; margin: 0; padding: 0; background: transparent; font: inherit;
  font-weight: 500; cursor: pointer; border-radius: 10px; white-space: nowrap;
  transition: transform 160ms ease, opacity 160ms ease;
}
.typing-zen :is(button, summary):focus-visible { outline: 2px solid var(--tz-accent); outline-offset: 3px; }
.typing-zen :is(button, summary):active { transform: scale(.97); }
.typing-zen .tz-icon {
  width: 1.22em; height: 1.22em; flex: none; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linejoin: round; stroke-linecap: round;
}
.typing-zen :is(.tz-header, .tz-brand, .tz-toolbar, .tz-categories, .tz-time, .tz-actions) {
  display: flex; align-items: center;
}
.typing-zen .tz-header { gap: 16px; margin-bottom: clamp(24px, 4cqw, 40px); }
.typing-zen .tz-brand {
  gap: 12px; margin-right: auto; font: 700 25px/1.25 'Songti SC', 'STSong', SimSun, serif;
  letter-spacing: .11em;
}
.typing-zen .tz-brand .tz-icon { fill: var(--tz-accent); stroke: none; width: 48px; height: 48px; }
.typing-zen .tz-brand small {
  display: block; color: var(--tz-dim); margin-top: 4px; letter-spacing: .29em;
  font: 600 11px/1.2 system-ui, sans-serif;
}
.typing-zen .tz-history { position: relative; z-index: 2; }
.typing-zen summary { list-style: none; font-size: 14px; color: var(--tz-dim); padding: 9px 4px; }
.typing-zen summary::-webkit-details-marker { display: none; }
.typing-zen :is(.tz-history-body, .tz-custom-body) {
  position: absolute; right: 0; top: calc(100% + 10px); width: min(440px, 100cqw);
  padding: 18px; background: var(--tz-paper); border: 1px solid var(--tz-line); border-radius: 16px;
  box-shadow: 0 14px 40px var(--tz-shadow); font-size: 14px;
}
.typing-zen .tz-history-body { right: -54px; max-height: min(450px, 65dvh); overflow: auto; }
.typing-zen .tz-history-body strong { display: block; margin-bottom: 10px; }
.typing-zen .tz-history-body p { color: var(--tz-dim); margin: 0; }
.typing-zen .tz-runs { padding: 0; margin: 0; list-style: none; font-size: 13px; }
.typing-zen .tz-run {
  display: flex; align-items: center; justify-content: space-between; padding: 7px 0; gap: 10px;
  border-top: 1px solid var(--tz-line); text-wrap: pretty;
}
.typing-zen .tz-run .tz-badge { color: var(--tz-gold); white-space: nowrap; }
.typing-zen .tz-theme {
  border: 1px solid var(--tz-line); border-radius: 50%; width: 38px; height: 38px;
  color: var(--tz-ink); background: var(--tz-paper);
}
.typing-zen .tz-toolbar { position: relative; justify-content: space-between; margin-bottom: 18px; gap: 12px; }
.typing-zen .tz-categories { padding: 4px; background: var(--tz-soft); border-radius: 14px; gap: 3px; }
.typing-zen .tz-category { font-size: 14px; padding: 10px clamp(10px, 2cqw, 21px); color: var(--tz-dim); }
.typing-zen .tz-custom { margin-right: auto; }
.typing-zen .tz-custom summary { padding: 10px 12px; }
.typing-zen .tz-custom summary::after {
  content: ''; width: 7px; height: 7px; margin: -3px 2px 0;
  border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg);
}
.typing-zen .tz-custom[open] summary::after { transform: rotate(225deg); margin-top: 3px; }
.typing-zen .tz-custom .tz-selected { background: var(--tz-accent); color: var(--tz-on-accent); }
.typing-zen .tz-custom-body { z-index: 1; }
.typing-zen .tz-draft {
  display: block; width: 100%; padding: 10px 12px; resize: vertical; min-height: 76px;
  border-radius: 10px; border: 1px solid var(--tz-line); font: inherit; font-size: 16px;
  color: var(--tz-ink); background: var(--tz-paper);
}
.typing-zen .tz-draft:focus { outline: 2px solid var(--tz-accent); }
.typing-zen .tz-draft-actions {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px;
}
.typing-zen .tz-count { font-size: 12px; color: var(--tz-dim); }
.typing-zen .tz-custom .tz-start { padding: 9px 14px; }
.typing-zen .tz-custom .tz-start:disabled { cursor: default; opacity: .5; }
.typing-zen .tz-time { gap: 8px; color: var(--tz-dim); font-size: 17px; font-weight: 500; letter-spacing: .05em; }
.typing-zen .tz-time .tz-icon { width: 18px; }
.typing-zen .tz-card {
  background: var(--tz-paper); border: 1px solid var(--tz-line); border-radius: 24px;
  box-shadow: 0 12px 36px var(--tz-shadow); overflow: hidden;
}
.typing-zen .tz-metrics {
  display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin: 0;
  padding: clamp(20px, 3cqw, 30px) 1.5%; text-align: center;
}
.typing-zen .tz-metrics > div + div { border-left: 1px solid var(--tz-line); }
.typing-zen .tz-metrics :is(dt, dd) { display: flex; align-items: center; justify-content: center; margin: 0; }
.typing-zen .tz-metrics dt { gap: 6px; font-size: 14px; color: var(--tz-dim); }
.typing-zen .tz-metrics .tz-icon { color: var(--tz-accent); }
.typing-zen .tz-metrics > div:last-child .tz-icon, .typing-zen .tz-result .tz-icon { color: var(--tz-gold); }
.typing-zen .tz-metrics dd {
  margin-top: 8px; font-size: clamp(22px, 3.4cqw, 32px); font-weight: 600;
  align-items: baseline; line-height: 1.15; gap: 5px; letter-spacing: -.03em;
}
.typing-zen .tz-metrics dd small { font-size: 12px; font-weight: 500; color: var(--tz-dim); letter-spacing: .02em; }
.typing-zen .tz-track { height: 3px; background: var(--tz-soft); }
.typing-zen .tz-fill {
  background: var(--tz-accent); height: 100%; transform-origin: left; transition: transform 200ms ease;
}
.typing-zen .tz-practice {
  position: relative; isolation: isolate; text-align: center; cursor: text;
  padding: clamp(38px, 7cqw, 68px) 6% clamp(112px, 17cqw, 164px);
}
.typing-zen .tz-landscape {
  position: absolute; bottom: 0; left: 0; width: 100%; height: max(76px, 18cqw);
  pointer-events: none; z-index: -1; color: light-dark(#42796b, #7ca79b);
}
.typing-zen .tz-sun { fill: light-dark(#f0b293, #e4ce9c); opacity: .8; }
.typing-zen .tz-passage {
  font: 500 clamp(23px, 3.2cqw, 31px)/1.85 Georgia, 'Songti SC', STSong, SimSun, serif;
  letter-spacing: .025em; color: light-dark(#47534d, #c8d1cb);
  white-space: pre-wrap; text-wrap: balance; overflow-wrap: anywhere;
}
.typing-zen .tz-passage[data-category='zh'] { letter-spacing: .12em; }
.typing-zen .tz-passage[data-category='custom'] {
  position: relative; max-height: 7em; overflow: auto; scrollbar-width: thin; padding: .1em .25em;
  font-size: clamp(19px, 2.7cqw, 26px); line-height: 1.7; text-wrap: wrap;
}
.typing-zen .tz-passage[data-category='code'] {
  font: 500 clamp(18px, 2.6cqw, 25px)/1.85 ui-monospace, Consolas, monospace; letter-spacing: 0;
}
.typing-zen .tz-correct { color: var(--tz-correct); }
.typing-zen .tz-wrong {
  color: var(--tz-wrong); background: light-dark(#ffe8de, #512d2a);
  text-decoration: underline; text-underline-offset: .18em; border-radius: 3px;
}
.typing-zen .tz-current { position: relative; }
.typing-zen .tz-current::before {
  content: ''; position: absolute; top: -.07em; left: -.06em; width: 2px; height: 1.25em;
  border-radius: 2px; background: var(--tz-accent);
}
.typing-zen .tz-practice:focus-within .tz-current::before { animation: tz-caret 1.15s ease-in-out infinite; }
@keyframes tz-caret { 0%, 40%, 100% { opacity: 1; } 60%, 80% { opacity: .12; } }
.typing-zen .tz-field {
  display: flex; align-items: center; gap: 12px; position: relative; margin: 32px auto 0;
  border-radius: 12px; padding: 0 16px; width: min(100%, 332px); height: 46px;
  border: 1px solid var(--tz-line); color: var(--tz-dim); background: var(--tz-paper);
}
.typing-zen .tz-field .tz-icon { width: 21px; height: 21px; }
.typing-zen .tz-field:focus-within {
  border-color: var(--tz-accent); color: var(--tz-accent); box-shadow: 0 0 0 4px var(--tz-glow);
}
.typing-zen .tz-input {
  appearance: none; background: transparent; color: var(--tz-ink); font: inherit; font-size: 16px;
  width: 100%; height: 100%; border: 0; outline: none; box-shadow: none; padding: 0; min-width: 0;
}
.typing-zen .tz-input::placeholder { font-size: 14px; color: var(--tz-dim); opacity: 1; }
.typing-zen .tz-feedback {
  position: absolute; top: calc(100% + 10px); left: 0; width: 100%; font-size: 13px; color: var(--tz-wrong);
}
.typing-zen .tz-result {
  width: fit-content; margin: 20px auto -24px; padding: 12px 22px; border-radius: 14px;
  border: 1px solid var(--tz-line); background: var(--tz-paper); cursor: default;
  color: var(--tz-dim); font-size: 14px; animation: tz-enter 250ms ease-out;
}
.typing-zen .tz-result strong {
  display: flex; gap: 8px; align-items: center; justify-content: center;
  color: var(--tz-accent); font-size: 18px; margin-bottom: 4px;
}
.typing-zen .tz-badge { border-radius: 6px; background: var(--tz-soft); padding: 3px 6px; font-size: 12px; }
@keyframes tz-enter { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
.typing-zen .tz-actions { justify-content: center; gap: 16px; margin-top: clamp(22px, 3.5cqw, 34px); }
.typing-zen .tz-action { background: var(--tz-paper); border: 1px solid var(--tz-line); padding: 12px 24px; border-radius: 13px; }
.typing-zen .tz-category[aria-pressed='true'], .typing-zen .tz-primary {
  background: var(--tz-accent); border-color: transparent; color: var(--tz-on-accent);
}
.typing-zen .tz-primary { padding-inline: 30px; }
@media (hover: hover) {
  .typing-zen .tz-category[aria-pressed='false']:hover, .typing-zen summary:hover { color: var(--tz-accent); }
  .typing-zen :is(.tz-action, .tz-theme):hover { transform: translateY(-2px); }
  .typing-zen .tz-primary:hover { opacity: .91; }
}
@container (max-width: 760px) {
  .typing-zen .tz-toolbar { flex-wrap: wrap; margin-bottom: 10px; gap: 6px; }
  .typing-zen .tz-categories { flex: 1 0 100%; }
  .typing-zen .tz-custom-body { left: 0; }
  .typing-zen .tz-custom summary { padding: 8px; }
  .typing-zen .tz-category { flex: 1; padding: 9px 6px; font-size: 13px; }
}
@container (max-width: 670px) {
  .typing-zen .tz-category .tz-icon { display: none; }
  .typing-zen .tz-metrics dt { font-size: 12px; }
  .typing-zen .tz-metrics dd { gap: 3px; }
  .typing-zen .tz-metrics dd small { font-size: 10px; }
  .typing-zen .tz-card { border-radius: 18px; }
}
@container (max-width: 500px) {
  .typing-zen .tz-header { gap: 10px; }
  .typing-zen .tz-brand { font-size: 20px; gap: 7px; }
  .typing-zen .tz-brand .tz-icon { width: 36px; height: 36px; }
  .typing-zen .tz-brand small { font-size: 9px; }
  .typing-zen .tz-history summary { font-size: 13px; gap: 4px; }
  .typing-zen .tz-history-body { right: -44px; }
  .typing-zen .tz-theme { width: 34px; height: 34px; }
  .typing-zen .tz-category { padding-inline: 2px; }
  .typing-zen .tz-time { margin-left: auto; font-size: 14px; }
  .typing-zen .tz-metrics .tz-icon { display: none; }
  .typing-zen .tz-metrics dd { font-size: clamp(16px, 5cqw, 21px); display: block; }
  .typing-zen .tz-metrics dd small { margin-left: 2px; }
  .typing-zen .tz-metrics > :is(:first-child, :last-child) small { display: block; }
  .typing-zen .tz-passage[data-category='zh'] { letter-spacing: .08em; }
  .typing-zen .tz-field { margin-top: 22px; }
}
@container (max-width: 310px) {
  .typing-zen .tz-history summary { font-size: 0; gap: 0; }
  .typing-zen .tz-history summary .tz-icon { font-size: 16px; }
  .typing-zen .tz-categories { display: grid; grid-template-columns: 1fr 1fr; }
  .typing-zen .tz-metrics { grid-template-columns: 1fr 1fr 1fr; row-gap: 14px; }
  .typing-zen .tz-metrics > div:nth-child(4) { border: 0; }
  .typing-zen .tz-action { padding-inline: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .typing-zen *, .typing-zen *::before, .typing-zen *::after {
    animation: none !important; transition: none !important;
  }
  .typing-zen :is(button, summary) { transform: none !important; }
}
`;
