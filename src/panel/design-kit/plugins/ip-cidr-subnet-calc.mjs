import {
  HISTORY_LIMIT, SUMMARY_LIMIT, parseCidr, parseIpv4, toBinaryOctets, splitSubnet, containsIp,
  cidrsOverlap, rangeToCidrs, summarizeCidrs, exportCidrReport, serializeCidrHistory, deserializeCidrHistory,
} from './cidr-core.mjs';
import { injectCidrStyles } from './cidr-styles.mjs';

const samples = ['192.168.1.0/24', '10.0.0.0/16', '192.0.2.1/31', '203.0.113.5/32'];
const formats = [
  ['markdown', 'Markdown', 'md', 'text/markdown'],
  ['csv', 'CSV', 'csv', 'text/csv'],
  ['json', 'JSON', 'json', 'application/json'],
];
const historyKey = 'ip-cidr-subnet-calc:history:v1';
const memory = new WeakMap();
const number = new Intl.NumberFormat('zh-CN');

function historyStore(api, view, doc) {
  const fallback = {
    get: () => memory.get(doc),
    set: (_, value) => memory.set(doc, value),
  };
  // 只有在更高层没有记录或写入失败时，才访问下一层存储。
  const providers = [() => api.storage, () => view.localStorage, () => fallback];
  return {
    async load() {
      for (const [i, provider] of providers.entries()) {
        // 访问 localStorage 属性本身也可能抛出异常。
        try {
          const store = provider();
          const get = store?.get ?? store?.getItem;
          if (!get) continue;
          const raw = await get.call(store, historyKey);
          if (raw != null) return deserializeCidrHistory(raw);
        } catch {
          providers[i] = null;
        }
      }
      return [];
    },
    async save(list) {
      const json = serializeCidrHistory(list);
      while (providers.length) {
        try {
          const store = providers[0]?.();
          const set = store?.set ?? store?.setItem;
          if (set && await set.call(store, historyKey, json) !== false) return;
        } catch { /* 权限、配额或宿主写入失败 */ }
        providers.shift();
      }
    },
  };
}

const paths = {
  network: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  history: 'M3 11a9 9 0 1 1 2.6 7.4M3 5v6h6M12 7v5l3 2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  down: 'm6 9 6 6 6-6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  split: 'M12 8v3a4 4 0 0 1-4 4H6v2m6-6a4 4 0 0 0 4 4h2v2M9 2h6v6H9zM3 17h6v5H3zM15 17h6v5h-6z',
  merge: 'M5 20v-4a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v4M12 12V3m-4 4 4-4 4 4',
  range: 'M3 12h18M7 8l-4 4 4 4m10-8 4 4-4 4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6',
  ok: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0zM8 12l3 3 5-6',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0zM12 11v5m0-9v.3',
  close: 'M6 6l12 12M6 18 18 6',
};

function uiKit(doc) {
  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }
  function button(action, className, label, ...children) {
    const node = el('button', className, ...children);
    node.type = 'button';
    node.dataset.action = action;
    node.setAttribute('aria-label', label);
    return node;
  }
  function input(name, value, placeholder) {
    const node = el('input', 'ic4-text');
    node.name = name;
    node.type = 'text';
    node.autocomplete = 'off';
    node.spellcheck = false;
    node.value = value;
    node.placeholder = placeholder;
    return node;
  }
  function heading(glyph, label) {
    return el('h2', 'ic4-heading', icon(glyph), label);
  }
  function queryButton(cidr, className) {
    const node = button('query', className, `查询 ${cidr}`, cidr);
    node.value = cidr;
    return node;
  }
  return { el, icon, button, input, heading, queryButton };
}

