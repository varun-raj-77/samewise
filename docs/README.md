# Documentation guide

## Start here

- [Product](product.md): user workflow, trust model, and fit.
- [Architecture](architecture.md): boundaries, run lifecycle, and current versions.
- [API](api.md): current route inventory and behavior.
- [Deployment](deployment.md): constrained public demo topology.
- [Demo storyboard](demo.md): a one-minute product walkthrough.
- [SW-062 unsaved local work](sw-062-unsaved-local-work.md): protect unsaved setup edits and selected CSVs with truthful browser warnings.
- [SW-067 merge preview integrity](sw-067-merge-preview-ack-integrity.md): verify submitted field scope and preview counts before enabling Apply.
- [SW-068 merge-plan application integrity](sw-068-merge-apply-ack-integrity.md): verify echoed preview token, applied count and persisted deterministic rules after Apply.
- [SW-069 semantic proposal scope](sw-069-semantic-proposal-schema-scope.md): reject AI-suggested mappings that reference nonexistent uploaded columns or inconsistent human confirmation.
- [SW-070 AI acceptance acknowledgement](sw-070-ai-acceptance-ack-integrity.md): verify a human's accepted suggestion before adopting the new mapping plan.
- [SW-063 mapping save acknowledgement integrity](sw-063-mapping-save-ack-integrity.md): reject a saved setup response for different sources, mappings or stale results before starting the matcher.
- [SW-064 matcher result acknowledgement scope](sw-064-match-result-ack-scope.md): check final evidence against the exact immutable source pair and saved field plan before display.
- [SW-065 reviewer mutation acknowledgement integrity](sw-065-review-mutation-ack-scope.md): refuse foreign or rematched evidence after individual, batch, deferred or undo decisions.
- [SW-046 review input safety](sw-046-review-input-safety.md): global shortcut ownership and stable review context during pending decisions.
- [SW-047 results evidence context](sw-047-results-evidence-context.md): reject mismatched result projections and keep displayed evidence scoped to its run and row.
- [SW-048 merge-plan preview safety](sw-048-survivorship-preview-safety.md): keep displayed previews and Apply responses bound to the current run and draft rules.
- [SW-049 conflict evidence scope](sw-049-conflict-evidence-scope.md): reject foreign conflict pages and hide stale field-resolution controls across run changes.
- [SW-050 review evidence integrity](sw-050-review-evidence-integrity.md): bind review queues, candidate details and group previews to the requested identity context.
- [Social preview](assets/social-preview.png): GitHub-ready image; [editable SVG source](assets/social-preview.svg). Render with `node scripts/render-social-preview.mjs` after setting `SAMEWISE_RUNTIME_NODE_MODULES` to the existing Playwright module directory.

## Design decisions

- [ADR 0012](decisions/0012-dataset-adaptive-semantic-evidence-and-review-groups.md): current semantic evidence plan and safe review groups.
- [ADR 0010](decisions/0010-bounded-api-projections-retain-authoritative-evidence.md): browser projection boundary.
- [ADR 0009](decisions/0009-deterministic-export-snapshots-and-hashed-run-manifests.md): export snapshots.
- [ADR 0007](decisions/0007-versioned-deterministic-survivorship-and-trusted-export-gate.md): separate value choice and readiness.

## Evaluation and historical evidence

- [Review generalization closeout](review-generalization-report.md) and [its reports](../evaluation/reports/review-generalization/): current v0.3 matcher / v0.4 candidate results across the public-style workload, holdout, weak-ID, and domain gates.
- [SW-009 evaluation](sw-009-evaluation.md): metric definitions, compatible comparison, and snapshot rules. Its frozen SW-006 reproduction is historical.
- [SW-010 export provenance](sw-010-export-provenance.md): current manifest behavior and deterministic CSV artifacts.
- [SW-011 performance](sw-011-performance.md): measured stage and candidate-only 50K evidence under its documented configuration.
- [SW-012 bounded evidence](sw-012-bounded-evidence.md): measured browser payloads and explicit memory boundary.
- [SW-013 adversarial validation](../evaluation/competitors/sw-013/summary.md): competitor fit and claim boundaries; only Samewise scenarios were executed.
- [Earlier milestone reports](../evaluation/reports/): retained evidence for the versions and fixtures they actually measured. They should not be read as current product defaults.

The [guided redesign note](guided-reconciliation-redesign.md), [result-state consistency audit](result-state-consistency-audit.md), and older ADRs document decisions at their respective times. The product and architecture guides above describe the current application.
