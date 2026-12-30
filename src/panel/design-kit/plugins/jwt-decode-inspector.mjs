import {
  LOCAL_NOTICE, MAX_INPUT_BYTES, auditClaims, buildSyntheticSample, compactSegments,
  describeStandardClaims, deserializePrefs, diffClaims, exportClaimsReport, maskClaims,
  parseCompactClaims, serializePrefs,
} from './claim-core.mjs';
import { injectClaimStyles } from './claim-styles.mjs';

const prefsKey = 'jwt-decode-inspector:prefs';
let memoryPrefs = null;

// 仅在访问时取得存储对象：浏览器也可能直接拒绝读取 localStorage 属性。
function preferenceStore(api, win) {
  const sources = [() => api.storage, () => win?.localStorage];
  let tier = 0;
  function access(value) {
    const writing = value !== undefined;
    if (tier >= sources.length) {
      if (writing) memoryPrefs = value;
      return memoryPrefs;
    }
    const index = tier;
    const fallback = () => {
      tier = Math.max(index + 1, tier);
      return access(value);
    };
    try {
      const store = sources[index]();
      const get = store?.getItem ?? store?.get;
      const set = store?.setItem ?? store?.set;
      if (typeof get !== 'function' || typeof set !== 'function') return fallback();
      const result = writing ? set.call(store, prefsKey, value) : get.call(store, prefsKey);
      return result?.then ? Promise.resolve(result).catch(fallback) : result;
    } catch {
      return fallback();
    }
  }
  let pending;
  return {
    read: () => access(),
    save(prefs) {
      const snapshot = serializePrefs(prefs);
      // 异步写入按点击顺序完成。
      pending = pending?.then ? pending.then(() => access(snapshot)) : access(snapshot);
    },
  };
}

const paths = {
  shield: 'M12 2 3 6v6q0 6 9 10 9-4 9-10V6Z M8 12l3 3 5-6',
  logo: 'M9 3H5v6m10-6h4v6M5 15v6h4m10-6v6h-4 M8 12h.1M12 12h.1M16 12h.1',
  mask: 'M3 3l18 18M9.5 5.3 12 5c5 0 9 7 9 7a19 19 0 0 1-2.4 3.4M6 6.6C4 8.2 2 12 2 12s4 7 10 7q2 0 4-1M9 10a3 3 0 0 0 4 4',
  copy: 'M9 8h10q2 0 2 2v10q0 1-2 1H9q-1 0-1-1V9q0-1 1-1ZM15 5V4q0-1-1-1H4Q3 3 3 4v10q0 1 1 1h1',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  clear: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 3l-4 18',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l4 2',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  braces: 'M9 3Q5 3 5 7v2q0 3-3 3 3 0 3 3v2q0 4 4 4M15 3q4 0 4 4v2q0 3 3 3-3 0-3 3v2q0 4-4 4',
  tick: 'm5 12 4 4L19 6',
};

function elements(doc) {
  function el(tag, cls, text) {
    const item = doc.createElement(tag);
    if (cls) item.className = cls;
    if (text !== undefined) item.textContent = text;
    return item;
  }
  function box(cls, ...children) {
    const item = el('div', cls);
    item.append(...children);
    return item;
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
  function button(action, label, symbol, cls = '') {
    const btn = el('button', `jdi-btn ${cls}`);
    btn.type = 'button';
    btn.setAttribute('data-action', action);
    if (symbol) btn.append(icon(symbol));
    btn.append(el('span', '', label));
    return btn;
  }
  function heading(symbol, title) {
    const h = el('h3', 'jdi-heading');
    h.append(icon(symbol), el('span', '', title));
    return h;
  }
  return { el, box, button, heading, icon };
}

function renderJson(pre, data, el) {
  if (!data) {
    pre.textContent = '等待有效输入';
    return;
  }
  const json = JSON.stringify(data, null, 2);
  // 大对象直接展示文本，避免为数千个值分别创建 DOM 节点。
  if (json.length > 4096) {
    pre.textContent = json;
    return;
  }
  const pieces = [];
  let start = 0;
  for (const match of json.matchAll(/"(?:\\.|[^"\\])*"(:)?|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null/g)) {
    const [text, colon] = match;
    const cls = colon ? 'jdi-json-key' : text.startsWith('"') ? 'jdi-string' : 'jdi-number';
    pieces.push(json.slice(start, match.index), el('span', cls, text));
    start = match.index + text.length;
  }
  pre.replaceChildren(...pieces, json.slice(start));
}

