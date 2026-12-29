const DELIMITERS = [',', '\t', ';'];

function checkDelimiter(delimiter) {
  if (!DELIMITERS.includes(delimiter)) throw new RangeError('分隔符必须是逗号、制表符或分号');
  return delimiter;
}

// A physical blank line is [] rather than [''], so trailing blank lines can be
// discarded without losing an explicitly quoted empty field.
function* records(text, delimiter) {
  let row = [];
  let field = '';
  let state = 'start';
  let record = 1;

  for (let i = 0; i <= text.length; i++) {
    const c = text[i]; // undefined marks EOF
    if (state === 'quoted') {
      if (c === undefined) throw new SyntaxError(`第 ${record} 条记录的引号未闭合`);
      if (c === '"') state = 'closed';
      else field += c;
    } else if (c === delimiter) {
      row.push(field);
      field = '';
      state = 'start';
    } else if (c === '\r' || c === '\n' || c === undefined) {
      if (row.length || state !== 'start') row.push(field);
      yield row;
      if (c === '\r' && text[i + 1] === '\n') i++;
      record++;
      row = [];
      field = '';
      state = 'start';
    } else if (c === '"' && state !== 'plain') {
      if (state === 'closed') field += '"'; // "" inside a quoted field
      state = 'quoted';
    } else {
      if (state === 'closed' || c === '"') {
        throw new SyntaxError(`第 ${record} 条记录、第 ${row.length + 1} 列的引号位置错误`);
      }
      field += c;
      state = 'plain';
    }
  }
}

function detectDelimiter(text) {
  let best = ',';
  let bestMatches = 0;
  let bestWidth = 1;
  // Compare complete logical records, not lines or occurrences in quoted text.
  for (const delimiter of DELIMITERS) {
    const widths = [];
    try {
      for (const row of records(text, delimiter)) {
        if (row.length) widths.push(row.length);
        if (widths.length === 32) break;
      }
    } catch (error) {
      if (error instanceof SyntaxError) continue;
      throw error;
    }
    const width = widths[0];
    if (!(width > 1)) continue;
    const matches = widths.filter(n => n === width).length;
    if (matches > bestMatches || (matches === bestMatches && width > bestWidth)) {
      best = delimiter;
      bestMatches = matches;
      bestWidth = width;
    }
  }
  return best;
}

export function parseDelimited(text, delimiter = 'auto') {
  text = text.replace(/^\uFEFF/, '');
  delimiter = delimiter === 'auto' ? detectDelimiter(text) : checkDelimiter(delimiter);
  const rows = [];
  let blankLines = 0;
  for (const row of records(text, delimiter)) {
    if (!row.length) {
      blankLines++;
      continue;
    }
    while (blankLines > 0) {
      rows.push(['']);
      blankLines--;
    }
    rows.push(row);
  }
  const headers = rows.shift() ?? [];
  return { headers, rows, delimiter };
}

export function serializeDelimited(headers, rows, delimiter = ',', { neutralizeFormulas = false } = {}) {
  delimiter = delimiter === 'auto' ? ',' : checkDelimiter(delimiter);
  function line(fields) {
    return fields.map(value => {
      let text = String(value ?? '');
      if (neutralizeFormulas && /^\s*[=+\-@]/u.test(text)) text = "'" + text;
      if (text.includes(delimiter) || /["\r\n]/.test(text) || (fields.length === 1 && !text)) {
        return `"${text.replaceAll('"', '""')}"`;
      }
      return text;
    }).join(delimiter);
  }
  if (!headers.length) return '';
  return [line(headers), ...rows.map(line)].join('\r\n');
}

// Reserve explicit names first: e.g. a,a,a_2 must not overwrite the real a_2.
function columnNames(headers, rows) {
  const width = rows.reduce((max, row) => Math.max(max, row.length), headers.length);
  const reserved = new Set(headers);
  const used = new Set();
  const suffixes = new Map();
  return Array.from({ length: width }, (_, i) => {
    const base = headers[i] || `column_${i + 1}`;
    let name = base;
    let suffix = suffixes.get(base) ?? 2;
    if (used.has(name) || (!headers[i] && reserved.has(name))) {
      do name = `${base}_${suffix++}`;
      while (used.has(name) || reserved.has(name));
      suffixes.set(base, suffix);
    }
    used.add(name);
    return name;
  });
}

function infer(value) {
  const text = value.trim();
  if (/^true$/i.test(text)) return true;
  if (/^false$/i.test(text)) return false;
  if (/^null$/i.test(text)) return null;
  // Keep padded identifiers and integers outside the safe range as strings.
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text)) {
    const number = Number(text);
    if (Number.isFinite(number) && (!Number.isInteger(number) || Number.isSafeInteger(number))) {
      return number;
    }
  }
  return value;
}

