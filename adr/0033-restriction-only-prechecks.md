# Restriction-only script checks inside the checker

Status: Proposed

Date: 2026-12-27

Tracking: https://github.com/agent-guardrails/docs/issues/80

Implementation: https://github.com/agent-guardrails/shell-warden/issues/95

## Context and problem statement

Operators need application-specific restrictions inside existing checker
invocations. Trusted scripts can explain failures to the agent, but cannot
authorize commands or override ordinary policy. Project location in the current
hook letter is not proof of actual execution cwd; native and cached allows may
avoid checker invocation.

Ordinary v3 policy decisions require actual rule attribution. A script failure is
not an ordinary policy vote.

## Decision drivers

- Keep the runner simple: direct process invocation and exit-status decisions.
- Preserve deny precedence, uncertainty and ordinary coverage requirements.
- Provide useful bounded stdout explanations for unsuccessful checks.
- Keep executable policy user-global and document output publishing responsibility.
- Bound direct-child execution and I/O without promising process-tree supervision.

## Considered options

1. Declarative configuration alone: insufficient for arbitrary operator checks.
2. Peer decision binaries in the hook: a broader, separate initiative,
   https://github.com/agent-guardrails/docs/issues/12.
3. Restriction-only scripts inside the checker: selected.

## Decision outcome

User-global configuration declares literal argv, timeout, check ID and fallback
message. The checker sends the validated letter as JSON stdin. Exit zero
continues ordinary evaluation; every nonzero exit blocks. Nonblank usable stdout
on a normal nonzero exit is the primary explanation, with checker-owned check ID
and exit-code attribution. Empty/unusable output uses the configured fallback.
stderr and partial output from infrastructure failures are not published.

stdout has no decision authority. Its bounded text is serialized into the
existing attributed failure message, not interpreted as JSON or executable code.
This authorizes configured scripts to publish curated agent-facing explanations;
it does not make echoed repository content trustworthy.

All-pass execution preserves the ordinary policy-v3 verdict. Blocking uses
checker exit 3, empty stdout and a bounded typed failure on stderr. The hook
rejects that failure without invented rule votes or ordinary-rule budget
downgrades.

Use a directly spawned child with bounded I/O, timeout and direct-child cleanup.
No supervisor, process-tree cleanup guarantee or cleanup after forced checker
death is part of the selected contract. Details are in the
[design](../design/restriction-only-prechecks.md).

## Consequences

- Script success never grants command authorization.
- Script authors own helper lifetimes and the confidentiality of published stdout.
- Consumers need attributed exit-3 handling; otherwise their checker-error policy
  applies. Strict deployment disables caching and uses `onCheckerError: deny`.
- This does not provide a sandbox, verified execution cwd, root discovery,
  universal launch interception or peer-checker composition.
