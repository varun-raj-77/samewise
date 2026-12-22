import type { RunSummary } from "@samewise/contracts";

import { validateReviewMutationAcknowledgement } from "./review-mutation-ack.js";

/**
 * Identity and survivorship are distinct decisions, but both must remain
 * attached to the same immutable sources and versioned matcher evidence.
 * This check does not interpret or select a field's winning value.
 */
export function validateSurvivorshipMutationAcknowledgement(
  previous: RunSummary,
  acknowledged: RunSummary,
): void {
  try {
    validateReviewMutationAcknowledgement(previous, acknowledged);
  } catch {
    throw new Error(
      "Field-resolution acknowledgement did not match the current reconciliation evidence.",
    );
  }
}
