import {
  MATRIX_PRESETS, addMatrices, subtractMatrices, multiplyMatrices, transposeMatrix,
  matrixDeterminant, matrixTrace, inverseMatrix, matrixPower, inspectMatrixProperties,
  parseMatrixEntry, parseMatrixText,
  formatNumber, formatMatrixLatex, formatMatrixMarkdown,
} from './matrix-core.mjs';
import { injectMatrixStyles } from './matrix-styles.mjs';

const SIZES = [2, 3, 4];
const FORMATS = { latex: 'LaTeX', markdown: 'Markdown', tsv: 'TSV' };
const EXAMPLES = {
  A: [[1, 2, 3, 0], [0, 1, 4, 1], [5, 6, 0, 0], [0, 0, 0, 1]],
  B: [[2, 0, 1, 0], [1, 3, 0, 2], [0, 2, 1, 0], [1, 0, 0, 2]],
};
const OPERATIONS = [
  { id: 'add', label: 'A + B', title: '相加', run: addMatrices, binary: true },
  { id: 'subtract', label: 'A − B', title: '相减', run: subtractMatrices, binary: true },
  { id: 'multiply', label: 'A × B', title: '相乘', run: multiplyMatrices, binary: true },
  { id: 'transpose', label: 'Aᵀ', title: '转置', run: transposeMatrix },
  { id: 'det', label: 'det(A)', title: '行列式', run: matrixDeterminant },
  { id: 'trace', label: 'trace(A)', title: '迹', run: matrixTrace },
  { id: 'inverse', label: 'A⁻¹', title: '求逆', run: inverseMatrix },
  { id: 'square', label: 'A²', title: '矩阵平方', run: a => matrixPower(a, 2) },
  { id: 'cube', label: 'A³', title: '矩阵立方', run: a => matrixPower(a, 3) },
];

const PREF_KEY = 'matrix-calc-lite:preferences';
const memory = new WeakMap();
const unavailable = new WeakSet();

// 兼容工作台的 get/set 和 Web Storage 的字符串接口，包括异步拒绝和属性访问异常。
function preferences(api, win, value) {
  const stores = [() => api.storage, () => win.localStorage];
  function attempt(index) {
    if (index === stores.length) {
      if (value) memory.set(win, value);
      return memory.get(win);
    }
    const next = () => attempt(index + 1);
    let store;
    const failed = () => {
      // 可读但写入被拒的存储可能留有旧值，重新挂载时也要跳过它。
      if (store && typeof store === 'object') unavailable.add(store);
      return next();
    };
    const loaded = data => !value && data == null ? next() : data;
    try {
      store = stores[index]();
      if (!store || unavailable.has(store)) return next();
      let result;
      if (value) {
        result = store.set ? store.set(PREF_KEY, value) : store.setItem(PREF_KEY, JSON.stringify(value));
      } else {
        result = store.get ? store.get(PREF_KEY) : store.getItem(PREF_KEY);
      }
      return result?.then ? Promise.resolve(result).then(loaded, failed) : loaded(result);
    } catch {
      return failed();
    }
  }
  return attempt(0);
}

function decodePreferences(value) {
  try {
    const data = typeof value === 'string' ? JSON.parse(value) : value;
    return {
      size: SIZES.includes(data?.size) ? data.size : 3,
      format: Object.hasOwn(FORMATS, data?.format) ? data.format : 'latex',
    };
  } catch {
    return { size: 3, format: 'latex' };
  }
}

function resize(matrix, size) {
  return Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (_, j) => String(matrix[i]?.[j] ?? 0)));
}

function examples(size) {
  return { A: resize(EXAMPLES.A, size), B: resize(EXAMPLES.B, size) };
}

function dimensions(matrix) {
  return `${matrix.length} × ${matrix[0].length}`;
}

const ICONS = {
  logo: 'M7 3H3v18h4M17 3h4v18h-4M9 8v1M15 8v1M9 15v1M15 15v1',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14M12 17h.01',
  moon: 'M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  swap: 'M3 7h18l-4-4M21 17H3l4 4',
  reset: 'M3 4v6h6M3.5 10a9 9 0 1 1 2 8',
  down: 'm6 9 6 6 6-6',
  paste: 'M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 12h8M8 16h6',
  clear: 'M7 20 2.8 15.8a2 2 0 0 1 0-2.8L13 2.8a2 2 0 0 1 2.8 0l5.4 5.4a2 2 0 0 1 0 2.8L12 20H7ZM7 9l10 10M12 20h10',
  copy: 'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1',
  check: 'm4 12 5 5L20 6',
  alert: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 7v6M12 17h.01',
};

