import { buildExport, parseTranscript, redactPaths } from './transcript-core.mjs';
import { styles } from './room-transcript-export-styles.mjs';

const formats = [
  { id: 'markdown', title: 'Markdown', icon: 'document', filename: '会议纪要.md', mime: 'text/markdown' },
  { id: 'summary', title: '发言摘要', icon: 'list', filename: '发言摘要.md', mime: 'text/markdown' },
  { id: 'text', title: '纯文本', icon: 'lines', filename: '会议实录.txt', mime: 'text/plain' },
  { id: 'html', title: 'HTML 阅读卡', icon: 'card', filename: '会议阅读卡.html', mime: 'text/html' },
];
const colors = ['#70d9b1', '#e1bc78', '#82c9da', '#dd9985', '#b6be84', '#a6a6dd'];
const example = JSON.stringify({
  topic: '春季展览 · 开幕筹备会',
  events: [
    { seq: 1, ts: '09:30', speaker: '林青', text: '周五布展，先确认入口动线和导览安排。' },
    { seq: 2, ts: '09:32', speaker: '闻舟', text: '我负责展签与入口地图，明天下午交稿。' },
    { seq: 3, ts: '09:34', type: 'phase.changed', text: '分工确认' },
    { seq: 4, ts: '09:35', speaker: '南枝', text: '首场导览定在十点，我来准备讲解提纲。' },
    { seq: 5, ts: '09:36', speaker: '林青', text: '好，周四一起走一遍现场。' },
  ],
}, null, 2);

const paths = {
  seal: 'M4 2.5h12v6H4z M7 5.5h6 M4 12h6 M4 16h5 M4 20h6 M17 10c0 4-1.5 5.5-5 6 3.5.5 5 2 5 6 .5-4 2-5.5 5-6-3-.5-4.5-2-5-6Z',
  sample: 'M4 4h6v6H4z M4 14h6v6H4z M14 14h6v6h-6z M17 3v8 M13 7h8',
  clear: 'M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14 M10 11v6 M14 11v6',
  document: 'M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6 M9 16h4',
  list: 'M4 6h1 M4 12h1 M4 18h1 M9 6h11 M9 12h8 M9 18h10',
  lines: 'M4 5h16 M4 10h12 M4 15h16 M4 20h8',
  card: 'M3 4h18v16H3z M3 9h18 M7 13h10 M7 16h6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  copy: 'M8 8h12v13H8z M4 16H3V3h12v1',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5',
};

function elements(doc) {
  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(key) {
    if (!doc.createElementNS) return el('span', '', key === 'seal' ? '录' : '');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', paths[key]);
    svg.append(path);
    return svg;
  }

  function button(title, className, symbol) {
    const node = el('button', className);
    node.type = 'button';
    if (symbol) node.append(icon(symbol));
    node.append(el('span', '', title));
    return node;
  }

  function field(name, title, placeholder) {
    const node = el('textarea', name);
    node.name = name;
    node.setAttribute('aria-label', title);
    node.spellcheck = false;
    node.placeholder = placeholder;
    return node;
  }

  function toggle(parent, name, title, hint) {
    const label = el('label', 'option');
    const input = el('input');
    input.type = 'checkbox';
    input.name = name;
    label.title = hint;
    label.append(input, el('span', '', title));
    parent.append(label);
    return input;
  }
  return { el, icon, button, field, toggle };
}

