#!/usr/bin/env node
// The verdict v3 schema is maintained directly; this generator owns only fixture JSON.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const check = process.argv.includes("--check");
const mirrors = process.argv.filter(a => a.startsWith("--mirror="))
  .map(a => path.resolve(a.slice("--mirror=".length)));
const protocol = "shell-warden.verdict.v3";
const fixtureRoot = path.join(root, "schemas/fixtures", protocol);
const artifacts = new Map();
const fixtures = [];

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

function command(verdict, classification, {
  index = 0, ruleId, match = classification === "static" ? "argv" : "raw", facts,
} = {}) {
  return { index, verdict, ruleId, classification, match, facts };
}

function envelope(invocation, verdict, commands, message) {
  return { protocol, result: { invocationId: `fixture:${invocation}`, verdict, message, commands } };
}

function fullDiagnostics(evidence, reasons, {
  selectedProfiles = ["base"], matched = [], qualified = [], rejected = [], votes = [], extra = {},
} = {}) {
  return { evidence, reasons, selectedProfiles, matched, qualified, rejected, votes, ...extra, uncertain: [] };
}

function truncatedDiagnostics(evidence, reasons) {
  return { evidence, reasons, diagnostics: "truncated-after-decision" };
}

function vector(name, valid, value, {
  expectedInvocationId = value.result.invocationId, positionalIndexes = [0],
} = {}) {
  const relative = `${valid ? "valid" : "invalid"}/${name}.json`;
  emit(relative, value);
  fixtures.push({ path: relative, valid, expectedInvocationId, positionalIndexes });
}

function response(name, valid, commands, {
  invocation = name, expectedInvocation = invocation, verdict = commands[0].verdict, message, positionalIndexes,
} = {}) {
  vector(name, valid, envelope(invocation, verdict, commands, message), {
    expectedInvocationId: `fixture:${expectedInvocation}`, positionalIndexes,
  });
}

const invalidAsk = command("ask", "invalid");
const opaqueAsk = command("ask", "opaque");
const deniedMessage = "Denied by policy.";
const completenessRequired = "allow-evidence-not-complete";
const unsupportedSyntax = "unsupported-syntax";
const unknownOption = "unknown-option";

// Verdict shape and classification.
for (const [name, invalidCommand] of [
  ["invalid-allow", command("allow", "invalid")],
  ["missing-classification", command("ask", undefined)],
  ["missing-match", { ...invalidAsk, match: undefined }],
  ["opaque-argv", command("ask", "opaque", { match: "argv" })],
  ["static-raw", command("ask", "static", { match: "raw" })],
  ["unknown-classification", command("ask", "partial")],
  ["unknown-match", command("ask", "opaque", { match: "unknown" })],
]) {
  response(name, false, [invalidCommand]);
}
response("malformed-classification-type", false, [command("ask", 2)], { invocation: "malformed-classification" });
response("opaque-raw-allow", false, [command("allow", "opaque")], { invocation: "opaque-allow" });
response("missing-aggregate-deny-message", false, [command("deny", "static", { ruleId: "policy/deny" })]);
response("missing-deny-rule-id", false, [command("deny", "static")], { message: deniedMessage });
response("deny-message-maximum-non-bmp-scalars", true,
  [command("deny", "static", { ruleId: "policy/deny" })], { message: "😀".repeat(512) });
response("deny-message-over-maximum-non-bmp-scalars", false,
  [command("deny", "static", { ruleId: "policy/deny" })], { message: "😀".repeat(513) });
response("foreign-invocation-id", false, [opaqueAsk], {
  invocation: "foreign-invocation", expectedInvocation: "expected-invocation",
});
vector("non-string-protocol", false, { ...envelope("non-string-protocol", "ask", [opaqueAsk]), protocol: 2 });
vector("unknown-protocol", false, { ...envelope("unknown-protocol", "ask", [invalidAsk]), protocol: "shell-warden.verdict.v4" });
const flatResponse = envelope("v1-flat-response-rejected", "allow", [
  command("allow", "static", {
    ruleId: "hook/allow", facts: completeVote("allow", "hook/allow"),
  }),
]).result;
delete flatResponse.commands[0].facts.uncertain;
vector("v1-flat-response-rejected", false, flatResponse, {
  expectedInvocationId: "fixture:v1-flat-response-rejected",
});

// Compare the declared aggregate and command positions with the expected invocation.
const staticEcho = command("allow", "static", { index: 1, ruleId: "base/echo" });
response("invalid-ask-plus-static-allow", true, [invalidAsk, staticEcho], {
  invocation: "mixed-ask", positionalIndexes: [0, 1],
});
response("inconsistent-aggregate", false, [invalidAsk, staticEcho], {
  invocation: "bad-aggregate", verdict: "allow", positionalIndexes: [0, 1],
});
for (const [name, commandIndexes, positionalIndexes] of [
  ["duplicate-command-index", [0], [0, 1]],
  ["missing-command-index", [1], [0, 1, 2]],
  ["non-contiguous-command-index", [2, 3], [0, 1, 2]],
  ["out-of-range-command-index", [2], [0, 1]],
]) {
  response(name, false, [opaqueAsk, ...commandIndexes.map(index => command("allow", "static", { index }))], {
    positionalIndexes,
  });
}

