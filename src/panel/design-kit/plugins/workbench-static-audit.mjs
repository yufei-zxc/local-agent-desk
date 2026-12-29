import {
  auditPluginRegistry, auditFrontendSnippet, auditMarkdownDoc, auditPromptIndex,
  summarizeFindings, formatAuditReportMarkdown,
} from './audit-core.mjs';
import { injectAuditStyles } from './audit-styles.mjs';

const MODES = [
  {
    id: 'registry', label: '插件注册表', icon: 'blocks', file: 'plugins.json', fileIcon: 'braces',
    audit: auditPluginRegistry,
    sample: `[
  {
    "id": "task-board",
    "name": "任务看板",
    "version": "1.2",
    "entry": "./task-board/index.mjs",
    "icon": "layout-grid",
    "slot": "drawer",
    "enabled": true,
    "order": 10,
    "permissions": ["storage:local", "clipboard:write"]
  },
  {
    "id": "task-board",
    "name": "快捷笔记",
    "version": "2.0.0",
    "entry": "../notes/index.mjs",
    "icon": "notebook",
    "slot": "drawer",
    "enabled": true,
    "order": 10,
    "permissions": ["ui:toast"]
  }
]`,
  },
  {
    id: 'frontend', label: '前端代码', icon: 'code', file: 'snippet.html', fileIcon: 'code',
    audit: auditFrontendSnippet,
    sample: `<section class="preview">
  <h2>文档预览</h2>
  <a href="javascript:openPreview()">打开预览</a>
  <button onclick="refresh()">刷新</button>
  <div id="content">
</section>

<script>
  // 优先使用 textContent 展示文本
  function refresh() {
    const box = document.querySelector('#content');
    box.insertAdjacentHTML('beforeend', content);
    document.write(status);
  }
</script>`,
  },
  {
    id: 'markdown', label: 'Markdown 文档', icon: 'file', file: 'README.md', fileIcon: 'file',
    audit: auditMarkdownDoc,
    sample: `---
title: 工作台使用指南
---

# 快速开始

阅读 [安装说明]()，然后打开工作台。

## 提示词索引

| 编号 | 名称 |
| --- | --- |
| P-01 | [整理需求](./requirements.md) |
| P-01 | [拆分任务](./tasks.md) |
|      | [编写摘要](./summary.md) |

# 插件配置

- [ ] TODO: 补充权限说明
- [x] 添加示例

\`\`\`js
const options = { enabled: true };`,
  },
];

const ICONS = {
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  blocks: 'M4 3h6v7H3V4a1 1 0 0 1 1-1Zm10 0h6a1 1 0 0 1 1 1v6h-7Zm-11 11h7v7H4a1 1 0 0 1-1-1Zm11 0h7v6a1 1 0 0 1-1 1h-6Z',
  braces: 'M9 3H7a2 2 0 0 0-2 2v4c0 2-1 3-3 3 2 0 3 1 3 3v4a2 2 0 0 0 2 2h2M15 3h2a2 2 0 0 1 2 2v4c0 2 1 3 3 3-2 0-3 1-3 3v4a2 2 0 0 1-2 2h-2',
  code: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 12h8m-8 4h6',
  shield: 'M12 2 4 5v6c0 6 4 9 8 11 4-2 8-5 8-11V5Zm-4 10 3 3 5-6',
  copy: 'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2',
  play: 'M6 4a1 1 0 0 1 1.5-.86l13 8a1 1 0 0 1 0 1.72l-13 8A1 1 0 0 1 6 20Z',
  flask: 'M9 3h6m-5 0v6L3.8 19a1.4 1.4 0 0 0 1.2 2h14a1.4 1.4 0 0 0 1.2-2L14 9V3M7 14h10',
  error: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Zm-13-3 6 6m0-6-6 6',
  warn: 'M10.4 4a1.85 1.85 0 0 1 3.2 0l8 14a1.85 1.85 0 0 1-1.6 2.8H4A1.85 1.85 0 0 1 2.4 18ZM12 9v4m0 3.4v.1',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9v.1',
  check: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM7.5 12l3 3 6-6',
  arrow: 'M6 18 18 6M7 6h11v11',
  undo: 'M4 5v6h6M4 11a8 8 0 1 1 2 7',
};

