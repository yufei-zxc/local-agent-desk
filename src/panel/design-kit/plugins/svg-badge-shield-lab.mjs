import {
  BADGE_ICONS, BADGE_PALETTES, BADGE_PRESETS, BADGE_STYLES, TEXT_LIMIT, TRAY_LIMIT,
  badgeRowSvgTree, badgeSvgTree, deserializeBadgeTray, exportBadgeRowSvg, exportBadgeSnippet,
  exportBadgeSvg, normalizeBadgeConfig, normalizeHex, serializeBadgeTray,
} from './badge-core.mjs';
import { injectBadgeStyles } from './badge-styles.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TRAY_KEY = 'svg-badge-shield-lab:tray:v1';
const memory = new WeakMap();

const paths = {
  logo: 'M4 5.5 12 2l8 3.5v5.2c0 5.6-4.1 9.4-8 11.1-3.9-1.7-8-5.5-8-11.1ZM8.3 11.4l2.6 2.6 5.2-5.4',
  monitor: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM12 18v3m-4 0h8',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.8 14.4A9.3 9.3 0 0 1 9.6 3.2 9.4 9.4 0 1 0 20.8 14.4Z',
  grid: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  sliders: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4v4m10 2v4M7 16v4',
  reset: 'M3 4v6h6M4 10a8.5 8.5 0 1 1 .8 6',
  eye: 'M2 12Q6 4.5 12 4.5T22 12Q18 19.5 12 19.5T2 12ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0Z',
  plus: 'M12 5v14M5 12h14',
  code: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  copy: 'M10 9h9q2 0 2 2v8q0 2-2 2h-9q-2 0-2-2v-8q0-2 2-2ZM4 15q-1 0-1-2V5q0-2 2-2h8q2 0 2 2',
  markdown: 'M2 5h20v14H2ZM6 15V9l3 4 3-4v6m5-6v6m-2-2 2 2 2-2',
  tray: 'M3 14l3.3-10h11.4L21 14v5q0 1-1 1H4q-1 0-1-1ZM3 14h5l1.5 2h5l1.5-2h5',
  none: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM6 6l12 12',
  save: 'm4 12 5 5L20 6',
  up: 'M12 20V4m-6 6 6-6 6 6',
  down: 'M12 4v16m-6-6 6 6 6-6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
};
const iconNames = { check: '对勾', code: '代码', star: '星标', shield: '盾牌', leaf: '叶片', bolt: '闪电', lock: '锁', heart: '爱心' };

function makeStore(api, doc, win) {
  const backends = [];
  for (const getStorage of [() => api.storage, () => win.localStorage]) {
    try {
      const storage = getStorage();
      const get = storage?.getItem ?? storage?.get;
      const set = storage?.setItem ?? storage?.set;
      if (typeof get === 'function' && typeof set === 'function') {
        backends.push({ read: () => get.call(storage, TRAY_KEY), write: data => set.call(storage, TRAY_KEY, data) });
      }
    } catch { /* Access to storage itself may be denied. */ }
  }
  backends.push({ read: () => memory.get(doc), write: data => memory.set(doc, data) });

  let active = 0;
  let writing = false;
  let pending;
  // Serialize asynchronous writes; a fast reorder must not lose to an older save.
  async function write(list) {
    pending = serializeBadgeTray(list);
    if (writing) return;
    writing = true;
    while (pending !== undefined) {
      const data = pending;
      pending = undefined;
      for (let i = active; i < backends.length; i++) {
        try {
          const result = backends[i].write(data);
          const saved = result?.then ? await result : result;
          if (saved === false) continue;
          active = i;
          break;
        } catch { /* Try the next available backend. */ }
      }
    }
    writing = false;
  }

  async function restore(apply) {
    let data;
    for (let i = 0; i < backends.length; i++) {
      try {
        const result = backends[i].read();
        data = result?.then ? await result : result;
        if (data != null) break;
      } catch {
        if (active === i) active++;
      }
    }
    if (data != null) apply(deserializeBadgeTray(data));
  }
  return { restore, write };
}

function svgElement(doc, tag, attrs) {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  return el;
}

