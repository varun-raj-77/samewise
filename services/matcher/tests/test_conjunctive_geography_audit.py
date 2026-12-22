"""Measurable safety-recall tradeoff on independent synthetic cases."""

from samewise_matcher.conjunctive_geography_audit import (
    AUDIT_VERSION,
    compare_geographies,
)


def catalog() -> dict[str, dict[str, object]]:
    return {
        item["scenario"]: item
        for item in compare_geographies()["cases"]
    }


def test_conjunction_removes_state_conflict_without_blaming_product_baseline() -> None:
    result = catalog()["same_city_different_state"]
    assert result["confirmedCityAndState"] is True
    assert result["knownTrueLinks"] == 0
    assert result["originalCandidatePairs"] == 1
    assert result["conjunctiveCandidatePairs"] == 0
    assert result["falseCandidatesRemoved"] == 1
    assert result["originalNewWrongAutoMatches"] == 1
    assert result["conjunctiveNewWrongAutoMatches"] == 0


def test_two_confirmed_geographies_preserve_true_rebrand() -> None:
    result = catalog()["state_confirmed_true_rebrand"]
    assert result["knownTrueLinks"] == 1
    assert result["originalTrueLinksRetained"] == 1
    assert result["conjunctiveTrueLinksRetained"] == 1
    assert result["trueCandidatesLost"] == 0


def test_missing_confirmed_state_proves_real_recall_cost() -> None:
    result = catalog()["missing_state_true_rebrand"]
    assert result["knownTrueLinks"] == 1
    assert result["originalTrueLinksRetained"] == 1
    assert result["conjunctiveTrueLinksRetained"] == 0
    assert result["trueCandidatesLost"] == 1
    assert result["originalVisibleTruePairs"] >= result[
        "conjunctiveVisibleTruePairs"
    ]


def test_catalog_is_deterministic_truth_separated_and_explicitly_synthetic() -> None:
    first = compare_geographies()
    second = compare_geographies()
    assert first == second
    assert first["auditVersion"] == AUDIT_VERSION
    assert len(first["cases"]) == 14
    assert first["totalFalseCandidatesRemoved"] >= 1
    assert first["totalTrueCandidatesLost"] >= 1
    assert first["scope"].endswith("candidate generation only")
    for case in first["cases"]:
        assert case["conjunctiveTrueLinksRetained"] <= case["knownTrueLinks"]
        assert case["originalTrueLinksRetained"] <= case["knownTrueLinks"]


def test_conjunction_does_not_make_shared_address_autos_safe() -> None:
    report = catalog()["unrelated_tenant_false_auto"]
    assert report["confirmedCityAndState"] is False
    assert report["originalNewWrongAutoMatches"] == 1
    assert report["conjunctiveNewWrongAutoMatches"] == 1
    assert report["falseCandidatesRemoved"] == 0


def test_true_two_geography_rebrand_survives_actual_matcher_review_policy() -> None:
    report = catalog()["state_confirmed_true_rebrand"]
    assert report["knownTrueLinks"] == 1
    assert report["originalVisibleTruePairs"] == 1
    assert report["conjunctiveVisibleTruePairs"] == 1
