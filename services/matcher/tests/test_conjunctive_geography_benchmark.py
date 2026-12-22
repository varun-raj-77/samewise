"""Frozen one-geography compatibility measurements and truth isolation."""

import pytest

from samewise_matcher.conjunctive_geography_benchmark import (
    BENCHMARK_VERSION,
    benchmark_one_geography,
)


@pytest.mark.parametrize("size", [20, 1000])
def test_one_geography_emits_the_exact_same_pairs(size: int) -> None:
    result = benchmark_one_geography(size)
    assert result["benchmarkVersion"] == BENCHMARK_VERSION
    assert result["rowsPerSide"] == size
    assert result["sourceTheoreticalPairs"] == size * size
    assert result["originalCandidatePairs"] == result["conjunctiveCandidatePairs"]
    assert result["sameCandidateSet"] is True
    assert 0 <= result["truePairsAdmitted"] <= size
    assert result["fixtureSha256"]
    assert result["originalSeconds"] >= 0
    assert result["conjunctiveSeconds"] >= 0


def test_fixture_hash_is_stable_across_repeated_candidate_generation() -> None:
    first = benchmark_one_geography(20, seed=5201)
    second = benchmark_one_geography(20, seed=5201)
    assert first["fixtureSha256"] == second["fixtureSha256"]
    assert first["originalCandidatePairs"] == second["originalCandidatePairs"]
    assert first["truePairsAdmitted"] == second["truePairsAdmitted"]


def test_generator_rejects_invalid_fixture_size_before_matching() -> None:
    with pytest.raises(ValueError, match="multiple of 20"):
        benchmark_one_geography(21)
