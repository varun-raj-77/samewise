# SW-068 — Verify the result of an explicitly applied merge plan

## Risk

The reviewer must distinguish **preview** from **actual application** of deterministic field rules. A successful HTTP status and schema-valid run summary do not by themselves establish that the backend applied the reviewed plan. A response could claim the wrong number of resolutions, echo a different preview token, or show a saved policy with altered field rules.

The backend already enforces a SHA-256 preview-state token and returns the applied run, applied count and a recomputed preview. SW-068 validates that existing response instead of inventing a new API contract.

## Client acceptance gate

After the server returns, and **before** adopting its run state or announcing success, the browser requires:

1. The existing SW-066 immutable A/B dataset, confirmed-mapping and matcher-provenance validation to succeed.
2. A schema-valid echoed merge preview for the same run, **exactly the approved preview token**, policy version, field-level impact and aggregate counts. Parsing the schema first normalizes irrelevant object property ordering.
3. An integer `appliedCount` equal to the reviewed preview's `willHandle`. Missing, negative, fractional, NaN and inflated counts cannot become a success message.
4. A persisted survivorship policy on the returned run with the same policy version, ordered semantic field IDs, rule strategies and any trusted-source or timestamp options that the reviewer submitted.

If any requirement fails, Samewise rejects the acknowledgement, shows a scoped error, and does not adopt the returned run or claim application was successful.

## Evidence and tests

- Pure validator unit tests cover faithful echoes, property reorderings, changed tokens/policies/impact, false applied counts, missing policy and altered rule options.
- React integration tests cover a successful two-field apply and otherwise-successful HTTP responses with wrong token, incorrect count, missing echoed preview or changed saved strategy.
- Regression tests ensure neither failing responses nor preview-only requests silently apply or select business values.

The server is still the authority over durable commit, concurrency, snapshot token and actual resolution changes. This check is client-side evidence-integrity protection, **not** a signature, server authorization substitute or proof that a network failure could not have committed. No automatic mutation retry is introduced.

## Boundaries

No source records, matcher scoring, candidate generation, human identity decisions, survivorship strategy semantics, API endpoint, database, Railway or manual production deployment change.
