import {
  WORD_CATEGORIES, WORD_LENGTH, MAX_GUESSES, computeWordleInsights, createWordleGame,
  deserializeWordleStats, formatShareGrid, getDailyWord, recordResult, serializeWordleStats, submitGuess,
} from './wordle-core.mjs';
import { injectWordleStyles } from './wordle-styles.mjs';
import { paintLandscape, pixelIcon } from './wordle-art.mjs';

const SAVE_KEY = 'mini-wordle-zh:v1';
const memory = new Map();
const modes = { daily: '每日挑战', random: '随机挑战' };
const marks = { correct: '位置正确', present: '位置不对', absent: '未匹配' };

// A mount stays on the next available backend if a getter, a call, or a promise fails.
function storageFor(api, win) {
  const backends = [() => api.storage, () => win?.localStorage, () => memory];
  let index = 0;
  let pending;
  function call(method, ...args) {
    while (index < backends.length) {
      try {
        const store = backends[index]();
        const read = store?.getItem ?? store?.get;
        const write = store?.setItem ?? store?.set;
        if (typeof read === 'function' && typeof write === 'function') {
          const fn = method === 'read' ? read : write;
          const result = fn.call(store, SAVE_KEY, ...args);
          if (!result?.then) return result;
          return Promise.resolve(result).catch(() => {
            index++;
            return call(method, ...args);
          });
        }
      } catch { /* Storage access can be blocked in embedded documents. */ }
      index++;
    }
  }
  return {
    read: () => call('read'),
    write(value) {
      const save = () => call('write', value);
      // A slow previous guess must never overwrite a newer one.
      pending = pending?.then ? pending.then(save) : save();
    },
  };
}

function restore(raw) {
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { data = null; }
  const stats = deserializeWordleStats(data?.stats);
  const today = createWordleGame({ mode: 'daily' });
  const saved = data?.daily;
  if (saved?.dateKey !== today.dateKey || !Array.isArray(saved.guesses) || saved.guesses.length > MAX_GUESSES) {
    return { stats, daily: today };
  }
  let daily = today;
  for (const word of saved.guesses) {
    const next = submitGuess(daily, word);
    if (next === daily) return { stats, daily: today };
    daily = next;
  }
  return { stats, daily };
}

async function copyText(api, win, text) {
  for (const getProvider of [() => api.clipboard, () => win?.navigator?.clipboard]) {
    try {
      const provider = getProvider();
      const write = typeof provider === 'function' ? provider.bind(api) : provider?.writeText?.bind(provider);
      if (write && await write(text) !== false) return true;
    } catch { /* Try the browser if the host declined. */ }
  }
  return false;
}

const paths = {
  stats: 'M4 20V10h4v10z M10 20V4h4v16z M16 20V8h4v12z',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14 M12 17v.15',
  moon: 'M21 13a9.1 9.1 0 0 1-10-10 9.1 9.1 0 1 0 10 10Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  daily: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2 M3 10h18M8 3v4m8-4v4M8 15h3',
  random: 'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3 M8 8v.5 M12 12v.5 M16 16v.5',
  down: 'M5 9l7 7 7-7',
  Enter: 'M20 5v8a2 2 0 0 1-2 2H4m5-5-5 5 5 5',
  Backspace: 'M8 5h12q2 0 2 2v10q0 2-2 2H8l-6-7z M12 9l6 6m0-6-6 6',
  copy: 'M9 9h12v12H9z M15 6V3H3v12h3',
  close: 'M6 6l12 12M18 6 6 18',
  next: 'M21 12a9 9 0 1 1-2.6-6.4L21 8 M21 3v5h-5',
};

