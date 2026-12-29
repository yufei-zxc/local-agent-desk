import {
  DECK_LABELS, buildCheatsheetMarkdown, buildDualPlatformMarkdown, formatKeyCombo,
  isMac, keysFor, matchPressedKeys, pickQuizCandidate, searchShortcuts,
} from './shortcut-core.mjs';
import { injectShortcutStyles } from './shortcut-styles.mjs';

const storageKey = 'keyboard-shortcut-deck:v1';
const memory = new WeakMap();

// Prefer the host's object store. Web Storage uses JSON; the last tier is per document.
function preferenceStore(api, doc) {
  let tier = 0;
  function access(snapshot) {
    const fallback = () => {
      tier++;
      return access(snapshot);
    };
    if (tier >= 2) {
      if (!snapshot) return memory.get(doc);
      memory.set(doc, snapshot);
      return;
    }
    try {
      const store = tier === 0 ? api.storage : (doc.defaultView ?? globalThis).localStorage;
      if (!store) return fallback();
      let result;
      if (typeof store.get === 'function' && typeof store.set === 'function') {
        result = snapshot ? store.set(storageKey, snapshot) : store.get(storageKey);
      } else {
        result = snapshot ? store.setItem(storageKey, JSON.stringify(snapshot)) : store.getItem(storageKey);
      }
      return result?.then ? Promise.resolve(result).catch(fallback) : result;
    } catch {
      return fallback();
    }
  }
  // Serialize async writes without delaying synchronous stores or losing a final write on dispose.
  let pending;
  return {
    load(apply) {
      const value = access();
      if (value?.then) pending = value.then(apply);
      else apply(value);
    },
    save(snapshot) {
      const write = () => access(snapshot);
      pending = pending?.then ? pending.then(write) : write();
    },
  };
}

async function copyText(api, doc, text) {
  for (const source of [() => api.clipboard, () => (doc.defaultView ?? globalThis).navigator?.clipboard]) {
    try {
      const clipboard = source();
      if (typeof clipboard === 'function') await clipboard.call(api, text);
      else if (clipboard?.writeText) await clipboard.writeText(text);
      else continue;
      return true;
    } catch { /* Try the next clipboard or let the user select the text. */ }
  }
  return false;
}

