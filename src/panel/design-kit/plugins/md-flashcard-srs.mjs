import {
  INITIAL_SCHEDULE, MAX_CARDS, MAX_DECKS, MAX_MARKDOWN, MAX_TEXT, MAX_TITLE,
  computeDeckStats, computeReviewForecast, createCard, deserializeSrsState, exportDeckToMarkdown,
  fenceEnd, fenceStart, filterCardsByTag, getDueCards, parseMarkdownDeck, reviewCardSm2, serializeSrsState,
} from './srs-core.mjs';
import { injectSrsStyles } from './srs-styles.mjs';

const STORAGE_KEY = 'md-flashcard-srs:v1';
const memory = new WeakMap();
const RATINGS = ['重来', '困难', '良好', '简单'];
const ICONS = {
  code: 'm7 7-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16',
  git: 'M6 3v12 M18 9c0 6-12 2-12 7 M6 16a3 3 0 1 0 .01 0 M18 3a3 3 0 1 0 .01 0',
  globe: 'M12 2a10 10 0 1 0 .01 0 M2 12h20 M12 2c-6 5-6 15 0 20 6-5 6-15 0-20',
  plus: 'M12 5v14 M5 12h14',
  cards: 'M6 7h13q2 0 2 2v10q0 2-2 2H6q-2 0-2-2V9q0-2 2-2Z M7 3h11',
  list: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.25 M3 12h.25 M3 18h.25',
  clock: 'M12 2a10 10 0 1 0 .01 0 M12 6v6l4 2',
  layers: 'm12 2 10 5-10 5L2 7Z M2 12l10 5 10-5 M2 17l10 5 10-5',
  award: 'M12 2a7 7 0 1 0 .01 0 M8 15l-1 7 5-3 5 3-1-7 M9 9l2 2 4-4',
  chart: 'M3 3v16q0 2 2 2h16 M7 14l4-5 4 3 6-7 M16 5h5v5',
  shuffle: 'M3 6h2c6 0 7 12 13 12h3 M18 15l3 3-3 3 M3 18h2c2 0 3-1 4.5-3 M14.5 9c1.5-2 2-3 4-3H21 M18 3l3 3-3 3',
  flip: 'M20 11a8 8 0 0 0-14-5L3 9 M3 4v5h5 M4 13a8 8 0 0 0 14 5l3-3 M21 20v-5h-5',
  tag: 'M3 3h9l9 9-9 9-9-9Z M8 7a1 1 0 1 0 .01 0',
  reset: 'M3 4v6h6 M3 10a9 9 0 1 1 1 7',
  check: 'm5 12 5 5L20 7',
  flame: 'M12 2c1 6-6 7-4 12-2-1-3-3-3-4-5 10 7 16 13 9 4-5 1-11-1-13 0 2-1 3-2 4 0-4-1-6-3-8Z',
  cloud: 'M7 18H6a4 4 0 0 1-1-8 7 7 0 0 1 13.5 0A4.5 4.5 0 0 1 18 19 M9 16l3 3 5-6',
  keyboard: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2Z M6 9h.1 M10 9h.1 M14 9h.1 M18 9h.1 M6 12h.1 M10 12h.1 M14 12h.1 M18 12h.1 M8 15.5h8',
  moon: 'M20.8 13.6A9 9 0 0 1 10.4 3.2a9 9 0 1 0 10.4 10.4Z',
  sun: 'M12 7a5 5 0 1 0 .01 0 M12 2v1 M12 21v1 M2 12h1 M21 12h1 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1',
  more: 'M5 12h.2 M12 12h.2 M19 12h.2',
  close: 'M6 6l12 12 M6 18 18 6',
  edit: 'M15 5l4 4 M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-6 2Z',
  trash: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
  upload: 'M4 15v5h16v-5 M12 15V3 M7 8l5-5 5 5',
  download: 'M4 15v5h16v-5 M12 3v12 M7 10l5 5 5-5',
  copy: 'M9 9h11v12H9Z M5 16H3V3h12v2',
};

