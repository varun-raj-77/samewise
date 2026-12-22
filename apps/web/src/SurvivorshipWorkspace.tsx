import {
  ConflictPageSchema, MergePlanPreviewSchema, RunSummarySchema,
  type ConflictPage, type FieldPolicyInput, type MergePlanPreview, type RuleStrategy, type RunSummary,
} from "@samewise/contracts";
import { useEffect, useRef, useState } from "react";
import { validateSurvivorshipMutationAcknowledgement } from "./survivorship-mutation-ack.js";

interface Props {
  run: RunSummary; busy: boolean; onRun: (run: RunSummary) => void; onBusy: (busy: boolean) => void;
  onError: (message: string | null) => void; onReview: () => void; onBack: () => void; onContinue: () => void;
}

async function apiError(response: Response): Promise<Error> {
  const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null;
  return new Error(payload?.error?.message ?? "Samewise could not complete that request.");
}

async function loadConflictPage(runId: string, offset: number, status: "resolved" | "unresolved"): Promise<ConflictPage> {
  const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/conflicts?offset=${offset}&limit=50&status=${status}`);
  if (!response.ok) throw await apiError(response);
  const page = ConflictPageSchema.parse(await response.json());
  if (page.runId !== runId || page.page.offset !== offset
    || page.items.some((item) => item.runId !== runId || item.status !== status)) {
    throw new Error("Conflict response did not match the requested reconciliation, status, or page.");
  }
  return page;
}

function ruleLabel(rule: FieldPolicyInput | null): string {
  if (!rule) return "Choose rule";
  if (rule.strategy === "prefer_non_null") return "Use the value that exists";
  if (rule.strategy === "prefer_newest") return "Use the most recently updated value";
  if (rule.strategy === "keep_both") return "Preserve both values";
  return `Prefer Dataset ${rule.trustedSource ?? "A"} when available`;
}

function savedRules(run: RunSummary): Record<string, FieldPolicyInput> {
  return Object.fromEntries((run.survivorshipPolicy?.fieldPolicies ?? []).map(({ semanticField, strategy, trustedSource, timestampMappingId }) =>
    [semanticField, { semanticField, strategy, ...(trustedSource ? { trustedSource } : {}), ...(timestampMappingId ? { timestampMappingId } : {}) }],
  ));
}

export function SurvivorshipWorkspace({ run, busy, onRun, onBusy, onError, onReview, onBack, onContinue }: Props) {
  const comparisonMappings = run.mappings.filter((mapping) => mapping.includeInMerge);
  const unresolvedIdentity = run.reviewProgress.remaining + run.reviewProgress.deferred;
  const [draftState, setDraftState] = useState(() => ({ runId: run.runId, fields: savedRules(run) }));
  const draft = draftState.runId === run.runId ? draftState.fields : savedRules(run);
  // This fingerprint captures the authoritative matcher and survivorship
  // state, not transient component rendering or the locally edited rule draft.
  // A same-run change must revoke any preview from an earlier snapshot.
  const snapshotKey = JSON.stringify([
    run.runId, run.datasets, run.mappingVersion, run.mappings,
    run.matcherVersion, run.matcherProvenance, run.summary,
    run.reviewProgress, run.conflictSummary, run.survivorshipPolicy,
    run.trustedExportReadiness,
  ]);
  const [previewState, setPreviewState] = useState<{
    generation: number; scope: object; data: MergePlanPreview;
  } | null>(null);
  const previewGeneration = useRef(0);
  // Scope is also rotated for same-run authoritative changes and A → B → A.
  // Identical rerenders retain the same scope (important for busy-state UI).
  const runScope = useRef({ runId: run.runId, snapshotKey });
  if (runScope.current.snapshotKey !== snapshotKey) {
    runScope.current = { runId: run.runId, snapshotKey };
  }
  const previousScope = useRef(runScope.current);
  const pendingBusyScope = useRef<object | null>(null);
  // When this SAME run changes externally, a discarded request must not keep
  // the workspace globally busy forever. A distinct run switch is different:
  // never clear a newer reconciliation's busy state on behalf of an old one.
  useEffect(() => {
    const before = previousScope.current;
    previousScope.current = runScope.current;
    if (before.runId === run.runId && before !== runScope.current
      && pendingBusyScope.current === before) {
      pendingBusyScope.current = null;
      onBusy(false);
    }
  }, [snapshotKey, run.runId, onBusy]);
  const preview = previewState?.generation === previewGeneration.current
    && previewState.scope === runScope.current
    && previewState.data.runId === run.runId ? previewState.data : null;
  // A preview announcement describes one precise authoritative snapshot.
  // Successful mutation feedback is still shown after onRun updates the state.
  const [announcementState, setAnnouncementState] = useState<{
    previewScope: object | null; text: string;
  } | null>(null);
  const announcement = announcementState
    && (announcementState.previewScope === null
      || announcementState.previewScope === runScope.current)
    ? announcementState.text : "";
  function announce(text: string, previewOnly = false) {
    setAnnouncementState({
      previewScope: previewOnly ? runScope.current : null, text,
    });
  }
  const [pagination, setPagination] = useState({ runId: run.runId, offset: 0, resolvedOffset: 0 });
  const offset = pagination.runId === run.runId ? pagination.offset : 0;
  const resolvedOffset = pagination.runId === run.runId ? pagination.resolvedOffset : 0;
  const [requestVersion, setRequestVersion] = useState(0);
  const [conflictRecord, setConflictRecord] = useState<{ run: RunSummary; offset: number; requestVersion: number; page: ConflictPage } | null>(null);
  const [resolvedRecord, setResolvedRecord] = useState<{ run: RunSummary; offset: number; page: ConflictPage } | null>(null);
  const [conflictErrorRecord, setConflictErrorRecord] = useState<{ run: RunSummary; offset: number; requestVersion: number; message: string } | null>(null);
  // Scope visible rows and controls to the exact authoritative run projection.
  // Effects clean up after render, so clearing pages in an effect alone is insufficient.
  const conflictPage = conflictRecord?.run === run && conflictRecord.offset === offset
    && conflictRecord.requestVersion === requestVersion ? conflictRecord.page : null;
  const resolvedPage = resolvedRecord?.run === run && resolvedRecord.offset === resolvedOffset ? resolvedRecord.page : null;
  const conflictError = conflictErrorRecord?.run === run && conflictErrorRecord.offset === offset
    && conflictErrorRecord.requestVersion === requestVersion ? conflictErrorRecord.message : null;
  const dateMappings = run.mappings.filter((mapping) => mapping.normalizer === "date");
  const fields = (run.conflictSummary.fields ?? []).filter((field) => field.total > 0);
  const configured = comparisonMappings.flatMap((mapping) => draft[mapping.mappingId] ? [draft[mapping.mappingId]!] : []);
  const canReviewExceptions = Boolean(run.conflictSummary.rulesApplied);

  // The request may finish after a rule edit, run switch, or unmount.
  // Never restore a preview that no longer describes the active policy.
  useEffect(() => () => { previewGeneration.current += 1; }, [run.runId]);
  // Discard unsaved rules whenever a reconciliation is left, including on return.
  useEffect(() => {
    setDraftState({ runId: run.runId, fields: savedRules(run) });
    setPagination({ runId: run.runId, offset: 0, resolvedOffset: 0 });
  }, [run.runId]);

  function invalidatePreview() {
    previewGeneration.current += 1;
    setPreviewState(null);
    // Changing a local rule invalidates the preview even without a server
    // snapshot transition; the old live-region claim must expire too.
    setAnnouncementState((current) => current?.previewScope ? null : current);
  }

  useEffect(() => {
    if (!canReviewExceptions || unresolvedIdentity > 0 || run.conflictSummary.unresolved === 0) {
      setConflictRecord(null);
      setConflictErrorRecord(null);
      return;
    }
    let active = true;
    setConflictErrorRecord(null);
    void loadConflictPage(run.runId, offset, "unresolved")
      .then((loaded) => { if (active) setConflictRecord({ run, offset, requestVersion, page: loaded }); })
      .catch((error) => { if (active) {
        setConflictRecord(null);
        setConflictErrorRecord({ run, offset, requestVersion, message: error instanceof Error ? error.message : "Exceptions could not be loaded." });
      } });
    return () => { active = false; };
  }, [run, offset, requestVersion, canReviewExceptions, unresolvedIdentity]);

  useEffect(() => {
    if (run.conflictSummary.resolved === 0) { setResolvedRecord(null); return; }
    let active = true;
    void loadConflictPage(run.runId, resolvedOffset, "resolved")
      .then((loaded) => { if (active) setResolvedRecord({ run, offset: resolvedOffset, page: loaded }); })
      .catch((error) => { if (active) { setResolvedRecord(null); onError(error instanceof Error ? error.message : "Handled decisions could not be loaded."); } });
    return () => { active = false; };
  }, [run, resolvedOffset, onError]);

  function updateRule(mappingId: string, strategy: RuleStrategy | "") {
    invalidatePreview();
    setDraftState((current) => {
      const existing = current.runId === run.runId ? current.fields : savedRules(run);
      const next = { ...existing };
      if (!strategy) delete next[mappingId];
      else next[mappingId] = { semanticField: mappingId, strategy,
        ...(strategy === "prefer_trusted_source" ? { trustedSource: existing[mappingId]?.trustedSource ?? "A" as const } : {}),
        ...(strategy === "prefer_newest" ? { timestampMappingId: existing[mappingId]?.timestampMappingId ?? dateMappings[0]?.mappingId ?? "" } : {}),
      };
      return { runId: run.runId, fields: next };
    });
  }

  function updateOption(mappingId: string, option: Partial<FieldPolicyInput>) {
    invalidatePreview();
    setDraftState((current) => {
      const existing = current.runId === run.runId ? current.fields : savedRules(run);
      return { runId: run.runId, fields: { ...existing, [mappingId]: { ...existing[mappingId]!, ...option } } };
    });
  }

  async function planRequest(kind: "preview" | "apply") {
    if (kind === "apply" && (!preview || previewState?.generation !== previewGeneration.current)) return;
    const generation = kind === "preview" ? ++previewGeneration.current : previewGeneration.current;
    const requestScope = runScope.current;
    pendingBusyScope.current = requestScope;
    onBusy(true); onError(null);
    try {
      const response = await fetch(`/api/runs/${encodeURIComponent(run.runId)}/merge-plan-${kind}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "preview" ? { fieldPolicies: configured } : { fieldPolicies: configured, previewToken: preview?.previewToken }),
      });
      if (!response.ok) throw await apiError(response);
      if (kind === "preview") {
        const value = MergePlanPreviewSchema.parse(await response.json());
        if (runScope.current !== requestScope || generation !== previewGeneration.current) return;
        if (value.runId !== run.runId) throw new Error("Merge preview did not match the active reconciliation.");
        setPreviewState({ generation, scope: requestScope, data: value });
        announce(`Merge plan preview: ${value.willHandle} will be handled; ${value.willRemain} will remain unresolved.`, true);
      } else {
        const value = await response.json() as { run: unknown; appliedCount: number };
        if (runScope.current !== requestScope || generation !== previewGeneration.current) return;
        const updated = RunSummarySchema.parse(value.run);
        if (updated.runId !== run.runId) throw new Error("Merge plan response did not match the active reconciliation.");
        validateSurvivorshipMutationAcknowledgement(run, updated);
        onRun(updated);
        invalidatePreview();
        announce(`Merge plan applied to ${value.appliedCount} differences.`);
      }
    } catch (error) {
      if (runScope.current === requestScope && generation === previewGeneration.current) {
        invalidatePreview();
        onError(error instanceof Error ? error.message : "Merge plan request failed.");
      }
    } finally {
      if (runScope.current === requestScope && pendingBusyScope.current === requestScope) {
        pendingBusyScope.current = null;
        onBusy(false);
      }
    }
  }

  async function resolve(conflictId: string, action: "use_a" | "use_b" | "keep_both", replace = false) {
    const requestScope = runScope.current;
    pendingBusyScope.current = requestScope;
    onBusy(true); onError(null); invalidatePreview();
    try {
      const response = await fetch(`/api/runs/${run.runId}/conflicts/${conflictId}/resolutions`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, replace }),
      });
      if (!response.ok) throw await apiError(response);
      const updated = RunSummarySchema.parse(await response.json());
      if (runScope.current !== requestScope) return;
      validateSurvivorshipMutationAcknowledgement(run, updated);
      onRun(updated);
      announce("Manual value decision recorded.");
    } catch (error) { if (runScope.current === requestScope) onError(error instanceof Error ? error.message : "Value decision failed."); }
    finally {
      if (runScope.current === requestScope && pendingBusyScope.current === requestScope) {
        pendingBusyScope.current = null;
        onBusy(false);
      }
    }
  }

  async function clear(conflictId: string) {
    const requestScope = runScope.current;
    pendingBusyScope.current = requestScope;
    onBusy(true); onError(null); invalidatePreview();
    try {
      const response = await fetch(`/api/runs/${run.runId}/conflicts/${conflictId}/resolution`, { method: "DELETE" });
      if (!response.ok) throw await apiError(response);
      const updated = RunSummarySchema.parse(await response.json());
      if (runScope.current !== requestScope) return;
      validateSurvivorshipMutationAcknowledgement(run, updated);
      onRun(updated);
      announce("Value decision cleared.");
    } catch (error) { if (runScope.current === requestScope) onError(error instanceof Error ? error.message : "Could not clear the value decision."); }
    finally {
      if (runScope.current === requestScope && pendingBusyScope.current === requestScope) {
        pendingBusyScope.current = null;
        onBusy(false);
      }
    }
  }

  if (unresolvedIdentity > 0) return <EmptyResolutionState title="Identity review isn't finished" description={`${unresolvedIdentity} possible match${unresolvedIdentity === 1 ? "" : "es"} still need${unresolvedIdentity === 1 ? "s" : ""} a Same entity or Different entities decision before merge values can be resolved.`} action="Go to Review matches" onAction={onReview} onBack={onBack} />;
  if (comparisonMappings.length === 0) return <EmptyResolutionState title="No merge fields were configured" description="Identity reconciliation can still complete, but no business fields were selected for merged-value reconciliation. Start a new reconciliation to change this confirmed setup." onBack={onBack} onContinue={onContinue} />;
  if (run.conflictSummary.total === 0) return <EmptyResolutionState title="No conflicting values need resolution" description="Identity is confirmed and merge fields are configured. Samewise found no differing values across those fields for confirmed identities." onBack={onBack} onContinue={onContinue} />;

  return <section aria-labelledby="resolution-title" className="survivorship-workspace">
    <p className="eyebrow">Step 4 · Merge values</p><h1 id="resolution-title">Choose which values to keep.</h1>
    <p className="lede">{run.conflictSummary.total} differences across {run.trustedExportReadiness.eligibleConfirmedCount} matched records. Configure field rules together, preview their exact impact, then apply the plan.</p>
    <p className="sr-announcement" aria-live="polite">{announcement}</p>
    <div className="survivorship-summary" aria-label="Conflict status"><div><small>Total differences</small><strong>{run.conflictSummary.total}</strong></div><div><small>Handled</small><strong>{run.conflictSummary.resolved}</strong></div><div><small>Still need attention</small><strong>{run.conflictSummary.unresolved}</strong></div></div>
    <section className="merge-fields" aria-labelledby="merge-fields-title"><h2 id="merge-fields-title">Merge plan by field</h2>
      {fields.map((field) => { const rule = draft[field.mappingId] ?? null; const impact = preview?.fields.find((item) => item.semanticField === field.mappingId); return <article key={field.mappingId} className="merge-field-row">
        <div className="merge-field-heading"><div><h3>{field.label}</h3><small>{field.total} differences · {field.unresolved} still need attention</small></div><strong>{ruleLabel(rule)}</strong></div>
        <div className="merge-field-controls"><label>Rule for {field.label}<select aria-label={`Rule for ${field.label}`} disabled={busy} value={rule?.strategy ?? ""} onChange={(event) => updateRule(field.mappingId, event.target.value as RuleStrategy | "")}><option value="">Choose rule</option><option value="prefer_non_null">Use the value that exists</option><option value="prefer_newest" disabled={dateMappings.length === 0}>Use the most recently updated value</option><option value="prefer_trusted_source">Prefer a dataset when available</option><option value="keep_both">Preserve both values</option></select></label>
          {rule?.strategy === "prefer_trusted_source" && <label>Trusted source<select aria-label={`Trusted source for ${field.label}`} disabled={busy} value={rule.trustedSource ?? "A"} onChange={(event) => updateOption(field.mappingId, { trustedSource: event.target.value as "A" | "B" })}><option value="A">Dataset A</option><option value="B">Dataset B</option></select></label>}
          {rule?.strategy === "prefer_newest" && <label>Timestamp mapping<select aria-label={`Timestamp for ${field.label}`} disabled={busy} value={rule.timestampMappingId ?? ""} onChange={(event) => updateOption(field.mappingId, { timestampMappingId: event.target.value })}>{dateMappings.map((mapping) => <option key={mapping.mappingId} value={mapping.mappingId}>{mapping.label}</option>)}</select></label>}</div>
        {field.suggestedRule && !rule && <p className="safe-suggestion">Suggested: <button type="button" className="secondary" disabled={busy} onClick={() => updateRule(field.mappingId, "prefer_non_null")}>Use the value that exists</button> because every unresolved difference has a value on only one side. {field.unresolved} / {field.unresolved} handled, 0 remain if applied. Preview before applying.</p>}
        <p className="merge-field-impact">{impact ? `${impact.willHandle} will be handled · ${impact.willRemain} will remain · ${impact.manualPreserved} manual decisions preserved` : `${field.resolved} handled · ${field.unresolved} remain`}</p>
      </article>; })}
    </section>
    <div className="merge-plan-actions"><button type="button" className="primary" disabled={busy || configured.length === 0} onClick={() => void planRequest("preview")}>Preview merge plan</button></div>
    {preview && <section className="merge-plan-preview" aria-labelledby="merge-plan-preview-title" aria-live="polite"><h2 id="merge-plan-preview-title">Merge plan preview</h2><p>{preview.configuredFields} fields configured · {preview.totalDifferences} total differences</p><dl><div><dt>Will be handled</dt><dd>{preview.willHandle}</dd></div><div><dt>Preserved as both values</dt><dd>{preview.preservedBoth}</dd></div><div><dt>Will remain unresolved</dt><dd>{preview.willRemain}</dd></div><div><dt>Manual decisions preserved</dt><dd>{preview.manualPreserved}</dd></div></dl><p>Nothing changes until you apply this plan.</p><button type="button" className="primary" disabled={busy} onClick={() => void planRequest("apply")}>Apply merge plan</button></section>}
    <section className="individual-exceptions" aria-labelledby="exceptions-title"><h2 id="exceptions-title">Individual exceptions</h2>
      {!canReviewExceptions ? <p>Apply merge rules first. Differences the rules cannot resolve will appear here.</p> : run.conflictSummary.unresolved === 0 ? <p>All merge differences have an explicit outcome.</p> : <details><summary>Review {run.conflictSummary.unresolved} exceptions</summary>
        {conflictError && <div className="warning" role="alert">{conflictError}<button type="button" onClick={() => setRequestVersion((value) => value + 1)}>Retry</button></div>}
        {!conflictError && !conflictPage && <p role="status">Loading exceptions…</p>}
        {conflictPage?.items.filter((item) => !item.resolution).map((conflict) => <article className="conflict-card is-unresolved" key={conflict.conflictId}><header><div><small>{conflict.aRowId} ↔ {conflict.bRowId}</small><h3>{conflict.label}</h3></div><span className="resolution-badge">Unresolved</span></header><div className="conflict-values"><div><small>Dataset A</small><strong>{conflict.aValue || "Empty"}</strong><button disabled={busy} onClick={() => void resolve(conflict.conflictId, "use_a")}>Use A</button></div><div><small>Dataset B</small><strong>{conflict.bValue || "Empty"}</strong><button disabled={busy} onClick={() => void resolve(conflict.conflictId, "use_b")}>Use B</button></div></div><div className="conflict-footer"><button className="secondary" disabled={busy} onClick={() => void resolve(conflict.conflictId, "keep_both")}>Preserve both</button></div></article>)}
        {conflictPage && <div className="actions" aria-label="Exception pagination"><button type="button" className="secondary" disabled={conflictPage.page.previousOffset === null} onClick={() => setPagination({ runId: run.runId, offset: conflictPage.page.previousOffset ?? 0, resolvedOffset })}>Previous</button><button type="button" className="secondary" disabled={conflictPage.page.nextOffset === null} onClick={() => setPagination({ runId: run.runId, offset: conflictPage.page.nextOffset ?? offset, resolvedOffset })}>Next</button></div>}
      </details>}</section>
    {run.conflictSummary.resolved > 0 && <details className="handled-decisions"><summary>Inspect {run.conflictSummary.resolved} handled decisions</summary>{resolvedPage?.items.map((conflict) => <article className="conflict-card is-resolved" key={conflict.conflictId}><h3>{conflict.label}</h3><p>{conflict.resolution?.reason}</p><small>{conflict.resolution?.strategy === "use_a" ? "Use Dataset A" : conflict.resolution?.strategy === "use_b" ? "Use Dataset B" : conflict.resolution ? ruleLabel({ semanticField: conflict.mappingId, strategy: conflict.resolution.strategy, trustedSource: conflict.resolution.chosenSource ?? undefined }) : ""} · {conflict.resolution?.policyVersion ?? "manual action"} · {conflict.resolution?.ruleId ?? "manual decision"}</small><div className="conflict-footer"><button className="secondary" disabled={busy} onClick={() => void resolve(conflict.conflictId, "use_a", true)}>Change to Dataset A</button><button className="secondary" disabled={busy} onClick={() => void resolve(conflict.conflictId, "use_b", true)}>Change to Dataset B</button><button className="secondary" disabled={busy} onClick={() => void resolve(conflict.conflictId, "keep_both", true)}>Change to Preserve both</button><button className="secondary" disabled={busy} onClick={() => void clear(conflict.conflictId)}>Clear resolution</button></div></article>)}{resolvedPage && <div className="actions" aria-label="Handled decision pagination"><button type="button" className="secondary" disabled={resolvedPage.page.previousOffset === null} onClick={() => setPagination({ runId: run.runId, offset, resolvedOffset: resolvedPage.page.previousOffset ?? 0 })}>Previous</button><button type="button" className="secondary" disabled={resolvedPage.page.nextOffset === null} onClick={() => setPagination({ runId: run.runId, offset, resolvedOffset: resolvedPage.page.nextOffset ?? resolvedOffset })}>Next</button></div>}</details>}
    <div className="actions"><button className="secondary" onClick={onBack}>Back to results</button>{run.conflictSummary.unresolved === 0 ? <button className="primary" onClick={onContinue}>Continue to Export</button> : <p role="status">Finish merge rules before exporting reconciled data.</p>}</div>
  </section>;
}

function EmptyResolutionState({ title, description, action, onAction, onBack, onContinue }: { title: string; description: string; action?: string; onAction?: () => void; onBack: () => void; onContinue?: () => void }) {
  return <section aria-labelledby="resolution-title" className="survivorship-workspace"><p className="eyebrow">Step 4 · Merge values</p><h1 id="resolution-title">Choose merge rules.</h1><section className="resolution-empty-state" aria-labelledby="resolution-state-title"><span aria-hidden="true">—</span><div><h2 id="resolution-state-title">{title}</h2><p>{description}</p></div></section><div className="actions"><button className="secondary" onClick={onBack}>Back to results</button>{action && onAction && <button className="primary" onClick={onAction}>{action}</button>}{onContinue && <button className="primary" onClick={onContinue}>Continue to Export</button>}</div></section>;
}
