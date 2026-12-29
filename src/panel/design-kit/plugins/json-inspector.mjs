import {
  DIFF_LIMIT, diffJson, flattenJson, formatJson, inferTsInterface, jsonToYaml,
  minifyJson, parseJsonSafe, queryJsonPath, sortObjectKeys, summarizeJson, unflattenJson,
} from './json-core.mjs';
import { injectJsonStyles } from './json-styles.mjs';

const STORAGE_KEY = 'json-yaml-inspector:draft:v1';
const memory = new Map();
let instance = 0;

const example = {
  text: `{
  "workspace": "Atlas",
  "plugins": [
    { "id": "json-yaml-inspector", "enabled": true },
    { "id": "notes", "enabled": false }
  ],
  "editor": { "indent": 2, "theme": "obsidian" }
}`,
  other: `{
  "workspace": "Atlas",
  "plugins": [
    { "id": "json-yaml-inspector", "enabled": true },
    { "id": "notes", "enabled": true }
  ],
  "editor": { "indent": 4 },
  "autosave": true
}`,
  path: '$.plugins[*].id',
};

const icons = {
  braces: 'M9 3H8a3 3 0 0 0-3 3v3q0 3-3 3 3 0 3 3v3a3 3 0 0 0 3 3h1M15 3h1a3 3 0 0 1 3 3v3q0 3 3 3-3 0-3 3v3a3 3 0 0 1-3 3h-1M12 11v2',
  sample: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zm0 0v6h6M8 12h5m-5 4h8',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  diff: 'M8 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM5 8v8a3 3 0 0 0 3 3h4m-3-3 3 3-3 3M16 19a3 3 0 1 1 6 0 3 3 0 0 1-6 0ZM19 16V8a3 3 0 0 0-3-3h-4m3 3-3-3 3-3',
  format: 'm10 3 2.2 6.8L19 12l-6.8 2.2L10 21l-2.2-6.8L1 12l6.8-2.2ZM19 2v5m-2.5-2.5h5M20 17v4m-2-2h4',
  compact: 'M4 10h16M4 14h16M12 2v5M9 4l3 3 3-3M12 22v-5m-3 3 3-3 3 3',
  sort: 'M4 5h16M4 10h10M4 15h6M4 20h3M18 11v10m-4-4 4 4 4-4',
  types: 'M3 6V4h18v2M12 4v16m-4 0h8',
  yaml: 'M4 4h16M4 10h4m4 0h8M4 16h4m4 0h8M6 10v6',
  flat: 'M3 5h18M3 12h18M3 19h18',
  expand: 'M3 4h10M5 4v14h5M5 11h5m4 0h7m-7 7h7',
  copy: 'M10 9h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1',
  ok: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Zm-15 0 3.5 3.5L17 9',
  error: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 7v6m0 4v.1',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  close: 'm6 6 12 12M6 18 18 6',
  result: 'M4 5h5m-5 7h16M4 19h16m-6-17 4 3-4 3',
};

// Keep the selected backend for the whole mount. A missing draft is a valid
// response; only an unavailable or failing backend causes a fallback.
function draftStore(api, view) {
  const stores = [api.storage];
  try { stores.push(view.localStorage); } catch { /* sandboxed document */ }
  stores.push(memory);
  function access(method, ...args) {
    const store = stores[0];
    function fallback() {
      if (store === stores[0]) stores.shift();
      if (stores.length) return access(method, ...args);
    }
    try {
      const fn = store?.[`${method}Item`] ?? store?.[method];
      if (typeof fn !== 'function') return fallback();
      const result = fn.call(store, STORAGE_KEY, ...args);
      return result?.then ? Promise.resolve(result).catch(fallback) : result;
    } catch { return fallback(); }
  }
  return { read: () => access('get'), write: value => access('set', value) };
}

