import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { scanTarget, scanText } from "../preflight.mjs";
import { evaluateChecklist, similarity } from "../quality-check.mjs";

const TOOL_DIR = fileURLToPath(new URL("../", import.meta.url));
const BASE_COUNTS = ["--user", "2", "--assistant", "15", "--tools", "1"];
const exec = promisify(execFile);

function workspace(t) {
  const folder = fs.mkdtempSync(path.join(TOOL_DIR, ".tools-test-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

function run(tool, args, input) {
  const result = spawnSync(process.execPath, [tool, ...args], { cwd: TOOL_DIR, encoding: "utf8", input });
  assert.ifError(result.error);
  return result;
}

function preflight(...args) {
  return run("preflight.mjs", args);
}

function quality(...args) {
  return run("quality-check.mjs", args);
}

function write(file, text = "普通文字\n") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function expectRule(text, rule) {
  assert(scanText(text).some(finding => finding.rule === rule), `缺少 ${rule} finding`);
}

function fixtureEmail() {
  return ["contact", "@", "mail.invalid"].join("");
}

function fixturePhone() {
  return "139" + "12345678";
}

function fixtureToken() {
  return "sk-" + "proj-" + "a6Z".repeat(8);
}

function structured(result, code = 0) {
  assert.equal(result.status, code, result.stderr);
  return JSON.parse(result.stdout);
}

test("scan blocks every high-risk filename and config path without reading their contents", t => {
  const folder = workspace(t);
  const files = [
    ".EnV", ".ENV.local", "config/CoLlAb.JSON", "collab.json", "opencode.json", "opencode.jsonc",
    "service.json", "auth.json", "byok-secrets.json", "id_rsa.pub", "ID_ED25519.old",
    "a.pem", "a.key", "a.p12", "a.pfx", "a.jks", "a.crt", "a.der", "a.kdbx", "a.BAK-old",
    "a.sqlite3-journal", "a.db", "a.db-wal", "a.db-shm", "a.map.json", "mySecret.log",
    "userCredential", "mypasswords", "aPasswd.dat", "privateKey.txt", "private_Key.notes", "private-Key.log",
  ];
  for (const file of files) write(path.join(folder, file), fixtureToken());
  const result = preflight("scan", folder);
  assert.equal(result.status, 2);
  assert.equal(result.stderr.match(/\[blocked-[^\]]+\]/g)?.length, files.length);
  assert.doesNotMatch(result.stderr, /\[sk-key\]/);
});

test("scan blocks high-risk directories at all depths and on direct descendant scans", t => {
  const folder = workspace(t);
  const dirs = [".GiT", ".SSH", ".GnuPG", "VaUlt", "SeCrEtS"];
  for (const dir of dirs) write(path.join(folder, "nested", dir, "note.txt"), fixtureToken());
  const result = preflight("scan", folder);
  assert.equal(result.status, 2);
  assert.equal(result.stderr.match(/\[blocked-directory\]/g)?.length, dirs.length);
  assert.doesNotMatch(result.stderr, /\[sk-key\]/);
  const direct = preflight("scan", path.join(folder, "nested", dirs[0], "note.txt"));
  assert.equal(direct.status, 2);
  assert.match(direct.stderr, /\[blocked-directory\]/);
});

test("scan blocks symlinks or Windows junctions, including links in explicit path components", t => {
  const folder = workspace(t);
  const source = path.join(folder, "input");
  const target = path.join(folder, "target");
  const link = path.join(source, "junction");
  write(path.join(target, "note.txt"), fixtureToken());
  fs.mkdirSync(source);
  fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
  for (const item of [source, link, path.join(link, "note.txt")]) {
    const result = preflight("scan", item);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /\[blocked-symlink\]/);
    assert.doesNotMatch(result.stderr, /\[sk-key\]/);
  }
});

test("scan reports oversize and failed reads; exactly 2 MiB of safe UTF-8 is allowed", t => {
  const folder = workspace(t);
  const limit = 2 * 1024 * 1024;
  const exact = path.join(folder, "exact.txt");
  const excess = path.join(folder, "excess.txt");
  write(exact, Buffer.alloc(limit, 32));
  write(excess, Buffer.alloc(limit + 1, 32));
  assert.equal(preflight("scan", exact).status, 0);
  for (const target of [folder, excess]) {
    const result = preflight("scan", target);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /\[file-too-large\]/);
  }
  for (const target of [path.join(folder, "missing.txt"), path.join(exact, "child.txt")]) {
    const result = preflight("scan", target);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /\[read-error\]/);
  }
});

