import {
  COLUMNS, KANBAN_TEMPLATES, PRIORITIES, addCard, checkWipLimit, createBoardState, deleteCard,
  deserializeBoard, exportBoardMarkdown, filterAndSortCards, mergeBoardJson, moveCard,
  serializeBoard, summarizeBoard, updateCard,
} from './kanban-core.mjs';
import { injectKanbanStyles } from './kanban-styles.mjs';

export const STORAGE_KEY = 'kanban-mini-board:v1';

// 仅在访问当前层时读取宿主属性：某些浏览器在读取 localStorage 属性时就会抛错。
function boardStorage(api, view, status) {
  const stores = [() => api.storage, () => view.localStorage];
  const labels = ['工作台存储', '本地存储', '仅本次有效'];
  let tier = 0;
  let writing = false;
  let pending = null;

  function adapter() {
    const store = stores[tier]();
    const get = store?.getItem ?? store?.get;
    const set = store?.setItem ?? store?.set;
    if (typeof get !== 'function' || typeof set !== 'function') return null;
    return { read: () => get.call(store, STORAGE_KEY), write: data => set.call(store, STORAGE_KEY, data) };
  }

  async function load(ready) {
    let raw;
    for (; tier < stores.length; tier++) {
      try {
        const store = adapter();
        if (!store) continue;
        const result = store.read();
        raw = result?.then ? await result : result;
        break;
      } catch { /* 尝试下一层 */ }
    }
    status(labels[tier]);
    ready(deserializeBoard(raw));
  }

  // 同步存储即时写入；异步存储至多保留一个待写的最新快照，防止旧写入覆盖新写入。
  async function save(state) {
    if (tier === stores.length) return;
    pending = serializeBoard(state);
    if (writing) return;
    writing = true;
    while (pending !== null && tier < stores.length) {
      const data = pending;
      pending = null;
      try {
        const store = adapter();
        if (!store) throw new Error('存储不可用');
        let result = store.write(data);
        if (result?.then) {
          status('保存中…');
          result = await result;
        }
        if (result === false) throw new Error('写入失败');
      } catch {
        tier++;
        pending ??= data;
      }
    }
    pending = null;
    writing = false;
    status(labels[tier]);
  }
  return { load, save };
}

async function copyText(api, view, text) {
  for (const source of [() => api.clipboard, () => view.navigator?.clipboard]) {
    try {
      const clipboard = source();
      if (!clipboard) continue;
      const result = typeof clipboard === 'function'
        ? clipboard.call(api, text) : clipboard.writeText(text);
      if (await result !== false) return true;
    } catch { /* 剪贴板权限不足时允许手动复制 */ }
  }
  return false;
}

