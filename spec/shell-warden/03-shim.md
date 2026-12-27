# 03 — Hook (OpenCode V2 Plugin Domain)

Version 2.3 · 2026-12-26 · Mechanism per ADR-0013 (reply automation);
invoker/state per ADR-0016, policy verdict v3 per section 12, and attributed
precheck failures per [14](14-prechecks.md).

## 3.1 Registrations

Registered in `setup(ctx)`:

```ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "opencode-shell-warden-hook",
  async setup(ctx) {
    const opts = validateOptions(ctx.options)   // 04-shim-config.md; invalid checker.command ⇒ disable (I2)
    const invoker = createInvoker(opts.checker, opts.budgets)
    const cache = createCache(opts.cache)
    const state = createSessionState(opts.rejectBudget)   // deny budgets per session (ADR-0010)

    const controller = new AbortController()
    void (async () => {
      try {
        for await (const ev of ctx.event.subscribe({ signal: controller.signal })) {
          if (ev.type !== "permission.asked") continue
          const d = (ev as any).data ?? {}
          if ((ev as any).location?.directory !== ctx.location.directory) continue  // foreign project
          void handleAsk(d, ev)
        }
      } catch (e) { /* subscription errors: log; requests then reach the human (fail-closed) */ }
    })()

    if (opts.asConfig?.observeShell) {
      await ctx.shell.hook("create.before", (ev) => observeShell(ev, opts))  // audit-only
    }
    await ctx.tool.hook("execute.after", (ev) => cache.evictForEvent(ev))   // same-key eviction on execution

    return () => { controller.abort(); void invoker.dispose() }
  },
})
```

**Mechanism (ADR-0013, unchanged).** The hook does NOT use a permission
evaluate hook: live smoke showed a hook-allow does not suppress a configured
ask on v2.2.x, and `ctx.session.get` inside the evaluate hook deadlocks
(10 §10.5). The substrate itself is the fail-closed boundary (`shell → ask` is
configured natively), and the hook **answers published requests**:

```
agent requests shell command
   → OpenCode evaluates rules → ask → publishes request (permission.asked)
   → hook: fresh or cached checker verdict
       allow → ctx.permission.reply(decision: "once")   → command runs
       deny  → ctx.permission.reply(decision: "reject", message: reason)
       ask   → NO reply → dialog goes to the human (escalation by silence)
```

Live-proven (OpenCode v2.2.x): the reply wins the race against the client
auto-reject (28 ms vs ~40 ms), and the rule reason reaches the agent in the
rejection error.

## 3.2 `handleAsk` algorithm (normative)

```
1. if opts.actions does not include data.action    → return (foreign ask; let it ride)
2. invocationId = data.source.messageID + ":" + data.source.id
   (data.source: { type: "tool", messageID, id }; absent on non-tool asks → synthetic)
3. key = hash(data.action + data.resources.join("\u0000") + cwd + agent)
4. cached = cache.get(key); if cached              → reply(cached); return
5. verdict = invoker.check(buildLetter(data))      → VERDICT | PRECHECK_FAILURE | ERROR
   PRECHECK_FAILURE → reject with validated attributed diagnostic; do not spend rule budget
   ERROR → verdict = opts.onCheckerError           // no checker error text into prompts
6. reply via ctx.permission.reply:
      allow → decision "once"
      deny  → decision "reject", message = r.message (≤512)
      ask   → no reply (escalation by silence)
7. if allow && opts.cache.ttlMs > 0                → cache.put(key, verdict, ttl)
```

Fail-safety:

- Every hook reply error is logged; an unanswered request resolution falls
  back to the native path (human in TUI, auto-reject in headless) — fail-closed
  (I3): the reply API never widens access (an allow reply applies only to a
  request whose checker verdict was allow).
- Released letter building stamps the project cwd into every `commands[].cwd`.
  The ask handler makes no OpenCode HTTP call to derive it, because re-entrant
  calls during permission processing can deadlock.

## 3.3 Invoker (one-shot spawn, shim-side lifecycle)

Per check (02 §2.1):

1. Build the letter (02 §2.2); the configured `maxRequestCommands` is warned and
   clamped at 128, and a request exceeding the effective limit or 64 KiB letter
   cap ⇒ **local degrade without spawn**.
2. Spawn `checker.command` (absolute argv[0], no shell, **empty child
   environment** — I1), write the letter, close stdin.
3. Read stdout to EOF; verdict deadline `budgets.checkTimeoutMs`; on breach
   SIGTERM → `killGraceMs` → SIGKILL ⇒ degrade (I3).
4. On exit zero, read and enforce the 64 KiB verdict cap before parsing. Parse
   exactly one JSON value only after that cap passes. Accept only the exact v3
   envelope with `protocol` equal to `shell-warden.verdict.v3` and its nested
   `result` (02 §2.10 and 12). Any schema or protocol failure MUST use
   `onCheckerError`. After exact schema validation, apply the active semantic
   invariants using the expected letter
   invocation ID and positional indexes: contiguous indexes equal to the array
   position in both letter and verdict, legal classification/match/verdict tuples,
   required deny message, both recognized diagnostics shapes, and aggregate
   consistency. The selected result's `invocationId` MUST echo the letter's
   `invocation.id`. Anything else (empty, garbage, multiple values, oversize,
   foreign echo, invalid coverage, or aggregate) ⇒ degrade.
