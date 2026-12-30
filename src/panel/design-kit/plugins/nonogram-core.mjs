// 1 is ink. Both an undecided square (0) and a pencil mark (-1) break a run.
export function computeLineClues(line) {
  const runs = [];
  let length = 0;
  for (const cell of line) {
    if (cell === 1) length++;
    else if (length) {
      runs.push(length);
      length = 0;
    }
  }
  if (length) runs.push(length);
  return runs.length ? runs : [0];
}

export function computePuzzleClues(solution) {
  const width = solution?.[0]?.length;
  if (!Array.isArray(solution) || !width) throw new TypeError('需要非空位图');
  for (const row of solution) {
    if (!Array.isArray(row) || row.length !== width) throw new TypeError('位图必须为矩形');
    for (const cell of row) {
      if (cell !== 0 && cell !== 1) throw new TypeError('位图仅允许 0 和 1');
    }
  }
  const rowClues = solution.map(computeLineClues);
  const colClues = Array.from({ length: width }, (_, c) => computeLineClues(solution.map(row => row[c])));
  const totalFilled = rowClues.flat().reduce((sum, n) => sum + n, 0);
  return { rowClues, colClues, totalFilled };
}

export function isLineSatisfied(currentLine, clue) {
  const runs = computeLineClues(currentLine);
  return runs.length === clue.length && runs.every((n, i) => n === clue[i]);
}

export function checkPuzzleComplete(grid, { rowClues, colClues }) {
  return grid.length === rowClues.length && grid.every((row, i) =>
    row.length === colClues.length && isLineSatisfied(row, rowClues[i])) &&
    colClues.every((clue, c) => isLineSatisfied(grid.map(row => row[c]), clue));
}

// Row-major, top left first (most significant bit). A 5×5 board leaves
// three unused high bits in its first hex digit; they must all be zero.
export function encodeNonogramCode(solution) {
  const size = solution?.length;
  if (!Array.isArray(solution) || (size !== 5 && size !== 10)) {
    throw new RangeError('分享码仅支持 5×5 或 10×10 位图');
  }
  let bits = 0n;
  for (const row of solution) {
    if (!Array.isArray(row) || row.length !== size) throw new TypeError('分享位图必须为正方形');
    for (const cell of row) {
      if (cell !== 0 && cell !== 1) throw new TypeError('分享位图仅允许 0 和 1');
      bits = (bits << 1n) | BigInt(cell);
    }
  }
  if (!bits) throw new RangeError('不能分享全空画谜');
  return `N${size}:${bits.toString(16).padStart(Math.ceil(size * size / 4), '0')}`;
}

export function decodeNonogramCode(code) {
  if (typeof code !== 'string' || (code.length !== 10 && code.length !== 29)) {
    throw new RangeError('分享码长度不正确');
  }
  const size = code.length === 10 ? 5 : 10;
  const prefix = `N${size}:`;
  const hex = code.slice(prefix.length);
  if (!code.startsWith(prefix) || !/^[0-9a-fA-F]+$/.test(hex)) {
    throw new TypeError('需要 N5: 或 N10: 开头的十六进制分享码');
  }
  const bits = BigInt(`0x${hex}`);
  if (!bits) throw new RangeError('分享码不能是全空画谜');
  if (bits >= (1n << BigInt(size * size))) throw new RangeError('分享码高位必须为零');
  const binary = bits.toString(2).padStart(size * size, '0');
  return Array.from({ length: size }, (_, i) => Array.from(binary.slice(i * size, (i + 1) * size), Number));
}

// Intersect all still-possible placements of each line. If this fills the
// board, the puzzle can be solved without guessing.
function placements(size, runs, index = 0, start = 0, bits = 0, out = []) {
  if (index === runs.length || runs[0] === 0) {
    out.push(bits);
  } else {
    const width = runs[index];
    for (let i = start; i + width <= size; i++) {
      const run = ((1 << width) - 1) << i;
      placements(size, runs, index + 1, i + width + 1, bits | run, out);
    }
  }
  return out;
}

export function canSolveByLineLogic(clues) {
  const { rowClues, colClues } = clues ?? {};
  if (!Array.isArray(rowClues) || !Array.isArray(colClues)) return false;
  const height = rowClues.length, width = colClues.length;
  if (!height || !width || height > 10 || width > 10) return false;
  const lines = [];
  for (const runs of [...rowClues, ...colClues]) {
    const size = lines.length < height ? width : height;
    if (!Array.isArray(runs) || !runs.length || runs.length > Math.ceil(size / 2)) return false;
    for (const n of runs) {
      if (!Number.isInteger(n) || n < 0 || n > size || (n === 0 && runs.length !== 1)) return false;
    }
    lines.push(placements(size, runs));
  }
  const ink = Array(lines.length).fill(0);
  const blank = Array(lines.length).fill(0);
  let changed;
  do {
    changed = false;
    for (let i = 0; i < lines.length; i++) {
      const options = lines[i] = lines[i].filter(bits =>
        (bits & ink[i]) === ink[i] && !(bits & blank[i]));
      if (!options.length) return false;
      const all = options.reduce((a, b) => a & b);
      const any = options.reduce((a, b) => a | b);
      const isRow = i < height;
      const bit = 1 << (isRow ? i : i - height);
      for (let j = 0; j < (isRow ? width : height); j++) {
        const other = isRow ? height + j : j;
        const target = all & (1 << j) ? ink : !(any & (1 << j)) ? blank : null;
        if (target && !(target[other] & bit)) {
          target[other] |= bit;
          changed = true;
        }
      }
    }
  } while (changed);
  return lines.every(options => options.length === 1);
}

