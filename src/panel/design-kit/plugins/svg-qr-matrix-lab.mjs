import {
  checkQrContrast, deserializeQrPrefs, encodeQrMatrix, exportQrSvg,
  formatCardPayload, formatWifiPayload, getQrCapacity, getQrDrawing, getQrSvgParts, serializeQrPrefs,
} from './qr-core.mjs';
import { injectQrStyles } from './qr-styles.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const STORAGE_KEY = 'svg-qr-matrix-lab:prefs:v1';
const EXAMPLE = 'https://example.invalid';
const STUDIO = '示例工作室';
const LEVELS = [['L', '7%'], ['M', '15%'], ['Q', '25%'], ['H', '30%']];
const PALETTE = [['墨黑', '#000000'], ['翡翠玉', '#007459'], ['黛青', '#2C4058'], ['深海', '#174B9B']];
const ICONS = {
  logo: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h2v3h-2zM20 14h1v1h-1zM14 21h2M20 18v3h-1',
  shield: 'M12 2 3.5 5.5v6c0 5 4.6 8.5 8.5 10.5 3.9-2 8.5-5.5 8.5-10.5v-6zM8 12l2.7 2.7L16 9',
  text: 'M4 7V4h16v3M12 4v16M8 20h8',
  wifi: 'M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 20h.01',
  card: 'M2 5h20v14H2zM6 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0M5 16a3 3 0 0 1 6 0M14 10h5M14 14h3',
  code: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  link: 'M10 13.8a5 5 0 0 0 7.2.1l3.2-3.3a5 5 0 0 0-7-7L11.5 5.5M14 10.2a5 5 0 0 0-7.2-.1l-3.2 3.3a5 5 0 0 0 7 7l1.9-1.9',
  language: 'M3 5h12M9 2v3M6 8c1.5 3.5 3.5 5.5 6 7M13 5c-.8 5.8-4.7 10-10 12M12 21l5-12 5 12M14 17h6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  settings: 'M3 6h4m4 0h10M3 18h10m4 0h4M7 4h4v4H7zM13 16h4v4h-4zM3 12h11m4 0h3M14 10h4v4h-4z',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  square: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  round: 'M3 6.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M14 6.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M3 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M14 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0',
  check: 'M4 12l5 5L20 6',
  scan: 'M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4M3 15v4a2 2 0 0 0 2 2h4m6 0h4a2 2 0 0 0 2-2v-4M3 12h18',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  image: 'M3 3h18v18H3zM3 17l5-5 4 4 4-5 5 5M9 8a1 1 0 1 0-2 0 1 1 0 1 0 2 0',
};

let memoryPrefs;

// The host may use synchronous Web Storage or asynchronous get/set methods.
// Try each backend lazily, including when merely reading localStorage throws.
function preferenceStore(api, view) {
  const memory = { get: () => memoryPrefs, set: (_, value) => { memoryPrefs = value; } };
  const backends = [() => api.storage, () => view.localStorage, () => memory];
  let active = 0;
  function access(value) {
    const index = active;
    const fallback = () => {
      active = Math.max(active, index + 1);
      return access(value);
    };
    try {
      const store = backends[index]();
      const get = store?.get ?? store?.getItem;
      const set = store?.set ?? store?.setItem;
      if (typeof get !== 'function' || typeof set !== 'function') return fallback();
      const result = value === undefined ? get.call(store, STORAGE_KEY) : set.call(store, STORAGE_KEY, value);
      return result?.then ? Promise.resolve(result).catch(fallback) : result;
    } catch {
      return fallback();
    }
  }
  // Serialize async writes so a slow earlier update cannot overwrite a later one.
  let pending;
  return {
    load: () => access(),
    save(prefs) {
      const json = serializeQrPrefs(prefs);
      const result = pending ? pending.then(() => access(json)) : access(json);
      if (result?.then) {
        pending = result;
        result.then(() => { if (pending === result) pending = undefined; });
      }
    },
  };
}

function svgNode(parent, tag, attributes) {
  const element = parent.ownerDocument.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  parent.appendChild(element);
  return element;
}

