# 10 — Testing Strategy

Version 4.5 · 2026-12-27 · Allow-rule check verification follows 14 and the requirements
below. Configuration v4 verification uses self-contained
draft-2020-12 schema fixtures, structural grammar checks, golden checker coverage,
profile-driven scenario/property tests, and the supported hook contract.
Executable-spelling verification is in §10.3.3 and
[12 — Contextual parameters](12-contextual-parameters.md). Bounded Bash execution
verification is in §10.3.4.

## 10.1 Suites

| Suite | What | Where | Needs OpenCode |
|---|---|---|---|
| Unit (checker) | analyzer fact catalogs (`analyzers`: `sed-v1` program forms, `export-v1` assignments, `xargs-v1` nested-command extraction), letter parse/validation (`letter`), wire shapes and classification mapping (`verdict`), regex + lexical path comparison (`matcher`) | `src/checker/{analyzers,letter,verdict,matcher}.rs` | no |
| Pipeline scenario matrix | `pipeline_tests`: the full evaluate() path per `06`/`07`/`08` — profile grammar, coverage proofs, redirect resolution (inherit/extend/replace), evidence states, wrapper/substitution/`xargs-v1` nesting, and the design's evaluation-scenario rows; the sed and xargs rows are scenario TEMPLATES whose surrounding profiles and rules are part of the test config (`tests/fixtures/sketch.jsonc` patterns) | `tests/pipeline_tests.rs` | no |
| Property invariants | reorder-invariance (`reorder_rules_options_policies_keeps_verdicts`) and monotonicity (`added_allow_cannot_lower_ask`) — 08 §8.6 MUSTs | `tests/pipeline_tests.rs` | no |
| Golden (checker CLI) | letter JSON in → verdict JSON out through the `shell-warden` binary, diffed against `expect` for every case | `tests/golden.rs` + `tests/golden/cases/*.json` | no |
| Config schema | complete configuration fixtures with explicit schema/loader outcomes; AJV 8.17.1 draft-2020-12 validation with coercion disabled | `schemas/fixtures/shell-warden.config.v4/` | no |
| Config semantic validation | cross-reference, catalog, option-arity/value-policy, duplicate canonical-ID, regex compilation, and cap checks that JSON Schema cannot express (06 §6.9) | `tests/` (via `load_str`) | no |
| Contract (hook) | hook vs a **mock checker** (scripted binary): spawn success/fail, timeout kill + grace, garbage/oversize/empty stdout, non-zero exits (incl. 2), schema-violating verdict, wrong `invocationId` echo, concurrency cap, tighten-only proof, cache TTL, deny budget | `tests/contract` (hook repo) | no |
| Integration | real OpenCode: allowlist scenario, deny with visible reason in native prompt, `onCheckerError: "deny"` drill (non-spawnable checker path), project-config-ignored warning | `tests/integration` (manual/CI with `opencode run`) | yes |

### Repeatable configuration contract

Repeatable explicit configuration (§6.1.1) MUST also have real checker-binary
tests for both argument orders; one-file/default-path compatibility; explicit
default suppression; profile/executable/default/bundle conflicts with source
paths; profile-local rule and hint IDs; canonical and symlink duplicates;
environment expansion; empty and invalid later inputs; aggregate byte and
profile/rule budgets; minimum evidence/diagnostic limits; independent reference
validation; and exit 2 with empty stdout on any configuration error.

### Ordered argv and opt-in Bash noexec

Configuration v4 tests MUST exercise the loader, evaluator and verdict validator:

- Allow both `bash -n [--] script.sh` and `command -v [--] name` with explicit
  narrow policies, including equivalent quoted/escaped operands.
- Prevent inherited permission for reordered operands, misplaced `--`, `+n`,
  clusters, repeated flags, extra operands, interactive forms and code execution.
- Retain unresolved operands, inherited assignments/redirects, malformed syntax
  and resource limits as barriers to a noexec allow.
- Keep independent coverage for assignments, redirects, paths, facts and children.
- Verify existing v4 behavior without opt-in, no new permission from existing allows
  under the enabled mode, complete-but-ask without a qualifying rule, and deny/ask
  dominance over the new allow.
- Verify explicit classification migration through restrictive and nested-part
  predicates; output MUST remain a valid verdict envelope.
- Reject null/malformed ordered constraints, unsupported placement, unknown mode,
  non-Bash enrollment, and missing or positive-arity `-n` declarations.
