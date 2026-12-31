// P0 数据层纯逻辑（云端先行，白天接线用）。零依赖 ESM。
// ① 任务账本字段 + 实况时间戳 ② 席位真探活判定

export const TASK_STATUSES = ['queued','claimed','running','blocked','done','dropped'];

/** 时间戳统一解析为 epoch ms（接受 epoch ms 数值或 ISO 字符串；非法/null 返回 null，不返回 NaN）。 */
export function toMs(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(n) ? n : null;
}
const toIso = (ms) => (ms == null ? null : new Date(ms).toISOString());

export function makeTask({id,title,owner=null,etaMinutes=null,priority='normal',now=Date.now()}={}) {
  if(!id||!title) throw new Error('id/title required');
  return {id,title,owner,status:'queued',priority,
    createdAt:now,enqueuedAt:now,claimedAt:null,startedAt:null,updatedAt:now,
    finishedAt:null,doneAt:null,blockedAt:null,lastBlockedAt:null,requeuedAt:null,
    etaMinutes,heartbeatAt:null,rank:null,blockedReason:null,retryCount:0};
}
const FLOW={queued:['claimed','blocked','dropped'],claimed:['running','blocked','queued','dropped'],
  running:['done','blocked','queued'],blocked:['queued','claimed','dropped'],done:[],dropped:['queued']};
export function transition(task,to,now=Date.now(),patch={}) {
  if(!FLOW[task.status]?.includes(to)) throw new Error(`bad flow ${task.status}->${to}`);
  const t={...task,...patch,status:to,updatedAt:now};
  if(to==='claimed'){if(t.claimedAt==null)t.claimedAt=now;}
  if(to==='running'){if(t.startedAt==null)t.startedAt=now;t.heartbeatAt=now;}
  if(to==='blocked'){t.blockedAt=now;t.blockedReason=patch.blockedReason??task.blockedReason??'blocked';}
  if(to!=='blocked'){if(task.status==='blocked'||task.status==='stuck')t.lastBlockedAt=task.blockedAt??task.stuckAt??task.lastBlockedAt??now;t.blockedAt=null;t.blockedReason=null;}
  if(to==='done'){t.finishedAt=now;t.doneAt=now;}
  if(to==='dropped'){t.finishedAt=now;}
  if(to==='queued'&&task.status!=='queued'){t.requeuedAt=now;if(t.claimedAt!=null)t.retryCount=(t.retryCount||0)+1;}
  return t;
}
/**
 * 账本标准字段时间戳视图（纯函数，不改原任务）：
 * 返回 10 个核心时间戳的 epoch ms 数值（*Ms 后缀同样保留）与 ISO 字符串（iso 子对象），并附实况数据年龄 dataAge。
 */
export function ledgerTimestamps(task={},now=Date.now(),staleMs=10*60e3){
  const pick=(...keys)=>{for(const k of keys){const v=toMs(task[k]);if(v!=null)return v;}return null;};
  const fields={
    createdAt:pick('createdAt','enqueuedAt','queuedAt'),
    enqueuedAt:pick('enqueuedAt','queuedAt','createdAt'),
    claimedAt:pick('claimedAt'),
    startedAt:pick('startedAt','claimedAt'),
    heartbeatAt:pick('heartbeatAt','lastReportAt','updatedAt'),
    updatedAt:pick('updatedAt'),
    blockedAt:pick('blockedAt','stuckAt'),
    finishedAt:pick('finishedAt','doneAt'),
    doneAt:pick('doneAt','finishedAt'),
    requeuedAt:pick('requeuedAt'),
  };
  const ms={},iso={};
  for(const [k,v] of Object.entries(fields)){ms[`${k}Ms`]=v;iso[k]=toIso(v);}
  const ref=fields.updatedAt??fields.heartbeatAt??fields.enqueuedAt;
  return {...fields,...ms,iso,dataAge:dataAge(ref,now,staleMs)};
}
// 排位：急>卡点恢复>常>缓，同级 FIFO；只排 queued
const PRI={urgent:0,recovered:1,normal:2,low:3};
export function rankQueue(tasks){
  const q=tasks.filter(t=>t.status==='queued')
    .sort((a,b)=>(PRI[a.priority]??2)-(PRI[b.priority]??2)||a.enqueuedAt-b.enqueuedAt);
  const rank=new Map(q.map((t,i)=>[t.id,i+1]));
  return tasks.map(t=>({...t,rank:rank.get(t.id)??null}));
}
// 未认领超时 / 运行超150% -> blocked 候选
export function staleTasks(tasks,now=Date.now(),{claimTimeoutMs=30*60e3}={}){
  return tasks.filter(t=>{
    if(t.status==='queued')return now-t.enqueuedAt>claimTimeoutMs;
    if((t.status==='running'||t.status==='claimed')&&t.etaMinutes){
      const start=t.startedAt??t.claimedAt; return start&&now-start>t.etaMinutes*60e3*1.5;}
    return false;}).map(t=>t.id);
}
// 实况数据年龄（支持 epoch ms 或 ISO 字符串；0 是合法 epoch 值不当 falsy 漏掉）
export function dataAge(updatedAt,now=Date.now(),staleMs=10*60e3){
  const ms=toMs(updatedAt);
  if(ms==null)return{ageMs:null,label:'无时间戳',stale:true,updatedAtMs:null};
  const ageMs=Math.max(0,now-ms);
  const label=ageMs<60e3?'刚刚':ageMs<3600e3?`${Math.floor(ageMs/60e3)}分钟前`:`${Math.floor(ageMs/3600e3)}小时前`;
  return{ageMs,label,stale:ageMs>staleMs,updatedAtMs:ms};
}
// 席位真探活：最近探活明确失败且未超 TTL 一票否决（不能被更新的自报心跳掩盖）；其余保持原型 lastOkAt 判定并附年龄字段
export function seatHealth(seat,now=Date.now(),{staleMs=5*60e3,probeTtlMs=5*60e3}={}){
  const p=seat?.probe&&typeof seat.probe==='object'?seat.probe:null;
  const probeStatus=seat?.probeStatus??p?.status??null;
  const probeOkAt=toMs(seat?.probeOkAt??p?.okAt);
  const probeCheckedAt=toMs(seat?.probeCheckedAt??p?.checkedAt??seat?.probeFailedAt??p?.failedAt);
  const lastOkMs=toMs(seat?.lastOkAt);
  const extra={ageMs:lastOkMs==null?null:Math.max(0,now-lastOkMs),probeOkAt,probeAgeMs:probeOkAt==null?null:Math.max(0,now-probeOkAt),probeStatus};
  const lastOkAt=seat?.lastOkAt??null;
  if(seat?.busyUntil&&toMs(seat.busyUntil)>now)return{state:'busy',dispatchable:false,reason:'busy',lastOkAt,...extra};
  const failRef=probeCheckedAt??probeOkAt;
  if(probeStatus==='failed'&&(failRef==null||now-failRef<=probeTtlMs))return{state:'offline',dispatchable:false,reason:'probe-failed',lastOkAt,...extra};
  if(!lastOkAt)return{state:'offline',dispatchable:false,reason:'never-responded',lastOkAt,...extra};
  const age=extra.ageMs;
  if(age==null||age>staleMs)return{state:'offline',dispatchable:false,reason:`stale-${Math.floor((age??Infinity)/60e3)}m`,lastOkAt,...extra};
  return{state:'online',dispatchable:true,reason:'ok',lastOkAt,...extra};
}
export function pickSeat(seats,now=Date.now(),opts){
  return seats.find(s=>seatHealth(s,now,opts).dispatchable)??null;
}
