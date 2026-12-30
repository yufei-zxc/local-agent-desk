/**
 * The model for mini-gomoku-zen.  This module deliberately has no DOM or
 * browser dependencies so it can also be used by a worker or a test runner.
 */

export const BOARD_SIZE = 15;

const EMPTY = 0;
const BLACK = 1;
const WHITE = 2;
const DIRECTIONS = Object.freeze([
  Object.freeze([0, 1]),
  Object.freeze([1, 0]),
  Object.freeze([1, 1]),
  Object.freeze([1, -1]),
]);
const LEVELS = new Set(['easy', 'normal', 'hard']);

const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function validColor(value) {
  return value === BLACK || value === WHITE;
}

function validCoordinate(row, col) {
  return Number.isInteger(row)
    && Number.isInteger(col)
    && row >= 0
    && row < BOARD_SIZE
    && col >= 0
    && col < BOARD_SIZE;
}

function normalizeLevel(value) {
  return LEVELS.has(value) ? value : 'normal';
}

function freezeBoard(board) {
  return Object.freeze(board.map((row) => Object.freeze(row.slice())));
}

function emptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(EMPTY));
}

function freezeMove(move) {
  return Object.freeze({ row: move.row, col: move.col, color: move.color });
}

function freezeLine(line) {
  return Object.freeze(line.map((cell) => Object.freeze({ row: cell.row, col: cell.col })));
}

function makeState({
  board,
  turn,
  moves,
  winner = null,
  winLine = [],
  status = 'playing',
  mode = 'ai',
  humanColor = BLACK,
  difficulty = 'normal',
}) {
  return Object.freeze({
    board: freezeBoard(board),
    turn: validColor(turn) ? turn : BLACK,
    moves: Object.freeze(moves.map(freezeMove)),
    winner: validColor(winner) ? winner : null,
    winLine: freezeLine(winLine),
    status,
    mode: mode === 'local' ? 'local' : 'ai',
    humanColor: validColor(humanColor) ? humanColor : BLACK,
    difficulty: normalizeLevel(difficulty),
  });
}

/** Convert zero-based coordinates to standard board notation, e.g. H8. */
export function formatMove(row, col) {
  if (!validCoordinate(row, col)) return '';
  return `${String.fromCharCode(65 + col)}${row + 1}`;
}

/** Create a fresh immutable game state. */
export function createGomokuGame(options = {}) {
  const source = options && typeof options === 'object' ? options : {};
  return makeState({
    board: emptyBoard(),
    turn: BLACK,
    moves: [],
    winner: null,
    winLine: [],
    status: 'playing',
    mode: source.mode === 'local' ? 'local' : 'ai',
    humanColor: validColor(source.humanColor) ? source.humanColor : BLACK,
    difficulty: normalizeLevel(source.difficulty),
  });
}

function inside(row, col) {
  return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
}

/**
 * Return one exact five-cell segment containing the newly placed stone.  A
 * five-cell segment is used even for an overline, which keeps the UI win line
 * compact and unambiguous.
 */
function winningLine(board, row, col, color) {
  for (const [dr, dc] of DIRECTIONS) {
    let before = 0;
    let nextRow = row - dr;
    let nextCol = col - dc;
    while (inside(nextRow, nextCol) && board[nextRow][nextCol] === color) {
      before += 1;
      nextRow -= dr;
      nextCol -= dc;
    }

    let after = 0;
    nextRow = row + dr;
    nextCol = col + dc;
    while (inside(nextRow, nextCol) && board[nextRow][nextCol] === color) {
      after += 1;
      nextRow += dr;
      nextCol += dc;
    }

    const length = before + after + 1;
    if (length < 5) continue;

    const offset = Math.min(Math.max(before - 4, 0), length - 5);
    const startRow = row - (before - offset) * dr;
    const startCol = col - (before - offset) * dc;
    return Array.from({ length: 5 }, (_, index) => ({
      row: startRow + index * dr,
      col: startCol + index * dc,
    }));
  }
  return [];
}