test("scan reports a file-open failure after successful inspection", t => {
  const folder = workspace(t);
  const file = path.join(folder, "inaccessible.txt");
  write(file);
  const open = fs.openSync;
  t.mock.method(fs, "openSync", (target, ...args) => {
    if (target === file) throw Object.assign(new Error("simulated access denial"), { code: "EACCES" });
    return open(target, ...args);
  });
  assert.deepEqual(scanTarget(file), [{ location: "inaccessible.txt", rule: "read-error", preview: "***" }]);
});

test("text detects private PEM headers and full blocks of common types", () => {
  for (const kind of ["", "RSA ", "EC ", "OPENSSH ", "ENCRYPTED "]) {
    const title = kind + "PRIVATE" + " KEY";
    const header = ["-----", "BEGIN ", title, "-----"].join("");
    const footer = ["-----", "END ", title, "-----"].join("");
    expectRule(header, "pem-private-key");
    const block = [header, "opaque material", footer].join("\n");
    assert.equal(scanText(block).find(f => f.rule === "pem-private-key").preview, `*** (len=${block.length})`);
  }
});

test("text detects prefixed tokens from common providers", () => {
  const groups = [
    ["sk-key", ["sk-", "sk-proj-", "sk-ant-", "sk-or-"]],
    ["github-token", ["ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_"]],
    ["google-api-key", ["AIza"]],
    ["slack-token", ["xoxb-", "xoxa-", "xoxp-", "xoxr-", "xoxs-"]],
    ["huggingface-token", ["hf_"]],
    ["npm-token", ["npm_"]],
  ];
  for (const [rule, prefixes] of groups) {
    for (const prefix of prefixes) expectRule(prefix + "q6B".repeat(8), rule);
  }
  for (const prefix of ["AKIA", "ASIA"]) expectRule(prefix + "A9".repeat(8), "aws-access-key");
});

test("text detects JWTs, authorization headers, and URL userinfo for all supported schemes", () => {
  expectRule(["eyJ" + "header", "eyJ" + "claims", "sig" + "nature"].join("."), "jwt");
  expectRule(["Authorization:", "Bearer", "opaque-" + "value"].join(" "), "bearer-token");
  const auth = ["login", ":", "passpart", "@", "example.net"].join("");
  for (const scheme of ["http", "https", "postgres", "postgresql", "mysql", "mongodb", "mongodb+srv", "redis"]) {
    expectRule(scheme + "://" + auth, "url-credentials");
  }
});

test("text detects sensitive assignments in env, JS, TS, JSON, YAML and TOML", () => {
  const samples = [
    "export " + "APP_API_KEY" + "=literal value",
    "const " + "apiKey" + " = 'literal value';",
    "const " + "accessToken" + ": string = \"literal value\";",
    JSON.stringify({ ["client" + "_secret"]: "literal value" }),
    "pass" + "word: |\n  literal value\n  second line\nnext: safe",
    "pass" + "wd: 'literal''value'",
    "private" + "_key = \"\"\"\nliteral value\n\"\"\"",
    "database" + "_url = \"literal value\"",
  ];
  for (const sample of samples) expectRule(sample, "sensitive-kv");
});

