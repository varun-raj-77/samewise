import {
  MappingSuggestionResponseSchema,
  BatchIdentityDecisionResponseSchema,
  RECONCILIATION_EXPORT_VERSION,
  RUN_MANIFEST_VERSION,
  RunSummarySchema,
  TRUSTED_EXPORT_VERSION,
  type ManualMapping,
  type MappingSuggestionResponse,
  type SemanticMappingProposal,
  type RunSummary,
} from "@samewise/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ReviewWorkspace } from "./ReviewWorkspace.js";
import { ResultsWorkspace } from "./ResultsWorkspace.js";
import { SurvivorshipWorkspace } from "./SurvivorshipWorkspace.js";
import { EvaluationWorkspace } from "./EvaluationWorkspace.js";
import { ExportVerifierWorkspace } from "./ExportVerifierWorkspace.js";
import { validateMappingSaveAcknowledgement } from "./mapping-save-ack.js";
import { validateSemanticProposalScope } from "./semantic-proposal-scope.js";
import { verifyAcceptedMappingAcknowledgement } from "./semantic-accept-ack.js";
import { validateMatchResultAcknowledgement } from "./match-result-ack.js";
import { validateReviewMutationAcknowledgement } from "./review-mutation-ack.js";
import "./survivorship-workspace.css";

type Screen = "upload" | "profile" | "mapping" | "results" | "review" | "resolution" | "export" | "evaluation";
const SAMPLE_A_URL = "/samples/samewise_sample_vendors_a.csv";
const SAMPLE_B_URL = "/samples/samewise_sample_vendors_b.csv";
const SAMPLE_A_FILENAME = "samewise_sample_vendors_a.csv";
const SAMPLE_B_FILENAME = "samewise_sample_vendors_b.csv";
const SAMPLE_LOAD_ERROR = "Sample data couldn't be loaded. You can try again, download the sample files, or choose your own CSVs.";
const MAX_CSV_UPLOAD_BYTES = 2 * 1024 * 1024; // Mirrors the API's per-file 2 MiB limit.
const STEPS: { id: Screen; label: string; screens: Screen[] }[] = [
  { id: "upload", label: "Upload", screens: ["upload", "profile"] },
  { id: "mapping", label: "Match setup", screens: ["mapping"] },
  { id: "review", label: "Review matches", screens: ["results", "review"] },
  { id: "resolution", label: "Merge values", screens: ["resolution"] },
  { id: "export", label: "Export", screens: ["export"] },
];

interface AppProps { initialRun?: RunSummary; initialScreen?: Screen }

async function parseRun(response: Response): Promise<RunSummary> {
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(payload?.error?.message ?? "Samewise could not complete that request.");
  }
  return RunSummarySchema.parse(await response.json());
}

function mappingDraftKey(mappings: ManualMapping[]): string {
  return JSON.stringify(mappings.map((mapping) => [
    mapping.mappingId, mapping.label, mapping.aColumn, mapping.bColumn, mapping.normalizer,
    mapping.useForMatching, mapping.includeInMerge, mapping.semanticFamily ?? null,
  ]));
}

async function recoverCompletedMatch(saved: RunSummary): Promise<RunSummary> {
  // The mapping acknowledgement must show that any old match was cleared.
  // A readback proves completion only on the exact immutable inputs and plan.
  if (saved.stage === "mapping" && saved.summary === null && saved.mappings.some((mapping) => mapping.useForMatching)) {
    try {
      const observed = await parseRun(await fetch(`/api/runs/${encodeURIComponent(saved.runId)}`, { cache: "no-store" }));
      const sameSources = (["A", "B"] as const).every((side) => {
        const expected = saved.datasets[side];
        const actual = observed.datasets[side];
        return expected && actual && actual.datasetId === expected.datasetId && actual.sha256 === expected.sha256;
      });
      if (observed.runId === saved.runId
        && ["results", "review", "resolution", "export"].includes(observed.stage)
        && observed.summary && observed.matcherVersion && observed.matcherProvenance?.matcherVersion === observed.matcherVersion
        && sameSources && observed.mappingVersion === saved.mappingVersion
        // Both values are schema-parsed; compare the ordered field plan exactly.
        && JSON.stringify(observed.mappings) === JSON.stringify(saved.mappings)) {
        return observed;
      }
    } catch { /* Keep the acknowledged mapping state and report uncertain completion. */ }
  }
  throw new Error("Mapping setup was saved, but Samewise could not confirm new results. Refresh this reconciliation before trying again.");
}

async function requestMatchResult(saved: RunSummary): Promise<RunSummary> {
  let response: Response;
  try {
    response = await fetch(`/api/runs/${encodeURIComponent(saved.runId)}/match`, { method: "POST" });
  } catch {
    return recoverCompletedMatch(saved);
  }
  // An explicit error response remains an error; only an interrupted or
  // unreadable acknowledgement calls for a passive readback.
  if (!response.ok) return parseRun(response);
  try {
    return await parseRun(response);
  } catch {
    return recoverCompletedMatch(saved);
  }
}

async function savedSourcePairMatches(run: RunSummary, aFile: File, bFile: File): Promise<boolean> {
  const savedA = run.datasets.A;
  const savedB = run.datasets.B;
  if (!savedA || !savedB || !globalThis.crypto?.subtle) return false;
  try {
    const hashFile = async (file: File) => Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("");
    const [hashA, hashB] = await Promise.all([hashFile(aFile), hashFile(bFile)]);
    return hashA === savedA.sha256 && hashB === savedB.sha256;
  } catch {
    return false;
  }
}

async function parseSuggestionResponse(response: Response, runId: string, run: RunSummary | null): Promise<MappingSuggestionResponse> {
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(payload?.error?.message ?? "AI suggestions unavailable. You can continue mapping columns manually.");
  }
  const result = MappingSuggestionResponseSchema.parse(await response.json());
  if (result.proposal.runId !== runId || !run || run.runId !== runId) {
    throw new Error("The recommendations did not match this reconciliation. Refresh them or continue mapping manually.");
  }
  validateSemanticProposalScope(run, result);
  return result;
}