- Exercise `argv.byPosition` through the full loader/evaluator pipeline with
  multiple previously unseen operands under one unchanged policy. Cover spaces,
  escaped/quoted text, Unicode/newlines, relative/absolute paths, embedded `--`,
  and Bash `./-script` / `./+script`.
- Keep empty operands, stdin `-`, and decoded or quote-split `--` non-allow under
  the strict examples, including lookup with zero parsed positional arguments.
  Generic `any` slots still accept empty literals but MUST reject parameter
  evidence even when its expansion is independently granted.
- Distinguish literal substitution-looking text from live command/process
  substitutions and unresolved globs. Test `BASH_ENV` assignments, redirects,
  unsafe chain siblings, and complete-but-ask Bash delimiter invocations.
- Reject mixed argv arms, invalid slot types/selectors/regexes and duplicate keys;
  retain exact-form behavior, empty arrays and repeated positional selectors.
- Candidate unsafe shell strings MUST remain checker input, never commands run
  by tests. Runtime probes, if needed, MUST use bounded task-owned fixtures.

Canonical v4 schema fixtures, engine mirrors and the active grammar snapshot MUST
agree. Default policies remain unchanged.

### Restriction-only script checks

Configuration tests MUST cover omission, allow-only placement, exact limits and
limit excess, invalid fields or null, valid checks across assembled profiles,
and invalid later documents with no script side effects. Schema vectors MUST
accept omitted `onFailure`, explicit `"deny"` and explicit `"ask"`, and reject
null, `"allow"`, unknown strings and non-string values. Invalid `onFailure`
MUST be rejected before any check starts. Test rule ID and message length
limits with multibyte scalar values, reject explicit empty messages, and
reject U+0085 in rule IDs for each action. Rule IDs reused in separate profiles
MUST retain independent check results.

CLI tests MUST cover the exact two-field input, canonical order before static
comparison, reuse across parts, reevaluation for later commands, execution of
checks whose rules later prove uncovered, and skipping checks on overflow.
Check success MUST preserve ordinary coverage and uncertainty. On failure,
omitted and explicit deny MUST vote deny, and explicit ask MUST vote ask.
All failed outcomes listed in 14 §14.3 MUST use the selected action. Failure
votes MUST use the existing rule ID and leave a covered attempt matched but
unqualified without adding coverage reasons. Ordinary deny MUST beat a
check-induced ask, and a check-induced ask MUST beat a peer allow. Failed
coverage MUST still emit no vote.

Diagnostic tests MUST cover stdout as the primary nonzero-exit explanation,
the configured message and action-specific fallback for empty or unusable
output, ignored exit-zero output, stderr exclusion, 4096-byte capture and
512-scalar message boundaries, Unicode cutoffs and visible truncation.
JSON-looking stdout MUST have no decision authority. Infrastructure failures
MUST discard partial explanations.

macOS and Linux lifecycle verification MUST cover non-reading stdin, output
floods, direct-child timeout and reaping, shared budget exhaustion without a
spawn, and output pipes held by descendants.
Tests MUST NOT assume descendant-tree cleanup or cleanup after forced checker
death. Completion reports MUST distinguish tested platforms from unavailable
verification.

Real checker-to-hook integration MUST consume ordinary exit-zero verdicts.
An ask MUST leave the native prompt in place without replying or forwarding
the failure diagnostic. A deny MUST expose the script explanation or fallback
through the deny message and apply the ordinary rejection budget to the rule
ID.

## 10.2 Golden format

```jsonc
// tests/golden/cases/vcs-no-force-push.json
{
  "letter": { "version": 1,
              "invocation": { "id": "t1", "sessionID": "s1", "projectDir": "/repo" },
               "action": "shell",
              "commands": [{ "index": 0, "raw": "git push --force origin main", "cwd": "/repo" }] },
  "expect": { "protocol": "shell-warden.verdict.v3",
              "result": { "verdict": "deny", "message": "contains:forbidden",
                          "commands": [{ "index": 0, "ruleId": "git/deny-force-push" }] } }
}
```

The runner executes the built `shell-warden` binary with
`examples/configs/shell-warden.example.jsonc` (configuration v4) and letter-in →
verdict-out per case; the runner diffs actual vs `expect` (subset match; extra fields
ignored; an expected element carrying an `index` anchors to the actual element at that
position of the parent array; `expect.message` supports a `contains:` prefix for substring
assertions). Every rule in the example config MUST have at least one positive and one
negative case. Spawn latency is recorded per case (§10.6).

