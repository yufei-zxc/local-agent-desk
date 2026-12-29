import {
  parseSemver, compareSemver, bumpSemver, compileRange, analyzeRange, sortSemverList,
  commitTypes, formatConventionalCommit, buildChangelogMarkdown,
} from './semver-core.mjs';
import { injectSemverStyles } from './semver-styles.mjs';

const storageKey = 'semver-changelog-kit:preferences';
const memory = new WeakMap();
let instance = 0;

function preferences(doc, api) {
  const stores = [];
  for (const getStore of [() => api.storage, () => doc.defaultView?.localStorage ?? globalThis.localStorage]) {
    try {
      const store = getStore();
      if (store?.get && store?.set) {
        stores.push({ read: () => store.get(storageKey), write: data => store.set(storageKey, data) });
      } else if (store?.getItem && store?.setItem) {
        stores.push({
          read: () => store.getItem(storageKey),
          write: data => store.setItem(storageKey, JSON.stringify(data)),
        });
      }
    } catch { /* Access to localStorage itself can throw in a sandbox. */ }
  }
  stores.push({ read: () => memory.get(doc), write: data => memory.set(doc, data) });

  function read(i = 0) {
    if (!stores[i]) return null;
    const decode = raw => {
      const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return parseSemver(data?.version).valid && compileRange(data.range) ? data : read(i + 1);
    };
    try {
      const result = stores[i].read();
      return result?.then ? result.then(decode).catch(() => read(i + 1)) : decode(result);
    } catch { return read(i + 1); }
  }

  function write(data, i = 0) {
    if (!stores[i]) return;
    try {
      const result = stores[i].write(data);
      if (result?.then) return result.catch(() => write(data, i + 1));
    } catch { return write(data, i + 1); }
  }

  // Only one asynchronous host write at a time; coalesce intermediate keystrokes.
  let saving;
  let pending;
  function save(data) {
    if (saving) {
      pending = data;
      return;
    }
    saving = write(data);
    saving?.then(() => {
      saving = null;
      if (pending) save(pending);
      pending = null;
    });
  }
  return { read, save };
}

const icons = {
  branch: 'M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm3 3c6 0 9-4 9-9m0 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  book: 'M12 6C9 4 6 4 2 4.5v15c4-.5 7-.5 10 1.5 3-2 6-2 10-1.5v-15C18 4 15 4 12 6Zm0 0v15',
  layers: 'm12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 12h8m-8 4h6',
  tag: 'M3 4v7l10 10 8-8L11 3H4a1 1 0 0 0-1 1Zm4 3h.1',
  check: 'm5 12 4 4L19 6', close: 'M6 6l12 12M6 18 18 6',
  copy: 'M9 11a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2Zm6-6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2',
  up: 'M4 17 10 11l4 4 7-8m-7 0h7v7',
  compare: 'M5 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm14 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM5 9v6a3 3 0 0 0 3 3h3m-3-3 3 3-3 3m11-6V9a3 3 0 0 0-3-3h-3m3-3-3 3 3 3',
  swap: 'M3 8h17l-4-4M21 16H4l4 4',
  sort: 'M6 20V4m-4 4 4-4 4 4m3-3h3m-3 7h6m-6 7h9',
  plus: 'M5 12h14M12 5v14',
  range: 'M3 5v14M21 5v14M3 12h5m8 0h5M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  commits: 'M3 6h3m8 0h7M3 18h7m8 0h3M10 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm4 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
};

