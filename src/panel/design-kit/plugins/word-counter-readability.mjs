import {
  DEFAULT_CHUNK_CHARS, SPEED_PRESETS, analyzeText, assessReadability, computeChunkPlan,
  extractTopTerms, formatDuration, formatStatsReport, stripMarkdown,
} from './text-stats-core.mjs';
import { injectTextStatsStyles } from './text-stats-styles.mjs';

const KEY = 'word-counter-readability:settings:v1';
const memory = new Map();
const GOAL_PRESETS = [500, 1000, 2000];
const validGoal = value => Number.isSafeInteger(value) && value > 0 && value <= 9999999;
const number = new Intl.NumberFormat('zh-CN');
const SAMPLE = `# 写作，是把想法说清楚

写作从观察开始。清晨的咖啡、窗边的光线、街角的花店，都是故事的起点。把这些细节记下来，文字就有了温度。

## 给写作留一点空间

- **观察**：用准确的词语描绘眼前的画面。
- **阅读**：朗读每一句话，听听文字的节奏。
- **修改**：删去重复的词语，让想法更清晰。

> Good writing starts with careful reading. Clear thinking makes clear writing.

试试开启 [Markdown](https://commonmark.org/) 净化统计，看看标题、列表和链接在阅读时的实际字数。`;

// Remember a failed backend for this instance. A Web Storage getter can itself
// throw, for example in a sandboxed frame.
function settingsStore(api, view, alive) {
  const backends = new Set([() => api.storage, () => view.localStorage, () => memory]);
  return async function access(settings) {
    for (const getStore of backends) {
      if (!alive()) return;
      try {
        const store = getStore();
        if (!store) {
          backends.delete(getStore);
          continue;
        }
        if (settings) {
          if (store.set) await store.set(KEY, settings);
          else await store.setItem(KEY, JSON.stringify(settings));
          return;
        }
        const value = store.get ? await store.get(KEY) : await store.getItem(KEY);
        // A read may succeed even when the last write hit a storage quota.
        if (value == null) continue;
        return typeof value === 'string' ? JSON.parse(value) : value;
      } catch {
        backends.delete(getStore);
      }
    }
  };
}

const paths = {
  logo: 'M4 7V5h14v2M11 5v14M7 19h5M15 14l2.5 2.5L22 11',
  copy: 'M9 9h11v12H9zM5 15H3V3h11v2',
  report: 'M8 5H5v16h14V5h-3M9 3h6v4H9zM9 12h6m-6 4h4',
  total: 'M4 6h16M4 12h12M4 18h8',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3.5 2',
  cube: 'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  paragraph: 'M19 5H9a5 5 0 0 0 0 10h2M11 5v15M16 5v15',
  edit: 'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M10 14l1-4 8-8 3 3-8 8z',
  sample: 'M14 2H5v20h14V7zM14 2v6h5M9 12h6M9 16h4',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  goal: 'M20.5 10A9 9 0 1 1 14 3.5M16 12a4 4 0 1 1-4-4M12 12l6-6M18 6V3l-2 2v3h3l2-2z',
  pencil: 'M4 15 16 3l5 5L9 20l-6 1zM13 6l5 5',
  tags: 'M3 4h8l10 10-7 7L3 10zM8 8h.1',
  chunks: 'M4 3h16v6H4zM4 15h16v6H4zM3 12h3m4 0h4m4 0h3',
  chevron: 'm6 9 6 6 6-6',
};

