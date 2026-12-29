import {
  NOTES_SHARP, NOTES_FLAT, CHORD_FORMULAS, SCALE_FORMULAS, CHORD_PROGRESSIONS,
  buildChord, buildScale, invertChordMidis, lookupCircleEntry, midiToFrequency, resolveProgression,
} from './chord-core.mjs';
import { injectChordStyles } from './chord-styles.mjs';

const STORAGE_KEY = 'music-chord-trainer:preferences';
const memory = new WeakMap();
const QUALITY_ORDER = ['maj', 'min', 'dim', 'aug', 'sus2', 'sus4', 'maj7', '7', 'm7', 'add9'];
const INTERVAL_NAMES = {
  0: '根音', 2: '大二度', 3: '小三度', 4: '大三度', 5: '纯四度', 6: '减五度',
  7: '纯五度', 8: '增五度', 10: '小七度', 11: '大七度', 14: '大九度',
};
const pretty = text => text.replaceAll('#', '♯').replaceAll('b', '♭');

// A host may expose either an object store or the string-based Web Storage API.
function preferenceStore(api, win) {
  const stores = [() => api.storage, () => win.localStorage];
  async function access(value) {
    for (const getStore of stores) {
      try {
        const store = getStore();
        if (!store) continue;
        if (value) {
          if (store.set) await store.set(STORAGE_KEY, value);
          else await store.setItem(STORAGE_KEY, JSON.stringify(value));
          return;
        }
        const raw = await (store.get ? store.get(STORAGE_KEY) : store.getItem(STORAGE_KEY));
        const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (data && typeof data === 'object') return data;
      } catch { /* Try the next store, including in restricted frames. */ }
    }
    if (value) memory.set(win, value);
    else return memory.get(win) ?? {};
  }
  return { load: () => access(), save: value => access(value) };
}

async function writeClipboard(api, win, text) {
  for (const owner of [api, win.navigator]) {
    try {
      if (typeof owner?.clipboard === 'function') await owner.clipboard(text);
      else await owner.clipboard.writeText(text);
      return true;
    } catch { /* A permission denial is recoverable. */ }
  }
  return false;
}

// Only play() runs in a preview gesture. Mounting or changing a selection is silent.
function createPlayer(win, onPress, onError) {
  let context;
  let generation = 0;
  const voices = new Set();
  const timers = new Set();

  function later(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  }

  function stop() {
    generation++;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    for (const voice of voices) {
      voice.osc.onended = null;
      try { voice.osc.stop(); } catch { /* Already stopped. */ }
      voice.disconnect();
    }
    voices.clear();
    onPress(null);
  }

  function note(midi, start, volume) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const voice = { osc, disconnect() { osc.disconnect(); gain.disconnect(); } };
    voices.add(voice);
    osc.type = 'sine';
    osc.frequency.value = midiToFrequency(midi);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.6);
    osc.connect(gain);
    gain.connect(context.destination);
    osc.onended = () => {
      voice.disconnect();
      voices.delete(voice);
    };
    osc.start(start);
    osc.stop(start + 1.65);
  }

  async function play(pitches, stagger) {
    stop();
    const request = generation;
    try {
      const Audio = win.AudioContext ?? win.webkitAudioContext;
      context ??= new Audio();
      if (context.state === 'suspended') await context.resume();
      if (request !== generation) return;
      const start = context.currentTime;
      pitches.forEach((pitch, index) => {
        const delay = stagger ? index * 0.245 : 0;
        note(pitch, start + delay, stagger ? 0.16 : 0.22 / Math.sqrt(pitches.length));
        later(() => onPress(pitch, true), delay * 1000);
        later(() => onPress(pitch, false), delay * 1000 + (stagger ? 230 : 460));
      });
    } catch {
      if (request !== generation) return;
      stop();
      onError();
    }
  }

  function dispose() {
    stop();
    try { context?.close()?.catch(() => {}); } catch { /* Context already closed. */ }
    context = undefined;
  }
  return { play, stop, dispose };
}

