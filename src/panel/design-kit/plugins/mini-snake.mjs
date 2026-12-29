import {
  createSnakeGame, queueDirection, stepGame, getDailySnakeSeed, computeProgressPercent,
  serializeSnakeStats, deserializeSnakeStats,
} from './snake-core.mjs';
import { injectSnakeStyles } from './snake-styles.mjs';

const STATS_KEY = 'mini-snake:stats:v1';
const memoryByDocument = new WeakMap();
const KEYS = new Map([
  ['arrowup', 'up'], ['arrowdown', 'down'], ['arrowleft', 'left'], ['arrowright', 'right'],
  ['w', 'up'], ['s', 'down'], ['a', 'left'], ['d', 'right'],
]);

function createHistory(api, doc) {
  const stats = deserializeSnakeStats(null);
  if (!memoryByDocument.has(doc)) memoryByDocument.set(doc, new Map());
  const sources = new Set([() => api.storage, () => doc.defaultView?.localStorage, () => memoryByDocument.get(doc)]);
  let loaded = false;
  let dirty = false;
  let saving = false;

  async function load() {
    for (const source of sources) {
      try {
        const store = source();
        const read = store?.getItem ?? store?.get;
        if (!read) continue;
        let json = read.call(store, STATS_KEY);
        if (json?.then) json = await json;
        if (json == null) continue;
        const saved = deserializeSnakeStats(json);
        // The player may already have started a game while the host was loading.
        for (const mode of ['wall', 'wrap']) {
          const record = stats[mode];
          record.games += saved[mode].games;
          record.highScore = Math.max(record.highScore, saved[mode].highScore);
          record.bestCombo = Math.max(record.bestCombo, saved[mode].bestCombo);
        }
        break;
      } catch {
        // Do not write records to a backend that cannot read them back.
        sources.delete(source);
      }
    }
    loaded = true;
    if (dirty) save();
  }

  async function save() {
    dirty = true;
    if (!loaded || saving) return;
    saving = true;
    // Serialize asynchronous writes; a late write must not replace a newer score.
    while (dirty) {
      dirty = false;
      const json = serializeSnakeStats(stats);
      for (const source of sources) {
        try {
          const store = source();
          const write = store?.setItem ?? store?.set;
          if (!write) continue;
          const result = write.call(store, STATS_KEY, json);
          if (result?.then) await result;
          break;
        } catch {
          sources.delete(source);
        }
      }
    }
    saving = false;
  }

  return { stats, load, save };
}

const paths = {
  trophy: 'M6 3h12v6a6 6 0 0 1-12 0z M6 5H2v2q0 5 5 5 M18 5h4v2q0 5-5 5 M12 15v6 M7 21h10',
  speed: 'M3 18a10 10 0 1 1 18 0H3Z M12 14l4-6 M6 12h1 M17 12h1 M12 6v1',
  mode: 'M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5 M10 10h4v4h-4z',
  grid: 'M3 3h18v18H3z M3 9h18 M3 15h18 M9 3v18 M15 3v18',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2z M7 3v4 M17 3v4 M3 10h18 M9 15l2 2 4-4',
  chevron: 'M6 9l6 6 6-6',
  restart: 'M3 4v6h6 M3 10a9 9 0 1 1 2 8',
  arrow: 'M4 12h16 M13 5l7 7-7 7',
};

function icon(doc, name) {
  function svgNode(tag, attributes) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }
  const svg = svgNode('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none' });
  const fill = (d, color) => svg.append(svgNode('path', { d, fill: color }));
  if (name === 'logo') {
    svg.append(svgNode('rect', { width: 24, height: 24, rx: 6, fill: '#08674e' }));
    fill('M4 16h12v-2H6v-2H4V6h2V4h8v4H8v2h10v2h2v6h-2v2H4z', '#61e7a6');
    fill('M11 3h5v6h-5z', '#acffcb');
    fill('M14 4h1v1h-1z M14 7h1v1h-1z', '#103d32');
    fill('M18 5h3v3h-3z', '#ff8269');
  } else if (name === 'apple') {
    fill('M11 8V3h2v2h2V2h5v3h-2v2h-5v2z', '#72dc82');
    fill('M5 7h5v1h4V7h5v2h2v8h-2v3h-2v2h-4v-1h-2v1H7v-2H5v-3H3V9h2z', '#ff615c');
    fill('M19 10h2v7h-2v3h-2v2h-4v-1h-2v1H7v-2h8v-2h2v-3h2z', '#e74450');
    fill('M6 10h4v2H8v2H6z', '#ffd3ac');
  } else if (name === 'play' || name === 'pause') {
    fill(name === 'play' ? 'M6 3l15 9-15 9z' : 'M5 4h5v16H5z M14 4h5v16h-5z', 'currentColor');
  } else {
    svg.append(svgNode('path', {
      d: paths[name], stroke: 'currentColor', 'stroke-width': 2.2,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }));
  }
  return svg;
}