export function App({ initialRun, initialScreen }: AppProps = {}) {
  const [run, setRun] = useState<RunSummary | null>(initialRun ? RunSummarySchema.parse(initialRun) : null);
  const [screen, setScreen] = useState<Screen>(() => {
    if (initialScreen) return initialScreen;
    const requested = new URLSearchParams(window.location.search).get("screen");
    return requested === "evaluation" || ["upload", "profile", "mapping", "results", "review", "resolution", "export"].includes(requested ?? "") ? requested as Screen : "upload";
  });
  const [fileA, setFileA] = useState<File | null>(null);
  const [fileB, setFileB] = useState<File | null>(null);
  const [draftMappings, setDraftMappings] = useState<ManualMapping[]>(initialRun?.mappings ?? []);
  const [savedMappingKey, setSavedMappingKey] = useState(() => mappingDraftKey(initialRun?.mappings ?? []));
  const currentMappingKey = useMemo(() => mappingDraftKey(draftMappings), [draftMappings]);
  const hasUnsavedMappings = currentMappingKey !== savedMappingKey;
  const [mappingProposal, setMappingProposal] = useState<SemanticMappingProposal | null>(null);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionNotice, setSuggestionNotice] = useState<string | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [busy, setBusy] = useState(!initialRun);
  const [error, setError] = useState<string | null>(null);
  const [confirmNewRun, setConfirmNewRun] = useState(false);
  const [confirmSampleReplacement, setConfirmSampleReplacement] = useState(false);
  const [confirmRematch, setConfirmRematch] = useState(false);
  const [usingSampleData, setUsingSampleData] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const uploadInFlight = useRef(false);
  const sampleInFlight = useRef(false);
  const newRunInFlight = useRef(false);
  const downloadInFlight = useRef(false);
  const matchInFlight = useRef(false);
  const suggestionScope = useRef<symbol | null>(null);
  // Track deliberate draft removals separately from server-accepted suggestions.
  const removedMappingIds = useRef(new Set<string>());
  const serverConfirmedMappings = useRef<ManualMapping[]>(initialRun?.mappings ?? []);
  const exportSnapshotPin = useRef<{ runId: string; sha256: string } | null>(null);
  const newRunButton = useRef<HTMLButtonElement>(null);
  const newRunDialog = useRef<HTMLDialogElement>(null);
  const cancelNewRunButton = useRef<HTMLButtonElement>(null);
  const sampleButton = useRef<HTMLButtonElement>(null);
  const sampleDialog = useRef<HTMLDialogElement>(null);
  const cancelSampleButton = useRef<HTMLButtonElement>(null);
  const matchButton = useRef<HTMLButtonElement>(null);
  const rematchDialog = useRef<HTMLDialogElement>(null);
  const cancelRematchButton = useRef<HTMLButtonElement>(null);
  const mobileMenuButton = useRef<HTMLButtonElement>(null);
  const mobileMenuDialog = useRef<HTMLDialogElement>(null);
  const hasUnuploadedSelections = Boolean((fileA && !run?.datasets.A) || (fileB && !run?.datasets.B));
  // A selected CSV exists only in this browser until upload succeeds.
  const hasUnsavedLocalWork = hasUnsavedMappings || hasUnuploadedSelections;
  const adoptConfirmedMappings = useCallback((mappings: ManualMapping[]) => {
    serverConfirmedMappings.current = mappings;
    setSavedMappingKey(mappingDraftKey(mappings));
  }, []);

  useEffect(() => {
    if (!hasUnsavedLocalWork) return;
    function warnOnLeave(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warnOnLeave);
    return () => window.removeEventListener("beforeunload", warnOnLeave);
  }, [hasUnsavedLocalWork]);

  useEffect(() => {
    if (initialRun) return;
    let active = true;
    const runId = new URLSearchParams(window.location.search).get("run");
    const request = runId ? fetch(`/api/runs/${encodeURIComponent(runId)}`) : fetch("/api/runs", { method: "POST" });
    void request.then(parseRun)
      .then((loaded) => {
        if (!active) return;
        setRun(loaded);
        setDraftMappings(loaded.mappings);
        adoptConfirmedMappings(loaded.mappings);
        if (!new URLSearchParams(window.location.search).get("screen")) setScreen(loaded.stage);
      })
      .catch(() => { if (active) setError(runId ? "This run is no longer available in the live API process. Start a new run to continue." : "The API is unavailable. Start the Samewise API and try again."); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [initialRun, adoptConfirmedMappings]);

  useEffect(() => {
    if (!run || initialRun) return;
    const url = new URL(window.location.href);
    url.searchParams.set("run", run.runId);
    url.searchParams.set("screen", screen);
    window.history.replaceState(null, "", url);
  }, [initialRun, run, screen]);

  useEffect(() => {
    if (!confirmNewRun || !newRunDialog.current) return;
    if (!newRunDialog.current.open) {
      if (typeof newRunDialog.current.showModal === "function") newRunDialog.current.showModal();
      else newRunDialog.current.setAttribute("open", "");
    }
    cancelNewRunButton.current?.focus();
  }, [confirmNewRun]);

  useEffect(() => {
    if (!confirmSampleReplacement || !sampleDialog.current) return;
    if (!sampleDialog.current.open) {
      if (typeof sampleDialog.current.showModal === "function") sampleDialog.current.showModal();
      else sampleDialog.current.setAttribute("open", "");
    }
    cancelSampleButton.current?.focus();
  }, [confirmSampleReplacement]);

  useEffect(() => {
    const dialog = rematchDialog.current;
    if (!confirmRematch || !dialog) return;
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    cancelRematchButton.current?.focus();
  }, [confirmRematch]);

  useEffect(() => {
    const dialog = mobileMenuDialog.current;
    if (!dialog) return;
    if (mobileMenuOpen && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    } else if (!mobileMenuOpen && dialog.open) {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
    }
  }, [mobileMenuOpen]);

  async function action(work: () => Promise<RunSummary>, next?: Screen) {
    setBusy(true); setError(null);
    try {
      const updated = await work(); setRun(updated); if (next) setScreen(next); return updated;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Samewise could not complete that request."); return null;
    } finally { setBusy(false); }
  }

  async function uploadPair(aFile: File, bFile: File, samplePair = false) {
    if (!run || uploadInFlight.current) return;
    if (run.datasets.A || run.datasets.B) { setError("Source files are already saved for this run. Start a new reconciliation to use different files."); return; }
    if (![aFile, bFile].every((file) => file.name.toLowerCase().endsWith(".csv"))) { setError("Both source files must be CSV files."); return; }
    // Validate the entire pair before accepting A; source files become immutable after upload.
    const files = [{ side: "A", file: aFile }, { side: "B", file: bFile }] as const;
    const empty = files.find(({ file }) => file.size === 0);
    if (empty) { setError(`Dataset ${empty.side} is empty. Choose a non-empty CSV.`); return; }
    const oversized = files.find(({ file }) => file.size > MAX_CSV_UPLOAD_BYTES);
    if (oversized) { setError(`Dataset ${oversized.side} exceeds the 2 MiB file limit. Choose a smaller CSV.`); return; }
    uploadInFlight.current = true;
    setBusy(true); setError(null);
    let latestAuthoritativeRun = run;
    try {
      const first = await parseRun(await fetch(`/api/runs/${run.runId}/datasets/A`, { method: "POST", headers: { "Content-Type": "text/csv", "X-File-Name": encodeURIComponent(aFile.name) }, body: aFile }));
      latestAuthoritativeRun = first;
      setRun(first);
      const completed = await parseRun(await fetch(`/api/runs/${first.runId}/datasets/B`, { method: "POST", headers: { "Content-Type": "text/csv", "X-File-Name": encodeURIComponent(bFile.name) }, body: bFile }));
      setRun(completed); setUsingSampleData(samplePair); setScreen("profile");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Samewise could not complete that request.";
      try {
        const synchronized = await parseRun(await fetch(`/api/runs/${encodeURIComponent(run.runId)}`));
        if (synchronized.runId !== run.runId) throw new Error("Upload recovery returned a different run.");
        latestAuthoritativeRun = synchronized;
        setRun(synchronized);
      } catch {
        setRun(latestAuthoritativeRun);
      }
      const recovered = latestAuthoritativeRun;
      if (recovered.datasets.A && recovered.datasets.B) {
        setDraftMappings(recovered.mappings);
        adoptConfirmedMappings(recovered.mappings);
        // Both slots can be filled even if our second response was lost, or
        // a different browser tab saved its own bytes first. Do not conflate them.
        if (await savedSourcePairMatches(recovered, aFile, bFile)) {
          setUsingSampleData(samplePair);
          setError(null);
          setScreen(recovered.stage === "upload" ? "profile" : recovered.stage);
        } else {
          setUsingSampleData(false);
          setError("Both datasets are already saved for this run but could not be verified against the selected files. Inspect the saved datasets or start a new reconciliation.");
          setScreen("upload");
        }
        return;
      }
      setUsingSampleData(false);
      setError(latestAuthoritativeRun.datasets.A || latestAuthoritativeRun.datasets.B
        ? `The source pair could not be completed. ${message} The saved dataset remains locked. Choose a corrected CSV for the missing dataset below, or start a new reconciliation.`
        : message);
      setScreen("upload");
    } finally {
      uploadInFlight.current = false;
      setBusy(false);
    }
  }

  async function uploadMissingSource(side: "A" | "B") {
    if (!run || uploadInFlight.current) return;
    const savedSide = side === "A" ? "B" : "A";
    if (!run.datasets[savedSide] || run.datasets[side]) {
      setError("The saved source cannot be replaced in this run. Start a new reconciliation to use different files.");
      return;
    }
    const file = side === "A" ? fileA : fileB;
    if (!file) { setError(`Choose a CSV file for Dataset ${side}.`); return; }
    if (!file.name.toLowerCase().endsWith(".csv")) { setError(`Dataset ${side} must be a CSV file.`); return; }
    if (file.size === 0) { setError(`Dataset ${side} is empty. Choose a non-empty CSV.`); return; }
    if (file.size > MAX_CSV_UPLOAD_BYTES) { setError(`Dataset ${side} exceeds the 2 MiB file limit. Choose a smaller CSV.`); return; }

    uploadInFlight.current = true;
    setBusy(true); setError(null);
    let latestAuthoritativeRun = run;
    try {
      const completed = await parseRun(await fetch(`/api/runs/${run.runId}/datasets/${side}`, {
        method: "POST", headers: { "Content-Type": "text/csv", "X-File-Name": encodeURIComponent(file.name) }, body: file,
      }));
      latestAuthoritativeRun = completed;
      setRun(completed); setUsingSampleData(false); setScreen("profile");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Samewise could not complete that request.";
      try {
        latestAuthoritativeRun = await parseRun(await fetch(`/api/runs/${run.runId}`));
        setRun(latestAuthoritativeRun);
      } catch {
        setRun(latestAuthoritativeRun);
      }
      setUsingSampleData(false);
      if (latestAuthoritativeRun.datasets.A && latestAuthoritativeRun.datasets.B) {
        setError(null);
        setScreen("profile");
      } else {
        setError(`Dataset ${side} could not be uploaded. ${message} The saved source remains unchanged; retry Dataset ${side} or start a new reconciliation.`);
        setScreen("upload");
      }
    } finally {
      uploadInFlight.current = false;
      setBusy(false);
    }
  }

  async function upload() {
    if (!fileA || !fileB) { setError("Choose one CSV file for Dataset A and one for Dataset B."); return; }
    await uploadPair(fileA, fileB, false);
  }

  function requestSampleData() {
    if (sampleInFlight.current || busy) return;
    if (fileA || fileB) setConfirmSampleReplacement(true);
    else void useSampleData();
  }

  function cancelSampleReplacement() {
    setConfirmSampleReplacement(false);
    queueMicrotask(() => sampleButton.current?.focus());
  }

  async function useSampleData() {
    if (!run || run.datasets.A || run.datasets.B || sampleInFlight.current || uploadInFlight.current) return;
    setConfirmSampleReplacement(false);
    sampleInFlight.current = true;
    setBusy(true); setError(null);
    try {
      const [responseA, responseB] = await Promise.all([fetch(SAMPLE_A_URL), fetch(SAMPLE_B_URL)]);
      const [bytesA, bytesB] = await Promise.all([readSampleCsv(responseA), readSampleCsv(responseB)]);
      const sampleA = new File([bytesA], SAMPLE_A_FILENAME, { type: "text/csv" });
      const sampleB = new File([bytesB], SAMPLE_B_FILENAME, { type: "text/csv" });
      setFileA(sampleA); setFileB(sampleB); setUsingSampleData(false);
      await uploadPair(sampleA, sampleB, true);
    } catch {
      setError(SAMPLE_LOAD_ERROR);
    } finally {
      sampleInFlight.current = false;
      if (!uploadInFlight.current) setBusy(false);
    }
  }

  function requestNewReconciliation() {
    if (busy || uploadInFlight.current || sampleInFlight.current || newRunInFlight.current) return;
    if ((run && hasMeaningfulWork(run)) || hasUnuploadedSelections || hasUnsavedMappings) setConfirmNewRun(true);
    else void startNewReconciliation();
  }

  function cancelNewReconciliation() {
    setConfirmNewRun(false);
    queueMicrotask(() => newRunButton.current?.focus());
  }

  async function startNewReconciliation() {
    if (busy || uploadInFlight.current || sampleInFlight.current || newRunInFlight.current) return;
    newRunInFlight.current = true;
    setConfirmNewRun(false); setBusy(true); setError(null);
    try {
      const freshRun = await parseRun(await fetch("/api/runs", { method: "POST" }));
      suggestionScope.current = null;
      setSuggestionsLoading(false);
      setRun(freshRun); setFileA(null); setFileB(null); setDraftMappings([]);
      removedMappingIds.current.clear(); adoptConfirmedMappings([]);
      setMappingProposal(null); setSuggestionNotice(null); setSelectedCandidateId(null);
      setUsingSampleData(false); setConfirmSampleReplacement(false);
      setScreen("upload");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "A new reconciliation could not be created.");
    } finally {
      newRunInFlight.current = false;
      setBusy(false);
    }
  }

  function addMapping() {
    if (!run?.datasets.A || !run.datasets.B) return;
    const aColumn = run.datasets.A.columns.find((column) => !draftMappings.some((mapping) => mapping.aColumn === column.name))?.name ?? run.datasets.A.columns[0]?.name;
    const bColumn = run.datasets.B.columns.find((column) => !draftMappings.some((mapping) => mapping.bColumn === column.name))?.name ?? run.datasets.B.columns[0]?.name;
    if (!aColumn || !bColumn) return;
    setDraftMappings([...draftMappings, { mappingId: `mapping-${crypto.randomUUID()}`, label: aColumn.replaceAll("_", " "), aColumn, bColumn, useForMatching: true, includeInMerge: true, normalizer: "text", semanticFamily: "unknown" }]);
  }

  async function withSuggestionScope(
    work: (runId: string, isCurrent: () => boolean) => Promise<void>,
    fallback: string,
  ) {
    if (!run || busy || newRunInFlight.current || suggestionScope.current !== null) return;
    const scope = Symbol();
    suggestionScope.current = scope;
    const isCurrent = () => suggestionScope.current === scope;
    setSuggestionsLoading(true); setSuggestionNotice(null);
    try {
      await work(run.runId, isCurrent);
    } catch (caught) {
      if (isCurrent()) setSuggestionNotice(caught instanceof Error ? caught.message : fallback);
    } finally {
      if (isCurrent()) {
        suggestionScope.current = null;
        setSuggestionsLoading(false);
      }
    }
  }

  async function requestSuggestions() {
    await withSuggestionScope(async (runId, isCurrent) => {
      const response = await parseSuggestionResponse(
        await fetch(`/api/runs/${encodeURIComponent(runId)}/mapping-suggestions`, { method: "POST" }),
        runId, run,
      );
      if (!isCurrent()) return;
      setMappingProposal(response.proposal);
      adoptConfirmedMappings(response.confirmedMappings);
      setDraftMappings((current) => mergeConfirmedMappings(current, response.confirmedMappings, removedMappingIds.current));
    }, "AI suggestions unavailable. You can continue mapping columns manually.");
  }

  async function useRecommendedSetup() {
    if (!mappingProposal) return;
    await withSuggestionScope(async (runId, isCurrent) => {
      let applied = 0;
      let acknowledgedProposal = mappingProposal;
      for (const suggestion of mappingProposal.suggestions.filter((item) => item.status === "pending")) {
        if (!isCurrent() || newRunInFlight.current) return;
        // A prior PATCH may have committed even if its response was lost.
        if (serverConfirmedMappings.current.some((mapping) =>
          mapping.aColumn === suggestion.leftColumn && mapping.bColumn === suggestion.rightColumn)) continue;
        const latest = await parseSuggestionResponse(await fetch(
          `/api/runs/${encodeURIComponent(runId)}/mapping-suggestions/${encodeURIComponent(suggestion.suggestionId)}`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision: "accept" }),
          },
        ), runId, run);
        if (!isCurrent()) return;
        verifyAcceptedMappingAcknowledgement(
          acknowledgedProposal,
          serverConfirmedMappings.current,
          latest,
          suggestion.suggestionId,
        );
        acknowledgedProposal = latest.proposal;
        adoptConfirmedMappings(latest.confirmedMappings);
        setMappingProposal(latest.proposal);
        setDraftMappings((current) => mergeConfirmedMappings(current, latest.confirmedMappings, removedMappingIds.current));
        applied += 1;
      }
      setSuggestionNotice(applied
        ? "Recommended setup added without replacing manual mappings. Inspect or adjust before matching."
        : "Existing confirmed mappings are already available. Your manual mappings were preserved.");
    }, "The recommended setup could not be applied. Manual setup remains available.");
  }

  function requestMatch() {
    if (!run || busy || suggestionScope.current !== null || matchInFlight.current) return;
    if (run.summary) setConfirmRematch(true);
    else void saveAndRun();
  }

  function cancelRematch() {
    setConfirmRematch(false);
    queueMicrotask(() => matchButton.current?.focus());
  }

  async function saveAndRun() {
    if (!run || busy || suggestionScope.current !== null || matchInFlight.current) return;
    if (!draftMappings.some((mapping) => mapping.useForMatching)) { setError("Choose at least one field Samewise can use to look for the same record."); return; }
    matchInFlight.current = true;
    setConfirmRematch(false);
    const runId = encodeURIComponent(run.runId);
    // Freeze the exact plan being submitted. A newer local edit must not
    // silently become part of the acknowledged plan during an async save.
    const submittedMappings = draftMappings.map((mapping) => ({ ...mapping }));
    const submittedMappingKey = mappingDraftKey(submittedMappings);
    try {
      await action(async () => {
        const mapped = await parseRun(await fetch(`/api/runs/${runId}/mappings`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mappings: submittedMappings }) }));
        validateMappingSaveAcknowledgement(run, mapped, submittedMappings);
        // A successful mapping replacement has already cleared the old result,
        // even if the following match request fails.
        setRun(mapped);
        adoptConfirmedMappings(mapped.mappings);
        // Normalize only the draft that was actually sent. Typing while the
        // acknowledgement is pending must keep the newer draft unsaved.
        setDraftMappings((current) => mappingDraftKey(current) === submittedMappingKey ? mapped.mappings : current);
        const result = await requestMatchResult(mapped);
        validateMatchResultAcknowledgement(mapped, result);
        return result;
      }, "results");
    } finally {
      matchInFlight.current = false;
    }
  }

  // A 409 means another action may have changed the run. Reload the
  // authoritative projection but never silently retry a human decision.
  async function parseReviewMutation(response: Response): Promise<RunSummary> {
    const expected = run;
    if (!expected) throw new Error("Review has no active reconciliation.");
    if (response.status === 409) {
      try {
        const fresh = await parseRun(await fetch(`/api/runs/${encodeURIComponent(expected.runId)}`));
        validateReviewMutationAcknowledgement(expected, fresh);
        setRun(fresh);
      } catch {
        // Keep the original conflict. Never adopt foreign or rematched evidence.
      }
    }
    const acknowledged = await parseRun(response);
    validateReviewMutationAcknowledgement(expected, acknowledged);
    return acknowledged;
  }

  function review(candidateId: string) { setSelectedCandidateId(candidateId); setScreen("review"); }
  async function decide(candidateId: string, decision: "same_entity" | "different_entity") {
    if (!run) return null;
    return action(() => fetch(`/api/runs/${run.runId}/candidates/${encodeURIComponent(candidateId)}/decisions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision }) }).then(parseReviewMutation));
  }
  async function setDeferred(aRowId: string, deferred: boolean) {
    if (!run) return null;
    return action(() => fetch(`/api/runs/${run.runId}/review-items/${encodeURIComponent(aRowId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deferred }) }).then(parseReviewMutation));
  }
  async function undoReview() {
    if (!run) return null;
    return action(() => fetch(`/api/runs/${run.runId}/review-undo`, { method: "POST" }).then(parseReviewMutation));
  }
  async function batchDecide(groupId: string, decision: "same_entity" | "different_entity") {
    if (!run) return null;
    return action(async () => {
      const response = await fetch(`/api/runs/${run.runId}/review-groups/${encodeURIComponent(groupId)}/decisions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, confirmed: true }) });
      if (response.status === 409) {
        try {
          const fresh = await parseRun(await fetch(`/api/runs/${encodeURIComponent(run.runId)}`));
          validateReviewMutationAcknowledgement(run, fresh);
          setRun(fresh);
        } catch { /* Preserve the original conflict and avoid foreign readbacks. */ }
      }
      if (!response.ok) { const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null; throw new Error(payload?.error?.message ?? "The batch decision could not be applied."); }
      const acknowledged = BatchIdentityDecisionResponseSchema.parse(await response.json()).run;
      validateReviewMutationAcknowledgement(run, acknowledged);
      return acknowledged;
    });
  }
  async function downloadExport(kind: "reconciliation" | "trusted" | "manifest") {
    if (!run || downloadInFlight.current) return;
    downloadInFlight.current = true;
    setBusy(true); setError(null);
    try {
      const endpoint = kind === "trusted" ? "trusted-export" : kind === "manifest" ? "manifest" : "export";
      const previousPin = exportSnapshotPin.current?.runId === run.runId ? exportSnapshotPin.current.sha256 : null;
      const expected = previousPin ? `?expectedSnapshot=${previousPin}` : "";
      const response = await fetch(`/api/runs/${run.runId}/${endpoint}${expected}`);
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
        if (response.status === 409 && payload?.error?.code === "stale_export_snapshot") {
          exportSnapshotPin.current = null;
          throw new Error("This run changed since an earlier export. Download all report files again so they describe the same run state.");
        }
        throw new Error(payload?.error?.message ?? "Export could not be created.");
      }
      const responsePin = response.headers.get("X-Samewise-Export-Snapshot");
      if (responsePin !== null && !/^[a-f0-9]{64}$/.test(responsePin)) {
        throw new Error("The export server returned an invalid snapshot identifier.");
      }
      // Never mix previously pinned files with an unpinned or different response.
      // Older API deployments omit this header and retain legacy one-file behavior.
      if (previousPin && responsePin !== previousPin) {
        exportSnapshotPin.current = null;
        throw new Error("Export snapshot verification is unavailable or has changed. Download all report files again.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const fallback = kind === "trusted" ? `samewise-${run.runId}-trusted-merged.csv` : kind === "manifest" ? `samewise-${run.runId}-manifest.json` : `samewise-${run.runId}-reconciliation.csv`;
      const headerFilename = /filename="([A-Za-z0-9._-]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
      try {
        link.href = url;
        link.download = headerFilename ?? fallback;
        link.click();
        if (responsePin) exportSnapshotPin.current = { runId: run.runId, sha256: responsePin };
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Export could not be created."); }
    finally { downloadInFlight.current = false; setBusy(false); }
  }

  const currentStepIndex = Math.max(0, STEPS.findIndex((item) => item.screens.includes(screen)));
  const reviewComplete = Boolean(run?.summary && run.reviewProgress.remaining === 0 && run.reviewProgress.deferred === 0);
  const mergeComplete = reviewComplete && Boolean(run?.trustedExportReadiness.ready);
  const auditAvailable = Boolean(run?.summary);
  const currentStep = STEPS[currentStepIndex] ?? STEPS[0]!;
  const currentStepLabel = screen === "export" && auditAvailable && !mergeComplete ? "Audit files" : currentStep.label;
  const stepState = (step: (typeof STEPS)[number], index: number) => {
    if (step.id === "export") {
      if (auditAvailable && screen === "export") return "active";
      if (mergeComplete) return "next";
      return auditAvailable ? "audit" : "upcoming";
    }
    if (step.id === "review" && reviewComplete) return "complete";
    if (step.id === "resolution") {
      if (mergeComplete) return "complete";
      if (!reviewComplete) return "upcoming";
      if (screen !== "resolution") return "next";
    }
    return step.screens.includes(screen) ? "active" : index < currentStepIndex ? "complete" : "upcoming";
  };
  const stepStatusLabel = { active: "Current step", complete: "Completed", next: "Ready",
    audit: "Audit files available", upcoming: "Not yet available" };
  const canOpenStep = (step: (typeof STEPS)[number]) =>
    step.id === "upload"
    || (step.id === "mapping" && Boolean(run?.datasets.A && run.datasets.B))
    || ((step.id === "review" || step.id === "export") && auditAvailable)
    || (step.id === "resolution" && reviewComplete);
  const navigateFromMobileMenu = (next: Screen) => { setMobileMenuOpen(false); setScreen(next); };
  const closeMobileMenu = () => { setMobileMenuOpen(false); queueMicrotask(() => mobileMenuButton.current?.focus()); };

  return <div className="app-shell">
    <aside className="app-sidebar">
      <div className="brand"><span className="mark">S</span><strong>Samewise</strong></div>
      <nav className="app-navigation" aria-label="Samewise navigation">
        <div className="product-nav">
          <button aria-current={screen !== "evaluation" ? "page" : undefined} onClick={() => setScreen(run?.stage ?? "upload")}><span aria-hidden="true">R</span>Reconciliation</button>
          <button ref={newRunButton} className="new-reconciliation" onClick={requestNewReconciliation} disabled={busy}><span aria-hidden="true">+</span>New reconciliation</button>
          <details className="advanced-nav"><summary>Advanced</summary><button aria-current={screen === "evaluation" ? "page" : undefined} onClick={() => setScreen("evaluation")}><span aria-hidden="true">Q</span>Matching quality</button></details>
        </div>
        {screen !== "evaluation" && <div className="run-navigation"><p>Your reconciliation</p><ol>{STEPS.map((step, index) => { const state = stepState(step, index); return <li key={step.id} className={state} aria-current={step.screens.includes(screen) ? "step" : undefined}><span aria-hidden="true">{state === "complete" ? "✓" : index + 1}</span>{step.label}</li>; })}</ol></div>}
      </nav>
    </aside>
    <header className="mobile-header">
      <div className="mobile-topbar"><div className="brand"><span className="mark">S</span><strong>Samewise</strong></div><button ref={mobileMenuButton} type="button" className="mobile-menu-button" aria-haspopup="dialog" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(true)}>Menu</button></div>
      <div className="mobile-progress" aria-label={screen === "evaluation" ? "Advanced, Matching quality" : `Step ${currentStepIndex + 1} of ${STEPS.length}, ${currentStepLabel}`}><small>{screen === "evaluation" ? "Advanced" : `Step ${currentStepIndex + 1} of ${STEPS.length}`}</small><strong>{screen === "evaluation" ? "Matching quality" : currentStepLabel}</strong></div>
    </header>
    <main className={screen === "evaluation" ? "workspace evaluation-layout" : "workspace"}>
      <section className={screen === "review" ? "content review-content" : "content"}>
        {error && <div className="error-banner" role="alert">{error}</div>}{busy && <div className="busy" aria-live="polite">Working…</div>}
        {screen === "upload" && <section className="upload-screen" aria-labelledby="upload-title"><header className="page-heading"><h1 id="upload-title">Upload datasets</h1><p>Connect two sources that may describe the same entities.</p></header><div className="upload-privacy-notice" role="note" aria-label="Public demo data notice"><span aria-hidden="true">!</span><p><strong>Public demo — use non-sensitive CSVs.</strong> Uploaded records are processed on Samewise's server. This demo has no sign-in or guaranteed deletion schedule; avoid personal, confidential, or regulated data. Try the synthetic sample if you're exploring.</p></div>{run && (run.datasets.A || run.datasets.B) ? <section className="locked-sources" aria-labelledby="locked-sources-title"><h2 id="locked-sources-title">Source files are locked for this run</h2><p>Uploaded sources remain immutable. Start a new reconciliation to use different files; this run will remain unchanged.</p>{(!run.datasets.A || !run.datasets.B) && <div className="partial-source-recovery" aria-label="Finish source pair"><p role="status">Dataset {run.datasets.A ? "A" : "B"} is saved as <strong>{run.datasets.A?.originalFilename ?? run.datasets.B?.originalFilename}</strong>. Upload only the missing dataset to finish this reconciliation.</p>{!run.datasets.A && <><FilePicker key={`${run.runId}-recovery-A`} side="A" file={fileA} onChange={(file) => { setFileA(file); setUsingSampleData(false); setError(null); }} /><button className="primary" onClick={() => void uploadMissingSource("A")} disabled={busy}>Upload remaining Dataset A</button></>}{!run.datasets.B && <><FilePicker key={`${run.runId}-recovery-B`} side="B" file={fileB} onChange={(file) => { setFileB(file); setUsingSampleData(false); setError(null); }} /><button className="primary" onClick={() => void uploadMissingSource("B")} disabled={busy}>Upload remaining Dataset B</button></>}</div>}<div className="actions">{run.datasets.A && run.datasets.B && <button type="button" className="secondary" disabled={busy} onClick={() => { setError(null); setScreen("profile"); }}>Inspect saved datasets</button>}<button className="primary" onClick={requestNewReconciliation} disabled={busy}>New reconciliation</button></div></section> : <><section className="source-pair-panel" aria-label="Source pair"><header><div><span className="panel-kicker">Source pair</span><h2>Choose the datasets to reconcile</h2></div><span className="panel-meta">2 CSV files</span></header><div className="source-pair"><FilePicker key={`${run?.runId ?? "new"}-A`} side="A" file={fileA} onChange={(file) => { setFileA(file); setUsingSampleData(false); setError(null); }} /><div className="pair-relationship" aria-hidden="true"><span>→</span><small>paired with</small></div><FilePicker key={`${run?.runId ?? "new"}-B`} side="B" file={fileB} onChange={(file) => { setFileB(file); setUsingSampleData(false); setError(null); }} /></div><footer><p><strong>Original files remain unchanged.</strong><span>CSV · up to 2 MiB each</span></p><button className="primary" onClick={() => void upload()} disabled={busy}>Upload & profile <span aria-hidden="true">→</span></button></footer></section><section className="sample-data-callout" aria-labelledby="sample-data-title"><div><h2 id="sample-data-title">No data handy?</h2><p>Try Samewise with two small synthetic vendor datasets containing missing values, formatting differences, and a few uncertain matches.</p></div><div className="sample-data-actions"><button ref={sampleButton} className="secondary" onClick={requestSampleData} disabled={busy} aria-label="Try sample data">Try sample data</button><span>Want to inspect them first?</span><a href={SAMPLE_A_URL} download={SAMPLE_A_FILENAME} aria-label="Download sample Dataset A CSV">Download Dataset A</a><a href={SAMPLE_B_URL} download={SAMPLE_B_FILENAME} aria-label="Download sample Dataset B CSV">Download Dataset B</a></div></section></>}<ExportVerifierWorkspace /></section>}
        {screen === "profile" && run?.datasets.A && run.datasets.B && <section aria-labelledby="profile-title"><p className="eyebrow">File details</p><h1 id="profile-title">Your files are ready.</h1>{usingSampleData && <div className="sample-data-notice" role="status">Using synthetic sample data.</div>}<p className="lede">Review the bounded file profile, then set up how corresponding fields should be used.</p><div className="profile-grid"><ProfileCard profile={run.datasets.A} /><ProfileCard profile={run.datasets.B} /></div><button className="primary" onClick={() => setScreen("mapping")}>Set up matching</button></section>}
        {screen === "mapping" && run?.datasets.A && run.datasets.B && <section aria-labelledby="mapping-title">
          <p className="eyebrow">Step 2 · Match setup</p>
          <h1 id="mapping-title">Set up matching.</h1>
          <p className="lede">Choose which corresponding fields help find the same record and which business values belong in the reconciled result. A field can do both.</p>
          <div className="ai-mapping-panel">
            <header><div><small>Optional assistant</small><h2>{mappingProposal ? `Samewise found ${mappingProposal.suggestions.length} corresponding fields.` : "Find corresponding fields"}</h2></div><button className="secondary" onClick={() => void requestSuggestions()} disabled={busy || suggestionsLoading}>{mappingProposal ? "Refresh recommendations" : "Get recommended setup"}</button></header>
            {suggestionsLoading && <p className="ai-loading" aria-live="polite">Reviewing schema metadata…</p>}
            {suggestionNotice && <div className="mapping-notice" role="status">{suggestionNotice}</div>}
            {mappingProposal && <>
              <p className="proposal-note">Recommendations use bounded profile metadata only. They do not inspect rows or decide identity.</p>
              <div className="setup-table-wrap"><table className="setup-table"><thead><tr><th>Field correspondence</th><th>Use to match</th><th>Keep in result</th><th>Recommendation</th></tr></thead><tbody>{mappingProposal.suggestions.map((suggestion) => <tr key={suggestion.suggestionId}><td data-label="Field correspondence"><strong>{suggestion.leftColumn}</strong><span> ↔ </span><strong>{suggestion.rightColumn}</strong><small>{suggestion.reason}</small></td><td data-label="Use to match">{suggestion.useForMatching ? "✓" : "—"}</td><td data-label="Keep in result">{suggestion.includeInMerge ? "✓" : "—"}</td><td data-label="Recommendation">{suggestion.sourceSpecific ? "Source-specific / metadata" : suggestion.relation.replaceAll("_", " ")}</td></tr>)}</tbody></table></div>
              {mappingProposal.suggestions.some((item) => item.status === "pending") && <button className="primary recommended-setup" onClick={() => void useRecommendedSetup()} disabled={busy || suggestionsLoading}>Use recommended setup</button>}
              <p className="proposal-note">Model {mappingProposal.provenance.model} · {mappingProposal.provenance.promptVersion}. Recommendations stay inactive until you confirm them.</p>
            </>}
          </div>
          <details className="advanced-setup" open={!mappingProposal}>
            <summary>Advanced setup</summary>
            <p>Pair columns manually, override recommendations, or continue here when AI is unavailable.</p>
            <div className="mapping-list">{draftMappings.map((mapping, index) => <MappingRow key={mapping.mappingId} mapping={mapping} aColumns={run.datasets.A!.columns.map((column) => column.name)} bColumns={run.datasets.B!.columns.map((column) => column.name)} onChange={(next) => setDraftMappings(draftMappings.map((item, itemIndex) => itemIndex === index ? next : item))} onRemove={() => { removedMappingIds.current.add(mapping.mappingId); setDraftMappings(draftMappings.filter((_, itemIndex) => itemIndex !== index)); }} />)}</div>
            <button className="secondary" onClick={addMapping}>+ Add manual mapping</button>
          </details>
          <MatchingSafetyGuidance mappings={draftMappings} run={run} />
          <div aria-live="polite">{hasUnsavedMappings && <p className="mapping-notice">
            <strong>Unsaved match setup</strong>. Review your field changes, then confirm the setup to save them.
          </p>}</div>
          <div className="actions"><button ref={matchButton} className="primary" onClick={requestMatch} disabled={busy || suggestionsLoading || !draftMappings.some((mapping) => mapping.useForMatching)}>Confirm setup & run matching</button></div>
        </section>}
        {screen === "results" && run?.summary && <ResultsWorkspace run={run} onReview={review} onResolution={() => setScreen("resolution")} onOpenReview={() => setScreen("review")} onExport={() => setScreen("export")} />}
        {screen === "review" && run && <ReviewWorkspace run={run} initialCandidateId={selectedCandidateId} busy={busy} onDecision={decide} onBatchDecision={batchDecide} onDefer={setDeferred} onUndo={undoReview} onGoResolution={() => setScreen("resolution")} />}
        {screen === "resolution" && run && <SurvivorshipWorkspace run={run} busy={busy} onRun={setRun} onBusy={setBusy} onError={setError} onReview={() => setScreen("review")} onBack={() => setScreen("results")} onContinue={() => setScreen("export")} />}
        {screen === "export" && run?.summary && <ExportWorkspace run={run} busy={busy} onDownload={downloadExport} onResults={() => setScreen("results")} onReview={() => setScreen("review")} onResolution={() => setScreen("resolution")} />}
        {screen === "evaluation" && <EvaluationWorkspace runId={run?.runId ?? null} onBack={() => setScreen(run?.summary ? "results" : run?.stage ?? "upload")} />}
      </section>
    </main>
    {confirmNewRun && <dialog ref={newRunDialog} className="new-run-dialog" aria-modal="true" aria-labelledby="new-run-title" aria-describedby="new-run-description" onCancel={(event) => { event.preventDefault(); cancelNewReconciliation(); }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); cancelNewReconciliation(); } }}>
      <h2 id="new-run-title">Start a new reconciliation?</h2>
      <p id="new-run-description">Your current run will remain unchanged.{hasUnuploadedSelections && " Selected CSV files that have not been uploaded will be cleared from this page."}{hasUnsavedMappings && " Unsaved match setup changes on this page will be discarded."}</p>
      <div className="dialog-actions"><button ref={cancelNewRunButton} className="secondary" onClick={cancelNewReconciliation}>Cancel</button><button className="primary" onClick={() => void startNewReconciliation()} disabled={busy}>Start new reconciliation</button></div>
    </dialog>}
    {confirmSampleReplacement && <dialog ref={sampleDialog} className="new-run-dialog" aria-modal="true" aria-labelledby="sample-replacement-title" aria-describedby="sample-replacement-description" onCancel={(event) => { event.preventDefault(); cancelSampleReplacement(); }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); cancelSampleReplacement(); } }}>
      <h2 id="sample-replacement-title">Replace your selected files with the sample datasets?</h2>
      <p id="sample-replacement-description">Your selected files have not been uploaded and will remain unchanged.</p>
      <div className="dialog-actions"><button ref={cancelSampleButton} className="secondary" onClick={cancelSampleReplacement}>Cancel</button><button className="primary" onClick={() => void useSampleData()} disabled={busy}>Use sample data</button></div>
    </dialog>}
    {confirmRematch && <dialog ref={rematchDialog} className="new-run-dialog" aria-modal="true"
      aria-labelledby="rematch-title" aria-describedby="rematch-description"
      onCancel={(event) => { event.preventDefault(); cancelRematch(); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); cancelRematch(); } }}>
      <h2 id="rematch-title">Replace existing match results?</h2>
      <p id="rematch-description">Saving this setup replaces the existing results and clears any recorded review decisions, field resolutions, and merge rules. Original source files stay the same. To keep the current results, cancel or start a new reconciliation.</p>
      <div className="dialog-actions">
        <button ref={cancelRematchButton} className="secondary" onClick={cancelRematch}>Cancel</button>
        <button className="primary" onClick={() => void saveAndRun()} disabled={busy}>Replace results and run matching</button>
      </div>
    </dialog>}
    {mobileMenuOpen && <dialog ref={mobileMenuDialog} className="mobile-menu-drawer" aria-modal="true" aria-label="Samewise menu" onClose={() => setMobileMenuOpen(false)} onCancel={(event) => { event.preventDefault(); closeMobileMenu(); }}>
      <header><div className="brand"><span className="mark">S</span><strong>Samewise</strong></div><button type="button" className="mobile-menu-close" aria-label="Close menu" onClick={closeMobileMenu}>×</button></header>
      <nav aria-label="Mobile Samewise navigation">
        <div className="product-nav">
          <button aria-current={screen !== "evaluation" ? "page" : undefined} onClick={() => navigateFromMobileMenu(run?.stage ?? "upload")}><span aria-hidden="true">R</span>Reconciliation</button>
          <button className="new-reconciliation" onClick={() => { setMobileMenuOpen(false); requestNewReconciliation(); }} disabled={busy}><span aria-hidden="true">+</span>New reconciliation</button>
          <details className="advanced-nav"><summary>Advanced</summary><button aria-current={screen === "evaluation" ? "page" : undefined} onClick={() => navigateFromMobileMenu("evaluation")}><span aria-hidden="true">Q</span>Matching quality</button></details>
        </div>
        {screen !== "evaluation" && <div className="mobile-step-navigation"><p>Your reconciliation</p><ol>{STEPS.map((step, index) => { const state = stepState(step, index); return <li key={step.id} className={state}><button type="button" aria-current={step.screens.includes(screen) ? "step" : undefined} disabled={!canOpenStep(step)} onClick={() => navigateFromMobileMenu(step.id)}><span aria-hidden="true">{state === "complete" ? "✓" : index + 1}</span><span>{step.label}<small>{stepStatusLabel[state]}</small></span></button></li>; })}</ol></div>}
      </nav>
    </dialog>}
  </div>;
}

async function readSampleCsv(response: Response): Promise<ArrayBuffer> {
  if (!response.ok) throw new Error(SAMPLE_LOAD_ERROR);
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0 || bytes.length > 2 * 1024 * 1024) throw new Error(SAMPLE_LOAD_ERROR);
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new Error(SAMPLE_LOAD_ERROR); }
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2 || !lines[0]?.includes(",")) throw new Error(SAMPLE_LOAD_ERROR);
  return buffer;
}

function ExportWorkspace({ run, busy, onDownload, onResults, onReview, onResolution }: {
  run: RunSummary;
  busy: boolean;
  onDownload: (kind: "reconciliation" | "trusted" | "manifest") => Promise<void>;
  onResults: () => void;
  onReview: () => void;
  onResolution: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const trustedReady = run.trustedExportReadiness.ready;
  const comparisonCount = run.mappings.filter((mapping) => mapping.includeInMerge).length;
  const unresolvedIdentity = run.trustedExportReadiness.unresolvedIdentityCount;
  const readiness = unresolvedIdentity > 0
    ? { tone: "blocked", title: "Identity review isn't finished", detail: `${unresolvedIdentity} identity decision${unresolvedIdentity === 1 ? "" : "s"} must be resolved before trusted output is ready.` }
    : run.trustedExportReadiness.unresolvedConflictCount > 0
      ? { tone: "blocked", title: "Field conflicts still need resolution", detail: `${run.trustedExportReadiness.unresolvedConflictCount} comparison-field conflict${run.trustedExportReadiness.unresolvedConflictCount === 1 ? "" : "s"} must be resolved before trusted output is ready.` }
      : !trustedReady
        ? { tone: "blocked", title: "Trusted data is not ready", detail: "Review the blockers below before downloading trusted data." }
        : comparisonCount === 0
          ? { tone: "informational", title: "Identity resolved · no merge fields configured", detail: "Reconciled output is ready for resolved identity and unmatched records, but it contains no merged business fields." }
          : { tone: "ready", title: "Ready to export", detail: "Identity is resolved and every surfaced merge-value difference has an explicit outcome." };
  const trustedLabel = trustedReady ? (comparisonCount === 0 ? "Ready · identity only" : "Ready") : "Blocked";
  const trustedArtifact = <article key="trusted" className="export-artifact primary-export"><div><small>Reconciled data</small><strong>{trustedLabel}</strong><code>{TRUSTED_EXPORT_VERSION}</code><p>{run.trustedExportReadiness.eligibleConfirmedCount} matched {run.trustedExportReadiness.eligibleConfirmedCount === 1 ? "entity" : "entities"} · {run.conflictSummary.humanIdentityDecisions ?? run.reviewProgress.reviewed} human identity {(run.conflictSummary.humanIdentityDecisions ?? run.reviewProgress.reviewed) === 1 ? "decision" : "decisions"} · {run.conflictSummary.resolved - (run.conflictSummary.manualDecisions ?? 0)} {run.conflictSummary.resolved - (run.conflictSummary.manualDecisions ?? 0) === 1 ? "difference" : "differences"} handled by rules · {run.conflictSummary.manualDecisions ?? 0} manual value {(run.conflictSummary.manualDecisions ?? 0) === 1 ? "decision" : "decisions"} · {run.conflictSummary.unresolved} unfinished decisions.</p>{(run.conflictSummary.preservedBoth ?? 0) > 0 && <p>Some fields intentionally preserve both source values.</p>}</div><button className="primary" onClick={() => void onDownload("trusted")} disabled={busy || !trustedReady}>Download reconciled data</button></article>;
  const auditArtifacts = <details key="audit" className="audit-files" open={!trustedReady}><summary>Audit & technical files</summary><article className="export-artifact"><div><small>Reconciliation report</small><strong>Available</strong><code>{RECONCILIATION_EXPORT_VERSION}</code><p>Includes automatic and human match outcomes, deferred work, unmatched records, and resolution state.</p></div><button className="secondary" onClick={() => void onDownload("reconciliation")} disabled={busy}>Download reconciliation report</button></article><article className="export-artifact"><div><small>Provenance manifest</small><strong>Available</strong><code>{RUN_MANIFEST_VERSION}</code><p>Records source fingerprints, mapping and matcher versions, decisions, policies, and hashes.</p></div><button className="secondary" onClick={() => void onDownload("manifest")} disabled={busy}>Download provenance manifest</button></article></details>;

  return <section aria-labelledby="export-title">
    <p className="eyebrow">Step 5 · Export</p><h1 id="export-title" ref={heading} tabIndex={-1}>{trustedReady ? "Download reconciled data." : "Download audit files."}</h1>
    <p className="lede">{trustedReady
      ? "Ready to export means every surfaced reconciliation decision has an explicit outcome. It does not guarantee that every possible real-world match was found."
      : "The report and manifest show this run as it stands and may include unfinished decisions. They are not trusted merged data."}</p>
    <section className={`readiness-status ${readiness.tone}`} role="note" aria-labelledby="readiness-title"><div><small>Current readiness</small><h2 id="readiness-title">{readiness.title}</h2></div><p>{readiness.detail}</p></section>
    <div className="export-run-context"><span><small>Run</small><code>{run.runId}</code></span><span><small>Dataset A</small><code>{run.datasets.A?.sha256.slice(0, 12)}…</code></span><span><small>Dataset B</small><code>{run.datasets.B?.sha256.slice(0, 12)}…</code></span></div>
    <div className="export-artifact-list">
      {trustedReady ? [trustedArtifact, auditArtifacts] : [auditArtifacts, trustedArtifact]}
    </div>
    <ExportVerifierWorkspace />
    {!trustedReady && <div className="warning" role="status"><strong>Trusted export blocked.</strong><ul>{run.trustedExportReadiness.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul></div>}
    <div className="actions">
      {unresolvedIdentity > 0
        ? <button className="secondary" onClick={onReview}>Review identity</button>
        : run.trustedExportReadiness.unresolvedConflictCount > 0
          ? <button className="secondary" onClick={onResolution}>Review unresolved conflicts</button>
          : null}
      <button className="secondary" onClick={onResults}>Back to results</button>
    </div>
  </section>;
}

// The API allows a column in multiple correspondences. Only an identical ID or
// exact A/B pair conflicts; preserve the local version when either exists.
function appendNonConflictingRecommendation(current: ManualMapping[], recommended: ManualMapping): ManualMapping[] {
  if (current.some((mapping) => mapping.mappingId === recommended.mappingId
    || (mapping.aColumn === recommended.aColumn && mapping.bColumn === recommended.bColumn))) return current;
  return [...current, recommended];
}

// Recover accepted server mappings after a lost PATCH response without
// resurrecting fields the user explicitly removed from the current draft.
function mergeConfirmedMappings(current: ManualMapping[], confirmed: ManualMapping[], removedIds: ReadonlySet<string>): ManualMapping[] {
  return confirmed.reduce((merged, mapping) => removedIds.has(mapping.mappingId)
    ? merged : appendNonConflictingRecommendation(merged, mapping), current);
}

function hasMeaningfulWork(run: RunSummary): boolean {
  return Boolean(run.datasets.A || run.datasets.B || run.mappings.length || run.summary || run.reviewProgress.reviewed || run.reviewProgress.deferred || run.conflictSummary.total);
}

function FilePicker({ side, file, onChange }: { side: "A" | "B"; file: File | null; onChange: (file: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <div className={`file-picker${file ? " has-file" : ""}`}>
    <div className="file-picker-heading"><span className="dataset-badge">{side}</span><strong>Dataset {side}</strong><small>{file ? "Selected" : "CSV required"}</small></div>
    {file ? <div className="selected-file-panel"><strong className="selected-file">{file.name}</strong><div><button type="button" className="file-action" aria-label={`Replace Dataset ${side} CSV`} onClick={() => input.current?.click()}>Replace</button><button type="button" className="file-action remove" aria-label={`Remove Dataset ${side} CSV`} onClick={() => { if (input.current) input.current.value = ""; onChange(null); }}>Remove</button></div></div> : <label className="drop-target" htmlFor={`dataset-${side}-file`}><strong><span className="desktop-upload-language">Drop CSV here</span><span className="mobile-upload-language">Choose CSV</span></strong><small><span className="desktop-upload-language">or </span><span className="browse-affordance">browse files</span></small></label>}
    <input ref={input} id={`dataset-${side}-file`} aria-label={`Dataset ${side} CSV`} type="file" accept=".csv,text/csv" onChange={(event) => { const selected = event.currentTarget.files?.[0] ?? null; event.currentTarget.value = ""; onChange(selected); }} />
  </div>;
}
function ProfileCard({ profile }: { profile: NonNullable<RunSummary["datasets"]["A"]> }) { return <article className="profile-card"><header><span className="dataset-badge">{profile.side}</span><div><h2>{profile.originalFilename}</h2><small>{profile.rowCount} rows · SHA-256 {profile.sha256.slice(0, 10)}…</small></div></header><div className="profile-columns">{profile.columns.map((column) => <div key={column.name}><strong>{column.name}</strong><span>{column.inferredType}</span><small>{column.nullCount} null · {column.distinctCount} distinct</small><p>{column.samples.join(" · ") || "No sample"}</p></div>)}</div></article>; }
function MappingRow({ mapping, aColumns, bColumns, onChange, onRemove }: { mapping: ManualMapping; aColumns: string[]; bColumns: string[]; onChange: (mapping: ManualMapping) => void; onRemove: () => void }) { return <div className="mapping-row"><label className="mapping-field"><span>Semantic meaning</span><input aria-label="Mapping label" value={mapping.label} onChange={(event) => onChange({ ...mapping, label: event.target.value })} /></label><label className="mapping-field"><span>Dataset A field</span><select aria-label="Dataset A column" value={mapping.aColumn} onChange={(event) => onChange({ ...mapping, aColumn: event.target.value })}>{aColumns.map((column) => <option key={column}>{column}</option>)}</select></label><span aria-hidden="true">↔</span><label className="mapping-field"><span>Dataset B field</span><select aria-label="Dataset B column" value={mapping.bColumn} onChange={(event) => onChange({ ...mapping, bColumn: event.target.value })}>{bColumns.map((column) => <option key={column}>{column}</option>)}</select></label><label className="mapping-check"><input type="checkbox" checked={mapping.useForMatching} onChange={(event) => onChange({ ...mapping, useForMatching: event.target.checked })} />Use to match</label><label className="mapping-check"><input type="checkbox" checked={mapping.includeInMerge} onChange={(event) => onChange({ ...mapping, includeInMerge: event.target.checked })} />Keep in result</label><label className="mapping-field"><span>Field type</span><select aria-label="Field type" value={mapping.semanticFamily ?? ""} onChange={(event) => { const next: ManualMapping = { ...mapping }; if (event.target.value === "") delete next.semanticFamily; else next.semanticFamily = event.target.value as NonNullable<ManualMapping["semanticFamily"]>; onChange(next); }}><option value="">Legacy inference (no confirmed type)</option><option value="unknown">Unknown (conservative)</option><option value="persistent_identifier">Persistent ID</option><option value="source_local_identifier">Source-local ID</option><option value="name_or_title">Entity name / title</option><option value="contact_person">Contact person</option><option value="email">Email</option><option value="phone">Phone</option><option value="domain">Website / domain</option><option value="address">Address</option><option value="geography">Geography</option><option value="categorical">Category</option><option value="numeric">Numeric</option><option value="date_or_timestamp">Date / timestamp</option><option value="free_text">Free text</option></select></label><label className="mapping-field"><span>Normalizer</span><select aria-label="Normalizer" value={mapping.normalizer} onChange={(event) => onChange({ ...mapping, normalizer: event.target.value as ManualMapping["normalizer"] })}><option value="text">Text</option><option value="phone">Phone</option><option value="email">Email</option><option value="number">Number</option><option value="date">Date</option></select></label><button className="icon-button" aria-label={`Remove ${mapping.label}`} onClick={onRemove}>×</button></div>; }

function MatchingSafetyGuidance({ mappings, run }: { mappings: ManualMapping[]; run: RunSummary }) {
  const matching = mappings.filter((mapping) => mapping.useForMatching);
  const warnings: string[] = [];
  if (matching.length === 0) warnings.push("Choose at least one field Samewise can use to look for the same record.");
  if (matching.length === 1 && matching[0]?.semanticFamily === "name_or_title") warnings.push("Name alone is weak evidence. Different people or companies can share the same name. Samewise will not treat name alone as sufficient for an automatic match.");
  else if (matching.length === 1) warnings.push("Only one matching signal is selected. Missing or conflicting values may leave records unmatched or send them to review.");
  const weakFamilies = new Set(["source_local_identifier", "contact_person", "geography", "categorical", "free_text", "unknown"]);
  if (matching.length > 0 && matching.every((mapping) => weakFamilies.has(mapping.semanticFamily ?? "unknown"))) warnings.push("Matching evidence is weak. Different entities may share these values. Samewise will avoid unsafe automatic matches and may leave more records unmatched or requiring review.");
  const duplicateSignal = matching.some((mapping) => {
    if (mapping.semanticFamily !== "persistent_identifier") return false;
    const a = run.datasets.A?.columns.find((column) => column.name === mapping.aColumn);
    const b = run.datasets.B?.columns.find((column) => column.name === mapping.bColumn);
    return Boolean((a && (a.normalizedDistinctCount ?? a.distinctCount) < run.datasets.A!.rowCount - a.nullCount) || (b && (b.normalizedDistinctCount ?? b.distinctCount) < run.datasets.B!.rowCount - b.nullCount));
  });
  if (duplicateSignal) warnings.push("Possible duplicate entities exist within this source. Competing matches will be routed to review.");
  for (const mapping of matching) {
    const a = run.datasets.A?.columns.find((column) => column.name === mapping.aColumn);
    const b = run.datasets.B?.columns.find((column) => column.name === mapping.bColumn);
    if ((a?.nullCount ?? 0) > 0 || (b?.nullCount ?? 0) > 0) warnings.push(`${mapping.label} is missing in some ${[(a?.nullCount ?? 0) > 0 ? "Dataset A" : "", (b?.nullCount ?? 0) > 0 ? "Dataset B" : ""].filter(Boolean).join(" and ")} records. Consider adding another matching field.`);
    if (mapping.semanticFamily === "source_local_identifier") warnings.push(`${mapping.label} is marked as a source-local identifier. Such fields are excluded by default because row IDs often differ between systems; this override remains auditable.`);
    if (["contact_person", "geography", "categorical", "free_text", "unknown"].includes(mapping.semanticFamily ?? "unknown") && (a?.mostCommonValueRate ?? 0) >= 0.05 && (b?.mostCommonValueRate ?? 0) >= 0.05) warnings.push(`${mapping.label} contains repeated supporting values. It can help with context but should not be the only reason to review a pair.`);
  }
  return warnings.length ? <aside className="mapping-safety" aria-label="Matching setup guidance"><strong>{matching.length === 0 ? "Matching cannot start yet" : "Check this setup"}</strong><ul>{[...new Set(warnings)].map((warning) => <li key={warning}>{warning}</li>)}</ul></aside> : null;
}
