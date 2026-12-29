export const DEFAULT_BUDGET = 4000;
export const MAX_IMPORT_FRAGMENTS = 30;
export const WEIGHTS = Object.freeze(["高", "中", "低"]);
export const STATUS_LABELS = Object.freeze({
  empty: "待输入", disabled: "已停用", filtered: "已过滤",
  included: "已装入", budget: "超预算跳过",
});
export const DEFAULT_RULES = Object.freeze({
  collapseBlankLines: true,
  trimTrailingSpaces: true,
  dedupeParagraphs: true,
  removeDividers: true,
});

const asText = value => typeof value === "string" ? value : "";

function normalizeBudget(value) {
  const n = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : DEFAULT_BUDGET;
}

function normalizeRules(value) {
  const rules = { ...DEFAULT_RULES };
  for (const key of Object.keys(rules)) {
    if (typeof value?.[key] === "boolean") rules[key] = value[key];
  }
  return rules;
}

export function createFragment(value) {
  return {
    title: asText(value?.title).replace(/[\r\n]+/g, " ").trim(),
    text: asText(value?.text),
    weight: WEIGHTS.includes(value?.weight) ? value.weight : "中",
    enabled: value?.enabled !== false,
  };
}

export function createState(value) {
  return {
    budget: normalizeBudget(value?.budget),
    rules: normalizeRules(value?.rules),
    fragments: Array.isArray(value?.fragments) ? value.fragments.map(createFragment) : [createFragment()],
  };
}

// ASCII 单词按四字符一组估算；中日韩文字、标点、换行各计一份。
// 普通单空格免费，较长的水平空白按额外长度折算。
export function estimateTokens(text) {
  if (typeof text !== "string" || !/\S/u.test(text)) return 0;
  let count = 0;
  for (const [unit, word, space] of text.matchAll(/([A-Za-z0-9_]+)|([ \t]+)|\n|[^\sA-Za-z0-9_]+/gu)) {
    if (word) count += Math.ceil(unit.length / 4);
    else if (space) count += Math.ceil((unit.length - 1) / 4);
    else for (const point of unit) count++;
  }
  return count;
}

export function savingsPercent(before, after) {
  if (before <= 0 || after >= before) return 0;
  return Math.min(100, Math.round((before - after) * 1000 / before) / 10);
}

