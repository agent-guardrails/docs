import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);
const modules = path.dirname(path.dirname(require.resolve("ajv/package.json")));
const configSchema = "schemas/shell-warden.config.v4.schema.json";
const configFixtures = "schemas/fixtures/shell-warden.config.v4";
const configGenerator = "generate-shell-warden-v4.mjs";
const configValidator = "validate-shell-warden-v4.mjs";
const verdictSchema = "schemas/shell-warden.verdict.v3.schema.json";
const verdictFixtures = "schemas/fixtures/shell-warden.verdict.v3";
const verdictGenerator = "generate-shell-warden-verdict-v3.mjs";
const verdictValidator = "validate-shell-warden-verdict-v3.mjs";
const validVerdict = "valid/static-argv-allow.json";

function workspace(t, inputs) {
  assert.ok(process.env.TMPDIR, "TMPDIR is required for isolated contract checks");
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR), ".shell-warden-contracts-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const relative of inputs) {
    const target = path.join(directory, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.cpSync(path.join(root, relative), target, { recursive: true });
  }
  return directory;
}

function run(directory, script, ...args) {
  const result = spawnSync(process.execPath, [path.join("scripts", script), ...args], {
    cwd: directory,
    env: { ...process.env, NODE_PATH: modules },
    encoding: "utf8",
    timeout: 10_000,
  });
  if (result.error) throw result.error;
  assert.equal(result.signal, null, `${script} terminated by ${result.signal}`);
  return result;
}

function success(directory, script, ...args) {
  const result = run(directory, script, ...args);
  assert.equal(result.status, 0, `${script}: ${result.stderr}`);
}

test("v4 configuration generation and validation need only current inputs", t => {
  const directory = workspace(t, [`scripts/${configGenerator}`, `scripts/${configValidator}`, configSchema]);
  const schemaPath = path.join(directory, configSchema);
  const authored = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
  authored.$comment = "Canonical schema edited independently of fixture generation.";
  const schemaText = JSON.stringify(authored);
  fs.writeFileSync(schemaPath, schemaText);

  success(directory, configGenerator);
  success(directory, configGenerator, "--check");
  success(directory, configValidator);

  assert.equal(fs.readFileSync(schemaPath, "utf8"), schemaText);
  const canonical = path.join(root, configFixtures);
  const generated = path.join(directory, configFixtures);
  const manifest = fs.readFileSync(path.join(canonical, "manifest.json"), "utf8");
  assert.equal(fs.readFileSync(path.join(generated, "manifest.json"), "utf8"), manifest);
  for (const { path: fixture } of JSON.parse(manifest).fixtures) {
    assert.deepEqual(fs.readFileSync(path.join(generated, fixture)), fs.readFileSync(path.join(canonical, fixture)), fixture);
  }
  const unsupported = JSON.parse(fs.readFileSync(path.join(generated, "invalid/unsupported-version.json"), "utf8"));
  assert.equal(unsupported.version, 999);
});

test("v4 config generator marks fixtures with runnable rule checks as validation-only", t => {
  const directory = workspace(t, [`scripts/${configGenerator}`]);

  success(directory, configGenerator);
  const { fixtures } = JSON.parse(fs.readFileSync(path.join(directory, configFixtures, "manifest.json"), "utf8"));

  for (const name of [
    "valid/check-direct.json",
    "valid/check-on-failure-deny.json",
    "valid/check-on-failure-ask.json",
    "valid/checks-in-multiple-profiles.json",
  ]) {
    const fixture = fixtures.find(f => f.path === name);
    assert.ok(fixture, `missing fixture ${name}`);
    assert.equal(fixture.validateOnly, true, name);
  }
  for (const name of [
    "valid/argument-home.json",
    "invalid/check-on-deny.json",
    "invalid/check-on-failure-null.json",
    "invalid/check-on-failure-allow.json",
  ]) {
    const fixture = fixtures.find(f => f.path === name);
    assert.ok(fixture, `missing fixture ${name}`);
    assert.equal(fixture.validateOnly, undefined, name);
  }
});

for (const mirror of [false, true]) {
  const destination = mirror ? "fixture mirror" : "canonical tree";
  for (const [condition, fixture, before, message] of [
    ["changed JSON", "valid/argument-home.json", "{}\n", "generated artifact differs:"],
    ["missing JSON", "valid/argument-home.json", null, "missing generated artifact:"],
    ["extra JSON", "invalid/obsolete.json", "{}\n", "unexpected fixture JSON:"],
  ]) {
    test(`v4 configuration check rejects ${condition} in the ${destination} without repairing it`, t => {
      const directory = workspace(t, [`scripts/${configGenerator}`, configFixtures]);
      const args = mirror ? ["--config-mirror=mirror"] : [];
      if (mirror) {
        fs.cpSync(path.join(directory, configFixtures), path.join(directory, "mirror"), { recursive: true });
      }
      const target = path.join(directory, mirror ? "mirror" : configFixtures, fixture);
      if (before === null) fs.unlinkSync(target);
      else fs.writeFileSync(target, before);

      const result = run(directory, configGenerator, "--check", ...args);

      assert.equal(result.status, 1, result.stderr);
      assert.ok(result.stderr.includes(`${message} ${target}`), result.stderr);
      if (before === null) assert.equal(fs.existsSync(target), false);
      else assert.equal(fs.readFileSync(target, "utf8"), before);
    });
  }
}

