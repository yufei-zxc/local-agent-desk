import {
  CANVAS_SIZES, PIXEL_PALETTE, applyStrokeBatch, clearCanvas,
  deserializeCanvas, exportPixelsToDataUri, exportPixelsToSvg, floodFill, isHexColor,
  replaceCanvas, resizeCanvas, serializeCanvas, setPixel, summarizeCanvas, transformCanvas, undo,
} from './pixel-core.mjs';
import { injectPixelStyles } from './pixel-styles.mjs';

const colorNames = [
  '翡翠绿', '湖水青', '冰青', '晴空蓝', '深海蓝', '丁香紫',
  '樱粉', '珊瑚红', '暖琥珀', '曜石黑', '浅银灰', '月光白',
];

const icons = {
  cloud: 'M7 18H6a4.5 4.5 0 0 1-.6-9 7 7 0 0 1 13.3-1A5 5 0 0 1 19 18h-1 M9 15l2 2 5-5',
  moon: 'M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  brush: 'M15 5l4 4M4 16 16.5 3.5a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1Z',
  eraser: 'm3 13 9.4-9.4a2 2 0 0 1 2.8 0l5.2 5.2a2 2 0 0 1 0 2.8L12 20H7l-4-4a2 2 0 0 1 0-3ZM7 9l8 8M12 20h9',
  fill: 'm3 11 8-8 8 8-8 8a2 2 0 0 1-2.8 0L3 13.8A2 2 0 0 1 3 11ZM5 2l6 6M3 12h15m2 3s-2.2 2.7-2.2 4a2.2 2.2 0 0 0 4.4 0c0-1.3-2.2-4-2.2-4Z',
  mirror: 'M12 2v3m0 5v4m0 5v3M8 5v14l-6-3V8ZM16 5v14l6-3V8Z',
  grid: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM9 3v18m6-18v18M3 9h18M3 15h18',
  flipH: 'M3 12h18M8 7l-5 5 5 5m8-10 5 5-5 5M12 3v4m0 10v4',
  flipV: 'M12 3v18M7 8l5-5 5 5M7 16l5 5 5-5M3 12h4m10 0h4',
  rotateCW: 'M21 4v6h-6M21 10A9 9 0 1 0 20 16',
  undo: 'M9 5 3 11l6 6M4 11h10a6 6 0 0 1 6 6v2',
  clear: 'M3 6h18M9 6V3h6v3M5.5 6l1 13.5a2 2 0 0 0 2 1.5h7a2 2 0 0 0 2-1.5L18.5 6M10 10v7m4-7v7',
  aim: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 2v5m0 10v5M2 12h5m10 0h5',
  palette: 'M12 3a9 9 0 0 0 0 18c1.8 0 2.5-1.4 1.7-2.8-1.2-2-.2-3.2 1.7-3.2H17c2.6 0 4-1.6 4-4 0-4.4-4-8-9-8ZM7 12h.4M9 8h.4M14 7.5h.4M17 11h.4',
  picker: 'm14 6 3-3a2.8 2.8 0 0 1 4 4l-3 3M12 5l7 7M13 8l-9 9v3l-1 1 1-1h3l9-9',
  stamp: 'M5 17v-2a2 2 0 0 1 2-2h2c1.5-2-.5-4-.5-6.5a3.5 3.5 0 1 1 7 0C15.5 9 13.5 11 15 13h2a2 2 0 0 1 2 2v2ZM5 21h14',
  export: 'M14 3h7v7m0-7L10 14M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
  copy: 'M11 9h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM15 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1',
  uri: 'M9 15l6-6M13 5l1-1a4.25 4.25 0 0 1 6 6l-4 4a4.25 4.25 0 0 1-5 1M11 19l-1 1a4.25 4.25 0 0 1-6-6l4-4a4.25 4.25 0 0 1 5-1',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  check: 'm5 12 5 5 9-10',
};

function sprite(colors, rows) {
  return { size: rows.length, pixels: Array.from(rows.join(''), c => colors[c] ?? null) };
}

