import {
  CALC_PRESETS, UNIT_GROUPS, appendHistory, convertUnit, deserializeHistory,
  evaluateExpression, formatConversionLine, formatNumber, serializeHistory, unitSymbol,
} from './calc-core.mjs';
import { injectCalcStyles } from './calc-styles.mjs';

const STORAGE_KEY = 'unit-formula-calc:history:v1';
let memoryHistory = null;
let instanceId = 0;

function historyStore(host, win) {
  const stores = [];
  function add(store) {
    if (typeof store?.get === 'function' && typeof store.set === 'function') {
      stores.push({ read: () => store.get(STORAGE_KEY), write: v => store.set(STORAGE_KEY, v) });
    } else if (typeof store?.getItem === 'function' && typeof store.setItem === 'function') {
      stores.push({ read: () => store.getItem(STORAGE_KEY), write: v => store.setItem(STORAGE_KEY, v) });
    }
  }
  add(host);
  try { add(win.localStorage); } catch { /* 无存储权限的嵌入页 */ }
  stores.push({ read: () => memoryHistory, write: v => { memoryHistory = v; } });

  return async (method, value) => {
    while (stores.length) {
      try { return await stores[0][method](value); } catch { stores.shift(); }
    }
  };
}

const ICONS = {
  calculator: 'M5 2.5h14a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 20V4A1.5 1.5 0 0 1 5 2.5ZM7.5 7h9M8 12h.2m3.8 0h.2m3.8 0h.2M8 17h.2m3.8 0h.2m3.8 0h.2',
  formula: 'M14 4c-3-2-5 0-5.5 3l-2 10c-.5 3-2 4-4.5 3m2-10h8m2 2 7 7m0-7-7 7',
  swap: 'M3 7h17l-4-4m5 14H4l4 4',
  copy: 'M8 10a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2ZM15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1',
  erase: 'M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-7-7ZM12 9l6 6m0-6-6 6',
  history: 'M3 4v5h5M3 9a9 9 0 1 1 .5 7M12 7v5l3.5 2',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
};

function createView(doc, api) {
  const win = doc.defaultView ?? globalThis;
  const cleanups = [];
  let disposed = false;
  let toastTimer;

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    const path = doc.createElementNS(ns, 'path');
    svg.setAttribute('aria-hidden', 'true');
    if (name === 'wave') {
      svg.setAttribute('class', 'ufc-wave');
      svg.setAttribute('viewBox', '0 0 360 120');
      svg.setAttribute('preserveAspectRatio', 'none');
      path.setAttribute('d', 'M0 94C82 94 85 19 148 19S230 107 285 107S344 49 380 31M0 105C50 105 76 43 131 43S199 83 257 83S320 11 376 11');
    } else {
      svg.setAttribute('class', 'ufc-icon');
      svg.setAttribute('viewBox', '0 0 24 24');
      path.setAttribute('d', ICONS[name]);
    }
    svg.append(path);
    return svg;
  }

  function button(className, label, glyph, showLabel = true) {
    const node = el('button', className);
    node.setAttribute('aria-label', label);
    if (glyph) node.append(icon(glyph));
    if (showLabel) node.append(label);
    else node.title = label;
    return node;
  }

  function listen(target, event, handler) {
    target.addEventListener(event, handler);
    cleanups.push(() => target.removeEventListener(event, handler));
  }

  const toast = el('div', 'ufc-toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  async function notify(message, kind) {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return await api.toast(message, kind);
      if (typeof api.toast?.[kind] === 'function') return await api.toast[kind](message);
    } catch { /* 宿主的提示不可用时，在插件内显示。 */ }
    if (disposed) return;
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2200);
  }

  async function copy(text, success = '结果已复制') {
    for (const getClipboard of [() => api.clipboard, () => win.navigator?.clipboard]) {
      try {
        const clipboard = getClipboard();
        if (typeof clipboard === 'function') await clipboard(text);
        else if (typeof clipboard?.writeText === 'function') await clipboard.writeText(text);
        else if (typeof clipboard?.copy === 'function') await clipboard.copy(text);
        else continue;
        return notify(success, 'success');
      } catch { if (disposed) return; }
    }
    return notify('无法访问剪贴板，请选择结果手动复制', 'error');
  }

  function screen(label) {
    const node = el('div', 'ufc-screen');
    const bar = el('div', 'ufc-screen-bar');
    const copyButton = button('ufc-copy', '复制', 'copy');
    copyButton.setAttribute('aria-label', `复制${label}`);
    const output = el('output', 'ufc-output');
    output.setAttribute('aria-label', label);
    output.setAttribute('aria-live', 'polite');
    bar.append(el('span', '', label), copyButton);
    node.append(icon('wave'), bar, output);
    let text = '';
    listen(copyButton, 'click', () => copy(text));
    return {
      node,
      show(value, unit = '') {
        text = formatNumber(value);
        copyButton.disabled = false;
        output.className = `ufc-output${text.length > 12 ? ' ufc-compact' : ''}`;
        output.textContent = text;
        if (unit) output.append(el('small', '', unit));
      },
      error(message) {
        copyButton.disabled = true;
        output.className = 'ufc-output ufc-error';
        output.textContent = message;
      },
    };
  }

  function dispose() {
    disposed = true;
    clearTimeout(toastTimer);
    for (const unbind of cleanups) unbind();
    cleanups.length = 0;
  }

  return { el, icon, button, listen, screen, copy, toast, dispose, get disposed() { return disposed; } };
}

