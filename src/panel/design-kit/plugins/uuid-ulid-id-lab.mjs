import {
  BATCH_FORMATS, ID_KINDS, estimatePasswordEntropy, formatBatch,
  generateBatch, generatePassphrase, generateUuidV7, inspectIdentifier,
} from './id-lab-core.mjs';
import { injectIdLabStyles } from './id-lab-styles.mjs';

const PREF_KEY = 'uuid-ulid-id-lab:preferences';
const memory = new Map();
const names = {
  'uuid-v4': 'UUID v4', 'uuid-v7': 'UUID v7', ulid: 'ULID', short: '短 ID', hex: '十六进制哈希',
  snowflake: '雪花 ID', lines: '逐行', json: 'JSON', sql: 'SQL / IN',
};
const hints = {
  'uuid-v4': '122 位随机数据，适合通用唯一标识。',
  'uuid-v7': '毫秒级时间有序，适合数据库主键。',
  ulid: '26 位大写 Base32 编码，可按时间排序。',
  short: '使用拒绝采样，字符等概率出现。',
  snowflake: 'BigInt · 2024 年元旦 UTC 起算，批内序列递增。',
};
let instance = 0;

// The host storage uses objects; Web Storage uses JSON strings. Access to either
// the property or its methods can fail in a restricted workbench.
function preferenceStore(api, doc) {
  const sources = [
    () => api.storage,
    () => doc.defaultView?.localStorage ?? globalThis.localStorage,
    () => memory,
  ];
  async function read(apply) {
    for (const source of sources) {
      try {
        const store = source();
        if (!store) continue;
        let value = store.get ? store.get(PREF_KEY) : store.getItem(PREF_KEY);
        if (value?.then) value = await value;
        if (typeof value === 'string') value = JSON.parse(value);
        if (!value || typeof value !== 'object') continue;
        const { kind, count, format } = value;
        if (!ID_KINDS.includes(kind) || !BATCH_FORMATS.includes(format) ||
            !Number.isInteger(count) || count < 1 || count > 50) continue;
        apply({ kind, count, format });
        return;
      } catch { /* try the next store */ }
    }
  }

  // Coalesce slider changes while an asynchronous host write is in flight.
  let writing = false;
  let pending;
  async function save({ kind, count, format }) {
    pending = { kind, count, format };
    if (writing) return;
    writing = true;
    while (pending) {
      const prefs = pending;
      pending = null;
      for (const source of sources) {
        try {
          const store = source();
          if (!store) continue;
          const result = store.set ? store.set(PREF_KEY, prefs) : store.setItem(PREF_KEY, JSON.stringify(prefs));
          if (result?.then) await result;
          break;
        } catch { /* try the next store */ }
      }
    }
    writing = false;
  }
  return { read, save };
}

async function writeClipboard(api, doc, text) {
  for (const source of [() => api.clipboard, () => doc.defaultView?.navigator?.clipboard ?? globalThis.navigator?.clipboard]) {
    try {
      const clipboard = source();
      if (!clipboard) continue;
      const result = typeof clipboard === 'function' ? await clipboard(text) : await clipboard.writeText(text);
      if (result !== false) return true;
    } catch { /* host or browser denied access */ }
  }
  return false;
}

const paths = {
  brand: 'M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M7 10h10M7 14h10M11 7l-2 10m6-10-2 10',
  shield: 'M12 2 3.5 5v6c0 5 4.2 9 8.5 11 4.3-2 8.5-6 8.5-11V5L12 2Zm-4 10 3 3 5-6',
  layers: 'm12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  scan: 'M9 3H5a2 2 0 0 0-2 2v4m12-6h4a2 2 0 0 1 2 2v4M3 15v4a2 2 0 0 0 2 2h4m6 0h4a2 2 0 0 0 2-2v-4M6 12h12',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  refresh: 'M3 11a9 9 0 0 1 15.4-5.4L21 8m0-5v5h-5M21 13a9 9 0 0 1-15.4 5.4L3 16m0 5v-5h5',
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1',
  copy: 'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  clear: 'm6 6 12 12M18 6 6 18',
  check: 'm4 12 5 5L20 6',
};

function createDom(doc) {
  const cleanup = [];
  function on(node, event, listener) {
    node.addEventListener(event, listener);
    cleanup.push(() => node.removeEventListener(event, listener));
  }
  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }
  function icon(name) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'idl-icon');
    const path = doc.createElementNS(svgNS, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }
  function button(className, label, symbol, iconOnly = false) {
    const node = el('button', className);
    node.type = 'button';
    if (symbol) node.append(icon(symbol));
    if (iconOnly) {
      node.setAttribute('aria-label', label);
      node.title = label;
    } else node.append(label);
    return node;
  }
  function input(type, label, placeholder = '') {
    const node = el('input', 'idl-input');
    node.type = type;
    node.setAttribute('aria-label', label);
    node.placeholder = placeholder;
    node.autocomplete = 'off';
    node.spellcheck = false;
    node.setAttribute('autocapitalize', 'off');
    return node;
  }
  function heading(symbol, title) {
    return el('h3', 'idl-heading', icon(symbol), title);
  }
  return { el, icon, on, button, input, heading, release: () => cleanup.splice(0).forEach(off => off()) };
}

