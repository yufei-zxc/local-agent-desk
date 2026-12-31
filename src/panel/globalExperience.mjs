/**
 * 全局经验库（工作台推进第 2 位）
 *
 * 规则：
 *  1. 条目格式：一条一技巧（tip 单条可执行做法）+ 必填证据（evidence 出处文件/实测/commit）；
 *     领域编号（domain，如 3D / PIR / WIRE / IDEA，统一大写）+ 标签 tags（1~3 个，超过 3 个拒绝）；
 *  2. T0 / T1 / T2 分级：注入优先级严格 T2 → T1 → T0（T2 优先），同分级内按任务相关度排序；
 *  3. 派活注入 3~5 条：所有真实领活入口（#assignToSeat）统一注入并写 task.experienceTips /
 *     task.experienceBlock；桥接拉待办给预览（不重复计数）；库内 active 不足 3 条时按实际给并标 shortfall；
 *  4. 90 天淘汰：超过 90 天未使用（lastUsedAt）且未更新（updatedAt）的条目自动转 retired（留痕不硬删），
 *     查询/预览/注入一律只用 active 且未超期条目；
 *  5. 首批种子覆盖四领域：3D 打分（3D）、Pirten 纪律（PIR）、接线经验（WIRE）、联想思想（IDEA），
 *     每条种子 evidence 指向仓库真实文件段落或实测 commit/记录，不编造。
 *
 * 持久化：sessions/global-experience.json（原子写 + .bak），首次创建自动播种；已存在文件不重复塞种子。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const EXPERIENCE_TIERS = Object.freeze(['T2', 'T1', 'T0']); // 数组顺序即注入优先级：T2 优先
export const TIER_RANK = Object.freeze({ T2: 0, T1: 1, T0: 2 });
export const TIER_LABELS = Object.freeze({
  T2: 'T2 核心实战技巧（注入最优先）',
  T1: 'T1 流程参数规范',
  T0: 'T0 基础参考与边界说明',
});
export const MAX_TAGS = 3;
export const MAX_AGE_DAYS = 90;
export const MAX_AGE_MS = MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
export const INJECT_MIN = 3;
export const INJECT_MAX = 5;

export const DOMAIN_LABELS = Object.freeze({
  '3D': '3D 打分',
  PIR: 'Pirten 纪律',
  WIRE: '接线经验',
  IDEA: '联想思想',
});

const DOMAIN_RE = /^[A-Z0-9][A-Z0-9-]{0,15}$/;

export class ExperienceLibraryError extends Error {
  constructor(message, field = 'root', status = 400, code = 'experience-bad-request') {
    super(message);
    this.name = 'ExperienceLibraryError';
    this.field = field;
    this.status = status;
    this.code = code;
  }
}

function iso(now) {
  return new Date(now).toISOString();
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function str(v, max) {
  return String(v ?? '').trim().slice(0, max);
}

export function normalizeDomain(v) {
  const d = str(v, 20).toUpperCase();
  if (!DOMAIN_RE.test(d)) {
    throw new ExperienceLibraryError('领域编号 domain 须为 1~16 位字母/数字/连字符（如 3D、PIR、WIRE、IDEA）', 'domain', 400, 'bad-domain');
  }
  return d;
}

export function normalizeTier(v) {
  const t = str(v || 'T1', 4).toUpperCase();
  if (!Object.hasOwn(TIER_RANK, t)) {
    throw new ExperienceLibraryError('分级 tier 只支持 T0 / T1 / T2', 'tier', 400, 'bad-tier');
  }
  return t;
}

export function normalizeTags(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) {
    throw new ExperienceLibraryError('标签 tags 必须是字符串数组', 'tags', 400, 'bad-tags');
  }
  const tags = [];
  for (const raw of v) {
    const t = str(raw, 24);
    if (t && !tags.includes(t)) tags.push(t);
  }
  if (tags.length > MAX_TAGS) {
    throw new ExperienceLibraryError(`标签最多 ${MAX_TAGS} 个（当前 ${tags.length} 个）`, 'tags', 400, 'tags-too-many');
  }
  return tags;
}

export function isExpiredEntry(item, now) {
  const baseRaw = item.lastUsedAt || item.updatedAt || item.createdAt;
  const base = Date.parse(baseRaw || '');
  if (!Number.isFinite(base)) return true;
  return now - base > MAX_AGE_MS;
}

export function isUsable(item, now) {
  return Boolean(item) && item.status !== 'retired' && !isExpiredEntry(item, now);
}

/** 首批种子：4 领域 × 3 条「一条一技巧」，每条带真实出处证据，覆盖 T2/T1/T0。 */
export const SEED_EXPERIENCES = Object.freeze([
  // ---- 3D 打分（domain: 3D）
  {
    domain: '3D',
    tier: 'T2',
    tags: ['3D', '打分'],
    tip: '参考图还原按部位做 100 分制打分，形与色分开计算，总分达到 90 分才算合格。',
    evidence: 'shared/sec-18.md 第 2 行（2027-01-01 同步，出处 reference-score：参考图 100 分部位打分，形色分算，90 分合格）',
  },
  {
    domain: '3D',
    tier: 'T1',
    tags: ['3D', '叠图'],
    tip: '打分不达标时把模型渲染图与参考图叠图看差，按像素偏差位置定位问题再改，不凭肉眼猜。',
    evidence: 'shared/sec-18.md 第 2 行（叠图看差定位偏差；工具链 GNM + Blender）',
  },
  {
    domain: '3D',
    tier: 'T0',
    tags: ['3D', '交接'],
    tip: '3D 任务交接还回后先读 3D 技巧区与出处 reference-score 再开工，出处保留不整篇复制原文。',
    evidence: 'shared/sec-18.md 第 3 行（出处 reference-score，保留出处不整篇复制；gm 交还时先读此技巧再开工）',
  },

  // ---- Pirten 纪律（domain: PIR）
  {
    domain: 'PIR',
    tier: 'T2',
    tags: ['Pirten', 'R1R2'],
    tip: '外部模型每单按 R1 完整实现 → R2(-Continue) 边界审查与补测双轮闭环，验收 r2.exit=0、water=healthy（user≥2、assistant≥15）、node --check 与 npm test 全过才收。',
    evidence: 'shared/sec-03.md 流程与达标段 + shared/sec-09.md 会话结构（R1+R2 双轮闭环判合格标准）',
  },
  {
    domain: 'PIR',
    tier: 'T2',
    tags: ['Pirten', '续跑'],
    tip: '遇 ETIMEDOUT 等 60 秒带 -Continue 续原会话最多 2 次，绝不单句 ping 探活或对短会话无脑重试。',
    evidence: 'shared/sec-10.md 错题本第 1 条 + shared/sec-17.md 教训（Muse 2026-12-31 单句重试留 4 条短会话）',
  },
  {
    domain: 'PIR',
    tier: 'T1',
    tags: ['Pirten', '门禁'],
    tip: '派外部模型前先过 topic-gate（exit 0）与 preflight.mjs scan（exit 0），夹具只用数字和简单英文标识，命中密钥/敏感字段立即留本地不绕过。',
    evidence: 'shared/sec-15.md 实操检查清单 1–4 条 + shared/sec-11.md 三层门禁（preflight 必须带 scan 子命令）',
  },
  {
    domain: 'PIR',
    tier: 'T1',
    tags: ['Pirten', 'neon'],
    tip: 'neon 波次用 concurrency 6、stagger 20s、maxRetry 2、retryWaitSec 60s、maxMin 40，opencode run 必须关闭 stdin；暂停期恢复前只开单路。',
    evidence: 'shared/sec-03.md 波次与 neon 行（opencode run 必须关 stdin）+ 线上 overflow-config gear=paused neonLanes=1 配置',
  },
  {
    domain: 'PIR',
    tier: 'T0',
    tags: ['Pirten', '额度'],
    tip: '账号并发与免费额度结论会过期，使用前以当日仪表盘实测为准，S 档按每 $600 跨日累计复核续额而非零点清零。',
    evidence: 'shared/sec-06.md 账号与额度（12-30 称不限额、12-31 撞当日免费额度用完实测）+ shared/sec-03.md 额度行',
  },

  // ---- 接线经验（domain: WIRE）
  {
    domain: 'WIRE',
    tier: 'T2',
    tags: ['panel', '重启'],
    tip: '本机 panel 无常驻看门狗：杀进程后不会自愈，须确认旧 pid 退出后用 sessions/spawn-panel.mjs 拉起；查含 NUL 字节的 panel.log 用 grep -a。',
    evidence: '2027-01-01 接管实测：panel.log 第 2483–2505 行证据找回（grep -an）与 spawn-panel.mjs 恢复 health 200 实测记录',
  },
  {
    domain: 'WIRE',
    tier: 'T2',
    tags: ['桥接', 'TTL'],
    tip: '桥接席位心跳 TTL 为 120 秒，长任务超期后交活接不到下一活；report 与 heartbeat 都必须刷新 seat.at，交活先落盘证据再 tick 领下一活。',
    evidence: 'commit 7300b8e（CI run 53032807388 全绿，tests/muse-dispatch.mjs 216 项含超 TTL 交活链式实测）',
  },
  {
    domain: 'WIRE',
    tier: 'T1',
    tags: ['桥接', '令牌'],
    tip: '调桥接接口带请求头 authorization: Bearer <bridge.token JSON 的 token 字段>，先心跳再领活；body 只发白名单字段，多余字段会收 400。',
    evidence: '2027-01-01 桥接四步实测 HTTP 200 与无令牌 401 / 白名单外字段 400 记录（2027-01-01-muse-接管实测原始证据.json）',
  },
  {
    domain: 'WIRE',
    tier: 'T1',
    tags: ['插件', 'DOM'],
    tip: '面板插件统一导出 mount(root, api) 并返回 { dispose } 释放监听器/定时器/样式，DOM 更新用 textContent 不用 innerHTML，存储按 api.storage→localStorage→内存降级。',
    evidence: 'shared/sec-16.md 插件协议段 + src/panel/design-kit/plugins/workbench-idea-spark.mjs 与 fleet.html 落地实现',
  },

  // ---- 联想思想（domain: IDEA）
  {
    domain: 'IDEA',
    tier: 'T2',
    tags: ['联想', '三核'],
    tip: '卡壳或出成果后走三核联想链：灵感引擎主动发起 → 会议厅开话题 → @合适 agent 讨论 → 把结论转成编队任务落地。',
    evidence: 'shared/sec-17.md yufei 原设想（会议厅是嘴、编队是手、灵感引擎是脑，缺核间神经；灵感→话题→@agent→编队任务）',
  },
  {
    domain: 'IDEA',
    tier: 'T2',
    tags: ['联想', '灵感'],
    tip: '发散联想每条只出一个可执行点子，标 category（wild/optimize/bug-hint/collab）与 impact/effort 分级，写半天内能启动的第一步 actionHint，不编造数据。',
    evidence: 'src/panel/design-kit/plugins/workbench-idea-spark.mjs BRAIN prompt（第 434 行附近：具体、半天内可启动第一步、不编造数据）',
  },
  {
    domain: 'IDEA',
    tier: 'T1',
    tags: ['联想', '续波'],
    tip: '保持无限兴趣节奏：一波完读 summary → 生成下一波 → 过门禁 → 点火不等确认；仅 429 额度尽、frozen 冻结或用户喊停才停，续跑先收尾半截。',
    evidence: 'shared/sec-02.md 无限兴趣（默认不停 / 停 / 续三条规则）+ shared/sec-17.md gm 打法末段',
  },
]);

