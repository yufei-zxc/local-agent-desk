import {
  SAMPLE_CURLS, MAX_BYTES, parseCurlCommand, generateCode, headerValue,
  exportRequestSummaryMarkdown, serializePrefs, deserializePrefs,
} from './curl-core.mjs';
import { injectCurlStyles } from './curl-styles.mjs';

const formats = [
  ['fetch', 'JS fetch', 'mjs'],
  ['powershell', 'PowerShell', 'ps1'],
  ['python', 'Python', 'py'],
  ['go', 'Go net/http', 'go'],
  ['curl', '规范 curl', 'sh'],
];
const prefKey = 'curl-fetch-converter:prefs';
let memoryPrefs;

// Storage may be synchronous or promise-based. Even accessing localStorage can
// fail inside a sandboxed workbench. Only the allowlisted JSON crosses this API.
function preferenceStore(api, view) {
  const stores = [];
  for (const access of [() => api.storage, () => view?.localStorage ?? globalThis.localStorage]) {
    try {
      const store = access();
      const get = store?.getItem ?? store?.get;
      const set = store?.setItem ?? store?.set;
      if (typeof get === 'function' && typeof set === 'function') {
        stores.push({
          read: () => get.call(store, prefKey),
          write: value => set.call(store, prefKey, value),
        });
      }
    } catch { /* next store */ }
  }
  stores.push({ read: () => memoryPrefs, write: value => { memoryPrefs = value; } });

  function attempt(operation, index = 0) {
    if (index === stores.length) return;
    const fallback = () => attempt(operation, index + 1);
    try {
      const result = operation(stores[index]);
      return result?.then ? Promise.resolve(result).catch(fallback) : result;
    } catch { return fallback(); }
  }
  let pending;
  return {
    read: () => attempt(store => store.read()),
    write(prefs) {
      const value = serializePrefs(prefs);
      const commit = () => attempt(store => store.write(value));
      pending = pending?.then ? pending.then(commit) : commit();
    },
  };
}

const icons = {
  convert: 'M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4',
  shield: 'M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5z M8.5 11.5l2.5 2.5 5-5',
  terminal: 'M4 5l7 7-7 7m9 0h7',
  clear: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  summary: 'M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5m-3-14-4 18',
  file: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2',
  warning: 'M12 3 2 20h20zM12 9v4m0 3v.2',
};

