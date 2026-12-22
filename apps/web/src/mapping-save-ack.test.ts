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
