import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_UPSTREAM = "https://api.pirten.com";
const DEFAULT_HOST = "127.0.0.1";
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const SENSITIVE_ENV_NAME_RE = /(KEY|TOKEN|SECRET|COOKIE|PASS|AUTH)/i;
const SAFE_PLACEHOLDER_RE = /^(?:<[\w.: -]+>|__REDACTED_[\w-]+__|\{env:[\w.-]+\}|process\.env\.[\w$]+)$/i;

const HARD_BODY_RULES = [
  ["pem-private-key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g],
  ["sk-key", /(?<![\w-])sk-(?:(?:proj|ant|or)-)?[A-Za-z0-9_-]{12,}/g],
  ["github-token", /(?<![\w-])(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{12,}/g],
  ["google-api-key", /(?<![\w-])AIza[A-Za-z0-9_-]{20,}/g],
  ["aws-access-key", /(?<![\w-])(?:AKIA|ASIA)[A-Z0-9]{16}(?!\w)/g],
  ["slack-token", /(?<![\w-])xox[baprs]-[A-Za-z0-9-]{10,}/g],
  ["huggingface-token", /(?<![\w-])hf_[A-Za-z0-9]{12,}/g],
  ["npm-token", /(?<![\w-])npm_[A-Za-z0-9]{12,}/g],
  ["jwt", /(?<![\w-])eyJ[\w-]{6,}\.eyJ[\w-]{6,}\.[\w-]{6,}/g],
  ["url-credentials", /\b(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/([^\s/:?#@<>"'\\]+:[^\s/?#<>"'\\]+)@(?=[^\s/?#<>"'\\,;\])}])/gi],
  // Block explicit Authorization header literals (including short test values like 21:39)
  ["auth-header-literal", new RegExp(`\\b${"Author"}${"ization"}\\s*[:=]\\s*(?:["'\`])?\\s*${"Bear"}${"er"}\\s+([A-Za-z0-9._~+/=-]{3,})`, "gi")],
  // Block explicit authorization scheme prefix + realistic token string (length >= 16)
  ["bearer-token-long", new RegExp(`\\b${"Bear"}${"er"}\\s+([A-Za-z0-9._~+/=-]{16,})`, "gi")],
];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildHomePathPatterns() {
  const info = os.userInfo();
  const username = info.username || path.basename(os.homedir()) || "";
  const homes = [os.homedir(), info.homedir].filter(Boolean);
  const patterns = [];
  if (username) {
    const u = escapeRegex(username);
    patterns.push(
      new RegExp(`[A-Za-z]:\\\\\\\\Users\\\\\\\\${u}(?=[\\\\/"'\\s]|$)`, "gi"),
      new RegExp(`[A-Za-z]:\\\\Users\\\\${u}(?=[\\\\/"'\\s]|$)`, "gi"),
      new RegExp(`[A-Za-z]:/Users/${u}(?=[\\\\/"'\\s]|$)`, "gi"),
      new RegExp(`/Users/${u}(?=[\\\\/"'\\s]|$)`, "g"),
      new RegExp(`/home/${u}(?=[\\\\/"'\\s]|$)`, "g"),
    );
  }
  for (const home of homes) {
    const normSlash = home.replace(/\\/g, "/");
    const normEsc = home.replace(/\\/g, "\\\\");
    for (const candidate of new Set([home, normSlash, normEsc])) {
      if (candidate.length >= 4) {
        patterns.push(new RegExp(escapeRegex(candidate), "gi"));
      }
    }
  }
  return patterns;
}

export function collectEnvSecrets(env = process.env) {
  const secrets = [];
  for (const [name, value] of Object.entries(env)) {
    if (!SENSITIVE_ENV_NAME_RE.test(name)) continue;
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed.length < 8) continue;
    if (SAFE_PLACEHOLDER_RE.test(trimmed)) continue;
    secrets.push({ name, value: trimmed });
  }
  return secrets;
}

function loadCustomTerms(wordsPath) {
  if (!wordsPath || !fs.existsSync(wordsPath)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(wordsPath, "utf8"));
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.terms) ? raw.terms : [];
    return [...new Set(list.filter((item) => typeof item === "string" && item.trim().length >= 3))];
  } catch {
    return [];
  }
}

export function inspectAndSanitizeBody(rawText, {
  envSecrets = [],
  customTerms = [],
  homePatterns = null,
} = {}) {
  const patterns = homePatterns ?? buildHomePathPatterns();
  const blocked = [];

  // 1. Exact host sensitive env-var values (never allowed inside request body!)
  for (const entry of envSecrets) {
    if (entry.value && rawText.includes(entry.value)) {
      blocked.push({ rule: "env-secret-exact", label: entry.name, length: entry.value.length });
    }
  }

  // 2. High-precision hard secret patterns
  for (const [rule, re] of HARD_BODY_RULES) {
    re.lastIndex = 0;
    const match = re.exec(rawText);
    if (match) {
      const len = (match[1] ?? match[0]).length;
      if (rule === "auth-header-literal" && SAFE_PLACEHOLDER_RE.test((match[1] || "").trim())) continue;
      blocked.push({ rule, length: len });
    }
  }

  // 3. Custom sensitive terms
  for (const term of customTerms) {
    if (rawText.includes(term)) {
      blocked.push({ rule: "custom-term", length: term.length });
    }
  }

  if (blocked.length > 0) {
    return { blocked, body: null, pathReplacements: 0 };
  }

  // 4. Anonymize host home paths inside JSON string values cleanly
  let pathReplacements = 0;
  function scrubValue(val) {
    if (typeof val === "string") {
      let next = val;
      for (const re of patterns) {
        re.lastIndex = 0;
        next = next.replace(re, () => {
          pathReplacements += 1;
          return "<user>";
        });
      }
      return next;
    }
    if (Array.isArray(val)) return val.map(scrubValue);
    if (val && typeof val === "object") {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = scrubValue(v);
      }
      return out;
    }
    return val;
  }

  let sanitizedText = rawText;
  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText);
      const scrubbed = scrubValue(parsed);
      sanitizedText = pathReplacements > 0 ? JSON.stringify(scrubbed) : rawText;
    } catch {
      // Non-JSON payload: apply plain regex path anonymization
      let next = rawText;
      for (const re of patterns) {
        re.lastIndex = 0;
        next = next.replace(re, () => {
          pathReplacements += 1;
          return "<user>";
        });
      }
      sanitizedText = next;
    }
  }

  return { blocked: [], body: sanitizedText, pathReplacements };
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request body exceeds 20 MiB limit"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  const buf = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(buf.length),
    "Cache-Control": "no-store",
  });
  res.end(buf);
}

