/** 实测文档 §1.3 抽屉的三个错误/边界分支：256KB 截断、415 二进制、404。仍只用 mock。 */
const B = 'http://127.0.0.1:7799';
const post = async (o) => {
  const r = await fetch(B + '/api/dispatch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });
  return { code: r.status, body: await r.json().catch(() => null) };
};
const waitResults = async (sid) => {
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 800));
    const s = await (await fetch(`${B}/api/session?id=${encodeURIComponent(sid)}`)).json();
    if (s?.results?.length) return s;
  }
  return null;
};

// 1) 超 256KB：MockDriver 会把 brief 原样渲染进产物，用超长 brief 造大文件
const big = await post({
  objective: '截断验证', sessionLabel: 'trunc-check', skipDiscussion: true,
  tasks: [{ title: '大产物', brief: 'x'.repeat(300000), requiredCapabilities: ['planning'], permissionNeeded: 'read', acceptance: { minBytes: 10 }, deadlineMs: 20000 }],
});
console.log('大产物派单:', big.code, JSON.stringify(big.body));
if (big.body?.sessionId) {
  const s = await waitResults(big.body.sessionId);
  const tid = s?.results?.[0]?.taskId;
  const r = await fetch(`${B}/api/artifact?id=${encodeURIComponent(big.body.sessionId)}&taskId=${encodeURIComponent(tid)}`);
  const t = await r.text();
  console.log(`  /api/artifact → ${r.status}  X-Truncated=${r.headers.get('x-truncated') ?? '(无)'}  返回字节=${Buffer.byteLength(t)}  阈值=${256 * 1024}`);
}

// 2) 415：产物扩展名 .png，内容其实是文本，服务端按扩展名判二进制
const bin = await post({
  objective: '二进制验证', sessionLabel: 'binary-check', skipDiscussion: true,
  tasks: [{ title: '图片产物', brief: '生成图片', outputPath: 'fake.png', requiredCapabilities: ['planning'], permissionNeeded: 'read', acceptance: { minBytes: 1 }, deadlineMs: 20000 }],
});
console.log('二进制派单:', bin.code, JSON.stringify(bin.body));
if (bin.body?.sessionId) {
  const s = await waitResults(bin.body.sessionId);
  const tid = s?.results?.[0]?.taskId;
  const r = await fetch(`${B}/api/artifact?id=${encodeURIComponent(bin.body.sessionId)}&taskId=${encodeURIComponent(tid)}`);
  console.log(`  /api/artifact(.png) → ${r.status} ${await r.text()}`);
}

// 3) 400：产物路径越界，验证文档 §2.3 的 field 回显
const esc = await post({
  objective: '越界验证', sessionLabel: 'escape-check', skipDiscussion: true,
  tasks: [{ title: '越界', brief: 'x', outputPath: '../escape.md', requiredCapabilities: ['planning'], permissionNeeded: 'read', acceptance: { minBytes: 1 } }],
});
console.log('越界派单:', esc.code, JSON.stringify(esc.body));
process.exit(0);