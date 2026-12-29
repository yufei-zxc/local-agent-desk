import {
  CYCLE_SIZE, DEFAULT_DURATIONS, TASK_LIMIT, deserializeState, formatDailyReportMarkdown,
  formatRemaining, getDailySummary, getTopTasks, pauseTimer, resetTimer, serializeState, setDurations, skipPhase,
  startTimer, switchMode, tick,
} from './pomodoro-core.mjs';
import { injectPomodoroStyles } from './pomodoro-styles.mjs';

const MODES = { focus: '专注', shortBreak: '短休', longBreak: '长休' };
const STORAGE_KEY = 'pomodoro-focus:v1';
let memorySnapshot = null;
let instanceId = 0;

function createStorage(host, win) {
  const stores = [];
  if (typeof host?.read === 'function' && typeof host.write === 'function') {
    stores.push({ read: () => host.read(STORAGE_KEY), write: value => host.write(STORAGE_KEY, value) });
  }
  stores.push({
    read: () => win.localStorage.getItem(STORAGE_KEY),
    write: value => win.localStorage.setItem(STORAGE_KEY, value),
  }, {
    read: () => memorySnapshot,
    write: value => { memorySnapshot = value; },
  });

  let active = 0;
  function read(i = 0) {
    if (i === stores.length) return null;
    const next = value => value ?? read(i + 1);
    const unavailable = () => {
      if (active === i) active++;
      return read(i + 1);
    };
    try {
      const result = stores[i].read();
      return result?.then ? Promise.resolve(result).then(next, unavailable) : next(result);
    } catch {
      return unavailable();
    }
  }

  // Serialize asynchronous writes; only the newest waiting snapshot matters.
  let writing = false;
  let pending = null;
  async function write(state) {
    pending = serializeState(state);
    if (writing) return;
    writing = true;
    while (pending !== null) {
      const snapshot = pending;
      pending = null;
      try {
        const result = stores[active].write(snapshot);
        if (result?.then) await result;
      } catch {
        active++;
        pending ??= snapshot;
      }
    }
    writing = false;
  }
  return { read, write };
}

async function copyText(api, win, text, signal) {
  try {
    const host = api.clipboard;
    if (typeof host === 'function') {
      if (await api.clipboard(text) !== false) return true;
    } else {
      const write = host?.writeText ?? host?.write ?? host?.copy;
      if (typeof write === 'function' && await write.call(host, text) !== false) return true;
    }
  } catch { /* Try the browser clipboard below. */ }
  if (signal.aborted) return false;
  try {
    return await win.navigator.clipboard.writeText(text) !== false;
  } catch {
    return false;
  }
}

function createChime(win) {
  let context;
  function unlock() {
    try {
      const Audio = win.AudioContext ?? win.webkitAudioContext;
      if (!Audio) return;
      context ??= new Audio();
      if (context.state === 'suspended') context.resume().catch(() => {});
    } catch { /* Audio is optional in embedded drawers. */ }
  }
  function play() {
    try {
      if (context?.state !== 'running') return;
      const tone = context.createOscillator();
      const volume = context.createGain();
      const t = context.currentTime;
      tone.frequency.value = 660;
      volume.gain.setValueAtTime(0, t);
      volume.gain.linearRampToValueAtTime(0.09, t + 0.025);
      volume.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      tone.connect(volume).connect(context.destination);
      tone.start(t);
      tone.stop(t + 0.7);
    } catch { /* The host may have suspended audio. */ }
  }
  function close() {
    try { context?.close().catch(() => {}); } catch { /* Already closed. */ }
  }
  return { unlock, play, close };
}

