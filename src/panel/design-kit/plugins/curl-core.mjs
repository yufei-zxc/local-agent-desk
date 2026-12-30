export const MAX_BYTES = 16 * 1024;
const TARGETS = ['fetch', 'powershell', 'python', 'go', 'curl'];
const encoder = new TextEncoder();

export const SAMPLE_CURLS = Object.freeze([
  Object.freeze({
    label: 'GET 查询',
    command: `curl 'https://example.invalid/api/notes?tag=design&limit=10' \\
  -H 'Accept: application/json' \\
  -H 'X-Client: workbench'`,
  }),
  Object.freeze({
    label: 'POST JSON',
    command: `curl -X POST 'https://example.invalid/api/notes' \\
  -H 'Accept: application/json' \\
  -H 'Content-Type: application/json' \\
  -d '{"title":"Design review","pinned":true}'`,
  }),
  Object.freeze({
    label: 'PUT 表单/多行头',
    command: `curl -X PUT 'https://example.invalid/api/notes/1' \\
  -H 'Accept: application/json' \\
  -H 'X-Client: workbench' \\
  --data-urlencode 'title=New draft' \\
  --data-urlencode 'tag=design'`,
  }),
]);

function preferences(value) {
  const own = key => value && Object.hasOwn(value, key) ? value[key] : undefined;
  const target = own('target');
  const maskHeaders = own('maskHeaders');
  return {
    target: TARGETS.includes(target) ? target : 'fetch',
    maskHeaders: typeof maskHeaders === 'boolean' ? maskHeaders : true,
  };
}

export function serializePrefs(prefs) {
  return JSON.stringify(preferences(prefs));
}

export function deserializePrefs(json) {
  if (typeof json === 'string' && json.length <= 1024) {
    try { return preferences(JSON.parse(json)); } catch { /* 使用安全默认值 */ }
  }
  return preferences(null);
}

// Only group arguments. Never interpret variables, substitutions or shell operators.
export function tokenizeCommand(input) {
  if (typeof input !== 'string') throw new TypeError('请输入文本命令。');
  if (input.length > MAX_BYTES || encoder.encode(input).length > MAX_BYTES) {
    throw new RangeError('输入不能超过 16 KB（UTF-8）。');
  }
  if (input.includes('\0')) throw new SyntaxError('输入不能包含空字符。');

  const words = [];
  let word = '';
  let started = false;
  let quote = '';
  function finish() {
    if (started) words.push(word);
    word = '';
    started = false;
  }

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    // The normalized Bash output uses one ANSI-C quoted byte per control
    // character. Decode exactly that form, without evaluating a shell string.
    if (!quote && ch === '$' && input.startsWith("$'\\x", i) && input[i + 6] === "'") {
      const hex = input.slice(i + 4, i + 6);
      if (!/^[0-7][0-9a-f]$/i.test(hex) || hex === '00') throw new SyntaxError('无效的 ASCII 转义。');
      word += String.fromCharCode(Number.parseInt(hex, 16));
      i += 6;
      started = true;
    } else if (quote !== "'" && (ch === '\\' || ch === '`')) {
      const next = input[i + 1];
      if (next === '\n' || next === '\r') {
        i += next === '\r' && input[i + 2] === '\n' ? 2 : 1;
        continue;
      }
      if (next === undefined) throw new SyntaxError('命令末尾的转义不完整。');
      // In double quotes a backslash in e.g. JSON may be data, not an escape.
      if (quote === '"' && !['"', '$', '`', ch].includes(next)) {
        word += ch;
      } else {
        word += next;
        i++;
      }
      started = true;
    } else if (quote) {
      if (ch === quote) quote = '';
      else word += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      started = true;
    } else if (/\s/u.test(ch)) {
      finish();
    } else {
      word += ch;
      started = true;
    }
  }
  if (quote) throw new SyntaxError('引号未闭合，请检查输入。');
  finish();
  return words;
}

