import {
  computeLineDiff, computeInlineDiff, computeSimilarity, extractHunkIndices,
  formatUnifiedDiff, serializeDraft, deserializeDraft,
  DEFAULT_LEFT_LABEL, DEFAULT_RIGHT_LABEL, MAX_DRAFT_CHARS, MAX_LINES,
} from './diff-viewer-core.mjs';
import { injectDiffViewerStyles } from './diff-viewer-styles.mjs';

const STORAGE_KEY = 'quick-diff-viewer:draft:v1';
let memoryDraft = null;

function draftStorage(api, win) {
  const stores = [api.storage];
  try {
    stores.push(win.localStorage);
  } catch { /* Storage can be disabled in embedded workbenches. */ }

  async function access(method, ...args) {
    for (const store of stores) {
      try {
        const read = store?.getItem ?? store?.get;
        const write = store?.setItem ?? store?.set;
        if (typeof read !== 'function' || typeof write !== 'function') continue;
        const operation = method === 'get' ? read : write;
        return await operation.call(store, STORAGE_KEY, ...args);
      } catch { /* Try the next backend. */ }
    }
    if (method === 'set') memoryDraft = args[0];
    return memoryDraft;
  }
  return { read: () => access('get'), write: raw => access('set', raw) };
}

async function copyText(api, win, text) {
  for (const get of [() => api.clipboard, () => win.navigator.clipboard]) {
    try {
      const clipboard = get();
      if (typeof clipboard === 'function') await clipboard.call(api, text);
      else if (typeof clipboard?.writeText === 'function') await clipboard.writeText(text);
      else continue;
      return true;
    } catch { /* The next provider may still have permission. */ }
  }
  return false;
}

const paths = {
  diff: 'M4 6h8M8 2v8M12 18h8M4 20 20 4',
  sample: 'M8 3H5v6l-2 3 2 3v6h3M16 3h3v6l2 3-2 3v6h-3M10 12h.1M14 12h.1',
  swap: 'M3 7h18l-4-4M21 17H3l4 4',
  clear: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  unified: 'M3 4h18v16H3zM3 12h18M8 4v16',
  split: 'M3 4h18v16H3zM12 4v16',
  previous: 'm6 15 6-6 6 6',
  next: 'm6 9 6 6 6-6',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  check: 'm4 12 5 5L20 6',
  empty: 'M9 4h12M9 12h8M9 20h12M2 4h4M4 2v4M2 20h4',
};

