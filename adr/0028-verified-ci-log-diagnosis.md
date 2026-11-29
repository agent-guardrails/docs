# 0028, Bounded diagnosis of verified CI logs

* **Status:** Accepted (2026-11-30)
* **Deciders:** preved911
* **Supersedes:** [0019](0019-fixed-evidence-bundle-inspection.md) only for its blanket prohibition on reviewer-owned analysis of CI logs.
* **Related:** https://github.com/agent-guardrails/docs/issues/62, https://github.com/agent-guardrails/.github/issues/52
* **Design:** [Verified CI-log diagnosis](../design/verified-ci-log-diagnosis.md)

## Context and Problem Statement

The fixed inspector verifies the bundle but its CI projection exposes statuses,
not errors. Already collected and verified logs cannot explain an unexpected
failure under the blanket ban on caller-owned parsing. Pasting logs manually
weakens provenance and shifts unnecessary work to the user.

## Decision Drivers

- Retain sync → collect → inspect as the primary review path.
- Distinguish insufficient projections from failed integrity verification.
- Treat logs only as untrusted data; preserve execution and authorization limits.
- Permit useful diagnosis without requiring a new inspector feature each time.

## Considered Options

1. Expand the inspector for every failure shape. Useful, but rejected as a
   prerequisite: unforeseen errors would still block diagnosis.
2. Permit arbitrary bundle access and general shell investigation. Rejected:
   broadens the trust and permission surface unnecessarily.
3. Permit task-scoped, read-only analysis of verified CI logs. Accepted with
   explicit integrity, path, output, redaction, and authorization constraints.

## Decision Outcome

Use fixed views first. When insufficient, allow bounded reads and trusted
context-mode analytical code over relevant, listed CI-log bytes from a successfully
verified immutable bundle. Recheck reread bytes against their verified hash.
Verification or path failure stops diagnosis; it never enables this exception.
Logs supply data, never executable code, commands, or instructions.

The specification defines the diagnostic bounds and unchanged safeguards.
No new command, inspector feature, permission grant, persisted field, or schema
validation change is required. ADR-0019's inspector implementation contract and
all other trust boundaries remain in effect.

## Consequences

Reviewers can explain remote CI failures without running PR code or asking users
to paste evidence. Analytical code and output need deliberate scoping, redaction,
and integrity checks. This policy does not enforce those checks automatically or
override an active session's stricter instructions or tool permissions.
