"""Full frozen-matcher decisions, not just candidate recall, on hidden truth."""

import pytest

from samewise_matcher.multistate_decision_audit import (
    AUDIT_VERSION,
    run_multistate_decision_audit,
)


@pytest.mark.parametrize("seed", [7201, 7301])
def test_1k_audits_baseline_or_and_without_changing_decisions(seed: int) -> None:
    report = run_multistate_decision_audit(1000, seed=seed)
    assert report["auditVersion"] == AUDIT_VERSION
    assert report["rowsPerSide"] == 1000
    assert report["knownTruePairs"] == 600
    assert report["theoreticalPairs"] == 1_000_000
    assert report["matcherVersion"] == "explainable-matcher-v0.3.0"
    assert report["candidateEngineVersion"] == "candidate-engine-v0.4.0"

    graphs = report["assignmentGraph"]
    for label, outcome in (
        ("baseline", report["baseline"]),
        ("anyGeography", report["scenarios"]["anyGeography"]),
        ("allGeographies", report["scenarios"]["allGeographies"]),
    ):
        graph = graphs[label]
        assert graph["autoMatchRows"] == outcome["autoMatchedPairs"]
        assert graph["reviewEntityRows"] == outcome["reviewEntityRows"]
        assert graph["autoBOneToOneViolations"] == 0
        assert graph["duplicateRankOneARows"] == 0
        assert graph["inconsistentTopCollisionFlags"] == 0
        assert graph["rankOneRows"] == (
            graph["autoMatchRows"] + graph["reviewEntityRows"]
        )
        assert graph["sharedCandidateBEntities"] >= (
            graph["sharedTopBEntities"]
        )

    for key, outcome in (
        ("baseline", report["baseline"]),
        ("anyGeography", report["scenarios"]["anyGeography"]),
        ("allGeographies", report["scenarios"]["allGeographies"]),
    ):
        strata = report["matcherStrata"][key]
        assert strata["knownTruePairs"] == report["knownTruePairs"]
        assert strata["generatedTruePairs"] == outcome["generatedTruePairs"]
        assert strata["visibleTruePairs"] == outcome["displayedTruePairs"]
        assert strata["correctAutomaticPairs"] == outcome[
            "correctAutoMatchedPairs"
        ]
        assert strata["wrongAutomaticPairs"] == outcome[
            "incorrectAutoMatchedPairs"
        ]
        assert sum(strata["wrongAutomaticPairCategories"].values()) == (
            strata["wrongAutomaticPairs"]
        )
        for family in strata["strata"].values():
            assert family["generatedTruePairs"] >= family["visibleTruePairs"]
            assert family["visibleTruePairs"] >= (
                family["correctAutomaticTruePairs"]
            )
            assert family["knownTruePairs"] >= family["generatedTruePairs"]
            assert (
                family["truePairsMissedByGeneration"]
                + family["generatedTruePairs"]
            ) == family["knownTruePairs"]

    baseline = report["baseline"]
    assert baseline["correctAutoMatchedPairs"] + baseline[
        "incorrectAutoMatchedPairs"
    ] == baseline["autoMatchedPairs"]

    for key in ("anyGeography", "allGeographies"):
        outcome = report["scenarios"][key]
        assert outcome["generatedCandidatePairs"] >= (
            baseline["generatedCandidatePairs"]
        )
        assert outcome["generatedTruePairs"] >= (
            baseline["generatedTruePairs"]
        )
        assert outcome["displayedTruePairs"] <= (
            outcome["generatedTruePairs"]
        )
        assert outcome["displayedFalsePairs"] >= 0
        assert outcome["autoMatchedPairs"] == (
            outcome["correctAutoMatchedPairs"]
            + outcome["incorrectAutoMatchedPairs"]
        )
        assert outcome["reviewFirstNewWrongPairsHeld"] == (
            outcome["newWrongAutomaticPairs"]
        )
        assert outcome["reviewFirstNewCorrectPairsHeld"] == (
            outcome["newCorrectAutomaticPairs"]
        )
        assert outcome["projectedReviewFirstRows"] >= (
            outcome["reviewEntityRows"]
        )
        assert outcome["candidateOnlyTruePairsNewlyAdded"] >= 0
        assert outcome["baselineAutoPairsDisplaced"] >= 0
        assert outcome["trueLinksGeneratedButNotDisplayed"] >= 0


def test_frozen_truth_separation_and_replay() -> None:
    first = run_multistate_decision_audit(20, seed=7201)
    second = run_multistate_decision_audit(20, seed=7201)
    another = run_multistate_decision_audit(20, seed=7301)
    assert first["fixtureSha256"] == second["fixtureSha256"]
    assert first["baseline"] == second["baseline"]
    assert first["scenarios"] == second["scenarios"]
    assert first["fixtureSha256"] != another["fixtureSha256"]
    assert first["scope"].endswith("review-first post-hoc only")


@pytest.mark.parametrize("size", [0, 21])
def test_invalid_sizes_fail_before_scoring(size: int) -> None:
    with pytest.raises(ValueError, match="multiple of 20"):
        run_multistate_decision_audit(size)
