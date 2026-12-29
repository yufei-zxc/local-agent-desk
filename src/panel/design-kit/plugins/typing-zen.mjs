import {
  CUSTOM_LIMIT, computeStats, deserializeRecords, evaluateInput, formatDuration,
  formatHistorySummary, getBestStats, normalizeCustomPassage, pickPassage,
  recordRun, serializeRecords, speedUnit,
} from './typing-core.mjs';
import { injectTypingStyles } from './typing-styles.mjs';

const CATEGORIES = { zh: '中文短句', en: '英文名言', code: '代码片段', prompt: '绘画提示词' };
const STORAGE_KEY = 'typing-zen:records:v1';
const memory = new Map();

function createStorage(api, win) {
  // 浏览器可能在访问 localStorage 属性时就抛错，因此按需取用每一层。
  const sources = [() => api.storage, () => win.localStorage, () => memory];
  async function access(value) {
    for (const [index, source] of sources.entries()) {
      if (!source) continue;
      try {
        const store = source();
        if (!store) continue;
        const get = store.getItem ?? store.get;
        const set = store.setItem ?? store.set;
        if (typeof get !== 'function' || typeof set !== 'function') continue;
        if (value === undefined) {
          const raw = await get.call(store, STORAGE_KEY);
          if (raw != null) return deserializeRecords(raw);
        } else {
          await set.call(store, STORAGE_KEY, value);
          return;
        }
      } catch {
        // 后续写入也跳过无法读取的层，确保下次还能读到这次的成绩。
        sources[index] = null;
      }
    }
    return {};
  }
  return { read: () => access(), write: records => access(serializeRecords(records)) };
}

const icons = {
  zen: 'M19 5C14 0 3 3 2 12C1 23 16 26 21 17C25 10 18 3 12 5C18 5 22 11 19 16C15 23 5 20 5 12C5 5 14 2 19 5ZM5 20C9 25 21 23 23 13C23 22 12 27 5 20Z',
  history: 'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v6l3 2',
  moon: 'M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  zh: 'M11 2l2 3M3 7h18M8 7c1 7 6 11 13 14M17 7C15 14 10 19 3 21',
  en: 'M2 19L8 5l6 14M4 14h8m9 5v-8m0 4a3.5 4 0 1 1-7 0 3.5 4 0 1 1 7 0',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  prompt: 'M10 4Q10 12 2 13 10 14 10 22 11 14 18 13 11 12 10 4ZM19 2v6m-3-3h6',
  edit: 'M4 15L16 3l5 5L9 20l-6 1Z M13 6l5 5M13 21h8',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  speed: 'M3 18a10 10 0 1 1 18 0H3ZM12 14l5-6M13 14a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  accuracy: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 12h.01',
  progress: 'M4 20v-5m6 5V9m6 11V5m5 15H2',
  streak: 'M14 2L4 14h7l-1 8 10-12h-7Z',
  trophy: 'M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7m11-7h4q0 7-5 7m-5 3v5m-5 1h10',
  keyboard: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  restart: 'M3 4v6h6M3 10a9 9 0 1 1 2 8',
  next: 'M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2q2 0 4-3m6-6q1-3 4-3h2m-3-3 3 3-3 3',
};

