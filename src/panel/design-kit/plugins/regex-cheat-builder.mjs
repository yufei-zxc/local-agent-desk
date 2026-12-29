import {
  BLOCK_TYPES, BUILDER_RECIPES, PREFIXES, REGEX_PRESETS, MAX_SAMPLE_LENGTH,
  compileBlockDetails, testPatternSafely, exportBlocksJson, importBlocksJson, formatCodeSnippet,
} from './regex-blocks-core.mjs';
import { injectRegexBlocksStyles } from './regex-blocks-styles.mjs';

const icons = {
  cube: 'M12 2 2.8 7v10l9.2 5 9.2-5V7L12 2Zm0 20V12M3 7l9 5 9-5M7.5 4.5l9 5v4.2',
  blocks: 'M3 3h7v7H3zM14 14h7v7h-7zM3 14h7v7H3zM17.5 3v7M14 6.5h7',
  book: 'M3 4h5q4 0 4 3 0-3 4-3h5v15h-5q-4 0-4 2 0-2-4-2H3zM12 7v14',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9.3 9a2.8 2.8 0 1 1 4.3 2.4Q12 12.2 12 14M12 17h.01',
  moon: 'M20.8 14A9.2 9.2 0 0 1 10 3.2 9.2 9.2 0 1 0 20.8 14Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  layers: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  reset: 'M3 4v6h6M3.3 10A9 9 0 1 1 5 18',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  up: 'm6 15 6-6 6 6', down: 'm6 9 6 6 6-6', close: 'm6 6 12 12M6 18 18 6',
  play: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M10 8l6 4-6 4z',
  list: 'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
  ok: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0m-14 0 3 3 5-6',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v5m0-9v.2',
  bulb: 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9H9Zm1 4h4',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0m-2 6 6 6',
  back: 'M20 12H4m7-7-7 7 7 7', add: 'M5 12h14M12 5v14',
};

const flagsKey = 'regex-cheat-builder:flags';
const flagLabels = { g: '全局匹配', i: '忽略大小写', m: '多行模式', s: '点号包含换行', u: 'Unicode 模式' };
const flagKeys = Object.keys(flagLabels);
const languages = { js: 'JS', python: 'Python', grep: 'grep' };
const modes = { exact: '恰好', range: '范围', oneOrMore: '至少一次', zeroOrMore: '零次或多次' };
const definitions = new Map(BLOCK_TYPES.map(block => [block.type, block]));
const tones = {
  start: 'violet', end: 'violet', digit: 'blue', letter: 'blue', alnum: 'blue', han: 'blue',
  any: 'cyan', space: 'cyan', literal: 'green', optional: 'amber', prefix: 'green', quantifier: 'amber',
};
let memoryFlags;
let instance = 0;

// Hosts can expose either the design-kit get/set pair or a Storage-shaped API.
function preferences(api, win) {
  const providers = [() => api.storage, () => win.localStorage, () => ({
    get: () => memoryFlags, set: (_, value) => { memoryFlags = value; },
  })];
  async function access(value) {
    for (const provide of providers) {
      try {
        const store = provide();
        if (!store) continue;
        if (value === undefined) {
          const saved = await (store.get ?? store.getItem).call(store, flagsKey);
          if (typeof saved === 'string' && /^[gimsu]*$/.test(saved)) return saved;
        } else {
          await (store.set ?? store.setItem).call(store, flagsKey, value);
          return;
        }
      } catch { /* A disabled or unavailable provider falls through to the next tier. */ }
    }
  }
  let pending = Promise.resolve();
  return { read: () => access(), write(value) { pending = pending.then(() => access(value)); } };
}

function expressionText({ pattern, flags }) {
  return new RegExp(pattern, flags).toString();
}

function recipeBlocks(recipe) {
  return recipe.blocks.map(block => ({ ...block }));
}

