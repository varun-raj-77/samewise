# SW-073 — Real matcher-decision audit for multistate incomplete overlap

## Why candidate recall is not enough

SW-072 introduces a more demanding synthetic reconciliation fixture: 60% of entities overlap and the rest are source-only. It measures true and false candidate links under the unchanged product engine and two experimental address-rescue strategies. However, a newly generated true pair may never be displayed to a reviewer, while an address-sharing **different** business can become an unsafe automatic identity link.

SW-073 pushes both hypothetical candidate passes through the **actual frozen multi-field scorer and result assembly** without enabling them in the product.

## Controlled experiment

1. Generate baseline product candidates, original OR-geography address candidates, and stricter AND-geography candidates **without labels**.
2. Score the baseline using the existing feature cache. Score only incremental address candidates with unchanged matcher weights and an explicit **evaluation-only** provenance marker. Reuse scored features for pairs admitted by both probe strategies.
3. Build three matcher results with the **unchanged** ranking, review cutoff, alternatives, collision handling, and automatic-match rules.
4. Only after all results are built, compare to the complete withheld synthetic truth, including entities with **no cross-source counterpart**.
5. Report pair counts, candidate true-pair retention, displayed true/false alternatives, true links generated but pruned, top-ranked false links, correct/incorrect auto-matches and nullable auto-match precision.

For each rescue strategy, also compare newly correct/incorrect auto decisions, baseline automatic links displaced, visible true pairs added or displaced, and net review-row change.

## Review-first safety hypothesis

The experiment separately computes a **post-hoc review-first** policy: an automatic match may remain automatic only if it qualified **both** without address rescue and with the proposed rescue. All newly automatic pairs are counted as reviewer workload, with their known true/false labels evaluated afterward.

This is **not** the authoritative product review queue: it does not recalculate assigned B ownership, source-only output, trusted exports, or actual human decisions. SW-054 already demonstrated that the original policy can auto-match unrelated tenants. A review-first design avoids introducing such automatic identity claims, but could substantially increase human review demand.

## Verification

    uv run --project services/matcher python -m samewise_matcher.multistate_decision_audit --sizes 1000 --seeds 7201 7301
    uv run --project services/matcher python -m samewise_matcher.multistate_decision_audit --sizes 10000 --seeds 7201

Full CI also reruns the existing matching benchmarks, source-only candidate evaluation and production web build. Tests enforce complete-truth denominators, nonnegative false-candidate outcomes, monotonic candidate unions, correct auto-match denominators, correct review-first classification, deterministic fixture replay and independent corruption-seed fingerprints.

## Trust boundaries

These are synthetic, fixed-configuration **matcher-decision** statistics, not observed customer accuracy or reviewer throughput. The resulting auto-match precision is conditional on the deliberately generated corruption mix, not a general precision guarantee. Address-only candidate admission is still evaluation-only; no production matcher configuration, source data, source IDs, identity decisions, survivorship choices, API, database or deployment is modified.

Do not ship until independent review confirms the holdout methodology, matcher version provenance, one-to-one behavior and user-visible alternative evidence. Power Query remains the adversarial baseline for any proposed extra product complexity.
