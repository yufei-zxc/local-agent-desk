export const SECTIONS = Object.freeze(['核心结论', '已定规则', '关键进展', '待办事项']);
export const DEFAULT_LIMIT = 15;
export const MEMORY_LIMIT = 200;
export const HISTORY_DAYS = 14;

const [CONCLUSION, RULE, PROGRESS, TASK] = SECTIONS;
export const PRESETS = Object.freeze({ general: '通用', workbench: '工作台与插件', hardware: '硬件与 KiCad' });
const presetWords = {
  workbench: {
    [CONCLUSION]: ['架构定稿', '接口定版', '入口冻结', '插件选型'],
    [RULE]: ['插件契约', '挂载规范', '权限边界', '抽屉规范', '接口约束'],
    [PROGRESS]: ['挂载成功', '插件注册成功', '联调通过', '卸载通过'],
    [TASK]: ['回归清单', '适配清单', '插件排期', '挂载异常', '卸载残留'],
  },
  hardware: {
    [CONCLUSION]: ['原理图定版', '板框冻结', '器件选型', 'BOM 定版', 'PCB 定版'],
    [RULE]: ['最小线宽', '电气间隙', '阻抗约束', '布线约束', '封装规范', 'DRC 规则'],
    [PROGRESS]: ['DRC 通过', 'ERC 通过', '投板完成', '打样完成'],
    [TASK]: ['DRC 报错', 'ERC 告警', '未布线', '飞线未清', '缺料', '返板排期'],
  },
};

function folded(text) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

// Compile a small literal lookup table once per extraction, never a pattern from user input.
function wordMatcher(words) {
  const terms = [];
  for (const section of SECTIONS) {
    const value = words?.[section];
    const list = typeof value === 'string' ? value.split(/[,，、\r\n]/u) : value;
    if (!Array.isArray(list)) continue;
    for (const word of list) {
      if (typeof word !== 'string') continue;
      const term = folded(word);
      if (term) terms.push({ term, section });
    }
  }
  terms.sort((a, b) => b.term.length - a.term.length);
  return text => terms.find(({ term }) => text.includes(term))?.section;
}

const scenes = new Map(Object.entries(presetWords).map(([id, words]) => [id, wordMatcher(words)]));
const labels = [
  /^(?:核心结论|结论|决策|决定|共识|定论|确定|最终方案|decision|conclusion)$/i,
  /^(?:已定规则|规则|约定|规范|约束|原则|红线|要求|rules?)$/i,
  /^(?:关键进展|进展|进度|成果|完成|已完成|更新|progress|done)$/i,
  /^(?:待办事项|待办|待处理|下一步|后续|计划|任务|to[- ]?do|fixme|next steps?)$/i,
];

const greetings = [
  /^(?:嗨+|哈[喽啰]|[哈呵嗯哦好啊呀]+|好[的嘞哒吧]|行|可以|没问题|了解了?|明白了?|(?:好的)?收到[了啦]?)$/,
  /^(?:大家|各位|你|您|同学们|老师|朋友们|小伙伴们)?(?:好|早|早安|[上中下]午好|早上好|晚上好|晚安|再见)[啊呀啦]?$/,
  /^(?:(?:非常|十分|太)?(?:谢谢|感谢|多谢|辛苦)(?:你们?|您|大家)?[啦了呀]?|不客气|不用谢|拜拜)$/,
  /^(?:hi|hello|hey|thanks?(?: you)?|thank you|ok(?:ay)?|got it|bye|good (?:morning|evening|night))$/i,
];

function isGreeting(text) {
  const words = text.replace(/[^\p{L}\p{N}]+$/u, '');
  return greetings.some(pattern => pattern.test(words));
}

function cleanSentence(text) {
  let value = text.trim().replace(/[。；;！!，,、.\s]+$/u, '');
  // Acknowledgements can also precede a useful statement on the same line.
  while (value) {
    const prefix = value.match(/^([^，,：:]{1,18})[，,：:]\s*/u);
    if (!prefix || !isGreeting(prefix[1].trim())) break;
    value = value.slice(prefix[0].length);
  }
  if (!/[\p{L}\p{N}]/u.test(value) || isGreeting(value)) return '';
  return value;
}

