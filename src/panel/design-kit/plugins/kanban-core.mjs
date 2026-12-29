const definitions = items => Object.freeze(items.map(item => Object.freeze(item)));

export const COLUMNS = definitions([
  { id: 'todo', label: '待办' },
  { id: 'doing', label: '进行中' },
  { id: 'done', label: '已完成' },
]);

export const PRIORITIES = definitions([
  { id: 'high', label: '高', weight: 3 },
  { id: 'medium', label: '中', weight: 2 },
  { id: 'low', label: '低', weight: 1 },
]);

const priorities = new Map(PRIORITIES.map(item => [item.id, item]));
const columnIds = new Set(COLUMNS.map(item => item.id));
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const board = cards => Object.freeze({ cards: Object.freeze(cards) });

function validateCard(input) {
  if (!isRecord(input)) return { error: '任务数据格式不正确' };
  if (!nonempty(input.title)) return { error: '任务标题不能为空' };
  const title = input.title.trim();
  if ([...title].length > 120) return { error: '任务标题不能超过 120 个字符' };

  const { id, note, column, priority, tags, createdAt } = input;
  if (!nonempty(id)) return { error: '任务编号无效' };
  if (typeof note !== 'string') return { error: '备注必须是文本' };
  if (!columnIds.has(column)) return { error: '请选择有效的任务列' };
  if (!priorities.has(priority)) return { error: '请选择有效的优先级' };
  const tagList = Array.isArray(tags) ? [...tags] : null;
  if (!tagList?.every(nonempty)) return { error: '标签必须是非空文本列表' };
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) return { error: '创建时间无效' };
  return {
    card: Object.freeze({ id, title, note, column, priority, tags: Object.freeze(tagList), createdAt }),
  };
}

// 核心不读取系统时钟。未传时间时使用逻辑时序，实际挂载时由界面传入毫秒时间戳。
function withDefaults(input, nextTime, ids) {
  const createdAt = input.createdAt === undefined ? nextTime : input.createdAt;
  let id = input.id;
  if (id === undefined) {
    const base = `card-${Number.isSafeInteger(createdAt) ? createdAt : nextTime}`;
    id = base;
    for (let i = 2; ids.has(id); i++) id = `${base}-${i}`;
  }
  return { note: '', column: 'todo', priority: 'medium', tags: [], ...input, id, createdAt };
}

function readCards(records, { allowDefaults = false, existing = [] } = {}) {
  const cards = [...existing];
  const ids = new Set(existing.map(card => card.id));
  let nextTime = 1;
  if (!Array.isArray(records)) return board(cards);
  for (const input of records) {
    if (!isRecord(input)) continue;
    const { card } = validateCard(allowDefaults ? withDefaults(input, nextTime, ids) : input);
    if (!card || ids.has(card.id)) continue;
    cards.push(card);
    ids.add(card.id);
    nextTime = Math.max(nextTime, card.createdAt + 1);
  }
  return board(cards);
}

export function createBoardState(cards = []) {
  return readCards(cards, { allowDefaults: true });
}

// 固定模板 ID，重复载入时保留用户已编辑或移动的卡片。
export const KANBAN_TEMPLATES = definitions([
  {
    id: 'plugin-release', name: '小插件上线清单',
    cards: createBoardState([
      { id: 'release:scope', title: '确认首版功能范围', column: 'done', tags: ['需求'] },
      { id: 'release:test', title: '跑通核心流程和边界测试', column: 'doing', priority: 'high', tags: ['测试'] },
      { id: 'release:access', title: '检查键盘导航和窄屏布局', priority: 'high', tags: ['体验'] },
      { id: 'release:docs', title: '补齐安装示例和更新说明', tags: ['文档'] },
      { id: 'release:publish', title: '发布并验证新版本', note: '在干净的工作台里重新挂载一次。', tags: ['发布'] },
    ]).cards,
  },
  {
    id: 'weekend-study', name: '周末学习计划',
    cards: createBoardState([
      { id: 'study:goal', title: '选定一个周末能完成的小项目', column: 'done', tags: ['计划'] },
      { id: 'study:read', title: '阅读入门章节并记录问题', column: 'doing', tags: ['阅读'] },
      { id: 'study:build', title: '独立做出最小示例', priority: 'high', tags: ['练习'] },
      { id: 'study:review', title: '整理三条学习心得', priority: 'low', note: '写下还想继续探索的一个问题。', tags: ['复盘'] },
    ]).cards,
  },
]);

