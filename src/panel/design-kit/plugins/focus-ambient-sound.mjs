import {
  AMBIENT_PRESETS, FADE_SECONDS, SOUND_CHANNELS, TIMER_MINUTES, computeFadeGain,
  deserializeAmbientPrefs, generateNoiseBufferSamples, normalizeMix, serializeAmbientPrefs,
  MAX_CUSTOM_SCENES, SCENE_NAME_LIMIT, cleanSceneName, deserializeCustomScenes, serializeCustomScenes,
} from './ambient-core.mjs';
import { injectAmbientStyles } from './ambient-styles.mjs';

const PREF_KEY = 'focus-ambient-sound:prefs';
const SCENES_KEY = 'focus-ambient-sound:scenes';
const memory = new Map();

// Hosts can supply either get/set or the Storage interface. Keep writes in order
// even when a slow, asynchronous host receives a burst of slider events.
function storageSlot(api, win, key) {
  const stores = [() => api.storage, () => win.localStorage, () => memory];
  let writeIndex = 0;
  let pending, writing = false;
  return {
    async load(accept) {
      for (const [index, getStore] of stores.entries()) {
        let raw;
        try {
          const store = getStore();
          raw = (store.get ?? store.getItem).call(store, key);
          if (raw?.then) raw = await raw;
        } catch {
          if (writeIndex === index) writeIndex++;
          continue;
        }
        if (raw != null) {
          accept(raw);
          return;
        }
      }
      accept(null);
    },
    async save(json) {
      pending = json;
      if (writing) return;
      writing = true;
      while (pending !== undefined && writeIndex < stores.length) {
        const data = pending;
        pending = undefined;
        try {
          const store = stores[writeIndex]();
          const result = (store.set ?? store.setItem).call(store, key, data);
          if (result?.then) await result;
        } catch {
          writeIndex++;
          pending ??= data;
        }
      }
      writing = false;
    },
  };
}

const textures = {
  rain:   { kind: 'white', seconds: 5.3, level: 0.28 },
  ocean:  { kind: 'pink',  seconds: 8.7, level: 0.46, sway: 0.095 },
  breeze: { kind: 'pink',  seconds: 6.1, level: 0.65, sway: 0.16 },
  brown:  { kind: 'brown', seconds: 7.5, level: 0.3 },
  chime:  { seconds: 23 },
};

function fillChimes(data, rate) {
  // Scattered, inharmonic strikes with a soft attack and a long ring-out.
  for (let time = 0.5; time < data.length / rate - 3; time += 2.6 + Math.random() * 4) {
    const offset = Math.floor(time * rate);
    const frequency = 620 + Math.random() * 480;
    for (let i = 0; i < rate * 3; i++) {
      const t = i / rate;
      const phase = 2 * Math.PI * frequency * t;
      const envelope = (1 - Math.exp(-22 * t)) * Math.exp(-2.6 * t);
      data[offset + i] += 0.14 * envelope * (Math.sin(phase) + 0.28 * Math.sin(phase * 2.71));
    }
  }
}

function makeBuffer(context, id) {
  const { kind, seconds, level } = textures[id];
  const rate = Math.min(context.sampleRate, 44100);
  const length = Math.round(rate * seconds);
  const sides = id === 'chime' || id === 'brown' ? 1 : 2;
  const buffer = context.createBuffer(sides, length, rate);
  if (id === 'chime') {
    fillChimes(buffer.getChannelData(0), rate);
    return buffer;
  }
  // Blend the loop tail into the pre-roll to avoid a step at the seam.
  const overlap = Math.round(rate * 0.08);
  for (let side = 0; side < sides; side++) {
    const samples = generateNoiseBufferSamples(kind, length + overlap);
    const data = buffer.getChannelData(side);
    for (let i = 0; i < length; i++) {
      let value = samples[i + overlap];
      if (i >= length - overlap) {
        const j = i - (length - overlap);
        const angle = (j + 1) / overlap * Math.PI / 2;
        value = value * Math.cos(angle) + samples[j] * Math.sin(angle);
      }
      data[i] = level * value;
    }
  }
  return buffer;
}

