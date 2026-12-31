// 轻重搭配（2027-01-01 yufei 定规矩）：派发前标轻/重，重不扎堆、至少一半轻量，评估记日志。
// 纯逻辑零依赖。接法：balancedRound(input) 替代 runDispatchRound，其余入参/出参形状不变，
// 额外返回 deferred（本轮因轻重配额延后的 queued 任务，仍留在队列下轮再派）。
import { runDispatchRound, adaptTask, adaptSeat, ledger, spill } from './index.mjs';

export const DEFAULT_HEAVY_ETA_MINUTES = 30;
export const DEFAULT_HEAVY_TAGS = ['coding', 'refactor', '重构', '架构', '迁移', '重'];
export const DEFAULT_LIGHT_TAGS = ['docs', '文档', '查询', '轻'];

// assessSize(task, opts) -> { size:'heavy'|'light', reason }
// 判定序：显式 size/weight 标注 > 重标签 > eta>=阈值(默认30m，等于阈值算重) > 轻标签/默认轻。
export function assessSize(task = {}, { heavyEtaMinutes = DEFAULT_HEAVY_ETA_MINUTES,
  heavyTags = DEFAULT_HEAVY_TAGS, lightTags = DEFAULT_LIGHT_TAGS } = {}) {
  const explicit = task.size ?? task.weight;
  if (explicit === 'heavy' || explicit === '重') return { size: 'heavy', reason: 'explicit' };
  if (explicit === 'light' || explicit === '轻') return { size: 'light', reason: 'explicit' };
  const tags = [...(task.tags ?? []), ...(task.labels ?? [])].map(String);
  const heavyTag = tags.find(t => heavyTags.includes(t));
  if (heavyTag) return { size: 'heavy', reason: `tag:${heavyTag}` };
  const eta = task.etaMinutes ?? task.estimatedMinutes ?? task.eta ?? null;
  if (eta != null && eta >= heavyEtaMinutes)
    return { size: 'heavy', reason: `eta:${eta}>=${heavyEtaMinutes}` };
  const lightTag = tags.find(t => lightTags.includes(t));
  if (lightTag) return { size: 'light', reason: `tag:${lightTag}` };
  return { size: 'light', reason: eta == null ? 'no-eta-default-light' : `eta:${eta}<${heavyEtaMinutes}` };
}

const interleave = (heavy, light) => { // 轻重交错，尽量不让重相邻；同类内保持队列序
  const out = [], [a, b] = light.length >= heavy.length ? [light, heavy] : [heavy, light];
  for (let i = 0; i < a.length; i++) { out.push(a[i]); if (b[i]) out.push(b[i]); }
  return out;
};

// balanceBatch(tasks, { batchSize=tasks.length, maxHeavyRatio=0.5, ...assessOpts })
// 槽位模型：重槽=floor(batchSize*ratio)（batch>=1 时至少1，单条重活不卡死），
// 轻可占用未用满的重槽；全重队列只填满重槽、其余延后（留位等轻活，满足至少一半轻）。
export function balanceBatch(tasks = [], { batchSize = tasks.length, maxHeavyRatio = 0.5, ...assessOpts } = {}) {
  const assessed = tasks.map(t => ({ task: t, ...assessSize(t, assessOpts) }));
  const heavySlots = batchSize >= 1 ? Math.max(1, Math.floor(batchSize * maxHeavyRatio)) : 0;
  const pickedHeavy = [], pickedLight = [], deferred = [];
  // 饥饿防护：重任务按入队时间最老优先占重槽（轻活涌入不饿死老重任务）
  const ordered = [...assessed.filter(a => a.size === 'heavy')
      .sort((x, y) => (x.task.enqueuedAt ?? 0) - (y.task.enqueuedAt ?? 0)),
    ...assessed.filter(a => a.size !== 'heavy')];
  for (const a of ordered) {
    if (a.size === 'heavy') {
      if (pickedHeavy.length < heavySlots) pickedHeavy.push(a);
      else deferred.push({ ...a, reason: 'heavy-quota' });
    } else pickedLight.push(a);
  }
  const lightCap = Math.max(0, batchSize - pickedHeavy.length);
  for (const a of pickedLight.splice(lightCap)) deferred.push({ ...a, reason: 'batch-full' });
  const batch = interleave(pickedHeavy, pickedLight)
    .map(a => ({ ...a.task, size: a.size, sizeReason: a.reason }));
  const events = [
    ...assessed.map(a => ({ type: 'size-assessed', task: a.task.id, size: a.size, reason: a.reason })),
    { type: 'batch-balanced', heavy: pickedHeavy.length, light: pickedLight.length,
      deferred: deferred.length, batchSize, maxHeavyRatio },
    ...deferred.map(a => ({ type: 'task-deferred', task: a.task.id, size: a.size, reason: a.reason })),
  ];
  return { batch, deferred: deferred.map(a => ({ task: a.task, size: a.size, reason: a.reason })),
           events, stats: { heavy: pickedHeavy.length, light: pickedLight.length, deferred: deferred.length } };
}

