import {
  LEVELS, createSokobanState, movePlayer, undoMove, detectCornerDeadlocks,
  DIRECTION_LABELS, formatNextHint, summarizeProgress, serializeProgress, deserializeProgress,
} from './sokoban-core.mjs';
import { injectSokobanStyles } from './sokoban-styles.mjs';

const SAVE_KEY = 'mini-sokoban.progress.v1';
const memory = new WeakMap();
const lastWriteTier = new WeakMap();
const KEYS = {
  arrowup: 'U', arrowdown: 'D', arrowleft: 'L', arrowright: 'R',
  w: 'U', s: 'D', a: 'L', d: 'R', z: 'undo', r: 'restart',
};

// Keep access to each provider inside its own try block: even reading the
// localStorage property can throw in a sandboxed workbench.
function progressStore(doc, api, onChange) {
  const sources = [
    () => api.storage,
    () => doc.defaultView?.localStorage ?? globalThis.localStorage,
    () => ({ get: () => memory.get(doc), set: (_, value) => memory.set(doc, value) }),
  ];
  const records = {};
  let syncing = false;
  let dirty = false;

  function merge(index, moves, pushes) {
    const old = records[index];
    records[index] = {
      solved: true,
      bestMoves: Math.min(moves, old?.bestMoves ?? Infinity),
      bestPushes: Math.min(pushes, old?.bestPushes ?? Infinity),
    };
  }

  // Merge before writing so a late async load cannot overwrite a new win.
  // Coalesce any further wins while an async provider is still writing.
  async function sync() {
    if (syncing) return;
    syncing = true;
    try {
      const unreadable = new Set();
      for (const [tier, source] of sources.entries()) {
        try {
          const store = source();
          if (!store) continue;
          let raw = (store.getItem ?? store.get).call(store, SAVE_KEY);
          if (raw?.then) raw = await raw;
          if (raw == null) continue;
          const saved = deserializeProgress(typeof raw === 'string' ? raw : JSON.stringify(raw));
          for (const [i, record] of Object.entries(saved)) {
            merge(i, record.bestMoves, record.bestPushes);
          }
          // A read-only host may still return its old scores. Also load the
          // fallback that accepted our latest write in this document.
          if (Object.keys(saved).length && tier >= (lastWriteTier.get(doc) ?? 0)) break;
        } catch {
          unreadable.add(tier);
        }
      }
      onChange(records);
      while (dirty) {
        dirty = false;
        const json = serializeProgress(records);
        for (const [tier, source] of sources.entries()) {
          if (unreadable.has(tier)) continue;
          try {
            const store = source();
            if (!store) continue;
            const written = (store.setItem ?? store.set).call(store, SAVE_KEY, json);
            if (written?.then) await written;
            lastWriteTier.set(doc, tier);
            break;
          } catch { /* Try the next provider. */ }
        }
      }
    } finally {
      syncing = false;
    }
  }

  sync();
  return state => {
    merge(state.levelIndex, state.moves, state.pushes);
    onChange(records);
    dirty = true;
    sync();
  };
}

const ICONS = {
  cube: 'M12 2 2.8 7v10L12 22l9.2-5V7L12 2ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5v4',
  star: 'm12 2 3 6.4 7 1-5 5 .9 7-5.9-3.3-6 3.3 1-7-5-5 7-1Z',
  steps: 'M3 10C2 4 5 1 8 3c2 1 2 6 1 8l-6-1ZM4 14l5 1c0 4-5 4-5-1Zm11 1c-1-2-1-7 1-8 3-2 6 1 5 7l-6 1Zm0 4 5-1c0 5-5 5-5 1Z',
  push: 'M2 12h10M8 8l4 4-4 4M14 5h7v14h-7',
  trophy: 'M6 3h12v5c0 5-3 8-6 8S6 13 6 8V3Zm0 2H2c0 5 2 7 5 7m11-7h4c0 5-2 7-5 7m-5 4v5m-4 0h8',
  undo: 'M9 4 3 10l6 6M3 10h11c5 0 7 3 7 9',
  restart: 'M4 4v6h6M4 10a8.5 8.5 0 1 1 1.5 7',
  hint: 'M9 17v-1.5C9 13 5.5 12 5.5 8.3a6.5 6.5 0 0 1 13 0C18.5 12 15 13 15 15.5V17Zm1 4h4',
  next: 'M3 12h17m-7-7 7 7-7 7',
  U: 'M12 20V4m-7 7 7-7 7 7', D: 'M12 4v16m-7-7 7 7 7-7',
  L: 'M20 12H4m7-7-7 7 7 7', R: 'M4 12h16m-7-7 7 7-7 7',
};

