export const MAX_CARDS = 200;
export const MAX_DECKS = 40;
export const MAX_TEXT = 12_000;
export const MAX_TITLE = 100;
export const MAX_MARKDOWN = 2_000_000;
const MAX_JSON = 8_000_000;
const MAX_HISTORY = 366;
const DAY = 86_400_000;
const MAX_TIME = 8_640_000_000_000_000;
const RETRY = 10 * 60_000;
export const INITIAL_SCHEDULE = Object.freeze({ easeFactor: 2.5, repetitions: 0, intervalDays: 0, dueAt: 0 });
const RESERVED = new Set(['__proto__', 'prototype', 'constructor']);
const QUALITY = [null, 1, 3, 4, 5];

function bounded(n, fallback, max) {
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback;
}

const timestamp = n => Math.floor(bounded(n, 0, MAX_TIME));
const ease = n => Math.max(1.3, bounded(n, 2.5, 1_000_000));
const repetitions = n => Math.floor(bounded(n, 0, 1_000_000));
const interval = n => bounded(n, 0, 36_500);
const validRating = n => Number.isInteger(n) && n >= 1 && n <= 4;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const safeText = value => typeof value === 'string' && !RESERVED.has(value.trim());

function historyOf(card) {
  if (!Array.isArray(card.history)) return [];
  return card.history.slice(-MAX_HISTORY)
    .filter(item => record(item) && validRating(item.rating) &&
      Number.isFinite(item.at) && item.at >= 0 && item.at <= MAX_TIME)
    .map(({ at, rating }) => ({ at: timestamp(at), rating }));
}

/** SM-2 uses the previous EF for today's interval and updates it for next time. */
export function reviewCardSm2(card, rating, nowMs) {
  if (!validRating(rating)) throw new RangeError('评分必须是 1、2、3 或 4');
  const at = timestamp(nowMs);
  const ef = ease(card.easeFactor);
  const gap = 5 - QUALITY[rating];
  const nextEase = ease(Math.round((ef + 0.1 - gap * (0.08 + gap * 0.02)) * 100) / 100);
  const count = rating === 1 ? 0 : repetitions(repetitions(card.repetitions) + 1);
  let days;
  if (!count) days = RETRY / DAY;
  else if (count === 1) days = 1;
  else if (count === 2) days = 6;
  else days = interval(Math.max(1, Math.round(interval(card.intervalDays) * ef)));
  const history = historyOf(card);
  history.push({ at, rating });
  return {
    ...card, easeFactor: nextEase, repetitions: count, intervalDays: days,
    dueAt: timestamp(at + Math.round(days * DAY)), lastReviewedAt: at,
    history: history.slice(-MAX_HISTORY),
  };
}

export function getDueCards(cards, nowMs) {
  const now = timestamp(nowMs);
  return cards.filter(card => timestamp(card.dueAt) <= now);
}

const tagKey = tag => typeof tag === 'string' ? tag.trim().toLowerCase() : '';

export function filterCardsByTag(cards, tag) {
  if (!Array.isArray(cards)) return [];
  const key = tagKey(tag);
  if (!key || key === 'all') return cards.slice();
  return cards.filter(card => Array.isArray(card?.tags) && card.tags.some(t => tagKey(t) === key));
}

// Convert local civil dates to consecutive integers, even across DST boundaries.
function localDay(ms) {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
}

export function computeReviewForecast(cards, days = 7, nowMs) {
  const length = Number.isFinite(days) ? Math.max(1, Math.min(30, Math.trunc(days))) : 7;
  const start = localDay(timestamp(nowMs));
  const forecast = Array.from({ length }, (_, i) => {
    // These are civil day numbers, not timestamps at 24-hour intervals from now.
    const date = new Date(Math.min(MAX_TIME, (start + i) * DAY));
    const dateKey = date.toISOString().split('T')[0];
    const label = i === 0 ? '今日' : i === 1 ? '明日' : `周${'日一二三四五六'[date.getUTCDay()]}`;
    return { dateKey, label, count: 0 };
  });
  for (const card of Array.isArray(cards) ? cards : []) {
    if (!record(card)) continue;
    const index = Math.max(0, localDay(timestamp(card.dueAt)) - start);
    if (index < length) forecast[index].count++;
  }
  return forecast;
}

