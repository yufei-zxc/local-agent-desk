// 画像中的成本和稳妥度是相对分值，不代表实际账单。
export const ROLES = [
  {
    id: 'builder', name: '代码攻坚手', scope: 'external', cost: 4, stability: 3,
    profile: '在独立沙盒中编码、自测，交付可审查的补丁。',
    backupNote: '只在外部沙盒验证脱敏样例',
  },
  {
    id: 'local', name: '本地总控', scope: 'local', cost: 2, stability: 5,
    profile: '就地检查文件与依赖，统一执行变更和验收。',
    backupNote: '接管本地执行与验收',
  },
  {
    id: 'spark', name: '灵感快聊组', scope: 'group', cost: 1, stability: 1,
    profile: '用轻快群聊发散思路，快速比较多种方案。',
    backupNote: '仅讨论脱敏的创意简报',
  },
  {
    id: 'memory', name: '共享记忆顾问', scope: 'shared', cost: 2, stability: 3,
    profile: '串联已授权的共享上下文，梳理结论与待办。',
    backupNote: '只读已授权的共享材料',
  },
  {
    id: 'companion', name: '绑定会话伙伴', scope: 'local', cost: 1, stability: 4,
    profile: '沿用本地日常陪聊会话，轻量梳理已有信息。',
    backupNote: '只复核脱敏清单，不接触原件',
  },
];

// 未列出适配分的角色不参与该任务。上限指总路数，包含正在执行的任务。
export const TASKS = [
  {
    id: 'module', name: '新独立微模块', limit: 2, isolate: true,
    fit: { builder: 96, local: 84, companion: 32 },
    rules: ['限定模块边界，不直接改动主工程。', '双阶段验收：先自测，再独立复核。', '完成即退出，禁留后台服务。'],
  },
  {
    id: 'refactor', name: '存量主工程重构', limit: 1, isolate: false,
    fit: { local: 98, builder: 80, companion: 32 },
    rules: ['备份先行，按可回退的小批次提交。', '只设一个写入者，避免并发覆盖。', '双阶段验收：先审差异，再做回归。'],
  },
  {
    id: 'sensitive', name: '隐私/敏感配置修改', limit: 1, isolate: true,
    fit: { local: 100, companion: 32 },
    rules: ['备份先行，只改必要字段。', '仅核对脱敏差异，验证后再替换原件。', '验收后清理隔离副本与临时输出。'],
  },
  {
    id: 'brainstorm', name: '创意头脑风暴', limit: 4, isolate: false,
    fit: { spark: 98, companion: 89, memory: 73, local: 67 },
    rules: ['只讨论抽象约束，不粘贴原始材料。', '先发散再合并去重，方案不自动执行。'],
  },
  {
    id: 'summary', name: '文档与总结提炼', limit: 2, isolate: false,
    fit: { memory: 98, companion: 89, local: 82 },
    rules: ['逐条核对来源，分开标注事实与推断。', '只摘录必要内容，省略可识别的细节。'],
  },
  {
    id: 'debug', name: '排查卡顿/缺陷', limit: 2, isolate: true,
    fit: { local: 96, builder: 89, companion: 32 },
    rules: ['记录复现条件，每次只改一个变量。', '用相同用例对照修复前后的结果。', '结束诊断进程，禁留后台服务。'],
  },
];

export const BUDGETS = [
  { id: 'low', name: '低', cost: 0 },
  { id: 'medium', name: '中', cost: 2 },
  { id: 'high', name: '高', cost: 10 },
];

export const PRIVACY_LEVELS = [
  { id: 'standard', name: '常规' },
  { id: 'local', name: '仅本地' },
  { id: 'high', name: '高隐私' },
];

export const PREFERENCES = [
  { id: 'balanced', name: '均衡', cost: 0, stability: 0 },
  { id: 'economy', name: '更省余额', cost: 10, stability: 0 },
  { id: 'steady', name: '更稳妥优先', cost: 0, stability: 8 },
];

// 保留第一版的默认上限；第四路须由用户显式开启。
export const MAX_CONCURRENCY = 3;
export const CONCURRENCY_OPTIONS = Object.freeze([1, 2, 3, 4]);
export const DESCRIPTION_LIMIT = 240;
export const HISTORY_LIMIT = 10;
export const DEFAULT_INPUT = Object.freeze({
  task: 'module', budget: 'medium', privacy: 'standard', preference: 'balanced', active: 0,
  maxConcurrency: MAX_CONCURRENCY, alwaysReview: false,
});

const fields = { task: TASKS, budget: BUDGETS, privacy: PRIVACY_LEVELS, preference: PREFERENCES };

