import type {
  MappingSuggestionResponse, RunSummary,
} from "@samewise/contracts";

/**
 * The model can propose semantics, but every proposed column must belong to
 * the immutable uploaded schema. Human confirmation remains mandatory.
 */
export function validateSemanticProposalScope(
  run: RunSummary,
  response: MappingSuggestionResponse,
): void {
  const fail = () => {
    throw new Error(
      "Recommended field mappings did not match the uploaded datasets.",
    );
  };
  const a = run.datasets.A;
  const b = run.datasets.B;
  if (!a || !b || response.proposal.runId !== run.runId) {
    throw new Error("Recommended field mappings did not match the uploaded datasets.");
  }

  const leftColumns = new Set(a.columns.map((column) => column.name));
  const rightColumns = new Set(b.columns.map((column) => column.name));
  const isKnownPair = (left: string, right: string): boolean =>
    leftColumns.has(left) && rightColumns.has(right);

  const confirmedIds = new Set<string>();
  for (const mapping of response.confirmedMappings) {
    if (!isKnownPair(mapping.aColumn, mapping.bColumn)
      || confirmedIds.has(mapping.mappingId)) fail();
    confirmedIds.add(mapping.mappingId);
  }

  const suggestionIds = new Set<string>();
  for (const suggestion of response.proposal.suggestions) {
    if (suggestionIds.has(suggestion.suggestionId)
      || !isKnownPair(suggestion.leftColumn, suggestion.rightColumn)) fail();
    suggestionIds.add(suggestion.suggestionId);

    const final = suggestion.finalMapping;
    if ((suggestion.status === "pending" || suggestion.status === "rejected")
      && final !== null) fail();
    if ((suggestion.status === "accepted" || suggestion.status === "edited")
      && final === null) fail();
    if (final && !isKnownPair(final.aColumn, final.bColumn)) fail();
    if (final && suggestion.status === "accepted"
      && (final.aColumn !== suggestion.leftColumn
        || final.bColumn !== suggestion.rightColumn)) fail();
  }

  if (response.proposal.unmappedLeft.some((column) => !leftColumns.has(column))
    || response.proposal.unmappedRight.some((column) => !rightColumns.has(column))) fail();
}