test("placeholder references, example email domains, and low-entropy base64 are allowed", () => {
  const placeholders = ["<your value>", "__REDACTED_VALUE__", "<REDACTED_SAMPLE_001>", "{env:APP_VALUE}", "process.env.APP_VALUE"];
  for (const placeholder of placeholders) {
    assert.equal(scanText("api" + "Key = " + placeholder + ";").length, 0);
    assert.equal(scanText(JSON.stringify({ ["pass" + "word"]: placeholder })).length, 0);
  }
  for (const domain of ["example.com", "example.org", "example.net", "test.local"]) {
    assert.equal(scanText("person" + "@" + domain).length, 0);
  }
  assert.equal(scanText("Za".repeat(25)).length, 0);
});

test("text flags long hex, high-entropy base64, and PII", () => {
  expectRule("a1".repeat(16), "long-hex-secret");
  expectRule(["Ab1+Cd2/Ef3+Gh4/Ij5+", "Kl6/Mn7+Op8/Qr9+St0="].join(""), "long-base64-secret");
  expectRule(fixtureEmail(), "email");
  expectRule("user" + "@" + "example.com.invalid", "email");
  expectRule(fixturePhone(), "cn-mobile");
  expectRule("+86" + fixturePhone(), "cn-mobile");
  assert.equal(scanText("120" + "12345678").length, 0);
});

test("text detects the host username and raw, escaped, slash and URI home paths", () => {
  const who = os.userInfo().username.toUpperCase();
  expectRule(who, "host-username");
  for (const separator of ["\\", "\\\\", "/"]) {
    expectRule(["C:", "uSeRs", who, "work"].join(separator), "local-abs-path");
  }
  expectRule(os.homedir(), "local-abs-path");
  expectRule(["file://", "", "home", encodeURIComponent(who), "work"].join("/"), "local-abs-path");
  expectRule(["FiLe://localhost", "C:", "uSeRs", who, "work"].join("/"), "local-abs-path");
});

test("--words accepts literal case-insensitive values and rejects invalid or unavailable files", t => {
  const folder = workspace(t);
  const dictionary = path.join(folder, "words.json");
  const custom = ["Team", "[Internal]"].join("");
  for (const data of [[custom], { words: [custom] }]) {
    write(dictionary, JSON.stringify(data));
    const result = run("preflight.mjs", ["text", "--stdin", "--words", dictionary], custom.toLowerCase());
    assert.equal(result.status, 2);
    assert.match(result.stderr, /\[custom-word\]/);
    assert(!result.stderr.includes(custom.toLowerCase()));
  }
  write(dictionary, "[");
  assert.equal(preflight("text", "plain", "--words", dictionary).status, 1);
  write(dictionary, JSON.stringify([" "]));
  assert.equal(preflight("text", "plain", "--words", dictionary).status, 1);
  const missing = preflight("text", "plain", "--words", path.join(folder, "missing.json"));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /\[read-error\]/);
});

test("reports do not echo detected values, risky filenames, host names, or raw errors", t => {
  const folder = workspace(t);
  const who = os.userInfo().username;
  const values = [fixtureToken(), fixtureEmail(), fixturePhone(), who];
  write(path.join(folder, `${values[1]}.txt`), values.join("\n"));
  write(path.join(folder, ".env." + values[0]));
  const scan = preflight("scan", folder);
  const stdin = run("preflight.mjs", ["text", "--stdin"], values.join("\n"));
  const badArgs = preflight("scan", "--" + values[0]);
  assert.equal(scan.status, 2);
  assert.equal(stdin.status, 2);
  assert.equal(badArgs.status, 1);
  for (const result of [scan, stdin, badArgs]) {
    const output = (result.stdout + result.stderr).toLowerCase();
    for (const value of values) assert(!output.includes(value.toLowerCase()));
    assert(!output.includes(folder.toLowerCase()));
  }
});