function buildEditor({ el, button, input, queryButton, icon }) {
  const field = input('cidr', samples[0], '例如 192.168.1.0/24');
  const calculate = button('calculate', 'ic4-btn ic4-primary', '计算', '计算', icon('arrow'));
  const examples = samples.map(value => queryButton(value, 'ic4-sample'));
  const error = el('p', 'ic4-error');
  error.setAttribute('role', 'alert');
  const slider = el('input', 'ic4-slider');
  slider.type = 'range';
  slider.name = 'prefix';
  slider.min = '8';
  slider.max = '32';
  slider.step = '1';
  slider.setAttribute('aria-label', '常用前缀长度');
  const prefix = el('strong', 'ic4-prefix');
  const ticks = el('div', 'ic4-ticks');
  for (let i = 8; i <= 32; i += 4) {
    const tick = button('prefix', 'ic4-tick', `使用 /${i} 前缀`, `/${i}`);
    tick.value = String(i);
    ticks.append(tick);
  }
  const panel = el('section', 'ic4-card ic4-editor',
    el('div', 'ic4-entry',
      el('div', 'ic4-row', el('label', 'ic4-field', 'IPv4 地址 / CIDR', field), calculate),
      error, el('div', 'ic4-samples', ...examples)),
    el('div', 'ic4-prefixes',
      el('div', 'ic4-between', el('span', 'ic4-caption', '常用前缀长度'), prefix),
      slider, ticks));
  function update(info, message) {
    field.setAttribute('aria-invalid', String(!info));
    error.hidden = !!info;
    error.textContent = message ?? '';
    for (const sample of examples) {
      sample.setAttribute('aria-pressed', String(sample.value === info?.input));
    }
    prefix.textContent = info ? `/${info.prefix}` : '—';
    if (info) {
      // /0 至 /7 由输入框指定，滑块始终表示常用区间。
      slider.value = String(Math.max(8, info.prefix));
      slider.style.setProperty('--ic4-progress', `${(Number(slider.value) - 8) / 24 * 100}%`);
    }
  }
  return { panel, field, slider, update };
}

function buildSummary({ el, button, icon, heading }) {
  const scope = el('span', 'ic4-badge');
  const canonical = button('copy', 'ic4-canonical', '复制规范网段');
  canonical.value = 'canonical';
  const note = el('div', 'ic4-note');
  const normalize = button('normalize', 'ic4-normalize', '一键规范化', '一键规范化');
  const metrics = el('dl', 'ic4-metrics');
  const values = new Map();
  for (const [key, label] of [
    ['network', '网络地址'], ['broadcast', '广播地址'], ['mask', '子网掩码'], ['wildcard', '通配符掩码'],
    ['firstHost', '首个可用主机'], ['lastHost', '末个可用主机'],
    ['totalAddresses', '总地址数'], ['usableHosts', '可用主机数'],
  ]) {
    const value = el('span', 'ic4-value');
    value.dataset.field = key;
    values.set(key, value);
    const copy = button('copy', 'ic4-copy', `复制${label}`, icon('copy'));
    copy.title = `复制${label}`;
    copy.value = key;
    metrics.append(el('div', 'ic4-metric', el('dt', '', label), el('dd', '', value, copy)));
  }

  const netLegend = el('span', 'ic4-legend ic4-net');
  const hostLegend = el('span', 'ic4-legend ic4-host');
  const band = el('div', 'ic4-band');
  band.setAttribute('role', 'img');
  const bits = Array.from({ length: 32 }, () => el('span'));
  const labels = Array.from({ length: 4 }, () => el('span', 'ic4-octet-value'));
  labels.forEach((label, i) => {
    band.append(el('div', 'ic4-octet', ...bits.slice(i * 8, i * 8 + 8), label));
  });
  const panel = el('section', 'ic4-card ic4-summary',
    el('div', 'ic4-between', el('div', 'ic4-title-group', heading('grid', '计算结果'), scope), canonical),
    note, metrics,
    el('div', 'ic4-binary',
      el('div', 'ic4-between', el('h3', '', '32 位二进制地址'),
        el('div', 'ic4-legends', netLegend, hostLegend)), band));

  function update(info) {
    scope.textContent = info.scope;
    scope.title = `输入地址 ${info.ip} 的作用域`;
    canonical.replaceChildren(info.canonical, icon('copy'));
    canonical.title = `复制规范网段 ${info.canonical}`;
    const notices = [];
    if (!info.isCanonical) notices.push(`主机位不为 0，规范网段为 ${info.canonical}。`);
    if (info.prefix === 31) notices.push('RFC 3021 点对点链路，两端均可用，广播地址仅表示范围上界。');
    if (info.prefix === 32) notices.push('单主机路由，仅此地址可用，无独立广播地址。');
    note.hidden = !notices.length;
    note.replaceChildren(icon('info'), el('span', '', notices.join(' ')));
    if (!info.isCanonical) note.append(normalize);
    for (const [key, node] of values) {
      node.textContent = typeof info[key] === 'number' ? number.format(info[key]) : info[key];
    }
    const binary = toBinaryOctets(parseIpv4(info.ip));
    const digits = binary.join('');
    netLegend.textContent = `网络位 ${info.prefix}`;
    hostLegend.textContent = `主机位 ${32 - info.prefix}`;
    band.setAttribute('aria-label', `${info.ip}：${binary.join(' ')}，前 ${info.prefix} 位是网络位`);
    bits.forEach((bit, i) => {
      bit.textContent = digits[i];
      bit.className = `ic4-bit ${i < info.prefix ? 'ic4-net' : 'ic4-host'}`;
      if (i === info.prefix) bit.className += ' ic4-boundary';
      if (i === 31 && info.prefix === 32) bit.className += ' ic4-end';
    });
    info.ip.split('.').forEach((part, i) => { labels[i].textContent = part; });
  }
  return { panel, update };
}

