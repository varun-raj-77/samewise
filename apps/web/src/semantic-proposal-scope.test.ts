import { describe, expect, it } from "vitest";

import type {
  MappingSuggestionResponse, RunSummary,
} from "@samewise/contracts";
import { validateSemanticProposalScope } from "./semantic-proposal-scope.js";

const mapping = {
  mappingId: "mapping-1", label: "Organization", aColumn: "name",
  bColumn: "company", normalizer: "text" as const,
  semanticFamily: "name_or_title" as const,
  useForMatching: true, includeInMerge: true,
};

function run(): RunSummary {
  return {
    runId: "run-1",
    datasets: {
      A: { columns: [{ name: "name" }, { name: "status" }] },
      B: { columns: [{ name: "company" }, { name: "status" }] },
    },
  } as unknown as RunSummary;
}

function response(): MappingSuggestionResponse {
  return {
    contractVersion: "3.0.0",
    proposal: {
      contractVersion: "3.0.0",
      proposalId: "proposal-1",
      runId: "run-1",
      provenance: {
        provider: "openai",
        model: "test-model",
        promptVersion: "semantic-mapping-prompt-v3",
        schemaVersion: "3.0.0",
        requestVersion: "metadata-first-v3",
        responseId: "response-1",
      },
      suggestions: [{
        suggestionId: "suggestion-1", leftColumn: "name",
        rightColumn: "company", relation: "equivalent", useForMatching: true,
        includeInMerge: true, sourceSpecific: false,
        semanticFamily: "name_or_title", confidence: 0.9,
        reason: "Names correspond.", normalizationHints: [],
        status: "pending", finalMapping: null,
      }],
      unmappedLeft: ["status"],
      unmappedRight: ["status"],
      createdAt: "2026-12-22T00:00:00.000Z",
    },
    confirmedMappings: [mapping],
  };
}

describe("SW-069 AI schema-mapping scope", () => {
  it("accepts legitimate metadata-only recommendations and human-confirmed columns", () => {
    expect(() => validateSemanticProposalScope(run(), response())).not.toThrow();
  });

  it("supports an explicitly edited recommendation to another known column", () => {
    const candidate = response();
    const suggestion = candidate.proposal.suggestions[0]!;
    suggestion.status = "edited";
    suggestion.finalMapping = { ...mapping, bColumn: "status" };
    expect(() => validateSemanticProposalScope(run(), candidate)).not.toThrow();
  });

  it.each([
    { name: "different run", modify: (value: MappingSuggestionResponse) => {
      value.proposal.runId = "run-2";
    } },
    { name: "hallucinated left column", modify: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.leftColumn = "invented";
    } },
    { name: "hallucinated right column", modify: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.rightColumn = "invented";
    } },
    { name: "unknown unmapped column", modify: (value: MappingSuggestionResponse) => {
      value.proposal.unmappedRight.push("ghost");
    } },
    { name: "unknown saved mapping", modify: (value: MappingSuggestionResponse) => {
      value.confirmedMappings[0]!.aColumn = "unknown";
    } },
    { name: "duplicate suggestion ID", modify: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions.push({ ...value.proposal.suggestions[0]! });
    } },
    { name: "duplicate confirmed mapping ID", modify: (value: MappingSuggestionResponse) => {
      value.confirmedMappings.push({ ...mapping });
    } },
    { name: "pending with final mapping", modify: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.finalMapping = { ...mapping };
    } },
    { name: "rejected with final mapping", modify: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.status = "rejected";
      value.proposal.suggestions[0]!.finalMapping = { ...mapping };
    } },
    { name: "accepted without persisted mapping", modify: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.status = "accepted";
    } },
    { name: "accepted with a silent remap", modify: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.status = "accepted";
      value.proposal.suggestions[0]!.finalMapping = { ...mapping, bColumn: "status" };
    } },
    { name: "edited into an unknown column", modify: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.status = "edited";
      value.proposal.suggestions[0]!.finalMapping = { ...mapping, aColumn: "ghost" };
    } },
  ])("rejects $name", ({ modify }) => {
    const item = response();
    modify(item);
    expect(() => validateSemanticProposalScope(run(), item))
      .toThrow(/did not match the uploaded datasets/);
  });

  it("refuses to infer meaning when only one dataset has been uploaded", () => {
    const incomplete = {
      ...run(), datasets: { A: run().datasets.A },
    };
    expect(() => validateSemanticProposalScope(incomplete, response()))
      .toThrow(/did not match the uploaded datasets/);
  });
});