/** Safely place a stone, returning the original object for an invalid move. */
export function placeStone(state, row, col) {
  if (!state || state.status !== 'playing' || !validCoordinate(row, col)) return state;
  if (!Array.isArray(state.board) || state.board[row]?.[col] !== EMPTY) return state;
  if (!validColor(state.turn)) return state;

  const color = state.turn;
  const board = state.board.map((line) => line.slice());
  board[row][col] = color;
  const move = { row, col, color };
  const moves = [...(Array.isArray(state.moves) ? state.moves : []), move];
  const line = winningLine(board, row, col, color);

  if (line.length === 5) {
    return makeState({ ...state, board, moves, winner: color, winLine: line, status: 'won', turn: color });
  }

  const full = moves.length >= BOARD_SIZE * BOARD_SIZE;
  return makeState({
    ...state,
    board,
    moves,
    winner: null,
    winLine: [],
    status: full ? 'draw' : 'playing',
    turn: full ? color : (color === BLACK ? WHITE : BLACK),
  });
}

function replay(options, moves) {
  let state = createGomokuGame(options);
  for (const move of moves) {
    const next = placeStone(state, move.row, move.col);
    if (next === state) break;
    state = next;
  }
  return state;
}

/**
 * Undo one local move. In AI mode a completed human/AI pair is removed at
 * once, so the resulting state is ready for the human to play again.
 */
export function undoMove(state) {
  if (!state || !Array.isArray(state.moves) || state.moves.length === 0) return state;

  let count = 1;
  if (state.mode === 'ai') {
    const aiColor = state.humanColor === BLACK ? WHITE : BLACK;
    const last = state.moves[state.moves.length - 1];
    const previous = state.moves[state.moves.length - 2];
    if (last?.color === aiColor && previous?.color === state.humanColor) count = 2;
  }

  const moves = state.moves.slice(0, Math.max(0, state.moves.length - count));
  return replay({
    mode: state.mode,
    humanColor: state.humanColor,
    difficulty: state.difficulty,
  }, moves);
}

function cloneWithStone(board, row, col, color) {
  const next = board.map((line) => line.slice());
  next[row][col] = color;
  return next;
}

function isWinningMove(board, row, col, color) {
  if (!validCoordinate(row, col) || board[row][col] !== EMPTY) return false;
  return winningLine(cloneWithStone(board, row, col, color), row, col, color).length === 5;
}

function candidateCells(board) {
  const occupied = [];
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      if (board[row][col] !== EMPTY) occupied.push([row, col]);
    }
  }
  if (occupied.length === 0) return [{ row: 7, col: 7 }];

  const found = new Set();
  for (const [row, col] of occupied) {
    for (let dr = -2; dr <= 2; dr += 1) {
      for (let dc = -2; dc <= 2; dc += 1) {
        const nextRow = row + dr;
        const nextCol = col + dc;
        if (inside(nextRow, nextCol) && board[nextRow][nextCol] === EMPTY) {
          found.add(`${nextRow},${nextCol}`);
        }
      }
    }
  }
  if (board[7][7] === EMPTY) found.add('7,7');
  return [...found].map((key) => {
    const [row, col] = key.split(',').map(Number);
    return { row, col };
  });
}

function contiguous(board, row, col, dr, dc, color) {
  let count = 0;
  let nextRow = row + dr;
  let nextCol = col + dc;
  while (inside(nextRow, nextCol) && board[nextRow][nextCol] === color) {
    count += 1;
    nextRow += dr;
    nextCol += dc;
  }
  return count;
}

function linePotential(board, row, col, color, dr, dc) {
  const own = 1 + contiguous(board, row, col, dr, dc, color)
    + contiguous(board, row, col, -dr, -dc, color);
  let open = 0;
  const forwardRow = row + (contiguous(board, row, col, dr, dc, color) + 1) * dr;
  const forwardCol = col + (contiguous(board, row, col, dr, dc, color) + 1) * dc;
  const backCount = contiguous(board, row, col, -dr, -dc, color);
  const backRow = row - (backCount + 1) * dr;
  const backCol = col - (backCount + 1) * dc;
  if (inside(forwardRow, forwardCol) && board[forwardRow][forwardCol] === EMPTY) open += 1;
  if (inside(backRow, backCol) && board[backRow][backCol] === EMPTY) open += 1;

  if (own >= 5) return 1_000_000_000;
  if (own === 4) return open === 2 ? 2_000_000 : 500_000;
  if (own === 3) return open === 2 ? 120_000 : 18_000;
  if (own === 2) return open === 2 ? 4_000 : 500;
  return open === 2 ? 80 : 5;
}

