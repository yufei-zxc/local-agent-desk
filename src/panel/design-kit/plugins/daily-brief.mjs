import {
  DEFAULT_LIMIT, HISTORY_DAYS, MEMORY_LIMIT, PRESETS, SECTIONS, analyzeMemory, buildBrief,
  exportHistory, extractBrief, localDate, memoryUsage, mergeMemory, pruneHistory, saveSnapshot,
} from './brief-core.mjs';

const icons = {
  note: 'M5 3h10l4 4v14H5z M14 3v5h5 M8 11h8 M8 15h5 M8 18h2',
  gem: 'M3 9l5-6h8l5 6-9 12z M3 9h18 M8 3l4 6 4-6 M12 9v12',
  rule: 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5z M8 11l3 3 5-6',
  progress: 'M3 19h18 M5 15l5-6 4 3 6-8 M15 4h5v5',
  task: 'M7 3h10v4H7z M7 5H4v16h16V5h-3 M8 14l3 3 5-6',
  plus: 'M12 5v14 M5 12h14', close: 'M6 6l12 12 M6 18L18 6',
  copy: 'M8 8h12v13H8z M4 16H3V3h12v1',
  save: 'M5 3h14v18l-7-5-7 5z M9 8h6',
  history: 'M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l4 2',
  list: 'M4 5l1 1 2-2 M10 5h10 M4 12l1 1 2-2 M10 12h10 M4 19l1 1 2-2 M10 19h10',
  code: 'M7 7l-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16',
};
const sectionIcons = ['gem', 'rule', 'progress', 'task'];
const PAGE = 6;

