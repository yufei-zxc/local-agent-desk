import {
  TYPE_RATIOS, TYPOGRAPHY_PAIRINGS, MAX_PRESETS, computeTypeScale, interpolateTypeSize,
  exportTypeTokens, deserializeTypePresets, serializeTypePresets, parseTypePresetBackup,
} from './typescale-core.mjs';
import { injectTypescaleStyles } from './typescale-styles.mjs';

const STORAGE_KEY = 'font-scale-type-lab:presets:v1';
const memory = new WeakMap();
const DEFAULT_TEXT = '字里行间 Type in Flow';
const FORMATS = [
  ['css', 'CSS 变量', 'type-scale.css', 'text/css'],
  ['tailwind', 'Tailwind', 'type-scale.tailwind.css', 'text/css'],
  ['json', 'JSON Token', 'type-scale.json', 'application/json'],
  ['scss', 'SCSS', 'type-scale.scss', 'text/x-scss'],
];

function presetStore(api, doc) {
  const sources = [() => api.storage, () => doc.defaultView?.localStorage];
  let first = 0;
  async function access(write, value) {
    for (let i = first; i < sources.length; i++) {
      try {
        const store = sources[i]();
        const fn = write ? store?.set ?? store?.setItem : store?.get ?? store?.getItem;
        if (typeof fn !== 'function') continue;
        if (write) {
          await fn.call(store, STORAGE_KEY, value);
          first = i;
          return;
        }
        const saved = await fn.call(store, STORAGE_KEY);
        if (saved != null) return saved;
      } catch {
        // A sandbox may deny even reading the localStorage property.
        first = i + 1;
      }
    }
    if (write) {
      memory.set(doc, value);
      first = sources.length;
    } else {
      return memory.get(doc);
    }
  }
  return { read: () => access(false), write: value => access(true, value) };
}

