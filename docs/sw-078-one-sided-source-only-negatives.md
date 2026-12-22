# SW-078 — One-sided source-only false-candidate coverage

## Evaluation gap discovered in SW-076

A dataset with 40% A-only and 40% B-only entities does not automatically provide representative **one-sided false-candidate** cases. In the original 10K held-out synthetic run, both the unchanged product baseline and the proposed address-candidate unions generated zero pairs where **exactly one** of the records was source-only.

The original generator tested two other mistakes well: unrelated A-only/B-only tenants shared an address, and two overlapping records were proposed as each other's **wrong** counterpart. But a source-only business being paired with a B record that has a legitimate A counterpart (or the reverse) remained a blind spot.

## New deterministic controls

For each dataset side, SW-078 dedicates 10% of its source-only records to an independently randomized one-sided hard-negative cohort:

- **A-only vs overlapping B:** an A entity with no true counterpart shares the visible street, city and state of an actual B entity that **does** have a true A counterpart.
- **B-only vs overlapping A:** a B entity with no true counterpart shares the visible street, city and state of an actual A entity that **does** have a true B counterpart.

These are deliberate, ordinary address-reuse scenarios. Sharing street and geography still does **not** establish business identity.

The true overlap remains 60%, both source-only populations remain 40%, and the independent original **both-source-only** cohorts remain present. The generator changes only the synthetic visible fields of some negative rows and evaluation-only provenance counters. Ground-truth labels are never present in source data passed to the product matcher.

The fixture version and SHA-256 fingerprint are bumped because the corruption distribution has changed. Comparisons of SW-072 or SW-076 metrics to SW-078 require acknowledging that different fixture version.

## Acceptance and CI

- Unit tests prove the new A-only/B-overlap and B-only/A-overlap cohorts each have actual visible street/city/state collisions, while their source identities remain **unmatched** by the withheld complete truth.
- The stratified candidate evaluator's `oneSourceOnly` category must now be positive for both OR- and AND-geography unions on the 1K seed.
- The CI benchmark has a new `--require-one-sided-negatives` guard at 1K and 10K. It fails if either candidate policy loses this coverage, instead of silently printing a table with zero coverage.
- All existing synthetic matcher, review-first, one-to-one and corruption-slice tests still run to reveal any unintended effects of the new negatives.

This is **fixture hardening**, not production candidate generation, scoring, auto-match policy, calibrated customer precision/recall or a change to human decisions. It adds false-pair evidence for a risk that Power Query-style joins do not resolve: a plausible join key is not proof of the same legal/business entity.

No source dataset, external model call, API contract, survivorship rule, Railway or manual deployment changes.
