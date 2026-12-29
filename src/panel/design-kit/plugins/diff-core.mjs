export const SNAPSHOT_LIMIT = 20;
export const STORAGE_KEY = 'prompt-diff:v1';
const LINE_LIMIT = 1_000;
const CELL_LIMIT = 400_000;

function splitLines(text) {
  return text === '' ? [] : text.split(/\r\n?|\n/);
}

// A single LCS row, measured from either end of the two half-open ranges.
function scores(a, start, end, b, lo, hi, reverse) {
  const row = new Uint32Array(hi - lo + 1);
  for (let i = 0; i < end - start; i++) {
    const line = a[reverse ? end - 1 - i : start + i];
    let diagonal = 0;
    for (let j = 1; j < row.length; j++) {
      const above = row[j];
      row[j] = line === b[reverse ? hi - j : lo + j - 1]
        ? diagonal + 1 : Math.max(above, row[j - 1]);
      diagonal = above;
    }
  }
  return row;
}

// Hirschberg split: discard the score rows before descending into either half.
function findCut(a, start, mid, end, b, lo, hi) {
  const forward = scores(a, start, mid, b, lo, hi, false);
  const backward = scores(a, mid, end, b, lo, hi, true);
  let best = 0;
  let cut = -1;
  for (let j = lo; j <= hi; j++) {
    const length = forward[j - lo] + backward[hi - j];
    if (length > best) {
      best = length;
      cut = j;
    }
  }
  return cut;
}

export function diffLines(left, right) {
  const a = splitLines(left);
  const b = splitLines(right);
  const degraded = Math.max(a.length, b.length) >= LINE_LIMIT || a.length * b.length > CELL_LIMIT;
  const lines = [];
  let i = 0;
  let j = 0;
  let same = 0;

  // Between consecutive matches, emit the old block before the new block.
  function gap(x, y) {
    while (i < x) lines.push({ type: 'remove', text: a[i++] });
    while (j < y) lines.push({ type: 'add', text: b[j++] });
  }

  function match(x, y) {
    gap(x, y);
    lines.push({ type: 'same', text: a[x] });
    i++;
    j++;
    same++;
  }

  function visit(start, end, lo, hi) {
    while (start < end && lo < hi && a[start] === b[lo]) match(start++, lo++);
    const limit = end;
    while (start < end && lo < hi && a[end - 1] === b[hi - 1]) {
      end--;
      hi--;
    }
    // For large inputs the two edge scans are the entire comparison. gap()
    // still emits the full middle, without allocating even one LCS score row.
    if (!degraded && start < end && lo < hi) {
      if (end - start === 1) {
        for (let k = lo; k < hi; k++) {
          if (a[start] === b[k]) {
            match(start, k);
            break;
          }
        }
      } else {
        const mid = start + Math.floor((end - start) / 2);
        const cut = findCut(a, start, mid, end, b, lo, hi);
        if (cut !== -1) {
          visit(start, mid, lo, cut);
          visit(mid, end, cut, hi);
        }
      }
    }
    while (end < limit) match(end++, hi++);
  }

  visit(0, a.length, 0, b.length);
  gap(a.length, b.length);
  const result = { lines, added: b.length - same, removed: a.length - same };
  if (degraded) {
    result.degraded = true;
    result.message = '文本较长，已启用快速对比。相同首尾行保留，中间部分按整块增删统计。';
  }
  return result;
}

// Stream [left, right] rows. In unified mode the third slot identifies the
// replacement partner without reordering the remove-then-add sequence.
export function* diffRows(lines, split) {
  let i = 0;
  while (i < lines.length) {
    if (lines[i].type === 'same') {
      yield [lines[i], lines[i]];
      i++;
      continue;
    }
    const start = i;
    while (lines[i]?.type === 'remove') i++;
    const middle = i;
    while (lines[i]?.type === 'add') i++;
    if (i === start) throw new TypeError('未知的差异行类型');
    const removed = middle - start;
    const added = i - middle;
    if (split) {
      for (let n = 0; n < Math.max(removed, added); n++) {
        yield [n < removed ? lines[start + n] : null, n < added ? lines[middle + n] : null];
      }
    } else {
      for (let n = 0; n < removed; n++) {
        yield [lines[start + n], null, n < added ? lines[middle + n] : null];
      }
      for (let n = 0; n < added; n++) {
        yield [null, lines[middle + n], n < removed ? lines[start + n] : null];
      }
    }
  }
}

export function pairLines(lines) {
  return Array.from(diffRows(lines, true));
}

const graphemes = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

// Move only the cut points, rather than materializing every character in a line.
function boundary(text, index, forward = false) {
  if (index === 0 || index === text.length) return index;
  if (graphemes) {
    const part = graphemes.segment(text).containing(index);
    return forward && part.index < index ? part.index + part.segment.length : part.index;
  }
  const insidePair = /[\uD800-\uDBFF]/.test(text[index - 1]) && /[\uDC00-\uDFFF]/.test(text[index]);
  return insidePair ? index + (forward ? 1 : -1) : index;
}

export function diffInline(left, right) {
  const limit = Math.min(left.length, right.length);
  let start = 0;
  while (start < limit && left[start] === right[start]) start++;
  start = Math.min(boundary(left, start), boundary(right, start));
  let tail = 0;
  while (tail < limit - start && left[left.length - tail - 1] === right[right.length - tail - 1]) tail++;
  const suffixLength = text => text.length - boundary(text, text.length - tail, true);
  const a = suffixLength(left);
  const b = suffixLength(right);
  tail = Math.min(a, b);
  // Regional indicators can pair differently on the two sides of a flag edit.
  if (a !== b && tail !== suffixLength(a > b ? left : right)) tail = 0;
  return {
    prefix: left.slice(0, start),
    removed: left.slice(start, left.length - tail),
    added: right.slice(start, right.length - tail),
    suffix: left.slice(left.length - tail),
  };
}