function tokenEditor({ el, box }, on, secondary = false) {
  const input = el('textarea', secondary ? 'jdi-input jdi-compare-input' : 'jdi-input');
  input.placeholder = secondary ? '粘贴第二份 JWT，与上方输入对比…' : '粘贴三段式 JWT，或选择上方示例…';
  input.setAttribute('aria-label', secondary ? '第二份令牌输入' : '令牌输入');
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('autocorrect', 'off');
  input.spellcheck = false;
  input.autocomplete = 'off';
  const preview = el('pre', secondary ? 'jdi-preview jdi-compare-preview' : 'jdi-preview');
  preview.setAttribute('aria-hidden', 'true');
  const editor = box('jdi-editor', input, preview);
  function resetScroll() { input.scrollTop = preview.scrollTop = 0; }
  on(input, 'blur', resetScroll);
  on(input, 'scroll', () => { preview.scrollTop = input.scrollTop; });

  function load(kind) {
    input.value = kind ? buildSyntheticSample(kind, Date.now()) : '';
    resetScroll();
  }
  function update(parsed, mask) {
    const hidden = mask && !!input.value;
    const segments = parsed.valid ? compactSegments(input.value) : [];
    input.setAttribute('aria-invalid', String(!!input.value && !parsed.valid));
    preview.replaceChildren();
    segments.forEach((value, i) => {
      if (i) preview.append('.');
      const name = ['Header', 'Payload', 'Signature'][i];
      const text = hidden && value ? `[${name} 已隐藏]` : value;
      preview.append(el('span', ['jdi-head', 'jdi-body', 'jdi-sig'][i], text));
    });
    if (!parsed.valid && hidden) preview.textContent = '输入已隐藏，点击编辑';
    editor.setAttribute('data-preview', String(parsed.valid || hidden));
    return segments;
  }
  return { input, editor, load, update };
}

function diffSection({ el, box }, name, { counts, changes }) {
  const title = el('h4', `jdi-legend jdi-${name === 'Header' ? 'head' : 'body'}`, name);
  const totals = el('span', 'jdi-muted',
    `新增 ${counts.added} · 移除 ${counts.removed} · 变更 ${counts.changed} · 未变 ${counts.unchanged}`);
  const section = box('jdi-diff-section', box('jdi-bar', title, totals));
  if (!changes.length) return section;
  const list = el('div', 'jdi-diff-list');
  const levels = { added: 'info', removed: 'error', changed: 'warn' };
  for (const change of changes) {
    const badge = el('span', 'jdi-badge', change.label);
    badge.setAttribute('data-level', levels[change.status]);
    const row = box('jdi-diff-row', badge, el('code', '', change.path));
    if (!change.masked) {
      const values = [change.before, change.after].filter(value => value !== undefined);
      row.append(el('code', 'jdi-muted', values.map(value => JSON.stringify(value)).join(' → ')));
    }
    list.append(row);
  }
  section.append(list);
  return section;
}