test("anonymize rejects in-place and hard-linked output and preserves the source", t => {
  const folder = workspace(t);
  const source = path.join(folder, "source.txt");
  const alias = path.join(folder, "alias.txt");
  write(source, os.homedir());
  fs.linkSync(source, alias);
  for (const target of [source, alias]) assert.equal(preflight("anonymize", source, target).status, 1);
  assert.equal(fs.readFileSync(source, "utf8"), os.homedir());
  assert.deepEqual(fs.readdirSync(folder).sort(), ["alias.txt", "source.txt"]);
});

test("anonymize publishes an atomic path-only copy and leaves any existing output intact on residuals", t => {
  const folder = workspace(t);
  const source = path.join(folder, "source.txt");
  const output = path.join(folder, "output", "note.txt");
  write(source, "path: " + os.homedir());
  assert.equal(preflight("anonymize", source, output).status, 0);
  assert.equal(fs.readFileSync(output, "utf8"), "path: <user>");
  write(source, [os.homedir(), fixtureToken()].join("\n"));
  const blocked = preflight("anonymize", source, output);
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /\[sk-key\]/);
  assert.equal(fs.readFileSync(output, "utf8"), "path: <user>");
  assert.deepEqual(fs.readdirSync(path.dirname(output)), ["note.txt"]);
});

test("sanitize drops unsafe entries, removes literals from content and filenames, and passes a second scan", t => {
  const folder = workspace(t);
  const source = path.join(folder, "source");
  const output = path.join(folder, "copy");
  const custom = ["Team", "[Internal]"].join("");
  const dictionary = path.join(folder, "words.json");
  const values = [fixtureToken(), fixtureEmail(), fixturePhone(), custom, os.homedir()];
  write(dictionary, JSON.stringify([custom]));
  write(path.join(source, "note.txt"), ["kept", ...values].join("\n"));
  write(path.join(source, fixtureEmail() + ".txt"));
  write(path.join(source, ".ENV.local"), values.join("\n"));
  write(path.join(source, "nested", ".GIT", "note.txt"));
  write(path.join(source, "bytes.bin"), Buffer.from([0, 1, 2]));
  fs.symlinkSync(path.join(source, "nested"), path.join(source, "junction"), process.platform === "win32" ? "junction" : "dir");
  const result = preflight("sanitize", source, output, "--words", dictionary);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /\[blocked-symlink\]/);
  assert.match(result.stderr, /\[binary-file\]/);
  assert.match(result.stdout, /PREFLIGHT_OK: 0 findings/);
  assert.equal(preflight("scan", output, "--words", dictionary).status, 0);
  assert.deepEqual(fs.readdirSync(output).sort(), ["REDACTED_PATH_NAME_001", "nested", "note.txt"]);
  assert.deepEqual(fs.readdirSync(path.join(output, "nested")), []);
  const cleaned = fs.readFileSync(path.join(output, "note.txt"), "utf8");
  assert.match(cleaned, /^kept/);
  for (const value of values) assert(!cleaned.includes(value));
  for (const kind of ["SK_KEY", "EMAIL", "CN_MOBILE", "CUSTOM_WORD", "LOCAL_ABS_PATH"]) {
    assert.match(cleaned, new RegExp(`<REDACTED_${kind}_\\d{3}>`));
  }
  assert.equal(fs.readFileSync(path.join(source, "note.txt"), "utf8"), ["kept", ...values].join("\n"));
});

test("sanitize guards against nested, identical, and existing outputs", t => {
  const folder = workspace(t);
  const source = path.join(folder, "source");
  const existing = path.join(folder, "existing");
  const nested = path.join(source, "new", "copy");
  write(path.join(source, "note.txt"));
  write(path.join(existing, "keep.txt"));
  for (const output of [source, nested, existing]) assert.equal(preflight("sanitize", source, output).status, 1);
  assert(!fs.existsSync(path.dirname(nested)));
  assert.deepEqual(fs.readdirSync(existing), ["keep.txt"]);
});

