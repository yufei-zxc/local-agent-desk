export const MAZE_SIZES = Object.freeze([11, 19, 27]);

const directions = {
  up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0],
};
const offsets = Object.values(directions);
const point = (x, y) => Object.freeze({ x, y });
const same = (a, b) => a.x === b.x && a.y === b.y;

// FNV-1a over UTF-16 code units, then Mulberry32. Only the caller chooses a seed.
function randomSource(seed) {
  if (typeof seed !== 'string' && !Number.isSafeInteger(seed)) {
    throw new TypeError('seed 必须是字符串或安全整数');
  }
  const text = String(seed);
  let state = 2166136261;
  for (let i = 0; i < text.length; i++) {
    state = Math.imul(state ^ text.charCodeAt(i), 16777619);
  }
  return (limit) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor(((t ^ (t >>> 14)) >>> 0) / 4294967296 * limit);
  };
}

function checkConfig(size, algorithm) {
  if (!MAZE_SIZES.includes(size)) throw new RangeError('迷宫尺寸须为 11、19 或 27');
  if (algorithm !== 'backtracker' && algorithm !== 'prims') {
    throw new RangeError('未知的迷宫算法');
  }
}

export function generateMaze(size = 19, { algorithm = 'backtracker', seed = 0 } = {}) {
  checkConfig(size, algorithm);
  const pick = randomSource(seed);
  const grid = Array.from({ length: size }, () => Array(size).fill(1));
  const start = point(1, 1);
  const goal = point(size - 2, size - 2);
  grid[1][1] = 0;

  // Odd/odd cells are rooms. Each accepted edge joins exactly one new room.
  function edgesFrom({ x, y }) {
    const edges = [];
    for (const [dx, dy] of offsets) {
      const nx = x + 2 * dx, ny = y + 2 * dy;
      if (grid[ny]?.[nx] === 1) edges.push({ x: nx, y: ny, dx, dy });
    }
    return edges;
  }
  function carve({ x, y, dx, dy }) {
    grid[y - dy][x - dx] = 0;
    grid[y][x] = 0;
  }

  if (algorithm === 'backtracker') {
    const stack = [start];
    while (stack.length) {
      const edges = edgesFrom(stack.at(-1));
      if (!edges.length) {
        stack.pop();
        continue;
      }
      const edge = edges[pick(edges.length)];
      carve(edge);
      stack.push(edge);
    }
  } else {
    const frontier = edgesFrom(start);
    while (frontier.length) {
      const i = pick(frontier.length);
      const edge = frontier[i];
      frontier[i] = frontier.at(-1);
      frontier.pop();
      if (grid[edge.y][edge.x] === 0) continue;
      carve(edge);
      frontier.push(...edgesFrom(edge));
    }
  }

  const optimalPath = solveMazeShortestPath(grid, size, start, goal);
  grid.forEach(Object.freeze);
  return Object.freeze({
    size, algorithm, seed, grid: Object.freeze(grid), start, goal,
    optimalPath: Object.freeze(optimalPath), optimalLength: optimalPath.length - 1,
  });
}

function passable(grid, size, x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 &&
    x < size && y < size && grid[y]?.[x] === 0;
}

/** A* with a consistent Manhattan heuristic. Paths include both endpoints. */
export function solveMazeShortestPath(grid, size, start, goal) {
  if (!Array.isArray(grid) || !Number.isInteger(size) || grid.length !== size ||
      !passable(grid, size, start?.x, start?.y) || !passable(grid, size, goal?.x, goal?.y)) {
    return [];
  }
  const first = start.y * size + start.x;
  const last = goal.y * size + goal.x;
  const previous = new Int32Array(size * size).fill(-1);
  const distance = new Float64Array(size * size).fill(Infinity);
  distance[first] = 0;
  // At most 729 cells. Keeping just the frontier avoids sorting the whole grid.
  const open = new Set([first]);
  while (open.size) {
    let current, best = Infinity;
    for (const id of open) {
      const score = distance[id] + Math.abs(id % size - goal.x) +
        Math.abs(Math.floor(id / size) - goal.y);
      if (score < best) {
        current = id;
        best = score;
      }
    }
    if (current === last) {
      const path = [];
      for (let id = last; id !== -1; id = previous[id]) {
        path.push(point(id % size, Math.floor(id / size)));
      }
      return path.reverse();
    }
    open.delete(current);
    for (const [dx, dy] of offsets) {
      const x = current % size + dx, y = Math.floor(current / size) + dy;
      if (!passable(grid, size, x, y)) continue;
      const id = y * size + x;
      if (distance[current] + 1 >= distance[id]) continue;
      distance[id] = distance[current] + 1;
      previous[id] = current;
      open.add(id);
    }
  }
  return [];
}

