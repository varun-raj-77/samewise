# SW-069 — Hide outdated merge-preview status after authoritative changes

## Context

SW-067 made the Apply control disappear when a merge preview no longer described the current authoritative reconciliation snapshot. But the screen's live status text could still say that the old preview would handle a specific number of differences. That conflicts with the actual evidence: the old preview has expired, and a new preview is required.

This is especially important for users navigating dense identity and field-survivorship steps. **A preview is not an applied value decision**, and UI text must never imply it still has the authority to act.

## Change

- Record the run-scope identity when displaying a successful **preview** announcement.
- Hide that preview-only announcement immediately when the current run's authoritative snapshot changes, including same-run review/conflict/merge-rule changes, **or when the user edits the local rule draft and invalidates the preview**.
- Switching back to an earlier snapshot does not resurrect stale preview text.
- Do not suppress confirmed successful **Apply**, manual resolution, or clear-resolution feedback after those operations update authoritative state.
- Preserve existing asynchronous preview generation guards, explicit Apply, conflict matching and immutable source data.

## Tests

- A rendered preview displays its status message.
- A same-run authoritative change removes the now-obsolete message.
- Returning to a prior run snapshot does not resurrect the old preview text.
- A successful explicit merge Apply still displays its success confirmation after onRun updates the authoritative run.

## Scope

Frontend evidence presentation only. No invented matcher explanations, no AI decisions, no changes to source CSVs, scoring, identity judgments, survivorship rules, API contracts, database or deployment configuration.
