export const MAX_CUSTOM_COMMANDS = 50;

export const BUILTIN_COMMANDS = Object.freeze([
  {
    name: "/验收",
    group: "交付",
    summary: "实质二轮验收",
    template: `请对「{{任务}}」进行两轮独立验收，依据：{{验收标准}}。
第一轮 · 逐项实测：把标准拆成可验证的检查点，记录操作、预期、实测结果和证据，列出偏差。
第二轮 · 反向验证：重新从用户入口走通主流程，换用边界值和失败场景挑战首轮结论；对修复项复测，并检查相邻功能是否回归。
逐项给出通过、未通过或未验证的结论及证据。缺少实测依据时说明阻塞原因，不得以首轮总结代替第二轮。`,
  },
  {
    name: "/交接",
    group: "交付",
    summary: "生成交接文档",
    template: `请为「{{项目}}」生成一份能让下一位接手人直接开工的交接文档。当前进度：{{当前进度}}。
依次写明：目标与范围、已完成和待完成事项、关键决策及理由、相关文件与入口、复现和验证步骤、已知风险与阻塞。
最后列出接手后的前三步及各自完成标准。区分已验证事实和待确认信息，缺失内容请标明待补充。`,
  },
  {
    name: "/群聊",
    group: "协作",
    summary: "会议厅开场与收尾",
    template: `【会议厅 · 开场】
大家好，今天讨论「{{议题}}」，目标是{{会议目标}}。请各位先给出建议，再补充依据、风险和需要协助的事项。不同意见请说明成立条件。

【会议厅 · 收尾】
请大家对照「{{会议目标}}」确认今天的结论。请记录人分列已达成的共识、未决问题和下一步行动，为每项行动标明负责人、截止时间及验收方式。尚未确认的安排请单独标注。`,
  },
  {
    name: "/复盘",
    group: "诊断",
    summary: "根因与防复发规则",
    template: `请复盘「{{事件}}」，已知影响：{{影响范围}}。
先按时间线还原发生、发现与恢复过程，注明每个关键判断的证据。区分直接诱因、系统性根因和未能提前发现的原因。
把每个根因转成一条可执行的防复发规则：触发条件 → 检查动作 → 责任人 → 验证方式。最后说明如何用原场景检验规则是否有效。`,
  },
  {
    name: "/排错",
    group: "诊断",
    summary: "沿证据链定位问题",
    template: `请沿证据链定位问题：{{故障现象}}。复现条件：{{复现条件}}。
先给出最小复现步骤，对照预期与实际，从输入、处理到输出定位第一个异常点。
按可能性列出假设，为每条假设设计一次只改变一个条件的验证，记录证据及排除理由。
确认根因后再给出最小修复和回归检查。证据不足时，明确下一步需要采集的最少信息。`,
  },
].map(command => Object.freeze({ ...command, builtin: true })));

const placeholder = /\{\{([^{}|\r\n]*)(?:\|([^{}\r\n]*))?\}\}/gu;
export const HISTORY_LIMIT = 3;

export function parseVariables(template) {
  const fields = new Map();
  for (const [, raw, fallback = ""] of template.matchAll(placeholder)) {
    const name = raw.trim();
    if (!name) continue;
    const defaultValue = fallback.trim();
    const field = fields.get(name);
    if (!field) {
      fields.set(name, { name, defaultValue, required: !defaultValue });
    } else {
      // One input can override several occurrences, each with its own fallback.
      if (field.defaultValue !== defaultValue) field.defaultValue = "";
      if (!defaultValue) field.required = true;
    }
  }
  return [...fields.values()];
}

export function extractVariables(template) {
  return parseVariables(template).map(field => field.name);
}

function variableValue(values, name) {
  if (!name || !Object.hasOwn(values, name)) return "";
  return String(values[name] ?? "").trim();
}

export function renderTemplate(template, values = {}) {
  return template.replace(placeholder, (token, raw, fallback = "") => {
    const name = raw.trim();
    return name ? variableValue(values, name) || fallback.trim() || token : token;
  });
}

