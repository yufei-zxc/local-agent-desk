/**
 * V2 阶段 1：Agent Registry（成员仓库，只读汇总 + 可选 profile 持久化）
 *
 * 约束（来自任务书 3.1–3.3 / 12.1）：
 *  - 成员 ID 一律沿用 config/collab.json 里真实的 driver.id，不新造 ID。
 *  - 不写回 collab.json；本模块只读 drivers 配置，另把用户手写的「擅长/不擅长/可担任职位」
 *    存到 config/agents.json（profile），两者分开，互不污染。
 *  - 结构化能力直接取 collab.json 的 capabilities（原有字段，不虚构精度）。
 *  - 在线状态只来自真实探活（controller.probeDrivers() / driver.health()）与配置 enabled；
 *    「端口开着」不等于可用，探活失败一律 offline/error，不猜。
 *  - 最近连接时间只记录本进程里真实探活成功的时间（lastConnectedAt），没有就是 null。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const AGENT_STATUS = {
  CONNECTED: 'connected',
  AVAILABLE: 'available',
  BUSY: 'busy',
  OFFLINE: 'offline',
  ERROR: 'error',
  DISABLED: 'disabled',
};

export const WORK_STATE = {
  IDLE: 'idle',
  QUEUED: 'queued',
  RUNNING: 'running',
  PAUSED: 'paused',
};

const KIND_META = {
  mock: { type: 'mock', typeLabel: '模拟成员', iface: '本地进程（mock）' },
  doubao: { type: 'desktop-client', typeLabel: '桌面客户端', iface: 'GUI（CDP 调试端口）' },
  workbuddy: { type: 'desktop-client', typeLabel: '桌面客户端', iface: 'GUI（CDP 调试端口）' },
  'workbuddy-cli': { type: 'api-agent', typeLabel: 'CLI / API Agent', iface: 'CLI（workbuddy-cli）' },
  dsh: { type: 'desktop-client', typeLabel: '桌面客户端', iface: 'GUI（CDP 调试端口）' },
  qwenwork: { type: 'desktop-client', typeLabel: '桌面客户端', iface: 'GUI（CDP 调试端口）' },
};

export class RegistryError extends Error {
  constructor(message, { status = 400, field = null } = {}) {
    super(message);
    this.name = 'RegistryError';
    this.status = status;
    this.field = field;
  }
}

const PROFILE_FIELDS = ['displayName', 'strengths', 'weaknesses', 'allowedRoles', 'interfaceNote'];
const MAX_TEXT = 500;
const MAX_ROLES = 30;

/** profile 持久化：config/agents.json = { version:1, profiles: { [agentId]: {...} } } */
export class AgentProfileStore {
  constructor(path) {
    this.path = path;
    this.data = { version: 1, profiles: {} };
    this.#load();
  }

  #load() {
    try {
      if (!existsSync(this.path)) return;
      const raw = JSON.parse(readFileSync(this.path, 'utf8'));
      if (raw && typeof raw === 'object' && raw.profiles && typeof raw.profiles === 'object') {
        this.data = { version: 1, profiles: raw.profiles };
      }
    } catch {
      // 文件损坏不覆盖：下次保存在此基础上重建，原坏文件由调用方自觉备份
      this.data = { version: 1, profiles: {} };
    }
  }

  get(id) {
    return this.data.profiles[id] ?? null;
  }

  list() {
    return { ...this.data.profiles };
  }

  /** 写一个成员的 profile（只接受白名单字段，空字符串=清除该字段） */
  set(id, patch = {}) {
    if (!id || typeof id !== 'string') throw new RegistryError('缺少成员 id', { field: 'id' });
    const next = { ...(this.data.profiles[id] ?? {}) };
    for (const key of PROFILE_FIELDS) {
      if (!(key in patch)) continue;
      const value = patch[key];
      if (key === 'allowedRoles') {
        if (value == null) { delete next.allowedRoles; continue; }
        if (!Array.isArray(value)) throw new RegistryError('allowedRoles 必须是字符串数组', { field: 'allowedRoles' });
        const cleaned = [...new Set(value.map((v) => String(v).trim()).filter(Boolean))];
        if (cleaned.length > MAX_ROLES) throw new RegistryError(`allowedRoles 最多 ${MAX_ROLES} 项`, { field: 'allowedRoles' });
        next.allowedRoles = cleaned;
      } else {
        const text = value == null ? '' : String(value).trim();
        if (text.length > MAX_TEXT) throw new RegistryError(`${key} 最多 ${MAX_TEXT} 字`, { field: key });
        if (text) next[key] = text; else delete next[key];
      }
    }
    next.updatedAt = new Date().toISOString();
    this.data.profiles[id] = next;
    this.#persist();
    return next;
  }

  #persist() {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    renameSync(tmp, this.path);
  }
}

