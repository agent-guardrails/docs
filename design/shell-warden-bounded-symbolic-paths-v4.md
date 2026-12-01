# Design: bounded symbolic paths and configuration v4

Status: Draft for review · 2026-12-01. This proposes the next configuration
contract; none of the new syntax or semantics is claimed for checker 0.7.0.

- Tracking: https://github.com/agent-guardrails/docs/issues/65
- Decision: [ADR-0028](../adr/0028-bounded-symbolic-path-selectors.md)
- Baseline: https://github.com/agent-guardrails/shell-warden/releases/tag/v0.7.0
- Current contract: [configuration](../spec/shell-warden/06-engine-config.md),
[parsing](../spec/shell-warden/07-command-parsing.md), and
[contextual parameters](../spec/shell-warden/12-contextual-parameters.md).

## 1. Scope and guarantee

Extend the existing value/path selectors and their shared matcher to authorize
specified expressions relative to a named symbolic root. HOME and TMPDIR are
examples, not privileged names or sources of checker environment values.

The guarantee is **lexical expression confinement**, not verification of the
variable's effective value, an absolute runtime location, filesystem identity,
or symlinks. An unset, empty, changed, non-exported, or option-looking variable
does not become known. Source-role restrictions remain important for this reason.

There is no new `parameterPath` selector, HOME-specific rule, raw-shell matcher,
environment snapshot in the letter, shell execution, or mktemp analyzer.
The existing redirect target kind named `parameterPath` remains a classification,
not a second selector language.

Configuration advances from v3 to v4. The letter stays v1 and the verdict stays
v3: their existing parameter/expression classification and uncertainty diagnostics
can describe the chosen solution. The checker accepts only the new active
configuration version; unsupported versions fail before letter evaluation.

## 2. Baseline evidence

The following links are pinned to 0.7.0, rather than a moving implementation:

