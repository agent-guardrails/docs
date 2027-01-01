# Shell Warden preflight MCP

Status: Proposed

- Tracking: https://github.com/agent-guardrails/.github/issues/51
- Implementation repository: https://github.com/agent-guardrails/shell-warden-preflight-mcp
- Decision: [ADR 0034](../adr/0034-advisory-shell-warden-preflight-mcp.md)
- Specification entry point: [Shell Warden preflight](../spec/shell-warden-preflight/README.md)

## Purpose and authority

Preflight asks what the configured Shell Warden checker says about one
hypothetical shell request. It does not execute the command, authorize a later
execution, or change the native hook. The native OpenCode permission flow and
Shell Warden enforcement still apply to every actual shell request. There are
no native permission calls, hook budget changes, retries, or verdict caches.

For `ask`, `deny`, or an error, defer the shell action, explain the reported
reason, and continue independent permitted work. Do not change spellings, tools,
or routes to evade the decision. An `allow` does not bypass any native check.

## Local startup and trust

The standalone server runs compiled TypeScript ESM on Node.js 24 or later,
with the official `@modelcontextprotocol/server` SDK pinned to `2.6.0`. It
uses stdio only; it has no HTTP endpoint or network service.

```text
/absolute/path/server --checker ABSOLUTE --config ABSOLUTE [--config ABSOLUTE ...] [--sha256 HEX]
```

The operator supplies exactly one absolute checker path and at least one
absolute policy file path. Repeat `--config` in policy order. The optional
`--sha256` takes exactly 64 hexadecimal digits and is checked against the
checker file before each spawn, without caching. Reject malformed or unknown
startup arguments, including arbitrary checker argv overrides. There is no
environment-variable, PATH, or default-file discovery.

The operator selects the same checker executable and ordered configuration
files as the hook. Preflight neither proves parity nor inspects or alters hook
configuration. Each fresh checker reads the current policy from the configured
paths. The operator protects the executable, configuration files, and their
parent directories from untrusted changes. The optional pin detects a digest
mismatch but provides no atomic hash-to-exec guarantee and does not pin the
policy files. Empty child environment and fixed cwd constrain the invocation;
they are not a sandbox for a malicious checker.

## Tool input and checker handoff

The only tool is `check_shell({command, cwd})`. Its
[input schema](../schemas/shell-warden-preflight.input.schema.json) is a closed
object with both string fields required:

| Field | Contract |
|---|---|
| `command` | Whole command text, 1–8,192 UTF-8 bytes. No trimming, splitting, shell expansion, or rewriting. |
| `cwd` | Caller-supplied hypothetical absolute POSIX path, 1–4,096 UTF-8 bytes. Starts with `/`; treated lexically and passed unchanged. No filesystem resolution, normalization, or requirement that it exist. It is not authoritative for later execution. |

Reject unknown fields, NUL, and lone UTF-16 surrogates. Character bounds in
the schema supplement, rather than replace, the runtime UTF-8 byte checks.

Spawn the configured checker directly, with `shell: false`, `env: {}`, and
process `cwd: "/"`. Its only arguments are the configured `--config`/path
pairs, in order. Send exactly one UTF-8
[letter v1](../schemas/shell-warden.letter.v1.schema.json) to stdin and close
stdin. The server creates the invocation identifier and connection-local session
identifier. Use `action: "shell"` and one command entry at `index: 0`, with the
unchanged command as `raw` and the supplied path as `cwd`.

The checker alone parses the command and evaluates
[policy v4](../schemas/shell-warden.config.v4.schema.json). Neither the server
nor the checker runs the proposed command or lets it cause logging, file writes,
or network requests. Checker stdout is protocol input, not a
tool result until it is validated; discard stderr without logging it.

### Verdict validation and provenance

After clean checker exit and complete stdout, require a single UTF-8 JSON
[verdict v3](../schemas/shell-warden.verdict.v3.schema.json). Run the existing
full semantic parser against the exact submitted letter, not just JSON Schema
validation. This includes invocation echo, positional count and indexes,
restrictive aggregate reduction (`deny > ask > allow`), classification/match
tuples, and diagnostic bounds and consistency. The validated `V3Result` is
returned without reinterpretation. No second parser of shell text or second
policy evaluator is introduced.

