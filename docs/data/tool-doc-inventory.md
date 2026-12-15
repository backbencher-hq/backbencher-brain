# Tool documentation index

Every file in this repository that names one of the 16 tools, classified once. The machine-readable record beside it is [`tool-doc-inventory.json`](../data/tool-doc-inventory.json); `script/verify-tool-doc-inventory.ts` fails when this page, that record, and the tree disagree.

Totals: **357 files** name a tool — 23 shipped reference, 22 product docs, 73 per-tool evidence, 239 internal record.

## The four classes

| Class | What it means | Who reads it |
| --- | --- | --- |
| **shipped-reference** | Listed in `package.json` `files`, so it ships with the package. Contract pages and the guides that explain how to use a tool. | Callers of the tool. |
| **product-map** | Not packaged, but product-facing: the deep hand-written guides and this repository's own documentation map. | Readers arriving from the repo root. |
| **per-tool-evidence** | `validation/tools/<tool>/` — how each tool was proven, with measurements. | Contributors checking evidence. |
| **internal-record** | Milestone and lane records, where issue identifiers are correct vocabulary. | Maintainers tracing history. |

## Per-tool coverage

Every tool has a generated reference page, at least one deep guide, and an evidence directory. A tool missing any of the three is a failure this page's generator reports.

| Tool | Reference page | Deep guides | Evidence | Files naming it |
| --- | --- | --- | --- | --- |
| `bb_search` | [`bb_search.md`](./tools/bb_search.md) | [`BB_DOC.md`](./BB_DOC.md), [`BB_SEARCH.md`](./BB_SEARCH.md) | `validation/tools/bb_search/` | 102 |
| `bb_ask` | [`bb_ask.md`](./tools/bb_ask.md) | [`BB_ASK.md`](./BB_ASK.md), [`BB_HEALTH.md`](./BB_HEALTH.md), [`BB_SEARCH.md`](./BB_SEARCH.md) | `validation/tools/bb_ask/` | 99 |
| `bb_health` | [`bb_health.md`](./tools/bb_health.md) | [`BB_ANALYSIS_HISTORY.md`](./BB_ANALYSIS_HISTORY.md), [`BB_GRAPH.md`](./BB_GRAPH.md), [`BB_HEALTH.md`](./BB_HEALTH.md) | `validation/tools/bb_health/` | 95 |
| `bb_patterns` | [`bb_patterns.md`](./tools/bb_patterns.md) | [`BB_ANALYSIS_HISTORY.md`](./BB_ANALYSIS_HISTORY.md), [`BB_PATTERNS.md`](./BB_PATTERNS.md), [`BB_SECURITY.md`](./BB_SECURITY.md) | `validation/tools/bb_patterns/` | 102 |
| `bb_security` | [`bb_security.md`](./tools/bb_security.md) | [`BB_ANALYSIS_HISTORY.md`](./BB_ANALYSIS_HISTORY.md), [`BB_SECURITY.md`](./BB_SECURITY.md) | `validation/tools/bb_security/` | 82 |
| `bb_visualize` | [`bb_visualize.md`](./tools/bb_visualize.md) | [`BB_GRAPH.md`](./BB_GRAPH.md), [`BB_PATTERNS.md`](./BB_PATTERNS.md), [`BB_VISUALIZE.md`](./BB_VISUALIZE.md) | `validation/tools/bb_visualize/` | 71 |
| `bb_migrate` | [`bb_migrate.md`](./tools/bb_migrate.md) | [`BB_MIGRATE.md`](./BB_MIGRATE.md) | `validation/tools/bb_migrate/` | 48 |
| `bb_analyze` | [`bb_analyze.md`](./tools/bb_analyze.md) | [`BB_ANALYSIS_HISTORY.md`](./BB_ANALYSIS_HISTORY.md), [`BB_ANALYZE.md`](./BB_ANALYZE.md), [`BB_TEST_INTEL.md`](./BB_TEST_INTEL.md), [`BB_TEST_QUALITY.md`](./BB_TEST_QUALITY.md) | `validation/tools/bb_analyze/` | 92 |
| `bb_doc` | [`bb_doc.md`](./tools/bb_doc.md) | [`BB_DOC.md`](./BB_DOC.md), [`BB_DOC_EXAMPLES.md`](./BB_DOC_EXAMPLES.md), [`BB_DOC_REFERENCE.md`](./BB_DOC_REFERENCE.md) | `validation/tools/bb_doc/` | 75 |
| `bb_edit` | [`bb_edit.md`](./tools/bb_edit.md) | [`BB_ANNOTATE.md`](./BB_ANNOTATE.md), [`BB_DOC.md`](./BB_DOC.md), [`BB_DOC_REFERENCE.md`](./BB_DOC_REFERENCE.md), [`BB_EDIT.md`](./BB_EDIT.md) | `validation/tools/bb_edit/` | 73 |
| `bb_index` | [`bb_index.md`](./tools/bb_index.md) | [`BB_ASK.md`](./BB_ASK.md), [`BB_DOC_EXAMPLES.md`](./BB_DOC_EXAMPLES.md), [`BB_MIGRATE.md`](./BB_MIGRATE.md), [`BB_PATTERNS.md`](./BB_PATTERNS.md), [`BB_SECURITY.md`](./BB_SECURITY.md) | `validation/tools/bb_index/` | 71 |
| `bb_graph` | [`bb_graph.md`](./tools/bb_graph.md) | [`BB_ANALYZE.md`](./BB_ANALYZE.md), [`BB_GRAPH.md`](./BB_GRAPH.md), [`BB_IMPACT.md`](./BB_IMPACT.md), [`BB_PATTERNS.md`](./BB_PATTERNS.md), [`BB_VISUALIZE.md`](./BB_VISUALIZE.md) | `validation/tools/bb_graph/` | 148 |
| `bb_impact` | [`bb_impact.md`](./tools/bb_impact.md) | [`BB_ANALYZE.md`](./BB_ANALYZE.md), [`BB_IMPACT.md`](./BB_IMPACT.md), [`BB_TEST_INTEL.md`](./BB_TEST_INTEL.md) | `validation/tools/bb_impact/` | 110 |
| `bb_cross_language` | [`bb_cross_language.md`](./tools/bb_cross_language.md) | [`BB_CROSS_LANGUAGE.md`](./BB_CROSS_LANGUAGE.md) | `validation/tools/bb_cross_language/` | 55 |
| `bb_annotate` | [`bb_annotate.md`](./tools/bb_annotate.md) | [`BB_ANNOTATE.md`](./BB_ANNOTATE.md) | `validation/tools/bb_annotate/` | 42 |
| `bb_annotations` | [`bb_annotations.md`](./tools/bb_annotations.md) | [`BB_ANNOTATE.md`](./BB_ANNOTATE.md), [`BB_ANNOTATIONS.md`](./BB_ANNOTATIONS.md) | `validation/tools/bb_annotations/` | 39 |

