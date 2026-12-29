import {
  CRON_PRESETS, convertBytes, convertDuration, diffTimestamps, formatRelative, formatTimeViews,
  getQuickAnchors, parseCron, parseTimestampInput,
} from './time-core.mjs';
import { injectTimeStyles } from './time-styles.mjs';

const STORAGE_KEY = 'timestamp-cron-kit:v1';
const memory = new Map();
let instanceId = 0;

// 宿主存储可以是同步或异步的。写入串行化，慢存储只需追上最新一次输入。
function createStorage(host, win) {
  const stores = [host];
  try { stores.push(win.localStorage); } catch { /* 沙箱可能禁用 Web Storage */ }
  stores.push(memory);

  async function access(value) {
    for (const store of stores) {
      if (!store) continue;
      try {
        const get = store.getItem ?? store.get;
        const set = store.setItem ?? store.set;
        if (typeof get !== 'function' || typeof set !== 'function') continue;
        if (value === undefined) {
          const raw = await get.call(store, STORAGE_KEY);
          if (raw == null) continue;
          return typeof raw === 'string' ? JSON.parse(raw) : raw;
        }
        await set.call(store, STORAGE_KEY, value);
        return;
      } catch { /* 当前后端不可用，尝试下一层 */ }
    }
  }

  let pending;
  let writing = false;
  return {
    load: () => access(),
    async save(state) {
      pending = JSON.stringify(state);
      if (writing) return;
      writing = true;
      while (pending !== undefined) {
        const snapshot = pending;
        pending = undefined;
        await access(snapshot);
      }
      writing = false;
    },
  };
}

const ICONS = {
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
  cron: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2 M3 10h18 M8 3v4 M16 3v4 M8 15h2 M14 15h2',
  units: 'M3 7h17l-4-4 M21 17H4l4 4',
  copy: 'M10 9h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2 M4 15a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2',
};
const TABS = [['time', '时间戳'], ['cron', 'Cron 预览'], ['units', '字节/时长']];
const KINDS = { seconds: '秒级时间戳', milliseconds: '毫秒级时间戳', iso: 'ISO 日期' };
const DIRECTIONS = { forward: 'B 晚于 A', backward: 'B 早于 A', equal: '两个时间相同' };

