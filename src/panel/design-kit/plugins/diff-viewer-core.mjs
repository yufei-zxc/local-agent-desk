export const MAX_LINES = 2000;
export const MAX_DRAFT_CHARS = 200_000;
export const DEFAULT_LEFT_LABEL = 'a/left.txt';
export const DEFAULT_RIGHT_LABEL = 'b/right.txt';

// Stop scanning at the limit, even if the input contains millions of newlines.
function readLines(text, limit) {
  const lines = [];
  const breaks = /\r\n?|\n/g;
  let offset = 0;
  while (offset < text.length && lines.length < limit) {
    const match = breaks.exec(text);
    if (!match) {
      lines.push(text.slice(offset));
      return { lines, truncated: false, noNewline: true };
    }
    lines.push(text.slice(offset, match.index));
    offset = breaks.lastIndex;
  }
  return { lines, truncated: offset < text.length, noNewline: false };
}

// Visit a shortest edit script. -1 denotes the missing side of an edit.
function walkLcs(a, b, visit) {
  let first = 0;
  let endA = a.length;
  let endB = b.length;
  while (first < endA && first < endB && a[first] === b[first]) {
    visit(first, first);
    first++;
  }
  while (endA > first && endB > first && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const height = endA - first;
  const width = endB - first;
  const stride = width + 1;
  const lengths = new Uint16Array((height + 1) * stride);
  for (let i = height - 1; i >= 0; i--) {
    for (let j = width - 1; j >= 0; j--) {
      const k = i * stride + j;
      lengths[k] = a[first + i] === b[first + j]
        ? 1 + lengths[k + stride + 1]
        : Math.max(lengths[k + stride], lengths[k + 1]);
    }
  }

  let i = 0;
  let j = 0;
  while (i < height || j < width) {
    const k = i * stride + j;
    if (i < height && j < width && a[first + i] === b[first + j]) {
      visit(first + i++, first + j++);
    } else if (j === width || (i < height && lengths[k + stride] >= lengths[k + 1])) {
      // Prefer deletions on ties, so a replacement reads as -old then +new.
      visit(first + i++, -1);
    } else {
      visit(-1, first + j++);
    }
  }
  while (endA < a.length) visit(endA++, endB++);
}

export function computeLineDiff(leftText = '', rightText = '', options = {}) {
  const limit = Number.isFinite(options.maxLines)
    ? Math.min(MAX_LINES, Math.max(0, Math.floor(options.maxLines))) : MAX_LINES;
  const left = readLines(leftText, limit);
  const right = readLines(rightText, limit);
  const lines = [];
  const stats = { added: 0, removed: 0, unchanged: 0 };

  function key(text) {
    if (options.ignoreWhitespace) text = text.replace(/\s+/gu, '');
    return options.ignoreCase ? text.toLowerCase() : text;
  }

  function emit(i, j) {
    const type = i < 0 ? 'add' : j < 0 ? 'remove' : 'equal';
    const line = {
      type,
      leftLine: i < 0 ? null : i + 1,
      rightLine: j < 0 ? null : j + 1,
      leftText: left.lines[i] ?? '',
      rightText: right.lines[j] ?? '',
    };
    if (left.noNewline && i === left.lines.length - 1) line.leftNoNewline = true;
    if (right.noNewline && j === right.lines.length - 1) line.rightNoNewline = true;
    lines.push(line);
    if (type === 'add') stats.added++;
    else if (type === 'remove') stats.removed++;
    else stats.unchanged++;
  }

  walkLcs(left.lines.map(key), right.lines.map(key), (i, j) => {
    // A change to just the final line terminator is a real edit.
    if (i >= 0 && j >= 0 && i === left.lines.length - 1 && j === right.lines.length - 1
        && !left.truncated && !right.truncated && left.noNewline !== right.noNewline) {
      emit(i, -1);
      emit(-1, j);
    } else {
      emit(i, j);
    }
  });
  return { lines, stats, truncated: left.truncated || right.truncated };
}

export function computeSimilarity({ stats: { added, removed, unchanged } }) {
  // An aligned line contributes once to each input's line count.
  const matched = 2 * unchanged;
  const total = matched + added + removed;
  return total === 0 ? 100 : Math.round(1000 * matched / total) / 10;
}

export function extractHunkIndices({ lines }) {
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].type !== 'equal' && (i === 0 || lines[i - 1].type === 'equal')) {
      starts.push(i);
    }
  }
  return starts;
}

function appendPart(parts, type, text) {
  if (!text) return;
  const previous = parts.at(-1);
  if (previous?.type === type) previous.text += text;
  else parts.push({ type, text });
}

