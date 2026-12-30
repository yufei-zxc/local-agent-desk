import {
  buildDemoPair, buildMissingPatch, checkKeyNaming, deserializePrefs, diffDotenv, exportAuditReport,
  generateExampleTemplate, parseDotenv, serializePrefs,
} from './dotenv-core.mjs';
import { injectDotenvStyles } from './dotenv-styles.mjs';

const PREF_KEY = 'env-dotenv-auditor:prefs:v1';
const memory = new WeakMap();
const MAX_FILE_BYTES = 512 * 1024;
const SEVERITY = { error: '错误', warning: '警告', info: '建议' };
const GROUPS = { missing: '缺失', extra: '多余', empty: '空值', duplicated: '重复键' };

// 同步存储直接返回；宿主也可以提供异步的 get/set。
function preferenceStore(doc, api) {
  const backends = [() => api.storage, () => (doc.defaultView ?? globalThis).localStorage];
  function access(json, start = 0) {
    const writing = json !== undefined;
    for (let i = start; i < backends.length; i++) {
      try {
        const store = backends[i]();
        if (!store) continue;
        const method = writing ? store.setItem ?? store.set : store.getItem ?? store.get;
        if (typeof method !== 'function') continue;
        const result = writing ? method.call(store, PREF_KEY, json) : method.call(store, PREF_KEY);
        const failed = value => writing ? value === false : value == null;
        if (typeof result?.then === 'function') {
          return Promise.resolve(result).then(
            value => failed(value) ? access(json, i + 1) : value,
            () => access(json, i + 1),
          );
        }
        if (!failed(result)) return result;
      } catch { /* 当前层不可用，继续降级。 */ }
    }
    if (writing) memory.set(doc, json);
    else return memory.get(doc);
  }
  let pending;
  return {
    load: () => access(),
    save(prefs) {
      const json = serializePrefs(prefs);
      // 按用户切换的次序提交，避免较早的异步写入覆盖最新偏好。
      pending = typeof pending?.then === 'function' ? pending.then(() => access(json)) : access(json);
    },
  };
}

