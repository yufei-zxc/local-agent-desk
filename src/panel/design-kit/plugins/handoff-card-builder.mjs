import {
  FIELD_LABELS, SNAPSHOT_LIMIT, TEMPLATES, normalizeDraft, validateDraft,
  generateHandoff, parseHandoff, buildBundle, filterSnapshots,
  saveSnapshot, loadSnapshot, deleteSnapshot, restoreState,
} from './handoff-core.mjs';

const fields = [
  ['taskName', 1, '例如：抽屉键盘导航'],
  ['progress', 1, '例如：主流程已完成，待补边界测试'],
  ['completedFiles', 2, 'src/drawer.mjs\ntests/drawer.test.mjs', '每行一个相对路径'],
  ['verification', 2, 'node --test\n12 / 12 通过', '命令与通过数'],
  ['nextSteps', 2, '补齐键盘导航测试\n复查窄屏布局', '每行一项'],
  ['risks', 2, '例如：保留现有快捷键映射', '选填'],
];

const styles = `
.hcb {
  --jade: #8de4bd; --gold: #e2c184; --edge: #31534a; --soft: #aac5bb;
  box-sizing: border-box; min-width: 0; width: 100%; padding: 14px; color-scheme: dark;
  font: 13px/1.5 system-ui, sans-serif; color: #edf6f1; overflow-wrap: anywhere;
  background: linear-gradient(155deg, #11392f, #0b241f 155px, #091c18 80%);
  border: 1px solid #345749; border-radius: 14px;
}
.hcb *, .hcb *::before, .hcb *::after { box-sizing: border-box; }
.hcb [hidden] { display: none; }
.hcb .between, .hcb .hcb-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.hcb .between { justify-content: space-between; flex-wrap: wrap; row-gap: 3px; }
.hcb .hcb-head { padding: 0 0 12px; border-bottom: 1px solid #88764966; }
.hcb .hcb-mark {
  position: relative; flex: none; display: grid; place-items: center; width: 29px; height: 33px;
  margin: 2px 3px 0 1px; border: 1.5px solid #c5a466; border-radius: 5px; color: var(--jade);
  font: bold 18px/1 system-ui; padding-bottom: 3px; background: #0a2821;
}
.hcb .hcb-mark::before, .hcb .hcb-mark::after { content: ''; position: absolute; background: var(--gold); }
.hcb .hcb-mark::before { top: -4px; width: 13px; height: 6px; border-radius: 3px; }
.hcb .hcb-mark::after { bottom: 5px; width: 13px; height: 1px; }
.hcb h2, .hcb h3 { margin: 0; color: inherit; font: 650 16px/1.5 system-ui, sans-serif; }
.hcb h3 { font-size: 13px; color: var(--gold); }
.hcb .muted { color: var(--soft); font-size: 11.5px; font-weight: 400; }
.hcb .hcb-badge { color: var(--jade); font-size: 11px; border: 1px solid #39725d; border-radius: 20px; padding: 3px 8px; }
.hcb .hcb-badge[data-local='false'] { color: var(--gold); border-color: #796139; }
.hcb .hcb-import { margin-top: 10px; }
.hcb .hcb-import summary { cursor: pointer; color: var(--jade); font-weight: 550; }
.hcb .hcb-import .muted, .hcb .hcb-import textarea { margin-top: 6px; }
.hcb .hcb-templates { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; margin-top: 9px; }
.hcb .hcb-templates .btn { padding-inline: 3px; }
.hcb .hcb-confirm { background: #2e2a1c; border-left: 2px solid var(--gold); padding: 8px; margin-top: 7px; }
.hcb .hcb-confirm .hcb-row { margin-top: 6px; justify-content: flex-end; }
.hcb .field { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; margin: 10px 0 0; font-weight: 550; }
.hcb .control {
  display: block; width: 100%; min-width: 0; margin: 0; padding: 7px 9px; resize: vertical;
  font: 400 13px/1.45 system-ui, sans-serif; color: #f0f7f3; caret-color: var(--jade);
  border: 1px solid var(--edge); border-radius: 7px; background: #071b17;
}
.hcb .control::placeholder { color: #84a198; opacity: 1; }
.hcb .control[aria-invalid='true'] { border-color: #dda06e; }
.hcb .control:focus, .hcb .btn:focus-visible { outline: 2px solid var(--jade); outline-offset: 1px; }
.hcb .hcb-actions { margin-top: 13px; flex-wrap: wrap; }
.hcb .hcb-actions .btn { padding-inline: 9px; }
.hcb .btn {
  font: 600 13px/1.4 system-ui, sans-serif; color: var(--soft); background: transparent;
  border: 1px solid transparent; border-radius: 7px; min-height: 36px; padding: 7px 12px; cursor: pointer;
}
.hcb .btn-primary { flex: 1; color: #06261e; background: linear-gradient(120deg, #95edc6, #65cfa9); }
.hcb .btn-secondary { color: var(--gold); background: #27291e; border-color: #705c38; }
.hcb .btn-small { min-height: 30px; padding: 5px 8px; font-size: 12px; }
.hcb .btn[aria-pressed='true'] { color: var(--jade); border-color: #32644f; background: #123d31; }
.hcb .btn:disabled { cursor: default; opacity: .48; }
.hcb .btn:enabled:hover { border-color: var(--jade); color: #fff; }
.hcb .btn-primary:enabled:hover { color: #061e18; background: #a3f1d1; }
.hcb .hcb-feedback { margin-top: 8px; color: var(--jade); font-size: 12px; }
.hcb .hcb-feedback[role='alert'], .hcb .hcb-import-issue { color: #ffc192; }
.hcb .hcb-feedback:empty { display: none; }
.hcb .hcb-section { border-top: 1px solid var(--edge); padding-top: 11px; margin-top: 13px; }
.hcb .hcb-switch { display: flex; gap: 2px; }
.hcb .result { margin-top: 8px; font: 12px/1.65 ui-monospace, monospace; white-space: pre-wrap; }
.hcb .hcb-history, .hcb .hcb-search { margin-top: 7px; }
.hcb .hcb-history select { flex: 1; font-size: 12px; text-overflow: ellipsis; }
`;

