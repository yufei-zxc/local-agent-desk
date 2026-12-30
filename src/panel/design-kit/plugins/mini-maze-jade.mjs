import {
  MAZE_SIZES, createDailyMaze, createMazeState, decodeMazeShareCode, deserializeMazeStats,
  encodeMazeShareCode, exportMazeSvg, generateMaze, serializeMazeStats, solveMazeShortestPath, stepMaze,
} from './maze-core.mjs';
import { injectMazeStyles } from './maze-styles.mjs';

export { decodeMazeShareCode, encodeMazeShareCode, exportMazeSvg };

const SVG = 'http://www.w3.org/2000/svg';
const STORAGE_KEY = 'mini-maze-jade:stats:v1';
const memory = new Map();
const names = { 11: '小径', 19: '竹林', 27: '幽境' };
const keys = new Map([
  ['arrowup', 'up'], ['w', 'up'], ['arrowdown', 'down'], ['s', 'down'],
  ['arrowleft', 'left'], ['a', 'left'], ['arrowright', 'right'], ['d', 'right'],
]);
let nextId = 0;

const icons = {
  share: 'M8 11l8-5M8 13l8 5M8 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2',
  download: 'M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5',
  back: 'M9 4 3 10l6 6M3 10h12a6 6 0 0 1 6 6v4',
  medal: 'M8 3H3v3a5 5 0 0 0 5 5M16 3h5v3a5 5 0 0 1-5 5M7 2h10v6c0 8-10 8-10 0ZM12 14v5M7 21h10M9 19h6',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4.5 2.6c-1.2.7-1.5 1.1-1.5 2.4M12 17h.01',
  close: 'M5 5l14 14M5 19 19 5',
  fork: 'M6 8v8M18 8v2c0 5-12 1-12 6M9 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  chevron: 'M6 9l6 6 6-6',
  shuffle: 'M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2q2.5 0 4-2.5M14.5 8Q16 6 18 6h3m-3-3 3 3-3 3',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M8 15l3 3 5-5',
  fog: 'M3 11a4 4 0 0 1 4-5 5.5 5.5 0 0 1 10 1 4 4 0 0 1 4 4M2 14h13m3 0h4M5 18h14M9 21h6',
  steps: 'M3 10c0-4 1.4-8 4.5-8S11 6 10 9l-.6 3H4zM4 15h5v1a2.5 2.5 0 1 1-5 0zM20 17h-5l-.7-3c-1-3-.7-7 2.3-7S21 11 21 15zM15 20h5v.5a2.5 2.5 0 0 1-5 0z',
  flag: 'M5 22V4c5-5 9 4 15 0v10c-6 4-10-5-15 0',
  timer: 'M21 14a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 5V2M9 2h6M19 7l2-2M12 9v5l3 2',
  bulb: 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zM9.5 20h5M11 23h2M10 8a2 2 0 0 1 2-2',
  route: 'M8 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8 6h10a3 3 0 1 1 0 6H6a3 3 0 1 0 0 6h10',
  restart: 'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  keyboard: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  arrow: 'M12 20V4M5 11l7-7 7 7',
};

function elements(doc) {
  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = `mj-${className}`;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function svg(tag, attrs, parent) {
    const node = doc.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    if (parent) parent.append(node);
    return node;
  }
  function icon(name) {
    const node = svg('svg', {
      viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true, class: 'mj-icon',
    });
    svg('path', { d: icons[name] }, node);
    return node;
  }
  return { el, svg, icon };
}

// Walk the boundary of the passages once, rounding only its changes of direction.
// A single filled shape avoids seams between adjacent cells at fractional zoom.
function passageOutline({ grid, size }) {
  const stride = size + 1;
  const edges = new Map();
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if (grid[y][x]) continue;
      const a = y * stride + x, b = a + 1, c = b + stride, d = a + stride;
      if (grid[y - 1][x]) edges.set(a, b);
      if (grid[y][x + 1]) edges.set(b, c);
      if (grid[y + 1][x]) edges.set(c, d);
      if (grid[y][x - 1]) edges.set(d, a);
    }
  }
  const corners = [];
  // Perfect mazes have one contour: a hole would imply a cycle of passages.
  const first = edges.keys().next().value;
  let prev = first, current = edges.get(first);
  do {
    const next = edges.get(current);
    if (current - prev !== next - current) {
      const x = current % stride, y = Math.floor(current / stride);
      const near = (id) => `${x + (id % stride - x) * 0.19} ${y + (Math.floor(id / stride) - y) * 0.19}`;
      corners.push(`${near(prev)}Q${x} ${y} ${near(next)}`);
    }
    prev = current;
    current = next;
  } while (prev !== first);
  return `M${corners.join('L')}Z`;
}

