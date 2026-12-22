# SW-069 — Keep AI-proposed column mappings within uploaded schema

## Product boundary

Samewise uses AI to suggest **semantic correspondence between uploaded columns**, not to decide whether individual records describe the same entity. A structured model response can still refer to a nonexistent or stale column, or return duplicate suggestion IDs. Such a response must not become an actionable mapping just because its JSON shape passes schema validation.

## Added validation

Before displaying a new recommendation or adopting a confirmation response, Samewise checks:

- The proposal belongs to the exact active reconciliation, with both immutable source profiles present.
- Each proposed A and B field exists in the actual uploaded dataset profile.
- Accepted/edited final mappings and already confirmed mappings also refer to existing columns.
- Suggestion IDs and confirmed mapping IDs are unique; duplicate IDs cannot silently overwrite UI rows.
- Pending/rejected suggestions have no persisted final mapping; accepted/edited suggestions have one.
- A plain accepted recommendation retains its original proposed pair. Deliberate remaps use the explicit edited state and may select a different **existing** column pair.
- Unmapped-column metadata lists contain only known uploaded columns.

Multiple proposals may legitimately reuse the same source column with **different** valid targets. The check deliberately does not forbid that.

If the response is invalid, the model's proposal is not displayed as a usable match setup and no suggested mapping is adopted. Existing manual edits, source uploads, matcher data and human review decisions remain intact.

## Tests and reproducibility

- Pure tests cover legitimate suggestions and remaps, fabricated columns, stale reconciliation ID, duplicated suggestion/confirmed IDs, inconsistent statuses and unsupported final mappings.
- App integration tests cover malformed but schema-valid recommendations at GET/POST response time, and corrupt acceptance acknowledgements that must not alter an otherwise empty matching plan.
- Exact-head repository verification and browser acceptance remain the gate before integration.

## Boundaries

This is **metadata validation**, not AI accuracy calibration or proof that a suggested pairing is semantically correct. The reviewer still confirms the field plan. The model receives bounded profile/schema data only; it never authoritatively matches rows. No production matcher rules, AI model parameters, source mutations, database, Railway or manual production deployment changed.
