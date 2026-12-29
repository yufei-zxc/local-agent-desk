import {
  analyzeColumns, dedupeRows, filterAndSortRows, jsonObjectsToTable, parseDelimited,
  rowsToJsonObjects, serializeDelimited, toMarkdownTablePreview, toSqlInsertPreview,
} from './tabular-core.mjs';
import { injectTabularStyles } from './tabular-styles.mjs';

const STORAGE_KEY = 'csv-json-workbench:preferences';
const memory = new Map();
const DELIMITERS = new Map([
  ['auto', '自动识别'], [',', '逗号 ,'], ['\t', '制表符 Tab'], [';', '分号 ;'],
]);
const TYPES = {
  number: '数字', string: '文本', boolean: '布尔', null: 'null', mixed: '混合', empty: '空列',
};
const PREVIEW_LIMIT = 50;

// Even accessing localStorage can throw in a sandboxed document.
function preferenceStores(api, view) {
  return [() => api.storage, () => view.localStorage, () => memory];
}

async function readPreferences(stores, apply) {
  for (const getStore of stores) {
    let prefs;
    try {
      const store = getStore();
      if (!store) continue;
      let value = store.getItem ? store.getItem(STORAGE_KEY) : store.get(STORAGE_KEY);
      if (value?.then) value = await value;
      prefs = typeof value === 'string' ? JSON.parse(value) : value;
    } catch {
      continue;
    }
    if (prefs && typeof prefs === 'object' && !Array.isArray(prefs)) {
      apply(prefs);
      return;
    }
  }
}

function preferenceWriter(stores) {
  // Coalesce changes while an asynchronous host write is pending.
  let pending;
  let writing = false;
  return async function save(prefs) {
    pending = prefs;
    if (writing) return;
    writing = true;
    while (pending) {
      const snapshot = pending;
      pending = null;
      for (const getStore of stores) {
        try {
          const store = getStore();
          if (!store) continue;
          const result = store.setItem
            ? store.setItem(STORAGE_KEY, JSON.stringify(snapshot))
            : store.set(STORAGE_KEY, snapshot);
          if (result?.then) await result;
          break;
        } catch {
          // Try the next storage tier.
        }
      }
    }
    writing = false;
  };
}

async function copyText(api, view, text) {
  for (const getClipboard of [() => api.clipboard, () => view.navigator?.clipboard]) {
    try {
      const clipboard = getClipboard();
      if (typeof clipboard?.writeText !== 'function') continue;
      await clipboard.writeText(text);
      return true;
    } catch {
      // A host clipboard may be unavailable or denied.
    }
  }
  return false;
}

const ICONS = {
  grid: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM3 9h18M3 15h18M10 9v12',
  shield: 'M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5l-8-3ZM8.5 11.5 11 14l4.5-5',
  example: 'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h4',
  clear: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2',
  sql: 'M4 6a8 3.5 0 1 0 16 0 8 3.5 0 1 0-16 0m0 0v12a8 3.5 0 0 0 16 0V6M4 12a8 3.5 0 0 0 16 0',
  chart: 'M5 20v-6M12 20V4m7 16V9',
  swap: 'M3 7h17l-4-4m5 14H4l4 4',
};

const EXAMPLE = [
  { 订单号: 'A1001', 城市: '杭州', 金额: 128.5, 已发货: true, 备注: '加急, 请电联' },
  { 订单号: 'A1002', 城市: '成都', 金额: 82, 已发货: false, 备注: '附赠"春日"卡片' },
  { 订单号: 'A1003', 城市: '杭州', 金额: 269, 已发货: true },
  { 订单号: 'A1004', 城市: '上海', 金额: 35.8, 已发货: false, 备注: '周末送达' },
];

