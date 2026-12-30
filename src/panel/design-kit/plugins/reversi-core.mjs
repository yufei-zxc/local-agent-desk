export const BOARD_SIZE = 8;
const BLACK = 1;
const WHITE = 2;
const LEVELS = ['easy', 'normal', 'hard'];
const DIRECTIONS = [
  [-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1],
];

function inside(n) {
  return Number.isInteger(n) && n >= 0 && n < BOARD_SIZE;
}

export function formatSquare(row, col) {
  return inside(row) && inside(col) ? 'ABCDEFGH'[col] + (row + 1) : '';
}

function freezeBoard(board) {
  return Object.freeze(board.map(row => Object.freeze(row)));
}

function score(board) {
  let black = 0, white = 0;
  for (const row of board) {
    for (const disc of row) {
      if (disc === BLACK) black++;
      if (disc === WHITE) white++;
    }
  }
  return Object.freeze({ black, white });
}

export function createReversiGame(options = {}) {
  const board = Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(0));
  board[3][3] = board[4][4] = WHITE;
  board[3][4] = board[4][3] = BLACK;
  return Object.freeze({
    board: freezeBoard(board), turn: BLACK, moves: Object.freeze([]), scores: score(board),
    status: 'playing', winner: null, passNotice: null,
    mode: options.mode === 'local' ? 'local' : 'ai',
    humanColor: options.humanColor === WHITE ? WHITE : BLACK,
    difficulty: LEVELS.includes(options.difficulty) ? options.difficulty : 'normal',
  });
}

// With no output list, stop on the first bracketed ray (mobility and pass checks).
function scan(board, row, col, color, out) {
  const opponent = 3 - color;
  for (const [dr, dc] of DIRECTIONS) {
    let r = row + dr, c = col + dc;
    if (board[r]?.[c] !== opponent) continue;
    do { r += dr; c += dc; } while (board[r]?.[c] === opponent);
    if (board[r]?.[c] !== color) continue;
    if (!out) return true;
    for (let i = row + dr, j = col + dc; i !== r || j !== c; i += dr, j += dc) {
      out.push({ row: i, col: j });
    }
  }
  return !!out?.length;
}

export function getFlips(board, row, col, color) {
  const flips = [];
  if ((color === BLACK || color === WHITE) && inside(row) && inside(col) && board?.[row]?.[col] === 0) {
    scan(board, row, col, color, flips);
  }
  return flips;
}

export function getLegalMoves(board, color) {
  const moves = [];
  if (color !== BLACK && color !== WHITE) return moves;
  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let col = 0; col < BOARD_SIZE; col++) {
      if (board[row][col]) continue;
      const flips = [];
      if (scan(board, row, col, color, flips)) moves.push({ row, col, flips });
    }
  }
  return moves;
}

function mobility(board, color, firstOnly = false) {
  let count = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (!board[r][c] && scan(board, r, c, color)) {
        if (firstOnly) return 1;
        count++;
      }
    }
  }
  return count;
}

function applyMove(board, { row, col, flips }, color) {
  const next = board.map(line => line.slice());
  next[row][col] = color;
  for (const cell of flips) next[cell.row][cell.col] = color;
  return next;
}

export function placeDisc(state, row, col) {
  if (state.status !== 'playing') return state;
  const { board, turn: color } = state;
  const flips = getFlips(board, row, col, color);
  if (!flips.length) return state;

  const move = Object.freeze({
    row, col, color, flips: Object.freeze(flips.map(Object.freeze)),
    previousBoard: board, previousPass: state.passNotice,
  });
  const next = freezeBoard(applyMove(board, move, color));
  const scores = score(next);
  const opponent = 3 - color;
  const turn = mobility(next, opponent, true) ? opponent : mobility(next, color, true) ? color : null;
  const winner = scores.black === scores.white ? 0 : scores.black > scores.white ? BLACK : WHITE;
  return Object.freeze({
    ...state, board: next, turn, scores, moves: Object.freeze([...state.moves, move]),
    passNotice: turn === color ? opponent : null,
    status: turn ? 'playing' : 'finished', winner: turn ? null : winner,
  });
}

// The position after n moves is the snapshot just before move n + 1.
// This indexing is independent of both human color and forced passes.
export function getReversiPosition(state, ply) {
  const { moves } = state;
  if (!Number.isInteger(ply) || ply < 0 || ply > moves.length) throw new RangeError('手数超出棋谱范围');
  if (ply === moves.length) return state;
  const { previousBoard, previousPass, color } = moves[ply];
  return Object.freeze({
    ...state, board: previousBoard, turn: color, scores: score(previousBoard),
    moves: Object.freeze(moves.slice(0, ply)), passNotice: previousPass,
    status: 'playing', winner: null,
  });
}

export function undoMove(state) {
  const { moves } = state;
  let i = moves.length - 1;
  // A pass consumes no move. There can be zero, one, or many AI replies.
  if (state.mode === 'ai') {
    while (i >= 0 && moves[i].color !== state.humanColor) i--;
  }
  return i < 0 ? state : getReversiPosition(state, i);
}

export function exportReversiTranscript(state) {
  return state.moves.map(({ row, col }) => formatSquare(row, col)).join(' ');
}

