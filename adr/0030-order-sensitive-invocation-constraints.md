# Explicit order-sensitive invocation constraints

Status: Proposed

## Context and problem statement

An option set cannot distinguish inspection from execution when a command stops
parsing options at its first operand or supports cancelling an option. Shell
Warden retains ordered argv but matches options and positional arguments
separately. Bash invocations outside the supported `-c` shape are opaque.

Tracking: https://github.com/agent-guardrails/shell-warden/issues/93 and
https://github.com/agent-guardrails/docs/issues/77.

## Decision drivers

- Preserve existing configuration v4 policies unless explicitly opted in.
- Keep a single evidence classification across rules, parents and wire verdicts.
- Require complete ordinary coverage in addition to invocation-shape proof.
- Bound new behavior to the requested lookup and syntax-check forms.

## Considered options

1. Change option parsing globally to stop at the first operand.
2. Let a rule-local argv matcher override Bash opacity.
3. Add exact ordered allow constraints and an explicit Bash profile mode.

## Decision outcome

Choose option 3: allow-only `match.argv.exact` constrains the complete decoded
argument sequence after the head. An optional `bash-noexec-v1` invocation mode
recognizes only `bash -n SCRIPT` and `bash -n -- SCRIPT`. Newly complete noexec
invocations require the ordered constraint on every qualifying allow.

Global parsing changes would reinterpret existing rules. Rule-local opacity
overrides would give different rules and verdict consumers incompatible views
of the same evidence. The explicit profile mode instead makes classification
migration visible, including effects on `opaque` restrictions.

## Consequences

Existing configuration v4 policies remain unchanged without opt-in. Policies need separate exact
rules for delimiter variants and concrete operand lists. This deliberately does
not add a generic shell option interpreter or wildcard argv language. All
ordinary coverage and restrictive precedence remain required.

The full design and opt-in boundary are recorded in
[the design draft](../design/shell-warden-ordered-argv.md).
