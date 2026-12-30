import { realpath, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { copyJson, redact } from './safety.mjs';

// 目录只含原始值和冻结的提示数组。提示用于检索，不能作为函数白名单。
function group(category) {
  return (id, coreFile, minPermission, title, summary, ...exportsHint) => Object.freeze({
    id, coreFile, category, title, summary, exportsHint: Object.freeze(exportsHint),
    safeForCloud: true, minPermission,
  });
}

const collaboration = group('协作与门禁');
const memory = group('记忆与文档');
const development = group('开发与排障');
const design = group('设计与排版');
const productivity = group('效率与自省');

export const CORE_TOOLS_CATALOG = Object.freeze([
  collaboration('gate-preflight-mini', 'preflight-core.mjs', 'L1', '门禁预检', '检查交付条件并列出阻断项。', 'runPreflight'),
  collaboration('session-ruler', 'ruler-core.mjs', 'L1', '会话标尺', '估算会话长度与上下文预算。', 'measureSession'),
  collaboration('agent-router-advisor', 'advisor-core.mjs', 'L1', '路由建议', '按任务特征推荐协作角色与通道。', 'adviseRoute'),
  collaboration('workbench-static-audit', 'audit-core.mjs', 'L2', '静态审计', '审查工作台配置与静态规则。', 'auditWorkbench'),

  memory('daily-brief', 'brief-core.mjs', 'L1', '每日简报', '汇总进展、阻碍与今日计划。', 'buildDailyBrief'),
  memory('context-slimmer', 'slimmer-core.mjs', 'L1', '上下文精简', '压缩历史消息并保留关键上下文。', 'slimContext'),
  memory('handoff-card-builder', 'handoff-core.mjs', 'L1', '交接卡', '整理任务状态、证据和下一步。', 'buildHandoffCard'),
  memory('room-transcript-export', 'transcript-core.mjs', 'L2', '会话导出', '将房间消息整理为会话记录。', 'exportTranscript'),
  memory('prompt-diff', 'diff-core.mjs', 'L0', '提示词对比', '比较两版提示词的文本差异。', 'diffPrompts'),
  memory('quick-diff-viewer', 'diff-viewer-core.mjs', 'L0', '文本差异', '逐行对比文本并标记增删。', 'diffLines'),
  memory('markdown-table-craft', 'table-core.mjs', 'L0', 'Markdown 表格', '生成、解析和对齐 Markdown 表格。', 'parseTable', 'formatTable'),
  memory('semver-changelog-kit', 'semver-core.mjs', 'L0', '版本日志', '计算语义化版本号并生成变更日志。', 'bumpVersion', 'buildChangelog'),
  memory('md-flashcard-srs', 'srs-core.mjs', 'L0', '间隔复习', '解析 Markdown 闪卡并安排复习。', 'parseCards', 'scheduleReview'),
  memory('svg-badge-shield-lab', 'badge-core.mjs', 'L0', 'SVG 徽章', '生成带标签与状态色的 SVG 徽章。', 'buildBadge'),
  memory('slash-commands', 'commands-core.mjs', 'L1', '斜杠命令', '解析命令名与参数并匹配快捷指令。', 'parseCommand'),
  memory('word-counter-readability', 'text-stats-core.mjs', 'L0', '字数与可读性', '统计文本字词数、阅读时间和可读性。', 'analyzeText'),
  memory('kanban-mini-board', 'kanban-core.mjs', 'L1', '迷你看板', '整理任务卡片与看板列状态。', 'moveCard', 'summarizeBoard'),

  development('json-inspector', 'json-core.mjs', 'L0', 'JSON 检查', '解析、校验、格式化与压缩 JSON。', 'parseJson', 'formatJson', 'validateJson'),
  development('prompt-regex-lab', 'regex-core.mjs', 'L0', '正则实验', '测试正则表达式匹配与替换。', 'testRegex', 'replaceMatches'),
  development('regex-cheat-builder', 'regex-blocks-core.mjs', 'L0', '正则拼装', '组合常用正则表达式片段。', 'buildRegex'),
  development('base64-url-codec', 'codec-core.mjs', 'L0', '编码转换', '执行 Base64 和 URL 编码与解码。', 'encodeBase64', 'decodeBase64'),
  development('sql-formatter-lite', 'sql-core.mjs', 'L0', 'SQL 排版', '格式化 SQL 语句与关键字。', 'formatSql'),
  development('csv-json-workbench', 'tabular-core.mjs', 'L0', '表格转换', '解析 CSV 并与 JSON 数据互转。', 'csvToJson', 'jsonToCsv'),
  development('log-viewer-filter', 'log-core.mjs', 'L1', '日志筛选', '按级别与关键词过滤日志行。', 'parseLog', 'filterLogs'),
  development('jwt-decode-inspector', 'claim-core.mjs', 'L2', 'JWT 解读', '解码 JWT 声明并检查过期时间。', 'decodeJwt'),
  development('env-dotenv-auditor', 'dotenv-core.mjs', 'L2', '环境变量审计', '检查 .env 的格式、缺项和重复键。', 'parseDotenv', 'auditDotenv'),
  development('curl-fetch-converter', 'curl-core.mjs', 'L1', '请求转换', '在 cURL 命令与 fetch 代码间转换。', 'curlToFetch', 'fetchToCurl'),
  development('git-command-builder', 'git-cmd-core.mjs', 'L1', 'Git 命令', '按操作意图生成 Git 命令文本。', 'buildGitCommand'),
  development('unicode-escape-inspector', 'unicode-core.mjs', 'L0', '字符转义', '查看 Unicode 码点并转换转义序列。', 'escapeUnicode', 'unescapeUnicode'),
  development('uuid-ulid-id-lab', 'id-lab-core.mjs', 'L0', '标识符', '生成与解析 UUID、ULID。', 'generateUuid', 'generateUlid'),

  design('color-palette-studio', 'palette-core.mjs', 'L0', '调色板', '生成配色并计算色彩对比度。', 'buildPalette', 'contrastRatio'),
  design('color-scheme-exporter', 'tokens-core.mjs', 'L0', '配色导出', '将配色导出为设计令牌与 CSS 变量。', 'exportTokens'),
  design('svg-icon-previewer', 'svg-core.mjs', 'L0', 'SVG 图标', '解析 SVG 图标并调整尺寸与颜色。', 'parseSvg', 'resizeSvg'),
  design('svg-qr-matrix-lab', 'qr-core.mjs', 'L0', '二维码', '生成二维码矩阵与 SVG 图形。', 'buildQrMatrix', 'renderQrSvg'),
  design('svg-sparkline-chart', 'chart-core.mjs', 'L0', '迷你图', '将数列绘制为 SVG 趋势图。', 'buildSparkline'),
  design('svg-wave-divider', 'wave-core.mjs', 'L0', '波浪分隔', '生成 SVG 波浪分隔线与路径。', 'buildWave'),
  design('svg-bezier-easing', 'bezier-core.mjs', 'L0', '贝塞尔曲线', '计算缓动曲线并生成 SVG 预览。', 'sampleBezier'),
  design('font-scale-type-lab', 'typescale-core.mjs', 'L0', '字号阶梯', '按比例计算排版字号与行高。', 'buildTypeScale'),
  design('flexbox-grid-playground', 'layout-core.mjs', 'L0', '布局演练', '生成 CSS Flexbox 和 Grid 布局。', 'buildLayoutCss'),
  design('css-gradient-glass', 'glass-core.mjs', 'L0', '渐变玻璃', '生成 CSS 渐变和毛玻璃样式。', 'buildGradient', 'buildGlassCss'),

  productivity('timestamp-cron-kit', 'time-core.mjs', 'L0', '时间计划', '转换时间戳并解读 Cron 表达式。', 'formatTimestamp', 'parseCron'),
  productivity('unit-formula-calc', 'calc-core.mjs', 'L0', '单位公式', '转换计量单位并计算公式。', 'convertUnit', 'evaluateFormula'),
  productivity('matrix-calc-lite', 'matrix-core.mjs', 'L0', '矩阵计算', '进行矩阵乘法与转置等运算。', 'multiplyMatrices', 'transpose'),
  productivity('ip-cidr-subnet-calc', 'cidr-core.mjs', 'L0', '子网计算', '根据 IP 与 CIDR 计算子网范围。', 'calculateSubnet'),
  productivity('pc-health-check', 'health-core.mjs', 'L2', '主机健康', '根据主机资源指标汇总健康状态。', 'checkHealth'),
  productivity('pomodoro-focus', 'pomodoro-core.mjs', 'L0', '番茄专注', '计算专注与休息时段的切换。', 'nextPhase'),
  productivity('http-status-cheatsheet', 'http-ref-core.mjs', 'L0', 'HTTP 状态', '查询 HTTP 状态码解释与处理建议。', 'lookupStatus'),
  productivity('keyboard-shortcut-deck', 'shortcut-core.mjs', 'L0', '快捷键', '查找平台与应用的键盘快捷键。', 'findShortcuts'),
  productivity('workbench-idea-spark', 'spark-core.mjs', 'L0', '灵感火花', '生成工作台创意和自省问题。', 'generateIdeas'),
]);

const byId = new Map(CORE_TOOLS_CATALOG.map(tool => [tool.id, tool]));
const levels = ['L0', 'L1', 'L2'];
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);

