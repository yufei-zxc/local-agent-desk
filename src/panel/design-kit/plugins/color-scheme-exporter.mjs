import {
  SCALE_STEPS, BRAND_PRESETS, hexToRgb, rgbToHex, generateColorScale,
  normalizeTokenName, buildSemanticTokens, auditSemanticContrast, exportTokens,
} from './tokens-core.mjs';
import { injectTokensStyles } from './tokens-styles.mjs';

const DEFAULTS = { baseHex: BRAND_PRESETS[0].hex, name: 'brand', curve: 'balanced', format: 'css' };
const CURVES = { vivid: '鲜艳', balanced: '均衡', muted: '柔和' };
const FORMATS = { css: 'CSS', tailwind: 'Tailwind', json: 'JSON', scss: 'SCSS' };
const MIME_TYPES = { css: 'text/css', tailwind: 'text/javascript', json: 'application/json', scss: 'text/x-scss' };
const STORAGE_KEY = 'color-scheme-exporter:preferences';
let memory;
const isPromise = value => typeof value?.then === 'function';

// 宿主可以是异步键值存储，也可以提供标准 Web Storage 接口。
// 同步存储立即可用；异步操作串行提交，避免快速切换时旧偏好覆盖新值。
function preferences(api, view) {
  const layers = [() => api.storage, () => view.localStorage];
  let level = 0;
  let pending;

  function access(snapshot, index = level) {
    if (index === layers.length) {
      if (snapshot) memory = snapshot;
      return memory;
    }
    const fallback = () => {
      if (index === level) level++;
      return access(snapshot, index + 1);
    };
    const decode = value => {
      if (snapshot) return value === false ? fallback() : undefined;
      const record = typeof value === 'string' ? JSON.parse(value) : value;
      // 上次写入可能曾因配额不足而降级；空记录仍可继续查找。
      return record ?? access(undefined, index + 1);
    };
    try {
      const store = layers[index]();
      const web = typeof store?.getItem === 'function' && typeof store.setItem === 'function';
      let result;
      if (web) {
        result = snapshot ? store.setItem(STORAGE_KEY, JSON.stringify(snapshot)) : store.getItem(STORAGE_KEY);
      } else if (typeof store?.get === 'function' && typeof store.set === 'function') {
        result = snapshot ? store.set(STORAGE_KEY, snapshot) : store.get(STORAGE_KEY);
      } else {
        return fallback();
      }
      return isPromise(result) ? Promise.resolve(result).then(decode).catch(fallback) : decode(result);
    } catch {
      return fallback();
    }
  }

  return snapshot => {
    const result = pending ? pending.then(() => access(snapshot)) : access(snapshot);
    if (isPromise(result)) {
      pending = result;
      result.then(() => { if (pending === result) pending = undefined; });
    }
    return result;
  };
}

function canonicalHex(value) {
  const { r, g, b } = hexToRgb(value);
  return rgbToHex(r, g, b);
}

function restore(saved) {
  const result = { ...DEFAULTS };
  if (!saved || typeof saved !== 'object') return result;
  try { result.baseHex = canonicalHex(saved.baseHex); } catch { /* 忽略损坏的颜色 */ }
  result.name = normalizeTokenName(saved.name);
  if (typeof saved.curve === 'string' && Object.hasOwn(CURVES, saved.curve)) result.curve = saved.curve;
  if (typeof saved.format === 'string' && Object.hasOwn(FORMATS, saved.format)) result.format = saved.format;
  return result;
}

const ICONS = {
  swatches: 'M4 3h6v15a3 3 0 0 1-6 0z M10 10l6-6 4 4-10.8 12 M15 14h6v7H7 M7 17.7v.6',
  reset: 'M3 11a9 9 0 1 1 2 7 M3 4v7h7',
  picker: 'M14 6l4-4 4 4-4 4 M12 5l7 7 M13 7 4 16v4h4l9-9 M3 21l1-1',
  palette: 'M12 3a9 9 0 0 0 0 18h1a2 2 0 0 0 1.5-3.4A2.2 2.2 0 0 1 16 14h2a3 3 0 0 0 3-3c0-4.4-4-8-9-8z M7 12h.4 M9 8h.4 M14 7.5h.4 M17.5 10h.4',
  copy: 'M10 9h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z M4 15a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2',
  download: 'M12 3v12 M6.5 10l5.5 5.5 5.5-5.5 M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
  check: 'M4 12l5 5L20 6',
  layers: 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  code: 'M7 6l-6 6 6 6 M17 6l6 6-6 6 M14 3l-4 18',
  light: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5 19 19 M19 5l-1.5 1.5 M6.5 17.5 5 19',
  dark: 'M20.8 14A9.1 9.1 0 0 1 10 3.2 9 9 0 1 0 20.8 14z',
};