export function rowsToJsonObjects(headers, rows, { inferTypes = false } = {}) {
  const names = columnNames(headers, rows);
  // fromEntries defines own data properties, including for the key __proto__.
  return rows.map(row => Object.fromEntries(names.map((name, i) => {
    const value = String(row[i] ?? '');
    return [name, inferTypes ? infer(value) : value];
  })));
}

export function jsonObjectsToTable(jsonText) {
  const objects = JSON.parse(jsonText.replace(/^\uFEFF/, ''));
  if (!Array.isArray(objects)) throw new TypeError('请输入 JSON 对象数组');
  const keys = new Set();
  for (const [i, object] of objects.entries()) {
    if (object === null || typeof object !== 'object' || Array.isArray(object)) {
      throw new TypeError(`JSON 数组第 ${i + 1} 项必须是对象`);
    }
    for (const key of Object.keys(object)) keys.add(key);
  }
  const headers = [...keys];
  const rows = objects.map(object => headers.map(key => {
    if (!Object.hasOwn(object, key)) return '';
    const value = object[key];
    return typeof value === 'string' ? value : JSON.stringify(value);
  }));
  return { headers, rows };
}

export function analyzeColumns(headers, rows) {
  return columnNames(headers, rows).map((name, i) => {
    const values = new Set();
    const sampleValues = [];
    let nonEmpty = 0;
    let inferredType = 'empty';
    for (const row of rows) {
      const value = String(row[i] ?? '');
      if (!value.trim()) continue;
      nonEmpty++;
      if (values.has(value)) continue;
      values.add(value);
      if (sampleValues.length < 3) sampleValues.push(value);
      const parsed = infer(value);
      const type = parsed === null ? 'null' : typeof parsed;
      if (inferredType === 'empty') inferredType = type;
      else if (inferredType !== type) inferredType = 'mixed';
    }
    return {
      name, total: rows.length, nonEmpty, empty: rows.length - nonEmpty,
      uniqueCount: values.size, inferredType, sampleValues,
    };
  });
}

const chinese = new Intl.Collator('zh-CN', { numeric: true });

function sortKey(value) {
  const text = String(value ?? '').trim();
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
    const number = Number(text);
    if (Number.isFinite(number)) return number;
  }
  return text;
}

export function filterAndSortRows(headers, rows, options = {}) {
  const query = String(options.query ?? '').toLowerCase();
  const filtered = query
    ? rows.filter(row => row.some(value => String(value ?? '').toLowerCase().includes(query)))
    : rows.slice();
  const { sortColumn } = options;
  if (!Number.isInteger(sortColumn) || sortColumn < 0 ||
      (sortColumn >= headers.length && !filtered.some(row => sortColumn < row.length))) return filtered;

  const direction = options.sortDirection ?? options.sortDir ?? options.direction;
  const sign = direction === 'desc' ? -1 : 1;
  // Compute keys once; keep numbers and text in separate groups for a consistent order.
  const keyed = filtered.map(row => ({ row, key: sortKey(row[sortColumn]) }));
  keyed.sort(({ key: a }, { key: b }) => {
    if (typeof a !== typeof b) return typeof a === 'number' ? -sign : sign;
    return sign * (typeof a === 'number' ? a - b : chinese.compare(a, b));
  });
  return keyed.map(item => item.row);
}

export function dedupeRows(headers, rows) {
  // Stringifying the entire string array preserves field boundaries and ragged rows.
  const seen = new Set();
  const unique = rows.filter(row => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { rows: unique, removedCount: rows.length - unique.length };
}

function markdownCell(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\|`\[\]]/g, '\\$&')
    .replace(/\r\n?|\n/g, '<br>');
}

export function toMarkdownTablePreview(headers, rows, maxRows = 50) {
  const names = columnNames(headers, rows);
  if (!names.length) return '';
  const limit = Number.isFinite(maxRows) ? Math.max(0, Math.trunc(maxRows)) : 50;
  const line = fields => `| ${fields.join(' | ')} |`;
  const lines = [line(names.map(markdownCell)), line(names.map(() => '---'))];
  for (const row of rows.slice(0, limit)) {
    lines.push(line(names.map((_, i) => markdownCell(row[i]))));
  }
  if (rows.length > limit) lines.push('', `> 已省略 ${rows.length - limit} 行。`);
  return lines.join('\n');
}

export function toSqlInsertPreview(tableName, headers, rows) {
  const table = typeof tableName === 'string' && /^[a-z_][a-z0-9_]*$/i.test(tableName)
    ? tableName : 'my_table';
  const names = columnNames(headers, rows);
  if (!names.length || !rows.length) return '';
  const columns = names.map(name => `"${name.replaceAll('"', '""')}"`).join(', ');
  const values = rows.map(row => {
    const fields = names.map((_, i) => `'${String(row[i] ?? '').replaceAll("'", "''")}'`);
    return `(${fields.join(', ')})`;
  });
  return `INSERT INTO ${table} (${columns}) VALUES\n${values.join(',\n')};`;
}
