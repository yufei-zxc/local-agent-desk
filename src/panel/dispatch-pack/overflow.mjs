// 溢出执行位标签分流：编程积压->neon（暂停期单路，恢复S档六路）；
// 非编程急活->Muse子代理/本机席位；待办超6拆分或请示开新对话（不自动开）。
export function routeOverflow(tasks,{neonLanes=1}={}){
  const queued=tasks.filter(t=>t.status==='queued');
  const coding=queued.filter(t=>(t.tags??[]).includes('coding'));
  const urgentNonCoding=queued.filter(t=>!(t.tags??[]).includes('coding')&&t.priority==='urgent');
  const rest=queued.filter(t=>!coding.includes(t)&&!urgentNonCoding.includes(t));
  return{
    neon:coding.slice(0,neonLanes).map(t=>t.id),
    neonWaiting:coding.slice(neonLanes).map(t=>t.id),
    claudeOrSeat:urgentNonCoding.map(t=>t.id),
    normalQueue:rest.map(t=>t.id),
    backlog:queued.length,
    needSplit:queued.length>6, // 超6：拆分或请示开新对话，不自动开
  };
}

// 积压拆分/请示提案：待办>6 时给出拆分方案（按标签分组、每组≤3条对齐一对话三任务规矩），
// 只提案不自动开新对话，requiresApproval 恒 true，等 yufei 点头。
export function proposeBacklogSplit(tasks, { threshold = 6, perGroup = 3 } = {}) {
  const queued = tasks.filter(t => t.status === 'queued');
  if (queued.length <= threshold)
    return { needSplit: false, backlog: queued.length, groups: [], requiresApproval: false,
      proposal: `积压${queued.length}≤${threshold}，不拆分` };
  const byTag = new Map();
  for (const t of queued) {
    const key = (t.tags ?? [])[0] ?? '未分类';
    if (!byTag.has(key)) byTag.set(key, []);
    byTag.get(key).push(t.id);
  }
  const groups = [];
  for (const [tag, ids] of byTag)
    for (let i = 0; i < ids.length; i += perGroup)
      groups.push({ tag, taskIds: ids.slice(i, i + perGroup) });
  return { needSplit: true, backlog: queued.length, groups, requiresApproval: true,
    proposal: `积压${queued.length}>${threshold}，建议拆${groups.length}组（每组≤${perGroup}条），` +
      `请示 yufei 是否开新对话承接，不自动开` };
}

// 拆分提案 -> 会议厅结论形状（spark-conclusion-task convertConclusion 入参）：
// {id, summary, decisions[], actionItems[{title, ownerId, effort}]}，每组一条 actionItem。
export function splitProposalToConclusion(proposal, { id = 'backlog-split', ownerId = '总控' } = {}) {
  return { id, summary: proposal.proposal,
    decisions: [`积压${proposal.backlog}拆${proposal.groups.length}组，等yufei点头不自动开新对话`,
      ...(proposal.groups.length > 10 ? ['组数>10超结论转任务单批上限，须分批转换防静默跳过'] : [])],
    actionItems: proposal.groups.map((g, i) => ({
      title: `承接${g.tag}组${i + 1}：${g.taskIds.join(',')}`,
      ownerId, effort: Math.min(5, Math.max(1, g.taskIds.length)) })) };
}