function buildPanel(doc, initial) {
  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function button(label, glyph, className) {
    const node = el('button', className);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    node.append(icon(doc, glyph), el('span', '', label));
    return node;
  }
  const panel = el('section', 'mini-snake');
  panel.tabIndex = 0;
  panel.setAttribute('aria-label', '极简贪吃蛇，方向键或 WASD 移动，空格开始或暂停');
  const top = el('div', 'ms-top');
  const brand = el('div', 'ms-brand');
  const title = el('div');
  title.append(el('div', 'ms-title', '极简贪吃蛇'), el('div', 'ms-wordmark', 'MINI SNAKE'));
  brand.append(icon(doc, 'logo'), title);
  const actions = el('div', 'ms-actions');
  const toggle = button('开始', 'play', 'ms-primary');
  const restart = button('重开', 'restart');
  actions.append(toggle, restart);
  top.append(brand, actions);

  const hud = el('div', 'ms-hud');
  function stat(name, caption, control) {
    const group = el(control ? 'label' : 'div', 'ms-stat');
    const label = el('span', 'ms-label');
    const symbol = icon(doc, name);
    symbol.setAttribute('class', `ms-${name}`);
    label.append(symbol, el('span', '', caption));
    group.append(label);
    hud.append(group);
    return group;
  }
  const current = stat('apple', '得分');
  const score = el('span', 'ms-number ms-score');
  current.append(score);
  const best = stat('trophy', '最高分');
  const high = el('span', 'ms-number');
  best.append(high);

  function setting(name, caption, options, group = stat(name, caption, true)) {
    const choice = el('span', 'ms-choice');
    const select = el('select');
    select.setAttribute('aria-label', caption);
    for (const [value, text] of Object.entries(options)) {
      const option = el('option', '', text);
      option.value = value;
      select.append(option);
    }
    select.value = String(initial[name]);
    choice.append(select, icon(doc, 'chevron'));
    group.append(choice);
    return select;
  }
  const speed = setting('speed', '速度', { chill: '悠闲', classic: '经典', turbo: '疾速' });
  const mode = setting('mode', '边界', { wall: '围墙', wrap: '穿墙' });

  const tools = el('div', 'ms-tools');
  const sizeLabel = el('label', 'ms-size');
  sizeLabel.append(icon(doc, 'grid'));
  const size = setting('width', '棋盘尺寸', { 12: '12×12 紧凑', 16: '16×16 标准', 20: '20×20 宽敞' }, sizeLabel);
  const daily = button('每日挑战', 'calendar', 'ms-daily');
  const date = el('time', 'ms-date');
  daily.append(date);
  const summary = el('div', 'ms-summary');
  const progress = el('span', 'ms-progress');
  const combo = el('span', 'ms-combo');
  summary.append(progress, combo);
  tools.append(sizeLabel, daily, summary);

  const board = el('div', 'ms-board');
  const grid = el('div', 'ms-grid');
  grid.setAttribute('aria-hidden', 'true');
  const apple = icon(doc, 'apple');
  const notice = el('div', 'ms-notice');
  notice.setAttribute('role', 'status');
  const message = el('strong');
  const detail = el('span', 'ms-detail');
  const hint = el('span', 'ms-hint');
  const keyboard = el('span', 'ms-keyboard');
  const touch = el('span', 'ms-touch');
  hint.append(keyboard, touch);
  notice.append(message, detail, hint);
  board.append(grid, notice);

  const foot = el('div', 'ms-foot');
  const help = el('div', 'ms-help');
  help.append(el('kbd', '', 'WASD'), el('span', '', '移动'), el('kbd', '', '空格'), el('span', '', '暂停'));
  const pad = el('div', 'ms-pad');
  const arrows = new Map();
  for (const [dir, label] of Object.entries({ left: '左', up: '上', down: '下', right: '右' })) {
    const key = el('button');
    key.type = 'button';
    key.setAttribute('aria-label', `向${label}`);
    const arrow = icon(doc, 'arrow');
    arrow.setAttribute('class', `ms-${dir}`);
    key.append(arrow);
    pad.append(key);
    arrows.set(key, dir);
  }
  foot.append(help, pad);
  panel.append(top, hud, tools, board, foot);

  let cells = [];
  let lit = [];
  function draw(game) {
    const count = game.width * game.height;
    if (cells.length !== count) {
      grid.style.setProperty('--ms-cols', game.width);
      grid.style.setProperty('--ms-rows', game.height);
      cells = Array.from({ length: count }, () => el('span', 'ms-cell'));
      grid.replaceChildren(...cells);
      lit = [];
    }
    const cellAt = ({ x, y }) => cells[y * game.width + x];
    for (const cell of lit) {
      cell.className = 'ms-cell';
      cell.style.opacity = '';
    }
    lit = game.snake.map(cellAt);
    lit.forEach((cell, i) => {
      cell.className = i === 0 ? `ms-cell ms-head ms-${game.direction}` : 'ms-cell ms-body';
      if (i) cell.style.opacity = String(1 - .48 * i / lit.length);
    });
    if (!game.food) apple.remove();
    else if (apple.parentNode !== cellAt(game.food)) cellAt(game.food).append(apple);
  }

  function showScore(game, record) {
    score.textContent = String(game.score).padStart(4, '0');
    high.textContent = String(record.highScore).padStart(4, '0');
    best.title = `最高连吃 ${record.bestCombo} · 已玩 ${record.games} 局`;
    progress.textContent = `覆盖率 ${computeProgressPercent(game).toFixed(1)}%`;
    combo.hidden = game.combo < 2;
    combo.textContent = combo.hidden ? '' : `连吃 ×${game.combo}`;
  }

  function showState(game) {
    const { status } = game;
    const action = { ready: '开始', running: '暂停', paused: '继续', lost: '再来', won: '再来' }[status];
    panel.setAttribute('data-state', status);
    date.hidden = !game.dateKey;
    date.dateTime = date.textContent = game.dateKey ?? '';
    daily.title = game.dateKey ? `每日挑战 · ${game.dateKey}，点击重新挑战` : '以当前设置挑战今日棋局';
    toggle.setAttribute('aria-label', action);
    toggle.replaceChildren(icon(doc, status === 'running' ? 'pause' : 'play'), el('span', '', action));
    notice.hidden = status === 'running';
    if (notice.hidden) return;
    message.hidden = status === 'ready';
    message.textContent = status === 'paused' ? '已暂停' : status === 'won' ? '满盘通关！' :
      game.reason === 'self' ? '撞到自己了' : '撞墙了';
    detail.hidden = status !== 'lost' && status !== 'won';
    detail.textContent = `得分 ${game.score} · 最高连吃 ${game.bestCombo}`;
    keyboard.textContent = status === 'ready' ? '按空格或方向键开始' : `按空格${action}`;
    touch.textContent = `轻触棋盘${action}`;
  }

  return { panel, toggle, restart, board, arrows, speed, mode, size, daily, draw, showScore, showState };
}