function classify(text) {
  if (/^(?:已经?|现已)(?:完成|实现|上线|交付|合并|更新|提交|修复|通过|测试|解决)|^完成了|^(?:done|finished|fixed|shipped)\b/i.test(text)) return PROGRESS;
  if (/待办|待处理|待确认|尚未|还没|未完成|下一步|明天|明日|下周|稍后|接下来|\b(?:todo|fixme|pending|tomorrow)\b/i.test(text)) return TASK;
  if (/严禁|禁止|不得|不许|不能|不准|不允许|不应|必须|务必|只能|仅限|仅允许|一律|统一(?:用|使用|采用|要求)|始终|每次都|不超过|最多|至少|上限|红线|规则是|约定|遵循|\b(?:must|never|always|required)\b/i.test(text)) return RULE;
  if (/结论|决定|敲定|确定(?:了|使用|用|采用|为|要|选)|已确定|已确认|达成(?:一致|共识)|最终|定为|选定|拍板|决议|^采用|\b(?:decided|agreed|conclusion)\b/i.test(text)) return CONCLUSION;
  if (/待(?:补|办|做|测|修|跟进|完善|验证|解决|更新|提交)|还需|仍需|需要|计划|准备|打算|将要|后续|尽快|^请|记得|\b(?:need to|should|plan to|next step)\b/i.test(text)) return TASK;
}

function heading(value) {
  const match = value.match(/^(?:【([^】]{1,16})】|\[([^\]]{1,16})\]|([^:：]{1,16})(?=[:：]|$))\s*[:：]?\s*/u);
  if (!match) return null;
  const label = (match[1] || match[2] || match[3]).trim();
  const section = SECTIONS[labels.findIndex(pattern => pattern.test(label))];
  return section ? { section, rest: value.slice(match[0].length) } : null;
}

function keyOf(text) {
  return folded(text).replace(/[。.!！?？,，;；]+$/u, '').trim();
}

function parseLine(line) {
  let text = line.trim().replace(/^(?:>\s*|#{1,6}\s+|[-*+•·]\s+|\d+[.、)]\s*)+/u, '');
  const stamp = text.match(/^[\[【]?(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}[ T])?\d{1,2}:\d{2}(?::\d{2})?[\]】]?\s*/u);
  if (stamp) text = text.slice(stamp[0].length);
  text = text.replace(/^(?:我|用户|助手|助理|系统|对方|user|assistant|system|ai|chatgpt|you|me)\s*[:：]\s*/i, '');
  const speaker = text.match(/^[\p{L}\p{N}_-]{1,16}\s*[:：]\s*(.+)$/u);
  if (speaker && !heading(text) && (stamp || heading(speaker[1]) || isGreeting(speaker[1]))) text = speaker[1];
  text = text.replace(/\*\*([^*\n]{1,20})\*\*/gu, '$1');
  const check = text.match(/^(\[[ xX✓]\]|✅|☑|✔|☐|⏳)\s*/u);
  if (!check) return { text };
  return { text: text.slice(check[0].length), section: /\[ \]|☐|⏳/u.test(check[1]) ? TASK : PROGRESS };
}

/** Reuse edits only for matching source sentences. Custom rows survive a new paste. */
export function extractBrief(source, previous = [], { preset = 'general', keywords } = {}) {
  const custom = wordMatcher(keywords);
  const scene = scenes.get(preset);
  const rows = [];
  const edits = new Map();
  const seen = new Set();
  for (const row of Array.isArray(previous) ? previous : []) {
    if (!SECTIONS.includes(row?.section) || typeof row.text !== 'string') continue;
    const item = { section: row.section, text: row.text, selected: row.selected !== false };
    if (row.custom === true) rows.push({ ...item, custom: true });
    // v1 stores "section\nkey". Reclassification may change only the section.
    else if (typeof row.original === 'string') edits.set(row.original.slice(row.original.indexOf('\n') + 1), item);
  }

  let block;
  for (const raw of String(source ?? '').split(/\r\n?|\n|\u2028|\u2029/u)) {
    if (!raw.trim()) continue;
    const line = parseLine(raw);
    const title = heading(line.text);
    if (title && !title.rest) {
      block = title.section;
      continue;
    }
    if (title) block = undefined;
    const body = title ? title.rest : line.text;
    const parts = body.split(/[；;。！？]+|[.!?]+(?=\s|$)/u);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i].trim();
      const tag = heading(part);
      const text = cleanSentence(tag ? tag.rest : part);
      if (!text) continue;
      const key = keyOf(text);
      if (seen.has(key)) continue;
      seen.add(key);
      const section = tag?.section ?? line.section ?? (i === 0 ? title?.section : undefined) ?? block
        ?? custom(key) ?? classify(text) ?? scene?.(key) ?? PROGRESS;
      const original = `${section}\n${key}`;
      const edit = edits.get(key);
      const edited = edit != null && edit.text !== text;
      rows.push({ section, text: edit?.text ?? text, selected: edit?.selected ?? true, original, edited });
    }
  }
  return rows;
}

