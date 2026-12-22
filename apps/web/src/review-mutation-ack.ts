import type { RunSummary } from "@samewise/contracts";

import { validateMatchResultAcknowledgement } from "./match-result-ack.js";

function canonicalJson(value: unknown): string {
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const fields = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${fields.map(([key, item]) =>
      `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Human identity changes may alter review counters, judgments, and readiness;
 * they must not silently change the source pair, mapping plan or matcher.
 */
export function validateReviewMutationAcknowledgement(
  previous: RunSummary,
  returned: RunSummary,
): void {
  try {
    validateMatchResultAcknowledgement(previous, returned);
  } catch {
    throw new Error(
      "Review acknowledgement did not match the current reconciliation evidence.",
    );
  }

  if (previous.matcherVersion !== returned.matcherVersion
    || canonicalJson(previous.matcherProvenance)
      !== canonicalJson(returned.matcherProvenance)) {
    throw new Error("Review acknowledgement changed the matcher provenance.");
  }
}
