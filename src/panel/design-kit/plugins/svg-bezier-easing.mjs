import {
  EASING_PRESETS, RECIPE_LIMIT, normalizeBezier, normalizeDuration, reverseBezier, sampleBezierCurve,
  exportEasingSnippet, serializeEasingPresets, deserializeEasingPresets, parseEasingBackup,
} from './bezier-core.mjs';
import { injectBezierStyles } from './bezier-styles.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const STORAGE_KEY = 'svg-bezier-easing:recipes:v1';
const linear = EASING_PRESETS.find(p => p.id === 'linear');
const comparisons = [linear, ...EASING_PRESETS.filter(p => p !== linear)];
const memory = new WeakMap();
let nextId = 0;

const icons = {
  moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  folder: 'M3 7V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 3h18',
  bookmark: 'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4V4Zm6 3v6m-3-3h6',
  chevron: 'm6 9 6 6 6-6', check: 'm5 12 4.5 4.5L19 7',
  delete: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7',
  curve: 'M5 18C8 7 13 5 19 5M4 16V7m13-2H8M2 16h4v4H2ZM17 3h4v4h-4ZM6 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3.5 2',
  preview: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM10 8.5l5.5 3.5-5.5 3.5Z',
  replay: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  translate: 'M3 12h18M7 8l-4 4 4 4m10-8 4 4-4 4',
  scale: 'M14 3h7v7M21 3l-8 8m-3 10H3v-7m0 7 8-8',
  opacity: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 3v18m3-17v16m3-14v12',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  copy: 'M9 9h11v12H9zM15 6V3H4v12h2',
  paste: 'M9 5H5v16h14V5h-4M9 3h6v4H9zM9 12h6m-6 4h4',
  reverse: 'M3 7h18l-4-4m4 14H3l4 4',
};

function attrs(node, values) {
  for (const [name, value] of Object.entries(values)) node.setAttribute(name, String(value));
  return node;
}

function elements(doc) {
  function el(tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = `sbe-${cls}`;
    if (text != null) node.textContent = text;
    return node;
  }
  const svg = (tag, values = {}) => attrs(doc.createElementNS(SVG_NS, tag), values);
  function icon(name) {
    const image = svg('svg', {
      viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true,
    });
    image.append(svg('path', { d: icons[name] }));
    return image;
  }
  function button(cls, label, symbol) {
    const node = el('button', cls);
    node.type = 'button';
    if (symbol) node.append(icon(symbol));
    if (label) node.append(el('span', '', label));
    return node;
  }
  function heading(symbol, title) {
    const row = el('div', 'heading');
    const h = el('h2');
    h.append(icon(symbol), el('span', '', title));
    row.append(h);
    return row;
  }
  return { el, svg, icon, button, heading };
}

// A bridge can return a value, throw, or return a rejecting Promise. Keep
// synchronous hosts synchronous and handle asynchronous failures in order.
function tryBridges(bridges, finish, reading = false) {
  function next() {
    const bridge = bridges.shift();
    if (!bridge) return finish(false);
    let value;
    try {
      value = bridge();
      if (typeof value?.then === 'function') return Promise.resolve(value).then(accept, next);
    } catch {
      return next();
    }
    return accept(value);
  }
  function accept(value) {
    return value === false || (reading && value == null) ? next() : finish(true, value);
  }
  return next();
}

function recipeStore(api, doc, view) {
  const stores = [() => api.storage, () => view.localStorage, () => memory];
  function access(write, json, finish) {
    tryBridges(stores.map(getStore => () => {
      const store = getStore();
      if (!store) return false;
      const key = store === memory ? doc : STORAGE_KEY;
      if (write) return (store.setItem ?? store.set).call(store, key, json);
      return (store.getItem ?? store.get).call(store, key);
    }), finish, !write);
  }
  let busy = false, queued;
  function write(json) {
    if (busy) {
      queued = json;
      return;
    }
    busy = true;
    access(true, json, () => {
      busy = false;
      if (queued !== undefined) {
        const latest = queued;
        queued = undefined;
        write(latest);
      }
    });
  }
  return {
    load: done => access(false, null, (_, json) => done(deserializeEasingPresets(json))),
    save: list => write(serializeEasingPresets(list)),
  };
}

