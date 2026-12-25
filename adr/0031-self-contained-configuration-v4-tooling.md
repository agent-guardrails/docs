# Self-contained active contract tooling

Status: Proposed

## Context and problem statement

Configuration v4 and verdict v3 each need one explicit schema source of truth and
a verification path that can run using their own schema and fixture recipes.
Configuration checks and verdict checks serve independent contracts and have
independent entrypoints. Configuration also has a structural grammar check.

Tracking: https://github.com/agent-guardrails/docs/issues/77 and
https://github.com/agent-guardrails/shell-warden/issues/93.

## Decision drivers

- Make each active contract independently authorable and verifiable.
- Preserve existing configuration acceptance, rejection and semantic coverage.
- Keep supported verdict and letter protocols unchanged.
- Avoid duplicate schema sources and checks that silently repair their inputs.

## Considered options

1. Maintain each canonical schema directly with native contract fixture recipes.
2. Introduce separate schema-source templates and generate the canonical schemas.

## Decision outcome

Choose option 1. `schemas/shell-warden.config.v4.schema.json` is the canonical
schema source. The fixture generator uses native v4 recipes and emits deterministic
fixtures and manifests, including separate schema-valid and loader-valid outcomes.
An unsupported-version fixture uses the generic value `999`.

`schemas/shell-warden.verdict.v3.schema.json` is likewise maintained directly.
The verdict generator uses native v3 recipes, including schema and semantic
rejection cases, and never rewrites the schema. Isolated validator tests also
exercise malformed input and the response-byte boundary. Generation and validation
run with only the current contract inputs. Existing verdict fixture bytes and
expected outcomes remain unchanged; canonical and mirrored fixtures are checked
for missing, modified and unexpected JSON without writing or pruning files.

A version-neutral structural parser reads explicit Rust grammar markers; the v4
grammar CLI generates or checks the canonical snapshot. Check mode never writes
and distinguishes drift from malformed or unavailable input.

The active CI path verifies configuration v4, supported verdicts, grammar drift,
fixture mirrors and the real checker. Configuration and verdict inputs are
self-contained.

## Consequences

Schema authors edit one canonical document and update the corresponding normative
specification and fixtures. Deterministic generation and independent validation
remain separate checks. No schema template copy or extra source-of-truth layer is
introduced. Runtime policy behavior and wire protocols are unchanged.
