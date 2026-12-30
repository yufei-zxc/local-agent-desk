import { redact } from './safety.mjs';

const steps = ['proposed', 'planned', 'approved', 'executing', 'verified', 'archived'];
const levels = ['L0', 'L1', 'L2'];
const roundtable = 'needs-roundtable';
const historyLimit = 40;
const byteLimit = 64 * 1024;
const taskKeys = [
  'version', 'id', 'title', 'permissionLevel', 'planHint', 'createdAt', 'updatedAt',
  'status', 'plan', 'verification', 'consecutiveFailures', 'roundtable', 'history',
];
const eventKeys = ['step', 'status', 'at', 'actor', 'permissionLevel', 'failures', 'maxFailures', 'note'];

function requireValid(ok, code = 'INVALID_CHECKPOINT') {
  if (!ok) throw Object.assign(new Error(code), { code });
}

// 只接收白名单内的自有数据属性，不读取继承字段或访问器。
function record(value, keys, code) {
  requireValid(value !== null && typeof value === 'object' && !Array.isArray(value), code);
  const proto = Object.getPrototypeOf(value);
  requireValid((proto === Object.prototype || proto === null) && Reflect.ownKeys(value).length === keys.length, code);
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    requireValid(field?.enumerable && Object.hasOwn(field, 'value'), code);
  }
}

function text(value, limit, optional = false, code = 'INVALID_CHECKPOINT') {
  requireValid(typeof value === 'string' && value.length <= limit && (optional || value.trim().length > 0), code);
  return value;
}

function timestamp(value) {
  // 时钟由调用方提供；省略时保留 null，不读取系统时间。
  requireValid(value === null || (Number.isSafeInteger(value) && value >= 0) ||
    (typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value))));
}

function readPlan(value) {
  const keys = ['plan', 'risk', 'rollback'];
  record(value, keys, 'INVALID_EVIDENCE');
  for (const key of keys) text(value[key], 1024, false, 'INVALID_EVIDENCE');
  return Object.freeze({ ...value });
}

function readVerification(value) {
  if (typeof value === 'string') return text(value, 2048, false, 'INVALID_EVIDENCE');
  record(value, ['command', 'exitCode'], 'INVALID_EVIDENCE');
  text(value.command, 1024, false, 'INVALID_EVIDENCE');
  requireValid(value.exitCode === 0, 'INVALID_EVIDENCE');
  return Object.freeze({ ...value });
}

function failureNote(reason) {
  text(reason, 8192, false, 'INVALID_REASON');
  const clean = redact(reason).replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return clean.slice(0, 160).replace(/[\uD800-\uDBFF]$/, '');
}

function canAdvance(previous, step) {
  if (previous.status === roundtable) return previous.step === step;
  return steps.includes(previous.status) && steps[steps.indexOf(previous.status) + 1] === step;
}

function failureStatus(previous, step, failures, maxFailures) {
  if (previous?.status === roundtable) return 'blocked';
  return failures >= maxFailures ? roundtable : step;
}

// step 始终指向主链位置，即使 status 已切到会诊/挂起。重载时也核验保留的每条边。
function checkEvent(event, previous, level) {
  const { step, status, at, actor, permissionLevel, failures, maxFailures, note } = event;
  requireValid(steps.includes(step) && levels.includes(permissionLevel));
  timestamp(at);
  text(actor, 64);
  text(note, 160, true);
  if (steps.indexOf(step) >= steps.indexOf('executing')) requireValid(level !== 'L0', 'PERMISSION_DENIED');
  if (previous) requireValid(!['archived', 'blocked'].includes(previous.status), 'INVALID_TRANSITION');

  if (failures === 0) {
    requireValid(status === step && maxFailures === null);
    if (previous) requireValid(canAdvance(previous, step), 'INVALID_TRANSITION');
    if (previous?.status === roundtable) text(note, 160, false, 'INVALID_EVIDENCE');
    if (step === 'executing') requireValid(permissionLevel !== 'L0', 'PERMISSION_DENIED');
    return;
  }

  requireValid(step !== 'archived' && Number.isSafeInteger(failures) && failures > 0);
  requireValid(Number.isSafeInteger(maxFailures) && maxFailures > 0 && note.trim().length > 0);
  if (previous) requireValid(step === previous.step && failures === previous.failures + 1);
  requireValid(status === failureStatus(previous, step, failures, maxFailures));
}