// Evidence anchors and diagnostic shape, including compressed diagnostics.
const coverageReasons = [
  "option-not-allowed", "option-not-repeatable", "option-value-position-uncovered",
  "option-value-uncovered", "redirect-policy-uncovered",
];
for (const [evidence, classification, reasons] of [
  ["complete", "static", ["allow-coverage-missing", "complete", ...coverageReasons, "remainder-uncovered"]],
  ["invalid", "invalid", ["allow-coverage-missing", completenessRequired, ...coverageReasons, unsupportedSyntax]],
  ["opaque", "opaque", ["allow-coverage-missing", completenessRequired, "opaque-expansion", ...coverageReasons]],
]) {
  response(`truncated-${evidence}-anchor`, true, [
    command("ask", classification, { facts: truncatedDiagnostics(evidence, reasons) }),
  ]);
}
response("invalid-raw-deny", true, [command("deny", "invalid", {
  ruleId: "vcs/no-force", facts: truncatedDiagnostics("invalid", [unknownOption]),
})], { invocation: "invalid-deny", message: "The option is denied by policy." });
response("opaque-complete-reason", true, [command("ask", "opaque", {
  facts: fullDiagnostics("opaque", ["complete", "opaque-expansion"]),
})]);
response("opaque-raw-ask", true, [command("ask", "opaque", {
  facts: fullDiagnostics("opaque", ["opaque-expansion"], { selectedProfiles: ["echo"] }),
})], { invocation: "opaque-ask", message: "Confirmation is required for opaque input." });
response("invalid-raw-ask", true, [command("ask", "invalid", {
  facts: fullDiagnostics("invalid", [completenessRequired, unknownOption], {
    selectedProfiles: ["git"], matched: ["vcs/status"],
    rejected: [{ ruleId: "vcs/status", reasons: [completenessRequired] }],
  }),
})], { invocation: "invalid-ask" });
response("arbitrary-diagnostic-property", false, [command("ask", "invalid", {
  facts: fullDiagnostics("invalid", [unsupportedSyntax], {
    selectedProfiles: [], extra: { parserError: "library-specific parser text" },
  }),
})], { invocation: "arbitrary-diagnostic" });
response("facts-evidence-inconsistent", false, [command("ask", "invalid", {
  facts: truncatedDiagnostics("opaque", ["opaque-expansion"]),
})], { invocation: "bad-evidence" });
for (const [name, classification, evidence, reasons] of [
  ["invalid-evidence-complete-only", "invalid", "invalid", ["complete"]],
  ["truncated-static-unknown-option", "static", "complete", [unknownOption]],
]) {
  response(name, false, [command("ask", classification, { facts: truncatedDiagnostics(evidence, reasons) })]);
}
response("static-structural-reason", false, [command("ask", "static", {
  facts: fullDiagnostics("complete", [unknownOption]),
})]);

// Votes, qualifications and winning-rule attribution.
function completeVote(action, ruleId, selectedProfiles) {
  return fullDiagnostics("complete", ["complete"], {
    selectedProfiles, matched: [ruleId], qualified: action === "allow" ? [ruleId] : [], votes: [`${action}:${ruleId}`],
  });
}

const echoRule = "Base_Profile:echo#1";
response("static-argv-allow", true, [command("allow", "static", {
  ruleId: echoRule, facts: completeVote("allow", echoRule, ["echo"]),
})], { invocation: "static-allow", message: "Allowed by the selected profile." });
response("ask-only-allow-votes", true, [command("ask", "static", {
  facts: completeVote("allow", "policy/allow"),
})]);
response("invalid-raw-ask-emitted-ask-vote", true, [command("ask", "invalid", {
  ruleId: "policy/invalid-ask",
  facts: fullDiagnostics("invalid", [unknownOption], {
    matched: ["policy/invalid-ask"], votes: ["ask:policy/invalid-ask"],
  }),
})]);
response("contradictory-allow-deny-vote", false, [command("allow", "static", {
  ruleId: "policy/deny", facts: completeVote("deny", "policy/deny"),
})]);
response("ask-rule-id-without-ask-vote", false, [command("ask", "static", {
  ruleId: "policy/ask", facts: fullDiagnostics("complete", ["complete"]),
})]);
response("static-allow-without-allow-vote", false, [command("allow", "static", {
  facts: fullDiagnostics("complete", ["complete"]),
})]);
const tiedVotes = action => fullDiagnostics("complete", ["complete"], {
  matched: ["policy/a", "policy/z"], votes: [`${action}:policy/z`, `${action}:policy/a`],
});
response("ask-emitted-vote", true, [command("ask", "static", {
  ruleId: "policy/a", facts: tiedVotes("ask"),
})]);
response("rule-id-not-winning-vote", false, [command("deny", "static", {
  ruleId: "policy/z", facts: tiedVotes("deny"),
})], { message: deniedMessage });
// UTF-8 byte order reverses JavaScript's UTF-16 ordering for this pair.
const orderedRuleIds = ["policy/\uE000", "policy/\u{10000}"];
response("utf8-rule-id-order", true, [command("allow", "static", {
  ruleId: orderedRuleIds[0],
  facts: fullDiagnostics("complete", ["complete"], {
    matched: orderedRuleIds, qualified: orderedRuleIds, votes: [...orderedRuleIds].reverse().map(id => `allow:${id}`),
  }),
})]);

