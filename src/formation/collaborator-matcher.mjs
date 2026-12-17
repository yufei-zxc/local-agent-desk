/**
 * V2.3 WP-02：成员发现与匹配（只读现有 Agent Registry，不建立第二套成员主数据）
 * - 硬条件：能力（V2.2 同义口径，标明 explicit/equivalent）、工具权限、在线/健康、自排除、黑名单、职位限制
 * - 软条件：能力匹配度、可用性、当前负载
 * - 输出候选理由与未满足条件；无候选返回 NO_CANDIDATE
 */
import { agentCapabilityLevel, CAPABILITY_SYNONYMS } from './formation-validator.mjs';

export const MATCH_RULE_CODES = Object.freeze({
  SELF: 'EXCLUDED_SELF',
  OFFLINE: 'STATUS_UNAVAILABLE',
  DISABLED: 'MEMBER_DISABLED',
  BLACKLISTED: 'BLACKLISTED',
  ROLE_NOT_ALLOWED: 'ROLE_NOT_ALLOWED',
  MISSING_CAPABILITY: 'MISSING_CAPABILITY',
  MISSING_TOOL: 'MISSING_TOOL_PERMISSION',
});

const USABLE = new Set(['connected', 'busy', 'available']);

/** 能力匹配明细：显式声明优先；同义能力只标 equivalent，不伪装成精确声明 */
export function describeCapabilityMatch(agent, cap) {
  const caps = agent?.capabilities ?? {};
  const explicit = typeof caps[cap] === 'number' ? caps[cap] : 0;
  if (explicit > 0) return { cap, level: explicit, via: 'explicit' };
  for (const src of CAPABILITY_SYNONYMS[cap] ?? []) {
    const lv = typeof caps[src] === 'number' ? caps[src] : 0;
    if (lv > 0) return { cap, level: lv, via: 'equivalent', from: src };
  }
  return { cap, level: 0, via: 'missing' };
}

/** 工具权限硬条件：requiredTools 必须由成员显式声明（工具能力不用同义推断） */
function describeToolMatch(agent, tool) {
  const caps = agent?.capabilities ?? {};
  const lv = typeof caps[tool] === 'number' ? caps[tool] : 0;
  return { tool, level: lv, ok: lv > 0 };
}

/**
 * @param {object} req  求助请求（HelpRequest）
 * @param {object[]} agents  buildAgentRegistry 输出数组
 * @param {object} opts  { excludeMemberIds?: string[], maxCandidates?: number, updatedAt?: string }
 */
export function findCandidates(req, agents = [], opts = {}) {
  const requesterId = String(req.requesterId ?? '');
  const requiredCapabilities = Array.isArray(req.requiredCapabilities) ? req.requiredCapabilities : [];
  const requiredTools = Array.isArray(req.requiredTools) ? req.requiredTools : [];
  const exclude = new Set([...(opts.excludeMemberIds ?? []), ...(req.excludedMemberIds ?? [])].map(String));
  exclude.add(requesterId);
  const maxCandidates = Math.max(1, Number(opts.maxCandidates) || 5);
  const updatedAt = opts.updatedAt ?? new Date().toISOString();
  const candidates = [];
  const excluded = [];

  for (const agent of Array.isArray(agents) ? agents : []) {
    if (!agent?.id) continue;
    const id = String(agent.id);
    const unmet = [];
    if (id === requesterId) unmet.push({ code: MATCH_RULE_CODES.SELF, detail: '请求者本人不参与候选' });
    if (exclude.has(id) && id !== requesterId) unmet.push({ code: MATCH_RULE_CODES.BLACKLISTED, detail: '在排除名单/请求链中' });
    if (agent.enabled === false || agent.status === 'disabled') unmet.push({ code: MATCH_RULE_CODES.DISABLED, detail: '成员已禁用' });
    else if (!USABLE.has(String(agent.status ?? ''))) unmet.push({ code: MATCH_RULE_CODES.OFFLINE, detail: `状态不可用：${agent.status ?? 'unknown'}` });
    if (req.requiredRoleId && Array.isArray(agent.allowedRoles) && !agent.allowedRoles.includes(req.requiredRoleId)) {
      unmet.push({ code: MATCH_RULE_CODES.ROLE_NOT_ALLOWED, detail: `职位 ${req.requiredRoleId} 未被允许` });
    }
    const matchedCaps = [];
    for (const cap of requiredCapabilities) {
      const m = describeCapabilityMatch(agent, cap);
      if (m.level > 0) matchedCaps.push(m);
      else unmet.push({ code: MATCH_RULE_CODES.MISSING_CAPABILITY, capability: cap, detail: `缺少必需能力：${cap}` });
    }
    const matchedTools = [];
    for (const tool of requiredTools) {
      const t = describeToolMatch(agent, tool);
      if (t.ok) matchedTools.push(t);
      else unmet.push({ code: MATCH_RULE_CODES.MISSING_TOOL, tool, detail: `缺少工具权限/能力：${tool}` });
    }
    if (unmet.length) {
      excluded.push({
        memberId: id, name: agent.name ?? id, status: agent.status ?? null,
        unmet, reasons: unmet.map((u) => u.detail),
      });
      continue;
    }
    const capScore = matchedCaps.length ? matchedCaps.reduce((s, m) => s + Math.min(1, m.level), 0) / matchedCaps.length : 0;
    const load = Math.max(0, Number(agent.currentLoad) || 0);
    const availability = agent.status === 'connected' || agent.status === 'available' ? 1 : 0.4;
    const loadScore = 1 / (1 + load);
    const score = Math.round((0.55 * capScore + 0.3 * availability + 0.15 * loadScore) * 1000) / 1000;
    const reasons = [
      ...matchedCaps.map((m) => (m.via === 'explicit' ? `具备能力 ${m.cap}（显式声明 ${m.level}）` : `具备能力 ${m.cap}（同义能力 ${m.from}=${m.level}，等价口径）`)),
      ...matchedTools.map((t) => `具备工具能力 ${t.tool}（显式声明 ${t.level}）`),
      `在线状态 ${agent.status}，当前负载 ${load}`,
    ];
    candidates.push({
      memberId: id, name: agent.name ?? id, kind: agent.kind ?? null,
      status: agent.status ?? null, statusLabel: agent.statusLabel ?? null,
      score, currentLoad: load,
      matchedCapabilities: matchedCaps, matchedTools, reasons,
      updatedAt,
    });
  }
  candidates.sort((a, b) => (b.score - a.score) || String(a.memberId).localeCompare(String(b.memberId)));
  return {
    ok: candidates.length > 0,
    code: candidates.length > 0 ? 'OK' : 'NO_CANDIDATE',
    candidates: candidates.slice(0, maxCandidates),
    excluded,
    updatedAt,
  };
}