const divider = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const fenceStart = /^( {0,3}(?:> {0,3})*)((?:[-+*]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,})(.*)$/;
const fenceEnd = /^( {0,3}(?:> {0,3})*)(`{3,}|~{3,})[ \t]*$/;

// 导入和清理共用同一套围栏状态。保留行偏移，拆分时直接切取原文。
function* markdownLines(source) {
  let fence = null;
  let indented = false;
  for (const match of source.matchAll(/([^\r\n]*)(\r\n?|\n|$)/g)) {
    const [whole, raw, eol] = match;
    if (!whole) continue;
    const blank = !/\S/u.test(raw);
    let code = true;
    if (fence) {
      const end = fenceEnd.exec(raw);
      if (end && end[2][0] === fence.mark[0] && end[2].length >= fence.mark.length &&
          end[1].split(">").length === fence.prefix.split(">").length) fence = null;
    } else {
      const start = fenceStart.exec(raw);
      if (start && !(start[3][0] === "`" && start[4].includes("`"))) {
        indented = false;
        fence = { prefix: start[1] + " ".repeat(start[2]?.length ?? 0), mark: start[3] };
      } else {
        if (!blank) indented = /^(?: {4}| {0,3}\t)/.test(raw);
        code = indented;
      }
    }
    yield { whole, raw, eol, index: match.index, blank, code, fence };
  }
}

export function splitMarkdown(value) {
  const source = asText(value);
  const fragments = [];
  let title = "";
  let start = -1;
  let end = 0;

  function finish() {
    if (start < 0) return;
    fragments.push(createFragment({ title, text: source.slice(start, end) }));
    start = -1;
  }

  for (const { raw, whole, index, code, blank, fence } of markdownLines(source)) {
    const heading = !code && /^ {0,3}#{2,3}(?:[ \t]+(.*)|$)/.exec(raw);
    if (heading || (!code && /^ {0,3}-{3,}[ \t]*$/.test(raw))) {
      // 达到上限后只切一次剩余原文，后面的标题和正文都留在末段。
      if (start >= 0 && fragments.length === MAX_IMPORT_FRAGMENTS - 1) {
        end = source.length;
        break;
      }
      finish();
      title = heading ? (heading[1] ?? "").trimEnd().replace(/[ \t]#+$/, "") : "";
      continue;
    }
    if (blank && !code) continue;
    if (start < 0) start = index;
    end = index + (fence ? whole.length : raw.length);
  }
  finish();
  return fragments;
}

// 每个片段有独立的候选集合。只有预算允许装入时，调用方才提交这些段落。
function clean(source, rules, seen) {
  const additions = new Set();
  const output = [];
  let paragraph = [];
  let gaps = [];
  let fence = null;
  let lastWasCode = false;

  function emit(block, code) {
    if (gaps.length && (output.length || !rules.collapseBlankLines)) output.push(gaps.join(""));
    gaps = [];
    output.push(block);
    lastWasCode = code;
  }

  function flushParagraph() {
    if (!paragraph.length) return;
    const block = paragraph.join("");
    paragraph = [];
    if (rules.dedupeParagraphs) {
      const key = block.replace(/(?:\r\n?|\n)$/, "");
      if (seen.has(key) || additions.has(key)) return;
      additions.add(key);
    }
    emit(block, false);
  }

  // 将原始行（连同换行符）直接送往输出，代码不参与任何文本规则。
  for (const entry of markdownLines(source)) {
    const { whole, raw, eol, blank, code } = entry;
    fence = entry.fence;
    if (code) {
      flushParagraph();
      emit(whole, true);
      continue;
    }
    const line = rules.trimTrailingSpaces ? raw.replace(/(?<![ \t])[ \t]+$/, "") : raw;
    if (blank) {
      flushParagraph();
      if (!rules.collapseBlankLines || !gaps.length) gaps.push(line + eol);
    } else if (rules.removeDividers && divider.test(line)) {
      flushParagraph();
    } else {
      paragraph.push(line + eol);
    }
  }
  flushParagraph();
  if (!rules.collapseBlankLines) output.push(gaps.join(""));
  let text = output.join("");
  if (!lastWasCode && !/[\r\n]$/.test(source)) text = text.replace(/(?:\r\n?|\n)$/, "");
  // 未闭合的围栏只在打包边界补齐，防止下一片段的标题落入代码块。
  const closing = fence ? (/[\r\n]$/.test(source) ? "" : "\n") + fence.prefix + fence.mark : "";
  return { text, additions, closing };
}

export function slimText(text, rules) {
  return clean(asText(text), normalizeRules(rules), new Set()).text;
}

export function packFragments(fragments, budget = DEFAULT_BUDGET, rules) {
  const limit = normalizeBudget(budget);
  const options = normalizeRules(rules);
  const inputs = Array.isArray(fragments) ? fragments.map(createFragment) : [];
  const items = inputs.map(({ title, weight, enabled }, index) => ({
    index, title: title || `片段 ${index + 1}`, weight,
    status: enabled ? "empty" : "disabled", tokens: 0,
  }));
  const ordered = items.slice().sort((a, b) => WEIGHTS.indexOf(a.weight) - WEIGHTS.indexOf(b.weight));
  const seen = new Set();
  const sections = [];
  const included = [];
  const skipped = [];
  let beforeTokens = 0;
  let afterTokens = 0;

  for (const item of ordered) {
    const { text, enabled } = inputs[item.index];
    if (!enabled || !/\S/u.test(text)) continue;
    const heading = `## ${item.title}\n\n`;
    const cleaned = clean(text, options, seen);
    const rawTokens = estimateTokens(heading + text + cleaned.closing);
    beforeTokens += (beforeTokens ? 2 : 0) + rawTokens;
    if (!/\S/u.test(cleaned.text)) {
      item.status = "filtered";
      continue;
    }
    const section = heading + cleaned.text + cleaned.closing;
    item.tokens = cleaned.text === text ? rawTokens : estimateTokens(section);
    // 两个换行也是打包成本。片段不可拆分，放不下时继续尝试后面的片段。
    const next = afterTokens + (sections.length ? 2 : 0) + item.tokens;
    if (next > limit) {
      item.status = "budget";
      skipped.push(item);
      continue;
    }
    item.status = "included";
    included.push(item);
    sections.push(section);
    afterTokens = next;
    for (const key of cleaned.additions) seen.add(key);
  }
  return {
    markdown: sections.join("\n\n"), items, included, skipped,
    beforeTokens, afterTokens, savedPercent: savingsPercent(beforeTokens, afterTokens),
  };
}

export function buildSummary({ beforeTokens, afterTokens, savedPercent, items, included, skipped }) {
  const lines = [
    "# 瘦身摘要",
    `Token：瘦身前 ${beforeTokens} · 瘦身后 ${afterTokens} · 节省 ${savedPercent}%`,
    `已装入 ${included.length} · 超预算跳过 ${skipped.length}`,
    "",
  ];
  for (const { title, weight, status } of items) {
    const label = STATUS_LABELS[status];
    const outcome = status === "included" || status === "budget" ? label : `跳过（${label}）`;
    lines.push(`- [${weight}] ${title} · ${outcome}`);
  }
  return lines.join("\n");
}
