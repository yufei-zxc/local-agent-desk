import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TextDecoder } from "node:util";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_REPORTED = 100;
const BLOCKED_DIRS = new Set([".git", ".ssh", ".gnupg", "vault", "secrets"]);
const BLOCKED_FILES = new Set([
  "collab.json", "opencode.json", "opencode.jsonc", "service.json", "auth.json", "byok-secrets.json",
]);
const BLOCKED_SUFFIX = /\.(?:pem|key|p12|pfx|jks|crt|der|kdbx|db(?:-wal|-shm)?|map\.json)$/i;
const BLOCKED_NAME = /^(?:id_rsa|id_ed25519)|\.bak-|\.sqlite/i;
const AMBIGUOUS_NAME = /secret|credential|password|passwd|private[_-]?key/i;
const SOURCE_SUFFIX = /\.(?:[cm]?[jt]sx?|vue|svelte|py|rb|go|rs|java|kt|cs|c|cpp|h|hpp|php|sh|ps1)$/i;
const CANDIDATE_RULES = new Set(["long-base64-secret", "bearer-token", "blocked-secret-file"]);
const EXAMPLE_DOMAINS = new Set(["example.com", "example.org", "example.net", "test.local"]);

const TEXT_RULES = [
  ["pem-private-key", /-----BEGIN ((?:[A-Z0-9]+ )*)PRIVATE KEY-----[\s\S]*?(?:-----END \1PRIVATE KEY-----|$)/g],
  ["url-credentials", /\b(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/([^\s/:?#@<>"'\\]*:[^\s/?#<>"'\\]*)@(?=[^\s/?#<>"'\\,;\])}])/dgi, 1],
  ["sk-key", /(?<![\w-])sk-(?:(?:proj|ant|or)-)?[A-Za-z0-9_-]{8,}/g],
  ["github-token", /(?<![\w-])(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}/g],
  ["google-api-key", /(?<![\w-])AIza[A-Za-z0-9_-]{20,}/g],
  ["aws-access-key", /(?<![\w-])(?:AKIA|ASIA)[A-Z0-9]{16}(?!\w)/g],
  ["slack-token", /(?<![\w-])xox[baprs]-[A-Za-z0-9-]{8,}/g],
  ["huggingface-token", /(?<![\w-])hf_[A-Za-z0-9]{12,}/g],
  ["npm-token", /(?<![\w-])npm_[A-Za-z0-9]{12,}/g],
  ["jwt", /(?<![\w-])eyJ[\w-]*\.eyJ[\w-]*\.[\w-]*/g],
  // An explicit authentication field is hard even when its value is short.
  ["bearer-token", /(\bauth(?:orization)["'`]?\s*[:=]\s*(?:["'`]\s*)?)?\bBearer[ \t]+([A-Za-z0-9._~+/=-]+)/dgi, 2],
  ["email", /(?<![\p{L}\p{N}.!#$%&'*+/=?^_{}|~-])[\p{L}\p{N}.!#$%&'*+/=?^_{}|~-]+@((?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}\p{N}-]+)(?![\p{L}\p{N}-])/giu],
  ["cn-mobile", /(?<!\d)(?:(?:\+?86)[ \t-]?)?1[3-9]\d{9}(?!\d)/g],
  ["long-hex-secret", /(?<![0-9a-f])[0-9a-f]{32,}(?![0-9a-f])/gi],
  ["long-base64-secret", /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{38,}={0,2}/g],
];

const KV_KEY = /(?<![\w$-])(["']?)(?:[\w-]*[_-])?(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|private[_-]?key|database[_-]?url|auth[_-]?token|refresh[_-]?token|secret[_-]?key)\1[ \t]*(?::[ \t]*(?:string|any|unknown)(?:[ \t]*\|[ \t]*(?:undefined|null))*[ \t]*=|[:=])[ \t]*(?:\r?\n[ \t]*)?/gid;
const PLACEHOLDER = /^(?:<[\p{L}\p{N}_.:-]+(?:[ \t]+[\p{L}\p{N}_.:-]+)*>|__REDACTED_[\w-]+__|\{env:[\w.-]+\}|process\.env\.[\w$]+)$/iu;
const PLACEHOLDER_PREFIX = /^(?:<[^<>\r\n]+>|__REDACTED_[\w-]+__|\{env:[\w.-]+\}|process\.env\.[\w$]+)(?=[ \t]*(?:[,;})\]#]|\/\/|$))/i;
const QUOTE = /"""|'''|["'`]/y;
const YAML_BLOCK = /[|>][1-9+-]{0,2}[ \t]*(?:#[^\r\n]*)?(?:\r?\n|$)/y;
const YAML_LINE = /([ \t]*)[^\r\n]*(?:\r?\n|$)/y;
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const SAFE_OUTPUT = /[\p{C}\u2028\u2029]/gu;

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hostRules() {
  const info = os.userInfo();
  const homes = [os.homedir(), info.homedir].filter(Boolean);
  const username = info.username;
  if (!username || !homes.length) throw new Error("Host identity unavailable");

  const separator = String.raw`[\\/]+(?![\\/])`;
  const userVariants = [...new Set([username, encodeURIComponent(username)])].map(escapeRegex).join("|");
  const drives = new Set([`[A-Z]:${separator}(?:Users|Documents and Settings)${separator}(?:${userVariants})`]);
  const rooted = new Set([`(?:home|Users)${separator}(?:${userVariants})`]);
  for (const home of homes) {
    const parts = home.split(/[\\/]+/).filter(Boolean);
    if (!parts.length) continue;
    const drive = /^[A-Z]:$/i.test(parts[0]);
    const forms = drive ? drives : rooted;
    const encoded = parts.map((part, i) => i === 0 && drive ? part : encodeURIComponent(part));
    for (const segments of [parts, encoded]) forms.add(segments.map(escapeRegex).join(separator));
  }
  const drivePaths = [...drives].join("|");
  const rootedPaths = [...rooted].join("|");
  const uri = `file:${separator}(?:localhost${separator})?`;
  const homePath = `${uri}(?:${drivePaths}|${rootedPaths})|${separator}(?:${rootedPaths})|${drivePaths}`;
  return [
    ["local-abs-path", new RegExp(`(?<![\\\\/])(?:${homePath})(?![\\p{L}\\p{N}_@%+-])`, "giu")],
    ["host-username", new RegExp(`(?<![\\p{L}\\p{N}_])(?:${userVariants})(?![\\p{L}\\p{N}_])`, "giu")],
  ];
}

let cachedHostRules;
const PATH_KINDS = new Set(["local-abs-path", "host-username"]);
const markerKind = rule => rule.toUpperCase().replaceAll("-", "_");
const MARKER_KINDS = [...TEXT_RULES.map(([rule]) => rule), ...PATH_KINDS, "sensitive-kv", "custom-word"]
  .map(markerKind).join("|");
const REDACTION_MARKER = new RegExp(`<REDACTED_(?:${MARKER_KINDS})_\\d{3,}>`, "g");

function hasHighEntropy(value) {
  const token = value.replace(/=+$/, "");
  const counts = new Map();
  for (const char of token) counts.set(char, (counts.get(char) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const fraction = count / token.length;
    entropy -= fraction * Math.log2(fraction);
  }
  return entropy >= 3.8;
}

function kvValue(text, key) {
  const start = key.index + key[0].length;
  QUOTE.lastIndex = start;
  const quote = QUOTE.exec(text)?.[0];
  if (quote) {
    const valueStart = start + quote.length;
    let end = valueStart;
    while (end < text.length) {
      if (quote === "'" && text.startsWith("''", end)) end += 2;
      else if (text.startsWith(quote, end)) break;
      else end += text[end] === "\\" && end + 1 < text.length ? 2 : 1;
    }
    return [valueStart, end];
  }

  YAML_BLOCK.lastIndex = start;
  const block = YAML_BLOCK.exec(text);
  if (block) {
    const lineStart = text.lastIndexOf("\n", key.index - 1) + 1;
    const keyIndent = /^[ \t]*/.exec(text.slice(lineStart, key.index))[0].length;
    let end = YAML_BLOCK.lastIndex;
    while (end < text.length) {
      YAML_LINE.lastIndex = end;
      const line = YAML_LINE.exec(text);
      if (line[0].trim() && line[1].length <= keyIndent) break;
      end = YAML_LINE.lastIndex;
    }
    return [start, start + text.slice(start, end).trimEnd().length];
  }

  const line = /^[^\r\n]*/.exec(text.slice(start))[0];
  const placeholder = PLACEHOLDER_PREFIX.exec(line);
  if (placeholder && PLACEHOLDER.test(placeholder[0])) return null;
  return [start, start + line.trimEnd().length];
}

function collectHits(text, words) {
  const hits = [];
  cachedHostRules ??= hostRules();
  for (const [rule, re, group = 0] of [...TEXT_RULES, ...cachedHostRules]) {
    for (const match of text.matchAll(re)) {
      if (rule === "email" && EXAMPLE_DOMAINS.has(match[1].toLowerCase())) continue;
      if (rule === "long-base64-secret" && (match[0].length < 40 || !hasHighEntropy(match[0]))) continue;
      const [start, end] = group ? match.indices[group] : [match.index, match.index + match[0].length];
      const candidate = CANDIDATE_RULES.has(rule) && !(rule === "bearer-token" && match[1]);
      hits.push({ rule, start, end, candidate });
    }
  }

  let valueEnd = 0;
  for (const key of text.matchAll(KV_KEY)) {
    if (key.index < valueEnd) continue;
    const span = kvValue(text, key);
    if (!span) continue;
    const [start, end] = span;
    valueEnd = end;
    if (end > start && !PLACEHOLDER.test(text.slice(start, end).trim())) {
      hits.push({ rule: "sensitive-kv", start, end });
    }
  }

  if (words.length) {
    const markers = [...text.matchAll(REDACTION_MARKER)];
    for (const re of words) {
      let markerIndex = 0;
      for (const match of text.matchAll(re)) {
        const start = match.index;
        const end = start + match[0].length;
        while (markerIndex < markers.length && markers[markerIndex].index + markers[markerIndex][0].length <= start) {
          markerIndex += 1;
        }
        const marker = markers[markerIndex];
        if (marker && start >= marker.index && end <= marker.index + marker[0].length) continue;
        hits.push({ rule: "custom-word", start, end });
      }
    }
  }
  return hits;
}

function redact(text, hits, replacement) {
  const ordered = hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const parts = [];
  let cursor = 0;
  let count = 0;
  for (let i = 0; i < ordered.length; i += 1) {
    const { rule, start } = ordered[i];
    let { end } = ordered[i];
    while (ordered[i + 1]?.start < end) end = Math.max(end, ordered[++i].end);
    parts.push(text.slice(cursor, start), replacement(rule, ++count));
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return { text: parts.join(""), replacements: count };
}

function displayLocation(location, words, hideLeaf = false) {
  const leaf = location.slice(location.lastIndexOf("/") + 1).toLowerCase();
  const known = BLOCKED_DIRS.has(leaf) || BLOCKED_FILES.has(leaf) || leaf === ".env";
  const safePath = hideLeaf && !known ? location.replace(/[^/]+$/, "<blocked-name>") : location;
  return redact(safePath, collectHits(safePath, words), () => "***").text.replace(SAFE_OUTPUT, "?");
}

function textFindings(hits, location) {
  return hits.map(({ rule, start, end, candidate }) => ({
    location, rule, preview: `*** (len=${end - start})`, ...(candidate ? { candidate } : {}),
  }));
}

export function scanText(text, label = "<input>") {
  return textFindings(collectHits(text, []), displayLocation(label, []));
}

export function anonymizePaths(text) {
  const hits = collectHits(text, []).filter(({ rule }) => PATH_KINDS.has(rule));
  return redact(text, hits, () => "<user>");
}

function lowerName(name) {
  const lower = name.toLowerCase();
  return process.platform === "win32" ? lower.replace(/[. ]+$/, "") : lower;
}

function blockedFile(...names) {
  // A hard match on either the requested or canonical name always wins.
  let candidate;
  for (const name of names) {
    const lower = lowerName(name);
    if (lower.startsWith(".env")) return { rule: "blocked-env-file" };
    if (BLOCKED_FILES.has(lower)) return { rule: "blocked-secret-file" };
    if (BLOCKED_SUFFIX.test(lower)) return { rule: "blocked-key-ext" };
    if (BLOCKED_NAME.test(lower)) return { rule: "blocked-secret-file" };
    if (AMBIGUOUS_NAME.test(lower)) {
      if (!SOURCE_SUFFIX.test(lower)) return { rule: "blocked-secret-file" };
      candidate = { rule: "blocked-secret-file", candidate: true };
    }
  }
  return candidate;
}

function comparable(file) {
  return process.platform === "win32" ? file.toLowerCase() : file;
}

function inside(parent, child) {
  const relative = path.relative(comparable(parent), comparable(child));
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function pathComponents(full) {
  return full.slice(path.parse(full).root.length).split(path.sep);
}

function blockedAncestor(full, isDirectory = false) {
  const components = pathComponents(full);
  if (!isDirectory) components.pop();
  return components.some(name => BLOCKED_DIRS.has(lowerName(name)));
}

function checkedPath(full, { allowMissing = false, checkNames = true } = {}) {
  const volume = path.parse(full).root;
  const anchor = inside(process.cwd(), full) ? process.cwd() : volume;
  const segments = path.relative(anchor, full).split(path.sep).filter(Boolean);
  if (checkNames && blockedAncestor(full)) return { rule: "blocked-directory" };
  // Reject Windows aliases/streams before opening a path or using it as an output.
  if (process.platform === "win32" && (/^\\\\[?.]\\/.test(volume) ||
    pathComponents(full).some(name => /:|[. ]$/.test(name)))) return { rule: "read-error" };

  let current = anchor;
  let stat;
  try {
    for (const segment of segments.length ? segments : [""]) {
      current = path.join(current, segment);
      stat = fs.lstatSync(current, { throwIfNoEntry: false, bigint: true });
      if (!stat) {
        if (!allowMissing) return { rule: "read-error" };
        const parent = path.dirname(current);
        const canonical = path.join(fs.realpathSync.native(parent), path.relative(parent, full));
        return checkNames && blockedAncestor(canonical) ? { rule: "blocked-directory" } : { canonical };
      }
      if (stat.isSymbolicLink()) return { rule: "blocked-symlink" };
      if (comparable(current) !== comparable(full) && !stat.isDirectory()) return { rule: "read-error" };
    }
    const canonical = fs.realpathSync.native(full);
    if (checkNames && (blockedAncestor(full, stat.isDirectory()) || blockedAncestor(canonical, stat.isDirectory()))) {
      return { rule: "blocked-directory" };
    }
    if (checkNames && stat.isFile()) {
      const blocked = blockedFile(path.basename(full), path.basename(canonical));
      if (blocked) return blocked.candidate ? { ...blocked, stat } : blocked;
    }
    if (!stat.isFile() && !stat.isDirectory()) return { rule: "read-error" };
    return { stat, canonical };
  } catch {
    return { rule: "read-error" };
  }
}

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.ino !== 0n;
}

function boundedRead(fd) {
  const chunks = [];
  let total = 0;
  while (total <= MAX_FILE_BYTES) {
    const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, MAX_FILE_BYTES + 1 - total));
    const read = fs.readSync(fd, buffer, 0, buffer.length, null);
    if (read === 0) return { buffer: Buffer.concat(chunks, total) };
    chunks.push(buffer.subarray(0, read));
    total += read;
  }
  return { rule: "file-too-large", size: total };
}

function decodeText(buffer) {
  if (buffer.includes(0)) return { rule: "binary-file" };
  try {
    const text = TEXT_DECODER.decode(buffer);
    return /[\x01-\x08\x0e-\x1f\x7f]/.test(text) ? { rule: "binary-file" } : { text };
  } catch {
    return { rule: "binary-file" };
  }
}

function readText(file, expected, hash = false) {
  try {
    const before = fs.lstatSync(file, { bigint: true });
    if (before.isSymbolicLink()) return { rule: "blocked-symlink" };
    if (!before.isFile() || !sameFile(before, expected)) return { rule: "read-error" };
    if (before.size > MAX_FILE_BYTES) return { rule: "file-too-large", size: before.size };
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
    const fd = fs.openSync(file, flags);
    try {
      const opened = fs.fstatSync(fd, { bigint: true });
      if (!opened.isFile() || !sameFile(opened, before)) return { rule: "read-error" };
      if (opened.size > MAX_FILE_BYTES) return { rule: "file-too-large", size: opened.size };
      const read = boundedRead(fd);
      const after = fs.fstatSync(fd, { bigint: true });
      if (after.size !== opened.size || after.mtimeNs !== opened.mtimeNs || after.ctimeNs !== opened.ctimeNs) {
        return { rule: "read-error" };
      }
      if (read.rule) return read;
      const result = decodeText(read.buffer);
      if (hash && !result.rule) result.sha256 = createHash("sha256").update(read.buffer).digest("hex");
      return result;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { rule: "read-error" };
  }
}

function* walk(full) {
  const pending = [{ full, relative: "" }];
  while (pending.length) {
    const entry = pending.pop();
    const result = entry.dirent?.isSymbolicLink() ? { rule: "blocked-symlink" } : checkedPath(entry.full);
    yield { ...entry, ...result };
    if (!result.stat?.isDirectory()) continue;
    try {
      const before = fs.lstatSync(entry.full, { bigint: true });
      if (before.isSymbolicLink()) {
        yield { ...entry, rule: "blocked-symlink" };
        continue;
      }
      if (!before.isDirectory() || !sameFile(before, result.stat)) {
        yield { ...entry, rule: "read-error" };
        continue;
      }
      const children = fs.readdirSync(entry.full, { withFileTypes: true });
      const after = fs.lstatSync(entry.full, { bigint: true });
      if (!sameFile(after, before) || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs) {
        yield { ...entry, rule: "read-error" };
        continue;
      }
      for (const dirent of children.reverse()) {
        pending.push({
          full: path.join(entry.full, dirent.name),
          relative: entry.relative ? `${entry.relative}/${dirent.name}` : dirent.name,
          dirent,
        });
      }
    } catch {
      yield { ...entry, rule: "read-error" };
    }
  }
}

function fileFinding(rule, location, size, candidate = false) {
  const preview = size === undefined ? "***" : `*** (len=${size} bytes)`;
  return { rule, location, preview, ...(candidate ? { candidate } : {}) };
}

function scanEntry(entry, relative, words, approvals) {
  const findings = [];
  const location = displayLocation(relative, words, entry.rule?.startsWith("blocked"));
  if (entry.rule) {
    findings.push(fileFinding(entry.rule, location, undefined, entry.candidate));
    if (!entry.candidate || !approvals?.has(entry.rule)) return findings;
  }

  // Hash the same bounded, identity-checked bytes that supply the text scan.
  const read = entry.stat.isFile() ? readText(entry.full, entry.stat, Boolean(approvals)) : null;
  if (read?.rule) findings.push(fileFinding(read.rule, location, read.size));
  if (entry.rule && approvals.get(entry.rule) !== read.sha256) return findings;

  const name = entry.relative || path.basename(entry.full);
  const leafStart = name.lastIndexOf("/") + 1;
  const nameHits = collectHits(name, words).filter(({ end }) => end > leafStart);
  for (const finding of textFindings(nameHits, location)) findings.push(finding);
  if (read && !read.rule) {
    for (const finding of textFindings(collectHits(read.text, words), location)) findings.push(finding);
  }
  if (!read?.sha256 || findings.some(finding => !finding.candidate)) return findings;
  return findings.filter(finding => approvals.get(finding.rule) !== read.sha256);
}

export function scanTarget(targetPath, words = [], reviewFile) {
  const target = path.resolve(targetPath);
  const reviews = loadReviews(reviewFile, target);
  const findings = [];
  for (const entry of walk(target)) {
    const relative = entry.relative || (entry.stat?.isDirectory() ? "." : path.basename(target)) || ".";
    for (const finding of scanEntry(entry, relative, words, reviews.get(relative))) findings.push(finding);
  }
  return findings;
}

class UsageError extends Error {}

function loadReviews(file, target) {
  const reviews = new Map();
  if (file === undefined) return reviews;
  const full = path.resolve(file);
  const source = checkedPath(target, { checkNames: false });
  const checked = checkedPath(full, { checkNames: false });
  if (inside(target, full) || !checked.stat?.isFile() || checked.stat.nlink !== 1n ||
    (source.canonical && inside(source.canonical, checked.canonical))) {
    throw new UsageError("--review 必须是扫描目标之外的独立文件");
  }
  const read = readText(full, checked.stat);
  if (read.rule) throw new UsageError("--review 无法安全读取");
  let parsed;
  try {
    parsed = JSON.parse(read.text.replace(/^\uFEFF/, ""));
  } catch {
    throw new UsageError("--review 需要有效的 JSON");
  }
  const records = Array.isArray(parsed) ? parsed : parsed?.reviews;
  if (!Array.isArray(records)) throw new UsageError("--review 需要复核记录数组");
  for (const record of records) {
    const { path: relative, rule, sha256 } = record ?? {};
    if (typeof relative !== "string" || relative.includes("..") || /[\\:\0]/.test(relative) ||
      relative.split("/").some(part => !part || part === ".") || typeof rule !== "string" ||
      typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)) {
      throw new UsageError("--review 需要精确相对路径、规则和 SHA-256 摘要");
    }
    if (!CANDIDATE_RULES.has(rule)) continue;
    if (!reviews.has(relative)) reviews.set(relative, new Map());
    reviews.get(relative).set(rule, sha256);
  }
  return reviews;
}

function loadWords(file) {
  if (file === undefined) return [];
  const full = path.resolve(file);
  const checked = checkedPath(full, { checkNames: false });
  if (!checked.stat?.isFile()) return { rule: checked.rule ?? "read-error" };
  const read = readText(full, checked.stat);
  if (read.rule) return read;
  let parsed;
  try {
    parsed = JSON.parse(read.text.replace(/^\uFEFF/, ""));
  } catch {
    throw new UsageError("--words 需要有效的 JSON");
  }
  const words = Array.isArray(parsed) ? parsed : parsed?.words;
  if (!Array.isArray(words) || !words.every(word => typeof word === "string" && word.trim())) {
    throw new UsageError("--words 需要非空字符串数组或包含 words 数组的对象");
  }
  return [...new Set(words)].map(word => new RegExp(escapeRegex(word), "giu"));
}

function reportFindings(findings, heading = "PREFLIGHT_BLOCKED") {
  console.error(`${heading}: ${findings.length} finding(s)`);
  for (const { rule, location, preview, candidate } of findings.slice(0, MAX_REPORTED)) {
    console.error(`- [${rule}]${candidate ? "[candidate]" : ""} ${location} :: ${preview}`);
  }
  if (findings.length > MAX_REPORTED) console.error(`- ${findings.length - MAX_REPORTED} more`);
}

function report(findings, prefix = "PREFLIGHT") {
  if (findings.length) {
    reportFindings(findings, `${prefix}_BLOCKED`);
    return 2;
  }
  console.log(`${prefix}_OK: 0 findings`);
  return 0;
}

function preparedParent(out) {
  const folder = path.dirname(out);
  let parent = checkedPath(folder, { allowMissing: true });
  if (!parent.rule && !parent.stat && !blockedAncestor(parent.canonical, true)) {
    fs.mkdirSync(parent.canonical, { recursive: true, mode: 0o700 });
    parent = checkedPath(folder);
  }
  if (!parent.stat?.isDirectory()) throw new Error("Output parent unavailable");
  return parent.canonical;
}

function anonymize(src, out, words) {
  src = path.resolve(src);
  out = path.resolve(out);
  if (comparable(src) === comparable(out)) throw new UsageError("源文件和输出文件必须不同");
  const source = checkedPath(src);
  if (source.rule) return report([fileFinding(source.rule, "<source>", undefined, source.candidate)]);
  const input = source.stat.isFile() ? readText(src, source.stat) : { rule: "read-error" };
  if (input.rule) return report([fileFinding(input.rule, "<source>", input.size)]);

  const destination = checkedPath(out, { allowMissing: true });
  if (destination.stat?.isDirectory()) throw new UsageError("输出必须为文件");
  if (destination.stat && (sameFile(source.stat, destination.stat) ||
    comparable(source.canonical) === comparable(destination.canonical))) {
    throw new UsageError("源文件和输出文件必须不同");
  }
  const blocked = destination.rule ? destination : blockedFile(path.basename(out));
  if (blocked) return report([fileFinding(blocked.rule, "<output>", undefined, blocked.candidate)]);

  const { text, replacements } = anonymizePaths(input.text);
  const residual = textFindings(collectHits(text, words), "<output>");
  const nameFindings = textFindings(collectHits(path.basename(out), words), "<output>");
  if (residual.length || nameFindings.length) return report([...residual, ...nameFindings]);
  if (Buffer.byteLength(text) > MAX_FILE_BYTES) return report([fileFinding("file-too-large", "<output>")]);

  let temporary;
  try {
    const parent = preparedParent(out);
    temporary = fs.mkdtempSync(path.join(parent, ".preflight-"));
    const file = path.join(temporary, "output");
    fs.writeFileSync(file, text, { flag: "wx", mode: 0o600 });
    fs.renameSync(file, path.join(parent, path.basename(out)));
  } catch {
    return report([fileFinding("read-error", "<output>")]);
  } finally {
    if (temporary) {
      const file = path.join(temporary, "output");
      if (fs.lstatSync(file, { throwIfNoEntry: false })) fs.unlinkSync(file);
      fs.rmdirSync(temporary);
    }
  }
  console.log(`ANONYMIZED: ${replacements} path replacement(s)`);
  return report(scanTarget(out, words));
}

function sanitize(src, out, words) {
  src = path.resolve(src);
  out = path.resolve(out);
  if (inside(src, out)) throw new UsageError("输出目录必须位于源目录之外");
  const source = checkedPath(src);
  if (!source.stat?.isDirectory()) return report([fileFinding(source.rule ?? "read-error", "<source>")]);
  const destination = checkedPath(out, { allowMissing: true });
  if (destination.rule) return report([fileFinding(destination.rule, "<output>")]);
  if (destination.stat) throw new UsageError("输出目录必须尚不存在");
  if (inside(source.canonical, destination.canonical)) throw new UsageError("输出目录必须位于源目录之外");
  if (blockedAncestor(destination.canonical, true)) return report([fileFinding("blocked-directory", "<output>")]);
  const nameFindings = textFindings(collectHits(path.basename(out), words), "<output>");
  if (nameFindings.length) return report(nameFindings);
  try {
    const parent = preparedParent(out);
    if (inside(source.canonical, parent)) throw new UsageError("输出目录必须位于源目录之外");
    out = path.join(parent, path.basename(out));
    fs.mkdirSync(out, { mode: 0o700 });
  } catch (error) {
    if (error instanceof UsageError) throw error;
    return report([fileFinding("read-error", "<output>")]);
  }

  const destinations = new Map([["", out]]);
  const findings = [];
  const skipped = [];
  let filenameIndex = 0;
  let written = 0;
  for (const entry of walk(src)) {
    const relative = entry.relative || ".";
    const hide = entry.rule?.startsWith("blocked");
    const location = displayLocation(relative, words, hide);
    const read = entry.rule ? entry : entry.stat.isFile() ? readText(entry.full, entry.stat) : null;
    if (read?.rule) {
      const destinationList = read.rule.startsWith("blocked-") || read.rule === "binary-file" ? skipped : findings;
      destinationList.push(fileFinding(read.rule, location, read.size, read.candidate));
      continue;
    }
    if (!entry.relative) continue;

    const parentRelative = entry.relative.slice(0, Math.max(0, entry.relative.lastIndexOf("/")));
    const outputParent = destinations.get(parentRelative);
    if (!outputParent) continue;
    const leaf = path.basename(entry.full);
    const outputName = candidate => path.relative(out, path.join(outputParent, candidate)).split(path.sep).join("/");
    // Windows does not allow angle brackets in filenames.
    const safeLeaf = collectHits(outputName(leaf), words).length
      ? `REDACTED_PATH_NAME_${String(++filenameIndex).padStart(3, "0")}` : leaf;
    const pathHits = collectHits(outputName(safeLeaf), words);
    if (pathHits.length) {
      for (const finding of textFindings(pathHits, location)) findings.push(finding);
      continue;
    }
    const safePath = path.join(outputParent, safeLeaf);
    try {
      if (entry.stat.isDirectory()) {
        fs.mkdirSync(safePath, { mode: 0o700 });
        destinations.set(entry.relative, safePath);
        continue;
      }
      const result = redact(read.text, collectHits(read.text, words), (rule, index) => (
        `<REDACTED_${markerKind(rule)}_${String(index).padStart(3, "0")}>`
      ));
      const residual = collectHits(result.text, words);
      const size = Buffer.byteLength(result.text);
      if (residual.length) {
        for (const finding of textFindings(residual, location)) findings.push(finding);
      } else if (size > MAX_FILE_BYTES) {
        findings.push(fileFinding("file-too-large", location, size));
      } else {
        fs.writeFileSync(safePath, result.text, { flag: "wx", mode: 0o600 });
        written += 1;
      }
    } catch {
      findings.push(fileFinding("read-error", location));
    }
  }
  if (skipped.length) reportFindings(skipped, "PREFLIGHT_SKIPPED");
  for (const finding of scanTarget(out, words)) findings.push(finding);
  console.log(`SANITIZED: ${written} file(s)`);
  return report(findings);
}

function parseOptions(args) {
  const positional = [];
  let wordsFile;
  let reviewFile;
  let stdin = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (arg === "--words" || arg === "--review") {
      const existing = arg === "--words" ? wordsFile : reviewFile;
      if (existing !== undefined || !args[i + 1] || args[i + 1].startsWith("--")) {
        throw new UsageError(`${arg} 需要一个 JSON 文件路径`);
      }
      if (arg === "--words") wordsFile = args[++i];
      else reviewFile = args[++i];
    } else if (arg === "--stdin" && !stdin) {
      stdin = true;
    } else if (arg.startsWith("--")) {
      throw new UsageError("无法识别或重复的选项");
    } else {
      positional.push(arg);
    }
  }
  return { positional, wordsFile, reviewFile, stdin };
}

function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const { positional, wordsFile, reviewFile, stdin } = parseOptions(args);
  if (reviewFile !== undefined && cmd !== "scan") throw new UsageError("--review 仅适用于 scan");
  const [src, out] = positional;
  const valid = cmd === "text" ? !stdin || positional.length === 0 : !stdin && (
    (cmd === "scan" && Boolean(src) && positional.length === 1) ||
    (["anonymize", "sanitize"].includes(cmd) && Boolean(src && out) && positional.length === 2)
  );
  if (!valid) {
    throw new UsageError("用法: node preflight.mjs <scan|text|anonymize|sanitize> ... [--words <jsonPath>]（scan 可加 --review <jsonPath>）");
  }

  const words = loadWords(wordsFile);
  if (words.rule) return report([fileFinding(words.rule, "<words>", words.size)]);
  if (cmd === "scan") return report(scanTarget(src, words, reviewFile));
  if (cmd === "anonymize") return anonymize(src, out, words);
  if (cmd === "sanitize") return sanitize(src, out, words);

  let input;
  try {
    const read = stdin ? boundedRead(0) : { buffer: Buffer.from(positional.join(" ")) };
    input = read.rule ? read : read.buffer.length > MAX_FILE_BYTES
      ? { rule: "file-too-large", size: read.buffer.length } : decodeText(read.buffer);
  } catch {
    input = { rule: "read-error" };
  }
  if (input.rule) return report([fileFinding(input.rule, "<text>", input.size)], "PREFLIGHT_TEXT");
  return report(textFindings(collectHits(input.text, words), "<text>"), "PREFLIGHT_TEXT");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`ERROR: ${error instanceof UsageError ? error.message : "操作失败"}`);
    process.exitCode = 1;
  }
}