/** Mount one independent workbench, using the document of the supplied root. */
export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? globalThis;
  const releaseStyles = injectTextStatsStyles(doc);
  const listeners = [];
  let disposed = false;
  let inputTimer, noticeTimer;
  const store = settingsStore(api, view, () => !disposed);
  const settings = { goal: 1000, stripMarkdown: false, speedPreset: 'normal' };
  const changed = new Set();
  let ready = false;
  let saving = false;

  function on(node, type, fn) {
    node.addEventListener(type, fn);
    listeners.push(() => node.removeEventListener(type, fn));
  }

  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const child of children) {
      node.appendChild(typeof child === 'string' ? doc.createTextNode(child) : child);
    }
    return node;
  }

  function icon(name) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'wcr-icon');
    const path = doc.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', paths[name]);
    svg.appendChild(path);
    return svg;
  }

  function button(action, label, glyph, variant = '') {
    const node = el('button', `wcr-btn ${variant}`, ...(glyph ? [icon(glyph), label] : [label]));
    node.type = 'button';
    node.setAttribute('data-action', action);
    return node;
  }

  function heading(glyph, title) {
    return el('h3', 'wcr-heading', icon(glyph), title);
  }

  const copyClean = button('copy-clean', '复制净化正文', 'copy');
  const copyReport = button('copy-report', '复制统计报告', 'report', 'wcr-primary');
  const header = el('header', 'wcr-header',
    el('h2', 'wcr-title', el('span', 'wcr-logo', icon('logo')), '字数与阅读分析'),
    el('div', 'wcr-actions', copyClean, copyReport));

  const values = {};
  function metric(name) {
    const value = el('span', 'wcr-value');
    value.setAttribute('data-stat', name);
    values[name] = value;
    return value;
  }
  function card(label, glyph, ...content) {
    const badge = paths[glyph] ? icon(glyph) : el('span', 'wcr-letter', glyph);
    return el('div', 'wcr-panel wcr-card', el('div', 'wcr-label', label, badge),
      el('div', 'wcr-amount', ...content));
  }
  const reading = card('预计阅读时长', 'clock', metric('readingTimeSec'));
  const tokens = card('Token 粗估', 'cube', el('span', 'wcr-approx', '≈'), metric('estimatedTokens'));
  tokens.title = '按汉字、英文、数字及标点启发式估算，非模型实际用量';
  const structure = card('段落 / 句数', 'paragraph', metric('paragraphs'), el('span', 'wcr-slash', '/'), metric('sentences'));
  const english = card('英文词数', 'Aa', metric('latinWords'));
  english.title = '包括英文单词与数字';
  const metrics = el('div', 'wcr-metrics',
    card('总字数', 'total', metric('totalWords')), card('中文字数', '文', metric('cjkChars')),
    english, reading, tokens, structure);

  const sample = button('sample', '示例文本', 'sample', 'wcr-quiet');
  const clear = button('clear', '清空', 'trash', 'wcr-quiet');
  const input = el('textarea', 'wcr-input');
  input.setAttribute('aria-label', '输入或粘贴文本');
  input.spellcheck = false;
  input.placeholder = '在此输入或粘贴文本…';
  const hint = el('div', 'wcr-hint', el('div', 'wcr-paper'),
    el('strong', '', '在此输入或粘贴文本'), el('span', '', '支持中英文混排和 Markdown 格式'));
  hint.setAttribute('aria-hidden', 'true');
  const toggle = el('input', 'wcr-toggle');
  toggle.type = 'checkbox';
  toggle.setAttribute('role', 'switch');
  const lineCount = metric('lines');
  const readability = el('span', 'wcr-readability');
  const speedButtons = Object.entries(SPEED_PRESETS).map(([id, preset]) => {
    const btn = button(`speed-${id}`, preset.label, null, 'wcr-speed');
    btn.title = `${preset.description} · 中文 ${preset.cjkPerMinute} 字/分钟，英文 ${preset.latinPerMinute} 词/分钟`;
    on(btn, 'click', () => {
      settings.speedPreset = id;
      changed.add('speedPreset');
      refresh();
      save();
    });
    return btn;
  });
  const speeds = el('div', 'wcr-speeds', ...speedButtons);
  speeds.setAttribute('role', 'group');
  speeds.setAttribute('aria-label', '阅读速度');
  const chunkToggle = button('toggle-chunks', '智能分段', 'chunks', 'wcr-quiet wcr-chunk-toggle');
  const chunkCount = el('span', 'wcr-chunk-count');
  chunkToggle.appendChild(chunkCount);
  chunkToggle.appendChild(icon('chevron'));
  const chunkList = el('div', 'wcr-chunk-list');
  const chunkInfo = el('div', 'wcr-chunk-info');
  const chunkPanel = el('div', 'wcr-chunk-panel', chunkInfo, chunkList);
  const editor = el('section', 'wcr-panel wcr-editor',
    el('div', 'wcr-toolbar', el('div', 'wcr-row', heading('edit', '文本编辑'), readability),
      el('div', 'wcr-tools', sample, clear)),
    el('div', 'wcr-page', input, hint),
    el('div', 'wcr-footer', el('label', 'wcr-switch', toggle, '按 Markdown 净化统计'),
      el('div', 'wcr-details', el('span', '', '字符 ', metric('charsWithSpaces')),
        el('span', '', '不含空格 ', metric('charsNoSpaces')), el('span', '', lineCount, ' 行'))),
    el('div', 'wcr-row wcr-reading-tools', el('div', 'wcr-row', '阅读速度', speeds), chunkToggle), chunkPanel);

  const percent = el('span', 'wcr-percent');
  const current = el('strong', 'wcr-current');
  const target = el('span', 'wcr-target');
  const goalMessage = el('span', 'wcr-remaining');
  const progress = el('progress', 'wcr-progress');
  progress.setAttribute('aria-label', '字数目标进度');
  const presets = GOAL_PRESETS.map(n => button(`goal-${n}`, String(n), null, 'wcr-preset'));
  const custom = el('input', 'wcr-custom');
  custom.type = 'number';
  custom.min = '1';
  custom.max = '9999999';
  custom.placeholder = '自定义';
  custom.setAttribute('aria-label', '自定义目标字数');
  const goals = el('section', 'wcr-panel wcr-goals',
    el('div', 'wcr-row', heading('goal', '字数目标'), percent),
    el('div', 'wcr-row wcr-goal-info', el('div', '', current, target), goalMessage),
    progress, el('div', 'wcr-presets', ...presets, el('label', 'wcr-custom-box', icon('pencil'), custom)));
  const cloud = el('div', 'wcr-cloud');
  const emptyMessage = el('span');
  const emptyCloud = el('div', 'wcr-no-terms', el('div', 'wcr-tag-art'), emptyMessage);
  const termsPanel = el('section', 'wcr-panel wcr-terms',
    el('div', 'wcr-row', heading('tags', '高频词'), el('span', 'wcr-top', 'TOP 10')), cloud, emptyCloud);
  const notice = el('div', 'wcr-notice');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  const host = el('section', 'wcr', header, metrics,
    el('div', 'wcr-body', editor, el('aside', 'wcr-side', goals, termsPanel)), notice);
  host.setAttribute('lang', 'zh-CN');
  host.setAttribute('aria-label', '字数与阅读分析');
  root.appendChild(host);

  let stats, topTerms;
  let chunks = [];
  let expanded = false;
  let lastSource, lastMode;

  function renderChunks() {
    chunkToggle.setAttribute('aria-expanded', String(expanded));
    chunkCount.textContent = `${chunks.length} 个片段`;
    chunkCount.hidden = !expanded && chunks.length < 2;
    chunkPanel.hidden = !expanded;
    chunkList.replaceChildren();
    if (!expanded) return;
    const scope = settings.stripMarkdown ? '净化正文' : '原文';
    chunkInfo.textContent = chunks.length ? `${scope} · 每段最多 ${number.format(DEFAULT_CHUNK_CHARS)} 个字符` : '输入文本后可预览并复制片段';
    for (const part of chunks) {
      const btn = button(`copy-chunk-${part.index}`, '复制', 'copy', 'wcr-quiet');
      btn.setAttribute('aria-label', `复制第 ${part.index} 个片段`);
      btn.setAttribute('data-chunk', part.index);
      chunkList.appendChild(el('div', 'wcr-chunk',
        el('strong', '', `第 ${part.index} 段`), el('span', 'wcr-chars', `${number.format(part.chars)} 字符`),
        el('span', 'wcr-preview', part.preview), btn));
    }
  }

  function updateChunks(source) {
    const wasLong = chunks.length > 1;
    chunks = computeChunkPlan(source);
    if (!wasLong && chunks.length > 1) expanded = true;
    if (!chunks.length) expanded = false;
    renderChunks();
  }

  function updateGoal() {
    const { goal } = settings;
    const count = stats.totalWords;
    const reached = count >= goal;
    current.textContent = number.format(count);
    target.textContent = ` / ${number.format(goal)} 字`;
    goalMessage.textContent = reached ? '目标达成' : `还差 ${number.format(goal - count)} 字`;
    percent.textContent = `${Math.min(100, Math.floor(count * 100 / goal))}%`;
    progress.max = goal;
    progress.value = Math.min(goal, count);
    presets.forEach((btn, i) => btn.setAttribute('aria-pressed', String(goal === GOAL_PRESETS[i])));
    if (doc.activeElement !== custom) custom.value = GOAL_PRESETS.includes(goal) ? '' : String(goal);
  }

  function updateInputState() {
    hint.hidden = !!input.value;
    clear.disabled = !input.value;
    copyClean.disabled = !input.value;
    emptyMessage.textContent = input.value ? '暂无符合条件的词语' : '输入文本后显示高频词';
  }

  function refresh() {
    clearTimeout(inputTimer);
    inputTimer = undefined;
    updateInputState();
    const source = settings.stripMarkdown ? stripMarkdown(input.value) : input.value;
    stats = analyzeText(source, { speedPreset: settings.speedPreset });
    for (const btn of speedButtons) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-action') === `speed-${settings.speedPreset}`));
    }
    const assessment = assessReadability(stats);
    readability.textContent = assessment.label;
    readability.setAttribute('data-level', assessment.level);
    readability.title = `可读性 · ${assessment.tip}`;
    readability.setAttribute('aria-label', `可读性：${assessment.label}。${assessment.tip}`);
    for (const [name, value] of Object.entries(values)) value.textContent = number.format(stats[name]);
    const duration = formatDuration(stats.readingTimeSec).split(' ');
    values.readingTimeSec.replaceChildren(...duration.map((part, i) =>
      i % 2 ? el('small', '', ` ${part}`) : doc.createTextNode(i ? ` ${part}` : part)));
    reading.title = `预计朗读 ${formatDuration(stats.speakingTimeSec)}`;
    structure.title = `平均句长 ${stats.avgSentenceLen} 字/句`;
    lineCount.title = `非空行 ${stats.nonEmptyLines}`;
    updateGoal();
    // Changing speed should not re-segment a long document or reset preview focus.
    if (source === lastSource && settings.stripMarkdown === lastMode) return;
    lastSource = source;
    lastMode = settings.stripMarkdown;
    updateChunks(source);
    topTerms = extractTopTerms(source);
    cloud.replaceChildren();
    emptyCloud.hidden = !!topTerms.length;
    cloud.hidden = !topTerms.length;
    for (const { term, count } of topTerms) {
      const rank = count === topTerms[0].count ? 'high' : count > 1 ? 'mid' : 'low';
      cloud.appendChild(el('span', `wcr-tag wcr-${rank}`, term, el('b', '', String(count))));
    }
  }

  // Coalesce edits while a write is in flight. A slow initial read may only
  // fill fields the user hasn't already changed.
  async function save() {
    if (!ready || saving) return;
    saving = true;
    while (!disposed && changed.size) {
      changed.clear();
      await store({ ...settings });
    }
    saving = false;
  }

  async function restore() {
    const saved = await store();
    if (disposed) return;
    if (!changed.has('goal') && validGoal(saved?.goal)) settings.goal = saved.goal;
    if (!changed.has('stripMarkdown') && typeof saved?.stripMarkdown === 'boolean') {
      settings.stripMarkdown = toggle.checked = saved.stripMarkdown;
    }
    if (!changed.has('speedPreset') && typeof saved?.speedPreset === 'string' && Object.hasOwn(SPEED_PRESETS, saved.speedPreset)) {
      settings.speedPreset = saved.speedPreset;
    }
    ready = true;
    refresh();
    save();
  }

  function setGoal(value) {
    if (!validGoal(value)) return;
    settings.goal = value;
    changed.add('goal');
    updateGoal();
    save();
  }

  async function notify(message, type) {
    if (disposed) return;
    try {
      if (typeof api.toast === 'function') return await api.toast(message, type);
      if (typeof api.toast?.[type] === 'function') return await api.toast[type](message);
    } catch { /* Use the local live region when the host cannot show a toast. */ }
    if (disposed) return;
    notice.textContent = message;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 2200);
  }

  async function copy(text, success) {
    for (const getClipboard of [() => api.clipboard, () => view.navigator?.clipboard]) {
      if (disposed) return;
      try {
        const clipboard = getClipboard();
        if (!clipboard) continue;
        if (typeof clipboard === 'function') await clipboard(text);
        else await clipboard.writeText(text);
        return notify(success, 'success');
      } catch { /* Try the browser clipboard if the host declined. */ }
    }
    return notify('复制失败，请检查剪贴板权限', 'error');
  }

  on(input, 'input', () => {
    updateInputState();
    clearTimeout(inputTimer);
    inputTimer = setTimeout(refresh, 120);
  });
  on(sample, 'click', () => { input.value = SAMPLE; refresh(); });
  on(clear, 'click', () => { input.value = ''; refresh(); input.focus(); });
  on(toggle, 'change', () => {
    settings.stripMarkdown = toggle.checked;
    changed.add('stripMarkdown');
    refresh();
    save();
  });
  presets.forEach((btn, i) => on(btn, 'click', () => setGoal(GOAL_PRESETS[i])));
  on(custom, 'input', () => setGoal(Number(custom.value)));
  on(custom, 'blur', () => { custom.value = GOAL_PRESETS.includes(settings.goal) ? '' : String(settings.goal); });
  on(chunkToggle, 'click', () => {
    const open = !expanded;
    if (inputTimer !== undefined) refresh();
    expanded = open;
    renderChunks();
  });
  // A single delegated listener covers every preview, even after re-segmentation.
  on(chunkList, 'click', event => {
    const index = Number(event.target.closest('button')?.getAttribute('data-chunk'));
    if (!index) return;
    if (inputTimer !== undefined) refresh();
    const part = chunks[index - 1];
    if (part) copy(part.text, `已复制第 ${index} 个片段`);
    else notify('文本已更新，请重新选择片段', 'error');
  });
  on(copyClean, 'click', () => copy(stripMarkdown(input.value), '已复制净化正文'));
  on(copyReport, 'click', () => {
    refresh(); // The latest keystroke may still be waiting for the debounce.
    copy(formatStatsReport(stats, { ...settings, topTerms }), '已复制统计报告');
  });
  refresh();
  restore();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(inputTimer);
      clearTimeout(noticeTimer);
      for (const off of listeners) off();
      host.remove();
      releaseStyles();
    },
  };
}
