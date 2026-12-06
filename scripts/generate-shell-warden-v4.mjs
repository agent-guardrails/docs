#!/usr/bin/env node
// V4 config derives from immutable v3; letter v1 and verdict v3 are unchanged.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const check = process.argv.includes("--check");
const mirrors = process.argv.filter(a => a.startsWith("--config-mirror="))
  .map(a => path.resolve(a.slice("--config-mirror=".length)));
const read = p => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const prefix = "schemas/fixtures/shell-warden.config.v4/";
let files = 0;
function emit(relative, value) {
  const text = JSON.stringify(value, null, 2) + "\n";
  const destinations = [path.join(root, relative)];
  if (relative.startsWith(prefix)) {
    destinations.push(...mirrors.map(m => path.join(m, relative.slice(prefix.length))));
  }
  for (const destination of destinations) {
    if (check) {
      if (!fs.existsSync(destination) || fs.readFileSync(destination, "utf8") !== text)
        throw new Error(`generated artifact differs: ${destination}`);
    } else {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, text);
    }
  }
  files++;
}

const schema = read("schemas/shell-warden.config.v3.schema.json");
schema.$id = schema.$id.replace(".v3.", ".v4.");
schema.title = "Shell Warden configuration v4";
schema.$comment = "Bounded symbolic expressions, anchored path glob, and whole-list exact. Historical v3 is not an active evaluation mode.";
const d = schema.$defs;
d.Config.properties.version.const = 4;
d.Config.description = d.Config.description.replace("v2 policy document", "v4 policy document");
const name = "[A-Za-z_][A-Za-z0-9_]{0,127}";
const reference = `\\$(?:${name}(?![A-Za-z0-9_])|\\{${name}\\})`;
const end = "(?![\\s\\S])";
d.PolicyExpression = {
  type: "string",
  pattern: `^(?:[^$][\\s\\S]*|${reference}[^$\`]*|)${end}`,
  $comment: "Leading dollar reserves one simple variable plus a complete literal suffix. JSON decoding only. Semantic validation rejects equivalent alternatives such as $HOME/x and ${HOME}/x.",
};
d.PolicyPath = {
  type: "string", minLength: 1, maxLength: 4096,
  anyOf: [
    { $ref: "#/$defs/AbsoluteLexicalPath" },
    { pattern: `^${reference}(?:/[^$\`]*)?${end}`, not: { pattern: "//|(?:^|/)\\.\\.?(?:/|$)" } },
  ],
  $comment: "Also bounded to 4096 UTF-8 bytes by the semantic validator. Absolute literal or symbolic root; no runtime resolution. One trailing separator remains accepted.",
};
for (const variant of d.StringValueSelector.oneOf) {
  if (variant.properties.oneOf) variant.properties.oneOf.items = { $ref: "#/$defs/PolicyExpression" };
}
for (const variant of d.PathSelector.oneOf) {
  for (const key of ["exact", "within", "outside"]) {
    if (variant.properties[key]) variant.properties[key] = { $ref: "#/$defs/PolicyPath" };
  }
}
d.PathSelector.oneOf.push({
  type: "object", required: ["glob"], additionalProperties: false,
  properties: { glob: { $ref: "#/$defs/PolicyPath" } },
});
for (const key of ["PathPolicy", "NonRedirectPathPolicy", "RedirectPathPolicy"]) {
  for (const arm of ["exact", "within", "outside", "glob"])
    d[key].properties[arm] = { $ref: "#/$defs/PolicyPath" };
  d[key].oneOf.push({ required: ["glob"] });
}
d.ExpansionPermissions.properties.optionValues.description = "Rule-local syntactic context grant. Every typed option value and declared path coordinate still requires independent coverage; symbolic selectors never resolve environment values.";
emit("schemas/shell-warden.config.v4.schema.json", schema);

const fixtures = [];
for (const entry of read("schemas/fixtures/shell-warden.config.v3/manifest.json").fixtures) {
  const value = read(`schemas/fixtures/shell-warden.config.v3/${entry.path}`);
  if (value.version === 3) value.version = 4;
  emit(prefix + entry.path, value);
  fixtures.push(entry);
}
const base = read("schemas/fixtures/shell-warden.config.v3/valid/argument-home.json");
base.version = 4;
function vector(name, valid, mutate, schemaValid = valid) {
  const value = structuredClone(base);
  mutate(value, value.profiles[0].rules[0]);
  const relative = `${valid ? "valid" : "invalid"}/${name}.json`;
  emit(prefix + relative, value);
  fixtures.push({ path: relative, valid, ...(schemaValid !== valid ? { schemaValid } : {}) });
}
vector("retired-v3", false, c => { c.version = 3; });
for (const [name, expression, valid, schemaValid = valid] of [
  ["symbolic", "$HOME/a", true], ["braced", "${HOME}/a", true],
  ["non-path-suffix", "${HOME}-backup", true], ["literal-dollar", "cost$5", true],
  ["empty", "", true], ["longest-name", "$HOME_BACKUP/a", true],
  ["operator", "${HOME:-/tmp}", false], ["second-variable", "$HOME/$OTHER", false],
  ["substitution", "$(pwd)", false], ["backtick", "$HOME/`pwd`", false],
  ["unclosed", "${HOME", false], ["special-name", "$?", false],
  ["long-name", "$" + "H".repeat(129), false],
  ["equivalent", ["$HOME/a", "${HOME}/a"], false, true],
]) {
  vector(`expression-${name}`, valid, (_c, r) => {
    r.match.arguments.remainder.each = { oneOf: Array.isArray(expression) ? expression : [expression] };
  }, schemaValid);
}
for (const arm of ["exact", "within", "outside", "glob"]) {
  for (const [name, root, valid, schemaValid = valid] of [
    ["symbolic", "$HOME/config", true], ["bare-symbolic", "${HOME}", true],
    ["absolute", "/tmp/*/task.?", true], ["root", "/", true],
    ["unicode", "$HOME/配置", true], ["slash", "/tmp/", true],
    ["relative", "tmp/*", false], ["dot", "$HOME/./a", false],
    ["parent", "/tmp/*/../a", false], ["doubled", "$HOME//a", false],
    ["not-path", "${HOME}-backup", false],
    ["boundary", "/" + "a".repeat(4095), true],
    ["overflow", "/" + "a".repeat(4096), false],
    ["byte-overflow", "/" + "é".repeat(2048), false, true],
  ]) {
    vector(`path-${arm}-${name}`, valid, (_c, r) => {
      r.match.arguments.remainder.each = { path: { [arm]: root } };
      if (valid)
        r.match.paths.all[0] = { coordinate: r.match.paths.all[0].coordinate, [arm]: root };
    }, schemaValid);
    if (!valid) {
      vector(`path-policy-${arm}-${name}`, false, (_c, r) => {
        r.match.paths.all[0] = { coordinate: r.match.paths.all[0].coordinate, [arm]: root };
      }, schemaValid);
    }
  }
}
vector("mixed-glob-path", false, (_c, r) => {
  r.match.arguments.remainder.each = { path: { glob: "/tmp/*", within: "/tmp" } };
});
vector("mixed-glob-coverage", false, (_c, r) => { r.match.paths.all[0].glob = "$HOME/*"; });
vector("glob-null", false, (_c, r) => { r.match.arguments.remainder.each = { path: { glob: null } }; });
emit(prefix + "manifest.json", { fixtures });
console.log(`${check ? "Verified" : "Generated"} ${files} v4 artifacts`);
