// All artwork uses a 48 × 48 viewBox. The first path also gets a light wash.
function symbol(id, label, accent, ...paths) {
  return Object.freeze({ id, label, accent, paths: Object.freeze(paths) });
}

export const CARD_SYMBOLS = Object.freeze([
  symbol('moon', '星月', '#7763bd',
    'M22 5A19 19 0 1 0 43 27C29 34 15 19 22 5Z',
    'M34 5Q35 13 42 14Q35 15 34 23Q33 15 26 14Q33 13 34 5Z'),
  symbol('whale', '鲸鱼', '#277fae',
    'M4 28C4 14 22 12 29 24Q34 31 38 22Q31 21 31 14Q37 14 39 18Q40 13 45 12Q46 19 42 22C42 44 4 46 4 28Z',
    'M5 31Q12 34 17 29M13 25h.4M18 12Q18 7 13 7M21 12Q21 6 26 5M22 32q5 5 10-1'),
  symbol('pine', '松叶', '#298363',
    'M24 4L12 19H18L8 30H16L6 39H42L32 30H40L30 19H36Z',
    'M24 18V44M18 24l6 5 6-5M16 32l8 5 8-5'),
  symbol('shell', '贝壳', '#c86e69',
    'M18 38Q12 44 10 38L4 23Q1 15 9 13Q10 6 18 9Q24 2 30 9Q38 6 39 13Q47 15 44 23L38 38Q36 44 30 38Z',
    'M9 13L19 33M18 9L22 32M30 9L26 32M39 13L29 33M19 38Q24 45 29 38'),
  symbol('lighthouse', '灯塔', '#cf603c',
    'M18 20H30L34 42H14ZM17 11H31V20H17ZM14 11L24 4L34 11Z',
    'M11 20H37M16 30L31 23M15 37L32 30M24 15v2M4 13l7 2M44 13l-7 2M7 42H41'),
  symbol('crane', '纸鹤', '#5877be',
    'M3 20L11 13L20 24L39 5L33 26L45 22L28 37L16 34L11 18Z',
    'M11 18L19 29L39 5M19 29L28 37L26 24L33 26M16 34L19 29'),
  symbol('cloud', '云朵', '#418da7',
    'M13 33A9 9 0 1 1 14 15C20 3 37 7 37 21A6 6 0 0 1 38 33Z',
    'M14 15Q17 16 18 20M37 21Q33 20 31 23M8 39H24Q30 39 28 36M33 39H39'),
  symbol('snow', '雪花', '#388fb6',
    'M24 15L32 20V28L24 33L16 28V20Z',
    'M24 4V44M18 8L24 13L30 8M18 40L24 35L30 40M6 14L42 34M7 21L14 19L13 12M35 36L34 29L41 27M6 34L42 14M7 27L14 29L13 36M35 12L34 19L41 21'),
  symbol('wave', '浪花', '#158c92',
    'M4 34C14 33 11 10 29 10Q41 10 44 23Q35 17 33 25Q31 34 43 34Q39 43 25 37Q14 43 4 34Z',
    'M13 33C21 30 18 18 29 17M23 32Q25 26 27 26M16 10l-1 1M8 17l1 1M36 5h.3'),
  symbol('lotus', '荷花', '#c45887',
    'M24 37Q6 40 3 20L10 22L9 13L17 17Q18 11 24 5Q30 11 31 17L39 13L38 22L45 20Q42 40 24 37Z',
    'M17 17Q25 24 24 37Q23 24 31 17M10 22Q20 25 24 37Q28 25 38 22M16 42L24 40L32 42'),
  symbol('compass', '指南针', '#b78328',
    'M42 25A18 18 0 1 1 6 25A18 18 0 1 1 42 25Z',
    'M20 7Q20 1 24 2Q28 1 28 7M14 35L20 21L34 15L28 29Z M20 21L28 29M24 10v2M24 38v2M9 25h2M37 25h2'),
  symbol('tea', '茶杯', '#9c713e',
    'M6 18H35V24Q35 38 21 38Q6 38 6 24Z',
    'M35 20C48 16 47 32 34 30M5 42H38M14 13C18 9 10 8 14 4M23 13C27 9 19 8 23 4M13 24Q13 30 19 31'),
]);

const SYMBOLS = new Map(CARD_SYMBOLS.map(symbol => [symbol.id, symbol]));

export function getSymbolById(symbolId) {
  return SYMBOLS.get(symbolId) ?? null;
}

export const DIFFICULTIES = Object.freeze({
  easy: Object.freeze({ label: '简单', columns: 4, rows: 3, pairs: 6 }),
  medium: Object.freeze({ label: '中等', columns: 4, rows: 4, pairs: 8 }),
  hard: Object.freeze({ label: '困难', columns: 6, rows: 4, pairs: 12 }),
});

function shuffle(items, rng) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export function createMemoryDeck(difficulty = 'easy', rng = Math.random) {
  if (!Object.hasOwn(DIFFICULTIES, difficulty)) throw new RangeError('未知难度');
  const { pairs } = DIFFICULTIES[difficulty];
  const choices = shuffle([...CARD_SYMBOLS], rng).slice(0, pairs);
  const deck = choices.flatMap(({ id: symbolId }) => [0, 1].map(copy =>
    Object.freeze({ id: `${symbolId}-${copy}`, symbolId })));
  return Object.freeze(shuffle(deck, rng));
}

