export const BOARD_COLS = 4;
export const BOARD_ROWS = 5;
export const EXIT_POS = Object.freeze({ x: 1, y: 3 });

const CELLS = BOARD_COLS * BOARD_ROWS;
const EXIT = EXIT_POS.y * BOARD_COLS + EXIT_POS.x;
const DIRS = [[0, 1, '↓'], [-1, 0, '←'], [1, 0, '→'], [0, -1, '↑']];

// Precompute the footprint and legal one-cell destinations for each rectangle.
// A base-5 digit at its top left records its shape, never its identity. Reading
// the digits in board order implicitly sorts all identical pieces by position.
function shape(w, h, digit) {
  const cells = Array(CELLS);
  for (let y = 0; y <= BOARD_ROWS - h; y++) {
    for (let x = 0; x <= BOARD_COLS - w; x++) {
      const p = y * BOARD_COLS + x;
      const mirror = y * BOARD_COLS + BOARD_COLS - w - x;
      const row = ((1 << w) - 1) << p;
      cells[p] = {
        mask: h === 1 ? row : row | (row << BOARD_COLS),
        key: digit * 5 ** p,
        reflected: digit * 5 ** mirror,
        next: DIRS.filter(([dx, dy]) => x + dx >= 0 && x + dx + w <= BOARD_COLS &&
          y + dy >= 0 && y + dy + h <= BOARD_ROWS)
          .map(([dx, dy]) => p + dx + dy * BOARD_COLS),
      };
    }
  }
  return cells;
}

const SHAPES = [shape(1, 1, 1), shape(2, 1, 2), shape(1, 2, 3), shape(2, 2, 4)];

function inspect(blocks) {
  if (!Array.isArray(blocks) || blocks.length > CELLS) throw new TypeError('Invalid board');
  const ids = new Set();
  const shapes = [], positions = [];
  let goal = -1, mask = 0, key = 0, reflected = 0;
  for (const { id, x, y, w, h } of blocks) {
    if ((typeof id !== 'string' && !Number.isSafeInteger(id)) || ids.has(id)) {
      throw new TypeError('Each block needs a unique id');
    }
    ids.add(id);
    if (![1, 2].includes(w) || ![1, 2].includes(h) || !Number.isInteger(x) ||
        !Number.isInteger(y) || x < 0 || y < 0 || x + w > BOARD_COLS || y + h > BOARD_ROWS) {
      throw new RangeError('Invalid block dimensions or position');
    }
    if (w === 2 && h === 2) {
      if (goal !== -1) throw new RangeError('Multiple goal blocks');
      goal = shapes.length;
    }
    const cells = SHAPES[(h - 1) * 2 + w - 1];
    const p = y * BOARD_COLS + x;
    const cell = cells[p];
    if (mask & cell.mask) throw new RangeError('Overlapping blocks');
    mask |= cell.mask;
    key += cell.key;
    reflected += cell.reflected;
    shapes.push(cells);
    positions.push(p);
  }
  return { shapes, positions, goal, mask, key, reflected };
}

function moveFor(id, delta) {
  return Object.freeze({ id, dx: delta % BOARD_COLS || 0, dy: Math.trunc(delta / BOARD_COLS) || 0 });
}

export function getValidMoves(blocks) {
  const { shapes, positions, mask } = inspect(blocks);
  const moves = [];
  for (let i = 0; i < blocks.length; i++) {
    const cells = shapes[i], from = positions[i];
    const other = mask ^ cells[from].mask;
    for (const to of cells[from].next) {
      if (!(other & cells[to].mask)) moves.push(moveFor(blocks[i].id, to - from));
    }
  }
  return Object.freeze(moves);
}

function freezeBoard(blocks) {
  return Object.freeze(blocks.map(block => Object.freeze(block)));
}