## 10.3 Required adversarial cases

| Case | Expected |
|---|---|
| `echo $(whoami)` against an allow rule for `echo *` | `ask` — `opaque` evidence cannot allow (I10/I12) |
| `git status --unknown-option` with no matching ordinary rule | bare `ask` without `ruleId` — invalid evidence establishes the ask floor and blocks allow (I12) |
| `git status --unknown-option` against a matching ordinary ask rule | `ask` with the deterministic emitted-ask `ruleId` — invalid evidence may match ordinary ask rules |
| `git log --oneline --oneline` where the option entry is `repeatable: false` | `ask` (`option-not-repeatable`) |
| `git log` where the option entry is `required: true` | `ask` (`required-option-missing`) |
| `git status > /tmp/other/x` vs a redirect policy rooted at `/tmp/reports` | `ask` (`redirect-policy-uncovered`) — a weaker non-redirect `paths` change never loosens it |
| `GIT_DIR=/tmp/x git status` vs `environment: { "none": true }` | `ask` (`allow-coverage-missing`) |
| `sed -i 's/a/b/' file` against a `sed-v1` profile whose rule denies fact `executionPrimitive: inPlace` | `deny` (analyzer emits the fact; the RULE emits the deny) |
| `xargs rm -rf /` with `xargs-v1` and a nested `rm` profile denying exact `["/"]` + its recursive-force option | `deny` via the `analyzer-command` nested part joining the lattice |
| `git status; git push --force` (chain in one raw) | split into parts; the `rm`-like deny part dominates the aggregate; parts recorded in `facts` diagnostics |
| `bash -c 'git push --force'` on twinned git rules | wrapper unwrapped (07 §7.2); same verdicts as the direct command |
| `BASH_ENV=/tmp/inject.sh bash -c 'approved'`, including inherited shell-prefix assignments through supported wrappers | opaque participating interpreter; aggregate never allows even if assignment string coverage matches |
| `env BASH_ENV=/tmp/inject.sh bash -c 'approved'` | opaque participating `env` parent; its utility assignment does not require Bash itself to be opaque; aggregate never allows even if assignment string coverage matches |
| `BASH_ENV=/tmp/inject.sh; bash -c 'approved'` | assignment-only segment remains participating; aggregate at least ask |
| `bash /approved/task.sh safe` with exact interpreter and file profiles | allow only with independent full coverage, including the parent's nested child; script content is never read |
| `bash /untrusted/task.sh -c approved` | the script path remains the child head; no command-string reinterpretation |
| Relative/dynamic script operand, startup flags, stdin mode, `bash -c approved ignored` | opaque parent; supported command-string children still emit restrictive votes |
| Quoted empty script argument | retained at its original position and included in exact coverage |
| Quoted/escaped digit immediately before a redirect | retained as a script argument; redirect uses the default FD; covered redirect policy cannot mask an uncovered argument |
| Wrapper redirects and repeated inherited prefix assignments | observations survive extraction with distinct one-based ordinals; uncovered items block allow; `env` utility assignments remain on an opaque parent |
| reorder profiles, rules, options, hints, or policy entries | verdicts unchanged (reorder-invariance property test, 08 §8.6) |
| add a matching allow where an ask already emits | still `ask` — an added allow cannot lower the lattice result |
| rules file with a non-`ask` `defaults.action` | config invalid, exit 2, checker degrades — never fail-open |
| configured `maxRequestCommands` > 128 | hook warns and clamps to 128; no degradation solely from configuration |
| request command count > effective `maxRequestCommands` / letter > 64 KiB | hook degrades locally, no spawn — I4 |
| hook receives verdict with foreign `invocationId` | degrade — I7 |
| hook receives a verdict with an unknown `match` value or mismatched command index | degrade — I7 |
| hook receives a flat v1 response | `onCheckerError`; v1 is not an active runtime contract |
| no emitted vote for a participating part | per-part default ask; command can be ask with only emitted allow votes |
| recognized full static/argv/allow has no emitted allow vote | degrade |
| present `ruleId` is not the UTF-8-byte-order smallest emitted vote matching the command verdict, or default ask has no emitted ask vote and carries `ruleId` | degrade |
| complete and opaque parts in one command | opaque result requires `opaque-expansion`, permits `complete`, and rejects invalid-cause reasons |
| diagnostics truncation with more than eight complete reasons | retained reasons include `complete`, then the lowest other UTF-8-byte reasons; output is sorted, unique, and has at most eight entries |
| diagnostics truncation with more than eight opaque reasons | retained reasons include `opaque-expansion`, then the lowest other UTF-8-byte reasons; output is sorted, unique, and has at most eight entries |
| diagnostics truncation with more than eight invalid reasons | retained reasons include the lowest UTF-8-byte invalid-cause reason, then the lowest other UTF-8-byte reasons; output is sorted, unique, and has at most eight entries |
| repeated rejected-allow findings for one rule ID | one canonical `rejected` entry carries all sorted, unique coverage reasons; duplicate rule IDs, including property-order variants, are rejected |
| non-ASCII competing rule IDs | choose the lexicographically smallest UTF-8 byte sequence |
| hook receives two JSON values on stdout | degrade |
| deny budget: 4th deny of the same rule | hook silent; request to human (ADR-0010) |
| stale allow after rules tightening | uncached next check sees new rules; cached allow bounded by TTL — I9 |

