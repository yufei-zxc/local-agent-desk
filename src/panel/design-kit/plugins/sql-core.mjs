export const SQL_TEMPLATES = Object.freeze([
  {
    id: 'join-page', label: '多表联查分页',
    sql: `SELECT o.id, c.name, p.name AS product, o.total
FROM orders o
INNER JOIN customers c ON c.id = o.customer_id
LEFT JOIN products p ON p.id = o.product_id
WHERE o.status = 'Paid'
ORDER BY o.created_at DESC, o.id DESC
LIMIT 20 OFFSET 0;`,
  },
  {
    id: 'cte-summary', label: 'CTE 聚合统计',
    sql: `WITH totals AS (
  SELECT customer_id, COUNT(*) AS order_count, SUM(total) AS revenue
  FROM orders
  WHERE status = 'Paid'
  GROUP BY customer_id
)
SELECT customer_id, order_count, revenue
FROM totals
WHERE order_count >= 3
ORDER BY revenue DESC;`,
  },
  {
    id: 'guarded-update', label: '带条件安全更新',
    sql: `UPDATE orders
SET status = :new_status, updated_at = CURRENT_TIMESTAMP
WHERE id = :order_id AND status = :expected_status;`,
  },
  {
    id: 'create-table', label: '建表约束示例',
    sql: `CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  sku VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  price DECIMAL(10, 2) NOT NULL CHECK (price >= 0)
);`,
  },
].map(Object.freeze));

// Every token owns an exact slice of the source, including whitespace. No SQL is run.
export function tokenizeSql(sql = '') {
  const tokens = [];
  const word = /[\p{L}_][\p{L}\p{M}\p{N}_$]*/uy;
  const number = /(?:0x[\da-f]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy;
  const parameter = /(?:\$\d+|[:@][\p{L}_][\p{L}\p{N}_$]*)/uy;
  const dollarTag = /\$(?:[a-z_]\w*)?\$/iy;
  const operator = /->>|#>>|<=>|::|:=|<>|!=|<=|>=|\|\||&&|->|#>|!~|<<|>>|=>|@>|<@/y;
  let i = 0;

  function match(pattern) {
    pattern.lastIndex = i;
    return pattern.exec(sql)?.[0];
  }

  while (i < sql.length) {
    const start = i;
    const ch = sql[i];
    let type, text;
    if (/\s/.test(ch)) {
      type = 'space';
      do { i++; } while (i < sql.length && /\s/.test(sql[i]));
    } else if (sql.startsWith('--', i)) {
      type = 'comment';
      i += 2;
      while (i < sql.length && !/[\r\n]/.test(sql[i])) i++;
    } else if (sql.startsWith('/*', i)) {
      type = 'comment';
      i += 2;
      let depth = 1;
      while (i < sql.length && depth) {
        if (sql.startsWith('/*', i)) { depth++; i += 2; }
        else if (sql.startsWith('*/', i)) { depth--; i += 2; }
        else i++;
      }
    } else if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      type = 'string';
      const endQuote = ch === '[' ? ']' : ch;
      i++;
      while (i < sql.length) {
        const c = sql[i++];
        if (c === '\\' && ch !== '[' && i < sql.length) i++;
        else if (c === endQuote) {
          if (sql[i] !== endQuote) break;
          i++; // SQL doubled quote
        }
      }
    } else if (ch === '$' && (text = match(dollarTag))) {
      type = 'string';
      const end = sql.indexOf(text, i + text.length);
      i = end < 0 ? sql.length : end + text.length;
    } else if ((text = match(word))) {
      type = 'word';
      i += text.length;
    } else if ((text = match(number))) {
      type = 'number';
      i += text.length;
    } else if ((text = match(parameter))) {
      type = 'parameter';
      i += text.length;
    } else if ('(),;.'.includes(ch)) {
      type = 'punctuation';
      i++;
    } else {
      type = 'operator';
      i += match(operator)?.length ?? 1;
    }
    tokens.push({ type, value: sql.slice(start, i) });
  }
  return tokens;
}

