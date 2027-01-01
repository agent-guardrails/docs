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

The [per-position extension](shell-warden-literal-argv.md) adds an alternative
`argv.byPosition` array of string-value selectors. It retains whole-vector length
and mandatory literal evidence while permitting previously unseen operands.

Bash currently remains opaque without a supported `-c` invocation. Add an
explicit profile-level `invocationMode: "bash-noexec-v1"` opt-in. It is valid
only for enrolled Bash spellings with a zero-arity `-n` option. Recognize exactly
`bash -n SCRIPT` and `bash -n -- SCRIPT`, where SCRIPT is a single nonempty
literal operand other than `-`. Without `--`, reject operands starting with
`-` or `+`. Do not recognize clusters, extra operands, `+n`, interactive
options, or reordered switches. After `--`, option-like filenames are operands.
This recognition does not read or execute the file or inspect the environment.

Extraction records a policy-independent candidate without removing existing
opacity. After exact profile selection, activate only a candidate whose current
observations remain complete, including inherited assignments and redirects.
Preserve invalidity, overflow, unknown expansion and every other opacity cause.
Use one effective evidence classification for restrictive rules, child reduction,
and the verdict. Every allow for an activated noexec invocation additionally
requires an explicit matching ordered constraint (`argv.exact` or `argv.byPosition`).

## Existing configuration v4 policies

Without either opt-in, behavior is unchanged. The mode explicitly changes
classification for supported Bash invocations: an `opaque` restriction can
stop matching, including through nested-part predicates. Policy owners review
those restrictions when enabling the mode. Existing v4 allows without either ordered constraint
cannot grant newly supported Bash invocations. New narrow `command` allows
do not revoke competing broad allows; constrain those rules explicitly.
No default profile is migrated automatically. Enabling arbitrary-path syntax
checks additionally requires the deployment risk agreement in the
[per-position design](shell-warden-literal-argv.md#security-and-deployment-gate).

The invocation proof is not an executable-identity guarantee or a claim about
ambient Bash startup state. Existing explicit executable enrollment and
environment trust boundaries remain in force.

## Verification

Configuration authoring, generation, schema validation, fixture mirroring and
grammar checks use the self-contained configuration v4 contract. The active
verification path depends only on that configuration contract. Supported letter
and verdict protocols, and versioned analyzer and invocation-mode identifiers,
keep their independent meanings and remain unchanged.

The canonical v4 schema is maintained directly. Native v4 fixture recipes
preserve separate schema-valid and loader-valid expectations; generic version
rejection uses `999`. The verdict v3 schema is also maintained directly, with
native fixture recipes and independent generation and validation entrypoints.
An isolated workspace containing only current verdict inputs can generate and
validate the complete corpus. Fixture bytes and semantic expectations stay
unchanged. Check mode rejects missing, modified or unexpected JSON in canonical
and mirrored fixture trees without writing; generation never prunes mirror files.
The structural grammar parser uses neutral source markers, while
the v4 CLI owns the canonical snapshot. Its check mode does not write: equality
returns exit 0, drift exit 1, and malformed or missing input exit 2.

Exercise the loader, evaluator and verdict validator with both supported forms,
quoted/escaped operands, reordering, misplaced delimiters, `+n`, option clusters,
duplicates, extra operands, substitutions, uncovered assignments and redirects.
Check mode omission, existing v4 rules under the enabled mode, restrictive-rule
precedence, nested coverage and a complete-but-ask result when no allow qualifies.
Reject unsupported placements, nulls, unknown modes and incompatible profiles.
Keep canonical v4 schema fixtures, engine mirrors and grammar snapshot synchronized.

## Decision

See [ADR-0030](../adr/0030-order-sensitive-invocation-constraints.md) for invocation
constraints and [ADR-0031](../adr/0031-self-contained-configuration-v4-tooling.md)
for configuration and verdict tooling.