function createView(doc) {
  function el(tag, name = '', ...children) {
    const node = doc.createElement(tag);
    if (name) node.className = name;
    node.append(...children);
    return node;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    const path = doc.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', paths[name]);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
    return svg;
  }
  function button(action, label, name, ...children) {
    const node = el('button', name, ...children);
    node.type = 'button';
    node.dataset.action = action;
    node.setAttribute('aria-label', label);
    node.title = label;
    return node;
  }
  const theme = button('theme', '切换主题', 'mw-icon');
  const header = el('header', 'mw-header',
    el('div', 'mw-brand', pixelIcon(doc, 'sprout'), el('h2', 'mw-title', '猜词小憩')),
    el('div', 'mw-tools', button('stats', '游戏统计', 'mw-icon', icon('stats')),
      button('help', '玩法说明', 'mw-icon', icon('help')), theme));

  const mode = button('mode', '选择挑战模式', 'mw-mode');
  mode.setAttribute('aria-expanded', 'false');
  const choices = Object.keys(modes).map(id => button(id, modes[id], 'mw-menu-item', icon(id), modes[id]));
  const menu = el('div', 'mw-menu', ...choices);
  menu.hidden = true;
  const modePicker = el('div', 'mw-modes', mode, menu);
  const streak = el('b');
  const rate = el('b');
  const hint = el('span');
  const toggle = button('hint', '类别提示', 'mw-toggle', hint, el('span', 'mw-switch'));
  toggle.setAttribute('role', 'switch');
  const barLine = el('div', 'mw-bar-line', modePicker,
    el('div', 'mw-numbers',
      el('div', 'mw-stat', pixelIcon(doc, 'flame'), streak, el('span', '', '连胜')),
      el('div', 'mw-stat', pixelIcon(doc, 'trophy'), rate, el('span', '', '胜率'))), toggle);
  const categoryButtons = ['all', ...WORD_CATEGORIES].map(category => {
    const label = category === 'all' ? '全部' : category;
    const choice = button('category', label, 'mw-category', label);
    choice.dataset.category = category;
    return choice;
  });
  const categories = el('div', 'mw-categories', el('span', '', '词库分类'), ...categoryButtons);
  categories.setAttribute('role', 'group');
  categories.setAttribute('aria-label', '词库分类');
  categories.hidden = true;
  const bar = el('div', 'mw-bar', barLine, categories);

  const cells = Array.from({ length: MAX_GUESSES }, () => Array.from({ length: WORD_LENGTH }, (_, i) => {
    const cell = el('span', 'mw-cell');
    cell.style.setProperty('--i', i);
    return cell;
  }));
  const rows = cells.map(row => el('div', 'mw-row', ...row));
  const board = el('div', 'mw-board', ...rows);
  const legend = el('div', 'mw-legend', ...Object.entries(marks).map(([mark, label]) => {
    const square = el('i');
    square.dataset.mark = mark;
    return el('span', 'mw-sample', square, label);
  }));
  const keys = new Map();
  const layouts = [[...'QWERTYUIOP'], [...'ASDFGHJKL'], ['Enter', ...'ZXCVBNM', 'Backspace']];
  const keyboard = el('div', 'mw-keyboard', ...layouts.map(layout =>
    el('div', 'mw-key-row', ...layout.map(key => {
      const label = key === 'Enter' ? '提交' : key === 'Backspace' ? '删除' : key;
      const btn = button('key', label, 'mw-key', key.length === 1 ? key : icon(key));
      btn.dataset.key = key;
      if (key.length === 1) keys.set(key.toLowerCase(), btn);
      return btn;
    }))));
  const resultTitle = el('div', 'mw-result-title');
  const answer = el('strong', 'mw-answer');
  const translation = el('span');
  const average = el('span', 'mw-average');
  const chart = el('div', 'mw-mini-chart');
  chart.setAttribute('role', 'group');
  chart.setAttribute('aria-label', '历次猜中步数分布');
  const toDaily = button('daily', '每日挑战', 'mw-action mw-secondary', icon('daily'), '每日挑战');
  const result = el('section', 'mw-result',
    el('div', 'mw-result-summary',
      el('div', 'mw-outcome', resultTitle, el('div', 'mw-result-line', answer, translation), average), chart),
    el('div', 'mw-actions', button('copy', '复制战绩', 'mw-action mw-primary', icon('copy'), '复制战绩'),
      button('again', '再来一局', 'mw-action mw-secondary', icon('next'), '再来一局'), toDaily));
  result.setAttribute('aria-live', 'polite');
  result.hidden = true;
  const play = el('div', 'mw-play', board, legend, keyboard, result);
  play.tabIndex = 0;
  play.setAttribute('role', 'group');
  play.setAttribute('aria-label', '猜词区，输入五个英文字母，回车提交，退格删除');
  const wrap = el('div', 'mw-wrap', header, bar, play);

  const close = button('close', '关闭', 'mw-close', icon('close'));
  const title = el('span');
  const content = el('div');
  const dialog = el('div', 'mw-dialog', el('div', 'mw-dialog-head', title, close), content);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const overlay = el('div', 'mw-overlay', dialog);
  overlay.hidden = true;
  const notice = el('div', 'mw-notice');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  const scene = el('canvas', 'mw-scene');
  scene.setAttribute('aria-hidden', 'true');
  const app = el('section', 'mw-app', scene, wrap, notice, overlay);
  app.setAttribute('aria-label', '猜词小憩');
  app.lang = 'zh-CN';
  return {
    app, scene, wrap, theme, mode, modePicker, menu, choices, streak, rate, toggle, hint, categories, categoryButtons,
    play, board, cells, rows, keys, keyboard, result, resultTitle, answer, translation, average, chart, toDaily,
    overlay, dialog, close, title, content, notice, icon, el,
  };
}