function windowPotential(board, row, col, color) {
  let score = 0;
  for (const [dr, dc] of DIRECTIONS) {
    score += linePotential(board, row, col, color, dr, dc);

    // A broken three/four (for example XX_XX) is a useful secondary threat.
    for (let start = -4; start <= 0; start += 1) {
      let own = 0;
      let empty = 0;
      let valid = true;
      for (let index = 0; index < 5; index += 1) {
        const nextRow = row + (start + index) * dr;
        const nextCol = col + (start + index) * dc;
        if (!inside(nextRow, nextCol)) {
          valid = false;
          break;
        }
        const cell = board[nextRow][nextCol];
        if (cell === color) own += 1;
        else if (cell === EMPTY) empty += 1;
      }
      if (valid && own === 4 && empty === 1) score += 250_000;
      else if (valid && own === 3 && empty === 2) score += 12_000;
    }
  }
  return score;
}

function centerWeight(row, col) {
  return (BOARD_SIZE - Math.max(Math.abs(row - 7), Math.abs(col - 7))) * 25;
}

function scoreCandidate(board, move, color, opponent) {
  const after = cloneWithStone(board, move.row, move.col, color);
  const attack = windowPotential(after, move.row, move.col, color);
  const defense = windowPotential(cloneWithStone(board, move.row, move.col, opponent), move.row, move.col, opponent);
  return attack * 1.08 + defense * 1.02 + centerWeight(move.row, move.col);
}