function svg(doc, name, attributes) {
  const node = doc.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function landscape(doc) {
  const scene = svg(doc, 'svg', {
    class: 'tz-landscape', viewBox: '0 0 1000 180', 'aria-hidden': 'true',
    preserveAspectRatio: 'xMidYMax slice', fill: 'currentColor',
  });
  const path = (d, opacity, transform = '') => scene.append(svg(doc, 'path', { d, opacity, transform }));
  // 日轮、远山、近岸和水纹，使用同一套轮廓随主题换色。
  scene.append(svg(doc, 'circle', { class: 'tz-sun', cx: 794, cy: 67, r: 30 }));
  path('M0 32L32 39 62 55 90 48 138 70 170 67 194 76 221 69 238 72 262 84 280 82 322 99 362 96 386 106 418 103 457 115 511 111 540 115 620 98 667 101 708 86 757 94 801 80 858 71 882 56 911 63 954 40 970 42 1000 29V136H0Z', 0.06);
  path('M0 69Q42 59 66 71T120 82L147 93 201 89 230 96 253 96 304 116 344 114Q384 115 414 127L476 131H0ZM1000 46L974 54 945 52 925 66 896 62 867 77 843 79 802 94 771 99 747 97Q704 113 657 113L581 130H1000Z', 0.09);
  path('M0 54Q24 56 56 76L93 84 125 98 172 105 184 111 234 117 300 132 371 140H0ZM1000 81L946 88 930 94 890 92 846 108 811 112 786 124 684 139H1000Z', 0.12);
  path('M0 91L33 98 52 97 77 105 105 111 123 122 187 133 221 144 303 153H0ZM1000 96Q953 98 924 113L882 122 860 133 833 135 769 147H1000Z', 0.17);
  path('M0 125Q62 128 107 149L216 166 0 176ZM1000 128Q942 134 903 150L849 158 770 163 1000 175Z', 0.21);
  const pine = 'M0 0L-4 11-2 10-8 19-4 18-12 29-6 27-14 38-7 36-17 48-2 45-2 55H2V45L16 47 8 36 13 37 5 26 10 28 4 18 7 19 2 10 4 11Z';
  for (const [x, y, scale] of [[21, 63, 1.3], [52, 91, 0.86], [67, 112, 0.53], [102, 119, 0.58], [926, 121, 0.43], [945, 100, 0.76], [976, 109, 0.48]]) {
    path(pine, 0.28, `translate(${x} ${y}) scale(${scale})`);
  }
  path('M160 157l233-2-141 4ZM297 147l99-3 35 2ZM387 165l146-1-68 3ZM609 156l175-3-33 3ZM635 146l62-2 55 1ZM486 137l96-2 48 2ZM87 175l186-2-75 4ZM715 174l183-2-58 4Z', 0.13);
  path('M639 57q7-2 11 2 1-6 11-8-8 4-10 11-5-4-12-5ZM678 35q8 0 12 4 3-7 14-8-10 3-13 11-5-5-13-7ZM702 62q6-1 9 2 1-4 8-6-6 4-7 9-5-5-10-5Z', 0.65);
  return scene;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const storage = createStorage(api, win);
  const cleanups = [injectTypingStyles(doc)];
  function listen(node, type, handler) {
    node.addEventListener(type, handler);
    cleanups.push(() => node.removeEventListener(type, handler));
  }
  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }
  function icon(name) {
    const node = svg(doc, 'svg', { class: 'tz-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    node.append(svg(doc, 'path', { d: icons[name] }));
    return node;
  }
  function button(className, symbol, label) {
    const node = el('button', className, icon(symbol), label);
    node.type = 'button';
    return node;
  }

  const historyButton = el('summary', '', icon('history'), '最近成绩');
  const historyBody = el('div', 'tz-history-body');
  const history = el('details', 'tz-history', historyButton, historyBody);
  const theme = button('tz-theme', 'moon', '');
  const header = el('header', 'tz-header',
    el('div', 'tz-brand', icon('zen'), el('div', '', '禅意打字', el('small', '', 'TYPING ZEN'))),
    history, theme);

  const categories = el('div', 'tz-categories');
  categories.setAttribute('role', 'group');
  categories.setAttribute('aria-label', '练习分类');
  for (const [id, label] of Object.entries(CATEGORIES)) {
    const tab = button('tz-category', id, label);
    tab.dataset.category = id;
    listen(tab, 'click', () => reset(id, pickPassage(id, Math.random, target)));
    categories.append(tab);
  }
  const customButton = el('summary', '', icon('edit'), '自定义句子');
  const draft = el('textarea', 'tz-draft');
  draft.rows = 3;
  draft.placeholder = '粘贴提示词或台词，换行将合并为空格';
  draft.setAttribute('aria-label', '自定义练习文本');
  draft.spellcheck = false;
  const count = el('small', 'tz-count');
  const startCustom = button('tz-start tz-primary', 'keyboard', '开始练习');
  const custom = el('details', 'tz-custom', customButton,
    el('div', 'tz-custom-body', draft, el('div', 'tz-draft-actions', count, startCustom)));
  const clock = el('span', '', '00:00');
  const toolbar = el('div', 'tz-toolbar', categories, custom, el('div', 'tz-time', icon('clock'), clock));

  const metrics = el('dl', 'tz-metrics');
  function metric(symbol, label, suffix = '') {
    const value = el('span');
    const unit = el('small', '', suffix);
    metrics.append(el('div', '', el('dt', '', icon(symbol), label), el('dd', '', value, unit)));
    return { value, unit };
  }
  const speed = metric('speed', '打字速度');
  const accuracy = metric('accuracy', '正确率', '%');
  const progress = metric('progress', '进度', '%');
  const streak = metric('streak', '连击');
  const best = metric('trophy', '历史最佳');
  const bar = el('div', 'tz-fill');
  const passage = el('div', 'tz-passage');
  const input = el('input', 'tz-input');
  input.type = 'text';
  input.placeholder = '点击这里，开始输入';
  input.setAttribute('aria-label', '输入上方短句');
  input.setAttribute('autocorrect', 'off');
  input.autocomplete = 'off';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  const feedback = el('div', 'tz-feedback');
  const field = el('label', 'tz-field', icon('keyboard'), input, feedback);
  const result = el('div', 'tz-result');
  result.setAttribute('role', 'status');
  const practice = el('div', 'tz-practice', landscape(doc), passage, field, result);
  const card = el('div', 'tz-card', metrics, el('div', 'tz-track', bar), practice);
  const restart = button('tz-action', 'restart', '重来');
  const next = button('tz-action tz-primary', 'next', '换一句');
  const actions = el('div', 'tz-actions', restart, next);
  const app = el('section', 'typing-zen', el('div', 'tz-wrap', header, toolbar, card, actions));
  app.setAttribute('aria-label', '禅意打字暖手器');
  app.lang = 'zh-CN';
  root.append(app);

  let category, target, letters, committed, startedAt, timer;
  let composing = false;
  let disposed = false;
  let records = {};

  function renderRecords() {
    const peak = getBestStats(records, category);
    best.value.textContent = peak?.[speedUnit(category)] ?? '—';
    const summaries = formatHistorySummary(records, category);
    const name = CATEGORIES[category] ?? '自定义句子';
    historyBody.replaceChildren(el('strong', '', `${name} · 最近 ${summaries.length} 次`));
    if (!summaries.length) {
      historyBody.append(el('p', '', '完成第一句后，成绩会出现在这里。'));
      return;
    }
    const list = el('ol', 'tz-runs');
    summaries.forEach((summary, index) => {
      const run = records[category].history[index];
      const row = el('li', 'tz-run', el('span', '', summary));
      // 旧存档未保存徽章时，只标出时间和速度都能与最佳纪录对应的一次。
      const isBest = run.timestamp != null && run.timestamp === peak?.timestamp && run.cpm === peak.cpm;
      if (run.isRecord ?? isBest) row.append(el('span', 'tz-badge', '新纪录'));
      list.append(row);
    });
    historyBody.append(list);
  }

  // 可在异步存档载入期间练习。按完成顺序合并、写回，避免旧写入覆盖新成绩。
  let saving = storage.read().then(saved => {
    records = saved;
    if (!disposed) renderRecords();
  });

  function stopTimer() {
    win.clearInterval(timer);
    timer = undefined;
  }

  function finish(stats, elapsedMs) {
    stopTimer();
    const id = category;
    const run = { ...stats, elapsedMs: Math.round(elapsedMs), timestamp: Date.now() };
    const badge = el('span', 'tz-badge');
    const focused = doc.activeElement === input;
    field.hidden = true;
    result.replaceChildren(el('strong', '', icon('trophy'), '练习完成', badge),
      el('span', '', `${stats.cpm} CPM · ${stats.wpm} WPM · 正确率 ${stats.accuracy}% · ${formatDuration(elapsedMs)}`));
    result.hidden = false;
    if (focused) next.focus({ preventScroll: true });
    saving = saving.then(() => {
      records = recordRun(records, id, run);
      if (!disposed) {
        badge.textContent = records[id].history[0].isRecord ? '新纪录' : '未破纪录';
        renderRecords();
      }
      return storage.write(records);
    });
  }

  function updateMetrics(now) {
    const elapsedMs = startedAt == null ? 0 : now - startedAt;
    const stats = computeStats({ target, input: committed, elapsedMs });
    speed.value.textContent = stats[speedUnit(category)];
    accuracy.value.textContent = stats.accuracy;
    progress.value.textContent = stats.progress;
    bar.style.transform = `scaleX(${stats.progress / 100})`;
    clock.textContent = formatDuration(elapsedMs);
    if (stats.done) finish(stats, elapsedMs);
  }

  function renderInput(now) {
    const state = evaluateInput(target, committed);
    const cursor = state.correct + state.errors;
    letters.forEach((letter, index) => {
      letter.className = `tz-${state.marks[index]}${index === cursor ? ' tz-current' : ''}`;
    });
    if (category === 'custom' && passage.scrollHeight > passage.clientHeight) {
      const current = letters[cursor] ?? letters.at(-1);
      const top = current.offsetTop;
      if (top < passage.scrollTop || top + current.offsetHeight > passage.scrollTop + passage.clientHeight) {
        passage.scrollTop = top - passage.clientHeight / 2;
      }
    }
    streak.value.textContent = state.streak;
    feedback.textContent = state.errors ? `有 ${state.errors} 个字符需要修正` : '';
    input.setAttribute('aria-invalid', String(state.errors > 0));
    updateMetrics(now);
  }

  function commit(event) {
    if (composing || event.isComposing || !result.hidden || committed === input.value) return;
    committed = input.value;
    const now = win.performance.now();
    if (startedAt == null && committed) {
      startedAt = now;
      timer = win.setInterval(() => updateMetrics(win.performance.now()), 250);
    }
    renderInput(now);
  }

  function reset(id, text, focus = true) {
    stopTimer();
    category = id;
    target = text;
    composing = false;
    startedAt = null;
    committed = input.value = '';
    result.hidden = true;
    field.hidden = false;
    speed.unit.textContent = best.unit.textContent = speedUnit(id).toUpperCase();
    const ownText = id === 'custom';
    custom.open = false;
    customButton.classList.toggle('tz-selected', ownText);
    next.replaceChildren(icon(ownText ? 'edit' : 'next'), ownText ? '编辑句子' : '换一句');
    for (const tab of categories.children) {
      tab.setAttribute('aria-pressed', String(tab.dataset.category === id));
    }
    passage.dataset.category = id;
    passage.lang = ownText ? '' : id === 'zh' ? 'zh-CN' : 'en';
    input.lang = passage.lang;
    letters = Array.from(text, char => {
      const letter = doc.createElement('span');
      letter.textContent = char;
      return letter;
    });
    passage.replaceChildren(...letters);
    passage.scrollTop = 0;
    renderInput(0);
    renderRecords();
    if (focus) input.focus({ preventScroll: true });
  }

  listen(input, 'compositionstart', () => { composing = true; });
  listen(input, 'compositionend', event => {
    if (!composing) return;
    composing = false;
    commit(event);
  });
  listen(input, 'input', commit);
  listen(practice, 'click', () => { if (!field.hidden) input.focus(); });
  listen(restart, 'click', () => reset(category, target));
  listen(next, 'click', () => {
    if (category === 'custom') {
      custom.open = true;
      draft.focus();
    } else {
      reset(category, pickPassage(category, Math.random, target));
    }
  });

  function updateDraft() {
    const text = normalizeCustomPassage(draft.value);
    count.textContent = `${Array.from(text).length} 字 · 最多取前 ${CUSTOM_LIMIT} 字`;
    startCustom.disabled = !text;
  }
  updateDraft();
  listen(draft, 'input', updateDraft);
  listen(startCustom, 'click', () => {
    const text = normalizeCustomPassage(draft.value);
    if (text) reset('custom', text);
  });
  for (const panel of [custom, history]) {
    listen(panel, 'toggle', () => {
      if (!panel.open) return;
      if (panel === custom) {
        history.open = false;
        draft.focus();
      } else {
        custom.open = false;
      }
    });
    listen(doc, 'pointerdown', event => {
      if (panel.open && !panel.contains(event.target)) panel.open = false;
    });
    listen(panel, 'keydown', event => {
      if (event.key === 'Escape' && !event.isComposing && panel.open) {
        panel.open = false;
        panel.firstElementChild.focus();
      }
    });
  }

  const isDark = () => win.getComputedStyle(app).colorScheme === 'dark';
  function syncThemeButton() {
    const dark = isDark();
    theme.replaceChildren(icon(dark ? 'sun' : 'moon'));
    theme.title = dark ? '切换浅色主题' : '切换深色主题';
    theme.setAttribute('aria-label', theme.title);
  }
  listen(theme, 'click', () => {
    app.dataset.theme = isDark() ? 'light' : 'dark';
    syncThemeButton();
  });
  const preference = win.matchMedia?.('(prefers-color-scheme: dark)');
  if (preference) listen(preference, 'change', syncThemeButton);
  syncThemeButton();
  reset('zh', pickPassage('zh'), false);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      stopTimer();
      for (const cleanup of cleanups) cleanup();
      app.remove();
    },
  };
}
