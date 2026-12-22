"""Truth-separated recall by overlapping corruption family and false-pair type.

Models and candidate generators see only visible source records. The hidden
strata and source-only labels are consulted *after* candidate sets are frozen.
"""

from __future__ import annotations

import argparse
import json
from typing import Any

from samewise_matcher.address_adversarial import _mappings
from samewise_matcher.address_location_probe import (
    generate_address_location_candidates,
)
from samewise_matcher.candidate_engine import CandidateEngineConfig, generate_candidates
from samewise_matcher.conjunctive_geography_probe import (
    generate_conjunctive_address_candidates,
)
from samewise_matcher.multistate_candidate_fixture import (
    A_HEADERS,
    B_HEADERS,
    FIXTURE_VERSION,
    generate_multistate_fixture,
)

AUDIT_VERSION = "sw-076-corruption-sliced-recall-v0.1.0"
FAMILIES = (
    "full_rebrand", "name_continuity", "stable_location", "missing_state",
    "changed_state", "moved_address",
)


def inspect_stratified_recall(
    size: int, *, seed: int = 7201,
) -> dict[str, Any]:
    fixture = generate_multistate_fixture(size, seed=seed)
    mappings = _mappings(True)
    baseline = generate_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows,
        mappings, CandidateEngineConfig(),
    )
    original = generate_address_location_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows, mappings
    )
    conjunctive = generate_conjunctive_address_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows, mappings
    )
    base = {(item.aRowId, item.bRowId) for item in baseline.candidates}
    scenarios = {
        "productBaseline": base,
        "baselineWithAnyGeography": base | original.candidate_pairs,
        "baselineWithAllGeographies": base | conjunctive.candidate_pairs,
    }

    # Complete synthetic truth and corruption labels are introduced only here.
    truth = fixture.true_pairs
    by_family = {
        family: {
            pair for pair, tags in fixture.truth_strata.items()
            if family in tags
        }
        for family in FAMILIES
    }
    overlap_a = {a for a, _ in truth}
    overlap_b = {b for _, b in truth}

    def false_groups(pairs: set[tuple[str, str]]) -> dict[str, int]:
        groups = {
            "bothSourceOnly": 0,
            "oneSourceOnly": 0,
            "wrongOverlapPair": 0,
        }
        for a_id, b_id in pairs - truth:
            a_only = a_id not in overlap_a
            b_only = b_id not in overlap_b
            if a_only and b_only:
                groups["bothSourceOnly"] += 1
            elif a_only or b_only:
                groups["oneSourceOnly"] += 1
            else:
                groups["wrongOverlapPair"] += 1
        return groups

    measures: dict[str, Any] = {}
    for name, pairs in scenarios.items():
        retained = len(pairs & truth)
        measures[name] = {
            "candidatePairs": len(pairs),
            "truePairs": retained,
            "falsePairs": len(pairs) - retained,
            "candidateRecall": round(retained / len(truth), 9),
            "falsePairCategories": false_groups(pairs),
        }

    strata: dict[str, Any] = {}
    for family, members in by_family.items():
        strata[family] = {
            "knownTruePairs": len(members),
            "candidateRecallByPolicy": {
                name: (
                    round(len(pairs & members) / len(members), 9)
                    if members else None
                )
                for name, pairs in scenarios.items()
            },
            "retainedTruePairsByPolicy": {
                name: len(pairs & members)
                for name, pairs in scenarios.items()
            },
        }

    return {
        "auditVersion": AUDIT_VERSION,
        "fixtureVersion": FIXTURE_VERSION,
        "fixtureSha256": fixture.fingerprint,
        "rowsPerSide": size,
        "seed": seed,
        "knownTruePairs": len(truth),
        "knownSourceOnlyARows": size - len(overlap_a),
        "knownSourceOnlyBRows": size - len(overlap_b),
        "policyMetrics": measures,
        "strata": strata,
        "scope": (
            "synthetic complete truth; overlapping corruption slices and "
            "false-pair categories, candidate stage only"
        ),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sizes", type=int, nargs="+", default=[1000])
    parser.add_argument("--seeds", type=int, nargs="+", default=[7201, 7301])
    parser.add_argument("--require-one-sided-negatives", action="store_true")
    args = parser.parse_args()
    for size in args.sizes:
        for seed in args.seeds:
            report = inspect_stratified_recall(size, seed=seed)
            if args.require_one_sided_negatives and size >= 100:
                for policy in (
                    "baselineWithAnyGeography",
                    "baselineWithAllGeographies",
                ):
                    false_types = report["policyMetrics"][policy][
                        "falsePairCategories"
                    ]
                    if false_types["oneSourceOnly"] == 0:
                        raise AssertionError(
                            "One-sided source-only negative coverage disappeared"
                        )
            print(json.dumps(report, sort_keys=True), flush=True)


if __name__ == "__main__":
    main()