class AmbientAudio {
  constructor(context) {
    this.context = context;
    this.nodes = [];
    this.tracks = {};
  }

  keep(node) {
    this.nodes.push(node);
    return node;
  }

  build(mix) {
    const ctx = this.context;
    const master = this.keep(ctx.createGain());
    const timer = this.keep(ctx.createGain());
    this.volume = master.gain;
    this.volume.value = 0;
    this.fade = timer.gain;
    master.connect(timer);
    timer.connect(ctx.destination);
    for (const { id, filterType, baseFreq } of SOUND_CHANNELS) {
      const source = this.keep(ctx.createBufferSource());
      source.buffer = makeBuffer(ctx, id);
      source.loop = true;
      const filter = this.keep(ctx.createBiquadFilter());
      filter.type = filterType;
      filter.frequency.value = baseFreq;
      const track = this.keep(ctx.createGain());
      this.tracks[id] = track.gain;
      track.gain.value = mix[id];
      source.connect(filter);
      track.connect(master);
      const { sway } = textures[id];
      if (sway && ctx.createOscillator) {
        const lfo = this.keep(ctx.createOscillator());
        const depth = this.keep(ctx.createGain());
        const swell = this.keep(ctx.createGain());
        const amplitude = this.keep(ctx.createGain());
        lfo.frequency.value = sway;
        depth.gain.value = baseFreq * 0.7;
        swell.gain.value = 0.65;
        amplitude.gain.value = 0.35;
        lfo.connect(depth);
        depth.connect(filter.frequency);
        lfo.connect(amplitude);
        amplitude.connect(swell.gain);
        filter.connect(swell);
        swell.connect(track);
        lfo.start();
      } else {
        filter.connect(track);
      }
      source.start();
    }
  }

  smooth(param, value) {
    if (param.setTargetAtTime) param.setTargetAtTime(value, this.context.currentTime, 0.035);
    else param.value = value;
  }

  setMix(mix) {
    for (const { id } of SOUND_CHANNELS) this.smooth(this.tracks[id], mix[id]);
  }

  // Schedule on the audio clock: background-tab throttling must not delay silence.
  scheduleFade(remaining, total) {
    const param = this.fade;
    const now = this.context.currentTime;
    const duration = Math.min(FADE_SECONDS, remaining);
    const previous = param.value;
    param.cancelScheduledValues?.(0);
    param.value = previous;
    if (!total || remaining > duration) this.smooth(param, 1);
    if (!total) return;
    if (param.setValueCurveAtTime) {
      const curve = Float32Array.from({ length: 121 }, (_, i) =>
        computeFadeGain(duration * (1 - i / 120), total));
      param.setValueCurveAtTime(curve, now + remaining - duration, duration);
    } else {
      this.tickFade(remaining, total);
    }
  }

  tickFade(remaining, total) {
    if (!this.fade.setValueCurveAtTime) this.smooth(this.fade, computeFadeGain(remaining, total));
  }

  close() {
    for (const node of this.nodes) {
      try { node.stop?.(); } catch { /* partially initialized source */ }
      try { node.disconnect(); } catch { /* already detached */ }
    }
    this.nodes.length = 0;
    this.context.close?.()?.catch?.(() => {});
  }
}

