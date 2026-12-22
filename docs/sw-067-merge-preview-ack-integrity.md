# SW-067 — Verify merge preview scope before enabling Apply

## Why it matters

Samewise deliberately separates **entity identity** from **field survivorship**. The reviewer configures deterministic value-selection rules, previews their impact, and explicitly clicks **Apply**. The preview response is an untrusted read boundary: Zod validation ensures shape, but not that the calculated numbers and field IDs actually describe the rules the reviewer submitted.

A stale or mismatched preview could make a reviewer approve a different field plan, even though the backend's hashed preview token still controls whether an application request is accepted.

## Scope and implementation

The browser verifies each preview **before** showing the preview or unlocking Apply:

- Run ID matches the active reconciliation.
- Configured field count and returned per-field rows equal the submitted rule count.
- Each submitted semantic mapping ID is represented exactly once; no extra, omitted, duplicate or matching-excluded fields are allowed.
- Human-approved labels agree with the authoritative matching setup.
- Each field's outcome categories sum to its difference count; preserved-both does not exceed handled.
- Aggregate handled, manual-preserved and preserved-both counts reconcile exactly with the per-field outcome counts.
- Total differences cover all configured differences; remaining differences cannot be less than configured fields' unresolved differences.

**Unconfigured differences** remain accounted for in the aggregate remaining count, so no incorrect equality is imposed between per-field unresolved counts and the overall remaining number.

An invalid response produces an error, invalidates the proposed preview, and never enables Apply. The existing API token validation remains authoritative. The client neither changes rules nor chooses winning values.

## Verification

- Unit tests: valid out-of-order field rows; foreign run, field substitution, duplicates, omissions, changes in confirmed labels, and contradictory totals.
- Browser-level React tests: a response for the wrong semantic field, extra configured mapping, false outcome counts, or wrong display label must not display the Apply action or send a mutation.
- Existing matching, one-to-one, identity-review, survivorship, export and public-demo checks run with standard repository verification and CI.

## Boundaries

No candidate generation, source mutation, matcher scores, model calls, identity decisions, field-resolution strategy changes, persistence system or infrastructure. This is **client verification**, not a replacement for API-side authorization, preview-token validation, or reproducible run manifests.
