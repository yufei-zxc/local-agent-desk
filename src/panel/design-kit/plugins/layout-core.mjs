function freezeTree(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeTree(child);
    Object.freeze(value);
  }
  return value;
}

const distribution = ['space-between', 'space-around', 'space-evenly'];
const flexPositions = ['flex-start', 'center', 'flex-end'];
const gridPositions = ['start', 'center', 'end'];

export const FLEX_OPTIONS = freezeTree({
  flexDirection: ['row', 'row-reverse', 'column', 'column-reverse'],
  flexWrap: ['nowrap', 'wrap', 'wrap-reverse'],
  justifyContent: [...flexPositions, ...distribution],
  alignItems: ['stretch', ...flexPositions, 'baseline'],
  alignContent: ['stretch', ...flexPositions, ...distribution],
  alignSelf: ['auto', 'stretch', ...flexPositions, 'baseline'],
});

export const GRID_OPTIONS = freezeTree({
  gridAutoFlow: ['row', 'column', 'row dense', 'column dense'],
  justifyContent: ['stretch', ...gridPositions, ...distribution],
  justifyItems: ['stretch', ...gridPositions],
  alignItems: ['stretch', ...gridPositions, 'baseline'],
  alignContent: ['stretch', ...gridPositions, ...distribution],
  alignSelf: ['auto', 'stretch', ...gridPositions, 'baseline'],
});

export const PREVIEW_WIDTHS = Object.freeze(['100%', '640px', '360px']);
export const LIMITS = freezeTree({
  gap: [0, 48], itemCount: [1, 12], columns: [1, 6], rows: [1, 6],
  flexGrow: [0, 10], flexShrink: [0, 10], order: [-12, 12],
});

const unsafeKeys = ['__proto__', 'constructor', 'prototype'];

// Only copy known own data from a record. Never merge the input into defaults.
function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || unsafeKeys.some(key => Object.hasOwn(value, key))) return {};
  return value;
}

function own(obj, key) {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function integer(value, [min, max], fallback) {
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)) value = Number(value);
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.trunc(value))) : fallback;
}

function option(value, options, fallback = options[0]) {
  return options.includes(value) ? value : fallback;
}

export function normalizeLayoutState(state) {
  const s = record(state);
  const grid = own(s, 'mode') === 'grid';
  const options = grid ? GRID_OPTIONS : FLEX_OPTIONS;
  const source = Array.isArray(own(s, 'items')) ? s.items : [];
  const itemCount = integer(own(s, 'itemCount') ?? (source.length || 5), LIMITS.itemCount, 5);
  const columns = integer(own(s, 'columns'), LIMITS.columns, 3);
  const rows = integer(own(s, 'rows'), LIMITS.rows, 2);
  const autoFit = own(s, 'autoFit') === true;
  const items = Array.from({ length: itemCount }, (_, index) => {
    const item = record(own(source, index));
    return {
      flexGrow: integer(own(item, 'flexGrow'), LIMITS.flexGrow, 0),
      flexShrink: integer(own(item, 'flexShrink'), LIMITS.flexShrink, 1),
      order: integer(own(item, 'order'), LIMITS.order, 0),
      alignSelf: option(own(item, 'alignSelf'), options.alignSelf),
      // An auto-fit grid may shrink to a single column; never force a second track.
      colSpan: integer(own(item, 'colSpan'), [1, autoFit ? 1 : columns], 1),
      rowSpan: integer(own(item, 'rowSpan'), [1, rows], 1),
    };
  });
  return {
    mode: grid ? 'grid' : 'flex',
    flexDirection: option(own(s, 'flexDirection'), FLEX_OPTIONS.flexDirection),
    flexWrap: option(own(s, 'flexWrap'), FLEX_OPTIONS.flexWrap),
    gridAutoFlow: option(own(s, 'gridAutoFlow'), GRID_OPTIONS.gridAutoFlow),
    justifyItems: option(own(s, 'justifyItems'), GRID_OPTIONS.justifyItems),
    justifyContent: option(own(s, 'justifyContent'), options.justifyContent, grid ? 'stretch' : 'space-between'),
    alignItems: option(own(s, 'alignItems'), options.alignItems, grid ? 'stretch' : 'center'),
    alignContent: option(own(s, 'alignContent'), options.alignContent),
    gap: integer(own(s, 'gap'), LIMITS.gap, 16),
    columns, rows, autoFit, itemCount, items,
    selectedIndex: integer(own(s, 'selectedIndex'), [0, itemCount - 1], 0),
    previewWidth: option(own(s, 'previewWidth'), PREVIEW_WIDTHS),
  };
}

function preset(id, name, state) {
  return { id, name, state: normalizeLayoutState(state) };
}

