# Per-position literal ordered argv constraints

Status: Draft

Tracking: https://github.com/agent-guardrails/shell-warden/issues/99 and
https://github.com/agent-guardrails/docs/issues/83.

## Contract

Add an allow-only `argv.byPosition` alternative alongside `argv.exact` in
configuration v4. Its array contains existing string-value selectors (`any`,
`oneOf`, or whole-value `re2-v1` `regex`). Exactly one alternative is present.
Compare the entire decoded argv after the executable, before option parsing:
lengths agree, every word is resolvable literal evidence, and every corresponding
selector matches. Even `any` cannot match a parameter or unresolved word.
Existing expansion permissions cannot waive the literal-evidence condition.

Empty arrays and repeated selectors are valid. `any` includes empty literal
strings. Existing selector semantics and limits remain unchanged; option-value
arity limits do not apply. Unknown fields, nulls, mixed alternatives, invalid
selectors, invalid regexes, and placement on ask/deny rules or hints are rejected.
Failure uses `allow-coverage-missing`. No prefix, remainder, optional position,
path normalization, option normalization, or delimiter removal is introduced.

Both forms satisfy the existing explicit ordered-argv proof obligation for
activated Bash noexec invocations. The matcher never changes classification,
and supplies no argument, option, environment, redirect, expansion, path, fact,
or nested-part coverage. Restrictive rules and all command siblings still vote.

## Strict command shapes

For `bash -n <one literal path>` use:

```json
{"byPosition": [{"oneOf": ["-n"]}, {"regex": "[^+-](.|\\n)*"}]}
```

For `command -v <one literal name>` use:

```json
{"byPosition": [{"oneOf": ["-v"]}, {"regex": "[^-](.|\\n)*"}]}
```

These are constraints, not complete rules. Complete examples also require the
zero-arity flag once, cover positional literals, reject environment assignments
and redirects, and require no nested commands or other uncovered evidence.
The Bash profile explicitly enables `bash-noexec-v1`.

The regexes reject empty operands and leading option characters while allowing
spaces, Unicode, newline characters, relative/absolute paths, and embedded `--`.
`./-script` and `./+script` remain eligible for Bash. A decoded `--`, including
quote-split spellings, fails the lookup operand selector even when option parsing
leaves zero positional arguments. Bash empty/stdin operands remain unrecognized.
Existing three-word Bash delimiter recognition is unchanged; the strict two-slot
rule does not grant it. Existing exact delimiter rules remain usable.

## Security and deployment gate

The strict examples prevent invocation escapes through changed flag position,
argument count, mode-changing options, live substitutions, unresolved expansions,
inline environment assignments (including `BASH_ENV`), redirects, and unsafe
chain siblings. No raw-command glob, enumerated operand list, option-arity change,
or rule-local opacity override is used.

Argv matching does not attest the resolved executable, script identity, or
inherited startup environment. Deployment owners establish trusted executable
resolution and startup state separately. Rejecting explicit assignments does
not sanitize inherited `BASH_ENV`, exported functions, or shell options.

An arbitrary-path Bash rule permits reads of arbitrary accessible files; syntax
diagnostics may disclose file fragments. It is not filesystem confinement or a
confidentiality guarantee. Before activation, obtain owner agreement to this
residual access or resolve confinement requirements explicitly.

FIFOs, devices, special files, and large inputs can block or consume resources.
Identify actual command-execution timeout and output limits, or explicitly record
their absence, before activation. Checker evaluation budgets do not bound the
subsequent Bash process. Policy-time filesystem probes are not introduced and
would not provide race-free execution-time guarantees.

Deployment assumptions and limits are not yet verified. Installation, pinned-hash
updates, and active-policy changes remain gated on verification, independent
allow-boundary review, and owner agreement. Personal configuration and machine
paths are excluded from public artifacts. Narrow rules do not revoke independent
broader allows; inspect the active policy for competing grants.

## Verification

Use the real loader, full checker evaluator, and verdict validation with one
unchanged policy and multiple previously unseen operands. Candidate unsafe shell
strings are checker input only, never executed. Any necessary runtime checks use
bounded task-owned fixtures, not sensitive files or uncontrolled devices.

Cover positive quoting/escaping, spaces, Unicode/newlines, embedded hyphens,
relative/absolute paths, and literal substitution-looking text. Cover missing,
extra, reordered and repeated words, option clusters, delimiters, empty/stdin
operands, live substitutions, globs, parameter grants under `any`, environment,
redirects, chain siblings, restrictive precedence, omitted mode and missing argv
proof. Assert complete-but-ask for recognized Bash delimiter forms rejected only
by the two-slot constraint. Retain existing exact-argv behavior.

Demonstrate the current arbitrary-operand gap before implementing. Synchronize
schema, fixture recipes and mirrors, grammar snapshot, specification, and policy
examples. Run affected/full Rust checks and current contract tooling. Independent
review and the deployment handoff distinguish prevented risks from remaining
risks, then installed-checker tests verify active-policy decisions.

## Decision

See [ADR-0035](../adr/0035-literal-ordered-argv-selectors.md).
