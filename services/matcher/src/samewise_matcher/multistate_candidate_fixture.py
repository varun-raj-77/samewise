"""Independent multi-state, incomplete-overlap candidate benchmark fixture.

Candidate generators receive only visible records. Canonical paired labels,
source-only labels and corruption categories remain fixture-side evaluation data.
"""

from __future__ import annotations

import hashlib
import json
import random
from dataclasses import dataclass

FIXTURE_VERSION = "sw-078-mixed-source-only-heldout-v0.3.0"

A_HEADERS = ["id", "organization", "street", "city", "state"]
B_HEADERS = ["id", "company", "address", "locality", "region"]
GEO = (
    ("Springfield", "OH"), ("Springfield", "IL"),
    ("Portland", "OR"), ("Portland", "ME"),
    ("Columbus", "OH"), ("Columbus", "GA"),
    ("Madison", "WI"), ("Madison", "AL"),
    ("Austin", "TX"), ("Denver", "CO"),
    ("Cleveland", "OH"), ("Phoenix", "AZ"),
)
STREETS = (
    "Beacon", "Maple", "Oak", "Pine", "Cedar",
    "Summit", "Harbor", "Birch", "Forest", "Willow",
)
FIRST = ("Copper", "Harbor", "Cedar", "Forest", "Orion", "Silver")
LAST = ("Supply", "Systems", "Logistics", "Services", "Finance", "Clinic")
REBRAND = ("Zephyr", "Crescent", "Solstice", "Moonwave", "Nova", "Sterling")


@dataclass(frozen=True)
class MultistateFixture:
    a_rows: list[dict[str, str]]
    b_rows: list[dict[str, str]]
    true_pairs: frozenset[tuple[str, str]]
    truth_strata: dict[tuple[str, str], tuple[str, ...]]
    corruption_counts: dict[str, int]
    fingerprint: str


def _street(location: int, *, abbreviated: bool) -> str:
    suffix = "St" if abbreviated else "Street"
    return f"{500 + location} {STREETS[location % len(STREETS)]} {suffix}"


def _different_state(state: str) -> str:
    return {
        "OH": "IL", "IL": "OH",
        "OR": "ME", "ME": "OR",
        "WI": "AL", "AL": "WI",
        "GA": "OH",
    }.get(state, "NY")


