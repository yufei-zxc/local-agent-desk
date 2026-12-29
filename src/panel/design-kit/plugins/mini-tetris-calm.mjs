import {
  HEIGHT, WIDTH, PIECES, GAME_MODES, createTetrisGame, pieceCells, getGhostY, tryMove, tryRotate,
  hardDrop, holdCurrentPiece, stepGravity, gravityDelay, computeTetrisSummary, serializeTetrisStats, deserializeTetrisStats,
} from './tetris-core.mjs';
import { injectTetrisStyles } from './tetris-styles.mjs';

const STATS_KEY = 'mini-tetris-calm:stats:v1';
const memory = new Map();

// 宿主的 get/set 和 Web Storage 的 getItem/setItem 均可为异步方法。
function statsStore(api, win) {
  const stores = [];
  for (const getStore of [() => api.storage, () => win.localStorage, () => memory]) {
    try {
      const store = getStore();
      const get = store?.getItem ?? store?.get;
      const set = store?.setItem ?? store?.set;
      if (typeof get === 'function' && typeof set === 'function') {
        stores.push({ get: () => get.call(store, STATS_KEY), set: v => set.call(store, STATS_KEY, v) });
      }
    } catch { /* 隐私模式下读取 localStorage 属性本身也可能抛错。 */ }
  }
  return {
    async read() {
      for (const store of [...stores]) {
        try {
          const value = await store.get();
          if (value != null) return deserializeTetrisStats(value);
        } catch { stores.splice(stores.indexOf(store), 1); }
      }
      return deserializeTetrisStats(null);
    },
    async write(value) {
      while (stores.length) {
        try { await stores[0].set(value); return; }
        catch { stores.shift(); }
      }
    },
  };
}

const paths = {
  emblem: 'M21 9a9.5 9.5 0 1 1-5-6 M18 4l1 1 M7 12h4v4H7z M13 12h4v4h-4z M13 6h4v4h-4z',
  sound: 'M11 4 5.5 9H2v6h3.5l5.5 5z M15 8q4 4 0 8 M18 5q7 7 0 14',
  muted: 'M11 4 5.5 9H2v6h3.5l5.5 5z M16 9l6 6m-6 0 6-6',
  settings: 'M3 7h5m4 0h9M3 17h9m4 0h5M8 4h4v6H8zM12 14h4v6h-4z',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5.2 2c-1 .9-2.2 1.2-2.2 3 M12 17h.01',
  trophy: 'M6 3h12v6a6 6 0 0 1-12 0z M6 5H2q0 7 5.5 7 M18 5h4q0 7-5.5 7 M12 15v5 M7 21h10',
  rows: 'M3 5h18v3H3z M3 11.5h18 M3 16h18v3H3z',
  level: 'M4 20v-5h3v5z M11 20V9h3v11z M18 20V3h3v17z',
  lotus: 'M12 19C7 14 7 9 12 3c5 6 5 11 0 16Z M8.5 10C6 8 4 8 2 8q0 11 10 11T22 8c-2 0-4 0-6.5 2 M4 20q4 2 8-1 4 3 8 1',
  hold: 'M4 4h16v4H4z M5.5 8v12h13V8 M10 12h4',
  next: 'm3 6 9-4 9 4-9 4z M3 12l9 4 9-4 M3 18l9 4 9-4',
  play: 'M6 4q0-2 2-1l12 8q1.4 1 0 2L8 21q-2 1-2-1z',
  pause: 'M6 4h4v16H6z M14 4h4v16h-4z',
  restart: 'M4 10a8.5 8.5 0 1 1 1.5 7 M4 4v6h6',
  left: 'M20 12H4m7-7-7 7 7 7', right: 'M4 12h16m-7-7 7 7-7 7',
  down: 'M12 4v16m-7-7 7 7 7-7', drop: 'M12 2v14m-6-6 6 6 6-6M4 21h16',
  rotate: 'M20 10a8.5 8.5 0 1 0-1.5 7 M20 4v6h-6', close: 'M5 5l14 14M19 5 5 19',
};

