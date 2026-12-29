export const DIFFICULTIES = Object.freeze({
  easy: Object.freeze({ rows: 6, cols: 6, mines: 6 }),
  classic: Object.freeze({ rows: 8, cols: 8, mines: 10 }),
  medium: Object.freeze({ rows: 10, cols: 10, mines: 18 }),
});

export function getDailyMineSeed(date = new Date()) {
  if (!Number.isFinite(date.getTime())) throw new RangeError('无效的每日一局日期');
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function seededMineRng(seed) {
  // 将日期或数字种子混入 32 位初值，每局使用独立的生成器。
  const text = String(seed);
  let state = 2166136261;
  for (let i = 0; i < text.length; i++) {
    state = Math.imul(state ^ text.charCodeAt(i), 16777619);
  }
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function createBoard(difficulty = 'classic', rng) {
  if (!Object.hasOwn(DIFFICULTIES, difficulty)) {
    throw new RangeError(`未知难度：${difficulty}`);
  }
  const { rows, cols, mines } = DIFFICULTIES[difficulty];
  const cells = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({
      mine: false, adjacent: 0, revealed: false, flagged: false,
    })),
  );
  return { difficulty, rows, cols, mineCount: mines, cells, status: 'ready', rng };
}

function inBounds(state, row, col) {
  return Number.isInteger(row) && row >= 0 && row < state.rows &&
    Number.isInteger(col) && col >= 0 && col < state.cols;
}

function* neighbors(state, row, col) {
  for (let r = Math.max(0, row - 1); r <= Math.min(state.rows - 1, row + 1); r++) {
    for (let c = Math.max(0, col - 1); c <= Math.min(state.cols - 1, col + 1); c++) {
      if (r !== row || c !== col) yield [r, c];
    }
  }
}

function copyBoard(state) {
  return { ...state, cells: state.cells.map(row => row.map(cell => ({ ...cell }))) };
}

export function placeMines(board, safeRow, safeCol, rng = board.rng ?? Math.random) {
  if (board.status !== 'ready' || !inBounds(board, safeRow, safeCol)) return board;

  const candidates = [];
  for (let r = 0; r < board.rows; r++) {
    for (let c = 0; c < board.cols; c++) {
      if (Math.abs(r - safeRow) > 1 || Math.abs(c - safeCol) > 1) {
        candidates.push([r, c]);
      }
    }
  }

  // 部分 Fisher–Yates：每颗雷只抽一次，即使 rng 恒为 0 也不会重复或重试。
  const next = copyBoard(board);
  for (let i = 0; i < board.mineCount; i++) {
    const j = i + Math.floor(rng() * (candidates.length - i));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    const [r, c] = candidates[i];
    next.cells[r][c].mine = true;
    for (const [nr, nc] of neighbors(next, r, c)) next.cells[nr][nc].adjacent++;
  }
  // 布雷后只保留局面数据，相同种子生成的状态可直接比较、复制。
  delete next.rng;
  next.status = 'playing';
  return next;
}

export function countRemainingMines(state) {
  let count = state.mineCount;
  for (const row of state.cells) {
    for (const cell of row) if (cell.flagged) count--;
  }
  return count;
}

export function isWon(state) {
  return state.status !== 'ready' && state.status !== 'lost' &&
    state.cells.every(row => row.every(cell => cell.mine || cell.revealed));
}

export function toggleFlag(state, row, col) {
  if (state.status === 'won' || state.status === 'lost' || !inBounds(state, row, col)) return state;
  const cell = state.cells[row][col];
  if (cell.revealed || (!cell.flagged && countRemainingMines(state) === 0)) return state;
  const next = copyBoard(state);
  next.cells[row][col].flagged = !cell.flagged;
  return next;
}

