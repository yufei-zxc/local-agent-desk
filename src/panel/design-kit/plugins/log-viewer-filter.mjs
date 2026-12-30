import {
  LOG_LEVELS, SAMPLE_LOGS, parseLogText, filterLogEntries, computeLogStats, redactLogText, redactLogEntry,
  exportFilteredLogs, serializeLogFilterPrefs, deserializeLogFilterPrefs,
} from './log-core.mjs';
import { injectLogStyles } from './log-styles.mjs';

const PAGE_SIZE = 200;
const FILE_LIMIT = 2 * 1024 * 1024;
const PREF_KEY = 'log-viewer-filter:prefs:v1';
let memoryPrefs;

// A failed backend stays disabled for this mount. Serialize asynchronous writes
// so a slow earlier save cannot overwrite the latest selection.
function preferenceStore(api, win) {
  const stores = [() => api.storage, () => win.localStorage];
  let index = 0, pending;
  function request(value, current = index) {
    const read = value === undefined;
    if (current === stores.length) {
      if (read) return memoryPrefs;
      memoryPrefs = value;
      return;
    }
    function fallback() {
      if (current === index) index++;
      return request(value, current + 1);
    }
    function accept(result) {
      // A missing key may have been written to a fallback on a previous mount.
      if (read && result == null) return request(value, current + 1);
      if (!read && result === false) return fallback();
      return result;
    }
    try {
      const store = stores[current]();
      const method = read ? store?.get ?? store?.getItem : store?.set ?? store?.setItem;
      if (typeof method !== 'function') return fallback();
      const result = read ? method.call(store, PREF_KEY) : method.call(store, PREF_KEY, value);
      return result?.then ? Promise.resolve(result).then(accept, fallback) : accept(result);
    } catch {
      return fallback();
    }
  }
  return {
    read: () => request(),
    save(value) {
      const result = pending ? pending.then(() => request(value)) : request(value);
      if (result?.then) pending = result;
    },
  };
}

const paths = {
  terminal: 'M4 5l7 7-7 7M13 19h7',
  lock: 'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  sample: 'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4',
  upload: 'M12 16V3M7 8l5-5 5 5M4 15v5h16v-5',
  clear: 'M3 6h18M9 3h6M6 6l1 15h10l1-15M10 10v7m4-7v7',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',
  reset: 'M4 4v6h6M4 10a8 8 0 1 1 2 8',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  download: 'M12 3v13M7 11l5 5 5-5M4 16v5h16v-5',
  arrow: 'M9 5l7 7-7 7',
  star: 'M12 2.5l3 6.2 6.8 1-4.9 4.8 1.1 6.8-6-3.2-6 3.2 1.1-6.8-4.9-4.8 6.8-1z',
};

function localDate(ms) {
  if (ms == null) return '';
  const offset = new Date(ms).getTimezoneOffset() * 60_000;
  return new Date(ms - offset).toISOString().slice(0, -1);
}