function draw(doc, tree) {
  const el = svgElement(doc, tree.tag, tree.attrs);
  for (const child of tree.children) {
    if (typeof child === 'string') el.textContent = child;
    else el.append(draw(doc, child));
  }
  return el;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const releaseStyles = injectBadgeStyles(doc);
  const store = makeStore(api, doc, win);
  const listeners = [];
  const rowListeners = [];
  const downloads = new Map();
  let disposed = false;
  let statusTimer;
  let current = normalizeBadgeConfig(BADGE_PRESETS[0]);
  let tray = [];
  let clearedTray = null;
  let trayChanged = false;
  let editing = -1;
  let format = 'svg';
  let zoom = 2;
  let theme = 0;

  function el(tag, cls, text) {
    const item = doc.createElement(tag);
    if (cls) item.className = `sbl-${cls}`;
    if (text != null) item.textContent = text;
    return item;
  }

  function icon(name, badge = false) {
    const size = badge ? 16 : 24;
    const svg = svgElement(doc, 'svg', {
      viewBox: `0 0 ${size} ${size}`, width: 18, height: 18, fill: 'none', stroke: 'currentColor',
      'stroke-width': badge ? 1.55 : 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      'aria-hidden': 'true', focusable: 'false', class: 'sbl-icon',
    });
    svg.append(svgElement(doc, 'path', { d: badge ? BADGE_ICONS[name] : paths[name] }));
    return svg;
  }

  function listen(target, event, handler, scope = listeners) {
    target.addEventListener(event, handler);
    scope.push(() => target.removeEventListener(event, handler));
  }

  function button(cls, label, fn, scope) {
    const btn = el('button', cls);
    btn.type = 'button';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    listen(btn, 'click', fn, scope);
    return btn;
  }

  function action(id, label, symbol, fn, cls = 'action') {
    const btn = button(cls, label, fn);
    btn.setAttribute('data-action', id);
    btn.append(icon(symbol), el('span', '', label));
    return btn;
  }

  const selects = [];
  function choice(group, key, id, label, fn, selected) {
    const btn = button('choice', label, fn);
    btn.setAttribute(`data-${key}`, id);
    selects.push(() => btn.setAttribute('aria-pressed', String(selected())));
    group.append(btn);
    return btn;
  }

  function heading(symbol, text) {
    const h = el('h2', 'heading');
    h.append(icon(symbol), el('span', '', text));
    return h;
  }

  function bar(...items) {
    const row = el('div', 'bar');
    row.append(...items);
    return row;
  }

  function caption(text, english) {
    const label = el('span', 'caption', text);
    label.append(el('span', 'english', english));
    return label;
  }

  const app = el('div', 'app');
  const page = el('div', 'page');
  const status = el('div', 'status');
  status.setAttribute('role', 'status');
  status.hidden = true;
  app.append(page, status);

  function notify(text) {
    if (disposed) return;
    if (typeof api.toast === 'function') {
      try { api.toast(text); return; } catch { /* Use the local live region. */ }
    }
    clearTimeout(statusTimer);
    status.hidden = false;
    status.textContent = text;
    statusTimer = setTimeout(() => { status.hidden = true; }, 2400);
  }

  const header = el('header', 'header');
  const brand = el('div', 'brand');
  const mark = el('span', 'mark');
  mark.append(icon('logo'));
  const title = el('h1', 'title', '徽标工坊');
  title.append(el('span', 'subtitle', 'Badge Shield Lab'));
  brand.append(mark, title, el('span', 'milestone', '#70'));
  const themes = [['auto', 'monitor', '跟随系统'], ['light', 'sun', '浅色'], ['dark', 'moon', '深色']];
  const themeButton = button('theme', '切换主题', () => {
    theme = (theme + 1) % themes.length;
    setTheme();
  });
  themeButton.setAttribute('data-action', 'theme');
  function setTheme() {
    const [mode, symbol, name] = themes[theme];
    app.setAttribute('data-mode', mode);
    themeButton.replaceChildren(icon(symbol));
    themeButton.title = `切换主题 · 当前${name}`;
    themeButton.setAttribute('aria-label', themeButton.title);
  }
  setTheme();
  header.append(brand, bar(el('span', 'offline', '离线就绪'), themeButton));

  const presets = el('section', 'presets');
  const quick = heading('grid', '快速预设');
  quick.append(el('span', 'eyebrow', 'PRESETS'));
  const presetGrid = el('div', 'preset-grid');
  BADGE_PRESETS.forEach((preset, i) => {
    const data = normalizeBadgeConfig(preset);
    const btn = choice(presetGrid, 'preset', i, `${preset.label} ${preset.value}`,
      () => load(data), () => Object.keys(data).every(key => current[key] === data[key]));
    btn.append(draw(doc, badgeSvgTree(data)));
  });
  presets.append(quick, presetGrid);

  const editor = el('section', 'editor');
  const editHeading = heading('sliders', '徽标编辑');
  const editIndex = el('span', 'count');
  editHeading.append(editIndex);
  const reset = action('reset', '重置', 'reset', () => {
    editing = -1;
    load(BADGE_PRESETS[0]);
  }, 'plain');
  editor.append(bar(editHeading, reset));

  const inputs = {};
  const pickers = {};
  function field(key, name, english, color = false) {
    const label = el(color ? 'div' : 'label', 'field');
    const box = el('span', 'input-box');
    const input = el('input', 'input');
    inputs[key] = input;
    input.type = 'text';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.maxLength = color ? 7 : TEXT_LIMIT * 2; // UTF-16, including astral code points
    input.setAttribute('data-field', key);
    input.setAttribute('aria-label', name);
    input.placeholder = color ? '#RRGGBB' : name;
    if (color) {
      const picker = el('input', 'picker');
      picker.type = 'color';
      picker.setAttribute('aria-label', `选择${name}`);
      pickers[key] = picker;
      listen(picker, 'input', () => {
        current[key] = normalizeHex(picker.value, current[key]);
        refresh(true);
      });
      box.append(picker);
    }
    listen(input, 'input', event => {
      if (color) {
        const value = normalizeHex(input.value);
        input.setAttribute('aria-invalid', String(!value));
        if (!value) return;
        current[key] = value;
      } else {
        if (!event.isComposing && input.value.length > TEXT_LIMIT) {
          input.value = Array.from(input.value).slice(0, TEXT_LIMIT).join('');
        }
        current = normalizeBadgeConfig({ ...current, [key]: input.value });
      }
      refresh();
    });
    listen(input, 'blur', () => {
      if (color && !normalizeHex(input.value)) notify('请输入 #RGB 或 #RRGGBB 颜色值');
      input.value = color ? current[key].toUpperCase() : current[key];
      input.removeAttribute('aria-invalid');
    });
    box.append(input);
    label.append(caption(name, english), box);
    return label;
  }

  function pair(...fields) {
    const row = el('div', 'pair');
    row.append(...fields);
    editor.append(row);
  }
  pair(field('label', '标签', 'Label'), field('value', '数值', 'Value'));

  function options(cls, name, english, info) {
    const group = el('div', 'field');
    const grid = el('div', cls);
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', name);
    const title = caption(name, english);
    group.append(info ? bar(title, info) : title, grid);
    editor.append(group);
    return grid;
  }

  const icons = options('icons', '图标', 'Icon');
  for (const id of ['', ...Object.keys(BADGE_ICONS)]) {
    const btn = choice(icons, 'icon', id, id ? `${iconNames[id]} · ${id}` : '无图标',
      () => load({ ...current, icon: id }), () => current.icon === id);
    btn.append(id ? icon(id, true) : icon('none'));
  }

  const styles = options('styles', '风格', 'Style');
  for (const { id, name } of BADGE_STYLES) {
    const btn = choice(styles, 'style', id, name,
      () => load({ ...current, style: id }), () => current.style === id);
    btn.append(el('span', 'sample'), el('span', '', name));
  }

  const paletteName = el('span', 'palette-name');
  const palettes = options('palettes', '配色', 'Palette', paletteName);
  for (const { id, name, primary, secondary } of BADGE_PALETTES) {
    const btn = choice(palettes, 'palette', id, name,
      () => load({ ...current, palette: id, primary, secondary }), () => current.palette === id &&
        current.primary === primary && current.secondary === secondary);
    const swatch = el('span', 'swatch');
    swatch.style.setProperty('--sbl-primary', primary);
    swatch.style.setProperty('--sbl-secondary', secondary);
    swatch.append(icon('save'));
    btn.append(swatch);
  }
  pair(field('primary', '主色', 'Value', true), field('secondary', '辅色', 'Label', true));

  const preview = el('section', 'preview');
  const previewTitle = heading('eye', '实时预览');
  const size = el('span', 'size');
  previewTitle.append(size);
  const scales = el('div', 'segments');
  for (const n of [1, 2, 3]) {
    const btn = choice(scales, 'zoom', n, `预览 ${n} 倍`, () => { zoom = n; refresh(); }, () => zoom === n);
    btn.textContent = `${n}×`;
  }
  const add = action('add', '加入托盘', 'plus', () => {
    if (editing < 0 && tray.length === TRAY_LIMIT) return;
    const updating = editing >= 0;
    if (updating) tray[editing] = { ...current };
    else tray.push({ ...current });
    editing = -1;
    commit();
    notify(updating ? '已保存修改' : '已加入徽标托盘');
  }, 'primary');
  const cancel = button('plain', '取消编辑', () => { editing = -1; refresh(); });
  cancel.textContent = '取消';
  const canvas = el('div', 'canvas');
  const screens = ['浅色 README', 'GitHub Dark'].map((name, i) => {
    const panel = el('div', i ? 'night' : 'day');
    const label = el('span', 'background');
    label.append(icon(i ? 'moon' : 'sun'), el('span', '', name));
    const screen = el('div', 'screen');
    panel.append(label, screen);
    canvas.append(panel);
    return screen;
  });
  preview.append(bar(previewTitle, bar(scales, cancel, add)), canvas);

  const output = el('section', 'output');
  const formats = el('div', 'segments');
  const code = el('pre', 'code');
  code.tabIndex = 0;
  code.setAttribute('aria-label', '可复制的导出代码');
  for (const [id, name] of [['svg', 'SVG 源码'], ['markdown', 'Markdown'], ['html', 'HTML']]) {
    const btn = choice(formats, 'format', id, name, () => { format = id; refresh(); }, () => format === id);
    btn.textContent = name;
  }
  const downloadOne = action('download', '下载 SVG', 'download', () => download(exportBadgeSvg(current), 'badge.svg'));
  const copy = action('copy', '复制', 'copy', () => copySnippet(format), 'primary');
  const copyMarkdown = action('copy-markdown', '复制 Markdown', 'markdown', () => copySnippet('markdown'), 'plain');
  output.append(bar(bar(heading('code', '导出代码'), formats), bar(copyMarkdown, downloadOne, copy)), code);

  const shelf = el('section', 'tray');
  const trayTitle = heading('tray', '徽标托盘');
  const count = el('span', 'count');
  trayTitle.append(count);
  const downloadAll = action('download-row', '导出条带 SVG', 'download', () => {
    if (tray.length) download(exportBadgeRowSvg(tray), 'badge-row.svg');
  });
  const clear = action('clear', '清空合集条带', 'trash', () => {
    if (!tray.length) return;
    clearedTray = tray;
    tray = [];
    editing = -1;
    commit();
    undo.focus();
  }, 'plain');
  const undo = action('undo-clear', '撤回清空', 'reset', () => {
    if (!clearedTray) return;
    tray = clearedTray;
    commit();
    clear.focus();
    notify('已恢复徽标托盘');
  });
  const strip = el('div', 'strip');
  const list = el('ol', 'list');
  shelf.append(bar(trayTitle, bar(clear, downloadAll)), strip, list);
  const workspace = el('div', 'workspace');
  workspace.append(editor, preview, output);
  page.append(header, presets, workspace, shelf);
  root.append(app);

  function load(config) {
    current = normalizeBadgeConfig(config);
    refresh(true);
  }

  function showCode() {
    const text = exportBadgeSnippet(current, format);
    code.replaceChildren();
    // Highlight only the literal source. Tokens never become markup.
    if (format === 'markdown') code.textContent = text;
    else {
      let index = 0;
      for (const m of text.matchAll(/<\/?[\w-]+|[\w:-]+(?==")|"[^"]*"|\/?>/g)) {
        const token = m[0];
        const cls = token.startsWith('"') ? 'literal' : /[<>]/.test(token) ? 'tag' : 'attr';
        code.append(text.slice(index, m.index), el('span', cls, token));
        index = m.index + token.length;
      }
      code.append(text.slice(index));
    }
    code.scrollTop = 0;
  }

  function refresh(sync = false) {
    if (sync) {
      for (const [key, input] of Object.entries(inputs)) {
        input.value = pickers[key] ? current[key].toUpperCase() : current[key];
        input.removeAttribute('aria-invalid');
      }
    }
    for (const [key, picker] of Object.entries(pickers)) picker.value = current[key];
    for (const update of selects) update();
    const match = BADGE_PALETTES.find(p => p.id === current.palette && p.primary === current.primary && p.secondary === current.secondary);
    paletteName.textContent = match?.name ?? '自定义';
    const tree = badgeSvgTree(current);
    const { width, height } = tree.attrs;
    size.textContent = `${width} × ${height} px`;
    for (const screen of screens) {
      const svg = draw(doc, tree);
      svg.setAttribute('width', String(width * zoom));
      svg.setAttribute('height', String(height * zoom));
      screen.replaceChildren(svg);
    }
    editIndex.hidden = editing < 0;
    editIndex.textContent = `#${editing + 1}`;
    cancel.hidden = editing < 0;
    const label = editing >= 0 ? '保存修改' : '加入托盘';
    add.disabled = editing < 0 && tray.length >= TRAY_LIMIT;
    add.title = add.disabled ? '托盘已满（最多 8 枚）' : label;
    add.setAttribute('aria-label', add.title);
    add.replaceChildren(icon(editing >= 0 ? 'save' : 'plus'), el('span', '', label));
    showCode();
  }

  function renderTray() {
    for (const off of rowListeners.splice(0)) off();
    count.textContent = `${tray.length} / ${TRAY_LIMIT}`;
    downloadAll.disabled = !tray.length;
    clear.disabled = !tray.length;
    strip.replaceChildren();
    list.replaceChildren();
    if (!tray.length) {
      if (clearedTray) strip.append(el('span', '', `已清空 ${clearedTray.length} 枚徽标`), undo);
      else strip.append(el('span', '', '点击「加入托盘」，将多枚徽标合并为一张 SVG'));
      return;
    }
    strip.append(draw(doc, badgeRowSvgTree(tray)));
    tray.forEach((item, i) => {
      const row = el('li', 'row');
      const edit = button('edit', `编辑第 ${i + 1} 枚徽标`, () => {
        editing = i;
        load(item);
        inputs.label.focus();
      }, rowListeners);
      edit.append(el('span', 'index', String(i + 1).padStart(2, '0')), draw(doc, badgeSvgTree(item)));
      function control(action, label, fn, disabled = false) {
        const btn = button('control', `${label}第 ${i + 1} 枚徽标`, fn, rowListeners);
        btn.setAttribute('data-action', action);
        btn.append(icon(action));
        btn.disabled = disabled;
        return btn;
      }
      function move(to) {
        [tray[i], tray[to]] = [tray[to], tray[i]];
        if (editing === i) editing = to;
        else if (editing === to) editing = i;
        commit();
      }
      row.append(edit, control('up', '上移', () => move(i - 1), i === 0),
        control('down', '下移', () => move(i + 1), i === tray.length - 1),
        control('trash', '删除', () => {
          tray.splice(i, 1);
          if (editing === i) editing = -1;
          else if (editing > i) editing--;
          commit();
        }));
      list.append(row);
    });
  }

  function commit() {
    trayChanged = true;
    if (tray.length) clearedTray = null;
    void store.write(tray);
    renderTray();
    refresh();
  }

  async function copySnippet(target) {
    const text = exportBadgeSnippet(current, target);
    for (const getClipboard of [() => api.clipboard, () => win.navigator?.clipboard]) {
      if (disposed) return;
      try {
        const clipboard = getClipboard();
        const write = typeof clipboard === 'function' ? clipboard : clipboard?.writeText ?? clipboard?.copy;
        if (typeof write !== 'function') continue;
        if (await write.call(clipboard, text) === false) continue;
        notify(target === 'markdown' ? '已复制 Markdown 徽标引用' : '已复制到剪贴板');
        return;
      } catch { /* Clipboard permission may be unavailable offline. */ }
    }
    if (disposed) return;
    if (target !== format) {
      format = target;
      refresh();
    }
    code.focus();
    const selection = win.getSelection?.();
    if (selection && doc.createRange) {
      const range = doc.createRange();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    notify('请使用 Ctrl / ⌘ + C 手动复制代码');
  }

  const urlApi = win.URL ?? globalThis.URL;
  function revoke(url) {
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    urlApi.revokeObjectURL(url);
  }

  function download(svg, name) {
    const link = el('a');
    try {
      const BlobType = win.Blob ?? globalThis.Blob;
      const url = urlApi.createObjectURL(new BlobType([svg], { type: 'image/svg+xml;charset=utf-8' }));
      downloads.set(url, setTimeout(() => revoke(url), 1000));
      link.href = url;
      link.download = name;
      link.hidden = true;
      app.append(link);
      link.click();
      notify(`已生成 ${name}`);
    } catch {
      notify('下载不可用，请复制 SVG 源码');
    } finally { link.remove(); }
  }

  refresh(true);
  renderTray();
  void store.restore(list => {
    if (disposed || trayChanged) return;
    tray = list;
    renderTray();
    refresh();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of [...listeners, ...rowListeners]) off();
      clearTimeout(statusTimer);
      for (const url of downloads.keys()) revoke(url);
      app.remove();
      releaseStyles();
    },
  };
}
