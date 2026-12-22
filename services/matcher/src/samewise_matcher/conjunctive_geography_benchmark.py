"""Reproducible one-geography 1K/10K compatibility benchmark.

With only one confirmed geography mapping, requiring all geographies should
produce exactly the same address-only pairs as the earlier OR-style probe.
"""

from __future__ import annotations

import argparse
import json
import time

from samewise_matcher.address_location_benchmark import (
    A_HEADERS,
    B_HEADERS,
    generate_address_rescue_fixture,
    confirmed_mappings,
)
from samewise_matcher.address_location_probe import (
    generate_address_location_candidates,
)
from samewise_matcher.conjunctive_geography_probe import (
    CONJUNCTIVE_PROBE_VERSION,
    generate_conjunctive_address_candidates,
)

BENCHMARK_VERSION = "sw-071-one-geography-compatibility-v0.1.0"


def benchmark_one_geography(size: int, *, seed: int = 5201) -> dict[str, object]:
    fixture = generate_address_rescue_fixture(size, seed=seed)
    mappings = confirmed_mappings()
    assert sum(item.semanticFamily == "geography" for item in mappings) == 1
    started = time.perf_counter()
    original = generate_address_location_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows, mappings
    )
    original_seconds = time.perf_counter() - started
    started = time.perf_counter()
    conjunctive = generate_conjunctive_address_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows, mappings
    )
    conjunctive_seconds = time.perf_counter() - started
    if conjunctive.candidate_pairs != original.candidate_pairs:
        raise AssertionError("One-geography conjunction changed emitted candidates")

    # Synthetic truth labels are introduced only after both independent
    # generation runs complete; no pairing decision receives those labels.
    return {
        "benchmarkVersion": BENCHMARK_VERSION,
        "conjunctiveVersion": CONJUNCTIVE_PROBE_VERSION,
        "rowsPerSide": size,
        "seed": seed,
        "fixtureSha256": fixture.fingerprint,
        "sourceTheoreticalPairs": size * size,
        "originalCandidatePairs": len(original.candidate_pairs),
        "conjunctiveCandidatePairs": len(conjunctive.candidate_pairs),
        "sameCandidateSet": True,
        "truePairsAdmitted": len(
            conjunctive.candidate_pairs & fixture.truth_pairs
        ),
        "originalSeconds": round(original_seconds, 6),
        "conjunctiveSeconds": round(conjunctive_seconds, 6),
        "scope": "one-geography synthetic fixture; candidate generation only",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sizes", nargs="+", type=int, default=[1000, 10000])
    parser.add_argument("--seed", type=int, default=5201)
    args = parser.parse_args()
    for size in args.sizes:
        print(json.dumps(benchmark_one_geography(size, seed=args.seed),
                         sort_keys=True), flush=True)


if __name__ == "__main__":
    main()
