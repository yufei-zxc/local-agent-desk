// Data only. All times in the archive are Unix milliseconds.
function freezeTree(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeTree);
    Object.freeze(value);
  }
  return value;
}

export const SPARK_CATEGORIES = freezeTree([
  { id: 'wild', label: '奇思妙想' },
  { id: 'optimize', label: '现有优化建议' },
  { id: 'bug-hint', label: '自查 Bug 线索' },
  { id: 'collab', label: '多 Agent 协作' },
]);
export const SPARK_STATUSES = Object.freeze(['inbox', 'saved', 'done', 'dismissed']);
export const INTERVAL_MINUTES = Object.freeze([0, 5, 15, 30, 60]);
export const MAX_ENTRIES = 200;
export const MAX_IMPORT_LENGTH = 5_000_000;
export const normalizeIntervalMinutes = value => INTERVAL_MINUTES.includes(value) ? value : 15;
const categories = SPARK_CATEGORIES.map(item => item.id);
const impacts = ['high', 'mid', 'low'];
const efforts = ['small', 'mid', 'large'];
const statusNames = { inbox: '待看', saved: '已收藏', done: '已采纳', dismissed: '已忽略' };

function idea(id, category, title, detail, actionHint, impact, effort, tags, relatedPlugins) {
  return { id, category, title, detail, actionHint, impact, effort, tags, relatedPlugins };
}