const icons = {
  play: 'M6 4.6Q6 3 7.5 3.9L20 11.2Q21.3 12 20 12.8L7.5 20.1Q6 21 6 19.4Z',
  pause: 'M6 5H9.5V19H6ZM14.5 5H18V19H14.5Z',
  sound: 'M3 9H7L12 5V19L7 15H3ZM16 8Q20 12 16 16M19 5Q26 12 19 19',
  mute: 'M3 9H7L12 5V19L7 15H3ZM16 9L22 15M22 9L16 15',
  coding: 'M19.8 15.2A8.5 8.5 0 0 1 9 4.3A8.7 8.7 0 1 0 19.8 15.2ZM17 2V8M14 5H20M21 9V11M20 10H22',
  reading: 'M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20M6 9L8 9.5M16 9.5L18 9',
  nap: 'M2 17H22M6 21H18M6 17A6 6 0 0 1 18 17M12 3V6M3.5 8L5.5 10M20.5 8L18.5 10M2 13H3M21 13H22',
  ocean: 'M2 16Q4.5 14 7 16T12 16T17 16T22 16M2 20Q4.5 18 7 20T12 20T17 20T22 20M2 12C9 12 7 4 14 4C20 4 21 10 17 11C14 12 13 9 15 8',
  rain: 'M6 14A4 4 0 0 1 6 6A6.3 6.3 0 0 1 18 8A3 3 0 1 1 18 14M9 13L7 17M14 13L10 21M17 16L15 20',
  breeze: 'M2 8H12A3 3 0 1 0 9 5M2 12H19A2.7 2.7 0 1 0 16.3 9.3M4 16H14A3 3 0 1 1 11 19',
  brown: 'M2 11V13M6 7V17M10 3V21M14 8V16M18 5V19M22 10V14',
  chime: 'M5 10C5 2 19 2 19 10L21 13H3ZM12 2V4M12 13V17L10 20L14 22L15 18L12 17M6 14V17M18 14V16',
  mixer: 'M3 6H6M10 6H21M3 12H14M18 12H21M3 18H8M12 18H21M6 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M14 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M8 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  reset: 'M3 4V10H9M3.5 10A8.5 8.5 0 1 1 5 18',
  timer: 'M12 2A10 10 0 1 0 12 22A10 10 0 1 0 12 2M12 6V12L16 14',
  bookmark: 'M6 3H18Q19 3 19 4V21L12 16L5 21V4Q5 3 6 3Z',
  edit: 'M4 16L17 3L21 7L8 20L3 21ZM14 6L18 10',
  delete: 'M3 6H21M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17',
};

