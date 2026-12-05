# 0029, Adopt configuration v4 without built-in migration

* **Status:** Accepted (2026-12-05)
* **Tracking:** https://github.com/agent-guardrails/docs/issues/69
* **Implementation:** https://github.com/agent-guardrails/shell-warden/issues/86
* **Supersedes:** [ADR-0028](https://github.com/agent-guardrails/docs/blob/9213a2df4e420e51f4287ecedc502f0f0ff3e299/adr/0028-bounded-symbolic-path-selectors.md) only for
  its built-in migration and mandatory old/new verdict-parity requirements.
  Its selector semantics, context gates, and wire-version choices remain.

## Context and Problem Statement

The unreleased v4 implementation adds an offline v3 migrator and a pinned 0.7.0
comparison pipeline. On 2026-12-05 the owner confirmed that the runtime has no
real users yet and requested removing this compatibility work. Maintaining a
legacy transformer adds code and test infrastructure without a current user need.

## Decision Drivers

- Keep the runtime and its verification focused on the active configuration.
- Reject unsupported versions explicitly rather than reinterpret their policies.
- Let owners convert an old policy manually or with an AI agent if needed.

## Considered Options

1. Ship the built-in migrator and require old-checker differential replay.
2. Accept v4 only and leave any old-policy conversion outside the runtime.

## Decision Outcome

Choose option 2. Remove `--migrate-v3`, the transformation module, migration-only
tests, and the mandatory 0.7.0 build/replay gate. There is no bundled migration
utility, implicit conversion, or compatibility evaluator.

New policies use v4 directly. Optional manual or AI-assisted conversion is owner
work, evaluated against the current v4 contract rather than a promised legacy
equivalence. Keep `--validate-config` for validating complete v4 policy sets,
strict rejection of retired versions, schema/loader conformance, bounded-policy
batteries, and the existing verdict-v3 consumer check.

## Consequences

- Adoption has fewer implementation and CI dependencies.
- A version-number edit is not evidence that an old policy has the intended v4
  semantics; owners remain responsible for any policy they choose to convert.
- Historical schemas and verification results remain provenance, not a supported
  runtime migration surface.