function newBlock(type) {
  if (type === 'quantifier') return { type, mode: 'exact', count: 2 };
  if (type === 'prefix') return { type, value: PREFIXES[0] };
  if (type === 'literal' || type === 'optional') return { type, text: '' };
  return { type };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const release = injectRegexBlocksStyles(doc);
  const prefs = preferences(api, win);
  const id = `rcb-${++instance}`;
  let disposed = false;
  let toastTimer;
  let tab = 'builder';
  let blocks = recipeBlocks(BUILDER_RECIPES[0]);
  let sample = BUILDER_RECIPES[0].sample;
  let flags = 'i';
  let flagsChanged = false;
  let selected = null;
  let presetSample = '';
  let category = '全部';
  let search = '';
  let current;
  let ui = {};

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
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

  function button(action, label, glyph, className = '', title = '') {
    const node = el('button', `rb-button ${className}`);
    node.type = 'button';
    node.dataset.action = action;
    if (glyph) node.append(icon(glyph));
    if (label) node.append(el('span', '', label));
    if (title) {
      node.title = title;
      node.setAttribute('aria-label', title);
    }
    return node;
  }

  function heading(text, glyph, ...tools) {
    const bar = el('div', 'rb-heading');
    const title = el('h2', 'rb-title', text);
    bar.append(icon(glyph), title, ...tools);
    return bar;
  }

  function card(title, glyph, className, ...tools) {
    const section = el('section', `rb-card ${className}`);
    section.append(heading(title, glyph, ...tools));
    return section;
  }

  function badge(type, text = definitions.get(type).symbol) {
    const node = el('code', 'rb-badge', text);
    node.dataset.tone = tones[type];
    return node;
  }

  const shell = el('div', 'rcb');
  const header = el('header', 'rb-header');
  const toolbar = el('div', 'rb-toolbar');
  const brand = el('div', 'rb-brand');
  const logo = el('span', 'rb-logo');
  logo.append(icon('cube'));
  brand.append(logo, el('h1', '', '正则积木'));
  const tabs = el('div', 'rb-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '正则工作区');
  const tabButtons = [button('builder', '积木拼装', 'blocks'), button('library', '常用模板库', 'book')];
  for (const item of tabButtons) {
    item.id = `${id}-${item.dataset.action}`;
    item.setAttribute('role', 'tab');
    item.setAttribute('aria-controls', `${id}-content`);
    tabs.append(item);
  }
  const helpButton = button('help', '使用说明', 'help', 'rb-help-button');
  helpButton.setAttribute('aria-expanded', 'false');
  helpButton.setAttribute('aria-controls', `${id}-help`);
  const themeButton = button('theme', '', 'moon', 'rb-theme', '切换明暗主题');
  toolbar.append(brand, tabs, helpButton, themeButton);
  header.append(toolbar);
  const main = el('div', 'rb-main');
  const help = el('aside', 'rb-card rb-help');
  help.id = `${id}-help`;
  help.hidden = true;
  help.append(heading('使用说明', 'help', button('help', '', 'close', '', '关闭说明')),
    el('p', '', '点击积木依次追加，用上下箭头调整位置。量词控制前一块的重复次数；字面文本和可选分组都按原文匹配。'),
    el('p', '', '配方会替换积木和试测样本。复制积木 JSON 可保存积木和修饰符，导入时保留当前试测文本。'),
    el('p', '', '修饰符：g 查找所有匹配，i 忽略大小写，m 按行判断边界，s 让点号包含换行，u 启用 Unicode 模式。试测最多 4000 个字符。'),
    el('p', '', '从模板库载入虚构样本后，可切换正反例或自行试填。返回拼装区可继续编辑原有积木。'));
  const content = el('div', 'rb-content');
  content.id = `${id}-content`;
  content.setAttribute('role', 'tabpanel');
  const toast = el('div', 'rb-toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  main.append(help, content);
  shell.append(header, main, toast);
  root.append(shell);

  async function notify(message, kind = 'success') {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return await api.toast(message, kind);
      if (typeof api.toast?.[kind] === 'function') return await api.toast[kind](message);
    } catch { /* Fall back to the inline notification. */ }
    if (disposed) return;
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2400);
  }

  async function copy(text, label) {
    for (const provide of [() => api.clipboard, () => win.navigator?.clipboard]) {
      if (disposed) return;
      try {
        const clipboard = provide();
        if (typeof clipboard === 'function') await clipboard.call(api, text);
        else if (clipboard?.writeText) await clipboard.writeText(text);
        else continue;
      } catch { continue; }
      notify(`已复制${label}`);
      return;
    }
    notify('复制失败，请检查剪贴板权限。', 'error');
  }

  function outputPanel() {
    const panel = el('section', selected ? 'rb-output rb-preset-output' : 'rb-output');
    const left = el('div', 'rb-expression');
    const label = el('h2', 'rb-output-label');
    label.append(icon('code'), el('span', '', selected ? `正则表达式 · ${selected.label}` : '正则表达式'));
    ui.pattern = el('code', 'rb-pattern');
    left.append(label, ui.pattern);
    const right = el('div', 'rb-output-actions');
    ui.flagButtons = [];
    if (!selected) {
      const group = el('div', 'rb-flags');
      group.append(el('span', '', '修饰符'));
      for (const [flag, title] of Object.entries(flagLabels)) {
        const control = button('flag', flag, '', '', `${flag} · ${title}`);
        control.dataset.flag = flag;
        ui.flagButtons.push(control);
        group.append(control);
      }
      right.append(group);
    }
    ui.copy = button('copy', '复制正则', 'copy', 'rb-copy');
    right.append(ui.copy);
    panel.append(left, right);
    return panel;
  }

  function palette() {
    const section = card('积木库', 'blocks', 'rb-palette', el('span', 'rb-muted', '点击添加'));
    const grid = el('div', 'rb-grid');
    for (const { type, label, example } of BLOCK_TYPES) {
      const item = button('add', '', '', 'rb-tile');
      item.title = `${label} · 例如 ${example}`;
      item.setAttribute('aria-label', `添加${label}`);
      item.dataset.type = type;
      item.append(badge(type), el('span', '', label));
      grid.append(item);
    }
    section.append(grid);
    return section;
  }

  function field(index, key, label, options) {
    const block = blocks[index];
    const input = el(options ? 'select' : 'input', `rb-field rb-${key}`);
    input.dataset.index = index;
    input.dataset.field = key;
    input.setAttribute('aria-label', `第 ${index + 1} 块：${label}`);
    if (options) {
      for (const [value, name] of Object.entries(options)) {
        const option = el('option', '', name);
        option.value = value;
        input.append(option);
      }
    } else if (key === 'text') {
      input.type = 'text';
      input.placeholder = '输入文本';
      input.maxLength = 1024;
      input.spellcheck = false;
    } else {
      input.type = 'number';
      input.min = 0;
      input.max = MAX_SAMPLE_LENGTH;
    }
    input.value = block[key] ?? (key === 'mode' ? 'exact' : '');
    return input;
  }

  function renderRows() {
    ui.count.textContent = blocks.length;
    ui.clear.disabled = !blocks.length;
    ui.rows.replaceChildren();
    ui.rowControls = [];
    if (!blocks.length) {
      const empty = el('div', 'rb-empty');
      empty.append(icon('layers'), el('strong', '', '从积木库添加第一块积木'), button('reset', '载入示例', 'reset'));
      ui.rows.append(empty);
    }
    blocks.forEach(({ type, mode = 'exact' }, index) => {
      const row = el('div', 'rb-row');
      const name = definitions.get(type).label;
      row.append(el('span', 'rb-index', String(index + 1).padStart(2, '0')), badge(type), el('span', 'rb-name', name));
      const config = el('div', 'rb-config');
      if (type === 'literal' || type === 'optional') config.append(field(index, 'text', name));
      if (type === 'prefix') config.append(field(index, 'value', name, Object.fromEntries(PREFIXES.map(p => [p, p]))));
      if (type === 'quantifier') {
        config.append(field(index, 'mode', '量词类型', modes));
        if (mode === 'exact') config.append(field(index, 'count', '重复次数'), el('span', '', '次'));
        if (mode === 'range') config.append(field(index, 'min', '最少次数'), el('span', '', '至'), field(index, 'max', '最多次数'));
      }
      const tools = el('div', 'rb-row-tools');
      const controls = {};
      for (const [action, glyph, title] of [['up', 'up', '上移'], ['down', 'down', '下移'], ['remove', 'close', '删除']]) {
        const control = button(action, '', glyph, '', `${title}第 ${index + 1} 块${name}`);
        control.dataset.index = index;
        control.disabled = (action === 'up' && !index) || (action === 'down' && index === blocks.length - 1);
        controls[action] = control;
        tools.append(control);
      }
      row.append(config, tools);
      ui.rows.append(row);
      ui.rowControls.push(controls);
    });
  }

  function assembly() {
    ui.count = el('span', 'rb-count');
    ui.clear = button('clear', '清空', 'trash');
    const section = card('拼装区', 'layers', 'rb-assembly', ui.count, button('reset', '示例', 'reset', '', '恢复示例'), ui.clear);
    ui.rows = el('div', 'rb-rows');
    renderRows();
    const tip = el('div', 'rb-tip');
    tip.append(icon('bulb'), el('span', '', '量词作用于前一块积木，可用上下箭头调整顺序。'));
    section.append(ui.rows, tip);
    return section;
  }

  function tester() {
    ui.length = el('span', 'rb-muted');
    const section = card('试填测试', 'play', 'rb-tester', ui.length);
    ui.sample = el('textarea', 'rb-sample');
    ui.sample.dataset.field = 'sample';
    ui.sample.setAttribute('aria-label', '试测文本');
    ui.sample.placeholder = '输入文本，即时查看匹配结果';
    ui.sample.spellcheck = false;
    ui.sample.value = selected ? presetSample : sample;
    ui.status = el('div', 'rb-status');
    ui.status.setAttribute('role', 'status');
    section.append(ui.sample, ui.status);
    return section;
  }

  function runTest() {
    const text = ui.sample.value;
    ui.length.textContent = `${text.length} / ${MAX_SAMPLE_LENGTH}`;
    function status(kind, message, matches) {
      ui.status.dataset.state = kind;
      ui.status.replaceChildren(icon(kind === 'match' ? 'ok' : 'info'), el('span', '', message));
      if (matches) {
        const preview = matches.slice(0, 20).map(hit => hit || '空串').join(' · ');
        const hits = el('code', '', preview);
        hits.title = preview;
        ui.status.append(hits);
      }
    }
    if (!current.pattern) return status('idle', '添加积木后即可试测');
    const result = testPatternSafely(current.pattern, current.flags, text);
    if (!result.ok) return status('error', result.error);
    if (!result.matches.length) return status('miss', text ? '未匹配，请检查文本或规则' : '请输入试测文本');
    status('match', result.matches.length === 1 ? '匹配成功' : `匹配 ${result.matches.length} 处`, result.matches);
  }

  function updatePreview() {
    current = selected ?? compileBlockDetails(blocks, flags);
    ui.copy.disabled = !current.pattern || current.pattern.length > 4096;
    ui.pattern.replaceChildren();
    if (selected) ui.pattern.textContent = expressionText(selected);
    else {
      for (const control of ui.exports) control.disabled = ui.copy.disabled;
      for (const control of ui.flagButtons) {
        control.setAttribute('aria-pressed', String(flags.includes(control.dataset.flag)));
      }
      ui.pattern.append(el('span', 'rb-delimiter', '/'));
      ui.explanation.replaceChildren();
      if (!blocks.length) ui.explanation.append(el('p', 'rb-muted', '添加积木后，这里会逐段解释匹配规则。'));
      current.parts.forEach((part, index) => {
        const { type } = blocks[index];
        const token = el('span', '', part);
        token.dataset.tone = tones[type];
        ui.pattern.append(token);
        const line = el('li', 'rb-line');
        const marker = badge(type, part || '—');
        marker.title = part;
        line.append(marker, el('span', '', current.explanation[index]));
        ui.explanation.append(line);
      });
      if (current.pattern) ui.pattern.append(el('span', 'rb-delimiter', '/'), el('span', 'rb-flag-text', current.flags));
      else ui.pattern.replaceChildren(el('span', 'rb-placeholder', '添加积木以生成正则表达式'));
      ui.warning.hidden = !current.warnings.length;
      ui.warning.textContent = current.warnings.join(' ');
    }
    runTest();
  }

  function codeButtons(preset) {
    return Object.entries(languages).map(([language, label]) => {
      const text = language === 'grep' && !preset ? '复制 grep 片段' : `复制 ${label}`;
      const title = preset ? `复制${preset.label}的 ${label} 片段` : `复制 ${label} 片段`;
      const control = button(language, text, '', 'rb-snippet', title);
      if (preset) control.dataset.preset = preset.id;
      return control;
    });
  }

  function builderTools() {
    const bar = el('div', 'rb-shortcuts');
    const recipes = el('div', 'rb-recipes');
    recipes.append(icon('layers'), el('strong', '', '常用配方'));
    for (const recipe of BUILDER_RECIPES) {
      const load = button('recipe', recipe.label);
      load.dataset.recipe = recipe.id;
      load.title = `${recipe.description} 示例：${recipe.sample}`;
      recipes.append(load);
    }
    const tools = el('div', 'rb-exports');
    ui.exports = [...codeButtons(), button('json', '复制积木 JSON')];
    ui.importButton = button('import', '导入 JSON');
    ui.importButton.setAttribute('aria-expanded', 'false');
    ui.importButton.setAttribute('aria-controls', `${id}-import`);
    tools.append(...ui.exports, ui.importButton);
    bar.append(recipes, tools);

    ui.importPanel = el('section', 'rb-import rb-card');
    ui.importPanel.id = `${id}-import`;
    ui.importPanel.hidden = true;
    ui.json = el('textarea', 'rb-sample');
    ui.json.dataset.field = 'json';
    ui.json.setAttribute('aria-label', '积木方案 JSON');
    ui.json.placeholder = '粘贴积木 JSON，导入后替换当前积木和修饰符';
    ui.json.spellcheck = false;
    ui.importError = el('p', 'rb-warning');
    ui.importError.setAttribute('role', 'alert');
    ui.importError.hidden = true;
    ui.importPanel.append(heading('导入积木方案', 'code', button('apply-json', '确认导入', '', 'rb-load'),
      button('import', '', 'close', '', '关闭导入')), ui.json, ui.importError);
    return bar;
  }

  function toggleImport() {
    const open = ui.importPanel.hidden;
    ui.importPanel.hidden = !open;
    ui.importButton.setAttribute('aria-expanded', String(open));
    ui.importError.hidden = true;
    if (!open) ui.json.value = '';
    (open ? ui.json : ui.importButton).focus();
  }

  function presetDetails() {
    const panel = card(selected.label, 'book', 'rb-detail', button('back', '返回拼装区', 'back'));
    panel.append(el('p', '', selected.description), el('span', 'rb-muted', '虚构样本 · 点击填入测试框'));
    for (const key of ['positive', 'negative']) {
      const item = button(key, key === 'positive' ? '正例' : '反例', '', 'rb-example');
      item.append(el('code', '', selected[key]));
      panel.append(item);
    }
    const tools = el('div', 'rb-actions');
    tools.append(...codeButtons(selected));
    panel.append(tools);
    return panel;
  }

  function workspace() {
    ui.warning = el('p', 'rb-warning');
    ui.warning.hidden = true;
    const board = el('div', selected ? 'rb-board rb-selected' : 'rb-board');
    if (selected) board.append(presetDetails(), tester());
    else {
      const side = el('div', 'rb-side');
      const translation = card('白话解释', 'list', 'rb-translation');
      ui.explanation = el('ol', 'rb-explanation');
      translation.append(ui.explanation);
      side.append(tester(), translation);
      board.append(palette(), assembly(), side);
    }
    content.replaceChildren();
    if (!selected) content.append(builderTools(), ui.importPanel);
    content.append(outputPanel(), ui.warning, board);
    updatePreview();
  }

  function filterPresets() {
    for (const chip of ui.chips) chip.setAttribute('aria-pressed', String(category === chip.dataset.category));
    ui.library.replaceChildren();
    const query = search.trim().toLowerCase();
    const results = REGEX_PRESETS.filter(preset => (category === '全部' || category === preset.category) &&
      `${preset.id} ${preset.label} ${preset.description}`.toLowerCase().includes(query));
    if (!results.length) ui.library.append(el('p', 'rb-muted', '没有符合条件的模板，请更换关键词或分类。'));
    for (const preset of results) {
      const panel = card(preset.label, 'code', 'rb-preset', el('span', 'rb-category', preset.category));
      const preview = el('code', 'rb-preview', expressionText(preset));
      preview.title = preview.textContent;
      const actions = el('div', 'rb-actions');
      const load = button('load', '载入试测', 'play', 'rb-load');
      load.dataset.preset = preset.id;
      actions.append(load, ...codeButtons(preset));
      panel.append(el('p', '', preset.description), preview, actions);
      ui.library.append(panel);
    }
  }

  function library() {
    const filters = el('div', 'rb-filters');
    ui.chips = [];
    for (const name of new Set(['全部', ...REGEX_PRESETS.map(p => p.category)])) {
      const chip = button('filter', name === '全部' ? `全部 ${REGEX_PRESETS.length}` : name);
      chip.dataset.category = name;
      ui.chips.push(chip);
      filters.append(chip);
    }
    const box = el('label', 'rb-search');
    const input = el('input');
    input.type = 'search';
    input.placeholder = '搜索模板';
    input.setAttribute('aria-label', '搜索模板');
    input.dataset.field = 'search';
    input.value = search;
    box.append(icon('search'), input);
    filters.append(box);
    ui.library = el('div', 'rb-library');
    content.replaceChildren(filters, ui.library);
    filterPresets();
  }

  function showTab(name) {
    tab = name;
    ui = {};
    for (const control of tabButtons) {
      const active = control.dataset.action === tab;
      control.tabIndex = active ? 0 : -1;
      control.setAttribute('aria-selected', String(active));
    }
    content.setAttribute('aria-labelledby', `${id}-${tab}`);
    if (tab === 'library') library();
    else workspace();
  }

  function onClick(event) {
    const control = event.target.closest('button[data-action]');
    if (!control || !shell.contains(control) || control.disabled) return;
    const { action, type, flag, preset } = control.dataset;
    const index = Number(control.dataset.index);
    switch (action) {
      case 'help':
        help.hidden = !help.hidden;
        helpButton.setAttribute('aria-expanded', String(!help.hidden));
        if (help.hidden) helpButton.focus();
        return;
      case 'theme': {
        const dark = win.getComputedStyle?.(shell).colorScheme === 'dark';
        shell.dataset.theme = dark ? 'light' : 'dark';
        themeButton.replaceChildren(icon(dark ? 'moon' : 'sun'));
        return;
      }
      case 'builder': case 'back': selected = null; showTab('builder'); return;
      case 'library': showTab('library'); return;
      case 'filter': category = control.dataset.category; filterPresets(); return;
      case 'load':
        selected = REGEX_PRESETS.find(item => item.id === preset);
        presetSample = selected.positive;
        showTab('builder');
        ui.sample.focus();
        return;
      case 'positive': case 'negative':
        ui.sample.value = presetSample = selected[action];
        runTest();
        return;
      case 'js': case 'python': case 'grep': case 'json': {
        try {
          if (action === 'json') return copy(exportBlocksJson(blocks, current.flags), '积木 JSON');
          const source = preset ? REGEX_PRESETS.find(item => item.id === preset) : current;
          return copy(formatCodeSnippet(source.pattern, source.flags, action), ` ${languages[action]} 片段`);
        } catch (error) {
          return notify(error.message, 'error');
        }
      }
      case 'import': return toggleImport();
      case 'apply-json': {
        const plan = importBlocksJson(ui.json.value);
        if (!plan.ok) {
          ui.importError.textContent = plan.error;
          ui.importError.hidden = false;
          ui.json.focus();
          return;
        }
        blocks = plan.blocks;
        flags = plan.flags;
        flagsChanged = true;
        toggleImport();
        ui.rows.scrollTop = 0;
        break;
      }
      case 'copy': return copy(expressionText(current), '正则表达式');
      case 'flag':
        flagsChanged = true;
        flags = flagKeys.filter(key => key === flag ? !flags.includes(key) : flags.includes(key)).join('');
        prefs.write(flags);
        updatePreview();
        return;
      case 'clear': blocks = []; break;
      case 'recipe': case 'reset': {
        const recipe = action === 'reset' ? BUILDER_RECIPES[0] : BUILDER_RECIPES.find(r => r.id === control.dataset.recipe);
        blocks = recipeBlocks(recipe);
        ui.sample.value = sample = recipe.sample;
        ui.rows.scrollTop = 0;
        break;
      }
      case 'add': blocks.push(newBlock(type)); break;
      case 'remove': blocks.splice(index, 1); break;
      case 'up': case 'down': {
        const target = action === 'up' ? index - 1 : index + 1;
        [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
        renderRows();
        updatePreview();
        const next = ui.rowControls[target][action];
        (next.disabled ? ui.rowControls[target][action === 'up' ? 'down' : 'up'] : next).focus();
        return;
      }
      default: return;
    }
    renderRows();
    updatePreview();
    if (action === 'add') ui.rows.scrollTop = ui.rows.scrollHeight;
  }

  function onEdit(event) {
    const input = event.target;
    const { field, index } = input.dataset;
    if (!field || (input.tagName === 'SELECT') !== (event.type === 'change')) return;
    if (field === 'search') { search = input.value; filterPresets(); return; }
    if (field === 'json') { ui.importError.hidden = true; return; }
    if (field === 'sample') {
      if (selected) presetSample = input.value;
      else sample = input.value;
      runTest();
      return;
    }
    if (field === 'mode') {
      const mode = input.value;
      const counts = mode === 'range' ? { min: 1, max: 4 } : mode === 'exact' ? { count: 2 } : {};
      blocks[index] = { type: 'quantifier', mode, ...counts };
      renderRows();
    } else blocks[index][field] = input.value;
    updatePreview();
  }

  function onKey(event) {
    if (event.key === 'Escape' && ui.importPanel && !ui.importPanel.hidden) return toggleImport();
    if (event.key === 'Escape' && !help.hidden) helpButton.click();
    if (tabs.contains(event.target) && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : Number(tab === 'builder');
      tabButtons[next].click();
      tabButtons[next].focus();
    }
  }

  const listeners = { click: onClick, input: onEdit, change: onEdit, keydown: onKey };
  for (const [type, fn] of Object.entries(listeners)) shell.addEventListener(type, fn);
  showTab('builder');
  prefs.read().then(saved => {
    if (disposed || flagsChanged || saved === undefined) return;
    flags = flagKeys.filter(flag => saved.includes(flag)).join('');
    if (tab === 'builder' && !selected) updatePreview();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(toastTimer);
      for (const [type, fn] of Object.entries(listeners)) shell.removeEventListener(type, fn);
      shell.remove();
      release();
    },
  };
}
