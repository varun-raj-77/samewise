"""Truth-blind geographic conjunction and explicit recall-loss regressions."""

import pytest

from samewise_matcher.address_adversarial import (
    A_HEADERS,
    B_HEADERS,
    LabeledRecord,
    _mappings,
    _visible,
    adversarial_scenarios,
)
from samewise_matcher.address_location_probe import (
    generate_address_location_candidates,
)
from samewise_matcher.conjunctive_geography_probe import (
    CONJUNCTIVE_PROBE_VERSION,
    generate_conjunctive_address_candidates,
)

assert CONJUNCTIVE_PROBE_VERSION.startswith("sw-071-")


def rows(
    left: list[LabeledRecord], right: list[LabeledRecord],
) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    return (
        [_visible(item, "A") for item in left],
        [_visible(item, "B") for item in right],
    )


def test_different_confirmed_states_block_city_only_false_candidate() -> None:
    scenario = next(
        item for item in adversarial_scenarios()
        if item.key == "same_city_different_state"
    )
    a, b = rows(list(scenario.a), list(scenario.b))
    mapping = _mappings(True)
    old = generate_address_location_candidates(
        A_HEADERS, a, B_HEADERS, b, mapping
    )
    new = generate_conjunctive_address_candidates(
        A_HEADERS, a, B_HEADERS, b, mapping
    )
    assert old.candidate_pairs == frozenset({("A1", "B1")})
    assert new.candidate_pairs == frozenset()


def test_agreeing_city_and_state_recover_a_full_name_rebrand() -> None:
    a, b = rows(
        [LabeledRecord(
            "A1", "truth", "Moonstone Solutions", "401 Beacon Street",
            "Springfield", "OH",
        )],
        [LabeledRecord(
            "B1", "truth", "Crescent Industries", "401 Beacon St",
            "Springfield", "OH",
        )],
    )
    new = generate_conjunctive_address_candidates(
        A_HEADERS, a, B_HEADERS, b, _mappings(True)
    )
    assert new.candidate_pairs == frozenset({("A1", "B1")})
    assert new.common_keys == new.keys_used == 1


def test_missing_state_sacrifices_a_real_match_in_conjunction() -> None:
    a, b = rows(
        [LabeledRecord(
            "A1", "truth", "Moonstone Solutions", "401 Beacon Street",
            "Springfield", "OH",
        )],
        [LabeledRecord(
            "B1", "truth", "Crescent Industries", "401 Beacon St",
            "Springfield", "",
        )],
    )
    mapping = _mappings(True)
    old = generate_address_location_candidates(
        A_HEADERS, a, B_HEADERS, b, mapping
    )
    new = generate_conjunctive_address_candidates(
        A_HEADERS, a, B_HEADERS, b, mapping
    )
    assert old.candidate_pairs == frozenset({("A1", "B1")})
    assert new.candidate_pairs == frozenset()


def test_single_geography_matches_the_existing_probe() -> None:
    scenario = next(
        item for item in adversarial_scenarios()
        if item.key == "renamed_same_site"
    )
    a, b = rows(list(scenario.a), list(scenario.b))
    mapping = _mappings(False)
    original = generate_address_location_candidates(
        A_HEADERS, a, B_HEADERS, b, mapping
    )
    strict = generate_conjunctive_address_candidates(
        A_HEADERS, a, B_HEADERS, b, mapping
    )
    assert strict.candidate_pairs == original.candidate_pairs
    assert strict.common_keys == original.common_keys


def test_caps_suppress_whole_shared_building_buckets() -> None:
    a, b = rows(
        [
            LabeledRecord("A1", "one", "A name", "401 Beacon St", "Akron"),
            LabeledRecord("A2", "two", "B name", "401 Beacon St", "Akron"),
        ],
        [
            LabeledRecord("B1", "one", "C name", "401 Beacon Street", "Akron"),
            LabeledRecord("B2", "two", "D name", "401 Beacon Street", "Akron"),
        ],
    )
    strict = generate_conjunctive_address_candidates(
        A_HEADERS, a, B_HEADERS, b, _mappings(True),
        max_bucket_pair_count=3,
    )
    default = generate_conjunctive_address_candidates(
        A_HEADERS, a, B_HEADERS, b, _mappings(True),
        max_bucket_pair_count=4,
    )
    assert strict.candidate_pairs == frozenset()
    assert strict.keys_suppressed == 1
    assert strict.relationships_suppressed == 4
    assert len(default.candidate_pairs) == 4


def test_mapping_and_row_order_do_not_change_candidate_truth() -> None:
    a, b = rows(
        [
            LabeledRecord("A1", "one", "A name", "401 Beacon St", "Akron"),
            LabeledRecord("A2", "two", "B name", "66 Oak St", "Toledo"),
        ],
        [
            LabeledRecord("B1", "one", "C name", "401 Beacon Street", "Akron"),
            LabeledRecord("B2", "two", "D name", "66 Oak Street", "Toledo"),
        ],
    )
    first = generate_conjunctive_address_candidates(
        A_HEADERS, a, B_HEADERS, b, _mappings(True)
    )
    reordered = generate_conjunctive_address_candidates(
        A_HEADERS, list(reversed(a)), B_HEADERS, list(reversed(b)),
        list(reversed(_mappings(True))),
    )
    assert first.candidate_pairs == reordered.candidate_pairs


@pytest.mark.parametrize("cap", [0, -1])
def test_invalid_caps_are_rejected(cap: int) -> None:
    with pytest.raises(ValueError, match="caps must be positive"):
        generate_conjunctive_address_candidates(
            A_HEADERS, [], B_HEADERS, [], _mappings(True),
            max_bucket_pair_count=cap,
        )


def test_no_geography_mapping_or_duplicate_source_ids_fail_closed() -> None:
    with pytest.raises(ValueError, match="at least one identity geography"):
        generate_conjunctive_address_candidates(
            A_HEADERS, [], B_HEADERS, [], _mappings(False)[:2],
        )
    a, b = rows(
        [
            LabeledRecord("A1", "one", "First", "401 Beacon St", "Akron"),
            LabeledRecord("A1", "two", "Second", "66 Oak St", "Toledo"),
        ],
        [LabeledRecord("B1", "one", "Third", "401 Beacon Street", "Akron")],
    )
    with pytest.raises(ValueError, match="unique source row IDs"):
        generate_conjunctive_address_candidates(
            A_HEADERS, a, B_HEADERS, b, _mappings(True)
        )