const words = text => new Set(text.trim().split(/\s+/));
const keywords = words(`
  SELECT DISTINCT ALL AS FROM WHERE GROUP BY HAVING ORDER ASC DESC NULLS FIRST LAST
  LIMIT OFFSET FETCH NEXT ROW ROWS ONLY WITH RECURSIVE UNION INTERSECT EXCEPT
  JOIN INNER LEFT RIGHT FULL OUTER CROSS NATURAL ON USING LATERAL
  AND OR NOT IN IS NULL TRUE FALSE LIKE ILIKE EXISTS BETWEEN ESCAPE ANY SOME
  CASE WHEN THEN ELSE END OVER PARTITION WINDOW FILTER RANGE CURRENT ROW UNBOUNDED
  PRECEDING FOLLOWING INSERT INTO VALUES UPDATE SET DELETE RETURNING MERGE
  CREATE ALTER DROP TRUNCATE TABLE VIEW INDEX DATABASE SCHEMA IF TEMPORARY CASCADE
  PRIMARY KEY FOREIGN REFERENCES UNIQUE DEFAULT CONSTRAINT CHECK REPLACE CONFLICT DO
  BEGIN TRANSACTION COMMIT ROLLBACK EXPLAIN ANALYZE SHOW DESCRIBE FOR LOCK
  COUNT SUM MIN MAX AVG COALESCE NULLIF CAST CONCAT LOWER UPPER LENGTH ROUND ABS
  CURRENT_DATE CURRENT_TIMESTAMP INTERVAL EXTRACT MATERIALIZED
`);
const queries = words('WITH SELECT INSERT UPDATE DELETE VALUES MERGE');
const clauses = words(`
  SELECT FROM WHERE HAVING LIMIT OFFSET JOIN UNION INTERSECT EXCEPT VALUES SET RETURNING
`);
const joinPrefixes = words('INNER LEFT RIGHT FULL CROSS NATURAL OUTER');
const beforeParen = words(`
  SELECT DISTINCT FROM JOIN ON WHERE AND OR AS IN NOT EXISTS BY HAVING VALUES WITH USING
  OVER FILTER UNION ALL SET WHEN THEN ELSE RETURNING MATERIALIZED CHECK
`);

// Ignore comments for lookahead and never treat parts of a qualified name as keywords.
function codeTokens(tokens) {
  const code = tokens.filter(t => t.type !== 'space' && t.type !== 'comment');
  for (let i = 0; i < code.length; i++) {
    const t = code[i];
    if (t.type !== 'word' || code[i - 1]?.value === '.' || code[i + 1]?.value === '.') continue;
    const key = t.value.toUpperCase();
    if (keywords.has(key)) t.key = key;
  }
  return code;
}

function startsClause(code, i) {
  const key = code[i].key;
  const prev = code[i - 1]?.key;
  const next = code[i + 1]?.key;
  if (key === 'FROM' && (prev === 'DELETE' || prev === 'DISTINCT')) return false;
  if (key === 'GROUP' || key === 'ORDER') return next === 'BY';
  if (key === 'JOIN') return !joinPrefixes.has(prev);
  if (joinPrefixes.has(key)) {
    return !joinPrefixes.has(prev) && (next === 'JOIN' || joinPrefixes.has(next));
  }
  return clauses.has(key);
}

function needsSpace(prev, token, gap) {
  if (!prev || [')', ',', ';', '.'].includes(token.value) || ['(', '.'].includes(prev.value)) return false;
  if (token.value === '::' || prev.value === '::' || prev.unary) return false;
  if (token.value === '(' && (prev.type === 'word' || prev.type === 'string')) {
    return beforeParen.has(prev.key);
  }
  // Preserve literal introducers such as E'...', N'...' and _utf8'...'.
  if (!gap && token.type === 'string' && prev.type === 'word' && /^(?:[nebx]|_\w+)$/i.test(prev.value)) return false;
  return true;
}