function createGenerator(dom, panel, api) {
  const { el, on, button, input, heading } = dom;
  const doc = panel.ownerDocument;
  const store = preferenceStore(api, doc);
  const prefs = { kind: 'uuid-v4', count: 6, format: 'lines' };
  let touched = false;
  let disposed = false;
  let ids = [];

  function choices(key, label, values) {
    const group = el('div', `idl-choices idl-${key}`);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const buttons = values.map(value => {
      const option = button('idl-option', names[value]);
      option.dataset.value = value;
      on(option, 'click', () => {
        if (prefs[key] !== value) change(key, value);
      });
      group.append(option);
      return option;
    });
    return {
      group,
      update: () => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === prefs[key]))),
    };
  }

  const kind = choices('kind', '标识符类型', ID_KINDS);
  const format = choices('format', '导出格式', BATCH_FORMATS);
  const hint = el('p', 'idl-hint');
  const length = input('number', '短 ID 长度');
  length.min = '6';
  length.max = '64';
  length.value = '12';
  const alphabet = input('text', '自定义字符集', '默认：大小写字母与数字');
  const custom = el('div', 'idl-custom', el('label', '', '长度', length), el('label', '', '自定义字符集', alphabet));
  const nodeId = input('number', '节点 ID');
  nodeId.min = '0';
  nodeId.max = '1023';
  nodeId.value = '0';
  const nodeField = el('label', 'idl-field idl-node', '节点 ID（0–1023）', nodeId);
  const count = input('range', '生成数量');
  count.min = '1';
  count.max = '50';
  const total = el('output', 'idl-badge');
  const regenerate = button('idl-primary', '重新生成', 'refresh');
  const controls = el('section', 'idl-card idl-controls', heading('settings', '生成设置'),
    el('div', 'idl-field', el('span', '', '标识符类型'), kind.group, hint), custom, nodeField,
    el('div', 'idl-field', el('div', 'idl-between', '生成数量', total), count,
      el('div', 'idl-between idl-limits', el('span', '', '1'), el('span', '', '50'))),
    el('div', 'idl-field', el('span', '', '导出格式'), format.group), regenerate);

  const badge = el('span', 'idl-badge');
  const copyAll = button('idl-secondary', '复制全部', 'copy');
  const list = el('ol', 'idl-rows');
  const error = el('p', 'idl-error');
  error.setAttribute('role', 'alert');
  const meta = el('span', '');
  const status = el('span', 'idl-status');
  status.setAttribute('role', 'status');
  const output = el('section', 'idl-card idl-results',
    el('div', 'idl-between idl-results-head', el('div', 'idl-inline', heading('list', '生成结果'), badge), copyAll),
    error, list, el('div', 'idl-between idl-footer', meta, status));
  panel.append(controls, output);

  function renderRows() {
    badge.textContent = String(ids.length);
    copyAll.disabled = !ids.length;
    list.hidden = !ids.length;
    list.dataset.format = prefs.format;
    meta.textContent = `${names[prefs.kind]} · ${names[prefs.format]}`;
    status.textContent = '';
    list.replaceChildren(...ids.map((id, index) => {
      const comma = index + 1 < ids.length ? ',' : '';
      const display = prefs.format === 'json' ? JSON.stringify(id) + comma
        : prefs.format === 'sql' ? formatBatch([id], 'sql') + comma : id;
      const copy = button('idl-action', `复制第 ${index + 1} 条`, 'copy', true);
      copy.dataset.row = String(index);
      return el('li', 'idl-row', el('span', 'idl-index', String(index + 1).padStart(2, '0')),
        el('code', 'idl-code', display), copy);
    }));
    list.scrollTop = 0;
  }

  function generate() {
    try {
      ids = generateBatch(prefs.kind, prefs.count, {
        length: Number(length.value), alphabet: alphabet.value || undefined,
        nodeId: nodeId.value === '' ? NaN : Number(nodeId.value),
      });
      error.hidden = true;
      error.textContent = '';
    } catch (err) {
      ids = [];
      error.hidden = false;
      error.textContent = err.message;
    }
    renderRows();
  }

  function refresh(newIds = true) {
    kind.update();
    format.update();
    custom.hidden = prefs.kind !== 'short';
    nodeField.hidden = prefs.kind !== 'snowflake';
    hint.textContent = hints[prefs.kind];
    count.value = String(prefs.count);
    count.style.setProperty('--idl-fill', `${(prefs.count - 1) / 49 * 100}%`);
    total.textContent = String(prefs.count);
    if (newIds) generate();
    else renderRows();
  }

  function change(key, value) {
    touched = true;
    prefs[key] = value;
    refresh(key !== 'format');
    store.save(prefs);
  }

  async function copy(index) {
    if (!ids.length) return;
    const text = index === undefined ? formatBatch(ids, prefs.format) : ids[index];
    const message = index === undefined ? `已复制 ${ids.length} 条` : `已复制第 ${index + 1} 条`;
    const ok = await writeClipboard(api, doc, text);
    if (disposed) return;
    status.textContent = ok ? message : '复制失败，请手动选择文本';
    status.dataset.state = ok ? 'ok' : 'error';
    const type = ok ? 'success' : 'error';
    try {
      if (typeof api.toast === 'function') await api.toast(status.textContent, type);
      else await api.toast?.[type]?.(status.textContent);
    } catch { /* the inline status is still available */ }
  }

  on(count, 'input', () => change('count', Number(count.value)));
  for (const node of [length, alphabet, nodeId, regenerate]) {
    on(node, node === regenerate ? 'click' : 'input', () => {
      touched = true;
      generate();
    });
  }
  on(copyAll, 'click', () => copy());
  on(list, 'click', event => {
    const target = event.target.closest('button[data-row]');
    if (target) copy(Number(target.dataset.row));
  });

  let ready = false;
  store.read(saved => {
    if (disposed || touched) return;
    Object.assign(prefs, saved);
    if (ready) refresh();
  });
  refresh();
  ready = true;
  return () => {
    disposed = true;
    ids = [];
    list.replaceChildren();
    alphabet.value = '';
  };
}