// Sync stores render immediately. Coalesce changes while an async write is in
// flight, so a slow older write can never overwrite a newer review.
function connectStore(api, root, ready, status) {
  const stores = [
    () => api.storage,
    () => (root.ownerDocument.defaultView ?? globalThis).localStorage,
    () => ({ get: () => memory.get(root), set: (_, value) => memory.set(root, value) }),
  ];
  let index = 0, store, busy = false, pending;
  function open(i = 0) {
    let candidate, result;
    try {
      candidate = stores[i]();
      if (typeof (candidate.set ?? candidate.setItem) !== 'function') throw new Error('不可写');
      result = (candidate.get ?? candidate.getItem).call(candidate, STORAGE_KEY);
    } catch {
      return open(i + 1);
    }
    const load = value => {
      // An empty store may have rejected the previous write. Look for that
      // snapshot further down the chain, but retry the preferred store on save.
      if (!store) { store = candidate; index = i; }
      if (value == null && i < stores.length - 1) return open(i + 1);
      status(index);
      ready(deserializeSrsState(value));
    };
    if (typeof result?.then === 'function') Promise.resolve(result).then(load, () => open(i + 1));
    else load(result);
  }
  function drain() {
    if (busy || pending === undefined) return;
    busy = true;
    const value = pending;
    pending = undefined;
    function finish(result) {
      if (result === false) return fallback();
      busy = false;
      status(index);
      drain();
    }
    function fallback() {
      busy = false;
      pending ??= value;
      index++;
      try { store = stores[index](); } catch { store = null; }
      drain();
    }
    let result;
    try {
      result = (store.set ?? store.setItem).call(store, STORAGE_KEY, value);
    } catch {
      fallback();
      return;
    }
    if (typeof result?.then === 'function') {
      status(index, true);
      Promise.resolve(result).then(finish, fallback);
    } else finish(result);
  }
  open();
  return json => { pending = json; drain(); };
}

