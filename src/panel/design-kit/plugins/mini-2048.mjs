import {
  continueGame, createGame, deserializeGame, getDailySeed, getMaxTile, isGameOver, isWon,
  moveWithSlides, serializeGame, undoMove,
} from './game2048-core.mjs';
import { injectGame2048Styles } from './game2048-styles.mjs';

const SAVE_KEY = 'mini-2048:v1';
let memorySave = null;

function createStore(storage, win) {
  const local = {
    read() {
      try {
        return memorySave ?? win.localStorage.getItem(SAVE_KEY);
      } catch {
        return memorySave;
      }
    },
    write(value) {
      try {
        win.localStorage.setItem(SAVE_KEY, value);
        memorySave = null;
      } catch {
        memorySave = value;
      }
    },
  };

  let host = typeof storage?.read === 'function' && typeof storage?.write === 'function';
  function access(operation, fallback) {
    if (!host) return fallback();
    const fail = () => {
      host = false;
      return fallback();
    };
    try {
      const result = operation();
      return result?.then ? Promise.resolve(result).catch(fail) : result;
    } catch {
      return fail();
    }
  }

  // Serialize asynchronous writes so an older turn can never overwrite a newer one.
  let pending;
  return {
    read() {
      // A host can return an empty slot even when its previous write failed.
      const saved = access(() => storage.read(SAVE_KEY), () => null);
      const orLocal = value => value ?? local.read();
      return saved?.then ? saved.then(orLocal) : orLocal(saved);
    },
    write(value) {
      const save = () => access(() => storage.write(SAVE_KEY, value), () => local.write(value));
      pending = pending?.then ? pending.then(save) : save();
    },
  };
}

const KEYS = new Map([
  ['arrowleft', 'left'], ['a', 'left'], ['arrowright', 'right'], ['d', 'right'],
  ['arrowup', 'up'], ['w', 'up'], ['arrowdown', 'down'], ['s', 'down'],
]);

