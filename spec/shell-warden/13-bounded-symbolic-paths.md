# 13 — Bounded symbolic paths and configuration v4

Version 4.0 · 2026-12-01

Contract: https://github.com/agent-guardrails/docs/issues/67.
Implementation: https://github.com/agent-guardrails/shell-warden/issues/84.
Design and ADR: https://github.com/agent-guardrails/docs/pull/66.
Schema: [configuration v4](../../schemas/shell-warden.config.v4.schema.json).

## 13.1 Scope and typed evidence

The active checker MUST accept configuration v4 only. Letter v1 and verdict v3
remain unchanged. Historical configuration v3 is migration input, never a second
evaluation mode.

The guarantee is lexical expression confinement. The checker MUST NOT resolve
variables, infer values from preceding assignments, execute submitted text, inspect
symlinks, or claim a verified absolute runtime destination. HOME, TMPDIR, and other
variable names have identical semantics.

The value matcher MUST retain three cases: literal decoded text, a supported
`ParameterWord { name, suffix, form }`, and opaque evidence. Option parsing,
option-occurrence views, and path-coordinate projection MUST preserve this typed
value, its source role, and its occurrence/value ordinal. They MUST NOT reconstruct
parameter identity from display text or replacement markers.

Positional, separate option-value, and source-proven inline option-value selectors
MUST share one three-valued matcher. Allow coverage accepts only a definite match,
in addition to the context gates and complete coverage proof in 12 §12.3–12.4.
Successful expression matching MUST NOT mark a value resolvable or change its
`parameter/expression` verdict classification.

## 13.2 Policy expression compilation

Every `oneOf` entry MUST compile at policy load to a literal or symbolic
expression. A leading `$NAME` or `${NAME}` reserves the symbolic form: one complete
case-sensitive ASCII identifier of 1–128 characters followed by a literal suffix.
The longest identifier MUST be parsed; `HOME`, `HOME_BACKUP`, and `home` differ.
Braced and unbraced spellings denote the same identity.

Only JSON escaping applies to policy strings. Malformed leading references,
parameter operators, an additional dollar sign, or a backtick in the symbolic
suffix MUST invalidate the policy. A string not beginning with dollar remains
literal. Equivalent symbolic alternatives, such as `$HOME/a` and `${HOME}/a`,
MUST be rejected as duplicates. Identifiers, executable spellings, and ordinary
argument-sequence strings are not expression selectors.

| Comparison | Result |
|---|---|
| Symbolic entry versus supported parameter | Compare variable identity and the complete literal suffix, without path normalization. |
| Symbolic entry versus literal command value, including a quoted dollar | No-match. |
| Literal entry versus known literal | Exact string equality. |
| Literal entry or regex versus unknown parameter runtime value | Unknown. |
| Any successful alternative in `oneOf` | Match, even when another alternative is unknown. |

Regex MUST remain known-value-only. A symbolic selector MUST NOT grant an expansion
context; each allow still needs the applicable rule-local grant.

## 13.3 Shared lexical path selectors

`PathSelector` and coordinate `PathEntry` accept exactly one of `exact`, `within`,
`outside`, or `glob`; coordinate entries additionally permit value-independent
`any: true`. All path surfaces MUST use the same path projection and comparison.

A path root is either absolute lexical or a symbolic variable identity. Relative
literal values are joined to letter cwd. A symbolic suffix MUST be empty or begin
with `/`; it MUST NOT be joined to cwd. `${HOME}-backup` is an expression but not a
path below HOME.

Observed literal paths retain lexical normalization. Symbolic suffixes discard
empty and `.` components and process `..` with a stack rooted at the variable.
Popping an empty stack MUST yield unknown, not a clamped root or an absolute path.
Policy roots/patterns MUST reject doubled separators and whole `.`/`..` components.
One trailing separator remains accepted. Every policy path is bounded to 4096
UTF-8 bytes.

Comparable roots are two literals or the same symbolic identity. Different
symbolic identities and literal/symbolic pairs MUST compare unknown in either
direction; different names do not prove disjoint runtime directories.

- `exact` compares normalized paths. A bare symbolic selector such as `$TMPDIR`
  additionally requires an empty original observed suffix. `$TMPDIR/`,
  `$TMPDIR/.`, and `$TMPDIR/a/..` MUST NOT acquire that root-only permission.
- `within` is inclusive component containment: the root and its descendants.
  `$HOME/config-other` is not within `$HOME/config`.
- `outside` complements within only for comparable, successfully normalized
  paths. Negation MUST preserve unknown.
- `any: true` is explicitly value independent and MUST NOT be reported as a
  confinement assertion.

A value passing `oneOf` still needs independent coverage of each declared path
coordinate. Argument, option-value, assignment, fact, and redirect coordinates
remain distinct. Every repeated occurrence and value ordinal MUST be covered.
Redirect operator, FD, occurrence, and target-kind obligations remain in force.

## 13.4 Anchored path glob

Glob MUST match the entire normalized path, or the normalized suffix after
establishing the same symbolic root identity:

- `*` matches zero or more Unicode scalar values, including `/`.
- `?` matches exactly one Unicode scalar value.
- Every star run, including `**`, equals one `*`.
- Every other character is literal: no classes, brace expansion, or escapes.
- There is no raw-matcher shortcut for trailing `" *"`.

Thus `/tmp/**` matches descendants but not normalized `/tmp`, `/tmp2/a`, or
`/tmp/../etc/a`. `/private/var/folders/*/*/T/*` is not a fixed-depth assertion:
stars can cross separators. Quoted wildcard characters remain literal command
data; unparsed shell globs remain opaque.

Patterns MUST compile at load time with star runs collapsed. A normalized glob
subject exceeding 4096 UTF-8 bytes MUST return unknown. Matching MUST use bounded,
non-backtracking work of at most O(pattern × subject), with O(pattern) scratch
space. Configuration/evidence limits bound the number of comparisons.

## 13.5 Whole-list exact and restrictive uncertainty

For every action and ordinary fallback hint, `arguments.exact` MUST compare the
entire positional list, checking length before values. `exact: []` matches only
an empty list; an empty quoted argument is one observed value. Prefix retains
leading-list matching, including `prefix: []` matching every list.

Allow prefix still requires explicit remainder coverage. Universal
`remainder.each` is true on an empty remainder and MUST NOT imply existence or
exactly-one cardinality. An explicit ask with `exact: []` can require an operand.

Three-valued ordinary composition and the part-local restrictive ask floor in
12 §12.5 remain mandatory. A known false conjunct, including exact length
mismatch, can rule a restriction out. An applicable unknown ask/deny prevents
automatic allow without becoming a deny vote. A conclusive deny dominates.
Diagnostic truncation MUST NOT remove the uncertainty floor or its reason.

## 13.6 Offline migration and upgrade ordering

`shell-warden --migrate-v3 FILE` is an explicit offline operation on one complete
v3 policy. It MUST read no letter, modify no source file, and write only a complete
validated v4 JSON document on success. Failure exits 2 with empty stdout.
Comments/formatting need not survive; policy semantics and metadata MUST.

The transformation MUST retain allow `arguments.exact`, rename ask/deny and
ordinary fallback-hint exact to prefix with the identical list, and retain every
existing prefix. Only argument-sequence fields are renamed. In particular, an
old ask exact `[]` becomes prefix `[]`, not a new empty-operand-only restriction.

Before transformation, the migrator MUST audit every `oneOf` entry and path-root
selector whose interpretation changes. Any dollar-bearing legacy string MUST
stop migration, reporting source file, profile/rule or redirect bundle, JSON
pointer, and original value. It MUST NOT guess a symbolic permission or emit a
usable partial policy. An owner may explicitly choose an equivalent escaped
whole-value regex where available. Sequence strings and unrelated metadata stay
literal.

For disjoint policy sets, owners MUST migrate all inputs to staged files, validate
each against v4 schema and Rust semantics, and validate the assembled set with
`--validate-config --config ABSOLUTE_FILE ...` before activating any member.
The validate-only operation MUST read no letter and return no verdict.
Mixed versions, conflicts, and aggregate budget failures remain invalid.

Before adding new allowances, verification MUST replay identical letters and cwd
against pinned checker 0.7.0/original v3 policies and the new checker/migrated
policies. Every command verdict and aggregate verdict MUST agree. Diagnostic
placement may differ when exact length mismatch moves before coverage. Any
verdict difference blocks the upgrade. New-grant batteries run only after parity.

## 13.7 Reference profiles and verification

The implementation's `examples/configs/bounded-symbolic-paths.cjs` generates a
standalone policy and real-checker battery. The main policy builder exposes these
profiles through explicit `--bounded-symbolic` opt-in.

`example-tool` uses generic analysis, a required nonrepeatable arity-one inline
`--config`, exact `["inspect"]`, symbolic `oneOf` for config-a/config-b below
`$HOME/.config/example-tool`, independent option-coordinate within coverage,
and an option-value HOME grant. Separate literal controls use `/etc/example-tool`.

`mktemp` declares only required nonrepeatable `-d` and nonrepeatable arity-one
non-inline `-p`. No-parent literal templates require the absolute known-value
regex `/.*/task[.]X{6}` plus tmp/macOS path glob coverage. Symbolic templates
require literal `--`, `oneOf: ["$TMPDIR/task.XXXXXX"]`, the argument grant, and
within-TMPDIR coordinate coverage.

Parent forms require exact basename `["task.XXXXXX"]`. Parent values and their
coordinates independently use bare symbolic exact `$TMPDIR`, literal exact
`/tmp`, or the approved tmp/macOS globs. Basename coordinates remain observed
with explicit `any: true`; no runtime joined path is inferred. An ask exact `[]`
guards missing templates. These profiles grant no relative implicit templates,
arbitrary names, `-u`, `-t`, assignments, redirects, or uncovered children.

Contract checks MUST cover schema/loader parity, per-occurrence and byPosition
coverage, context separation, path-coordinate independence, unsupported source
forms, exact/prefix cardinality, unknown restrictions, redirect controls, Unicode,
glob anchoring and budgets, and real emitted verdict v3 consumer acceptance.
