# 14 — Restriction-only script checks on allow rules

Version 1.1 · 2026-12-27

Decision: [ADR-0033](../../adr/0033-restriction-only-prechecks.md). Tracking:
https://github.com/agent-guardrails/shell-warden/issues/95 and
https://github.com/agent-guardrails/docs/issues/80.

Schemas: [configuration](../../schemas/shell-warden.config.v4.schema.json),
[script input](../../schemas/shell-warden.precheck.v1.schema.json), and
[verdict](../../schemas/shell-warden.verdict.v3.schema.json).

## 14.1 Scope and authority

An allow rule MAY declare one `check`. A check can make that rule vote ask or
deny instead of allow, but cannot select a profile, satisfy a matcher, repair
coverage or remove uncertainty. A failed check is not a global veto. Ordinary
policy reduction and hook behavior apply (08 §§8.3, 8.6, 8.8).

Native OpenCode permissions and reused or cached authorization can bypass
checker invocation. Checks do not intercept every shell launch.

## 14.2 Configuration and trust

The optional `check` is a closed object:

| Field | Constraint |
|---|---|
| `command` | Required. 1–32 literal argv strings without NUL; first string is an absolute executable path. |
| `timeoutMs` | Required. Integer from 100 through 1000, in milliseconds. |
| `onFailure` | Optional. String `"ask"` or `"deny"`; omission means `"deny"`. |

A `check` MUST NOT be null or appear outside an allow rule. For `onFailure`,
the checker MUST reject other strings (including `"allow"`) and all
non-string values, including null. The enclosing rule provides the identity
and optional fallback `message` (06 §6.4). There is no separate check ID or message field.
Explicit-file assembly retains each check with its enclosing rule and follows
the ordinary configuration rules (06 §6.1.1).

Complete configuration and letter validation MUST precede any script side
effects. Validation-only calls MUST NOT start scripts.

Checks are executable user-global policy. Operators MUST protect executables,
interpreters, imports, helpers and parent directories from untrusted edits. The
checker MUST invoke the configured argv directly, with an empty environment and
child cwd `/`, without a shell. Scripts requiring an interpreter SHOULD name
its absolute executable and the script path in argv. No repository discovery or
executable-integrity proof is implied.

## 14.3 Script input and outcome

stdin MUST contain exactly one UTF-8 JSON object followed by EOF, with
serialized size at most 66560 bytes:

```json
{"cwd":"/project","command":"rg needle src"}
```

The only fields are `cwd` and `command`, copied unchanged from `Command.cwd`
and `Command.raw` of the current letter command. The hook supplies project
location, not an attested execution workdir. Neither cwd nor projectDir proves
repository-root identity. The interface does not infer a cwd for individual
parts or resolve symlinks.

The script's process status determines its outcome:

| Outcome | Check result and explanation |
|---|---|
| Normal exit zero | Pass; ignore stdout |
| Normal nonzero exit | Fail; use usable stdout, then the rule's `message` |
| Spawn failure, timeout, shared budget exhaustion, signal termination, controller I/O failure, direct-child cleanup failure or unsupported platform | Fail; discard partial stdout and use the rule's `message` |

A failed check with neither a usable script explanation nor a useful configured
rule message MUST use `denied by shell-warden policy` for `deny` or
`confirmation required by shell-warden policy` for `ask`. Stdout MUST NOT be
parsed as a decision object; missing, malformed, JSON-looking or excessive
text does not change the process outcome. Script stderr MUST go to the null
sink and MUST NOT be forwarded or logged.

### Diagnostic capture and rendering

The checker MUST retain at most the initial 4096 stdout bytes. It MUST drain
and discard excess while the direct child runs, subject to the deadline.
Only normal nonzero exit may publish stdout. The checker MUST use nonblank valid
UTF-8 output as the primary explanation, neutralize terminal/control characters
and trim surrounding whitespace. An incomplete final code point MAY be
discarded if the capture limit caused the cutoff; otherwise invalid UTF-8,
or no useful text after sanitization, MUST use fallback.

The checker MUST attribute the failure to the enclosing rule and the numeric
exit code or checker-owned fault cause. A rendered script-failure message MUST
fit 512 Unicode scalar values, including the attribution prefix and the visible
`… [truncated]` marker when capture or message length was cut. A usable stdout
explanation MUST NOT be preceded by the full fallback message.

