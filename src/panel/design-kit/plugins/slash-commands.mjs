import {
  HISTORY_LIMIT, MAX_CUSTOM_COMMANDS, addCommand, clearHistory, createState, deleteCommand,
  exportCommands, extractVariables, importCommands, listCommands, missingVariables,
  parseVariables, recordUsage, renderTemplate, updateCommand,
} from "./commands-core.mjs";
import { styles } from "./commands-styles.mjs";

const paths = {
  brand: "M9 4H5L2 12l3 8h4m6-16h4l3 8-3 8h-4M15 3 9 21",
  plus: "M12 5v14M5 12h14",
  search: "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15.5 15.5 21 21",
  down: "m6 9 6 6 6-6",
  arrow: "m9 6 6 6-6 6",
  library: "m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5",
  "/验收": "m12 2 8 3v6q0 7-8 11-8-4-8-11V5ZM8 11l3 3 5-5",
  "/交接": "M13 21H5V3h10l4 4v4M14 3v5h5M11 16h11m-4-4 4 4-4 4M8 8h2",
  "/群聊": "M3 4h14v11H9l-5 4v-4H3ZM8 9h4M20 9h1v12l-5-3h-4",
  "/复盘": "M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v6l4 2",
  "/排错": "M2 12h5l3-8 4 16 3-8h5",
  custom: "M5 4h14v17l-7-5-7 5ZM9 9h6",
  edit: "m4 16 13-13 4 4L8 20l-5 1ZM14 6l4 4",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  preview: "M8 4H3v16h5M16 4h5v16h-5M8 9h8m-8 5h5",
  reset: "M4 4v6h6M4 10a8 8 0 1 1 1 7",
  copy: "M9 9h12v12H9zM15 6V3H3v12h3",
  export: "M12 15V3M7 8l5-5 5 5M4 14v6h16v-6",
  import: "M12 3v12M7 10l5 5 5-5M4 14v6h16v-6",
  check: "m4 12 5 5L20 6",
};

// Each replaceable part of the drawer owns the listeners on its nodes.
function listeners() {
  const cleanup = [];
  return {
    on(node, event, handler) {
      node.addEventListener(event, handler);
      cleanup.push(() => node.removeEventListener(event, handler));
    },
    clear() {
      for (const remove of cleanup.splice(0)) remove();
    },
  };
}