const paths = {
  moon: 'M20.8 14.1A9 9 0 0 1 9.9 3.2a9 9 0 1 0 10.9 10.9Z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  folder: 'M3 7V5a1 1 0 0 1 1-1h5l3 3h8a1 1 0 0 1 1 1v2M3 7v12l2.5-9H22l-2.5 9H3',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14.5 4l-5 16',
  sliders: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m-6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  reset: 'M3 4v6h6M3.5 10a8.5 8.5 0 1 1 1.9 8',
  type: 'M4 7V4h16v3M12 4v16m-4 0h8',
  monitor: 'M4 4h16q1 0 1 1v11q0 1-1 1H4q-1 0-1-1V5q0-1 1-1ZM12 17v3m-4 0h8',
  down: 'm6 9 6 6 6-6',
  shield: 'm12 3 8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6ZM8.5 12l2.3 2.3 4.7-5',
  warning: 'M11 4Q12 2 13 4L22 19Q23 21 21 21H3Q1 21 2 19ZM12 9v5m0 3v.1',
  copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM5 16q-2 0-2-2V5q0-2 2-2h9q2 0 2 2',
  save: 'M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4ZM9 9h6m-3-3v6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  close: 'M6 6l12 12M6 18 18 6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  dashboard: 'M3 3h7v10H3zM14 3h7v6h-7zM3 17h7v4H3zM14 13h7v8h-7z',
  document: 'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h5',
  magazine: 'M3 4h18v16H3zM7 8h4v5H7zM15 8h2m-2 4h2M7 16h10',
  poster: 'M4 3h16v18H4zM8 16l4-9 4 9m-6.5-3h5',
  layers: 'm3 7 9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  paste: 'M8 5H5v16h14V5h-3M8 3h8v4H8zM9 12h6m-6 4h4',
};

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const releaseStyles = injectTypescaleStyles(doc);
  const store = presetStore(api, doc);
  const cleanup = [];
  const downloads = new Map();
  let disposed = false;
  let scale = computeTypeScale();
  let previewVw = 1280;
  let format = 'css';
  let toastTimer;

  function on(target, type, handler) {
    target.addEventListener(type, handler);
    cleanup.push(() => target.removeEventListener(type, handler));
  }

  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }

  function icon(name) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = doc.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('class', 'ftl-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }

  function button(label, symbol, style = '', iconOnly = false) {
    const node = el('button', `ftl-btn ${style}`);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    if (symbol) node.append(icon(symbol));
    if (iconOnly) node.title = label;
    else node.append(el('span', '', label));
    return node;
  }

  function input(type, label, style) {
    const node = el('input', style);
    node.type = type;
    node.setAttribute('aria-label', label);
    return node;
  }

  const app = el('section', 'ftl');
  app.setAttribute('aria-label', '字阶工坊');
  const toast = el('div', 'ftl-toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  const modal = el('dialog', 'ftl-dialog');
  const dialogTitle = el('h2');
  const close = button('关闭', 'close', 'ftl-ghost ftl-square', true);
  const dialogBody = el('div', 'ftl-dialog-body');
  modal.append(el('div', 'ftl-dialog-head', dialogTitle, close), dialogBody);
  on(close, 'click', () => modal.close());
  on(modal, 'click', event => {
    if (event.target === modal) modal.close();
  });
  function openDialog(title, panel) {
    dialogTitle.textContent = title;
    modal.setAttribute('aria-label', title);
    dialogBody.replaceChildren(panel);
    if (!modal.open) modal.showModal();
  }

  function notify(message) {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') {
        api.toast(message);
        return;
      }
    } catch { /* use local feedback */ }
    (modal.open ? modal : app).append(toast);
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2200);
  }

  async function copy(text, message = '已复制到剪贴板') {
    for (const getTarget of [() => api.clipboard, () => win?.navigator.clipboard]) {
      try {
        const target = getTarget();
        const write = typeof target === 'function' ? target : target?.writeText;
        if (typeof write !== 'function') continue;
        await write.call(target, text);
        notify(message);
        return;
      } catch {
        if (disposed) return;
      }
    }
    const area = el('textarea', 'ftl-offscreen');
    area.readOnly = true;
    area.value = text;
    const previousFocus = doc.activeElement;
    (modal.open ? modal : app).append(area);
    area.select();
    let copied = false;
    try { copied = doc.execCommand?.('copy'); } catch { /* manual selection below */ }
    area.remove();
    previousFocus?.focus();
    if (copied) return notify(message);
    area.className = 'ftl-code';
    area.setAttribute('aria-label', '待复制内容');
    openDialog('请手动复制', area);
    area.focus();
    area.select();
  }

  function revoke(url) {
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    win.URL.revokeObjectURL(url);
  }

  function download(text, filename, type) {
    const link = el('a');
    let url;
    try {
      if (!('download' in link) || !win?.URL?.revokeObjectURL) throw new Error('Download unavailable');
      url = win.URL.createObjectURL(new win.Blob([text], { type: `${type};charset=utf-8` }));
      link.download = filename;
      link.href = url;
      link.hidden = true;
      modal.append(link);
      downloads.set(url, setTimeout(() => revoke(url), 1000));
      link.click();
    } catch {
      if (url) revoke(url);
      copy(text, '下载不可用，已复制代码');
    } finally {
      link.remove();
    }
  }

  // Header and theme. Follow the host or operating system until manually switched.
  const theme = button('切换主题', 'moon', 'ftl-ghost ftl-square', true);
  const scheme = win?.matchMedia?.('(prefers-color-scheme: dark)');
  let manualTheme;
  function syncTheme() {
    const host = root.closest?.('[data-theme], .dark, .light');
    const hostTheme = api.theme ?? host?.getAttribute('data-theme') ??
      (host ? (host.classList.contains('dark') ? 'dark' : 'light') : null);
    const dark = manualTheme ?? (hostTheme ? hostTheme === 'dark' : !!scheme?.matches);
    app.dataset.theme = dark ? 'dark' : 'light';
    theme.title = dark ? '切换至浅色主题' : '切换至深色主题';
    theme.replaceChildren(icon(dark ? 'sun' : 'moon'));
  }
  if (scheme?.addEventListener) on(scheme, 'change', syncTheme);
  on(theme, 'click', () => {
    manualTheme = app.dataset.theme !== 'dark';
    syncTheme();
  });
  syncTheme();
  const schemesButton = button('我的方案', 'folder');
  const exportButton = button('导出代码', 'code', 'ftl-primary');
  const logo = el('span', 'ftl-logo', 'Aa');
  logo.setAttribute('aria-hidden', 'true');
  const header = el('header', 'ftl-header', el('div', 'ftl-wrap ftl-head-inner',
    logo, el('h1', '', '字阶工坊'), el('span', 'ftl-subtitle', 'Type Scale Lab'),
    el('div', 'ftl-actions', theme, el('span', 'ftl-divider'), schemesButton, exportButton)));

  const ratios = el('div', 'ftl-ratios');
  ratios.setAttribute('role', 'group');
  ratios.setAttribute('aria-label', '比例预设');
  const ratioButtons = TYPE_RATIOS.map(({ name, ratio }) => {
    const bars = el('span', 'ftl-bars');
    bars.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 5; i++) {
      const bar = el('i');
      bar.style.height = `${Math.round(100 * ratio ** (i - 4))}%`;
      bars.append(bar);
    }
    const node = el('button', 'ftl-ratio',
      el('span', '', name, el('span', 'ftl-ratio-value', ratio.toFixed(3))), bars);
    node.type = 'button';
    node.dataset.ratio = String(ratio);
    on(node, 'click', () => updateConfig({ ratio }));
    ratios.append(node);
    return node;
  });

  const controls = new Map();
  const reset = button('重置', 'reset', 'ftl-ghost ftl-reset');
  const controlTitle = el('div', 'ftl-control-title', icon('sliders'), el('h2', '', '排版参数'), reset);
  const pairings = el('div', 'ftl-pairings');
  pairings.setAttribute('role', 'group');
  pairings.setAttribute('aria-label', '排版节奏场景预设');
  const pairingButtons = TYPOGRAPHY_PAIRINGS.map(({ id, name, config }) => {
    const node = button(name, id);
    node.dataset.pairing = id;
    node.title = `${name} · ${config.mobileBase} → ${config.desktopBase}px · ${config.ratio.toFixed(3)}×`;
    on(node, 'click', () => updateConfig(config));
    pairings.append(node);
    return node;
  });
  const check = el('div', 'ftl-check');
  check.setAttribute('role', 'status');

  function setRange(range, value) {
    range.value = String(value);
    const fraction = (value - Number(range.min)) / (Number(range.max) - Number(range.min));
    range.style.setProperty('--ftl-fill', `${fraction * 100}%`);
  }

  function field(key, label, min, max, step, suffix, precision = 0, slider = true) {
    const number = input('number', label, 'ftl-number');
    const bounds = { min: String(min), max: String(max), step: String(step) };
    number.name = key;
    Object.assign(number, bounds);
    const box = el('label', 'ftl-box', number, el('span', '', suffix));
    const range = slider ? input('range', `${label}滑块`, 'ftl-range') : null;
    if (range) {
      range.name = `${key}Range`;
      Object.assign(range, bounds);
      on(range, 'input', () => updateConfig({ [key]: Number(range.value) }));
    }
    controls.set(key, { number, range, precision });
    // Allow partial numbers to be typed; commit out-of-range values on blur.
    on(number, 'input', () => {
      if (number.value && Number(number.value) >= min && Number(number.value) <= max) {
        updateConfig({ [key]: Number(number.value) }, number);
      }
    });
    on(number, 'change', () => {
      const value = Number(Number(number.value).toFixed(precision));
      updateConfig(number.value ? { [key]: value } : {});
    });
    on(number, 'keydown', event => { if (event.key === 'Enter') number.blur(); });
    if (key === 'minVw' || key === 'maxVw') return box;
    const group = el('div', 'ftl-field', el('div', 'ftl-field-top', el('span', '', label), box));
    if (range) group.append(range);
    return group;
  }

  const parameters = el('aside', 'ftl-card ftl-control', el('div', 'ftl-control-head', controlTitle, pairings),
    el('div', 'ftl-fields',
      field('desktopBase', '桌面基准字号', 14, 22, 1, 'px'),
      field('mobileBase', '移动基准字号', 13, 20, 1, 'px'),
      field('ratio', '字阶比例', 1.05, 1.8, 0.001, '×', 3)),
    el('div', 'ftl-fields ftl-extra',
      el('div', 'ftl-field', el('span', '', '视口范围'),
        el('div', 'ftl-bounds', field('minVw', '最小视口宽度', 280, 768, 1, 'px', 0, false),
          el('span', '', '–'), field('maxVw', '最大视口宽度', 768, 1920, 1, 'px', 0, false))),
      field('remBase', '根字号 (1rem)', 10, 24, 1, 'px', 0, false),
      field('lineHeightAdjust', '行高微调', -0.3, 0.3, 0.01, '', 2)), check);

  // Preview controls and waterfall. Keep the same row nodes during slider drags.
  const preview = input('text', '预览文本', 'ftl-preview-input');
  preview.name = 'previewText';
  preview.value = DEFAULT_TEXT;
  preview.maxLength = 120;
  preview.placeholder = '输入预览文本';
  const font = el('select', 'ftl-font');
  font.setAttribute('aria-label', '预览字体');
  for (const [value, label] of [['sans', '无衬线'], ['serif', '衬线'], ['mono', '等宽']]) {
    const option = el('option', '', label);
    option.value = value;
    font.append(option);
  }
  font.value = 'sans';
  const viewport = input('range', '预览视口', 'ftl-range');
  viewport.name = 'previewVw';
  viewport.step = '1';
  const widthLabel = el('output', 'ftl-width');
  const toolbar = el('div', 'ftl-toolbar',
    el('div', 'ftl-preview-editor', icon('type'), preview, el('div', 'ftl-font-picker', font, icon('down'))),
    el('label', 'ftl-viewport', icon('monitor'), el('span', '', '预览视口'), viewport, widthLabel));
  const table = el('table', 'ftl-table');
  table.setAttribute('aria-label', '字阶样张');
  const head = el('tr');
  for (const label of ['字阶', '样张预览', '字号', '行高', '复制']) head.append(el('th', '', label));
  const tbody = el('tbody');
  table.append(el('thead', '', head), tbody);
  const rows = new Map();
  for (const data of [...scale.steps].reverse()) {
    const { step, exponent, advice } = data;
    const badge = el('span', 'ftl-step', step);
    const sample = el('div', 'ftl-sample');
    sample.style.fontWeight = String(exponent >= 4 ? 700 : exponent >= 2 ? 600 : exponent === 1 ? 500 : 400);
    const px = el('span', 'ftl-px');
    const rem = el('span', 'ftl-rem');
    const height = el('td', 'ftl-lh');
    const copyOne = button(`复制 ${step} clamp()`, 'copy', 'ftl-ghost ftl-square', true);
    on(copyOne, 'click', () => copy(scale.steps.find(item => item.step === step).clamp, `已复制 ${step} 字号`));
    const row = el('tr', '', el('th', '', badge), el('td', '', sample),
      el('td', '', px, rem), height, el('td', '', copyOne));
    row.dataset.step = step;
    badge.title = advice;
    rows.set(step, { sample, px, rem, height, copyOne, specimens: [sample] });
    tbody.append(row);
  }

  // Register the article elements against the same steps as the waterfall. Both
  // views stay current even when only one is attached to the document.
  function articlePart(tag, step, text = '') {
    const part = el(tag, '', text);
    part.dataset.step = step;
    rows.get(step).specimens.push(part);
    return part;
  }
  const articleTitle = articlePart('h1', '3xl');
  const article = el('article', 'ftl-article', articleTitle,
    articlePart('p', 'base', '清晨的第一班列车驶入站台，指示牌上的「出发 Departures」先映入眼帘。再走近一些，才能看清每一行车次与时间。好的排版也有这样的距离感。'),
    articlePart('h2', 'xl', '给目光一次停顿'),
    articlePart('p', 'base', '读到一行的尽头，视线要回到下一行的起点。行宽决定这段路有多远，行距则让人认得归途。A little space between lines gives the eye a place to land.'),
    articlePart('small', 'sm', '注 01 · Reading rhythm　行宽以 36 个全角字符为上限，随可用空间收窄。'));
  const reading = el('div', 'ftl-reading', article);
  const surface = el('div', 'ftl-surface', table);
  const waterfallButton = button('字阶瀑布', 'layers');
  const articleButton = button('文章阅读预览', 'book');
  const summary = el('span', 'ftl-summary');
  const views = el('div', 'ftl-views', waterfallButton, articleButton, summary);
  views.setAttribute('role', 'group');
  views.setAttribute('aria-label', '样张视图');
  const waterfall = el('section', 'ftl-card ftl-waterfall', el('div', '', views, toolbar), surface);
  function setView(read) {
    waterfallButton.setAttribute('aria-pressed', String(!read));
    articleButton.setAttribute('aria-pressed', String(read));
    surface.replaceChildren(read ? reading : table);
  }
  on(waterfallButton, 'click', () => setView(false));
  on(articleButton, 'click', () => setView(true));
  setView(false);

  function renderText() {
    table.dataset.font = font.value;
    article.dataset.font = font.value;
    articleTitle.textContent = preview.value || DEFAULT_TEXT;
    for (const { sample } of rows.values()) {
      sample.textContent = preview.value;
      sample.title = preview.value;
    }
  }

  function renderSizes() {
    setRange(viewport, previewVw);
    widthLabel.textContent = `${previewVw} px`;
    viewport.setAttribute('aria-valuetext', widthLabel.textContent);
    article.style.maxWidth = `${previewVw - 40}px`;
    for (const step of scale.steps) {
      const { specimens, px, rem } = rows.get(step.step);
      const size = interpolateTypeSize(step, scale.config, previewVw);
      for (const specimen of specimens) specimen.style.fontSize = `${size}px`;
      if (step.step === 'base') {
        article.style.fontSize = `${size}px`;
        summary.textContent = `正文 ${size.toFixed(2)}px　行高 ${step.lineHeight.toFixed(2)}`;
      }
      px.textContent = `${size.toFixed(2)}px`;
      rem.textContent = `${(size / scale.config.remBase).toFixed(3)}rem`;
    }
  }

  function renderConfig(editing) {
    const { config, accessibility } = scale;
    for (const [key, { number, range, precision }] of controls) {
      if (number !== editing) number.value = config[key].toFixed(precision);
      if (range) setRange(range, config[key]);
    }
    ratioButtons.forEach((node, i) => {
      node.setAttribute('aria-pressed', String(config.ratio === TYPE_RATIOS[i].ratio));
    });
    pairingButtons.forEach((node, i) => {
      const active = Object.entries(TYPOGRAPHY_PAIRINGS[i].config).every(([key, value]) => config[key] === value);
      node.setAttribute('aria-pressed', String(active));
    });
    const { ok, warnings, zoomRatio } = accessibility;
    check.dataset.status = ok ? 'pass' : 'warn';
    check.replaceChildren(el('div', 'ftl-check-title', icon(ok ? 'shield' : 'warning'),
      '2.5× 缩放检查', el('span', '', ok ? '通过' : '注意')),
      el('p', '', ok ? `浏览器缩放至 250% 时，正文至少放大 ${zoomRatio.toFixed(2)} 倍。` : warnings.join(' ')));
    for (const step of scale.steps) {
      const { specimens, height, copyOne } = rows.get(step.step);
      for (const specimen of specimens) {
        specimen.style.lineHeight = String(step.lineHeight);
        specimen.style.letterSpacing = `${step.letterSpacing}em`;
      }
      height.textContent = step.lineHeight.toFixed(2);
      copyOne.title = `复制 ${step.clamp}`;
    }
    viewport.min = String(config.minVw);
    viewport.max = String(config.maxVw);
    previewVw = Math.max(config.minVw, Math.min(config.maxVw, previewVw));
    renderSizes();
  }

  function updateConfig(patch, editing) {
    scale = computeTypeScale({ ...scale.config, ...patch });
    renderConfig(editing);
  }
  on(reset, 'click', () => {
    scale = computeTypeScale();
    previewVw = 1280;
    renderConfig();
  });
  on(preview, 'input', renderText);
  on(font, 'change', renderText);
  on(viewport, 'input', () => {
    previewVw = Number(viewport.value);
    renderSizes();
  });

  const tabs = el('div', 'ftl-tabs');
  const code = el('textarea', 'ftl-code');
  code.readOnly = true;
  code.spellcheck = false;
  code.setAttribute('aria-label', '导出内容');
  const copyAll = button('复制代码', 'copy', 'ftl-primary');
  const saveFile = button('下载文件', 'download');
  const exportPanel = el('div', 'ftl-export', tabs, code, el('div', 'ftl-footer', saveFile, copyAll));
  function renderExport() {
    code.value = exportTypeTokens(scale, format);
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.dataset.format === format));
  }
  for (const [key, label] of FORMATS) {
    const tab = button(label);
    tab.dataset.format = key;
    on(tab, 'click', () => { format = key; renderExport(); });
    tabs.append(tab);
  }
  on(copyAll, 'click', () => copy(code.value));
  on(saveFile, 'click', () => {
    const [, , filename, type] = FORMATS.find(item => item[0] === format);
    download(code.value, filename, type);
  });
  on(exportButton, 'click', () => {
    renderExport();
    openDialog('导出代码', exportPanel);
  });

  const presetName = input('text', '方案名称', 'ftl-name');
  presetName.placeholder = '输入方案名称';
  presetName.maxLength = 40;
  const savePreset = button('保存当前方案', 'save', 'ftl-primary');
  savePreset.type = 'submit';
  const form = el('form', 'ftl-save', presetName, savePreset);
  const count = el('p', 'ftl-count');
  const list = el('div', 'ftl-scheme-list');
  const copyBackup = button('复制 JSON', 'copy');
  const downloadBackup = button('下载 JSON', 'download');
  const pasteBackup = button('粘贴导入', 'paste');
  copyBackup.disabled = downloadBackup.disabled = true;
  const backupTools = el('div', 'ftl-backup-tools', copyBackup, downloadBackup, pasteBackup);
  const imported = el('textarea', 'ftl-code ftl-import-json');
  imported.name = 'presetJson';
  imported.spellcheck = false;
  imported.placeholder = '在此粘贴方案 JSON 数组';
  imported.setAttribute('aria-label', '方案 JSON');
  const importStatus = el('p', 'ftl-import-status');
  importStatus.setAttribute('role', 'alert');
  const cancelImport = button('取消');
  const confirmImport = button('导入并替换', null, 'ftl-primary');
  const importBox = el('div', 'ftl-import',
    el('p', '', `导入 1–${MAX_PRESETS} 套方案，整批替换当前列表。建议先下载备份。`),
    imported, importStatus, el('div', 'ftl-footer', cancelImport, confirmImport));
  const presetsPanel = el('div', '', form, backupTools, importBox, count, list);
  let presets = [];
  let writes = Promise.resolve();
  function renderPresets() {
    savePreset.disabled = presets.length >= MAX_PRESETS;
    copyBackup.disabled = downloadBackup.disabled = !presets.length;
    count.textContent = `已保存 ${presets.length} / ${MAX_PRESETS} 套方案`;
    list.replaceChildren();
    for (const [index, { name, config }] of presets.entries()) {
      const restore = button('恢复');
      restore.dataset.restore = String(index);
      const remove = button(`删除 ${name}`, 'trash', 'ftl-ghost ftl-square', true);
      remove.dataset.remove = String(index);
      const info = `${config.mobileBase} → ${config.desktopBase}px · ${config.ratio.toFixed(3)}×`;
      list.append(el('div', 'ftl-scheme', el('div', '', el('strong', '', name), el('small', '', info)), restore, remove));
    }
  }
  function persist(message) {
    const json = serializeTypePresets(presets);
    writes = writes.then(() => store.write(json));
    renderPresets();
    notify(message);
  }
  const loaded = store.read().then(json => {
    if (disposed) return;
    presets = deserializeTypePresets(json);
    renderPresets();
  });
  on(copyBackup, 'click', () => copy(serializeTypePresets(presets), '已复制方案备份'));
  on(downloadBackup, 'click', () => download(serializeTypePresets(presets), 'type-presets.json', 'application/json'));

  // Invalidate pending clipboard reads on edit, cancel, or confirmation. A slow
  // permission prompt must not overwrite manual input or a later paste.
  let pasteVersion = 0;
  function closeImport() {
    pasteVersion++;
    importBox.hidden = true;
    pasteBackup.setAttribute('aria-expanded', 'false');
    imported.value = '';
    importStatus.textContent = '';
  }
  closeImport();
  on(modal, 'close', closeImport);
  on(cancelImport, 'click', () => { closeImport(); pasteBackup.focus(); });
  on(imported, 'input', () => {
    pasteVersion++;
    importStatus.textContent = '';
  });
  on(pasteBackup, 'click', async () => {
    const request = ++pasteVersion;
    importBox.hidden = false;
    pasteBackup.setAttribute('aria-expanded', 'true');
    importStatus.textContent = '';
    imported.focus();
    for (const getTarget of [() => api.clipboard, () => win?.navigator.clipboard]) {
      try {
        const target = getTarget();
        if (typeof target?.readText !== 'function') continue;
        const text = await target.readText();
        if (disposed || request !== pasteVersion || !modal.open) return;
        if (typeof text === 'string' && text.trim()) {
          imported.value = text;
          return;
        }
      } catch {
        if (disposed || request !== pasteVersion || !modal.open) return;
      }
    }
    importStatus.textContent = '未读取到剪贴板内容，请手动粘贴 JSON。';
  });
  on(confirmImport, 'click', async () => {
    const request = ++pasteVersion;
    await loaded;
    if (disposed || request !== pasteVersion || !modal.open) return;
    try {
      presets = parseTypePresetBackup(imported.value);
    } catch (error) {
      importStatus.textContent = `${error.message}，原方案已保留。`;
      imported.focus();
      return;
    }
    closeImport();
    persist(`已导入 ${presets.length} 套方案`);
    pasteBackup.focus();
  });
  on(schemesButton, 'click', () => {
    closeImport();
    openDialog('我的方案', presetsPanel);
    presetName.focus();
  });
  on(form, 'submit', async event => {
    event.preventDefault();
    const name = presetName.value.trim();
    const snapshot = { config: scale.config, previewText: preview.value, previewVw, font: font.value };
    await loaded;
    if (disposed || savePreset.disabled) return;
    presets.push({ name: name || `排版方案 ${presets.length + 1}`, ...snapshot });
    if (presetName.value.trim() === name) presetName.value = '';
    persist('方案已保存');
  });
  on(list, 'click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.remove !== undefined) {
      presets.splice(Number(target.dataset.remove), 1);
      persist('方案已删除');
      return;
    }
    const preset = presets[Number(target.dataset.restore)];
    if (!preset) return;
    scale = computeTypeScale(preset.config);
    previewVw = preset.previewVw ?? previewVw;
    preview.value = preset.previewText ?? DEFAULT_TEXT;
    font.value = preset.font ?? 'sans';
    renderText();
    renderConfig();
    modal.close();
    notify('方案已恢复');
  });

  renderText();
  renderConfig();
  app.append(header, el('div', 'ftl-wrap ftl-main', ratios, el('div', 'ftl-grid', parameters, waterfall)), modal, toast);
  root.append(app);
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of cleanup) off();
      clearTimeout(toastTimer);
      for (const url of downloads.keys()) revoke(url);
      if (modal.open) modal.close();
      app.remove();
      releaseStyles();
    },
  };
}
