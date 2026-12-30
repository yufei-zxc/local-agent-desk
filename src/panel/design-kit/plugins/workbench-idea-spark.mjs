import {
  SPARK_CATEGORIES, SPARK_STATUSES, INTERVAL_MINUTES, MAX_ENTRIES, MAX_IMPORT_LENGTH,
  createSparkArchive, addSparkEntry, addCustomSpark, updateSparkNote, updateSparkStatus,
  generateSpark, summarizeWorkbench, runQuickDiagnostics, filterArchive, summarizeArchiveStats, archiveProgressLabels,
  serializeArchive, deserializeArchive, mergeSparkArchives, exportArchiveMarkdown, exportArchiveJson,
} from './spark-core.mjs';
import { acquireSparkStyles } from './spark-styles.mjs';

export const STORAGE_KEY = 'workbench-idea-spark.archive.v1';
const documentStores = new WeakMap();

// One ordered write queue per document, including writes still in flight when
// a panel is closed and immediately reopened. Failed tiers can be read-only.
function storageFor(doc, api) {
  if (!documentStores.has(doc)) documentStores.set(doc, { tail: Promise.resolve(), pending: 0 });
  const cache = documentStores.get(doc);
  const tiers = [() => api.storage, () => doc.defaultView?.localStorage ?? globalThis.localStorage];
  const unavailable = new Set();
  async function read() {
    if (cache.pending || cache.tier === tiers.length) return deserializeArchive(cache.raw);
    for (let i = cache.tier ?? 0; i < tiers.length; i++) {
      try {
        const store = tiers[i](), get = store?.get ?? store?.getItem;
        if (typeof get !== 'function') { unavailable.add(i); continue; }
        const raw = await get.call(store, STORAGE_KEY);
        if (raw != null && raw !== '') return deserializeArchive(raw);
      } catch {
        unavailable.add(i);
      }
    }
    return deserializeArchive(cache.raw);
  }
  function write(archive) {
    const raw = serializeArchive(archive);
    cache.raw = raw;
    cache.pending++;
    cache.tail = cache.tail.then(async () => {
      if (cache.raw !== raw) return;
      for (let i = 0; i < tiers.length; i++) {
        if (unavailable.has(i)) continue;
        try {
          const store = tiers[i](), set = store?.set ?? store?.setItem;
          if (typeof set !== 'function') continue;
          if (await set.call(store, STORAGE_KEY, raw) === false) continue;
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

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const { node, icon, button, select, illustration } = dom(doc);
  const releaseStyles = acquireSparkStyles(doc);
  const storage = storageFor(doc, api);
  let archive = createSparkArchive();
  let disposed = false, loaded = false, modified = false, intervalTouched = false;
  let context = null, contextRequest = 0, diagnosticsRequest = 0, drawRequest = 0, contextReady = false;
  let currentId, wrapped = false, recent = [], expanded = '', mode = '', visibleCount = 10;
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
  panel.append(header, hero, auto, check, library);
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
        'backlog', 'attn', 'pendingApprovals', 'duplicateOrders', 'missingIcons'].some(k => Object.hasOwn(data, k))) data = null;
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
    void refreshContext(snapshot => {
      if (ticket !== drawRequest) return;
      // A slow host may resolve after the page was hidden, the timer changed
      // or the user started editing. Recheck before touching the visible card.
      if (automatic && (clock !== timer || before !== archive || !canAutoDraw())) return;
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
    const actions = statusActions(entry);
    actions.appendChild(button('换一类', 'shuffle', () => {
      const next = (categories.findIndex(([id]) => id === entry.category) + 1) % categories.length;
      requestIdea(categories[next][0]);
    }, 'wis-shuffle'));
    hero.replaceChildren(illustration(), meta, title, detailsFor(entry, true), actions);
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
    progress.replaceChildren(totalBadge, ...archiveProgressLabels(stats).map(label => node('span', 'wis-stat', label)));
    for (const [key, tab] of tabButtons) {
      tab.setAttribute('aria-pressed', String(key === filters.status));
      tab.title = `${statuses[key]} ${key === 'all' ? stats.total : stats.byStatus[key]} 条`;
    }
    const items = filterArchive(archive, filters);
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
  function stopClock() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }
  function displayTime() {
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
    return loaded && !disposed && !hidden() && archive.intervalMinutes > 0 && !editing && !mode && !expanded;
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
    toggle.setAttribute('aria-checked', String(Boolean(minutes)));
    if (reset) remaining = minutes * 60000;
    if (minutes && !hidden() && !disposed) {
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
  storage.read().then(stored => {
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
      doc.removeEventListener('visibilitychange', visibilityChanged);
      drafts.clear();
      shell.remove();
      releaseStyles();
    },
  };
}