function bounded(value, min, max, fallback) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return fallback;
  return Math.min(max, Math.max(min, Math.floor(Number(value))));
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const storage = api?.storage;
  let disposed = false;
  const listeners = [];
  function el(tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function append(parent, ...children) {
    for (const child of children) parent.appendChild(child);
    return parent;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', icons[name]);
    return append(svg, path);
  }
  function button(text, action, glyph, cls = 'btn-small', label = text) {
    const node = el('button', `btn ${cls}`);
    node.type = 'button';
    node.setAttribute('data-action', action);
    node.setAttribute('aria-label', label);
    if (glyph) append(node, icon(glyph));
    if (text) append(node, el('span', '', text));
    else node.title = label;
    return node;
  }
  function numeric(label, min, max, value) {
    const node = el('input', 'control db-number');
    node.type = 'number';
    node.min = String(min);
    node.max = String(max);
    node.step = '1';
    node.value = String(value);
    node.setAttribute('aria-label', label);
    return node;
  }
  function output(label, value) {
    const node = el('textarea', 'control result');
    node.readOnly = true;
    node.spellcheck = false;
    node.value = value;
    node.setAttribute('aria-label', label);
    return node;
  }

  const panel = el('div', 'db-brief');
  panel.setAttribute('aria-label', '每日简报与记忆压缩');
  append(root, panel);
  const status = el('div', 'muted db-status');
  status.setAttribute('role', 'status');
  function notify(message) {
    if (disposed) return;
    status.textContent = message;
    try { api?.toast?.(message)?.catch?.(() => {}); } catch { /* The inline status is always available. */ }
  }

  function start(saved, readFailed = false) {
    if (disposed) return;
    panel.textContent = '';
    const source = el('textarea', 'control db-source');
    source.setAttribute('aria-label', '工作流水');
    source.placeholder = '粘贴聊天或工作流水，自动提炼…\n例如：已完成抽屉联调；明天补齐测试。';
    source.value = typeof saved?.source === 'string' ? saved.source : '';
    let manualLines = bounded(saved?.existing, 0, Number.MAX_SAFE_INTEGER, 0);
    const existing = numeric('已有行数', 0, Number.MAX_SAFE_INTEGER, manualLines);
    const limit = numeric('简报上限', 3, MEMORY_LIMIT, bounded(saved?.limit, 3, MEMORY_LIMIT, DEFAULT_LIMIT));
    const hot = el('textarea', 'control db-source');
    hot.setAttribute('aria-label', '当前热记忆');
    hot.placeholder = '粘贴 SHARED_MEMORY.md 原文，自动排除已有条目…';
    hot.value = typeof saved?.memory === 'string' ? saved.memory : '';
    let measured = analyzeMemory(hot.value);
    if (measured.lines) existing.value = String(measured.lines);
    const options = {
      preset: Object.hasOwn(PRESETS, saved?.preset) ? saved.preset : 'general',
      keywords: Object.fromEntries(SECTIONS.map(section =>
        [section, typeof saved?.keywords?.[section] === 'string' ? saved.keywords[section] : ''])),
    };
    let items = extractBrief(source.value, saved?.edits, options);
    let today = localDate();
    let history = pruneHistory(saved?.history, today);
    let view = 'list';
    let result;
    const pages = new Map();
    const visibleRows = new Map();

    const date = el('time', 'db-date', today);
    const head = append(el('header', 'db-head'),
      append(el('span', 'db-emblem'), icon('note')),
      append(el('div', 'db-title'), el('h2', '', '每日简报'), el('span', '', 'SHARED_MEMORY.md')),
      append(el('div', 'db-meta'), date, el('span', 'db-local', '本地 · 0 Token')));
    const clear = button('清空', 'clear', null, 'btn-small', '清空流水');
    const field = append(el('div', 'field'), append(el('div', 'between'),
      append(el('div', 'db-caption'), el('strong', '', '工作流水'), el('span', 'muted', '粘贴即提炼')), clear), source);
    const preset = el('select', 'control');
    preset.setAttribute('aria-label', '场景预设');
    for (const [id, name] of Object.entries(PRESETS)) {
      const option = el('option', '', name);
      option.value = id;
      append(preset, option);
    }
    preset.value = options.preset;
    const sceneName = el('span', 'muted');
    const rules = append(el('details', 'db-options'),
      append(el('summary'), el('span', '', '场景与自定义归类词'), sceneName),
      append(el('label'), el('span', '', '场景预设'), preset),
      el('p', 'muted', '多个词用逗号分隔，按字面匹配。明确段名优先。'));
    for (const section of SECTIONS) {
      const words = el('input', 'control');
      words.type = 'text';
      words.setAttribute('aria-label', `${section}关键词`);
      words.setAttribute('data-words', section);
      words.placeholder = '追加关键词…';
      words.value = options.keywords[section];
      append(rules, append(el('label'), el('span', '', section), words));
    }
    const clearHot = button('清空热记忆', 'clear-memory');
    const hotArea = append(el('details', 'db-hot'), el('summary', '', '当前热记忆（用于去重与行数实测）'), hot,
      append(el('div', 'between'), el('span', 'muted', '已有项默认跳过，可重新勾选。'), clearHot));
    const existingLabel = el('span');
    const usage = el('span');
    const space = el('strong');
    const fill = el('span');
    const meter = append(el('div', 'db-meter'),
      append(el('div', 'db-settings'),
        append(el('label', 'between'), existingLabel, existing),
        append(el('label', 'between'), el('span', '', '简报上限'), limit)),
      append(el('div', 'between db-usage'), usage, space), append(el('div', 'db-track'), fill));
    meter.title = '热记忆预计行数 = 已有行数 + 本次 Markdown 行数。180 行预警，200 行为红线。';
    space.setAttribute('aria-live', 'polite');

    const tabs = el('div', 'db-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', '简报视图');
    const listTab = button('提炼清单', 'list', 'list');
    const mdTab = button('Markdown', 'preview', 'code');
    const historyTab = button('历史', 'history', 'history');
    const historyCount = el('span', 'db-count');
    append(historyTab, historyCount);
    append(tabs, listTab, mdTab, historyTab);
    const list = el('div', 'db-list');
    const preview = output('Markdown 预览', '');
    const merged = output('合并后预览', '');
    const mergeBox = append(el('details'), el('summary', '', '合并后预览 · 复制仅含本次简报'), merged);
    const archive = el('div', 'db-history');
    const reader = output('历史预览', '');
    let readingDay;
    const summary = el('span');
    const detail = el('span', 'muted');
    const save = button('存快照', 'save', 'save', 'btn-secondary');
    const copy = button('复制 Markdown', 'copy', 'copy', 'btn-primary');
    copy.title = '复制成功后自动保存今日快照';
    const footer = append(el('div', 'db-footer'), append(el('div', 'between db-summary'), summary, detail),
      append(el('div', 'db-actions'), save, copy));
    append(panel, el('style', '', STYLE), head, field, rules, hotArea, meter, tabs, list, preview, mergeBox, archive, footer, status);

    // Serialize asynchronous writes; only the latest pending draft needs to be saved.
    let writing = false;
    let pending;
    function writeNext() {
      const value = pending;
      pending = undefined;
      const failed = () => notify('本地保存失败，请及时复制简报。');
      try {
        const job = storage.write(value);
        if (job?.then) {
          writing = true;
          Promise.resolve(job).catch(failed).finally(() => {
            writing = false;
            if (pending) writeNext();
          });
        }
      } catch { failed(); }
    }
    function persist() {
      if (typeof storage?.write !== 'function') return;
      pending = {
        source: source.value, memory: hot.value, existing: manualLines, limit: limitValue(), history,
        preset: options.preset, keywords: { ...options.keywords },
        edits: items.filter(item => item.custom || !item.selected || item.edited)
          .map(({ includeExisting, ...item }) => item),
      };
      if (!writing) writeNext();
    }
    const existingValue = () => bounded(existing.value, 0, Number.MAX_SAFE_INTEGER, 0);
    const limitValue = () => bounded(limit.value, 3, MEMORY_LIMIT, DEFAULT_LIMIT);

    function isSelected(item) {
      return item.selected && (!result.matches.has(item) || item.includeExisting === true);
    }
    function select(item, checked) {
      if (result.matches.has(item)) item.includeExisting = checked;
      item.selected = checked;
    }
    function syncRows() {
      for (const [item, { check, badge }] of visibleRows) {
        const line = result.matches.get(item);
        check.checked = isSelected(item);
        badge.hidden = !line;
        badge.textContent = line ? `已有 · L${line}` : '';
      }
    }
    function syncMerge() {
      mergeBox.hidden = view !== 'preview' || !measured.lines;
      merged.value = mergeBox.hidden ? '' : mergeMemory(hot.value, result.markdown);
    }

    function update() {
      const now = localDate();
      if (today !== now) {
        date.textContent = today = now;
        history = pruneHistory(history, today);
        if (view === 'history') renderHistory();
        persist();
      }
      sceneName.textContent = PRESETS[options.preset];
      result = buildBrief(items, { date: today, limit: limitValue(), memory: measured });
      syncRows();
      existingLabel.textContent = measured.lines ? '实测行数' : '已有行数';
      existing.readOnly = Boolean(measured.lines);
      clearHot.disabled = !measured.lines;
      const memory = memoryUsage(measured.lines || manualLines, result.lines);
      meter.setAttribute('data-level', memory.level);
      usage.textContent = `热记忆预计 ${memory.total} / ${MEMORY_LIMIT} 行`;
      space.textContent = memory.excess ? `超出红线 ${memory.excess} 行` : memory.remaining === 0 ? '已达红线'
        : `${memory.level === 'warning' ? '预警 · ' : ''}剩余 ${memory.remaining} 行`;
      fill.style.width = `${Math.min(100, memory.total * 100 / MEMORY_LIMIT)}%`;
      summary.textContent = `简报 ${result.lines} / ${limitValue()} 行`;
      detail.textContent = [result.matches.size && `热记忆已有 ${result.matches.size} 条`,
        result.duplicates && `合并 ${result.duplicates} 条`, result.omitted && `超限未写入 ${result.omitted} 条`]
        .filter(Boolean).join(' · ') || (items.length ? `已写入 ${result.included} 条` : '点击 ＋ 手动添加');
      detail.className = result.omitted ? 'db-warn' : 'muted';
      preview.value = result.markdown;
      preview.placeholder = result.matches.size ? '没有选中的新增条目。' : '粘贴流水或点击清单中的 ＋ 添加一条简报。';
      syncMerge();
      historyCount.textContent = String(history.length);
      clear.disabled = !source.value;
      save.disabled = copy.disabled = !result.markdown;
    }

    function resize(input) {
      input.style.height = 'auto';
      if (input.scrollHeight) input.style.height = `${input.scrollHeight + 2}px`;
    }
    function renderList(focusItem) {
      const scrollTop = list.scrollTop;
      list.textContent = '';
      visibleRows.clear();
      for (const [n, section] of SECTIONS.entries()) {
        const indices = [];
        items.forEach((item, i) => { if (item.section === section) indices.push(i); });
        const group = el('section', 'db-group');
        const label = append(el('div', 'db-caption'), icon(sectionIcons[n]), el('strong', '', section),
          el('span', 'db-count', String(indices.length)));
        const tools = el('div', 'db-tools');
        if (indices.length > 1) {
          const toggle = button('反选', 'invert');
          toggle.setAttribute('data-section', section);
          append(tools, toggle);
        }
        const add = button('', 'add', 'plus', 'btn-small db-add', `添加${section}`);
        add.setAttribute('data-section', section);
        append(group, append(el('div', 'between db-group-head'), label, append(tools, add)));
        append(list, group);
        const shown = pages.get(section) ?? PAGE;
        for (const [position, i] of indices.slice(0, shown).entries()) {
          const item = items[i];
          const check = el('input', 'db-check');
          check.type = 'checkbox';
          check.setAttribute('aria-label', `选入${section}第 ${position + 1} 条`);
          check.setAttribute('data-row', String(i));
          const edit = el('textarea', 'control db-edit');
          edit.rows = 1;
          edit.placeholder = '输入一条简报…';
          edit.value = item.text;
          edit.setAttribute('aria-label', `编辑${section}第 ${position + 1} 条`);
          edit.setAttribute('data-row', String(i));
          const badge = el('span', 'db-match');
          visibleRows.set(item, { check, badge });
          const row = append(el('div', 'db-row'), check, edit, badge);
          if (item.custom) {
            const remove = button('', 'remove', 'close', 'btn-small', '删除自定义条目');
            remove.setAttribute('data-row', String(i));
            append(row, remove);
          }
          append(group, row);
          resize(edit);
          if (item === focusItem) edit.focus();
        }
        if (indices.length > shown) {
          const more = button(`再显示 ${Math.min(PAGE, indices.length - shown)} 条`, 'more');
          more.setAttribute('data-section', section);
          append(group, more);
        }
      }
      syncRows();
      if (!focusItem) list.scrollTop = scrollTop;
    }
    function renderHistory(day = readingDay) {
      archive.textContent = '';
      const exportAll = button('导出全部历史', 'export-history', 'copy', 'btn-small btn-secondary');
      exportAll.disabled = !history.length;
      append(archive, append(el('div', 'between db-archive-head'),
        el('span', 'muted', `近 ${HISTORY_DAYS} 天 · ${history.length} 份快照`), exportAll));
      if (!history.length) {
        append(archive, el('p', 'db-empty', '还没有历史快照'));
        return;
      }
      const entry = history.find(item => item.date === day) ?? history[0];
      readingDay = day === 'all' ? 'all' : entry.date;
      const label = readingDay === 'all' ? '历史汇总' : `${entry.date} 快照`;
      reader.setAttribute('aria-label', label);
      reader.value = readingDay === 'all' ? exportHistory(history, today) : entry.markdown;
      reader.scrollTop = 0;
      append(archive, append(el('div', 'between'), el('strong', '', label),
        button('复制', 'copy-snapshot', 'copy')), reader);
      for (const snapshot of history) {
        const load = button('载入', 'load-snapshot', null, 'btn-small', `载入 ${snapshot.date}`);
        load.setAttribute('data-date', snapshot.date);
        load.setAttribute('aria-pressed', String(snapshot.date === readingDay));
        append(archive, append(el('div', 'between db-day'), el('span', '', snapshot.date),
          el('span', 'muted', `${snapshot.markdown.split('\n').length} 行`), load));
      }
      archive.scrollTop = 0;
    }
    function switchView(next) {
      view = next;
      list.hidden = next !== 'list';
      preview.hidden = next !== 'preview';
      syncMerge();
      archive.hidden = next !== 'history';
      footer.hidden = next === 'history';
      for (const tab of [listTab, mdTab, historyTab]) {
        tab.setAttribute('aria-pressed', String(tab.getAttribute('data-action') === next));
      }
      if (next === 'history') renderHistory();
      if (next === 'list') renderList();
    }
    function snapshot(markdown, day) {
      history = saveSnapshot(history, markdown, day);
      historyCount.textContent = String(history.length);
      if (view === 'history') renderHistory();
      persist();
    }
    function copyText(text, field, day, message = '历史快照已复制。') {
      function manual() {
        if (disposed) return;
        if (day) switchView('preview');
        field.focus();
        field.select();
        notify('已选中文本，请手动复制。');
      }
      function done(ok) {
        if (disposed) return;
        if (ok === false) return manual();
        notify(day ? '简报已复制，今日快照已更新。' : message);
        if (day) snapshot(text, day);
      }
      if (typeof api?.copy !== 'function') return manual();
      try {
        const job = api.copy(text);
        if (job?.then) Promise.resolve(job).then(done, manual);
        else done(job);
      } catch { manual(); }
    }
    function onClick(event) {
      let node = event.target;
      while (node && node !== panel && !node.getAttribute('data-action')) node = node.parentNode;
      if (!node || node === panel || node.disabled) return;
      const action = node.getAttribute('data-action');
      const section = node.getAttribute('data-section');
      status.textContent = '';
      update();
      switch (action) {
        case 'list': case 'preview': case 'history': return switchView(action);
        case 'clear':
          source.value = '';
          onInput({ target: source });
          return source.focus();
        case 'clear-memory':
          hot.value = '';
          onInput({ target: hot });
          return hot.focus();
        case 'save':
          notify(typeof storage?.write === 'function' ? '今日快照已更新。' : '已暂存快照，关闭抽屉后失效。');
          return snapshot(result.markdown, today);
        case 'copy': return copyText(result.markdown, preview, today);
        case 'load-snapshot': return renderHistory(node.getAttribute('data-date'));
        case 'export-history':
          renderHistory('all');
          return copyText(reader.value, reader, null, '历史汇总已复制。');
        case 'copy-snapshot': return copyText(reader.value, reader, null,
          readingDay === 'all' ? '历史汇总已复制。' : '历史快照已复制。');
        case 'more':
          pages.set(section, (pages.get(section) ?? PAGE) + PAGE);
          return renderList();
        case 'invert':
          for (const item of items) if (item.section === section) select(item, !isSelected(item));
          break;
        case 'add': {
          const item = { section, text: '', selected: true, custom: true };
          items.unshift(item);
          renderList(item);
          break;
        }
        case 'remove':
          items.splice(Number(node.getAttribute('data-row')), 1);
          renderList();
          break;
      }
      update();
      persist();
    }
    function onInput({ target }) {
      status.textContent = '';
      const section = target.getAttribute('data-words');
      if (target === source || target === preset || section) {
        if (target === preset) options.preset = preset.value;
        if (section) options.keywords[section] = target.value;
        items = extractBrief(source.value, items, options);
        pages.clear();
        if (view === 'history') switchView('list');
        else if (view === 'list') renderList();
      } else if (target === hot) {
        measured = analyzeMemory(hot.value);
        existing.value = String(measured.lines || manualLines);
        for (const item of items) item.includeExisting = false;
      } else if (target === existing) {
        if (!measured.lines) manualLines = existingValue();
      } else if (target !== limit) {
        const index = target.getAttribute('data-row');
        if (index == null) return;
        const item = items[Number(index)];
        if (target.type === 'checkbox') select(item, target.checked);
        else {
          item.text = target.value;
          item.edited = true;
          item.includeExisting = false;
          resize(target);
        }
      }
      update();
      persist();
    }
    function onChange({ target }) {
      if (target === preset && options.preset !== preset.value) onInput({ target });
      if (target === existing) target.value = String(measured.lines || existingValue());
      if (target === limit) target.value = String(limitValue());
      if (target.type === 'checkbox' && target.checked !== isSelected(items[Number(target.getAttribute('data-row'))])) {
        onInput({ target });
      }
    }
    for (const pair of [['click', onClick], ['input', onInput], ['change', onChange]]) {
      panel.addEventListener(...pair);
      listeners.push(pair);
    }
    update();
    switchView('list');
    if (saved?.history?.length !== history.length && saved?.history) persist();
    if (readFailed) notify('无法读取本地草稿，已打开空白简报。');
  }

  let saved;
  let failed = false;
  try { saved = storage?.read?.({}); } catch { failed = true; }
  if (saved?.then) {
    panel.textContent = '正在读取本地草稿…';
    Promise.resolve(saved).then(value => start(value), () => start(null, true));
  } else start(saved, failed);

  return function dispose() {
    if (disposed) return;
    disposed = true;
    for (const pair of listeners) panel.removeEventListener(...pair);
    listeners.length = 0;
    if (panel.parentNode) panel.parentNode.removeChild(panel);
    panel.textContent = '';
  };
}

