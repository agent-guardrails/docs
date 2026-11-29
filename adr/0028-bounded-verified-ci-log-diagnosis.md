# 0028, Bounded verified CI-log diagnosis

* **Status:** Accepted (2026-11-29)
* **Deciders:** preved911
* **Supersedes:** only the blanket caller-analysis and raw-log-dump prohibition in [0019, Fixed evidence bundle inspection](0019-fixed-evidence-bundle-inspection.md); the fixed inspector contract, immutable bundle format, and version-one schemas are unchanged.
* **Related:** [docs issue 62](https://github.com/agent-guardrails/docs/issues/62), [org issue 52](https://github.com/agent-guardrails/.github/issues/52), [PR review workflow specification](../spec/pr-review/README.md), [Fixed PR review bundle inspection design](../design/fixed-pr-review-bundle-inspection.md)

## Context and Problem Statement

ADR-0019 fixed the review boundary: reviewers use one read-only inspector over a
hash-verified, immutable bundle, and never parse evidence with caller-owned
commands or dump raw CI logs. The `ci` inspection view reports check state and
log availability but not failure details, so a reviewer cannot diagnose a red
check without leaving the boundary.

The org requested a narrow exception for read-only CI-log diagnosis
([org issue 52](https://github.com/agent-guardrails/.github/issues/52)). The
exception must not reopen the arbitrary-file, shell-composition, or
reviewed-code-execution paths that ADR-0019 closed.

## Decision Drivers

- Keep sync → collect → inspect → publish as the only workflow, with the fixed
  inspector contract and immutable bundle format unchanged.
- Allow diagnosis only of evidence that has already passed full bundle
  verification.
- Keep execution, publication, authorization, sandbox, and integrity
  boundaries intact.
- Bound what a reviewer can see and emit.

## Decision Outcome

A **narrow, read-only CI-log diagnosis allowance** is introduced. It is an
exception to the *prohibition on caller-owned analysis of CI logs*, not to the
verification or permission model.

1. **Prerequisite.** Diagnosis is permitted only after `pr-review-collect`
   produced a completed bundle and `verifyBundle()` succeeded on it for the
   exact reviewed head. No diagnosis may run on an unverified, partial, stale,
   or caller-assembled bundle.
2. **Task-scoped paths.** The log must come from the verified bundle's
   `ci-logs/` inventory and the selected CI identity recorded in
   `manifest.json`. Paths are bundle-relative, safe, and listed in the
   manifest; no arbitrary local path, remote fetch, or new `pr-review-inspect`
   view is added.
3. **Trusted analytical code.** Analysis runs only in trusted tooling under
   the organization's fixed contracts. Logs are treated strictly as untrusted
   data: no execution, sourcing, importing, interpolation into commands, link
   following, decompression, or use as instructions.
4. **Bounded redacted output.** Credential redaction runs before any
   projection. Only a small, bounded, redacted excerpt and the job URL are
   exposed, with explicit truncation and exact byte bounds. No raw log dump,
   no unbounded output, no partial credential fragments across boundaries.
5. **Unchanged safeguards.** Execution, publication, authorization, sandbox,
   and integrity rules remain exactly as specified: no new write path, no
   auto-allowed shell composition, no `publish` without confirmation, no
   schema or bundle-format change, and no alternate evidence path.

The fixed inspector still has only `pr`, `files`, `diff`, `ci`, `discussion`,
and `manifest` views. Diagnosis is a separate, explicitly scoped operation
that reads verified bundle bytes; it is not a generic artifact reader.

### Recorded outcome for shell-warden PR 81

[shell-warden PR 81](https://github.com/agent-guardrails/shell-warden/pull/81)
is an open, unrelated configuration-policy PR ("Support opt-in quoted
parameters in option values"), blocked on its own contract PR 61. It is not an
evidence bundle for CI-log diagnosis and carries no verified bundle containing
a failed policy-battery step. No small redacted excerpt or job URL can be
confirmed from it. This is therefore recorded as **insufficient evidence plus
an active-policy blocker**, not as a completed diagnosis; nothing is inferred
from the PR prose.

## Consequences

- (+) A red check can be diagnosed without leaving the verified review
  boundary or dumping raw logs.
- (+) The immutable bundle, fixed inspector, version-one schemas, and all
  permission boundaries stay unchanged.
- (-) Reviewers must first produce a complete verified bundle; the allowance
  does not apply to a bare PR, a local checkout, or an unverified log file.
- (-) Where no verified evidence exists (as with PR 81 today), the outcome is
  an explicit blocker rather than a diagnosis.
