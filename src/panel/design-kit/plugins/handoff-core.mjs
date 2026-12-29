export const SNAPSHOT_LIMIT = 10;

export const FIELD_LABELS = Object.freeze({
  taskName: '任务名称',
  progress: '当前进度',
  completedFiles: '已完成文件',
  verification: '验证结果',
  nextSteps: '下一步清单',
  risks: '已知风险 / 禁止项',
});

const fields = Object.keys(FIELD_LABELS);
const rules = [
  '只在工作区内操作，使用相对路径，不访问环境变量。',
  '验证后关闭临时服务、严禁常驻后台。',
];

export const TEMPLATES = {
  '代码功能开发': {
    taskName: '功能开发：【功能名】',
    progress: '已实现：【功能点】；待完成：【边界场景】',
    completedFiles: '【实现文件相对路径】\n【测试文件相对路径】',
    verification: '【测试命令】\n【通过数 / 总数】',
    nextSteps: '补充边界用例\n运行回归测试并核对验收条件',
    risks: '兼容性与回滚方式：【说明】',
  },
  '工作台插件交付': {
    taskName: '插件交付：【插件名】',
    progress: '挂载与卸载：【状态】；宿主联调：【状态】',
    completedFiles: 'manifest.json\nplugins/【插件入口】',
    verification: '【语法检查命令】\n【单测命令与通过数】',
    nextSteps: '按清单入口验证宿主挂载\n复查权限、数据恢复和卸载清理',
    risks: '仅使用清单声明的权限，避免影响其他插件',
  },
  '问题排查复盘': {
    taskName: '排查复盘：【问题现象】',
    progress: '复现条件：【条件】；已确认原因：【证据】',
    completedFiles: '【问题相关文件】\n【复现用例文件】',
    verification: '【复现命令与结果】\n【回归命令与通过数】',
    nextSteps: '验证最小修复\n补充防回归用例并记录根因',
    risks: '影响范围与未验证假设：【说明】',
  },
};

// 保留编辑中的空白，生成时再整理；只接收表单约定的文本字段。
export function normalizeDraft(input) {
  const draft = {};
  for (const key of fields) {
    const value = input?.[key];
    draft[key] = typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
  }
  return draft;
}

function items(text) {
  return text.split('\n').map(line => line.trim()
    .replace(/^(?:[-*+•]|\d+[.)、])(?:\s+|$)/, '')
    .replace(/^\[[ xX]\](?:\s+|$)/, '').trim()).filter(Boolean);
}

