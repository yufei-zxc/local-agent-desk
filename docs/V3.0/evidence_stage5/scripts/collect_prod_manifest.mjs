import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const repo = path.resolve(process.argv[2] || process.cwd());
const outPath = path.resolve(process.argv[3] || 'prod_manifest.json');
const rel = (p) => path.relative(repo, p).replaceAll('\\', '/');
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out.sort();
}

const roots = [
  path.join(repo, 'config'),
  path.join(repo, 'sessions', '.formation'),
  path.join(repo, 'logs'),
];
const files = [];
for (const root of roots) {
  for (const p of walk(root)) {
    const st = fs.statSync(p);
    files.push({ path: rel(p), bytes: st.size, mtime: st.mtime.toISOString(), sha256: sha256(p) });
  }
}
const treeDigest = crypto.createHash('sha256')
  .update(files.map((f) => `${f.path}\t${f.bytes}\t${f.sha256}`).join('\n'))
  .digest('hex');
const doc = {
  collectedAt: new Date().toISOString(),
  repo,
  roots: roots.map(rel),
  fileCount: files.length,
  totalBytes: files.reduce((n, f) => n + f.bytes, 0),
  treeDigest,
  files,
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ out: rel(outPath), fileCount: doc.fileCount, totalBytes: doc.totalBytes, treeDigest }, null, 2));