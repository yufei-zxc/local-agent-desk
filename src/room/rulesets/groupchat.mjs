/**
 * 群聊规则集：自由聊天，不限话题、不限字数，可一直聊。
 *
 * 设计要点：
 *  - 2–8 人（2 人私聊或多人群聊都支持）；
 *  - 1 号位发起者先抛出问题/话题，其余成员按座自由接话、互相追问或吐槽；
 *  - 聊完一轮后自然回到 1 号位继续发问/换话题，如此循环；
 *  - rounds/maxRounds = 0 表示不设轮数上限（直到发起者发送 end 或页面/接口主动结束）；
 *    若设置了正整数上限（1–30），则聊满指定轮数后自然收尾；
 *  - 不限制字数，历史保留最近 12 条（每条 500 字）并带成员显示名，避免聊几轮就失忆。
 */
import { RoomEngineError } from '../engine.mjs';

export const GROUPCHAT_MIN_PLAYERS = 1;
export const GROUPCHAT_MAX_PLAYERS = 8;
export const GROUPCHAT_MAX_ROUNDS_CAP = 30;

function resolveMaxRounds(config = {}) {
  const raw = config.maxRounds ?? config.rounds ?? 0;
  if (raw === null || raw === undefined || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > GROUPCHAT_MAX_ROUNDS_CAP) {
    throw new RoomEngineError(`群聊轮数上限必须是 0–${GROUPCHAT_MAX_ROUNDS_CAP} 的整数（0 表示不限）：${raw}`, 'config');
  }
  return n;
}

function spokenThisRound(state) {
  return new Set(
    state.events
      .filter((e) => e.type === 'speech' && e.round === state.round)
      .map((e) => e.actorId),
  );
}

function speakersOf(state) {
  return (state.internal?.order ?? []).slice();
}

