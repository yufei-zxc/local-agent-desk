// P0 数据层纯逻辑（云端先行，白天接线用）。零依赖 ESM。
// ① 任务账本字段 + 实况时间戳 ② 席位真探活判定

export const TASK_STATUSES = ['queued','claimed','running','blocked','done','dropped'];

export function makeTask({id,title,owner=null,etaMinutes=null,priority='normal',now=Date.now()}={}) {
  if(!id||!title) throw new Error('id/title required');
  return {id,title,owner,status:'queued',priority,
    enqueuedAt:now,claimedAt:null,startedAt:null,updatedAt:now,
    etaMinutes,heartbeatAt:null,rank:null,blockedReason:null,retryCount:0};
}
const FLOW={queued:['claimed','blocked','dropped'],claimed:['running','blocked','queued','dropped'],
  running:['done','blocked','queued'],blocked:['queued','claimed','dropped'],done:[],dropped:['queued']};
export function transition(task,to,now=Date.now(),patch={}) {
  if(!FLOW[task.status]?.includes(to)) throw new Error(`bad flow ${task.status}->${to}`);
  const t={...task,...patch,status:to,updatedAt:now};
  if(to==='claimed')t.claimedAt=now;
  if(to==='running'){t.startedAt=now;t.heartbeatAt=now;}
  if(to!=='blocked')t.blockedReason=null;
  return t;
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
// 实况数据年龄
export function dataAge(updatedAt,now=Date.now(),staleMs=10*60e3){
  if(!updatedAt)return{ageMs:null,label:'无时间戳',stale:true};
  const ageMs=Math.max(0,now-updatedAt);
  const label=ageMs<60e3?'刚刚':ageMs<3600e3?`${Math.floor(ageMs/60e3)}分钟前`:`${Math.floor(ageMs/3600e3)}小时前`;
  return{ageMs,label,stale:ageMs>staleMs};
}
// 席位真探活：最近真实响应判定，假在线降级
export function seatHealth(seat,now=Date.now(),{staleMs=5*60e3}={}){
  const lastOkAt=seat?.lastOkAt??null;
  if(seat?.busyUntil&&seat.busyUntil>now)return{state:'busy',dispatchable:false,reason:'busy',lastOkAt};
  if(!lastOkAt)return{state:'offline',dispatchable:false,reason:'never-responded',lastOkAt};
  const age=now-lastOkAt;
  if(age>staleMs)return{state:'offline',dispatchable:false,reason:`stale-${Math.floor(age/60e3)}m`,lastOkAt};
  return{state:'online',dispatchable:true,reason:'ok',lastOkAt};
}
export function pickSeat(seats,now=Date.now(),opts){
  return seats.find(s=>seatHealth(s,now,opts).dispatchable)??null;
}
