import {
  BUILTIN_ICON_PRESETS, buildStandaloneSvg, buildSvgSprite, formatCssBackgroundSnippet,
  importSvgIcons, parseSvgDimensions, toSvgDataUri,
} from './svg-core.mjs';
import { injectSvgStyles } from './svg-styles.mjs';

const PREFS_KEY = 'svg-icon-previewer:settings';
const memory = new WeakMap();
const backgrounds = { checker: '棋盘格', light: '浅色', dark: '深色' };
const colors = new Map([
  ['currentColor', '当前色'], ['#008568', '翡翠绿'], ['#3478ea', '冰蓝'],
  ['#94a3b8', '冷银'], ['#f59e0b', '暖琥珀'],
]);
const strokeWidths = [1.5, 2, 2.5];

function preferences(api, view, root) {
  const stores = [];
  function addStore(store) {
    if (store?.get && store?.set) {
      stores.push([() => store.get(PREFS_KEY), v => store.set(PREFS_KEY, v)]);
    } else if (store?.getItem && store?.setItem) {
      stores.push([() => store.getItem(PREFS_KEY), v => store.setItem(PREFS_KEY, JSON.stringify(v))]);
    }
  }
  try { addStore(api.storage); } catch { /* 宿主可能禁用存储 */ }
  try { addStore(view.localStorage); } catch { /* 隐私模式 */ }
  stores.push([() => memory.get(root), v => memory.set(root, v)]);
  return {
    async read() {
      for (const [get] of stores) {
        try {
          const raw = await get();
          const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (value && typeof value === 'object') return value;
        } catch { /* 尝试下一级 */ }
      }
    },
    async write(value) {
      for (const [, set] of stores) {
        try { await set(value); return; } catch { /* 尝试下一级 */ }
      }
    },
  };
}

async function writeClipboard(api, view, text) {
  for (const source of [() => api.clipboard, () => view.navigator?.clipboard]) {
    try {
      const clipboard = source();
      if (typeof clipboard === 'function') await clipboard(text);
      else if (clipboard?.writeText) await clipboard.writeText(text);
      else if (clipboard?.copy) await clipboard.copy(text);
      else continue;
      return true;
    } catch { /* 宿主拒绝时继续尝试浏览器剪贴板 */ }
  }
  return false;
}

// 工具栏的静态矢量蒙版使用固定路径，不接收用户输入。
const glyphs = {
  logo: 'M12 2 2 7l10 5 10-5Z M2 12l10 5 10-5 M2 17l10 5 10-5',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z m-3.6 9.5 2.4 2.4 4.8-5',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
  download: 'M12 3v13m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  folder: 'M2 7V5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z M16 16l5 5',
  check: 'm5 12 4.5 4.5L19 7',
  copy: 'M9 9h12v12H9z M15 5V3H3v12h2',
  link: 'm9 15 6-6m-6 0 4.4-4.4a4.25 4.25 0 0 1 6 6L15 15m0 0-4.4 4.4a4.25 4.25 0 0 1-6-6L9 9',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  moon: 'M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10Z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
};
const masks = Object.fromEntries(Object.entries(glyphs).map(([name, path]) => [name,
  toSvgDataUri(buildStandaloneSvg({ innerMarkup: `<path d="${path}"/>` }, { strokeWidth: name === 'check' ? 3 : 1.9 })),
]));