export function extractVariables(text) {
  const pattern = /(?<!\{)(\{\{?)[ \t]*([\p{L}_][\p{L}\p{N}\p{M}_.-]*)[ \t]*(\}\}?)(?!\})|<([A-Z_][A-Z0-9_.-]*)>/gu;
  const names = new Set();
  for (const [, open, name, close, tag] of text.matchAll(pattern)) {
    if (tag) names.add(tag);
    else if (open.length === close.length) names.add(name);
  }
  return [...names];
}

export function compareVariables(left, right) {
  const before = new Set(extractVariables(left));
  const after = new Set(extractVariables(right));
  return {
    added: [...after].filter(name => !before.has(name)),
    missing: [...before].filter(name => !after.has(name)),
    shared: [...after].filter(name => before.has(name)),
  };
}

export function buildMarkdownReport(left, right) {
  const diff = diffLines(left, right);
  const vars = compareVariables(left, right);
  const list = names => names.map(name => `\`${name}\``).join('、') || '无';
  const report = [
    '# 提示词差异报告', '',
    `- 行变化：+${diff.added} / -${diff.removed}`,
    `- 新增变量：${list(vars.added)}`,
    `- 缺失变量：${list(vars.missing)}`,
  ];
  if (diff.degraded) report.push('', `> ${diff.message}`);
  report.push('', '## 变化片段', '');
  const snippets = [];
  const remaining = { remove: 10, add: 10 };
  for (const { type, text } of diff.lines) {
    if (type === 'same' || !remaining[type]) continue;
    remaining[type]--;
    const preview = text.length > 160 ? `${text.slice(0, boundary(text, 160))}…` : text;
    snippets.push(`${type === 'add' ? '+' : '-'} ${preview}`);
    if (!remaining.remove && !remaining.add) break;
  }
  if (snippets.length) {
    // Keep pasted Markdown (including nested fences) inside a single code block.
    const runs = snippets.join('\n').match(/`+/g) ?? [];
    const fence = '`'.repeat(Math.max(3, ...runs.map(run => run.length + 1)));
    report.push(`${fence}diff`, ...snippets, fence);
    const omitted = diff.added + diff.removed - snippets.length;
    if (omitted) report.push('', `另有 ${omitted} 行变化未展示。`);
  } else {
    report.push('无行变化。');
  }
  return report.join('\n');
}

export function filterSnapshots(entries, query) {
  const key = query.trim().toLowerCase();
  if (!key) return entries;
  return entries.filter(item => item.note.toLowerCase().includes(key) || item.text.toLowerCase().includes(key));
}

export function createState() {
  return { left: '', right: '', mode: 'unified', snapshots: [] };
}

function newestFirst(entries) {
  return entries.sort((a, b) => b.createdAt - a.createdAt).slice(0, SNAPSHOT_LIMIT);
}

function validTime(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
}

export function saveSnapshot(state, note = '', createdAt = Date.now()) {
  if (!state.right.trim() || !validTime(createdAt)) return state;
  let id = String(createdAt);
  let serial = 0;
  while (state.snapshots.some(item => item.id === id)) id = `${createdAt}-${++serial}`;
  const entry = { id, createdAt, text: state.right, note: note.trim() };
  return { ...state, snapshots: newestFirst([entry, ...state.snapshots]) };
}

export function deleteSnapshot(state, id) {
  return { ...state, snapshots: state.snapshots.filter(item => item.id !== id) };
}

export function loadSnapshot(state, id, side) {
  if (side !== 'left' && side !== 'right') return state;
  const entry = state.snapshots.find(item => item.id === id);
  return entry ? { ...state, [side]: entry.text } : state;
}

export function rollbackSnapshot(state, id, now = Date.now()) {
  const entry = state.snapshots.find(item => item.id === id);
  if (!entry || entry.text === state.right) return state;
  // Resolve the target before backing up: the backup may evict the oldest entry.
  return { ...saveSnapshot(state, '回滚前自动保存', now), right: entry.text };
}

// Only copy known primitive fields across the storage boundary.
export function deserializeState(value) {
  try {
    const raw = typeof value === 'string' ? JSON.parse(value) : value;
    const state = createState();
    if (typeof raw?.left === 'string') state.left = raw.left;
    if (typeof raw?.right === 'string') state.right = raw.right;
    if (raw?.mode === 'split') state.mode = 'split';
    if (Array.isArray(raw?.snapshots)) {
      const entries = [];
      const seen = new Set();
      for (const item of raw.snapshots) {
        if (typeof item?.id !== 'string' || !item.id || seen.has(item.id) ||
            typeof item.text !== 'string' || !item.text.trim() || !validTime(item.createdAt)) continue;
        seen.add(item.id);
        entries.push({
          id: item.id, text: item.text, createdAt: item.createdAt,
          note: typeof item.note === 'string' ? item.note : '',
        });
      }
      state.snapshots = newestFirst(entries);
    }
    return state;
  } catch {
    return createState();
  }
}

export function serializeState(state) {
  return JSON.stringify(deserializeState(state));
}

export async function copyFinal(text, writeText) {
  if (typeof text !== 'string' || !text.trim() || typeof writeText !== 'function') return false;
  try {
    return (await writeText(text)) !== false;
  } catch {
    return false;
  }
}