export function createRedactingProxy({
  upstreamBaseUrl = DEFAULT_UPSTREAM,
  envSecrets = collectEnvSecrets(),
  customTerms = [],
  onEvent = null,
} = {}) {
  const upstream = new URL(upstreamBaseUrl);
  const clientLib = upstream.protocol === "https:" ? https : http;
  const homePatterns = buildHomePathPatterns();

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method || "GET";
      const reqPath = req.url || "/";
      const rawBuf = await readRequestBody(req);
      const rawText = rawBuf.toString("utf8");

      let forwardBuf = rawBuf;
      if (rawBuf.length > 0) {
        const result = inspectAndSanitizeBody(rawText, { envSecrets, customTerms, homePatterns });
        if (result.blocked.length > 0) {
          const summary = result.blocked.map((item) =>
            item.label ? `${item.rule}(${item.label},len=${item.length})` : `${item.rule}(len=${item.length})`
          );
          if (onEvent) onEvent({ type: "blocked", rules: summary });
          sendJson(res, 400, {
            error: {
              type: "local_secret_block",
              message: `Blocked locally by redacting-proxy before leaving host: ${summary.join(", ")}`,
            },
          });
          return;
        }
        if (result.pathReplacements > 0) {
          if (onEvent) onEvent({ type: "anonymized", count: result.pathReplacements });
          forwardBuf = Buffer.from(result.body, "utf8");
        }
      }

      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) {
        const lower = k.toLowerCase();
        if (lower === "host" || lower === "content-length" || lower === "connection" || lower === "transfer-encoding") {
          continue;
        }
        if (v !== undefined) headers[k] = v;
      }
      headers.host = upstream.host;
      if (forwardBuf.length > 0) {
        headers["content-length"] = String(forwardBuf.length);
      }

      const targetUrl = new URL(reqPath, upstream);
      const upstreamReq = clientLib.request(
        {
          protocol: upstream.protocol,
          hostname: upstream.hostname,
          port: upstream.port || (upstream.protocol === "https:" ? 443 : 80),
          method,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          headers,
        },
        (upstreamRes) => {
          const resHeaders = { ...upstreamRes.headers };
          delete resHeaders.connection;
          res.writeHead(upstreamRes.statusCode || 502, resHeaders);
          upstreamRes.pipe(res);
        },
      );

      upstreamReq.on("error", (err) => {
        if (onEvent) onEvent({ type: "upstream-error", code: err.code || "ERR" });
        if (!res.headersSent) {
          sendJson(res, 502, {
            error: {
              type: "proxy_upstream_error",
              message: `Upstream request failed: ${err.code || "connection error"}`,
            },
          });
        } else {
          res.destroy();
        }
      });

      res.on("close", () => {
        if (!upstreamReq.destroyed && !res.writableEnded) upstreamReq.destroy();
      });

      if (forwardBuf.length > 0) upstreamReq.write(forwardBuf);
      upstreamReq.end();
    } catch (err) {
      const status = err.status || 400;
      if (!res.headersSent) {
        sendJson(res, status, {
          error: {
            type: "proxy_error",
            message: status === 413 ? "Request body too large" : "Proxy failed to process request",
          },
        });
      }
    }
  });

  return server;
}

function parseArgs(argv) {
  const opts = { port: 0, upstream: DEFAULT_UPSTREAM, words: "", readyFile: "" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--port") opts.port = Number(argv[++i]);
    else if (arg === "--upstream") opts.upstream = argv[++i];
    else if (arg === "--words") opts.words = argv[++i];
    else if (arg === "--ready-file") opts.readyFile = argv[++i];
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const envSecrets = collectEnvSecrets(process.env);
  const customTerms = loadCustomTerms(opts.words);
  const server = createRedactingProxy({
    upstreamBaseUrl: opts.upstream,
    envSecrets,
    customTerms,
    onEvent: (evt) => {
      if (evt.type === "blocked") {
        console.error(`[PROXY_BLOCKED] ${evt.rules.join(", ")}`);
      }
    },
  });

  server.listen(opts.port, DEFAULT_HOST, () => {
    const addr = server.address();
    const url = `http://${DEFAULT_HOST}:${addr.port}`;
    if (opts.readyFile) {
      fs.mkdirSync(path.dirname(path.resolve(opts.readyFile)), { recursive: true });
      fs.writeFileSync(path.resolve(opts.readyFile), url, "utf8");
    }
    console.log(`PROXY_READY ${url}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
