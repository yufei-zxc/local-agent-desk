const REQUIRED = ['id', 'name', 'version', 'entry', 'icon', 'slot', 'enabled', 'order', 'permissions'];
const DEFAULT_PERMISSIONS = ['storage:local', 'clipboard:write', 'ui:toast'];
const DEFAULT_SLOTS = ['drawer', 'bento', 'header'];
const SEMVER = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?(?:\+[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/;

function validVersion(value) {
  const match = typeof value === 'string' && SEMVER.exec(value);
  return Boolean(match) && !match[1]?.split('.').some(part => /^0\d+$/.test(part));
}

function validEntry(value) {
  if (typeof value !== 'string' || !/\.m?js$/.test(value) || /[\s\\:?#%\x00-\x1f]/.test(value)) return false;
  const parts = value.replace(/^\.\//, '').split('/');
  return parts.every(part => part && part !== '.' && part !== '..') && !/^\.m?js$/.test(parts.at(-1));
}

function sourceText(input) {
  return String(input ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function finding(code, severity, line, message, detail) {
  return { code, severity, line, message, detail };
}

function byLine(a, b) {
  return a.line - b.line;
}

// JSON.parse 已验证语法。只记录条目、直接属性和 permissions 元素的位置，跳过引号内的标点。
function registryLocations(text) {
  const rows = [];
  let depth = 0;
  let line = 1;
  let previous;
  let key;
  for (const [token] of text.matchAll(/"(?:\\.|[^"\\])*"|\n|[{}\[\],:]|[^\s{}\[\],:"]+/g)) {
    if (token === '\n') {
      line++;
      continue;
    }
    const startsItem = token !== ']' && (previous === '[' || previous === ',');
    if (depth === 1 && startsItem) {
      rows.push({ line, fields: new Map(), permissions: [] });
      key = undefined;
    } else if (depth === 2 && token[0] === '"' && (previous === '{' || previous === ',')) {
      key = JSON.parse(token);
      rows.at(-1).fields.set(key, line);
      if (key === 'permissions') rows.at(-1).permissions = [];
    } else if (depth === 3 && key === 'permissions' && startsItem) {
      rows.at(-1).permissions.push(line);
    }
    if (token === '{' || token === '[') depth++;
    if (token === '}' || token === ']') depth--;
    previous = token;
  }
  return rows;
}

export function auditPluginRegistry(jsonText, options = {}) {
  const text = sourceText(jsonText);
  let registry;
  try {
    registry = JSON.parse(text);
  } catch (error) {
    const position = /position (\d+)/i.exec(error.message)?.[1];
    const line = Number(/line (\d+)/i.exec(error.message)?.[1]) || text.slice(0, position).split('\n').length;
    return [finding('registry.invalid-json', 'error', line, 'JSON 语法错误', error.message)];
  }
  if (!Array.isArray(registry)) {
    return [finding('registry.not-array', 'error', 1, '注册表必须是 JSON 数组', '请用方括号包裹插件对象。')];
  }

  const allowedPermissions = new Set(options.allowedPermissions ?? DEFAULT_PERMISSIONS);
  const allowedSlots = new Set(options.allowedSlots ?? DEFAULT_SLOTS);
  const locations = registryLocations(text);
  const ids = new Map();
  const orders = new Map();
  const findings = [];
  registry.forEach((plugin, index) => {
    const { line, fields, permissions } = locations[index];
    if (!plugin || typeof plugin !== 'object' || Array.isArray(plugin)) {
      findings.push(finding('registry.invalid-item', 'error', line, '插件条目必须是对象', `请检查数组第 ${index + 1} 项。`));
      return;
    }

    for (const key of REQUIRED) {
      const value = plugin[key];
      const at = fields.get(key) ?? line;
      const report = (code, message, detail, severity = 'error', location = at) => {
        findings.push(finding(`registry.${code}`, severity, location, message, detail));
      };
      if (value == null || (typeof value === 'string' && !value.trim())) {
        report('missing-field', `缺少必填字段 ${key}`, `请为第 ${index + 1} 个插件填写 ${key}。`);
      } else if (key === 'version') {
        if (!validVersion(value)) report('invalid-version', '版本号格式不正确', 'version 应符合语义化版本规范，例如 1.2.0。');
      } else if (key === 'entry') {
        if (!validEntry(value)) report('invalid-entry', '入口路径不合法', 'entry 应指向当前目录内的 .js 或 .mjs 文件，不能跨出目录。');
      } else if (key === 'permissions') {
        if (!Array.isArray(value)) {
          report('invalid-permissions', 'permissions 必须是数组', '无权限需求时填写空数组 []。');
        } else {
          const unknown = new Set();
          value.forEach((permission, i) => {
            if (!allowedPermissions.has(permission) && !unknown.has(permission)) {
              unknown.add(permission);
              const detail = `不支持 ${JSON.stringify(permission)}，允许：${[...allowedPermissions].join('、') || '无'}。`;
              report('unknown-permission', '权限不在白名单中', detail, 'error', permissions[i]);
            }
          });
        }
      } else if (key === 'enabled') {
        if (typeof value !== 'boolean') report('invalid-enabled', 'enabled 类型不正确', '请填写布尔值 true 或 false。');
      } else if (key === 'order' && !Number.isSafeInteger(value)) {
        report('invalid-order', '排序值格式不正确', 'order 应为安全整数。');
      } else if (key !== 'order' && typeof value !== 'string') {
        report('invalid-field', `${key} 类型不正确`, '请填写非空字符串。');
      } else if (key === 'slot' && !allowedSlots.has(value)) {
        report('invalid-slot', 'slot 不在白名单中', `不支持「${value}」，允许：${[...allowedSlots].join('、') || '无'}。`);
      } else if (key === 'id' || key === 'order') {
        const seen = key === 'id' ? ids : orders;
        if (seen.has(value)) {
          const label = key === 'id' ? '插件 ID' : '排序值 order';
          report(`duplicate-${key}`, `${label} 重复`, `「${value}」已在第 ${seen.get(value)} 行使用，请设置唯一值。`, key === 'id' ? 'error' : 'warn');
        } else {
          seen.set(value, at);
        }
      }
    }
  });
  return findings.sort(byLine);
}

const FRONTEND_RULES = [
  ['innerHTML', /\binnerHTML\b/g, 'warn', '使用了 innerHTML', '纯文本请用 textContent，结构化内容可用 DOM 节点构建。'],
  ['outerHTML', /\bouterHTML\b/g, 'warn', '使用了 outerHTML', '建议通过 replaceWith 替换已构建的节点。'],
  ['insertAdjacentHTML', /\binsertAdjacentHTML\b/g, 'warn', '使用了 insertAdjacentHTML', '可改用 insertAdjacentElement 或 insertAdjacentText。'],
  ['document-write', /\bdocument\s*\.\s*write(?:ln)?\s*\(/g, 'error', '使用了 document.write', '改用 append 等 DOM 方法，避免覆盖现有文档。'],
  ['eval', /\beval\s*\(/g, 'error', '动态执行 eval', '避免将字符串作为代码执行；解析 JSON 请使用 JSON.parse。'],
  ['new-function', /\bnew\s+Function\s*\(/g, 'error', '使用了 new Function', '请使用预先定义的函数处理输入。'],
];
const VOID_TAGS = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));

// 多次扫描同一片段时共用行索引，替换注释时保留换行和字符偏移。
function lineLookup(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return offset => {
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (starts[mid] <= offset) low = mid + 1;
      else high = mid;
    }
    return low;
  };
}

function blank(token) {
  return token.replace(/[^\n]/g, ' ');
}

export function auditFrontendSnippet(code) {
  const text = sourceText(code);
  const lineAt = lineLookup(text);
  const findings = [];
  const report = (rule, severity, offset, message, detail) => {
    findings.push(finding(`frontend.${rule}`, severity, lineAt(offset), message, detail));
  };
  // 先识别引号，避免将字符串里的 https:// 当作注释起点。
  const tokens = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|<!--[\s\S]*?(?:-->|$)/g;
  const markup = text.replace(tokens, token => /^[/<]/.test(token) ? blank(token) : token);
  function scanScript(source, start) {
    const script = source.replace(tokens, blank);
    for (const [rule, pattern, severity, message, detail] of FRONTEND_RULES) {
      for (const match of script.matchAll(pattern)) report(rule, severity, start + match.index, message, detail);
    }
  }
  scanScript(markup, 0);
  for (const match of markup.matchAll(/\bjavascript\s*:/gi)) {
    report('javascript-url', 'error', match.index, '发现 javascript: 链接', '请使用普通链接或绑定点击事件。');
  }

  const stack = [];
  const unclosed = tag => report('unclosed-tag', 'info', tag.offset, `标签 <${tag.name}> 未闭合`, `请检查是否缺少 </${tag.name}>。`);
  const tags = /<(\/?)([a-z][\w:.-]*)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gi;
  for (const match of markup.matchAll(tags)) {
    const [raw, closing, name] = match;
    const tag = name.toLowerCase();
    if (closing) {
      const start = stack.findLastIndex(item => item.name === tag);
      if (start < 0) {
        report('unexpected-end-tag', 'info', match.index, `结束标签 </${name}> 未配对`, `请检查是否缺少 <${name}>。`);
      } else {
        while (stack.length > start + 1) unclosed(stack.pop());
        stack.pop();
      }
      continue;
    }
    for (const attr of raw.matchAll(/"[^"]*"|'[^']*'|\s(on[a-z][\w:-]*)\s*=\s*("[^"]*"|'[^']*')?/gi)) {
      if (!attr[1]) continue;
      const offset = match.index + attr.index;
      report('inline-event', 'warn', offset + 1, `内联事件属性 ${attr[1]}`, '请改用 addEventListener 绑定事件。');
      // 引号内的处理器在第一遍被当作字符串跳过，需要以脚本规则单独扫描。
      if (attr[2]) scanScript(attr[2].slice(1, -1), offset + attr[0].length - attr[2].length + 1);
    }
    if (!VOID_TAGS.has(tag) && !/\/\s*>$/.test(raw)) stack.push({ name: tag, offset: match.index });
  }
  stack.forEach(unclosed);
  return findings.sort(byLine);
}

function tableCells(line) {
  const text = line.trim().replace(/\\\|/g, ' ');
  if (!text.includes('|')) return null;
  return text.replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
}

function isDivider(cells) {
  return cells?.every(cell => /^:?-+:?$/.test(cell));
}

function createIndexCheck(findings) {
  const seen = new Map();
  // null 表示表格外，-1 表示表格未指定编号列，可在整行寻找编号。
  let column = null;
  return (raw, next, line) => {
    // 保留链接文字及反引号包裹的编号，忽略路径中的同名文件。
    const visible = raw.replace(/\]\([^)]*\)/g, ']');
    const cells = tableCells(visible);
    if (!cells) {
      column = null;
    } else if (isDivider(cells)) {
      column ??= -1;
      return;
    } else {
      const idColumn = cells.findIndex(cell => /^(?:编号|提示词编号|序号|ID)$/i.test(cell));
      if (isDivider(tableCells(next)) || (column === null && idColumn >= 0)) {
        column = idColumn;
        return;
      }
      if (/^\s*\||\|\s*$/.test(visible)) column ??= -1;
    }
    const source = column !== null && column >= 0 ? cells[column] ?? '' : visible;
    const ids = source.match(/\b[A-Z]+-\d{2,}\b/g) ?? [];
    if (column !== null && !ids.length) {
      findings.push(finding('index.missing-id', 'warn', line, '索引表格行缺少有效编号', '请填写大写字母、连字符和至少两位数字，例如 P-01、M-05 或 TIP-01。'));
    }
    for (const id of ids) {
      if (seen.has(id)) {
        findings.push(finding('index.duplicate-id', 'error', line, `索引编号 ${id} 重复`, `第 ${seen.get(id)} 行已使用此编号，请分配唯一编号。`));
      } else {
        seen.set(id, line);
      }
    }
  };
}

// 文档与索引联合检查共用一次行扫描，空链接只报告一次。
function scanMarkdown(md, { checkDocument, checkIndex }) {
  const lines = sourceText(md).split('\n');
  const findings = [];
  const checkIndexLine = checkIndex ? createIndexCheck(findings) : null;
  let start = 0;
  if (/^---\s*$/.test(lines[0])) {
    const end = lines.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
    if (end === -1) {
      if (checkDocument) findings.push(finding('markdown.frontmatter', 'error', 1, 'YAML frontmatter 未闭合', '请在元数据末尾补上 --- 分隔符。'));
    } else {
      start = end + 1;
    }
  }

  let fence;
  let heading;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1].startsWith(fence.token) && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
      fence = { token: marker[1], line: i + 1 };
      continue;
    }
    checkIndexLine?.(line, lines[i + 1] ?? '', i + 1);
    const content = line.replace(/(`+)[^`]*?\1/g, blank);
    if (checkDocument && /^ {0,3}#(?:\s|$)/.test(content)) {
      if (heading) {
        findings.push(finding('markdown.duplicate-h1', 'warn', i + 1, '重复的一级标题', `第 ${heading} 行已有一级标题，建议改为二级标题。`));
      } else {
        heading = i + 1;
      }
    }
    for (const link of content.matchAll(/(?<!\\)\[([^\[\]]*)\]\(\s*\)/g)) {
      findings.push(finding('markdown.empty-link', 'warn', i + 1, '链接目标为空', `请补充「${link[1].trim() || '空链接'}」的目标地址。`));
    }
    if (checkDocument && !/^\s*(?:[-*+]|\d+\.)\s+\[x\]\s/i.test(content)) {
      for (const [label] of content.matchAll(/\b(?:TODO|FIXME)\b/gi)) {
        findings.push(finding('markdown.todo', 'info', i + 1, `未完成的 ${label.toUpperCase()}`, '发布前请完成此项或移除待办标记。'));
      }
    }
  }
  if (checkDocument && fence) findings.push(finding('markdown.unclosed-fence', 'error', fence.line, '代码围栏未闭合', `请另起一行补上 ${fence.token}。`));
  return findings.sort(byLine);
}

