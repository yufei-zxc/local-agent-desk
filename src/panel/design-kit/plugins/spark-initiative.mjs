/**
 * 主动发起胶水层：把灵感条目喂给神经链四模块，判定够不够格主动敲门。
 *
 * 链路：initiative-gate（够格判定）→ agent-router（派给谁）→
 * topic-opener（会议厅话题稿）→ conclusion-task（结论转任务形状）。
 * 本层只做字段映射与中文原因翻译，不改四模块本体；判定是只读的，
 * 真正开话题/派任务由界面按钮触发，结论任务经 task-share 上报。
 */
import { createInitiativeGate } from './spark-initiative-gate.mjs';
import { createAgentRouter } from './spark-agent-router.mjs';
import { buildTopic } from './spark-topic-opener.mjs';
import { convertConclusion } from './spark-conclusion-task.mjs';
import { buildHandoffPack, renderBrief, listMissingItems } from './spark-handoff-pack.mjs';

/** 班底席位与技能（与 yufei 定下的分工一致；online 由调用方按探活覆盖）。 */
export const INITIATIVE_AGENTS = [
  { id: 'doubao', name: '豆包', skills: ['code', 'optimize', 'bug-hint'], load: 0.3, online: true, cost: 1, successRate: 0.85 },
  { id: 'workbuddy', name: 'WorkBuddy', skills: ['review', 'optimize', 'collab'], load: 0.3, online: true, cost: 1, successRate: 0.85 },
  { id: 'gm', name: 'gm', skills: ['local-exec', 'collab', 'bug-hint'], load: 0.5, online: true, cost: 3, successRate: 0.9 },
  { id: 'muse', name: 'Muse', skills: ['collab', 'wild', 'review'], load: 0.4, online: true, cost: 2, successRate: 0.9 },
];

const IMPACT_SCORE = { high: 85, mid: 65, low: 45 };
const EFFORT_NUM = { small: 1, mid: 3, large: 5 };
const EFFORT_ETA_MINUTES = { small: 30, mid: 120, large: 480 };
const CATEGORY_SKILL = { optimize: 'optimize', 'bug-hint': 'bug-hint', collab: 'collab', wild: 'wild' };

const REASON_CN = {
  INVALID_IDEA: '条目不完整',
  LOW_SCORE: '影响不够高',
  LOW_NOVELTY: '和已有灵感太像',
  HIGH_EFFORT: '工作量太大，不适合主动发起',
  DUPLICATE_TAG_COOLDOWN: '同类话题刚发起过，冷却中',
  DAILY_LIMIT_REACHED: '今日主动发起已达上限',
};

/** 新颖度：与档案已有条目标签/标题的重叠越低越新。无档案时给中高值。 */
export function noveltyOf(entry, archiveEntries = []) {
  const others = (Array.isArray(archiveEntries) ? archiveEntries : []).filter(e => e && e.id !== entry.id);
  if (!others.length) return 0.7;
  const tags = new Set((entry.tags || []).map(t => String(t).toLowerCase()));
  if (!tags.size) return 0.5;
  let maxOverlap = 0;
  for (const e of others) {
    const et = new Set((e.tags || []).map(t => String(t).toLowerCase()));
    if (!et.size) continue;
    const hit = [...tags].filter(t => et.has(t)).length;
    maxOverlap = Math.max(maxOverlap, hit / Math.max(tags.size, et.size));
  }
  return Math.max(0, Math.min(1, 1 - maxOverlap));
}

export function entryToGateIdea(entry, archiveEntries = []) {
  return {
    id: String(entry.id || 'spark'),
    title: String(entry.title || ''),
    score: IMPACT_SCORE[entry.impact] ?? 65,
    novelty: noveltyOf(entry, archiveEntries),
    effort: EFFORT_NUM[entry.effort] ?? 3,
    tags: Array.isArray(entry.tags) && entry.tags.length ? entry.tags : [entry.category || 'wild'],
    createdAt: Date.now(),
    source: entry.source || 'spark',
  };
}

/**
 * 只读判定一条灵感够不够格主动发起，并给出派给谁、话题稿与任务形状。
 * @param {object} entry 灵感条目
 * @param {{archiveEntries?: Array, recentInitiatives?: Array, todayCount?: number, onlineIds?: string[]}} [ctx]
 */
export function evaluateInitiative(entry, ctx = {}) {
  const idea = entryToGateIdea(entry, ctx.archiveEntries);
  const gate = createInitiativeGate();
  const verdict = gate.evaluate(idea, {
    recentInitiatives: Array.isArray(ctx.recentInitiatives) ? ctx.recentInitiatives : [],
    todayCount: Number(ctx.todayCount) || 0,
  });
  const reasonsCn = (verdict.reasons || []).map(r => REASON_CN[r] || r);
  if (!verdict.qualified) {
    return { qualified: false, priority: verdict.priority, reasons: verdict.reasons, reasonsCn, idea };
  }
  const agents = INITIATIVE_AGENTS.map(a => ({
    ...a,
    online: Array.isArray(ctx.onlineIds) ? ctx.onlineIds.includes(a.id) : a.online,
  }));
  const skill = CATEGORY_SKILL[entry.category] || 'collab';
  const routed = createAgentRouter(agents).route({
    id: idea.id, requiredSkills: [skill], preferredSkills: [], urgency: entry.impact === 'high' ? 0.8 : 0.3,
  });
  const agent = agents.find(a => a.id === routed.agentId) || null;
  const topic = buildTopic(
    { id: idea.id, title: entry.title, summary: `${entry.title}。${entry.detail || entry.actionHint || ''}` },
    agents.filter(a => a.online).map(a => ({ id: a.id, name: a.name, skills: a.skills })),
  );
  const { tasks } = convertConclusion({
    id: `spark-${idea.id}`,
    topicId: idea.id,
    summary: entry.detail || entry.title,
    decisions: [],
    actionItems: [{
      title: entry.actionHint || entry.title,
      ownerId: routed.agentId || 'muse',
      effort: idea.effort,
      dueInDays: 3,
    }],
  });
  const handoff = buildHandoffPack({
    id: `spark-${idea.id}`, title: entry.title, summary: entry.detail || entry.title,
    ownerId: routed.agentId || 'muse', priority: entry.impact === 'high' ? 'high' : 'normal',
    actions: [{ title: entry.actionHint || entry.title, ownerId: routed.agentId || 'muse' }],
  });
  return {
    qualified: true,
    handoffBrief: renderBrief(handoff),
    handoffMissing: listMissingItems(handoff),
    priority: verdict.priority,
    reasons: [],
    reasonsCn: [],
    idea,
    agent,
    routeScore: routed.score,
    topic,
    task: tasks[0] || null,
    etaMinutes: EFFORT_ETA_MINUTES[entry.effort] ?? 120,
  };
}
