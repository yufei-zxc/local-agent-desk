/**
 * driver 公共小工具 —— 从 DoubaoDriver 里抽出来的纯函数，供各 driver 复用。
 *
 * 抽出来的原因：这些是「怎么把任务翻译成自然语言指令」「怎么判断产物」「怎么判断在干活」，
 * 与具体客户端无关。放在此处可以让新 driver 不必抄一遍。
 * 豆包那份（DoubaoDriver.mjs 内联版本）暂不动：它是 P0 时期验证过的，等 WorkBuddy driver
 * 稳定后再统一，避免同一批改动同时动两个已测文件。
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_MEMORY_MAX_CHARS = 8000;

/**
 * 轻量本地记事本加载器（按 mtimeMs + size 缓存，文件改动后下一回合自动热生效，无冗余读盘）。
 * 超出字符预算时保留头部（基础画像/规则）与尾部（最新互动记事），避免截断最新记忆或撑爆上下文。
 */
export function createMemoryLoader(memoryFile, maxChars = DEFAULT_MEMORY_MAX_CHARS) {
  const filePath = typeof memoryFile === 'string' ? memoryFile.trim() : '';
  const limit = Number.isFinite(Number(maxChars)) && Number(maxChars) > 0
    ? Math.floor(Number(maxChars))
    : DEFAULT_MEMORY_MAX_CHARS;
  let cache = null; // { mtimeMs, size, text }

  return function readMemory() {
    if (!filePath) return '';
    try {
      if (!existsSync(filePath)) {
        cache = null;
        return '';
      }
      const st = statSync(filePath);
      if (!st.isFile()) return '';
      if (cache && cache.mtimeMs === st.mtimeMs && cache.size === st.size) {
        return cache.text;
      }
      const raw = readFileSync(filePath, 'utf8').trim();
      let text = raw;
      if (raw.length > limit) {
        const marker = '\n\n…（中间较早记录已省略，保留核心画像与最新记事）…\n\n';
        const budget = Math.max(200, limit - marker.length);
        const headLen = Math.floor(budget * 0.6);
        const tailLen = Math.max(0, budget - headLen);
        text = `${raw.slice(0, headLen).trimEnd()}${marker}${raw.slice(raw.length - tailLen).trimStart()}`;
      }
      cache = { mtimeMs: st.mtimeMs, size: st.size, text };
      return text;
    } catch {
      return '';
    }
  };
}

/** 合并静态人设与动态记事本；记事本为空时原样返回人设。 */
export function composeSystemPrompt(systemPrompt = '', memoryText = '') {
  const base = typeof systemPrompt === 'string' ? systemPrompt.trim() : '';
  const mem = typeof memoryText === 'string' ? memoryText.trim() : '';
  if (!mem) return base;
  const block = `【长期记忆与记事本（供参考，聊天时自然记得，不要生硬背诵）】\n${mem}`;
  return base ? `${base}\n\n${block}` : block;
}

/**
 * 房间结束后零额外模型调用地向成员记事本追加一条精简纪要（按 roomId 去重，空房间跳过）。
 */
export function appendRoomNote(memoryFile, { roomId, topic = '', participants = [], speeches = [], at = null } = {}) {
  const filePath = typeof memoryFile === 'string' ? memoryFile.trim() : '';
  if (!filePath || !roomId) return { appended: false, reason: 'missing-args' };
  const validSpeeches = (Array.isArray(speeches) ? speeches : [])
    .filter((s) => s && !s.failed && !s.timeout && typeof s.content === 'string' && s.content.trim());
  if (validSpeeches.length === 0) return { appended: false, reason: 'no-speeches' };

  const marker = `<!-- room:${roomId} -->`;
  let existing = '';
  try {
    if (existsSync(filePath)) existing = readFileSync(filePath, 'utf8');
  } catch { /* ignore */ }
  if (existing.includes(marker)) return { appended: false, reason: 'duplicate' };

  const d = at ? new Date(at) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = Number.isNaN(d.getTime())
    ? new Date().toISOString().slice(0, 16).replace('T', ' ')
    : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const names = (Array.isArray(participants) ? participants : [])
    .map((p) => (typeof p === 'string' ? p : p?.name || p?.id))
    .filter(Boolean)
    .join(' × ');
  const cleanLine = (s, maxLen = 110) => {
    const flat = String(s ?? '').replace(/\s+/g, ' ').trim();
    return flat.length > maxLen ? `${flat.slice(0, maxLen)}…` : flat;
  };

  // 取开场第 1 句 + 最后 2 句（不重复），总长控制在约 400 字内
  const picked = [];
  const pushIdx = (idx) => {
    if (idx < 0 || idx >= validSpeeches.length) return;
    if (!picked.some((p) => p.idx === idx)) picked.push({ idx, item: validSpeeches[idx] });
  };
  pushIdx(0);
  if (validSpeeches.length >= 2) pushIdx(validSpeeches.length - 2);
  pushIdx(validSpeeches.length - 1);
  picked.sort((a, b) => a.idx - b.idx);

  const lines = [
    '',
    `### ${stamp} · ${cleanLine(topic || '自由聊天', 50)}${names ? `（${names}）` : ''} ${marker}`,
    `- 共 ${validSpeeches.length} 条发言：`,
    ...picked.map(({ item }) => `  - **${item.name || item.actorId || '成员'}**：${cleanLine(item.content, 110)}`),
    '',
  ];
  const block = lines.join('\n');

  mkdirSync(dirname(filePath), { recursive: true });
  if (!existing.trim()) {
    writeFileSync(filePath, `# 记事本\n\n## 工作台会议室互动记事\n${block}`, 'utf8');
  } else {
    const prefix = existing.endsWith('\n') ? '' : '\n';
    appendFileSync(filePath, `${prefix}${block}`, 'utf8');
  }
  return { appended: true, count: validSpeeches.length };
}

