export const CSS = `
.phc {
  --phc-bg: var(--health-bg, #f5f5f1);
  --phc-surface: var(--health-surface, #fffefa);
  --phc-line: var(--health-border, #e1e3da);
  --phc-ink: var(--health-text, #202e29);
  --phc-soft: var(--health-muted, #606d66);
  --phc-green: var(--health-accent, #09664f);
  --phc-deep: var(--health-overview, #134f41);
  --phc-mint: #e3f3eb;
  container: phc / inline-size;
  width: 100%; min-width: 0; color-scheme: light;
  background: var(--phc-bg); color: var(--phc-ink);
  font: 14px/1.55 system-ui, 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
  text-align: left;
}
.phc, .phc * { box-sizing: border-box; }
.phc [hidden] { display: none !important; }
.phc :is(h1,h2,h3,p,ol) { margin: 0; padding: 0; color: inherit; line-height: inherit; }
.phc .phc-body { padding: 16px; padding: clamp(12px, 3.5cqi, 32px); }
.phc .phc-row { display: flex; gap: 10px; align-items: center; justify-content: space-between; }
.phc .phc-row > * { min-width: 0; }
.phc .phc-head { margin-bottom: 20px; }
.phc .phc-mark {
  flex: 0 0 36px; height: 36px; border-radius: 11px; display: grid; place-items: center;
  background: var(--phc-green);
}
.phc .phc-mark::before {
  content: ''; width: 25px; height: 21px; background: #ecfff5;
  clip-path: polygon(0 49%, 21% 49%, 34% 11%, 40% 11%, 56% 75%, 68% 34%, 74% 34%, 81% 49%, 100% 49%, 100% 59%, 76% 59%, 72% 50%, 60% 94%, 52% 94%, 36% 31%, 28% 59%, 0 59%);
}
.phc h1 { flex: 1; font-size: clamp(17px, 3cqi, 23px); font-weight: 680; letter-spacing: .02em; }
.phc .phc-source {
  flex: none; font-size: 12px; font-weight: 550; color: var(--phc-soft); border: 1px solid var(--phc-line);
  border-radius: 6px; padding: 3px 9px; background: var(--phc-surface);
}
.phc .phc-ok { --tone: var(--phc-green); --tint: var(--phc-mint); --ring: #82ebbc; }
.phc .phc-warn { --tone: #885107; --tint: #fdf0d4; --ring: #ffd389; }
.phc .phc-critical { --tone: #a33434; --tint: #ffebe7; --ring: #ffa79a; }
.phc .phc-badge {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none;
  font-size: 12px; font-weight: 600; line-height: 1.5; border-radius: 99px; padding: 3px 9px;
  color: var(--tone); background: var(--tint);
}
.phc .phc-badge::before { content: ''; width: 6px; height: 6px; background: currentColor; border-radius: 50%; }
.phc .phc-overview {
  display: grid; grid-template-columns: auto 1fr; gap: 18px; align-items: center;
  background: var(--phc-deep); color: #fff; border-radius: 18px;
  padding: 20px; padding: clamp(16px, 3cqi, 28px);
}
.phc .phc-score {
  width: clamp(84px, 14cqi, 112px); aspect-ratio: 1; border-radius: 50%; isolation: isolate; position: relative;
  background: conic-gradient(var(--ring) var(--phc-score), #ffffff24 0);
  display: flex; flex-direction: column; justify-content: center; align-items: center;
}
.phc .phc-score::before { content: ''; position: absolute; inset: 6px; background: var(--phc-deep); border-radius: 50%; z-index: -1; }
.phc .phc-score strong { font-size: clamp(29px, 5.5cqi, 38px); line-height: 1.12; font-weight: 650; }
.phc .phc-score span { font-size: 12px; color: #d2e5de; }
.phc .phc-result { justify-content: flex-start; flex-wrap: wrap; gap: 8px 14px; font-size: 14px; }
.phc .phc-result .phc-badge { font-size: 14px; padding: 4px 11px; }
.phc .phc-summary time { display: block; font-size: 13px; color: #d2e5de; margin-top: 10px; }
.phc .phc-actions { display: flex; flex-wrap: wrap; gap: 10px; grid-column: 1 / -1; }
.phc .phc-btn {
  appearance: none; font: inherit; font-size: 13px; font-weight: 550; cursor: pointer;
  margin: 0; padding: 8px 13px; min-height: 37px; border-radius: 9px; line-height: 1.5;
  background: var(--phc-surface); color: var(--phc-ink); border: 1px solid var(--phc-line);
  transition: transform 120ms ease-out, opacity 120ms ease-out;
}
.phc .phc-actions .phc-btn { min-height: 41px; flex: auto; }
.phc .phc-copy { color: var(--phc-deep); border-color: #effbf4; background: #effbf4; }
.phc .phc-save { color: white; border-color: #ffffff75; background: #ffffff08; }
.phc .phc-apply { color: white; border-color: var(--phc-green); background: var(--phc-green); flex: none; }
.phc .phc-btn:disabled { cursor: wait; opacity: .64; }
.phc :is(.phc-btn,.phc-input):focus-visible { outline: 3px solid #60c7a8; outline-offset: 2px; }
@media (hover: hover) {
  .phc .phc-btn:enabled:hover { transform: translateY(-1px); opacity: .88; }
}
.phc .phc-btn:enabled:active { transform: translateY(1px); }
.phc .phc-tools { margin-top: 12px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.phc .phc-toggle {
  display: inline-flex; align-items: center; gap: 10px; margin-right: auto; color: var(--phc-green);
  border-color: transparent; background: transparent; padding-inline: 4px;
}
.phc .phc-toggle::before {
  content: ''; width: 7px; height: 7px; border: solid currentColor; border-width: 0 2px 2px 0;
  transform: rotate(-45deg); transition: transform 120ms ease-out;
}
.phc .phc-toggle[aria-expanded=true]::before { transform: rotate(45deg); }
.phc .phc-editor { margin-top: 12px; }
.phc .phc-input {
  width: 100%; display: block; margin: 10px 0; resize: vertical; padding: 12px;
  background: var(--phc-surface); color: var(--phc-ink); border: 1px solid var(--phc-line);
  border-radius: 10px; font: 13px/1.6 ui-monospace, Consolas, monospace;
}
.phc .phc-input[aria-invalid=true] { border-color: #b34134; }
.phc .phc-log-label {
  display: block; margin: 16px 0 8px; padding-top: 14px; border-top: 1px solid var(--phc-line);
  font-weight: 600; font-size: 13px;
}
.phc .phc-log-row { flex-wrap: wrap; }
.phc .phc-log-row .phc-input { margin: 0; padding: 9px 12px; flex: 1 1 260px; }
.phc .phc-feedback {
  margin-top: 12px; padding: 9px 14px; color: var(--phc-ink); font-size: 13px;
  background: var(--phc-surface); border-left: 3px solid var(--phc-green); border-radius: 4px;
}
.phc .phc-heading { margin: 25px 0 12px; flex-wrap: wrap; gap: 6px; }
.phc h2 { font-size: 17px; font-weight: 650; }
.phc .phc-note, .phc .phc-hint { font-size: 13px; color: var(--phc-soft); }
.phc .phc-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
.phc .phc-card, .phc .phc-list {
  background: var(--phc-surface); border-radius: 14px; border: 1px solid var(--phc-line);
}
.phc .phc-card { display: flex; flex-direction: column; gap: 9px; padding: 18px; min-width: 0; }
.phc .phc-index { font: 12px/1 ui-monospace, monospace; color: var(--phc-soft); }
.phc h3 { font-size: 15px; font-weight: 650; flex: 1; }
.phc .phc-value { margin: 4px 0 1px; font-weight: 650; font-size: 23px; letter-spacing: -.015em; }
.phc .phc-stat { color: var(--phc-soft); font-size: 13px; line-height: 1.35; }
.phc .phc-stat > :first-child { color: var(--phc-ink); }
.phc .phc-stat > :last-child { text-align: right; }
.phc .phc-hint, .phc .phc-sync { font-size: 12px; margin-top: auto; padding-top: 12px; border-top: 1px solid var(--phc-line); }
.phc .phc-sync { justify-content: flex-start; flex-wrap: wrap; }
.phc .phc-meter { height: 6px; background: #e9ede7; overflow: hidden; border-radius: 8px; }
.phc .phc-meter span { display: block; height: 100%; border-radius: inherit; background: var(--tone); }
.phc .phc-row .phc-meter { flex: 1 0 24px; }
.phc .phc-list { list-style: none; padding: 0 18px; }
.phc .phc-list li { padding: 12px 0; gap: clamp(8px, 3cqi, 32px); font-size: 13px; }
.phc .phc-list li + li { border-top: 1px solid var(--phc-line); }
.phc .phc-list strong { min-width: 44px; text-align: right; }
.phc .phc-list .phc-empty { padding: 22px 0; color: var(--phc-soft); text-align: center; }
@container phc (max-width: 475px) {
  .phc .phc-head { gap: 7px; }
  .phc .phc-mark { flex-basis: 30px; height: 30px; }
  .phc .phc-source { font-size: 11px; padding: 2px 5px; }
  .phc .phc-overview { gap: 13px; }
  .phc .phc-summary time, .phc .phc-result { font-size: 12px; }
  .phc .phc-tools .phc-btn { flex: auto; }
  .phc .phc-tools .phc-toggle { flex-basis: 100%; }
  .phc .phc-note { font-size: 12px; }
  .phc .phc-list .phc-meter { display: none; }
}
@container phc (min-width: 540px) {
  .phc .phc-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .phc .phc-card-roomPoke { grid-column: 1 / -1; }
}
@container phc (min-width: 740px) {
  .phc .phc-overview { grid-template-columns: auto 1fr auto; gap: 22px; }
  .phc .phc-actions { grid-column: auto; }
}
@container phc (min-width: 830px) {
  .phc .phc-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .phc .phc-card { grid-column: span 2; }
  .phc .phc-card-sharedMemory, .phc .phc-card-roomPoke { grid-column: span 3; }
}
@media (prefers-reduced-motion: reduce) {
  .phc .phc-btn, .phc .phc-toggle::before { transition: none; }
  .phc .phc-btn:enabled:is(:hover,:active) { transform: none; opacity: 1; }
}
`;

// One style element per document; drawers may be open in several hosts at once.
const styles = new WeakMap();

export function injectHealthStyles(doc) {
  let shared = styles.get(doc);
  if (!shared) {
    const style = doc.createElement('style');
    style.textContent = CSS;
    doc.head.append(style);
    shared = { style, users: 0 };
    styles.set(doc, shared);
  }
  shared.users++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--shared.users === 0) {
      shared.style.remove();
      styles.delete(doc);
    }
  };
}