export const SPARK_SEED_BANK = freezeTree([
  idea('wild-replay', 'wild', '把会话时间线变成「工作回放」',
    '把会话里的关键决定和任务完成记录串成一条时间线。下次回到项目时，花半分钟就能想起上次做到哪一步。',
    '先取最近 3 条已完成任务，按时间排列，给每条加一个跳回原会话的入口。',
    'high', 'small', ['回顾', '时间线'], ['会话中心', '任务看板']),
  idea('wild-radio', 'wild', '给收藏夹开一家「深夜电台」',
    '把很久没打开的收藏和当天的笔记配成一对，用旧材料给正在做的事换个视角。',
    '从 30 天前的收藏里找一条与今日笔记同标签的记录，展示两者重合的关键词。',
    'mid', 'small', ['重发现', '标签'], ['收藏夹', '便签']),
  idea('wild-map', 'wild', '画一张插件换乘地图',
    '把插件当车站，把共用的输入输出类型当线路。沿着「文本 → 表格 → 图表」就能找到意想不到的组合。',
    '挑 5 个常用插件，手工标记输入输出，画出一条只需换乘一次的路线。',
    'mid', 'mid', ['组合', '可视化'], ['插件管理', '命令面板']),
  idea('wild-capsule', 'wild', '寄一封给下周自己的工作胶囊',
    '在周五把未解问题、当前筛选条件和一条关键链接封成快照，周一打开时直接接续思路。',
    '用便签模板记录「卡在哪里 / 下一步 / 入口」，只在用户主动打开日历时展示。',
    'mid', 'small', ['交接', '日历'], ['日历', '便签']),
  idea('wild-dice', 'wild', '用一枚骰子打破任务僵局',
    '从没有依赖且预计十分钟内可完成的小任务中抽一个，给选择困难的午后一个起点。',
    '筛出 3 个短任务做成翻牌预览，确认前不移动任务也不启动计时。',
    'low', 'small', ['趣味', '专注'], ['任务看板', '番茄钟']),
  idea('wild-weather', 'wild', '把工作负荷翻译成一张天气图',
    '用晴、云、雨表达积压趋势，把昨天与今天的净新增数画在一起，避免只凭总量判断压力。',
    '取两天的新增和完成数画迷你折线，同时标明真实数字和数据缺口。',
    'mid', 'mid', ['趋势', '负荷'], ['统计面板', '任务看板']),
  idea('wild-recipe', 'wild', '把重复操作写成可分享的配方',
    '把「打开日志、筛选错误、生成摘要」这样的习惯变成一张带参数的步骤卡，新同事能逐步试做。',
    '选一条三步流程，给每步写明输入、预期结果和退出方式，只分享空白参数。',
    'high', 'mid', ['模板', '入门'], ['日志查看器', '命令面板']),
  idea('wild-museum', 'wild', '为被否决的方案办一个小展览',
    '把旧提案和当时缺少的前提并排摆放。当约束发生变化，旧方案可能比从头想更实用。',
    '找两条已搁置的提案，各补一行「什么变化会让我重新考虑」。',
    'mid', 'small', ['决策', '复盘'], ['项目档案', '便签']),
  idea('wild-lens', 'wild', '给搜索框加一枚「反向镜头」',
    '搜到一条结论时，顺便看看哪些笔记持不同意见，让评审有机会发现遗漏的边界。',
    '为一个决定配对一条带「例外」或「限制」标签的笔记，保留双方来源。',
    'mid', 'mid', ['搜索', '评审'], ['全局搜索', '知识库']),
  idea('wild-palette', 'wild', '用工作节奏调出一张专属色谱',
    '把一天按小时切片，用色带和纹理区分写作、讨论和等待，看看哪一段时间最容易被打断。',
    '先用 8 个格子表示一个工作日，点开格子再显示任务类型和切换次数。',
    'low', 'mid', ['节奏', '可视化'], ['时间追踪', '统计面板']),
  idea('wild-quest', 'wild', '把新手引导做成三站寻宝',
    '让第一次来的同事通过找一条记录、存一次筛选、恢复一次布局，学会工作台的基本路径。',
    '从只读样例开始，为每一站提供跳过和重试，最后给出刚学会的快捷键。',
    'mid', 'large', ['探索', '引导'], ['帮助中心', '全局搜索']),
  idea('wild-postcard', 'wild', '把本周成果压成一张明信片',
    '从已完成任务中选一个结果、一个数字和一句经验，拼成适合贴进周报的小卡片。',
    '做一份三行 Markdown 模板，预览时允许替换任一行，复制前隐藏内部路径。',
    'mid', 'small', ['周报', '分享'], ['任务看板', '周报助手']),

  idea('opt-lazy', 'optimize', '首屏只唤醒看得见的面板',
    '折叠面板如果也在计算图表和列表，会挤占第一个可点击按钮的准备时间。',
    '记录冷启动到首次可交互的耗时，把一个折叠面板的计算推迟到首次展开，再测 5 次取中位数。',
    'high', 'mid', ['性能', '懒加载'], ['仪表盘', '性能监视器']),
  idea('opt-key', 'optimize', '给常用动作安排一条键盘捷径',
    '在命令面板展示快捷键和冲突归属，减少指针往返，也让键盘用户能发现等效操作。',
    '为最高频命令试配一个未占用组合键；在输入框、中文组词和重复按键时跳过。',
    'mid', 'small', ['快捷键', '交互'], ['命令面板']),
  idea('opt-wrap', 'optimize', '让长路径优先露出文件名',
    '窄屏整行截断会把最有区分度的文件名藏起来，两个同目录结果看起来完全一样。',
    '把目录和文件名拆开，只压缩目录；在 320 像素宽度下验证完整路径仍可复制。',
    'mid', 'small', ['排版', '窄屏'], ['文件浏览器', '全局搜索']),
  idea('opt-focus', 'optimize', '关掉浮层后把焦点送回原处',
    '键盘关闭详情后若焦点回到页面开头，长列表用户得重新走完刚才的路。',
    '保存打开按钮引用，关闭时恢复焦点；若该行已删除，移到相邻行或列表标题。',
    'high', 'small', ['无障碍', '焦点'], ['任务看板', '弹窗管理']),
  idea('opt-batch', 'optimize', '让高频计数器合并刷新',
    '一批会话同时更新时，逐条重排徽标既浪费计算，又让数字不停跳动。',
    '用一帧内最后一次计数更新界面，给数字启用等宽字形，比较百条更新时的布局次数。',
    'mid', 'mid', ['性能', '合并刷新'], ['会话中心', '通知中心']),
  idea('opt-contrast', 'optimize', '让状态在灰度下也能读懂',
    '只靠红绿小点区分失败和通过，在低对比屏幕上容易误判。',
    '给两种状态补短文字和不同形状，在两套主题下检查正文对比度是否达到 4.5:1。',
    'high', 'small', ['无障碍', '配色'], ['主题管理', '运行日志']),
  idea('opt-sticky', 'optimize', '记住每个视图各自的阅读位置',
    '从看板跳到会话再返回时，恢复原任务比跳回顶部更适合核对多份材料。',
    '按视图和筛选条件暂存首个可见条目的 ID，返回时优先定位它，缺失时回到顶部。',
    'mid', 'mid', ['导航', '滚动'], ['任务看板', '会话中心']),
  idea('opt-search', 'optimize', '给重复搜索留一份轻量索引',
    '每输入一个字就把所有标题和备注重新拼接、转小写，容易拖慢中文输入。',
    '只在记录变化时更新规范化文本，在组词结束后筛选，对比千条记录下的输入延迟。',
    'mid', 'mid', ['搜索', '缓存'], ['全局搜索', '项目档案']),
  idea('opt-density', 'optimize', '把列表里的副信息折成一行',
    '更新时间、来源和标签抢占标题空间时，扫描一个项目要反复换行。',
    '试排「标题 + 一行摘要」，窄屏只保留状态和相对时间，展开后再展示完整字段。',
    'mid', 'small', ['排版', '密度'], ['消息中心', '任务看板']),
  idea('opt-undo', 'optimize', '用可撤销操作替代频繁确认',
    '对可逆的归档动作，连续确认会打断整理节奏，误点后也很难找回原行。',
    '先只给单条归档增加撤销入口，保留原位置和状态，验证连续两次操作能分别恢复。',
    'mid', 'mid', ['交互', '撤销'], ['项目档案']),
  idea('opt-quiesce', 'optimize', '让后台标签页真正安静下来',
    '页面隐藏期间仍按秒更新图表，会占用电量和主线程，恢复时还有可能补跑一长串任务。',
    '隐藏时停掉纯展示刷新，恢复后只取一次最新快照，观察一分钟内回调数。',
    'high', 'small', ['节能', '定时器'], ['统计面板', '番茄钟']),
  idea('opt-target', 'optimize', '给小图标留出可点的边界',
    '紧邻的复制和移除图标很容易点错，尤其在缩放或触控模式下。',
    '保持图标尺寸，扩大按钮内边距并分开高风险动作，用单手在窄屏试点 10 次。',
    'mid', 'small', ['触控', '布局'], ['工具栏', '收藏夹']),

  idea('bug-theme', 'bug-hint', '切换主题后，旧弹窗还穿着旧颜色吗？',
    '挂在面板外的菜单和提示层可能没继承新主题，出现浅底浅字或残留暗色边框。',
    '保持菜单展开，按纸色 → 黑曜石 → 纸色来回切换，逐项核对背景、焦点环和禁用态。',
    'mid', 'small', ['主题', '回归'], ['主题管理', '弹窗管理']),
  idea('bug-backup', 'bug-hint', '给备份目录做一次只读盘点',
    '失败重试可能不断生成同内容的副本，按日期排序还会把不完整文件当成最新版本。',
    '列出最近 10 份备份的时间、大小与完成标记，单独标注零字节和疑似重复项。',
    'high', 'small', ['备份', '容量'], ['备份管理']),
  idea('bug-dom', 'bug-hint', '长列表滚过以后，节点还在增长吗？',
    '无限加载只追加不回收时，滚回开头也会带着数千个隐藏节点和对应监听器。',
    '用 1000 条样例往返滚动三次，记录可见行与实际 DOM 行数，检查离屏行是否释放。',
    'high', 'mid', ['DOM', '性能'], ['运行日志', '会话中心']),
  idea('bug-empty', 'bug-hint', '区分「没有数据」和「没搜到」',
    '首次使用、筛选无结果和读取失败若共用同一空白页，用户可能误以为文件丢了。',
    '分别模拟空库、零匹配和读取失败，确认出现新建、清除筛选和重试三个对应入口。',
    'mid', 'small', ['空状态', '搜索'], ['项目档案', '全局搜索']),
  idea('bug-race', 'bug-hint', '慢一步的读取会不会盖掉刚写的内容？',
    '初始化读档和手动编辑可能交错完成，最后返回的旧快照会悄悄把新备注抹掉。',
    '让首次读取延迟两秒，立刻输入一条备注，等读取结束再重开面板核对。',
    'high', 'small', ['异步', '竞态'], ['便签', '存储管理']),
  idea('bug-copy', 'bug-hint', '拒绝剪贴板权限后还能取回文本吗？',
    '复制接口缺失或被拒绝时，提前显示成功会让下一次粘贴带出旧内容。',
    '分别试验接口不可用和返回拒绝，等待结果后再提示，失败时呈现可选中的原文。',
    'mid', 'small', ['剪贴板', '降级'], ['剪贴板', '导出助手']),
  idea('bug-quota', 'bug-hint', '检查存储写满时的最后一次保存',
    '读取正常不代表写入也能成功，超限后界面可能继续显示「已同步」。',
    '用测试存储模拟写入超限，核对内存副本仍可编辑和导出，并能辨认当前保存位置。',
    'high', 'small', ['存储', '降级'], ['存储管理', '项目档案']),
  idea('bug-zone', 'bug-hint', '午夜前后的记录会分错组吗？',
    '按世界时截断日期再展示本地时间，会把凌晨的记录放到昨天，统计也可能少一天。',
    '准备本地 23:59 和次日 00:01 两条样例，比较日期标题、筛选结果和导出日期。',
    'mid', 'small', ['时区', '边界'], ['日历', '统计面板']),
  idea('bug-unmount', 'bug-hint', '反复开关面板后一次点击触发几次？',
    '挂载时注册的全局监听若没有对称移除，第二次打开时快捷键可能执行两遍。',
    '连续挂载和卸载 5 次，再触发一次快捷键，核对处理次数和未释放的计时器。',
    'high', 'small', ['生命周期', '监听器'], ['命令面板', '插件管理']),
  idea('bug-sort', 'bug-hint', '同一秒到达的两条记录会交换位置吗？',
    '仅按时间分页在时间戳相同时可能漏行或重复，刷新后选中项也可能跳到另一行。',
    '插入一组时间相同、ID 不同的样例，跨页往返，用 ID 作第二排序键再对照。',
    'mid', 'mid', ['排序', '分页'], ['运行日志', '消息中心']),
  idea('bug-ime', 'bug-hint', '中文选词的回车会误提交吗？',
    '输入法确认候选词也会产生按键事件，表单如果直接监听回车，草稿可能只发出半句。',
    '用拼音输入长句，连续按两次回车，核对组合输入期间不提交、结束后只提交一次。',
    'high', 'small', ['输入法', '表单'], ['会话中心', '便签']),
  idea('bug-retry', 'bug-hint', '一次失败重试会多出两条任务吗？',
    '保存已经完成但响应延迟时，重复点击可能创建多个内容相同的条目。',
    '在测试存储里延迟第一次响应后重试，用同一操作 ID 核对最终只有一条记录。',
    'high', 'mid', ['重试', '幂等'], ['任务看板', '存储管理']),

  idea('collab-lanes', 'collab', '给 4–6 路并发画一张文件分工表',
    '多个 Agent 同时改入口和共享配置，最后合并时最容易互相覆盖。把公共改动留给单独的整合者。',
    '列出每路负责的目录、只读依赖和交付物；先让两路试跑，确认写入范围不重叠再扩到六路。',
    'high', 'small', ['并发', '分工'], ['Agent 编排', '任务看板']),
  idea('collab-lock', 'collab', '给共享锁加一张带代次的通行证',
    '旧任务超时后恢复，可能用过期凭据释放新任务刚取得的锁，造成双写。',
    '模拟 A 超时、B 接管、A 迟到释放，要求写入和解锁同时核对所有者与代次。',
    'high', 'mid', ['锁', '竞态'], ['Agent 编排', '运行日志']),
  idea('collab-backoff', 'collab', '别让六个重试挤在同一秒',
    '所有 Worker 固定间隔重试，会在限流刚解除时再次形成流量尖峰。',
    '模拟 429 响应，优先遵守 Retry-After，再用带随机抖动的指数退避，给每批设置重试上限。',
    'high', 'mid', ['限流', '退避'], ['请求队列', 'Agent 编排']),
  idea('collab-redact', 'collab', '在分发上下文前做一次脱敏预检',
    '整段日志复制给多路 Agent，会把无关的个人信息和内部路径一并扩散。',
    '只选本轮必需的字段，用虚构邮箱和示例路径试跑预览，确认多路输入都只含占位符。',
    'high', 'small', ['脱敏', '上下文'], ['会话中心', 'Agent 编排']),
  idea('collab-contract', 'collab', '先约定一份最小交接单',
    '并行任务用不同格式汇报时，整合者需要重读每段过程才能知道哪里还没验证。',
    '让每路只交付「改动范围 / 验证命令与结果 / 未决项」三栏，拿一份样例试合并。',
    'high', 'small', ['交接', '模板'], ['任务看板', '会话中心']),
  idea('collab-budget', 'collab', '把并发额度留一席给收尾工作',
    '所有槽位都在生成内容时，关键验证和整合只能排在长队末尾。',
    '四路中预留一路给验证，比较两轮任务从首次提交到获得反馈的中位等待时间。',
    'mid', 'small', ['调度', '验证'], ['请求队列', '统计面板']),
  idea('collab-graph', 'collab', '先剪开任务依赖里的小环',
    '接口、实现和样例如果互相等待，增加并发数也无法推进。可以先冻结一个最小输入输出样例。',
    '把依赖画成箭头，找到首个闭环，用一份固定样例替代其中一条等待关系。',
    'high', 'mid', ['依赖', '编排'], ['任务看板', 'Agent 编排']),
  idea('collab-cancel', 'collab', '取消主任务时清点还在跑的子任务',
    '只停止主会话可能留下继续写入的子任务，下一批工作又会读到半成品。',
    '给每批分配运行编号，模拟取消，检查排队项、执行项和迟到结果都能识别取消标记。',
    'high', 'mid', ['取消', '生命周期'], ['Agent 编排', '请求队列']),
  idea('collab-review', 'collab', '让两路评审先独立落笔再对照',
    '第二位评审先看到第一份结论，容易沿着同一条思路检查，漏掉另一种失败路径。',
    '分别分配数据边界和交互回归，要求各给一个可复现样例，再按触发条件合并。',
    'mid', 'small', ['评审', '分工'], ['评审面板', '会话中心']),
  idea('collab-trace', 'collab', '给跨会话日志缝一条追踪线',
    '并发消息按到达顺序混在一起，很难判断一个失败发生在派发、执行还是交接阶段。',
    '为同一批的四路日志附上批次、分支和阶段序号，按分支重排一次失败样例。',
    'mid', 'mid', ['日志', '追踪'], ['运行日志', '会话中心']),
  idea('collab-checkpoint', 'collab', '长任务中途留一个可重放的检查点',
    '某一路中断后若整批重跑，已完成的昂贵计算和人工确认都要重复。',
    '选择一个只读阶段记录输入版本、产物位置和完成状态，改变一项输入验证旧结果会失效。',
    'high', 'large', ['恢复', '版本'], ['Agent 编排', '备份管理']),
  idea('collab-approval', 'collab', '把同源审批排成一组，逐项确认',
    '多路任务同时申请相似操作时，零散提示很难看清每个请求的范围差异。',
    '按项目和操作类型分组，突出不同的目标路径，保留每个请求独立的决定与时间。',
    'high', 'mid', ['审批', '分组'], ['审批中心', '任务看板']),
]);

