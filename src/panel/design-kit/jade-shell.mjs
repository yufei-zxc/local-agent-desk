import { loadRegistry, togglePlugin, reorderPlugins, resetPluginOrder } from './src/plugin-registry.mjs';

const STATE_KEY = 'jade-workbench-registry-v1';
const TREE_KEY = 'jade-workbench-tree-v1';
const DATA_PREFIX = 'jade-workbench-plugin-data-v1:';

const CATEGORY_ORDER = Object.freeze(['常用效率', '会话与门禁', '记忆与导出', '休闲小工具', '其他']);
const PLUGIN_CATEGORIES = Object.freeze({
  'prompt-note': '常用效率',
  'quota-calculator': '常用效率',
  'status-checklist': '常用效率',
  'prompt-diff': '常用效率',
  'slash-commands': '常用效率',
  'gate-preflight-mini': '会话与门禁',
  'session-ruler': '会话与门禁',
  'agent-router-advisor': '会话与门禁',
  'workbench-static-audit': '会话与门禁',
  'daily-brief': '记忆与导出',
  'context-slimmer': '记忆与导出',
  'handoff-card-builder': '记忆与导出',
  'room-transcript-export': '记忆与导出',
  'pc-health-check': '常用效率',
  'pomodoro-focus': '常用效率',
  'color-palette-studio': '常用效率',
  'prompt-regex-lab': '常用效率',
  'json-inspector': '常用效率',
  'timestamp-cron-kit': '常用效率',
  'markdown-table-craft': '常用效率',
  'quick-diff-viewer': '常用效率',
  'base64-url-codec': '常用效率',
  'unit-formula-calc': '常用效率',
  'svg-icon-previewer': '常用效率',
  'word-counter-readability': '常用效率',
  'css-gradient-glass': '常用效率',
  'http-status-cheatsheet': '常用效率',
  'uuid-ulid-id-lab': '常用效率',
  'keyboard-shortcut-deck': '常用效率',
  'git-command-builder': '常用效率',
  'semver-changelog-kit': '常用效率',
  'sql-formatter-lite': '常用效率',
  'csv-json-workbench': '常用效率',
  'kanban-mini-board': '常用效率',
  'regex-cheat-builder': '常用效率',
  'color-scheme-exporter': '常用效率',
  'matrix-calc-lite': '常用效率',
  'ip-cidr-subnet-calc': '常用效率',
  'md-flashcard-srs': '常用效率',
  'flexbox-grid-playground': '常用效率',
  'log-viewer-filter': '常用效率',
  'svg-wave-divider': '常用效率',
  'jwt-decode-inspector': '常用效率',
  'env-dotenv-auditor': '常用效率',
  'curl-fetch-converter': '常用效率',
  'font-scale-type-lab': '常用效率',
  'svg-bezier-easing': '常用效率',
  'svg-sparkline-chart': '常用效率',
  'svg-qr-matrix-lab': '常用效率',
  'mini-2048': '休闲小工具',
  'typing-zen': '休闲小工具',
  'mini-minesweeper': '休闲小工具',
  'breath-focus-timer': '休闲小工具',
  'sudoku-lite': '休闲小工具',
  'mini-snake': '休闲小工具',
  'mini-sokoban': '休闲小工具',
  'pixel-art-pad': '休闲小工具',
  'reaction-beat-pad': '休闲小工具',
  'mini-memory-match': '休闲小工具',
  'mini-wordle-zh': '休闲小工具',
  'music-chord-trainer': '休闲小工具',
  'mini-tetris-calm': '休闲小工具',
  'focus-ambient-sound': '休闲小工具',
  'mini-lights-out': '休闲小工具',
  'mini-gomoku-zen': '休闲小工具',
  'mini-nonogram-jade': '休闲小工具',
  'mini-klotski-jade': '休闲小工具',
  'mini-reversi-jade': '休闲小工具',
  'mini-maze-jade': '休闲小工具',
});

