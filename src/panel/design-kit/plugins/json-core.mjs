// Use the platform parser for values. On failure, locate the first invalid token
// independently of the browser's (possibly localized) SyntaxError message.
function diagnose(text) {
  let i = 0;
  const stack = [];
  const fail = message => { throw new SyntaxError(message); };
  const space = () => {
    while (i < text.length && ' \t\r\n'.includes(text[i])) i++;
  };

  function string() {
    i++; // opening quote
    while (i < text.length) {
      if (text[i] === '"') { i++; return; }
      if (text.charCodeAt(i) < 32) fail('字符串中含有未转义的换行或控制字符');
      if (text[i] === '\\') {
        i++;
        if (text[i] === 'u') {
          for (let n = 0; n < 4; n++) {
            i++;
            if (i >= text.length || !/[\da-f]/i.test(text[i])) fail('Unicode 转义需要 4 位十六进制数字');
          }
        } else if (i >= text.length || !'"\\/bfnrt'.includes(text[i])) {
          fail('无效的字符串转义');
        }
      }
      i++;
    }
    fail('字符串缺少结束双引号');
  }

  function digits() {
    if (!/\d/.test(text[i])) fail('数字不完整，此处需要数字');
    while (/\d/.test(text[i])) i++;
  }

  function number() {
    if (text[i] === '-') i++;
    if (text[i] === '0') {
      i++;
      if (/\d/.test(text[i])) fail('数字不能包含多余的前导零');
    } else digits();
    if (text[i] === '.') { i++; digits(); }
    if (text[i] === 'e' || text[i] === 'E') {
      i++;
      if (text[i] === '-' || text[i] === '+') i++;
      digits();
    }
  }

  function key() {
    if (text[i] !== '"') fail('对象的键名必须用双引号包裹');
    string();
    space();
    if (text[i] !== ':') fail('键名后缺少冒号 :');
    i++;
  }

  try {
    // A stack rather than recursive descent keeps malformed deep inputs safe.
    let expectValue = true;
    for (;;) {
      space();
      const c = text[i];
      if (!expectValue) {
        const end = stack.at(-1);
        if (!end) fail('JSON 值后有多余内容');
        if (c === end) { stack.pop(); i++; continue; }
        if (c !== ',') fail(`此处需要逗号或结束符 ${end}`);
        i++;
        space();
        if (text[i] === end) fail('最后一项后不能有多余的逗号');
        if (end === '}') key();
        expectValue = true;
        continue;
      }

      if (c === '{' || c === '[') {
        const end = c === '{' ? '}' : ']';
        i++;
        space();
        if (text[i] === end) i++;
        else {
          stack.push(end);
          if (c === '{') key();
          continue;
        }
      } else if (c === '"') string();
      else if (c === '-' || /\d/.test(c)) number();
      else if (c === 't' || c === 'f' || c === 'n') {
        const word = c === 't' ? 'true' : c === 'f' ? 'false' : 'null';
        for (const letter of word) {
          if (text[i] !== letter) fail(`无效的字面量，预期为 ${word}`);
          i++;
        }
      } else if (c === undefined && !stack.length) fail('请输入 JSON 内容');
      else if (c === "'") fail('JSON 字符串必须使用双引号');
      else if (c === '/') fail('JSON 不支持注释');
      else fail('此处需要有效的 JSON 值');
      expectValue = false;
    }
  } catch (error) {
    const lines = text.slice(0, i).split(/\r\n?|\n/);
    return { error: error.message, line: lines.length, column: lines.at(-1).length + 1 };
  }
}

export function parseJsonSafe(text) {
  if (typeof text !== 'string') {
    return { ok: false, value: null, error: '请输入 JSON 文本', line: 1, column: 1 };
  }
  try {
    return { ok: true, value: JSON.parse(text), error: null, line: null, column: null };
  } catch {
    return { ok: false, value: null, ...diagnose(text) };
  }
}

export function formatJson(value, indent = 2) {
  return JSON.stringify(value, null, indent);
}

export function minifyJson(value) {
  return JSON.stringify(value);
}

const isContainer = value => value !== null && typeof value === 'object';
const kind = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;

