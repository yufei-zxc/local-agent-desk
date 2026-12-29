import {
  MAX_IMPORT_FRAGMENTS, STATUS_LABELS, WEIGHTS,
  buildSummary, createFragment, createState, packFragments, splitMarkdown,
} from "./slimmer-core.mjs";
import { drawerStyles } from "./slimmer-styles.mjs";

const ruleLabels = {
  collapseBlankLines: "压缩连续空行",
  trimTrailingSpaces: "去除行尾空格",
  dedupeParagraphs: "合并重复段落",
  removeDividers: "移除装饰分割线",
};
const presets = [2000, 4000, 8000, 16000];
const number = new Intl.NumberFormat("zh-CN");
const hint = "本地估算 · 节省比例含去噪、去重与预算裁剪";

// 同步存储即时写入；异步存储串行写入，期间只保留最新的完整快照。
function makeWriter(storage, failed) {
  let busy = false;
  let pending;
  function flush() {
    const snapshot = pending;
    pending = undefined;
    try {
      const result = storage.write(snapshot);
      if (typeof result?.then !== "function") return;
      busy = true;
      Promise.resolve(result).catch(failed).then(() => {
        busy = false;
        if (pending) flush();
      });
    } catch {
      failed();
    }
  }
  function save(state) {
    if (typeof storage?.write !== "function") return;
    pending = createState(state);
    if (!busy) flush();
  }
  return { save, cancelPending() { pending = undefined; } };
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const listeners = [];
  const rowListeners = [];
  let disposed = false;

  function node(tag, className = "", text) {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function label(el, name) {
    el.setAttribute("aria-label", name);
    return el;
  }
  function icon(name) {
    const mark = node("span", `cs-icon cs-${name}`);
    mark.setAttribute("aria-hidden", "true");
    return mark;
  }
  function button(className, name) {
    const el = label(node("button", `btn ${className}`), name);
    el.type = "button";
    return el;
  }
  function listen(el, type, handler, bucket = listeners) {
    el.addEventListener(type, handler);
    bucket.push(() => el.removeEventListener(type, handler));
  }
  function clear(bucket) {
    for (const off of bucket.splice(0)) off();
  }

  const drawer = label(node("section", "cs-drawer"), "上下文 Token 减肥");
  const style = node("style", "", drawerStyles);
  const content = node("div", "cs-content");
  const status = node("div", "muted cs-feedback", hint);
  status.setAttribute("role", "status");
  drawer.append(style, content);
  root.append(drawer);

  function notify(message) {
    if (disposed) return;
    status.textContent = message;
    try {
      Promise.resolve(api?.toast?.(message)).catch(() => {});
    } catch {
      // 抽屉内的状态栏也提供反馈。
    }
  }
  const writer = makeWriter(api?.storage, () => notify("保存失败，本次编辑仍在抽屉中。"));

  function render(saved) {
    if (disposed) return;
    const state = createState(saved);
    let active = 0;
    let rows = [];
    let pack;
    let copying = false;

    const header = node("header", "between cs-header");
    const name = node("h2");
    name.append(icon("emblem"), "上下文 Token 减肥");
    header.append(name, node("span", "cs-local", "纯本地"));

    const dashboard = node("div", "cs-dashboard");
    const stats = node("div", "cs-stats");
    function metric(caption) {
      const cell = node("div");
      const value = node("strong");
      cell.append(node("span", "muted", caption), value);
      stats.append(cell);
      return value;
    }
    const before = metric("瘦身前");
    const after = metric("瘦身后");
    const saving = metric("节省比例");
    const meter = label(node("progress", "cs-meter"), "预算使用量");
    const usage = node("div", "between cs-usage");
    const tally = node("span");
    tally.setAttribute("role", "status");
    const remaining = node("span", "muted");
    usage.append(tally, remaining);
    const budgetLine = node("div", "between cs-budget");
    const shortcuts = label(node("div", "cs-presets"), "快捷预算");
    shortcuts.setAttribute("role", "group");
    const chips = presets.map(limit => {
      const name = `${limit / 1000}K`;
      const chip = button("btn-small cs-chip", name);
      chip.textContent = name;
      listen(chip, "click", () => {
        state.budget = limit;
        budget.value = String(limit);
        changed();
      });
      shortcuts.append(chip);
      return chip;
    });
    const budgetLabel = node("label", "field", "Token 上限");
    const budget = label(node("input", "control"), "Token 上限");
    budget.type = "number";
    budget.min = "0";
    budget.step = "1";
    budget.inputMode = "numeric";
    budget.value = String(state.budget);
    budgetLabel.append(budget);
    budgetLine.append(shortcuts, budgetLabel);
    dashboard.append(stats, meter, usage, budgetLine);

    const importer = node("details", "result cs-import");
    const importBar = node("summary", "between");
    importBar.append(node("strong", "", "长文拆分导入"), node("span", "muted", "Markdown"), icon("chevron"));
    const draft = label(node("textarea", "control"), "导入 Markdown");
    draft.spellcheck = false;
    draft.autocomplete = "off";
    draft.placeholder = "粘贴长文，按 ##、### 标题或独立的 --- 拆分…";
    const importNote = node("p", "muted", `围栏内不拆分 · 最多 ${MAX_IMPORT_FRAGMENTS} 段，超出内容并入末段`);
    const importActions = node("div", "cs-actions");
    const append = button("btn-small btn-secondary", "拆分并追加");
    append.textContent = "拆分并追加";
    const replace = button("btn-small cs-replace", "替换当前列表");
    replace.textContent = "替换当前列表";
    importActions.append(append, replace);
    importer.append(importBar, draft, importNote, importActions);

    const fragmentSection = node("section");
    const bar = node("div", "between cs-bar");
    const count = node("span", "cs-count");
    const heading = node("h3", "", "上下文片段");
    heading.append(count);
    const add = button("btn-secondary btn-small", "添加片段");
    add.append(icon("plus"), "添加片段");
    bar.append(heading, add);
    const list = node("div", "cs-list");
    fragmentSection.append(bar, list);

    const ruleSection = node("section", "cs-rules");
    const rulesBar = node("div", "between cs-bar");
    rulesBar.append(node("h3", "", "瘦身规则"), node("span", "muted", "自动保护代码块"));
    const checks = node("div", "cs-checks");
    for (const [key, caption] of Object.entries(ruleLabels)) {
      const field = node("label", "field");
      const check = label(node("input"), caption);
      check.type = "checkbox";
      check.checked = state.rules[key];
      listen(check, "change", () => {
        state.rules[key] = check.checked;
        changed();
      });
      field.append(check, caption);
      checks.append(field);
    }
    ruleSection.append(rulesBar, checks);

    const result = node("details", "result");
    const summary = node("summary", "between");
    const previewSize = node("span", "muted");
    summary.append(node("strong", "", "打包预览"), previewSize, icon("chevron"));
    const preview = label(node("textarea", "control"), "Markdown 预览");
    preview.readOnly = true;
    preview.spellcheck = false;
    preview.placeholder = "装入的片段将在这里显示";
    result.append(summary, preview);
    const footer = node("footer");
    const actions = node("div", "cs-actions");
    const copy = button("btn-primary", "生成并复制 Markdown");
    copy.append(icon("copy"), "生成并复制 Markdown");
    const copySummary = button("btn-secondary", "复制瘦身摘要");
    copySummary.textContent = "复制瘦身摘要";
    const manualSummary = label(node("textarea", "control cs-manual"), "瘦身摘要");
    manualSummary.readOnly = true;
    manualSummary.hidden = true;
    manualSummary.spellcheck = false;
    actions.append(copy, copySummary);
    footer.append(actions, manualSummary, status);

    function refreshRows() {
      const previous = new Map();
      for (const item of pack.items) {
        const row = rows[item.index];
        row.previous = previous.get(item.weight);
        row.next = undefined;
        row.up.disabled = row.previous === undefined;
        row.down.disabled = true;
        if (row.previous !== undefined) {
          rows[row.previous].next = item.index;
          rows[row.previous].down.disabled = false;
        }
        previous.set(item.weight, item.index);
        const expanded = item.index === active;
        row.editor.hidden = !expanded;
        row.fold.setAttribute("aria-expanded", String(expanded));
        row.caption.textContent = expanded ? item.title : `${item.weight} · ${item.title}`;
        row.badge.className = `cs-badge cs-${item.status}`;
        row.badge.textContent = STATUS_LABELS[item.status] + (item.tokens ? ` · ${number.format(item.tokens)}` : "");
      }
    }

    function refreshCopyButtons() {
      copy.disabled = copying || !pack.markdown;
      copySummary.disabled = copying || !pack.items.some(item => item.status !== "empty");
    }

    function refresh() {
      pack = packFragments(state.fragments, state.budget, state.rules);
      before.textContent = number.format(pack.beforeTokens);
      after.textContent = number.format(pack.afterTokens);
      saving.textContent = `${pack.savedPercent}%`;
      meter.max = state.budget || 1;
      meter.value = pack.afterTokens;
      remaining.textContent = `剩余 ${number.format(state.budget - pack.afterTokens)} Token`;
      chips.forEach((chip, i) => chip.setAttribute("aria-pressed", String(presets[i] === state.budget)));
      count.textContent = String(rows.length);
      refreshRows();
      const skipped = pack.skipped.length;
      tally.textContent = `已装入 ${pack.included.length} · ${skipped ? "超预算跳过" : "超预算"} ${skipped}`;
      previewSize.textContent = `${number.format(pack.afterTokens)} Token`;
      preview.value = pack.markdown;
      manualSummary.hidden = true;
      manualSummary.value = "";
      refreshCopyButtons();
    }

    function changed(message) {
      if (message) notify(message);
      else status.textContent = hint;
      refresh();
      writer.save(state);
    }

    function buildRow(fragment, index) {
      const id = `片段 ${index + 1}`;
      const card = node("article", "cs-card");
      const top = node("div", "between cs-row");
      const fold = button("cs-fold", `展开或收起${id}`);
      const caption = node("strong");
      fold.append(icon("chevron"), caption);
      const badge = node("span", "cs-badge");
      const moves = node("div", "cs-moves");
      const up = button("btn-small cs-up", `上移${id}`);
      const down = button("btn-small cs-down", `下移${id}`);
      up.title = "上移至前一个同权重位置";
      down.title = "下移至后一个同权重位置";
      up.append(icon("chevron"));
      down.append(icon("chevron"));
      moves.append(up, down);
      const enabled = label(node("input", "cs-switch"), `启用${id}`);
      enabled.type = "checkbox";
      enabled.setAttribute("role", "switch");
      enabled.checked = fragment.enabled;
      enabled.title = "启用或停用";
      const remove = button("btn-small cs-remove", `删除${id}`);
      remove.title = "删除片段";
      remove.append(icon("cross"));
      top.append(fold, badge, moves, enabled, remove);

      const editor = node("div", "field cs-editor");
      const title = label(node("input", "control"), `${id}标题`);
      title.type = "text";
      title.placeholder = "片段标题（选填）";
      title.autocomplete = "off";
      title.spellcheck = false;
      title.value = fragment.title;
      const weight = label(node("select", "control"), `${id}权重`);
      for (const level of WEIGHTS) {
        const option = node("option", "", `${level}权重`);
        option.value = level;
        weight.append(option);
      }
      weight.value = fragment.weight;
      const body = label(node("textarea", "control"), `${id}正文`);
      body.placeholder = "粘贴需求、文档或代码…";
      body.spellcheck = false;
      body.autocomplete = "off";
      body.value = fragment.text;
      editor.append(title, weight, body);
      card.append(top, editor);
      list.append(card);

      listen(fold, "click", () => {
        active = active === index ? -1 : index;
        refreshRows();
      }, rowListeners);
      function move(target) {
        if (target === undefined) return;
        const fragments = state.fragments;
        [fragments[index], fragments[target]] = [fragments[target], fragments[index]];
        if (active === index) active = target;
        else if (active === target) active = index;
        rebuild();
        changed();
        rows[target].fold.focus();
      }
      listen(up, "click", () => move(rows[index].previous), rowListeners);
      listen(down, "click", () => move(rows[index].next), rowListeners);
      listen(remove, "click", () => {
        state.fragments.splice(index, 1);
        if (active > index || active === state.fragments.length) active--;
        rebuild();
        changed();
        (rows[index]?.fold ?? rows.at(-1)?.fold ?? add).focus();
      }, rowListeners);
      for (const [el, type, key] of [[title, "input", "title"], [body, "input", "text"],
        [weight, "change", "weight"], [enabled, "change", "enabled"]]) {
        listen(el, type, () => {
          fragment[key] = el === enabled ? el.checked : el.value;
          changed();
        }, rowListeners);
      }
      return { fold, caption, badge, editor, title, up, down };
    }

    function rebuild() {
      clear(rowListeners);
      list.replaceChildren();
      rows = state.fragments.map(buildRow);
      if (!rows.length) list.append(node("p", "muted", "添加片段，开始打包上下文。"));
    }

    function importDraft(replacing) {
      const parts = splitMarkdown(draft.value);
      if (!parts.length) {
        notify("请粘贴含正文的 Markdown 文档。");
        draft.focus();
        return;
      }
      const [first] = state.fragments;
      const placeholder = state.fragments.length === 1 && !first.text && !first.title &&
        first.enabled && first.weight === "中";
      if (replacing || placeholder) state.fragments = [];
      active = state.fragments.length;
      state.fragments.push(...parts);
      draft.value = "";
      importer.open = false;
      rebuild();
      changed(`已${replacing ? "替换列表，导入" : "追加"} ${parts.length} 个片段。`);
      rows[active].fold.focus();
    }
    listen(append, "click", () => importDraft(false));
    listen(replace, "click", () => importDraft(true));
    listen(add, "click", () => {
      active = state.fragments.length;
      state.fragments.push(createFragment());
      rebuild();
      changed();
      rows[active].title.focus();
    });
    listen(budget, "input", () => {
      state.budget = Math.max(0, Math.floor(Number(budget.value) || 0));
      changed();
    });
    listen(budget, "change", () => { budget.value = String(state.budget); });
    async function copyText(summaryOnly) {
      if (copying) return;
      const text = summaryOnly ? buildSummary(pack) : pack.markdown;
      if (!text) return;
      copying = true;
      refreshCopyButtons();
      manualSummary.hidden = true;
      try {
        if (typeof api?.copy === "function") {
          if (await api.copy(text) === false) throw new Error();
        } else {
          await doc.defaultView.navigator.clipboard.writeText(text);
        }
        notify(summaryOnly ? "已复制瘦身摘要。" : "已复制 Markdown 上下文包。");
      } catch {
        if (disposed) return;
        const field = summaryOnly ? manualSummary : preview;
        if (summaryOnly) {
          manualSummary.value = text;
          manualSummary.hidden = false;
        } else {
          result.open = true;
        }
        field.focus();
        field.select();
        notify(`已选中${summaryOnly ? "摘要" : "预览"}，请手动复制。`);
      } finally {
        copying = false;
        if (!disposed) refreshCopyButtons();
      }
    }
    listen(copy, "click", () => copyText(false));
    listen(copySummary, "click", () => copyText(true));

    content.replaceChildren(header, dashboard, importer, fragmentSection, ruleSection, result, footer);
    rebuild();
    refresh();
  }

  function readFailed() {
    render();
    notify("无法恢复本地记录，已打开空白片段。");
  }
  const fallback = createState();
  let saved;
  try {
    saved = api?.storage?.read?.(fallback) ?? fallback;
  } catch {
    readFailed();
  }
  if (typeof saved?.then === "function") {
    content.textContent = "正在恢复本地片段…";
    Promise.resolve(saved).then(render, readFailed);
  } else if (saved !== undefined) {
    render(saved);
  }

  return function dispose() {
    if (disposed) return;
    disposed = true;
    writer.cancelPending();
    clear(rowListeners);
    clear(listeners);
    drawer.remove();
  };
}