export function getDailyMemorySeed(dateInput = new Date()) {
  // JS parses bare ISO dates as UTC; a calendar date here always means local time.
  const bare = typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput);
  const date = new Date(bare ? `${dateInput}T12:00:00` : dateInput);
  if (Number.isNaN(date.getTime())) throw new RangeError('无效日期');
  const dateKey = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, '0')).join('-');
  if (bare && dateKey !== dateInput) throw new RangeError('无效日期');
  let seed = 2166136261;
  for (const char of dateKey) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return { dateKey, seed: seed >>> 0 };
}

// Mulberry32: each new generator starts at the beginning of the day's sequence.
export function createMemoryRng(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let x = Math.imul(value ^ (value >>> 15), value | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const EMPTY = Object.freeze([]);

export function createMemoryGame(difficulty = 'easy', rng = Math.random) {
  const deck = createMemoryDeck(difficulty, rng);
  return Object.freeze({
    difficulty, deck, totalPairs: deck.length / 2,
    flipped: EMPTY, matched: EMPTY, moves: 0, score: 0, combo: 0, bestCombo: 0,
    resolving: false, mismatchPair: null, won: false,
  });
}

export function flipCard(state, index) {
  const { deck, flipped, matched } = state;
  if (state.won || state.resolving || !Number.isInteger(index) || !deck[index] ||
      flipped.includes(index) || matched.includes(index)) return state;

  const next = Object.freeze([...flipped, index]);
  if (next.length === 1) return Object.freeze({ ...state, flipped: next });

  const moves = state.moves + 1;
  if (deck[next[0]].symbolId !== deck[index].symbolId) {
    return Object.freeze({
      ...state, moves, combo: 0, flipped: next, resolving: true, mismatchPair: next,
    });
  }

  const found = Object.freeze([...matched, ...next]);
  const combo = state.combo + 1;
  return Object.freeze({
    ...state, moves, flipped: EMPTY, matched: found, score: state.score + 1,
    combo, bestCombo: Math.max(state.bestCombo, combo), won: found.length === deck.length,
  });
}

export function resolveMismatch(state) {
  if (!state.resolving) return state;
  return Object.freeze({ ...state, flipped: EMPTY, resolving: false, mismatchPair: null });
}

const NO_PROGRESS = Object.freeze({ matchedPairs: 0, totalPairs: 0, percent: 0 });

export function computeMatchProgress(state) {
  const { deck, matched, totalPairs } = state ?? {};
  if (!Array.isArray(deck) || !Array.isArray(matched) || !Number.isSafeInteger(totalPairs) ||
      totalPairs <= 0 || deck.length !== totalPairs * 2 || matched.length % 2 ||
      matched.length > deck.length || new Set(matched).size !== matched.length) return NO_PROGRESS;

  // The engine appends matched indices two at a time in discovery order.
  for (let i = 0; i < matched.length; i += 2) {
    const a = matched[i], b = matched[i + 1];
    if (!Number.isInteger(a) || !Number.isInteger(b) || !deck[a]?.symbolId ||
        deck[a].symbolId !== deck[b]?.symbolId) return NO_PROGRESS;
  }
  const matchedPairs = matched.length / 2;
  return { matchedPairs, totalPairs, percent: Math.round(100 * matchedPairs / totalPairs) };
}

export function rateMemoryPerformance(state) {
  if (state?.won !== true) return null;
  const { moves, totalPairs, bestCombo } = state;
  const efficiency = Number.isFinite(moves) && Number.isFinite(totalPairs) && totalPairs > 0
    ? Math.round(100 * totalPairs / moves) : 0;
  const efficiencyPercent = Math.max(0, Math.min(100, efficiency));
  // Reward a streak at the star thresholds without inflating the displayed efficiency.
  const rating = efficiencyPercent + (bestCombo >= 3 ? 5 : 0);
  const stars = rating >= 80 ? 3 : rating >= 50 ? 2 : 1;
  return { stars, label: ['坚持不懈', '记忆能手', '记忆大师'][stars - 1], efficiencyPercent };
}

function normalizeStats(stats) {
  return Object.fromEntries(Object.entries(DIFFICULTIES).map(([key, { pairs }]) => {
    const { bestMoves, bestTimeMs, wins } = stats?.[key] ?? {};
    return [key, {
      bestMoves: Number.isSafeInteger(bestMoves) && bestMoves >= pairs ? bestMoves : null,
      bestTimeMs: Number.isSafeInteger(bestTimeMs) && bestTimeMs >= 0 ? bestTimeMs : null,
      wins: Number.isSafeInteger(wins) && wins >= 0 ? wins : 0,
    }];
  }));
}

export function serializeMemoryStats(stats) {
  return JSON.stringify(normalizeStats(stats));
}

export function deserializeMemoryStats(json) {
  try {
    return normalizeStats(JSON.parse(json));
  } catch {
    return normalizeStats(null);
  }
}
