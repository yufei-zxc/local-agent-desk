import { buildSafetySuffix, normalizeWordLists, preflight, preflightPair, redact } from './preflight-core.mjs';

const LABELS = {
  assignment: '敏感赋值', credential: '凭证标记', pemBlock: '私钥标识', path: '用户目录',
  slash: '密集斜杠', entropy: '高熵长串', license: '受限协议词', watch: '自定义关注词',
};
const REVIEW = new Set(['slash', 'entropy', 'license', 'watch']);
const LIST_LIMIT = 80;
const HINT = '复制时自动脱敏，需复核的内容会保留原文。';

const ICONS = {
  shield: 'M12 2 21 6v5c0 5-4 9-9 11-5-2-9-6-9-11V6z M7.5 11.7l3.2 3.2 6-6.4',
  scan: 'M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4 M2 12h20m-14 3h5',
  list: 'M3 6l2 2 4-4m3 2h9M3 14l2 2 4-4m3 2h9M12 20h6',
  copy: 'M9 8h11v13H9z M15 5V3H4v13h2',
  plus: 'M5 12h14M12 5v14',
  clear: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
};

const STYLES = `
.gpm {
  --ink:#e6f4ee; --muted:#9ab8ad; --gold:#e9ca86; --mint:#68e6b4;
  --line:#22493d; --well:#081e19; --panel:#0c2821;
  box-sizing:border-box; width:100%; min-width:0; padding:16px; color:var(--ink);
  background:radial-gradient(ellipse at 8% 0%,#164234 0,transparent 42%),#061b16;
  border:1px solid #285045; border-radius:14px; color-scheme:dark; isolation:isolate;
  font:13px/1.55 system-ui,'Microsoft YaHei UI',sans-serif; text-align:left;
  display:flex; flex-direction:column; gap:12px; container-type:inline-size;
}
.gpm *, .gpm *::before, .gpm *::after { box-sizing:border-box }
.gpm [hidden] { display:none!important }
.gpm :is(h2,h3,p,ul) { margin:0; padding:0; color:inherit }
.gpm .between, .gpm .gp-row { display:flex; align-items:center; gap:8px; min-width:0 }
.gpm .between { justify-content:space-between; flex-wrap:wrap }
.gpm .muted { color:var(--muted); font-size:12px }
.gpm .gp-header { padding:1px 1px 3px }
.gpm .gp-mark {
  width:37px; height:40px; display:grid; place-items:center; color:var(--gold);
  background:linear-gradient(145deg,#204d3d,#0b271f); border:1px solid #897849;
  border-radius:10px 10px 15px 15px; box-shadow:inset 0 0 0 3px #102e25;
}
.gpm svg { display:block; width:16px; height:16px; flex:none; fill:none; stroke:currentColor;
  stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round }
.gpm .gp-mark svg { width:24px; height:24px }
.gpm h2 { font:650 17px/1.45 system-ui,sans-serif; letter-spacing:.04em }
.gpm .gp-kicker { color:var(--gold); font:600 10px/1.6 ui-monospace,monospace; letter-spacing:.18em }
.gpm .gp-local { font-size:12px; color:var(--mint); gap:6px }
.gpm .gp-local::before { content:''; width:6px; height:6px; background:currentColor;
  border-radius:50%; box-shadow:0 0 0 4px #59dda018 }
.gpm .field, .gpm .result { margin:0; padding:0; display:block; min-width:0;
  background:var(--panel); border:1px solid var(--line); border-radius:11px; overflow:hidden }
.gpm .field:focus-within { border-color:#478971 }
.gpm .btn {
  appearance:none; margin:0; padding:9px 12px; min-height:38px; border-radius:8px;
  border:1px solid transparent; background:transparent; color:var(--ink); box-shadow:none;
  font:600 13px/1.45 system-ui,sans-serif; display:inline-flex; align-items:center;
  justify-content:center; gap:6px; cursor:pointer; white-space:nowrap;
}
.gpm .btn-primary { background:linear-gradient(115deg,#efd69a,#d9b66a); color:#14271c }
.gpm .btn-secondary { background:#103d30; color:#a2f3d3; border-color:#35795e }
.gpm .btn-small { min-height:30px; padding:4px 6px; font-size:12px; color:var(--muted); font-weight:500 }
.gpm .btn-small svg { width:14px; height:14px }
.gpm .btn:disabled { cursor:default; opacity:.5 }
.gpm .btn:enabled:hover { filter:brightness(1.13) }
.gpm .btn-small:enabled:hover { background:#21463b; color:var(--ink) }
.gpm :is(.btn,summary):focus-visible { outline:2px solid var(--gold); outline-offset:-2px }
.gpm .gp-modes { background:var(--well); border:1px solid var(--line); padding:3px; gap:2px; border-radius:10px }
.gpm .gp-modes .btn { padding:4px 16px; min-height:26px; border-radius:6px; font-weight:600 }
.gpm .gp-modes .btn[aria-pressed=true] { color:var(--mint); background:#194d3d; border-color:#347459 }
.gpm .gp-options[aria-expanded=true] { color:var(--gold) }
.gpm .gp-options::after { content:'⌄'; line-height:1; transform:translateY(-2px) }
.gpm .gp-options[aria-expanded=true]::after { transform:rotate(180deg) translateY(-2px) }
.gpm .gp-dictionary { padding:12px; display:grid; grid-template-columns:1fr 1fr; gap:9px }
.gpm .gp-dictionary label { min-width:0; font-size:12px; color:var(--gold) }
.gpm .gp-dictionary .control { margin-top:5px; min-height:60px; height:76px; padding:7px;
  border:1px solid var(--line); border-radius:7px; font-size:12px }
.gpm .gp-dictionary .muted { grid-column:1/-1 }
.gpm .gp-tabs { border-bottom:1px solid var(--line); padding:0 6px; gap:0 }
.gpm .gp-tabs .gp-row { gap:0 }
.gpm .gp-tab { font-size:13px; padding:10px 8px; color:var(--muted); border:0; border-radius:0 }
.gpm .gp-tab[aria-pressed=true] { color:var(--gold); box-shadow:inset 0 -2px var(--gold) }
.gpm .gp-badge { padding:0 5px; min-width:18px; color:#f7d68e; background:#453b24; border-radius:5px; font-size:11px }
.gpm .control {
  display:block; margin:0; padding:12px 13px; width:100%; height:clamp(140px,22vh,212px);
  resize:vertical; min-height:104px; border:0; border-radius:0; background:#061b16;
  box-shadow:none; color:var(--ink); font:13px/1.75 ui-monospace,monospace; tab-size:2;
  overflow-wrap:anywhere; caret-color:var(--gold); scrollbar-color:#467762 transparent;
}
.gpm .control:focus { outline:1px solid #448366; outline-offset:-1px }
.gpm .control::placeholder { color:#82a298; opacity:1 }
.gpm .control[readonly] { color:#b3efd5; background:#09211b }
.gpm .gp-stage { padding:7px 13px 0; font-size:12px; color:var(--mint); background:#061b16 }
.gpm .gp-stage:not([hidden]) + .control { padding-top:6px; height:clamp(86px,14vh,145px); min-height:76px }
.gpm .gp-stage + .control + .gp-stage { border-top:1px dashed var(--line) }
.gpm .gp-summary { font-size:12px; height:172px; border-top:1px solid var(--line) }
.gpm .gp-meta { padding:7px 12px; border-top:1px solid var(--line); font-variant-numeric:tabular-nums; gap:4px }
.gpm .gp-section { padding:12px 13px }
.gpm .gp-section + .gp-section { border-top:1px solid var(--line) }
.gpm h3 { font:600 14px/1.5 system-ui,sans-serif }
.gpm h3 svg { color:var(--gold) }
.gpm .gp-status { font-size:12px; font-variant-numeric:tabular-nums; color:var(--muted) }
.gpm [data-tone=good] { color:var(--mint) }
.gpm [data-tone=warn] { color:var(--gold) }
.gpm .gp-hint { margin-top:8px }
.gpm .gp-hits { margin-top:8px; list-style:none; max-height:144px; overflow:auto; scrollbar-color:#467762 transparent }
.gpm .gp-hit { display:grid; grid-template-columns:5em 1fr auto auto; align-items:center; gap:9px;
  min-height:32px; font-size:12px; border-top:1px solid #204137 }
.gpm .gp-hit:first-child { border:0 }
.gpm .gp-hit[data-stage] { grid-template-columns:auto 1fr auto auto }
.gpm .gp-mask { font:12px/1.3 ui-monospace,monospace; color:#8cafa2; letter-spacing:.05em }
.gpm .gp-check { margin-top:8px; font-size:13px; gap:3px }
.gpm .gp-check > span:first-child::before { content:''; display:inline-block; width:5px;
  height:5px; border:1px solid #8bb6a6; transform:rotate(45deg); margin:0 10px 2px 4px }
.gpm details { margin:0; padding:0 13px; border-top:1px solid var(--line); background:var(--well) }
.gpm summary { cursor:pointer; color:var(--gold); font-size:12px; padding:9px 0 }
.gpm summary::marker { color:#bca265 }
.gpm details .control { padding:8px; height:148px; font-size:12px; border:1px solid var(--line); border-radius:6px }
.gpm details .btn { margin:3px 0 6px }
.gpm .gp-actions { display:grid; grid-template-columns:1.1fr 1fr; gap:9px }
.gpm .gp-feedback { text-align:center; margin-top:-4px; overflow-wrap:anywhere }
@container (max-width:320px) {
  .gpm .gp-actions { grid-template-columns:1fr }
  .gpm .gp-mask { display:none }
  .gpm .gp-hit, .gpm .gp-hit[data-stage] { grid-template-columns:auto 1fr auto }
  .gpm .gp-dictionary { grid-template-columns:1fr }
  .gpm .gp-tab { padding:10px 5px; font-size:12px }
}
`;

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const listeners = [];
  const edited = new Set();
  let disposed = false;
  let copyId = 0;
  let dual = false;
  let lists = normalizeWordLists();

  function el(tag, classes, text) {
    const node = doc.createElement(tag);
    if (classes) node.className = classes;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function group(classes, ...children) {
    const node = el('div', classes);
    node.append(...children);
    return node;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    const path = doc.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }
  function on(node, type, fn) {
    node.addEventListener(type, fn);
    listeners.push(() => node.removeEventListener(type, fn));
  }
  function button(label, classes, action, glyph) {
    const node = el('button', `btn ${classes}`);
    node.type = 'button';
    if (glyph) node.append(icon(glyph));
    node.append(el('span', '', label));
    on(node, 'click', action);
    return node;
  }
  function area(label, readOnly) {
    const node = el('textarea', 'control');
    node.setAttribute('aria-label', label);
    node.setAttribute('autocomplete', 'off');
    node.setAttribute('autocorrect', 'off');
    node.setAttribute('autocapitalize', 'off');
    node.spellcheck = false;
    node.readOnly = readOnly;
    return node;
  }
  function section(glyph, title, status, ...children) {
    const heading = el('h3', 'gp-row');
    heading.append(icon(glyph), el('span', '', title));
    const node = el('section', 'gp-section');
    node.append(group('between', heading, status), ...children);
    return node;
  }

  const panel = el('section', 'gpm');
  panel.setAttribute('aria-label', '门禁与脱敏预检');
  const brand = group('gp-row', group('gp-mark', icon('shield')),
    group('', el('div', 'gp-kicker', 'GATE / PREFLIGHT'), el('h2', '', '门禁与脱敏预检')));
  const header = group('between gp-header', brand, el('span', 'gp-row gp-local', '本地实时'));

  const singleMode = button('单稿', 'btn-small', () => changeMode(false));
  const pairMode = button('双阶段', 'btn-small', () => changeMode(true));
  const modes = group('gp-row gp-modes', singleMode, pairMode);
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '体检模式');
  const allow = area('复核放行词', false);
  const watch = area('自定义关注词', false);
  allow.placeholder = '完整斜杠串或协议名';
  watch.placeholder = '要关注的纯文本';
  const allowLabel = el('label', '', '复核放行词');
  const watchLabel = el('label', '', '自定义关注词');
  allowLabel.append(allow);
  watchLabel.append(watch);
  const dictionary = group('field gp-dictionary', allowLabel, watchLabel,
    el('p', 'muted', '每行一词，自动去重。放行仅限斜杠串和协议词，关注词区分大小写。含敏感值或路径的行会被忽略。'));
  dictionary.hidden = true;
  const toggleWords = button('本地词表', 'btn-small gp-options', () => {
    dictionary.hidden = !dictionary.hidden;
    toggleWords.setAttribute('aria-expanded', String(!dictionary.hidden));
  }, 'list');
  const wordCount = el('span', 'gp-badge');
  toggleWords.append(wordCount);
  toggleWords.setAttribute('aria-expanded', 'false');

  const source = area('待派发提示词', false);
  const second = area('第 2 轮验收', false);
  const firstLabel = el('div', 'gp-stage', '第 1 轮派发');
  const secondLabel = el('div', 'gp-stage', '第 2 轮验收');
  second.placeholder = '至少 8 个有效字符，写明验收动作和目标，如逐项核对交付清单并报告测试结果。';
  const preview = area('脱敏预览', true);
  const report = area('双阶段摘要报告', true);
  report.className = 'control gp-summary';
  const editTab = button('原始提示词', 'gp-tab', () => switchView(false));
  const previewTab = button('脱敏预览', 'gp-tab', () => switchView(true));
  const badge = el('span', 'gp-badge');
  previewTab.append(badge);
  const clear = button('清空', 'btn-small', () => {
    source.value = '';
    if (dual) {
      second.value = '';
      edited.add('secondText');
    }
    changed('text');
    switchView(false);
    source.focus();
  }, 'clear');
  const stats = el('span');
  const saveStatus = el('span', '', typeof api.storage?.write === 'function' ? '草稿脱敏保存' : '仅本次使用');
  const replacements = el('span');
  const field = group('field', group('between gp-tabs', group('gp-row', editTab, previewTab), clear),
    firstLabel, source, secondLabel, second, preview, report, group('between muted gp-meta', stats, saveStatus, replacements));

  const riskStatus = el('span', 'gp-status');
  riskStatus.setAttribute('aria-live', 'polite');
  const hint = el('p', 'muted gp-hint');
  const list = el('ul', 'gp-hits');
  const gates = el('span', 'gp-status');
  const round = el('span', 'gp-status');
  const guard = el('span', 'gp-status');
  const roundHelp = el('p', 'muted gp-hint', '第 2 轮需写明验收动作和目标，至少 8 个有效字符，客套语不计。');
  const details = el('details');
  const suffix = area('安全加固后缀', true);
  suffix.value = buildSafetySuffix();
  details.append(el('summary', '', '查看安全加固后缀'), suffix,
    button('仅复制后缀', 'btn-small', () => copy(suffix, '已复制安全加固后缀。'), 'copy'));
  const result = group('result', section('scan', '风险扫描', riskStatus, list, hint),
    section('list', '门禁自检', gates,
      group('between gp-check', el('span', '', '第 2 轮实质验收'), round),
      group('between gp-check', el('span', '', '禁止常驻或关闭临时服务'), guard), roundHelp), details);

  const append = button('追加后缀并复制', 'btn-secondary', () => {
    if (!source.value.includes(suffix.value)) {
      source.value += `\n\n${suffix.value}`;
      changed('text');
    }
    switchView(true);
    copy(preview, '已复制含安全后缀的脱敏稿。');
  }, 'plus');
  const copyReport = button('复制双阶段摘要', 'btn-secondary', () => copy(report, '已复制脱敏摘要。'), 'list');
  const copyDraft = button('复制脱敏稿', 'btn-primary', () => copy(preview, '已复制脱敏稿。'), 'copy');
  const feedback = el('p', 'muted gp-feedback', HINT);
  feedback.setAttribute('role', 'status');
  panel.append(el('style', '', STYLES), header, group('between', modes, toggleWords), dictionary,
    field, result, group('gp-actions', append, copyReport, copyDraft), feedback);
  root.append(panel);

  function setMode(pair) {
    dual = pair;
    singleMode.setAttribute('aria-pressed', String(!dual));
    pairMode.setAttribute('aria-pressed', String(dual));
    source.setAttribute('aria-label', dual ? '第 1 轮派发' : '待派发提示词');
    source.placeholder = dual ? '输入任务、交付物和执行约束…' : '粘贴或输入提示词，自动扫描风险并检查门禁约束…';
    append.hidden = details.hidden = dual;
    copyReport.hidden = !dual;
    switchView(false);
  }

  function changeMode(pair) {
    if (dual === pair) return;
    setMode(pair);
    changed('mode');
  }

  function switchView(showPreview) {
    source.hidden = saveStatus.hidden = showPreview;
    firstLabel.hidden = secondLabel.hidden = second.hidden = !dual || showPreview;
    report.hidden = !dual || !showPreview;
    preview.hidden = replacements.hidden = !showPreview;
    editTab.setAttribute('aria-pressed', String(!showPreview));
    previewTab.setAttribute('aria-pressed', String(showPreview));
  }

  function status(node, text, tone) {
    node.textContent = text;
    node.setAttribute('data-tone', tone);
  }

  function render() {
    const result = dual ? preflightPair(source.value, second.value, lists) : preflight(source.value, lists);
    const { findings, gates: check, preview: safe } = result;
    const empty = !source.value.trim() && !(dual && second.value.trim());
    preview.value = dual ? `【第 1 轮派发】\n${safe.first}\n\n【第 2 轮验收】\n${safe.second}` : safe.text;
    report.value = result.summary ?? '';
    const wordTotal = lists.allowlist.length + lists.watchWords.length;
    wordCount.hidden = !wordTotal;
    wordCount.textContent = String(wordTotal);
    badge.hidden = !safe.count;
    badge.textContent = String(safe.count);
    stats.textContent = `${dual ? '合计 ' : ''}${check.chars} 字符 · 约 ${check.tokens} Token`;
    replacements.textContent = `已替换 ${safe.count} 处`;
    clear.disabled = !source.value && !(dual && second.value);
    copyDraft.disabled = empty;
    append.disabled = dual || empty;
    copyReport.disabled = !dual || empty;

    const total = findings.length;
    const breakdown = total ? `${safe.count} 处脱敏 · ${total - safe.count} 项需复核` : '未发现风险';
    const summary = dual ? `总风险 ${total} 项 · ${breakdown}` : breakdown;
    status(riskStatus, empty ? '待输入' : summary, empty ? '' : total ? 'warn' : 'good');
    list.replaceChildren();
    list.hidden = !total;
    for (const { type, line, masked, stage } of findings.slice(0, LIST_LIMIT)) {
      const row = el('li', 'gp-hit');
      if (stage) row.setAttribute('data-stage', String(stage));
      const location = stage ? `第 ${stage} 轮 · 第 ${line} 行` : `第 ${line} 行`;
      const action = el('span');
      const review = REVIEW.has(type);
      status(action, review ? '需复核' : '已脱敏', review ? 'warn' : 'good');
      row.append(el('span', 'muted', location), el('span', '', LABELS[type]),
        el('span', 'gp-mask', masked), action);
      list.append(row);
    }
    hint.hidden = total > 0 && total <= LIST_LIMIT;
    hint.textContent = total > LIST_LIMIT ? `仅显示前 ${LIST_LIMIT} 项，脱敏已覆盖全文。`
      : '检查敏感值、用户路径、可疑长串与受限协议词。';

    const passed = Number(check.secondRound) + Number(check.serviceGuard);
    status(gates, `${passed} / 2`, passed === 2 ? 'good' : '');
    roundHelp.hidden = !dual || empty || check.secondRound;
    for (const [node, ok] of [[round, check.secondRound], [guard, check.serviceGuard]]) {
      const verdict = dual && node === round ? (ok ? '通过' : '未通过') : (ok ? '已包含' : '待补充');
      status(node, empty ? '待检查' : verdict, empty ? '' : ok ? 'good' : 'warn');
    }

    // 兼容单稿的 { text } 存储格式；双阶段草稿独立保存，不从展示文本反向拆分。
    const draft = { text: dual ? safe.first : safe.text };
    if (dual) draft.mode = 'dual';
    if (second.value) draft.secondText = dual ? safe.second : redact(second.value).text;
    if (lists.allowlist.length) draft.allowlist = lists.allowlist;
    if (lists.watchWords.length) draft.watchWords = lists.watchWords;
    return draft;
  }

  async function copy(field, message) {
    const id = ++copyId;
    let copied = false;
    try {
      if (typeof api.copy === 'function') copied = (await api.copy(field.value)) !== false;
    } catch { /* 宿主拒绝时改用手动复制。 */ }
    if (disposed || id !== copyId) return;
    if (!copied) {
      if (field === preview || field === report) switchView(true);
      else details.open = true;
      field.focus();
      field.select();
      message = '已选中文本，请手动复制。';
    }
    feedback.textContent = message;
    try { await api.toast?.(message); } catch { /* 抽屉内已有反馈。 */ }
  }

  // 串行写入；慢存储只保留一份待写的最新脱敏稿。
  let writing = false;
  let pending;
  async function save(draft) {
    if (typeof api.storage?.write !== 'function') return;
    pending = draft;
    if (writing) return;
    writing = true;
    while (!disposed && pending) {
      const value = pending;
      pending = undefined;
      try {
        const result = api.storage.write(value);
        if (result?.then) await result;
        if (!disposed) saveStatus.textContent = '草稿脱敏保存';
      } catch {
        if (!disposed) saveStatus.textContent = '草稿未保存';
      }
    }
    writing = false;
  }

  function changed(key) {
    edited.add(key);
    copyId++;
    feedback.textContent = HINT;
    save(render());
  }

  async function restore() {
    try {
      let draft = api.storage?.read?.({ text: '' });
      if (draft?.then) draft = await draft;
      if (disposed || !draft || typeof draft !== 'object') return;
      // 迟到的读取只填充用户还没动过的字段，输入新稿时也能恢复原来的词表。
      lists = normalizeWordLists({
        allowlist: edited.has('allowlist') ? allow.value : draft.allowlist,
        watchWords: edited.has('watchWords') ? watch.value : draft.watchWords,
      });
      if (!edited.has('allowlist')) allow.value = lists.allowlist.join('\n');
      if (!edited.has('watchWords')) watch.value = lists.watchWords.join('\n');
      if (!edited.has('text') && typeof draft.text === 'string') source.value = redact(draft.text).text;
      if (!edited.has('secondText') && typeof draft.secondText === 'string') second.value = redact(draft.secondText).text;
      if (!edited.has('mode') && draft.mode === 'dual') setMode(true);
      const merged = render();
      if (edited.size) save(merged);
      else if (source.value || second.value) feedback.textContent = '已恢复本地脱敏稿。';
    } catch {
      if (!disposed && !edited.size) feedback.textContent = '无法恢复草稿，可直接输入。';
    }
  }

  on(source, 'input', () => changed('text'));
  on(second, 'input', () => changed('secondText'));
  for (const [field, key] of [[allow, 'allowlist'], [watch, 'watchWords']]) {
    on(field, 'input', () => {
      lists = normalizeWordLists({ allowlist: allow.value, watchWords: watch.value });
      changed(key);
    });
  }
  setMode(false);
  render();
  restore();

  return function dispose() {
    if (disposed) return;
    disposed = true;
    pending = undefined;
    lists = undefined;
    for (const remove of listeners) remove();
    listeners.length = 0;
    for (const field of [source, second, preview, report, allow, watch, suffix]) field.value = '';
    panel.remove();
  };
}
