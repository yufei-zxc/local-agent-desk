import {
  BOARD_SIZE, createReversiGame, deserializeReversiStats, exportReversiTranscript, formatSquare,
  getLegalMoves, getReversiPosition, importReversiTranscript,
  pickReversiAiMove, placeDisc, serializeReversiStats, undoMove,
} from './reversi-core.mjs';
import { injectReversiStyles } from './reversi-styles.mjs';

const STORAGE_KEY = 'mini-reversi-jade:stats:v1';
const memory = new Map();
const LEVELS = { easy: '初学', normal: '进取', hard: '沉思' };
const COLORS = ['', '黑墨子', '白玉子'];
const ICONS = {
  history: 'M3 4v6h6M3.4 10a9 9 0 1 1 1.3 7M12 7v5l3 2',
  scroll: 'M6 3h13a2 2 0 0 1 2 2v3h-4M6 3a2 2 0 0 0-2 2v13a3 3 0 0 0 3 3h13M19 3a2 2 0 0 0-2 2v13a3 3 0 0 0 3 3v-4H9v1a3 3 0 0 1-3 3M8 8h5m-5 4h5',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  load: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  start: 'M6 5v14M18 5l-8 7 8 7',
  prev: 'm15 5-8 7 8 7',
  next: 'm9 5 8 7-8 7',
  end: 'M18 5v14M6 5l8 7-8 7',
  trophy: 'M6 4h12v5a6 6 0 0 1-12 0z M6 6H3v2a5 5 0 0 0 4 5m11-7h3v2a5 5 0 0 1-4 5m-5 2v5m-4 0h8',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  moon: 'M20.8 14.3A9.1 9.1 0 0 1 9.7 3.2a9.1 9.1 0 1 0 11.1 11.1Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  robot: 'M12 3v4m-1-4h2M7 7h10q3 0 3 3v7q0 3-3 3H7q-3 0-3-3v-7q0-3 3-3ZM2 12v3m20-3v3M9 12v2m6-2v2m-5 3h4',
  people: 'M14 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM3 20v-1c0-7 15-7 15 0v1M17 5a3.5 3.5 0 0 1 0 6.5m2 3q3 1 3 5',
  level: 'M5 19v-4m6.5 4v-9M18 19V5',
  down: 'm6 9 6 6 6-6',
  undo: 'M9 5 3 11l6 6M3 11h11q7 0 7 8',
  hint: 'M9 17c0-3-4-4-4-9a7 7 0 0 1 14 0c0 5-4 6-4 9zM9 21h6m-3-4v-6L9.5 8.5M12 11l2.5-2.5',
  restart: 'M3 5v6h6M3.3 11A8.8 8.8 0 1 1 5 18',
  close: 'M6 6l12 12M6 18 18 6',
};

function finalSummary({ board, scores }) {
  const end = BOARD_SIZE - 1;
  const corners = [board[0][0], board[0][end], board[end][0], board[end][end]];
  const count = color => corners.filter(side => side === color).length;
  const diff = scores.black - scores.white;
  const result = diff === 0 ? '势均力敌' : `${diff > 0 ? '黑' : '白'}净胜 ${Math.abs(diff)} 子`;
  return `黑占角 ${count(1)} · 白占角 ${count(2)} · ${result}`;
}