export function localDate(now = new Date()) {
  const two = n => String(n).padStart(2, '0');
  return `${String(now.getFullYear()).padStart(4, '0')}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function dayNumber(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return NaN;
  return ms / 86400000;
}

function count(value, fallback = 0) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return fallback;
  return Math.max(0, Math.floor(Number(value)));
}

function literalMarkdown(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*\[\]~|]/g, '\\$&').replace(/^([#+-])(?=\s|#)/u, '\\$1');
}

/** Physical lines include blanks, but a final line terminator adds no phantom line. */
export function analyzeMemory(text = '') {
  const lines = String(text ?? '').split(/\r\n?|\n|\u2028|\u2029/u);
  if (lines.at(-1) === '') lines.pop();
  const index = new Map();
  function remember(value, line) {
    const key = keyOf(value);
    if (key && !index.has(key)) index.set(key, line);
  }
  lines.forEach((raw, i) => {
    if (!raw.trim() || /^\s*#{1,6}\s/u.test(raw)) return;
    // Reverse only the escapes produced by literalMarkdown, once, as plain text.
    const decoded = raw.replace(/\\([\\`*\[\]~|#+-])/gu, '$1')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const { text } = parseLine(decoded);
    remember(heading(text)?.rest ?? text, i + 1);
    // Keep the full bullet as well: literal content may itself start with a label or number.
    if (/^\s*-\s/u.test(raw)) remember(decoded.replace(/^\s*-\s+/u, ''), i + 1);
  });
  return { lines: lines.length, index };
}

export function mergeMemory(current, markdown) {
  if (!current || !markdown) return current || markdown || '';
  return current + (/[\r\n\u2028\u2029]$/u.test(current) ? '' : '\n') + markdown;
}

/** Count physical Markdown lines, including date and nonempty section headings. */
export function buildBrief(items, { limit = DEFAULT_LIMIT, date = localDate(), memory } = {}) {
  const cap = Math.min(MEMORY_LIMIT, count(limit, DEFAULT_LIMIT));
  if (!Number.isFinite(dayNumber(date))) throw new RangeError('日期应为有效的 YYYY-MM-DD');
  const measured = typeof memory === 'string' ? analyzeMemory(memory) : memory;
  const matches = new Map();
  const groups = new Map(SECTIONS.map(section => [section, []]));
  const seen = new Set();
  let duplicates = 0;
  for (const item of items) {
    if (!groups.has(item?.section) || typeof item.text !== 'string') continue;
    const text = item.text.replace(/\s+/gu, ' ').trim();
    if (!text) continue;
    const key = keyOf(text);
    const line = measured?.index.get(key);
    if (line) matches.set(item, line);
    if (item.selected === false || (line && !item.includeExisting)) continue;
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    groups.get(item.section).push(text);
  }

  // Reserve a first bullet and heading per section before distributing spare lines.
  const sizes = new Map();
  let room = cap - 1;
  let included = 0;
  while (room > 0) {
    const before = room;
    for (const [section, texts] of groups) {
      const n = sizes.get(section) ?? 0;
      const cost = n ? 1 : 2;
      if (n >= texts.length || room < cost) continue;
      sizes.set(section, n + 1);
      included++;
      room -= cost;
    }
    if (before === room) break;
  }
  const lines = [];
  if (included) lines.push(`### ${date} · 每日简报`);
  for (const [section, n] of sizes) {
    lines.push(`#### ${section}`);
    for (const text of groups.get(section).slice(0, n)) lines.push(`- ${literalMarkdown(text)}`);
  }
  return { markdown: lines.join('\n'), lines: lines.length, included, omitted: seen.size - included, duplicates, matches };
}

export function memoryUsage(existing, added = 0) {
  const total = count(existing) + count(added);
  const remaining = Math.max(0, MEMORY_LIMIT - total);
  const excess = Math.max(0, total - MEMORY_LIMIT);
  const level = excess ? 'over' : !remaining ? 'full' : total >= 180 ? 'warning' : 'safe';
  return { total, remaining, excess, level };
}

/** Calendar days, not elapsed local hours. The newest record for each day comes first. */
export function pruneHistory(history, today = localDate()) {
  const current = dayNumber(today);
  const days = new Map();
  for (const entry of Array.isArray(history) ? history : []) {
    const age = current - dayNumber(entry?.date);
    if (!(age >= 0 && age < HISTORY_DAYS) || days.has(entry.date)) continue;
    if (typeof entry.markdown !== 'string' || !entry.markdown.trim()) continue;
    days.set(entry.date, { date: entry.date, markdown: entry.markdown });
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function saveSnapshot(history, markdown, today = localDate()) {
  return pruneHistory([{ date: today, markdown }, ...history], today);
}

export function exportHistory(history, today = localDate()) {
  const snapshots = pruneHistory(history, today);
  if (!snapshots.length) return '';
  const sections = snapshots.map(({ date, markdown }) => {
    const title = `### ${date} · 每日简报`;
    return markdown.startsWith(title) ? markdown : `${title}\n${markdown}`;
  });
  return ['# 每日简报汇总', ...sections].join('\n\n');
}