function buildSplitter({ el, heading, queryButton }) {
  const select = el('select', 'ic4-select');
  select.name = 'newPrefix';
  const stats = el('p', 'ic4-stats');
  const rows = el('tbody');
  const table = el('div', 'ic4-table-wrap', el('table', '',
    el('thead', '', el('tr', '', ...['子网 CIDR', '广播地址', '可用主机数'].map(t => el('th', '', t)))), rows));
  const panel = el('section', 'ic4-card ic4-split',
    el('div', 'ic4-between', heading('split', '子网拆分'), el('label', 'ic4-target', '目标前缀', select)),
    stats, table);
  let prefix;
  function update(info) {
    if (prefix !== info.prefix) {
      prefix = info.prefix;
      select.replaceChildren();
      select.disabled = prefix === 32;
      for (let i = prefix + 1; i <= 32; i++) {
        const option = el('option', '', `/${i}`);
        option.value = String(i);
        select.append(option);
      }
      if (select.disabled) select.append(el('option', '', '—'));
      else select.value = String(Math.min(32, prefix + 2));
    }
    table.hidden = select.disabled;
    rows.replaceChildren();
    if (select.disabled) {
      stats.textContent = '/32 已是单主机，无法继续拆分。';
      return;
    }
    const { subnets, totalCount, truncated } = splitSubnet(info.input, Number(select.value));
    stats.textContent = `共 ${number.format(totalCount)} 个子网` +
      (truncated ? `，仅预览前 ${subnets.length} 个` : '，点击子网可继续计算');
    for (const cidr of subnets) {
      const subnet = parseCidr(cidr);
      rows.append(el('tr', '',
        el('td', '', queryButton(cidr, 'ic4-subnet')),
        el('td', '', subnet.broadcast),
        el('td', '', number.format(subnet.usableHosts))));
    }
  }
  return { panel, select, update };
}

function buildDetector({ el, heading, button, icon, input }) {
  function detector(name, label, sample) {
    const field = input(name, sample, sample);
    const run = button(name, 'ic4-btn ic4-check', label, '检测');
    const status = el('div');
    status.setAttribute('role', 'status');
    const block = el('div', 'ic4-detect-block',
      el('div', 'ic4-row', el('label', 'ic4-field', label, field), run), status);
    function check(info, submitted = false) {
      status.replaceChildren();
      field.setAttribute('aria-invalid', 'false');
      status.className = 'ic4-status';
      if (!info || (!field.value && !submitted)) return;
      try {
        let match, message;
        if (name === 'contains') {
          match = containsIp(info.input, field.value);
          message = `${match ? '属于' : '不属于'}当前网段 ${info.canonical}`;
        } else {
          const overlap = cidrsOverlap(info.input, field.value);
          match = overlap.overlaps;
          message = match ? `重叠网段 ${overlap.cidr}（${overlap.start} – ${overlap.end}）` : '两个网段不重叠';
        }
        if (match) status.className += ' ic4-match';
        status.append(icon(match ? 'ok' : 'info'), el('span', '', message));
      } catch (error) {
        field.setAttribute('aria-invalid', 'true');
        status.className += ' ic4-error';
        status.textContent = error.message;
      }
    }
    return { block, field, check };
  }
  const contains = detector('contains', 'IP 归属检测', '192.168.1.42');
  const overlap = detector('overlap', '网段重叠检测', '192.168.1.128/25');
  const panel = el('section', 'ic4-card ic4-detector', heading('search', '地址检测'),
    contains.block, overlap.block);
  return { panel, contains, overlap };
}