// Only ancestors are cycles: two siblings may legitimately share a subtree.
function treeWalker(visit) {
  const ancestors = new WeakSet();
  function walk(value, context) {
    if (ancestors.has(value)) throw new TypeError('JSON 结构中存在循环引用');
    if (isContainer(value)) ancestors.add(value);
    const result = visit(value, context, walk);
    if (isContainer(value)) ancestors.delete(value);
    return result;
  }
  return walk;
}

export function sortObjectKeys(value) {
  const sort = treeWalker((node, _, walk) => {
    if (!isContainer(node)) return node;
    if (Array.isArray(node)) return node.map(item => walk(item));
    // Define own data properties even for JSON keys such as "__proto__".
    return Object.fromEntries(Object.keys(node).sort().map(key => [key, walk(node[key])]));
  });
  return sort(value);
}

// Keep plain scalars conservative: YAML readers can otherwise interpret strings
// as numbers, dates, booleans, comments, tags or aliases.
const yamlControls = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029\ufeff\ufffe\uffff\p{Cs}]/u;

function yamlString(text) {
  if (/^[\p{L}_][\p{L}\p{M}\p{N}_. /-]*$/u.test(text) && !text.endsWith(' ')
      && !/^(?:null|true|false|yes|no|on|off|y|n)$/i.test(text)) return text;
  // JSON quoting covers quotes, backslashes, C0 controls and lone surrogates.
  return JSON.stringify(text).replace(/[\x7f-\x9f\u2028\u2029\ufeff\ufffe\uffff]/g,
    char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function jsonToYaml(value, indent = 2) {
  if (!Number.isInteger(indent) || indent < 1 || indent > 9) {
    throw new RangeError('YAML 缩进必须是 1 到 9 之间的整数');
  }
  const step = ' '.repeat(indent);
  const lines = [];
  let finalNewline = false;
  const emit = treeWalker((node, { pad, prefix }, walk) => {
    if (isContainer(node)) {
      const entries = Object.entries(node);
      if (entries.length) {
        const array = Array.isArray(node);
        const nextPad = prefix ? pad + step : '';
        // At two spaces, put the first key on the same line as the list dash.
        const compact = indent === 2 && !array && prefix.endsWith('-');
        if (prefix && !compact) lines.push(prefix);
        let start = compact ? `${prefix} ` : nextPad;
        for (const [key, item] of entries) {
          const marker = array ? '-' : `${yamlString(key)}:`;
          walk(item, { pad: nextPad, prefix: start + marker });
          start = nextPad;
        }
        return;
      }
    }

    const lead = prefix ? `${prefix} ` : '';
    finalNewline = false;
    if (typeof node === 'string' && node.includes('\n') && !yamlControls.test(node)) {
      // Literal blocks preserve LF counts. An explicit indentation indicator
      // keeps leading spaces on the first non-empty line part of the value.
      const body = node.split('\n');
      finalNewline = node.endsWith('\n');
      if (finalNewline) body.pop();
      const chomp = !finalNewline ? '-' : node === '\n' || node.endsWith('\n\n') ? '+' : '';
      const width = /^\n* /.test(node) ? indent : '';
      lines.push(`${lead}|${width}${chomp}`);
      for (const line of body) lines.push(line ? pad + step + line : '');
    } else if (typeof node === 'string') lines.push(lead + yamlString(node));
    else if (isContainer(node)) lines.push(lead + (Array.isArray(node) ? '[]' : '{}'));
    else if (node === null || typeof node === 'boolean' || Number.isFinite(node)) lines.push(lead + String(node));
    else throw new TypeError('YAML 仅支持 JSON 值和有限数字');
  });
  emit(value, { pad: '', prefix: '' });
  return lines.join('\n') + (finalNewline ? '\n' : '');
}

const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
const wildcard = Symbol('all array items');
const bareKey = /^[\p{ID_Start}_$][\p{ID_Continue}$-]*$/u;

function childPath(path, key) {
  if (typeof key === 'string' && bareKey.test(key) && (path || !key.startsWith('$'))) {
    return path ? `${path}.${key}` : key;
  }
  return `${path}[${JSON.stringify(key)}]`;
}

function parsePath(expr) {
  if (typeof expr !== 'string') throw new TypeError('路径必须是字符串');
  const path = expr.trim();
  const tokens = [];
  const name = /[\p{ID_Start}_$][\p{ID_Continue}$-]*/uy;
  const bracket = /\[(\*|0|[1-9]\d*|"(?:[^"\\]|\\.)*")\]/y;
  let i = path.startsWith('$') ? 1 : 0;
  function invalid() { throw new SyntaxError(`路径第 ${i + 1} 列格式错误`); }
  while (i < path.length) {
    let token;
    if (path[i] === '[') {
      bracket.lastIndex = i;
      const match = bracket.exec(path);
      if (!match) invalid();
      const part = match[1];
      if (part === '*') token = wildcard;
      else if (part.startsWith('"')) {
        try { token = JSON.parse(part); } catch { invalid(); }
      } else {
        token = Number(part);
        if (!Number.isSafeInteger(token)) invalid();
      }
      i = bracket.lastIndex;
    } else {
      if (i > 0) {
        if (path[i] !== '.') invalid();
        i++;
      }
      name.lastIndex = i;
      const match = name.exec(path);
      if (!match) invalid();
      token = match[0];
      i = name.lastIndex;
    }
    if (forbidden.has(token)) throw new SyntaxError(`禁止访问原型相关的键：${token}`);
    tokens.push(token);
  }
  return tokens;
}

export function queryJsonPath(value, expr) {
  const tokens = parsePath(expr); // validate the entire path before reading data
  let matches = [value];
  for (const token of tokens) {
    const next = [];
    for (const node of matches) {
      if (!isContainer(node)) continue;
      if (token === wildcard) {
        if (Array.isArray(node)) {
          for (let i = 0; i < node.length; i++) {
            if (Object.hasOwn(node, i)) next.push(node[i]);
          }
        }
      } else if (Array.isArray(node) === (typeof token === 'number') && Object.hasOwn(node, token)) {
        next.push(node[token]);
      }
    }
    matches = next;
  }
  return tokens.includes(wildcard) ? matches : matches[0];
}

export function flattenJson(value, maxDepth = Infinity) {
  if (maxDepth !== Infinity && (!Number.isSafeInteger(maxDepth) || maxDepth < 0)) {
    throw new RangeError('最大深度必须是非负整数');
  }
  const entries = [];
  const flatten = treeWalker((node, { path, depth }, walk) => {
    if (isContainer(node) && depth < maxDepth) {
      const keys = Object.keys(node);
      if (keys.length) {
        for (const key of keys) {
          const child = childPath(path, Array.isArray(node) ? Number(key) : key);
          walk(node[key], { path: child, depth: depth + 1 });
        }
        return;
      }
    }
    entries.push([path || '$', node]);
  });
  flatten(value, { path: '', depth: 0 });
  return Object.fromEntries(entries);
}

export function unflattenJson(table) {
  if (kind(table) !== 'object') throw new TypeError('反扁平化需要 JSON 键值对象');
  // Build paths in Maps, never by following properties on the supplied values.
  // This also lets us reject conflicting paths regardless of insertion order.
  const root = new Map();
  const leaf = Symbol('value');
  for (const [path, value] of Object.entries(table)) {
    const tokens = parsePath(path);
    if (!path.trim() || tokens.includes(wildcard)) throw new SyntaxError(`扁平路径不能为空或包含通配符：${path}`);
    let branch = root;
    for (const token of tokens) {
      if (branch.has(leaf)) throw new SyntaxError(`扁平路径冲突：${path}`);
      if (!branch.has(token)) branch.set(token, new Map());
      branch = branch.get(token);
    }
    if (branch.size) throw new SyntaxError(`扁平路径冲突：${path}`);
    branch.set(leaf, value);
  }

  function build(branch) {
    if (branch.has(leaf)) return branch.get(leaf);
    const array = typeof branch.keys().next().value === 'number';
    const result = array ? [] : {};
    for (const [key, child] of branch) {
      if (array !== (typeof key === 'number')) throw new SyntaxError('同一路径不能同时是对象和数组');
      // Reject holes and huge sparse indices before assigning to an array.
      if (array && key >= branch.size) throw new SyntaxError('数组下标必须从 0 开始且连续');
      result[key] = build(child);
    }
    return result;
  }
  return build(root);
}

export function summarizeJson(value) {
  const summary = {
    type: kind(value), keyCount: 0, arrayLength: Array.isArray(value) ? value.length : null,
    arrayItems: 0, maxDepth: 0, bytes: new TextEncoder().encode(minifyJson(value)).length,
  };
  const count = treeWalker((node, depth, walk) => {
    summary.maxDepth = Math.max(summary.maxDepth, depth);
    if (!isContainer(node)) return;
    if (Array.isArray(node)) summary.arrayItems += node.length;
    else summary.keyCount += Object.keys(node).length;
    for (const item of Object.values(node)) walk(item, depth + 1);
  });
  count(value, 0);
  return summary;
}

// Merge object shapes across array elements, tracking absent fields separately
// from fields that are present with the value null.
function collectType(value, types, walk) {
  const type = kind(value);
  if (!types.has(type)) types.set(type, { count: 0, children: new Map() });
  const entry = types.get(type);
  entry.count++;
  if (type === 'array') {
    for (const item of value) walk(item, entry.children);
  } else if (type === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (!entry.children.has(key)) entry.children.set(key, new Map());
      walk(item, entry.children.get(key));
    }
  }
}

const identifier = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u;
const reservedNames = new Set(`
  any bigint boolean break case catch class const continue debugger default delete do else enum export
  extends false finally for function if implements import in instanceof interface let never new null
  number object package private protected public return static string super switch symbol this throw
  true try typeof undefined unknown var void while with yield await
`.trim().split(/\s+/));

function printType(types, pad = '') {
  const variants = [];
  for (const [type, { count, children }] of types) {
    if (type === 'array') {
      const item = printType(children, pad);
      variants.push(children.size > 1 ? `(${item})[]` : `${item}[]`);
    } else if (type === 'object') {
      const fields = [];
      for (const [key, field] of children) {
        const name = identifier.test(key) ? key : JSON.stringify(key);
        let present = 0;
        for (const variant of field.values()) present += variant.count;
        fields.push(`${pad}  ${name}${present < count ? '?' : ''}: ${printType(field, pad + '  ')};`);
      }
      variants.push(fields.length ? `{\n${fields.join('\n')}\n${pad}}` : '{}');
    } else variants.push(type);
  }
  return variants.join(' | ') || 'unknown';
}

export function inferTsInterface(value, rootName = 'Root') {
  const types = new Map();
  treeWalker(collectType)(value, types);
  const name = typeof rootName === 'string' && identifier.test(rootName) && !reservedNames.has(rootName) ? rootName : 'Root';
  const type = printType(types);
  return kind(value) === 'object' ? `export interface ${name} ${type}` : `export type ${name} = ${type};`;
}

export const DIFF_LIMIT = 200;

function* childKeys(before, after) {
  if (Array.isArray(before)) {
    const length = Math.max(before.length, after.length);
    for (let i = 0; i < length; i++) yield i;
  } else {
    yield* Object.keys(before);
    for (const key of Object.keys(after)) {
      if (!Object.hasOwn(before, key)) yield key;
    }
  }
}

export function diffJson(a, b) {
  const changes = [];
  const add = (path, type, before, after) => changes.push({ path, type, before, after });
  const compare = treeWalker((before, { after, path }, walk) => {
    if (before === after) return;
    if (!isContainer(before) || kind(before) !== kind(after)) {
      add(path, 'changed', before, after);
      return;
    }
    for (const key of childKeys(before, after)) {
      const child = childPath(path, key);
      const inA = Object.hasOwn(before, key);
      const inB = Object.hasOwn(after, key);
      if (inA && inB) walk(before[key], { after: after[key], path: child });
      else if (inA) add(child, 'removed', before[key], undefined);
      else if (inB) add(child, 'added', undefined, after[key]);
      if (changes.length >= DIFF_LIMIT) break;
    }
  });
  compare(a, { after: b, path: '$' });
  return changes;
}