// 宿主可同步返回或返回 Promise；显式 false、抛错和拒绝均进入同一兜底路径。
function callHost(operation, done = () => {}) {
  let result;
  try {
    result = operation();
  } catch {
    done(false);
    return;
  }
  if (typeof result?.then === 'function') Promise.resolve(result).then(done, () => done(false));
  else done(result);
}

// 同一时间只发出一次写入。慢速存储等待期间的输入合并为最新一版。
function createWriter(storage, report, cleanup) {
  let writing = false;
  let pending = null;
  cleanup.push(() => { pending = null; });
  function flush() {
    const value = pending;
    pending = null;
    writing = true;
    report('保存中…', true);
    callHost(() => storage.write(value), result => {
      writing = false;
      if (pending) flush();
      else if (result === false) report('写入失败，仅暂存', false);
      else report('已存本地', true);
    });
  }
  return value => {
    pending = value;
    if (!writing) flush();
  };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument ?? document;
  const cleanup = [];
  let disposed = false;
  let state;
  let persist = () => {};
  let products = null;
  let attempted = false;
  let pendingTemplate = null;
  let matches = [];

  function add(parent, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function listen(node, type, handler) {
    node.addEventListener(type, handler);
    cleanup.push(() => node.removeEventListener(type, handler));
  }

  function button(parent, text, variant, handler) {
    const node = add(parent, 'button', `btn ${variant}`, text);
    node.type = 'button';
    listen(node, 'click', handler);
    return node;
  }

  const panel = add(root, 'section', 'hcb');
  panel.setAttribute('aria-label', '交接卡生成器');
  add(panel, 'style', '', styles);
  const head = add(panel, 'header', 'hcb-head between');
  const brand = add(head, 'div', 'hcb-row');
  add(brand, 'span', 'hcb-mark', '✓').setAttribute('aria-hidden', 'true');
  const title = add(brand, 'div');
  add(title, 'h2', '', '交接卡生成器');
  add(title, 'div', 'muted', '建议在第 60–75 轮交接');
  const badge = add(head, 'span', 'hcb-badge', '载入中…');

  const body = add(panel, 'div');
  body.hidden = true;
  const importer = add(body, 'details', 'hcb-import');
  const importTitle = '从现有 HANDOFF.md 导入';
  add(importer, 'summary', '', importTitle);
  add(importer, 'div', 'muted', '粘贴完整交接卡会自动替换草稿。需要保留当前内容时，请先保存快照。');
  const source = add(importer, 'textarea', 'control');
  source.name = 'importMarkdown';
  source.rows = 5;
  source.spellcheck = false;
  source.autocomplete = 'off';
  source.placeholder = '# HANDOFF.md';
  source.setAttribute('aria-label', importTitle);
  const importIssue = add(importer, 'div', 'hcb-feedback hcb-import-issue');
  importIssue.setAttribute('aria-live', 'polite');
  listen(source, 'input', importCard);

  const templates = add(body, 'div', 'hcb-templates');
  templates.setAttribute('role', 'group');
  templates.setAttribute('aria-label', '场景模板');
  for (const name of Object.keys(TEMPLATES)) {
    button(templates, name, 'btn-small btn-secondary', () => chooseTemplate(name));
  }
  const confirmation = add(body, 'div', 'hcb-confirm');
  confirmation.hidden = true;
  const question = add(confirmation, 'div');
  question.setAttribute('aria-live', 'polite');
  const choices = add(confirmation, 'div', 'hcb-row');
  button(choices, '取消', 'btn-small', cancelTemplate);
  button(choices, '确认覆盖', 'btn-small btn-secondary', applyTemplate);

  const controls = {};
  for (const [key, rows, example, hint] of fields) {
    const field = add(body, 'label', 'field');
    const line = add(field, 'span', 'between');
    add(line, 'span', '', FIELD_LABELS[key]);
    if (hint) add(line, 'span', 'muted', hint);
    const control = add(field, rows === 1 ? 'input' : 'textarea', 'control');
    if (rows > 1) control.rows = rows;
    control.name = key;
    control.placeholder = example;
    control.autocomplete = 'off';
    control.spellcheck = false;
    control.setAttribute('aria-required', String(key !== 'risks'));
    listen(control, 'input', edit);
    controls[key] = control;
  }

  const issues = add(body, 'div', 'hcb-feedback');
  issues.setAttribute('role', 'alert');
  const actions = add(body, 'div', 'hcb-actions hcb-row');
  button(actions, '生成交接卡与提示词', 'btn-primary', () => generate('generate'));
  button(actions, '保存快照', 'btn-secondary', () => generate('save'));
  button(actions, '导出打包文本', 'btn-secondary', () => generate('export'));
  const feedback = add(body, 'div', 'hcb-feedback');
  feedback.setAttribute('role', 'status');

  const preview = add(body, 'div', 'hcb-section');
  const toolbar = add(preview, 'div', 'between');
  const tabs = add(toolbar, 'div', 'hcb-switch');
  const views = {};
  for (const [key, title] of Object.entries({ markdown: 'HANDOFF.md', prompt: '接续提示词', bundle: '打包文本' })) {
    views[key] = button(tabs, title, 'btn-small', () => show(key));
  }
  button(toolbar, '复制', 'btn-small btn-secondary', () => copy());
  const output = add(preview, 'textarea', 'control result');
  output.readOnly = true;
  output.rows = 9;
  output.spellcheck = false;

  const history = add(body, 'div', 'hcb-section');
  const heading = add(history, 'div', 'between');
  add(heading, 'h3', '', '最近快照');
  const count = add(heading, 'span', 'muted');
  count.setAttribute('aria-live', 'polite');
  const search = add(history, 'input', 'control hcb-search');
  search.type = 'search';
  search.name = 'snapshotSearch';
  search.placeholder = '搜索任务名称或当前进度';
  search.setAttribute('aria-label', search.placeholder);
  search.autocomplete = 'off';
  search.spellcheck = false;
  listen(search, 'input', renderHistory);
  const row = add(history, 'div', 'hcb-history hcb-row');
  const select = add(row, 'select', 'control');
  select.setAttribute('aria-label', '最近快照');
  const load = button(row, '载入', 'btn-secondary btn-small', loadSelected);
  const remove = button(row, '删除', 'btn-small', deleteSelected);

  function report(text, local) {
    if (disposed) return;
    badge.textContent = text;
    badge.setAttribute('data-local', String(local));
  }

  function notify(text) {
    feedback.textContent = text;
    callHost(() => api?.toast?.(text));
  }

  function readForm() {
    return Object.fromEntries(fields.map(([key]) => [key, controls[key].value]));
  }

  function importCard() {
    cancelTemplate();
    const result = source.value.trim() ? parseHandoff(source.value) : null;
    importIssue.textContent = result?.error ?? '';
    source.setAttribute('aria-invalid', String(Boolean(result?.error)));
    if (!result?.draft) return;
    source.value = '';
    importer.open = false;
    replaceDraft(result, '已从 HANDOFF.md 导入，可继续编辑。');
  }

  function chooseTemplate(name) {
    pendingTemplate = name;
    if (!Object.values(readForm()).some(value => value.trim())) {
      applyTemplate();
      return;
    }
    question.textContent = `使用「${name}」模板将覆盖当前草稿，是否继续？`;
    confirmation.hidden = false;
  }

  function cancelTemplate() {
    pendingTemplate = null;
    confirmation.hidden = true;
  }

  function applyTemplate() {
    if (!pendingTemplate) return;
    const draft = normalizeDraft(TEMPLATES[pendingTemplate]);
    replaceDraft({ draft, generatedAt: null }, '已应用模板，请填写【】中的内容。');
  }

  function check(draft) {
    const { missing, absolutePaths } = validateDraft(draft);
    const required = attempted ? missing : [];
    const labels = keys => keys.map(key => FIELD_LABELS[key]).join('、');
    const messages = [];
    if (required.length) messages.push(`请补充：${labels(required)}。`);
    if (absolutePaths.length) {
      messages.push(`${labels(absolutePaths)}含疑似绝对用户路径，请改用相对路径。已暂停保存。`);
    }
    issues.textContent = messages.join(' ');
    const invalid = [...absolutePaths, ...required];
    for (const [key, control] of Object.entries(controls)) {
      control.setAttribute('aria-invalid', String(invalid.includes(key)));
    }
    return { first: invalid[0], hasPath: absolutePaths.length > 0 };
  }

  function edit() {
    cancelTemplate();
    const draft = readForm();
    setProducts(null);
    if (check(draft).hasPath) return;
    state = { ...state, draft, generatedAt: null };
    persist(state);
  }

  function generate(action) {
    cancelTemplate();
    const draft = readForm();
    attempted = true;
    const { first } = check(draft);
    if (first) {
      controls[first].focus();
      return;
    }
    const save = action === 'save';
    const generatedAt = action !== 'generate' && products ? state.generatedAt : new Date().toISOString();
    const snapshots = save ? saveSnapshot(state.snapshots, draft, generatedAt) : state.snapshots;
    state = { draft, generatedAt, snapshots };
    setProducts(generateHandoff(draft, generatedAt), action === 'export' ? 'bundle' : 'markdown');
    if (save) {
      search.value = '';
      renderHistory();
    }
    persist(state);
    if (action === 'export') copy('打包文本已复制。');
    else notify(save ? '已加入最近快照。' : '已生成 HANDOFF.md 与接续提示词。');
  }

  function setProducts(value, view = 'markdown') {
    products = value;
    preview.hidden = !products;
    feedback.textContent = '';
    if (products) show(view);
    else output.value = '';
  }

  function show(key) {
    if (!products) return;
    for (const [name, tab] of Object.entries(views)) tab.setAttribute('aria-pressed', String(name === key));
    output.setAttribute('aria-label', views[key].textContent);
    output.value = key === 'bundle' ? buildBundle(state.draft, state.generatedAt) : products[key];
    output.scrollTop = 0;
    feedback.textContent = '';
  }

  function copy(success = '已复制。') {
    const text = output.value;
    if (!text) return;
    callHost(() => typeof api?.copy === 'function' ? api.copy(text) : false, result => {
      if (disposed || text !== output.value) return;
      if (result === false) {
        output.focus();
        output.select();
        notify('内容已选中，请手动复制。');
      } else notify(success);
    });
  }

  function renderHistory() {
    const { snapshots } = state;
    matches = filterSnapshots(snapshots, search.value);
    count.textContent = search.value.trim()
      ? `匹配 ${matches.length} / ${snapshots.length}` : `${snapshots.length} / ${SNAPSHOT_LIMIT}`;
    select.replaceChildren();
    select.disabled = load.disabled = remove.disabled = !matches.length;
    if (!matches.length) add(select, 'option', '', snapshots.length ? '没有匹配的快照' : '暂无快照');
    for (const entry of matches) {
      const time = entry.generatedAt.slice(5, 16).replace('T', ' ');
      add(select, 'option', '', `${time} UTC · ${entry.draft.taskName.trim()}`);
    }
    select.selectedIndex = 0;
  }

  function restoreForm() {
    cancelTemplate();
    attempted = false;
    for (const [key, control] of Object.entries(controls)) control.value = state.draft[key];
    check(state.draft);
    setProducts(state.generatedAt ? generateHandoff(state.draft, state.generatedAt) : null);
  }

  function replaceDraft(entry, message) {
    state = { ...state, ...entry };
    restoreForm();
    persist(state);
    notify(message);
  }

  function selectedIndex() {
    return state.snapshots.indexOf(matches[select.selectedIndex]);
  }

  function loadSelected() {
    const entry = loadSnapshot(state.snapshots, selectedIndex());
    if (entry) replaceDraft(entry, '已载入快照。');
  }

  function deleteSelected() {
    const index = selectedIndex();
    if (index < 0) return;
    state = { ...state, snapshots: deleteSnapshot(state.snapshots, index) };
    renderHistory();
    persist(state);
    notify('已删除快照。');
  }

  const storage = api?.storage;
  function start(saved) {
    if (disposed) return;
    state = restoreState(saved);
    if (saved !== false && typeof storage?.write === 'function') {
      persist = createWriter(storage, report, cleanup);
      report('本地草稿', true);
    } else report('仅本次暂存', false);
    restoreForm();
    renderHistory();
    body.hidden = false;
  }
  if (typeof storage?.read === 'function') callHost(() => storage.read(restoreState()), start);
  else start(false);

  return function dispose() {
    if (disposed) return;
    disposed = true;
    for (const stop of cleanup) stop();
    cleanup.length = 0;
    panel.remove();
  };
}
