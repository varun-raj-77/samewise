# SW-068 — Release stale merge-work busy state after same-run changes

## Problem

SW-067 made merge-plan previews and stale Apply responses unavailable as soon as the authoritative state changes. However, a stale request's `finally` handler intentionally avoided clearing the global busy flag if its request scope was no longer current. That protected a **different reconciliation** from an older request, but it could leave the **same reconciliation** disabled indefinitely when its authoritative snapshot was refreshed while the earlier request was pending.

## Scoped fix

Track which merge request owns the busy state, separately from the preview token and React render identity.

- On a new authoritative fingerprint **within the same run ID**, release the pending old request's busy ownership once. Its eventual response remains ignored.
- The normal request-completion path clears busy only while it still owns the current request scope.
- Switching to an entirely different run ID never lets an obsolete request clear the newer run's busy state. A → B → A cannot adopt an earlier result.
- Preserve existing mutation validation: no old merge-plan Apply, manual value choice, or clear-resolution response may overwrite authoritative data after a scope change.
- No automatic reissue of any mutation. If a backend request committed before the response was lost, the backend remains authoritative; the UI must refresh and use existing reconciliation controls.

This avoids a permanently disabled merge screen without weakening the rule that **preview is separate from Apply** and **identity is separate from survivorship**.

## Tests

- Pending preview + same-run authoritative change releases the busy flag once, and delayed completion cannot release it twice.
- Pending Apply + same-run authoritative change releases busy once, and delayed response never invokes the run-update callback.
- Existing distinct-run tests continue to require that a response for an old run cannot clear the new run's busy status.
- Repository tests, matcher benchmarks and browser acceptance remain required at the exact integration head.

## Scope and limitations

Client-side scoped request ownership only. This does not cancel or undo a server-side transaction, prove whether a lost request committed, persist local draft rules, alter immutable source data or change matcher scores, API contracts, databases, Railway or deployment configuration.
