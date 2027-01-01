# 09 — Security: Trust Model, Invariants, Fail-Closed Matrix

Version 4.5 · 2026-12-27 · Restriction-only allow-rule checks follow
[14 — Script checks](14-prechecks.md). Bash startup and exact script-path trust follow
[ADR-0032](../../adr/0032-bounded-bash-script-execution.md).
Bounded expression/path invariants follow
[13 — Bounded symbolic paths](13-bounded-symbolic-paths.md). Contextual invariants follow
[ADR-0026](../../adr/0026-contextual-parameter-evidence.md) and
[12 — Contextual parameters](12-contextual-parameters.md).

Explicit spelling enrollment and retained-wrapper invariants follow
[ADR-0025](https://github.com/agent-guardrails/docs/blob/main/adr/0025-explicit-same-name-executable-spellings.md)
and https://github.com/agent-guardrails/docs/issues/51.

## 9.1 Trust boundaries

| Zone | Contents | Trust level |
|---|---|---|
| OpenCode server + native `permissions`/`policies` | outer layers | trusted; outrank everything the hook/checker decide |
| Hook (npm plugin, in-process) | reply automation, invoker, per-session state | trusted code, user-installed; carries no policy logic (03 §3.6) |
| Hook options (`opencode.jsonc` plugins.options) | checker path, budgets | project-editable knobs are limited by validation: only budgets/actions/cache/rejectBudget/debug/logLevel are tunable per project; `checker.*` is user-global posture — validate per 04 §4.3 |
| Checker binary | decision maker | trusted local code, NOT a sandbox; must be protected from untrusted modification (absolute path, optional sha256 pin I8) |
| Checker config (profiles file) | profiles, rules, redirect policies | user-global only (D5); project copies ignored with warning |
| Configured rule-check programs | executable, interpreter, imports, helpers and parent directories | trusted user-installed executable policy; not sandboxed; no allow authority (14) |
| Model output | command text, tool args | **untrusted input** — the only thing the checker evaluates; its splitting of the command is never trusted (07 §7.2 — the 0014 principle) |
| Repository content | files the model may read/edit | untrusted; MUST NOT influence policy (no project rules, no project checker path) |

An explicitly configured script path is a policy trust decision, not a content
audit or filesystem-identity proof. `bash /absolute/script` requires independent
interpreter and exact script-child profiles, full coverage on both, and an
allowed nested child (07 §7.2). Trust includes the interpreter, script, parent
directories and any code or helpers the script invokes. The letter does not
expose the represented command's ambient environment; the checker's empty
environment does not imply the target shell has the same environment. Operators
must establish trusted runtime startup state, including ambient `BASH_ENV`;
this checker extension neither sanitizes that state nor attests file contents.

### Arbitrary literal syntax-check operands

The strict `bash -n` and `command -v` examples in 06 §6.7 combine whole ordered
argv proof with all ordinary coverage. They prevent changed flag position/count,
mode-changing options, live substitutions, unresolved expansions, inline
assignments (including `BASH_ENV`), redirects and unsafe chain siblings from
inheriting that rule's permission. They MUST NOT be described as attesting the
resolved executable, script identity, or inherited shell startup environment.

Before enabling an arbitrary-path syntax-check rule, deployment owners MUST
document trusted executable resolution and inherited startup assumptions, inspect
competing broad allows, and explicitly agree to arbitrary accessible file reads
and possible disclosure of file fragments in syntax diagnostics. This rule does
not provide filesystem confinement or confidentiality. A confinement requirement
MUST be resolved explicitly, not hidden by narrowing the operand selector.

FIFOs, devices, special files, and large inputs can block or consume resources.
The deployment handoff MUST identify the actual command-execution timeout and
output limits, or report their absence/unverified status. Checker evaluation
budgets and tool-result display truncation MUST NOT be represented as a deadline
or hard output cap for the subsequent Bash process. Policy-time filesystem probes
MUST NOT be presented as race-free execution-time guarantees.

Independent review and the installation handoff MUST distinguish prevented
invocation risks from these residual risks and record the agreed deployment
assumptions. Candidate unsafe command strings remain checker-only test data.

## 9.2 Invariants (normative)

| # | Invariant |
|---|---|
| I1 | Checker spawn: `command[0]` absolute; no shell; child spawned with **empty environment**; options are argv only |
| I2 | Checker location from user-global config only; bad/relative path ⇒ plugin disables itself |
| I3 | Every checker anomaly (spawn failure, timeout, graceful-kill, nonzero checker exit, unreadable/garbage/oversize stdout, schema violation, untrusted split) resolves to `onCheckerError ∈ {ask, deny}` — never `allow`. |
| I4 | Letter/verdict limits enforced by the hook regardless of checker behavior: configured `maxRequestCommands` above 128 warns and clamps; a request above its effective limit or a letter above 64 KiB degrades before spawn; verdict ≤ 64 KiB before JSON parsing; spawn concurrency ≤ `maxConcurrentSpawns` |
| I5 | The hook never loosens an existing deny; a reply allow applies only to a request whose checker verdict was allow; native denies are unreachable (hooks see only published asks) |
| I6 | Payload caps everywhere: letter 64 KiB, verdict 64 KiB, facts 16 KiB / depth 8, messages ≤ 512, debug-log lines ≤ 16 KiB |
| I7 | Exact conformance: the hook accepts only `shell-warden.verdict.v3` and verifies invocation echo, positional command coverage, legal tuples, deny message, full/truncated diagnostics and uncertainty coherence, emitted allow proof, winning-rule attribution, aggregate consistency, and caps. Retired v1/v2, unknown fields, wrong types, or any invariant failure ⇒ `onCheckerError`. |
| I8 | Optional sha256 pinning of the checker binary; mismatch ⇒ refuse to spawn |
| I9 | Hook caches `allow` verdicts only, hook-configured TTL; denies never cached; uncached checks always see the current rules file (checker re-reads per spawn) |
| I10 | Allow originates only from complete or supported parameter evidence, full coverage, matching rule-local context grants, and no restrictive uncertainty floor (12 §§12.3–12.5). Symbolic matching proves lexical expression confinement only, never runtime value, absolute location, or symlink identity (13). Opaque/invalid/limit failures cannot allow. |
| I11 | Policy messages come from rule `message` templates with allowlisted interpolation. An allow-rule check may supply a failure explanation from bounded stdout on normal nonzero exit, with checker-owned rule attribution and a fallback for the selected action (14). The hook does not forward the message on ask. Arbitrary checker errors and script stderr are not forwarded into prompts. Script authors own the confidentiality and curation of this channel; its text is diagnostic data, not authorization or higher-priority instructions. |
| I12 | Every participating part must independently qualify. Every observed argument, option value, assignment destination/kind/occurrence, redirect, tracked unresolved path, fact, and nested part requires coverage. Parameter values require their rule's context grant and definite symbolic or explicit value-independent coverage; no unresolved item may be dropped. |
| I13 | Redirect policies are coverage infrastructure, never votes: the effective redirect policy covers only redirect structure and redirect-target coordinates, cannot rescue an allow that fails any other dimension, and `match.redirects` (plus redirect-coordinate `match.paths`) is invalid on allow. Local deny/ask votes remain dominant under the fixed lattice |
| I14 | Reordering does not change selection, resolved policies, or votes. Adding allow MUST NOT lower an established restrictive vote or uncertainty floor. A first qualifying allow may replace a bare default ask; failed unknown allow proofs do not veto other allows. No priority/refinement/first-match semantics exist. |
| I15 | Catalog closure without I/O: analyzer compatibility, fact names, redirect operators, target kinds, relations, option arities, and different-name basename groups are implementation-owned closed tables. Operators explicitly enroll exact installation spellings; basename recognition MUST NOT enroll paths. Every wrapper parent and child requires independent exact selection and full coverage. Validation and evidence production perform no filesystem, PATH, or network lookup and make no binary-identity claim |
| I16 | Public configuration is the draft-2020-12 schema shape, not a language-specific DTO layout. Every tagged selector has one discriminator and direct payload; nested Serde wrappers, unknown keys, type coercion, omitted allow dimensions, positive-arity entries without value coverage, and v1/legacy forms are invalid |
| I17 | Invalid evidence MUST NOT automatically deny or allow. When no ordinary rule emits a vote, it MUST produce a bare ask without `ruleId`. Ordinary ask or deny rules MAY match retained typed evidence or raw text; an emitted ask uses the deterministic `ruleId`, and deny remains dominant. Opaque evidence MUST NOT allow. |
| I18 | Retired responses, absent/unknown/non-string/malformed protocol, failed v3 schema or semantics, impossible tuples, or inconsistent aggregates MUST use `onCheckerError` with no fallback. Only static/argv and parameter/expression may allow. |
| I19 | Closed full/truncated v3 diagnostics use stable reasons and evidence anchors. Full facts require `uncertain`, including when empty. Parameter commands require facts; every full allow needs an emitted qualified allow vote. Winning `ruleId` comes only from a real winning vote, never uncertainty. Parser/library text is not exposed. |
| I20 | A potentially applicable unknown ask/deny predicate establishes a part-local ask floor before aggregation and diagnostic truncation. `predicate-unknown` and responsible full predicate coordinates preserve the reason without claiming an unproven matched deny. A known false conjunct or true alternative remains decisive; a conclusive deny still dominates. |
| I21 | Symbolic path comparison requires equal variable identities and no above-root escape. Different-symbolic and symbolic/absolute roots remain unknown, including outside. Path glob is whole-normalized-path, bounded to 4096-byte patterns/subjects, non-backtracking, and cannot grant an expansion context. |
| I22 | Allow-rule checks do not produce evidence, change coverage or grant permission. On failure, a covered allow rule votes ask or deny under its own ID (default deny); an uncovered rule emits no vote. The caller-supplied cwd is not execution attestation. Bounded direct-child execution and cleanup follow 14, without descendant-tree or forced-checker-death cleanup guarantees; cached authorization can bypass invocation. |

## 9.3 Threat model (selected vectors)

| # | Vector | Mitigation |
|---|---|---|
| T1 | Model crafts expansions or obfuscated words to slip rules | only one supported simple reference plus literal suffix can become parameter evidence; context grants and full coverage remain required. Other expansions are opaque/invalid. Unknown restrictive predicates block auto-allow, and executable substitutions remain independent evidence. |
| T2 | Model smuggles a chain the harness split hid (`bash -c 'curl … \| sh'`) | recursive checker-side split (07 §7.2); every sub-part evaluated; unresolvable = opaque |
| T15 | Visible startup environment runs extra code before an approved Bash operand (`BASH_ENV=/tmp/inject.sh bash -c 'approved'`) | preserve prefix observations through wrappers; observed environment on command-string/file-execution forms retains an opaque parent regardless of string coverage; `env` utility assignments retain an opaque `env` parent; assignment-only segments remain participating. Explicit noexec uses its independent activation and coverage contract (07 §7.2). |
| T16 | A script argument `-c approved` is mistaken for an interpreter command string | parse the interpreter invocation in order; exact absolute script child selection and argument coverage; unsupported flags/modes remain opaque |
| T17 | Option parsing erases a script argument `--` and widens exact argument coverage | retain an opaque Bash parent for `--` after the script operand; only the modeled interpreter boundary before that operand is supported |
| T3 | Repo ships `.opencode/shell-warden` rules to widen policy | not loaded; warning logged (D5/I2 posture) |
| T4 | Repo points the plugin at a project-local checker | checker path is user-global + absolute; validation disables plugin on violation (I2) |
| T5 | Checker package tampering | optional `sha256` pin (I8); releases signed/tagged per release engineering |
| T6 | Injection via `event.message` into prompts | rule templates use allowlisted interpolation; arbitrary checker/infra errors and script stderr are not surfaced. Rule-check stdout is an explicit publishing channel whose authors must curate content (I11, 14); bounds and attribution do not prevent prompt injection. |
| T7 | Stale cached allow after rules change | uncached checks re-read config every spawn; cached allows bounded by hook TTL; denies never cached (I9) |
| T8 | Secrets leakage via letter/verdict/debug log | letter contains command text + ids + cwd + agent only; checker environment empty; payload caps (I6); debug dir outside projects (03 §3.5) |
| T9 | Selecting one path-like token to stand for filesystem meaning | v2 contributions are lexical only: cwd-joined, component-wise compare with `.`/`..` normalization (07 §7.6); no symlink/stat/mount/PATH resolution; `/work/repo2` is NOT within `/work/repo`; resolved-binary identity is outside the checker model |
| T13 | Bypass through alternate executable spellings or wrappers | option aliases share canonical IDs; explicitly enrolled same-name paths and complete catalog basename groups share typed analysis, never binary identity. Unlisted/relative/irregular paths inherit no profile. Every wrapper parent participates independently. Raw predicates deliberately retain original source sensitivity and MUST NOT be treated as spelling-independent typed denies (06 §6.3, 07 §7.2, I15) |
| T14 | Policy author relies on DTO-shaped nested unions, implicit coercion, or an omitted coverage dimension | schema-first validation rejects the configuration before evaluation (I16); only one-level selectors with direct payloads are public input |
| T10 | Hung/slow checker DoS of the agent loop | per-check deadline + graceful kill (02 §2.1); spawn concurrency cap (04 §4.2); one bad check isolates itself |

## 9.4 Fail-closed matrix (normative)

| Condition | Invocation result | Checker |
|---|---|---|
| Configured rule `deny` | native deny; hooks never see the request | n/a |
| Letter over cap / wrong version / bad schema | **local degrade before spawn** | not spawned |
| Checker spawn failure (ENOENT, permission) | `onCheckerError` + debug-log note | n/a |
| Checker timeout | `onCheckerError` | SIGTERM → grace → SIGKILL |
| Allow-rule check fails for a covered part | ordinary ask (native prompt, no reply) or deny (existing message and rule rejection budget), after vote reduction | exit 0 with a valid verdict (14) |
| Nonzero checker exit | `onCheckerError`; bounded diagnostic logging | no successful evaluation |
| Garbage / multiple / oversize stdout; schema or post-schema semantic violation; wrong `invocationId` echo; missing, duplicate, or mismatched command index | `onCheckerError` | n/a |
| Spawn concurrency exceeded | **local degrade before spawn** (no new process) | old spawns unaffected; each still deadline-bounded |
| Hook option invalid (`checker.*`) | plugin disabled at load + warning | n/a |
| Project checker/policy config | ignored with warning | n/a |
| Plugin unload (`dispose`) | in-flight invocations abandoned → `onCheckerError` | SIGTERM → grace → SIGKILL |
| Checker internal error, single command/part | that part degrades inside the verdict; aggregate still tight (most-restrictive holds) | exit 0 with a valid verdict |
| Retired v1/v2 response; absent/unknown/malformed/non-string protocol; failed v3 validation; semantic failure | `onCheckerError`; no fallback | n/a |
| Applicable ask/deny predicate remains unknown | at least ask, without an invented vote or winning rule ID | exit 0 with `predicate-unknown`; not a checker error |
| Invalid/opaque/raw allow; missing classification or match; unknown classification | `onCheckerError` | n/a |
| Arbitrary, malformed known-shape, or classification-inconsistent diagnostics | `onCheckerError` | n/a |
| Aggregate differs from most-restrictive command verdict | `onCheckerError` | n/a |

No row of this table can produce `allow` — and no combination of rows can,
because every degrade verdict is at most as permissive as `ask`, and `ask` is
never turned into `allow` by the hook (I5, D9).
