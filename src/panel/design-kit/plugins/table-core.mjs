// The first row is the header. All tables are rectangular and non-empty.
export const MAX_ROWS = 500;
export const MAX_COLS = 32;
const ALIGNMENTS = ['left', 'center', 'right'];

function dimension(value, limit) {
  return Math.min(limit, Math.max(1, Math.trunc(value) || 1));
}

function alignment(value) {
  return ALIGNMENTS.includes(value) ? value : 'left';
}

function cellText(value) {
  return ['string', 'number', 'boolean'].includes(typeof value) ? String(value) : '';
}

export function createTable(rows = 3, cols = 3) {
  const width = dimension(cols, MAX_COLS);
  return {
    rows: Array.from({ length: dimension(rows, MAX_ROWS) }, () => Array(width).fill('')),
    alignments: Array(width).fill('left'),
  };
}

function normalize(rows, alignments = []) {
  const width = dimension(Math.max(...rows.map(row => row.length)), MAX_COLS);
  return {
    rows: rows.map(row => Array.from({ length: width }, (_, i) => cellText(row[i]))),
    alignments: Array.from({ length: width }, (_, i) => alignment(alignments[i])),
  };
}

function inRange(index, length) {
  return Number.isInteger(index) && index >= 0 && index < length;
}

function spliceCopy(array, index, count, ...items) {
  const copy = array.slice();
  copy.splice(index, count, ...items);
  return copy;
}

export function addRow(table, index = table.rows.length) {
  const { rows, alignments } = table;
  if (rows.length >= MAX_ROWS || !inRange(index, rows.length + 1)) return table;
  return { rows: spliceCopy(rows, index, 0, Array(alignments.length).fill('')), alignments };
}

export function removeRow(table, index = table.rows.length - 1) {
  const { rows, alignments } = table;
  if (rows.length === 1 || !inRange(index, rows.length)) return table;
  return { rows: spliceCopy(rows, index, 1), alignments };
}

export function addColumn(table, index = table.alignments.length) {
  const { rows, alignments } = table;
  if (alignments.length >= MAX_COLS || !inRange(index, alignments.length + 1)) return table;
  return {
    rows: rows.map(row => spliceCopy(row, index, 0, '')),
    alignments: spliceCopy(alignments, index, 0, 'left'),
  };
}

export function removeColumn(table, index = table.alignments.length - 1) {
  const { rows, alignments } = table;
  if (alignments.length === 1 || !inRange(index, alignments.length)) return table;
  return {
    rows: rows.map(row => spliceCopy(row, index, 1)),
    alignments: spliceCopy(alignments, index, 1),
  };
}

export function setCell(table, rowIndex, colIndex, value) {
  const { rows, alignments } = table;
  if (!inRange(rowIndex, rows.length) || !inRange(colIndex, alignments.length)) return table;
  const text = cellText(value);
  if (rows[rowIndex][colIndex] === text) return table;
  const row = spliceCopy(rows[rowIndex], colIndex, 1, text);
  return { rows: spliceCopy(rows, rowIndex, 1, row), alignments };
}

export function setAlignment(table, colIndex, align) {
  const { rows, alignments } = table;
  if (!inRange(colIndex, alignments.length) || !ALIGNMENTS.includes(align) || alignments[colIndex] === align) return table;
  return { rows, alignments: spliceCopy(alignments, colIndex, 1, align) };
}

export function sortByColumn(table, colIndex, order = 'asc') {
  const { rows, alignments } = table;
  if (!inRange(colIndex, alignments.length) || rows.length < 3 || !['asc', 'desc'].includes(order)) return table;

  const body = rows.slice(1).map(row => ({ row, key: row[colIndex].trim() }));
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const numeric = body.every(({ key }) => !key || (decimal.test(key) && Number.isFinite(Number(key))));
  const direction = order === 'asc' ? 1 : -1;
  body.sort(({ key: a }, { key: b }) => {
    // Keep blanks last in either direction and let stable sort preserve ties.
    if (!a || !b) return Number(!a) - Number(!b);
    const diff = numeric ? Number(a) - Number(b) : a.localeCompare(b, 'zh-CN', { numeric: true });
    return direction * diff;
  });
  return { rows: [rows[0], ...body.map(item => item.row)], alignments };
}