## Shipped reference (23)

### Generated contract pages (16)

[`tools/bb_search.md`](./tools/bb_search.md) · [`tools/bb_ask.md`](./tools/bb_ask.md) · [`tools/bb_health.md`](./tools/bb_health.md) · [`tools/bb_patterns.md`](./tools/bb_patterns.md) · [`tools/bb_security.md`](./tools/bb_security.md) · [`tools/bb_visualize.md`](./tools/bb_visualize.md) · [`tools/bb_migrate.md`](./tools/bb_migrate.md) · [`tools/bb_analyze.md`](./tools/bb_analyze.md) · [`tools/bb_doc.md`](./tools/bb_doc.md) · [`tools/bb_edit.md`](./tools/bb_edit.md) · [`tools/bb_index.md`](./tools/bb_index.md) · [`tools/bb_graph.md`](./tools/bb_graph.md) · [`tools/bb_impact.md`](./tools/bb_impact.md) · [`tools/bb_cross_language.md`](./tools/bb_cross_language.md) · [`tools/bb_annotate.md`](./tools/bb_annotate.md) · [`tools/bb_annotations.md`](./tools/bb_annotations.md)

Produced by `script/verify-tool-docs.ts` from the curated sources in `script/tool-docs/curation/`. Never hand-edited.

### Other shipped pages