// 推荐结果会引用这些画像，避免调用方改动一次结果后影响后续路由。
for (const task of TASKS) {
  Object.freeze(task.fit);
  Object.freeze(task.rules);
}
for (const catalog of [ROLES, ...Object.values(fields)]) {
  catalog.forEach(Object.freeze);
  Object.freeze(catalog);
}

// 强意图词 4 分、辅助词 1 分；每词只计一次，同分优先采用更具体的操作。
const signals = [
  ['sensitive', ['敏感配置', '隐私设置', '隐私配置', '安全配置', '权限配置', '生产配置', '线上配置', '访问权限'], ['配置', '权限']],
  ['debug', ['排查', '调试', '卡顿', '卡死', '缺陷', '崩溃', '报错', '闪退', '故障', '超时', '内存泄漏', 'bug', 'debug', 'crash'], ['复现', '定位', '修复', '异常', '变慢', '性能']],
  ['refactor', ['重构', '改造', '迁移', '解耦', '拆分', 'refactor'], ['主工程', '存量', '现有', '旧版', '架构']],
  ['brainstorm', ['头脑风暴', '脑洞', '创意', '灵感', '点子', '发散', '起名', '取名', 'brainstorm'], ['构思', '想法', '方案']],
  ['summary', ['文档', '总结', '纪要', '摘要', '提炼', '周报', '说明书', 'readme', 'summary'], ['整理', '梳理', '归纳', '笔记']],
  ['module', ['微模块', '独立模块', '新模块', '小工具', '新插件', '独立组件', '新功能'], ['新建', '新增', '开发', '实现', '独立', '模块', '插件', '组件']],
];
const privateContext = /隐私|敏感|私密|机密|保密|不外发|禁止外传|仅限本地|内部资料|脱敏|个人信息|个人资料|个人数据|客户(?:信息|资料|数据|名单)|用户(?:信息|资料|数据)|身份证|手机号|银行卡|薪资|病历|生产环境|授权信息|认证信息|私有配置/;

export function inferTask(description) {
  const text = typeof description === 'string' ? description.normalize('NFKC').toLowerCase().replace(/\s+/gu, '') : '';
  if (!text) return { task: null, highPrivacy: false };
  const privateMatch = privateContext.test(text);
  const hits = words => words.filter(word => text.includes(word)).length;
  let task = null;
  let best = 0;
  let highPrivacy = privateMatch;
  for (const [id, strong, weak] of signals) {
    const direct = hits(strong);
    const context = hits(weak);
    if (id === 'sensitive') {
      if (direct || (privateMatch && context)) highPrivacy = true;
      else continue;
    }
    const score = direct * 4 + context;
    if (score > best) {
      task = id;
      best = score;
    }
  }
  return { task: task ?? (highPrivacy ? 'sensitive' : null), highPrivacy };
}

// 在相应的验收步骤上细化要求，保留隔离、备份等硬约束及 2～4 条的篇幅。
const secondReview = {
  module: [1, '先自测，第 2 轮验收独立复核补丁。'],
  refactor: [2, '先审差异，第 2 轮验收执行回归测试。'],
  sensitive: [1, '第 2 轮验收核对脱敏差异，通过后再替换原件。'],
  brainstorm: [1, '第 2 轮验收合并去重，方案不自动执行。'],
  summary: [0, '第 2 轮验收核对来源，区分事实与推断。'],
  debug: [1, '第 2 轮验收用相同用例复测，对照修复前后结果。'],
};

export function normalizeInput(value) {
  const input = {};
  for (const [key, options] of Object.entries(fields)) {
    const id = value?.[key];
    input[key] = options.some(option => option.id === id) ? id : DEFAULT_INPUT[key];
  }
  const cap = value?.maxConcurrency;
  input.maxConcurrency = Number.isFinite(cap)
    ? Math.min(CONCURRENCY_OPTIONS.at(-1), Math.max(1, Math.floor(cap))) : DEFAULT_INPUT.maxConcurrency;
  input.alwaysReview = value?.alwaysReview === true;
  const active = value?.active;
  input.active = Number.isFinite(active) ? Math.min(input.maxConcurrency, Math.max(0, Math.floor(active))) : 0;
  return input;
}