function newRound(kind, options) {
  const challenge = kind === 'daily' ? getDailySnakeSeed() : null;
  // The ready screen places the first apple straight ahead on all three board sizes.
  const seed = kind === 'ready' ? 640 : challenge?.seed;
  return { ...createSnakeGame({ ...options, seed }), status: 'ready', dateKey: challenge?.dateKey };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const history = createHistory(api, doc);
  let game = newRound('ready');
  const ui = buildPanel(doc, game);
  const { panel, board, speed, mode, size } = ui;
  const releaseStyles = injectSnakeStyles(doc);
  root.appendChild(panel);
  const listeners = [];
  let timer = null;
  let disposed = false;
  let composing = false;

  function listen(target, name, callback) {
    target.addEventListener(name, callback);
    listeners.push(() => target.removeEventListener(name, callback));
  }
  function stopTimer() {
    if (timer !== null) view.clearTimeout(timer);
    timer = null;
  }
  function renderScore() {
    ui.showScore(game, history.stats[game.mode]);
  }
  function tick() {
    timer = null;
    if (disposed || game.status !== 'running') return;
    const previous = game;
    game = stepGame(game);
    ui.draw(game);
    if (game.score !== previous.score) {
      const record = history.stats[game.mode];
      record.highScore = Math.max(record.highScore, game.score);
      record.bestCombo = Math.max(record.bestCombo, game.bestCombo);
      history.save();
    }
    if (game.combo !== previous.combo) renderScore();
    if (game.status === 'running') {
      timer = view.setTimeout(tick, game.tickMs);
    } else {
      ui.showState(game);
      api.toast?.(`${game.status === 'won' ? '满盘通关！' : '游戏结束'} 得分 ${game.score}`);
    }
  }
  function pause() {
    if (game.status !== 'running') return;
    stopTimer();
    game = { ...game, status: 'paused' };
    ui.showState(game);
  }
  function start() {
    if (game.status === 'ready') {
      history.stats[game.mode].games++;
      history.save();
    }
    game = { ...game, status: 'running' };
    ui.showState(game);
    renderScore();
    timer = view.setTimeout(tick, game.tickMs);
  }
  function reset(kind) {
    stopTimer();
    const side = Number(size.value);
    game = newRound(kind, { speed: speed.value, mode: mode.value, width: side, height: side });
    ui.draw(game);
    if (kind !== 'ready') start();
    else {
      ui.showState(game);
      renderScore();
    }
  }
  function togglePlay() {
    if (game.status === 'running') pause();
    else if (game.status === 'ready' || game.status === 'paused') start();
    else reset(game.dateKey ? 'daily' : 'normal');
  }
  function steer(dir) {
    if (game.status === 'ready') start();
    game = queueDirection(game, dir);
  }
  function focus() {
    panel.focus({ preventScroll: true });
  }

  listen(panel, 'pointerdown', event => {
    if (event.button !== 0 || event.target.closest('select, label')) return;
    // Keep pointer-operated buttons from moving keyboard focus off the game.
    if (event.target.closest('button')) event.preventDefault();
    focus();
  });
  listen(ui.toggle, 'click', () => { focus(); togglePlay(); });
  listen(ui.restart, 'click', () => { focus(); reset('normal'); });
  listen(ui.daily, 'click', () => { focus(); reset('daily'); });
  listen(board, 'click', () => {
    focus();
    if (game.status !== 'running') togglePlay();
  });
  for (const [key, dir] of ui.arrows) listen(key, 'click', () => { focus(); steer(dir); });
  for (const select of [speed, mode, size]) listen(select, 'change', () => reset('ready'));

  listen(panel, 'compositionstart', () => { composing = true; });
  listen(panel, 'compositionend', () => { composing = false; });
  listen(panel, 'keydown', event => {
    const scope = panel.getRootNode();
    if (event.target !== panel || scope.activeElement !== panel || doc.hidden || doc.hasFocus?.() === false ||
        composing || event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    const direction = KEYS.get(key);
    if (!direction && key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (direction) steer(direction);
    else togglePlay();
  });
  listen(panel, 'focusout', event => {
    composing = false;
    if (!panel.contains(event.relatedTarget)) pause();
  });
  if (doc.defaultView) listen(view, 'blur', pause);
  listen(doc, 'visibilitychange', () => { if (doc.hidden) pause(); });

  ui.draw(game);
  ui.showState(game);
  const loading = history.load();
  renderScore();
  loading.then(() => { if (!disposed) renderScore(); });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      stopTimer();
      for (const remove of listeners) remove();
      panel.remove();
      releaseStyles();
    },
  };
}
