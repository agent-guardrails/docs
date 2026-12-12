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
schema.$comment = "Bounded symbolic expressions, anchored path glob, whole-list exact, and positional anyNot. Historical v3 is not an active evaluation mode.";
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
d.PositionalCoordinate.properties.index.maximum = 4294967295;
d.PositionalCoordinate.description = "Zero-based positional index after option parsing; remainder:true selects the inclusive suffix. An out-of-range index selects nothing.";
d.ArgumentValueTest = {
  type: "object", required: ["coordinate", "value"], additionalProperties: false,
  properties: {
    coordinate: { $ref: "#/$defs/PositionalCoordinate" },
    value: { $ref: "#/$defs/TokenSelector" },
  },
};
d.ArgumentsMatcher.properties.anyNot = {
  $ref: "#/$defs/ArgumentValueTest",
  description: "At least one selected positional value fails the selector. Empty selection is no-match; negation preserves unknown. Ordinary predicates only, never allow coverage.",
};
d.ArgvMatcher = {
  type: "object", required: ["exact"], additionalProperties: false,
  properties: { exact: { type: "array", items: { type: "string" } } },
  description: "Allow-only additional constraint: exact decoded literal argv after the head, in original order including --. Supplies no dimensional coverage.",
};
d.AllowMatch.properties.argv = { $ref: "#/$defs/ArgvMatcher" };
d.InvocationMode = { enum: ["bash-noexec-v1"] };
d.Profile.properties.invocationMode = {
  $ref: "#/$defs/InvocationMode",
  description: "Explicit Bash noexec recognition. Semantic validation requires only Bash executable spellings and a zero-arity -n alias. Qualifying noexec allows also require argv.exact.",
};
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