function detailsText(entry) {
  if (!entry.data) return entry.raw;
  const newline = entry.raw.indexOf('\n');
  return JSON.stringify(entry.data, null, 2) + (newline < 0 ? '' : entry.raw.slice(newline));
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const releaseStyles = injectLogStyles(doc);
  const store = preferenceStore(api, win);
  const cleanup = [];
  const downloads = new Map();
  const rowDetails = new WeakMap();
  const maskedEntries = new WeakMap();
  const starredLines = new Set();
  let disposed = false, prefsChanged = false, fileVersion = 0, copyVersion = 0;
  let reader, page = 0, parsed = parseLogText(''), matches = [], filtered = [];
  let selected = new Set(LOG_LEVELS);

  function on(target, type, handler, capture = false) {
    target.addEventListener(type, handler, capture);
    cleanup.push(() => target.removeEventListener(type, handler, capture));
  }
  function el(tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function group(cls, ...children) {
    const node = el('div', cls);
    node.append(...children);
    return node;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }
  function button(name, label, symbol, cls = 'lvf-btn') {
    const node = el('button', cls);
    node.type = 'button';
    node.setAttribute('data-action', name);
    if (symbol) node.append(icon(symbol));
    if (label) node.append(el('span', '', label));
    return node;
  }
  function field(type, label) {
    const node = el('input');
    node.type = type;
    node.setAttribute('aria-label', label);
    return node;
  }
  function checkbox(label) {
    const input = field('checkbox', label);
    const wrapper = el('label', 'lvf-check');
    wrapper.append(input, el('span', '', label));
    return { input, wrapper };
  }
  function note(node, text) {
    node.textContent = text;
    node.hidden = !text;
  }
  function notify(node, message, kind = 'success') {
    note(node, message);
    node.setAttribute('data-kind', kind);
    try {
      const toast = api.toast;
      const result = typeof toast === 'function' ? toast(message, kind) : toast?.[kind]?.(message);
      result?.catch?.(() => {});
    } catch { /* inline status is always available */ }
  }

  const app = el('section', 'lvf');
  app.setAttribute('aria-label', '日志分析器');
  const header = group('lvf-header', group('lvf-logo', icon('terminal')), el('h2', '', '日志分析器'),
    group('lvf-private', icon('lock'), el('span', '', '仅本地处理')));
  const source = el('textarea', 'lvf-source');
  source.setAttribute('aria-label', '日志输入');
  source.spellcheck = false;
  source.placeholder = '在此粘贴日志，自动解析 JSON Lines、时间戳文本和多行堆栈…';
  const file = field('file', '选择本地日志文件');
  file.hidden = true;
  file.accept = '.log,.txt,.json,.ndjson,.jsonl,text/plain,application/json';
  const sample = button('sample', '载入示例', 'sample');
  const upload = button('import', '导入文件', 'upload', 'lvf-btn lvf-primary');
  const clear = button('clear', '清空', 'clear', 'lvf-btn lvf-quiet');
  const lineCount = el('span', 'lvf-muted');
  const truncation = el('span', 'lvf-warning');
  const sourceStatus = el('div', 'lvf-status');
  sourceStatus.setAttribute('role', 'status');
  sourceStatus.hidden = true;
  const inputPanel = group('lvf-card lvf-input',
    group('lvf-toolbar', el('h3', '', '日志输入'), group('lvf-actions', sample, upload, file, clear)), source,
    group('lvf-meta', lineCount, truncation, el('span', 'lvf-limit', '单文件 ≤ 2 MB')), sourceStatus);

  const query = field('search', '搜索日志');
  query.placeholder = '搜索消息或原文…';
  query.spellcheck = false;
  const { input: regex, wrapper: regexLabel } = checkbox('正则');
  const search = group('lvf-search', icon('search'), query, regexLabel);
  function dateField(label) {
    const input = field('datetime-local', label + '时间');
    input.step = '0.001';
    const wrapper = el('label', 'lvf-date');
    wrapper.append(el('span', '', label), input);
    return { input, wrapper };
  }
  const start = dateField('开始'), end = dateField('结束');
  const reset = button('reset', '重置筛选', 'reset', 'lvf-btn lvf-quiet');
  const problem = el('div', 'lvf-problem');
  problem.setAttribute('role', 'alert');
  const all = button('all', '全部', null, 'lvf-chip');
  const levels = group('lvf-levels', all);
  const chips = LOG_LEVELS.map(level => {
    const chip = button('level', level, null, 'lvf-chip');
    chip.setAttribute('data-level', level);
    const count = el('span', 'lvf-count');
    chip.append(count);
    levels.append(chip);
    on(chip, 'click', () => {
      if (selected.has(level)) selected.delete(level);
      else selected.add(level);
      changeFilter();
    });
    return { chip, count, level };
  });
  const { input: starredOnly, wrapper: starToggle } = checkbox('仅看星标');
  const starCount = el('span', 'lvf-count');
  starToggle.append(starCount);
  const sourceFilter = el('select', 'lvf-format lvf-origin');
  sourceFilter.setAttribute('aria-label', '日志来源');
  sourceFilter.hidden = true;
  levels.append(starToggle, sourceFilter);
  const filters = group('lvf-card lvf-filters', group('lvf-fields', search, start.wrapper, end.wrapper, reset), problem, levels);

  const hits = el('strong'), total = el('span', 'lvf-total'), rate = el('strong');
  const metrics = group('lvf-card lvf-metrics',
    group('lvf-metric', el('span', '', '命中 / 总条数'), group('lvf-number', hits, total)),
    group('lvf-metric', el('span', '', '错误率'), group('lvf-number', rate)));
  const trend = group('lvf-bars'), range = group('lvf-range');
  const chart = group('lvf-card lvf-chart',
    group('lvf-toolbar', el('h3', '', '时间分布'), el('span', 'lvf-key', '错误')), trend, range);
  const hotEmpty = el('p', 'lvf-empty', '暂无重复模式');
  const hotList = group('lvf-hotlist', hotEmpty);
  const hotPanel = group('lvf-card lvf-hot',
    group('lvf-toolbar', el('h3', '', '热点模式'), el('span', 'lvf-tag', 'TOP 5')), hotList);
  const hotspots = Array.from({ length: 5 }, (_, i) => {
    const row = button('hotspot', '', null, 'lvf-pattern');
    const pattern = el('span', 'lvf-pattern-name'), count = el('span', 'lvf-count');
    row.append(el('span', 'lvf-rank', String(i + 1)), pattern, count);
    hotList.append(row);
    on(row, 'click', () => {
      query.value = pattern.textContent;
      regex.checked = false;
      changeFilter();
      query.focus();
    });
    return { row, pattern, count };
  });
  const overview = group('lvf-overview', metrics, chart, hotPanel);

  const resultCount = el('span', 'lvf-tag');
  resultCount.setAttribute('aria-live', 'polite');
  const format = el('select', 'lvf-format');
  format.setAttribute('aria-label', '结果格式');
  for (const [value, text] of [['text', 'TXT'], ['json', 'JSON'], ['csv', 'CSV']]) {
    const option = el('option', '', text);
    option.value = value;
    format.append(option);
  }
  format.value = 'text';
  const { input: redact, wrapper: redactToggle } = checkbox('导出前脱敏');
  const previewButton = button('preview', '预览');
  const preview = el('pre', 'lvf-preview');
  preview.setAttribute('aria-label', '导出预览');
  preview.hidden = true;
  const copy = button('copy', '复制', 'copy');
  const download = button('export', '导出', 'download', 'lvf-btn lvf-primary');
  const resultStatus = el('div', 'lvf-status');
  resultStatus.setAttribute('role', 'status');
  const manual = el('textarea', 'lvf-source');
  manual.setAttribute('aria-label', '手动复制筛选结果');
  manual.readOnly = true;
  const list = group('lvf-list');
  const prev = button('previous', '上一页'), next = button('next', '下一页');
  const pageLabel = el('span', 'lvf-muted');
  const pager = group('lvf-pager', prev, pageLabel, next);
  const results = group('lvf-card lvf-results',
    group('lvf-toolbar', group('lvf-caption', el('h3', '', '筛选结果'), resultCount),
      group('lvf-actions', redactToggle, format, previewButton, copy, download)), resultStatus, manual, preview, list, pager);
  app.append(header, inputPanel, filters, overview, results);
  root.append(app);

  function renderOverview() {
    const stats = computeLogStats(filtered);
    total.textContent = ` / ${parsed.entries.length}`;
    hits.textContent = String(stats.total);
    rate.textContent = `${(stats.errorRate * 100).toFixed(1)}%`;
    rate.setAttribute('data-errors', String(stats.counts.ERROR > 0));
    trend.replaceChildren();
    range.replaceChildren();
    const peak = Math.max(1, ...stats.histogram.map(bin => bin.count));
    if (!stats.histogram.length) trend.append(el('p', 'lvf-empty', '暂无时间数据'));
    else {
      for (const bin of stats.histogram) {
        const errors = group('lvf-bar-error');
        const bar = group('lvf-bar', errors);
        bar.style.height = `${100 * bin.count / peak}%`;
        errors.style.height = `${100 * bin.errors / (bin.count || 1)}%`;
        const slot = group('lvf-bucket', bar);
        slot.title = `${localDate(bin.start).replace('T', ' ')} – ${localDate(bin.end).replace('T', ' ')}：${bin.count} 条，${bin.errors} 条错误`;
        slot.setAttribute('role', 'img');
        slot.setAttribute('aria-label', slot.title);
        trend.append(slot);
      }
      const span = stats.durationMs >= 86_400_000 ? 5 : 11;
      for (const ms of [stats.start, stats.end]) range.append(el('span', '', localDate(ms).slice(span, 19).replace('T', ' ')));
    }
    hotEmpty.hidden = !!stats.topPatterns.length;
    hotspots.forEach(({ row, pattern, count }, i) => {
      const item = stats.topPatterns[i];
      row.hidden = !item;
      row.title = pattern.textContent = item?.pattern ?? '';
      count.textContent = item ? `${item.count} 次` : '';
    });
  }

  function updateStar(button, line) {
    const active = starredLines.has(line);
    button.setAttribute('aria-pressed', String(active));
    button.title = active ? '取消星标' : '添加星标';
  }
  function renderPage() {
    const first = page * PAGE_SIZE;
    const batch = filtered.slice(first, first + PAGE_SIZE);
    resultCount.textContent = `${filtered.length} 条`;
    const rows = batch.map(entry => {
      const star = button('star', '', 'star', 'lvf-star');
      star.setAttribute('aria-label', `第 ${entry.line} 行星标`);
      star.setAttribute('data-line', String(entry.line));
      updateStar(star, entry.line);
      const row = el('details', 'lvf-row');
      const summary = el('summary');
      const stamp = localDate(entry.timestamp);
      const time = el('time', '', stamp.slice(11) || '—');
      time.title = stamp.replace('T', ' ');
      const badge = el('span', 'lvf-badge', entry.level);
      badge.setAttribute('data-level', entry.level);
      const firstLine = entry.message.slice(0, 300).split('\n', 1)[0];
      summary.append(icon('arrow'), el('span', 'lvf-line', String(entry.line)), time, badge,
        el('span', 'lvf-message', firstLine + (firstLine.length < entry.message.length ? '…' : '')));
      const detail = el('pre');
      rowDetails.set(row, { detail, entry });
      row.append(summary, detail);
      return group('lvf-record', star, row);
    });
    const empty = parsed.entries.length ? '没有匹配的日志，请调整筛选条件' : '粘贴日志或载入示例后，结果将在此显示';
    list.replaceChildren(...(rows.length ? rows : [el('p', 'lvf-empty', empty)]));
    list.scrollTop = 0;
    pager.hidden = filtered.length <= PAGE_SIZE;
    prev.disabled = page === 0;
    next.disabled = first + batch.length >= filtered.length;
    pageLabel.textContent = `第 ${page + 1} / ${Math.ceil(filtered.length / PAGE_SIZE)} 页`;
  }

  function readFilters() {
    const from = Date.parse(start.input.value), to = Date.parse(end.input.value);
    return {
      levels: [...selected], regex: regex.checked, query: query.value,
      source: sourceFilter.value, starredOnly: starredOnly.checked, starredLines,
      timeWindow: !Number.isFinite(from) && !Number.isFinite(to) ? 'all' : { start: from, end: to },
    };
  }
  function clearFeedback() {
    copyVersion++;
    manual.value = '';
    manual.hidden = true;
    note(resultStatus, '');
  }
  function output() {
    return exportFilteredLogs(filtered, format.value);
  }
  function renderPreview() {
    previewButton.setAttribute('aria-expanded', String(!preview.hidden));
    const text = preview.hidden ? '' : output();
    preview.textContent = text.length > 16000 ? `${text.slice(0, 16000)}\n…（仅预览前 16000 个字符）` : text;
  }
  function masked(entry) {
    if (!maskedEntries.has(entry)) maskedEntries.set(entry, redactLogEntry(entry));
    return maskedEntries.get(entry);
  }
  function renderResults() {
    // Filtering and stars refer to the originals. All display and export paths
    // below use the same projection, including manual clipboard fallback.
    filtered = redact.checked ? matches.map(masked) : matches;
    download.disabled = copy.disabled = previewButton.disabled = !filtered.length;
    if (!filtered.length) preview.hidden = true;
    clearFeedback();
    renderOverview();
    renderPage();
    renderPreview();
  }
  function refresh() {
    const result = filterLogEntries(parsed.entries, readFilters());
    matches = result.entries;
    page = 0;
    lineCount.textContent = `${parsed.totalLines} 行 · ${parsed.entries.length} 条记录`;
    note(truncation, parsed.truncated ? '仅解析前 5000 行' : '');
    note(problem, result.error ?? '');
    query.setAttribute('aria-invalid', String(!!result.error && result.error.startsWith('正则')));
    all.setAttribute('aria-pressed', String(selected.size === LOG_LEVELS.length));
    for (const { chip, count, level } of chips) {
      count.textContent = String(result.counts[level]);
      chip.setAttribute('aria-pressed', String(selected.has(level)));
    }
    starCount.textContent = String(starredLines.size);
    renderResults();
  }
  function changeFilter() {
    prefsChanged = true;
    store.save(serializeLogFilterPrefs(readFilters()));
    refresh();
  }
  function applyPrefs(json) {
    const prefs = deserializeLogFilterPrefs(json);
    selected = new Set(prefs.levels);
    regex.checked = prefs.regex;
    start.input.value = localDate(prefs.timeWindow.start);
    end.input.value = localDate(prefs.timeWindow.end);
    refresh();
  }

  function cancelRead() {
    fileVersion++;
    reader?.abort();
  }
  function load(text) {
    cancelRead();
    note(sourceStatus, '');
    if (source.value !== text) source.value = text;
    parsed = parseLogText(source.value);
    starredLines.clear();
    starredOnly.checked = false;
    const sources = new Set(parsed.entries.map(entry => entry.source).filter(Boolean));
    const options = ['', ...sources].map(value => {
      const option = el('option', '', value ? (redact.checked ? redactLogText(value) : value) : '全部来源');
      option.value = value;
      return option;
    });
    sourceFilter.replaceChildren(...options);
    sourceFilter.value = '';
    sourceFilter.hidden = !sources.size;
    refresh();
  }
  function readFile(blob) {
    if (typeof blob.text === 'function') return blob.text();
    return new Promise((resolve, reject) => {
      const task = reader = new win.FileReader();
      function finish(done, value) {
        task.onload = task.onerror = task.onabort = null;
        reader = undefined;
        done(value);
      }
      task.onload = () => finish(resolve, task.result);
      task.onerror = task.onabort = () => finish(reject, task.error);
      try { task.readAsText(blob); } catch (err) { finish(reject, err); }
    });
  }
  on(file, 'change', async () => {
    const blob = file.files?.[0];
    file.value = '';
    if (!blob) return;
    cancelRead();
    const version = fileVersion;
    if (blob.size > FILE_LIMIT) {
      notify(sourceStatus, '文件超过 2 MB，请选择较小的日志文件', 'error');
      return;
    }
    note(sourceStatus, '正在本地读取…');
    try {
      const text = await readFile(blob);
      if (!disposed && version === fileVersion) load(text);
    } catch {
      if (!disposed && version === fileVersion) notify(sourceStatus, '文件读取失败，请重新选择', 'error');
    }
  });
  on(source, 'input', () => load(source.value));
  on(sample, 'click', () => load(SAMPLE_LOGS));
  on(upload, 'click', () => file.click());
  on(clear, 'click', () => { load(''); source.focus(); });
  on(query, 'input', refresh);
  on(starredOnly, 'change', refresh);
  on(sourceFilter, 'change', refresh);
  on(regex, 'change', changeFilter);
  on(start.input, 'change', changeFilter);
  on(end.input, 'change', changeFilter);
  on(all, 'click', () => {
    selected = new Set(selected.size === LOG_LEVELS.length ? [] : LOG_LEVELS);
    changeFilter();
  });
  on(reset, 'click', () => {
    selected = new Set(LOG_LEVELS);
    query.value = start.input.value = end.input.value = sourceFilter.value = '';
    regex.checked = starredOnly.checked = false;
    changeFilter();
  });
  on(list, 'click', event => {
    const star = event.target.closest?.('[data-action="star"]') ?? event.target;
    if (star.getAttribute('data-action') !== 'star') return;
    const line = Number(star.getAttribute('data-line'));
    if (starredLines.has(line)) starredLines.delete(line);
    else starredLines.add(line);
    if (starredOnly.checked) refresh();
    else {
      updateStar(star, line);
      starCount.textContent = String(starredLines.size);
    }
  }, true);
  on(list, 'toggle', event => {
    const info = rowDetails.get(event.target);
    if (info) info.detail.textContent = event.target.open ? detailsText(info.entry) : '';
  }, true);
  function goTo(offset) {
    page += offset;
    renderPage();
    results.scrollIntoView?.({ block: 'start' });
  }
  on(prev, 'click', () => goTo(-1));
  on(next, 'click', () => goTo(1));

  function manualCopy(text) {
    notify(resultStatus, '当前环境无法自动操作，请手动复制下方已选文本', 'error');
    manual.hidden = false;
    manual.value = text;
    manual.focus();
    manual.select();
  }
  on(redact, 'change', () => {
    for (const option of sourceFilter.children) {
      if (option.value) option.textContent = redact.checked ? redactLogText(option.value) : option.value;
    }
    renderResults();
  });
  on(previewButton, 'click', () => {
    preview.hidden = !preview.hidden;
    renderPreview();
  });
  on(format, 'change', () => { clearFeedback(); renderPreview(); });
  on(copy, 'click', async () => {
    clearFeedback();
    const version = copyVersion;
    const text = output();
    for (const getClipboard of [() => api.clipboard, () => win.navigator.clipboard]) {
      if (disposed || version !== copyVersion) return;
      try {
        const clipboard = getClipboard();
        const write = typeof clipboard === 'function' ? clipboard : clipboard?.writeText;
        if (!write || await write.call(clipboard, text) === false) continue;
        if (!disposed && version === copyVersion) notify(resultStatus, `已复制 ${filtered.length} 条日志`);
        return;
      } catch { /* try the next clipboard provider */ }
    }
    if (!disposed && version === copyVersion) manualCopy(text);
  });
  function revoke(url) {
    win.URL.revokeObjectURL(url);
    downloads.delete(url);
  }
  on(download, 'click', () => {
    clearFeedback();
    const type = format.value;
    const text = output();
    const mime = { text: 'text/plain', json: 'application/json', csv: 'text/csv' }[type];
    const link = el('a');
    let url;
    try {
      url = win.URL.createObjectURL(new win.Blob([text], { type: `${mime};charset=utf-8` }));
      link.href = url;
      link.download = `logs.${type === 'text' ? 'txt' : type}`;
      link.hidden = true;
      app.append(link);
      link.click();
      downloads.set(url, win.setTimeout(() => revoke(url), 0));
      notify(resultStatus, `已导出 ${filtered.length} 条日志`);
    } catch {
      if (url) revoke(url);
      manualCopy(text);
    } finally {
      link.remove();
    }
  });

  const saved = store.read();
  if (saved?.then) {
    refresh();
    saved.then(json => { if (!disposed && !prefsChanged) applyPrefs(json); });
  } else applyPrefs(saved);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelRead();
      starredLines.clear();
      for (const off of cleanup) off();
      for (const [url, timer] of downloads) {
        win.clearTimeout(timer);
        revoke(url);
      }
      app.remove();
      releaseStyles();
    },
  };
}
