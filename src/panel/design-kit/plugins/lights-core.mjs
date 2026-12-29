export const SIZES = Object.freeze([3, 5, 7]);

function checkSize(size) {
  if (!SIZES.includes(size)) throw new RangeError('灯阵尺寸须为 3、5 或 7');
}

function checkGrid(grid, size) {
  checkSize(size);
  if (!Array.isArray(grid) || grid.length !== size * size) {
    throw new RangeError('灯阵长度与尺寸不符');
  }
  for (const value of grid) {
    if (value !== 0 && value !== 1 && typeof value !== 'boolean') {
      throw new TypeError('灯格须为 0、1 或布尔值');
    }
  }
}

// Both the game and the coefficient matrix use the same non-wrapping cross.
function forCross(size, row, col, visit) {
  if (!Number.isInteger(row) || !Number.isInteger(col) ||
      row < 0 || col < 0 || row >= size || col >= size) return;
  const i = row * size + col;
  visit(i);
  if (row > 0) visit(i - size);
  if (row + 1 < size) visit(i + size);
  if (col > 0) visit(i - 1);
  if (col + 1 < size) visit(i + 1);
}

export function toggleCross(grid, size, row, col) {
  checkGrid(grid, size);
  const next = grid.slice();
  forCross(size, row, col, i => {
    next[i] = typeof next[i] === 'boolean' ? !next[i] : next[i] ^ 1;
  });
  return next;
}

// A[row][col] says whether pressing col changes lamp row. The last column is b.
export function solveLightsOut(grid, size) {
  checkGrid(grid, size);
  const n = grid.length;
  const rows = Array.from({ length: n }, () => new Uint8Array(n + 1));
  for (let col = 0; col < n; col++) {
    forCross(size, Math.floor(col / size), col % size, i => { rows[i][col] = 1; });
    rows[col][n] = Number(grid[col]);
  }

  const pivots = [];
  const free = [];
  for (let col = 0; col < n; col++) {
    const rank = pivots.length;
    let pivot = rank;
    while (pivot < n && !rows[pivot][col]) pivot++;
    if (pivot === n) {
      free.push(col);
      continue;
    }
    [rows[pivot], rows[rank]] = [rows[rank], rows[pivot]];
    for (let r = 0; r < n; r++) {
      if (r === rank || !rows[r][col]) continue;
      for (let k = col; k <= n; k++) rows[r][k] ^= rows[rank][k];
    }
    pivots.push(col);
  }

  const freeVars = free.length;
  if (rows.slice(pivots.length).some(row => row[n])) {
    return { solvable: false, moves: [], freeVars };
  }

  // Nullities for 3, 5, 7 are 0, 2, 0: at most four assignments, all exact.
  let moves;
  for (let mask = 0; mask < 2 ** freeVars; mask++) {
    const x = new Uint8Array(n);
    free.forEach((col, j) => { x[col] = (mask >> j) & 1; });
    pivots.forEach((col, r) => {
      x[col] = rows[r][n];
      for (const f of free) x[col] ^= rows[r][f] & x[f];
    });
    const candidate = [];
    for (let i = 0; i < n; i++) if (x[i]) candidate.push(i);
    if (!moves || candidate.length < moves.length) moves = candidate;
  }
  return { solvable: true, moves, freeVars };
}

export function verifySolution(grid, size, moves) {
  checkGrid(grid, size);
  let current = grid;
  for (const i of moves) {
    if (!Number.isInteger(i) || i < 0 || i >= grid.length) return false;
    current = toggleCross(current, size, Math.floor(i / size), i % size);
  }
  return !current.some(Boolean);
}

function level(id, name, ...pattern) {
  const size = pattern.length;
  const grid = Object.freeze(Array.from(pattern.join(''), Number));
  const solution = solveLightsOut(grid, size);
  if (!solution.solvable) throw new Error(`无解的精选关卡：${name}`);
  return Object.freeze({ id, name, size, grid, par: solution.moves.length });
}

export const PRESET_LEVELS = Object.freeze([
  level('spark', '初星', '010', '111', '010'),
  level('clover', '四叶', '010', '101', '010'),
  level('window', '花窗', '111', '101', '111'),
  level('ring', '星环', '01110', '10001', '10101', '10001', '01110'),
  level('jade', '玉佩', '00100', '01110', '11011', '01110', '00100'),
  level('moon', '满月', '11111', '10001', '10101', '10001', '11111'),
  level('wings', '双翼', '10001', '11011', '01110', '11011', '10001'),
  level('sky', '繁星', '0100010', '1110111', '0101010', '0011100', '0101010', '1110111', '0100010'),
  level('bell', '风铃', '0001000', '0011100', '0100010', '1100011', '0100010', '0011100', '0001000'),
  level('butterfly', '飞蝶', '1000001', '1101011', '0111110', '0011100', '0111110', '1101011', '1000001'),
]);

