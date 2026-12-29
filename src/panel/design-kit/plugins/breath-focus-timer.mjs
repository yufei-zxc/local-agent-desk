import {
  BREATH_PRESETS, customRhythmValues, normalizeCustomRhythm,
  createBreathState, startBreath, pauseBreath, resetBreath,
  advanceBreath, recordCompletedCycles, getTodaySummary, getBreathStreak, localDay,
  serializeBreathData, deserializeBreathData,
} from './breath-core.mjs';
import { injectBreathStyles } from './breath-styles.mjs';

const storageKey = 'breath-focus-timer:v1';
const memory = new Map();
let editorId = 0;

function openStorage(api, win) {
  const sources = [() => api.storage, () => win.localStorage, () => memory];
  let index = 0;
  async function access(value) {
    while (index < sources.length) {
      try {
        const store = sources[index]();
        const read = store?.getItem ?? store?.get;
        const write = store?.setItem ?? store?.set;
        if (typeof read === 'function' && typeof write === 'function') {
          return value === undefined
            ? await read.call(store, storageKey)
            : await write.call(store, storageKey, value);
        }
      } catch { /* The host may deny access or reject an async write. */ }
      index++;
    }
  }
  // Serialize asynchronous writes so a slow older snapshot can't win a race.
  let tail = Promise.resolve();
  return {
    async load() { return deserializeBreathData(await access()); },
    save(data) { tail = tail.then(() => access(serializeBreathData(data))); },
  };
}

const paths = {
  box: 'M8 3H6a3 3 0 0 0-3 3v2m13-5h2a3 3 0 0 1 3 3v2M3 16v2a3 3 0 0 0 3 3h2m8 0h2a3 3 0 0 0 3-3v-2 M8 8h8v8H8z',
  relax478: 'M12 17C6 12 9 6 12 3c3 3 6 9 0 14Zm0 3C6 20 2 16 2 9c3 .5 5 1.5 7 4m3 7c6 0 10-4 10-11-3 .5-5 1.5-7 4',
  calm24: 'M3 8h9a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 16h10a3 3 0 1 1-3 3',
  eye20: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  custom: 'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M10 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm8 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  chevron: 'M6 9l6 6 6-6',
  calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M8.5 15l2.5 2.5 4.5-4.5',
  volume: 'M3 9h4l5-4v14l-5-4H3zM16 9a4.5 4.5 0 0 1 0 6m3-9a8.5 8.5 0 0 1 0 12',
  muted: 'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
  moon: 'M21 13.3A9.2 9.2 0 0 1 10.7 3a9.1 9.1 0 1 0 10.3 10.3Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  play: 'M6.5 4.8a1.3 1.3 0 0 1 2-1.1l11 7.2a1.3 1.3 0 0 1 0 2.2l-11 7.2a1.3 1.3 0 0 1-2-1.1Z',
  pause: 'M5.5 4h4v16h-4zM14.5 4h4v16h-4z',
  reset: 'M3.5 10a8.5 8.5 0 1 1 .8 6m-.8-12v6h6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3.5 2',
};