### 10.3.1 Configuration schema and fixture matrix

`schemas/shell-warden.config.v4.schema.json` is the canonical, directly maintained
schema. `scripts/generate-shell-warden-v4.mjs` generates complete configurations
from native v4 recipes under `schemas/fixtures/shell-warden.config.v4/`.
The manifest identifies every fixture and its expected loader outcome (`valid`);
`schemaValid`, when present, supplies a distinct schema outcome.

The corpus MUST retain contextual-parameter, executable-enrollment, option-value,
bounded-path, positional-range and ordered-argv cases. Invalid cases MUST isolate
the violated constraint, including malformed unions, unknown keys, nulls,
unsupported placements and exceeded bounds. Version rejection uses an otherwise
valid configuration with the generic unsupported version `999`.

The pinned validator MUST instantiate `ajv/dist/2020` from `ajv@8.17.1` with
`coerceTypes: false`; running a draft-07 validator or enabling coercion is not equivalent.
Generator check mode MUST detect missing, changed and unexpected fixture JSON
without writing. Schema validation MUST use schema expectations rather than
mistaking semantic-only loader rejection for a schema rejection.

### 10.3.2 Release-binary conformance and structural drift

`tests/config_v4/run.cjs` MUST process every manifest fixture through the real
release `shell-warden` binary. Valid configurations MUST exit 0 with a supported
verdict envelope and matching invocation ID. Invalid configurations MUST exit 2
with empty stdout and configuration-error diagnostics. A write-side EPIPE is
acceptable only when those independent rejection conditions hold; signals and
other process errors MUST fail the gate.

Canonical fixtures and engine mirrors MUST agree. The neutral structural parser
reads the `shell-warden-config-grammar: begin/end` markers in the Rust source.
`generate-shell-warden-v4-grammar.py --check --grammar-file PATH` MUST compare
against the canonical v4 snapshot, resolved from the docs checkout independently
of the caller's working directory. Check mode MUST NOT write: equality exits 0,
drift exits 1, and malformed or missing input exits 2.

Active CI MUST run configuration generation checks, schema validation, structural
parser/CLI tests and real-binary conformance. Supported verdict generation and
semantic validation use independent entrypoints and do not supply configuration
inputs. `schemas/shell-warden.verdict.v3.schema.json` MUST be maintained directly.
The verdict fixture generator MUST use native v3 recipes and MUST NOT rewrite
the schema. Isolated tests MUST prove that generation and validation work with
only the current verdict schema and recipe code, preserving canonical fixture
bytes and manifest expectations. Verdict fixture check mode MUST reject missing,
modified and unexpected JSON in canonical and mirrored trees without writing.
Generation MUST NOT prune unowned mirror files.

### 10.3.3 Executable spellings and retained wrappers

