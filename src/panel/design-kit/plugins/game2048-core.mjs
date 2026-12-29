const SIZE = 4;
const MAX_HISTORY = 5;
const DIRECTIONS = ['up', 'down', 'left', 'right'];
const RNG_STEP = 0x6d2b79f5;

function validSeed(seed) {
  return Number.isSafeInteger(seed) || (typeof seed === 'string' && seed.length > 0);
}

// Mulberry32 advances by a fixed increment, so a saved turn can jump straight
// to its next draw without serializing a mutable generator.
export function seededRng(seed, skip = 0) {
  let value = 0;
  if (typeof seed === 'string') {
    for (let i = 0; i < seed.length; i++) {
      value = (Math.imul(value, 31) + seed.charCodeAt(i)) >>> 0;
    }
  } else {
    value = seed >>> 0;
  }
  value = (value + Math.imul(skip, RNG_STEP)) >>> 0;
  return () => {
    value = (value + RNG_STEP) >>> 0;
    let t = Math.imul(value ^ (value >>> 15), value | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

export function getDailySeed(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMaxTile(board) {
  return Math.max(0, ...board.flat());
}

function emptyBoard() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
}

function validLimit(limit) {
  return Number.isInteger(limit) && limit >= 1 && limit <= MAX_HISTORY;
}

function validCounter(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function createGame({ rng, seed, historyLimit = MAX_HISTORY, bestScore = 0, bestTile = 0 } = {}) {
  const gameSeed = validSeed(seed) ? seed : null;
  const random = rng ?? (gameSeed === null ? Math.random : seededRng(gameSeed));
  const board = spawnTile(spawnTile(emptyBoard(), random), random);
  return {
    board,
    score: 0,
    moves: 0,
    continued: false,
    bestScore: validCounter(bestScore) ? bestScore : 0,
    bestTile: Math.max(getMaxTile(board), validTile(bestTile) ? bestTile : 0),
    seed: gameSeed,
    historyLimit: validLimit(historyLimit) ? historyLimit : MAX_HISTORY,
    history: [],
  };
}

// The first draw selects an empty cell in row-major order, the second its value.
export function spawnTile(board, rng = Math.random) {
  const free = [];
  board.forEach((row, r) => row.forEach((value, c) => {
    if (value === 0) free.push([r, c]);
  }));
  if (!free.length) return board;

  const [r, c] = free[Math.floor(rng() * free.length)];
  const next = board.map(row => row.slice());
  next[r][c] = rng() < 0.9 ? 2 : 4;
  return next;
}

export function hasMoves(board) {
  return board.some((row, r) => row.some((value, c) =>
    value === 0 || value === row[c + 1] || value === board[r + 1]?.[c]
  ));
}

export function isWon(board) {
  return getMaxTile(board) >= 2048;
}

export function isGameOver(board) {
  return !hasMoves(board);
}

export function continueGame(state) {
  if (state.continued || !isWon(state.board) || isGameOver(state.board)) return state;
  return { ...state, continued: true };
}

function snapshot({ board, score, moves, continued }) {
  return { board, score, moves, continued };
}

// Read each line starting at the destination edge. Only consume original tiles,
// never the newly produced sums. The UI uses the same plan for slide animations.
export function moveWithSlides(state, direction, rng) {
  if (!DIRECTIONS.includes(direction) || (!state.continued && isWon(state.board))) {
    return { state, slides: [] };
  }

  const vertical = direction === 'up' || direction === 'down';
  const reversed = direction === 'right' || direction === 'down';
  const values = state.board.flat();
  const board = emptyBoard();
  const slides = [];
  let score = state.score;

  for (let i = 0; i < SIZE; i++) {
    const line = Array.from({ length: SIZE }, (_, j) => vertical ? j * SIZE + i : i * SIZE + j);
    if (reversed) line.reverse();
    const filled = line.filter(index => values[index] !== 0);
    let target = 0;
    for (let j = 0; j < filled.length; j++) {
      const from = filled[j];
      const to = line[target++];
      let value = values[from];
      slides.push({ from, to, value });
      if (j + 1 < filled.length && values[filled[j + 1]] === value) {
        slides.push({ from: filled[++j], to, value });
        value *= 2;
        score += value;
      }
      board[Math.floor(to / SIZE)][to % SIZE] = value;
    }
  }

  if (slides.every(({ from, to }) => from === to)) return { state, slides: [] };
  // Two opening tiles plus one per valid move, each consuming two draws.
  const random = rng ?? (state.seed == null ? Math.random : seededRng(state.seed, 4 + 2 * state.moves));
  const nextBoard = spawnTile(board, random);
  return {
    state: {
      ...state,
      board: nextBoard,
      score,
      bestScore: Math.max(score, state.bestScore),
      bestTile: Math.max(state.bestTile ?? 0, getMaxTile(nextBoard)),
      moves: state.moves + 1,
      history: [...state.history, snapshot(state)].slice(-state.historyLimit),
    },
    slides,
  };
}

export function move(state, direction, rng) {
  return moveWithSlides(state, direction, rng).state;
}

export function undoMove(state) {
  if (!state.history.length) return state;
  // Keep both records, including the largest tile in a legacy save.
  return {
    ...state,
    ...state.history.at(-1),
    bestTile: Math.max(state.bestTile ?? 0, getMaxTile(state.board)),
    history: state.history.slice(0, -1),
  };
}

export function serializeGame(state) {
  return JSON.stringify({ version: 1, ...state });
}

function validTile(n) {
  return n === 0 || (Number.isSafeInteger(n) && n >= 2 && 2 ** Math.round(Math.log2(n)) === n);
}

function validSnapshot(item) {
  const board = item?.board;
  return Array.isArray(board) && board.length === SIZE &&
    board.every(row => Array.isArray(row) && row.length === SIZE && row.every(validTile)) &&
    board.some(row => row.some(Boolean)) &&
    validCounter(item.score) && validCounter(item.moves) &&
    typeof item.continued === 'boolean' && (!item.continued || isWon(board));
}

export function deserializeGame(data, options = {}) {
  try {
    // A host may have already decoded JSON. Normalize those objects too so
    // sparse arrays cannot bypass the per-cell checks, or alias saved state.
    const saved = JSON.parse(typeof data === 'string' ? data : JSON.stringify(data));
    if (saved?.version === 1 && validSnapshot(saved) && validCounter(saved.bestScore) &&
        saved.bestScore >= saved.score && validLimit(saved.historyLimit) &&
        Array.isArray(saved.history) && saved.history.length <= saved.historyLimit &&
        saved.history.every(item => validSnapshot(item) && item.score <= saved.bestScore)) {
      return {
        ...snapshot(saved),
        bestScore: saved.bestScore,
        bestTile: validTile(saved.bestTile) ? saved.bestTile : 0,
        seed: validSeed(saved.seed) ? saved.seed : null,
        historyLimit: saved.historyLimit,
        history: saved.history.map(snapshot),
      };
    }
  } catch {
    // A damaged save must not prevent the workbench from opening the game.
  }
  return createGame(options);
}
