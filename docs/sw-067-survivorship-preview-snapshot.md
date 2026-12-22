# SW-067 — Invalidate merge previews when the authoritative run changes

## Problem

A merge-plan preview is evidence about a particular snapshot of matcher, identity-review, and survivorship state. The current workspace already invalidated previews after local rule edits and when changing **run IDs**. But it previously retained preview controls if authoritative state changed **within the same run** (for example, after a separate human identity decision, conflict resolution, or rule application).

A completed preview could remain visible and its Apply control could submit an outdated preview token; an in-flight preview or apply response could also be accepted after the same run's authoritative data changed.

## Safety boundary

The workspace now derives a bounded client-side fingerprint from the current run projection's existing authoritative fields: run ID, immutable A/B dataset metadata, confirmed mapping version and definitions, matcher version/provenance, result summary, review progress, conflict summary, survivorship rules and trusted-export readiness.

- Every pending preview/apply operation is scoped to a specific fingerprint. A changed fingerprint immediately rotates the scope and prevents that response from changing the visible plan or authoritative run.
- A completed preview retains the scope in which it was computed and becomes unavailable immediately when the authoritative fingerprint changes—even if the run ID is the same.
- Returning to an earlier snapshot cannot resurrect an obsolete preview: each transition creates a new scope identity.
- Unchanged rerenders and local rule edits use the existing generation and local-edit safeguards; changing React object identity alone does not invalidate valid previews.
- User-facing Apply remains explicit, and no save or apply is triggered by this new guard.

This rejects stale UI actions; the backend must independently validate preview tokens and enforce conflict/identity versioning. It is not a claim of collision-free matching or durable client state.

## Acceptance criteria and tests

- A completed preview's Apply action disappears immediately when same-run authoritative conflict summary changes.
- Switching back to the old snapshot does not resurrect the previous preview.
- A delayed preview response cannot restore stale results after an authoritative same-run change.
- An in-flight apply response cannot overwrite the newer same-run authoritative projection.
- All existing distinct-run, A → B → A, local rule edit and renderer-busy safety tests remain green.

## Scope

No production matcher algorithm, candidate generation, scores, threshold, AI request, source dataset mutation, identity/survivorship policy semantics, API contract, database, Railway or deployment change. These are client-side evidence-lifetime safeguards.