const reserved = new Set(['__proto__', 'constructor', 'prototype']);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (obj, key) => isRecord(obj) && Object.hasOwn(obj, key) ? obj[key] : undefined;
const list = value => Array.isArray(value) ? value : value instanceof Set ? [...value] : [];
const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
const timestamp = value => Math.min(8_640_000_000_000_000, count(value instanceof Date ? value.getTime() : value));
function text(value, limit, multiline = false) {
  if (typeof value !== 'string') return '';
  const clean = value.slice(0, limit * 2).replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\ud800-\udfff]/gu, '');
  return (multiline ? clean : clean.replace(/\n+/g, ' ')).trim().slice(0, limit).replace(/[\ud800-\udbff]$/, '');
}
function words(items) {
  return [...new Set(list(items).slice(0, 10).map(item => text(item, 40)).filter(Boolean))];
}

// Normalize a registry without retaining session contents, host objects or executable hooks.
export function summarizeWorkbench(snapshot = {}) {
  const registry = own(snapshot, 'registry') ?? own(snapshot, 'plugins') ?? (Array.isArray(snapshot) ? snapshot : []);
  const rows = own(registry, 'plugins') ?? own(registry, 'items') ?? own(registry, 'entries') ?? registry;
  const plugins = Array.isArray(rows) ? rows : isRecord(rows) ? Object.values(rows) : [];
  const stats = own(snapshot, 'sessionStats') ?? snapshot;
  const orders = new Map(), distribution = new Map();
  const names = new Set(), namesById = new Map();
  const pins = new Set(list(own(snapshot, 'pinnedIds')).map(id => text(id, 100)).filter(Boolean));
  let disabled = 0, missingIcons = 0, total = 0;
  for (const plugin of plugins) {
    if (!isRecord(plugin)) continue;
    total++;
    const get = key => own(plugin, key) ?? own(own(plugin, 'manifest'), key);
    const id = text(get('id'), 100), name = text(get('name') ?? get('title'), 100);
    if (id) names.add(id);
    if (name) names.add(name);
    if (id && name) namesById.set(id, name);
    if (get('pinned')) pins.add(id || name || `#${total}`);
    if (get('enabled') === false || get('disabled') === true || get('active') === false) disabled++;
    const icon = get('icon');
    if (!icon || (typeof icon === 'string' && !icon.trim())) missingIcons++;
    const order = get('order');
    if (Number.isFinite(order)) orders.set(order, (orders.get(order) || 0) + 1);
    const category = text(get('category') ?? get('group'), 48);
    if (category) distribution.set(category, (distribution.get(category) || 0) + 1);
  }
  const [topCategory = '', topCount = 0] = [...distribution].sort((a, b) => b[1] - a[1])[0] || [];
  const backups = own(snapshot, 'backupFiles') ?? own(snapshot, 'backupCount') ?? own(snapshot, 'backupFileCount');
  const metric = key => count(own(stats, key) ?? own(snapshot, key));
  return {
    total: total || count(own(snapshot, 'pluginCount') ?? own(snapshot, 'totalPlugins')),
    disabled: disabled || count(own(snapshot, 'disabledCount')),
    pinned: pins.size, names, namesById, topCategory, topCount, categoryCount: distribution.size,
    missingIcons: missingIcons || count(own(snapshot, 'missingIcons')),
    duplicateOrders: [...orders.values()].filter(n => n > 1).length || count(own(snapshot, 'duplicateOrders')),
    sessions: metric('total'), attn: metric('attn'), approvals: metric('pendingApprovals'),
    unread: Math.max(metric('unread'), metric('unreadCount'), metric('backlog')),
    backups: Array.isArray(backups) ? backups.length : count(backups),
    backupHint: Boolean(own(snapshot, 'backupHint')),
  };
}