export function applyMove(blocks, move) {
  if (!move || !getValidMoves(blocks).some(m => m.id === move.id && m.dx === move.dx && m.dy === move.dy)) {
    throw new RangeError('Illegal Klotski move');
  }
  return freezeBoard(blocks.map(b => b.id === move.id
    ? { ...b, x: b.x + move.dx, y: b.y + move.dy } : { ...b }));
}

export function isSolved(blocks) {
  return blocks.some(b => b.w === 2 && b.h === 2 && b.x === EXIT_POS.x && b.y === EXIT_POS.y);
}

// Prefix integer IDs so a board containing both 7 and '7' round-trips exactly.
function notationId(id, index) {
  if (Number.isSafeInteger(id)) return `#${id}`;
  if (typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) return id;
  throw new TypeError(`第 ${index + 1} 步：滑块 ID 格式无效`);
}

function encodeStep(step, index) {
  const { id, dx, dy } = step ?? {};
  const code = notationId(id, index);
  const dir = DIRS.find(([x, y]) => dx === x && dy === y);
  if (!dir) throw new RangeError(`第 ${index + 1} 步：${code} 必须沿正交方向移动一格`);
  return code + dir[2];
}

export function exportSolutionNotation(steps) {
  if (!Array.isArray(steps)) throw new TypeError('走法必须是数组');
  return Array.from(steps, encodeStep).join(' ');
}

function parseToken(token, index) {
  const dir = DIRS.find(([, , arrow]) => token.endsWith(arrow));
  if (!dir) throw new SyntaxError(`第 ${index + 1} 步：方向必须是 ←、→、↑ 或 ↓`);
  const code = token.slice(0, -1);
  const id = code.startsWith('#') ? Number(code.slice(1)) : code;
  if (notationId(id, index) !== code) throw new SyntaxError(`第 ${index + 1} 步：整数 ID 格式无效`);
  return { id, dx: dir[0], dy: dir[1] };
}

// Replay in order so the reported index is always the first invalid step.
export function replayMoves(blocks, steps) {
  inspect(blocks);
  const text = typeof steps === 'string';
  const sequence = text ? steps.match(/\S+/g) ?? [] : steps;
  if (!Array.isArray(sequence)) throw new TypeError('走法必须是数组或记谱字符串');
  let current = freezeBoard(blocks.map(b => ({ ...b })));
  for (let i = 0; i < sequence.length; i++) {
    const step = text ? parseToken(sequence[i], i) : sequence[i];
    const token = text ? sequence[i] : encodeStep(step, i);
    const label = `第 ${i + 1} 步（${token}）`;
    const block = current.find(b => b.id === step.id);
    if (!block) throw new RangeError(`${label}：未知滑块 ID`);
    if (isSolved(current)) throw new RangeError(`${label}：棋局已通关`);
    try {
      current = applyMove(current, step);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      const x = block.x + step.dx, y = block.y + step.dy;
      const outside = x < 0 || y < 0 || x + block.w > BOARD_COLS || y + block.h > BOARD_ROWS;
      throw new RangeError(`${label}：${outside ? '滑块越界' : '与其他滑块碰撞'}`);
    }
  }
  return current;
}

export function canonicalBoardKey(blocks) {
  const { key, reflected } = inspect(blocks);
  // 5^20 < 2^53, so all 20 digits are exact in a JS Number.
  return Math.min(key, reflected).toString(36);
}

function solution(node, blocks) {
  const steps = [];
  while (node.parent) {
    const i = node.moved;
    steps.push(moveFor(blocks[i].id, node.positions[i] - node.parent.positions[i]));
    node = node.parent;
  }
  steps.reverse();
  return { solvable: true, par: steps.length, firstMove: steps[0] ?? null, steps };
}

const incomplete = solvable => ({ solvable, par: null, firstMove: null, steps: [] });

