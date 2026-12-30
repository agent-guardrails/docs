# Restriction-only script checks on allow rules

Status: Accepted

Date: 2026-12-27

Tracking: https://github.com/agent-guardrails/docs/issues/80

Implementation: https://github.com/agent-guardrails/shell-warden/issues/95

## Context and problem statement

Operators need application-specific restrictions inside existing checker
invocations. A trusted script can explain why an otherwise-covered command
should be denied or require confirmation. It cannot grant authorization or
replace the enclosing rule's scope. The current hook supplies project
location, not an attested execution workdir, and native or cached allows can
avoid checker invocation.

## Decision drivers

- Keep restrictions attributable to the policy rule that covers the command.
- Preserve allow coverage, ordinary vote precedence and the existing verdict
  and hook contract.
- Give scripts only the command and caller-supplied cwd needed for the decision.
- Deliver bounded failure explanations without giving output decision authority.
- Bound direct-child execution and I/O without promising process-tree cleanup.

## Considered options

1. Declarative rules alone: insufficient for operator-specific checks.
2. An invocation-wide script gate: separates restrictions from rule scope
   and requires a distinct rejection path.
3. A check attached to an allow rule: selected.

## Decision outcome

An allow rule may attach literal argv, a timeout and an optional `onFailure`
action (`ask` or `deny`, default `deny`). The checker runs selected checks
before static matching, once per rule and profile per letter command, with a
shared invocation budget. Each child receives only `cwd` and `command` as JSON
stdin. The existing matcher still determines classification and allow
coverage; a failed check on an uncovered rule contributes no vote.

A covered rule votes allow on success and the selected failure action on any
failure, using the same rule identity. The check cannot change the declared
action or expand coverage. Ordinary precedence (`deny > ask > allow`),
reduction and hook handling still apply. Script outcomes do not require a
separate verdict or hook error channel.

On a normal nonzero exit, bounded usable stdout supplies the explanation.
The checker attributes it to the enclosing rule and exit code. Absent or
unusable stdout and infrastructure faults use the rule's message or the
general fallback for the selected action. stderr, exit-zero stdout and partial
output from infrastructure faults are not published. See the
[design](../design/restriction-only-prechecks.md) for execution, lifecycle and
diagnostic bounds.

## Consequences

- Script success never grants authorization; ordinary coverage is still required.
- Script authors own helper lifetimes and the confidentiality of published stdout.
- A deny can affect ordinary hook budgets. An ask leaves the native prompt in
  place without forwarding the check message. Cached authorization can prevent
  evaluation until the next checker invocation.
- This is not a sandbox, workdir attestation, universal launch interception or
  process-tree cleanup guarantee.
