import { describe, expect, it } from "vitest";

import type {
  FieldPolicyInput, MergePlanPreview, RunSummary,
} from "@samewise/contracts";
import { validateMergePreviewAcknowledgement } from "./merge-preview-ack.js";

const policies: FieldPolicyInput[] = [
  { semanticField: "phone", strategy: "prefer_non_null" },
  { semanticField: "email", strategy: "keep_both" },
];

const run = {
  runId: "run-1",
  mappings: [
    {
      mappingId: "phone", label: "Phone", includeInMerge: true,
    },
    {
      mappingId: "email", label: "Email", includeInMerge: true,
    },
    {
      mappingId: "name", label: "Name", includeInMerge: false,
    },
  ],
} as RunSummary;

function preview(): MergePlanPreview {
  return {
    contractVersion: "1.0.0",
    runId: "run-1",
    previewToken: "a".repeat(64),
    policyVersion: "survivorship-policy-v1-test",
    configuredFields: 2,
    totalDifferences: 5,
    willHandle: 2,
    willRemain: 1,
    manualPreserved: 1,
    preservedBoth: 1,
    fields: [
      {
        semanticField: "phone", label: "Phone", differences: 2,
        willHandle: 1, willRemain: 0, manualPreserved: 1,
        alreadyHandled: 0, preservedBoth: 0,
      },
      {
        semanticField: "email", label: "Email", differences: 2,
        willHandle: 1, willRemain: 0, manualPreserved: 0,
        alreadyHandled: 1, preservedBoth: 1,
      },
    ],
  };
}

describe("SW-067 merge preview acknowledgement integrity", () => {
  it("accepts a faithful preview even if configured fields are reordered", () => {
    const reordered = preview();
    reordered.fields.reverse();
    expect(() => validateMergePreviewAcknowledgement(
      run, policies, reordered,
    )).not.toThrow();
  });

  it.each([
    { name: "foreign run", change: (p: MergePlanPreview) => { p.runId = "run-2"; } },
    { name: "extra configured field", change: (p: MergePlanPreview) => {
      p.configuredFields += 1;
    } },
    { name: "missing field", change: (p: MergePlanPreview) => {
      p.fields.pop();
    } },
    { name: "duplicate field", change: (p: MergePlanPreview) => {
      p.fields[1]!.semanticField = "phone";
    } },
    { name: "unconfirmed mapping", change: (p: MergePlanPreview) => {
      p.fields[1]!.semanticField = "name";
    } },
    { name: "mismatched label", change: (p: MergePlanPreview) => {
      p.fields[1]!.label = "Another mapping";
    } },
    { name: "false field breakdown", change: (p: MergePlanPreview) => {
      p.fields[0]!.willHandle += 1;
    } },
    { name: "false totals", change: (p: MergePlanPreview) => {
      p.willHandle += 1;
    } },
    { name: "false manual count", change: (p: MergePlanPreview) => {
      p.manualPreserved += 1;
    } },
    { name: "false keep-both count", change: (p: MergePlanPreview) => {
      p.preservedBoth += 1;
    } },
    { name: "underreported configured unresolved impact", change: (p: MergePlanPreview) => {
      p.fields[0]!.willHandle = 0;
      p.fields[0]!.willRemain = 1;
      p.willHandle = 1;
      p.willRemain = 0;
    } },
    { name: "excess covered differences", change: (p: MergePlanPreview) => {
      p.totalDifferences = 3;
    } },
    { name: "preserved more than handled", change: (p: MergePlanPreview) => {
      p.fields[1]!.preservedBoth = 2;
    } },
  ])("rejects $name before Apply becomes available", ({ change }) => {
    const changed = preview();
    change(changed);
    expect(() => validateMergePreviewAcknowledgement(
      run, policies, changed,
    )).toThrow(/selected fields and reconciliation/);
  });

  it("rejects repeated submitted policy IDs", () => {
    const repeated = [policies[0]!, { ...policies[0]! }];
    expect(() => validateMergePreviewAcknowledgement(
      run, repeated, preview(),
    )).toThrow(/selected fields and reconciliation/);
  });
});
