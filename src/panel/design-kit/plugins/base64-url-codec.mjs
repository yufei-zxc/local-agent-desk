import {
  encodeBase64Utf8, encodeUrlSafeBase64Utf8, decodeBase64Utf8,
  encodeUrlComponentSafe, decodeUrlComponentSafe, parseQueryParams, buildQueryString,
  escapeUnicode, unescapeUnicode, escapeHtmlEntities, unescapeHtmlEntities, textToHex, hexToText,
  sha256Hex, sha512Hex, formatHashComparison, serializeHistory, deserializeHistory, HISTORY_LABELS, HISTORY_LIMIT,
} from './codec-core.mjs';
import { injectCodecStyles } from './codec-styles.mjs';

const HISTORY_KEY = 'base64-url-codec:history:v1';
let memoryHistory = '';
let nextId = 0;

// Keep using the first working backend, including when a host method is async.
function historyStorage(api, view) {
  const sources = [() => api.storage, () => view.localStorage];
  let index = 0;
  async function access(value) {
    while (index < sources.length) {
      try {
        const store = sources[index]();
        const read = store?.getItem ?? store?.get;
        const write = store?.setItem ?? store?.set;
        if (typeof read === 'function' && typeof write === 'function') {
          return value === undefined
            ? await read.call(store, HISTORY_KEY)
            : await write.call(store, HISTORY_KEY, value);
        }
      } catch {
        // Storage can be disabled, sandboxed or over quota.
      }
      index++;
    }
    if (value !== undefined) memoryHistory = value;
    return memoryHistory;
  }
  return { read: () => access(), write: value => access(value) };
}

async function copyText(api, view, text) {
  if (typeof api.clipboard === 'function') return api.clipboard(text);
  const clipboard = api.clipboard?.writeText ? api.clipboard : view.navigator?.clipboard;
  if (!clipboard?.writeText) throw new Error('剪贴板不可用');
  return clipboard.writeText(text);
}

function charCount(text) {
  let count = 0;
  for (const _ of text) count++;
  return count;
}

const tabs = [
  ['base64', 'Base64', '输入文本或 Base64 字符串…'],
  ['url', 'URL 与参数', '输入 URL 组件、完整网址或查询字符串…'],
  ['escape', '转义', '输入原文、转义文本或 Hex 字节…'],
  ['hash', '本地哈希', '输入要计算摘要的文本，也可留空…'],
];

const hashes = {
  sha256: { label: 'SHA-256', digest: sha256Hex, length: 64 },
  sha512: { label: 'SHA-512', digest: sha512Hex, length: 128 },
};

