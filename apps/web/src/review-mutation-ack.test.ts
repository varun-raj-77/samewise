import { describe, expect, it } from "vitest";

import type { RunSummary } from "@samewise/contracts";
import { validateReviewMutationAcknowledgement } from "./review-mutation-ack.js";

const mapping = {
  mappingId: "name", label: "Organization", aColumn: "name",
  bColumn: "business", normalizer: "text", semanticFamily: "name_or_title",
  useForMatching: true, includeInMerge: true,
};

function reviewRun(overrides: Record<string, unknown> = {}): RunSummary {
  return {
    runId: "run-1",
    stage: "review",
    datasets: {
      A: { datasetId: "dataset-A", sha256: "a".repeat(64) },
      B: { datasetId: "dataset-B", sha256: "b".repeat(64) },
    },
    mappingVersion: "confirmed-mappings-v3",
    mappings: [mapping],
    summary: { matched: 0, needsReview: 1, onlyA: 0, onlyB: 0 },
    matcherVersion: "explainable-matcher-v0.3.0",
    matcherProvenance: {
      matcherVersion: "explainable-matcher-v0.3.0",
      candidateEngineVersion: "candidate-engine-v0.4.0",
      matcherConfig: { frozen: true, decisions: { autoMatchThreshold: 0.5 } },
    },
    reviewProgress: { total: 1, reviewed: 0, remaining: 1, deferred: 0 },
    ...overrides,
  } as unknown as RunSummary;
}

describe("SW-065 identity-review mutation response scope", () => {
  it("accepts changes to review progress and resolution readiness", () => {
    const previous = reviewRun();
    const acknowledged = reviewRun({
      stage: "resolution",
      reviewProgress: { total: 1, reviewed: 1, remaining: 0, deferred: 0 },
      trustedExportReadiness: { ready: false, blockers: ["Resolve values"] },
    });
    expect(() => validateReviewMutationAcknowledgement(
      previous, acknowledged,
    )).not.toThrow();
  });

  it("compares matcher provenance independent of JSON property ordering", () => {
    const previous = reviewRun();
    const acknowledged = reviewRun({
      matcherProvenance: {
        matcherConfig: { decisions: { autoMatchThreshold: 0.5 }, frozen: true },
        candidateEngineVersion: "candidate-engine-v0.4.0",
        matcherVersion: "explainable-matcher-v0.3.0",
      },
    });
    expect(() => validateReviewMutationAcknowledgement(
      previous, acknowledged,
    )).not.toThrow();
  });

  it.each([
    { reason: "foreign run", changed: { runId: "run-2" }, error: /current reconciliation evidence/ },
    {
      reason: "foreign source fingerprint",
      changed: { datasets: {
        A: { datasetId: "dataset-A", sha256: "a".repeat(64) },
        B: { datasetId: "dataset-B", sha256: "c".repeat(64) },
      } },
      error: /current reconciliation evidence/,
    },
    {
      reason: "different matching plan",
      changed: { mappings: [{ ...mapping, label: "Other approved plan" }] },
      error: /current reconciliation evidence/,
    },
    {
      reason: "changed matcher configuration",
      changed: { matcherProvenance: {
        matcherVersion: "explainable-matcher-v0.3.0",
        candidateEngineVersion: "candidate-engine-v0.4.0",
        matcherConfig: { frozen: true, decisions: { autoMatchThreshold: 0.8 } },
      } },
      error: /changed the matcher provenance/,
    },
  ])("rejects $reason before changing the review UI", ({ changed, error }) => {
    expect(() => validateReviewMutationAcknowledgement(
      reviewRun(), reviewRun(changed),
    )).toThrow(error);
  });
});
