const BASE_SCORE = 50;
const PREFERRED_WEIGHT = 30;
const SUCCESS_BASE_WEIGHT = 25;
const SUCCESS_URGENCY_WEIGHT = 15;
const LOAD_BASE_WEIGHT = 20;
const LOAD_URGENCY_WEIGHT = 20;
const COST_BASE_WEIGHT = 20;
const COST_URGENCY_WEIGHT = 10;
const COST_SCALE = 10;
const MAX_COST = 1_000_000;
const SCORE_PRECISION = 1_000_000;

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  if (
    value instanceof Date ||
    value instanceof RegExp ||
    value instanceof Map ||
    value instanceof Set ||
    ArrayBuffer.isView(value)
  ) {
    return false;
  }
  return true;
}

function hasOwn(obj, key) {
  return Object.hasOwn(obj, key);
}

function clampUnit(value, fallback = 0) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return fallback;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function clampCost(value, fallback = 0) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return fallback;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= MAX_COST) {
    return MAX_COST;
  }
  return value;
}

function roundScore(value) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.round(value * SCORE_PRECISION) / SCORE_PRECISION;
  return rounded === 0 ? 0 : rounded;
}

function normalizeSkills(raw) {
  const skills = new Set();
  if (!Array.isArray(raw)) {
    return skills;
  }
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0) {
      skills.add(item);
    }
  }
  return skills;
}

function normalizeAgent(raw) {
  if (!isRecord(raw)) {
    return null;
  }
  if (!hasOwn(raw, 'id') || typeof raw.id !== 'string' || raw.id.length === 0) {
    return null;
  }
  return {
    id: raw.id,
    skills: hasOwn(raw, 'skills') ? normalizeSkills(raw.skills) : new Set(),
    load: hasOwn(raw, 'load') ? clampUnit(raw.load, 0) : 0,
    online: hasOwn(raw, 'online') && raw.online === true,
    cost: hasOwn(raw, 'cost') ? clampCost(raw.cost, 0) : 0,
    successRate: hasOwn(raw, 'successRate') ? clampUnit(raw.successRate, 0) : 0,
  };
}

function normalizeTask(raw) {
  if (!isRecord(raw)) {
    return null;
  }
  return {
    id: hasOwn(raw, 'id') && typeof raw.id === 'string' ? raw.id : '',
    requiredSkills: hasOwn(raw, 'requiredSkills') ? normalizeSkills(raw.requiredSkills) : new Set(),
    preferredSkills: hasOwn(raw, 'preferredSkills') ? normalizeSkills(raw.preferredSkills) : new Set(),
    urgency: hasOwn(raw, 'urgency') ? clampUnit(raw.urgency, 0) : 0,
  };
}

function evaluateAgentForTask(agent, task) {
  if (agent.skills.size < task.requiredSkills.size) {
    return null;
  }
  for (const skill of task.requiredSkills) {
    if (!agent.skills.has(skill)) {
      return null;
    }
  }

  let matchedPreferred = 0;
  const preferredTotal = task.preferredSkills.size;
  if (preferredTotal > 0 && agent.skills.size > 0) {
    if (preferredTotal <= agent.skills.size) {
      for (const skill of task.preferredSkills) {
        if (agent.skills.has(skill)) {
          matchedPreferred += 1;
        }
      }
    } else {
      for (const skill of agent.skills) {
        if (task.preferredSkills.has(skill)) {
          matchedPreferred += 1;
        }
      }
    }
  }

  const preferredRatio = preferredTotal > 0 ? matchedPreferred / preferredTotal : 0;
  const urgency = task.urgency;

  const preferredBonus = preferredRatio * PREFERRED_WEIGHT;
  const successBonus = agent.successRate * (SUCCESS_BASE_WEIGHT + urgency * SUCCESS_URGENCY_WEIGHT);
  const loadPenalty = agent.load * (LOAD_BASE_WEIGHT + urgency * LOAD_URGENCY_WEIGHT);
  const costNorm = agent.cost / (agent.cost + COST_SCALE);
  const costPenalty = costNorm * (COST_BASE_WEIGHT - urgency * COST_URGENCY_WEIGHT);

  const score = roundScore(BASE_SCORE + preferredBonus + successBonus - loadPenalty - costPenalty);

  return {
    agentId: agent.id,
    score,
    matchedPreferred,
    preferredBonus,
    successBonus,
    loadPenalty,
    costPenalty,
  };
}

function buildResult(candidate, task) {
  const requiredTotal = task.requiredSkills.size;
  const preferredTotal = task.preferredSkills.size;
  const reasons = [
    requiredTotal > 0
      ? `required skills matched (${requiredTotal}/${requiredTotal})`
      : 'no required skills',
  ];

  if (preferredTotal > 0) {
    reasons.push(
      `preferred skills matched (${candidate.matchedPreferred}/${preferredTotal}, +${roundScore(candidate.preferredBonus)})`,
    );
  }
  reasons.push(`success rate (+${roundScore(candidate.successBonus)})`);
  reasons.push(`load penalty (-${roundScore(candidate.loadPenalty)})`);
  reasons.push(`cost penalty (-${roundScore(candidate.costPenalty)})`);
  if (task.urgency > 0) {
    reasons.push(`urgency weighting (${task.urgency})`);
  }

  return {
    agentId: candidate.agentId,
    score: candidate.score,
    reasons,
  };
}