export function mount(root, api) {
  const doc = root.ownerDocument;
  const { el, icon, button, field, toggle } = elements(doc);
  const host = el('section', 'room-transcript-export');
  host.setAttribute('aria-label', '会议记录导出');
  const removers = [];
  let disposed = false;
  let edited = false;
  function on(node, type, handler) {
    node.addEventListener(type, handler);
    removers.push(() => node.removeEventListener(type, handler));
  }

  const header = el('header', 'header');
  const seal = el('div', 'seal');
  seal.append(icon('seal'));
  const heading = el('div', 'heading');
  heading.append(el('span', 'eyebrow', 'ROOM TRANSCRIPT'), el('h2', '', '会议记录导出'));
  const sample = button('载入示例', 'subtle', 'sample');
  const clear = button('清空', 'subtle', 'clear');
  header.append(seal, heading, sample, clear);

  const inputArea = el('section', 'input-area');
  const sourceHeading = el('div', 'section-heading');
  const sourceType = el('span', 'hint');
  sourceHeading.append(el('h3', '', '会议原文'), sourceType);
  const source = field('source', '会议原文', '粘贴时间线 JSON，或按发言人分行输入\n林青：周五布展，确认一下分工。\n闻舟：我来准备入口地图。');
  source.rows = 4;
  const notice = el('p', 'notice');
  notice.setAttribute('role', 'status');
  inputArea.append(sourceHeading, source, notice);

  const analysis = el('section', 'statistics');
  const metrics = el('dl', 'metrics');
  const counts = ['发言轮次', '发言人', '总字数'].map(title => {
    const group = el('div', 'metric');
    const number = el('dd', '', '0');
    group.append(el('dt', '', title), number);
    metrics.append(group);
    return number;
  });
  const track = el('div', 'distribution');
  track.setAttribute('aria-hidden', 'true');
  const people = el('div', 'speakers');
  const speakerHeading = el('div', 'section-heading');
  const selection = el('span', 'hint');
  const selectAll = button('全不选', 'select-all');
  speakerHeading.append(el('h3', '', '发言人筛选'), selection, selectAll);
  const list = el('div', 'speaker-list');
  people.append(speakerHeading, list);
  analysis.append(metrics, track, people);

  const search = el('section', 'search');
  const searchHeading = el('div', 'section-heading');
  const matches = el('span', 'matches');
  matches.setAttribute('role', 'status');
  searchHeading.append(el('h3', '', '关键词过滤'), matches);
  const searchField = el('label', 'search-field');
  const keyword = el('input', 'keyword');
  keyword.type = 'search';
  keyword.name = 'keyword';
  keyword.setAttribute('aria-label', '关键词过滤');
  keyword.placeholder = '搜索发言人或发言内容';
  keyword.spellcheck = false;
  keyword.autocomplete = 'off';
  searchField.append(icon('search'), keyword);
  search.append(searchHeading, searchField);
  const context = toggle(search, 'includeContext', '同时保留命中前后各 1 条上下文', '只在已选发言人与可见事件中保留相邻记录');

  const options = el('div', 'options');
  const hideSystem = toggle(options, 'hideSystem', '过滤系统事件', '隐藏阶段变更、状态更新等记录');
  hideSystem.checked = true;
  const mask = toggle(options, 'redactPaths', '路径脱敏', '仅遮盖导出内容中的常见绝对路径，原文草稿保留原样');

  const output = el('section', 'output');
  const modes = el('div', 'formats');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '导出格式');
  let format = formats[0];
  const buttons = formats.map(item => {
    const tab = button(item.title, 'format', item.icon);
    on(tab, 'click', () => {
      format = item;
      change();
    });
    modes.append(tab);
    return tab;
  });
  const previewHeading = el('div', 'section-heading');
  const filename = el('span', 'filename');
  const previewTitle = el('h3');
  previewHeading.append(previewTitle, filename);
  const preview = field('preview', '导出预览', '输入记录后，这里将实时显示导出内容。');
  preview.rows = 8;
  preview.readOnly = true;
  output.append(modes, previewHeading, preview);

  const footer = el('footer', 'actions');
  const copy = button('复制结果', 'primary', 'copy');
  const download = button('下载文件', 'secondary', 'download');
  const feedback = el('p', 'feedback');
  feedback.setAttribute('role', 'status');
  footer.append(copy, download, feedback);
  host.append(el('style', '', styles), header, inputArea, analysis, search, options, output, footer);
  root.append(host);

  let parsed;
  let fileURL;
  let fileTimer;
  const speakers = new Map();
  function excluded() {
    return Array.from(speakers.keys()).filter(name => !speakers.get(name).input.checked);
  }

  function parseSource(unchecked = excluded()) {
    parsed = parseTranscript(source.value);
    sourceType.textContent = { empty: 'JSON / 对话文本', text: '对话文本', json: '时间线 JSON' }[parsed.source];
    source.setAttribute('aria-invalid', String(Boolean(parsed.error)));
    notice.textContent = parsed.error || (parsed.skipped ? `已跳过 ${parsed.skipped} 条无效记录。` : '');
    clear.hidden = !source.value;
    sample.hidden = !clear.hidden;
    speakers.clear();
    list.replaceChildren();
    track.replaceChildren();
    const off = new Set(unchecked);
    for (const { speaker, system } of parsed.events) {
      if (system || speakers.has(speaker)) continue;
      const color = colors[speakers.size % colors.length];
      const segment = el('span');
      segment.style.backgroundColor = color;
      track.append(segment);
      const chip = el('label', 'speaker');
      const input = el('input');
      input.type = 'checkbox';
      input.name = 'speaker';
      input.checked = !off.has(speaker);
      input.style.accentColor = color;
      const name = el('span', 'name');
      const percent = el('span', 'percent');
      chip.append(input, name, percent);
      list.append(chip);
      speakers.set(speaker, { input, name, percent, segment });
    }
    people.hidden = !speakers.size;
  }

  function releaseFile() {
    if (!fileURL) return;
    clearTimeout(fileTimer);
    doc.defaultView.URL.revokeObjectURL(fileURL);
    fileURL = null;
    fileTimer = undefined;
  }

  function render() {
    releaseFile();
    feedback.textContent = '';
    const selected = Array.from(speakers.keys()).filter(name => speakers.get(name).input.checked);
    const query = keyword.value.trim();
    const { text, stats, hitCount, eventCount } = buildExport(parsed, {
      speakers: selected, hideSystem: hideSystem.checked, redactPaths: mask.checked, format: format.id,
      keyword: query, includeContext: context.checked,
    });
    context.disabled = !query;
    matches.textContent = query ? `命中 ${hitCount} 条 · 保留 ${eventCount} 条` : `共 ${eventCount} 条`;
    counts[0].textContent = String(stats.turns);
    counts[1].textContent = String(stats.speakers.length);
    counts[2].textContent = String(stats.totalChars);
    selection.textContent = `${selected.length} / ${speakers.size}`;
    selectAll.textContent = selected.length === speakers.size ? '全不选' : '全选';
    const shares = new Map(stats.speakers.map(person => [person.speaker, person]));
    for (const [name, row] of speakers) {
      const share = shares.get(name);
      row.name.textContent = mask.checked ? redactPaths(name) : name;
      row.percent.textContent = share ? `${share.percent}%` : '';
      row.segment.style.flexGrow = String(share?.chars ?? 0);
    }
    buttons.forEach((tab, index) => tab.setAttribute('aria-pressed', String(format === formats[index])));
    previewTitle.textContent = format.id === 'html' ? 'HTML 源代码' : '导出预览';
    preview.setAttribute('aria-label', previewTitle.textContent);
    filename.textContent = format.filename;
    preview.value = text;
    if (!parsed.events.length) preview.placeholder = '输入记录后，这里将实时显示导出内容。';
    else if (query) preview.placeholder = '没有匹配的记录。请换个关键词，或调整发言人和系统事件筛选。';
    else preview.placeholder = '当前筛选没有记录，请调整发言人或系统事件选项。';
    copy.disabled = download.disabled = !text;
  }

  function snapshot() {
    return {
      source: source.value, format: format.id, excluded: excluded(),
      keyword: keyword.value, includeContext: context.checked,
      hideSystem: hideSystem.checked, redactPaths: mask.checked,
    };
  }

  // For asynchronous hosts, keep just the latest draft while a previous write finishes.
  let queued;
  let writing = false;
  async function save() {
    if (typeof api?.storage?.write !== 'function') return;
    queued = snapshot();
    if (writing) return;
    writing = true;
    while (queued) {
      const value = queued;
      queued = null;
      try {
        const pending = api.storage.write(value);
        if (pending?.then) await pending;
      } catch {
        if (!disposed) feedback.textContent = '本地草稿保存失败，仍可导出。';
      }
    }
    writing = false;
  }

  function change() {
    edited = true;
    render();
    save();
  }

  function restore(value) {
    if (disposed || edited || !value || typeof value !== 'object') return;
    source.value = typeof value.source === 'string' ? value.source : '';
    keyword.value = typeof value.keyword === 'string' ? value.keyword : '';
    context.checked = value.includeContext === true;
    format = formats.find(item => item.id === value.format) ?? formats[0];
    hideSystem.checked = value.hideSystem !== false;
    mask.checked = value.redactPaths === true;
    parseSource(Array.isArray(value.excluded) ? value.excluded : []);
    render();
  }

  function report(text) {
    if (disposed) return;
    feedback.textContent = text;
    try {
      Promise.resolve(api?.toast?.(text)).catch(() => {});
    } catch { /* The inline message is already visible. */ }
  }

  function selectPreview() {
    preview.focus();
    preview.select();
    report('已选中预览，请使用系统复制命令。');
  }

  on(source, 'input', () => { parseSource(); change(); });
  on(keyword, 'input', change);
  for (const [control, value] of [[sample, example], [clear, '']]) {
    on(control, 'click', () => {
      source.value = value;
      keyword.value = '';
      context.checked = false;
      parseSource([]);
      change();
      source.focus();
    });
  }
  on(selectAll, 'click', () => {
    const checked = excluded().length > 0;
    for (const row of speakers.values()) row.input.checked = checked;
    change();
  });
  for (const control of [list, context, hideSystem, mask]) on(control, 'change', change);
  on(copy, 'click', async () => {
    const text = preview.value;
    if (!text) return;
    if (typeof api?.copy !== 'function') return selectPreview();
    try {
      const ok = await api.copy(text);
      if (disposed || text !== preview.value) return;
      if (ok !== false) return report('已复制导出内容。');
    } catch {
      if (disposed || text !== preview.value) return;
    }
    selectPreview();
  });
  on(download, 'click', () => {
    if (!preview.value) return;
    const view = doc.defaultView;
    if (!view?.Blob || !view.URL?.createObjectURL || !view.URL.revokeObjectURL) return selectPreview();
    releaseFile();
    const link = el('a');
    try {
      fileURL = view.URL.createObjectURL(new view.Blob([preview.value], { type: `${format.mime};charset=utf-8` }));
      link.href = fileURL;
      link.download = format.filename;
      link.hidden = true;
      host.append(link);
      link.click();
      // Let the browser accept the download before releasing its local object URL.
      if (fileURL) fileTimer = setTimeout(releaseFile, 0);
    } catch {
      releaseFile();
      selectPreview();
    } finally {
      link.remove();
    }
  });

  parseSource();
  render();
  const readFailed = () => {
    if (!disposed && !edited) feedback.textContent = '无法读取本地草稿，可直接输入。';
  };
  try {
    const saved = api?.storage?.read?.(snapshot());
    if (saved?.then) Promise.resolve(saved).then(restore, readFailed);
    else restore(saved);
  } catch {
    readFailed();
  }

  return function dispose() {
    if (disposed) return;
    disposed = true;
    queued = null;
    for (const remove of removers) remove();
    releaseFile();
    host.remove();
  };
}
