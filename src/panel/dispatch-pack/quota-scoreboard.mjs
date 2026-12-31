// 席位记分牌+额度感知路由：成功率/耗时/额度余量综合选席
export function seatScore(s={}){const total=(s.done||0)+(s.failed||0);const rate=total?(s.done||0)/total:0.5;const quota=s.quotaLeft==null?1:Math.max(0,Math.min(1,s.quotaLeft));return Math.round(rate*70+quota*30);}
export function pickSeat(seats=[]){const on=seats.filter(s=>s.online);if(!on.length)return null;return on.map(s=>({...s,score:seatScore(s)})).sort((a,b)=>b.score-a.score)[0];}
