import { describe, expect, it } from "vitest";

import type {
  ManualMapping, MappingSuggestionResponse, SemanticMappingProposal,
} from "@samewise/contracts";
import { verifyAcceptedMappingAcknowledgement } from "./semantic-accept-ack.js";

const manual: ManualMapping = {
  mappingId: "manual-status", label: "Status", aColumn: "status",
  bColumn: "status", normalizer: "text", semanticFamily: "categorical",
  useForMatching: false, includeInMerge: true,
};

const accepted: ManualMapping = {
  mappingId: "mapping-suggestion-1", label: "name", aColumn: "name",
  bColumn: "company", normalizer: "text", semanticFamily: "name_or_title",
  useForMatching: true, includeInMerge: true,
};

function proposal(): SemanticMappingProposal {
  return {
    contractVersion: "3.0.0", proposalId: "proposal-1", runId: "run-1",
    provenance: {
      provider: "openai", model: "synthetic-test",
      promptVersion: "semantic-mapping-prompt-v3",
      schemaVersion: "3.0.0", requestVersion: "metadata-first-v3",
      responseId: "response-1",
    },
    createdAt: "2026-12-22T00:00:00.000Z",
    suggestions: [{
      suggestionId: "suggestion-1", leftColumn: "name", rightColumn: "company",
      relation: "equivalent", useForMatching: true, includeInMerge: true,
      sourceSpecific: false, semanticFamily: "name_or_title",
      confidence: 0.94, reason: "Names are similar", normalizationHints: [],
      status: "pending", finalMapping: null,
    }],
    unmappedLeft: ["status"], unmappedRight: ["status"],
  };
}

function response(): MappingSuggestionResponse {
  const prior = proposal();
  return {
    contractVersion: "3.0.0",
    proposal: {
      ...prior,
      suggestions: [{
        ...prior.suggestions[0]!, status: "accepted",
        finalMapping: { ...accepted },
      }],
    },
    confirmedMappings: [{ ...manual }, { ...accepted }],
  };
}

describe("SW-070 accepted AI mapping acknowledgement", () => {
  it("accepts the requested suggestion while preserving existing manual setup", () => {
    expect(() => verifyAcceptedMappingAcknowledgement(
      proposal(), [manual], response(), "suggestion-1",
    )).not.toThrow();
  });

  it.each([
    { name: "foreign proposal", edit: (value: MappingSuggestionResponse) => {
      value.proposal.proposalId = "proposal-other";
    } },
    { name: "foreign run", edit: (value: MappingSuggestionResponse) => {
      value.proposal.runId = "run-other";
    } },
    { name: "missing accepted decision", edit: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.status = "pending";
      value.proposal.suggestions[0]!.finalMapping = null;
    } },
    { name: "unrequested A column", edit: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.finalMapping!.aColumn = "status";
    } },
    { name: "unrequested matching role", edit: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.finalMapping!.useForMatching = false;
    } },
    { name: "unrequested merge role", edit: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.finalMapping!.includeInMerge = false;
    } },
    { name: "changed semantic interpretation", edit: (value: MappingSuggestionResponse) => {
      value.proposal.suggestions[0]!.finalMapping!.semanticFamily = "unknown";
    } },
    { name: "missing confirmed mapping", edit: (value: MappingSuggestionResponse) => {
      value.confirmedMappings.pop();
    } },
    { name: "silent manual edit", edit: (value: MappingSuggestionResponse) => {
      value.confirmedMappings[0]!.label = "Unrequested edit";
    } },
    { name: "silent extra mapping", edit: (value: MappingSuggestionResponse) => {
      value.confirmedMappings.push({ ...manual, mappingId: "other" });
    } },
    { name: "contradictory confirmed mapping", edit: (value: MappingSuggestionResponse) => {
      value.confirmedMappings[1]!.label = "Different label";
    } },
  ])("rejects $name before adopting new setup", ({ edit }) => {
    const value = response();
    edit(value);
    expect(() => verifyAcceptedMappingAcknowledgement(
      proposal(), [manual], value, "suggestion-1",
    )).toThrow(/did not match the confirmed field choice/);
  });

  it("rejects an unsolicited or previously decided suggestion", () => {
    expect(() => verifyAcceptedMappingAcknowledgement(
      proposal(), [manual], response(), "suggestion-other",
    )).toThrow(/did not match/);
    const alreadyDecided = proposal();
    alreadyDecided.suggestions[0]!.status = "accepted";
    alreadyDecided.suggestions[0]!.finalMapping = { ...accepted };
    expect(() => verifyAcceptedMappingAcknowledgement(
      alreadyDecided, [manual], response(), "suggestion-1",
    )).toThrow(/did not match/);
  });
});