const ICONS = {
  piano: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8.7 4v9m6.6-9v9M8.7 13v7m6.6-7v7M7.5 5v7h2.4V5m4.2 0v7h2.4V5',
  notes: 'M9 17V6l12-3v11M9 10l12-3M9 17a3.3 2.7 -15 1 1-6.4 1.6A3.3 2.7 -15 1 1 9 17Zm12-3a3.3 2.7 -15 1 1-6.4 1.6A3.3 2.7 -15 1 1 21 14Z',
  scale: 'M3 5h13M3 10h10M3 15h6m7 3V9l5 1.5M16 18a3.1 2.5 -15 1 1-6 1.5A3.1 2.5 -15 1 1 16 18Z',
  muted: 'M11 4 5.5 9H2v6h3.5l5.5 5ZM16 9l6 6m0-6-6 6',
  sound: 'M11 4 5.5 9H2v6h3.5l5.5 5ZM15 9q3 3 0 6m3-9q6 6 0 12',
  moon: 'M20.7 14.4A9 9 0 0 1 9.6 3.3a9 9 0 1 0 11.1 11.1Z',
  sun: 'M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  copy: 'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2',
  pointer: 'm4 3 16 7-7 2.5L10 20 4 3Zm9 10 7 7',
  wave: 'M3 10v4m4.5-8v12M12 3v18m4.5-14v10m4.5-7v4',
  play: 'M6 4.8a1 1 0 0 1 1.5-.9l13 7.2a1 1 0 0 1 0 1.8l-13 7.2a1 1 0 0 1-1.5-.9Z',
};