export function auditMarkdownDoc(md) {
  return scanMarkdown(md, { checkDocument: true, checkIndex: false });
}

export function auditPromptIndex(md, { includeDocument = false } = {}) {
  return scanMarkdown(md, { checkDocument: includeDocument, checkIndex: true });
}

const LABELS = { error: '错误', warn: '警告', info: '提示' };

export function summarizeFindings(findings) {
  const summary = { total: findings.length, error: 0, warn: 0, info: 0 };
  for (const { severity } of findings) {
    if (Object.hasOwn(LABELS, severity)) summary[severity]++;
  }
  const score = Math.max(0, 100 - summary.error * 10 - summary.warn * 5 - summary.info * 2);
  return { ...summary, score };
}

function escapeMarkdown(value) {
  return String(value).replace(/[\r\n]+/g, ' ').replace(/[\\`*_{}[\]<>|#]/g, '\\$&');
}

export function formatAuditReportMarkdown(title, findings) {
  const { total, error, warn, info, score } = summarizeFindings(findings);
  const lines = [
    `# ${escapeMarkdown(title)} · 静态体检报告`, '',
    `**健康评分：${score}/100** · 共 ${total} 项（错误 ${error}，警告 ${warn}，提示 ${info}）`, '',
  ];
  if (!total) lines.push('未发现问题。');
  for (const item of findings) {
    const detail = item.detail ? `：${escapeMarkdown(item.detail)}` : '';
    lines.push(`- **${LABELS[item.severity]}** · L${item.line} · ${escapeMarkdown(item.message)}${detail}`);
  }
  return lines.join('\n');
}
