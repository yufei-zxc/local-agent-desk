/**
 * 专属会话注册表：每席位一张配置卡（默认模型/思考强度/会话ID/上下文上限/换会话阈值），
 * 交接卡校验，旧会话归档只读不删。API 席位先行，桌面席位等绑定修好再接。
 * 虞溯不参与（不在注册表内）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_SEATS = [
  { seatId: 'gemini-api', kind: 'api', model: 'gemini-4-hydrogen', thinking: 'medium', sessionId: null, contextLimit: 128000, rotateAt: 0.8 },
  { seatId: 'gemini-chat', kind: 'cli', model: 'gemini-helium-low', thinking: 'low', sessionId: null, contextLimit: 128000, rotateAt: 0.8 },
  { seatId: 'doubao', kind: 'desktop', model: null, thinking: null, sessionId: null, contextLimit: 64000, rotateAt: 0.8 },
  { seatId: 'workbuddy', kind: 'desktop', model: 'DeepSeek-V4.1-Flash', thinking: null, sessionId: null, contextLimit: 64000, rotateAt: 0.8 },
  { seatId: 'muse', kind: 'api', model: null, thinking: 'medium', sessionId: null, contextLimit: 200000, rotateAt: 0.8 },
];

export function validateHandoffCard(card) {
  const errors = [];
  if (!card || typeof card !== 'object') return { ok: false, errors: ['交接卡不是对象'] };
  for (const f of ['seatId', 'fromSessionId', 'summary', 'openItems']) {
    if (card[f] == null || card[f] === '') errors.push(`缺字段 ${f}`);
  }
  if (card.openItems != null && !Array.isArray(card.openItems)) errors.push('openItems 必须是数组');
  if (typeof card.summary === 'string' && card.summary.length < 10) errors.push('summary 太短，交接不清');
  return { ok: errors.length === 0, errors };
}

export class SeatSessionStore {
  constructor(path) { this.path = path; this.data = this.load(); }
  load() {
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8'));
      if (raw && Array.isArray(raw.seats)) return raw;
    } catch {}
    return { seats: structuredClone(DEFAULT_SEATS), archive: [] };
  }
  save() {
    mkdirSync(dirname(this.path), { recursive: true });
    if (existsSync(this.path)) copyFileSync(this.path, this.path + '.bak');
    const tmp = this.path + '.tmp';
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    renameSync(tmp, this.path);
  }
  get(seatId) { return this.data.seats.find(s => s.seatId === seatId) || null; }
  list() { return structuredClone(this.data.seats); }
  update(seatId, patch) {
    const seat = this.get(seatId);
    if (!seat) throw new Error(`席位不存在：${seatId}`);
    for (const k of ['model', 'thinking', 'sessionId', 'contextLimit', 'rotateAt']) {
      if (k in patch) seat[k] = patch[k];
    }
    this.save();
    return structuredClone(seat);
  }
  /** 上下文用量超阈值建议换会话。 */
  shouldRotate(seatId, usedTokens) {
    const seat = this.get(seatId);
    if (!seat || !seat.contextLimit) return false;
    return usedTokens >= seat.contextLimit * (seat.rotateAt ?? 0.8);
  }
  /** 换会话：旧会话归档只读不删，新会话写入配置卡。交接卡不合格拒绝。 */
  rotate(seatId, newSessionId, handoffCard) {
    const seat = this.get(seatId);
    if (!seat) throw new Error(`席位不存在：${seatId}`);
    const v = validateHandoffCard(handoffCard);
    if (!v.ok) throw new Error(`交接卡不合格：${v.errors.join('；')}`);
    if (seat.sessionId) {
      this.data.archive.push({ seatId, sessionId: seat.sessionId, archivedAt: new Date().toISOString(), handoff: handoffCard, readonly: true });
    }
    seat.sessionId = newSessionId;
    this.save();
    return structuredClone(seat);
  }
}
