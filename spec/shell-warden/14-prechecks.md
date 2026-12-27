# 14 — Restriction-only script checks

Version 1.1 · 2026-12-27

Decision: [ADR-0033](../../adr/0033-restriction-only-prechecks.md).
Tracking: https://github.com/agent-guardrails/shell-warden/issues/95 and
https://github.com/agent-guardrails/docs/issues/80.

Schemas: [configuration](../../schemas/shell-warden.config.v4.schema.json),
[script request](../../schemas/shell-warden.precheck.v1.schema.json),
[terminal failure](../../schemas/shell-warden.precheck-failure.v1.schema.json).

## 14.1 Boundary and authority

Configured checks MUST run once per valid evaluation invocation of the one-shot
checker, before ordinary policy evaluation. They MUST NOT run for help, version,
validation-only requests, invalid configuration or invalid letters. Each check
receives the entire validated letter once, not one process per command part.

Exit zero MUST leave ordinary policy unchanged. No check result may authorize a
command, supply policy votes, repair coverage or remove uncertainty. If every
check exits zero, evaluation MUST emit the ordinary policy-v3 result. Every
nonzero exit or runtime failure MUST block evaluation; the first failure
determines its diagnostic. stdout MUST NOT determine the check decision.

This boundary is not every shell execution. Native OpenCode allows and reused or
cached authorization can avoid checker invocation. `commands[].cwd` is
caller-supplied, not attested by the checker. The current hook uses project
location rather than actual launch workdir. Neither cwd nor projectDir proves a
repository root. The interface provides no per-part cwd propagation or symlink
identity. Scripts MUST NOT treat the provenance marker as runtime attestation.

## 14.2 Configuration and trust

The optional top-level `preChecks` list defaults to empty. Its closed entries
contain exactly:

| Field | Required constraint |
|---|---|
| `id` | `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`; unique throughout the assembled configuration |
| `command` | 1–32 literal string argv members, no NUL; first member an absolute executable path |
| `timeoutMs` | integer 100–1000 ms |
| `message` | required fallback string, 1–512 Unicode scalar values |

The checker MUST enforce at most eight checks and a sum of timeouts at most
2000 ms. Explicit-file assembly MUST concatenate checks in file order and reject
duplicate IDs, including identical declarations. Complete per-file and assembled
validation MUST finish before any check starts. Config-byte limits still apply.

Checks are executable user-global policy. Operators MUST protect executables,
interpreters, imported code, helpers and parent directories from untrusted edits.
No repository discovery or executable-integrity proof is implied. The checker
MUST spawn argv directly, with an empty environment and cwd `/`; it MUST NOT use
a shell to interpret configuration argv or command text. Scripts needing an
interpreter SHOULD declare its absolute executable path and script path as argv.

## 14.3 Script input and outcome

stdin MUST contain one JSON request followed by EOF:

```json
{"protocol":"shell-warden.precheck.v1","cwdProvenance":"caller-supplied","letter":{"version":1,"invocation":{"id":"m:c","sessionID":"s"},"action":"shell","commands":[{"index":0,"raw":"rg needle src","cwd":"/project"}]}}
```

The validated letter's fields and command text MUST be preserved as data. The
serialized wrapper MUST be at most 66560 bytes before spawn.

The script's process status is the sole decision authority:

| Outcome | Required behavior |
|---|---|
| Normal exit zero | Continue ordinary checks; ignore stdout |
| Normal nonzero exit | Block with reason `nonzero-exit`; use usable stdout as the primary explanation |
| Spawn failure or timeout | Block with the corresponding cause and configured fallback |
| Signal termination | Block with `signal-exit` and configured fallback; do not invent a numeric exit code |
| Controller I/O or direct-child cleanup failure | Block with the corresponding cause and fallback |

The checker MUST NOT parse script stdout as a decision object. Missing,
malformed, JSON-looking or excessive text MUST NOT change an exit-code decision.
stderr MUST go to the null sink; it MUST NOT enter permission messages or raw logs.

### Diagnostic capture and rendering

The checker MUST retain at most the first 4096 stdout bytes and discard excess
without accumulating it. It MUST continue draining while the direct child runs,
subject to the runtime deadline, rather than letting a full pipe stall execution.

Only a normal nonzero exit may publish stdout. The checker MUST discard partial
stdout on infrastructure failures. It MUST use valid nonblank UTF-8 output as
the primary explanation and the configured message only as fallback. Invalid
UTF-8 MUST use fallback; an incomplete final code point MAY be discarded when
the capture limit itself caused that cutoff. Terminal/control characters MUST
be neutralized and surrounding whitespace trimmed. If no useful text remains,
the configured fallback MUST be used.

