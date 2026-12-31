// 调度日志+问题日志自动汇总原型（2027-01-01）
// 输入一轮轮调度 events + 任务快照 + 对话状态，输出每日汇总/问题清单/轮换触发检测。
// 纯逻辑零依赖，只汇总不写盘；落盘/推送由调用方做。
const PROBLEM_TYPES = new Set(['recovered-blocked', 'lock-conflict-skip', 'seat-skipped',
  'task-deferred', 'lock-released']);

// summarizeDay({events, tasks, chats, date, thresholds}) 
// events: [{type, task?, seat?, at?}]（接线包各轮 events 拼接即可）
// chats: [{id, name, messages, lastMilestoneAt?}] 对话轮换检测用
export function summarizeDay({ events = [], tasks = [], chats = [], claims = null, alerts = [], date = null,
  thresholds = {} } = {}) {
  const { chatMessageLimit = 800, stuckRepeatLimit = 3, fakeOnlineLimit = 5 } = thresholds;
  const counts = {};
  for (const e of events) counts[e.type] = (counts[e.type] ?? 0) + 1;
  // 问题清单：按任务/席位聚合问题事件，重复出现标次数
  const probMap = new Map();
  for (const e of events) {
    if (!PROBLEM_TYPES.has(e.type)) continue;
    const key = `${e.type}:${e.task ?? e.seat ?? e.file ?? ''}`;
    const p = probMap.get(key) ?? { type: e.type, task: e.task ?? null,
      seat: e.seat ?? null, count: 0, reasons: new Set() };
    p.count++; if (e.reason) p.reasons.add(e.reason);
    probMap.set(key, p);
  }
  const problems = [...probMap.values()]
    .map(p => ({ ...p, reasons: [...p.reasons] }))
    .sort((a, b) => b.count - a.count);
  const stuck = tasks.filter(t => t.status === 'blocked')
    .map(t => ({ id: t.id, title: t.title ?? null, reason: t.blockedReason ?? null,
      retryCount: t.retryCount ?? 0 }));
  // 轮换触发检测：对话过长 / 同任务反复卡住 / 假在线频发
  const rotationTriggers = [];
  for (const c of chats) {
    if ((c.messages ?? 0) >= chatMessageLimit)
      rotationTriggers.push({ kind: 'chat-too-long', chat: c.name ?? c.id,
        detail: `${c.messages}条≥${chatMessageLimit}，建议轮换新对话` });
  }
  for (const p of problems) {
    if (p.type === 'recovered-blocked' && p.count >= stuckRepeatLimit)
      rotationTriggers.push({ kind: 'task-repeatedly-stuck', task: p.task,
        detail: `卡住${p.count}次≥${stuckRepeatLimit}，建议换席位/拆小/开互助` });
    if (p.type === 'seat-skipped' && p.count >= fakeOnlineLimit)
      rotationTriggers.push({ kind: 'seat-fake-online', seat: p.seat,
        detail: `假在线跳过${p.count}次≥${fakeOnlineLimit}，建议查心跳/降级席位` });
  }
  // 假账检测：自报执行/待执行数与实测任务数对不上（2027-01-01 旧总控事件）
  if (claims) {
    const actualRunning = tasks.filter(t => t.status === 'running' || t.status === 'claimed').length;
    const actualQueued = tasks.filter(t => t.status === 'queued').length;
    if ((claims.running ?? actualRunning) !== actualRunning || (claims.queued ?? actualQueued) !== actualQueued)
      rotationTriggers.push({ kind: 'ledger-mismatch',
        detail: `自报执行${claims.running}/待${claims.queued}，实测执行${actualRunning}/待${actualQueued}，疑假账建议轮换核账` });
  }
  return { date, counts, problems, stuck, rotationTriggers, alerts: [...new Set(alerts)],
    summary: `派单${counts.match ?? 0} 卡住回收${counts['recovered-blocked'] ?? 0} ` +
      `锁冲突${counts['lock-conflict-skip'] ?? 0} 假在线跳过${counts['seat-skipped'] ?? 0} ` +
      `延后${counts['task-deferred'] ?? 0} 当前卡住${stuck.length} 轮换触发${rotationTriggers.length}` };
}

// 汇总 -> markdown 日报（问题日志落盘形状）
export function renderDailyLog(r) {
  const lines = [`# 调度日报 ${r.date ?? ''}`, '', r.summary, '', '## 问题清单'];
  if (!r.problems.length) lines.push('- 无');
  for (const p of r.problems)
    lines.push(`- ${p.type} ${p.task ?? p.seat ?? ''} ×${p.count}${p.reasons.length ? '（' + p.reasons.join('/') + '）' : ''}`);
  lines.push('', '## 当前卡住');
  if (!r.stuck.length) lines.push('- 无');
  for (const s of r.stuck) lines.push(`- ${s.id} ${s.title ?? ''} 原因:${s.reason ?? '未知'} 重试${s.retryCount}`);
  lines.push('', '## 轮换触发');
  if (!r.rotationTriggers.length) lines.push('- 无');
  for (const t of r.rotationTriggers) lines.push(`- [${t.kind}] ${t.detail}`);
  lines.push('', '## 告警');
  if (!r.alerts?.length) lines.push('- 无');
  for (const a of r.alerts ?? []) lines.push(`- ⚠️ ${a}`);
  return lines.join('\n');
}

// 日报+早上待点头合并模板：调度日报在前，待点头清单在后（yufei 早上一次看完）
export function renderMorningBrief(dayLog, approvals = [], selfCheck = null) {
  const lines = [];
  if (dayLog.alerts?.length) lines.push(...dayLog.alerts.map(a => `> ⚠️ ${a}`), '');
  lines.push(renderDailyLog(dayLog), '');
  if (selfCheck) lines.push('## 夜间自检',
    `- 接线包 ${selfCheck.version ?? ''} ${selfCheck.ok ? '✅全绿' : '❌有失败'}（${selfCheck.suites ?? '?'}套件）详见 ${selfCheck.path ?? 'selfcheck报告'}${selfCheck.ok ? '，口径防漂移链已通' : ''}${selfCheck.logAssertions ? `，调度日志${selfCheck.logAssertions}断言` : ''}${selfCheck.alertAssertions ? `、自检告警${selfCheck.alertAssertions}断言` : ''}`, '');
  lines.push('## 早上待点头');
  if (!approvals.length) lines.push('- 无');
  approvals.forEach((a, i) => lines.push(`${i + 1}. ${typeof a === 'string' ? a : a.title}${a?.owner ? `（${a.owner}）` : ''}`));
  return lines.join('\n');
}

// 待点头对账：清单条目 vs 已完成记录（账本里程碑文本），关键词命中标已完成防过期清单误报
export function reconcileApprovals(approvals = [], doneRecords = []) {
  const doneText = doneRecords.join('\n');
  const pending = [], done = [];
  for (const a of approvals) {
    const title = typeof a === 'string' ? a : a.title;
    const keywords = (typeof a === 'object' && a.keywords) ||
      title.split(/[：:，、\s]/).filter(w => w.length >= 3).slice(0, 3);
    if (/^\[x\]/i.test(title)) { done.push({ title, matched: 'checkbox' }); continue; }
    if (/^\[ \]/.test(title)) { pending.push({ title }); continue; } // 明确未勾不靠关键词误判
    const hit = keywords.find(k => doneText.includes(k));
    (hit ? done : pending).push(hit ? { title, matched: hit } : { title });
  }
  return { pending, done, stale: done.length > 0 };
}