function sortedCandidates(board, candidates, color, opponent, limit = candidates.length) {
  return candidates
    .map((move) => ({ move, score: scoreCandidate(board, move, color, opponent) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function bestImmediate(board, candidates, color) {
  return candidates.filter((move) => isWinningMove(board, move.row, move.col, color));
}

function chooseEasy(scored, rng) {
  if (scored.length === 1) return scored[0].move;
  const random = typeof rng === 'function' ? rng : Math.random;
  const withNoise = scored.map((entry) => {
    let value = 0;
    try {
      const result = Number(random());
      value = (Number.isFinite(result) ? Math.max(0, Math.min(1, result)) : 0.5) * 700 - 350;
    } catch {
      value = 0;
    }
    return { ...entry, noisy: entry.score + value };
  });
  withNoise.sort((a, b) => b.noisy - a.noisy);
  return withNoise[0].move;
}

function hardChoice(board, candidates, color, opponent) {
  const firstLayer = sortedCandidates(board, candidates, color, opponent, 14);
  let best = firstLayer[0]?.move ?? candidates[0];
  let bestValue = -Infinity;

  for (const entry of firstLayer) {
    const move = entry.move;
    const afterSelf = cloneWithStone(board, move.row, move.col, color);
    if (isWinningMove(board, move.row, move.col, color)) return move;

    const replies = candidateCells(afterSelf);
    const opponentLayer = sortedCandidates(afterSelf, replies, opponent, color, 8);
    let worst = entry.score;
    for (const reply of opponentLayer) {
      const afterOpponent = cloneWithStone(afterSelf, reply.move.row, reply.move.col, opponent);
      const opponentWin = isWinningMove(afterSelf, reply.move.row, reply.move.col, opponent);
      const nextCandidates = candidateCells(afterOpponent);
      const next = sortedCandidates(afterOpponent, nextCandidates, color, opponent, 4)[0];
      const replyValue = opponentWin ? -3_500_000 : (next?.score ?? 0) * 0.08;
      worst = Math.min(worst, entry.score - reply.score * 0.15 + replyValue);
    }
    if (worst > bestValue) {
      bestValue = worst;
      best = move;
    }
  }
  return best;
}

/**
 * Choose an AI move. The return value is a coordinate object or null when it
 * is not the AI's turn (or the game has ended).
 */
export function pickAiMove(state, difficulty = state?.difficulty, rng = Math.random) {
  if (!state || state.status !== 'playing' || !validColor(state.turn)) return null;
  // This is intentionally turn-based rather than mode-based.  The same
  // evaluator powers automatic AI turns and the hint button in local games.
  const aiColor = state.turn;
  const candidates = candidateCells(state.board);
  if (candidates.length === 0) return null;

  const winning = bestImmediate(state.board, candidates, aiColor);
  if (winning.length > 0) return winning[0];

  const opponent = aiColor === BLACK ? WHITE : BLACK;
  const blocks = bestImmediate(state.board, candidates, opponent);
  if (blocks.length > 0) {
    // If two threats exist, score their defensive value rather than choosing
    // an arbitrary endpoint.
    return sortedCandidates(state.board, blocks, aiColor, opponent, 1)[0].move;
  }

  const scored = sortedCandidates(state.board, candidates, aiColor, opponent);
  const level = normalizeLevel(difficulty);
  if (level === 'easy') return chooseEasy(scored, rng);
  if (level === 'hard') return hardChoice(state.board, candidates, aiColor, opponent);
  return scored[0].move;
}

function notationCoordinate(text) {
  if (typeof text !== 'string' || !/^[A-O](?:[1-9]|1[0-5])$/.test(text)) return null;
  return {
    row: Number(text.slice(1)) - 1,
    col: text.charCodeAt(0) - 65,
  };
}

/** Export the legal move sequence as a compact, human-readable coordinate string. */
export function exportGameNotation(state) {
  if (!state || !Array.isArray(state.moves)) return '';
  if (state.moves.length > BOARD_SIZE * BOARD_SIZE) throw new RangeError('着法超过 225 手');
  const occupied = new Set();
  return state.moves.map((move) => {
    if (!validCoordinate(move?.row, move?.col)) throw new TypeError('状态包含非法坐标');
    const key = `${move.row},${move.col}`;
    if (occupied.has(key)) throw new Error('状态包含重复落子');
    occupied.add(key);
    return formatMove(move.row, move.col);
  }).join(' ');
}

/**
 * Import a coordinate sequence into a fresh, normalized state. Invalid
 * notation is rejected rather than silently producing a different game.
 * Optional game options let the UI retain its current mode and preferences.
 */
export function importGameNotation(text, options = {}) {
  if (typeof text !== 'string') throw new TypeError('棋谱必须是文本');
  const source = text.trim();
  const tokens = source ? source.split(/\s+/) : [];
  if (tokens.length > BOARD_SIZE * BOARD_SIZE) throw new RangeError('棋谱超过 225 手');

  const gameOptions = options && typeof options === 'object' ? { ...options } : {};
  if (!own(gameOptions, 'mode')) gameOptions.mode = 'local';
  let state = createGomokuGame(gameOptions);
  const occupied = new Set();
  for (const token of tokens) {
    const coordinate = notationCoordinate(token);
    if (!coordinate) throw new SyntaxError(`非法坐标：${token}`);
    const key = `${coordinate.row},${coordinate.col}`;
    if (occupied.has(key)) throw new Error(`重复落子：${token}`);
    if (state.status !== 'playing') throw new Error('终局后不能继续落子');
    const next = placeStone(state, coordinate.row, coordinate.col);
    if (next === state) throw new Error(`无法落子：${token}`);
    occupied.add(key);
    state = next;
  }
  return state;
}

function defaultStats() {
  return {
    ai: {
      easy: { wins: 0, losses: 0, draws: 0 },
      normal: { wins: 0, losses: 0, draws: 0 },
      hard: { wins: 0, losses: 0, draws: 0 },
    },
    local: { games: 0, blackWins: 0, whiteWins: 0, draws: 0 },
  };
}

function safeRecord(value) {
  if (!value || typeof value !== 'object') return {};
  return value;
}

function safeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

function readNumber(record, key) {
  try {
    return own(record, key) ? safeNumber(record[key]) : 0;
  } catch {
    return 0;
  }
}

function readRecord(record, key) {
  try {
    return own(record, key) ? safeRecord(record[key]) : {};
  } catch {
    return {};
  }
}

function sanitizeStats(value) {
  const source = safeRecord(value);
  const aiSource = readRecord(source, 'ai');
  const localSource = readRecord(source, 'local');
  const result = defaultStats();
  for (const level of ['easy', 'normal', 'hard']) {
    const record = readRecord(aiSource, level);
    result.ai[level] = {
      wins: readNumber(record, 'wins'),
      losses: readNumber(record, 'losses'),
      draws: readNumber(record, 'draws'),
    };
  }
  result.local = {
    games: readNumber(localSource, 'games'),
    blackWins: readNumber(localSource, 'blackWins'),
    whiteWins: readNumber(localSource, 'whiteWins'),
    draws: readNumber(localSource, 'draws'),
  };
  return result;
}

/** Serialize only the known, safe statistic fields. */
export function serializeGomokuStats(stats) {
  return JSON.stringify(sanitizeStats(stats));
}

/** Parse and sanitize statistics; malformed or hostile input becomes empty stats. */
export function deserializeGomokuStats(json) {
  if (json === null || json === undefined || json === '') return defaultStats();
  let value = json;
  if (typeof json === 'string') {
    try {
      value = JSON.parse(json);
    } catch {
      return defaultStats();
    }
  }
  try {
    return sanitizeStats(value);
  } catch {
    return defaultStats();
  }
}

