const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(input) {
  return typeof input === 'string' ? input.replace(/[&<>"']/g, ch => entities[ch]) : '';
}

function isRelativePath(value) {
  // 首段不能包含协议分隔符；查询串和片段中的冒号不影响路径。
  return !/^\s|^\/\/|^[^/?#]*:/.test(value);
}

export function isSafeHref(url) {
  if (typeof url !== 'string' || !url || /[\s<>"`]/u.test(url)) return false;

  // 解码只用于校验。拒绝残留的嵌套编码，不循环解码用户输入。
  let decoded = url;
  if (url.includes('%')) {
    try {
      decoded = decodeURIComponent(url);
    } catch {
      return false;
    }
    if (/%(?:[a-f\d]{2}|u[a-f\d]{4})/i.test(decoded)) return false;
  }
  if (/[\\\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|&(?:#|[a-zA-Z][a-zA-Z0-9]{0,31};)/u.test(decoded)) {
    return false;
  }

  if (/^https?:\/\/[^/?#]/i.test(url)) return URL.canParse(url);
  if (/^mailto:/i.test(url)) return /^mailto:[^\s/?#]/i.test(decoded);
  return isRelativePath(url) && isRelativePath(decoded);
}

// 为每段反引号记录下一段等长标记，未配对时无需反复搜索行尾。
function indexCodeEnds(line) {
  const previous = new Map();
  const ends = new Map();
  for (const run of line.matchAll(/`+/g)) {
    const width = run[0].length;
    if (previous.has(width)) ends.set(previous.get(width), run.index);
    previous.set(width, run.index);
  }
  return ends;
}

function linkEnd(line, start) {
  let depth = 1;
  for (let i = start; i < line.length; i++) {
    if (line[i] === '(') depth++;
    if (line[i] === ')' && --depth === 0) return i;
  }
  return -1;
}

function emphasis(out, stack, mark, before, after, plain) {
  const char = mark[0];
  let count = mark.length;
  if (count > 3) {
    out.push(mark);
    return;
  }

  // 只替换已配对的标记，栈顶优先，避免交叉标签。
  if (before && !/\s/.test(before)) {
    while (stack.length) {
      const top = stack.at(-1);
      if (top.char !== char || top.size > count) break;
      stack.pop();
      const tag = top.size === 2 ? 'strong' : 'em';
      out[top.index] = plain ? '' : `<${tag}>`;
      if (!plain) out.push(`</${tag}>`);
      count -= top.size;
    }
  }
  while (count > 0) {
    const size = Math.min(count, 2);
    if (after && !/\s/.test(after) && stack.length < 8) {
      stack.push({ char, size, index: out.length });
    }
    out.push(char.repeat(size));
    count -= size;
  }
}

function renderInline(line, plain = false) {
  // 标签不跨越下一个左方括号，连续的未闭合标记也只扫描一次。
  const tokens = /`+|\*+|_+|\[([^\[\]]*)\]\(/g;
  const encode = plain ? text => text : escapeHtml;
  const out = [];
  const stack = [];
  let codeEnds;
  let cursor = 0;
  let token;
  while ((token = tokens.exec(line))) {
    const [mark, label] = token;
    out.push(encode(line.slice(cursor, token.index)));
    if (label !== undefined) {
      const end = linkEnd(line, tokens.lastIndex);
      if (end < 0) {
        // 已检查到行尾，整个未闭合链接按文本输出。
        cursor = token.index;
        break;
      }
      const href = line.slice(tokens.lastIndex, end);
      // 标签内不含方括号，摘要可去掉标签内的强调，且不会递归匹配链接。
      const text = plain ? renderInline(label, true) : escapeHtml(label);
      out.push(!plain && isSafeHref(href)
        ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer" target="_blank">${text}</a>`
        : text);
      tokens.lastIndex = end + 1;
    } else if (mark[0] === '`') {
      codeEnds ??= indexCodeEnds(line);
      const end = codeEnds.get(token.index);
      if (end === undefined) {
        out.push(mark);
      } else {
        const code = line.slice(tokens.lastIndex, end);
        out.push(plain ? code : `<code>${escapeHtml(code)}</code>`);
        tokens.lastIndex = end + mark.length;
      }
    } else {
      emphasis(out, stack, mark, line[token.index - 1], line[tokens.lastIndex], plain);
    }
    cursor = tokens.lastIndex;
  }
  out.push(encode(line.slice(cursor)));
  return out.join('');
}

function classify(line) {
  const text = line.trim();
  if (!text) return null;
  const fence = /^(`{3,}|~{3,})/.exec(text);
  if (fence) {
    const info = text.slice(fence[0].length).trimStart();
    const language = /^[a-zA-Z0-9_+-]{1,32}/.exec(info)?.[0];
    return { kind: 'fence', marker: fence[0], language };
  }
  const heading = /^(#{1,6})(?:[ \t]+|$)/.exec(text);
  if (heading) return { kind: 'heading', level: heading[1].length, text: text.slice(heading[0].length) };
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(text)) return { kind: 'hr' };
  // 多层引用压成一层，深度不影响调用栈和 DOM 层级。
  if (text[0] === '>') return { kind: 'blockquote', text: text.replace(/^[> \t]+/, '') };
  const item = /^(?:([-+*])|\d+[.)])[ \t]+/.exec(text);
  if (item) return { kind: item[1] ? 'ul' : 'ol', text: text.slice(item[0].length) };
  return { kind: 'p', text };
}

function closesFence(line, marker) {
  const text = line.trim();
  return text.length >= marker.length && text[0] === marker[0] && /^(?:`+|~+)$/.test(text);
}

const MAX_COLUMNS = 16;

// 跳过可选的首尾竖线和转义竖线；没有实际分隔符时不产生单元格。
function* rowCells(line) {
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++;
    } else if (line[i] === '|') {
      if (i > 0) yield line.slice(start, i).trim();
      start = i + 1;
    }
  }
  if (start > 0 && start < line.length) yield line.slice(start).trim();
}

function tableRow(block, columns = 0) {
  if (block?.kind !== 'p' || !block.text.includes('|')) return null;
  const cells = [];
  let width = 0;
  for (const cell of rowCells(block.text)) {
    width++;
    if (width <= MAX_COLUMNS) cells.push(cell.replaceAll('\\|', '|'));
    if (width === columns) break;
  }
  if (!width) return null;
  while (cells.length < columns) cells.push('');
  return { kind: 'table', cells, width };
}

function matchesDivider(line, width) {
  let count = 0;
  for (const cell of rowCells(line.trim())) {
    if (!/^:?-+:?$/.test(cell) || ++count > width) return false;
  }
  return count === width;
}

// 按需读取，短摘要无需为整篇长回复分配行数组。
function* sourceLines(source) {
  let start = 0;
  for (const newline of source.matchAll(/\r\n?|\n/g)) {
    yield source.slice(start, newline.index);
    start = newline.index + newline[0].length;
  }
  yield source.slice(start);
}

// HTML 与摘要共用块边界。表格只向前看两行，先核对原始列数再限宽。
function* markdownLines(source) {
  const lines = sourceLines(source);
  let current = lines.next().value;
  let next = lines.next().value;
  function advance() {
    const line = current;
    current = next;
    next = lines.next().value;
    return line;
  }

  let columns = 0;
  while (current !== undefined) {
    const block = classify(advance());
    const row = tableRow(block, columns);
    if (row && columns) {
      yield row;
      continue;
    }
    columns = 0;
    if (row && next !== undefined && matchesDivider(current, row.width)) {
      const first = tableRow(classify(next), row.cells.length);
      if (first) {
        advance(); // 分隔行
        advance(); // 首行数据
        columns = row.cells.length;
        yield row;
        yield first;
        continue;
      }
    }
    yield block;
    if (block?.kind === 'fence') {
      let first = true;
      while (current !== undefined) {
        const line = advance();
        if (closesFence(line, block.marker)) break;
        yield { kind: 'code', text: first ? line : '\n' + line };
        first = false;
      }
      yield null;
    }
  }
}

function renderRow(cells, tag) {
  const content = cells.map(cell => `<${tag}>${renderInline(cell)}</${tag}>`);
  return `<tr>${content.join('')}</tr>`;
}

function integer(value, fallback) {
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function safePrefix(text, length) {
  if (text.length <= length) return text;
  // UTF-16 截断点不能拆开一个代理对。
  if (length > 0 && text.codePointAt(length - 1) > 0xffff) length--;
  return text.slice(0, length);
}

export function extractPlainTextSummary(input, options = {}) {
  if (typeof input !== 'string' || !input) return '';
  const maxLength = Math.max(0, integer(options?.maxLength, 160));
  const parts = [];
  let length = 0;
  for (const block of markdownLines(input)) {
    if (!block || block.kind === 'hr' || block.kind === 'fence') continue;
    const texts = block.kind === 'table' ? block.cells : [block.text];
    for (const text of texts) {
      const plain = block.kind === 'code' ? text : renderInline(text, true);
      const part = plain.replace(/[\s\p{Cc}]+/gu, ' ').trim();
      if (!part) continue;
      length += (parts.length ? 1 : 0) + part.length;
      parts.push(part);
      if (length > maxLength) return safePrefix(parts.join(' '), maxLength).trimEnd() + '…';
    }
  }
  return parts.join(' ');
}

export function renderSafeMarkdown(input, options = {}) {
  const source = typeof input === 'string' ? input : '';
  const maxLength = Math.max(0, integer(options?.maxLength, 100000));
  const maxBlocks = Math.max(0, integer(options?.maxBlocks, 1500));
  const headingOffset = integer(options?.headingOffset, 2);
  let truncated = source.length > maxLength;
  const out = [];
  let blocks = 0;
  let codeFences = 0;
  let group = '';

  function closeGroup() {
    if (group === 'table') out.push('</tbody></table>');
    else if (group === 'fence') out.push('</code></pre>');
    else if (group) out.push(`</${group}>`);
    group = '';
  }

  for (const block of markdownLines(safePrefix(source, maxLength))) {
    if (!block) {
      closeGroup();
      continue;
    }
    const { kind, text } = block;
    if (kind === 'code') {
      out.push(escapeHtml(text));
      continue;
    }
    if (kind !== group) {
      closeGroup();
      if (blocks >= maxBlocks) {
        truncated = true;
        break;
      }
      blocks++;
      if (kind === 'fence') {
        group = kind;
        codeFences++;
        const attr = block.language ? ` class="language-${block.language}"` : '';
        out.push(`<pre><code${attr}>`);
        continue;
      }
      if (kind === 'heading') {
        const level = Math.min(6, Math.max(1, block.level + headingOffset));
        out.push(`<h${level}>`, renderInline(text), `</h${level}>`);
        continue;
      }
      if (kind === 'hr') {
        out.push('<hr>');
        continue;
      }
      group = kind;
      if (kind === 'table') {
        out.push('<table><thead>', renderRow(block.cells, 'th'), '</thead><tbody>');
        continue;
      }
      out.push(`<${group}>`);
    } else if (group === 'p' || group === 'blockquote') {
      out.push('<br>');
    }
    if (group === 'table') {
      out.push(renderRow(block.cells, 'td'));
    } else if (group === 'ul' || group === 'ol') {
      out.push('<li>', renderInline(text), '</li>');
    } else {
      out.push(renderInline(text));
    }
  }
  closeGroup();
  if (truncated) out.push('<p class="markdown-truncated">内容过长，已截断。</p>');
  return { html: out.join(''), truncated, blocks, codeFences };
}

export function renderSafeMarkdownHtml(input, options) {
  return renderSafeMarkdown(input, options).html;
}
