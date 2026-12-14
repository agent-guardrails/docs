#!/usr/bin/env node
// Deterministic verdict v3 schema and fixtures from immutable verdict provenance.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const check = process.argv.includes("--check");
const mirrorArgs = process.argv.filter((a) => a.startsWith("--mirror="));
const mirrors = mirrorArgs.map((a) => path.resolve(a.slice("--mirror=".length)));
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
let files = 0;
function emit(relative, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n";
  const destination = path.join(root, relative);
  if (check) {
    if (!fs.existsSync(destination) || fs.readFileSync(destination, "utf8") !== text) {
      throw new Error(`generated artifact differs: ${relative}`);
    }
  } else {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, text);
  }
  files++;
  const verdictPrefix = "schemas/fixtures/shell-warden.verdict.v3/";
  if (relative.startsWith(verdictPrefix)) {
    const suffix = relative.slice(verdictPrefix.length);
    for (const mirror of mirrors) {
      const target = path.join(mirror, suffix);
      if (check) {
        if (fs.readFileSync(target, "utf8") !== text) throw new Error(`fixture mirror differs: ${target}`);
      } else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, text);
      }
    }
  }
}

const verdict = read("schemas/shell-warden.verdict.v2.schema.json");
verdict.$id = verdict.$id.replace(".v2.", ".v3.");
verdict.title = "Shell Warden verdict v3";
verdict.properties.protocol.const = "shell-warden.verdict.v3";
const v = verdict.definitions;
v.Reason.enum.push("parameter-expansion", "predicate-unknown");
v.Reasons.maxItems = 19;
v.UncertainPredicate = {
  type: "object", required: ["ruleId", "predicates"], additionalProperties: false,
  properties: {
    ruleId: { $ref: "#/definitions/RuleId" },
    predicates: {
      type: "array", minItems: 1, maxItems: 4096, uniqueItems: true,
      items: { type: "string", maxLength: 256, pattern: "^/parts/[0-9]+/match/(arguments|options|environment|redirects|paths|facts|nestedParts)(/[^\\s/]+)*$" },
    },
  },
};
v.FullDiagnostics.required.push("uncertain");
v.FullDiagnostics.properties.uncertain = {
  type: "array", maxItems: 4096, items: { $ref: "#/definitions/UncertainPredicate" },
};
v.FullDiagnostics.properties.evidence.enum.push("parameter");
v.TruncatedDiagnostics.properties.evidence.enum.push("parameter");
v.Command.properties.classification.enum.push("parameter");
v.Command.properties.match.enum.push("expression");
v.Command.allOf[0].oneOf.push({
  required: ["facts"],
  properties: { classification: { const: "parameter" }, match: { const: "expression" }, verdict: { enum: ["allow", "ask", "deny"] } },
});
v.Command.allOf.push({
  if: { required: ["classification"], properties: { classification: { const: "parameter" } } },
  then: { required: ["facts"], properties: { facts: { type: "object", properties: { evidence: { const: "parameter" } } } } },
});
v.Command.allOf.push({
  if: { required: ["facts"], properties: { facts: { type: "object", required: ["reasons"], properties: { reasons: { contains: { const: "predicate-unknown" } } } } } },
  then: { properties: { verdict: { enum: ["ask", "deny"] } } },
});
emit("schemas/shell-warden.verdict.v3.schema.json", verdict);

