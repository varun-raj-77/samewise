# SW-064 — Match-result acknowledgements must describe the saved inputs and plan

## Trust boundary

After Samewise saves a mapping plan, the matcher may produce a large, schema-valid response. A response for the **same run ID** is still not sufficient evidence that it belongs to the **same immutable A/B files and confirmed mapping configuration**. Displaying mismatched results could cause incorrect reviewer identity judgments.

The browser now validates the successful matcher acknowledgement before opening the results view. It requires:

- The exact run ID and the dataset ID/SHA-256 fingerprint for **both** immutable source sides.
- The same confirmed mapping contract version and ordered mapping definitions, including each semantic family, matching/merge participation, normalization and column pair.
- A completed results/review/resolution/export stage with a non-null results summary.
- A non-null matcher version, matching non-null matcher provenance, and consistency between provenance and declared matcher version.

The semantic comparison is structural rather than a raw object-string comparison, so irrelevant JSON object property ordering does not trigger a false mismatch. **Mapping array order** and the human-approved mapping semantics remain important.

## Failure handling

When the response fails validation, the existing mapping view remains visible and the error is shown. No incorrect result is accepted as actionable evidence; no client-side decision is automatically submitted. Samewise does **not** silently retry matching or pretend that an interrupted result is a confirmed match.

The prior SW-061 recovery logic still checks an interrupted acknowledgement using a passive same-source/same-plan completed readback. SW-064's validator also checks that recovered projection at the final handoff. This does not replace authentication, server authorization, versioned run persistence or the actual reproducibility manifest.

## Verification

- `apps/web/src/match-result-ack.test.ts`: exact accepted projection, later completed stages, source mismatches, stale or missing results, mapping version/field/semantic/order discrepancies, missing or contradictory matcher provenance.
- `apps/web/src/App.test.tsx`: schema-valid but mismatched successful `POST /match` responses are rejected without displaying results.
- Standard TypeScript, Python, matcher benchmark and synthetic browser acceptance gates must pass at the exact integration head.

No changes to source records, matcher scores/candidate generation, thresholds, model calls, review decisions, survivorship, database, API contracts or production deployment.