function relevanceScore(item, text) {
  if (!text) return 0;
  const lower = text.toLowerCase();
  let score = 0;
  if (lower.includes(item.domain.toLowerCase())) score += 3;
  const domainLabel = DOMAIN_LABELS[item.domain];
  if (domainLabel && lower.includes(domainLabel.toLowerCase())) score += 2;
  for (const tag of item.tags || []) {
    if (tag && lower.includes(String(tag).toLowerCase())) score += 2;
  }
  return score;
}

function publicTip(item) {
  return {
    id: item.id,
    tier: item.tier,
    domain: item.domain,
    tags: clone(item.tags || []),
    tip: item.tip,
    evidence: item.evidence,
  };
}

export function buildExperienceBlock(tips) {
  const list = Array.isArray(tips) ? tips : [];
  if (!list.length) return '';
  const lines = list.map((t, i) => `${i + 1}. [${t.tier}][${t.domain}] ${t.tip}（证据：${t.evidence}）`);
  return `【全局经验库注入 · T2 优先 · 共 ${list.length} 条】\n${lines.join('\n')}`;
}

export class GlobalExperienceLibrary {
  constructor(opts = {}) {
    this.path = opts.path || null;
    this.now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    this.log = opts.log ?? (() => {});
    this.state = { seq: 0, items: [], injections: [] };
    this.load();
    const now = this.now();
    let dirty = false;
    if (!this.state.items.length && opts.seed !== false && !this.seededBefore) {
      for (const seed of SEED_EXPERIENCES) {
        this.state.items.push(this.#buildEntry(seed, now));
      }
      dirty = true;
    }
    const retired = this.pruneExpired(now, { deferSave: true });
    if (retired.length) dirty = true;
    if (dirty || !this.path || !existsSync(this.path)) this.save();
  }

  load() {
    if (!this.path || !existsSync(this.path)) return this.state;
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8'));
      if (raw && typeof raw === 'object') {
        this.state.seq = Number.isFinite(raw.seq) ? raw.seq : 0;
        this.state.items = Array.isArray(raw.items) ? raw.items : [];
        this.state.injections = Array.isArray(raw.injections) ? raw.injections : [];
        this.seededBefore = Boolean(raw.seededAt);
      }
    } catch (error) {
      try { copyFileSync(this.path, `${this.path}.corrupt-${Date.now()}`); } catch { /* 不阻断 */ }
      this.log({ at: iso(this.now()), action: 'global-experience-load-failed', error: error.message });
      this.state = { seq: 0, items: [], injections: [] };
    }
    return this.state;
  }

