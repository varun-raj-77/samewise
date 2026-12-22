"""Evaluation-only conjunctive address + all-geography candidate probe.

A single agreeing city must NOT cancel a conflicting confirmed state mapping.
This experiment never changes the product candidate generator or scores.
"""

from __future__ import annotations

from collections import defaultdict

from samewise_matcher.address_location_probe import AddressLocationProbe, _row_ids
from samewise_matcher.blocking_normalization import normalize_address, normalize_text
from samewise_matcher.workflow_models import ManualMapping

CONJUNCTIVE_PROBE_VERSION = "sw-071-conjunctive-geography-probe-v0.1.0"

type BlockingKey = tuple[str, tuple[tuple[str, str], ...]]


def _index(
    headers: list[str],
    rows: list[dict[str, str]],
    side: str,
    address: ManualMapping,
    geographies: list[ManualMapping],
) -> dict[BlockingKey, list[str]]:
    ids = _row_ids(headers, rows, side)
    result: dict[BlockingKey, list[str]] = defaultdict(list)
    for row_id, row in zip(ids, rows, strict=True):
        a_col = address.aColumn if side == "A" else address.bColumn
        street = normalize_address(row.get(a_col, ""))
        geo = tuple(
            (
                mapping.mappingId,
                normalize_text(
                    row.get(mapping.aColumn if side == "A" else mapping.bColumn, "")
                ),
            )
            for mapping in geographies
        )
        if not street or any(not value for _, value in geo):
            continue
        result[(street, geo)].append(row_id)
    return result


def generate_conjunctive_address_candidates(
    a_headers: list[str],
    a_rows: list[dict[str, str]],
    b_headers: list[str],
    b_rows: list[dict[str, str]],
    mappings: list[ManualMapping],
    *,
    max_bucket_size_per_side: int = 20,
    max_bucket_pair_count: int = 100,
) -> AddressLocationProbe:
    """Require exact street and EVERY confirmed identity geography field.

    Whole oversized buckets are suppressed; no arbitrary truncation or truth
    labels enter candidate generation. A missing geography field suppresses
    this supplemental key, not the record from baseline matchers.
    """

    if max_bucket_size_per_side < 1 or max_bucket_pair_count < 1:
        raise ValueError("Conjunctive candidate caps must be positive")
    addresses = [
        mapping for mapping in mappings
        if mapping.role == "identity" and mapping.semanticFamily == "address"
    ]
    geographies = sorted(
        [
            mapping for mapping in mappings
            if mapping.role == "identity"
            and mapping.semanticFamily == "geography"
        ],
        key=lambda item: item.mappingId,
    )
    if len(addresses) != 1 or not geographies:
        raise ValueError(
            "Conjunctive probe requires exactly one confirmed identity "
            "address and at least one identity geography mapping"
        )
    for mapping in addresses + geographies:
        if mapping.aColumn not in a_headers or mapping.bColumn not in b_headers:
            raise ValueError("Conjunctive probe mapping uses an absent column")
    if len({mapping.mappingId for mapping in addresses + geographies}) != (
        len(addresses) + len(geographies)
    ):
        raise ValueError("Conjunctive probe requires unique mapping IDs")

    left_index = _index(a_headers, a_rows, "A", addresses[0], geographies)
    right_index = _index(b_headers, b_rows, "B", addresses[0], geographies)
    common_keys = sorted(left_index.keys() & right_index.keys())
    pairs: set[tuple[str, str]] = set()
    used = suppressed = relationships_suppressed = 0
    for key in common_keys:
        left = left_index[key]
        right = right_index[key]
        relationships = len(left) * len(right)
        if (
            len(left) > max_bucket_size_per_side
            or len(right) > max_bucket_size_per_side
            or relationships > max_bucket_pair_count
        ):
            suppressed += 1
            relationships_suppressed += relationships
            continue
        used += 1
        pairs.update((a_id, b_id) for a_id in left for b_id in right)
    return AddressLocationProbe(
        candidate_pairs=frozenset(pairs),
        common_keys=len(common_keys),
        keys_used=used,
        keys_suppressed=suppressed,
        relationships_suppressed=relationships_suppressed,
    )
