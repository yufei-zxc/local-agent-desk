/**
 * The built-in room formats.  The catalog contains data only so it can also be
 * used by a server-side renderer or by an application that does not have a DOM.
 */
export const DEFAULT_FORMATS = Object.freeze([
  Object.freeze({
    id: 'roundtable',
    name: '圆桌讨论',
    badge: '要结论',
    summary: '有主席、多轮讨论、专人收尾',
    desc: '由主席引导多轮讨论，专人记录并在最后整理出可执行的结论。',
    minPlayers: 2,
    maxPlayers: 5,
    runner: 'web',
    defaultSelected: true,
  }),
  Object.freeze({
    id: 'direct',
    name: '直聊',
    badge: '各抒己见',
    summary: '每人说一段，说完就散',
    desc: '每位参与者依次表达观点，轮到自己时直接发言，完成后即可离场。',
    minPlayers: 2,
    maxPlayers: 6,
    runner: 'web',
  }),
  Object.freeze({
    id: 'quick',
    name: '快聊',
    badge: '低延迟短聊',
    summary: '走快通道，适合高频互聊/串门',
    desc: '跳过较重的流程，使用低延迟通道完成高频互动、短聊和临时串门。',
    minPlayers: 2,
    maxPlayers: 6,
    runner: 'web',
  }),
  Object.freeze({
    id: 'groupchat',
    name: '群聊',
    badge: '随时加人',
    summary: '自由发言，可中途拉新成员',
    desc: '所有成员可以自由发言，也可以在对话进行中邀请新的成员加入。',
    minPlayers: 1,
    maxPlayers: 8,
    runner: 'web',
  }),
  Object.freeze({
    id: 'werewolf',
    name: '狼人杀',
    badge: '命令行专用',
    summary: '夜间私密动作，支持 6–12 人局',
    desc: '通过命令行进行夜间私密动作与白天讨论，适合 6–12 人的完整对局。',
    minPlayers: 6,
    maxPlayers: 12,
    runner: 'cli',
  }),
]);

/** A small, application-friendly preset list. */
export const DEFAULT_PRESETS = Object.freeze([
  Object.freeze({
    id: 'quick-pair',
    label: '双人串门',
    formatId: 'quick',
    count: 2,
  }),
]);

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function normalizeOneFormat(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const textFields = ['id', 'name', 'badge', 'summary', 'desc'];
  if (textFields.some((field) => typeof value[field] !== 'string' || value[field].trim() === '')) {
    return null;
  }

  const { minPlayers, maxPlayers, runner } = value;
  if (
    !Number.isInteger(minPlayers) ||
    !Number.isInteger(maxPlayers) ||
    minPlayers < 1 ||
    maxPlayers < 1 ||
    minPlayers > maxPlayers ||
    (runner !== 'web' && runner !== 'cli')
  ) {
    return null;
  }

  const normalized = {
    id: value.id.trim(),
    name: value.name.trim(),
    badge: value.badge.trim(),
    summary: value.summary.trim(),
    desc: value.desc.trim(),
    minPlayers,
    maxPlayers,
    runner,
  };

  if (hasOwn(value, 'defaultSelected') && value.defaultSelected === true) {
    normalized.defaultSelected = true;
  }

  return normalized;
}

/**
 * Normalize a list supplied by an application.
 *
 * Invalid entries are ignored.  The first valid entry for an id wins, which
 * makes it possible to safely merge a list assembled from several sources.
 */
export function normalizeFormats(input = DEFAULT_FORMATS) {
  const source = Array.isArray(input) ? input : [];
  const seen = new Set();
  const formats = [];

  for (const candidate of source) {
    const format = normalizeOneFormat(candidate);
    if (!format || seen.has(format.id)) {
      continue;
    }
    seen.add(format.id);
    formats.push(format);
  }

  return {
    formats,
    webFormats: formats.filter((format) => format.runner === 'web'),
    cliFormats: formats.filter((format) => format.runner === 'cli'),
  };
}

/** Format a player range using an en dash for a range. */
export function formatPlayerRange(min, max) {
  return min === max ? `${min} 人` : `${min}–${max} 人`;
}