function element(parent, tag, className, text) {
  const node = parent.ownerDocument.createElement(tag);
  if (className) node.className = `qm-${className}`;
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

function icon(parent, name) {
  const svg = svgNode(parent, 'svg', {
    class: 'qm-icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  });
  svgNode(svg, 'path', { d: ICONS[name] });
}

function heading(parent, name, title) {
  const row = element(parent, 'div', 'row');
  const h = element(row, 'h2', 'title');
  icon(h, name);
  element(h, 'span', '', title);
  return row;
}

// Form fields stay in this mount's DOM. A render reads only the active panel;
// no draft or formatted payload is passed to the preferences store.
function createEditor(parent, { button, group, listen, render }) {
  const editor = element(parent, 'section', 'card');
  const capacity = element(heading(editor, 'text', '输入内容'), 'div', 'capacity');
  capacity.title = 'UTF-8 字节数 / 当前版本容量';
  capacity.setAttribute('aria-live', 'polite');
  element(capacity, 'span', '', 'UTF-8');
  const count = element(capacity, 'span', 'count');
  const usage = element(capacity, 'span', 'usage');
  const modes = group(editor, '内容模式', 'segments');
  const text = element(editor, 'div', 'text-panel');
  const wifi = element(editor, 'div', 'template');
  const card = element(editor, 'div', 'template');
  const panels = [text, wifi, card];
  let active = text;
  const tabs = [['文本 / 链接', 'link'], ['Wi-Fi', 'wifi'], ['极简名片', 'card']].map(([label, name], i) =>
    button(modes, 'mode', label, name, () => {
      active = panels[i];
      showPanel();
      render();
    }));

  function bind(field, label, event = 'input') {
    field.setAttribute('aria-label', label);
    field.setAttribute('autocomplete', 'off');
    field.setAttribute('autocapitalize', 'off');
    field.spellcheck = false;
    listen(field, event, render);
    return field;
  }
  function control(panel, key, label, type = 'text') {
    const container = element(panel, 'label', type === 'checkbox' ? 'check' : 'control');
    const select = type === 'select';
    if (type !== 'checkbox') element(container, 'span', 'label', label);
    const field = element(container, select ? 'select' : 'input', key);
    if (!select) field.type = type;
    if (type === 'checkbox') element(container, 'span', '', label);
    return bind(field, label, select || type === 'checkbox' ? 'change' : 'input');
  }

  const input = bind(element(text, 'textarea', 'input'), '二维码内容');
  input.rows = 3;
  input.placeholder = '输入文字或网址，实时生成二维码…';
  input.value = EXAMPLE;
  const ssid = control(wifi, 'ssid', '网络名称 (SSID)');
  const security = control(wifi, 'security', '安全类型', 'select');
  for (const value of ['nopass', 'WPA', 'WEP']) {
    element(security, 'option', '', value === 'nopass' ? '开放网络' : value).value = value;
  }
  const pass = control(wifi, 'pass', 'Wi-Fi 密码', 'password');
  const hidden = control(wifi, 'hidden', '隐藏网络', 'checkbox');
  const name = control(card, 'name', '姓名');
  const org = control(card, 'org', '组织');
  const url = control(card, 'url', '网址', 'url');
  const note = control(card, 'note', '备注');

  function resetWifi(example) {
    ssid.value = example ? 'Studio-Guest' : '';
    security.value = 'nopass';
    pass.value = '';
    hidden.checked = false;
  }
  function resetCard(example) {
    name.value = example ? STUDIO : '';
    url.value = example ? EXAMPLE : '';
    org.value = note.value = '';
  }
  resetWifi(true);
  resetCard(true);

  const shortcuts = element(editor, 'div', 'shortcuts');
  function populate(value) {
    if (active === text) input.value = value;
    if (active === wifi) resetWifi(Boolean(value));
    if (active === card) resetCard(Boolean(value));
    render();
    const first = active === wifi ? ssid : active === card ? name : input;
    first.focus();
  }
  const link = button(shortcuts, 'chip', '网址示例', 'link', () => populate(EXAMPLE));
  const chinese = button(shortcuts, 'chip', '中文示例', 'language', () => populate(STUDIO));
  const sample = button(shortcuts, 'chip', '填入示例', 'reset', () => populate(true));
  button(shortcuts, 'plain', '清空输入', 'trash', () => populate(''));
  function showPanel() {
    panels.forEach((panel, i) => {
      panel.hidden = panel !== active;
      tabs[i].setAttribute('aria-pressed', String(panel === active));
    });
    link.hidden = chinese.hidden = active !== text;
    sample.hidden = active === text;
  }
  showPanel();

  return {
    read() {
      if (active === wifi) {
        pass.disabled = security.value === 'nopass';
        if (pass.disabled) pass.value = '';
        pass.placeholder = pass.disabled ? '开放网络无需填写' : '输入网络密码';
        if (!ssid.value) return { hint: '请填写网络名称 (SSID)' };
        if (!pass.disabled && !pass.value) return { hint: '请填写 Wi-Fi 密码' };
        return { payload: formatWifiPayload({
          ssid: ssid.value, pass: pass.value, security: security.value, hidden: hidden.checked,
        }) };
      }
      if (active === card) {
        return {
          payload: formatCardPayload({ name: name.value, org: org.value, url: url.value, note: note.value }),
          hint: '请填写姓名或组织',
        };
      }
      return { payload: input.value, hint: '输入内容后，二维码将在这里显示' };
    },
    measure(length, limit) {
      const overflow = length > limit;
      count.textContent = `${length} / ${limit} 字节`;
      usage.textContent = `${Math.round(length * 100 / limit)}%`;
      capacity.setAttribute('data-error', String(overflow));
      input.setAttribute('aria-invalid', String(active === text && overflow));
    },
    erase() {
      input.value = '';
      resetWifi(false);
      security.value = hidden.value = '';
      resetCard(false);
    },
  };
}

function paintPng(canvas, context, qr, options) {
  const { side, fg, bg, runs } = getQrDrawing(qr, options);
  const scale = 32;
  canvas.width = canvas.height = scale * side;
  context.fillStyle = bg;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = fg;
  for (const { x, y, width, dot } of runs) {
    if (!dot) {
      context.fillRect(x * scale, y * scale, width * scale, scale);
      continue;
    }
    for (let i = 0; i < width; i++) {
      context.beginPath();
      context.arc((x + i + 0.5) * scale, (y + 0.5) * scale, scale / 2, 0, Math.PI * 2);
      context.fill();
    }
  }
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const releaseStyle = injectQrStyles(doc);
  const store = preferenceStore(api, view);
  const listeners = [];
  const downloads = new Map();
  const urlApi = view.URL ?? globalThis.URL;
  let disposed = false;
  let dirty = false;
  let prefs = deserializeQrPrefs(null);
  let drawingOptions;
  let qr;
  let revision = 0;
  let noticeTimer;

  function listen(node, type, callback) {
    node.addEventListener(type, callback);
    listeners.push(() => node.removeEventListener(type, callback));
  }

  function button(parent, className, label, name, callback) {
    const btn = element(parent, 'button', className);
    btn.type = 'button';
    if (name) icon(btn, name);
    if (label) element(btn, 'span', '', label);
    listen(btn, 'click', callback);
    return btn;
  }

  function group(parent, label, className) {
    const node = element(parent, 'div', className);
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', label);
    return node;
  }

  const app = element(root, 'div', 'lab');
  const wrap = element(app, 'div', 'wrap');
  const header = element(wrap, 'header', 'head');
  const brand = element(header, 'div', 'brand');
  icon(element(brand, 'div', 'logo'), 'logo');
  const brandText = element(brand, 'div', 'brand-text');
  element(brandText, 'div', 'eyebrow', 'QR MATRIX LAB');
  element(brandText, 'h1', '', 'SVG 二维码生成器');
  const privacy = element(header, 'div', 'privacy');
  icon(privacy, 'shield');
  element(privacy, 'span', '', '纯离线运行 · 输入内容不会上传或保存');

  const body = element(wrap, 'div', 'body');
  const tools = element(body, 'div', 'tools');
  const editor = createEditor(tools, { button, group, listen, render });

  const settings = element(tools, 'section', 'card');
  const settingsHead = heading(settings, 'settings', '生成设置');
  button(settingsHead, 'plain', '恢复默认', 'reset', () => update(deserializeQrPrefs(null)));
  const fields = element(settings, 'div', 'fields');
  const ecField = element(fields, 'div', 'field');
  element(ecField, 'div', 'label', '纠错等级');
  const ecGroup = group(ecField, '纠错等级', 'segments');
  const levels = LEVELS.map(([level, rate]) => {
    const btn = button(ecGroup, 'level', level, null, () => update({ ecLevel: level }));
    element(btn, 'small', '', rate);
    btn.title = `约可恢复 ${rate} 的码字`;
    return btn;
  });

  const zoneField = element(fields, 'label', 'line');
  element(zoneField, 'span', 'label', '静区大小');
  const zone = element(zoneField, 'input', 'range');
  zone.type = 'range';
  zone.min = '2';
  zone.max = '6';
  zone.step = '1';
  zone.setAttribute('aria-label', '静区大小');
  const zoneText = element(zoneField, 'span', 'zone');
  listen(zone, 'input', () => update({ quietZone: Number(zone.value) }));

  const shapeField = element(fields, 'div', 'line');
  element(shapeField, 'span', 'label', '码点样式');
  const shapeGroup = group(shapeField, '码点样式', 'segments');
  const square = button(shapeGroup, 'shape', '经典方格', 'square', () => update({ rounded: false }));
  const round = button(shapeGroup, 'shape', '柔和圆点', 'round', () => update({ rounded: true }));

  const paletteField = element(fields, 'div', 'field');
  const paletteHead = element(paletteField, 'div', 'row');
  element(paletteHead, 'div', 'label', '配色预设');
  const badge = element(paletteHead, 'span', 'contrast');
  icon(badge, 'check');
  const contrast = element(badge, 'span');
  const palette = group(paletteField, '配色预设', 'palette');
  const colors = PALETTE.map(([name, fg]) => {
    const btn = button(palette, 'color', '', null, () => update({ fg, bg: '#FFFFFF' }));
    const swatch = element(btn, 'span', 'swatch');
    swatch.style.backgroundColor = fg;
    icon(swatch, 'check');
    element(btn, 'span', '', name);
    return btn;
  });
  const warning = element(fields, 'div', 'warning');
  warning.setAttribute('role', 'status');

  const preview = element(body, 'section', 'preview');
  const status = element(heading(preview, 'scan', '实时预览'), 'span', 'status');
  const stage = element(preview, 'div', 'stage');
  const frame = element(stage, 'div', 'frame');
  const message = element(stage, 'div', 'message');
  message.setAttribute('role', 'status');
  const meta = element(preview, 'dl', 'meta');
  const values = ['版本', '矩阵尺寸', '纠错率', '掩码编号'].map(label => {
    const item = element(meta, 'div');
    element(item, 'dt', '', label);
    return element(item, 'dd');
  });

  const actions = element(preview, 'div', 'actions');
  const downloadSvg = button(actions, 'primary', '下载 SVG', 'download', () => {
    if (!qr) return;
    try {
      const BlobClass = view.Blob ?? globalThis.Blob;
      download(new BlobClass([exportQrSvg(qr, drawingOptions)], { type: 'image/svg+xml;charset=utf-8' }), 'svg');
    } catch { notify('无法下载 SVG，请复制源码。', 'error'); }
  });
  const canvas = doc.createElement('canvas');
  let context;
  try { context = canvas.getContext?.('2d'); } catch { /* Canvas is optional. */ }
  const png = button(actions, 'secondary', '下载 PNG', 'image', savePng);
  png.hidden = !context || typeof canvas.toBlob !== 'function';
  const copy = button(actions, 'secondary', '复制 SVG 源码', 'copy', () => copySource('SVG 源码'));
  const cssCopy = button(actions, 'secondary', '复制 CSS Data URI', 'code', () => copySource('CSS Data URI'));
  const manual = element(preview, 'textarea', 'manual');
  manual.setAttribute('autocomplete', 'off');
  manual.readOnly = true;
  manual.hidden = true;
  const notice = element(stage, 'div', 'notice');
  notice.setAttribute('role', 'status');
  notice.hidden = true;

  function update(changes) {
    dirty = true;
    prefs = { ...prefs, ...changes };
    store.save(prefs);
    render();
  }

  function renderSettings() {
    const { ecLevel, rounded, quietZone, fg, bg } = prefs;
    levels.forEach((btn, i) => btn.setAttribute('aria-pressed', String(LEVELS[i][0] === ecLevel)));
    zone.value = String(quietZone);
    zoneText.textContent = `${quietZone} 模块`;
    zone.setAttribute('aria-valuetext', zoneText.textContent);
    square.setAttribute('aria-pressed', String(!rounded));
    round.setAttribute('aria-pressed', String(rounded));
    colors.forEach((btn, i) => btn.setAttribute('aria-pressed', String(PALETTE[i][1] === fg.toUpperCase())));
    const { ratio, ok, warning: reason } = checkQrContrast(fg, bg);
    contrast.textContent = `对比度 ${ratio.toFixed(1)}:1`;
    badge.setAttribute('data-warn', String(!ok));
    const notes = [];
    // Protect the preview and exports from inverted or faint stored colors.
    drawingOptions = ok ? prefs : { ...prefs, fg: '#000000', bg: '#FFFFFF' };
    if (!ok) notes.push(`${reason} 已切换为黑白输出。`);
    if (quietZone < 4) notes.push('静区不足 4 模块，可能影响扫码。');
    warning.hidden = !notes.length;
    warning.textContent = notes.join(' ');
  }

  function render() {
    revision++;
    manual.value = '';
    manual.hidden = notice.hidden = true;
    frame.replaceChildren();
    renderSettings();
    qr = null;
    const { ecLevel } = prefs;
    let error = '';
    const { payload = '', hint } = editor.read();
    if (payload.length) {
      try { qr = encodeQrMatrix(payload, { ecLevel }); }
      catch (err) { error = err.message; }
    }
    const length = qr?.byteLength ?? new TextEncoder().encode(payload).length;
    const limit = qr?.maxBytes ?? getQrCapacity(error ? 6 : 1, ecLevel);
    editor.measure(length, limit);
    status.textContent = qr ? '已生成' : error ? '超出容量' : '待输入';
    status.setAttribute('data-ready', String(!!qr));
    frame.hidden = !qr;
    message.hidden = !!qr;
    message.textContent = qr ? '' : error || hint;
    for (const btn of [downloadSvg, png, copy, cssCopy]) btn.disabled = !qr;
    const info = qr ? [
      `V${qr.version}`, `${qr.size} × ${qr.size}`,
      `${ecLevel} · ${LEVELS.find(([key]) => key === ecLevel)[1]}`, `#${qr.mask}`,
    ] : ['—', '—', '—', '—'];
    values.forEach((value, i) => { value.textContent = info[i]; });
    if (!qr) return;
    const parts = getQrSvgParts(qr, drawingOptions);
    const svg = svgNode(frame, 'svg', { ...parts.svg, role: 'img', 'aria-label': '二维码预览' });
    svgNode(svg, 'rect', parts.rect);
    svgNode(svg, 'path', parts.path);
  }

  async function notify(text, type = 'success') {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return await api.toast(text, type);
      if (typeof api.toast?.show === 'function') return await api.toast.show(text, type);
    } catch { /* Show local feedback if host notifications are unavailable. */ }
    if (disposed) return;
    clearTimeout(noticeTimer);
    notice.textContent = text;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 2600);
  }

  async function copySource(format) {
    if (!qr) return;
    const current = revision;
    const svg = exportQrSvg(qr, drawingOptions);
    const source = format === 'CSS Data URI' ? `url("data:image/svg+xml,${encodeURIComponent(svg)}")` : svg;
    for (const getClipboard of [() => api.clipboard, () => view.navigator?.clipboard]) {
      if (disposed || revision !== current) return;
      try {
        const clipboard = getClipboard();
        const write = typeof clipboard === 'function' ? clipboard : clipboard?.writeText ?? clipboard?.copyText;
        if (typeof write !== 'function' || await write.call(clipboard, source) === false) continue;
        if (!disposed && revision === current) {
          manual.hidden = true;
          manual.value = '';
          notify(`已复制 ${format}`);
        }
        return;
      } catch { /* Continue with the next clipboard backend. */ }
    }
    if (disposed || revision !== current) return;
    manual.value = source;
    manual.setAttribute('aria-label', `${format}，请手动复制`);
    manual.hidden = false;
    manual.focus();
    manual.select();
    notify('无法访问剪贴板，请手动复制已选中的内容。', 'info');
  }

  function releaseUrl(url) {
    clearTimeout(downloads.get(url));
    downloads.delete(url);
    urlApi.revokeObjectURL(url);
  }

  function download(blob, ext) {
    if (disposed) return;
    const url = urlApi.createObjectURL(blob);
    downloads.set(url, setTimeout(() => releaseUrl(url), 1000));
    const anchor = element(app, 'a');
    anchor.hidden = true;
    anchor.download = `qr-matrix.${ext}`;
    anchor.href = url;
    try { anchor.click(); } finally { anchor.remove(); }
    notify(`已开始下载 ${ext.toUpperCase()}`);
  }

  function savePng() {
    if (!qr || png.hidden) return;
    const fail = () => notify('无法导出 PNG，请下载 SVG。', 'error');
    try {
      paintPng(canvas, context, qr, drawingOptions);
      canvas.toBlob(blob => {
        if (!blob) return fail();
        try { download(blob, 'png'); } catch { fail(); }
      }, 'image/png');
    } catch { fail(); }
    finally { canvas.width = 0; } // toBlob snapshots pixels before returning.
  }

  function restore(json) {
    if (disposed || dirty) return;
    prefs = deserializeQrPrefs(json);
    render();
  }
  const saved = store.load();
  if (saved?.then) {
    render();
    saved.then(restore);
  } else restore(saved);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of listeners) remove();
      listeners.length = 0;
      clearTimeout(noticeTimer);
      for (const url of downloads.keys()) releaseUrl(url);
      editor.erase();
      manual.value = '';
      qr = null;
      frame.replaceChildren();
      app.remove();
      releaseStyle();
    },
  };
}