function svg(doc, size, paths) {
  const ns = 'http://www.w3.org/2000/svg';
  const image = doc.createElementNS(ns, 'svg');
  image.setAttribute('viewBox', `0 0 ${size} ${size}`);
  image.setAttribute('aria-hidden', 'true');
  image.setAttribute('stroke-linecap', 'round');
  image.setAttribute('stroke-linejoin', 'round');
  for (const [d, fill = 'none', stroke = 'none', width = 2] of paths) {
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', fill);
    path.setAttribute('stroke', stroke);
    path.setAttribute('stroke-width', width);
    image.append(path);
  }
  return image;
}

// The little warehouse cat and wooden crates are drawn on a 64-unit grid.
const CAT = [
  ['M9 55a23 6 0 1 0 46 0 23 6 0 1 0-46 0', '#18383033'],
  ['M43 52Q59 54 56 39', 'none', '#3c403e', 9],
  ['M43 52Q59 54 56 39', 'none', '#f9b565', 4],
  ['M16 39Q10 52 16 56Q21 60 26 55H37Q43 60 48 55Q52 51 46 39Z', '#fff8e8', '#353e3d', 2.8],
  ['M16 39Q30 51 46 39', 'none', '#069478', 6],
  ['M29 46a3 3 0 1 0 6 0 3 3 0 1 0-6 0', '#ffbf45', '#875a23', 1.3],
  ['M10 22 12 7Q13 3 17 6L26 12Q32 10 38 12L47 6Q51 3 52 7L54 22C63 52 1 52 10 22Z', '#fffcf1', '#353e3d', 3],
  ['M15 18 16 10 22 15ZM42 15 48 10 49 18Z', '#ffad92'],
  ['M27 13Q32 12 37 13L35 17 32 14 29 18Z', '#f4ac5e'],
  ['M16 32h3m26 0h3', 'none', '#ffb89e', 4],
  ['M22 25v3m20-3v3', 'none', '#263635', 4.5],
  ['M28 32q2 3 4 0 2 3 4 0M31 29h2l-1 1Z', 'none', '#343a39', 2],
];
const CRATE = [
  ['M5 12Q5 6 11 6H53Q59 6 59 12V55Q59 60 53 60H11Q5 60 5 55Z', 'var(--wood-side)', 'var(--wood-ink)', 2.6],
  ['M5 10Q5 5 11 5H53Q59 5 59 10V49Q59 54 53 54H11Q5 54 5 49Z', 'var(--wood)', 'var(--wood-ink)', 2.6],
  ['M14 14H50V45H14Z', 'var(--wood-side)', 'var(--wood-ink)'],
  ['M26 15V44M38 15V44', 'none', 'var(--wood-ink)', 1.4],
  ['M15 15 49 44M49 15 15 44', 'none', 'var(--wood-ink)', 9],
  ['M15 15 49 44M49 15 15 44', 'none', 'var(--wood)', 5.5],
  ['M12 9H52', 'none', '#ffffff70', 2.5],
  ['M10 15v.1m44 0v.1M10 48v.1m44 0v.1', 'none', 'var(--wood-ink)', 2.8],
];

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const releaseStyles = injectSokobanStyles(doc);
  const cleanups = [];
  let disposed = false;
  let composing = false;
  let state = createSokobanState(0);
  let progress = {};

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function icon(name) {
    const fill = name === 'star' ? 'currentColor' : 'none';
    return svg(doc, 24, [[ICONS[name], fill, 'currentColor', 1.9]]);
  }
  function listen(node, type, handle) {
    node.addEventListener(type, handle);
    cleanups.push(() => node.removeEventListener(type, handle));
  }
  function button(className, label, action) {
    const node = el('button', className);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    listen(node, 'click', () => {
      action();
      if (!disposed) board.focus({ preventScroll: true });
    });
    return node;
  }

  const game = el('section', 'msk');
  game.setAttribute('aria-label', '推箱子');
  const header = el('div', 'msk-head');
  const logo = el('span', 'msk-logo');
  logo.append(icon('cube'));
  const title = el('span', 'msk-title');
  const count = el('span', 'msk-count');
  const stars = el('span', 'msk-stars');
  stars.setAttribute('role', 'status');
  stars.setAttribute('aria-label', '总进度');
  stars.append(icon('star'), count);
  header.append(logo, el('strong', 'msk-name', '推箱子'), title, stars);

  const strip = el('div', 'msk-levels');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', '选择关卡');
  const levels = LEVELS.map(({ name }, i) => {
    const btn = button('msk-level', `第 ${i + 1} 关 ${name}`, () => start(i));
    btn.append(el('span', '', String(i + 1)), icon('star'));
    strip.append(btn);
    return btn;
  });

  const stats = el('div', 'msk-stats');
  function metric(symbol, label) {
    const item = el('div', 'msk-stat');
    const value = el('strong', 'msk-value');
    item.append(icon(symbol), el('span', '', label), value);
    stats.append(item);
    return value;
  }
  const moves = metric('steps', '步数');
  const pushes = metric('push', '推动');
  const best = metric('trophy', '最佳');

  const scene = el('div', 'msk-scene');
  const board = el('div', 'msk-board');
  board.tabIndex = 0;
  board.setAttribute('role', 'application');
  const status = el('div', 'msk-status');
  status.setAttribute('role', 'status');
  scene.append(board, status);
  const player = el('div', 'msk-piece msk-player');
  player.append(svg(doc, 64, CAT));
  let crates = [];

  const toolbar = el('div', 'msk-tools');
  function tool(symbol, label, action, description = label) {
    const btn = button(`msk-tool msk-${symbol}`, description, action);
    btn.title = description;
    btn.append(icon(symbol), el('span', '', label));
    toolbar.append(btn);
    return btn;
  }
  const undo = tool('undo', '撤回', () => update(undoMove(state)), '撤回 (Z)');
  tool('restart', '重开', () => start(state.levelIndex), '重开 (R)');
  const hint = tool('hint', '提示', showHint, '提示下一步');
  const next = tool('next', '下一关', () => start(state.levelIndex + 1));

  const pad = el('div', 'msk-pad');
  pad.setAttribute('role', 'group');
  pad.setAttribute('aria-label', '移动');
  const arrows = {};
  for (const [dir, label] of Object.entries(DIRECTION_LABELS)) {
    const arrow = button('msk-arrow', label, () => update(movePlayer(state, dir)));
    arrow.append(icon(dir));
    pad.append(arrow);
    arrows[dir] = arrow;
  }
  const help = el('div', 'msk-help', '点击棋盘后，用方向键或 WASD 移动 · Z 撤回 · R 重开');
  game.append(header, strip, stats, scene, toolbar, pad, help);
  root.append(game);

  function showProgress() {
    const record = progress[state.levelIndex];
    best.textContent = record ? `${record.bestMoves} 步 · ${record.bestPushes} 推` : '—';
    const { solvedCount, totalLevels, completionPercent, allSolved } = summarizeProgress(progress);
    const badge = `已通关 ${solvedCount}/${totalLevels} · ${completionPercent}%`;
    if (count.textContent !== badge) count.textContent = badge;
    if (state.solved) {
      message('win', allSolved ? `${totalLevels} 关全通！满仓而归` : '通关！所有木箱已归位');
    }
    levels.forEach((btn, i) => {
      const label = `第 ${i + 1} 关 ${LEVELS[i].name}${progress[i] ? '，已通关' : ''}`;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', String(i === state.levelIndex));
      btn.className = progress[i] ? 'msk-level msk-complete' : 'msk-level';
    });
  }

  function start(index) {
    state = createSokobanState(index);
    title.textContent = LEVELS[index].name;
    board.setAttribute('aria-label', `第 ${index + 1} 关 ${title.textContent}，方向键或 WASD 移动，Z 撤回，R 重开`);
    board.style.setProperty('--cols', state.width);
    board.style.setProperty('--rows', state.height);
    board.replaceChildren();
    for (let cell = 0; cell < state.width * state.height; cell++) {
      const type = state.walls.includes(cell) ? 'wall' : state.targets.includes(cell) ? 'target' : 'floor';
      board.append(el('div', `msk-${type}`));
    }
    crates = state.boxes.map(() => {
      const crate = el('div', 'msk-piece msk-box');
      crate.append(svg(doc, 64, CRATE));
      board.append(crate);
      return crate;
    });
    board.append(player);
    next.disabled = index === LEVELS.length - 1;
    showProgress();
    render();
  }

  function place(piece, cell) {
    const x = cell % state.width, y = Math.floor(cell / state.width);
    piece.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  function message(kind, text) {
    status.className = `msk-status msk-status-${kind}`;
    if (status.textContent !== text) status.textContent = text;
  }

  function render() {
    moves.textContent = String(state.moves);
    pushes.textContent = String(state.pushes);
    undo.disabled = !state.history.length;
    hint.disabled = state.solved;
    for (const arrow of Object.values(arrows)) {
      arrow.className = 'msk-arrow';
      arrow.disabled = state.solved;
    }
    const stuck = detectCornerDeadlocks(state);
    place(player, state.player);
    state.boxes.forEach((cell, i) => {
      const modifier = state.targets.includes(cell) ? ' msk-home' : stuck.has(cell) ? ' msk-stuck' : '';
      crates[i].className = `msk-piece msk-box${modifier}`;
      place(crates[i], cell);
    });
    if (state.solved) return;
    if (stuck.size) {
      message('warn', '木箱卡在角落了，试试撤回');
    } else {
      message('play', '把木箱推到圆形标记上');
    }
  }

  function showHint() {
    const { dir, label, remainingMoves } = formatNextHint(state);
    if (!dir) {
      message(state.solved ? 'win' : 'warn', label);
      return;
    }
    message('hint', `${label} · 预计剩余 ${remainingMoves} 步`);
    arrows[dir].className = 'msk-arrow msk-suggested';
  }

  function update(changed) {
    if (changed === state) return;
    state = changed;
    if (state.solved) save(state);
    render();
    if (state.solved) {
      try {
        api.toast?.(`第 ${state.levelIndex + 1} 关通关！${state.moves} 步 · ${state.pushes} 推`);
      } catch { /* The in-game status also announces the win. */ }
    }
  }

  listen(board, 'click', () => board.focus({ preventScroll: true }));
  listen(board, 'compositionstart', () => { composing = true; });
  listen(board, 'compositionend', () => { composing = false; });
  listen(board, 'blur', () => { composing = false; });
  listen(board, 'keydown', event => {
    if (event.target !== board || (board.getRootNode?.() ?? doc).activeElement !== board) return;
    if (doc.hasFocus?.() === false || composing || event.isComposing || event.keyCode === 229) return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (!Object.hasOwn(KEYS, key)) return;
    event.preventDefault();
    event.stopPropagation();
    const command = KEYS[key];
    if (command === 'restart') start(state.levelIndex);
    else if (command === 'undo') update(undoMove(state));
    else update(movePlayer(state, command));
  });

  start(0);
  const save = progressStore(doc, api, records => {
    if (disposed) return;
    progress = records;
    showProgress();
  });
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const cleanup of cleanups) cleanup();
      game.remove();
      releaseStyles();
    },
  };
}