const failure = (state, error) => ({ ok: false, state, error });
const success = (cards, card) => ({ ok: true, state: board(cards), card });

export function addCard(state, payload) {
  if (!isRecord(payload)) return failure(state, '请填写任务内容');
  const ids = new Set(state.cards.map(card => card.id));
  const nextTime = state.cards.reduce((next, card) => Math.max(next, card.createdAt + 1), 1);
  const { card, error } = validateCard(withDefaults(payload, nextTime, ids));
  if (error) return failure(state, error);
  if (ids.has(card.id)) return failure(state, '任务编号已存在');
  return success([...state.cards, card], card);
}

export function updateCard(state, id, patch) {
  const current = state.cards.find(card => card.id === id);
  if (!current) return failure(state, '找不到这项任务');
  if (!isRecord(patch)) return failure(state, '修改内容格式不正确');
  const { card, error } = validateCard({ ...current, ...patch, id, createdAt: current.createdAt });
  if (error) return failure(state, error);
  return success(state.cards.map(item => item === current ? card : item), card);
}

export function moveCard(state, id, targetColumn) {
  return updateCard(state, id, { column: targetColumn });
}

export function deleteCard(state, id) {
  const card = state.cards.find(item => item.id === id);
  if (!card) return failure(state, '找不到这项任务');
  return success(state.cards.filter(item => item !== card), card);
}

export function filterAndSortCards(cards, query = '', priority = 'all') {
  const keyword = query.trim().toLowerCase();
  return cards.filter(card => {
    if (priority && priority !== 'all' && card.priority !== priority) return false;
    return !keyword || [card.title, card.note, ...card.tags].some(text =>
      text.toLowerCase().includes(keyword));
  }).sort((a, b) =>
    priorities.get(b.priority).weight - priorities.get(a.priority).weight || b.createdAt - a.createdAt);
}

export function summarizeBoard(state) {
  const total = state.cards.length;
  const result = { total, todo: 0, doing: 0, done: 0, completionPercent: 0, highPriorityOpen: 0 };
  for (const card of state.cards) {
    result[card.column]++;
    if (card.column !== 'done' && card.priority === 'high') result.highPriorityOpen++;
  }
  if (total) result.completionPercent = Math.round(result.done / total * 100);
  return result;
}

export function checkWipLimit(state, limit = 5) {
  if (!Number.isSafeInteger(limit) || limit < 0) limit = 5;
  const count = state.cards.reduce((n, card) => n + (card.column === 'doing' ? 1 : 0), 0);
  const exceeded = count > limit;
  const tip = exceeded ? `进行中的任务已超过 ${limit} 项，建议先专注收尾。` : '';
  return { count, limit, exceeded, tip };
}

function markdownText(text) {
  return text.replace(/[\r\n\t\u0085\u2028\u2029]+/g, ' ').trim()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_{}\[\]()#!|~+$-]/g, '\\$&');
}

export function exportBoardMarkdown(state) {
  const lines = ['# 任务看板'];
  const sorted = filterAndSortCards(state.cards);
  for (const { id, label } of COLUMNS) {
    lines.push('', `## ${label}`, '');
    const cards = sorted.filter(card => card.column === id);
    if (!cards.length) lines.push('暂无任务');
    for (const card of cards) {
      const tags = card.tags.map(tag => ` #${markdownText(tag)}`).join('');
      const priority = priorities.get(card.priority).label;
      lines.push(`- [${id === 'done' ? 'x' : ' '}] ${markdownText(card.title)} · ${priority}优先级${tags}`);
      if (card.note.trim()) lines.push(`  - 备注：${markdownText(card.note)}`);
    }
  }
  return lines.join('\n') + '\n';
}

export function serializeBoard(state) {
  return JSON.stringify(readCards(state?.cards));
}

function parseBackup(json) {
  if (typeof json !== 'string') return null;
  try {
    const records = JSON.parse(json)?.cards;
    return Array.isArray(records) ? records : null;
  } catch {
    return null;
  }
}

export function deserializeBoard(json) {
  return readCards(parseBackup(json));
}

export function mergeBoardJson(state, jsonText) {
  const records = parseBackup(jsonText);
  if (!records) {
    return { state, addedCount: 0, skippedCount: 0, error: 'JSON 备份格式无效，请检查内容是否完整且包含 cards 数组。' };
  }
  const merged = readCards(records, { existing: state.cards });
  const addedCount = merged.cards.length - state.cards.length;
  return { state: addedCount ? merged : state, addedCount, skippedCount: records.length - addedCount };
}
