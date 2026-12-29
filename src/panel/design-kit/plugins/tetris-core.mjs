export const WIDTH = 10;
export const HEIGHT = 20;

export const GAME_MODES = Object.freeze({
  classic: Object.freeze({ name: '经典', interval: 920, factor: 0.85, minimum: 95 }),
  zen: Object.freeze({ name: '禅意', interval: 1200, factor: 1, minimum: 1200 }),
});

function validMode(mode) {
  return typeof mode === 'string' && Object.hasOwn(GAME_MODES, mode) ? mode : 'classic';
}

export function gravityDelay(level, mode = 'classic') {
  const { interval, factor, minimum } = GAME_MODES[validMode(mode)];
  return Math.max(minimum, Math.round(interval * factor ** (level - 1)));
}

// 0 = 空白，1 = 玉石，2 = 莲心。旋转时莲心跟着玉石一起转动。
function jade(name, color, rows) {
  let matrix = rows.map(row => Array.from(row, Number));
  const rotations = [];
  for (let i = 0; i < 4; i++) {
    rotations.push(Object.freeze(matrix.map(row => Object.freeze(row))));
    matrix = matrix.map((_, x) => matrix.map(row => row[x]).reverse());
  }
  return Object.freeze({ name, color, rotations: Object.freeze(rotations) });
}

export const PIECES = Object.freeze({
  bamboo: jade('青竹', '#74adc6', ['0000', '1121', '0000', '0000']),
  dew:    jade('露珠', '#e6ba72', ['21', '00']),
  bud:    jade('新芽', '#e7937f', ['20', '11']),
  arch:   jade('石桥', '#b2a1ce', ['101', '121', '000']),
  lotus:  jade('睡莲', '#61c3a8', ['010', '121', '010']),
  ridge:  jade('山峦', '#aac780', ['100', '120', '011']),
  stream: jade('溪流', '#82d2bd', ['000', '121', '000']),
});

