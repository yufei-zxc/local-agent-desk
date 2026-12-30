import {
  PUZZLE_GALLERY, canSolveByLineLogic, checkPuzzleComplete, computePuzzleClues, createDailyNonogram,
  decodeNonogramCode, encodeNonogramCode,
  deserializeNonogramProgress, isLineSatisfied, serializeNonogramProgress,
} from './nonogram-core.mjs';
import { icon, tiles } from './nonogram-art.mjs';
import { injectNonogramStyles } from './nonogram-styles.mjs';

const STORAGE_KEY = 'mini-nonogram-jade:progress:v1';
const memory = new WeakMap();
let boardCount = 0;

// Both workbench storage (get/set) and Web Storage may throw or reject.
function storageFor(api, doc) {
  const stores = [];
  for (const source of [() => api.storage, () => doc.defaultView?.localStorage]) {
    try {
      const store = source();
      const read = store?.getItem ?? store?.get;
      const write = store?.setItem ?? store?.set;
      if (read && write) stores.push({ read: read.bind(store), write: write.bind(store) });
    } catch { /* Storage can be inaccessible in an embedded document. */ }
  }
  stores.push({ read: () => memory.get(doc), write: (_, json) => memory.set(doc, json) });
  let firstAvailable = 0;
  function access(method, value, index = firstAvailable) {
    const retry = () => {
      if (index === firstAvailable) firstAvailable++;
      return access(method, value, index + 1);
    };
    const resolve = result => {
      if (method === 'read' && result == null && index + 1 < stores.length) {
        return access(method, value, index + 1);
      }
      return result;
    };
    try {
      const result = method === 'read' ? stores[index].read(STORAGE_KEY) : stores[index].write(STORAGE_KEY, value);
      return result?.then ? Promise.resolve(result).then(resolve, retry) : resolve(result);
    } catch {
      return retry();
    }
  }
  return { read: () => access('read'), write: value => access('write', value) };
}