function createPanel(doc) {
  function add(parent, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    parent?.appendChild(node);
    return node;
  }
  function icon(parent, name) {
    const node = add(parent, 'span', 'pf-icon');
    node.dataset.icon = name;
    node.setAttribute('aria-hidden', 'true');
    return node;
  }
  function button(parent, className, text) {
    const node = add(parent, 'button', className, text);
    node.type = 'button';
    return node;
  }
  function iconButton(parent, name, label) {
    const node = button(parent, 'pf-icon-button');
    node.title = label;
    node.setAttribute('aria-label', label);
    icon(node, name);
    return node;
  }

  const panel = add(null, 'section', 'pf-panel');
  panel.setAttribute('aria-label', '番茄专注');
  const body = add(panel, 'div', 'pf-body');
  const header = add(body, 'header', 'pf-header');
  icon(header, 'tomato');
  add(header, 'h2', 'pf-title', '番茄专注');
  const sound = iconButton(header, 'sound', '完成提示音');
  const settings = iconButton(header, 'settings', '自定义时长');

  const drawer = add(body, 'form', 'pf-drawer');
  drawer.hidden = true;
  drawer.noValidate = true;
  drawer.id = `pf-durations-${++instanceId}`;
  settings.setAttribute('aria-controls', drawer.id);
  settings.setAttribute('aria-expanded', 'false');
  const drawerHeader = add(drawer, 'div', 'pf-row');
  add(drawerHeader, 'h3', 'pf-heading', '自定义时长（分钟）');
  const defaults = button(drawerHeader, 'pf-link', '恢复默认');
  const fields = add(drawer, 'div', 'pf-fields');
  const inputs = {};
  for (const [mode, name] of Object.entries(MODES)) {
    const label = add(fields, 'label', 'pf-field', name);
    const input = add(label, 'input');
    input.type = 'number';
    input.min = '1';
    input.max = '120';
    input.step = '1';
    input.inputMode = 'numeric';
    inputs[mode] = input;
  }
  const drawerFooter = add(drawer, 'div', 'pf-row');
  add(drawerFooter, 'span', 'pf-caption', '1–120 分钟，当前计时不受影响');
  button(drawerFooter, 'pf-save', '保存').type = 'submit';

  const modes = add(body, 'div', 'pf-modes');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '计时模式');
  const modeButtons = {};
  for (const [mode, name] of Object.entries(MODES)) {
    modeButtons[mode] = button(modes, 'pf-mode', name);
  }

  const clock = add(body, 'div', 'pf-clock', '--:--');
  clock.setAttribute('role', 'timer');
  clock.setAttribute('aria-label', '剩余时间');
  const track = add(body, 'div', 'pf-track');
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', '本段计时进度');
  const fill = add(track, 'div', 'pf-fill');
  const cycle = add(body, 'div', 'pf-cycle');
  const markers = Array.from({ length: CYCLE_SIZE }, () => icon(cycle, 'tomato'));
  const count = add(cycle, 'span', 'pf-count');
  const message = add(cycle, 'span', 'pf-message');
  message.setAttribute('role', 'status');

  const taskBox = add(body, 'label', 'pf-task');
  icon(taskBox, 'edit');
  const task = add(taskBox, 'input');
  task.type = 'text';
  task.maxLength = TASK_LIMIT;
  task.autocomplete = 'off';
  task.placeholder = '当前任务（可选）';
  task.setAttribute('aria-label', '当前任务');
  const shortcuts = add(body, 'div', 'pf-shortcuts');
  shortcuts.setAttribute('role', 'group');
  shortcuts.setAttribute('aria-label', '常用任务');
  shortcuts.hidden = true;

  const actions = add(body, 'div', 'pf-actions');
  const reset = iconButton(actions, 'reset', '重置');
  const toggle = button(actions, 'pf-toggle');
  const toggleIcon = icon(toggle, 'play');
  const toggleText = add(toggle, 'span', null, '正在恢复…');
  const skip = iconButton(actions, 'skip', '跳过');

  const summary = add(body, 'section', 'pf-summary');
  const today = add(summary, 'div', 'pf-row pf-today');
  add(today, 'h3', 'pf-heading', '今日统计');
  const date = add(today, 'span', 'pf-caption');
  const copy = button(today, 'pf-link', '复制今日小报');
  const stats = add(summary, 'dl', 'pf-stats');
  const values = ['完成番茄', '专注分钟', '连续天数'].map(label => {
    const item = add(stats, 'div', 'pf-stat');
    add(item, 'dt', 'pf-caption', label);
    return add(item, 'dd', 'pf-value');
  });
  const copyStatus = add(summary, 'div', 'pf-caption pf-copy-status');
  copyStatus.setAttribute('role', 'status');
  const manual = add(summary, 'div', 'pf-manual');
  manual.hidden = true;
  const report = add(manual, 'textarea', 'pf-report');
  report.setAttribute('aria-label', '今日专注小报 Markdown');
  report.readOnly = true;
  report.rows = 7;
  const closeReport = button(manual, 'pf-link', '收起小报');
  add(body, 'h3', 'pf-heading', '最近记录');
  const records = add(body, 'ol', 'pf-records');

  function renderControls(state, finishedMode) {
    const { mode, status, soundEnabled } = state;
    panel.dataset.mode = mode;
    for (const [key, btn] of Object.entries(modeButtons)) {
      btn.setAttribute('aria-pressed', String(key === mode));
    }
    sound.setAttribute('aria-pressed', String(soundEnabled));
    sound.title = soundEnabled ? '关闭提示音' : '开启提示音';
    sound.firstChild.dataset.icon = soundEnabled ? 'sound' : 'muted';
    toggleIcon.dataset.icon = status === 'running' ? 'pause' : 'play';
    toggleText.textContent = status === 'running' ? '暂停' :
      `${status === 'paused' ? '继续' : '开始'}${MODES[mode]}`;

    const full = mode === 'longBreak' && state.completedInCycle === 0 && state.sessions.at(-1)?.mode === 'focus';
    const done = full ? CYCLE_SIZE : state.completedInCycle;
    markers.forEach((marker, i) => marker.classList.toggle('pf-pending', i >= done));
    count.textContent = `${done} / ${CYCLE_SIZE}`;
    if (full && status === 'idle') {
      message.textContent = `完成 ${CYCLE_SIZE} 个番茄，长休一下吧`;
    } else if (mode === 'longBreak') {
      message.textContent = '长休后继续专注';
    } else if (finishedMode === 'focus') {
      message.textContent = '专注完成，短休一下吧';
    } else if (finishedMode) {
      message.textContent = '休息结束，准备专注';
    } else {
      message.textContent = `距长休还有 ${CYCLE_SIZE - done} 次专注`;
    }
  }

  function renderClock(state) {
    const text = formatRemaining(state.remainingMs);
    if (clock.textContent !== text) clock.textContent = text;
    clock.dataset.wide = String(text.length > 5);
    const elapsed = 1 - state.remainingMs / state.durationMs;
    fill.style.transform = `scaleX(${elapsed})`;
    track.setAttribute('aria-valuenow', String(Math.floor(elapsed * 100)));
  }

  function renderSummary(state, nowMs) {
    const now = new Date(nowMs);
    date.textContent = `${now.getMonth() + 1}月${now.getDate()}日  周${'日一二三四五六'[now.getDay()]}`;
    const { completedCount, focusMinutes, streakDays } = getDailySummary(state, nowMs);
    values[0].textContent = completedCount;
    values[1].textContent = focusMinutes;
    values[2].textContent = streakDays;
    const tasks = getTopTasks(state);
    shortcuts.hidden = !tasks.length;
    shortcuts.textContent = '';
    for (const { task, count } of tasks) {
      button(shortcuts, 'pf-chip', task).title = `${task} · 专注 ${count} 次`;
    }
    records.textContent = '';
    if (!state.sessions.length) {
      const empty = add(records, 'li', 'pf-empty');
      icon(empty, 'history');
      add(empty, 'span', null, '完成计时后，记录会显示在这里');
    }
    for (const session of state.sessions.slice(-5).reverse()) {
      const item = add(records, 'li', 'pf-record');
      const focus = session.mode === 'focus';
      icon(item, focus ? 'tomato' : 'cup');
      const name = focus && session.task ? session.task : MODES[session.mode];
      add(item, 'span', 'pf-record-name', name).title = name;
      add(item, 'span', 'pf-caption', `${Math.round(session.durationMs / 60_000)} 分钟`);
      const completed = new Date(session.completedAtMs);
      const time = completed.toTimeString().slice(0, 5);
      const prefix = completed.toDateString() === now.toDateString() ? '' : `${session.date.slice(5)} `;
      add(item, 'time', 'pf-caption', prefix + time).dateTime = completed.toISOString();
    }
  }

  return { panel, modeButtons, task, shortcuts, toggle, skip, reset, sound, settings, drawer, inputs, defaults,
    copy, copyStatus, manual, report, closeReport, renderControls, renderClock, renderSummary };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const releaseStyles = injectPomodoroStyles(doc);
  const ui = createPanel(doc);
  const storage = createStorage(api.storage, win);
  const chime = createChime(win);
  const controller = new win.AbortController();
  const { signal } = controller;
  const listen = (node, type, callback) => node.addEventListener(type, callback, { signal });
  let state;
  let clockTimer;
  let taskTimer;
  let copyTimer;
  let nextMidnight;
  let finishedMode = null;

  function save() {
    win.clearTimeout(taskTimer);
    taskTimer = undefined;
    storage.write(state);
  }
  function flushTask() {
    if (taskTimer !== undefined) save();
  }

  function refresh(action) {
    const now = Date.now();
    const previous = state;
    state = tick(state, now);
    const completed = previous.sessions !== state.sessions;
    if (completed) {
      finishedMode = previous.mode;
      if (state.soundEnabled) chime.play();
    } else if (action) {
      finishedMode = null;
      state = action(state, now);
    }
    if (completed || action) save();
    if (completed || action || !nextMidnight) ui.renderControls(state, finishedMode);
    ui.renderClock(state);

    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    if (completed || nextMidnight !== midnight.getTime()) {
      nextMidnight = midnight.getTime();
      ui.renderSummary(state, now);
    }
    // Wake at the next displayed second or local midnight, even while idle.
    win.clearTimeout(clockTimer);
    const nextSecond = state.status === 'running' ? state.remainingMs % 1000 || 1000 : Infinity;
    clockTimer = win.setTimeout(() => refresh(), Math.min(nextSecond, nextMidnight - now));
    return now;
  }

  function clearReport() {
    win.clearTimeout(copyTimer);
    ui.copyStatus.textContent = '';
    ui.manual.hidden = true;
    ui.report.value = '';
  }

  async function copyReport() {
    const now = refresh();
    const text = formatDailyReportMarkdown(state, now);
    clearReport();
    ui.copy.disabled = true;
    const copied = await copyText(api, win, text, signal);
    if (signal.aborted) return;
    ui.copy.disabled = false;
    const message = copied ? '今日小报已复制' : '无法自动复制，请手动复制下方小报。';
    ui.copyStatus.textContent = message;
    if (copied) {
      copyTimer = win.setTimeout(clearReport, 2500);
    } else {
      ui.report.value = text;
      ui.manual.hidden = false;
      ui.report.focus();
      ui.report.select();
    }
    try { await api.toast?.(message); } catch { /* Inline feedback remains available. */ }
  }

  function closeReport() {
    clearReport();
    ui.copy.focus();
  }

  function fillSettings(durations) {
    for (const [mode, field] of Object.entries(ui.inputs)) field.value = durations[mode];
  }
  function showSettings(open) {
    ui.drawer.hidden = !open;
    ui.settings.setAttribute('aria-expanded', String(open));
    if (open) {
      fillSettings(state.durations);
      ui.inputs.focus.focus();
      ui.inputs.focus.select();
    } else {
      ui.settings.focus();
    }
  }

  function bindControls() {
    for (const [mode, btn] of Object.entries(ui.modeButtons)) {
      listen(btn, 'click', () => {
        if (mode !== state.mode) refresh(current => switchMode(current, mode));
      });
    }
    listen(ui.toggle, 'click', () => {
      const running = state.status === 'running';
      if (!running && state.soundEnabled) chime.unlock();
      refresh(running ? pauseTimer : startTimer);
    });
    listen(ui.reset, 'click', () => refresh(resetTimer));
    listen(ui.skip, 'click', () => refresh(skipPhase));
    listen(ui.task, 'input', () => {
      state = { ...state, task: ui.task.value };
      win.clearTimeout(taskTimer);
      taskTimer = win.setTimeout(save, 250);
    });
    listen(ui.task, 'change', flushTask);
    listen(ui.shortcuts, 'click', event => {
      if (event.target.tagName !== 'BUTTON') return;
      ui.task.value = event.target.textContent;
      state = { ...state, task: ui.task.value };
      save();
      ui.task.focus();
    });
    listen(ui.copy, 'click', copyReport);
    listen(ui.closeReport, 'click', closeReport);
    listen(ui.manual, 'keydown', event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeReport();
      }
    });
    listen(ui.sound, 'click', () => {
      state = { ...state, soundEnabled: !state.soundEnabled };
      if (state.soundEnabled) chime.unlock();
      ui.renderControls(state, finishedMode);
      save();
    });
    listen(ui.settings, 'click', () => showSettings(ui.drawer.hidden));
    listen(ui.defaults, 'click', () => fillSettings(DEFAULT_DURATIONS));
    listen(ui.drawer, 'keydown', event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        showSettings(false);
      }
    });
    listen(ui.drawer, 'submit', event => {
      event.preventDefault();
      const values = Object.fromEntries(Object.entries(ui.inputs).map(([mode, field]) => [mode, field.value]));
      state = setDurations(state, values);
      save();
      refresh();
      showSettings(false);
    });
    listen(doc, 'visibilitychange', () => {
      if (doc.hidden) flushTask();
      else refresh();
    });
    listen(win, 'pagehide', flushTask);
  }

  function initialize(raw) {
    if (signal.aborted) return;
    state = deserializeState(raw);
    ui.task.value = state.task;
    refresh();
    bindControls();
    ui.panel.inert = false;
  }

  root.appendChild(ui.panel);
  const snapshot = storage.read();
  if (snapshot?.then) {
    ui.panel.inert = true;
    snapshot.then(initialize);
  } else {
    initialize(snapshot);
  }

  return {
    dispose() {
      if (signal.aborted) return;
      controller.abort();
      win.clearTimeout(clockTimer);
      win.clearTimeout(copyTimer);
      flushTask();
      chime.close();
      ui.panel.remove();
      releaseStyles();
    },
  };
}
