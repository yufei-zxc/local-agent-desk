import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BRIDGE_DIR = path.join(os.homedir(), ".pirten-bridge");
const DEFAULT_SANDBOX_ROOT = path.join(os.homedir(), "opencode-pirten-sandbox");
const DEFAULT_VAULT_DIR = path.join(BRIDGE_DIR, "vault");
const DEFAULT_WORDS_PATH = path.join(BRIDGE_DIR, "custom-terms.json");
const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
const BINARY_CHECK_BYTES = 8192;

const BLOCKED_DIRS = new Set([
  ".git",
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".cache",
  "coverage",
  ".pirten-bridge",
]);

const BLOCKED_EXACT_FILES = new Set([
  "collab.json",
  "opencode.json",
  "opencode.jsonc",
  "service.json",
  "auth.json",
  "byok-secrets.json",
  "id_rsa",
  "id_ed25519",
]);

const BLOCKED_EXTS = new Set([
  ".pem",
  ".key",
  ".p12",
  ".pfx",
  ".jks",
  ".crt",
  ".der",
  ".sqlite",
  ".sqlite3",
  ".db",
  ".db-wal",
  ".db-shm",
  ".log",
]);

const AUDIT_FLAGGED_EXTS = new Set([
  ".pem",
  ".key",
  ".p12",
  ".pfx",
  ".jks",
  ".crt",
  ".der",
]);

const SENSITIVE_NAME_RE = /(secret|credential|password|passwd|private[_-]?key)/i;
const PLACEHOLDER_RE = /^__REDACTED_[A-Z]+_\d{3,}__$/;
const SAFE_VALUE_RE = /^(__REDACTED_[A-Z]+_\d{3,}__|<[^>]+>|\{env:[^}]+\})$/;
const SAFE_EMAIL_DOMAINS = new Set(["example.com", "example.org", "example.net", "test.local"]);
const TASK_NAME_RE = /^[a-zA-Z0-9._-]+$/;