// balancedRound(input, opts)：queued 任务先过轻重配额再进调度循环，
// 非 queued（running/blocked 等）直通不延后；suggestions 标注 size，events 并入评估日志。
export function balancedRound(input = {}, { batchSize, maxHeavyRatio = 0.5, ...assessOpts } = {}) {
  const tasks = (input.tasks ?? []).map(adaptTask);
  const queued = tasks.filter(t => t.status === 'queued');
  const rest = tasks.filter(t => t.status !== 'queued');
  // 槽位只算真可派席位（假在线不占配额，否则重活会扎堆派给少数真席位，fuzz实测）
  const now = input.now ?? Date.now();
  const dispatchable = (input.seats ?? []).filter(s => ledger.seatHealth(adaptSeat(s, now), now).dispatchable).length;
  const slots = batchSize ?? Math.max(1, dispatchable);
  const { batch, deferred, events } = balanceBatch(queued, { batchSize: slots, maxHeavyRatio, ...assessOpts });
  const r = runDispatchRound({ ...input, tasks: [...rest, ...batch] });
  const sizeOf = new Map(batch.map(t => [t.id, t.size]));
  let suggestions = r.suggestions.map(s => ({ ...s, size: sizeOf.get(s.task) ?? null }));
  // 后置配额守卫：锁冲突等跳过会让实际派单重占比超半（500压测实测8/14），
  // 超额重派单降为延后，席位宁空不扎堆。
  const extraDeferred = [];
  while (suggestions.length > 1 &&
         suggestions.filter(s => s.size === 'heavy').length > Math.ceil(suggestions.length / 2)) {
    const idx = suggestions.map((s, i) => [s, i]).filter(([s]) => s.size === 'heavy').pop()[1];
    const [cut] = suggestions.splice(idx, 1);
    extraDeferred.push({ task: batch.find(t => t.id === cut.task) ?? { id: cut.task },
      size: 'heavy', reason: 'heavy-ratio-guard' });
    events.push({ type: 'task-deferred', task: cut.task, size: 'heavy', reason: 'heavy-ratio-guard' });
  }
  // 未派出的 batch queued（锁冲突/席位不足）也归 deferred，防调用方丢账（100轮长跑实测丢41）
  const dispatchedIds = new Set(suggestions.map(s => s.task));
  for (const t of batch) if (!dispatchedIds.has(t.id) &&
      !extraDeferred.some(d => d.task.id === t.id))
    { extraDeferred.push({ task: t, size: t.size, reason: 'not-dispatched' });
      events.push({ type: 'task-deferred', task: t.id, size: t.size, reason: 'not-dispatched' }); }
  const deferredIds = new Set(extraDeferred.map(d => d.task.id));
  const allDeferred = [...deferred, ...extraDeferred];
  // 溢出积压须含延后任务，否则 backlog 低估、needSplit 不触发（自优化实测）
  const overflow = spill.routeOverflow(
    [...r.tasks.filter(t => !deferredIds.has(t.id)), ...allDeferred.map(d => ({ ...d.task, status: 'queued' }))],
    { neonLanes: input.neonLanes ?? 1 });
  const keptTasks = r.tasks.filter(t => !deferredIds.has(t.id));
  return { ...r, overflow, tasks: keptTasks,
    allTasks: [...keptTasks, ...allDeferred.map(d => ({ ...d.task, status: 'queued' }))], suggestions,
    deferred: allDeferred, events: [...events, ...r.events] };
}
