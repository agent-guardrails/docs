# 07 — Parsing (normative for the checker)

Version 4.4 · 2026-12-26 · Bounded Bash file execution follows
[ADR-0032](../../adr/0032-bounded-bash-script-execution.md).
Contextual parameter evidence follows
[ADR-0026](../../adr/0026-contextual-parameter-evidence.md) and
[12 — Contextual parameters](12-contextual-parameters.md). The schema-first foundation was accepted by
[ADR-0017](https://github.com/agent-guardrails/docs/blob/main/adr/0017-schema-first-shell-warden-config-contract.md) and post-schema verdict
validation in [ADR-0023](https://github.com/agent-guardrails/docs/blob/main/adr/0023-shell-warden-verdict-v2-only.md). Parsing remains the
checker's own and complete; harness-supplied splitting is never trusted.

Executable spelling and retained-wrapper semantics follow
[ADR-0025](https://github.com/agent-guardrails/docs/blob/main/adr/0025-explicit-same-name-executable-spellings.md)
and https://github.com/agent-guardrails/docs/issues/51.

Parsing is the checker's own (ADR-0016): one scanner turns raw command text into segments per
operator, and a recursive extractor turns segments into the complete executable-part and
evidence graph (08 §8.1). The checker is fast and deterministic, not intelligent — it
guarantees the human sees commands in a form they can parse at a glance; it never judges
semantics.

## 7.1 Input contract

Per check the binary reads one letter from stdin (02 §2.2):

```json
{ "version": 1,
  "invocation": { "id": "msg:call", "sessionID": "ses…", "projectDir": "/work/repo" },
  "action": "shell",
  "commands": [ { "index": 0, "raw": "curl -s api.example.com", "cwd": "/work/repo" } ] }
```

- `commands[].raw` — command text exactly as OpenCode produced it. The native OpenCode scanner
  pre-splits compound commands, but the checker MUST re-parse from `raw` and never assume that
  split is complete or truthful (§7.2).
- `commands[].cwd` — the working directory used for lexical path comparison (§7.6). A relative
  literal path is compared as if joined under `cwd`; this is lexical joining only, never
  filesystem resolution (07 §7.6).
- No other context exists: the checker spawns with an empty environment and performs no
  lookups — no PATH lookup, no filesystem I/O, no binary identity resolution.

## 7.2 Recursive executable-part extraction

Each command is split into the executable parts it would actually run. Parts form a graph
(retaining raw text, span, parent ID, relation, and relation occurrence ordinal); every part
carries decoded argv tokens, environment assignments, redirects, and analyzer facts.

The parsed relations are a CLOSED enum:

| Relation | Emitted when |
|---|---|
| `chain` | Operator-bounded executable segment (the default root relation) |
| `pipeline` | Segment following `\|` |
| `wrapper` | Recursive extraction of command operands (below) — children of the retained wrapper part |
| `command-substitution` | Inner text of `$(…)`, deprecated backticks, and process substitution, split recursively |
| `analyzer-command` | MAY be emitted ONLY by an analyzer (`xargs-v1`); prevents analyzers from duplicating ordinary shell nesting |

Wrappers unwrap into child parts; the wrapped command evaluates on its own under relation
`wrapper`:

| Head | Unwrap |
|---|---|
| `bash -c STRING`, `sh -c STRING` | `-c` immediately follows the head; each operand segment becomes a wrapper child. Trailing `$0`/positional binding words retain an opaque parent and MUST NOT be appended to child argv |
| `bash /absolute/script [ARG...]`, `bash -- /absolute/script [ARG...]` | a literal normalized absolute script path becomes the exact child head; subsequent words remain script arguments, including `-c`. The child filename MUST NOT be recursively interpreted as another wrapper |
| `sudo`, `nohup` | the rest of the argv becomes the child; options of the wrapper head make the part opaque; a bare wrapper head is opaque |
| `nice` | `-n N` is skipped; other wrapper options are opaque |
| `timeout` | the duration argument (`<n>[smhd]`) is skipped and validated; a missing or non-parsing duration is opaque |
| `env` | A literal command without utility assignment operands/options is supported. Utility assignments are not direct shell-prefix evidence: keep that wrapper opaque, retaining known executable children for restrictions instead of discarding destinations. |
| `xargs` | stays VISIBLE: emits the operand as an opaque child and marks itself opaque ("executes from stdin") — the child only becomes a matchable `analyzer-command` part when the selected profile runs `xargs-v1` (08 §8.4) |

Structural recognition MUST use one lexical basename helper for bare names and
normalized absolute POSIX heads (06 §6.3). This supplies syntax interpretation,
never permission: `/tmp/sh -c 'tool'` emits a shell parent and its child even if
no profile enrolls `/tmp/sh`. Relative or irregular heads are not normalized.
Extraction MUST NOT depend on profile selection or the chosen analyzer.

Every executable wrapper MUST remain a participating part with independent
exact profile selection, votes, and complete coverage obligations. Parent argv,
options, assignments, redirects, and nested observations MUST be retained;
neither a child's allow nor its profile is inherited by the parent, or vice
versa. An unselected parent defaults to ask, but its discovered children still
participate, including a child's deny. Unsupported forms and dynamic operands
retain their existing opacity; an installation path does not resolve them.
All parents and children count toward recursion and evidence budgets.

### Explicit Bash noexec recognition

Extraction MAY record a policy-independent candidate for exactly `bash -n SCRIPT`
or `bash -n -- SCRIPT`, including explicitly selected absolute Bash spellings.
SCRIPT MUST be one nonempty literal word other than `-`, with no trailing operands.
Without `--`, SCRIPT MUST NOT start with `-` or `+`; after `--` those characters
are filename characters. Clusters, extra options, `+n`, reordered switches,
interactive forms, `sh`, and dynamic operands are not this supported form.
No script file is opened, parsed or executed by this recognition.

The candidate MUST retain opacity until the exactly selected profile
enables `invocationMode: "bash-noexec-v1"` (06 §6.3). Activation MUST require
complete current shell observations, including inherited assignments and redirects.
It MUST NOT erase invalid syntax, evidence/depth overflow, unsupported expansion
or another opacity cause. Noexec recognition MUST NOT emit a script-execution
child. Literal assignments remain subject to independent environment coverage;
the unconditional startup-opacity rule below applies to command-string and
file-execution forms, not to an activated noexec candidate.

An activated invocation has one effective evidence classification shared by all
rules, child reduction and wire aggregation. Ordinary option parsing still runs
and can make it invalid. Every qualifying allow MUST supply a matching `argv.exact`
or `argv.byPosition` in addition
to all other coverage. Recognition alone never emits a vote: complete evidence
without a qualifying allow remains ask. Without explicit mode activation, the
noexec form remains opaque and restrictive rules retain their ordinary behavior.

### Bash command-string and file execution

Only the bounded execution forms and explicit noexec recognition above can
produce complete Bash/sh evidence. Other interpreter
options, stdin mode, missing operands, relative/dynamic script operands, and
non-normalized absolute script paths MUST remain opaque. A normalized script
path begins with `/`, has no empty, `.` or `..` components, and has no ASCII
control characters, and satisfies the executable spelling bounds in 06 §6.3.
A `--` word after the script operand MUST retain an opaque parent, even when
an ordered `argv.exact` constraint is present. The separately modeled `--`
before the script operand remains supported. Script trust requires independent
exact full-head profile selection and complete coverage for both interpreter
and script. The interpreter rule MUST cover its nested script child as well as
its own arguments, options, environment and redirects. The checker MUST NOT
read script contents, resolve symlinks, or search PATH.

Every visible environment assignment reaching a Bash/sh command-string or
Bash file-execution invocation, including inherited wrapper assignments and
empty values, MUST retain the interpreter as an opaque,
participating part (`opaque-expansion`). Covering that assignment with an allow
selector MUST NOT override opacity. Supported children remain independently
evaluated, so an emitted child deny still dominates. This conservative rule
covers unmodeled startup execution such as `BASH_ENV`, loader hooks, imported
functions, and startup option variables without a variable-name allowlist.

Supported wrappers MUST preserve shell-prefix environment and redirect observations on
their children. Command-string children receive inherited observations followed
by their local observations; each combined list has consecutive one-based
occurrence ordinals. Duplicate assignments and redirects MUST NOT be discarded.
For multiple command-string segments, inherited observations apply to each.
Utility assignment operands of `env` remain observable on its opaque parent;
they MUST NOT be reclassified as direct shell-prefix assignments.

The letter has no snapshot of the represented command's ambient environment.
These checks account for visible parsed assignments, not an absent ambient
execution context. The checker's own empty spawn environment does not establish
that the represented shell command has an empty environment.

Command substitution children emit BEFORE (in evaluation order of) the surrounding part.
Shell and nested-part depth is bounded at 32; exceeding that bound makes affected evidence
`invalid` with the `evidence-limit` reason and therefore unable to allow.

## 7.3 Evidence states (closed)

Every executable part carries exactly one evidence state:

| State | Meaning | Allow effect |
|---|---|---|
| `complete` | Supported shell syntax, profile option parsing, analyzer processing, and resource limits yielded all typed evidence. | May proceed to matching and allow coverage validation. |
| `parameter` | Nonliteral values are supported simple parameter candidates, retained without a runtime value. | May allow only with rule-local context gates and complete symbolic or explicit value-independent coverage (12 §12.4, 13). |
| `opaque` | A coherent supported structure contains runtime-dependent content whose words or values are not safely known. Unterminated quoting remains opaque because its token is unresolvable. | Cannot allow; ask and deny may still match typed classification or raw text. |
| `invalid` | A required typed structure cannot be constructed because evidence is malformed, unsupported where required, internally inconsistent, or exceeds a resource/evidence limit. | Cannot allow; the part reduces no more permissively than ask; deny/ask may still match the typed evidence kept for diagnostics (heredoc parts keep argv). |

Stable reason codes (the implemented spellings — 08 §8.5):

| Reason | Meaning |
|---|---|
| `complete` | Fully typed evidence. |
| `parameter-expansion` | Supported parameter evidence, not literal argv. |
| `predicate-unknown` | A complete potentially applicable restrictive predicate is unknown; establishes a part-local ask floor. |
| `opaque-expansion` | Active expansion, unquoted glob/brace/tilde, or an unresolvable wrapper shape. |
| `unknown-option` | Profile option parse found an undeclared option token. |
| `option-value-missing` | An option consumed fewer values than its arity. |
| `invalid-inline-option` | Inline form `--alias=value` on an option that refuses or cannot take it. |
| `unsupported-syntax` | Heredoc/here-string or another unsupported structural form. |
| `empty-command` | Whitespace-only command text. |
| `evidence-limit` | Evidence items cap or nesting depth bound reached. |
| `allow-evidence-not-complete` | An allow rule saw unsupported opaque/invalid evidence. |
| `allow-coverage-missing` | An allow coverage selector did not cover an item (generic). |
| `required-option-missing` | `required: true` option entry had no occurrence. |
| `option-not-repeatable` | More occurrences than `"repeatable": false` permits. |
| `option-not-allowed` | Observed option not in the `allowed` coverage set. |
| `option-value-uncovered` | A consumed or inline option value is not covered by an `each` selector. |
| `option-value-position-uncovered` | A consumed value is not covered by its `byPosition` ordinal selector. |
| `remainder-uncovered` | Prefix remainder tokens not covered by the remainder policy. |
| `redirect-policy-uncovered` | Redirect occurrence or target not covered by the effective redirect policy. |

For recognized diagnostics, complete evidence requires `complete`. Opaque evidence
requires `opaque-expansion`, may also include `complete` for mixed complete and
opaque parts, and excludes invalid-cause reasons. The invalid-cause reasons are
`unknown-option`, `option-value-missing`, `invalid-inline-option`,
`unsupported-syntax`, `empty-command`, and `evidence-limit`; invalid evidence
requires at least one of them. Allow-coverage reasons do not by themselves make
evidence invalid.

## 7.4 Tokens and quote classes

One scanner per raw part produces segments per operator (`|`, `||`, `;`, `&`, `&&`, newline);
`&` alone is an asynchronous chain operator. An unquoted `#` at a word boundary
starts a comment ending at the next newline or end of input. Scanning MUST
resume after that newline; a comment MUST NOT hide subsequent executable parts.
Tokens carry decoded literal text, a source span, quote class, resolvability, and
captured inner texts of active substitutions. Quote-class rules (closed):

| Form | Class |
|---|---|
| Single-quoted text `'…'` | literal, fully resolved |
| Escaped metacharacter `\$` | literal |
| Double-quoted text without an active expansion | literal, fully resolved |
| Active `$VAR`, `${…}`, `$(…)`, backticks, arithmetic `$((…))`, process substitution — including inside double quotes | opaque; the inner text is captured for recursive splitting and a replacement marker occupies the site |
| Unquoted glob metacharacters `*` `?` `[`, unquoted brace expansion, and a tilde in any position that performs tilde expansion | opaque |
| Quoted or escaped glob/brace/tilde characters | literal |
| Unterminated quotes | the token is unresolvable ⇒ opaque |
| An empty quoted literal argument (`''` or `""`) | literal, fully resolved; preserved as an observed argument |

A literal regex `$` (inside quotes, or escaped) is NOT dynamic. A bare `$` is opaque noise.
When nonliteral values all satisfy the supported parameter grammar in 12 §12.2,
the part is `parameter`, independently of permissions. Other unresolvable content
is `opaque` (`opaque-expansion`). Original source and quote/escape information
MUST determine this distinction; decoded expansion markers MUST NOT be treated as
values. Empty quoted literal arguments MUST remain observed and retain their
positional coordinates. For `tool -- "" "$HOME"`, after option parsing the empty
literal occupies argument index 0 and the parameter expression occupies index 1;
coverage MUST account for both arguments.

The typed parameter name, suffix, and form MUST survive consumed/inline option
parsing and path-coordinate projection. Matching MUST NOT reconstruct these from
display text. Symbolic normalization and above-root escape handling follow
[13 §13.3](13-bounded-symbolic-paths.md#133-shared-lexical-path-selectors).

**Spans (non-normative).** Token spans are diagnostic bookkeeping only: a token's recorded end
is its decode length from the start — they MUST NOT be consulted by decision logic, and their
exact values are not part of the contract.

## 7.5 Environment assignments and redirects

- **Environment assignments**: a leading word shaped `NAME=VALUE` (identifier name) before any
  argv token is recorded as an environment assignment (occurrence, name, literal value, span,
  prefix position) and excluded from argv. Every consecutive leading assignment is recorded.
  `env` assignment operands remain
  observable parent arguments while child extraction skips them; leading
  assignments remain environment evidence. An assignment-only segment MUST
  remain participating and produce default ask without a selected executable
  profile; it MUST NOT be dropped before a later Bash invocation.
- **Redirect records**: the scanner emits one typed record per redirect occurrence, in source
  order, with operator, source FD, and typed target. Unquoted, unescaped digits immediately
  before the operator are the source FD (`2>`); quoted/escaped digits remain argument
  text. Without an IO-number token the redirect uses its operator's default FD.

| Operator | Target kind |
|---|---|
| `<` (input), `>` (truncate output), `>>` (append output) | `literalPath` |
| `>&`, `<&` (FD duplication, numeric or `-` close) | `fd` |

- **Unsupported forms**: `&>`/`&>>`, `<>`, heredoc, here-string, FD close `<&-`, and
  non-numeric duplication targets are unsupported ⇒ `invalid` evidence (fail-closed). A
  heredoc or here-string invalidates the whole segment while argv and redirects already parsed
  are kept so deny/ask can still match them.
- **Redirect targets** are read quote-aware and carry the same resolvability rules as tokens
  (§7.4): a dynamic target (`> "$REPORT"`) is opaque and can never allow.

The parser ALWAYS emits the redirect path coordinate for a supported literal-path redirect
before profile selection — redirect policies (06 §6.8) cover that evidence without depending
on `pathSources`.

## 7.6 Lexical path policy

Path comparison combines a relative literal with the letter's `cwd`, normalizes `.` and `..`
lexically, then compares components. It does not expand `$HOME`, does not resolve symlinks,
does not `stat` paths, and checks no existence or mounts. Trusted roots are explicit absolute
lexical config values. `/work/repo2` is NOT within `/work/repo`. A redirect target and an
argument with identical text are different coordinates; selecting one does not select the
other.

## 7.7 Matching vocabulary and verdict hygiene

- **Glob on raw string** (OpenCode-compatible): `*` = zero+ chars including spaces; `?` = one
  char; a trailing `" *"` also matches the bare command (`git status *` matches `git status`
  too).
- **Positional matching** is anchored on the part's positional arguments AFTER profile option
  parsing — the executable head is absent (08 §8.2).
- Option recognition is per-profile (06 §6.3): unknown option, missing value, and invalid
  inline forms make the part `invalid`; the unknown token remains visible as a positional
  token for diagnostics and raw rules.

- `allow` ⇒ only `complete` or supported `parameter` evidence AND the full coverage
  proof, context gates, and no restrictive uncertainty floor (12 §§12.3–12.5).
- `deny`/`ask` messages MUST be prescriptive: tell the agent what to do ("push to a branch and
  open a pull request"), not just what failed. Hook-side deny budgets (ADR-0010) still assume
  one iteration usually suffices.
- `facts` ≤ 16 KiB, depth ≤ 8, no secrets (I6). Edges: aggregate `allow` and
  `ask` may carry an optional message;
  aggregate `deny` falls back to the constant `"denied by shell-warden policy"` when no rule
  carried a message (08 §8.6).
- Messages: rule templates + allowlisted interpolation only (I11); checker error text never
  enters `message` (02 §2.4).