export function computeDeckStats(cards, nowMs) {
  const now = timestamp(nowMs);
  const days = new Set();
  let newCards = 0, mastered = 0, totalEase = 0;
  for (const card of cards) {
    const history = historyOf(card);
    const reviewed = Number.isFinite(card.lastReviewedAt) && card.lastReviewedAt >= 0;
    if (!reviewed && !history.length && !repetitions(card.repetitions) && !interval(card.intervalDays)) newCards++;
    if (interval(card.intervalDays) >= 21) mastered++;
    totalEase += ease(card.easeFactor);
    if (reviewed && card.lastReviewedAt <= now) days.add(localDay(card.lastReviewedAt));
    for (const { at } of history) if (at <= now) days.add(localDay(at));
  }
  let day = localDay(now);
  if (!days.has(day)) day--;
  let streakDays = 0;
  while (Number.isFinite(day) && days.has(day)) {
    streakDays++;
    day--;
  }
  return {
    total: cards.length, due: getDueCards(cards, now).length, newCards, mastered,
    averageEaseFactor: cards.length ? Math.round(totalEase * 100 / cards.length) / 100 : 0,
    streakDays,
  };
}

export function parseTags(value) {
  const parts = Array.isArray(value) ? value.slice(0, 20).filter(safeText).join(',') : value;
  if (typeof parts !== 'string') return [];
  const tags = parts.split(/[,，\s]+/u).filter(tag => tag && tag.length <= 40 && safeText(tag));
  return [...new Set(tags)].slice(0, 20);
}

export function createCard(id, question, answer, tags = []) {
  return {
    id, question: question.trim(), answer: answer.trim(), tags: parseTags(tags),
    ...INITIAL_SCHEDULE,
    lastReviewedAt: null, history: [],
  };
}