export function computeInlineDiff(oldLine, newLine) {
  const left = [];
  const right = [];
  if (oldLine === newLine) {
    appendPart(left, 'equal', oldLine);
    appendPart(right, 'equal', newLine);
    return { left, right };
  }

  // Keep identifiers intact, but compare CJK text and punctuation by code point.
  const tokenize = text => text.match(/[a-zA-Z0-9_]+|\s+|./gu) ?? [];
  let a = oldLine.length <= 4096 ? tokenize(oldLine) : [oldLine];
  let b = newLine.length <= 4096 ? tokenize(newLine) : [newLine];
  if (a.length === 1 && b.length === 1 && Math.max(oldLine.length, newLine.length) <= 256) {
    a = Array.from(oldLine);
    b = Array.from(newLine);
  }
  if (a.length > 256 || b.length > 256 || oldLine.length > 4096 || newLine.length > 4096) {
    appendPart(left, 'remove', oldLine);
    appendPart(right, 'add', newLine);
  } else {
    walkLcs(a, b, (i, j) => {
      if (i >= 0) appendPart(left, j < 0 ? 'remove' : 'equal', a[i]);
      if (j >= 0) appendPart(right, i < 0 ? 'add' : 'equal', b[j]);
    });
  }
  return { left, right };
}

function patchLines(lines) {
  // Appending to an unterminated line also changes its terminator. Keep the
  // line visually aligned in the viewer, but express both edits in the patch.
  return lines.flatMap(line => {
    if (line.type !== 'equal' || line.leftNoNewline === line.rightNoNewline) return [line];
    return [
      { type: 'remove', leftText: line.leftText, leftNoNewline: line.leftNoNewline },
      { type: 'add', rightText: line.rightText, rightNoNewline: line.rightNoNewline },
    ];
  });
}

export function formatUnifiedDiff(diffResult, {
  leftLabel = DEFAULT_LEFT_LABEL, rightLabel = DEFAULT_RIGHT_LABEL, context = 3,
} = {}) {
  const label = value => String(value).replace(/[\r\n\t\0]/g, ' ');
  const output = [`--- ${label(leftLabel)}`, `+++ ${label(rightLabel)}`];
  const lines = patchLines(diffResult.lines);
  const radius = Number.isFinite(context) ? Math.max(0, Math.floor(context)) : 3;
  const hunks = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].type === 'equal') continue;
    const start = Math.max(0, i - radius);
    const end = Math.min(lines.length, i + radius + 1);
    const previous = hunks.at(-1);
    if (previous && start <= previous.end) previous.end = end;
    else hunks.push({ start, end });
  }

  let cursor = 0;
  let oldCount = 0;
  let newCount = 0;
  for (const { start, end } of hunks) {
    // All skipped lines are context and advance both file positions equally.
    oldCount += start - cursor;
    newCount += start - cursor;
    const oldBefore = oldCount;
    const newBefore = newCount;
    const body = [];
    for (cursor = start; cursor < end; cursor++) {
      const line = lines[cursor];
      if (line.type !== 'add') oldCount++;
      if (line.type !== 'remove') newCount++;
      if (line.type === 'add') body.push('+' + line.rightText);
      else body.push((line.type === 'remove' ? '-' : ' ') + line.leftText);
      if (line.leftNoNewline || line.rightNoNewline) body.push('\\ No newline at end of file');
    }
    const range = (before, after) => `${before + (after > before ? 1 : 0)},${after - before}`;
    output.push(`@@ -${range(oldBefore, oldCount)} +${range(newBefore, newCount)} @@`, ...body);
  }
  return output.join('\n') + '\n';
}

function draftText(value) {
  if (typeof value !== 'string') return '';
  if (value.length <= MAX_DRAFT_CHARS) return value;
  // Do not cut a surrogate pair in half.
  return value.slice(0, MAX_DRAFT_CHARS).replace(/[\uD800-\uDBFF]$/, '');
}

function cleanDraft(value) {
  return {
    leftText: draftText(value?.leftText),
    rightText: draftText(value?.rightText),
    view: value?.view === 'split' ? 'split' : 'unified',
    ignoreWhitespace: value?.ignoreWhitespace === true,
    ignoreCase: value?.ignoreCase === true,
    onlyChanges: value?.onlyChanges === true,
  };
}

export function serializeDraft(draft) {
  return JSON.stringify(cleanDraft(draft));
}

export function deserializeDraft(raw) {
  // A UTF-16 code unit may use six characters in escaped JSON.
  if (typeof raw !== 'string' || raw.length > MAX_DRAFT_CHARS * 12 + 1024) return cleanDraft();
  try {
    return cleanDraft(JSON.parse(raw));
  } catch {
    return cleanDraft();
  }
}