function renderHelp({ content, el }) {
  const examples = [
    ['correct', 'A', '绿色：字母和位置都正确。'],
    ['present', 'P', '黄色：有这个字母，但位置不对。'],
    ['absent', 'L', '灰色：不含这个字母，或已匹配完。'],
  ];
  content.replaceChildren(
    el('p', '', '用 6 次机会猜出一个由 5 个字母组成的英文单词。开启类别提示，可以查看谜底的主题。'),
    ...examples.map(([mark, ch, text]) => {
      const tile = el('b', '', ch);
      tile.dataset.mark = mark;
      return el('div', 'mw-help-row', tile, text);
    }),
    el('p', '', '点击屏幕键盘，或先点击格子再用键盘输入。按 Enter 提交，Backspace 删除。'),
    el('p', '', '每日挑战从全部词库中选词，按本地日期更新。随机挑战可选词库分类，切换分类立即开始新局。'));
}

function distributionRows(el, distribution, currentStep) {
  const max = Math.max(1, ...distribution);
  return distribution.map((n, i) => {
    const bar = el('div', 'mw-fill');
    bar.style.width = `${n / max * 100}%`;
    const row = el('div', 'mw-dist', `${i + 1} 步`, el('div', 'mw-meter', bar), String(n));
    if (i + 1 === currentStep) row.setAttribute('aria-current', 'true');
    return row;
  });
}

