"""Truth-separated visibility and automatic-error slices for matcher outcomes.

The matcher, candidate generator and ranker are already finished when this
function reads evaluation-only truth. No identity decision is made here.
"""

from __future__ import annotations

from samewise_matcher.stratified_candidate_audit import FAMILIES
from samewise_matcher.workflow_models import MatcherResult

AUDIT_VERSION = "sw-077-stratified-matcher-visibility-v0.1.0"


def inspect_matcher_truth_strata(
    true_pair_strata: dict[tuple[str, str], tuple[str, ...]],
    generated_pairs: set[tuple[str, str]] | frozenset[tuple[str, str]],
    result: MatcherResult,
) -> dict[str, object]:
    """Measure which true candidates reach the visible reviewer result."""

    truth = set(true_pair_strata)
    visible = {(c.aRowId, c.bRowId) for c in result.candidates}
    top_true = {
        (c.aRowId, c.bRowId) for c in result.candidates
        if c.rank == 1
    }
    auto = {
        (c.aRowId, c.bRowId) for c in result.candidates
        if c.rank == 1 and c.band == "auto_match"
    }
    needs_review_a = {
        c.aRowId for c in result.candidates
        if c.rank == 1 and c.band == "needs_review"
    }
    overlap_a = {a for a, _ in truth}
    overlap_b = {b for _, b in truth}

    wrong_autos = auto - truth
    false_auto_groups = {
        "bothSourceOnly": 0,
        "oneSourceOnly": 0,
        "wrongOverlapPair": 0,
    }
    for a_id, b_id in wrong_autos:
        a_only = a_id not in overlap_a
        b_only = b_id not in overlap_b
        if a_only and b_only:
            false_auto_groups["bothSourceOnly"] += 1
        elif a_only or b_only:
            false_auto_groups["oneSourceOnly"] += 1
        else:
            false_auto_groups["wrongOverlapPair"] += 1

    strata = {}
    for family in FAMILIES:
        members = {
            pair for pair, tags in true_pair_strata.items()
            if family in tags
        }
        admitted = members & generated_pairs
        shown = members & visible
        automatic = members & auto
        strata[family] = {
            "knownTruePairs": len(members),
            "generatedTruePairs": len(admitted),
            "visibleTruePairs": len(shown),
            "truePairsMissedByGeneration": len(members - generated_pairs),
            "truePairsGeneratedButPruned": len(admitted - visible),
            "topRankedTruePairs": len(members & top_true),
            "correctAutomaticTruePairs": len(automatic),
            "visibleTruePairsOnReviewRows": len({
                pair for pair in shown if pair[0] in needs_review_a
            }),
            "visibleTruePairsNotAutomatic": len(shown - auto),
        }

    return {
        "auditVersion": AUDIT_VERSION,
        "knownTruePairs": len(truth),
        "generatedTruePairs": len(truth & generated_pairs),
        "visibleTruePairs": len(truth & visible),
        "correctAutomaticPairs": len(truth & auto),
        "wrongAutomaticPairs": len(wrong_autos),
        "wrongAutomaticPairCategories": false_auto_groups,
        "strata": strata,
        "scope": (
            "complete synthetic truth introduced only after frozen matcher "
            "output; overlapping strata, no human review performed"
        ),
    }
