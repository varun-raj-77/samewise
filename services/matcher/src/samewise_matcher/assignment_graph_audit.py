"""Truth-blind one-to-one and alternative-contender audit for matcher results.

These statistics describe candidate graph structure, not authoritative
identity assignments or evidence of human decisions. No result is mutated.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence
from typing import Literal, Protocol

GRAPH_AUDIT_VERSION = "sw-074-assignment-graph-audit-v0.1.0"


class RankedCandidate(Protocol):
    aRowId: str
    bRowId: str
    rank: int
    band: Literal["auto_match", "needs_review"]
    collision: bool


def inspect_assignment_graph(
    candidates: Sequence[RankedCandidate],
) -> dict[str, int | str]:
    """Inspect which B entities compete across top choices and alternatives.

    A top-B collision and a lower-ranked alternative overlap are different
    risks. This audit must not treat either as a human SAME decision.
    """

    top = [item for item in candidates if item.rank == 1]
    auto = [item for item in top if item.band == "auto_match"]
    seen_a = Counter(item.aRowId for item in top)
    top_b = Counter(item.bRowId for item in top)
    auto_b = Counter(item.bRowId for item in auto)
    by_b: dict[str, set[str]] = defaultdict(set)
    by_a: dict[str, set[str]] = defaultdict(set)
    for item in candidates:
        by_b[item.bRowId].add(item.aRowId)
        by_a[item.aRowId].add(item.bRowId)

    shared_top_b = {
        b_id for b_id, count in top_b.items() if count > 1
    }
    multi_a_b = {
        b_id for b_id, contenders in by_b.items() if len(contenders) > 1
    }
    auto_b_contested = {
        item.bRowId for item in auto
        if item.bRowId in multi_a_b
    }
    return {
        "graphAuditVersion": GRAPH_AUDIT_VERSION,
        "displayedCandidateRows": len(candidates),
        "distinctDisplayedPairs": len({
            (item.aRowId, item.bRowId) for item in candidates
        }),
        "rankOneRows": len(top),
        "duplicateRankOneARows": sum(
            count - 1 for count in seen_a.values() if count > 1
        ),
        "autoMatchRows": len(auto),
        "reviewEntityRows": sum(
            item.band == "needs_review" for item in top
        ),
        "autoBOneToOneViolations": sum(
            count - 1 for count in auto_b.values() if count > 1
        ),
        "sharedTopBEntities": len(shared_top_b),
        "sharedTopBReviewContenders": sum(
            item.bRowId in shared_top_b for item in top
        ),
        "inconsistentTopCollisionFlags": sum(
            item.collision != (item.bRowId in shared_top_b) for item in top
        ),
        "multiAlternativeARows": sum(
            len(choices) > 1 for choices in by_a.values()
        ),
        "sharedCandidateBEntities": len(multi_a_b),
        "sharedCandidatePairs": sum(
            item.bRowId in multi_a_b for item in candidates
        ),
        "autoBContestedByOtherAAlternatives": len(auto_b_contested),
        "scope": "truth-blind candidate graph, no global assignment made",
    }


def enforce_assignment_graph_invariants(
    report: dict[str, int | str],
) -> None:
    """Fail CI if the frozen matcher silently violates rank-1 ownership.

    Shared lower-ranked B alternatives are measured but do not themselves
    constitute confirmed duplicate identities.
    """

    required_zero = (
        "duplicateRankOneARows",
        "autoBOneToOneViolations",
        "inconsistentTopCollisionFlags",
    )
    if report.get("graphAuditVersion") != GRAPH_AUDIT_VERSION:
        raise ValueError("Assignment graph audit version mismatch")
    failures = {
        key: report.get(key) for key in required_zero
        if report.get(key) != 0
    }
    if failures:
        raise AssertionError(
            f"Frozen matcher assignment-graph invariants failed: {failures}"
        )