test("v4 configuration generation does not prune unowned mirror JSON", t => {
  const directory = workspace(t, [`scripts/${configGenerator}`, configFixtures]);
  const target = path.join(directory, "mirror", "keep.json");
  fs.mkdirSync(path.dirname(target));
  fs.writeFileSync(target, "{}\n");

  success(directory, configGenerator, "--config-mirror=mirror");

  assert.equal(fs.readFileSync(target, "utf8"), "{}\n");
  assert.equal(fs.existsSync(path.join(directory, "mirror", "manifest.json")), true);
});

test("verdict v3 generates identical canonical and mirror fixtures with only current inputs", t => {
  const directory = workspace(t, [
    `scripts/${verdictGenerator}`, `scripts/${verdictValidator}`, verdictSchema,
  ]);
  const schemaPath = path.join(directory, verdictSchema);
  const authored = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
  authored.$comment = "Canonical schema edited independently of fixture generation.";
  const schemaText = JSON.stringify(authored);
  fs.writeFileSync(schemaPath, schemaText);

  success(directory, verdictGenerator, "--mirror=mirror");
  success(directory, verdictGenerator, "--check", "--mirror=mirror");
  success(directory, verdictValidator);

  assert.equal(fs.readFileSync(schemaPath, "utf8"), schemaText);
  const canonical = path.join(root, verdictFixtures);
  const manifest = fs.readFileSync(path.join(canonical, "manifest.json"));
  for (const destination of [verdictFixtures, "mirror"]) {
    const generated = path.join(directory, destination);
    assert.deepEqual(fs.readFileSync(path.join(generated, "manifest.json")), manifest, destination);
    for (const { path: fixture } of JSON.parse(manifest).fixtures) {
      assert.deepEqual(
        fs.readFileSync(path.join(generated, fixture)),
        fs.readFileSync(path.join(canonical, fixture)),
        `${destination}/${fixture}`,
      );
    }
  }
});

for (const destination of [verdictFixtures, "mirror"]) {
  for (const [condition, fixture, before, message] of [
    ["changed JSON", validVerdict, "{}\n", "generated artifact differs:"],
    ["missing JSON", validVerdict, null, "missing generated artifact:"],
    ["extra JSON", "invalid/unowned.json", "{}\n", "unexpected fixture JSON:"],
  ]) {
    test(`verdict v3 check rejects ${condition} in ${destination} without repairing it`, t => {
      const directory = workspace(t, [`scripts/${verdictGenerator}`, verdictFixtures]);
      const args = destination === "mirror" ? ["--mirror=mirror"] : [];
      if (destination === "mirror") {
        fs.cpSync(path.join(directory, verdictFixtures), path.join(directory, destination), { recursive: true });
      }
      const target = path.join(directory, destination, fixture);
      if (before === null) fs.unlinkSync(target);
      else fs.writeFileSync(target, before);

      const result = run(directory, verdictGenerator, "--check", ...args);

      assert.equal(result.status, 1, result.stderr);
      assert.ok(result.stderr.includes(`${message} ${target}`), result.stderr);
      if (before === null) assert.equal(fs.existsSync(target), false);
      else assert.equal(fs.readFileSync(target, "utf8"), before);
    });
  }
}

test("verdict v3 generation updates owned mirror artifacts without pruning unowned JSON", t => {
  const directory = workspace(t, [`scripts/${verdictGenerator}`, verdictFixtures]);
  const mirror = path.join(directory, "mirror");
  fs.mkdirSync(mirror);
  const unowned = path.join(mirror, "keep.json");
  fs.writeFileSync(unowned, "{}\n");
  const manifest = path.join(mirror, "manifest.json");
  fs.writeFileSync(manifest, "{}\n");

  success(directory, verdictGenerator, "--mirror=mirror");

  assert.equal(fs.readFileSync(unowned, "utf8"), "{}\n");
  assert.deepEqual(fs.readFileSync(manifest), fs.readFileSync(path.join(root, verdictFixtures, "manifest.json")));
});

function assertVerdictRejected(directory, fixture) {
  const result = run(directory, verdictValidator);

  assert.equal(result.status, 1, result.stderr);
  assert.ok(result.stderr.includes(`verdict fixture disagrees: ${fixture}`), result.stderr);
}

test("verdict v3 validation rejects malformed JSON in place of a valid response", t => {
  const directory = workspace(t, [`scripts/${verdictValidator}`, verdictSchema, verdictFixtures]);
  const target = path.join(directory, verdictFixtures, validVerdict);
  const response = fs.readFileSync(target, "utf8").trimEnd();
  fs.writeFileSync(target, response.slice(0, -1)); // Remove the envelope's closing brace.

  assertVerdictRejected(directory, validVerdict);
});

test("verdict v3 validation accepts the response byte limit but rejects one byte more", t => {
  const directory = workspace(t, [`scripts/${verdictValidator}`, verdictSchema, verdictFixtures]);
  const target = path.join(directory, verdictFixtures, validVerdict);
  const response = fs.readFileSync(target, "utf8");
  const maxResponseBytes = 65_536;
  fs.writeFileSync(target, response + " ".repeat(maxResponseBytes - Buffer.byteLength(response)));

  success(directory, verdictValidator);

  fs.appendFileSync(target, " ");
  assertVerdictRejected(directory, validVerdict);
});
