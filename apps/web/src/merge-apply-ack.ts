import {
  MergePlanPreviewSchema,
  type FieldPolicyInput,
  type MergePlanPreview,
  type RunSummary,
} from "@samewise/contracts";

/**
 * A successful HTTP status is not proof that the server applied the exact
 * preview that the reviewer confirmed, or even that it applied any rules.
 */
export function verifyMergePlanApplyAcknowledgement(
  approved: MergePlanPreview,
  submitted: FieldPolicyInput[],
  updated: RunSummary,
  claimedCount: unknown,
  returnedPreview: unknown,
): number {
  const errorMessage = "Merge-plan apply did not confirm the reviewed policy and impact.";

  const parsed = MergePlanPreviewSchema.safeParse(returnedPreview);
  if (!parsed.success) throw new Error(errorMessage);
  const actual = parsed.data;

  if (actual.runId !== approved.runId
    || actual.previewToken !== approved.previewToken
    || actual.policyVersion !== approved.policyVersion
    // Parsing first normalizes property order without erasing differences.
    || JSON.stringify(actual) !== JSON.stringify(approved)) throw new Error(errorMessage);

  if (typeof claimedCount !== "number" || !Number.isSafeInteger(claimedCount)
    || claimedCount !== approved.willHandle) throw new Error(errorMessage);

  const policy = updated.survivorshipPolicy;
  if (updated.runId !== approved.runId || !policy
    || policy.policyVersion !== approved.policyVersion
    || policy.fieldPolicies.length !== submitted.length) throw new Error(errorMessage);

  for (const [index, expected] of submitted.entries()) {
    const persisted = policy.fieldPolicies[index];
    if (!persisted || persisted.semanticField !== expected.semanticField
      || persisted.strategy !== expected.strategy
      || persisted.trustedSource !== expected.trustedSource
      || persisted.timestampMappingId !== expected.timestampMappingId) throw new Error(errorMessage);
  }

  return claimedCount;
}
