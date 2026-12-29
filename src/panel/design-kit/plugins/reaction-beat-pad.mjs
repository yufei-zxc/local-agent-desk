import {
  TEMPO_PRESETS, bpmToIntervalMs, calculateBpmFromTaps, computeReactionStats, createReactionRound,
  deserializeRhythmStats, evaluateBeatOffset, formatBeatTrend, recordBeatResult, recordTrialResult,
  serializeRhythmStats, summarizeBeatSession,
} from './rhythm-core.mjs';
import { injectRhythmStyles } from './rhythm-styles.mjs';

const STORAGE_KEY = 'reaction-beat-pad:stats:v1';
const memory = new Map();
const sliderBpm = bpm => Math.min(200, Math.max(40, Math.round(bpm)));
const best = (a, b) => a == null ? b : b == null ? a : Math.min(a, b);
const displayMs = ms => ms == null ? '—' : String(Math.round(ms));
let instanceId = 0;

function createStorage(api, view) {
  // Accessing the localStorage property itself can throw in a sandboxed frame.
  const sources = [() => api.storage, () => view.localStorage, () => memory];
  let writer = 0;
  return {
    async read() {
      for (const source of sources) {
        try {
          const store = source();
          const get = store?.get ?? store?.getItem;
          if (!get) continue;
          const value = await get.call(store, STORAGE_KEY);
          if (value != null) return deserializeRhythmStats(value);
        } catch { /* Try the next available store. */ }
      }
      return deserializeRhythmStats(null);
    },
    async write(json) {
      for (; writer < sources.length; writer++) {
        try {
          const store = sources[writer]();
          const set = store?.set ?? store?.setItem;
          if (!set) continue;
          await set.call(store, STORAGE_KEY, json);
          return;
        } catch { /* A denied or full store should not interrupt a session. */ }
      }
    },
  };
}

const paths = {
  wave: 'M2 12h3l2-6 3 13 4-16 3 14 2-5h3',
  bolt: 'M13.7 2 4 13.5h6.8L9.9 22 20 10.2h-7.2L13.7 2Z',
  metro: 'M9.8 3h4.4l4.6 18H5.2L9.8 3ZM12 16l8.5-11M8.5 16h7',
  chart: 'M4 20V11M10 20V4M16 20v-7M22 20V8',
  trophy: 'M7 3h10v6a5 5 0 0 1-10 0V3ZM7 5H3v2a5 5 0 0 0 5 5m9-7h4v2a5 5 0 0 1-5 5M12 14v4m-4 3h8m-6 0 2-3 2 3',
  reset: 'M3.5 4v5h5m-5 0a9 9 0 1 1 1 8',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3.5 2',
  check: 'm4 12 5 5L20 6',
  tap: 'M8.5 12V5a2 2 0 0 1 4 0v6-2a2 2 0 0 1 4 0v2a2 2 0 0 1 4 0v4q0 6-6 6h-2q-3 0-5-2l-4-5a2 2 0 0 1 3-2.6l2 1.6Z',
  play: 'M6 4v16l14-8Z',
  pause: 'M6 4h4v16H6ZM14 4h4v16h-4Z',
  mute: 'M3 9h4l5-4v14l-5-4H3ZM16 10l5 5m0-5-5 5',
  sound: 'M3 9h4l5-4v14l-5-4H3ZM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  sliders: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
};

function elements(doc) {
  function el(tag, cls, ...children) {
    const node = doc.createElement(tag);
    node.className = cls;
    node.append(...children);
    return node;
  }
  const span = (cls, ...children) => el('span', cls, ...children);
  const box = (cls, ...children) => el('div', cls, ...children);
  function button(cls, ...children) {
    const node = el('button', cls, ...children);
    node.type = 'button';
    return node;
  }
  function graphic(cls, viewBox, d, solid = false) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('class', cls);
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', solid ? 'currentColor' : 'none');
    svg.append(path);
    return svg;
  }
  const icon = name => graphic('rbp-icon', '0 0 24 24', paths[name], ['play', 'pause'].includes(name));
  function waveform() {
    // Taper two banks of strokes around the central control, in a single SVG path.
    let d = '';
    for (let x = 0; x < 400; x += 8) {
      const peak = (center, width) => Math.exp(-(((x - center) / width) ** 2));
      const envelope = 6 + 36 * peak(66, 33) + 67 * peak(192, 46) + 26 * peak(300, 26);
      const h = Math.round(envelope * (0.72 + 0.19 * Math.cos(x) + 0.17 * Math.sin(x * 0.3)));
      for (const pos of [x, 1000 - x]) d += `M${pos} ${90 - h}v${2 * h}`;
    }
    const wave = graphic('rbp-wave', '0 0 1000 180', d);
    wave.setAttribute('preserveAspectRatio', 'none');
    return wave;
  }
  return { el, span, box, button, icon, waveform };
}