export function importReversiTranscript(text, options = {}) {
  if (typeof text !== 'string') throw new TypeError('棋谱必须是文本');
  let state = createReversiGame(options);
  // Consume every non-whitespace character, including malformed tokens. A
  // coordinate never spans whitespace. Only actual moves are encoded.
  for (const [token] of text.matchAll(/\S{1,2}/g)) {
    const at = `第 ${state.moves.length + 1} 手`;
    if (state.status === 'finished') throw new RangeError(`${at}：终局后仍有多余着法`);
    if (!/^[A-Ha-h][1-8]$/.test(token)) throw new SyntaxError(`${at}：坐标应为 A1 至 H8`);
    const square = token.toUpperCase();
    const next = placeDisc(state, Number(square[1]) - 1, square.charCodeAt(0) - 65);
    if (next === state) throw new RangeError(`${at} ${square}：落点已占用或无法翻转`);
    state = next;
  }
  return state;
}

// Corners cannot be recaptured; the C and X squares beside them are risky.
const WEIGHTS = [
  [150, -25, 15,  6,  6, 15, -25, 150],
  [-25, -50, -4, -3, -3, -4, -50, -25],
  [ 15,  -4,  8,  2,  2,  8,  -4,  15],
  [  6,  -3,  2,  1,  1,  2,  -3,   6],
  [  6,  -3,  2,  1,  1,  2,  -3,   6],
  [ 15,  -4,  8,  2,  2,  8,  -4,  15],
  [-25, -50, -4, -3, -3, -4, -50, -25],
  [150, -25, 15,  6,  6, 15, -25, 150],
];

function evaluate(board, color) {
  const mine = mobility(board, color), theirs = mobility(board, 3 - color);
  let position = 0, difference = 0, occupied = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (!board[r][c]) continue;
      const sign = board[r][c] === color ? 1 : -1;
      occupied++;
      difference += sign;
      position += sign * WEIGHTS[r][c];
    }
  }
  if (!mine && !theirs) return Math.sign(difference) * 100000 + difference;
  const pass = !theirs ? 40 : !mine ? -40 : 0;
  return position + 8 * (mine - theirs) + difference * (occupied >= 54 ? 5 : 1) + pass;
}

function order(a, b) {
  return WEIGHTS[b.row][b.col] - WEIGHTS[a.row][a.col] || b.flips.length - a.flips.length;
}

function bestOf(moves, value) {
  let best = null, highest = -Infinity;
  for (const move of moves) {
    const result = value(move);
    if (result > highest) { best = move; highest = result; }
  }
  return best;
}

function search(board, side, depth, alpha, beta, budget) {
  if (--budget.nodes < 0 || performance.now() >= budget.deadline) return null;
  if (depth === 0) return evaluate(board, side);
  const moves = getLegalMoves(board, side).sort(order);
  if (!moves.length) {
    if (!mobility(board, 3 - side, true)) return evaluate(board, side);
    // Negamax: switch perspective but do not spend a ply on a pass.
    const score = search(board, 3 - side, depth, -beta, -alpha, budget);
    return score === null ? null : -score;
  }
  for (const move of moves) {
    const score = search(applyMove(board, move, side), 3 - side, depth - 1, -beta, -alpha, budget);
    if (score === null) return null;
    alpha = Math.max(alpha, -score);
    if (alpha >= beta) break;
  }
  return alpha;
}

export function pickReversiAiMove(state, difficulty = state.difficulty, rng = Math.random) {
  if (state.status !== 'playing') return null;
  const { board, turn } = state;
  const moves = getLegalMoves(board, turn).sort(order);
  if (moves.length < 2) return moves[0] ?? null;
  if (difficulty === 'easy') {
    return bestOf(moves, m => m.flips.length + rng() * 1.6 + (WEIGHTS[m.row][m.col] === 150 ? 32 : 0));
  }

  let best = bestOf(moves, m => evaluate(applyMove(board, m, turn), turn));
  if (difficulty !== 'hard') return best;
  const budget = { nodes: 6000, deadline: performance.now() + 42 };
  // Only commit completed iterations. A timeout cannot favor a half-searched move.
  for (const depth of [3, 4]) {
    let highest = -Infinity, candidate = best;
    const ordered = [best, ...moves.filter(m => m !== best)];
    for (const move of ordered) {
      const score = search(applyMove(board, move, turn), 3 - turn, depth - 1, -Infinity, -highest, budget);
      if (score === null) return best;
      if (-score > highest) { highest = -score; candidate = move; }
    }
    best = candidate;
  }
  return best;
}

function own(source, name) {
  if (source && typeof source === 'object' && !Array.isArray(source) && Object.hasOwn(source, name)) {
    return source[name];
  }
}

function counters(source, keys) {
  const result = {};
  for (const key of keys) {
    const n = own(source, key);
    result[key] = Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }
  return result;
}

function cleanStats(source) {
  const ai = {}, saved = own(source, 'ai');
  for (const level of LEVELS) ai[level] = counters(own(saved, level), ['wins', 'losses', 'draws']);
  return { ai, local: counters(own(source, 'local'), ['blackWins', 'whiteWins', 'draws']) };
}

export function serializeReversiStats(stats) {
  return JSON.stringify(cleanStats(stats));
}

export function deserializeReversiStats(json) {
  let parsed;
  if (typeof json === 'string') {
    try { parsed = JSON.parse(json); } catch { /* Use an empty record. */ }
  }
  return cleanStats(parsed);
}
