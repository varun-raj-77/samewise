"""Adversarial multi-state fixture contract and truth-leak controls."""

import pytest

from samewise_matcher.multistate_candidate_fixture import (
    A_HEADERS,
    B_HEADERS,
    FIXTURE_VERSION,
    generate_multistate_fixture,
)


def test_fixture_has_exact_complete_overlap_and_source_only_truth() -> None:
    fixture = generate_multistate_fixture(1000)
    assert FIXTURE_VERSION.startswith("sw-078-")
    assert len(fixture.a_rows) == len(fixture.b_rows) == 1000
    assert len(fixture.true_pairs) == 600
    assert fixture.corruption_counts["overlap"] == 600
    assert fixture.corruption_counts["aOnly"] == 400
    assert fixture.corruption_counts["bOnly"] == 400
    a_ids = {row["id"] for row in fixture.a_rows}
    b_ids = {row["id"] for row in fixture.b_rows}
    assert len(a_ids) == len(b_ids) == 1000
    assert len({left for left, _ in fixture.true_pairs}) == 600
    assert len({right for _, right in fixture.true_pairs}) == 600
    assert all(a in a_ids and b in b_ids for a, b in fixture.true_pairs)
    assert all(set(row) == set(A_HEADERS) for row in fixture.a_rows)
    assert all(set(row) == set(B_HEADERS) for row in fixture.b_rows)
    assert all(
        "entity" not in row and "truth" not in row and "canonical" not in row
        for row in fixture.a_rows + fixture.b_rows
    )


def test_hidden_truth_strata_cover_every_real_link_only() -> None:
    fixture = generate_multistate_fixture(1000)
    assert len(fixture.truth_strata) == 600
    assert frozenset(fixture.truth_strata) == fixture.true_pairs
    assert all(len(tags) == 2 for tags in fixture.truth_strata.values())
    assert all(
        ("full_rebrand" in tags) != ("name_continuity" in tags)
        for tags in fixture.truth_strata.values()
    )
    for family, expected in (
        ("full_rebrand", fixture.corruption_counts["fullRebrands"]),
        ("missing_state", fixture.corruption_counts["missingStateTrue"]),
        ("changed_state", fixture.corruption_counts["changedStateTrue"]),
        ("moved_address", fixture.corruption_counts["movedTrue"]),
    ):
        assert sum(
            family in tags for tags in fixture.truth_strata.values()
        ) == expected
    # An overlapping record can be a full rebrand AND have a missing state.
    # These slices are not disjoint, so their recall rates must not be summed.
    for row in fixture.a_rows + fixture.b_rows:
        assert not any("strata" in key or "corruption" in key for key in row)


def test_one_sided_source_only_hard_negatives_have_real_overlap_targets() -> None:
    fixture = generate_multistate_fixture(1000, seed=7201)
    assert fixture.corruption_counts["aOnlyAgainstOverlappingB"] == 40
    assert fixture.corruption_counts["bOnlyAgainstOverlappingA"] == 40
    overlap_a = {a for a, _ in fixture.true_pairs}
    overlap_b = {b for _, b in fixture.true_pairs}
    a_only = [
        row for row in fixture.a_rows if row["id"] not in overlap_a
    ]
    b_only = [
        row for row in fixture.b_rows if row["id"] not in overlap_b
    ]
    real_a = [
        row for row in fixture.a_rows if row["id"] in overlap_a
    ]
    real_b = [
        row for row in fixture.b_rows if row["id"] in overlap_b
    ]
    assert sum(
        any(
            a["street"].casefold() == b["address"].casefold()
            and a["city"].casefold() == b["locality"].casefold()
            and a["state"].casefold() == b["region"].casefold()
            for b in real_b
        )
        for a in a_only
    ) >= 40
    assert sum(
        any(
            a["street"].casefold() == b["address"].casefold()
            and a["city"].casefold() == b["locality"].casefold()
            and a["state"].casefold() == b["region"].casefold()
            for a in real_a
        )
        for b in b_only
    ) >= 40
    # Copying street/geography is not proof of identity.
    assert len(fixture.true_pairs) == 600


def test_seed_changes_corruption_assignment_not_just_row_order() -> None:
    first = generate_multistate_fixture(1000, seed=7201)
    replay = generate_multistate_fixture(1000, seed=7201)
    independent = generate_multistate_fixture(1000, seed=7301)
    assert first == replay
    assert first.fingerprint == replay.fingerprint
    assert first.fingerprint != independent.fingerprint
    assert first.a_rows != independent.a_rows
    assert first.corruption_counts != independent.corruption_counts


def test_fixture_includes_realistic_adversarial_families() -> None:
    counts = generate_multistate_fixture(1000).corruption_counts
    assert counts["fullRebrands"] > 0
    assert counts["missingStateTrue"] > 0
    assert counts["changedStateTrue"] > 0
    assert counts["movedTrue"] > 0
    assert counts["sourceOnlyDifferentStateSameAddress"] == 80
    assert counts["sourceOnlySameStateSameAddress"] == 80


@pytest.mark.parametrize("size", [0, 19, 21, 999])
def test_invalid_sizes_fail_before_candidate_generation(size: int) -> None:
    with pytest.raises(ValueError, match="multiple of 20"):
        generate_multistate_fixture(size)