const STYLE = `
.db-brief {
  --ink:#edf4eb; --muted:#a0b8ac; --gold:#e7c787; --jade:#7cd5b1; --line:#29473d; --well:#091c18;
  color-scheme:dark; box-sizing:border-box; width:100%; max-height:100%; min-width:0; overflow:auto;
  padding:0 16px 15px; border:1px solid #305245; border-radius:15px; color:var(--ink);
  background:radial-gradient(ellipse at 0 0,#184535 0,transparent 42%),#10271f;
  font:13px/1.5 system-ui,'Microsoft YaHei',sans-serif; font-variant-numeric:tabular-nums;
  scrollbar-color:#426757 transparent; scrollbar-width:thin; isolation:isolate;
}
.db-brief *, .db-brief *::before, .db-brief *::after { box-sizing:border-box; scrollbar-width:thin }
.db-brief [hidden] { display:none!important }
.db-brief svg { display:block; width:16px; height:16px; flex:none; fill:none; stroke:currentColor; stroke-width:1.65; stroke-linecap:round; stroke-linejoin:round }
.db-brief .muted { color:var(--muted); font-size:12px }
.db-brief .between, .db-brief .db-caption, .db-brief .db-tools { display:flex; align-items:center; gap:8px }
.db-brief .between { justify-content:space-between }
.db-brief strong { font-weight:600 }
.db-brief .db-head { display:flex; align-items:center; gap:12px; padding:18px 0 15px; border-bottom:1px solid #b798572f }
.db-brief .db-emblem { position:relative; display:grid; place-items:center; width:40px; height:42px; border-radius:11px; border:1px solid #bba36388; color:var(--gold); background:linear-gradient(135deg,#375b42,#173b2f); box-shadow:inset 0 0 0 3px #183a2d }
.db-brief .db-emblem::after { content:''; position:absolute; width:7px; height:7px; top:-3px; right:-2px; transform:rotate(45deg); background:#f2d492; border:1px solid #24503b }
.db-brief .db-emblem svg { width:24px; height:24px; stroke-width:1.4 }
.db-brief h2 { color:#fff2d3; font:600 20px/1.4 ui-serif,'Songti SC',serif; letter-spacing:2px; margin:0 }
.db-brief .db-title span { font:11px/1.4 ui-monospace,monospace; color:#bfcca8; letter-spacing:.4px }
.db-brief .db-meta { margin-left:auto; text-align:right; font-size:12px; color:var(--gold) }
.db-brief .db-local { display:block; color:var(--jade); font-size:11px; margin-top:4px }
.db-brief .db-local::before { content:''; display:inline-block; width:6px; height:6px; margin:0 6px 2px 0; background:currentColor; border-radius:50%; box-shadow:0 0 0 3px #7cd5b116 }
.db-brief .field { display:grid; gap:6px; margin:11px 0 12px }
.db-brief .control { display:block; width:100%; min-width:0; margin:0; border:1px solid #365749; border-radius:8px; color:var(--ink); background:var(--well); font:inherit; line-height:1.6; padding:9px 11px; resize:vertical; caret-color:var(--gold) }
.db-brief .control::placeholder { color:#87a395; opacity:1 }
.db-brief .db-source { height:86px; min-height:64px; max-height:260px }
.db-brief .control:focus { outline:none; border-color:#c9ac70; box-shadow:0 0 0 2px #d8b77019 }
.db-brief .btn { cursor:pointer; display:inline-flex; justify-content:center; align-items:center; gap:6px; margin:0; min-width:0; height:38px; padding:0 10px; border:1px solid transparent; border-radius:8px; background:transparent; color:var(--muted); font:inherit; box-shadow:none; white-space:nowrap; transition:background-color .15s,color .15s }
.db-brief .btn-small { height:28px; padding:0 5px; border-radius:6px; font-size:12px }
.db-brief .btn-secondary { color:var(--gold); border-color:#786c46; background:#b9984910 }
.db-brief .btn:not(:disabled):hover { color:#ffe2a7; background-color:#e6c48314 }
.db-brief .btn-primary { color:#172e23; font-weight:650; background:linear-gradient(110deg,#f0d69f,#d3ad64); border-color:#e8cb90 }
.db-brief .btn-primary:not(:disabled):hover { color:#081911; background:#f4d99e }
.db-brief .btn:disabled { cursor:default; opacity:.48 }
.db-brief :is(button,input[type=checkbox],summary):focus-visible { outline:2px solid var(--gold); outline-offset:1px }
.db-brief .db-meter { --level:var(--jade); padding:10px 12px 12px; border:1px solid var(--line); border-radius:10px; background:#0b201ac9 }
.db-brief .db-settings { display:grid; grid-template-columns:1fr 1fr; gap:18px }
.db-brief .db-settings label { min-width:0; color:#cfddd4; font-size:12px; white-space:nowrap }
.db-brief .db-number { width:54%; height:30px; text-align:center; padding:3px; color:#f5e2b9; font-size:14px; border-radius:6px }
.db-brief .db-number:read-only { color:var(--jade); border-style:dashed }
.db-brief .db-usage { margin:10px 0 7px; color:var(--muted); font-size:12px; flex-wrap:wrap }
.db-brief .db-usage strong { color:var(--level); font-weight:500 }
.db-brief .db-track { position:relative; height:5px; border-radius:4px; background:#29463b; overflow:hidden }
.db-brief .db-track span { display:block; height:100%; background:var(--level); border-radius:inherit; transition:width .2s }
.db-brief .db-track::after { content:''; position:absolute; left:90%; top:0; bottom:0; width:2px; background:#e8c27a }
.db-brief [data-level=warning] { --level:#ffcd73 }
.db-brief [data-level=full], .db-brief [data-level=over] { --level:#ff9c84 }
.db-brief .db-tabs { display:flex; gap:4px; margin-top:13px; border-bottom:1px solid var(--line) }
.db-brief .db-tabs .btn { height:37px; flex:1; border-radius:6px 6px 0 0; border:0; padding:0; font-weight:500 }
.db-brief .db-tabs [aria-pressed=true] { color:#f3d595; box-shadow:inset 0 -2px #d8b370; background:linear-gradient(transparent,#d3ad6410) }
.db-brief .db-count { font:11px/18px ui-monospace,monospace; text-align:center; min-width:19px; background:#84c9a414; color:#a8c6b5; padding:0 4px; border-radius:5px }
.db-brief .db-list,.db-brief .db-history { max-height:320px; overflow:auto; padding-right:2px }
.db-brief .db-group { display:block; margin:0; padding:4px 0; border-bottom:1px solid var(--line) }
.db-brief .db-group-head { min-height:31px }
.db-brief .db-caption svg { color:var(--gold) }
.db-brief .db-add { color:var(--jade); width:28px; background:#79c3a00d }
.db-brief .db-row { display:flex; gap:6px; align-items:flex-start; padding:1px 0 1px 2px }
.db-brief .db-check { width:15px; height:15px; cursor:pointer; margin:7px 0; accent-color:#78cba7; flex:none }
.db-brief .db-edit { resize:none; min-height:29px; max-height:124px; padding:3px 6px; border:1px solid transparent; border-radius:5px; background:transparent; color:#d8e7dd; overflow-wrap:anywhere }
.db-brief .db-edit:hover,.db-brief .db-edit:focus { background:var(--well) }
.db-brief .db-check:not(:checked)+.db-edit:not(:focus) { color:#8aa498; text-decoration:line-through }
.db-brief .db-match { flex:none; margin-top:5px; padding:1px 5px; color:var(--gold); font-size:11px; background:#b9984917; border-radius:4px }
.db-brief .result { margin-top:10px; height:210px; min-height:110px; color:#d6eadb; font:12px/1.7 ui-monospace,monospace; white-space:pre-wrap; overflow-wrap:anywhere }
.db-brief .db-summary { margin:13px 0 9px; font-size:12px; color:var(--gold); flex-wrap:wrap }
.db-brief .db-warn { color:#ffcd73 }
.db-brief .db-actions { display:grid; grid-template-columns:2fr 3fr; gap:10px }
.db-brief .db-status:not(:empty) { margin-top:10px; text-align:center; color:var(--jade) }
.db-brief .db-empty { margin:40px 0; text-align:center; color:var(--muted) }
.db-brief .db-archive-head { margin:10px 0 6px }
.db-brief .db-history .result { height:126px; margin:4px 0 9px }
.db-brief .db-day { padding:4px 0; border-top:1px solid var(--line) }
.db-brief .db-day .muted { margin-left:auto }
.db-brief .db-day [aria-pressed=true] { background:#7cd5b118; color:var(--jade) }
.db-brief details { border-bottom:1px solid var(--line); padding:8px 2px }
.db-brief summary { color:var(--gold); cursor:pointer; padding:3px 0 }
.db-brief summary .muted { float:right }
.db-brief details .result { height:145px; margin-bottom:6px }
.db-brief .db-options,.db-brief .db-hot { padding:4px 1px; font-size:12px }
.db-brief .db-options { margin-top:-7px }
.db-brief .db-options label { display:grid; grid-template-columns:65px 1fr; align-items:center; gap:6px; margin:5px 0 }
.db-brief .db-options .control { padding:4px 8px }
.db-brief .db-options p { margin:7px 0 }
.db-brief .db-hot { margin-bottom:9px; border-bottom:0 }
.db-brief .db-hot textarea { margin:5px 0 }
`;
