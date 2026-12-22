# SW-075 — Automatic-match threshold sensitivity on identity counterexamples

## Why a threshold alone is not enough

SW-054 demonstrated four **new** incorrect automatic identities when an evaluation-only address-rescue candidate pass was combined with the unchanged matcher. SW-071 showed that requiring all confirmed geographies removes the cross-state candidate but cannot distinguish unrelated tenants at the same full address. Before adding a new blocker, we must understand whether raising the ordinary automatic-match threshold actually resolves those risks, and what legitimate opportunities it defers to human review.

This is a **synthetic counterexample sweep**, not trained or calibrated production matching. It never learns weights from the test set or changes the product's frozen defaults.

## Protocol

For each of the twelve independently hand-authored SW-054 scenarios, run the actual baseline candidate engine and either the OR-geography or AND-geography **evaluation-only** address candidate pass. Use the same multi-field scoring and collision logic, varying only the evaluation copy of `DecisionRules.autoMatchThreshold` across 0.50, 0.60, 0.70 and 0.80.

The report separates:

- Newly incorrect automatic identities introduced by the supplemental candidate pass.
- Newly correct automatic identities introduced by the pass.
- Incorrect automatic identities **already made by the baseline**.
- Total incorrect/correct automatic decisions with the supplemental candidates.
- The number of A rows routed to review instead of automatically resolved.

Threshold increases should not be presented as an accuracy improvement without also measuring the lost automatic coverage and impact on review workload. Especially important: the hand-authored case where two unrelated legal businesses share the same name and address may remain a high-score **baseline** false automatic match, even after every additional address candidate is prevented from auto-matching.

## Reproducible CLI

    uv run --project services/matcher python -m samewise_matcher.adversarial_threshold_sweep --geography-policy any
    uv run --project services/matcher python -m samewise_matcher.adversarial_threshold_sweep --geography-policy all

The CLI emits a JSON report with the threshold, scenario-specific error counts and reviewer load. Regular CI reruns both policies and the regression suite locks in the four default-threshold new incorrect automatic matches (OR), the remaining three when strict geography blocks the cross-state case, and the fact that a baseline error is still possible without any experimental blocker.

## Release decision

Use feedback as evaluation evidence first; do not claim the threshold sweep automatically learns from users. A higher threshold may reduce these **constructed** false automatic matches while increasing review burden; no result here is a representative precision, recall, calibration or review-time estimate.

No production auto-match threshold, matcher version, source data, candidate engine, human decision, survivorship rule, API, database, Railway or deployment is modified. This study supplies evidence for a safer **review-first** candidate rule, not authorization to activate address-only matching.