  save() {
    if (!this.path) return;
    const dir = dirname(this.path);
    mkdirSync(dir, { recursive: true });
    if (existsSync(this.path)) {
      try { copyFileSync(this.path, `${this.path}.bak`); } catch { /* 备份失败不阻断 */ }
    }
    const payload = {
      version: 1,
      seededAt: this.state.items.length ? (this.state.seededAt || iso(this.now())) : (this.state.seededAt || null),
      seq: this.state.seq,
      items: this.state.items,
      injections: (this.state.injections || []).slice(-500),
    };
    this.state.seededAt = payload.seededAt;
    const tmp = `${this.path}.tmp-${process.pid}`;
    writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    renameSync(tmp, this.path);
  }

  #buildEntry(input, now, extra = {}) {
    const domain = normalizeDomain(input.domain);
    const tier = normalizeTier(input.tier ?? 'T1');
    const tags = normalizeTags(input.tags);
    const tip = str(input.tip, 300);
    if (tip.length < 6) {
      throw new ExperienceLibraryError('技巧 tip 不能为空且至少 6 个字（一条一技巧，写清可执行做法）', 'tip', 400, 'tip-required');
    }
    const evidence = str(input.evidence, 500);
    if (evidence.length < 4) {
      throw new ExperienceLibraryError('证据 evidence 必填（文件段落、实测记录或 commit/run），不接受无证据经验', 'evidence', 400, 'evidence-required');
    }
    const stamp = iso(now);
    return {
      id: `gx-${++this.state.seq}`,
      domain,
      tags,
      tier,
      tip,
      detail: str(input.detail, 1000),
      evidence,
      source: str(input.source, 40) || 'manual',
      status: 'active',
      createdAt: stamp,
      updatedAt: stamp,
      lastUsedAt: null,
      useCount: 0,
      retiredAt: null,
      retireReason: null,
      ...extra,
    };
  }

  /** 新增一条经验（一条一技巧 + 证据 + 领域编号 + 标签≤3 + T0/T1/T2）。 */
  add(input = {}, now = this.now()) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new ExperienceLibraryError('请求体必须是对象', 'root', 400, 'bad-body');
    }
    const allowed = ['domain', 'tags', 'tier', 'tip', 'detail', 'evidence', 'source'];
    for (const key of Object.keys(input)) {
      if (!allowed.includes(key)) {
        throw new ExperienceLibraryError(`不接受字段：${key}（可用：${allowed.join(', ')}）`, key, 400, 'unexpected-field');
      }
    }
    const entry = this.#buildEntry(input, now);
    this.state.items.push(entry);
    this.save();
    return clone(entry);
  }

  /** 复验合并（共享同步验收触发用）：追加复验证据、刷新 updatedAt（90 天淘汰基准）、累计 verifiedCount，满 promoteAt 次自动 T1→T2。 */
  recordVerification(id, evidence, now = this.now(), { promoteAt = 3 } = {}) {
    const item = this.state.items.find((x) => x.id === id);
    if (!item) return null;
    const ev = str(evidence, 400);
    item.verifiedCount = (Number(item.verifiedCount) || 1) + 1;
    if (ev && !item.evidence.includes(ev.slice(0, 30))) {
      item.evidence = `${item.evidence}；复验：${ev}`.slice(0, 1200);
    }
    item.updatedAt = iso(now);
    let promoted = false;
    if (promoteAt > 0 && item.tier === 'T1' && item.verifiedCount >= promoteAt) {
      item.tier = 'T2';
      item.promotedAt = iso(now);
      item.promoteReason = `经 ${item.verifiedCount} 次独立验收复验自动升 T2（Muse 自主决定）`;
      promoted = true;
    }
    this.save();
    return { item: clone(item), promoted };
  }

  /** 记录条目已同步到共享文件的位置与时间（不改 useCount）。 */
  markSharedSync(id, info = {}, now = this.now()) {
    const item = this.state.items.find((x) => x.id === id);
    if (!item) return null;
    item.sharedSync = { ...clone(info), at: iso(now) };
    this.save();
    return clone(item);
  }

  /** 显式调整分级（用于夜间汇总把高频引用 T1 晋级 T2），带理由留痕。 */
  promoteTier(id, tier, reason = '', now = this.now()) {
    const target = normalizeTier(tier);
    const item = this.state.items.find((x) => x.id === id);
    if (!item || item.status === 'retired' || item.tier === target) return null;
    const prev = item.tier;
    item.tier = target;
    item.updatedAt = iso(now);
    item.promotedAt = iso(now);
    item.promoteReason = str(reason || `${prev}→${target} 调整分级`, 200);
    this.save();
    return clone(item);
  }

  /** 90 天淘汰：超过 90 天未使用/更新的 active 条目标记 retired 并留原因，返回本次淘汰列表。 */
  pruneExpired(now = this.now(), { deferSave = false } = {}) {
    const retired = [];
    for (const item of this.state.items) {
      if (item.status === 'retired' || !isExpiredEntry(item, now)) continue;
      item.status = 'retired';
      item.retiredAt = iso(now);
      item.retireReason = `超过 ${MAX_AGE_DAYS} 天未使用且未更新自动淘汰`;
      retired.push(clone(item));
    }
    if (retired.length && !deferSave) this.save();
    return retired;
  }

  /** 纯读选条（不增加 useCount）：严格 T2→T1→T0，同级内按任务相关度降序，最多 max 条（默认 5）。 */
  selectForTask(taskLike = {}, { min = INJECT_MIN, max = INJECT_MAX, now = this.now() } = {}) {
    const maxCount = Math.max(1, Math.min(20, Number(max) || INJECT_MAX));
    const cap = Math.min(INJECT_MAX, Math.max(INJECT_MIN, maxCount)); // 注入上限锁死在 5（默认区间 3~5）
    const text = [taskLike.title, taskLike.brief, taskLike.label, taskLike.domain, ...(Array.isArray(taskLike.tags) ? taskLike.tags : [])]
      .filter(Boolean).join(' ');
    const usable = this.state.items.filter((it) => isUsable(it, now));
    usable.sort((a, b) =>
      (TIER_RANK[a.tier] - TIER_RANK[b.tier])
      || (relevanceScore(b, text) - relevanceScore(a, text))
      || (a.useCount - b.useCount)
      || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
      || a.id.localeCompare(b.id));
    const chosen = usable.slice(0, cap);
    return {
      tips: chosen.map(publicTip),
      count: chosen.length,
      min,
      max: cap,
      shortfall: chosen.length < min ? min - chosen.length : 0,
      block: buildExperienceBlock(chosen.map(publicTip)),
    };
  }

  /** 派活正式注入（在领到活时调用）：写 task.experienceTips / experienceBlock 并累加选中条目 useCount。 */
  injectForTask(task, now = this.now()) {
    const picked = this.selectForTask(task, { now });
    const idSet = new Set(picked.tips.map((t) => t.id));
    for (const item of this.state.items) {
      if (idSet.has(item.id)) {
        item.useCount = (Number(item.useCount) || 0) + 1;
        item.lastUsedAt = iso(now);
      }
    }
    if (task && typeof task === 'object' && task.id && picked.tips.length) {
      if (!Array.isArray(this.state.injections)) this.state.injections = [];
      this.state.injections.push({
        taskId: String(task.id),
        entryIds: picked.tips.map((t) => t.id),
        tags: Array.isArray(task.tags) ? clone(task.tags) : [],
        label: task.label || null,
        domain: task.domain || null,
        at: iso(now),
        outcome: null,
        outcomeAt: null,
      });
      if (this.state.injections.length > 500) this.state.injections = this.state.injections.slice(-500);
    }
    if (task && typeof task === 'object') {
      task.experienceTips = clone(picked.tips);
      task.experienceBlock = picked.block;
      task.experienceInjectedAt = iso(now);
      task.experienceCount = picked.count;
      task.experiencePreview = false;
    }
    this.save();
    return { ...picked, injectedAt: iso(now) };
  }

  /** 任务完成回报：该任务未结算的注入记录记命中(success=true)/未命中，幂等（已结算不重复记）。 */
  recordOutcome(taskId, success, now = this.now()) {
    const id = String(taskId ?? '');
    if (!id || !Array.isArray(this.state.injections)) return { recorded: 0 };
    let recorded = 0;
    for (const rec of this.state.injections) {
      if (rec.taskId === id && rec.outcome === null) {
        rec.outcome = success === true;
        rec.outcomeAt = iso(now);
        recorded++;
      }
    }
    if (recorded) this.save();
    return { recorded };
  }

  /** 注入命中率统计：总注入（记录数/条目数）、已结算命中率、按条目 id 明细。 */
  stats() {
    const recs = Array.isArray(this.state.injections) ? this.state.injections : [];
    const byEntry = {};
    let injectedEntries = 0, hits = 0, misses = 0, pending = 0;
    for (const rec of recs) {
      if (rec.outcome === true) hits++;
      else if (rec.outcome === false) misses++;
      else pending++;
      for (const eid of rec.entryIds || []) {
        injectedEntries++;
        const row = byEntry[eid] ?? (byEntry[eid] = { injected: 0, hits: 0, misses: 0, pending: 0, hitRate: null });
        row.injected++;
        if (rec.outcome === true) row.hits++;
        else if (rec.outcome === false) row.misses++;
        else row.pending++;
      }
    }
    for (const row of Object.values(byEntry)) {
      const settled = row.hits + row.misses;
      row.hitRate = settled ? row.hits / settled : null;
    }
    const settled = hits + misses;
    return {
      totalInjections: recs.length,
      injectedEntries,
      settled, hits, misses, pending,
      hitRate: settled ? hits / settled : null,
      byEntry,
    };
  }

  /** 给未领取任务做只读预览（不改 useCount、不落盘）。 */
  previewForTask(task, now = this.now()) {
    return this.selectForTask(task, { now });
  }

  list({ domain, tier, tag, includeRetired = false, limit = 200, now = this.now() } = {}) {
    this.pruneExpired(now);
    const d = domain ? normalizeDomain(domain) : null;
    const t = tier ? normalizeTier(tier) : null;
    const rows = this.state.items.filter((it) => {
      if (!includeRetired && it.status === 'retired') return false;
      if (d && it.domain !== d) return false;
      if (t && it.tier !== t) return false;
      if (tag && !(it.tags || []).includes(String(tag))) return false;
      return true;
    });
    rows.sort((a, b) =>
      (TIER_RANK[a.tier] - TIER_RANK[b.tier])
      || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
      || String(b.id).localeCompare(String(a.id)));
    const n = Math.max(1, Math.min(1000, Number(limit) || 200));
    return rows.slice(0, n).map(clone);
  }

  summary(now = this.now()) {
    this.pruneExpired(now);
    const active = this.state.items.filter((it) => it.status !== 'retired');
    const byTier = { T2: 0, T1: 0, T0: 0 };
    const byDomain = {};
    for (const it of active) {
      if (Object.hasOwn(byTier, it.tier)) byTier[it.tier] += 1;
      byDomain[it.domain] = (byDomain[it.domain] || 0) + 1;
    }
    return {
      path: this.path,
      total: this.state.items.length,
      active: active.length,
      retired: this.state.items.length - active.length,
      byTier,
      byDomain,
      rules: {
        format: '一条一技巧 + 证据 evidence + 领域编号 domain + 标签 tags≤3 + 分级 T0/T1/T2',
        maxTags: MAX_TAGS,
        injectOrder: 'T2 → T1 → T0（T2 优先，同级按任务相关度）',
        injectMin: INJECT_MIN,
        injectMax: INJECT_MAX,
        ttlDays: MAX_AGE_DAYS,
        ttlRule: `超过 ${MAX_AGE_DAYS} 天未使用（lastUsedAt）且未更新（updatedAt）自动转 retired 留痕淘汰`,
      },
      domainLabels: { ...DOMAIN_LABELS },
    };
  }
}
