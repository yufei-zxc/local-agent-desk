import {
  MAX_PRESETS, WAVE_PALETTES, WAVE_STYLES, normalizeWaveConfig, waveSvgTree,
  exportWaveSvg, exportWaveCss, exportWaveHtml, exportWaveReact, estimateSvgSize,
  serializeWavePresets, deserializeWavePresets, parseWavePresetBackup,
} from './wave-core.mjs';
import { injectWaveStyles } from './wave-styles.mjs';

const STORAGE_KEY = 'svg-wave-divider:presets:v1';
const memory = new Map();
let instance = 0;

const icons = {
  library: 'M4 4v16 M8 4v16 M12 5l4-1 4 15-4 1z',
  down: 'm6 9 6 6 6-6',
  plus: 'M5 12h14M12 5v14',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  dice: 'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM8 8h.2M16 8h.2M12 12h.2M8 16h.2M16 16h.2',
  flipX: 'M12 2v3m0 4v2m0 3v2m0 3v3M8 5 2 18h6zM16 5l6 13h-6z',
  flipY: 'M2 12h3m4 0h2m3 0h2m3 0h3M5 8l13-6v6zM5 16l13 6v-6z',
  expand: 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
  shrink: 'M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5',
  sliders: 'M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm6 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  reset: 'M3 4v6h6M4 9a8.5 8.5 0 1 1 .4 7',
  code: 'm7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  copy: 'M10 9h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM15 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h.5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  mountain: 'M2 19 10 5l4 7 2-3 6 10zM7 10l3 2 2-2',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  waves: 'M2 6q2.5-3 5 0t5 0 5 0 5 0M2 12q2.5-3 5 0t5 0 5 0 5 0M2 18q2.5-3 5 0t5 0 5 0 5 0',
};

const thumbnails = {
  wave: ['波浪', 'M1 14C8 14 9 4 17 4S27 15 35 15 44 8 51 8'],
  peaks: ['峰峦', 'M1 16 10 7 15 12 25 2 34 13 41 6 51 16'],
  slant: ['折角', 'M1 5 27 16 51 4'],
  curve: ['柔弧', 'M1 16Q26 -9 51 16'],
};
const formats = {
  svg: ['SVG', exportWaveSvg], css: ['CSS Data URI', exportWaveCss], html: ['HTML 片段', exportWaveHtml],
  react: ['React JSX', exportWaveReact],
};

function svgNode(doc, [tag, attributes, children = []]) {
  const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  for (const child of children) node.appendChild(svgNode(doc, child));
  return node;
}

