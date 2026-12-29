import {
  HARMONY_MODES, SAVED_LIMIT, THEME_PRESETS, contrastRatio, deserializePalettes, exportCssVars,
  exportPromptTone, generateHarmony, gradeWcag, hslToRgb, normalizeSavedPalettes,
  parseHex, rgbToHex, serializePalettes, simulateColorBlind, suggestTextColor,
} from './palette-core.mjs';
import { injectPaletteStyles } from './palette-styles.mjs';

const STORAGE_KEY = 'color-palette-studio:palettes:v1';
const MODE_NAMES = {
  analogous: '类似色', complementary: '互补色', triadic: '三角配色', split: '分裂互补', monochrome: '单色系',
};
const VISION_NAMES = {
  normal: '正常', protanopia: '红色盲', deuteranopia: '绿色盲', tritanopia: '蓝色盲', achromatopsia: '全色盲',
};
const formatRatio = ratio => `${Math.floor(ratio * 100) / 100}:1`;
const matchingPreset = colors => THEME_PRESETS.find(preset => preset.colors.join() === colors.join());
const ICONS = {
  heart: 'M20.8 4.9a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.3a5.5 5.5 0 0 0 0-7.8Z',
  down: 'm6 9 6 6 6-6',
  shuffle: 'M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2.5 0 4-2 5-4m4-5c1-2 2-3 4-3h3m-3-3 3 3-3 3',
  picker: 'm14 5 4-3 4 4-4 4m-5-5 6 6M14 7 4 17l-1 4 4-1L17 10',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  sparkle: 'M10 4c1 6 2 8 8 9-6 1-7 3-8 9-1-6-2-8-8-9 6-1 7-3 8-9ZM19 2v6m-3-3h6',
  contrast: 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20Zm0 0v20',
  swap: 'M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4',
  link: 'm10 14 4-4m-5 1 5-5a4 4 0 1 1 6 6l-3 3m-2-2-5 5a4 4 0 1 1-6-6l3-3',
  copy: 'M10 9h9q2 0 2 2v8q0 2-2 2h-9q-2 0-2-2v-8q0-2 2-2ZM15 6V5q0-2-2-2H5Q3 3 3 5v8q0 2 2 2h1',
  check: 'm5 12 5 5 9-10',
  close: 'M6 6l12 12M6 18 18 6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7',
};

const memory = new Map();
const readOnlyStores = new WeakSet();
function paletteStorage(api, view) {
  // Property access itself can throw. Resolve each tier only when needed.
  const sources = [() => api.storage, () => view.localStorage, () => memory];
  async function access(json) {
    while (sources.length) {
      let store;
      try {
        store = sources[0]();
        const read = store?.getItem ?? store?.get;
        const write = store?.setItem ?? store?.set;
        if (!readOnlyStores.has(store) && typeof read === 'function' && typeof write === 'function') {
          if (json === undefined) return await read.call(store, STORAGE_KEY);
          if (await write.call(store, STORAGE_KEY, json) !== false) return;
          readOnlyStores.add(store);
        }
      } catch {
        // Avoid reloading a stale, read-only copy when reopening the drawer.
        if (json !== undefined && store) readOnlyStores.add(store);
      }
      sources.shift();
    }
  }
  return {
    async load() {
      const data = await access();
      return Array.isArray(data) ? normalizeSavedPalettes(data) : deserializePalettes(data);
    },
    save: access,
  };
}