function puzzle(id, title, label, accent, solution) {
  const size = solution.length;
  const clues = computePuzzleClues(solution);
  if (solution[0].length !== size || !clues.totalFilled || !checkPuzzleComplete(solution, clues)) {
    throw new Error(`画谜无效：${id}`);
  }
  return Object.freeze({ id, title, label, size, accent, solution: Object.freeze(solution.map(Object.freeze)) });
}

export const PUZZLE_GALLERY = Object.freeze([
  ['tea', '清茗一盏', '茶盏', '#23836b', [
    '01010',
    '11111',
    '11101',
    '11110',
    '01100',
  ]],
  ['moon', '一弯新月', '月牙', '#dc9c32', [
    '00111',
    '01100',
    '11000',
    '11100',
    '01111',
  ]],
  ['heart', '怦然心动', '爱心', '#db6364', [
    '01010',
    '11111',
    '11111',
    '01110',
    '00100',
  ]],
  ['pine', '山间青松', '青松', '#347754', [
    '00100',
    '01110',
    '00100',
    '11111',
    '00100',
  ]],
  ['cat', '花窗小猫', '小猫', '#d48843', [
    '1000000001',
    '1100000011',
    '1110110111',
    '1111111111',
    '1101111011',
    '1101111011',
    '1111001111',
    '1111111111',
    '0011111100',
    '0000000000',
  ]],
  ['whale', '鲸游碧海', '小鲸', '#367ead', [
    '0010100000',
    '0001000000',
    '0011110000',
    '0111111000',
    '1111111011',
    '1101111110',
    '1111111100',
    '0111111000',
    '0011110000',
    '0000000000',
  ]],
  ['bamboo', '竹影摇风', '竹叶', '#799543', [
    '0000100000',
    '0110100111',
    '0011111110',
    '0000111000',
    '0000100000',
    '1110100000',
    '0111101110',
    '0000111111',
    '0000100011',
    '0000100000',
  ]],
  ['sail', '轻舟扬帆', '帆船', '#cd6644', [
    '0000100000',
    '0001101000',
    '0011101100',
    '0111101110',
    '1111101111',
    '0000100000',
    '1111111111',
    '0111111110',
    '0011111100',
    '0000000000',
  ]],
].map(([id, title, label, accent, rows]) => {
  const entry = puzzle(id, title, label, accent, rows.map(row => Array.from(row, Number)));
  if (!canSolveByLineLogic(computePuzzleClues(entry.solution))) throw new Error(`无法推演：${id}`);
  return entry;
}));

function validDate(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const date = new Date(`${key}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === key;
}

export function createDailyNonogram(dateKey, size = 5) {
  if (!validDate(dateKey)) throw new RangeError('需要有效的 YYYY-MM-DD 日期');
  if (size !== 5) throw new RangeError('每日一题为 5×5');
  let seed = Number(dateKey.replaceAll('-', ''));
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let attempt = 0; attempt < 100; attempt++) {
    const solution = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => Number(random() < 0.55)));
    const clues = computePuzzleClues(solution);
    if (clues.totalFilled >= 9 && clues.totalFilled <= 18 && canSolveByLineLogic(clues)) {
      return puzzle(`daily-${dateKey}`, '每日一题', dateKey, '#248a7b', solution);
    }
  }
  return puzzle(`daily-${dateKey}`, '每日一题', dateKey, '#248a7b', PUZZLE_GALLERY[0].solution);
}

const galleryIds = new Set(PUZZLE_GALLERY.map(entry => entry.id));

function recordMap(source) {
  const clean = {};
  if (!source || typeof source !== 'object' || Array.isArray(source)) return clean;
  for (const [id, value] of Object.entries(source)) {
    if (!galleryIds.has(id) && !(id.startsWith('daily-') && validDate(id.slice(6)))) continue;
    if (Number.isSafeInteger(value) && value >= 0) clean[id] = value;
  }
  return clean;
}

function sanitize(data) {
  const field = name => data && Object.hasOwn(data, name) ? data[name] : undefined;
  const ids = field('unlocked');
  return {
    unlocked: Array.isArray(ids) ? [...new Set(ids.filter(id => galleryIds.has(id)))] : [],
    bestTimes: recordMap(field('bestTimes')),
    mistakes: recordMap(field('mistakes')),
  };
}

export function serializeNonogramProgress(progress) {
  return JSON.stringify(sanitize(progress));
}

export function deserializeNonogramProgress(json) {
  try {
    return sanitize(JSON.parse(json));
  } catch {
    return sanitize(null);
  }
}
