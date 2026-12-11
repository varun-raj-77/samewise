# SW-062 — Unsaved local work protection

## Risk

Mapping edits and selected CSVs are local browser state until the server confirms their save or upload. Closing or reloading can discard that state. A saved reconciliation remains unchanged; an edited local mapping plan must never be misrepresented as server-authoritative.

## Behavior

- A native browser `beforeunload` warning is registered only while the local mapping plan differs from its last acknowledged server plan **or** a chosen CSV is not yet saved as an immutable dataset.
- Every matching-setup field participates in the dirty comparison: stable mapping ID, label, both column names, normalizer, matching/merge participation and optional semantic family. The ordering of mappings remains significant.
- A missing legacy semantic family is **not** the same choice as an explicit conservative `unknown`: legacy omission may imply inferred behavior. The field-type selector exposes both choices, including a way to revert without a false dirty flag.
- Removing all unuploaded CSV selections clears the guard. A partially uploaded pair still guards its missing-side local selection. Once both source uploads are acknowledged or recovered through authoritative readback, the CSV guard clears.
- Failed uploads retain local selections and therefore retain the warning. No implicit re-upload or auto-save occurs on navigation.
- New reconciliation requires confirmation when any meaningful work, selected unuploaded CSV or unsaved matching edit would be discarded. Cancel retains state.
- After a mapping-save response, only the submitted draft can be normalized from the server acknowledgement. A newer edit typed while save is in flight remains local and dirty.

## Acceptance tests

- `apps/web/src/App.test.tsx`: selected A/B CSVs, partial upload recovery, removing selections, failed and successful upload, per-field edit/revert, legacy absent-vs-unknown semantic family, and edits during an asynchronous mapping acknowledgement.
- `apps/web/e2e/public-demo-smoke.mjs`: real browser verifies navigation protection for an unuploaded CSV, clearance after recovered upload, and native mapping-edit reload dismissal without an unintended write.
- Full `pnpm verify`, matcher benchmark gates, web build, and synthetic browser acceptance run in PR CI.

## Limits

A browser may suppress native unload prompts without prior user activation; mobile force-quit and process crashes may discard state without a warning. This is **loss prevention**, not persistence or recovery. It does not store CSVs or draft plans locally, modify immutable datasets, add background saves, change the API contract, or create a new database.

The source-upload privacy notice continues to apply: avoid sensitive files in the public demo.
