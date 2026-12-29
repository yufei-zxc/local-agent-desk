import {
  GRADIENT_PRESETS, boundedNumber, parseHex, normalizeStops, reverseStops, distributeStopsEvenly,
  normalizeGradientConfig, normalizeGlassConfig, gradientImage, glassStyleValues,
  computeStopContrast, buildGradientCss, buildGlassCss, buildCssVariablesSnippet, buildTailwindGlassClass,
} from './glass-core.mjs';
import { injectGlassStyles } from './glass-styles.mjs';

const STORAGE_KEY = 'css-gradient-glass:v1';
const MAX_STOPS = 8;
const memory = new WeakMap();

// Host storage accepts structured values. Web Storage always receives JSON.
function storageTiers(api, doc) {
  const tiers = [];
  function addWebStorage(store) {
    if (store) tiers.push({
      read: () => store.getItem(STORAGE_KEY),
      write: value => store.setItem(STORAGE_KEY, JSON.stringify(value)),
    });
  }
  try {
    const store = api.storage;
    if (store?.get || store?.set) {
      tiers.push({ read: () => store.get(STORAGE_KEY), write: value => store.set(STORAGE_KEY, value) });
    } else addWebStorage(store);
  } catch { /* The host may deny storage access. */ }
  try { addWebStorage(doc.defaultView?.localStorage ?? globalThis.localStorage); }
  catch { /* Sandboxed documents may throw even on property access. */ }
  tiers.push({ read: () => memory.get(doc), write: value => memory.set(doc, value) });
  return tiers;
}

const icons = {
  dice: 'M4 4Q4 2 6 2H18Q20 2 20 4V20Q20 22 18 22H6Q4 22 4 20Z M8 6.5h.01M16 6.5h.01M12 12h.01M8 17.5h.01M16 17.5h.01',
  moon: 'M20.8 13A9 9 0 0 1 11 3.2 9 9 0 1 0 20.8 13Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19',
  eye: 'M1.5 12Q12-4 22.5 12 12 28 1.5 12ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  eyeOff: 'M3 3l18 18M9 5q7-2 13 7l-3 4M6 6l-4 6q6 10 15 6M9 9a4 4 0 0 0 6 6',
  expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  shrink: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  palette: 'M12 2a10 10 0 1 0 0 20c2 0 3-1.5 2-3s0-3 1.5-3H18a4 4 0 0 0 4-4c0-4-4-8-10-8ZM6 12h.1M9 7.5h.1M14 7h.1M18 10.5h.1',
  check: 'm5 12 4.5 4.5L19 7',
  layers: 'm12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5',
  sliders: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  plus: 'M5 12h14M12 5v14',
  delete: 'M3 6h18M9 6V3h6v3M5 6l1.2 13q.2 2 2 2h7.6q1.8 0 2-2L19 6M10 10v7M14 10v7',
  copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM15 5q0-2-2-2H5q-2 0-2 2v8q0 2 2 2',
  code: 'm7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  wind: 'M3 8h9a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M5 16h8a3 3 0 1 1-3 3',
};

function newInspiration() {
  const hue = Math.random() * 360;
  const direction = Math.random() < 0.5 ? -1 : 1;
  const stops = [0, 50, 100].map((position, i) => {
    const h = hue + direction * i * 34;
    const l = 0.8 - i * 0.17;
    const a = 0.76 * Math.min(l, 1 - l);
    const rgb = [0, 8, 4].map(n => {
      const k = (n + h / 30 + 12) % 12;
      const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(v * 255).toString(16).padStart(2, '0');
    });
    return { color: `#${rgb.join('')}`, position };
  });
  return { angle: Math.floor(Math.random() * 72) * 5, stops };
}