// Both Web Storage and asynchronous workbench stores are supported. Accessing
// the localStorage property itself can throw inside a sandboxed frame.
function statsStore(api, win) {
  const stores = [() => api.storage, () => win.localStorage, () => memory];
  async function access(value) {
    for (const getStore of stores) {
      try {
        const store = getStore();
        if (!store) continue;
        if (value === undefined) {
          const raw = await (store.getItem ?? store.get).call(store, STORAGE_KEY);
          if (raw != null) return raw;
        } else {
          await (store.setItem ?? store.set).call(store, STORAGE_KEY, value);
          return;
        }
      } catch { /* Try the next storage tier. */ }
    }
  }
  return access;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const releaseStyles = injectReversiStyles(doc);
  const store = statsStore(api, win);
  let state = createReversiGame();
  // Only state participates in play, AI scheduling and statistics. review is
  // the entire read-only game being browsed, view is the displayed position.
  let review = null, view = state;
  let disposed = false, timer = null, hints = true, suggestion = null;
  let legal = new Map(), cursor = 0, preview = null;
  const off = [];
  const indexOf = ({ row, col }) => row * BOARD_SIZE + col;
  const isComputer = () => !review && state.mode === 'ai' && state.turn && state.turn !== state.humanColor;
  const activeElement = () => root.getRootNode?.().activeElement ?? doc.activeElement;

  function listen(el, event, fn) {
    el.addEventListener(event, fn);
    off.push(() => el.removeEventListener(event, fn));
  }

  function toast(message) {
    try { api.toast?.(message); } catch { /* The in-game status is also visible. */ }
  }

  function element(tag, className, text) {
    const node = doc.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `rj-icon rj-${name}`);
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  function button(name, text, action) {
    const el = element('button', 'rj-button');
    el.type = 'button';
    if (name) el.append(icon(name));
    if (text) el.append(element('span', 'rj-label', text));
    listen(el, 'click', action);
    return el;
  }

  function select(label, entries, change) {
    const field = element('label', 'rj-field');
    const input = element('select', 'rj-select');
    input.setAttribute('aria-label', label);
    for (const [value, text] of Object.entries(entries)) {
      const item = element('option', '', text);
      item.value = value;
      input.append(item);
    }
    field.append(input, icon('down'));
    listen(input, 'change', () => change(input.value));
    return { field, input };
  }

  const app = element('section', 'rj');
  app.setAttribute('aria-label', '翡翠黑白棋');
  const header = element('header', 'rj-header');
  const brand = element('div', 'rj-brand');
  const seal = element('span', 'rj-seal', '弈');
  seal.setAttribute('aria-hidden', 'true');
  brand.append(element('span', 'rj-logo'), element('h1', 'rj-title', '翡翠黑白棋'), seal);
  const nav = element('div', 'rj-nav');
  const browse = button('history', '复盘浏览', () => review ? returnToPlay() : startReview(state));
  const transcript = button('scroll', '棋谱', () => toggleSheet(sheet.hidden));
  browse.setAttribute('aria-label', '复盘浏览');
  transcript.setAttribute('aria-label', '复制 / 导入棋谱');
  transcript.setAttribute('aria-expanded', 'false');
  const records = button('trophy', '战绩', () => showPanel('stats'));
  const rules = button('book', '规则', () => showPanel('rules'));
  records.setAttribute('aria-label', '战绩');
  rules.setAttribute('aria-label', '规则');
  const theme = button(null, null, () => setDark(app.dataset.theme !== 'dark'));
  function setDark(dark) {
    app.dataset.theme = dark ? 'dark' : 'light';
    theme.replaceChildren(icon(dark ? 'sun' : 'moon'));
    theme.title = dark ? '切换浅色主题' : '切换深色主题';
    theme.setAttribute('aria-label', theme.title);
  }
  const hostTheme = root.closest?.('[data-theme], .dark, .light');
  setDark(hostTheme ? (hostTheme.dataset.theme === 'dark' || hostTheme.classList.contains('dark'))
    : win?.matchMedia?.('(prefers-color-scheme: dark)').matches);
  nav.append(browse, transcript, records, rules, element('span', 'rj-divider'), theme);
  header.append(brand, nav);

  const sheet = element('section', 'rj-sheet');
  sheet.hidden = true;
  const sheetTitle = element('h2', 'rj-heading', '复制 / 导入棋谱');
  const closeSheet = button('close', null, () => toggleSheet(false));
  closeSheet.setAttribute('aria-label', '收起棋谱');
  const editor = element('textarea', 'rj-transcript');
  editor.setAttribute('aria-label', '棋谱坐标');
  editor.rows = 4;
  editor.spellcheck = false;
  editor.placeholder = '粘贴坐标，如 F5 D6 C3';
  const feedback = element('div', 'rj-feedback');
  feedback.setAttribute('role', 'status');
  const sheetActions = element('div', 'rj-sheet-actions');
  const copy = button('copy', '复制棋谱', copyGame);
  const load = button('load', '导入棋谱', importGame);
  sheetActions.append(copy, load);
  sheet.append(sheetTitle, closeSheet, editor, feedback, sheetActions);
  header.append(sheet);
  listen(sheet, 'keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) {
      toggleSheet(false);
      transcript.focus();
    }
  });
  listen(app, 'click', event => {
    if (!sheet.hidden && !sheet.contains(event.target) && !transcript.contains(event.target)) toggleSheet(false);
  });

  const main = element('div', 'rj-main');
  const settings = element('div', 'rj-settings');
  const modes = element('div', 'rj-modes');
  const ai = button('robot', '人机对弈', () => changeMode('ai'));
  const local = button('people', '双人同屏', () => changeMode('local'));
  modes.append(ai, local);
  const color = select('执子选择', { 1: '执黑先手', 2: '执白后手' }, value => restart({ humanColor: Number(value) }));
  const colorStone = element('span', 'rj-stone');
  color.field.append(colorStone);
  const level = select('AI 难度', LEVELS, difficulty => restart({ difficulty }));
  level.field.append(icon('level'));
  settings.append(modes, color.field, level.field);

  function scoreCard(side) {
    const card = element('div', 'rj-card');
    const stone = element('span', `rj-stone rj-c${side}`);
    const name = element('div', 'rj-name', COLORS[side]);
    const player = element('span', 'rj-player');
    name.append(player);
    const count = element('strong', 'rj-count');
    const badge = element('div', 'rj-badge');
    const ornament = element('span', 'rj-ornament');
    ornament.append(element('i', ''));
    card.append(stone, name, count, ornament, badge);
    return { card, count, badge, player, side };
  }
  const black = scoreCard(1), white = scoreCard(2);
  const arena = element('div', 'rj-arena');
  const frame = element('div', 'rj-frame');
  const grid = element('div', 'rj-board');
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', '黑白棋棋盘，方向键移动，空格或回车落子');
  grid.tabIndex = -1;
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const scale = element('div', `rj-scale rj-${side}`);
    scale.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < BOARD_SIZE; i++) {
      scale.append(element('span', '', side === 'top' || side === 'bottom' ? 'ABCDEFGH'[i] : i + 1));
    }
    frame.append(scale, element('i', `rj-corner rj-${side}`));
  }

  const cells = [];
  for (let row = 0; row < BOARD_SIZE; row++) {
    const line = element('div', 'rj-row');
    line.setAttribute('role', 'row');
    for (let col = 0; col < BOARD_SIZE; col++) {
      const i = cells.length;
      const cell = element('button', 'rj-cell');
      cell.type = 'button';
      cell.tabIndex = -1;
      cell.setAttribute('role', 'gridcell');
      cell.dataset.square = formatSquare(row, col);
      cell.dataset.row = row;
      cell.dataset.col = col;
      listen(cell, 'click', () => play(i));
      listen(cell, 'pointerenter', event => { if (event.pointerType !== 'touch') showPreview(i); });
      listen(cell, 'pointerleave', clearPreview);
      listen(cell, 'focus', () => { setCursor(i); showPreview(i); });
      listen(cell, 'blur', clearPreview);
      cells.push(cell);
      line.append(cell);
    }
    grid.append(line);
  }
  listen(grid, 'keydown', onKey);
  frame.append(grid);
  arena.append(black.card, frame, white.card);

  const actions = element('div', 'rj-actions');
  const undo = button('undo', '悔棋', () => {
    if (review) return;
    const previous = undoMove(state);
    if (previous === state) return;
    if (state.status === 'finished') adjustStats(state, -1);
    update(previous);
  });
  const hint = button('hint', 'AI 提示', () => {
    if (review) return;
    const move = pickReversiAiMove(state, 'hard');
    if (!move) return;
    suggestion = indexOf(move);
    redraw();
    toast(`推荐落点：${formatSquare(move.row, move.col)}，可翻转 ${move.flips.length} 子`);
  });
  const toggle = button(null, '落点提示', () => { hints = !hints; redraw(); });
  toggle.setAttribute('role', 'switch');
  toggle.append(element('span', 'rj-switch'));
  const reset = button('restart', '重开本局', () => restart());
  const liveSummary = element('div', 'rj-live-summary');
  const summary = element('span', 'rj-summary');
  actions.append(undo, hint, toggle, liveSummary, reset);

  const reviewHead = element('div', 'rj-review');
  const progress = element('span', 'rj-progress');
  const detail = element('span', 'rj-detail');
  const slider = element('input', 'rj-slider');
  slider.type = 'range';
  slider.min = '0';
  slider.step = '1';
  slider.setAttribute('aria-label', '复盘进度');
  listen(slider, 'input', () => seek(Number(slider.value)));
  reviewHead.append(detail, progress, slider);
  const steps = element('div', 'rj-actions rj-steps');
  const first = button('start', '开局', () => seek(0));
  const prev = button('prev', '上一手', () => seek(view.moves.length - 1));
  const next = button('next', '下一手', () => seek(view.moves.length + 1));
  const lastStep = button('end', '终局', () => seek(review.moves.length));
  const back = button('undo', '返回实战', returnToPlay);
  steps.append(first, prev, next, lastStep, back);
  const live = element('div', 'rj-live');
  live.setAttribute('role', 'status');
  const dialog = element('dialog', 'rj-dialog');
  listen(dialog, 'click', event => { if (event.target === dialog) dialog.close(); });
  main.append(settings, reviewHead, arena, actions, steps, live);
  app.append(header, main, dialog);
  root.append(app);

  let stats = deserializeReversiStats();
  // Queue results behind the initial read and serialize writes, even for slow hosts.
  let saved = store().then(raw => {
    stats = deserializeReversiStats(raw);
    if (!disposed && dialog.open && dialog.dataset.panel === 'stats') fillStats();
  });
  function adjustStats(result, delta) {
    saved = saved.then(() => {
      const solo = result.mode === 'ai';
      const record = solo ? stats.ai[result.difficulty] : stats.local;
      const key = !result.winner ? 'draws' : solo
        ? (result.winner === result.humanColor ? 'wins' : 'losses')
        : (result.winner === 1 ? 'blackWins' : 'whiteWins');
      record[key] = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, record[key] + delta));
      if (!disposed && dialog.open && dialog.dataset.panel === 'stats') fillStats();
      return store(serializeReversiStats(stats));
    });
  }

  const content = element('div', 'rj-content');
  const heading = element('h2', 'rj-heading');
  const close = button('close', null, () => dialog.close());
  close.setAttribute('aria-label', '关闭');
  const panel = element('div', 'rj-panel');
  const replay = button('restart', '再来一局', () => restart());
  panel.append(heading, close, content);
  dialog.append(panel);

  function fillStats() {
    const table = element('table', 'rj-table');
    function row(tag, values) {
      const tr = element('tr', '');
      for (const value of values) tr.append(element(tag, '', value));
      table.append(tr);
    }
    row('th', ['人机对弈', '胜', '负', '平']);
    for (const [id, name] of Object.entries(LEVELS)) {
      const { wins, losses, draws } = stats.ai[id];
      row('td', [name, wins, losses, draws]);
    }
    row('th', ['双人同屏', '黑胜', '白胜', '平']);
    row('td', ['累计', stats.local.blackWins, stats.local.whiteWins, stats.local.draws]);
    content.replaceChildren(table);
  }

  function showPanel(kind) {
    dialog.dataset.panel = kind;
    let title;
    if (kind === 'stats') {
      title = '对局战绩';
      fillStats();
    } else if (kind === 'rules') {
      title = '对弈规则';
      content.replaceChildren(...[
        '黑先白后。落子时，须沿横、竖或斜线与己方棋子夹住连续的对方棋子。所有被夹的棋子都会翻面。',
        '浅色圆点为合法落点，角标为预计翻转数，悬停可预览翻转。朱砂点标出上一手，金圈标出 AI 推荐落点。',
        '无处可下时自动停一手（Pass）。双方均无合法落点时终局，多子者胜，子数相同为和棋。',
        '聚焦棋盘后，用方向键移动，按空格或 Enter 落子。切换模式、执子或难度会开始新局。',
      ].map(text => element('p', '', text)));
    } else {
      title = state.winner ? `${COLORS[state.winner]}胜` : '和棋';
      content.replaceChildren(element('p', 'rj-final', `黑 ${state.scores.black}  :  ${state.scores.white} 白`),
        element('p', 'rj-result', finalSummary(state)), replay);
    }
    heading.textContent = title;
    dialog.setAttribute('aria-label', title);
    if (!dialog.open) dialog.showModal();
  }

  let sheetVersion = 0;
  function toggleSheet(open) {
    sheetVersion++;
    sheet.hidden = !open;
    transcript.setAttribute('aria-expanded', open);
    if (open) {
      editor.value = exportReversiTranscript(review ?? state);
      feedback.textContent = '导入后仅供复盘，原实战会保留。';
      editor.focus();
      editor.select();
    }
  }

  function sheetMessage(message) {
    feedback.textContent = message;
    toast(message);
  }

  async function copyGame() {
    const text = editor.value;
    if (!text.trim()) return sheetMessage('暂无可复制的着法。');
    const version = ++sheetVersion;
    try {
      await win.navigator.clipboard.writeText(text);
    } catch {
      if (disposed || version !== sheetVersion || editor.value !== text) return;
      editor.focus();
      editor.select();
      sheetMessage('剪贴板不可用，已全选棋谱，请手动复制。');
      return;
    }
    if (!disposed && version === sheetVersion) sheetMessage('棋谱已复制。');
  }

  function importGame() {
    if (!editor.value.trim()) return sheetMessage('请先输入棋谱坐标。');
    let game;
    try {
      game = importReversiTranscript(editor.value, { mode: 'local' });
    } catch (error) {
      sheetMessage(`导入失败：${error.message}`);
      return;
    }
    startReview(game);
    toast(`已导入 ${game.moves.length} 手，进入复盘浏览。`);
  }

  function startReview(game) {
    toggleSheet(false);
    cancelComputer();
    review = game;
    seek(game.moves.length);
    slider.focus();
  }

  function seek(ply) {
    if (!review || !Number.isInteger(ply) || ply < 0 || ply > review.moves.length) return;
    showPosition(getReversiPosition(review, ply));
  }

  function returnToPlay() {
    if (!review) return;
    review = null;
    showPosition(state);
    scheduleComputer();
    browse.focus();
  }

  function updateReview() {
    const browsing = !!review;
    browse.setAttribute('aria-pressed', browsing);
    settings.hidden = actions.hidden = browsing;
    reviewHead.hidden = steps.hidden = !browsing;
    // Reuse the existing action/annotation slots so the slider and board
    // do not jump when the last move is reached.
    const finished = view.status === 'finished';
    hint.hidden = toggle.hidden = detail.hidden = finished;
    liveSummary.hidden = summary.hidden = !finished;
    (browsing ? reviewHead : liveSummary).append(summary);
    summary.textContent = finished ? finalSummary(view) : '';
    if (!review) return;
    const count = view.moves.length, total = review.moves.length;
    const move = view.moves.at(-1);
    detail.textContent = move
      ? `${COLORS[move.color]} · ${formatSquare(move.row, move.col)} · 翻转 ${move.flips.length} 子`
      : '开局 · 黑先白后';
    progress.textContent = `${count} / ${total} 手`;
    slider.max = String(total);
    slider.value = String(count);
    slider.setAttribute('aria-valuetext', `${progress.textContent}，${detail.textContent}`);
    slider.disabled = total === 0;
    first.disabled = prev.disabled = count === 0;
    next.disabled = lastStep.disabled = count === total;
  }

  function setCursor(i) {
    cells[cursor].tabIndex = -1;
    cursor = i;
    cells[i].tabIndex = 0;
  }

  function onKey(event) {
    if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!grid.contains(activeElement())) return;
    const row = Math.floor(cursor / BOARD_SIZE), col = cursor % BOARD_SIZE;
    const directions = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    if (Object.hasOwn(directions, event.key)) {
      event.preventDefault();
      const [dr, dc] = directions[event.key];
      if (!formatSquare(row + dr, col + dc)) return;
      cells[cursor + dr * BOARD_SIZE + dc].focus({ preventScroll: true });
    } else if (event.key === 'Enter' || event.key === ' ' || event.key === 'Space') {
      event.preventDefault();
      if (!event.repeat) play(cursor);
    }
  }

  function clearPreview() {
    if (!preview) return;
    cells[indexOf(preview)].classList.remove('rj-ghost');
    for (const flip of preview.flips) cells[indexOf(flip)].classList.remove('rj-capture');
    preview = null;
  }

  function showPreview(i) {
    clearPreview();
    if (isComputer() || !legal.has(i)) return;
    preview = legal.get(i);
    cells[i].classList.add('rj-ghost');
    for (const flip of preview.flips) cells[indexOf(flip)].classList.add('rj-capture');
  }

  function updateScore({ card, player, count, badge, side }) {
    const active = view.turn === side;
    card.classList.toggle('rj-active', active);
    card.classList.toggle('rj-pass', view.passNotice === side);
    player.textContent = view.mode === 'local' ? `玩家${side === 1 ? '一' : '二'}` : side === view.humanColor ? '我方' : '电脑';
    count.textContent = String(side === 1 ? view.scores.black : view.scores.white).padStart(2, '0');
    if (view.status === 'finished') badge.textContent = !view.winner ? '和棋' : view.winner === side ? '胜方' : '负方';
    else if (view.passNotice === side) badge.textContent = '停一手 Pass';
    else if (active) badge.textContent = isComputer() ? '思考中…' : '当前回合';
    else badge.textContent = '等待落子';
  }

  function redraw() {
    clearPreview();
    updateReview();
    const solo = state.mode === 'ai';
    ai.setAttribute('aria-pressed', solo);
    local.setAttribute('aria-pressed', !solo);
    color.input.value = String(state.humanColor);
    colorStone.className = `rj-stone rj-c${state.humanColor}`;
    level.input.value = state.difficulty;
    color.field.hidden = level.field.hidden = !solo;
    toggle.setAttribute('aria-checked', hints);
    undo.disabled = !!review || !state.moves.some(move => !solo || move.color === state.humanColor);
    hint.disabled = !!review || !state.turn || !!isComputer();
    updateScore(black);
    updateScore(white);
    live.textContent = `${black.count.textContent} 比 ${white.count.textContent}，` +
      (view.passNotice ? `${COLORS[view.passNotice]}停一手，` : '') +
      (view.turn ? `轮到${COLORS[view.turn]}` : summary.textContent);
    const last = view.moves.at(-1);
    const changed = new Set(last?.flips.map(indexOf));
    grid.dataset.turn = view.turn ?? 0;
    grid.setAttribute('aria-readonly', !!review);
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const disc = view.board[Math.floor(i / BOARD_SIZE)][i % BOARD_SIZE];
      const justPlayed = !!last && indexOf(last) === i;
      const playable = legal.has(i) && !isComputer();
      cell.classList.toggle('rj-legal', playable && hints);
      cell.classList.toggle('rj-mark', justPlayed);
      cell.classList.toggle('rj-flipped', changed.has(i));
      const suggested = !review && suggestion === i;
      cell.classList.toggle('rj-suggest', suggested);
      cell.setAttribute('aria-disabled', !!review || !playable);
      const label = COLORS[disc] || (playable ? `可翻转 ${legal.get(i).flips.length} 子` : '空');
      cell.setAttribute('aria-label', `${cell.dataset.square} ${label}${justPlayed ? ' 最后落子' : ''}${suggested ? ' AI 推荐' : ''}`);
      const flips = playable && hints ? String(legal.get(i).flips.length) : '';
      if (cell.dataset.disc !== String(disc) || cell.dataset.flips !== flips) {
        cell.dataset.disc = String(disc);
        cell.dataset.flips = flips;
        cell.replaceChildren();
        if (disc) cell.append(element('span', `rj-stone rj-c${disc}`));
        if (flips) cell.append(element('span', 'rj-flip-count', flips));
      }
    }
    if (!review && suggestion !== null) live.textContent = `AI 推荐 ${cells[suggestion].dataset.square}`;
  }

  function play(i) {
    if (disposed || review || isComputer() || !legal.has(i)) return;
    const { row, col } = legal.get(i);
    update(placeDisc(state, row, col));
  }

  function cancelComputer() {
    clearTimeout(timer);
    timer = null;
  }

  function scheduleComputer() {
    if (!isComputer()) return;
    const pending = setTimeout(() => {
      if (disposed || review || timer !== pending) return;
      const move = pickReversiAiMove(state);
      if (move) update(placeDisc(state, move.row, move.col));
    }, 160);
    timer = pending;
  }

  function showPosition(position) {
    view = position;
    legal = new Map(getLegalMoves(view.board, view.turn).map(move => [indexOf(move), move]));
    if (!grid.contains(activeElement())) setCursor(legal.keys().next().value ?? 0);
    redraw();
  }

  function update(position) {
    cancelComputer();
    if (!sheet.hidden && editor.value === exportReversiTranscript(state)) {
      editor.value = exportReversiTranscript(position);
    }
    state = position;
    suggestion = null;
    showPosition(state);
    if (state.status === 'finished') {
      adjustStats(state, 1);
      showPanel('result');
    } else scheduleComputer();
    if (state.passNotice) toast(`${COLORS[state.passNotice]}无合法落点，停一手（Pass）`);
  }

  function restart(options = {}) {
    if (review) return;
    if (dialog.open) dialog.close();
    update(createReversiGame({ ...state, ...options }));
  }

  function changeMode(mode) {
    if (state.mode !== mode) restart({ mode });
  }

  update(state);
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelComputer();
      for (const remove of off) remove();
      if (dialog.open) dialog.close();
      app.remove();
      releaseStyles();
    },
  };
}
