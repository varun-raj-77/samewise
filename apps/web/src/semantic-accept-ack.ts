import type {
  ManualMapping,
  MappingSuggestionResponse,
  SemanticMappingProposal,
} from "@samewise/contracts";

function mappingSignature(mapping: ManualMapping): string {
  return JSON.stringify([
    mapping.mappingId, mapping.label, mapping.aColumn, mapping.bColumn,
    mapping.normalizer, mapping.useForMatching, mapping.includeInMerge,
    mapping.semanticFamily ?? null,
  ]);
}

/**
 * Accepting an AI suggestion must confirm only the requested human action.
 * An unrelated but schema-valid response is not permission to alter setup.
 */
export function verifyAcceptedMappingAcknowledgement(
  priorProposal: SemanticMappingProposal,
  priorConfirmed: ManualMapping[],
  returned: MappingSuggestionResponse,
  requestedSuggestionId: string,
): void {
  const error = "Accepted recommendation did not match the confirmed field choice.";
  const pending = priorProposal.suggestions.find(
    (item) => item.suggestionId === requestedSuggestionId,
  );
  const confirmed = returned.proposal.suggestions.find(
    (item) => item.suggestionId === requestedSuggestionId,
  );
  if (!pending || pending.status !== "pending" || !confirmed
    || returned.proposal.proposalId !== priorProposal.proposalId
    || returned.proposal.runId !== priorProposal.runId
    || confirmed.status !== "accepted" || !confirmed.finalMapping) {
    throw new Error(error);
  }

  const accepted = confirmed.finalMapping;
  if (accepted.aColumn !== pending.leftColumn
    || accepted.bColumn !== pending.rightColumn
    || accepted.useForMatching !== pending.useForMatching
    || accepted.includeInMerge !== pending.includeInMerge
    || accepted.semanticFamily !== pending.semanticFamily) {
    throw new Error(error);
  }

  if (returned.confirmedMappings.length !== priorConfirmed.length + 1) {
    throw new Error(error);
  }

  for (const previouslyConfirmed of priorConfirmed) {
    const now = returned.confirmedMappings.find(
      (item) => item.mappingId === previouslyConfirmed.mappingId,
    );
    if (!now || mappingSignature(now) !== mappingSignature(previouslyConfirmed)) {
      throw new Error(error);
    }
  }

  const matches = returned.confirmedMappings.filter(
    (item) => item.mappingId === accepted.mappingId,
  );
  if (matches.length !== 1
    || mappingSignature(matches[0]!) !== mappingSignature(accepted)
    || priorConfirmed.some((item) => item.mappingId === accepted.mappingId)) {
    throw new Error(error);
  }
}
