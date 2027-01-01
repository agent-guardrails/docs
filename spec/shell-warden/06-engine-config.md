# 06 — Checker Configuration: Command Profiles (v4)

Version 4.3 · 2026-12-27 · Optional allow-rule `check` follows
[14 — Restriction-only script checks](14-prechecks.md). Bounded symbolic selectors and exact-list semantics follow
[13 — Bounded symbolic paths](13-bounded-symbolic-paths.md). Contextual parameters follow
[ADR-0026](../../adr/0026-contextual-parameter-evidence.md) and
[12 — Contextual parameters](12-contextual-parameters.md). This specification and
`schemas/shell-warden.config.v4.schema.json` define the current configuration
contract. The schema is maintained directly; native v4 fixture recipes and
structural grammar checks verify it independently.

Executable spelling and wrapper coverage revision:
[ADR-0025](https://github.com/agent-guardrails/docs/blob/main/adr/0025-explicit-same-name-executable-spellings.md),
coordinated under https://github.com/agent-guardrails/docs/issues/51 and
https://github.com/agent-guardrails/shell-warden/issues/73.

Schema: `schemas/shell-warden.config.v4.schema.json` (`defaults`, `limits`, `redirectPolicies`,
`profiles`). Evaluation reads v4 only. Policy adoption and validation follow 13 §13.6;
there is no built-in migration, automatic translation, or compatibility evaluator.

The checker owns ALL policy: recursive parsing and executable-part extraction
(`07-command-parsing.md`), action-sensitive rule matching and verdict composition
(`08-request-processing.md`). Policy matching remains declarative and checker-owned.
An allow rule's optional trusted check runs before static rule matching (14).
It can change only a covered vote from allow to ask or deny according to
`check.onFailure` (default deny); it cannot change the matcher or produce evidence.

## 6.1 Config file & trust

| | |
|---|---|
| Path | `$XDG_CONFIG_HOME/shell-warden/config.jsonc` — default file, user-global only (ADR-0003); fallback `~/.config/shell-warden/config.jsonc` |
| Override | Repeatable `--config FILE` argv; every explicit path is absolute after `{env:NAME}` expansion. Explicit files suppress default-path loading. |
| Trust | Each file IS executable policy; a repository can never supply it (ADR-0003). The hook validates its unchanged configuration posture per 04 §4.3 |

**No reload machinery**: the checker re-reads and re-validates the file on every spawn (02
§2.5). Strict validation: unknown keys (closed JSON Schema plus `denyUnknownFields`-equivalent
strictness), wrong types, cap violations, unresolved cross-references ⇒ config invalid ⇒
exit 2 (never fail-open, 09 I3). Valid comments (`jsonc`) are allowed; a JSONC syntax error is
invalid config. The `configBytes` cap is checked on the raw file bytes before parsing.

### 6.1.1 Explicit-file assembly

[ADR-0024](https://github.com/agent-guardrails/docs/blob/main/adr/0024-disjoint-shell-warden-config-assembly.md)
selects disjoint structural assembly, not overlays or independent-policy
intersection. Design:
https://github.com/agent-guardrails/docs/issues/39.
Implementation:
https://github.com/agent-guardrails/shell-warden/issues/51.
Contract tracking:
https://github.com/agent-guardrails/docs/issues/40.

- Without explicit paths the checker MUST retain the existing XDG/HOME default.
  With any explicit paths it MUST read only those files, in argument order; it
  MUST NOT discover repository-local policy.
- The checker MUST expand `{env:NAME}` separately for every explicit path and
  require an absolute result. Unset variables and unreadable paths invalidate
  the input set. It MUST canonicalize paths and reject repeated canonical
  paths, including symlink aliases. Distinct hard links are distinct inputs.
- Each file MUST be a complete, independently valid v4 document. Empty bytes,
  `{}`, and incomplete fragments are invalid; complete policies with empty
  `profiles` are valid. Duplicate object keys remain invalid. A reference MUST
  resolve within its own file; assembly MUST NOT repair unresolved references.
- Decoded `defaults` MUST be equal, including the optional message and default
  redirect-policy name. Omitted optional members keep their normal decoded
  defaults. There is no last-file-wins precedence.
- The checker MUST concatenate profiles in argument order and reject duplicate
  profile IDs and executable spellings, even for identical profiles. Profile
  grammars, rules, and fallback hints MUST NOT be extended or replaced. Rule
  and hint IDs retain profile-local uniqueness; equal IDs in different
  profiles are permitted. Option aliases likewise remain profile-local.
- Named redirect policies MUST be unioned. A shared name MUST have an equal
  decoded definition in every file that declares it; conflicting definitions
  invalidate the set. Equality preserves list order. Bundles MUST NOT be
  extended or replaced by another input file.
- Every effective limit MUST be the minimum across all files, with omitted
  limit members retaining engine maxima. Every configured value MUST be a
  positive integer no greater than its engine maximum. `configBytes` MUST
  bound the sum of original file bytes, including comments; file reads MUST be
  bounded by the engine maximum before parsing. Profile and rule caps MUST
  apply to the assembled policy. Evidence and diagnostic caps retain their
  normal evaluation scope.
- The assembled policy MUST pass semantic validation before activation. All
  configuration loading MUST finish before stdin consumption or command
  evaluation. Any path, parse, schema, semantic, conflict, or aggregate-budget
  failure MUST exit 2 with empty stdout. No valid prefix may become active.
- Per-file errors MUST identify the source path. Conflicts MUST identify the
  conflicting field or identifier and both source paths. Aggregate-budget
  errors MUST identify the input set.

This operation intentionally adds coverage for newly configured executables.
It does not narrow an existing executable's policy. The hook configuration and
individual-file schema shape are unchanged.

Checks stay attached to their rules during assembly. All configuration
validation MUST finish before any check starts. Validation-only calls MUST NOT
execute checks (14 §14.2).

## 6.2 Top-level schema

```jsonc
{
  "version": 4,
  "defaults": {
    "action": "ask",
    "redirectPolicy": "no-redirects"
  },
  "redirectPolicies": {
    "no-redirects": {
      "redirects": { "none": true },
      "paths": { "none": true }
    }
  },
  "profiles": []
}
```

The optional `limits` object has `configBytes`, `profiles`, `rules`, `evidenceItems`, and
`diagnosticsBytes` keys only. Omitted keys use the maxima in the accepted design; configured
values are positive integers no larger than those maxima.

`defaults`, `redirectPolicies`, and `profiles` are REQUIRED. `defaults.action` and
`defaults.redirectPolicy` are REQUIRED inside `defaults`; the action MUST be `"ask"`, and the
policy name MUST resolve to a declared bundle. There is no implicit bundle. A configuration
that permits no redirects declares a named bundle whose `redirects` and `paths` are both
`{ "none": true }`.

## 6.3 Command profiles (executable selection and option grammars)

A **profile** owns the complete lexical grammar and policy for one executable. It has:

```jsonc
{
  "id": "git",                         // REQUIRED, 1–128 chars, unique
  "executables": ["git", "/opt/git"],  // REQUIRED, 1–8 exact spellings, globally unique
  "options": {                         // canonical option ID → aliases + arity (+ inline form)
    "force": { "aliases": ["--force", "-f"], "arity": 0 },
    "path":  { "aliases": ["-C"], "arity": 1, "inline": false }
  },
  "pathSources": [],                   // optional path-coordinate producers (§6.7, closed selectors)
  "redirectPolicy": { "mode": "inherit" },
  "analyzer": "generic-v1",            // optional closed analyzer id
  "rules": [],
  "fallbackHints": []
}
```

- **Executable selection is lexical.** The checker selects the profile whose `executables`
  contain the part's head token; the part's head MUST be a resolvable literal token. The head
  token is evidence of selection and is NOT part of the positional arguments (08 §8.2).
- Each `executables` entry MUST be a bare name without `/` or a normalized
  absolute POSIX path. Empty strings, bare `.`/`..`, relative paths, empty path
  components, trailing `/`, and `.`/`..` components MUST be rejected, not normalized.
  Each spelling MUST contain at most 4096 UTF-8 bytes and no NUL or ASCII control
  characters (U+0000–U+001F, U+007F). Spaces, Unicode, backslashes, and wildcard
  characters remain literal; no expansion, case folding, or Unicode normalization occurs.
- The distinct case-sensitive basename set MUST be a singleton or exactly one
  complete implementation-owned alias group: `node`/`nodejs` or `python`/`python3`.
  A union of groups or any unrelated pair MUST be rejected. Paths-only lists
  are valid; profile IDs and list ordering do not determine command identity.
  Each full spelling MUST have unique ownership, including across assembled
  explicit files; disjoint profiles MAY share basenames. Catalog groups assert
  modeled grammar compatibility, not binary identity, installed versions, or
  enrollment of any unlisted path.
- Selection MUST compare the complete decoded head without normalization or
  basename fallback. Enrolling `tool` and `/opt/tool` does not enroll `/tmp/tool`,
  `./tool`, or `/opt/./tool`. No PATH/filesystem lookup or migration mode exists.
- **Option grammar.** `arity` 0 is a flag; arity 1–4 consumes that many following tokens as
  values, regardless of their shape. Aliases (1–16 per option, each 1–32 chars) are exactly as
  they appear in argv and MUST be unique inside the profile; two aliases of one canonical ID
  normalize to repeated canonical occurrences. The inline form `--alias=value` is valid only
  for a declared arity-1 option with `"inline": true`. For arity zero and arities two through
  four, `inline` MUST be absent or `false`; those positive arities always consume separate
  following tokens. Variadic, minimum/maximum arity, and option remainder forms do not exist.
- **Invocation mode.** Optional `invocationMode` accepts only `"bash-noexec-v1"`.
  Every enrolled spelling MUST have basename `bash`, and the profile MUST declare
  alias `-n` with arity zero. This explicit opt-in enables the narrow syntax-check
  recognition in 07 §7.2. Omission preserves legacy Bash opacity. It is not inferred
  from option aliases or rule contents. Recognition changes the shared classification,
  including what restrictive rules and parent `nestedParts` predicates observe;
  owners MUST review classification-dependent restrictions when enabling it.
  Even with this mode enabled, an allow for a newly recognized noexec invocation
  MUST contain a matching `argv.exact` or `argv.byPosition` constraint (§6.7).
- **Analyzer.** `analyzer` names one closed built-in: `generic-v1`, `sed-v1`, `export-v1`,
  `xargs-v1`. They are versioned evidence producers, never extension points, never verdict
  issuers, never policy loaders (§6.7, 08 §8.4). Implementation-owned, versioned compatibility
  and fact-catalog tables validate analyzer/profile combinations, fact names, and fact types.
  `sed-v1` MUST bind only basenames `sed`; `xargs-v1` only `xargs`.
  Compatibility MUST be checked for every spelling, including singleton lists.
  `export-v1` MUST enroll only `["export"]`. Any path with basename `export`
  MUST be rejected, including with generic or absent analysis: it is not the
  modeled shell builtin. Other names MAY use generic or absent analysis.
  Specialized analysis uses the lexical basename after exact selection, so an
  enrolled `/opt/sed` retains the same modeled facts as `sed`.

`raw` predicates remain source-sensitive. Adding a spelling requires reviewing
raw ask/deny conditions; the checker MUST NOT rewrite them or canonicalize raw
source. Use typed argument/option predicates for spelling-independent restrictions.
Only emitted votes participate in deny dominance.

## 6.4 Rule schema (v4)

```jsonc
{
  "id": "git/deny-force-push",
  "action": "deny",
  "message": "Push without force, or create a branch and open a pull request.",
  "match": {
    "arguments": { "prefix": ["push"] },
    "options": { "presentAny": ["force"] }
  }
}
```

For every action (`allow`, `ask`, or `deny`), a rule ID MUST contain 1–128
Unicode scalar values and be unique within its profile. It MUST NOT contain
Unicode whitespace or U+FEFF. A rule `message`, when present, MUST contain
1–512 Unicode scalar values. On a failed check it provides the configured
fallback (14 §14.3). A `redirectPolicy` override is optional on allow rules only.

An allow rule MAY specify one `check` as a closed object with required
`command` and `timeoutMs` and optional `onFailure` (`"ask"` or `"deny"`;
default `"deny"`) (14 §14.2). Explicit null and checks on ask, deny or fallback
hints MUST be rejected. Check failure changes only a covered rule's vote, not
its declared action or coverage requirements.

Allow-only `expansions` grants independent variable-name lists for `arguments`,
`optionValues`, `redirectTargets`, and `assignmentValues` (12 §12.3). Omission grants nothing.
The object MUST NOT declare runtime values, repair missing coverage, or provide
permission to another rule or configuration file.

`match` is written once; its meaning depends on the action:

- **ask/deny**: an ordinary predicate set — existential or conjunctive, and it need not account
  for unrelated evidence (§6.6).
- **allow**: both the shape constraint and the total coverage proof (§6.7).

## 6.5 Matching vocabulary

| Element | Semantics |
|---|---|
| positional arguments | Literal or unresolved typed values remaining after the executable head, parsed options, and consumed option values are removed. Every unresolved value remains observed. Parameter operands need a literal grammar-recognized `--` boundary for allow (12 §12.3). |
| option occurrences | Matched by canonical option ID. Every occurrence and every one of its values remains a separate evidence item; repeated options are never collapsed to first/last. |
| `argv.exact` | Allow-only whole-list equality over decoded literal words after the executable head, before option parsing. Preserves original order, `--`, aliases, clusters, duplicates and empty words. Quotes/escapes are decoded; unresolved words cannot match. This is an additional constraint, not dimensional coverage. |
| `argv.byPosition` | Allow-only whole-list matching with one string-value selector per decoded argv word after the head. Lengths MUST agree and every word MUST be literal, even for `any`. No option-arity bound or independent dimensional coverage. |
| `arguments.exact` / `arguments.prefix` | Exact is whole-list equality for every action and hint, with length checked first. Prefix matches the listed beginning; allow prefix additionally needs remainder coverage. Sequence strings stay literal (13 §13.5). |
| `arguments.containsAny` | **∃ token × ∃ glob** — some positional token matches some listed glob. Ask/deny only. |
| `arguments.anyNot` | **∃ selected positional token** that fails one token selector; empty selection is no-match and negation preserves unknown (§6.6.1). Ordinary predicates only. |
| `raw` | Glob on the part's raw text (OpenCode-compatible): `*` = zero+ chars including spaces; `?` = one char; a trailing `" *"` also matches the bare command. Ask/deny only. |
| occurrence selectors | `"all"` or a positive 1-based occurrence number. |
| string-value selector | Exactly one of `{ "any": true }`, `{ "oneOf": [expression, ...] }`, or `{ "regex": pattern }`. Nonempty, duplicate-free oneOf compiles literal/symbolic expressions (13 §13.2). Regex remains whole-value known-value-only `re2-v1`. |
| token selector | One string-value selector or `{ "path": pathSelector }`. A path selector is exactly one of `exact`, `within`, `outside`, or `glob`, with an absolute or symbolic lexical root (13 §13.3–13.4). |

## 6.6 Action-sensitive `match`: ordinary predicates (ask/deny)

Multiple dimensions on one `match` MUST all hold (AND). A `match` with no dimensions matches
nothing for allow (invalid — §6.7) and is rejected for ask/deny when a present dimension is
empty.

| Dimension | Type (v4, wire names) | Ordinary meaning |
|---|---|---|
| `arguments` | `exact` / `prefix` (anchored sequences), `containsAny`, `anyNot` | as §6.5 and §6.6.1; an explicit `remainder` is an allow-only form and MUST be rejected on ask/deny |
| `options` | `presentAll`, `presentAny`, `absentAll` (canonical ID lists), `values` (map ID → `TokenSelector`) | presence tests over canonical IDs; `values` holds when any occurrence value satisfies its selector; every referenced ID MUST be a declared profile option; `none: true` requires no option at all and excludes presence/value conditions (the `allowed` coverage form is allow-only) |
| `environment` | `none` \| `any` \| `all` of `EnvironmentTest` (`name`, optional string-value `value`, `prefix`, `occurrence`) | exactly one of `none`/`any`/`all`; `any` = ∃ assignment × ∃ test, `all` = ∀ assignment ∃ test; `prefix: true` selects prefix assignments, `false` selects declarations |
| `redirects` | `none` \| `any` \| `all` of `RedirectTest` (`operator`, `sourceFd`, `targetKind`, `occurrence`) | omitted dimensions are unconstrained; target kinds are `literalPath`, `parameterPath`, and `fd`; `redirects` is invalid on allow (§6.7) |
| `paths` | `none` \| `any` \| `all` of `PathEntry` (coordinate + exactly one of `any: true`/`exact`/`within`/`outside`/`glob`) | `any: true` is value independent; comparable symbolic roots support lexical expression matching; unknown runtime/root comparisons remain unknown (13 §13.3) |
| `facts` | `none` \| `any` \| `all` of `FactTest` (`analyzer`, `version`, `name`, `occurrence`, typed `value`) | exactly one of `none`/`any`/`all`; every `name` and value type MUST agree with the closed catalog of the profile's declared analyzer |
| `nestedParts` | `none` \| `any` \| `all` of `NestedPartTest` (`relation`, `occurrence`, `profile`, `classification`, `verdict`) | exactly one of `none`/`any`/`all`; relation is the hyphenated closed wire enum; `profile` is a declared profile id or `"none"` |
| `classification` | one of `complete` \| `parameter` \| `opaque` \| `invalid` | the part's structural evidence state equals (07 §7.3), independently of rule grants |
| `raw` | string glob | the part's raw text matches; ask/deny only — MUST be rejected on allow |

### 6.6.1 Positional-range value failures

Ordinary argument matchers, including fallback hints, MAY contain:

```json
{
  "anyNot": {
    "coordinate": { "index": 1, "remainder": true },
    "value": { "regex": "/(?:.|\\n)*" }
  }
}
```

`anyNot` MUST contain exactly `coordinate` (a positional coordinate) and `value`
(a token selector, §6.5). It MUST NOT appear on allow. The existing token selector
validation and comparison semantics apply to every arm, not only regex.

The index is zero-based in the ordered positional list after option parsing,
excluding the executable head, parsed options, and all their consumed values.
It MUST be an integer from 0 through 4294967295. With omitted or false `remainder`,
the coordinate selects only that index, if present. With `remainder: true`, it
selects the inclusive suffix starting at that index. Indexes at or beyond the
list length select nothing. These are the same coordinates used by argument
path sources; selecting a token here does not require or create path evidence.

The predicate MUST existentially combine the negated shared token comparisons:
any definite failure is match; all definite successes are no-match; otherwise
the result is unknown (12 §12.5). The empty selection MUST be no-match, while an
empty string token remains an observed value. A known mismatch dominates unknown
comparisons regardless of token order. Other argument conditions and match
dimensions remain conjunctive; `exact` and `prefix` remain mutually exclusive.
An ordinary `arguments.remainder` MUST be rejected even alongside `anyNot`.

No-match grants no permission. An applicable unknown deny/ask predicate retains
the restrictive ask floor, not a matched vote; a conclusive deny still dominates.
Invalid selectors, regexes, coordinates, unknown fields, or explicit nulls MUST
fail configuration loading.

For `rg pattern PATH…`, human “second positional onward” maps to index 1. For
`rg -e pattern PATH…`, declare the arity-one option `regexp` with aliases `-e`
and `--regexp` and `inline: true`; human “first positional onward” maps to index 0.
Use `options.absentAll: ["regexp"]` with the first rule and
`options.presentAny: ["regexp"]` with the second. Repeated and inline option values
are excluded by the ordinary parser; other value-taking options need declarations
too. These two forms do not cover every rg mode.

The illustrated regex matches the whole decoded value starting with `/`, including
newline-bearing paths. `^/` alone does not test a whole value, and lexical path
normalization cannot distinguish relative from absolute *spelling*. An empty
range does not deny implicit cwd search; a policy requiring explicit paths needs
a separate condition. Regex on an unresolved parameter is unknown, never a test
of its display spelling.

This additive vocabulary keeps configuration v4, letter v1, and verdict v3.
Existing allow remainder coverage is unchanged. Older checkers reject `anyNot`;
policies using it MUST be removed or adapted before downgrading.

## 6.7 Allow: the coverage proof

An allow `match` is simultaneously the shape constraint and the total coverage proof. The
checker first validates the action-sensitive shape, then validates that every observed
security-relevant item is universally covered; a rejected allow emits no vote and records its
coverage failure (08 §8.3). The following are REQUIRED of every allow rule:

- Optional classification filters select `complete` or `parameter`; opaque and invalid
  MUST NOT allow. No `raw` predicate; `match.redirects` is absent — redirect
  coverage comes exclusively from the effective redirect policy (§6.8).
- An explicit `arguments` policy: `exact`, or `prefix` plus an explicit `remainder` —
  `{"none": true}` (no further arguments) or `{"each": tokenSelector}` (every remaining
   positional token satisfies one string-value or lexical-path selector). `containsAny` and `anyNot` have no
  allow spelling. `prefix` without `remainder` and `exact` with `remainder` are invalid.
- An explicit `options` policy: `{"none": true}`, or `{"allowed": [entry, ...]}`. Each entry
  references a declared canonical profile option and states `required` and `repeatable`;
  `required: true` + `repeatable: false` means exactly one occurrence. Every observed
  occurrence satisfies one entry by canonical ID; every consumed or inline value satisfies the
  entry's `values` selector. `{"each": tokenSelector}` applies one selector to every value of
  every occurrence. `{"byPosition": [tokenSelector, ...]}` has exactly the declared arity's
  number of entries and applies its zero-based array entries to one-based value ordinals. A
  positive-arity entry MUST carry `values`; a zero-arity entry MUST NOT. Canonical option IDs
  MUST be unique within `allowed`. Unknown or unlisted options prevent the allow.
- An explicit `environment` policy: `{"none": true}` or `{"all": [entry, ...]}` — every
  assignment occurrence is covered by an `EnvironmentPolicy` with required `name`, `prefix`,
   and `occurrence`, plus a string-value selector. Unresolved parameter values require
   an explicit successful value selector and that rule's assignment-value gate (13 §13.2).
- An effective redirect policy (§6.8) covers every redirect occurrence structurally — source
  FD (including the explicit `"default"` selector), operator, occurrence, and target kind —
   and every literal or supported parameter target through redirect-coordinate path coverage.
   Parameter targets require `parameterPath`, successful path coverage, and their context gate (12 §12.4).
- An explicit non-redirect `paths` policy: `{"none": true}` or `{"all": [entry, ...]}` over
  the coordinates produced by `pathSources` or the analyzer's fact catalog — never over
  redirect coordinates. `exact` compares the complete normalized lexical path;
  `within`/`outside` are lexical component comparisons on cwd-joined, dot-dot-normalized
  paths (`/work/repo2` is NOT within `/work/repo`, 07 §7.6).
  An unresolved coordinate MUST remain observed and requires definite symbolic-path
  or explicit `any: true` coverage plus its rule-local context permission.
  Glob and symbolic normalization follow 13 §13.3–13.4; display text is never a runtime value.
- An explicit `facts` policy: `{"none": true}` or `{"all": [entry, ...]}` — every emitted fact
  is covered by required analyzer ID, analyzer version, fact name, occurrence, and a typed-value
  selector. Typed values use exactly one of `any`, scalar `exact`, `string`, bounded `integer`,
  bounded `number`, exact `boolean`, or lexical `path`; no type coercion occurs.
- An explicit `nestedParts` policy: `{"none": true}` or `{"all": [entry, ...]}` — every nested
  executable part is covered by required `relation`, `occurrence`, `profile`, `classification`,
  and reduced `verdict`.

A rule MAY additionally constrain `match.argv` with exactly one closed alternative:

- `{"exact": [literalString, ...]}`: length and every decoded word MUST equal
  the original argv after the executable head. Strings are literal, not globs
  or symbolic expressions.
- `{"byPosition": [stringValueSelector, ...]}`: length MUST equal that same
  whole sequence. Every word MUST be resolvable literal evidence before its
  selector is applied, including `any`. A parameter or unresolved word MUST NOT
  match, even with an independent expansion grant. The existing `any`, `oneOf`,
  and whole-value `re2-v1` regex semantics and limits apply. `any` accepts an
  empty literal; it does not waive the literal-evidence condition.

Both arrays MAY be empty or contain repeated entries. Option-value arity limits
do not apply to argv positions. No prefix, remainder, optional position, path
normalization, or option normalization applies. Assignments and redirects are not
argv words and retain independent coverage obligations. Explicit null, missing
or mixed alternatives, unknown keys, invalid selectors/regexes, and `argv` on
ask/deny rules or fallback hints MUST be rejected. A failed ordered constraint
records `allow-coverage-missing`.

For example, separate `argv.exact` constraints `["-v", "go"]` and
`["-v", "--", "go"]` distinguish command lookup from `command go -v`, even
when the ordinary option/argument coverage is identical. Under the Bash mode,
use `["-n", "script.sh"]` and `["-n", "--", "script.sh"]`. Every existing
dimension above remains mandatory. Option-presence tests alone MUST NOT be
treated as proof of invocation mode. The default option parser and rules without
the new fields retain their existing semantics; adding a narrow rule does not
revoke an existing broad allow.

To admit unseen literal operands while retaining exact shape, use
`{"byPosition": [{"oneOf": ["-n"]}, {"regex": "[^+-](.|\\n)*"}]}` for Bash,
or `{"byPosition": [{"oneOf": ["-v"]}, {"regex": "[^-](.|\\n)*"}]}` for lookup.
These strict examples reject empty operands and option prefixes; the Bash example
also rejects leading `+`. Spaces, newlines and embedded `--` remain eligible.
A decoded `--` operand, even when quote-split, MUST fail the lookup selector
before it can benefit from an empty positional remainder. The Bash example
requires `bash-noexec-v1`; existing delimiter recognition remains unchanged but
does not match this two-slot rule. See the complete policy fixtures
[Bash](../../schemas/fixtures/shell-warden.config.v4/valid/bash-noexec-literal-operand.json)
and [lookup](../../schemas/fixtures/shell-warden.config.v4/valid/command-lookup-literal-operand.json).
Deployment owners MUST review the residual file-access, startup-trust and
execution-resource risks in 09 §9.1 before activation.

A partial match, a first-or-last-only match, or an unselected repeated occurrence does not
qualify an allow. An allow rule MAY carry a `redirectPolicy` override; it is invalid on ask
and deny.

Path coordinates are one-level, single-key selectors. Non-redirect policies and `pathSources`
use exactly one of:

- `{ "argument": { "index": nonNegativeInteger, "remainder"?: boolean } }`;
- `{ "optionValue": { "option": canonicalId, "occurrence"?: occurrenceSelector,
  "valueOrdinal": integer1Through4 } }`;
- `{ "environment": { "occurrence"?: occurrenceSelector } }`;
- `{ "analyzerFact": { "analyzer": analyzerId, "version": string, "name": factName,
  "occurrence"?: occurrenceSelector } }`.

Redirect-policy paths instead use exactly
`{ "redirect": { "operator": redirectOperator, "sourceFd": fdSelector,
"occurrence"?: occurrenceSelector } }`. An allow `match.paths` and a profile `pathSources`
MUST NOT use that redirect arm.

## 6.8 Reusable redirect policies

`redirectPolicies` is a top-level map of named, FLAT redirect-policy bundles. Each bundle is a
`RedirectPolicy`: redirect-structure coverage (`redirects`: `{"none": true}` or
`{"all": [RedirectEntry, ...]}`) and redirect-target lexical path coverage (`paths`) as one
reusable unit. Named policies neither reference nor inherit other named policies, so cycles
cannot be expressed. Redirect-entry operators are the closed catalog `<`, `>`, `>>`, `>&`,
`<&`; input/truncate/append entries carry `literalPath` targets and duplication entries carry
`fd` targets (07 §7.5). Bundle path entries MUST select redirect coordinates.

- `defaults.redirectPolicy` is REQUIRED and names the policy initially effective for every
  profile and allow rule (§6.2).
- A profile or allow rule MAY set `redirectPolicy` to an override:

| Mode | Result |
|---|---|
| `inherit` | Keeps the current effective policy unchanged; carries no named or inline additions. |
| `extend` | Adds the named and/or inline entries to the current effective set (set union). |
| `replace` | Discards the inherited permissive entries; the effective set is only the named and/or inline entries. |

- `extend` and `replace` MUST carry at least one named policy or an inline bundle; an inline
  bundle always contains both the redirect and the redirect-target path coverage forms.
- Resolution is structural, not list-ordered: config default → profile override → allow-rule
  override. The checker expands named bundles, canonicalizes entries, and deduplicates the
  resulting sets before evaluation. Reordering policy entries, named references, inline
  additions, rules, or profiles MUST NOT change meaning.
- Redirect policy entries provide redirect coverage only. They never emit a vote and cannot
  rescue a command that fails another allow dimension. Their expanded form is part of the
  allow coverage proof (§6.7); an uncovered redirect means the allow emits no vote.
- Ask and deny ordinary matchers MAY inspect `match.redirects` and any exact path coordinate,
  including a redirect coordinate.

## 6.9 Semantic validation (closed catalogs, fail-closed)

The draft-2020-12 JSON Schema rejects unknown keys, wrong types, local union/composition
shapes, selector cardinality violations, and action-sensitive rule shapes. Semantic validation
proves relationships JSON Schema cannot express across declarations:

- `version` MUST be `4`; `defaults.action` MUST be `"ask"`; `defaults.message`
  MUST be ≤ 512 chars; profile and hint IDs MUST be 1–128 chars.
  Profile IDs MUST be unique. Rule IDs and messages follow §6.4.
- Caps: profiles count ≤ `limits.profiles`; total rules ≤ `limits.rules` (also enforced per
  profile); the raw file MUST be ≤ `limits.configBytes` bytes.
- Cross-profile closure: every full executable spelling MUST belong to exactly
  one profile, including across assembled files. Each profile's distinct-basename
  set MUST be a singleton or exactly one complete catalog group, with all spelling
  and analyzer constraints from §6.3.
- Options: canonical ids 1–64 chars, arity 0–4, aliases 1–16 per option (each 1–32 chars) and
  unique inside the profile; analyzer/profile combinations MUST occur in the versioned
  compatibility table.
- `pathSources` MUST carry at least one selector dimension per entry, MUST NOT select redirect
  coordinates, and MUST be within 64 entries.
- Overrides and the default reference MUST resolve against `redirectPolicies`; `inherit` MUST
  carry no additions; `extend`/`replace` MUST carry at least one; inline bundles MUST validate as
  bundles; redirect entries MUST pair operator and target kind; redirect-policy path entries
  MUST select redirect coordinates; path policies select exactly one of
  `any: true`/`exact`/`within`/`outside`/`glob`, with compiled bounded lexical roots (13 §13.3).
- Allow rules MUST satisfy §6.7 exactly. The schema requires every allow dimension and rejects
  ordinary-only fields; semantic validation checks a coverage entry against the referenced
  option's arity, rejects differing entries for the same canonical option ID, and resolves all
  catalog and profile references.
- Regex patterns MUST compile under the bounded `re2-v1` dialect and meet the UTF-8 byte cap;
  typed bounds MUST have `min <= max`; no selector performs type coercion.
- Ask/deny rules MUST satisfy the ordinary-shape exclusions of §6.6; rule-level
  `redirectPolicy` overrides are allow-only.
- Fact references MUST exist in the closed fact catalog of the profile's declared analyzer;
  `nestedParts.profile` MUST name a declared profile id.
- `fallbackHints` MUST be ≤ 64 per profile, with unique hint ids and ordinary (ask/deny)
  match shapes.

Bad JSONC, unknown keys, duplicate aliases, unresolved references, incompatible analyzers, or
failed semantic validation make the config invalid. The checker uses its established config
failure behavior (exit 2, no stdout; 02 §2.4) rather than widening a verdict.

## 6.10 Checker CLI

- `shell-warden [--config FILE]...` — letter on stdin (02 §2.2), v3 verdict on stdout (02 §2.10);
  the only mode; exit codes per 02 §2.4.
- Config default path: `$XDG_CONFIG_HOME/shell-warden/config.jsonc` (§6.1).
- `--config /policies/git.jsonc --config /policies/rust.jsonc` assembles disjoint
  profiles under §6.1.1; explicit files suppress the default path.
- `--help` / `-h` MUST describe repetition, lack of override precedence, default
  suppression, and atomic configuration failure.
- Implementation language: Rust (ADR-0015); repository `shell-warden`.

## 6.11 Golden requirement

Every shipped example config MUST be covered by the golden suite (10 §10.2); every rule in it
MUST have at least one positive and one negative case.

## 6.12 Contract examples

Complete configuration fixtures live under
`schemas/fixtures/shell-warden.config.v4/`, with schema and loader expectations
in `manifest.json`. For example, `valid/argument-home.json` exercises an argument
context grant. The following positive-arity option declaration is one `options` map value:

```json
{ "aliases": ["--rename"], "arity": 2, "inline": false }
```

Its corresponding `options.allowed` entry is:

```json
{
  "option": "rename",
  "required": false,
  "repeatable": true,
  "values": {
    "byPosition": [
      { "regex": "[a-z][a-z0-9_-]*" },
      { "path": { "within": "/work/project" } }
    ]
  }
}
```

These are schema-position fragments, not complete configurations. Nested
implementation-enum wrappers, `values: { "none": ... }`, and `values.each`
arrays are invalid configuration v4 input.