const FUNCTION_KEYS = ['sqrt', 'abs', 'round', 'floor', 'ceil', 'sin', 'cos', 'tan', 'ln', 'log10'];
const KEYS = [
  'C', '(', ')', '%', '/',
  '7', '8', '9', '^', '*',
  '4', '5', '6', 'pi', '-',
  '1', '2', '3', 'e', '+',
  '0', '.', 'ans', '=',
];
const KEY_LABELS = { pi: 'π', ans: 'Ans', '*': '×', '/': '÷', '-': '−', '^': 'xʸ' };

function calculator(view, store) {
  const { el, button, icon, listen } = view;
  const layout = el('div', 'ufc-layout');
  const main = el('div', 'ufc-panel ufc-main');
  const display = view.screen('计算结果');
  display.show(0);

  const field = el('div', 'ufc-expression');
  const input = el('input');
  input.type = 'text';
  input.placeholder = '输入算式，如 (12 + 8) * 3';
  input.setAttribute('aria-label', '算式');
  input.autocomplete = 'off';
  input.spellcheck = false;
  const erase = button('ufc-erase', '退格', 'erase', false);
  field.append(icon('formula'), input, erase);

  function fillExpression(expression) {
    input.value = expression;
    input.focus();
    input.setSelectionRange(expression.length, expression.length);
  }

  const presets = el('details', 'ufc-presets');
  const choices = el('div', 'ufc-preset-grid');
  for (const { label, expression, description } of CALC_PRESETS) {
    const choice = button('ufc-preset', label);
    choice.setAttribute('aria-description', description);
    choice.append(el('small', '', description));
    listen(choice, 'click', () => {
      presets.open = false;
      fillExpression(expression);
    });
    choices.append(choice);
  }
  presets.append(el('summary', '', '常用模板'), choices);

  const side = el('aside', 'ufc-panel ufc-side');
  const header = el('div', 'ufc-side-header');
  const clear = button('ufc-clear', '清空', 'trash');
  clear.setAttribute('aria-label', '清空历史记录');
  header.append(icon('history'), el('h3', '', '历史记录'), clear);
  const historyList = el('div', 'ufc-history');
  const empty = el('div', 'ufc-empty');
  empty.append(icon('history'), el('strong', '', '暂无历史记录'), el('span', '', '计算后，点击记录可回填算式'));
  side.append(header, empty, historyList);

  let history = [];
  let ans = 0;
  let loaded = false;
  let cleared = false;
  let writes = Promise.resolve();

  function renderHistory() {
    empty.hidden = history.length > 0;
    clear.disabled = history.length === 0;
    historyList.hidden = history.length === 0;
    historyList.replaceChildren();
    for (const [index, entry] of history.entries()) {
      const row = el('button', 'ufc-record');
      row.dataset.index = index;
      row.title = `回填：${entry.expression}`;
      row.append(el('span', '', entry.expression), el('strong', '', `= ${formatNumber(entry.result)}`));
      historyList.append(row);
    }
    historyList.scrollTop = 0;
  }

  function saveHistory() {
    if (!loaded) return;
    const snapshot = serializeHistory(history);
    writes = writes.then(() => store('write', snapshot));
  }

  renderHistory();
  store('read').then(raw => {
    // 读取期间可正常使用；新计算始终排在旧记录之前，清空操作优先。
    const changed = cleared || history.length > 0;
    if (!cleared) {
      history = history.reduceRight((list, entry) => appendHistory(list, entry), deserializeHistory(raw));
      ans = history[0]?.result ?? 0;
    }
    loaded = true;
    if (changed) saveHistory();
    if (!view.disposed) renderHistory();
  });

  function calculate() {
    try {
      const result = evaluateExpression(input.value, ans);
      display.show(result);
      ans = result;
      history = appendHistory(history, input.value, result);
      renderHistory();
      saveHistory();
    } catch (error) {
      display.error(error.message);
    }
  }

  function press(key) {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const selected = input.value.slice(start, end);
    if (key === '=') {
      calculate();
    } else if (key === 'C') {
      input.value = '';
      display.show(0);
    } else if (key === 'erase') {
      const pair = !selected && input.value.slice(start - 1, start + 1) === '()';
      input.setRangeText('', selected ? start : Math.max(0, start - 1), pair ? end + 1 : end, 'end');
    } else if (FUNCTION_KEYS.includes(key)) {
      input.setRangeText(`${key}(${selected})`, start, end, 'end');
      if (!selected) input.setSelectionRange(start + key.length + 1, start + key.length + 1);
    } else if (key === ')' && !selected && input.value[start] === ')') {
      input.setSelectionRange(start + 1, start + 1);
    } else {
      input.setRangeText(key, start, end, 'end');
    }
    input.focus();
  }

  listen(input, 'keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      press(event.key === 'Enter' ? '=' : 'C');
    }
  });
  listen(erase, 'click', () => press('erase'));
  listen(clear, 'click', () => {
    history = [];
    cleared = true;
    ans = 0;
    renderHistory();
    saveHistory();
  });
  listen(historyList, 'click', event => {
    const row = event.target.closest('.ufc-record');
    if (!row) return;
    const entry = history[row.dataset.index];
    fillExpression(entry.expression);
    display.show(entry.result);
  });

  function keypad(keys, className) {
    const pad = el('div', className);
    for (const key of keys) {
      const node = el('button', 'ufc-key', KEY_LABELS[key] ?? key);
      if (key === '=') node.classList.add('ufc-equals');
      if (key === 'C') node.classList.add('ufc-reset');
      if ('+-*/%^()'.includes(key)) node.classList.add('ufc-op');
      if (['ans', 'e', 'pi'].includes(key)) node.classList.add('ufc-constant');
      if (key === '%') node.title = '取余';
      if (key === '^') node.title = '乘方';
      if (key === 'ans') node.title = '上次计算结果';
      listen(node, 'click', () => press(key));
      pad.append(node);
    }
    return pad;
  }

  const hints = el('div', 'ufc-hints');
  hints.append(el('span', '', '三角函数使用弧度'), el('span', '', 'Enter 计算 · Esc 清除'));
  main.append(display.node, field, presets, keypad(FUNCTION_KEYS, 'ufc-functions'), keypad(KEYS, 'ufc-keys'), hints);
  layout.append(main, side);
  return layout;
}

