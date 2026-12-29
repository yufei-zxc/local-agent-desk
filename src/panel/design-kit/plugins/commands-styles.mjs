export const styles = `
.sc-drawer {
  --sc-ink: #ecf4ec;
  --sc-faint: #99b5ac;
  --sc-gold: #e6c483;
  --sc-mint: #74dfbc;
  --sc-border: #284940;
  --sc-deep: #081d19;
  color-scheme: dark;
  container-type: inline-size;
  box-sizing: border-box;
  width: 100%; min-width: 0; max-height: 100%; overflow: auto;
  padding: 16px;
  color: var(--sc-ink);
  background: radial-gradient(ellipse 115% 240px at 0 0, #16453694, transparent 95%), #0c231e;
  font: 13px/1.5 system-ui, "Microsoft YaHei", sans-serif;
  text-align: left;
  scrollbar-color: #43675b transparent;
}
.sc-drawer *, .sc-drawer *::before, .sc-drawer *::after { box-sizing: border-box; }
.sc-drawer [hidden] { display: none !important; }
.sc-drawer :is(h2, h3, p, input, select, textarea, button) { margin: 0; }
.sc-drawer :is(button, input, select, textarea) { font: inherit; color: inherit; }
.sc-drawer :is(button, select, .sc-sort, .sc-switch) { cursor: pointer; }
.sc-drawer button:disabled { cursor: not-allowed; }
.sc-drawer :focus-visible { outline: 2px solid var(--sc-gold); outline-offset: 2px; }
.sc-drawer :is(.sc-list, textarea) { scrollbar-width: thin; scrollbar-color: #416a5d transparent; }
.sc-drawer svg {
  flex: none; width: 16px; height: 16px; fill: none; stroke: currentColor;
  stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; pointer-events: none;
}
.sc-drawer :is(.between, .sc-line, .sc-sort, .sc-actions, .btn, .sc-empty) {
  display: flex; align-items: center; gap: 8px;
}
.sc-drawer .between { justify-content: space-between; }
.sc-drawer .muted { color: var(--sc-faint); font-size: 12px; }
.sc-drawer .btn {
  flex-shrink: 0; justify-content: center; gap: 7px; min-height: 37px; padding: 7px 16px;
  font-size: 13px; font-weight: 600; line-height: 1.4; white-space: nowrap;
  border-radius: 8px; border: 1px solid transparent;
}
.sc-drawer .btn-secondary { color: #c6ddd3; background: #15342c; border-color: #32564a; }
.sc-drawer .btn-secondary:hover:enabled { color: var(--sc-ink); border-color: #629785; background: #21483c; }
.sc-drawer .btn-small { padding: 5px 9px; min-height: 29px; font-size: 12px; gap: 4px; border-radius: 7px; }
.sc-drawer .btn-small svg { width: 14px; height: 14px; }
.sc-drawer .btn-primary {
  flex: 1; color: #1b2a20; background: linear-gradient(104deg, #efd69a, #cfa766);
  border-color: #edcd8b; box-shadow: inset 0 1px #fff3cb66, 0 3px 12px #0002;
}
.sc-drawer .btn-primary:hover:enabled { background: #f5d999; }
.sc-drawer .btn:disabled { opacity: .54; box-shadow: none; }
.sc-drawer .btn.sc-danger { color: #ffb5a6; }
.sc-drawer .btn.sc-danger:hover { background: #452e26; border-color: #985c4c; }
.sc-drawer .sc-header {
  position: relative; padding-bottom: 13px; margin-bottom: 14px;
  background: linear-gradient(90deg, #c7a16190, #8eb39b36 66%, transparent) left bottom / 100% 1px no-repeat;
}
.sc-drawer .sc-title { font-size: 17px; letter-spacing: .05em; line-height: 1.4; font-weight: 650; }
.sc-drawer .sc-brand {
  display: grid; place-items: center; width: 34px; height: 34px; margin-right: 2px;
  border-radius: 10px 4px 10px 4px; border: 1px solid #b79e61a8;
  color: var(--sc-gold); background: linear-gradient(135deg, #265641, #10342a);
}
.sc-drawer .sc-brand svg { width: 22px; height: 22px; stroke-width: 1.9; }
.sc-drawer .sc-new { padding-inline: 11px; color: var(--sc-gold); background: #9c884616; border-color: #b59c615c; }
.sc-drawer .sc-new:hover:enabled { color: #ffdfa3; border-color: var(--sc-gold); }
.sc-drawer :is(.sc-filters, .sc-fields) { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.sc-drawer .sc-filters { grid-template-columns: minmax(0, 1fr) 31%; gap: 8px; }
.sc-drawer :is(.sc-search, .sc-group) { position: relative; }
.sc-drawer .sc-filters svg { position: absolute; top: calc(50% - 8px); color: var(--sc-faint); }
.sc-drawer .sc-search svg { left: 11px; }
.sc-drawer .sc-group svg { right: 10px; }
.sc-drawer .control {
  display: block; width: 100%; min-width: 0; height: 36px; padding: 7px 10px;
  font-size: 13px; line-height: 20px; border-radius: 8px;
  background: var(--sc-deep); color: var(--sc-ink); border: 1px solid #315349;
}
.sc-drawer .control::placeholder { color: #86a59b; }
.sc-drawer .control:focus { border-color: #78bfa3; outline: none; box-shadow: 0 0 0 2px #70d6b51c; }
.sc-drawer .sc-search input { padding-left: 34px; }
.sc-drawer .sc-group select { appearance: none; padding-right: 28px; text-overflow: ellipsis; }
.sc-drawer .sc-toolbar { padding: 14px 1px 9px; font-size: 12px; font-weight: 600; color: #cce0d8; }
.sc-drawer .sc-toolbar svg { color: var(--sc-gold); }
.sc-drawer .sc-total {
  min-width: 20px; padding: 0 5px; color: #b0d6c6; background: #24493e; border-radius: 5px;
  font: 600 11px/17px ui-monospace, monospace; text-align: center;
}
.sc-drawer .sc-sort { font-weight: 400; color: #b3ccc1; }
.sc-drawer .sc-switch {
  appearance: none; display: flex; align-items: center; width: 30px; height: 17px;
  border: 1px solid #49685e; padding: 2px; background: #24453a; border-radius: 12px;
}
.sc-drawer .sc-switch::before { content: ""; width: 11px; height: 11px; background: #a0bbb1; border-radius: 50%; }
.sc-drawer .sc-switch:checked { background: #236447; border-color: #65ab8b; }
.sc-drawer .sc-switch:checked::before { margin-left: auto; background: #f2d691; }
.sc-drawer .sc-list {
  position: relative; max-height: 202px; overflow: auto; overscroll-behavior: contain;
  border: 1px solid var(--sc-border); border-radius: 10px; background: #102c25;
}
.sc-drawer .sc-item {
  position: relative; width: 100%; height: 40px; padding: 0 10px 0 13px;
  display: grid; grid-template-columns: 17px fit-content(38%) minmax(0, 1fr) auto 13px;
  align-items: center; text-align: left; gap: 10px;
  border: 0; border-radius: 0; border-bottom: 1px solid #24443b; background: transparent;
}
.sc-drawer .sc-item:last-child { border-bottom: 0; }
.sc-drawer .sc-item:focus-visible { outline-offset: -3px; }
.sc-drawer .sc-item:hover { background: #173d33; }
.sc-drawer .sc-item svg:first-child { color: #88c6af; width: 17px; height: 17px; }
.sc-drawer .sc-item svg:last-child { color: #648d7f; height: 13px; width: 13px; }
.sc-drawer .sc-name { font: 650 14px/1.5 ui-monospace, "Microsoft YaHei", monospace; }
.sc-drawer :is(.sc-name, .sc-summary, .sc-tag) { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.sc-drawer .sc-tag {
  display: inline-block; padding: 1px 7px; max-width: 78px;
  border: 1px solid #39594f; border-radius: 5px; font-size: 11px; line-height: 16px; color: #acccbf;
}
.sc-drawer .sc-item[aria-pressed="true"] {
  background: linear-gradient(100deg, #235542, #163f32); box-shadow: inset 3px 0 var(--sc-gold);
}
.sc-drawer .sc-item[aria-pressed="true"] :is(.sc-name, svg) { color: var(--sc-gold); }
.sc-drawer .sc-item[aria-pressed="true"] .sc-summary { color: #d1e4d8; }
.sc-drawer .sc-empty { padding: 30px 12px; flex-direction: column; gap: 14px; }
.sc-drawer .sc-detail { margin-top: 17px; }
.sc-drawer .sc-heading { min-height: 26px; margin-bottom: 10px; flex-wrap: wrap; }
.sc-drawer .sc-identity { min-width: 0; flex: 1; }
.sc-drawer .sc-identity .sc-name { font-size: 16px; color: var(--sc-gold); overflow-wrap: anywhere; white-space: normal; }
.sc-drawer .sc-identity .sc-tag { flex: none; color: var(--sc-mint); background: #153c31; border-color: #285543; }
.sc-drawer .sc-count { flex: none; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sc-drawer .sc-tools { gap: 5px; }
.sc-drawer .sc-tools:empty { display: none; }
.sc-drawer .sc-body { display: grid; gap: 13px; grid-template-columns: minmax(0, 1fr); }
.sc-drawer .sc-history {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px;
}
.sc-drawer .sc-shortcuts { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 5px; }
.sc-drawer .sc-shortcut {
  display: block; overflow: hidden; text-overflow: ellipsis; text-align: left;
  min-height: 26px; padding: 4px 7px; color: #a6deca; font-weight: 500;
}
.sc-drawer .sc-clear { color: var(--sc-faint); background: transparent; padding: 3px 0; font-weight: 400; }
.sc-drawer .sc-clear:hover { color: var(--sc-gold); }
.sc-drawer .field { display: grid; min-width: 0; gap: 5px; }
.sc-drawer .sc-fields .field:last-child:nth-child(odd) { grid-column: 1 / -1; }
.sc-drawer .sc-label { font-size: 12px; color: #c7dfd5; overflow-wrap: anywhere; }
.sc-drawer .result {
  padding: 0; overflow: hidden; background: var(--sc-deep); border: 1px solid var(--sc-border); border-radius: 10px;
}
.sc-drawer .sc-caption {
  padding: 8px 12px; color: #ccded5; background: #123129;
  border-bottom: 1px solid #28483c; font-size: 12px; font-weight: 600;
}
.sc-drawer .sc-caption svg { color: var(--sc-gold); width: 15px; height: 15px; }
.sc-drawer .sc-hint { color: var(--sc-gold); font-size: 11px; font-weight: 500; }
.sc-drawer .sc-hint::before { content: ""; display: inline-block; margin: 0 6px 2px 0; width: 5px; height: 5px; background: currentColor; transform: rotate(45deg); }
.sc-drawer .sc-ready { color: var(--sc-mint); }
.sc-drawer .sc-preview {
  display: block; width: 100%; height: 140px; padding: 9px 12px 13px; border: none; resize: vertical;
  line-height: 1.8; font-size: 13px; color: #d5e8dd; background: transparent; overflow-wrap: anywhere;
}
.sc-drawer .sc-preview:focus-visible { outline-offset: -2px; }
.sc-drawer .sc-actions { gap: 10px; }
.sc-drawer .sc-transfer { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--sc-border); }
.sc-drawer .sc-transfer > .sc-actions .btn { flex: 1; background: transparent; }
.sc-drawer .sc-transfer .btn[aria-expanded="true"] { color: var(--sc-gold); border-color: #a98c56; }
.sc-drawer .sc-panel {
  display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); padding: 12px; margin-top: 10px;
  border: 1px solid var(--sc-border); background: #102c25; border-radius: 10px;
}
.sc-drawer .sc-json { height: 130px; min-height: 80px; resize: vertical; font: 12px/1.6 ui-monospace, monospace; }
.sc-drawer .sc-strategy { width: 48%; }
.sc-drawer .sc-report { font-size: 12px; color: var(--sc-mint); }
.sc-drawer .sc-report:empty { display: none; }
.sc-drawer .sc-report p { margin-top: 4px; }
.sc-drawer .sc-confirm { display: grid; gap: 12px; padding: 16px; border-radius: 8px; background: #302b20; }
.sc-drawer .sc-editor { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
.sc-drawer .sc-template { height: 210px; min-height: 100px; resize: vertical; line-height: 1.7; }
.sc-drawer .sc-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.sc-drawer .sc-chips .sc-tag { max-width: 100%; color: var(--sc-gold); }
.sc-drawer :is(.sc-error, .sc-chips):empty { display: none; }
.sc-drawer .sc-error { color: #ffb5a6; overflow-wrap: anywhere; }
.sc-drawer .sc-notice { margin-top: 12px; color: var(--sc-gold); font-size: 12px; text-align: center; overflow-wrap: anywhere; }
@container (max-width: 335px) {
  .sc-drawer .sc-item { grid-template-columns: 16px minmax(0, 1fr) auto 13px; gap: 7px; }
  .sc-drawer .sc-summary { display: none; }
  .sc-drawer .sc-filters { grid-template-columns: minmax(0, 1fr) 100px; }
  .sc-drawer .sc-fields { grid-template-columns: minmax(0, 1fr); }
  .sc-drawer .sc-tools { width: 100%; }
  .sc-drawer .sc-title { font-size: 15px; }
}
`;
