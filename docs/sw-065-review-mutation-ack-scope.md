# SW-065 — Bind human-review mutation acknowledgements to current evidence

## Problem

Samewise's identity review is a high-stakes step within the reconciliation workflow: a human chooses SAME ENTITY or DIFFERENT ENTITY using explainable matcher evidence. The API must enforce authorization and validate each mutation, but the browser must also avoid accepting a **schema-valid response for another run, dataset, mapping plan or matcher version**.

Earlier reviewer-read protections covered queue and detail retrieval. The successful mutation acknowledgement and the readback following a 409 conflict still needed a comparable client-side evidence check.

## What changes

The acknowledgement validator checks the complete immutable source dataset IDs and SHA-256 fingerprints, ordered confirmed mappings, matcher version, and canonicalized matcher provenance (including the frozen matcher configuration). It permits review-progress, result-summary, identity-judgment and value-resolution state to change normally.

The validator is applied before adopting the response for:

- An individual SAME ENTITY / DIFFERENT ENTITY decision.
- Defer/restore updates and undo responses.
- Batch identity decisions.
- The optional authoritative readback after a 409 conflict.

**No automatic retry** is performed after a rejected decision or stale conflict. An unmatched readback is ignored rather than silently replacing the active review workspace; the original API conflict error is retained.

## Tests

- Unit coverage: correct review progress mutation, same provenance with different JSON key order, foreign run, changed immutable source, altered mapping setup, changed frozen matcher configuration.
- App-level regression tests: reject schema-valid successful responses for wrong run/source/plan/provenance without completing review, and reject a foreign 409 readback without retrying the identity decision.
- Full repository CI: TypeScript and Python checks, matcher evaluations, build, plus browser acceptance on the final integration path.

## Security and limitations

These are **client evidence-integrity checks**, not authentication, server authorization, cryptographic signatures, or proof that a specific decision was persisted. The API remains responsible for checking the requested candidate, run ownership and idempotency, and its persistent decision provenance. Review progress may legitimately change across a concurrent human session, but a different matching plan must not be adopted as if it came from the pending decision.

No candidate generation, scoring thresholds, source data, survivorship policies, backend storage, Railway infrastructure, manual deployment or live production testing is altered.