| Evidence | Consequence |
|---|---|
| [ParameterWord](https://github.com/agent-guardrails/shell-warden/blob/v0.7.0/src/checker/parameter.rs#L16) | Name, decoded literal suffix, and form already exist. |
| [ArgToken](https://github.com/agent-guardrails/shell-warden/blob/v0.7.0/src/checker/evidence.rs#L62) and [option occurrences](https://github.com/agent-guardrails/shell-warden/blob/v0.7.0/src/checker/options.rs#L13) | Option parsing already retains typed consumed values. |
| [Matcher option view](https://github.com/agent-guardrails/shell-warden/blob/v0.7.0/src/checker/matcher.rs#L122) and [pipeline projection](https://github.com/agent-guardrails/shell-warden/blob/v0.7.0/src/checker/pipeline.rs#L570) | Converting values to `(String, bool)` loses parameter identity. |
| [Path coordinates](https://github.com/agent-guardrails/shell-warden/blob/v0.7.0/src/checker/pipeline.rs#L592) | Coordinates likewise retain only displayed text and resolvability. |
| [Argument predicate](https://github.com/agent-guardrails/shell-warden/blob/v0.7.0/src/checker/matcher.rs#L318) and [exact coverage](https://github.com/agent-guardrails/shell-warden/blob/v0.7.0/src/checker/matcher.rs#L1218) | Ordinary exact is an anchored prefix; only allow coverage checks total length. |
| [Selectors](https://github.com/agent-guardrails/shell-warden/blob/v0.7.0/src/checker/grammar.rs#L439) | String and path selectors already form a shared closed vocabulary. |

These are contract changes, not a parser bug fix. In particular, a v3 ask with
`arguments.exact: []` deliberately matches any positional list.

## 3. One typed value and one matcher

Use a shared internal value view with three cases:

```text
Literal(decoded text)
Parameter(ParameterWord { name, suffix, form })
Opaque(retained source evidence)
```

Keep spans, source-role evidence, and display text as metadata. Do not recover a
parameter by parsing display text, replacement markers, or a reconstructed shell
word. A successful expression comparison leaves `resolvable` false and the
structural classification `parameter`.

Pass this view from `options.rs` through `pipeline.rs` into both
`OptionOccurrenceView` and `PathCoordinateObs`. Positional values, consumed
separate values, and source-proven inline values use the same matcher entrypoint.
The inline candidate becomes a value only when the declared option grammar
establishes that role. A candidate consumed by another option or occurring after
the operand boundary is not reinterpreted.

The common matcher returns `match`, `no-match`, or `unknown`. Ordinary predicates
compose those results; allow coverage accepts a definite match only, plus the
existing context gates and complete coverage proof. It does not have a second
boolean implementation of symbolic matching.

Keep canonical option ID, occurrence, and value ordinal attached to every value.
`options.values` retains its ordinary existential meaning. In contrast,
`options.allowed[].values.each` and `byPosition` check every value of every
covered occurrence. A matching first occurrence cannot cover a later mismatch.

## 4. Compile policy expressions at load time

### 4.1 Exact expressions in oneOf

V4 `oneOf` entries compile to either a literal or a symbolic expression:

```json
{
  "oneOf": [
    "$HOME/.config/example-tool/config-a.yaml",
    "${HOME}/.config/example-tool/config-b.yaml"
  ]
}
```

A leading `$NAME` or `${NAME}` denotes one complete case-sensitive identifier
followed by a literal suffix. Parse the longest identifier. The two spellings
normalize to the same variable identity; HOME, HOME_BACKUP, and home differ.
For expression equality compare that identity and the entire decoded suffix,
without path normalization. Quote/form eligibility comes from command evidence
and its context gate, not from the policy string.

Policy strings are data, not shell programs. JSON decoding is the only escape
decoding. A leading dollar reserves the expression form; malformed references,
parameter operators, additional dollar references, and command-substitution
syntax in that form fail policy validation instead of falling back to literals.
This first policy-expression grammar excludes dollar signs and backticks in its
suffix. Ordinary strings not beginning with dollar remain literals.
Existing literal `$` use is handled explicitly by migration, below.

No separate template object or expression regex is introduced. String-valued
selectors use this same compilation wherever the existing grammar exposes them;
identifiers, executable spellings, and ordinary argument sequence strings are
not expression selectors.

| Comparison | Result |
|---|---|
| Symbolic oneOf entry, parameter with equal name and suffix | Match |
| Symbolic oneOf entry, parameter with different name or suffix | No-match |
| Symbolic oneOf entry, literal `'$HOME/…'` command argument | No-match |
| Literal oneOf entry, known literal value | Existing exact string comparison |
| Literal oneOf entry, unknown parameter value | Unknown runtime comparison |
| Regex, unknown parameter value | Unknown runtime comparison |

Combine alternatives by three-valued disjunction. An unrelated literal alternative
does not prevent a matching symbolic alternative from succeeding. Regex continues
to inspect a known effective value, never the displayed expression.

`expansions.optionValues: ["HOME"]` is still required for the config example.
Argument, assignment, and redirect grants remain separate, local to the same
allow rule. A symbolic selector does not itself grant any expansion context.

### 4.2 Shared path representation

Project a typed value into a path whose root is either:

- an absolute lexical root, with relative literal values joined to letter cwd; or
- a symbolic variable identity with a literal suffix, never joined to cwd.

A symbolic path suffix is empty or begins with `/`. An expression such as
`${HOME}-backup` can be matched by oneOf but is not a path under the HOME root.
The projection retains whether the original suffix was empty.

Normalize literal components as today. For a symbolic suffix, discard empty and
`.` components and process `..` with a stack rooted at the variable. Popping an
empty stack records an unprovable root escape; do not clamp it, drop it, or
convert it to an absolute path. It cannot satisfy bounded path coverage.
The original parameter evidence remains available to other predicates.

Policy path roots are canonical absolute paths or canonical symbolic paths.
Reject noncanonical dot/parent components in policy roots rather than silently
changing the author's selector. Existing absolute-path validation remains.

### 4.3 exact, within, outside, and coordinate coverage

`path.exact` compares normalized paths under comparable roots. For a bare
symbolic-root selector, such as `{"path":{"exact":"$TMPDIR"}}`, require the
observed parameter's suffix to be empty. `${TMPDIR}` qualifies; `$TMPDIR/`,
`$TMPDIR/.`, and `$TMPDIR/a/..` do not acquire that exact root-only permission.
This preserves the requested distinction between the root expression and a
suffix that happens to normalize to it.

`path.within` uses inclusive, component-boundary containment, retaining the
existing meaning of within: the root itself and its lexical descendants qualify.
For example, `$TMPDIR/task.XXXXXX` is within `$TMPDIR`; `$TMPDIR2/task.XXXXXX`
does not prove that relation. A sibling such as `$HOME/config-other` is not
within `$HOME/config`.

The existing outside selector is the complement of within only when roots are
comparable and normalization succeeds. Unknown comparisons stay unknown under
negation. There is no assumption that different variable names identify
disjoint directories.

| Root comparison | Path result |
|---|---|
| Literal versus literal | Existing lexical comparison |
| Same symbolic variable | Compare normalized suffixes |
| Different symbolic variables | Unknown |
| Symbolic versus absolute literal, either direction | Unknown |
| Symbolic normalization escapes above its root | Unprovable; no bounded allow, unknown restriction |

In particular, HOME alone proves nothing about `/home/example`. No root is
resolved using the checker process environment or preceding shell assignments.

`path` token selectors and `paths` coordinate entries call the same path matcher.
An option value matching oneOf still needs separate coverage of every declared
option-value path coordinate. An argument coordinate never covers an option
coordinate or redirect. Existing value-independent `any: true` remains explicit
and does not become a confinement assertion.

### 4.4 Common path glob

Add exactly one `glob` arm to `PathSelector`, `PathEntry`, and their shared
internal policy representation:

```json
{"path": {"glob": "/tmp/**"}}
```

```json
{
  "coordinate": {
    "optionValue": {"option": "parent", "occurrence": "all", "valueOrdinal": 1}
  },
  "glob": "/private/var/folders/*/*/T/*"
}
```

Match the entire normalized lexical path, not a substring or raw shell source.
For symbolic paths, first establish the same root identity, then match the
normalized suffix. Literal/symbolic and different-symbolic-root comparisons
remain unknown, just as for within.

- `*` matches zero or more Unicode scalar values, including `/`.
- `?` matches exactly one Unicode scalar value.
- Every run of stars, including `**`, is equivalent to one `*`.
- All other characters are literal. There are no character classes, braces,
  escape operators, filesystem enumeration, or shell expansion.
- There is no raw-matcher shortcut for a trailing `" *"`.

Thus `/tmp/**` cannot match `/tmp2/task.XXXXXX` or normalized
`/tmp/../etc/task.XXXXXX`. Its required trailing slash means it does not match
the normalized root `/tmp` itself. A parent policy can use `exact: "/tmp"` for
that case. The macOS example is deliberately whole-string matching: stars can
span multiple components, so it is not a fixed directory-depth assertion.

Require an absolute or symbolic root, canonical literal separators, and no
whole `.` or `..` components in policy patterns. Do not normalize a wildcard
followed by `..` as though the wildcard denoted one component. Normalize the
observed path before matching. A quoted literal asterisk in command data is
still a literal character; an unparsed shell glob remains opaque.

Compile patterns at policy load, collapsing star runs. Reuse the 4096-byte
path-policy bound; a new glob comparison also bounds its normalized subject to
4096 UTF-8 bytes and returns unknown when that proof budget is exceeded.
Use bounded, non-backtracking matching with at most O(pattern × subject) work
and O(pattern) scratch space. Existing configuration, rule, evidence, and letter
limits bound the number of comparisons. Fixtures cover both boundary lengths
and repeated-star adversarial cases. No new configurable limit is needed.

## 5. Whole-list exact and restrictive uncertainty

In v4, exact compares length before element values for every action and ordinary
fallback hint. Prefix compares only the listed beginning. Sequence entries stay
literal strings; expression constraints use oneOf/path through token selectors.

| Predicate | Observed positionals | Result |
|---|---|---|
| `exact: []` | `[]` | Match |
| `exact: []` | `["task.XXXXXX"]` | No-match |
| `exact: ["select"]` | `["select", "target"]` | No-match |
| `prefix: ["select"]` | `["select", "target"]` | Match |
| `prefix: []` | Any list | Match |

For allow, prefix still needs explicit remainder coverage. Ordinary predicates
still reject that allow-only remainder form. `remainder.each` universally checks
observed remaining values and is true for an empty remainder; it never proves
that a required operand exists.

Retain the complete-rule three-valued algebra and part-local ask floor. An
applicable ask/deny comparing a parameter to an unknown runtime location prevents
automatic allow. A known false conjunct, including an exact length mismatch,
can conclusively rule that restriction out. Unknown deny is not a deny vote,
and known deny still dominates. No diagnostic truncation can remove the floor.

## 6. Reference profiles

These are specifications for policy-only fixtures, not runnable v3 configuration.
All command examples below are checker input data, never commands to execute.
Use `generic-v1`, default ask, a no-redirect bundle, `environment.none`,
`facts.none`, and `nestedParts.none`. Unknown executables, extra options, and
uncovered pipeline/chain children therefore retain confirmation requirements.

### 6.1 example-tool

Declare `config` with aliases `["--config"]`, arity 1, and inline enabled.
Declare its option-value path source for every occurrence and value ordinal 1.
The allow rule requires exactly `arguments.exact: ["inspect"]` and:

```json
{
  "options": {
    "allowed": [{
      "option": "config",
      "required": true,
      "repeatable": false,
      "values": {
        "each": {
          "oneOf": [
            "$HOME/.config/example-tool/config-a.yaml",
            "$HOME/.config/example-tool/config-b.yaml"
          ]
        }
      }
    }]
  },
  "paths": {
    "all": [{
      "coordinate": {
        "optionValue": {"option": "config", "occurrence": "all", "valueOrdinal": 1}
      },
      "within": "$HOME/.config/example-tool"
    }]
  }
}
```

Place `expansions: {"optionValues":["HOME"]}` on that rule. A separate literal
control rule uses the same fixed grammar and two explicit absolute config paths,
for example `/etc/example-tool/config-a.yaml` and `config-b.yaml` under that
directory, with corresponding absolute coordinate coverage.

Exercise both suffixes, both `$HOME`/`${HOME}` spellings, and both separate/inline
forms, including:

```sh
example-tool --config "$HOME/.config/example-tool/config-a.yaml" inspect
example-tool --config="${HOME}/.config/example-tool/config-b.yaml" inspect
```

Repeat with `byPosition` coverage and a synthetic fixed-arity multi-value option
to prove that the shared matcher checks every ordinal, not merely this fixture's
single value.

### 6.2 mktemp

Declare only `directory` (`-d`, arity 0) and `parent` (`-p`, arity 1,
inline disabled). Allow entries are nonrepeatable; require `directory` for the
bounded directory-creation fixture. The agreed name is `task.XXXXXX`: exactly
six trailing X characters. Additional name families require explicit policy
changes rather than an unrestricted basename wildcard.

Declare positional path sources from index 0 and the parent option's value.
Use separate allow rules for these forms:

| Form | Argument proof | Parent/location proof |
|---|---|---|
| No `-p`, absolute literal template | `prefix: []`, remainder each known-value regex `/.*/task[.]X{6}` | Every argument coordinate matches `/tmp/**` or `/private/var/folders/*/*/T/*` through separate rules. |
| No `-p`, symbolic template after literal `--` | `prefix: []`, remainder each oneOf `["$TMPDIR/task.XXXXXX"]`; argument grant TMPDIR | Every argument coordinate is within `$TMPDIR`. |
| Required `-p`, symbolic parent | `exact: ["task.XXXXXX"]` | Every parent value and its coordinate use `path.exact: "$TMPDIR"` / coordinate `exact: "$TMPDIR"`; option-value grant TMPDIR. |
| Required `-p`, literal parent | `exact: ["task.XXXXXX"]` | Every parent value and its coordinate use the same explicit tmp-root exact/glob selector. |

The absolute-value regex in the first form is important: cwd joining alone
would otherwise allow an implicit relative template whenever cwd is under tmp.
It does not run on the symbolic expression. Both no-parent rules exclude `-p`
from their allowed option set.

For literal parents, include exact `/tmp` and the agreed glob descendants under
`/tmp/**` and `/private/var/folders/*/*/T/*`, with separate rules as needed.
Normalize before glob matching, including for parent values.

In the `-p` rules, the argument source is a basename, not a final cwd-relative
destination. Retain its coordinate with explicit value-independent `any: true`
coverage; exact literal argument matching proves it is `task.XXXXXX`, while
the parent option's independently bounded value and coordinate provide the
location restriction. Do not infer a joined runtime path or use cwd containment
as evidence for this form.

Add an ask rule with `arguments.exact: []` and a message requesting an explicit
template. This guards the empty universal remainder in the no-parent rules.
Each remainder checks every supplied template; it is not an implicit exactly-one
cardinality constraint. The parent forms have exactly one basename by exact.

Positive fixture commands include:

```sh
mktemp -d /private/var/folders/ab/user/T/example/task.XXXXXX
mktemp -d /tmp/task.XXXXXX
mktemp -d /tmp/example/task.XXXXXX
mktemp -d -- "$TMPDIR/task.XXXXXX"
mktemp -d -p "$TMPDIR" task.XXXXXX
mktemp -d -p "${TMPDIR}" task.XXXXXX
mktemp -d -p /tmp task.XXXXXX
mktemp -d -p /private/var/folders/ab/user/T/example task.XXXXXX
```

`-u`, `-t`, environment assignments, relative implicit creation, arbitrary
parents, and basename slashes receive no allow from these profiles. Inherited
runtime TMPDIR is not checked: the symbolic permission remains an expression
guarantee, while explicit assignment substitution is independently uncovered.

## 7. Behavior-preserving migration

Provide an explicit offline migration operation, outside the active checker
evaluation path. The old policy and pinned 0.7.0 checker remain inputs to the
verification harness; they are not a second runtime mode of the new checker.

| V3 construct | V4 migration |
|---|---|
| Allow `arguments.exact` | Retain exact and its list |
| Ask/deny `arguments.exact` | Rename to prefix, retain list |
| Ordinary fallbackHints `arguments.exact` | Rename to prefix, retain list |
| Existing prefix | Retain prefix and its existing remainder where applicable |

Transform only these argument sequence fields, not every key named exact.
Preserve profile/rule IDs, actions, messages, order, grants, other selectors,
and disjoint configuration assembly. In particular, migrate old ask exact `[]`
to prefix `[]`. Intentionally changing it to v4 exact `[]` is a later,
separately reviewed policy change.

Audit every selector whose string interpretation changes. The initial migrator
stops on any dollar-bearing legacy string in those fields, naming source file,
profile/rule or bundle, JSON pointer, and the original value. It emits no usable
partial v4 policy. It never silently turns a literal into a parameter grant.
An owner can explicitly preserve a literal through a whole-value escaped regex
where that existing selector is equivalent, or choose another reviewed policy;
the migrator does not guess. Unchanged literal argument sequences and unrelated
metadata are not rewritten as expressions.

After all inputs pass the audit, migrate the version and selectors, validate
against v4 schema and Rust semantics, and validate assembled policies. No
implicit translation, mixed v3/v4 assembly, or version-only checker swap exists.

Run identical permission letters, with identical cwd, against:

1. Checker 0.7.0 with the original v3 policy.
2. The new checker with only the behavior-preserving migrated policy.

Compare every command verdict and the aggregate letter verdict. Classification
remains truthful; matched/rejected diagnostic placement may differ because exact
length mismatch is now detected before allow coverage. Do not require byte-equal
diagnostic envelopes. Include deny `exact: ["remove"]` with `remove target`,
ask exact `[]`, fallback hints, empty operands, and existing parameter grants.
Any verdict difference blocks acceptance and is investigated before new grants.

Only after that gate, add the new reference-profile allowances and run a separate
battery. Never use newly allowed commands to excuse a migration difference.

## 8. Acceptance and drift protection

Use the real checker binary with fixed argv and permission-letter stdin. The
harness does not evaluate the sample text in a shell, invoke example-tool or
mktemp, create example directories, or rely on environment values.

All of these inputs ask under the bounded reference fixture:

```sh
example-tool --config "$HOME/other.yaml" inspect
example-tool --config "$HOME/.config/example-tool/../../../other.yaml" inspect
example-tool --config "$OTHER/.config/example-tool/config-a.yaml" inspect
example-tool --config '$HOME/.config/example-tool/config-a.yaml' inspect
example-tool --config "$HOME/.config/example-tool/config-a.yaml" modify
mktemp
mktemp -d task.XXXXXX
mktemp -d /tmp/../etc/task.XXXXXX
mktemp -d -p "$TMPDIR/../../etc" task.XXXXXX
mktemp -d -p "$TMPDIR" ../task.XXXXXX
mktemp -d -- "$PWD/task.XXXXXX"
```

Also cover:

- Every positive spelling/form cross-product; literal absolute controls; Unicode.
- Missing config, missing option values, extra positionals, repeated same/alias
  options, a later uncovered value, byPosition arity mismatch, and inline opt-out.
- Missing grants, grants from a different rule/context, and an uncovered path
  coordinate despite a matching option value. Keep parameter/expression verdicts.
- HOME_BACKUP/home, single-quoted or escaped-dollar literals, quote concatenation,
  multiple variables, operators such as `${HOME:-/tmp}`, command/arithmetic/process
  substitution, dynamic option names, and a consumed `--` that is not a boundary.
- `-p "$TMPDIR/"`, root escape, sibling prefixes, normalized traversal, too few X,
  unapproved names, `-u`, `-t`, and the relative-template case with cwd inside tmp.
- Empty lists versus an empty quoted argument, exact/prefix for all actions,
  vacuous remainder coverage, and fallback-hint migration.
- Unknown absolute/different-variable path comparisons, outside of unknown,
  an applicable restrictive ask floor, a conclusively false restriction,
  known deny dominance, and truncation retaining uncertainty.
- Assignments before and beside commands, every redirect structure/target
  obligation, pipeline/chain/wrapper/substitution children that remain uncovered.
- Glob full anchoring, slash-crossing stars, zero-width stars, `**` equivalence,
  scalar-width `?`, no raw trailing-space shortcut, policy pattern validation,
  bounds, opaque shell globs, and identical results in token/coordinate uses.
- A dedicated redirect-policy control using the same path matcher, retaining its
  operator/FD/occurrence/target-kind checks. This addresses the shared vocabulary
  question in https://github.com/agent-guardrails/shell-warden/issues/72.

One coordinated implementation change updates:

| Surface | Required work |
|---|---|
| Canonical docs | Promote accepted behavior into configuration, parsing, contextual-parameter, processing, and security specifications. |
| Schema and vectors | Add config v4, closed selector arms and validation fixtures; preserve historical v3 and unchanged letter/verdict versions. |
| Rust | Update `evidence.rs`, `options.rs`, `pipeline.rs`, `matcher.rs`, `grammar.rs`, and `config.rs`; reuse parameter recognition without expanding supported shell syntax. |
| Policy tooling | Update `examples/configs/policy-builder.cjs`, reference policy, explicit migration, and `verdict-battery.cjs`. |
| Conformance | Keep schema generation, Rust grammar/loader checks, mirrored vectors, real-checker batteries, and migration comparison aligned on one active version. |
| Integration/docs | Validate real emitted v3 verdicts through the existing consumer; document upgrade ordering and expression-only guarantees. |

Do not broaden this change into unrelated fixes for
https://github.com/agent-guardrails/docs/issues/36 or
https://github.com/agent-guardrails/shell-warden/issues/54. Their current behavior
is evidence for the migration battery; any additional behavior change needs an
explicit decision rather than being hidden in migration.

## 9. Delivery gates

The owner placed this initiative ahead of MCP on 2026-12-01. Its canonical
sequence and visualization dates live on
https://github.com/orgs/agent-guardrails/projects/1/views/4, not in a second roadmap.

1. Review this design and ADR before implementation.
2. Create linked, review-sized contract/implementation and verification follow-ups.
   Keep contract, schema, policy tooling, and checker behavior coordinated.
3. Before closing the design ticket, make all unfinished follow-ups native
   blockers of https://github.com/agent-guardrails/.github/issues/51 and
   https://github.com/agent-guardrails/docs/issues/59.
4. Accept behavior-preserving differential replay before new-grant batteries.
5. Complete review and required checks before release or policy deployment.

Design completion alone does not unblock MCP or claim a checker implementation.