Stdout is an agent-visible publishing channel. Script authors MUST omit secrets
and unfiltered repository-controlled content. Attribution, quoting and
control-character handling do not prevent prompt injection. Consumers MUST
treat the text as diagnostic data, not code, authorization or higher-priority
instructions.

## 14.4 Evaluation and reduction

Before static rule comparison for a letter command, the checker MUST collect
profiles selected by its non-dead parts. If the command has overflowed, the
checker MUST skip checks. Otherwise it MUST evaluate all checked rules in the
selected profiles in ascending UTF-8 byte order by profile ID, then rule ID.
This includes rules that will later fail classification, matching or coverage.

The checker MUST evaluate each selected `(profileId, ruleId)` once per letter
command and reuse the result across that command's parts. A check in a later
command or checker invocation is evaluated anew, subject to the invocation
budget (§14.5).

The checker MUST keep the rule's declared allow matcher and prove ordinary
classification eligibility and coverage before using the check result to
vote. Failed or unknown classification, matching or coverage contributes no
vote and preserves ordinary diagnostics. A covered rule with no check or a
passing check MUST emit `allow:<ruleId>`. For every failed outcome (§14.3),
a covered rule MUST emit `ask:<ruleId>` or `deny:<ruleId>` according to
`onFailure`, with the same rule ID. The checker MUST NOT mutate the declared
action or reinterpret allow coverage as an ordinary ask or deny predicate.

A failed check on a matched allow attempt does not erase `matched`, add
`qualified` or add a reason to `rejected`. Qualification requires successful
coverage and an emitted allow vote. `rejected` still reports only coverage
failures (08 §8.7).

The checker MUST apply ordinary vote precedence (`deny > ask > allow`) and
command and letter reduction, and emit the ordinary verdict to stdout with
exit zero. An ordinary deny therefore beats a check-induced ask, and a
check-induced ask beats a peer allow. On a final ask, the hook leaves the
native prompt in place without replying or forwarding the check message to
the user. On deny, it uses existing deny message and rule rejection budget
handling. Checker error policy and authorization caching are unchanged.

## 14.5 Direct-child lifetime

A 2000 ms invocation-wide budget starts at the first check. The checker MUST
use the earlier of the check's deadline and the shared deadline. Once the
shared budget is exhausted, subsequent checks MUST fail without spawning.

Run one direct child per check. Bounded concurrent input and output MUST
prevent pipe backpressure from defeating the timeout while the controller is
running. The deadline accounts for elapsed spawn, input delivery and execution.
A blocking OS spawn has no independent watchdog; the hook remains the outer
checker deadline.

Normal completion MUST use the direct child's exit status without waiting
indefinitely for output EOF held by descendants. On timeout or controller I/O
failure, the checker MUST terminate the direct child and attempt bounded reaping
with a separate 100 ms cleanup allowance. Cleanup failures and unsupported
platforms MUST fail the check rather than silently skip it.

Scripts own the lifecycle of their helpers. The runner is not a sandbox or
process-tree supervisor and does not guarantee cleanup of descendants or
cleanup after forced checker death.

## 14.6 Example and deployment

Add this fragment to an existing allow rule:

```json
{
  "check": {
    "command": ["/absolute/python3", "/absolute/trusted/check-size.py"],
    "timeoutMs": 500,
    "onFailure": "ask"
  },
  "message": "The command text did not pass the size check."
}
```

The example script checks only raw command length; it neither parses shell
syntax nor authorizes short commands:

```python
import json
import sys

request = json.load(sys.stdin)
if len(request["command"]) > 256:
    print("Command text exceeds 256 characters. Split it into smaller operations.")
    sys.exit(1)
```

For fresh checks on each checker-eligible request, disable authorization
caching (`cache.enabled: false` or `cache.ttlMs: 0`). There is no per-result
cache control or automatic invalidation. The outer checker timeout SHOULD
leave room for the check budget, cleanup allowances and normal startup and
policy overhead. To reject checker anomalies such as an outer timeout, use
`onCheckerError: deny`; a script failure yielding a normal ask or deny is not
a checker anomaly.
