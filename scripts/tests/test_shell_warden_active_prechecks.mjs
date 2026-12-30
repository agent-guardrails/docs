import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const Ajv2020 = require("ajv/dist/2020");
const schema = JSON.parse(fs.readFileSync(new URL("../../schemas/shell-warden.precheck.v1.schema.json", import.meta.url), "utf8"));
const request = new Ajv2020({ allErrors: true }).compile(schema);

test("script input accepts caller-supplied cwd and whole command text", () => {
  const input = { cwd: "/project", command: "cd src && rg needle ." };

  const accepted = request(input);

  assert.equal(accepted, true, JSON.stringify(request.errors));
});

for (const [field, maximum] of [["cwd", 4096], ["command", 8192]]) {
  for (const [boundary, length] of [["minimum", 1], ["maximum", maximum]]) {
    test(`script input accepts ${field} at its ${boundary} length`, () => {
      const input = { cwd: "/project", command: "pwd", [field]: "x".repeat(length) };

      const accepted = request(input);

      assert.equal(accepted, true, JSON.stringify(request.errors));
    });
  }
  for (const [boundary, length, keyword, limit] of [
    ["empty", 0, "minLength", 1],
    ["above maximum", maximum + 1, "maxLength", maximum],
  ]) {
    test(`script input rejects ${field} ${boundary}`, () => {
      const input = { cwd: "/project", command: "pwd", [field]: "x".repeat(length) };

      const accepted = request(input);

      assert.equal(accepted, false, `${field} length ${length}`);
      assert.deepEqual(request.errors.map(e => [e.keyword, e.instancePath, e.params]),
        [[keyword, `/${field}`, { limit }]]);
    });
  }
}

for (const [name, input, keyword, instancePath, params] of [
  ["missing cwd", { command: "pwd" }, "required", "", { missingProperty: "cwd" }],
  ["missing command", { cwd: "/project" }, "required", "", { missingProperty: "command" }],
  ["non-string cwd", { cwd: null, command: "pwd" }, "type", "/cwd", { type: "string" }],
  ["non-string command", { cwd: "/project", command: ["pwd"] }, "type", "/command", { type: "string" }],
  ["extra invocation", { cwd: "/project", command: "pwd", invocation: {} }, "additionalProperties", "", { additionalProperty: "invocation" }],
  ["extra provenance", { cwd: "/project", command: "pwd", cwdProvenance: "verified" }, "additionalProperties", "", { additionalProperty: "cwdProvenance" }],
]) {
  test(`script input rejects ${name}`, () => {
    const accepted = request(input);

    assert.equal(accepted, false, JSON.stringify(input));
    assert.deepEqual(request.errors.map(e => [e.keyword, e.instancePath, e.params]), [[keyword, instancePath, params]]);
  });
}
