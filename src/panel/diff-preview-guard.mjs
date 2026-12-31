import { Buffer } from 'node:buffer';

const GIT_HEADER = 'diff --git ';
const UNSAFE = /[\x00-\x08\x0a-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;
const HOME = /([\\/]{1,2}(?:home|users|documents and settings)[\\/]{1,2})(?:[^\\/"'`<>:;|,=?&()[\]{}\t]+(?=[\\/"'`])|[^\\/\s"'`<>:;|,=?&()[\]{}]+)/gi;
const SENSITIVE = /(?:password|passwd|pwd|token|secret|auth|authorization|credentials?|(?:api|private|access|secret|signing)[_-]?key|access[_-]?key[_-]?id)$/i;

export function classifyDiffLine(line) {
  if (line.startsWith(GIT_HEADER)) return 'file-header';
  if (line.startsWith('@@')) return 'hunk';
  if ((line.startsWith('+++') || line.startsWith('---')) &&
      (line.length === 3 || line[3] === ' ' || line[3] === '\t')) return 'file-header';
  if (line[0] === '+') return 'add';
  if (line[0] === '-') return 'del';
  return 'context';
}

function maskAssignments(line) {
  if (!line.includes('=') && !line.includes(':')) return line;
  // Start only at the beginning of a key, never retry every suffix of a long word.
  const keys = /(?<![\w$-])([\w$-]+)["'`]?[ \t]*[:=][ \t]*/g;
  const scheme = /(?:Bearer|Basic)[ \t]+/iy;
  const pieces = [];
  let copied = 0;
  let match;
  while ((match = keys.exec(line)) !== null) {
    if (!SENSITIVE.test(match[1])) continue;
    scheme.lastIndex = keys.lastIndex;
    const start = scheme.test(line) ? scheme.lastIndex : keys.lastIndex;
    const quote = line[start];
    const quoted = quote === '"' || quote === "'" || quote === '`';
    const value = quoted ? start + 1 : start;
    let end = value;
    while (end < line.length) {
      if (quoted) {
        if (line[end] === quote) break;
        if (line[end] === '\\' && end + 1 < line.length) end++;
      } else if (/[\s,;"'`&)\]}]/.test(line[end])) break;
      end++;
    }
    if (end > value) {
      pieces.push(line.slice(copied, value), '[REDACTED]');
      copied = end;
    }
    keys.lastIndex = end;
  }
  if (!copied) return line;
  pieces.push(line.slice(copied));
  return pieces.join('');
}

export function redactDiffPreviewLine(line) {
  const clean = line.replace(UNSAFE, '');
  return maskAssignments(clean).replace(HOME, '$1[USER]');
}

// Git quotes non-ASCII bytes as octal UTF-8. Decode before checking for unsafe paths.
function unquote(name) {
  if (!name.startsWith('"')) return name;
  if (name.length < 2 || !name.endsWith('"')) return '';
  return name.slice(1, -1).replace(/(?:\\[0-3][0-7]{2})+|\\["\\]|["\\]/g, escape => {
    if (escape.length === 1) return '\0'; // Unescaped quote or unsupported escape.
    if (escape.length === 2) return escape[1];
    const bytes = Buffer.alloc(escape.length / 4);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Number.parseInt(escape.slice(i * 4 + 1, i * 4 + 4), 8);
    }
    return bytes.toString('utf8');
  });
}

function safePath(raw, prefix) {
  let name = unquote(raw).replaceAll('\\', '/');
  if (name === '/dev/null') return name;
  if (name.startsWith(prefix)) name = name.slice(2);
  if (name.startsWith('./')) name = name.slice(2);
  if (!name || name.startsWith('/') || name.endsWith('/') || name.includes('//') ||
      /[:\t\ufffd]/.test(name) || name.search(UNSAFE) !== -1 || /(?:^|\/)[. ]+(?:\/|$)/.test(name)) {
    return null;
  }
  return name;
}

function pairedPath(before, after) {
  if (!before || !after) return null;
  if (after !== '/dev/null') return after;
  return before === '/dev/null' ? null : before;
}

function headerPath(line, prefix) {
  if (line[3] !== ' ' && line[3] !== '\t') return null;
  const tab = line.indexOf('\t', 4);
  if (tab === -1) return safePath(line.slice(4), prefix);
  // A tab separates the optional GNU diff timestamp, not part of the name.
  if (tab + 1 < line.length && !/^\d{4}-\d\d-\d\d(?:[ T]|$)/.test(line.slice(tab + 1))) return null;
  return safePath(line.slice(4, tab), prefix);
}

function gitPath(line) {
  const names = line.slice(GIT_HEADER.length);
  let split;
  if (names.startsWith('"')) {
    const first = /^"(?:[^"\\]|\\.)*" /.exec(names);
    if (!first) return null;
    split = first[0].length - 1;
  } else {
    // Git may leave spaces inside unquoted names.
    split = names.indexOf(' b/');
    if (split < 0) split = names.indexOf(' "b/');
    if (split < 0) split = names.indexOf(' ');
  }
  if (split < 0) return null;
  return pairedPath(safePath(names.slice(0, split), 'a/'), safePath(names.slice(split + 1), 'b/'));
}