The complete agent-facing message MUST fit 512 Unicode scalar values, including
a checker-owned prefix naming the check and numeric exit code, and a visible
`… [truncated]` marker whenever capture or message length was cut:

```text
Check search-scope failed (exit 1):
Search at /repo is prohibited. Select a file or subdirectory.
```

Fallback text MUST NOT crowd out a usable script explanation. Infrastructure
failure prefixes MUST identify their actual cause. Text MUST be JSON-serialized
as data, never concatenated into wire syntax or interpreted as authorization.

stdout is an explicitly agent-visible channel. Script authors MUST curate it
without secrets or unfiltered repository-controlled content. Trusted script
installation does not make its echoed data trustworthy. Attribution, quoting and
control-character handling do not provide prompt-injection immunity. Consumers
MUST treat the explanation as diagnostic data, not higher-priority instructions.

## 14.4 Attributed terminal failure

A blocked check MUST produce checker exit 3, empty stdout and one closed stderr
object:

```json
{"protocol":"shell-warden.precheck-failure.v1","invocationId":"m:c","checkId":"search-scope","reason":"nonzero-exit","message":"Check search-scope failed (exit 1):\nSearch at /repo is prohibited."}
```

The invocation ID MUST echo the letter. The total serialized failure MUST be at
most 8192 bytes. Closed reasons are `spawn-failed`, `timeout`, `nonzero-exit`,
`signal-exit`, `io-error` and `cleanup-failed`. The checker owns the envelope,
attribution and cause. The message follows §14.3; exception text and stderr MUST
NOT replace the configured fallback.

The hook MUST treat a valid exit-3 failure as a distinct rejection, not a v3
policy result. It MUST NOT invent rule IDs or spend ordinary rule rejection
budgets. Invalid shape, echo, UTF-8, bound, or nonempty stdout MUST use the normal
checker-error policy, never authorize execution.

## 14.5 Direct-child lifetime

The runner MUST directly spawn one child per check, without a supervisor or
process-group protocol. Bounded concurrent input and output MUST prevent pipe
backpressure from defeating the timeout while the controller is running. The
configured deadline accounts for elapsed spawn, input delivery and execution;
there is no independent watchdog inside a blocking OS spawn call. The hook
remains the outer checker deadline.

Normal completion MUST use the direct child's exit status. The controller MUST
NOT wait indefinitely for output EOF held by descendants. On timeout or
controller I/O failure, it MUST terminate the direct child and attempt bounded
reaping with a further 100 ms cleanup allowance. Cleanup failure MUST block.
Unsupported platforms MUST fail required checks rather than skip them.

There is no guarantee of cleaning up a script's entire descendant tree or
terminating scripts after forced checker death. Scripts own the lifecycle of
their helpers. This is a trusted-program runner, not a sandbox or process-tree
supervisor.

## 14.6 Deployment and example

Configuration fragment, added to an otherwise complete current configuration:

```json
{"preChecks":[{"id":"search-scope","command":["/absolute/trusted/check-search-scope","--root","/absolute/repository"],"timeoutMs":500,"message":"Required search-scope check did not pass."}]}
```

The example executable is operator-provided; the checker does not install a
search-policy implementation or discover roots. A search-target policy needs an
explicit command grammar and conservative handling of wrappers, cwd changes,
expansion and symlinks. No root-search guarantee is implied by this illustrative
path.

A minimal independent check can restrict command-text length without filesystem
claims. Save this as a protected user-owned script and configure `command` as
`["/absolute/python3", "/absolute/trusted/check-size.py"]`:

```python
import json
import sys

request = json.loads(sys.stdin.buffer.read(66561))
if request["protocol"] != "shell-warden.precheck.v1":
    raise ValueError("unexpected request protocol")
if any(len(command["raw"]) > 256 for command in request["letter"]["commands"]):
    print("Command text exceeds 256 characters. Split it into smaller operations.")
    sys.exit(1)
```

This example checks only raw-text length. It neither parses shell syntax nor
authorizes short commands. The interpreter path is explicit because PATH is not
inherited.

For fresh checks, operators MUST disable hook authorization caching
(`cache.enabled: false` or `cache.ttlMs: 0`). There is no automatic cache
invalidation or per-result cache control. Strict failure handling uses
`onCheckerError: deny`, covering infrastructure failures that cannot produce an
attributed failure. The outer checker timeout SHOULD exceed the sum of check
deadlines, direct-child cleanup allowances and normal startup/policy overhead.