test("sanitize returns 2 for an unscanned large file but still verifies the clean subset", t => {
  const folder = workspace(t);
  const source = path.join(folder, "source");
  const output = path.join(folder, "copy");
  write(path.join(source, "kept.txt"));
  write(path.join(source, "oversize.txt"), Buffer.alloc(2 * 1024 * 1024 + 1));
  const result = preflight("sanitize", source, output);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /\[file-too-large\]/);
  assert.deepEqual(fs.readdirSync(output), ["kept.txt"]);
  assert.equal(preflight("scan", output).status, 0);
});

test("quality-check rejects negative, fractional, NaN, unsafe and missing counters", () => {
  for (const flag of ["--user", "--assistant", "--tools"]) {
    for (const value of ["-1", "0.5", "NaN", "9007199254740992"]) assert.equal(quality(flag, value).status, 1);
    assert.equal(quality(flag, "--json").status, 1);
  }
  assert.equal(quality("--user", "2", "--user", "3").status, 1);
  assert.equal(quality("--unexpected", "1").status, 1);
  assert.equal(quality("--list", "--record").status, 1);
});

test("quality-check rejects invalid thresholds and accepts inclusive endpoints", () => {
  for (const value of ["-0.01", "1.01", "NaN", "Infinity", "0x1", " "]) {
    const result = quality(...BASE_COUNTS, "--threshold", value, "--json");
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stderr).ok, false);
  }
  for (const limit of ["0", "1", ".55"]) assert.equal(quality(...BASE_COUNTS, "--threshold", limit).status, 0);
});

test("quality-check passes the minimum counts and includes the fixed reminder in text and JSON", () => {
  const text = quality(...BASE_COUNTS);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /刷新.*撤回/);
  const json = structured(quality(...BASE_COUNTS, "--json"));
  assert.equal(json.ok, true);
  assert.deepEqual(json.checks.map(check => check.status), ["ok", "ok", "ok", "skip", "note"]);
  assert.match(json.checks.find(check => check.id === "reminder").message, /刷新.*撤回/);
});

test("quality-check fails short sessions or absent tool calls", () => {
  for (const [user, assistant, tools, failed] of [
    [1, 15, 1, "user-turns"], [2, 14, 1, "assistant-turns"], [2, 15, 0, "tool-calls"],
  ]) {
    const json = structured(quality("--user", String(user), "--assistant", String(assistant), "--tools", String(tools), "--json"), 2);
    assert.equal(json.ok, false);
    assert.equal(json.checks.find(check => check.id === failed).status, "fail");
  }
  assert.equal(quality().status, 2);
});

test("quality-check has distinct 74 and 78 handoff warnings and fails above 78", () => {
  for (const [count, status, code] of [[73, "ok", 0], [74, "warn", 0], [77, "warn", 0], [78, "warn", 0], [79, "fail", 2]]) {
    const result = structured(quality("--user", "2", "--assistant", String(count), "--tools", "1", "--json"), code);
    const check = result.checks.find(item => item.id === "assistant-turns");
    assert.equal(check.status, status);
    if (count >= 74) assert.match(check.message, /HANDOFF\.md/);
    if (count >= 78) assert.match(check.message, /立即.*开新会话/);
  }
});

test("quality-check compares normalized bigram Jaccard scores at and around configured thresholds", t => {
  const folder = workspace(t);
  const registry = path.join(folder, "tasks.json");
  write(registry, JSON.stringify([{ desc: "abcd" }]));
  assert.equal(similarity("A-b.C d", "abcX"), 0.5);
  const args = [...BASE_COUNTS, "--registry", registry, "--task", "A-b.C x", "--json"];
  const findDedup = result => result.checks.find(check => check.id === "deduplication");
  assert.equal(findDedup(structured(quality(...args))).threshold, 0.55);
  const exact = findDedup(structured(quality(...args, "--threshold", ".5"), 2));
  assert.equal(exact.score, 0.5);
  assert.equal(exact.status, "warn");
  assert.equal(findDedup(structured(quality(...args, "--threshold", ".51"))).status, "ok");
  for (const [task, limit, score] of [["abcd", "1", 1], ["wxyz", "0", 0]]) {
    const duplicate = findDedup(structured(quality(...BASE_COUNTS, "--registry", registry, "--task", task, "--threshold", limit, "--json"), 2));
    assert.equal(duplicate.score, score);
  }
});

