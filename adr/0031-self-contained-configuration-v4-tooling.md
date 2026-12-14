# Self-contained configuration v4 tooling

Status: Proposed

## Context and problem statement

Configuration v4 needs one explicit source of truth and a verification path that
can run using its own schema, fixture recipes and structural grammar. Configuration
checks and verdict checks serve independent contracts and should have independent
entrypoints.

Tracking: https://github.com/agent-guardrails/docs/issues/77 and
https://github.com/agent-guardrails/shell-warden/issues/93.

## Decision drivers

- Make the current configuration contract independently authorable and verifiable.
- Preserve existing configuration acceptance, rejection and semantic coverage.
- Keep supported verdict and letter protocols unchanged.
- Avoid duplicate schema sources and checks that silently repair their inputs.

## Considered options

1. Maintain the canonical schema directly with native v4 fixture recipes.
2. Introduce a separate schema-source template and generate the canonical schema.

## Decision outcome

Choose option 1. `schemas/shell-warden.config.v4.schema.json` is the canonical
schema source. The fixture generator uses native v4 recipes and emits deterministic
fixtures and manifests, including separate schema-valid and loader-valid outcomes.
An unsupported-version fixture uses the generic value `999`.

The verdict generator and validator have dedicated entrypoints. A version-neutral
structural parser reads explicit Rust grammar markers; the v4 grammar CLI generates
or checks the canonical snapshot. Check mode never writes and distinguishes drift
from malformed or unavailable input.

The active CI path verifies configuration v4, supported verdicts, grammar drift,
fixture mirrors and the real checker. Its configuration inputs are self-contained.

## Consequences

Schema authors edit one canonical document and update the corresponding normative
specification and fixtures. Deterministic generation and independent validation
remain separate checks. No schema template copy or extra source-of-truth layer is
introduced. Runtime policy behavior and wire protocols are unchanged.
