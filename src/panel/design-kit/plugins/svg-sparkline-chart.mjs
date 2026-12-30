import {
  CHART_TYPES, CHART_PALETTES, SAMPLE_DATASETS, parseChartInput, computeSummaryStats,
  buildChartModel, exportChartSvg, exportStatsMarkdown, serializeChartPrefs,
  deserializeChartPrefs, formatNumber,
} from './chart-core.mjs';
import { injectChartStyles } from './chart-styles.mjs';

const SVG = 'http://www.w3.org/2000/svg';
const PREF_KEY = 'svg-sparkline-chart:prefs';
let memory = null;
let sequence = 0;

// Each tier can be synchronous or promise-based. A missing or denied storage
// method should never block rendering or make the rest of the page unusable.
function storage(api, win) {
  const tiers = [() => api.storage, () => win.localStorage, () => ({ get: () => memory, set: (_, v) => { memory = v; } })];
  function access(value, index = 0) {
    const next = () => access(value, index + 1);
    try {
      const store = tiers[index]();
      const read = value === undefined;
      const method = read ? store?.get ?? store?.getItem : store?.set ?? store?.setItem;
      if (typeof method !== 'function') return next();
      const result = read ? method.call(store, PREF_KEY) : method.call(store, PREF_KEY, value);
      return result?.then ? Promise.resolve(result).catch(next) : result;
    } catch { return next(); }
  }
  let pending;
  return {
    read: () => access(),
    write(prefs) {
      const json = serializeChartPrefs(prefs);
      pending = pending?.then ? pending.then(() => access(json)) : access(json);
    },
  };
}