function boundedText(text, maxBytes) {
  // Each UTF-16 code unit costs at least one UTF-8 byte. Never encode the unbounded tail.
  const bytes = Buffer.from(text.slice(0, maxBytes), 'utf8');
  const truncated = text.length > maxBytes || bytes.length > maxBytes;
  const end = truncated ? bytes.lastIndexOf(10, maxBytes - 1) + 1 : bytes.length;
  return { text: bytes.toString('utf8', 0, end), truncated };
}

function* linesOf(text) {
  let start = 0;
  while (start < text.length) {
    const lf = text.indexOf('\n', start);
    if (lf < 0) {
      yield text.slice(start);
      return;
    }
    yield text.slice(start, text[lf - 1] === '\r' ? lf - 1 : lf);
    start = lf + 1;
  }
}

export function parseUnifiedDiff(diffText, {
  maxFiles = 50, maxLinesPerFile = 500, maxBytes = 204800,
} = {}) {
  if (typeof diffText !== 'string') throw new TypeError('diffText 必须是字符串');
  for (const [name, limit] of Object.entries({ maxFiles, maxLinesPerFile, maxBytes })) {
    if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError(`${name} 必须是非负安全整数`);
  }

  const input = boundedText(diffText, maxBytes);
  const files = [];
  let truncated = input.truncated;
  let file = null;
  let pendingGit; // undefined: plain diff; null: invalid Git header; string: candidate path.
  let before = null;
  let oldLeft = 0;
  let newLeft = 0;
  let binary = false;

  function open(path) {
    pendingGit = undefined;
    before = null;
    file = null;
    oldLeft = newLeft = 0;
    binary = false;
    if (!path) return true;
    if (files.length >= maxFiles) {
      truncated = true;
      return false;
    }
    file = { path, added: 0, removed: 0, hunks: 0, lines: [], truncated: false };
    files.push(file);
    return true;
  }

  for (const line of linesOf(input.text)) {
    if (line.startsWith(GIT_HEADER)) {
      // Delay opening until the --- / +++ pair has also passed validation.
      if (pendingGit !== undefined && !open(pendingGit)) break;
      pendingGit = gitPath(line);
      file = before = null;
      oldLeft = newLeft = 0;
      continue;
    }

    let kind = classifyDiffLine(line);
    if (kind === 'file-header') {
      // Inside a counted hunk, source text may itself begin with "-- " or "++ ".
      if (line[0] === '-' && oldLeft > 0) kind = 'del';
      else if (line[0] === '+' && newLeft > 0) kind = 'add';
      else {
        if (line[0] === '-') {
          before = pendingGit === null ? null : headerPath(line, 'a/');
          pendingGit = undefined;
          file = null;
          oldLeft = newLeft = 0;
        } else if (!open(pairedPath(before, headerPath(line, 'b/')))) break;
        continue;
      }
    }

    const binaryHint = line === 'GIT binary patch' ||
      (line.startsWith('Binary files ') && line.endsWith(' differ'));
    if (pendingGit !== undefined) {
      if (kind === 'context' && !binaryHint) continue;
      if (!open(pendingGit)) break;
    }
    if (!file || binary) continue;

    if (binaryHint) {
      binary = true;
    } else if (kind === 'hunk') {
      const range = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      oldLeft = range ? Number(range[1] ?? 1) : 0;
      newLeft = range ? Number(range[2] ?? 1) : 0;
    } else if (kind === 'add') {
      if (newLeft > 0) newLeft--;
    } else if (kind === 'del') {
      if (oldLeft > 0) oldLeft--;
    } else if (line.startsWith(' ')) {
      if (oldLeft > 0) oldLeft--;
      if (newLeft > 0) newLeft--;
    } else if (line !== '\\ No newline at end of file') continue;

    if (file.lines.length === maxLinesPerFile) {
      truncated = file.truncated = true;
      continue;
    }
    file.lines.push(redactDiffPreviewLine(line));
    if (kind === 'hunk') file.hunks++;
    if (kind === 'add') file.added++;
    if (kind === 'del') file.removed++;
  }
  if (pendingGit !== undefined) open(pendingGit);
  if (input.truncated && file) file.truncated = true;

  let totalAdded = 0;
  let totalRemoved = 0;
  for (const item of files) {
    totalAdded += item.added;
    totalRemoved += item.removed;
    Object.freeze(item.lines);
    Object.freeze(item);
  }
  return Object.freeze({ files: Object.freeze(files), totalFiles: files.length, totalAdded, totalRemoved, truncated });
}

export function summarizeDiffStats(parsed) {
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const summary = `${count(parsed.totalFiles)} 个文件，新增 ${count(parsed.totalAdded)} 行，删除 ${count(parsed.totalRemoved)} 行`;
  return parsed.truncated === true ? `${summary}（预览已截断）` : summary;
}