// Each vector uses the ordinary matcher entry point, not allow coverage.
function anyNotVector(name, valid, mutate, schemaValid = valid) {
  vector(`arguments-any-not-${name}`, valid, (c, r) => {
    r.id = "restriction";
    r.action = "deny";
    r.message = "A selected argument fails the required value selector.";
    delete r.expansions;
    r.match = { arguments: {
      anyNot: { coordinate: { index: 1, remainder: true }, value: { regex: "/(?:.|\\n)*" } },
    } };
    mutate(c, r, r.match.arguments.anyNot);
  }, schemaValid);
}
anyNotVector("suffix", true, () => {});
anyNotVector("single", true, (_c, _r, t) => { t.coordinate = { index: 0 }; });
anyNotVector("explicit-single", true, (_c, _r, t) => { t.coordinate.remainder = false; });
anyNotVector("max-index", true, (_c, _r, t) => { t.coordinate.index = 4294967295; });
anyNotVector("ask", true, (_c, r) => { r.action = "ask"; });
anyNotVector("hint", true, (c, r) => {
  c.profiles[0].fallbackHints = [{ id: "hint", message: r.message, match: r.match }];
  c.profiles[0].rules = [];
});
anyNotVector("conjunctive-prefix", true, (_c, r) => { r.match.arguments.prefix = ["pattern"]; });
anyNotVector("conjunctive-exact", true, (_c, r) => { r.match.arguments.exact = ["pattern", "relative"]; });
anyNotVector("conjunctive-contains", true, (_c, r) => { r.match.arguments.containsAny = ["relative*"]; });
for (const [name, value] of [
  ["any", { any: true }], ["one-of", { oneOf: ["literal", "$HOME/a"] }],
  ["path", { path: { within: "/work" } }], ["path-glob", { path: { glob: "$HOME/*" } }],
]) anyNotVector(name, true, (_c, _r, t) => { t.value = value; });
for (const [name, coordinate] of [
  ["missing-index", {}], ["negative-index", { index: -1 }],
  ["fractional-index", { index: 0.5 }], ["overflow-index", { index: 4294967296 }],
  ["string-index", { index: "1" }], ["null-index", { index: null }],
  ["null-remainder", { index: 0, remainder: null }],
  ["unknown-coordinate", { index: 0, end: 2 }],
]) anyNotVector(name, false, (_c, _r, t) => { t.coordinate = coordinate; });
for (const field of ["coordinate", "value"]) {
  anyNotVector(`missing-${field}`, false, (_c, _r, t) => { delete t[field]; });
  anyNotVector(`null-${field}`, false, (_c, _r, t) => { t[field] = null; });
}
for (const [name, value, schemaValid = false] of [
  ["empty-selector", {}], ["null-regex", { regex: null }],
  ["mixed-selector", { any: true, regex: ".*" }],
  ["false-any", { any: false }], ["empty-one-of", { oneOf: [] }],
  ["duplicate-one-of", { oneOf: ["x", "x"] }],
  ["invalid-expression", { oneOf: ["$HOME/$OTHER"] }],
  ["relative-path", { path: { within: "relative" } }],
  ["lookaround", { regex: "(?!/).*" }],
  ["invalid-regex", { regex: "[" }, true],
]) anyNotVector(name, false, (_c, _r, t) => { t.value = value; }, schemaValid);
anyNotVector("null", false, (_c, r) => { r.match.arguments.anyNot = null; });
anyNotVector("unknown-field", false, (_c, _r, t) => { t.quantifier = "any"; });
anyNotVector("ordinary-remainder", false, (_c, r) => {
  r.match.arguments.remainder = { each: { any: true } };
});
anyNotVector("exact-and-prefix", false, (_c, r) => {
  r.match.arguments.exact = [];
  r.match.arguments.prefix = [];
}, true);
vector("arguments-any-not-on-allow", false, (_c, r) => {
  r.match.arguments.anyNot = { coordinate: { index: 0 }, value: { regex: ".*" } };
});
for (const [name, exact] of [
  ["empty", []],
  ["ordered", ["-v", "--", "name"]],
  ["literal", ["", "cost$5", "*", "name with spaces"]],
  ["repeated", ["-v", "-v", "name"]],
]) {
  vector(`argv-${name}`, true, (_c, r) => { r.match.argv = { exact }; });
}
for (const [name, argv] of [
  ["null", null],
  ["missing-exact", {}],
  ["null-exact", { exact: null }],
  ["non-string", { exact: [1] }],
  ["prefix", { prefix: ["-v"] }],
  ["unknown-key", { exact: [], extra: true }],
]) {
  vector(`argv-${name}`, false, (_c, r) => { r.match.argv = argv; });
}
for (const action of ["ask", "deny"]) {
  vector(`argv-${action}`, false, (_c, r) => {
    r.action = action;
    delete r.expansions;
    r.match = { argv: { exact: ["-v", "name"] } };
  });
}
vector("argv-hint", false, c => {
  c.profiles[0].fallbackHints = [
    { id: "hint", message: "Use lookup mode.", match: { argv: { exact: ["-v", "name"] } } },
  ];
});
vector("argv-incomplete-coverage", false, (_c, r) => {
  r.match = { argv: { exact: ["-v", "name"] } };
});
function bashNoexec(c, r, delimiter = false) {
  const p = c.profiles[0];
  p.id = "bash";
  p.executables = ["bash", "/bin/bash"];
  p.invocationMode = "bash-noexec-v1";
  p.options = { noexec: { aliases: ["-n"], arity: 0 } };
  p.pathSources = [];
  delete r.expansions;
  r.match = {
    classification: "complete",
    argv: { exact: delimiter ? ["-n", "--", "script.sh"] : ["-n", "script.sh"] },
    arguments: { exact: ["script.sh"] },
    options: { allowed: [{ option: "noexec", required: true, repeatable: false }] },
    environment: { none: true }, paths: { none: true },
    facts: { none: true }, nestedParts: { none: true },
  };
}
vector("bash-noexec", true, bashNoexec);
vector("bash-noexec-delimiter", true, (c, r) => bashNoexec(c, r, true));
vector("bash-noexec-legacy-allow", true, (c, r) => {
  bashNoexec(c, r);
  delete r.match.argv; // Valid config; it cannot grant newly recognized noexec invocations.
});
for (const [name, mode] of [["null", null], ["unknown", "bash-noexec-v2"]]) {
  vector(`invocation-mode-${name}`, false, (c, r) => {
    bashNoexec(c, r);
    c.profiles[0].invocationMode = mode;
  });
}
for (const [name, mutate] of [
  ["non-bash", p => { p.executables = ["sh"]; }],
  ["missing-noexec", p => { p.options.noexec.aliases = ["--noexec"]; }],
  ["value-noexec", p => { p.options.noexec.arity = 1; }],
]) {
  vector(`invocation-mode-${name}`, false, (c, r) => {
    bashNoexec(c, r);
    mutate(c.profiles[0]);
    // Keep unrelated rule coverage valid so only profile-mode semantics fail.
    c.profiles[0].rules = [];
  }, true);
}
emit(prefix + "manifest.json", { fixtures });
console.log(`${check ? "Verified" : "Generated"} ${files} v4 artifacts`);
