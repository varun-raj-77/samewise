# SW-077 — Stratified candidate-to-review visibility and wrong automatic identities

## What this closes

A product can report high candidate recall while hiding the correct candidate behind scoring cutoffs or competing alternatives. It can also automatically confirm a **source-only** business against an unrelated record. Samewise needs to distinguish these failure modes instead of summarizing all missed identities as one recall percentage.

SW-076 created a hidden-truth sidecar with independent name and geographic corruption categories. SW-077 evaluates those labels only **after** three production-matcher result sets have been built on visible source records.

## Three separate stages for every corruption family

For the unchanged baseline, baseline plus original OR-style address rescue, and baseline plus all-geographies-conjunctive rescue, each corruption family reports:

1. `knownTruePairs`: full synthetic ground-truth denominator in the family.
2. `generatedTruePairs`: ground-truth links admitted to candidate generation.
3. `visibleTruePairs`: correct candidates surviving the matcher score, rank and displayed-alternative cutoff.
4. `truePairsMissedByGeneration`: known correct links never admitted to the candidate set.
5. `truePairsGeneratedButPruned`: candidates found during blocking but missing from the displayed alternatives.
6. `topRankedTruePairs`: correct links ranked first, regardless of automatic or review status.
7. `correctAutomaticTruePairs`: correct links actually classified for automatic identity.
8. `visibleTruePairsOnReviewRows`: visible correct alternatives belonging to an A row whose top proposal requires review.
9. `visibleTruePairsNotAutomatic`: displayed correct candidates that were **not** automatically matched.

The family labels for names and geography overlap: a business may be a full rebrand and also have a missing state. Their denominators and success counts must not be summed as if they partition the dataset.

## Incorrect automatic identities by source provenance

Each automatically matched **false** pair is assigned one of three disjoint complete-truth categories:

- `bothSourceOnly`: neither record has any true cross-source counterpart.
- `oneSourceOnly`: exactly one side has a true counterpart.
- `wrongOverlapPair`: both records have known true counterparts, but with different entities.

The categories sum exactly to all incorrect automatic matches in that result. The evaluator never chooses which source value wins; identity and survivorship remain separate.

## Gates and reproducibility

The pure evaluation module is `services/matcher/src/samewise_matcher/stratified_matcher_audit.py`. Unit tests prove that generation failure is distinct from alternative pruning and distinguish a correct alternative in a review row from a top-ranked automatic link.

The existing frozen-matcher multistate audit now includes `matcherStrata` and tests that its complete totals exactly equal independently reported generated, displayed and correct/incorrect automatic counts. CI runs the established 1K two-seed and 10K experiments and one-to-one graph gates.

This is **synthetic evaluation only**, not measured reviewer behavior, calibrated real-data precision or a new matcher policy. No hidden labels enter blocking, scoring, sorting or automatic matching. No source mutation, API contract, database, AI model call, survivorship rule, human decision or production deployment changes.
