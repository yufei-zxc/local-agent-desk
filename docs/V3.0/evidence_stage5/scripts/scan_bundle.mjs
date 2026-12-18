import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const repo = path.resolve(process.argv[2] || process.cwd());
const bundlePath = path.join(repo, 'agent-collab.single.mjs');
const bundle = fs.readFileSync(bundlePath, 'utf8');
const config = JSON.parse(fs.readFileSync(path.join(repo, 'config', 'collab.json'), 'utf8'));

const labels = [];
function walk(obj, prefix = '') {
  if (Array.isArray(obj)) { obj.forEach((v, i) => walk(v, `${prefix}[${i}]`)); return; }
  if (obj && typeof obj === 'object') { for (const [k, v] of Object.entries(obj)) walk(v, prefix ? `${prefix}.${k}` : k); return; }
  if (typeof obj === 'string' && obj.length >= 6 && /(chat_?id|webhook|token|secret|password|api_?key|cookie)/i.test(prefix)) {
    labels.push({ field: prefix, valueLength: obj.length, presentInBundle: bundle.includes(obj) });
  }
}
walk(config);
const envChecks = [];
for (const key of ['WECOM_WEBHOOK_URL', 'CODEBUDDY_TOKEN', 'FEISHU_APP_SECRET']) {
  const v = process.env[key];
  envChecks.push({ env: key, set: Boolean(v), presentInBundle: Boolean(v && v.length >= 8 && bundle.includes(v)) });
}
const markers = [
  ['formation-center 自由搭配拖拽上阵', 'slotDrop'],
  ['formation-center 智能推荐（推荐面板函数）', 'acceptEmptyRecommendations'],
  ['formation-center 智能开关', 'ed-smart'],
  ['dynamic-subtask ResultEnvelope 哈希校验', 'RESULT_HASH_MISMATCH'],
  ['dynamic-collab 返工审计动作', 'subtask.rework_dispatched'],
  ['dynamic-collab 按父任务查询', 'parentTaskId'],
  ['MCP request_help 工具', 'request_help'],
];
const assetsInBundle = Object.fromEntries(markers.map(([label, needle]) => [label, bundle.includes(needle)]));
const localPathHits = (bundle.match(/C:\\\\+Users\\\\+Lenovo/gi) || []).length;
const personalFieldHits = labels.filter((l) => l.presentInBundle);
const doc = {
  scannedAt: new Date().toISOString(),
  bundlePath,
  bytes: fs.statSync(bundlePath).size,
  sha256: crypto.createHash('sha256').update(fs.readFileSync(bundlePath)).digest('hex'),
  assetsInBundle,
  allExpectedAssetMarkersPresent: Object.values(assetsInBundle).every(Boolean),
  configPersonalFieldChecks: labels,
  personalFieldHits,
  envChecks,
  localPathHits,
  sensitiveValueFindings: [...personalFieldHits.map((f) => f.field), ...envChecks.filter((e) => e.presentInBundle).map((e) => `env:${e.env}`)],
  note: '本脚本只输出字段名与命中计数，不输出任何敏感字段值；config/collab.json 会按现有 build-single.mjs 逻辑内嵌进单文件。',
};
fs.writeFileSync(path.join(repo, 'docs', 'V3.0', 'evidence_stage5', 'bundle-audit.json'), JSON.stringify(doc, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(doc, null, 2));