#!/usr/bin/env node
// The v4 schema is maintained directly; this generator owns only fixture JSON.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const check = process.argv.includes("--check");
const mirrors = process.argv.filter(a => a.startsWith("--config-mirror="))
  .map(a => path.resolve(a.slice("--config-mirror=".length)));
const fixtureRoot = path.join(root, "schemas/fixtures/shell-warden.config.v4");
const artifacts = new Map();
function emit(relative, value) {
  if (artifacts.has(relative)) throw new Error(`duplicate fixture recipe: ${relative}`);
  artifacts.set(relative, JSON.stringify(value, null, 2) + "\n");
}

function assertNoExtraJson(directory, relative = "") {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const name = relative + entry.name;
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      assertNoExtraJson(target, `${name}/`);
    } else if (name.endsWith(".json") && !artifacts.has(name)) {
      throw new Error(`unexpected fixture JSON: ${target}`);
    }
  }
}

const base = {
  version: 4,
  defaults: { action: "ask", redirectPolicy: "none" },
  redirectPolicies: { none: { redirects: { none: true }, paths: { none: true } } },
  profiles: [{
    id: "ls", executables: ["ls"], options: {}, analyzer: "generic-v1",
    pathSources: [{ argument: { index: 0, remainder: true } }],
    rules: [{
      id: "allow", action: "allow", expansions: { arguments: ["HOME"] },
      match: {
        arguments: { prefix: [], remainder: { each: { any: true } } },
        options: { none: true }, environment: { none: true },
        paths: { all: [{ coordinate: { argument: { index: 0, remainder: true } }, any: true }] },
        facts: { none: true }, nestedParts: { none: true },
      },
    }],
  }],
};
const fixtures = [];
function vector(name, valid, mutate, schemaValid = valid) {
  const value = structuredClone(base);
  mutate(value, value.profiles[0].rules[0]);
  const relative = `${valid ? "valid" : "invalid"}/${name}.json`;
  emit(relative, value);
  fixtures.push({
    path: relative, valid,
    ...(schemaValid !== valid ? { schemaValid } : {}),
    ...(valid && value.preChecks?.length ? { validateOnly: true } : {}),
  });
}

const preCheck = {
  id: "search-scope", command: ["/trusted/check"], timeoutMs: 500,
  message: "Required scope check did not pass.",
};
vector("prechecks-empty", true, c => { c.preChecks = []; });
vector("prechecks-count-and-time-boundary", true, c => {
  c.preChecks = Array.from({ length: 8 }, (_, i) => ({ ...preCheck, id: `check-${i}`, timeoutMs: 250 }));
});
for (const [name, valid, mutate, schemaValid = valid] of [
  ["direct", true, () => {}],
  ["argv-boundary", true, p => { p.command = ["/trusted/check", ...Array(31).fill("")]; }],
  ["argv-over-bound", false, p => { p.command = ["/trusted/check", ...Array(32).fill("")]; }],
  ["empty-command", false, p => { p.command = []; }],
  ["relative-executable", false, p => { p.command = ["check"]; }],
  ["nul-argument", false, p => { p.command.push("\u0000"); }],
  ["nul-executable", false, p => { p.command = ["/trusted/\u0000check"]; }],
  ["id-boundary", true, p => { p.id = "a".repeat(64); }],
  ["id-over-bound", false, p => { p.id = "a".repeat(65); }],
  ["id-leading-punctuation", false, p => { p.id = "-check"; }],
  ["message-boundary", true, p => { p.message = "界".repeat(512); }],
  ["message-over-bound", false, p => { p.message = "界".repeat(513); }],
  ["empty-message", false, p => { p.message = ""; }],
  ["deadline-minimum", true, p => { p.timeoutMs = 100; }],
  ["deadline-maximum", true, p => { p.timeoutMs = 1000; }],
  ["deadline-below-minimum", false, p => { p.timeoutMs = 99; }],
  ["deadline-over-maximum", false, p => { p.timeoutMs = 1001; }],
  ["fractional-deadline", false, p => { p.timeoutMs = 500.5; }],
  ["missing-deadline", false, p => { delete p.timeoutMs; }],
  ["unknown-allow-authority", false, p => { p.onError = "allow"; }],
]) {
  vector(`precheck-${name}`, valid, c => {
    const entry = structuredClone(preCheck);
    mutate(entry);
    c.preChecks = [entry];
  }, schemaValid);
}
vector("prechecks-null", false, c => { c.preChecks = null; });
vector("precheck-defaults-array", false, c => {
  c.defaults = ["ask", "Fallback.", "none"];
  c.preChecks = [preCheck];
});
vector("precheck-missing-profile-options", false, c => {
  delete c.profiles[0].options;
  c.preChecks = [preCheck];
});
vector("precheck-profile-id-whitespace", false, c => {
  c.profiles[0].id = "with space";
  c.preChecks = [preCheck];
});
vector("prechecks-count-over-bound", false, c => {
  c.preChecks = Array.from({ length: 9 }, (_, i) => ({ ...preCheck, id: `check-${i}`, timeoutMs: 100 }));
});
vector("prechecks-duplicate-id", false, c => { c.preChecks = [preCheck, preCheck]; }, true);
vector("prechecks-total-deadline-over-bound", false, c => {
  c.preChecks = Array.from({ length: 3 }, (_, i) => ({ ...preCheck, id: `check-${i}`, timeoutMs: 667 }));
}, true);

