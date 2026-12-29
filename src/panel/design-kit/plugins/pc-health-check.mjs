import {
  appendHistory, createSampleSnapshot, diskLevel, evaluateHealth, formatMarkdownReport, normalizeSnapshot,
  parseSyncLogLine, worstLevel,
} from './health-core.mjs';
import { injectHealthStyles } from './health-styles.mjs';

const mounted = new WeakMap();
const historyKey = 'pc-health-check:history:v1';
const labels = { ok: '正常', warn: '提醒', critical: '告警' };
let editorId = 0;

function historyStore(api, view) {
  const storage = api?.storage;
  if (typeof storage?.read === 'function' && typeof storage.write === 'function') return storage;
  return {
    read: fallback => JSON.parse(view.localStorage.getItem(historyKey) ?? 'null') ?? fallback,
    write: value => view.localStorage.setItem(historyKey, JSON.stringify(value)),
  };
}

function isSnapshot(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const sections = ['ppvpn', 'cpu', 'disks', 'sharedMemory', 'roomPoke'].filter(key => Object.hasOwn(data, key));
  return sections.length > 0 && sections.every(key => key === 'disks' ? Array.isArray(data[key])
    : data[key] !== null && typeof data[key] === 'object' && !Array.isArray(data[key]));
}

function timestamp(iso) {
  return new Date(iso).toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
}

