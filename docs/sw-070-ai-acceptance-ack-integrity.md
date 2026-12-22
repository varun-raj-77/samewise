# SW-070 — Confirm exactly what a human accepted from AI suggestions

## Why this matters

A suggested semantic column mapping is **not authoritative** until a human chooses to accept it. After that action, the API returns a schema-valid proposal and confirmed mapping list. A correct browser must still verify that this reply acknowledges **the exact pending recommendation and existing confirmed plan** rather than a changed proposal, altered matching role, or an unrelated mapping.

SW-069 already checks whether every referenced column actually exists in the immutable uploaded schemas. SW-070 adds **decision-level provenance** for acceptance.

## Acknowledgement requirements

For each explicit `accept` request, before adopting the returned setup:

- The original suggestion is pending and the response refers to the same proposal ID and reconciliation.
- The requested suggestion is now accepted with a non-null final mapping.
- The final pair, semantic family and matching/merge participation exactly match the requested recommendation. A different pair requires the separate deliberate `remap` decision.
- The confirmed mapping list contains the exact final mapping **once**, and appends it to the previously server-confirmed mappings.
- Previously confirmed mappings retain their IDs, columns, normalization, labels, semantic family, matching use, and merge participation.
- Unrelated new mappings or omissions do not become silently accepted as part of the current click.

When multiple recommendations are accepted sequentially, the UI validates each response against the **latest** acknowledged proposal and confirmed plan, preserving legitimate multi-correspondence workflows and manual edits.

A wrong response fails closed, leaves existing local setup intact, displays a notice and avoids applying the unverified mapping. No automatic retry is issued after an uncertain acceptance: the user can refresh recommendations to discover a genuine server commit.

## Tests

- Pure tests: correct accept, foreign proposal/run, already decided or missing target, altered field pair, semantic family and matching/merge roles, missing or extra confirmed mapping, and changed existing manual mapping.
- App integration: accepted responses with an unrelated proposal, altered roles, changed manual setup, missing target persistence or unrelated extra mapping never become actionable field setup.
- Existing multi-suggestion, refresh-after-lost-ack and manual-edit preservation regression tests continue to gate the workflow.

This is a **client evidence-integrity check**, not model quality scoring, authoritative row matching, server authorization or proof of durable storage. The model remains advisory; the human retains ownership of the mapping decision. No source mutation, matcher/threshold changes, survivorship rule changes, Railway access or manual deployment.
