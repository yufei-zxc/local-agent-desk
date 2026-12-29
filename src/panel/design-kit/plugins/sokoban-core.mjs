function level(name, grid, solution) {
  return Object.freeze({ name, grid: Object.freeze(grid), solution });
}

export const LEVELS = Object.freeze([
  level('初入小仓', [
    '########',
    '#   #  #',
    '#      #',
    '# @ $ .#',
    '##    ##',
    '########',
  ], 'RRR'),
  level('转个弯', [
    '#######',
    '#    .#',
    '#     #',
    '#  $  #',
    '# @  ##',
    '#######',
  ], 'RUULURR'),
  level('并肩同行', [
    '########',
    '#  . . #',
    '#      #',
    '#  $ $ #',
    '# @    #',
    '########',
  ], 'RUUDDRRUU'),
  level('左右逢源', [
    '########',
    '# .  # #',
    '# #    #',
    '#  $$  #',
    '#    #.#',
    '# @    #',
    '########',
  ], 'URUURULDDRRURD'),
  level('借道而行', [
    '########',
    '#   #  #',
    '# $    #',
    '## ## .#',
    '#  $   #',
    '# +    #',
    '########',
  ], 'URRRDRULUULLULDDD'),
  level('穿过窄门', [
    '#########',
    '# .   . #',
    '#       #',
    '###  ####',
    '#  $ $  #',
    '#   @   #',
    '#########',
  ], 'LUUURULDDDDRRRULDLUUULURR'),
  level('辗转腾挪', [
    '########',
    '# .    #',
    '# $##  #',
    '#  * $ #',
    '#   # .#',
    '#  @   #',
    '########',
  ], 'RRURUULDLLDDRRUDLLUURRURDLLLDLLURU'),
  level('满仓而归', [
    '#########',
    '## ...  #',
    '#  # #  #',
    '#  $$  ##',
    '## $ #  #',
    '#   @   #',
    '###   ###',
    '#########',
  ], 'UUUDRRUULLDDDDLLUURRLLDRDRUUUDRLDDRRUUURUL'),
  level('曲径换位', [
    '#########',
    '# .  #  #',
    '# $#   .#',
    '## $ #  #',
    '#  # $ ##',
    '#.   # @#',
    '#  #    #',
    '#########',
  ], 'DLLLUURLDDRRUUUDLLUUULLDDDUUURRDRRLLDLRDDLLUUU'),
  level('四角团圆', [
    '#########',
    '# . @ . #',
    '# $###  #',
    '##   $ ##',
    '#  #$#$ #',
    '# .   . #',
    '###   ###',
    '#########',
  ], 'LLDDDLDRRDRRURUUUDLLLRRRDDLDLLURRLLLUUUDRRDULLDDRDRRULL'),
]);

export const DIRECTION_LABELS = Object.freeze({ U: '向上', L: '向左', D: '向下', R: '向右' });
const DIRECTIONS = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const DIRS = Object.keys(DIRECTIONS);
const HISTORY_LIMIT = 200;

// Positions are row-major cell numbers: y * width + x. Frozen arrays let
// snapshots safely share both the board and any boxes that didn't move.
export function createSokobanState(levelIndex = 0) {
  if (!Number.isInteger(levelIndex) || !LEVELS[levelIndex]) {
    throw new RangeError('Invalid Sokoban level');
  }
  const { grid } = LEVELS[levelIndex];
  const walls = [], targets = [], boxes = [];
  let player;
  for (const [cell, tile] of [...grid.join('')].entries()) {
    if (tile === '#') walls.push(cell);
    if ('.*+'.includes(tile)) targets.push(cell);
    if ('$*'.includes(tile)) boxes.push(cell);
    if ('@+'.includes(tile)) player = cell;
  }
  return Object.freeze({
    levelIndex, width: grid[0].length, height: grid.length,
    walls: Object.freeze(walls), targets: Object.freeze(targets),
    boxes: Object.freeze(boxes), player, moves: 0, pushes: 0,
    history: Object.freeze([]), solved: isSolved(targets, boxes),
  });
}

function isSolved(targets, boxes) {
  return boxes.every(cell => targets.includes(cell));
}

function neighbor(board, cell, dir) {
  const [dx, dy] = DIRECTIONS[dir];
  const x = cell % board.width + dx;
  const y = Math.floor(cell / board.width) + dy;
  if (x < 0 || x >= board.width || y < 0 || y >= board.height) return -1;
  const next = y * board.width + x;
  return board.walls.includes(next) ? -1 : next;
}

// Gameplay and search share the same collision rules. Search nodes don't
// need to allocate a new undo stack for every edge.
function step(board, { player, boxes }, dir) {
  const next = neighbor(board, player, dir);
  if (next === -1) return null;
  if (!boxes.includes(next)) return { player: next, boxes };
  const beyond = neighbor(board, next, dir);
  if (beyond === -1 || boxes.includes(beyond)) return null;
  // Preserve box identity for the view, even when boxes pass one another.
  const moved = boxes.map(cell => cell === next ? beyond : cell);
  return { player: next, boxes: moved };
}