export function transposeTable(table) {
  const result = createTable(table.alignments.length, table.rows.length);
  for (const [r, row] of result.rows.entries()) {
    for (let c = 0; c < row.length; c++) row[c] = table.rows[c][r];
  }
  return result;
}

function checkDelimiter(delimiter) {
  if (delimiter !== ',' && delimiter !== '\t') throw new TypeError('分隔符必须是逗号或制表符');
}

function checkSize(rows, cols) {
  if (rows > MAX_ROWS || cols > MAX_COLS) {
    throw new RangeError(`表格最多支持 ${MAX_ROWS} 行、${MAX_COLS} 列`);
  }
}

export function parseDelimited(text, delimiter = ',') {
  checkDelimiter(delimiter);
  const source = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let fieldStart = true;

  function finishField() {
    checkSize(rows.length + 1, row.length + 1);
    row.push(field);
    field = '';
    fieldStart = true;
  }

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (source[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && fieldStart) {
      quoted = true;
      fieldStart = false;
    } else if (ch === delimiter) {
      finishField();
    } else if (ch === '\r' || ch === '\n') {
      finishField();
      rows.push(row);
      row = [];
      if (ch === '\r' && source[i + 1] === '\n') i++;
    } else {
      field += ch;
      fieldStart = false;
    }
  }
  if (quoted) throw new SyntaxError('引号未闭合，请检查粘贴内容');
  // A final record separator does not start an extra blank record.
  if (!fieldStart || row.length || !rows.length) {
    finishField();
    rows.push(row);
  }
  return normalize(rows);
}

