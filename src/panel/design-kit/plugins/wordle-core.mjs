export const WORD_LENGTH = 5;
export const MAX_GUESSES = 6;

// Each row contributes one word from each topic, so consecutive days vary in theme.
export const WORD_CATEGORIES = Object.freeze(['编程', '自然', '星海', '日常']);
export const WORD_LIST = Object.freeze([
  ['array 数组', 'apple 苹果', 'orbit 轨道', 'smile 微笑'],
  ['async 异步的', 'berry 浆果', 'lunar 月球的', 'bread 面包'],
  ['cache 缓存', 'bloom 开花', 'solar 太阳的', 'dance 跳舞'],
  ['class 类；类别', 'birch 桦树', 'comet 彗星', 'dream 梦想'],
  ['click 点击', 'cedar 雪松', 'earth 地球', 'happy 快乐的'],
  ['cloud 云计算；云', 'coral 珊瑚', 'ocean 海洋', 'heart 心'],
  ['debug 调试', 'daisy 雏菊', 'beach 海滩', 'honey 蜂蜜'],
  ['event 事件', 'eagle 鹰', 'coast 海岸', 'light 光；轻的'],
  ['field 字段', 'flora 植物群', 'delta 三角洲', 'lucky 幸运的'],
  ['float 浮点数；漂浮', 'grass 草地', 'diver 潜水员', 'magic 魔法'],
  ['frame 帧；框架', 'green 绿色的', 'ferry 渡船', 'music 音乐'],
  ['graph 图；图表', 'lemon 柠檬', 'globe 地球仪', 'peace 和平；宁静'],
  ['index 索引', 'maple 枫树', 'pearl 珍珠', 'piano 钢琴'],
  ['input 输入', 'olive 橄榄', 'polar 极地的', 'plant 植物；种植'],
  ['layer 层', 'panda 大熊猫', 'sandy 沙质的', 'quiet 安静的'],
  ['logic 逻辑', 'peach 桃子', 'shell 贝壳', 'relax 放松'],
  ['merge 合并', 'petal 花瓣', 'shine 闪耀', 'share 分享'],
  ['model 模型', 'river 河流', 'shore 岸边', 'smart 聪明的'],
  ['mouse 鼠标', 'robin 知更鸟', 'space 太空', 'sweet 甜的'],
  ['patch 补丁', 'sunny 晴朗的', 'spark 火花；闪光', 'table 桌子'],
  ['pixel 像素', 'tiger 老虎', 'speed 速度', 'thank 感谢'],
  ['print 打印；输出', 'tulip 郁金香', 'stars 星星', 'toast 烤面包；祝酒'],
  ['query 查询', 'water 水', 'tides 潮汐', 'train 火车；训练'],
  ['reset 重置', 'wheat 小麦', 'waves 海浪', 'trust 信任'],
  ['scope 作用域', 'zebra 斑马', 'whale 鲸', 'voice 声音；嗓音'],
  ['stack 栈；堆叠', 'acorn 橡子', 'world 世界', 'write 书写'],
  ['style 样式', 'creek 小溪', 'azure 蔚蓝色', 'brave 勇敢的'],
  ['queue 队列', 'frost 霜', 'fleet 船队', 'cheer 欢呼；鼓励'],
  ['token 令牌', 'fruit 水果', 'north 北方', 'fresh 新鲜的'],
  ['trace 追踪', 'grape 葡萄', 'south 南方', 'laugh 笑'],
  ['value 值', 'grove 小树林', 'yacht 游艇', 'learn 学习'],
  ['while 当……时；循环', 'lotus 莲花', 'kayak 皮划艇', 'pizza 披萨'],
  ['erase 擦除', 'mango 芒果', 'islet 小岛', 'enjoy 享受'],
  ['build 构建', 'moose 驼鹿', 'dwarf 矮星', 'story 故事'],
  ['fetch 获取', 'stone 石头', 'atoll 环礁', 'color 颜色'],
  ['route 路由；路线', 'windy 有风的', 'clear 晴朗的；清澈的', 'jolly 欢乐的'],
].flatMap(row => row.map((pair, i) => {
  const [word, zhHint] = pair.split(' ');
  return Object.freeze({ word, zhHint, category: WORD_CATEGORIES[i] });
})));

const emptyList = Object.freeze([]);
const categoryLists = new Map(WORD_CATEGORIES.map(category => [
  category, Object.freeze(WORD_LIST.filter(entry => entry.category === category)),
]));

export function getWordsByCategory(category = 'all') {
  return category === 'all' ? WORD_LIST : categoryLists.get(category) ?? emptyList;
}

function normalizeWord(value) {
  return typeof value === 'string' && /^[A-Za-z]{5}$/.test(value) ? value.toLowerCase() : null;
}

export function evaluateGuess(guess, answer) {
  guess = normalizeWord(guess);
  answer = normalizeWord(answer);
  if (!guess || !answer) throw new RangeError('需要 5 个英文字母');

  const remaining = new Map();
  const result = Array(WORD_LENGTH).fill('absent');
  for (const ch of answer) remaining.set(ch, (remaining.get(ch) ?? 0) + 1);
  // Reserve exact matches before any misplaced letter can use their quota.
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (guess[i] === answer[i]) {
      result[i] = 'correct';
      remaining.set(guess[i], remaining.get(guess[i]) - 1);
    }
  }
  for (let i = 0; i < WORD_LENGTH; i++) {
    const count = remaining.get(guess[i]);
    if (result[i] !== 'correct' && count > 0) {
      result[i] = 'present';
      remaining.set(guess[i], count - 1);
    }
  }
  return result;
}