// 只在本次操作的私有副本上展开。入队时即揭开，保证每个空格至多入队一次。
function openCells(next, targets) {
  const queue = [];
  function open(row, col) {
    const cell = next.cells[row][col];
    if (cell.revealed || cell.flagged) return;
    cell.revealed = true;
    if (cell.mine) {
      cell.exploded = true;
      next.status = 'lost';
    } else if (cell.adjacent === 0) {
      queue.push([row, col]);
    }
  }

  for (const [r, c] of targets) {
    open(r, c);
    if (next.status === 'lost') {
      for (const row of next.cells) {
        for (const cell of row) if (cell.mine && !cell.flagged) cell.revealed = true;
      }
      return next;
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const [r, c] = queue[head];
    for (const [nr, nc] of neighbors(next, r, c)) open(nr, nc);
  }
  if (isWon(next)) {
    next.status = 'won';
    for (const row of next.cells) {
      for (const cell of row) if (cell.mine) cell.flagged = true;
    }
  }
  return next;
}

export function revealCell(state, row, col, rng) {
  if (state.status === 'won' || state.status === 'lost' || !inBounds(state, row, col)) return state;
  const cell = state.cells[row][col];
  if (cell.revealed || cell.flagged) return state;
  const next = state.status === 'ready' ? placeMines(state, row, col, rng) : copyBoard(state);
  return openCells(next, [[row, col]]);
}

export function chordCell(state, row, col, _rng) {
  if (state.status !== 'playing' || !inBounds(state, row, col)) return state;
  const cell = state.cells[row][col];
  if (!cell.revealed || cell.adjacent === 0) return state;

  const targets = [];
  let flags = 0;
  for (const [r, c] of neighbors(state, row, col)) {
    const neighbor = state.cells[r][c];
    if (neighbor.flagged) flags++;
    else if (!neighbor.revealed) targets.push([r, c]);
  }
  // 数字格已经布雷，连开必须沿用原雷区，不再消耗 rng。
  if (flags !== cell.adjacent || !targets.length) return state;
  return openCells(copyBoard(state), targets);
}

const nonnegativeInt = value => Number.isSafeInteger(value) && value >= 0;

export function recordBestTime(records, difficulty, seconds) {
  if (!Object.hasOwn(DIFFICULTIES, difficulty) || !nonnegativeInt(seconds)) return records;
  const best = records?.[difficulty];
  if (nonnegativeInt(best) && best <= seconds) return records;
  return { ...records, [difficulty]: seconds };
}

// 最佳秒数沿用旧版顶层字段；旧档没有局数，不能从最佳时间推算胜负。
export function getDifficultySummary(records, difficulty) {
  const known = Object.hasOwn(DIFFICULTIES, difficulty);
  const best = known ? records?.[difficulty] : undefined;
  const stats = known ? records?.stats?.[difficulty] : undefined;
  const valid = nonnegativeInt(stats?.played) && nonnegativeInt(stats.wins) && stats.wins <= stats.played;
  const played = valid ? stats.played : 0;
  const wins = valid ? stats.wins : 0;
  return {
    played, wins,
    winRate: played ? Math.round(100 * wins / played) : 0,
    bestSeconds: nonnegativeInt(best) ? best : null,
  };
}

export function recordMatchStats(records, difficulty, won, elapsedSeconds) {
  if (!Object.hasOwn(DIFFICULTIES, difficulty) || typeof won !== 'boolean' || !nonnegativeInt(elapsedSeconds)) {
    return records;
  }
  const { played, wins } = getDifficultySummary(records, difficulty);
  if (played === Number.MAX_SAFE_INTEGER) return records;
  const next = won ? recordBestTime(records, difficulty, elapsedSeconds) : records;
  return {
    ...next,
    stats: {
      ...records?.stats,
      [difficulty]: { played: played + 1, wins: wins + (won ? 1 : 0) },
    },
  };
}

function cleanRecords(value) {
  const records = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return records;
  for (const key of Object.keys(DIFFICULTIES)) {
    const { played, wins, bestSeconds } = getDifficultySummary(value, key);
    if (Object.hasOwn(value, key) && bestSeconds !== null) records[key] = bestSeconds;
    if (played) {
      records.stats ??= {};
      records.stats[key] = { played, wins };
    }
  }
  return records;
}

export function serializeRecords(records) {
  return JSON.stringify(cleanRecords(records));
}

export function deserializeRecords(raw) {
  try {
    return cleanRecords(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    return {};
  }
}