const historical = read("schemas/fixtures/shell-warden.verdict.v2/manifest.json");
const fixtures = [];
for (const entry of historical.fixtures) {
  const source = fs.readFileSync(path.join(root, "schemas/fixtures/shell-warden.verdict.v2", entry.path), "utf8");
  let value;
  try {
    value = JSON.parse(source);
    if (value.protocol === "shell-warden.verdict.v2") value.protocol = "shell-warden.verdict.v3";
    // A previously unknown future version stays unknown after the replacement.
    else if (value.protocol === "shell-warden.verdict.v3") value.protocol = "shell-warden.verdict.v4";
    for (const command of value.result?.commands ?? []) {
      const facts = command.facts;
      if (facts && typeof facts === "object" && !Array.isArray(facts) && "votes" in facts) facts.uncertain = [];
    }
  } catch {
    value = source.replaceAll("shell-warden.verdict.v2", "shell-warden.verdict.v3");
  }
  emit(`schemas/fixtures/shell-warden.verdict.v3/${entry.path}`, value);
  fixtures.push({
    path: entry.path, valid: entry.phase === "valid",
    expectedInvocationId: entry.expectedInvocationId, positionalIndexes: entry.positionalIndexes,
  });
}
const full = () => ({
  evidence: "parameter", reasons: ["parameter-expansion"], selectedProfiles: ["ls"],
  matched: ["allow"], qualified: ["allow"], rejected: [], votes: ["allow:allow"], uncertain: [],
});
const base = () => ({
  protocol: "shell-warden.verdict.v3",
  result: { invocationId: "fixture:parameter", verdict: "allow", commands: [
    { index: 0, verdict: "allow", ruleId: "allow", classification: "parameter", match: "expression", facts: full() },
  ] },
});
function vector(name, valid, mutate) {
  const value = base();
  mutate(value, value.result.commands[0]);
  const relative = `${valid ? "valid" : "invalid"}/${name}.json`;
  emit(`schemas/fixtures/shell-warden.verdict.v3/${relative}`, value);
  fixtures.push({ path: relative, valid, expectedInvocationId: "fixture:parameter", positionalIndexes: [0] });
}
vector("parameter-allow", true, () => {});
vector("parameter-allow-other-rejected", true, (_e, c) => {
  c.facts.matched.push("other");
  c.facts.reasons.unshift("allow-coverage-missing");
  c.facts.rejected = [{ ruleId: "other", reasons: ["allow-coverage-missing"] }];
});
vector("parameter-rejected-evidence-not-complete", false, (_e, c) => {
  c.facts.matched.push("other");
  c.facts.rejected = [{ ruleId: "other", reasons: ["allow-evidence-not-complete"] }];
});
vector("parameter-rejected-coverage-not-aggregated", false, (_e, c) => {
  c.facts.matched.push("other");
  c.facts.rejected = [{ ruleId: "other", reasons: ["allow-coverage-missing"] }];
});
vector("predicate-unknown-ask", true, (e, c) => {
  e.result.verdict = c.verdict = "ask"; delete c.ruleId;
  c.facts.reasons.push("predicate-unknown");
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["/parts/0/match/paths/any/0"] }];
});
vector("predicate-unknown-truncated", true, (e, c) => {
  e.result.verdict = c.verdict = "ask"; delete c.ruleId;
  c.facts = { evidence: "parameter", reasons: ["parameter-expansion", "predicate-unknown"], diagnostics: "truncated-after-decision" };
});
vector("retired-v2", false, (e) => { e.protocol = "shell-warden.verdict.v2"; });
vector("parameter-argv", false, (_e, c) => { c.match = "argv"; });
vector("parameter-no-facts", false, (_e, c) => { delete c.facts; });
vector("parameter-runtime-literal", false, (_e, c) => { c.facts.evidence = "complete"; c.facts.reasons = ["complete"]; });
vector("parameter-allow-evidence-not-complete", false, (_e, c) => {
  c.facts.reasons.unshift("allow-evidence-not-complete");
});
vector("parameter-allow-evidence-not-complete-truncated", false, (_e, c) => {
  c.facts = {
    evidence: "parameter", reasons: ["allow-evidence-not-complete", "parameter-expansion"],
    diagnostics: "truncated-after-decision",
  };
});
vector("parameter-no-allow-vote", false, (_e, c) => { c.facts.votes = []; c.facts.qualified = []; });
vector("unknown-allow", false, (_e, c) => {
  c.facts.reasons.push("predicate-unknown");
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["/parts/0/match/paths/any/0"] }];
});
vector("unknown-no-attribution", false, (e, c) => { e.result.verdict = c.verdict = "ask"; delete c.ruleId; c.facts.reasons.push("predicate-unknown"); });
vector("attribution-no-reason", false, (e, c) => {
  e.result.verdict = c.verdict = "ask"; delete c.ruleId;
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["/parts/0/match/paths/any/0"] }];
});
vector("unknown-false-winning-rule", false, (e, c) => {
  e.result.verdict = c.verdict = "ask"; c.ruleId = "restriction";
  c.facts.reasons.push("predicate-unknown");
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["/parts/0/match/paths/any/0"] }];
});
vector("unknown-invalid-coordinate", false, (e, c) => {
  e.result.verdict = c.verdict = "ask"; delete c.ruleId;
  c.facts.reasons.push("predicate-unknown");
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["not-a-predicate"] }];
});
vector("missing-uncertain-field", false, (_e, c) => { delete c.facts.uncertain; });
vector("null-facts", false, (_e, c) => { c.facts = null; });
fixtures.sort((a, b) => a.path.localeCompare(b.path, "en"));
emit("schemas/fixtures/shell-warden.verdict.v3/manifest.json", { fixtures });
console.log(`${check ? "Verified" : "Generated"} ${files} verdict v3 artifacts; ${mirrors.length} fixture mirrors.`);