export function missingVariables(template, values = {}) {
  return parseVariables(template)
    .filter(field => field.required && !variableValue(values, field.name))
    .map(field => field.name);
}

function normalizeCommand(input) {
  const name = typeof input?.name === "string" ? input.name.trim().normalize("NFC") : "";
  const group = typeof input?.group === "string" ? input.group.trim() : "";
  const template = typeof input?.template === "string" ? input.template.trim() : "";
  if (!/^\/[^\s/\p{Cc}]+$/u.test(name)) {
    throw new Error("指令名须以 / 开头，后接不含空格或斜杠的名称。");
  }
  if (/\p{Cc}/u.test(group)) throw new Error("分组须为单行文本。");
  if (!template) throw new Error("请填写模板内容。");
  return { name, group: group || "自定义", template, builtin: false };
}

function allCommands(state) {
  return [...BUILTIN_COMMANDS, ...state.custom];
}

function checkName(state, name, previousName) {
  if (name !== previousName && allCommands(state).some(command => command.name === name)) {
    throw new Error(`指令名 ${name} 已存在。`);
  }
}

function historyEntry(fields, values) {
  if (!fields.length || !values || typeof values !== "object" || Array.isArray(values)) return;
  const entries = [];
  for (const { name, required, defaultValue } of fields) {
    if (Object.hasOwn(values, name) && typeof values[name] !== "string") return;
    const value = variableValue(values, name) || defaultValue;
    if ((required && !value) || /[\r\n]/u.test(value)) return;
    entries.push([name, value]);
  }
  // Define own data properties even when a variable is named __proto__.
  return Object.fromEntries(entries);
}

// Storage is an untrusted snapshot. Recover valid entries independently of broken ones.
export function createState(saved) {
  const custom = [];
  const names = new Set(BUILTIN_COMMANDS.map(command => command.name));
  if (Array.isArray(saved?.custom)) {
    for (const entry of saved.custom) {
      if (custom.length === MAX_CUSTOM_COMMANDS) break;
      let command;
      try {
        command = normalizeCommand(entry);
      } catch {
        continue;
      }
      if (names.has(command.name)) continue;
      custom.push(command);
      names.add(command.name);
    }
  }

  const usage = {};
  const history = {};
  for (const { name, template } of [...BUILTIN_COMMANDS, ...custom]) {
    const count = saved?.usage?.[name];
    if (Number.isSafeInteger(count) && count > 0) usage[name] = count;
    const recent = saved?.history?.[name];
    if (!Array.isArray(recent)) continue;
    const fields = parseVariables(template);
    const valid = [];
    for (const values of recent) {
      const entry = historyEntry(fields, values);
      if (entry) valid.push(entry);
      if (valid.length === HISTORY_LIMIT) break;
    }
    if (valid.length) history[name] = valid;
  }
  return {
    custom,
    usage,
    history,
    selected: names.has(saved?.selected) ? saved.selected : BUILTIN_COMMANDS[0].name,
    sortByUsage: saved?.sortByUsage === true,
  };
}

export function listCommands(state, { keyword = "", group = "", sortByUsage = state.sortByUsage } = {}) {
  const query = keyword.trim().toLowerCase();
  const matches = allCommands(state).filter(command => {
    if (group && command.group !== group) return false;
    return !query || [command.name, command.summary, command.group, command.template]
      .some(text => text?.toLowerCase().includes(query));
  });
  if (sortByUsage) {
    matches.sort((a, b) => (state.usage[b.name] ?? 0) - (state.usage[a.name] ?? 0));
  }
  return matches;
}

export function addCommand(state, input) {
  if (state.custom.length >= MAX_CUSTOM_COMMANDS) {
    throw new Error(`最多可保存 ${MAX_CUSTOM_COMMANDS} 条自定义指令。`);
  }
  const command = normalizeCommand(input);
  checkName(state, command.name);
  return { ...state, custom: [...state.custom, command], selected: command.name };
}

