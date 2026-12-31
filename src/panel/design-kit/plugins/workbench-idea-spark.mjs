import {
  SPARK_CATEGORIES, SPARK_STATUSES, INTERVAL_MINUTES, MAX_ENTRIES, MAX_IMPORT_LENGTH,
  createSparkArchive, addSparkEntry, addCustomSpark, updateSparkNote, updateSparkStatus,
  generateSpark, summarizeWorkbench, runQuickDiagnostics, filterArchive, summarizeArchiveStats, archiveProgressLabels,
  serializeArchive, deserializeArchive, mergeSparkArchives, exportArchiveMarkdown, exportArchiveJson,
  DEFAULT_CONTROL_STATE, PERMISSION_LEVELS, HARD_RED_LINES, normalizeControlState, setPermissionLevel,
  tickPermissionExpiry, buildCloudOnboardingBrief, formatSparkTaskPrompt,
} from './spark-core.mjs';
import { acquireSparkStyles } from './spark-styles.mjs';
import { evaluateInitiative } from './spark-initiative.mjs';
import { findSimilarIdeas } from './spark-idea-dedupe.mjs';
import { truncateSections } from './spark-prompt-composer.mjs';
import { rankContextItems } from './spark-context-ranker.mjs';
import { SparkPriorityQueue } from './spark-priority-queue.mjs';
import { searchArchive } from './spark-archive-search.mjs';
import { buildDigest } from './spark-daily-digest.mjs';

export const STORAGE_KEY = 'workbench-idea-spark.archive.v1';
export const CONTROL_STORAGE_KEY = 'workbench-idea-spark.control.v1';
const documentStores = new WeakMap();

function decodeControls(raw) {
  try {
    if (typeof raw === 'string') raw = raw.length <= 4096 ? JSON.parse(raw) : null;
    return normalizeControlState(raw);
  } catch { return normalizeControlState(); }
}

// Separate, ordered queues per document and key: an archive import can never
// change the assistant, grant L3 or release an emergency stop.
function storageFor(doc, api, key = STORAGE_KEY, decode = deserializeArchive, encode = serializeArchive) {
  if (!documentStores.has(doc)) documentStores.set(doc, new Map());
  const stores = documentStores.get(doc);
  if (!stores.has(key)) stores.set(key, { tail: Promise.resolve(), pending: 0 });
  const cache = stores.get(key);
  const tiers = [() => api.storage, () => doc.defaultView?.localStorage ?? globalThis.localStorage];
  const unavailable = new Set();
  async function read() {
    if (cache.pending || cache.tier === tiers.length) return decode(cache.raw);
    for (let i = cache.tier ?? 0; i < tiers.length; i++) {
      try {
        const store = tiers[i](), get = store?.get ?? store?.getItem;
        if (typeof get !== 'function') { unavailable.add(i); continue; }
        const raw = await get.call(store, key);
        if (raw != null && raw !== '') return decode(raw);
      } catch {
        unavailable.add(i);
      }
    }
    return decode(cache.raw);
  }
  function write(value) {
    const raw = encode(value);
    cache.raw = raw;
    cache.pending++;
    cache.tail = cache.tail.then(async () => {
      if (cache.raw !== raw) return;
      for (let i = 0; i < tiers.length; i++) {
        if (unavailable.has(i)) continue;
        try {
          const store = tiers[i](), set = store?.set ?? store?.setItem;
          if (typeof set !== 'function') continue;
          if (await set.call(store, key, raw) === false) continue;
          cache.tier = i;
          return;
        } catch { /* quota, unavailable origin or host storage rejection */ }
      }
      cache.tier = tiers.length;
    }).finally(() => { cache.pending--; });
  }
  return { read, write };
}

const categoryNames = Object.fromEntries(SPARK_CATEGORIES.map(c => [c.id, c.label]));
const statuses = { all: '全部', inbox: '待看', saved: '已收藏', done: '已采纳', dismissed: '已忽略' };
const impactNames = { high: '高', mid: '中', low: '低' };
const effortNames = { small: '小', mid: '中', large: '大' };
const sourceNames = { seed: '灵感种子', diagnostic: '快速自查', custom: '手工记录', context: '来自工作台' };
const paths = {
  wild: 'M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3ZM19 1V7M16 4H22M20 17V21M18 19H22',
  optimize: 'M3 7H7M11 7H21M3 17H13M17 17H21M11 7a2 2 0 1 1-4 0a2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0a2 2 0 1 1 4 0',
  'bug-hint': 'M8 8V7a4 4 0 0 1 8 0v1M6 9h12v6a6 6 0 0 1-12 0ZM12 14v7M3 6l3 4m15-4-3 4M2 14h4m12 0h4M3 21l4-3m14 3-4-3',
  collab: 'M15 21v-2a6 5 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0M16 4a4 4 0 0 1 0 7m1 4q5 1 5 6',
  saved: 'M6 3h12q1 0 1 1v17l-7-5-7 5V4q0-1 1-1Z',
  done: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M7.5 12l3 3 6-6',
  dismissed: 'M6 6l12 12M18 6 6 18',
  shuffle: 'M3 6h3q2 0 4 3l4 6q2 3 4 3h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3 3 3-3-3-3',
  clock: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M12 6v6l4 2',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  archive: 'M3 4h18v5H3ZM5 9v11h14V9m-9 4h4',
  plus: 'M5 12h14M12 5v14',
  download: 'M12 2v13M7 10l5 5 5-5M4 15v5h16v-5',
  upload: 'M12 15V2M7 7l5-5 5 5M4 15v5h16v-5',
  search: 'M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15l6 6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  down: 'M6 9l6 6 6-6',
  bars: 'M5 20v-5M12 20V9M19 20V4',
  plug: 'M9 7V3m6 4V3M5 7h14M7 7v4a5 5 0 0 0 10 0V7m-5 9v5',
  note: 'M12 4H4v16h16v-8M10 14l1-4 8-8 3 3-8 8Z',
  bolt: 'M13 2 4 13h7l-1 9 10-12h-8Z',
  station: 'M4 4h16v12H4ZM8 20h8m-4-4v4M8 8l2 2-2 2m5 0h3',
  copy: 'M9 9h12v12H9ZM5 15H3V3h12v2',
};

