# SW-063 — Verify mapping-save acknowledgements before starting a matcher run

## Risk

The browser previously parsed a mapping-save response into the expected run-summary schema and checked only the run ID. A valid response could still describe **different immutable source datasets**, a **different confirmed matching plan**, or **stale match results**. Starting the matcher from that response would cause the UI to continue a workflow that the reviewer did not actually confirm.

## Boundary

The new client-side mapping-save acknowledgement validator checks, before applying state or posting a match job:

- The exact run ID matches the run whose user submitted the plan.
- Both source dataset IDs and SHA-256 fingerprints match their immutable values before submission.
- The server returned a mapping stage with no old results summary.
- The ordered set of mappings has the same count and exact mapping IDs, labels, column pairs, normalization, matching participation, and merge participation as the submitted snapshot.
- Every explicitly submitted semantic family, including the conservative `unknown`, is preserved. Only a legacy mapping with **no** submitted semantic family may receive a backend-inferred semantic family.

The app freezes the submitted mappings as a copied snapshot before the HTTP request. If the user types a newer edit while the save is pending, the newer draft stays local; the acknowledged snapshot does not overwrite it.

## Failure behavior

A mismatched but schema-valid save acknowledgement fails closed. No `POST /match` is issued, no foreign result is rendered, and the existing user-controlled plan is not silently declared saved. The UI reports the mismatch. This is not an authentication boundary or cryptographic proof: the API must still enforce source ownership, run consistency and server-side matching conditions.

## Tests and release gates

Unit tests in `apps/web/src/mapping-save-ack.test.ts` cover foreign runs, source fingerprint/ID changes, missing sources, stale results, added/reordered mappings, changed label/columns/normalizer/roles, explicit unknown, and legacy inferred family.

Integration tests in `apps/web/src/App.test.tsx` verify that mismatched responses never result in a matcher request, including cases with valid-looking response schemas. Standard TypeScript lint, type checking, unit/integration, matcher benchmarks, production web build and synthetic browser acceptance must pass on the exact PR head.

## No changes

No matcher scoring, candidate generation, thresholds, source records, server persistence, survivorship, identity judgments, or deployment infrastructure changes. Source datasets remain immutable and human-approved mapping semantics remain authoritative.
