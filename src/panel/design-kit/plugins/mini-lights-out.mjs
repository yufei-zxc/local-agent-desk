import {
  SIZES, PRESET_LEVELS, toggleCross, solveLightsOut, generateSolvablePuzzle,
  serializeLightsStats, deserializeLightsStats, encodePuzzleCode, decodePuzzleCode, createDailyPuzzle,
} from './lights-core.mjs';
import { injectLightsStyles } from './lights-styles.mjs';

const STORAGE_KEY = 'mini-lights-out.stats.v1';
const memory = new WeakMap();
const scrambleSteps = { 3: [2, 4, 7], 5: [3, 6, 11], 7: [5, 11, 19] };
const starNames = ['', '一星', '二星', '三星'];

function localDateKey() {
  const date = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function twoStarLimit(par) {
  return par + Math.max(2, Math.ceil(par / 4));
}

function starsFor(steps, par) {
  if (steps <= par) return 3;
  return steps <= twoStarLimit(par) ? 2 : 1;
}

function mergeRecord(target, other) {
  target.wins = Math.min(Number.MAX_SAFE_INTEGER, target.wins + other.wins);
  target.bestStars = Math.max(target.bestStars, other.bestStars);
  if (other.bestMoves !== null && (target.bestMoves === null || other.bestMoves < target.bestMoves)) {
    target.bestMoves = other.bestMoves;
  }
}

// Hosts can provide synchronous Web Storage or a (possibly async) get/set pair.
function createRecords(doc, api, display) {
  const providers = [() => api.storage, () => doc.defaultView?.localStorage ?? globalThis.localStorage];
  function nextStore() {
    while (providers.length) {
      const provider = providers.shift();
      try {
        const store = provider();
        const get = store?.getItem ?? store?.get;
        const set = store?.setItem ?? store?.set;
        if (typeof get === 'function' && typeof set === 'function') {
          return { get: get.bind(store, STORAGE_KEY), set: set.bind(store, STORAGE_KEY) };
        }
      } catch { /* A sandboxed window can deny even reading localStorage. */ }
    }
    return { get: () => memory.get(doc), set: json => memory.set(doc, json) };
  }

  let store = nextStore();
  function access(operation, done) {
    function retry() {
      store = nextStore();
      access(operation, done);
    }
    let value;
    try {
      value = operation(store);
    } catch {
      retry();
      return;
    }
    if (value?.then) Promise.resolve(value).then(done, retry);
    else done(value);
  }

  const stats = deserializeLightsStats(null);
  let busy = true;
  let dirty = false;
  function save() {
    if (busy || !dirty) return;
    busy = true;
    dirty = false;
    const json = serializeLightsStats(stats);
    access(store => store.set(json), () => {
      busy = false;
      save();
    });
  }

  display(stats);
  access(store => store.get(), json => {
    // Merge wins earned before an asynchronous initial read finished.
    const loaded = deserializeLightsStats(json);
    for (const size of SIZES) mergeRecord(stats[size], loaded[size]);
    busy = false;
    display(stats);
    save();
  });
  return (size, steps, stars) => {
    mergeRecord(stats[size], { wins: 1, bestMoves: steps, bestStars: stars });
    dirty = true;
    display(stats);
    save();
  };
}

const paths = {
  share: 'M10 12 18 7M10 12l8 5M10 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5',
  trophy: 'M7 3h10v6a5 5 0 0 1-10 0Z M7 5H3v2q0 5 5 5 M17 5h4v2q0 5-5 5 M12 14v4m-4 3h8m-6 0 1-3h2l1 3',
  moon: 'M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  left: 'm14.5 6-6 6 6 6', right: 'm9.5 6 6 6-6 6', down: 'm6 9 6 6 6-6',
  shuffle: 'M3 6h3c4 0 8 12 12 12h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3',
  undo: 'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',
  reset: 'M3 4v6h6M3 10a9 9 0 1 1 1.1 7',
  hint: 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM10 21h4M12 17v-6m-2-2 2 2 2-2',
  play: 'M6 4v16l14-8Z', edit: 'm4 16-1 5 5-1L21 7l-4-4ZM14 6l4 4',
  star: 'm12 1.6 3.1 6.5 7.2 1-5.2 5.1 1.2 7.1-6.3-3.4-6.3 3.4 1.2-7.1-5.2-5.1 7.2-1Z',
};

function svg(doc, viewBox, className, shapes) {
  const ns = 'http://www.w3.org/2000/svg';
  const image = doc.createElementNS(ns, 'svg');
  image.setAttribute('class', className);
  image.setAttribute('aria-hidden', 'true');
  image.setAttribute('viewBox', viewBox);
  for (const [d, part] of shapes) {
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    if (part) path.setAttribute('class', part);
    image.append(path);
  }
  return image;
}

// A few overlapping silhouettes keep the landscape independent of external assets.
function landscape(doc) {
  const art = svg(doc, '0 0 1440 340', 'mlo-landscape', [
    ['M0 72 Q60 80 122 144 L164 119 Q230 186 362 217 L475 235 L610 294 L770 264 L994 229 Q1104 165 1198 173 Q1274 107 1303 123 L1387 69 L1440 87 V340 H0Z', 'mlo-far'],
    ['M0 160 Q79 107 121 175 L150 165 Q238 231 294 233 T512 296 L706 321 Q866 281 972 287 T1206 215 Q1280 197 1310 175 L1332 178 Q1392 134 1440 136 V340 H0Z', 'mlo-middle'],
    ['M0 197 Q41 201 91 233 L166 243 Q225 275 301 280 T514 340 H0Z M990 340 Q1145 300 1212 294 Q1274 281 1340 240 L1368 243 Q1412 217 1440 211 V340Z', 'mlo-near'],
    ['M0 240 Q145 301 279 309 T494 340 M0 260 Q128 310 268 320 T401 340 M1032 340 Q1263 312 1327 278 T1440 249 M1160 340 Q1320 314 1375 284 T1440 273', 'mlo-water'],
  ]);
  art.setAttribute('preserveAspectRatio', 'none');
  return art;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const releaseStyles = injectLightsStyles(doc);
  const listeners = [];
  let disposed = false;

  function on(node, type, handler) {
    node.addEventListener(type, handler);
    listeners.push(() => node.removeEventListener(type, handler));
  }
  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }
  function icon(name) {
    return svg(doc, '0 0 24 24', `mlo-icon mlo-${name}`, [[paths[name]]]);
  }
  function button(action, label, handler, symbol, iconOnly = false) {
    const node = el('button', 'mlo-button');
    node.type = 'button';
    node.dataset.action = action;
    if (symbol) node.append(icon(symbol));
    if (iconOnly) {
      node.setAttribute('aria-label', label);
      node.title = label;
    } else node.append(label);
    on(node, 'click', handler);
    return node;
  }
  function option(value, label) {
    const node = el('option', '', label);
    node.value = String(value);
    return node;
  }
  function dropdown(name, label) {
    const select = el('select', 'mlo-select');
    select.name = name;
    select.setAttribute('aria-label', label);
    return select;
  }
  function field(label, ...children) {
    return el('div', 'mlo-field', el('div', 'mlo-label', label), el('div', 'mlo-line', ...children));
  }
  function starRow() {
    return el('div', 'mlo-stars', icon('star'), icon('star'), icon('star'));
  }
  function paintStars(row, count) {
    row.setAttribute('aria-label', starNames[count]);
    Array.from(row.children).forEach((star, i) => star.setAttribute('data-lit', String(i < count)));
  }
  function toast(message) {
    try { api.toast?.(message); } catch { /* The inline status is also visible. */ }
  }

  const host = el('section', 'mlo');
  host.setAttribute('aria-label', '熄灯解谜');
  const brand = svg(doc, '0 0 48 48', 'mlo-brand', [
    ['M3 9Q3 3 9 3H21V21H9Q3 21 3 15ZM3 33Q3 27 9 27H21V45H9Q3 45 3 39ZM27 27H39Q45 27 45 33V39Q45 45 39 45H27Z'],
    ['M36 0Q37.6 10.4 48 12Q37.6 13.6 36 24Q34.4 13.6 24 12Q34.4 10.4 36 0', 'mlo-glint'],
  ]);
  const instruction = el('p', 'mlo-intro');
  const theme = button('theme', '切换明暗主题', () => {
    const dark = doc.defaultView?.getComputedStyle?.(host).getPropertyValue('--mlo-dark').trim() === '1';
    host.dataset.appearance = dark ? 'light' : 'dark';
  }, 'moon', true);
  theme.append(icon('sun'));

  const records = el('div', 'mlo-records');
  const recordToggle = button('records', '通关记录', () => showRecords(records.hidden), 'trophy');
  function showRecords(open) {
    records.hidden = !open;
    recordToggle.setAttribute('aria-expanded', String(open));
  }
  showRecords(false);
  const recordBox = el('div', 'mlo-record-box', recordToggle, records);
  on(recordBox, 'focusout', event => {
    if (!recordBox.contains(event.relatedTarget)) showRecords(false);
  });
  on(recordBox, 'keydown', event => {
    if (event.key === 'Escape') showRecords(false);
  });
  const recordWin = createRecords(doc, api, stats => {
    if (disposed) return;
    const table = el('table', '', el('thead', '', el('tr', '',
      ...['灯阵', '通关', '最佳星级', '最少步数'].map(text => el('th', '', text)))));
    const body = el('tbody');
    for (const size of SIZES) {
      const { wins, bestStars, bestMoves } = stats[size];
      body.append(el('tr', '', ...[`${size}×${size}`, wins, starNames[bestStars] || '—', bestMoves ?? '—']
        .map(value => el('td', '', String(value)))));
    }
    table.append(body);
    records.replaceChildren(table);
  });

  const share = createSharePanel();
  const header = el('header', 'mlo-header',
    el('div', 'mlo-title', brand, el('h2', '', '熄灯解谜')),
    el('div', 'mlo-tools', share.toggle, recordBox, theme), instruction, share.panel);
  const board = el('div', 'mlo-board');
  board.setAttribute('role', 'group');
  const winStars = starRow();
  const winText = el('strong');
  const winKind = el('span', 'mlo-win-kind');
  const winBanner = el('div', 'mlo-won', winStars, winText, winKind);
  winBanner.setAttribute('role', 'status');

  let mode = 'preset';
  let size = 5;
  let levelIndex = 0;
  let editing = false;
  let won = false;
  let preview = false;
  let assisted = false;
  let initial, grid, par, solution;
  let cursor = 0;
  let hint = -1;
  const history = [];
  const cells = [];

  const modes = [['preset', '精选关卡'], ['daily', '每日一题'], ['random', '随机挑战'], ['custom', '自定义']];
  const modeButtons = modes.map(([key, label]) => button(key, label, () => {
    if (mode === key && (key !== 'daily' || day.textContent === localDateKey())) return;
    mode = key;
    startMode();
  }));
  const sizeButtons = SIZES.map(n => button(`size-${n}`, `${n}×${n}`, () => {
    if (n === size) return;
    size = n;
    levelIndex = 0;
    startMode();
  }));
  const levelSelect = dropdown('level', '选择关卡');
  on(levelSelect, 'change', () => openLevel(Number(levelSelect.value)));
  const previous = button('previous', '上一关', () => openLevel(levelIndex - 1), 'left', true);
  const next = button('next', '下一关', () => openLevel(levelIndex + 1), 'right', true);
  const presetField = field('选择关卡',
    el('div', 'mlo-dropdown', levelSelect, icon('down')), previous, next);

  const day = el('time', 'mlo-date');
  const dailyField = field('挑战日期', el('div', 'mlo-daily', icon('calendar'), day,
    el('span', '', '每天一局')));
  const difficulty = dropdown('difficulty', '随机难度');
  difficulty.append(option(0, '轻松'), option(1, '标准'), option(2, '挑战'));
  difficulty.value = '1';
  on(difficulty, 'change', randomGame);
  const randomField = field('随机难度', el('div', 'mlo-dropdown', difficulty, icon('down')),
    button('shuffle', '换一局', randomGame, 'shuffle'));
  const editButton = button('edit', '编辑原题', () => start({ grid: initial }, true), 'edit');
  const editTip = el('span', 'mlo-tip', '点按单灯布置图案，完成后开始解谜。');
  const customField = field('自定义灯阵', editTip, editButton);

  const stepsValue = el('strong');
  const parValue = el('strong');
  const stars = starRow();
  const starLabel = el('span');
  const score = el('div', 'mlo-score',
    el('div', '', stepsValue, el('span', '', '当前步数')),
    el('div', '', parValue, el('span', '', '最少步数')),
    el('div', '', stars, starLabel));
  const verdict = el('div', 'mlo-verdict');
  verdict.setAttribute('role', 'status');
  const undo = button('undo', '撤回', undoMove, 'undo');
  const reset = button('reset', '重置', () => start({ grid: initial, par }), 'reset');
  const clear = button('clear', '清空', startMode, 'reset');
  const help = button('hint', '提示', suggest, 'hint');
  const helpState = el('span', 'mlo-help-state');
  const previewToggle = button('preview', '解法预览', () => {
    if (editing || won) return;
    preview = !preview;
    if (preview) assisted = true;
    hint = -1;
    render();
  });
  previewToggle.title = '标出一组最优解的全部待点格，不影响星级';
  const aids = el('div', 'mlo-aids', helpState, previewToggle);
  const play = button('play', '开始解谜', () => {
    if (editing && par > 0) start({ grid, par });
  }, 'play');
  const again = button('again', '重玩本关', () => start({ grid: initial, par }), 'reset');
  const advance = button('advance', '', () => {
    if (mode === 'preset') return openLevel(levelIndex + 1);
    if (mode === 'daily') {
      size = SIZES[(SIZES.indexOf(size) + 1) % SIZES.length];
      levelIndex = 0;
    }
    startMode();
  });
  const panel = el('div', 'mlo-panel',
    el('div', 'mlo-modes', ...modeButtons),
    field('灯阵尺寸', ...sizeButtons),
    presetField, dailyField, randomField, customField,
    el('div', 'mlo-summary', score, verdict),
    el('div', 'mlo-actions', undo, reset, clear, help, play, again, advance), aids);

  const keys = el('div', 'mlo-keys',
    el('span', '', ...['←', '↑', '↓', '→'].map(key => el('kbd', '', key)), '移动'),
    el('span', '', el('kbd', '', '空格'), '翻转灯格'));
  const layout = el('div', 'mlo-layout', el('div', 'mlo-stage', board, winBanner), panel);
  host.append(landscape(doc), el('div', 'mlo-content', header, layout, keys));
  root.append(host);

  function createSharePanel() {
    const toggle = button('share', '分享码', () => show(panel.hidden), 'share');
    toggle.title = '复制 / 导入分享码';
    const output = el('input', 'mlo-code');
    output.readOnly = true;
    output.setAttribute('aria-label', '题面分享码');
    const input = el('input', 'mlo-import-code');
    input.setAttribute('aria-label', '导入分享码');
    input.placeholder = '粘贴分享码';
    input.autocomplete = 'off';
    input.spellcheck = false;
    // Keep one surplus character so a long paste cannot become a valid code by truncation.
    input.maxLength = 17;
    const copyStatus = el('div', 'mlo-copy-status');
    const importStatus = el('div', 'mlo-import-status');
    for (const status of [copyStatus, importStatus]) status.setAttribute('role', 'status');
    const submit = button('import', '导入', importPuzzle);
    const outgoing = field('题面分享码', output, button('copy', '复制', copyCode));
    const incoming = field('导入分享码', input, submit);
    outgoing.append(copyStatus);
    incoming.append(importStatus);
    const panel = el('div', 'mlo-share-panel', outgoing, incoming);
    let revision = 0;

    function show(open) {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      revision++;
      copyStatus.textContent = '';
    }

    function update(boardGrid, boardSize) {
      const code = encodePuzzleCode(boardGrid, boardSize);
      if (code === output.value) return;
      revision++;
      output.value = code;
      copyStatus.textContent = '';
    }

    async function copyCode() {
      const request = ++revision;
      let copied = false;
      try {
        await doc.defaultView.navigator.clipboard.writeText(output.value);
        copied = true;
      } catch { /* Insecure contexts and denied permissions use manual selection. */ }
      if (disposed || request !== revision) return;
      if (!copied) {
        output.focus();
        output.select();
      }
      copyStatus.textContent = copied ? '分享码已复制' : '剪贴板不可用，请手动复制已选中的分享码';
      toast(copyStatus.textContent);
    }

    function inspect() {
      submit.disabled = true;
      input.setAttribute('aria-invalid', 'false');
      importStatus.textContent = '';
      if (!input.value) return;
      let puzzle;
      try {
        puzzle = decodePuzzleCode(input.value);
      } catch {
        input.setAttribute('aria-invalid', 'true');
        importStatus.textContent = '分享码格式错误，请检查后再试';
        return;
      }
      const { solvable, moves } = solveLightsOut(puzzle.grid, puzzle.size);
      const prefix = `${puzzle.size}×${puzzle.size} · `;
      if (!solvable || !moves.length) {
        input.setAttribute('aria-invalid', 'true');
        importStatus.textContent = prefix + (solvable ? '已全灭，无需解谜' : '当前无解');
        return;
      }
      importStatus.textContent = `${prefix}可解 · 最少 ${moves.length} 步`;
      submit.disabled = false;
      return { ...puzzle, par: moves.length };
    }

    function importPuzzle() {
      const puzzle = inspect();
      if (!puzzle) return;
      size = puzzle.size;
      levelIndex = 0;
      mode = 'custom';
      start(puzzle);
      input.value = '';
      inspect();
      show(false);
      focusCell(cursor);
      toast(`已导入 ${size}×${size} 灯阵，最少 ${par} 步`);
    }

    on(input, 'input', inspect);
    on(panel, 'keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        show(false);
        toggle.focus();
      } else if (event.key === 'Enter' && event.target === input) {
        event.preventDefault();
        importPuzzle();
      }
    });
    show(false);
    inspect();
    return { toggle, panel, update };
  }

  function startMode() {
    if (mode === 'custom') start({ grid: Array(size * size).fill(0) }, true);
    else if (mode === 'random') randomGame();
    else if (mode === 'daily') {
      day.dateTime = day.textContent = localDateKey();
      start(createDailyPuzzle(day.dateTime, size));
    } else openLevel(levelIndex);
  }

  function openLevel(index) {
    const levels = PRESET_LEVELS.filter(level => level.size === size);
    levelIndex = (index + levels.length) % levels.length;
    levelSelect.replaceChildren(...levels.map((level, i) =>
      option(i, `${String(i + 1).padStart(2, '0')}  ·  ${level.name}`)));
    levelSelect.value = String(levelIndex);
    start(levels[levelIndex]);
  }

  function randomGame() {
    const steps = scrambleSteps[size][Number(difficulty.value)];
    start(generateSolvablePuzzle(size, steps));
  }

  function start(puzzle, edit = false) {
    editing = edit;
    won = false;
    preview = false;
    assisted = false;
    initial = puzzle.grid;
    par = puzzle.par;
    history.length = 0;
    setGrid(initial);
    if (cells.length !== grid.length) {
      cells.length = 0;
      board.style.setProperty('--mlo-size', String(size));
      for (let i = 0; i < grid.length; i++) {
        const cell = el('button', 'mlo-cell', el('span', 'mlo-lamp'));
        cell.type = 'button';
        cell.dataset.index = String(i);
        cells.push(cell);
      }
      board.replaceChildren(...cells);
    }
    cursor = Math.floor(grid.length / 2);
    board.setAttribute('aria-label', `${size}×${size} ${editing ? '摆题' : '解谜'}灯阵`);
    instruction.textContent = editing ? '摆题模式：点击只改变一盏灯，试着设计自己的关卡。' :
      '点击一盏灯，翻转它和上下左右的灯。熄灭全部灯即可通关。';
    modeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(modes[i][0] === mode)));
    sizeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(SIZES[i] === size)));
    presetField.hidden = mode !== 'preset';
    dailyField.hidden = mode !== 'daily';
    randomField.hidden = mode !== 'random';
    customField.hidden = mode !== 'custom';
    editButton.hidden = editing;
    editTip.hidden = !editing;
    advance.textContent = { preset: '下一关', daily: '换个尺寸', random: '再来一局', custom: '重新摆题' }[mode];
    if (!editing) share.update(initial, size);
    render();
  }

  function setGrid(next) {
    grid = next;
    solution = solveLightsOut(grid, size);
    if (editing) {
      par = solution.solvable ? solution.moves.length : null;
      share.update(grid, size);
    }
    hint = -1;
  }

  function render() {
    const pending = preview ? new Set(solution.moves) : null;
    cells.forEach((cell, i) => {
      const position = `第 ${Math.floor(i / size) + 1} 行，第 ${i % size + 1} 列`;
      const mark = pending?.has(i) ?? false;
      cell.tabIndex = i === cursor ? 0 : -1;
      cell.dataset.hint = String(i === hint);
      cell.dataset.preview = String(mark);
      const note = i === hint ? '，提示' : mark ? '，待点' : '';
      cell.setAttribute('aria-label', `${position}，${grid[i] ? '亮' : '灭'}${note}`);
      cell.setAttribute('aria-pressed', String(Boolean(grid[i])));
      cell.setAttribute('aria-disabled', String(won));
    });
    if (editing) {
      verdict.textContent = solution.solvable ? `可解 · 最少 ${par} 步` : '当前无解';
      verdict.dataset.solvable = String(solution.solvable);
      play.disabled = !par;
    } else {
      const rating = starsFor(history.length + solution.moves.length, par);
      stepsValue.textContent = String(history.length);
      parValue.textContent = String(par);
      starLabel.textContent = won ? '通关星级' : '预计星级';
      score.title = `三星：${par} 步；二星：不超过 ${twoStarLimit(par)} 步；其余一星`;
      paintStars(stars, rating);
      if (won) {
        paintStars(winStars, rating);
        winText.textContent = `全部熄灭 · ${starNames[rating]}通关`;
        winKind.textContent = assisted ? '辅助通关' : '纯净通关';
      }
    }
    winBanner.hidden = !won;
    score.hidden = editing;
    verdict.hidden = !editing;
    undo.disabled = history.length === 0;
    undo.hidden = won;
    reset.hidden = help.hidden = editing || won;
    aids.hidden = editing || won;
    previewToggle.setAttribute('aria-pressed', String(preview));
    helpState.textContent = preview ? `待点 ${pending.size} 格` : assisted ? '已使用辅助' : '未使用辅助';
    clear.hidden = play.hidden = !editing;
    again.hidden = advance.hidden = !won;
  }

  function flip(i) {
    if (editing) {
      const next = grid.slice();
      next[i] ^= 1;
      setGrid(next);
    } else {
      setGrid(toggleCross(grid, size, Math.floor(i / size), i % size));
    }
  }

  function press(i) {
    if (won) return;
    history.push(i);
    flip(i);
    won = !editing && !grid.some(Boolean);
    if (won) preview = false;
    render();
    if (won) {
      const rating = starsFor(history.length, par);
      recordWin(size, history.length, rating);
      toast(`${winKind.textContent} · ${starNames[rating]}，共 ${history.length} 步`);
    }
  }

  function undoMove() {
    if (!history.length || won) return;
    flip(history.pop());
    render();
  }

  function suggest() {
    if (editing || won) return;
    assisted = true;
    hint = solution.moves[0];
    render();
    focusCell(hint);
    toast(`提示：第 ${Math.floor(hint / size) + 1} 行，第 ${hint % size + 1} 列`);
  }

  function focusCell(i) {
    cells[cursor].tabIndex = -1;
    cursor = i;
    cells[i].tabIndex = 0;
    cells[i].focus({ preventScroll: true });
  }
  on(board, 'click', event => {
    const i = cells.indexOf(event.target.closest('.mlo-cell'));
    if (i < 0 || won) return;
    focusCell(i);
    press(i);
  });
  on(board, 'keydown', event => {
    const i = cells.indexOf(doc.activeElement);
    if (i < 0 || event.target !== doc.activeElement || event.isComposing || event.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || won) return;
    const row = Math.floor(i / size), col = i % size;
    const targets = {
      ArrowUp: row > 0 ? i - size : i,
      ArrowDown: row + 1 < size ? i + size : i,
      ArrowLeft: col > 0 ? i - 1 : i,
      ArrowRight: col + 1 < size ? i + 1 : i,
    };
    if (Object.hasOwn(targets, event.key)) {
      event.preventDefault();
      focusCell(targets[event.key]);
    } else if (event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault();
      if (!event.repeat) press(i);
    }
  });

  startMode();
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of listeners) remove();
      host.remove();
      releaseStyles();
    },
  };
}