function icon(doc, parent, name) {
  if (!doc.createElementNS) return;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = doc.createElementNS(ns, 'path');
  path.setAttribute('d', icons[name]);
  svg.appendChild(path);
  parent.appendChild(svg);
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const releaseStyles = injectCurlStyles(doc);
  const store = preferenceStore(api, view);
  const listeners = [];
  const downloads = new Map();
  const urls = view?.URL ?? globalThis.URL;
  const BlobType = view?.Blob ?? globalThis.Blob;
  let prefs = deserializePrefs();
  let changed = false;
  let disposed = false;
  let copyRevision = 0;

  function on(element, event, handler) {
    element.addEventListener(event, handler);
    listeners.push(() => element.removeEventListener(event, handler));
  }
  function add(parent, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  }
  function title(parent, tag, symbol, text) {
    const heading = add(parent, tag, 'cfc-title');
    icon(doc, heading, symbol);
    add(heading, 'span', '', text);
  }
  function button(parent, action, label, style, handler, symbol) {
    const node = add(parent, 'button', `cfc-btn ${style}`);
    node.type = 'button';
    node.setAttribute('data-action', action);
    if (symbol) icon(doc, node, symbol);
    add(node, 'span', '', label);
    on(node, 'click', handler);
    return node;
  }

  const app = add(root, 'section', 'cfc');
  app.setAttribute('aria-label', '请求代码转换器');
  const top = add(app, 'header', 'cfc-top');
  title(top, 'h2', 'convert', '请求代码转换器');
  const safety = add(top, 'div', 'cfc-safety');
  icon(doc, safety, 'shield');
  add(safety, 'strong', '', '离线处理');
  add(safety, 'span', '', '不发送请求，不保存命令原文');

  const layout = add(app, 'div', 'cfc-layout');
  const left = add(layout, 'div', 'cfc-left');
  const editor = add(left, 'section', 'cfc-card');
  const inputBar = add(editor, 'div', 'cfc-row');
  title(inputBar, 'h3', 'terminal', 'curl 输入');
  button(inputBar, 'clear', '清空输入', 'cfc-quiet', () => {
    input.value = '';
    render();
    input.focus();
  }, 'clear');

  const samples = add(editor, 'div', 'cfc-samples');
  add(samples, 'span', '', '示例');
  for (const sample of SAMPLE_CURLS) {
    button(samples, 'sample', sample.label, 'cfc-sample', () => {
      input.value = sample.command;
      render();
    });
  }
  const input = add(editor, 'textarea', 'cfc-input');
  input.setAttribute('aria-label', 'curl 命令');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocapitalize', 'off');
  input.spellcheck = false;
  input.placeholder = '在此粘贴 curl 命令，或选择上方示例…';
  input.value = SAMPLE_CURLS[0].command;
  on(input, 'input', render);
  const meta = add(editor, 'div', 'cfc-row cfc-meta');
  const status = add(meta, 'span', 'cfc-status');
  status.setAttribute('role', 'status');
  const size = add(meta, 'span', 'cfc-size');

  const report = add(left, 'section', 'cfc-card cfc-report');
  const reportBar = add(report, 'div', 'cfc-row');
  title(reportBar, 'h3', 'summary', '解析摘要');
  const reportActions = add(reportBar, 'div', 'cfc-actions');
  const switchLabel = add(reportActions, 'label', 'cfc-switch');
  add(switchLabel, 'span', '', '掩码敏感头');
  const mask = add(switchLabel, 'input', 'cfc-check');
  mask.type = 'checkbox';
  mask.setAttribute('role', 'switch');
  on(mask, 'change', () => setPrefs({ maskHeaders: mask.checked }));
  const copySummary = button(reportActions, 'copy-summary', '复制脱敏摘要', 'cfc-outline',
    () => copyText(markdown), 'copy');
  copySummary.title = '复制 Markdown 工单摘要，仅包含参数名和请求头名，不含正文';
  const summary = add(report, 'div', 'cfc-summary');
  const markdown = add(report, 'div', 'cfc-markdown');
  markdown.setAttribute('aria-label', '脱敏摘要 Markdown');
  markdown.tabIndex = 0;

  const output = add(layout, 'section', 'cfc-card cfc-output');
  const outputBar = add(output, 'div', 'cfc-row');
  title(outputBar, 'h3', 'code', '生成代码');
  const actions = add(outputBar, 'div', 'cfc-actions');
  const download = button(actions, 'download', '下载', 'cfc-outline', downloadCode, 'download');
  const copy = button(actions, 'copy', '复制代码', 'cfc-primary', () => copyText(preview), 'copy');

  const targets = add(output, 'div', 'cfc-targets');
  targets.setAttribute('role', 'group');
  targets.setAttribute('aria-label', '目标语言');
  const tabs = formats.map(([target, label, ext]) => {
    const tab = button(targets, 'target', label, 'cfc-tab', () => setPrefs({ target }));
    tab.setAttribute('data-target', target);
    return { target, ext, tab };
  });
  const viewer = add(output, 'div', 'cfc-viewer');
  const fileBar = add(viewer, 'div', 'cfc-row cfc-filebar');
  const fileLabel = add(fileBar, 'span', 'cfc-file');
  icon(doc, fileLabel, 'file');
  const fileName = add(fileLabel, 'span');
  const lineCount = add(fileBar, 'span');
  const preview = add(viewer, 'pre', 'cfc-preview');
  preview.setAttribute('aria-label', '生成代码预览');
  preview.tabIndex = 0;
  const notice = add(output, 'div', 'cfc-notice');
  notice.setAttribute('role', 'status');

  function setPrefs(update) {
    changed = true;
    prefs = { ...prefs, ...update };
    render();
    store.write(prefs);
  }

  function pairList(parent, label, pairs, display) {
    const group = add(parent, 'div', 'cfc-group');
    const heading = add(group, 'h4', 'cfc-group-title');
    add(heading, 'span', '', label);
    add(heading, 'span', 'cfc-count', String(pairs.length));
    if (!pairs.length) add(group, 'span', 'cfc-empty', '无');
    else {
      const list = add(group, 'dl', 'cfc-list');
      for (const pair of pairs) {
        add(list, 'dt', '', pair.name || '（无名称）');
        add(list, 'dd', '', display(pair) || '（空）');
      }
    }
  }

  function showSummary(request) {
    const route = add(summary, 'div', 'cfc-route');
    add(route, 'strong', 'cfc-method', request.method);
    add(route, 'span', 'cfc-url', request.url);
    if (request.warnings.length) {
      const risks = add(summary, 'div', 'cfc-risks');
      for (const text of request.warnings) {
        const badge = add(risks, 'span', 'cfc-risk');
        icon(doc, badge, 'warning');
        add(badge, 'span', '', text);
      }
    }
    const groups = add(summary, 'div', 'cfc-groups');
    pairList(groups, '查询参数', request.query, pair => pair.value);
    pairList(groups, '请求头', request.headers, pair => headerValue(pair, prefs.maskHeaders));
  }

  function render() {
    if (disposed) return;
    copyRevision++;
    mask.checked = prefs.maskHeaders;
    for (const { target, ext, tab } of tabs) {
      const active = prefs.target === target;
      tab.setAttribute('aria-pressed', String(active));
      if (active) fileName.textContent = `request.${ext}`;
    }
    summary.textContent = '';
    markdown.hidden = true;
    markdown.textContent = '';
    preview.textContent = '';
    notice.textContent = '';
    lineCount.textContent = '0 行';
    download.disabled = copy.disabled = copySummary.disabled = true;
    const text = input.value;
    const bytes = text.length > MAX_BYTES ? Infinity : new TextEncoder().encode(text).length;
    size.textContent = bytes > MAX_BYTES ? '> 16 KB' : `${bytes} B / 16 KB`;
    status.setAttribute('data-state', 'idle');
    if (bytes <= MAX_BYTES && !text.trim()) {
      status.textContent = '等待输入';
      add(summary, 'p', 'cfc-empty', '输入命令后显示请求详情');
      return;
    }
    try {
      const parsed = parseCurlCommand(text);
      showSummary(parsed);
      markdown.textContent = exportRequestSummaryMarkdown(parsed);
      copySummary.disabled = false;
      const code = generateCode(parsed, prefs.target, prefs);
      preview.textContent = code;
      lineCount.textContent = `${code.split('\n').length} 行`;
      status.textContent = parsed.warnings.length ? '已解析，请检查风险提示' : '解析成功';
      status.setAttribute('data-state', parsed.warnings.length ? 'warn' : 'ok');
      copy.disabled = download.disabled = false;
    } catch (error) {
      status.setAttribute('data-state', 'error');
      status.textContent = error.message;
    }
  }

  function notify(message, type = 'success') {
    if (disposed) return;
    notice.textContent = message;
    notice.setAttribute('data-state', type);
    try {
      const result = typeof api.toast === 'function'
        ? api.toast(message, type) : api.toast?.[type]?.(message);
      if (result?.then) Promise.resolve(result).catch(() => {});
    } catch { /* The inline status is always available. */ }
  }

  async function copyText(source) {
    if (disposed || !source.textContent) return;
    const revision = ++copyRevision;
    const ticket = source === markdown;
    try {
      const clipboard = api.clipboard ?? view?.navigator?.clipboard ?? globalThis.navigator?.clipboard;
      if (typeof clipboard === 'function') await clipboard(source.textContent);
      else await clipboard.writeText(source.textContent);
      if (disposed || revision !== copyRevision) return;
      if (ticket) markdown.hidden = true;
      notify(ticket ? '脱敏摘要已复制（Markdown）' : '代码已复制');
    } catch {
      if (disposed || revision !== copyRevision) return;
      if (ticket) markdown.hidden = false;
      notify(ticket ? '剪贴板不可用，请在解析摘要下方手动复制 Markdown。' : '剪贴板不可用，请在预览中手动复制。', 'error');
    }
  }

  function revoke(url) {
    if (!downloads.has(url)) return;
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    urls.revokeObjectURL(url);
  }

  function downloadCode() {
    if (disposed || download.disabled) return;
    let url;
    const link = doc.createElement('a');
    try {
      // Windows PowerShell 5.1 needs the BOM to recognize a UTF-8 script.
      const bom = prefs.target === 'powershell' ? '\uFEFF' : '';
      const blob = new BlobType([bom, preview.textContent], { type: 'text/plain;charset=utf-8' });
      url = urls.createObjectURL(blob);
      downloads.set(url, setTimeout(() => revoke(url), 1000));
      link.href = url;
      link.download = fileName.textContent;
      link.hidden = true;
      app.appendChild(link);
      link.click();
      notify('已开始下载');
    } catch {
      revoke(url);
      notify('下载不可用，请复制代码。', 'error');
    } finally {
      link.remove();
    }
  }

  function restore(value) {
    if (disposed || changed) return;
    prefs = deserializePrefs(typeof value === 'object' ? serializePrefs(value) : value);
    render();
  }
  const saved = store.read();
  if (saved?.then) {
    render();
    saved.then(restore);
  } else restore(saved);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of listeners.splice(0)) remove();
      for (const url of downloads.keys()) revoke(url);
      input.value = '';
      input.textContent = '';
      preview.textContent = '';
      summary.textContent = '';
      markdown.textContent = '';
      status.textContent = notice.textContent = '';
      app.remove();
      releaseStyles();
    },
  };
}