function reactionView({ el, span, box, button, icon, waveform }, count) {
  const status = span('rbp-status');
  const current = span('rbp-current');
  const steps = Array.from({ length: count }, () => span('rbp-step'));
  const orb = span('rbp-orb');
  const title = span('rbp-action');
  const hint = span('rbp-hint');
  const pad = button('rbp-stage rbp-pad', waveform(),
    span('rbp-stage-bar', status, span('rbp-progress', current, span('rbp-steps', ...steps))),
    orb, title, hint);
  pad.setAttribute('aria-live', 'polite');

  const reset = button('rbp-reset', icon('reset'), '重置');
  const values = steps.map(() => span('rbp-trial-value'));
  const trials = values.map((value, i) =>
    box('rbp-trial', span('rbp-caption', `第 ${i + 1} 轮`), value));
  const records = box('rbp-card',
    box('rbp-card-head', el('h3', 'rbp-heading', icon('chart'), '测试记录', span('rbp-unit', 'ms')), reset),
    box('rbp-trials', ...trials));
  const avg = span('rbp-number');
  const single = span('rbp-number');
  const metric = (label, value) => box('rbp-metric', span('rbp-caption', label),
    box('rbp-measure', value, span('rbp-unit', 'ms')));
  const history = box('rbp-card',
    box('rbp-card-head', el('h3', 'rbp-heading', icon('trophy'), '历史最佳')),
    box('rbp-metrics', metric('最佳平均', avg), metric('最快单次', single)));
  const panel = box('rbp-panel', pad, box('rbp-cards', records, history));
  return { panel, pad, orb, title, hint, status, current, steps, trials, values, avg, single, reset };
}

function tempoView({ el, span, box, button, icon, waveform }) {
  const status = span('rbp-status', '节拍就绪');
  const sound = button('rbp-sound', icon('mute'), '已静音');
  sound.setAttribute('aria-label', '节拍声音');
  sound.setAttribute('aria-pressed', 'false');
  const bpm = span('rbp-bpm');
  const dots = Array.from({ length: 4 }, () => span('rbp-dot'));
  const feedback = span('rbp-feedback');
  feedback.setAttribute('role', 'status');
  const play = button('rbp-play', icon('play'), '开始节拍');
  const follow = button('rbp-follow', icon('tap'), '跟拍', el('kbd', 'rbp-key', '空格键'));
  follow.disabled = true;
  const accuracy = span('rbp-accuracy');
  const avgOffset = span('rbp-avg-offset');
  const trend = span('rbp-trend');
  const clear = button('rbp-clear', icon('reset'), '清零统计');
  const badge = (label, value) => span('rbp-badge', label, value);
  const session = box('rbp-session', badge('准确度', accuracy), badge('平均偏差', avgOffset),
    badge('倾向', trend), clear);
  session.setAttribute('role', 'group');
  session.setAttribute('aria-label', '本轮跟拍统计');
  const stage = box('rbp-stage rbp-tempo', waveform(), box('rbp-stage-bar', status, sound),
    box('rbp-tempo-value', bpm, span('rbp-bpm-unit', 'BPM')),
    box('rbp-dots', ...dots), feedback, box('rbp-buttons', play, follow), session);

  const slider = el('input', 'rbp-slider');
  slider.type = 'range';
  slider.min = '40';
  slider.max = '200';
  slider.setAttribute('aria-label', '节拍速度 BPM');
  const meters = [2, 3, 4].map(n => button('rbp-meter', `${n}/4`));
  const group = box('rbp-meters', ...meters);
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', '拍号');
  const presets = TEMPO_PRESETS.map(({ id, label, bpm, scene }) => {
    const preset = button('rbp-preset', span('rbp-preset-name', `${label} ${bpm}`), span('rbp-scene', scene));
    preset.dataset.preset = id;
    preset.setAttribute('aria-label', `${label} ${bpm} BPM，${scene}`);
    return preset;
  });
  const presetGroup = box('rbp-presets', ...presets);
  presetGroup.setAttribute('role', 'group');
  presetGroup.setAttribute('aria-label', '曲速预设');
  const settings = box('rbp-card rbp-settings',
    box('rbp-card-head', el('h3', 'rbp-heading', icon('sliders'), '节拍设置'), group),
    box('rbp-speed', span('rbp-caption', '40'), slider, span('rbp-caption', '200')), presetGroup);
  const tapResult = span('rbp-caption', '连续轻点，测出你的 BPM');
  tapResult.setAttribute('role', 'status');
  const tap = button('rbp-card rbp-tap', span('rbp-tap-icon', icon('tap')),
    span('rbp-heading', 'Tap Tempo'), tapResult);
  const panel = box('rbp-panel', stage, box('rbp-cards', settings, tap));
  return {
    panel, status, bpm, dots, feedback, sound, play, follow, slider, meters, presets, tap, tapResult,
    accuracy, avgOffset, trend, clear,
  };
}