function customIndex(state, name) {
  const index = state.custom.findIndex(command => command.name === name);
  if (index === -1) throw new Error("只能修改或删除已有的自定义指令。");
  return index;
}

export function updateCommand(state, name, changes) {
  const index = customIndex(state, name);
  const custom = [...state.custom];
  const command = normalizeCommand({ ...custom[index], ...changes });
  checkName(state, command.name, name);
  custom[index] = command;
  const usage = { ...state.usage };
  if (name !== command.name && usage[name]) {
    usage[command.name] = usage[name];
    delete usage[name];
  }
  const history = { ...state.history };
  if (history[name]) {
    const recent = history[name];
    delete history[name];
    if (command.template === state.custom[index].template) history[command.name] = recent;
  }
  return { ...state, custom, usage, history, selected: state.selected === name ? command.name : state.selected };
}

export function deleteCommand(state, name) {
  const custom = [...state.custom];
  custom.splice(customIndex(state, name), 1);
  const usage = { ...state.usage };
  delete usage[name];
  const selected = state.selected === name ? BUILTIN_COMMANDS[0].name : state.selected;
  return { ...clearHistory(state, name), custom, usage, selected };
}

export function clearHistory(state, name) {
  const history = { ...state.history };
  delete history[name];
  return { ...state, history };
}

export function recordUsage(state, name, values) {
  const command = allCommands(state).find(item => item.name === name);
  if (!command) throw new Error("找不到该指令。");
  const count = Math.min((state.usage[name] ?? 0) + 1, Number.MAX_SAFE_INTEGER);
  const next = { ...state, usage: { ...state.usage, [name]: count } };
  const entry = historyEntry(parseVariables(command.template), values);
  if (entry) {
    const recent = [entry, ...(state.history[name] ?? [])].slice(0, HISTORY_LIMIT);
    next.history = { ...state.history, [name]: recent };
  }
  return next;
}

export function exportCommands(state) {
  return JSON.stringify(state.custom.map(({ name, group, template }) => ({ name, group, template })), null, 2);
}

function parseImportRow(row) {
  // Only flat string fields enter the model; unknown keys (including prototype keys) are rejected.
  if (!row || typeof row !== "object" || Array.isArray(row) ||
      !Object.hasOwn(row, "name") || !Object.hasOwn(row, "template") ||
      Object.keys(row).some(key => !["name", "group", "template"].includes(key) || typeof row[key] !== "string")) {
    throw new Error("仅接受字符串字段 name、template 和可选 group。");
  }
  return normalizeCommand(row);
}

export function importCommands(state, text, strategy = "skip") {
  const result = { state, success: 0, skipped: 0, rejected: 0, reasons: [] };
  function reject(reason) {
    result.rejected++;
    if (!result.reasons.includes(reason)) result.reasons.push(reason);
    return result;
  }
  if (strategy !== "skip" && strategy !== "overwrite") return reject("未知重名策略。");
  let entries;
  try {
    entries = JSON.parse(text);
  } catch {
    return reject("JSON 格式错误。");
  }
  if (!Array.isArray(entries)) return reject("请提供 JSON 数组。");

  for (const entry of entries) {
    let command;
    try {
      command = parseImportRow(entry);
    } catch (error) {
      reject(error.message);
      continue;
    }
    const { name } = command;
    const current = result.state;
    if (BUILTIN_COMMANDS.some(item => item.name === name)) {
      reject("内置指令不可覆盖。");
    } else if (current.custom.some(item => item.name === name)) {
      if (strategy === "skip") {
        result.skipped++;
        continue;
      }
      result.state = updateCommand(current, name, command);
      result.success++;
    } else if (current.custom.length >= MAX_CUSTOM_COMMANDS) {
      reject(`已达 ${MAX_CUSTOM_COMMANDS} 条自定义指令上限。`);
    } else {
      result.state = addCommand(current, command);
      result.success++;
    }
  }
  return result;
}
