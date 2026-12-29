import {
  DIFFICULTIES, createMemoryGame, createMemoryRng, flipCard, getSymbolById,
  computeMatchProgress, rateMemoryPerformance,
  resolveMismatch, getDailyMemorySeed, serializeMemoryStats, deserializeMemoryStats,
} from './memory-core.mjs';
import { injectMemoryStyles } from './memory-styles.mjs';

const STATS_KEY = 'mini-memory-match:stats:v1';
const MEMORY = new Map();
const FLIP_BACK_MS = 850;
const PREVIEW_MS = 2000;

function openStorage(api, win) {
  const layers = [() => api.storage, () => win.localStorage, () => MEMORY];
  let preferred = 0;
  async function access(read, ...args) {
    for (let layer = preferred; layer < layers.length; layer++) {
      try {
        const store = layers[layer]();
        const get = store?.get ?? store?.getItem;
        const set = store?.set ?? store?.setItem;
        if (typeof get === 'function' && typeof set === 'function') {
          const result = await (read ? get : set).call(store, STATS_KEY, ...args);
          if (!read || result != null) return result;
          // A previous write may have fallen back. An empty read still allows writes here.
          continue;
        }
      } catch {
        // A restricted frame, quota error or rejected host request can disable a layer.
      }
      if (layer === preferred) preferred++;
    }
  }
  return { read: () => access(true), write: value => access(false, value) };
}