5. Exit 3 MUST have empty stdout and a valid, at most 8192-byte attributed failure
   on stderr (14 §14.4), including invocation echo. A valid failure rejects
   independently of ordinary rule budgets. Invalid failures and all other
   nonzero exits degrade. Exit 2 (config invalid) ⇒ log the
   stderr line; every re-check will fail the same way until the user fixes the
   file (no retry ladder needed — stateless one-shot).
6. Concurrency cap `budgets.maxConcurrentSpawns` (default 8): newer requests
   beyond the cap degrade locally (fail-closed), never queue unbounded.

On plugin disposal, the invoker MUST reject new work and cancel outstanding
checks with the normal TERM/KILL grace. The event handler MUST suppress late
permission replies after disposal. Timeout/cancellation settlement MUST NOT wait
indefinitely for leaked descendant pipe writers. Checker stderr retention for
typed failures MUST be bounded; raw script/error text MUST NOT enter prompts.

There is no persistent process, no handshake, no restart ladder, no unhealthy
window: each check is independent; a crash affects only its own invocation
plus the debug-log violation note. Logs go to the hook log, never to stdout of
OpenCode and never into prompts.

## 3.4 Cache

Cached allows do not invoke the checker or its prechecks. Fresh checks require
`cache.enabled: false` or `cache.ttlMs: 0`; adding a check does not invalidate
existing cache entries. No per-result cache control is introduced.

Allow-only TTL LRU (`maxEntries`, default 1024), keyed
`hash(action ‖ resources ‖ cwd ‖ agent)`; TTL = hook option `cache.ttlMs`
(default 0 = never cache; the checker issues no TTL — v2 change, 02 §2.5).
Denies never cached (I9). Eviction: TTL, LRU overflow, `enabled` profile
changes. Config changes need no cache invalidation machinery beyond TTL:
uncached verdicts re-read the current rules file on every spawn (06 §6.1);
a cached allow may survive rule changes for at most one TTL — keep TTL small.
(The shim's engine-issued `cacheTtlMs` of v1.x is retired with the handshake.)

## 3.5 Per-session state (ADR-0010, ADR-0016)

The hook owns, keyed by `invocation.sessionID`, bounded (LRU, hook-chosen cap):

- **Deny budget**: counts denies per rule id per session within
  `rejectBudget.windowMs`; on exhausting `rejectBudget.maxRejections` the hook
  stops answering for that rule (07-style suspension is hook-side silence —
  first bypass logs a debug notice: the command then reaches the human via the
  native ask, never auto-allowed). Reset: window expiry.
- **Debug log** (opt-in `debug.enabled`): per check one NDJSON line — letter,
  verdict, matched rule ids, spawn/total timing, degradation reason if any;
  ≤ 16 KiB / depth ≤ 8; default dir `~/.local/state/shell-warden/hook/`
  (`debug.dir` override). MUST NOT write inside the project, the repo, or
  `~/.config`.

## 3.6 What the hook deliberately does NOT do

- No command parsing, classification or rule matching (checker's job, I5 posture of 0014 inside the binary).
- No prompt answering beyond the reply automation above.
- No evaluate hook / no event-effect mutation (removed with ADR-0013).
- No policy logic in TS: the ~400 LOC budget stands (no imports beyond
  `@opencode/plugin` + node built-ins).

## 3.7 Compatibility & distribution

- npm package; depends on a `@opencode/plugin` version compatible with the
  targeted OpenCode release. Verified live on v2.2.2–v2.2.5 (probe).
- Options object in `opencode.jsonc`; the substrate is part of the SAME config:
  `permissions: [ { action: "shell", resource: "*", effect: "ask" } ]` —
  this polarity IS the fail-closed boundary (ADR-0013).
- The checker binary ships separately (`shell-warden` releases, board P3);
  the hook cannot supply policy — the checker path, like the rules file, is
  user-global posture (ADR-0003), enforced by option validation (04 §4.3).

## 3.8 Verdict v2 release

The hook MUST accept only exact v2 and return the validated nested `result` to the
existing tighten-only path. Flat v1, absent or malformed protocol, malformed v2,
and semantic failures MUST use `onCheckerError`. The hook MUST NEVER synthesize
allow or provide a v1 fallback.

Publish v2-only hook and checker releases together as one coordinated pair for
[hook issue 13](https://github.com/agent-guardrails/opencode-shell-warden-hook/issues/13).
Deploy the v2-only pair together. No dual-read, compatibility matrix, old-checker
rollout, or v1 rollback is supported. Completion requirements are normative in
02 §2.9.