export const groupchat = {
  id: 'groupchat',
  name: '群聊',
  lightPrompt: true,
  historyLimit: 12,
  speechPreviewChars: 500,
  useDisplayNames: true,
  minPlayers: GROUPCHAT_MIN_PLAYERS,
  maxPlayers: GROUPCHAT_MAX_PLAYERS,

  create({ topic, participants, config = {}, roomId }) {
    const count = Array.isArray(participants) ? participants.length : 0;
    if (count < GROUPCHAT_MIN_PLAYERS || count > GROUPCHAT_MAX_PLAYERS) {
      throw new RoomEngineError(
        `群聊人数必须是 ${GROUPCHAT_MIN_PLAYERS}–${GROUPCHAT_MAX_PLAYERS} 人：现在 ${count} 人`,
        'players',
      );
    }
    const maxRounds = resolveMaxRounds(config);

    const driverMap = Object.fromEntries(participants.map((p) => [p.id, p.driverId ?? null]));
    const seats = participants.map((p, i) => ({
      id: p.id,
      name: p.name ?? p.id,
      seat: p.seat ?? i + 1,
      persona: p.persona ?? '',
      title: p.title ?? '',
    }));
    const order = seats.slice().sort((a, b) => a.seat - b.seat).map((p) => p.id);
    const starterId = order[0] ?? null;
    const openingMessage = String(config.openingMessage ?? '').trim();
    const hasOpening = Boolean(openingMessage && starterId && order.length >= 2);
    const firstPendingActor = hasOpening ? order[1] : starterId;
    const firstAllowed = firstPendingActor === starterId ? ['speak', 'end'] : ['speak'];
    const storedConfig = {
      maxRounds,
      unlimited: maxRounds === 0,
      starterId,
    };

    const events = [
      {
        type: 'room.created',
        audience: 'all',
        payload: {
          roomId,
          topic: String(topic ?? '').trim() || '自由群聊',
          rulesetId: 'groupchat',
          config: storedConfig,
          participants: seats,
        },
      },
      {
        type: 'room.internal',
        audience: 'moderator',
        payload: { internal: { order, starterId, turnIndex: hasOpening ? 1 : 0, driverMap } },
      },
      {
        type: 'room.started',
        audience: 'all',
        round: 1,
        phase: 'talk',
        payload: { round: 1, phase: 'talk', pending: null },
      },
    ];

    if (hasOpening) {
      events.push({
        type: 'speech',
        actorId: starterId,
        audience: 'all',
        round: 1,
        phase: 'talk',
        payload: { content: openingMessage, internalPatch: { turnIndex: 1 } },
      });
    }

    events.push({
      type: 'phase.changed',
      audience: 'all',
      round: 1,
      phase: 'talk',
      payload: {
        round: 1,
        phase: 'talk',
        pending: firstPendingActor
          ? { actorId: firstPendingActor, actionType: 'speak', allowedActions: firstAllowed }
          : null,
        internalPatch: { turnIndex: hasOpening ? 1 : 0 },
      },
    });
    return { events };
  },

  rehydrate(state) {
    const maxRounds = resolveMaxRounds(state.config ?? {});
    const round = state.round || 1;
    if (state.status !== 'running') return { ...state, pending: null };
    if (maxRounds > 0 && round > maxRounds) {
      return { ...state, pending: null, status: 'ended', endedReason: 'groupchatComplete', winner: null };
    }
    if (state.phase !== 'talk') return { ...state, pending: null };

    const done = spokenThisRound(state);
    const actorId = speakersOf(state).find((id) => !done.has(id));
    if (!actorId) return { ...state, pending: null };
    const starterId = state.internal?.starterId ?? speakersOf(state)[0] ?? null;
    const allowedActions = actorId === starterId ? ['speak', 'end'] : ['speak'];
    return {
      ...state,
      pending: { actorId, actionType: 'speak', allowedActions },
    };
  },

  pending(state) {
    return state.pending;
  },

  canActOutOfTurn() {
    return false;
  },

  validate(state, actorId, action) {
    if (!action || typeof action !== 'object') return { ok: false, error: '动作必须是对象' };
    if (action.action === 'end') {
      const starterId = state.internal?.starterId ?? speakersOf(state)[0] ?? null;
      if (!action.byHost && actorId !== starterId) {
        return { ok: false, error: '只有发起者或面板可以结束群聊' };
      }
      return { ok: true };
    }
    if (action.action !== 'speak') {
      return { ok: false, error: `群聊只接受 speak 或 end，收到 ${action.action}` };
    }
    if (typeof action.content !== 'string' || !action.content.trim()) {
      return { ok: false, error: 'speak 必须带非空 content' };
    }
    const me = state.participants.find((p) => p.id === actorId);
    if (!me) return { ok: false, error: `未知参与者：${actorId}` };
    if (!me.alive) return { ok: false, error: `${actorId} 已出局，不能发言` };
    return { ok: true };
  },

  apply(state, action) {
    if (action.action === 'end') {
      return {
        events: [
          {
            type: 'game.ended',
            actorId: action.actorId ?? null,
            audience: 'all',
            round: state.round,
            phase: state.phase,
            payload: { winner: null, reason: action.reason ?? 'groupchatEnded' },
          },
        ],
      };
    }

    const nextIndex = (state.internal?.turnIndex ?? 0) + 1;
    const events = [
      {
        type: 'speech',
        actorId: action.actorId,
        audience: 'all',
        round: state.round,
        phase: state.phase,
        payload: { content: action.content, internalPatch: { turnIndex: nextIndex } },
      },
    ];
    const spoken = spokenThisRound(state);
    spoken.add(action.actorId);
    const speakers = speakersOf(state);
    if (speakers.length && speakers.every((id) => spoken.has(id))) {
      events.push({
        type: 'phase.changed',
        audience: 'all',
        round: state.round,
        phase: 'talk.end',
        payload: { round: state.round, phase: 'talk.end', pending: null },
      });
    }
    return { events };
  },

  checkEnd(state) {
    if (state.phase !== 'talk.end') return { over: false };
    const maxRounds = resolveMaxRounds(state.config ?? {});
    if (maxRounds > 0 && state.round >= maxRounds) {
      return { over: true, winner: null, reason: 'groupchatComplete' };
    }
    return { over: false, next: { round: state.round + 1, phase: 'talk' } };
  },

  advance(state) {
    const end = this.checkEnd(state);
    if (end.over) {
      return [{
        type: 'game.ended',
        audience: 'all',
        round: state.round,
        phase: state.phase,
        payload: { winner: null, reason: end.reason },
      }];
    }
    const nextRound = end.next?.round ?? state.round;
    const nextPhase = end.next?.phase ?? state.phase;
    return [{
      type: 'phase.changed',
      audience: 'all',
      round: nextRound,
      phase: nextPhase,
      payload: {
        round: nextRound,
        phase: nextPhase,
        pending: null,
        internalPatch: { turnIndex: 0 },
      },
    }];
  },

  phaseName(phase) {
    return { talk: '自由群聊', 'talk.end': '换下一轮' }[phase] ?? phase;
  },

  lightRule(view) {
    const maxRounds = resolveMaxRounds(view?.room?.config ?? {});
    const tail = maxRounds > 0 ? `（共 ${maxRounds} 轮，当前第 ${view?.room?.round ?? 1} 轮）` : '（不限轮数、不限字数）';
    return `自由群聊${tail}：不限话题、不打官腔，像朋友在群里自然你问我答、互相接梗或反问。`;
  },

  publicBrief(view) {
    const maxRounds = resolveMaxRounds(view?.room?.config ?? {});
    const lines = [
      '自由群聊：不限话题、不限字数，由 1 号位发起者先抛问题，大家轮流自由回应。',
      '可以回答提问、接前面人的梗、反问发起者或其他成员，也可以自然延展新角度，少客套。',
    ];
    if (maxRounds > 0) lines.push(`本场设定最多 ${maxRounds} 轮；当前第 ${view?.room?.round ?? 1} 轮。`);
    else lines.push('本场不设轮数上限，可以一直聊，直到发起者主动结束。');
    return lines.join('\n');
  },

  turnBrief(view, pending) {
    const round = view?.room?.round ?? 1;
    const starterId = view?.room?.config?.starterId ?? 'p1';
    const isStarter = pending?.actorId === starterId;
    if (isStarter && round <= 1) {
      return [
        '你是本群聊发起者，先抛一个问题、脑洞或话题给大家开聊（不限字数，自然聊就行）。',
        '形状：{"action":"speak","content":"你的发言"}',
      ].join('\n');
    }
    if (isStarter) {
      return [
        '大家刚回完你，接着追问、接梗、回答大家的反问，或者顺势换个新话题继续聊（不限字数）。',
        '形状：{"action":"speak","content":"你的发言"}',
      ].join('\n');
    }
    return [
      '自由回应刚才群里的话：可以回答提问、接前面群友的梗、反问或轻松互怼（不限字数，想说多长都可以）。',
      '形状：{"action":"speak","content":"你的发言"}',
    ].join('\n');
  },

  privateBrief() {
    return '';
  },

  privateOf(state, viewerId) {
    const me = state.participants.find((p) => p.id === viewerId);
    if (!me) return null;
    return { roleId: 'participant', team: 'neutral', notes: me.persona, teammates: [], known: {}, potions: null };
  },
};
