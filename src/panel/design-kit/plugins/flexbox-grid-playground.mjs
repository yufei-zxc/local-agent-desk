import {
  FLEX_OPTIONS, GRID_OPTIONS, LAYOUT_PRESETS, LIMITS, PREVIEW_WIDTHS,
  deserializeLayoutState, generateCssCode, generateHtmlDemo, generateTailwindClasses, layoutRules,
  normalizeLayoutState, serializeLayoutState,
} from './layout-core.mjs';
import { injectLayoutStyles } from './layout-styles.mjs';

const PREFIX = 'flexbox-grid-playground:';
const HISTORY_LIMIT = 30;
const memoryByDocument = new WeakMap();

// Normalization fixes key order. Selection and viewport changes are not layout edits.
function layoutSignature({ selectedIndex, previewWidth, ...layout }) {
  return JSON.stringify(layout);
}
const presetSignatures = LAYOUT_PRESETS.map(({ state }) => layoutSignature(state));

function storageFor(api, view, doc) {
  if (!memoryByDocument.has(doc)) memoryByDocument.set(doc, new Map());
  const stores = [];
  for (const provider of [() => api.storage, () => view.localStorage, () => memoryByDocument.get(doc)]) {
    try {
      const store = provider();
      const get = store?.getItem ?? store?.get;
      const set = store?.setItem ?? store?.set;
      if (typeof get === 'function' && typeof set === 'function') {
        stores.push({ get: get.bind(store), set: set.bind(store) });
      }
    } catch { /* Storage access itself may be blocked by the host. */ }
  }

  function attempt(method, key, value, i = 0) {
    if (i === stores.length) return undefined;
    const next = () => attempt(method, key, value, i + 1);
    const accept = result => {
      if (method === 'get') return typeof result === 'string' ? result : next();
      return result === false ? next() : true;
    };
    try {
      const result = method === 'get' ? stores[i].get(PREFIX + key) : stores[i].set(PREFIX + key, value);
      return result?.then ? Promise.resolve(result).then(accept, next) : accept(result);
    } catch { return next(); }
  }

  // Preserve write order with async hosts; synchronous Storage stays synchronous.
  const pending = new Map();
  return {
    read(key, apply) {
      const result = attempt('get', key);
      if (result?.then) result.then(apply);
      else apply(result);
    },
    write(key, value) {
      const save = () => attempt('set', key, value);
      const task = pending.get(key)?.then(save) ?? save();
      if (task?.then) {
        pending.set(key, task);
        task.then(() => { if (pending.get(key) === task) pending.delete(key); });
      }
    },
  };
}

const paths = {
  logo: 'M3 7.5 12 3l9 4.5-9 4.6z M3 12l9 4.6 9-4.6 M3 16.5l9 4.6 9-4.6',
  cloud: 'M6 18H5a4 4 0 0 1-.4-8A7.5 7.5 0 0 1 19 9a4.6 4.6 0 0 1 .2 9H18 M8 15l3 3 5-6',
  reset: 'M3 5v5h5 M3.5 10a8.6 8.6 0 1 1 1.6 7',
  undo: 'M9 4 3 10l6 6M3 10h11a7 7 0 0 1 7 7v2',
  redo: 'm15 4 6 6-6 6m6-6H10a7 7 0 0 0-7 7v2',
  bookmark: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
  down: 'm6 9 6 6 6-6', moon: 'M20.6 14.3A9 9 0 0 1 9.7 3.4a9 9 0 1 0 10.9 10.9Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  flex: 'M3 5h4v14H3z M10 5h4v14h-4z M17 5h4v14h-4z',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  sliders: 'M3 6h4m4 0h10M3 18h10m4 0h4 M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  layers: 'M3 3h12v12H3z M9 18v3h12V9h-3', minus: 'M5 12h14', plus: 'M5 12h14M12 5v14',
  desktop: 'M4 4h16q1 0 1 1v11H3V5q0-1 1-1 M12 16v4m-4 0h8',
  tablet: 'M5 3h14v18H5z M11 18h2', phone: 'M7 2h10v20H7z M11 19h2',
  expand: 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
  collapse: 'M9 4v5H4m16 0h-5V4M9 20v-5H4m16 0h-5v5',
  axes: 'M3 7h18m-3-3 3 3-3 3 M7 3v18m-3-3 3 3 3-3',
  code: 'm7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  html: 'M5 3h10l4 4v14H5zM14 3v5h5m-9 3-2 3 2 3m4-6 2 3-2 3',
  wind: 'M2 10q3-7 10-3t10-1q-3 7-10 3T2 10ZM2 17q3-7 10-3t10-1q-3 7-10 3T2 17Z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2', check: 'm4 12 5 5L20 6',
  close: 'M6 6l12 12M18 6 6 18',
};

