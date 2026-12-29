export const styles = `
.ara-drawer {
  --jade: #7ce4b8;
  --gold: #e5c685;
  --dim: #a2bcb1;
  --edge: #29473e;
  --ink: #e9f5ef;
  container: ara / inline-size;
  width: 100%; min-width: 0; max-height: 100%; overflow: auto;
  color: var(--ink); color-scheme: dark;
  background: radial-gradient(ellipse 105% 300px at 0 0, #123d31 0%, transparent 80%), #091a16;
  font: 400 13px/1.5 system-ui, 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  scrollbar-color: #365c50 transparent;
}
.ara-drawer, .ara-drawer * { box-sizing: border-box; }
.ara-drawer :is(h2,h3,p,ul,fieldset) { margin: 0; padding: 0; border: 0; }
.ara-drawer :is(button,textarea) { color: inherit; font: inherit; letter-spacing: normal; }
.ara-drawer button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-width: 0; padding: 0; margin: 0; background: none; border: 0; border-radius: 7px;
  cursor: pointer; user-select: none; text-align: center;
}
.ara-drawer button:disabled { cursor: default; }
.ara-drawer :is(button,textarea):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
.ara-drawer button:active:not(:disabled) { transform: translateY(1px); }
.ara-drawer svg {
  display: block; width: 17px; height: 17px; flex: none; fill: none;
  stroke: currentColor; stroke-width: 1.75; stroke-linejoin: round; stroke-linecap: round;
}
.ara-drawer .drawer-heading {
  display: flex; align-items: center; gap: 10px; padding: 14px 17px;
  background: linear-gradient(90deg, #e4bf70, #866c3a 26%, #29473e 72%) bottom / 100% 1px no-repeat;
}
.ara-drawer .drawer-heading svg { width: 28px; height: 28px; color: var(--gold); stroke-width: 1.35; }
.ara-drawer h2 { font-size: 17px; font-weight: 650; letter-spacing: 1px; color: #fff5df; }
.ara-drawer .local-badge {
  display: inline-flex; gap: 6px; align-items: center; margin-left: auto;
  color: var(--jade); font-size: 11px; white-space: nowrap;
}
.ara-drawer .local-badge::before {
  content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--jade); box-shadow: 0 0 8px #6afcb687;
}
.ara-drawer .drawer-body { min-width: 0; padding: 12px 16px 14px; }
.ara-drawer .task-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 7px; }
.ara-drawer .task-heading h3 { font-size: 13px; color: #d6e6de; font-weight: 600; }
.ara-drawer .text-button { min-height: 24px; gap: 4px; color: var(--dim); font-size: 12px; }
.ara-drawer .text-button svg { width: 14px; height: 14px; }
.ara-drawer .text-button:hover { color: var(--gold); }
.ara-drawer .task-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 7px; }
.ara-drawer .task-option {
  position: relative; justify-content: flex-start; gap: 9px; min-height: 38px;
  padding: 7px 10px; background: #102720; color: #d0e3da; border: 1px solid var(--edge); text-align: left;
}
.ara-drawer .task-option svg { color: #8eb9a9; }
.ara-drawer .task-option:hover { background: #17382d; border-color: #437866; }
.ara-drawer .task-option[aria-pressed=true] {
  background: linear-gradient(105deg,#195540,#12392f); border-color: #58b894; color: #e1fff1;
}
.ara-drawer .task-option[aria-pressed=true] svg { color: var(--jade); }
.ara-drawer .task-option[aria-pressed=true]::after {
  content: ''; position: absolute; top: 5px; right: 5px;
  width: 5px; height: 5px; background: var(--gold); transform: rotate(45deg);
}
.ara-drawer .conditions { display: grid; gap: 8px; margin: 15px 0; }
.ara-drawer .condition { display: grid; grid-template-columns: 80px 1fr; gap: 7px; align-items: center; }
.ara-drawer .condition-label { color: #bcd1c7; }
.ara-drawer .choice-group {
  padding: 3px; display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 3px;
  border-radius: 8px; background: #061310; box-shadow: inset 0 0 0 1px #223d34;
}
.ara-drawer .choice { min-height: 27px; padding: 3px 1px; border-radius: 5px; color: var(--dim); font-size: 12px; }
.ara-drawer .choice:not(:disabled):hover { background: #112d24; color: #def6e9; }
.ara-drawer .choice[aria-pressed=true], .ara-drawer .choice[aria-pressed=true]:hover {
  color: #adf6d6; background: #1a4738; box-shadow: inset 0 0 0 1px #356c58; font-weight: 600;
}
.ara-drawer .choice:disabled:not([aria-pressed=true]) { color: #75887f; }
.ara-drawer .occupancy, .ara-drawer .stepper, .ara-drawer .meter { display: flex; align-items: center; }
.ara-drawer .occupancy { gap: 16px; }
.ara-drawer .meter { flex: 1; gap: 5px; }
.ara-drawer .slot { flex: 1; height: 5px; background: #26463b; border-radius: 3px; }
.ara-drawer .slot[data-used=true] { background: var(--gold); }
.ara-drawer .stepper { background: #0e251e; border: 1px solid var(--edge); border-radius: 7px; }
.ara-drawer .step { width: 32px; height: 29px; color: var(--jade); }
.ara-drawer .step svg { width: 15px; height: 15px; }
.ara-drawer .step:hover:not(:disabled) { background: #1d4538; }
.ara-drawer .step:disabled { color: #556d63; }
.ara-drawer .active-count { min-width: 52px; text-align: center; line-height: 16px; border-inline: 1px solid var(--edge); }
.ara-drawer .advice-card {
  padding: 14px; border: 1px solid transparent; border-radius: 12px;
  background: radial-gradient(ellipse 100% 160px at 12% 0%,#1b503d,transparent 94%) padding-box,
              linear-gradient(#102d24,#0d241e) padding-box,
              linear-gradient(125deg,#b49a61,#426653 54%,#64583b) border-box;
  box-shadow: 0 6px 22px #010e0a38;
}
.ara-drawer .headline { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.ara-drawer .role-label { color: var(--gold); font-weight: 600; font-size: 12px; }
.ara-drawer .primary-role { color: #fff7de; font-size: 20px; line-height: 1.4; font-weight: 650; letter-spacing: .5px; }
.ara-drawer .isolation {
  display: inline-flex; align-items: center; gap: 4px; margin-left: auto; padding: 3px 7px;
  border: 1px solid #426859; border-radius: 6px; font-size: 11px; background: #102a22; color: var(--jade);
}
.ara-drawer .isolation[data-required=true] { color: #ecd196; background: #332f1f; border-color: #796740; }
.ara-drawer .isolation svg { width: 14px; height: 14px; }
.ara-drawer .profile { font-size: 12px; color: #bad4c7; margin: 5px 0 11px; }
.ara-drawer .facts {
  display: grid; grid-template-columns: auto 1fr auto auto; align-items: center; gap: 8px; color: var(--dim);
  font-size: 12px; border-block: 1px solid #a4e9c426; padding: 8px 0;
}
.ara-drawer .facts strong { font-size: 13px; color: var(--ink); font-weight: 600; }
.ara-drawer .facts .concurrency { color: var(--gold); }
.ara-drawer .capacity-label { border-left: 1px solid #49695a; padding-left: 16px; }
.ara-drawer .rules { display: grid; gap: 4px; margin: 11px 0 14px; list-style: none; }
.ara-drawer .rules li { display: flex; gap: 7px; align-items: flex-start; color: #dae7df; font-size: 12.5px; }
.ara-drawer .rules svg { width: 14px; height: 14px; margin-top: 3px; color: var(--jade); stroke-width: 2.3; }
.ara-drawer .card-actions { display: grid; grid-template-columns: 2fr 3fr; gap: 9px; }
.ara-drawer .save-button, .ara-drawer .copy-button { min-height: 37px; padding: 6px; font-weight: 600; }
.ara-drawer .save-button { background: #173b2f; border: 1px solid #467562; color: #d4f6e5; }
.ara-drawer .save-button:hover { background: #21503f; }
.ara-drawer .copy-button { color: #282112; background: linear-gradient(105deg,#eed395,#d7b26e); }
.ara-drawer .copy-button:hover { background: #f4d99a; }
.ara-drawer .copy-button:disabled { opacity: .65; }
.ara-drawer .manual-copy {
  display: block; background: #071b15; width: 100%; resize: vertical; padding: 7px; margin-top: 12px;
  border: 1px solid #427660; border-radius: 6px; font-size: 12px;
}
.ara-drawer .action-status, .ara-drawer .storage-note { color: var(--jade); margin-top: 8px; font-size: 12px; text-align: center; }
.ara-drawer .storage-note { color: var(--gold); }
.ara-drawer .recent { margin-top: 7px; }
.ara-drawer .history-toggle { width: 100%; min-height: 38px; gap: 8px; color: #c5d9d0; }
.ara-drawer .history-toggle:hover { color: var(--ink); }
.ara-drawer .history-toggle svg { color: var(--dim); }
.ara-drawer .history-count { margin-right: auto; font-size: 11px; color: var(--dim); }
.ara-drawer .history-toggle[aria-expanded=true] svg:last-child { transform: rotate(180deg); }
.ara-drawer .history-entry {
  width: 100%; padding: 8px 5px; border-radius: 0; border-top: 1px solid var(--edge); gap: 12px; font-size: 12px;
}
.ara-drawer .history-entry:hover { background: #102d25; }
.ara-drawer .history-description { display: grid; flex: 1; text-align: left; }
.ara-drawer .history-description strong { font-weight: 500; }
.ara-drawer .history-description span, .ara-drawer .history-time { color: var(--dim); font-size: 11px; }
.ara-drawer .restore { color: var(--jade); }
.ara-drawer .empty-history { color: var(--dim); padding: 12px 0; font-size: 12px; text-align: center; }
.ara-drawer .clear-history { display: flex; margin: 5px 0 0 auto; }
@container ara (max-width: 365px) {
  .ara-drawer .drawer-body { padding-inline: 10px; }
  .ara-drawer .drawer-heading { padding-inline: 11px; gap: 7px; }
  .ara-drawer .task-option { padding-inline: 6px; gap: 5px; font-size: 12px; }
  .ara-drawer .condition { grid-template-columns: 66px 1fr; font-size: 12px; gap: 4px; }
  .ara-drawer .choice { font-size: 11px; }
  .ara-drawer .advice-card { padding: 11px; }
  .ara-drawer .headline, .ara-drawer .facts { gap: 5px; }
  .ara-drawer .primary-role { font-size: 17px; }
  .ara-drawer .capacity-label { padding-left: 7px; }
}
@container ara (max-width: 305px) {
  .ara-drawer .task-grid, .ara-drawer .condition { grid-template-columns: 1fr; }
  .ara-drawer .headline, .ara-drawer .drawer-heading { flex-wrap: wrap; }
  .ara-drawer .facts { grid-template-columns: auto 1fr; }
  .ara-drawer .capacity-label { border: 0; padding: 0; }
}
.ara-drawer [hidden], .ara-drawer p:empty { display: none; }
`;
