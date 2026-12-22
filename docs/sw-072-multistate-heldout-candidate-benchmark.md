# SW-072 — Held-out multistate candidate recall with unmatched records

## What this fixes in the evaluation method

Earlier SW-052 benchmarks used a complete one-to-one overlap between datasets, and changing the random seed primarily shuffled the same corruption schedule. That was valuable for reproducibility but insufficient to establish robustness on ordinary recurring data reconciliation, where many entities may appear in only one source and not all fields are populated.

This independent **synthetic** generator builds a 60% source overlap and 40% unmatched records on **each** side. The user-visible source dictionaries contain only IDs, organization names, streets, cities and states. Ground-truth links are stored as a separate evaluation-only sidecar; they never enter candidate generation.

### Separate corruption families

- Randomized true-entity name changes, some with no shared organization tokens.
- Missing, changed and valid state values in Dataset B.
- Moved addresses for otherwise identical real businesses.
- Multiple cities with the same name across states (Springfield, Portland, Columbus, Madison).
- A-only and B-only records that reuse the **same street and city** but deliberately have *different* state values, as well as a second cohort that shares street, city and state while still being different entities.
- Distinct source IDs and independent A/B row shuffles.

Unlike the original benchmark, the seed changes where corruptions are assigned and which business names/geographies appear, not merely record order.

## Protocol

Run both candidate strategies using only the visible source data:

1. Product baseline candidate engine (unchanged).
2. Evaluation-only original address/location probe (accepts any confirmed geography match).
3. Evaluation-only SW-071 conjunctive street/address probe (requires **all** confirmed geographies).

Only after all three candidate sets have been generated, intersect each set with the withheld complete synthetic truth. Compare candidate counts, true/false candidate counts, candidate recall, baseline+original and baseline+conjunctive unions, false candidates removed, true address candidates lost, and any new false candidates admitted by the stricter key. Measure stage runtime independently without extrapolating to customer-data performance.

A full candidate can still be a false identity. These numbers do **not** measure matcher precision, confirmed-link recall, review rate, calibration, auto-match accuracy, or actual reviewer time. SW-054's independent false-auto counterexamples and review-first gate remain separate requirements.

## Reproduce

    uv run --project services/matcher python -m samewise_matcher.multistate_candidate_benchmark --sizes 1000 10000 --seed 7201
    uv run --project services/matcher python -m samewise_matcher.multistate_candidate_benchmark --sizes 1000 --seed 7301

The CLI emits one JSON object per size/seed with the fixed generator version, fixture SHA-256, corruption counts, all candidate metrics, and timings. CI exercises both seeds and the 10K case. Complete 60% overlap plus explicit source-only truth means any generated pair outside the known set is definitively incorrect **for this fixture only**.

## Product gate

This is research, not an activated blocker. Candidate generation must remain scalable, bounded and deterministic; preserving missing-state candidate recall is a measurable tradeoff against admitting same-city/different-state hard negatives. Before considering product integration, independently review the fixture distribution and repeat downstream matcher and one-to-one decision audits on unseen scenarios. If an exact join solves the real workload, Samewise adds no justified match-quality differentiation.

No changes to product candidate generation, scoring thresholds, identity decisions, survivorship, source records, API, storage, Railway or production deployments.
