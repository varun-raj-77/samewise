import { describe, expect, it } from "vitest";

import type {
  FieldPolicyInput, MergePlanPreview, RunSummary,
} from "@samewise/contracts";
import { verifyMergePlanApplyAcknowledgement } from "./merge-apply-ack.js";

const submitted: FieldPolicyInput[] = [
  { semanticField: "phone", strategy: "prefer_non_null" },
  { semanticField: "email", strategy: "prefer_trusted_source", trustedSource: "B" },
];

function approved(): MergePlanPreview {
  return {
    contractVersion: "1.0.0",
    runId: "run-1",
    previewToken: "a".repeat(64),
    policyVersion: "survivorship-policy-v1-test",
    configuredFields: 2,
    totalDifferences: 2,
    willHandle: 2,
    willRemain: 0,
    manualPreserved: 0,
    preservedBoth: 0,
    fields: [
      {
        semanticField: "phone", label: "Phone", differences: 1,
        willHandle: 1, willRemain: 0, manualPreserved: 0,
        alreadyHandled: 0, preservedBoth: 0,
      },
      {
        semanticField: "email", label: "Email", differences: 1,
        willHandle: 1, willRemain: 0, manualPreserved: 0,
        alreadyHandled: 0, preservedBoth: 0,
      },
    ],
  };
}

function updated(): RunSummary {
  return {
    runId: "run-1",
    survivorshipPolicy: {
      contractVersion: "1.0.0",
      schemaVersion: "survivorship-policy-v1",
      policyVersion: "survivorship-policy-v1-test",
      configuredAt: "2026-12-22T00:00:00.000Z",
      fieldPolicies: [
        { ...submitted[0]!, ruleId: "rule-1-phone" },
        { ...submitted[1]!, ruleId: "rule-2-email" },
      ],
    },
  } as RunSummary;
}

describe("SW-068 verified merge-plan application", () => {
  it("accepts only an exact echoed preview and confirmed field rules", () => {
    const plan = approved();
    const echoed = JSON.parse(JSON.stringify(plan)) as MergePlanPreview;
    expect(verifyMergePlanApplyAcknowledgement(
      plan, submitted, updated(), 2, echoed,
    )).toBe(2);
  });

  it("ignores JSON key ordering in an otherwise identical echoed preview", () => {
    const plan = approved();
    const echo = { ...plan, fields: plan.fields.map((field) => ({
      label: field.label,
      semanticField: field.semanticField,
      differences: field.differences,
      willRemain: field.willRemain,
      willHandle: field.willHandle,
      manualPreserved: field.manualPreserved,
      alreadyHandled: field.alreadyHandled,
      preservedBoth: field.preservedBoth,
    })) };
    expect(verifyMergePlanApplyAcknowledgement(
      plan, submitted, updated(), 2, echo,
    )).toBe(2);
  });

  it.each([
    { name: "missing proof", change: () => undefined },
    { name: "foreign preview token", change: () => ({
      ...approved(), previewToken: "b".repeat(64),
    }) },
    { name: "changed returned plan", change: () => ({
      ...approved(), fields: [
        { ...approved().fields[0]!, willHandle: 0, willRemain: 1 },
        approved().fields[1]!,
      ],
    }) },
    { name: "changed policy", change: () => ({
      ...approved(), policyVersion: "survivorship-policy-v1-other",
    }) },
  ])("rejects $name instead of claiming completion", ({ change }) => {
    expect(() => verifyMergePlanApplyAcknowledgement(
      approved(), submitted, updated(), 2, change(),
    )).toThrow(/did not confirm the reviewed policy and impact/);
  });

  it.each([null, undefined, "2", 0, 1, -1, 2.5, Number.NaN])(
    "rejects false applied count %s",
    (claimed) => {
      expect(() => verifyMergePlanApplyAcknowledgement(
        approved(), submitted, updated(), claimed, approved(),
      )).toThrow(/did not confirm/);
    },
  );

  it("rejects a missing or changed persisted field policy", () => {
    const missing = { ...updated(), survivorshipPolicy: null };
    const altered = updated();
    altered.survivorshipPolicy!.fieldPolicies[1]!.trustedSource = "A";
    for (const result of [missing, altered]) {
      expect(() => verifyMergePlanApplyAcknowledgement(
        approved(), submitted, result, 2, approved(),
      )).toThrow(/did not confirm/);
    }
  });
});