export function createMazeState(maze) {
  return Object.freeze({
    maze, position: maze.start, path: Object.freeze([maze.start]), steps: 0, won: false,
  });
}

/** A blocked move returns the identical state; only successful moves cost steps. */
export function stepMaze(state, dir) {
  if (state.won || typeof dir !== 'string' || !Object.hasOwn(directions, dir)) return state;
  const { maze, position, path } = state;
  const [dx, dy] = directions[dir];
  const x = position.x + dx, y = position.y + dy;
  if (!passable(maze.grid, maze.size, x, y)) return state;
  const next = point(x, y);
  const trail = path.length > 1 && same(path.at(-2), next) ? path.slice(0, -1) : [...path, next];
  return Object.freeze({
    maze, position: next, path: Object.freeze(trail), steps: state.steps + 1,
    won: same(next, maze.goal),
  });
}

function dailySeed(dateKey, size, algorithm) {
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new RangeError('日期格式须为 YYYY-MM-DD');
  }
  const [year, month, day] = dateKey.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!year || !days[month - 1] || !day || day > days[month - 1]) {
    throw new RangeError('无效的日历日期');
  }
  return `daily:${dateKey}:${size}:${algorithm}`;
}

export function createDailyMaze(dateKey, size = 19, algorithm = 'backtracker') {
  return generateMaze(size, { algorithm, seed: dailySeed(dateKey, size, algorithm) });
}

// Plain decimal tokens are numbers. Reserve '_' for digit strings and daily
// seeds, so decoding preserves the original seed type as well as the layout.
export function encodeMazeShareCode({ size, algorithm, seed }) {
  checkConfig(size, algorithm);
  let token;
  if (Number.isSafeInteger(seed) && !Object.is(seed, -0)) {
    token = String(seed);
  } else if (typeof seed === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(seed)) {
    token = /^\d+$/.test(seed) ? `_${seed}` : seed;
  } else if (typeof seed === 'string' && seed.startsWith('daily:')) {
    const date = seed.slice(6, 16);
    if (seed === dailySeed(date, size, algorithm)) token = `_D${date}`;
  }
  if (!token) throw new RangeError('种子不符合分享码规范');
  return `M${size}-${algorithm === 'prims' ? 'P' : 'B'}-${token}`;
}

export function decodeMazeShareCode(code) {
  const match = typeof code === 'string' && /^M(11|19|27)-([BP])-([a-zA-Z0-9_-]{1,65})$/.exec(code);
  if (!match) throw new RangeError('分享码格式无效');
  const size = Number(match[1]);
  const algorithm = match[2] === 'B' ? 'backtracker' : 'prims';
  const token = match[3];
  let seed = token;
  if (/^-?\d+$/.test(token)) seed = Number(token);
  else if (/^_\d+$/.test(token)) seed = token.slice(1);
  else if (token.startsWith('_D')) seed = dailySeed(token.slice(2), size, algorithm);
  const params = { size, algorithm, seed };
  // Reject aliases (leading zeros, -0), unsafe integers and unknown prefixes.
  if (encodeMazeShareCode(params) !== code) throw new RangeError('分享码格式无效');
  return Object.freeze(params);
}

