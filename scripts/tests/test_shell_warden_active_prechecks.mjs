import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const Ajv2020 = require("ajv/dist/2020");
const schema = name => JSON.parse(fs.readFileSync(new URL(`../../schemas/${name}`, import.meta.url), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
ajv.addMetaSchema(require("ajv/dist/refs/json-schema-draft-07.json"));
ajv.addSchema(schema("shell-warden.letter.v1.schema.json"));
const protocol = schema("shell-warden.precheck.v1.schema.json");
ajv.addSchema(protocol);
const request = ajv.getSchema(protocol.$id);
const failure = ajv.compile(schema("shell-warden.precheck-failure.v1.schema.json"));

test("precheck request preserves caller-supplied context without claiming execution cwd", () => {
  const input = {
    protocol: "shell-warden.precheck.v1", cwdProvenance: "caller-supplied",
    letter: {
      version: 1, invocation: { id: "m:c", sessionID: "s", projectDir: "/project" },
      action: "shell", commands: [{ index: 0, raw: "cd src && rg needle .", cwd: "/project" }],
    },
  };

  assert.equal(request(input), true, JSON.stringify(request.errors));
  assert.equal(request({ ...input, cwdProvenance: "verified-launch" }), false);
  assert.ok(request.errors.some(e => e.instancePath === "/cwdProvenance" && e.keyword === "const"));
});

const denied = {
  protocol: "shell-warden.precheck-failure.v1", invocationId: "m:c",
  checkId: "scope", reason: "nonzero-exit", message: "Check scope failed (exit 1):\nUse an explicit bounded target.",
};

for (const reason of ["spawn-failed", "timeout", "nonzero-exit", "signal-exit", "io-error", "cleanup-failed"]) {
  test(`attributed failure accepts the ${reason} cause without a script decision field`, () => {
    assert.equal(failure({ ...denied, reason }), true, JSON.stringify(failure.errors));
    assert.equal(failure({ ...denied, reason, decision: "allow" }), false);
    assert.ok(failure.errors.some(e => e.keyword === "additionalProperties"), JSON.stringify(failure.errors));
  });
}

test("attributed failure accepts legal Unicode field boundaries without rule evidence", () => {
  const value = { ...denied, invocationId: "界".repeat(256), checkId: "a".repeat(64), message: "界".repeat(512) };

  assert.equal(failure(value), true, JSON.stringify(failure.errors));
  assert.equal(failure({ ...value, ruleId: "invented" }), false);
  assert.ok(failure.errors.some(e => e.keyword === "additionalProperties"), JSON.stringify(failure.errors));
});

for (const [name, field, value, keyword] of [
  ["unknown reason", "reason", "allow", "enum"],
  ["empty message", "message", "", "minLength"],
  ["overlong Unicode message", "message", "界".repeat(513), "maxLength"],
  ["overlong invocation", "invocationId", "a".repeat(257), "maxLength"],
  ["invalid check identifier", "checkId", "../check", "pattern"],
]) {
  test(`attributed failure rejects ${name}`, () => {
    assert.equal(failure({ ...denied, [field]: value }), false);
    assert.ok(failure.errors.some(e => e.instancePath === `/${field}` && e.keyword === keyword), JSON.stringify(failure.errors));
  });
}
