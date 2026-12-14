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
const verdictGenerator = "generate-shell-warden-verdict-v3.mjs";
const verdictValidator = "validate-shell-warden-verdict-v3.mjs";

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

test("verdict v3 generation, mirroring and validation need no configuration inputs", t => {
  const directory = workspace(t, [
    `scripts/${verdictGenerator}`, `scripts/${verdictValidator}`,
    "schemas/shell-warden.verdict.v2.schema.json", "schemas/fixtures/shell-warden.verdict.v2",
  ]);

  success(directory, verdictGenerator, "--mirror=mirror");
  success(directory, verdictGenerator, "--check", "--mirror=mirror");
  success(directory, verdictValidator);
});