export function isSensitiveHeader(name) {
  const compact = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return /auth|cookie|token|secret|apikey|accesskey|private|session|signature|credential|password|csrf|xsrf/.test(compact);
}

function sensitive(header) {
  return header.sensitive || isSensitiveHeader(header.name);
}

export function headerValue(header, maskHeaders = true) {
  return maskHeaders && sensitive(header) ? '[REDACTED]' : header.value;
}

const HTTP_TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

function parseHeader(source) {
  const colon = source.indexOf(':');
  const name = source.slice(0, colon).trim();
  const value = source.slice(colon + 1).trim();
  if (colon < 1 || !HTTP_TOKEN.test(name) || /[\x00-\x08\x0a-\x1f\x7f]/.test(source)) {
    throw new SyntaxError('请求头应为单行「名称: 值」。');
  }
  return { name, value, sensitive: isSensitiveHeader(name) };
}

function encodeFormPart(part) {
  const eq = part.indexOf('=');
  const prefix = eq > 0 ? part.slice(0, eq + 1) : '';
  if ((eq < 0 ? part : prefix).includes('@')) throw new SyntaxError('不支持从文件读取表单。');
  const content = part.slice(eq + 1);
  return prefix + encodeURIComponent(content).replace(/[!'()*]/g,
    ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
}

const SWITCHES = new Map([
  ['-G', 'get'], ['--get', 'get'], ['-I', 'head'], ['--head', 'head'],
  ['-L', 'location'], ['--location', 'location'], ['-k', 'insecure'],
  ['--insecure', 'insecure'], ['--compressed', 'compressed'], ['--globoff', 'globoff'],
]);
const VALUE_OPTIONS = new Set([
  '-X', '--request', '-H', '--header', '-d', '--data', '--data-raw',
  '--data-binary', '--data-urlencode', '--url',
]);

function parseUrl(text) {
  if (!/^https?:\/\//i.test(text) || /[\x00-\x1f\x7f]/.test(text)) {
    throw new SyntaxError('请输入完整的 HTTP 或 HTTPS 地址。');
  }
  let url;
  try { url = new URL(text); } catch { throw new SyntaxError('URL 格式无效。'); }
  if (url.username || url.password) throw new SyntaxError('URL 中不能包含身份信息。');
  return url;
}

const jsonType = headers => headers.some(h => h.name.toLowerCase() === 'content-type'
  && /(?:\/|\+)json\s*(?:;|$)/i.test(h.value));

const risks = {
  json: 'JSON 格式无效，按原文生成',
  tls: '-k 跳过 TLS 证书校验（仅规范 curl 保留此选项）',
  http: '明文 HTTP 可能泄露数据',
  sensitive: '检测到敏感请求头，请注意脱敏',
  body: 'JS fetch 不支持 GET / HEAD 请求体，可使用 -G 转为查询参数',
};
const knownRisks = new Set(Object.values(risks));

export function parseCurlCommand(input) {
  const words = tokenizeCommand(input);
  if (!/^curl(?:\.exe)?$/i.test(words[0])) throw new SyntaxError('命令应以 curl 开头。');
  const flags = { get: false, head: false, location: false, insecure: false, compressed: false };
  const headers = [];
  const data = [];
  const warnings = [];
  let address;
  let explicitMethod;

  function setAddress(value) {
    if (address !== undefined) throw new SyntaxError('仅支持一条命令、一个 URL。');
    address = value;
  }

  for (let i = 1; i < words.length; i++) {
    let option = words[i];
    if (!option.startsWith('-')) {
      setAddress(option);
      continue;
    }
    let value;
    if (option.startsWith('--')) {
      const eq = option.indexOf('=');
      if (eq >= 0) {
        value = option.slice(eq + 1);
        option = option.slice(0, eq);
      }
    } else {
      // Short switches can be clustered; a value option consumes the suffix.
      let j = 1;
      while (j < option.length && SWITCHES.has('-' + option[j])) {
        flags[SWITCHES.get('-' + option[j])] = true;
        j++;
      }
      if (j > 1 && j === option.length) continue;
      if (option.length > j + 1) value = option.slice(j + 1);
      option = '-' + option[j];
    }
    if (SWITCHES.has(option) && value === undefined) {
      flags[SWITCHES.get(option)] = true;
      continue;
    }
    if (!VALUE_OPTIONS.has(option)) throw new SyntaxError('包含不支持的 curl 参数。');
    if (value === undefined) value = words[++i];
    if (value === undefined) throw new SyntaxError('curl 参数缺少值。');

    if (option === '--url') setAddress(value);
    else if (option === '-X' || option === '--request') {
      if (!HTTP_TOKEN.test(value)) throw new SyntaxError('HTTP 方法无效。');
      explicitMethod = value.toUpperCase();
    } else if (option === '-H' || option === '--header') {
      headers.push(parseHeader(value));
    } else if (option === '--data-urlencode') {
      data.push(encodeFormPart(value));
    } else {
      if (option !== '--data-raw' && value.startsWith('@')) {
        throw new SyntaxError('只支持内联请求体，不读取文件。');
      }
      data.push(value);
    }
  }

  const url = parseUrl(address);
  const method = explicitMethod ?? (flags.head ? 'HEAD' : flags.get || !data.length ? 'GET' : 'POST');
  let body = data.length ? data.join('&') : null;
  if (flags.get && body !== null) {
    url.search = url.search ? `${url.search}&${body}` : body;
    body = null;
  }
  const query = Array.from(url.searchParams, ([name, value]) => ({ name, value }));
  let jsonBody = null;
  if (body !== null && (jsonType(headers) || /^\s*(?:\{|\[)/.test(body))) {
    try { jsonBody = JSON.parse(body); } catch {
      if (jsonType(headers)) warnings.push(risks.json);
    }
  }
  if (flags.insecure) warnings.push(risks.tls);
  if (url.protocol === 'http:') warnings.push(risks.http);
  if (headers.some(h => h.sensitive)) warnings.push(risks.sensitive);
  if (body !== null && (method === 'GET' || method === 'HEAD')) {
    warnings.push(risks.body);
  }
  return { method, url: url.href, query, headers, body, jsonBody, flags, warnings };
}

// Keep each field inside a single Markdown code span, even for decoded query names.
function inlineCode(text) {
  const safe = text.replace(/[`\\<>\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/gu, encodeURIComponent);
  return '`' + (safe || '（无名称）') + '`';
}

export function exportRequestSummaryMarkdown(parsed, options = {}) {
  const url = new URL(parsed.url);
  const target = url.origin + (options.includePath === false ? '' : url.pathname);
  // Export names only, independently of the preview preference. Never interpolate
  // arbitrary diagnostic text: future diagnostics might contain input fragments.
  const query = new Set(parsed.query.map(q => inlineCode(q.name)));
  const headers = new Set(parsed.headers.map(h =>
    inlineCode(h.name) + (sensitive(h) ? '（敏感，已掩码 `[REDACTED]`）' : '')));
  const warnings = parsed.warnings.map(w => knownRisks.has(w) ? w : '其他风险（详情已省略）');
  return [
    '## 请求排障摘要', '',
    `- 方法：${inlineCode(parsed.method)}`,
    `- 目标 URL：${inlineCode(target)}`,
    `- 查询参数名：${[...query].join('、') || '无'}`,
    `- 请求头名：${[...headers].join('、') || '无'}`,
    '', '### 风险项', '',
    ...(warnings.length ? [...new Set(warnings)].map(text => `- ${text}`) : ['- 无']),
  ].join('\n');
}

// Quoting is specific to the destination grammar. Only strings produced by the
// corresponding encoder are interpolated into a program as user-supplied data.
function quoted(value) {
  return JSON.stringify(value).replace(/[<>\u0085\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
    ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

function bash(value) {
  const escaped = value.replaceAll("'", "'\\''").replace(/[\x00-\x1f\x7f]/g,
    ch => "'$'\\x" + ch.charCodeAt(0).toString(16).padStart(2, '0') + "''");
  return `'${escaped}'`;
}

function ps(value) {
  // Windows PowerShell also treats typographic quotation marks as delimiters.
  const parts = value.split(/([\x00-\x1f\x7f\u0085\u2018-\u201f\u2028\u2029])/);
  const terms = parts.map((part, i) => i % 2 ? `[char]${part.charCodeAt(0)}` : `'${part.replaceAll("'", "''")}'`);
  return terms.length === 1 ? terms[0] : `(${terms.join(' + ')})`;
}

function mergedHeaders(headers) {
  const seen = new Map();
  for (const { name, value } of headers) {
    const key = name.toLowerCase();
    if (seen.has(key)) seen.get(key).value += (key === 'cookie' ? '; ' : ', ') + value;
    else seen.set(key, { name, value });
  }
  return [...seen.values()];
}

function asFetch({ url, method, flags, body, jsonBody }, headers, json) {
  if (body !== null && (method === 'GET' || method === 'HEAD')) {
    throw new Error('JS fetch 不支持 GET / HEAD 请求体，请改用 -G 或切换目标。');
  }
  const lines = ['async function main() {', `  const response = await fetch(${quoted(url)}, {`,
    `    method: ${quoted(method)},`];
  if (headers.length) {
    lines.push('    headers: [');
    for (const h of headers) lines.push(`      [${quoted(h.name)}, ${quoted(h.value)}],`);
    lines.push('    ],');
  }
  if (body !== null) {
    let expression = quoted(body);
    if (json) {
      // Object literals give __proto__ special semantics. Parse such data as text.
      let literal;
      try { literal = quoted(jsonBody); } catch { /* deeply nested JSON */ }
      if (!literal || literal.includes('"__proto__":')) literal = `JSON.parse(${expression})`;
      expression = `JSON.stringify(${literal})`;
    }
    lines.push(`    body: ${expression},`);
  }
  lines.push(`    redirect: "${flags.location ? 'follow' : 'manual'}",`, '  });', '',
    '  console.log(await response.text());', '}', '', 'await main();');
  return lines.join('\n');
}

function asPowerShell({ url, method, body }, headers) {
  const args = [`-Uri ${ps(url)}`, `-Method ${ps(method)}`];
  const table = [];
  for (const { name, value } of mergedHeaders(headers)) {
    if (name.toLowerCase() === 'content-type') args.push(`-ContentType ${ps(value)}`);
    else table.push(`    ${ps(name)} = ${ps(value)}`);
  }
  if (table.length) args.push(`-Headers @{\n${table.join('\n')}\n  }`);
  if (body !== null) args.push(`-Body ([System.Text.Encoding]::UTF8.GetBytes(${ps(body)}))`);
  return ['Invoke-RestMethod', ...args].join(' `\n  ');
}

function asPython({ url, method, body }, headers, json) {
  const lines = json ? ['import json'] : [];
  lines.push('import urllib.request', '', 'request = urllib.request.Request(',
    `    url=${quoted(url)},`, `    method=${quoted(method)},`);
  if (headers.length) {
    lines.push('    headers={');
    for (const h of mergedHeaders(headers)) lines.push(`        ${quoted(h.name)}: ${quoted(h.value)},`);
    lines.push('    },');
  }
  if (body !== null) {
    const data = json ? `json.dumps(json.loads(${quoted(body)}), ensure_ascii=False)` : quoted(body);
    lines.push(`    data=${data}.encode("utf-8"),`);
  }
  lines.push(')', '', 'with urllib.request.urlopen(request) as response:',
    '    print(response.read().decode("utf-8", errors="replace"))');
  return lines.join('\n');
}

// Go interpreted string literals: \xNN denotes a byte, \uNNNN a Unicode scalar.
// The Unicode regexp leaves valid surrogate pairs intact. Go rejects lone halves.
function goString(value) {
  const escaped = value.replace(/["\\\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ud800-\udfff\ufeff]/gu, ch => {
    switch (ch) {
      case '"': return '\\"';
      case '\\': return '\\\\';
      case '\n': return '\\n';
      case '\r': return '\\r';
      case '\t': return '\\t';
    }
    const n = ch.charCodeAt(0);
    if (n >= 0xd800 && n <= 0xdfff) return '\\ufffd';
    if (n <= 0x7f) return '\\x' + n.toString(16).padStart(2, '0');
    return '\\u' + n.toString(16).padStart(4, '0');
  });
  return `"${escaped}"`;
}

function asGo({ method, url, body, flags }, headers) {
  const imports = ['context', 'io', 'log', 'net/http', 'os'];
  if (body !== null) imports.push('strings');
  imports.push('time');
  const lines = [
    'package main', '', 'import (', ...imports.map(name => `\t"${name}"`), ')', '',
    'func main() {', '\tif err := run(); err != nil {', '\t\tlog.Fatal(err)', '\t}', '}', '',
    'func run() error {',
    '\tctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)',
    '\tdefer cancel()', '',
  ];
  // The input is already serialized, including JSON. Preserve its exact text.
  if (body !== null) lines.push(`\tbody := strings.NewReader(${goString(body)})`);
  lines.push(`\treq, err := http.NewRequestWithContext(ctx, ${goString(method)}, ${goString(url)}, ${body === null ? 'nil' : 'body'})`,
    '\tif err != nil {', '\t\treturn err', '\t}');
  const seen = new Set();
  for (const { name, value } of headers) {
    const key = name.toLowerCase();
    if (key === 'host') lines.push(`\treq.Host = ${goString(value)}`);
    else lines.push(`\treq.Header.${seen.has(key) ? 'Add' : 'Set'}(${goString(name)}, ${goString(value)})`);
    seen.add(key);
  }
  lines.push('');
  if (flags.location) lines.push('\tclient := &http.Client{}');
  else lines.push('\tclient := &http.Client{',
    '\t\tCheckRedirect: func(*http.Request, []*http.Request) error {',
    '\t\t\treturn http.ErrUseLastResponse', '\t\t},', '\t}');
  lines.push('\tresp, err := client.Do(req)', '\tif err != nil {', '\t\treturn err', '\t}',
    '\tdefer resp.Body.Close()', '', '\t_, err = io.Copy(os.Stdout, resp.Body)', '\treturn err', '}');
  return lines.join('\n');
}

function asCurl({ method, url, flags, body }, headers) {
  const parts = ['curl', `--request ${bash(method)}`];
  if (flags.head) parts.push('--head');
  if (flags.get) parts.push('--get');
  if (flags.location) parts.push('--location');
  if (flags.insecure) parts.push('--insecure');
  if (flags.compressed) parts.push('--compressed');
  if (flags.globoff || /[\[\]{}]/.test(url)) parts.push('--globoff');
  for (const { name, value } of headers) parts.push(`--header ${bash(`${name}: ${value}`)}`);
  if (body !== null) parts.push(`--data-raw ${bash(body)}`);
  parts.push(`--url ${bash(url)}`);
  return parts.join(' \\\n  ');
}

export function generateCode(parsed, target, options = {}) {
  const mask = !Object.hasOwn(options, 'maskHeaders') || options.maskHeaders !== false;
  const headers = parsed.headers.map(h => ({ name: h.name, value: headerValue(h, mask) }));
  const json = parsed.jsonBody !== null || (jsonType(headers) && parsed.body?.trim() === 'null');
  if (target !== 'curl' && parsed.body !== null && !headers.some(h => h.name.toLowerCase() === 'content-type')) {
    headers.push({ name: 'Content-Type', value: json ? 'application/json' : 'application/x-www-form-urlencoded' });
  }
  switch (target) {
    case 'fetch': return asFetch(parsed, headers, json);
    case 'powershell': return asPowerShell(parsed, headers);
    case 'python': return asPython(parsed, headers, json);
    case 'go': return asGo(parsed, headers);
    case 'curl': return asCurl(parsed, headers);
    default: throw new RangeError('不支持的目标语言。');
  }
}