function intermediateStop(stops) {
  let left = stops[0], right = stops[1];
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].position - stops[i - 1].position > right.position - left.position) {
      left = stops[i - 1];
      right = stops[i];
    }
  }
  const color = [1, 3, 5].map(i => {
    const channel = stop => Number.parseInt(stop.color.slice(i, i + 2), 16);
    return Math.round((channel(left) + channel(right)) / 2).toString(16).padStart(2, '0');
  }).join('');
  return { color: `#${color.toUpperCase()}`, position: Math.round((left.position + right.position) / 2) };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const releaseStyles = injectGlassStyles(doc);
  const stores = storageTiers(api, doc);
  const listeners = [], stopListeners = [];
  let disposed = false, edited = false, toastTimer;
  let gradient = normalizeGradientConfig(), glass = normalizeGlassConfig();
  let selected = gradient.stops[1];
  let theme = 'auto';

  function node(tag, className = '', text) {
    const el = doc.createElement(tag);
    if (className) el.className = `cgg-${className}`;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `cgg-icon cgg-icon-${name}`);
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', icons[name]);
    svg.append(path);
    return svg;
  }
  function on(el, type, handler, group = listeners) {
    el.addEventListener(type, handler);
    group.push(() => el.removeEventListener(type, handler));
  }
  function clear(group) {
    for (const remove of group.splice(0)) remove();
  }
  function button(action, label, symbol, handler, iconOnly = false, group) {
    const el = node('button', 'button');
    el.type = 'button';
    el.dataset.action = action;
    if (symbol) el.append(icon(symbol));
    if (iconOnly) {
      el.title = label;
      el.setAttribute('aria-label', label);
    } else el.append(node('span', '', label));
    on(el, 'click', handler, group);
    return el;
  }
  function input(type, name, label) {
    const el = node('input');
    el.type = type;
    el.name = name;
    el.setAttribute('aria-label', label);
    return el;
  }
  function dropdown(label, options, update) {
    const el = node('select', 'select');
    el.setAttribute('aria-label', label);
    for (const [value, text] of options) {
      const option = node('option', '', text);
      option.value = value;
      el.append(option);
    }
    on(el, 'change', () => {
      if (options.some(([key]) => key === el.value)) update(el.value);
    });
    return el;
  }

  const app = node('section');
  app.className = 'cgg';
  app.setAttribute('aria-label', 'CSS 渐变与玻璃拟态生成器');
  const systemTheme = win.matchMedia?.('(prefers-color-scheme: dark)');
  if (systemTheme) {
    const updateSystem = () => { app.dataset.system = systemTheme.matches ? 'dark' : 'light'; };
    updateSystem();
    on(systemTheme, 'change', updateSystem);
  }
  const toast = node('div', 'toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  async function notify(message, type = 'success') {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return await api.toast(message, type);
      if (api.toast?.[type]) return await api.toast[type](message);
    } catch { /* Use the inline status instead. */ }
    if (disposed) return;
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2200);
  }

  // Serialize writes, coalescing intermediate pointer movements while a write is pending.
  let saving = false, pending = null;
  async function save() {
    pending = { gradient: normalizeGradientConfig(gradient), glass: { ...glass }, theme };
    if (saving) return;
    saving = true;
    while (pending && !disposed) {
      const snapshot = pending;
      pending = null;
      for (const store of stores) {
        if (disposed) break;
        try {
          const result = store.write(snapshot);
          if (result?.then) await result;
          break;
        } catch { /* Try the next tier. */ }
      }
    }
    saving = false;
  }
  async function restore() {
    for (const store of stores) {
      if (disposed || edited) return;
      let value;
      try {
        value = store.read();
        if (value?.then) value = await value;
        if (typeof value === 'string') value = JSON.parse(value);
      } catch { continue; }
      if (disposed || edited) return;
      if (!Array.isArray(value?.gradient?.stops)) continue;
      const { stops, warnings } = normalizeStops(value.gradient.stops.slice(0, MAX_STOPS));
      gradient = normalizeGradientConfig({ ...value.gradient, stops });
      glass = normalizeGlassConfig(value.glass);
      theme = ['light', 'dark'].includes(value.theme) ? value.theme : 'auto';
      selected = gradient.stops[1];
      syncAll();
      if (warnings.length) notify(warnings[0], 'warning');
      return;
    }
  }
  async function copy(text, name) {
    for (const getClipboard of [() => api.clipboard, () => win.navigator?.clipboard]) {
      if (disposed) return;
      try {
        const clipboard = getClipboard();
        if (typeof clipboard === 'function') await clipboard(text);
        else if (clipboard?.writeText) await clipboard.writeText(text);
        else continue;
      } catch { continue; }
      notify(`${name}已复制`);
      return;
    }
    notify('复制失败，请检查剪贴板权限。', 'error');
  }

  const workspace = node('div', 'workspace');
  const header = node('header', 'header');
  const brand = node('div', 'brand');
  const title = node('div', 'title');
  title.append(node('h1', '', '渐变与玻璃拟态'), node('span', '', 'CSS Gradient Glass'));
  const random = button('random', '随机灵感', 'dice', () => chooseGradient(newInspiration()));
  const themeToggle = button('theme', '切换浅色 / 深色主题', 'moon', () => {
    const dark = win.getComputedStyle(app).getPropertyValue('--cgg-dark').trim() === '1';
    theme = dark ? 'light' : 'dark';
    app.dataset.scheme = theme;
    commit();
  }, true);
  themeToggle.append(icon('sun'));
  header.append(brand, title, random, themeToggle);

  const layout = node('div', 'layout');
  const showcase = node('div', 'showcase');
  const canvas = node('div', 'canvas');
  const stage = node('div', 'stage');
  const card = node('div', 'card');
  const badge = node('span', 'badge');
  const ratio = node('span');
  badge.append(icon('check'), ratio);
  const cardTop = node('div', 'card-top');
  cardTop.append(node('div', 'card-mark'), badge);
  const recommendation = node('div', 'recommendation');
  const foreground = node('strong');
  recommendation.append(node('span', '', '推荐文字色'), node('i'), foreground);
  card.append(cardTop, node('div', 'card-title', 'Glassmorphism'), recommendation);
  for (const size of ['large', 'medium', 'small']) stage.append(node('div', `orb cgg-${size}`));
  stage.append(card);
  const tools = node('div', 'tools');
  const live = node('span', 'live', '实时预览');
  const visibility = button('preview', '仅显示渐变', 'eye', () => {
    stage.hidden = !stage.hidden;
    visibility.setAttribute('aria-pressed', String(stage.hidden));
    visibility.replaceChildren(icon(stage.hidden ? 'eyeOff' : 'eye'));
    visibility.title = stage.hidden ? '显示玻璃效果' : '仅显示渐变';
  }, true);
  visibility.setAttribute('aria-pressed', 'false');
  tools.append(live, visibility);
  if (canvas.requestFullscreen && doc.fullscreenEnabled) {
    const expand = button('fullscreen', '切换全屏预览', 'expand', async () => {
      try {
        if (doc.fullscreenElement === canvas) await doc.exitFullscreen();
        else await canvas.requestFullscreen();
      } catch { notify('无法进入全屏预览。', 'error'); }
    }, true);
    on(doc, 'fullscreenchange', () => {
      expand.replaceChildren(icon(doc.fullscreenElement === canvas ? 'shrink' : 'expand'));
    });
    tools.append(expand);
  }
  canvas.append(stage, tools);

  const presets = node('section', 'presets');
  const presetTitle = node('h2', 'heading');
  presetTitle.append(icon('palette'), node('span', '', '渐变预设'));
  const swatches = node('div', 'swatches');
  const presetButtons = GRADIENT_PRESETS.map(preset => {
    const swatch = button('preset', preset.name, null, () => chooseGradient(preset));
    swatch.dataset.preset = preset.id;
    const sample = node('span', 'sample');
    sample.style.backgroundImage = gradientImage(preset);
    sample.append(icon('check'));
    swatch.prepend(sample);
    swatches.append(swatch);
    return { swatch, image: gradientImage(preset) };
  });
  presets.append(presetTitle, swatches);
  showcase.append(canvas, presets);

  const panel = node('section', 'panel');
  const tabs = node('div', 'tabs');
  tabs.setAttribute('role', 'tablist');
  const gradientPanel = node('div', 'gradient-panel');
  const glassPanel = node('div', 'glass-panel');
  const panels = [gradientPanel, glassPanel];
  const tabButtons = ['渐变色标', '玻璃参数'].map((name, i) => {
    const tab = button(i ? 'glass-tab' : 'gradient-tab', name, i ? 'layers' : 'sliders', () => switchTab(i));
    tab.setAttribute('role', 'tab');
    panels[i].setAttribute('role', 'tabpanel');
    panels[i].setAttribute('aria-label', name);
    on(tab, 'keydown', event => {
      if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        switchTab(1 - i);
        tabButtons[1 - i].focus();
      }
    });
    tabs.append(tab);
    return tab;
  });
  function switchTab(index) {
    panels.forEach((body, i) => {
      body.hidden = i !== index;
      tabButtons[i].tabIndex = i === index ? 0 : -1;
      tabButtons[i].setAttribute('aria-selected', String(i === index));
    });
    if (index === 1 && stage.hidden) visibility.click();
  }
  switchTab(0);

  function numberField(label, name, max, unit, read, update, group) {
    const box = node('label', 'number');
    const field = input('number', name, label);
    field.min = '0';
    field.max = String(max);
    field.step = 'any';
    const sync = () => { field.value = String(read()); };
    on(field, 'input', () => {
      if (field.value !== '') update(boundedNumber(field.value, 0, max, read()));
    }, group);
    on(field, 'change', sync, group);
    on(field, 'blur', sync, group);
    box.append(field, node('span', '', unit));
    sync();
    return { box, field, sync };
  }

  const syncControls = [];
  function rangeControl(label, name, max, unit, read, update) {
    const control = node('div', 'control');
    const heading = node('div', 'line');
    const caption = node('span', '', label);
    const slider = input('range', name, label);
    slider.min = '0';
    slider.max = String(max);
    function syncSlider() {
      slider.value = String(read());
      slider.style.setProperty('--cgg-progress', `${read() * 100 / max}%`);
    }
    const number = numberField(`${label}数值`, `${name}-value`, max, unit, read, value => {
      update(value);
      syncSlider();
      commit();
    });
    on(slider, 'input', () => {
      update(boundedNumber(slider.value, 0, max, read()));
      syncSlider();
      number.sync();
      commit();
    });
    syncControls.push(() => { syncSlider(); number.sync(); });
    heading.append(caption, number.box);
    control.append(heading, slider);
    return {
      control,
      setLabel(text) {
        caption.textContent = text;
        slider.setAttribute('aria-label', text);
        number.field.setAttribute('aria-label', `${text}数值`);
      },
    };
  }

  function colorField(label, name, read, update, group) {
    const box = node('div', 'color');
    const chip = node('label', 'chip');
    const picker = input('color', name, label);
    const hex = input('text', `${name}-hex`, `${label} HEX`);
    hex.maxLength = 7;
    hex.autocomplete = 'off';
    hex.spellcheck = false;
    function sync() {
      hex.value = picker.value = read();
      chip.style.backgroundColor = read();
    }
    on(picker, 'input', () => {
      update(parseHex(picker.value) ?? read());
      sync();
    }, group);
    on(hex, 'input', () => {
      const value = parseHex(hex.value);
      if (value && hex.value.length === 7) {
        update(value);
        chip.style.backgroundColor = picker.value = value;
      }
    }, group);
    on(hex, 'change', () => {
      const value = parseHex(hex.value);
      if (!value) notify('颜色无效，请使用 #RGB 或 #RRGGBB，已恢复原值。', 'warning');
      else if (value !== read()) update(value);
      sync();
    }, group);
    on(hex, 'keydown', event => {
      if (event.key === 'Escape') sync();
      if (event.key === 'Enter') hex.blur();
    }, group);
    chip.append(picker);
    box.append(chip, hex);
    sync();
    return { box, sync };
  }

  const types = node('div', 'types');
  const typeButtons = [['linear', '线性'], ['radial', '径向'], ['conic', '锥形']].map(([type, label]) => {
    const choice = button(type, label, null, () => {
      gradient.type = type;
      syncType();
      commit();
    });
    choice.prepend(node('i', `type-${type}`));
    types.append(choice);
    return choice;
  });
  const angle = rangeControl('渐变角度', 'angle', 360, '°', () => gradient.angle, value => { gradient.angle = value; });
  const radial = node('div', 'radial');
  const shape = dropdown('径向形状', [['circle', '圆形'], ['ellipse', '椭圆']], value => {
    gradient.shape = value;
    commit();
  });
  radial.append(shape);
  for (const axis of ['X', 'Y']) {
    const key = `center${axis}`;
    const center = numberField(`中心 ${axis}`, key, 100, '%', () => gradient[key], value => {
      gradient[key] = value;
      commit();
    });
    center.box.prepend(node('span', '', axis));
    radial.append(center.box);
    syncControls.push(center.sync);
  }
  function syncType() {
    for (const el of typeButtons) el.setAttribute('aria-pressed', String(el.dataset.action === gradient.type));
    angle.setLabel(gradient.type === 'conic' ? '起始角度' : '渐变角度');
    angle.control.hidden = gradient.type === 'radial';
    radial.hidden = !angle.control.hidden;
    shape.value = gradient.shape;
  }

  const stopsHeading = node('div', 'line cgg-stops-heading');
  const add = button('add-stop', '添加色标', 'plus', () => {
    if (gradient.stops.length >= MAX_STOPS) return;
    sortStops();
    selected = intermediateStop(gradient.stops);
    gradient.stops.push(selected);
    sortStops();
    renderStops();
    commit();
  });
  function arrangeStops(transform) {
    // Track the selected stop by identity, even for repeated colors or positions.
    const direction = transform === reverseStops ? -1 : 1;
    const order = [...gradient.stops].sort((a, b) => direction * (a.position - b.position));
    gradient.stops = transform(gradient.stops);
    selected = gradient.stops[order.indexOf(selected)];
    renderStops();
    commit();
  }
  stopsHeading.append(
    node('span', '', '色标列表'),
    button('reverse-stops', '反转色标', null, () => arrangeStops(reverseStops)),
    button('distribute-stops', '等距分布', null, () => arrangeStops(distributeStopsEvenly)),
    add,
  );
  const rail = node('div', 'rail');
  const rows = node('div', 'rows');
  const markers = new Map();
  function sortStops() {
    gradient.stops.sort((a, b) => a.position - b.position);
  }
  function selectStop(stop) {
    selected = stop;
    paintContrast();
  }
  function renderStops() {
    clear(stopListeners);
    markers.clear();
    rail.replaceChildren();
    rows.replaceChildren();
    add.disabled = gradient.stops.length >= MAX_STOPS;
    gradient.stops.forEach((stop, index) => {
      const label = `色标 ${index + 1}`;
      const row = node('div', 'stop-row');
      const marker = input('range', 'stop-position', `${label}位置`);
      marker.min = '0';
      marker.max = '100';
      marker.step = 'any';
      marker.value = String(stop.position);
      marker.style.setProperty('--cgg-ink', stop.color);
      const color = colorField(label, 'stop-color', () => stop.color, value => {
        selected = stop;
        stop.color = value;
        marker.style.setProperty('--cgg-ink', value);
        commit();
      }, stopListeners);
      const position = numberField(`${label}位置数值`, 'stop-value', 100, '%', () => stop.position, value => {
        selected = stop;
        stop.position = value;
        marker.value = String(value);
        commit();
      }, stopListeners);
      const remove = button('remove-stop', `删除${label}`, 'delete', () => {
        if (gradient.stops.length <= 2) return;
        gradient.stops.splice(gradient.stops.indexOf(stop), 1);
        if (selected === stop) selected = gradient.stops[0];
        renderStops();
        commit();
      }, true, stopListeners);
      remove.disabled = gradient.stops.length <= 2;
      function reorder() {
        // Keep the active native thumb in place until the drag is complete.
        sortStops();
        gradient.stops.forEach((item, i) => { markers.get(item).row.style.order = String(i); });
      }
      on(marker, 'input', () => {
        selected = stop;
        stop.position = boundedNumber(marker.value, 0, 100, stop.position);
        position.sync();
        commit();
      }, stopListeners);
      on(marker, 'change', reorder, stopListeners);
      on(position.field, 'change', reorder, stopListeners);
      on(marker, 'focus', () => selectStop(stop), stopListeners);
      on(row, 'focusin', () => selectStop(stop), stopListeners);
      on(row, 'click', () => selectStop(stop), stopListeners);
      markers.set(stop, { row, marker });
      rail.append(marker);
      row.append(color.box, position.box, remove);
      rows.append(row);
    });
  }
  gradientPanel.append(node('div', 'type-label', '渐变类型'), types, angle.control, radial, stopsHeading, rail, rows);

  const tint = colorField('玻璃底色', 'glass-color', () => glass.color, value => {
    glass.color = value;
    commit();
  });
  const tintLine = node('div', 'line');
  tintLine.append(node('span', '', '玻璃底色'), tint.box);
  glassPanel.append(tintLine);
  for (const [key, text, max, unit, scale] of [
    ['blur', '模糊度', 100, 'px', 1], ['opacity', '不透明度', 100, '%', 100],
    ['saturation', '饱和度', 300, '%', 1], ['radius', '圆角', 100, 'px', 1],
    ['borderOpacity', '边框不透明度', 100, '%', 100],
  ]) {
    const read = () => Math.round(glass[key] * scale * 1000) / 1000;
    glassPanel.append(rangeControl(text, key, max, unit, read, value => {
      glass[key] = boundedNumber(value / scale, 0, max / scale, glass[key]);
    }).control);
  }
  const fallbackLine = node('div', 'line');
  const fallback = dropdown('导出降级样式', [
    ['opaque', '不透明背景'], ['reduced-motion', '减少动态效果'], ['none', '不附加'],
  ], value => {
    glass.fallback = value;
    commit();
  });
  fallbackLine.append(node('span', '', '导出降级样式'), fallback);
  glassPanel.append(fallbackLine);

  const actions = node('div', 'actions');
  actions.append(
    button('copy-gradient', '复制渐变 CSS', 'copy', () => copy(buildGradientCss(gradient), '渐变 CSS')),
    button('copy-glass', '复制毛玻璃 CSS', 'layers', () => copy(buildGlassCss(glass), '毛玻璃 CSS')),
    button('copy-variables', '复制变量片段', 'code', () => copy(buildCssVariablesSnippet(gradient, glass), '变量片段')),
    button('copy-tailwind', '复制 Tailwind 类', 'wind', () => copy(buildTailwindGlassClass(glass), 'Tailwind 类')),
  );
  panel.append(tabs, gradientPanel, glassPanel, actions);
  layout.append(showcase, panel);
  workspace.append(header, layout);
  app.append(workspace, toast);
  root.append(app);

  function paintContrast() {
    for (const [stop, { row, marker }] of markers) {
      row.dataset.selected = marker.dataset.selected = String(stop === selected);
    }
    const { white, black, recommended } = computeStopContrast(selected.color);
    const contrast = Math.max(white, black);
    foreground.textContent = recommended;
    card.style.color = recommended;
    badge.dataset.lightText = String(white > black);
    badge.title = `色标 ${selected.color} 与文字 ${recommended} 的 WCAG 对比度（普通文本）`;
    ratio.textContent = `${contrast.toFixed(2)}:1 · ${contrast >= 7 ? 'AAA' : 'AA'}`;
  }
  function paint() {
    const image = gradientImage(gradient);
    canvas.style.backgroundImage = image;
    rail.style.backgroundImage = gradientImage({ type: 'linear', angle: 90, stops: gradient.stops });
    for (const preset of presetButtons) preset.swatch.setAttribute('aria-pressed', String(image === preset.image));
    const values = glassStyleValues(glass);
    card.style.backgroundColor = values.background;
    card.style.webkitBackdropFilter = values.filter;
    card.style.backdropFilter = values.filter;
    card.style.border = values.border;
    card.style.borderRadius = values.radius;
    card.style.boxShadow = values.shadow;
    paintContrast();
  }
  function commit() {
    edited = true;
    paint();
    save();
  }
  function syncAll() {
    app.dataset.scheme = theme;
    syncType();
    tint.sync();
    fallback.value = glass.fallback;
    for (const sync of syncControls) sync();
    renderStops();
    paint();
  }
  function chooseGradient(config) {
    gradient = normalizeGradientConfig(config);
    selected = gradient.stops[1];
    edited = true;
    syncAll();
    save();
  }
  syncAll();
  restore();
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      pending = null;
      clearTimeout(toastTimer);
      clear(stopListeners);
      clear(listeners);
      app.remove();
      releaseStyles();
    },
  };
}