export function formatSql(sql, { indentSize = 2, uppercaseKeywords = true, breakAfterComma = false } = {}) {
  const indent = indentSize === 4 ? '    ' : '  ';
  const tokens = tokenizeSql(sql);
  const code = codeTokens(tokens);
  const output = [];
  const stack = [];
  let scope = { query: true, level: 0 };
  let gap = '', comment = '', index = 0;

  function write(value, breaks, level, space) {
    if (output.length) {
      if (breaks) output.push('\n'.repeat(breaks), indent.repeat(level));
      else if (space) output.push(' ');
    }
    output.push(value);
  }

  for (const token of tokens) {
    const { value, type, key } = token;
    if (type === 'space') { gap = value; continue; }
    const prev = code[index - 1];
    const next = code[index + 1];
    const afterComment = comment.startsWith('--') || (comment && /[\r\n]/.test(gap));
    if (type === 'comment') {
      const ownLine = afterComment || /[\r\n]/.test(gap) || (prev?.value === '(' && scope.query);
      write(value, ownLine ? 1 : 0, scope.level, true);
      comment = value;
      gap = '';
      continue;
    }

    let breaks = afterComment ? 1 : 0;
    let continuation = false;
    if (value === ')' && stack.length) {
      if (scope.query || scope.columns) breaks = 1;
      scope = stack.pop();
    } else if (prev?.value === ';') {
      breaks = comment ? 1 : 2;
      scope = { query: true, level: 0, clause: key };
      stack.length = 0;
    } else if (scope.columns && (prev?.value === '(' || prev?.value === ',')) {
      breaks = 1;
    } else if (scope.query) {
      const clause = startsClause(code, index) || (scope.clause === 'WITH' && queries.has(key));
      if (prev?.value === '(' || clause) breaks = 1;
      else if (prev?.value === ',' && (breakAfterComma || scope.clause === 'WITH')) {
        breaks = 1;
        continuation = scope.clause !== 'WITH';
      } else if ((key === 'AND' || key === 'OR') && !scope.between) {
        breaks = 1;
        continuation = true;
      }
      if (clause || key === 'WITH') scope.clause = key;
      if (key === 'TABLE' && prev?.key === 'CREATE') scope.clause = 'TABLE';
    }
    if (key === 'BETWEEN') scope.between = true;
    if (key === 'AND') scope.between = false;
    if ((value === '-' || value === '+') && next?.type === 'number') {
      token.unary = !prev || prev.type === 'operator' || ['(', ','].includes(prev.value) ||
        ['SELECT', 'THEN', 'ELSE', 'LIMIT', 'OFFSET', 'BETWEEN', 'AND'].includes(prev.key);
    }
    const columns = value === '(' && scope.clause === 'TABLE' && !queries.has(next?.key);
    const space = comment ? ![',', ')', ';'].includes(value) : columns || needsSpace(prev, token, gap);
    write(uppercaseKeywords && key ? key : value, breaks, scope.level + Number(continuation), space);
    if (value === '(') {
      if (columns) scope.clause = undefined;
      stack.push(scope);
      const query = queries.has(next?.key);
      scope = { query, columns, level: scope.level + Number(query || columns) };
    }
    comment = gap = '';
    index++;
  }
  return output.join('');
}

export function minifySql(sql) {
  const result = [];
  let separated = false;
  for (const { type, value } of tokenizeSql(sql)) {
    if (type === 'comment' || type === 'space') {
      separated = true;
    } else {
      // A comment can separate identifiers or operators (e.g. - /*...*/ -).
      if (separated && result.length && result.at(-1) !== '(' && ![',', ';', ')'].includes(value)) result.push(' ');
      result.push(value);
      separated = false;
    }
  }
  return result.join('');
}

// The preview can supply its already-minified text to avoid a second lexical pass.
export function measureSqlCompression(sql = '', minified = minifySql(sql)) {
  const originalChars = sql.length;
  const minifiedChars = minified.length;
  const savedChars = Math.max(0, originalChars - minifiedChars);
  const savedPercent = originalChars ? Math.round(savedChars * 100 / originalChars) : 0;
  return { originalChars, minifiedChars, savedChars, savedPercent };
}

const statementTypes = words(`
  SELECT WITH INSERT UPDATE DELETE CREATE ALTER DROP TRUNCATE MERGE REPLACE
  VALUES EXPLAIN SHOW DESCRIBE BEGIN COMMIT ROLLBACK SET
`);