// Fingerprints describe a rule, not a changing counter. A queue growing by one
// must not produce another copy of the same recommendation.
function contextualIdeas(s) {
  const out = [];
  if (s.attn) out.push(idea('ctx-triage', 'collab', `把 ${s.attn} 个待关注会话分批筛查`,
    `检测到 ${s.attn} 个待关注会话${s.sessions ? `，当前共有 ${s.sessions} 个会话` : ''}。先区分卡在人工决策和可以并行处理的工作，减少来回切换。`,
    `先看最早的 ${Math.min(4, s.attn)} 个，逐个标出阻塞原因、负责人和下一次检查时间。`,
    'high', 'small', ['分批', '待关注'], ['会话中心']));
  if (s.approvals) out.push(idea('ctx-approval', 'collab', `给 ${s.approvals} 个待审批请求排个序`,
    '多路工作同时等待决定时，先看哪些请求挡住了后续分支，能更快释放并发额度。',
    '按等待时长和下游依赖数排队，逐条核对变更范围，再分别做决定。',
    'high', 'small', ['审批', '优先级'], ['审批中心']));
  if (s.disabled && s.total) out.push(idea('ctx-cold', 'optimize', `为 ${s.disabled} 个停用插件做一次冷门整理`,
    `当前已装 ${s.total} 个插件，其中 ${s.disabled} 个已停用。把偶尔使用的工具收进独立分组，可以减少日常查找的干扰。`,
    '先给停用项标记「临时停用」或「可归档」，保留原入口，观察一周再调整分组。',
    'mid', 'small', ['整理', '停用'], ['插件管理']));
  if (s.pinned >= 2) out.push(idea('ctx-pins', 'wild', `用 ${s.pinned} 个置顶入口拼一条工作流`,
    '置顶区已经有了常用工具的雏形。把相邻两步的输入输出接起来，就能少走一次菜单。',
    '挑两个经常连续打开的入口，写一张「从哪里取、交给谁、如何验证」的快捷配方。',
    'mid', 'small', ['联动', '置顶'], ['命令面板', '插件管理']));
  if (s.topCount >= 3) out.push(idea('ctx-group', 'optimize', `给「${s.topCategory}」做一个组内导航`,
    `在 ${s.categoryCount} 个分类中，这一组就有 ${s.topCount} 个插件。按使用目的分组比按名称逐个查找更快。`,
    '选出一组里最常用的两个入口，在组标题旁放快捷方式，比较调整前后的点击次数。',
    'mid', 'small', ['分类', '导航'], ['插件管理']));
  if (s.sessions >= 4) out.push(idea('ctx-parallel', 'collab', `给 ${s.sessions} 个会话画一张依赖图`,
    '会话数并不等于可并行数。先识别共享文件和等待关系，再决定哪些工作可以同时推进。',
    '先圈出 4 路互不写入同一位置的候选任务，其余标为等待或复核。',
    'high', 'mid', ['并发', '分工'], ['会话中心', '任务看板']));
  if (s.total >= 2) out.push(idea('ctx-pair', 'wild', `从 ${s.total} 个插件里挑一对意外搭档`,
    `当前有 ${s.total} 个插件${s.categoryCount ? `，覆盖 ${s.categoryCount} 个分类` : ''}。试着让一个工具的输出，成为另一个工具的起点。`,
    '各选一个只读来源和一个展示工具，用一条样例数据手工走通，再记录省掉的步骤。',
    'mid', 'small', ['组合', '探索'], ['插件管理']));
  if (s.missingIcons) out.push(idea('ctx-icons', 'bug-hint', `检查 ${s.missingIcons} 个缺图标入口的窄屏表现`,
    '注册信息中未见图标，收起侧栏时这些入口可能变成空白，也可能已有宿主兜底。',
    '折叠侧栏，逐个用键盘聚焦缺图标的入口，核对名称、占位符和提示。',
    'mid', 'small', ['图标', '窄屏'], ['插件管理']));
  return out;
}