function createUI(doc) {
  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    const path = doc.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', paths[name]);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.8');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
    return svg;
  }

  function button(name, text) {
    const node = el('button', `qdv-${name}`);
    node.type = 'button';
    node.append(icon(name), el('span', '', text));
    return node;
  }

  const panel = el('section', 'qdv');
  panel.setAttribute('aria-label', '文本对比');
  const header = el('header', 'qdv-header');
  const title = el('h2', 'qdv-title');
  title.append(icon('diff'), el('span', '', '文本对比'));
  const actions = el('div', 'qdv-actions');
  const sample = button('sample', '载入示例');
  const swap = button('swap', '交换');
  const clear = button('clear', '清空');
  actions.append(sample, swap, clear);
  header.append(title, actions);

  const editors = el('div', 'qdv-editors');
  function editor(side, label) {
    const box = el('label', `qdv-editor qdv-${side}`);
    const head = el('span', 'qdv-editor-head');
    const count = el('span', 'qdv-count');
    count.title = '参与对比的行数';
    head.append(el('span', 'qdv-label', label), count);
    const input = el('textarea');
    input.setAttribute('aria-label', label);
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.placeholder = `在此粘贴${label}…`;
    box.append(head, input);
    editors.append(box);
    return { input, count };
  }
  const left = editor('left', '原始文本');
  const right = editor('right', '修改后文本');

  const options = el('div', 'qdv-options');
  const views = el('div', 'qdv-views');
  views.setAttribute('role', 'group');
  views.setAttribute('aria-label', '显示方式');
  const unified = button('unified', '统一视图');
  const split = button('split', '并排视图');
  views.append(unified, split);
  const flags = el('div', 'qdv-flags');
  function flag(label) {
    const box = el('label', 'qdv-flag');
    const input = el('input');
    input.type = 'checkbox';
    box.append(input, el('span', '', label));
    flags.append(box);
    return input;
  }
  const checks = {
    ignoreWhitespace: flag('忽略空白'),
    ignoreCase: flag('忽略大小写'),
    onlyChanges: flag('只看差异'),
  };
  options.append(views, flags);

  const notice = el('p', 'qdv-notice');
  notice.setAttribute('role', 'status');
  const result = el('div', 'qdv-result');
  const head = el('div', 'qdv-result-head');
  const summary = el('div', 'qdv-summary');
  summary.setAttribute('role', 'status');
  const added = el('span', 'qdv-badge qdv-added');
  const removed = el('span', 'qdv-badge qdv-removed');
  const unchanged = el('span', 'qdv-unchanged');
  const similarity = el('span', 'qdv-badge qdv-similarity');
  similarity.title = '相同行数的两倍占两侧参与对比总行数的百分比';
  summary.append(el('h3', '', '对比结果'), added, removed, unchanged, similarity);

  const navigation = el('div', 'qdv-navigation');
  const previous = button('previous', '上一处');
  const next = button('next', '下一处');
  for (const [node, label] of [[previous, '上一处差异'], [next, '下一处差异']]) {
    node.title = label;
    node.setAttribute('aria-label', label);
  }
  const position = el('span', 'qdv-position');
  position.setAttribute('role', 'status');
  navigation.append(previous, position, next);

  const exporter = el('div', 'qdv-export');
  function fileLabel(side, name, value) {
    const input = el('input', `qdv-${side}-label`);
    input.type = 'text';
    input.value = input.placeholder = value;
    input.spellcheck = false;
    input.setAttribute('aria-label', name);
    input.title = name;
    exporter.append(input);
    return input;
  }
  const leftLabel = fileLabel('left', '左侧补丁标签（---）', DEFAULT_LEFT_LABEL);
  const rightLabel = fileLabel('right', '右侧补丁标签（+++）', DEFAULT_RIGHT_LABEL);
  const copy = button('copy', '复制 Unified Diff');
  exporter.append(copy);
  head.append(summary, navigation, exporter);

  const manual = el('div', 'qdv-manual');
  manual.hidden = true;
  const close = el('button', '', '关闭');
  close.type = 'button';
  const patch = el('textarea');
  patch.readOnly = true;
  patch.setAttribute('aria-label', 'Unified Diff');
  manual.append(el('span', '', '剪贴板不可用，请手动复制：'), close, patch);

  const output = el('div', 'qdv-output');
  output.setAttribute('role', 'region');
  output.setAttribute('aria-label', '逐行差异');
  output.tabIndex = 0;
  result.append(head, manual, output);
  panel.append(header, editors, options, notice, result);
  return {
    el, icon, panel, sample, swap, clear, left, right, unified, split, checks,
    notice, added, removed, unchanged, similarity, previous, next, position,
    leftLabel, rightLabel, copy, manual, close, patch, output,
  };
}

function renderLines(ui, diff, { view, onlyChanges }) {
  const { el, output } = ui;
  const { lines, stats } = diff;
  if (!lines.length || (onlyChanges && !stats.added && !stats.removed)) {
    const empty = el('div', 'qdv-empty');
    const message = lines.length ? '当前选项下没有差异' : '输入文本或载入示例，即可查看差异';
    empty.append(ui.icon(lines.length ? 'check' : 'empty'), el('p', '', message));
    output.replaceChildren(empty);
    return [];
  }

  const split = view === 'split';
  const grid = el('div', 'qdv-grid');
  const hunks = [];

  function cell(line, side, parts) {
    if (!line) return el('div', 'qdv-blank');
    const row = el('div', `qdv-line qdv-${line.type}`);
    if (!split || side === 'left') row.append(el('span', 'qdv-num', line.leftLine));
    if (!split || side === 'right') row.append(el('span', 'qdv-num', line.rightLine));
    const sign = line.type === 'add' ? '+' : line.type === 'remove' ? '−' : '';
    const code = el('span', 'qdv-code');
    if (parts) {
      for (const part of parts) {
        code.append(el('span', part.type === 'equal' ? '' : 'qdv-mark', part.text));
      }
    } else {
      code.textContent = line[`${side}Text`];
    }
    if (line[`${side}NoNewline`]) {
      const marker = el('span', 'qdv-eof', '↵̸');
      marker.title = '文件末尾没有换行符';
      code.append(marker);
    }
    row.append(el('span', 'qdv-sign', sign), code);
    return row;
  }

  function pair(left, right) {
    const row = el('div', 'qdv-pair');
    row.append(left, right);
    return row;
  }

  let cursor = 0;
  function appendContext(end) {
    if (onlyChanges) {
      if (cursor > 0 && end < lines.length) {
        grid.append(el('div', 'qdv-gap', `省略 ${end - cursor} 行`));
      }
      cursor = end;
      return;
    }
    while (cursor < end) {
      const line = lines[cursor++];
      const left = cell(line, 'left');
      grid.append(split ? pair(left, cell(line, 'right')) : left);
    }
  }

  // Bound DOM growth for thousands of alternating one-character edits.
  let inlineBudget = 24_000;
  for (const start of extractHunkIndices(diff)) {
    appendContext(start);
    const hunk = el('div', 'qdv-hunk');
    hunks.push(hunk);
    grid.append(hunk);
    const before = [];
    const after = [];
    while (cursor < lines.length && lines[cursor].type !== 'equal') {
      const edit = lines[cursor++];
      (edit.type === 'remove' ? before : after).push(edit);
    }
    // Pair replacements by position. Unified view still shows the whole old block first.
    const additions = [];
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      let parts;
      if (before[i] && after[i] && inlineBudget > 0) {
        parts = computeInlineDiff(before[i].leftText, after[i].rightText);
        inlineBudget -= parts.left.length + parts.right.length;
      }
      if (split) {
        hunk.append(pair(cell(before[i], 'left', parts?.left), cell(after[i], 'right', parts?.right)));
      } else {
        if (before[i]) hunk.append(cell(before[i], 'left', parts?.left));
        if (after[i]) additions.push(cell(after[i], 'right', parts?.right));
      }
    }
    if (additions.length) hunk.append(...additions);
  }
  appendContext(lines.length);
  // Keep the sticky header outside the grid so hunk offsets exclude its height.
  if (split) {
    const columns = el('div', 'qdv-columns');
    columns.append(el('span', '', '原始文本'), el('span', '', '修改后文本'));
    output.replaceChildren(columns, grid);
  } else {
    output.replaceChildren(grid);
  }
  return hunks;
}