export const LAYOUT_PRESETS = freezeTree([
  preset('navigation', '导航两端对齐', { itemCount: 5, justifyContent: 'space-between' }),
  preset('center', '绝对居中卡片', { itemCount: 1, justifyContent: 'center', alignItems: 'center' }),
  preset('sidebar', '双栏自适应侧边栏', {
    mode: 'grid', columns: 4, rows: 1, items: [{}, { colSpan: 3 }],
  }),
  preset('holy-grail', '圣杯三段式', {
    mode: 'grid', columns: 4, rows: 3, gap: 12,
    items: [{ colSpan: 4 }, {}, { colSpan: 2 }, {}, { colSpan: 4 }],
  }),
  preset('bento', '等宽 Bento 网格', {
    mode: 'grid', columns: 4, rows: 3, gap: 12,
    items: [{ colSpan: 2, rowSpan: 2 }, {}, {}, { colSpan: 2 }, {}, {}, { colSpan: 2 }],
  }),
  preset('waterfall', '响应式卡片瀑布流', {
    mode: 'grid', autoFit: true, gridAutoFlow: 'row dense', rows: 3, gap: 12,
    items: [{ rowSpan: 2 }, {}, { rowSpan: 2 }, {}, { rowSpan: 2 }, {}, {}, {}],
  }),
]);

const responsiveColumns = 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))';

// Both the live DOM and the CSS exporter consume these exact declarations.
export function layoutRules(state) {
  const s = normalizeLayoutState(state);
  const grid = s.mode === 'grid';
  const container = { display: s.mode };
  if (grid) {
    container['grid-template-columns'] = s.autoFit ? responsiveColumns : `repeat(${s.columns}, minmax(0, 1fr))`;
    container['grid-template-rows'] = `repeat(${s.rows}, minmax(0, 1fr))`;
    container['grid-auto-flow'] = s.gridAutoFlow;
    container[s.gridAutoFlow.startsWith('row') ? 'grid-auto-rows' : 'grid-auto-columns'] = 'minmax(0, 1fr)';
    container['justify-items'] = s.justifyItems;
  } else {
    container['flex-direction'] = s.flexDirection;
    container['flex-wrap'] = s.flexWrap;
  }
  container['justify-content'] = s.justifyContent;
  container['align-items'] = s.alignItems;
  container['align-content'] = s.alignContent;
  container.gap = `${s.gap}px`;

  const items = s.items.map(item => {
    const rule = {};
    if (grid) {
      if (item.colSpan !== 1) rule['grid-column'] = `span ${item.colSpan} / span ${item.colSpan}`;
      if (item.rowSpan !== 1) rule['grid-row'] = `span ${item.rowSpan} / span ${item.rowSpan}`;
    } else {
      if (item.flexGrow !== 0) rule['flex-grow'] = String(item.flexGrow);
      if (item.flexShrink !== 1) rule['flex-shrink'] = String(item.flexShrink);
    }
    if (item.order !== 0) rule.order = String(item.order);
    if (item.alignSelf !== 'auto') rule['align-self'] = item.alignSelf;
    return rule;
  });
  return { container, items };
}

function cssBlock(selector, declarations) {
  const lines = Object.entries(declarations).map(([key, value]) => `  ${key}: ${value};`);
  return `${selector} {\n${lines.join('\n')}\n}`;
}

function safeSelector(selector) {
  return typeof selector === 'string' && /^[.#]?[a-zA-Z_][\w-]*$/.test(selector) ? selector : '.container';
}

export function generateCssCode(state, selector = '.container') {
  selector = safeSelector(selector);
  const { container, items } = layoutRules(state);
  const blocks = [cssBlock(selector, container)];
  items.forEach((rule, i) => {
    if (Object.keys(rule).length) blocks.push(cssBlock(`${selector} > :nth-child(${i + 1})`, rule));
  });
  if (container['grid-template-columns'] === responsiveColumns) {
    blocks.push('/* 响应式：按 160px 最小列宽自动换列。跨行模拟瀑布流，不按内容高度排序。 */');
  }
  return blocks.join('\n\n');
}

const demoTags = ['main', 'section', 'article', 'aside', 'nav', 'header', 'footer', 'div', 'ul', 'ol'];
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => entities[char]);
}