const paths = {
  brand: 'M2.5 17.5 8 11l4.5 3.7L21 5.8 M16 5.8h5v5',
  shield: 'M12 2 4 5v6c0 5 3.5 8.8 8 11 4.5-2.2 8-6 8-11V5Z M8.5 12l2.4 2.4 4.7-5',
  moon: 'M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  line: 'M3 3v17h18M6 14l4-5 4 3 6-8',
  bar: 'M4 19v-7h3v7zM10.5 19V4h3v15zM17 19V8h3v11z',
  scatter: 'M3 3v17h18M7 14h.8v.8H7zM11 8h.8v.8H11zM14 12h.8v.8H14zM18 5h.8v.8H18zM19 15h.8v.8H19z',
  donut: 'M21 12a9 9 0 1 1-9-9v5a4 4 0 1 0 4 4ZM15 3.5A8.8 8.8 0 0 1 20.5 9H15Z',
  database: 'M20 5.5c0 4.6-16 4.6-16 0s16-4.6 16 0ZM4 5.5v13c0 4.6 16 4.6 16 0v-13M4 12c0 4.6 16 4.6 16 0',
  down: 'm6 9 6 6 6-6',
  check: 'm5 12 4.5 4.5L19 7',
  data: 'M6 3h9l4 4v14H5V3zM14 3v5h5M9 12h6m-6 4h6',
  trash: 'M3 6h18M9 6V3h6v3M5.5 6l1 15h11l1-15M10 10v7m4-7v7',
  ok: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-13 0 2.7 2.7L16 9.4',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9.5 9a2.5 2.5 0 1 1 4.3 1.75C12.8 11.7 12 12 12 13.3M12 16.5h.01',
  grid: 'M4 4h16v16H4zM12 4v16M4 12h16',
  label: 'M4 8V5h16v3M12 5v14m-3 0h6',
  fill: 'M3 18V5m0 14h18M6 16v-4l5-5 4 4 5-7v12z',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  shrink: 'M10 4v6H4m16 0h-6V4m0 16v-6h6M4 14h6v6',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  copy: 'M9 9h11v12H9zM5 15H3V3h11v2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  stats: 'M4 20v-7m5 7V4m5 16V9m5 11V6',
  up: 'M2 17 9 10l4.5 4.5L22 6M15 6h7v7',
  decline: 'm2 7 7 7 4.5-4.5L22 18m-7 0h7v-7',
  close: 'M6 6l12 12M6 18 18 6',
};

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const release = injectChartStyles(doc);
  const instance = ++sequence;
  const store = storage(api, win);
  const cleanups = [], downloads = new Map();
  const hints = new WeakMap();
  let disposed = false, changed = false, noticeTimer;

  function on(target, event, handler) {
    target.addEventListener(event, handler);
    cleanups.push(() => target.removeEventListener(event, handler));
  }
  function el(tag, className, content) {
    const item = doc.createElement(tag);
    if (className) item.className = `ssc-${className}`;
    if (content !== undefined) item.textContent = content;
    return item;
  }
  function svg(tag, attrs) {
    const item = doc.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, String(value));
    return item;
  }
  function renderNode(item) {
    const child = svg(item.tag, item.attrs);
    if (item.text !== undefined) child.textContent = item.text;
    if (item.hint) hints.set(child, item.hint);
    if (item.children?.length) child.append(...item.children.map(renderNode));
    return child;
  }
  function icon(name, size = 18) {
    const item = svg('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
      stroke: 'currentColor', 'stroke-width': name === 'brand' || name === 'check' ? 2.5 : 1.8,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ssc-icon' });
    item.append(svg('path', { d: paths[name] }));
    return item;
  }
  function button(className, name, glyph, fn, iconOnly = false, size = 17) {
    const btn = el('button', className);
    btn.type = 'button';
    btn.setAttribute('aria-label', name);
    if (glyph) btn.append(icon(glyph, size));
    if (iconOnly) btn.title = name;
    else btn.append(el('span', '', name));
    on(btn, 'click', fn);
    return btn;
  }
  function heading(glyph, name) {
    const title = el('h2', 'heading');
    title.append(icon(glyph, 19), el('span', '', name));
    return title;
  }
  function group(name, className) {
    const item = el('div', className);
    item.setAttribute('role', 'group');
    item.setAttribute('aria-label', name);
    return item;
  }

  const state = { ...deserializeChartPrefs(null), showLabels: false, fill: true };
  let parsed, stats, dark;
  const app = el('section', 'app');
  app.setAttribute('aria-label', '迷你图表生成器');
  const header = el('header', 'header'), headerBody = el('div', 'header-body');
  const logo = el('div', 'logo');
  logo.append(icon('brand', 26));
  const brand = el('h1', 'brand', 'Sparkline');
  const subtitle = el('span', 'subtitle', '迷你图表生成器');
  const privacy = el('span', 'privacy');
  privacy.append(icon('shield', 16), el('span', '', '数据仅在本地处理'));
  const theme = button('icon-btn', '切换主题', null, () => setTheme(!dark), true);
  headerBody.append(logo, brand, subtitle, privacy, theme);
  header.append(headerBody);

  const main = el('div', 'main');
  const toolbar = el('div', 'toolbar');
  const types = group('图表类型', 'types'), palettes = group('配色', 'palettes');
  const typeButtons = CHART_TYPES.map(({ id, label }) => {
    const btn = button('type', label, id, () => setOption('type', id), false, 19);
    btn.setAttribute('data-type', id);
    types.append(btn);
    return btn;
  });
  palettes.append(el('span', 'caption', '配色'));
  const paletteButtons = CHART_PALETTES.map(({ id, label, colors }) => {
    const btn = button('swatch', label, 'check', () => setOption('palette', id), true, 15);
    btn.setAttribute('data-palette', id);
    btn.style.setProperty('--swatch', colors[0]);
    palettes.append(btn);
    return btn;
  });
  const samples = el('label', 'samples'), selectWrap = el('span', 'select-wrap');
  const select = el('select', 'select');
  select.setAttribute('aria-label', '示例数据');
  const custom = el('option', '', '载入示例');
  custom.value = '';
  custom.disabled = true;
  select.append(custom);
  for (const sample of SAMPLE_DATASETS) {
    const option = el('option', '', sample.title);
    option.value = sample.id;
    select.append(option);
  }
  on(select, 'change', () => {
    const sample = SAMPLE_DATASETS.find(s => s.id === select.value);
    if (!sample) return;
    input.value = sample.text;
    input.scrollTop = 0;
    titleInput.value = sample.title;
    state.type = sample.type;
    save();
    parse();
  });
  selectWrap.append(icon('database', 16), select, icon('down', 15));
  samples.append(el('span', 'caption', '示例数据'), selectWrap);
  toolbar.append(types, palettes, samples);

  const workspace = el('div', 'workspace');
  const editor = el('section', 'editor'), editHead = el('div', 'row');
  const clear = button('quiet', '清空', 'trash', () => {
    input.value = '';
    select.value = '';
    parse();
    input.focus();
  }, false, 15);
  editHead.append(heading('data', '数据输入'), clear);
  const field = el('div', 'field');
  const lines = el('pre', 'lines');
  lines.setAttribute('aria-hidden', 'true');
  const input = el('textarea', 'input');
  input.setAttribute('aria-label', '数据输入');
  input.placeholder = '粘贴数字、CSV、TSV 或 JSON 数组';
  input.spellcheck = false;
  input.wrap = 'off';
  input.value = SAMPLE_DATASETS[0].text;
  on(input, 'scroll', () => { lines.scrollTop = input.scrollTop; });
  on(input, 'input', () => { select.value = ''; parse(); });
  field.append(lines, input);
  const statusRow = el('div', 'status-row'), status = el('div', 'status');
  status.setAttribute('aria-live', 'polite');
  const help = button('quiet', '格式说明', 'help', showHelp, false, 14);
  statusRow.append(status, help);
  const warning = el('div', 'warning');
  warning.setAttribute('role', 'status');
  const titleField = el('label', 'title-field'), titleInput = el('input', 'title-input');
  titleInput.type = 'text';
  titleInput.maxLength = 100;
  titleInput.placeholder = '输入图表标题';
  titleInput.value = SAMPLE_DATASETS[0].title;
  select.value = SAMPLE_DATASETS[0].id;
  on(titleInput, 'input', () => { select.value = ''; updateTitle(); });
  titleField.append(el('span', '', '图表标题'), titleInput);
  const toggles = el('div', 'toggles');
  const switches = {};
  for (const [key, name, glyph] of [['grid', '显示网格', 'grid'], ['showLabels', '数值标签', 'label'], ['fill', '面积填充', 'fill']]) {
    const btn = button('toggle', name, glyph, () => setOption(key, !state[key]), false, 16);
    btn.setAttribute('role', 'switch');
    btn.append(el('span', 'track'));
    switches[key] = btn;
    toggles.append(btn);
  }
  editor.append(editHead, field, statusRow, warning, titleField, toggles);

  const output = el('div', 'output');
  const preview = el('section', 'preview'), previewHead = el('div', 'preview-head');
  const title = el('h2', 'chart-title');
  const live = el('span', 'live', '实时预览');
  const expand = button('icon-btn', '放大预览', 'expand', togglePreview, true, 17);
  previewHead.append(title, live, expand);
  const plot = el('div', 'plot');
  const chart = svg('svg', { xmlns: SVG, class: 'ssc-chart', role: 'img' });
  const tip = el('span', 'tip');
  tip.hidden = true;
  plot.append(chart, tip);
  on(chart, 'pointermove', event => {
    const hint = hints.get(event.target);
    tip.hidden = !hint;
    if (!hint) return;
    const rect = plot.getBoundingClientRect();
    tip.textContent = hint;
    const x = Math.max(0, Math.min(rect.width - tip.offsetWidth, event.clientX - rect.left + 10));
    const y = Math.max(0, event.clientY - rect.top - tip.offsetHeight - 10);
    tip.style.transform = `translate(${x}px, ${y}px)`;
  });
  on(chart, 'pointerleave', () => { tip.hidden = true; });
  const actions = el('div', 'actions');
  const format = el('span', 'format');
  const dimensions = el('span');
  format.append(icon('code', 17), dimensions);
  const copySvg = button('secondary', '复制 SVG', 'copy', () => copy(svgSource(), 'SVG 源码'));
  const downloadSvg = button('primary', '下载 SVG', 'download', download);
  actions.append(format, copySvg, downloadSvg);
  preview.append(previewHead, plot, actions);

  const summary = el('section', 'summary'), summaryHead = el('div', 'row');
  const copyStats = button('link', '复制 Markdown', 'copy', () => {
    copy(exportStatsMarkdown(stats, parsed.points, titleInput.value), 'Markdown 统计表');
  }, false, 15);
  summaryHead.append(heading('stats', '统计摘要'), copyStats);
  const metrics = el('dl', 'metrics');
  const values = ['样本数', '均值', '中位数', '极值 (最小 / 最大)', '标准差', '趋势斜率'].map(name => {
    const pair = el('div', 'metric'), value = el('dd');
    pair.append(el('dt', '', name), value);
    metrics.append(pair);
    return value;
  });
  summary.append(summaryHead, metrics);
  output.append(preview, summary);
  workspace.append(editor, output);
  main.append(toolbar, workspace);

  const dialog = el('dialog', 'dialog');
  const enlarged = el('dialog', 'enlarged');
  const notice = el('div', 'notice');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  const closeDialog = button('icon-btn', '关闭', 'close', () => dialog.close(), true);
  app.append(header, main, dialog, enlarged, notice);
  root.append(app);

  function showDialog(name, body) {
    const row = el('div', 'row');
    row.append(el('h2', 'heading', name), closeDialog);
    dialog.replaceChildren(row, body);
    dialog.setAttribute('aria-label', name);
    dialog.showModal();
  }
  function showHelp() {
    const helpBody = el('div', 'help');
    for (const [name, example] of [['数字列表', '12, 18, 25, 17'], ['CSV / TSV（逗号或制表符分列）', 'label,value\n周一,12\n周二,18'],
      ['数值坐标', 'x,y\n1,12\n3,18'], ['JSON 数组', '[12, 18, 25] 或 [{"label":"周一","value":12}]']]) {
      helpBody.append(el('strong', '', name), el('pre', '', example));
    }
    helpBody.append(el('p', '', '最多展示 200 个有效点。环形图只计算正值占比，类别过多时合并为“其他”。'));
    showDialog('格式说明', helpBody);
  }
  function togglePreview() {
    if (enlarged.open) { enlarged.close(); return; }
    enlarged.append(preview, notice);
    enlarged.setAttribute('aria-label', '放大预览');
    enlarged.showModal();
    expand.replaceChildren(icon('shrink', 17));
    expand.title = '退出放大';
    expand.setAttribute('aria-label', expand.title);
    expand.focus();
    draw();
  }
  on(enlarged, 'close', () => {
    output.prepend(preview);
    app.append(notice);
    expand.replaceChildren(icon('expand', 17));
    expand.title = '放大预览';
    expand.setAttribute('aria-label', expand.title);
    expand.focus();
    draw();
  });
  function toast(message, kind = 'success') {
    if (disposed) return;
    if (typeof api.toast === 'function') { api.toast(message, kind); return; }
    if (typeof api.toast?.[kind] === 'function') { api.toast[kind](message); return; }
    clearTimeout(noticeTimer);
    notice.textContent = message;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 2200);
  }
  async function copy(content, name) {
    for (const get of [() => api.clipboard, () => win.navigator?.clipboard]) {
      try {
        const target = get();
        if (typeof target === 'function') await target(content);
        else if (typeof target?.writeText === 'function') await target.writeText(content);
        else continue;
      } catch { continue; }
      toast(`已复制 ${name}`);
      return;
    }
    if (disposed) return;
    const source = el('textarea', 'manual');
    source.readOnly = true;
    source.value = content;
    showDialog(`请手动复制 ${name}`, source);
    source.select();
  }
  function svgSource() {
    return exportChartSvg(parsed.points, { ...state, title: titleInput.value, width: 800, height: 360 });
  }
  function revoke(url) {
    if (!downloads.has(url)) return;
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    win.URL.revokeObjectURL(url);
  }
  function download() {
    const a = el('a');
    let url;
    try {
      const blob = new win.Blob([svgSource()], { type: 'image/svg+xml;charset=utf-8' });
      url = win.URL.createObjectURL(blob);
      downloads.set(url, setTimeout(() => revoke(url), 1000));
      a.href = url;
      a.download = (titleInput.value.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'sparkline') + '.svg';
      a.hidden = true;
      app.append(a);
      a.click();
    } catch {
      revoke(url);
      toast('下载失败，请复制 SVG 源码', 'error');
    } finally { a.remove(); }
  }

  function save() {
    changed = true;
    store.write(state);
  }
  function setOption(key, value) {
    state[key] = value;
    if (key === 'type' || key === 'palette' || key === 'grid') save();
    refresh();
  }
  function setTheme(isDark) {
    dark = isDark;
    app.setAttribute('data-theme', dark ? 'dark' : 'light');
    theme.title = dark ? '切换浅色主题' : '切换深色主题';
    theme.setAttribute('aria-label', theme.title);
    theme.replaceChildren(icon(dark ? 'sun' : 'moon', 19));
    if (parsed) draw();
  }
  function updateTitle() {
    title.textContent = titleInput.value.trim() || '未命名图表';
    title.title = title.textContent;
    chart.setAttribute('aria-label', `${title.textContent}，${CHART_TYPES.find(t => t.id === state.type).label}，${stats.count} 个数据点`);
  }
  function parse() {
    parsed = parseChartInput(input.value);
    stats = computeSummaryStats(parsed.points);
    const n = (input.value.match(/\n/g)?.length ?? 0) + 1;
    lines.textContent = Array.from({ length: Math.min(10000, n) }, (_, i) => i + 1).join('\n');
    lines.scrollTop = input.scrollTop;
    status.replaceChildren(icon('ok', 15), el('span', '', `${stats.count} 个有效点`), el('span', 'skipped', `跳过 ${parsed.skipped} 行`));
    status.setAttribute('data-issue', String(parsed.skipped > 0));
    status.title = parsed.skippedLines.length ? `已跳过行或数据项：${parsed.skippedLines.join('、')}` : '';
    const fmt = formatNumber;
    const numbers = [stats.count, fmt(stats.mean), fmt(stats.median), `${fmt(stats.min)} / ${fmt(stats.max)}`,
      fmt(stats.stdDev), (stats.slope > 0 ? '+' : '') + fmt(stats.slope)];
    values.forEach((item, i) => {
      item.textContent = stats.count || !i ? String(numbers[i]) : '—';
      item.title = item.textContent;
    });
    const slope = values.at(-1);
    slope.setAttribute('data-trend', stats.trend);
    if (stats.trend !== 'flat') slope.prepend(icon(stats.trend === 'up' ? 'up' : 'decline', 18));
    clear.disabled = !input.value;
    copyStats.disabled = copySvg.disabled = downloadSvg.disabled = !stats.count;
    refresh();
  }
  function refresh() {
    typeButtons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(CHART_TYPES[i].id === state.type)));
    paletteButtons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(CHART_PALETTES[i].id === state.palette)));
    for (const [key, btn] of Object.entries(switches)) btn.setAttribute('aria-checked', String(state[key]));
    switches.fill.disabled = state.type !== 'line';
    switches.grid.disabled = state.type === 'donut';
    const notes = [];
    if (parsed.truncated) notes.push('已截取前 200 个有效点');
    if (state.type === 'donut' && parsed.points.some(p => p.y <= 0)) notes.push('环形图仅显示正值占比');
    warning.textContent = notes.join(' · ');
    dimensions.textContent = 'SVG · 800 × 360';
    updateTitle();
    draw();
  }
  function draw() {
    if (disposed) return;
    const width = plot.clientWidth || 800, height = plot.clientHeight || 320;
    const model = buildChartModel(parsed.points, { ...state, instance, dark, width, height });
    chart.setAttribute('viewBox', model.viewBox);
    chart.setAttribute('data-type', model.type);
    chart.replaceChildren(...model.elements.map(renderNode), ...model.labels.map(renderNode));
    tip.hidden = true;
  }

  const hostTheme = root.closest?.('[data-theme]')?.getAttribute('data-theme');
  setTheme(hostTheme ? hostTheme === 'dark' : !!win.matchMedia?.('(prefers-color-scheme: dark)').matches);
  function restore(json) {
    if (disposed || changed) return;
    Object.assign(state, deserializeChartPrefs(json));
    if (parsed) refresh();
  }
  const saved = store.read();
  if (saved?.then) saved.then(restore);
  else restore(saved);
  parse();
  if (win.ResizeObserver) {
    const observer = new win.ResizeObserver(draw);
    observer.observe(plot);
    cleanups.push(() => observer.disconnect());
  } else if (win.addEventListener) on(win, 'resize', draw);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      cleanups.forEach(fn => fn());
      clearTimeout(noticeTimer);
      for (const url of downloads.keys()) revoke(url);
      app.remove();
      release();
    },
  };
}
