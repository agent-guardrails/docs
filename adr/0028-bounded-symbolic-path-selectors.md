# 0028, Shared selectors and direct configuration v4 adoption

* **Status:** Accepted (2026-12-06; effective on merge)
* **Tracking:** https://github.com/agent-guardrails/docs/issues/65
* **Contract:** https://github.com/agent-guardrails/docs/issues/67
* **Adoption:** https://github.com/agent-guardrails/docs/issues/69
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
The runtime has no real users yet. The owner therefore chose direct v4 adoption
without a built-in migrator or a legacy verdict-equivalence guarantee.

## Decision Drivers

- Constrain expressions without inventing runtime values or filesystem proof.
- Use the same typed comparisons in predicates and complete allow coverage.
- Preserve every occurrence, coordinate, context gate, and restrictive ask floor.
- Make the version boundary explicit without maintaining unused migration tooling.

## Considered Options

1. Resolve HOME/TMPDIR from the checker environment. Rejected: those values do
   not establish the shell's effective values and would change the trust boundary.
2. Add variable-specific selectors, raw matching, or dedicated command analyzers.
   Rejected: duplicated semantics and policy mechanisms are unnecessary here.
3. Generate machine-specific literal roots only. Useful for existing policies,
   but insufficient for the requested symbolic expressions and portable patterns.
4. Preserve typed values, extend the existing selectors, and adopt v4 directly.
   Selected: one expression/path matcher supports both value restrictions and
   path coverage; unsupported configurations are rejected explicitly.
5. Ship the same v4 semantics with a built-in v3 migrator and mandatory old-checker
   differential replay. Rejected: no current users need that compatibility
   infrastructure; optional policy conversion can remain outside the checker.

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
retains leading-list matching. Accept v4 only, with no `--migrate-v3`, bundled
migrator, implicit conversion, compatibility evaluator, or mandatory old-checker
build/replay gate. Keep letter v1 and verdict v3; there is no environment payload.

Owners author v4 policies directly. Optional manual or AI-assisted conversion is
outside the checker and carries no legacy verdict-equivalence guarantee. Retain
`--validate-config` for complete policy sets, strict retired-version rejection,
schema/loader conformance, native v4 policy batteries, and the verdict-v3 consumer
check.

## Consequences

- HOME/TMPDIR profiles use ordinary rules rather than specialized analyzers.
- Permissions guarantee selected expressions, not actual locations or symlinks.
- Required option/value/path checks and unknown restrictive floors remain.
- Coordinated schema, checker, builder, fixture, and documentation work is needed.
- Changing an old policy's version number does not establish intended v4
  permissions; owners review exact/prefix and dollar-selector semantics.
- Historical schemas and verification remain provenance, not a supported
  migration surface.
- Review of the design precedes implementation; this record does not claim that
  checker 0.7.0 implements the new contract.