function createInspector(dom, panel) {
  const { el, on, button, input, icon, heading } = dom;
  function clearable(field, name, update) {
    const clear = button('idl-action', `清空${name}`, 'clear', true);
    clear.hidden = true;
    const refresh = () => {
      clear.hidden = !field.value;
      update(field.value);
    };
    on(field, 'input', refresh);
    on(clear, 'click', () => {
      field.value = '';
      refresh();
      field.focus();
    });
    return { box: el('div', 'idl-clearable', field, clear), refresh };
  }

  const identifier = input('text', '待识别标识符', '粘贴 UUID、ULID、雪花 ID、哈希或短 ID');
  const decoded = el('div', 'idl-decoded');
  decoded.setAttribute('aria-live', 'polite');
  function inspect(value) {
    decoded.replaceChildren();
    if (!value.trim()) {
      decoded.append(el('p', 'idl-empty', icon('scan'), '输入标识符后，在这里查看识别结果'));
      return;
    }
    const info = inspectIdentifier(value);
    if (!info.valid) {
      decoded.append(el('p', 'idl-error', info.reason));
      return;
    }
    const details = el('dl', 'idl-details');
    const detail = (label, text) => details.append(el('dt', '', label), el('dd', '', text));
    if (info.version) {
      detail('版本', `v${info.version}`);
      detail('变体', '10xx · RFC 9562');
    }
    if (info.kind === 'snowflake') {
      detail('纪元', '2024-01-01 UTC');
      detail('节点 ID', String(info.nodeId));
      detail('序列号', String(info.sequence));
    }
    if (info.timestampMs !== undefined) {
      const date = new Date(info.timestampMs);
      detail('Unix 毫秒', String(info.timestampMs));
      detail('本地时间', date.toLocaleString('zh-CN', {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
        second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23', timeZoneName: 'short',
      }));
      detail('UTC 时间', info.isoTime);
    } else {
      if (info.bits) detail('位数', `${info.bits} bit`);
      if (info.length) detail('长度', `${info.length} 位`);
      detail('时间戳', '此格式没有可解码的时间戳');
    }
    decoded.append(el('div', 'idl-valid', icon('check'), names[info.kind]), details);
  }
  const idField = clearable(identifier, '标识符', inspect);
  const sample = button('idl-link', '试用 UUID v7 示例');
  on(sample, 'click', () => {
    try {
      identifier.value = generateUuidV7();
      idField.refresh();
    } catch (err) {
      decoded.replaceChildren(el('p', 'idl-error', err.message));
    }
  });

  const phraseInput = input('password', '待估算口令', '输入随机口令，仅在本地估算');
  const suggest = button('idl-link', '生成 4 词记忆口令');
  const reveal = button('idl-link', '显示口令');
  function showPhrase(visible) {
    phraseInput.type = visible ? 'text' : 'password';
    reveal.textContent = visible ? '隐藏口令' : '显示口令';
  }
  on(reveal, 'click', () => showPhrase(phraseInput.type === 'password'));
  const strength = el('strong', 'idl-strength');
  strength.setAttribute('role', 'status');
  const bar = el('div', 'idl-meter', ...Array.from({ length: 4 }, () => el('span', '')));
  bar.setAttribute('aria-hidden', 'true');
  const metrics = el('dl', 'idl-metrics');
  const tips = el('ul', 'idl-tips');
  const model = el('p', 'idl-hint');
  function estimate(value) {
    reveal.hidden = !value;
    if (!value) showPhrase(false);
    const info = estimatePasswordEntropy(value);
    const level = info.length ? ['偏弱', '一般', '较强', '很强'].indexOf(info.strength) + 1 : 0;
    strength.textContent = info.length ? info.strength : '待输入';
    strength.dataset.level = bar.dataset.level = String(level);
    const metric = (label, number) => el('div', '', el('dt', '', label), el('dd', '', String(number)));
    metrics.replaceChildren(info.wordCount ? metric('词数', info.wordCount) : metric('字符数', info.length),
      metric(info.wordCount ? '词表大小' : '字符池', info.poolSize), metric('理论熵 / bit', info.bits));
    model.textContent = info.wordCount
      ? '按内置词表独立等概率抽取，每词 7 bit，固定分隔符不增加熵。'
      : '理论熵假设字符独立、等概率抽取，不能代表真实破解难度。';
    const advice = info.warnings.length ? info.warnings : [info.length
      ? '未发现常见模式。请为每个账户使用独立的随机口令。'
      : '建议使用至少 12 位独立随机字符，混合字母、数字与符号。'];
    tips.replaceChildren(...advice.map(text => el('li', '', text)));
  }
  const passField = clearable(phraseInput, '口令', estimate);
  on(suggest, 'click', () => {
    try {
      showPhrase(false);
      phraseInput.value = generatePassphrase();
      passField.refresh();
    } catch (err) {
      tips.replaceChildren(el('li', 'idl-error', err.message));
    }
  });
  panel.append(
    el('section', 'idl-card idl-tool', el('div', 'idl-between', heading('scan', '标识符识别'), sample),
      idField.box, decoded),
    el('section', 'idl-card idl-tool', el('div', 'idl-between', heading('lock', '随机口令熵估算'), suggest),
      passField.box, el('div', 'idl-field', el('div', 'idl-between',
        el('div', 'idl-inline', '口令强度', strength), reveal), bar), metrics, tips, model),
  );

  function reset() {
    phraseInput.value = identifier.value = '';
    passField.refresh();
    idField.refresh();
  }
  return reset;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const dom = createDom(doc);
  const { el, button, on, icon } = dom;
  const id = `idlab-${++instance}`;
  const header = el('header', 'idl-between idl-header',
    el('div', 'idl-inline', el('div', 'idl-logo', icon('brand')),
      el('div', '', el('h2', '', 'ID 实验室'), el('p', '', 'UUID · ULID · 短 ID · 雪花 ID'))),
    el('span', 'idl-local', icon('shield'), '仅在本地处理'));
  const tabs = [button('idl-tab', '批量生成', 'layers'), button('idl-tab', '识别与熵检查', 'scan')];
  const tablist = el('div', 'idl-tabs', ...tabs);
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', 'ID 实验室工具');
  const panels = [el('div', 'idl-panel idl-generator'), el('div', 'idl-panel idl-inspector')];
  const app = el('div', 'idlab', el('div', 'idl-shell', header, tablist, ...panels));
  const releaseGenerator = createGenerator(dom, panels[0], api);
  const resetInspector = createInspector(dom, panels[1]);

  function activate(index) {
    if (index === 0) resetInspector();
    tabs.forEach((tab, i) => {
      tab.tabIndex = index === i ? 0 : -1;
      tab.setAttribute('aria-selected', String(index === i));
      panels[i].hidden = index !== i;
    });
  }
  tabs.forEach((tab, i) => {
    tab.id = `${id}-tab-${i}`;
    panels[i].id = `${id}-panel-${i}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panels[i].id);
    panels[i].setAttribute('role', 'tabpanel');
    panels[i].setAttribute('aria-labelledby', tab.id);
    on(tab, 'click', () => activate(i));
    on(tab, 'keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - i;
      activate(next);
      tabs[next].focus();
    });
  });
  activate(0);
  const releaseStyles = injectIdLabStyles(doc);
  root.append(app);
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      dom.release();
      releaseGenerator();
      resetInspector();
      app.remove();
      releaseStyles();
    },
  };
}
