import {
  HTTP_STATUSES, HTTP_HEADERS, MIME_TYPES, COMMON_PORTS,
  entryId, searchEntries, buildResponseSnippet, buildCurlHint, formatFavoritesMarkdown,
} from './http-ref-core.mjs';
import { injectHttpRefStyles } from './http-ref-styles.mjs';

const tabs = {
  status: {
    label: '状态码', entries: HTTP_STATUSES,
    placeholder: '搜索状态码、英文短语、中文说明或标签…',
    groups: { '1xx': '信息', '2xx': '成功', '3xx': '重定向', '4xx': '客户端错误', '5xx': '服务端错误' },
  },
  header: {
    label: '请求响应头', entries: HTTP_HEADERS,
    placeholder: '搜索头字段、用途或标签，例如 Cache-Control…',
    groups: { request: '请求头', response: '响应头', both: '通用头' },
  },
  mime: {
    label: 'MIME', entries: MIME_TYPES,
    placeholder: '搜索扩展名、媒体类型或说明，例如 .json…',
    groups: { text: '文本', application: '应用', image: '图片', audio: '音频', video: '视频', font: '字体' },
  },
  port: {
    label: '端口', entries: COMMON_PORTS,
    placeholder: '搜索端口号、服务名或协议，例如 5173…',
    groups: { TCP: 'TCP', UDP: 'UDP', 'TCP/UDP': 'TCP / UDP' },
  },
};

const icons = {
  terminal: 'M5 6l6 6-6 6M13 18h6',
  status: 'M2 12h5l3-8 4 16 3-8h5',
  header: 'M4 7h16l-4-4M20 17H4l4 4',
  mime: 'M6 2h8l5 5v15H5V2h1M14 2v6h5M9 13h6M9 17h4',
  port: 'M5 4h14a2 2 0 012 2v10H16v4H8v-4H3V6a2 2 0 012-2ZM8 8v3m4-3v3m4-3v3',
  search: 'M18 10.5a7.5 7.5 0 11-15 0 7.5 7.5 0 0115 0ZM16 16l5 5',
  star: 'M12 2.7l2.9 5.95 6.55.95-4.73 4.6 1.12 6.52L12 17.65l-5.84 3.07 1.12-6.52-4.73-4.6 6.55-.95Z',
  copy: 'M10 9h9a2 2 0 012 2v9a2 2 0 01-2 2h-9a2 2 0 01-2-2v-9a2 2 0 012-2ZM15 5V4a2 2 0 00-2-2H5a2 2 0 00-2 2v9a2 2 0 002 2',
  down: 'M6 9l6 6 6-6',
  check: 'M4 12l5 5 11-11',
  close: 'M6 6l12 12M6 18L18 6',
  retry: 'M20 11a8 8 0 10-2 6M20 5v6h-6',
};

const storageKey = 'http-status-cheatsheet:v1';
const memory = new Map();
// A read may still succeed after a quota error and return an older snapshot on remount.
const failedWriters = new WeakSet();
let instance = 0;

const validIds = new Set(Object.values(tabs).flatMap(tab => tab.entries.map(entryId)));

function preferences(raw) {
  const filters = {};
  for (const [kind, tab] of Object.entries(tabs)) {
    const value = raw?.filters?.[kind];
    filters[kind] = typeof value === 'string' && Object.hasOwn(tab.groups, value) ? value : 'all';
  }
  return {
    tab: typeof raw?.tab === 'string' && Object.hasOwn(tabs, raw.tab) ? raw.tab : 'status',
    filters,
    favorites: new Set(Array.isArray(raw?.favorites) ? raw.favorites.filter(id => validIds.has(id)) : []),
    favoritesOnly: raw?.favoritesOnly === true,
    retryableOnly: raw?.retryableOnly === true,
  };
}

// Access may fail even when merely reading the localStorage property in a sandbox.
function createStore(api, view) {
  const providers = [() => api.storage, () => view.localStorage, () => memory];
  let tier = 0;

  function access(snapshot) {
    const write = snapshot !== undefined;
    let store;
    function fallback() {
      if (write && store && typeof store === 'object') failedWriters.add(store);
      if (tier + 1 < providers.length) {
        tier++;
        return access(snapshot);
      }
    }
    function decode(result) {
      if (!write) return typeof result === 'string' ? JSON.parse(result) : result;
    }
    try {
      store = providers[tier]();
      if (failedWriters.has(store)) return fallback();
      let result;
      if (typeof store?.get === 'function' && typeof store.set === 'function') {
        result = write ? store.set(storageKey, snapshot) : store.get(storageKey);
      } else if (typeof store?.getItem === 'function' && typeof store.setItem === 'function') {
        result = write ? store.setItem(storageKey, JSON.stringify(snapshot)) : store.getItem(storageKey);
      } else {
        return fallback();
      }
      return typeof result?.then === 'function' ? Promise.resolve(result).then(decode).catch(fallback) : decode(result);
    } catch {
      return fallback();
    }
  }

  // Keep at most one asynchronous write in flight. A newer snapshot replaces any queued one.
  let writing = false;
  let queued;
  function save(snapshot) {
    if (writing) {
      queued = snapshot;
      return;
    }
    const result = access(snapshot);
    if (result?.then) {
      writing = true;
      result.then(() => {
        writing = false;
        if (queued) {
          const next = queued;
          queued = undefined;
          save(next);
        }
      });
    }
  }
  return { load: () => access(), save };
}