function canUse(tool, permission) {
  return levels.indexOf(permission) >= levels.indexOf(tool.minPermission);
}

async function loadEngine(pluginsDir, tool) {
  // 仅信任目录中的静态路径。拒绝指向目录外或其他插件的链接、目录联接。
  const root = await realpath(pluginsDir);
  const candidates = [join(root, tool.coreFile), join(root, tool.id, tool.coreFile)];
  let file = null;
  for (const candidate of candidates) {
    try {
      const real = await realpath(candidate);
      if (real === candidate && (await stat(candidate)).isFile()) {
        file = candidate;
        break;
      }
    } catch { /* try next layout */ }
  }
  if (!file) {
    throw new Error('无效的核心文件');
  }
  const namespace = await import(pathToFileURL(file).href);
  const functions = new Map();
  for (const name of Object.keys(namespace)) {
    if (!forbidden.has(name) && typeof namespace[name] === 'function') {
      functions.set(name, namespace[name]);
    }
  }
  const description = Object.freeze({
    ...tool, available: true, exports: Object.freeze([...functions.keys()]),
  });
  return { functions, description };
}

export function createCoreToolsHub({ pluginsDir = 'plugins', allowedPermission = 'L2' } = {}) {
  if (!levels.includes(allowedPermission)) throw new RangeError('无效的权限上限');
  const root = resolve(pluginsDir);
  const cache = new Map();

  function engine(tool) {
    // 并发 describe/invoke 共享一次解析。缺失的文件安装后可重试。
    if (!cache.has(tool)) {
      cache.set(tool, loadEngine(root, tool).catch(error => {
        cache.delete(tool);
        throw error;
      }));
    }
    return cache.get(tool);
  }

  function list({ category, query = '', permission = allowedPermission } = {}) {
    if (typeof query !== 'string') return [];
    const words = query.toLowerCase().trim().split(/\s+/u);
    return CORE_TOOLS_CATALOG.filter(tool => {
      if (!canUse(tool, allowedPermission) || !canUse(tool, permission)) return false;
      if (category && category !== tool.category) return false;
      const text = [tool.id, tool.coreFile, tool.category, tool.title, tool.summary,
        ...tool.exportsHint].join(' ').toLowerCase();
      return words.every(word => text.includes(word));
    });
  }

  async function describe(id) {
    const tool = byId.get(id);
    if (!tool) return { ok: false, code: 'UNKNOWN_TOOL' };
    if (!canUse(tool, allowedPermission)) return { ok: false, code: 'PERMISSION_DENIED' };
    try {
      return (await engine(tool)).description;
    } catch {
      return { ...tool, available: false, exports: [] };
    }
  }

  async function invoke(id, fnName, args = [], { callerPermission = 'L2' } = {}) {
    const tool = byId.get(id);
    if (!tool) return { ok: false, code: 'UNKNOWN_TOOL' };
    if (!canUse(tool, allowedPermission) || !canUse(tool, callerPermission)) {
      return { ok: false, code: 'PERMISSION_DENIED' };
    }
    if (typeof fnName !== 'string' || forbidden.has(fnName)) {
      return { ok: false, code: 'FORBIDDEN_EXPORT' };
    }
    let params;
    try {
      if (!Array.isArray(args)) throw new TypeError();
      params = copyJson(args);
    } catch {
      return { ok: false, code: 'INVALID_ARGS' };
    }
    try {
      const fn = (await engine(tool)).functions.get(fnName);
      if (!fn) return { ok: false, code: 'NOT_CALLABLE' };
      const result = await fn(...params);
      return { ok: true, result: copyJson(result, true) };
    } catch {
      // 不转发第三方异常对象、堆栈、模块 URL 或未经验证的消息。
      return { ok: false, code: 'EXEC_ERROR', error: '核心加载、执行或 JSON 结果校验失败。' };
    }
  }

  function brief(options = {}) {
    const requested = options.permissionLevel ?? allowedPermission;
    if (!levels.includes(requested)) throw new RangeError('无效的权限等级');
    const permissionLevel = levels[Math.min(levels.indexOf(requested), levels.indexOf(allowedPermission))];
    return buildAssistantBrief({ ...options, permissionLevel });
  }

  const hub = { list, describe, invoke, buildAssistantBrief: brief, toMcpToolDefinitions };
  return Object.freeze({ ...hub, callMcpTool: (name, input) => callMcpTool(hub, name, input) });
}