function renderStats({ content, el }, stats) {
  const { winRatePercent } = computeWordleInsights(stats);
  const items = [['游玩', stats.played], ['胜场', stats.wins], ['胜率', `${winRatePercent}%`], ['最高连胜', stats.bestStreak]];
  content.replaceChildren(
    el('div', 'mw-summary', ...items.map(([label, n]) => el('div', '', el('b', '', String(n)), label))),
    el('strong', '', '猜中步数分布'),
    ...distributionRows(el, stats.distribution));
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const release = injectWordleStyles(doc);
  const ui = createView(doc);
  const storage = storageFor(api, win);
  const games = { daily: null, random: null };
  let selected = 'daily';
  let randomCategory = 'all';
  let stats;
  let input = '';
  let showHint = false;
  let disposed = false;
  let composing = false;
  let dismissNotice;
  let midnight;
  let opener;
  const cleanups = [];
  function on(node, type, fn) {
    node.addEventListener(type, fn);
    cleanups.push(() => node.removeEventListener(type, fn));
  }
  ui.wrap.inert = true;
  root.appendChild(ui.app);

  const media = win?.matchMedia?.('(prefers-color-scheme: dark)');
  const hostTheme = root.closest?.('[data-theme]')?.getAttribute('data-theme');
  let auto = hostTheme !== 'light' && hostTheme !== 'dark';
  let dark = auto ? Boolean(media?.matches) : hostTheme === 'dark';
  function redraw() {
    if (!disposed) paintLandscape(ui.scene, dark);
  }
  function applyTheme() {
    ui.app.dataset.theme = dark ? 'dark' : 'light';
    ui.theme.title = dark ? '切换到浅色' : '切换到深色';
    ui.theme.setAttribute('aria-label', ui.theme.title);
    ui.theme.replaceChildren(ui.icon(dark ? 'sun' : 'moon'));
    redraw();
  }
  if (media?.addEventListener) on(media, 'change', event => {
    if (auto) { dark = event.matches; applyTheme(); }
  });
  if (win?.ResizeObserver) {
    const observer = new win.ResizeObserver(redraw);
    observer.observe(ui.app);
    cleanups.push(() => observer.disconnect());
  } else if (win?.addEventListener) on(win, 'resize', redraw);
  applyTheme();

  function notify(message) {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') { api.toast(message); return; }
      if (typeof api.toast?.show === 'function') { api.toast.show(message); return; }
    } catch { /* Fall back to the local live region. */ }
    clearTimeout(dismissNotice);
    ui.notice.textContent = message;
    ui.notice.hidden = false;
    dismissNotice = setTimeout(() => { ui.notice.hidden = true; }, 1800);
  }

  function renderInput() {
    const current = games[selected].guesses.length;
    ui.cells[current].forEach((cell, i) => {
      cell.textContent = input[i] ?? '';
      cell.dataset.mark = i < input.length ? 'filled' : i === input.length ? 'cursor' : '';
    });
    ui.rows[current].setAttribute('aria-label', `第 ${current + 1} 行：${input}`);
  }

  function render(reveal = false) {
    const game = games[selected];
    const over = game.status !== 'playing';
    const insights = computeWordleInsights(stats);
    ui.wrap.dataset.mode = selected;
    ui.play.dataset.status = game.status;
    ui.mode.replaceChildren(ui.icon(selected), modes[selected], ui.icon('down'));
    ui.mode.title = selected === 'daily' ? `每日挑战 · ${game.dateKey} · 第 ${game.index + 1} 期` : '随机挑战';
    ui.mode.setAttribute('aria-label', `${ui.mode.title}，选择模式`);
    for (const item of ui.choices) item.setAttribute('aria-pressed', String(item.dataset.action === selected));
    ui.categories.hidden = selected !== 'random';
    for (const item of ui.categoryButtons) item.setAttribute('aria-pressed', String(item.dataset.category === randomCategory));
    ui.streak.textContent = stats.currentStreak;
    ui.streak.title = `连胜 ${stats.currentStreak} 局`;
    ui.rate.textContent = `${insights.winRatePercent}%`;
    ui.rate.title = `胜率 ${insights.winRatePercent}%`;
    ui.toggle.setAttribute('aria-checked', String(showHint));
    ui.hint.textContent = showHint ? `类别·${game.entry.category}` : '类别提示';
    ui.toggle.setAttribute('aria-label', ui.hint.textContent);
    ui.cells.forEach((row, r) => {
      const attempt = game.guesses[r];
      const flip = reveal && r === game.guesses.length - 1;
      row.forEach((cell, col) => {
        cell.className = flip ? 'mw-cell mw-reveal' : 'mw-cell';
        cell.textContent = attempt?.guess[col].toUpperCase() ?? '';
        cell.dataset.mark = attempt?.evaluation[col] ?? '';
      });
      const line = attempt ? attempt.evaluation.map((m, i) => attempt.guess[i] + marks[m]).join('，') : '空';
      ui.rows[r].setAttribute('aria-label', `第 ${r + 1} 行：${line}`);
    });
    for (const [ch, btn] of ui.keys) {
      const mark = game.keyboardStates[ch];
      if (mark) btn.dataset.mark = mark;
      else delete btn.dataset.mark;
      btn.setAttribute('aria-label', ch.toUpperCase() + (mark ? `，${marks[mark]}` : ''));
    }
    ui.keyboard.hidden = over;
    ui.result.hidden = !over;
    if (over) {
      ui.resultTitle.textContent = game.status === 'won' ? `猜对了！用了 ${game.guesses.length} / 6 次` : '机会用完了，谜底是';
      ui.answer.textContent = game.answer.toUpperCase();
      ui.translation.textContent = game.entry.zhHint;
      const avg = insights.distributionTotal ? insights.avgGuessCount.toFixed(2) : '—';
      ui.average.textContent = `平均 ${avg} 步`;
      ui.average.title = insights.bestGuessStep ? `最佳 ${insights.bestGuessStep} 步` : '暂无胜局';
      const currentStep = game.status === 'won' ? game.guesses.length : null;
      ui.chart.replaceChildren(...distributionRows(ui.el, stats.distribution, currentStep));
      ui.toDaily.hidden = selected === 'daily';
    } else {
      ui.answer.textContent = ui.translation.textContent = '';
      renderInput();
    }
  }

  // A workbench tab can stay open overnight. Use the next local midnight, not a 24h interval.
  function refreshDay() {
    if (disposed) return;
    const now = new Date();
    if (games.daily.dateKey !== getDailyWord(now).dateKey) {
      games.daily = createWordleGame({ mode: 'daily', date: now });
      if (selected === 'daily') {
        input = '';
        render();
      }
    }
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    midnight = win?.setTimeout?.(refreshDay, next - now);
  }

  function select(id, restart = false) {
    if (id === 'random' && (!games.random || restart)) {
      games.random = createWordleGame({ category: randomCategory, excludeWord: games[selected].answer });
    }
    if (selected !== id || restart) input = '';
    selected = id;
    render();
    ui.play.focus({ preventScroll: true });
  }

  function press(key) {
    const game = games[selected];
    if (game.status !== 'playing') return;
    ui.notice.hidden = true;
    if (key === 'Enter') {
      const next = submitGuess(game, input);
      if (next === game) return notify('请输入 5 个英文字母');
      games[selected] = next;
      input = '';
      if (next.status !== 'playing') stats = recordResult(stats, next);
      if (selected === 'daily' || next.status !== 'playing') {
        storage.write(JSON.stringify({
          stats: serializeWordleStats(stats),
          daily: { dateKey: games.daily.dateKey, guesses: games.daily.guesses.map(g => g.guess) },
        }));
      }
      render(true);
    } else {
      if (key === 'Backspace') input = input.slice(0, -1);
      else if (input.length < WORD_LENGTH) input += key.toUpperCase();
      renderInput();
    }
  }

  function menu(open) {
    ui.menu.hidden = !open;
    ui.mode.setAttribute('aria-expanded', String(open));
  }
  function dialog(action, source) {
    const open = action !== 'close';
    ui.wrap.inert = open;
    ui.overlay.hidden = !open;
    if (open) {
      opener = source;
      ui.title.textContent = source.title;
      ui.dialog.setAttribute('aria-label', source.title);
      if (action === 'help') renderHelp(ui);
      else renderStats(ui, stats);
      ui.close.focus();
    } else opener?.focus({ preventScroll: true });
  }

  on(ui.app, 'click', event => {
    if (!stats || disposed) return;
    const btn = event.target.closest('button');
    const action = btn?.dataset.action;
    if (action !== 'mode') menu(false);
    if (event.target === ui.overlay) return dialog('close');
    switch (action) {
      case 'theme': auto = false; dark = !dark; applyTheme(); break;
      case 'mode': menu(ui.menu.hidden); break;
      case 'random': case 'daily': select(action); break;
      case 'category':
        if (selected === 'random' && randomCategory !== btn.dataset.category) {
          randomCategory = btn.dataset.category;
          select('random', true);
        }
        break;
      case 'again': select('random', true); break;
      case 'hint': showHint = !showHint; render(); ui.play.focus({ preventScroll: true }); break;
      case 'stats': case 'help': case 'close': dialog(action, btn); break;
      case 'copy':
        copyText(api, win, formatShareGrid(games[selected], stats))
          .then(ok => notify(ok ? '战绩已复制' : '复制失败，请检查剪贴板权限'));
        break;
      case 'key':
        ui.play.focus({ preventScroll: true });
        press(btn.dataset.key);
        break;
      default:
        if (ui.play.contains(event.target)) ui.play.focus({ preventScroll: true });
    }
  });
  on(ui.modePicker, 'focusout', event => {
    if (!ui.modePicker.contains(event.relatedTarget)) menu(false);
  });
  on(ui.dialog, 'keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) dialog('close');
  });
  on(ui.play, 'compositionstart', () => { composing = true; });
  on(ui.play, 'compositionend', () => { composing = false; });
  on(ui.play, 'focusout', () => { composing = false; });
  on(ui.play, 'keydown', event => {
    const active = ui.play.getRootNode().activeElement;
    if (!ui.play.contains(active) || ui.wrap.inert || games[selected]?.status !== 'playing' ||
        composing || event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
        event.ctrlKey || event.metaKey || event.altKey) return;
    if (!/^[a-zA-Z]$/.test(event.key) && event.key !== 'Backspace' && event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    press(event.key);
  });

  function load(raw) {
    if (disposed) return;
    const restored = restore(raw);
    stats = restored.stats;
    games.daily = restored.daily;
    render();
    refreshDay();
    ui.wrap.inert = false;
  }
  const initial = storage.read();
  if (initial?.then) initial.then(load);
  else load(initial);
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(dismissNotice);
      win?.clearTimeout?.(midnight);
      for (const cleanup of cleanups) cleanup();
      ui.app.remove();
      release();
    },
  };
}
