import {
  BUILTIN_PRESETS, HISTORY_LIMIT, deserializeHistory, exportRegexSnippet, extractPromptVars,
  fillPromptVars, previewReplace, serializeHistory,
} from './regex-core.mjs';
import { injectRegexStyles } from './regex-styles.mjs';

const HISTORY_KEY = 'prompt-regex-lab:history:v1';
const memory = new Map();
let instance = 0;

const SAMPLE = `请为 [品牌] 写一段关于 {{主题}} 的介绍，语气保持 {风格}。
以「{{主题}}」开头，结尾加上 #灵感 和 {{签名}}。
参考：[文档](https://example.com) · v1.2.0 · #6554D9`;

const FLAGS = { g: '全局匹配', i: '忽略大小写', m: '多行锚点', s: '点号匹配换行' };
const ICONS = {
  regex: 'M5 17h.01 M15 4v12 M9.8 7l10.4 6 M9.8 13l10.4-6',
  star: 'M12 3l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9Z',
  down: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M6 18L18 6',
  brackets: 'M8 4H5v16h3M16 4h3v16h-3',
  template: 'M9 3H8a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h1M15 3h1a2 2 0 0 1 2 2v4a3 3 0 0 0 3 3 3 3 0 0 0-3 3v4a2 2 0 0 1-2 2h-1',
  markdown: 'M9 14l6-6M13 5l1-1a4.25 4.25 0 0 1 6 6l-4 4a4.25 4.25 0 0 1-6 0M11 19l-1 1a4.25 4.25 0 0 1-6-6l4-4a4.25 4.25 0 0 1 6 0',
  hex: 'M12 3C10 6 5 11 5 14a7 7 0 1 0 14 0c0-3-5-8-7-11ZM9 15q.5 2 2.5 2.5',
  url: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18',
  version: 'M3 4h9l9 9-8 8-10-10ZM8 8h.01',
  copy: 'M9 9h11v12H9zM5 15H3V3h11v2',
  replace: 'M4 8h15l-4-4M20 16H5l4 4',
};

// 延迟访问 localStorage：一些宿主的沙箱在读取该属性时就会抛错。
function historyStore(api, view) {
  const providers = [() => api.storage, () => view?.localStorage, () => memory];
  let current = 0;
  return async function access(value) {
    while (current < providers.length) {
      try {
        const store = providers[current]();
        const get = store?.getItem ?? store?.get;
        const set = store?.setItem ?? store?.set;
        if (typeof get === 'function' && typeof set === 'function') {
          if (value === undefined) return await get.call(store, HISTORY_KEY);
          return await set.call(store, HISTORY_KEY, value);
        }
      } catch { /* 尝试下一个可用存储 */ }
      current++;
    }
  };
}

