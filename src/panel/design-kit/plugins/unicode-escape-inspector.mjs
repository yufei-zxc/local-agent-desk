import {
  CATEGORY_NAMES, GRAPHEME_LIMIT, SAMPLE_TEXTS, buildDiagnosticReport, cleanInvisibleChars,
  convertEscapes, deserializePrefs, detectInvisibleChars, inspectGraphemeAt, inspectText,
  normalizeUnicode, serializePrefs,
} from './unicode-core.mjs';
import { injectUnicodeStyles } from './unicode-styles.mjs';

const PREF_KEY = 'unicode-escape-inspector:prefs';
const memory = new WeakMap();
const FORMATS = [
  ['js', 'JS \\u{}'], ['json', 'JSON \\uXXXX'], ['html', 'HTML 实体'],
  ['css', 'CSS 转义'], ['utf8', 'UTF-8 Hex'],
];
const ICONS = {
  inspect: 'M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3M8 17l4-10 4 10m-7-3h6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14m-9 4v7m4-7v7',
  edit: 'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M9 15l1-4 9-9 3 3-9 9-4 1m8-11 3 3',
  clean: 'M3 18 15 6l3 3L6 21l-3-3Zm9-9 3 3M6 3v5M3.5 5.5h5M19 14v6m-3-3h6M20 2v3m-1.5-1.5h3',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  layers: 'm12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  grid: 'M3 4h18v16H3zM3 10h18m-12 0v10m6-10v10',
  alert: 'M10.3 4a2 2 0 0 1 3.4 0l8 14a1.7 1.7 0 0 1-1.5 2.5H3.8A1.7 1.7 0 0 1 2.3 18l8-14ZM12 9v4m0 3.5v.1',
  next: 'M4 12h16m-7-7 7 7-7 7',
};

function preferenceStores(api, doc) {
  const stores = [];
  for (const access of [() => api.storage, () => doc.defaultView?.localStorage]) {
    try {
      const store = access();
      const get = store?.getItem ?? store?.get;
      const set = store?.setItem ?? store?.set;
      if (typeof get === 'function' && typeof set === 'function') {
        stores.push({ get: () => get.call(store, PREF_KEY), set: value => set.call(store, PREF_KEY, value) });
      }
    } catch { /* Sandboxed documents can throw on access. */ }
  }
  stores.push({ get: () => memory.get(doc), set: value => memory.set(doc, value) });
  return stores;
}

async function copyText(api, doc, text, isCurrent) {
  for (const access of [() => api.clipboard, () => doc.defaultView?.navigator?.clipboard]) {
    if (!isCurrent()) return false;
    try {
      const clipboard = access();
      if (typeof clipboard === 'function') {
        if (await clipboard.call(api, text) !== false) return true;
      } else if (typeof clipboard?.writeText === 'function') {
        if (await clipboard.writeText(text) !== false) return true;
      }
    } catch { /* Try the next available clipboard. */ }
  }
  return false;
}

function units(values, width) {
  return values.map(n => n.toString(16).toUpperCase().padStart(width, '0')).join(' ');
}

