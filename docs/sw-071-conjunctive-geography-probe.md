# SW-071 — Conjunctive geography prototype for address-only candidate rescue

## Safety question

SW-054 found a concrete candidate-generation flaw in the **evaluation-only** address/location experiment: with separate city and state mappings, a matching city was enough to admit a pair even when the confirmed states disagreed. That candidate could then be scored as an automatic identity match under the unchanged matcher. None of the hypothetical address-only blockers are currently enabled in the product.

SW-071 tests a stricter alternative: **one confirmed street-address mapping AND every confirmed identity geography mapping must agree** for a supplemental candidate to be generated.

## Experimental design

- Uses exact normalized address and exact normalized city/state (or other confirmed geography) values.
- Requires all mapped geographic fields to be present. Missing data produces no address-rescue candidate; the ordinary product matcher is untouched.
- Requires exactly one confirmed identity address mapping, unique mapping IDs and real source columns. Multiple address semantics would require separate explicit design before use.
- Suppresses whole buckets if either side or the pair count exceeds the configured cap; no arbitrary truncation or quadratic all-pairs fallback.
- Uses only visible source fields for candidate generation. Canonical true links and source-only negatives are introduced **afterward**, purely for evaluation.

The 14-case catalog combines the 12 independently hand-authored SW-054 scenarios with two targeted positive controls. It explicitly compares false candidate removal against true-match recall loss.

## Risk tradeoff to verify

- **Different-state lookalikes:** identical street and city in different confirmed states should not enter the supplemental candidate set.
- **Matching-state rebrand:** a real business at the same address and matching city/state should remain a candidate even if its name changes completely.
- **Missing-state true match:** requiring all geography fields **loses** an otherwise plausible true candidate when Dataset B lacks the mapped state. This is a real recall cost, not a reason to silently weaken the safety policy.
- **Shared buildings:** even complete geographic agreement may connect different tenants. It is *never sufficient proof of identity* and must not automatically grant auto-match eligibility.

## One-geography scale compatibility

A separate deterministic 1K/10K-per-side benchmark compares the original address probe with the new conjunction under an **unchanged confirmed plan containing just one geography mapping**. In that case, all-versus-any should admit the *exact same pairs*, not just a similar candidate count. The benchmark asserts byte-for-byte-equivalent pair sets in memory and emits the synthetic fixture SHA-256, pair count, admitted known truth, and per-stage measured runtime. These timings are environment observations, not promised performance.

Run: `uv run --project services/matcher python -m samewise_matcher.conjunctive_geography_benchmark --sizes 1000 10000`.

The single-geography fixture cannot establish how much recall would change with additional real-world geographic fields, so the 14-case two-geography adversarial catalog remains a separate gate.

## Verification

- Unit/ground-truth tests: state disagreement, same-state legitimate rebrand, missing geography, one-geography compatibility, record/mapping order, source row uniqueness and whole-bucket caps.
- Truth-separated CLI: `uv run --project services/matcher python -m samewise_matcher.conjunctive_geography_audit`.
- Regular CI runs the audit, SW-022/024/025/026 baselines, SW-052/053/054 probes, Python lint/tests, frontend tests and web build.
- Do not interpret these hand-authored scenario counts as real-world precision, recall, ranking quality, human review time, or statistical confidence.

## Downstream matcher decision check

The same audit now runs both candidate policies through the **existing frozen matcher scoring and decision assembly**. It reports newly incorrect automatic matches, visible true pairs and review-row demand separately from candidate-generation truth and false-candidate counts.

The test gates enforce that the cross-state lookalike no longer becomes a *new* automatic identity match when all confirmed geographies are required. They also enforce an equally important limitation: **single-geography shared-building tenants can still become incorrect automatic matches under either rule**. A stricter candidate key alone cannot replace SW-054's proposed review-first eligibility gate.

These are explicitly hand-authored synthetic counterexamples, not calibrated rates, user-label evidence or an authoritative end-to-end match-quality benchmark.

## Product decision

This is **candidate-generation research only**. SW-054's separate review-first experiment and existing same-name baseline false automatic match remain unresolved. The next production discussion requires held-out mixed-corruption data, one-to-one collision evidence, matcher-version provenance and a safe rule for showing candidate alternatives. No change to production scoring, matching thresholds, identity decisions, survivorship, uploads, API, Railway, or deployment.