function svg(doc, name, attributes) {
  const node = doc.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

// 结果区的等距曲面。绘制为一条静态 SVG 路径，不需要画布或动画循环。
function surface(doc) {
  const mesh = svg(doc, 'svg', { viewBox: '0 0 400 200', class: 'mcl-surface', 'aria-hidden': true });
  const point = (u, v) => {
    const x = 220 + 210 * u - 110 * v;
    const y = 152 - 32 * u + 56 * v - 69 * Math.sin(3.2 * u + 0.5) * Math.cos(2.3 * v);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };
  const lines = [];
  for (let i = -12; i <= 12; i++) {
    for (const flip of [false, true]) {
      for (let j = -24; j <= 24; j++) {
        const p = flip ? point(j / 24, i / 12) : point(i / 12, j / 24);
        lines.push(`${j === -24 ? 'M' : 'L'}${p}`);
      }
    }
  }
  mesh.append(svg(doc, 'path', { d: lines.join(''), fill: 'none', stroke: 'currentColor', 'stroke-width': '.65' }));
  return mesh;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const releaseStyles = injectMatrixStyles(doc);
  const removers = [];
  let disposed = false;
  let noticeTimer;
  let openMenu;
  let edited = false;
  const saved = preferences(api, win);
  let { size, format } = decodePreferences(saved);
  let matrices = examples(size);
  let operation = OPERATIONS[0];
  let result;
  let exportText = '';

  function on(node, type, listener) {
    node.addEventListener(type, listener);
    removers.push(() => node.removeEventListener(type, listener));
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const node = svg(doc, 'svg', {
      viewBox: '0 0 24 24', class: `mcl-icon mcl-${name}`, fill: 'none', stroke: 'currentColor',
      'stroke-width': name === 'logo' ? 2.5 : 1.8, 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', 'aria-hidden': true,
    });
    node.append(svg(doc, 'path', { d: ICONS[name] }));
    return node;
  }

  function button(action, label, handler, glyph) {
    const node = el('button', 'mcl-button');
    node.type = 'button';
    node.dataset.action = action;
    if (glyph && label) node.setAttribute('aria-label', label);
    if (glyph) node.append(icon(glyph));
    if (label) node.append(el('span', '', label));
    if (handler) on(node, 'click', handler);
    return node;
  }

  function closeMenu() {
    if (!openMenu) return;
    openMenu.panel.hidden = true;
    openMenu.trigger.setAttribute('aria-expanded', 'false');
    openMenu = null;
  }

  function menu(trigger, panel) {
    const holder = el('div', 'mcl-menu');
    holder.append(trigger, panel);
    trigger.setAttribute('aria-expanded', 'false');
    panel.hidden = true;
    on(trigger, 'click', () => {
      const wasOpen = !panel.hidden;
      closeMenu();
      if (wasOpen) return;
      trigger.setAttribute('aria-expanded', 'true');
      panel.hidden = false;
      openMenu = { holder, trigger, panel };
    });
    return holder;
  }

  function dismissOutside(event) {
    if (openMenu && !openMenu.holder.contains(event.target)) closeMenu();
  }
  on(doc, 'pointerdown', dismissOutside);
  on(doc, 'focusin', dismissOutside);

  const app = el('section', 'mcl');
  app.setAttribute('aria-label', '矩阵计算器');
  if (api.theme === 'dark' || api.theme === 'light') app.dataset.theme = api.theme;
  const notice = el('div', 'mcl-notice');
  notice.setAttribute('role', 'status');
  notice.hidden = true;

  function notify(message, type = 'success') {
    if (disposed) return;
    if (typeof api.toast === 'function') return api.toast(message, type);
    if (typeof api.toast?.[type] === 'function') return api.toast[type](message);
    notice.replaceChildren(icon(type === 'error' ? 'alert' : 'check'), el('span', '', message));
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 2300);
  }

  async function clipboard(method, ...args) {
    for (const provider of [() => api.clipboard, () => win.navigator?.clipboard]) {
      try {
        const service = provider();
        if (service?.[method]) return await service[method](...args);
      } catch {
        if (disposed) return;
      }
    }
    throw new Error('剪贴板不可用');
  }

  const header = el('header', 'mcl-header');
  const bar = el('div', 'mcl-wrap mcl-bar');
  const mark = el('div', 'mcl-mark');
  mark.append(icon('logo'));
  const help = el('div', 'mcl-dropdown mcl-help-panel');
  help.append(
    el('strong', '', '使用说明'),
    el('p', '', '切换阶数同时调整 A 和 B，保留左上角数据。空白单元格按 0 计算。'),
    el('p', '', '选中格子后可直接粘贴矩阵，用空格、逗号或制表符分列，换行分行，最大 5×5。'),
    el('p', '', '使用方向键或 Tab 切换格子。选择运算后结果实时更新，切换格式即可复制。'),
  );
  const theme = button('theme', '', () => {
    const dark = win.getComputedStyle(app).colorScheme === 'dark';
    app.dataset.theme = dark ? 'light' : 'dark';
  });
  theme.setAttribute('aria-label', '切换浅色或深色主题');
  theme.title = '切换主题';
  theme.append(icon('moon'), icon('sun'));
  bar.append(mark, el('h1', '', '矩阵计算器'), el('span', 'mcl-lite', 'LITE'),
    menu(button('help', '使用说明', null, 'help'), help), el('span', 'mcl-divider'), theme);
  header.append(bar);

  const main = el('div', 'mcl-wrap mcl-main');
  const toolbar = el('div', 'mcl-toolbar');
  const sizes = el('div', 'mcl-sizes');
  sizes.setAttribute('role', 'group');
  sizes.setAttribute('aria-label', '矩阵阶数');
  const sizeButtons = SIZES.map(n => {
    const control = button('size', `${n} × ${n}`, () => {
      size = n;
      matrices = { A: resize(matrices.A, n), B: resize(matrices.B, n) };
      preferences(api, win, { size, format });
      refresh('A', 'B');
    });
    control.dataset.size = n;
    sizes.append(control);
    return control;
  });
  const swap = button('swap', '交换 A/B', () => {
    matrices = { A: matrices.B, B: matrices.A };
    refresh('A', 'B');
  }, 'swap');
  const reset = button('reset', '重置', () => {
    matrices = examples(size);
    operation = OPERATIONS[0];
    refresh('A', 'B');
  }, 'reset');
  reset.title = '恢复示例矩阵和加法运算';
  toolbar.append(icon('grid'), el('span', 'mcl-size-label', '矩阵阶数'), sizes, swap, el('span', 'mcl-divider'), reset);

  function paste(id, text) {
    try {
      matrices[id] = parseMatrixText(text).map(row => row.map(String));
      refresh(id);
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  function editor(id) {
    const card = el('section', 'mcl-card mcl-editor');
    card.dataset.editor = id;
    const controls = el('div', 'mcl-controls');
    const heading = el('h2', '', `矩阵 ${id}`);
    const badge = el('span', 'mcl-badge');
    const presets = el('div', 'mcl-dropdown mcl-presets');
    for (const preset of MATRIX_PRESETS) {
      const option = button('fill', preset.name, () => {
        closeMenu();
        matrices[id] = preset.matrix.map(row => row.map(String));
        refresh(id);
        trigger.focus();
      });
      option.dataset.preset = preset.id;
      option.append(el('small', '', dimensions(preset.matrix)));
      presets.append(option);
    }
    const trigger = button('presets', '预设');
    trigger.append(icon('down'));
    const fromClipboard = button('paste', '粘贴', async () => {
      try {
        const text = await clipboard('readText');
        if (!disposed) paste(id, text);
      } catch {
        notify('无法读取剪贴板，请选中格子后直接粘贴。', 'error');
      }
    }, 'paste');
    const clear = button('clear', '清空', () => {
      matrices[id] = matrices[id].map(row => row.map(() => ''));
      refresh(id);
    }, 'clear');
    fromClipboard.setAttribute('aria-label', `粘贴到矩阵 ${id}`);
    clear.setAttribute('aria-label', `清空矩阵 ${id}`);
    controls.append(heading, badge, menu(trigger, presets), fromClipboard, clear);
    const grid = el('div', 'mcl-brackets mcl-grid');
    card.append(controls, grid);
    return { card, badge, grid };
  }

  const editors = { A: editor('A'), B: editor('B') };
  const pair = el('div', 'mcl-pair');
  pair.append(editors.A.card, editors.B.card);

  function renderGrid(id) {
    const { grid, badge } = editors[id];
    const matrix = matrices[id];
    badge.textContent = dimensions(matrix);
    const cols = matrix[0].length;
    grid.style.setProperty('--cols', cols);
    grid.replaceChildren(...matrix.flatMap((row, i) => row.map((value, j) => {
      const cell = el('input', 'mcl-cell');
      cell.type = 'text';
      cell.inputMode = 'decimal';
      cell.autocomplete = 'off';
      cell.spellcheck = false;
      cell.placeholder = '0';
      cell.value = value;
      cell.dataset.matrix = id;
      cell.dataset.row = i;
      cell.dataset.col = j;
      cell.setAttribute('aria-label', `矩阵 ${id} 第 ${i + 1} 行第 ${j + 1} 列`);
      return cell;
    })));
  }

  on(app, 'input', ({ target }) => {
    const { matrix, row, col } = target.dataset;
    if (!matrix) return;
    matrices[matrix][row][col] = target.value;
    edited = true;
    calculate();
  });
  on(app, 'paste', event => {
    const id = event.target.dataset.matrix;
    const text = event.clipboardData?.getData('text/plain');
    if (id && text && /[\s,，]/.test(text.trim())) {
      event.preventDefault();
      paste(id, text);
    }
  });
  on(app, 'keydown', event => {
    if (event.key === 'Escape' && openMenu) {
      openMenu.trigger.focus();
      closeMenu();
      return;
    }
    const { matrix, row, col } = event.target.dataset;
    if (!matrix || event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey) return;
    const offsets = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Enter: [1, 0] };
    const offset = offsets[event.key];
    if (!offset) return;
    const i = Number(row) + offset[0];
    const j = Number(col) + offset[1];
    if (matrices[matrix][i]?.[j] === undefined) return;
    event.preventDefault();
    const cell = editors[matrix].grid.children[i * matrices[matrix][0].length + j];
    cell.focus();
    cell.select();
  });

  function expression(label) {
    const math = el('span', 'mcl-math');
    for (const part of label.split(/([AB])/)) {
      if (part) math.append(el(part === 'A' || part === 'B' ? 'i' : 'span', '', part));
    }
    return math;
  }

  const properties = el('div', 'mcl-properties');
  properties.setAttribute('role', 'group');
  properties.setAttribute('aria-label', 'A 的性质');

  function property(name, text, value) {
    const badge = el('span', 'mcl-property', text);
    badge.dataset.property = name;
    if (value !== undefined) badge.append(el('b', '', ` ${value}`));
    properties.append(badge);
  }

  function renderProperties(a) {
    properties.replaceChildren(el('strong', '', 'A 的性质'));
    property('size', dimensions(matrices.A));
    if (!a) {
      property('error', '等待有效数字');
      return;
    }
    let info;
    try {
      info = inspectMatrixProperties(a);
    } catch (error) {
      property('error', error.message);
      return;
    }
    property('rank', '秩 (rank)', info.rank);
    property('frobeniusNorm', 'Frobenius 范数', formatNumber(info.frobeniusNorm));
    property('isSymmetric', info.isSquare ? (info.isSymmetric ? '对称' : '非对称') : '对称：不适用');
    property('isSingular', info.isSquare ? (info.isSingular ? '奇异' : '非奇异') : '奇异：不适用');
  }

  const operations = el('div', 'mcl-operations');
  operations.setAttribute('role', 'group');
  operations.setAttribute('aria-label', '选择运算');
  const opButtons = OPERATIONS.map(op => {
    const control = button('operation', '', () => {
      operation = op;
      calculate();
    });
    control.dataset.op = op.id;
    control.title = op.title;
    control.append(expression(op.label));
    operations.append(control);
    return control;
  });

  const output = el('section', 'mcl-card mcl-output');
  const preview = el('div', 'mcl-preview');
  const resultHeader = el('div', 'mcl-result-heading');
  const shapeBadge = el('span', 'mcl-badge');
  resultHeader.append(el('h2', '', '计算结果'), shapeBadge);
  const equation = el('div', 'mcl-equation');
  equation.setAttribute('aria-live', 'polite');
  preview.append(surface(doc), resultHeader, equation);

  const exporter = el('div', 'mcl-exporter');
  const formats = el('div', 'mcl-formats');
  const formatButtons = Object.entries(FORMATS).map(([key, label]) => {
    const control = button('format', label, () => {
      format = key;
      edited = true;
      preferences(api, win, { size, format });
      renderExport();
    });
    control.dataset.format = key;
    formats.append(control);
    return control;
  });
  const copy = button('copy', '复制', async () => {
    const name = FORMATS[format];
    try {
      await clipboard('writeText', exportText);
      notify(`已复制 ${name}`);
    } catch {
      notify('复制失败，请选中预览文本手动复制。', 'error');
    }
  }, 'copy');
  formats.append(copy);
  const codeBox = el('div', 'mcl-code-box');
  const code = el('pre', 'mcl-code');
  const environment = el('select', 'mcl-environment');
  environment.setAttribute('aria-label', 'LaTeX 矩阵环境');
  for (const name of ['bmatrix', 'pmatrix']) {
    const option = el('option', '', name);
    option.value = name;
    environment.append(option);
  }
  environment.value = 'bmatrix';
  on(environment, 'change', renderExport);
  codeBox.append(code, environment);
  exporter.append(formats, codeBox);
  output.append(preview, exporter);
  const calculation = el('div', 'mcl-calculation');
  calculation.append(properties, operations);
  main.append(toolbar, pair, calculation, output);
  app.append(header, main, notice);
  root.append(app);

  function renderExport() {
    for (const control of formatButtons) {
      control.setAttribute('aria-pressed', String(control.dataset.format === format));
    }
    copy.disabled = result === undefined;
    copy.setAttribute('aria-label', `复制 ${FORMATS[format]}`);
    environment.hidden = format !== 'latex' || !Array.isArray(result);
    if (result === undefined) exportText = '';
    else if (typeof result === 'number') exportText = formatNumber(result, format);
    else if (format === 'latex') exportText = formatMatrixLatex(result, environment.value);
    else if (format === 'markdown') exportText = formatMatrixMarkdown(result);
    else exportText = result.map(row => row.map(formatNumber).join('\t')).join('\n');
    code.textContent = exportText || '等待有效的计算结果';
    if (!environment.hidden) {
      code.replaceChildren(...exportText.split(/(\\begin|\\end|\\\\|&)/).map((part, i) =>
        el('span', i % 2 ? 'mcl-token' : '', part)));
    }
  }

  function readGrid(id) {
    return matrices[id].map((row, i) => row.map((value, j) => {
      try {
        return parseMatrixEntry(value.trim() || '0');
      } catch {
        throw new Error(`矩阵 ${id} 第 ${i + 1} 行第 ${j + 1} 列请输入有效数字。`);
      }
    }));
  }

  function calculate() {
    opButtons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(OPERATIONS[i] === operation)));
    let a;
    try {
      const { label, run, binary } = operation;
      a = readGrid('A');
      result = binary ? run(a, readGrid('B')) : run(a);
      const isMatrix = Array.isArray(result);
      shapeBadge.textContent = isMatrix ? dimensions(result) : '标量';
      const value = el('div', isMatrix ? 'mcl-brackets mcl-values' : 'mcl-scalar');
      if (isMatrix) {
        value.style.setProperty('--cols', result[0].length);
        for (const x of result.flat()) value.append(el('span', '', formatNumber(x)));
      } else {
        value.textContent = formatNumber(result);
      }
      equation.replaceChildren(expression(label), el('span', 'mcl-equals', '='), value);
    } catch (error) {
      result = undefined;
      shapeBadge.textContent = '';
      equation.replaceChildren(icon('alert'), el('span', 'mcl-error', error.message));
    }
    renderProperties(a);
    renderExport();
  }

  function refresh(...ids) {
    edited = true;
    ids.forEach(renderGrid);
    sizeButtons.forEach((btn, i) => {
      const n = SIZES[i];
      const selected = Object.values(matrices).every(m => m.length === n && m[0].length === n);
      btn.setAttribute('aria-pressed', String(selected));
    });
    calculate();
  }

  refresh('A', 'B');
  edited = false;
  if (saved?.then) {
    saved.then(data => {
      if (disposed || edited) return;
      ({ size, format } = decodePreferences(data));
      matrices = examples(size);
      refresh('A', 'B');
    });
  }

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(noticeTimer);
      for (const remove of removers) remove();
      app.remove();
      releaseStyles();
    },
  };
}
