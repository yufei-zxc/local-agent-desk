// 真机验收：在真实面板上派两个「显式同名 taskId」的 mock 会话，
// 订阅 SSE，检查 session.updated 是否两个会话都收到（而不是全投给后一个）。
// 这是根治 Q7-B / R4 错投的生产链路证据，不是单测。

const BASE = 'http://127.0.0.1:7788';
const seen = [];
const ac = new AbortController();

const stream = (async () => {
  const res = await fetch(`${BASE}/api/stream`, { signal: ac.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const parts = buf.split('\n\n');
    buf = parts.pop() ?? '';
    for (const p of parts) {
      // SSE 的类型在 event: 行，data 里没有 type 字段
      const evtLine = p.split('\n').find((l) => l.startsWith('event:'));
      const dataLine = p.split('\n').find((l) => l.startsWith('data:'));
      if (!evtLine || !dataLine) continue;
      if (evtLine.slice(6).trim() !== 'session.updated') continue;
      try {
        const obj = JSON.parse(dataLine.slice(5).trim());
        if (obj?.sessionId) seen.push(obj);
      } catch { /* 忽略非 JSON 心跳 */ }
    }
  }
})().catch(() => {});

await new Promise((r) => setTimeout(r, 600));

const tasks = [{
  taskId: 'dup-live', title: '错投验收', brief: '两个会话同名 taskId',
  requiredCapabilities: ['text'], permissionNeeded: 'write',
  acceptance: { minBytes: 1 },
}];
const ids = [];
for (const label of ['misrouteA', 'misrouteB']) {
  const r = await fetch(`${BASE}/api/dispatch`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ objective: '事件错投真机验收', sessionLabel: label, skipDiscussion: true, tasks }),
  });
  const j = await r.json();
  console.log(label, r.status, j.sessionId);
  ids.push(j.sessionId);
}

await new Promise((r) => setTimeout(r, 6000));
ac.abort();
await stream;

const touched = new Set(seen.map((e) => e.sessionId ?? e.data?.sessionId).filter(Boolean));
console.log('');
console.log('SSE session.updated 覆盖的会话：', [...touched].join(', '));
const bothCovered = ids.every((id) => touched.has(id));
console.log(bothCovered
  ? '【通过】两个会话都收到了自己的事件，未发生错投。'
  : '【失败】有会话没收到事件，仍被另一个会话顶掉。');
process.exit(bothCovered ? 0 : 1);