export function solveKlotski(blocks, maxStates = 150000) {
  const { shapes, goal, ...start } = inspect(blocks);
  if (goal === -1) return incomplete(false);
  if (start.positions[goal] === EXIT) return solution(start, blocks);
  if (!Number.isSafeInteger(maxStates) || maxStates < 1) return incomplete(null);
  const limit = Math.min(maxStates, 150000);
  const deadline = Date.now() + 1200;
  const queue = [start];
  // Only the visited set is canonical. Parents retain the original orientation
  // and piece indices, so every returned step is playable on the caller's board.
  const seen = new Set([Math.min(start.key, start.reflected)]);
  for (let head = 0; head < queue.length; head++) {
    if ((head & 255) === 0 && Date.now() >= deadline) return incomplete(null);
    const node = queue[head];
    for (let i = 0; i < shapes.length; i++) {
      const cells = shapes[i], a = cells[node.positions[i]];
      const other = node.mask ^ a.mask;
      for (const to of a.next) {
        const b = cells[to];
        if (other & b.mask) continue;
        const key = node.key - a.key + b.key;
        const reflected = node.reflected - a.reflected + b.reflected;
        const hash = Math.min(key, reflected);
        if (seen.has(hash)) continue;
        if (seen.size >= limit) return incomplete(null);
        seen.add(hash);
        const positions = node.positions.slice();
        positions[i] = to;
        const child = { positions, key, reflected, mask: other | b.mask, parent: node, moved: i };
        if (i === goal && to === EXIT) return solution(child, blocks);
        queue.push(child);
      }
    }
  }
  return incomplete(false);
}

// The same letter fills a whole rectangle; dots are empty cells.
function preset(id, name, par, layout) {
  const grid = layout.join('');
  const blocks = [];
  for (const letter of new Set(grid)) {
    if (letter === '.') continue;
    const p = grid.indexOf(letter);
    const w = p % BOARD_COLS < BOARD_COLS - 1 && grid[p + 1] === letter ? 2 : 1;
    const h = grid[p + BOARD_COLS] === letter ? 2 : 1;
    blocks.push({ id: letter === 'J' ? 'jade' : letter, x: p % BOARD_COLS, y: Math.floor(p / BOARD_COLS), w, h });
  }
  return Object.freeze({ id, name, par, blocks: freezeBoard(blocks) });
}

export const KLOTSKI_PRESETS = Object.freeze([
  preset('close', '近在咫尺', 3, ['abbc', 'adec', 'fJJg', 'fJJg', '.hi.']),
  preset('layers', '层层设防', 13, ['abbc', 'dJJe', 'dJJe', 'fghi', 'f..i']),
  preset('swallow', '小燕出巢', 22, ['abcd', 'abcd', 'eJJf', 'gJJh', '.ii.']),
  preset('split', '兵分两路', 49, ['aJJb', 'cJJd', 'effg', 'ehig', '.hi.']),
  preset('dragons', '双龙出海', 63, ['aabb', 'cJJd', 'eJJf', 'eggf', 'h..i']),
  preset('march', '齐头并进', 85, ['aJJb', 'aJJb', 'cdef', 'ghhi', 'g..i']),
  preset('pass', '横刀立马', 116, ['aJJb', 'aJJb', 'cdde', 'cfge', 'h..i']),
]);

function cleanStats(value) {
  const result = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  for (const { id } of KLOTSKI_PRESETS) {
    if (!Object.hasOwn(value, id)) continue;
    const record = value[id];
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    if (!['wins', 'bestMoves', 'bestTimeMs'].every(key => Object.hasOwn(record, key) &&
        Number.isSafeInteger(record[key]) && record[key] >= 0)) continue;
    const { wins, bestMoves, bestTimeMs } = record;
    if (wins > 0 && bestMoves > 0) result[id] = { wins, bestMoves, bestTimeMs };
  }
  return result;
}

export function serializeKlotskiStats(stats) {
  return JSON.stringify(cleanStats(stats));
}

export function deserializeKlotskiStats(json) {
  try {
    return cleanStats(typeof json === 'string' ? JSON.parse(json) : json);
  } catch {
    return {};
  }
}