function landscape(id) {
  return ['svg', { viewBox: '0 0 420 238', class: 'swd-landscape', 'aria-hidden': true }, [
    ['defs', {}, [['linearGradient', { id, x2: '0%', y2: '100%' }, [
      ['stop', { offset: '0%', 'stop-color': '#FFE7A8' }],
      ['stop', { offset: '100%', 'stop-color': '#FFBB77' }],
    ]]]],
    ['g', { fill: 'none', stroke: '#fff' }, [
      ['circle', { cx: 232, cy: 151, r: 83, opacity: 0.75 }],
      ['circle', { cx: 232, cy: 151, r: 98, opacity: 0.45 }],
    ]],
    ['circle', { cx: 232, cy: 151, r: 68, fill: `url(#${id})` }],
    ['g', { fill: '#fff', opacity: 0.72 }, [
      ['path', { d: 'M14 147q3-7 26-7c4-10 17-13 27-9 14-22 48-20 58 2q22-5 28 8 19 0 23 6Z' }],
      ['path', { d: 'M263 126q5-6 19-6c5-9 18-12 29-10 15-26 51-23 62 0q26-3 31 10 10 0 16 6Z' }],
      ['rect', { x: 73, y: 153, width: 47, height: 3, rx: 1.5 }],
      ['rect', { x: 299, y: 132, width: 65, height: 3, rx: 1.5 }],
    ]],
    ['path', { d: 'M70 58q10-1 15 7 3-10 14-12M109 37q7 0 10 5 3-7 10-8M118 79q7-1 11 4 2-7 9-8',
      fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', opacity: 0.65 }],
  ]];
}

function createStore(api, view) {
  const drivers = [];
  for (const source of [() => api.storage, () => view.localStorage, () => memory]) {
    try {
      const storage = source();
      const get = storage?.getItem ?? storage?.get;
      const set = storage?.setItem ?? storage?.set;
      if (typeof get === 'function' && typeof set === 'function') {
        drivers.push({ read: () => get.call(storage, STORAGE_KEY), write: data => set.call(storage, STORAGE_KEY, data) });
      }
    } catch { /* Some sandboxed documents block even the localStorage getter. */ }
  }
  return {
    async read() {
      for (const driver of drivers) {
        try {
          const value = await driver.read();
          if (value != null) return deserializeWavePresets(value);
        } catch { /* Try the next storage tier. */ }
      }
      return [];
    },
    async write(list) {
      const json = serializeWavePresets(list);
      for (const driver of drivers) {
        try {
          if (await driver.write(json) !== false) return;
        } catch { /* Includes quota errors and asynchronous host failures. */ }
      }
    },
  };
}

async function writeClipboard(api, doc, view, text) {
  for (const source of [() => api.clipboard, () => view.navigator?.clipboard]) {
    try {
      const target = source();
      const write = typeof target === 'function' ? target : target?.writeText;
      if (typeof write === 'function' && await write.call(target, text) !== false) return true;
    } catch { /* Try another clipboard interface. */ }
  }
  if (!doc.execCommand || !doc.body) return false;
  const previous = doc.activeElement;
  const input = doc.createElement('textarea');
  input.value = text;
  input.readOnly = true;
  input.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  try {
    doc.body.appendChild(input);
    input.select();
    return doc.execCommand('copy');
  } catch {
    return false;
  } finally {
    input.remove();
    previous?.focus?.({ preventScroll: true });
  }
}

function lightBackground(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(part => parseInt(part, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 149;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView || globalThis;
  const prefix = `swd-${++instance}`;
  const releaseStyles = injectWaveStyles(doc);
  const store = createStore(api, view);
  const cleanups = [];
  const downloads = new Map();
  let config = normalizeWaveConfig();
  let format = 'svg';
  let source = '';
  let svgSource = '';
  let presets = [];
  let disposed = false;
  let toastTimer;

  function element(tag, cls, text) {
    const el = doc.createElement(tag);
    if (cls) el.className = `swd-${cls}`;
    if (text != null) el.textContent = text;
    return el;
  }
  function listen(target, event, handler) {
    target.addEventListener(event, handler);
    cleanups.push(() => target.removeEventListener(event, handler));
  }
  function icon(key) {
    return svgNode(doc, ['svg', { viewBox: '0 0 24 24', class: 'swd-icon', 'aria-hidden': true,
      fill: 'none', stroke: 'currentColor', 'stroke-width': key === 'dice' ? 2.2 : 1.8,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [['path', { d: icons[key] }]]]);
  }
  function button(action, label, glyph, cls = 'button', showText = true) {
    const el = element('button', cls);
    el.type = 'button';
    el.setAttribute('data-action', action);
    el.setAttribute('aria-label', label);
    if (glyph) el.appendChild(icon(glyph));
    if (showText) el.appendChild(element('span', 'button-text', label));
    if (!showText || glyph) el.title = label;
    return el;
  }
  function heading(text, glyph) {
    const title = element('h2', 'title');
    title.append(glyph ? icon(glyph) : element('span', 'live'), element('span', '', text));
    return title;
  }
  const app = element('div', 'app');
  const header = element('header', 'header');
  const headerInner = element('div', 'header-inner');
  const brand = element('div', 'brand');
  brand.append(svgNode(doc, ['svg', { class: 'swd-logo', viewBox: '0 0 40 40', 'aria-hidden': true }, [
    ['rect', { width: 40, height: 40, rx: 11, fill: '#009D80' }],
    ['path', { d: 'M6 16C15 17 16 6 25 10Q29 12 34 10C26 22 18 12 6 16Z', fill: '#9DF2D5' }],
    ['path', { d: 'M6 23C15 10 25 25 34 15C27 30 17 16 6 23Z', fill: '#fff' }],
    ['path', { d: 'M6 30C15 17 25 32 34 22C27 37 17 23 6 30Z', fill: '#D9FFF2' }],
  ]]), element('h1', 'name', 'SVG 波浪分割线生成器'));
  const actions = element('div', 'actions');
  const library = button('presets', '我的配方', 'library');
  library.appendChild(icon('down'));
  const save = button('save', '保存配方', 'plus', 'primary');
  const popover = element('section', 'recipes');
  popover.id = `${prefix}-recipes`;
  popover.hidden = true;
  library.setAttribute('aria-controls', popover.id);
  library.setAttribute('aria-expanded', 'false');
  actions.append(library, save, popover);
  headerInner.append(brand, actions);
  header.appendChild(headerInner);

  const grid = element('div', 'grid');
  const preview = element('section', 'preview');
  const bar = element('div', 'toolbar');
  const dimensions = element('span', 'dimensions');
  const tools = element('div', 'tools');
  const random = button('random', '随机种子', 'dice', 'ghost');
  const mirror = button('flipX', '左右镜像', 'flipX', 'square', false);
  const invert = button('flipY', '上下翻转', 'flipY', 'square', false);
  const expand = button('expand', '放大预览', 'expand', 'square', false);
  tools.append(random, element('i', 'separator'), mirror, invert, element('i', 'separator'), expand);
  bar.append(heading('实时预览'), dimensions, tools);
  const scene = element('div', 'scene');
  scene.setAttribute('aria-hidden', 'true');
  const sky = element('div', 'sky');
  const hero = element('div', 'hero');
  const headline = element('div', 'headline', 'Find your ');
  headline.appendChild(element('em', '', 'flow.'));
  hero.append(headline, element('div', 'subtitle', 'A quiet space for creative minds.'));
  sky.append(hero, svgNode(doc, landscape(`${prefix}-sun`)));
  const wave = element('div', 'wave');
  const bottom = element('div', 'bottom');
  for (const glyph of ['mountain', 'waves', 'sun']) {
    const feature = element('div', 'feature');
    const symbol = element('span', 'feature-icon');
    symbol.appendChild(icon(glyph));
    feature.append(symbol, element('span', 'skeleton'));
    bottom.appendChild(feature);
  }
  scene.append(sky, wave, bottom);
  preview.append(bar, scene);

  const panel = element('section', 'panel');
  const panelTitle = element('div', 'panel-title');
  const reset = button('reset', '重置', 'reset', 'ghost');
  panelTitle.append(heading('参数设置', 'sliders'), reset);
  const styles = element('div', 'choices');
  const styleButtons = new Map();
  for (const { id, label } of Object.values(WAVE_STYLES)) {
    const [name, d] = thumbnails[id];
    const choice = button('style', label, null, 'choice', false);
    choice.setAttribute('data-style', id);
    choice.append(svgNode(doc, ['svg', { viewBox: '0 0 52 21', 'aria-hidden': true }, [
      ['path', { d: `${d}V21H1Z`, fill: 'currentColor', opacity: 0.18 }],
      ['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.1, 'stroke-linejoin': 'round' }],
    ]]), element('span', '', name));
    styles.appendChild(choice);
    styleButtons.set(id, choice);
    listen(choice, 'click', () => update({ style: id }));
  }
  const paletteLabel = element('div', 'row');
  const paletteName = element('span', 'muted');
  paletteLabel.append(element('span', '', '配色预设'), paletteName);
  const palettes = element('div', 'palettes');
  const paletteButtons = new Map();
  for (const { id, label, colors, topColor, bottomColor } of Object.values(WAVE_PALETTES)) {
    const swatch = button('palette', label, null, 'palette', false);
    swatch.setAttribute('data-palette', id);
    const sample = element('span', 'sample');
    sample.style.background = `linear-gradient(115deg, ${colors[0]} 33%, ${colors[1]} 33% 64%, ${colors[3]} 64%)`;
    swatch.appendChild(sample);
    palettes.appendChild(swatch);
    paletteButtons.set(id, swatch);
    listen(swatch, 'click', () => update({ palette: id, topColor, bottomColor }));
  }
  panel.append(panelTitle, styles, paletteLabel, palettes, element('hr', 'rule'));

  const fields = [];
  function numeric(key, label, min, max, suffix) {
    const wrap = element('label', 'number');
    const input = element('input');
    input.type = 'number';
    input.min = String(min);
    input.max = String(max);
    input.step = '1';
    input.setAttribute('aria-label', `${label}数值`);
    input.setAttribute('data-number', key);
    wrap.appendChild(input);
    if (suffix) wrap.appendChild(element('span', '', suffix));
    fields.push(() => { input.value = String(config[key]); });
    listen(input, 'change', () => update({ [key]: input.value || config[key] }));
    listen(input, 'keydown', event => { if (event.key === 'Enter') input.blur(); });
    return wrap;
  }
  for (const [key, label, min, max, suffix] of [
    ['layers', '波浪层数', 1, 5], ['height', '分割线高度', 48, 320, 'px'],
    ['amplitude', '波浪幅度', 0, 100, '%'], ['complexity', '复杂度', 1, 12],
  ]) {
    const group = element('div', 'slider');
    const row = element('div', 'row');
    const range = element('input', 'range');
    range.type = 'range';
    range.min = String(min);
    range.max = String(max);
    range.step = '1';
    range.id = `${prefix}-${key}`;
    range.setAttribute('data-field', key);
    const name = element('label', '', label);
    name.htmlFor = range.id;
    row.append(name, numeric(key, label, min, max, suffix));
    group.append(row, range);
    panel.appendChild(group);
    fields.push(() => {
      range.value = String(config[key]);
      range.style.setProperty('--progress', `${100 * (config[key] - min) / (max - min)}%`);
    });
    listen(range, 'input', () => update({ [key]: range.value }));
  }
  const numbers = element('div', 'pair');
  for (const [key, label, min, max, suffix] of [
    ['width', '画布宽度', 400, 2400, 'px'], ['seed', '种子', 0, 0xFFFFFFFF],
  ]) {
    const group = element('div', 'field');
    group.append(element('span', '', label), numeric(key, label, min, max, suffix));
    numbers.appendChild(group);
  }
  const colors = element('div', 'pair');
  for (const [key, label] of [['topColor', '上方背景'], ['bottomColor', '下方背景']]) {
    const group = element('div', 'field');
    const box = element('div', 'color');
    const picker = element('input', 'picker');
    picker.type = 'color';
    picker.setAttribute('aria-label', label);
    picker.setAttribute('data-field', key);
    const text = element('input', 'hex');
    text.type = 'text';
    text.maxLength = 7;
    text.spellcheck = false;
    text.setAttribute('aria-label', `${label}十六进制`);
    box.append(picker, text);
    group.append(element('span', '', label), box);
    colors.appendChild(group);
    fields.push(() => { text.value = picker.value = config[key]; });
    listen(picker, 'input', () => update({ [key]: picker.value }));
    listen(text, 'change', () => {
      const value = text.value.trim().replace(/^#?/, '#');
      update({ [key]: /^#([a-f\d]{3}|[a-f\d]{6})$/i.test(value) ? value : config[key] });
    });
    listen(text, 'keydown', event => { if (event.key === 'Enter') text.blur(); });
  }
  const gradient = button('gradient', '渐变填充', null, 'gradient');
  gradient.setAttribute('role', 'switch');
  gradient.appendChild(element('span', 'switch'));
  panel.append(numbers, element('hr', 'rule'), colors, gradient);

  const output = element('section', 'export');
  const exportBar = element('div', 'export-bar');
  const exportTitle = heading('导出代码', 'code');
  const size = element('span', 'size');
  size.setAttribute('data-field', 'svg-size');
  exportTitle.appendChild(size);
  const codeBox = element('div', 'code-box');
  const sizeHint = element('small', 'size-hint');
  sizeHint.setAttribute('data-field', 'size-hint');
  const tabs = element('div', 'tabs');
  const formatButtons = new Map();
  for (const [id, [label]] of Object.entries(formats)) {
    const tab = button('format', label, null, 'tab');
    tab.setAttribute('data-format', id);
    tabs.appendChild(tab);
    formatButtons.set(id, tab);
    listen(tab, 'click', () => { format = id; renderCode(); });
  }
  const download = button('download', '下载 SVG', 'download');
  const copy = button('copy', '复制代码', 'copy', 'primary');
  const exportActions = element('div', 'actions');
  exportActions.append(download, copy);
  exportBar.append(exportTitle, tabs, exportActions);
  const pre = element('pre', 'pre');
  pre.tabIndex = 0;
  const code = element('code', 'code');
  pre.appendChild(code);
  codeBox.append(sizeHint, pre);
  output.append(exportBar, codeBox);
  grid.append(preview, panel, output);
  const status = element('div', 'toast');
  status.setAttribute('role', 'status');
  status.hidden = true;
  app.append(header, grid, status);
  root.appendChild(app);

  function renderCode() {
    for (const [id, tab] of formatButtons) tab.setAttribute('aria-pressed', String(id === format));
    source = format === 'svg' ? svgSource : formats[format][1](config);
    const lines = source.split('\n').map(line => {
      const row = element('span', 'line');
      for (const part of line.split(/("[^"]*"|<\/?[\w-]+|[\w-]+(?==|:))/g)) {
        if (!part) continue;
        const type = part.startsWith('"') ? 'value' : part.startsWith('<') ? 'tag' : 'attr';
        row.appendChild(element('span', type, part));
      }
      return row;
    });
    code.replaceChildren(...lines);
    pre.scrollLeft = 0;
    pre.scrollTop = 0;
  }

  function update(patch) {
    config = normalizeWaveConfig({ ...config, ...patch });
    const { width, height, topColor, bottomColor, position, flipX, palette, style } = config;
    for (const [id, node] of styleButtons) node.setAttribute('aria-pressed', String(style === id));
    for (const [id, node] of paletteButtons) node.setAttribute('aria-pressed', String(palette === id));
    paletteName.textContent = WAVE_PALETTES[palette].label;
    mirror.setAttribute('aria-pressed', String(flipX));
    invert.setAttribute('aria-pressed', String(position === 'top'));
    gradient.setAttribute('aria-checked', String(config.gradient));
    dimensions.textContent = `${width} × ${height} px`;
    for (const refresh of fields) refresh();
    scene.style.setProperty('--wave-height', `${height}px`);
    scene.setAttribute('data-position', position);
    sky.style.backgroundColor = topColor;
    bottom.style.backgroundColor = bottomColor;
    const dark = WAVE_PALETTES[palette].colors[3];
    sky.style.color = lightBackground(topColor) ? '#173D36' : '#F3FFFC';
    sky.style.setProperty('--scene-accent', lightBackground(topColor) ? dark : '#C7F7EC');
    bottom.style.color = lightBackground(bottomColor) ? dark : '#D5E7F6';
    wave.style.backgroundColor = position === 'top' ? bottomColor : topColor;
    wave.replaceChildren(svgNode(doc, waveSvgTree(config, { previewId: `${prefix}-gradient`, fluid: true })));
    svgSource = exportWaveSvg(config);
    const { bytes, label, hint } = estimateSvgSize(svgSource);
    size.textContent = `SVG ${label}`;
    size.title = `UTF-8 · ${bytes} 字节`;
    sizeHint.textContent = hint;
    sizeHint.hidden = !hint;
    renderCode();
  }

  async function notify(message, type = 'success') {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') { await api.toast(message, type); return; }
      if (typeof api.toast?.[type] === 'function') { await api.toast[type](message); return; }
    } catch { /* Use the in-panel live region. */ }
    if (disposed) return;
    clearTimeout(toastTimer);
    status.textContent = message;
    status.hidden = false;
    toastTimer = setTimeout(() => { status.hidden = true; }, 2200);
  }

  const recipeHeader = element('div', 'row');
  const recipeCount = element('strong');
  const backup = button('backup', '备份与导入', null, 'ghost');
  backup.disabled = true;
  const recipeList = element('div', 'recipe-list');
  const transfer = element('div', 'transfer');
  transfer.id = `${prefix}-transfer`;
  transfer.hidden = true;
  backup.setAttribute('aria-controls', transfer.id);
  backup.setAttribute('aria-expanded', 'false');
  recipeHeader.append(recipeCount, backup);
  popover.append(recipeHeader, recipeList, transfer);

  function jsonField(key, label) {
    const field = element('textarea', 'json');
    field.setAttribute('data-field', key);
    field.setAttribute('aria-label', label);
    field.spellcheck = false;
    field.value = '';
    return field;
  }
  const backupActions = element('div', 'pair');
  const copyJson = button('copy-json', '复制 JSON', 'copy');
  const downloadJson = button('download-json', '下载 JSON', 'download');
  backupActions.append(copyJson, downloadJson);
  const manualBackup = jsonField('backup-json', '手动复制配方 JSON');
  manualBackup.readOnly = true;
  manualBackup.hidden = true;
  const importTitle = element('div', 'row');
  const paste = button('paste-json', '粘贴', null, 'ghost');
  importTitle.append(element('strong', '', '导入配方'), paste);
  const importText = jsonField('import-json', '导入配方 JSON');
  importText.placeholder = '在此粘贴配方 JSON 数组…';
  const importFeedback = element('p', 'import-feedback');
  importFeedback.setAttribute('role', 'alert');
  importFeedback.hidden = true;
  const importActions = element('div', 'pair');
  const merge = button('import-merge', '合并导入', null, 'primary');
  const replace = button('import-replace', '替换导入');
  importActions.append(merge, replace);
  transfer.append(backupActions, manualBackup, element('hr', 'rule'), importTitle, importText,
    element('p', 'muted', '合并保留已有配方，替换会覆盖全部。最多 8 条。'), importFeedback, importActions);

  function showBackup(open) {
    recipeList.hidden = open;
    transfer.hidden = !open;
    manualBackup.hidden = true;
    importFeedback.hidden = true;
    backup.setAttribute('aria-expanded', String(open));
    backup.textContent = open ? '返回列表' : '备份与导入';
    backup.setAttribute('aria-label', backup.textContent);
  }
  function showPresets(open) {
    if (!open) showBackup(false);
    popover.hidden = !open;
    library.setAttribute('aria-expanded', String(open));
  }
  function renderPresets() {
    recipeCount.textContent = `我的配方 · ${presets.length} / ${MAX_PRESETS}`;
    backup.disabled = false;
    manualBackup.hidden = true;
    recipeList.replaceChildren();
    if (!presets.length) recipeList.appendChild(element('p', 'empty', '暂无配方，点击「保存配方」添加。'));
    presets.forEach(({ name, config: recipe }, index) => {
      const row = element('div', 'recipe');
      const load = button('load', name, null, 'load', false);
      load.setAttribute('data-index', String(index));
      const thumb = element('span', 'thumb');
      thumb.style.backgroundColor = recipe.position === 'top' ? recipe.bottomColor : recipe.topColor;
      thumb.appendChild(svgNode(doc, waveSvgTree(recipe, { previewId: `${prefix}-recipe-${index}`, fluid: true })));
      const info = element('span', 'info');
      info.append(element('strong', '', name), element('small', '', `${recipe.layers} 层 · ${recipe.width} × ${recipe.height} · #${recipe.seed}`));
      load.append(thumb, info);
      const remove = button('delete', '删除配方', 'trash', 'square', false);
      remove.setAttribute('data-index', String(index));
      row.append(load, remove);
      recipeList.appendChild(row);
    });
  }
  // Serialize host writes so a slower previous save cannot undo a later delete.
  let pending = store.read().then(items => {
    if (!disposed) { presets = items; renderPresets(); }
  });
  function persist() {
    const snapshot = presets.slice();
    pending = pending.then(() => store.write(snapshot));
    renderPresets();
  }
  listen(library, 'click', () => showPresets(popover.hidden));
  listen(backup, 'click', () => showBackup(transfer.hidden));
  listen(save, 'click', async () => {
    const snapshot = config;
    await pending;
    if (disposed) return;
    if (presets.length >= MAX_PRESETS) {
      showBackup(false);
      showPresets(true);
      notify('最多保存 8 个配方，请先删除一个。', 'error');
      return;
    }
    const name = `${WAVE_PALETTES[snapshot.palette].label} · ${thumbnails[snapshot.style][0]}`;
    presets.unshift({ name, config: snapshot });
    persist();
    notify('配方已保存');
  });
  listen(recipeList, 'click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    const index = Number(target.getAttribute('data-index'));
    if (!presets[index]) return;
    if (target.getAttribute('data-action') === 'delete') {
      presets.splice(index, 1);
      persist();
      notify('配方已删除');
    } else {
      update(presets[index].config);
      showPresets(false);
    }
  });
  async function copyBackup(json) {
    const copied = await writeClipboard(api, doc, view, json);
    if (disposed) return;
    if (copied) return notify('配方 JSON 已复制');
    if (transfer.hidden) return;
    manualBackup.value = json;
    manualBackup.hidden = false;
    manualBackup.focus();
    manualBackup.select();
    notify('请手动复制已选中的配方 JSON。', 'error');
  }
  listen(copyJson, 'click', () => copyBackup(serializeWavePresets(presets)));
  listen(downloadJson, 'click', () => {
    const json = serializeWavePresets(presets);
    if (!downloadFile(json, 'application/json', 'wave-presets.json', transfer)) void copyBackup(json);
  });
  function importError(message) {
    importFeedback.textContent = message;
    importFeedback.hidden = false;
  }
  listen(importText, 'input', () => { importFeedback.hidden = true; });
  listen(paste, 'click', async () => {
    const previous = importText.value;
    for (const source of [() => api.clipboard, () => view.navigator?.clipboard]) {
      try {
        const text = await source()?.readText?.();
        if (disposed || transfer.hidden || importText.value !== previous) return;
        if (typeof text === 'string' && text.length) {
          importText.value = text;
          importFeedback.hidden = true;
          return;
        }
      } catch { /* Try the browser clipboard, then manual input. */ }
    }
    if (disposed || transfer.hidden) return;
    importText.focus();
    importError('无法读取剪贴板，请在文本框中手动粘贴。');
  });
  function importPresets(append) {
    let entries;
    try {
      entries = parseWavePresetBackup(importText.value);
    } catch (error) {
      importError(error instanceof RangeError ? '一次最多导入 8 条配方。' : '请检查 JSON 格式和每条配方的参数，已有配方未更改。');
      return;
    }
    const next = append ? [...presets, ...entries] : entries;
    if (next.length > MAX_PRESETS) {
      importError(`合并后有 ${next.length} 条，超过 8 条上限。请先减少配方。`);
      return;
    }
    presets = next;
    persist();
    importText.value = '';
    showBackup(false);
    backup.focus();
    notify(`已导入 ${entries.length} 条配方`);
  }
  listen(merge, 'click', () => importPresets(true));
  listen(replace, 'click', () => importPresets(false));
  listen(doc, 'click', event => {
    if (!popover.hidden && !actions.contains(event.target) && !event.composedPath().includes(popover)) showPresets(false);
  });
  let expanded = false;
  function setExpanded(active) {
    expanded = active;
    preview.setAttribute('data-expanded', String(active));
    expand.title = active ? '退出放大' : '放大预览';
    expand.setAttribute('aria-label', expand.title);
    expand.replaceChildren(icon(active ? 'shrink' : 'expand'));
  }
  listen(doc, 'keydown', event => {
    if (event.key !== 'Escape') return;
    if (!popover.hidden) { showPresets(false); library.focus(); }
    if (expanded) { setExpanded(false); expand.focus(); }
  });
  listen(expand, 'click', () => setExpanded(!expanded));
  listen(mirror, 'click', () => update({ flipX: !config.flipX }));
  listen(invert, 'click', () => update({ position: config.position === 'top' ? 'bottom' : 'top' }));
  listen(random, 'click', () => {
    const seed = Math.floor(Math.random() * 1000000);
    update({ seed: seed === config.seed ? seed + 1 : seed });
  });
  listen(gradient, 'click', () => update({ gradient: !config.gradient }));
  listen(reset, 'click', () => update(normalizeWaveConfig()));

  async function copyText(text, success) {
    const copied = await writeClipboard(api, doc, view, text);
    if (disposed) return;
    if (copied) return notify(success);
    const selection = view.getSelection?.();
    if (selection && doc.createRange) {
      const range = doc.createRange();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    notify('无法访问剪贴板，请手动复制代码。', 'error');
  }
  listen(copy, 'click', () => copyText(source, '代码已复制'));
  function revoke(url) {
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    view.URL.revokeObjectURL(url);
  }
  function downloadFile(text, mime, filename, container = app) {
    const link = element('a');
    let url;
    try {
      if (!view.URL?.revokeObjectURL || !view.Blob || !('download' in link)) throw new Error('Download unavailable');
      url = view.URL.createObjectURL(new view.Blob([text], { type: `${mime};charset=utf-8` }));
      link.href = url;
      link.download = filename;
      link.hidden = true;
      // Keep the synthetic click within the initiating panel's outside-click boundary.
      container.appendChild(link);
      link.click();
      downloads.set(url, setTimeout(() => revoke(url), 1000));
      return true;
    } catch {
      if (url) revoke(url);
      return false;
    } finally {
      link.remove();
    }
  }
  listen(download, 'click', () => {
    if (downloadFile(svgSource, 'image/svg+xml', `wave-${config.style}-${config.seed}.svg`)) return;
    format = 'svg';
    renderCode();
    void copyText(svgSource, '下载不可用，已复制 SVG 源码。');
  });
  update({});

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(toastTimer);
      for (const url of downloads.keys()) revoke(url);
      for (const remove of cleanups) remove();
      app.remove();
      releaseStyles();
    },
  };
}
