import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const repo = path.resolve(process.argv[2] || process.cwd());
const outPath = path.resolve(process.argv[3] || path.join(repo, 'docs', 'V3.0', 'evidence_stage0', 'results', 'baseline_snapshot.json'));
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

function fileManifest(dir) {
  return walk(dir).map((p) => {
    const st = fs.statSync(p);
    return { path: rel(p), bytes: st.size, mtime: st.mtime.toISOString(), sha256: sha256(p) };
  });
}

function git(args) {
  try {
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    return `ERROR: ${String(e.stderr || e.message).trim()}`;
  }
}

function loadJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function statusCounts(items, key = 'status') {
  const counts = {};
  for (const item of items || []) {
    const s = item?.[key] ?? 'UNKNOWN';
    counts[s] = (counts[s] || 0) + 1;
  }
  return counts;
}

const releaseFile = path.join(repo, 'docs', 'V2.3', 'release-sha256.txt');
const release = { ok: 0, diff: 0, missing: 0, details: [] };
if (fs.existsSync(releaseFile)) {
  for (const raw of fs.readFileSync(releaseFile, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (!m) continue;
    const expected = m[1].toLowerCase();
    const target = path.join(repo, m[2].trim().replaceAll('/', path.sep));
    if (!fs.existsSync(target)) {
      release.missing++;
      release.details.push({ path: m[2].trim(), status: 'MISSING' });
    } else {
      const actual = sha256(target);
      if (actual === expected) release.ok++;
      else {
        release.diff++;
        release.details.push({ path: m[2].trim(), status: 'DIFF', expected, actual });
      }
    }
  }
}

const formationDir = path.join(repo, 'sessions', '.formation');
const tasksPath = path.join(formationDir, 'tasks.json');
const tasksDoc = fs.existsSync(tasksPath) ? loadJson(tasksPath) : null;
const tasks = tasksDoc?.tasks || [];
const taskStatus = statusCounts(tasks);
const activeTaskStatuses = ['queued', 'running', 'waiting_approval'];

const dynFiles = {
  requests: path.join(formationDir, 'dynamic', 'requests.json'),
  invitations: path.join(formationDir, 'dynamic', 'invitations.json'),
  formations: path.join(formationDir, 'dynamic', 'formations.json'),
  subtasks: path.join(formationDir, 'dynamic', 'subtasks.json'),
};
const dynamic = {};
const terminalByType = {
  requests: /^(COMPLETED|EXPIRED|CANCELLED)$/,
  invitations: /^(ACCEPTED|REJECTED|EXPIRED|CANCELLED)$/,
  formations: /^(COMPLETED|EXPIRED|CANCELLED)$/,
  subtasks: /^(VERIFIED|REWORKED|FAILED|CANCELLED)$/,
};
for (const [key, p] of Object.entries(dynFiles)) {
  if (!fs.existsSync(p)) { dynamic[key] = { missing: true }; continue; }
  const doc = loadJson(p);
  const items = doc[key] || [];
  const terminal = terminalByType[key];
  dynamic[key] = {
    count: items.length,
    statuses: statusCounts(items),
    updatedAt: doc.updatedAt || null,
    active: items.filter((x) => !terminal.test(String(x.status || ''))).map((x) => x.id || x.requestId || x.formationId || x.subtaskId || null),
  };
}

let health = null;
try {
  const res = await fetch('http://127.0.0.1:7788/api/health', { signal: AbortSignal.timeout(3000) });
  health = { httpStatus: res.status, body: await res.json() };
} catch (e) {
  health = { error: String(e.message || e) };
}

const backupDir = path.join(repo, 'backups', 'V2.3', 'baseline-20261217-2145');
const backup = {
  exists: fs.existsSync(backupDir),
  entries: fs.existsSync(backupDir) ? walk(backupDir).map(rel) : [],
};

const snapshot = {
  collectedAt: new Date().toISOString(),
  repo,
  git: {
    branch: git(['branch', '--show-current']),
    head: git(['rev-parse', 'HEAD']),
    statusPorcelain: git(['-c', 'core.quotepath=false', 'status', '--porcelain=v1']).split(/\r?\n/).filter(Boolean),
    stash: git(['stash', 'list']).split(/\r?\n/).filter(Boolean),
    recentCommits: git(['log', '-5', '--oneline']).split(/\r?\n/).filter(Boolean),
  },
  releaseSha256: release,
  panelHealth: health,
  backup,
  production: {
    config: fileManifest(path.join(repo, 'config')),
    formationFiles: fileManifest(formationDir),
    logs: fileManifest(path.join(repo, 'logs')),
  },
  taskState: {
    total: tasks.length,
    queueLength: Array.isArray(tasksDoc?.queue) ? tasksDoc.queue.length : null,
    statuses: taskStatus,
    activeStatusesFound: activeTaskStatuses.filter((s) => taskStatus[s]),
  },
  dynamicState: dynamic,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  out: rel(outPath),
  git: snapshot.git,
  release: { ok: release.ok, diff: release.diff, missing: release.missing },
  panelHealth: health,
  tasks: snapshot.taskState,
  dynamic: Object.fromEntries(Object.entries(dynamic).map(([k, v]) => [k, { count: v.count, statuses: v.statuses, active: v.active }])),
  productionFiles: {
    config: snapshot.production.config.length,
    formation: snapshot.production.formationFiles.length,
    logs: snapshot.production.logs.length,
  },
}, null, 2));