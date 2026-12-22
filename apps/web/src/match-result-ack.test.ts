import { describe, expect, it } from "vitest";

import type { ManualMapping, RunSummary } from "@samewise/contracts";
import { validateMatchResultAcknowledgement } from "./match-result-ack.js";

const fields: ManualMapping[] = [
  {
    mappingId: "name", label: "Organization name", aColumn: "company",
    bColumn: "supplier", normalizer: "text", semanticFamily: "name_or_title",
    useForMatching: true, includeInMerge: true,
  },
  {
    mappingId: "status", label: "Status", aColumn: "status",
    bColumn: "status", normalizer: "text", semanticFamily: "categorical",
    useForMatching: false, includeInMerge: true,
  },
];

function run(overrides: Record<string, unknown> = {}): RunSummary {
  return {
    runId: "run-1",
    stage: "mapping",
    summary: null,
    datasets: {
      A: { datasetId: "dataset-A", sha256: "a".repeat(64) },
      B: { datasetId: "dataset-B", sha256: "b".repeat(64) },
    },
    mappings: fields,
    mappingVersion: "confirmed-mappings-v3",
    matcherVersion: null,
    matcherProvenance: null,
    ...overrides,
  } as unknown as RunSummary;
}

function result(overrides: Record<string, unknown> = {}): RunSummary {
  return run({
    stage: "results",
    summary: { matched: 1, needsReview: 0, onlyA: 0, onlyB: 0 },
    matcherVersion: "explainable-matcher-v0.3.0",
    matcherProvenance: { matcherVersion: "explainable-matcher-v0.3.0" },
    ...overrides,
  });
}

describe("SW-064 match-result acknowledgement integrity", () => {
  it("accepts matching outputs and later review/resolution/export projections", () => {
    for (const stage of ["results", "review", "resolution", "export"]) {
      expect(() => validateMatchResultAcknowledgement(
        run(), result({ stage }),
      )).not.toThrow();
    }
  });

  it("allows property reordering but rejects field-order and role changes", () => {
    const reorderedProperties = {
      includeInMerge: true,
      useForMatching: true,
      semanticFamily: "name_or_title" as const,
      normalizer: "text" as const,
      bColumn: "supplier",
      aColumn: "company",
      label: "Organization name",
      mappingId: "name",
    };
    expect(() => validateMatchResultAcknowledgement(
      run(), result({ mappings: [reorderedProperties, fields[1]] }),
    )).not.toThrow();

    for (const mappings of [
      [fields[1], fields[0]],
      [{ ...fields[0], includeInMerge: false }, fields[1]],
      [{ ...fields[0], semanticFamily: "unknown" }, fields[1]],
      [fields[0]],
    ]) {
      expect(() => validateMatchResultAcknowledgement(
        run(), result({ mappings }),
      )).toThrow(/saved matching setup/);
    }
  });

  it.each([
    { name: "foreign run", overrides: { runId: "run-2" }, error: /reconciliation/ },
    {
      name: "foreign A bytes",
      overrides: { datasets: {
        A: { datasetId: "dataset-A", sha256: "c".repeat(64) },
        B: { datasetId: "dataset-B", sha256: "b".repeat(64) },
      } },
      error: /different source datasets/,
    },
    {
      name: "missing B",
      overrides: { datasets: {
        A: { datasetId: "dataset-A", sha256: "a".repeat(64) },
      } },
      error: /different source datasets/,
    },
    {
      name: "changed mapping label",
      overrides: { mappings: [{ ...fields[0], label: "Different meaning" }, fields[1]] },
      error: /saved matching setup/,
    },
    { name: "old mapping version", overrides: { mappingVersion: "other" }, error: /saved matching setup/ },
    { name: "no results", overrides: { summary: null }, error: /confirmed matcher evidence/ },
    { name: "unexpected stage", overrides: { stage: "mapping" }, error: /confirmed matcher evidence/ },
    { name: "no matcher version", overrides: { matcherVersion: null }, error: /confirmed matcher evidence/ },
    { name: "no provenance", overrides: { matcherProvenance: null }, error: /confirmed matcher evidence/ },
    {
      name: "contradictory provenance",
      overrides: { matcherProvenance: { matcherVersion: "old-matcher" } },
      error: /confirmed matcher evidence/,
    },
  ])("rejects $name before evidence can be shown", ({ overrides, error }) => {
    expect(() => validateMatchResultAcknowledgement(
      run(), result(overrides),
    )).toThrow(error);
  });
});