const paths = {
  board: 'M4 5h4v14H4z M10 5h4v8h-4z M16 5h4v11h-4z',
  template: 'M3 4h18v16H3z M3 10h18 M10 10v10',
  backup: 'M8 3H7a2 2 0 0 0-2 2v5l-2 2 2 2v5a2 2 0 0 0 2 2h1 M16 3h1a2 2 0 0 1 2 2v5l2 2-2 2v5a2 2 0 0 1-2 2h-1',
  import: 'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',
  copy: 'M9 9h11v12H9z M15 6V3H4v12h2',
  clear: 'M20 3l-8 8 M10 9l5 5-4 6H3v-2c3-1 4-4 5-7z M7 20l2-3 M15 20h6',
  plus: 'M5 12h14 M12 5v14',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z M15.5 15.5L21 21',
  filter: 'M3 5h18l-7 8v5l-4 2v-7z',
  flag: 'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0',
  down: 'M6 9l6 6 6-6',
  todo: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  doing: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 3v9l6.4 6.4',
  done: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M8 12l3 3 5-6',
  edit: 'M4 16L16 4l4 4L8 20l-5 1z M13 7l4 4',
  delete: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
};

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const releaseStyles = injectKanbanStyles(doc);
  const listeners = [];
  let disposed = false;
  let state = createBoardState();
  let editingId;

  function on(node, type, listener) {
    node.addEventListener(type, listener);
    listeners.push(() => node.removeEventListener(type, listener));
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `kmb-icon kmb-icon-${name}`);
    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }

  function button(action, label, glyph, style = '', iconOnly = false) {
    const node = el('button', `kmb-button ${style}`);
    node.type = 'button';
    node.dataset.action = action;
    if (glyph) node.append(icon(glyph));
    if (iconOnly) {
      node.title = label;
      node.setAttribute('aria-label', label);
    } else node.append(el('span', '', label));
    return node;
  }

  function field(name, label, placeholder, tag = 'input') {
    const input = el(tag, 'kmb-input');
    input.name = name;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', label);
    return input;
  }

  function prioritySelect(name, label, value) {
    const filter = value === 'all';
    const wrap = el('div', 'kmb-select');
    const select = el('select');
    select.name = name;
    select.setAttribute('aria-label', label);
    const choices = filter ? [{ id: 'all', label: '全部' }, ...PRIORITIES] : PRIORITIES;
    for (const choice of choices) {
      const option = el('option', '', `${choice.label}优先级`);
      option.value = choice.id;
      select.append(option);
    }
    select.value = value;
    wrap.dataset.priority = value;
    wrap.append(icon(filter ? 'filter' : 'flag'), select, icon('down'));
    return { wrap, select };
  }

  const app = el('section', 'kmb');
  app.setAttribute('aria-label', '任务看板');
  const header = el('header', 'kmb-header');
  const identity = el('div', 'kmb-identity');
  const mark = el('span', 'kmb-mark');
  mark.append(icon('board'));
  const storageLabel = el('span', 'kmb-storage', '载入中…');
  const storage = boardStorage(api, view, label => {
    if (!disposed) storageLabel.textContent = label;
  });
  identity.append(mark, el('h2', '', '任务看板'), storageLabel);
  const actions = el('div', 'kmb-actions');
  const templateBox = el('div', 'kmb-select kmb-templates');
  const picker = el('select');
  picker.name = 'template';
  picker.setAttribute('aria-label', '载入模板');
  for (const item of [{ id: '', name: '载入模板' }, ...KANBAN_TEMPLATES]) {
    const option = el('option', '', item.name);
    option.value = item.id;
    picker.append(option);
  }
  templateBox.append(icon('template'), picker, icon('down'));
  const importButton = button('import', '导入 JSON', 'import');
  const backupButton = button('backup', '复制 JSON 备份', 'backup');
  const exportButton = button('export', '导出 Markdown', 'copy');
  const clearButton = button('clear', '清理已完成', 'clear', 'kmb-danger');
  actions.append(templateBox, importButton, backupButton, exportButton, clearButton);
  header.append(identity, actions);

  const summary = el('section', 'kmb-summary');
  summary.setAttribute('aria-label', '全部任务统计');
  const completion = el('div', 'kmb-completion');
  const progressText = el('div', 'kmb-progress-text');
  const percent = el('strong');
  progressText.append(el('span', '', '完成进度'), percent);
  const track = el('div', 'kmb-track');
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', '完成率');
  const fill = el('div', 'kmb-fill');
  track.append(fill);
  completion.append(progressText, track);
  summary.append(completion);

  const tools = el('div', 'kmb-tools');
  const composer = el('form', 'kmb-composer');
  composer.setAttribute('aria-label', '快速新建');
  const title = field('title', '任务标题', '输入任务标题，按回车添加');
  const priority = prioritySelect('priority', '新任务优先级', 'medium');
  const addButton = button('add', '添加任务', 'plus', 'kmb-primary');
  addButton.type = 'submit';
  composer.append(title, priority.wrap, addButton);
  const filters = el('div', 'kmb-filters');
  const searchBox = el('div', 'kmb-search');
  const search = field('search', '搜索任务、备注或标签', '搜索任务…');
  search.type = 'search';
  searchBox.append(icon('search'), search);
  const filter = prioritySelect('filter', '筛选优先级', 'all');
  filters.append(searchBox, filter.wrap);
  tools.append(composer, filters);

  const notice = el('div', 'kmb-notice');
  notice.setAttribute('role', 'status');
  const manual = el('div', 'kmb-manual');
  const copyOutput = field('markdown', '看板 Markdown', '', 'textarea');
  copyOutput.readOnly = true;
  let copySource;
  const closeManual = button('close', '关闭');
  manual.append(copyOutput, closeManual);
  manual.hidden = true;

  const columns = el('div', 'kmb-columns');
  const wipBadge = el('span', 'kmb-wip');
  wipBadge.title = '全部进行中任务数 / 建议上限';
  const wipTip = el('p', 'kmb-wip-tip');
  wipTip.setAttribute('role', 'status');
  const lanes = COLUMNS.map(({ id, label }) => {
    const metric = el('div', `kmb-metric kmb-${id}`);
    const total = el('strong');
    metric.append(icon(id), el('span', '', label), total);
    summary.append(metric);

    const lane = el('section', `kmb-lane kmb-${id}`);
    lane.dataset.column = id;
    lane.setAttribute('aria-label', label);
    const heading = el('h3');
    const count = el('span', 'kmb-count');
    heading.append(icon(id), el('span', '', label), count);
    const list = el('div', 'kmb-list');
    lane.append(heading);
    if (id === 'doing') {
      heading.append(wipBadge);
      lane.append(wipTip);
    }
    lane.append(list);
    columns.append(lane);
    return { id, label, count, total, list };
  });

  const dialog = el('dialog', 'kmb-dialog');
  dialog.setAttribute('aria-label', '编辑任务');
  const editor = el('form', 'kmb-editor');
  const editTitle = field('editTitle', '编辑标题', '标题');
  const editNote = field('note', '备注', '可选', 'textarea');
  const editTags = field('tags', '标签', '多个标签用逗号分隔');
  const editError = el('span', 'kmb-error');
  editError.setAttribute('role', 'alert');
  editor.append(el('h3', '', '编辑任务'));
  for (const [text, input] of [['标题', editTitle], ['备注', editNote], ['标签', editTags]]) {
    const label = el('label', '', text);
    label.append(input);
    editor.append(label);
  }
  const editActions = el('div', 'kmb-actions');
  const cancel = button('cancel', '取消');
  const save = button('save', '保存', null, 'kmb-primary');
  save.type = 'submit';
  editActions.append(cancel, save);
  editor.append(editError, editActions);
  dialog.append(editor);
  const importDialog = el('dialog', 'kmb-dialog');
  const importForm = el('form', 'kmb-editor');
  const importTitle = el('h3');
  const importInfo = el('p');
  const importText = field('importJson', 'JSON 备份内容', '在这里粘贴 JSON 备份', 'textarea');
  const importError = el('span', 'kmb-error');
  importError.setAttribute('role', 'alert');
  const importActions = el('div', 'kmb-actions');
  const cancelImport = button('cancel-import', '取消');
  const confirmImport = button('confirm-import', '确认追加', 'plus', 'kmb-primary');
  confirmImport.type = 'submit';
  importActions.append(cancelImport, confirmImport);
  importForm.append(importTitle, importInfo, importText, importError, importActions);
  importDialog.append(importForm);
  app.append(header, summary, tools, notice, manual, columns, dialog, importDialog);
  root.append(app);

  function announce(message, visible = false) {
    notice.className = visible ? 'kmb-notice' : 'kmb-sr';
    notice.textContent = message;
    if (visible) {
      try { Promise.resolve(api.toast?.(message)).catch(() => {}); } catch { /* 有行内提示 */ }
    }
  }

  const controls = new Map();
  function cardNode(card, index) {
    const node = el('article', 'kmb-card');
    node.dataset.id = card.id;
    node.setAttribute('aria-label', card.title);
    const row = el('div', 'kmb-row');
    const choice = prioritySelect('cardPriority', `优先级：${card.title}`, card.priority);
    const edit = button('edit', `编辑：${card.title}`, 'edit', 'kmb-quiet', true);
    const remove = button('delete', `删除：${card.title}`, 'delete', 'kmb-quiet kmb-danger', true);
    row.append(choice.wrap, edit, remove);
    node.append(row, el('h4', '', card.title));
    if (card.note) node.append(el('p', '', card.note));
    if (card.tags.length) {
      const tags = el('div', 'kmb-tags');
      for (const tag of card.tags) tags.append(el('span', '', `#${tag}`));
      node.append(tags);
    }
    const nav = el('div', 'kmb-nav');
    const previous = button('previous', '← 上一列');
    const next = button('next', '→ 下一列');
    previous.disabled = index === 0;
    next.disabled = index === COLUMNS.length - 1;
    if (!previous.disabled) previous.setAttribute('aria-label', `上一列：将「${card.title}」移到${COLUMNS[index - 1].label}`);
    if (!next.disabled) next.setAttribute('aria-label', `下一列：将「${card.title}」移到${COLUMNS[index + 1].label}`);
    nav.append(previous, next);
    node.append(nav);
    controls.set(card.id, { previous, next, edit, priority: choice.select });
    return node;
  }

  function renderCards() {
    controls.clear();
    const visible = filterAndSortCards(state.cards, search.value, filter.select.value);
    lanes.forEach(({ id, label, count, list }, index) => {
      const cards = visible.filter(card => card.column === id);
      count.textContent = String(cards.length);
      list.replaceChildren();
      for (const card of cards) list.append(cardNode(card, index));
      if (!cards.length) {
        const empty = el('div', 'kmb-empty');
        const sheet = el('div', 'kmb-sheet');
        sheet.append(icon(id));
        const text = search.value.trim() || filter.select.value !== 'all' ? '没有匹配的任务' : `暂无${label}任务`;
        empty.append(sheet, el('span', '', text));
        list.append(empty);
      }
    });
  }

  function render() {
    const stats = summarizeBoard(state);
    const value = stats.completionPercent;
    percent.textContent = `${value}%`;
    track.setAttribute('aria-valuenow', String(value));
    track.setAttribute('aria-valuetext', `共 ${stats.total} 项，已完成 ${stats.done} 项，完成率 ${value}%`);
    fill.style.transform = `scaleX(${value / 100})`;
    for (const lane of lanes) lane.total.textContent = String(stats[lane.id]);
    const wip = checkWipLimit(state);
    wipBadge.textContent = `WIP ${wip.count}/${wip.limit}`;
    wipBadge.dataset.exceeded = String(wip.exceeded);
    if (wipTip.textContent !== wip.tip) wipTip.textContent = wip.tip;
    clearButton.disabled = stats.done === 0;
    renderCards();
  }

  function commit(next, message, visible = false) {
    state = next;
    manual.hidden = true;
    render();
    storage.save(state);
    announce(message, visible);
  }

  // 卡片重排后，把键盘焦点交还给同一任务，抵达边界时切换到可用方向。
  function focusCard(id, action) {
    const group = controls.get(id);
    if (!group) return title.focus();
    const target = group[action];
    if (!target.disabled) target.focus();
    else (action === 'next' ? group.previous : group.next).focus();
  }

  on(composer, 'submit', event => {
    event.preventDefault();
    if (addButton.disabled) return;
    const result = addCard(state, { title: title.value, priority: priority.select.value, createdAt: Date.now() });
    title.setAttribute('aria-invalid', String(!result.ok));
    if (!result.ok) announce(result.error, true);
    else {
      title.value = '';
      search.value = '';
      filter.select.value = 'all';
      commit(result.state, `已添加：${result.card.title}`);
    }
    title.focus();
  });
  on(priority.select, 'change', () => { priority.wrap.dataset.priority = priority.select.value; });
  on(search, 'input', renderCards);
  on(filter.select, 'change', renderCards);
  on(columns, 'change', event => {
    const node = event.target.closest('[data-id]');
    if (!node) return;
    const id = node.dataset.id;
    const result = updateCard(state, id, { priority: event.target.value });
    if (!result.ok) return announce(result.error, true);
    commit(result.state, '已更新优先级');
    focusCard(id, 'priority');
  });
  on(columns, 'click', event => {
    const btn = event.target.closest('button');
    const node = btn?.closest('[data-id]');
    if (!node || btn.disabled) return;
    const card = state.cards.find(item => item.id === node.dataset.id);
    if (!card) return;
    const { action } = btn.dataset;
    if (action === 'edit') {
      editingId = card.id;
      editTitle.value = card.title;
      editNote.value = card.note;
      editTags.value = card.tags.join('，');
      editError.textContent = '';
      dialog.showModal();
      editTitle.focus();
    } else if (action === 'delete') {
      const keys = [...controls.keys()];
      const index = keys.indexOf(card.id);
      commit(deleteCard(state, card.id).state, `已删除：${card.title}`);
      focusCard(keys[index + 1] ?? keys[index - 1], 'edit');
    } else if (action === 'previous' || action === 'next') {
      const index = COLUMNS.findIndex(column => column.id === card.column);
      const target = COLUMNS[index + (action === 'next' ? 1 : -1)];
      if (!target) return;
      commit(moveCard(state, card.id, target.id).state, `已将「${card.title}」移到${target.label}`);
      focusCard(card.id, action);
    }
  });
  on(cancel, 'click', () => dialog.close());
  on(editor, 'submit', event => {
    event.preventDefault();
    const result = updateCard(state, editingId, {
      title: editTitle.value,
      note: editNote.value.trim(),
      tags: editTags.value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean),
    });
    if (!result.ok) {
      editError.textContent = result.error;
      editTitle.focus();
      return;
    }
    dialog.close();
    commit(result.state, '已保存修改');
    focusCard(editingId, 'edit');
  });
  on(clearButton, 'click', () => {
    const open = state.cards.filter(card => card.column !== 'done');
    commit(createBoardState(open), `已清理 ${state.cards.length - open.length} 项已完成任务`);
    title.focus();
  });
  function openImport(template) {
    importTitle.textContent = template ? `载入「${template.name}」` : '导入 JSON 备份';
    importDialog.setAttribute('aria-label', importTitle.textContent);
    const source = template ? `模板包含 ${template.cards.length} 项任务。` : '请粘贴完整的 JSON 备份。';
    importInfo.textContent = `${source}仅追加新任务，跳过重复 ID 和无效记录，保留现有任务。`;
    importText.hidden = Boolean(template);
    importText.value = template ? serializeBoard(template) : '';
    importError.textContent = '';
    importDialog.showModal();
    (template ? cancelImport : importText).focus();
  }
  on(picker, 'change', () => {
    const template = KANBAN_TEMPLATES.find(item => item.id === picker.value);
    picker.value = '';
    if (template && !picker.disabled) openImport(template);
  });
  on(importButton, 'click', () => openImport());
  on(cancelImport, 'click', () => importDialog.close());
  on(importForm, 'submit', event => {
    event.preventDefault();
    if (!importDialog.open) return;
    const result = mergeBoardJson(state, importText.value);
    if (result.error) {
      importError.textContent = result.error;
      importText.focus();
      return;
    }
    importDialog.close();
    const message = `已追加 ${result.addedCount} 项任务，跳过 ${result.skippedCount} 项`;
    if (!result.addedCount) return announce(message, true);
    search.value = '';
    filter.select.value = 'all';
    commit(result.state, message, true);
  });

  async function copyBoard(source, format, text) {
    const copied = await copyText(api, view, text);
    if (disposed) return;
    manual.hidden = copied;
    if (!copied) {
      copySource = source;
      copyOutput.name = source === backupButton ? 'json' : 'markdown';
      copyOutput.setAttribute('aria-label', `看板 ${format}`);
      copyOutput.value = text;
      copyOutput.focus();
      copyOutput.select();
    }
    announce(copied ? `${format}已复制到剪贴板` : `无法访问剪贴板，请手动复制 ${format}`, true);
  }
  on(exportButton, 'click', () => copyBoard(exportButton, 'Markdown', exportBoardMarkdown(state)));
  on(backupButton, 'click', () => copyBoard(backupButton, 'JSON 备份', serializeBoard(state)));
  on(closeManual, 'click', () => {
    manual.hidden = true;
    announce('');
    copySource.focus();
  });

  const initialControls = [title, priority.select, addButton, search, filter.select,
    picker, importButton, backupButton, exportButton, clearButton];
  for (const control of initialControls) control.disabled = true;
  app.setAttribute('aria-busy', 'true');
  storage.load(initial => {
    if (disposed) return;
    state = initial;
    for (const control of initialControls) control.disabled = false;
    app.setAttribute('aria-busy', 'false');
    render();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of listeners) off();
      listeners.length = 0;
      controls.clear();
      if (dialog.open) dialog.close();
      if (importDialog.open) importDialog.close();
      app.remove();
      releaseStyles();
    },
  };
}
