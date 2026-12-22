"""Separate candidate omission, review pruning and automatic-identity errors."""

from dataclasses import dataclass
from types import SimpleNamespace
from typing import Literal, cast

from samewise_matcher.stratified_matcher_audit import (
    AUDIT_VERSION,
    inspect_matcher_truth_strata,
)
from samewise_matcher.workflow_models import MatcherResult


@dataclass(frozen=True)
class Candidate:
    aRowId: str
    bRowId: str
    rank: int
    band: Literal["auto_match", "needs_review"]


def fixture_result() -> MatcherResult:
    # The unit evaluates only a completed candidate projection; it never
    # invents valid run provenance or bypasses product contract parsing.
    return cast(MatcherResult, SimpleNamespace(candidates=[
        Candidate("A1", "B1", 1, "auto_match"),
        Candidate("A2", "B1", 1, "needs_review"),
        Candidate("A2", "B2", 2, "needs_review"),
        Candidate("A9", "B9", 1, "auto_match"),
    ]))


def truth() -> dict[tuple[str, str], tuple[str, ...]]:
    return {
        ("A1", "B1"): ("full_rebrand", "stable_location"),
        ("A2", "B2"): ("name_continuity", "missing_state"),
        ("A3", "B3"): ("full_rebrand", "moved_address"),
    }


def test_truth_slices_keep_generation_display_and_auto_separate() -> None:
    report = inspect_matcher_truth_strata(
        truth(), {("A1", "B1"), ("A2", "B2"), ("A9", "B9")},
        fixture_result(),
    )
    assert report["auditVersion"] == AUDIT_VERSION
    assert report["knownTruePairs"] == 3
    assert report["generatedTruePairs"] == 2
    assert report["visibleTruePairs"] == 2
    assert report["correctAutomaticPairs"] == 1
    assert report["wrongAutomaticPairs"] == 1

    rebranded = report["strata"]["full_rebrand"]
    assert rebranded["knownTruePairs"] == 2
    assert rebranded["generatedTruePairs"] == 1
    assert rebranded["visibleTruePairs"] == 1
    assert rebranded["correctAutomaticTruePairs"] == 1
    assert rebranded["truePairsMissedByGeneration"] == 1

    missing = report["strata"]["missing_state"]
    assert missing["knownTruePairs"] == 1
    assert missing["visibleTruePairs"] == 1
    assert missing["topRankedTruePairs"] == 0
    assert missing["visibleTruePairsOnReviewRows"] == 1
    assert missing["visibleTruePairsNotAutomatic"] == 1


def test_pruned_truth_is_counted_without_reclassifying_as_generation_miss() -> None:
    report = inspect_matcher_truth_strata(
        truth(),
        {("A1", "B1"), ("A2", "B2"), ("A3", "B3")},
        fixture_result(),
    )
    moved = report["strata"]["moved_address"]
    assert moved["knownTruePairs"] == 1
    assert moved["generatedTruePairs"] == 1
    assert moved["visibleTruePairs"] == 0
    assert moved["truePairsMissedByGeneration"] == 0
    assert moved["truePairsGeneratedButPruned"] == 1


def test_source_only_incorrect_automatic_pairs_have_explicit_category() -> None:
    report = inspect_matcher_truth_strata(
        truth(), {("A1", "B1"), ("A9", "B9")}, fixture_result(),
    )
    assert report["wrongAutomaticPairs"] == 1
    assert report["wrongAutomaticPairCategories"] == {
        "bothSourceOnly": 1,
        "oneSourceOnly": 0,
        "wrongOverlapPair": 0,
    }


def test_no_candidates_do_not_imply_perfect_visibility() -> None:
    empty = cast(MatcherResult, SimpleNamespace(candidates=[]))
    report = inspect_matcher_truth_strata(truth(), set(), empty)
    assert report["knownTruePairs"] == 3
    assert report["generatedTruePairs"] == 0
    assert report["visibleTruePairs"] == 0
    assert report["correctAutomaticPairs"] == 0
    assert report["wrongAutomaticPairs"] == 0
