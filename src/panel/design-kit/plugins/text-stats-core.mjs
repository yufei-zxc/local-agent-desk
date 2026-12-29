const HAN = /[\p{Unified_Ideograph}〇]/u;
const LATIN = /\p{Script=Latin}/u;
const DIGIT = /\p{Nd}/u;
const WORD = /[\p{Script=Latin}\p{Nd}]+(?:['’-][\p{Script=Latin}\p{Nd}]+|(?<=\p{Nd})[.,]\p{Nd}+)*/gu;

export const SPEED_PRESETS = Object.freeze({
  skim: Object.freeze({
    label: '速读', description: '快速浏览，抓住要点',
    cjkPerMinute: 600, latinPerMinute: 320, speakingCjkPerMinute: 300, speakingLatinPerMinute: 180,
  }),
  normal: Object.freeze({
    label: '常速', description: '日常阅读，理解主要内容',
    cjkPerMinute: 400, latinPerMinute: 220, speakingCjkPerMinute: 240, speakingLatinPerMinute: 150,
  }),
  careful: Object.freeze({
    label: '精读', description: '逐句审校，留意细节',
    cjkPerMinute: 250, latinPerMinute: 150, speakingCjkPerMinute: 180, speakingLatinPerMinute: 110,
  }),
});

export const DEFAULT_CHUNK_CHARS = 1500;

// Index balanced destinations once. An unmatched opener must not cause a scan
// to the end of the line for every subsequent opener.
function inlinePairs(line) {
  const pairs = new Map();
  const parens = [];
  const brackets = [];
  const ticks = new Map();
  for (const { 0: token, index } of line.matchAll(/\\.|`+|[()[\]]/g)) {
    if (token === '(') parens.push(index);
    if (token === '[') brackets.push(index);
    if (token === ')' && parens.length) pairs.set(parens.pop(), index);
    if (token === ']' && brackets.length) pairs.set(brackets.pop(), index);
    if (token[0] === '`') {
      const previous = ticks.get(token.length);
      if (previous !== undefined) pairs.set(previous, index);
      ticks.set(token.length, index);
    }
  }
  return pairs;
}

function stripInline(line) {
  if (!/[\\`[*_~]/.test(line)) return line;
  const pairs = inlinePairs(line);
  const parts = [];
  const labels = [];
  const emphasis = [];
  const markers = /\\[!-/:-@[-`{-~]|`+|!?\[|\]|\*+|_+|~{2,}/g;
  let cursor = 0;
  let match;
  while ((match = markers.exec(line))) {
    const { 0: marker, index } = match;
    parts.push(line.slice(cursor, index));
    cursor = markers.lastIndex;
    const symbol = marker[0];
    if (symbol === '\\') {
      parts.push(marker[1]);
    } else if (symbol === '`' && pairs.has(index)) {
      const end = pairs.get(index);
      parts.push(line.slice(cursor, end));
      cursor = markers.lastIndex = end + marker.length;
    } else if (marker.endsWith('[')) {
      labels.push({ slot: parts.length, start: cursor });
      parts.push(marker);
    } else if (marker === ']' && labels.length) {
      const { slot, start } = labels.pop();
      if ('(['.includes(line[cursor]) && pairs.has(cursor)) {
        parts[slot] = parts[slot] === '![' && index === start ? '图片' : '';
        cursor = markers.lastIndex = pairs.get(cursor) + 1;
      } else {
        parts.push(marker);
      }
    } else if ('*_~'.includes(symbol)) {
      const before = line[index - 1] || ' ';
      const after = line[cursor] || ' ';
      // Preserve identifiers such as user_name_id, and unmatched punctuation.
      if (symbol === '_' && /[a-z0-9]/i.test(before) && /[a-z0-9]/i.test(after)) {
        parts.push(marker);
        continue;
      }
      let remaining = marker.length;
      while (remaining && !/\s/.test(before) && emphasis.at(-1)?.symbol === symbol) {
        const open = emphasis.at(-1);
        const used = Math.min(open.length, remaining);
        open.length -= used;
        remaining -= used;
        parts[open.slot] = symbol.repeat(open.length);
        if (!open.length) emphasis.pop();
      }
      if (remaining && !/\s/.test(after)) {
        emphasis.push({ slot: parts.length, length: remaining, symbol });
      }
      parts.push(symbol.repeat(remaining));
    } else {
      parts.push(marker);
    }
  }
  parts.push(line.slice(cursor));
  return parts.join('');
}

/** Convert common Markdown to plain text. Code is literal, never parsed as markup. */
export function stripMarkdown(text) {
  const output = [];
  let fence;
  for (let line of String(text ?? '').split(/\r\n?|\n/)) {
    if (fence) {
      if (fence.quoted) line = line.replace(/^(?:[ \t]*>[ \t]?)+/, '');
      const closing = line.match(/^\s*(`{3,}|~{3,})\s*$/)?.[1];
      if (closing?.startsWith(fence.marker)) fence = undefined;
      else output.push(line);
      continue;
    }

    const quoted = /^\s*>/.test(line);
    line = line.replace(/^(?:[ \t]*>[ \t]?)+/, '');
    if (/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,}|={3,}\s*)$/.test(line)) continue;
    if (/^\s*\[[^\]]+\]:\s*\S/.test(line)) continue;
    line = line.replace(/^(?:[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+)+/, '')
      .replace(/^\[[ xX]\]\s+/, '');
    const opener = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (opener && !(opener[1][0] === '`' && opener[2].includes('`'))) {
      fence = { marker: opener[1], quoted };
      continue;
    }
    if (/^\s*#{1,6}(?:\s|$)/.test(line)) {
      line = line.replace(/^\s*#{1,6}\s*/, '').trimEnd();
      if (line.endsWith('#')) line = line.replace(/(?<=\s)#+$/, '').trimEnd();
    }
    output.push(stripInline(line));
  }
  let start = 0;
  while (output[start] === '') start++;
  while (output.at(-1) === '') output.pop();
  return output.slice(start).join('\n');
}

function sourceText(text, options) {
  return options.stripMarkdown ? stripMarkdown(text) : String(text ?? '');
}

function speed(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Counts Unicode code points, rather than UTF-16 code units. */
export function analyzeText(text, options = {}) {
  const source = sourceText(text, options);
  let charsWithSpaces = 0;
  let charsNoSpaces = 0;
  let cjkChars = 0;
  let tokens = 0;
  let latinRun = 0;
  let digitRun = 0;
  for (const char of source) {
    charsWithSpaces++;
    if (/\s/u.test(char)) {
      latinRun = digitRun = 0;
      continue;
    }
    charsNoSpaces++;
    if (LATIN.test(char)) {
      if (latinRun++ % 4 === 0) tokens++;
      digitRun = 0;
    } else if (DIGIT.test(char)) {
      if (digitRun++ % 3 === 0) tokens++;
      latinRun = 0;
    } else {
      latinRun = digitRun = 0;
      if (HAN.test(char)) {
        cjkChars++;
        tokens += 1.5;
      } else {
        tokens += /\p{Extended_Pictographic}/u.test(char) ? 2 : 1;
      }
    }
  }

  const rows = source ? source.split(/\r\n?|\n/) : [];
  let nonEmptyLines = 0;
  let paragraphs = 0;
  let inParagraph = false;
  let sentences = 0;
  for (const row of rows) {
    if (!row.trim()) {
      inParagraph = false;
      continue;
    }
    if (!inParagraph) paragraphs++;
    inParagraph = true;
    nonEmptyLines++;
    // Do not split decimal numbers or count runs of punctuation as sentences.
    for (const piece of row.split(/[。！？!?…]|(?<!\p{Nd})\.|\.(?!\p{Nd})/u)) {
      if (/[\p{L}\p{N}]/u.test(piece)) sentences++;
    }
  }

  const latinWords = source.match(WORD)?.length ?? 0;
  const totalWords = cjkChars + latinWords;
  const preset = Object.hasOwn(SPEED_PRESETS, options.speedPreset)
    ? SPEED_PRESETS[options.speedPreset] : SPEED_PRESETS.normal;
  const duration = (cpm, wpm) => Math.ceil(60 * cjkChars / cpm + 60 * latinWords / wpm);
  return {
    charsWithSpaces, charsNoSpaces, cjkChars, latinWords, totalWords,
    lines: rows.length, nonEmptyLines, paragraphs, sentences,
    estimatedTokens: Math.ceil(tokens),
    readingTimeSec: duration(speed(options.cjkPerMinute, preset.cjkPerMinute), speed(options.latinPerMinute, preset.latinPerMinute)),
    speakingTimeSec: duration(speed(options.speakingCjkPerMinute, preset.speakingCjkPerMinute),
      speed(options.speakingLatinPerMinute, preset.speakingLatinPerMinute)),
    avgSentenceLen: sentences ? Number((totalWords / sentences).toFixed(2)) : 0,
  };
}

export function assessReadability({ totalWords, paragraphs, avgSentenceLen }) {
  const result = (level, label, tip) => ({ level, label, tip: `启发式提示：${tip}` });
  if (!totalWords) return result('empty', '空文本', '输入文字后可查看句段节奏。');
  if (avgSentenceLen >= 35) return result('long', '长句偏多', '建议在转折处拆分长句，每句保留一个重点。');
  if (totalWords / Math.max(1, paragraphs) > 180) {
    return result('dense', '段落偏长', '建议在话题变化处另起一段。');
  }
  if (avgSentenceLen <= 12) return result('concise', '简短凝练', '短句为主，适合快速浏览。');
  return result('balanced', '节奏舒缓', '句段长度适中，可按语意保留停顿。');
}

const CLOSING_MARK = /[”’」』）》)\]"']/;
const SENTENCE_MARK = /[。！？!?…]/;

// Balance the remaining text rather than leaving a tiny last chunk. Within
// each kind of boundary, prefer the one closest to the ideal cut.
function chunkEnd(chars, start, max) {
  const remaining = chars.length - start;
  if (remaining <= max) return chars.length;
  const target = start + Math.ceil(remaining / Math.ceil(remaining / max));
  const stop = start + max;
  let end = target;
  let best = 0;
  let lineBreaks = 0;
  let sentence = false;
  let hasText = false;
  for (let i = start; i < stop; i++) {
    const char = chars[i];
    const next = chars[i + 1];
    const space = /\s/u.test(char);
    if (space) {
      if (char === '\n' || (char === '\r' && next !== '\n')) lineBreaks++;
    } else {
      hasText = true;
      lineBreaks = 0;
      if (!CLOSING_MARK.test(char)) {
        sentence = SENTENCE_MARK.test(char) || (char === '.' && !(DIGIT.test(chars[i - 1]) && DIGIT.test(next)));
      }
    }
    // Keep punctuation, closing quotes and trailing whitespace together.
    const continues = sentence && (CLOSING_MARK.test(next) || SENTENCE_MARK.test(next) || next === '.');
    if (!hasText || (i + 1 < stop && (/\s/u.test(next) || continues))) continue;
    // A paragraph may fit exactly, with its separator just outside the limit.
    let rank;
    if (lineBreaks >= 2) rank = 4;
    else if (sentence) rank = 3;
    else if (lineBreaks || next === '\r' || next === '\n') rank = 2;
    else if (space || /\s/u.test(next)) rank = 1;
    else continue;
    if (rank > best || (rank === best && Math.abs(i + 1 - target) < Math.abs(end - target))) {
      best = rank;
      end = i + 1;
    }
  }
  if (end > start + 1 && chars[end - 1] === '\r' && chars[end] === '\n') end--;
  return end;
}

/** One-based, lossless chunks measured in Unicode code points, including whitespace. */
export function computeChunkPlan(text, maxChars = DEFAULT_CHUNK_CHARS) {
  const source = String(text ?? '');
  if (!source.trim()) return [];
  const max = Number.isSafeInteger(maxChars) && maxChars > 0 ? maxChars : DEFAULT_CHUNK_CHARS;
  const chars = [...source];
  const plan = [];
  for (let start = 0; start < chars.length;) {
    const end = chunkEnd(chars, start, max);
    const part = chars.slice(start, end).join('');
    const summary = [...part.trim().replace(/\s+/gu, ' ')];
    const preview = summary.length > 48 ? summary.slice(0, 48).join('') + '…' : summary.join('');
    plan.push({ index: plan.length + 1, chars: end - start, preview, text: part });
    start = end;
  }
  return plan;
}

const EN_STOP = new Set(('a an and are as at be been being but by can could did do does for from had has have he her here hers him his how i if in into is it its me my no not of on or our out she so than that the their them then there these they this those to up us was we were what when where which who will with would you your').split(' '));
const ZH_STOP = /我们|你们|他们|她们|它们|自己|这个|那个|这些|那些|一个|一种|什么|因为|所以|但是|而且|以及|或者|如果|可以|没有|就是|对于|通过|进行|已经|[的了是和与及或而在把被也都又就很还着吗呢啊呀吧]/u;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;

/** Stable ties follow first appearance. No dictionary files are required. */
export function extractTopTerms(text, options = {}) {
  const source = sourceText(text, options);
  const limit = Number.isInteger(options.topN) ? Math.max(0, options.topN) : 10;
  if (!limit) return [];
  const min = Number.isInteger(options.minLength) ? Math.max(1, options.minLength) : 2;
  const filter = options.filterStopWords !== false;
  const counts = new Map();
  function add(term) {
    counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  const size = Math.max(2, min);
  for (const [run] of source.matchAll(/[\p{Unified_Ideograph}〇]{1,1024}|[\p{Script=Latin}\p{Nd}]+(?:['’-][\p{Script=Latin}\p{Nd}]+)*/gu)) {
    if (HAN.test(run)) {
      for (const part of filter ? run.split(ZH_STOP) : [run]) {
        const chars = [...part];
        if (chars.length < size) continue;
        if (chars.length <= 4) add(part);
        else if (segmenter) {
          for (const { segment } of segmenter.segment(part)) {
            if ([...segment].length >= size) add(segment);
          }
        } else {
          for (const [chunk] of part.matchAll(/.{2}(?=.{2})|.{2,3}/gu)) {
            if ([...chunk].length >= size) add(chunk);
          }
        }
      }
    } else {
      const term = run.toLowerCase();
      if (LATIN.test(term) && [...term].length >= min && !(filter && EN_STOP.has(term))) add(term);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit)
    .map(([term, count]) => ({ term, count }));
}

export function formatDuration(seconds) {
  if (seconds < 60) return `${seconds} 秒`;
  return `${Math.floor(seconds / 60)} 分${seconds % 60 ? ` ${seconds % 60} 秒` : ''}`;
}

export function formatStatsReport(stats, options = {}) {
  const readability = assessReadability(stats);
  const lines = [
    '## 文本统计报告', '',
    `- **总字数**：${stats.totalWords}（中文 ${stats.cjkChars} 字，英文与数字 ${stats.latinWords} 词）`,
    `- **字符数**：含空格 ${stats.charsWithSpaces}，不含空格 ${stats.charsNoSpaces}`,
    `- **结构**：${stats.paragraphs} 段 · ${stats.sentences} 句 · ${stats.lines} 行（非空 ${stats.nonEmptyLines} 行）`,
    `- **平均句长**：${stats.avgSentenceLen} 字/句`,
    `- **可读性**：${readability.label}（${readability.tip}）`,
    `- **预计阅读**：${formatDuration(stats.readingTimeSec)} · **预计朗读**：${formatDuration(stats.speakingTimeSec)}`,
    `- **Token 粗估**：约 ${stats.estimatedTokens}（启发式估算，非模型实际用量）`,
  ];
  if (Object.hasOwn(SPEED_PRESETS, options.speedPreset)) {
    lines.push(`- **阅读速度**：${SPEED_PRESETS[options.speedPreset].label}`);
  }
  if (options.goal > 0) lines.push(`- **字数目标**：${stats.totalWords} / ${options.goal} 字`);
  if (options.stripMarkdown) lines.push('- **统计范围**：Markdown 净化正文');
  if (options.topTerms?.length) {
    const terms = options.topTerms.map(({ term, count }) => `${term} × ${count}`);
    lines.push(`- **高频词**：${terms.join('、')}`);
  }
  return lines.join('\n');
}