const priority = { correct: 3, present: 2, absent: 1 };

export function mergeKeyboardState(prevStates, guess, evaluation) {
  const next = { ...prevStates };
  for (const [i, ch] of [...guess.toLowerCase()].entries()) {
    if (priority[evaluation[i]] > (priority[next[ch]] ?? 0)) next[ch] = evaluation[i];
  }
  return next;
}

function localDateKey(dateInput = new Date()) {
  // A bare ISO date normally parses as UTC. Treat it as a local calendar day instead.
  const localDate = typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)
    ? `${dateInput}T12:00:00` : dateInput;
  const date = new Date(localDate);
  if (!Number.isFinite(date.getTime())) throw new RangeError('日期无效');
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const pad = n => String(n).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
}

export function getDailyWord(dateInput) {
  const dateKey = localDateKey(dateInput);
  // Count calendar days, not 24-hour intervals since local midnight (DST).
  const serial = Date.parse(dateKey) / 86400000;
  const index = ((serial % WORD_LIST.length) + WORD_LIST.length) % WORD_LIST.length;
  return { dateKey, index, entry: WORD_LIST[index] };
}

export function createWordleGame(options = {}) {
  const mode = options.mode === 'daily' ? 'daily' : 'random';
  const daily = mode === 'daily' ? getDailyWord(options.date) : null;
  let entry = daily?.entry;
  if (!entry && options.answer != null) {
    const word = normalizeWord(options.answer);
    if (!word) throw new RangeError('谜底需要 5 个英文字母');
    entry = WORD_LIST.find(item => item.word === word) ?? { word, zhHint: '', category: '自选' };
  }
  if (!entry) {
    const category = getWordsByCategory(options.category);
    const words = category.length ? category : WORD_LIST;
    const pool = options.excludeWord ? words.filter(item => item.word !== options.excludeWord) : words;
    entry = pool[Math.floor((options.random ?? Math.random)() * pool.length)];
  }
  return {
    mode, dateKey: daily?.dateKey ?? localDateKey(options.date), index: daily?.index ?? null,
    entry, answer: entry.word, status: 'playing', guesses: [], keyboardStates: {},
  };
}

export function submitGuess(state, guess) {
  const word = normalizeWord(guess);
  if (state.status !== 'playing' || !word) return state;
  const evaluation = evaluateGuess(word, state.answer);
  const guesses = [...state.guesses, { guess: word, evaluation }];
  const status = word === state.answer ? 'won' : guesses.length === MAX_GUESSES ? 'lost' : 'playing';
  return {
    ...state, status, guesses,
    keyboardStates: mergeKeyboardState(state.keyboardStates, word, evaluation),
  };
}

const squares = { correct: '🟩', present: '🟨', absent: '⬜' };

export function formatShareGrid(state, stats) {
  const daily = state.mode === 'daily';
  const header = ['猜词小憩', daily ? '每日挑战' : '随机挑战'];
  if (/^\d{4}-\d{2}-\d{2}$/.test(state.dateKey)) header.push(state.dateKey);
  if (daily && Number.isInteger(state.index)) header.push(`第 ${state.index + 1} 期`);
  const streak = stats && cleanStats(stats).currentStreak;
  if (streak) header.push(`连胜 ${streak}`);
  const score = state.status === 'won' ? state.guesses.length : state.status === 'lost' ? 'X' : '?';
  header.push(`${score}/${MAX_GUESSES}`);
  const rows = state.guesses.map(({ evaluation }) => evaluation.map(s => squares[s]).join(''));
  return [header.join(' · '), ...rows].join('\n');
}

export { formatShareGrid as buildShareText };

function cleanStats(value) {
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const played = count(value?.played);
  const wins = Math.min(played, count(value?.wins));
  const currentStreak = Math.min(wins, count(value?.currentStreak));
  const bestStreak = Math.max(currentStreak, Math.min(wins, count(value?.bestStreak)));
  const bins = Array.isArray(value?.distribution) ? value.distribution : [];
  const distribution = Array.from({ length: MAX_GUESSES }, (_, i) => Math.min(wins, count(bins[i])));
  return { played, wins, currentStreak, bestStreak, distribution };
}

export function computeWordleInsights(stats) {
  const { played, wins, distribution } = cleanStats(stats);
  const distributionTotal = distribution.reduce((total, n) => total + n, 0);
  const steps = distribution.reduce((total, n, i) => total + n * (i + 1), 0);
  return {
    winRatePercent: played ? Math.round(wins * 100 / played) : 0,
    avgGuessCount: distributionTotal ? steps / distributionTotal : 0,
    bestGuessStep: distributionTotal ? distribution.findIndex(n => n > 0) + 1 : null,
    distributionTotal,
  };
}

export function serializeWordleStats(stats) {
  return JSON.stringify(cleanStats(stats));
}

export function deserializeWordleStats(json) {
  try {
    return cleanStats(JSON.parse(json));
  } catch {
    return cleanStats(null);
  }
}

export function recordResult(stats, game) {
  if (game.status === 'playing') return stats;
  const won = game.status === 'won';
  const currentStreak = won ? stats.currentStreak + 1 : 0;
  const distribution = [...stats.distribution];
  if (won) distribution[game.guesses.length - 1]++;
  return {
    played: stats.played + 1, wins: stats.wins + Number(won), currentStreak,
    bestStreak: Math.max(stats.bestStreak, currentStreak), distribution,
  };
}