const mascot = sprite({ n: '#064B40', g: '#14C690', l: '#70F5BC', s: '#03A47A' }, [
  '................',
  '...nn......nn...',
  '.....n....n.....',
  '....nnnnnnnn....',
  '...nlllllllln...',
  '..nlgggggggggn..',
  '.nlgggggggggggn.',
  '.ngggnnggnngggn.',
  '.ngggnnggnngggn.',
  '.nggggggggggggn.',
  '.nsggggggggggsn.',
  '..nssssssssssn..',
  '...nnnnnnnnnn...',
  '....nn....nn....',
  '...nn......nn...',
  '................',
]);

const heart = sprite({ n: '#802A50', l: '#FFA6BB', p: '#FF5D85', s: '#E43663', w: '#FFF8EA' }, [
  '................',
  '................',
  '...nnn....nnn...',
  '..nllln..nllpn..',
  '.nlwwlpnnlppppn.',
  '.nlwlpppppppppn.',
  '.nlppppppppppsn.',
  '.nppppppppppssn.',
  '..nppppppppssn..',
  '...nppppppssn...',
  '....nppppssn....',
  '.....nppssn.....',
  '......nssn......',
  '.......nn.......',
  '................',
  '................',
]);

const whale = sprite({
  n: '#203B69', l: '#7CD6FF', i: '#CDF5FF', b: '#49ABFA', s: '#3284E1',
  a: '#4FC8F6', p: '#FF98AF', w: '#F5FCFF', y: '#FFBF3F', Y: '#FFE384',
}, [
  '........................',
  '.........aa.............',
  '....aa..a..a............',
  '...a..aa........y.......',
  '.......a.......yYy......',
  '.......a........y.......',
  '.....nnnnnnn............',
  '...nnillllllnn.......nn.',
  '..nliilllllllln..nn.nln.',
  '..nilbbbbbbbbbln.nlnlln.',
  '.nlilbbbbbbbbbbn.nlllln.',
  '.nllbbbbbbbbbbbln.nbbn..',
  '.nlbnbbbbbbnbbbblnnbbn..',
  '.nbbnbbbbbbnbbbbbbbbsn..',
  '.nppbbnbnbbppbbbbbbbsn..',
  '.nbbbbnnnbbbbbnnbbbbsn..',
  '.nsbbbbbbbbbbnllnsssn...',
  '..nssbbbbsssnllbnssn....',
  '..nwwsssswwwnbbsnwn.....',
  '...nwwwwwwwwwnnnwn......',
  '....nnwwwwwwwwwnn.......',
  '......nnnnnnnnn.........',
  '........................',
  '........................',
]);

const STORAGE_KEY = 'pixel-art-pad:v1';
let memory = null;