function nextId(items, prefix) {
  const used = new Set(items.map(item => item.id));
  let n = items.length + 1;
  while (used.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

function intervalLabel(days) {
  return days < 1 ? `${Math.round(days * 1440)} 分钟` : `${days} 天`;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const release = injectSrsStyles(doc);
  let state, deck, disposed = false, composing = false;
  let tab = 'review', flipped = false, queue = [], done = 0;
  let activeTag = 'all', tagStrip, selectedChip, pendingReset = null, resetFocus;
  let panel = '', fields = {}, reviewArea, face, statusNode, statusText;
  let toastTimer, dueTimer, previewTimer;

  function el(tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function box(cls, ...children) {
    const node = el('div', cls);
    node.append(...children);
    return node;
  }
  function svg(tag, attrs) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  function art(viewBox, cls) {
    return svg('svg', { viewBox, class: cls, 'aria-hidden': 'true', preserveAspectRatio: 'none' });
  }
  function icon(name) {
    const node = art('0 0 24 24', 'srs-icon');
    node.append(svg('path', { d: ICONS[name], fill: name === 'flame' ? 'currentColor' : 'none',
      stroke: 'currentColor', 'stroke-width': name === 'more' ? 3.2 : 1.85,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    return node;
  }
  function button(action, label, symbol, cls = '', title = '') {
    const b = el('button', `srs-btn ${cls}`);
    b.type = 'button';
    b.dataset.action = action;
    if (symbol) b.append(icon(symbol));
    if (label) b.append(el('span', '', label));
    if (title) {
      b.title = title;
      b.setAttribute('aria-label', title);
    }
    return b;
  }
  const tool = (action, symbol, title) => button(action, '', symbol, 'srs-tool', title);
  const primary = (action, label, symbol) => button(action, label, symbol, 'srs-primary');
  const app = el('div', 'md-srs');
  const layout = el('div', 'srs-layout');
  const dialog = el('dialog', 'srs-dialog');
  const toast = el('div', 'srs-toast');
  toast.setAttribute('role', 'status');
  app.append(layout, dialog, toast);
  root.append(app);

  function notify(message) {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') { api.toast(message); return; }
      if (typeof api.toast?.show === 'function') { api.toast.show(message); return; }
    } catch { /* The inline status is also available without a host. */ }
    toast.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.textContent = ''; }, 2600);
  }

  function storageStatus(index, busy) {
    if (disposed) return;
    statusText = busy ? '正在保存…' : ['工作台存储', '本地自动保存', '仅保存在内存中'][index];
    if (statusNode) statusNode.textContent = statusText;
  }

  function save() {
    try {
      write(serializeSrsState(state));
      return true;
    } catch (err) {
      statusText = '更改尚未保存';
      notify(`无法保存：${err.message}`);
      return false;
    }
  }

  function brand() {
    const mark = art('0 0 40 40', 'srs-mark');
    mark.append(svg('path', { d: 'M6 11Q6 8 9 8H23V28H9Q6 28 6 25Z', fill: '#adf3d5', transform: 'rotate(-14 15 18)' }),
      svg('rect', { x: 12, y: 9, width: 21, height: 24, rx: 4, fill: 'white', transform: 'rotate(9 22 21)' }),
      svg('path', { d: 'M24 13L16 22H21L20 29L29 19H24Z', fill: '#07966e' }));
    return box('srs-brand', mark, el('strong', '', '拾忆闪卡'));
  }

  function landscape() {
    const scene = art('0 0 220 104', 'srs-landscape');
    const path = (d, fill) => svg('path', { d, fill });
    scene.append(svg('circle', { cx: 170, cy: 27, r: 16, fill: '#ffc878' }),
      path('M0 61L25 45 39 52 62 38 98 63 145 22 157 32 165 29 207 54 220 46V104H0Z', 'var(--ridge1)'),
      path('M90 73L145 22 137 40 142 39 116 62 121 50Z M145 22L160 48 151 41 153 51Z', 'var(--sky)'),
      path('M0 39Q32 43 80 64T175 53L220 39V104H0Z', 'var(--ridge2)'),
      path('M0 54Q25 46 73 73T170 73L220 56V104H0Z', 'var(--ridge3)'),
      path('M0 75Q42 67 103 91T220 77V104H0Z', 'var(--ridge4)'),
      path('M50 104Q110 87 144 85T220 64V104Z', 'var(--ridge5)'));
    for (const [x, y, size] of [[1,88,35],[12,90,47],[26,89,33],[35,93,23],[44,92,30],[154,93,23],[173,94,35],[186,87,29],[198,89,50],[211,91,42],[220,88,32]]) {
      const tree = path('M0 0L-4 11H-2L-6 19H-3L-8 27H8L3 19H6L2 11H4Z', x < 100 ? 'var(--ridge4)' : 'var(--ridge5)');
      tree.setAttribute('transform', `translate(${x} ${y-size}) scale(${size/27})`);
      scene.append(tree);
    }
    scene.append(svg('path', { d: 'M88 22q4 0 6 4 1-4 6-5 M105 13q3 0 4 3 1-3 4-3', stroke: 'var(--ridge5)', fill: 'none', 'stroke-width': 1.4 }));
    return scene;
  }

  function forecast(cards, now) {
    const days = computeReviewForecast(cards, 7, now);
    const peak = Math.max(1, ...days.map(day => day.count));
    const total = days.reduce((sum, day) => sum + day.count, 0);
    const columns = box('srs-columns');
    columns.setAttribute('role', 'list');
    columns.setAttribute('aria-label', '各日预计到期卡片数');
    for (const { dateKey, label, count } of days) {
      const fill = box('srs-bar');
      fill.setAttribute('style', `height: ${100 * count / peak}%`);
      const day = box('srs-day', el('strong', '', count), box('srs-track', fill), el('span', '', label));
      day.dataset.dateKey = dateKey;
      day.title = `${dateKey} · ${count} 张`;
      day.setAttribute('role', 'listitem');
      day.setAttribute('aria-label', `${label}，${day.title}`);
      columns.append(day);
    }
    return box('srs-forecast', box('srs-forecast-head', el('h2', '', '7 天到期预览'), el('span', '', `${total} 张`)), columns);
  }

  function sidebar(now, stats, cards) {
    const side = el('aside', 'srs-side');
    const list = el('nav', 'srs-decks');
    list.setAttribute('aria-label', '我的牌组');
    for (const d of state.decks) {
      const glyph = d.id === 'esm' ? 'code' : d.id === 'git' ? 'git' : d.id === 'http' ? 'globe' : 'cards';
      const item = button('deck', d.title, glyph, 'srs-deck');
      item.dataset.id = d.id;
      item.dataset.glyph = glyph;
      item.setAttribute('aria-current', String(d === deck));
      const n = getDueCards(d.cards, now).length;
      const badge = el('small', 'srs-badge', n);
      badge.setAttribute('aria-label', `待复习 ${n} 张`);
      item.append(badge);
      list.append(item);
    }
    const add = button('new-deck', '新建牌组', 'plus', 'srs-new-deck');
    add.disabled = state.decks.length >= MAX_DECKS;
    list.append(add);
    const streak = box('srs-streak', box('srs-streak-caption', icon('flame'), el('span', '', '连续学习')),
      box('srs-streak-value', el('strong', '', stats.streakDays), el('span', '', '天')), landscape());
    statusNode = el('span', '', statusText);
    side.append(box('srs-rail', brand(), el('h2', 'srs-caption', '我的牌组'), list, streak, box('srs-storage', icon('cloud'), statusNode)));
    if (deck) side.append(forecast(cards, now));
    return side;
  }

  function isDark() {
    if (state.theme !== 'auto') return state.theme === 'dark';
    const host = root.closest?.('[data-theme], .dark, .light');
    if (host) return ['dark', 'obsidian'].includes(host.dataset.theme) || host.classList.contains('dark');
    return !!win.matchMedia?.('(prefers-color-scheme: dark)').matches;
  }

  function header() {
    const title = box('srs-title', el('h1', '', deck?.title ?? '我的牌组'));
    if (deck) title.append(tool('settings', 'more', '重命名或删除牌组'));
    const controls = box('srs-controls', tool('shortcuts', 'keyboard', '快捷键'),
      tool('theme', isDark() ? 'sun' : 'moon', isDark() ? '切换浅色主题' : '切换深色主题'));
    const add = primary(deck ? 'new-card' : 'new-deck', deck ? '新增卡片' : '新建牌组', 'plus');
    if (deck?.cards.length >= MAX_CARDS) add.disabled = true;
    controls.append(el('span', 'srs-divider'), add);
    return box('srs-head', title, controls);
  }

  function metric(symbol, label, number) {
    return box('srs-metric', box(`srs-metric-icon srs-${symbol}`, icon(symbol)),
      box('srs-metric-copy', el('span', '', label), el('strong', '', number)));
  }

  function tagBar() {
    const labels = new Map([['all', '全部']]);
    for (const card of deck.cards) for (const tag of card.tags) {
      const key = tag.trim().toLowerCase();
      if (!labels.has(key)) labels.set(key, tag);
    }
    if (!labels.has(activeTag)) activeTag = 'all';
    tagStrip = box('srs-chips');
    tagStrip.setAttribute('role', 'group');
    tagStrip.setAttribute('aria-label', '标签筛选');
    for (const [key, label] of labels) {
      const chip = button('filter-tag', label, '', 'srs-chip');
      chip.dataset.tag = key;
      chip.setAttribute('aria-pressed', String(key === activeTag));
      if (key === activeTag) selectedChip = chip;
      tagStrip.append(chip);
    }
    return box('srs-filters', box('srs-filter-label', icon('tag'), el('span', '', '标签筛选')), tagStrip);
  }

  function toolbar() {
    const tabs = box('srs-tabs');
    for (const [id, name, symbol] of [['review', '复习', 'cards'], ['manage', '卡片管理', 'list']]) {
      const b = button(id, name, symbol);
      b.setAttribute('aria-pressed', String(tab === id));
      tabs.append(b);
    }
    const tools = box('srs-tools');
    if (tab === 'manage') {
      tools.append(button('import', '导入 Markdown', 'upload', 'srs-outline'), button('export', '导出', 'download', 'srs-outline'));
    } else if (queue.length) {
      const total = queue.length + done;
      const progress = el('progress', 'srs-progress');
      progress.max = total;
      progress.value = done + 1;
      progress.setAttribute('aria-label', '当前卡片序号');
      const shuffle = tool('shuffle', 'shuffle', '打乱剩余卡片');
      shuffle.disabled = queue.length < 2;
      tools.append(box('srs-counter', el('strong', '', done + 1), el('span', '', `/ ${total}`)), progress, shuffle);
    }
    return box('srs-toolbar', tabs, tools);
  }

  // Only code spans and fenced code are styled. Every user string is a text node.
  function content(text) {
    const body = box('srs-content');
    let fence = '', opening, block = [];
    for (const line of text.split('\n')) {
      if (fence) {
        if (fenceEnd(line, fence)) {
          body.append(el('pre', '', block.join('\n')));
          fence = ''; block = [];
        } else block.push(line);
      } else if ((fence = fenceStart(line))) {
        opening = line;
      } else {
        const row = el('span', 'srs-line');
        for (const [i, part] of line.split(/`([^`\n]+)`/g).entries()) {
          if (part) row.append(el(i % 2 ? 'code' : 'span', '', part));
        }
        body.append(row);
      }
    }
    if (fence) body.append(el('pre', '', [opening, ...block].join('\n')));
    return body;
  }

  function waves() {
    const wave = art('0 0 960 112', 'srs-waves');
    for (let i = 0; i < 16; i++) {
      const d = `M0 ${28+i*5.3} C175 ${-8+i*8} 230 ${156-i*2} 482 ${97+i*2} S785 ${-26+i*9} 960 ${39+i*3.7}`;
      wave.append(svg('path', { d, stroke: 'currentColor', fill: 'none', 'stroke-width': 1.15 }));
    }
    return wave;
  }

  function tags(card) {
    const list = box('srs-tags');
    for (const tag of card.tags) list.append(el('span', '', `# ${tag}`));
    return list;
  }

  function empty(message, hint) {
    return box('srs-empty', icon('check'), el('h2', '', message), el('p', '', hint));
  }

  function review(now, cards) {
    reviewArea = el('section', 'srs-review');
    reviewArea.setAttribute('aria-label', '复习区');
    reviewArea.tabIndex = 0;
    const card = queue[0];
    if (!card) {
      const next = cards.reduce((min, c) => Math.min(c.dueAt, min), Infinity);
      reviewArea.append(cards.length ? empty('本轮复习完成', `下次复习：${new Date(next).toLocaleString('zh-CN')}`)
        : empty('还没有卡片', '新增一张卡片，或在卡片管理中导入 Markdown。'));
      return reviewArea;
    }
    face = button('flip', '', '', 'srs-face');
    face.dataset.side = flipped ? 'answer' : 'question';
    const side = box('srs-side-label', el('strong', '', flipped ? 'A' : 'Q'), el('span', '', flipped ? '答案' : '问题'));
    face.append(waves(), box('srs-face-head', side, tags(card)), content(flipped ? card.answer : card.question));
    face.title = flipped ? '翻回问题' : '点击翻看答案';
    const actions = box('srs-review-actions');
    if (!flipped) {
      const reveal = primary('flip', '翻看答案', 'flip');
      reveal.append(el('kbd', '', 'Space'));
      actions.append(reveal);
    } else {
      for (const [i, name] of RATINGS.entries()) {
        const { intervalDays } = reviewCardSm2(card, i + 1, now);
        const b = button('rate', '', '', 'srs-rate');
        b.dataset.rating = i + 1;
        b.setAttribute('aria-label', `${name} (${i + 1})，${intervalLabel(intervalDays)}`);
        b.append(box('srs-rate-title', el('strong', '', name), el('kbd', '', i + 1)), el('small', '', intervalLabel(intervalDays)));
        actions.append(b);
      }
    }
    reviewArea.append(box('srs-stack', face), actions);
    return reviewArea;
  }

  function manager(now, cards) {
    const rows = box('srs-rows');
    const summary = activeTag === 'all' ? `全部卡片 · ${deck.cards.length} / ${MAX_CARDS}` : `筛选结果 · ${cards.length} / ${deck.cards.length}`;
    const heading = box('srs-row-title', el('h2', '', summary));
    rows.append(heading);
    if (pendingReset === deck) {
      resetFocus = button('cancel-reset', '取消', '', 'srs-outline');
      const confirm = box('srs-reset-confirm', el('p', '', `重置「${deck.title}」全部 ${deck.cards.length} 张卡片的进度？保留卡片内容和学习记录，所有卡片将立即到期。`),
        box('srs-reset-choices', resetFocus, button('confirm-reset', '确认重置', '', 'srs-danger')));
      confirm.setAttribute('role', 'group');
      confirm.setAttribute('aria-label', '确认重置牌组进度');
      rows.append(confirm);
    } else {
      resetFocus = button('reset-progress', '重置进度', 'reset', 'srs-reset');
      resetFocus.disabled = !deck.cards.length;
      heading.append(resetFocus);
    }
    if (!deck.cards.length) rows.append(empty('暂无卡片', '可以从 Markdown 导入，或点击「新增卡片」。'));
    for (const card of cards) {
      const edit = tool('edit', 'edit', '编辑卡片'), remove = tool('remove', 'trash', '删除卡片');
      edit.dataset.id = remove.dataset.id = card.id;
      const status = card.lastReviewedAt == null && !card.intervalDays ? '新卡' : card.dueAt <= now ? '待复习' : new Date(card.dueAt).toLocaleDateString('zh-CN');
      rows.append(box('srs-row', box('srs-row-copy', el('strong', '', card.question), el('span', '', card.answer)),
        el('small', 'srs-row-status', status), edit, remove));
    }
    return rows;
  }

  function render(focus = false) {
    if (disposed) return;
    const now = Date.now();
    deck = state.decks.find(d => d.id === state.activeDeckId);
    const scrollX = tagStrip?.scrollLeft ?? 0;
    const filters = deck ? tagBar() : null;
    const cards = filterCardsByTag(deck?.cards, activeTag);
    const stats = computeDeckStats(cards, now);
    const due = getDueCards(cards, now);
    const oldFirst = queue[0];
    queue = queue.filter(c => due.includes(c));
    for (const card of due) if (!queue.includes(card)) queue.push(card);
    if (queue[0] !== oldFirst) flipped = false;
    face = reviewArea = null;
    app.dataset.mode = isDark() ? 'dark' : 'light';
    const main = box('srs-main', header());
    if (deck) {
      main.append(box('srs-metrics', metric('clock', '今日待复习', stats.due), metric('layers', '新卡', stats.newCards),
        metric('award', '已掌握', stats.mastered), metric('chart', '平均 EF', stats.averageEaseFactor.toFixed(2))),
        filters, toolbar(), tab === 'review' ? review(now, cards) : manager(now, cards));
    } else main.append(empty('从一个牌组开始', '新建牌组后即可添加卡片。'));
    const deckStats = activeTag === 'all' ? stats : computeDeckStats(deck.cards, now);
    layout.replaceChildren(sidebar(now, deckStats, cards), main);
    if (tagStrip) tagStrip.scrollLeft = scrollX;
    if (focus) (face ?? reviewArea)?.focus({ preventScroll: true });

    // Refresh sleeping decks when their first card becomes due or the date rolls over.
    clearTimeout(dueTimer);
    let wake = new Date(now).setHours(24, 0, 0, 0);
    for (const d of state.decks) for (const card of d.cards) if (card.dueAt > now) wake = Math.min(wake, card.dueAt);
    dueTimer = setTimeout(() => render(!!reviewArea?.contains(doc.activeElement)), wake - now + 10);
    dueTimer.unref?.();
  }

  function field(name, label, value, rows = 0, max = MAX_TEXT) {
    const wrapper = el('label', 'srs-field');
    const input = el(rows ? 'textarea' : 'input');
    input.name = name;
    input.value = value;
    input.maxLength = max;
    if (rows) input.rows = rows;
    fields[name] = input;
    wrapper.append(el('span', '', label), input);
    return wrapper;
  }

  function preview() {
    clearTimeout(previewTimer);
    if (panel !== 'import') return;
    const md = fields.markdown.value;
    const parsed = parseMarkdownDeck(md);
    const available = MAX_CARDS - (fields.target.value === 'current' ? deck.cards.length : 0);
    const incoming = parsed.cards.slice(0, available);
    const summary = `解析成功 ${parsed.cards.length} 张 · 将导入 ${incoming.length} 张`;
    fields.preview.replaceChildren(el('strong', '', summary));
    if (md.trim()) {
      if (parsed.cards.length > available) parsed.warnings.push(`目标牌组空间不足，还将跳过 ${parsed.cards.length - available} 张。`);
      for (const warning of parsed.warnings) fields.preview.append(el('p', 'srs-warning', warning));
      for (const card of incoming.slice(0, 3)) fields.preview.append(el('p', 'srs-sample', `Q: ${card.question}`));
    }
    fields.submit.disabled = !incoming.length;
    return { incoming, title: parsed.title };
  }

  function closePanel() {
    clearTimeout(previewTimer);
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
    panel = '';
    fields = {};
    composing = false;
  }

  function openPanel(kind, card) {
    if (panel) closePanel();
    if (pendingReset) { pendingReset = null; render(); }
    panel = kind;
    fields = { card };
    const title = {
      'new-deck': '新建牌组', settings: '牌组设置', 'delete-deck': '删除牌组？',
      'new-card': '新增卡片', edit: '编辑卡片', remove: '删除卡片？',
      import: '导入 Markdown', export: '导出 Markdown', shortcuts: '复习快捷键',
    }[kind];
    dialog.setAttribute('aria-label', title);
    dialog.append(box('srs-dialog-head', el('h2', '', title), tool('close', 'close', '关闭')));
    const footer = box('srs-footer', button('close', '取消', '', 'srs-outline'));
    const submit = primary('submit', '保存');
    fields.submit = submit;
    if (kind === 'new-deck' || kind === 'settings') {
      dialog.append(field('title', '牌组名称', kind === 'settings' ? deck.title : '', 0, MAX_TITLE));
      if (kind === 'settings') footer.prepend(button('delete-deck', '删除牌组', 'trash', 'srs-danger-link'));
    } else if (kind === 'new-card' || kind === 'edit') {
      dialog.append(field('question', '问题', card?.question ?? '', 3), field('answer', '答案', card?.answer ?? '', 5),
        field('tags', '标签（可选，用逗号或空格分隔）', card?.tags.join(', ') ?? '', 0, 840));
    } else if (kind === 'delete-deck' || kind === 'remove') {
      dialog.append(el('p', 'srs-note', card ? `将删除「${card.question}」及其复习记录。`
        : `将删除「${deck.title}」中的 ${deck.cards.length} 张卡片及其复习记录。此操作无法撤销。`));
      submit.className = 'srs-btn srs-danger';
      submit.textContent = '确认删除';
    } else if (kind === 'import') {
      const target = el('select');
      for (const [value, label, disabled] of [
        ['current', `追加到「${deck.title}」`, deck.cards.length >= MAX_CARDS],
        ['new', '根据 Markdown 标题新建牌组', state.decks.length >= MAX_DECKS],
      ]) {
        const option = el('option', '', label);
        option.value = value;
        option.disabled = disabled;
        target.append(option);
      }
      target.value = deck.cards.length >= MAX_CARDS ? 'new' : 'current';
      fields.target = target;
      const wrapper = el('label', 'srs-field');
      wrapper.append(el('span', '', '导入位置'), target);
      fields.preview = box('srs-preview');
      fields.preview.setAttribute('aria-live', 'polite');
      dialog.append(wrapper, field('markdown', '粘贴 Markdown', '', 8, MAX_MARKDOWN + 1), fields.preview);
      fields.markdown.placeholder = '# 牌组标题\n\nQ: 问题\nA: 答案\nTags: 标签\n\n---';
      submit.textContent = '确认导入';
      preview();
    } else if (kind === 'export') {
      dialog.append(field('markdown', `${deck.cards.length} 张卡片 · 仅导出内容`, exportDeckToMarkdown(deck), 12));
      fields.markdown.readOnly = true;
      footer.replaceChildren(button('close', '关闭', '', 'srs-outline'));
      submit.replaceChildren(icon('copy'), el('span', '', '复制 Markdown'));
    } else if (kind === 'shortcuts') {
      dialog.append(el('p', 'srs-note', '点击卡片或用 Tab 聚焦复习区后使用：'));
      ['翻看答案 / 返回问题', ...RATINGS].forEach((label, i) => {
        dialog.append(box('srs-shortcut', el('span', '', label), el('kbd', '', i || 'Space')));
      });
      footer.replaceChildren();
      submit.textContent = '知道了';
    }
    fields.error = el('p', 'srs-error');
    fields.error.setAttribute('role', 'alert');
    footer.append(submit);
    dialog.append(fields.error, footer);
    dialog.showModal();
    (fields.title ?? fields.question ?? fields.markdown)?.focus();
  }

  async function copyMarkdown() {
    const input = fields.markdown;
    for (const getClipboard of [() => api.clipboard, () => win.navigator?.clipboard]) {
      try {
        const clipboard = getClipboard();
        if (!clipboard) continue;
        const copy = typeof clipboard === 'function' ? clipboard : clipboard.writeText ?? clipboard.copy;
        if (await copy.call(clipboard, input.value) === false) continue;
      } catch { continue; }
      if (disposed || fields.markdown !== input) return;
      closePanel();
      notify('Markdown 已复制');
      return;
    }
    if (disposed || fields.markdown !== input) return;
    input.select();
    fields.error.textContent = '已选中内容，请按 Ctrl+C 或 ⌘C 复制。';
  }

  function resetRound() {
    pendingReset = null;
    queue = [];
    flipped = false;
    done = 0;
  }

  function selectDeck(id) {
    state.activeDeckId = id;
    activeTag = 'all';
    tagStrip = null;
    resetRound();
  }

  function newDeck(title) {
    deck = { id: nextId(state.decks, 'deck'), title, cards: [] };
    state.decks.push(deck);
    selectDeck(deck.id);
    tab = 'manage';
  }

  function submitPanel() {
    const error = text => { fields.error.textContent = text; };
    if (panel === 'shortcuts') return closePanel();
    if (panel === 'export') return copyMarkdown();
    let message = '已保存';
    if (panel === 'new-deck' || panel === 'settings') {
      const title = fields.title.value.trim();
      if (!title || ['__proto__', 'prototype', 'constructor'].includes(title)) return error('请填写有效的牌组名称。');
      if (panel === 'new-deck') newDeck(title);
      else deck.title = title;
    } else if (panel === 'delete-deck') {
      state.decks = state.decks.filter(d => d !== deck);
      selectDeck(state.decks[0]?.id ?? null);
      message = '已删除牌组';
    } else if (panel === 'remove') {
      deck.cards = deck.cards.filter(c => c !== fields.card);
      message = '已删除卡片';
    } else if (panel === 'new-card' || panel === 'edit') {
      const question = fields.question.value.trim(), answer = fields.answer.value.trim();
      if (!question || !answer) return error('问题和答案均不能为空。');
      const card = createCard(fields.card?.id ?? nextId(deck.cards, 'card'), question, answer, fields.tags.value);
      if (fields.card) Object.assign(fields.card, { question, answer, tags: card.tags });
      else deck.cards.push(card);
    } else if (panel === 'import') {
      const { title, incoming } = preview();
      if (!incoming.length) return;
      if (fields.target.value === 'new') {
        if (state.decks.length >= MAX_DECKS) return error('已达到牌组数上限。');
        newDeck(title);
      }
      for (const card of incoming) deck.cards.push({ ...card, id: nextId(deck.cards, 'card') });
      message = `已导入 ${incoming.length} 张卡片`;
    }
    closePanel();
    resetRound();
    const saved = save();
    render();
    if (saved) notify(message);
  }

  function rate(rating) {
    if (tab !== 'review' || !flipped || !queue.length) return;
    const card = queue.shift();
    deck.cards[deck.cards.indexOf(card)] = reviewCardSm2(card, rating, Date.now());
    done++;
    flipped = false;
    save();
    render(true);
  }

  function flip() {
    if (tab !== 'review' || !queue.length) return;
    flipped = !flipped;
    render(true);
  }

  function click(event) {
    const b = event.target.closest?.('button[data-action]');
    if (!b || b.disabled || !app.contains(b) || (panel && !dialog.contains(b))) return;
    const { action, id, rating } = b.dataset;
    switch (action) {
      case 'close': return closePanel();
      case 'submit': return submitPanel();
      case 'deck':
        selectDeck(id);
        save();
        return render();
      case 'filter-tag':
        if (activeTag === b.dataset.tag) return;
        activeTag = b.dataset.tag;
        resetRound();
        render();
        return selectedChip.focus({ preventScroll: true });
      case 'reset-progress': case 'cancel-reset':
        pendingReset = action === 'reset-progress' ? deck : null;
        render();
        return resetFocus.focus();
      case 'confirm-reset': {
        if (tab !== 'manage' || !deck || pendingReset !== deck) return;
        deck.cards = deck.cards.map(card => ({ ...card, ...INITIAL_SCHEDULE }));
        resetRound();
        const saved = save();
        render();
        resetFocus.focus();
        if (saved) notify('已重置整副牌组的复习进度');
        return;
      }
      case 'theme':
        state.theme = isDark() ? 'light' : 'dark';
        save();
        return render();
      case 'manage': case 'review':
        pendingReset = null;
        tab = action;
        flipped = false;
        return render(tab === 'review');
      case 'flip': return flip();
      case 'rate': return rate(Number(rating));
      case 'shuffle': {
        for (let i = queue.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [queue[i], queue[j]] = [queue[j], queue[i]];
        }
        flipped = false;
        return render(true);
      }
      default: openPanel(action, deck?.cards.find(card => card.id === id));
    }
  }

  function keydown(event) {
    if (panel || composing || event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !reviewArea || !queue.length ||
        !reviewArea.contains(doc.activeElement) || !reviewArea.contains(event.target) ||
        event.target.closest?.('input,textarea,select,[contenteditable]')) return;
    const space = event.key === ' ' || event.code === 'Space';
    if (!space && !(flipped && /^[1-4]$/.test(event.key))) return;
    event.preventDefault();
    if (event.repeat) return;
    if (space) flip();
    else rate(Number(event.key));
  }

  function input() {
    if (panel !== 'import') return;
    clearTimeout(previewTimer);
    if (fields.markdown.value.length < 10_000) preview();
    else {
      fields.submit.disabled = true;
      previewTimer = setTimeout(preview, 160);
    }
  }

  const listeners = {
    click, keydown, input,
    compositionstart: () => { composing = true; },
    compositionend: () => { composing = false; },
  };
  const cancel = event => { event.preventDefault(); closePanel(); };
  for (const [type, listener] of Object.entries(listeners)) app.addEventListener(type, listener);
  dialog.addEventListener('cancel', cancel);
  layout.append(el('p', 'srs-note', '正在载入牌组…'));
  const write = connectStore(api, root, initial => {
    if (disposed) return;
    state = initial;
    render();
  }, storageStatus);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const [type, listener] of Object.entries(listeners)) app.removeEventListener(type, listener);
      dialog.removeEventListener('cancel', cancel);
      closePanel();
      clearTimeout(toastTimer);
      clearTimeout(dueTimer);
      app.remove();
      release();
    },
  };
}