function createView(doc) {
  const kit = elements(doc);
  const { el, box, span, icon, button } = kit;
  const id = `rbp-${++instanceId}`;
  const reaction = reactionView(kit, 5);
  const tempo = tempoView(kit);
  const panels = [reaction.panel, tempo.panel];
  const tabs = [button('rbp-tab', icon('bolt'), '反应测速'), button('rbp-tab', icon('metro'), '节拍与测速')];
  const tabList = box('rbp-tabs', ...tabs);
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', '模式');
  tabs.forEach((tab, i) => {
    tab.id = `${id}-tab-${i}`;
    panels[i].id = `${id}-panel-${i}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panels[i].id);
    panels[i].setAttribute('role', 'tabpanel');
    panels[i].setAttribute('aria-labelledby', tab.id);
  });
  const brand = box('rbp-brand', span('rbp-logo', icon('wave')),
    box('rbp-name', el('h2', 'rbp-title', '反应与节拍'), span('rbp-subtitle', 'Reaction Beat Pad')));
  const widget = el('section', 'rbp', box('rbp-frame', box('rbp-header', brand, tabList), ...panels));
  widget.tabIndex = 0;
  widget.setAttribute('aria-label', '反应与节拍');
  return { widget, tabs, panels, reaction, tempo, kit };
}

function setupReaction(ui, { kit, on, onPress, now, stats, save, toast }) {
  let round = createReactionRound(ui.trials.length);
  let phase, timer, startedAt;
  const space = kit.el('kbd', 'rbp-key', '空格键');

  function showHistory() {
    ui.avg.textContent = displayMs(stats.bestAvgMs);
    ui.single.textContent = displayMs(stats.bestSingleMs);
  }

  function show(next, status, symbol, title, ...hint) {
    phase = next;
    ui.pad.dataset.phase = phase;
    ui.status.textContent = status;
    ui.orb.replaceChildren(kit.icon(symbol));
    ui.title.textContent = title;
    ui.hint.replaceChildren(...hint);
    const n = round.samples.length;
    ui.current.textContent = `第 ${Math.min(n + 1, round.totalTrials)} / ${round.totalTrials} 轮`;
    ui.reset.disabled = phase === 'ready' && !n;
    ui.trials.forEach((trial, i) => {
      trial.dataset.state = ui.steps[i].dataset.state = i < n ? 'done' : i === n ? 'current' : 'next';
      ui.values[i].textContent = displayMs(round.samples[i]);
    });
  }

  function ready() {
    show('ready', '准备就绪', 'bolt', round.samples.length ? '继续测试' : '开始测试',
      '开始后，等面板变绿再点击或按', space);
  }

  function cancel() {
    if (phase === 'waiting' || phase === 'go') {
      clearTimeout(timer);
      ready();
    }
  }

  function activate() {
    if (phase === 'waiting') {
      clearTimeout(timer);
      round = recordTrialResult(round, null, true);
      show('early', '抢跑不计成绩', 'reset', '早了一点', '点击或按', space, '重试本轮');
      return;
    }
    if (phase !== 'go') {
      if (round.completed) round = createReactionRound(round.totalTrials);
      show('waiting', '等待信号', 'clock', '等待变绿…', '先别按，放松手指');
      timer = setTimeout(() => {
        show('go', '信号已到', 'bolt', '现在点击！', '点击面板或按', space);
        startedAt = now();
      }, 1500 + Math.random() * 2500);
      return;
    }

    const elapsed = now() - startedAt;
    round = recordTrialResult(round, elapsed);
    stats.bestSingleMs = best(stats.bestSingleMs, elapsed);
    if (round.completed) {
      const { avgMs, medianMs, rating } = computeReactionStats(round.samples);
      const improved = stats.bestAvgMs == null || avgMs < stats.bestAvgMs;
      stats.bestAvgMs = best(stats.bestAvgMs, avgMs);
      show('done', '已完成 · 点击再测', 'trophy', `平均 ${displayMs(avgMs)} ms`,
        `中位数 ${displayMs(medianMs)} ms · 评级 ${rating}`);
      if (improved) toast(`新的最佳平均成绩：${displayMs(avgMs)} ms`);
    } else {
      show('result', '已记录', 'check', `${displayMs(elapsed)} ms`, '点击或按', space, '开始下一轮');
    }
    showHistory();
    save();
  }

  onPress(ui.pad, activate);
  on(ui.reset, 'click', () => {
    clearTimeout(timer);
    round = createReactionRound(round.totalTrials);
    ready();
    ui.pad.focus();
  });
  ready();
  showHistory();
  return { activate, cancel, showHistory };
}

function setupSound(button, { view, kit, on, toast }) {
  let context, enabled = false, disposed = false;

  function setEnabled(value) {
    enabled = value;
    button.setAttribute('aria-pressed', String(value));
    button.replaceChildren(kit.icon(value ? 'sound' : 'mute'), value ? '声音开' : '已静音');
  }

  function unavailable() {
    if (disposed) return;
    setEnabled(false);
    button.disabled = true;
    button.replaceChildren(kit.icon('mute'), '声音不可用');
    toast('当前环境无法播放声音，仍可使用视觉节拍');
  }

  on(button, 'click', async () => {
    if (enabled) return setEnabled(false);
    try {
      const AudioContext = view.AudioContext ?? view.webkitAudioContext;
      context ??= new AudioContext();
      setEnabled(true);
      if (context.state === 'suspended') await context.resume();
    } catch { unavailable(); }
  });

  return {
    tick(accent) {
      if (!enabled) return;
      try {
        const time = context.currentTime;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = accent ? 1200 : 850;
        gain.gain.setValueAtTime(0.08, time);
        gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(time);
        oscillator.stop(time + 0.04);
      } catch { unavailable(); }
    },
    dispose() {
      disposed = true;
      context?.close?.()?.catch(() => {});
    },
  };
}

function setupTempo(ui, services) {
  const { kit, on, onPress, now, stats, save } = services;
  const sound = setupSound(ui.sound, services);
  let meter = 4, origin = null, timer, taps = [];
  let interval = bpmToIntervalMs(stats.bpm), beat = 0;
  let session = summarizeBeatSession([]);

  function showSession() {
    const { total, perfectCount, goodCount, accuracyPercent, avgAbsOffsetMs, meanSignedOffsetMs } = session;
    ui.accuracy.textContent = `${Math.round(accuracyPercent)}%`;
    ui.accuracy.title = `共 ${total} 次 · 完美 ${perfectCount} 次 · 不错 ${goodCount} 次`;
    ui.avgOffset.textContent = `${displayMs(avgAbsOffsetMs)} ms`;
    ui.trend.textContent = total ? formatBeatTrend(meanSignedOffsetMs) : '等待跟拍';
    ui.clear.disabled = total === 0;
  }

  function clearSession() {
    session = summarizeBeatSession([]);
    showSession();
    if (origin != null) ui.feedback.textContent = '跟着亮起的圆点轻点，查看偏差';
  }

  function showDots() {
    ui.dots.forEach((dot, i) => {
      dot.hidden = i >= meter;
      dot.dataset.active = String(origin != null && i === beat % meter);
    });
  }

  function schedule() {
    const delay = origin + (beat + 1) * interval - now();
    timer = setTimeout(pulse, Math.max(0, Math.ceil(delay)));
  }

  function pulse() {
    // Anchor to the first beat, skipping missed beats instead of accumulating timer drift.
    beat = Math.max(beat + 1, Math.floor((now() - origin) / interval));
    showDots();
    sound.tick(beat % meter === 0);
    schedule();
  }

  function start() {
    origin = now();
    beat = -1;
    clearSession();
    ui.status.textContent = '节拍进行中';
    ui.play.replaceChildren(kit.icon('pause'), '停止节拍');
    ui.follow.disabled = false;
    pulse();
  }

  function stop() {
    clearTimeout(timer);
    origin = null;
    ui.status.textContent = '节拍就绪';
    ui.feedback.textContent = '启动节拍后，点击跟拍或按空格键';
    ui.play.replaceChildren(kit.icon('play'), '开始节拍');
    ui.follow.disabled = true;
    showDots();
  }

  function follow() {
    if (origin == null) return;
    const time = now();
    const nearest = origin + Math.round((time - origin) / interval) * interval;
    const result = evaluateBeatOffset(time, nearest, interval);
    session = recordBeatResult(session, result);
    showSession();
    const { offsetMs, judgment } = result;
    const labels = { perfect: '完美', good: '不错', early: '偏早', late: '偏晚' };
    const ms = Math.round(offsetMs);
    const timing = ms === 0 ? '正中节拍' : `${ms < 0 ? '提前' : '滞后'} ${Math.abs(ms)} ms`;
    ui.feedback.textContent = `${labels[judgment]} · ${timing}`;
  }

  function sync() {
    // Change the length of the beat without replaying its attack on every slider event.
    const previous = interval;
    interval = bpmToIntervalMs(stats.bpm);
    if (origin != null && previous !== interval) {
      const time = now();
      origin = time - (time - origin) / previous * interval;
      clearTimeout(timer);
      schedule();
    }
    ui.bpm.textContent = String(stats.bpm);
    ui.slider.value = String(stats.bpm);
    ui.slider.style.setProperty('--rbp-fill', `${(stats.bpm - 40) / 1.6}%`);
    ui.meters.forEach((button, i) => button.setAttribute('aria-pressed', String(i + 2 === meter)));
    ui.presets.forEach((button, i) => button.setAttribute('aria-pressed', String(TEMPO_PRESETS[i].bpm === stats.bpm)));
    showDots();
  }

  function changeBpm(value) {
    stats.bpm = sliderBpm(value);
    sync();
    save(true);
  }

  function setManualBpm(value) {
    taps = [];
    ui.tapResult.textContent = '连续轻点，测出你的 BPM';
    changeBpm(value);
  }

  function tap() {
    const time = now();
    if (taps.length && time - taps.at(-1) > 3000) taps = [];
    taps.push(time);
    taps = taps.slice(-12);
    const estimate = calculateBpmFromTaps(taps);
    if (estimate == null) {
      ui.tapResult.textContent = '再点一次计算 BPM';
      return;
    }
    changeBpm(estimate);
    const detail = stats.bpm === estimate ? `${taps.length} 次轻点` : `已设为 ${stats.bpm}`;
    ui.tapResult.textContent = `${estimate} BPM · ${detail}`;
  }

  on(ui.play, 'click', () => {
    if (origin != null) return stop();
    start();
    ui.follow.focus({ preventScroll: true });
  });
  onPress(ui.follow, follow);
  onPress(ui.tap, tap);
  on(ui.clear, 'click', () => {
    clearSession();
    (origin == null ? ui.play : ui.follow).focus({ preventScroll: true });
  });
  on(ui.slider, 'input', () => setManualBpm(Number(ui.slider.value)));
  ui.presets.forEach((button, i) => on(button, 'click', () => setManualBpm(TEMPO_PRESETS[i].bpm)));
  ui.meters.forEach((button, i) => on(button, 'click', () => {
    meter = i + 2;
    sync();
  }));
  sync();
  showSession();
  stop();
  return {
    sync, stop, tap,
    activate: () => origin == null ? start() : follow(),
    dispose() { clearTimeout(timer); sound.dispose(); },
  };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const ui = createView(doc);
  const { widget, tabs, panels } = ui;
  const storage = createStorage(api, view);
  const stats = deserializeRhythmStats(null);
  const removers = [];
  let disposed = false, bpmEdited = false, composing = false;
  let activeTab = 0;

  function on(target, type, listener) {
    target.addEventListener(type, listener);
    removers.push(() => target.removeEventListener(type, listener));
  }

  function onPress(button, action) {
    if (!view.PointerEvent) return on(button, 'click', action);
    // Measure at contact, not release. Keyboard and assistive clicks have detail zero.
    on(button, 'pointerdown', event => {
      if (button.disabled || event.button !== 0 || !event.isPrimary) return;
      button.focus({ preventScroll: true });
      action();
    });
    on(button, 'click', event => { if (!event.detail) action(); });
  }

  // Host storage may be asynchronous. Merge early interactions before the first write,
  // and serialize writes so a slower response can't overwrite a newer record.
  let pending = storage.read().then(stored => {
    stats.bestAvgMs = best(stats.bestAvgMs, stored.bestAvgMs);
    stats.bestSingleMs = best(stats.bestSingleMs, stored.bestSingleMs);
    if (!bpmEdited) stats.bpm = sliderBpm(stored.bpm);
    if (!disposed) {
      reaction.showHistory();
      tempo.sync();
    }
  });
  let queued = false;
  function save(edited = false) {
    bpmEdited ||= edited;
    if (queued) return;
    queued = true;
    pending = pending.then(() => {
      queued = false;
      return storage.write(serializeRhythmStats(stats));
    });
  }

  const services = {
    kit: ui.kit, on, onPress, view, stats, save,
    now: () => (view.performance ?? globalThis.performance).now(),
    toast: message => api.toast?.(message),
  };
  const reaction = setupReaction(ui.reaction, services);
  const tempo = setupTempo(ui.tempo, services);

  function select(index) {
    if (index !== activeTab) {
      if (activeTab === 0) reaction.cancel();
      else tempo.stop();
      activeTab = index;
    }
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
  }
  tabs.forEach((tab, i) => {
    on(tab, 'click', () => select(i));
    on(tab, 'keydown', event => {
      if (event.isComposing || composing || event.keyCode === 229) return;
      const next = { Home: 0, End: 1, ArrowLeft: 1 - i, ArrowRight: 1 - i }[event.key];
      if (typeof next !== 'number') return;
      event.preventDefault();
      select(next);
      tabs[next].focus();
    });
  });
  on(widget, 'compositionstart', () => { composing = true; });
  on(widget, 'compositionend', () => { composing = false; });
  on(widget, 'keydown', event => {
    if (event.code !== 'Space' && event.key !== ' ') return;
    if (event.defaultPrevented || event.isComposing || composing || event.keyCode === 229 ||
        event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const focus = doc.activeElement;
    if (doc.hidden || !widget.contains(focus) || (doc.hasFocus && !doc.hasFocus())) return;
    // Keep native behavior on tabs, the slider, and the other control buttons.
    if (focus !== widget && focus !== ui.reaction.pad && focus !== ui.tempo.follow && focus !== ui.tempo.tap) return;
    event.preventDefault();
    if (event.repeat) return;
    if (activeTab === 0) reaction.activate();
    else if (focus === ui.tempo.tap) tempo.tap();
    else tempo.activate();
  });
  on(doc, 'visibilitychange', () => {
    if (doc.hidden) { reaction.cancel(); tempo.stop(); }
  });

  select(0);
  const releaseStyles = injectRhythmStyles(doc);
  root.append(widget);
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of removers) remove();
      reaction.cancel();
      tempo.dispose();
      widget.remove();
      releaseStyles();
    },
  };
}