export function mount(root, api) {
  const doc = root.ownerDocument ?? document;
  const base = listeners();
  const rows = listeners();
  const details = listeners();
  const drafts = new Map();
  const storage = api?.storage;
  let canWrite = typeof storage?.write === "function";
  let disposed = false;
  let state;
  let displayed;
  let editing;
  let copying;
  let refreshDetail = () => {};

  function el(tag, className, ...content) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    node.append(...content);
    return node;
  }

  function icon(key) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(svgNS, "svg");
    const path = doc.createElementNS(svgNS, "path");
    path.setAttribute("d", paths[key]);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.append(path);
    return svg;
  }

  function button(label, symbol, kind = "btn-secondary") {
    const node = el("button", `btn ${kind}`, label);
    node.type = "button";
    if (symbol) node.prepend(icon(symbol));
    return node;
  }

  function input(placeholder) {
    const node = el("input", "control");
    node.type = "text";
    node.autocomplete = "off";
    node.placeholder = placeholder;
    return node;
  }

  function field(label, control) {
    return el("label", "field", el("span", "sc-label", label), control);
  }

  const style = el("style", "", styles);
  const drawer = el("section", "sc-drawer", style, el("div", "muted", "正在载入指令…"));
  drawer.setAttribute("aria-label", "快捷斜杠指令");
  root.append(drawer);

  const notice = el("div", "sc-notice");
  notice.setAttribute("role", "status");
  notice.hidden = true;

  function notify(message) {
    if (disposed) return;
    function showNotice() {
      if (disposed) return;
      notice.textContent = message;
      notice.hidden = false;
    }
    if (typeof api?.toast !== "function") return showNotice();
    try {
      Promise.resolve(api.toast(message)).catch(showNotice);
    } catch {
      showNotice();
    }
  }

  // Serialize asynchronous saves, coalescing pending changes into the latest snapshot.
  let writing = false;
  let pending;
  async function commit(next) {
    state = next;
    if (!canWrite) return;
    pending = next;
    if (writing) return;
    writing = true;
    while (pending && !disposed) {
      const snapshot = pending;
      pending = undefined;
      try {
        const result = storage.write(snapshot);
        if ((result?.then ? await result : result) === false) throw new Error();
      } catch {
        notify("保存失败，当前更改暂存在本次会话中。");
      }
    }
    writing = false;
  }

  const title = el("h2", "sc-title", "快捷斜杠指令");
  const create = button("新建", "plus", "btn-secondary btn-small sc-new");
  const header = el("header", "between sc-header",
    el("div", "sc-line", el("span", "sc-brand", icon("brand")), title), create);
  const search = input("搜索指令或模板内容");
  search.type = "search";
  search.setAttribute("aria-label", "搜索指令");
  const group = el("select", "control");
  group.setAttribute("aria-label", "按分组筛选");
  const filters = el("div", "sc-filters",
    el("div", "sc-search", icon("search"), search), el("div", "sc-group", group, icon("down")));
  const total = el("span", "sc-total");
  const sort = el("input", "sc-switch");
  sort.type = "checkbox";
  sort.setAttribute("role", "switch");
  const toolbar = el("div", "between sc-toolbar",
    el("span", "sc-line", icon("library"), "指令库", total),
    el("label", "sc-sort", "常用置顶", sort));
  const list = el("div", "sc-list");
  const detail = el("section", "sc-detail");
  const library = el("div", "sc-library", filters, toolbar, list, detail);

  const showExport = button("导出自定义", "export", "btn-secondary btn-small");
  const showImport = button("导入 JSON", "import", "btn-secondary btn-small");
  const output = el("textarea", "control sc-json sc-export");
  output.readOnly = true;
  output.spellcheck = false;
  const copyJSON = button("复制 JSON", "copy", "btn-secondary btn-small");
  const exportPanel = el("div", "sc-panel", field("自定义指令 JSON", output),
    el("div", "between", el("span", "muted", "仅含指令名、分组与模板"), copyJSON));
  const source = el("textarea", "control sc-json sc-import");
  source.spellcheck = false;
  source.placeholder = '[{"name":"/摘要","template":"概括 {{内容}}"}]';
  const strategy = el("select", "control sc-strategy");
  strategy.setAttribute("aria-label", "重名策略");
  for (const [value, label] of [["skip", "跳过重名"], ["overwrite", "覆盖重名"]]) {
    const option = el("option", "", label);
    option.value = value;
    strategy.append(option);
  }
  strategy.value = "skip";
  const applyImport = button("确认导入", "check", "btn-primary");
  const report = el("div", "sc-report");
  report.setAttribute("role", "status");
  const importPanel = el("div", "sc-panel", field("粘贴指令 JSON 数组", source),
    el("div", "sc-actions", strategy, applyImport), report);
  const panels = [[showExport, exportPanel], [showImport, importPanel]];
  library.append(el("div", "sc-transfer", el("div", "sc-actions", showExport, showImport), exportPanel, importPanel));

  for (const [toggle, panel] of panels) {
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    base.on(toggle, "click", () => {
      const open = panel.hidden;
      for (const [other, target] of panels) {
        target.hidden = !open || target !== panel;
        other.setAttribute("aria-expanded", String(!target.hidden));
      }
      if (!open) return;
      if (panel === exportPanel) {
        output.value = exportCommands(state);
        output.focus();
        output.select();
      } else {
        source.focus();
      }
    });
  }

  base.on(copyJSON, "click", async () => {
    copyJSON.disabled = true;
    let copied = false;
    try {
      copied = typeof api?.copy === "function" && (await api.copy(output.value)) !== false;
    } catch {
      copied = false;
    }
    if (disposed) return;
    copyJSON.disabled = false;
    if (exportPanel.hidden || library.hidden) return;
    if (!copied) {
      output.focus();
      output.select();
    }
    notify(copied ? "已复制自定义指令 JSON" : "请手动复制已选中的 JSON。");
  });

  base.on(source, "input", () => { report.textContent = ""; });
  base.on(applyImport, "click", () => {
    const result = importCommands(state, source.value, strategy.value);
    const { success, skipped, rejected, reasons } = result;
    report.textContent = `成功 ${success} · 跳过 ${skipped} · 拒绝 ${rejected}`;
    if (reasons.length) report.append(el("p", "sc-error", reasons.join(" ")));
    if (!success) return;
    for (const command of state.custom) {
      if (!result.state.custom.includes(command)) drafts.delete(command.name);
    }
    commit(result.state);
    resetFilters();
  });

  function resetFilters() {
    if (!exportPanel.hidden) output.value = exportCommands(state);
    search.value = "";
    const groups = new Set(listCommands(state).map(command => command.group));
    group.replaceChildren();
    for (const name of ["", ...groups]) {
      const option = el("option", "", name || "全部分组");
      option.value = name;
      group.append(option);
    }
    group.value = "";
    renderList();
  }

  function renderList() {
    rows.clear();
    list.replaceChildren();
    list.scrollTop = 0;
    const matches = listCommands(state, { keyword: search.value, group: group.value });
    total.textContent = String(matches.length);
    create.disabled = state.custom.length >= MAX_CUSTOM_COMMANDS;
    create.title = create.disabled ? `已达 ${MAX_CUSTOM_COMMANDS} 条自定义指令上限` : "新建自定义指令";
    if (!matches.length) {
      const clear = button("清空筛选", null, "btn-secondary btn-small");
      rows.on(clear, "click", resetFilters);
      list.append(el("div", "sc-empty muted", "没有匹配的指令", clear));
    }

    const buttons = new Map();
    function select(command) {
      for (const [item, row] of buttons) {
        row.setAttribute("aria-pressed", String(item === command));
      }
      const row = buttons.get(command);
      if (row && list.clientHeight) {
        const bottom = row.offsetTop + row.offsetHeight;
        if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
      }
      if (displayed !== command) renderDetail(command);
      else refreshDetail();
    }

    for (const command of matches) {
      const { name, summary, template, builtin } = command;
      const row = el("button", "sc-item", icon(builtin ? name : "custom"),
        el("strong", "sc-name", name), el("span", "sc-summary muted", summary ?? template.split("\n", 1)[0]),
        el("span", "sc-tag", command.group), icon("arrow"));
      row.type = "button";
      row.title = name;
      rows.on(row, "click", () => {
        notice.hidden = true;
        if (state.selected !== name) commit({ ...state, selected: name });
        select(command);
      });
      list.append(row);
      buttons.set(command, row);
    }
    select(matches.find(command => command.name === state.selected) ?? matches[0]);
  }

  async function copyPreview(command, preview, values) {
    if (copying) return;
    copying = command;
    applyImport.disabled = true;
    refreshDetail();
    let success = false;
    try {
      success = typeof api?.copy === "function" && (await api.copy(preview.value)) !== false;
    } catch {
      success = false;
    }
    if (disposed) return;
    copying = undefined;
    applyImport.disabled = false;
    if (success) {
      const next = recordUsage(state, command.name, values);
      notify(`已复制 ${command.name} 指令`);
      commit(displayed === command ? { ...next, selected: command.name } : next);
      if (state.sortByUsage) renderList();
      else refreshDetail();
    } else {
      refreshDetail();
      if (displayed === command) {
        preview.focus();
        preview.select();
      }
      notify("无法自动复制，请手动复制预览文本。");
    }
  }

  function renderDetail(command) {
    details.clear();
    detail.replaceChildren();
    displayed = command;
    detail.hidden = !command;
    refreshDetail = () => {};
    if (!command) return;

    const { name, template, builtin } = command;
    const count = el("span", "muted sc-count");
    const heading = el("div", "sc-line sc-identity", el("h3", "sc-name", name),
      el("span", "sc-tag", builtin ? "内置" : "自定义"), count);
    const tools = el("div", "sc-line sc-tools");
    const body = el("div", "sc-body");
    detail.append(el("div", "between sc-heading", heading, tools), body);
    if (!builtin) {
      const edit = button("编辑", "edit", "btn-small btn-secondary");
      const remove = button("删除", "trash", "btn-small btn-secondary sc-danger");
      tools.append(edit, remove);
      const cancel = button("取消", null, "btn-secondary btn-small");
      const confirm = button("确认删除", "trash", "btn-secondary btn-small sc-danger");
      const question = el("div", "sc-confirm", "删除这条指令及其使用记录和快填历史？", el("div", "sc-line", cancel, confirm));
      question.hidden = true;
      detail.append(question);
      details.on(edit, "click", () => openEditor(command));
      details.on(remove, "click", () => {
        body.hidden = tools.hidden = true;
        question.hidden = false;
        cancel.focus();
      });
      details.on(cancel, "click", () => {
        body.hidden = tools.hidden = false;
        question.hidden = true;
        remove.focus();
      });
      details.on(confirm, "click", () => {
        drafts.delete(name);
        notify("指令已删除");
        commit(deleteCommand(state, name));
        resetFilters();
      });
    }

    const values = drafts.get(name) ?? Object.create(null);
    drafts.set(name, values);
    const variables = parseVariables(template);
    const fields = el("div", "sc-fields");
    const inputs = [];
    for (const { name: key, defaultValue, required } of variables) {
      const control = input(required ? `填写${key}` : defaultValue ? `默认：${defaultValue}` : "使用各处默认值");
      control.value = values[key] ?? defaultValue;
      control.setAttribute("aria-required", String(required));
      details.on(control, "input", () => {
        notice.hidden = true;
        values[key] = control.value;
        refreshDetail();
      });
      inputs.push(control);
      fields.append(field(key, control));
    }

    function fill(snapshot) {
      notice.hidden = true;
      variables.forEach(({ name: key, defaultValue }, i) => {
        const value = snapshot ? snapshot[key] : defaultValue;
        inputs[i].value = values[key] = value;
      });
      refreshDetail();
    }

    const history = el("div", "sc-history");
    const shortcuts = [];
    if (inputs.length) {
      const chips = el("div", "sc-shortcuts");
      for (let i = 0; i < HISTORY_LIMIT; i++) {
        const shortcut = button("", null, "btn-small btn-secondary sc-shortcut");
        details.on(shortcut, "click", () => fill(state.history[name][i]));
        shortcuts.push(shortcut);
        chips.append(shortcut);
      }
      const clear = button("清空历史", null, "btn-small sc-clear");
      details.on(clear, "click", () => {
        commit(clearHistory(state, name));
        refreshDetail();
      });
      history.append(el("span", "muted", "快填"), chips, clear);
      body.append(history, fields);
    }

    const hint = el("span", "sc-hint");
    hint.setAttribute("role", "status");
    const preview = el("textarea", "sc-preview");
    preview.setAttribute("aria-label", "生成预览");
    preview.readOnly = true;
    preview.spellcheck = false;
    const result = el("div", "result",
      el("div", "between sc-caption", el("span", "sc-line", icon("preview"), "生成预览"), hint), preview);
    const copy = button("复制指令", "copy", "btn-primary");
    const actions = el("div", "sc-actions");
    if (inputs.length) {
      const reset = button("重置", "reset");
      details.on(reset, "click", () => {
        fill();
        inputs[0].focus();
      });
      actions.append(reset);
    }
    actions.append(copy);
    body.append(result, actions);
    details.on(copy, "click", () => {
      if (!copy.disabled) copyPreview(command, preview, { ...values });
    });
    let previousHistory;
    history.hidden = true;
    refreshDetail = () => {
      const recent = state.history[name];
      if (recent !== previousHistory) {
        previousHistory = recent;
        history.hidden = !recent?.length;
        shortcuts.forEach((shortcut, i) => {
          const entry = recent?.[i];
          shortcut.hidden = !entry;
          shortcut.textContent = entry ? `${i + 1} · ${variables.map(v => entry[v.name] || "默认").join(" / ")}` : "";
          shortcut.title = entry ? variables.map(v => `${v.name}：${entry[v.name] || "默认"}`).join("，") : "";
          shortcut.setAttribute("aria-label", `回填第 ${i + 1} 组：${shortcut.title}`);
        });
      }
      const missing = missingVariables(template, values).length;
      const text = renderTemplate(template, values);
      if (preview.value !== text) preview.value = text;
      count.textContent = `已复制 ${state.usage[name] ?? 0} 次`;
      hint.textContent = missing ? `待填 ${missing} 项` : copying === command ? "正在复制…" : "已就绪";
      hint.className = missing ? "sc-hint" : "sc-hint sc-ready";
      copy.disabled = Boolean(missing || copying);
      for (const tool of tools.children) tool.disabled = copying === command;
    };
    refreshDetail();
  }

  const nameInput = input("/指令名");
  const groupInput = input("自定义");
  const templateInput = el("textarea", "control sc-template");
  templateInput.placeholder = "例如：请把 {{内容}} 整理成面向 {{读者|项目组}} 的摘要。";
  const chips = el("div", "sc-chips");
  const error = el("div", "sc-error");
  error.setAttribute("role", "alert");
  const quota = el("span", "muted");
  const cancelEdit = button("取消");
  const save = button("保存指令", "check", "btn-primary");
  save.type = "submit";
  const editor = el("form", "sc-editor",
    el("div", "between", el("strong", "", "自定义指令"), quota),
    el("div", "sc-fields", field("指令名", nameInput), field("分组（可选）", groupInput)),
    field("模板内容", templateInput),
    el("p", "muted", "用 {{变量名}} 标记必填项，或用 {{变量名|默认值}} 设置默认值。同名变量只需填写一次。"),
    chips, error, el("div", "sc-actions", cancelEdit, save));
  editor.hidden = true;
  editor.autocomplete = "off";

  function showChips() {
    chips.replaceChildren(...extractVariables(templateInput.value).map(key => el("span", "sc-tag", key)));
  }

  function openEditor(command) {
    editing = command;
    library.hidden = create.hidden = notice.hidden = true;
    editor.hidden = false;
    title.textContent = command ? "编辑指令" : "新建指令";
    quota.textContent = `${state.custom.length} / ${MAX_CUSTOM_COMMANDS} 条`;
    nameInput.value = command?.name ?? "/";
    groupInput.value = command?.group ?? "";
    templateInput.value = command?.template ?? "";
    error.textContent = "";
    showChips();
    nameInput.focus();
  }

  function closeEditor() {
    editing = undefined;
    editor.hidden = true;
    library.hidden = create.hidden = false;
    title.textContent = "快捷斜杠指令";
  }

  base.on(create, "click", () => openEditor());
  base.on(cancelEdit, "click", closeEditor);
  base.on(templateInput, "input", showChips);
  base.on(editor, "submit", event => {
    event.preventDefault();
    const data = { name: nameInput.value, group: groupInput.value, template: templateInput.value };
    let next;
    try {
      next = editing
        ? updateCommand({ ...state, selected: editing.name }, editing.name, data)
        : addCommand(state, data);
    } catch (exception) {
      error.textContent = exception.message;
      return;
    }
    if (editing) drafts.delete(editing.name);
    notify(editing ? "指令已更新" : "指令已创建");
    commit(next);
    closeEditor();
    resetFilters();
  });
  base.on(search, "input", renderList);
  base.on(group, "change", renderList);
  base.on(sort, "change", () => {
    commit({ ...state, sortByUsage: sort.checked });
    renderList();
  });

  function start(saved, readFailed = false) {
    if (disposed) return;
    // A failed read must not let a fallback snapshot overwrite existing commands.
    if (readFailed) canWrite = false;
    state = createState(saved);
    sort.checked = state.sortByUsage;
    drawer.replaceChildren(style, header, library, editor, notice);
    resetFilters();
    if (readFailed) notify("读取失败，已载入内置指令。本次更改仅保留在当前抽屉中。");
  }

  let saved;
  let readFailed = false;
  try {
    saved = storage?.read?.(createState());
  } catch {
    readFailed = true;
  }
  if (typeof saved?.then === "function") {
    Promise.resolve(saved).then(start, () => start(null, true));
  } else {
    start(saved, readFailed);
  }

  return function dispose() {
    if (disposed) return;
    disposed = true;
    pending = undefined;
    base.clear();
    rows.clear();
    details.clear();
    drafts.clear();
    drawer.remove();
  };
}