function shuffled(rng) {
  const bag = Object.keys(PIECES);
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export function createBag(rng = Math.random) {
  let bag = [];
  return () => {
    if (!bag.length) bag = shuffled(rng);
    return bag.shift();
  };
}

export function pieceCells({ type, rotation = 0, x = 0, y = 0 }) {
  const cells = [];
  PIECES[type].rotations[rotation].forEach((row, dy) => {
    row.forEach((value, dx) => {
      if (value) cells.push({ x: x + dx, y: y + dy, type, flower: value === 2 });
    });
  });
  return cells;
}

function fits(board, piece) {
  return pieceCells(piece).every(({ x, y }) =>
    x >= 0 && x < WIDTH && y < HEIGHT && (y < 0 || !board[y][x]));
}

const emptyRow = () => Array(WIDTH).fill(null);
const freezeBoard = rows => Object.freeze(rows.map(row => Object.freeze(row)));

// 队列存储尚未用完的袋子，不在快照中共享可变的发牌器。
function spawn(state, rng, fromHold = null) {
  let { nextQueue } = state;
  const type = fromHold ?? nextQueue[0];
  if (!fromHold) {
    nextQueue = nextQueue.slice(1);
    if (nextQueue.length < 3) nextQueue.push(...shuffled(rng));
    Object.freeze(nextQueue);
  }
  const shape = PIECES[type].rotations[0];
  const current = Object.freeze({
    type, rotation: 0, x: Math.floor((WIDTH - shape.length) / 2),
    y: -shape.findIndex(row => row.some(Boolean)) || 0,
  });
  const status = fits(state.board, current) ? 'playing' : 'gameOver';
  return Object.freeze({ ...state, current, nextQueue, status });
}

export function createTetrisGame(rng = Math.random, options = {}) {
  const mode = validMode(options.mode);
  const startLevel = Number.isInteger(options.startLevel) ? Math.min(5, Math.max(1, options.startLevel)) : 1;
  return spawn({
    board: freezeBoard(Array.from({ length: HEIGHT }, emptyRow)),
    nextQueue: shuffled(rng), hold: null, holdUsed: false,
    mode, startLevel, score: 0, lines: 0, level: startLevel, blooms: 0, bestBloomChain: 0,
  }, rng);
}

function withPiece(state, current) {
  return Object.freeze({ ...state, current: Object.freeze(current) });
}

export function tryMove(state, dx, dy) {
  if (state.status !== 'playing') return state;
  const { current } = state;
  const moved = { ...current, x: current.x + dx, y: current.y + dy };
  return fits(state.board, moved) ? withPiece(state, moved) : state;
}

export function tryRotate(state, dir = 1) {
  if (state.status !== 'playing') return state;
  const { current } = state;
  const rotation = (current.rotation + (dir < 0 ? 3 : 1)) % 4;
  for (const dx of [0, -1, 1, -2, 2]) {
    const rotated = { ...current, rotation, x: current.x + dx };
    if (fits(state.board, rotated)) return withPiece(state, rotated);
  }
  return state;
}

export function getGhostY({ board, current }) {
  const ghost = { ...current };
  if (!fits(board, ghost)) return ghost.y;
  do { ghost.y++; } while (fits(board, ghost));
  return ghost.y - 1;
}

export function holdCurrentPiece(state, rng = Math.random) {
  if (state.status !== 'playing' || state.holdUsed) return state;
  return spawn({ ...state, hold: state.current.type, holdUsed: true }, rng, state.hold);
}

// 从下向上、从左到右寻找并蒂莲。优先横向配对，保证多颗相邻时结果唯一。
function findBloom(board) {
  for (let y = HEIGHT - 1; y >= 0; y--) {
    for (let x = 0; x < WIDTH; x++) {
      if (!board[y][x]?.flower) continue;
      if (board[y][x + 1]?.flower) return [[x, y], [x + 1, y]];
      if (board[y - 1]?.[x]?.flower) return [[x, y - 1], [x, y]];
    }
  }
  return null;
}

const LINE_POINTS = [0, 100, 300, 500, 800];

function lock(state, current, rng, dropPoints = 0) {
  const cells = pieceCells(current);
  if (cells.some(cell => cell.y < 0)) return Object.freeze({ ...state, status: 'gameOver' });
  let board = state.board.map(row => [...row]);
  for (const { x, y, type, flower } of cells) board[y][x] = Object.freeze({ type, flower });

  let { score, level, lines, blooms } = state;
  score += dropPoints;
  for (;;) {
    const remaining = board.filter(row => !row.every(Boolean));
    const cleared = HEIGHT - remaining.length;
    if (cleared) {
      // 开莲造成的列位移可能同时补齐四行以上。
      score += (Math.floor(cleared / 4) * LINE_POINTS[4] + LINE_POINTS[cleared % 4]) * level;
      lines += cleared;
      level = state.startLevel + Math.floor(lines / 10);
      board = [...Array.from({ length: cleared }, emptyRow), ...remaining];
    }
    const pair = findBloom(board);
    if (!pair) break;
    // 同列时先删上面一颗，下面一颗的坐标因此仍然有效。
    for (const [x, y] of pair) {
      for (let row = y; row > 0; row--) board[row][x] = board[row - 1][x];
      board[0][x] = null;
    }
    score += 60 * level;
    blooms++;
  }
  // 连锁只统计同一次落子引起的开莲对数，跨落子保留本局峰值。
  const bestBloomChain = Math.max(state.bestBloomChain, blooms - state.blooms);
  return spawn({ ...state, board: freezeBoard(board), score, lines, level, blooms, bestBloomChain, holdUsed: false }, rng);
}

export function hardDrop(state, rng = Math.random) {
  if (state.status !== 'playing') return state;
  const y = getGhostY(state);
  return lock(state, { ...state.current, y }, rng, (y - state.current.y) * 2);
}

export function stepGravity(state, rng = Math.random) {
  if (state.status !== 'playing') return state;
  const moved = tryMove(state, 0, 1);
  return moved === state ? lock(state, state.current, rng) : moved;
}

const EMPTY_STATS = Object.freeze({
  bestScore: 0, bestLines: 0, gamesPlayed: 0, totalScore: 0, totalLines: 0, bestBloomChain: 0,
});
const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];
const MAX_STATS_LENGTH = 4096;

function normalizeStats(value) {
  const stats = { ...EMPTY_STATS };
  if (!value || typeof value !== 'object') return stats;
  const proto = Object.getPrototypeOf(value);
  if ((proto !== null && proto !== Object.prototype) || FORBIDDEN_KEYS.some(key => Object.hasOwn(value, key))) return stats;
  // 宿主也能直接返回对象。仅读取白名单内的自有数据属性，不调用 getter。
  for (const key of Object.keys(stats)) {
    const n = Object.getOwnPropertyDescriptor(value, key)?.value;
    if (Number.isSafeInteger(n) && n > 0) stats[key] = n;
  }
  return stats;
}

export function computeTetrisSummary(stats) {
  const { gamesPlayed, bestScore, bestLines, totalLines, bestBloomChain, totalScore } = normalizeStats(stats);
  return { gamesPlayed, bestScore, bestLines, totalLines, bestBloomChain, averageScore: gamesPlayed ? totalScore / gamesPlayed : 0 };
}

export function serializeTetrisStats(stats) {
  return JSON.stringify(normalizeStats(stats));
}

export function deserializeTetrisStats(json) {
  try {
    if (typeof json !== 'string') return normalizeStats(json);
    if (json.length > MAX_STATS_LENGTH) return { ...EMPTY_STATS };
    const value = JSON.parse(json, (key, field) => {
      if (FORBIDDEN_KEYS.includes(key)) throw new SyntaxError('非法存档键');
      return field;
    });
    return normalizeStats(value);
  } catch {
    return { ...EMPTY_STATS };
  }
}