export function recommend(value = DEFAULT_INPUT) {
  const input = normalizeInput(value);
  const inference = inferTask(value?.description);
  if (inference.task && !value?.manualTask) input.task = inference.task;
  if (inference.highPrivacy) input.privacy = 'high';
  const task = TASKS.find(item => item.id === input.task);
  const budget = BUDGETS.find(item => item.id === input.budget);
  const preference = PREFERENCES.find(item => item.id === input.preference);
  // 敏感任务锁定实际等级，保留用户给其他任务选择的等级。
  const privacyLocked = task.id === 'sensitive' || inference.highPrivacy;
  const privacy = privacyLocked ? 'high' : input.privacy;
  const high = privacy === 'high';
  const costWeight = budget.cost + preference.cost + input.active * 2;
  const score = role => task.fit[role.id] - costWeight * role.cost + preference.stability * role.stability;

  // 先划定可用范围，再打分。高隐私时绑定会话只能复核脱敏清单。
  const eligible = ROLES.filter(role => task.fit[role.id] !== undefined &&
    (privacy === 'standard' || role.scope === 'local'));
  const ranked = eligible.sort((a, b) => score(b) - score(a));
  const primary = high ? ranked.find(role => role.id === 'local') : ranked[0];
  const backup = ranked.find(role => role !== primary);

  const serial = high || budget.id === 'high' || preference.id !== 'balanced';
  const limit = serial ? 1 : Math.min(task.limit, input.maxConcurrency);
  const concurrency = Math.max(0, limit - input.active);
  const requiresSandbox = high || task.isolate || primary.scope === 'external';
  const sandbox = !requiresSandbox ? 'none' : primary.scope === 'external' ? 'external' : 'local';
  const sandboxLabel = { none: '按需隔离', external: '强制外部沙盒', local: '强制本地隔离' }[sandbox];

  const reminders = [...task.rules];
  if (input.alwaysReview) {
    const [index, text] = secondReview[task.id];
    reminders[index] = text;
  }
  if (high) reminders.push('不混共享记忆，备选只复核脱敏清单。');
  else if (privacy === 'local') reminders.push('材料仅在本地处理，不混共享记忆。');
  else if (primary.scope === 'shared') reminders.unshift('仅使用明确获准共享的材料。');

  return { input, inference, task, privacy, privacyLocked, primary, backup, limit, concurrency, requiresSandbox, sandbox, sandboxLabel, reminders };
}

function singleLine(text) {
  return typeof text === 'string' ? text.slice(0, DESCRIPTION_LIMIT).replace(/[\r\n\u2028\u2029]+/gu, ' ').trim() : '';
}

export function formatDispatchCard(decision, options) {
  const { task, primary, backup, concurrency, sandboxLabel, reminders } = decision;
  const plan = concurrency ? `建议新增 ${concurrency} 路` : '暂缓派单，等待空位';
  const text = options?.includeDescription === true ? singleLine(options.description) : '';
  return [
    `【派单建议卡】${task.name}`,
    ...(text ? [`描述：${text}`] : []),
    `主选：${primary.name} · 备选：${backup.name}（${backup.backupNote}）`,
    `执行：${plan} · ${sandboxLabel}`,
    ...reminders.map((text, index) => `${index + 1}. ${text}`),
  ].join('\n');
}

// 第一版快照没有微调选项，读取时补默认值。原文仅存在单独授权的历史条目上。
const originalKeys = [...Object.keys(fields), 'active'];
export function normalizeHistory(value) {
  if (!Array.isArray(value)) return [];
  const history = [];
  for (const item of value) {
    if (!Number.isSafeInteger(item?.at) || item.at < 0 || item.at > 8.64e15) continue;
    const input = normalizeInput(item.input);
    if (!originalKeys.every(key => item.input?.[key] === input[key])) continue;
    const description = item.includeDescription === true ? singleLine(item.description) : '';
    const entry = { at: item.at, input };
    if (description) {
      entry.includeDescription = true;
      entry.description = description;
      if (inferTask(description).highPrivacy) input.privacy = 'high';
    }
    history.push(entry);
    if (history.length === HISTORY_LIMIT) break;
  }
  return history;
}

export function recordDecision(history, value, at, options) {
  const entry = { at, input: recommend(value).input };
  if (options?.includeDescription === true) {
    entry.includeDescription = true;
    entry.description = options.description;
  }
  return normalizeHistory([entry, ...normalizeHistory(history)]);
}

// 仅输出受控枚举、算出的路数和 UTC 时间，不拼接用户输入或宿主提供的显示文案。
export function formatDecisionLog(history) {
  const lines = [
    '| 时间 | 任务类型 | 主选角色 | 备选角色 | 建议并发 | 隐私级别 |',
    '| --- | --- | --- | --- | ---: | --- |',
  ];
  for (const { at, input } of normalizeHistory(history)) {
    const { task, primary, backup, concurrency, privacy } = recommend(input);
    const level = PRIVACY_LEVELS.find(item => item.id === privacy);
    const time = new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z');
    lines.push(`| ${time} | ${task.name} | ${primary.name} | ${backup.name} | ${concurrency} 路 | ${level.name} |`);
  }
  return lines.join('\n');
}
