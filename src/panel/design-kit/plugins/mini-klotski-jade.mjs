import {
  BOARD_COLS, BOARD_ROWS, KLOTSKI_PRESETS as levels,
  getValidMoves, applyMove, isSolved, solveKlotski, exportSolutionNotation,
  serializeKlotskiStats, deserializeKlotskiStats,
} from './klotski-core.mjs';
import { injectKlotskiStyles } from './klotski-styles.mjs';

const STORAGE_KEY = 'mini-klotski-jade:stats:v1';
let memory;

// An unavailable provider can fail when accessed, when called, or asynchronously.
function statsStore(api, win) {
  const providers = [() => api.storage, () => win.localStorage, () => ({
    get: () => memory, set: (_, value) => { memory = value; },
  })];
  let preferred = null;
  async function read() {
    for (let i = 0; i < providers.length; i++) {
      try {
        const store = providers[i]();
        const get = store?.get ?? store?.getItem;
        const set = store?.set ?? store?.setItem;
        if (typeof get !== 'function' || typeof set !== 'function') continue;
        const value = await get.call(store, STORAGE_KEY);
        preferred ??= i;
        // A read-only host may have forced the previous write to a lower tier.
        if (value != null) return value;
      } catch { /* Try the next provider. */ }
    }
  }
  async function write(stats) {
    const json = serializeKlotskiStats(stats);
    for (let i = preferred; i < providers.length; i++) {
      try {
        const store = providers[i]();
        await (store.set ?? store.setItem).call(store, STORAGE_KEY, json);
        preferred = i;
        return;
      } catch { /* Storage may be read-only or full. */ }
    }
  }
  return { read, write };
}

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const ORDINALS = '一二三四五六七';
const GENERALS = ['关羽', '张飞', '赵云', '黄忠', '马超'];
const GUIDE = '将「玉玺」移至棋盘底部出口';
const pad = n => String(n).padStart(2, '0');
const formatTime = ms => `${pad(Math.floor(ms / 60000))}:${pad(Math.floor(ms / 1000) % 60)}`;
const direction = ({ dx, dy }) => dx < 0 ? '左' : dx > 0 ? '右' : dy < 0 ? '上' : '下';

