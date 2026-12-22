"""Truth-blind candidate graph controls for one-to-one review ambiguity."""

from dataclasses import dataclass
from typing import Literal

from samewise_matcher.assignment_graph_audit import (
    GRAPH_AUDIT_VERSION,
    inspect_assignment_graph,
)


@dataclass(frozen=True)
class Candidate:
    aRowId: str
    bRowId: str
    rank: int
    band: Literal["auto_match", "needs_review"] = "needs_review"
    collision: bool = False


def test_unique_automatic_assignments_have_no_graph_contention() -> None:
    report = inspect_assignment_graph([
        Candidate("A1", "B1", 1, "auto_match"),
        Candidate("A2", "B2", 1, "auto_match"),
    ])
    assert report["graphAuditVersion"] == GRAPH_AUDIT_VERSION
    assert report["autoMatchRows"] == 2
    assert report["autoBOneToOneViolations"] == 0
    assert report["inconsistentTopCollisionFlags"] == 0
    assert report["sharedTopBEntities"] == 0
    assert report["autoBContestedByOtherAAlternatives"] == 0


def test_shared_top_b_requires_explicit_collision_review() -> None:
    report = inspect_assignment_graph([
        Candidate("A1", "B1", 1, collision=True),
        Candidate("A2", "B1", 1, collision=True),
        Candidate("A2", "B2", 2),
    ])
    assert report["autoMatchRows"] == 0
    assert report["reviewEntityRows"] == 2
    assert report["sharedTopBEntities"] == 1
    assert report["sharedTopBReviewContenders"] == 2
    assert report["inconsistentTopCollisionFlags"] == 0
    assert report["multiAlternativeARows"] == 1


def test_a_review_alternative_can_contest_an_automatic_b_claim() -> None:
    report = inspect_assignment_graph([
        Candidate("A1", "B1", 1, "auto_match"),
        Candidate("A2", "B2", 1),
        Candidate("A2", "B1", 2),
    ])
    assert report["sharedTopBEntities"] == 0
    assert report["sharedCandidateBEntities"] == 1
    assert report["sharedCandidatePairs"] == 2
    assert report["autoBContestedByOtherAAlternatives"] == 1
    assert report["autoBOneToOneViolations"] == 0
    # This is candidate contention, not evidence of a duplicate confirmed
    # identity. A human review may still reject the B1 alternative.
    assert report["scope"].startswith("truth-blind")


def test_audit_flags_invalid_duplicate_auto_assignments_without_repairing() -> None:
    report = inspect_assignment_graph([
        Candidate("A1", "B1", 1, "auto_match"),
        Candidate("A2", "B1", 1, "auto_match"),
    ])
    assert report["autoBOneToOneViolations"] == 1
    assert report["inconsistentTopCollisionFlags"] == 2
    assert report["sharedTopBEntities"] == 1


def test_duplicate_pairs_and_multiple_tops_are_reported_not_trusted() -> None:
    report = inspect_assignment_graph([
        Candidate("A1", "B1", 1),
        Candidate("A1", "B1", 1),
    ])
    assert report["displayedCandidateRows"] == 2
    assert report["distinctDisplayedPairs"] == 1
    assert report["duplicateRankOneARows"] == 1


def test_empty_review_graph_has_defined_denominators() -> None:
    report = inspect_assignment_graph([])
    assert report["autoMatchRows"] == 0
    assert report["rankOneRows"] == 0
    assert report["autoBOneToOneViolations"] == 0
    assert report["sharedCandidateBEntities"] == 0