function clock(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

const ICONS = {
  eye: 'M2 12Q12 -3 22 12Q12 27 2 12ZM15.5 12A3.5 3.5 0 1 1 8.5 12A3.5 3.5 0 1 1 15.5 12Z',
  calendar: 'M6 5H18Q21 5 21 8V18Q21 21 18 21H6Q3 21 3 18V8Q3 5 6 5ZM7 3V7M17 3V7M3 10H21M8 15L11 18L16 13',
  restart: 'M4 10A8.3 8.3 0 1 1 5 17M4 4V10H10',
  moves: 'M8 19L5 20Q3 20 3 18L1.8 7Q1.6 5 4 4.7L9 4M12 3L20 4.5Q22 5 22 7L20 19Q19.6 21.5 17 21L10 19.6Q8 19.2 8.4 17L10 5Q10.3 3 12 3ZM15 9L17 12L14 14L13 11Z',
  combo: 'M13 2C14 8 7 9 8 13Q5 12 5 9C0 17 7 22 12 22C19 22 23 15 19 9Q19 12 17 12Q18 6 13 2ZM12 14Q6 21 12 22Q18 21 12 14Z',
  time: 'M20 13.5A8 8 0 1 1 4 13.5A8 8 0 1 1 20 13.5ZM10 2H14M12 2V5M18 7L20 5M12 9V14L15 16',
  best: 'M6 3H18V9C18 18 6 18 6 9ZM6 5H2Q2 13 7 12M18 5H22Q22 13 17 12M12 16V20M8 21H16',
  check: 'M5 12L10 17L19 7',
};

function graphics(doc) {
  function shape(tag, attrs) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }

  function svg(name, viewBox, ...paths) {
    const node = shape('svg', { class: `mmm-${name}`, viewBox, 'aria-hidden': 'true', focusable: 'false' });
    for (const path of paths) node.append(shape('path', typeof path === 'string' ? { d: path } : path));
    return node;
  }

  function landscape() {
    const scene = svg('landscape', '0 0 1440 640');
    scene.setAttribute('preserveAspectRatio', 'none');
    scene.append(
      shape('circle', { cx: 1235, cy: 218, r: 67, class: 'mmm-sun' }),
      shape('path', { opacity: '.09', d: 'M0 220Q64 248 112 223T207 242T332 282Q424 230 544 317H882Q1000 306 1070 269T1174 248Q1255 221 1292 200T1352 191L1440 163V640H0Z' }),
      shape('path', { opacity: '.12', d: 'M0 166C87 190 95 252 184 262S293 349 486 363H895Q971 359 1054 319C1114 288 1190 307 1242 285S1353 222 1440 247V640H0Z' }),
      shape('path', { opacity: '.16', d: 'M0 288Q58 245 123 296T249 346Q291 337 381 387H1075Q1132 348 1203 346C1304 342 1320 282 1440 272V640H0Z' }),
      shape('path', { opacity: '.22', d: 'M0 311C103 313 107 367 204 378L326 407H0ZM1440 331C1371 344 1330 375 1274 378L1148 402H1440Z' }),
      shape('path', { class: 'mmm-reflections', d: 'M0 407H316M1136 403H1440M60 424H216M156 438H282M0 460H104M1210 421H1392M1270 432H1340M1097 461H1294M1140 473H1209M75 499H247M100 512H152M1314 519H1440' }),
      shape('path', { class: 'mmm-birds', d: 'M156 138q12 0 17 9q4-12 17-15M206 159q8 0 12 6q4-8 13-9M119 166q7-1 12 5q3-7 10-9M1313 126q10-2 16 6q3-9 14-13M1277 145q7-1 11 5q4-6 10-8' }),
    );
    return scene;
  }

  const sparkle = 'M40 13C43 33 47 37 67 40C47 43 43 47 40 67C37 47 33 43 13 40C33 37 37 33 40 13Z';
  function emblem() {
    return svg('emblem', '0 0 80 80',
      { d: 'M35 8A32.4 32.4 0 0 0 8 35M45 8A32.4 32.4 0 0 1 72 35M8 45A32.4 32.4 0 0 0 35 72M72 45A32.4 32.4 0 0 1 45 72', fill: 'none', stroke: 'currentColor', opacity: '.56' },
      { d: 'M40 2L42 7L40 11L38 7ZM40 69L42 73L40 78L38 73ZM2 40L7 38L11 40L7 42ZM69 40L73 38L78 40L73 42Z' },
      { d: 'M23 23L40 33L57 23L47 40L57 57L40 47L23 57L33 40Z', opacity: '.54' },
      { d: sparkle },
      { d: 'M40 13L40 40L13 40Q37 38 40 13M67 40L40 40L40 67Q42 42 67 40', fill: '#e8c98c' },
      { d: 'M27 16v6m-3-3h6m23 39v6m-3-3h6M19 52h.2M61 28h.2', fill: 'none', stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-width': '1.8' });
  }

  return {
    landscape, emblem,
    logo: () => svg('logo', '0 0 48 48',
      { d: 'M5 10Q0 11 1 17L6 41Q7 46 13 45L31 41L22 6Z', opacity: '.48' },
      { d: 'M21 2L41 6Q47 7 46 13L41 39Q40 45 34 44L14 40Q8 39 9 33L14 7Q15 1 21 2Z', stroke: 'var(--mmm-bg)', 'stroke-width': '2.5' },
      { d: sparkle, fill: '#fff2cb', transform: 'translate(10 5) scale(.44)' }),
    icon: name => svg('icon', '0 0 24 24', ICONS[name]),
    symbol: data => svg('symbol', '0 0 48 48', ...data.paths),
  };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const releaseStyles = injectMemoryStyles(doc);
  const art = graphics(doc);
  const storage = openStorage(api, win);
  const listeners = [];

  function listen(node, event, handler) {
    node.addEventListener(event, handler);
    listeners.push(() => node.removeEventListener(event, handler));
  }

  function el(tag, name, text) {
    const node = doc.createElement(tag);
    node.className = `mmm-${name}`;
    if (text != null) node.textContent = text;
    return node;
  }

  function button(name, text, icon) {
    const node = el('button', name);
    node.type = 'button';
    if (icon) node.append(art.icon(icon));
    if (text) node.append(el('span', 'button-label', text));
    return node;
  }

  const app = el('section', 'app');
  app.setAttribute('aria-label', '记忆翻牌');
  const game = el('div', 'game');
  const header = el('header', 'header');
  const title = el('h2', 'title', '记忆翻牌');
  const daily = button('daily', '每日挑战', 'calendar');
  const restart = button('restart', '重开', 'restart');
  header.append(art.logo(), title, daily, restart);

  const metrics = el('div', 'metrics');
  function metric(name, label) {
    const box = el('div', 'metric');
    box.dataset.metric = name;
    const badge = el('span', 'badge');
    badge.append(art.icon(name));
    const value = el('strong', 'value');
    box.append(badge, el('span', 'label', label), value);
    metrics.append(box);
    return value;
  }
  const moves = metric('moves', '步数');
  const combo = metric('combo', '连配');
  const time = metric('time', '用时');
  const best = metric('best', '最佳纪录');

  const toolbar = el('div', 'toolbar');
  const levels = el('div', 'levels');
  levels.setAttribute('role', 'group');
  levels.setAttribute('aria-label', '难度');
  const levelButtons = Object.entries(DIFFICULTIES).map(([key, level]) => {
    const node = button('level', level.label);
    node.dataset.difficulty = key;
    node.title = `${level.columns} × ${level.rows} · ${level.pairs} 对`;
    listen(node, 'click', () => {
      if (key !== state.difficulty) start(key, Boolean(challenge));
    });
    levels.append(node);
    return node;
  });
  const preview = button('preview', null, 'eye');
  const previewLabel = el('span', 'button-label');
  preview.append(previewLabel);
  preview.title = '辅助速览：仅在本局首次翻牌前可用一次，不计步数和用时';
  const progress = el('div', 'progress');
  progress.setAttribute('role', 'progressbar');
  progress.setAttribute('aria-label', '配对进度');
  const count = el('strong', 'count');
  const fill = el('span', 'fill');
  progress.append(fill, el('span', 'caption', '配对进度'), count);
  toolbar.append(levels, preview, progress);

  const board = el('div', 'board');
  board.tabIndex = -1;
  board.setAttribute('role', 'group');
  const footer = el('div', 'footer');
  const hint = el('div', 'hint');
  for (const key of ['←', '↑', '↓', '→']) hint.append(el('kbd', 'key', key));
  hint.append(el('span', 'action', '移动'), el('kbd', 'key', '回车'),
    el('span', 'or', '/'), el('kbd', 'key', '空格'), el('span', 'action', '翻牌'));
  const message = el('div', 'message');
  message.setAttribute('role', 'status');
  footer.append(hint, message);
  game.append(header, metrics, toolbar, board, footer);
  app.append(art.landscape(), game);
  root.append(app);

  let state, challenge, cards;
  let cursor = 0;
  let composing = false;
  let disposed = false;
  let mismatchTimer, clockTimer, startedAt, previewTimer;
  let previewUsed = false;
  let stats = deserializeMemoryStats(null);

  function showBest() {
    const { bestMoves, bestTimeMs, wins } = stats[state.difficulty];
    const duration = bestTimeMs === null ? '—' : clock(bestTimeMs);
    best.textContent = bestMoves === null ? '—' : `${bestMoves} 步`;
    if (bestTimeMs !== null) best.append(el('small', 'best-time', duration));
    best.parentNode.title = `最少步数：${bestMoves ?? '—'} · 最短用时：${duration} · 通关：${wins} 次`;
  }

  // Serialize writes behind the initial read, even if a host storage call is asynchronous.
  let pending = storage.read().then(json => {
    stats = deserializeMemoryStats(json);
    if (!disposed) showBest();
  });

  function recordWin({ difficulty, moves }, elapsed) {
    pending = pending.then(() => {
      const prev = stats[difficulty];
      stats[difficulty] = {
        bestMoves: Math.min(moves, prev.bestMoves ?? moves),
        bestTimeMs: Math.min(elapsed, prev.bestTimeMs ?? elapsed),
        wins: prev.wins + 1,
      };
      if (!disposed) showBest();
      return storage.write(serializeMemoryStats(stats));
    });
  }

  function makeCard({ symbolId }, index) {
    const data = getSymbolById(symbolId);
    const card = button('card');
    card.tabIndex = index === 0 ? 0 : -1;
    const back = el('span', 'back');
    back.append(art.emblem());
    const face = el('span', 'face');
    face.style.color = data.accent;
    face.append(art.symbol(data), el('span', 'symbol-name', data.label), art.icon('check'));
    card.append(back, face);
    return card;
  }

  function render() {
    moves.textContent = String(state.moves);
    combo.textContent = String(state.combo);
    const { matchedPairs, totalPairs, percent } = computeMatchProgress(state);
    count.textContent = `${matchedPairs}/${totalPairs} · ${percent}%`;
    progress.setAttribute('aria-valuenow', String(percent));
    progress.setAttribute('aria-valuetext', count.textContent);
    fill.style.transform = `scaleX(${percent / 100})`;

    const previewing = previewTimer != null;
    preview.disabled = previewUsed || startedAt !== null || state.won;
    previewLabel.textContent = previewing ? '速览中…' : previewUsed ? '已用速览辅助' : '开局速览 2s';
    cards.forEach((card, i) => {
      const matched = state.matched.includes(i);
      const side = matched ? 'matched' : previewing || state.flipped.includes(i) ? 'open' : 'closed';
      if (card.dataset.state === side) return;
      card.dataset.state = side;
      const label = side === 'closed' ? '未翻开' : getSymbolById(state.deck[i].symbolId).label;
      card.setAttribute('aria-label', `第 ${i + 1} 张，${label}${matched ? '，已配对' : ''}`);
      card.setAttribute('aria-disabled', String(side !== 'closed'));
    });
  }

  function stopTimers() {
    if (mismatchTimer != null) win.clearTimeout(mismatchTimer);
    if (previewTimer != null) win.clearTimeout(previewTimer);
    if (clockTimer != null) win.clearInterval(clockTimer);
    mismatchTimer = previewTimer = clockTimer = startedAt = null;
  }

  function showHint() {
    hint.hidden = Boolean(challenge);
    message.textContent = challenge ? `每日挑战 · ${challenge.dateKey}` : '';
  }

  function previewOpening() {
    if (previewUsed || startedAt !== null || state.won) return;
    previewUsed = true;
    hint.hidden = true;
    message.textContent = '辅助速览中 · 2 秒后自动合上';
    const opening = state;
    previewTimer = win.setTimeout(() => {
      if (disposed || state !== opening) return;
      previewTimer = null;
      showHint();
      render();
    }, PREVIEW_MS);
    render();
  }

  function start(difficulty, isDaily) {
    stopTimers();
    composing = false;
    previewUsed = false;
    challenge = isDaily ? getDailyMemorySeed() : null;
    state = createMemoryGame(difficulty, challenge ? createMemoryRng(challenge.seed) : Math.random);
    const { columns, rows } = DIFFICULTIES[difficulty];
    daily.setAttribute('aria-pressed', String(isDaily));
    daily.title = challenge ? `退出每日挑战 · ${challenge.dateKey}` : '同一天、同难度使用相同牌阵';
    for (const level of levelButtons) {
      level.setAttribute('aria-pressed', String(level.dataset.difficulty === difficulty));
    }
    time.textContent = '00:00';
    showHint();
    app.dataset.difficulty = difficulty;
    board.style.setProperty('--mmm-columns', columns);
    board.setAttribute('aria-label', `翻牌棋盘，${columns} 列 ${rows} 行，方向键移动，回车或空格翻牌`);
    cards = state.deck.map(makeCard);
    cursor = 0;
    board.replaceChildren(...cards);
    showBest();
    render();
  }

  function play(index) {
    if (previewTimer != null) return;
    const next = flipCard(state, index);
    if (next === state) return;
    state = next;
    if (startedAt === null) {
      startedAt = Date.now();
      clockTimer = win.setInterval(() => {
        time.textContent = clock(Math.max(0, Date.now() - startedAt));
      }, 1000);
    }
    render();
    if (state.resolving) {
      mismatchTimer = win.setTimeout(() => {
        if (disposed || state !== next) return;
        mismatchTimer = null;
        state = resolveMismatch(state);
        render();
      }, FLIP_BACK_MS);
    } else if (state.won) {
      const elapsed = Math.max(0, Date.now() - startedAt);
      stopTimers();
      time.textContent = clock(elapsed);
      recordWin(state, elapsed);
      hint.hidden = true;
      const { stars, label, efficiencyPercent } = rateMemoryPerformance(state);
      const rating = el('span', 'stars', '★'.repeat(stars));
      rating.title = label;
      const details = ` · 效率 ${efficiencyPercent}% · 最佳连配 ×${state.bestCombo}${previewUsed ? ' · 已用辅助' : ''}`;
      message.replaceChildren(rating, el('span', 'result', details));
      const summary = `${challenge ? '每日挑战完成' : '全部配对成功'}！${state.moves} 步 · ${clock(elapsed)}`;
      api.toast?.(`${summary} · ${label} ${message.textContent}`);
    }
  }

  function moveTo(index) {
    cards[cursor].tabIndex = -1;
    cursor = index;
    cards[index].tabIndex = 0;
    cards[index].focus();
  }

  listen(preview, 'click', previewOpening);
  listen(daily, 'click', () => start(state.difficulty, !challenge));
  listen(restart, 'click', () => start(state.difficulty, Boolean(challenge)));
  listen(board, 'click', event => {
    const index = cards.findIndex(card => card.contains(event.target));
    if (index < 0 || state.resolving || previewTimer != null) return;
    moveTo(index);
    play(index);
  });
  listen(board, 'compositionstart', () => { composing = true; });
  listen(board, 'compositionend', () => { composing = false; });
  listen(board, 'focusout', () => { composing = false; });
  listen(board, 'keydown', event => {
    if (event.defaultPrevented || composing || event.isComposing || event.keyCode === 229 || doc.hasFocus?.() === false ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const active = board.getRootNode().activeElement;
    const index = active === board ? cursor : cards.indexOf(active);
    if (index < 0 || (event.target !== board && event.target !== active)) return;
    const { columns } = DIFFICULTIES[state.difficulty];
    let target = index;
    switch (event.key) {
      case 'ArrowLeft': if (index % columns) target--; break;
      case 'ArrowRight': if ((index + 1) % columns) target++; break;
      case 'ArrowUp': if (index >= columns) target -= columns; break;
      case 'ArrowDown': if (index + columns < cards.length) target += columns; break;
      case 'Enter': case ' ': case 'Spacebar':
        event.preventDefault();
        if (!event.repeat) play(index);
        return;
      default: return;
    }
    event.preventDefault();
    moveTo(target);
  });

  start('easy', false);
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      stopTimers();
      for (const unsubscribe of listeners) unsubscribe();
      app.remove();
      releaseStyles();
    },
  };
}