async function copyText(api, view, text) {
  for (const getSource of [() => api.clipboard, () => view.navigator.clipboard]) {
    try {
      const source = getSource();
      const write = typeof source === 'function' ? source : source?.writeText ?? source?.copy;
      if (typeof write === 'function' && await write.call(source, text) !== false) return true;
    } catch { /* Try the browser, then offer a manual selection. */ }
  }
  return false;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const storage = paletteStorage(api, view);
  const releaseStyles = injectPaletteStyles(doc);
  let disposed = false;
  let toastTimer;
  let pendingSave = Promise.resolve();
  let saved = [];
  let mode = 'analogous';
  let linked = 'fg';
  const values = { base: '#6654E8', fg: '#6654E8', bg: '#FFFFFF' };
  let colors = generateHarmony(values.base, mode);

  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }

  function svg(tag, attrs) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  }

  function icon(name) {
    const node = svg('svg', {
      viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.9, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
    });
    node.append(svg('path', { d: ICONS[name] }));
    if (name === 'contrast') node.append(svg('path', { d: 'M12 2a10 10 0 0 0 0 20Z', fill: 'currentColor' }));
    return node;
  }

  function logo() {
    const node = svg('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true', class: 'cps-logo' });
    for (const [angle, fill] of [[70, '#FF8265'], [35, '#F6BE45'], [0, '#7060F4']]) {
      node.append(svg('rect', { x: 2, y: 2, width: 13, height: 30, rx: 4, fill, transform: `rotate(${angle} 8.5 25.5)` }));
    }
    node.append(svg('circle', { cx: 8.5, cy: 25.5, r: 2, fill: 'white' }));
    return node;
  }

  function button(action, className, title, ...children) {
    const node = el('button', className, ...children);
    node.type = 'button';
    node.dataset.action = action;
    node.title = title;
    if (!children.some(child => typeof child === 'string')) node.setAttribute('aria-label', title);
    return node;
  }

  function field(key, label) {
    const picker = el('input');
    picker.type = 'color';
    picker.dataset.field = key;
    picker.setAttribute('aria-label', `${label}拾色器`);
    const chip = el('span', 'cps-chip', icon('picker'), picker);
    const input = el('input', 'cps-hex');
    input.type = 'text';
    input.dataset.field = key;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', `${label} HEX`);
    const box = el('div', 'cps-input', chip, input);
    if (key === 'base') return { box, picker, chip, input };
    const link = button('link', 'cps-link', '', icon('link'), '主色');
    link.dataset.key = key;
    link.setAttribute('aria-label', `${label}跟随主色`);
    const caption = el('div', 'cps-row cps-caption', label, link);
    return { box: el('div', 'cps-field', caption, box), picker, chip, input, link };
  }

  const fields = { base: field('base', '主色'), fg: field('fg', '前景色'), bg: field('bg', '背景色') };
  const count = el('span', 'cps-count', '0');
  const folder = button('folder', 'cps-folder', '我的收藏', icon('heart'), '收藏夹', count, icon('down'));
  folder.setAttribute('aria-expanded', 'false');
  const header = el('header', 'cps-row cps-header', el('h2', '', logo(), '配色工作室'), folder);
  const shelf = el('div', 'cps-card cps-shelf');
  shelf.hidden = true;

  const baseRow = el('div', 'cps-row cps-main', el('h3', '', '主色'), fields.base.box,
    button('random', 'cps-random', '随机生成主色', icon('shuffle'), '随机配色'));
  const modes = el('div', 'cps-modes');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '配色方案');
  for (const key of HARMONY_MODES) {
    const tab = button('mode', '', MODE_NAMES[key], MODE_NAMES[key]);
    tab.dataset.mode = key;
    modes.append(tab);
  }
  const presets = el('div', 'cps-presets');
  presets.setAttribute('role', 'group');
  presets.setAttribute('aria-label', '内置色板预设');
  THEME_PRESETS.forEach((preset, index) => {
    const dot = el('span', 'cps-dot');
    dot.style.backgroundColor = preset.baseHex;
    const chip = button('preset', 'cps-preset', preset.description, dot, preset.name);
    chip.dataset.index = index;
    presets.append(chip);
  });

  const vision = el('select');
  vision.title = '仅模拟色板预览，复制、导出和收藏均使用原色';
  for (const [type, name] of Object.entries(VISION_NAMES)) {
    const option = el('option', '', name);
    option.value = type;
    vision.append(option);
  }
  const previewLabel = el('span');
  const previewTools = el('div', 'cps-row cps-tools', previewLabel,
    el('label', '', '色盲模拟', vision));
  const swatches = el('div', 'cps-swatches');
  const saveLabel = el('span', '', '收藏');
  const save = button('save', 'cps-btn cps-save', '收藏配色', icon('heart'), saveLabel);
  save.disabled = true;
  const actions = el('div', 'cps-actions', save,
    button('css', 'cps-btn', '复制 CSS 变量', icon('code'), 'CSS 变量'),
    button('prompt', 'cps-btn', '复制中英文 AI 色调提示词', icon('sparkle'), 'AI 色调'));
  const selection = el('textarea');
  selection.readOnly = true;
  selection.rows = 4;
  selection.setAttribute('aria-label', '手动复制内容');
  const manual = el('div', 'cps-manual', el('div', 'cps-row', '请手动复制以下内容',
    button('close', 'cps-icon', '关闭', icon('close'))), selection);
  manual.hidden = true;
  const palette = el('section', 'cps-card cps-palette', baseRow, modes, presets,
    el('div', '', previewTools, swatches), actions, manual);

  const ratioLabel = el('strong', 'cps-ratio');
  const badge = el('span', 'cps-badge');
  const result = el('div', 'cps-result', ratioLabel, badge);
  result.setAttribute('aria-live', 'polite');
  const contrastHead = el('div', 'cps-row cps-heading', el('h3', '', icon('contrast'), '对比度检查'),
    el('span', 'cps-standard', 'WCAG 2.1'), result);
  const pair = el('div', 'cps-pair', fields.fg.box, button('swap', 'cps-icon cps-swap',
    '互换前景色和背景色', icon('swap')), fields.bg.box);
  const preview = el('div', 'cps-preview', el('span', '', 'Aa'),
    el('div', '', el('strong', '', '山川湖海，日月星辰'), el('p', '', 'The quick brown fox.')));
  const checks = {};
  function check(key, level, threshold) {
    const node = el('span', 'cps-check');
    node.title = `${level} 需要至少 ${threshold}:1`;
    checks[key] = { level, node };
    return node;
  }
  const grades = el('div', 'cps-grades',
    el('div', '', '普通文本', check('aaNormal', 'AA', 4.5), check('aaaNormal', 'AAA', 7)),
    el('div', '', '大号文本', check('aaLarge', 'AA', 3), check('aaaLarge', 'AAA', 4.5)));
  const choiceDot = el('span', 'cps-dot');
  const choiceHex = el('span');
  const suggest = button('suggest', 'cps-btn cps-suggest', '', icon('sparkle'), '一键配好可读文字色',
    el('span', 'cps-choice', choiceDot, choiceHex));
  const contrast = el('section', 'cps-card cps-contrast', contrastHead, pair, preview, grades, suggest);
  contrast.setAttribute('aria-label', 'WCAG 2.1 对比度检查');
  const status = el('span');
  status.setAttribute('role', 'status');
  const studio = el('div', 'cps-studio', el('div', 'cps-shell', header, shelf,
    el('div', 'cps-panels', palette, contrast), el('div', 'cps-toast', status)));
  studio.lang = 'zh-CN';

  async function notify(message) {
    try {
      if (typeof api.toast === 'function') return await api.toast(message);
      if (typeof api.toast?.show === 'function') return await api.toast.show(message);
    } catch { /* The local status also works outside the workbench. */ }
    if (disposed) return;
    status.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { status.textContent = ''; }, 1800);
  }

  async function copy(text, message) {
    const copied = await copyText(api, view, text);
    if (disposed) return;
    manual.hidden = copied;
    if (copied) return notify(message);
    selection.value = text;
    selection.focus();
    selection.select();
  }

  function syncField(key, editing) {
    const { chip, picker, input, link } = fields[key];
    const value = values[key];
    if (input !== editing) input.value = value;
    if (picker !== editing) picker.value = value;
    chip.style.backgroundColor = value;
    chip.style.color = contrastRatio(value, '#FFF') >= 3 ? '#FFF' : '#181820';
    if (link) {
      link.setAttribute('aria-pressed', String(linked === key));
      link.title = linked === key ? '取消跟随主色' : '跟随主色';
    }
  }

  function renderContrast(editing) {
    syncField('fg', editing);
    syncField('bg', editing);
    preview.style.color = values.fg;
    preview.style.backgroundColor = values.bg;
    const ratio = contrastRatio(values.fg, values.bg);
    const grade = gradeWcag(ratio);
    ratioLabel.textContent = formatRatio(ratio);
    badge.textContent = ({ Fail: '未通过', 'AA Large': 'AA 大字' })[grade.badge] ?? grade.badge;
    badge.dataset.tone = grade.aaNormal ? 'pass' : grade.aaLarge ? 'large' : 'fail';
    for (const [key, { node, level }] of Object.entries(checks)) {
      const pass = grade[key];
      node.dataset.tone = pass ? 'pass' : 'fail';
      node.replaceChildren(icon(pass ? 'check' : 'close'), level,
        el('span', 'cps-sr', pass ? '通过' : '未通过'));
    }
    // Around mid-gray neither default passes AA. Black always passes if white fails.
    const choice = suggestTextColor(values.bg) ?? suggestTextColor(values.bg, ['#000000']);
    suggest.dataset.hex = choice.hex;
    choiceHex.textContent = choice.hex;
    choiceDot.style.backgroundColor = choice.hex;
    suggest.title = `应用文字色 ${choice.hex}，对比度 ${formatRatio(choice.ratio)}`;
  }

  const savedIndex = () => saved.findIndex(item => item.colors.join() === colors.join());
  function updateSaveButton() {
    const active = savedIndex() >= 0;
    const label = active ? '取消收藏' : '收藏配色';
    saveLabel.textContent = active ? '已收藏' : '收藏';
    save.title = label;
    save.setAttribute('aria-label', label);
    save.setAttribute('aria-pressed', String(active));
  }

  function paintSwatches() {
    previewLabel.textContent = vision.value === 'normal' ? '色板预览' : '仅预览 · HEX 为原色';
    for (const swatch of swatches.children) {
      swatch.firstElementChild.style.backgroundColor = simulateColorBlind(swatch.dataset.hex, vision.value);
    }
  }

  function renderPalette(editing) {
    syncField('base', editing);
    for (const tab of modes.children) tab.setAttribute('aria-pressed', String(tab.dataset.mode === mode));
    const active = matchingPreset(colors);
    for (const chip of presets.children) {
      chip.setAttribute('aria-pressed', String(THEME_PRESETS[chip.dataset.index] === active));
    }
    swatches.replaceChildren(...colors.map(hex => {
      const sample = el('span', 'cps-sample', icon('copy'));
      if (hex === values.base) sample.classList.add('cps-origin');
      const swatch = button('hex', 'cps-swatch', `复制 ${hex}${hex === values.base ? '（主色）' : ''}`, sample, el('span', '', hex));
      swatch.dataset.hex = hex;
      return swatch;
    }));
    paintSwatches();
    updateSaveButton();
    manual.hidden = true;
  }

  function applyPalette(item) {
    values.base = item.baseHex;
    if (linked) values[linked] = values.base;
    mode = item.mode ?? null;
    colors = item.colors;
    renderPalette();
    renderContrast();
  }

  function setColor(key, value, editing) {
    values[key] = value;
    if (key === 'base') {
      mode ??= 'analogous';
      colors = generateHarmony(value, mode);
      renderPalette(editing);
      if (linked) values[linked] = value;
    } else if (key === linked) {
      linked = null;
    }
    renderContrast(editing);
  }

  function renderShelf() {
    count.textContent = String(saved.length);
    updateSaveButton();
    shelf.replaceChildren();
    if (!saved.length) shelf.append(el('p', '', '还没有收藏。点击配色下方的「收藏」保存方案。'));
    saved.forEach((item, i) => {
      const strip = el('span', 'cps-strip');
      for (const hex of item.colors) {
        const block = el('span');
        block.style.backgroundColor = hex;
        strip.append(block);
      }
      const name = `${MODE_NAMES[item.mode] ?? matchingPreset(item.colors)?.name ?? '配色'} ${item.baseHex}`;
      const load = button('load', 'cps-load', `载入 ${name}`, strip, name);
      const remove = button('remove', 'cps-icon', `删除 ${name}`, icon('trash'));
      load.dataset.index = remove.dataset.index = i;
      shelf.append(el('div', 'cps-row', load, remove));
    });
  }

  function changeSaved(index) {
    const full = saved.length === SAVED_LIMIT;
    if (index >= 0) saved.splice(index, 1);
    else saved = normalizeSavedPalettes([{ baseHex: values.base, mode, colors }, ...saved]);
    renderShelf();
    // Serialize asynchronous host writes in click order, even on rapid toggles.
    const json = serializePalettes(saved);
    pendingSave = pendingSave.then(() => storage.save(json));
    notify(index >= 0 ? '已取消收藏' : full ? '已收藏，已移除最早的一组' : '已加入收藏夹');
  }

  function toggleShelf() {
    shelf.hidden = !shelf.hidden;
    folder.setAttribute('aria-expanded', String(!shelf.hidden));
  }

  function onClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn || !studio.contains(btn) || btn.disabled) return;
    const { action, key, hex, index } = btn.dataset;
    switch (action) {
      case 'random':
        setColor('base', rgbToHex(hslToRgb(Math.random() * 360, 55 + Math.random() * 35, 40 + Math.random() * 25)));
        break;
      case 'mode':
        mode = btn.dataset.mode;
        colors = generateHarmony(values.base, mode);
        renderPalette();
        break;
      case 'preset': applyPalette(THEME_PRESETS[index]); break;
      case 'suggest': setColor('fg', hex); break;
      case 'hex': copy(hex, `已复制 ${hex}`); break;
      case 'css': copy(exportCssVars(colors), '已复制 CSS 变量'); break;
      case 'prompt': copy(exportPromptTone(colors), '已复制中英文色调提示词'); break;
      case 'close': manual.hidden = true; break;
      case 'link':
        linked = linked === key ? null : key;
        if (linked) values[key] = values.base;
        renderContrast();
        break;
      case 'swap':
        [values.fg, values.bg] = [values.bg, values.fg];
        if (linked) linked = linked === 'fg' ? 'bg' : 'fg';
        renderContrast();
        break;
      case 'folder': toggleShelf(); break;
      case 'save': changeSaved(savedIndex()); break;
      case 'remove':
        changeSaved(Number(index));
        (shelf.children[index]?.lastElementChild ?? folder).focus();
        break;
      case 'load':
        applyPalette(saved[index]);
        toggleShelf();
        folder.focus();
        break;
    }
  }

  function onInput({ target, type }) {
    if (target === vision) {
      if (type === 'change') paintSwatches();
      return;
    }
    const key = target.dataset.field;
    if (!key) return;
    const value = rgbToHex(parseHex(target.value));
    if (value && value !== values[key]) setColor(key, value, target);
  }

  function onBlur({ target }) {
    if (!target.classList.contains('cps-hex')) return;
    if (!parseHex(target.value)) notify('请输入 3 位或 6 位 HEX 颜色');
    target.value = values[target.dataset.field];
  }

  function onKey(event) {
    if (!event.target.classList.contains('cps-hex')) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.target.blur();
    }
  }

  const listeners = { click: onClick, input: onInput, change: onInput, focusout: onBlur, keydown: onKey };
  for (const [type, handler] of Object.entries(listeners)) studio.addEventListener(type, handler);
  renderPalette();
  renderContrast();
  renderShelf();
  root.append(studio);
  storage.load().then(items => {
    if (disposed) return;
    saved = items;
    save.disabled = false;
    renderShelf();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(toastTimer);
      for (const [type, handler] of Object.entries(listeners)) studio.removeEventListener(type, handler);
      studio.remove();
      releaseStyles();
    },
  };
}
