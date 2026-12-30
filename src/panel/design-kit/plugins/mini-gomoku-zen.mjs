import {
  BOARD_SIZE,
  createGomokuGame,
  deserializeGomokuStats,
  exportGameNotation,
  formatMove,
  importGameNotation,
  placeStone,
  pickAiMove,
  serializeGomokuStats,
  undoMove,
} from './gomoku-core.mjs';
import { injectGomokuStyles } from './gomoku-styles.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_SIZE = 600;
const GRID_START = 42;
const GRID_STEP = 36.8571428571;
const STATS_KEY = 'mini-gomoku-zen:stats:v1';
const memoryStore = new Map();

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgElement(doc, tag, attributes = {}) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

function append(parent, ...children) {
  for (const child of children) if (child) parent.appendChild(child);
  return parent;
}

function clearChildren(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function opposite(color) {
  return color === 1 ? 2 : 1;
}

function colorName(color) {
  return color === 1 ? '黑' : '白';
}

function storageAdapter(candidate) {
  if (!candidate || typeof candidate !== 'object') return null;
  if (typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') {
    return {
      getItem: (key) => candidate.getItem(key),
      setItem: (key, value) => candidate.setItem(key, value),
    };
  }
  if (typeof candidate.get === 'function' && typeof candidate.set === 'function') {
    return {
      getItem: (key) => candidate.get(key),
      setItem: (key, value) => candidate.set(key, value),
    };
  }
  return null;
}

function createStorage(api) {
  const candidates = [];
  const apiStorage = storageAdapter(api?.storage);
  if (apiStorage) candidates.push(apiStorage);
  try {
    const local = storageAdapter(globalThis.localStorage);
    if (local) candidates.push(local);
  } catch {
    // Access to localStorage can be denied by a browser privacy policy.
  }
  candidates.push({
    getItem: (key) => memoryStore.get(key) ?? null,
    setItem: (key, value) => memoryStore.set(key, value),
  });

  return {
    getItem(key) {
      for (const candidate of candidates) {
        try {
          const value = candidate.getItem(key);
          if (value !== null && value !== undefined) return value;
        } catch {
          // Try the next persistence tier.
        }
      }
      return null;
    },
    setItem(key, value) {
      for (const candidate of candidates) {
        try {
          candidate.setItem(key, value);
          return true;
        } catch {
          // Try the next persistence tier.
        }
      }
      return false;
    },
  };
}

function readDatasetCoordinate(node) {
  let current = node;
  while (current) {
    const row = current.dataset?.row ?? current.getAttribute?.('data-row');
    const col = current.dataset?.col ?? current.getAttribute?.('data-col');
    if (row !== undefined && col !== undefined) {
      const parsedRow = Number(row);
      const parsedCol = Number(col);
      if (Number.isInteger(parsedRow) && Number.isInteger(parsedCol)) {
        return { row: parsedRow, col: parsedCol };
      }
    }
    current = current.parentNode;
  }
  return null;
}

function coordinateFromPointer(board, event) {
  const fromTarget = readDatasetCoordinate(event?.target);
  if (fromTarget) return fromTarget;
  if (!Number.isFinite(event?.clientX) || !Number.isFinite(event?.clientY)) return null;
  const rect = typeof board.getBoundingClientRect === 'function'
    ? board.getBoundingClientRect()
    : { left: 0, top: 0, width: VIEW_SIZE, height: VIEW_SIZE };
  if (!rect.width || !rect.height) return null;
  const x = ((event.clientX - rect.left) / rect.width) * VIEW_SIZE;
  const y = ((event.clientY - rect.top) / rect.height) * VIEW_SIZE;
  return {
    row: Math.round((y - GRID_START) / GRID_STEP),
    col: Math.round((x - GRID_START) / GRID_STEP),
  };
}

function setText(node, value) {
  node.textContent = String(value);
}

function makeOption(doc, value, label) {
  const option = element(doc, 'option', '', label);
  option.value = value;
  return option;
}

function makeRecordLine(doc, label) {
  const line = element(doc, 'div', 'mgz-record-line');
  const name = element(doc, 'span', '', label);
  const value = element(doc, 'strong', '', '0');
  append(line, name, value);
  return { line, value };
}

function stateAfterResign(state) {
  return Object.freeze({
    ...state,
    winner: state.mode === 'ai' ? opposite(state.humanColor) : opposite(state.turn),
    winLine: Object.freeze([]),
    status: 'won',
  });
}

/**
 * Mount the self-contained workbench plugin. All DOM nodes are created with
 * DOM APIs; no markup string is evaluated or inserted.
 */
export function mount(root, api = {}) {
  if (!root || typeof root.appendChild !== 'function') {
    throw new TypeError('mini-gomoku-zen.mount requires a DOM root element');
  }
  const doc = root.ownerDocument || globalThis.document;
  if (!doc || typeof doc.createElement !== 'function' || typeof doc.createElementNS !== 'function') {
    throw new TypeError('mini-gomoku-zen.mount requires a document');
  }

  const releaseStyles = injectGomokuStyles(doc);
  const storage = createStorage(api);
  let stats = deserializeGomokuStats(storage.getItem(STATS_KEY));
  let disposed = false;
  let aiTimer = null;
  let gameRecorded = false;
  let cursor = { row: 7, col: 7 };
  let hint = null;
  let reviewIndex = null;
  let reviewStates = [];
  let gameState = createGomokuGame({ mode: 'ai', humanColor: 1, difficulty: 'normal' });
  const listeners = [];

  const wrapper = element(doc, 'section', 'mini-gomoku-zen');
  const app = element(doc, 'div', 'mgz-app');
  const header = element(doc, 'header', 'mgz-header');
  const title = element(doc, 'h1', 'mgz-title');
  append(title, element(doc, 'span', '', '禅意五子棋'), element(doc, 'span', 'mgz-subtitle', 'MINI GOMOKU ZEN'));

  const toolbar = element(doc, 'div', 'mgz-toolbar');
  const modeField = element(doc, 'label', 'mgz-field');
  const modeCaption = element(doc, 'span', '', '对局模式');
  const modeSelect = element(doc, 'select');
  append(modeSelect, makeOption(doc, 'ai', '人机对弈'), makeOption(doc, 'local', '双人同屏'));
  append(modeField, modeCaption, modeSelect);

  const colorField = element(doc, 'label', 'mgz-field');
  const colorCaption = element(doc, 'span', '', '执子选择');
  const colorSelect = element(doc, 'select');
  append(colorSelect, makeOption(doc, '1', '黑先'), makeOption(doc, '2', '白后'));
  append(colorField, colorCaption, colorSelect);

  const difficultyField = element(doc, 'label', 'mgz-field');
  const difficultyCaption = element(doc, 'span', '', 'AI 难度');
  const difficultySelect = element(doc, 'select');
  append(difficultySelect,
    makeOption(doc, 'easy', '初学'),
    makeOption(doc, 'normal', '进取'),
    makeOption(doc, 'hard', '沉思'),
  );
  append(difficultyField, difficultyCaption, difficultySelect);
  append(toolbar, modeField, colorField, difficultyField);
  append(header, title, toolbar);

  const boardPanel = element(doc, 'main', 'mgz-board-panel');
  const boardShell = element(doc, 'div', 'mgz-board-shell');
  const board = svgElement(doc, 'svg', {
    class: 'mgz-board',
    viewBox: `0 0 ${VIEW_SIZE} ${VIEW_SIZE}`,
    role: 'grid',
    tabindex: '0',
    'aria-label': '15乘15五子棋棋盘，使用方向键移动，空格或回车落子',
  });
  boardShell.appendChild(board);
  const boardNote = element(doc, 'p', 'mgz-board-note', '点击棋盘，或聚焦后用方向键选位');
  append(boardPanel, boardShell, boardNote);

  const side = element(doc, 'aside', 'mgz-side');
  const statusCard = element(doc, 'section', 'mgz-card');
  const statusTitle = element(doc, 'h2', 'mgz-card-title', '对局状态');
  const turn = element(doc, 'p', 'mgz-turn');
  const turnSwatch = element(doc, 'span', 'mgz-turn-swatch');
  const turnText = element(doc, 'span', '', '黑方回合');
  append(turn, turnSwatch, turnText);
  const count = element(doc, 'p', 'mgz-count', '手数 0 / 225');
  const message = element(doc, 'p', 'mgz-message', '');
  append(statusCard, statusTitle, turn, count, message);

  const actionCard = element(doc, 'section', 'mgz-card');
  const actionTitle = element(doc, 'h2', 'mgz-card-title', '行棋');
  const actions = element(doc, 'div', 'mgz-actions');
  const undoButton = element(doc, 'button', 'mgz-button', '悔棋');
  const hintButton = element(doc, 'button', 'mgz-button', '提示');
  const resignButton = element(doc, 'button', 'mgz-button', '认输');
  undoButton.type = 'button';
  hintButton.type = 'button';
  resignButton.type = 'button';
  append(actions, undoButton, hintButton, resignButton);
  append(actionCard, actionTitle, actions);

  const reviewCard = element(doc, 'section', 'mgz-card');
  const reviewTitle = element(doc, 'h2', 'mgz-card-title', '复盘浏览');
  const reviewActions = element(doc, 'div', 'mgz-actions');
  const reviewFirstButton = element(doc, 'button', 'mgz-button', '首手');
  const reviewPreviousButton = element(doc, 'button', 'mgz-button', '上一手');
  const reviewNextButton = element(doc, 'button', 'mgz-button', '下一手');
  const reviewEndButton = element(doc, 'button', 'mgz-button', '终局');
  const reviewResumeButton = element(doc, 'button', 'mgz-button', '返回实战');
  for (const button of [reviewFirstButton, reviewPreviousButton, reviewNextButton, reviewEndButton, reviewResumeButton]) {
    button.type = 'button';
  }
  append(reviewActions, reviewFirstButton, reviewPreviousButton, reviewNextButton, reviewEndButton, reviewResumeButton);
  const reviewSlider = element(doc, 'input');
  reviewSlider.type = 'range';
  reviewSlider.setAttribute('min', '0');
  reviewSlider.setAttribute('max', '0');
  reviewSlider.setAttribute('value', '0');
  reviewSlider.setAttribute('aria-label', '复盘步数');
  const reviewProgress = element(doc, 'output', 'mgz-review-progress', '实战');
  append(reviewCard, reviewTitle, reviewActions, reviewSlider, reviewProgress);

  const notationCard = element(doc, 'details', 'mgz-card mgz-notation');
  const notationSummary = element(doc, 'summary', '', '复制 / 导入棋谱');
  const notationArea = element(doc, 'textarea');
  notationArea.setAttribute('rows', '3');
  notationArea.setAttribute('aria-label', '棋谱坐标');
  const notationActions = element(doc, 'div', 'mgz-actions');
  const copyNotationButton = element(doc, 'button', 'mgz-button', '复制棋谱');
  const importNotationButton = element(doc, 'button', 'mgz-button', '导入棋谱');
  copyNotationButton.type = 'button';
  importNotationButton.type = 'button';
  append(notationActions, copyNotationButton, importNotationButton);
  append(notationCard, notationSummary, notationArea, notationActions);

  const recordsCard = element(doc, 'section', 'mgz-card');
  const recordsTitle = element(doc, 'h2', 'mgz-card-title', '对局记录战绩');
  const records = element(doc, 'div', 'mgz-records');
  const easyRecord = makeRecordLine(doc, '初学 · 胜/负/和');
  const normalRecord = makeRecordLine(doc, '进取 · 胜/负/和');
  const hardRecord = makeRecordLine(doc, '沉思 · 胜/负/和');
  const localRecord = makeRecordLine(doc, '双人 · 黑/白/和');
  append(records, easyRecord.line, normalRecord.line, hardRecord.line, localRecord.line);
  append(recordsCard, recordsTitle, records);
  append(side, statusCard, actionCard, reviewCard, notationCard, recordsCard);
  append(app, header, boardPanel, side);
  wrapper.appendChild(app);
  root.appendChild(wrapper);

  function listen(target, type, handler) {
    if (typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler);
    listeners.push(() => target.removeEventListener?.(type, handler));
  }

  function notify(text) {
    try {
      if (typeof api.toast === 'function') api.toast(text);
    } catch {
      // Toasts are optional and must not interrupt a game.
    }
  }

  function persistStats() {
    storage.setItem(STATS_KEY, serializeGomokuStats(stats));
  }

  function recordFinished() {
    if (gameRecorded || (gameState.status !== 'won' && gameState.status !== 'draw')) return;
    if (gameState.mode === 'local') {
      stats.local.games += 1;
      if (gameState.status === 'draw') stats.local.draws += 1;
      else if (gameState.winner === 1) stats.local.blackWins += 1;
      else if (gameState.winner === 2) stats.local.whiteWins += 1;
    } else {
      const level = gameState.difficulty;
      if (gameState.status === 'draw') stats.ai[level].draws += 1;
      else if (gameState.winner === gameState.humanColor) stats.ai[level].wins += 1;
      else stats.ai[level].losses += 1;
    }
    gameRecorded = true;
    persistStats();
  }

  function clearAiTimer() {
    if (aiTimer !== null) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  function rebuildReviewStates() {
    let view = createGomokuGame({
      mode: gameState.mode,
      humanColor: gameState.humanColor,
      difficulty: gameState.difficulty,
    });
    reviewStates = [view];
    for (const move of gameState.moves) {
      const next = placeStone(view, move.row, move.col);
      if (next === view) break;
      view = next;
      reviewStates.push(view);
    }
    if (reviewIndex !== null) {
      reviewIndex = Math.max(0, Math.min(gameState.moves.length, reviewIndex));
    }
  }

  function visibleState() {
    if (reviewIndex === null) return gameState;
    if (reviewIndex >= gameState.moves.length) return gameState;
    return reviewStates[reviewIndex] || gameState;
  }

  function setGame(next) {
    gameState = next;
    rebuildReviewStates();
  }

  function setReview(index) {
    const total = gameState.moves.length;
    reviewIndex = Math.max(0, Math.min(total, Number(index) || 0));
    clearAiTimer();
    render();
  }

  function resumeLiveGame() {
    reviewIndex = null;
    render();
    scheduleAi();
  }

  function selectNotation() {
    if (typeof notationArea.focus === 'function') notationArea.focus();
    if (typeof notationArea.select === 'function') notationArea.select();
  }

  function copyNotation() {
    notationArea.value = exportGameNotation(gameState);
    selectNotation();
    let clipboard = null;
    try {
      clipboard = doc.defaultView?.navigator?.clipboard || globalThis.navigator?.clipboard;
    } catch {
      clipboard = null;
    }
    if (!clipboard || typeof clipboard.writeText !== 'function') {
      notify('剪贴板不可用，棋谱已选中，请手动复制');
      return;
    }
    try {
      Promise.resolve(clipboard.writeText(notationArea.value))
        .then(() => notify('棋谱已复制'))
        .catch(() => {
          selectNotation();
          notify('剪贴板拒绝访问，棋谱已选中，请手动复制');
        });
    } catch {
      selectNotation();
      notify('剪贴板拒绝访问，棋谱已选中，请手动复制');
    }
  }

  function importNotation() {
    try {
      const imported = importGameNotation(notationArea.value, {
        mode: modeSelect.value === 'local' ? 'local' : 'ai',
        humanColor: Number(colorSelect.value) === 2 ? 2 : 1,
        difficulty: difficultySelect.value,
      });
      clearAiTimer();
      reviewIndex = null;
      setGame(imported);
      hint = null;
      gameRecorded = imported.status !== 'playing';
      render();
      scheduleAi();
      notify('棋谱已导入');
    } catch (error) {
      notify(`棋谱导入失败：${error?.message || '格式错误'}`);
    }
  }

  function drawBoard() {
    const shown = visibleState();
    clearChildren(board);
    board.appendChild(svgElement(doc, 'rect', { x: 0, y: 0, width: VIEW_SIZE, height: VIEW_SIZE, fill: 'transparent' }));

    for (let index = 0; index < BOARD_SIZE; index += 1) {
      const point = GRID_START + index * GRID_STEP;
      board.appendChild(svgElement(doc, 'line', {
        class: 'mgz-board-grid', x1: GRID_START, y1: point, x2: GRID_START + (BOARD_SIZE - 1) * GRID_STEP, y2: point,
      }));
      board.appendChild(svgElement(doc, 'line', {
        class: 'mgz-board-grid', x1: point, y1: GRID_START, x2: point, y2: GRID_START + (BOARD_SIZE - 1) * GRID_STEP,
      }));
      const columnLabel = svgElement(doc, 'text', { class: 'mgz-board-coordinate', x: point, y: 19 });
      columnLabel.textContent = String.fromCharCode(65 + index);
      board.appendChild(columnLabel);
      const rowLabel = svgElement(doc, 'text', { class: 'mgz-board-coordinate', x: 19, y: point });
      rowLabel.textContent = String(index + 1);
      board.appendChild(rowLabel);
    }

    for (const [row, col] of [[3, 3], [3, 7], [3, 11], [7, 3], [7, 7], [7, 11], [11, 3], [11, 7], [11, 11]]) {
      board.appendChild(svgElement(doc, 'circle', {
        class: 'mgz-star', cx: GRID_START + col * GRID_STEP, cy: GRID_START + row * GRID_STEP, r: 3.3,
      }));
    }

    for (let row = 0; row < BOARD_SIZE; row += 1) {
      for (let col = 0; col < BOARD_SIZE; col += 1) {
        const x = GRID_START + col * GRID_STEP;
        const y = GRID_START + row * GRID_STEP;
        const cell = svgElement(doc, 'g', { 'data-row': row, 'data-col': col });
        cell.appendChild(svgElement(doc, 'rect', {
          class: 'mgz-cell-hit', x: x - GRID_STEP / 2, y: y - GRID_STEP / 2,
          width: GRID_STEP, height: GRID_STEP, 'data-row': row, 'data-col': col,
        }));
        const stone = shown.board[row][col];
        if (stone === 1 || stone === 2) {
          cell.appendChild(svgElement(doc, 'circle', {
            class: `mgz-stone ${stone === 1 ? 'mgz-stone-black' : 'mgz-stone-white'}`,
            cx: x, cy: y, r: GRID_STEP * .39,
          }));
        }
        if (shown.moves.length > 0) {
          const last = shown.moves[shown.moves.length - 1];
          if (last.row === row && last.col === col) {
            cell.appendChild(svgElement(doc, 'circle', { class: 'mgz-last-move', cx: x, cy: y, r: GRID_STEP * .2 }));
          }
        }
        if (reviewIndex === null && hint?.row === row && hint?.col === col && shown.board[row][col] === 0) {
          cell.appendChild(svgElement(doc, 'rect', {
            class: 'mgz-ai-hint', x: x - GRID_STEP * .31, y: y - GRID_STEP * .31,
            width: GRID_STEP * .62, height: GRID_STEP * .62, rx: 4,
          }));
        }
        if (reviewIndex === null && cursor.row === row && cursor.col === col && shown.board[row][col] === 0) {
          cell.appendChild(svgElement(doc, 'rect', {
            class: 'mgz-cursor', x: x - GRID_STEP * .45, y: y - GRID_STEP * .45,
            width: GRID_STEP * .9, height: GRID_STEP * .9, rx: 4,
          }));
        }
        board.appendChild(cell);
      }
    }

    if (shown.winLine.length === 5) {
      const first = shown.winLine[0];
      const last = shown.winLine[shown.winLine.length - 1];
      board.appendChild(svgElement(doc, 'line', {
        class: 'mgz-win-line',
        x1: GRID_START + first.col * GRID_STEP,
        y1: GRID_START + first.row * GRID_STEP,
        x2: GRID_START + last.col * GRID_STEP,
        y2: GRID_START + last.row * GRID_STEP,
      }));
    }
  }

  function updateRecords() {
    const aiText = (level) => {
      const record = stats.ai[level];
      return `${record.wins} / ${record.losses} / ${record.draws}`;
    };
    setText(easyRecord.value, aiText('easy'));
    setText(normalRecord.value, aiText('normal'));
    setText(hardRecord.value, aiText('hard'));
    setText(localRecord.value, `${stats.local.blackWins} / ${stats.local.whiteWins} / ${stats.local.draws}`);
  }

  function updateStatus() {
    const shown = visibleState();
    const inReview = reviewIndex !== null;
    setText(count, `手数 ${shown.moves.length} / ${BOARD_SIZE * BOARD_SIZE}`);
    turnSwatch.setAttribute('data-color', String(shown.turn));
    if (inReview) {
      setText(turnText, shown.status === 'won' ? `${colorName(shown.winner)}方获胜` : `${colorName(shown.turn)}方回合`);
      setText(message, reviewIndex === 0 ? '复盘起点' : `复盘中：第 ${reviewIndex} 手`);
    } else if (gameState.status === 'draw') {
      setText(turnText, '棋满，和棋');
      setText(message, '棋盘已满，静待下一局');
    } else if (gameState.status === 'won') {
      setText(turnText, `${colorName(gameState.winner)}方获胜`);
      setText(message, gameState.winLine.length ? '胜线已高亮' : '本局认输');
    } else if (gameState.mode === 'ai' && gameState.turn !== gameState.humanColor) {
      setText(turnText, 'AI 思考中…');
      setText(message, '请稍候，AI 正在寻找落点');
    } else {
      setText(turnText, `${colorName(gameState.turn)}方回合`);
      setText(message, hint ? `提示：${formatMove(hint.row, hint.col)}` : '落子后局势会逐步展开');
    }
    colorSelect.disabled = gameState.mode === 'local';
    difficultySelect.disabled = gameState.mode === 'local';
    undoButton.disabled = inReview || gameState.moves.length === 0 || gameState.status !== 'playing';
    hintButton.disabled = inReview || gameState.status !== 'playing' || (gameState.mode === 'ai' && gameState.turn !== gameState.humanColor);
    resignButton.disabled = inReview;
    setText(resignButton, gameState.status === 'playing' ? '认输' : '重开');
    const total = gameState.moves.length;
    reviewSlider.setAttribute('max', String(total));
    reviewSlider.value = String(reviewIndex === null ? total : reviewIndex);
    setText(reviewProgress, reviewIndex === null ? '实战' : `第 ${reviewIndex} / ${total} 手`);
    reviewFirstButton.disabled = total === 0;
    reviewPreviousButton.disabled = total === 0;
    reviewNextButton.disabled = total === 0;
    reviewEndButton.disabled = total === 0;
    reviewResumeButton.disabled = !inReview;
  }

  function render() {
    rebuildReviewStates();
    drawBoard();
    updateStatus();
    updateRecords();
  }

  function scheduleAi() {
    clearAiTimer();
    if (disposed || reviewIndex !== null || gameState.status !== 'playing' || gameState.mode !== 'ai' || gameState.turn === gameState.humanColor) return;
    const expected = gameState;
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (disposed || expected !== gameState || gameState.status !== 'playing') return;
      const move = pickAiMove(gameState, gameState.difficulty);
      if (!move) return;
      const next = placeStone(gameState, move.row, move.col);
      if (next === gameState) return;
      setGame(next);
      hint = null;
      recordFinished();
      render();
      scheduleAi();
    }, 120);
  }

  function applyMove(row, col) {
    if (disposed || reviewIndex !== null || gameState.status !== 'playing') return false;
    if (gameState.mode === 'ai' && gameState.turn !== gameState.humanColor) return false;
    const next = placeStone(gameState, row, col);
    if (next === gameState) return false;
    clearAiTimer();
    setGame(next);
    hint = null;
    recordFinished();
    render();
    scheduleAi();
    return true;
  }

  function restart() {
    clearAiTimer();
    if (gameState.status === 'won' || gameState.status === 'draw') recordFinished();
    reviewIndex = null;
    setGame(createGomokuGame({
      mode: modeSelect.value === 'local' ? 'local' : 'ai',
      humanColor: Number(colorSelect.value) === 2 ? 2 : 1,
      difficulty: difficultySelect.value,
    }));
    cursor = { row: 7, col: 7 };
    hint = null;
    gameRecorded = false;
    render();
    scheduleAi();
  }

  function showHint() {
    if (reviewIndex !== null || gameState.status !== 'playing') return;
    hint = pickAiMove(gameState, gameState.difficulty);
    if (hint) notify(`推荐落子：${formatMove(hint.row, hint.col)}`);
    render();
  }

  function undo() {
    if (gameState.status !== 'playing') return;
    clearAiTimer();
    const next = undoMove(gameState);
    if (next === gameState) return;
    reviewIndex = null;
    setGame(next);
    hint = null;
    render();
    scheduleAi();
  }

  function resignOrRestart() {
    if (gameState.status !== 'playing') {
      restart();
      return;
    }
    clearAiTimer();
    reviewIndex = null;
    setGame(stateAfterResign(gameState));
    recordFinished();
    render();
    notify(`${colorName(gameState.winner)}方获胜`);
  }

  function onBoardClick(event) {
    const point = coordinateFromPointer(board, event);
    if (!point) return;
    cursor = {
      row: Math.max(0, Math.min(BOARD_SIZE - 1, point.row)),
      col: Math.max(0, Math.min(BOARD_SIZE - 1, point.col)),
    };
    if (typeof board.focus === 'function') board.focus();
    applyMove(point.row, point.col);
  }

  function onBoardKeydown(event) {
    if (event.isComposing || event.keyCode === 229) return;
    if (doc.activeElement && doc.activeElement !== board) return;
    let changed = false;
    if (event.key === 'ArrowUp') {
      cursor.row = Math.max(0, cursor.row - 1); changed = true;
    } else if (event.key === 'ArrowDown') {
      cursor.row = Math.min(BOARD_SIZE - 1, cursor.row + 1); changed = true;
    } else if (event.key === 'ArrowLeft') {
      cursor.col = Math.max(0, cursor.col - 1); changed = true;
    } else if (event.key === 'ArrowRight') {
      cursor.col = Math.min(BOARD_SIZE - 1, cursor.col + 1); changed = true;
    } else if (event.key === ' ' || event.key === 'Spacebar' || event.key === 'Enter') {
      applyMove(cursor.row, cursor.col);
      event.preventDefault?.();
      return;
    }
    if (changed) {
      event.preventDefault?.();
      render();
    }
  }

  function onModeChange() {
    restart();
  }

  function reviewFirst() {
    if (gameState.moves.length > 0) setReview(1);
  }

  function reviewPrevious() {
    const current = reviewIndex === null ? gameState.moves.length : reviewIndex;
    if (gameState.moves.length > 0) setReview(Math.max(0, current - 1));
  }

  function reviewNext() {
    const current = reviewIndex === null ? gameState.moves.length : reviewIndex;
    if (gameState.moves.length > 0) setReview(Math.min(gameState.moves.length, current + 1));
  }

  function reviewEnd() {
    if (gameState.moves.length > 0) setReview(gameState.moves.length);
  }

  listen(board, 'click', onBoardClick);
  listen(board, 'keydown', onBoardKeydown);
  listen(modeSelect, 'change', onModeChange);
  listen(colorSelect, 'change', onModeChange);
  listen(difficultySelect, 'change', onModeChange);
  listen(undoButton, 'click', undo);
  listen(hintButton, 'click', showHint);
  listen(resignButton, 'click', resignOrRestart);
  listen(reviewFirstButton, 'click', reviewFirst);
  listen(reviewPreviousButton, 'click', reviewPrevious);
  listen(reviewNextButton, 'click', reviewNext);
  listen(reviewEndButton, 'click', reviewEnd);
  listen(reviewResumeButton, 'click', resumeLiveGame);
  listen(reviewSlider, 'input', () => setReview(reviewSlider.value));
  listen(copyNotationButton, 'click', copyNotation);
  listen(importNotationButton, 'click', importNotation);

  modeSelect.value = 'ai';
  colorSelect.value = '1';
  difficultySelect.value = 'normal';
  render();
  scheduleAi();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearAiTimer();
      for (const remove of listeners.splice(0)) remove();
      releaseStyles();
      if (wrapper.parentNode && typeof wrapper.parentNode.removeChild === 'function') {
        wrapper.parentNode.removeChild(wrapper);
      }
    },
  };
}

export default mount;