export function renderDelimited(table, delimiter = ',') {
  checkDelimiter(delimiter);
  return table.rows.map(row => row.map(value => {
    if (value.includes(delimiter) || /["\r\n]/.test(value) || (row.length === 1 && !value)) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }).join(delimiter)).join('\n');
}

function markdownCells(line) {
  const text = line.trim();
  const cells = [];
  let start = text.startsWith('|') ? 1 : 0;
  // Skip escaped pairs, so an even number of backslashes leaves a real separator.
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '|') {
      cells.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (start < text.length) cells.push(text.slice(start).trim());
  return cells;
}

function decodeMarkdown(value) {
  return value.replace(/\\([\\|])|\\?(<br\s*\/?>)/gi, (token, escaped, br) =>
    escaped ?? (token.startsWith('\\') ? br : '\n'));
}

export function parseMarkdownTable(md) {
  const lines = md.trim().split(/\r\n?|\n/);
  if (lines.length < 2 || !lines[0].includes('|')) return null;
  const header = markdownCells(lines[0]);
  const markers = markdownCells(lines[1]);
  if (!header.length || markers.length !== header.length || !markers.every(s => /^:?-{3,}:?$/.test(s))) {
    return null;
  }
  const alignments = markers.map(s => s.endsWith(':') ? (s.startsWith(':') ? 'center' : 'right') : 'left');
  checkSize(lines.length - 1, header.length);
  const rows = [header.map(decodeMarkdown)];
  for (const line of lines.slice(2)) {
    const cells = markdownCells(line);
    checkSize(rows.length + 1, cells.length);
    rows.push(cells.map(decodeMarkdown));
  }
  return normalize(rows, alignments);
}

// Inspect only unquoted separators in the first record. A TSV field can contain commas.
export function parsePastedTable(text) {
  const markdown = parseMarkdownTable(text);
  if (markdown) return { format: 'Markdown', table: markdown };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && quoted && text[i + 1] === '"') i++;
    else if (ch === '"' && (quoted || i === 0 || /[,\uFEFF]/.test(text[i - 1]))) quoted = !quoted;
    else if (!quoted && ch === '\t') return { format: 'TSV', table: parseDelimited(text, '\t') };
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
  }
  return { format: 'CSV', table: parseDelimited(text) };
}

function encodeMarkdown(value) {
  return value.replace(/\\|\||<br\s*\/?>/gi, '\\$&').replace(/\r\n?|\n/g, '<br>');
}

// Approximate terminal columns: combining marks are zero-width, CJK and emoji are wide.
function displayWidth(value) {
  let width = 0;
  for (const ch of value) {
    if (/[\p{Mark}\p{Cf}]/u.test(ch)) continue;
    width += /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}\p{Emoji_Presentation}]/u.test(ch) ? 2 : 1;
  }
  return width;
}

export function renderMarkdownTable(table, { pretty = true } = {}) {
  const rows = table.rows.map(row => row.map(encodeMarkdown));
  const markers = table.alignments.map(align => {
    const a = alignment(align);
    return [a === 'right' ? '' : ':', a === 'left' ? '' : ':'];
  });
  const widths = markers.map(([left, right]) => 3 + left.length + right.length);
  if (pretty) {
    for (const row of rows) {
      row.forEach((value, i) => { widths[i] = Math.max(widths[i], displayWidth(value)); });
    }
  }
  const divider = markers.map(([left, right], i) =>
    left + '-'.repeat(widths[i] - left.length - right.length) + right);
  const line = cells => `| ${cells.join(' | ')} |`;
  const lines = rows.map(row => line(row.map((value, i) => {
    if (!pretty) return value;
    const pad = widths[i] - displayWidth(value);
    const align = table.alignments[i];
    const before = align === 'right' ? pad : align === 'center' ? Math.floor(pad / 2) : 0;
    return ' '.repeat(before) + value + ' '.repeat(pad - before);
  })));
  lines.splice(1, 0, line(divider));
  return lines.join('\n');
}

export function renderJsonArray(table) {
  const [header, ...rows] = table.rows;
  const names = header.map(name => name.trim());
  const reserved = new Set(names);
  const used = new Set();
  const keys = names.map((name, i) => {
    const base = name || `column_${i + 1}`;
    let key = base;
    let suffix = 2;
    while (used.has(key) || (key !== name && reserved.has(key))) key = `${base}_${suffix++}`;
    used.add(key);
    return key;
  });
  return JSON.stringify(rows.map(row => Object.fromEntries(keys.map((key, i) => [key, row[i]]))), null, 2);
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function renderHtmlTable(table) {
  function rowHtml(row, tag) {
    const cells = row.map((value, i) => {
      const text = value.replace(/[&<>"']/g, ch => ENTITIES[ch]).replace(/\r\n?|\n/g, '<br>');
      return `      <${tag} style="text-align: ${alignment(table.alignments[i])}">${text}</${tag}>`;
    });
    return ['    <tr>', ...cells, '    </tr>'].join('\n');
  }
  const [header, ...body] = table.rows;
  return ['<table>', '  <thead>', rowHtml(header, 'th'), '  </thead>', '  <tbody>',
    ...body.map(row => rowHtml(row, 'td')), '  </tbody>', '</table>'].join('\n');
}

export function serializeTable(table) {
  return JSON.stringify({ version: 1, rows: table.rows, alignments: table.alignments });
}

export function deserializeTable(data) {
  try {
    const saved = typeof data === 'string' ? JSON.parse(data) : data;
    if (!Array.isArray(saved?.rows) || !saved.rows.length) return createTable();
    const rows = saved.rows.slice(0, MAX_ROWS);
    if (!rows.every(Array.isArray)) return createTable();
    return normalize(rows, Array.isArray(saved.alignments) ? saved.alignments : []);
  } catch {
    return createTable();
  }
}