function makeAudio(win) {
  let context;
  function close() {
    try { context?.close().catch(() => {}); } catch { /* Optional audio */ }
    context = undefined;
  }
  function chime(phase) {
    try {
      const Audio = win.AudioContext ?? win.webkitAudioContext;
      if (!Audio) return;
      context ??= new Audio();
      if (context.state === 'suspended') context.resume().catch(() => {});
      const tone = context.createOscillator();
      const level = context.createGain();
      const now = context.currentTime;
      tone.frequency.value = ({ inhale: 523, exhale: 392, completed: 659 })[phase] ?? 440;
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(0.055, now + 0.04);
      level.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
      tone.connect(level);
      level.connect(context.destination);
      tone.start(now);
      tone.stop(now + 1);
    } catch { close(); }
  }
  return { chime, close };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const releaseStyles = injectBreathStyles(doc);
  const storage = openStorage(api, win);
  const audio = makeAudio(win);
  const dark = win.matchMedia?.('(prefers-color-scheme: dark)');
  const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const cleanups = [];
  let disposed = false;
  let frame, tick, midnight;
  let data = deserializeBreathData(null);
  let state = initialState();

  function initialState() {
    const { presetId, targetCycles, customRhythm } = data.settings;
    return createBreathState({ presetId, targetCycles: presetId === 'eye20' ? 1 : targetCycles, customRhythm });
  }

  // Controls are usable even while an asynchronous host is reading storage.
  let pending = [];
  function commit(update) {
    data = update(data);
    if (pending) pending.push(update);
    else storage.save(data);
  }
  function configure(settings) {
    commit(old => ({ ...old, settings: { ...old.settings, ...settings } }));
  }

  function on(target, event, listener) {
    if (!target?.addEventListener) return;
    target.addEventListener(event, listener);
    cleanups.push(() => target.removeEventListener(event, listener));
  }
  function el(tag, name, text) {
    const node = doc.createElement(tag);
    node.className = `bft-${name}`;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function icon(name) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 24 24');
    const shapes = name === 'logo' ? [
      'M12 1C7 6 7 11 12 16c5-5 5-10 0-15Z',
      'M1 8c6 .8 10 6 10.5 12C5 19 1.5 15 1 8Z',
      'M23 8c-6 .8-10 6-10.5 12C19 19 22.5 15 23 8Z',
    ] : [paths[name]];
    for (const shape of shapes) {
      const path = doc.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', shape);
      svg.append(path);
    }
    return svg;
  }
  function button(name, label, action) {
    const node = el('button', name);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    on(node, 'click', action);
    return node;
  }
  function group(name, label) {
    const node = el('div', name);
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', label);
    return node;
  }

  const app = el('section', 'app');
  app.setAttribute('aria-label', '呼吸引导与护眼微休息');
  app.lang = 'zh-CN';
  const header = el('header', 'header');
  const title = el('h2', 'title');
  title.append(icon('logo'), '呼吸时光');
  const sound = button('sound', '提示音', () => {
    configure({ sound: !data.settings.sound });
    if (data.settings.sound) audio.chime('inhale');
    else audio.close();
    renderHeader();
  });
  sound.setAttribute('role', 'switch');
  const theme = button('theme', '切换主题', () => {
    configure({ theme: isDark() ? 'light' : 'dark' });
    renderHeader();
  });
  header.append(title, sound, theme);

  const panel = el('div', 'panel');
  const presets = group('presets', '选择节奏');
  const presetButtons = new Map();
  for (const { id, label, pattern } of Object.values(BREATH_PRESETS)) {
    const option = button('preset', `${label} ${pattern}`, () => {
      showEditor(false);
      if (id !== state.presetId) select({ presetId: id });
    });
    const copy = el('span', 'preset-copy');
    copy.append(el('span', 'preset-name', label), el('span', 'pattern', pattern));
    option.append(icon(id), copy);
    presets.append(option);
    presetButtons.set(id, option);
  }

  const editor = group('editor', '自定义呼吸节奏');
  editor.id = `bft-editor-${++editorId}`;
  const custom = button('preset bft-custom', '自定义呼吸节奏', () => showEditor(editor.hidden));
  custom.setAttribute('aria-controls', editor.id);
  const customCopy = el('span', 'preset-copy');
  const customName = el('span', 'preset-name', '自定义');
  const customLength = el('span', 'pattern');
  customName.append(icon('chevron'));
  customCopy.append(customName, customLength);
  custom.append(icon('custom'), customCopy);
  presets.append(custom);
  presetButtons.set('custom', custom);

  const fields = {};
  for (const { id, label } of BREATH_PRESETS.box.phases) {
    const field = el('label', 'field', label);
    const input = el('input', 'seconds');
    input.name = id;
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = id === 'inhale' || id === 'exhale' ? '1' : '0';
    input.max = '30';
    input.step = '1';
    input.setAttribute('aria-label', `${label}秒数`);
    field.append(input, el('span', 'suffix', '秒'));
    editor.append(field);
    fields[id] = input;
  }
  const apply = button('apply', '应用节奏', applyRhythm);
  apply.textContent = '应用节奏';
  editor.append(apply);
  on(editor, 'keydown', event => {
    if (event.key === 'Escape') {
      showEditor(false);
      custom.focus();
    } else if (event.key === 'Enter' && event.target !== apply) {
      event.preventDefault();
      applyRhythm();
    }
  });
  function showEditor(open) {
    editor.hidden = !open;
    custom.setAttribute('aria-expanded', String(open));
    if (open) {
      for (const [id, input] of Object.entries(fields)) input.value = data.settings.customRhythm[id];
    }
  }
  function applyRhythm() {
    const values = {};
    for (const [id, input] of Object.entries(fields)) values[id] = input.valueAsNumber;
    select({ presetId: 'custom', customRhythm: customRhythmValues(values) });
    showEditor(false);
    custom.focus();
  }
  showEditor(false);

  const scene = el('div', 'scene');
  const dial = el('div', 'dial');
  const halo = el('div', 'halo');
  const hand = el('div', 'hand');
  const phase = el('div', 'phase');
  const counter = el('div', 'counter');
  const number = el('span', 'number');
  const unit = el('span', 'unit', '秒');
  const round = el('div', 'round');
  counter.setAttribute('role', 'timer');
  counter.append(number, unit);
  dial.append(halo, hand, phase, counter, round);
  scene.append(dial);
  const legend = el('div', 'legend');
  const announcement = el('div', 'announcement');
  announcement.setAttribute('role', 'status');

  const goalRow = el('div', 'goal-row');
  const goals = group('goals', '循环目标');
  const goalButtons = new Map();
  for (const n of [3, 5, 10, 0]) {
    const label = n ? `${n} 轮` : '自由';
    const option = button('goal', label, () => {
      if (state.targetCycles !== n) select({ targetCycles: n });
    });
    option.textContent = label;
    goals.append(option);
    goalButtons.set(n, option);
  }
  goalRow.append(el('span', 'goal-label', '循环目标'), goals);
  const eyeTip = el('div', 'eye-tip');
  eyeTip.append(icon('clock'), '每用眼 20 分钟，远眺 20 秒');

  const actions = el('div', 'actions');
  const primary = button('primary', '开始呼吸', () => {
    const now = Date.now();
    if (state.status === 'running') {
      transition(pauseBreath(state, now));
    } else {
      if (pending) configure({ presetId: state.presetId, targetCycles: data.settings.targetCycles });
      transition(startBreath(state, now));
    }
    schedule();
  });
  const reset = button('reset', '重置', () => {
    settle();
    transition(resetBreath(state));
    schedule();
  });
  reset.append(icon('reset'), '重置');
  actions.append(primary, reset);
  panel.append(presets, editor, scene, legend, goalRow, eyeTip, actions, announcement);

  const stats = el('div', 'stats');
  const streak = el('span', 'streak');
  const streakText = el('span', 'streak-text');
  streak.title = '每天完成至少一轮呼吸或一次护眼休息即可打卡';
  streak.append(icon('calendar'), streakText);
  function statistic(kind, symbol, label, suffix) {
    const card = el('div', `stat bft-${kind}`);
    const badge = el('div', 'badge');
    badge.append(icon(symbol));
    const copy = el('div', 'stat-copy');
    const value = el('strong', 'stat-count', '0');
    copy.append(el('div', 'stat-label', label), value, ` ${suffix}`);
    card.append(badge, copy);
    if (kind === 'breaths') card.append(streak);
    stats.append(card);
    return value;
  }
  const breathCount = statistic('breaths', 'calm24', '今日呼吸', '轮');
  const eyeCount = statistic('eyes', 'eye20', '今日护眼', '次');
  app.append(header, panel, stats);
  root.append(app);

  function isDark() {
    return data.settings.theme === 'auto' ? !!dark?.matches : data.settings.theme === 'dark';
  }
  function renderHeader() {
    const night = isDark();
    app.dataset.theme = night ? 'dark' : 'light';
    const enabled = data.settings.sound;
    sound.setAttribute('aria-checked', String(enabled));
    sound.replaceChildren(icon(enabled ? 'volume' : 'muted'), '提示音', el('span', 'switch'));
    theme.title = night ? '切换浅色主题' : '切换深色主题';
    theme.setAttribute('aria-label', theme.title);
    theme.replaceChildren(icon(night ? 'sun' : 'moon'));
  }
  function renderStats() {
    const now = Date.now();
    const today = getTodaySummary(data, now);
    breathCount.textContent = today.breathCycles;
    eyeCount.textContent = today.eyeBreaks;
    streakText.textContent = `连续打卡 ${getBreathStreak(data, localDay(now))} 天`;
  }
  function renderMode() {
    const eye = state.presetId === 'eye20';
    const { cycleSeconds } = normalizeCustomRhythm(data.settings.customRhythm);
    customLength.textContent = `${cycleSeconds} 秒/轮`;
    for (const [id, node] of presetButtons) node.setAttribute('aria-pressed', String(id === state.presetId));
    for (const [n, node] of goalButtons) node.setAttribute('aria-pressed', String(n === state.targetCycles));
    goalRow.hidden = eye;
    eyeTip.hidden = !eye;
    legend.replaceChildren();
    if (eye) {
      legend.textContent = '看向 20 英尺（约 6 米）外的景物';
    } else {
      for (const step of state.rhythm.phases) {
        const item = el('span', 'step', `${step.label} ${step.seconds}s`);
        legend.append(item);
      }
    }
    renderStatus();
    renderMotion();
  }
  function renderStatus() {
    const { status, targetCycles, completedCycles, presetId, phaseLabel } = state;
    const eye = presetId === 'eye20';
    const done = status === 'completed';
    const running = status === 'running';
    const action = running ? '暂停' : status === 'paused' ? '继续' : done ? '再来一次' : eye ? '开始远眺' : '开始呼吸';
    primary.replaceChildren(icon(running ? 'pause' : 'play'), action);
    primary.setAttribute('aria-label', action);
    for (const node of goalButtons.values()) node.disabled = running || status === 'paused';
    phase.textContent = done ? '已完成' : phaseLabel;
    number.textContent = done ? completedCycles : state.remainingSeconds;
    unit.textContent = done ? (eye ? '次' : '轮') : '秒';
    const progress = `第 ${completedCycles + 1}${targetCycles ? ` / ${targetCycles}` : ''} 轮`;
    round.textContent = done ? '练习结束' : status === 'paused' ? '已暂停' : eye ? '放松双眼' : progress;
    announcement.textContent = done ? '练习已完成' : `${round.textContent}，${phaseLabel} ${state.remainingSeconds} 秒`;
    for (let i = 0; i < legend.children.length; i++) {
      legend.children[i].classList.toggle('is-current', !done && i === state.phaseIndex);
    }
  }
  function renderMotion() {
    if (reduced?.matches) return;
    const { phase, phaseProgress, cycleProgress, status } = state;
    const ease = (1 - Math.cos(Math.PI * phaseProgress)) / 2;
    let expansion = 0.5;
    if (status === 'running' || status === 'paused') {
      if (phase === 'inhale') expansion = ease;
      if (phase === 'exhale') expansion = 1 - ease;
      if (phase === 'hold') expansion = 1;
      if (phase === 'rest') expansion = 0;
    }
    halo.style.transform = `scale(${0.86 + expansion * 0.22})`;
    halo.style.opacity = String(0.74 + expansion * 0.26);
    hand.style.transform = `rotate(${cycleProgress}turn)`;
  }

  function transition(next, audible = true) {
    const prev = state;
    state = next;
    if (next.completedCycles > prev.completedCycles) {
      commit(old => recordCompletedCycles(old, prev, next));
      renderStats();
    }
    if (prev.status !== next.status || prev.phase !== next.phase || prev.completedCycles !== next.completedCycles) {
      renderStatus();
      if (audible && data.settings.sound && !doc.hidden && ['running', 'completed'].includes(next.status)) {
        audio.chime(next.status === 'completed' ? 'completed' : next.phase);
      }
    } else if (prev.remainingSeconds !== next.remainingSeconds) {
      number.textContent = next.remainingSeconds;
    }
    renderMotion();
  }
  function settle() {
    transition(advanceBreath(state, Date.now()), false);
  }
  function select(settings) {
    settle();
    configure(settings);
    state = initialState();
    renderMode();
    schedule();
  }
  function cancelTick() {
    if (frame != null) win.cancelAnimationFrame(frame);
    if (tick != null) win.clearTimeout(tick);
    frame = tick = undefined;
  }
  function refresh() {
    frame = tick = undefined;
    transition(advanceBreath(state, Date.now()));
    schedule();
  }
  function schedule() {
    cancelTick();
    if (disposed || doc.hidden || state.status !== 'running') return;
    if (reduced?.matches || !win.requestAnimationFrame) {
      tick = win.setTimeout(refresh, 1000 - (state.elapsedMs % 1000));
    } else {
      frame = win.requestAnimationFrame(refresh);
    }
  }
  function syncClock() {
    settle();
    renderStats();
    schedule();
    win.clearTimeout(midnight);
    const now = Date.now();
    const tomorrow = new Date(now);
    tomorrow.setHours(24, 0, 0, 0);
    midnight = win.setTimeout(syncClock, tomorrow.getTime() - now);
  }

  on(doc, 'visibilitychange', syncClock);
  on(win, 'pageshow', syncClock);
  on(reduced, 'change', syncClock);
  on(dark, 'change', renderHeader);
  renderHeader();
  renderMode();
  syncClock();
  storage.load().then(saved => {
    data = pending.reduce((value, update) => update(value), saved);
    if (pending.length) storage.save(data);
    pending = null;
    if (disposed) return;
    if (state.status === 'idle') state = initialState();
    renderHeader();
    renderMode();
    renderStats();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      settle();
      cancelTick();
      win.clearTimeout(midnight);
      for (const remove of cleanups) remove();
      audio.close();
      app.remove();
      releaseStyles();
    },
  };
}