export function hasAbsoluteUserPath(text) {
  const path = text.replace(/([a-z]:)\\+/gi, '$1/').replace(/\\/g, '/');
  // 盘符、用户目录、独立的根路径和文件地址。避开 src/users/... 等相对路径。
  return /(?:^|[^\w./-])(?:[a-z]:\/(?!\/)|\/(?:users|home|root|var\/home|mnt\/[a-z]\/users)\/|\/\/[^/\s]+\/(?:users|home)\/)/i.test(path)
    // 通用根路径只匹配原文，避免把 Markdown 转义符当成目录分隔符。
    || /(?:^|[\s`"'(（:：=])\/[^/\s]+\/[^/\s]/.test(text)
    || /file:\/\/\/[^/\s]/i.test(path);
}

export function validateDraft(input) {
  const draft = normalizeDraft(input);
  const missing = [];
  const absolutePaths = [];
  for (const key of fields) {
    const text = draft[key];
    const list = key === 'completedFiles' || key === 'nextSteps' ? items(text) : null;
    if (key !== 'risks' && !(list ? list.length : text.trim())) missing.push(key);
    if (hasAbsoluteUserPath(text) || (key === 'completedFiles' && list.some(file => /^[/\\]/.test(file)))) {
      absolutePaths.push(key);
    }
  }
  return { valid: !missing.length && !absolutePaths.length, missing, absolutePaths };
}

// Markdown 正文中的外来文本不作为标签、链接或格式指令处理。
function inline(text) {
  return text.trim().split('\n').map(line => line.trim()).join(' ')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*\[\]~]/g, '\\$&');
}

function fileSpan(name) {
  if (!name.includes('`')) return '`' + name + '`';
  let width = 1;
  for (const run of name.match(/`+/g)) width = Math.max(width, run.length + 1);
  const fence = '`'.repeat(width);
  return `${fence} ${name} ${fence}`;
}

export function generateHandoff(input, now = new Date()) {
  const draft = normalizeDraft(input);
  if (!validateDraft(draft).valid) return null;

  const task = draft.taskName.trim();
  const progress = draft.progress.trim();
  const files = items(draft.completedFiles);
  const steps = items(draft.nextSteps);
  const risks = items(draft.risks);
  const timestamp = new Date(now).toISOString();
  const verification = draft.verification.trim().split('\n').map(line => `    ${line}`).join('\n');

  const markdown = [
    '# HANDOFF.md',
    `- 任务名称：${inline(task)}\n- 交接时间：${timestamp}\n- 状态（当前进度）：${inline(progress)}`,
    '## 已完成文件',
    files.map(file => `- ${fileSpan(file)}`).join('\n'),
    '## 验证结果',
    verification,
    '## 下一步清单',
    steps.map(step => `- [ ] ${inline(step)}`).join('\n'),
    ...(risks.length ? ['## 已知风险 / 禁止项', risks.map(risk => `- ${inline(risk)}`).join('\n')] : []),
    '## 安全红线',
    rules.map(rule => `- ${rule}`).join('\n'),
  ].join('\n\n') + '\n';

  const prompt = [
    `请接续任务「${task}」。`,
    '先读工作区内的 HANDOFF.md，再阅读以下对应文件，核对实际进度和上次验证结果后再开工：',
    ...files.map(file => `- ${file}`),
    `当前进度：${progress}`,
    '下一步：',
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    ...(risks.length ? ['已知风险 / 禁止项：', ...risks.map(risk => `- ${risk}`)] : []),
    '第 2 轮实质验收：运行相关检查，报告实际命令、通过数和未解决的问题。',
    ...rules,
  ].join('\n');
  return { markdown, prompt };
}

function decodeInline(text) {
  return text.replace(/\\([\\`*\[\]~])/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function decodeFile(text) {
  const fence = text.match(/^`+/)?.[0];
  return fence && text.endsWith(fence) ? text.slice(fence.length, -fence.length).trim() : text;
}

export function parseHandoff(markdown) {
  const text = typeof markdown === 'string' ? markdown.replace(/\r\n?/g, '\n').trim() : '';
  const pathError = '文档含疑似绝对用户路径，请改用相对路径后再导入。';
  // 必须先检查全文，不能漏掉安全红线、备注等不进入表单的内容。
  if (hasAbsoluteUserPath(text)) return { error: pathError };
  const [title, ...lines] = text.split('\n');
  if (title !== '# HANDOFF.md') return { error: '请粘贴以 # HANDOFF.md 开头的完整交接卡。' };

  const meta = new Map();
  const sections = new Map();
  let section;
  for (const line of lines) {
    // 只识别行首标题，保留验证输出中的缩进、空行和类似标题的文本。
    if (line.startsWith('## ')) {
      section = [];
      sections.set(line.slice(3).trim(), section);
    } else if (section) {
      section.push(line);
    } else {
      const pair = /^- (任务名称|交接时间|状态（当前进度）)[：:]\s*(.*)$/.exec(line);
      if (pair) meta.set(pair[1], pair[2]);
    }
  }
  const list = (heading, prefix, decode) => (sections.get(heading) ?? [])
    .filter(line => line.startsWith(prefix))
    .map(line => decode(line.slice(prefix.length).trim())).join('\n');
  const draft = {
    taskName: decodeInline(meta.get('任务名称') ?? ''),
    progress: decodeInline(meta.get('状态（当前进度）') ?? ''),
    completedFiles: list('已完成文件', '- ', decodeFile),
    verification: (sections.get('验证结果') ?? []).map(line => line.replace(/^    /, '')).join('\n').trim(),
    nextSteps: list('下一步清单', '- [ ] ', decodeInline),
    risks: list('已知风险 / 禁止项', '- ', decodeInline),
  };
  const { missing, absolutePaths } = validateDraft(draft);
  if (absolutePaths.length) return { error: pathError };
  if (missing.length) return { error: `交接卡缺少：${missing.map(key => FIELD_LABELS[key]).join('、')}。` };
  const generatedAt = meta.get('交接时间');
  if (!validTime(generatedAt)) return { error: '请检查交接时间。' };
  return { draft, generatedAt: new Date(generatedAt).toISOString() };
}

export function buildBundle(input, now = new Date()) {
  const draft = normalizeDraft(input);
  const products = generateHandoff(draft, now);
  if (!products) return null;
  return [
    '===== 当前表单 =====',
    ...fields.map(key => `${FIELD_LABELS[key]}：${draft[key]}`),
    '\n===== HANDOFF.md =====',
    products.markdown,
    '===== 新会话接续提示词 =====',
    products.prompt,
  ].join('\n');
}

export function filterSnapshots(snapshots, query = '') {
  const keyword = query.trim().toLowerCase();
  return snapshots.filter(({ draft }) => [draft.taskName, draft.progress]
    .some(value => value.toLowerCase().includes(keyword)));
}

export function saveSnapshot(snapshots, input, now = new Date()) {
  const draft = normalizeDraft(input);
  if (!validateDraft(draft).valid) return snapshots;
  const snapshot = { draft, generatedAt: new Date(now).toISOString() };
  return [snapshot, ...snapshots.slice(0, SNAPSHOT_LIMIT - 1)];
}

export function loadSnapshot(snapshots, index) {
  const entry = snapshots[index];
  if (!entry || !Number.isInteger(index)) return null;
  return { draft: normalizeDraft(entry.draft), generatedAt: entry.generatedAt };
}

export function deleteSnapshot(snapshots, index) {
  return snapshots.filter((_, position) => position !== index);
}

function validTime(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

export function restoreState(saved) {
  const draft = normalizeDraft(saved?.draft);
  const generatedAt = validTime(saved?.generatedAt) && validateDraft(draft).valid
    ? saved.generatedAt : null;
  const snapshots = [];
  if (Array.isArray(saved?.snapshots)) {
    for (const entry of saved.snapshots) {
      if (!validTime(entry?.generatedAt) || !validateDraft(entry.draft).valid) continue;
      snapshots.push({ draft: normalizeDraft(entry.draft), generatedAt: entry.generatedAt });
      if (snapshots.length === SNAPSHOT_LIMIT) break;
    }
  }
  return { draft, generatedAt, snapshots };
}
