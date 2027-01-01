# 34. Expose Shell Warden preflight as a standalone advisory MCP tool

Status: Accepted

## Context and problem statement

An agent needs to see how Shell Warden would evaluate a proposed command before
making a native shell request. The OpenCode hook is the enforcement path; it
does not export a standalone checker client. Preflight won’t have execution-time
context or authority and cannot spend native permission budgets or replace
native decisions.

Tracking: https://github.com/agent-guardrails/.github/issues/51.

## Decision drivers

- Evaluate the same command against the same operator-selected checker and
  ordered policy inputs without copying shell parsing or policy evaluation.
- Keep preflight non-executing and independent of the hook's release and
  permission lifecycle.
- Bound checker work, including cancellation and shutdown, and never turn a
  checker failure into an `allow` verdict.

## Considered options

- Add preflight to the hook: this would couple discovery and release to the
  enforcement plugin, without making the advisory result authoritative.
- Extract and publish a shared checker client: there is no such export today.
  Extraction would require a hook change and a coordinated dependency before
  the initial release.
- Add a standalone, local stdio MCP server: reuse the existing one-shot checker
  protocol and the hook's pure verdict parser; give preflight its own bounded
  process lifecycle.

## Decision outcome

Choose the standalone [shell-warden-preflight-mcp](https://github.com/agent-guardrails/shell-warden-preflight-mcp)
server with exactly one advisory `check_shell` tool. It sends a one-shot letter
to the explicitly configured checker and returns only a validated verdict or a
typed failure. Vendor the hook's side-effect-free verdict parser and types,
with pinned provenance and byte-parity checks against their sources. Neither
the tool nor its output participates in native permission handling.

See the [proposed design](../design/shell-warden-preflight-mcp.md) for the
trust boundary, fixed limits, schema, and acceptance checks.

## Consequences

The hook remains the enforcement path and needs no change or new release.
The operator supplies and protects the checker and policy paths; deploying
preflight does not prove that the hook uses those same inputs. The server
owns cancellation, cleanup, and drift checks for its vendored sources and
shared verdict vectors. A successful `allow` is only a prediction for the
submitted command and hypothetical working directory.
