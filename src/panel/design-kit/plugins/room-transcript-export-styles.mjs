export const styles = `
.room-transcript-export {
  --ink: #e1eee7;
  --muted: #99b6aa;
  --jade: #79deba;
  --gold: #ebc885;
  --edge: #27483e;
  --paper: #081b18;
  box-sizing: border-box;
  container-type: inline-size;
  color-scheme: dark;
  width: 100%; height: 100%; min-width: 0;
  display: flex; flex-direction: column; gap: 14px;
  padding: 17px 16px 16px;
  overflow: auto; overscroll-behavior: contain;
  background: radial-gradient(ellipse 96% 235px at 12% 0, #16483976, transparent), #0c231e;
  border-inline-start: 1px solid #294e40;
  color: var(--ink);
  font: 13px/1.55 system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-variant-numeric: tabular-nums;
  scrollbar-color: #396657 transparent; scrollbar-width: thin;
}
.room-transcript-export * { box-sizing: border-box; }
.room-transcript-export > * { flex: none; min-width: 0; }
.room-transcript-export [hidden],
.room-transcript-export p:empty { display: none; }
.room-transcript-export :is(h2, h3, dl, dt, dd, p) { padding: 0; margin: 0; }
.room-transcript-export h2 {
  font: 600 19px/1.4 'Songti SC', SimSun, serif; letter-spacing: .07em; color: #f6edd9;
}
.room-transcript-export h3 { color: var(--ink); font: inherit; font-weight: 600; letter-spacing: .04em; }
.room-transcript-export svg {
  display: block; width: 16px; height: 16px; flex: none;
  fill: none; stroke: currentColor; stroke-width: 1.65; stroke-linejoin: round; stroke-linecap: round;
}
.room-transcript-export button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-width: 0; padding: 0; margin: 0;
  background: transparent; box-shadow: none; border: 1px solid transparent; border-radius: 7px;
  font: inherit; color: inherit; white-space: nowrap; cursor: pointer;
}
.room-transcript-export button:disabled { opacity: .46; cursor: default; }
.room-transcript-export :is(button, input, textarea):focus-visible {
  outline: 2px solid var(--gold); outline-offset: 2px;
}
.room-transcript-export .header { display: flex; align-items: center; gap: 12px; }
.room-transcript-export .seal {
  width: 43px; height: 45px; flex: none; display: grid; place-items: center;
  border: 1px solid #a48b54; border-radius: 9px 3px;
  background: linear-gradient(140deg, #295341, #11372d);
  box-shadow: inset 0 0 0 3px #15372f, inset 0 0 0 4px #b9a36b55;
  color: var(--gold);
}
.room-transcript-export .seal svg { width: 25px; height: 25px; stroke-width: 1.45; }
.room-transcript-export .heading { flex: 1; }
.room-transcript-export .eyebrow {
  display: block; margin-bottom: 3px; font: 600 9px/1.4 system-ui, sans-serif;
  letter-spacing: .18em; color: var(--gold);
}
.room-transcript-export .subtle {
  padding: 6px 9px; border-color: #426354; color: #c9e2d6; font-size: 12px;
}
.room-transcript-export .subtle svg { color: var(--jade); width: 14px; height: 14px; }
.room-transcript-export .section-heading { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; }
.room-transcript-export .hint, .room-transcript-export .filename {
  font-size: 11px; color: var(--muted); margin-left: auto;
}
.room-transcript-export textarea {
  display: block; width: 100%; min-width: 0; margin: 0; padding: 10px 12px;
  resize: vertical; overflow: auto; border-radius: 8px; border: 1px solid var(--edge);
  background: var(--paper); color: var(--ink); caret-color: var(--jade);
  font: 12.5px/1.65 ui-monospace, Consolas, monospace;
  white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2;
  scrollbar-color: #396657 transparent; scrollbar-width: thin;
}
.room-transcript-export textarea::placeholder { color: #839f95; opacity: 1; }
.room-transcript-export textarea:focus { border-color: #69b097; outline: 0; }
.room-transcript-export .source { min-height: 84px; height: 108px; }
.room-transcript-export .source[aria-invalid=true] { border-color: #b98d58; }
.room-transcript-export .notice { margin-top: 5px; color: #f2c585; font-size: 12px; }
.room-transcript-export .metrics { display: grid; grid-template-columns: repeat(3, 1fr); }
.room-transcript-export .metric {
  display: flex; justify-content: center; align-items: baseline; flex-wrap: wrap-reverse;
  gap: 0 9px; padding: 0 4px; min-width: 0;
}
.room-transcript-export .metric + .metric { border-left: 1px solid #365b4e; }
.room-transcript-export dt { color: var(--muted); font-size: 12px; }
.room-transcript-export dd { font: 500 22px/1.2 Georgia, serif; color: var(--gold); overflow-wrap: anywhere; }
.room-transcript-export .distribution {
  display: flex; height: 4px; overflow: hidden; margin-top: 11px;
  border-radius: 4px; background: var(--edge);
}
.room-transcript-export .distribution span { flex-basis: 0; }
.room-transcript-export .speakers { margin-top: 11px; }
.room-transcript-export .speakers .hint { margin-left: 0; }
.room-transcript-export .select-all { margin-left: auto; color: var(--jade); font-size: 12px; }
.room-transcript-export .select-all:hover { text-decoration: underline; }
.room-transcript-export .speaker-list {
  display: flex; flex-wrap: wrap; gap: 6px; max-height: 105px; overflow: auto;
  scrollbar-color: #396657 transparent; scrollbar-width: thin;
}
.room-transcript-export .speaker {
  display: flex; align-items: center; gap: 6px; padding: 5px 8px;
  max-width: 100%; min-width: 0; border: 1px solid #33594d; border-radius: 6px;
  background: #15362e; font-size: 12px; cursor: pointer;
}
.room-transcript-export .speaker input { flex: none; margin: 0; width: 13px; height: 13px; cursor: pointer; }
.room-transcript-export .speaker .name { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.room-transcript-export .percent { color: #adccbf; font-size: 11px; }
.room-transcript-export .speaker:has(input:not(:checked)) {
  border-color: var(--edge); background: transparent; color: var(--muted);
}
.room-transcript-export .speaker:hover { border-color: #65a790; }
.room-transcript-export .matches { margin-left: auto; color: var(--jade); font-size: 11.5px; }
.room-transcript-export .search-field { display: flex; align-items: center; position: relative; margin-bottom: 8px; }
.room-transcript-export .search-field svg { position: absolute; left: 10px; color: var(--muted); pointer-events: none; }
.room-transcript-export .keyword {
  width: 100%; min-width: 0; padding: 7px 10px 7px 33px;
  border: 1px solid var(--edge); border-radius: 7px; background: var(--paper);
  color: var(--ink); font: inherit; caret-color: var(--jade);
}
.room-transcript-export .keyword::placeholder { color: #839f95; opacity: 1; }
.room-transcript-export .keyword:focus { border-color: #69b097; outline: 0; }
.room-transcript-export .option:has(:disabled) { color: var(--muted); cursor: default; }
.room-transcript-export .option input:disabled { opacity: .55; cursor: default; }
.room-transcript-export .options {
  display: flex; align-items: center; gap: 8px 24px; flex-wrap: wrap;
  border-bottom: 1px solid var(--edge); padding-bottom: 13px;
}
.room-transcript-export .option { display: flex; align-items: center; gap: 7px; cursor: pointer; font-size: 12px; }
.room-transcript-export .option input {
  appearance: none; width: 29px; height: 17px; margin: 0; padding: 2px;
  background: #39554d; border: 0; border-radius: 10px; cursor: pointer;
}
.room-transcript-export .option input::before {
  content: ''; display: block; width: 13px; height: 13px; border-radius: 50%; background: #b1c8bf;
}
.room-transcript-export .option input:checked { background: #25775f; }
.room-transcript-export .option input:checked::before { transform: translateX(12px); background: #a4f1d0; }
.room-transcript-export .output { display: flex; flex-direction: column; flex: 1 0 auto; }
.room-transcript-export .formats {
  display: grid; grid-template-columns: 1.16fr 1fr .84fr 1.25fr; gap: 3px; padding: 3px;
  background: #071b17; border: 1px solid var(--edge); border-radius: 9px; margin-bottom: 13px;
}
.room-transcript-export .format { color: #acc4bb; font-size: 12px; padding: 7px 2px; gap: 4px; }
.room-transcript-export .format svg { width: 14px; height: 14px; }
.room-transcript-export .format[aria-pressed=true] {
  color: #fff0ca; background: #25473a; border-color: #876f45; font-weight: 600;
}
.room-transcript-export .format[aria-pressed=true] svg { color: var(--gold); }
.room-transcript-export .format[aria-pressed=false]:hover,
.room-transcript-export .subtle:hover, .room-transcript-export .secondary:enabled:hover {
  background: #1d4337; color: #e3fff3;
}
.room-transcript-export .filename { color: #c7af80; }
.room-transcript-export .preview { flex: 1 0 auto; min-height: 148px; color: #cce7db; }
.room-transcript-export .actions { display: grid; grid-template-columns: 1.4fr 1fr; gap: 9px; }
.room-transcript-export .actions button { min-height: 40px; font-weight: 600; }
.room-transcript-export .primary {
  background: linear-gradient(110deg, #f3d494, #d5ae68); color: #1c3027; border-color: #f0ce8a;
}
.room-transcript-export .primary:enabled:hover { background: #f6dca7; }
.room-transcript-export .secondary { border-color: #4c7868; color: #cce9da; }
.room-transcript-export .feedback { grid-column: 1 / -1; font-size: 12px; color: var(--jade); text-align: center; }
@container (max-width: 359px) {
  .room-transcript-export .format svg { display: none; }
}
@container (max-width: 325px) {
  .room-transcript-export .subtle svg { display: none; }
  .room-transcript-export .header { gap: 8px; }
  .room-transcript-export .metric { flex-direction: column-reverse; align-items: center; }
  .room-transcript-export .options { gap: 10px; }
}
@container (max-width: 280px) {
  .room-transcript-export .formats { grid-template-columns: 1fr 1fr; }
}
`;
