"""Frozen auto-match threshold sensitivity, not production tuning."""

import pytest

from samewise_matcher.adversarial_threshold_sweep import (
    AUDIT_VERSION,
    THRESHOLDS,
    sweep_thresholds,
)


@pytest.mark.parametrize("geography", ["any", "all"])
def test_threshold_sweep_runs_all_12_cases_without_claiming_calibration(
    geography: str,
) -> None:
    report = sweep_thresholds(geography)
    assert report["auditVersion"] == AUDIT_VERSION
    assert report["thresholds"] == list(THRESHOLDS)
    assert len(report["results"]) == len(THRESHOLDS)
    assert "not calibrated product precision" in report["scope"]
    for row in report["results"]:
        assert len(row["caseResults"]) == 12
        assert row["newIncorrectAutomaticLinks"] >= 0
        assert row["newCorrectAutomaticLinks"] >= 0
        assert row["preexistingIncorrectAutomaticLinks"] >= 1
        assert row["combinedReviewRows"] >= 0


def test_original_probe_exposes_four_wrong_autos_at_frozen_default_threshold() -> None:
    report = sweep_thresholds("any")
    default = report["results"][0]
    assert default["autoMatchThreshold"] == 0.50
    assert default["newIncorrectAutomaticLinks"] == 4
    assert default["preexistingIncorrectAutomaticLinks"] == 1
    assert default["combinedIncorrectAutomaticLinks"] == 5


def test_higher_threshold_blocks_new_wrong_autos_but_not_all_baseline_errors() -> None:
    report = sweep_thresholds("any")
    results = report["results"]
    assert results[-1]["newIncorrectAutomaticLinks"] == 0
    assert results[-1]["preexistingIncorrectAutomaticLinks"] >= 1
    assert all(
        left["combinedIncorrectAutomaticLinks"] >=
        right["combinedIncorrectAutomaticLinks"]
        for left, right in zip(results, results[1:], strict=False)
    )


def test_conjunctive_geography_alone_does_not_fix_unrelated_tenants() -> None:
    report = sweep_thresholds("all")
    default = report["results"][0]
    assert default["newIncorrectAutomaticLinks"] == 3
    cases = {
        item["scenario"]: item for item in default["caseResults"]
    }
    assert cases["same_city_different_state"][
        "newIncorrectAutomaticLinks"
    ] == 0
    assert cases["unrelated_tenant_false_auto"][
        "newIncorrectAutomaticLinks"
    ] == 1


def test_threshold_replay_does_not_sample_or_fit_hidden_truth() -> None:
    assert sweep_thresholds("any") == sweep_thresholds("any")
    assert sweep_thresholds("all") == sweep_thresholds("all")