export function mount(root, api = {}) {
  if (!root?.ownerDocument || typeof root.appendChild !== 'function') {
    throw new TypeError('请传入有效的插件挂载元素。');
  }
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const store = preferences(api, view);
  const unlisten = [];
  let disposed = false;
  let edited = false;
  let state, scale, snippet, noticeTimer;
  let copyId = 0;

  function on(node, event, handler) {
    node.addEventListener(event, handler);
    unlisten.push(() => node.removeEventListener(event, handler));
  }

  function element(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = `cse-${className}`;
    for (const child of children) {
      node.appendChild(typeof child === 'string' ? doc.createTextNode(child) : child);
    }
    return node;
  }

  function icon(name) {
    const svg = tag => doc.createElementNS('http://www.w3.org/2000/svg', tag);
    const node = svg('svg');
    node.setAttribute('viewBox', '0 0 24 24');
    node.setAttribute('aria-hidden', 'true');
    const path = svg('path');
    path.setAttribute('d', ICONS[name]);
    node.appendChild(path);
    return node;
  }

  function button(className, action, ...children) {
    const node = element('button', className, ...children);
    node.type = 'button';
    on(node, 'click', action);
    return node;
  }

  function input(type, label) {
    const node = element('input', type);
    node.type = type;
    node.setAttribute('aria-label', label);
    node.autocomplete = 'off';
    node.spellcheck = false;
    return node;
  }

  const notice = element('div', 'notice');
  notice.setAttribute('role', 'status');
  async function notify(message, kind) {
    if (disposed) return;
    const id = copyId;
    try {
      if (typeof api.toast === 'function') return await api.toast(message, kind);
      if (typeof api.toast?.[kind] === 'function') return await api.toast[kind](message);
    } catch { /* 宿主通知不可用时显示插件内提示 */ }
    if (disposed || id !== copyId) return;
    clearTimeout(noticeTimer);
    notice.textContent = message;
    notice.setAttribute('data-visible', 'true');
    noticeTimer = setTimeout(() => notice.setAttribute('data-visible', 'false'), 1800);
  }

  async function copy(text, message) {
    const id = ++copyId;
    for (const get of [() => api.clipboard, () => view.navigator?.clipboard]) {
      if (disposed || id !== copyId) return;
      try {
        const clipboard = get();
        if (!clipboard) continue;
        const result = typeof clipboard === 'function' ? clipboard(text) : clipboard.writeText(text);
        if (await result === false) continue;
      } catch { continue; }
      if (id === copyId) notify(message, 'success');
      return;
    }
    if (id === copyId) notify('复制失败，请检查剪贴板权限。', 'error');
  }

  const heading = (glyph, text) => element('h3', 'heading', icon(glyph), text);
  const top = element('header', 'header',
    element('span', 'logo', icon('swatches')),
    element('h2', 'title', '品牌色阶生成器'),
    element('span', 'subtitle', 'Color Scheme Exporter'),
    button('reset', () => setState(DEFAULTS), icon('reset'), '重置'));

  const pickerInput = input('color', '选择主色');
  const picker = element('span', 'picker', pickerInput, icon('picker'));
  const hex = input('text', '主色 HEX');
  const name = input('text', 'Token 名称');
  const error = element('span', 'error');
  error.setAttribute('role', 'alert');
  const field = (label, ...nodes) => element('div', 'field', element('span', 'label', label), ...nodes);
  const presets = BRAND_PRESETS.map(({ name: label, hex: value }) => {
    const item = button('preset', () => setState({ baseHex: value }), icon('check'));
    item.style.setProperty('--chip', value);
    item.title = `${label} ${value}`;
    item.setAttribute('aria-label', label);
    return item;
  });

  function choices(key, values) {
    const items = Object.entries(values).map(([value, label]) => {
      const item = button('option', () => setState({ [key]: value }), label);
      item.setAttribute(`data-${key}`, value);
      return item;
    });
    const group = element('div', key, ...items);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', key === 'format' ? '导出格式' : '风格曲线');
    return { group, select: value => items.forEach(item => {
      item.setAttribute('aria-pressed', String(item.getAttribute(`data-${key}`) === value));
    }) };
  }
  const curves = choices('curve', CURVES);
  const formats = choices('format', FORMATS);
  const controls = element('div', 'controls',
    field('主色 HEX', element('div', 'input', picker, hex), error),
    field('Token 名称', element('div', 'input', element('span', 'prefix', '--'), name)),
    field('快捷品牌色', element('div', 'presets', ...presets)),
    field('风格曲线', curves.group));

  function editHex(event) {
    edited = true;
    let baseHex;
    try { baseHex = canonicalHex(hex.value); } catch {
      hex.setAttribute('aria-invalid', 'true');
      error.textContent = '请使用 #RGB 或 #RRGGBB';
      return;
    }
    setState({ baseHex }, event.type === 'input' ? hex : null);
  }
  for (const event of ['input', 'change']) {
    on(pickerInput, event, () => setState({ baseHex: canonicalHex(pickerInput.value) }));
    on(hex, event, editHex);
    on(name, event, () => setState({ name: normalizeTokenName(name.value) }, event === 'input' ? name : null));
  }
  on(hex, 'keydown', event => {
    if (event.key === 'Escape') setState({ baseHex: state.baseHex });
    if (event.key === 'Enter') editHex(event);
  });

  const swatches = SCALE_STEPS.map((step, i) => {
    const value = element('span', 'hex');
    const node = button('swatch', () => copy(scale[i].hex, `已复制 ${scale[i].hex}`),
      element('span', 'step', String(step)), icon('copy'), value);
    node.setAttribute('data-step', String(step));
    return { node, value };
  });
  const palette = element('section', 'panel', controls,
    element('div', 'row', heading('palette', '品牌色阶'),
      element('span', 'hint', icon('copy'), '点击色块复制 HEX')),
    element('div', 'scale', ...swatches.map(({ node }) => node)));

  function modeCard(mode, label) {
    const badge = element('span', 'badge', 'Aa');
    const card = element('section', 'mode',
      element('h4', 'mode-title', icon(mode), label, badge));
    const rows = new Map();
    function update(tokens) {
      for (const key of ['surface', 'surfaceAlt', 'border', 'text', 'textMuted', 'accent', 'accentSoft']) {
        card.style.setProperty(`--${key}`, tokens[key]);
      }
      badge.style.color = scale.find(tone => tone.hex === tokens.accent).textColor;
      for (const [key, color] of Object.entries(tokens)) {
        if (!rows.has(key)) {
          const value = element('span', 'token-value');
          const dot = element('span', 'dot');
          const row = button('token', () => copy(value.textContent, `已复制 ${key} · ${value.textContent}`),
            dot, element('span', 'token-name', key), value);
          card.appendChild(row);
          rows.set(key, { row, value, dot });
        }
        const { row, value, dot } = rows.get(key);
        dot.style.backgroundColor = color;
        value.textContent = color;
        row.title = `复制 ${label} ${key} · ${color}`;
      }
    }
    return { card, update };
  }
  const light = modeCard('light', '浅色模式');
  const dark = modeCard('dark', '深色模式');
  const auditSummary = element('span', 'audit-summary');
  auditSummary.setAttribute('aria-live', 'polite');
  const auditHead = element('tr', '', element('th', '', '模式'));
  const auditBody = element('tbody');
  const auditTable = element('table', 'audit',
    element('caption', '', 'AA 对比度审计', auditSummary),
    element('thead', '', auditHead), auditBody);
  const scores = [];

  function createAuditRows(audit) {
    const labels = { text: '主文字', textMuted: '次文字', accent: '强调色' };
    for (const { foreground, background } of audit.light) {
      const column = element('th', '', background === 'surfaceAlt' ? '次背景文字' : labels[foreground]);
      column.setAttribute('scope', 'col');
      column.title = `${foreground} / ${background}`;
      auditHead.appendChild(column);
    }
    for (const [mode, title] of [['light', '浅色'], ['dark', '深色']]) {
      const heading = element('th', '', title);
      heading.setAttribute('scope', 'row');
      const row = element('tr', '', heading);
      row.setAttribute('data-mode', mode);
      for (let i = 0; i < audit[mode].length; i++) {
        const value = doc.createTextNode('');
        const grade = element('strong');
        const score = element('span', 'score', value, grade);
        row.appendChild(element('td', '', score));
        scores.push({ score, value, grade });
      }
      auditBody.appendChild(row);
    }
  }

  function renderAudit() {
    const audit = auditSemanticContrast(scale, state.name);
    if (!scores.length) createAuditRows(audit);
    const checks = [...audit.light, ...audit.dark];
    const summary = `${checks.filter(item => item.aa).length}/${checks.length} 项达标`;
    if (auditSummary.textContent !== summary) auditSummary.textContent = summary;
    auditSummary.setAttribute('data-pass', String(audit.allAA));
    checks.forEach(({ foreground, background, ratio, aa, aaa }, i) => {
      const { score, value, grade } = scores[i];
      const limit = (!aa && ratio === 4.5) || (!aaa && ratio === 7) ? '<' : '';
      value.textContent = `${limit}${ratio.toFixed(2)}:1 `;
      grade.textContent = aaa ? 'AAA' : aa ? 'AA' : '未达';
      score.setAttribute('data-pass', String(aa));
      score.title = `${foreground} / ${background} · ${value.textContent}${aa ? grade.textContent : '未达 AA'}`;
    });
  }

  const preview = element('section', 'panel',
    element('div', 'row', heading('layers', '语义 Token 预览')),
    element('div', 'modes', light.card, dark.card), auditTable);

  function download() {
    const { name, format } = state;
    const isTailwind = format === 'tailwind';
    const content = isTailwind ? `export default ${snippet};\n` : snippet;
    const link = element('a');
    const urls = view.URL ?? globalThis.URL;
    let url;
    try {
      if (!('download' in link) || typeof urls?.revokeObjectURL !== 'function') {
        throw new Error('浏览器不支持文件下载');
      }
      const BlobType = view.Blob ?? globalThis.Blob;
      const blob = new BlobType([content], { type: `${MIME_TYPES[format]};charset=utf-8` });
      url = urls.createObjectURL(blob);
      link.href = url;
      link.download = `${name}-tokens.${isTailwind ? 'js' : format}`;
      link.hidden = true;
      panel.appendChild(link);
      link.click();
    } catch {
      notify('下载失败，请使用「复制代码」。', 'error');
    } finally {
      link.parentNode?.removeChild(link);
      if (url) queueMicrotask(() => urls.revokeObjectURL(url));
    }
  }

  const code = element('code', 'code');
  const pre = element('pre', 'pre', code);
  pre.tabIndex = 0;
  pre.setAttribute('aria-label', '导出代码');
  const downloadButton = button('download', download, icon('download'), element('span', '', '下载导出文件'));
  downloadButton.setAttribute('aria-label', '下载导出文件');
  const exportPanel = element('section', 'panel',
    element('div', 'row', heading('code', '代码导出'),
      element('div', 'actions', downloadButton,
        button('copy', () => copy(snippet, '已复制导出代码'), icon('copy'), '复制代码'))),
    element('div', 'editor', formats.group, pre));

  // 用文本节点保留原始换行和缩进，色样和行号由 CSS 绘制，不混入复制内容。
  function renderCode() {
    snippet = exportTokens(scale, state.name, state.format);
    code.textContent = '';
    snippet.split('\n').forEach((text, i) => {
      if (i) code.appendChild(doc.createTextNode('\n'));
      const line = element('span', 'line');
      const match = /#[\dA-F]{6}/.exec(text);
      if (match) {
        line.textContent = text.slice(0, match.index);
        const color = element('span', 'literal', match[0]);
        color.style.setProperty('--sample', match[0]);
        line.appendChild(color);
        line.appendChild(doc.createTextNode(text.slice(match.index + match[0].length)));
      } else {
        line.textContent = text;
      }
      code.appendChild(line);
    });
  }

  function render(patch, editing) {
    const previous = state;
    state = { ...state, ...patch };
    const recolor = previous?.baseHex !== state.baseHex || previous?.curve !== state.curve;
    if ('baseHex' in patch) {
      if (editing !== hex) hex.value = state.baseHex;
      hex.setAttribute('aria-invalid', 'false');
      error.textContent = '';
      pickerInput.value = state.baseHex;
      picker.style.backgroundColor = state.baseHex;
      presets.forEach((item, i) => item.setAttribute('aria-pressed', String(BRAND_PRESETS[i].hex === state.baseHex)));
    }
    if ('name' in patch && editing !== name) name.value = state.name;
    if (recolor) {
      curves.select(state.curve);
      scale = generateColorScale(state.baseHex, { curve: state.curve });
      const semantic = buildSemanticTokens(scale, state.name);
      light.update(semantic.light);
      dark.update(semantic.dark);
      renderAudit();
      scale.forEach(({ step, hex: color, textColor }, i) => {
        const { node, value } = swatches[i];
        node.style.backgroundColor = color;
        node.style.color = textColor;
        node.title = `${step} · 点击复制 ${color}`;
        node.setAttribute('aria-label', `复制 ${step} 色阶 ${color}`);
        value.textContent = color;
        if (step === 500) picker.style.color = textColor;
      });
    }
    if (previous?.format !== state.format) {
      formats.select(state.format);
      pre.scrollTop = pre.scrollLeft = 0;
    }
    if (recolor || previous?.name !== state.name || previous?.format !== state.format) renderCode();
  }

  function setState(patch, editing) {
    edited = true;
    const changed = Object.keys(patch).some(key => state[key] !== patch[key]);
    render(patch, editing);
    if (changed || patch === DEFAULTS) store({ ...state });
  }

  const panel = element('div', 'app', element('div', 'workspace', top, palette,
    element('div', 'output', preview, exportPanel), notice));
  const saved = store();
  if (isPromise(saved)) {
    render(DEFAULTS);
    saved.then(value => { if (!disposed && !edited) render(restore(value)); });
  } else {
    render(restore(saved));
  }
  const releaseStyles = injectTokensStyles(doc);
  root.appendChild(panel);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(noticeTimer);
      for (const remove of unlisten) remove();
      unlisten.length = 0;
      panel.parentNode?.removeChild(panel);
      releaseStyles();
    },
  };
}
