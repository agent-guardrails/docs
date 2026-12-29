# Restriction-only script checks on allow rules

Status: Draft

Tracking: https://github.com/agent-guardrails/docs/issues/80

Implementation: https://github.com/agent-guardrails/shell-warden/issues/95

Decision: [ADR-0033](../adr/0033-restriction-only-prechecks.md)

## Rule configuration

A policy allow rule may declare one `check`:

```json
{
  "check": {
    "command": ["/absolute/trusted/check-search-scope", "--root", "/absolute/repository"],
    "timeoutMs": 500,
    "onFailure": "ask"
  }
}
```

The optional field is absent on rules without a check. When present, it is a
closed object with `command` and `timeoutMs` required; `null` is invalid. The
command contains 1–32 literal argv strings without NUL, with an absolute
executable at index zero. `timeoutMs` is an integer from 100 through 1000.
The optional `onFailure` selects `"ask"` or `"deny"`; omission means `"deny"`.
Null, other strings (including `"allow"`), and non-string values are invalid.
A check uses the enclosing rule's identity and configured message.

Programs, interpreters, imports, helpers and parent directories are trusted
user-installed policy. The checker validates the entire assembled configuration
and letter before any script side effects. Validation-only calls never run scripts.

## Input and execution order

The checker sends one JSON object followed by EOF, capped at 66560 bytes:

```json
{"cwd":"/project","command":"rg needle src"}
```

The only fields are `cwd` (`Command.cwd`) and `command` (`Command.raw`).
The cwd is caller-supplied; the current hook supplies project location, not an
attested execution workdir. The checker invokes the executable directly with
literal arguments, an empty environment and child cwd `/`. There is no shell
interpretation, repository discovery or per-part cwd reconstruction.

For each letter command, collect the profiles selected for its non-dead parts
before static rule matching. An overflowed command skips checks. Run every
checked rule in the selected profiles sequentially in canonical profile and
rule order, including rules that will later fail static matching or coverage.
Memoize its outcome by `(profileId, ruleId)` for that letter command and reuse
it across the command's parts. A later letter command or invocation evaluates
its checks again.

The invocation-wide 2000 ms execution budget starts at the first check. A
running check uses the earlier of its own deadline and the shared deadline.
After exhaustion, remaining checks fail without spawning.

## Static evaluation and ordinary votes

Each rule retains its declared action and matcher. A checked allow rule votes
only after successful classification and allow coverage; failed or unknown
classification or coverage contributes no vote and retains ordinary rejected
diagnostics. For a covered allow rule:

| Check outcome | Rule vote |
|---|---|
| Absent or exited zero | `allow:<ruleId>` |
| Normal nonzero exit or execution fault | `ask:<ruleId>` or `deny:<ruleId>`, as selected by `onFailure` |

A covered allow attempt remains `matched` when its check fails but is not
`qualified`. Qualification requires successful coverage and an allow vote.
`rejected` reports coverage failures only; script failures add no reason to
its catalog. Do not reinterpret the allow matcher as an ask or deny predicate or
mutate the rule's action. The selected failure action applies to all failure
causes, including spawn, timeout, shared budget exhaustion, signal, I/O,
cleanup and unsupported platforms. Ordinary vote precedence
(`deny > ask > allow`), command and letter reduction, and message selection
apply. A failed check is not a global veto.

The checker returns the ordinary verdict on stdout with exit zero. The
verdict protocol and validator are unchanged. The hook handles an `ask`
without a reply: the native prompt remains and the hook does not forward the
failure message to the user. For `deny`, existing message and budget handling
apply. Error handling and caching also remain unchanged.
Native OpenCode allows and reused or cached authorization can avoid a checker
invocation. Exit zero from a script never authorizes a command by itself.

## Diagnostics

For a normal nonzero exit, bounded usable stdout is the primary explanation.
If none remains, use the rule's configured `message` if useful, then
`denied by shell-warden policy` for `deny` or
`confirmation required by shell-warden policy` for `ask`. For an execution
fault, discard partial stdout and use the same fallback sequence. Exit-zero
stdout is ignored.

Retain at most the initial 4096 stdout bytes; drain excess while the direct
child runs. Send stderr to the null sink; it is not forwarded or automatically
logged. In captured stdout, discard an incomplete final UTF-8 sequence only
if capture was truncated; other invalid UTF-8 uses the fallback. Neutralize
terminal/control characters and trim surrounding whitespace.

The checker prefixes the explanation with the rule identity and the numeric
exit code or checker-owned fault cause. Limit the entire message to 512
Unicode scalar values, including the prefix and `… [truncated]` marker when
capture or message length was cut. Do not prepend the full rule message to a
usable script explanation.

Stdout is an agent-visible publishing channel. Script authors are responsible
for curated explanations that omit secrets and unfiltered repository content.
Attribution and control-character handling do not prevent prompt injection.
The resulting text is diagnostic data, never code or authorization.

## Direct-child lifecycle

Run one direct child per check with concurrent bounded input/output handling.
The check deadline accounts for elapsed spawn, input delivery and execution
while the checker is running. Blocking OS spawn has no independent watchdog;
the hook remains the outer checker deadline.

Normal completion uses the direct child's exit status without waiting
indefinitely for output EOF held by descendants. On deadline or controller
failure, terminate the direct child and attempt bounded reaping within a
separate 100 ms cleanup allowance. Unsupported platforms fail checks rather
than silently skip them.

This runner is not a sandbox or process-tree supervisor. Scripts own the
lifecycle of their helpers. Descendant cleanup and cleanup after forced
checker termination are not guaranteed.

## Verification

- Validate the allow-only rule shape, argv and timeout boundaries, the closed
  optional `onFailure` enum, assembled policies and exact two-field script input.
- Exercise per-command order and reuse, rerun on later commands, execution of
  later-uncovered rules, overflow skipping and the no-effects validation flow.
- Test successful allow, default and explicit deny, and explicit ask votes;
  verify coverage diagnostics, `deny > ask > allow` precedence and messages
  through the CLI. Keep the existing hook path for deny and the native prompt
  for ask.
- Verify nonzero stdout, fallback, exit-zero silence, byte/scalar boundaries,
  stderr exclusion and partial-output discard on infrastructure faults.
- Exercise input backpressure, output floods, budget exhaustion without spawn,
  bounded reaping and output descriptors held by descendants.