function compareResults(a, b) {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  if (a.agentId < b.agentId) {
    return -1;
  }
  if (a.agentId > b.agentId) {
    return 1;
  }
  return 0;
}

export function createAgentRouter(agents) {
  const agentsById = new Map();

  if (Array.isArray(agents)) {
    for (const rawAgent of agents) {
      const normalized = normalizeAgent(rawAgent);
      if (normalized !== null) {
        agentsById.set(normalized.id, normalized);
      }
    }
  }

  function route(rawTask) {
    const task = normalizeTask(rawTask);
    if (task === null) {
      return { agentId: null, score: 0, reasons: ['invalid task'] };
    }

    let onlineCount = 0;
    let best = null;

    for (const agent of agentsById.values()) {
      if (!agent.online) {
        continue;
      }
      onlineCount += 1;
      const candidate = evaluateAgentForTask(agent, task);
      if (candidate !== null && (best === null || compareResults(candidate, best) < 0)) {
        best = candidate;
      }
    }

    if (best !== null) {
      return buildResult(best, task);
    }
    if (agentsById.size === 0) {
      return { agentId: null, score: 0, reasons: ['no agents available'] };
    }
    if (onlineCount === 0) {
      return { agentId: null, score: 0, reasons: ['no online agents'] };
    }
    return { agentId: null, score: 0, reasons: ['no agent matched required skills'] };
  }

  function routeAll(rawTask, limit) {
    const task = normalizeTask(rawTask);
    if (task === null) {
      return [];
    }

    let maxItems = Infinity;
    if (limit !== undefined && limit !== null) {
      if (typeof limit !== 'number' || Number.isNaN(limit) || limit <= 0) {
        return [];
      }
      if (Number.isFinite(limit)) {
        maxItems = Math.floor(limit);
        if (maxItems <= 0) {
          return [];
        }
      }
    }

    if (maxItems === 1) {
      let best = null;
      for (const agent of agentsById.values()) {
        if (!agent.online) {
          continue;
        }
        const candidate = evaluateAgentForTask(agent, task);
        if (candidate !== null && (best === null || compareResults(candidate, best) < 0)) {
          best = candidate;
        }
      }
      return best === null ? [] : [buildResult(best, task)];
    }

    const candidates = [];
    for (const agent of agentsById.values()) {
      if (!agent.online) {
        continue;
      }
      const candidate = evaluateAgentForTask(agent, task);
      if (candidate !== null) {
        candidates.push(candidate);
      }
    }

    candidates.sort(compareResults);
    const count = maxItems < candidates.length ? maxItems : candidates.length;
    const results = new Array(count);
    for (let i = 0; i < count; i += 1) {
      results[i] = buildResult(candidates[i], task);
    }
    return results;
  }

  function updateAgent(id, patch) {
    if (typeof id !== 'string' || id.length === 0 || !agentsById.has(id)) {
      return false;
    }
    if (!isRecord(patch)) {
      return false;
    }

    const current = agentsById.get(id);
    const updated = {
      id: current.id,
      skills:
        hasOwn(patch, 'skills') && Array.isArray(patch.skills)
          ? normalizeSkills(patch.skills)
          : new Set(current.skills),
      load:
        hasOwn(patch, 'load') && typeof patch.load === 'number' && !Number.isNaN(patch.load)
          ? clampUnit(patch.load, current.load)
          : current.load,
      online:
        hasOwn(patch, 'online') && typeof patch.online === 'boolean'
          ? patch.online
          : current.online,
      cost:
        hasOwn(patch, 'cost') && typeof patch.cost === 'number' && !Number.isNaN(patch.cost)
          ? clampCost(patch.cost, current.cost)
          : current.cost,
      successRate:
        hasOwn(patch, 'successRate') &&
        typeof patch.successRate === 'number' &&
        !Number.isNaN(patch.successRate)
          ? clampUnit(patch.successRate, current.successRate)
          : current.successRate,
    };

    agentsById.set(id, updated);
    return true;
  }

  function registerAgent(rawAgent) {
    const normalized = normalizeAgent(rawAgent);
    if (normalized === null) {
      return false;
    }
    agentsById.set(normalized.id, normalized);
    return true;
  }

  function removeAgent(id) {
    if (typeof id !== 'string' || id.length === 0) {
      return false;
    }
    return agentsById.delete(id);
  }

  function getAgent(id) {
    if (typeof id !== 'string' || id.length === 0) {
      return null;
    }
    const agent = agentsById.get(id);
    if (!agent) {
      return null;
    }
    return {
      id: agent.id,
      skills: Array.from(agent.skills),
      load: agent.load,
      online: agent.online,
      cost: agent.cost,
      successRate: agent.successRate,
    };
  }

  return {
    route,
    routeAll,
    updateAgent,
    registerAgent,
    removeAgent,
    getAgent,
  };
}
