import {
  MAX_COLS, MAX_ROWS, addColumn, addRow, removeColumn, removeRow, setAlignment, setCell,
  parsePastedTable, renderDelimited, renderHtmlTable, renderJsonArray, renderMarkdownTable,
  deserializeTable, serializeTable, sortByColumn, transposeTable,
} from './table-core.mjs';
import { injectTableStyles } from './table-styles.mjs';

const STORAGE_KEY = 'markdown-table-craft:v1';
const FORMATS = ['Markdown', 'CSV', 'TSV', 'JSON', 'HTML'];
const NEXT = { left: 'center', center: 'right', right: 'left' };
const ALIGN_LABEL = { left: '左对齐', center: '居中对齐', right: '右对齐' };
const PATHS = {
  table: 'M5 3.5h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2ZM3 9h18M3 14.75h18M9 9v11.5',
  sample: 'm12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  transpose: 'M4 4h16v16H4zM4 10h6V4m4 16v-6h6M4 4l16 16',
  sort: 'm7 9 5-5 5 5M7 15l5 5 5-5',
  asc: 'M12 20V4m-6 6 6-6 6 6',
  desc: 'M12 4v16m-6-6 6 6 6-6',
  left: 'M4 5h16M4 10h10M4 15h16M4 20h8',
  center: 'M4 5h16M7 10h10M4 15h16M8 20h8',
  right: 'M4 5h16M10 10h10M4 15h16M12 20h8',
  paste: 'M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM12 10v7m-3-3 3 3 3-3',
  copy: 'M10 9h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM15 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2',
  check: 'm5 12 5 5L20 7',
};

let instanceId = 0;
let memoryArchive = null;

function example() {
  return {
    rows: [
      ['项目', '负责人', '状态', '进度'],
      ['交互设计', '林夏', '已完成', '100%'],
      ['前端开发', '周明', '进行中', '75%'],
      ['测试验收', '陈晨', '待开始', '0%'],
    ],
    alignments: ['left', 'center', 'center', 'right'],
  };
}

function storageOptions(api, view) {
  const options = [];
  for (const getStore of [() => api.storage, () => view.localStorage]) {
    try {
      const store = getStore();
      const read = store?.getItem ?? store?.get;
      const write = store?.setItem ?? store?.set;
      if (typeof read === 'function' && typeof write === 'function') {
        options.push({
          read: () => read.call(store, STORAGE_KEY),
          write: value => write.call(store, STORAGE_KEY, value),
          label: '已保存',
        });
      }
    } catch { /* Accessing localStorage itself may throw in a sandbox. */ }
  }
  options.push({
    read: () => memoryArchive,
    write: value => { memoryArchive = value; },
    label: '仅本次',
  });
  return options;
}