// Keep synchronous stores synchronous; a rejected host promise also falls through.
function canvasStorage(api, view) {
  const providers = [() => api.storage, () => view.localStorage];
  let level = 0;
  const inMemory = () => level >= providers.length;
  function access(write, value) {
    if (inMemory()) {
      if (write) memory = value;
      return memory;
    }
    const index = level;
    function fallback() {
      level = Math.max(level, index + 1);
      return access(write, value);
    }
    try {
      const store = providers[index]();
      const read = store?.getItem ?? store?.get;
      const save = store?.setItem ?? store?.set;
      if (typeof read !== 'function' || typeof save !== 'function') return fallback();
      const result = write ? save.call(store, STORAGE_KEY, value) : read.call(store, STORAGE_KEY);
      return result?.then ? Promise.resolve(result).catch(fallback) : result;
    } catch {
      return fallback();
    }
  }
  return { read: () => access(false), write: value => access(true, value), inMemory };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const releaseStyles = injectPixelStyles(doc);
  const storage = canvasStorage(api, view);
  const cleanups = [];
  let disposed = false;
  let state = { ...whale, pixels: whale.pixels.slice(), history: [] };
  let tool = 'brush';
  let color = PIXEL_PALETTE[0];
  let mirrorX = false;
  let grid = true;
  let drag = null;
  let cursor = null;
  let cells = [];
  let edited = false;
  let deferredRestore = null;
  let saving = false;
  let pendingSave = null;
  let toastTimer;

  function listen(node, event, handler) {
    node.addEventListener(event, handler);
    cleanups.push(() => node.removeEventListener(event, handler));
  }

  function element(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', icons[name]);
    svg.append(path);
    return svg;
  }

  function image(board) {
    const img = element('img');
    img.alt = '';
    img.draggable = false;
    img.src = exportPixelsToDataUri(board);
    return img;
  }

  function button(action, title, handler, className = '') {
    const node = element('button', className);
    node.type = 'button';
    node.dataset.action = action;
    node.title = title;
    node.setAttribute('aria-label', title);
    listen(node, 'click', handler);
    return node;
  }

  function pressed(node, active) {
    node.setAttribute('aria-pressed', String(active));
  }

  const pad = element('section', 'pap');
  pad.setAttribute('aria-label', '像素画板');
  const shell = element('div', 'pap-shell');
  const header = element('header', 'pap-header');
  const title = element('h1', '', '像素画板');
  const saved = element('span', 'pap-saved');
  const saveText = element('span');
  saved.append(icon('cloud'), saveText);
  const theme = button('theme', '切换主题', () => setTheme(pad.dataset.theme !== 'dark'), 'pap-theme');
  function setTheme(dark) {
    pad.dataset.theme = dark ? 'dark' : 'light';
    theme.replaceChildren(icon(dark ? 'sun' : 'moon'));
    theme.title = dark ? '切换浅色主题' : '切换深色主题';
    theme.setAttribute('aria-label', theme.title);
  }
  const host = root.closest?.('[data-theme], .dark, .light');
  setTheme(host ? host.matches('.dark, [data-theme="dark"], [data-theme="obsidian"]')
    : view.matchMedia?.('(prefers-color-scheme: dark)').matches);
  header.append(image(mascot), title, element('span', 'pap-en', 'Pixel Art Pad'), saved, theme);

  const workspace = element('div', 'pap-workspace');
  const editor = element('section', 'pap-card pap-editor');
  const toolbar = element('div', 'pap-toolbar');
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', '绘图工具');
  const tools = new Map();
  function control(key, label, action, shortcut) {
    const node = button(key, label, action, 'pap-control');
    node.append(icon(key), element('span', '', label));
    if (shortcut) node.title = `${label} (${shortcut})`;
    toolbar.append(node);
    return node;
  }
  function selectTool(key) {
    tool = key;
    for (const [name, node] of tools) pressed(node, key === name);
  }
  for (const [key, label, shortcut] of [['brush', '画笔', 'B'], ['eraser', '橡皮擦', 'E'], ['fill', '油漆桶', 'G']]) {
    const node = control(key, label, () => selectTool(key), shortcut);
    node.dataset.tool = key;
    tools.set(key, node);
  }
  selectTool(tool);
  toolbar.append(element('span', 'pap-divider'));
  const mirrorButton = control('mirror', '镜像', () => {
    mirrorX = !mirrorX;
    pressed(mirrorButton, mirrorX);
  }, 'M');
  pressed(mirrorButton, mirrorX);
  const gridButton = control('grid', '网格', () => {
    grid = !grid;
    pressed(gridButton, grid);
    board.dataset.grid = String(grid);
  });
  pressed(gridButton, grid);
  toolbar.append(element('span', 'pap-divider'));
  for (const [key, label] of [['flipH', '水平翻转'], ['flipV', '垂直翻转'], ['rotateCW', '右转 90°']]) {
    const node = button(key, label, () => update(transformCanvas(state, key)), 'pap-control');
    node.append(icon(key));
    toolbar.append(node);
  }
  toolbar.append(element('span', 'pap-divider pap-end'));
  const undoButton = control('undo', '撤回', () => update(undo(state)), 'Ctrl/⌘ Z');
  const clearButton = control('clear', '清空', () => update(clearCanvas(state)));

  const stage = element('div', 'pap-stage');
  const frame = element('div', 'pap-frame');
  const board = element('div', 'pap-board');
  board.dataset.grid = String(grid);
  board.tabIndex = 0;
  board.setAttribute('role', 'application');
  board.setAttribute('aria-label', '像素画布，方向键移动，空格或回车绘制');
  frame.append(board);
  stage.append(frame);
  const footer = element('div', 'pap-footer');
  const sizes = element('div', 'pap-sizes');
  const sizeButtons = CANVAS_SIZES.map(size => {
    const label = `${size}×${size}`;
    const node = button('size', label, () => update(resizeCanvas(state, size)));
    node.dataset.size = String(size);
    node.textContent = label;
    sizes.append(node);
    return node;
  });
  const coords = element('span', 'pap-coords');
  const location = element('span');
  coords.append(icon('aim'), location);
  footer.append(element('span', 'pap-size-label', '画布尺寸'), sizes, coords);
  editor.append(toolbar, stage, footer);

  const sidebar = element('aside', 'pap-sidebar');
  function panel(key, heading) {
    const section = element('section', `pap-card pap-${key}`);
    const h2 = element('h2');
    h2.append(icon(key), element('span', '', heading));
    section.append(h2);
    sidebar.append(section);
    return section;
  }
  const palette = panel('palette', '调色板');
  const swatches = element('div', 'pap-swatches');
  const colors = PIXEL_PALETTE.map((hex, i) => {
    const swatch = button('color', colorNames[i], () => chooseColor(hex), 'pap-swatch');
    swatch.dataset.color = hex;
    swatch.title = `${colorNames[i]} ${hex}`;
    swatch.style.backgroundColor = hex;
    swatch.append(icon('check'));
    swatches.append(swatch);
    return swatch;
  });
  const custom = element('div', 'pap-custom');
  const sample = element('span', 'pap-sample');
  const hexInput = element('input', 'pap-hex');
  hexInput.type = 'text';
  hexInput.setAttribute('aria-label', '十六进制颜色');
  hexInput.maxLength = 7;
  hexInput.spellcheck = false;
  const pickerLabel = element('label', 'pap-picker');
  const picker = element('input');
  picker.type = 'color';
  picker.setAttribute('aria-label', '自定义颜色');
  pickerLabel.append(icon('picker'), element('span', '', '自定义'), picker);
  custom.append(sample, hexInput, pickerLabel);
  palette.append(swatches, custom);
  function chooseColor(hex) {
    if (!isHexColor(hex)) {
      hexInput.value = color;
      return;
    }
    color = hex.toUpperCase();
    if (tool === 'eraser') selectTool('brush');
    colors.forEach(node => pressed(node, node.dataset.color === color));
    sample.style.backgroundColor = color;
    hexInput.value = color;
    picker.value = color;
  }
  chooseColor(color);
  listen(picker, 'input', () => chooseColor(picker.value));
  listen(hexInput, 'change', () => chooseColor(hexInput.value));
  listen(hexInput, 'keydown', event => {
    if (event.key === 'Enter') hexInput.blur();
    if (event.key === 'Escape') {
      hexInput.value = color;
      hexInput.blur();
    }
  });

  const stamps = panel('stamp', '示范印章');
  const stampList = element('div', 'pap-stamps');
  for (const [key, label, art] of [['heart', '小爱心', heart], ['whale', '小鲸鱼', whale]]) {
    const node = button(key, label, () => {
      update(replaceCanvas(state, art));
      selectTool('brush');
    });
    node.append(image(art), element('span', '', label));
    stampList.append(node);
  }
  stamps.append(stampList);

  const output = panel('export', '导出 SVG');
  const dimensions = element('span', 'pap-dimensions');
  output.firstChild.append(dimensions);
  const compression = element('output', 'pap-compression');
  compression.setAttribute('aria-label', 'SVG 压缩率');
  const settings = element('div', 'pap-settings');
  const scaleLabel = element('label', '', '缩放倍率');
  const scale = element('select');
  for (const factor of [1, 4, 8, 16, 32, 64]) {
    const option = element('option', '', `${factor}×`);
    option.value = String(factor);
    scale.append(option);
  }
  scale.value = '16';
  listen(scale, 'change', updateDimensions);
  scaleLabel.append(scale);
  const gridLabel = element('label');
  const includeGrid = element('input');
  includeGrid.type = 'checkbox';
  gridLabel.append(includeGrid, element('span', '', '包含网格'));
  settings.append(scaleLabel, gridLabel);
  const actions = element('div', 'pap-actions');
  const copy = button('copy', '复制 SVG', () => copyText(exportPixelsToSvg(state, exportOptions()), 'SVG'));
  copy.append(icon('copy'), element('span', '', '复制 SVG'));
  const copyUri = button('copyUri', '复制 Data URI', () => copyText(exportPixelsToDataUri(state, exportOptions()), 'Data URI'));
  copyUri.append(icon('uri'), element('span', '', '复制 Data URI'));
  const download = button('download', '下载 SVG', downloadSvg, 'pap-primary');
  download.append(icon('download'), element('span', '', '下载 SVG'));
  actions.append(copy, copyUri, download);
  output.append(compression, settings, actions);
  const toast = element('div', 'pap-toast');
  toast.setAttribute('role', 'status');
  workspace.append(editor, sidebar);
  shell.append(header, workspace);
  pad.append(shell, toast);
  root.append(pad);

  function notify(message) {
    if (disposed) return;
    if (typeof api.toast === 'function') {
      api.toast(message);
      return;
    }
    clearTimeout(toastTimer);
    toast.textContent = message;
    toastTimer = setTimeout(() => { toast.textContent = ''; }, 2200);
  }

  function updateDimensions() {
    const side = state.size * Number(scale.value);
    dimensions.textContent = `${side} × ${side} px`;
  }

  function exportOptions() {
    return { scale: Number(scale.value), grid: includeGrid.checked };
  }

  async function copyText(text, format) {
    for (const source of [() => api.clipboard, () => view.navigator.clipboard]) {
      try {
        const clipboard = source();
        if (typeof clipboard === 'function') await clipboard.call(api, text);
        else await clipboard.writeText(text);
      } catch {
        continue;
      }
      notify(`${format} 已复制`);
      return;
    }
    notify('无法访问剪贴板，请下载 SVG');
  }

  function downloadSvg() {
    const link = element('a');
    link.href = exportPixelsToDataUri(state, exportOptions());
    link.download = `pixel-art-${state.size}x${state.size}.svg`;
    pad.append(link);
    link.click();
    link.remove();
    notify('已开始下载 SVG');
  }

  function moveCursor(point) {
    if (cursor) cells[cursor.y * state.size + cursor.x]?.removeAttribute('data-cursor');
    cursor = point;
    if (point) cells[point.y * state.size + point.x].dataset.cursor = 'true';
    const coord = n => n == null ? '--' : String(n).padStart(2, '0');
    location.textContent = `X: ${coord(point?.x)}  Y: ${coord(point?.y)}`;
  }

  function render() {
    if (cells.length !== state.pixels.length) {
      const n = state.size;
      board.style.setProperty('--pap-size', n);
      cells = state.pixels.map((_, index) => {
        const alt = (index % n + Math.floor(index / n)) % 2;
        const cell = element('span', alt ? 'pap-alt' : '');
        cell.dataset.pixel = String(index);
        return cell;
      });
      board.replaceChildren(...cells);
      moveCursor(null);
      sizeButtons.forEach(node => pressed(node, Number(node.dataset.size) === n));
      updateDimensions();
    }
    cells.forEach((cell, i) => { cell.style.backgroundColor = state.pixels[i] ?? ''; });
    const { filledCount, totalCount, usedColors, rawRectCount, mergedRectCount, savedPercent } = summarizeCanvas(state);
    compression.textContent = `已填 ${filledCount} 格 · 合并 ${rawRectCount} → ${mergedRectCount} 矩形 · 省 ${savedPercent}%`;
    compression.title = `SVG 压缩率按矩形数计算 · 共 ${totalCount} 格 · 使用 ${usedColors} 色`;
    undoButton.disabled = state.history.length === 0;
    clearButton.disabled = filledCount === 0;
  }

  function savedStatus() {
    saveText.textContent = storage.inMemory() ? '仅保存在内存' : '已自动保存';
  }

  // Serialize host writes and coalesce edits while an earlier write is in flight.
  async function save() {
    saving = true;
    saveText.textContent = '保存中…';
    while (pendingSave !== null) {
      const snapshot = pendingSave;
      pendingSave = null;
      const result = storage.write(snapshot);
      if (result?.then) await result;
    }
    saving = false;
    if (!disposed) savedStatus();
  }

  function update(next) {
    if (state === next || drag) return;
    state = next;
    edited = true;
    render();
    pendingSave = serializeCanvas(state);
    if (!saving) save();
  }

  function restore(json) {
    if (disposed || edited) return;
    // A preview isn't an edit yet: wait for its commit or cancellation.
    if (drag) {
      deferredRestore = () => restore(json);
      return;
    }
    if (json != null) state = deserializeCanvas(json);
    render();
    savedStatus();
  }

  function pointAt(event) {
    const index = event.target.dataset?.pixel;
    if (index != null) return { x: index % state.size, y: Math.floor(index / state.size) };
    const rect = board.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) * state.size / rect.width);
    const y = Math.floor((event.clientY - rect.top) * state.size / rect.height);
    return x >= 0 && x < state.size && y >= 0 && y < state.size ? { x, y } : null;
  }

  function paintPoint({ x, y }) {
    const paint = tool === 'fill' ? floodFill : setPixel;
    update(paint(state, x, y, tool === 'eraser' ? null : color, { mirrorX }));
  }

  function extendStroke(point) {
    const last = drag.last ?? point;
    drag.last = point;
    if (!point) return;
    // Interpolate fast pointer movements, previewing only the new cells.
    const dx = point.x - last.x;
    const dy = point.y - last.y;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 1; i <= steps; i++) {
      const x = Math.round(last.x + dx * i / steps);
      const y = Math.round(last.y + dy * i / steps);
      const index = y * state.size + x;
      if (drag.points.has(index)) continue;
      drag.points.set(index, [x, y]);
      cells[index].style.backgroundColor = drag.color ?? '';
      if (drag.mirrorX) cells[y * state.size + state.size - x - 1].style.backgroundColor = drag.color ?? '';
    }
  }

  function endStroke(commit) {
    if (!drag) return;
    const stroke = drag;
    drag = null;
    if (board.hasPointerCapture?.(stroke.id)) board.releasePointerCapture(stroke.id);
    if (disposed) return;
    if (commit) update(applyStrokeBatch(state, stroke.points.values(), stroke.color, stroke));
    else render();
    deferredRestore?.();
    deferredRestore = null;
  }

  listen(board, 'pointerdown', event => {
    if (drag || event.button !== 0) return;
    const point = pointAt(event);
    if (!point) return;
    moveCursor(point);
    if (tool === 'fill') {
      paintPoint(point);
      return;
    }
    drag = { id: event.pointerId, color: tool === 'eraser' ? null : color, mirrorX, points: new Map() };
    board.setPointerCapture(event.pointerId);
    extendStroke(point);
  });
  listen(board, 'pointermove', event => {
    if (drag && drag.id !== event.pointerId) return;
    const point = pointAt(event);
    moveCursor(point);
    if (drag) extendStroke(point);
  });
  listen(board, 'pointerleave', () => moveCursor(null));
  listen(board, 'pointerup', event => {
    if (!drag || drag.id !== event.pointerId) return;
    extendStroke(pointAt(event));
    endStroke(true);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    listen(board, type, event => {
      if (drag?.id === event.pointerId) endStroke(false);
    });
  }
  listen(board, 'click', event => {
    // Pointer activation was handled above. Also accept non-pointer activation.
    if (event.detail || drag) return;
    const point = pointAt(event);
    if (point) paintPoint(point);
  });
  listen(pad, 'keydown', event => {
    if (['INPUT', 'SELECT'].includes(event.target.tagName)) return;
    const key = event.key.toLowerCase();
    if (key === 'escape' && drag) {
      endStroke(false);
    } else if (drag || event.altKey) return;
    else if (event.ctrlKey || event.metaKey) {
      if (key !== 'z' || event.shiftKey) return;
      update(undo(state));
    } else if (key === 'm') mirrorButton.click();
    else if (['b', 'e', 'g'].includes(key)) selectTool({ b: 'brush', e: 'eraser', g: 'fill' }[key]);
    else if (event.target === board) {
      const { x, y } = cursor ?? { x: 0, y: 0 };
      const clamp = n => Math.min(state.size - 1, Math.max(0, n));
      if (key === ' ' || key === 'enter') paintPoint({ x, y });
      else if (key.startsWith('arrow')) {
        moveCursor({
          x: clamp(x + (key === 'arrowright') - (key === 'arrowleft')),
          y: clamp(y + (key === 'arrowdown') - (key === 'arrowup')),
        });
      } else return;
    } else return;
    event.preventDefault();
  });

  const initial = storage.read();
  if (initial?.then) {
    render();
    saveText.textContent = '读取中…';
    initial.then(restore);
  } else restore(initial);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      deferredRestore = null;
      for (const cleanup of cleanups) cleanup();
      endStroke(false);
      clearTimeout(toastTimer);
      pad.remove();
      releaseStyles();
    },
  };
}