let nextInstance = 0;

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const uid = `mct-${++nextInstance}`;
  const release = injectChordStyles(doc);
  const prefs = preferenceStore(api, win);
  const state = { rootIndex: 0, spelling: 'sharp', muted: true };
  let tab = 'chord';
  let qualityId = 'maj7';
  let inversion = 0;
  let scaleId = 'major';
  let triad = -1;
  let progressionId = 'I-V-vi-IV';
  let progression = [];
  let selectedBar = -1;
  let current;
  let disposed = false;

  function el(tag, cls, ...children) {
    const node = doc.createElement(tag);
    node.className = cls;
    node.append(...children);
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `mct-icon mct-icon-${name}`);
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  function button(cls, action, value, ...children) {
    const node = el('button', cls, ...children);
    node.type = 'button';
    node.dataset.action = action;
    node.dataset.value = value;
    return node;
  }

  function label(node, text) {
    node.setAttribute('aria-label', text);
    node.title = text;
    return node;
  }

  function group(cls, name, children) {
    const node = el('div', cls, ...children);
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', name);
    return node;
  }

  const brand = el('div', 'mct-brand', el('span', 'mct-logo', icon('piano')), '和弦练习室');
  const tabs = [
    button('mct-tab', 'tab', 'chord', icon('notes'), '和弦与键盘'),
    button('mct-tab', 'tab', 'scale', icon('scale'), '音阶与顺阶和弦'),
  ];
  const nav = el('div', 'mct-tabs', ...tabs);
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', '练习模式');
  for (const node of tabs) {
    node.id = `${uid}-${node.dataset.value}`;
    node.setAttribute('role', 'tab');
    node.setAttribute('aria-controls', `${uid}-panel`);
  }
  const sound = button('mct-sound', 'sound', '');
  sound.setAttribute('role', 'switch');
  const theme = label(button('mct-theme', 'theme', '', icon('moon'), icon('sun')), '切换明暗主题');
  const tools = el('div', 'mct-tools', sound, theme);
  const header = el('header', 'mct-header', el('div', 'mct-bar', brand, nav, tools));

  const signs = [
    label(button('', 'spelling', 'sharp', '♯'), '使用升号'),
    label(button('', 'spelling', 'flat', '♭'), '使用降号'),
  ];
  const roots = NOTES_SHARP.map((_, i) => {
    const node = button('mct-option', 'root', String(i));
    const { major, minor, accidentals, fifth, fourth } = lookupCircleEntry(i);
    const signature = accidentals === 0 ? '无升降号' : `${Math.abs(accidentals)}${accidentals > 0 ? '♯' : '♭'}`;
    node.title = pretty(`${major} 大调（${signature}）· 关系小调 ${minor} · 上五度 ${fifth} · 上四度 ${fourth}`);
    return node;
  });
  const qualities = QUALITY_ORDER.map(id => {
    const f = CHORD_FORMULAS[id];
    return button('mct-option', 'quality', id, f.name.replace('和弦', ''), el('span', '', f.symbol || 'maj'));
  });
  const inversions = ['原位', '一转', '二转'].map((name, i) => button('', 'inversion', String(i), name));
  const scales = Object.values(SCALE_FORMULAS).map(f => button('mct-option', 'scale', f.id, f.name));
  const triads = Array.from({ length: 7 }, (_, i) => button('mct-option', 'triad', String(i)));
  const triadSource = el('span', 'mct-source');
  const reset = button('mct-option mct-all', 'triad', '-1', icon('scale'), '音阶');
  const chordSettings = el('div', 'mct-section', el('h2', '', '和弦类型'), group('mct-grid mct-qualities', '和弦类型', qualities),
    el('div', 'mct-title-row mct-inversion', el('h2', '', '转位'), group('mct-segments mct-inversions', '转位', inversions)));
  const scaleSettings = el('div', 'mct-section', el('h2', '', '音阶类型'), group('mct-grid mct-scales', '音阶类型', scales),
    el('div', 'mct-title-row', el('h2', '', '顺阶三和弦'), triadSource), group('mct-grid mct-triads', '顺阶三和弦', [...triads, reset]));
  const settings = el('div', 'mct-panel mct-settings',
    el('div', 'mct-title-row', el('h2', '', '根音'), group('mct-segments mct-signs', '升降记号', signs)),
    group('mct-grid mct-roots', '根音', roots), chordSettings, scaleSettings);

  const symbol = el('strong', 'mct-symbol');
  const badge = el('span', 'mct-badge');
  const description = el('p', 'mct-description');
  const tiles = el('div', 'mct-tiles');
  const copy = button('mct-copy', 'copy', '', icon('copy'), el('span', '', '复制'));
  const card = el('div', 'mct-panel mct-card',
    el('div', 'mct-card-title', symbol, badge), description, el('div', 'mct-composition', tiles, copy));
  card.setAttribute('aria-live', 'polite');

  const templates = Object.values(CHORD_PROGRESSIONS).map(({ id, name }) => {
    const node = button('', 'progression', id, name);
    node.title = `${name} · ${id}`;
    return node;
  });
  const progressionKey = el('span', 'mct-progression-key');
  const bars = group('mct-bars', '进行小节', []);
  const copyProgression = button('mct-copy-progression', 'copy-progression', '', icon('copy'), '复制进行');
  const progressionPanel = el('div', 'mct-panel mct-progression',
    el('h2', '', '常见进行速览', progressionKey), group('mct-segments mct-templates', '进行模板', templates),
    bars, copyProgression);

  const memberLabel = el('span', 'mct-member');
  const legend = el('div', 'mct-legend', el('span', 'mct-tonic', '根音'), memberLabel);
  const keys = Array.from({ length: 24 }, () => button('mct-key', 'key', ''));
  const keyboard = group('mct-keys', '双八度钢琴键盘', keys);
  const hintText = el('span', '');
  const hint = el('span', 'mct-hint', icon('pointer'), hintText);
  const status = el('span', 'mct-status');
  status.setAttribute('role', 'status');
  const arpeggio = button('mct-listen mct-secondary', 'arpeggio', '', icon('wave'), '分解试听');
  const preview = button('mct-listen mct-primary', 'play', '');
  const piano = el('div', 'mct-panel mct-piano',
    el('div', 'mct-title-row', el('h2', '', icon('piano'), '钢琴键盘'), legend),
    el('div', 'mct-case', keyboard),
    el('div', 'mct-actions', el('div', 'mct-feedback', hint, status), arpeggio, preview));
  const panel = el('div', 'mct-workspace', settings, card, progressionPanel, piano);
  panel.id = `${uid}-panel`;
  panel.setAttribute('role', 'tabpanel');
  const app = el('section', 'mct', header, panel);
  root.append(app);

  let messageTimer;
  function clearNotice() {
    clearTimeout(messageTimer);
    status.textContent = '';
    hint.hidden = false;
  }

  async function notify(message) {
    if (disposed) return;
    if (typeof api.toast === 'function') {
      try { await api.toast(message); return; } catch { /* Use the inline status. */ }
      if (disposed) return;
    }
    clearTimeout(messageTimer);
    status.textContent = message;
    hint.hidden = true;
    messageTimer = setTimeout(clearNotice, 2600);
  }

  const player = createPlayer(win, (pitch, down) => {
    for (const key of keys) {
      if (pitch === null || Number(key.dataset.midi) === pitch) key.classList.toggle('is-playing', !!down);
    }
  }, () => {
    setSound(false);
    notify('当前环境无法播放音频，仍可查看指位');
  });

  function renderSound() {
    hintText.textContent = state.muted ? '开启声音可弹奏单音' : '点击琴键试听单音';
    sound.setAttribute('aria-checked', String(!state.muted));
    sound.setAttribute('aria-label', '声音');
    sound.title = state.muted ? '开启声音' : '关闭声音';
    sound.replaceChildren(icon(state.muted ? 'muted' : 'sound'), '声音', el('span', 'mct-switch'));
  }

  function renderKeyboard(names) {
    // The ninth of B is C#6. Shift to F4–E6 rather than folding it into C#5.
    const first = current.midi.at(-1) > 83 ? 65 : 60;
    let white = 0;
    keys.forEach((key, i) => {
      const midi = first + i;
      const name = pretty(names[midi % 12]);
      const black = name.length > 1;
      const octave = Math.floor(midi / 12) - 1;
      const active = current.midi.includes(midi);
      const tone = !active ? '' : midi % 12 === current.rootIndex ? 'root' : 'member';
      key.dataset.value = key.dataset.midi = String(midi);
      key.dataset.tone = tone;
      key.className = `mct-key ${black ? 'mct-black' : 'mct-white'}${tone ? ' is-active' : ''}`;
      key.style.setProperty('--key-x', `${white * 100 / 14}%`);
      key.textContent = name === 'C' || i === 0 ? name + octave : name;
      label(key, `试听 ${name}${octave}${tone ? ' · ' + (tone === 'root' ? '根音' : memberLabel.textContent) : ''}`);
      if (!black) white++;
    });
  }

  function renderProgression(tonic) {
    progression = resolveProgression(state.rootIndex, progressionId, state.spelling);
    const template = CHORD_PROGRESSIONS[progressionId];
    progressionKey.textContent = pretty(tonic) + (template.scaleId === 'minor' ? ' 小调' : ' 大调');
    if (bars.children.length !== progression.length) {
      bars.replaceChildren(...progression.map((_, i) => button('mct-option', 'bar', String(i))));
    }
    progression.forEach(({ degree, symbol }, i) => {
      const node = bars.children[i];
      node.replaceChildren(el('span', '', degree), pretty(symbol));
      label(node, `第 ${i + 1} 小节 · ${degree} 级 ${pretty(symbol)}`);
      node.setAttribute('aria-pressed', String(i === selectedBar));
    });
  }

  function render() {
    const { rootIndex, spelling } = state;
    const names = spelling === 'sharp' ? NOTES_SHARP : NOTES_FLAT;
    const isScale = tab === 'scale';
    const scale = isScale ? buildScale(rootIndex, scaleId, spelling) : null;
    if (isScale) {
      renderProgression(scale.notes[0]);
      current = progression[selectedBar] ?? scale.triads[triad] ?? scale;
    } else {
      const chord = buildChord(rootIndex, qualityId, spelling);
      const midi = invertChordMidis(chord.midi, inversion);
      current = { ...chord, midi, notes: midi.map(pitch => names[pitch % 12]) };
    }
    const isChord = !!current.qualityId;
    const formula = isChord ? CHORD_FORMULAS[current.qualityId] : SCALE_FORMULAS[scaleId];

    for (const node of tabs) {
      const selected = node.dataset.value === tab;
      node.setAttribute('aria-selected', String(selected));
      node.tabIndex = selected ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', `${uid}-${tab}`);
    chordSettings.hidden = isScale;
    scaleSettings.hidden = !isScale;
    progressionPanel.hidden = !isScale;
    panel.classList.toggle('mct-with-progressions', isScale);
    roots.forEach((node, i) => { node.textContent = pretty(names[i]); });
    for (const [nodes, value] of [
      [roots, rootIndex], [signs, spelling], [qualities, qualityId], [inversions, inversion],
      [scales, scaleId], [[...triads, reset], selectedBar < 0 ? triad : null], [templates, progressionId],
    ]) {
      nodes.forEach(node => node.setAttribute('aria-pressed', String(node.dataset.value === String(value))));
    }
    if (scale) {
      triadSource.textContent = scale.triadScaleId === scaleId ? '' : `按${SCALE_FORMULAS[scale.triadScaleId].name}`;
      scale.triads.forEach((chord, i) => {
        triads[i].replaceChildren(el('span', '', chord.degree), pretty(chord.symbol));
      });
    }

    card.classList.toggle('mct-scale-card', !isChord);
    const inverted = !isScale && inversion > 0;
    card.classList.toggle('mct-inverted', inverted);
    symbol.textContent = pretty(current.symbol ?? current.notes[0]);
    if (inverted) symbol.append(el('span', 'mct-bass', '/' + pretty(current.notes[0])));
    badge.textContent = formula.name;
    if (isScale && selectedBar >= 0) {
      description.textContent = `${CHORD_PROGRESSIONS[progressionId].name} · 第 ${selectedBar + 1} 小节 · ${current.degree} 级`;
    } else if (inverted) {
      description.textContent = `第${inversion === 1 ? '一' : '二'}转位 · 低音 ${pretty(current.notes[0])} · ${formula.feel.split('，')[0]}`;
    } else if (isChord) {
      description.textContent = current.degree
        ? `${pretty(scale.notes[0])} ${SCALE_FORMULAS[scale.triadScaleId].name} · ${current.degree} 级 · ${formula.feel.split('，')[0]}`
        : formula.feel;
    } else {
      const steps = formula.intervals.map((n, i, a) => (a[i + 1] ?? 12) - n);
      description.textContent = '音程关系：' + steps.map(n => ['', '半', '全', '小三度'][n]).join(' · ');
    }
    tiles.replaceChildren(...current.notes.map((name, i) => {
      // An inversion changes the bass, not the harmonic function of each note.
      const interval = formula.intervals.find(n => (current.rootIndex + n) % 12 === current.midi[i] % 12);
      const degree = isChord ? INTERVAL_NAMES[interval] : pretty(current.degrees[i]) + ' 级';
      return el('div', 'mct-tile', el('b', '', pretty(name)), el('span', '', degree));
    }));
    label(copy, isChord ? '复制和弦组成音' : '复制音阶组成音');
    memberLabel.textContent = isChord ? '和弦音' : '音阶音';
    arpeggio.hidden = !isChord;
    preview.replaceChildren(icon('play'), isChord ? '试听和弦' : '试听音阶');
    renderKeyboard(names);
    renderSound();
  }

  // Slow host reads must not overwrite choices made during the first frame.
  const touched = new Set();
  let writes = prefs.load().then(saved => {
    if (disposed) return;
    const { rootIndex, spelling, muted } = saved;
    if (!touched.has('rootIndex') && Number.isInteger(rootIndex) && rootIndex >= 0 && rootIndex < 12) state.rootIndex = rootIndex;
    if (!touched.has('spelling') && ['sharp', 'flat'].includes(spelling)) state.spelling = spelling;
    if (!touched.has('muted') && typeof muted === 'boolean') state.muted = muted;
    render();
  });

  function remember(field, value) {
    state[field] = value;
    touched.add(field);
    writes = writes.then(() => prefs.save({ ...state }));
  }

  function setSound(enabled) {
    if (!enabled) player.stop();
    remember('muted', !enabled);
    renderSound();
  }

  function select(action, value) {
    player.stop();
    switch (action) {
      case 'tab': tab = value; break;
      case 'spelling': remember('spelling', value); break;
      case 'root': remember('rootIndex', Number(value)); break;
      case 'quality': qualityId = value; break;
      case 'inversion': inversion = Number(value); break;
      case 'scale': scaleId = value; triad = selectedBar = -1; break;
      case 'progression': progressionId = value; triad = selectedBar = -1; break;
      case 'triad':
        selectedBar = -1;
        triad = Number(value) === triad ? -1 : Number(value);
        break;
      case 'bar':
        triad = -1;
        selectedBar = Number(value) === selectedBar ? -1 : Number(value);
        break;
    }
    render();
  }

  function handleClick(event) {
    const node = event.target.closest('button[data-action]');
    if (!node || !app.contains(node)) return;
    clearNotice();
    const { action, value } = node.dataset;
    switch (action) {
      case 'theme':
        app.dataset.theme = win.getComputedStyle(app).colorScheme === 'dark' ? 'light' : 'dark';
        break;
      case 'sound': setSound(state.muted); break;
      case 'copy-progression':
      case 'copy': {
        const text = action === 'copy' ? current.notes.join(' ') : progression.map(chord => chord.symbol).join(' - ');
        writeClipboard(api, win, text).then(ok => notify(ok ? `已复制：${pretty(text)}` : `请手动复制：${text}`));
        break;
      }
      case 'key':
        if (state.muted) notify('已静音，请先开启声音');
        else player.play([Number(value)], false);
        break;
      case 'arpeggio':
      case 'play':
        if (state.muted) setSound(true);
        player.play(current.midi, action === 'arpeggio' || !current.qualityId);
        break;
      default: select(action, value);
    }
  }

  function handleTabKey(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : Number(tab === 'chord');
    select('tab', tabs[index].dataset.value);
    tabs[index].focus();
  }

  app.addEventListener('click', handleClick);
  nav.addEventListener('keydown', handleTabKey);
  render();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      app.removeEventListener('click', handleClick);
      nav.removeEventListener('keydown', handleTabKey);
      clearTimeout(messageTimer);
      player.dispose();
      app.remove();
      release();
    },
  };
}