async function copyText(api, view, text) {
  try {
    const clipboard = api.clipboard;
    if (typeof clipboard === 'function') return await api.clipboard(text);
    if (clipboard?.writeText) return await clipboard.writeText(text);
    if (clipboard?.write) return await clipboard.write(text);
  } catch { /* Try the browser's clipboard instead. */ }
  return view.navigator.clipboard.writeText(text);
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const tree = root.getRootNode();
  const releaseStyles = injectTableStyles(tree.host ? tree : doc);
  const id = `mtc-${++instanceId}`;
  const events = new view.AbortController();
  const stores = storageOptions(api, view);
  let disposed = false;
  let table = example();
  let selected = null;
  let pendingImport = null;
  let format = FORMATS[0];
  let dirty = false;
  let saving = false;
  let queuedSave = null;
  let saveTimer, noticeTimer, copyTimer;

  function on(target, type, callback) {
    target.addEventListener(type, callback, { signal: events.signal });
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', PATHS[name]);
    svg.append(path);
    return svg;
  }

  function button(label, glyph, title = label) {
    const btn = el('button', 'mtc-button');
    btn.type = 'button';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    if (glyph) btn.append(icon(glyph));
    if (label) btn.append(label);
    return btn;
  }

  const shell = el('section', 'mtc');
  shell.setAttribute('aria-label', 'Markdown 表格工坊');
  const layout = el('div', 'mtc-layout');
  const head = el('header', 'mtc-head');
  const logo = el('span', 'mtc-logo');
  logo.append(icon('table'));
  const saved = el('span', 'mtc-saved', '自动保存');
  const sample = button('载入示例', 'sample');
  head.append(logo, el('h2', '', 'Markdown 表格工坊'), saved, sample);
  const work = el('div', 'mtc-work');
  const inputs = el('div', 'mtc-inputs');
  const notice = el('div', 'mtc-notice');
  notice.setAttribute('role', 'status');
  const noticeText = el('span');
  notice.append(noticeText);
  shell.append(layout, notice);
  layout.append(head, work);
  work.append(inputs);

  function panel(parent, name, title) {
    const section = el('section', `mtc-panel mtc-${name}`);
    const tools = el('div', 'mtc-tools');
    tools.append(el('h3', '', title));
    section.append(tools);
    parent.append(section);
    return { section, tools };
  }

  const editor = panel(inputs, 'editor', '编辑表格');
  const count = el('span', 'mtc-count');
  const transpose = button('转置表格', 'transpose');
  transpose.classList.add('mtc-transpose');
  const rowAdd = button('行', 'plus', '添加行');
  const rowRemove = button('行', 'minus', '删除行');
  const colAdd = button('列', 'plus', '添加列');
  const colRemove = button('列', 'minus', '删除列');
  const dimensions = el('div', 'mtc-dimensions');
  const rowGroup = el('div', 'mtc-group');
  const colGroup = el('div', 'mtc-group');
  rowGroup.append(rowAdd, rowRemove);
  colGroup.append(colAdd, colRemove);
  dimensions.append(rowGroup, colGroup);
  editor.tools.append(count, transpose, dimensions);
  const scroll = el('div', 'mtc-scroll');
  const grid = el('table', 'mtc-grid');
  grid.setAttribute('aria-label', '可编辑表格，第一行为表头');
  scroll.append(grid);
  const hints = el('div', 'mtc-hints');
  const hint = el('span');
  hint.id = `${id}-hint`;
  const selection = el('span');
  hints.append(icon('sort'), hint, selection);
  editor.section.append(scroll, hints);

  const importer = panel(inputs, 'import', '粘贴导入');
  const detected = el('span', 'mtc-detected');
  detected.setAttribute('aria-live', 'polite');
  const apply = button('导入表格', 'paste');
  const paste = el('textarea', 'mtc-paste');
  paste.setAttribute('aria-label', '粘贴 Markdown、CSV 或 TSV');
  paste.placeholder = '在这里粘贴 Markdown 表格、CSV 或 TSV 内容…';
  paste.rows = 3;
  paste.spellcheck = false;
  importer.tools.append(detected, apply);
  importer.section.append(paste);

  const exporter = panel(work, 'export', '导出预览');
  const prettyGroup = el('div', 'mtc-pretty');
  prettyGroup.setAttribute('role', 'radiogroup');
  prettyGroup.setAttribute('aria-label', 'Markdown 排版');
  function layoutOption(text, checked) {
    const label = el('label');
    const input = el('input');
    input.type = 'radio';
    input.name = `${id}-pretty`;
    input.checked = checked;
    label.append(input, el('span', '', text));
    prettyGroup.append(label);
    return input;
  }
  layoutOption('紧凑', false);
  const pretty = layoutOption('美化对齐', true);
  const copy = button('复制', 'copy', '复制');
  copy.classList.add('mtc-primary');
  exporter.tools.append(prettyGroup, copy);
  const tabs = el('div', 'mtc-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '导出格式');
  const codeArea = el('div', 'mtc-code-area');
  codeArea.id = `${id}-preview`;
  codeArea.setAttribute('role', 'tabpanel');
  codeArea.tabIndex = 0;
  const lineNumbers = el('pre', 'mtc-lines');
  lineNumbers.setAttribute('aria-hidden', 'true');
  const output = el('pre', 'mtc-output');
  codeArea.append(lineNumbers, output);
  const meta = el('div', 'mtc-meta');
  const chars = el('span');
  meta.append(el('span', 'mtc-live', '实时更新'), chars);
  exporter.section.append(tabs, codeArea, meta);
  for (const name of FORMATS) {
    const tab = button(name);
    tab.id = `${id}-${name}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', codeArea.id);
    tabs.append(tab);
    on(tab, 'click', () => activate(name));
  }

  function notify(message, type = 'success') {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return api.toast(message, type);
      if (api.toast?.[type]) return api.toast[type](message);
      if (api.toast?.show) return api.toast.show(message, type);
    } catch { /* Use the local status message. */ }
    clearTimeout(noticeTimer);
    noticeText.textContent = message;
    noticeTimer = setTimeout(() => { noticeText.textContent = ''; }, 2400);
  }

  function preview() {
    let text;
    switch (format) {
      case 'CSV': text = renderDelimited(table); break;
      case 'TSV': text = renderDelimited(table, '\t'); break;
      case 'JSON': text = renderJsonArray(table); break;
      case 'HTML': text = renderHtmlTable(table); break;
      default: text = renderMarkdownTable(table, { pretty: pretty.checked });
    }
    output.textContent = text;
    const lines = text.split('\n').length;
    lineNumbers.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
    chars.textContent = `${lines} 行 · ${text.length} 字符`;
  }

  function activate(name) {
    format = name;
    prettyGroup.hidden = name !== 'Markdown';
    for (const tab of tabs.children) {
      const active = tab.textContent === name;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active) codeArea.setAttribute('aria-labelledby', tab.id);
    }
    preview();
    codeArea.scrollTop = codeArea.scrollLeft = 0;
  }

  function select(row, col) {
    selected = row == null ? null : { row, col };
    selection.textContent = selected ? `第 ${row + 1} 行 · 第 ${col + 1} 列` : 'Shift + Enter 换行';
    rowRemove.title = `删除第 ${(selected?.row ?? table.rows.length - 1) + 1} 行`;
    colRemove.title = `删除第 ${(selected?.col ?? table.alignments.length - 1) + 1} 列`;
  }

  function alignButton(btn, col) {
    const align = table.alignments[col];
    btn.title = `第 ${col + 1} 列：${ALIGN_LABEL[align]}，点击切换${ALIGN_LABEL[NEXT[align]]}`;
    btn.setAttribute('aria-label', btn.title);
    btn.replaceChildren(icon(align));
  }

  function sortButton(btn, order) {
    const th = btn.closest('th');
    if (order) th.setAttribute('aria-sort', order === 'asc' ? 'ascending' : 'descending');
    else th.removeAttribute('aria-sort');
    const action = order === 'asc' ? '降序' : '升序';
    btn.title = `第 ${+btn.dataset.col + 1} 列：点击按${action}排序`;
    btn.setAttribute('aria-label', btn.title);
    btn.replaceChildren(icon(order ?? 'sort'));
  }

  function sortColumn(btn, col) {
    const th = btn.closest('th');
    const previous = grid.querySelector('th[aria-sort]');
    const order = th.getAttribute('aria-sort') === 'ascending' ? 'desc' : 'asc';
    if (previous && previous !== th) sortButton(previous.querySelector('.mtc-sort'));
    sortButton(btn, order);
    change(sortByColumn(table, col, order));
    // Reuse the grid so the header button keeps focus and its horizontal position.
    for (const field of grid.tBodies[0].querySelectorAll('textarea')) {
      field.value = table.rows[field.dataset.row][field.dataset.col];
    }
    select(null);
    scroll.scrollTop = 0;
  }

  function drawGrid() {
    const head = el('thead');
    const body = el('tbody');
    table.rows.forEach((cells, r) => {
      const tr = el('tr');
      const number = el('th', 'mtc-index', r + 1);
      number.scope = 'row';
      tr.append(number);
      cells.forEach((value, c) => {
        const td = el(r === 0 ? 'th' : 'td');
        if (r === 0) td.scope = 'col';
        td.style.textAlign = table.alignments[c];
        const box = el('div', 'mtc-box');
        const field = el('textarea', 'mtc-cell');
        field.rows = 1;
        field.spellcheck = false;
        field.dataset.row = r;
        field.dataset.col = c;
        field.value = value;
        field.setAttribute('aria-label', `${r === 0 ? '表头' : `第 ${r + 1} 行`}，第 ${c + 1} 列`);
        box.append(field);
        td.append(box);
        if (r === 0) {
          const align = button('');
          align.classList.add('mtc-align');
          align.dataset.col = c;
          alignButton(align, c);
          const sort = button('');
          sort.classList.add('mtc-sort');
          sort.dataset.col = c;
          sort.disabled = table.rows.length < 3;
          box.append(align, sort);
          sortButton(sort);
        }
        tr.append(td);
      });
      (r === 0 ? head : body).append(tr);
    });
    grid.replaceChildren(head, body);
    grid.style.setProperty('--mtc-cols', table.alignments.length);
    count.textContent = `${table.rows.length} × ${table.alignments.length}`;
    count.title = `${table.rows.length} 行（含表头） × ${table.alignments.length} 列`;
    const clipped = table.rows.length > MAX_COLS;
    hint.textContent = clipped ? `转置仅保留前 ${MAX_COLS} 行（含表头）` : '点击表头图标切换对齐或排序';
    hint.classList.toggle('mtc-error', clipped);
    transpose.title = clipped ? hint.textContent : '行列互换，重置为左对齐';
    if (clipped) transpose.setAttribute('aria-describedby', hint.id);
    else transpose.removeAttribute('aria-describedby');
    rowRemove.disabled = table.rows.length === 1;
    colRemove.disabled = table.alignments.length === 1;
    rowAdd.disabled = table.rows.length >= MAX_ROWS;
    colAdd.disabled = table.alignments.length >= MAX_COLS;
    select(null);
  }

  function focusCell(row, col) {
    grid.rows[row].cells[col + 1].querySelector('textarea').focus();
  }

  // Serialize async writes and coalesce edits made while a host write is in flight.
  async function flush() {
    if (saving) return;
    saving = true;
    while (queuedSave !== null) {
      const data = serializeTable(queuedSave);
      queuedSave = null;
      for (const store of stores) {
        try {
          await store.write(data);
          if (!disposed && queuedSave === null) saved.textContent = store.label;
          break;
        } catch { /* Quota or permissions: try the next storage tier. */ }
      }
    }
    saving = false;
  }

  function change(next) {
    table = next;
    dirty = true;
    preview();
    queuedSave = table;
    saved.textContent = '保存中';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 200);
  }

  function replace(next, row, col) {
    change(next);
    drawGrid();
    if (row != null) focusCell(Math.min(row, table.rows.length - 1), Math.min(col, table.alignments.length - 1));
    else scroll.scrollTop = scroll.scrollLeft = 0;
  }

  async function restore() {
    for (const store of stores) {
      if (dirty || disposed) return;
      let data;
      try {
        data = store.read();
        if (typeof data?.then === 'function') data = await data;
      } catch { continue; }
      if (dirty || disposed) return;
      if (data == null) continue;
      table = deserializeTable(data);
      drawGrid();
      preview();
      saved.textContent = store.label;
      return;
    }
  }

  function inspectPaste() {
    pendingImport = null;
    detected.textContent = '自动识别格式';
    detected.classList.remove('mtc-error');
    if (paste.value.trim()) {
      try {
        const result = parsePastedTable(paste.value);
        pendingImport = result.table;
        detected.textContent = `${result.format} · ${pendingImport.rows.length} × ${pendingImport.alignments.length}`;
      } catch (error) {
        detected.classList.add('mtc-error');
        detected.textContent = error.message;
      }
    }
    apply.disabled = !pendingImport;
  }

  on(grid, 'focusin', ({ target }) => {
    if (target.matches('textarea')) select(+target.dataset.row, +target.dataset.col);
  });
  on(grid, 'input', ({ target }) => {
    if (!target.matches('textarea')) return;
    const row = +target.dataset.row;
    const col = +target.dataset.col;
    const th = grid.rows[0].cells[col + 1];
    if (row > 0 && th.hasAttribute('aria-sort')) sortButton(th.querySelector('.mtc-sort'));
    change(setCell(table, row, col, target.value));
  });
  on(grid, 'click', event => {
    const btn = event.target.closest('.mtc-align, .mtc-sort');
    if (!btn || btn.disabled) return;
    const col = +btn.dataset.col;
    if (btn.classList.contains('mtc-sort')) return sortColumn(btn, col);
    change(setAlignment(table, col, NEXT[table.alignments[col]]));
    alignButton(btn, col);
    for (const row of grid.rows) row.cells[col + 1].style.textAlign = table.alignments[col];
  });
  on(grid, 'keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !event.target.matches('textarea')) return;
    event.preventDefault();
    const row = +event.target.dataset.row + 1;
    const col = +event.target.dataset.col;
    if (row < table.rows.length) focusCell(row, col);
    else if (!rowAdd.disabled) replace(addRow(table), row, col);
  });
  on(rowAdd, 'click', () => replace(addRow(table), table.rows.length, selected?.col ?? 0));
  on(colAdd, 'click', () => replace(addColumn(table), selected?.row ?? 0, table.alignments.length));
  on(rowRemove, 'click', () => replace(removeRow(table, selected?.row), selected?.row, selected?.col));
  on(colRemove, 'click', () => replace(removeColumn(table, selected?.col), selected?.row, selected?.col));
  on(transpose, 'click', () => {
    const clipped = table.rows.length > MAX_COLS;
    replace(transposeTable(table));
    notify(clipped ? `已转置，保留原表前 ${MAX_COLS} 行` : '已转置表格');
  });
  on(sample, 'click', () => {
    replace(example());
    notify('已载入示例');
  });
  on(paste, 'input', inspectPaste);
  on(paste, 'keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      apply.click();
    }
  });
  on(apply, 'click', () => {
    if (!pendingImport) return;
    replace(pendingImport);
    paste.value = '';
    inspectPaste();
    notify('已导入表格');
  });
  on(prettyGroup, 'change', preview);
  on(tabs, 'keydown', event => {
    const index = FORMATS.indexOf(format);
    const count = FORMATS.length;
    const next = { ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count, Home: 0, End: count - 1 }[event.key];
    if (next == null) return;
    event.preventDefault();
    activate(FORMATS[next]);
    tabs.children[next].focus();
  });
  on(copy, 'click', async () => {
    const name = format;
    try {
      await copyText(api, view, output.textContent);
    } catch {
      if (disposed) return;
      view.getSelection()?.selectAllChildren(output);
      notify('无法访问剪贴板，请手动复制选中内容', 'error');
      return;
    }
    if (disposed) return;
    clearTimeout(copyTimer);
    copy.replaceChildren(icon('check'), '已复制');
    copyTimer = setTimeout(() => copy.replaceChildren(icon('copy'), '复制'), 1500);
    notify(`已复制 ${name}`);
  });

  drawGrid();
  activate(format);
  inspectPaste();
  root.append(shell);
  restore();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      events.abort();
      clearTimeout(saveTimer);
      clearTimeout(noticeTimer);
      clearTimeout(copyTimer);
      flush();
      shell.remove();
      releaseStyles();
    },
  };
}