def generate_multistate_fixture(
    rows_per_side: int, *, seed: int = 7201
) -> MultistateFixture:
    if rows_per_side < 20 or rows_per_side % 20:
        raise ValueError("Rows per side must be a multiple of 20, at least 20")

    rng = random.Random(seed)
    overlap = rows_per_side * 3 // 5
    source_only = rows_per_side - overlap
    one_sided_count = source_only // 10
    ids = list(range(rows_per_side))
    rng.shuffle(ids)
    a_rows: list[dict[str, str]] = []
    b_rows: list[dict[str, str]] = []
    truth: set[tuple[str, str]] = set()
    truth_strata: dict[tuple[str, str], tuple[str, ...]] = {}
    controls = {
        "overlap": overlap, "aOnly": source_only, "bOnly": source_only,
        "fullRebrands": 0, "missingStateTrue": 0,
        "changedStateTrue": 0, "movedTrue": 0,
        "sourceOnlyDifferentStateSameAddress": source_only // 5,
        "sourceOnlySameStateSameAddress": source_only // 5,
        "aOnlyAgainstOverlappingB": one_sided_count,
        "bOnlyAgainstOverlappingA": one_sided_count,
    }

    # Overlapping entities: corruption assignment is randomized by seed,
    # not merely shuffled record IDs, unlike the old SW-052 generator.
    for i in range(overlap):
        city, state = GEO[rng.randrange(len(GEO))]
        site = i // 3 if i % 7 < 3 else rows_per_side + i
        name = f"{rng.choice(FIRST)} {rng.choice(LAST)} {i % 43} LLC"
        a_id = f"A-{i + 1}"
        b_id = f"B-{ids[i] + 1}"
        a_rows.append({
            "id": a_id, "organization": name,
            "street": _street(site, abbreviated=i % 2 == 0),
            "city": city, "state": state,
        })
        b_state = state
        b_site = site
        location_change = "stable_location"
        roll = rng.random()
        if roll < 0.10:
            location_change = "missing_state"
            b_state = ""
            controls["missingStateTrue"] += 1
        elif roll < 0.20:
            location_change = "changed_state"
            b_state = _different_state(state)
            controls["changedStateTrue"] += 1
        elif roll < 0.28:
            location_change = "moved_address"
            b_site = site + rows_per_side * 4
            controls["movedTrue"] += 1

        renamed = rng.random() < 0.25
        if renamed:
            controls["fullRebrands"] += 1
        b_rows.append({
            "id": b_id,
            "company": (
                f"{rng.choice(REBRAND)} {rng.choice(LAST)} Partners"
                if renamed else name.replace("LLC", "Ltd")
            ),
            "address": _street(b_site, abbreviated=i % 2 == 1),
            "locality": city.upper() if i % 3 else city.lower(),
            "region": b_state,
        })
        truth.add((a_id, b_id))
        truth_strata[(a_id, b_id)] = (
            "full_rebrand" if renamed else "name_continuity",
            location_change,
        )

    # Snapshot true-overlap rows before adding any source-only records.
    overlap_a_rows = list(a_rows)
    overlap_b_rows = [row for row in b_rows if row["region"]]
    a_to_overlap_start = 2 * (source_only // 5)
    b_to_overlap_start = a_to_overlap_start + one_sided_count

    # A-only source entities have NO matching B identity. In addition to
    # A-only/B-only collisions, one group deliberately copies *visible*
    # B-overlap geography to make a one-sided false candidate.
    a_only_rows: list[dict[str, str]] = []
    for offset in range(source_only):
        i = overlap + offset
        site = rows_per_side * 7 + offset
        city, state = (
            ("Springfield", "OH")
            if offset < 2 * (source_only // 5)
            else GEO[rng.randrange(len(GEO))]
        )
        row = {
            "id": f"A-{i + 1}",
            "organization": f"{rng.choice(FIRST)} {rng.choice(LAST)} Aonly",
            "street": _street(site, abbreviated=offset % 2 == 0),
            "city": city, "state": state,
        }
        if a_to_overlap_start <= offset < b_to_overlap_start:
            counterpart = overlap_b_rows[
                (offset - a_to_overlap_start) % len(overlap_b_rows)
            ]
            row["street"] = counterpart["address"]
            row["city"] = counterpart["locality"]
            row["state"] = counterpart["region"]
        a_rows.append(row)
        a_only_rows.append(row)

    for offset in range(source_only):
        i = overlap + offset
        if offset < 2 * (source_only // 5):
            counterpart = a_only_rows[offset]
            city = counterpart["city"]
            state = (
                "IL" if offset < source_only // 5
                else counterpart["state"]
            )
            street = counterpart["street"].replace(" Street", " St")
        elif b_to_overlap_start <= offset < (
            b_to_overlap_start + one_sided_count
        ):
            counterpart = overlap_a_rows[
                (offset - b_to_overlap_start) % len(overlap_a_rows)
            ]
            city, state = counterpart["city"], counterpart["state"]
            street = counterpart["street"]
        else:
            city, state = GEO[rng.randrange(len(GEO))]
            street = _street(rows_per_side * 9 + offset, abbreviated=True)
        b_rows.append({
            "id": f"B-{ids[i] + 1}",
            "company": f"{rng.choice(REBRAND)} {rng.choice(LAST)} Bonly",
            "address": street, "locality": city.upper(), "region": state,
        })

    rng.shuffle(a_rows)
    rng.shuffle(b_rows)
    fingerprint = hashlib.sha256(json.dumps(
        {"a": a_rows, "b": b_rows, "truth": sorted(truth),
         "strata": sorted((a, b, list(tags))
                          for (a, b), tags in truth_strata.items())},
        sort_keys=True, separators=(",", ":"),
    ).encode()).hexdigest()
    return MultistateFixture(
        a_rows, b_rows, frozenset(truth), truth_strata, controls, fingerprint,
    )