function svg(doc, tag, attributes) {
  const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

// Decorative isometric stack. SVG paint servers need unique IDs across mounts.
function illustration(doc, id) {
  if (!doc.createElementNS) return doc.createElement('span');
  const art = svg(doc, 'svg', { viewBox: '0 0 440 148', class: 'sck-art', 'aria-hidden': 'true' });
  const defs = svg(doc, 'defs', {});
  art.appendChild(defs);
  const grid = svg(doc, 'pattern', { id: `${id}-grid`, width: 76, height: 38, patternUnits: 'userSpaceOnUse' });
  grid.appendChild(svg(doc, 'path', { d: 'M0 0 76 38M0 38 76 0', stroke: '#38af8b', opacity: '.17', fill: 'none' }));
  defs.appendChild(grid);
  art.appendChild(svg(doc, 'rect', { width: 440, height: 148, fill: `url(#${id}-grid)` }));
  const paint = svg(doc, 'linearGradient', { id: `${id}-paint`, x2: '90%', y2: '80%' });
  paint.appendChild(svg(doc, 'stop', { 'stop-color': '#58e4b4' }));
  paint.appendChild(svg(doc, 'stop', { offset: '1', 'stop-color': '#00a778' }));
  defs.appendChild(paint);
  for (const [x, y, path] of [[89, 54, 'm89 54 72 36 84-42'], [150, 133, 'm150 133 116-58'],
    [366, 31, 'm366 31-100 50'], [400, 105, 'm400 105-37 18-115-58']]) {
    art.appendChild(svg(doc, 'path', { d: path, fill: 'none', stroke: '#2cb68c', opacity: '.75', 'stroke-dasharray': '4 4' }));
    art.appendChild(svg(doc, 'circle', { cx: x, cy: y, r: 4, stroke: '#f4fffa', 'stroke-width': 2, fill: '#38c997' }));
  }
  for (const [y, opacity] of [[99, .28], [73, .55], [47, 1]]) {
    const layer = svg(doc, 'g', { transform: `translate(256 ${y})`, opacity });
    layer.appendChild(svg(doc, 'path', {
      d: 'M-68 0v8q0 4 6 7l53 26q9 4 18 0l53-26q6-3 6-7V0Z', fill: '#008f68',
    }));
    layer.appendChild(svg(doc, 'path', {
      d: 'M-62-7-9-33q9-4 18 0L62-7q12 7 0 14L9 33q-9 4-18 0L-62 7q-12-7 0-14Z',
      fill: `url(#${id}-paint)`, stroke: '#a0f4d7',
    }));
    art.appendChild(layer);
  }
  art.appendChild(svg(doc, 'path', {
    d: 'M240 40l-15 7 15 7m32-14 15 7-15 7m-9-19-14 24', fill: 'none',
    stroke: 'white', 'stroke-width': 4.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  }));
  return art;
}

const releases = [
  ['major', '主版本'], ['minor', '次版本'], ['patch', '修订版'], ['release', '正式版'],
  ['premajor', '预主版本'], ['preminor', '预次版本'], ['prepatch', '预修订版'], ['prerelease', '预发布版'],
];

function today() {
  const date = new Date();
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const id = `sck-${++instance}`;
  const store = preferences(doc, api);
  const cleanup = [];
  let disposed = false;
  let toastTimer;

  function on(node, event, handler) {
    node.addEventListener(event, handler);
    cleanup.push(() => node.removeEventListener(event, handler));
  }
  function el(tag, cls, ...children) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    for (const child of children) {
      if (typeof child === 'string') node.textContent = child;
      else node.appendChild(child);
    }
    return node;
  }
  const box = (cls, ...children) => el('div', cls, ...children);
  const text = (value, cls = '') => el('span', cls, value);
  function icon(name) {
    if (!doc.createElementNS) return text('');
    const node = svg(doc, 'svg', {
      viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'sck-icon',
    });
    node.appendChild(svg(doc, 'path', { d: icons[name] }));
    return node;
  }
  function button(cls, label, handler, ...children) {
    const node = el('button', cls, ...children);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    on(node, 'click', handler);
    return node;
  }
  function field(name, label, value, type = 'text') {
    const node = el(type === 'textarea' ? 'textarea' : 'input', 'sck-input');
    if (type !== 'textarea') node.type = type;
    node.setAttribute('name', name);
    node.setAttribute('aria-label', label);
    node.autocomplete = 'off';
    node.spellcheck = false;
    node.value = value;
    return node;
  }
  const labeled = (label, control) => el('label', 'sck-field', text(label), control);
  const heading = (symbol, title, ...actions) => box('sck-heading',
    el('h2', '', icon(symbol), text(title)), ...actions);
  const toast = box('sck-toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  async function notify(message, type) {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return await api.toast(message, type);
      if (api.toast?.[type]) return await api.toast[type](message);
    } catch { /* Fall through to the in-panel notice. */ }
    if (disposed) return;
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2100);
  }
  async function copy(value, message) {
    if (!value || disposed) return;
    for (const source of [() => api.clipboard, () => (doc.defaultView?.navigator ?? globalThis.navigator)?.clipboard]) {
      try {
        const clipboard = source();
        if (typeof clipboard === 'function') await clipboard(value);
        else if (clipboard?.writeText) await clipboard.writeText(value);
        else continue;
        return notify(message, 'success');
      } catch { if (disposed) return; }
    }
    notify('复制失败，请检查剪贴板权限或手动复制', 'error');
  }

  const guide = box('sck-guide sck-card',
    box('', el('strong', '', '版本升级'), el('p', '', '主版本用于不兼容改动，次版本用于兼容的新功能，修订版用于修复。预发布版低于同号正式版，+构建信息不影响排序。')),
    box('', el('strong', '', '范围表达式'), el('p', '', '^ 锁定首个非零位，~1.2.3 锁定主次版本。空格表示同时满足，|| 表示任一满足。预发布版需显式指定同号预发布条件。')),
    box('', el('strong', '', '提交格式'), el('p', '', '每行一条：类型(范围)!: 描述。范围与 ! 可选。! 建议 major，feat 建议 minor，fix / perf 建议 patch。也支持 docs、refactor、test 和 chore。')));
  guide.hidden = true;
  guide.id = `${id}-guide`;
  const help = button('sck-btn', '规则速查', () => {
    guide.hidden = !guide.hidden;
    help.setAttribute('aria-expanded', String(!guide.hidden));
  }, icon('book'), text('规则速查'));
  help.setAttribute('aria-controls', guide.id);
  help.setAttribute('aria-expanded', 'false');
  const header = el('header', 'sck-header', box('sck-mark', icon('branch')),
    el('h1', '', 'SemVer 发布助手'), help);

  const version = field('version', '当前版本', '1.4.2');
  const badge = text('', 'sck-badge');
  const versionField = el('label', 'sck-field sck-version', box('sck-line', text('当前版本'), badge),
    box('sck-tag', icon('tag'), version));
  const preid = field('preid', '预发布标识', 'rc');
  const options = el('datalist', '', ...['alpha', 'beta', 'rc'].map(value => el('option', '', value)));
  options.id = `${id}-preids`;
  preid.setAttribute('list', options.id);
  const preField = labeled('预发布标识', preid);
  const date = field('date', '发布日期', today(), 'date');
  const dateField = labeled('发布日期', date);
  const error = text('', 'sck-error');
  error.setAttribute('role', 'status');
  const hero = box('sck-hero', illustration(doc, id), box('sck-hero-fields', versionField, preField, dateField, options), error);

  const tiles = releases.map(([type, title]) => {
    const value = text('', 'sck-tile-value');
    const node = button('sck-tile sck-card', `复制 ${type}`, () => copy(value.textContent, `已复制 ${value.textContent}`),
      box('sck-tile-label', text(title), text(type, 'sck-code'), icon('copy')), value);
    node.setAttribute('data-bump', type);
    return { type, node, value };
  });
  const previews = el('section', 'sck-preview',
    heading('up', '升级预览', text('点击卡片复制版本号', 'sck-hint')),
    box('sck-tiles', ...tiles.map(tile => tile.node)));

  const left = field('compare-a', '版本 A', version.value);
  const right = field('compare-b', '版本 B', '1.5.0');
  const comparison = box('sck-comparison');
  comparison.setAttribute('role', 'status');
  function compare() {
    const a = left.value.trim();
    const b = right.value.trim();
    const validA = parseSemver(a).valid;
    const validB = parseSemver(b).valid;
    left.setAttribute('aria-invalid', String(!validA));
    right.setAttribute('aria-invalid', String(!validB));
    comparison.textContent = '';
    if (!validA || !validB) {
      comparison.appendChild(text(`版本 ${validA ? 'B' : 'A'} 格式无效`, 'sck-error'));
      return;
    }
    const result = compareSemver(a, b);
    comparison.appendChild(text(`${a} ${['<', '=', '>'][result + 1]} ${b}`, 'sck-code'));
    comparison.appendChild(text(['版本 B 较新', '优先级相同', '版本 A 较新'][result + 1]));
  }
  const swap = button('sck-btn sck-swap', '交换版本', () => {
    [left.value, right.value] = [right.value, left.value];
    compare();
  }, icon('swap'));
  const compareCard = el('section', 'sck-tool sck-card', heading('compare', '版本比较'),
    box('sck-compare-fields', labeled('版本 A', left), swap, labeled('版本 B', right)), comparison);
  on(left, 'input', compare);
  on(right, 'input', compare);

  const range = field('range', '范围表达式', '^1.4.0');
  const samples = field('samples', '测试版本', '1.3.0, 1.4.2, 1.5.0, 2.0.0', 'textarea');
  samples.rows = 1;
  samples.placeholder = '以空格、逗号或换行分隔';
  const tally = text('', 'sck-tally');
  tally.setAttribute('role', 'status');
  const highest = text('', 'sck-highest');
  highest.setAttribute('role', 'status');
  const results = box('sck-results');
  const sampleList = () => samples.value.split(/[\s,，]+/).filter(Boolean);
  const sort = button('sck-link', '按语义排序', () => {
    const { sorted, invalid } = sortSemverList(sampleList());
    samples.value = sorted.concat(invalid).join(', ');
    testRange();
  }, icon('sort'), text('按语义排序'));
  sort.title = '按 SemVer 升序排列，无效版本保留在末尾';
  const rangeCard = el('section', 'sck-tool sck-card sck-range', heading('range', '范围测试', tally, highest, sort),
    box('sck-range-fields', labeled('范围表达式', range), labeled('测试版本（逗号或空格分隔）', samples)), results);
  function testRange() {
    const versions = sampleList();
    const report = analyzeRange(versions, range.value);
    results.textContent = '';
    tally.textContent = '';
    highest.textContent = report?.highest ? `最高匹配版本 ${report.highest}` : '';
    sort.disabled = versions.length < 2;
    range.setAttribute('aria-invalid', String(!report));
    if (!report || !versions.length) {
      results.appendChild(report ? text('请输入待测试的版本号', 'sck-hint') : text('范围无效，例如 >=1.0.0 <2.0.0', 'sck-error'));
      return !!report;
    }
    for (const { version: sample, pass, valid } of report.results) {
      const status = pass ? '匹配' : valid ? '不匹配' : '版本无效';
      const chip = box(`sck-chip ${pass ? 'sck-pass' : 'sck-miss'}`, icon(pass ? 'check' : 'close'), text(valid ? sample : `${sample} 无效`));
      chip.title = `${sample}：${status}`;
      chip.setAttribute('aria-label', chip.title);
      results.appendChild(chip);
    }
    tally.textContent = `${report.matched} / ${versions.length} 匹配`;
    return true;
  }
  on(samples, 'input', testRange);
  const versionsPanel = box('sck-panel', previews, box('sck-tools', compareCard, rangeCard));

  const commits = field('commits', '提交记录', '', 'textarea');
  const example = 'feat(editor): 支持批量编辑\nfix: 修复日期显示错误\nperf(api): 减少重复请求\ndocs: 补充发布说明';
  commits.placeholder = example;
  const stats = text('每行一条 Conventional Commit', 'sck-hint');
  stats.setAttribute('role', 'status');
  const suggestion = box('sck-suggestion');
  const markdown = el('pre', 'sck-markdown');
  const copyLog = button('sck-btn', '复制 Markdown', () => copyLog.disabled || copy(markdown.textContent, '已复制 Markdown'),
    icon('copy'), text('复制 Markdown'));
  let generated = false;
  function renderLog() {
    suggestion.textContent = '';
    copyLog.disabled = true;
    markdown.textContent = '生成的变更日志将在这里显示';
    if (!generated) {
      suggestion.textContent = '解析提交记录，获取升级建议';
      stats.textContent = '每行一条 Conventional Commit';
      return;
    }
    try {
      if (!date.value) throw new Error('请选择发布日期');
      if (!commits.value.trim()) throw new Error('请先输入提交记录');
      const log = buildChangelogMarkdown(version.value.trim(), date.value, commits.value, { autoBump: true });
      stats.textContent = `已解析 ${log.count} 条 · 忽略 ${log.ignored.length} 条`;
      if (!log.count) {
        suggestion.appendChild(text('未识别到有效提交，请检查格式', 'sck-error'));
        return;
      }
      suggestion.appendChild(text(log.suggestedBump ? `建议升级 ${log.suggestedBump}` : '无需升级'));
      suggestion.appendChild(icon('arrow'));
      suggestion.appendChild(text(log.version, 'sck-code'));
      markdown.textContent = log.markdown;
      copyLog.disabled = false;
    } catch (err) {
      suggestion.appendChild(text(err.message, 'sck-error'));
      stats.textContent = '请检查输入';
    }
  }
  function generate() {
    generated = true;
    renderLog();
  }
  const commitType = el('select', 'sck-input', ...commitTypes.map(type => el('option', '', type)));
  commitType.setAttribute('name', 'commit-type');
  commitType.setAttribute('aria-label', '提交类型');
  commitType.value = 'feat';
  const scope = field('commit-scope', '提交范围', '');
  scope.placeholder = '范围（可选）';
  const breaking = field('commit-breaking', '破坏性变更', 'yes', 'checkbox');
  breaking.className = 'sck-checkbox';
  const summary = field('commit-summary', '提交摘要', '');
  summary.placeholder = '提交摘要，例如：调整布局';
  const commitError = text('', 'sck-error');
  commitError.setAttribute('role', 'alert');
  function appendCommit() {
    let line;
    try {
      line = formatConventionalCommit({
        type: commitType.value, scope: scope.value, breaking: breaking.checked, summary: summary.value,
      });
    } catch (err) {
      commitError.textContent = err.message;
      return;
    }
    commitError.textContent = '';
    const separator = commits.value && !commits.value.endsWith('\n') ? '\n' : '';
    commits.value += separator + line;
    commits.scrollTop = commits.scrollHeight;
    summary.value = '';
    breaking.checked = false;
    generate();
    summary.focus();
  }
  on(summary, 'keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      appendCommit();
    }
  });
  const append = button('sck-btn', '追加提交', appendCommit, icon('plus'), text('追加提交'));
  const composer = el('section', 'sck-composer sck-card',
    el('h2', '', '单条提交拼装'), commitType, scope,
    el('label', 'sck-breaking', breaking, text('破坏性变更')), summary, append, commitError);
  const fill = button('sck-link', '填入示例', () => { commits.value = example; generate(); }, text('填入示例'));
  const clear = button('sck-link', '清空', () => { commits.value = ''; generated = false; renderLog(); }, text('清空'));
  const create = button('sck-btn sck-primary', '生成变更日志', generate, icon('file'), text('生成变更日志'));
  const logPanel = box('sck-panel sck-log', composer,
    el('section', 'sck-tool sck-card', heading('commits', '提交记录', fill, clear), commits, box('sck-actions', stats, create)),
    el('section', 'sck-tool sck-card', heading('file', 'Markdown 预览', copyLog), suggestion, markdown));
  on(date, 'input', renderLog);
  on(commits, 'input', renderLog);

  const panels = [versionsPanel, logPanel];
  function select(index) {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(index === i));
      tab.tabIndex = index === i ? 0 : -1;
      panels[i].hidden = index !== i;
    });
    preField.hidden = index !== 0;
    dateField.hidden = index !== 1;
    preview();
  }
  const tabs = ['版本与范围', '变更日志'].map((label, i) => {
    const tab = button('sck-tab', label, () => select(i), icon(i ? 'file' : 'layers'), text(label));
    tab.id = `${id}-tab-${i}`;
    tab.setAttribute('role', 'tab');
    panels[i].id = `${id}-panel-${i}`;
    panels[i].setAttribute('role', 'tabpanel');
    panels[i].setAttribute('aria-labelledby', tab.id);
    tab.setAttribute('aria-controls', panels[i].id);
    on(tab, 'keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - i;
      select(next);
      tabs[next].focus();
    });
    return tab;
  });
  const tablist = box('sck-tabs', ...tabs);
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', '发布工具');

  let prefs = { version: version.value, range: range.value };
  const edited = new Set();
  let loading = true;
  const earlyChanges = {};
  function save(key, value) {
    prefs = { ...prefs, [key]: value };
    if (loading) earlyChanges[key] = value;
    else store.save(prefs);
  }
  function preview() {
    const current = version.value.trim();
    const parsed = parseSemver(current);
    badge.textContent = parsed.valid ? (parsed.prerelease.length ? '预发布版' : '正式版') : '无效版本';
    badge.setAttribute('data-invalid', String(!parsed.valid));
    version.setAttribute('aria-invalid', String(!parsed.valid));
    let reason = parsed.reason;
    for (const { type, node, value } of tiles) {
      try {
        const next = bumpSemver(current, type, preid.value.trim() || undefined);
        value.textContent = next;
        node.setAttribute('aria-label', `复制 ${type} ${next}`);
        node.disabled = false;
      } catch (err) {
        reason ||= err.message;
        value.textContent = '—';
        node.setAttribute('aria-label', `${type} 不可用`);
        node.disabled = true;
      }
    }
    error.textContent = reason ?? '';
    error.hidden = !reason || (parsed.valid && preField.hidden);
  }
  function refreshVersion() {
    const parsed = parseSemver(version.value.trim());
    if (parsed.valid) {
      if (left.value === prefs.version) left.value = version.value.trim();
      if (parsed.prerelease.length) preid.value = parsed.prerelease[0];
    }
    compare();
    preview();
    renderLog();
    return parsed.valid;
  }
  on(preid, 'input', preview);
  on(version, 'input', () => {
    edited.add('version');
    if (refreshVersion()) save('version', version.value.trim());
  });
  on(range, 'input', () => {
    edited.add('range');
    if (testRange()) save('range', range.value.trim());
  });
  function restore(data) {
    loading = false;
    if (!disposed && data) {
      if (!edited.has('version')) {
        version.value = data.version;
        refreshVersion();
      }
      if (!edited.has('range')) {
        range.value = data.range;
        testRange();
      }
    }
    prefs = { ...prefs, ...data, ...earlyChanges };
    if (Object.keys(earlyChanges).length) store.save(prefs);
  }

  const shell = box('sck', box('sck-body', header, tablist, guide, hero, ...panels), toast);
  select(0);
  compare();
  renderLog();
  testRange();
  const releaseStyles = injectSemverStyles(doc);
  root.appendChild(shell);
  const saved = store.read();
  if (saved?.then) saved.then(restore);
  else restore(saved);
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(toastTimer);
      for (const off of cleanup) off();
      shell.remove();
      releaseStyles();
    },
  };
}