function dom(doc) {
  function node(tag, cls = '', content) {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (content != null) el.textContent = content;
    return el;
  }
  function svgNode(tag, attrs) {
    const el = doc.createElementNS?.('http://www.w3.org/2000/svg', tag) ?? node(tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    return el;
  }
  function icon(name, size = 16) {
    const svg = svgNode('svg', { 'aria-hidden': 'true', width: size, height: size, viewBox: '0 0 24 24',
      fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'bars' ? 3 : 1.85,
      'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: `wis-icon wis-i-${name}` });
    svg.appendChild(svgNode('path', { d: paths[name] }));
    return svg;
  }
  function button(label, glyph, fn, cls = '') {
    const el = node('button', `wis-btn ${cls}`);
    el.type = 'button';
    if (glyph) el.appendChild(icon(glyph));
    if (label) el.appendChild(node('span', '', label));
    el.addEventListener('click', fn);
    return el;
  }
  function select(label, choices, selected, onChange) {
    const el = node('select', 'wis-field');
    el.setAttribute('aria-label', label);
    for (const [value, name] of choices) {
      const option = node('option', '', name);
      option.value = String(value);
      el.appendChild(option);
    }
    el.value = String(selected);
    if (onChange) el.addEventListener('change', () => onChange(el.value));
    return el;
  }
  // A small hand-drawn orbital lightbulb. All geometry is local, with no
  // fragment IDs, external images or document-wide gradient references.
  function illustration() {
    const svg = svgNode('svg', { class: 'wis-orbit', viewBox: '0 0 224 178', fill: 'none',
      'aria-hidden': 'true', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    const draw = (d, fill = 'none', stroke = 'currentColor', width = 2) =>
      svg.appendChild(svgNode('path', { d, fill, stroke, 'stroke-width': width }));
    const star = 'M0-11Q1-1 10 0Q1 1 0 11Q-1 1-10 0Q-1-1 0-11Z';
    svg.appendChild(svgNode('circle', { cx: 115, cy: 87, r: 64, fill: 'currentColor', opacity: '.075' }));
    svg.appendChild(svgNode('ellipse', { cx: 112, cy: 90, rx: 96, ry: 29, stroke: 'currentColor',
      transform: 'rotate(-21 112 90)', 'stroke-dasharray': '3 5', opacity: '.6', 'stroke-width': 1.4 }));
    const bulb = svgNode('g', { transform: 'rotate(14 112 90)' });
    const shape = (d, fill, stroke = '#5140bb', width = 2.6) => bulb.appendChild(svgNode('path', {
      d, fill, stroke, 'stroke-width': width }));
    shape('M98 122C98 100 74 101 74 71a38 38 0 0 1 76 0c0 30-24 29-24 51Z', '#faf9ff');
    shape('M129 41c29 17 14 47 4 54-7 6-11 14-11 23h-19c0-5 1-7-4-14 36-3 46-43 30-63Z', '#d8d0ff', 'none');
    shape('M84 68q2-15 16-22', 'none', '#b1a3fd', 4);
    shape('M117 51 94 82h15l-3 21 25-33h-16Z', '#ffda66', '#5140bb', 2.4);
    shape('M102 135q10 21 20 0Z', '#8872ef');
    shape('M98 120h28q5 5 0 9l-2 7q-12 5-24 0l-2-7q-5-4 0-9Z', '#b9adff');
    shape('M99 129l27-3m-24 10 21-3', 'none', '#5140bb', 2);
    shape('M112 21V10m29 19 6-10m14 30 12-6M82 29l-6-10M64 49l-10-5', 'none', 'currentColor', 3);
    svg.appendChild(bulb);
    draw('M23 114C19 150 141 111 188 72', 'none', 'currentColor', 1.8);
    draw(star, '#ffda66').setAttribute('transform', 'translate(49 79)');
    draw(star, 'currentColor').setAttribute('transform', 'translate(168 116) scale(.85)');
    draw(star, '#fff').setAttribute('transform', 'translate(65 150) scale(.6)');
    draw('M187 88v8m-4-4h8M50 44v6m-3-3h6');
    draw('M36 128a5 5 0 1 1 10 0a5 5 0 1 1-10 0', '#a295ff');
    return svg;
  }
  return { node, icon, button, select, illustration };
}

function download(doc, data, extension) {
  const view = doc.defaultView ?? globalThis;
  const blob = new view.Blob([data], { type: extension === 'md' ? 'text/markdown;charset=utf-8' : 'application/json' });
  const url = view.URL.createObjectURL(blob);
  const link = doc.createElement('a');
  try {
    link.href = url;
    link.download = `workbench-idea-spark-${new Date().toISOString().slice(0, 10)}.${extension}`;
    doc.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    view.URL.revokeObjectURL(url);
  }
}

function createControlPanel(doc, api, { node, icon, button, select }, getBriefContext, onChange) {
  const storage = storageFor(doc, api, CONTROL_STORAGE_KEY, decodeControls,
    state => JSON.stringify(normalizeControlState(state)));
  const edited = new Set();
  let state = DEFAULT_CONTROL_STATE, loaded = false, disposed = false, slotDirty = false;
  let expiryTimer = null, copyRequest = 0;
  const element = node('section', 'wis-box wis-console');
  element.setAttribute('aria-label', '总控台与助理插槽');
  const head = node('div', 'wis-line wis-console-head');
  const body = node('div', 'wis-console-body');
  body.hidden = true;
  const fold = button('总控台', 'station', () => {
    body.hidden = !body.hidden;
    fold.setAttribute('aria-expanded', String(!body.hidden));
    confirm.hidden = true;
  }, 'wis-flat wis-fold');
  fold.appendChild(icon('down', 14));
  fold.setAttribute('aria-expanded', 'false');
  const badge = node('span', 'wis-level');
  const name = node('span', 'wis-assistant');
  const route = node('span', 'wis-route');
  const stop = button('', '', () => {
    confirm.hidden = true;
    change({ killSwitch: !state.killSwitch }, state.killSwitch ? '已恢复，仍按当前档位与预算运行。' : '已急停，暂停自动启发与助理派发。');
  }, 'wis-stop');
  head.append(fold, badge, name, route, stop);
  element.append(head, body);

  function labeled(caption, field) {
    const label = node('label', 'wis-control-field');
    label.append(node('span', '', caption), field);
    return label;
  }
  function input(caption, type = 'text') {
    const field = node('input', type === 'checkbox' ? '' : 'wis-field');
    field.type = type;
    field.autocomplete = 'off';
    field.setAttribute('aria-label', caption);
    return field;
  }
  function numberField(caption, key, max) {
    const field = input(caption, 'number');
    field.min = '1';
    field.max = String(max);
    field.addEventListener('change', () => change({ [key]: field.value ? Number(field.value) : state[key] }));
    return field;
  }
  const permission = select('权限档位', PERMISSION_LEVELS.map(l => [l.id, `${l.id} ${l.label}`]), 'L2', level => {
    confirm.hidden = level !== 'L3' || state.permissionLevel === 'L3';
    permission.value = state.permissionLevel;
    if (level !== 'L3') chooseLevel(level);
  });
  function chooseLevel(level) {
    confirm.hidden = true;
    const { permissionLevel, l3ExpiresAt } = setPermissionLevel(state, level);
    change({ permissionLevel, l3ExpiresAt });
  }
  const channel = select('首选通道', [['drivers', 'drivers/ 适配器'], ['mcp-cli', 'MCP / CLI 桥接']], 'drivers', value => {
    change({ primaryChannel: value });
  });
  const curiosity = button('', '', () => change({ curiosityEnabled: !state.curiosityEnabled }), 'wis-toggle');
  curiosity.setAttribute('role', 'switch');
  curiosity.setAttribute('aria-label', '无限兴趣模式');
  const concurrency = numberField('并发上限', 'concurrency', 6);
  const budget = numberField('每日轮数预算', 'dailyRoundBudget', 200);
  const settings = node('div', 'wis-settings');
  settings.append(labeled('权限档位', permission), labeled('首选通道', channel),
    labeled('并发上限', concurrency), labeled('每日轮数预算', budget), labeled('无限兴趣模式', curiosity));
  const description = node('p', 'wis-subtle');
  const confirm = node('div', 'wis-line wis-confirm');
  confirm.hidden = true;
  confirm.append(node('span', '', '启用最高指挥权限？授权 2 小时，到期自动降回 L2，三条红线始终有效。'),
    button('取消升级', '', () => { confirm.hidden = true; permission.focus(); }, 'wis-flat'),
    button('确认启用 L3', '', () => { if (!confirm.hidden) chooseLevel('L3'); }, 'wis-primary'));

  const slot = node('form', 'wis-slot');
  const label = input('助理名称'), driver = input('driverId'), model = input('model'), cloud = input('云端模型', 'checkbox');
  label.maxLength = 48;
  driver.maxLength = 64;
  model.maxLength = 96;
  for (const field of [label, driver, model, cloud]) field.addEventListener('input', () => { slotDirty = true; });
  const apply = button('应用新模型', '', applySlot, 'wis-tinted');
  slot.append(labeled('助理名称', label), labeled('driverId', driver), labeled('model', model), labeled('云端模型', cloud), apply);
  slot.addEventListener('submit', event => { event.preventDefault(); applySlot(); });
  function applySlot() {
    const values = { assistantLabel: label.value.trim(), assistantDriverId: driver.value.trim(),
      assistantModel: model.value.trim(), isCloud: Boolean(cloud.checked) };
    const checked = normalizeControlState(values);
    for (const [key, field] of [['assistantLabel', label], ['assistantDriverId', driver], ['assistantModel', model]]) {
      if (values[key] !== checked[key]) {
        field.value = '';
        message.textContent = '请填写公开名称与有效的驱动、模型标识。不能填写凭据、路径或地址。';
        field.focus();
        return;
      }
    }
    slotDirty = false;
    change(values, '已更新执行助理插槽。');
  }

  const copy = button('复制新模型入职说明书（云端可用）', 'copy', copyBrief, 'wis-outline wis-copy');
  copy.disabled = true;
  const message = node('p', 'wis-console-message');
  message.setAttribute('role', 'status');
  const manual = node('textarea', 'wis-field');
  manual.setAttribute('aria-label', '手动复制入职说明书');
  manual.hidden = manual.readOnly = true;
  manual.rows = 8;
  async function copyBrief() {
    if (disposed) return;
    expire();
    const request = ++copyRequest;
    const brief = buildCloudOnboardingBrief({ ...getBriefContext(), controlState: state });
    manual.hidden = true;
    try {
      await doc.defaultView.navigator.clipboard.writeText(brief);
      if (!disposed && request === copyRequest) message.textContent = '已复制脱敏入职说明书。';
    } catch {
      if (disposed || request !== copyRequest) return;
      message.textContent = '剪贴板不可用，请手动复制下方说明书。';
      manual.value = brief;
      manual.hidden = false;
      manual.focus();
      manual.select?.();
    }
  }
  const footer = node('div', 'wis-line wis-console-footer');
  footer.append(copy, message);
  body.append(node('strong', '', '指挥权限与运行边界'), settings, description, confirm,
    node('p', 'wis-red-lines', HARD_RED_LINES.join(' ')),
    node('strong', '', '执行助理插槽'),
    node('p', 'wis-subtle', '参谋负责建议，助理按授权执行。只填公开别名，连接与凭据由宿主管理。'),
    slot, footer, manual);

  function render() {
    const level = PERMISSION_LEVELS.find(l => l.id === state.permissionLevel);
    badge.textContent = `${level.id} ${level.label}`;
    badge.setAttribute('data-level', level.id);
    name.textContent = state.assistantLabel;
    name.title = `${state.assistantLabel} · ${state.isCloud ? '云端' : '本地'} · ${state.assistantModel}`;
    route.textContent = state.primaryChannel === 'drivers' ? 'drivers' : 'MCP / CLI';
    stop.textContent = state.killSwitch ? '已急停 · 恢复' : '急停';
    stop.setAttribute('aria-pressed', String(state.killSwitch));
    permission.value = state.permissionLevel;
    channel.value = state.primaryChannel;
    concurrency.value = String(state.concurrency);
    budget.value = String(state.dailyRoundBudget);
    curiosity.setAttribute('aria-checked', String(state.curiosityEnabled));
    description.textContent = level.description + (state.l3ExpiresAt
      ? ` 2 小时限时授权，${new Date(state.l3ExpiresAt).toLocaleString('zh-CN')} 自动降回 L2。` : '');
    badge.title = description.textContent;
    if (!slotDirty) {
      label.value = state.assistantLabel;
      driver.value = state.assistantDriverId;
      model.value = state.assistantModel;
      cloud.checked = state.isCloud;
    }
  }

  function publish(status = '') {
    copyRequest++;
    manual.hidden = true;
    manual.value = '';
    message.textContent = status;
    render();
    scheduleExpiry();
    onChange(state);
    if (!loaded && !state.killSwitch) return;
    // The host owns the actual driver and any running work. Notify it using
    // only public metadata, never the archive, the form draft or credentials.
    const revision = state;
    const failed = () => {
      if (!disposed && revision === state) message.textContent = '宿主未接收此次配置，请检查助理连接。';
    };
    try { Promise.resolve(api.onControlStateChange?.(Object.freeze({ ...state }))).catch(failed); }
    catch { failed(); }
  }
  function change(patch, status) {
    if (disposed) return;
    if (!loaded) for (const key of Object.keys(patch)) edited.add(key);
    state = tickPermissionExpiry({ ...state, ...patch });
    if (loaded) storage.write(state);
    publish(status);
  }
  function scheduleExpiry() {
    if (expiryTimer !== null) clearTimeout(expiryTimer);
    expiryTimer = null;
    if (state.l3ExpiresAt !== null && !disposed) {
      const delay = Math.max(0, Math.min(2147483647, state.l3ExpiresAt - Date.now()));
      expiryTimer = setTimeout(expire, delay);
    }
  }
  function expire() {
    if (disposed || state.permissionLevel !== 'L3') return;
    if (tickPermissionExpiry(state).permissionLevel === 'L2') {
      change({ permissionLevel: 'L2', l3ExpiresAt: null }, 'L3 授权已到期，已自动降回 L2。');
    } else scheduleExpiry();
  }
  async function load() {
    const stored = await storage.read();
    for (const key of edited) stored[key] = state[key];
    state = tickPermissionExpiry(stored);
    loaded = true;
    const expired = stored.permissionLevel !== state.permissionLevel;
    if (edited.size || expired) storage.write(state);
    if (!disposed) publish(expired ? 'L3 授权已到期，已自动降回 L2。' : '');
  }
  render();
  return {
    element, load, expire,
    archiveReady() { copy.disabled = false; },
    dispose() {
      disposed = true;
      if (expiryTimer !== null) clearTimeout(expiryTimer);
      expiryTimer = null;
    },
  };
}

// --- 豆包脑（手动触发，失败回落规则）---
const BRAIN_CATS = new Set(['wild', 'optimize', 'bug-hint', 'collab']);
function clipBrain(v, n) { return typeof v === 'string' ? v.trim().slice(0, n) : ''; }
export function parseBrainIdeas(text) {
  if (typeof text !== 'string') return [];
  const m = text.match(/\[[\s\S]*\]/); if (!m) return [];
  let rows; try { rows = JSON.parse(m[0]); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const r of rows.slice(0, 10)) {
    if (!r || typeof r !== 'object') continue;
    const title = clipBrain(r.title, 80), detail = clipBrain(r.detail, 400);
    if (!title || !detail) continue;
    out.push({ id: 'brain-' + out.length + '-' + [...title].reduce((a, c) => (a * 31 + c.codePointAt(0)) >>> 0, 7).toString(36),
      category: BRAIN_CATS.has(r.category) ? r.category : 'wild', title, detail,
      actionHint: clipBrain(r.actionHint, 300) || '先做最小一步验证。',
      impact: ['high','mid','low'].includes(r.impact) ? r.impact : 'mid',
      effort: ['small','mid','large'].includes(r.effort) ? r.effort : 'small',
      tags: Array.isArray(r.tags) ? r.tags.map(t => clipBrain(t, 24)).filter(Boolean).slice(0, 6) : [],
      relatedPlugins: [], source: 'brain' });
  }
  return out;
}
function brainPrompt(snapshot, archive) {
  const ctx = { batch: snapshot?.batchSummary || '', room: snapshot?.roomSummary || '',
    activeRoom: snapshot?.activeRoom || '', warn: snapshot?.activeRoomWarn || '',
    existing: rankContextItems(archive.entries, snapshot?.batchSummary || '', {}).slice(0, 20).map(r => r.item?.title ?? r.title) };
  const sections = truncateSections([
    { heading: '', required: true, priority: 10,
      content: '你是工作台灵感引擎。基于上下文给 3 条可执行灵感，只输出 JSON 数组，每项字段 category(wild|optimize|bug-hint|collab)、title、detail、actionHint、impact(high|mid|low)、effort(small|mid|large)、tags(字符串数组)。具体、半天内可启动第一步、不重复已有、不编造数据。' },
    { heading: '上下文', priority: 1, content: JSON.stringify(ctx) },
  ], 4000);
  return sections.map(sec => (sec.heading ? sec.heading + ': ' : '') + sec.content).join('\n');
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const ui = dom(doc);
  const { node, icon, button, select, illustration } = ui;
  const releaseStyles = acquireSparkStyles(doc);
  const storage = storageFor(doc, api);
  let archive = createSparkArchive();
  let controls = DEFAULT_CONTROL_STATE;
  let disposed = false, loaded = false, modified = false, intervalTouched = false;
  let context = null, contextRequest = 0, diagnosticsRequest = 0, drawRequest = 0, contextReady = false;
  let currentId, wrapped = false, recent = [], expanded = '', mode = '', visibleCount = 10;
  let brainFails = 0, brainOpenUntil = 0;
  const drafts = new Map();
  const filters = { status: 'all', category: 'all', query: '' };
  const categories = Object.entries(categoryNames);
  const shell = node('section', 'wis');
  shell.setAttribute('aria-label', '工作台灵感引擎');
  const panel = node('div', 'wis-panel');
  const header = node('header', 'wis-header wis-line');
  const heading = node('h1', 'wis-title');
  const logo = node('span', 'wis-logo');
  logo.appendChild(icon('wild', 22));
  heading.append(logo, node('span', '', '工作台灵感引擎'));
  const roll = button('立即来一条', 'wild', () => requestIdea(), 'wis-primary wis-roll');
  roll.title = '立即来一条灵感';
  header.append(heading, roll);
  const hero = node('article', 'wis-hero');
  hero.setAttribute('aria-label', '最新灵感');
  const auto = node('div', 'wis-line wis-auto');
  const clockLabel = node('span', 'wis-label');
  clockLabel.append(icon('clock', 17), node('span', '', '自动启发'));
  const toggle = button('', '', () => setIntervalChoice(archive.intervalMinutes ? 0 : previousInterval), 'wis-toggle');
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-label', '启用自动启发');
  const interval = select('启发间隔', INTERVAL_MINUTES.map(n => [n, n ? `每 ${n} 分钟` : '仅手动']), 15,
    value => setIntervalChoice(Number(value)));
  const countdown = node('span', 'wis-countdown');
  countdown.setAttribute('role', 'timer');
  auto.append(clockLabel, toggle, interval, countdown);

  function sectionHeading(title, glyph) {
    const h = node('h2', 'wis-section-title');
    h.append(icon(glyph, 20), node('span', '', title));
    return h;
  }
  const check = node('section', 'wis-box wis-check');
  const checkHeader = node('div', 'wis-line');
  const metric = node('span', 'wis-subtle wis-metric');
  const runCheck = button('运行一次启发体检', '', performDiagnostics, 'wis-outline');
  const findings = node('div', 'wis-findings');
  findings.hidden = true;
  checkHeader.append(sectionHeading('快速工作台自查', 'pulse'), metric, runCheck);
  check.append(checkHeader, findings);

  const library = node('section', 'wis-box wis-library');
  const top = node('div', 'wis-line wis-library-top');
  const libTitle = sectionHeading('灵感档案库', 'archive');
  const progress = node('div', 'wis-line wis-progress');
  progress.setAttribute('role', 'group');
  progress.setAttribute('aria-label', '全部档案采纳进度');
  const totalBadge = node('span', 'wis-stat', '共 ');
  const count = node('strong', 'wis-total');
  totalBadge.append(count, node('span', '', ' 条'));
  totalBadge.title = `最多 ${MAX_ENTRIES} 条`;
  const toolbar = node('div', 'wis-line wis-tools');
  const tools = [
    ['record', '手工记录', 'plus'], ['import', '导入', 'upload'], ['export', '导出', 'download'],
  ].map(([key, label, glyph]) => {
    const control = button(label, glyph, () => openTool(mode === key ? '' : key), key === 'record' ? 'wis-tinted' : 'wis-flat');
    control.setAttribute('aria-expanded', 'false');
    toolbar.appendChild(control);
    return [key, control];
  });
  top.append(libTitle, toolbar);
  const toolPanel = node('div', 'wis-tool-panel');
  toolPanel.hidden = true;
  const feedback = node('div', 'wis-feedback');
  feedback.setAttribute('role', 'status');
  const filterBar = node('div', 'wis-line wis-filters');
  const tabs = node('div', 'wis-line wis-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', '档案状态');
  const tabButtons = Object.entries(statuses).map(([value, label]) => {
    const tab = button(label, '', () => applyFilters({ status: value }), 'wis-tab');
    tabs.appendChild(tab);
    return [value, tab];
  });
  const searchWrap = node('div', 'wis-search');
  const search = node('input', 'wis-field');
  search.type = 'search';
  search.placeholder = '搜索灵感、备注…';
  search.setAttribute('aria-label', '搜索灵感、备注');
  search.addEventListener('input', event => {
    if (!event.isComposing) applyFilters({ query: search.value });
  });
  search.addEventListener('compositionend', () => applyFilters({ query: search.value }));
  searchWrap.append(icon('search'), search);
  const category = select('筛选分类', [['all', '全部分类'], ...categories], 'all', value => applyFilters({ category: value }));
  filterBar.append(tabs, searchWrap, category);
  const records = node('div', 'wis-records');
  library.append(top, progress, feedback, toolPanel, filterBar, records);
  const consolePanel = createControlPanel(doc, api, ui, () => ({
    archiveStats: summarizeArchiveStats(archive), missionText: context?.missionText, toolCount: context?.toolCount,
  }), state => {
    const paused = autoPaused();
    controls = state;
    if (paused !== autoPaused()) startClock();
    else displayTime();
  });
  panel.append(header, consolePanel.element, hero, auto, check, library);
  shell.appendChild(panel);
  root.appendChild(shell);

  function commit(next) {
    if (next === archive || disposed) return;
    archive = next;
    modified = true;
    if (loaded) storage.write(archive);
  }

  function showMetric() {
    if (!context) {
      metric.textContent = `本地模式 · ${archive.entries.length} 条档案`;
      return;
    }
    const s = summarizeWorkbench(context);
    metric.textContent = `${s.total} 个插件 · ${s.disabled} 个停用 · ${s.attn} 个待关注`;
  }

  async function refreshContext(onReady) {
    const request = ++contextRequest;
    let data;
    try {
      const value = api.getContext?.();
      data = value?.then ? await value : value;
      if (!data || typeof data !== 'object' || !['registry', 'plugins', 'sessionStats', 'backupFiles', 'backupCount',
        'backupHint', 'backupFileCount', 'pluginCount', 'totalPlugins', 'pinnedIds', 'unread', 'unreadCount',
        'backlog', 'attn', 'pendingApprovals', 'duplicateOrders', 'missingIcons', 'missionText', 'toolCount'].some(k => Object.hasOwn(data, k))) data = null;
      if (data) summarizeWorkbench(data);
    } catch { data = null; }
    if (disposed) return;
    if (request === contextRequest) {
      context = data;
      contextReady = true;
      showMetric();
    }
    onReady?.(data);
    return data;
  }

  function showIdea(filter, automatic = false, snapshot = context) {
    const spark = generateSpark({
      registry: snapshot?.registry ?? snapshot?.plugins, pinnedIds: snapshot?.pinnedIds,
      recentIds: [...recent, ...(Array.isArray(snapshot?.recentIds) ? snapshot.recentIds : []),
        ...archive.entries.filter(e => e.status === 'dismissed').map(e => e.id)],
      sessionStats: snapshot?.sessionStats ?? snapshot, categoryFilter: filter,
      existingFingerprints: archive.entries.map(e => e.fingerprint),
    });
    if (automatic && spark.cycleWrapped && archive.entries.some(e => e.id === spark.id && e.status === 'dismissed')) {
      if (!currentId) hero.replaceChildren(node('p', 'wis-subtle', '这一轮灵感已全部看完，可手动回顾或记录自己的灵感。'));
      return;
    }
    recent = [spark.id, ...recent.filter(id => id !== spark.id)].slice(0, 8);
    currentId = spark.id;
    wrapped = spark.cycleWrapped;
    commit(addSparkEntry(archive, spark));
    renderHero();
    renderList();
  }

  function requestIdea(filter, automatic = false) {
    const ticket = ++drawRequest, clock = timer, before = archive;
    void refreshContext(async snapshot => {
      if (ticket !== drawRequest) return;
      if (automatic && (clock !== timer || before !== archive || !canAutoDraw())) return;
      // 仅手动走豆包脑；自动启发走规则，防占桌面。任何失败回落规则。
      if (!automatic && typeof api.dispatchDoubao === 'function' && Date.now() >= brainOpenUntil) {
        try {
          const probe = typeof api.probeDoubao === 'function' ? await api.probeDoubao() : { online: true };
          if (!probe || probe.online === false) throw new Error('doubao-offline' + (probe?.reason ? ':' + probe.reason : ''));
          try { api.toast?.('豆包思考中…'); } catch {}
          const text = await api.dispatchDoubao({ objective: '灵感引擎生成', brief: brainPrompt(snapshot, archive), timeoutMs: 180000 });
          const ideas = parseBrainIdeas(text);
          if (!ideas.length) throw new Error('brain-parse-empty');
          if (ticket !== drawRequest || disposed) return;
          brainFails = 0;
          const cjk = t => String(t ?? '').replace(/([\u4e00-\u9fff])/g, '$1 ');
          const asText = it => ({ title: cjk(it.title) + ' ' + cjk(it.detail) });
          const spark = ideas.find(it => !findSimilarIdeas(asText(it), archive.entries.map(asText), { threshold: 0.6 }).length) || ideas[0];
          wrapped = false;
          commit(addSparkEntry(archive, spark));
          // 档案层会重写非种子条目的 id，按标题找回实际入档条目再定位 hero。
          const stored = archive.entries.find(e => e.title === spark.title && e.detail === spark.detail)
            || archive.entries.find(e => e.title === spark.title);
          currentId = stored?.id || spark.id;
          recent = [currentId, ...recent.filter(id => id !== currentId)].slice(0, 8);
          renderHero(); renderList();
          return;
        } catch (e) {
          brainFails++;
          if (brainFails >= 3) { brainOpenUntil = Date.now() + 5 * 60 * 1000; brainFails = 0; }
          if (ticket !== drawRequest || disposed) return;
          const raw = String(e?.code || e?.message || e || '');
          const why = raw.includes('health-not-ok') ? '豆包未就绪（健康检查未过，可能没以工作模式启动）'
            : raw.includes('circuit-open') ? '豆包席位熔断中'
            : raw.includes('disabled') ? '豆包席位未启用'
            : raw.includes('not-found') ? '没找到豆包席位'
            : raw.includes('gui-busy') ? '豆包窗口忙（串行占用中）'
            : raw.includes('timeout') ? '豆包响应超时'
            : raw.includes('brain-parse-empty') ? '豆包回复解析为空'
            : raw.includes('job-failed') ? '豆包任务失败'
            : raw.includes('http-') ? '工作台接口报错（' + raw + '）'
            : raw.includes('doubao-offline') ? '豆包离线'
            : '豆包不可用（' + raw.slice(0, 60) + '）';
          try { api.toast?.(why + '，已回落规则灵感'); } catch {}
        }
      }
      showIdea(filter, automatic, snapshot);
    });
  }

  function statusActions(entry) {
    const group = node('div', 'wis-line wis-actions');
    for (const status of SPARK_STATUSES.slice(1)) {
      const selected = entry.status === status;
      const label = selected ? statuses[status] : { saved: '收藏', done: '采纳已做', dismissed: '忽略' }[status];
      const control = button(label, status, () => {
        commit(updateSparkStatus(archive, entry.id, selected ? 'inbox' : status));
        renderHero();
        renderList();
      }, `wis-${status}`);
      control.setAttribute('aria-pressed', String(selected));
      if (selected) control.title = '再点一次移回待看';
      group.appendChild(control);
    }
    return group;
  }

  function detailsFor(entry, featured) {
    const body = node('div', 'wis-detail');
    if (entry.detail) body.appendChild(node('p', 'wis-description', entry.detail));
    if (entry.relatedPlugins.length) {
      const chips = node('div', 'wis-line wis-chips');
      chips.setAttribute('aria-label', '关联插件');
      for (const name of entry.relatedPlugins) {
        const chip = node('span', 'wis-chip');
        chip.append(icon('plug', 13), node('span', '', name));
        chips.appendChild(chip);
      }
      body.appendChild(chips);
    }
    if (!featured && entry.tags.length) body.appendChild(node('p', 'wis-tags', entry.tags.map(tag => `#${tag}`).join('  ')));
    if (entry.actionHint) {
      const action = node('div', 'wis-next');
      action.append(icon('arrow', 17), node('strong', '', '下一步'), node('span', '', entry.actionHint));
      body.appendChild(action);
    }
    return body;
  }

  // 主动发起判定（神经链四模块）：只读判定 + 两个手动按钮，不自动派活。
  let onlineIdsCache = null;
  function refreshOnlineIds() {
    if (onlineIdsCache) return;
    onlineIdsCache = ['muse'];
    fetch('/api/drivers?probe=0', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => {
        const ids = (Array.isArray(j?.drivers) ? j.drivers : [])
          .filter(x => x.card?.runtime?.health?.ok)
          .map(x => x.card?.card?.agentId || x.id)
          .filter(Boolean);
        onlineIdsCache = [...new Set([...ids, 'muse'])];
        renderHero();
      })
      .catch(() => {});
  }

  function initiativeRow(entry) {
    const row = node('div', 'wis-line wis-initiative');
    refreshOnlineIds();
    let verdict;
    try {
      verdict = evaluateInitiative(entry, { archiveEntries: archive.entries, onlineIds: onlineIdsCache });
    } catch {
      row.appendChild(node('span', 'wis-subtle', '主动发起判定不可用'));
      return row;
    }
    if (!verdict.qualified) {
      row.appendChild(node('span', 'wis-subtle', `主动发起：未够格（${verdict.reasonsCn.join('、')}）`));
      return row;
    }
    const say = msg => {
      try { api.toast?.(msg); } catch {}
      feedback.textContent = msg;
      feedback.hidden = false;
    };
    row.appendChild(node('span', 'wis-origin',
      `够格主动发起 · 优先级 ${Math.round(verdict.priority)} · 建议派给 ${verdict.agent?.name || '待定'}`));
    row.appendChild(button('复制会议话题', 'note', async () => {
      const text = [verdict.topic.title, verdict.topic.openingMessage,
        '议程：' + verdict.topic.agenda.join(' / ')].join('\n');
      try {
        if (typeof api.copy === 'function' && await api.copy(text) !== false) { say('会议话题已复制，可粘到会议厅开题'); return; }
        await doc.defaultView?.navigator?.clipboard?.writeText(text);
        say('会议话题已复制，可粘到会议厅开题');
      } catch { say('剪贴板受限，请手动选择复制'); }
    }, 'wis-flat'));
    row.appendChild(button('转共享任务', 'arrow', async () => {
      try {
        const r = await fetch('/api/task-share/start', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            agentId: verdict.agent?.id || 'muse',
            title: verdict.task?.title || entry.title,
            etaMinutes: verdict.etaMinutes,
            note: `灵感引擎主动发起：${entry.title}`,
          }),
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        say(`已上报共享任务，任务实况页可见（预计 ${verdict.etaMinutes} 分钟）`);
      } catch (e) {
        say('共享任务上报失败：' + (e?.message || e));
      }
    }, 'wis-flat'));
    return row;
  }

  function renderHero() {
    const entry = archive.entries.find(e => e.id === currentId);
    if (!entry) return;
    hero.setAttribute('data-kind', entry.category);
    hero.setAttribute('data-compact', String(!entry.relatedPlugins.length));
    const meta = node('div', 'wis-line wis-meta');
    const kind = node('span', 'wis-kind');
    kind.append(icon(entry.category, 15), node('span', '', categoryNames[entry.category]));
    const impact = node('span', 'wis-label');
    impact.append(icon('bars', 14), node('span', '', `${impactNames[entry.impact]}影响`));
    const effort = node('span', 'wis-label');
    effort.append(icon('bolt', 14), node('span', '', `${effortNames[entry.effort]}工作量`));
    meta.append(kind, impact, effort);
    if (wrapped || entry.source === 'context') meta.appendChild(node('span', 'wis-origin', wrapped ? '灵感回顾' : '来自工作台'));
    const title = node('h2', 'wis-idea-title', entry.title);
    const initiative = initiativeRow(entry);
    const actions = statusActions(entry);
    actions.appendChild(button('复制任务单', 'note', async () => {
      const prompt = formatSparkTaskPrompt(entry, controls ?? DEFAULT_CONTROL_STATE);
      if (!prompt) return;
      const say = msg => {
        try { api.toast?.(msg); } catch {}
        feedback.textContent = msg;
        feedback.hidden = false;
      };
      try {
        if (typeof api.copy === 'function') {
          const ok = await api.copy(prompt);
          if (ok !== false) { say('已复制优化任务单，可直接发给 GPT 或助理'); return; }
        }
        await doc.defaultView?.navigator?.clipboard?.writeText(prompt);
        say('已复制优化任务单，可直接发给 GPT 或助理');
      } catch {
        say('剪贴板受限，请手动选择复制');
      }
    }, 'wis-copy-task'));
    actions.appendChild(button('换一类', 'shuffle', () => {
      const next = (categories.findIndex(([id]) => id === entry.category) + 1) % categories.length;
      requestIdea(categories[next][0]);
    }, 'wis-shuffle'));
    hero.replaceChildren(illustration(), meta, title, detailsFor(entry, true), initiative, actions);
  }

  async function performDiagnostics() {
    const request = ++diagnosticsRequest;
    runCheck.disabled = true;
    const snapshot = await refreshContext();
    if (disposed || request !== diagnosticsRequest) return;
    runCheck.disabled = false;
    const results = snapshot ? runQuickDiagnostics(snapshot) : [];
    findings.hidden = false;
    const summary = node('div', 'wis-line wis-summary');
    const { byStatus } = summarizeArchiveStats(archive);
    const counts = SPARK_STATUSES.map(key => `${statuses[key]} ${byStatus[key]}`).join(' · ');
    const message = !snapshot ? `本地档案统计：${counts}` : results.length ? `发现 ${results.length} 条可复核线索` : '当前快照中未发现需要复核的线索。';
    summary.append(node('span', '', message), button('收起', '', () => { findings.hidden = true; }, 'wis-flat'));
    findings.replaceChildren(summary);
    for (const result of results) {
      const line = node('div', 'wis-line wis-finding');
      const copy = node('div');
      copy.append(node('strong', '', result.title), node('p', '', result.actionHint));
      const collect = button('收入档案', 'plus', () => {
        commit(addSparkEntry(archive, result));
        markCollected();
        renderList();
      }, 'wis-tinted');
      function markCollected() {
        collect.disabled = true;
        collect.textContent = '已收入';
      }
      if (archive.entries.some(e => e.fingerprint === result.fingerprint)) markCollected();
      line.append(copy, collect);
      findings.appendChild(line);
    }
  }

  function applyFilters(changes) {
    Object.assign(filters, changes);
    visibleCount = 10;
    expanded = '';
    feedback.textContent = '';
    renderList();
  }

  function resetFilters() {
    category.value = 'all';
    search.value = '';
    applyFilters({ status: 'all', category: 'all', query: '' });
  }

  function renderRecord(entry) {
    const row = node('article', 'wis-record');
    row.setAttribute('data-kind', entry.category);
    const open = expanded === entry.id;
    const summary = button('', '', () => {
      expanded = open ? '' : entry.id;
      renderList();
      records.querySelector(`[data-entry="${entry.id}"] .wis-row`)?.focus({ preventScroll: true });
    }, 'wis-row');
    row.setAttribute('data-entry', entry.id);
    summary.setAttribute('aria-expanded', String(open));
    const badge = node('span', 'wis-row-icon');
    badge.appendChild(icon(entry.category, 18));
    const info = node('span', 'wis-row-info');
    const sub = node('span', 'wis-row-caption');
    const date = new Date(entry.createdAt);
    const dateLabel = `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
    sub.append(node('span', '', categoryNames[entry.category]), node('span', '', sourceNames[entry.source]), node('span', '', dateLabel));
    if (entry.note) sub.appendChild(icon('note', 13));
    info.append(node('strong', '', entry.title), sub);
    summary.append(badge, info, node('span', `wis-status wis-status-${entry.status}`, statuses[entry.status]), icon('down'));
    row.appendChild(summary);
    if (!open) return row;
    const region = node('div', 'wis-expanded');
    const note = node('textarea', 'wis-field');
    note.rows = 3;
    note.maxLength = 1000;
    note.value = drafts.get(entry.id) ?? entry.note;
    note.placeholder = '写下你的思考、进展或复盘…';
    note.setAttribute('aria-label', '个人备注');
    note.addEventListener('input', () => drafts.set(entry.id, note.value));
    const actions = statusActions(entry);
    const save = button('保存备注', 'note', () => {
      commit(updateSparkNote(archive, entry.id, note.value));
      drafts.delete(entry.id);
      renderList();
      feedback.textContent = '个人备注已保存。';
    }, 'wis-tinted wis-save');
    actions.appendChild(save);
    region.append(detailsFor(entry, false), note, actions);
    row.appendChild(region);
    return row;
  }

  function renderList() {
    showMetric();
    const stats = summarizeArchiveStats(archive);
    count.textContent = String(stats.total);
    try { const digest = buildDigest(archive.entries);
      if (digest.total) count.title = `今日灵感 ${digest.total} 条`; } catch {}
    progress.replaceChildren(totalBadge, ...archiveProgressLabels(stats).map(label => node('span', 'wis-stat', label)));
    for (const [key, tab] of tabButtons) {
      tab.setAttribute('aria-pressed', String(key === filters.status));
      tab.title = `${statuses[key]} ${key === 'all' ? stats.total : stats.byStatus[key]} 条`;
    }
    const IMP = { high: 3, mid: 2, low: 1 }, EFF = { small: 1, mid: 2, large: 3 };
    const pq = new SparkPriorityQueue({ capacity: Math.max(archive.entries.length, 1) });
    const baseItems = filters.query
      ? searchArchive(filterArchive(archive, { ...filters, query: '' }), { query: filters.query, page: 1, pageSize: 200 }).items
      : filterArchive(archive, filters);
    for (const e of baseItems)
      pq.enqueue({ id: e.id, impact: IMP[e.impact] ?? 2, effort: EFF[e.effort] ?? 2, entry: e });
    const items = pq.toArray().map(x => x.entry ?? x);
    if (!items.some(e => e.id === expanded)) expanded = '';
    records.replaceChildren(...items.slice(0, visibleCount).map(renderRecord));
    if (!archive.entries.length) {
      records.appendChild(node('p', 'wis-empty', '新灵感和手工记录会保存在这里。'));
    } else if (!items.length) {
      const empty = node('div', 'wis-empty');
      empty.append(node('span', '', '没有符合条件的灵感'), button('清除筛选', '', resetFilters, 'wis-flat'));
      records.appendChild(empty);
    } else if (items.length > visibleCount) {
      records.appendChild(button(`查看更多（还有 ${items.length - visibleCount} 条）`, 'down', () => {
        visibleCount += 10;
        renderList();
      }, 'wis-more wis-flat'));
    }
  }

  function field(label, limit, multiline = false) {
    const el = node(multiline ? 'textarea' : 'input', 'wis-field');
    if (multiline) el.rows = 3;
    el.maxLength = limit;
    el.setAttribute('aria-label', label);
    el.placeholder = label;
    return el;
  }

  function openTool(key) {
    mode = key;
    for (const [id, control] of tools) control.setAttribute('aria-expanded', String(key === id));
    feedback.textContent = '';
    toolPanel.hidden = !key;
    toolPanel.replaceChildren();
    if (!key) return;
    const cancel = button('取消', '', () => openTool(''), 'wis-flat');
    const actions = node('div', 'wis-line wis-tool-actions');
    if (key === 'record') {
      const title = field('灵感标题（必填）', 120);
      const type = select('灵感分类', categories, 'wild');
      const detail = field('灵感详情', 600, true);
      const action = field('下一步怎么做？', 360);
      const tags = field('标签（空格或逗号分隔）', 200);
      const first = node('div', 'wis-line wis-form-head');
      first.append(title, type);
      const form = node('form', 'wis-form');
      const save = node('button', 'wis-btn wis-primary', '存入档案');
      save.type = 'submit';
      actions.append(tags, cancel, save);
      form.append(first, detail, action, actions);
      form.addEventListener('submit', event => {
        event.preventDefault();
        const next = addCustomSpark(archive, { title: title.value, category: type.value, detail: detail.value,
          actionHint: action.value, tags: tags.value.split(/[\s,，]+/) });
        if (next === archive) {
          feedback.textContent = title.value.trim() ? '档案中已有相同内容。' : '请填写灵感标题。';
          title.focus();
          return;
        }
        commit(next);
        drawRequest++;
        currentId = archive.entries[0].id;
        wrapped = false;
        openTool('');
        resetFilters();
        renderHero();
        feedback.textContent = '已记录你的灵感。';
      });
      toolPanel.appendChild(form);
      title.focus();
    } else if (key === 'import') {
      const input = field('粘贴 JSON 档案，或选择文件', MAX_IMPORT_LENGTH, true);
      const file = node('input', 'wis-file');
      file.type = 'file';
      file.accept = '.json,application/json';
      file.setAttribute('aria-label', '选择 JSON 文件');
      const submit = button('合并导入', 'upload', async () => {
        submit.disabled = true;
        try {
          const picked = file.files?.[0];
          if (picked?.size > MAX_IMPORT_LENGTH) throw new RangeError();
          const raw = picked ? await picked.text() : input.value;
          if (disposed || !toolPanel.contains(submit)) return;
          const incoming = deserializeArchive(raw);
          if (!incoming.entries.length) throw new TypeError();
          const before = archive.entries.length;
          commit(mergeSparkArchives(archive, incoming));
          const added = archive.entries.length - before;
          openTool('');
          resetFilters();
          feedback.textContent = `已合并 ${added} 条，跳过重复或超出容量的 ${incoming.entries.length - added} 条。`;
        } catch {
          if (!disposed && toolPanel.contains(submit)) feedback.textContent = '未找到可导入的条目，请检查 JSON 格式和文件大小（最多 5 MB）。';
        } finally { submit.disabled = false; }
      }, 'wis-primary');
      actions.append(file, cancel, submit);
      toolPanel.append(node('p', 'wis-subtle', '重复项保留本地状态与备注，合并后最多 200 条。'), input, actions);
    } else {
      const scope = select('Markdown 导出状态', Object.entries(statuses), filters.status);
      function saveAs(extension) {
        const data = extension === 'md' ? exportArchiveMarkdown(archive, { statusFilter: scope.value }) : exportArchiveJson(archive);
        try {
          download(doc, data, extension);
          openTool('');
          feedback.textContent = '已发起下载。';
        } catch {
          const output = field('导出内容', MAX_IMPORT_LENGTH, true);
          output.readOnly = true;
          output.value = data;
          toolPanel.replaceChildren(node('span', '', '当前环境无法下载，请复制下方内容。'), output, cancel);
          output.select();
        }
      }
      actions.append(scope, button('Markdown', 'download', () => saveAs('md'), 'wis-outline'),
        button('完整 JSON', 'download', () => saveAs('json'), 'wis-outline'), cancel);
      toolPanel.append(node('p', 'wis-subtle', 'Markdown 按所选状态导出；JSON 包含全部档案，可用于恢复。'), actions);
    }
  }

  let timer = null, deadline = 0, remaining = 0, previousInterval = 15;
  const hidden = () => doc.hidden || doc.visibilityState === 'hidden';
  function autoPaused() { return controls.killSwitch || !controls.curiosityEnabled; }
  function stopClock() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }
  function displayTime() {
    if (autoPaused()) {
      countdown.textContent = controls.killSwitch ? '已急停 · 仅手动' : '兴趣模式已关闭';
      return;
    }
    if (!archive.intervalMinutes) {
      countdown.textContent = '自动启发已暂停';
      return;
    }
    const seconds = Math.ceil(Math.max(0, remaining) / 1000);
    countdown.textContent = `下次启发 ${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }
  function canAutoDraw() {
    const active = doc.activeElement;
    const editing = active?.isContentEditable || ['input', 'textarea'].includes(active?.tagName?.toLowerCase())
      || active?.closest?.('[contenteditable="true"], [role="textbox"]');
    return loaded && !disposed && !hidden() && !autoPaused() && archive.intervalMinutes > 0 && !editing && !mode && !expanded;
  }
  function showInitial() {
    if (!loaded || !contextReady || disposed || currentId || hidden()) return;
    if (canAutoDraw()) showIdea(undefined, true);
    else hero.replaceChildren(node('p', 'wis-subtle', '准备好时，点击「立即来一条」获取灵感。'));
  }
  function tick() {
    if (disposed || hidden() || !archive.intervalMinutes) return;
    remaining = deadline - Date.now();
    if (remaining <= 0) {
      remaining = archive.intervalMinutes * 60000;
      deadline = Date.now() + remaining;
      if (canAutoDraw()) requestIdea(undefined, true);
    }
    displayTime();
  }
  function startClock(reset = true) {
    stopClock();
    const minutes = archive.intervalMinutes;
    if (minutes) previousInterval = minutes;
    interval.value = String(minutes);
    toggle.disabled = autoPaused();
    toggle.setAttribute('aria-checked', String(Boolean(minutes) && !autoPaused()));
    if (reset) remaining = minutes * 60000;
    if (minutes && !hidden() && !disposed && !autoPaused()) {
      deadline = Date.now() + remaining;
      timer = setInterval(tick, 1000);
    }
    displayTime();
  }
  function setIntervalChoice(minutes) {
    if (!INTERVAL_MINUTES.includes(minutes)) return;
    intervalTouched = true;
    commit({ ...archive, intervalMinutes: minutes });
    startClock();
  }
  function visibilityChanged() {
    consolePanel.expire();
    if (hidden()) {
      if (timer !== null) remaining = Math.max(1000, deadline - Date.now());
      stopClock();
    } else if (timer === null) {
      startClock(false);
      showInitial();
    }
  }
  doc.addEventListener('visibilitychange', visibilityChanged);
  startClock();
  hero.appendChild(node('p', 'wis-subtle', '正在整理灵感…'));
  void refreshContext(showInitial);
  Promise.all([storage.read(), consolePanel.load()]).then(([stored]) => {
    // Only fill missing records from a late read. Local edits also win if the
    // user changed the interval or closed the panel while storage was loading.
    loaded = true;
    if (modified) {
      const ids = new Set(archive.entries.map(e => e.fingerprint));
      archive = {
        ...archive, intervalMinutes: intervalTouched ? archive.intervalMinutes : stored.intervalMinutes,
        entries: [...archive.entries, ...stored.entries.filter(e => !ids.has(e.fingerprint))].slice(0, MAX_ENTRIES),
      };
      storage.write(archive);
    } else archive = stored;
    if (disposed) return;
    consolePanel.archiveReady();
    startClock();
    currentId ??= archive.entries.find(e => e.status !== 'dismissed')?.id;
    recent = archive.entries.slice(0, 8).map(e => e.id);
    if (!records.contains(doc.activeElement)) renderList();
    if (currentId) renderHero();
    else showInitial();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      stopClock();
      consolePanel.dispose();
      doc.removeEventListener('visibilitychange', visibilityChanged);
      drafts.clear();
      shell.remove();
      releaseStyles();
    },
  };
}