/** 把任务翻译成客户端能照做的指令：产物路径与验收条件必须写死，减少歧义。 */
export function buildPrompt(task) {
  const lines = [
    task.brief,
    '',
    '【产物要求】',
    `- 必须把结果写入这个绝对路径：${task.outputPath}`,
    '- 不要只回复文字说明，必须真实创建该文件',
    '- 完成后不需要额外的解释，文件内容要可直接使用',
  ];
  const acc = task.acceptance ?? {};
  if (acc.minBytes > 1) lines.push(`- 文件不少于 ${acc.minBytes} 字节`);
  if (acc.mustContain?.length) lines.push(`- 内容需包含：${acc.mustContain.join('、')}`);
  if (acc.mustMatch) lines.push(`- 内容需匹配正则：${acc.mustMatch}`);
  lines.push(...REPORT_PROMPT_LINES);
  return lines.join('\n');
}

/**
 * 回报约定 —— 追加在所有 brief 末尾。
 *
 * 为什么：GUI 成员干完只往会话目录丢产物，没有任何主动汇报轨道。
 * 成功看不出结论，卡住只能整体失败，分不清「它不确定」还是「它做坏了」。
 *  - 「## 回报」给人一个固定的落脚点；缺了只记 warning，不影响验收判定。
 *  - 「BLOCKED:」给成员一个说「我卡住了」的正规出口，被判为阻塞而非失败。
 */
export const REPORT_PROMPT_LINES = [
  '',
  '【回报要求】',
  '- 产物最后加一节 `## 回报`，里面两行：`结论：<一句话>` 和 `遗留：<没有就写 无>`',
  '- 如果你不确定或做不下去，在产物里写一行 `BLOCKED: <卡住的原因>`，不要硬凑一个结果',
];

/** 产物检查：存在 + 是文件 + 大小。不读内容，内容由 verifier 判定。 */
export function inspectArtifact(path) {
  if (!path || !existsSync(path)) return { exists: false, size: 0 };
  try {
    const st = statSync(path);
    return { exists: st.isFile(), size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { exists: false, size: 0 };
  }
}

/** 页面文案里是否出现「正在干活」的标记。 */
export function isWorking(text, markers = []) {
  if (!text) return false;
  return markers.some((m) => m && text.includes(m));
}

/** 页面文案里是否出现「已结束」的标记（用于压过误判的 working）。 */
export function isDone(text, markers = []) {
  if (!text) return false;
  return markers.some((m) => m && text.includes(m));
}

/** 读选择器文件并做最小校验，返回 { sel, calibrated }。 */
export function checkSelectors(sel) {
  const missing = [];
  if (sel?._status !== 'calibrated') missing.push('_status 不是 calibrated');
  if (!sel?.ui?.composer) missing.push('ui.composer 为空');
  // 有的客户端空输入时发送按钮不在 DOM 里，只能按键提交，因此二者满足其一即可
  if (!sel?.ui?.sendButton && !sel?.ui?.sendKey) missing.push('ui.sendButton 与 ui.sendKey 至少填一个');
  if (!sel?.endpoint) missing.push('endpoint 为空');
  return { ok: missing.length === 0, missing };
}