- [`CHANGELOG.md`](../../CHANGELOG.md)
- [`EMBEDDINGS.md`](../../EMBEDDINGS.md)
- [`README.md`](../../README.md)
- [`docs/indexing/discovery-matrix.md`](../../docs/indexing/discovery-matrix.md)
- [`docs/indexing/embeddings.md`](../../docs/indexing/embeddings.md)
- [`docs/indexing/environment-variables.md`](../../docs/indexing/environment-variables.md)
- [`docs/indexing/troubleshooting.md`](../../docs/indexing/troubleshooting.md)

## Product map (22)

- [`AGENTS.md`](../../AGENTS.md)
- [`docs/BB_ANALYSIS_HISTORY.md`](../../docs/BB_ANALYSIS_HISTORY.md)
- [`docs/BB_ANALYZE.md`](../../docs/BB_ANALYZE.md)
- [`docs/BB_ANNOTATE.md`](../../docs/BB_ANNOTATE.md)
- [`docs/BB_ANNOTATIONS.md`](../../docs/BB_ANNOTATIONS.md)
- [`docs/BB_ASK.md`](../../docs/BB_ASK.md)
- [`docs/BB_CROSS_LANGUAGE.md`](../../docs/BB_CROSS_LANGUAGE.md)
- [`docs/BB_DOC.md`](../../docs/BB_DOC.md)
- [`docs/BB_DOC_EXAMPLES.md`](../../docs/BB_DOC_EXAMPLES.md)
- [`docs/BB_DOC_REFERENCE.md`](../../docs/BB_DOC_REFERENCE.md)
- [`docs/BB_EDIT.md`](../../docs/BB_EDIT.md)
- [`docs/BB_GRAPH.md`](../../docs/BB_GRAPH.md)
- [`docs/BB_HEALTH.md`](../../docs/BB_HEALTH.md)
- [`docs/BB_IMPACT.md`](../../docs/BB_IMPACT.md)
- [`docs/BB_MIGRATE.md`](../../docs/BB_MIGRATE.md)
- [`docs/BB_PATTERNS.md`](../../docs/BB_PATTERNS.md)
- [`docs/BB_SEARCH.md`](../../docs/BB_SEARCH.md)
- [`docs/BB_SECURITY.md`](../../docs/BB_SECURITY.md)
- [`docs/BB_TEST_INTEL.md`](../../docs/BB_TEST_INTEL.md)
- [`docs/BB_TEST_QUALITY.md`](../../docs/BB_TEST_QUALITY.md)
- [`docs/BB_VISUALIZE.md`](../../docs/BB_VISUALIZE.md)
- [`docs/README.md`](../../docs/README.md)

## Per-tool evidence (73)

`validation/tools/<tool>/` — gate results, audits and review pages produced while proving each tool. These record measurements, not contracts, and are held to the registry only for tool and mode names. List them with `ls validation/tools/bb_*/`.

## What is verified, and by what

| Question | Answered by |
| --- | --- |
| Does every tool have a reference page, a guide and an evidence directory? | `script/verify-tool-doc-inventory.ts` |
| Does every generated page match the registry, the template and the voice contract? | `script/verify-tool-docs.ts` |
| Does every documented parameter, default and bound match the live schema? | `script/m31/verify-tool-docs-deep.ts` |
| Does every page's prose match a real reply? | `script/verify-tool-page-claims.ts` |
| Do the deep guides agree with the registry and with each other? | `script/m31/verify-bb-docs-truth.ts` |
| Do the surfaces agree on the owner cascade? | `script/m48/verify-d1-doc-truth.ts` |
| Is every documented `BB_*` variable one the code actually reads? | `script/m31/verify-bb-docs-truth.ts` |

## Adding or renaming a tool

1. Add the descriptor and handler under `src/mcp/tools/<tool>/`.
2. Add `script/tool-docs/curation/<tool>.ts` and regenerate that page: `npx tsx script/verify-tool-docs.ts --only <tool> --write`.
3. Add a deep guide under `docs/` if the tool has behaviour the contract page cannot carry, and name it in `docs/README.md`.
4. Create `validation/tools/<tool>/` with the evidence proving it.
5. Refresh both records: `npx tsx script/verify-tool-doc-inventory.ts --write --markdown`.