/**
 * 组装成员仓库视图。
 *
 * @param {object} input
 * @param {Array<object>} input.driverSpecs  config/collab.json 里的 drivers 原始数组（含 enabled:false）
 * @param {Array<object>} [input.probes]     controller.probeDrivers() 的结果（含 ok/detail/circuit）
 * @param {object} [input.profileStore]       AgentProfileStore 实例（可选）
 * @param {object} [input.runtime]           { loadOf: (id)=>number, inFlightOf: (id)=>number }（可选）
 * @param {Map<string, number>} [input.lastConnectedAt] 可选：id → 最近成功探活的 ISO 时间（调用方持有）
 * @returns {Array<object>} 成员列表（字段见任务书 3.1）
 */
export function buildAgentRegistry({ driverSpecs = [], probes = [], profileStore = null, runtime = null, lastConnectedAt = null } = {}) {
  const probeById = new Map((probes ?? []).map((p) => [p.id, p]));
  const agents = [];
  for (const spec of driverSpecs) {
    if (!spec || !spec.id) continue;
    const meta = KIND_META[spec.kind] ?? { type: String(spec.kind ?? 'unknown'), typeLabel: String(spec.kind ?? '未知'), iface: '未知' };
    const enabled = spec.enabled !== false;
    const probe = probeById.get(spec.id) ?? null;
    const profile = profileStore?.get(spec.id) ?? {};

    // 在线状态：只由配置 enabled + 真实探活决定
    let status;
    let healthDetail = null;
    if (!enabled) {
      status = AGENT_STATUS.DISABLED;
      healthDetail = '配置中已禁用（enabled:false）';
    } else if (!probe) {
      status = AGENT_STATUS.OFFLINE;
      healthDetail = '尚未探活或驱动未能实例化';
    } else if (probe.ok) {
      status = AGENT_STATUS.CONNECTED;
      healthDetail = probe.detail ?? null;
    } else {
      status = AGENT_STATUS.ERROR;
      healthDetail = probe.detail ?? '探活失败';
    }

    const inFlight = Number(runtime?.inFlightOf?.(spec.id) ?? 0) || 0;
    const loadCount = Number(runtime?.loadOf?.(spec.id) ?? 0) || 0;
    // 工作状态只反映真实在跑数；本进程没有排队/暂停记录时不编造
    let workState = null;
    if (status === AGENT_STATUS.CONNECTED) {
      workState = WORK_STATE.IDLE;
      if (inFlight > 0) {
        status = AGENT_STATUS.BUSY;
        workState = WORK_STATE.RUNNING;
      }
    }
    // 离线/异常/禁用的成员没有「工作状态」可言，不给 idle（那会让人误以为空闲可派单）

    agents.push({
      id: spec.id,
      name: profile.displayName || spec.name || spec.persona || spec.id,
      kind: spec.kind ?? null,
      type: meta.type,
      typeLabel: meta.typeLabel,
      interface: profile.interfaceNote || meta.iface,
      enabled,
      status,
      statusLabel: STATUS_LABEL[status] ?? status,
      healthDetail,
      workState,
      workStateLabel: workState ? (WORK_STATE_LABEL[workState] ?? workState) : '—',
      strengths: profile.strengths || null,
      weaknesses: profile.weaknesses || null,
      // 结构化能力：直接来自 collab.json 的 capabilities（键=能力，值=等级 0..1）
      capabilities: spec.capabilities && typeof spec.capabilities === 'object' ? { ...spec.capabilities } : {},
      allowedRoles: Array.isArray(profile.allowedRoles) ? profile.allowedRoles : null,
      currentLoad: inFlight,
      totalAssigned: loadCount,
      lastConnectedAt: lastConnectedAt instanceof Map ? (lastConnectedAt.get(spec.id) ?? null) : null,
      // 成功记录：本模块不编造，交由真实执行历史（ledger）统计；阶段 1 先给 null 占位
      successRecord: null,
      circuit: probe?.circuit ?? null,
      profileUpdatedAt: profile.updatedAt ?? null,
    });
  }
  return agents;
}

const STATUS_LABEL = {
  [AGENT_STATUS.CONNECTED]: '在线',
  [AGENT_STATUS.AVAILABLE]: '可接单',
  [AGENT_STATUS.BUSY]: '忙碌',
  [AGENT_STATUS.OFFLINE]: '离线',
  [AGENT_STATUS.ERROR]: '连接异常',
  [AGENT_STATUS.DISABLED]: '已禁用',
};

const WORK_STATE_LABEL = {
  [WORK_STATE.IDLE]: '空闲',
  [WORK_STATE.QUEUED]: '排队',
  [WORK_STATE.RUNNING]: '执行中',
  [WORK_STATE.PAUSED]: '暂停',
};