// Parameter evidence and predicate uncertainty.
function parameterVector(name, valid, mutate) {
  const c = command("allow", "parameter", {
    ruleId: "allow", match: "expression",
    facts: fullDiagnostics("parameter", ["parameter-expansion"], {
      selectedProfiles: ["ls"], matched: ["allow"], qualified: ["allow"], votes: ["allow:allow"],
    }),
  });
  const value = envelope("parameter", "allow", [c]);
  mutate(value, c);
  vector(name, valid, value);
}
parameterVector("parameter-allow", true, () => {});
parameterVector("parameter-allow-other-rejected", true, (_e, c) => {
  c.facts.matched.push("other");
  c.facts.reasons.unshift("allow-coverage-missing");
  c.facts.rejected = [{ ruleId: "other", reasons: ["allow-coverage-missing"] }];
});
parameterVector("parameter-rejected-evidence-not-complete", false, (_e, c) => {
  c.facts.matched.push("other");
  c.facts.rejected = [{ ruleId: "other", reasons: ["allow-evidence-not-complete"] }];
});
parameterVector("parameter-rejected-coverage-not-aggregated", false, (_e, c) => {
  c.facts.matched.push("other");
  c.facts.rejected = [{ ruleId: "other", reasons: ["allow-coverage-missing"] }];
});
parameterVector("predicate-unknown-ask", true, (e, c) => {
  e.result.verdict = c.verdict = "ask"; delete c.ruleId;
  c.facts.reasons.push("predicate-unknown");
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["/parts/0/match/paths/any/0"] }];
});
parameterVector("predicate-unknown-truncated", true, (e, c) => {
  e.result.verdict = c.verdict = "ask"; delete c.ruleId;
  c.facts = { evidence: "parameter", reasons: ["parameter-expansion", "predicate-unknown"], diagnostics: "truncated-after-decision" };
});
// A literal invalid protocol value, not an input contract.
parameterVector("retired-v2", false, (e) => { e.protocol = "shell-warden.verdict.v2"; });
parameterVector("parameter-argv", false, (_e, c) => { c.match = "argv"; });
parameterVector("parameter-no-facts", false, (_e, c) => { delete c.facts; });
parameterVector("parameter-runtime-literal", false, (_e, c) => { c.facts.evidence = "complete"; c.facts.reasons = ["complete"]; });
parameterVector("parameter-allow-evidence-not-complete", false, (_e, c) => {
  c.facts.reasons.unshift("allow-evidence-not-complete");
});
parameterVector("parameter-allow-evidence-not-complete-truncated", false, (_e, c) => {
  c.facts = {
    evidence: "parameter", reasons: ["allow-evidence-not-complete", "parameter-expansion"],
    diagnostics: "truncated-after-decision",
  };
});
parameterVector("parameter-no-allow-vote", false, (_e, c) => { c.facts.votes = []; c.facts.qualified = []; });
parameterVector("unknown-allow", false, (_e, c) => {
  c.facts.reasons.push("predicate-unknown");
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["/parts/0/match/paths/any/0"] }];
});
parameterVector("unknown-no-attribution", false, (e, c) => { e.result.verdict = c.verdict = "ask"; delete c.ruleId; c.facts.reasons.push("predicate-unknown"); });
parameterVector("attribution-no-reason", false, (e, c) => {
  e.result.verdict = c.verdict = "ask"; delete c.ruleId;
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["/parts/0/match/paths/any/0"] }];
});
parameterVector("unknown-false-winning-rule", false, (e, c) => {
  e.result.verdict = c.verdict = "ask"; c.ruleId = "restriction";
  c.facts.reasons.push("predicate-unknown");
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["/parts/0/match/paths/any/0"] }];
});
parameterVector("unknown-invalid-coordinate", false, (e, c) => {
  e.result.verdict = c.verdict = "ask"; delete c.ruleId;
  c.facts.reasons.push("predicate-unknown");
  c.facts.uncertain = [{ ruleId: "restriction", predicates: ["not-a-predicate"] }];
});
parameterVector("missing-uncertain-field", false, (_e, c) => { delete c.facts.uncertain; });
parameterVector("null-facts", false, (_e, c) => { c.facts = null; });

fixtures.sort((a, b) => a.path.localeCompare(b.path, "en"));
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
console.log(`${check ? "Verified" : "Generated"} ${artifacts.size} verdict v3 artifacts; ${mirrors.length} fixture mirrors.`);
