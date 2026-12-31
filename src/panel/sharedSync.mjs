/**
 * 共享同步三触发（调度台推进第 3 位）
 *
 * 三触发（全部由 Muse 自主决定，不生成审批卡片、不请示用户）：
 *  1. 入库（ingest）：全局经验库新增条目后，自动同步到 shared/sec-XX.md 对应领域分册；
 *     属规矩/纪律类的同步升入 AGENTS-SHARED.md「规矩层」自动块。
 *  2. 验收通过（acceptance）：调度任务 report(status='done') 时，把具体可复用的验收结论提炼进全局经验库
 *     （同技巧指纹合并复验、满 3 次独立复验 T1→T2 自动晋级），并写入 AGENTS-SHARED 分册/规矩层；
 *     结论过短或命中敏感特征时只记脱敏验收台账，不塞空数据、不写密钥特征。
 *  3. 夜里汇总（nightly）：在夜间静默窗口（默认 00:30–08:00，复用 idleSocial 判定不改其文件）内由 tick 自动触发，
 *     每个自然夜只跑一次；汇总当夜 done 经验与重复慢任务思考模式入库、晋级高频引用技巧、执行 90 天淘汰并写汇总分册。
 *     夜间汇总只在本地读写文件，不外呼任何外部模型、不发起会议，不违反夜间静默边界。
 *
 * AGENTS-SHARED.md 维护约定遵守：
 *  - 「## 规矩层 · 硬边界」原有硬边界条目与「## 索引」「## 维护约定」原文一律不删不改；
 *  - 自动规矩只写自己的 <!-- muse-sync:hard-rules:start/end --> 标记块（插在「## 索引」之前）；
 *  - 新分册按 sec-19 起分配（避开已存在文件），文件首行是二级标题，并在「## 索引」表追加一行；
 *  - 每次真实写入前做 .bak 备份，首次规矩层落地另做 .bak-MMDD-HHMM 时间戳备份；内容未变不重写。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IDLE_SOCIAL_DEFAULTS, inQuietHours } from './idleSocial.mjs';

export const SHARED_SYNC_TRIGGERS = Object.freeze({
  INGEST: 'ingest',
  ACCEPTANCE: 'acceptance',
  NIGHTLY: 'nightly',
});

export const TRIGGER_LABELS = Object.freeze({
  ingest: '入库同步',
  acceptance: '验收通过同步',
  nightly: '夜里汇总同步',
  rules: '规矩层落地',
});

export const HELPER_SECTION_HEADING = '## 调度台找帮手与自动思考规矩（2027-01-01 同步）';
export const GENERAL_SECTION_HEADING = '## 共享同步经验与每日汇总（Muse 自动维护）';

const HARD_BLOCK_ID = 'hard-rules';
const SECTION_BLOCK_ID = 'muse-shared-sync';
const MAX_SECTION_BLOCK_LINES = 60;
const MAX_HARD_RULE_LINES = 50;
const MAX_RECENT_ADDS = 80;

const FIXED_SECTIONS = Object.freeze({
  PIR: { file: 'sec-03.md', heading: '## Pirten 规矩（通用）', layer: '规矩层', summary: 'Pirten 纪律、暂停/恢复档位与自动同步经验' },
  '3D': { file: 'sec-18.md', heading: '## 3D 技巧区（2027-01-01 同步）', layer: '参考层', summary: '3D 参考图打分技巧与自动同步经验' },
  WIRE: { file: 'sec-08.md', heading: '## 客户端与调度链', layer: '经验层', summary: 'OpenCode/桥接/接线与自动同步工程经验' },
});

/** Pirten 新规（2027-01-01 档位规则 + 现行分册纪律汇总，出处真实可查）。 */
export const PIR_NEW_RULES = Object.freeze([
  {
    key: 'pir-gear-paused-single',
    text: 'Pirten 暂停期 neon 只开单路，恢复 S 档后 neon 六路 + astra 补充位；切档位只改配置与上限，本步不立即分配、不真开六路',
    ref: 'shared/sec-03.md + POST /api/muse-console/overflow-config（yufei 2027-01-01 定）',
  },
  {
    key: 'pir-r1-r2-pass-line',
    text: 'Pirten 会话须 R1+R2 双轮闭环（r2.exit=0、water=healthy、node --check 通过、npm test 零失败）才判合格；首轮即完整真实任务，禁单句探活/ping',
    ref: 'shared/sec-03.md、shared/sec-09.md',
  },
  {
    key: 'pir-timeout-and-quota',
    text: 'ETIMEDOUT 等 60s 用 -Continue 续原会话不超过 2 次、严禁 ping 重试；额度以当日实测为准，S 档每 $600 跨日累计复核续额（非零点清零）',
    ref: 'shared/sec-03.md、shared/sec-06.md',
  },
]);

/** 找帮手规矩（commit 56563e0 慢任务思考规则落地）。 */
export const HELPER_RULES = Object.freeze([
  {
    key: 'help-trigger-threshold',
    text: '任务超过预计 100%（未达 150%）或沉默超 max(5分钟, 预计耗时×50%) 自动思考原因与方案；超 150% 直接交 stuck 规则处理',
    ref: 'src/panel/dynamicScheduler.mjs（SLOW_THINK_RATIO / #silentThresholdMs）',
  },
  {
    key: 'help-certain-advise-only',
    text: '确定原因（席位在线、近期有进展自述且未超沉默阈值）只给处置建议不抽调人手；不确定才找帮手，每任务同类型只自动思考一次',
    ref: 'src/panel/dynamicScheduler.mjs（analyzeTaskThought / thinkTaskNow）',
  },
  {
    key: 'help-seat-first-no-lock-grab',
    text: '找帮手优先派在线空闲普通席位做协助：不抢原文件锁、排除原席位与 neon/muse/astra 专用位、不超执行槽上限，已有活跃帮手不叠派',
    ref: 'src/panel/dynamicScheduler.mjs（#runThought helper-seat）',
  },
  {
    key: 'help-meeting-fallback-no-auto-call',
    text: '无空闲普通席位时登记会议求助，后台 tick 不自动外呼外部模型开会（显式 openMeeting 才开房）；原任务报终态时思考卡自动闭环',
    ref: 'src/panel/dynamicScheduler.mjs、POST /api/muse-console/think',
  },
]);

