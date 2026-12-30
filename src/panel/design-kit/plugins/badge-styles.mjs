const sheets = new WeakMap();

const dark = `
  color-scheme: dark;
  --bg:#101514; --card:#191f1e; --subtle:#131918; --inset:#232b29;
  --line:#303b39; --edge:#3e4a47; --text:#eff6f3; --muted:#abbcb6; --hint:#92a69e;
  --jade:#63dab3; --pale:#203c33; --ring:#47c19c; --solid:#087c5a;
  --code-tag:#73d9be; --code-attr:#b2baf6; --code-string:#ebb88c;
  --shadow:0 2px 6px #0002;
`;

const css = `
.sbl-app {
  color-scheme:light;
  --bg:#f5f8f7; --card:#fff; --subtle:#f8faf9; --inset:#f0f4f3;
  --line:#dfe7e4; --edge:#d6e0dc; --text:#182622; --muted:#566a63; --hint:#71827c;
  --jade:#087655; --pale:#e8f7f0; --ring:#16a078; --solid:#087e5b;
  --code-tag:#007a60; --code-attr:#5e579e; --code-string:#9a5025;
  --shadow:0 2px 4px #102f2205,0 4px 14px #102f2203;
  --mono:'SFMono-Regular',Consolas,'Liberation Mono',monospace;
  --space:18px; --pad:22px;
  container:sbl / inline-size; isolation:isolate; min-width:0;
  background:var(--bg); color:var(--text); text-align:left;
  font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;
  -webkit-font-smoothing:antialiased; text-size-adjust:100%;
}
@media(prefers-color-scheme:dark){.sbl-app[data-mode=auto]{${dark}}}
:is([data-theme=dark],.dark) .sbl-app[data-mode=auto],.sbl-app[data-mode=dark]{${dark}}
.sbl-app,.sbl-app *,.sbl-app *::before,.sbl-app *::after{box-sizing:border-box}
.sbl-app [hidden]{display:none!important}
.sbl-app :is(h1,h2,pre,ol,li,button,input){margin:0;padding:0;border:0}
.sbl-app button,.sbl-app input{font:inherit;color:inherit;background:none;min-width:0}
.sbl-app button{
  display:inline-flex;align-items:center;justify-content:center;gap:7px;
  border-radius:8px;cursor:pointer;line-height:1.25;white-space:nowrap;
  font-size:13px;font-weight:550;transition:transform .16s ease,opacity .16s ease;
}
.sbl-app button:disabled{opacity:.42;cursor:not-allowed}
.sbl-app button:not(:disabled):active{transform:translateY(1px)}
.sbl-app :focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.sbl-app svg{display:block;flex:none;max-width:100%;height:auto}
.sbl-app .sbl-icon{width:17px;height:17px}
.sbl-page{max-width:1300px;margin:0 auto;padding:28px 34px 32px;display:grid;grid-template-columns:minmax(0,1fr);gap:var(--space)}
.sbl-header,.sbl-bar,.sbl-brand,.sbl-title,.sbl-heading,.sbl-caption,.sbl-offline,.sbl-background{
  display:flex;align-items:center;min-width:0;
}
.sbl-header,.sbl-bar{justify-content:space-between;gap:12px;flex-wrap:wrap}
.sbl-header{padding-bottom:6px}
.sbl-brand{gap:13px}
.sbl-mark{
  width:46px;height:46px;display:grid;place-items:center;border-radius:14px;
  color:white;background:linear-gradient(135deg,#15a17a,#04654b);
  box-shadow:inset 0 1px 1px #ffffff45,0 4px 10px #07895d21;
}
.sbl-mark .sbl-icon{width:29px;height:29px}
.sbl-title{font-size:26px;line-height:1.3;font-weight:730;letter-spacing:.035em;gap:13px}
.sbl-subtitle{font-size:17px;letter-spacing:-.02em;font-weight:500;color:var(--muted);padding-top:4px}
.sbl-milestone,.sbl-count,.sbl-size,.sbl-index,.sbl-eyebrow{font-family:var(--mono);font-weight:500}
.sbl-milestone,.sbl-count{font-size:12px;background:var(--pale);color:var(--jade);padding:2px 8px;border-radius:6px;line-height:18px}
.sbl-milestone{font-weight:650;letter-spacing:.03em}
.sbl-offline{gap:8px;font-size:13px;color:var(--muted);margin-right:6px}
.sbl-offline::before{content:'';width:7px;height:7px;border-radius:50%;background:#14aa7d;box-shadow:0 0 0 4px #12a77514}
.sbl-app .sbl-theme{background:var(--card);border:1px solid var(--line);width:36px;height:36px;color:var(--muted);border-radius:10px}
.sbl-heading{font-size:16px;letter-spacing:.018em;line-height:24px;font-weight:650;gap:9px}
.sbl-heading .sbl-icon{width:19px;height:19px;color:var(--jade);stroke-width:2}
.sbl-eyebrow{font-size:11px;letter-spacing:.11em;color:var(--hint);margin:2px 0 0 2px}
.sbl-preset-grid{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:10px;margin-top:12px}
.sbl-app .sbl-choice{color:var(--muted);border:1px solid var(--edge);background:var(--card)}
.sbl-preset-grid .sbl-choice{height:56px;border-radius:11px;box-shadow:var(--shadow);border-color:var(--line);padding:0 6px}
.sbl-app .sbl-choice[aria-pressed=true]{color:var(--jade);border-color:var(--ring);background:var(--pale);box-shadow:inset 0 0 0 .4px var(--ring)}
.sbl-workspace{
  display:grid;grid-template-columns:minmax(382px,34.5%) minmax(0,1fr);
  grid-template-areas:'editor preview' 'editor output';gap:var(--space);
}
.sbl-workspace>section,.sbl-tray{
  min-width:0;padding:var(--pad);background:var(--card);border:1px solid var(--line);
  border-radius:16px;box-shadow:var(--shadow);display:flex;flex-direction:column;gap:16px;
}
.sbl-workspace .sbl-editor{grid-area:editor;justify-content:space-between;gap:17px}
.sbl-preview{grid-area:preview}
.sbl-output{grid-area:output}
.sbl-app .sbl-plain{color:var(--muted);font-weight:500;gap:5px;min-height:26px}
.sbl-plain .sbl-icon{width:15px;height:15px}
.sbl-app [data-action=copy-markdown]{color:var(--jade);margin-right:3px}
.sbl-app [data-action=copy-markdown] .sbl-icon{width:19px;height:19px}
.sbl-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.sbl-field{display:flex;flex-direction:column;gap:8px;min-width:0}
.sbl-caption{font-weight:560;line-height:20px;gap:7px;font-size:13px}
.sbl-english{font-size:12px;color:var(--hint);font-weight:400;letter-spacing:.01em}
.sbl-input-box{
  height:40px;border:1px solid var(--edge);border-radius:8px;display:flex;align-items:center;
  padding:0 12px;gap:9px;min-width:0;background:var(--subtle);
}
.sbl-input-box:focus-within{border-color:var(--ring);box-shadow:0 0 0 3px #16a07817}
.sbl-app .sbl-input{width:100%;height:100%;outline:none;font-size:14px;font-weight:500}
.sbl-input[aria-invalid=true]{color:#cf5155}
.sbl-app .sbl-picker{width:21px;height:21px;flex:none;cursor:pointer;outline-offset:3px;border-radius:5px;overflow:hidden}
.sbl-picker::-webkit-color-swatch-wrapper{padding:0}
.sbl-picker::-webkit-color-swatch{border:1px solid #0001;border-radius:5px}
.sbl-picker::-moz-color-swatch{border:1px solid #0001;border-radius:5px}
.sbl-picker+.sbl-input{font:13px var(--mono);letter-spacing:.025em}
.sbl-icons,.sbl-styles,.sbl-palettes{display:grid;gap:7px;grid-template-columns:repeat(9,minmax(0,1fr))}
.sbl-icons .sbl-choice{height:36px;border-color:var(--line)}
.sbl-styles{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.sbl-styles .sbl-choice{flex-direction:column;gap:8px;height:65px;font-size:12px;font-weight:500}
.sbl-sample{
  display:block;width:34px;height:13px;border-radius:2px;
  background:linear-gradient(90deg,#44535b 50%,#18a17a 50%);
}
[data-style=rounded] .sbl-sample{border-radius:12px}
[data-style=jade] .sbl-sample{border-radius:3px;width:30px;height:10px;outline:1px solid #18a17a;outline-offset:1px}
[data-style=outline] .sbl-sample{border-radius:3px;border:1px solid #159976;background:linear-gradient(90deg,#66708516 48%,#159976 48% 52%,#15997612 52%)}
.sbl-palette-name{font-size:12px;color:var(--jade);font-weight:500}
.sbl-palettes{grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
.sbl-palettes .sbl-choice,.sbl-palettes .sbl-choice[aria-pressed=true]{height:36px;border:1.5px solid transparent;padding:2px;background:transparent}
.sbl-palettes .sbl-choice[aria-pressed=true]{border-color:var(--ring)}
.sbl-swatch{
  display:grid;place-items:center;width:100%;height:100%;border-radius:5px;
  background:linear-gradient(115deg,var(--sbl-secondary) 38%,var(--sbl-primary) 39%);
}
.sbl-swatch .sbl-icon{opacity:0;color:white;stroke-width:3;width:16px;height:16px}
[aria-pressed=true]>.sbl-swatch .sbl-icon{opacity:1}
.sbl-size{font-size:12px;letter-spacing:0;color:var(--hint);margin-left:3px}
.sbl-app .sbl-action,.sbl-app .sbl-primary{min-height:36px;padding:0 14px;border:1px solid var(--edge)}
.sbl-app .sbl-primary{background:var(--solid);border-color:var(--solid);color:white;box-shadow:0 2px 4px #0b825818}
.sbl-app .sbl-primary .sbl-icon{stroke-width:2}
.sbl-segments{display:flex;gap:2px;padding:3px;border-radius:9px;background:var(--inset)}
.sbl-segments .sbl-choice,.sbl-segments .sbl-choice[aria-pressed=true]{height:28px;padding:0 11px;border:none;background:none;font-size:12px;border-radius:6px}
.sbl-segments .sbl-choice[aria-pressed=true]{background:var(--card);box-shadow:0 1px 4px #102f2219;font-weight:650}
.sbl-canvas{
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));border-radius:11px;overflow:hidden;
  flex:1;min-height:168px;
}
.sbl-day,.sbl-night{
  display:grid;grid-template-columns:minmax(0,1fr);align-items:center;position:relative;min-width:0;padding:36px 18px 22px;
  background-color:#fcfefd;color:#63736f;
  background-image:radial-gradient(#dce5e1 .8px,transparent .9px);background-size:15px 15px;
  box-shadow:inset 0 0 0 1px var(--line);border-radius:11px 0 0 11px;
}
.sbl-night{
  background-color:#0d1117;color:#a5b0bc;background-image:radial-gradient(#242d37 .8px,transparent .9px);
  box-shadow:inset 0 0 0 1px #ffffff0d;border-radius:0 11px 11px 0;
}
.sbl-background{position:absolute;top:14px;left:16px;gap:6px;font-size:12px;font-weight:500;line-height:16px}
.sbl-background .sbl-icon{width:15px;height:15px}
.sbl-screen{min-width:0;display:flex;align-items:center;justify-content:center}
.sbl-code{
  flex:1 0 126px;min-width:0;height:126px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;
  color:var(--muted);background:var(--subtle);font:12px/1.72 var(--mono);tab-size:2;scrollbar-width:thin;
  scrollbar-color:var(--edge) transparent;
}
.sbl-app .sbl-code{border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.sbl-code .sbl-tag{color:var(--code-tag);font-weight:600}
.sbl-code .sbl-attr{color:var(--code-attr)}
.sbl-code .sbl-literal{color:var(--code-string)}
.sbl-strip{
  display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;min-height:70px;min-width:0;
  background:var(--subtle);border:1px dashed var(--edge);border-radius:10px;
  font-size:13px;color:var(--hint);text-align:center;padding:12px;
}
.sbl-app .sbl-list{list-style:none;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px}
.sbl-app .sbl-list:empty{display:none}
.sbl-app .sbl-row{display:flex;align-items:center;gap:2px;border:1px solid var(--line);border-radius:10px;padding:4px 8px}
.sbl-app .sbl-edit{flex:1;justify-content:start;min-height:36px;display:grid;grid-template-columns:24px minmax(0,1fr);padding:0 6px;gap:7px;margin-right:6px}
.sbl-index{font-size:12px;color:var(--hint)}
.sbl-app .sbl-control{width:30px;height:30px;color:var(--muted);flex:none}
.sbl-control .sbl-icon{width:16px;height:16px}
.sbl-status{
  position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:1;max-width:90%;
  padding:10px 18px;border-radius:10px;background:var(--text);color:var(--card);box-shadow:var(--shadow);
  text-align:center;font-size:13px;pointer-events:none;
}
@media(hover:hover){
  .sbl-app :is(.sbl-choice,.sbl-action,.sbl-theme):not(:disabled):hover{border-color:var(--ring);color:var(--jade)}
  .sbl-app .sbl-primary:not(:disabled):hover{background:#056648;border-color:#056648}
  .sbl-app .sbl-plain:hover{color:var(--jade)}
  .sbl-preset-grid .sbl-choice:hover{transform:translateY(-2px)}
  .sbl-app :is(.sbl-control,.sbl-edit):not(:disabled):hover{background:var(--pale);color:var(--jade)}
  .sbl-app :is([data-action=trash],[data-action=clear]):not(:disabled):hover{color:#d14350;background:#e9465014}
}
@media(prefers-reduced-motion:reduce){
  .sbl-app button{transition:none;transform:none!important}
}
@container sbl (min-width:1031px) and (max-width:1210px){
  .sbl-output .sbl-heading{display:none}
}
@container sbl (max-width:1160px){
  .sbl-page{--pad:18px;--space:14px;padding:22px}
  .sbl-workspace{grid-template-columns:356px minmax(0,1fr)}
  .sbl-preset-grid{gap:7px}
  .sbl-segments .sbl-choice,.sbl-segments .sbl-choice[aria-pressed=true]{padding:0 8px}
  .sbl-bar{gap:9px}
}
@container sbl (max-width:1030px){
  .sbl-preset-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
  .sbl-preset-grid .sbl-choice{height:46px}
  .sbl-output>.sbl-bar>.sbl-bar{flex-grow:1}
}
@container sbl (max-width:905px){
  .sbl-workspace{grid-template-columns:minmax(0,1fr);grid-template-areas:'preview' 'editor' 'output'}
  .sbl-workspace .sbl-editor{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 24px;align-items:end}
  .sbl-editor>.sbl-bar,.sbl-editor>.sbl-pair:last-child{grid-column:1/-1}
  .sbl-canvas{min-height:150px}
  .sbl-page{padding:18px}
  .sbl-icons{gap:4px}
}
@container sbl (max-width:710px){
  .sbl-page{--pad:16px;--space:13px;padding:16px}
  .sbl-workspace .sbl-editor{display:flex;align-items:stretch;gap:15px}
  .sbl-app .sbl-list{grid-template-columns:minmax(0,1fr)}
  .sbl-title{font-size:22px;flex-direction:column;align-items:flex-start;gap:1px}
  .sbl-subtitle{font-size:12px;padding:0;letter-spacing:0}
  .sbl-brand{gap:10px}
  .sbl-mark{width:42px;height:42px}
  .sbl-heading{font-size:15px;gap:7px}
  .sbl-output>.sbl-bar{display:grid;grid-template-columns:minmax(0,1fr)}
  .sbl-canvas{min-height:140px}
}
@container sbl (max-width:545px){
  .sbl-page{padding:14px 12px;--pad:14px}
  .sbl-preset-grid{grid-template-columns:repeat(2,minmax(0,1fr));margin-top:8px}
  .sbl-offline{font-size:12px;margin:0}
  .sbl-size{font-size:11px}
  .sbl-header{padding-bottom:1px}
  .sbl-app .sbl-action,.sbl-app .sbl-primary{padding:0 10px;gap:5px;font-size:12px}
  .sbl-preview>.sbl-bar>.sbl-bar{width:100%}
  .sbl-preview>.sbl-bar{display:grid;grid-template-columns:minmax(0,1fr)}
  .sbl-canvas{min-height:120px}
  .sbl-day,.sbl-night{padding:34px 10px 16px}
  .sbl-background{left:10px;top:10px;font-size:11px}
  .sbl-app .sbl-code{padding:11px}
  .sbl-tray>.sbl-bar>.sbl-bar{width:100%}
  .sbl-pair{gap:10px}
  .sbl-input-box{padding:0 9px;gap:6px}
  .sbl-styles,.sbl-palettes{gap:5px}
  .sbl-tray,.sbl-workspace>section{gap:12px}
}
@container sbl (max-width:375px){
  .sbl-output>.sbl-bar>.sbl-bar:first-child{flex-direction:column;align-items:stretch}
  .sbl-output .sbl-choice{flex:1}
  .sbl-app [data-action=copy-markdown]{flex-basis:100%;min-height:34px;background:var(--pale);margin:0}
  .sbl-output .sbl-action,.sbl-output .sbl-primary{flex:1}
  .sbl-app [data-action=clear]{font-size:12px}
  .sbl-offline{display:none}
  .sbl-icons{grid-template-columns:repeat(5,minmax(0,1fr))}
  .sbl-styles{grid-template-columns:repeat(2,minmax(0,1fr))}
  .sbl-styles .sbl-choice{height:50px}
  .sbl-palettes{gap:2px}
  .sbl-pair{grid-template-columns:minmax(0,1fr)}
  .sbl-canvas{grid-template-columns:minmax(0,1fr)}
  .sbl-day,.sbl-night{min-height:96px;border-radius:0}
  .sbl-app .sbl-edit{grid-template-columns:minmax(0,1fr);padding:0}
  .sbl-index{display:none}
}
`;

export function injectBadgeStyles(doc) {
  let sheet = sheets.get(doc);
  if (!sheet) {
    const style = doc.createElement('style');
    style.setAttribute('data-svg-badge-shield-lab', '');
    style.textContent = css;
    doc.head.append(style);
    sheet = { style, count: 0 };
    sheets.set(doc, sheet);
  }
  sheet.count++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--sheet.count === 0) {
      sheet.style.remove();
      sheets.delete(doc);
    }
  };
}