function buildAggregation({ el, input, button, icon, queryButton }) {
  const listMode = button('aggregate-mode', 'ic4-mode', '网段聚合', icon('merge'), '网段聚合');
  const rangeMode = button('aggregate-mode', 'ic4-mode', '范围转 CIDR', icon('range'), '范围转 CIDR');
  listMode.value = 'list';
  rangeMode.value = 'range';
  const sample = button('aggregate-sample', 'ic4-fill', '填入样例', '填入样例');
  const lines = el('textarea', 'ic4-text');
  lines.name = 'cidrs';
  lines.spellcheck = false;
  lines.setAttribute('aria-label', `网段列表，每行一个 CIDR 或 IP，最多 ${SUMMARY_LIMIT} 条`);
  lines.placeholder = `每行一个 CIDR 或 IP，最多 ${SUMMARY_LIMIT} 条\n192.168.0.0/24\n192.168.1.0/24`;
  const startIp = input('startIp', '', '192.0.2.5');
  const endIp = input('endIp', '', '192.0.2.14');
  const range = el('div', 'ic4-range', el('label', 'ic4-field', '起始 IP', startIp),
    el('label', 'ic4-field', '结束 IP', endIp));
  const issues = el('div', 'ic4-issues');
  issues.setAttribute('role', 'status');
  const count = el('p', 'ic4-count');
  count.setAttribute('role', 'status');
  const copyAll = button('aggregate-copy', 'ic4-btn', '复制全部 CIDR', icon('copy'), '复制全部');
  const output = el('div', 'ic4-blocks');
  const hint = el('p', 'ic4-hint');
  const panel = el('section', 'ic4-card ic4-aggregate',
    el('div', 'ic4-source', el('div', 'ic4-between', el('div', 'ic4-modes', listMode, rangeMode), sample),
      lines, range, issues),
    el('div', 'ic4-output', el('div', 'ic4-between', count, copyAll), output, hint));
  panel.setAttribute('aria-label', '网段聚合 / 范围转 CIDR');

  function update() {
    let cidrs = [];
    let before = '';
    const errors = [];
    try {
      if (!lines.hidden) {
        const result = summarizeCidrs(lines.value);
        cidrs = result.cidrs;
        before = `输入 ${result.inputCount} 条`;
        if (result.invalid.length) {
          before += `（有效 ${result.inputCount - result.invalid.length} 条）`;
          for (const { line, message } of result.invalid) errors.push(`已跳过第 ${line} 行：${message}`);
        }
      } else {
        const start = startIp.value.trim();
        const end = endIp.value.trim();
        if (start && end) {
          cidrs = rangeToCidrs(start, end);
          before = `${number.format(parseIpv4(end) - parseIpv4(start) + 1)} 个地址`;
        }
      }
    } catch (error) {
      errors.push(error.message);
    }
    lines.setAttribute('aria-invalid', String(!lines.hidden && errors.length > 0));
    for (const field of [startIp, endIp]) field.setAttribute('aria-invalid', String(lines.hidden && errors.length > 0));
    issues.hidden = !errors.length;
    issues.replaceChildren(...errors.map(message => el('p', '', message)));
    count.textContent = `${before ? before + ' → ' : ''}输出 ${cidrs.length} 条`;
    output.replaceChildren(...cidrs.map(cidr => queryButton(cidr, 'ic4-block')));
    copyAll.value = cidrs.join('\n');
    copyAll.disabled = !cidrs.length;
    hint.textContent = cidrs.length ? '点击任一网段可在上方查询' :
      errors.length ? '请修正输入后重试' : lines.hidden ? '请输入起止 IP，范围包含两个端点' : '输入网段或填入样例即可查看聚合结果';
  }
  function setMode(mode) {
    lines.hidden = mode === 'range';
    range.hidden = !lines.hidden;
    listMode.setAttribute('aria-pressed', String(!lines.hidden));
    rangeMode.setAttribute('aria-pressed', String(lines.hidden));
    update();
  }
  function fillSample() {
    if (lines.hidden) {
      startIp.value = startIp.placeholder;
      endIp.value = endIp.placeholder;
    } else {
      lines.value = '192.168.0.0/24\n192.168.1.0/24\n192.168.1.32/27\n203.0.113.5';
    }
    update();
  }
  setMode('list');
  return { panel, update, setMode, fillSample };
}

