"""Versioned 1K/10K synthetic benchmark: baseline vs OR/AND geography.

Candidate generation sees visible columns only. Complete 1:1 truth for the
overlap and explicit unmatched source-only entities enters evaluation afterward.
"""

from __future__ import annotations

import argparse
import json
import time
from typing import Any

from samewise_matcher.address_adversarial import _mappings
from samewise_matcher.address_location_probe import (
    generate_address_location_candidates,
)
from samewise_matcher.candidate_engine import (
    CandidateEngineConfig,
    generate_candidates,
)
from samewise_matcher.conjunctive_geography_probe import (
    generate_conjunctive_address_candidates,
)
from samewise_matcher.multistate_candidate_fixture import (
    A_HEADERS,
    B_HEADERS,
    FIXTURE_VERSION,
    generate_multistate_fixture,
)

BENCHMARK_VERSION = "sw-072-multistate-candidate-benchmark-v0.1.0"


def run_multistate_candidate_benchmark(
    size: int, *, seed: int = 7201
) -> dict[str, Any]:
    fixture = generate_multistate_fixture(size, seed=seed)
    mappings = _mappings(True)
    started = time.perf_counter()
    product = generate_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows,
        mappings, CandidateEngineConfig(),
    )
    product_seconds = time.perf_counter() - started
    started = time.perf_counter()
    old = generate_address_location_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows, mappings
    )
    old_seconds = time.perf_counter() - started
    started = time.perf_counter()
    strict = generate_conjunctive_address_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows, mappings
    )
    strict_seconds = time.perf_counter() - started

    # Truth is a withheld sidecar, consulted only AFTER all three visible-only
    # generators have completed. Every pair outside it is a true negative on
    # this particular fixture (including A-only and B-only source records).
    truth = fixture.true_pairs
    baseline = {(item.aRowId, item.bRowId) for item in product.candidates}
    or_union = baseline | old.candidate_pairs
    and_union = baseline | strict.candidate_pairs

    def summarize(
        pairs: set[tuple[str, str]] | frozenset[tuple[str, str]],
    ) -> dict[str, float | int]:
        true_count = len(pairs & truth)
        return {
            "candidatePairs": len(pairs),
            "truePairs": true_count,
            "falsePairs": len(pairs) - true_count,
            "candidateRecall": round(true_count / len(truth), 9),
        }

    return {
        "benchmarkVersion": BENCHMARK_VERSION,
        "fixtureVersion": FIXTURE_VERSION,
        "seed": seed,
        "rowsPerSide": size,
        "fixtureSha256": fixture.fingerprint,
        "scenarios": fixture.corruption_counts,
        "theoreticalPairs": size * size,
        "knownTruePairs": len(truth),
        "baseline": summarize(baseline),
        "originalAddressOnly": summarize(old.candidate_pairs),
        "conjunctiveAddressOnly": summarize(strict.candidate_pairs),
        "baselineWithOriginal": summarize(or_union),
        "baselineWithConjunction": summarize(and_union),
        "removedFalseCandidates": len(
            (old.candidate_pairs - strict.candidate_pairs) - truth
        ),
        "lostTrueAddressCandidates": len(
            (old.candidate_pairs - strict.candidate_pairs) & truth
        ),
        "newFalseCandidatesUnderConjunction": len(
            (strict.candidate_pairs - old.candidate_pairs) - truth
        ),
        "elapsedSeconds": {
            "product": round(product_seconds, 6),
            "originalProbe": round(old_seconds, 6),
            "conjunctiveProbe": round(strict_seconds, 6),
        },
        "scope": "complete held-out synthetic truth; candidate generation only",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sizes", type=int, nargs="+", default=[1000, 10000])
    parser.add_argument("--seed", type=int, default=7201)
    args = parser.parse_args()
    for size in args.sizes:
        report = run_multistate_candidate_benchmark(size, seed=args.seed)
        print(json.dumps(report, sort_keys=True), flush=True)


if __name__ == "__main__":
    main()
