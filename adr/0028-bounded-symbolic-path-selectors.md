# 0028, Shared selectors for bounded symbolic paths

* **Status:** Accepted (2026-12-01)
* **Tracking:** https://github.com/agent-guardrails/docs/issues/65
* **Design:** [Bounded symbolic paths and configuration v4](../design/shell-warden-bounded-symbolic-paths-v4.md)
* **Supersedes:** [ADR-0026](0026-contextual-parameter-evidence.md) and
  [ADR-0027](0027-option-value-parameter-grants.md) only for their restriction to
  value-independent parameter coverage and their active configuration-version
  choice. Their context gates, structural evidence, and runtime uncertainty remain.

## Context and Problem Statement

Checker 0.7.0 preserves parameter identity in parsed words but loses it in option
matcher views and path coordinates. A variable-name grant can cover an unknown
value without restricting its suffix. Policies need explicit expression and
path bounds while retaining the existing shared evidence and rule model.

Ordinary v3 argument exact is also prefix-like; a change to whole-list equality
cannot silently reinterpret existing restrictive rules.

## Decision Drivers

- Constrain expressions without inventing runtime values or filesystem proof.
- Use the same typed comparisons in predicates and complete allow coverage.
- Preserve every occurrence, coordinate, context gate, and restrictive ask floor.
- Make compatibility explicit and demonstrate behavior-preserving migration.

## Considered Options

1. Resolve HOME/TMPDIR from the checker environment. Rejected: those values do
   not establish the shell's effective values and would change the trust boundary.
2. Add variable-specific selectors, raw matching, or dedicated command analyzers.
   Rejected: duplicated semantics and policy mechanisms are unnecessary here.
3. Generate machine-specific literal roots only. Useful for existing policies,
   but insufficient for the requested symbolic expressions and portable patterns.
4. Preserve typed values and extend the existing selectors. Selected: one
   expression/path matcher supports both value restrictions and path coverage.

## Decision Outcome

Carry parameter name, literal suffix, form, and source-role evidence to the shared
matcher. Compile symbolic oneOf entries and path selectors when loading policy.
Compare expression identity exactly; compare bounded symbolic paths only under
the same variable root. Keep absolute/unknown-root comparisons uncertain.

Add one anchored whole-path glob arm: star spans any number of characters,
including slash, question mark spans one character, and double star is star.
Normalize observed paths first and reject proofs that escape a symbolic root.
Do not promote a symbolic match to a resolved value.

Introduce config v4 for these meanings and whole-list arguments.exact; prefix
retains leading-list matching. Migrate ordinary v3 exact to prefix and keep allow
exact, stopping on ambiguous legacy dollar literals. Verify old/new command and
letter verdicts before enabling new allowances. Keep letter v1 and verdict v3;
there is no environment payload or compatibility evaluator.

## Consequences

- HOME/TMPDIR profiles use ordinary rules rather than specialized analyzers.
- Permissions guarantee selected expressions, not actual locations or symlinks.
- Required option/value/path checks and unknown restrictive floors remain.
- Coordinated schema, checker, builder, fixture, and documentation work is needed.
- Review of the design precedes implementation; this record does not claim that
  checker 0.7.0 implements the new contract.
