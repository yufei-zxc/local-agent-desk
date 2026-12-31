import { loadRegistry, togglePlugin, reorderPlugins, resetPluginOrder } from './src/plugin-registry.mjs';

const STATE_KEY = 'jade-workbench-registry-v1';
const TREE_KEY = 'jade-workbench-tree-v1';
const DATA_PREFIX = 'jade-workbench-plugin-data-v1:';
const MAX_PINNED = 12;
const MAX_RECENT = 6;

const CATEGORY_ORDER = Object.freeze([
  '会话与门禁',
  '记忆与导出',
  '提示词与文档',
  '开发与排障',
  '设计与排版',
  '效率与计算',
  '休闲与小游戏',
  '其他',
]);

const CATEGORY_META = Object.freeze({
  '会话与门禁': Object.freeze({ icon: 'shield', tone: 'shield' }),
  '记忆与导出': Object.freeze({ icon: 'memory', tone: 'memory' }),
  '提示词与文档': Object.freeze({ icon: 'note', tone: 'note' }),
  '开发与排障': Object.freeze({ icon: 'code', tone: 'code' }),
  '设计与排版': Object.freeze({ icon: 'palette', tone: 'palette' }),
  '效率与计算': Object.freeze({ icon: 'bolt', tone: 'bolt' }),
  '休闲与小游戏': Object.freeze({ icon: 'gamepad', tone: 'game' }),
  '其他': Object.freeze({ icon: 'grid', tone: 'grid' }),
});

const PLUGIN_CATEGORIES = Object.freeze({
  // 会话与门禁 (4)
  'gate-preflight-mini': '会话与门禁',
  'session-ruler': '会话与门禁',
  'agent-router-advisor': '会话与门禁',
  'workbench-static-audit': '会话与门禁',
  // 记忆与导出 (5)
  'daily-brief': '记忆与导出',
  'context-slimmer': '记忆与导出',
  'handoff-card-builder': '记忆与导出',
  'room-transcript-export': '记忆与导出',
  'md-flashcard-srs': '记忆与导出',
  // 提示词与文档 (8)
  'prompt-note': '提示词与文档',
  'prompt-diff': '提示词与文档',
  'slash-commands': '提示词与文档',
  'markdown-table-craft': '提示词与文档',
  'quick-diff-viewer': '提示词与文档',
  'word-counter-readability': '提示词与文档',
  'semver-changelog-kit': '提示词与文档',
  'svg-badge-shield-lab': '提示词与文档',
  // 开发与排障 (13)
  'prompt-regex-lab': '开发与排障',
  'regex-cheat-builder': '开发与排障',
  'json-inspector': '开发与排障',
  'base64-url-codec': '开发与排障',
  'uuid-ulid-id-lab': '开发与排障',
  'git-command-builder': '开发与排障',
  'sql-formatter-lite': '开发与排障',
  'csv-json-workbench': '开发与排障',
  'log-viewer-filter': '开发与排障',
  'jwt-decode-inspector': '开发与排障',
  'env-dotenv-auditor': '开发与排障',
  'curl-fetch-converter': '开发与排障',
  'unicode-escape-inspector': '开发与排障',
  // 设计与排版 (10)
  'color-palette-studio': '设计与排版',
  'color-scheme-exporter': '设计与排版',
  'svg-icon-previewer': '设计与排版',
  'css-gradient-glass': '设计与排版',
  'flexbox-grid-playground': '设计与排版',
  'svg-wave-divider': '设计与排版',
  'font-scale-type-lab': '设计与排版',
  'svg-bezier-easing': '设计与排版',
  'svg-sparkline-chart': '设计与排版',
  'svg-qr-matrix-lab': '设计与排版',
  // 效率与计算 (11)
  'quota-calculator': '效率与计算',
  'status-checklist': '效率与计算',
  'pc-health-check': '效率与计算',
  'pomodoro-focus': '效率与计算',
  'timestamp-cron-kit': '效率与计算',
  'unit-formula-calc': '效率与计算',
  'http-status-cheatsheet': '效率与计算',
  'keyboard-shortcut-deck': '效率与计算',
  'kanban-mini-board': '效率与计算',
  'matrix-calc-lite': '效率与计算',
  'ip-cidr-subnet-calc': '效率与计算',
  'workbench-idea-spark': '效率与计算',
  // 休闲与小游戏 (20)
  'mini-2048': '休闲与小游戏',
  'typing-zen': '休闲与小游戏',
  'mini-minesweeper': '休闲与小游戏',
  'breath-focus-timer': '休闲与小游戏',
  'sudoku-lite': '休闲与小游戏',
  'mini-snake': '休闲与小游戏',
  'mini-sokoban': '休闲与小游戏',
  'pixel-art-pad': '休闲与小游戏',
  'reaction-beat-pad': '休闲与小游戏',
  'mini-memory-match': '休闲与小游戏',
  'mini-wordle-zh': '休闲与小游戏',
  'music-chord-trainer': '休闲与小游戏',
  'mini-tetris-calm': '休闲与小游戏',
  'focus-ambient-sound': '休闲与小游戏',
  'mini-lights-out': '休闲与小游戏',
  'mini-gomoku-zen': '休闲与小游戏',
  'mini-nonogram-jade': '休闲与小游戏',
  'mini-klotski-jade': '休闲与小游戏',
  'mini-reversi-jade': '休闲与小游戏',
  'mini-maze-jade': '休闲与小游戏',
});

