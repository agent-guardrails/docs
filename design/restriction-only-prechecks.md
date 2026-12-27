# Restriction-only checker scripts

Status: Draft

Tracking: https://github.com/agent-guardrails/docs/issues/80

Implementation: https://github.com/agent-guardrails/shell-warden/issues/95

Decision: [ADR-0033](../adr/0033-restriction-only-prechecks.md)

## Selected scope

Trusted user-configured scripts add restrictions inside existing checker calls.
They do not intercept every shell launch: native OpenCode allows and reused or
cached authorization may avoid checker invocation. Passing a check does not
authorize a command; ordinary policy remains authoritative.

The input carries caller-supplied cwd. The current hook supplies project
location, not necessarily execution workdir. Neither cwd nor projectDir attests
repository-root identity. No per-part cd tracking or symlink proof is added.

## Configuration

Optional top-level `preChecks`:

```json
{
  "preChecks": [{
    "id": "search-scope",
    "command": ["/absolute/trusted/check-search-scope", "--root", "/absolute/repository"],
    "timeoutMs": 500,
    "message": "Required search-scope check did not pass."
  }]
}
```

Omission equals an empty list. There are at most eight checks, with unique IDs
matching `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`. Each command has 1–32 literal argv
members, an absolute executable and no NUL. Each timeout is an integer 100–1000 ms;
the assembled sum is at most 2000 ms. `message` is a required 1–512-character
fallback, not a prefix that can crowd out a script's explanation.

Objects are closed. Explicit-file assembly concatenates checks in file order
and rejects duplicate IDs, including identical declarations. Complete validation
precedes execution; validation-only calls never run scripts. Programs,
interpreters, imports, helpers and parent directories are trusted user-installed
policy. No repository discovery, shell interpretation or environment inheritance
is added.

## Script input and exit status

Each check runs directly with an empty environment and cwd `/`. stdin receives
one bounded JSON request followed by EOF:

```json
{
  "protocol": "shell-warden.precheck.v1",
  "cwdProvenance": "caller-supplied",
  "letter": {
    "version": 1,
    "invocation": {"id": "m:c", "sessionID": "s", "projectDir": "/project"},
    "action": "shell",
    "commands": [{"index": 0, "raw": "rg needle src", "cwd": "/project"}]
  }
}
```

The validated whole letter is preserved as data; the request cap is 66560 bytes.

The process status is the sole script decision:

| Outcome | Checker behavior |
|---|---|
| Exit zero | Ignore stdout and continue ordinary checks |
| Normal nonzero exit | Block; stdout is the primary agent-facing explanation |
| Empty or unusable stdout on nonzero exit | Block with the configured fallback |
| Spawn failure, timeout, signal termination or I/O/cleanup failure | Block with a checker-owned cause and fallback; discard partial stdout |

There is no structured stdout response, diagnostic opt-in flag, command rewrite
or textual allow authority. Arbitrary output, including JSON-looking text, cannot
change a zero exit into a restriction or override a nonzero exit.

## Agent-facing diagnostics

Retain at most the first 4096 stdout bytes. Drain/discard excess while the direct
child runs; excess output alone does not change its exit-code decision. stderr
goes to the null sink and is never forwarded or automatically logged.

For a normal nonzero exit, use nonblank valid UTF-8 stdout as the explanation.
Discard an incomplete final UTF-8 sequence only when the capture was truncated;
otherwise invalid UTF-8 uses the fallback. Neutralize terminal/control characters
and trim surrounding whitespace. If no useful text remains, use the fallback.

The checker adds its own prefix identifying the check and numeric exit code:

```text
Check search-scope failed (exit 1):
Search at /repo is prohibited. Select a file or subdirectory.
```

The complete message is at most 512 Unicode scalar values, including the prefix
and the visible `… [truncated]` marker when capture or message length was cut.
Preserve the script explanation ahead of fallback text; do not prepend the full
configured message. For infrastructure failures, the prefix names the actual
cause instead of inventing a numeric exit code.

stdout is an explicitly agent-visible channel. Script authors are responsible
for publishing curated explanations without secrets or unfiltered repository
content. Trusted script installation does not make echoed data trustworthy.
Attribution and control-character handling are not prompt-injection protection.
The text is diagnostic data, never executable code or authorization.

## Composition and checker failure channel

Checks run sequentially after complete config and letter validation. The first
failure stops evaluation. All-pass evaluation leaves the ordinary policy-v3
verdict, uncertainty and coverage proof unchanged.

A failed check returns checker exit 3, empty stdout and one bounded JSON object
on checker stderr:

```json
{
  "protocol": "shell-warden.precheck-failure.v1",
  "invocationId": "m:c",
  "checkId": "search-scope",
  "reason": "nonzero-exit",
  "message": "Check search-scope failed (exit 1):\nSearch at /repo is prohibited."
}
```

The cap remains 8192 serialized bytes. Reasons are `spawn-failed`, `timeout`,
`nonzero-exit`, `signal-exit`, `io-error` and `cleanup-failed`. The checker owns
the envelope, attribution and cause; stdout enters only its JSON-serialized
message. Ordinary policy rule votes are not fabricated.

The hook validates shape, byte bounds, invocation echo and empty stdout. A valid
failure is a distinct rejection, independent of ordinary rule rejection budgets.
Malformed failures follow the checker-error policy. Strict deployment uses
`onCheckerError: deny` and disables authorization caching. Agent-visible delivery
still requires the hook integration tracked in
https://github.com/agent-guardrails/opencode-shell-warden-hook/issues/36.

## Direct-child lifecycle

Use one directly spawned child per check, without a supervisor, process-group
protocol or parent-identity lookup. Bounded concurrent input/output handling
prevents pipe backpressure from defeating the timeout. The configured deadline
accounts for elapsed spawn, input delivery and execution while the checker is
running; a blocking OS spawn call has no independent watchdog. The hook remains
the outer checker deadline.

Normal completion uses the direct child's exit status. It does not wait
indefinitely for output EOF held by descendants. On timeout or controller I/O
failure, terminate the direct child and attempt bounded reaping; failure to clean
up blocks checking. A 100 ms cleanup allowance is separate from the configured
script deadline. Unsupported platforms fail required checks rather than skip them.

There is no guarantee of cleaning up a script's entire descendant tree, or of
terminating scripts after the checker itself is forcibly killed. Scripts own the
lifecycle of their helpers. This is a trusted-program runner, not a sandbox or
process-tree supervisor.

## Verification and delivery

- Preserve all-pass ordinary allow/ask/deny and uncertainty through the real CLI.
- Nonzero stdout is delivered with check ID and numeric exit code; empty,
  whitespace-only, invalid UTF-8 and terminal-only output use the fallback.
- Exit-zero output never restricts or appears in later failures.
- Check 4096-byte capture and 512-scalar message boundaries, Unicode cutoffs,
  visible truncation and stderr exclusion.
- Spawn errors, signals, timeouts and I/O/cleanup failures block; incomplete
  diagnostic output is not presented as a completed script explanation.
- Configuration validation/assembly still completes before any script side effect.
- Runtime tests cover input backpressure, output floods, direct-child timeout,
  reaping and output descriptors held by descendants, without claiming tree cleanup.
- Update current schemas and specifications; verify checker, fixture tooling and
  supported hook behavior; obtain independent review. The proposed ADR remains
  Proposed until its approved introducing change is merged.