export function mount(root, api = {}) {
  const doc = root.ownerDocument || globalThis.document;
  const view = doc.defaultView || globalThis;
  const releaseStyles = injectSvgStyles(doc);
  const store = preferences(api, view, root);
  const prefs = { size: 40, background: 'checker', color: '#008568', strokeWidth: 2, theme: 'auto' };
  const disposers = [];
  let disposed = false;
  let custom = [];
  let isCustom = false;
  let tuneCustom = false;
  let selected = null;
  let visible = [];
  let toastTimer;
  let edited = false;
  let saving = false;
  let dirty = false;

  // 串行合并滑块的连续写入，避免较慢的异步存储覆盖新值。
  async function save() {
    edited = dirty = true;
    if (saving) return;
    saving = true;
    while (dirty) {
      dirty = false;
      await store.write({ ...prefs });
    }
    saving = false;
  }

  function on(target, type, fn) {
    target.addEventListener(type, fn);
    disposers.push(() => target.removeEventListener(type, fn));
  }
  function add(parent, tag, className, text) {
    const el = doc.createElement(tag);
    el.className = className;
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function glyph(parent, name) {
    const icon = add(parent, 'span', `sip-glyph sip-${name}-icon`);
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('style', `--sip-mask: url("${masks[name]}")`);
  }
  function button(parent, css, label, icon, click) {
    const el = add(parent, 'button', `sip-button ${css}`);
    el.type = 'button';
    if (icon) glyph(el, icon);
    if (label) add(el, 'span', 'sip-label', label);
    if (click) on(el, 'click', click);
    return el;
  }
  function label(el, value) {
    el.setAttribute('aria-label', value);
    el.title = value;
  }
  function pressed(el, active) {
    el.setAttribute('aria-pressed', String(active));
  }
  function previewImage(parent) {
    const img = add(parent, 'img', 'sip-image');
    img.alt = '';
    img.draggable = false;
    return img;
  }

  const app = add(root, 'section', 'sip');
  app.setAttribute('aria-label', 'SVG 图标工作台');
  const header = add(add(app, 'header', 'sip-header'), 'div', 'sip-wrap sip-bar');
  glyph(add(header, 'div', 'sip-brand'), 'logo');
  add(header, 'h1', 'sip-title', 'SVG 图标工作台');
  const local = add(header, 'div', 'sip-local');
  glyph(local, 'shield');
  add(local, 'span', '', '本地安全处理');
  const theme = button(header, 'sip-theme', '', 'moon', () => {
    const dark = view.getComputedStyle?.(app).colorScheme === 'dark' || prefs.theme === 'dark';
    prefs.theme = dark ? 'light' : 'dark';
    app.setAttribute('data-appearance', prefs.theme);
    save();
  });
  glyph(theme, 'sun');
  label(theme, '切换浅色或深色主题');
  button(header, 'sip-primary sip-import', '导入 SVG', 'upload', () => {
    showSource(true);
    editor.focus();
  });

  const work = add(app, 'div', 'sip-wrap sip-work');
  const library = add(work, 'section', 'sip-panel sip-library');
  const top = add(library, 'div', 'sip-top');
  const tabs = add(top, 'div', 'sip-tabs');
  const builtinTab = button(tabs, 'sip-tab', '内置图标', 'grid', () => showSource(false));
  add(builtinTab, 'span', 'sip-count', BUILTIN_ICON_PRESETS.length);
  const customTab = button(tabs, 'sip-tab', '自定义', 'folder', () => showSource(true));
  const customCount = add(customTab, 'span', 'sip-count', 0);
  const searchBox = add(top, 'label', 'sip-search-box');
  glyph(searchBox, 'search');
  const search = add(searchBox, 'input', 'sip-search');
  search.type = 'search';
  search.placeholder = '搜索图标…';
  search.setAttribute('aria-label', '搜索图标');
  add(searchBox, 'kbd', 'sip-key', '/');

  const importer = add(library, 'div', 'sip-importer');
  const editor = add(importer, 'textarea', 'sip-editor');
  editor.rows = 4;
  editor.spellcheck = false;
  editor.placeholder = '在这里粘贴 <svg> 或包含 <symbol> 的 SVG 雪碧图…';
  editor.setAttribute('aria-label', 'SVG 源码');
  const report = add(importer, 'div', 'sip-report');
  report.setAttribute('role', 'status');
  glyph(report, 'shield');
  const stats = add(report, 'span', 'sip-stats', '实时清洗，源码仅保留在当前工作台');
  button(report, 'sip-clear', '清空', '', () => {
    editor.value = '';
    parseInput();
    editor.focus();
  });

  const controls = add(library, 'div', 'sip-controls');
  const sizing = add(controls, 'label', 'sip-sizing');
  add(sizing, 'span', '', '预览尺寸');
  const slider = add(sizing, 'input', 'sip-range');
  slider.type = 'range';
  slider.min = '16';
  slider.max = '96';
  slider.setAttribute('aria-label', '预览尺寸');
  const sizeOutput = add(sizing, 'output', 'sip-size');
  const canvas = add(controls, 'div', 'sip-backgrounds');
  add(canvas, 'span', '', '画布底色');
  const swatches = [];
  for (const [key, name] of Object.entries(backgrounds)) {
    const el = button(canvas, 'sip-swatch', '', '', () => {
      prefs.background = key;
      applyCanvas();
      save();
    });
    el.setAttribute('data-bg', key);
    label(el, name + '背景');
    add(el, 'span', 'sip-canvas');
    swatches.push([key, el]);
  }
  const grid = add(library, 'div', 'sip-grid');
  const empty = add(library, 'div', 'sip-empty');
  glyph(empty, 'search');
  const emptyText = add(empty, 'p', '');
  const footer = add(library, 'div', 'sip-footer');
  const matches = add(footer, 'span', 'sip-matches');
  const merge = button(footer, 'sip-merge', '复制合并雪碧图', 'logo', () => copy('sprite'));

  const panel = add(work, 'aside', 'sip-panel sip-info');
  const heading = add(panel, 'div', 'sip-heading');
  add(heading, 'h2', 'sip-subtitle', '图标详情');
  const download = add(heading, 'a', 'sip-download');
  glyph(download, 'download');
  add(download, 'span', '', '下载 SVG');
  const detail = add(panel, 'div', 'sip-detail');
  const stage = add(detail, 'div', 'sip-stage sip-canvas');
  const large = previewImage(stage);
  const meta = add(detail, 'div', 'sip-meta');
  const name = add(meta, 'strong', 'sip-name');
  const dimensions = add(meta, 'span', 'sip-dimensions');
  const tuning = add(detail, 'div', 'sip-tuning');
  const palette = add(tuning, 'div', 'sip-palette');
  add(palette, 'span', '', '描边颜色');
  const dots = [];
  for (const [hex, title] of colors) {
    const dot = button(palette, 'sip-dot', '', 'check', () => setStroke('color', hex));
    dot.setAttribute('style', `--sip-dot: ${hex === 'currentColor' ? '#253039' : hex}`);
    label(dot, title + ' ' + hex);
    dots.push([hex, dot]);
  }
  const weight = add(tuning, 'div', 'sip-weight');
  add(weight, 'span', '', '描边粗细');
  const widths = add(weight, 'div', 'sip-widths');
  const widthButtons = strokeWidths.map(width => {
    const item = button(widths, 'sip-width', String(width), '', () => setStroke('strokeWidth', width));
    label(item, `描边粗细 ${width}`);
    return item;
  });
  const original = add(tuning, 'div', 'sip-original');
  const box = add(original, 'span', 'sip-box');
  const reset = button(original, 'sip-reset', '还原描边', '', () => {
    tuneCustom = false;
    renderGrid();
  });
  const actions = add(detail, 'div', 'sip-actions');
  button(actions, 'sip-primary', '复制独立 SVG', 'copy', () => copy('svg'));
  button(actions, 'sip-secondary', '复制 UTF-8 Data URI', 'link', () => copy('uri'));
  button(actions, 'sip-secondary', '复制 CSS 片段', 'code', () => copy('css'));
  const noDetail = add(panel, 'div', 'sip-empty');
  glyph(noDetail, 'grid');
  add(noDetail, 'p', '', '选择一个图标查看详情');
  const toast = add(app, 'div', 'sip-toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;

  function drawingOptions() {
    const tuned = !isCustom || tuneCustom;
    return {
      size: prefs.size, fillColor: isCustom ? 'currentColor' : 'none',
      strokeColor: tuned ? prefs.color : 'none', strokeWidth: tuned ? prefs.strokeWidth : 1,
      overrideStroke: isCustom && tuneCustom,
    };
  }

  function svgFor(icon) {
    return buildStandaloneSvg(icon, drawingOptions());
  }

  async function copy(kind) {
    if (!selected || disposed) return;
    let text, title;
    if (kind === 'sprite') {
      const { sprite, count } = buildSvgSprite(visible, drawingOptions());
      if (!count) return;
      text = sprite;
      title = `合并雪碧图（${count} 个图标）`;
    } else {
      const svg = svgFor(selected);
      const uri = toSvgDataUri(svg);
      text = kind === 'svg' ? svg : kind === 'uri' ? uri : formatCssBackgroundSnippet(uri, prefs.size);
      title = { svg: '独立 SVG', uri: 'UTF-8 Data URI', css: 'CSS 片段' }[kind];
    }
    const ok = await writeClipboard(api, view, text);
    if (disposed) return;
    const msg = ok ? `${title} 已复制` : '复制失败，请检查剪贴板权限。';
    const type = ok ? 'success' : 'error';
    try {
      if (typeof api.toast === 'function') { await api.toast(msg, type); return; }
      if (api.toast?.[type]) { await api.toast[type](msg); return; }
    } catch { /* 回退到插件内提示 */ }
    if (disposed) return;
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2400);
  }

  function showDetail() {
    noDetail.hidden = !!selected;
    detail.hidden = download.hidden = !selected;
    if (!selected) {
      large.removeAttribute('src');
      download.removeAttribute('href');
      return;
    }
    const uri = toSvgDataUri(svgFor(selected));
    large.src = uri;
    download.href = uri;
    download.download = `${selected.id}.svg`;
    name.textContent = name.title = selected.id;
    dimensions.textContent = `${prefs.size} × ${prefs.size} px`;
    const { width, height, aspectRatio } = parseSvgDimensions(selected.viewBox);
    dimensions.title = `原始画框 ${width} × ${height} · 宽高比 ${Number(aspectRatio.toPrecision(4))}`;
    const tuned = !isCustom || tuneCustom;
    for (const [key, el] of dots) pressed(el, tuned && key === prefs.color);
    widthButtons.forEach((el, i) => pressed(el, tuned && strokeWidths[i] === prefs.strokeWidth));
    original.hidden = !isCustom;
    reset.disabled = !tuneCustom;
    box.textContent = `viewBox: ${selected.viewBox}`;
  }

  function renderGrid() {
    const query = search.value.trim().toLowerCase();
    const source = isCustom ? custom : BUILTIN_ICON_PRESETS;
    visible = source.filter(icon => icon.id.toLowerCase().includes(query));
    if (!visible.includes(selected)) selected = visible[0] || null;
    grid.replaceChildren();
    visible.forEach((icon, index) => {
      const tile = button(grid, 'sip-tile');
      tile.setAttribute('data-index', String(index));
      pressed(tile, selected === icon);
      tile.title = icon.id;
      const image = previewImage(add(tile, 'span', 'sip-thumb sip-canvas'));
      image.src = toSvgDataUri(svgFor(icon));
      glyph(tile, 'check');
      add(tile, 'span', 'sip-tile-name', icon.id);
    });
    empty.hidden = !!visible.length;
    emptyText.textContent = isCustom && !source.length ? '粘贴 SVG 后在这里预览' : '没有匹配的图标';
    matches.textContent = query ? `匹配 ${visible.length} / ${source.length} 个图标` : `共 ${visible.length} 个图标`;
    merge.disabled = !visible.length;
    showDetail();
  }

  function showSource(useCustom) {
    isCustom = useCustom;
    pressed(customTab, useCustom);
    pressed(builtinTab, !useCustom);
    importer.hidden = !useCustom;
    search.value = '';
    renderGrid();
  }

  function parseInput() {
    const { icons, warnings, removedCount } = importSvgIcons(editor.value);
    custom = icons;
    tuneCustom = false;
    customCount.textContent = icons.length;
    const note = warnings.find(msg => !msg.startsWith('已剔除'));
    stats.textContent = `已解析 ${icons.length} 个图标 · 已剔除 ${removedCount} 项${note ? ' · ' + note : ''}`;
    stats.title = warnings.join('\n');
    report.setAttribute('data-warning', String(!!warnings.length));
    search.value = '';
    renderGrid();
  }

  function applySize() {
    slider.value = String(prefs.size);
    slider.setAttribute('style', `--sip-progress: ${(prefs.size - 16) / 80 * 100}%`);
    sizeOutput.textContent = `${prefs.size} px`;
    grid.setAttribute('style', `--sip-size: ${prefs.size}px`);
    showDetail();
  }
  function applyCanvas() {
    app.setAttribute('data-bg', prefs.background);
    for (const [key, el] of swatches) pressed(el, key === prefs.background);
  }
  function setStroke(key, value) {
    prefs[key] = value;
    if (isCustom) tuneCustom = true;
    renderGrid();
    save();
  }

  on(editor, 'input', parseInput);
  on(search, 'input', renderGrid);
  on(slider, 'input', () => {
    prefs.size = Math.min(96, Math.max(16, Number(slider.value) || 40));
    applySize();
    save();
  });
  on(grid, 'click', event => {
    const tile = event.target.closest('.sip-tile');
    if (!tile) return;
    selected = visible[Number(tile.getAttribute('data-index'))];
    for (const el of grid.children) pressed(el, el === tile);
    showDetail();
    if (view.getComputedStyle?.(panel).position === 'static') panel.scrollIntoView({ block: 'nearest' });
  });
  on(app, 'keydown', event => {
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && ![editor, search].includes(event.target)) {
      event.preventDefault();
      search.focus();
    }
  });

  app.setAttribute('data-appearance', prefs.theme);
  applyCanvas();
  applySize();
  showSource(false);
  store.read().then(saved => {
    if (disposed || edited || !saved) return;
    if (Number.isInteger(saved.size) && saved.size >= 16 && saved.size <= 96) prefs.size = saved.size;
    if (Object.hasOwn(backgrounds, saved.background)) prefs.background = saved.background;
    if (colors.has(saved.color)) prefs.color = saved.color;
    if (strokeWidths.includes(saved.strokeWidth)) prefs.strokeWidth = saved.strokeWidth;
    if (['light', 'dark'].includes(saved.theme)) prefs.theme = saved.theme;
    app.setAttribute('data-appearance', prefs.theme);
    applySize();
    applyCanvas();
    renderGrid();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of disposers.splice(0)) remove();
      clearTimeout(toastTimer);
      if (app.parentNode === root) root.removeChild(app);
      releaseStyles();
    },
  };
}