function displayNumber(value) {
  const exact = String(value);
  if (Number.isSafeInteger(value) || exact.length <= 13) return exact;
  const compact = String(Number(value.toPrecision(8)));
  return compact.length <= 13 ? compact : value.toExponential(6);
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const id = `tck-${++instanceId}`;
  const storage = createStorage(api.storage, win);
  const controls = new Map();
  const unsubscribe = [];
  let disposed = false;
  let edited = false;
  let active = 'time';
  let toastTimer;

  function on(node, type, listener) {
    node.addEventListener(type, listener);
    unsubscribe.push(() => node.removeEventListener(type, listener));
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    const path = doc.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  function button(className, label, action, symbol) {
    const btn = el('button', className);
    btn.type = 'button';
    if (symbol) btn.append(icon(symbol));
    if (label) btn.append(label);
    on(btn, 'click', action);
    return btn;
  }

  function heading(title, aside, input) {
    const row = el('div', 'tck-heading');
    const label = el(input ? 'label' : 'span', '', title);
    if (input) label.htmlFor = input.id;
    row.append(label);
    if (aside) row.append(typeof aside === 'string' ? el('span', 'tck-hint', aside) : aside);
    return row;
  }

  function save() {
    edited = true;
    const state = { active };
    for (const [key, control] of controls) state[key] = control.value;
    storage.save(state);
  }

  function bind(key, node, initial, render) {
    node.id = `${id}-${key}`;
    node.value = initial;
    controls.set(key, node);
    on(node, node.tagName === 'SELECT' ? 'change' : 'input', () => {
      render();
      save();
    });
    return node;
  }

  function input(key, value, render) {
    const node = el('input', 'tck-input');
    node.autocomplete = 'off';
    node.spellcheck = false;
    node.maxLength = 512;
    return bind(key, node, value, render);
  }

  function feedback(field) {
    const message = el('div', 'tck-error');
    message.id = `${field.id}-error`;
    message.setAttribute('role', 'status');
    field.setAttribute('aria-describedby', message.id);
    return {
      message,
      set(error) {
        message.textContent = error;
        message.hidden = !error;
        field.setAttribute('aria-invalid', String(Boolean(error)));
      },
    };
  }

  const host = el('section', 'tck');
  host.setAttribute('aria-label', '时间戳与 Cron 速算器');
  const nav = el('div', 'tck-tabs');
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', '速算工具');
  const body = el('div', 'tck-body');
  const toast = el('div', 'tck-toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  host.append(nav, body, toast);

  async function notify(message, type) {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return await api.toast(message, type);
      if (typeof api.toast?.[type] === 'function') return await api.toast[type](message);
    } catch { /* 宿主提示失败时使用抽屉内提示 */ }
    if (disposed) return;
    win.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = win.setTimeout(() => { toast.hidden = true; }, 1800);
  }

  async function copy(text) {
    for (const source of [() => api.clipboard, () => win.navigator?.clipboard]) {
      if (disposed) return;
      try {
        const service = source();
        const write = typeof service === 'function' ? service : service?.writeText ?? service?.copy;
        if (typeof write === 'function' && await write.call(service, text) !== false) {
          return notify('已复制', 'success');
        }
      } catch { /* 尝试下一种剪贴板接口 */ }
    }
    return notify('复制失败，请手动选择并复制。', 'error');
  }

  const tabs = new Map();
  for (const [key, name] of TABS) {
    const tab = button('tck-tab', name, () => { activate(key); save(); }, key);
    const panel = el('div', 'tck-panel');
    tab.id = `${id}-tab-${key}`;
    panel.id = `${id}-panel-${key}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    tabs.set(key, { tab, panel });
    nav.append(tab);
    body.append(panel);
  }
  on(nav, 'keydown', (event) => {
    const index = TABS.findIndex(([key]) => key === active);
    const last = TABS.length - 1;
    const target = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (typeof target !== 'number') return;
    event.preventDefault();
    activate(TABS[target][0]);
    tabs.get(active).tab.focus();
    save();
  });

  // 时间戳：输入值是一个固定时刻，只有相对时间跟随时钟刷新。
  const stamp = input('timestamp', String(Date.now()), renderTime);
  stamp.placeholder = '10 位秒 / 13 位毫秒 / ISO 日期';
  const stampError = feedback(stamp);
  function fillStamp(key) {
    stamp.value = String(getQuickAnchors()[key]);
    renderTime();
    save();
  }
  const nowButton = button('tck-action', '填入此刻', () => fillStamp('now'), 'time');
  const quick = el('div', 'tck-quick');
  quick.setAttribute('role', 'group');
  quick.setAttribute('aria-label', '快捷时间');
  quick.append(el('span', 'tck-hint', '快捷时间'));
  for (const [key, label, time, title] of [
    ['now', '此刻', '', '当前时刻'], ['todayStart', '今天', '00:00'], ['tomorrow9', '明天', '09:00'],
    ['weekStart', '本周一', '00:00'], ['monthStart', '月初', '00:00', '本月 1 号 00:00'],
  ]) {
    const chip = button('tck-chip', label, () => fillStamp(key));
    chip.title = title ?? `${label} ${time}`;
    chip.setAttribute('aria-label', chip.title);
    chip.append(time ? el('small', '', time) : icon('time'));
    quick.append(chip);
  }
  const composer = el('div', 'tck-card tck-form');
  const kind = el('span', 'tck-kind');
  const relative = el('span', 'tck-relative');
  const meta = el('div', 'tck-between');
  meta.append(kind, relative);
  composer.append(heading('时间戳或 ISO 日期', nowButton, stamp), stamp, stampError.message, meta, quick);

  const stamps = el('div', 'tck-stamps');
  const zones = el('div', 'tck-card tck-zones');
  const zoneSection = el('div', 'tck-section');
  zoneSection.append(heading('时间对照', '点击卡片复制'), zones);
  const values = new Map();
  for (const [key, name, zone] of [
    ['seconds', 'Unix 秒'], ['milliseconds', 'Unix 毫秒'], ['local', '本地时间'],
    ['utc', 'UTC', '协调世界时'], ['iso', 'ISO 8601'], ['newYork', '纽约', 'America/New_York'],
    ['tokyo', '东京', 'Asia/Tokyo'], ['shanghai', '上海', 'Asia/Shanghai'],
  ]) {
    const label = el('span', 'tck-copy-label', name);
    if (zone) label.append(el('small', '', zone));
    const value = el('span', 'tck-copy-value');
    const card = button('tck-copy', '', () => copy(value.textContent));
    card.title = `复制${name}`;
    card.append(label, value, icon('copy'));
    (key === 'seconds' || key === 'milliseconds' ? stamps : zones).append(card);
    values.set(key, value);
  }
  const comparison = el('details', 'tck-card tck-diff');
  const diffForm = el('div', 'tck-form');
  const endpoints = ['A', 'B'].map((name) => {
    const field = input(`diff${name}`, '', renderDiff);
    field.placeholder = stamp.placeholder;
    const error = feedback(field);
    const row = el('div', 'tck-endpoint');
    const label = el('label', '', `时间 ${name}`);
    label.htmlFor = field.id;
    const useStamp = button('tck-action', '取上方', () => {
      field.value = stamp.value;
      renderDiff();
      save();
    });
    useStamp.setAttribute('aria-label', `将上方时间填入时间 ${name}`);
    row.append(label, field, useStamp);
    diffForm.append(row, error.message);
    return { field, error };
  });
  const diffOutput = el('output', 'tck-explain tck-diff-output');
  const diffSummary = el('span');
  const diffDetail = el('span', 'tck-hint');
  diffOutput.append(diffSummary, diffDetail);
  diffForm.append(diffOutput);
  comparison.append(el('summary', '', '计算两个时间差值'), diffForm);
  tabs.get('time').panel.append(composer, stamps, comparison, zoneSection);

  on(comparison, 'toggle', () => {
    if (!comparison.open) return;
    if (endpoints.every(({ field }) => !field.value)) {
      endpoints[0].field.value = stamp.value;
      endpoints[1].field.value = String(Date.now());
    }
    renderDiff();
  });

  function renderDiff() {
    const [a, b] = endpoints.map(({ field, error }) => {
      const result = parseTimestampInput(field.value);
      error.set(result.error);
      return result;
    });
    diffOutput.hidden = !a.ok || !b.ok;
    if (diffOutput.hidden) return;
    const { diffMs, direction, summary } = diffTimestamps(a.ms, b.ms);
    diffSummary.textContent = summary;
    diffDetail.textContent = `${DIRECTIONS[direction]} · B − A = ${diffMs} ms`;
  }

  let currentMs = null;
  function renderTime() {
    const result = parseTimestampInput(stamp.value);
    currentMs = result.ms;
    stampError.set(result.error);
    meta.hidden = stamps.hidden = zoneSection.hidden = !result.ok;
    if (!result.ok) return;
    const views = formatTimeViews(currentMs);
    kind.textContent = KINDS[result.kind];
    relative.textContent = views.relative;
    for (const [key, node] of values) node.textContent = views[key];
  }

  // Cron 预览
  const cron = input('cron', CRON_PRESETS[0].expr, renderCron);
  cron.placeholder = '*/5 * * * *';
  const cronError = feedback(cron);
  const cronForm = el('div', 'tck-card tck-form');
  const cronActions = el('div', 'tck-chips');
  const copyCron = button('tck-action', '复制', () => copy(cron.value.trim()), 'copy');
  const description = el('span');
  const copyBoth = button('tck-action', '复制含解释', () => copy(`${cron.value.trim()}\n${description.textContent}`));
  copyBoth.setAttribute('aria-label', '复制表达式和中文解释');
  cronActions.append(copyCron, copyBoth);
  cronForm.append(heading('Cron 表达式', cronActions, cron), cron,
    el('span', 'tck-hint', '分钟　小时　日　月　星期（0 或 7 为周日）'), cronError.message);
  const presets = el('div', 'tck-section');
  const chips = el('div', 'tck-chips');
  const presetButtons = CRON_PRESETS.map(({ label, expr }) => {
    const chip = button('tck-chip', label, () => {
      cron.value = expr;
      renderCron();
      save();
    });
    chips.append(chip);
    return chip;
  });
  presets.append(heading('常用预设'), chips);
  const explanation = el('div', 'tck-explain');
  explanation.append(icon('time'), description);
  const preview = el('div', 'tck-section');
  const runs = el('ol', 'tck-card tck-runs');
  const empty = el('div', 'tck-hint', '搜索范围内没有匹配时间，请检查月份与日期的组合。');
  preview.append(heading('接下来 5 次触发', '本地时间'), runs, empty);
  tabs.get('cron').panel.append(cronForm, presets, explanation, preview);

  let cronMinute;
  const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' });
  function renderCron() {
    const now = Date.now();
    cronMinute = Math.floor(now / 60_000);
    const expr = cron.value.trim().replace(/\s+/g, ' ');
    const result = parseCron(expr, now);
    cronError.set(result.error);
    presetButtons.forEach((chip, i) => chip.setAttribute('aria-pressed', String(expr === CRON_PRESETS[i].expr)));
    copyBoth.hidden = explanation.hidden = preview.hidden = !result.ok;
    description.textContent = result.description;
    runs.hidden = !result.nextRuns.length;
    empty.hidden = !runs.hidden;
    runs.replaceChildren(...result.nextRuns.map((ms, i) => {
      const row = el('li', 'tck-run');
      const views = formatTimeViews(ms, now);
      const date = el('time', '', views.local.slice(0, 16));
      date.dateTime = views.iso;
      date.title = views.iso;
      row.append(el('span', 'tck-index', `0${i + 1}`), date, el('span', 'tck-hint', weekday.format(ms)));
      return row;
    }));
  }

  // 两个换算卡片共用输入校验和可复制的对照表。显示值适当缩短，复制保留原精度。
  function converter(key, title, units, initial, columns, calculate) {
    const card = el('div', 'tck-card');
    const form = el('div', 'tck-form');
    const pair = el('div', 'tck-pair');
    const amount = input(key, '1', render);
    amount.inputMode = 'decimal';
    const error = feedback(amount);
    const select = el('select', 'tck-input');
    select.setAttribute('aria-label', `${title}单位`);
    for (const unit of units) select.append(el('option', '', unit));
    bind(`${key}Unit`, select, initial, render);
    pair.append(amount, select);
    form.append(heading(title, '点击结果复制', amount), pair, error.message);

    const table = el('table', 'tck-table');
    table.setAttribute('aria-label', title);
    const head = el('thead');
    const header = el('tr');
    for (const label of ['单位', ...columns]) header.append(el('th', '', label));
    head.append(header);
    const rows = el('tbody');
    const results = units.map((unit) => {
      const row = el('tr');
      const name = el('th', '', unit);
      name.scope = 'row';
      row.append(name);
      const cells = columns.map((column) => {
        const cell = el('td');
        const number = button('tck-number', '', () => copy(number.title));
        cell.append(number);
        row.append(cell);
        return { number, column };
      });
      rows.append(row);
      return { unit, row, cells };
    });
    table.append(head, rows);
    card.append(form, table);
    tabs.get('units').panel.append(card);

    function render() {
      let output;
      try {
        output = calculate(amount.value, select.value);
      } catch (err) {
        error.set(err.message);
        table.hidden = true;
        return;
      }
      error.set('');
      table.hidden = false;
      for (const { unit, row, cells } of results) {
        row.toggleAttribute('data-source', unit === select.value);
        cells.forEach(({ number, column }, i) => {
          const value = output[i][unit];
          number.textContent = displayNumber(value);
          number.title = String(value);
          number.setAttribute('aria-label', `复制${column} ${value} ${unit}`);
        });
      }
    }
    return render;
  }

  const renderBytes = converter('bytes', '字节换算', ['B', 'KB', 'MB', 'GB', 'TB'], 'MB',
    ['二进制 · 1024', '十进制 · 1000'], (value, unit) => {
      const { binary, decimal } = convertBytes(value, unit);
      return [binary, decimal];
    });
  const renderDuration = converter('duration', '时长换算', ['ms', 's', 'min', 'h', 'd'], 'h',
    ['换算结果'], (value, unit) => [convertDuration(value, unit)]);

  function activate(key) {
    active = key;
    for (const [name, { tab, panel }] of tabs) {
      const selected = key === name;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(selected));
      panel.hidden = !selected;
    }
    body.scrollTop = 0;
    if (key === 'time') {
      renderTime();
      if (comparison.open) renderDiff();
    }
    if (key === 'cron') renderCron();
    if (key === 'units') { renderBytes(); renderDuration(); }
  }

  activate(active);
  const releaseStyles = injectTimeStyles(doc);
  root.append(host);
  storage.load().then((state) => {
    if (disposed || edited || !state || typeof state !== 'object') return;
    for (const [key, control] of controls) {
      const value = state[key];
      if (typeof value !== 'string' || value.length > 512) continue;
      if (control.options && !Array.from(control.options).some((option) => option.value === value)) continue;
      control.value = value;
    }
    activate(tabs.has(state.active) ? state.active : active);
  });

  const timer = win.setInterval(() => {
    const now = Date.now();
    if (active === 'time' && currentMs !== null) {
      const next = formatRelative(currentMs, now);
      if (relative.textContent !== next) relative.textContent = next;
    }
    if (active === 'cron' && Math.floor(now / 60_000) !== cronMinute) renderCron();
  }, 1000);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      win.clearInterval(timer);
      win.clearTimeout(toastTimer);
      for (const off of unsubscribe.splice(0)) off();
      host.remove();
      releaseStyles();
    },
  };
}
