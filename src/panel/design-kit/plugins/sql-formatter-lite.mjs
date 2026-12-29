import { formatSql, minifySql, inspectSqlSafety, measureSqlCompression, SQL_TEMPLATES } from './sql-core.mjs';
import { injectSqlStyles } from './sql-styles.mjs';

const preferenceKey = 'sql-formatter-lite:preferences';
let memoryPreferences;

// Host storage may be synchronous or asynchronous. Even obtaining localStorage
// can throw in a sandboxed document, so each provider is opened lazily.
function preferenceStore(api, view) {
  const stores = [() => api.storage, () => view.localStorage];
  function access(value, level = 0) {
    const saving = value !== undefined;
    if (level === stores.length) {
      if (saving) memoryPreferences = value;
      else return memoryPreferences;
      return;
    }
    const fallback = () => access(value, level + 1);
    function accept(result) {
      if (saving) return result === false ? fallback() : undefined;
      if (typeof result === 'string') {
        try { result = JSON.parse(result); } catch { return fallback(); }
      }
      if (result?.indentSize !== 2 && result?.indentSize !== 4) return fallback();
      return {
        indentSize: result.indentSize,
        uppercaseKeywords: result.uppercaseKeywords !== false,
        breakAfterComma: result.breakAfterComma === true,
      };
    }
    try {
      const storage = stores[level]();
      if (!storage) return fallback();
      let result;
      if (saving) {
        result = storage.set ? storage.set(preferenceKey, value)
          : storage.setItem(preferenceKey, JSON.stringify(value));
      } else {
        result = storage.get ? storage.get(preferenceKey) : storage.getItem(preferenceKey);
      }
      return result?.then ? Promise.resolve(result).then(accept, fallback) : accept(result);
    } catch {
      return fallback();
    }
  }

  let pending;
  return {
    load: () => access(),
    save({ indentSize, uppercaseKeywords, breakAfterComma }) {
      const save = () => access({ indentSize, uppercaseKeywords, breakAfterComma });
      pending = pending ? pending.then(save) : save();
    },
  };
}

const example = `select c.name, count(o.id) as order_count, sum(o.total) as amount
from customers c left join orders o on c.id = o.customer_id
where o.status = 'Paid' and o.total > 0
group by c.name having count(o.id) >= 2 order by amount desc limit 10;`;

const paths = {
  database: 'M4 6a8 3 0 1 0 16 0a8 3 0 1 0-16 0M4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
  shield: 'M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5L12 2ZM8.5 12l2.5 2.5 5-5',
  format: 'm4 20 12-12-3-3L1 17l3 3Zm5-11 3 3M19 2v4m-2-2h4M5 3v4M3 5h4m12 9v6m-3-3h6',
  minify: 'M4 9h16M4 15h16M9 2l3 3 3-3M9 22l3-3 3 3',
  sample: 'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4',
  clear: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2',
  input: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  output: 'M4 5h16M8 10h12M8 15h8M4 20h16',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  alert: 'M12 3 2 21h20L12 3Zm0 6v5m0 3v.2',
  ok: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-13 0 3 3 5-6',
};