const ICON_PATHS = Object.freeze({
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15.2 15.2 21 21',
  clear: 'M6 6l12 12M6 18 18 6',
  arrow: 'm9 5 7 7-7 7',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7l1-8Z',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z M9 11.5l2 2 4-4',
  memory: 'M20 6c0 4-16 4-16 0s16-4 16 0Zm0 0v12c0 4-16 4-16 0V6m0 6c0 4 16 4 16 0',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  note: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h6M9 16h6',
  calculator: 'M6 3h12v18H6zM9 7h6M9 12h1m4 0h1M9 16h1m4 0h1',
  checklist: 'M9 6h11M9 12h11M9 18h11M4 6l1.5 1.5L7.5 5M4 12l1.5 1.5L7.5 11M4 18l1.5 1.5L7.5 17',
  diff: 'M8 7h8M8 12h5M8 17h8M4 4h16v16H4z',
});

function createSafeStorage(key) {
  let storage = null;
  let memory = null;
  try {
    storage = globalThis.localStorage ?? null;
  } catch {
    storage = null;
  }
  return {
    read(fallback = null) {
      if (storage) {
        try {
          const raw = storage.getItem(key);
          memory = raw == null ? fallback : JSON.parse(raw);
          return memory;
        } catch {
          storage = null;
        }
      }
      return memory ?? fallback;
    },
    write(value) {
      memory = value;
      if (!storage) return false;
      try {
        storage.setItem(key, JSON.stringify(value));
        return true;
      } catch {
        storage = null;
        return false;
      }
    },
  };
}

function readJson(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function categoryOf(plugin) {
  if (plugin && typeof plugin.category === 'string' && plugin.category.trim()) {
    return plugin.category.trim();
  }
  if (plugin && typeof plugin.id === 'string' && Object.hasOwn(PLUGIN_CATEGORIES, plugin.id)) {
    return PLUGIN_CATEGORIES[plugin.id];
  }
  return '其他';
}

function literalPattern(query, flags = 'iu') {
  return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
}

function groupByCategory(items) {
  const buckets = new Map();
  const seen = new Set();
  for (const plugin of items) {
    if (!plugin || typeof plugin !== 'object' || typeof plugin.id !== 'string' || !plugin.id.trim()) continue;
    if (seen.has(plugin.id)) continue;
    seen.add(plugin.id);
    const cat = categoryOf(plugin);
    if (!buckets.has(cat)) buckets.set(cat, []);
    buckets.get(cat).push(plugin);
  }
  const names = new Set([...CATEGORY_ORDER, ...buckets.keys()]);
  names.delete('其他');
  names.add('其他');
  const groups = [];
  for (const name of names) {
    const list = buckets.get(name);
    if (!list || !list.length) continue;
    list.sort((a, b) => (Number.isFinite(a.order) ? a.order : Infinity) - (Number.isFinite(b.order) ? b.order : Infinity));
    groups.push({
      name,
      plugins: list,
      enabledCount: list.filter(p => p.enabled).length,
    });
  }
  return groups;
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeIcon(name, className = 'jade-tree-icon') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICON_PATHS[name] || ICON_PATHS.grid);
  svg.append(path);
  return svg;
}

function highlightText(node, text, query) {
  const str = String(text ?? '');
  if (!query) {
    node.textContent = str;
    return;
  }
  node.replaceChildren();
  let start = 0;
  for (const match of str.matchAll(literalPattern(query, 'giu'))) {
    const index = match.index ?? 0;
    if (index > start) node.append(str.slice(start, index));
    node.append(makeEl('mark', 'jade-tree-mark', match[0]));
    start = index + match[0].length;
  }
  if (start < str.length) node.append(str.slice(start));
}

function syncChildren(parent, nodes) {
  const keep = new Set(nodes);
  for (const child of Array.from(parent.children)) {
    if (!keep.has(child)) child.remove();
  }
  nodes.forEach((node, i) => {
    if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] ?? null);
  });
}

function showToast(host, text) {
  let toast = host.querySelector('.jade-toast');
  if (!toast) {
    toast = makeEl('div', 'jade-toast');
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    host.append(toast);
  }
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toast.hidden = true; }, 2000);
}

async function safeCopy(host, text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(host, '已复制到剪贴板');
    return true;
  } catch {
    showToast(host, '复制受限，请手动选择文本复制');
    return false;
  }
}

function makePluginApi(plugin, host) {
  const key = DATA_PREFIX + plugin.id;
  return {
    storage: {
      read(fallback) {
        return readJson(key, fallback);
      },
      write(value) {
        return writeJson(key, value);
      },
    },
    async copy(text) {
      return safeCopy(host, text);
    },
    toast(msg) {
      showToast(host, msg);
    },
  };
}

