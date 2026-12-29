import {
  DIFFICULTIES, createBoard, revealCell, toggleFlag, chordCell, countRemainingMines,
  getDailyMineSeed, seededMineRng, getDifficultySummary, recordMatchStats,
  serializeRecords, deserializeRecords,
} from './mines-core.mjs';
import { injectMinesStyles } from './mines-styles.mjs';

const labels = { easy: '简单', classic: '经典', medium: '中级' };
const storageKey = 'mini-minesweeper:records:v1';
const memory = new Map();

// 有些宿主连读取 localStorage 属性都会抛错，按需取得存储对象。
function recordStore(api, view) {
  const sources = [() => api.storage, () => view.localStorage, () => memory];
  async function access(records) {
    while (sources.length) {
      try {
        const store = sources[0]();
        const get = store?.getItem ?? store?.get;
        const set = store?.setItem ?? store?.set;
        if (typeof get === 'function' && typeof set === 'function') {
          if (records === undefined) return deserializeRecords(await get.call(store, storageKey));
          await set.call(store, storageKey, serializeRecords(records));
          return;
        }
      } catch {
        // 禁用存储、超出配额或宿主异步调用失败时降级。
      }
      sources.shift();
    }
  }
  return { read: () => access(), write: records => access(records) };
}

function formatTime(seconds) {
  if (seconds == null) return '--:--';
  const pad = n => String(n).padStart(2, '0');
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

const icons = {
  mine: 'M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2 M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0Z M12 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  flag: 'M5 21V4m0 0c5-4 9 4 15 0v10c-6 4-10-4-15 0Z',
  clock: 'M21 14a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM10 1h4m-2 0v4m6 2 2-2m-8 9 3-4',
  trophy: 'M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2v2a5 5 0 0 0 5 5m11-7h4v2a5 5 0 0 1-5 5m-5 3v5m-5 1h10',
  calendar: 'M7 2v5m10-5v5M3 10h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm4 11 2 2 4-4',
  chart: 'M3 3v18h18M8 16v-4m5 4V6m5 10V9',
  restart: 'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8.5 12l2.5 2.5L16 9',
  mouse: 'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0ZM12 6v4',
  wrong: 'M6 6l12 12M6 18 18 6',
};

function icon(doc, name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = doc.createElementNS(ns, 'path');
  path.setAttribute('d', icons[name]);
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('fill', name === 'mine' || name === 'flag' ? 'currentColor' : 'none');
  path.setAttribute('fill-rule', 'evenodd');
  svg.append(path);
  return svg;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const releaseStyles = injectMinesStyles(doc);
  const store = recordStore(api, doc.defaultView);
  let state, buttons, cursor, startedAt;
  let flagMode = false;
  let dailySeed = null;
  let elapsed = 0;
  let timer = null;
  let records = {};
  let disposed = false;

  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (tag === 'button') node.type = 'button';
    node.append(...children);
    return node;
  }

  const title = el('h2', 'mm-title', el('span', 'mm-logo', icon(doc, 'mine')), '极简扫雷');
  const mode = el('button', 'mm-mode', icon(doc, 'flag'), '插旗模式', el('span', 'mm-switch'));
  mode.setAttribute('role', 'switch');
  const header = el('div', 'mm-header', title, mode);
  const levels = el('div', 'mm-levels');
  levels.setAttribute('role', 'group');
  levels.setAttribute('aria-label', '难度');
  for (const [key, { rows, cols, mines }] of Object.entries(DIFFICULTIES)) {
    const chip = el('button', '', labels[key], el('span', 'mm-size', `${rows}×${cols}`));
    chip.dataset.level = key;
    chip.title = `${labels[key]} · ${mines} 颗雷`;
    levels.append(chip);
  }
  const daily = el('button', 'mm-daily', icon(doc, 'calendar'), '每日一局');
  const choices = el('div', 'mm-choices', levels, daily);

  const status = el('div', 'mm-status');
  function stat(symbol, label) {
    const value = el('b');
    status.append(el('div', 'mm-stat', el('span', '', icon(doc, symbol), label), value));
    return value;
  }
  const remaining = stat('mine', '剩余雷数');
  const clock = stat('clock', '用时');
  const best = stat('trophy', '历史最佳');
  const winsLabel = doc.createTextNode('');
  const rate = stat('chart', winsLabel);
  const restart = el('button', 'mm-reset', icon(doc, 'restart'));
  restart.title = '重新开局';
  restart.setAttribute('aria-label', restart.title);
  status.append(restart);

  const grid = el('div', 'mm-board');
  grid.setAttribute('role', 'group');
  const note = el('div', 'mm-note');
  note.setAttribute('role', 'status');
  const shortcuts = el('div', 'mm-shortcuts',
    el('span', '', el('kbd', '', '←↑↓→'), '移动'),
    el('span', '', el('kbd', '', 'F'), '插旗'),
    el('span', '', el('kbd', '', '空格'), '开格'),
  );
  const panel = el('div', 'mm-panel', header, choices, status, grid, note, shortcuts);
  const game = el('section', 'mini-minesweeper', panel);
  game.setAttribute('aria-label', '极简扫雷');

  function message(kind, symbol, text) {
    if (note.textContent === text) return;
    note.dataset.kind = kind;
    note.replaceChildren(icon(doc, symbol), text);
  }

  function showHint() {
    mode.setAttribute('aria-checked', String(flagMode));
    if (state.status === 'won') {
      message('won', 'trophy', `排雷成功！用时 ${formatTime(elapsed)}`);
    } else if (state.status === 'lost') {
      message('lost', 'mine', `踩到雷啦 · 用时 ${formatTime(elapsed)} · 纪录未变`);
    } else if (flagMode) {
      const hint = countRemainingMines(state) ? '点按方格插旗，再点一次取消' : '旗帜已用完，点按旗帜可收回';
      message('flag', 'flag', hint);
    } else if (dailySeed && state.status === 'ready') {
      message('daily', 'calendar', `${dailySeed} · 点击左上角「起」开局`);
    } else if (state.status === 'ready') {
      message('ready', 'shield', '首击安全 · 左键开格，右键插旗');
    } else {
      message('playing', 'mouse', '右键插旗 · 旗数匹配时点击数字连开');
    }
  }

  function showStats() {
    const { played, wins, winRate, bestSeconds } = getDifficultySummary(records, state.difficulty);
    best.textContent = formatTime(bestSeconds);
    winsLabel.textContent = `胜 ${wins}/${played}`;
    rate.textContent = played ? `${winRate}%` : '--';
    rate.parentElement.title = `${winsLabel.textContent} · ${rate.textContent}`;
  }

  // 顺序处理读档和每次终局，即使立即重开也要保留上一局的战绩。
  let pending = store.read().then(saved => {
    records = saved;
    if (!disposed) showStats();
  });

  function saveMatch(round, seconds) {
    pending = pending.then(() => {
      const won = round.status === 'won';
      const { bestSeconds } = getDifficultySummary(records, round.difficulty);
      records = recordMatchStats(records, round.difficulty, won, seconds);
      if (!disposed && state.difficulty === round.difficulty) showStats();
      if (!disposed && state === round && won) {
        const improved = bestSeconds === null || seconds < bestSeconds;
        message('won', 'trophy', `排雷成功！用时 ${formatTime(seconds)} · ${improved ? '新纪录！' : '纪录未变'}`);
      }
      return store.write(records);
    });
  }

  function drawCell(cell, row, col) {
    const button = buttons[row * state.cols + col];
    let face = 'covered', label = '未揭开', symbol;
    if (dailySeed && state.status === 'ready' && row === 0 && col === 0) {
      face = 'start';
      label = '每日一局起点';
    } else if (cell.flagged) {
      const wrong = state.status === 'lost' && !cell.mine;
      symbol = face = wrong ? 'wrong' : 'flag';
      label = wrong ? '误旗' : '已插旗';
    } else if (cell.revealed && cell.mine) {
      face = cell.exploded ? 'exploded' : 'mine';
      symbol = 'mine';
      label = cell.exploded ? '踩到雷' : '地雷';
    } else if (cell.revealed) {
      face = cell.adjacent ? 'number' : 'blank';
      label = cell.adjacent ? `周围有 ${cell.adjacent} 颗雷` : '空白';
    }
    if (button.dataset.face === face) return;
    button.dataset.face = face;
    button.setAttribute('aria-label', `第 ${row + 1} 行第 ${col + 1} 列，${label}`);
    if (face === 'start') {
      button.textContent = '起';
    } else if (face === 'number') {
      button.dataset.number = cell.adjacent;
      button.textContent = cell.adjacent;
    } else if (symbol) {
      button.replaceChildren(icon(doc, symbol));
    } else {
      button.replaceChildren();
    }
  }

  function draw() {
    const over = state.status === 'won' || state.status === 'lost';
    grid.setAttribute('aria-disabled', String(over));
    mode.disabled = over;
    remaining.textContent = countRemainingMines(state);
    state.cells.forEach((row, r) => row.forEach((cell, c) => drawCell(cell, r, c)));
    showHint();
  }

  function stopTimer() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function tick() {
    elapsed = Math.floor((performance.now() - startedAt) / 1000);
    clock.textContent = formatTime(elapsed);
  }

  function reset(difficulty, useDaily = Boolean(dailySeed)) {
    stopTimer();
    dailySeed = useDaily ? getDailyMineSeed() : null;
    daily.setAttribute('aria-pressed', String(useDaily));
    daily.title = useDaily ? `${dailySeed} · 点击切回随机局` : '开始今天的固定雷区';
    state = createBoard(difficulty, useDaily ? seededMineRng(dailySeed) : api.rng);
    flagMode = false;
    elapsed = 0;
    clock.textContent = formatTime(elapsed);
    showStats();
    for (const chip of levels.children) {
      chip.setAttribute('aria-pressed', String(chip.dataset.level === difficulty));
    }
    cursor = 0;
    buttons = Array.from({ length: state.rows * state.cols }, (_, i) => {
      const button = el('button', 'mm-cell');
      button.dataset.index = i;
      button.tabIndex = i === cursor ? 0 : -1;
      return button;
    });
    grid.style.setProperty('--mm-cols', state.cols);
    grid.setAttribute('aria-label', `${labels[difficulty]}扫雷棋盘，方向键移动，F 键插旗，空格开格`);
    grid.replaceChildren(...buttons);
    draw();
  }

  function select(index) {
    buttons[cursor].tabIndex = -1;
    cursor = index;
    buttons[index].tabIndex = 0;
  }

  function play(index, flag) {
    const row = Math.floor(index / state.cols);
    const col = index % state.cols;
    const revealed = state.cells[row][col].revealed;
    const mark = flag ?? (flagMode && !revealed);
    // 固定每日局的首击安全区，避免不同首击位置改变当日雷区。
    if (dailySeed && state.status === 'ready') {
      if (mark && index === 0) return;
      if (!mark && index !== 0) {
        select(0);
        buttons[0].focus();
        return;
      }
    }
    select(index);
    const action = mark ? toggleFlag : revealed ? chordCell : revealCell;
    const next = action(state, row, col);
    if (state === next) return;
    if (state.status === 'ready' && next.status !== 'ready') {
      startedAt = performance.now();
      if (next.status === 'playing') timer = setInterval(tick, 1000);
    }
    state = next;
    if (state.status === 'won' || state.status === 'lost') {
      stopTimer();
      tick();
      saveMatch(state, elapsed);
    }
    draw();
  }

  function onClick(event) {
    const button = event.target.closest('button');
    if (!button) return;
    if (button === restart) reset(state.difficulty);
    else if (button === daily) reset(state.difficulty, !dailySeed);
    else if (button === mode) {
      flagMode = !flagMode;
      showHint();
    } else if (button.dataset.level && button.dataset.level !== state.difficulty) {
      reset(button.dataset.level);
    } else if (button.dataset.index !== undefined) {
      play(Number(button.dataset.index));
    }
  }

  function onContextMenu(event) {
    const button = event.target.closest('.mm-cell');
    if (!button) return;
    event.preventDefault();
    play(Number(button.dataset.index), true);
  }

  function onKeyDown(event) {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const index = Number(event.target.dataset.index);
    const col = index % state.cols;
    let next = index;
    switch (event.key) {
      case ' ': case 'f': case 'F':
        event.preventDefault();
        if (!event.repeat) play(index, event.key !== ' ');
        return;
      case 'ArrowUp': next -= state.cols; break;
      case 'ArrowDown': next += state.cols; break;
      case 'ArrowLeft': if (col > 0) next--; break;
      case 'ArrowRight': if (col < state.cols - 1) next++; break;
      default: return;
    }
    event.preventDefault();
    if (buttons[next]) {
      select(next);
      buttons[next].focus();
    }
  }

  reset('classic');
  game.addEventListener('click', onClick);
  grid.addEventListener('contextmenu', onContextMenu);
  grid.addEventListener('keydown', onKeyDown);
  root.append(game);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      stopTimer();
      game.removeEventListener('click', onClick);
      grid.removeEventListener('contextmenu', onContextMenu);
      grid.removeEventListener('keydown', onKeyDown);
      game.remove();
      releaseStyles();
    },
  };
}