const maxBriefChars = 4800;
const tokenBudget = 1500;
const fullIndex = CORE_TOOLS_CATALOG.map(t => `${t.minPermission} ${t.id} ${t.title}`).join('\n');
const shortIndex = CORE_TOOLS_CATALOG.map(t => `${t.minPermission} ${t.id}`).join('\n');

// 不绑定某个模型的分词器：固定文案按每 3 个英文字母、每个标点约 1 token，
// 非 ASCII 按 2 估算；不可预测的摘要按 UTF-8 字节数预留预算。
function estimateFixed(text) {
  return text.match(/[a-z]+|[^ ]/giu).reduce((sum, word) =>
    sum + (word.codePointAt(0) > 127 ? 2 : Math.ceil(word.length / 3)), 0);
}

function clip(text, chars, bytes = Infinity) {
  if (chars <= 0 || bytes < 3) return '';
  if (text.length <= chars && Buffer.byteLength(text) <= bytes) return text;
  let out = '';
  let left = bytes - 3; // 省略号
  for (const point of text) {
    left -= Buffer.byteLength(point);
    if (left < 0 || out.length + point.length >= chars) break;
    out += point;
  }
  return out + '…';
}

const privileges = {
  L0: '仅公开数据的纯计算',
  L1: '另可处理已授权的协作上下文',
  L2: '另可按授权审计工作台与敏感配置',
};

