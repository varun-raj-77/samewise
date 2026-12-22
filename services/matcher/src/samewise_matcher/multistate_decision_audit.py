"""Score truth-blind candidate unions using the frozen production matcher.

Evaluation-only: original address rescue versus stricter multistate AND
rescue, with withheld complete overlap + source-only truth evaluated last.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import time
from typing import Any

from samewise_matcher.address_adversarial import _mappings
from samewise_matcher.address_location_probe import (
    generate_address_location_candidates,
)
from samewise_matcher.address_rescue_decision_audit import _decision_metrics
from samewise_matcher.assignment_graph_audit import (
    enforce_assignment_graph_invariants,
    inspect_assignment_graph,
)
from samewise_matcher.candidate_engine import CandidateEngineConfig, generate_candidates
from samewise_matcher.conjunctive_geography_probe import (
    generate_conjunctive_address_candidates,
)
from samewise_matcher.explainable_matcher import (
    MatcherConfig,
    ScoredPair,
    build_match_result,
    score_candidate,
    score_generated_candidates,
)
from samewise_matcher.multistate_candidate_fixture import (
    A_HEADERS,
    B_HEADERS,
    FIXTURE_VERSION,
    generate_multistate_fixture,
)
from samewise_matcher.stratified_matcher_audit import (
    inspect_matcher_truth_strata,
)
from samewise_matcher.workflow_models import BlockingEvidenceView, MatcherResult

AUDIT_VERSION = "sw-073-multistate-decision-audit-v0.1.0"


def _auto(result: MatcherResult) -> set[tuple[str, str]]:
    return {
        (item.aRowId, item.bRowId)
        for item in result.candidates
        if item.rank == 1 and item.band == "auto_match"
    }


def _review(result: MatcherResult) -> set[str]:
    return {
        item.aRowId for item in result.candidates
        if item.rank == 1 and item.band == "needs_review"
    }


def _displayed(result: MatcherResult) -> set[tuple[str, str]]:
    return {(item.aRowId, item.bRowId) for item in result.candidates}


def run_multistate_decision_audit(
    size: int, *, seed: int = 7201, max_bucket_pair_count: int = 100,
) -> dict[str, Any]:
    fixture = generate_multistate_fixture(size, seed=seed)
    mappings = _mappings(True)
    config = MatcherConfig()
    baseline = generate_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows,
        mappings, CandidateEngineConfig(),
    )
    any_probe = generate_address_location_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows,
        mappings, max_bucket_pair_count=max_bucket_pair_count,
    )
    all_probe = generate_conjunctive_address_candidates(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows,
        mappings, max_bucket_pair_count=max_bucket_pair_count,
    )
    baseline_pairs = {(c.aRowId, c.bRowId) for c in baseline.candidates}
    a_by_id = {row["id"]: row for row in fixture.a_rows}
    b_by_id = {row["id"]: row for row in fixture.b_rows}
    base_scored = score_generated_candidates(
        baseline.candidates, a_by_id, b_by_id, mappings, config
    )

    # Scoring/decision computation is fully truth-blind. Reusing scored
    # features does not change the production matcher policy.
    score_cache: dict[tuple[str, str], ScoredPair] = {}
    began = time.perf_counter()

    def scored_extras(
        pairs: frozenset[tuple[str, str]],
    ) -> list[ScoredPair]:
        newly_admitted = sorted(pairs - baseline_pairs)
        output: list[ScoredPair] = []
        for a_id, b_id in newly_admitted:
            pair = (a_id, b_id)
            if pair not in score_cache:
                score_cache[pair] = score_candidate(
                    a_id, b_id, a_by_id[a_id], b_by_id[b_id],
                    mappings,
                    [
                        BlockingEvidenceView(
                            blockerId="sw-073-evaluation-only-address-rescue",
                            keyHash=hashlib.sha256(
                                f"{a_id}\0{b_id}".encode()
                            ).hexdigest()[:16],
                        )
                    ],
                    config,
                )
            output.append(score_cache[pair])
        return output

    base_result = build_match_result(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows,
        base_scored, config,
    )
    any_result = build_match_result(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows,
        base_scored + scored_extras(any_probe.candidate_pairs), config,
    )
    all_result = build_match_result(
        A_HEADERS, fixture.a_rows, B_HEADERS, fixture.b_rows,
        base_scored + scored_extras(all_probe.candidate_pairs), config,
    )
    scoring_seconds = round(time.perf_counter() - began, 6)

    # Only now are complete truth pairs introduced for evaluation.
    truth = set(fixture.true_pairs)
    base_auto = _auto(base_result)
    base_displayed = _displayed(base_result)
    base_review = _review(base_result)
    outcomes = {}
    for key, probe, result in (
        ("anyGeography", any_probe, any_result),
        ("allGeographies", all_probe, all_result),
    ):
        candidates = baseline_pairs | probe.candidate_pairs
        auto = _auto(result)
        visible = _displayed(result)
        review = _review(result)
        held = auto - base_auto
        guard_auto = base_auto & auto
        outcomes[key] = {
            **_decision_metrics(result, truth, candidates),
            "candidateOnlyTruePairsNewlyAdded": len(
                (probe.candidate_pairs - baseline_pairs) & truth
            ),
            "newlyDisplayedTruePairs": len((visible - base_displayed) & truth),
            "preexistingVisibleTruthDisplaced": len(
                (base_displayed - visible) & truth
            ),
            "newWrongAutomaticPairs": len((auto - base_auto) - truth),
            "newCorrectAutomaticPairs": len((auto - base_auto) & truth),
            "baselineAutoPairsDisplaced": len(base_auto - auto),
            "projectedReviewFirstRows": len(
                review | {a_id for a_id, _ in held}
            ),
            "reviewFirstNewCorrectPairsHeld": len(held & truth),
            "reviewFirstNewWrongPairsHeld": len(held - truth),
            "reviewFirstBaselineWrongAutoStillPresent": len(
                guard_auto - truth
            ),
            "netReviewRowChange": len(review) - len(base_review),
            "scope": "post-hoc review-first scenario, no product writes",
        }
    return {
        "auditVersion": AUDIT_VERSION,
        "fixtureVersion": FIXTURE_VERSION,
        "fixtureSha256": fixture.fingerprint,
        "seed": seed,
        "rowsPerSide": size,
        "theoreticalPairs": size * size,
        "knownTruePairs": len(truth),
        "matcherVersion": config.matcherVersion,
        "candidateEngineVersion": baseline.engineVersion,
        "baseline": _decision_metrics(base_result, truth, baseline_pairs),
        "assignmentGraph": {
            "baseline": inspect_assignment_graph(base_result.candidates),
            "anyGeography": inspect_assignment_graph(any_result.candidates),
            "allGeographies": inspect_assignment_graph(all_result.candidates),
        },
        "matcherStrata": {
            "baseline": inspect_matcher_truth_strata(
                fixture.truth_strata, baseline_pairs, base_result,
            ),
            "anyGeography": inspect_matcher_truth_strata(
                fixture.truth_strata,
                baseline_pairs | any_probe.candidate_pairs,
                any_result,
            ),
            "allGeographies": inspect_matcher_truth_strata(
                fixture.truth_strata,
                baseline_pairs | all_probe.candidate_pairs,
                all_result,
            ),
        },
        "scenarios": outcomes,
        "scoringSeconds": scoring_seconds,
        "scope": (
            "complete synthetic incomplete-overlap truth, actual frozen "
            "matcher decisions; review-first post-hoc only"
        ),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sizes", type=int, nargs="+", default=[1000])
    parser.add_argument("--seeds", type=int, nargs="+", default=[7201, 7301])
    parser.add_argument("--enforce-graph-gates", action="store_true")
    args = parser.parse_args()
    for size in args.sizes:
        for seed in args.seeds:
            report = run_multistate_decision_audit(size, seed=seed)
            if args.enforce_graph_gates:
                for graph in report["assignmentGraph"].values():
                    enforce_assignment_graph_invariants(graph)
            print(json.dumps(report, sort_keys=True), flush=True)


if __name__ == "__main__":
    main()