export function generateSolvablePuzzle(size, steps, rng = Math.random) {
  checkSize(size);
  if (!Number.isInteger(steps) || steps < 0) throw new RangeError('点击数须为非负整数');
  const n = size * size;
  const count = Math.min(steps, n);
  const indices = Array.from({ length: n }, (_, i) => i);
  let grid = Array(n).fill(0);
  // Partial Fisher–Yates also terminates for a constant random source.
  for (let i = 0; i < count; i++) {
    const sample = rng();
    if (!(sample >= 0 && sample < 1)) throw new RangeError('rng 须返回 [0, 1) 内的数');
    const j = i + Math.floor(sample * (n - i));
    [indices[i], indices[j]] = [indices[j], indices[i]];
    const press = indices[i];
    const next = toggleCross(grid, size, Math.floor(press / size), press % size);
    // A nonempty null-space pattern would give an already finished puzzle.
    if (i === count - 1 && count < n && !next.some(Boolean)) {
      const other = indices[count];
      grid = toggleCross(grid, size, Math.floor(other / size), other % size);
    } else {
      grid = next;
    }
  }
  return { grid, size, par: solveLightsOut(grid, size).moves.length };
}

// Cell i occupies bit i. BigInt keeps the top 17 bits of a 7×7 board intact.
export function encodePuzzleCode(grid, size) {
  checkGrid(grid, size);
  let bits = 0n;
  for (let i = grid.length - 1; i >= 0; i--) bits = (bits << 1n) | BigInt(grid[i]);
  return `L${size}:${bits.toString(16).padStart(Math.ceil(grid.length / 4), '0')}`;
}

export function decodePuzzleCode(code) {
  // Every supported square has 4k+1 cells, so only bit 0 of the first hex
  // digit may be set. Bound the input before matching or constructing a BigInt.
  if (typeof code !== 'string' || code.length > 16 || !/^L[357]:[01][0-9a-fA-F]+$/.test(code)) {
    throw new TypeError('分享码格式错误');
  }
  const size = Number(code[1]);
  const length = size * size;
  if (code.length !== 3 + Math.ceil(length / 4)) throw new RangeError('分享码长度与尺寸不符');
  const bits = BigInt(`0x${code.slice(3)}`);
  const grid = Array.from({ length }, (_, i) => Number((bits >> BigInt(i)) & 1n));
  return { grid, size };
}

export function createDailyPuzzle(dateKey, size) {
  checkSize(size);
  if (typeof dateKey !== 'string' || dateKey.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
      dateKey.startsWith('0000') || !Number.isFinite(Date.parse(dateKey)) ||
      new Date(dateKey).toISOString().slice(0, 10) !== dateKey) {
    throw new RangeError('日期须为有效的 YYYY-MM-DD');
  }
  // Mix the calendar key and size once, then draw from a local 32-bit LCG.
  let state = Math.imul(Number(dateKey.replaceAll('-', '')), 0x9e3779b1) ^ size;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  }
  return generateSolvablePuzzle(size, Math.ceil(size * size / 3), random);
}

function own(object, key) {
  if (object && typeof object === 'object' && !Array.isArray(object) && Object.hasOwn(object, key)) {
    return object[key];
  }
}

function cleanStats(source) {
  const result = {};
  for (const size of SIZES) {
    const record = own(source, size);
    const wins = own(record, 'wins');
    const stars = own(record, 'bestStars');
    const moves = own(record, 'bestMoves');
    result[size] = {
      wins: Number.isSafeInteger(wins) && wins >= 0 ? wins : 0,
      bestStars: Number.isInteger(stars) && stars >= 1 && stars <= 3 ? stars : 0,
      bestMoves: Number.isSafeInteger(moves) && moves > 0 ? moves : null,
    };
  }
  return result;
}

export function serializeLightsStats(stats) {
  return JSON.stringify(cleanStats(stats));
}

export function deserializeLightsStats(json) {
  try {
    return cleanStats(JSON.parse(json));
  } catch {
    return cleanStats(null);
  }
}