test("quality-check records atomically, does not add duplicates, and lists entries in text and JSON", t => {
  const folder = workspace(t);
  const registry = path.join(folder, "tasks.json");
  const list = ["--list", "--registry", registry];
  assert.deepEqual(structured(quality(...list, "--json")), { tasks: [] });
  const args = [...BASE_COUNTS, "--registry", registry, "--task", "  测试登记条目  ", "--record"];
  const recorded = structured(quality(...args, "--json"));
  assert.equal(recorded.checks.find(check => check.id === "deduplication").recorded, true);
  assert.equal(quality(...args).status, 2);
  const { tasks } = structured(quality(...list, "--json"));
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].desc, "测试登记条目");
  assert(Number.isFinite(Date.parse(tasks[0].createdAt)));
  assert.match(quality(...list).stdout, /测试登记条目/);
  assert.deepEqual(JSON.parse(fs.readFileSync(registry, "utf8")), tasks);
  assert.deepEqual(fs.readdirSync(folder), ["tasks.json"]);
});

test("quality-check preserves a malformed registry and does not leak temporary files on failure", t => {
  const folder = workspace(t);
  const registry = path.join(folder, "tasks.json");
  write(registry, "{malformed");
  const failed = quality(...BASE_COUNTS, "--registry", registry, "--task", "新条目", "--record");
  assert.equal(failed.status, 1);
  assert.equal(fs.readFileSync(registry, "utf8"), "{malformed");
  assert.deepEqual(fs.readdirSync(folder), ["tasks.json"]);
});

test("quality-check cleans up after a failed rename and retries transient Windows errors", t => {
  const folder = workspace(t);
  const registry = path.join(folder, "tasks.json");
  const options = { userTurns: 2, assistantTurns: 15, toolCalls: 1, registryPath: registry, taskDesc: "新纪录", record: true };
  write(registry, "[]\n");
  const rename = fs.renameSync;
  const failure = t.mock.method(fs, "renameSync", () => {
    throw Object.assign(new Error("simulated rename failure"), { code: "EIO" });
  });
  assert.throws(() => evaluateChecklist(options), /simulated rename failure/);
  failure.mock.restore();
  assert.equal(fs.readFileSync(registry, "utf8"), "[]\n");
  assert.deepEqual(fs.readdirSync(folder), ["tasks.json"]);

  if (process.platform === "win32") {
    let calls = 0;
    t.mock.method(fs, "renameSync", (...args) => {
      calls += 1;
      if (calls === 1) throw Object.assign(new Error("simulated file sharing conflict"), { code: "EPERM" });
      return rename(...args);
    });
    assert.equal(evaluateChecklist(options).ok, true);
    assert.equal(calls, 2);
    assert.deepEqual(fs.readdirSync(folder), ["tasks.json"]);
  }
});

test("quality-check serializes concurrent records without losing entries", async t => {
  const folder = workspace(t);
  const registry = path.join(folder, "tasks.json");
  const descriptions = ["甲乙丙丁", "一二三四", "东南西北"];
  await Promise.all(descriptions.map(desc => exec(process.execPath, [
    "quality-check.mjs", ...BASE_COUNTS, "--registry", registry, "--task", desc, "--record",
  ], { cwd: TOOL_DIR })));
  const { tasks } = structured(quality("--list", "--registry", registry, "--json"));
  assert.deepEqual(tasks.map(task => task.desc).sort(), descriptions.sort());
  assert.deepEqual(fs.readdirSync(folder), ["tasks.json"]);
});
