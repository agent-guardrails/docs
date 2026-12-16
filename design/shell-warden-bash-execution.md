# Bash startup evidence and explicit script operands

Status: proposed implementation design.
Engine tracking: https://github.com/agent-guardrails/shell-warden/issues/74
Contract tracking: https://github.com/agent-guardrails/docs/issues/52

## Goal

Support an explicitly approved Bash script path and constrained arguments
without permitting arbitrary Bash or relaxing opaque-evidence rejection.
Preserve observed startup environment through extraction so that
`BASH_ENV=/tmp/inject.sh bash -c 'approved command'` cannot inherit permission
from an approved child. Every interpreter and script child participates
independently in the existing most-restrictive reducer.

## Selected bounded behavior

- Model `bash -c STRING` and `sh -c STRING` only when `-c` immediately follows
  the executable. Apart from explicitly modeled noexec recognition, other
  interpreter options remain opaque. Trailing words
  establish unmodeled `$0`/positional bindings: retain an opaque parent and
  still extract the command string, without appending those words to child argv.
- Model `bash /absolute/script [ARG...]` and
  `bash -- /absolute/script [ARG...]`. The script operand is a literal normalized
  absolute path. Arguments after it are script arguments, even `-n` or `-c`.
  The Bash parent's positionals retain the path and all following tokens;
  only the script child's profile parses script options. Optional `argv.exact`
  uses original argv, including the interpreter-side `--` boundary.
- Emit a script child whose head is exactly that path, with original argument
  tokens. Existing exact executable selection and coverage determine permission
  independently for the interpreter parent and script child. The parent rule
  covers the script path, arguments and nested child, not merely the child verdict.
  Do not recursively interpret the script filename as an interpreter, read its
  contents, resolve symlinks, search PATH, or infer trust from its basename.
- Keep a `--` word after the script operand opaque even with ordered matching:
  normal script option parsing removes that boundary. This does not affect the
  modeled interpreter boundary before the path.
- Every visible environment assignment reaching a command-string or
  file-execution invocation makes its interpreter opaque. This boundary covers startup
  hooks such as `BASH_ENV` without pretending to enumerate all loader hooks,
  imported functions, option variables, or vendor-specific environment behavior.
  A rule covering the assignment as a string cannot prove absence of extra code.
- Preserve explicit noexec recognition: it requires the selected mode and
  exact ordered argv, independently covers literal assignments and redirects,
  and emits no script-execution child. File execution needs neither noexec
  activation nor an ordered argv constraint.
- Retain every interpreter parent as a participating part. Independently
  extracted command/script children still contribute restrictive decisions.
- Preserve all leading shell-prefix assignments, in order, through supported
  wrappers. Utility assignments remain on the opaque `env` parent and do not
  become direct shell-prefix evidence. Preserve wrapper redirects through child evidence.
  For a command-string wrapper, inherited evidence is included on each child
  as well as retained on the parent.
- Keep assignment-only segments participating with default ask rather than
  dropping possible shell-state changes. Preserve quoted empty argument tokens
  so a script's exact argument coverage cannot silently omit them. Quoted or
  escaped digits adjacent to a redirect remain arguments, not IO-number tokens.
- Keep existing depth/evidence bounds, diagnostic reason vocabulary, and verdict
  format. The conservative startup case uses `opaque-expansion`.

This is a bounded extension of existing wrapper extraction, preserving uniform
parent participation, exact spelling enrollment and configuration v4 selectors.
It adds no configuration fields or host permission exceptions.

## Policy shape

The [current-schema fixture](../schemas/fixtures/shell-warden.config.v4/valid/bash-script.json)
uses two independent profiles. The Bash profile enrolls the exact interpreter
spelling, requires the script path plus `list-items 123`, and covers only a
complete, allowed wrapper child selecting the script profile. The script
profile enrolls `/opt/tools/service-cli.sh` and requires exactly `list-items 123`.
Both reject options, environment and redirects. Each chain sibling needs its
own complete allow proof.

## Trust boundary

Script trust is the configured exact interpreter and script paths plus full
independent coverage. It is not content auditing or a binary identity guarantee.
Bare or relative file-execution operands, stdin mode, dynamic paths, unmodeled interpreter options,
and non-normalized absolute script spellings stay opaque.

The letter has no inherited execution-environment snapshot. This change accounts
for assignments observable in the parsed command and its supported wrapper
ancestry; it does not certify an unknown ambient environment. A general environment
model or environment sanitization requires a separate end-to-end contract.
Operators establish trusted ambient startup state, including `BASH_ENV`, and
protect the interpreter, script, its parent directories and invoked code.
Shell state-changing commands and unsupported syntax continue to require their
own decisions; no shell-state simulation is introduced.

## Verification

1. Failing-first checker-only regression for the reported prefix and `env` form.
2. Multiple assignments, nested command-string/transparent wrappers, startup
   options and startup variables including empty values; explicit environment
   allow coverage cannot override interpreter opacity.
3. Exact script path with allowed arguments; changed path, extra arguments,
   `-n`/`-c` as script arguments, script-side `--`, dynamic/relative/stdin forms,
   and unsupported flags; missing either profile or nested coverage cannot allow.
4. Environment and redirect coverage survives wrapper extraction.
5. Denied children still dominate opaque parents; recursion and evidence caps
   remain fail-closed; command aggregation includes each command.
6. Real checker CLI letters exercise the same cases without executing scripts.
7. Standalone and independently approved chain calls; restrictive suffixes remain
   visible across comments and newlines.
8. A profile supporting both file execution and noexec preserves their independent
   grants, original ordered argv, and distinct child extraction.
9. Rust tests, formatting, Clippy, current-schema fixtures, and grammar drift checks.

The operator's live command limit remains 1 throughout this work.