// 与 assets/icons.svg 对齐的内联矢量路径，覆盖全部插件与分类图标，离线零请求
const ICON_PATHS = Object.freeze({
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15.2 15.2 21 21',
  clear: 'M6 6l12 12M6 18 18 6',
  arrow: 'm9 5 7 7-7 7',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7l1-8Z',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z M9 11.5l2 2 4-4',
  memory: 'M20 6c0 4-16 4-16 0s16-4 16 0Zm0 0v12c0 4-16 4-16 0V6m0 6c0 4 16 4 16 0',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  note: 'M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM15 21v-4a2 2 0 0 1 2-2h4M7 8h10M7 12h6',
  calculator: 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM8 6.5h8M8 11h1m3 0h1m3 0h1M8 15h1m3 0h1m3 0h1M8 18.5h1m3 0h1m3 0h1',
  checklist: 'M9.5 2h5a1.5 1.5 0 0 1 1.5 1.5V6h-8V3.5A1.5 1.5 0 0 1 9.5 2ZM8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 14l3 3 5-6',
  diff: 'M4.6 4h4.3a1.6 1.6 0 0 1 1.6 1.6v12.8A1.6 1.6 0 0 1 8.9 20H4.6A1.6 1.6 0 0 1 3 18.4V5.6A1.6 1.6 0 0 1 4.6 4ZM15.1 4h4.3A1.6 1.6 0 0 1 21 5.6v12.8a1.6 1.6 0 0 1-1.6 1.6h-4.3a1.6 1.6 0 0 1-1.6-1.6V5.6A1.6 1.6 0 0 1 15.1 4ZM6.75 9v4m-2-2h4M15.25 11h4',
  gamepad: 'M6.5 6.5h11a4 4 0 0 1 4 4v3a4 4 0 0 1-4 4h-11a4 4 0 0 1-4-4v-3a4 4 0 0 1 4-4ZM7.5 10v4m-2-2h4M15.5 10.8h.01M17.8 13h.01',
  timer: 'M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 9v4l2.5 2M9 2h6M12 2v3',
  palette: 'M13 2.8C7.2 2.4 2.5 6.7 2.5 12.2s4.7 9.1 9 9.1c1.8 0 2.8-1.4 2.1-3-.8-1.9-.5-3.5 2.5-3.5h1.1c3 0 4.4-1.5 4.4-4C21.6 6.6 17.7 3.1 13 2.8ZM7 13h.01M9 8.6h.01M13.7 7.5h.01M17.4 10.4h.01',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  type: 'M4 8V4h16v4m-8-4v16m-4 0h8',
  braces: 'M9 3H7c-1.2 0-2 .8-2 2v4c0 2-1 3-3 3 2 0 3 1 3 3v4c0 1.2.8 2 2 2h2m6-18h2c1.2 0 2 .8 2 2v4c0 2 1 3 3 3-2 0-3 1-3 3v4c0 1.2-.8 2-2 2h-2',
  puzzle: 'M5 4.5h4a2.8 2.8 0 1 1 5.5 0h3a2 2 0 0 1 2 2v3a2.8 2.8 0 1 1 0 5.5v4a2 2 0 0 1-2 2h-4a2.8 2.8 0 1 0-5.5 0H5a2 2 0 0 1-2-2v-4a2.8 2.8 0 1 0 0-5.5v-3a2 2 0 0 1 2-2Z',
  sliders: 'M3 7h4m5 0h9M3 17h9m5 0h4M9.5 4.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2ZM14.5 14.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  reset: 'M3 5v6h6M3.5 11a8.5 8.5 0 1 1 2 7',
  star: 'M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 16.9 6.6 19.8l1-6.1-4.4-4.3 6.1-.9L12 3Z',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 3.5V12l3 1.8',
  wide: 'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5',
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

function sanitizeIdList(value, validIds, limit) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== 'string' || !validIds.has(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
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

function tokenizeQuery(query) {
  return String(query ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function literalPattern(token, flags = 'iu') {
  return new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
}

function matchesTokens(plugin, groupName, tokens) {
  if (!tokens.length) return true;
  const hay = [plugin.name, plugin.description, plugin.id, groupName].map(v => String(v ?? '')).join('\n');
  return tokens.every(tok => literalPattern(tok).test(hay));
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

function makeIcon(name, className = 'jade-tree-icon', { filled = false } = {}) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICON_PATHS[name] || ICON_PATHS.grid);
  if (filled) path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}

function highlightText(node, text, tokens) {
  const str = String(text ?? '');
  if (!tokens.length) {
    node.textContent = str;
    return;
  }
  const sorted = [...new Set(tokens)].sort((a, b) => b.length - a.length);
  const combined = new RegExp(
    sorted.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    'giu',
  );
  node.replaceChildren();
  let start = 0;
  for (const match of str.matchAll(combined)) {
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

function showToast(host, text, action) {
  let toast = host.querySelector('.jade-toast');
  if (!toast) {
    toast = makeEl('div', 'jade-toast');
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    host.append(toast);
  }
  toast.replaceChildren(makeEl('span', '', text));
  toast.classList.toggle('has-action', Boolean(action));
  if (action && typeof action.onClick === 'function') {
    const btn = makeEl('button', 'jade-toast-action', action.label || '撤回');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      clearTimeout(showToast._t);
      toast.hidden = true;
      action.onClick();
    });
    toast.append(btn);
  }
  toast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toast.hidden = true; }, action ? 5000 : 2000);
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

function isReducedMotion() {
  try {
    return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}

function makePluginApi(plugin, host, getContextFn) {
  const key = DATA_PREFIX + plugin.id;
  const manifest = Object.freeze({ ...plugin, permissions: Object.freeze([...plugin.permissions]) });
  return {
    manifest,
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
    getContext() {
      return typeof getContextFn === 'function' ? getContextFn() : { registry: [], recentIds: [], pinnedIds: [] };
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

  // 服务端插件状态（清单页停用/卸载）优先于本地开关：停了就是停了，换浏览器也一致
  let serverOff = new Set();
  try {
    const catRes = await fetch('/api/plugin-catalog', { cache: 'no-store' });
    const cat = await catRes.json();
    serverOff = new Set((cat.plugins ?? []).filter(p => p.archived || !p.installed || !p.enabled).map(p => p.id));
  } catch { /* 接口不可用时退回本地状态，不挡抽屉 */ }
  baseRegistry = baseRegistry.map(p => serverOff.has(p.id) ? { ...p, enabled: false } : p);

  const stateStore = createSafeStorage(STATE_KEY);
  const treeStore = createSafeStorage(TREE_KEY);
  const savedState = stateStore.read(null);
  let registry = baseRegistry.map(p => {
    const match = Array.isArray(savedState) ? savedState.find(s => s && s.id === p.id) : null;
    return match
      ? { ...p, enabled: serverOff.has(p.id) ? false : (typeof match.enabled === 'boolean' ? match.enabled : p.enabled), order: Number.isFinite(match.order) ? match.order : p.order }
      : { ...p };
  }).sort((a, b) => a.order - b.order);

  const validIds = new Set(registry.map(p => p.id));
  const savedTree = treeStore.read(null);
  let accordion = typeof savedTree?.accordion === 'boolean' ? savedTree.accordion : true;
  let wideMode = typeof savedTree?.wide === 'boolean' ? savedTree.wide : false;
  let pinnedIds = sanitizeIdList(savedTree?.pinned, validIds, MAX_PINNED);
  let recentIds = sanitizeIdList(savedTree?.recent, validIds, MAX_RECENT);

  let query = '';
  let activeFilter = 'all'; // 'all' | 'enabled' | 'pinned' | <categoryName>
  let kbCursor = -1;
  const normalView = { groups: new Set(), plugins: new Set() };
  let view = normalView;

  const scrim = makeEl('div', 'jade-drawer-scrim');
  scrim.hidden = true;

  const drawer = makeEl('aside', 'jade-drawer');
  drawer.setAttribute('data-jade-drawer', '');
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-modal', 'true');
  drawer.setAttribute('aria-label', '工作台插件抽屉');
  drawer.classList.toggle('is-wide', wideMode);
  drawer.hidden = true;

  const head = makeEl('div', 'jade-drawer-head');
  const titleWrap = makeEl('div', 'jade-drawer-title');
  titleWrap.append(makeEl('h2', '', '工作台插件'));
  const summary = makeEl('span', 'jade-drawer-meta', '');
  titleWrap.append(summary);

  const headActions = makeEl('div', 'jade-drawer-actions');
  const wideBtn = makeEl('button', 'jade-btn jade-btn-ghost jade-wide-btn', '');
  wideBtn.type = 'button';
  wideBtn.title = '切换标准 / 宽屏抽屉';
  const copyJsonBtn = makeEl('button', 'jade-btn jade-btn-ghost', 'JSON');
  copyJsonBtn.type = 'button';
  copyJsonBtn.title = '复制全部注册表 JSON';
  copyJsonBtn.setAttribute('aria-label', '复制 JSON');
  const resetBtn = makeEl('button', 'jade-btn jade-btn-ghost', '重置');
  resetBtn.type = 'button';
  resetBtn.title = '重置默认排序';
  resetBtn.setAttribute('aria-label', '重置顺序');
  const closeBtn = makeEl('button', 'jade-icon-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '关闭插件抽屉');
  headActions.append(wideBtn, copyJsonBtn, resetBtn, closeBtn);
  head.append(titleWrap, headActions);

  const body = makeEl('div', 'jade-drawer-body');

  // 顶部搜索与快捷筛选工具栏
  const toolbar = makeEl('div', 'jade-tree-toolbar');
  const searchWrap = makeEl('div', 'jade-tree-search');
  searchWrap.append(makeIcon('search', 'jade-tree-icon jade-tree-search-icon'));
  const searchInput = makeEl('input', 'jade-tree-input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索插件（支持空格多词，如 svg 导出）';
  searchInput.setAttribute('aria-label', '搜索插件名称、描述、ID 或分类');
  const kbdHint = makeEl('kbd', 'jade-tree-kbd', 'Ctrl K');
  kbdHint.setAttribute('aria-hidden', 'true');
  const clearBtn = makeEl('button', 'jade-tree-clear');
  clearBtn.type = 'button';
  clearBtn.setAttribute('aria-label', '清空搜索');
  clearBtn.append(makeIcon('clear', 'jade-tree-icon'));
  clearBtn.hidden = true;
  searchWrap.append(searchInput, kbdHint, clearBtn);

  const chipBar = makeEl('div', 'jade-chip-bar');
  chipBar.setAttribute('role', 'tablist');
  chipBar.setAttribute('aria-label', '插件分类筛选');
  chipBar.addEventListener('wheel', ev => {
    if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX) && chipBar.scrollWidth > chipBar.clientWidth) {
      ev.preventDefault();
      chipBar.scrollLeft += ev.deltaY;
    }
  }, { passive: false });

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
  const enableAllBtn = makeEl('button', 'jade-tree-bulk-btn', '全开');
  enableAllBtn.type = 'button';
  enableAllBtn.title = '一键启用当前筛选范围的全部插件';
  const disableAllBtn = makeEl('button', 'jade-tree-bulk-btn', '全关');
  disableAllBtn.type = 'button';
  disableAllBtn.title = '一键停用当前筛选范围的全部插件';
  const expandAllBtn = makeEl('button', 'jade-tree-bulk-btn', '展开');
  expandAllBtn.type = 'button';
  expandAllBtn.title = '展开全部可见分类';
  const collapseAllBtn = makeEl('button', 'jade-tree-bulk-btn', '收起');
  collapseAllBtn.type = 'button';
  collapseAllBtn.title = '收起全部可见分类与插件';
  bulkGroup.append(enableAllBtn, disableAllBtn, expandAllBtn, collapseAllBtn);
  toolRow.append(modeGroup, bulkGroup);
  toolbar.append(searchWrap, chipBar, toolRow);

  // 快捷入口条：常用置顶 & 最近使用
  const quickDock = makeEl('div', 'jade-quick-dock');
  quickDock.hidden = true;

  const statusLine = makeEl('div', 'jade-tree-status');
  statusLine.setAttribute('role', 'status');
  statusLine.setAttribute('aria-live', 'polite');

  const emptyState = makeEl('section', 'jade-tree-empty');
  emptyState.hidden = true;
  emptyState.append(makeIcon('search', 'jade-tree-empty-icon'));
  emptyState.append(makeEl('strong', '', '没有匹配的插件'));
  const emptyDetail = makeEl('p', '', '');
  const emptyResetBtn = makeEl('button', 'jade-btn', '重置筛选');
  emptyResetBtn.type = 'button';
  emptyState.append(emptyDetail, emptyResetBtn);

  const list = makeEl('div', 'jade-tree-list');
  const hint = makeEl('p', 'jade-drawer-hint', '按 Ctrl+K 随时唤起；支持多词搜索、↑↓ 回车直达、星标置顶与宽屏模式。');

  body.append(toolbar, quickDock, statusLine, emptyState, list, hint);
  drawer.append(head, body);
  document.body.append(scrim, drawer);

  const groupNodes = new Map();
  const rowNodes = new Map();
  const chipNodes = new Map();
  const mounted = new Map();
  const loadTokens = new Map();
  const moduleCache = new Map();
  let tokenSeq = 0;
  let lastTrigger = triggers[0];
  let kbVisibleIds = [];

  function pluginById(id) {
    return registry.find(p => p.id === id) ?? null;
  }

  function persistRegistry() {
    stateStore.write(registry.map(({ id, enabled, order }) => ({ id, enabled, order })));
  }

  function persistTreePrefs() {
    treeStore.write({ accordion, wide: wideMode, pinned: pinnedIds, recent: recentIds });
  }

  function recordRecent(id) {
    recentIds = [id, ...recentIds.filter(x => x !== id)].slice(0, MAX_RECENT);
    persistTreePrefs();
  }

  function togglePin(id) {
    if (pinnedIds.includes(id)) {
      pinnedIds = pinnedIds.filter(x => x !== id);
      showToast(drawer, '已取消置顶');
    } else {
      if (pinnedIds.length >= MAX_PINNED) {
        showToast(drawer, `最多置顶 ${MAX_PINNED} 个插件`);
        return;
      }
      pinnedIds = [id, ...pinnedIds];
      showToast(drawer, '已置顶到快捷栏');
    }
    persistTreePrefs();
    render();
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

  function applyFilterView() {
    const tokens = tokenizeQuery(query);
    if (tokens.length || activeFilter !== 'all') {
      const matched = visibleGroups();
      view = { groups: new Set(matched.map(g => g.name)), plugins: new Set(view.plugins) };
    } else {
      view = normalView;
    }
  }

  function visibleGroups() {
    const all = groupByCategory(registry);
    const tokens = tokenizeQuery(query);
    const pinnedSet = new Set(pinnedIds);
    return all
      .filter(group => {
        if (activeFilter === 'all' || activeFilter === 'enabled' || activeFilter === 'pinned') return true;
        return group.name === activeFilter;
      })
      .map(group => ({
        ...group,
        plugins: group.plugins.filter(p => {
          if (activeFilter === 'enabled' && !p.enabled) return false;
          if (activeFilter === 'pinned' && !pinnedSet.has(p.id)) return false;
          return matchesTokens(p, group.name, tokens);
        }),
      }))
      .filter(group => group.plugins.length > 0)
      .map(group => ({ ...group, enabledCount: group.plugins.filter(p => p.enabled).length }));
  }

  function jumpToPlugin(id) {
    const plugin = pluginById(id);
    if (!plugin) return;
    const cat = categoryOf(plugin);
    // 若当前筛选隐藏了该插件，自动切回全部
    if (activeFilter !== 'all' && activeFilter !== cat) {
      if (activeFilter === 'enabled' && !plugin.enabled) activeFilter = 'all';
      else if (activeFilter === 'pinned' && !pinnedIds.includes(id)) activeFilter = 'all';
      else if (activeFilter !== 'enabled' && activeFilter !== 'pinned') activeFilter = 'all';
    }
    if (accordion) view.plugins.clear();
    view.groups.add(cat);
    view.plugins.add(id);
    recordRecent(id);
    render();
    const rNode = rowNodes.get(id);
    if (rNode) {
      requestAnimationFrame(() => {
        rNode.row.scrollIntoView({ behavior: isReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
        rNode.trigger.focus({ preventScroll: true });
      });
    }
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
        const result = mod.mount(host, makePluginApi(plugin, drawer, () => ({
          registry: registry.map(p => ({ id: p.id, name: p.name, icon: p.icon, enabled: p.enabled, order: p.order, category: categoryOf(p) })),
          recentIds: [...recentIds],
          pinnedIds: [...pinnedIds],
        })));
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

  function makeChip(id, label, count) {
    const btn = makeEl('button', 'jade-chip');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    const txt = makeEl('span', '', label);
    const num = makeEl('span', 'jade-chip-num', String(count));
    btn.append(txt, num);
    btn.addEventListener('click', () => {
      activeFilter = activeFilter === id && id !== 'all' ? 'all' : id;
      kbCursor = -1;
      applyFilterView();
      render();
    });
    return { btn, txt, num };
  }

  function renderChips(allGroups, enabledTotal) {
    const defs = [
      { id: 'all', label: '全部', count: registry.length },
      { id: 'enabled', label: '已启用', count: enabledTotal },
      ...(pinnedIds.length ? [{ id: 'pinned', label: '已置顶', count: pinnedIds.length }] : []),
      ...allGroups.map(g => ({ id: g.name, label: g.name, count: g.plugins.length })),
    ];
    if (activeFilter === 'pinned' && !pinnedIds.length) activeFilter = 'all';
    const nodes = defs.map(d => {
      if (!chipNodes.has(d.id)) chipNodes.set(d.id, makeChip(d.id, d.label, d.count));
      const c = chipNodes.get(d.id);
      c.num.textContent = String(d.count);
      const selected = activeFilter === d.id;
      c.btn.classList.toggle('is-active', selected);
      c.btn.setAttribute('aria-selected', String(selected));
      return c.btn;
    });
    syncChildren(chipBar, nodes);
  }

  function renderQuickDock() {
    const showDock = !query && activeFilter === 'all' && (pinnedIds.length > 0 || recentIds.length > 0);
    quickDock.hidden = !showDock;
    if (!showDock) return;

    const sections = [];
    if (pinnedIds.length) {
      const box = makeEl('div', 'jade-quick-section');
      const label = makeEl('span', 'jade-quick-label');
      label.append(makeIcon('star', 'jade-quick-ico', { filled: true }), '置顶');
      const strip = makeEl('div', 'jade-quick-strip');
      for (const id of pinnedIds) {
        const p = pluginById(id);
        if (!p) continue;
        const wrap = makeEl('span', 'jade-quick-pill is-pinned');
        const go = makeEl('button', 'jade-quick-go');
        go.type = 'button';
        go.append(makeIcon(p.icon, 'jade-quick-item-ico'), makeEl('span', '', p.name));
        go.title = `${p.name}（点击打开）`;
        go.addEventListener('click', () => jumpToPlugin(p.id));
        const unpin = makeEl('button', 'jade-quick-unpin', '×');
        unpin.type = 'button';
        unpin.title = `取消置顶 ${p.name}`;
        unpin.setAttribute('aria-label', `取消置顶 ${p.name}`);
        unpin.addEventListener('click', ev => { ev.stopPropagation(); togglePin(p.id); });
        wrap.append(go, unpin);
        strip.append(wrap);
      }
      box.append(label, strip);
      sections.push(box);
    }

    const recentClean = recentIds.filter(id => !pinnedIds.includes(id) && pluginById(id));
    if (recentClean.length) {
      const box = makeEl('div', 'jade-quick-section');
      const label = makeEl('span', 'jade-quick-label');
      label.append(makeIcon('clock', 'jade-quick-ico'), '最近');
      const strip = makeEl('div', 'jade-quick-strip');
      for (const id of recentClean) {
        const p = pluginById(id);
        const btn = makeEl('button', 'jade-quick-pill jade-quick-go');
        btn.type = 'button';
        btn.append(makeIcon(p.icon, 'jade-quick-item-ico'), makeEl('span', '', p.name));
        btn.title = `${p.name}（最近使用）`;
        btn.addEventListener('click', () => jumpToPlugin(p.id));
        strip.append(btn);
      }
      box.append(label, strip);
      sections.push(box);
    }
    quickDock.replaceChildren(...sections);
  }

  function bulkSetEnabled(targetIds, nextEnabled, label) {
    const idSet = new Set(targetIds);
    const prevSnapshot = registry.map(p => ({ id: p.id, enabled: p.enabled }));
    let changed = 0;
    registry = registry.map(p => {
      if (!idSet.has(p.id) || p.enabled === nextEnabled) return p;
      changed++;
      return { ...p, enabled: nextEnabled };
    });
    if (!changed) return;
    if (!nextEnabled) {
      for (const id of idSet) disposePlugin(id);
    }
    persistRegistry();
    render();
    showToast(drawer, `${nextEnabled ? '已启用' : '已停用'}${label} ${changed} 项`, {
      label: '撤回',
      onClick: () => {
        const restore = new Map(prevSnapshot.map(s => [s.id, s.enabled]));
        registry = registry.map(p => ({ ...p, enabled: restore.get(p.id) ?? p.enabled }));
        persistRegistry();
        render();
      },
    });
  }

  function makeGroupNode(name) {
    const meta = CATEGORY_META[name] || CATEGORY_META['其他'];
    const card = makeEl('section', `jade-tree-group jade-tree-${meta.tone}`);
    const headRow = makeEl('div', 'jade-tree-group-head');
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
    badge.append(makeIcon(meta.icon, 'jade-tree-icon'));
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

    const grpSwitch = makeEl('button', 'jade-switch jade-grp-switch');
    grpSwitch.type = 'button';
    grpSwitch.setAttribute('role', 'switch');
    grpSwitch.title = `一键切换「${name}」全部插件`;
    grpSwitch.addEventListener('click', ev => {
      ev.stopPropagation();
      const group = groupByCategory(registry).find(g => g.name === name);
      if (!group || !group.plugins.length) return;
      const turnOn = group.enabledCount === 0;
      bulkSetEnabled(group.plugins.map(p => p.id), turnOn, `「${name}」`);
    });

    headRow.append(trigger, grpSwitch);
    card.append(headRow, panel);
    return { card, trigger, panel, title, count, enabled, grpSwitch };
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
        recordRecent(plugin.id);
      }
      render();
    });

    const ctrl = makeEl('div', 'jade-plugin-ctrl');
    const pinBtn = makeEl('button', 'jade-mini-btn jade-pin-btn');
    pinBtn.type = 'button';
    pinBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      togglePin(plugin.id);
    });

    const upBtn = makeEl('button', 'jade-mini-btn jade-up-btn', '↑');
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

    ctrl.append(pinBtn, upBtn, toggle);
    line.append(trigger, ctrl);
    row.append(line, panel);
    return { row, trigger, panel, title, sub, pinBtn, upBtn, toggle };
  }

  function render() {
    const enabledTotal = registry.filter(p => p.enabled).length;
    summary.textContent = `${enabledTotal} / ${registry.length}`;
    summary.title = `已启用 ${enabledTotal} / 共 ${registry.length} 个插件`;
    wideBtn.textContent = wideMode ? '标准' : '宽屏';
    wideBtn.setAttribute('aria-pressed', String(wideMode));
    drawer.classList.toggle('is-wide', wideMode);

    if (searchInput.value.trim() !== query) searchInput.value = query;
    clearBtn.hidden = !query;
    kbdHint.hidden = Boolean(query);
    singleBtn.setAttribute('aria-pressed', String(accordion));
    multiBtn.setAttribute('aria-pressed', String(!accordion));

    const allGroups = groupByCategory(registry);
    renderChips(allGroups, enabledTotal);
    renderQuickDock();

    const tokens = tokenizeQuery(query);
    const groups = visibleGroups();
    const matchTotal = groups.reduce((s, g) => s + g.plugins.length, 0);
    const visibleEnabled = groups.reduce((s, g) => s + g.enabledCount, 0);
    enableAllBtn.disabled = matchTotal === 0 || visibleEnabled === matchTotal;
    disableAllBtn.disabled = matchTotal === 0 || visibleEnabled === 0;
    expandAllBtn.disabled = groups.length === 0 || groups.every(g => view.groups.has(g.name));
    collapseAllBtn.disabled = groups.length === 0 || !groups.some(g => view.groups.has(g.name) || g.plugins.some(p => view.plugins.has(p.id)));

    const isFiltered = tokens.length > 0 || activeFilter !== 'all';
    emptyState.hidden = !isFiltered || matchTotal > 0;
    emptyDetail.textContent = emptyState.hidden
      ? ''
      : (query ? `未找到与「${query}」匹配的插件，请尝试减少关键词或切换筛选。` : '当前筛选下暂无插件。');
    statusLine.textContent = isFiltered
      ? (matchTotal > 0 ? `匹配 ${matchTotal} / ${registry.length} 个插件${tokens.length ? '（↑↓ 选择，Enter 打开）' : ''}` : emptyDetail.textContent)
      : '';
    statusLine.hidden = !statusLine.textContent;

    const pinnedSet = new Set(pinnedIds);
    const activePanels = new Map();
    const nextKbIds = [];

    const sections = groups.map(group => {
      if (!groupNodes.has(group.name)) groupNodes.set(group.name, makeGroupNode(group.name));
      const gNode = groupNodes.get(group.name);
      const isOpen = view.groups.has(group.name);
      gNode.trigger.setAttribute('aria-expanded', String(isOpen));
      gNode.panel.hidden = !isOpen;
      highlightText(gNode.title, group.name, tokens);
      gNode.count.textContent = String(group.plugins.length);
      gNode.enabled.textContent = `${group.enabledCount} 启用`;
      const allOn = group.enabledCount === group.plugins.length && group.plugins.length > 0;
      const someOn = group.enabledCount > 0 && !allOn;
      gNode.grpSwitch.classList.toggle('is-on', group.enabledCount > 0);
      gNode.grpSwitch.classList.toggle('is-mixed', someOn);
      gNode.grpSwitch.setAttribute('aria-checked', String(group.enabledCount > 0));
      gNode.grpSwitch.setAttribute('aria-label', `${group.enabledCount > 0 ? '一键停用' : '一键启用'}「${group.name}」全部 ${group.plugins.length} 项`);

      // 按需渲染：仅在分类展开时同步子行 DOM，保持 71+ 插件下开抽屉极速响应
      if (isOpen) {
        const rows = group.plugins.map((plugin, idx) => {
          if (!rowNodes.has(plugin.id)) rowNodes.set(plugin.id, makeRowNode(plugin));
          const rNode = rowNodes.get(plugin.id);
          const itemOpen = view.plugins.has(plugin.id);
          nextKbIds.push(plugin.id);
          const isKb = tokens.length > 0 && kbCursor === nextKbIds.length - 1;

          rNode.row.classList.toggle('is-off', !plugin.enabled);
          rNode.row.classList.toggle('is-kb-focus', isKb);
          rNode.trigger.setAttribute('aria-expanded', String(itemOpen));
          rNode.panel.hidden = !itemOpen;
          highlightText(rNode.title, plugin.name, tokens);
          const showId = tokens.some(tok => literalPattern(tok).test(plugin.id));
          highlightText(rNode.sub, (showId ? `${plugin.id} · ` : '') + plugin.description, tokens);

          const isPinned = pinnedSet.has(plugin.id);
          rNode.pinBtn.classList.toggle('is-pinned', isPinned);
          rNode.pinBtn.setAttribute('aria-pressed', String(isPinned));
          rNode.pinBtn.setAttribute('aria-label', `${isPinned ? '取消置顶' : '置顶'} ${plugin.name}`);
          rNode.pinBtn.title = isPinned ? '取消置顶' : '置顶到快捷栏';
          rNode.pinBtn.replaceChildren(makeIcon('star', 'jade-pin-ico', { filled: isPinned }));

          rNode.upBtn.disabled = idx === 0;
          rNode.toggle.classList.toggle('is-on', plugin.enabled);
          rNode.toggle.setAttribute('aria-checked', String(plugin.enabled));
          rNode.toggle.setAttribute('aria-label', `${plugin.enabled ? '停用' : '启用'} ${plugin.name}`);
          if (itemOpen) activePanels.set(plugin.id, { plugin, panel: rNode.panel });
          return rNode.row;
        });
        syncChildren(gNode.panel, rows);
      } else {
        // 收起时若其中有已展开项仍应保留关闭清理
        for (const p of group.plugins) {
          if (view.plugins.has(p.id)) activePanels.delete(p.id);
        }
      }
      return gNode.card;
    });
    kbVisibleIds = nextKbIds;
    if (kbCursor >= kbVisibleIds.length) kbCursor = kbVisibleIds.length - 1;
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

  function clearSearch({ resetFilter = false } = {}) {
    query = '';
    searchInput.value = '';
    kbCursor = -1;
    if (resetFilter) activeFilter = 'all';
    applyFilterView();
    render();
    searchInput.focus();
  }

  searchInput.addEventListener('input', () => {
    const next = searchInput.value.trim();
    if (next === query) return;
    query = next;
    kbCursor = query ? 0 : -1;
    applyFilterView();
    render();
  });

  searchInput.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowDown' && kbVisibleIds.length) {
      ev.preventDefault();
      kbCursor = (kbCursor + 1) % kbVisibleIds.length;
      render();
      rowNodes.get(kbVisibleIds[kbCursor])?.row.scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'ArrowUp' && kbVisibleIds.length) {
      ev.preventDefault();
      kbCursor = kbCursor <= 0 ? kbVisibleIds.length - 1 : kbCursor - 1;
      render();
      rowNodes.get(kbVisibleIds[kbCursor])?.row.scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter' && kbVisibleIds.length) {
      ev.preventDefault();
      const target = kbVisibleIds[kbCursor >= 0 ? kbCursor : 0];
      if (target) jumpToPlugin(target);
    } else if (ev.key === 'Escape' && query) {
      ev.preventDefault();
      ev.stopPropagation();
      clearSearch();
    }
  });

  clearBtn.addEventListener('click', () => clearSearch());
  emptyResetBtn.addEventListener('click', () => clearSearch({ resetFilter: true }));

  wideBtn.addEventListener('click', () => {
    wideMode = !wideMode;
    persistTreePrefs();
    render();
  });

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

  enableAllBtn.addEventListener('click', () => {
    const ids = visibleGroups().flatMap(g => g.plugins.map(p => p.id));
    const label = activeFilter === 'all' && !query ? '全部' : '当前筛选';
    bulkSetEnabled(ids, true, label);
  });

  disableAllBtn.addEventListener('click', () => {
    const ids = visibleGroups().flatMap(g => g.plugins.map(p => p.id));
    const label = activeFilter === 'all' && !query ? '全部' : '当前筛选';
    bulkSetEnabled(ids, false, label);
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

  function openDrawer(trigger, { focusSearch = false } = {}) {
    lastTrigger = trigger || triggers[0];
    scrim.hidden = false;
    drawer.hidden = false;
    document.body.classList.add('jade-drawer-open');
    render();
    requestAnimationFrame(() => (focusSearch ? searchInput.focus() : closeBtn.focus()));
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
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      if (drawer.hidden) openDrawer(triggers[0], { focusSearch: true });
      else {
        searchInput.focus();
        searchInput.select();
      }
      return;
    }
    if (ev.key === 'Escape' && !drawer.hidden) {
      ev.preventDefault();
      closeDrawer();
    }
  });
}

function initThemeToggle() {
  const THEME_KEY = 'agent-collab-theme';
  const normalizeTheme = (val) => (val === 'obsidian' || val === 'dark') ? 'obsidian' : 'paper';
  const readTheme = () => {
    try { return globalThis.localStorage?.getItem(THEME_KEY) || ''; } catch { return ''; }
  };
  const applyTheme = (themeId, { persist = true } = {}) => {
    const normalized = normalizeTheme(themeId);
    document.documentElement.dataset.theme = normalized;
    if (persist) {
      try { globalThis.localStorage?.setItem(THEME_KEY, normalized); } catch {}
    }
    document.querySelectorAll('.jade-theme-toggle').forEach(btn => {
      const isDark = normalized === 'obsidian';
      btn.textContent = isDark ? '☀️ 浅色' : '🌙 深色';
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      btn.title = isDark ? '切换为暖灰浅色模式' : '切换为曜石黑护眼深色模式';
    });
  };
  const saved = readTheme();
  const initial = saved ? normalizeTheme(saved) : (document.documentElement.dataset.theme === 'obsidian' ? 'obsidian' : 'paper');
  document.documentElement.dataset.theme = initial;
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
    applyTheme(initial, { persist: saved !== initial });
  } else {
    applyTheme(initial, { persist: saved !== initial });
  }
  if (!initThemeToggle._bound) {
    initThemeToggle._bound = true;
    window.addEventListener('storage', ev => {
      if (ev.key === THEME_KEY && ev.newValue) {
        applyTheme(ev.newValue, { persist: false });
      }
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { initThemeToggle(); initJadeShell(); }, { once: true });
} else {
  initThemeToggle();
  initJadeShell();
}