const SECRET_PREFIX_RULES = [
  { name: "openai-proj-key", re: /\bsk-proj-[A-Za-z0-9_-]{16,}\b/g },
  { name: "anthropic-key", re: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g },
  { name: "sk-key", re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { name: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { name: "github-token", re: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g },
  { name: "github-pat", re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { name: "slack-token", re: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/g },
  { name: "aws-access-key", re: /\bAKIA[0-9A-Z]{16}\b/g },
];

const PEM_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const BEARER_RE = /\b(Bearer\s+)([A-Za-z0-9._-]{20,})/g;
const QUOTED_KV_RE = /\b(api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret|database[_-]?url)\b(\s*[:=]\s*)(["'`])([^"'`\r\n]{6,})\3/gi;
const ENV_KV_RE = /^([ \t]*[A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY)[A-Z0-9_]*=)([^\s#]{6,})/gm;
const URL_CRED_RE = /\b((?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/)([^:@/\s]+:[^@/\s]+)@/gi;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/g;
const PRIVATE_IP_RE = /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getUsername() {
  try {
    return os.userInfo().username || "";
  } catch {
    return path.basename(os.homedir()) || "";
  }
}

function buildHomePathPatterns() {
  const user = getUsername();
  if (!user) return [];
  const u = escapeRegex(user);
  return [
    new RegExp(`[Cc]:\\\\\\\\Users\\\\\\\\${u}(?=[\\\\/"'\\s]|$)`, "gi"),
    new RegExp(`[Cc]:\\\\Users\\\\${u}(?=[\\\\/"'\\s]|$)`, "gi"),
    new RegExp(`[Cc]:/Users/${u}(?=[\\\\/"'\\s]|$)`, "gi"),
    new RegExp(`/Users/${u}(?=[\\\\/"'\\s]|$)`, "g"),
    new RegExp(`/home/${u}(?=[\\\\/"'\\s]|$)`, "g"),
  ];
}

function loadCustomTerms(wordsPath = DEFAULT_WORDS_PATH) {
  if (!wordsPath || !fs.existsSync(wordsPath)) return [];
  const raw = JSON.parse(fs.readFileSync(wordsPath, "utf8"));
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.terms) ? raw.terms : [];
  return [...new Set(list.filter((item) => typeof item === "string" && item.trim().length > 0))]
    .sort((a, b) => b.length - a.length);
}

function isBlockedFile(fileName) {
  const lower = fileName.toLowerCase();
  if (lower === ".env" || lower.startsWith(".env.")) return true;
  if (BLOCKED_EXACT_FILES.has(lower)) return true;
  if (BLOCKED_EXTS.has(path.extname(lower))) return true;
  if (SENSITIVE_NAME_RE.test(lower)) return true;
  return false;
}

function isAuditFlaggedFile(fileName) {
  const lower = fileName.toLowerCase();
  if (lower === ".env" || lower.startsWith(".env.")) return true;
  if (BLOCKED_EXACT_FILES.has(lower)) return true;
  if (AUDIT_FLAGGED_EXTS.has(path.extname(lower))) return true;
  if (SENSITIVE_NAME_RE.test(lower)) return true;
  return false;
}

function isBinaryBuffer(buffer) {
  const limit = Math.min(buffer.length, BINARY_CHECK_BYTES);
  for (let i = 0; i < limit; i += 1) {
    if (buffer[i] === 0) return true;
  }
  return false;
}

function maskPreview(value) {
  const clean = String(value).replace(/\s+/g, " ").trim();
  if (clean.length <= 6) return "***";
  return `${clean.slice(0, 3)}***${clean.slice(-2)} (len=${clean.length})`;
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    fs.writeFileSync(tempPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // Ignore temp cleanup failure.
    }
    throw error;
  }
}

function createRedactor(customTerms = []) {
  const valueToPlaceholder = new Map();
  const placeholders = {};
  const counters = {};

  function replace(kind, original) {
    if (!original || SAFE_VALUE_RE.test(original.trim())) return original;
    const existing = valueToPlaceholder.get(original);
    if (existing) return existing;
    counters[kind] = (counters[kind] || 0) + 1;
    const placeholder = `__REDACTED_${kind}_${String(counters[kind]).padStart(3, "0")}__`;
    valueToPlaceholder.set(original, placeholder);
    placeholders[placeholder] = original;
    return placeholder;
  }

  const homePatterns = buildHomePathPatterns();

  function redact(input) {
    let text = input;

    // 1. Custom sensitive terms (longest first)
    for (const term of customTerms) {
      const re = new RegExp(escapeRegex(term), "g");
      text = text.replace(re, (match) => replace("TERM", match));
    }

    // 2. PEM private key blocks
    text = text.replace(PEM_RE, (match) => replace("PEM", match));

    // 3. Known secret/token prefixes and Authorization header tokens
    for (const rule of SECRET_PREFIX_RULES) {
      text = text.replace(rule.re, (match) => replace("SECRET", match));
    }
    text = text.replace(BEARER_RE, (_match, prefix, token) => `${prefix}${replace("SECRET", token)}`);

    // 4. Sensitive key-value assignments (quoted and unquoted env style)
    text = text.replace(QUOTED_KV_RE, (match, key, sep, quote, val) => {
      if (SAFE_VALUE_RE.test(val.trim())) return match;
      return `${key}${sep}${quote}${replace("KV", val)}${quote}`;
    });
    text = text.replace(ENV_KV_RE, (match, prefix, val) => {
      if (SAFE_VALUE_RE.test(val.trim())) return match;
      return `${prefix}${replace("KV", val)}`;
    });

    // 5. URL embedded credentials
    text = text.replace(URL_CRED_RE, (match, scheme, creds) => {
      if (SAFE_VALUE_RE.test(creds.trim())) return match;
      return `${scheme}${replace("CRED", creds)}@`;
    });

    // 6. Emails (skip common placeholder domains)
    text = text.replace(EMAIL_RE, (match) => {
      const domain = match.split("@")[1]?.toLowerCase() || "";
      if (SAFE_EMAIL_DOMAINS.has(domain)) return match;
      return replace("EMAIL", match);
    });

    // 7. Mainland China mobile numbers
    text = text.replace(PHONE_RE, (match) => replace("PHONE", match));

    // 8. Private IPv4 addresses
    text = text.replace(PRIVATE_IP_RE, (match) => replace("IP", match));

    // 9. Local OS home paths
    for (const re of homePatterns) {
      text = text.replace(re, (match) => replace("HOME", match));
    }

    return text;
  }

  return { redact, placeholders, counts: () => ({ ...counters }) };
}

export function auditText(text, { wordsPath = DEFAULT_WORDS_PATH, label = "<prompt>", customTerms = null } = {}) {
  const terms = customTerms ?? loadCustomTerms(wordsPath);
  const findings = [];
  const push = (rule, value) => {
    findings.push({ location: label, rule, preview: maskPreview(value) });
  };

  for (const match of text.matchAll(PEM_RE)) {
    push("pem-private-key", match[0]);
  }
  for (const rule of SECRET_PREFIX_RULES) {
    for (const match of text.matchAll(rule.re)) {
      push(rule.name, match[0]);
    }
  }
  for (const match of text.matchAll(BEARER_RE)) {
    if (!SAFE_VALUE_RE.test(match[2].trim())) push("bearer-token", match[2]);
  }
  for (const match of text.matchAll(QUOTED_KV_RE)) {
    if (!SAFE_VALUE_RE.test(match[4].trim())) push("sensitive-kv", `${match[1]}=${match[4]}`);
  }
  for (const match of text.matchAll(ENV_KV_RE)) {
    if (!SAFE_VALUE_RE.test(match[2].trim())) push("sensitive-env-kv", `${match[1]}${match[2]}`);
  }
  for (const match of text.matchAll(URL_CRED_RE)) {
    if (!SAFE_VALUE_RE.test(match[2].trim())) push("url-credentials", match[2]);
  }
  for (const term of terms) {
    if (text.includes(term)) push("custom-term", term);
  }
  for (const re of buildHomePathPatterns()) {
    for (const match of text.matchAll(re)) {
      push("local-home-path", match[0]);
    }
  }

  return findings;
}

export function auditDirectory(targetDir, { wordsPath = DEFAULT_WORDS_PATH, customTerms = null } = {}) {
  const resolved = path.resolve(targetDir);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Directory does not exist: ${resolved}`);
  }
  const terms = customTerms ?? loadCustomTerms(wordsPath);
  const findings = [];

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(resolved, fullPath).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        if (entry.name === ".git") {
          findings.push({ location: rel, rule: "blocked-dir", preview: ".git" });
          continue;
        }
        if (entry.name === "node_modules") continue;
        walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (isAuditFlaggedFile(entry.name)) {
        findings.push({ location: rel, rule: "blocked-file", preview: entry.name });
        continue;
      }
      const stat = fs.statSync(fullPath);
      if (stat.size > MAX_TEXT_FILE_BYTES) continue;
      const buf = fs.readFileSync(fullPath);
      if (isBinaryBuffer(buf)) continue;
      const text = buf.toString("utf8");
      const fileFindings = auditText(text, { customTerms: terms, label: rel });
      findings.push(...fileFindings);
    }
  }

  walk(resolved);
  return findings;
}

export function sanitizeDirectory(srcDir, taskName, {
  wordsPath = DEFAULT_WORDS_PATH,
  sandboxRoot = DEFAULT_SANDBOX_ROOT,
  vaultDir = DEFAULT_VAULT_DIR,
} = {}) {
  if (!TASK_NAME_RE.test(taskName) || taskName === "." || taskName === "..") {
    throw new Error(`Invalid taskName "${taskName}". Use only letters, digits, dot, underscore, or hyphen.`);
  }
  const resolvedSrc = path.resolve(srcDir);
  if (!fs.existsSync(resolvedSrc) || !fs.statSync(resolvedSrc).isDirectory()) {
    throw new Error(`Source directory does not exist: ${resolvedSrc}`);
  }
  const resolvedSandbox = path.resolve(sandboxRoot);
  const outputDir = path.resolve(resolvedSandbox, "tasks", taskName);
  const resolvedVault = path.resolve(vaultDir);
  if (resolvedVault.toLowerCase() === resolvedSandbox.toLowerCase() || resolvedVault.toLowerCase().startsWith(`${resolvedSandbox.toLowerCase()}${path.sep}`)) {
    throw new Error("Vault directory must stay strictly outside the sandbox directory.");
  }
  if (resolvedSrc.toLowerCase() === outputDir.toLowerCase()) {
    throw new Error("Source and output directories must be different.");
  }

  const customTerms = loadCustomTerms(wordsPath);
  const redactor = createRedactor(customTerms);
  const copiedFiles = [];
  const skipped = [];

  fs.mkdirSync(outputDir, { recursive: true });

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(resolvedSrc, fullPath);
      const relPosix = rel.replace(/\\/g, "/");
      if (entry.isDirectory()) {
        if (BLOCKED_DIRS.has(entry.name)) {
          skipped.push({ path: relPosix, reason: "blocked-dir" });
          continue;
        }
        walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (isBlockedFile(entry.name)) {
        skipped.push({ path: relPosix, reason: "blocked-file" });
        continue;
      }
      const stat = fs.statSync(fullPath);
      if (stat.size > MAX_TEXT_FILE_BYTES) {
        skipped.push({ path: relPosix, reason: "file-too-large" });
        continue;
      }
      const buf = fs.readFileSync(fullPath);
      if (isBinaryBuffer(buf)) {
        skipped.push({ path: relPosix, reason: "binary-file" });
        continue;
      }
      const redacted = redactor.redact(buf.toString("utf8"));
      const destPath = path.join(outputDir, rel);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, redacted, "utf8");
      copiedFiles.push(relPosix);
    }
  }

  walk(resolvedSrc);

  const mapPath = path.join(resolvedVault, `${taskName}.map.json`);
  const mapData = {
    version: 1,
    taskName,
    createdAt: new Date().toISOString(),
    sourceDir: resolvedSrc,
    outputDir,
    counts: redactor.counts(),
    placeholders: redactor.placeholders,
  };
  writeJsonAtomic(mapPath, mapData);

  const auditFindings = auditDirectory(outputDir, { customTerms });
  return {
    taskName,
    outputDir,
    mapPath,
    copiedCount: copiedFiles.length,
    copiedFiles,
    skipped,
    redactionCounts: redactor.counts(),
    totalReplacements: Object.keys(redactor.placeholders).length,
    auditFindings,
  };
}

export function restoreDirectory(sandboxTaskDir, taskName, outputDir, {
  vaultDir = DEFAULT_VAULT_DIR,
} = {}) {
  if (!TASK_NAME_RE.test(taskName) || taskName === "." || taskName === "..") {
    throw new Error(`Invalid taskName "${taskName}".`);
  }
  const resolvedInput = path.resolve(sandboxTaskDir);
  const resolvedOutput = path.resolve(outputDir);
  if (!fs.existsSync(resolvedInput) || !fs.statSync(resolvedInput).isDirectory()) {
    throw new Error(`Sandbox task directory does not exist: ${resolvedInput}`);
  }
  if (resolvedInput.toLowerCase() === resolvedOutput.toLowerCase()) {
    throw new Error("Output directory must differ from sandbox task directory.");
  }
  const mapPath = path.join(path.resolve(vaultDir), `${taskName}.map.json`);
  if (!fs.existsSync(mapPath)) {
    throw new Error(`Redaction map not found: ${mapPath}`);
  }
  const mapData = JSON.parse(fs.readFileSync(mapPath, "utf8"));
  const placeholders = mapData.placeholders || {};
  let restoredFiles = 0;
  let restoredReplacements = 0;

  fs.mkdirSync(resolvedOutput, { recursive: true });

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(resolvedInput, fullPath);
      const destPath = path.join(resolvedOutput, rel);
      if (entry.isDirectory()) {
        fs.mkdirSync(destPath, { recursive: true });
        walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const buf = fs.readFileSync(fullPath);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      if (isBinaryBuffer(buf)) {
        fs.writeFileSync(destPath, buf);
        restoredFiles += 1;
        continue;
      }
      const restored = buf.toString("utf8").replace(/__REDACTED_[A-Z]+_\d{3,}__/g, (token) => {
        if (Object.prototype.hasOwnProperty.call(placeholders, token)) {
          restoredReplacements += 1;
          return placeholders[token];
        }
        return token;
      });
      fs.writeFileSync(destPath, restored, "utf8");
      restoredFiles += 1;
    }
  }

  walk(resolvedInput);
  return { outputDir: resolvedOutput, restoredFiles, restoredReplacements };
}

function parseFlags(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--stdin") {
      flags.stdin = true;
    } else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const val = args[i + 1];
      if (val === undefined) throw new Error(`Missing value for flag --${key}`);
      flags[key] = val;
      i += 1;
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function readStdin() {
  return fs.readFileSync(0, "utf8");
}

function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { positional, flags } = parseFlags(rest);

  if (command === "sanitize") {
    const [srcDir, taskName] = positional;
    if (!srcDir || !taskName) {
      throw new Error("Usage: sanitize <srcDir> <taskName> [--words <jsonPath>] [--sandbox <sandboxRoot>] [--vault <vaultDir>]");
    }
    const result = sanitizeDirectory(srcDir, taskName, {
      wordsPath: flags.words || DEFAULT_WORDS_PATH,
      sandboxRoot: flags.sandbox || DEFAULT_SANDBOX_ROOT,
      vaultDir: flags.vault || DEFAULT_VAULT_DIR,
    });
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.auditFindings.length > 0 ? 2 : 0);
  }

  if (command === "audit") {
    const [targetDir] = positional;
    if (!targetDir) {
      throw new Error("Usage: audit <targetDir> [--words <jsonPath>]");
    }
    const findings = auditDirectory(targetDir, { wordsPath: flags.words || DEFAULT_WORDS_PATH });
    if (findings.length === 0) {
      console.log("AUDIT_OK: 0 findings");
      process.exit(0);
    }
    console.error(`AUDIT_BLOCKED: ${findings.length} finding(s)`);
    for (const item of findings) {
      console.error(`- [${item.rule}] ${item.location} :: ${item.preview}`);
    }
    process.exit(2);
  }

  if (command === "audit-text") {
    const text = flags.stdin ? readStdin() : positional.join(" ");
    const findings = auditText(text, { wordsPath: flags.words || DEFAULT_WORDS_PATH, label: "<prompt>" });
    if (findings.length === 0) {
      console.log("AUDIT_TEXT_OK: 0 findings");
      process.exit(0);
    }
    console.error(`AUDIT_TEXT_BLOCKED: ${findings.length} finding(s)`);
    for (const item of findings) {
      console.error(`- [${item.rule}] ${item.location} :: ${item.preview}`);
    }
    process.exit(2);
  }

  if (command === "restore") {
    const [sandboxTaskDir, taskName, outputDir] = positional;
    if (!sandboxTaskDir || !taskName || !outputDir) {
      throw new Error("Usage: restore <sandboxTaskDir> <taskName> <outputDir> [--vault <vaultDir>]");
    }
    const result = restoreDirectory(sandboxTaskDir, taskName, outputDir, {
      vaultDir: flags.vault || DEFAULT_VAULT_DIR,
    });
    console.log(JSON.stringify(result, null, 2));
    process.exit(0);
  }

  throw new Error("Unknown command. Use: sanitize | audit | audit-text | restore");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exit(1);
  }
}
