import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunSummary } from "@samewise/contracts";
import { SurvivorshipWorkspace } from "./SurvivorshipWorkspace.js";

function source(side: "A" | "B"): NonNullable<RunSummary["datasets"]["A"]> {
  return {
    contractVersion: "1.0.0",
    datasetId: `dataset-${side}`,
    side,
    originalFilename: `${side.toLowerCase()}.csv`,
    sha256: (side === "A" ? "a" : "b").repeat(64),
    rowCount: 1,
    columns: [{
      name: "name", inferredType: "string", nullCount: 0, nullRate: 0,
      distinctCount: 1, distinctRate: 1, samples: ["Example"],
    }],
  };
}

function run(overrides: Partial<RunSummary> = {}): RunSummary {
  return { contractVersion: "1.0.0", projectionVersion: "1.0.0", runId: "run-1", stage: "resolution", datasets: { A: source("A"), B: source("B") }, mappings: [
    { mappingId: "name", label: "Name", aColumn: "name", bColumn: "name", useForMatching: true, includeInMerge: false, normalizer: "text" },
    { mappingId: "phone", label: "Phone", aColumn: "phone", bColumn: "phone", useForMatching: false, includeInMerge: true, normalizer: "phone" },
    { mappingId: "email", label: "Email", aColumn: "email", bColumn: "email", useForMatching: false, includeInMerge: true, normalizer: "email" },
  ], mappingVersion: "confirmed-mappings-v3", semanticMappingProvenance: null, matcherVersion: "explainable-matcher-v0.3.0", matcherProvenance: { matcherVersion: "explainable-matcher-v0.3.0", candidateEngineVersion: "candidate-engine-v0.4.0", blockingNormalizationVersion: "blocking-normalization-v0.1.0", featurePipelineVersion: "feature-pipeline-v0.2.0", matcherConfigVersion: "matcher-config-v0.3.0", matcherConfig: {} }, summary: { matched: 1, needsReview: 0, onlyA: 0, onlyB: 0 }, survivorshipPolicy: null, trustedExportReadiness: { ready: false, unresolvedIdentityCount: 0, unresolvedConflictCount: 2, eligibleConfirmedCount: 1, onlyACount: 0, onlyBCount: 0, blockers: ["conflicts"] }, reviewProgress: { total: 0, reviewed: 0, remaining: 0, deferred: 0 }, reviewUndo: null, conflictSummary: { total: 2, resolved: 0, unresolved: 2, rulesApplied: false, fields: [
    { mappingId: "phone", label: "Phone", total: 1, resolved: 0, unresolved: 1, currentPolicy: null, suggestedRule: "prefer_non_null" },
    { mappingId: "email", label: "Email", total: 1, resolved: 0, unresolved: 1, currentPolicy: null, suggestedRule: null },
  ] }, ...overrides };
}

function Harness({ initial = run(), onContinue = vi.fn() }: { initial?: RunSummary; onContinue?: () => void }) {
  const [value, setValue] = useState(initial);
  return <SurvivorshipWorkspace run={value} busy={false} onRun={setValue} onBusy={() => undefined} onError={() => undefined} onReview={() => undefined} onBack={() => undefined} onContinue={onContinue} />;
}

function previewResponse(runId = "run-1") {
  return { contractVersion: "1.0.0", runId, previewToken: "a".repeat(64), policyVersion: "survivorship-policy-v1-abc", configuredFields: 1, totalDifferences: 2, willHandle: 1, willRemain: 1, manualPreserved: 0, preservedBoth: 0, fields: [
    { semanticField: "phone", label: "Phone", differences: 1, willHandle: 1, willRemain: 0, manualPreserved: 0, alreadyHandled: 0, preservedBoth: 0 },
  ] };
}