const two = n => String(n).padStart(2, '0');
const formatTime = seconds => `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`;
function today() {
  const now = new Date();
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function newGame(puzzle) {
  return {
    puzzle, clues: computePuzzleClues(puzzle.solution),
    grid: puzzle.solution.map(row => row.map(() => 0)),
    history: [], mistakes: 0, elapsed: 0, won: false,
  };
}

function record(progress, id, time, mistakes) {
  if (PUZZLE_GALLERY.some(entry => entry.id === id) && !progress.unlocked.includes(id)) {
    progress.unlocked.push(id);
  }
  const best = progress.bestTimes[id] ?? Infinity;
  if (time < best || (time === best && mistakes < (progress.mistakes[id] ?? Infinity))) {
    progress.bestTimes[id] = time;
    progress.mistakes[id] = mistakes;
  }
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const timers = win.setInterval ? win : globalThis;
  const release = injectNonogramStyles(doc);
  const storage = storageFor(api, doc);
  const cleanup = [];
  const games = new Map();
  let disposed = false;
  let game, stroke, cursor = 0, mode = 1;
  let expanded = false, autoCross = false;
  let cells, rowHints, colHints;
  let interval, started, blurred = false, departed = false;
  let progress = deserializeNonogramProgress(null);
  let loaded = false, pendingWrite;

  function on(target, type, listener) {
    target.addEventListener(type, listener);
    cleanup.push(() => target.removeEventListener(type, listener));
  }
  function make(tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = `nj-${cls}`;
    if (text != null) node.textContent = text;
    return node;
  }
  function block(cls, ...children) {
    const node = make('div', cls);
    node.append(...children);
    return node;
  }
  function button(cls, label, symbol, action) {
    const node = make('button', cls);
    node.type = 'button';
    if (symbol) node.append(icon(doc, symbol));
    node.append(make('span', '', label));
    on(node, 'click', action);
    return node;
  }
  function sprite(id) {
    const node = make('i', 'sprite');
    node.style.backgroundImage = tiles[id];
    node.setAttribute('aria-hidden', 'true');
    return node;
  }
  function announce(text) {
    live.textContent = text;
    api.toast?.(text);
  }

  const logo = block('brand', sprite('lotus'), block('wordmark',
    block('name', make('h1', '', '数织绘卷'), make('span', 'seal', '翡翠')),
    make('div', 'subtitle', 'JADE NONOGRAM')));
  const boardId = `nj-board-${++boardCount}`;
  const count = make('b');
  const collection = button('collection', '图鉴陈列', 'book', () => {
    expanded = !expanded;
    paintGallery();
  });
  collection.append(count);
  collection.setAttribute('aria-controls', `${boardId}-gallery`);
  const helpButton = button('help', '玩法', 'help', openHelp);
  helpButton.setAttribute('aria-label', '玩法说明');
  const daily = button('daily', '每日一题', 'calendar', () => select(createDailyNonogram(today())));
  const header = block('header', logo, collection, helpButton, daily);
  const cards = PUZZLE_GALLERY.map(puzzle => button('tile', puzzle.label, null, () => select(puzzle)));
  const gallery = block('gallery', ...cards);
  gallery.id = `${boardId}-gallery`;
  gallery.setAttribute('role', 'group');
  gallery.setAttribute('aria-label', '关卡图鉴');

  const board = block('board');
  board.id = boardId;
  board.tabIndex = 0;
  board.setAttribute('role', 'grid');
  board.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight Space X');
  const columns = block('columns');
  const rows = block('rows');
  const matrix = block('matrix', block('corner', make('i')), columns, rows, board);
  const play = block('play', block('paper', matrix));

  const level = make('div', 'level');
  const title = make('h2');
  const size = make('span', 'size');
  const heading = block('heading', level, block('title', title, size));
  const time = make('strong', 'time', '00:00');
  const filled = make('strong', 'filled');
  const total = make('span', 'total');
  const bar = make('div', 'bar');
  const stats = block('stats',
    block('stat', block('caption', icon(doc, 'time'), make('span', '', '用时')), time),
    block('stat', block('caption', icon(doc, 'grid'), make('span', '', '已填')), block('amount', filled, total)),
    block('track', bar));
  const fill = button('mode', '填色', null, () => setMode(1));
  fill.prepend(make('i', 'ink'));
  const cross = button('mode', '标叉', 'cross', () => setMode(-1));
  const undo = button('undo', '撤回', 'undo', undoMove);
  const hint = button('hint', '提示', 'hint', reveal);
  const reset = button('reset', '重来', 'reset', () => {
    select(game.puzzle, true);
    announce('已清空棋盘，重新开始');
  });
  const auto = button('auto-cross', '自动标叉', null, () => {
    autoCross = !autoCross;
    auto.setAttribute('aria-checked', String(autoCross));
  });
  auto.title = '完成行列时自动标叉';
  auto.setAttribute('role', 'switch');
  auto.setAttribute('aria-label', auto.title);
  auto.setAttribute('aria-checked', 'false');
  const shareButton = button('share', '分享码', 'share', openShare);
  shareButton.setAttribute('aria-haspopup', 'dialog');
  const tools = block('tools', block('modes', fill, cross), block('actions', undo, hint, reset),
    block('options', auto, shareButton));
  const tips = block('tips',
    block('tip', icon(doc, 'mouse'), make('span', '', '左键绘制'), make('span', '', '右键标叉'), make('span', '', '拖动连涂')),
    block('touch', make('span', '', '轻点绘制 · 再点擦除 · 滑动连涂')),
    block('tip', icon(doc, 'keyboard'), make('span', '', '方向键移动'), make('span', '', '空格填色'), make('span', '', 'X 标叉')));
  const thumbnail = block('thumbnail');
  thumbnail.setAttribute('aria-hidden', 'true');
  const winTitle = make('strong');
  const review = make('span');
  const next = button('next', '下一关', 'next', () => {
    const i = PUZZLE_GALLERY.indexOf(game.puzzle);
    select(PUZZLE_GALLERY[(i + 1) % PUZZLE_GALLERY.length]);
  });
  next.setAttribute('aria-label', '下一关');
  const completion = block('completion', thumbnail, block('result', winTitle, review), next);
  const side = block('side', heading, stats, tools, block('foot', tips, completion));
  const panel = block('panel', play, side);
  const live = make('div', 'live');
  live.setAttribute('role', 'status');

  const help = make('dialog', 'dialog');
  help.setAttribute('aria-label', '数织玩法');
  const example = block('example', make('strong', '', '2  1'),
    ...[1, 1, 0, 1, 0].map(value => make('i', value ? 'sample' : 'empty', value ? '' : '×')));
  help.append(make('div', 'edition', '工作台 · 里程碑 #60'), make('h2', '', '数织怎么玩？'),
    make('p', '', '根据左侧和上方的数字，推理每行、每列需要填色的格子，绘出隐藏的图案。'),
    example, make('p', '', '例如 2 1 表示依次填连续的两格和一格，两段之间至少留一格。0 表示整行或整列留空。'),
    make('p', '', '标叉用来记下确定留空的位置。重复绘制可擦除，按住拖动可连涂。每行每列都打勾，即可完成画谜。'),
    button('close', '知道了', null, () => help.close()));
  const share = make('dialog', 'dialog');
  share.classList.add('nj-share-panel');
  share.setAttribute('aria-label', '分享画谜');
  const code = make('input', 'code');
  code.readOnly = true;
  code.setAttribute('aria-label', '当前分享码');
  on(code, 'click', () => code.select());
  const incoming = make('input', 'incoming');
  incoming.placeholder = '粘贴 N5: 或 N10: 分享码';
  incoming.spellcheck = false;
  incoming.autocomplete = 'off';
  incoming.setAttribute('aria-label', '导入分享码');
  on(incoming, 'keydown', event => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) importCode();
  });
  const feedback = make('div', 'feedback');
  feedback.setAttribute('role', 'status');
  const dismiss = button('dismiss', '关闭', 'cross', () => share.close());
  dismiss.setAttribute('aria-label', '关闭分享面板');
  share.append(block('share-heading', make('h2', '', '分享画谜'), dismiss),
    make('div', 'field-title', '当前画谜 · 仅分享图案，不含进度'),
    block('field', code, button('copy', '复制', null, copyCode)),
    make('div', 'field-title', '导入分享码'),
    block('field', incoming, button('import', '导入', null, importCode)), feedback);
  const app = block('app', block('content', header, gallery, panel), live, help, share);
  app.setAttribute('lang', 'zh-CN');
  root.appendChild(app);

  function paintPixels(node, puzzle, grid) {
    node.style.setProperty('--n', puzzle.size);
    node.style.setProperty('--accent', puzzle.accent);
    node.replaceChildren(...grid.flat().map(v => make('i', v === 1 ? 'pixel' : '')));
  }

  function paintGallery() {
    count.textContent = `${progress.unlocked.length} / ${cards.length}`;
    collection.setAttribute('aria-label', `图鉴陈列，已点亮 ${count.textContent}`);
    collection.setAttribute('aria-expanded', String(expanded));
    gallery.classList.toggle('nj-expanded', expanded);
    cards.forEach((card, i) => {
      const puzzle = PUZZLE_GALLERY[i];
      const { id, title, size } = puzzle;
      const lit = progress.unlocked.includes(id);
      const best = progress.bestTimes[id];
      const badge = make('i', 'badge');
      badge.append(icon(doc, 'check'));
      if (expanded) {
        const art = block(lit ? 'thumbnail' : 'silhouette');
        art.setAttribute('aria-hidden', 'true');
        if (lit) paintPixels(art, puzzle, puzzle.solution);
        else art.style.maskImage = tiles[id];
        const caption = !lit ? '待点亮' : best == null ? '已点亮' : `最佳 ${formatTime(best)}`;
        card.replaceChildren(art, make('span', '', title), make('small', 'best', caption), badge);
      } else {
        card.replaceChildren(sprite(id), make('span', '', puzzle.label), badge);
      }
      card.classList.toggle('nj-lit', lit);
      card.setAttribute('aria-pressed', String(id === game.puzzle.id));
      card.title = `${title} · ${size}×${size}${lit ? ' · 已点亮' : ''}${best == null ? '' : ` · 最佳 ${formatTime(best)}`}`;
      card.setAttribute('aria-label', card.title);
    });
    daily.setAttribute('aria-pressed', String(game.puzzle.id.startsWith('daily-')));
  }

  function openShare() {
    code.value = encodeNonogramCode(game.puzzle.solution);
    feedback.textContent = '';
    share.showModal();
    syncClock();
  }
  async function copyCode() {
    const value = code.value;
    let copied = false;
    try {
      await win.navigator.clipboard.writeText(value);
      copied = true;
    } catch { /* Keep the full code selectable without clipboard permission. */ }
    if (disposed || !share.open || code.value !== value) return;
    if (!copied) {
      code.focus();
      code.select();
    }
    feedback.textContent = copied ? '分享码已复制' : '剪贴板不可用，已选中分享码，请手动复制';
    announce(feedback.textContent);
  }
  function importCode() {
    let solution;
    try {
      solution = decodeNonogramCode(incoming.value);
    } catch (error) {
      feedback.textContent = error.message;
      incoming.focus();
      incoming.select();
      announce(error.message);
      return;
    }
    const branching = !canSolveByLineLogic(computePuzzleClues(solution));
    const label = branching ? '含猜测分支' : '纯逻辑可解';
    const id = encodeNonogramCode(solution);
    share.close();
    select({ id, title: '分享画谜', label, size: solution.length, accent: '#29917a', solution, shared: true, branching });
    announce(`画谜已导入 · ${label}`);
  }

  function save() {
    if (!loaded) return;
    const json = serializeNonogramProgress(progress);
    const write = () => storage.write(json);
    // Keep asynchronous writes in completion order, even when the host is slow.
    pendingWrite = pendingWrite ? pendingWrite.then(write) : write();
    if (!pendingWrite?.then) pendingWrite = null;
  }
  function restore(value) {
    const data = deserializeNonogramProgress(value);
    const recent = Object.entries(progress.bestTimes);
    for (const [id, time] of recent) record(data, id, time, progress.mistakes[id]);
    loaded = true;
    progress = data;
    if (recent.length) save();
    if (!disposed) paintGallery();
  }

  function seconds() {
    return Math.floor((game.elapsed + (started == null ? 0 : Math.max(0, Date.now() - started))) / 1000);
  }
  function tick() {
    const value = formatTime(seconds());
    if (time.textContent !== value) time.textContent = value;
  }
  function pause() {
    if (started == null) return;
    game.elapsed += Math.max(0, Date.now() - started);
    started = null;
    timers.clearInterval(interval);
    tick();
  }
  function syncClock() {
    if (disposed || game.won || doc.hidden || doc.visibilityState === 'hidden' || blurred || departed || help.open || share.open) {
      stroke = null;
      pause();
    } else if (started == null) {
      started = Date.now();
      tick();
      interval = timers.setInterval(tick, 250);
    }
  }
  function openHelp() {
    help.showModal();
    syncClock();
  }
  on(help, 'close', syncClock);
  on(share, 'close', syncClock);
  on(doc, 'visibilitychange', syncClock);
  on(win, 'blur', () => { blurred = true; syncClock(); });
  on(win, 'focus', () => { blurred = false; syncClock(); });
  on(win, 'pagehide', () => { departed = true; syncClock(); });
  on(win, 'pageshow', () => { departed = false; syncClock(); });

  function setMode(value) {
    mode = value;
    fill.setAttribute('aria-pressed', String(mode === 1));
    cross.setAttribute('aria-pressed', String(mode === -1));
  }
  function moveCursor(index) {
    cells[cursor]?.classList.remove('nj-cursor');
    cursor = index;
    cells[index].classList.add('nj-cursor');
    board.setAttribute('aria-activedescendant', cells[index].id);
  }
  function cluesFor(parent, clues) {
    const nodes = clues.map(runs => block('clue', ...runs.map(n => make('span', '', n))));
    parent.replaceChildren(...nodes);
    return nodes;
  }
  function select(puzzle, restart = false) {
    if (!restart && game?.puzzle.id === puzzle.id) return;
    pause();
    stroke = null;
    if (restart || !games.has(puzzle.id)) games.set(puzzle.id, newGame(puzzle));
    game = games.get(puzzle.id);
    const n = puzzle.size;
    const number = PUZZLE_GALLERY.indexOf(puzzle) + 1;
    level.textContent = number ? `第 ${two(number)} 关` : puzzle.label;
    title.textContent = puzzle.title;
    size.textContent = `${n} × ${n}`;
    total.textContent = `/ ${game.clues.totalFilled}`;
    board.setAttribute('aria-label', `${puzzle.title} ${n} 行 ${n} 列数织棋盘`);
    matrix.style.setProperty('--n', n);
    matrix.classList.toggle('nj-large', n === 10);
    rowHints = cluesFor(rows, game.clues.rowClues);
    colHints = cluesFor(columns, game.clues.colClues);
    cells = [];
    const lines = game.grid.map((row, r) => {
      const line = block('row');
      line.setAttribute('role', 'row');
      row.forEach((_, c) => {
        const cell = block('cell');
        cell.id = `${boardId}-${r * n + c}`;
        cell.setAttribute('role', 'gridcell');
        cell.dataset.row = r;
        cell.dataset.col = c;
        line.append(cell);
        cells.push(cell);
      });
      return line;
    });
    board.replaceChildren(...lines);
    moveCursor(0);
    paintGallery();
    refresh();
    tick();
    syncClock();
  }

  function showResult() {
    const { puzzle, grid } = game;
    paintPixels(thumbnail, puzzle, grid);
    winTitle.textContent = `${puzzle.title} · 完成`;
    const detail = puzzle.branching ? puzzle.label : `失误 ${game.mistakes}`;
    review.textContent = `用时 ${formatTime(seconds())} · ${detail}`;
  }
  function refresh() {
    const { puzzle, grid, clues } = game;
    let ink = 0;
    grid.forEach((row, r) => {
      rowHints[r].classList.toggle('nj-done', isLineSatisfied(row, clues.rowClues[r]));
      colHints[r].classList.toggle('nj-done', isLineSatisfied(grid.map(line => line[r]), clues.colClues[r]));
      row.forEach((value, c) => {
        if (value === 1) ink++;
        const node = cells[r * puzzle.size + c];
        const state = value === 1 ? 'filled' : value === -1 ? 'cross' : 'blank';
        if (node.dataset.state === state) return;
        node.dataset.state = state;
        const status = value === 1 ? '已填' : value === -1 ? '标叉' : '空白';
        node.setAttribute('aria-label', `第${r + 1}行 提示${clues.rowClues[r].join(' ')}，第${c + 1}列 提示${clues.colClues[c].join(' ')}，${status}`);
      });
    });
    filled.textContent = ink;
    bar.style.transform = `scaleX(${Math.min(1, ink / clues.totalFilled)})`;
    const wonNow = !game.won && checkPuzzleComplete(grid, clues);
    if (wonNow) {
      game.won = true;
      syncClock();
      if (!puzzle.shared) {
        record(progress, puzzle.id, seconds(), game.mistakes);
        save();
        paintGallery();
      }
    }
    undo.disabled = game.won || !game.history.length;
    hint.disabled = game.won;
    board.setAttribute('aria-readonly', String(game.won));
    tips.hidden = game.won;
    completion.hidden = !game.won;
    if (game.won) showResult();
    if (wonNow) announce(`${puzzle.title} 已完成，用时 ${formatTime(seconds())}`);
  }

  function change(batch, index, value) {
    const { size, solution } = game.puzzle;
    const r = Math.floor(index / size), c = index % size;
    const old = game.grid[r][c];
    if (value === old) return;
    batch.push({ r, c, old });
    game.grid[r][c] = value;
    if (!game.puzzle.branching && value && (value === 1) !== (solution[r][c] === 1)) game.mistakes++;
  }
  function markCompleted(batch) {
    const { grid, clues } = game;
    const touchedRows = new Set(), touchedCols = new Set();
    for (const { r, c, old } of batch) {
      if ((old === 1) === (grid[r][c] === 1)) continue;
      touchedRows.add(r);
      touchedCols.add(c);
    }
    function mark(r, c) {
      if (grid[r][c] !== 0) return;
      batch.push({ r, c, old: 0 });
      grid[r][c] = -1;
    }
    for (const r of touchedRows) {
      if (isLineSatisfied(grid[r], clues.rowClues[r])) grid[r].forEach((_, c) => mark(r, c));
    }
    for (const c of touchedCols) {
      if (isLineSatisfied(grid.map(row => row[c]), clues.colClues[c])) grid.forEach((_, r) => mark(r, c));
    }
  }
  function finishDraw(batch) {
    if (stroke) stroke.drawn = batch.length;
    if (autoCross) markCompleted(batch);
    refresh();
  }
  function restoreBatch(batch) {
    for (let i = batch.length - 1; i >= 0; i--) {
      const { r, c, old } = batch[i];
      game.grid[r][c] = old;
    }
  }
  function begin(index, value, pointerId) {
    if (game.won) return;
    const n = game.puzzle.size;
    const current = game.grid[Math.floor(index / n)][index % n];
    const batch = [];
    game.history.push(batch);
    const target = value === current ? 0 : value;
    stroke = pointerId == null ? null : { pointerId, target, batch, last: index };
    moveCursor(index);
    change(batch, index, target);
    finishDraw(batch);
  }
  function extend(index) {
    const { last, target, batch } = stroke;
    if (index === last) return;
    // A line may only be satisfied temporarily while dragging. Recompute
    // this stroke's pencil marks from the full path, preserving older marks.
    if (batch.length > stroke.drawn) restoreBatch(batch.splice(stroke.drawn));
    const n = game.puzzle.size;
    const y = Math.floor(last / n), x = last % n;
    const dy = Math.floor(index / n) - y, dx = index % n - x;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    // Fast pointer movement may skip squares between two samples.
    for (let i = 1; i <= steps; i++) {
      const row = Math.round(y + dy * i / steps);
      const col = Math.round(x + dx * i / steps);
      change(batch, row * n + col, target);
    }
    stroke.last = index;
    moveCursor(index);
    finishDraw(batch);
  }
  function undoMove() {
    if (game.won || !game.history.length) return;
    stroke = null;
    restoreBatch(game.history.pop());
    refresh();
  }
  function reveal() {
    if (game.won) return;
    stroke = null;
    const solution = game.puzzle.solution.flat();
    const grid = game.grid.flat();
    let index = solution.findIndex((v, i) => v && grid[i] !== 1);
    // If all the required squares are inked, only extra ink can prevent a win.
    if (index < 0) index = solution.findIndex((v, i) => !v && grid[i] === 1);
    if (index < 0) return;
    begin(index, solution[index] ? 1 : -1);
    if (!game.won) announce(`已揭示第 ${Math.floor(index / game.puzzle.size) + 1} 行，第 ${index % game.puzzle.size + 1} 列`);
  }

  let handledButton;
  function point(event) {
    const captured = event.target === board || event.pointerType === 'touch';
    const cell = captured && doc.elementFromPoint
      ? doc.elementFromPoint(event.clientX, event.clientY) : event.target;
    if (cell?.dataset?.row == null || !board.contains(cell)) return -1;
    return Number(cell.dataset.row) * game.puzzle.size + Number(cell.dataset.col);
  }
  on(board, 'pointerdown', event => {
    if (event.isPrimary === false || ![0, 2].includes(event.button)) return;
    const index = point(event);
    if (index < 0) return;
    event.preventDefault();
    handledButton = event.button;
    board.focus({ preventScroll: true });
    if (event.isTrusted) board.setPointerCapture?.(event.pointerId);
    begin(index, event.button === 2 ? -1 : mode, event.pointerId);
  });
  function drag(event) {
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    const index = point(event);
    if (index >= 0) extend(index);
  }
  on(board, 'pointerover', drag);
  on(board, 'pointermove', drag);
  function end(event) {
    if (stroke?.pointerId === event.pointerId) stroke = null;
  }
  on(doc, 'pointerup', end);
  on(doc, 'pointercancel', end);
  on(board, 'lostpointercapture', end);
  on(board, 'click', event => {
    const index = point(event);
    if (index >= 0 && !(handledButton === 0 && event.detail)) {
      board.focus({ preventScroll: true });
      begin(index, mode);
    }
    handledButton = null;
  });
  on(board, 'contextmenu', event => {
    event.preventDefault();
    const index = point(event);
    if (index >= 0 && handledButton !== 2) {
      board.focus({ preventScroll: true });
      begin(index, -1);
    }
    handledButton = null;
  });
  on(board, 'keydown', event => {
    if (doc.activeElement !== board || event.isComposing || event.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey || stroke) return;
    const n = game.puzzle.size;
    let r = Math.floor(cursor / n), c = cursor % n;
    switch (event.key) {
      case 'ArrowUp': r = Math.max(0, r - 1); break;
      case 'ArrowDown': r = Math.min(n - 1, r + 1); break;
      case 'ArrowLeft': c = Math.max(0, c - 1); break;
      case 'ArrowRight': c = Math.min(n - 1, c + 1); break;
      case ' ': case 'Space': case 'x': case 'X':
        if (!event.repeat) begin(cursor, event.key.toLowerCase() === 'x' ? -1 : 1);
        break;
      default: return;
    }
    event.preventDefault();
    moveCursor(r * n + c);
  });

  setMode(1);
  select(PUZZLE_GALLERY[0]);
  const saved = storage.read();
  if (saved?.then) saved.then(restore);
  else restore(saved);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      pause();
      stroke = null;
      for (const remove of cleanup) remove();
      if (help.open) help.close();
      if (share.open) share.close();
      games.clear();
      app.remove();
      release();
    },
  };
}