// Preset thumbnails use the same 48 × 32 coordinate system.
const diagrams = {
  navigation: [[2, 10, 10, 12], [19, 10, 10, 12], [36, 10, 10, 12]],
  center: [[14, 8, 20, 16]],
  sidebar: [[2, 2, 13, 28], [18, 2, 28, 28]],
  'holy-grail': [[2, 2, 44, 6], [2, 11, 9, 10], [14, 11, 20, 10], [37, 11, 9, 10], [2, 24, 44, 6]],
  bento: [[2, 2, 22, 17], [27, 2, 19, 8], [27, 13, 19, 6], [2, 22, 12, 8], [17, 22, 29, 8]],
  waterfall: [[2, 2, 13, 17], [2, 22, 13, 8], [18, 2, 12, 10], [18, 15, 12, 15], [33, 2, 13, 15], [33, 20, 13, 10]],
};

function readSnapshots(value) {
  try {
    const list = JSON.parse(value);
    if (!Array.isArray(list)) return [];
    return list.slice(0, 12).filter(entry => typeof entry?.name === 'string' && typeof entry.json === 'string')
      .map(entry => ({ name: entry.name.slice(0, 28), json: serializeLayoutState(deserializeLayoutState(entry.json)) }));
  } catch { return []; }
}

const twoDigits = n => String(n).padStart(2, '0');
const propertyName = key => key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const storage = storageFor(api, view, doc);
  const release = injectLayoutStyles(doc);
  let state = normalizeLayoutState();
  const past = [];
  const future = [];
  let gapStart = null;
  let snapshots = [];
  let format = 'css';
  let disposed = false;
  let edited = false;
  let snapshotsEdited = false;
  let noticeTimer;
  let copyTimer;
  const downloads = new Map();

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svgNode(tag, attrs) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  }

  function icon(name) {
    const svg = svgNode('svg', { viewBox: '0 0 24 24', class: 'fgp-icon', 'aria-hidden': true });
    svg.append(svgNode('path', { d: paths[name] }));
    return svg;
  }

  function button(action, label, glyph, className = '', iconOnly = false) {
    const node = el('button', className);
    node.type = 'button';
    node.dataset.action = action;
    node.setAttribute('aria-label', label);
    if (glyph) node.append(icon(glyph));
    if (iconOnly) node.title = label;
    else node.append(el('span', '', label));
    return node;
  }

  function group(label, className) {
    const node = el('div', className);
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', label);
    return node;
  }

  function pressed(node, value) {
    node.setAttribute('aria-pressed', String(value));
  }

  const app = el('div', 'fgp');
  const bar = el('header', 'fgp-bar');
  const brand = el('div', 'fgp-brand');
  const mark = el('span', 'fgp-mark');
  mark.append(icon('logo'));
  brand.append(mark, el('h1', '', '布局工坊'), el('span', 'fgp-subtitle', 'Flexbox & Grid'));
  const tools = el('div', 'fgp-tools');
  const status = el('span', 'fgp-status');
  status.append(icon('cloud'), el('span', '', '自动保存'));
  const history = group('编辑历史', 'fgp-history');
  const undo = button('undo', '撤销', 'undo', 'fgp-square', true);
  const redo = button('redo', '重做', 'redo', 'fgp-square', true);
  undo.title = '撤销 (Ctrl/⌘ + Z)';
  redo.title = '重做 (Ctrl/⌘ + Shift + Z)';
  history.append(undo, redo);
  const snapshotButton = button('snapshots', '我的快照', 'bookmark', 'fgp-tool');
  snapshotButton.append(icon('down'));
  const themeButton = button('theme', '切换主题', 'moon', 'fgp-square', true);
  tools.append(status, history, button('reset', '重置', 'reset', 'fgp-tool fgp-reset'), snapshotButton, themeButton);
  const popover = el('section', 'fgp-popover');
  const saveRow = el('div', 'fgp-save-row');
  const nameInput = el('input');
  nameInput.placeholder = '快照名称';
  nameInput.setAttribute('aria-label', '快照名称');
  nameInput.maxLength = 28;
  saveRow.append(nameInput, button('save', '保存', 'plus', 'fgp-primary'));
  const snapshotList = el('div', 'fgp-snapshot-list');
  popover.append(saveRow, snapshotList);
  bar.append(brand, tools, popover);

  function showSnapshots(visible) {
    popover.hidden = !visible;
    snapshotButton.setAttribute('aria-expanded', String(visible));
    if (visible) nameInput.focus();
  }

  function renderSnapshots() {
    snapshotList.replaceChildren();
    if (!snapshots.length) snapshotList.append(el('p', '', '保存当前布局，随时在这里恢复。'));
    snapshots.forEach(({ name }, index) => {
      const row = el('div', 'fgp-snapshot');
      const load = button('load', name, 'bookmark');
      const remove = button('delete', `删除 ${name}`, 'close', 'fgp-square', true);
      load.dataset.index = remove.dataset.index = String(index);
      row.append(load, remove);
      snapshotList.append(row);
    });
  }
  showSnapshots(false);

  const main = el('div', 'fgp-main');
  const presets = group('布局预设', 'fgp-presets');
  const presetButtons = LAYOUT_PRESETS.map(({ id, name }) => {
    const node = button('preset', name, null, 'fgp-preset');
    node.dataset.preset = id;
    const diagram = svgNode('svg', { viewBox: '0 0 48 32', 'aria-hidden': true });
    for (const [x, y, width, height] of diagrams[id]) {
      diagram.append(svgNode('rect', { x, y, width, height, rx: 2 }));
    }
    node.prepend(diagram);
    presets.append(node);
    return node;
  });

  const workspace = el('div', 'fgp-workspace');
  const inspector = el('aside', 'fgp-inspector fgp-panel');
  const modes = group('布局模式', 'fgp-segment fgp-modes');
  const flexMode = button('mode', 'Flexbox', 'flex');
  const gridMode = button('mode', 'CSS Grid', 'grid');
  flexMode.dataset.mode = 'flex';
  gridMode.dataset.mode = 'grid';
  modes.append(flexMode, gridMode);
  const containerFields = el('div', 'fgp-fields');
  const itemFields = el('div', 'fgp-fields');
  const tokens = group('选择子项', 'fgp-tokens');
  const itemHeading = el('div', 'fgp-item-heading');
  function heading(glyph, label) {
    const h = el('h2');
    h.append(icon(glyph), el('span', '', label));
    return h;
  }
  inspector.append(modes, heading('sliders', '容器属性'), containerFields, itemHeading, tokens, itemFields);

  const fields = new Map();
  const steppers = new Map();
  function fieldRow(label, control) {
    const row = el('div', 'fgp-field');
    row.append(el('span', 'fgp-label', label), control);
    return row;
  }
  function select(key, choices) {
    const wrap = el('div', 'fgp-select');
    const input = el('select');
    input.dataset.field = key;
    input.setAttribute('aria-label', propertyName(key));
    for (const choice of choices) {
      const opt = el('option', '', choice);
      opt.value = choice;
      input.append(opt);
    }
    fields.set(key, input);
    wrap.append(input, icon('down'));
    return fieldRow(propertyName(key), wrap);
  }
  function stepper(key, label = propertyName(key)) {
    const wrap = group(label, 'fgp-stepper');
    const minus = button('decrease', key === 'itemCount' ? '删除选中子项' : `减少 ${label}`, 'minus', '', true);
    const plus = button('increase', key === 'itemCount' ? '添加子项' : `增加 ${label}`, 'plus', '', true);
    minus.dataset.key = plus.dataset.key = key;
    const value = el('output');
    value.dataset.value = key;
    steppers.set(key, { minus, plus, value });
    wrap.append(minus, value, plus);
    return wrap;
  }
  const gapSlider = el('input');
  gapSlider.type = 'range';
  gapSlider.dataset.field = 'gap';
  gapSlider.setAttribute('aria-label', 'gap');
  [gapSlider.min, gapSlider.max] = LIMITS.gap;
  const gapValue = el('output');
  const gapControls = el('div', 'fgp-gap');
  gapControls.append(gapSlider, gapValue);
  const autoFit = el('input');
  autoFit.type = 'checkbox';
  autoFit.dataset.field = 'autoFit';
  autoFit.setAttribute('aria-label', '自适应列');

  function buildFields() {
    fields.clear();
    steppers.clear();
    containerFields.replaceChildren();
    itemFields.replaceChildren();
    const grid = state.mode === 'grid';
    if (grid) {
      const cols = el('div', 'fgp-columns');
      const toggle = el('label');
      toggle.append(autoFit, el('span', '', '自适应'));
      cols.append(toggle, stepper('columns', '列数'));
      containerFields.append(fieldRow('列数', cols), fieldRow('行数', stepper('rows', '行数')));
    }
    const options = grid ? GRID_OPTIONS : FLEX_OPTIONS;
    for (const [key, choices] of Object.entries(options)) {
      if (key !== 'alignSelf') containerFields.append(select(key, choices));
    }
    containerFields.append(fieldRow('gap', gapControls));
    itemHeading.replaceChildren(heading('layers', '子项设置'), stepper('itemCount', '子项数量'));
    for (const key of [...(grid ? ['colSpan', 'rowSpan'] : ['flexGrow', 'flexShrink']), 'order']) {
      itemFields.append(fieldRow(propertyName(key), stepper(key)));
    }
    itemFields.append(select('alignSelf', options.alignSelf));
  }

  const preview = el('section', 'fgp-panel fgp-preview');
  const previewHeader = el('div', 'fgp-preview-header');
  const previewTitle = el('h2');
  previewTitle.append(el('span', 'fgp-live'), el('span', '', '实时预览'));
  const widths = group('预览宽度', 'fgp-segment fgp-widths');
  const widthButtons = PREVIEW_WIDTHS.map((width, i) => {
    const node = button('width', width, ['desktop', 'tablet', 'phone'][i]);
    node.dataset.width = width;
    widths.append(node);
    return node;
  });
  const previewTools = el('div', 'fgp-preview-tools');
  const guides = button('guides', '显示辅助线', 'axes', 'fgp-square', true);
  const expand = button('expand', '放大预览', 'expand', 'fgp-square', true);
  pressed(guides, true);
  previewTools.append(guides, expand);
  previewHeader.append(previewTitle, widths, previewTools);
  const canvas = el('div', 'fgp-canvas');
  const frame = el('div', 'fgp-frame');
  const xAxis = el('div', 'fgp-axis fgp-x');
  const yAxis = el('div', 'fgp-axis fgp-y');
  const size = el('span', 'fgp-size');
  const stage = group('布局画布', 'fgp-stage');
  frame.append(xAxis, yAxis, stage);
  canvas.append(frame, size);
  preview.append(previewHeader, canvas);

  function drawAxis(axis, label, reverse) {
    axis.classList.remove('fgp-tracks');
    axis.classList.toggle('fgp-reverse', reverse);
    axis.classList.toggle('fgp-cross', label === '交叉轴');
    axis.replaceChildren(el('span', '', label), el('i'));
  }
  function drawTracks(axis, name, count) {
    axis.classList.remove('fgp-reverse', 'fgp-cross');
    axis.classList.add('fgp-tracks');
    axis.replaceChildren();
    for (let i = 1; i <= count; i++) axis.append(el('span', '', `${name} ${i}`));
  }
  function measure() {
    if (disposed) return;
    size.textContent = `${stage.clientWidth} × ${stage.clientHeight}`;
    if (state.mode === 'grid') {
      const styles = view.getComputedStyle?.(stage);
      const tracks = value => value?.match(/(?:^| )\d+(?:\.\d+)?px/g)?.length;
      drawTracks(xAxis, '列', tracks(styles?.gridTemplateColumns) || state.columns);
      drawTracks(yAxis, '行', tracks(styles?.gridTemplateRows) || state.rows);
    }
  }
  function renderStage() {
    frame.style.width = state.previewWidth;
    const { container, items } = layoutRules(state);
    stage.removeAttribute('style');
    for (const [key, value] of Object.entries(container)) stage.style.setProperty(key, value);
    if (state.mode === 'flex') {
      const column = state.flexDirection.startsWith('column');
      drawAxis(column ? yAxis : xAxis, '主轴', state.flexDirection.endsWith('reverse'));
      drawAxis(column ? xAxis : yAxis, '交叉轴', state.flexWrap === 'wrap-reverse');
    }
    if (stage.children.length !== items.length) {
      tokens.replaceChildren();
      stage.replaceChildren();
      items.forEach((_, i) => {
        for (const parent of [tokens, stage]) {
          const node = button('select', twoDigits(i + 1), null, parent === stage ? 'fgp-tile' : '');
          node.setAttribute('aria-label', `选择子项 ${i + 1}`);
          node.dataset.index = String(i);
          parent.append(node);
        }
      });
    }
    items.forEach((rule, i) => {
      const node = stage.children[i];
      const active = state.selectedIndex === i;
      pressed(tokens.children[i], active);
      pressed(node, active);
      node.removeAttribute('style');
      for (const [key, value] of Object.entries(rule)) node.style.setProperty(key, value);
    });
    measure();
  }

  const output = el('section', 'fgp-output');
  const codeHeader = el('div', 'fgp-code-header');
  const formats = group('代码格式', 'fgp-formats');
  const cssButton = button('css', '原生 CSS', 'code');
  const twButton = button('tailwind', 'Tailwind', 'wind');
  const htmlButton = button('html', 'HTML 演示', 'html');
  formats.append(cssButton, twButton, htmlButton);
  const codeActions = el('div', 'fgp-code-actions');
  const copy = button('copy', '复制代码', 'copy', 'fgp-primary');
  const download = button('download', '下载 .css', 'download', 'fgp-download');
  codeActions.append(download, copy);
  codeHeader.append(formats, codeActions);
  const pre = el('pre');
  const code = el('code');
  code.tabIndex = 0;
  code.setAttribute('aria-label', '布局代码');
  const fallback = el('div', 'fgp-fallback');
  pre.append(code);
  output.append(codeHeader, pre, fallback);

  function setCopied(copied) {
    copy.replaceChildren(icon(copied ? 'check' : 'copy'), el('span', '', copied ? '已复制' : '复制代码'));
  }
  function renderCode() {
    const html = format === 'html';
    const tailwind = format === 'tailwind';
    pressed(cssButton, format === 'css');
    pressed(twButton, tailwind);
    pressed(htmlButton, html);
    download.title = html ? '下载 .html' : '下载 .css';
    download.setAttribute('aria-label', download.title);
    download.children[1].textContent = download.title;
    setCopied(false);
    if (output.dataset.format !== format) pre.scrollTop = pre.scrollLeft = 0;
    output.dataset.format = format;
    code.replaceChildren();
    if (tailwind) {
      code.textContent = generateTailwindClasses(state);
    } else {
      const source = html ? generateHtmlDemo(state) : generateCssCode(state);
      source.split('\n').forEach((line, i) => {
        const row = el('span', 'fgp-line');
        row.dataset.line = String(i + 1);
        const property = /^  ([\w-]+): (.+);$/.exec(line);
        if (property) {
          row.append('  ', el('span', 'fgp-key', property[1]), ': ', el('span', 'fgp-value', property[2]), ';');
        } else if (line.trimStart().startsWith('<')) row.append(el('span', 'fgp-markup', line));
        else if (line.endsWith(' {')) row.append(el('span', 'fgp-selector', line.slice(0, -2)), ' {');
        else row.append(el('span', line.startsWith('/*') ? 'fgp-comment' : '', line));
        if (i) code.append('\n');
        code.append(row);
      });
    }
    const needsArbitrary = tailwind && /(?:gap|grid-cols|grow|shrink)-\[/.test(code.textContent);
    fallback.hidden = !needsArbitrary;
    if (needsArbitrary) fallback.textContent = '包含任意值工具类；若构建环境不支持，请切换到原生 CSS 或下载 .css 回退。';
  }

  const notice = el('div', 'fgp-notice');
  notice.hidden = true;
  notice.setAttribute('role', 'status');
  const right = el('div', 'fgp-right');
  right.append(preview, output);
  workspace.append(inspector, right);
  main.append(presets, workspace);
  app.append(bar, main, notice);
  root.append(app);

  function render() {
    updateHistoryButtons();
    const grid = state.mode === 'grid';
    if (app.dataset.mode !== state.mode) {
      app.dataset.mode = state.mode;
      buildFields();
    }
    pressed(flexMode, !grid);
    pressed(gridMode, grid);
    const signature = layoutSignature(state);
    presetButtons.forEach((node, i) => pressed(node, signature === presetSignatures[i]));
    widthButtons.forEach(node => pressed(node, node.dataset.width === state.previewWidth));
    const item = state.items[state.selectedIndex];
    for (const [key, input] of fields) input.value = key === 'alignSelf' ? item[key] : state[key];
    gapSlider.value = String(state.gap);
    gapSlider.style.setProperty('--fill', `${100 * state.gap / LIMITS.gap[1]}%`);
    gapValue.textContent = `${state.gap} px`;
    autoFit.checked = state.autoFit;
    for (const [key, { minus, plus, value }] of steppers) {
      const n = state[key] ?? item[key];
      const [min, max] = LIMITS[key] ?? [1, key === 'colSpan' ? state.columns : state.rows];
      const auto = state.autoFit && (key === 'columns' || key === 'colSpan');
      minus.disabled = auto || n <= min;
      plus.disabled = auto || n >= max;
      value.textContent = auto && key === 'columns' ? 'auto' : String(n);
    }
    renderStage();
    renderCode();
  }

  function updateHistoryButtons() {
    undo.disabled = !past.length;
    redo.disabled = !future.length;
  }

  function applyState(next) {
    edited = true;
    state = next;
    render();
    storage.write('draft', serializeLayoutState(state));
  }

  function remember(previous) {
    past.push(previous);
    if (past.length > HISTORY_LIMIT) past.shift();
    future.length = 0;
  }

  function commit(next) {
    const clean = normalizeLayoutState(next);
    const changed = layoutSignature(state) !== layoutSignature(clean);
    if (!changed && state.selectedIndex === clean.selectedIndex && state.previewWidth === clean.previewWidth) return;
    if (changed && !gapStart) remember(state);
    applyState(clean);
  }

  // A pointer drag previews every value but contributes at most one undo step.
  function finishGap() {
    if (!gapStart) return;
    if (layoutSignature(gapStart) !== layoutSignature(state)) remember(gapStart);
    gapStart = null;
    updateHistoryButtons();
  }

  function navigateHistory(from, to) {
    finishGap();
    if (!from.length) return;
    to.push(state);
    applyState({ ...from.pop(), previewWidth: state.previewWidth });
  }

  function editField(key, value) {
    if (Object.hasOwn(state.items[state.selectedIndex], key)) {
      const items = state.items.slice();
      items[state.selectedIndex] = { ...items[state.selectedIndex], [key]: value };
      commit({ ...state, items });
    } else if (Object.hasOwn(state, key)) commit({ ...state, [key]: value });
  }

  function step(key, delta) {
    if (key === 'itemCount') {
      const items = state.items.slice();
      if (delta > 0) items.push({});
      else items.splice(state.selectedIndex, 1);
      commit({ ...state, items, itemCount: items.length, selectedIndex: delta > 0 ? items.length - 1 : state.selectedIndex });
    } else editField(key, (state[key] ?? state.items[state.selectedIndex][key]) + delta);
  }

  function notify(message, kind = 'success') {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') { api.toast(message, kind); return; }
    } catch { /* The inline status is also available outside the workbench. */ }
    notice.textContent = message;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 2300);
  }

  function selectCode() {
    try {
      const selection = view.getSelection?.() ?? doc.getSelection();
      const range = doc.createRange();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
      notify('代码已选中，请按 Ctrl/Cmd + C 复制', 'info');
    } catch { notify('请手动选择并复制代码', 'info'); }
  }

  async function copyCode() {
    const text = code.textContent;
    for (const provider of [() => api.clipboard, () => view.navigator?.clipboard]) {
      if (disposed || code.textContent !== text) return;
      try {
        const clipboard = provider();
        if (!clipboard) continue;
        const result = typeof clipboard === 'function' ? clipboard.call(api, text) : clipboard.writeText(text);
        if (await result === false) continue;
        if (disposed || code.textContent !== text) return;
        notify('代码已复制');
        setCopied(true);
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => setCopied(false), 1600);
        return;
      } catch { /* Try the next available clipboard. */ }
    }
    if (!disposed && code.textContent === text) selectCode();
  }

  function revoke(url) {
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    view.URL.revokeObjectURL(url);
  }

  function downloadCode() {
    const a = el('a');
    const extension = format === 'html' ? 'html' : 'css';
    let url;
    try {
      if (!('download' in a) || typeof view.URL?.revokeObjectURL !== 'function') throw new Error('Download unavailable');
      const source = extension === 'html' ? generateHtmlDemo(state) : generateCssCode(state);
      const blob = new view.Blob([source, '\n'], { type: `text/${extension};charset=utf-8` });
      url = view.URL.createObjectURL(blob);
      downloads.set(url, setTimeout(() => revoke(url), 1000));
      a.href = url;
      a.download = `flexbox-grid-playground.${extension}`;
      a.hidden = true;
      app.append(a);
      a.click();
    } catch {
      if (downloads.has(url)) revoke(url);
      if (format !== extension) { format = extension; renderCode(); }
      selectCode();
    } finally { a.remove(); }
  }

  function toggleExpand() {
    const on = preview.classList.toggle('fgp-expanded');
    expand.title = on ? '退出放大 (Esc)' : '放大预览';
    expand.setAttribute('aria-label', expand.title);
    expand.replaceChildren(icon(on ? 'collapse' : 'expand'));
    measure();
  }

  function saveSnapshots() {
    snapshotsEdited = true;
    storage.write('snapshots', JSON.stringify(snapshots));
    renderSnapshots();
  }
  function addSnapshot() {
    if (snapshots.length >= 12) return notify('最多保留 12 个快照，请先删除旧快照', 'info');
    const name = nameInput.value.trim().slice(0, 28) || `快照 ${snapshots.length + 1}`;
    snapshots.unshift({ name, json: serializeLayoutState(state) });
    nameInput.value = '';
    saveSnapshots();
    notify('快照已保存');
  }

  function onClick(event) {
    const node = event.target.closest('[data-action]');
    if (!node || !app.contains(node) || node.disabled) return;
    finishGap();
    const { action, key, index, mode, width, preset } = node.dataset;
    switch (action) {
      case 'theme': {
        const dark = view.getComputedStyle?.(app).colorScheme === 'dark' || app.dataset.theme === 'dark';
        app.dataset.theme = dark ? 'light' : 'dark';
        themeButton.replaceChildren(icon(dark ? 'moon' : 'sun'));
        break;
      }
      case 'undo': navigateHistory(past, future); break;
      case 'redo': navigateHistory(future, past); break;
      case 'reset': commit({}); break;
      case 'snapshots': showSnapshots(popover.hidden); break;
      case 'save': addSnapshot(); break;
      case 'load': commit(deserializeLayoutState(snapshots[index].json)); showSnapshots(false); break;
      case 'delete': snapshots.splice(Number(index), 1); saveSnapshots(); break;
      case 'preset': commit({ ...LAYOUT_PRESETS.find(p => p.id === preset).state, previewWidth: state.previewWidth }); break;
      case 'mode':
        if (state.mode !== mode) commit({ ...state, mode, justifyContent: undefined, alignItems: undefined, alignContent: undefined });
        break;
      case 'width': commit({ ...state, previewWidth: width }); break;
      case 'increase': step(key, 1); break;
      case 'decrease': step(key, -1); break;
      case 'select': commit({ ...state, selectedIndex: Number(index) }); break;
      case 'guides': pressed(guides, !canvas.classList.toggle('fgp-no-guides')); break;
      case 'expand': toggleExpand(); break;
      case 'css': case 'tailwind': case 'html': format = action; renderCode(); break;
      case 'copy': copyCode(); break;
      case 'download': downloadCode(); break;
    }
  }
  function onField(event) {
    const input = event.target;
    const key = input.dataset.field;
    if (input === gapSlider) {
      if (Number(input.value) !== state.gap) editField('gap', input.value);
      if (event.type === 'change') finishGap();
    } else if (event.type === 'change' && (fields.get(key) === input || input === autoFit)) {
      editField(key, input === autoFit ? input.checked : input.value);
    }
  }
  function onPointerDown(event) {
    finishGap();
    if (event.target === gapSlider) gapStart = state;
    if (!popover.hidden && !popover.contains(event.target) && !snapshotButton.contains(event.target)) showSnapshots(false);
  }
  function onKey(event) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.isComposing && !event.defaultPrevented
      && app.contains(event.target) && event.target !== nameInput && !event.target.isContentEditable) {
      const key = event.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        event.preventDefault();
        if (key === 'y' || event.shiftKey) navigateHistory(future, past);
        else navigateHistory(past, future);
        return;
      }
    }
    if (event.key === 'Escape') {
      if (!popover.hidden) { showSnapshots(false); snapshotButton.focus(); }
      if (preview.classList.contains('fgp-expanded')) toggleExpand();
    } else if (event.key === 'Enter' && event.target === nameInput && !event.isComposing) addSnapshot();
  }

  app.addEventListener('click', onClick);
  app.addEventListener('input', onField);
  app.addEventListener('change', onField);
  doc.addEventListener('pointerdown', onPointerDown);
  doc.addEventListener('pointerup', finishGap);
  doc.addEventListener('pointercancel', finishGap);
  doc.addEventListener('keydown', onKey);
  const observer = view.ResizeObserver && new view.ResizeObserver(measure);
  if (observer) observer.observe(stage);
  else view.addEventListener?.('resize', measure);
  render();
  renderSnapshots();
  storage.read('draft', json => {
    if (disposed || edited || !json) return;
    state = deserializeLayoutState(json);
    render();
  });
  storage.read('snapshots', json => {
    if (disposed || snapshotsEdited || !json) return;
    snapshots = readSnapshots(json);
    renderSnapshots();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      app.removeEventListener('click', onClick);
      app.removeEventListener('input', onField);
      app.removeEventListener('change', onField);
      doc.removeEventListener('pointerdown', onPointerDown);
      doc.removeEventListener('pointerup', finishGap);
      doc.removeEventListener('pointercancel', finishGap);
      doc.removeEventListener('keydown', onKey);
      if (observer) observer.disconnect();
      else view.removeEventListener?.('resize', measure);
      clearTimeout(noticeTimer);
      clearTimeout(copyTimer);
      past.length = future.length = 0;
      gapStart = null;
      for (const url of downloads.keys()) revoke(url);
      app.remove();
      release();
    },
  };
}
