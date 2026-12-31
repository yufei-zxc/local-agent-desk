// 调度循环集成原型：一轮 = 扫空闲 → 查锁 → 150%计时回收 → 匹配建议
// 纯逻辑，不派单不写盘；建议由调用方执行。记分牌接口：seat.score{successRate,cost} 免费优先。
import {transition,rankQueue,staleTasks,seatHealth} from './dispatch-data.mjs';
// 路径归一：./src/a.mjs、src\a.mjs、src/a.mjs 视为同一文件（镜像路径防并发写）
export const normPath = f => String(f).replace(/\\/g,'/').replace(/^\.\//,'').toLowerCase();

export function runLoop({tasks,seats,locks={},now=Date.now()}={}){
  const events=[]; let ts=tasks.map(t=>({...t}));
  // 1 计时回收：stale 的 running/claimed -> blocked，释放其锁
  const stale=new Set(staleTasks(ts,now));
  ts=ts.map(t=>{
    if(stale.has(t.id)&&(t.status==='running'||t.status==='claimed')){
      events.push({type:'recovered-blocked',task:t.id});
      return transition(t,'blocked',now,{blockedReason:'over-150%'});
    } return t;});
  const heldBy=new Set(ts.filter(t=>t.status==='running'||t.status==='claimed').map(t=>t.id));
  const liveLocks=Object.fromEntries(Object.entries(locks).filter(([,owner])=>heldBy.has(owner)).map(([f,o])=>[normPath(f),o]));
  for(const f of Object.keys(locks)) if(!(normPath(f) in liveLocks)) events.push({type:'lock-released',file:f});
  // 2 扫空闲席位（真探活，假在线跳过），记分排序：免费优先→成功率
  const idle=seats.filter(s=>seatHealth(s,now).dispatchable)
    .sort((a,b)=>((a.score?.cost??0)-(b.score?.cost??0))||((b.score?.successRate??0)-(a.score?.successRate??0)));
  for(const s of seats) if(!seatHealth(s,now).dispatchable) events.push({type:'seat-skipped',seat:s.id,reason:seatHealth(s,now).reason});
  // 3 匹配：排位后的 queued，文件锁冲突跳过
  ts=rankQueue(ts);
  const suggestions=[]; const used=new Set();
  for(const t of ts.filter(x=>x.status==='queued').sort((a,b)=>a.rank-b.rank)){
    const conflict=(t.files??[]).filter(f=>liveLocks[normPath(f)]&&liveLocks[normPath(f)]!==t.id);
    if(conflict.length){events.push({type:'lock-conflict-skip',task:t.id,files:conflict});continue;}
    const seat=idle.find(s=>!used.has(s.id));
    if(!seat)break;
    used.add(seat.id);
    for(const f of t.files??[]) liveLocks[normPath(f)]=t.id; // 本轮派单即上锁，同文件不双派
    suggestions.push({task:t.id,seat:seat.id,rank:t.rank});
    events.push({type:'match',task:t.id,seat:seat.id});
  }
  return{tasks:ts,suggestions,locks:liveLocks,events};
}
// 卡点恢复插队：blocked -> queued + priority recovered（排位仅次于 urgent）
export function recoverTask(task,now=Date.now()){
  return transition(task,'queued',now,{priority:'recovered'});
}
