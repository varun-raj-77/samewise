import type { ManualMapping, RunSummary } from "@samewise/contracts";

/**
 * A schema-valid response can still describe another source pair or mapping
 * plan. Treat the acknowledgement as authoritative only for exactly the
 * immutable inputs and ordered setup that the reviewer submitted.
 */
export function validateMappingSaveAcknowledgement(
  previous: RunSummary,
  acknowledged: RunSummary,
  submitted: ManualMapping[],
): void {
  if (acknowledged.runId !== previous.runId) {
    throw new Error("Saved mappings did not match this reconciliation.");
  }

  for (const side of ["A", "B"] as const) {
    const expected = previous.datasets[side];
    const actual = acknowledged.datasets[side];
    if (!expected || !actual
      || expected.datasetId !== actual.datasetId
      || expected.sha256 !== actual.sha256) {
      throw new Error("Saved mappings referred to different source datasets.");
    }
  }

  if (acknowledged.stage !== "mapping" || acknowledged.summary !== null) {
    throw new Error("Saved mappings did not clear the previous match results.");
  }

  if (acknowledged.mappings.length !== submitted.length) {
    throw new Error("Saved mappings did not match the submitted setup.");
  }

  const fields = [
    "mappingId", "label", "aColumn", "bColumn", "normalizer",
    "useForMatching", "includeInMerge",
  ] as const;

  for (const [index, expected] of submitted.entries()) {
    const actual = acknowledged.mappings[index];
    if (!actual || fields.some((field) => actual[field] !== expected[field])
      // The backend may infer a semantic family only for an omitted legacy
      // field. A human-confirmed family, including "unknown", must survive.
      || (expected.semanticFamily !== undefined
        && expected.semanticFamily !== actual.semanticFamily)) {
      throw new Error("Saved mappings did not match the submitted setup.");
    }
  }
}
