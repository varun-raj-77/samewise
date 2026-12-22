"""Evaluation-only auto threshold sweep against SW-054 adversarial identity.

This is not a calibration claim: hand-authored counterexamples are deliberately
nonrepresentative. Ranking, scoring and blocking stay frozen.
"""

from __future__ import annotations

import argparse
import json
from typing import Any, Literal

from samewise_matcher.address_adversarial import (
    ADVERSARIAL_VERSION,
    adversarial_scenarios,
    evaluate_adversarial_scenario,
)

AUDIT_VERSION = "sw-075-automatic-threshold-counterexamples-v0.1.0"
THRESHOLDS = (0.50, 0.60, 0.70, 0.80)


def sweep_thresholds(
    geography_policy: Literal["any", "all"] = "any",
) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    for threshold in THRESHOLDS:
        cases = [
            evaluate_adversarial_scenario(
                item, geography_policy=geography_policy,
                auto_match_threshold=threshold,
            )
            for item in adversarial_scenarios()
        ]
        rows.append({
            "autoMatchThreshold": threshold,
            "newIncorrectAutomaticLinks": sum(
                item["newWrongAutoMatches"] for item in cases
            ),
            "newCorrectAutomaticLinks": sum(
                item["newCorrectAutoMatches"] for item in cases
            ),
            "preexistingIncorrectAutomaticLinks": sum(
                item["baselineWrongAutoMatches"] for item in cases
            ),
            "combinedIncorrectAutomaticLinks": sum(
                item["combinedWrongAutoMatches"] for item in cases
            ),
            "combinedCorrectAutomaticLinks": sum(
                item["combinedCorrectAutoMatches"] for item in cases
            ),
            "combinedReviewRows": sum(
                item["combinedReviewRows"] for item in cases
            ),
            "caseResults": [
                {
                    "scenario": item["scenario"],
                    "truePairs": item["truePairs"],
                    "newIncorrectAutomaticLinks": item["newWrongAutoMatches"],
                    "newCorrectAutomaticLinks": item["newCorrectAutoMatches"],
                    "baselineIncorrectAutomaticLinks": item[
                        "baselineWrongAutoMatches"
                    ],
                    "reviewRows": item["combinedReviewRows"],
                }
                for item in cases
            ],
        })
    return {
        "auditVersion": AUDIT_VERSION,
        "sourceAdversarialVersion": ADVERSARIAL_VERSION,
        "geographyPolicy": geography_policy,
        "thresholds": list(THRESHOLDS),
        "results": rows,
        "scope": (
            "12 hand-authored synthetic scenarios; decision threshold "
            "sensitivity only; not calibrated product precision"
        ),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--geography-policy", choices=("any", "all"), default="any"
    )
    args = parser.parse_args()
    print(json.dumps(
        sweep_thresholds(args.geography_policy), sort_keys=True
    ), flush=True)


if __name__ == "__main__":
    main()
