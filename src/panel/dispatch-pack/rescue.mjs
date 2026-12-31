export function evaluate(task, now){
  const elapsed=(now-task.startedAt)/60000;
  if(task.status==='running'&&elapsed>task.etaMinutes*1.5) return {action:'blocked',reason:'over150',elapsed};
  return {action:'wait',elapsed};
}
export function rescue(task, seats){
  const free=seats.find(s=>s.idle&&s.id!==task.seatId);
  if(free) return {action:'switch',to:free.id};
  return {action:'help',topic:`[互助] ${task.title}`};
}
export function lockExpired(lock,now){return now-lock.acquiredAt>lock.etaMinutes*1.5*60000;}
export function pickNext(tasks,seats){
  const idle=seats.filter(s=>s.idle);
  return tasks.filter(t=>t.status==='todo').slice(0,idle.length);
}
export function requeue(tasks,recovered){return [recovered,...tasks.filter(t=>t.id!==recovered.id)];}