async function initJadeShell() {
  const triggers = [...document.querySelectorAll('[data-jade-plugins]')];
  if (!triggers.length || document.querySelector('[data-jade-drawer]')) return;

  let baseRegistry = [];
  try {
    const res = await fetch('/design-kit/registry/plugins.example.json', { cache: 'no-store' });
    baseRegistry = loadRegistry(await res.text());
  } catch {
    return;
  }

  const stateStore = createSafeStorage(STATE_KEY);
  const treeStore = createSafeStorage(TREE_KEY);
  const savedState = stateStore.read(null);
  let registry = baseRegistry.map(p => {
    const match = Array.isArray(savedState) ? savedState.find(s => s && s.id === p.id) : null;
    return match
      ? { ...p, enabled: typeof match.enabled === 'boolean' ? match.enabled : p.enabled, order: Number.isFinite(match.order) ? match.order : p.order }
      : { ...p };
  }).sort((a, b) => a.order - b.order);

  // 二级目录视图状态：每次页面初加载默认全部收起，仅持久化单开/多开偏好
  const savedTree = treeStore.read(null);
  let accordion = typeof savedTree?.accordion === 'boolean' ? savedTree.accordion : true;
  let query = '';
  const normalView = { groups: new Set(), plugins: new Set() };
  let view = normalView;

  const scrim = makeEl('div', 'jade-drawer-scrim');
  scrim.hidden = true;

  const drawer = makeEl('aside', 'jade-drawer');
  drawer.setAttribute('data-jade-drawer', '');
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-modal', 'true');
  drawer.setAttribute('aria-label', '工作台插件抽屉');
  drawer.hidden = true;

  const head = makeEl('div', 'jade-drawer-head');
  const titleWrap = makeEl('div', 'jade-drawer-title');
  titleWrap.append(makeEl('h2', '', '工作台插件'));
  const summary = makeEl('span', 'jade-drawer-meta', '');
  titleWrap.append(summary);

  const headActions = makeEl('div', 'jade-drawer-actions');
  const copyJsonBtn = makeEl('button', 'jade-btn jade-btn-ghost', '复制 JSON');
  copyJsonBtn.type = 'button';
  const resetBtn = makeEl('button', 'jade-btn jade-btn-ghost', '重置顺序');
  resetBtn.type = 'button';
  const closeBtn = makeEl('button', 'jade-icon-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '关闭插件抽屉');
  headActions.append(copyJsonBtn, resetBtn, closeBtn);
  head.append(titleWrap, headActions);

  const body = makeEl('div', 'jade-drawer-body');

  // 顶部搜索与快捷操作栏
  const toolbar = makeEl('div', 'jade-tree-toolbar');
  const searchWrap = makeEl('div', 'jade-tree-search');
  searchWrap.append(makeIcon('search', 'jade-tree-icon jade-tree-search-icon'));
  const searchInput = makeEl('input', 'jade-tree-input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索插件名称、描述、ID 或分类';
  searchInput.setAttribute('aria-label', '搜索插件名称、描述、ID 或分类');
  const clearBtn = makeEl('button', 'jade-tree-clear');
  clearBtn.type = 'button';
  clearBtn.setAttribute('aria-label', '清空搜索');
  clearBtn.append(makeIcon('clear', 'jade-tree-icon'));
  clearBtn.hidden = true;
  searchWrap.append(searchInput, clearBtn);

  const toolRow = makeEl('div', 'jade-tree-toolrow');
  const modeGroup = makeEl('div', 'jade-tree-modes');
  modeGroup.setAttribute('role', 'group');
  modeGroup.setAttribute('aria-label', '插件展开模式');
  const singleBtn = makeEl('button', 'jade-tree-mode', '单开');
  singleBtn.type = 'button';
  const multiBtn = makeEl('button', 'jade-tree-mode', '多开');
  multiBtn.type = 'button';
  modeGroup.append(singleBtn, multiBtn);

  const bulkGroup = makeEl('div', 'jade-tree-bulk');
  const expandAllBtn = makeEl('button', 'jade-tree-bulk-btn', '全部展开');
  expandAllBtn.type = 'button';
  const collapseAllBtn = makeEl('button', 'jade-tree-bulk-btn', '全部收起');
  collapseAllBtn.type = 'button';
  bulkGroup.append(expandAllBtn, collapseAllBtn);
  toolRow.append(modeGroup, bulkGroup);
  toolbar.append(searchWrap, toolRow);

  const statusLine = makeEl('div', 'jade-tree-status');
  statusLine.setAttribute('role', 'status');
  statusLine.setAttribute('aria-live', 'polite');

  const emptyState = makeEl('section', 'jade-tree-empty');
  emptyState.hidden = true;
  emptyState.append(makeIcon('search', 'jade-tree-empty-icon'));
  emptyState.append(makeEl('strong', '', '没有匹配的插件'));
  const emptyDetail = makeEl('p', '', '');
  const emptyResetBtn = makeEl('button', 'jade-btn', '清空筛选');
  emptyResetBtn.type = 'button';
  emptyState.append(emptyDetail, emptyResetBtn);

  const list = makeEl('div', 'jade-tree-list');
  const hint = makeEl('p', 'jade-drawer-hint', '默认收起，点开分类与插件后按需加载；停用即卸载。');

  body.append(toolbar, statusLine, emptyState, list, hint);
  drawer.append(head, body);
  document.body.append(scrim, drawer);

  // DOM 缓存与懒加载生命周期
  const groupNodes = new Map();
  const rowNodes = new Map();
  const mounted = new Map(); // id -> { dispose, host }
  const loadTokens = new Map(); // id -> number (防异步竞态)
  const moduleCache = new Map(); // entry -> module
  let tokenSeq = 0;
  let lastTrigger = triggers[0];

  function persistRegistry() {
    stateStore.write(registry.map(({ id, enabled, order }) => ({ id, enabled, order })));
  }

  function persistTreePrefs() {
    treeStore.write({ accordion });
  }

  function disposePlugin(id) {
    loadTokens.delete(id);
    const rec = mounted.get(id);
    if (!rec) return;
    mounted.delete(id);
    try { rec.host?.remove(); } catch { /* ignore */ }
    try { rec.dispose?.(); } catch { /* ignore */ }
  }

  function clearAllMounts() {
    for (const id of [...mounted.keys()]) disposePlugin(id);
    loadTokens.clear();
  }

  function keepLatest(set) {
    if (set.size < 2) return;
    const last = [...set].at(-1);
    set.clear();
    set.add(last);
  }

  function visibleGroups() {
    const all = groupByCategory(registry);
    if (!query) return all;
    const pattern = literalPattern(query);
    return all
      .map(group => ({
        ...group,
        plugins: group.plugins.filter(p => [p.name, p.description, p.id, group.name].some(v => pattern.test(String(v ?? '')))),
      }))
      .filter(group => group.plugins.length > 0)
      .map(group => ({ ...group, enabledCount: group.plugins.filter(p => p.enabled).length }));
  }

  function ensureMounted(plugin, panel) {
    if (mounted.has(plugin.id) || loadTokens.has(plugin.id)) return;
    panel.replaceChildren();
    const host = makeEl('div', 'jade-plugin-mount');
    panel.append(host);

    if (!plugin.enabled) {
      host.append(makeEl('small', 'jade-plugin-off-note', '该插件已停用，开启右侧开关后自动加载。'));
      mounted.set(plugin.id, { host, dispose: null, disabledStub: true });
      return;
    }

    const token = ++tokenSeq;
    loadTokens.set(plugin.id, token);
    const loading = makeEl('small', 'jade-plugin-loading', '正在按需加载…');
    host.append(loading);

    const entryPath = `/design-kit/${plugin.entry.replace(/^\.\//, '')}`;
    const loadPromise = moduleCache.has(entryPath)
      ? Promise.resolve(moduleCache.get(entryPath))
      : import(entryPath).then(mod => { moduleCache.set(entryPath, mod); return mod; });

    loadPromise.then(mod => {
      if (loadTokens.get(plugin.id) !== token || drawer.hidden) {
        host.remove();
        return;
      }
      loadTokens.delete(plugin.id);
      loading.remove();
      if (typeof mod?.mount !== 'function') {
        host.append(makeEl('small', 'jade-plugin-err', '插件缺少 mount 入口。'));
        mounted.set(plugin.id, { host, dispose: null });
        return;
      }
      try {
        const result = mod.mount(host, makePluginApi(plugin, drawer));
        const dispose = typeof result === 'function'
          ? result
          : (typeof result?.dispose === 'function' ? () => result.dispose() : null);
        mounted.set(plugin.id, { host, dispose });
      } catch {
        host.append(makeEl('small', 'jade-plugin-err', '插件初始化失败，请收起后重试。'));
        mounted.set(plugin.id, { host, dispose: null });
      }
    }).catch(() => {
      if (loadTokens.get(plugin.id) !== token || drawer.hidden) {
        host.remove();
        return;
      }
      loadTokens.delete(plugin.id);
      loading.remove();
      host.append(makeEl('small', 'jade-plugin-err', '插件脚本加载失败，请检查注册表路径。'));
      mounted.set(plugin.id, { host, dispose: null });
    });
  }

  function makeGroupNode(name) {
    const symbol = ['bolt', 'shield', 'memory'][CATEGORY_ORDER.indexOf(name)] ?? 'grid';
    const card = makeEl('section', `jade-tree-group jade-tree-${symbol}`);
    const trigger = makeEl('button', 'jade-tree-group-btn');
    trigger.type = 'button';
    const safeId = `jade-grp-${groupNodes.size}`;
    const panel = makeEl('div', 'jade-tree-group-panel');
    trigger.id = `${safeId}-btn`;
    panel.id = `${safeId}-panel`;
    trigger.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', trigger.id);

    const badge = makeEl('span', 'jade-tree-group-badge');
    badge.append(makeIcon(symbol, 'jade-tree-icon'));
    const title = makeEl('span', 'jade-tree-group-title', name);
    const count = makeEl('span', 'jade-tree-count', '0');
    const enabled = makeEl('span', 'jade-tree-enabled', '');
    const arrow = makeIcon('arrow', 'jade-tree-icon jade-tree-arrow');
    trigger.append(badge, title, count, enabled, arrow);

    trigger.addEventListener('click', () => {
      if (view.groups.has(name)) view.groups.delete(name);
      else view.groups.add(name);
      render();
    });

    card.append(trigger, panel);
    return { card, trigger, panel, title, count, enabled };
  }

  function makeRowNode(plugin) {
    const row = makeEl('div', 'jade-tree-row');
    const line = makeEl('div', 'jade-tree-line');
    const safeId = `jade-plg-${rowNodes.size}`;
    const trigger = makeEl('button', 'jade-tree-item-btn');
    trigger.type = 'button';
    const panel = makeEl('div', 'jade-tree-item-panel');
    trigger.id = `${safeId}-btn`;
    panel.id = `${safeId}-panel`;
    trigger.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', trigger.id);

    const ico = makeEl('span', 'jade-tree-item-ico');
    ico.setAttribute('aria-hidden', 'true');
    ico.append(makeIcon(plugin.icon, 'jade-tree-icon'));

    const textBox = makeEl('span', 'jade-tree-item-text');
    const topLine = makeEl('span', 'jade-tree-item-top');
    const title = makeEl('strong', 'jade-tree-item-name', plugin.name);
    const version = makeEl('span', 'jade-tree-version', `v${plugin.version}`);
    topLine.append(title, version);
    const sub = makeEl('span', 'jade-tree-item-sub', plugin.description);
    textBox.append(topLine, sub);

    const arrow = makeIcon('arrow', 'jade-tree-icon jade-tree-arrow');
    trigger.append(ico, textBox, arrow);
    trigger.addEventListener('click', () => {
      if (view.plugins.has(plugin.id)) {
        view.plugins.delete(plugin.id);
      } else {
        if (accordion) view.plugins.clear();
        view.groups.add(categoryOf(plugin));
        view.plugins.add(plugin.id);
      }
      render();
    });

    const ctrl = makeEl('div', 'jade-plugin-ctrl');
    const upBtn = makeEl('button', 'jade-mini-btn', '↑');
    upBtn.type = 'button';
    upBtn.title = '组内上移';
    upBtn.setAttribute('aria-label', `上移 ${plugin.name}`);
    upBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      const group = visibleGroups().find(g => g.plugins.some(p => p.id === plugin.id));
      if (!group) return;
      const idx = group.plugins.findIndex(p => p.id === plugin.id);
      if (idx <= 0) return;
      const prev = group.plugins[idx - 1];
      const ids = registry.map(x => x.id);
      const from = ids.indexOf(plugin.id);
      const to = ids.indexOf(prev.id);
      if (from < 0 || to < 0) return;
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved);
      registry = reorderPlugins(registry, ids);
      persistRegistry();
      render();
    });

    const toggle = makeEl('button', 'jade-switch');
    toggle.type = 'button';
    toggle.setAttribute('role', 'switch');
    toggle.addEventListener('click', ev => {
      ev.stopPropagation();
      const cur = registry.find(x => x.id === plugin.id);
      if (!cur) return;
      registry = togglePlugin(registry, plugin.id, !cur.enabled);
      persistRegistry();
      disposePlugin(plugin.id);
      render();
    });

    ctrl.append(upBtn, toggle);
    line.append(trigger, ctrl);
    row.append(line, panel);
    return { row, trigger, panel, title, sub, upBtn, toggle };
  }

  function render() {
    const enabledTotal = registry.filter(p => p.enabled).length;
    summary.textContent = `已启用 ${enabledTotal} / ${registry.length}`;

    if (searchInput.value.trim() !== query) searchInput.value = query;
    clearBtn.hidden = !query;
    singleBtn.setAttribute('aria-pressed', String(accordion));
    multiBtn.setAttribute('aria-pressed', String(!accordion));

    const groups = visibleGroups();
    const matchTotal = groups.reduce((s, g) => s + g.plugins.length, 0);
    expandAllBtn.disabled = groups.length === 0 || groups.every(g => view.groups.has(g.name));
    collapseAllBtn.disabled = groups.length === 0 || !groups.some(g => view.groups.has(g.name) || g.plugins.some(p => view.plugins.has(p.id)));

    emptyState.hidden = !query || matchTotal > 0;
    emptyDetail.textContent = emptyState.hidden ? '' : `未找到与「${query}」匹配的插件，请尝试其他关键词。`;
    statusLine.textContent = query ? (matchTotal > 0 ? `找到 ${matchTotal} 个匹配插件` : emptyDetail.textContent) : '';
    statusLine.hidden = !statusLine.textContent;

    const activePanels = new Map();
    const sections = groups.map(group => {
      if (!groupNodes.has(group.name)) groupNodes.set(group.name, makeGroupNode(group.name));
      const gNode = groupNodes.get(group.name);
      const isOpen = view.groups.has(group.name);
      gNode.trigger.setAttribute('aria-expanded', String(isOpen));
      gNode.panel.hidden = !isOpen;
      highlightText(gNode.title, group.name, query);
      gNode.count.textContent = String(group.plugins.length);
      gNode.enabled.textContent = `${group.enabledCount} 启用`;

      const rows = group.plugins.map((plugin, idx) => {
        if (!rowNodes.has(plugin.id)) rowNodes.set(plugin.id, makeRowNode(plugin));
        const rNode = rowNodes.get(plugin.id);
        const itemOpen = view.plugins.has(plugin.id);
        rNode.row.classList.toggle('is-off', !plugin.enabled);
        rNode.trigger.setAttribute('aria-expanded', String(itemOpen));
        rNode.panel.hidden = !itemOpen;
        highlightText(rNode.title, plugin.name, query);
        const showId = query && literalPattern(query).test(plugin.id);
        highlightText(rNode.sub, (showId ? `${plugin.id} · ` : '') + plugin.description, query);
        rNode.upBtn.disabled = idx === 0;
        rNode.toggle.classList.toggle('is-on', plugin.enabled);
        rNode.toggle.setAttribute('aria-checked', String(plugin.enabled));
        rNode.toggle.setAttribute('aria-label', `${plugin.enabled ? '停用' : '启用'} ${plugin.name}`);
        if (isOpen && itemOpen) activePanels.set(plugin.id, { plugin, panel: rNode.panel });
        return rNode.row;
      });
      syncChildren(gNode.panel, rows);
      return gNode.card;
    });
    syncChildren(list, sections);

    // 收起或隐藏即清理
    for (const id of [...mounted.keys()]) {
      if (!activePanels.has(id)) disposePlugin(id);
    }
    for (const id of [...loadTokens.keys()]) {
      if (!activePanels.has(id)) loadTokens.delete(id);
    }
    if (!drawer.hidden) {
      for (const { plugin, panel } of activePanels.values()) {
        const cur = mounted.get(plugin.id);
        if (cur && cur.disabledStub && plugin.enabled) disposePlugin(plugin.id);
        ensureMounted(plugin, panel);
      }
    }
  }

  function clearSearch() {
    query = '';
    searchInput.value = '';
    view = normalView;
    render();
    searchInput.focus();
  }

  searchInput.addEventListener('input', () => {
    const next = searchInput.value.trim();
    if (next === query) return;
    query = next;
    if (query) {
      const matched = visibleGroups();
      view = { groups: new Set(matched.map(g => g.name)), plugins: new Set(view.plugins) };
    } else {
      view = normalView;
    }
    render();
  });

  clearBtn.addEventListener('click', clearSearch);
  emptyResetBtn.addEventListener('click', clearSearch);

  singleBtn.addEventListener('click', () => {
    if (accordion) return;
    accordion = true;
    keepLatest(normalView.plugins);
    if (view !== normalView) keepLatest(view.plugins);
    persistTreePrefs();
    render();
  });

  multiBtn.addEventListener('click', () => {
    if (!accordion) return;
    accordion = false;
    persistTreePrefs();
    render();
  });

  expandAllBtn.addEventListener('click', () => {
    for (const g of visibleGroups()) view.groups.add(g.name);
    render();
  });

  collapseAllBtn.addEventListener('click', () => {
    for (const g of visibleGroups()) {
      for (const p of g.plugins) view.plugins.delete(p.id);
    }
    view.groups.clear();
    render();
  });

  function openDrawer(trigger) {
    lastTrigger = trigger || triggers[0];
    scrim.hidden = false;
    drawer.hidden = false;
    document.body.classList.add('jade-drawer-open');
    render();
    requestAnimationFrame(() => closeBtn.focus());
  }

  function closeDrawer() {
    if (drawer.hidden) return;
    drawer.hidden = true;
    scrim.hidden = true;
    document.body.classList.remove('jade-drawer-open');
    clearAllMounts();
    if (lastTrigger && typeof lastTrigger.focus === 'function') lastTrigger.focus();
  }

  triggers.forEach(btn => btn.addEventListener('click', () => (drawer.hidden ? openDrawer(btn) : closeDrawer())));
  closeBtn.addEventListener('click', closeDrawer);
  scrim.addEventListener('click', closeDrawer);
  copyJsonBtn.addEventListener('click', () => safeCopy(drawer, JSON.stringify(registry, null, 2)));
  resetBtn.addEventListener('click', () => {
    registry = resetPluginOrder(registry, baseRegistry);
    persistRegistry();
    render();
    showToast(drawer, '已重置默认顺序');
  });
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && !drawer.hidden) {
      ev.preventDefault();
      closeDrawer();
    }
  });
}