export function buildAssistantBrief({
  permissionLevel = 'L2', channel = 'drivers', modelLabel = 'Gemini', missionSummary,
  hotMemorySummary, curiosityEnabled = true, isCloud = false, maxChars = maxBriefChars,
} = {}) {
  if (!levels.includes(permissionLevel)) throw new RangeError('无效的权限等级');
  const cap = Number.isFinite(maxChars) ? Math.min(maxBriefChars, Math.floor(maxChars)) : maxBriefChars;
  if (cap <= 0) return '';
  // 先整体脱敏，再压平和裁剪，以免把凭据前缀截掉而留下秘密片段。
  const clean = value => typeof value === 'string'
    ? redact(value, isCloud).replace(/[\s\p{Cc}]+/gu, ' ').trim() : '';
  const model = clip(clean(modelLabel), 32, 48) || 'Gemini';
  const via = clip(clean(channel), 20, 30) || 'drivers';
  const mission = clean(missionSummary);
  const memory = clean(hotMemorySummary);
  const notes = [mission && `\n任务：${mission}`, memory && `\n热记忆：${memory}`].filter(Boolean);

  const intro = `## 1. 身份与双通道
你是工作台协作助手 ${model}（${isCloud ? '云端' : '本地'}，当前 ${via}）。工作台采用轻量双核心（会议厅 + 总工作台）+ 第三多功能重核（灵感引擎与总控台）。
drivers 直接用 list → describe → invoke；MCP 用 wb_list_tools → wb_describe_tool → wb_invoke_tool。先查真实导出再调用。`;
  const rules = `

## 2. 权限与三条死红线
当前 ${permissionLevel}：${privileges[permissionLevel]}。只用最低权限不高于当前等级的工具。
1. 不越权、不绕过门禁。
2. 不外传凭据、本机路径或未授权原文。
3. 未获明确授权，不做破坏性操作或对外发布。

## 3. ${CORE_TOOLS_CATALOG.length} 个工具索引（最低权限 ID）
`;
  const loop = `

## 4. 任务闭环与遇阻升维开会
明确验收条件 → 执行 → 验证 → 回报证据、余项并回写交接记忆。连续两次受阻或权限冲突，停止盲试，带目标、证据、已试方案和待决问题升维开会。
${curiosityEnabled ? '好奇心开启：可提出一条可验证的改进建议。' : '好奇心关闭：聚焦当前任务。'}`;

  const frame = intro + rules + loop;
  const available = cap - frame.length;
  const budget = tokenBudget - estimateFixed(frame);
  const table = index => `\`\`\`\n${index}\n\`\`\``;
  let index = table(fullIndex);
  const context = notes.join('');
  if (index.length + context.length > available || estimateFixed(index) + Buffer.byteLength(context) > budget) {
    index = table(shortIndex);
  }
  if (index.length > available) index = '索引已折叠，调用 list 或 wb_list_tools 查询。';

  // 优先保留规则和闭环。在两个摘要间分摊空间，短摘要的余额归还给长摘要。
  let chars = available - index.length;
  let bytes = budget - estimateFixed(index);
  const pieces = [];
  const order = notes.map((_, i) => i).sort((a, b) => Buffer.byteLength(notes[a]) - Buffer.byteLength(notes[b]));
  for (const [pos, i] of order.entries()) {
    const count = order.length - pos;
    const part = clip(notes[i], Math.floor(chars / count), Math.floor(bytes / count));
    pieces[i] = part;
    chars -= part.length;
    bytes -= Buffer.byteLength(part);
  }
  return clip(intro + pieces.join('') + rules + index + loop, cap);
}