function svgElement(doc, tag, attributes) {
  const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function icon(doc, name) {
  const svg = svgElement(doc, 'svg', {
    viewBox: '0 0 24 24', 'aria-hidden': true, width: 22, height: 22, fill: 'none',
    stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  });
  const solid = name === 'play' || name === 'pause';
  svg.appendChild(svgElement(doc, 'path', { d: icons[name], fill: solid ? 'currentColor' : 'none' }));
  return svg;
}

// A small, self-contained landscape. Its palette follows the selected scene.
function landscape(doc) {
  const svg = svgElement(doc, 'svg', {
    class: 'fas-landscape', viewBox: '0 0 670 200', width: 670, height: 200, 'aria-hidden': true,
  });
  const draw = (tag, attrs) => svg.appendChild(svgElement(doc, tag, attrs));
  const path = (d, fill, opacity = 1) => draw('path', { d, fill, opacity });
  for (const r of [84, 54]) {
    draw('circle', { cx: 494, cy: 67, r, fill: 'var(--sun)', opacity: 0.06 });
  }
  draw('circle', { cx: 494, cy: 67, r: 32, class: 'fas-breath', fill: 'var(--sun)' });
  draw('circle', { cx: 494, cy: 67, r: 22, fill: 'var(--sun)' });
  let stars = '', rain = '';
  for (let i = 1; i <= 70; i++) {
    const x = 100 + i * 113 % 571, y = i * 41 % 97;
    stars += `M${x} ${y}h1.4v1.4h-1.4Z`;
    rain += `M${x} ${y * 2}l-4 11h.8l4-11Z`;
  }
  draw('path', { d: stars, class: 'fas-stars', fill: 'white', opacity: 0.7 });
  draw('path', { d: rain, class: 'fas-rain', fill: 'white', opacity: 0.24 });
  path('M235 92L299 70L319 77L354 65L407 92L432 85L483 104L514 92L526 95L597 57L670 87V142H235Z', 'var(--ridge)', 0.55);
  path('M100 95L275 65L311 74L361 103L381 99L405 108L465 126L514 111L549 107L613 79L641 74L670 58V151H100Z', 'var(--ridge)');
  path('M0 86L208 53L237 65L288 82L303 95L353 108L369 117L424 128L471 147H0ZM486 147L536 133L559 122L598 114L634 89L670 80V147Z', 'var(--hill)');
  path('M0 146H670V200H0Z', 'var(--water)');
  let ripples = '';
  for (let i = 0; i < 32; i++) {
    const x = 494 + Math.round(Math.sin(i * 4) * (7 + i)) - 12;
    ripples += `M${x} ${148 + i * 1.6}h${10 + i * 19 % 28}l-8 1Z`;
  }
  path(ripples, 'var(--sun)', 0.6);
  path('M270 155H456L398 156ZM519 150H650L556 152ZM386 165H535L466 166ZM513 177H655L528 178ZM345 188H522L375 190Z', 'white', 0.35);
  // Irregular conifers on both shores, drawn as a single silhouette per layer.
  for (let layer = 0; layer < 2; layer++) {
    let forest = '';
    for (let x = 190; x <= 680; x += layer ? 12 : 5) {
      const distance = Math.abs(x - 480);
      if (distance < (layer ? 117 : 62)) continue;
      const y = Math.round(174 + layer * 54 - distance * 0.23);
      const height = Math.round((distance - 55) * (layer ? 0.75 : 0.4) * (0.68 + 0.32 * Math.sin(x * 13)));
      for (let k = 0; k < 4; k++) {
        const w = Math.ceil(height * (0.06 + k * 0.034));
        const top = y - height + Math.round(k * height * 0.17);
        forest += `M${x} ${top}l${w} ${Math.ceil(height * 0.51)}h-${2 * w}Z`;
      }
    }
    const shore = layer ? 'M0 90L315 143L414 191L481 200H0ZM546 200L670 158V200Z' :
      'M0 78L376 140L455 162L316 168L0 180ZM519 160L670 118V170Z';
    path(forest + shore, layer ? 'var(--near)' : 'var(--far)');
  }
  return svg;
}

function createPanel(doc) {
  function element(tag, className, parent, text) {
    const el = doc.createElement(tag);
    el.className = `fas-${className}`;
    if (text !== undefined) el.textContent = text;
    if (parent) parent.appendChild(el);
    return el;
  }
  function button(parent, name, key, value) {
    const el = element('button', name, parent);
    el.type = 'button';
    el.setAttribute(`data-${key}`, value);
    return el;
  }
  function slider(parent, label, id) {
    const input = element('input', 'range', parent);
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '1';
    input.setAttribute('aria-label', label);
    input.setAttribute(id === 'master' ? 'data-role' : 'data-channel', id);
    const value = element('span', 'value', parent);
    value.setAttribute('aria-hidden', 'true');
    return {
      input,
      show(gain) {
        const n = Math.round(100 * gain);
        input.value = String(n);
        value.textContent = `${n}%`;
        input.style.setProperty('--progress', `${n}%`);
        input.setAttribute('aria-valuetext', `${n}%`);
      },
    };
  }

  function createLibrary(parent) {
    const library = element('section', 'library', parent);
    const toolbar = element('div', 'toolbar', library);
    const title = element('h3', 'subtitle', toolbar);
    title.appendChild(icon(doc, 'bookmark'));
    element('span', 'heading-text', title, '我的配方');
    const count = element('span', 'count', title);
    count.setAttribute('data-role', 'scene-count');
    function action(parent, id, label, style = 'secondary') {
      const btn = button(parent, style, 'action', id);
      btn.textContent = label;
      return btn;
    }
    const transfer = action(toolbar, 'scene-transfer', '导入 / 导出');
    const add = action(toolbar, 'save-scene', '存为配方', 'primary');
    const editor = element('div', 'editor', library);
    const name = element('input', 'name', editor);
    name.type = 'text';
    name.placeholder = `配方名称（最多 ${SCENE_NAME_LIMIT} 字）`;
    name.setAttribute('aria-label', '配方名称');
    name.setAttribute('data-role', 'scene-name');
    const cancel = action(editor, 'scene-cancel', '取消');
    const confirm = action(editor, 'scene-confirm', '保存', 'primary');
    const exchange = element('div', 'exchange', library);
    const json = element('textarea', 'json', exchange);
    json.rows = 3;
    json.spellcheck = false;
    json.placeholder = '在此粘贴配方 JSON，导入时追加到已有配方。';
    json.setAttribute('data-role', 'scene-json');
    json.setAttribute('aria-label', '配方 JSON');
    const tools = element('div', 'toolbar', exchange);
    const copy = action(tools, 'copy-scenes', '复制 JSON');
    const paste = action(tools, 'paste-scenes', '粘贴');
    const importButton = action(tools, 'import-scenes', '追加导入', 'primary');
    const notice = element('div', 'notice', library);
    notice.setAttribute('role', 'status');
    const list = element('div', 'scene-list', library);
    const slots = Array.from({ length: MAX_CUSTOM_SCENES }, (_, i) => {
      const row = element('div', 'recipe', list);
      const apply = button(row, 'apply', 'scene-apply', i);
      const rename = button(row, 'tool', 'scene-rename', i);
      rename.appendChild(icon(doc, 'edit'));
      const remove = button(row, 'tool', 'scene-delete', i);
      remove.appendChild(icon(doc, 'delete'));
      row.hidden = true;
      return { row, apply, rename, remove };
    });
    editor.hidden = exchange.hidden = list.hidden = true;
    add.disabled = transfer.disabled = true;
    return { count, add, transfer, editor, name, cancel, confirm, exchange, json, copy, paste,
      importButton, notice, list, slots };
  }

  const app = element('section', 'app');
  app.setAttribute('aria-label', '专注声景');
  const board = element('div', 'board', app);
  const hero = element('header', 'hero', board);
  const scene = element('div', 'scene', hero);
  scene.appendChild(landscape(doc));
  const eyebrow = element('div', 'eyebrow', hero);
  const wave = element('span', 'wave', eyebrow);
  wave.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 5; i++) element('i', 'bar', wave);
  element('span', 'brand', eyebrow, '专注声景');
  const status = element('span', 'status', eyebrow);
  status.setAttribute('role', 'status');
  const title = element('h2', 'title', hero);
  const controls = element('div', 'controls', hero);
  const play = button(controls, 'play', 'action', 'play');
  play.appendChild(icon(doc, 'play'));
  play.appendChild(icon(doc, 'pause'));
  const playLabel = element('span', 'play-label', play);
  const mute = button(controls, 'mute', 'action', 'mute');
  mute.appendChild(icon(doc, 'sound'));
  mute.appendChild(icon(doc, 'mute'));
  const master = slider(controls, '总音量', 'master');

  const presetGroup = element('div', 'presets', board);
  presetGroup.setAttribute('role', 'group');
  presetGroup.setAttribute('aria-label', '氛围预设');
  const presets = AMBIENT_PRESETS.map(({ id, label }) => {
    const el = button(presetGroup, 'preset', 'preset', id);
    el.appendChild(icon(doc, id));
    element('span', 'preset-label', el, label);
    return el;
  });

  const mixer = element('section', 'mixer', board);
  const heading = element('div', 'heading', mixer);
  const mixerTitle = element('h3', 'subtitle', heading);
  mixerTitle.appendChild(icon(doc, 'mixer'));
  element('span', 'heading-text', mixerTitle, '混音台');
  const reset = button(heading, 'reset', 'action', 'reset');
  reset.appendChild(icon(doc, 'reset'));
  element('span', 'reset-label', reset, '重置混音');
  const tracks = {};
  for (const { id, label, description } of SOUND_CHANNELS) {
    const row = element('label', 'track', mixer);
    element('span', 'track-icon', row).appendChild(icon(doc, id));
    const info = element('span', 'track-info', row);
    element('span', 'track-name', info, label);
    element('span', 'description', info, description);
    tracks[id] = slider(row, label, id);
  }

  const library = createLibrary(mixer);
  const timer = element('section', 'timer', board);
  const timerInfo = element('div', 'timer-info', timer);
  timerInfo.appendChild(icon(doc, 'timer'));
  const timerText = element('div', 'timer-text', timerInfo);
  const timerHead = element('h3', 'subtitle', timerText);
  element('span', 'heading-text', timerHead, '睡眠定时');
  const countdown = element('span', 'countdown', timerHead);
  countdown.setAttribute('role', 'timer');
  element('span', 'description', timerText, `结束前 ${FADE_SECONDS} 秒渐弱`);
  const options = element('div', 'options', timer);
  options.setAttribute('role', 'group');
  options.setAttribute('aria-label', '睡眠定时');
  const timers = TIMER_MINUTES.map(minutes => {
    const el = button(options, 'option', 'timer', minutes);
    el.textContent = minutes ? `${minutes} 分钟` : '关闭';
    return el;
  });
  return {
    app, hero, title, status, play, playLabel, mute, master, presets, reset, tracks, library, countdown, timers,
  };
}