function initThemeToggle() {
  const THEME_KEY = 'agent-collab-theme';
  const readTheme = () => {
    try { return globalThis.localStorage?.getItem(THEME_KEY) || ''; } catch { return ''; }
  };
  const applyTheme = (themeId) => {
    document.documentElement.dataset.theme = themeId;
    try { globalThis.localStorage?.setItem(THEME_KEY, themeId); } catch {}
    document.querySelectorAll('.jade-theme-toggle').forEach(btn => {
      const isDark = themeId === 'obsidian';
      btn.textContent = isDark ? '☀️ 浅色' : '🌙 深色';
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      btn.title = isDark ? '切换为暖灰浅色模式' : '切换为曜石黑护眼深色模式';
    });
  };
  const saved = readTheme();
  if (saved === 'obsidian' || saved === 'paper') {
    document.documentElement.dataset.theme = saved;
  }
  const triggers = Array.from(document.querySelectorAll('[data-jade-plugins]'));
  if (triggers.length && !document.querySelector('.jade-theme-toggle')) {
    const first = triggers[0];
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'jade-theme-toggle';
    toggleBtn.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'obsidian' ? 'paper' : 'obsidian';
      applyTheme(next);
    });
    first.parentElement?.insertBefore(toggleBtn, first);
    applyTheme(document.documentElement.dataset.theme === 'obsidian' ? 'obsidian' : (saved === 'paper' ? 'paper' : 'paper'));
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { initThemeToggle(); initJadeShell(); }, { once: true });
} else {
  initThemeToggle();
  initJadeShell();
}
