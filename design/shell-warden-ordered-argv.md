# Order-sensitive invocation constraints

Status: Draft

Tracking: https://github.com/agent-guardrails/docs/issues/77 and
https://github.com/agent-guardrails/shell-warden/issues/93.

## Problem

Canonical option presence does not establish invocation mode. `command go -v`
executes a command, while `command -v go` looks it up. `bash script.sh -n` and
`bash -n +n script.sh` can execute a script, unlike `bash -n script.sh`.
The existing option parser deliberately permits interspersed options; changing
that default would silently reinterpret existing policies.

## Design

Add an optional, allow-only `match.argv: { "exact": [...] }` constraint over
decoded literal words after the executable head, before option parsing. Compare
the entire sequence, preserving `--`, aliases, repetitions and empty operands.
Unknown words never satisfy it. It adds a condition and supplies no independent
coverage for arguments, options, environment, paths, facts, redirects or children.
Separate rules express the forms with and without `--`.

Bash currently remains opaque without a supported `-c` invocation. Add an
explicit profile-level `invocationMode: "bash-noexec-v1"` opt-in. It is valid
only for enrolled Bash spellings with a zero-arity `-n` option. Recognize exactly
`bash -n SCRIPT` and `bash -n -- SCRIPT`, where SCRIPT is a single nonempty
literal operand other than `-`. Without `--`, reject operands starting with
`-` or `+`. Do not recognize clusters, extra operands, `+n`, interactive
options, or reordered switches. After `--`, option-like filenames are operands.
This recognition does not read or execute the file or inspect the environment.

Extraction records a policy-independent candidate without removing legacy
opacity. After exact profile selection, activate only a candidate whose current
observations remain complete, including inherited assignments and redirects.
Preserve invalidity, overflow, unknown expansion and every other opacity cause.
Use one effective evidence classification for restrictive rules, child reduction,
and the verdict. Every allow for an activated noexec invocation additionally
requires an explicit matching `argv.exact`.

## Compatibility and migration

Without either opt-in, behavior is unchanged. The mode explicitly changes
classification for supported Bash invocations: an `opaque` restriction can
stop matching, including through nested-part predicates. Policy owners review
those restrictions when enabling the mode. Legacy allows without `argv.exact`
cannot grant newly supported Bash invocations. New narrow `command` allows
do not revoke competing broad allows; constrain those rules explicitly.
No default profile is migrated automatically.

The invocation proof is not an executable-identity guarantee or a claim about
ambient Bash startup state. Existing explicit executable enrollment and
environment trust boundaries remain in force.

## Verification

Exercise the loader, evaluator and verdict validator with both supported forms,
quoted/escaped operands, reordering, misplaced delimiters, `+n`, option clusters,
duplicates, extra operands, substitutions, uncovered assignments and redirects.
Check mode omission, legacy rules under the enabled mode, restrictive-rule
precedence, nested coverage and a complete-but-ask result when no allow qualifies.
Reject unsupported placements, nulls, unknown modes and incompatible profiles.
Keep canonical schema fixtures, engine mirrors and grammar snapshot synchronized.

## Decision

See [ADR-0030](../adr/0030-order-sensitive-invocation-constraints.md).