Vendor the side-effect-free
[`src/verdict-v3.ts` and `src/types.ts`](https://github.com/agent-guardrails/opencode-shell-warden-hook/tree/main/src)
and the [canonical 62 verdict v3 vectors](../schemas/fixtures/shell-warden.verdict.v3/manifest.json),
including their manifest. Record the full upstream commit IDs, source paths,
and SHA-256 digests in the implementation repository. Check exact file bytes,
digests, and the fixture inventory against those pinned sources; missing,
modified, or unexpected vector files fail verification. Replay all vectors
against the vendored parser. The parser needs no hook runtime. A new
cancellation-aware lifecycle adapter, rather than the hook invoker, owns
preflight's child process, admission, and deadlines. No hook changes or hook
release dependency are needed.

## Limits and lifecycle

These are fixed for the initial release. `KiB` and `MiB` are binary units.

| Boundary | Limit and handling |
|---|---|
| SDK stdio input frame | 128 KiB per frame; enforce before unbounded accumulation or decode. An oversized frame is a transport failure, not a tool invocation. |
| Serialized UTF-8 letter | 64 KiB before spawn. |
| Checker stdout | 64 KiB total, counted in bytes before decoding. |
| Checker stderr | 16 KiB total, counted in bytes and discarded without retention. |
| Final serialized tool result | 1 MiB UTF-8, including both structured and text copies and tool-result fields, before SDK transport framing. |
| Admission | Eight in flight, no wait queue. |
| Deadline | 2,000 ms from admission, including pin verification. |
| Kill grace | 250 ms from SIGTERM before SIGKILL if the child has not closed. |

Validate input before spawning. Admit the request before starting any
asynchronous pin work. The ninth call returns `busy` without pinning or
spawning. Cancellation and the deadline apply during the pin as well as during
the checker run. A pin that finishes after termination of the request cannot
launch the checker.

Record a terminal failure once and never replace it with a late verdict. On
timeout, cancellation, output-limit breach, connection close, or server
shutdown, terminate any admitted live child with SIGTERM and then SIGKILL if
needed. Keep its slot until actual child `close`, not merely a signal, `exit`,
or a result returned to the caller. If no child was spawned, release the slot
when the admitted work has stopped. Stop admitting work during shutdown.
Validate stdout only after close, with exit status zero and no terminal
failure. SDK request cancellation yields no response; connection close also
precludes a reply. A result is successful only if validation and serialization
finish before the deadline, with no intervening cancellation or failure.

## Tool result

The [output schema](../schemas/shell-warden-preflight.output.schema.json)
describes `structuredContent`: exactly one of these two closed forms. Whenever
a tool result is returned, the text content contains equivalent JSON. Resolve
the canonical schema's relative verdict reference from local schema data, not
over the network.

| Form | `structuredContent` | MCP `isError` |
|---|---|---|
| Validated evaluation | `{ advisory: true, executed: false, evaluation: { protocol: "shell-warden.verdict.v3", result: V3Result } }` | `false` for all three verdicts, including policy `ask` and `deny` |
| Tool failure | `{ advisory: true, executed: false, error: { code, message } }` | `true`; no `evaluation` |

Use a server-owned, generic message of 1–512 characters. Never put the command,
paths, environment, raw stdout or stderr, exception text, or secrets in a
failure. A validated evaluation can carry existing policy messages and
diagnostics; operators should not place secrets in those policy fields.

| Error code | Meaning |
|---|---|
| `invalid_arguments` | Invalid tool arguments or a letter over its bound; no checker spawn. |
| `busy` | No admission slot available. |
| `pin_mismatch` | The readable checker file did not match the configured digest. |
| `checker_unavailable` | The configured checker could not be read for pinning, launched, or supplied its letter. |
| `timeout` | The admitted request exceeded its deadline. |
| `cancelled` | Cancellation of the admitted operation; SDK request cancellation itself suppresses the response. |
| `checker_exit` | The checker exited nonzero or by signal without an earlier terminal cause. |
| `output_limit` | The checker exceeded a stream bound or the serialized tool result would exceed its cap. |
| `invalid_response` | Checker stdout failed decoding, envelope validation, or the semantic parser. |
| `shutting_down` | The server is stopping and cannot accept or finish the request. |

## OpenCode V2 example

Use an operator-installed executable, not an `npx` download. Merge the entry
under `mcp.servers` in the operator's OpenCode configuration:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "shell-warden-preflight-mcp": {
        "type": "local",
        "command": [
          "/absolute/path/server",
          "--checker",
          "/absolute/path/shell-warden",
          "--config",
          "/absolute/path/policy.json"
        ],
        "codemode": true
      }
    }
  }
}
```

## Acceptance checklist

- [ ] Use an SDK stdio client to discover exactly `check_shell` and make calls.
  Check that advertised schemas are usable without a network fetch, that
  structured and text results contain equivalent JSON, that only failures set
  `isError`, and that the input frame cap holds at and over its boundary.
- [ ] Run a genuine checker with policy v4. Compare preflight with the uncached
  hook check for the same whole command, cwd, checker, and ordered policy
  files, including allow, ask, and deny. Compare policy results excluding the
  invocation identifier; check each invocation echo independently. Verify that
  changing the policy at the same path affects the next call without restarting
  preflight.
- [ ] With controlled marker, network, and temporary-file capture fixtures,
  verify the proposed command has no effects. Assert exact argv, empty
  environment, root process cwd, unchanged letter fields, and stdin EOF.
- [ ] Exercise invalid startup and call shapes, absolute lexical cwd, NUL, lone
  surrogates, multibyte and serialization bounds, and the byte-exact input and
  output limits. Cover a matching pin, mismatch, unreadable file, changed file
  between calls, and pin completion after cancellation or deadline.
- [ ] Cover spawn and stdin failures, malformed UTF-8/JSON and invalid
  semantic responses, a nonzero exit after valid-looking output, and stdout,
  discarded stderr, and serialized result overflows. Assert the error shape
  and that errors contain no captured checker data.
- [ ] Exercise eight admitted calls and immediate rejection of the ninth,
  deadlines during pinning and child execution, cancellation without an SDK
  reply, disconnect and shutdown, SIGTERM-to-SIGKILL escalation, slot retention
  until `close`, and late output never becoming a successful result.
- [ ] Check the vendored parser sources and fixture inventory against the
  pinned bytes and digests, and run all 62 shared verdict v3 vectors.
- [ ] In a real OpenCode V2 session with the server installed and configured,
  discover and call it through Code Mode. Verify that a native shell deny is
  still enforced, including when a hypothetical preflight returned `allow`.
  Record this check as blocked, not passed, if operator configuration is not
  available.

## Roadmap

Keep the [existing roadmap placement](https://github.com/orgs/agent-guardrails/projects/1/views/4)
for the tracking issue. Its date bounds are for visualization only, not a
delivery commitment or effort estimate. This work runs in parallel with
[docs#59](https://github.com/agent-guardrails/docs/issues/59).
