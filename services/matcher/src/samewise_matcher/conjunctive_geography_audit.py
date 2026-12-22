"""Truth-separated comparison of OR-versus-AND address/geography blockers."""

from __future__ import annotations

import json
from typing import Any

from samewise_matcher.address_adversarial import (
    A_HEADERS,
    B_HEADERS,
    LabeledRecord,
    Scenario,
    _mappings,
    _visible,
    adversarial_scenarios,
    evaluate_adversarial_scenario,
)
from samewise_matcher.address_location_probe import (
    generate_address_location_candidates,
)
from samewise_matcher.conjunctive_geography_probe import (
    CONJUNCTIVE_PROBE_VERSION,
    generate_conjunctive_address_candidates,
)

AUDIT_VERSION = "sw-071-geography-conjunction-audit-v0.1.0"


def cases() -> tuple[Scenario, ...]:
    return adversarial_scenarios() + (
        Scenario(
            key="state_confirmed_true_rebrand",
            description="Both city and state agree across an extreme rebrand",
            a=(LabeledRecord(
                "A1", "same-business", "Copperline Traders",
                "401 Beacon St", "Springfield", "OH",
            ),),
            b=(LabeledRecord(
                "B1", "same-business", "Solstice Supplies",
                "401 Beacon Street", "Springfield", "OH",
            ),),
            include_region=True,
        ),
        Scenario(
            key="missing_state_true_rebrand",
            description="B lacks a state; the matching city remains visible",
            a=(LabeledRecord(
                "A1", "same-business", "Copperline Traders",
                "401 Beacon St", "Springfield", "OH",
            ),),
            b=(LabeledRecord(
                "B1", "same-business", "Solstice Supplies",
                "401 Beacon Street", "Springfield", "",
            ),),
            include_region=True,
        ),
    )


def compare_geographies() -> dict[str, Any]:
    reports: list[dict[str, Any]] = []
    for scenario in cases():
        a_rows = [_visible(item, "A") for item in scenario.a]
        b_rows = [_visible(item, "B") for item in scenario.b]
        mappings = _mappings(scenario.include_region)

        # Both generators consume visible source fields only. Ground truth is
        # introduced AFTER both output candidate sets have been materialized.
        old = generate_address_location_candidates(
            A_HEADERS, a_rows, B_HEADERS, b_rows, mappings
        )
        strict = generate_conjunctive_address_candidates(
            A_HEADERS, a_rows, B_HEADERS, b_rows, mappings
        )
        truth = {
            (a.row_id, b.row_id)
            for a in scenario.a for b in scenario.b
            if a.entity == b.entity
        }
        old_true = old.candidate_pairs & truth
        new_true = strict.candidate_pairs & truth
        old_false = old.candidate_pairs - truth
        new_false = strict.candidate_pairs - truth
        # Both decision audits use the actual frozen matcher, not a hypothetical
        # scoring shortcut. Labels enter each evaluator only after ranking.
        old_decisions = evaluate_adversarial_scenario(
            scenario, geography_policy="any"
        )
        strict_decisions = evaluate_adversarial_scenario(
            scenario, geography_policy="all"
        )
        reports.append({
            "scenario": scenario.key,
            "confirmedCityAndState": scenario.include_region,
            "knownTrueLinks": len(truth),
            "originalCandidatePairs": len(old.candidate_pairs),
            "conjunctiveCandidatePairs": len(strict.candidate_pairs),
            "originalTrueLinksRetained": len(old_true),
            "conjunctiveTrueLinksRetained": len(new_true),
            "falseCandidatesRemoved": len(old_false - strict.candidate_pairs),
            "trueCandidatesLost": len(old_true - strict.candidate_pairs),
            "newTrueCandidates": len(new_true - old.candidate_pairs),
            "newFalseCandidates": len(new_false - old.candidate_pairs),
            "originalNewWrongAutoMatches": old_decisions[
                "newWrongAutoMatches"
            ],
            "conjunctiveNewWrongAutoMatches": strict_decisions[
                "newWrongAutoMatches"
            ],
            "originalVisibleTruePairs": old_decisions[
                "combinedVisibleTruth"
            ],
            "conjunctiveVisibleTruePairs": strict_decisions[
                "combinedVisibleTruth"
            ],
            "originalReviewEntityRows": old_decisions[
                "combinedReviewRows"
            ],
            "conjunctiveReviewEntityRows": strict_decisions[
                "combinedReviewRows"
            ],
        })
    return {
        "auditVersion": AUDIT_VERSION,
        "conjunctiveVersion": CONJUNCTIVE_PROBE_VERSION,
        "scope": "small hand-authored synthetic cases; candidate generation only",
        "cases": reports,
        "totalFalseCandidatesRemoved": sum(
            item["falseCandidatesRemoved"] for item in reports
        ),
        "totalTrueCandidatesLost": sum(
            item["trueCandidatesLost"] for item in reports
        ),
    }


if __name__ == "__main__":
    print(json.dumps(compare_geographies(), sort_keys=True), flush=True)