export function movePlayer(state, dir) {
  if (state.solved || !Object.hasOwn(DIRECTIONS, dir)) return state;
  const next = step(state, state, dir);
  if (!next) return state;
  const { player, boxes, moves, pushes, solved, history } = state;
  const previous = Object.freeze({ player, boxes, moves, pushes, solved });
  const stack = history.slice(1 - HISTORY_LIMIT);
  stack.push(previous);
  return Object.freeze({
    ...state, player: next.player, boxes: Object.freeze(next.boxes),
    moves: moves + 1, pushes: pushes + Number(next.boxes !== boxes),
    solved: isSolved(state.targets, next.boxes), history: Object.freeze(stack),
  });
}

export function undoMove(state) {
  const { history } = state;
  if (!history.length) return state;
  return Object.freeze({
    ...state, ...history.at(-1), history: Object.freeze(history.slice(0, -1)),
  });
}

export function detectCornerDeadlocks(state) {
  const corners = new Set();
  for (const cell of state.boxes) {
    if (state.targets.includes(cell)) continue;
    const wall = dir => neighbor(state, cell, dir) === -1;
    if ((wall('U') || wall('D')) && (wall('L') || wall('R'))) corners.add(cell);
  }
  return corners;
}

// Work backwards from targets, ignoring other boxes. A predecessor needs
// space both for the box and for the player who would have pushed it.
function viableBoxCells(board) {
  const cells = new Set(board.targets);
  for (const cell of cells) {
    for (const dir of DIRS) {
      const from = neighbor(board, cell, dir);
      if (from !== -1 && neighbor(board, from, dir) !== -1) cells.add(from);
    }
  }
  return cells;
}

/** Shortest walking + pushing route from this position, or null if stuck. */
export function findSolution(state) {
  if (state.solved) return '';
  const viable = viableBoxCells(state);
  if (state.boxes.some(cell => !viable.has(cell))) return null;
  // Unlike the view, BFS considers permutations of boxes equivalent.
  const ordered = (a, b) => a - b;
  const start = { player: state.player, boxes: [...state.boxes].sort(ordered), path: '' };
  const key = ({ player, boxes }) => `${player}:${boxes}`;
  const seen = new Set([key(start)]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    for (const dir of DIRS) {
      const next = step(state, node, dir);
      if (!next) continue;
      if (next.boxes !== node.boxes) {
        if (next.boxes.some(cell => !viable.has(cell))) continue;
        next.boxes.sort(ordered);
      }
      const id = key(next);
      if (seen.has(id)) continue;
      if (isSolved(state.targets, next.boxes)) return node.path + dir;
      seen.add(id);
      queue.push({ ...next, path: node.path + dir });
    }
  }
  return null;
}

/** Remaining moves include the suggested step. Only a win has zero left. */
export function formatNextHint(state) {
  const route = findSolution(state);
  if (route === '') return { dir: null, label: '已通关，所有木箱都归位了！', remainingMoves: 0 };
  if (route === null) return { dir: null, label: '当前局面无解，试试先撤回或重开', remainingMoves: null };
  const dir = route[0];
  return { dir, label: `下一步：${DIRECTION_LABELS[dir]}移动`, remainingMoves: route.length };
}

// Only completed levels have a record. Reject corrupt entries individually
// so one damaged score doesn't erase the rest of the player's progress.
function cleanProgress(value) {
  const result = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  for (let i = 0; i < LEVELS.length; i++) {
    if (!Object.hasOwn(value, i)) continue;
    const record = value[i];
    if (record?.solved !== true) continue;
    const { bestMoves, bestPushes } = record;
    if (!Number.isSafeInteger(bestMoves) || !Number.isSafeInteger(bestPushes)) continue;
    if (bestPushes < 1 || bestMoves < bestPushes) continue;
    result[i] = { solved: true, bestMoves, bestPushes };
  }
  return result;
}

export function summarizeProgress(progress) {
  const records = Object.values(cleanProgress(progress));
  const solvedCount = records.length;
  const totalLevels = LEVELS.length;
  let totalBestMoves = 0, totalBestPushes = 0;
  for (const { bestMoves, bestPushes } of records) {
    totalBestMoves += bestMoves;
    totalBestPushes += bestPushes;
  }
  return {
    solvedCount, totalLevels, completionPercent: Math.round(100 * solvedCount / totalLevels),
    totalBestMoves, totalBestPushes, allSolved: solvedCount === totalLevels,
  };
}

export function serializeProgress(progress) {
  return JSON.stringify(cleanProgress(progress));
}

export function deserializeProgress(json) {
  try {
    return cleanProgress(JSON.parse(json));
  } catch {
    return {};
  }
}
