# Per-position literal ordered argv selectors

Status: Proposed

Supersedes 0030 only regarding the exact-only ordered-argv proof representation
and the resulting need to enumerate operand values. Its invocation recognition,
explicit profile opt-in, shared classification, ordinary coverage, and restrictive
precedence decisions remain unchanged.

## Context and problem statement

Exact argv fixes operand values as well as command shape. Strict syntax-check
and command-lookup rules need one previously unseen literal operand without
changing flag order or argument count.

Tracking: https://github.com/agent-guardrails/shell-warden/issues/99 and
https://github.com/agent-guardrails/docs/issues/83.

## Decision drivers

- Preserve complete ordered invocation proof and independent dimensional coverage.
- Reuse existing selectors and regex compilation rather than invent another DSL.
- Keep Bash recognition and option parsing unchanged.
- Reject unresolved evidence even when a value-independent selector is used.

## Considered options

1. Enumerate exact operand values or change option arity.
2. Introduce new exact/literal slot wrappers and prefix-exclusion fields.
3. Use existing string-value selectors with mandatory per-slot literal evidence.

## Decision outcome

Choose option 3: add the closed `argv.byPosition` alternative. Require equal
whole-vector length and literal evidence for every word before matching its
selector. Both ordered alternatives satisfy the Bash argv-proof obligation.
Existing singleton `oneOf` selectors fix flags; whole-value regexes constrain
nonempty operands and exclude option prefixes.

Enumeration does not solve unseen operands; changing arity confuses parsing and
invocation authorization. New selector wrappers duplicate existing contracts.
Token/path selectors and option-value coverage are not reused: path semantics,
`each`, and fixed option-arity bounds do not belong to whole argv proof.

## Consequences

Configuration v4 gains an explicit opt-in form without changing existing exact
rules. Classification and reduction stay policy-independent. `any` can match an
empty literal but never a parameter; strict examples constrain empty and option-like
operands themselves. Arbitrary file reads, diagnostics, executable/startup trust,
and execution resources remain separate deployment responsibilities.

See the [design draft](../design/shell-warden-literal-argv.md) for security gates,
examples, and verification requirements.