const shortcuts = [
  [['←', '→'], '移动'], [['↓'], '软降'], [['Z', 'X'], '旋转'],
  [['C'], '暂存'], [['Space'], '硬降'], [['P'], '暂停'],
];

const bindings = new Map([
  ['ArrowLeft', 'left'], ['ArrowRight', 'right'], ['ArrowDown', 'down'], ['ArrowUp', 'rotate'],
  ['z', 'counter'], ['x', 'rotate'], ['c', 'hold'], [' ', 'drop'], ['p', 'pause'],
]);

const moves = {
  left: s => tryMove(s, -1, 0), right: s => tryMove(s, 1, 0), down: stepGravity,
  rotate: s => tryRotate(s, 1), counter: s => tryRotate(s, -1),
  hold: holdCurrentPiece, drop: hardDrop,
};

// 待机画面仅用于展示棋盘、莲心与虚线落点，开局始终从空盘发牌。
function stillLife() {
  const board = Array.from({ length: HEIGHT }, () => Array(WIDTH).fill(null));
  const stones = [
    ['arch', 0, 18], ['dew', 3, 19], ['bamboo', 6, 18], ['bud', 0, 16],
    ['ridge', 2, 16], ['bud', 7, 17], ['stream', 8, 16, 1],
  ];
  for (const [type, x, y, rotation] of stones) {
    for (const cell of pieceCells({ type, x, y, rotation })) board[cell.y][cell.x] = cell;
  }
  return {
    board, current: { type: 'lotus', rotation: 0, x: 3, y: 4 }, nextQueue: ['bud', 'bamboo', 'arch'],
    hold: null, holdUsed: false, score: 0, level: 1, lines: 0, blooms: 0, status: 'ready',
  };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const releaseStyles = injectTetrisStyles(doc);
  const listeners = [];
  const store = statsStore(api, win);
  let state = stillLife();
  let options = { mode: 'classic', startLevel: 1 };
  const stats = deserializeTetrisStats(null);
  let loaded = false, dirty = false, writing = false;
  let disposed = false, composing = false, sound = false, audio;
  let timer, repeat;

  function on(target, event, fn) {
    target.addEventListener(event, fn);
    listeners.push(() => target.removeEventListener(event, fn));
  }
  function el(tag, cls, text) {
    const node = doc.createElement(tag);
    node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('class', `mtc-icon mtc-icon-${name}`);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }
  function label(node, symbol, text, compact = false) {
    node.replaceChildren(icon(symbol));
    if (!compact) node.append(el('span', '', text));
    node.setAttribute('aria-label', text);
    node.title = text;
  }
  function button(cls, symbol, text, action, compact) {
    const node = el('button', `mtc-button ${cls}`);
    node.type = 'button';
    label(node, symbol, text, compact);
    // 点击游戏控件时避免在 click 之前先触发棋盘 blur。
    on(node, 'pointerdown', e => { if (focused()) e.preventDefault(); });
    on(node, 'click', action);
    return node;
  }

  const host = el('section', 'mtc');
  host.setAttribute('aria-label', '禅意方块');
  host.lang = 'zh-CN';
  const layout = el('div', 'mtc-layout');
  const header = el('header', 'mtc-header');
  const title = el('h2', 'mtc-title');
  const seal = el('span', 'mtc-seal', '静');
  seal.setAttribute('aria-hidden', 'true');
  title.append(icon('emblem'), el('span', '', '禅意方块'), seal);
  const settings = button('mtc-tool mtc-settings', 'settings', '开局设置', () => openSetup(false));
  settings.setAttribute('aria-haspopup', 'dialog');
  const mute = button('mtc-tool', 'muted', '开启音效', () => {
    sound = !sound;
    label(mute, sound ? 'sound' : 'muted', sound ? '关闭音效' : '开启音效', true);
    if (sound) chime(523);
  }, true);
  const help = button('mtc-tool mtc-guide', 'help', '玩法说明', () => {
    pause();
    renderHistory();
    dialog.showModal();
  });
  header.append(title, settings, mute, help);

  const field = el('div', 'mtc-field');
  const board = el('div', 'mtc-board');
  board.tabIndex = 0;
  board.setAttribute('role', 'application');
  board.setAttribute('aria-label', '禅意方块棋盘，方向键移动，Z、X 旋转，C 暂存，空格硬降，P 暂停');
  const grid = el('div', 'mtc-grid');
  grid.setAttribute('aria-hidden', 'true');
  const tiles = Array.from({ length: WIDTH * HEIGHT }, () => el('div', 'mtc-cell'));
  grid.append(...tiles);
  const shade = el('div', 'mtc-shade');
  shade.setAttribute('role', 'status');
  board.append(grid, shade);

  const panel = el('section', 'mtc-panel mtc-stats');
  function stat(symbol, text, cls) {
    const line = el('div', `mtc-stat ${cls}`);
    const value = el('strong', 'mtc-value', '0');
    if (symbol) line.append(icon(symbol));
    line.append(el('span', '', text), value);
    panel.append(line);
    return value;
  }
  const score = stat('', '当前得分', 'mtc-score');
  const best = stat('trophy', '最高分', 'mtc-best');
  const lines = stat('rows', '消行', 'mtc-lines');
  const level = stat('level', '等级', 'mtc-level');
  const blooms = stat('lotus', '开莲', 'mtc-blooms');

  function previewPanel(cls, symbol, text) {
    const panel = el('section', `mtc-panel mtc-${cls}`);
    const heading = el('h3', 'mtc-heading');
    heading.append(icon(symbol), el('span', '', text));
    if (cls === 'hold') heading.append(el('kbd', '', 'C'));
    panel.append(heading);
    return panel;
  }
  const hold = previewPanel('hold', 'hold', '暂存');
  const held = el('div', 'mtc-slot');
  hold.append(held);
  const upcoming = previewPanel('next', 'next', '接下来');
  const slots = Array.from({ length: 3 }, () => el('div', 'mtc-slot'));
  upcoming.append(...slots);
  const actions = el('div', 'mtc-actions');
  const primary = button('mtc-primary', 'play', '开始游戏', toggle);
  const restart = button('mtc-restart', 'restart', '重新开始', () => openSetup(true));
  restart.setAttribute('aria-haspopup', 'dialog');
  actions.append(primary, restart);
  field.append(panel, hold, board, upcoming, actions);

  const footer = el('div', 'mtc-keys');
  for (const [keys, text] of shortcuts) {
    const group = el('span', 'mtc-key');
    group.append(...keys.map(key => el('kbd', '', key)), el('span', '', text));
    footer.append(group);
  }
  const touch = el('div', 'mtc-touch');
  for (const [id, text] of Object.entries({ left: '左移', right: '右移', down: '软降', rotate: '旋转', hold: '暂存', drop: '硬降' })) {
    const control = button('mtc-pad', id, text, e => {
      if (!e.detail) act(id); // 键盘或辅助技术触发的合成点击。
    });
    on(control, 'pointerdown', e => {
      if (e.button !== 0 || state.status !== 'playing') return;
      e.preventDefault();
      control.setPointerCapture?.(e.pointerId);
      stopRepeat();
      act(id);
      if (['left', 'right', 'down'].includes(id) && state.status === 'playing') {
        repeat = win.setTimeout(function repeatMove() {
          act(id);
          if (state.status === 'playing') repeat = win.setTimeout(repeatMove, 82);
        }, 260);
      }
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) on(control, event, stopRepeat);
    touch.append(control);
  }

  // 两个入口共用一份表单。只有确认时才把草稿交给下一局。
  const setup = el('dialog', 'mtc-dialog mtc-setup');
  const setupTitle = el('h3', '');
  const speed = el('p', 'mtc-speed');
  speed.setAttribute('role', 'status');
  let draft, restarting;
  const choices = [];
  function choiceGroup(text, key, items) {
    const group = el('div', 'mtc-choices');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', text);
    for (const [value, caption] of items) {
      const item = el('button', `mtc-button mtc-${key}-${value}`, caption);
      item.type = 'button';
      choices.push({ item, key, value });
      on(item, 'click', () => {
        draft[key] = value;
        renderDraft();
      });
      group.append(item);
    }
    return group;
  }
  const modes = choiceGroup('玩法模式', 'mode', Object.entries(GAME_MODES).map(([id, mode]) => [id, `${mode.name}模式`]));
  const levels = choiceGroup('起始等级', 'level', [1, 2, 3, 4, 5].map(n => [n, n]));
  const setupActions = el('div', 'mtc-setup-actions');
  const cancel = button('mtc-cancel', 'close', '取消', () => setup.close());
  const confirm = button('mtc-primary mtc-confirm', 'play', '应用设置', () => {
    if (!setup.open) return;
    options = { mode: draft.mode, startLevel: draft.level };
    setup.close();
    renderOptions();
    if (restarting) start();
    else renderStats();
  });
  setupActions.append(cancel, confirm);
  setup.append(setupTitle, el('h4', '', '玩法模式'), modes, el('h4', '', '起始等级'), levels, speed, setupActions);

  function renderDraft() {
    for (const { item, key, value } of choices) item.setAttribute('aria-pressed', String(draft[key] === value));
    const seconds = gravityDelay(draft.level, draft.mode) / 1000;
    speed.textContent = draft.mode === 'zen'
      ? `恒定 ${seconds} 秒 / 格，升级只提高计分倍率。`
      : `起始 ${seconds} 秒 / 格，每消 10 行提速一级。`;
  }
  function openSetup(reset) {
    if (setup.open || dialog.open || (reset ? restart.disabled : settings.disabled)) return;
    pause();
    restarting = reset;
    draft = { mode: options.mode, level: options.startLevel };
    setupTitle.textContent = reset ? '重新开始？' : '开局设置';
    setup.setAttribute('aria-label', setupTitle.textContent);
    label(confirm, reset ? 'restart' : 'play', reset ? '确认重开' : '应用设置');
    renderDraft();
    setup.showModal();
  }
  function renderOptions() {
    const name = GAME_MODES[options.mode].name;
    label(settings, 'settings', `${name} · ${options.startLevel} 级`);
    settings.title = `开局设置：${name}模式，${options.startLevel} 级起`;
    settings.setAttribute('aria-label', settings.title);
  }

  const dialog = el('dialog', 'mtc-dialog mtc-help');
  dialog.setAttribute('aria-label', '玩法说明');
  const close = button('mtc-tool', 'close', '关闭', () => dialog.close(), true);
  const history = el('p', 'mtc-history');
  dialog.append(close, el('h3', '', '玩法说明'),
    el('p', '', '一次消除 1 / 2 / 3 / 4 行得 100 / 300 / 500 / 800 分，再乘当前等级。每 10 行升一级。经典模式逐级加速，禅意模式始终匀速。开局前或重开时可选模式和起始等级。'),
    el('h4', '', '并蒂开莲'),
    el('p', '', '落子后，两枚带花纹的莲心上下或左右相邻，就会一起消除。上方玉石下移，每对得 60 分 × 等级，可连续开莲。'),
    el('h4', '', '操作'),
    el('p', '', '← → 移动，↓ 软降，↑ 或 X 顺时针旋转，Z 逆时针旋转。C 暂存或交换，每次落子前限用一次。空格硬降，每格加 2 分。'),
    el('p', '', 'P 暂停或继续。离开棋盘自动暂停。玉片在顶部无法出现时本局结束。'), history);
  layout.append(header, field, footer, touch);
  host.append(el('div', 'mtc-sun'), layout, dialog, setup);
  root.append(host);

  function focused() {
    return board.getRootNode().activeElement === board;
  }
  function chime(frequency) {
    if (!sound || !win.AudioContext) return;
    try {
      audio ??= new win.AudioContext();
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.075, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.28);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start();
      oscillator.stop(audio.currentTime + 0.3);
    } catch { /* 宿主可能禁用音频。 */ }
  }

  function paint(tile, cell, ghost = false) {
    const cls = !cell ? 'mtc-cell' : ghost ? 'mtc-cell mtc-ghost'
      : `mtc-cell mtc-jade${cell.flower ? ' mtc-flower' : ''}`;
    if (tile.className !== cls) tile.className = cls;
    if (cell) {
      const color = PIECES[cell.type].color;
      if (tile.style.getPropertyValue('--jade') !== color) tile.style.setProperty('--jade', color);
    }
  }
  function preview(slot, type) {
    if (slot.dataset.type === (type || '')) return;
    slot.dataset.type = type || '';
    slot.setAttribute('aria-label', type ? PIECES[type].name : '尚未暂存');
    if (!type) {
      slot.replaceChildren(icon('lotus'));
      return;
    }
    const cells = pieceCells({ type });
    const left = Math.min(...cells.map(c => c.x)), top = Math.min(...cells.map(c => c.y));
    const shape = el('div', 'mtc-shape');
    for (const cell of cells) {
      const tile = el('div', 'mtc-cell');
      paint(tile, cell);
      tile.style.gridColumn = cell.x - left + 1;
      tile.style.gridRow = cell.y - top + 1;
      shape.append(tile);
    }
    slot.replaceChildren(shape);
  }
  function renderStats() {
    score.textContent = state.score.toLocaleString('zh-CN');
    score.style.setProperty('--digits', Math.max(5, score.textContent.length));
    best.textContent = stats.bestScore.toLocaleString('zh-CN');
    lines.textContent = state.lines;
    level.textContent = state.status === 'ready' ? options.startLevel : state.level;
    blooms.textContent = state.blooms;
    if (dialog.open) renderHistory();
  }
  function renderHistory() {
    const s = computeTetrisSummary(stats);
    const average = s.averageScore.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
    history.textContent = `已玩 ${s.gamesPlayed} 局 · 最高 ${s.bestScore} 分 · 均分 ${average}\n` +
      `最高消行 ${s.bestLines} · 累计消行 ${s.totalLines} · 最高连锁 ${s.bestBloomChain} 对`;
  }
  function render() {
    const { current, status } = state;
    const cells = state.board.flat();
    if (status !== 'gameOver') {
      for (const cell of pieceCells({ ...current, y: getGhostY(state) })) {
        if (cell.y >= 0) cells[cell.y * WIDTH + cell.x] = { ...cell, ghost: true };
      }
      for (const cell of pieceCells(current)) {
        if (cell.y >= 0) cells[cell.y * WIDTH + cell.x] = cell;
      }
    }
    tiles.forEach((tile, i) => paint(tile, cells[i], cells[i]?.ghost));
    slots.forEach((slot, i) => preview(slot, state.nextQueue[i]));
    preview(held, state.hold);
    held.dataset.used = state.holdUsed;
    renderStats();
    if (host.dataset.status === status) return;
    host.dataset.status = status;
    const playing = status === 'playing', paused = status === 'paused';
    const choices = { ready: '开始游戏', playing: '暂停游戏', paused: '继续游戏', gameOver: '再来一局' };
    label(primary, playing ? 'pause' : 'play', choices[status]);
    restart.disabled = status === 'ready';
    settings.disabled = playing || paused;
    shade.hidden = playing || status === 'ready';
    if (!shade.hidden) {
      shade.replaceChildren(icon(paused ? 'pause' : 'lotus'), el('strong', '', paused ? '已暂停' : '本局结束'),
        el('span', '', paused ? '点击继续游戏' : `${state.score} 分 · 消除 ${state.lines} 行`));
    }
  }

  // 串行写入，避免慢存储将旧分数覆盖到新记录上。
  async function flush() {
    if (!loaded || writing) return;
    writing = true;
    while (dirty) {
      dirty = false;
      await store.write(serializeTetrisStats(stats));
    }
    writing = false;
  }
  function addCount(key, delta) {
    stats[key] = Math.min(Number.MAX_SAFE_INTEGER, stats[key] + delta);
  }
  function record(previous) {
    // 按本次落子的增量累计，暂停、重开和异步载入不会重复结算旧分数。
    if (previous) {
      if (state.score === previous.score && state.lines === previous.lines) return;
      addCount('totalScore', state.score - previous.score);
      addCount('totalLines', state.lines - previous.lines);
    } else addCount('gamesPlayed', 1);
    stats.bestScore = Math.max(stats.bestScore, state.score);
    stats.bestLines = Math.max(stats.bestLines, state.lines);
    stats.bestBloomChain = Math.max(stats.bestBloomChain, state.bestBloomChain);
    dirty = true;
    void flush();
  }
  function stopRepeat() {
    win.clearTimeout(repeat);
    repeat = undefined;
  }
  function schedule() {
    win.clearTimeout(timer);
    if (state.status === 'playing') {
      timer = win.setTimeout(() => act('down', true), gravityDelay(state.level, state.mode));
    } else stopRepeat();
  }
  function pause() {
    if (state.status !== 'playing') return;
    state = { ...state, status: 'paused' };
    schedule();
    render();
  }
  function play(next) {
    state = next;
    board.focus({ preventScroll: true });
    if (!focused() || doc.hidden) pause();
    else schedule();
    render();
  }
  function start() {
    state = createTetrisGame(Math.random, options);
    record();
    play(state);
    chime(523);
  }
  function toggle() {
    if (setup.open || dialog.open) return;
    if (state.status === 'playing') pause();
    else if (state.status === 'paused') play({ ...state, status: 'playing' });
    else start();
  }
  function act(id, gravity = false) {
    if (disposed || state.status !== 'playing') return;
    if (!focused() || doc.hidden) { pause(); return; }
    const previous = state;
    state = moves[id](state);
    const locked = previous.board !== state.board;
    const over = state.status === 'gameOver';
    if (gravity || locked || over || (id === 'hold' && state !== previous)) schedule();
    if (state === previous) return;
    if (locked) record(previous);
    render();
    if (over) {
      chime(220);
      try {
        const toast = api.toast?.(`本局得分 ${state.score}，消除 ${state.lines} 行`);
        toast?.catch?.(() => {});
      } catch { /* 可选的宿主通知 */ }
    } else if (state.lines > previous.lines || state.blooms > previous.blooms) chime(784);
    else if (locked || id === 'hold') chime(392);
  }

  on(board, 'click', () => { if (state.status === 'paused') toggle(); });
  on(board, 'compositionstart', () => { composing = true; });
  on(board, 'compositionend', () => { composing = false; });
  on(board, 'keydown', event => {
    if (setup.open || dialog.open || !focused() || event.target !== board || composing || event.isComposing || event.keyCode === 229 ||
        event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return;
    const id = bindings.get(event.key.length === 1 ? event.key.toLowerCase() : event.key);
    if (!id || (state.status !== 'playing' && !(id === 'pause' && state.status === 'paused'))) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat && !['left', 'right', 'down'].includes(id)) return;
    if (id === 'pause') toggle();
    else act(id);
  });
  on(board, 'blur', () => { composing = false; pause(); });
  on(doc, 'visibilitychange', () => { if (doc.hidden || doc.visibilityState === 'hidden') pause(); });
  on(win, 'blur', pause);

  renderOptions();
  render();
  void store.read().then(saved => {
    for (const key of ['bestScore', 'bestLines', 'bestBloomChain']) stats[key] = Math.max(stats[key], saved[key]);
    for (const key of ['gamesPlayed', 'totalScore', 'totalLines']) addCount(key, saved[key]);
    loaded = true;
    if (!disposed) renderStats();
    if (dirty) void flush();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      win.clearTimeout(timer);
      stopRepeat();
      for (const off of listeners) off();
      if (dialog.open) dialog.close();
      if (setup.open) setup.close();
      if (audio) void audio.close().catch(() => {});
      host.remove();
      releaseStyles();
    },
  };
}