function iso(now) {
  return new Date(now).toISOString();
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function short(v, max) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function localStamp(date) {
  return `${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}`;
}

export function nightKeyFor(now) {
  const d = new Date(now);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 技巧去重指纹：去空白与常见标点、转小写。 */
export function tipFingerprint(text) {
  return String(text || '').toLowerCase().replace(/[\s，。、；：！？,.;:!?（）()\[\]【】「」'"`·—\-_/]+/g, '');
}

/** 敏感/凭据特征粗筛：命中则不写入共享规矩文件（本地留痕只记原因）。 */
export function hasSensitivePattern(text) {
  const s = String(text || '');
  return /(sk-[A-Za-z0-9]{10,}|api[_ -]?key\s*[:=]\s*\S+|bearer\s+[A-Za-z0-9._-]{10,}|authorization\s*[:=]\s*\S+|password\s*[:=]\s*\S+|token\s*[:=]\s*[A-Za-z0-9._-]{12,})/i.test(s);
}

/** 领域推断（用于验收结论/夜间汇总自动入库）：显式合法 domain 优先，其次按关键词。 */
export function inferDomain(text, hintDomain) {
  const hint = short(hintDomain, 16).toUpperCase();
  if (/^[A-Z0-9][A-Z0-9-]{0,15}$/.test(hint) && hint !== 'PROG') return hint;
  const s = String(text || '');
  if (/(pirten|额度|波次|opencode|gemini-4|探活|预检|preflight|沙箱隔离|会话水位)/i.test(s)) return 'PIR';
  if (/(3d|blender|gnm|参考图|叠图|部位打分|形色分算)/i.test(s)) return '3D';
  if (/(灵感|联想|创意|话题稿|三核)/.test(s)) return 'IDEA';
  return 'WIRE';
}

/** 是否升入 AGENTS-SHARED 规矩层常带块（Muse 自主判定并给理由）。 */
export function shouldEnterRuleLayer(entry) {
  const domain = String(entry.domain || '').toUpperCase();
  const tags = Array.isArray(entry.tags) ? entry.tags : [];
  const tip = String(entry.tip || '');
  if (domain === 'PIR') return { enter: true, reason: 'PIR 领域属执行纪律硬约束，同步升入规矩层常带区' };
  if (tags.some((t) => ['规矩', '纪律', '硬边界', '规矩层'].includes(t))) {
    return { enter: true, reason: '标签显式标注规矩/纪律/硬边界，升入规矩层常带区' };
  }
  if (entry.tier === 'T2' && /(严禁|不得|必须|禁|规矩|纪律)/.test(tip)) {
    return { enter: true, reason: 'T2 且含强约束动词，判定为通用硬规矩升入规矩层' };
  }
  return { enter: false, reason: '属操作技巧/参考经验，写入对应领域分册不进硬边界常带区（避免规矩层膨胀）' };
}

/** 从验收结论提炼一条一技巧文本（取首个完整句，压到 120 字内）。 */
export function distillTip(conclusion) {
  const clean = short(conclusion, 400);
  if (!clean) return '';
  const firstSentence = clean.split(/[。；;\n]/).map((s) => s.trim()).find((s) => s.length >= 6) || clean;
  return short(firstSentence, 120);
}

function isPlaceholderConclusion(text) {
  const s = String(text || '').trim();
  return !s || s.length < 6 || /^任务完成[，,]?\s*未填写结论/.test(s);
}

/** 标记块替换（纯函数）：只动 start/end 标记之间的内容，不碰块外任何字节；无标记则追加到文件末尾。 */
export function upsertMarkedBlock(markdown, blockId, bodyLines) {
  const startTag = `<!-- muse-sync:${blockId}:start -->`;
  const endTag = `<!-- muse-sync:${blockId}:end -->`;
  const block = `${startTag}\n${bodyLines.join('\n')}${bodyLines.length ? '\n' : ''}${endTag}`;
  const src = String(markdown || '');
  const start = src.indexOf(startTag);
  const end = src.indexOf(endTag);
  if (start !== -1 && end !== -1 && end > start) {
    return `${src.slice(0, start)}${block}${src.slice(end + endTag.length)}`;
  }
  return `${src.replace(/\s*$/, '')}\n\n${block}\n`;
}

/** 把硬规矩标记块插入「## 索引」之前（首次），后续原地替换标记块（纯函数）。 */
export function upsertHardRulesBlock(markdown, bodyLines) {
  const startTag = `<!-- muse-sync:${HARD_BLOCK_ID}:start -->`;
  if (String(markdown || '').includes(startTag)) return upsertMarkedBlock(markdown, HARD_BLOCK_ID, bodyLines);
  const src = String(markdown || '');
  const match = /^## 索引/m.exec(src);
  const titleBlock = `### 自动同步规矩层（Muse 三触发自主维护，不用请示；原有硬边界在上方不动）`;
  const fullBlock = `${titleBlock}\n${upsertMarkedBlock('', HARD_BLOCK_ID, bodyLines).trim()}`;
  if (match && Number.isInteger(match.index)) {
    return `${src.slice(0, match.index).replace(/\s*$/, '')}\n\n${fullBlock}\n\n${src.slice(match.index)}`;
  }
  return `${src.replace(/\s*$/, '')}\n\n${fullBlock}\n`;
}

/** 在索引表追加新分册行（幂等：已存在同文件链接则不加）（纯函数）。 */
export function ensureIndexRow(markdown, file, heading, layerLabel, summary) {
  const src = String(markdown || '');
  const link = `](shared/${file})`;
  if (src.includes(link)) return { content: src, added: false };
  const title = String(heading || file).replace(/^##\s+/, '').trim();
  const row = `| [${file.replace(/\.md$/, '')}](shared/${file}) | ${title} | ${layerLabel} | ${summary} |`;
  const lines = src.split('\n');
  let lastRowIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\| \[sec-\d+\]\(shared\/sec-\d+\.md\) \|/.test(lines[i])) lastRowIdx = i;
  }
  if (lastRowIdx !== -1) {
    lines.splice(lastRowIdx + 1, 0, row);
    return { content: lines.join('\n'), added: true };
  }
  return { content: `${src.replace(/\s*$/, '')}\n\n## 索引\n\n| 文件 | 原二级标题 | 层级标注 | 要点 |\n|---|---|---|---|\n${row}\n`, added: true };
}

function skeletonAgentsShared() {
  return [
    '# 协作共享索引（自动初始化）',
    '',
    '## 规矩层 · 硬边界',
    '',
    '- 改文件先备份，证据优先，夜间宿舍静默。',
    '',
    '## 索引',
    '',
    '| 文件 | 原二级标题 | 层级标注 | 要点 |',
    '|---|---|---|---|',
    '',
    '## 维护约定',
    '',
    '- 本页只做索引与规矩层硬边界标注。',
    '',
  ].join('\n');
}

function emptyState() {
  return {
    version: 1,
    initialRulesSyncedAt: null,
    triggers: {
      ingest: { count: 0, lastAt: null },
      acceptance: { count: 0, lastAt: null },
      nightly: { count: 0, lastAt: null, lastNightKey: null, lastSummary: null },
    },
    sectionMap: {},
    blocks: {},
    hardRules: {},
    hardOrder: 0,
    processed: {},
    recentAdds: [],
  };
}

export class SharedSyncEngine {
  constructor(opts = {}) {
    if (!opts.library) throw new Error('SharedSyncEngine 需要 library（GlobalExperienceLibrary）');
    this.library = opts.library;
    this.rootDir = opts.rootDir || null;
    if (!this.rootDir) throw new Error('SharedSyncEngine 需要 rootDir（仓库根或隔离测试根目录）');
    this.statePath = opts.statePath || join(this.rootDir, 'sessions', 'shared-sync-state.json');
    this.now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    this.log = typeof opts.log === 'function' ? opts.log : () => {};
    this.getSchedulerState = typeof opts.getSchedulerState === 'function' ? opts.getSchedulerState : () => null;
    this.quietHours = {
      quietStart: opts.quietHours?.quietStart || IDLE_SOCIAL_DEFAULTS.quietStart,
      quietEnd: opts.quietHours?.quietEnd || IDLE_SOCIAL_DEFAULTS.quietEnd,
    };
    this.state = emptyState();
    this._runningNightly = false;
    this.load();
  }

  sharedDir() {
    return join(this.rootDir, 'shared');
  }

  agentsSharedPath() {
    return join(this.rootDir, 'AGENTS-SHARED.md');
  }

  load() {
    if (!existsSync(this.statePath)) return;
    try {
      const raw = JSON.parse(readFileSync(this.statePath, 'utf8'));
      if (raw && typeof raw === 'object') {
        const base = emptyState();
        this.state = {
          ...base,
          ...raw,
          triggers: { ...base.triggers, ...(raw.triggers || {}), nightly: { ...base.triggers.nightly, ...(raw.triggers?.nightly || {}) } },
          sectionMap: { ...(raw.sectionMap || {}) },
          blocks: { ...(raw.blocks || {}) },
          hardRules: { ...(raw.hardRules || {}) },
          processed: { ...(raw.processed || {}) },
          recentAdds: Array.isArray(raw.recentAdds) ? raw.recentAdds : [],
        };
      }
    } catch (error) {
      try { copyFileSync(this.statePath, `${this.statePath}.corrupt-${Date.now()}`); } catch { /* 不阻断 */ }
      this.log({ at: iso(this.now()), action: 'shared-sync-load-failed', error: error?.message || String(error) });
    }
  }

  saveState() {
    mkdirSync(join(this.statePath, '..'), { recursive: true });
    if (existsSync(this.statePath)) {
      try { copyFileSync(this.statePath, `${this.statePath}.bak`); } catch { /* 不阻断 */ }
    }
    const tmp = `${this.statePath}.tmp-${process.pid}`;
    writeFileSync(tmp, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8');
    renameSync(tmp, this.statePath);
  }

  /** 写文件（原子写 + .bak；可选首次时间戳备份；内容没变直接返回 false 不碰 mtime）。 */
  writeTextFile(filePath, content, { timestampedBackup = false, now = this.now() } = {}) {
    const prev = existsSync(filePath) ? readFileSync(filePath, 'utf8') : null;
    if (prev === content) return false;
    mkdirSync(join(filePath, '..'), { recursive: true });
    if (prev !== null) {
      copyFileSync(filePath, `${filePath}.bak`);
      if (timestampedBackup) {
        const tsPath = `${filePath}.bak-${localStamp(new Date(now))}`;
        if (!existsSync(tsPath)) copyFileSync(filePath, tsPath); // 同一分钟保留最早一次改前快照，不被后续中间态覆盖
      }
    }
    const tmp = `${filePath}.tmp-${process.pid}`;
    writeFileSync(tmp, content, 'utf8');
    renameSync(tmp, filePath);
    return true;
  }

  readAgentsShared() {
    const p = this.agentsSharedPath();
    return existsSync(p) ? readFileSync(p, 'utf8') : skeletonAgentsShared();
  }

  /** 计算并写入 AGENTS-SHARED 自动规矩块与索引行（按 sectionFiles 补索引）。 */
  #flushAgentsShared({ sectionFiles = [], timestampedBackup = false, now = this.now() } = {}) {
    let md = this.readAgentsShared();
    const entries = Object.entries(this.state.hardRules)
      .sort((a, b) => (a[1].order || 0) - (b[1].order || 0) || String(b[1].at || '').localeCompare(String(a[1].at || '')))
      .slice(0, MAX_HARD_RULE_LINES)
      .map(([, v]) => v.text);
    md = upsertHardRulesBlock(md, entries);
    for (const s of sectionFiles) {
      const res = ensureIndexRow(md, s.file, s.heading, s.layer, s.summary);
      md = res.content;
    }
    this.writeTextFile(this.agentsSharedPath(), md, { timestampedBackup, now });
  }

  #ensureSectionMapped(key, heading, layerLabel, summary) {
    if (this.state.sectionMap[key]) return this.state.sectionMap[key];
    mkdirSync(this.sharedDir(), { recursive: true });
    // 1) 先找目录里已带同标题的分册（防状态文件丢失后重复建分册）
    const files = readdirSync(this.sharedDir()).filter((f) => /^sec-\d+\.md$/.test(f)).sort();
    for (const f of files) {
      try {
        if (readFileSync(join(this.sharedDir(), f), 'utf8').includes(heading)) {
          this.state.sectionMap[key] = f;
          return f;
        }
      } catch { /* 读失败看下一个 */ }
    }
    // 2) 分配最小 >=19 且未占用的 sec 编号
    let n = 19;
    const usedNames = new Set(files);
    while (usedNames.has(`sec-${n}.md`)) n += 1;
    const file = `sec-${n}.md`;
    this.state.sectionMap[key] = file;
    this.#writeSectionFile(file, heading);
    this.#flushAgentsShared({ sectionFiles: [{ file, heading, layer: layerLabel, summary }] });
    return file;
  }

  #sectionForDomain(domainInput) {
    const domain = String(domainInput || '').toUpperCase();
    if (FIXED_SECTIONS[domain]) return FIXED_SECTIONS[domain].file;
    return this.#ensureSectionMapped('IDEA', GENERAL_SECTION_HEADING, '经验层', '联想方法、综合经验与每日自动汇总');
  }

  #sectionMeta(file) {
    for (const v of Object.values(FIXED_SECTIONS)) {
      if (v.file === file) return { file, heading: v.heading, layer: v.layer, summary: v.summary };
    }
    if (file === this.state.sectionMap.HELPER) {
      return { file, heading: HELPER_SECTION_HEADING, layer: '规矩层', summary: '慢任务思考与找帮手规矩（协助席位优先、不抢锁、会议兜底）' };
    }
    return { file, heading: GENERAL_SECTION_HEADING, layer: '经验层', summary: '联想方法、综合经验与每日自动汇总' };
  }

  #writeSectionFile(file, heading, { timestampedBackup = false, now = this.now() } = {}) {
    const full = join(this.sharedDir(), file);
    let md = existsSync(full) ? readFileSync(full, 'utf8') : `${heading}\n`;
    const entries = Object.values(this.state.blocks[file] || {});
    entries.sort((a, b) => (a.rank || 0) - (b.rank || 0) || String(b.at || '').localeCompare(String(a.at || '')));
    const lines = entries.slice(0, MAX_SECTION_BLOCK_LINES).map((e) => e.text);
    md = upsertMarkedBlock(md, SECTION_BLOCK_ID, lines);
    return this.writeTextFile(full, md, { timestampedBackup, now });
  }

  #putSectionEntry(file, key, text, { rank = 2, at = this.now(), timestampedBackup = false } = {}) {
    if (!this.state.blocks[file]) this.state.blocks[file] = {};
    this.state.blocks[file][key] = { text, rank, at: iso(at) };
    const meta = this.#sectionMeta(file);
    this.#writeSectionFile(file, meta.heading, { timestampedBackup, now: at });
  }

  #putHardRule(key, text, now, { timestampedBackup = false, fixedOrder = null } = {}) {
    this.state.hardRules[key] = {
      text,
      at: iso(now),
      order: fixedOrder !== null ? fixedOrder : 100 + (Number(this.state.hardOrder || 0)) / 1000 + 1,
    };
    this.state.hardOrder = Number(this.state.hardOrder || 0) + 1;
    this.#flushAgentsShared({ timestampedBackup, now });
  }

  #pushRecentAdd(record) {
    this.state.recentAdds.unshift(record);
    if (this.state.recentAdds.length > MAX_RECENT_ADDS) this.state.recentAdds.length = MAX_RECENT_ADDS;
  }

  #touchLibrarySync(itemId, info, now) {
    if (typeof this.library.markSharedSync === 'function') {
      try { this.library.markSharedSync(itemId, info, now); } catch { /* 不阻断 */ }
    }
  }

  /** 把一条全局经验条目写入对应分册（及命中时的规矩层），返回写入目标与规矩层判定。 */
  #recordExperienceToFiles(item, trigger, now) {
    const file = this.#sectionForDomain(item.domain);
    const ruleCheck = shouldEnterRuleLayer(item);
    const evShort = short(item.evidence, 90);
    this.#putSectionEntry(file, `gx:${item.id}`, `- [${item.tier}][${item.domain}] ${item.tip}（标签：${(item.tags || []).join('/')}；证据：${evShort}；${TRIGGER_LABELS[trigger] || trigger}）`, {
      rank: { T2: 0, T1: 1, T0: 2 }[item.tier] ?? 2,
      at: now,
    });
    const targets = [`shared/${file}`];
    if (ruleCheck.enter) {
      this.#putHardRule(`gx:${item.id}`, `- ${item.tip}（${item.domain} · 证据：${short(item.evidence, 60)}）→ ${file}`, now);
      targets.unshift('AGENTS-SHARED.md（规矩层）');
    }
    this.#flushAgentsShared();
    this.#touchLibrarySync(item.id, { at: iso(now), files: targets, ruleLayer: ruleCheck.enter, trigger }, now);
    return { targets, ruleLayer: ruleCheck.enter, ruleReason: ruleCheck.reason };
  }

  /** 首次落地：把 Pirten 新规与找帮手规矩同步进规矩层（幂等，备份 .bak-MMDD-HHMM）。 */
  ensureInitialRules(now = this.now()) {
    if (this.state.initialRulesSyncedAt) return { ok: true, seeded: false, syncedAt: this.state.initialRulesSyncedAt };
    const timestampedBackup = true;
    // 先在任何内部写盘（含分册映射登记索引）之前，把 AGENTS-SHARED.md 的改前快照固定下来
    const agentsPath = this.agentsSharedPath();
    if (existsSync(agentsPath)) {
      const tsBak = `${agentsPath}.bak-${localStamp(new Date(now))}`;
      if (!existsSync(tsBak)) copyFileSync(agentsPath, tsBak);
    }
    const helperFile = this.#ensureSectionMapped('HELPER', HELPER_SECTION_HEADING, '规矩层', '慢任务思考与找帮手规矩（协助席位优先、不抢锁、会议兜底）');
    const fixedOrderBase = 0; // 固定排最前，不被后续经验挤掉

    PIR_NEW_RULES.forEach((r, i) => {
      this.state.hardRules[`rule:${r.key}`] = { text: `- ${r.text} → sec-03.md`, at: iso(now), order: fixedOrderBase + i };
      this.state.blocks['sec-03.md'] = this.state.blocks['sec-03.md'] || {};
      this.state.blocks['sec-03.md'][`rule:${r.key}`] = {
        text: `- [Pirten新规] ${r.text}（出处：${r.ref}）`,
        rank: -10 + i,
        at: iso(now),
      };
    });
    HELPER_RULES.forEach((r, i) => {
      this.state.hardRules[`rule:${r.key}`] = { text: `- ${r.text} → ${helperFile}`, at: iso(now), order: fixedOrderBase + 10 + i };
      this.state.blocks[helperFile] = this.state.blocks[helperFile] || {};
      this.state.blocks[helperFile][`rule:${r.key}`] = {
        text: `- ${r.text}（出处：${r.ref}）`,
        rank: i,
        at: iso(now),
      };
    });

    this.#writeSectionFile('sec-03.md', FIXED_SECTIONS.PIR.heading, { timestampedBackup, now });
    this.#writeSectionFile(helperFile, HELPER_SECTION_HEADING, { timestampedBackup, now });
    this.state.initialRulesSyncedAt = iso(now);
    this.#flushAgentsShared({
      timestampedBackup,
      now,
      sectionFiles: [
        { file: 'sec-03.md', ...FIXED_SECTIONS.PIR },
        { file: helperFile, heading: HELPER_SECTION_HEADING, layer: '规矩层', summary: '慢任务思考与找帮手规矩（协助席位优先、不抢锁、会议兜底）' },
      ].map((x) => ({ file: x.file, heading: x.heading, layer: x.layer, summary: x.summary })),
    });

    this.#pushRecentAdd({
      id: `sa-rules-${now}`,
      trigger: 'rules',
      triggerLabel: TRIGGER_LABELS.rules,
      kind: 'rule-layer',
      title: `Pirten 新规 ${PIR_NEW_RULES.length} 条 + 找帮手规矩 ${HELPER_RULES.length} 条已同步规矩层`,
      targets: ['AGENTS-SHARED.md（规矩层）', 'shared/sec-03.md', `shared/${helperFile}`],
      ruleLayer: true,
      decidedBy: 'Muse',
      decisionReason: '按任务要求直接落地到规矩层常带区与对应分册，不生成请示卡、不删原有硬边界',
      at: iso(now),
    });
    this.saveState();
    return { ok: true, seeded: true, syncedAt: this.state.initialRulesSyncedAt, helperFile };
  }

  /** 触发 1：入库同步（幂等键 ingest:<itemId>）。 */
  onIngest(item, now = this.now()) {
    if (!item || !item.id) return { ok: false, trigger: 'ingest', skipped: true, reason: '缺少条目 id' };
    const key = `ingest:${item.id}`;
    if (this.state.processed[key]) {
      return { ok: true, trigger: 'ingest', skipped: true, idempotent: true, reason: '该经验条目已完成入库同步' };
    }
    if (hasSensitivePattern(`${item.tip || ''} ${item.evidence || ''}`)) {
      this.state.triggers.ingest.count += 1;
      this.state.triggers.ingest.lastAt = iso(now);
      this.state.processed[key] = { at: iso(now), trigger: 'ingest' };
      this.#pushRecentAdd({
        id: `sa-${item.id}`,
        trigger: 'ingest',
        triggerLabel: TRIGGER_LABELS.ingest,
        kind: 'experience-guarded',
        title: '含敏感特征条目已只保留在本地经验库，未写入 AGENTS-SHARED',
        domain: item.domain,
        tier: item.tier,
        experienceId: item.id,
        targets: [],
        ruleLayer: false,
        decidedBy: 'Muse',
        decisionReason: '命中密钥/token 赋值等敏感特征，按数据边界规矩不写共享文件（本地经验库留档）',
        at: iso(now),
      });
      this.saveState();
      return { ok: true, trigger: 'ingest', guarded: true, reason: '敏感特征拦截，未写共享文件' };
    }
    const r = this.#recordExperienceToFiles(item, 'ingest', now);
    this.state.triggers.ingest.count += 1;
    this.state.triggers.ingest.lastAt = iso(now);
    this.state.processed[key] = { at: iso(now), trigger: 'ingest' };
    this.#pushRecentAdd({
      id: `sa-${item.id}`,
      trigger: 'ingest',
      triggerLabel: TRIGGER_LABELS.ingest,
      kind: 'experience',
      title: item.tip,
      domain: item.domain,
      tier: item.tier,
      experienceId: item.id,
      targets: r.targets,
      ruleLayer: r.ruleLayer,
      decidedBy: 'Muse',
      decisionReason: r.ruleLayer ? r.ruleReason : `按领域 ${item.domain} 归入分册；${r.ruleReason}`,
      at: iso(now),
    });
    this.saveState();
    return { ok: true, trigger: 'ingest', skipped: false, experienceId: item.id, targets: r.targets, ruleLayer: r.ruleLayer };
  }

  #findLibraryMatch(tip, now) {
    const fp = tipFingerprint(tip);
    if (!fp) return null;
    return this.library.state.items.find((it) => it.status !== 'retired' && tipFingerprint(it.tip) === fp) || null;
  }

  #tagsFor(domain, extraTags = []) {
    const base = [domain];
    const merged = [];
    for (const t of [...(Array.isArray(extraTags) ? extraTags : []), ...base]) {
      const s = short(t, 20);
      if (s && !merged.includes(s)) merged.push(s);
      if (merged.length >= 3) break;
    }
    return merged;
  }

  /** 触发 2：验收通过同步（幂等键 acceptance:<taskId>；结论不足/敏感时只记脱敏台账）。 */
  onAcceptance({ task, seatId }, now = this.now()) {
    if (!task || !task.id) return { ok: false, trigger: 'acceptance', skipped: true, reason: '缺少 task' };
    const key = `acceptance:${task.id}`;
    if (this.state.processed[key]) {
      return { ok: true, trigger: 'acceptance', skipped: true, idempotent: true, reason: '该任务验收通过已同步过' };
    }
    const raw = short(task.conclusion || task.note || '', 400);
    const sensitive = hasSensitivePattern(`${raw} ${task.title || ''}`);
    const domain = inferDomain(`${task.title || ''} ${task.brief || ''} ${raw}`, task.domain);
    const file = this.#sectionForDomain(domain);
    const tip = sensitive ? '' : distillTip(raw);
    const targets = [];
    let experienceId = null;
    let mode = 'ledger';
    let decisionReason = '';

    if (tip && !isPlaceholderConclusion(raw) && !sensitive) {
      const existing = this.#findLibraryMatch(tip, now);
      const evidence = `验收通过 ${iso(now).slice(0, 16)}：任务 ${task.id}「${short(task.title, 30)}」由 ${seatId || task.seatId || '未知席位'} 报 done（${short(raw, 60)}）`;
      if (existing) {
        const v = this.library.recordVerification(existing.id, evidence, now, { promoteAt: 3 });
        experienceId = existing.id;
        mode = 'merged';
        decisionReason = `同技巧指纹已在库（${existing.id}），Muse 决定合并复验证据并刷新 90 天基准${v?.promoted ? '，满 3 次独立复验自动晋级 T2' : `（累计验证 ${v?.item?.verifiedCount || 1} 次，满 3 次升 T2）`}`;
      } else {
        const created = this.library.add({
          domain,
          tier: 'T1',
          tags: this.#tagsFor(domain, task.tags),
          tip,
          detail: short(task.brief || task.title || '', 200),
          evidence,
          source: 'acceptance-sync',
        }, now);
        experienceId = created.id;
        mode = 'created';
        decisionReason = `验收结论具体可复用，Muse 自主提炼入经验库 T1（3 次独立复验自动升 T2），无需请示`;
      }
      this.#touchLibrarySync(experienceId, { at: iso(now), trigger: 'acceptance', taskId: task.id }, now);
    } else {
      decisionReason = sensitive
        ? '结论命中敏感特征，Muse 决定只在本地写脱敏验收台账，不把敏感内容带进共享规矩文件与经验库'
        : '验收结论为空或少于 6 字，Muse 决定不塞空经验进经验库，仅记录验收台账';
    }

    const secLine = experienceId
      ? `- [${domain}] ${tip}（验收通过：任务 ${task.id} / 席位 ${seatId || task.seatId || '?'}；经验库 ${experienceId}；证据：验收结论）`
      : `- [验收台账] ${short(task.title, 40)} 由 ${seatId || task.seatId || '?'} 报 done（${sensitive ? '结论含敏感特征已留本地' : '结论过短未入库'}；${iso(now).slice(0, 16)}；任务 ${task.id}）`;
    this.#putSectionEntry(file, experienceId ? `gx:${experienceId}` : `acc:${task.id}`, secLine, { rank: experienceId ? 1 : 3, at: now });
    targets.push(`shared/${file}`);
    let ruleLayer = false;
    if (experienceId) {
      const libItem = this.library.state.items.find((x) => x.id === experienceId);
      const rc = libItem ? shouldEnterRuleLayer(libItem) : { enter: false };
      if (rc.enter && libItem) {
        this.#putHardRule(`gx:${experienceId}`, `- ${libItem.tip}（${domain} · 验收证据：任务 ${task.id}）→ ${file}`, now);
        targets.unshift('AGENTS-SHARED.md（规矩层）');
        ruleLayer = true;
      }
    }
    this.#flushAgentsShared();

    this.state.triggers.acceptance.count += 1;
    this.state.triggers.acceptance.lastAt = iso(now);
    this.state.processed[key] = { at: iso(now), trigger: 'acceptance', experienceId };
    this.#pushRecentAdd({
      id: `sa-acc-${task.id}`,
      trigger: 'acceptance',
      triggerLabel: TRIGGER_LABELS.acceptance,
      kind: experienceId ? 'experience' : 'acceptance-note',
      mode,
      title: experienceId ? tip : `验收台账：${short(task.title, 40)}`,
      domain,
      tier: experienceId ? this.library.state.items.find((x) => x.id === experienceId)?.tier : null,
      experienceId,
      targets,
      ruleLayer,
      decidedBy: 'Muse',
      decisionReason,
      at: iso(now),
    });
    this.saveState();
    return { ok: true, trigger: 'acceptance', skipped: false, mode, experienceId, targets, ruleLayer };
  }

  /** tick 周期调用：只在夜间静默窗口内且今夜未跑过时执行（本地写文件，不外呼模型）。 */
  maybeRunNightly(now = this.now()) {
    const date = new Date(now);
    if (!inQuietHours(date, this.quietHours)) {
      return { ok: true, ran: false, skipped: true, reason: `当前不在夜间静默窗口（${this.quietHours.quietStart}–${this.quietHours.quietEnd}）` };
    }
    const nk = nightKeyFor(now);
    if (this.state.triggers.nightly.lastNightKey === nk) {
      return { ok: true, ran: false, skipped: true, reason: '今夜已完成自动汇总（幂等跳过）', nightKey: nk };
    }
    return this.#executeNightly(now, nk, { auto: true, markNightKey: true });
  }

  /** 手动/接口入口：默认等同 maybeRunNightly（守窗口与幂等）；force=true 可白天手动跑一次（白天不占用今夜自动窗口）。 */
  runNightly(now = this.now(), { force = false } = {}) {
    if (force !== true) return this.maybeRunNightly(now);
    const nk = nightKeyFor(now);
    const inQ = inQuietHours(new Date(now), this.quietHours);
    return this.#executeNightly(now, nk, { auto: false, force: true, markNightKey: inQ });
  }

  #executeNightly(now, nk, { auto, force, markNightKey }) {
    if (this._runningNightly) return { ok: true, ran: false, skipped: true, reason: '夜间汇总正在执行中' };
    this._runningNightly = true;
    try {
      const generalFile = this.#sectionForDomain('IDEA');
      const summary = { nightKey: nk, auto, force, addedCount: 0, mergedCount: 0, promotedCount: 0, retiredCount: 0, addedIds: [] };
      const schedState = this.getSchedulerState() || {};
      const addedExperienceIds = [];

      // A) 把未入库过的 done 经验（有具体结论）提炼进经验库
      const doneExps = (Array.isArray(schedState.experiences) ? schedState.experiences : [])
        .filter((e) => e && e.outcome === 'done' && !isPlaceholderConclusion(e.detail) && !hasSensitivePattern(`${e.detail} ${e.title || ''}`))
        .slice(0, 12);
      for (const exp of doneExps) {
        const pk = `night-exp:${exp.id}`;
        if (this.state.processed[pk]) continue;
        const tip = distillTip(exp.detail);
        if (!tip) continue;
        const domain = inferDomain(`${exp.title || ''} ${tip}`, null);
        let entryId;
        const existing = this.#findLibraryMatch(tip, now);
        if (existing) {
          this.library.recordVerification(existing.id, `夜里汇总 ${nk} 再次命中任务 ${exp.taskId || '?'} 同技巧`, now, { promoteAt: 3 });
          entryId = existing.id;
          summary.mergedCount += 1;
        } else {
          const created = this.library.add({
            domain,
            tier: 'T1',
            tags: this.#tagsFor(domain, ['夜里汇总']),
            tip,
            detail: short(exp.title || '', 200),
            evidence: `夜里汇总 ${nk}：任务 ${exp.taskId || '未知'}（${short(exp.title || '', 30)}）结论 ${short(exp.detail, 60)}`,
            source: 'nightly-sync',
          }, now);
          entryId = created.id;
          summary.addedCount += 1;
          addedExperienceIds.push(created.id);
          summary.addedIds.push(created.id);
        }
        this.state.processed[pk] = { at: iso(now), trigger: 'nightly', experienceId: entryId };
      }

      // B) 慢任务思考模式：同夜 no-reply 且派帮手的思考 >=2 次，沉淀一条调度经验
      const thoughts = Array.isArray(schedState.thoughts) ? schedState.thoughts : [];
      const helperNoReply = thoughts.filter((t) => t && t.kind === 'no-reply' && t.disposition === 'helper-seat');
      const thoughtPk = `night-thoughts:${nk}`;
      if (helperNoReply.length >= 2 && !this.state.processed[thoughtPk]) {
        const ids = helperNoReply.slice(0, 6).map((t) => t.id).filter(Boolean).join('、');
        const tip = `久未回复类慢任务在同一周期多次出现（本周期样本 ${helperNoReply.length} 次）时，统一走在线空闲普通席位协助且不抢原文件锁，避免逐条人工催问`;
        const existing = this.#findLibraryMatch(tip, now);
        if (existing) {
          this.library.recordVerification(existing.id, `夜里汇总 ${nk} 样本 ${ids}`, now, { promoteAt: 3 });
          summary.mergedCount += 1;
        } else {
          const created = this.library.add({
            domain: 'WIRE',
            tier: 'T1',
            tags: this.#tagsFor('WIRE', ['慢任务', '找帮手']),
            tip,
            detail: '来自调度台慢任务思考记录的跨任务共性归纳',
            evidence: `夜里汇总 ${nk} 思考记录 ${ids}（no-reply 派帮手 ${helperNoReply.length} 次）`,
            source: 'nightly-sync',
          }, now);
          summary.addedCount += 1;
          addedExperienceIds.push(created.id);
          summary.addedIds.push(created.id);
        }
        this.state.processed[thoughtPk] = { at: iso(now), trigger: 'nightly' };
      }

      // C) 高频引用晋级：T1 且被派活引用 >=5 次 → 升 T2（Muse 自主决定）
      for (const item of this.library.state.items) {
        if (item.status !== 'retired' && item.tier === 'T1' && (Number(item.useCount) || 0) >= 5) {
          if (typeof this.library.promoteTier === 'function' && this.library.promoteTier(item.id, 'T2', `被派活引用 ${item.useCount} 次，夜里汇总自动升 T2`, now)) {
            summary.promotedCount += 1;
          }
        }
      }

      // D) 90 天淘汰
      summary.retiredCount = this.library.pruneExpired(now).length;

      // E) 写分册：新入库/复验条目已在库，写进对应分册 + 综合汇总行
      for (const id of addedExperienceIds) {
        const it = this.library.state.items.find((x) => x.id === id);
        if (!it) continue;
        const f = this.#sectionForDomain(it.domain);
        this.#putSectionEntry(f, `gx:${it.id}`, `- [${it.tier}][${it.domain}] ${it.tip}（标签：${(it.tags || []).join('/')}；证据：${short(it.evidence, 90)}；夜里汇总 ${nk}）`, {
          rank: { T2: 0, T1: 1, T0: 2 }[it.tier] ?? 2,
          at: now,
        });
        this.#touchLibrarySync(it.id, { at: iso(now), files: [`shared/${f}`], trigger: 'nightly' }, now);
        this.#pushRecentAdd({
          id: `sa-night-${nk}-${it.id}`,
          trigger: 'nightly',
          triggerLabel: TRIGGER_LABELS.nightly,
          kind: 'experience',
          title: it.tip,
          domain: it.domain,
          tier: it.tier,
          experienceId: it.id,
          targets: [`shared/${f}`],
          ruleLayer: false,
          decidedBy: 'Muse',
          decisionReason: '夜间汇总从真实任务经验/思考样本提炼入库，带任务或思考 ID 证据，不硬凑条数',
          at: iso(now),
        });
      }

      summary.decisionReason = `Muse 夜间汇总自主完成：从 ${doneExps.length} 条候选任务经验与思考记录中提炼新增 ${summary.addedCount} 条、合并复验 ${summary.mergedCount} 条、高频引用晋级 T2 ${summary.promotedCount} 条、90 天淘汰 ${summary.retiredCount} 条；全程本地写文件不外呼模型、不请示`;
      this.#putSectionEntry(generalFile, `night-summary:${nk}`, `- [夜里汇总 ${nk}] 新入库 ${summary.addedCount} 条 · 复验合并 ${summary.mergedCount} 条 · 晋级 T2 ${summary.promotedCount} 条 · 90 天淘汰 ${summary.retiredCount} 条（${auto ? 'tick 自动触发' : '手动触发'}，${iso(now)}）`, { rank: -1, at: now });
      this.#flushAgentsShared({
        sectionFiles: [{ file: generalFile, ...this.#sectionMeta(generalFile) }],
      });

      const trig = this.state.triggers.nightly;
      trig.count += 1;
      trig.lastAt = iso(now);
      if (markNightKey) trig.lastNightKey = nk;
      trig.lastSummary = summary;
      this.#pushRecentAdd({
        id: `sa-night-summary-${nk}-${now}`,
        trigger: 'nightly',
        triggerLabel: TRIGGER_LABELS.nightly,
        kind: 'nightly-summary',
        title: `夜里汇总 ${nk}：新增 ${summary.addedCount} 条 / 复验合并 ${summary.mergedCount} 条 / 升 T2 ${summary.promotedCount} 条 / 淘汰 ${summary.retiredCount} 条`,
        targets: [`shared/${generalFile}`],
        ruleLayer: false,
        decidedBy: 'Muse',
        decisionReason: summary.decisionReason,
        at: iso(now),
      });
      this.saveState();
      return { ok: true, ran: true, nightKey: nk, summary };
    } finally {
      this._runningNightly = false;
    }
  }

  view(limitInput) {
    const limit = Math.max(1, Math.min(200, Number(limitInput) || 30));
    const now = this.now();
    return {
      enabled: true,
      autoDecide: true,
      quietWindow: `${this.quietHours.quietStart}–${this.quietHours.quietEnd}`,
      inQuietWindowNow: inQuietHours(new Date(now), this.quietHours),
      note: '三触发自动更新全局经验库 + AGENTS-SHARED（规矩层与分册），Muse 自主决定不用请示；夜间汇总只在窗口内本地写文件不外呼',
      triggers: {
        ingest: { ...this.state.triggers.ingest, label: TRIGGER_LABELS.ingest },
        acceptance: { ...this.state.triggers.acceptance, label: TRIGGER_LABELS.acceptance },
        nightly: { ...this.state.triggers.nightly, label: TRIGGER_LABELS.nightly },
      },
      rules: {
        initialSyncedAt: this.state.initialRulesSyncedAt,
        pirNewCount: PIR_NEW_RULES.length,
        helperCount: HELPER_RULES.length,
        pirRules: PIR_NEW_RULES.map((r) => r.text),
        helperRules: HELPER_RULES.map((r) => r.text),
      },
      sectionMap: clone(this.state.sectionMap),
      recentAdds: this.state.recentAdds.slice(0, limit).map(clone),
      counts: {
        recentAddCount: this.state.recentAdds.length,
        processedCount: Object.keys(this.state.processed).length,
      },
    };
  }
}