function cardContent(kind, entry) {
  switch (kind) {
    case 'status':
      return [String(entry.code), entry.phrase, entry.zhTitle, entry.summary, entry.whenToUse];
    case 'header': {
      const tips = {
        request: '由客户端随请求发送。在浏览器中，部分请求头由浏览器自动管理。',
        response: '由服务端在发送响应正文之前设置。',
        both: '请求和响应均可使用，按当前消息的实际内容填写。',
      };
      return [tabs.header.groups[entry.direction], entry.name, entry.zhTitle, entry.summary, tips[entry.direction]];
    }
    case 'mime':
      return [`.${entry.ext}`, entry.zhTitle, tabs.mime.groups[entry.category], entry.mime, entry.note];
    case 'port':
      return [String(entry.port), entry.service, entry.protocol, entry.note,
        `本机连接地址示例：localhost:${entry.port}。使用 ${entry.protocol}，以服务实际监听的端口为准。`];
  }
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis.window ?? globalThis;
  const prefix = `http-ref-${++instance}`;
  const store = createStore(api, view);
  const releaseStyles = injectHttpRefStyles(doc);
  let disposed = false;
  let state = preferences();
  let pendingEdits = [];
  let copySequence = 0;
  let copyTimer;
  let resetCopy;

  function persist() {
    store.save({ ...state, filters: { ...state.filters }, favorites: [...state.favorites] });
  }

  function edit(change) {
    change(state);
    if (pendingEdits) pendingEdits.push(change);
    else persist();
  }

  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = `hrf-${className}`;
    node.append(...children);
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'hrf-icon');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', icons[name]);
    svg.appendChild(path);
    return svg;
  }

  function button(action, ...children) {
    const control = el('button', action, ...children);
    control.type = 'button';
    control.dataset.action = action;
    return control;
  }

  function copyButton(action, label) {
    const control = button(action, icon('copy'), label);
    control.setAttribute('aria-live', 'polite');
    return control;
  }

  const app = el('section', 'app');
  app.setAttribute('aria-label', 'HTTP 速查表');
  const favoriteCount = el('span', 'count');
  const favorites = button('favorites', icon('star'), '仅看收藏', favoriteCount);
  const exportButton = copyButton('export', '导出收藏 MD');
  exportButton.title = '复制所有标签页的收藏为 Markdown';
  const heading = el('div', 'heading', el('span', 'logo', icon('terminal')),
    el('h2', 'title', 'HTTP 速查表'), el('span', 'offline', '离线可用'),
    el('div', 'tools', favorites, exportButton));
  const markdown = el('textarea', 'markdown');
  markdown.readOnly = true;
  markdown.setAttribute('aria-label', '收藏 Markdown');
  const manualExport = el('div', 'manual',
    el('div', 'actions', '请手动复制收藏 Markdown', button('close-export', '关闭')), markdown);
  manualExport.hidden = true;
  const tablist = el('div', 'tabs');
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', '速查分类');
  const tabButtons = Object.entries(tabs).map(([kind, tab]) => {
    const control = button('tab', icon(kind), tab.label, el('span', 'count', String(tab.entries.length)));
    control.id = `${prefix}-${kind}`;
    control.dataset.tab = kind;
    control.setAttribute('role', 'tab');
    control.setAttribute('aria-controls', `${prefix}-panel`);
    tablist.appendChild(control);
    return control;
  });

  const search = el('input', 'input');
  search.type = 'search';
  search.autocomplete = 'off';
  search.setAttribute('aria-label', '搜索速查条目');
  search.setAttribute('aria-keyshortcuts', '/');
  const clear = button('clear', icon('close'));
  clear.setAttribute('aria-label', '清空搜索');
  const shortcut = el('kbd', 'shortcut', '/');
  shortcut.title = '在速查表内按 / 聚焦搜索';
  const count = el('span', 'results');
  count.setAttribute('role', 'status');
  const searchRow = el('div', 'search', icon('search'), search, clear, count, shortcut);
  const groups = el('div', 'groups');
  groups.setAttribute('role', 'group');
  groups.setAttribute('aria-label', '分类筛选');
  const retry = button('retry', el('span', 'switch'), '仅可重试');
  retry.setAttribute('role', 'switch');
  retry.title = '仅显示可在一定条件下重试的状态码，具体条件见使用建议';
  const filters = el('div', 'filters', groups, retry);
  const grid = el('div', 'grid');
  const panel = el('div', 'panel', searchRow, filters, grid);
  panel.id = `${prefix}-panel`;
  panel.setAttribute('role', 'tabpanel');
  app.append(el('div', 'workspace', heading, manualExport, tablist, panel));
  root.appendChild(app);

  function markStar(star, id, title) {
    const selected = state.favorites.has(id);
    star.setAttribute('aria-pressed', String(selected));
    star.title = selected ? '取消收藏' : '收藏';
    star.setAttribute('aria-label', `${star.title} ${title}`);
  }

  const cards = new Map();
  function makeCard(entry, index) {
    const kind = state.tab;
    const id = entryId(entry);
    const [badge, title, subtitle, summary, tip] = cardContent(kind, entry);
    const star = button('star', icon('star'));
    markStar(star, id, title);
    const caption = el('span', 'subtitle', subtitle);
    if (entry.retryable) caption.append(el('span', 'retryable', icon('retry'), '可重试'));
    const head = el('div', 'card-head', el('span', 'badge', badge),
      el('div', 'caption', el('h3', 'name', title), caption), star);
    const snippet = buildResponseSnippet(entry);
    const curl = buildCurlHint(entry);
    const details = el('div', 'details', el('p', 'tip', tip), el('pre', 'code', snippet),
      el('div', 'actions', '本地调试', copyButton('curl', '复制 curl 示例')), el('pre', 'code', curl));
    details.id = `${prefix}-details-${index}`;
    details.hidden = true;
    const expand = button('expand', '使用建议', icon('down'));
    expand.setAttribute('aria-expanded', 'false');
    expand.setAttribute('aria-controls', details.id);
    const copy = copyButton('copy', kind === 'port' ? '复制端口' : '复制示例');
    const card = el('article', 'card', head, el('p', 'summary', summary),
      el('div', 'actions', expand, copy), details);
    card.dataset.id = id;
    card.dataset.group = entry.group ?? kind;
    cards.set(id, { star, title, details, expand, snippet, curl });
    return card;
  }

  function clearFeedback() {
    clearTimeout(copyTimer);
    resetCopy?.();
    resetCopy = undefined;
  }

  function drawResults() {
    clearFeedback();
    cards.clear();
    const kind = state.tab;
    const matches = searchEntries(kind, search.value, {
      group: state.filters[kind], retryableOnly: state.retryableOnly,
    }).filter(entry => !state.favoritesOnly || state.favorites.has(entryId(entry)));
    clear.hidden = !search.value;
    shortcut.hidden = !!search.value;
    count.textContent = `共 ${matches.length} 条`;
    if (matches.length) {
      grid.replaceChildren(...matches.map(makeCard));
    } else {
      const empty = state.favoritesOnly ? '当前筛选下暂无收藏' : '没有匹配的条目';
      grid.replaceChildren(el('div', 'empty', icon(state.favoritesOnly ? 'star' : 'search'),
        el('strong', '', empty), button('reset', '清除筛选')));
    }
  }

  function drawFavoriteTools() {
    favoriteCount.textContent = String(state.favorites.size);
    exportButton.disabled = state.favorites.size === 0;
    manualExport.hidden = true;
    markdown.value = '';
  }

  function drawFilters() {
    favorites.setAttribute('aria-pressed', String(state.favoritesOnly));
    drawFavoriteTools();
    retry.hidden = state.tab !== 'status';
    retry.setAttribute('aria-checked', String(state.retryableOnly));
    for (const control of groups.children) {
      control.setAttribute('aria-pressed', String(state.filters[state.tab] === control.dataset.group));
    }
    drawResults();
  }

  function drawTab() {
    const kind = state.tab;
    for (const control of tabButtons) {
      const active = kind === control.dataset.tab;
      control.setAttribute('aria-selected', String(active));
      control.tabIndex = active ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', `${prefix}-${kind}`);
    search.placeholder = tabs[kind].placeholder;
    const choices = { all: '全部', ...tabs[kind].groups };
    groups.replaceChildren(...Object.entries(choices).map(([value, label]) => {
      const control = button('group', label);
      control.dataset.group = value;
      if (kind === 'status' && value !== 'all') {
        control.prepend(el('span', 'dot'), el('span', 'family', value));
      }
      return control;
    }));
    drawFilters();
  }

  function selectTab(kind) {
    if (kind === state.tab) return;
    edit(s => { s.tab = kind; });
    search.value = '';
    drawTab();
  }

  function setExpanded(card, expanded) {
    card.details.hidden = !expanded;
    card.expand.setAttribute('aria-expanded', String(expanded));
  }

  async function copyText(control, text, card) {
    const sequence = ++copySequence;
    clearFeedback();
    const label = control.textContent;
    let copied = false;
    for (const source of [() => api.clipboard, () => view.navigator?.clipboard]) {
      if (disposed || sequence !== copySequence) return;
      try {
        const clipboard = source();
        if (typeof clipboard === 'function') await clipboard(text);
        else if (clipboard?.writeText) await clipboard.writeText(text);
        else continue;
        copied = true;
        break;
      } catch { /* The browser clipboard may still be available. */ }
    }
    if (disposed || sequence !== copySequence) return;
    const message = copied ? '已复制' : '复制失败，请手动复制';
    if (app.contains(control)) {
      if (!copied && card) setExpanded(card, true);
      if (control === exportButton) {
        manualExport.hidden = copied;
        if (!copied) {
          markdown.value = text;
          markdown.focus();
          markdown.select();
        }
      }
      control.replaceChildren(icon(copied ? 'check' : 'copy'), copied ? message : '请手动复制');
      resetCopy = () => control.replaceChildren(icon('copy'), label);
      copyTimer = setTimeout(clearFeedback, 1800);
    }
    try {
      if (typeof api.toast === 'function') await api.toast(message);
      else await api.toast?.[copied ? 'success' : 'error']?.(message);
    } catch { /* Inline feedback does not depend on host notifications. */ }
  }

  function onClick(event) {
    const target = event.target.closest('button, .hrf-details, .hrf-card');
    if (!target || !app.contains(target)) return;
    const kind = state.tab;
    const { action, group, tab } = target.dataset;
    switch (action) {
      case 'tab': return selectTab(tab);
      case 'export':
        if (state.favorites.size) void copyText(target, formatFavoritesMarkdown(state.favorites));
        return;
      case 'close-export':
        manualExport.hidden = true;
        return exportButton.focus();
      case 'group':
        edit(s => { s.filters[kind] = group; });
        return drawFilters();
      case 'favorites':
      case 'retry': {
        const key = action === 'favorites' ? 'favoritesOnly' : 'retryableOnly';
        const enabled = !state[key];
        edit(s => { s[key] = enabled; });
        return drawFilters();
      }
      case 'reset':
        edit(s => {
          s.filters[kind] = 'all';
          if (kind === 'status') s.retryableOnly = false;
          s.favoritesOnly = false;
        });
        search.value = '';
        drawFilters();
        return search.focus();
      case 'clear':
        search.value = '';
        drawResults();
        return search.focus();
    }

    const id = target.closest('.hrf-card')?.dataset.id;
    const card = cards.get(id);
    if (!card) return;
    if (action === 'star') {
      const add = !state.favorites.has(id);
      edit(s => { if (add) s.favorites.add(id); else s.favorites.delete(id); });
      drawFavoriteTools();
      if (state.favoritesOnly) drawResults();
      else markStar(card.star, id, card.title);
    } else if (action === 'copy' || action === 'curl') {
      void copyText(target, action === 'curl' ? card.curl : card.snippet, card);
    } else if (action === 'expand' || target.dataset.id) {
      setExpanded(card, card.details.hidden);
    }
  }

  function onKeydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (event.key === '/' && event.target !== search) {
      event.preventDefault();
      search.focus();
    } else if (event.key === 'Escape' && event.target === search && search.value) {
      event.preventDefault();
      search.value = '';
      drawResults();
    } else if (tabButtons.includes(event.target)) {
      const index = tabButtons.indexOf(event.target);
      const size = tabButtons.length;
      const next = { ArrowRight: (index + 1) % size, ArrowLeft: (index + size - 1) % size, Home: 0, End: size - 1 }[event.key];
      if (typeof next !== 'number') return;
      event.preventDefault();
      tabButtons[next].focus();
      selectTab(tabButtons[next].dataset.tab);
    }
  }

  function restore(raw) {
    if (disposed) return;
    state = preferences(raw);
    // Fold edits made during a slow host read into the saved preferences, in click order.
    for (const change of pendingEdits) change(state);
    if (pendingEdits.length) persist();
    pendingEdits = null;
    drawTab();
  }

  app.addEventListener('click', onClick);
  app.addEventListener('keydown', onKeydown);
  search.addEventListener('input', drawResults);
  const saved = store.load();
  if (typeof saved?.then === 'function') {
    drawTab();
    saved.then(restore);
  } else restore(saved);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      app.removeEventListener('click', onClick);
      app.removeEventListener('keydown', onKeydown);
      search.removeEventListener('input', drawResults);
      clearFeedback();
      cards.clear();
      app.remove();
      releaseStyles();
    },
  };
}
