import { describe, expect, it } from "vitest";

import type { ManualMapping, RunSummary } from "@samewise/contracts";
import { validateMappingSaveAcknowledgement } from "./mapping-save-ack.js";

const identity: ManualMapping = {
  mappingId: "business-name",
  label: "Business name",
  aColumn: "name",
  bColumn: "organization",
  normalizer: "text",
  semanticFamily: "name_or_title",
  useForMatching: true,
  includeInMerge: false,
};

const comparison: ManualMapping = {
  mappingId: "status",
  label: "Status",
  aColumn: "status",
  bColumn: "status",
  normalizer: "text",
  semanticFamily: "categorical",
  useForMatching: false,
  includeInMerge: true,
};

function run(overrides: Record<string, unknown> = {}): RunSummary {
  // This unit tests the acknowledgement boundary; unrelated projection fields
  // are intentionally omitted, and the boundary receives typed app data.
  return {
    runId: "run-1",
    stage: "mapping",
    summary: null,
    datasets: {
      A: { datasetId: "dataset-A", sha256: "a".repeat(64) },
      B: { datasetId: "dataset-B", sha256: "b".repeat(64) },
    },
    mappings: [identity, comparison],
    ...overrides,
  } as unknown as RunSummary;
}

describe("SW-063 authoritative mapping-save acknowledgement", () => {
  it("accepts the exact submitted plan on the same immutable inputs", () => {
    const previous = run();
    const saved = run();
    expect(() => validateMappingSaveAcknowledgement(
      previous, saved, [identity, comparison],
    )).not.toThrow();
  });

  it("accepts backend semantic inference only when legacy input omitted it", () => {
    const legacy = { ...identity };
    delete legacy.semanticFamily;
    const inferred = { ...legacy, semanticFamily: "name_or_title" as const };
    expect(() => validateMappingSaveAcknowledgement(
      run({ mappings: [legacy] }),
      run({ mappings: [inferred] }),
      [legacy],
    )).not.toThrow();
  });

  it.each([
    { label: "mapping ID", changed: { mappingId: "other-id" } },
    { label: "display label", changed: { label: "Unrequested name" } },
    { label: "dataset A column", changed: { aColumn: "status" } },
    { label: "dataset B column", changed: { bColumn: "status" } },
    { label: "normalizer", changed: { normalizer: "email" as const } },
    { label: "matching participation", changed: { useForMatching: false } },
    { label: "merge participation", changed: { includeInMerge: true } },
    { label: "confirmed semantic family", changed: { semanticFamily: "unknown" as const } },
  ])("rejects a changed $label in the saved plan", ({ changed }) => {
    const altered = { ...identity, ...changed };
    expect(() => validateMappingSaveAcknowledgement(
      run(), run({ mappings: [altered, comparison] }), [identity, comparison],
    )).toThrow(/submitted setup/);
  });

  it("rejects reordered, added or missing mappings", () => {
    for (const mappings of [
      [comparison, identity],
      [identity],
      [identity, comparison, { ...comparison, mappingId: "third" }],
    ]) {
      expect(() => validateMappingSaveAcknowledgement(
        run(), run({ mappings }), [identity, comparison],
      )).toThrow(/submitted setup/);
    }
  });

  it("never treats explicit unknown as a request for inferred semantic matching", () => {
    const conservative = { ...identity, semanticFamily: "unknown" as const };
    expect(() => validateMappingSaveAcknowledgement(
      run({ mappings: [conservative] }),
      run({ mappings: [{ ...conservative, semanticFamily: "name_or_title" }] }),
      [conservative],
    )).toThrow(/submitted setup/);
  });

  it.each([
    { label: "run ID", override: { runId: "run-other" }, error: /reconciliation/ },
    {
      label: "source A fingerprint",
      override: { datasets: {
        A: { datasetId: "dataset-A", sha256: "c".repeat(64) },
        B: { datasetId: "dataset-B", sha256: "b".repeat(64) },
      } },
      error: /different source datasets/,
    },
    {
      label: "source B ID",
      override: { datasets: {
        A: { datasetId: "dataset-A", sha256: "a".repeat(64) },
        B: { datasetId: "dataset-other", sha256: "b".repeat(64) },
      } },
      error: /different source datasets/,
    },
    {
      label: "missing source",
      override: { datasets: {
        A: { datasetId: "dataset-A", sha256: "a".repeat(64) },
      } },
      error: /different source datasets/,
    },
    { label: "un-cleared results", override: { stage: "results", summary: null }, error: /did not clear/ },
    {
      label: "stale result summary",
      override: { stage: "mapping", summary: { matched: 1, needsReview: 0, onlyA: 0, onlyB: 0 } },
      error: /did not clear/,
    },
  ])("rejects a mismatched $label before the app can start matching", ({ override, error }) => {
    expect(() => validateMappingSaveAcknowledgement(
      run(), run(override), [identity, comparison],
    )).toThrow(error);
  });
});
