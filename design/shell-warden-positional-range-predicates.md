# Positional-range predicates

Status: Draft; implementation companion, not an accepted contract.

Tracking: https://github.com/agent-guardrails/shell-warden/issues/90  
Contract: https://github.com/agent-guardrails/docs/issues/75  
Decision: [ADR-0029](../adr/0029-positional-range-predicates.md)

## Goal and boundaries

Reject a command when at least one selected positional argument fails a regex,
without interpreting its search patterns or option values as paths. Reuse the
existing positional coordinate, token selector, option parser, and three-valued
predicate evaluator. No command-specific analyzer, runtime variable resolution,
finite end-index, or general boolean-expression language is introduced.

## Proposed syntax

```json
{
  "arguments": {
    "anyNot": {
      "coordinate": { "index": 1, "remainder": true },
      "value": { "regex": "/(?:.|\\n)*" }
    }
  }
}
```

`anyNot` is an ordinary argument predicate, available to ask/deny rules and
ordinary fallback hints, but rejected on allow. The object has exactly the two
required fields shown. `value` reuses the complete token-selector vocabulary:
`any`, `oneOf`, `regex`, or `path`, with their existing validation and meanings.
Other conditions remain conjunctive. `exact` and `prefix` remain mutually
exclusive; `arguments.remainder` remains allow-only.

### Selection

Let P be the ordered positional list after removing the executable head,
recognized options, and all their consumed values.

- `{index:n}` or `{index:n,remainder:false}` selects P[n], if present.
- `{index:n,remainder:true}` selects the inclusive suffix P[n..].
- Indexes are zero-based unsigned 32-bit integers.
- An index equal to or beyond the list length selects an empty range.
- An empty token is an observed value, not an empty range.

This agrees with existing positional coordinates used by path sources and path
matching. Human “second positional onward” is index 1; “first positional onward”
is index 0. No separate range representation is needed.

### Quantifier and uncertainty

Evaluate `ANY(selected token, NEGATE(shared token selector result))`.

| Selected values | Result |
|---|---|
| Empty selection | NoMatch |
| All comparisons Match | NoMatch |
| At least one comparison NoMatch | Match |
| No definite failure and at least one Unknown | Unknown |

Negation preserves Unknown. A definite failure wins over an unknown token,
regardless of order. A known-false conjunct elsewhere still makes the complete
rule NoMatch. A matching deny emits the normal deny vote; an applicable unknown
restriction retains the existing ask floor, including alongside a complete
allow. NoMatch emits no vote and never grants permission.

Regex remains whole-value, known-value-only `re2-v1`. Parameter display text
is not a resolved value. Invalid regexes/configurations fail during loading;
there is no permissive fallback. Invalid option evidence retains its existing
handling. This feature does not establish filesystem containment or symlink
safety.

## The two rg forms

Declare `regexp` with aliases `-e`, `--regexp`, arity 1, and inline values enabled.
Declare other supported value-taking options normally; the shared parser removes
their values too.

```json
[
  {
    "id": "rg/relative-positional-path",
    "action": "deny",
    "message": "Use absolute search paths.",
    "match": {
      "options": { "absentAll": ["regexp"] },
      "arguments": {
        "anyNot": {
          "coordinate": { "index": 1, "remainder": true },
          "value": { "regex": "/(?:.|\\n)*" }
        }
      }
    }
  },
  {
    "id": "rg/relative-path-with-regexp",
    "action": "deny",
    "message": "Use absolute search paths.",
    "match": {
      "options": { "presentAny": ["regexp"] },
      "arguments": {
        "anyNot": {
          "coordinate": { "index": 0, "remainder": true },
          "value": { "regex": "/(?:.|\\n)*" }
        }
      }
    }
  }
]
```

These are fragments, not complete configurations. `rg pattern PATH…` skips its
first positional; `rg -e pattern PATH…` checks all positionals. Repeated `-e`
and inline `--regexp=value` consume their values. The regex permits newlines
after the initial slash: `/.*` alone does not. Lexically normalized path selectors
cannot test absolute *spelling*, because relative paths are joined to cwd.

These two rules do not model every rg mode. File-supplied patterns and listing
modes require their own declarative guards. Empty selections do not deny implicit
cwd searches; policies requiring an explicit path need a separate rule.

## Compatibility, delivery, and verification

Keep config v4, letter v1, and verdict v3. This adds closed syntax without
reinterpreting any valid existing configuration. Older loaders reject `anyNot`.
Before downgrading, remove policies using the new field. Allow's universal
remainder coverage, including vacuous coverage of an empty suffix, is unchanged.

Update the spec, v4 schema generator and generated schema, grammar snapshot,
canonical fixtures and engine mirrors together with implementation. Preserve
historical v2/v3 schemas. Test through loader, parsed letters, evaluator, and
verdict validation; use CLI golden cases for both rg forms.

Coverage includes mixed paths, inclusive and single-index boundaries, empty
ranges versus empty tokens, Unicode/newlines, repeated/inline/other option
values, unknown propagation and false conjunctions, independent allows,
malformed syntax/regexes, every reused token-selector arm, and unchanged allow
exact/prefix/remainder behavior. Run the Rust tests, formatting and clippy,
deterministic schema/snapshot generation checks, fixture validation, and an
independent review before handoff.