function buildHeader({ el, icon, button, queryButton }) {
  const history = button('history', 'ic4-btn', '最近查询', icon('history'), '最近查询');
  const report = button('report', 'ic4-btn', '导出报告', icon('download'), '导出报告', icon('down'));
  const list = el('div', 'ic4-history-list');
  const clear = button('clear', 'ic4-clear', '清空历史', '清空');
  const recent = el('div', 'ic4-popover', el('div', 'ic4-between', el('strong', '', '最近查询'), clear), list);
  const downloads = el('div', 'ic4-popover ic4-downloads');
  for (const [format, label, ext] of formats) {
    const file = button('export', 'ic4-item', `导出 ${label}`, label, el('span', '', `.${ext}`));
    file.value = format;
    downloads.append(file);
  }
  const actions = el('div', 'ic4-actions', history, report, recent, downloads);
  const header = el('header', 'ic4-header', el('div', 'ic4-title-group',
    el('span', 'ic4-logo', icon('network')), el('h1', '', 'IPv4 子网计算器')), actions);
  const popovers = [[history, recent], [report, downloads]];
  function toggle(name) {
    for (const [trigger, panel] of popovers) {
      const open = trigger.dataset.action === name && panel.hidden;
      trigger.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
    }
  }
  toggle();
  function update(items) {
    clear.hidden = !items.length;
    list.replaceChildren(...items.map(cidr => queryButton(cidr, 'ic4-item')));
    if (!items.length) list.append(el('p', 'ic4-stats', '暂无查询记录'));
  }
  return { header, report, actions, popovers, toggle, update };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const ui = uiKit(doc);
  const { el, button, icon } = ui;
  const header = buildHeader(ui);
  const editor = buildEditor(ui);
  const summary = buildSummary(ui);
  const splitter = buildSplitter(ui);
  const detector = buildDetector(ui);
  const aggregation = buildAggregation(ui);
  const results = el('div', 'ic4-stack', summary.panel,
    el('div', 'ic4-tools', splitter.panel, detector.panel));
  const text = el('textarea', 'ic4-text');
  text.readOnly = true;
  text.setAttribute('aria-label', '手动复制内容');
  const manual = el('div', 'ic4-card ic4-manual', el('div', 'ic4-between', '请手动复制下方内容',
    button('close', 'ic4-copy', '关闭手动复制', icon('close'))), text);
  const toast = el('div', 'ic4-toast');
  toast.setAttribute('role', 'status');
  manual.hidden = toast.hidden = true;
  const app = el('section', 'ic4', el('div', 'ic4-workspace ic4-stack', header.header,
    editor.panel, manual, results, aggregation.panel), toast);
  app.setAttribute('aria-label', 'IPv4 子网计算器');
  const releaseStyles = injectCidrStyles(doc);
  root.append(app);

  let disposed = false;
  let info;
  let toastTimer;
  const downloads = new Map();
  const cleanup = [];
  function on(target, type, listener) {
    target.addEventListener(type, listener);
    cleanup.push(() => target.removeEventListener(type, listener));
  }

  async function notify(message) {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') {
        await api.toast(message);
        return;
      }
    } catch { /* 使用内置状态通知 */ }
    if (disposed) return;
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2000);
  }

  async function copy(value, message = '已复制到剪贴板') {
    manual.hidden = true;
    for (const provider of [() => api.clipboard, () => view.navigator?.clipboard]) {
      if (disposed) return;
      try {
        const clipboard = provider();
        if (!clipboard) continue;
        const result = typeof clipboard === 'function' ? clipboard.call(api, value) : clipboard.writeText(value);
        if (await result !== false) return notify(message);
      } catch { /* 当前剪贴板不可写 */ }
    }
    if (disposed) return;
    manual.hidden = false;
    text.value = value;
    text.focus();
    text.select();
  }

  function revoke(url) {
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    view.URL.revokeObjectURL(url);
  }

  function download(format) {
    const [, label, ext, mime] = formats.find(([key]) => key === format);
    const content = exportCidrReport(info, format);
    const link = el('a');
    let url;
    try {
      const body = format === 'csv' ? '\ufeff' + content : content;
      const blob = new view.Blob([body], { type: `${mime};charset=utf-8` });
      url = view.URL.createObjectURL(blob);
      link.href = url;
      link.download = `ipv4-${info.network}-${info.prefix}.${ext}`;
      app.append(link);
      link.click();
      downloads.set(url, setTimeout(() => revoke(url), 1000));
      notify(`已导出 ${label} 报告`);
    } catch {
      if (url) revoke(url);
      copy(content, `已复制 ${label} 报告`);
    } finally {
      link.remove();
    }
  }

  function render() {
    manual.hidden = true;
    let message;
    try {
      info = parseCidr(editor.field.value);
    } catch (error) {
      info = null;
      message = error.message;
    }
    editor.update(info, message);
    results.hidden = header.report.disabled = !info;
    if (!info) return;
    summary.update(info);
    splitter.update(info);
    detector.contains.check(info);
    detector.overlap.check(info);
  }

  const store = historyStore(api, view, doc);
  let history = [];
  let edited = false;
  let cleared = false;
  header.update(history);
  render();
  // 宿主存储可异步返回。先合并读取期间的新查询，再按顺序提交写入。
  let pending = store.load().then(saved => {
    if (!cleared) history = [...new Set([...history, ...saved])].slice(0, HISTORY_LIMIT);
    if (disposed) return;
    header.update(history);
    if (!edited && history.length) {
      editor.field.value = history[0];
      render();
    }
  });
  function changeHistory(value) {
    if (value && history[0] === value) return;
    if (value) history = [value, ...history.filter(item => item !== value)].slice(0, HISTORY_LIMIT);
    else {
      cleared = true;
      history = [];
    }
    header.update(history);
    pending = pending.then(() => store.save(history));
  }
  function query(value, save) {
    edited = true;
    if (value !== editor.field.value) editor.field.value = value;
    if (info?.input !== value) render();
    if (save && info) changeHistory(info.input);
  }
  function changePrefix(prefix, save) {
    query(`${editor.field.value.split('/')[0]}/${prefix}`, save);
  }
  function calculate() {
    query(editor.field.value, true);
    if (info) notify(`已计算 ${info.canonical}`);
    else editor.field.focus();
  }
  function check(part) {
    part.check(info, true);
    if (!part.field.value) part.field.focus();
  }

  on(editor.field, 'input', () => query(editor.field.value, false));
  on(editor.field, 'change', () => query(editor.field.value, true));
  on(editor.slider, 'input', () => changePrefix(editor.slider.value, false));
  on(editor.slider, 'change', () => changePrefix(editor.slider.value, true));
  on(splitter.select, 'change', () => { if (info) splitter.update(info); });
  on(aggregation.panel, 'input', aggregation.update);
  for (const part of [detector.contains, detector.overlap]) {
    on(part.field, 'input', () => part.check(info));
  }
  on(app, 'keydown', event => {
    if (event.key === 'Escape') {
      const active = header.popovers.find(([, panel]) => !panel.hidden);
      header.toggle();
      active?.[0].focus();
      manual.hidden = true;
    }
    if (event.key !== 'Enter' || event.isComposing) return;
    if (event.target === editor.field) calculate();
    else if (event.target === detector.contains.field) check(detector.contains);
    else if (event.target === detector.overlap.field) check(detector.overlap);
    else return;
    event.preventDefault();
  });
  on(doc, 'click', event => {
    if (!header.actions.contains(event.target)) header.toggle();
  });
  on(app, 'click', event => {
    const target = event.target.closest('button');
    if (!target || target.disabled || !app.contains(target)) return;
    const { action } = target.dataset;
    const { value } = target;
    if (action === 'history' || action === 'report') return header.toggle(action);
    if (action !== 'clear') header.toggle();
    switch (action) {
      case 'query':
        query(value, true);
        if (aggregation.panel.contains(target)) editor.field.focus();
        break;
      case 'aggregate-mode': aggregation.setMode(value); break;
      case 'aggregate-sample': aggregation.fillSample(); break;
      case 'aggregate-copy': copy(value, '已复制全部 CIDR'); break;
      case 'prefix': changePrefix(value, true); break;
      case 'calculate': calculate(); break;
      case 'normalize': if (info) query(info.canonical, true); break;
      case 'contains': check(detector.contains); break;
      case 'overlap': check(detector.overlap); break;
      case 'copy': if (info) copy(String(info[value])); break;
      case 'export': if (info) download(value); break;
      case 'clear': changeHistory(null); break;
      case 'close': manual.hidden = true; break;
    }
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of cleanup) remove();
      clearTimeout(toastTimer);
      for (const url of downloads.keys()) revoke(url);
      app.remove();
      releaseStyles();
    },
  };
}