The coordinated implementation of
[ADR-0025](https://github.com/agent-guardrails/docs/blob/main/adr/0025-explicit-same-name-executable-spellings.md),
tracked by https://github.com/agent-guardrails/shell-warden/issues/73 and
https://github.com/agent-guardrails/docs/issues/51, MUST additionally verify:

- Every design validation example, paths-only lists, complete alias groups and
  path variants, unrelated names/group unions, duplicate ownership, reversed
  ordering, list bounds, Unicode, literal spaces/wildcards/backslashes, ASCII
  controls, and the 4096 UTF-8-byte boundary.
- Exact decoded selection, including quoting, without permission inheritance by
  unlisted same-basename paths, relative heads, dot-component equivalents, or
  dynamic heads. Cross-file conflicts MUST fail atomically with exit 2 and empty
  stdout in either order; disjoint same-basename profiles remain valid.
- Compatible specialized analyzer bindings for every spelling, bare-only
  `export`, equivalent `sed` facts and `xargs` relations/opacity for enrolled
  paths, typed argument/option/environment/redirect coverage, and typed deny
  equivalence. Raw predicates MUST retain intentional source sensitivity.
- Bare and absolute forms of every supported wrapper with missing, denied, or
  uncovered parents and children; parent arguments/options/environment/redirects;
  unknown options, unsupported forms, nested calls, command substitutions, and
  evidence/depth limits. A parent's absence MUST NOT hide a discovered child deny.
- Representative real checker letters for allow/ask/deny and invalid-config
  failures, without executing any represented command; bounded diagnostics,
  active verdict-v3 validation, Rust suites, formatting, Clippy, canonical
  fixtures, and schema/structural-grammar drift gates.

The active v4 grammar snapshot includes `Profile`; lexical and basename-group semantic
checks are documented by the schema and exercised by the engine suites rather
than represented as a second grammar or a compatibility mode.

The active v4 full-config fixture manifest distinguishes schema validity
(`schemaValid`, defaulting to `valid`) from complete configuration validity
(`valid`). The schema validator MUST check the former; release-binary
conformance MUST check the latter. Basename groups, analyzer compatibility,
bare-only export, and UTF-8 byte limits include schema-valid semantic rejections.
Active configuration verification MUST run using only the configuration v4
schema, fixture recipes and snapshot.

Contextual-parameter cases MUST cover enrolled bare and absolute shell parents,
independent parent/child grants, dynamic-code blocking, unsupported `env`
assignments and extra shell operands, and restrictive unknown-predicate floors.

### 10.3.4 Bounded Bash script execution

The checker pipeline and real letter/verdict interface MUST verify the bounded
forms in 07 §7.2 without executing any represented script:

- The exact approved path, subcommand and arguments allow alone and alongside
  independently allowed chain members.
- A comment followed by a newline does not hide a restrictive suffix command;
  a discovered deny still dominates the approved script invocation.
- Missing either interpreter or script profile, uncovered parent nested parts,
  changed paths/subcommands/arguments, extra or empty words, and script-side
  `--` do not allow. A parent or child deny remains dominant.
- Interpreter options outside the modeled forms, relative/dynamic/stdin file
  operands, substitutions, observed environment assignments on executing shell
  forms and uncovered redirects cannot inherit permission from an allowed
  script. Startup tests MUST provide enough parent and child coverage to expose
  the opacity guard rather than pass merely because a parent allow is absent.
- Empty startup values and multiple prefix assignments remain observable.
  Utility assignment operands keep `env` opaque. Assignment-only chain segments
  remain participating.
- Exact interpreter spellings, script filenames resembling wrappers, `-n`/`-c`
  after a script operand, and the interpreter-side `--` boundary retain their
  distinct meanings. `argv.exact` distinguishes that boundary using original
  argv, not the parsed positional view.
- One profile can support independent file-execution and noexec rules. Noexec
  does not emit a script-execution child or require the script's profile; its
  matching explicit ordered-argv constraint (`argv.exact` or `argv.byPosition`),
  mode and coverage remain mandatory. A nested noexec child
  cannot hide an opaque executing parent with startup assignments.
- Retained parents and children both count toward evidence/depth bounds.
- Current-schema policy fixtures validate the two-profile configuration using
  existing selectors; no script-specific configuration field is introduced.

## 10.4 Contract harness requirements

- Mock checker configurable per test: scripted verdicts, delays, garbage frames, exit codes, hang.
- Deterministic: no wall-clock in assertions (inject clock), no port binding (stdio only).
- Coverage gates: hook statements ≥ 90%; every I3 row of `09-security.md` §9.4 exercised by at
  least one test.

## 10.5 Integration smoke — first live run (2026-10-31, OpenCode v2.2.2)

Historical record — findings that shaped ADR-0013 and later ADR-0016; the setup described
(mock **persistent engine**, evaluate hook) is the retired v1 architecture.

Setup: smoke project with `permissions: [shell → ask]` substrate + the shim
(local dir) + mock engine (persistent, deny `rm -rf`, allow the rest); headless
`opencode run`.

| Check | Result |
|---|---|
| Plugin loads from a local dir (package.json exports) | ✅ no LoadError; file watchers active |
| evaluate hook fires for shell commands | ✅ event shape confirmed: `{action: "shell", effect: "ask", resources: ["…"]}` |
| Wire E2E: shim → engine spawn → handshake → policy/check | ✅ first call ~215 ms (spawn+handshake), cached 3 ms — persistent pool works live |
| Deny path | ✅ `permission.rejected: denied by mock` reaches the agent with the reason; command not executed |
| **Allow path** | ❌ **hook allow does not suppress a configured ask on v2.2.2** → superseded by ADR-0013 reply automation (implemented and smoke-tested) |
| `ctx.session.get` inside the evaluate hook | ❌ **deadlock** — re-entrant HTTP into the server during permission evaluation. Removed from the hot path; M1: session-event cache (03 §3.2) |
| Auxiliary model calls (title/summary) in headless run | ⚠️ fail auth ("User not found") — unrelated to the plugin |

The §10.5.1 open question of v1.x (hook **ask** escalation on a native-allow
substrate) is resolved by construction of ADR-0013: the hook never escalates —
unanswered asks reach the human through the reply-automation silence.

## 10.6 Golden measurement (one-shot latency, before M1 merge)

ADR-0016 accepted the per-check spawn on a measured basis
("spawn ≪ the guarded command's runtime"). The golden runner records
`spawnMs` / `checkMs` per case; M1 acceptance requires the p95 total check
budget ≤ 10 ms on the reference machine, and re-measurement on the board P3
hardware before the hook ships configured with the default
`checkTimeoutMs: 2000`.

## 10.7 Pre-push gates (checker repo)

Before every push (engineering host: macOS / darwin-aarch64), the same three gates hold and
CI re-enforces them:

1. `cargo test` — unit, property, and golden suites green;
2. `cargo fmt --check`;
3. `cargo clippy` — no warnings policy.

The golden runner additionally records `spawnMs` per case; the µ-budget acceptance of §10.6
is re-measured on the board hardware before the hook ships with migrated config defaults.

## 10.8 Verdict v2 contract fixtures and rollout conformance

The verdict-v2 fixture validator and release workflow MUST validate
[`shell-warden.verdict.v2.schema.json`](https://github.com/agent-guardrails/docs/blob/main/schemas/shell-warden.verdict.v2.schema.json)
against every vector listed by the fixture manifest in
[`schemas/fixtures/shell-warden.verdict.v2`](https://github.com/agent-guardrails/docs/tree/main/schemas/fixtures/shell-warden.verdict.v2/).

The shared manifest MUST identify each vector by schema and one or more roles:
`checker-producer` for semantic output construction vectors,
`checker-serialization` for schema/wire serialization vectors, and `hook-consumer`
for v2 ingestion and fail-closed vectors. A vector MAY have multiple
roles. Checker conformance consumes only its two v2 roles,
`checker-producer` and `checker-serialization`. Hook conformance consumes
`hook-consumer` for v2 and rejected-response anomaly vectors. Historical v1 vectors
are not checker or hook conformance requirements.

The validator and workflow MUST additionally verify semantic aggregate consistency,
because the schema alone cannot establish `deny > ask > allow`. Checker conformance
tests MUST cover all valid combinations, invalid default bare ask, invalid emitted
ask with deterministic `ruleId`, invalid ordinary-rule deny, raw verdict size,
16 KiB facts, depth 8, recognized full and truncated
diagnostics evidence/reason coherence, malformed known diagnostic members,
mixed complete and opaque reasons, deterministic complete, opaque, and invalid
truncation anchors, canonical rejected construction, emitted-vote default-ask
behavior, Unicode UTF-8 rule-ID ordering, full-diagnostics emitted-vote coherence,
static/argv/allow emitted-allow proof, default-ask `ruleId` omission, and v2-only
emission. Hook tests MUST cover the 64 KiB pre-parse cap, exact v2 acceptance,
flat v1 rejection, absent or malformed protocol, malformed v2, foreign invocation
echo, unknown `match` value or positional index, positional contiguous command-index
coverage, both diagnostics shapes, and all anomaly vectors.

Release tests MUST prove coordinated checker and hook v2-only publication and
deployment. They MUST NOT require dual-read, compatibility, revision-pinned v1
preservation, or a rollback that restores v1. This repository does not claim that
external release tests ran or supplies their evidence.