function conflictResponse(runId = "run-1", status: "resolved" | "unresolved" = "unresolved", offset = 0) {
  return { contractVersion: "1.0.0", runId, ordering: "conflict_id_ascending", items: [{
    conflictId: "conflict-1", runId, candidateId: "candidate-1", mappingId: "phone", aRowId: "A1", bRowId: "B1",
    label: "Phone", aColumn: "phone", bColumn: "phone",
    aValue: `A from ${runId}`, bValue: `B from ${runId}`,
    identityDecisionId: null, identitySource: "system_matcher", status,
    resolution: null, resolutionHistory: [],
  }], page: { offset, limit: 50, total: 1, returned: 1, nextOffset: null, previousOffset: null } };
}

function reviewableConflicts(runId = "run-1"): RunSummary {
  const value = run();
  return run({ runId, conflictSummary: { ...value.conflictSummary, rulesApplied: true } });
}

afterEach(() => vi.unstubAllGlobals());

describe("merge plan workspace", () => {
  it("gates merge work while identity review remains", () => {
    render(<Harness initial={run({ reviewProgress: { total: 1, reviewed: 0, remaining: 1, deferred: 0 } })} />);
    expect(screen.getByRole("heading", { name: "Identity review isn't finished" })).toBeInTheDocument();
  });

  it("keeps field rules local, offers only the safe suggestion, and gates export", () => {
    render(<Harness />);
    expect(screen.getByRole("combobox", { name: "Rule for Phone" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Rule for Email" })).toBeInTheDocument();
    expect(screen.getAllByText("Use the value that exists").length).toBeGreaterThan(0);
    expect(screen.getByText(/1 \/ 1 handled, 0 remain if applied/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Prefer Dataset A when available" })).not.toBeInTheDocument();
    expect(screen.getByText(/Apply merge rules first/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue to Export" })).not.toBeInTheDocument();
  });

  it("previews multiple fields without mutation and applies only after explicit action", async () => {
    const preview = { contractVersion: "1.0.0", runId: "run-1", previewToken: "a".repeat(64), policyVersion: "survivorship-policy-v1-abc", configuredFields: 2, totalDifferences: 2, willHandle: 2, willRemain: 0, manualPreserved: 0, preservedBoth: 1, fields: [
      { semanticField: "phone", label: "Phone", differences: 1, willHandle: 1, willRemain: 0, manualPreserved: 0, alreadyHandled: 0, preservedBoth: 0 },
      { semanticField: "email", label: "Email", differences: 1, willHandle: 1, willRemain: 0, manualPreserved: 0, alreadyHandled: 0, preservedBoth: 1 },
    ] };
    const fetchMock = vi.fn((input: string | URL | Request) => Promise.resolve(new Response(JSON.stringify(String(input).endsWith("preview") ? preview : { run: run({ conflictSummary: { total: 2, resolved: 2, unresolved: 0, rulesApplied: true } }), appliedCount: 2 }), { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    render(<Harness />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), { target: { value: "prefer_non_null" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Email" }), { target: { value: "keep_both" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    expect(await screen.findByRole("heading", { name: "Merge plan preview" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Continue to Export" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apply merge plan" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Continue to Export" })).toBeInTheDocument();
    expect(screen.getByText("All merge differences have an explicit outcome.")).toBeInTheDocument();
    expect(screen.getByText("Merge plan applied to 2 differences.")).toBeInTheDocument();
  });

  it("does not resurrect an obsolete preview that completes after a rule edit", async () => {
    let resolveResponse!: (response: Response) => void;
    const request = new Promise<Response>((resolve) => { resolveResponse = resolve; });
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(request));
    render(<Harness />);

    const phoneRule = screen.getByRole("combobox", { name: "Rule for Phone" });
    fireEvent.change(phoneRule, { target: { value: "prefer_non_null" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    fireEvent.change(phoneRule, { target: { value: "keep_both" } });
    await act(async () => { resolveResponse(new Response(JSON.stringify(previewResponse()), { status: 200 })); await request; });

    expect(screen.queryByRole("heading", { name: "Merge plan preview" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply merge plan" })).not.toBeInTheDocument();
  });

  it("rejects a preview belonging to another reconciliation", async () => {
    const onError = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(previewResponse("run-other")), { status: 200 })));
    render(<SurvivorshipWorkspace run={run()} busy={false} onRun={vi.fn()} onBusy={vi.fn()} onError={onError} onReview={vi.fn()} onBack={vi.fn()} onContinue={vi.fn()} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), { target: { value: "prefer_non_null" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith("Merge preview did not match the active reconciliation."));
    expect(screen.queryByRole("heading", { name: "Merge plan preview" })).not.toBeInTheDocument();
  });

  it("locks rule selectors while a merge-plan request is pending", async () => {
    const request = new Promise<Response>(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(request));
    function BusyHarness() {
      const [busy, setBusy] = useState(false);
      return <SurvivorshipWorkspace run={run()} busy={busy} onRun={vi.fn()} onBusy={setBusy} onError={vi.fn()} onReview={vi.fn()} onBack={vi.fn()} onContinue={vi.fn()} />;
    }
    render(<BusyHarness />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), { target: { value: "prefer_non_null" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    expect(screen.getByRole("combobox", { name: "Rule for Phone" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Rule for Email" })).toBeDisabled();
  });

  it("SW-069 removes outdated preview text immediately after local rule edits", async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify(previewResponse())));
    vi.stubGlobal("fetch", fetchMock);
    render(<Harness />);
    const phoneRule = screen.getByRole("combobox", { name: "Rule for Phone" });
    fireEvent.change(phoneRule, { target: { value: "prefer_non_null" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    const text = "Merge plan preview: 1 will be handled; 1 will remain unresolved.";
    expect(await screen.findByText(text)).toBeInTheDocument();
    fireEvent.change(phoneRule, { target: { value: "keep_both" } });
    expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply merge plan" })).not.toBeInTheDocument();
    fireEvent.change(phoneRule, { target: { value: "prefer_non_null" } });
    expect(screen.queryByText(text)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("SW-069 hides an outdated preview announcement after same-run state changes", async () => {
    const initial = run();
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify(previewResponse()))));
    const props = {
      busy: false, onRun: vi.fn(), onBusy: vi.fn(), onError: vi.fn(),
      onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn(),
    };
    const { rerender } = render(<SurvivorshipWorkspace run={initial} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), {
      target: { value: "prefer_non_null" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    expect(await screen.findByText(
      "Merge plan preview: 1 will be handled; 1 will remain unresolved.",
    )).toBeInTheDocument();
    rerender(<SurvivorshipWorkspace run={run({
      conflictSummary: { ...initial.conflictSummary, resolved: 1, unresolved: 1 },
    })} {...props} />);
    expect(screen.queryByText(
      "Merge plan preview: 1 will be handled; 1 will remain unresolved.",
    )).not.toBeInTheDocument();
    rerender(<SurvivorshipWorkspace run={initial} {...props} />);
    expect(screen.queryByText(
      "Merge plan preview: 1 will be handled; 1 will remain unresolved.",
    )).not.toBeInTheDocument();
  });

  it("SW-067 invalidates a completed preview after same-run authority changes", async () => {
    const original = run();
    // Each request needs its own unread Response body; reusing a Response
    // would turn a successful second preview into a consumed-body error.
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify(previewResponse()), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const props = {
      busy: false, onRun: vi.fn(), onBusy: vi.fn(), onError: vi.fn(),
      onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn(),
    };
    const { rerender } = render(<SurvivorshipWorkspace run={original} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), {
      target: { value: "prefer_non_null" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    expect(await screen.findByRole("button", { name: "Apply merge plan" })).toBeInTheDocument();

    const updated = run({
      conflictSummary: {
        ...original.conflictSummary, resolved: 1, unresolved: 1,
      },
    });
    rerender(<SurvivorshipWorkspace run={updated} {...props} />);
    expect(screen.queryByRole("button", { name: "Apply merge plan" })).not.toBeInTheDocument();
    rerender(<SurvivorshipWorkspace run={original} {...props} />);
    expect(screen.queryByRole("button", { name: "Apply merge plan" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    expect(await screen.findByRole("button", { name: "Apply merge plan" })).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/merge-plan-preview"))).toHaveLength(2);
  });

  it("SW-068 releases a pending preview busy flag on same-run authoritative change", async () => {
    let complete!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { complete = resolve; });
    vi.stubGlobal("fetch", vi.fn(() => pending));
    const original = run();
    const onBusy = vi.fn();
    const onRun = vi.fn();
    const props = {
      busy: false, onRun, onBusy, onError: vi.fn(),
      onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn(),
    };
    const { rerender } = render(<SurvivorshipWorkspace run={original} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), {
      target: { value: "prefer_non_null" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    expect(onBusy).toHaveBeenCalledWith(true);
    rerender(<SurvivorshipWorkspace run={run({
      conflictSummary: { ...original.conflictSummary, resolved: 1, unresolved: 1 },
    })} {...props} />);
    expect(onBusy).toHaveBeenCalledWith(false);
    expect(onBusy.mock.calls.filter(([flag]) => flag === false)).toHaveLength(1);
    await act(async () => {
      complete(new Response(JSON.stringify(previewResponse())));
      await pending;
    });
    expect(onBusy.mock.calls.filter(([flag]) => flag === false)).toHaveLength(1);
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Apply merge plan" })).not.toBeInTheDocument();
  });

  it("SW-067 discards a late same-run preview after conflicting state changes", async () => {
    let finish!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => { finish = resolve; });
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(response));
    const original = run();
    const props = {
      busy: false, onRun: vi.fn(), onBusy: vi.fn(), onError: vi.fn(),
      onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn(),
    };
    const { rerender } = render(<SurvivorshipWorkspace run={original} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), {
      target: { value: "prefer_non_null" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    rerender(<SurvivorshipWorkspace run={run({
      conflictSummary: { ...original.conflictSummary, resolved: 1, unresolved: 1 },
    })} {...props} />);
    await act(async () => {
      finish(new Response(JSON.stringify(previewResponse()), { status: 200 }));
      await response;
    });
    expect(screen.queryByRole("heading", { name: "Merge plan preview" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply merge plan" })).not.toBeInTheDocument();
  });

  it("SW-068 releases an obsolete same-run Apply busy flag without adopting its result", async () => {
    let complete!: (response: Response) => void;
    const pendingApply = new Promise<Response>((resolve) => { complete = resolve; });
    vi.stubGlobal("fetch", vi.fn((input: string | URL | Request) =>
      String(input).endsWith("preview")
        ? Promise.resolve(new Response(JSON.stringify(previewResponse())))
        : pendingApply));
    const original = run();
    const onBusy = vi.fn();
    const onRun = vi.fn();
    const props = {
      busy: false, onRun, onBusy, onError: vi.fn(),
      onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn(),
    };
    const { rerender } = render(<SurvivorshipWorkspace run={original} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), {
      target: { value: "prefer_non_null" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply merge plan" }));
    const releasedBeforeChange = onBusy.mock.calls.filter(([flag]) => flag === false).length;
    rerender(<SurvivorshipWorkspace run={run({
      conflictSummary: { ...original.conflictSummary, resolved: 1, unresolved: 1 },
    })} {...props} />);
    expect(onBusy.mock.calls.filter(([flag]) => flag === false)).toHaveLength(
      releasedBeforeChange + 1,
    );
    await act(async () => {
      complete(new Response(JSON.stringify({ run: original, appliedCount: 1 })));
      await pendingApply;
    });
    expect(onBusy.mock.calls.filter(([flag]) => flag === false)).toHaveLength(
      releasedBeforeChange + 1,
    );
    expect(onRun).not.toHaveBeenCalled();
  });

  it("SW-067 rejects an in-flight apply after a same-run decision changes", async () => {
    let complete!: (response: Response) => void;
    const delayedApply = new Promise<Response>((resolve) => { complete = resolve; });
    vi.stubGlobal("fetch", vi.fn((input: string | URL | Request) =>
      String(input).endsWith("preview")
        ? Promise.resolve(new Response(JSON.stringify(previewResponse())))
        : delayedApply));
    const initial = run();
    const onRun = vi.fn();
    const props = {
      busy: false, onRun, onBusy: vi.fn(), onError: vi.fn(),
      onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn(),
    };
    const { rerender } = render(<SurvivorshipWorkspace run={initial} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), {
      target: { value: "prefer_non_null" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply merge plan" }));
    rerender(<SurvivorshipWorkspace run={run({
      conflictSummary: { ...initial.conflictSummary, resolved: 1, unresolved: 1 },
    })} {...props} />);
    await act(async () => {
      complete(new Response(JSON.stringify({
        run: run({
          conflictSummary: { ...initial.conflictSummary, resolved: 2, unresolved: 0 },
        }),
        appliedCount: 2,
      })));
      await delayedApply;
    });
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Apply merge plan" })).not.toBeInTheDocument();
  });

  it("does not replace the active run when an old merge-plan apply finishes late", async () => {
    let resolveApply!: (response: Response) => void;
    const pendingApply = new Promise<Response>((resolve) => { resolveApply = resolve; });
    const fetchMock = vi.fn((input: string | URL | Request) => String(input).endsWith("preview")
      ? Promise.resolve(new Response(JSON.stringify(previewResponse()), { status: 200 }))
      : pendingApply);
    vi.stubGlobal("fetch", fetchMock);
    const onRun = vi.fn();
    const props = { busy: false, onRun, onBusy: vi.fn(), onError: vi.fn(), onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn() };
    const { rerender } = render(<SurvivorshipWorkspace run={run()} {...props} />);

    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), { target: { value: "prefer_non_null" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply merge plan" }));
    rerender(<SurvivorshipWorkspace run={run({ runId: "run-2" })} {...props} />);

    await act(async () => {
      resolveApply(new Response(JSON.stringify({ run: run({ conflictSummary: { total: 2, resolved: 2, unresolved: 0, rulesApplied: true } }), appliedCount: 2 }), { status: 200 }));
      await pendingApply;
    });
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Merge plan preview" })).not.toBeInTheDocument();
  });

  it("does not reuse an earlier reconciliation's unsaved merge rules", () => {
    const props = { busy: false, onRun: vi.fn(), onBusy: vi.fn(), onError: vi.fn(), onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn() };
    const { rerender } = render(<SurvivorshipWorkspace run={run()} {...props} />);
    const phoneRule = screen.getByRole("combobox", { name: "Rule for Phone" });
    fireEvent.change(phoneRule, { target: { value: "prefer_non_null" } });
    expect(phoneRule).toHaveValue("prefer_non_null");

    rerender(<SurvivorshipWorkspace run={run({ runId: "run-2" })} {...props} />);
    expect(screen.getByRole("combobox", { name: "Rule for Phone" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Preview merge plan" })).toBeDisabled();
  });


  it("drops unsaved rules when returning to an earlier reconciliation", () => {
    const props = { busy: false, onRun: vi.fn(), onBusy: vi.fn(), onError: vi.fn(), onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn() };
    const { rerender } = render(<SurvivorshipWorkspace run={run()} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), { target: { value: "prefer_non_null" } });
    rerender(<SurvivorshipWorkspace run={run({ runId: "run-2" })} {...props} />);
    rerender(<SurvivorshipWorkspace run={run()} {...props} />);
    expect(screen.getByRole("combobox", { name: "Rule for Phone" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Preview merge plan" })).toBeDisabled();
  });

  it("discards delayed previews after leaving and returning to the same run", async () => {
    let finish!: (response: Response) => void;
    const request = new Promise<Response>((resolve) => { finish = resolve; });
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(request));
    const onBusy = vi.fn();
    const props = { busy: false, onRun: vi.fn(), onBusy, onError: vi.fn(), onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn() };
    const { rerender } = render(<SurvivorshipWorkspace run={run()} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), { target: { value: "prefer_non_null" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    rerender(<SurvivorshipWorkspace run={run({ runId: "run-2" })} {...props} />);
    rerender(<SurvivorshipWorkspace run={run()} {...props} />);
    await act(async () => { finish(new Response(JSON.stringify(previewResponse()), { status: 200 })); await request; });
    expect(screen.queryByRole("heading", { name: "Merge plan preview" })).not.toBeInTheDocument();
    expect(onBusy).not.toHaveBeenCalledWith(false);
  });

  it("does not clear a new run's busy state when an old apply finishes", async () => {
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finish = resolve; });
    vi.stubGlobal("fetch", vi.fn((input: string | URL | Request) => String(input).endsWith("preview")
      ? Promise.resolve(new Response(JSON.stringify(previewResponse()), { status: 200 })) : pending));
    const onBusy = vi.fn();
    const props = { busy: false, onRun: vi.fn(), onBusy, onError: vi.fn(), onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn() };
    const { rerender } = render(<SurvivorshipWorkspace run={run()} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), { target: { value: "prefer_non_null" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply merge plan" }));
    const count = onBusy.mock.calls.length;
    rerender(<SurvivorshipWorkspace run={run({ runId: "run-2" })} {...props} />);
    await act(async () => { finish(new Response(JSON.stringify({ run: run(), appliedCount: 1 }), { status: 200 })); await pending; });
    expect(onBusy).toHaveBeenCalledTimes(count);
  });


  it("rejects conflict pages from another run before exposing value decisions", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(conflictResponse("run-other")), { status: 200 })));
    render(<Harness initial={reviewableConflicts()} />);
    fireEvent.click(screen.getByText("Review 2 exceptions"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Conflict response did not match the requested reconciliation");
    expect(screen.queryByRole("button", { name: "Use A" })).not.toBeInTheDocument();
  });

  it("rejects a conflict page for the wrong status or offset", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(conflictResponse("run-1", "resolved")), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(conflictResponse("run-1", "unresolved", 50)), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Harness initial={reviewableConflicts()} />);
    fireEvent.click(screen.getByText("Review 2 exceptions"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Conflict response did not match the requested reconciliation");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("alert")).toHaveTextContent("Conflict response did not match the requested reconciliation");
    expect(screen.queryByRole("button", { name: "Use A" })).not.toBeInTheDocument();
  });

  it("hides an earlier run's conflicts immediately while the new run is loading", async () => {
    let resolveNext!: (response: Response) => void;
    const next = new Promise<Response>((resolve) => { resolveNext = resolve; });
    vi.stubGlobal("fetch", vi.fn((input: string | URL | Request) => String(input).includes("run-2")
      ? next : Promise.resolve(new Response(JSON.stringify(conflictResponse()), { status: 200 }))));
    const props = { busy: false, onRun: vi.fn(), onBusy: vi.fn(), onError: vi.fn(), onReview: vi.fn(), onBack: vi.fn(), onContinue: vi.fn() };
    const { rerender } = render(<SurvivorshipWorkspace run={reviewableConflicts()} {...props} />);
    fireEvent.click(screen.getByText("Review 2 exceptions"));
    expect(await screen.findByText("A from run-1")).toBeInTheDocument();

    rerender(<SurvivorshipWorkspace run={reviewableConflicts("run-2")} {...props} />);
    expect(screen.queryByText("A from run-1")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use A" })).not.toBeInTheDocument();
    await act(async () => { resolveNext(new Response(JSON.stringify(conflictResponse("run-2")), { status: 200 })); await next; });
    expect(await screen.findByText("A from run-2")).toBeInTheDocument();
  });

  it.each(["foreign-source", "changed-mapping", "changed-matcher"] as const)(
    "SW-066 rejects %s merge-plan apply acknowledgements", async (scenario) => {
      const onRun = vi.fn();
      const onError = vi.fn();
      const current = run();
      const altered = scenario === "foreign-source"
        ? run({ datasets: { ...current.datasets, B: {
          ...source("B"), sha256: "c".repeat(64),
        } } })
        : scenario === "changed-mapping"
          ? run({ mappings: current.mappings.map((mapping) =>
            mapping.mappingId === "phone" ? { ...mapping, includeInMerge: false } : mapping) })
          : run({ matcherProvenance: {
            ...current.matcherProvenance!,
            matcherConfig: { frozen: true, unexpectedThreshold: 0.9 },
          } });
      vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) =>
        new Response(JSON.stringify(
          String(input).endsWith("preview")
            ? previewResponse()
            : { run: altered, appliedCount: 1 },
        ), { status: 200 })));
      render(<SurvivorshipWorkspace run={current} busy={false} onRun={onRun}
        onBusy={vi.fn()} onError={onError} onReview={vi.fn()}
        onBack={vi.fn()} onContinue={vi.fn()} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), {
        target: { value: "prefer_non_null" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
      fireEvent.click(await screen.findByRole("button", { name: "Apply merge plan" }));
      await waitFor(() => expect(onError).toHaveBeenCalledWith(
        "Field-resolution acknowledgement did not match the current reconciliation evidence.",
      ));
      expect(onRun).not.toHaveBeenCalled();
    },
  );

  it("SW-066 rejects a foreign manual-value resolution response", async () => {
    const current = reviewableConflicts();
    const onRun = vi.fn();
    const onError = vi.fn();
    const requests: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      requests.push(url);
      if (url.includes("/conflicts?")) {
        return new Response(JSON.stringify(conflictResponse()));
      }
      if (url.includes("/resolutions")) {
        return new Response(JSON.stringify(run({
          datasets: { ...current.datasets, B: {
            ...source("B"), sha256: "c".repeat(64),
          } },
        })));
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    render(<SurvivorshipWorkspace run={current} busy={false} onRun={onRun}
      onBusy={vi.fn()} onError={onError} onReview={vi.fn()}
      onBack={vi.fn()} onContinue={vi.fn()} />);
    fireEvent.click(screen.getByText("Review 2 exceptions"));
    fireEvent.click(await screen.findByRole("button", { name: "Use A" }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(
      "Field-resolution acknowledgement did not match the current reconciliation evidence.",
    ));
    expect(requests.filter((url) => url.includes("/resolutions"))).toHaveLength(1);
    expect(onRun).not.toHaveBeenCalled();
  });

  it("rejects an apply response from another run without replacing the authoritative state", async () => {
    const onRun = vi.fn();
    const onError = vi.fn();
    vi.stubGlobal("fetch", vi.fn((input: string | URL | Request) => Promise.resolve(new Response(JSON.stringify(
      String(input).endsWith("preview") ? previewResponse() : { run: run({ runId: "run-other" }), appliedCount: 1 },
    ), { status: 200 }))));
    render(<SurvivorshipWorkspace run={run()} busy={false} onRun={onRun} onBusy={vi.fn()} onError={onError} onReview={vi.fn()} onBack={vi.fn()} onContinue={vi.fn()} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Rule for Phone" }), { target: { value: "prefer_non_null" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview merge plan" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply merge plan" }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith("Merge plan response did not match the active reconciliation."));
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Apply merge plan" })).not.toBeInTheDocument();
  });
});