vector("argument-home", true, () => {});
vector("empty-contexts", true, (_c, r) => { r.expansions = { arguments: [], optionValues: [], redirectTargets: [], assignmentValues: [] }; });
vector("no-grant", true, (_c, r) => { delete r.expansions; });
vector("independent-contexts", true, (_c, r) => { r.expansions = { arguments: ["HOME"], optionValues: ["CONFIG"], redirectTargets: ["TMPDIR"], assignmentValues: ["CACHE", "_HOME2"] }; });
vector("option-value-home", true, (c, r) => {
  c.profiles[0].pathSources = [];
  c.profiles[0].options = { config: { aliases: ["--config", "-c"], arity: 1, inline: true } };
  r.expansions = { optionValues: ["HOME"] };
  r.match.arguments = { exact: ["list"] };
  r.match.options = { allowed: [{ option: "config", required: true, repeatable: false, values: { each: { any: true } } }] };
  r.match.paths = { none: true };
});
vector("option-value-boundary", true, (_c, r) => { r.expansions = { optionValues: Array.from({ length: 64 }, (_, i) => `VAR_${i}`) }; });
for (const [name, value] of [
  ["null", null], ["wrong-type", "HOME"], ["duplicate", ["HOME", "HOME"]],
  ["wildcard", ["H*"]], ["name-over-bound", ["H".repeat(129)]],
  ["count-over-bound", Array.from({ length: 65 }, (_, i) => `VAR_${i}`)],
]) {
  vector(`option-value-${name}`, false, (_c, r) => { r.expansions = { optionValues: value }; });
}
for (const action of ["ask", "deny"]) {
  vector(`option-value-${action}`, false, (_c, r) => { r.action = action; r.expansions = { optionValues: [] }; });
}
vector("classifier-parameter", true, (_c, r) => { r.match.classification = "parameter"; });
vector("classifier-complete", true, (_c, r) => { r.match.classification = "complete"; });
vector("selector-count-boundary", true, (_c, r) => { r.expansions.arguments = Array.from({ length: 64 }, (_, i) => `VAR_${i}`); });
vector("unsupported-version", false, c => { c.version = 999; });
vector("duplicate-name", false, (_c, r) => { r.expansions.arguments = ["HOME", "HOME"]; });
vector("wildcard", false, (_c, r) => { r.expansions.arguments = ["H*"]; });
vector("non-identifier", false, (_c, r) => { r.expansions.arguments = ["2HOME"]; });
vector("unicode-identifier", false, (_c, r) => { r.expansions.arguments = ["HÖME"]; });
vector("name-over-bound", false, (_c, r) => { r.expansions.arguments = ["H".repeat(129)]; });
vector("selector-over-bound", false, (_c, r) => { r.expansions.arguments = Array.from({ length: 65 }, (_, i) => `VAR_${i}`); });
vector("configured-runtime-value", false, (_c, r) => { r.expansions.arguments = { HOME: "/home/example" }; });
vector("unknown-context", false, (_c, r) => { r.expansions.environment = ["HOME"]; });
vector("null-grants", false, (_c, r) => { r.expansions = null; });
vector("null-classification", false, (_c, r) => { r.match.classification = null; });
vector("ask-grant", false, (_c, r) => { r.action = "ask"; });
vector("deny-grant", false, (_c, r) => { r.action = "deny"; });
vector("path-any-false", false, (_c, r) => { r.match.paths.all[0].any = false; });
vector("mixed-path-selectors", false, (_c, r) => { r.match.paths.all[0].within = "/"; });
vector("null-path-any", false, (_c, r) => { r.match.paths.all[0].any = null; r.match.paths.all[0].within = "/"; });
for (const [name, operator, valid] of [
  ["write", ">", true], ["append", ">>", true], ["input", "<", false], ["fd", ">&", false],
]) {
  vector(`parameter-redirect-${name}`, valid, (c, r) => {
    c.redirectPolicies.io = {
      redirects: { all: [{ operator, sourceFd: "default", occurrence: "all", target: { kind: "parameterPath" } }] },
      paths: { all: [{ coordinate: { redirect: { operator, sourceFd: "default", occurrence: "all" } }, any: true }] },
    };
    r.expansions.redirectTargets = ["HOME"];
  });
}