// Splitting and inspection use the same statement boundaries and WHERE scopes.
// Skip only outer whitespace tokens: even an unfinished quoted value is kept intact.
function* statementGroups(sql) {
  const tokens = tokenizeSql(sql);
  let start = 0, index = 0;
  for (let i = 0; i <= tokens.length; i++) {
    if (i < tokens.length && tokens[i].value !== ';') continue;
    let end = i;
    while (start < end && tokens[start].type === 'space') start++;
    while (end > start && tokens[end - 1].type === 'space') end--;
    const raw = tokens.slice(start, end);
    start = i + 1;
    const code = codeTokens(raw);
    if (!code.length) continue;

    const outer = { hasWhere: false };
    let scope = outer;
    for (const token of code) {
      if (token.value === '(') scope = { parent: scope };
      else if (token.value === ')') scope = scope.parent ?? outer;
      else if (token.key === 'WHERE') scope.hasWhere = true;
      token.scope = scope;
    }
    yield { index: ++index, raw, code, outer };
  }
}

export function splitSqlStatements(sql) {
  const statements = [];
  for (const { index, raw, code, outer } of statementGroups(sql)) {
    const text = raw.map(token => token.value).join('');
    const type = statementTypes.has(code[0].key) ? code[0].key : 'OTHER';
    statements.push({ index, text, type, hasWhere: outer.hasWhere });
  }
  return statements;
}

const readCommands = words('WITH SELECT VALUES SHOW DESCRIBE EXPLAIN');
const endFrom = words('WHERE GROUP HAVING ORDER LIMIT OFFSET SET RETURNING UNION EXCEPT INTERSECT');

function tableName(code, i) {
  if (code[i]?.key === 'ONLY' || code[i]?.key === 'LATERAL') i++;
  const parts = [];
  while (i < code.length) {
    const { type, value } = code[i];
    if (type === 'word') parts.push(value);
    else if (type === 'string' && ['"', '`', '['].includes(value[0])) {
      const end = value[0] === '[' ? ']' : value[0];
      if (!value.endsWith(end)) break;
      parts.push(value.slice(1, -1).replaceAll(end + end, end));
    } else break;
    if (code[i + 1]?.value !== '.') break;
    i += 2;
  }
  return parts.join('.');
}

export function inspectSqlSafety(sql) {
  const tables = new Map();
  const warnings = [];
  let statements = 0, readOnly = true;

  for (const { index, code, outer } of statementGroups(sql)) {
    statements = index;
    for (let i = 0; i < code.length; i++) {
      const { key, value, scope } = code[i];
      if (value === '(' || value === ')') continue;

      // WITH and EXPLAIN introduce a command. TRUNCATE(amount, 2) and
      // SELECT ... FOR UPDATE do not introduce new statements.
      const head = !scope.started ||
        ((scope.command === 'WITH' || scope.command === 'EXPLAIN') && queries.has(key));
      if (head) {
        scope.started = true;
        scope.command = key;
        if ((scope === outer || queries.has(key)) && !readCommands.has(key)) readOnly = false;
        if ((key === 'UPDATE' || key === 'DELETE') && !scope.hasWhere) {
          warnings.push(`第 ${index} 条：${key} 缺少 WHERE 条件，可能影响整张表，请确认范围。`);
        }
      }

      if (key === 'INTO') readOnly = false;
      if ((head && scope === outer && (key === 'DROP' || key === 'TRUNCATE')) ||
          (scope.command === 'ALTER' && key === 'DROP')) {
        readOnly = false;
        const effect = key === 'DROP' ? '删除数据库对象' : '清空表中数据';
        warnings.push(`第 ${index} 条：${key} 可能${effect}，请确认影响范围。`);
      }
      if (endFrom.has(key)) scope.inFrom = false;
      const from = key === 'FROM' && code[i - 1]?.key !== 'DISTINCT' && (scope === outer || queries.has(scope.command));
      if (from) scope.inFrom = true;
      if (from || (scope.inFrom && value === ',') || key === 'JOIN' || key === 'INTO' ||
          (head && key === 'UPDATE')) {
        const name = tableName(code, i + 1);
        if (name && !tables.has(name.toLowerCase())) tables.set(name.toLowerCase(), name);
      }
    }
  }
  return { statements, tables: [...tables.values()], warnings, readOnly };
}