function curvePath([x1, y1, x2, y2], X, Y) {
  return `M${X(0)} ${Y(0)}C${X(x1)} ${Y(y1)} ${X(x2)} ${Y(y2)} ${X(1)} ${Y(1)}`;
}

function thumbnail(svg, points) {
  const image = svg('svg', { viewBox: '0 0 72 42', 'aria-hidden': true, class: 'sbe-spark' });
  const d = curvePath(points, x => 4 + 64 * x, y => 36 - 30 * y);
  image.append(
    svg('path', { d: `${d}V36Z`, fill: 'currentColor', opacity: 0.07 }),
    svg('path', { d, stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round', fill: 'none' }),
  );
  return image;
}

function createPlot(ui, on, view, id, edit) {
  const { svg } = ui;
  const canvas = svg('svg', {
    class: 'sbe-plot', role: 'group', 'aria-label': '贝塞尔曲线，横轴为时间，纵轴为输出进度',
    preserveAspectRatio: 'none',
  });
  const defs = svg('defs');
  const gradient = svg('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 });
  gradient.append(...[0.17, 0.015].map((opacity, i) => svg('stop', {
    offset: i, 'stop-color': 'var(--sbe-jade)', 'stop-opacity': opacity,
  })));
  defs.append(gradient);
  const grid = svg('g', { class: 'sbe-grid' });
  const fill = svg('path', { fill: `url(#${id})` });
  const comparison = svg('path', { class: 'sbe-comparison' });
  const curve = svg('path', { class: 'sbe-curve' });
  const links = svg('path', { class: 'sbe-links' });
  const anchors = [0, 1].map(() => svg('circle', { class: 'sbe-anchor', r: 5 }));
  canvas.append(defs, grid, fill, comparison, links, curve, ...anchors);

  let points, reference, referenceBounds, frame, drag;
  function buildGrid(width, height, low, high) {
    const left = width < 360 ? 33 : 42, right = width - 21, bottom = height - 28;
    const X = x => left + x * (right - left);
    const Y = y => (high - y) * bottom / (high - low);
    attrs(canvas, { viewBox: `0 0 ${width} ${height}` });
    grid.replaceChildren();
    let minor = '', major = '';
    for (let i = 0; i <= 20; i++) {
      const n = i / 20;
      const vertical = `M${X(n)} 0V${bottom}`;
      if (i % 5) {
        minor += `${vertical}M${left} ${Y(n)}H${right}`;
      } else {
        major += vertical;
        if (i !== 0 && i !== 20) major += `M${left} ${Y(n)}H${right}`;
        const x = svg('text', { x: X(n), y: height - 6, 'text-anchor': 'middle' });
        const y = svg('text', { x: left - 12, y: Y(n) + 4, 'text-anchor': 'end' });
        x.textContent = y.textContent = n.toFixed(2);
        grid.append(x, y);
      }
    }
    grid.append(
      svg('path', { d: minor, class: 'sbe-minor' }),
      svg('path', { d: major, class: 'sbe-major' }),
      svg('path', { d: `M${left} ${Y(0)}H${right}M${left} ${Y(1)}H${right}`, class: 'sbe-bounds' }),
    );
    return { X, Y, width, height, low, high };
  }

  function draw(current, compared, bounds) {
    points = current;
    reference = compared;
    referenceBounds = bounds;
    const box = canvas.getBoundingClientRect();
    const width = Math.max(160, box.width || 550), height = Math.max(140, box.height || 350);
    const { peakY, minY } = bounds;
    const low = Math.min(-0.16, Math.min(minY, points[1], points[3]) - 0.10);
    const high = Math.max(1.16, Math.max(peakY, points[1], points[3]) + 0.10);
    if (!frame || frame.width !== width || frame.height !== height || frame.low !== low || frame.high !== high) {
      frame = buildGrid(width, height, low, high);
    }
    const { X, Y } = frame;
    const d = curvePath(points, X, Y);
    attrs(fill, { d: `${d}V${Y(0)}Z` });
    attrs(curve, { d });
    attrs(comparison, { d: curvePath(reference, X, Y) });
    attrs(links, { d: `M${X(0)} ${Y(0)}L${X(points[0])} ${Y(points[1])}M${X(1)} ${Y(1)}L${X(points[2])} ${Y(points[3])}` });
    handles.forEach(({ group, label }, i) => {
      const x = points[i * 2], y = points[i * 2 + 1];
      attrs(anchors[i], { cx: X(i), cy: Y(i) });
      attrs(group, { transform: `translate(${X(x)} ${Y(y)})`, 'aria-valuenow': x, 'aria-valuetext': `x ${x}, y ${y}` });
      const leftSide = x > 0.88 || (i === 0 && x > 0.12);
      attrs(label, { x: leftSide ? -16 : 16, y: -12, 'text-anchor': leftSide ? 'end' : 'start' });
    });
  }

  function move(event) {
    if (!drag || drag.pointer !== event.pointerId) return;
    // Use the coordinate system from pointerdown so extending either edge
    // of the plot cannot feed back into the next pointer position.
    const { X, Y } = drag.frame;
    const next = [...points];
    next[drag.index] = +(drag.x + (event.clientX - drag.startX) / (X(1) - X(0))).toFixed(2);
    next[drag.index + 1] = +(drag.y + (event.clientY - drag.startY) / (Y(1) - Y(0))).toFixed(2);
    edit(next);
  }
  function end(event) {
    if (!drag || (event && drag.pointer !== event.pointerId)) return;
    const { group, pointer } = drag;
    drag = null;
    if (group.hasPointerCapture?.(pointer)) group.releasePointerCapture(pointer);
  }
  const handles = [0, 2].map((index, i) => {
    const group = svg('g', {
      class: 'sbe-handle', role: 'slider', tabindex: 0, 'data-handle': i + 1,
      'aria-label': `控制点 P${i + 1}，左右调整 x，上下调整 y，Shift 加速`,
      'aria-valuemin': 0, 'aria-valuemax': 1,
    });
    const label = svg('text');
    label.textContent = `P${i + 1}`;
    group.append(svg('circle', { r: 21, fill: 'transparent' }),
      svg('circle', { r: 14, class: 'sbe-halo' }), svg('circle', { r: 8, class: 'sbe-grip' }), label);
    canvas.append(group);
    on(group, 'pointerdown', event => {
      if (drag || event.button > 0) return;
      event.preventDefault();
      group.focus?.({ preventScroll: true });
      drag = { group, index, frame, pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
        x: points[index], y: points[index + 1] };
      group.setPointerCapture?.(event.pointerId);
    });
    on(group, 'lostpointercapture', end);
    on(group, 'keydown', event => {
      const { key } = event;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
      event.preventDefault();
      const axis = index + Number(key === 'ArrowUp' || key === 'ArrowDown');
      const sign = key === 'ArrowRight' || key === 'ArrowUp' ? 1 : -1;
      const next = [...points];
      next[axis] = +(next[axis] + sign * (event.shiftKey ? 0.1 : 0.01)).toFixed(2);
      edit(next);
    });
    return { group, label };
  });
  on(view, 'pointermove', move);
  on(view, 'pointerup', end);
  on(view, 'pointercancel', end);
  on(view, 'blur', () => end());
  const resize = () => { if (points) draw(points, reference, referenceBounds); };
  const observer = view.ResizeObserver && new view.ResizeObserver(resize);
  if (observer) observer.observe(canvas);
  else on(view, 'resize', resize);
  return { canvas, draw, dispose() { end(); observer?.disconnect(); points = null; } };
}

// Highlight only known tokens. The DOM text remains exactly the exported code.
function highlight(el, code, source) {
  const tokens = source.split(/('[^']*'|@[\w-]+|\.element|\bconst\b|[\w-]+(?=\()|[\w-]+(?=:)|-?\d+(?:\.\d+)?(?:ms|px)?)/g);
  code.replaceChildren(...tokens.map((text, i) => {
    if (i % 2 === 0) return text;
    const type = /^[-\d]/.test(text) ? 'number' : /^[.@']/.test(text) ? 'string' : 'keyword';
    return el('span', type, text);
  }));
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const release = injectBezierStyles(doc);
  const ui = elements(doc);
  const { el, svg, icon, heading, button } = ui;
  const id = `sbe-${++nextId}`;
  const cleanups = [];
  let disposed = false;
  function on(target, event, handler) {
    target.addEventListener(event, handler);
    cleanups.push(() => target.removeEventListener(event, handler));
  }
  const app = attrs(el('section', 'app'), { 'aria-label': '贝塞尔缓动工坊' });
  const layout = el('div', 'layout');
  const status = attrs(el('div', 'toast'), { role: 'status' });
  let toastTimer;
  function notify(message, kind = 'success') {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return api.toast(message, kind);
      if (typeof api.toast?.[kind] === 'function') return api.toast[kind](message);
    } catch { /* Display the local status if the host is unavailable. */ }
    status.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { status.textContent = ''; }, 2200);
  }

  let points = [...EASING_PRESETS[0].points], duration = normalizeDuration();
  let comparison = linear, mode = 'translate', format = 'css';
  let currentName, source;

  const header = el('header', 'header');
  const logo = svg('svg', { class: 'sbe-logo', viewBox: '0 0 44 44', fill: 'none', 'aria-hidden': true });
  logo.append(
    svg('path', { d: 'M10 32V12M34 12V32', stroke: 'currentColor', 'stroke-width': 1.4, opacity: 0.55 }),
    svg('path', { d: 'M10 32C10 8 34 36 34 12', stroke: 'currentColor', 'stroke-width': 2.7 }),
    ...[[10, 12], [34, 32], [10, 32], [34, 12]].map(([cx, cy], i) => svg('circle', {
      cx, cy, r: i < 2 ? 2.1 : 3.25, fill: 'currentColor', opacity: i < 2 ? 0.72 : 1,
    })),
  );
  const brand = el('div', 'brand');
  brand.append(el('h1', '', '贝塞尔缓动工坊'), el('span', '', 'SVG BEZIER EASING'));
  const actions = el('div', 'actions');
  const theme = button('theme');
  const darkMedia = view.matchMedia?.('(prefers-color-scheme: dark)');
  let themeChoice;
  function syncTheme() {
    const host = root.closest?.('[data-theme="light"], [data-theme="dark"], .dark');
    const dark = themeChoice ?? (host ? host.getAttribute('data-theme') !== 'light' : !!darkMedia?.matches);
    attrs(app, { 'data-theme': dark ? 'dark' : 'light' });
    attrs(theme, { 'aria-label': dark ? '切换浅色主题' : '切换深色主题' });
    theme.replaceChildren(icon(dark ? 'sun' : 'moon'));
  }
  function listenPreference(media, change) {
    if (media?.addEventListener) on(media, 'change', change);
    else if (media?.addListener) {
      media.addListener(change);
      cleanups.push(() => media.removeListener(change));
    }
  }
  listenPreference(darkMedia, syncTheme);
  syncTheme();
  on(theme, 'click', () => {
    themeChoice = app.getAttribute('data-theme') !== 'dark';
    syncTheme();
  });
  const library = el('div', 'library');
  const toggle = attrs(button('library-toggle', '我的配方', 'folder'), { 'aria-expanded': false, 'aria-controls': `${id}-list` });
  const count = el('span', 'count');
  toggle.append(count, icon('chevron'));
  const recipesPanel = attrs(el('div', 'recipes'), { id: `${id}-list` });
  recipesPanel.hidden = true;
  library.append(toggle, recipesPanel);
  const save = button('save', '保存配方', 'bookmark');
  save.disabled = true;
  actions.append(theme, library, save);
  header.append(logo, brand, actions);

  const presets = attrs(el('div', 'presets'), { role: 'group', 'aria-label': '缓动预设' });
  const presetButtons = EASING_PRESETS.map(preset => {
    const item = attrs(button('preset'), { 'data-preset': preset.id });
    const tick = el('span', 'tick');
    tick.append(icon('check'));
    item.append(thumbnail(svg, preset.points), el('span', '', preset.name), tick);
    on(item, 'click', () => {
      points = [...preset.points];
      render();
    });
    presets.append(item);
    return item;
  });

  const comparisonInputs = [];
  function comparisonPicker(label) {
    const picker = el('div', 'picker');
    const select = attrs(el('select'), { 'aria-label': label, title: '选择对照曲线，同步更新虚线和预览轨道' });
    for (const preset of comparisons) select.append(attrs(el('option', '', preset.name), { value: preset.id }));
    select.value = comparison.id;
    comparisonInputs.push(select);
    picker.append(select, icon('chevron'));
    on(select, 'change', () => {
      comparison = comparisons.find(item => item.id === select.value) ?? linear;
      for (const input of comparisonInputs) input.value = comparison.id;
      render();
    });
    return picker;
  }

  const editor = el('section', 'editor');
  const editorTitle = heading('curve', '曲线编辑器');
  const legend = el('div', 'legend');
  const compareLabel = el('div', 'compare-label');
  compareLabel.append(el('span', '', '对照'), comparisonPicker('虚线对照曲线'));
  legend.append(el('span', '', '当前曲线'), compareLabel);
  const reverse = button('reverse', '翻转入↔出', 'reverse');
  reverse.title = '反向播放当前缓动曲线，再次翻转可还原';
  on(reverse, 'click', () => {
    points = reverseBezier(points);
    render();
  });
  editorTitle.append(legend, reverse);
  const plot = createPlot(ui, on, view, `${id}-fill`, next => {
    points = normalizeBezier(next);
    render(true);
  });
  const fields = el('div', 'fields');
  const inputs = ['x1', 'y1', 'x2', 'y2'].map((name, i) => {
    const label = el('label', 'coordinate');
    const input = attrs(el('input'), { type: 'number', 'aria-label': name, name, step: 0.01,
      min: i % 2 ? -0.6 : 0, max: i % 2 ? 1.6 : 1, inputmode: 'decimal' });
    label.append(el('span', '', name), input);
    fields.append(label);
    on(input, 'input', () => {
      if (input.value === '' || !Number.isFinite(Number(input.value))) return;
      const next = [...points];
      next[i] = Number(input.value);
      points = normalizeBezier(next);
      render(true, input);
    });
    on(input, 'change', () => render());
    on(input, 'blur', () => { input.value = displayNumber(points[i]); });
    return input;
  });
  const time = el('label', 'time');
  const slider = attrs(el('input'), { type: 'range', min: 100, max: 1200, step: 1, 'aria-label': '时长（毫秒）' });
  const ms = el('output');
  time.append(icon('clock'), el('span', '', '时长'), slider, ms);
  on(slider, 'input', () => {
    duration = normalizeDuration(Number(slider.value));
    render(true);
  });
  on(slider, 'change', () => play());
  editor.append(editorTitle, plot.canvas, fields, time);

  const preview = el('section', 'preview');
  const previewTitle = heading('preview', '动效预览');
  const replay = button('replay', '重播预览', 'replay');
  previewTitle.append(replay);
  on(replay, 'click', () => play());
  const modes = attrs(el('div', 'modes'), { role: 'group', 'aria-label': '预览模式' });
  const modeButtons = [['translate', '位移'], ['scale', '缩放'], ['opacity', '透明']].map(([value, name]) => {
    const item = attrs(button('mode', name, value), { 'data-mode': value });
    modes.append(item);
    on(item, 'click', () => { mode = value; render(); });
    return item;
  });
  const tracks = el('div', 'tracks');
  const activeName = el('span', 'active-name');
  const picker = comparisonPicker('对照曲线');
  const travelers = [activeName, picker].map((control, i) => {
    const lane = el('div', 'lane');
    const label = el('div', 'lane-label');
    label.append(el('span', '', i ? '对照曲线' : '当前曲线'), control);
    const track = attrs(el('div', 'track'), { 'aria-hidden': true });
    const traveler = el('div', 'traveler');
    traveler.append(el('div', 'tile'));
    track.append(traveler);
    lane.append(label, track);
    tracks.append(lane);
    return traveler;
  });
  const reduced = view.matchMedia?.('(prefers-reduced-motion: reduce)');
  const motionNote = el('p', 'motion-note', '系统已开启“减少动态效果”，两轨仅显示终态。');
  preview.append(previewTitle, modes, tracks, motionNote);
  let animations = [], playTimer;
  function stop() {
    clearTimeout(playTimer);
    for (const animation of animations) animation.cancel();
    animations = [];
  }
  function play() {
    stop();
    replay.disabled = !!reduced?.matches;
    motionNote.hidden = !replay.disabled;
    if (disposed || replay.disabled) return;
    const frames = {
      translate: { transform: ['translateX(0)', 'translateX(100%)'] },
      scale: { transform: ['scale(0.35)', 'scale(1)'] },
      opacity: { opacity: [0.08, 1] },
    }[mode];
    travelers.forEach((node, i) => {
      const values = i ? comparison.points : points;
      const animation = node.animate?.(frames, { duration, easing: `cubic-bezier(${values.join(', ')})` });
      if (animation) animations.push(animation);
    });
  }
  listenPreference(reduced, play);

  const output = el('section', 'export');
  const outputTitle = heading('code', '代码导出');
  const copy = button('copy', '复制代码', 'copy');
  outputTitle.append(copy);
  const formats = attrs(el('div', 'formats'), { role: 'group', 'aria-label': '导出格式' });
  const formatButtons = [['css', 'CSS transition'], ['keyframes', '@keyframes'], ['motion', 'motion'], ['waapi', 'WAAPI'], ['gsap', 'GSAP']]
    .map(([value, name]) => {
      const item = attrs(button('format', name), { 'data-format': value });
      formats.append(item);
      on(item, 'click', () => { format = value; renderCode(); });
      return item;
    });
  const pre = attrs(el('pre', 'source'), { tabindex: 0, 'aria-label': '导出代码' });
  const code = el('code');
  pre.append(code);
  output.append(outputTitle, formats, pre);
  function renderCode() {
    formatButtons.forEach(b => attrs(b, { 'aria-pressed': b.getAttribute('data-format') === format }));
    source = exportEasingSnippet(points, duration, format);
    highlight(el, code, source);
    pre.scrollTop = 0;
  }
  function copyText(text, subject, selectFallback) {
    tryBridges([
      () => typeof api.clipboard === 'function' ? api.clipboard(text) : api.clipboard.writeText(text),
      () => !disposed && view.navigator.clipboard.writeText(text),
      () => {
        if (disposed || !selectFallback()) return false;
        if (!doc.execCommand?.('copy')) return false;
        view.getSelection()?.removeAllRanges();
        return true;
      },
    ], ok => ok ? notify(`${subject}已复制`) : notify(`请选中${subject}并按 Ctrl+C 或 ⌘C 复制`, 'info'));
  }
  on(copy, 'click', () => {
    const text = source;
    copyText(text, '代码', () => {
      if (text !== source) return false;
      const selection = view.getSelection();
      const range = doc.createRange();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    });
  });

  const store = recipeStore(api, doc, view);
  let recipes = [];
  const recipeTotal = el('strong', '', '正在读取配方…');
  const recipeList = el('div', 'recipe-list');
  const tools = el('div', 'recipe-tools');
  const backup = button('copy-json', '复制配方 JSON', 'copy');
  const paste = button('paste-json', '粘贴导入', 'paste');
  backup.disabled = paste.disabled = true;
  tools.append(backup, paste);
  const transfer = el('div', 'transfer');
  transfer.hidden = true;
  const hint = attrs(el('p'), { id: `${id}-hint` });
  const json = attrs(el('textarea', 'recipe-json'), {
    rows: 5, spellcheck: false, 'aria-label': '配方 JSON', 'aria-describedby': `${id}-hint ${id}-error`,
    placeholder: '在这里粘贴配方 JSON 数组',
  });
  const error = attrs(el('p', 'import-error'), { role: 'alert', id: `${id}-error` });
  const controls = el('div', 'recipe-tools');
  const cancel = button('close-json', '收起');
  const apply = button('import-json', '导入并替换');
  controls.append(cancel, apply);
  transfer.append(hint, json, error, controls);
  recipesPanel.append(recipeTotal, tools, transfer, recipeList);

  // A delayed clipboard response must not overwrite manual edits or a new draft.
  let transferVersion = 0;
  function closeTransfer() {
    transferVersion++;
    transfer.hidden = true;
    json.value = '';
  }
  function clearError() {
    error.textContent = '';
    attrs(json, { 'aria-invalid': false });
  }
  function showTransfer(readOnly, text) {
    clearError();
    transfer.hidden = false;
    json.readOnly = apply.hidden = readOnly;
    hint.textContent = readOnly ? '选中下方文本即可手动复制备份。' : '粘贴 1–8 条配方。验证通过后将替换当前列表。';
    json.value = text;
    json.focus();
    json.select();
  }
  on(cancel, 'click', closeTransfer);
  on(json, 'input', () => { transferVersion++; clearError(); });
  on(backup, 'click', () => {
    const text = serializeEasingPresets(recipes);
    const version = ++transferVersion;
    copyText(text, '配方 JSON', () => {
      if (version !== transferVersion) return false;
      showTransfer(true, text);
      return true;
    });
  });
  on(paste, 'click', () => {
    const version = ++transferVersion;
    showTransfer(false, json.readOnly ? '' : json.value);
    tryBridges([
      () => api.clipboard.readText(),
      () => !disposed && version === transferVersion && view.navigator.clipboard.readText(),
    ], (ok, text) => {
      if (disposed || version !== transferVersion) return;
      if (ok && typeof text === 'string' && text.trim()) json.value = text;
      else hint.textContent = '请手动粘贴 1–8 条配方。验证通过后将替换当前列表。';
    }, true);
  });
  on(apply, 'click', () => {
    transferVersion++;
    try {
      recipes = parseEasingBackup(json.value);
    } catch (reason) {
      error.textContent = reason.message;
      attrs(json, { 'aria-invalid': true });
      json.focus();
      return;
    }
    commitRecipes();
    paste.focus();
    notify(`已导入 ${recipes.length} 条配方`);
  });
  function openLibrary(open) {
    recipesPanel.hidden = !open;
    if (!open) closeTransfer();
    attrs(toggle, { 'aria-expanded': open });
  }
  function renderRecipes() {
    count.textContent = recipes.length || '';
    save.disabled = recipes.length >= RECIPE_LIMIT;
    save.title = save.disabled ? '最多保存 8 套配方，请先删除一套' : '保存当前曲线与时长';
    backup.disabled = !recipes.length;
    paste.disabled = false;
    recipeTotal.textContent = `我的配方 · ${recipes.length} / ${RECIPE_LIMIT}`;
    recipeList.replaceChildren();
    if (!recipes.length) recipeList.append(el('p', '', '暂无配方，点击「保存配方」收藏当前曲线。'));
    recipes.forEach(({ name, points, durationMs }, i) => {
      const row = el('div', 'recipe');
      const restore = attrs(button('restore'), { 'data-restore': i, 'aria-label': `恢复 ${name}` });
      const text = el('span');
      text.append(el('b', '', name), el('small', '', `${points.join(', ')} · ${durationMs}ms`));
      restore.append(thumbnail(svg, points), text);
      const remove = attrs(button('remove', '', 'delete'), { 'data-delete': i, 'aria-label': `删除 ${name}` });
      row.append(restore, remove);
      recipeList.append(row);
    });
  }
  function commitRecipes() {
    closeTransfer();
    store.save(recipes);
    renderRecipes();
  }
  on(toggle, 'click', () => openLibrary(recipesPanel.hidden));
  on(doc, 'click', event => {
    if (!recipesPanel.hidden && !event.composedPath().includes(library)) openLibrary(false);
  });
  on(app, 'keydown', event => {
    if (event.key === 'Escape' && !recipesPanel.hidden) {
      openLibrary(false);
      toggle.focus();
    }
  });
  on(save, 'click', () => {
    if (save.disabled) return;
    let name = currentName, suffix = 1;
    while (recipes.some(item => item.name === name)) name = `${currentName} ${++suffix}`;
    recipes.push({ name, points: [...points], durationMs: duration });
    commitRecipes();
    notify(`已保存配方「${name}」`);
  });
  on(recipeList, 'click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.hasAttribute('data-delete')) {
      recipes.splice(Number(target.getAttribute('data-delete')), 1);
      commitRecipes();
      notify('配方已删除');
    } else if (target.hasAttribute('data-restore')) {
      const recipe = recipes[Number(target.getAttribute('data-restore'))];
      points = [...recipe.points];
      duration = recipe.durationMs;
      render();
      openLibrary(false);
      toggle.focus();
    }
  });
  store.load(list => {
    if (disposed) return;
    recipes = list;
    renderRecipes();
  });

  function displayNumber(n) {
    return Number(n.toFixed(2)) === n ? n.toFixed(2) : String(n);
  }
  function render(editing = false, focused = null) {
    currentName = '自定义曲线';
    presetButtons.forEach((b, i) => {
      const preset = EASING_PRESETS[i];
      const active = points.every((p, j) => preset.points[j] === p);
      if (active) currentName = preset.name;
      attrs(b, { 'aria-pressed': active });
    });
    activeName.textContent = currentName;
    const a = sampleBezierCurve(points, 1), b = sampleBezierCurve(comparison.points, 1);
    plot.draw(points, comparison.points, b);
    inputs.forEach((input, i) => {
      if (input !== focused || Number(input.value) !== points[i]) input.value = displayNumber(points[i]);
    });
    slider.value = String(duration);
    slider.style.setProperty('--sbe-percent', `${(duration - 100) / 11}%`);
    ms.textContent = `${duration} ms`;
    modeButtons.forEach(b => attrs(b, { 'aria-pressed': b.getAttribute('data-mode') === mode }));
    attrs(tracks, { 'data-mode': mode });
    // Reserve the same travel distance on both lanes, including excursions.
    const before = -Math.min(a.minY, b.minY), after = Math.max(a.peakY, b.peakY) - 1;
    const unit = 100 / (1 + before + after);
    tracks.style.setProperty('--sbe-before', `${before * unit}%`);
    tracks.style.setProperty('--sbe-after', `${after * unit}%`);
    renderCode();
    if (editing) {
      stop();
      playTimer = setTimeout(play, 110);
    } else play();
  }

  const workspace = el('div', 'workspace');
  workspace.append(editor, preview, output);
  layout.append(header, presets, workspace);
  app.append(layout, status);
  root.append(app);
  render();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      clearTimeout(toastTimer);
      for (const remove of cleanups) remove();
      plot.dispose();
      app.remove();
      release();
    },
  };
}