export function toMcpToolDefinitions() {
  const define = (name, description, properties, required = []) => ({
    name, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
  });
  const string = () => ({ type: 'string' });
  return [
    define('wb_list_tools', '按领域、空格分隔的全部关键词和最高权限筛选工作台工具。', {
      category: { type: 'string', enum: [...new Set(CORE_TOOLS_CATALOG.map(t => t.category))] },
      query: string(), permission: { type: 'string', enum: [...levels] },
    }),
    define('wb_describe_tool', '按 ID 查看工具元信息及本机实际可调用的导出。', {
      id: string(),
    }, ['id']),
    define('wb_invoke_tool', '调用已登记的函数导出。args 为按位置排列的 JSON 参数。', {
      id: string(), fnName: string(), args: { type: 'array', items: {} },
    }, ['id', 'fnName']),
    define('wb_build_assistant_brief', '生成云端脱敏的 MCP 助手入职引导。', {
      modelLabel: string(), missionSummary: string(), hotMemorySummary: string(),
      curiosityEnabled: { type: 'boolean' }, maxChars: { type: 'integer', minimum: 1, maximum: maxBriefChars },
    }),
  ];
}

// 只处理上述四个扁平输入 schema。权限、插件根目录和云端模式由服务端持有。
function accepts(schema, input) {
  if (!schema || !input || typeof input !== 'object' || Array.isArray(input)) return false;
  if (!schema.required.every(key => Object.hasOwn(input, key))) return false;
  return Object.entries(input).every(([key, value]) => {
    if (!Object.hasOwn(schema.properties, key)) return false;
    const spec = schema.properties[key];
    if (spec.type === 'array') return Array.isArray(value);
    if (spec.type === 'integer') return Number.isInteger(value) && value >= spec.minimum && value <= spec.maximum;
    return typeof value === spec.type && (!spec.enum || spec.enum.includes(value));
  });
}

async function callMcpTool(hub, name, input = {}) {
  const definition = toMcpToolDefinitions().find(tool => tool.name === name);
  let result;
  if (!definition) result = { ok: false, code: 'UNKNOWN_TOOL' };
  else if (!accepts(definition.inputSchema, input)) result = { ok: false, code: 'INVALID_ARGS' };
  else {
    switch (name) {
      case 'wb_list_tools': result = hub.list(input); break;
      case 'wb_describe_tool': result = await hub.describe(input.id); break;
      case 'wb_invoke_tool': result = await hub.invoke(input.id, input.fnName, input.args); break;
      case 'wb_build_assistant_brief':
        result = hub.buildAssistantBrief({ ...input, channel: 'MCP', isCloud: true });
        break;
    }
  }
  const text = typeof result === 'string' ? result : JSON.stringify(result);
  return { content: [{ type: 'text', text }], isError: result.ok === false };
}
