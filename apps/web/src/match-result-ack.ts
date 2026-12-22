import type { RunSummary } from "@samewise/contracts";

/**
 * Keep result evidence bound to the exact immutable sources and acknowledged
 * matching setup. Parsing against a strict schema alone is insufficient.
 */
export function validateMatchResultAcknowledgement(
  saved: RunSummary,
  returned: RunSummary,
): void {
  if (returned.runId !== saved.runId) {
    throw new Error("Match results did not match this reconciliation.");
  }

  for (const side of ["A", "B"] as const) {
    const expected = saved.datasets[side];
    const actual = returned.datasets[side];
    if (!expected || !actual
      || expected.datasetId !== actual.datasetId
      || expected.sha256 !== actual.sha256) {
      throw new Error("Match results referred to different source datasets.");
    }
  }

  const mappingFields = [
    "mappingId", "label", "aColumn", "bColumn", "normalizer",
    "useForMatching", "includeInMerge", "semanticFamily",
  ] as const;
  if (returned.mappingVersion !== saved.mappingVersion
    || returned.mappings.length !== saved.mappings.length
    || saved.mappings.some((expected, index) => {
      const actual = returned.mappings[index];
      return !actual || mappingFields.some((field) => actual[field] !== expected[field]);
    })) {
    throw new Error("Match results did not use the saved matching setup.");
  }

  if (!["results", "review", "resolution", "export"].includes(returned.stage)
    || returned.summary === null
    || returned.matcherVersion === null
    || returned.matcherProvenance === null
    || returned.matcherProvenance.matcherVersion !== returned.matcherVersion) {
    throw new Error("Match results lacked confirmed matcher evidence.");
  }
}