const seedIds = new Set(SPARK_SEED_BANK.map(seed => seed.id));
function identify(item, source) {
  return { ...item, source, fingerprint: `${source}:${item.id}` };
}

export function generateSpark({ registry, recentIds, pinnedIds, sessionStats, existingFingerprints,
  categoryFilter, now = Date.now() } = {}) {
  const s = summarizeWorkbench({ registry, pinnedIds, sessionStats });
  const used = new Set(list(existingFingerprints)), recent = new Set(list(recentIds));
  const filter = (typeof categoryFilter === 'string' ? [categoryFilter] : list(categoryFilter))
    .filter(cat => categories.includes(cat));
  const accepts = item => !filter.length || filter.includes(item.category);
  const seeds = SPARK_SEED_BANK.filter(accepts).map(item => identify(item, 'seed'));
  const live = contextualIdeas(s).filter(accepts).map(item => identify(item, 'context'));
  const unseen = item => !used.has(item.fingerprint) && !used.has(item.id);
  const notRecent = item => !recent.has(item.id) && !recent.has(item.fingerprint);
  let pool = [...live, ...seeds].filter(unseen);
  const cycleWrapped = pool.length === 0;
  if (cycleWrapped) {
    const last = list(recentIds)[0];
    const cursor = seeds.findIndex(s => s.id === last || s.fingerprint === last) + 1;
    pool = [...seeds.slice(cursor), ...seeds.slice(0, cursor)];
  }
  const fresh = pool.filter(notRecent);
  if (fresh.length) pool = fresh;
  const preferred = new Set([...list(pinnedIds), ...recent]);
  for (const [id, name] of s.namesById) if (preferred.has(id)) preferred.add(name);
  const rotation = used.size || recent.size;
  const target = categories[rotation % categories.length];
  function score(item) {
    let rank = item.source === 'context' ? 20 : 0;
    if (item.category === target && item.source === 'seed') rank += 2;
    if (item.relatedPlugins.some(name => s.names.has(name))) rank += 3;
    if (item.relatedPlugins.some(name => preferred.has(name))) rank += 5;
    return rank;
  }
  // Stable ties keep the first local suggestion predictable. Rotate later ties
  // within a time slot, without random retries or a mutable global cursor.
  const best = Math.max(...pool.map(score));
  const tied = pool.filter(item => score(item) === best);
  const index = best >= 20 || !rotation ? 0 : (Math.floor(timestamp(now) / 300000) + rotation) % tied.length;
  const chosen = cycleWrapped ? pool[0] : tied[index];
  return { ...chosen, tags: [...chosen.tags], relatedPlugins: [...chosen.relatedPlugins], cycleWrapped };
}

export function runQuickDiagnostics(snapshot = {}) {
  const s = summarizeWorkbench(snapshot), results = [];
  function report(code, title, detail, actionHint, category = 'bug-hint', impact = 'mid') {
    const item = idea(`check-${code}`, category, title, detail, actionHint, impact, 'small', ['体检', title.split('：')[0]], []);
    results.push({ ...identify(item, 'diagnostic'), code, severity: impact === 'high' ? 'warning' : 'info' });
  }
  if (s.total >= 30) report('volume', `插件规模：已安装 ${s.total} 个`, '插件较多时，启动耗时可能集中在少数面板。',
    '记录启动最慢的 3 项，优先检查不可见面板是否也在初始化。', 'optimize');
  if (s.duplicateOrders) report('order', `排序冲突：${s.duplicateOrders} 组重复 order`, '相同顺序值可能让入口位置依赖加载顺序。',
    '对照两次加载结果，给同序项设置稳定的 ID 次排序键。');
  if (s.missingIcons) report('icons', `缺少图标：${s.missingIcons} 个插件`, '快照中未提供图标，需核实折叠导航的实际显示。',
    '在紧凑模式检查占位图和可访问名称，优先补齐高频入口。');
  if (s.total && s.disabled / s.total >= 1 / 3) report('disabled', `停用占比：${s.disabled}/${s.total} 个插件已停用`,
    '至少三分之一的入口处于停用状态，默认列表可能过于拥挤。', '试用「只看启用」筛选，保留随时恢复停用项的入口。', 'optimize');
  if (s.approvals) report('approvals', `待审批：${s.approvals} 个请求`, '部分并行工作可能正等待人工决定。',
    '先查看等待最久且阻塞分支最多的一项，逐项复核操作范围。', 'collab', 'high');
  if (s.attn) report('attention', `待关注：${s.attn} 个会话`, '待关注队列里可能混有失败、等待和仅需知晓的消息。',
    '每批最多 4 个，给失败和等待项各指定一个跟进人。', 'collab');
  if (s.unread) report('backlog', `未读或积压：${s.unread} 条`, '单看总数很难识别需要回复的消息。',
    '按来源分组，先查看最早的一组，区分提醒与待办。', 'optimize');
  if (s.backups || s.backupHint) report('backups', `备份盘点：${s.backups ? `发现 ${s.backups} 份备份` : '存在备份提示'}`,
    '快照仅提供备份线索，数量本身不能说明文件可用性。', '只读核对最近一次成功时间、文件大小和保留周期，标注重复副本。');
  return results;
}