const icons = {
  code: 'M7 6l-5 6 5 6M17 6l5 6-5 6M14 3l-4 18',
  shield: 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8.5 12l2.5 2.5 5-5',
  clear: 'M6 6l12 12M6 18L18 6',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  swap: 'M7 20V4L3 8M7 4l4 4M17 4v16l-4-4M17 20l4-4',
};

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const id = `buc-${++nextId}`;
  const listeners = [];
  let disposed = false;
  let mode = 'base64';
  let result = null;
  let lastDigest = '';
  let revision = 0;

  function on(node, event, handler) {
    node.addEventListener(event, handler);
    listeners.push(() => node.removeEventListener(event, handler));
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = `buc-${className}`;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    const path = doc.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', icons[name]);
    svg.append(path);
    return svg;
  }

  function button(label, style, handler, symbol) {
    const node = el('button', style);
    node.type = 'button';
    if (symbol) node.append(icon(symbol));
    node.append(label);
    on(node, 'click', handler);
    return node;
  }

  function select(label, entries) {
    const node = el('select', 'format');
    node.setAttribute('aria-label', label);
    for (const [value, title] of entries) {
      const option = el('option', '', title);
      option.value = value;
      node.append(option);
    }
    node.value = entries[0][0];
    return node;
  }

  const app = el('div', 'workbench');
  const heading = el('header', 'heading');
  const mark = el('span', 'mark');
  mark.append(icon('code'));
  const local = el('span', 'local');
  local.append(icon('shield'), '本地处理');
  heading.append(mark, el('h2', 'title', '编码与哈希'), local);

  const tabList = el('div', 'tabs');
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', '工具');
  const panel = el('section', 'panel');
  panel.id = `${id}-panel`;
  panel.setAttribute('role', 'tabpanel');
  const tabButtons = tabs.map(([key, label], index) => {
    const tab = button(label, 'tab', () => selectTab(index));
    tab.id = `${id}-${key}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    on(tab, 'keydown', event => {
      const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectTab(next);
      tabButtons[next].focus();
    });
    tabList.append(tab);
    return tab;
  });

  const options = Object.fromEntries(tabs.map(([key]) => [key, el('div', 'options')]));
  const urlSafe = el('input');
  urlSafe.type = 'checkbox';
  const safeLabel = el('label', 'check');
  safeLabel.append(urlSafe, '默认使用 URL-safe');
  options.base64.append(safeLabel, button('URL-safe 编码', 'link', () => run('base64-urlsafe')));
  options.url.append(el('span', 'hint', '按 URL 组件编码或解码'),
    button('解析参数', 'link', () => run('url-parse')));
  const format = select('转义格式', [['unicode', 'Unicode'], ['html', 'HTML 实体']]);
  const escapeHint = el('span', 'hint');
  options.escape.append(format, escapeHint);
  const algorithm = select('哈希算法', Object.entries(hashes).map(([key, hash]) => [key, hash.label]));
  const hashHint = el('span', 'hint');
  options.hash.append(algorithm, hashHint);
  panel.append(...Object.values(options));

  function field(name, labelText, action) {
    const box = el('div', 'field');
    const bar = el('div', 'bar');
    const label = el('label', 'label', labelText);
    const count = el('span', 'count');
    const area = el('textarea', 'area');
    label.htmlFor = area.id = `${id}-${name}`;
    area.spellcheck = false;
    area.rows = 5;
    area.setAttribute('autocapitalize', 'off');
    area.setAttribute('autocomplete', 'off');
    bar.append(label, count, action);
    box.append(bar, area);
    return { box, area, count, label };
  }

  const clear = button('清空', 'quiet', () => {
    input.area.value = '';
    fingerprint.value = '';
    reset();
    input.area.focus();
  }, 'clear');
  const copy = button('复制结果', 'link', () => copyResult(copy, output.area, result), 'copy');
  const input = field('input', '输入', clear);
  const output = field('output', '结果', copy);
  output.area.readOnly = true;
  output.area.placeholder = '结果将显示在这里';
  output.count.setAttribute('aria-live', 'polite');

  const actions = el('div', 'actions');
  const codec = () => mode === 'escape' ? format.value : mode;
  const encode = button('编码', 'primary', () => run(mode === 'hash' ? algorithm.value : `${codec()}-encode`));
  const decode = button('解码', 'secondary', () => run(`${codec()}-decode`));
  const swap = button('交换', 'secondary', () => {
    const original = input.area.value;
    input.area.value = result;
    reset();
    showResult(original);
    input.area.focus();
  }, 'swap');
  swap.title = '交换输入输出';
  swap.setAttribute('aria-label', swap.title);
  actions.append(encode, decode, swap);

  const hexActions = el('div', 'options');
  const spaced = el('input');
  spaced.type = 'checkbox';
  const spacedLabel = el('label', 'check');
  spacedLabel.append(spaced, '空格分隔');
  hexActions.append(button('UTF-8 转 Hex', 'link', () => run('hex-encode')),
    button('Hex 转文本', 'link', () => run('hex-decode')), spacedLabel);

  function compactField(name, labelText) {
    const box = el('div', 'field');
    const bar = el('div', 'bar');
    const label = el('label', 'label', labelText);
    const field = el('input', 'compact');
    field.type = 'text';
    field.spellcheck = false;
    field.setAttribute('autocomplete', 'off');
    field.setAttribute('autocapitalize', 'off');
    label.htmlFor = field.id = `${id}-${name}`;
    bar.append(label);
    box.append(bar, field);
    return { box, bar, field };
  }

  const preview = compactField('query', '重新拼接查询串');
  preview.field.readOnly = true;
  preview.field.placeholder = '没有查询参数';
  const copyQuery = button('复制查询串', 'link',
    () => copyResult(copyQuery, preview.field, preview.field.value), 'copy');
  preview.bar.append(copyQuery);

  const comparison = compactField('fingerprint', '指纹比对');
  const fingerprint = comparison.field;
  fingerprint.placeholder = '粘贴预期指纹，忽略大小写和首尾空白';
  const compareSource = select('比对来源', [['result', '与计算结果'], ['input', '与输入区指纹']]);
  const badge = el('span', 'badge');
  badge.setAttribute('role', 'status');
  comparison.bar.append(compareSource, badge);

  const status = el('div', 'status');
  status.id = `${id}-status`;
  status.setAttribute('role', 'status');
  input.area.setAttribute('aria-describedby', status.id);
  panel.append(input.box, actions, hexActions, output.box, preview.box, comparison.box, status);

  const recent = el('details', 'recent');
  const summary = el('summary', 'summary');
  const total = el('span', 'total', '0');
  summary.append('最近操作', total);
  const historyBar = el('div', 'options');
  const eraseHistory = button('清除记录', 'quiet', () => updateHistory(null));
  historyBar.append(el('span', 'hint', '仅记录操作类型与长度'), eraseHistory);
  const list = el('ol', 'history');
  recent.append(summary, historyBar, list);
  app.append(heading, tabList, panel, recent);

  function feedback(message, kind) {
    status.textContent = message;
    status.setAttribute('data-kind', kind);
    try {
      if (typeof api.toast === 'function') api.toast(message, kind);
      else api.toast?.[kind]?.(message);
    } catch {
      // The inline status is available independently of host notifications.
    }
  }

  function showResult(text, itemCount) {
    result = text;
    output.area.value = text ?? '';
    const length = charCount(output.area.value);
    output.label.textContent = itemCount === undefined ? '结果' : `参数 · ${itemCount} 项`;
    output.count.textContent = `${length} 字符`;
    swap.disabled = text === null;
    copy.disabled = !text;
    return length;
  }

  function updateComparison() {
    const actual = compareSource.value === 'input' ? input.area.value : lastDigest;
    const label = formatHashComparison(actual, fingerprint.value);
    badge.textContent = label;
    badge.setAttribute('data-state', label === '一致' ? 'match' : label === '不一致' ? 'mismatch' : 'pending');
  }

  function reset() {
    revision++;
    encode.disabled = false;
    encode.textContent = mode === 'hash' ? `计算 ${hashes[algorithm.value].label}` : '编码';
    status.textContent = '';
    input.count.textContent = `${charCount(input.area.value)} 字符`;
    showResult(null);
    preview.box.hidden = true;
    preview.field.value = '';
    lastDigest = '';
    if (mode === 'hash') updateComparison();
  }

  function selectTab(index) {
    const [key, , placeholder] = tabs[index];
    mode = key;
    tabButtons.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      options[tabs[i][0]].hidden = i !== index;
    });
    panel.setAttribute('aria-labelledby', tabButtons[index].id);
    input.area.placeholder = placeholder;
    decode.hidden = mode === 'hash';
    comparison.box.hidden = mode !== 'hash';
    hexActions.hidden = mode !== 'escape';
    reset();
  }

  function changeFormat() {
    escapeHint.textContent = format.value === 'unicode' ? '支持 \\uXXXX 与 \\u{…}' : '支持命名和数字实体';
    hashHint.textContent = `UTF-8 · ${hashes[algorithm.value].length} 位十六进制`;
    reset();
  }

  const operations = {
    'base64-encode': text => encodeBase64Utf8(text, { urlSafe: urlSafe.checked }),
    'base64-urlsafe': encodeUrlSafeBase64Utf8,
    'base64-decode': decodeBase64Utf8,
    'url-encode': encodeUrlComponentSafe,
    'url-decode': decodeUrlComponentSafe,
    'unicode-encode': escapeUnicode,
    'unicode-decode': unescapeUnicode,
    'html-encode': escapeHtmlEntities,
    'html-decode': unescapeHtmlEntities,
    'hex-encode': text => textToHex(text, { spaced: spaced.checked }),
    'hex-decode': hexToText,
  };

  async function run(type) {
    reset();
    const current = revision;
    const text = input.area.value;
    const hash = hashes[type];
    let value, items;
    if (hash) {
      encode.disabled = true;
      encode.textContent = '计算中…';
      value = await hash.digest(text);
      if (disposed || current !== revision) return;
      encode.disabled = false;
      encode.textContent = `计算 ${hash.label}`;
    } else if (type === 'url-parse') {
      const params = parseQueryParams(text);
      items = params.length;
      value = JSON.stringify(params, null, 2);
      preview.field.value = buildQueryString(params);
      copyQuery.disabled = !items;
      preview.box.hidden = false;
    } else {
      value = operations[type](text);
    }
    if (value.ok === false) {
      feedback(value.error, 'error');
      return;
    }
    const length = showResult(value, items);
    if (hash) {
      lastDigest = value;
      updateComparison();
    }
    const size = items === undefined ? `${length} 字符` : `${items} 项`;
    updateHistory({ type, summary: `${charCount(text)} → ${size}` });
  }

  async function copyResult(trigger, field, text) {
    const current = revision;
    trigger.disabled = true;
    try {
      await copyText(api, view, text);
      if (!disposed && current === revision) feedback(trigger === copy ? '结果已复制' : '查询串已复制', 'success');
    } catch {
      if (disposed || current !== revision) return;
      field.select();
      feedback('无法访问剪贴板，已选中结果，请手动复制。', 'error');
    } finally {
      if (!disposed && current === revision) trigger.disabled = false;
    }
  }

  const storage = historyStorage(api, view);
  let history = [];
  function renderHistory() {
    if (disposed) return;
    total.textContent = String(history.length);
    eraseHistory.disabled = !history.length;
    list.replaceChildren();
    for (const { type, summary } of history) {
      const row = el('li');
      row.append(el('span', '', HISTORY_LABELS[type]), el('span', 'count', summary));
      list.append(row);
    }
  }

  // Serialize edits behind the initial read so a slow host cannot restore stale records.
  let pending = storage.read().then(raw => {
    history = deserializeHistory(raw);
    renderHistory();
  });
  function updateHistory(entry) {
    pending = pending.then(() => {
      history = entry ? [entry, ...history].slice(0, HISTORY_LIMIT) : [];
      renderHistory();
      return storage.write(serializeHistory(history));
    });
  }

  on(input.area, 'input', reset);
  on(urlSafe, 'change', reset);
  on(spaced, 'change', reset);
  on(format, 'change', changeFormat);
  on(algorithm, 'change', changeFormat);
  on(compareSource, 'change', updateComparison);
  on(fingerprint, 'input', updateComparison);
  changeFormat();
  selectTab(0);
  const releaseStyles = injectCodecStyles(doc);
  root.append(app);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of listeners) remove();
      app.remove();
      releaseStyles();
    },
  };
}