async function copyText(text, api, view) {
  for (const get of [() => api.clipboard, () => view?.navigator?.clipboard]) {
    try {
      const clipboard = get();
      if (typeof clipboard === 'function') await clipboard.call(api, text);
      else if (typeof clipboard?.writeText === 'function') await clipboard.writeText(text);
      else continue;
      return true;
    } catch { /* 宿主不可用时尝试浏览器剪贴板 */ }
  }
  return false;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const prefix = `prl-${++instance}`;
  const accessHistory = historyStore(api, view);
  const listeners = [];
  let disposed = false;
  let historyReady = false;
  let history = [];
  let pendingSave = Promise.resolve();
  let noticeTimer;

  function on(node, event, handler) {
    node.addEventListener(event, handler);
    listeners.push(() => node.removeEventListener(event, handler));
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = doc.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  function button(label, className, symbol, iconOnly = false) {
    const node = el('button', className);
    node.type = 'button';
    if (symbol) node.append(icon(symbol));
    if (iconOnly) {
      node.title = label;
      node.setAttribute('aria-label', label);
    } else node.append(el('span', '', label));
    return node;
  }

  function fieldTitle(label, field, id) {
    const title = el('label', 'prl-title', label);
    title.htmlFor = field.id = `${prefix}-${id}`;
    field.spellcheck = false;
    field.autocomplete = 'off';
    return title;
  }

  function heading(left, ...right) {
    const row = el('div', 'prl-heading');
    row.append(left, ...right);
    return row;
  }

  function disclosure(toggle, area, id) {
    area.id = `${prefix}-${id}`;
    toggle.setAttribute('aria-controls', area.id);
    function show(open) {
      area.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    }
    show(false);
    on(toggle, 'click', () => show(area.hidden));
    return show;
  }

  const panel = el('section', 'prl');
  panel.setAttribute('aria-label', '正则与提示词调试器');
  const body = el('div', 'prl-body');
  const brand = el('div', 'prl-brand');
  const logo = el('span', 'prl-logo');
  logo.append(icon('regex'));
  brand.append(logo, el('h2', '', '正则与提示词调试器'));
  const favorites = button('收藏夹', 'prl-quiet prl-favorites', 'star');
  favorites.append(icon('down'));
  const favoriteList = el('div', 'prl-card prl-history');
  const showHistory = disclosure(favorites, favoriteList, 'favorites');
  body.append(heading(brand, favorites), favoriteList);

  const chips = el('div', 'prl-chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', '常用预设');
  const chipButtons = BUILTIN_PRESETS.map(preset => {
    const chip = button(preset.label, 'prl-chip', ICONS[preset.id] && preset.id);
    chip.title = `/${preset.source}/${preset.flags}`;
    on(chip, 'click', () => usePattern(preset));
    chips.append(chip);
    return chip;
  });
  body.append(chips);

  const expression = el('section');
  const pattern = el('input', 'prl-pattern');
  pattern.placeholder = '输入正则表达式';
  const toggles = el('div', 'prl-flags');
  const checks = Object.entries(FLAGS).map(([flag, description]) => {
    const label = el('label');
    const check = el('input');
    check.type = 'checkbox';
    check.value = flag;
    label.title = `${flag} · ${description}`;
    check.setAttribute('aria-label', label.title);
    label.append(check, el('span', '', flag));
    toggles.append(label);
    return check;
  });
  const patternRow = el('div', 'prl-field prl-mono');
  const suffix = el('span', 'prl-delim');
  const save = button('收藏表达式', 'prl-save', 'star', true);
  const error = el('div', 'prl-error');
  error.id = `${prefix}-error`;
  error.setAttribute('role', 'alert');
  pattern.setAttribute('aria-describedby', error.id);
  patternRow.append(el('span', 'prl-delim', '/'), pattern, suffix, save);
  const snippetBar = el('div', 'prl-snippets');
  const manualSnippet = el('pre', 'prl-manual prl-mono');
  manualSnippet.setAttribute('aria-label', '手动复制代码片段');
  const snippetButtons = ['js', 'python'].map(lang => {
    const label = lang === 'js' ? 'JS 正则' : 'Python 正则';
    const action = button(`复制 ${label}`, 'prl-quiet', 'copy');
    on(action, 'click', () => {
      const snippet = exportRegexSnippet(pattern.value, flags(), lang);
      if (snippet) copyResult(snippet, label, manualSnippet);
    });
    snippetBar.append(action);
    return action;
  });
  expression.append(heading(fieldTitle('正则表达式', pattern, 'pattern'), toggles), patternRow, error, snippetBar, manualSnippet);
  body.append(expression);

  const testing = el('section');
  const input = el('textarea', 'prl-text prl-mono');
  input.value = SAMPLE;
  input.rows = 4;
  input.placeholder = '粘贴测试文本，或输入包含占位符的提示词…';
  const length = el('span', 'prl-muted');
  const extract = button('提取提示词变量', 'prl-quiet prl-extract', 'template');
  const variables = el('div', 'prl-card prl-vars');
  const trialValues = Object.create(null);
  const variableTable = el('div', 'prl-var-scroll');
  const trial = el('div', 'prl-trial');
  const trialStatus = el('span', 'prl-muted');
  trialStatus.setAttribute('role', 'status');
  const copyFilled = button('复制填充结果', 'prl-quiet', 'copy');
  const filled = el('pre', 'prl-filled prl-mono');
  filled.setAttribute('aria-label', '试填预览');
  trial.append(heading(el('strong', '', '试填预览'), trialStatus, copyFilled), filled);
  variables.append(variableTable, trial);
  disclosure(extract, variables, 'variables');
  testing.append(heading(fieldTitle('测试文本', input, 'input'), length, extract), input, variables);
  body.append(testing);

  const results = el('section');
  const status = el('span', 'prl-status');
  status.setAttribute('role', 'status');
  const matchesCard = el('div', 'prl-card');
  const highlights = el('pre', 'prl-preview prl-mono');
  highlights.setAttribute('aria-label', '高亮预览');
  const hits = el('div', 'prl-scroll');
  matchesCard.append(highlights, hits);
  const warning = el('div', 'prl-warning');
  results.append(heading(el('h3', 'prl-title', '匹配结果'), status), matchesCard, warning);
  body.append(results);

  const replacing = el('section');
  const replacement = el('input', 'prl-mono');
  replacement.placeholder = '留空删除，支持 $1、$&、$<名称>';
  replacement.value = '[$1]';
  const copy = button('复制结果', 'prl-primary', 'copy');
  const replaceField = el('div', 'prl-field prl-replace');
  replaceField.append(icon('replace'), replacement);
  const output = el('pre', 'prl-preview prl-output prl-mono');
  output.setAttribute('aria-label', '替换结果');
  replacing.append(heading(fieldTitle('替换预览', replacement, 'replace'), copy), replaceField, output);
  const notice = el('div', 'prl-notice');
  notice.setAttribute('role', 'status');
  body.append(replacing, notice);
  panel.append(body);

  function flags() {
    return checks.filter(check => check.checked).map(check => check.value).join('');
  }

  function usePattern(entry) {
    pattern.value = entry.source;
    for (const check of checks) check.checked = entry.flags.includes(check.value);
    refresh();
  }

  function isCurrent(entry) {
    return entry.source === pattern.value && entry.flags === flags();
  }

  function renderStar() {
    const saved = history.some(isCurrent);
    save.disabled = !historyReady || !pattern.value || !!error.textContent;
    save.title = saved ? '取消收藏' : '收藏表达式';
    save.setAttribute('aria-label', save.title);
    save.setAttribute('aria-pressed', String(saved));
  }

  function renderHistory() {
    favoriteList.replaceChildren();
    if (!history.length) {
      favoriteList.append(el('div', 'prl-empty', historyReady ? `点击表达式右侧的星标，最多收藏 ${HISTORY_LIMIT} 条正则。` : '正在读取收藏…'));
    }
    history.forEach((entry, index) => {
      const row = el('div', 'prl-history-row');
      const load = button(`/${entry.source}/${entry.flags}`, 'prl-mono prl-load');
      load.dataset.load = index;
      load.title = load.textContent;
      const remove = button('移除收藏', 'prl-remove', 'close', true);
      remove.dataset.remove = index;
      row.append(load, remove);
      favoriteList.append(row);
    });
    renderStar();
  }

  function saveHistory(entries) {
    history = entries.slice(0, HISTORY_LIMIT);
    renderHistory();
    const serialized = serializeHistory(history);
    // 串行保存，防止较慢的早期写入覆盖最新操作。
    pendingSave = pendingSave.then(() => accessHistory(serialized));
  }

  function table(label, columns) {
    const node = el('table');
    node.setAttribute('aria-label', label);
    const header = el('thead');
    const row = el('tr');
    for (const name of columns) row.append(el('th', '', name));
    header.append(row);
    node.append(header);
    return node;
  }

  function renderTrial() {
    const { text, filledCount, remainingKeys } = fillPromptVars(input.value, trialValues);
    filled.textContent = text;
    trialStatus.textContent = `已填 ${filledCount} 处 · 待填 ${remainingKeys.length} 项`;
  }

  function renderVariables() {
    if (variables.hidden) return;
    const entries = extractPromptVars(input.value);
    trial.hidden = !entries.length;
    if (!entries.length) {
      variableTable.replaceChildren(el('div', 'prl-empty', '未找到 {{变量}}、[变量] 或 {变量}。'));
      return;
    }
    const node = table('提示词变量', [`变量名 (${entries.length})`, '试填值', '次数', '起始位置']);
    const rows = el('tbody');
    for (const entry of entries) {
      const row = el('tr');
      const cell = el('td');
      const field = el('input', 'prl-trial-value');
      field.dataset.variable = entry.name;
      field.setAttribute('aria-label', `${entry.name} 的试填值`);
      field.autocomplete = 'off';
      field.size = 10;
      field.placeholder = '留空保留原文';
      field.value = trialValues[entry.name] ?? '';
      cell.append(field);
      row.append(el('td', '', entry.name), cell, el('td', '', entry.count), el('td', '', entry.positions.join(', ')));
      rows.append(row);
    }
    node.append(rows);
    variableTable.replaceChildren(node);
    renderTrial();
  }

  function renderHighlights(text, matches) {
    const fragment = doc.createDocumentFragment();
    let cursor = 0;
    for (const match of matches) {
      fragment.append(doc.createTextNode(text.slice(cursor, match.index)));
      const mark = doc.createElement('mark');
      mark.textContent = match.text;
      mark.title = `${match.index} – ${match.end}`;
      if (!match.text) mark.className = 'prl-zero';
      fragment.append(mark);
      cursor = match.end;
    }
    fragment.append(doc.createTextNode(text.slice(cursor)));
    highlights.replaceChildren(fragment);
  }

  function renderHits(matches) {
    hits.hidden = !matches.length;
    hits.replaceChildren();
    if (!matches.length) return;
    const numbered = matches[0].groups.map((_, i) => `$${i + 1}`);
    const names = Object.keys(matches[0].namedGroups);
    const node = table('命中列表与捕获组', ['#', '命中内容', '位置', ...numbered, ...names.map(name => `<${name}>`)]);
    const rows = el('tbody');
    matches.forEach((match, i) => {
      const row = el('tr');
      const content = el('td');
      const jump = button(match.text || '零宽匹配', 'prl-jump');
      jump.dataset.hit = i;
      jump.title = `定位第 ${i + 1} 处命中`;
      content.append(jump);
      row.append(el('td', 'prl-muted', i + 1), content, el('td', 'prl-muted', `${match.index}–${match.end}`));
      for (const value of [...match.groups, ...Object.values(match.namedGroups)]) {
        const cell = el('td', '', value === undefined ? '—' : value || '空串');
        cell.title = value ?? '未参与匹配';
        row.append(cell);
      }
      rows.append(row);
    });
    node.append(rows);
    hits.append(node);
  }

  function renderOutput() {
    const preview = pattern.value
      ? previewReplace(pattern.value, flags(), input.value, replacement.value)
      : { ok: false, error: '', matches: [], result: '' };
    copy.disabled = !preview.ok;
    output.textContent = preview.ok ? preview.result : '';
    output.dataset.empty = preview.ok ? '替换结果为空' : '等待有效的正则表达式';
    return preview;
  }

  function refresh() {
    const { ok, error: message, matches, truncated } = renderOutput();
    suffix.textContent = `/${flags()}`;
    length.textContent = `${input.value.length} 字符`;
    pattern.setAttribute('aria-invalid', String(!!message));
    patternRow.classList.toggle('prl-invalid', !!message);
    error.textContent = message;
    manualSnippet.hidden = true;
    for (const action of snippetButtons) action.disabled = !ok;
    chipButtons.forEach((chip, i) => chip.setAttribute('aria-pressed', String(isCurrent(BUILTIN_PRESETS[i]))));
    renderStar();
    status.classList.toggle('prl-found', matches.length > 0);
    status.textContent = ok ? `${matches.length}${truncated ? '+' : ''} 处命中` : message ? '表达式无效' : '等待输入';
    warning.textContent = truncated ? `仅显示并替换前 ${matches.length} 处命中，其余保留原文。` : '';
    renderHighlights(input.value, matches);
    renderHits(matches);
  }

  async function notify(message, type) {
    try {
      if (typeof api.toast === 'function') return await api.toast(message, type);
      if (typeof api.toast?.[type] === 'function') return await api.toast[type](message);
    } catch { /* 使用抽屉内提示 */ }
    if (disposed) return;
    notice.textContent = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.textContent = ''; }, 2600);
  }

  async function copyResult(text, label, fallback) {
    const copied = await copyText(text, api, view);
    if (disposed) return;
    if (fallback) {
      fallback.hidden = copied;
      if (!copied) fallback.textContent = text;
    }
    if (copied) notify(`已复制${label}`, 'success');
    else notify('无法访问剪贴板，请手动选择并复制结果。', 'error');
  }

  on(pattern, 'input', refresh);
  on(toggles, 'change', refresh);
  on(input, 'input', () => { refresh(); renderVariables(); });
  on(extract, 'click', renderVariables);
  on(variableTable, 'input', event => {
    const field = event.target;
    trialValues[field.dataset.variable] = field.value;
    renderTrial();
  });
  on(copyFilled, 'click', () => copyResult(filled.textContent, '填充结果'));
  on(replacement, 'input', renderOutput);
  on(save, 'click', () => {
    const rest = history.filter(entry => !isCurrent(entry));
    if (rest.length === history.length) rest.unshift({ source: pattern.value, flags: flags() });
    saveHistory(rest);
  });
  on(favoriteList, 'click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    const { load, remove } = target.dataset;
    if (load !== undefined) {
      usePattern(history[load]);
      showHistory(false);
      pattern.focus();
    } else if (remove !== undefined) saveHistory(history.filter((_, i) => i !== +remove));
  });
  on(hits, 'click', event => {
    const target = event.target.closest('button[data-hit]');
    if (!target) return;
    hits.querySelector('.prl-current')?.classList.remove('prl-current');
    highlights.querySelector('.prl-current')?.classList.remove('prl-current');
    const mark = highlights.children[target.dataset.hit];
    target.closest('tr').classList.add('prl-current');
    mark.classList.add('prl-current');
    mark.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  on(copy, 'click', () => copyResult(output.textContent, '替换结果'));

  const releaseStyles = injectRegexStyles(doc);
  root.append(panel);
  usePattern(BUILTIN_PRESETS.find(preset => preset.id === 'template'));
  renderHistory();
  accessHistory().then(raw => {
    if (disposed) return;
    history = deserializeHistory(raw);
    historyReady = true;
    renderHistory();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(noticeTimer);
      for (const off of listeners) off();
      panel.remove();
      releaseStyles();
    },
  };
}