function drawMaze(svg, board, maze, id) {
  const { size, start, goal, optimalPath } = maze;
  const ref = (name) => `url(#${id}-${name})`;
  const at = ({ x, y }) => `translate(${x + 0.5} ${y + 0.5})`;
  const points = (path) => path.map(({ x, y }) => `${x + 0.5},${y + 0.5}`).join(' ');
  const canvas = svg('svg', { class: 'mj-grid', viewBox: `0 0 ${size} ${size}`, 'aria-hidden': true });
  const defs = svg('defs', {}, canvas);
  function gradient(name, colors, radial = false) {
    const grad = svg(radial ? 'radialGradient' : 'linearGradient', {
      id: `${id}-${name}`, ...(radial ? { cx: '.32', cy: '.23', r: '.8' } : { x2: '65%', y2: '100%' }),
    }, defs);
    colors.forEach((color, i) => svg('stop', {
      offset: i / (colors.length - 1), 'stop-color': color,
    }, grad));
  }
  gradient('ink', ['var(--mj-ink-a)', 'var(--mj-ink-b)', 'var(--mj-ink-c)']);
  gradient('jade', ['#c7ffe4', '#43e7ae', '#09aa7b', '#006348'], true);
  gradient('mist', ['var(--mj-mist-a)', 'var(--mj-mist-b)', 'var(--mj-mist-a)']);
  const full = { width: size, height: size };
  svg('rect', { ...full, rx: .28, fill: ref('ink') }, canvas);
  const d = passageOutline(maze);
  svg('path', { d, fill: 'var(--mj-path)', stroke: 'var(--mj-bevel)', 'stroke-width': .067 }, canvas);
  svg('path', { d, fill: 'none', stroke: '#072c23', 'stroke-opacity': .18, 'stroke-width': .061,
    transform: 'translate(0 .046)' }, canvas);

  const line = { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  const trail = svg('polyline', {
    ...line, stroke: 'var(--mj-trail)', 'stroke-width': .22, 'stroke-dasharray': '.01 .99',
  }, canvas);
  svg('circle', { transform: at(start), r: .25, fill: 'var(--mj-path)', stroke: 'var(--mj-trail)', 'stroke-width': .09 }, canvas);

  const blur = svg('filter', { id: `${id}-blur`, filterUnits: 'userSpaceOnUse', x: 0, y: 0, ...full }, defs);
  svg('feGaussianBlur', { stdDeviation: .54 }, blur);
  const mask = svg('mask', { id: `${id}-mask`, maskUnits: 'userSpaceOnUse', x: 0, y: 0, ...full }, defs);
  svg('rect', { ...full, fill: 'white' }, mask);
  const clear = svg('g', { filter: ref('blur') }, mask);
  const explored = svg('polyline', { ...line, stroke: 'black', 'stroke-width': 3.35 }, clear);
  const sight = svg('circle', { r: 3.15, fill: 'black' }, clear);
  const fog = svg('rect', { ...full, rx: .28, fill: ref('mist'), opacity: .965, mask: ref('mask'), 'data-layer': 'fog' }, canvas);
  const answer = svg('polyline', {
    ...line, points: points(optimalPath), stroke: 'var(--mj-answer)', 'stroke-width': .15,
    'stroke-dasharray': '.29 .28', 'data-layer': 'answer',
  }, canvas);
  const seal = svg('g', { transform: at(goal) }, canvas);
  svg('rect', { x: -.4, y: -.4, width: .8, height: .8, rx: .14, fill: '#c3432e', stroke: '#ffdfaf', 'stroke-width': .04 }, seal);
  svg('text', { transform: 'scale(.025)', x: 0, y: 8, 'text-anchor': 'middle', 'font-size': 23,
    'font-weight': 700, fill: '#fff8dd' }, seal).textContent = '终';
  const hint = svg('g', { 'data-layer': 'hint' }, canvas);
  const light = svg('g', { class: 'mj-light' }, hint);
  svg('circle', { r: .47, fill: '#ffca47', opacity: .55 }, light);
  svg('path', { d: 'M0-.36Q.06-.07.33 0Q.06.07 0 .36Q-.06.07-.33 0Q-.06-.07 0-.36', fill: '#cf7811', stroke: '#fff9bf', 'stroke-width': .04 }, light);
  const player = svg('g', { 'data-layer': 'player' }, canvas);
  svg('circle', { r: .51, fill: '#00c494', opacity: .22 }, player);
  svg('circle', { r: .372, fill: ref('jade'), stroke: '#fffef3', 'stroke-width': .079 }, player);
  svg('circle', { r: .071, cx: -.11, cy: -.15, fill: '#f7fff1' }, player);
  board.replaceChildren(canvas);

  const display = (node, show) => node.setAttribute('display', show ? 'inline' : 'none');
  return (state, mist, showAnswer, next) => {
    const path = points(state.path);
    trail.setAttribute('points', path);
    explored.setAttribute('points', path);
    sight.setAttribute('transform', at(state.position));
    player.setAttribute('transform', at(state.position));
    display(fog, mist && !state.won);
    display(answer, showAnswer);
    display(hint, next);
    if (next) hint.setAttribute('transform', at(next));
    const { x, y } = state.position;
    board.setAttribute('aria-label', `${size} 行迷宫，第 ${y + 1} 行第 ${x + 1} 列，方向键或 WASD 移动`);
  };
}

function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

// Support both Storage-like and asynchronous workbench adapters.
function statsStore(api, view) {
  const stores = [() => api.storage, () => view.localStorage, () => memory];
  async function access(write, value) {
    for (const getStore of stores) {
      try {
        const store = getStore();
        if (!store) continue;
        const read = store.getItem ?? store.get;
        const save = store.setItem ?? store.set;
        if (typeof read !== 'function' || typeof save !== 'function') continue;
        if (write) {
          await save.call(store, STORAGE_KEY, value);
          return;
        }
        const raw = await read.call(store, STORAGE_KEY);
        if (raw != null) return deserializeMazeStats(raw);
      } catch { /* The host or browser may deny storage. */ }
    }
    return deserializeMazeStats(null);
  }
  // Queue wins behind a pending initial read and preserve write order.
  let ready = access(false);
  return {
    read: () => ready,
    add(size, elapsed, ratio, fog, assisted) {
      ready = ready.then(async (stats) => {
        const record = stats[size];
        record.wins++;
        if (fog) record.fogWins++;
        if (assisted) record.assistedWins++;
        else {
          record.bestTimeMs = Math.min(record.bestTimeMs ?? Infinity, elapsed);
          record.bestStepRatio = Math.min(record.bestStepRatio ?? Infinity, ratio);
        }
        await access(true, serializeMazeStats(stats));
        return stats;
      });
    },
  };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const release = injectMazeStyles(doc);
  const { el, svg, icon } = elements(doc);
  const id = `maze-jade-${++nextId}`;
  const store = statsStore(api, view);
  let disposed = false;
  const removers = [];
  function on(target, event, handler) {
    target.addEventListener(event, handler);
    removers.push(() => target.removeEventListener(event, handler));
  }
  function button(action, label, symbol, handler) {
    const node = el('button', 'button');
    node.type = 'button';
    node.setAttribute('data-action', action);
    if (symbol) node.append(icon(symbol));
    node.append(el('span', 'label', label));
    on(node, 'click', handler);
    return node;
  }
  function notify(message) {
    if (typeof api.toast === 'function') api.toast(message);
  }
  const app = el('section', 'app');
  app.setAttribute('aria-label', '墨竹迷宫');
  const scene = el('div', 'scene');
  const header = el('header', 'header');
  const title = el('h1', 'title', '墨竹迷宫');
  const brand = svg('svg', { class: 'mj-brand', viewBox: '0 0 42 42', 'aria-hidden': true });
  svg('path', { d: 'M4 1L37 1.5Q41 1 41 6L40.7 37Q41 41 36 41L5 40.6Q1 41 1 36L1.5 5Q1 1 4 1', fill: 'var(--mj-red)' }, brand);
  svg('path', { d: 'M15 6H6V36H19V28H13V20H21V6H36V28H27V36H36M6 13H14M21 13H29V21H21', fill: 'none', stroke: '#fff5de', 'stroke-width': 2.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, brand);
  const nav = el('div', 'nav');
  const share = button('share', '分享与导出', 'share', showShare);
  share.title = '复制 / 导入分享码、下载迷宫 SVG';
  nav.append(share, button('records', '闯关记录', 'medal', showRecords), button('help', '玩法说明', 'help', showHelp));
  header.append(brand, title, nav);

  const tools = el('div', 'tools');
  const sizes = el('div', 'sizes');
  sizes.setAttribute('role', 'group');
  sizes.setAttribute('aria-label', '迷宫尺寸');
  let size = 19, daily = false, mist = false;
  const sizeButtons = MAZE_SIZES.map((n) => {
    const b = button(`size-${n}`, names[n], null, () => {
      if (n === size) return;
      size = n;
      newGame(daily);
    });
    b.append(el('span', 'dimension', `${n}×${n}`));
    sizes.append(b);
    return b;
  });
  const picker = el('label', 'picker');
  const algorithm = el('select', 'algorithm');
  algorithm.setAttribute('aria-label', '生成算法');
  for (const [value, label] of [['backtracker', '长廊回溯'], ['prims', '多岔 Prim']]) {
    const option = el('option', '', label);
    option.value = value;
    algorithm.append(option);
  }
  algorithm.value = 'backtracker';
  on(algorithm, 'change', () => newGame(daily));
  picker.append(icon('fork'), algorithm, icon('chevron'));
  const random = button('random', '随机新图', 'shuffle', () => newGame(false));
  const today = button('daily', '每日一迷', 'calendar', () => newGame(true));
  const fog = button('fog', '薄雾模式', 'fog', () => {
    mist = !mist;
    if (!mist || !state.steps) fullMist = mist;
    render();
    focusBoard();
  });
  fog.setAttribute('role', 'switch');
  fog.append(el('span', 'toggle'));
  tools.append(sizes, picker, random, today, fog);

  const game = el('div', 'game');
  const meters = el('div', 'meters');
  function metric(name, symbol, label) {
    const item = el('div', 'metric');
    const value = el('strong', 'value');
    value.setAttribute('data-metric', name);
    item.append(icon(symbol), el('span', '', label), value);
    if (name === 'par') item.append(el('span', 'par', 'Par'));
    meters.append(item);
    return value;
  }
  const steps = metric('steps', 'steps', '步数');
  const par = metric('par', 'flag', '最短');
  const time = metric('time', 'timer', '用时');
  const frame = el('div', 'frame');
  const board = el('div', 'board');
  board.tabIndex = 0;
  board.setAttribute('role', 'application');
  const focusBoard = () => board.focus({ preventScroll: true });
  frame.append(board);
  for (let i = 0; i < 4; i++) frame.append(el('i', 'corner'));

  const review = el('div', 'review');
  const backtracks = el('strong');
  const exploration = el('strong');
  const fraction = el('span', 'fraction');
  const progress = el('progress', 'progress');
  progress.setAttribute('aria-label', '通路探索率');
  backtracks.setAttribute('data-metric', 'backtracks');
  exploration.setAttribute('data-metric', 'exploration');
  fraction.setAttribute('data-metric', 'visited');
  review.append(icon('back'), el('span', '', '回退'), backtracks, el('span', '', '步'), progress,
    el('span', '', '探索率'), exploration, fraction);
  const completion = el('div', 'completion');
  completion.setAttribute('role', 'status');
  const stars = el('span', 'stars');
  const result = el('strong', 'result');
  const recap = el('span', 'recap');
  completion.append(stars, result, recap);
  const actions = el('div', 'actions');
  const hint = button('hint', '单步提示', 'bulb', () => {
    const { grid, goal } = state.maze;
    next = solveMazeShortestPath(grid, size, state.position, goal)[1];
    render();
    focusBoard();
  });
  const answer = button('answer', '显示答案', 'route', () => {
    showAnswer = !showAnswer;
    if (showAnswer && !state.won && !assisted) {
      assisted = true;
      notify('已显示最短路径，本局记为辅助通关');
    }
    render();
    focusBoard();
  });
  const restart = button('restart', '重走本题', 'restart', () => startGame(state.maze));
  actions.append(hint, answer, restart);
  const note = el('div', 'note');
  const instructions = el('span');
  note.append(icon('keyboard'), instructions);
  const pad = el('div', 'pad');
  for (const [dir, label] of [['up', '上'], ['left', '左'], ['down', '下'], ['right', '右']]) {
    const key = button(dir, label, 'arrow', () => { move(dir); focusBoard(); });
    key.setAttribute('aria-label', `向${label}移动`);
    pad.append(key);
  }
  game.append(meters, frame, review, completion, actions, pad, note);
  const dialog = el('dialog', 'dialog');
  const dialogTitle = el('h2', 'heading');
  dialogTitle.id = `${id}-title`;
  dialog.setAttribute('aria-labelledby', dialogTitle.id);
  const content = el('div', 'content');
  const close = button('close', '关闭', 'close', () => dialog.close());
  close.setAttribute('aria-label', '关闭');
  dialog.append(dialogTitle, close, content);

  // Reuse the form and its handlers whenever this dialog is reopened.
  const sharePanel = el('div', 'share');
  const shareStatus = el('div', 'share-status');
  shareStatus.setAttribute('role', 'status');
  function codeRow(name, label, action) {
    const caption = el('label', 'caption', label);
    const row = el('div', 'code-row');
    const input = el('input', 'code');
    input.id = caption.htmlFor = `${id}-${name}`;
    input.name = name;
    input.autocomplete = 'off';
    input.spellcheck = false;
    row.append(input, action);
    sharePanel.append(caption, row);
    return input;
  }
  const code = codeRow('share-code', '本题分享码', button('copy-code', '复制', 'copy', copyCode));
  code.readOnly = true;
  on(code, 'click', () => code.select());
  const incoming = codeRow('import-code', '导入分享码', button('import-code', '导入', null, importCode));
  incoming.placeholder = '例如 M11-B-701';
  on(incoming, 'keydown', event => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      importCode();
    }
  });
  const printRow = el('div', 'print-row');
  const include = el('input');
  include.name = 'include-solution';
  include.type = 'checkbox';
  on(include, 'change', describePrint);
  const printLabel = el('label', 'print-label');
  printLabel.append(include, el('span', '', '含参考答案'));
  printRow.append(printLabel, button('download-svg', '下载迷宫 SVG', 'download', download));
  sharePanel.append(printRow, shareStatus);
  const downloads = new Map();
  scene.append(header, tools, game);
  app.append(scene, dialog);
  root.append(app);

  function showShare() {
    dialogTitle.textContent = '分享与导出';
    code.value = encodeMazeShareCode(state.maze);
    incoming.value = '';
    include.checked = false;
    describePrint();
    content.replaceChildren(sharePanel);
    dialog.showModal();
  }
  function describePrint() {
    shareStatus.textContent = include.checked && !state.won ? '下载含答案版会记为辅助通关。' : 'SVG 可独立打开并打印。';
  }
  async function copyCode() {
    const text = code.value;
    const active = () => !disposed && dialog.open && content.lastChild === sharePanel && code.value === text;
    try {
      await view.navigator.clipboard.writeText(text);
    } catch {
      if (!active()) return;
      code.focus();
      code.select();
      shareStatus.textContent = '分享码已全选，请手动复制。';
      return;
    }
    if (active()) shareStatus.textContent = '已复制分享码。';
  }
  function importCode() {
    let params;
    try {
      params = decodeMazeShareCode(incoming.value);
    } catch {
      shareStatus.textContent = '分享码无效，请检查尺寸、算法与种子。';
      incoming.focus();
      incoming.select();
      return;
    }
    const maze = generateMaze(params.size, params);
    dialog.close();
    daily = false;
    startGame(maze);
    notify('已导入分享迷宫');
  }
  function revoke(url) {
    if (!downloads.has(url)) return;
    const timer = downloads.get(url);
    if (timer !== null) view.clearTimeout(timer);
    downloads.delete(url);
    view.URL.revokeObjectURL(url);
  }
  function download() {
    const includeSolution = include.checked;
    const link = el('a');
    let url;
    try {
      const source = exportMazeSvg(state.maze, { includeSolution });
      const blob = new view.Blob([source], { type: 'image/svg+xml;charset=utf-8' });
      url = view.URL.createObjectURL(blob);
      downloads.set(url, null);
      // Let the browser consume the URL in a later task. Each download owns its timer.
      downloads.set(url, view.setTimeout(() => revoke(url), 1000));
      link.href = url;
      link.download = `${code.value}${includeSolution ? '-solution' : ''}.svg`;
      link.hidden = true;
      sharePanel.append(link);
      link.click();
    } catch {
      revoke(url);
      shareStatus.textContent = '当前环境无法下载 SVG。';
      return;
    } finally {
      link.remove();
    }
    if (includeSolution && !state.won) {
      assisted = true;
      render();
      shareStatus.textContent = '已下载参考答案，本局记为辅助通关。';
    } else {
      shareStatus.textContent = includeSolution ? '已下载参考答案。' : '已下载空白迷宫。';
    }
  }
  function showHelp() {
    dialogTitle.textContent = '玩法说明';
    content.replaceChildren();
    for (const [title, text] of [
      ['行走', '从左上玉珠出发，抵达右下红印。点击迷宫后用方向键或 WASD 移动，也可点击同一直道上的位置快进。'],
      ['探路', '折返会擦去足迹，但仍累计步数。首次移动开始计时。薄雾中只能看清近处和来路，全程开启才计入薄雾通关。'],
      ['探索', '回退步数只计算沿足迹退回的格数。探索率为到访过的通路格占比，包含起点和快进途中的每一格。'],
      ['解谜', '单步提示用金色光点标出下一步。显示答案会将本局标记为辅助通关。重走本题可重新挑战。'],
      ['评分', '效率 = 最短步数（Par）÷ 实际步数。最短路线三星，效率达 80% 两星，其余一星。每日一迷按 UTC 日期更新。'],
    ]) content.append(el('strong', '', title), el('p', '', text));
    dialog.showModal();
  }
  async function showRecords() {
    dialogTitle.textContent = '闯关记录';
    content.replaceChildren();
    dialog.showModal();
    const stats = await store.read();
    if (disposed || !dialog.open || dialogTitle.textContent !== '闯关记录') return;
    for (const n of MAZE_SIZES) {
      const { wins, fogWins, assistedWins, bestTimeMs, bestStepRatio } = stats[n];
      const best = bestTimeMs === null ? '—' : formatTime(bestTimeMs);
      const ratio = bestStepRatio === null ? '—' : `${bestStepRatio.toFixed(2)} × Par`;
      content.append(el('strong', '', `${names[n]} · ${n}×${n}`),
        el('p', '', `通关 ${wins} 次　薄雾 ${fogWins} 次　辅助 ${assistedWins} 次`),
        el('p', '', `最快 ${best}　最佳步数 ${ratio}`));
    }
    content.append(el('small', '', '辅助通关不参与最佳成绩。'));
  }

  let state, paint, next, showAnswer, assisted, fullMist, dateKey, visited, totalPassages;
  let elapsed = 0, since = null, timer = null;
  const hidden = () => doc.hidden || doc.visibilityState === 'hidden';
  const now = () => view.performance.now();
  function tick() {
    time.textContent = formatTime(elapsed + (since === null ? 0 : now() - since));
  }
  function pause() {
    if (since === null) return;
    elapsed += now() - since;
    since = null;
    view.clearInterval(timer);
    timer = null;
    tick();
  }
  function resume() {
    if (since !== null || !state.steps || state.won || hidden()) return;
    since = now();
    timer = view.setInterval(tick, 250);
  }
  on(doc, 'visibilitychange', () => hidden() ? pause() : resume());

  function render() {
    steps.textContent = String(state.steps);
    // Each reversal both costs a step and shortens the net path by one.
    const returns = (state.steps - (state.path.length - 1)) / 2;
    const rate = `${(100 * visited.size / totalPassages).toFixed(2)}%`;
    const cells = `${visited.size}/${totalPassages}`;
    backtracks.textContent = String(returns);
    progress.value = visited.size;
    exploration.textContent = rate;
    fraction.textContent = cells;
    review.hidden = state.won;
    recap.textContent = state.won ? `回退 ${returns} 步 · 探索率 ${rate}（${cells}）` : '';
    fog.setAttribute('aria-checked', String(mist));
    answer.setAttribute('aria-pressed', String(showAnswer));
    answer.lastChild.textContent = showAnswer ? '隐藏答案' : '显示答案';
    hint.disabled = state.won;
    completion.hidden = !state.won;
    instructions.textContent = [daily && dateKey, assisted && '辅助模式', '方向键 / WASD 移动', '点击直道可快进'].filter(Boolean).join(' · ');
    paint(state, mist, showAnswer, next);
  }
  function startGame(maze, focus = true) {
    pause();
    state = createMazeState(maze);
    size = maze.size;
    algorithm.value = maze.algorithm;
    visited = new Set([maze.start.y * size + maze.start.x]);
    totalPassages = maze.grid.flat().filter(tile => tile === 0).length;
    progress.max = totalPassages;
    elapsed = 0;
    tick();
    next = null;
    showAnswer = assisted = false;
    fullMist = mist;
    par.textContent = String(maze.optimalLength);
    sizeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(MAZE_SIZES[i] === size)));
    today.setAttribute('aria-pressed', String(daily));
    paint = drawMaze(svg, board, maze, id);
    render();
    if (focus) focusBoard();
  }
  function newGame(isDaily, focus = true) {
    daily = isDaily;
    dateKey = new Date().toISOString().slice(0, 10);
    const kind = algorithm.value;
    const maze = daily ? createDailyMaze(dateKey, size, kind) :
      generateMaze(size, { algorithm: kind, seed: Math.floor(Math.random() * 4294967296) });
    startGame(maze, focus);
    if (daily) notify(`每日一迷 · ${dateKey}`);
  }
  function finish() {
    pause();
    const ratio = state.steps / state.maze.optimalLength;
    const count = ratio === 1 ? 3 : ratio <= 1.25 ? 2 : 1;
    stars.textContent = '★'.repeat(count) + '☆'.repeat(3 - count);
    const mode = assisted ? '辅助通关' : fullMist ? '薄雾通关' : '成功通关';
    result.textContent = `${mode} · 效率 ${Math.round(100 / ratio)}%`;
    store.add(size, Math.round(elapsed), ratio, fullMist, assisted);
    notify(result.textContent);
  }
  function move(dir, distance = 1) {
    if (state.won || hidden() || dialog.open) return;
    let target = state;
    const crossed = [];
    for (let i = 0; i < distance && !target.won; i++) {
      const moved = stepMaze(target, dir);
      if (moved === target) return; // A click across a wall is not a partial move.
      target = moved;
      crossed.push(target.position.y * size + target.position.x);
    }
    if (target === state) return;
    for (const cell of crossed) visited.add(cell);
    state = target;
    next = null;
    if (state.won) finish();
    else resume();
    render();
  }
  on(board, 'keydown', (event) => {
    const active = (board.getRootNode?.() ?? doc).activeElement;
    if (active !== board || event.isComposing || event.keyCode === 229 || event.altKey ||
        event.metaKey || event.ctrlKey || event.defaultPrevented) return;
    const dir = keys.get(event.key.toLowerCase());
    if (!dir) return;
    event.preventDefault();
    move(dir);
  });
  on(board, 'click', (event) => {
    focusBoard();
    const rect = board.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) * size / rect.width);
    const y = Math.floor((event.clientY - rect.top) * size / rect.height);
    if (state.maze.grid[y]?.[x] !== 0) return;
    const dx = x - state.position.x, dy = y - state.position.y;
    if (dx && dy) return;
    move(dx ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'), Math.abs(dx || dy));
  });
  newGame(false, false);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      pause();
      for (const url of downloads.keys()) revoke(url);
      for (const remove of removers) remove();
      if (dialog.open) dialog.close();
      app.remove();
      release();
    },
  };
}