function timelineView({ el, box, heading, button }) {
  const state = el('span', 'jdi-badge');
  const utc = button('utc', 'UTC');
  const local = button('local', '本地时间');
  const zones = box('jdi-group jdi-zones', utc, local);
  zones.setAttribute('role', 'group');
  zones.setAttribute('aria-label', '时间显示');
  const label = el('span');
  const progress = el('progress', 'jdi-progress');
  progress.max = 100;
  progress.setAttribute('aria-label', '有效期已用百分比');
  const meter = box('jdi-meter', progress, label);
  const rows = ['iat', 'nbf', 'exp'].map((key, i) => {
    const date = el('time');
    const relative = el('span', 'jdi-relative');
    const row = box('jdi-point', el('code', '', key), el('span', '', ['签发', '生效', '过期'][i]), date, relative);
    return { key, row, date, relative };
  });
  const card = box('jdi-card jdi-time', box('jdi-bar', box('jdi-inline', heading('clock', '有效期时间轴'), state), zones),
    meter, box('jdi-points', ...rows.map(item => item.row)));
  function update(payload, now, timeZone) {
    utc.setAttribute('aria-pressed', String(timeZone === 'utc'));
    local.setAttribute('aria-pressed', String(timeZone === 'local'));
    const details = describeStandardClaims(payload, now, { timeZone });
    const times = {};
    for (const { key, row, date, relative } of rows) {
      const claim = details.find(item => item.key === key);
      times[key] = claim?.ms ?? null;
      date.textContent = claim?.display?.replace('.000', '') ?? '—';
      relative.textContent = claim?.relative ?? '未提供';
      const future = times[key] > now;
      const status = times[key] === null ? 'empty' : (key === 'exp' ? !future : future) ? 'warn' : 'info';
      row.setAttribute('data-level', status);
    }
    const { nbf, iat, exp } = times;
    const start = nbf ?? iat;
    meter.hidden = start === null || exp === null || exp <= start;
    if (!meter.hidden) {
      progress.value = Math.min(100, Math.max(0, (now - start) / (exp - start) * 100));
      label.textContent = `已用 ${Math.floor(progress.value)}%`;
    }
    const expired = exp !== null && now >= exp;
    const early = nbf > now || iat > now;
    state.textContent = expired ? '已过期' : early ? '尚未生效' : exp === null ? '时间未知' : '有效期内';
    card.setAttribute('data-level', expired ? 'error' : early ? 'warn' : exp === null ? 'empty' : 'info');
  }
  return { card, update, utc, local };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const release = injectClaimStyles(doc);
  const ui = elements(doc);
  const { el, box, button, heading, icon } = ui;
  const store = preferenceStore(api, win);
  const cleanups = [];
  const downloads = new Map();
  let disposed = false;
  let prefs = deserializePrefs(null);
  let prefsChanged = false;
  let parsed, sample, comparisonSample, version = 0;
  function on(node, event, handler) {
    node.addEventListener(event, handler);
    cleanups.push(() => node.removeEventListener(event, handler));
  }

  const panel = el('section', 'jdi');
  panel.setAttribute('aria-label', 'JWT 声明检查器');
  const mask = button('mask', '隐私掩码', 'mask', 'jdi-mask');
  mask.setAttribute('role', 'switch');
  mask.append(el('span', 'jdi-switch'));
  const markdown = button('markdown', 'Markdown');
  const json = button('json', 'JSON');
  const copy = button('copy', '复制报告', 'copy');
  const download = button('export', '导出报告', 'download', 'jdi-primary');
  const formats = box('jdi-group', markdown, json);
  formats.setAttribute('role', 'group');
  formats.setAttribute('aria-label', '报告格式');
  const toolbar = box('jdi-tools', mask, formats, copy, download);
  const title = box('jdi-title', box('jdi-logo', icon('logo')), el('h2', '', 'JWT 声明检查器'));
  const notice = box('jdi-notice', icon('shield'), el('span', '', LOCAL_NOTICE));
  const feedback = el('div', 'jdi-feedback');
  feedback.setAttribute('role', 'status');
  const manual = el('textarea', 'jdi-manual');
  manual.readOnly = true;
  manual.setAttribute('aria-label', '手动复制报告');
  manual.spellcheck = false;
  manual.autocomplete = 'off';

  const kinds = ['healthy', 'expired', 'weak-alg'];
  const exampleButtons = prefix => kinds.map((kind, index) =>
    button(prefix + kind, ['正常示例', '过期示例', 'alg:none 警示'][index]));
  const examples = exampleButtons('');
  const clear = button('clear', '清空输入', 'clear', 'jdi-clear');
  const size = el('span', 'jdi-size');
  const primary = tokenEditor(ui, on);
  const { input, editor } = primary;
  const legends = ['head', 'body', 'sig'].map(cls => el('span', `jdi-legend jdi-${cls}`));
  const status = el('span', 'jdi-status');
  status.setAttribute('role', 'status');

  const comparison = el('details', 'jdi-details jdi-compare');
  const secondary = tokenEditor(ui, on, true);
  const compareExamples = exampleButtons('compare-');
  const compareClear = button('compare-clear', '清空对比', 'clear', 'jdi-clear');
  const compareStatus = el('span', 'jdi-status jdi-compare-status');
  compareStatus.setAttribute('role', 'status');
  const results = el('div', 'jdi-diff-results');
  comparison.append(el('summary', '', '对比两份声明'),
    box('jdi-bar', el('span', 'jdi-muted', '上方输入 A → 第二份输入 B'), box('jdi-tools', ...compareExamples, compareClear)),
    secondary.editor, compareStatus, results);
  const inputCard = box('jdi-card jdi-entry',
    box('jdi-bar', box('jdi-inline', heading('code', '令牌输入'), size), box('jdi-tools', ...examples, clear)),
    editor, box('jdi-bar jdi-meta', box('jdi-inline', ...legends), status), comparison);

  const parts = ['Header', 'Payload'].map((name, i) => {
    const pre = el('pre', 'jdi-json');
    const count = el('span', 'jdi-count');
    const caption = el('h4', `jdi-legend jdi-${i ? 'body' : 'head'}`, name);
    return { pre, count, section: box('jdi-part', box('jdi-inline', caption, count), pre) };
  });
  const details = el('details', 'jdi-details');
  const definitions = el('dl');
  details.append(el('summary', '', '标准声明说明'), definitions);
  const decoded = box('jdi-card jdi-decoded', heading('braces', '解码结果'), ...parts.map(p => p.section), details);
  const timeline = timelineView(ui);
  const badge = el('span', 'jdi-badge');
  const checks = el('ul', 'jdi-checks');
  const auditCard = box('jdi-card jdi-audit', box('jdi-bar', heading('pulse', '声明体检'), badge), checks);
  const layout = box('jdi-layout', decoded, box('jdi-stack', timeline.card, auditCard));
  panel.append(box('jdi-bar jdi-top', title, toolbar), notice, feedback, inputCard, manual, layout);

  function resetOutput() {
    version++;
    feedback.textContent = '';
    manual.hidden = true;
    manual.value = '';
  }

  function refreshTime(now) {
    timeline.update(parsed.payload, now, prefs.timeZone);
    const audit = auditClaims(parsed, now);
    const { title, level, counts } = audit.summary;
    badge.setAttribute('data-level', parsed.valid ? level : 'empty');
    const issues = counts.error + counts.warn;
    badge.textContent = parsed.valid ? `${title}${issues ? ` · ${issues} 项` : ''}` : '等待输入';
    const levels = { info: '信息', warn: '注意', error: '错误' };
    checks.replaceChildren(...(parsed.valid ? audit.map(item => {
      const row = el('li');
      row.setAttribute('data-level', item.level);
      row.append(el('span', 'jdi-badge', levels[item.level]), el('span', '', item.message));
      return row;
    }) : [el('li', 'jdi-muted', '输入结构有效的令牌后查看体检结果')]));
  }

  function renderComparison() {
    results.replaceChildren();
    compareExamples.forEach((btn, i) => btn.setAttribute('aria-pressed', String(comparisonSample === kinds[i])));
    const raw = secondary.input.value;
    const other = parseCompactClaims(raw);
    secondary.update(other, prefs.mask);
    const hint = prefs.mask && raw ? ' · 编辑时显示原文' : '';
    if (!parsed.valid || !other.valid) {
      compareStatus.setAttribute('data-level', !raw ? 'empty' : 'error');
      const message = !raw ? '等待第二份输入' : !other.valid ? `B：${other.error}` : '请先在上方输入结构有效的令牌';
      compareStatus.textContent = message + hint;
      return;
    }
    const { header, payload } = diffClaims(parsed, other, { maskSensitive: prefs.mask });
    const count = header.changes.length + payload.changes.length;
    compareStatus.setAttribute('data-level', 'info');
    compareStatus.textContent = (count ? `共 ${count} 处差异` : '两份声明一致') + hint;
    results.append(diffSection(ui, 'Header', header), diffSection(ui, 'Payload', payload));
  }

  function render() {
    resetOutput();
    const raw = input.value;
    parsed = parseCompactClaims(raw);
    const { valid, header, payload } = parsed;
    const now = Date.now();
    const empty = !raw.length;
    const bytes = raw.length > MAX_INPUT_BYTES ? Infinity : new TextEncoder().encode(raw).length;
    size.textContent = bytes > MAX_INPUT_BYTES ? '> 16 KB' : `${bytes} B / 16 KB`;
    mask.setAttribute('aria-checked', String(prefs.mask));
    markdown.setAttribute('aria-pressed', String(prefs.format === 'markdown'));
    json.setAttribute('aria-pressed', String(prefs.format === 'json'));
    examples.forEach((btn, i) => btn.setAttribute('aria-pressed', String(sample === kinds[i])));
    copy.disabled = download.disabled = !valid;
    status.setAttribute('data-level', empty ? 'empty' : valid ? 'info' : 'error');
    const hint = prefs.mask && !empty ? ' · 编辑时显示原文' : '';
    status.replaceChildren();
    if (valid) status.append(icon('tick'));
    status.append(el('span', '', (valid ? '结构有效' : empty ? '等待输入' : parsed.error) + hint));

    const segments = primary.update(parsed, prefs.mask);
    legends.forEach((legend, i) => {
      const name = ['Header', 'Payload', 'Signature'][i];
      legend.textContent = valid ? `${name} · ${segments[i].length}` : name;
    });
    renderComparison();
    const visible = prefs.mask ? maskClaims([header, payload]) : [header, payload];
    parts.forEach(({ pre, count }, index) => {
      renderJson(pre, visible[index], el);
      count.textContent = valid ? `${Object.keys(visible[index]).length} 项` : '';
    });
    const claims = describeStandardClaims(visible[1], now);
    details.hidden = !claims.length;
    definitions.replaceChildren(...claims.flatMap(({ key, label, description }) =>
      [el('dt', '', key), el('dd', '', `${label} · ${description}`)]));
    refreshTime(now);
  }

  function loadSample(kind) {
    sample = kind;
    primary.load(kind);
    if (!kind) {
      comparisonSample = null;
      secondary.load(null);
    }
    render();
  }
  function loadComparison(kind) {
    comparisonSample = kind;
    secondary.load(kind);
    renderComparison();
  }
  function changePrefs(change) {
    prefsChanged = true;
    Object.assign(prefs, change);
    store.save(prefs);
    render();
  }
  function notify(message, type = 'success') {
    feedback.textContent = message;
    try {
      const toast = api.toast;
      const result = typeof toast === 'function' ? toast.call(api, message, type) : toast?.[type]?.(message);
      result?.catch?.(() => {});
    } catch { /* 页面内的状态区始终可用。 */ }
  }
  function manualCopy(text) {
    manual.value = text;
    manual.hidden = false;
    manual.focus();
    manual.select();
    notify('无法自动完成操作，请手动复制已选中的报告。', 'info');
  }
  function report() {
    resetOutput();
    return exportClaimsReport(parsed, auditClaims(parsed, Date.now()), prefs.format, prefs);
  }
  async function copyReport() {
    if (!parsed.valid) return;
    const text = report();
    const current = version;
    for (const source of [() => api.clipboard, () => win?.navigator?.clipboard]) {
      if (disposed || current !== version) return;
      try {
        const target = source();
        const write = typeof target === 'function' ? target.bind(api) : target?.writeText?.bind(target);
        if (!write || await write(text) === false) continue;
        if (!disposed && current === version) notify('报告已复制');
        return;
      } catch { /* 尝试下一级剪贴板。 */ }
    }
    if (!disposed && current === version) manualCopy(text);
  }
  function revoke(url) {
    win.URL.revokeObjectURL(url);
    downloads.delete(url);
  }
  function exportReport() {
    if (!parsed.valid) return;
    const text = report();
    const isJson = prefs.format === 'json';
    const link = el('a');
    let url;
    try {
      const type = isJson ? 'application/json' : 'text/markdown';
      url = win.URL.createObjectURL(new win.Blob([text], { type: `${type};charset=utf-8` }));
      link.href = url;
      link.download = `jwt-claims.${isJson ? 'json' : 'md'}`;
      link.hidden = true;
      panel.append(link);
      link.click();
      downloads.set(url, win.setTimeout(() => revoke(url), 1000));
      notify('已生成本地报告');
    } catch {
      if (url) revoke(url);
      manualCopy(text);
    } finally {
      link.remove();
    }
  }

  kinds.forEach((kind, index) => {
    on(examples[index], 'click', () => loadSample(kind));
    on(compareExamples[index], 'click', () => loadComparison(kind));
  });
  on(clear, 'click', () => { loadSample(null); input.focus(); });
  on(input, 'input', () => { sample = null; render(); });
  on(compareClear, 'click', () => { loadComparison(null); secondary.input.focus(); });
  on(secondary.input, 'input', () => { comparisonSample = null; renderComparison(); });
  on(timeline.utc, 'click', () => changePrefs({ timeZone: 'utc' }));
  on(timeline.local, 'click', () => changePrefs({ timeZone: 'local' }));
  on(mask, 'click', () => changePrefs({ mask: !prefs.mask }));
  on(markdown, 'click', () => changePrefs({ format: 'markdown' }));
  on(json, 'click', () => changePrefs({ format: 'json' }));
  on(copy, 'click', copyReport);
  on(download, 'click', exportReport);
  const saved = store.read();
  if (saved?.then) {
    saved.then(value => {
      if (disposed || prefsChanged) return;
      prefs = deserializePrefs(value);
      render();
    });
  } else prefs = deserializePrefs(saved);
  loadSample('healthy');
  root.append(panel);
  const timer = win?.setInterval?.(() => {
    if (!disposed && parsed.valid) refreshTime(Date.now());
  }, 10_000);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of cleanups) remove();
      cleanups.length = 0;
      if (timer !== undefined) win.clearInterval(timer);
      for (const [url, timeout] of downloads) {
        win.clearTimeout(timeout);
        revoke(url);
      }
      panel.remove();
      // 宿主可能继续持有已移除的面板，复用清空逻辑移除输入及其派生视图。
      loadSample(null);
      release();
    },
  };
}