const LEVELS = { total: '全部', error: '错误', warn: '警告', info: '提示' };
let nextId = 0;

function createView(doc) {
  function el(tag, cls, ...children) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (tag === 'button') node.type = 'button';
    node.append(...children);
    return node;
  }
  function svg(tag, attributes) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }
  function icon(name) {
    const node = svg('svg', { class: 'wa-icon', viewBox: '0 0 24 24', 'aria-hidden': true });
    node.append(svg('path', {
      d: ICONS[name], stroke: 'currentColor', fill: name === 'play' ? 'currentColor' : 'none',
      'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }));
    return node;
  }

  const copy = el('button', 'wa-action wa-copy', icon('copy'), el('span', '', '复制报告'));
  copy.setAttribute('aria-label', '复制报告');
  copy.title = '复制完整 Markdown 报告';
  const shortcut = /Mac|iPhone|iPad/.test(doc.defaultView?.navigator.platform) ? '⌘ ↵' : 'Ctrl ↵';
  const run = el('button', 'wa-action wa-primary', icon('play'), '立即体检', el('kbd', '', shortcut));
  run.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
  const header = el('div', 'wa-header',
    el('div', 'wa-brand', el('div', 'wa-logo', icon('pulse')), el('h2', '', '静态体检台')),
    el('div', 'wa-actions', el('span', 'wa-privacy', icon('shield'), '仅本地分析'), copy, run));

  const prefix = `wa-${++nextId}`;
  const tabs = MODES.map(mode => {
    const tab = el('button', 'wa-tab', icon(mode.icon), mode.label);
    tab.id = `${prefix}-${mode.id}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', `${prefix}-panel`);
    return tab;
  });
  const tablist = el('div', 'wa-tabs', ...tabs);
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', '体检类型');

  const filename = el('span', 'wa-file');
  const load = el('button', 'wa-load');
  const indexCheck = el('input');
  indexCheck.type = 'checkbox';
  const indexOption = el('label', 'wa-index-option', indexCheck, '同时检查提示词索引编号');
  const numbers = el('pre');
  const mirror = el('pre');
  numbers.setAttribute('aria-hidden', 'true');
  mirror.setAttribute('aria-hidden', 'true');
  const input = el('textarea');
  input.spellcheck = false;
  input.autocapitalize = 'off';
  input.autocomplete = 'off';
  input.wrap = 'off';
  const editor = el('div', 'wa-editor', el('div', 'wa-gutter', numbers), el('div', 'wa-source', mirror, input));
  const status = el('span', 'wa-status');
  const cursor = el('span');
  const length = el('span');
  const left = el('div', 'wa-card wa-input', el('div', 'wa-filebar', filename, indexOption, load), editor,
    el('div', 'wa-footer', status, el('span', 'wa-position', cursor, length)));

  const ring = svg('svg', { viewBox: '0 0 80 80', 'aria-hidden': true });
  const circle = { cx: 40, cy: 40, r: 36, 'stroke-width': 6, fill: 'none' };
  const arc = svg('circle', { ...circle, stroke: 'var(--level)', 'stroke-linecap': 'round', pathLength: 100, transform: 'rotate(-90 40 40)' });
  ring.append(svg('circle', { ...circle, stroke: 'var(--wa-line)' }), arc);
  const value = el('strong');
  const badge = el('span', 'wa-badge');
  const summary = el('p', 'wa-summary');
  const score = el('div', 'wa-score', el('div', 'wa-gauge', ring, value),
    el('div', '', el('div', 'wa-score-heading', el('h3', '', '健康评分'), badge), summary));
  score.setAttribute('aria-live', 'polite');
  const chips = Object.entries(LEVELS).map(([level, label]) => {
    const chip = el('button', 'wa-chip', label, el('span'));
    if (level !== 'total') chip.dataset.level = level;
    return { level, chip };
  });
  const filters = el('div', 'wa-filters', ...chips.map(item => item.chip));
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', '按级别筛选');
  const list = el('div', 'wa-list');
  const right = el('section', 'wa-card wa-results', score, filters, list);
  right.setAttribute('aria-label', '体检结果');
  const panel = el('div', 'wa-panels', left, right);
  panel.id = `${prefix}-panel`;
  panel.setAttribute('role', 'tabpanel');
  const notice = el('div', 'wa-notice');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  const app = el('section', 'wsa', el('div', 'wa-frame', header, tablist, panel), notice);
  return { app, el, icon, tabs, panel, copy, run, filename, indexCheck, indexOption, load, numbers, mirror, input, editor,
    status, cursor, length, score, value, arc, badge, summary, chips, filters, list, notice };
}

// 着色层只包含文本和 span；实际编辑、选区与输入法始终由原生 textarea 处理。
function highlight(view, text) {
  const tokens = /(\/\/[^\n]*|<!--.*?-->)|("(?:\\.|[^"\\\n])*")(?=\s*:)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d+(?:\.\d+)?\b)|(\b(?:true|false|null|const|let|function|return|new)\b)|(<\/?[a-zA-Z][\w-]*|^#{1,6} .*)/gm;
  const classes = ['comment', 'key', 'string', 'number', 'literal', 'key'];
  const nodes = [];
  let last = 0;
  if (text.length < 100_000) {
    for (const match of text.matchAll(tokens)) {
      const kind = classes[match.slice(1).findIndex(Boolean)];
      nodes.push(text.slice(last, match.index), view.el('span', `wa-${kind}`, match[0]));
      last = match.index + match[0].length;
    }
  }
  nodes.push(text.slice(last));
  view.mirror.replaceChildren(...nodes);
}

async function accessDraft(api, win, key, text) {
  for (const provider of [() => api.storage, () => win.localStorage]) {
    try {
      const store = provider();
      const get = store?.getItem ?? store?.get;
      const set = store?.setItem ?? store?.set;
      if (!get || !set) continue;
      if (text === undefined) return await get.call(store, key);
      if (await set.call(store, key, text) !== false) return true;
    } catch { /* 宿主存储或浏览器存储不可用，尝试下一层。 */ }
  }
  return false;
}

async function copyText(api, win, text) {
  for (const provider of [() => api.clipboard, () => win.navigator?.clipboard]) {
    try {
      const clipboard = provider();
      const write = typeof clipboard === 'function' ? clipboard : clipboard?.writeText ?? clipboard?.copy;
      if (write && await write.call(clipboard, text) !== false) return true;
    } catch { /* 继续尝试浏览器剪贴板。 */ }
  }
  return false;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const view = createView(doc);
  const releaseStyles = injectAuditStyles(doc);
  const { input, el, icon } = view;

  function inspect(mode, text) {
    if (mode.id === 'markdown' && view.indexCheck.checked) {
      return auditPromptIndex(text, { includeDocument: true });
    }
    return mode.audit(text);
  }

  const drafts = MODES.map(mode => ({ ...mode, key: `workbench-static-audit:${mode.id}`, text: mode.sample,
    status: '内置示例', filter: 'total', findings: inspect(mode, mode.sample) }));
  let active = drafts[0];
  let disposed = false;
  let noticeTimer;
  const cleanup = [];
  root.append(view.app);

  function listen(node, event, handler) {
    node.addEventListener(event, handler);
    cleanup.push(() => node.removeEventListener(event, handler));
  }

  function notify(message, type = 'success') {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return api.toast(message, type);
      if (api.toast?.[type]) return api.toast[type](message);
      if (api.toast?.show) return api.toast.show(message, type);
    } catch { /* 使用插件内提示。 */ }
    clearTimeout(noticeTimer);
    view.notice.textContent = message;
    view.notice.hidden = false;
    noticeTimer = setTimeout(() => { view.notice.hidden = true; }, 2400);
  }

  function showStatus() {
    view.status.replaceChildren(icon(active.status === '内置示例' ? 'flask' : 'file'), active.status);
    view.load.replaceChildren(...(active.backup ? [icon('undo'), '恢复草稿'] : [icon('flask'), '载入示例']));
  }

  function save(draft) {
    clearTimeout(draft.timer);
    draft.timer = undefined;
    const text = draft.text;
    // 同一标签页的异步写入串行提交，避免先发出的请求最后覆盖新草稿。
    const write = async () => {
      const saved = await accessDraft(api, win, draft.key, text);
      if (disposed || draft.text !== text) return;
      draft.status = saved ? '草稿已保存' : '仅本次会话';
      if (draft === active) showStatus();
    };
    const pending = draft.writes ? draft.writes.then(write) : write();
    draft.writes = pending;
    pending.finally(() => { if (pending === draft.writes) draft.writes = null; });
  }

  function showPosition() {
    const before = input.value.slice(0, input.selectionStart);
    const line = before.split('\n').length;
    view.cursor.textContent = `行 ${line}，列 ${before.length - before.lastIndexOf('\n')}`;
  }

  function syncScroll() {
    view.mirror.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
    view.numbers.style.transform = `translateY(${-input.scrollTop}px)`;
  }

  function showNumbers() {
    const count = active.text.split('\n').length;
    const levels = new Map();
    for (const { line, severity } of active.findings ?? []) {
      if (!levels.has(line) || severity === 'error' || levels.get(line) === 'info') levels.set(line, severity);
    }
    view.length.textContent = `${count} 行`;
    view.editor.style.setProperty('--wa-gutter', count >= 1000 ? `${String(count).length + 4}ch` : '');
    // 普通行合并为文本节点，只有带诊断标记的行需要单独的元素。
    const lines = doc.createDocumentFragment();
    let plain = '';
    for (let n = 1; n <= count; n++) {
      if (levels.has(n)) {
        const line = el('span', '', String(n));
        line.dataset.level = levels.get(n);
        lines.append(plain, line);
        plain = '';
      } else {
        plain += n;
      }
      if (n !== count) plain += '\n';
    }
    lines.append(plain);
    view.numbers.replaceChildren(lines);
  }

  function renderResults() {
    const { findings, filter } = active;
    const stats = summarizeFindings(findings ?? []);
    const { score, total } = stats;
    const level = !findings ? 'pending' : score < 50 ? 'error' : stats.error || score < 90 ? 'warn' : 'good';
    view.score.dataset.level = level;
    view.value.textContent = findings ? String(score) : '—';
    view.arc.setAttribute('stroke-dasharray', `${findings ? score : 0} 100`);
    view.badge.textContent = { pending: '待体检', error: '需修复', warn: '需改进', good: '良好' }[level];
    view.summary.textContent = findings ? `本次体检共发现 ${total} 个问题` : '内容已修改，请重新体检';
    view.filters.hidden = !findings;
    for (const { level, chip } of view.chips) {
      chip.setAttribute('aria-pressed', String(filter === level));
      chip.lastChild.textContent = String(stats[level]);
    }
    const list = doc.createDocumentFragment();
    for (const item of findings ?? []) {
      if (filter !== 'total' && item.severity !== filter) continue;
      const row = el('button', 'wa-item', icon(item.severity), el('span', '', item.message),
        el('span', 'wa-location', `L${item.line}`, icon('arrow')), el('span', 'wa-detail', item.detail));
      row.dataset.level = item.severity;
      row.dataset.line = item.line;
      row.title = `${LEVELS[item.severity]} · 定位到第 ${item.line} 行`;
      row.setAttribute('aria-label', `${row.title}：${item.message}。${item.detail}`);
      list.append(row);
    }
    if (!list.childElementCount) {
      const prompt = !findings ? '点击「立即体检」查看结果' : total ? '此级别暂无问题' : '体检通过，未发现问题';
      const empty = el('div', 'wa-empty', icon(!findings ? 'pulse' : 'check'), prompt);
      if (findings && !total) empty.dataset.level = 'good';
      list.append(empty);
    }
    view.list.replaceChildren(list);
    view.list.scrollTop = 0;
  }

  function display(draft) {
    active = draft;
    view.tabs.forEach((tab, index) => {
      const selected = drafts[index] === active;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(selected));
      if (selected) view.panel.setAttribute('aria-labelledby', tab.id);
    });
    view.filename.replaceChildren(icon(draft.fileIcon), draft.file);
    view.indexOption.hidden = draft.id !== 'markdown';
    input.setAttribute('aria-label', `${draft.label}内容`);
    input.value = draft.text;
    input.setSelectionRange(0, 0);
    input.scrollTop = input.scrollLeft = 0;
    highlight(view, draft.text);
    showNumbers();
    showPosition();
    showStatus();
    syncScroll();
    renderResults();
  }

  function audit() {
    active.findings = inspect(active, active.text);
    active.filter = 'total';
    showNumbers();
    renderResults();
  }

  function run() {
    audit();
    notify(`体检完成，共发现 ${active.findings.length} 个问题`);
  }

  view.tabs.forEach((tab, index) => {
    listen(tab, 'click', () => { if (drafts[index] !== active) display(drafts[index]); });
    listen(tab, 'keydown', event => {
      const n = drafts.length;
      const next = { ArrowLeft: (index + n - 1) % n, ArrowRight: (index + 1) % n, Home: 0, End: n - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      view.tabs[next].focus();
      display(drafts[next]);
    });
  });
  listen(input, 'scroll', syncScroll);
  for (const event of ['selectionchange', 'click', 'keyup', 'select']) listen(input, event, showPosition);
  listen(input, 'input', () => {
    const draft = active;
    draft.touched = true;
    draft.backup = null;
    draft.text = input.value;
    draft.status = '正在保存';
    clearTimeout(draft.timer);
    draft.timer = setTimeout(() => save(draft), 300);
    if (draft.findings) {
      draft.findings = null;
      renderResults();
    }
    highlight(view, draft.text);
    showNumbers();
    showPosition();
    showStatus();
    syncScroll();
  });
  listen(view.load, 'click', () => {
    active.touched = true;
    const restoring = Boolean(active.backup);
    if (restoring) {
      Object.assign(active, active.backup);
      active.backup = null;
    } else {
      if (active.text !== active.sample) {
        if (active.timer) save(active);
        active.backup = { text: active.text, status: '当前草稿' };
      }
      active.text = active.sample;
      active.status = '内置示例';
    }
    active.findings = inspect(active, active.text);
    active.filter = 'total';
    display(active);
    notify(restoring ? '已恢复草稿' : '已载入示例');
  });
  listen(view.run, 'click', run);
  listen(view.indexCheck, 'change', audit);
  listen(view.app, 'keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      run();
    }
  });
  listen(view.copy, 'click', async () => {
    if (!active.findings) audit();
    const report = formatAuditReportMarkdown(active.label, active.findings);
    const ok = await copyText(api, win, report);
    if (ok) notify('Markdown 报告已复制');
    else notify('复制失败，请检查剪贴板权限', 'error');
  });
  for (const { level, chip } of view.chips) {
    listen(chip, 'click', () => { active.filter = level; renderResults(); });
  }
  listen(view.list, 'click', event => {
    const row = event.target.closest('[data-line]');
    if (!row) return;
    const index = Number(row.dataset.line) - 1;
    const lines = input.value.split('\n');
    const start = lines.slice(0, index).join('\n').length + (index ? 1 : 0);
    input.focus({ preventScroll: true });
    input.setSelectionRange(start, start + lines[index].length);
    const lineHeight = parseFloat(win.getComputedStyle(input).lineHeight);
    input.scrollTop = Math.max(0, (index + 1) * lineHeight - input.clientHeight / 2);
    input.scrollLeft = 0;
    input.scrollIntoView({ block: 'nearest' });
    syncScroll();
    showPosition();
  });

  display(active);
  for (const draft of drafts) {
    accessDraft(api, win, draft.key).then(text => {
      if (disposed || draft.touched || typeof text !== 'string') return;
      draft.text = text.replace(/\r\n?/g, '\n');
      draft.status = '草稿已保存';
      draft.findings = inspect(draft, draft.text);
      if (draft === active) display(active);
    });
  }
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const draft of drafts) if (draft.timer) save(draft);
      clearTimeout(noticeTimer);
      for (const remove of cleanup) remove();
      view.app.remove();
      releaseStyles();
    },
  };
}