const sameMix = (a, b) => SOUND_CHANNELS.every(({ id }) => a[id] === b[id]);
const matchingPreset = mix => AMBIENT_PRESETS.find(preset => sameMix(mix, preset.mix));

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const store = storageSlot(api, win, PREF_KEY);
  const sceneStore = storageSlot(api, win, SCENES_KEY);
  const ui = createPanel(doc);
  const lib = ui.library;
  const releaseStyles = injectAmbientStyles(doc);
  root.appendChild(ui.app);
  const unbind = [];
  function on(target, type, handler) {
    target.addEventListener(type, handler);
    unbind.push(() => target.removeEventListener(type, handler));
  }

  let prefs = deserializeAmbientPrefs(null);
  let resetPreset = AMBIENT_PRESETS[0];
  let scenes = [], selected = -1;
  let audio, interval, deadline;
  let remaining = 0;
  let playing = false, starting = false, muted = false, finished = false;
  let disposed = false, touched = false, error = '';

  function save() {
    touched = true;
    store.save(serializeAmbientPrefs(prefs));
  }

  function showSelection() {
    const scene = scenes[selected];
    const matches = scene && scene.masterVolume === prefs.masterVolume && sameMix(scene.mix, prefs.mix);
    const active = matchingPreset(prefs.mix);
    ui.title.textContent = matches ? scene.name : active?.label ?? '自定义混音';
    ui.title.title = ui.title.textContent;
    ui.hero.setAttribute('data-scene', (active ?? resetPreset).id);
    ui.presets.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(!matches && active === AMBIENT_PRESETS[i]));
    });
    lib.slots.forEach(({ apply }, i) => apply.setAttribute('aria-pressed', String(i === selected && !!matches)));
    const audible = playing && !muted && prefs.masterVolume > 0 && SOUND_CHANNELS.some(({ id }) => prefs.mix[id] > 0);
    ui.hero.setAttribute('data-playing', String(audible));
  }

  function showMix() {
    showSelection();
    for (const { id } of SOUND_CHANNELS) ui.tracks[id].show(prefs.mix[id]);
    audio?.setMix(prefs.mix);
  }

  function showControls() {
    ui.status.textContent = error || (starting ? '正在启动' : finished ? '定时结束' :
      playing ? (muted ? '已静音' : '播放中') : audio ? '已暂停' : '待播放');
    showSelection();
    ui.play.setAttribute('aria-pressed', String(playing));
    ui.playLabel.textContent = playing ? '暂停播放' : '开始播放';
    ui.play.disabled = starting;
    ui.mute.setAttribute('aria-pressed', String(muted));
    ui.mute.title = muted ? '取消静音' : '静音';
    ui.mute.setAttribute('aria-label', ui.mute.title);
    ui.master.show(prefs.masterVolume);
    if (audio) audio.smooth(audio.volume, playing && !muted ? prefs.masterVolume : 0);
  }

  function showTime() {
    const seconds = Math.ceil(remaining);
    const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
    const ss = String(seconds % 60).padStart(2, '0');
    const text = prefs.timerMinutes ? `${mm}:${ss}` : '';
    if (ui.countdown.textContent !== text) ui.countdown.textContent = text;
  }

  function tick() {
    remaining = Math.max(0, (deadline - Date.now()) / 1000);
    showTime();
    audio.tickFade(remaining, prefs.timerMinutes * 60);
    if (remaining === 0) {
      clearInterval(interval);
      playing = false;
      finished = true;
      audio.close();
      audio = null;
      showControls();
    }
  }

  function setTimer(seconds) {
    clearInterval(interval);
    remaining = seconds;
    finished = false;
    ui.timers.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(TIMER_MINUTES[i] === prefs.timerMinutes));
    });
    showTime();
    if (playing) {
      audio.scheduleFade(remaining, prefs.timerMinutes * 60);
      if (remaining > 0) {
        deadline = Date.now() + remaining * 1000;
        interval = setInterval(tick, 250);
      }
    }
  }

  function restore(value) {
    if (disposed || touched) return;
    prefs = value;
    resetPreset = matchingPreset(prefs.mix) ?? AMBIENT_PRESETS[0];
    showMix();
    setTimer(prefs.timerMinutes * 60);
    showControls();
  }
  restore(prefs);
  store.load(raw => { if (raw != null) restore(deserializeAmbientPrefs(raw)); });

  async function togglePlayback() {
    if (disposed || starting) return;
    touched = true;
    if (playing) {
      if (prefs.timerMinutes) tick();
      if (finished) return;
      clearInterval(interval);
      playing = false;
      showControls();
      audio.context.suspend?.()?.catch?.(() => {});
      return;
    }

    const AudioContext = win.AudioContext ?? win.webkitAudioContext;
    error = '';
    starting = true;
    showControls();
    try {
      if (!AudioContext) throw new Error('Web Audio unavailable');
      if (!audio) {
        audio = new AmbientAudio(new AudioContext());
        audio.build(prefs.mix);
      }
      const ctx = audio.context;
      if (ctx.resume) await ctx.resume();
      if (disposed) return;
      playing = true;
      setTimer(remaining || prefs.timerMinutes * 60);
    } catch {
      if (disposed) return;
      audio?.close();
      audio = null;
      playing = false;
      error = AudioContext ? '音频启动失败' : '当前环境不支持音频';
      api.toast?.(`${error}，仍可调整并保存混音。`);
    } finally {
      if (!disposed) {
        starting = false;
        showControls();
      }
    }
  }

  on(ui.play, 'click', togglePlayback);
  on(ui.mute, 'click', () => {
    muted = !muted;
    showControls();
  });
  on(ui.master.input, 'input', () => {
    prefs.masterVolume = Number(ui.master.input.value) / 100;
    showControls();
    save();
  });
  function applyPreset(preset) {
    selected = -1;
    resetPreset = preset;
    prefs.mix = normalizeMix(preset.mix);
    showMix();
    save();
  }
  ui.presets.forEach((button, i) => on(button, 'click', () => applyPreset(AMBIENT_PRESETS[i])));
  on(ui.reset, 'click', () => selected < 0 ? applyPreset(resetPreset) : applyScene(selected));
  for (const { id } of SOUND_CHANNELS) {
    const { input } = ui.tracks[id];
    on(input, 'input', () => {
      prefs.mix[id] = Number(input.value) / 100;
      showMix();
      save();
    });
  }
  ui.timers.forEach((button, i) => on(button, 'click', () => {
    prefs.timerMinutes = TIMER_MINUTES[i];
    setTimer(prefs.timerMinutes * 60);
    showControls();
    save();
  }));

  function applyScene(index) {
    const scene = scenes[index];
    if (!scene) return;
    selected = index;
    prefs.mix = { ...scene.mix };
    prefs.masterVolume = scene.masterVolume;
    showMix();
    showControls();
    save();
  }

  function notify(message) {
    lib.notice.textContent = message;
    api.toast?.(message);
  }

  function renderLibrary() {
    lib.count.textContent = `${scenes.length}/${MAX_CUSTOM_SCENES}`;
    lib.add.disabled = scenes.length >= MAX_CUSTOM_SCENES;
    lib.transfer.disabled = false;
    lib.copy.disabled = lib.list.hidden = !scenes.length;
    lib.slots.forEach(({ row, apply, rename, remove }, index) => {
      const name = scenes[index]?.name ?? '';
      row.hidden = !name;
      apply.textContent = apply.title = name;
      rename.title = `重命名：${name}`;
      remove.title = `删除：${name}`;
      rename.setAttribute('aria-label', rename.title);
      remove.setAttribute('aria-label', remove.title);
    });
    showSelection();
  }

  // The scene library has its own storage slot: a late R1 preference read or a
  // slider write cannot replace saved scenes. Enable edits only after loading it.
  sceneStore.load(raw => {
    if (disposed) return;
    if (raw != null) {
      try { scenes = deserializeCustomScenes(raw); }
      catch { lib.notice.textContent = '本地配方格式无效，可重新导入。'; }
    }
    renderLibrary();
  });

  let editing = -1, clipboardRequest = 0;
  function showPanel(panel) {
    clipboardRequest++;
    lib.notice.textContent = '';
    lib.editor.hidden = panel !== lib.editor;
    lib.exchange.hidden = panel !== lib.exchange;
    lib.transfer.setAttribute('aria-expanded', String(!lib.exchange.hidden));
    lib.add.setAttribute('aria-expanded', String(!lib.editor.hidden && editing < 0));
  }

  function commitScenes(next, selection) {
    // Validate the entire transaction before touching either storage or live state.
    const json = serializeCustomScenes(next);
    scenes = next;
    selected = selection;
    sceneStore.save(json);
    showPanel(null);
    renderLibrary();
  }

  function editScene(index) {
    editing = index;
    showPanel(lib.editor);
    lib.name.value = scenes[index]?.name ?? '';
    lib.name.focus?.();
    lib.name.select?.();
  }

  function finishEdit() {
    let name;
    try { name = cleanSceneName(lib.name.value); }
    catch (err) { notify(err.message); return; }
    const next = scenes.slice();
    if (editing < 0) {
      if (next.length >= MAX_CUSTOM_SCENES) return;
      next.push({ name, mix: { ...prefs.mix }, masterVolume: prefs.masterVolume });
      commitScenes(next, next.length - 1);
    } else {
      next[editing] = { ...next[editing], name };
      commitScenes(next, selected);
    }
  }

  on(lib.add, 'click', () => { if (!lib.add.disabled) editScene(-1); });
  on(lib.cancel, 'click', () => showPanel(null));
  on(lib.confirm, 'click', finishEdit);
  on(lib.name, 'keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); finishEdit(); }
    if (event.key === 'Escape') showPanel(null);
  });
  lib.slots.forEach(({ apply, rename, remove }, i) => {
    on(apply, 'click', () => applyScene(i));
    on(rename, 'click', () => editScene(i));
    on(remove, 'click', () => {
      const next = scenes.filter((_, index) => index !== i);
      const selection = selected === i ? -1 : selected > i ? selected - 1 : selected;
      commitScenes(next, selection);
    });
  });

  on(lib.transfer, 'click', () => {
    showPanel(lib.exchange.hidden ? lib.exchange : null);
    if (!lib.exchange.hidden) lib.json.focus?.();
  });
  on(lib.json, 'input', () => { clipboardRequest++; lib.notice.textContent = ''; });
  on(lib.copy, 'click', async () => {
    const request = ++clipboardRequest;
    lib.json.value = serializeCustomScenes(scenes);
    lib.json.select?.();
    try {
      await win.navigator.clipboard.writeText(lib.json.value);
      if (!disposed && request === clipboardRequest) lib.notice.textContent = '配方 JSON 已复制';
    } catch {
      if (!disposed && request === clipboardRequest) notify('无法写入剪贴板，请手动复制文本框中的 JSON。');
    }
  });
  on(lib.paste, 'click', async () => {
    const request = ++clipboardRequest;
    try {
      const text = await win.navigator.clipboard.readText();
      if (disposed || request !== clipboardRequest) return;
      lib.json.value = text;
      lib.notice.textContent = '';
    } catch {
      if (!disposed && request === clipboardRequest) notify('无法读取剪贴板，请手动粘贴配方 JSON。');
    }
  });
  on(lib.importButton, 'click', () => {
    try {
      const added = deserializeCustomScenes(lib.json.value);
      if (!added.length) throw new TypeError('没有可导入的配方');
      commitScenes([...scenes, ...added], selected);
      lib.json.value = '';
      lib.notice.textContent = `已导入 ${added.length} 个配方`;
    } catch (err) {
      notify(err instanceof SyntaxError ? '导入失败：JSON 格式错误' : `导入失败：${err.message}`);
    }
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      ui.hero.setAttribute('data-playing', 'false');
      clearInterval(interval);
      for (const off of unbind) off();
      audio?.close();
      audio = null;
      ui.app.remove();
      releaseStyles();
    },
  };
}
