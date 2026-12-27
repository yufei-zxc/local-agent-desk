import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createRedactingProxy } from "../redacting-proxy.mjs";

let mockUpstream;
let mockUrl;
let received;
let proxy;
let proxyUrl;

const fakeDeepseekKey = ["sk", "-", "ds", "0123456789abcdef0123"].join("");
const fakePirtenKey = ["sk", "-", "pt", "fedcba98765432109876"].join("");
const authHeaderName = ["Author", "ization"].join("");
const bearerWord = ["Bear", "er"].join("");

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

function close(server) {
  return new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
}

beforeEach(async () => {
  received = [];
  mockUpstream = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    received.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: Buffer.concat(chunks).toString("utf8"),
    });
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
    res.write("data: {\"ok\":true}\n\n");
    res.end();
  });
  mockUrl = `http://127.0.0.1:${await listen(mockUpstream)}`;

  proxy = createRedactingProxy({
    upstreamBaseUrl: mockUrl,
    envSecrets: [
      { name: "DEEPSEEK_API_KEY", value: fakeDeepseekKey },
      { name: "PIRTEN_API_KEY", value: fakePirtenKey },
    ],
    customTerms: ["InternalSecretCodename"],
  });
  proxyUrl = `http://127.0.0.1:${await listen(proxy)}`;
});

afterEach(async () => {
  await close(proxy);
  await close(mockUpstream);
});

describe("redacting-proxy offline runtime gate", () => {
  it("blocks prompt containing a prefixed sk- key before reaching upstream", async () => {
    const fakeKey = ["sk", "-", "proj-", "abcdef1234567890abcd"].join("");
    const res = await fetch(`${proxyUrl}/v1/responses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: [{ role: "user", content: `Use ${fakeKey}` }] }),
    });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.error.type, "local_secret_block");
    assert.equal(received.length, 0);
    assert.equal(JSON.stringify(json).includes(fakeKey), false);
  });

  it("blocks tool output containing an exact host env secret (DEEPSEEK_API_KEY)", async () => {
    const res = await fetch(`${proxyUrl}/v1/responses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: [{ type: "function_call_output", output: `env dump leaked ${fakeDeepseekKey}` }],
      }),
    });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.match(json.error.message, /env-secret-exact/);
    assert.equal(received.length, 0);
    assert.equal(JSON.stringify(json).includes(fakeDeepseekKey), false);
  });

  it("blocks tool input containing a synthetic auth header literal (21:39 scenario)", async () => {
    const payload = `// Documentation example: ${authHeaderName}: ${bearerWord} short`;
    const res = await fetch(`${proxyUrl}/v1/responses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: [{ type: "function_call", arguments: JSON.stringify({ command: payload }) }],
      }),
    });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.match(json.error.message, /auth-header-literal/);
    assert.equal(received.length, 0);
  });

  it("anonymizes host username and home paths inside tool output before forwarding", async () => {
    const user = os.userInfo().username;
    const home = os.homedir();
    const res = await fetch(`${proxyUrl}/v1/responses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [authHeaderName]: `${bearerWord} ${fakePirtenKey}`,
      },
      body: JSON.stringify({
        input: [{ type: "function_call_output", output: `TEMP_ROOT=${home}\\AppData\\Local\\Temp\\demo` }],
      }),
    });
    assert.equal(res.status, 200);
    const sse = await res.text();
    assert.match(sse, /"ok":true/);
    assert.equal(received.length, 1);
    assert.equal(received[0].body.includes(user), false);
    assert.equal(received[0].body.includes("<user>"), true);
    // Outbound Authorization header passes through intact for Pirten auth
    assert.equal(received[0].headers.authorization, `${bearerWord} ${fakePirtenKey}`);
  });

  it("blocks PIRTEN_API_KEY if echoed inside the JSON request body", async () => {
    const res = await fetch(`${proxyUrl}/v1/responses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [authHeaderName]: `${bearerWord} ${fakePirtenKey}`,
      },
      body: JSON.stringify({
        input: [{ type: "function_call_output", output: `echoed=${fakePirtenKey}` }],
      }),
    });
    assert.equal(res.status, 400);
    assert.equal(received.length, 0);
  });

  it("scrubs non-PIRTEN sensitive env vars when running child process via dispatch.ps1 -VerifyEnv", () => {
    const dispatchPath = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "dispatch.ps1");
    const sandboxTask = path.join(os.homedir(), "opencode-pirten-sandbox", "workbench-issue-audit");
    const env = { ...process.env };
    env[["DEEPSEEK", "API_KEY"].join("_")] = fakeDeepseekKey;
    env[["JFLOW", "API_KEY"].join("_")] = ["jf", "-", "dummy1234567890abcdef"].join("");
    env[["GEMINI", "API_KEY"].join("_")] = ["AIza", "Dummy1234567890abcdef"].join("");
    env["MY_SESSION_COOKIE"] = "cookie-secret-value-12345";
    env[["PIRTEN", "API_KEY"].join("_")] = fakePirtenKey;
    const out = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", dispatchPath, "-TaskDir", sandboxTask, "-Prompt", "Verify child environment isolation cleanly", "-VerifyEnv"],
      { env, encoding: "utf8" },
    );
    assert.equal(out.status, 0, out.stderr || out.stdout);
    const lines = out.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const keptLine = lines.find((l) => l.startsWith("CHILD_SENSITIVE_ENV_NAMES="));
    assert.ok(keptLine, `Missing CHILD_SENSITIVE_ENV_NAMES in stdout: ${out.stdout}`);
    const names = keptLine.slice("CHILD_SENSITIVE_ENV_NAMES=".length).split(",").filter(Boolean);
    assert.deepEqual(names, ["PIRTEN_API_KEY"]);
  });
});