export function generateHtmlDemo(state, selector = '.container') {
  const s = normalizeLayoutState(state);
  // A valid CSS identifier is not necessarily a safe HTML element name.
  const candidate = safeSelector(selector);
  const target = /^[.#]/.test(candidate) || demoTags.includes(candidate) ? candidate : '.container';
  const attribute = target.startsWith('.') ? 'class' : target.startsWith('#') ? 'id' : '';
  const tag = attribute ? 'main' : target;
  const identity = attribute ? ` ${attribute}="${escapeHtml(target.slice(1))}"` : '';
  const child = tag === 'ul' || tag === 'ol' ? 'li' : 'article';
  const title = escapeHtml(`${s.mode === 'grid' ? 'CSS Grid' : 'Flexbox'} 布局演示`);
  const items = s.items.map((_, index) => {
    const label = escapeHtml(String(index + 1).padStart(2, '0'));
    return `    <${child} aria-label="子项 ${label}"><span>${label}</span></${child}>`;
  });

  // Style is a raw-text context: only emit canonical CSS and an enumerated width.
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
${generateCssCode(s, target)}

/* 演示画布与子项外观 */
body {
  margin: 0;
  padding: clamp(12px, 4vw, 48px);
  background: #f4f7f6;
  font: 600 16px/1.4 system-ui, sans-serif;
}
[data-demo] {
  box-sizing: border-box;
  container-type: inline-size;
  width: ${s.previewWidth};
  max-width: 100%;
  height: clamp(260px, 45vh, 460px);
  margin: 0 auto;
  padding: 12px;
  overflow: auto;
  list-style: none;
  background: white;
  border: 1px dashed #94c7b5;
  border-radius: 14px;
}
[data-demo] > * {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-radius: 10px;
  background: #c4f2e2;
  color: #08775b;
  font-size: clamp(14px, 2.8cqw, 27px);
}
[data-demo] > :nth-child(5n+2) { background: #dceafe; color: #3565aa; }
[data-demo] > :nth-child(5n+3) { background: #eae1ff; color: #7554b8; }
[data-demo] > :nth-child(5n+4) { background: #ffe7cb; color: #a65b1f; }
[data-demo] > :nth-child(5n+5) { background: #ffdfeb; color: #ae456e; }
[data-demo] > *::before {
  content: "";
  display: block;
  width: clamp(66px, 13cqw, 132px);
  max-width: 100%;
  aspect-ratio: 1;
}
[data-demo] > * > span {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}
  </style>
</head>
<body>
  <${tag}${identity} data-demo aria-label="${title}">
${items.join('\n')}
  </${tag}>
</body>
</html>`;
}

function alignment(value) {
  return value.replace(/^(?:flex|space)-/, '');
}

function gapClass(px) {
  if (px === 1) return 'gap-px';
  if (px % 4 === 0 || (px < 16 && px % 2 === 0)) return `gap-${px / 4}`;
  return `gap-[${px}px]`;
}

// Child variants keep the entire result pasteable on the parent element.
export function generateTailwindClasses(state) {
  const s = normalizeLayoutState(state);
  const classes = [s.mode];
  if (s.mode === 'grid') {
    classes.push(
      s.autoFit ? `grid-cols-[${responsiveColumns.replaceAll(' ', '')}]` : `grid-cols-${s.columns}`,
      `grid-rows-${s.rows}`,
      `grid-flow-${s.gridAutoFlow.replace('column', 'col').replace(' ', '-')}`,
      s.gridAutoFlow.startsWith('row') ? 'auto-rows-fr' : 'auto-cols-fr',
      `justify-items-${s.justifyItems}`,
    );
  } else {
    classes.push(`flex-${s.flexDirection.replace('column', 'col')}`, `flex-${s.flexWrap}`);
  }
  classes.push(`justify-${alignment(s.justifyContent)}`, `items-${alignment(s.alignItems)}`,
    `content-${alignment(s.alignContent)}`, gapClass(s.gap));
  s.items.forEach((item, i) => {
    const add = name => classes.push(`[&>:nth-child(${i + 1})]:${name}`);
    if (s.mode === 'grid') {
      if (item.colSpan > 1) add(`col-span-${item.colSpan}`);
      if (item.rowSpan > 1) add(`row-span-${item.rowSpan}`);
    } else {
      if (item.flexGrow) add(item.flexGrow === 1 ? 'grow' : `grow-[${item.flexGrow}]`);
      if (item.flexShrink !== 1) add(item.flexShrink === 0 ? 'shrink-0' : `shrink-[${item.flexShrink}]`);
    }
    if (item.order) add(item.order < 0 ? `-order-${-item.order}` : `order-${item.order}`);
    if (item.alignSelf !== 'auto') add(`self-${alignment(item.alignSelf)}`);
  });
  return classes.join(' ');
}

export function serializeLayoutState(state) {
  return JSON.stringify(normalizeLayoutState(state));
}

export function deserializeLayoutState(json) {
  try {
    const value = JSON.parse(json, (key, data) => {
      if (unsafeKeys.includes(key)) throw new TypeError('Invalid layout key');
      return data;
    });
    return normalizeLayoutState(value);
  } catch {
    return normalizeLayoutState();
  }
}