export function mount(root, api = {}) {
  const doc = root.ownerDocument ?? globalThis.document;
  const view = doc.defaultView ?? globalThis;
  const releaseStyles = injectTabularStyles(doc);
  const stores = preferenceStores(api, view);
  const savePreferences = preferenceWriter(stores);
  const listeners = [];
  let disposed = false;
  let preferencesEdited = false;
  let toJson = true;
  let sqlMode = false;
  let table = null;
  let previewRows = [];
  let uniqueOnly = false;
  let sortColumn = -1;
  let sortDirection = 'asc';
  let inputError = '';
  // Textarea.value normalizes CRLF to LF. Copy the original export instead.
  let result = '';

  function on(node, event, listener) {
    node.addEventListener(event, listener);
    listeners.push(() => node.removeEventListener(event, listener));
  }

  function element(tag, classes, text) {
    const node = doc.createElement(tag);
    if (classes) node.className = classes;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function append(parent, ...children) {
    for (const child of children) parent.appendChild(child);
    return parent;
  }

  function icon(name) {
    if (!doc.createElementNS) return element('span');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    return append(svg, path);
  }

  function button(action, label, glyph, classes = '') {
    const node = element('button', `cj-btn ${classes}`);
    node.type = 'button';
    node.setAttribute('data-action', action);
    if (glyph) append(node, icon(glyph));
    return append(node, element('span', '', label));
  }

  function switchControl(name, label, hint, checked) {
    const control = element('input', 'cj-switch');
    control.type = 'checkbox';
    control.checked = checked;
    control.setAttribute('role', 'switch');
    control.setAttribute('data-role', name);
    const wrap = append(element('label', 'cj-option'), control, element('span', '', label));
    wrap.title = hint;
    return { control, wrap };
  }

  function editor(role, label) {
    const node = element('textarea', 'cj-text');
    node.setAttribute('data-role', role);
    node.setAttribute('aria-label', label);
    node.setAttribute('autocomplete', 'off');
    node.setAttribute('autocorrect', 'off');
    node.setAttribute('autocapitalize', 'off');
    node.spellcheck = false;
    node.wrap = 'off';
    return node;
  }

  const workbench = element('section', 'cjwb');
  workbench.setAttribute('aria-label', 'CSV 与 JSON 工作台');
  const shell = append(element('div', 'cj-shell'),
    append(element('header', 'cj-head'),
      append(element('div', 'cj-group'),
        append(element('span', 'cj-mark'), icon('swap')),
        element('h2', 'cj-title', 'CSV ↔ JSON 工作台')),
      append(element('span', 'cj-private'), icon('shield'), element('span', '', '仅本地处理'))));
  append(workbench, shell);

  const csvMode = button('csv-to-json', 'CSV/TSV → JSON');
  const jsonMode = button('json-to-csv', 'JSON → CSV/TSV');
  const modes = append(element('div', 'cj-modes'), csvMode, jsonMode);
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '转换方向');
  const delimiter = element('select', 'cj-select');
  delimiter.setAttribute('data-role', 'delimiter');
  const auto = element('option', '', DELIMITERS.get('auto'));
  for (const [value, name] of DELIMITERS) {
    const option = value === 'auto' ? auto : element('option', '', name);
    option.value = value;
    append(delimiter, option);
  }
  delimiter.value = 'auto';
  const formulas = switchControl('neutralizeFormulas', '防公式注入',
    '导出分隔文本时，在可能被识别为公式的表头和单元格前加单引号', true);
  const types = switchControl('inferTypes', '类型推断',
    '生成 JSON 时将数字、布尔值和 null 转为对应类型', false);
  append(shell, append(element('div', 'cj-tools'), modes,
    append(element('div', 'cj-settings'),
      append(element('label', 'cj-option'), element('span', '', '分隔符'), delimiter),
      formulas.wrap, types.wrap)));

  const input = editor('input', '输入数据');
  const output = editor('output', '转换结果');
  output.readOnly = true;
  output.placeholder = '转换结果将在这里实时显示…';
  const inputTag = element('span', 'cj-tag');
  const outputTag = element('span', 'cj-tag');
  const example = button('example', '示例数据', 'example');
  const clear = button('clear', '清空', 'clear');
  const sql = button('sql', 'SQL 预览', 'sql');
  sql.title = '切换 SQL INSERT 静态预览';
  const copyMarkdown = button('copy-markdown', '复制 Markdown 表格');
  copyMarkdown.title = `按当前预览顺序复制前 ${PREVIEW_LIMIT} 行，超出时附省略说明`;
  const copy = button('copy', '复制结果', 'copy', 'cj-primary');
  const tableName = element('input', 'cj-table-name');
  tableName.type = 'text';
  tableName.placeholder = 'my_table';
  tableName.setAttribute('autocomplete', 'off');
  tableName.setAttribute('data-role', 'table-name');
  const sqlOptions = append(element('label', 'cj-sql-options'),
    element('span', '', '表名'), tableName, element('span', '', '无效时使用 my_table'));
  const inputCount = element('span');
  const inputHint = element('span');
  const outputCount = element('span');
  const status = element('span', 'cj-status');
  status.setAttribute('role', 'status');
  const editors = element('div', 'cj-editors');
  append(editors,
    append(element('section', 'cj-card cj-editor'),
      append(element('header', 'cj-bar'),
        append(element('div', 'cj-group'), element('h3', '', '输入'), inputTag),
        append(element('div', 'cj-actions'), example, clear)),
      input, append(element('div', 'cj-foot'), inputCount, inputHint)),
    append(element('section', 'cj-card cj-editor'),
      append(element('header', 'cj-bar'),
        append(element('div', 'cj-group'), element('h3', '', '结果'), outputTag),
        append(element('div', 'cj-actions'), sql, copyMarkdown, copy)),
      sqlOptions, output, append(element('div', 'cj-foot'), status, outputCount)));

  const summary = element('span', 'cj-summary');
  summary.setAttribute('aria-live', 'polite');
  const filter = element('input', 'cj-filter');
  filter.type = 'search';
  filter.placeholder = '关键词筛选';
  filter.setAttribute('aria-label', '关键词筛选');
  filter.setAttribute('data-role', 'filter');
  filter.setAttribute('autocomplete', 'off');
  filter.spellcheck = false;
  const dedupe = button('dedupe', '一键去重');
  dedupe.title = '仅对当前预览去重，再次点击可撤销';
  const manualMarkdown = editor('markdown', 'Markdown 表格，供手动复制');
  manualMarkdown.readOnly = true;
  const stats = button('stats', '列统计', 'chart');
  stats.setAttribute('aria-pressed', 'true');
  const preview = element('div', 'cj-scroll');
  preview.setAttribute('data-role', 'preview');
  append(shell, editors, append(element('section', 'cj-card cj-preview'),
    append(element('header', 'cj-bar'),
      append(element('div', 'cj-group'), icon('grid'), element('h3', '', '表格预览'), summary),
      append(element('div', 'cj-actions'), filter, dedupe, stats)),
    manualMarkdown, preview));
  append(root, workbench);

  function setStatus(message, state = 'idle') {
    status.textContent = message;
    status.setAttribute('data-state', state);
  }

  function notify(message, kind = 'success') {
    if (typeof api.toast === 'function') api.toast(message, kind);
    else api.toast?.[kind]?.(message);
  }

  function renderPreview(focusColumn = -1) {
    preview.textContent = '';
    preview.scrollTop = 0;
    manualMarkdown.hidden = true;
    manualMarkdown.value = '';
    previewRows = [];
    summary.textContent = '';
    stats.disabled = !table?.headers.length;
    filter.disabled = stats.disabled;
    dedupe.textContent = uniqueOnly ? '撤销去重' : '一键去重';
    dedupe.setAttribute('aria-pressed', String(uniqueOnly));
    if (stats.disabled) {
      copyMarkdown.disabled = dedupe.disabled = true;
      append(preview, append(element('div', 'cj-empty'), icon('grid'),
        element('span', '', '输入数据后，在这里查看前 50 行和逐列统计')));
      return 0;
    }
    const { headers } = table;
    const filtered = filterAndSortRows(headers, table.rows, { query: filter.value, sortColumn, sortDirection });
    const { rows, removedCount } = uniqueOnly ? dedupeRows(headers, filtered) : { rows: filtered, removedCount: 0 };
    previewRows = rows;
    dedupe.disabled = !uniqueOnly && !rows.length;
    copyMarkdown.disabled = !rows.length;
    const columns = analyzeColumns(headers, rows);
    const limited = rows.length > PREVIEW_LIMIT ? ` · 仅显示前 ${PREVIEW_LIMIT} 行` : '';
    const count = filter.value || uniqueOnly ? `${rows.length} / ${table.rows.length}` : rows.length;
    const removed = uniqueOnly ? ` · 已去除 ${removedCount} 行重复数据` : '';
    summary.textContent = `${count} 行 × ${columns.length} 列${removed}${limited}`;
    const head = append(element('tr'), element('th', 'cj-index', '#'));
    let focusButton;
    for (const [i, col] of columns.entries()) {
      const name = element('button', 'cj-column-name', col.name);
      name.type = 'button';
      name.setAttribute('data-sort-column', String(i));
      name.title = `${col.name}：点击切换升序、降序和原始顺序`;
      if (focusColumn === i) focusButton = name;
      const info = element('div', 'cj-stat',
        `非空 ${col.nonEmpty} · 空 ${col.empty} · 唯一 ${col.uniqueCount}`);
      info.title = `示例：${col.sampleValues.join('、') || '—'}`;
      const bar = element('div', 'cj-fill');
      bar.setAttribute('style', `width: ${col.total ? 100 * col.nonEmpty / col.total : 0}%`);
      append(info, append(element('div', 'cj-track'), bar));
      const cell = append(element('th'), append(element('div', 'cj-column'), name,
        element('span', 'cj-type', TYPES[col.inferredType])), info);
      cell.scope = 'col';
      if (sortColumn === i) cell.setAttribute('aria-sort', sortDirection === 'asc' ? 'ascending' : 'descending');
      append(head, cell);
    }
    const body = element('tbody');
    for (const [i, row] of rows.slice(0, PREVIEW_LIMIT).entries()) {
      const tr = append(element('tr'), element('td', 'cj-index', String(i + 1)));
      for (let j = 0; j < columns.length; j++) {
        const value = row[j] ?? '';
        const cell = element('td', '', value);
        cell.title = value;
        append(tr, cell);
      }
      append(body, tr);
    }
    const grid = append(element('table'), append(element('thead'), head), body);
    grid.setAttribute('aria-label', '表格预览与列统计');
    append(preview, grid);
    if (filter.value && !rows.length) append(preview, element('div', 'cj-empty', '没有匹配的行'));
    focusButton?.focus?.({ preventScroll: true });
    return removedCount;
  }

  function renderOutput() {
    sqlOptions.hidden = !sqlMode;
    sql.setAttribute('aria-pressed', String(sqlMode));
    sql.disabled = !sqlMode && !table?.rows.length;
    const separator = delimiter.value;
    outputTag.textContent = sqlMode ? 'SQL INSERT' : toJson ? 'JSON' : separator === '\t' ? 'TSV' : 'CSV';
    result = '';
    if (table) {
      const { headers, rows } = table;
      if (sqlMode) result = toSqlInsertPreview(tableName.value, headers, rows);
      else if (toJson) {
        result = JSON.stringify(rowsToJsonObjects(headers, rows, { inferTypes: types.control.checked }), null, 2);
      } else {
        result = serializeDelimited(headers, rows, separator, { neutralizeFormulas: formulas.control.checked });
      }
    }
    output.value = result;
    outputCount.textContent = `${result.length} 字符`;
    copy.disabled = !result;
    if (inputError) setStatus(inputError, 'error');
    else if (!result) setStatus(table ? '暂无可导出数据' : '等待输入');
    else setStatus(sqlMode ? '仅供复制预览' : '转换完成', 'ok');
  }

  function convert() {
    const text = input.value;
    filter.value = '';
    uniqueOnly = false;
    sortColumn = -1;
    sortDirection = 'asc';
    inputCount.textContent = `${text.length} 字符`;
    clear.disabled = !text;
    table = null;
    inputError = '';
    if (text.trim()) {
      try {
        table = toJson ? parseDelimited(text, delimiter.value) : jsonObjectsToTable(text);
      } catch (error) {
        inputError = !toJson && error instanceof SyntaxError ? 'JSON 格式错误，请检查引号与逗号' : error.message;
      }
    }
    inputHint.textContent = toJson
      ? (table ? `分隔符：${DELIMITERS.get(table.delimiter)}` : '首行作为表头')
      : '仅支持对象数组';
    renderOutput();
    renderPreview();
    input.setAttribute('aria-invalid', String(!!inputError));
  }

  function setMode(next) {
    toJson = next;
    sqlMode = false;
    csvMode.setAttribute('aria-pressed', String(toJson));
    jsonMode.setAttribute('aria-pressed', String(!toJson));
    auto.textContent = toJson ? '自动识别' : '自动 (逗号)';
    inputTag.textContent = toJson ? 'CSV / TSV' : 'JSON';
    input.placeholder = toJson
      ? '粘贴 CSV、TSV 或分号分隔的数据…\n\n订单号,城市,金额\nA1001,杭州,128.5\nA1002,成都,82'
      : '粘贴 JSON 对象数组…\n\n[\n  {"城市": "杭州", "金额": 128.5}\n]';
    convert();
  }

  on(csvMode, 'click', () => setMode(true));
  on(jsonMode, 'click', () => setMode(false));
  on(input, 'input', convert);
  on(example, 'click', () => {
    const json = JSON.stringify(EXAMPLE, null, 2);
    if (toJson) {
      const { headers, rows } = jsonObjectsToTable(json);
      input.value = serializeDelimited(headers, rows, delimiter.value);
    } else input.value = json;
    convert();
  });
  on(clear, 'click', () => {
    input.value = '';
    tableName.value = '';
    sqlMode = false;
    convert();
    input.focus?.();
  });
  on(sql, 'click', () => {
    sqlMode = !sqlMode;
    renderOutput();
  });
  on(tableName, 'input', renderOutput);
  on(filter, 'input', () => renderPreview());
  on(dedupe, 'click', () => {
    uniqueOnly = !uniqueOnly;
    const removedCount = renderPreview();
    notify(uniqueOnly ? `已去除 ${removedCount} 行重复数据` : '已撤销去重');
  });
  on(preview, 'click', event => {
    const index = event.target.getAttribute('data-sort-column');
    if (index === null) return;
    const column = Number(index);
    if (column !== sortColumn) {
      sortColumn = column;
      sortDirection = 'asc';
    } else if (sortDirection === 'asc') sortDirection = 'desc';
    else sortColumn = -1;
    renderPreview(column);
  });
  on(stats, 'click', () => {
    const enabled = stats.getAttribute('aria-pressed') !== 'true';
    stats.setAttribute('aria-pressed', String(enabled));
    preview.setAttribute('data-hide-stats', String(!enabled));
  });
  async function copyValue(markdown) {
    const rows = previewRows;
    if (markdown && !rows.length) return;
    const value = markdown ? toMarkdownTablePreview(table.headers, rows, PREVIEW_LIMIT) : result;
    if (!value) return;
    const success = await copyText(api, view, value);
    if (disposed || (markdown ? rows !== previewRows : result !== value)) return;
    const message = success ? (markdown ? '已复制 Markdown 表格' : '已复制结果') : '复制失败，请手动复制';
    setStatus(message, success ? 'ok' : 'error');
    manualMarkdown.hidden = !markdown || success;
    manualMarkdown.value = manualMarkdown.hidden ? '' : value;
    if (!success) (markdown ? manualMarkdown : output).select?.();
    notify(message, success ? 'success' : 'error');
  }
  on(copy, 'click', () => copyValue(false));
  on(copyMarkdown, 'click', () => copyValue(true));
  for (const control of [delimiter, formulas.control, types.control]) {
    on(control, 'change', () => {
      preferencesEdited = true;
      savePreferences({
        delimiter: delimiter.value,
        neutralizeFormulas: formulas.control.checked,
        inferTypes: types.control.checked,
      });
      if (control === delimiter && toJson) convert();
      else if (!sqlMode) renderOutput();
    });
  }

  setMode(true);
  readPreferences(stores, prefs => {
    if (disposed || preferencesEdited) return;
    const previousDelimiter = delimiter.value;
    if (DELIMITERS.has(prefs.delimiter)) delimiter.value = prefs.delimiter;
    if (typeof prefs.neutralizeFormulas === 'boolean') formulas.control.checked = prefs.neutralizeFormulas;
    if (typeof prefs.inferTypes === 'boolean') types.control.checked = prefs.inferTypes;
    if (toJson && delimiter.value !== previousDelimiter) convert();
    else renderOutput();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of listeners) remove();
      listeners.length = 0;
      table = null;
      previewRows = [];
      filter.value = manualMarkdown.value = '';
      input.value = output.value = tableName.value = result = '';
      preview.textContent = '';
      workbench.remove();
      releaseStyles();
    },
  };
}
