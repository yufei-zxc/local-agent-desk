import fs from 'node:fs';
import path from 'node:path';

const beforePath = path.resolve(process.argv[2]);
const afterPath = path.resolve(process.argv[3]);
const outPath = path.resolve(process.argv[4]);
const a = JSON.parse(fs.readFileSync(beforePath, 'utf8'));
const b = JSON.parse(fs.readFileSync(afterPath, 'utf8'));
const am = new Map(a.files.map((f) => [f.path, f]));
const bm = new Map(b.files.map((f) => [f.path, f]));
const changed = [];
const added = [];
const removed = [];
for (const [p, f] of am) {
  const g = bm.get(p);
  if (!g) { removed.push(p); continue; }
  if (f.sha256 !== g.sha256 || f.bytes !== g.bytes) changed.push({ path: p, before: f.sha256, after: g.sha256 });
}
for (const p of bm.keys()) if (!am.has(p)) added.push(p);
const doc = {
  comparedAt: new Date().toISOString(),
  before: { fileCount: a.fileCount, totalBytes: a.totalBytes, treeDigest: a.treeDigest },
  after: { fileCount: b.fileCount, totalBytes: b.totalBytes, treeDigest: b.treeDigest },
  unchanged: changed.length === 0 && added.length === 0 && removed.length === 0,
  changed,
  added,
  removed,
};
fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(doc, null, 2));
process.exit(doc.unchanged ? 0 : 1);