const paths = {
  keyboard: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12.3h.2M10 12.3h.2M14 12.3h.2M18 12.3h.2M8 15.7h8',
  export: 'M12 3v12m-4.5-4.5L12 15l4.5-4.5M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4',
  columns: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm7 0v16M3 9h18',
  star: 'm12 2.5 2.96 6.03 6.66.96-4.81 4.69 1.14 6.61L12 17.67l-5.95 3.12 1.14-6.61-4.81-4.69 6.66-.96Z',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2 5.5 5 5',
  shuffle: 'M3 6h2.6c5.4 0 7.4 12 12.8 12H21m-3.5-3.5L21 18l-3.5 3.5M3 18h2.6c1.7 0 3.1-1.2 4.4-2.9m4-6.2C15.3 7.2 16.7 6 18.4 6H21m-3.5-3.5L21 6l-3.5 3.5',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  shift: 'M12 2 2 13h5v8h10v-8h5Z',
  close: 'm6 6 12 12M6 18 18 6',
  eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  all: 'M3 4.5A1.5 1.5 0 0 1 4.5 3H10v7H3ZM14 3h5.5A1.5 1.5 0 0 1 21 4.5V10h-7ZM3 14h7v7H4.5A1.5 1.5 0 0 1 3 19.5ZM14 14h7v5.5a1.5 1.5 0 0 1-1.5 1.5H14Z',
  browser: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c6 5.5 6 14.5 0 20-6-5.5-6-14.5 0-20Z',
  windows: 'M4 3.5h16A1.5 1.5 0 0 1 21.5 5v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 15V5A1.5 1.5 0 0 1 4 3.5ZM12 16.5v4m-4 0h8',
  markdown: 'M2 5h20v14H2Zm3.5 10V9l3 3.5 3-3.5v6m5-6v6m-2-2 2 2 2-2',
  'git-cli': 'M5 8.5 12 1.5 22.5 12 12 22.5 1.5 12 5 8.5ZM7.5 6l8.5 8.5M12 11v6m1-7a1 1 0 1 1-2 0 1 1 0 1 1 2 0Zm4.5 4.5a1 1 0 1 1-2 0 1 1 0 1 1 2 0ZM13 17a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z',
};
const filledPaths = {
  win: 'M2 3h9.3v8.3H2ZM12.7 3H22v8.3h-9.3ZM2 12.7h9.3V21H2ZM12.7 12.7H22V21h-9.3Z',
  mac: 'M17.1 1a5.4 5.4 0 0 1-4.9 5.6c-.3-2.7 2-5.3 4.9-5.6ZM20.5 8.4c-3.6 2.1-3.3 7.1.7 8.6-.7 2.2-2.7 5.9-4.9 5.9-1.6 0-2.2-1-4-1-1.9 0-2.6 1-4 1-2.7 0-5.9-5.6-5.9-10.1C2.4 9.3 4.6 6.6 8 6.6c1.7 0 3 1.1 4.2 1.1 1.4 0 2.5-1.2 4.6-1.2 1.4 0 2.8.6 3.7 1.9Z',
  vscode: 'm17.5 1 5 2.1v17.8l-5 2.1-10.4-9L3 17.2l-2-1.1V8l2-1.1L7.1 10ZM17 7l-6.6 5 6.6 5ZM3 9.5v5L5.5 12Z',
  'vim-basic': 'M12 1 23 12 12 23 1 12ZM4 6l2.4 2L8 18h2.8L19 6h-5l1 1.6-4.5 7L9.3 7.5 11 6Z',
};

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const releaseStyles = injectShortcutStyles(doc);
  const store = preferenceStore(api, doc);
  const listeners = [];
  let disposed = false;
  // Preserve edits made before an asynchronous host has supplied existing preferences.
  let earlyEdits = new Set();
  let platform = 'win';
  let deck = 'all';
  const favorites = new Set();
  let onlyFavorites = false;
  let visible = [];
  let question = null;
  let typed = '';
  let toastTimer;

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = `ksd-${className}`;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name, size = 18) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('data-icon', name);
    svg.setAttribute('fill', filledPaths[name] ? 'currentColor' : 'none');
    svg.setAttribute('stroke', filledPaths[name] ? 'none' : 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', filledPaths[name] ?? paths[name]);
    path.setAttribute('fill-rule', 'evenodd');
    svg.append(path);
    return svg;
  }

  function on(node, event, handler) {
    node.addEventListener(event, handler);
    listeners.push(() => node.removeEventListener(event, handler));
  }

  function button(className, label, glyph, handler) {
    const node = el('button', className);
    node.type = 'button';
    if (glyph) node.append(icon(glyph));
    if (label) node.append(el('span', '', label));
    on(node, 'click', handler);
    return node;
  }

  function keycaps(entry) {
    const box = el('div', 'keys');
    const keys = keysFor(entry, platform);
    box.setAttribute('aria-label', keys.join(' + '));
    formatKeyCombo(keys, platform).forEach((key, index) => {
      if (index) box.append(el('span', 'plus', '+'));
      const cap = el('kbd', entry.kind === 'literal' ? 'literal' : 'key', key);
      cap.title = keys[index];
      box.append(cap);
    });
    return box;
  }

  const shell = el('section', 'shell');
  shell.setAttribute('aria-label', '快捷键卡组');
  const page = el('div', 'page');
  const header = el('header', 'header');
  const logo = el('span', 'logo');
  logo.append(icon('keyboard', 27));
  const title = el('h2', 'title', '快捷键卡组');
  const platformPicker = el('div', 'platforms');
  platformPicker.setAttribute('role', 'group');
  platformPicker.setAttribute('aria-label', '平台');
  for (const [id, name] of [['win', 'Windows'], ['mac', 'macOS']]) {
    const item = button('platform', name, id, () => {
      if (platform === id) return;
      platform = id;
      save('platform');
      render();
    });
    item.dataset.platform = id;
    platformPicker.append(item);
  }
  const exports = el('div', 'exports');
  const exportButton = button('button', '导出 Markdown', 'export', () => exportMarkdown(false));
  exportButton.title = '将当前列表复制为 Markdown 表格';
  exportButton.dataset.action = 'export';
  const dualButton = button('button', '导出双平台 MD', 'columns', () => exportMarkdown(true));
  dualButton.title = '将当前列表复制为 Windows 与 macOS 并排对照表';
  dualButton.dataset.action = 'export-dual';
  exports.append(exportButton, dualButton);
  header.append(logo, title, platformPicker, exports);

  let exportTrigger;
  const manual = el('section', 'manual');
  const output = el('textarea', 'output');
  output.readOnly = true;
  output.setAttribute('aria-label', 'Markdown 速查卡');
  const closeOutput = button('button', '关闭', 'close', () => {
    manual.hidden = true;
    exportTrigger.focus();
  });
  manual.append(el('span', '', '无法写入剪贴板，请手动复制下方的 Markdown。'), closeOutput, output);
  manual.hidden = true;
  const toast = el('div', 'toast');
  toast.hidden = true;
  toast.setAttribute('role', 'status');

  const practice = el('section', 'practice');
  practice.setAttribute('aria-label', '随机抽考');
  const score = { correct: 0, attempts: 0, streak: 0 };
  const stats = el('div', 'stats');
  stats.setAttribute('role', 'status');
  stats.setAttribute('aria-label', '本轮练习统计');
  const counters = {};
  for (const [key, label] of Object.entries({ correct: '正确', attempts: '尝试', streak: '连对' })) {
    const badge = el('span', 'badge');
    counters[key] = el('strong', '', '0');
    counters[key].dataset.stat = key;
    badge.append(el('span', '', label), counters[key]);
    stats.append(badge);
  }

  function record(result) {
    if (result !== 'reveal') score.attempts++;
    if (result === 'correct') {
      score.correct++;
      score.streak++;
    } else score.streak = 0;
    for (const key of Object.keys(score)) counters[key].textContent = String(score[key]);
  }

  const intro = el('div', 'intro');
  const introHeading = el('div', 'practice-heading');
  const introTitle = el('h3', 'intro-title');
  introTitle.append(icon('shuffle', 23), el('span', '', '随机抽考'));
  introHeading.append(introTitle, stats);
  const start = button('primary', '开始练习', null, nextQuestion);
  start.append(icon('arrow', 17));
  start.dataset.action = 'start';
  intro.append(introHeading, el('p', 'intro-text', '从当前卡组随机抽取一张卡片，试试你的肌肉记忆。'), start);
  const art = el('div', 'art');
  art.setAttribute('aria-hidden', 'true');
  const ctrlCap = el('span', 'cap-ctrl');
  const shiftCap = el('span', 'cap-shift');
  shiftCap.append(icon('shift', 25), el('span', '', 'Shift'));
  art.append(ctrlCap, el('span', 'art-plus', '+'), shiftCap, el('span', 'art-plus', '+'), el('span', 'cap-p', 'P'));
  intro.append(art);

  const quiz = el('div', 'quiz');
  const capture = el('div', 'capture');
  capture.tabIndex = 0;
  capture.setAttribute('role', 'group');
  capture.setAttribute('aria-label', '练习卡，聚焦时接收按键，按 Esc 退出');
  const context = el('div', 'context');
  const quizHeading = el('div', 'practice-heading');
  quizHeading.append(context);
  const task = el('h3', 'task');
  const feedback = el('div', 'feedback');
  feedback.setAttribute('role', 'status');
  capture.append(quizHeading, task, feedback);
  const controls = el('div', 'controls');
  const reveal = button('button', '查看答案', 'eye', () => answer(false));
  const next = button('primary', '下一题', null, nextQuestion);
  next.append(icon('arrow', 17));
  const exit = button('icon-button', '', 'close', () => endPractice(true));
  exit.setAttribute('aria-label', '结束练习');
  exit.title = '结束练习';
  controls.append(reveal, next, exit);
  quiz.append(capture, controls);
  practice.append(intro, quiz);
  on(capture, 'keydown', checkAnswer);
  on(capture, 'blur', () => {
    if (question) feedback.textContent = '练习已暂停，点击此处继续';
  });
  function prompt() {
    if (!question) return;
    if (typed) feedback.textContent = `继续输入：${typed}▏`;
    else if (question.kind === 'literal') feedback.textContent = '请逐字输入，区分大小写 · ' + question.summary;
    else if (question.deck === 'windows' || question.deck === 'browser') feedback.textContent = '系统或浏览器可能优先响应，可直接查看答案。';
    else feedback.textContent = '请按下对应的快捷键，或点击「查看答案」';
  }
  on(capture, 'focus', prompt);

  const tools = el('div', 'tools');
  const searchBox = el('label', 'search');
  const search = el('input');
  search.type = 'search';
  search.placeholder = '搜索快捷键、功能或标签…';
  search.setAttribute('aria-label', '搜索快捷键、功能或标签');
  searchBox.append(icon('search', 20), search);
  on(search, 'input', render);
  const filter = button('button', '仅看收藏', 'star', () => {
    onlyFavorites = !onlyFavorites;
    render();
  });
  filter.dataset.action = 'favorites';
  const favoriteCount = el('span', 'favorite-count');
  filter.append(favoriteCount);
  tools.append(searchBox, filter);
  const categories = el('div', 'categories');
  const tabs = el('div', 'tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', '卡组筛选');
  for (const [id, name] of Object.entries({ all: '全部', ...DECK_LABELS })) {
    const tab = button('tab', name, id, () => {
      if (id === deck) return;
      deck = id;
      save('deck');
      render();
    });
    tab.dataset.deck = id;
    tabs.append(tab);
  }
  const count = el('span', 'count');
  count.setAttribute('role', 'status');
  categories.append(tabs, count);
  const grid = el('div', 'grid');
  const empty = el('div', 'empty');
  const emptyText = el('p');
  empty.append(icon('search', 28), emptyText, button('button', '重置筛选', null, () => {
    search.value = '';
    onlyFavorites = false;
    deck = 'all';
    save('deck');
    render();
    search.focus();
  }));

  function cardFor(entry) {
    const card = el('article', 'card');
    card.dataset.id = entry.id;
    const star = button('icon-button', '', 'star', () => {
      if (favorites.has(entry.id)) favorites.delete(entry.id);
      else favorites.add(entry.id);
      save(entry.id);
      mark();
      updateFavorites();
      if (onlyFavorites) render();
    });
    star.dataset.favorite = entry.id;
    function mark() {
      const selected = favorites.has(entry.id);
      star.setAttribute('aria-pressed', String(selected));
      star.title = selected ? '取消收藏' : '收藏';
      star.setAttribute('aria-label', `${star.title}：${entry.title}`);
    }
    const bottom = el('div', 'card-bottom');
    const label = el('span', 'label');
    label.append(icon(entry.deck, 16), el('span', '', DECK_LABELS[entry.deck]));
    card.append(el('h3', 'card-title', entry.title), star, el('p', 'summary', entry.summary), bottom);
    let lastPlatform;
    return () => {
      mark();
      if (platform !== lastPlatform) {
        bottom.replaceChildren(keycaps(entry), label);
        lastPlatform = platform;
      }
      return card;
    };
  }
  const cards = new Map(searchShortcuts().map(entry => [entry.id, cardFor(entry)]));

  function updateFavorites() {
    filter.setAttribute('aria-pressed', String(onlyFavorites));
    favoriteCount.textContent = String(favorites.size);
    favoriteCount.hidden = !favorites.size;
  }

  function render() {
    endPractice(false);
    manual.hidden = true;
    ctrlCap.textContent = platform === 'mac' ? '⌘' : 'Ctrl';
    for (const option of platformPicker.children) {
      option.setAttribute('aria-pressed', String(option.dataset.platform === platform));
    }
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.dataset.deck === deck));
    updateFavorites();
    visible = searchShortcuts(search.value, deck, platform).filter(entry => !onlyFavorites || favorites.has(entry.id));
    count.textContent = `共 ${visible.length} 张卡片`;
    grid.replaceChildren(...visible.map(entry => cards.get(entry.id)()));
    empty.hidden = visible.length > 0;
    emptyText.textContent = onlyFavorites && !favorites.size ? '还没有收藏，点击卡片上的星标即可加入。' : '没有匹配的快捷键，请试试其他关键词或分组。';
    start.disabled = exportButton.disabled = dualButton.disabled = !visible.length;
  }

  function save(field) {
    if (earlyEdits) {
      earlyEdits.add(field);
      return;
    }
    store.save({ platform, deck, favorites: [...favorites] });
  }

  function nextQuestion() {
    question = pickQuizCandidate(visible, task.dataset.id);
    if (!question) return;
    typed = '';
    task.dataset.id = question.id;
    task.textContent = question.title;
    context.textContent = `随机抽考 · ${DECK_LABELS[question.deck]} · ${platform === 'mac' ? 'macOS' : 'Windows'}`;
    if (stats.parentNode !== quizHeading) quizHeading.append(stats);
    intro.hidden = true;
    quiz.hidden = reveal.hidden = false;
    capture.tabIndex = 0;
    prompt();
    capture.focus();
  }

  function answer(correct) {
    if (!question) return;
    record(correct ? 'correct' : 'reveal');
    feedback.replaceChildren(el('strong', '', correct ? '回答正确！' : '参考答案'), keycaps(question));
    question = null;
    capture.tabIndex = -1;
    reveal.hidden = true;
    next.focus();
  }

  function endPractice(restoreFocus) {
    question = null;
    typed = '';
    quiz.hidden = true;
    if (stats.parentNode !== introHeading) introHeading.append(stats);
    intro.hidden = false;
    if (restoreFocus) start.focus();
  }

  function checkAnswer(event) {
    // No document/window listeners. Verify actual focus as well as the event target.
    if (!question || event.target !== capture || event.isComposing) return;
    if (capture.getRootNode().activeElement !== capture || doc.hasFocus?.() === false) return;
    const key = event.key;
    if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(key)) return;
    if (key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey) return endPractice(true);
    const expected = keysFor(question, platform);
    if (question.kind === 'chord') {
      if (matchPressedKeys(event, expected, platform)) answer(true);
      else {
        record('wrong');
        feedback.textContent = '还差一点，请再试一次或查看答案。';
      }
      return;
    }
    if (key === 'Backspace') typed = typed.slice(0, -1);
    else if (key?.length === 1 && !event.ctrlKey && !event.metaKey) typed += key;
    else return;
    if (typed === expected[0]) answer(true);
    else if (expected[0].startsWith(typed)) prompt();
    else {
      record('wrong');
      typed = '';
      feedback.textContent = '输入不匹配，请从头再试。' + question.summary;
    }
  }

  async function exportMarkdown(dual) {
    if (!visible.length) return;
    const total = visible.length;
    const text = dual ? buildDualPlatformMarkdown(visible) : buildCheatsheetMarkdown(visible, platform);
    const copied = await copyText(api, doc, text);
    if (disposed) return;
    if (!copied) {
      exportTrigger = dual ? dualButton : exportButton;
      output.value = text;
      manual.hidden = false;
      output.focus();
      output.select();
      return;
    }
    manual.hidden = true;
    const message = `已复制 ${total} 张卡片的${dual ? '双平台' : ''} Markdown 速查表`;
    if (typeof api.toast === 'function') api.toast(message);
    else if (api.toast?.success) api.toast.success(message);
    else {
      toast.textContent = message;
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.hidden = true; }, 2400);
    }
  }

  page.append(header, manual, practice, tools, categories, grid, empty, toast);
  shell.append(page);
  root.append(shell);
  render();
  store.load(value => {
    const edited = earlyEdits;
    earlyEdits = null;
    if (disposed && !edited.size) return;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch { value = null; }
    }
    if (value && typeof value === 'object') {
      if (!edited.has('platform')) platform = isMac(value.platform) ? 'mac' : 'win';
      if (!edited.has('deck') && Object.hasOwn(DECK_LABELS, value.deck)) deck = value.deck;
      if (Array.isArray(value.favorites)) {
        for (const id of value.favorites) if (cards.has(id) && !edited.has(id)) favorites.add(id);
      }
      if (!disposed) render();
    }
    if (edited.size) save();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(toastTimer);
      for (const off of listeners.splice(0)) off();
      shell.remove();
      releaseStyles();
    },
  };
}