function place(el, b, x = b.x, y = b.y) {
  el.style.transform = `translate(${100 * x / b.w}%, ${100 * y / b.h}%)`;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const releaseStyles = injectKlotskiStyles(doc);
  const removers = [];
  let disposed = false;

  function listen(target, type, listener) {
    target.addEventListener(type, listener);
    removers.push(() => target.removeEventListener(type, listener));
  }
  function add(parent, tag, cls, text) {
    const el = doc.createElement(tag);
    el.className = `kj-${cls}`;
    if (text != null) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function icon(parent, name) {
    const el = add(parent, 'i', 'icon');
    el.dataset.icon = name;
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
  function button(parent, action, label, symbol, showLabel = true) {
    const el = add(parent, 'button', 'action');
    el.type = 'button';
    el.dataset.action = action;
    el.setAttribute('aria-label', label);
    if (symbol) icon(el, symbol);
    if (showLabel) add(el, 'span', 'label', label);
    return el;
  }

  const game = add(root, 'section', 'game');
  game.lang = 'zh-CN';
  game.setAttribute('aria-label', '翡翠华容道');
  const panel = add(game, 'div', 'panel');
  const heading = add(panel, 'header', 'heading');
  add(heading, 'h2', 'title', '翡翠华容道');
  add(heading, 'span', 'seal', '雅玩').setAttribute('aria-hidden', 'true');

  const nav = add(panel, 'div', 'levels');
  const prev = button(nav, 'previous', '上一关', 'left', false);
  const picker = add(nav, 'label', 'picker');
  const ordinal = add(picker, 'span', 'ordinal');
  const levelName = add(picker, 'strong', 'level-name');
  const badge = icon(picker, 'check');
  badge.title = '已通关';
  icon(picker, 'down');
  const select = add(picker, 'select', 'select');
  select.setAttribute('aria-label', '选择关卡');
  const options = levels.map(({ id }) => {
    const item = add(select, 'option', 'option');
    item.value = id;
    return item;
  });
  const next = button(nav, 'next', '下一关', 'right', false);

  const statsBar = add(panel, 'div', 'stats');
  function metric(symbol, label) {
    const box = add(statsBar, 'div', 'metric');
    icon(box, symbol);
    add(box, 'span', 'caption', label);
    return add(box, 'strong', symbol);
  }
  const counter = metric('moves', '步数');
  const clock = metric('clock', '用时');
  const par = metric('par', 'Par');
  par.title = '最优步数';

  const frame = add(panel, 'div', 'frame');
  add(frame, 'div', 'rim');
  add(frame, 'div', 'inlays');
  const board = add(frame, 'div', 'board');
  board.tabIndex = 0;
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', '华容道棋盘。方向键选块，回车选定后用方向键移动，Esc 取消。');
  const exit = add(frame, 'div', 'exit');
  exit.setAttribute('aria-label', '底部出口');
  icon(exit, 'exit');

  const finish = add(frame, 'section', 'finish');
  finish.setAttribute('role', 'status');
  const stars = add(finish, 'div', 'stars');
  const starIcons = Array.from({ length: 3 }, () => icon(stars, 'star'));
  add(finish, 'strong', 'congrats', '玉玺出关');
  const completion = add(finish, 'div', 'completion');
  const result = add(finish, 'p', 'result');
  const advance = button(finish, 'advance', '下一关', 'right');

  const controls = add(panel, 'div', 'controls');
  const undo = button(controls, 'undo', '撤回', 'undo');
  const hint = button(controls, 'hint', '提示', 'hint');
  const restart = button(controls, 'restart', '重开', 'restart');
  const tools = add(panel, 'div', 'tools');
  const demo = button(tools, 'demo', '演示一步', 'demo');
  const copy = button(tools, 'copy', '复制走法', 'copy');
  const message = add(panel, 'div', 'message', GUIDE);
  message.setAttribute('role', 'status');
  const notation = add(panel, 'textarea', 'notation');
  notation.readOnly = true;
  notation.rows = 2;
  notation.setAttribute('aria-label', '已选中的走法，可手动复制');

  const store = statsStore(api, win);
  let stats = {};
  let levelIndex = 0, blocks, moves, history, solved, counted, assisted;
  let selected, cursor, hintSteps, drag, swallowClick;
  let copyVersion = 0;
  const tiles = new Map();
  const now = () => win.performance?.now() ?? Date.now();
  let elapsed = 0, started = null, timer = null;
  const hidden = () => doc.hidden || doc.visibilityState === 'hidden';
  const duration = () => Math.floor(elapsed + (started === null ? 0 : Math.max(0, now() - started)));
  function tick() {
    const text = formatTime(duration());
    if (clock.textContent !== text) clock.textContent = text;
  }
  function pause() {
    if (started === null) return;
    elapsed += Math.max(0, now() - started);
    started = null;
    win.clearInterval(timer);
    timer = null;
  }
  function syncClock() {
    if (solved || hidden()) pause();
    else if (started === null) {
      started = now();
      timer = win.setInterval(tick, 250);
    }
    tick();
  }

  function updatePicker() {
    const level = levels[levelIndex];
    select.value = level.id;
    ordinal.textContent = `第${ORDINALS[levelIndex]}关`;
    levelName.textContent = level.name;
    par.textContent = level.par;
    badge.hidden = !stats[level.id] && !counted;
    options.forEach((option, i) => {
      const { id, name, par } = levels[i];
      const record = stats[id];
      option.textContent = `${record ? '✓ ' : ''}第${ORDINALS[i]}关 · ${name}  Par ${par}` +
        (record ? `  最佳 ${record.bestMoves} 步 / ${formatTime(record.bestTimeMs)} · ${record.wins} 次` : '');
    });
  }

  // Order writes behind initial hydration, even if the user solves immediately.
  let saving = store.read().then(json => {
    stats = deserializeKlotskiStats(json);
    if (!disposed) updatePicker();
  });
  function recordWin() {
    const { id, par } = levels[levelIndex];
    const steps = history.length, time = duration();
    const rating = steps === par ? 3 : steps <= Math.ceil(par * 1.5) ? 2 : 1;
    stars.setAttribute('aria-label', `${rating} 星`);
    starIcons.forEach((star, i) => star.classList.toggle('kj-lit', i < rating));
    completion.textContent = assisted ? '辅助通关' : '纯净通关';
    result.textContent = `${steps} 步 / Par ${par} · ${formatTime(time)}`;
    const firstWin = !counted;
    counted = true;
    updatePicker();
    saving = saving.then(() => {
      const old = stats[id];
      if (!firstWin && steps >= old.bestMoves) return;
      stats[id] = {
        wins: Math.min(Number.MAX_SAFE_INTEGER, (old?.wins ?? 0) + Number(firstWin)),
        bestMoves: Math.min(old?.bestMoves ?? Infinity, steps),
        bestTimeMs: Math.min(old?.bestTimeMs ?? Infinity, time),
      };
      if (!disposed) updatePicker();
      return store.write(stats);
    });
    if (firstWin) api.toast?.(`${completion.textContent}！${steps} 步 · ${rating} 星`);
  }

  function buildTiles() {
    tiles.clear();
    board.replaceChildren();
    let across = 0, tall = blocks.filter(b => b.w === 2 && b.h === 1).length;
    for (const b of blocks) {
      const kind = b.w === 2 ? (b.h === 2 ? 'jade' : 'across') : (b.h === 2 ? 'tall' : 'pawn');
      const name = kind === 'jade' ? '玉玺' : kind === 'pawn' ? '兵' : GENERALS[kind === 'across' ? across++ : tall++];
      const el = add(board, 'button', 'block');
      el.type = 'button';
      el.tabIndex = -1;
      el.dataset.id = b.id;
      el.dataset.kind = kind;
      el.title = `${name} · ${b.id}`;
      el.style.width = `${100 * b.w / BOARD_COLS}%`;
      el.style.height = `${100 * b.h / BOARD_ROWS}%`;
      const face = add(el, 'span', 'face');
      add(face, 'span', 'inscription', name);
      const arrow = icon(el, 'arrow');
      tiles.set(b.id, { el, name, arrow });
    }
  }
  function markTiles() {
    const suggested = hintSteps[0];
    for (const b of blocks) {
      const { el, arrow, name } = tiles.get(b.id);
      const active = suggested?.id === b.id;
      el.classList.toggle('kj-chosen', b.id === selected);
      el.classList.toggle('kj-suggested', active);
      el.setAttribute('aria-pressed', String(b.id === selected));
      el.setAttribute('aria-label', `${name}，第 ${b.y + 1} 行第 ${b.x + 1} 列` +
        (active ? `，提示向${direction(suggested)}` : ''));
      arrow.hidden = !active;
      if (active) arrow.dataset.direction = direction(suggested);
    }
  }
  function render() {
    solved = isSolved(blocks);
    moves = solved ? [] : getValidMoves(blocks);
    setHintSteps([]);
    if (solved) selected = cursor = null;
    for (const b of blocks) {
      const { el } = tiles.get(b.id);
      place(el, b);
      el.disabled = solved;
    }
    markTiles();
    counter.textContent = history.length;
    undo.disabled = history.length === 0;
    hint.disabled = demo.disabled = solved;
    finish.hidden = !solved;
    message.textContent = selected ? '方向键移动 · Esc 取消选定' : GUIDE;
    syncClock();
    if (solved) recordWin();
  }
  function start(index) {
    cancelDrag();
    pause();
    elapsed = 0;
    levelIndex = (index + levels.length) % levels.length;
    blocks = levels[levelIndex].blocks;
    history = [];
    counted = assisted = false;
    selected = cursor = swallowClick = null;
    updatePicker();
    buildTiles();
    render();
  }
  function commit(move) {
    const next = applyMove(blocks, move);
    history.push({ blocks, move });
    blocks = next;
    render();
  }

  function clearCopy() {
    // Ignore late clipboard results after another request, move or level change.
    copyVersion++;
    notation.hidden = true;
    notation.value = '';
  }
  function setHintSteps(steps) {
    clearCopy();
    hintSteps = steps;
    copy.disabled = !hintSteps.length && !history.length;
    copy.title = hintSteps.length ? '复制从当前局面到出口的最优走法' : '复制本局已走的步骤';
  }
  async function copyMoves() {
    const steps = hintSteps.length ? hintSteps : history.map(entry => entry.move);
    if (!steps.length) return;
    const text = exportSolutionNotation(steps);
    const source = hintSteps.length ? '剩余最优走法' : '本局走法';
    clearCopy();
    const version = copyVersion;
    try {
      await win.navigator.clipboard.writeText(text);
    } catch {
      if (disposed || version !== copyVersion) return;
      message.textContent = `${source}已选中，请手动复制`;
      notation.value = text;
      notation.hidden = false;
      notation.focus();
      notation.select();
      return;
    }
    if (!disposed && version === copyVersion) message.textContent = `已复制${source} · ${steps.length} 步`;
  }
  function assist(play) {
    if (solved) return;
    cancelDrag();
    selected = cursor = swallowClick = null;
    const { firstMove, steps, par, solvable } = solveKlotski(blocks);
    if (!firstMove) {
      setHintSteps([]);
      markTiles();
      message.textContent = solvable === false ? '当前局面无解，请撤回' : '已达搜索上限，请尝试撤回';
      return;
    }
    assisted = true;
    if (play) commit(firstMove);
    else {
      setHintSteps(steps);
      markTiles();
    }
    // A shortest path's suffix is optimal too; the demo needs only one BFS.
    const remaining = play ? par - 1 : par;
    const action = `「${tiles.get(firstMove.id).name}」${play ? '已' : ''}向${direction(firstMove)}移`;
    message.textContent = `${action} · 当前距出口最短剩余 ${remaining} 步`;
  }

  function handleClick(event) {
    const el = event.target.closest('[data-id]');
    if (!el || !board.contains(el) || solved || drag) return;
    if (el === swallowClick) {
      swallowClick = null;
      return;
    }
    const id = el.dataset.id;
    const choices = moves.filter(m => m.id === id);
    const suggested = hintSteps[0];
    cursor = selected = id;
    el.focus({ preventScroll: true });
    if (choices.length === 1 || suggested?.id === id) {
      selected = null;
      commit(choices.length === 1 ? choices[0] : suggested);
    } else {
      setHintSteps([]);
      message.textContent = choices.length ? '拖动滑块或按方向键选择移动方向' : '此块暂时无法移动';
      markTiles();
    }
  }

  function pointerDown(event) {
    const el = event.target.closest('[data-id]');
    if (!el || !board.contains(el) || solved || drag || event.isPrimary === false || event.button > 0) return;
    swallowClick = null;
    const b = blocks.find(block => block.id === el.dataset.id);
    const size = board.getBoundingClientRect().width / BOARD_COLS || 80;
    drag = { el, b, size, pointer: event.pointerId, x: event.clientX, y: event.clientY };
    el.setPointerCapture?.(event.pointerId);
  }
  function pointerMove(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { el, b, size, x, y } = drag;
    const u = event.clientX - x, v = event.clientY - y;
    const distance = Math.max(Math.abs(u), Math.abs(v));
    if (!drag.sliding && distance < 5) return;
    drag.sliding = true;
    const horizontal = Math.abs(u) > Math.abs(v);
    const dx = horizontal ? Math.sign(u) : 0, dy = horizontal ? 0 : Math.sign(v);
    const legal = moves.find(m => m.id === b.id && m.dx === dx && m.dy === dy);
    drag.move = distance >= size * 0.18 ? legal : null;
    const fraction = legal ? Math.min(distance / size, 1) : 0;
    el.classList.add('kj-dragging');
    place(el, b, b.x + dx * fraction, b.y + dy * fraction);
  }
  function cancelDrag() {
    if (!drag) return;
    const { el, b, pointer } = drag;
    drag = null;
    if (el.hasPointerCapture?.(pointer)) el.releasePointerCapture(pointer);
    el.classList.remove('kj-dragging');
    place(el, b);
  }
  function pointerUp(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    pointerMove(event);
    const { el, b, sliding, move } = drag;
    cancelDrag();
    if (!sliding) return; // Native click handles taps, including assistive clicks.
    swallowClick = el;
    if (move) {
      selected = null;
      cursor = b.id;
      commit(move);
    }
  }

  // Arrow keys navigate by geometry until Enter/Space locks a piece for moving.
  function navigate(dx, dy) {
    const from = blocks.find(b => b.id === cursor);
    if (!from) return moves.find(m => m.dx === dx && m.dy === dy)?.id ?? moves[0]?.id;
    let score = Infinity, best = cursor;
    for (const b of blocks) {
      const x = b.x - from.x + (b.w - from.w) / 2;
      const y = b.y - from.y + (b.h - from.h) / 2;
      const along = x * dx + y * dy;
      const distance = along + Math.abs(x * dy - y * dx) * 3;
      if (along > 0 && distance < score) {
        best = b.id;
        score = distance;
      }
    }
    return best;
  }
  function keyDown(event) {
    if (solved || drag || event.isComposing || event.keyCode === 229 || event.altKey ||
        event.ctrlKey || event.metaKey || !board.contains(doc.activeElement)) return;
    const key = event.key;
    const arrow = Object.hasOwn(ARROWS, key) && ARROWS[key];
    if (!arrow && !['Enter', ' ', 'Escape'].includes(key)) return;
    event.preventDefault();
    swallowClick = null;
    if (arrow && selected) {
      const [dx, dy] = arrow;
      const move = moves.find(m => m.id === selected && m.dx === dx && m.dy === dy);
      if (move) commit(move);
      return;
    }
    if (key === 'Escape') selected = null;
    else if (arrow) cursor = navigate(...arrow);
    else {
      cursor ??= hintSteps[0]?.id ?? moves[0]?.id;
      selected = selected ? null : cursor;
    }
    if (cursor) tiles.get(cursor).el.focus({ preventScroll: true });
    message.textContent = selected ? '方向键移动 · Esc 取消选定' : '方向键选块 · 回车选定';
    markTiles();
  }

  listen(prev, 'click', () => start(levelIndex - 1));
  listen(next, 'click', () => start(levelIndex + 1));
  listen(advance, 'click', () => { start(levelIndex + 1); board.focus(); });
  listen(select, 'change', () => start(levels.findIndex(l => l.id === select.value)));
  listen(restart, 'click', () => start(levelIndex));
  listen(undo, 'click', () => {
    cancelDrag();
    if (!history.length) return;
    blocks = history.pop().blocks;
    selected = cursor = swallowClick = null;
    render();
  });
  listen(hint, 'click', () => assist(false));
  listen(demo, 'click', () => assist(true));
  listen(copy, 'click', copyMoves);
  listen(board, 'click', handleClick);
  listen(board, 'pointerdown', pointerDown);
  listen(board, 'pointermove', pointerMove);
  listen(board, 'pointerup', pointerUp);
  for (const type of ['pointercancel', 'lostpointercapture']) {
    listen(board, type, event => { if (drag?.pointer === event.pointerId) cancelDrag(); });
  }
  listen(board, 'keydown', keyDown);
  listen(doc, 'visibilitychange', () => { cancelDrag(); syncClock(); });
  start(0);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      pause();
      cancelDrag();
      for (const remove of removers) remove();
      game.remove();
      releaseStyles();
    },
  };
}