export function createSparkArchive() {
  return { version: 1, intervalMinutes: 15, entries: [] };
}

// The rate is a fraction of all entries in the supplied scope, including
// dismissed ones. Saving an idea keeps it pending until it is adopted.
export function summarizeArchiveStats({ entries }) {
  const byStatus = { inbox: 0, saved: 0, done: 0, dismissed: 0 };
  const byCategory = { wild: 0, optimize: 0, 'bug-hint': 0, collab: 0 };
  let highImpactPending = 0;
  for (const { status, category, impact } of entries) {
    if (Object.hasOwn(byStatus, status)) byStatus[status]++;
    if (Object.hasOwn(byCategory, category)) byCategory[category]++;
    if (impact === 'high' && (status === 'inbox' || status === 'saved')) highImpactPending++;
  }
  const total = entries.length;
  return { total, byStatus, byCategory, highImpactPending, adoptionRate: total ? byStatus.done / total : 0 };
}

export function archiveProgressLabels({ byStatus, highImpactPending, adoptionRate }) {
  return [
    ...SPARK_STATUSES.map(key => `${statusNames[key]} ${byStatus[key]}`),
    `高影响待处理 ${highImpactPending}`,
    `采纳率 ${Math.round(adoptionRate * 1000) / 10}%`,
  ];
}

