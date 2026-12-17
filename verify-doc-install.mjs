/**
 * 只读复核脚本：按 ui-design.md 第二节「安装与使用」在隔离端口 7799 走一遍。
 * 不碰 7788，不改 config，只用 mock 成员派单（不驱动 GUI、不耗积分）。
 */
const B = 'http://127.0.0.1:7799';
const get = async (p) => {
  const r = await fetch(B + p);
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch {}
  return { code: r.status, headers: Object.fromEntries(r.headers), body: j, text: t };
};
const post = async (p, o) => {
  const r = await fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });
  return { code: r.status, body: await r.json().catch(() => null) };
};
const line = (s) => console.log(s);

line('【步骤1】打开面板');
const page = await get('/');
line(`  GET /            → ${page.code}, ${page.text.length} 字节, 含<title>协作面板: ${page.text.includes('协作面板')}`);
const health = await get('/api/health');
line(`  GET /api/health  → ${health.code} pid=${health.body?.pid} lock.busy=${health.body?.lock?.busy}`);
const lock = await get('/api/lock');
line(`  GET /api/lock    → ${lock.code} ${JSON.stringify(lock.body)}`);

line('【步骤2】看成员探活');
const drv = await get('/api/drivers');
for (const d of drv.body.drivers) {
  line(`  ${d.id.padEnd(14)} ok=${String(d.ok).padEnd(5)} kind=${String(d.kind).padEnd(13)} cost=${d.cost} circuit=${JSON.stringify(d.circuit)} detail=${d.detail ?? ''}`);
}
line(`  字段核对: meta 存在=${drv.body.drivers.some((d) => d.meta !== undefined)}, circuit 字段全员存在=${drv.body.drivers.every((d) => 'circuit' in d)}`);

line('【步骤3】派第一单（mock，不传 excludeMocks，验证文档 §2.3 最后一行「会落到 mock」）');
const d = await post('/api/dispatch', {
  objective: '文档复核-安装链路',
  sessionLabel: 'doc-verify',
  skipDiscussion: true,
  tasks: [{ title: '写一份说明', brief: '生成一段说明文字', requiredCapabilities: ['planning'], permissionNeeded: 'read', acceptance: { minBytes: 10 }, deadlineMs: 20000 }],
});
line(`  POST /api/dispatch → ${d.code} ${JSON.stringify(d.body)}`);
const sid = d.body?.sessionId;
line(`  同步返回 sessionId=${Boolean(sid)}（文档 §2.2 声称同步返回）`);

line('【步骤4】看验收');
let s = null;
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  s = (await get(`/api/session?id=${encodeURIComponent(sid)}`)).body;
  if (s?.results?.length) break;
}
line(`  counts = ${JSON.stringify(s?.counts)}`);
const r0 = s?.results?.[0];
line(`  results[0]: status=${r0?.status} accepted=${r0?.accepted} driverId=${r0?.driverId} reason=${r0?.reason}`);
line(`  verification.checks = ${JSON.stringify(r0?.verification?.checks)}`);
line(`  routing 冻结存在=${Boolean(r0?.routing)} score=${r0?.routing?.score}`);
const steps = (s?.ledger ?? []).map((e) => e.step);
line(`  账本 steps = ${JSON.stringify(steps)}`);
line(`  summary 存在=${Boolean(s?.summary)} plan 字段存在=${'plan' in (s ?? {})}`);
const tid = r0?.taskId;

line('【抽屉】产物读取与错误码');
const art = await get(`/api/artifact?id=${encodeURIComponent(sid)}&taskId=${encodeURIComponent(tid)}`);
line(`  GET /api/artifact  → ${art.code} truncated=${art.body?.truncated} X-Truncated=${art.headers['x-truncated'] ?? '(无)'} 正文前40字=${JSON.stringify((art.body?.text ?? '').slice(0, 40))}`);
const nf = await get(`/api/artifact?id=${encodeURIComponent(sid)}&taskId=not-exist`);
line(`  不存在的 taskId    → ${nf.code} ${JSON.stringify(nf.body)}`);

line('【路由预览】');
const rt = await get(`/api/route?id=${encodeURIComponent(sid)}&taskId=${encodeURIComponent(tid)}`);
line(`  GET /api/route     → ${rt.code} picked=${rt.body?.picked?.driverId ?? rt.body?.picked?.driver?.id} rejected=${JSON.stringify(rt.body?.rejected)}`);

line('【审批队列】');
const ap = await get('/api/approvals');
line(`  GET /api/approvals → ${ap.code} pending=${ap.body?.pending?.length}`);

line('【文档 §1.6 声称维持现状的两块功能区】');
for (const p of ['/api/agent-tasks', '/api/teams', '/api/plans']) {
  const x = await get(p);
  line(`  GET ${p.padEnd(18)} → ${x.code} keys=${JSON.stringify(Object.keys(x.body ?? {}))}`);
}

line('【SSE 端点】');
const sse = await fetch(B + '/api/stream');
line(`  GET /api/stream    → ${sse.status} content-type=${sse.headers.get('content-type')}`);
await sse.body?.cancel();

line('【只监听回环】');
line(`  健康检查返回 host 相关字段: ${JSON.stringify(health.body).slice(0, 200)}`);
process.exit(0);