function starter(id, title, rows) {
  return { id, title, cards: rows.map(([q, a, tags], i) => createCard(`${id}-${i + 1}`, q, a, tags)) };
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const STARTER_DECKS = deepFreeze([
  starter('esm', 'JS/ESM 速记', [
    ['动态导入 `import()` 的返回值是什么？', '一个 Promise。模块加载并执行成功后，它会兑现为模块命名空间对象。\n```js\nconst { default: render } = await import("./view.mjs");\n```', 'ESM 异步'],
    ['默认导出和具名导出如何一起导入？', '默认导入可以自定名称，具名导入用花括号，可用 `as` 取别名。\n```js\nimport draw, { size as width } from "./chart.mjs";\n```', 'ESM 导入'],
    ['为什么说静态导入是「实时绑定」？', '导出方更新绑定后，导入方读到的也是新值。导入方不能直接给这个绑定重新赋值。', 'ESM 作用域'],
    ['如何相对当前模块定位资源？', '用 `import.meta.url` 作为基准地址，不依赖进程的工作目录。\n```js\nconst url = new URL("./data.json", import.meta.url);\n```', 'ESM URL'],
    ['`Promise.all()` 中有一个任务失败会怎样？', '聚合 Promise 会以最先发生的拒绝原因拒绝，其他任务不会被自动取消。需要所有结果时用 `Promise.allSettled()`。', '异步'],
    ['`??` 与 `||` 选择默认值时有什么区别？', '`??` 只在左侧为 null 或 undefined 时取右侧。`||` 也会替换 0、空字符串和 false。', '运算符'],
  ]),
  starter('git', 'Git 常用救火', [
    ['如何撤销上一次本地提交，并保留暂存内容？', '```sh\ngit reset --soft HEAD~1\n```\n分支指针回退一个提交，暂存区和工作区保持原样。', '撤销'],
    ['误删本地分支，如何找回最近的提交？', '先在引用日志里找到提交，再从它建立新分支。\n```sh\ngit reflog\ngit branch rescue <commit>\n```', '恢复'],
    ['如何只取消某个文件的暂存？', '```sh\ngit restore --staged -- path/to/file\n```\n工作区的修改仍然保留。', '暂存区'],
    ['已推送的错误提交如何安全撤销？', '用 `git revert <commit>` 创建一个反向提交，避免改写共享历史。', '协作 撤销'],
    ['如何临时收起修改，包括未跟踪文件？', '用 `git stash push -u` 保存，回来后用 `git stash apply` 恢复并保留备份。', '工作区'],
    ['变基遇到冲突，怎样退回变基前？', '执行 `git rebase --abort`。若要继续，先解决冲突并暂存，再执行 `git rebase --continue`。', '变基'],
  ]),
  starter('http', 'HTTP 状态与缓存', [
    ['`304 Not Modified` 告诉浏览器做什么？', '条件请求验证通过，资源没有变化。复用本地缓存的响应体，并更新相应的缓存元数据。', '状态码 缓存'],
    ['`no-cache` 和 `no-store` 有何区别？', '`no-cache` 允许存储，但复用前必须验证。`no-store` 要求缓存不要存储本次响应。', '缓存'],
    ['ETag 对应哪个缓存再验证请求头？', '用 `If-None-Match` 发送上次的 ETag。对 GET 请求，匹配时通常返回 304。', '缓存 ETag'],
    ['`401` 与 `403` 如何区分？', '401 表示缺少有效身份凭据；403 表示服务器理解请求但拒绝执行，例如已登录却没有权限。', '状态码'],
    ['重定向时如何保留原请求方法和请求体？', '使用 307（临时）或 308（永久）。301、302 在某些客户端上可能把 POST 改为 GET。', '重定向'],
    ['`Vary: Accept-Encoding` 有什么作用？', '缓存复用响应时还需匹配请求的 Accept-Encoding，避免把不同压缩格式的响应混用。', '缓存'],
  ]),
]);

// The Markdown grammar is line-based. A closing fence must match the opener's
// character and be at least as long. Inside it even a bare --- is literal text.
export function fenceStart(line) {
  return /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? '';
}

export function fenceEnd(line, fence) {
  const run = line.trim();
  return run.startsWith(fence) && (fence[0] === '`' ? /^`+$/.test(run) : /^~+$/.test(run));
}

const FIELD = /^\s*(Q|A|Tags):[ \t]*(.*)$/i;
const SEPARATOR = /^\s*---\s*$/;
const UNSAFE_KEY = /^\s*(?:__proto__|prototype|constructor)\s*:/;
const SPECIAL = /^\s*(?:\\|---\s*$|`{3,}|~{3,}|(?:Q|A|Tags):|(?:__proto__|prototype|constructor)\s*:)/i;

export function parseMarkdownDeck(markdown) {
  const result = { title: '未命名牌组', cards: [], skipped: 0, warnings: [] };
  if (typeof markdown !== 'string' || markdown.length > MAX_MARKDOWN || !markdown.trim()) {
    result.warnings.push('请输入非空 Markdown，最多 200 万字符。');
    return result;
  }
  let first = true, fence = '', field = '', invalid = false, tags = '';
  let question = [], answer = [], overflow = 0;
  function finish() {
    if (field || invalid) {
      const q = question.join('\n').trim(), a = answer.join('\n').trim();
      if (invalid || fence || !q || !a || q.length > MAX_TEXT || a.length > MAX_TEXT) {
        result.skipped++;
      } else if (result.cards.length === MAX_CARDS) {
        overflow++;
      } else {
        result.cards.push(createCard(`card-${result.cards.length + 1}`, q, a, tags));
      }
    }
    question = []; answer = []; field = ''; tags = ''; invalid = false;
  }
  function append(line) {
    if (field === 'q') question.push(line);
    else if (field === 'a') answer.push(line);
    else if (line.trim()) invalid = true;
  }
  for (let line of markdown.split(/\r\n?|\n/)) {
    if (first && !line.trim()) continue;
    if (first) {
      first = false;
      const heading = /^\s*#\s+(.+)$/.exec(line);
      if (heading) {
        const title = heading[1].trim();
        if (title && safeText(title)) result.title = title.slice(0, MAX_TITLE);
        else result.warnings.push('已忽略无效标题。');
        continue;
      }
    }
    if (fence) {
      append(line);
      if (fenceEnd(line, fence)) fence = '';
      continue;
    }
    if (SEPARATOR.test(line)) { finish(); continue; }
    if (line.startsWith('\\') && SPECIAL.test(line.slice(1))) { append(line.slice(1)); continue; }
    if (UNSAFE_KEY.test(line)) invalid = true;
    const match = FIELD.exec(line);
    if (match) {
      const key = match[1].toLowerCase();
      if ((key === 'q' && field) || (key === 'a' && field !== 'q') || (key === 'tags' && field !== 'a')) invalid = true;
      field = key;
      line = match[2];
      if (key === 'tags') {
        tags = line;
        if (tags.split(/[,，\s]+/u).some(tag => RESERVED.has(tag))) invalid = true;
        continue;
      }
    }
    fence = fenceStart(line);
    append(line);
  }
  finish();
  if (result.skipped) result.warnings.push(`已跳过 ${result.skipped} 张：格式无效、内容过长或含保留键。`);
  if (overflow) result.warnings.push(`每组上限 ${MAX_CARDS} 张，已跳过多出的 ${overflow} 张。`);
  result.skipped += overflow;
  if (!result.cards.length && !result.skipped) result.warnings.push('没有找到有效的 Q: / A: 卡片。');
  return result;
}

function exportField(key, text) {
  let fence = '', start = -1;
  const lines = text.trim().split(/\r\n?|\n/).map((line, i) => {
    if (fence) {
      if (fenceEnd(line, fence)) fence = '';
    } else {
      fence = fenceStart(line);
      if (fence) start = i;
      else if (i && SPECIAL.test(line)) return '\\' + line;
    }
    return line;
  });
  // A manually edited, unmatched opener must not absorb the next field/card.
  const separator = fenceStart(lines[0]) ? '\n' : ' ';
  if (fence) {
    for (let i = start; i < lines.length; i++) if (SPECIAL.test(lines[i])) lines[i] = '\\' + lines[i];
  }
  return `${key}:${separator}${lines.join('\n')}`;
}

export function exportDeckToMarkdown(deck) {
  const title = cleanTitle(deck?.title) || '未命名牌组';
  const blocks = (Array.isArray(deck?.cards) ? deck.cards : []).slice(0, MAX_CARDS).map(card => {
    const lines = [exportField('Q', card.question), exportField('A', card.answer)];
    const tags = parseTags(card.tags);
    if (tags.length) lines.push(`Tags: ${tags.join(', ')}`);
    return lines.join('\n');
  });
  return `# ${title}\n\n${blocks.join('\n\n---\n\n')}\n`;
}

function cleanTitle(text) {
  return safeText(text) ? text.replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_TITLE) : '';
}

function uniqueId(id, used, prefix) {
  if (!safeText(id) || !id.trim() || id.length > 96 || used.has(id)) {
    let n = used.size + 1;
    do { id = `${prefix}-${n++}`; } while (used.has(id));
  }
  used.add(id);
  return id;
}

function restoreCards(cards) {
  const ids = new Set();
  const restored = [];
  for (const card of cards.slice(0, MAX_CARDS)) {
    if (!record(card) || ![card.question, card.answer].every(text =>
      typeof text === 'string' && text.trim() && text.length <= MAX_TEXT)) continue;
    const history = historyOf(card);
    const last = card.lastReviewedAt;
    restored.push({
      ...createCard(uniqueId(card.id, ids, 'card'), card.question, card.answer, card.tags),
      easeFactor: ease(card.easeFactor), repetitions: repetitions(card.repetitions),
      intervalDays: interval(card.intervalDays), dueAt: timestamp(card.dueAt), history,
      lastReviewedAt: Number.isFinite(last) && last >= 0 ? timestamp(last) : history.at(-1)?.at ?? null,
    });
  }
  return restored;
}

function normalizeState(value) {
  const ids = new Set(), decks = [];
  if (record(value) && Array.isArray(value.decks)) {
    for (const deck of value.decks.slice(0, MAX_DECKS)) {
      if (!record(deck) || !cleanTitle(deck.title) || !Array.isArray(deck.cards)) continue;
      decks.push({ id: uniqueId(deck.id, ids, 'deck'), title: cleanTitle(deck.title), cards: restoreCards(deck.cards) });
    }
  }
  // An explicitly empty library is valid (the user deleted the last deck).
  if (!decks.length && !(Array.isArray(value?.decks) && !value.decks.length)) {
    for (const deck of STARTER_DECKS) decks.push({ ...deck, cards: restoreCards(deck.cards) });
  }
  return {
    version: 1, decks,
    activeDeckId: decks.find(d => d.id === value?.activeDeckId)?.id ?? decks[0]?.id ?? null,
    theme: ['light', 'dark'].includes(value?.theme) ? value.theme : 'auto',
  };
}

export function serializeSrsState(state) {
  // Only serialize known fields; never merge arbitrary objects from storage.
  const json = JSON.stringify(normalizeState(state));
  if (json.length > MAX_JSON) throw new RangeError('存档超出 800 万字符上限');
  return json;
}

export function deserializeSrsState(json) {
  if (typeof json !== 'string' || json.length > MAX_JSON) return normalizeState(null);
  try {
    const parsed = JSON.parse(json, (key, value) => {
      if (RESERVED.has(key)) throw new TypeError('非法存档键');
      return value;
    });
    return normalizeState(parsed);
  } catch {
    return normalizeState(null);
  }
}