const GROUPS = {
  length: ['长度', 'm', 'cm', 1],
  area: ['面积', 'm2', 'cm2', 1],
  speed: ['速率', 'm_s', 'km_h', 10],
  weight: ['重量', 'kg', 'lb', 1],
  temperature: ['温度', 'C', 'F', 0],
  angle: ['角度', 'deg', 'rad', 180],
  css: ['CSS', 'px', 'rem', 16],
};
const UNIT_NAMES = {
  mm: '毫米', cm: '厘米', m: '米', km: '千米', in: '英寸', ft: '英尺',
  mm2: '平方毫米', cm2: '平方厘米', m2: '平方米', km2: '平方千米', ha: '公顷', ft2: '平方英尺',
  m_s: '米每秒', km_h: '千米每小时', mph: '英里每小时', knot: '节',
  g: '克', kg: '千克', lb: '磅', oz: '盎司', C: '摄氏度', F: '华氏度', K: '开尔文',
  deg: '度', rad: '弧度', px: '像素', rem: '根字号倍数', pt: '点',
};

function converter(view) {
  const { el, button, icon, listen } = view;
  const layout = el('div', 'ufc-layout');
  const main = el('div', 'ufc-panel ufc-main');
  const display = view.screen('换算结果');
  const groups = el('div', 'ufc-groups');
  groups.setAttribute('role', 'group');
  groups.setAttribute('aria-label', '单位组');
  const numbers = el('div', 'ufc-numbers');
  const pair = el('div', 'ufc-pair');
  const amount = el('input');
  const rootPx = el('input');
  for (const input of [amount, rootPx]) {
    input.type = 'number';
    input.step = 'any';
  }
  rootPx.value = '16';
  const from = el('select');
  const to = el('select');
  const swap = button('ufc-swap', '互换单位', 'swap', false);
  function field(label, control) {
    const wrapper = el('label', 'ufc-field', label);
    wrapper.append(control);
    return wrapper;
  }
  const rootField = field('根字号 (px)', rootPx);
  numbers.append(field('输入数值', amount), rootField);
  pair.append(field('从', from), swap, field('换算为', to));
  main.append(display.node, groups, numbers, pair);

  const side = el('aside', 'ufc-panel ufc-side');
  const header = el('div', 'ufc-side-header');
  header.append(icon('list'), el('h3', '', '全组对照'));
  const list = el('div', 'ufc-comparison');
  side.append(header, list);
  layout.append(main, side);

  let group;
  let converted;
  const groupButtons = new Map();
  const rows = new Map();

  function conversionArgs(unit) {
    return [amount.valueAsNumber, from.value, unit, group, { rootPx: rootPx.valueAsNumber }];
  }

  function update() {
    for (const [unit, { row, result, copyLine }] of rows) {
      const selected = unit === to.value;
      row.setAttribute('aria-pressed', String(selected));
      try {
        const value = convertUnit(...conversionArgs(unit));
        result.textContent = formatNumber(value);
        copyLine.disabled = false;
        if (selected) {
          converted = value;
          display.show(value, unitSymbol(unit));
        }
      } catch (error) {
        result.textContent = '—';
        copyLine.disabled = true;
        if (selected) {
          converted = undefined;
          display.error(error.message);
        }
      }
    }
  }

  function changeGroup(next) {
    if (next === group) return;
    group = next;
    for (const [key, node] of groupButtons) node.setAttribute('aria-pressed', String(key === group));
    rootField.hidden = group !== 'css';
    from.replaceChildren();
    to.replaceChildren();
    list.replaceChildren();
    rows.clear();
    for (const unit of UNIT_GROUPS[group]) {
      for (const select of [from, to]) {
        const option = el('option', '', `${UNIT_NAMES[unit]} (${unitSymbol(unit)})`);
        option.value = unit;
        select.append(option);
      }
      const line = el('div', 'ufc-unit-line');
      const row = el('button', 'ufc-unit-row');
      const name = el('span', '', UNIT_NAMES[unit]);
      name.append(el('small', '', unitSymbol(unit)));
      const result = el('strong');
      row.append(name, result);
      const copyLine = button('ufc-copy-line', `复制 ${unitSymbol(unit)} 对照`, 'copy', false);
      row.dataset.unit = copyLine.dataset.unit = unit;
      rows.set(unit, { row, result, copyLine });
      line.append(row, copyLine);
      list.append(line);
    }
    const [, source, target, initial] = GROUPS[group];
    from.value = source;
    to.value = target;
    amount.value = String(initial);
    update();
  }

  for (const [key, [label]] of Object.entries(GROUPS)) {
    const node = button('ufc-group', label);
    groupButtons.set(key, node);
    groups.append(node);
    listen(node, 'click', () => changeGroup(key));
  }
  for (const control of [amount, rootPx]) listen(control, 'input', update);
  for (const control of [from, to]) listen(control, 'change', update);
  listen(swap, 'click', () => {
    [from.value, to.value] = [to.value, from.value];
    if (converted !== undefined) amount.value = formatNumber(converted);
    update();
  });
  listen(list, 'click', event => {
    const action = event.target.closest('button');
    if (!action || action.disabled) return;
    const unit = action.dataset.unit;
    if (action === rows.get(unit).copyLine) {
      view.copy(formatConversionLine(...conversionArgs(unit)), '换算对照已复制');
      return;
    }
    to.value = unit;
    update();
  });
  changeGroup('length');
  return layout;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = createView(doc, api);
  const { el, button, icon, listen } = view;
  const prefix = `ufc-${++instanceId}`;
  const app = el('section', 'ufc');
  app.setAttribute('aria-label', '计算器与单位换算');
  const shell = el('div', 'ufc-shell');
  const header = el('header', 'ufc-header');
  const title = el('h2', 'ufc-title');
  title.append(icon('calculator'), '计算器');
  const tablist = el('div', 'ufc-tabs');
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', '计算工具');
  const tabs = [button('ufc-tab', '安全算式', 'formula'), button('ufc-tab', '单位换算', 'swap')];
  const panels = [calculator(view, historyStore(api.storage, doc.defaultView ?? globalThis)), converter(view)];
  function activate(index) {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
  }
  tabs.forEach((tab, i) => {
    tab.id = `${prefix}-tab-${i}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', `${prefix}-panel-${i}`);
    panels[i].id = `${prefix}-panel-${i}`;
    panels[i].setAttribute('role', 'tabpanel');
    panels[i].setAttribute('aria-labelledby', tab.id);
    listen(tab, 'click', () => activate(i));
    listen(tab, 'keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - i;
      activate(next);
      tabs[next].focus();
    });
  });
  activate(0);
  tablist.append(...tabs);
  header.append(title, tablist);
  shell.append(header, ...panels);
  app.append(shell, view.toast);
  const release = injectCalcStyles(doc);
  root.append(app);
  return {
    dispose() {
      if (view.disposed) return;
      view.dispose();
      app.remove();
      release();
    },
  };
}