function xmlText(text) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '=': '&#61;' };
  return text.replace(/[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '\uFFFD')
    .replace(/[&<>"'=]/g, char => entities[char]);
}

/** Self-contained 180 × 204 mm print sheet. No DOM, host theme or game state. */
export function exportMazeSvg(maze, { includeSolution = false } = {}) {
  const { size, algorithm, grid, seed } = maze;
  checkConfig(size, algorithm);
  if (typeof includeSolution !== 'boolean') throw new TypeError('includeSolution 必须为布尔值');
  if (!Array.isArray(grid) || grid.length !== size) throw new RangeError('迷宫网格无效');
  // Join wall centres instead of inking entire cells. Only bounded numeric
  // coordinates enter SVG attributes; the original seed is XML text only.
  const walls = [];
  for (let y = 0; y < size; y++) {
    const row = grid[y];
    if (!Array.isArray(row) || row.length !== size) throw new RangeError('迷宫行无效');
    for (let x = 0; x < size; x++) {
      if (row[x] === 0) continue;
      if (row[x] !== 1) throw new RangeError('迷宫格无效');
      const move = `M${x + .5} ${y + .5}`;
      if (x && row[x - 1]) walls.push(`${move}h-1`);
      if (y && grid[y - 1][x]) walls.push(`${move}v-1`);
    }
  }
  let solution = '';
  if (includeSolution) {
    const path = solveMazeShortestPath(grid, size, point(1, 1), point(size - 2, size - 2));
    const points = path.map(({ x, y }) => `${x + .5},${y + .5}`).join(' ');
    solution = `<polyline id="solution" points="${points}" stroke="#b43d28" stroke-width=".14" stroke-dasharray=".32 .23"/>`;
  }
  let code = '';
  try {
    code = encodeMazeShareCode({ size, algorithm, seed });
  } catch (error) {
    // R1 also permits arbitrary Unicode seeds. They can be printed without a code.
    if (!(error instanceof RangeError)) throw error;
  }
  const version = includeSolution ? '参考答案' : '空白题';
  const kind = algorithm === 'prims' ? '多岔 Prim' : '长廊回溯';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="180mm" height="204mm" viewBox="0 0 720 816" fill="#153e34">
  <title>墨竹迷宫 · ${version} · ${xmlText(String(seed))}</title>
  <rect width="720" height="816" fill="white"/>
  <text x="32" y="53" font-size="32" letter-spacing="4" font-weight="bold">墨竹迷宫</text>
  <text x="688" y="51" text-anchor="end" font-size="18">${size} × ${size} · ${kind} · ${version}</text>
  <g transform="translate(24 72) scale(${672 / size})" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="${walls.join('')}" stroke="#153e34" stroke-width=".24"/>
    ${solution}
    <circle cx="1.5" cy="1.5" r=".36" fill="#126550"/>
    <rect x="${size - 1.86}" y="${size - 1.86}" width=".72" height=".72" fill="#b43d28"/>
  </g>
  <circle cx="43" cy="773" r="8" fill="#126550"/><text x="60" y="779" font-size="17">起点</text>
  <rect x="116" y="765" width="16" height="16" fill="#b43d28"/><text x="141" y="779" font-size="17">终点</text>
  <text x="688" y="779" text-anchor="end" font-family="monospace" font-size="${code.length > 48 ? 11 : 16}">${xmlText(code)}</text>
</svg>`;
}

// Never copy arbitrary keys or inherited values into the saved record.
function cleanStats(stats) {
  const field = (object, key) => object && typeof object === 'object' &&
    !Array.isArray(object) && Object.hasOwn(object, key) ? object[key] : undefined;
  const count = (n, fallback = 0) => Number.isSafeInteger(n) && n >= 0 ? n : fallback;
  const result = {};
  for (const size of MAZE_SIZES) {
    const entry = field(stats, size);
    const wins = count(field(entry, 'wins'));
    const ratio = field(entry, 'bestStepRatio');
    result[size] = {
      wins,
      fogWins: Math.min(wins, count(field(entry, 'fogWins'))),
      assistedWins: Math.min(wins, count(field(entry, 'assistedWins'))),
      bestTimeMs: count(field(entry, 'bestTimeMs'), null),
      bestStepRatio: Number.isFinite(ratio) && ratio >= 1 ? ratio : null,
    };
  }
  return result;
}

export function serializeMazeStats(stats) {
  return JSON.stringify(cleanStats(stats));
}

export function deserializeMazeStats(json) {
  try {
    return cleanStats(typeof json === 'string' ? JSON.parse(json) : null);
  } catch {
    return cleanStats(null);
  }
}