export function mount(root, api = {}) {
  mounted.get(root)?.dispose();
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const releaseStyles = injectHealthStyles(doc);
  const listeners = [];
  let disposed = false;
  let pendingPull;
  let snapshot;
  let evaluation;
  let history = [];
  let sessionOnly = false;

  function el(tag, className, content) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function listen(node, type, handler) {
    node.addEventListener(type, handler);
    listeners.push(() => node.removeEventListener(type, handler));
  }
  function button(label, onClick, variant = '') {
    const node = el('button', `phc-btn ${variant}`, label);
    node.type = 'button';
    listen(node, 'click', onClick);
    return node;
  }
  function badge(level, label = labels[level]) {
    return el('span', `phc-badge phc-${level}`, label);
  }
  function meter(percent, level = 'ok') {
    const bar = el('div', `phc-meter phc-${level}`);
    bar.setAttribute('aria-hidden', 'true');
    const fill = el('span');
    fill.style.width = `${Math.min(100, percent)}%`;
    bar.append(fill);
    return bar;
  }
  function heading(name, note) {
    const row = el('div', 'phc-row phc-heading');
    row.append(el('h2', '', name), el('span', 'phc-note', note));
    return row;
  }

  const widget = el('section', 'phc');
  widget.setAttribute('aria-label', '每日电脑与记忆体检');
  const body = el('div', 'phc-body');
  const header = el('header', 'phc-row phc-head');
  const mark = el('span', 'phc-mark');
  mark.setAttribute('aria-hidden', 'true');
  const source = el('span', 'phc-source');
  header.append(mark, el('h1', '', '每日电脑与记忆体检'), source);

  const overview = el('div', 'phc-overview');
  const score = el('div', 'phc-score');
  const summary = el('div', 'phc-summary');
  const actions = el('div', 'phc-actions');
  const copy = button('复制 Markdown 报告', copyReport, 'phc-copy');
  const save = button('保存到本地历史', saveHistory, 'phc-save');
  actions.append(copy, save);
  overview.append(score, summary, actions);

  const tools = el('div', 'phc-tools');
  const toggle = button('导入/编辑快照 JSON', () => setExpanded(editor.hidden), 'phc-toggle');
  const sample = button('载入示例', () => {
    showSnapshot(createSampleSnapshot(), '示例快照');
    notify('已载入示例快照。');
  });
  const pull = button('尝试拉取本地快照', pullSnapshot);
  tools.append(toggle, sample, pull);
  const editor = el('div', 'phc-editor');
  editor.id = `phc-json-${++editorId}`;
  toggle.setAttribute('aria-controls', editor.id);
  const input = el('textarea', 'phc-input');
  input.setAttribute('aria-label', '快照 JSON');
  input.spellcheck = false;
  input.rows = 12;
  const editorFooter = el('div', 'phc-row');
  editorFooter.append(el('span', 'phc-note', '应用后重新评分，历史需单独保存。'),
    button('应用快照', applyJson, 'phc-apply'));

  const logLabel = el('label', 'phc-log-label', '粘贴 SyncAntigravityMemory 日志行');
  const logInput = el('input', 'phc-input');
  logInput.id = `${editor.id}-log`;
  logLabel.htmlFor = logInput.id;
  logInput.type = 'text';
  logInput.value = '';
  logInput.autocomplete = 'off';
  logInput.spellcheck = false;
  logInput.placeholder = '[2026-12-29 09:30:45] SyncAntigravityMemory ok=True robocopyExit=1 hotLines=43';
  const logRow = el('div', 'phc-row phc-log-row');
  logRow.append(logInput, button('解析并合入共享记忆', mergeLog, 'phc-apply'));
  for (const field of [input, logInput]) {
    listen(field, 'input', () => {
      cancelPull();
      field.removeAttribute('aria-invalid');
      feedback.hidden = true;
    });
  }
  editor.append(input, editorFooter, logLabel, logRow);
  setExpanded(false);

  const feedback = el('div', 'phc-feedback');
  feedback.setAttribute('role', 'status');
  feedback.hidden = true;
  const manual = el('textarea', 'phc-input');
  manual.setAttribute('aria-label', '手动复制 Markdown 报告');
  manual.rows = 6;
  manual.readOnly = true;
  manual.hidden = true;
  const grid = el('div', 'phc-grid');
  const list = el('ol', 'phc-list');
  body.append(header, overview, tools, editor, feedback, manual,
    heading('分项检查', '每项提醒 −10 分 · 告警 −25 分'), grid,
    heading('历史摘要', '最近 14 天 · 同日覆盖'), list);
  widget.append(body);
  root.append(widget);

  function renderCard(check, index, sync) {
    const { key, label, level, value, detail } = check;
    const status = sync ? worstLevel([check, sync]) : level;
    const card = el('article', `phc-card phc-card-${key}`);
    const head = el('div', 'phc-row');
    head.append(el('span', 'phc-index', String(index + 1).padStart(2, '0')),
      el('h3', '', label), badge(status, key === 'roomPoke' ? '信息' : labels[status]));
    card.append(head, el('div', 'phc-value', value));

    if (key === 'disks') {
      for (const disk of snapshot.disks) {
        const row = el('div', 'phc-row phc-stat');
        row.append(el('span', '', disk.drive), meter(disk.freePct, diskLevel(disk.freePct)),
          el('span', '', `${disk.freeGb} / ${disk.totalGb} GB`));
        card.append(row);
      }
      if (!snapshot.disks.length) card.append(el('p', 'phc-note', detail));
    } else if (key === 'cpu' && snapshot.cpu.topProcesses.length) {
      for (const item of snapshot.cpu.topProcesses) {
        const row = el('div', 'phc-row phc-stat');
        const name = el('span', '', item.name);
        if (item.memMb !== undefined) name.title = `内存 ${item.memMb} MB`;
        row.append(name, el('span', '', `${item.cpuSeconds} s`));
        card.append(row);
      }
    } else {
      if (key === 'sharedMemory') {
        const { hotLines, maxLines } = snapshot.sharedMemory;
        card.append(meter(100 * hotLines / maxLines, level));
      } else if (key === 'roomPoke') {
        const { count, dailyCap, date } = snapshot.roomPoke;
        card.append(meter(dailyCap ? 100 * count / dailyCap : 0));
        if (date) card.append(el('span', 'phc-note', date));
      }
      card.append(el('p', 'phc-note', detail));
    }
    if (sync) {
      const row = el('div', 'phc-row phc-sync');
      row.append(badge(sync.level, sync.value), el('span', 'phc-note', sync.detail));
      if (snapshot.sharedMemory.lastSyncAt) row.title = timestamp(snapshot.sharedMemory.lastSyncAt);
      card.append(row);
    }
    const hint = {
      ppvpn: '24 小时内 1–2 次提醒，3 次起告警',
      cpu: '单进程累计超过 3600 秒提醒',
      disks: '可用空间低于 20% 提醒，低于 10% 告警',
    }[key];
    if (hint) card.append(el('p', 'phc-hint', hint));
    return card;
  }

  function showSnapshot(data, name) {
    cancelPull();
    snapshot = normalizeSnapshot(data);
    evaluation = evaluateHealth(snapshot);
    const { score: value, status, checks } = evaluation;
    source.textContent = name;
    score.className = `phc-score phc-${status}`;
    score.style.setProperty('--phc-score', `${value}%`);
    score.replaceChildren(el('strong', '', value), el('span', '', '/ 100'));
    score.setAttribute('aria-label', `综合评分 ${value} 分，满分 100 分`);
    const line = el('div', 'phc-row phc-result');
    const counts = level => checks.filter(check => check.level === level).length;
    line.append(badge(status, { ok: '状态良好', warn: '需要关注', critical: '存在告警' }[status]),
      el('span', '', `${counts('warn')} 项提醒 · ${counts('critical')} 项告警`));
    const time = el('time', '', `体检时间 ${timestamp(snapshot.capturedAt)}`);
    time.dateTime = snapshot.capturedAt;
    summary.replaceChildren(line, time);
    const sync = checks.find(check => check.key === 'sync');
    grid.replaceChildren(...checks.filter(check => check !== sync).map((check, i) =>
      renderCard(check, i, check.key === 'sharedMemory' ? sync : null)));
    input.value = JSON.stringify(snapshot, null, 2);
    input.removeAttribute('aria-invalid');
    manual.hidden = true;
    manual.value = '';
  }

  function setExpanded(expanded) {
    toggle.setAttribute('aria-expanded', String(expanded));
    editor.hidden = !expanded;
  }

  async function notify(message) {
    if (disposed) return;
    feedback.textContent = message;
    feedback.hidden = false;
    try { await api?.toast?.(message); } catch { /* The inline status remains available. */ }
  }

  function applyJson() {
    let data;
    try { data = JSON.parse(input.value); } catch {
      input.setAttribute('aria-invalid', 'true');
      notify('JSON 格式有误，请检查引号、逗号和括号。');
      return;
    }
    if (!isSnapshot(data)) {
      input.setAttribute('aria-invalid', 'true');
      notify('快照结构不符，请参照示例提供至少一个检查分区。');
      return;
    }
    showSnapshot(data, '导入快照');
    const hasLog = Boolean(logInput.value.trim());
    setExpanded(hasLog);
    (hasLog ? logInput : toggle).focus();
    notify('已应用快照并重新评分。');
  }

  function mergeLog() {
    const sync = parseSyncLogLine(logInput.value);
    if (!sync) {
      logInput.setAttribute('aria-invalid', 'true');
      notify('日志行无效。请粘贴一条含时间、SyncAntigravityMemory、ok、robocopyExit 和 hotLines 的完整记录。');
      return;
    }
    if (input.value !== JSON.stringify(snapshot, null, 2)) {
      notify('JSON 有尚未应用的修改，请先应用快照再合入日志。');
      return;
    }
    // A new sync record replaces the previous error, even when the new line has none.
    const sharedMemory = { maxLines: snapshot.sharedMemory.maxLines, ...sync };
    showSnapshot({ ...snapshot, sharedMemory }, source.textContent);
    logInput.value = '';
    logInput.removeAttribute('aria-invalid');
    notify('已合入共享记忆并重新评分。');
  }

  async function copyReport() {
    const current = snapshot;
    const report = formatMarkdownReport(current, evaluation);
    try {
      const clipboard = api?.clipboard?.writeText ? api.clipboard : view.navigator.clipboard;
      await clipboard.writeText(report);
      if (disposed || current !== snapshot) return;
      manual.hidden = true;
      notify('Markdown 报告已复制。');
    } catch {
      if (disposed || current !== snapshot) return;
      manual.value = report;
      manual.hidden = false;
      manual.focus();
      manual.select();
      notify('剪贴板不可用，已选中下方报告，请手动复制。');
    }
  }

  function cancelPull() {
    if (!pendingPull) return;
    clearTimeout(pendingPull.timer);
    pendingPull.controller.abort();
    pendingPull = undefined;
    pull.disabled = false;
    pull.textContent = '尝试拉取本地快照';
  }

  async function pullSnapshot() {
    if (pendingPull) return;
    if (typeof AbortController === 'undefined' || typeof view?.fetch !== 'function') {
      notify('当前环境不支持拉取本地快照，请手动导入 JSON。');
      return;
    }
    const request = { controller: new AbortController() };
    pendingPull = request;
    pull.disabled = true;
    pull.textContent = '正在拉取…';
    request.timer = setTimeout(() => request.controller.abort(), 10000);
    try {
      const response = await view.fetch('/api/health-snapshot', {
        signal: request.controller.signal, mode: 'same-origin', cache: 'no-store',
      });
      if (!response.ok) throw new Error('http');
      const data = await response.json();
      if (disposed || pendingPull !== request) return;
      if (!isSnapshot(data)) {
        notify('本地接口返回的内容不是有效快照，请检查接口或手动导入。');
        return;
      }
      showSnapshot(data, '本地快照');
      notify('已载入本地快照。');
    } catch {
      if (pendingPull === request) notify('暂时无法获取本地快照。可手动导入 JSON，或载入示例。');
    } finally {
      if (pendingPull === request) cancelPull();
    }
  }

  function renderHistory() {
    list.replaceChildren();
    if (!history.length) {
      list.append(el('li', 'phc-empty', '尚无历史记录。保存体检后，这里将显示每天的分数和状态。'));
    }
    for (const entry of history) {
      const item = el('li', 'phc-row');
      const date = el('time', '', entry.date);
      date.dateTime = entry.date;
      if (entry.capturedAt) date.title = timestamp(entry.capturedAt);
      item.append(date, meter(entry.score, entry.status), el('strong', '', `${entry.score} 分`), badge(entry.status));
      list.append(item);
    }
  }

  const store = historyStore(api, view);
  async function loadHistory() {
    try {
      const stored = await store.read([]);
      if (disposed) return;
      history = appendHistory(stored);
    } catch {
      sessionOnly = true;
      notify('本地历史不可用，记录将仅在本次打开期间保留。');
    }
    if (!disposed) renderHistory();
  }

  async function saveHistory() {
    const entry = { capturedAt: snapshot.capturedAt, score: evaluation.score, status: evaluation.status };
    save.disabled = true;
    await ready;
    if (disposed) return;
    history = appendHistory(history, entry);
    renderHistory();
    try {
      if (!sessionOnly) await store.write(history);
      notify(sessionOnly ? '记录仅在本次打开期间保留。' : '已保存当日体检摘要。');
    } catch {
      notify('本地保存失败，记录暂时保留在本次会话中。');
    } finally {
      if (!disposed) save.disabled = false;
    }
  }

  showSnapshot(createSampleSnapshot(), '示例快照');
  const ready = loadHistory();
  const instance = {
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelPull();
      for (const remove of listeners) remove();
      listeners.length = 0;
      widget.remove();
      releaseStyles();
      mounted.delete(root);
    },
  };
  mounted.set(root, instance);
  return instance;
}