// Semantic-only rejections stay schema-valid and are rejected by the checker.
for (const [name, executables, valid, schemaValid = valid, analyzer] of [
  ["same-name-paths", ["tool", "/opt/tool", "/home/user/tool"], true],
  ["paths-only", ["/opt/tool", "/home/user/tool"], true],
  ["node-alias-paths", ["node", "/opt/node", "/usr/bin/nodejs"], true],
  ["python-alias-paths", ["/opt/python", "/usr/bin/python3"], true],
  ["literal-unicode-spaces", ["工具", "/a b/工具"], true],
  ["literal-wildcards", ["*", "/opt/*"], true],
  ["literal-backslashes", ["c:\\tool", "/opt/c:\\tool"], true],
  ["absolute-sed", ["/opt/sed"], true, true, "sed-v1"],
  ["absolute-xargs", ["/opt/xargs"], true, true, "xargs-v1"],
  ["bare-export", ["export"], true, true, "export-v1"],
  ["empty-list", [], false],
  ["empty-spelling", [""], false],
  ["relative-head", ["./tool"], false],
  ["relative-directory", ["opt/tool"], false],
  ["root-only", ["/"], false],
  ["bare-dot", ["."], false],
  ["empty-component", ["/opt//tool"], false],
  ["dot-component", ["/opt/./tool"], false],
  ["parent-component", ["/opt/../tool"], false],
  ["trailing-slash", ["/opt/tool/"], false],
  ["ascii-control", ["to\u007fol"], false],
  ["terminal-newline", ["tool\n"], false],
  ["duplicate-spelling", ["tool", "tool"], false],
  ["unrelated-basenames", ["tool", "/opt/other"], false, true],
  ["union-alias-groups", ["node", "nodejs", "python", "python3"], false, true],
  ["incompatible-sed", ["tool"], false, true, "sed-v1"],
  ["incompatible-xargs", ["tool"], false, true, "xargs-v1"],
  ["incompatible-export", ["tool"], false, true, "export-v1"],
  ["path-export-generic", ["/opt/export"], false, true],
  ["path-export-specialized", ["export", "/opt/export"], false, true, "export-v1"],
  ["utf8-byte-boundary", ["é".repeat(2048)], true],
  ["utf8-byte-overflow", ["é".repeat(2048) + "a"], false, true],
]) {
  vector(`executable-${name}`, valid, c => {
    c.profiles = [{ id: "enrollment", executables, options: {}, analyzer: analyzer ?? "generic-v1", rules: [] }];
  }, schemaValid);
}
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
vector("bash-script", true, c => {
  c.profiles = [
    {
      id: "bash", executables: ["bash"], options: {},
      rules: [{
        id: "list-items", action: "allow",
        match: {
          arguments: { exact: ["/opt/tools/service-cli.sh", "list-items", "123"] },
          options: { none: true }, environment: { none: true },
          paths: { none: true }, facts: { none: true },
          nestedParts: { all: [{
            relation: "wrapper", occurrence: 1, profile: "service-cli",
            classification: "complete", verdict: "allow",
          }] },
        },
      }],
    },
    {
      id: "service-cli", executables: ["/opt/tools/service-cli.sh"], options: {},
      rules: [{
        id: "list-items", action: "allow",
        match: {
          arguments: { exact: ["list-items", "123"] },
          options: { none: true }, environment: { none: true },
          paths: { none: true }, facts: { none: true }, nestedParts: { none: true },
        },
      }],
    },
  ];
});
emit("manifest.json", { fixtures });
for (const directory of [fixtureRoot, ...mirrors]) {
  for (const [relative, text] of artifacts) {
    const target = path.join(directory, relative);
    if (check) {
      if (!fs.existsSync(target)) throw new Error(`missing generated artifact: ${target}`);
      if (fs.readFileSync(target, "utf8") !== text) throw new Error(`generated artifact differs: ${target}`);
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, text);
    }
  }
  if (check) assertNoExtraJson(directory);
}
console.log(`${check ? "Verified" : "Generated"} ${fixtures.length} v4 config vectors and their manifest; ${mirrors.length} fixture mirrors.`);