export function mount(root, api = {}) {
  const doc = root.ownerDocument || globalThis.document;
  const view = doc.defaultView || globalThis;
  const preferences = preferenceStore(api, view);
  const listeners = [];
  let disposed = false, optionsChanged = false;
  let mode = 'format';

  function element(parent, tag, classes, text) {
    const node = doc.createElement(tag);
    if (classes) node.className = classes;
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function icon(parent, name) {
    if (!doc.createElementNS) return;
    const svg = tag => doc.createElementNS('http://www.w3.org/2000/svg', tag);
    const image = svg('svg');
    const path = svg('path');
    image.setAttribute('class', 'sfl-icon');
    image.setAttribute('viewBox', '0 0 24 24');
    image.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', paths[name]);
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.8');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('fill', 'none');
    image.appendChild(path);
    parent.appendChild(image);
  }

  function on(node, type, handler) {
    node.addEventListener(type, handler);
    listeners.push(() => node.removeEventListener(type, handler));
  }

  function button(parent, action, label, variant = '') {
    const node = element(parent, 'button', `sfl-button ${variant}`);
    node.type = 'button';
    node.setAttribute('data-action', action);
    icon(node, action);
    element(node, 'span', '', label);
    return node;
  }

  const app = element(root, 'section', 'sfl');
  app.setAttribute('aria-label', 'SQL 格式化工具台');
  const heading = element(app, 'header', 'sfl-heading sfl-row');
  const brand = element(heading, 'div', 'sfl-brand sfl-row');
  icon(element(brand, 'span', 'sfl-logo'), 'database');
  element(brand, 'h2', '', 'SQL 格式化');
  element(brand, 'span', 'sfl-lite', 'LITE');
  const offline = element(heading, 'span', 'sfl-offline');
  icon(offline, 'shield');
  element(offline, 'span', '', '仅在本地处理');

  const bar = element(app, 'div', 'sfl-row sfl-bar');
  const actions = element(bar, 'div', 'sfl-row sfl-actions');
  const format = button(actions, 'format', '美化', 'sfl-primary');
  format.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
  const minify = button(actions, 'minify', '压缩');
  const sample = button(actions, 'sample', '示例 SQL');
  const clear = button(actions, 'clear', '清空', 'sfl-quiet');

  const options = element(bar, 'div', 'sfl-row sfl-options');
  const indentLabel = element(options, 'label', 'sfl-setting', '缩进');
  const indent = element(indentLabel, 'select');
  indent.setAttribute('aria-label', '缩进');
  indent.setAttribute('data-option', 'indentSize');
  for (const size of ['2', '4']) element(indent, 'option', '', `${size} 格`).value = size;
  indent.value = '2';
  function optionSwitch(key, label, checked) {
    const toggle = element(options, 'label', 'sfl-switch');
    const control = element(toggle, 'input');
    control.type = 'checkbox';
    control.checked = checked;
    control.setAttribute('role', 'switch');
    control.setAttribute('data-option', key);
    element(toggle, 'span', 'sfl-track');
    element(toggle, 'span', '', label);
    return control;
  }
  const upper = optionSwitch('uppercaseKeywords', '关键字大写', true);
  const comma = optionSwitch('breakAfterComma', '逗号后换行', false);
  const templates = element(options, 'select', 'sfl-templates');
  templates.setAttribute('aria-label', '常用模板');
  templates.setAttribute('data-role', 'template');
  const prompt = element(templates, 'option', '', '常用模板');
  prompt.value = '';
  prompt.disabled = true;
  for (const { id, label } of SQL_TEMPLATES) element(templates, 'option', '', label).value = id;
  templates.value = '';

  function formatOptions() {
    return {
      indentSize: indent.value === '4' ? 4 : 2,
      uppercaseKeywords: upper.checked,
      breakAfterComma: comma.checked,
    };
  }

  const grid = element(app, 'div', 'sfl-grid');
  function pane(role, label, placeholder) {
    const panel = element(grid, 'section', 'sfl-pane');
    const head = element(panel, 'div', 'sfl-row sfl-pane-head');
    const title = element(head, 'h3', 'sfl-row');
    icon(title, role);
    const name = element(title, 'span', '', label);
    const editor = element(panel, 'div', 'sfl-editor');
    const gutter = element(editor, 'div', 'sfl-gutter');
    gutter.setAttribute('aria-hidden', 'true');
    const lines = element(gutter, 'pre', 'sfl-lines');
    const field = element(editor, 'textarea', 'sfl-code');
    field.setAttribute('aria-label', label);
    field.setAttribute('data-role', role);
    field.setAttribute('wrap', 'off');
    field.setAttribute('autocomplete', 'off');
    field.setAttribute('autocapitalize', 'off');
    field.spellcheck = false;
    field.readOnly = role === 'output';
    field.placeholder = placeholder;
    const foot = element(panel, 'div', 'sfl-row sfl-foot');
    const stats = element(foot, 'span');
    on(field, 'scroll', () => { gutter.scrollTop = field.scrollTop; });
    let previousCount = 0;
    function update() {
      const count = field.value.split('\n').length;
      if (count !== previousCount) {
        lines.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
        previousCount = count;
      }
      stats.textContent = `${count} 行 · ${field.value.length} 字符`;
      gutter.scrollTop = field.scrollTop;
    }
    return { field, head, name, foot, stats, update };
  }

  const input = pane('input', 'SQL 输入', '输入或粘贴 SQL，或试试「示例 SQL」');
  const output = pane('output', '格式化结果', '处理后的 SQL 将显示在这里');
  const copy = button(output.head, 'copy', '复制结果');
  element(input.foot, 'span', 'sfl-shortcut', 'Ctrl / ⌘ + Enter 美化');
  const comparison = element(output.foot, 'span', 'sfl-comparison');
  comparison.setAttribute('data-role', 'compression');
  comparison.setAttribute('title', '体积对比');
  const status = element(output.foot, 'span', 'sfl-status');
  status.setAttribute('role', 'status');

  const check = element(app, 'section', 'sfl-check');
  const checkHead = element(check, 'div', 'sfl-row sfl-check-head');
  const checkTitle = element(checkHead, 'div', 'sfl-row');
  icon(checkTitle, 'pulse');
  element(checkTitle, 'h3', '', '静态体检');
  const badge = element(checkTitle, 'span', 'sfl-badge');
  const count = element(checkHead, 'span', 'sfl-count');
  const details = element(check, 'div', 'sfl-details');
  const tableRow = element(details, 'div', 'sfl-row sfl-tables');
  element(tableRow, 'span', 'sfl-caption', '引用表');
  const tags = element(tableRow, 'div', 'sfl-tags sfl-row');
  const alerts = element(details, 'div', 'sfl-alerts');
  alerts.setAttribute('aria-live', 'polite');

  function inspect(sql) {
    const { statements, tables, warnings, readOnly } = inspectSqlSafety(sql);
    badge.textContent = !statements ? '待输入' : readOnly ? '只读' : '写入';
    badge.setAttribute('data-state', !statements ? 'idle' : readOnly ? 'read' : 'write');
    count.textContent = `${statements} 条语句`;
    tags.textContent = tables.length ? '' : '—';
    for (const table of tables) element(tags, 'code', 'sfl-tag', table);
    alerts.textContent = '';
    alerts.setAttribute('data-warning', String(warnings.length > 0));
    if (!statements) {
      alerts.textContent = '输入 SQL 后自动检查常见写入风险。';
      return;
    }
    for (const message of warnings.length ? warnings : ['未发现常见高风险语句。']) {
      const row = element(alerts, 'p', 'sfl-row');
      icon(row, warnings.length ? 'alert' : 'ok');
      element(row, 'span', '', message);
    }
  }

  function refresh(nextMode = mode) {
    mode = nextMode;
    const sql = input.field.value;
    const compressing = mode === 'minify';
    output.field.value = compressing ? minifySql(sql) : formatSql(sql, formatOptions());
    output.name.textContent = compressing ? '压缩结果' : '格式化结果';
    output.field.setAttribute('aria-label', output.name.textContent);
    comparison.hidden = !compressing || !sql.length;
    output.stats.hidden = !comparison.hidden;
    if (comparison.hidden) comparison.textContent = '';
    else {
      const { originalChars, minifiedChars, savedPercent } = measureSqlCompression(sql, output.field.value);
      comparison.textContent = `${originalChars} → ${minifiedChars} 字符 · 省 ${savedPercent}%`;
    }
    copy.disabled = !output.field.value;
    status.textContent = '';
    input.update();
    output.update();
    inspect(sql);
  }

  function notify(message, type) {
    if (disposed) return;
    status.textContent = message;
    try {
      const result = typeof api.toast === 'function' ? api.toast(message, type) : api.toast?.[type]?.(message);
      result?.catch?.(() => {});
    } catch { /* Inline status is always available. */ }
  }

  async function copyResult() {
    const value = output.field.value;
    if (!value) return;
    for (const get of [() => api.clipboard, () => view.navigator?.clipboard]) {
      if (disposed) return;
      try {
        const clipboard = get();
        if (!clipboard) continue;
        const result = typeof clipboard === 'function' ? clipboard(value) : clipboard.writeText(value);
        if ((await result) === false) continue;
        notify('已复制结果', 'success');
        return;
      } catch {
        if (disposed) return;
      }
    }
    if (!disposed) {
      output.field.select?.();
      notify('无法访问剪贴板，请手动复制', 'error');
    }
  }

  function changeOptions() {
    optionsChanged = true;
    preferences.save(formatOptions());
    refresh('format');
  }

  on(indent, 'change', changeOptions);
  on(upper, 'change', changeOptions);
  on(comma, 'change', changeOptions);
  on(templates, 'change', () => {
    const template = SQL_TEMPLATES.find(item => item.id === templates.value);
    templates.value = '';
    if (!template) return;
    input.field.value = template.sql;
    refresh('format');
  });
  on(input.field, 'input', () => refresh());
  on(input.field, 'keydown', event => {
    if (!event.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      refresh('format');
    }
  });
  on(format, 'click', () => refresh('format'));
  on(minify, 'click', () => refresh('minify'));
  on(sample, 'click', () => {
    input.field.value = example;
    refresh('format');
  });
  on(clear, 'click', () => {
    input.field.value = '';
    refresh('format');
    input.field.focus?.();
  });
  on(copy, 'click', copyResult);

  const release = injectSqlStyles(doc);
  refresh();
  function restore(saved) {
    if (disposed || optionsChanged || !saved) return;
    indent.value = String(saved.indentSize);
    upper.checked = saved.uppercaseKeywords;
    comma.checked = saved.breakAfterComma;
    refresh();
  }
  const saved = preferences.load();
  if (saved?.then) saved.then(restore);
  else restore(saved);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of listeners) remove();
      listeners.length = 0;
      input.field.value = output.field.value = '';
      app.parentNode?.removeChild(app);
      release();
    },
  };
}
