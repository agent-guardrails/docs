# 0029, Existential negation over shared positional coordinates

Status: Proposed

Tracking: https://github.com/agent-guardrails/shell-warden/issues/90  
Contract: https://github.com/agent-guardrails/docs/issues/75  
Design: [Positional-range predicates](../design/shell-warden-positional-range-predicates.md)

## Context and Problem Statement

Allow remainder coverage can require every remaining argument to match a regex.
An ordinary deny predicate cannot currently select a positional suffix and test
whether any value fails that regex. Raw command matching loses option-value
boundaries; action-dependent reinterpretation of allow coverage would be unsafe.

## Decision Drivers

- Preserve existing allow semantics and option parsing.
- Keep unresolved values unknown rather than inventing runtime values.
- Reuse positional coordinates and shared token comparisons.
- Bound the new syntax to the requested predicate.

## Considered Options

1. Reinterpret `arguments.remainder.each` on deny as existential failure.
   Rejected: the same spelling would mean universal success on allow, and its
   literal prefix is not a positional offset.
2. Introduce a general `not`/`any`/`all` predicate AST or new `from`/`to` range.
   Rejected: unnecessary grammar and validation surface for this use case.
3. Use raw regexes, negative lookahead, or an rg-specific analyzer.
   Rejected: raw text loses boundaries, lookaround is outside `re2-v1`, and a
   dedicated analyzer duplicates the shared machinery.
4. Add `arguments.anyNot` with an existing positional coordinate and token selector.
   Selected.

## Decision Outcome

Use `{ "anyNot": { "coordinate": { "index": 1, "remainder": true },
"value": { "regex": "/(?:.|\\n)*" } } }` inside an ordinary arguments matcher.
Select one index or its inclusive suffix; existentially reduce the negation of
each existing token comparison. Empty selections are NoMatch; negation preserves
Unknown; any definite mismatch is Match. The existing restrictive ask floor and
deny dominance remain responsible for verdict reduction.

Expose the field on ordinary ask/deny matchers and fallback hints, and reject it
on allow. Reuse all token-selector arms rather than creating a regex-only
comparison path. Keep configuration v4 because no valid old syntax changes
meaning. This is additive to ADR-0028, not a replacement of its selector contract.

## Consequences

- Patterns and option values stay outside the selected positional range.
- Empty selections do not reject implicit search paths; separate policy is needed.
- Unknown runtime values cannot become proven regex failures.
- Specs, schema/loader fixtures, examples, and grammar snapshots change together.
- The new spelling requires an upgraded checker; old loaders fail closed.
- This record remains proposed until its approved introducing PR is merged.
