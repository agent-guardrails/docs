# 32. Model Bash script operands with exact-path trust and opaque startup context

Date: 2026-12-26
Status: Proposed

## Context

https://github.com/agent-guardrails/shell-warden/issues/74 requires a bounded
`bash /path/script.sh` invocation with explicit path and argument permission.
This requires distinguishing a script operand from interpreter options and
command strings, while preserving startup environment evidence and independent
wrapper participation.

## Decision drivers

- Preserve every observed execution effect before reducing policy decisions.
- Reuse explicit path trust and existing profile argument/option grammar.
- Keep startup behavior fail-closed without auditing script contents.

## Decision

Recognize a bounded Bash file form with a literal normalized absolute script
path. Evaluate the interpreter and script child independently using existing
exact executable profiles and full coverage, including the parent's nested
child policy, without reading or auditing the script. No new configuration
field is needed. A `--` word after the script operand remains opaque;
`--` before the script operand is modeled. Optional ordered argv constraints
retain the original boundary words but do not relax script-side opacity.

Treat any observable environment assignments reaching command-string or
file-execution forms as opaque startup context. Preserve wrapper prefix
environment and redirects; `env` utility assignments retain their opaque parent
rather than becoming shell-prefix evidence. Explicit noexec recognition retains
its independent mode activation, ordered argv and coverage requirements and
emits no script-execution child. Only modeled syntax can produce complete evidence.

Implementation design:
[Bash execution design](../design/shell-warden-bash-execution.md), tracked by
https://github.com/agent-guardrails/docs/issues/52.

## Considered options

- Add configuration-only guards: rejected because an opaque file invocation
  cannot become allow-capable through policy alone.
- Add a script-specific trust field: rejected because exact executable
  enrollment and independent parent/child coverage already express the policy.
- Audit script contents: rejected because trust belongs to an explicit path and
  static auditing does not model runtime inputs.
- Enumerate dangerous environment names: rejected as an incomplete proof of
  startup behavior across shells, loaders, and versions.
- Conservatively keep observable execution-startup environment opaque: selected; it
  supports the requested file form while preserving the fail-closed boundary.

## Consequences

Environment-prefixed command-string and file-execution invocations can become
stricter, including benign assignments and empty startup-variable values.
Ambient environment remains outside the current letter contract. Operators
retain responsibility for trusted startup state, file contents and filesystem
identity. The extension preserves independent wrapper-parent participation,
existing evidence/depth budgets and the accepted noexec contract.
