const SPEEDS = {
  chill: { start: 220, min: 120 },
  classic: { start: 160, min: 85 },
  turbo: { start: 105, min: 55 },
};

const DIRECTIONS = {
  right: { x: 1, y: 0, opposite: 'left' },
  left: { x: -1, y: 0, opposite: 'right' },
  up: { x: 0, y: -1, opposite: 'down' },
  down: { x: 0, y: 1, opposite: 'up' },
};

const COMBO_STEPS = 12;
const UINT32_RANGE = 2 ** 32;

function localDateKey(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, '0')).join('-');
}

export function getDailySnakeSeed(dateInput = new Date()) {
  let dateKey = dateInput instanceof Date ? localDateKey(dateInput) : dateInput;
  // Validate a literal calendar day without converting it to the browser's time zone.
  const time = typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
    ? Date.parse(dateKey) : NaN;
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== dateKey) {
    dateKey = localDateKey(new Date());
  }
  // An odd multiplier spreads consecutive YYYYMMDD values without merging dates.
  const seed = Math.imul(Number(dateKey.replaceAll('-', '')), 0x9e3779b1) >>> 0;
  return { dateKey, seed };
}

function validDimensions(width, height) {
  return Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0
    && Number.isSafeInteger(width * height);
}

export function computeProgressPercent(state) {
  const { width, height, snake } = state ?? {};
  if (!validDimensions(width, height) || !Array.isArray(snake)) return 0;
  return Math.min(100, Math.round(snake.length * 1000 / (width * height)) / 10);
}

function initialSeed(seed) {
  if (seed === undefined) return Math.floor(Math.random() * UINT32_RANGE);
  if (typeof seed === 'number') return seed >>> 0;
  let value = 0;
  for (const char of String(seed)) value = (Math.imul(value, 31) + char.codePointAt(0)) >>> 0;
  return value;
}

// Keep the generator's cursor in the snapshot, so stepping a saved state is repeatable.
function placeFood(snake, width, height, seed, rng) {
  const next = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  const food = spawnFood(snake, width, height, rng ?? (() => next / UINT32_RANGE));
  return { food, seed: next };
}

export function spawnFood(snake, width, height, rng = Math.random) {
  const occupied = new Set(snake.map(({ x, y }) => y * width + x));
  const free = width * height - occupied.size;
  if (free <= 0) return null;

  // Pick an empty cell by rank, without retries even when only one cell is left.
  let rank = Math.floor(rng() * free);
  for (let i = 0; i < width * height; i++) {
    if (occupied.has(i)) continue;
    if (rank-- === 0) return { x: i % width, y: Math.floor(i / width) };
  }
  return null;
}

function initialSnake(width, height) {
  const x = Math.floor(width / 2);
  const y = Math.floor(height / 2);
  if (width >= 10 && height >= 6) {
    return [[1, -1], [0, -1], [-1, -1], [-2, -1], [-2, 0], [-2, 1], [-3, 1], [-4, 1]]
      .map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
  }
  const vertical = width === 1;
  const center = Math.floor(((vertical ? height : width) - 1) / 2);
  return Array.from({ length: Math.min(3, center + 1) }, (_, i) =>
    vertical ? { x: 0, y: center - i } : { x: center - i, y });
}

export function createSnakeGame({ width = 16, height = 16, speed = 'classic', mode = 'wall', seed } = {}) {
  if (!validDimensions(width, height)) {
    throw new RangeError('Board dimensions must be positive safe integers');
  }
  if (!Object.hasOwn(SPEEDS, speed) || !['wall', 'wrap'].includes(mode)) {
    throw new RangeError('Unknown speed or boundary mode');
  }
  const snake = initialSnake(width, height);
  const placement = placeFood(snake, width, height, initialSeed(seed));
  return {
    width, height, speed, mode, snake, ...placement,
    direction: width === 1 ? 'down' : 'right',
    queue: [], status: placement.food ? 'running' : 'won',
    score: 0, eaten: 0, combo: 0, bestCombo: 0, comboSteps: 0,
    tickMs: SPEEDS[speed].start,
  };
}

export function queueDirection(state, dir) {
  const { queue, direction, status } = state;
  if (status !== 'running' || queue.length >= 2 || !Object.hasOwn(DIRECTIONS, dir)) return state;
  const previous = queue.at(-1) ?? direction;
  if (dir === previous || dir === DIRECTIONS[previous].opposite) return state;
  return { ...state, queue: [...queue, dir] };
}

export function stepGame(state, rng) {
  if (state.status !== 'running') return state;
  const { width, height, snake, food, queue } = state;
  const direction = queue[0] ?? state.direction;
  const delta = DIRECTIONS[direction];
  let x = snake[0].x + delta.x;
  let y = snake[0].y + delta.y;
  if (state.mode === 'wrap') {
    x = (x + width) % width;
    y = (y + height) % height;
  } else if (x < 0 || x >= width || y < 0 || y >= height) {
    return { ...state, status: 'lost', reason: 'wall', queue: [] };
  }

  const growing = x === food.x && y === food.y;
  // Collision and movement must agree on which segments remain in this tick.
  const body = growing ? snake : snake.slice(0, -1);
  if (body.some(cell => cell.x === x && cell.y === y)) {
    return { ...state, status: 'lost', reason: 'self', queue: [] };
  }

  const moved = [{ x, y }, ...body];
  const next = { ...state, snake: moved, direction, queue: queue.slice(1) };
  if (!growing) {
    const comboSteps = Math.max(0, state.comboSteps - 1);
    return { ...next, comboSteps, combo: comboSteps ? state.combo : 0 };
  }

  const placement = placeFood(moved, width, height, state.seed, rng);
  const combo = state.combo + 1;
  const eaten = state.eaten + 1;
  const { start, min } = SPEEDS[state.speed];
  return {
    ...next, ...placement, eaten, combo, comboSteps: COMBO_STEPS,
    score: state.score + 10 * combo,
    bestCombo: Math.max(state.bestCombo, combo),
    tickMs: Math.max(min, Math.round(start * 0.96 ** eaten)),
    status: placement.food ? 'running' : 'won',
  };
}

function counter(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function modeStats(record) {
  return {
    highScore: counter(record?.highScore),
    bestCombo: counter(record?.bestCombo),
    games: counter(record?.games),
  };
}

function normalizeStats(stats) {
  return { wall: modeStats(stats?.wall), wrap: modeStats(stats?.wrap) };
}

export function serializeSnakeStats(stats) {
  return JSON.stringify(normalizeStats(stats));
}

export function deserializeSnakeStats(json) {
  try {
    return normalizeStats(JSON.parse(json));
  } catch {
    return normalizeStats(null);
  }
}