const ICONS = {
  file: 'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h5',
  shield: 'M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z M8 12l3 3 5-6',
  demo: 'M5 4h14v16H5z M9 8l4 4-4 4 M14 16h2',
  clear: 'M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  upload: 'M12 16V3 M7 8l5-5 5 5 M4 15v6h16v-6',
  download: 'M12 3v13 M7 11l5 5 5-5 M4 16v5h16v-5',
  copy: 'M9 9h12v12H9z M5 15H3V3h12v2',
  audit: 'M9 6h12 M9 12h12 M9 18h12 M2 5l2 2 2-3 M2 11l2 2 2-3 M2 17l2 2 2-3',
};

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const prefs = preferenceStore(doc, api);
  const releaseStyles = injectDotenvStyles(doc);
  const listeners = [];
  const downloads = new Map();
  let disposed = false;
  let prefsEdited = false;
  let copyRevision = 0;
  let audit;

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }
  function on(node, type, handler) {
    node.addEventListener(type, handler);
    listeners.push(() => node.removeEventListener(type, handler));
  }
  function action(name, title, symbol, handler, modifier = '') {
    const button = el('button', `eda-button ${modifier}`);
    button.type = 'button';
    button.setAttribute('data-action', name);
    button.append(icon(symbol), el('span', '', title));
    on(button, 'click', handler);
    return button;
  }
  function toggle(name, label) {
    const control = el('label', 'eda-toggle');
    const input = el('input', '');
    input.type = 'checkbox';
    input.setAttribute('data-pref', name);
    control.append(input, el('span', 'eda-track'), el('span', '', label));
    on(input, 'change', changePrefs);
    return { input, control };
  }
  function textArea(name, label, placeholder) {
    const area = el('textarea', 'eda-code');
    area.setAttribute('data-role', name);
    area.setAttribute('aria-label', label);
    area.setAttribute('autocomplete', 'off');
    area.setAttribute('autocapitalize', 'off');
    area.setAttribute('autocorrect', 'off');
    area.setAttribute('translate', 'no');
    area.spellcheck = false;
    area.wrap = 'off';
    area.placeholder = placeholder;
    return area;
  }

  const panel = el('section', 'eda');
  panel.setAttribute('aria-label', '.env 配置审计');
  const header = el('header', 'eda-row eda-header');
  const title = el('h2', 'eda-title');
  const mark = el('span', 'eda-mark');
  mark.append(icon('file'));
  title.append(mark, el('span', '', '.env 配置审计'));
  const tools = el('div', 'eda-actions');
  tools.append(
    action('demo', '载入无害示例', 'demo', () => replacePair(buildDemoPair()), 'eda-accent'),
    action('clear', '清空全部', 'clear', () => replacePair({ template: '', actual: '' })),
  );
  header.append(title, tools);

  const banner = el('div', 'eda-row eda-banner');
  const safety = el('div', 'eda-safety');
  safety.append(icon('shield'), el('span', '', '离线处理 · 配置仅在本机内存中解析，不上传、不保存。'));
  const mask = toggle('maskValues', '失焦时遮盖输入值');
  banner.append(safety, mask.control);
  const status = el('div', 'eda-status');
  status.setAttribute('role', 'status');

  function notify(message, kind = 'success') {
    if (disposed) return;
    status.textContent = message;
    status.setAttribute('data-severity', kind);
    try {
      const result = typeof api.toast === 'function' ? api.toast(message, kind) : api.toast?.[kind]?.(message);
      result?.catch?.(() => {});
    } catch { /* 面板内的状态栏仍可提供反馈。 */ }
  }

  function editor(name, filename, subtitle, placeholder) {
    const card = el('section', 'eda-card eda-source');
    const row = el('div', 'eda-row');
    const heading = el('h3', 'eda-filename', filename);
    heading.append(el('span', 'eda-tag', subtitle));
    const file = el('input', '');
    file.type = 'file';
    file.hidden = true;
    file.setAttribute('data-role', `${name}-file`);
    file.setAttribute('aria-label', `导入 ${filename}`);
    const open = action(`import-${name}`, '导入文件', 'upload', () => file.click(), 'eda-quiet');
    row.append(heading, open, file);

    const field = el('div', 'eda-editor');
    const gutter = el('pre', 'eda-gutter');
    const overlay = el('pre', 'eda-overlay');
    gutter.setAttribute('aria-hidden', 'true');
    overlay.setAttribute('aria-hidden', 'true');
    const area = textArea(name, `${filename} ${subtitle}`, placeholder);
    field.append(gutter, area, overlay);
    const foot = el('div', 'eda-row eda-source-foot');
    const count = el('span', '');
    foot.append(count, el('span', '', '本地文本 ≤ 512 KB'));
    card.append(row, field, foot);
    const source = { name, card, file, area, gutter, overlay, count, revision: 0 };
    on(area, 'input', () => {
      source.revision++;
      status.textContent = '';
      render();
    });
    on(area, 'scroll', () => syncScroll(source));
    on(file, 'change', () => importFile(source));
    return source;
  }

  const template = editor('template', '.env.example', '基准模板 · 可选', '粘贴基准模板以启用比对…\n\nAPP_NAME=\nAPP_PORT=');
  const actual = editor('actual', '.env', '待校验', '粘贴当前配置，实时校验…\n\nAPP_NAME=Garden\nAPP_PORT=3000');
  const sources = [template, actual];
  const columns = el('div', 'eda-columns');
  columns.append(template.card, actual.card);

  const report = el('section', 'eda-card');
  const reportHead = el('div', 'eda-row');
  const reportTitle = el('h3', 'eda-heading');
  reportTitle.append(icon('audit'), el('span', '', '校验与比对'));
  const filter = el('input', 'eda-filter');
  filter.type = 'search';
  filter.placeholder = '按键名筛选差异…';
  filter.setAttribute('data-role', 'key-filter');
  filter.setAttribute('aria-label', '按键名筛选差异');
  filter.setAttribute('autocomplete', 'off');
  filter.setAttribute('autocapitalize', 'off');
  filter.setAttribute('autocorrect', 'off');
  filter.spellcheck = false;
  on(filter, 'input', renderDiff);
  const patch = action('copy-missing', '复制缺失键补齐草稿', 'copy', () => {
    copyText(buildMissingPatch(audit.comparison), '缺失键补齐草稿');
  }, 'eda-accent');
  const diffTools = el('div', 'eda-actions');
  diffTools.append(filter, patch);
  reportHead.append(reportTitle, diffTools);
  const reportNote = el('span', 'eda-note');
  reportNote.setAttribute('data-role', 'diff-summary');
  const diff = el('div', 'eda-diff');
  const issueHeading = el('h4', 'eda-subheading');
  const issues = el('div', 'eda-issues');
  issues.setAttribute('data-role', 'issues');
  const reportFooter = el('div', 'eda-row eda-report-footer');
  const reportFormat = el('select', 'eda-format');
  reportFormat.setAttribute('data-role', 'report-format');
  reportFormat.setAttribute('aria-label', '体检报告格式');
  for (const [value, label] of [['markdown', 'Markdown (MD)'], ['json', 'JSON']]) {
    const option = el('option', '', label);
    option.value = value;
    reportFormat.append(option);
  }
  reportFormat.value = 'markdown';
  on(reportFormat, 'change', resetCopy);
  const reportTools = el('div', 'eda-actions');
  const copyReport = action('copy-report', '复制体检报告', 'copy', () => copyText(reportText(), '体检报告'));
  const downloadReport = action('download-report', '下载体检报告', 'download', () => {
    const json = reportFormat.value === 'json';
    downloadText(reportText(), json ? 'env-audit-report.json' : 'env-audit-report.md', json ? 'application/json' : 'text/markdown');
  });
  reportTools.append(reportFormat, copyReport, downloadReport);
  const reportScope = el('span', 'eda-note');
  reportFooter.append(reportScope, reportTools);
  const manualCopy = textArea('manual-copy', '手动复制内容', '');
  manualCopy.readOnly = true;
  manualCopy.hidden = true;
  report.append(reportHead, diff, reportNote, issueHeading, issues, reportFooter, manualCopy);
  on(report, 'click', jumpToLine);

  const output = el('section', 'eda-card');
  const outputHead = el('div', 'eda-row');
  const outputTitle = el('h3', 'eda-heading');
  outputTitle.append(icon('shield'), el('span', '', '安全模板导出'));
  const hints = toggle('showTypeHints', '带类型提示');
  const mode = el('div', 'eda-mode');
  mode.append(el('span', 'eda-note', '纯空值模板'), hints.control);
  const buttons = el('div', 'eda-actions');
  const copy = action('copy', '复制模板', 'copy', () => copyText(preview.value, '安全模板', preview), 'eda-primary');
  const download = action('download', '下载 .env.example', 'download', () => downloadText(preview.value, '.env.example', 'text/plain'));
  buttons.append(copy, download);
  outputHead.append(outputTitle, mode, buttons);
  const preview = textArea('preview', '安全模板预览', '输入 .env 后，在这里预览去除配置值的模板。');
  preview.readOnly = true;
  const note = el('p', 'eda-note');
  output.append(outputHead, note, preview);
  panel.append(header, banner, status, columns, report, output);
  root.append(panel);

  function syncScroll(source) {
    source.gutter.scrollTop = source.overlay.scrollTop = source.area.scrollTop;
    source.overlay.scrollLeft = source.area.scrollLeft;
  }

  function updateEditor(source, parsed) {
    const rows = source.area.value.split(/\r\n?|\n/, 2001);
    source.gutter.textContent = rows.map((_, i) => i + 1).join('\n');
    source.count.textContent = `${parsed.entries.length} 个有效项${parsed.truncated ? ' · 已截断' : ''}`;
    if (mask.input.checked) {
      const masked = rows.map(row => !row.trim() ? '' : row.trimStart().startsWith('#') ? '# …' : '••••');
      for (const { key, value, line, hasExport } of parsed.entries) {
        masked[line - 1] = `${hasExport ? 'export ' : ''}${key}=${value ? '••••' : ''}`;
      }
      source.overlay.textContent = masked.join('\n');
    } else {
      source.overlay.textContent = '';
    }
    syncScroll(source);
  }

  function locationButton(className, source, line) {
    const button = el('button', className);
    button.type = 'button';
    button.setAttribute('data-source', source.name);
    button.setAttribute('data-line', line);
    button.title = `跳转到${source === template ? '模板' : '当前配置'}第 ${line} 行`;
    return button;
  }

  function jumpToLine(event) {
    const button = event.target.closest('button[data-line]');
    if (!button) return;
    const { area } = button.getAttribute('data-source') === 'template' ? template : actual;
    const line = Number(button.getAttribute('data-line'));
    let start = 0;
    for (let i = 1; i < line; i++) start = area.value.indexOf('\n', start) + 1;
    const end = area.value.indexOf('\n', start);
    area.focus();
    area.setSelectionRange(start, end < 0 ? area.value.length : end);
    const lineHeight = parseFloat(view.getComputedStyle?.(area).lineHeight) || 22;
    area.scrollTop = Math.max(0, (line - 3) * lineHeight);
  }

  function renderDiff() {
    const { comparison, comparing } = audit;
    const query = filter.value.trim().toLowerCase();
    diff.replaceChildren();
    for (const [kind, label] of Object.entries(GROUPS)) {
      const disabled = !comparing && (kind === 'missing' || kind === 'extra');
      const group = el('section', 'eda-group');
      group.setAttribute('data-group', kind);
      const title = el('h4', 'eda-row', label);
      title.append(el('strong', '', disabled ? '—' : String(comparison.summary[kind])));
      group.append(title);
      if (!disabled && comparison[kind].length) {
        const list = el('div', 'eda-keys');
        for (const { key, line } of comparison[kind]) {
          if (!key.toLowerCase().includes(query)) continue;
          const item = locationButton('eda-key', kind === 'missing' ? template : actual, line);
          item.append(el('span', '', key), el('small', '', `L${line}`));
          list.append(item);
        }
        if (!list.children.length) list.append(el('span', 'eda-note', '无匹配键名'));
        group.append(list);
      }
      diff.append(group);
    }
  }

  function reportText() {
    return exportAuditReport(audit.comparison, audit.syntaxIssues, audit.namingIssues, reportFormat.value);
  }

  function renderReport(base, target) {
    const comparing = base.entries.length > 0;
    const comparison = diffDotenv(base, target);
    if (!comparing) {
      // 可选模板留空时，界面与报告均不将全部目标键视为多余项。
      comparison.extra = [];
      comparison.summary.extra = 0;
    }
    audit = { comparison, comparing, syntaxIssues: [], namingIssues: [] };
    const truncated = base.truncated || target.truncated;
    patch.disabled = truncated || !comparison.missing.length;
    copyReport.disabled = downloadReport.disabled = truncated || (!template.area.value && !actual.area.value);
    reportScope.textContent = truncated ? '输入超限，已暂停报告和补齐草稿导出。' : '报告不含配置值和注释，筛选不影响导出。';
    reportNote.textContent = comparing ? `已匹配 ${comparison.summary.matched} 项 · 点击键名定位` : '添加基准模板后比对缺失和多余项';
    renderDiff();

    issues.replaceChildren();
    let total = 0;
    for (const [source, parsed] of [[template, base], [actual, target]]) {
      const naming = checkKeyNaming(parsed.entries);
      const keys = new Map(parsed.entries.map(({ line, key }) => [line, key]));
      const describe = ({ line, severity, code }) => ({ line, severity, code, source: source.name, key: keys.get(line) });
      audit.syntaxIssues.push(...parsed.issues.map(describe));
      audit.namingIssues.push(...naming.map(describe));
      const diagnostics = [...parsed.issues, ...naming].sort((a, b) => a.line - b.line);
      total += diagnostics.length;
      for (const { line, severity, message, code } of diagnostics) {
        const item = locationButton('eda-issue', source, line);
        item.setAttribute('data-code', code);
        const badge = el('span', 'eda-badge', SEVERITY[severity]);
        badge.setAttribute('data-severity', severity);
        item.append(badge, el('span', 'eda-location', `${source === template ? '模板' : '.env'} · 第 ${line} 行`), el('span', '', message));
        issues.append(item);
      }
    }
    issueHeading.textContent = `语法与规范 · ${total}`;
    if (!total) {
      const empty = !template.area.value && !actual.area.value;
      issues.append(el('p', 'eda-note', empty ? '输入配置或载入示例，查看逐行校验结果。' : '未发现语法或命名问题。'));
    }
  }

  function render() {
    resetCopy();
    panel.setAttribute('data-mask', String(mask.input.checked));
    const base = parseDotenv(template.area.value);
    const target = parseDotenv(actual.area.value);
    updateEditor(template, base);
    updateEditor(actual, target);
    renderReport(base, target);
    const unclosed = target.issues.find(item => item.code === 'unclosed-quote');
    const scope = unclosed ? `第 ${unclosed.line} 行引号未闭合，仅导出该行之前的内容。` : '从当前 .env 生成，跳过无效项。';
    note.textContent = target.truncated ? '当前配置超过 2000 行，已暂停导出。' : `${scope}注释会原样保留，分享前请检查注释内容。`;
    preview.value = target.truncated ? '' : generateExampleTemplate(actual.area.value, { showTypeHints: hints.input.checked });
    preview.placeholder = target.truncated ? '请缩短当前配置后再导出。' : '输入 .env 后，在这里预览去除配置值的模板。';
    copy.disabled = download.disabled = !preview.value.trim();
  }

  function changePrefs() {
    prefsEdited = true;
    prefs.save({ maskValues: mask.input.checked, showTypeHints: hints.input.checked });
    render();
  }

  function restore(json) {
    if (disposed || prefsEdited) return;
    const values = deserializePrefs(json);
    mask.input.checked = values.maskValues;
    hints.input.checked = values.showTypeHints;
    render();
  }

  function replacePair(pair) {
    filter.value = '';
    for (const source of sources) {
      source.revision++;
      source.file.value = '';
      source.area.value = pair[source.name];
      source.area.scrollTop = source.area.scrollLeft = 0;
    }
    status.textContent = '';
    releaseDownloads();
    render();
  }

  async function importFile(source) {
    const file = source.file.files?.[0];
    source.file.value = '';
    if (!file) return;
    const revision = ++source.revision;
    if (file.size > MAX_FILE_BYTES) {
      notify('文件超过 512 KB，请选择较小的本地文本文件。', 'error');
      return;
    }
    try {
      const text = await file.text();
      if (disposed || source.revision !== revision) return;
      if (text.includes('\0')) {
        notify('文件包含非文本内容，请选择 UTF-8 文本文件。', 'error');
        return;
      }
      source.area.value = text;
      render();
      notify('本地文件已导入。');
    } catch {
      if (source.revision === revision) notify('无法读取该文件，请选择本地文本文件。', 'error');
    }
  }

  function resetCopy() {
    copyRevision++;
    if (!manualCopy.hidden) status.textContent = '';
    manualCopy.value = '';
    manualCopy.hidden = true;
  }

  async function copyText(text, label, field = manualCopy) {
    if (!text.trim()) return;
    resetCopy();
    const revision = copyRevision;
    for (const provider of [() => api.clipboard, () => view.navigator?.clipboard]) {
      try {
        const service = provider();
        const write = typeof service === 'function' ? service : service?.writeText ?? service?.copy;
        if (typeof write !== 'function') continue;
        const result = await write.call(service, text);
        if (disposed || revision !== copyRevision) return;
        if (result !== false) return notify(`已复制${label}。`);
      } catch {
        if (disposed || revision !== copyRevision) return;
      }
    }
    if (field === manualCopy) {
      field.value = text;
      field.hidden = false;
      field.setAttribute('aria-label', `手动复制${label}`);
    }
    field.focus();
    field.select();
    notify(`剪贴板不可用，已选中${label}，请手动复制。`, 'info');
  }

  function releaseDownload(url) {
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    view.URL.revokeObjectURL(url);
  }
  function releaseDownloads() {
    for (const url of downloads.keys()) releaseDownload(url);
  }
  function downloadText(text, filename, mime) {
    if (!text.trim()) return;
    const anchor = el('a', '');
    let url;
    try {
      const file = new view.Blob([text], { type: `${mime};charset=utf-8` });
      url = view.URL.createObjectURL(file);
      downloads.set(url, null);
      anchor.href = url;
      anchor.download = filename;
      anchor.hidden = true;
      panel.append(anchor);
      anchor.click();
      // 让浏览器先接管点击，在下一个任务中撤销；提前卸载则同步释放。
      if (downloads.has(url)) downloads.set(url, setTimeout(() => releaseDownload(url), 0));
    } catch {
      if (downloads.has(url)) releaseDownload(url);
      notify('下载不可用，请使用对应的复制按钮。', 'error');
    } finally {
      anchor.remove();
    }
  }

  const initial = prefs.load();
  if (typeof initial?.then === 'function') {
    restore(null);
    initial.then(restore);
  } else restore(initial);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of listeners.splice(0)) remove();
      for (const source of sources) {
        source.revision++;
        source.area.value = source.file.value = '';
        source.overlay.textContent = source.gutter.textContent = '';
      }
      resetCopy();
      audit = null;
      preview.value = filter.value = status.textContent = '';
      issues.replaceChildren();
      diff.replaceChildren();
      releaseDownloads();
      panel.remove();
      releaseStyles();
    },
  };
}