async function copyText(api, view, text) {
  for (const getClipboard of [() => api.clipboard, () => view.navigator?.clipboard]) {
    try {
      const source = getClipboard();
      const write = typeof source === 'function' ? source : source?.writeText ?? source?.copy;
      if (typeof write !== 'function') continue;
      if (await write.call(source, text) !== false) return true;
    } catch { /* try the browser clipboard */ }
  }
  return false;
}

function byteLabel(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const store = draftStore(api, view);
  const releaseStyles = injectJsonStyles(doc);
  const id = `jyi-${++instance}`;
  const cleanup = [];
  let disposed = false;
  let edited = false;
  let comparing = false;
  let mode = 'query';
  let saveTimer, noticeTimer, pendingWrite;
  let resultText = '';

  function on(target, event, listener) {
    target.addEventListener(event, listener);
    cleanup.push(() => target.removeEventListener(event, listener));
  }

  function el(tag, classes, ...children) {
    const node = doc.createElement(tag);
    if (classes) node.className = classes;
    node.append(...children);
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', icons[name]);
    svg.append(path);
    return svg;
  }

  function button(name, label, handler, style = '') {
    const btn = el('button', `jyi-btn ${style}`, icon(name));
    btn.type = 'button';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    if (style !== 'jyi-icon') btn.append(label);
    on(btn, 'click', handler);
    return btn;
  }

  const notice = el('div', 'jyi-notice');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  function notify(message, type = 'success') {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return api.toast(message, type);
      if (typeof api.toast?.[type] === 'function') return api.toast[type](message);
    } catch { /* use the local message */ }
    notice.textContent = message;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 2200);
  }

  async function copy(text) {
    if (await copyText(api, view, text)) notify('已复制到剪贴板');
    else notify('无法写入剪贴板，请选择文本手动复制', 'error');
  }

  // Highlight tokens using text nodes only. Avoid creating thousands of spans
  // for a large document or a long minified line.
  function paint(target, text) {
    if (text.length > 60000) { target.textContent = text; return; }
    const tokens = /"(?:\\.|[^"\\\n])*"(\s*:)?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null|interface|export|type|number|string|boolean|unknown)\b/g;
    const fragment = doc.createDocumentFragment();
    let end = 0;
    for (const match of text.matchAll(tokens)) {
      if (match.index > end) fragment.append(text.slice(end, match.index));
      const token = match[0];
      const kind = match[1] ? 'key' : token[0] === '"' ? 'string' : /^[-\d]/.test(token) ? 'number' : 'literal';
      fragment.append(el('span', `jyi-${kind}`, token));
      end = match.index + token.length;
    }
    fragment.append(text.slice(end));
    target.replaceChildren(fragment);
  }

  function editor(side, title) {
    const input = el('textarea', 'jyi-source');
    input.wrap = 'off';
    input.autocapitalize = 'off';
    input.spellcheck = false;
    input.placeholder = '在此输入或粘贴 JSON…';
    input.setAttribute('aria-label', title);
    const gutter = el('pre', 'jyi-gutter');
    const lineRail = el('div', 'jyi-lines', gutter);
    const mirror = el('pre', 'jyi-mirror');
    gutter.setAttribute('aria-hidden', 'true');
    mirror.setAttribute('aria-hidden', 'true');
    const body = el('div', 'jyi-code', lineRail, el('div', 'jyi-layer', mirror, input));
    const heading = el('div', 'jyi-bar jyi-side', el('span', 'jyi-badge', side), title);
    const status = el('div', 'jyi-status');
    status.id = `${id}-${side}-status`;
    status.setAttribute('role', 'status');
    input.setAttribute('aria-describedby', status.id);
    const copyInput = button('copy', `复制${title}`, () => copy(input.value), 'jyi-icon');
    const card = el('section', 'jyi-card jyi-editor', heading, body, el('div', 'jyi-foot', status, copyInput));
    let parsed;
    let lineCount = 0;

    function syncScroll() {
      gutter.style.transform = `translateY(${-input.scrollTop}px)`;
      mirror.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
    }
    on(input, 'scroll', syncScroll);

    function refresh() {
      const text = input.value;
      parsed = parseJsonSafe(text);
      paint(mirror, text);
      const lines = 1 + (text.match(/\n/g)?.length ?? 0);
      if (lines !== lineCount) {
        lineCount = lines;
        gutter.textContent = lines > 20000 ? '' : Array.from({ length: lines }, (_, i) => i + 1).join('\n');
        lineRail.hidden = lines > 20000;
        lineRail.style.width = `${String(lines).length + 2}ch`;
      }
      syncScroll();
      copyInput.disabled = !text;
      input.setAttribute('aria-invalid', String(!parsed.ok));
      if (!parsed.ok) {
        const { line, column, error } = parsed;
        status.replaceChildren(el('span', 'jyi-invalid', icon('error'), `第 ${line} 行，第 ${column} 列 · ${error}`));
        return;
      }
      const valid = el('span', 'jyi-valid', icon('ok'), 'JSON 有效');
      try {
        const { keyCount, arrayItems, maxDepth, bytes } = summarizeJson(parsed.value);
        const stats = el('span', 'jyi-stats', `${keyCount} 键 · ${arrayItems} 数组项 · 深度 ${maxDepth} · ${byteLabel(bytes)}`);
        stats.title = '全部对象键数 · 全部数组元素数 · 最大深度（根为 0）· 紧凑 JSON 的 UTF-8 大小';
        status.replaceChildren(valid, stats);
      } catch {
        status.replaceChildren(valid, '结构过深，无法统计');
      }
    }

    on(input, 'input', () => { refresh(); renderResult(); saveSoon(); });
    function set(text) {
      input.value = text;
      input.scrollTop = input.scrollLeft = 0;
      refresh();
    }
    return { card, heading, set, input, get parsed() { return parsed; } };
  }

  const source = editor('A', '原始 JSON');
  const target = editor('B', '对比 JSON');
  const indent = el('select', 'jyi-indent');
  indent.setAttribute('aria-label', '缩进');
  for (const width of [2, 4]) {
    const option = el('option', '', `${width} 空格`);
    option.value = String(width);
    indent.append(option);
  }
  const pretty = value => formatJson(value, Number(indent.value));
  function selectPreview(nextMode) {
    mode = nextMode;
    renderResult();
  }
  function transform(fn) {
    if (!source.parsed.ok) return;
    try {
      source.set(fn(source.parsed.value));
      selectPreview('query');
      saveSoon();
    } catch (error) { notify(error.message, 'error'); }
  }
  const edits = [
    button('format', '美化', () => transform(pretty), 'jyi-primary'),
    button('compact', '压缩', () => transform(minifyJson)),
    button('sort', '按键排序', () => transform(value => pretty(sortObjectKeys(value)))),
  ];
  const tools = {
    types: { label: '生成 TS 类型', title: 'TypeScript 类型', run: inferTsInterface },
    yaml: { label: '转 YAML', title: 'YAML 预览', run: value => jsonToYaml(value, Number(indent.value)) },
    flat: { label: '扁平化预览', title: '扁平化预览', run: value => pretty(flattenJson(value)) },
    expand: { label: '反扁平化', title: '反扁平化预览', run: value => pretty(unflattenJson(value)) },
  };
  for (const [key, tool] of Object.entries(tools)) {
    tool.button = button(key, tool.label, () => selectPreview(key));
  }
  const toolbar = el('div', 'jyi-bar jyi-toolbar',
    el('div', 'jyi-tools', ...edits, indent),
    el('div', 'jyi-tools', ...Object.values(tools).map(tool => tool.button)));
  source.card.prepend(toolbar);
  on(indent, 'change', () => { renderResult(); saveSoon(); });

  const path = el('input', 'jyi-path');
  path.id = `${id}-path`;
  path.spellcheck = false;
  path.autocapitalize = 'off';
  path.autocomplete = 'off';
  path.placeholder = '留空查看根节点，如 $.plugins[*].id';
  const pathLabel = el('label', 'jyi-label', '路径查询');
  pathLabel.htmlFor = path.id;
  function queryChanged() { selectPreview('query'); saveSoon(); }
  on(path, 'input', queryChanged);
  const reset = button('close', '清除路径', () => { path.value = ''; queryChanged(); path.focus(); }, 'jyi-icon');
  const query = el('section', 'jyi-query',
    el('div', 'jyi-query-title', pathLabel, el('span', 'jyi-hint', '$ 根节点 · [0] 下标 · [*] 通配')),
    el('div', 'jyi-field', icon('search'), path, reset));

  const resultTitle = el('h3', 'jyi-label');
  const count = el('span', 'jyi-badge');
  const back = button('close', '返回查询', () => selectPreview('query'));
  const copyQuery = button('copy', '复制查询结果', () => copy(resultText), 'jyi-outline jyi-copy-query');
  const copyResult = button('copy', '复制结果', () => copy(resultText), 'jyi-outline');
  const preview = el('div', 'jyi-preview');
  preview.tabIndex = 0;
  const resultBar = el('div', 'jyi-bar jyi-result-bar', resultTitle, count, el('span', 'jyi-spacer'), back, copyQuery, copyResult);
  const results = el('section', 'jyi-card jyi-results', resultBar, preview);
  const panel = el('div', 'jyi-panel', el('div', 'jyi-editors', source.card, target.card), el('div', 'jyi-output', query, results));
  panel.id = `${id}-panel`;
  panel.setAttribute('role', 'tabpanel');

  function message(text, error = false) {
    preview.replaceChildren(el('p', error ? 'jyi-message jyi-invalid' : 'jyi-message', text));
  }

  function renderDiff(a, b) {
    const changes = diffJson(a, b);
    resultText = pretty(changes);
    count.textContent = changes.length === DIFF_LIMIT ? `已达 ${DIFF_LIMIT} 条上限` : `${changes.length} 处`;
    if (!changes.length) { message('两个 JSON 结构与值完全一致'); return; }
    const labels = { added: '+ 新增', removed: '− 删除', changed: '≈ 修改' };
    const list = el('ol', 'jyi-diffs');
    for (const { path, type, before, after } of changes) {
      const row = el('li', `jyi-diff jyi-${type}`, el('span', 'jyi-tag', labels[type]), el('code', 'jyi-location', path));
      const values = el('span', 'jyi-values');
      if (type !== 'added') values.append(el('code', 'jyi-before', minifyJson(before)));
      if (type === 'changed') values.append(' → ');
      if (type !== 'removed') values.append(el('code', 'jyi-after', minifyJson(after)));
      row.append(values);
      list.append(row);
    }
    preview.replaceChildren(list);
  }

  function renderResult() {
    const tool = tools[mode];
    const querying = !comparing && mode === 'query';
    for (const btn of edits) btn.disabled = !source.parsed.ok;
    for (const entry of Object.values(tools)) {
      entry.button.disabled = !source.parsed.ok;
      entry.button.setAttribute('aria-pressed', String(entry === tool));
    }
    reset.hidden = !path.value;
    back.hidden = comparing || querying;
    copyQuery.hidden = !querying;
    copyResult.hidden = querying;
    resultTitle.replaceChildren(icon(comparing ? 'diff' : tool ? mode : 'result'), comparing ? '差异结果' : tool?.title ?? '查询结果');
    path.setAttribute('aria-invalid', 'false');
    count.textContent = '';
    resultText = '';
    copyQuery.disabled = copyResult.disabled = true;
    preview.scrollTop = preview.scrollLeft = 0;
    if (!source.parsed.ok || (comparing && !target.parsed.ok)) {
      message(comparing ? '两侧 JSON 均有效时自动比较' : '输入有效的 JSON 后自动更新结果');
      return;
    }
    try {
      const value = source.parsed.value;
      if (comparing) renderDiff(value, target.parsed.value);
      else {
        if (tool) resultText = tool.run(value);
        else {
          const match = queryJsonPath(value, path.value);
          if (match === undefined) { message('未找到匹配的路径'); return; }
          count.textContent = Array.isArray(match) ? `${match.length} 项` : match === null ? 'null' : typeof match;
          resultText = pretty(match);
        }
        const code = el('pre', 'jyi-result-code');
        paint(code, resultText);
        preview.replaceChildren(code);
      }
      copyQuery.disabled = !querying;
      copyResult.disabled = querying;
    } catch (error) {
      if (querying && error instanceof SyntaxError) path.setAttribute('aria-invalid', 'true');
      message(error instanceof RangeError ? 'JSON 嵌套过深，无法显示结果' : error.message, true);
    }
  }

  const tabs = [
    button('code', '格式化与查询', () => selectTab(0), 'jyi-tab'),
    button('diff', '结构 Diff', () => selectTab(1), 'jyi-tab'),
  ];
  const tablist = el('div', 'jyi-tabs', ...tabs);
  tablist.setAttribute('role', 'tablist');
  tabs.forEach((tab, index) => {
    tab.id = `${id}-tab-${index}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
  });
  on(tablist, 'keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : Number(!comparing);
    selectTab(index);
    tabs[index].focus();
  });

  function selectTab(index) {
    comparing = index === 1;
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === index ? 0 : -1;
      tab.setAttribute('aria-selected', String(i === index));
    });
    panel.setAttribute('aria-labelledby', tabs[index].id);
    panel.className = comparing ? 'jyi-panel jyi-compare' : 'jyi-panel';
    source.heading.hidden = target.card.hidden = !comparing;
    toolbar.hidden = query.hidden = comparing;
    renderResult();
  }

  function load(draft) {
    indent.value = draft.indent === '4' ? '4' : '2';
    path.value = draft.path;
    source.set(draft.text);
    target.set(draft.other);
    mode = 'query';
    selectTab(Number(comparing));
  }

  function save() {
    saveTimer = undefined;
    const data = JSON.stringify({ text: source.input.value, other: target.input.value, path: path.value, indent: indent.value });
    const write = () => store.write(data);
    // Preserve order even if the host implements storage with slow promises.
    pendingWrite = pendingWrite?.then ? pendingWrite.then(write) : write();
  }

  function saveSoon() {
    edited = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 250);
  }

  const header = el('header', 'jyi-header',
    el('span', 'jyi-logo', icon('braces')), el('h2', 'jyi-title', 'JSON 检查器'), el('span', 'jyi-spacer'),
    button('sample', '示例', () => {
      load({ ...example, indent: indent.value });
      saveSoon();
      notify('已填入插件配置示例');
    }),
    button('trash', '清空', () => { load({ text: '', other: '', path: '', indent: indent.value }); saveSoon(); source.input.focus(); }));
  const widget = el('section', 'jyi', el('div', 'jyi-shell', header, tablist, panel), notice);
  widget.setAttribute('aria-label', 'JSON 检查器');
  root.append(widget);

  function restore(saved) {
    if (disposed || edited || !saved) return;
    try {
      const draft = typeof saved === 'string' ? JSON.parse(saved) : saved;
      if (['text', 'other', 'path'].every(key => typeof draft?.[key] === 'string')) load(draft);
    } catch { /* keep the example if persisted data is corrupt */ }
  }
  load(example);
  const saved = store.read();
  if (saved?.then) saved.then(restore);
  else restore(saved);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(noticeTimer);
      if (saveTimer !== undefined) { clearTimeout(saveTimer); save(); }
      for (const off of cleanup) off();
      widget.remove();
      releaseStyles();
    },
  };
}
