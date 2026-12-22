"""Complete synthetic truth denominators for candidate-recall slices."""

import pytest

from samewise_matcher.stratified_candidate_audit import (
    AUDIT_VERSION,
    FAMILIES,
    inspect_stratified_recall,
)


@pytest.mark.parametrize("seed", [7201, 7301])
def test_1k_corruption_slices_use_real_hidden_truth_denominators(seed: int) -> None:
    report = inspect_stratified_recall(1000, seed=seed)
    assert report["auditVersion"] == AUDIT_VERSION
    assert report["knownTruePairs"] == 600
    assert report["knownSourceOnlyARows"] == 400
    assert report["knownSourceOnlyBRows"] == 400
    assert set(report["strata"]) == set(FAMILIES)

    strata = report["strata"]
    assert (
        strata["full_rebrand"]["knownTruePairs"]
        + strata["name_continuity"]["knownTruePairs"]
    ) == 600
    assert sum(
        strata[name]["knownTruePairs"]
        for name in (
            "stable_location", "missing_state",
            "changed_state", "moved_address",
        )
    ) == 600
    for name, detail in strata.items():
        assert detail["knownTruePairs"] > 0, name
        for policy, recall in detail["candidateRecallByPolicy"].items():
            assert policy in report["policyMetrics"]
            assert recall is not None
            assert 0 <= recall <= 1
            assert 0 <= detail["retainedTruePairsByPolicy"][policy] <= (
                detail["knownTruePairs"]
            )


def test_false_pair_categories_are_exhaustive_and_source_only_visible() -> None:
    report = inspect_stratified_recall(1000, seed=7201)
    for metrics in report["policyMetrics"].values():
        groups = metrics["falsePairCategories"]
        assert metrics["falsePairs"] == sum(groups.values())
        assert metrics["candidatePairs"] == (
            metrics["truePairs"] + metrics["falsePairs"]
        )
        assert 0 <= metrics["candidateRecall"] <= 1

    original = report["policyMetrics"]["baselineWithAnyGeography"]
    strict = report["policyMetrics"]["baselineWithAllGeographies"]
    baseline = report["policyMetrics"]["productBaseline"]
    assert original["truePairs"] >= baseline["truePairs"]
    assert strict["truePairs"] >= baseline["truePairs"]
    assert original["falsePairCategories"]["bothSourceOnly"] > 0
    assert strict["falsePairCategories"]["bothSourceOnly"] > 0
    assert original["truePairs"] <= report["knownTruePairs"]
    assert strict["truePairs"] <= report["knownTruePairs"]


def test_new_one_sided_hard_negatives_reach_candidate_evaluation() -> None:
    result = inspect_stratified_recall(1000, seed=7201)
    for policy in ("baselineWithAnyGeography", "baselineWithAllGeographies"):
        groups = result["policyMetrics"][policy]["falsePairCategories"]
        assert groups["oneSourceOnly"] > 0
        assert groups["bothSourceOnly"] > 0
        assert groups["wrongOverlapPair"] > 0
        assert sum(groups.values()) == (
            result["policyMetrics"][policy]["falsePairs"]
        )


def test_replay_is_independent_of_report_generation_order() -> None:
    first = inspect_stratified_recall(20, seed=7201)
    again = inspect_stratified_recall(20, seed=7201)
    another = inspect_stratified_recall(20, seed=7301)
    assert first == again
    assert first["fixtureSha256"] != another["fixtureSha256"]
    assert first["scope"].endswith("candidate stage only")


@pytest.mark.parametrize("size", [0, 19, 21])
def test_invalid_sizes_fail_before_evaluation(size: int) -> None:
    with pytest.raises(ValueError, match="multiple of 20"):
        inspect_stratified_recall(size)