function checkpoint(meta, history, plan, verification) {
  const { id, title, permissionLevel, planHint, createdAt } = meta;
  text(id, 128);
  text(title, 256);
  text(planHint, 1024, true);
  requireValid(levels.includes(permissionLevel));
  timestamp(createdAt);
  const last = history.at(-1);
  const position = steps.indexOf(last.step);
  if (position >= steps.indexOf('planned')) plan = readPlan(plan);
  else requireValid(plan === null);
  if (position >= steps.indexOf('verified')) verification = readVerification(verification);
  else requireValid(verification === null);

  // 挂起时仍保留原议题，最近一次失败的原因另见 history 末项。
  const meeting = last.status === 'blocked' ? history.at(-2) : last;
  const topic = meeting.status === roundtable ? Object.freeze({
    step: meeting.step, rounds: 3, summary: failureNote(meeting.note),
  }) : null;
  const task = Object.freeze({
    version: 1, id, title, permissionLevel, planHint, createdAt, updatedAt: last.at,
    status: last.status, plan, verification, consecutiveFailures: last.failures,
    roundtable: topic, history: Object.freeze(history),
  });
  requireValid(Buffer.byteLength(JSON.stringify(task)) <= byteLimit, 'CHECKPOINT_TOO_LARGE');
  return task;
}

function append(task, event, plan = task.plan, verification = task.verification) {
  checkEvent(event, task.history.at(-1), task.permissionLevel);
  const history = [...task.history.slice(1 - historyLimit), Object.freeze(event)];
  return checkpoint(task, history, plan, verification);
}

export function createPipelineTask({ id, title, permissionLevel = 'L2', planHint = '', now = null }) {
  const initial = Object.freeze({
    step: 'proposed', status: 'proposed', at: now, actor: 'system', permissionLevel,
    failures: 0, maxFailures: null, note: '',
  });
  return checkpoint({ id, title, permissionLevel, planHint, createdAt: now }, [initial], null, null);
}

export function advancePipeline(task, nextStatus, {
  evidence, actor = 'assistant', permissionLevel, now = null,
} = {}) {
  const current = restore(task);
  if (permissionLevel === undefined) permissionLevel = current.permissionLevel;
  const previous = current.history.at(-1);
  requireValid(steps.includes(nextStatus) && canAdvance(previous, nextStatus), 'INVALID_TRANSITION');
  let { plan, verification } = current;
  let note = '';
  if (current.status !== roundtable && nextStatus === 'planned') plan = evidence;
  else if (current.status !== roundtable && nextStatus === 'verified') verification = evidence;
  else if (evidence !== undefined || current.status === roundtable) {
    note = text(evidence, 160, false, 'INVALID_EVIDENCE');
  }
  return append(current, {
    step: nextStatus, status: nextStatus, at: now, actor, permissionLevel,
    failures: 0, maxFailures: null, note,
  }, plan, verification);
}

export function recordPipelineFailure(task, { reason, now = null, maxFailures = 2 } = {}) {
  const current = restore(task);
  requireValid(!['archived', 'blocked'].includes(current.status), 'INVALID_TRANSITION');
  requireValid(Number.isSafeInteger(maxFailures) && maxFailures > 0, 'INVALID_THRESHOLD');
  const previous = current.history.at(-1);
  const { step } = previous;
  const failures = current.consecutiveFailures + 1;
  const status = failureStatus(previous, step, failures, maxFailures);
  return append(current, {
    step, status, at: now, actor: 'system', permissionLevel: current.permissionLevel,
    failures, maxFailures, note: failureNote(reason),
  });
}

// 从白名单字段重建快照，拒绝与事件轨迹不一致的状态、计数、时刻和议题。
function restore(value) {
  record(value, taskKeys);
  const { history } = value;
  requireValid(value.version === 1 && Array.isArray(history) && Object.getPrototypeOf(history) === Array.prototype);
  requireValid(history.length >= 1 && history.length <= historyLimit && Reflect.ownKeys(history).length === history.length + 1);
  const entries = [];
  for (let i = 0; i < history.length; i++) {
    const field = Object.getOwnPropertyDescriptor(history, i);
    requireValid(field?.enumerable && Object.hasOwn(field, 'value'));
    record(field.value, eventKeys);
    const event = Object.freeze({ ...field.value });
    checkEvent(event, entries.at(-1), value.permissionLevel);
    entries.push(event);
  }
  // 窗口满后早期记录可能已淘汰，方案和验证凭证仍由检查点独立保存。
  if (entries.length < historyLimit) {
    const first = entries[0];
    requireValid(first.status === 'proposed' && first.failures === 0 && first.at === value.createdAt);
  }
  const task = checkpoint(value, entries, value.plan, value.verification);
  requireValid(value.status === task.status && value.consecutiveFailures === task.consecutiveFailures &&
    value.updatedAt === task.updatedAt);
  if (task.roundtable) {
    const keys = Object.keys(task.roundtable);
    record(value.roundtable, keys);
    requireValid(keys.every(key => value.roundtable[key] === task.roundtable[key]));
  } else requireValid(value.roundtable === null);
  return task;
}

export function serializePipeline(task) {
  return JSON.stringify(restore(task));
}

export function deserializePipeline(raw) {
  requireValid(typeof raw === 'string');
  requireValid(raw.length <= byteLimit && Buffer.byteLength(raw) <= byteLimit, 'CHECKPOINT_TOO_LARGE');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('INVALID_CHECKPOINT'), { code: 'INVALID_CHECKPOINT' });
  }
  return restore(parsed);
}