function safeRecord(value) {
  if (!isRecord(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return (proto === null || proto === Object.prototype) && !Object.keys(value).some(key => reserved.has(key));
}

export const PERMISSION_LEVELS = freezeTree([
  { id: 'L0', label: '观察建议', description: '只读脱敏快照，给出判断和建议。',
    allowedActions: ['查看摘要', '提出建议'] },
  { id: 'L1', label: '筹备草稿', description: '可准备方案和验证清单，交由人执行。',
    allowedActions: ['查看摘要', '提出建议', '准备草稿', '列出验证步骤'] },
  { id: 'L2', label: '自主维护', description: '在授权范围内执行可回退的维护，验证并汇报。',
    allowedActions: ['查看摘要', '准备草稿', '可逆维护', '运行验证', '回报结果'] },
  { id: 'L3', label: '最高指挥', description: '经确认后限时协调多路助理，仍须遵守红线与预算。',
    allowedActions: ['查看摘要', '准备草稿', '可逆维护', '运行验证', '调度分工', '协调复核', '回报结果'] },
]);

export const HARD_RED_LINES = freezeTree([
  '不动受保护的 main 分支。',
  '不碰密钥与隐私原文，只使用脱敏摘要。',
  '不可逆删除与超预算操作必须先经人工审批。',
]);

export const DEFAULT_CONTROL_STATE = freezeTree({
  permissionLevel: 'L2', l3ExpiresAt: null, killSwitch: false,
  primaryChannel: 'drivers', fallbackChannel: 'mcp-cli',
  assistantLabel: 'Gemini 总负责助理', assistantDriverId: 'openai-compatible',
  assistantModel: 'gemini-placeholder', isCloud: true, curiosityEnabled: true,
  concurrency: 2, dailyRoundBudget: 40,
});

// Read only own data properties. Unknown fields (including credentials),
// accessors and nested objects are never copied into the flat slot record.
function dataField(obj, key) {
  return isRecord(obj) ? Object.getOwnPropertyDescriptor(obj, key)?.value : undefined;
}

const sensitiveAlias = /api[\s._-]*key|token|secret|passw(?:or)?d|bearer|authorization|private[\s._-]*key|密钥|密码|口令|令牌|(?:^|[\s._-])(?:sk|rk|pk|gh[pousr]|xox[baprs])[-_]|AIza|AKIA|eyJ|[A-Za-z0-9]{24}|\d{11}/i;
function slotAlias(value, fallback, pattern, limit) {
  if (typeof value !== 'string' || value.length > limit) return fallback;
  const alias = value.trim();
  if (!pattern.test(alias) || reserved.has(alias) || alias.includes('..') || sensitiveAlias.test(alias)) return fallback;
  return alias;
}

export function normalizeControlState(input) {
  const defaults = DEFAULT_CONTROL_STATE;
  if (!safeRecord(input)) return { ...defaults };
  const get = key => dataField(input, key);
  const bool = key => typeof get(key) === 'boolean' ? get(key) : defaults[key];
  const limit = (key, max) => Number.isFinite(get(key)) ? Math.max(1, Math.min(max, Math.trunc(get(key)))) : defaults[key];
  const primaryChannel = get('primaryChannel') === 'mcp-cli' ? 'mcp-cli' : 'drivers';
  const level = PERMISSION_LEVELS.find(item => item.id === get('permissionLevel'))?.id ?? defaults.permissionLevel;
  const expiry = count(get('l3ExpiresAt'));
  const l3ExpiresAt = level === 'L3' && expiry && expiry === timestamp(expiry) ? expiry : null;
  return {
    permissionLevel: level === 'L3' && !l3ExpiresAt ? 'L2' : level, l3ExpiresAt,
    killSwitch: bool('killSwitch'), primaryChannel, fallbackChannel: primaryChannel === 'drivers' ? 'mcp-cli' : 'drivers',
    assistantLabel: slotAlias(get('assistantLabel'), defaults.assistantLabel, /^[\p{Script=Han}A-Za-z0-9][\p{Script=Han}A-Za-z0-9 _().·（）-]*$/u, 48),
    assistantDriverId: slotAlias(get('assistantDriverId'), defaults.assistantDriverId, /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/, 64),
    assistantModel: slotAlias(get('assistantModel'), defaults.assistantModel, /^[a-zA-Z0-9][a-zA-Z0-9_.-]*(?::[a-zA-Z0-9_.-]+)?$/, 96),
    isCloud: bool('isCloud'), curiosityEnabled: bool('curiosityEnabled'),
    concurrency: limit('concurrency', 6), dailyRoundBudget: limit('dailyRoundBudget', 200),
  };
}

export function tickPermissionExpiry(state, now = Date.now()) {
  const current = normalizeControlState(state);
  if (current.permissionLevel === 'L3' && timestamp(now) >= current.l3ExpiresAt) {
    return { ...current, permissionLevel: 'L2', l3ExpiresAt: null };
  }
  return current;
}

export function setPermissionLevel(state, level, { now = Date.now(), l3TtlMs = 2 * 3600 * 1000 } = {}) {
  const current = tickPermissionExpiry(state, now);
  if (!PERMISSION_LEVELS.some(item => item.id === level)) return current;
  const l3ExpiresAt = level === 'L3' && count(l3TtlMs) ? timestamp(now) + l3TtlMs : null;
  return normalizeControlState({ ...current, permissionLevel: level, l3ExpiresAt });
}

// Project free text onto a public vocabulary. A brief must not forward raw
// missions, private paths, plugin payloads, notes, or arbitrary stats values.
const missionTopics = [
  [/性能|耗时|延迟|卡顿/, '性能优化'], [/布局|排版|交互|界面/, '界面交互'],
  [/协作|并发|分工/, '并发协作'], [/自查|体检|排查|故障|bug/i, '工作台自查'],
  [/测试|验证|回归/, '回归验证'], [/备份|恢复/, '备份核对'], [/文档|交接/, '文档交接'],
  [/档案|灵感|采纳/, '灵感档案整理'], [/插件|维护|优化/, '插件维护'],
];

export function formatSparkTaskPrompt(entry, controlState) {
  if (!entry || typeof entry !== 'object') return '';
  const state = tickPermissionExpiry(controlState);
  const cat = SPARK_CATEGORIES.find(c => c.id === entry.category)?.label ?? '建议';
  const impact = { high: '高', mid: '中', low: '低' }[entry.impact] ?? '中';
  const effort = { small: '小', mid: '中', large: '大' }[entry.effort] ?? '中';
  const related = Array.isArray(entry.relatedPlugins) && entry.relatedPlugins.length
    ? `\n关联模块：${entry.relatedPlugins.map(item => text(item, 40)).filter(Boolean).join('、')}`
    : '';
  const action = entry.actionHint ? `\n建议第一步：${text(entry.actionHint, 360, true)}` : '';
  return [
    `【工作台优化任务单 · ${cat}】`,
    `标题：${text(entry.title, 120)}`,
    `评估：${impact}影响 · ${effort}工作量 · 当前权限 ${state.permissionLevel}`,
    `背景说明：${text(entry.detail, 600, true)}${related}${action}`,
    '',
    '执行护栏（轻量双核心 + 第三多功能重核原则）：',
    '1. 先给出简短检查计划与风险点，确认不拖慢会议厅与总工作台首屏。',
    '2. 在隔离沙箱或开发分支验证，修改原文件前先备份 .bak-MMDD-HHMM。',
    '3. 跑通相关自动化测试与安全扫描，附实测数据与回滚方法。',
    '4. 若连续失败 2 次或方案拿不准，暂停重试并列出选项请人工或圆桌裁决。',
  ].join('\n');
}

export function buildCloudOnboardingBrief({ controlState, missionText, archiveStats, toolCount = 49, now = Date.now() } = {}) {
  const state = tickPermissionExpiry(controlState, now);
  const level = PERMISSION_LEVELS.find(item => item.id === state.permissionLevel);
  const mission = text(missionText, 800);
  const topics = missionTopics.filter(([pattern]) => pattern.test(mission)).map(([, topic]) => topic);
  const channel = state.primaryChannel === 'drivers' ? 'drivers/ 适配器' : 'MCP / CLI 桥接';
  const total = count(dataField(archiveStats, 'total'));
  const byStatus = Object.fromEntries(SPARK_STATUSES.map(key => [key, count(dataField(dataField(archiveStats, 'byStatus'), key))]));
  const stats = archiveProgressLabels({ byStatus, highImpactPending: count(dataField(archiveStats, 'highImpactPending')),
    adoptionRate: total ? Math.min(1, byStatus.done / total) : 0 });
  return [
    '工作台总控台 · 新模型入职记忆包与使用说明书',
    `生成时间：${new Date(timestamp(now)).toISOString()}。以宿主实时授权为准，这份说明不授予权限。`,
    `执行助理：${state.assistantLabel}（${state.isCloud ? '云端' : '本地'}）· ${state.assistantDriverId} · ${state.assistantModel}`,
    '架构使命：严守「轻量双核心（会议厅 + 总工作台，绝不臃肿、绝不拖慢首屏）+ 第三多功能重核（按需加载的灵感引擎与总控台）」原则。',
    '角色分工：参谋分析信号、提出方案与验收标准；执行助理核对授权、执行和验证，向参谋回报证据与未决项。',
    `任务主题：${topics.join('、') || '工作台日常维护与自查'}。先确认目标、范围与回退方式。`,
    `双通道：默认首选 drivers/ 适配器，可选 MCP / CLI 桥接；当前首选 ${channel}。工具目录 ${count(toolCount)} 项，按需核对可用性，切换通道不得绕过授权。`,
    `当前档位：${level.id} ${level.label}。${level.description}允许动作：${level.allowedActions.join('、')}。`,
    state.l3ExpiresAt ? `L3 于 ${new Date(state.l3ExpiresAt).toISOString()} 自动降回 L2，过期后按 L2 执行。` : 'L3 需人工二次确认，限时生效。',
    '三条硬红线（所有档位均适用）：', ...HARD_RED_LINES.map((line, i) => `${i + 1}. ${line}`),
    `有边界的无限兴趣模式：${state.curiosityEnabled ? '开启' : '关闭'}。并发上限 ${state.concurrency}，每日预算 ${state.dailyRoundBudget} 轮。`,
    '仅在模式开启且获准时循环：观察 → 提案 → 最小可回退行动 → 验证 → 归档。无新证据、权限不足或预算用尽即暂停。',
    '同一阻塞连续失败 2 次，停止重试，在权限和预算内自动发起 3 轮圆桌：核对事实、对比方案、裁决与分工。仍无解则交给人。',
    state.killSwitch ? '急停已生效：暂停所有执行与派发，等待人工恢复。' : '每轮先核对急停状态；一旦急停，立即停止执行与派发。',
    `灵感档案：共 ${total} 条 · ${stats.join(' · ')}`,
  ].join('\n');
}

// Compact, reproducible local identity for user-written ideas, independent of
// creation time, status and notes. No random IDs or mutable sequence needed.
function customId(title, detail, action) {
  const content = [title, detail, action].join('\n').replace(/\s+/g, ' ').toLowerCase();
  let a = 5381, b = 13;
  for (let i = 0; i < content.length; i++) {
    a = Math.imul(a, 33) ^ content.charCodeAt(i);
    b = Math.imul(b, 65599) + content.charCodeAt(i);
  }
  return `custom-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

function normalizeEntry(row, now, custom = false) {
  if (!safeRecord(row)) return null;
  const get = key => own(row, key);
  const title = text(get('title'), 120), detail = text(get('detail'), 600, true);
  const action = text(get('actionHint'), 360, true);
  const category = get('category') ?? (custom ? 'wild' : undefined);
  if (!title || !categories.includes(category)) return null;
  let id = get('id');
  if (id !== undefined && (typeof id !== 'string' || reserved.has(id) || !/^[a-zA-Z0-9_-]{1,80}$/.test(id))) return null;
  let source = 'custom';
  if (!custom && seedIds.has(id)) source = 'seed';
  else if (!custom && id?.startsWith('ctx-')) source = 'context';
  else if (!custom && id?.startsWith('check-')) source = 'diagnostic';
  else id = customId(title, detail, action);
  const item = idea(id, category, title, detail, action,
    impacts.includes(get('impact')) ? get('impact') : 'mid',
    efforts.includes(get('effort')) ? get('effort') : 'small',
    words(get('tags')), words(get('relatedPlugins')));
  return {
    ...identify(item, source), createdAt: timestamp(now ?? get('createdAt')),
    status: now == null && SPARK_STATUSES.includes(get('status')) ? get('status') : 'inbox',
    note: text(get('note'), 1000, true),
  };
}

function insert(archive, entry) {
  if (!entry || archive.entries.some(e => e.fingerprint === entry.fingerprint)) return archive;
  const entries = [entry, ...archive.entries];
  if (entries.length > MAX_ENTRIES) {
    // Discard dismissed entries first, then unannotated generated suggestions.
    let discard = entries.findLastIndex(e => e.status === 'dismissed');
    if (discard < 0) discard = entries.findLastIndex((e, i) => i > 0 && e.source !== 'custom' && !e.note && e.status === 'inbox');
    if (discard < 0) discard = entries.findLastIndex((e, i) => i > 0 && !e.note && e.status === 'inbox');
    entries.splice(discard < 0 ? MAX_ENTRIES : discard, 1);
  }
  return { ...archive, entries };
}

export function addSparkEntry(archive, spark, now = Date.now()) {
  return insert(archive, normalizeEntry(spark, now));
}

export function addCustomSpark(archive, input, now = Date.now()) {
  return insert(archive, normalizeEntry(input, now, true));
}

function changeEntry(archive, id, field, value) {
  const index = archive.entries.findIndex(e => e.id === id);
  if (index < 0 || archive.entries[index][field] === value) return archive;
  const entries = archive.entries.slice();
  entries[index] = { ...entries[index], [field]: value };
  return { ...archive, entries };
}

export function updateSparkStatus(archive, id, status) {
  return SPARK_STATUSES.includes(status) ? changeEntry(archive, id, 'status', status) : archive;
}

export function updateSparkNote(archive, id, note) {
  return changeEntry(archive, id, 'note', text(note, 1000, true));
}

export function filterArchive(archive, { status, category, query } = {}) {
  const terms = typeof query === 'string' ? query.toLowerCase().trim().split(/\s+/).filter(Boolean) : [];
  return archive.entries.filter(e => {
    if (status && status !== 'all' && e.status !== status) return false;
    if (category && category !== 'all' && e.category !== category) return false;
    if (!terms.length) return true;
    const haystack = [e.title, e.detail, e.actionHint, e.note, ...e.tags, ...e.relatedPlugins].join(' ').toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}

function readArchive(value) {
  if (!safeRecord(value) || (own(value, 'version') ?? 1) !== 1 || !Array.isArray(own(value, 'entries'))) return null;
  const result = createSparkArchive(), seen = new Set();
  result.intervalMinutes = normalizeIntervalMinutes(own(value, 'intervalMinutes'));
  for (const row of value.entries) {
    if (result.entries.length >= MAX_ENTRIES) break;
    const entry = normalizeEntry(row);
    if (!entry || seen.has(entry.fingerprint)) continue;
    seen.add(entry.fingerprint);
    result.entries.push(entry);
  }
  return result;
}

export function deserializeArchive(raw) {
  try {
    if (typeof raw !== 'string') raw = JSON.stringify(raw);
    if (!raw || raw.length > MAX_IMPORT_LENGTH) return createSparkArchive();
    const data = JSON.parse(raw, (key, value) => {
      if (reserved.has(key)) throw new TypeError('保留字段');
      return value;
    });
    return readArchive(data) ?? createSparkArchive();
  } catch {
    return createSparkArchive();
  }
}

// Local notes and statuses win. Import never evicts an existing record or
// changes the local timer. Newest imported entries get the remaining slots.
export function mergeSparkArchives(archive, incoming) {
  const seen = new Set(archive.entries.map(e => e.fingerprint));
  const added = deserializeArchive(incoming).entries.filter(e => !seen.has(e.fingerprint))
    .slice(0, Math.max(0, MAX_ENTRIES - archive.entries.length));
  return added.length ? { ...archive, entries: [...added, ...archive.entries] } : archive;
}

function encodeArchive(archive, spaces) {
  return JSON.stringify(readArchive(archive) ?? createSparkArchive(), null, spaces)
    .replace(/[<>&]/g, ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
export const serializeArchive = archive => encodeArchive(archive);
export const exportArchiveJson = archive => encodeArchive(archive, 2);

function markdown(value) {
  return value.replace(/\s*\n\s*/g, ' ')
    .replace(/[\\`*_{}[\]()#+.!|~$:=\-]/g, '\\$&')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function exportArchiveMarkdown(archive, { statusFilter } = {}) {
  const entries = filterArchive(readArchive(archive) ?? createSparkArchive(), { status: statusFilter });
  const stats = summarizeArchiveStats({ entries });
  const summary = [`共 ${stats.total} 条`, ...archiveProgressLabels(stats)].join(' · ');
  const lines = ['# 工作台灵感档案', '', summary, ''];
  for (const e of entries) {
    const category = SPARK_CATEGORIES.find(c => c.id === e.category).label;
    const impact = { high: '高', mid: '中', low: '低' }[e.impact];
    const effort = { small: '小', mid: '中', large: '大' }[e.effort];
    lines.push(`## ${markdown(e.title)}`, '',
      `${category} · ${statusNames[e.status]} · 影响度：${impact} · 工作量：${effort} · ${new Date(e.createdAt).toISOString().slice(0, 10)}`, '');
    for (const [prefix, value] of [['', e.detail], ['下一步：', e.actionHint], ['关联插件：', e.relatedPlugins.join('、')],
      ['标签：', e.tags.join('、')], ['个人备注：', e.note]]) {
      if (value) lines.push(prefix + markdown(value), '');
    }
  }
  return lines.join('\n');
}
