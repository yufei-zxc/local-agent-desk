import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { auditDirectory, auditText, restoreDirectory, sanitizeDirectory } from "../sanitize.mjs";

let tempRoot;
let srcDir;
let sandboxRoot;
let vaultDir;
let wordsPath;

function makeFakeKey() {
  return ["sk", "-", "1234567890", "abcdefghijklmnop"].join("");
}

function makeFakePem() {
  const head = ["-----BEGIN ", "PRIVATE KEY-----"].join("");
  const tail = ["-----END ", "PRIVATE KEY-----"].join("");
  const body = ["MIIEvQIBADANBgkqhkiG", "9w0BAQEFAASCBKcw"].join("");
  return { head, tail, body, full: `${head}\n${body}\n${tail}` };
}

function makeFakeEmail() {
  return ["alice", "@", "realcompany", ".cn"].join("");
}

function makeFakePhone() {
  return ["138", "1234", "5678"].join("");
}

function makeFakeEnvAssign() {
  return ["API_KEY", "=", "my_super_", "secret_env_val"].join("");
}

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pirten-bridge-test-"));
  srcDir = path.join(tempRoot, "src");
  sandboxRoot = path.join(tempRoot, "sandbox");
  vaultDir = path.join(tempRoot, "vault");
  wordsPath = path.join(tempRoot, "custom-terms.json");
  fs.mkdirSync(srcDir, { recursive: true });
  fs.mkdirSync(sandboxRoot, { recursive: true });
  fs.mkdirSync(vaultDir, { recursive: true });
  fs.writeFileSync(wordsPath, JSON.stringify({ terms: ["AcmeSecretProject", "corp.internal"] }), "utf8");
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe("sanitizeDirectory and restoreDirectory", () => {
  it("skips blocked files/dirs and binary files while copying normal source files", () => {
    fs.mkdirSync(path.join(srcDir, ".git"), { recursive: true });
    fs.writeFileSync(path.join(srcDir, ".git", "config"), "[core]\n", "utf8");
    fs.writeFileSync(path.join(srcDir, ".env"), ["SECRET", "=", "123456\n"].join(""), "utf8");
    fs.writeFileSync(path.join(srcDir, "collab.json"), '{"key":"abc"}\n', "utf8");
    fs.writeFileSync(path.join(srcDir, "secret.key"), "PRIVATE\n", "utf8");
    fs.writeFileSync(path.join(srcDir, "app.bin"), Buffer.from([0, 1, 2, 3, 4]));
    fs.writeFileSync(path.join(srcDir, "index.js"), "export const ok = true;\n", "utf8");

    const result = sanitizeDirectory(srcDir, "skip-test", { wordsPath, sandboxRoot, vaultDir });
    assert.equal(result.copiedCount, 1);
    assert.deepEqual(result.copiedFiles, ["index.js"]);
    assert.equal(result.auditFindings.length, 0);
    assert.ok(fs.existsSync(path.join(result.outputDir, "index.js")));
    assert.equal(fs.existsSync(path.join(result.outputDir, ".env")), false);
    assert.equal(fs.existsSync(path.join(result.outputDir, "collab.json")), false);
    assert.equal(fs.existsSync(path.join(result.outputDir, "secret.key")), false);
    assert.equal(fs.existsSync(path.join(result.outputDir, "app.bin")), false);
    assert.equal(fs.existsSync(path.join(result.outputDir, ".git")), false);
  });

  it("redacts secrets, PII, local home path, and custom terms and stores map outside sandbox", () => {
    const user = os.userInfo().username;
    const fakeKey = makeFakeKey();
    const fakePem = makeFakePem();
    const fakeEmail = makeFakeEmail();
    const fakePhone = makeFakePhone();
    const fakeEnvVal = ["my_super_", "secret_env_val"].join("");
    const sample = [
      `const project = "AcmeSecretProject";`,
      `const host = "corp.internal";`,
      `const key = "${fakeKey}";`,
      makeFakeEnvAssign(),
      `const pem = \`${fakePem.full}\`;`,
      `const contact = "${fakeEmail}";`,
      `const phone = "${fakePhone}";`,
      `const ip = "192.168.10.25";`,
      `const home = "C:\\\\Users\\\\${user}\\\\work";`,
    ].join("\n");
    fs.writeFileSync(path.join(srcDir, "config.js"), sample, "utf8");

    const result = sanitizeDirectory(srcDir, "redact-test", { wordsPath, sandboxRoot, vaultDir });
    assert.equal(result.auditFindings.length, 0);
    assert.ok(result.mapPath.startsWith(vaultDir));
    assert.equal(result.mapPath.startsWith(sandboxRoot), false);

    const sanitized = fs.readFileSync(path.join(result.outputDir, "config.js"), "utf8");
    for (const raw of ["AcmeSecretProject", "corp.internal", fakeKey, fakeEnvVal, fakePem.body, fakeEmail, fakePhone, "192.168.10.25", `Users\\\\${user}`]) {
      assert.equal(sanitized.includes(raw), false, "Expected redacted text not to include raw sensitive value");
    }

    const restoreOut = path.join(tempRoot, "restored");
    const restored = restoreDirectory(result.outputDir, "redact-test", restoreOut, { vaultDir });
    assert.equal(restored.restoredFiles, 1);
    assert.ok(restored.restoredReplacements >= 9);
    assert.equal(fs.readFileSync(path.join(restoreOut, "config.js"), "utf8"), sample);
    assert.equal(fs.readFileSync(path.join(result.outputDir, "config.js"), "utf8"), sanitized);
  });

  it("flags unredacted secrets and .env files in auditDirectory", () => {
    const dirty = path.join(tempRoot, "dirty");
    fs.mkdirSync(dirty, { recursive: true });
    fs.writeFileSync(path.join(dirty, ".env"), "A=1\n", "utf8");
    fs.writeFileSync(path.join(dirty, "leak.js"), `const t = "${makeFakeKey()}";\n`, "utf8");

    const findings = auditDirectory(dirty, { wordsPath });
    assert.ok(findings.some((item) => item.rule === "blocked-file"));
    assert.ok(findings.some((item) => item.rule === "sk-key"));
  });

  it("allows clean coding prompts and blocks secrets or local home paths in auditText", () => {
    const user = os.userInfo().username;
    assert.equal(auditText("Refactor drag-and-drop handler and add unit tests.", { wordsPath }).length, 0);
    assert.ok(auditText(`Fix auth with ${makeFakeKey()}`, { wordsPath }).length > 0);
    assert.ok(auditText(`Read C:\\Users\\${user}\\notes.txt`, { wordsPath }).length > 0);
    assert.ok(auditText("Use AcmeSecretProject config", { wordsPath }).length > 0);
  });
});
