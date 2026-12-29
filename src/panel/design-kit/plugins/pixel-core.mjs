export const CANVAS_SIZES = Object.freeze([8, 16, 24]);
export const PIXEL_PALETTE = Object.freeze([
  '#10B981', '#25C5C3', '#92E5FA', '#4595F7', '#244378', '#A78BFA',
  '#FF89AB', '#FF705E', '#FFBB45', '#1D2534', '#C9D1DB', '#FAFCFF',
]);

const HISTORY_LIMIT = 30;

export function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

function validPixel(value) {
  return value === null || isHexColor(value);
}

function sameColor(a, b) {
  return a === b || (a !== null && b !== null && a.toUpperCase() === b.toUpperCase());
}

function validShape(board) {
  return CANVAS_SIZES.includes(board?.size) && Array.isArray(board.pixels)
    && board.pixels.length === board.size ** 2;
}

function validBoard(board) {
  if (!validShape(board)) return false;
  for (const pixel of board.pixels) if (!validPixel(pixel)) return false;
  return true;
}

export function createCanvasState(size = 16) {
  if (!CANVAS_SIZES.includes(size)) throw new RangeError('画布尺寸必须是 8、16 或 24');
  return { size, pixels: Array(size * size).fill(null), history: [] };
}

function inBounds(size, x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < size && y < size;
}

// Snapshots share immutable pixel buffers, never nested histories.
function commit(state, pixels, size = state.size) {
  const history = state.history.slice(1 - HISTORY_LIMIT);
  history.push({ size: state.size, pixels: state.pixels });
  return { size, pixels, history };
}

export function undo(state) {
  if (!state.history.length) return state;
  return { ...state.history.at(-1), history: state.history.slice(0, -1) };
}

export function applyStrokeBatch(state, points, color, { mirrorX = false } = {}) {
  if (!validPixel(color)) return state;
  const { size } = state;
  let pixels = state.pixels;
  function paint(index) {
    if (sameColor(pixels[index], color)) return;
    if (pixels === state.pixels) pixels = pixels.slice();
    pixels[index] = color;
  }
  for (const point of points) {
    const [x, y] = Array.isArray(point) ? point : [point?.x, point?.y];
    if (!inBounds(size, x, y)) continue;
    paint(y * size + x);
    if (mirrorX) paint(y * size + size - 1 - x);
  }
  return pixels === state.pixels ? state : commit(state, pixels);
}

export function setPixel(state, x, y, color, options) {
  return applyStrokeBatch(state, [[x, y]], color, options);
}

export function floodFill(state, startX, startY, newColor, { mirrorX = false } = {}) {
  const { size } = state;
  if (!inBounds(size, startX, startY) || !validPixel(newColor)) return state;
  let pixels = state.pixels;

  function fill(seed) {
    const target = pixels[seed];
    if (sameColor(target, newColor)) return;
    if (pixels === state.pixels) pixels = pixels.slice();
    const queue = [];
    // Mark on enqueue so every cell enters the BFS queue at most once.
    function visit(i) {
      if (sameColor(pixels[i], target)) {
        pixels[i] = newColor;
        queue.push(i);
      }
    }
    visit(seed);
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      if (i % size !== 0) visit(i - 1);
      if (i % size !== size - 1) visit(i + 1);
      if (i >= size) visit(i - size);
      if (i + size < pixels.length) visit(i + size);
    }
  }

  fill(startY * size + startX);
  if (mirrorX) fill(startY * size + size - 1 - startX);
  return pixels === state.pixels ? state : commit(state, pixels);
}

export function replaceCanvas(state, board) {
  if (!validBoard(board)) return state;
  if (board.size === state.size && board.pixels.every((color, i) => sameColor(color, state.pixels[i]))) {
    return state;
  }
  return commit(state, board.pixels.slice(), board.size);
}

export function clearCanvas(state) {
  if (state.pixels.every(pixel => pixel === null)) return state;
  return commit(state, Array(state.size ** 2).fill(null));
}

export function resizeCanvas(state, size) {
  if (size === state.size || !CANVAS_SIZES.includes(size)) return state;
  // Sample cell centers to keep hard edges and avoid introducing new colors.
  const source = n => Math.floor((n + 0.5) * state.size / size);
  const pixels = Array.from({ length: size ** 2 }, (_, i) =>
    state.pixels[source(Math.floor(i / size)) * state.size + source(i % size)]);
  return commit(state, pixels, size);
}

export function transformCanvas(state, action) {
  if (!['flipH', 'flipV', 'rotateCW'].includes(action)) return state;
  const { size, pixels } = state;
  const last = size - 1;
  // Map each destination cell back to its source, including transparent cells.
  const next = pixels.map((_, index) => {
    const x = index % size;
    const y = Math.floor(index / size);
    if (action === 'flipH') return pixels[y * size + last - x];
    if (action === 'flipV') return pixels[(last - y) * size + x];
    return pixels[(last - x) * size + y];
  });
  return next.every((color, i) => color === pixels[i]) ? state : commit(state, next);
}

export function serializeCanvas(state) {
  const { size, pixels } = validBoard(state) ? state : createCanvasState();
  return JSON.stringify({ size, pixels });
}

export function deserializeCanvas(json) {
  if (typeof json === 'string') {
    try {
      const board = JSON.parse(json);
      if (validBoard(board)) return { size: board.size, pixels: board.pixels, history: [] };
    } catch {
      // A truncated save is treated like any other invalid board.
    }
  }
  return createCanvasState();
}

function* mergedRects({ size, pixels }) {
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size;) {
      const start = x;
      const color = pixels[row + x++];
      if (!isHexColor(color)) continue;
      while (x < size && isHexColor(pixels[row + x]) && sameColor(color, pixels[row + x])) x++;
      yield { x: start, y, width: x - start, color };
    }
  }
}

export function summarizeCanvas(state) {
  const board = validShape(state) ? state : createCanvasState();
  const colors = new Set();
  let filledCount = 0;
  let mergedRectCount = 0;
  for (const { width, color } of mergedRects(board)) {
    filledCount += width;
    mergedRectCount++;
    colors.add(color.toUpperCase());
  }
  return {
    filledCount,
    totalCount: board.pixels.length,
    usedColors: colors.size,
    rawRectCount: filledCount,
    mergedRectCount,
    savedPercent: filledCount ? Math.round((filledCount - mergedRectCount) * 100 / filledCount) : 0,
  };
}

export function exportPixelsToSvg(state, { scale = 16, grid = false } = {}) {
  const board = validShape(state) ? state : createCanvasState();
  const { size } = board;
  const side = size * (Number.isSafeInteger(scale) && scale > 0 && scale <= 1024 ? scale : 16);
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">`,
  ];
  for (const { x, y, width, color } of mergedRects(board)) {
    parts.push(`<rect x="${x}" y="${y}" width="${width}" height="1" fill="${color}"/>`);
  }
  if (grid) {
    let lines = '';
    for (let i = 1; i < size; i++) lines += `M${i} 0V${size}M0 ${i}H${size}`;
    parts.push(`<path d="${lines}" fill="none" stroke="#64748B" stroke-opacity="0.35" vector-effect="non-scaling-stroke"/>`);
  }
  parts.push('</svg>');
  return parts.join('');
}

export function exportPixelsToDataUri(state, options) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(exportPixelsToSvg(state, options))}`;
}
