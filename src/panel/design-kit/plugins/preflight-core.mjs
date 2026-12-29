const PLACEHOLDER = '[REDACTED]';
const CLOSERS = new Map([['"', '"'], ["'", "'"], ['`', '`'], ['“', '”'], ['‘', '’']]);
const MASKS = {
  assignment: '••••••••',
  credential: '••••••••',
  pemBlock: '•••…•••',
  path: '…/•••/…',
  slash: '••/••/…',
  entropy: '••••…••••',
  license: '•••',
  watch: '•••…',
};

// 所有区间都采用左闭右开的原文偏移。只在模块内部使用，报告不携带原文。
function quotedEnd(text, start, closer) {
  let i = start;
  while (i < text.length && text[i] !== closer && !/[\r\n]/.test(text[i])) {
    if (text[i] === '\\' && (text[i + 1] === closer || text[i + 1] === '\\')) i++;
    i++;
  }
  return i;
}

function assignments(text, add) {
  const names = /(?<![\w.-])([\w.-]+)["'`”’]?[\t ]*[:=：](?![=>])[\t ]*/g;
  const bare = /(?:bearer[\t ]+)?[^\s,;，；。"'`“”‘’]+/iy;
  let match;
  while ((match = names.exec(text))) {
    const name = match[1].replace(/([a-z\d])([A-Z])/g, '$1_$2');
    if (!/(?:key|token|secret|password)(?=$|[_.-])/i.test(name)) continue;
    const closer = CLOSERS.get(text[names.lastIndex]);
    const start = names.lastIndex + (closer ? 1 : 0);
    let end;
    if (closer) {
      end = quotedEnd(text, start, closer);
    } else {
      bare.lastIndex = start;
      if (!bare.test(text)) continue;
      end = bare.lastIndex;
    }
    names.lastIndex = end;
    if (end > start && text.slice(start, end) !== PLACEHOLDER) add(start, end, 'assignment');
  }
}

function credentials(text, add) {
  const header = /-{5}[ \t]*BEGIN[ \t]+(?:[\w-]+[ \t]+){0,3}PRIVATE[ \t]+KEY(?:[ \t]+BLOCK)?[ \t]*-{5}/gi;
  const footer = /-{5}[ \t]*END[ \t]+(?:[\w-]+[ \t]+){0,3}PRIVATE[ \t]+KEY(?:[ \t]+BLOCK)?[ \t]*-{5}/gi;
  let match;
  while ((match = header.exec(text))) {
    footer.lastIndex = header.lastIndex;
    // 缺失结束标记时保守地遮盖至文末，避免只替换头行而留下正文。
    const end = footer.test(text) ? footer.lastIndex : text.length;
    add(match.index, end, 'pemBlock');
    header.lastIndex = end;
  }

  const prefixed = /\b(?:[sr]k[-_]|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|npm_|hf_|A(?:KIA|SIA)|AIza)[\w.+/=-]{6,}/gi;
  const segments = /\bey[J][\w-]{3,}\.[\w-]+\.[\w-]+/g;
  for (const rule of [prefixed, segments]) {
    for (const item of text.matchAll(rule)) add(item.index, item.index + item[0].length, 'credential');
  }
  for (const item of text.matchAll(/\bbearer[ \t]+([\w.+/~=-]+)/gi)) {
    const end = item.index + item[0].length;
    add(end - item[1].length, end, 'credential');
  }
}

function homePaths(text, add) {
  const roots = /(?<![\w./\\-])(?:[a-z]:[\\/]+(?:users|documents and settings)[\\/]+|\/(?:users|home|root)\/|\/root(?=$|[\s"'`，。]))/gi;
  const tail = /[^\s"'`“”‘’<>|,;，；。！？、]+/y;
  const spacedFolder = /(?: [^\s\\/:"'`<>|,;，；。！？、]+){1,3}[\\/]/y;
  let root;
  while ((root = roots.exec(text))) {
    const start = root.index;
    if (root[0].toLowerCase() === '/root') {
      add(start, roots.lastIndex, 'path');
      continue;
    }
    const closer = CLOSERS.get(text[start - 1]);
    let end;
    if (closer) {
      end = quotedEnd(text, start, closer);
    } else {
      tail.lastIndex = roots.lastIndex;
      if (!tail.test(text)) continue;
      end = tail.lastIndex;
      // 兼容未加引号、用户目录名含空格的盘符路径。
      if (root[0][1] === ':') {
        spacedFolder.lastIndex = end;
        while (spacedFolder.test(text)) {
          tail.lastIndex = spacedFolder.lastIndex;
          end = tail.test(text) ? tail.lastIndex : spacedFolder.lastIndex;
          spacedFolder.lastIndex = end;
        }
      }
      while (end > roots.lastIndex && /[.)\]}）】]/.test(text[end - 1])) end--;
    }
    if (end > roots.lastIndex) add(start, end, 'path');
    roots.lastIndex = end;
  }
}

function editRanges(text) {
  const spans = [];
  const add = (start, end, type) => spans.push({ start, end, type });
  assignments(text, add);
  credentials(text, add);
  homePaths(text, add);
  spans.sort((a, b) => a.start - b.start || b.end - a.end);

  // 同一个值可能同时命中赋值、前缀和路径。只替换一次，覆盖整个交集及其两端。
  const edits = [];
  for (const span of spans) {
    const last = edits.at(-1);
    if (last && span.start < last.end) last.end = Math.max(last.end, span.end);
    else edits.push(span);
  }
  return edits;
}

function highEntropy(word) {
  const counts = new Map();
  for (const ch of word) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) {
    const p = n / word.length;
    bits -= p * Math.log2(p);
  }
  return bits >= 3.75;
}

function cleanWords(input) {
  const lines = Array.isArray(input) ? input.filter(item => typeof item === 'string').join('\n') : input;
  if (typeof lines !== 'string' || !lines) return [];
  // 先处理全文，避免把多行敏感块的正文拆成单独的词条保存。
  const entries = redact(lines).text.split(/\r\n?|\n/).map(line => line.trim());
  return [...new Set(entries.filter(word => word && !word.includes(PLACEHOLDER)))];
}

export function normalizeWordLists(options) {
  return { allowlist: cleanWords(options?.allowlist), watchWords: cleanWords(options?.watchWords) };
}

function reviewRules(options) {
  const { allowlist, watchWords } = normalizeWordLists(options);
  return { allowed: new Set(allowlist.map(word => word.toLowerCase())), watchWords };
}

// 放行仅在这两条复核规则内生效，绝不改写原稿或过滤脱敏区间。
function review(segment, offset, hits, { allowed, watchWords }) {
  if (!segment) return;
  const words = /(?<![\p{L}\p{N}_./-])[\p{L}\p{N}_.-]+(?:\/[\p{L}\p{N}_.-]+){3,}/gu;
  const copyleftCore = ['g', 'p', 'l'].join('');
  const licenses = new RegExp(`\\b([al]?${copyleftCore})(?:-?v?\\d+(?:\\.\\d+)*(?:-only|-or-later)?)?\\b`, 'gi');
  for (const item of segment.matchAll(words)) {
    if (!allowed.has(item[0].toLowerCase())) hits.push({ start: offset + item.index, type: 'slash' });
  }
  for (const item of segment.matchAll(licenses)) {
    if (allowed.has(item[0].toLowerCase()) || allowed.has(item[1].toLowerCase())) continue;
    hits.push({ start: offset + item.index, type: 'license' });
  }
  for (const item of segment.matchAll(/[!-~]{48,}/g)) {
    if (highEntropy(item[0])) hits.push({ start: offset + item.index, type: 'entropy' });
  }
  for (const word of watchWords) {
    let start = segment.indexOf(word);
    while (start !== -1) {
      hits.push({ start: offset + start, type: 'watch' });
      start = segment.indexOf(word, start + word.length);
    }
  }
}

function report(text, edits, rules) {
  const hits = [];
  let cursor = 0;
  for (const edit of edits) {
    review(text.slice(cursor, edit.start), cursor, hits, rules);
    hits.push(edit);
    cursor = edit.end;
  }
  review(text.slice(cursor), cursor, hits, rules);
  hits.sort((a, b) => a.start - b.start);

  let line = 1;
  const breaks = /\r\n?|\n/g;
  let next = breaks.exec(text);
  return hits.map(({ type, start }) => {
    while (next && next.index < start) {
      line++;
      next = breaks.exec(text);
    }
    return { type, line, masked: MASKS[type] };
  });
}

function replaceRanges(text, edits) {
  const parts = [];
  let cursor = 0;
  for (const { start, end } of edits) {
    parts.push(text.slice(cursor, start), PLACEHOLDER);
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return { text: parts.join(''), count: edits.length };
}

export function scanRisks(text, options) {
  return report(text, editRanges(text), reviewRules(options));
}

export function redact(text) {
  return replaceRanges(text, editRanges(text));
}

function measureGates(text, visible) {
  let chars = 0;
  let ascii = 0;
  for (const ch of text) {
    chars++;
    if (ch.codePointAt(0) < 128) ascii++;
  }
  const compact = visible.replace(/\s+/g, '');
  const secondRound = /第[2２二两]轮[^不无免跳。！？；]{0,16}实质性?验收/.test(compact);
  const forbid = /(?:严禁|禁止|不得|不要|不可|不允许|不能)[^。！？；关停]{0,14}(?:常驻|后台)[^。！？；]{0,10}(?:服务|进程)/;
  const close = /(?<!无需|不用|不要|禁止|严禁|不得|不)(?:关闭|停止|终止|清理|关停)[^。！？；]{0,10}临时[^。！？；]{0,8}(?:服务|进程)/;
  const closeAfter = /临时(?:服务|进程)(?:结束后|用后|使用后)?(?:必须|须|应|需|要)(?:及时|立即)?(?:关闭|停止|终止|清理|关停)/;
  return {
    secondRound,
    serviceGuard: forbid.test(compact) || close.test(compact) || closeAfter.test(compact),
    chars,
    tokens: chars - ascii + Math.ceil(ascii / 4),
  };
}

export function checkGates(text) {
  return measureGates(text, redact(text).text);
}

export function buildSafetySuffix() {
  return [
    '【执行约束】',
    '第 2 轮必须进行实质验收，逐项核对交付物并给出可复核的结果。',
    '严禁启动常驻后台服务，结束前须关闭所有临时服务并确认已退出。',
    '仅使用完成任务所需的信息，输出前请遮盖隐私内容。',
  ].join('\n');
}

function inspect(text, rules) {
  const edits = editRanges(text);
  const preview = replaceRanges(text, edits);
  return { findings: report(text, edits, rules), gates: measureGates(text, preview.text), preview };
}

export function preflight(text, options) {
  return inspect(text, reviewRules(options));
}

// 第二稿本身必须给出可执行的检查动作和核对目标。轮次标题、客套词和掩码不计长度。
function substantive(text) {
  const body = text.replaceAll(PLACEHOLDER, '').replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/第[2２二两]轮|好的|收到|继续|谢谢|辛苦了|没问题|明白了|请吧/gu, '');
  if (Array.from(body).length < 8) return false;
  const action = /验收|核对|检查|核查|复核|校验|验证|测试|实测|复测|回归|复查|审查|对照|比对|确认|复现|test|verify|check/i;
  const target = /逐[条项个]|需求|要求|交付|功能|单测|用例|结果|报告|结论|证据|输出|清单|文件|代码|模块|边界|异常|接口|兼容|通过|失败|问题|缺陷|修复|风险|覆盖|残留|行为|标准|预期|指标|流程|性能|日志|命令|断言|截图|results?|coverage|tests?/i;
  const positive = body.replace(/(?:无需|不用|不要|不需要|跳过|不必|不做|不再|禁止|不)(?:进行)?(?:实质性?)?(?:验收|核对|检查|复核|验证|测试|确认)/g, '');
  return action.test(positive) && target.test(positive);
}

export function preflightPair(firstText, secondText, options) {
  const rules = reviewRules(options);
  const first = inspect(firstText, rules);
  const second = inspect(secondText, rules);
  const findings = [
    ...first.findings.map(hit => ({ ...hit, stage: 1 })),
    ...second.findings.map(hit => ({ ...hit, stage: 2 })),
  ];
  const gates = {
    secondRound: substantive(second.preview.text),
    serviceGuard: first.gates.serviceGuard || second.gates.serviceGuard,
    chars: first.gates.chars + second.gates.chars,
    tokens: first.gates.tokens + second.gates.tokens,
  };
  const preview = {
    first: first.preview.text, second: second.preview.text,
    count: first.preview.count + second.preview.count,
  };
  const totalRisks = findings.length;
  // 摘要只拼接计数和固定结论，不插入稿件、匹配片段或词表。
  const summary = [
    '双阶段预检摘要',
    `总风险 ${totalRisks} 项 · 已脱敏 ${preview.count} 处 · 需复核 ${totalRisks - preview.count} 项`,
    `第 1 轮派发：${first.findings.length} 项风险`,
    `第 2 轮验收：${second.findings.length} 项风险`,
    `第 2 轮实质验收：${gates.secondRound ? '通过' : '未通过，请补充验收动作和目标'}`,
    `防常驻后台提醒：${gates.serviceGuard ? '已包含' : '待补充'}`,
    `合计 ${gates.chars} 字符 · 约 ${gates.tokens} Token`,
  ].join('\n');
  return { findings, totalRisks, gates, preview, summary };
}
