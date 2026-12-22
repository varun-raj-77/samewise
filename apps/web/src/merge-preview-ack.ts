import type {
  FieldPolicyInput, MergePlanPreview, RunSummary,
} from "@samewise/contracts";

/**
 * A preview is advisory and must never silently expand the human-submitted
 * field policy plan or present internally contradictory counts.
 */
export function validateMergePreviewAcknowledgement(
  run: RunSummary,
  submitted: FieldPolicyInput[],
  preview: MergePlanPreview,
): void {
  const fail = () => {
    throw new Error("Merge preview did not describe the selected fields and reconciliation.");
  };
  if (preview.runId !== run.runId || !submitted.length
    || preview.configuredFields !== submitted.length
    || preview.fields.length !== submitted.length) fail();

  const policies = new Map(submitted.map((policy) => [policy.semanticField, policy]));
  if (policies.size !== submitted.length) fail();
  const matchingFields = new Map(
    run.mappings.filter((mapping) => mapping.includeInMerge)
      .map((mapping) => [mapping.mappingId, mapping]),
  );
  const seen = new Set<string>();
  let willHandle = 0;
  let willRemain = 0;
  let manualPreserved = 0;
  let preservedBoth = 0;
  let totalCovered = 0;

  for (const field of preview.fields) {
    const mapping = matchingFields.get(field.semanticField);
    if (!policies.has(field.semanticField) || !mapping
      || mapping.label !== field.label || seen.has(field.semanticField)) fail();
    seen.add(field.semanticField);
    if (field.willHandle + field.willRemain + field.manualPreserved
      + field.alreadyHandled !== field.differences
      || field.preservedBoth > field.willHandle) fail();
    willHandle += field.willHandle;
    willRemain += field.willRemain;
    manualPreserved += field.manualPreserved;
    preservedBoth += field.preservedBoth;
    totalCovered += field.differences;
  }

  if (preview.willHandle !== willHandle
    || preview.manualPreserved !== manualPreserved
    || preview.preservedBoth !== preservedBoth
    || preview.willRemain < willRemain
    || preview.totalDifferences < totalCovered
    || preview.totalDifferences < preview.willHandle + preview.willRemain
      + preview.manualPreserved) fail();
}
