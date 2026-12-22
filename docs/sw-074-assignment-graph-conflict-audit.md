# SW-074 — Truth-blind assignment graph and B-side alternative contention

## Why Samewise needs this

A simple join or fuzzy pair score does not reveal the **global cost** of uncertain identity: two A records can prefer the same B entity, a lower-ranked B alternative can already be automatically claimed, and visible matches may conflict even when each individual similarity looks plausible.

Samewise's existing matcher has a rank-one top-B collision check. SW-074 evaluates its actual behavior without inventing a new assignment solver or silently deciding identity.

## Two distinct forms of B contention

- **Shared rank-one B:** multiple A records show the same B as their best proposal. These are explicit top-choice collisions, which should be flagged for human review rather than automatically assigned.
- **Shared lower-ranked alternative B:** a B appears in multiple displayed candidate alternatives, even if only one A ranks it first. An automatically matched B may still be visible as another review item's alternate choice. This is an ambiguity **for a human**, not evidence that two confirmed links exist.

The graph audit reports rank-one rows, auto and review entity rows, distinct displayed pair counts, duplicate rank-one A rows, shared rank-one B entities and contenders, B entities shared across *any* displayed alternatives, multiple-alternative A rows, and auto-matched B entities that are contested by another candidate.

It **does not** infer human SAME/DIFFERENT labels, merge business fields, create a global assignment, overwrite model scores, or claim candidate alternatives represent confirmed identities.

## Fail-closed CI rules

At 1K and 10K per side on each versioned synthetic fixture, a CLI gate rejects any result showing:

1. More than one rank-one candidate for an A record.
2. An automatic B assigned to more than one A record.
3. A mismatch between the collision flag and actual shared rank-one B preference.

The gate intentionally does **not** reject all cross-record alternative contention: alternatives exist precisely because Samewise asks humans to resolve uncertainty. A collision does not justify silently selecting the highest score.

Unit tests include unique automatic assignments, shared top-B collisions, auto-B contested only by a lower-ranked review alternative, deliberate duplicate auto-B claims and duplicate top A records. The test catalog distinguishes a graph discrepancy from a correctness claim about underlying entities.

## Grounded evidence

SW-074 adds candidate-graph statistics to the frozen matcher decision audit that SW-073 runs against complete synthetic 60% overlap, including source-only hard negatives. The graph is computed **without ground-truth labels**; the same output separately reports synthetic true/false identity results.

Run:

    uv run --project services/matcher python -m samewise_matcher.multistate_decision_audit --sizes 1000 --seeds 7201 7301 --enforce-graph-gates
    uv run --project services/matcher python -m samewise_matcher.multistate_decision_audit --sizes 10000 --seeds 7201 --enforce-graph-gates

These are structural correctness gates, not final real-data precision/recall or a substitute for global one-to-one review. Product activation still needs independent evaluation and explicit versioning. No production scoring, candidate generation, identity judgments, source records, survivorship, API or infrastructure is modified.