const exampleLeft = `{
  "name": "quick-diff-viewer",
  "version": "1.0.0",
  "view": "unified",
  "context": 3,
  "debug": true
}
`;
const exampleRight = `{
  "name": "quick-diff-viewer",
  "version": "1.1.0",
  "view": "split",
  "context": 3,
  "lineNumbers": true,
  "highlight": true
}
`;

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const storage = draftStorage(api, win);
  const ui = createUI(doc);
  const releaseStyles = injectDiffViewerStyles(doc);
  root.append(ui.panel);

  const cleanups = [];
  function on(node, event, handler) {
    node.addEventListener(event, handler);
    cleanups.push(() => node.removeEventListener(event, handler));
  }

  let disposed = false;
  let revision = 0;
  let view = 'unified';
  let diff;
  let hunks = [];
  let currentHunk = -1;
  let renderTimer, saveTimer, copyTimer, pendingSave;

  function currentDraft() {
    return {
      leftText: ui.left.input.value,
      rightText: ui.right.input.value,
      view,
      ignoreWhitespace: ui.checks.ignoreWhitespace.checked,
      ignoreCase: ui.checks.ignoreCase.checked,
      onlyChanges: ui.checks.onlyChanges.checked,
    };
  }

  function save() {
    saveTimer = undefined;
    const raw = serializeDraft(currentDraft());
    // Keep slow host writes in order even when a drawer closes mid-save.
    const write = () => storage.write(raw);
    const job = pendingSave ? pendingSave.then(write) : write();
    pendingSave = job;
    job.then(() => { if (pendingSave === job) pendingSave = undefined; });
  }

  function selectHunk(index) {
    hunks[currentHunk]?.setAttribute('aria-current', 'false');
    const target = hunks[index];
    currentHunk = target ? index : -1;
    ui.position.textContent = target ? `${index + 1} / ${hunks.length}` : `${hunks.length} 处`;
    if (target) {
      target.setAttribute('aria-current', 'true');
      ui.output.scrollTop = target.offsetTop;
    }
  }

  function navigate(step) {
    if (!hunks.length) return;
    const start = currentHunk < 0 && step < 0 ? 0 : currentHunk;
    selectHunk((start + step + hunks.length) % hunks.length);
  }

  function render() {
    const draft = currentDraft();
    diff = computeLineDiff(draft.leftText, draft.rightText, draft);
    const { added, removed, unchanged } = diff.stats;
    ui.left.count.textContent = `${removed + unchanged} 行`;
    ui.right.count.textContent = `${added + unchanged} 行`;
    ui.added.textContent = `+${added}`;
    ui.removed.textContent = `−${removed}`;
    ui.unchanged.textContent = `相同 ${unchanged}`;
    ui.similarity.textContent = `相似度 ${computeSimilarity(diff).toFixed(1)}%`;
    ui.added.title = `新增 ${added} 行`;
    ui.removed.title = `删除 ${removed} 行`;
    ui.unified.setAttribute('aria-pressed', String(view === 'unified'));
    ui.split.setAttribute('aria-pressed', String(view === 'split'));
    ui.clear.disabled = !draft.leftText && !draft.rightText;
    ui.swap.disabled = draft.leftText === draft.rightText;
    ui.copy.disabled = diff.truncated || (!added && !removed);
    const notices = [];
    if (diff.truncated) notices.push(`每侧只对比前 ${MAX_LINES} 行，结果已截断，无法复制完整补丁。`);
    if (Math.max(draft.leftText.length, draft.rightText.length) > MAX_DRAFT_CHARS) {
      notices.push(`草稿每侧仅保存前 ${MAX_DRAFT_CHARS} 个字符。`);
    }
    ui.notice.textContent = notices.join(' ');
    ui.notice.hidden = !notices.length;
    hunks = renderLines(ui, diff, draft);
    ui.previous.disabled = ui.next.disabled = !hunks.length;
    selectHunk(currentHunk);
  }

  function resetCopy() {
    clearTimeout(copyTimer);
    ui.copy.replaceChildren(ui.icon('copy'), ui.el('span', '', '复制 Unified Diff'));
    ui.manual.hidden = true;
    ui.patch.value = '';
  }

  function changed(kind) {
    revision++;
    if (kind !== 'display') currentHunk = -1;
    resetCopy();
    clearTimeout(renderTimer);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 350);
    if (kind === 'typing') {
      ui.previous.disabled = ui.next.disabled = ui.copy.disabled = true;
      renderTimer = setTimeout(render, 100);
    } else {
      ui.output.scrollTop = 0;
      render();
    }
  }

  function setTexts(left, right) {
    ui.left.input.value = left;
    ui.right.input.value = right;
    changed();
  }

  for (const { input } of [ui.left, ui.right]) on(input, 'input', () => changed('typing'));
  for (const input of Object.values(ui.checks)) {
    on(input, 'change', () => changed(input === ui.checks.onlyChanges ? 'display' : 'compare'));
  }
  for (const name of ['unified', 'split']) {
    on(ui[name], 'click', () => {
      view = name;
      changed('display');
    });
  }
  on(ui.previous, 'click', () => navigate(-1));
  on(ui.next, 'click', () => navigate(1));
  on(ui.sample, 'click', () => setTexts(exampleLeft, exampleRight));
  on(ui.swap, 'click', () => setTexts(ui.right.input.value, ui.left.input.value));
  on(ui.clear, 'click', () => {
    setTexts('', '');
    ui.left.input.focus();
  });
  on(ui.close, 'click', resetCopy);
  for (const input of [ui.leftLabel, ui.rightLabel]) on(input, 'input', resetCopy);
  on(ui.copy, 'click', async () => {
    if (ui.copy.disabled) return;
    const version = revision;
    const leftLabel = ui.leftLabel.value;
    const rightLabel = ui.rightLabel.value;
    const patch = formatUnifiedDiff(diff, {
      leftLabel: leftLabel.trim() || DEFAULT_LEFT_LABEL,
      rightLabel: rightLabel.trim() || DEFAULT_RIGHT_LABEL,
    });
    ui.copy.disabled = true;
    const copied = await copyText(api, win, patch);
    if (disposed || revision !== version) return;
    ui.copy.disabled = false;
    if (ui.leftLabel.value !== leftLabel || ui.rightLabel.value !== rightLabel) return;
    resetCopy();
    if (copied) {
      ui.copy.replaceChildren(ui.icon('check'), ui.el('span', '', '已复制'));
      copyTimer = setTimeout(resetCopy, 1600);
    } else {
      ui.manual.hidden = false;
      ui.patch.value = patch;
      ui.patch.focus();
      ui.patch.select();
    }
    const message = copied ? '已复制 Unified Diff' : '无法访问剪贴板，请手动复制';
    try {
      if (typeof api.toast === 'function') await api.toast(message);
      else await api.toast?.[copied ? 'success' : 'error']?.(message);
    } catch { /* The panel already displays the copy result. */ }
  });

  render();
  storage.read().then(raw => {
    if (disposed || revision || raw == null) return;
    const draft = deserializeDraft(raw);
    ui.left.input.value = draft.leftText;
    ui.right.input.value = draft.rightText;
    view = draft.view;
    for (const [name, input] of Object.entries(ui.checks)) input.checked = draft[name];
    render();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(renderTimer);
      clearTimeout(copyTimer);
      clearTimeout(saveTimer);
      if (saveTimer !== undefined) save();
      for (const cleanup of cleanups) cleanup();
      ui.panel.remove();
      releaseStyles();
    },
  };
}
