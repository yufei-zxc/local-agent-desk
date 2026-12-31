export function score(seat){const r=seat.done+seat.failed?seat.done/(seat.done+seat.failed):1;return r*70+(seat.free?30:0)-seat.offline*2;}
export function route(seats,urgent){
  const online=seats.filter(s=>s.online&&s.idle);
  const pool=urgent?online:(online.filter(s=>s.free).length?online.filter(s=>s.free):online);
  return pool.sort((a,b)=>(urgent?(b.done/(b.done+b.failed||1))-(a.done/(a.done+a.failed||1)):score(b)-score(a)))[0]||null;
}