const PATHS = {
  daily: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 3v4m8-4v4M3 10h18M9 15l2 2 4-4',
  undo: 'M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12h-2',
  restart: 'M20 10a8.3 8.3 0 1 0-1 7M20 4v6h-6',
  score: 'M12 2c1.4 6.6 3.4 8.6 10 10-6.6 1.4-8.6 3.4-10 10-1.4-6.6-3.4-8.6-10-10C8.6 10.6 10.6 8.6 12 2Z',
  trophy: 'M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3v1a5 5 0 0 0 5 5m9-6h4v1a5 5 0 0 1-5 5M12 14v5m-4 2h8',
  tile: 'M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  steps: 'M4 19h5v-5h5V9h5V4',
  left: 'M20 12H4m7-7-7 7 7 7',
  right: 'M4 12h16m-7-7 7 7-7 7',
  up: 'M12 20V4m-7 7 7-7 7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
};

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const releaseStyles = injectGame2048Styles(doc);
  const store = createStore(api.storage, win);
  const events = new win.AbortController();
  const on = (el, type, fn) => el.addEventListener(type, fn, { signal: events.signal });
  let state;
  let gesture = null;

  function element(tag, name, text) {
    const node = doc.createElement(tag);
    node.className = `m2048-${name}`;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svgNode(tag, attrs) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }

  function icon(name) {
    const svg = svgNode('svg', {
      class: 'm2048-icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true,
    });
    svg.append(svgNode('path', { d: PATHS[name] }));
    return svg;
  }

  function mark() {
    const svg = svgNode('svg', { class: 'm2048-mark', viewBox: '0 0 30 30', 'aria-hidden': true });
    const colors = ['#7964df', '#ffb467', '#50bfaa', '#aa95f7'];
    colors.forEach((fill, i) => {
      const tile = svgNode('rect', {
        x: i % 2 ? 16 : 1, y: i < 2 ? 2 : 17, rx: 3.3, width: 12, height: 12, fill,
      });
      if (i === 1) tile.setAttribute('transform', 'rotate(13 22 8)');
      svg.append(tile);
    });
    return svg;
  }

  const panel = doc.createElement('section');
  panel.className = 'm2048';
  panel.tabIndex = 0;
  panel.setAttribute('aria-label', '2048，使用方向键或 WASD 移动方块');
  panel.setAttribute('aria-busy', 'true');
  const focusGame = () => panel.focus({ preventScroll: true });

  function button(label, action, symbol, primary = false) {
    const btn = element('button', 'btn');
    btn.type = 'button';
    if (primary) btn.classList.add('m2048-primary');
    if (symbol) btn.append(icon(symbol));
    btn.append(label);
    on(btn, 'click', () => {
      if (!state) return;
      focusGame();
      action();
    });
    return btn;
  }

  const header = element('div', 'head');
  const title = element('div', 'title');
  title.append(mark(), '2048');
  const bestTile = () => Math.max(state.bestTile, getMaxTile(state.board));
  function start(seed) {
    commit(createGame({ seed, bestScore: state.bestScore, bestTile: bestTile(), historyLimit: state.historyLimit }));
  }
  const newGame = () => start(state.seed === null ? null : getDailySeed());
  const daily = button('每日一局', () => start(state.seed === null ? getDailySeed() : null), 'daily');
  const undo = button('撤回', () => commit(undoMove(state)), 'undo');
  const restart = button('新局', newGame, 'restart', true);
  daily.disabled = undo.disabled = restart.disabled = true;
  header.append(title, daily, undo, restart);

  const stats = element('div', 'stats');
  stats.setAttribute('aria-live', 'polite');
  const counters = new Map();
  for (const [key, label, symbol] of [
    ['score', '当前分', 'score'], ['bestScore', '最高分', 'trophy'],
    ['bestTile', '最大方块', 'tile'], ['moves', '步数', 'steps'],
  ]) {
    const stat = element('div', 'stat');
    if (key === 'bestTile') stat.title = '历史最大方块';
    const caption = element('span', 'caption');
    caption.append(icon(symbol), label);
    const value = element('strong', 'number', '0');
    counters.set(key, value);
    stat.append(caption, value);
    stats.append(stat);
  }

  const play = element('div', 'play');
  const board = element('div', 'board');
  board.setAttribute('role', 'img');
  const cells = Array.from({ length: 16 }, () => element('div', 'cell'));
  board.append(...cells);
  const overlay = element('div', 'overlay');
  overlay.hidden = true;
  overlay.setAttribute('aria-live', 'polite');
  const message = element('strong', 'message');
  const detail = element('span', 'detail');
  const actions = element('div', 'actions');
  const resume = button('继续挑战', () => commit(continueGame(state)), null, true);
  const replay = button('再来一局', newGame);
  actions.append(resume, replay);
  overlay.append(icon('trophy'), message, detail, actions);
  play.append(board, overlay);

  const pad = element('div', 'pad');
  const arrows = [];
  for (const [direction, label] of [['left', '左'], ['up', '上'], ['down', '下'], ['right', '右']]) {
    const btn = button('', () => step(direction), direction);
    btn.setAttribute('aria-label', `向${label}移动`);
    btn.disabled = true;
    arrows.push(btn);
    pad.append(btn);
  }
  const help = element('div', 'help', '点击棋盘后用方向键 / WASD，或直接滑动');
  panel.append(header, stats, play, help, pad);
  root.append(panel);

  function tile(value) {
    const node = element('span', 'tile', value);
    node.dataset.value = value;
    node.style.setProperty('--digits', String(value).length);
    return node;
  }

  function drawBoard(slides) {
    const values = state.board.flat();
    const arrivals = new Map();
    for (const cell of cells) cell.replaceChildren();
    board.setAttribute('aria-label', '棋盘：' + state.board.map(row =>
      row.map(n => n || '空').join('，')).join('；'));

    // Put tiles at their final coordinates and animate from the previous ones.
    // A new input can replace the entire frame without waiting for a timer.
    if (slides.length && !win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const { from, to, value } of slides) {
        const node = tile(value);
        const merging = values[to] !== value;
        arrivals.set(to, merging ? 'merged' : 'moved');
        if (from !== to || merging) {
          node.classList.add('m2048-slide');
          node.style.setProperty('--dx', from % 4 - to % 4);
          node.style.setProperty('--dy', Math.floor(from / 4) - Math.floor(to / 4));
        }
        if (merging) node.classList.add('m2048-ghost');
        cells[to].append(node);
      }
    }
    values.forEach((value, index) => {
      if (!value || arrivals.get(index) === 'moved') return;
      const node = tile(value);
      if (arrivals.size) node.classList.add(arrivals.has(index) ? 'm2048-merged' : 'm2048-spawn');
      cells[index].append(node);
    });
  }

  function render(slides = []) {
    for (const [key, node] of counters) {
      const text = String(key === 'bestTile' ? bestTile() : state[key]);
      if (node.textContent !== text) node.textContent = text;
      node.style.setProperty('--digits', text.length);
    }
    drawBoard(slides);
    const won = !state.continued && isWon(state.board);
    const over = isGameOver(state.board);
    overlay.hidden = !won && !over;
    undo.disabled = !state.history.length;
    daily.disabled = restart.disabled = false;
    daily.setAttribute('aria-pressed', String(state.seed !== null));
    daily.title = state.seed === null ? '按本地日期开始每日一局' : `每日一局 · ${state.seed}，点击切换至普通局`;
    for (const btn of arrows) btn.disabled = !overlay.hidden;
    if (!overlay.hidden) {
      message.textContent = won ? '达成 2048！' : '本局结束';
      detail.textContent = `${state.score} 分 · ${state.moves} 步`;
      resume.hidden = over;
      replay.classList.toggle('m2048-primary', over);
    }
  }

  function commit(next, slides) {
    if (next === state) return;
    state = next;
    render(slides);
    store.write(serializeGame(state));
    if (!overlay.hidden) (resume.hidden ? replay : resume).focus({ preventScroll: true });
  }

  function step(direction) {
    if (!state || !overlay.hidden) return;
    const result = moveWithSlides(state, direction);
    commit(result.state, result.slides);
  }

  on(board, 'animationend', event => {
    if (event.target.classList.contains('m2048-ghost')) event.target.remove();
  });
  // No document-level shortcuts: the workbench owns input outside this panel.
  on(panel, 'keydown', event => {
    if (!state || !overlay.hidden || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target !== panel && !event.target.closest('button')) return;
    const direction = KEYS.get(event.key.toLowerCase());
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    step(direction);
  });
  on(panel, 'pointerdown', event => {
    if (event.button === 0 && !event.target.closest('button')) focusGame();
  });

  function clearGesture() {
    if (!gesture) return;
    const { id } = gesture;
    gesture = null;
    if (board.hasPointerCapture(id)) board.releasePointerCapture(id);
  }
  on(board, 'pointerdown', event => {
    if (!state || !overlay.hidden || event.button !== 0 || !event.isPrimary || gesture) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
    if (event.isTrusted) board.setPointerCapture(event.pointerId);
  });
  on(board, 'pointerup', event => {
    if (gesture?.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    clearGesture();
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
    step(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    on(board, type, event => {
      if (gesture?.id === event.pointerId) clearGesture();
    });
  }

  function restore(saved) {
    if (events.signal.aborted) return;
    state = deserializeGame(saved);
    render();
    panel.removeAttribute('aria-busy');
    const normalized = serializeGame(state);
    if (saved !== normalized) store.write(normalized);
  }
  const saved = store.read();
  if (saved?.then) saved.then(restore);
  else restore(saved);

  return {
    dispose() {
      events.abort();
      clearGesture();
      panel.remove();
      releaseStyles();
    },
  };
}