function glyphOf({ char, codePoints }, firstIssue) {
  if (firstIssue && codePoints.length === 1) return firstIssue.name;
  if (char === ' ') return '␣';
  if (char === '\t') return '⇥';
  if (/^[\r\n]+$/.test(char)) return '↵';
  if (codePoints[0].category === 'Cs') return '�';
  return /^\p{M}/u.test(char) ? `◌${char}` : char;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const stores = preferenceStores(api, doc);
  const listeners = [];
  let disposed = false;
  let noticeTimer;
  let direction = 'encode';
  let form = 'NFC';

  function on(target, event, handler) {
    target.addEventListener(event, handler);
    listeners.push(() => target.removeEventListener(event, handler));
  }

  function el(tag, cls = '', ...children) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    node.append(...children);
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

  function button(label, cls, action, symbol) {
    const node = el('button', cls);
    node.type = 'button';
    if (symbol) node.append(icon(symbol));
    node.append(label);
    if (action) on(node, 'click', action);
    return node;
  }

  function tabs(label, items, change) {
    const group = el('div', 'uei-tabs');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const buttons = items.map(([value, caption], i) => {
      const tab = button(caption, '', () => {
        for (const b of buttons) b.setAttribute('aria-pressed', String(tab === b));
        change(value);
      });
      tab.setAttribute('aria-pressed', String(i === 0));
      return tab;
    });
    group.append(...buttons);
    return group;
  }

  function toggle(label) {
    const input = el('input');
    input.type = 'checkbox';
    input.checked = true;
    return { input, label: el('label', 'uei-toggle', input, label) };
  }

  const notice = el('div', 'uei-notice');
  notice.setAttribute('role', 'status');
  function notify(message) {
    if (disposed) return;
    clearTimeout(noticeTimer);
    notice.textContent = message;
    noticeTimer = setTimeout(() => { notice.textContent = ''; }, 3200);
    try {
      const result = typeof api.toast === 'function' ? api.toast(message) : api.toast?.show?.(message);
      Promise.resolve(result).catch(() => {});
    } catch { /* The local live region also announces the message. */ }
  }

  const title = el('h1', '', el('span', 'uei-brand', icon('inspect')), 'Unicode 字符检查器');
  const samples = SAMPLE_TEXTS.map(({ label, text }) => button(label, 'uei-sample', () => setSource(text)));
  const clear = button('清空', 'uei-clear', () => setSource(''), 'trash');
  const actions = el('div', 'uei-samples', el('span', 'uei-muted', '示例'), ...samples, clear);
  const top = el('header', 'uei-header', title, actions);

  const labels = ['字素数', '码点数', 'UTF-16 长度', 'UTF-8 字节数', '隐形字符'];
  const values = labels.map(() => el('span', '', '0'));
  const locate = button('', 'uei-locate');
  locate.append(values[4], icon('next'));
  locate.title = '点击逐项定位隐形字符';
  locate.setAttribute('aria-label', '定位下一个隐形字符');
  const metrics = labels.map((label, i) => {
    const term = el('dt');
    if (i === 4) term.append(icon('alert'));
    term.append(label);
    return el('div', 'uei-stat', term, el('dd', '', i === 4 ? locate : values[i]));
  });
  const stats = el('dl', 'uei-panel uei-stats', ...metrics);
  on(metrics[4], 'click', locateNext);

  const heading = (symbol, label) => el('h2', '', icon(symbol), label);
  const source = el('textarea', 'uei-source');
  source.setAttribute('aria-label', '输入原文');
  source.placeholder = '在这里粘贴文本，或从上方选择示例…';
  source.spellcheck = false;
  source.autocomplete = 'off';
  source.setAttribute('autocorrect', 'off');
  source.setAttribute('autocapitalize', 'off');
  const preserve = toggle('保留 Emoji 连接符');
  const spaces = toggle('特殊空格转半角');
  const clean = button('一键净化', 'uei-primary', () => {
    const result = cleanInvisibleChars(source.value, {
      preserveEmojiZwj: preserve.input.checked, normalizeSpaces: spaces.input.checked,
    });
    if (source.value === result) return notify('当前选项下无需净化');
    setSource(result);
    notify('已净化原文');
  }, 'clean');
  const preview = el('div', 'uei-preview');
  const previewHint = el('span', 'uei-muted');
  const detail = el('div', 'uei-detail');
  detail.setAttribute('role', 'status');
  const inputPanel = el('section', 'uei-panel uei-input',
    el('div', 'uei-line', heading('edit', '文本输入'), clean), source,
    el('div', 'uei-line uei-preview-head', el('h3', '', icon('eye'), '标记预览'), previewHint),
    preview, detail, el('div', 'uei-options', preserve.label, spaces.label));

  function selectForCopy(field) {
    field.focus();
    field.select();
    return '已选中结果，请按 Ctrl+C 或 ⌘C 复制';
  }

  function output(label) {
    const field = el('textarea');
    field.setAttribute('aria-label', label);
    field.readOnly = true;
    field.spellcheck = false;
    let value = '';
    const copy = button('复制', 'uei-copy', async () => {
      const original = value;
      const isCurrent = () => !disposed && original === value;
      const copied = await copyText(api, doc, original, isCurrent);
      if (!isCurrent()) return;
      if (copied) return notify(`${label}已复制`);
      notify(selectForCopy(field));
    }, 'copy');
    copy.setAttribute('aria-label', `复制${label}`);
    return {
      container: el('div', 'uei-output', field, copy),
      set(text, error = false) {
        value = text;
        field.value = text;
        field.placeholder = '等待输入…';
        field.setAttribute('aria-invalid', String(error));
        copy.disabled = error || !text;
      },
    };
  }

  const escapeOutput = output('转义结果');
  const format = el('select');
  format.setAttribute('aria-label', '转义格式');
  for (const [key, name] of FORMATS) {
    const option = el('option', '', name);
    option.value = key;
    format.append(option);
  }
  format.value = 'js';
  const modes = tabs('转换方向', [['encode', '编码'], ['decode', '解码']], value => {
    direction = value;
    renderEscapes();
  });
  const normalOutput = output('正规化结果');
  const normalHint = el('span', 'uei-muted');
  const forms = tabs('正规化形式', ['NFC', 'NFD', 'NFKC', 'NFKD'].map(name => [name, name]), value => {
    form = value;
    renderNormalization();
  });
  const conversionPanel = el('section', 'uei-panel uei-conversion',
    el('div', 'uei-line', el('div', 'uei-format', heading('code', '转义转换'), format), modes),
    escapeOutput.container, el('div', 'uei-line uei-normal-head', heading('layers', '正规化'), forms),
    normalOutput.container, normalHint);

  const columns = ['索引', '字素', '码点', '分类', 'UTF-8 字节', 'UTF-16 单元', '标记'];
  const body = el('tbody');
  const table = el('table', '', el('thead', '', el('tr', '', ...columns.map(col => el('th', '', col)))), body);
  table.setAttribute('aria-label', '逐字素编码信息');
  const tableHint = el('span', 'uei-muted');
  const empty = el('div', 'uei-empty', '输入文本后，在这里查看每个字素的编码。');
  const reportField = el('textarea', 'uei-report-text');
  reportField.readOnly = true;
  reportField.spellcheck = false;
  reportField.setAttribute('aria-label', '批量诊断摘要');
  const reportStatus = el('span', 'uei-muted');
  reportStatus.setAttribute('role', 'status');
  const closeReport = button('关闭摘要', 'uei-copy', hideReport);
  const report = el('div', 'uei-report', el('div', 'uei-line', reportStatus, closeReport), reportField);
  const exportReport = button('批量诊断摘要', 'uei-export', async () => {
    const text = buildDiagnosticReport(source.value);
    reportField.value = text;
    report.hidden = false;
    exportReport.setAttribute('aria-expanded', 'true');
    reportStatus.textContent = '已生成全文摘要';
    const isCurrent = () => !disposed && !report.hidden && reportField.value === text;
    const copied = await copyText(api, doc, text, isCurrent);
    if (!isCurrent()) return;
    const message = copied ? '批量诊断摘要已复制' : selectForCopy(reportField);
    reportStatus.textContent = message;
    notify(message);
  }, 'copy');
  exportReport.title = '生成并复制全文诊断摘要';
  const nextHit = button('下一处', 'uei-copy', locateNext, 'next');
  const back = button(`返回前 ${GRAPHEME_LIMIT} 个字素`, 'uei-copy', showPreviewRows);
  const hitPosition = el('span', 'uei-hit-position');
  hitPosition.setAttribute('role', 'status');
  const hitControls = el('div', 'uei-line uei-hit-controls', hitPosition, el('div', 'uei-format', back, nextHit));
  const anatomy = el('section', 'uei-panel uei-anatomy',
    el('div', 'uei-line', el('div', 'uei-format', heading('grid', '字素解剖'), tableHint), exportReport),
    report, hitControls, el('div', 'uei-scroll', table), empty);
  const view = el('div', 'uei', top, stats, el('div', 'uei-panels', inputPanel, conversionPanel, notice), anatomy);

  function hideReport() {
    report.hidden = true;
    reportField.value = '';
    exportReport.setAttribute('aria-expanded', 'false');
  }

  function renderEscapes() {
    try {
      escapeOutput.set(convertEscapes(source.value, direction, format.value));
    } catch (err) {
      escapeOutput.set(err.message, true);
    }
  }

  function renderNormalization() {
    const result = normalizeUnicode(source.value, form);
    normalOutput.set(result.text);
    const delta = result.delta > 0 ? `+${result.delta}` : result.delta;
    const change = result.changed ? `内容已变化，差值 ${delta}` : '内容未变化';
    normalHint.textContent = `码点 ${result.before} → ${result.after} · ${change}`;
  }

  let matches = [];
  let graphemes = [];
  let rows = [];
  let selectedHit = -1;
  let selectedRow;

  function renderPreview(text, end) {
    const parts = [];
    let offset = 0;
    // One delegated handler covers all markers, even after repeated input.
    for (const [i, match] of matches.entries()) {
      if (match.index >= end) break;
      // Even a single extended grapheme can contain thousands of joiners.
      if (i >= 1000) {
        end = match.index;
        break;
      }
      const pill = button(`[${match.name}]`, `uei-marker uei-${match.kind}`);
      pill.dataset.hit = String(i);
      pill.title = describeHit(match);
      parts.push(text.slice(offset, match.index), pill);
      offset = match.index + match.char.length;
    }
    parts.push(text.slice(offset, end));
    if (end < text.length) parts.push('…');
    preview.replaceChildren(...parts);
    previewHint.textContent = matches.at(-1)?.index >= end ? '点击警示数定位预览外字符'
      : matches.length ? '点击标记定位原文' : '未发现隐形字符';
  }

  on(preview, 'click', event => {
    const hit = event.target.dataset.hit;
    if (hit !== undefined) selectHit(Number(hit), false);
  });

  function describeHit(match) {
    return `${match.hex} ${match.label} · 索引 ${match.index} · ${match.risk}`;
  }

  function clearHighlight() {
    if (selectedRow) {
      selectedRow.className = '';
      selectedRow.setAttribute('aria-current', 'false');
    }
    selectedRow = null;
  }

  function showPreviewRows() {
    clearHighlight();
    selectedHit = -1;
    hitPosition.textContent = '';
    detail.textContent = '';
    hitControls.hidden = back.hidden = nextHit.hidden = true;
    body.replaceChildren(...rows);
  }

  function locateNext() {
    if (matches.length) selectHit((selectedHit + 1) % matches.length, true);
  }

  function selectHit(i, jumpToRow) {
    const match = matches[i];
    const rowIndex = graphemes.findIndex(g => g.index <= match.index && match.index < g.index + g.char.length);
    const wasOutside = !back.hidden;
    clearHighlight();
    if (rowIndex < 0) {
      // Display just the containing cluster, even if the match is a ZWJ in its middle.
      selectedRow = rowFor(inspectGraphemeAt(source.value, match.index));
      body.replaceChildren(selectedRow);
    } else {
      if (wasOutside) body.replaceChildren(...rows);
      selectedRow = rows[rowIndex];
    }
    selectedRow.className = 'uei-hit';
    selectedRow.setAttribute('aria-current', 'true');
    selectedHit = i;
    hitControls.hidden = false;
    back.hidden = rowIndex >= 0;
    nextHit.hidden = matches.length < 2;
    hitPosition.textContent = `${i + 1} / ${matches.length} · ${match.name} · 索引 ${match.index}${rowIndex < 0 ? '（预览外）' : ''}`;
    detail.textContent = describeHit(match);
    if (!jumpToRow) source.focus();
    source.setSelectionRange(match.index, match.index + match.char.length);
    if (jumpToRow) selectedRow.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }

  function rowFor(item) {
    const { codePoints, index } = item;
    const issues = item.isInvisible ? detectInvisibleChars(item.char).matches : [];
    const issue = issues[0]?.index === 0 ? issues[0] : undefined;
    const glyph = el('span', 'uei-glyph', glyphOf(item, issue));
    if (issue && codePoints.length === 1) glyph.className += ` uei-${issue.kind}`;
    const tags = el('div', 'uei-tags');
    if (item.isInvisible) {
      const found = new Set();
      for (const match of issues) {
        if (found.has(match.name)) continue;
        found.add(match.name);
        const tag = el('span', `uei-tag uei-${match.kind}`, match.kind === 'bidi' ? `双向 · ${match.name}` : `隐形 · ${match.name}`);
        tag.title = `${match.label}：${match.risk}`;
        tags.append(tag);
      }
    }
    if (item.isConfusable) tags.append(el('span', 'uei-tag uei-confusable', '易混淆'));
    if (item.isNonBmp) tags.append(el('span', 'uei-tag uei-extra', '非 BMP'));
    if (codePoints.some(p => p.category === 'Cs')) tags.append(el('span', 'uei-tag uei-control', '孤立代理项'));
    if (!tags.childElementCount) tags.append('—');
    const lines = getter => codePoints.map(getter).join('\n');
    const points = el('span', 'uei-points', lines(p => p.hex));
    points.title = lines(p => `${p.dec} · ${p.name}`);
    const cells = [String(index), glyph, points, lines(p => `${p.category} ${CATEGORY_NAMES[p.category]}`),
      lines(p => units(p.utf8Bytes, 2)), lines(p => units(p.utf16Units, 4)), tags];
    return el('tr', '', ...cells.map((content, i) => {
      const cell = el('td', '', content);
      cell.dataset.label = columns[i];
      return cell;
    }));
  }

  function render() {
    const text = source.value;
    const inspection = inspectText(text);
    const { truncated, codePointCount, utf16Length, utf8ByteLength } = inspection;
    graphemes = inspection.graphemes;
    matches = detectInvisibleChars(text).matches;
    const total = matches.length;
    const numbers = [`${graphemes.length}${truncated ? '+' : ''}`, codePointCount, utf16Length, utf8ByteLength, total];
    values.forEach((node, i) => { node.textContent = String(numbers[i]); });
    metrics[4].className = `uei-stat${total ? ' uei-warning' : ''}`;
    samples.forEach((node, i) => node.setAttribute('aria-pressed', String(text === SAMPLE_TEXTS[i].text)));
    clear.disabled = !text;
    clean.disabled = !total;
    locate.disabled = !total;
    hideReport();

    const last = graphemes.at(-1);
    const end = last ? last.index + last.char.length : 0;
    renderPreview(text, end);
    rows = graphemes.map(rowFor);
    showPreviewRows();
    empty.hidden = Boolean(text);
    table.hidden = !text;
    tableHint.textContent = `${truncated ? `前 ${GRAPHEME_LIMIT} 个字素（已截断） · ` : ''}UTF-16 索引从 0 开始`;
    renderEscapes();
    renderNormalization();
  }

  function setSource(text) {
    source.value = text;
    render();
    source.focus();
  }

  let prefsEdited = false;
  async function restore() {
    for (const store of stores) {
      try {
        let value = store.get();
        if (typeof value?.then === 'function') value = await value;
        if (disposed || prefsEdited) return;
        if (value == null) continue;
        const prefs = deserializePrefs(value);
        format.value = prefs.escapeFormat;
        preserve.input.checked = prefs.preserveEmojiZwj;
        renderEscapes();
        return;
      } catch { /* Try the next storage tier. */ }
    }
  }

  // Serialize async writes, coalescing rapid changes to the most recent pair.
  let saving = false;
  let pending;
  async function save() {
    prefsEdited = true;
    pending = serializePrefs({ escapeFormat: format.value, preserveEmojiZwj: preserve.input.checked });
    if (saving) return;
    saving = true;
    while (pending) {
      const value = pending;
      pending = undefined;
      for (const store of stores) {
        try {
          const result = store.set(value);
          if ((typeof result?.then === 'function' ? await result : result) !== false) break;
        } catch { /* Try the next storage tier. */ }
      }
    }
    saving = false;
  }

  on(source, 'input', render);
  on(format, 'change', () => { renderEscapes(); save(); });
  on(preserve.input, 'change', save);
  source.value = SAMPLE_TEXTS[1].text;
  render();
  const releaseStyles = injectUnicodeStyles(doc);
  root.append(view);
  restore();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(noticeTimer);
      for (const remove of listeners) remove();
      view.remove();
      releaseStyles();
    },
  };
}
