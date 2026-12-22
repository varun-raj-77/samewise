"""Benchmark controlled pair-space reduction and complete synthetic truth."""

import pytest

from samewise_matcher.multistate_candidate_benchmark import (
    BENCHMARK_VERSION,
    run_multistate_candidate_benchmark,
)


@pytest.mark.parametrize("seed", [7201, 7301])
def test_1k_incomplete_overlap_tracks_true_and_false_candidates(seed: int) -> None:
    report = run_multistate_candidate_benchmark(1000, seed=seed)
    assert report["benchmarkVersion"] == BENCHMARK_VERSION
    assert report["rowsPerSide"] == 1000
    assert report["theoreticalPairs"] == 1_000_000
    assert report["knownTruePairs"] == 600
    assert report["scenarios"]["sourceOnlyDifferentStateSameAddress"] == 80
    assert report["scenarios"]["sourceOnlySameStateSameAddress"] == 80

    for condition in (
        "baseline", "originalAddressOnly", "conjunctiveAddressOnly",
        "baselineWithOriginal", "baselineWithConjunction",
    ):
        metric = report[condition]
        assert metric["candidatePairs"] == (
            metric["truePairs"] + metric["falsePairs"]
        )
        assert 0 <= metric["candidateRecall"] <= 1
        assert 0 <= metric["truePairs"] <= report["knownTruePairs"]
        assert metric["candidatePairs"] < report["theoreticalPairs"]

    assert report["baselineWithOriginal"]["truePairs"] >= (
        report["baseline"]["truePairs"]
    )
    assert report["baselineWithConjunction"]["truePairs"] >= (
        report["baseline"]["truePairs"]
    )
    # Both source-only hard-negative cohorts are present, even with no
    # true link in either; geography agreement cannot prove identity.
    assert report["removedFalseCandidates"] > 0
    assert report["conjunctiveAddressOnly"]["falsePairs"] > 0
    assert report["lostTrueAddressCandidates"] > 0
    assert report["elapsedSeconds"]["product"] >= 0
    assert report["fixtureSha256"]


def test_replay_and_independent_corruptions_are_measured_separately() -> None:
    first = run_multistate_candidate_benchmark(20, seed=7201)
    replay = run_multistate_candidate_benchmark(20, seed=7201)
    alternative = run_multistate_candidate_benchmark(20, seed=7301)
    assert first["fixtureSha256"] == replay["fixtureSha256"]
    assert first["baseline"] == replay["baseline"]
    assert first["baselineWithOriginal"] == replay["baselineWithOriginal"]
    assert first["fixtureSha256"] != alternative["fixtureSha256"]


def test_counterexample_is_not_recast_as_final_matcher_precision() -> None:
    report = run_multistate_candidate_benchmark(20)
    assert report["scope"].endswith("candidate generation only")
    assert "autoMatchPrecision" not in report
    assert "reviewRate" not in report
    assert "matched" not in report


@pytest.mark.parametrize("size", [0, 19, 21])
def test_invalid_fixture_sizes_are_rejected(size: int) -> None:
    with pytest.raises(ValueError, match="multiple of 20"):
        run_multistate_candidate_benchmark(size)
