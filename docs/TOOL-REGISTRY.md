# Tool Registry Architecture

<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — how the sixteen public MCP tools are described, attached to
handlers, validated, and published to generated documentation.
WHO IT IS FOR — anyone adding, changing, or reviewing a public tool.
EDIT TOGETHER WHEN THIS CHANGES — src/mcp/tool-registry.ts, src/mcp/tools/<tool>/descriptor.ts,
src/mcp/tool-handlers.ts, src/mcp/tools/<tool>/handler.ts, script/verify-tool-docs.ts.
-->

`src/mcp/tool-registry.ts` is the canonical source for public MCP tool metadata. The registry is importable without starting an MCP server and contains no runtime handlers.

## Descriptor Model

Each `ToolDescriptor` contains:

| Field | Purpose |
| --- | --- |
| `name` | Stable public MCP name |
| `description` | MCP-facing tool-selection description |
| `inputSchema` | JSON Schema exposed through `tools/list` |
| `mutability` | `read`, `index`, or `write` |
| `requiresIndex` | Whether the protocol adapter blocks calls without an index |
| `modes` | Supported behavior modes for this contract generation |
| `aliases` | Alternate public names; empty in the `0.3.0` public surface |
| `deprecated` | Whether clients should migrate away from the descriptor |
| `replacement` | Replacement tool and optional mode |
| `documentation` | Category, summary, defaults, and examples for generated references |

The registry validates itself when imported. Validation rejects empty or duplicate names, undeclared required fields, duplicate modes or aliases, and deprecated tools without replacements.

## Runtime Attachment

`createToolHandlers()` in `src/mcp/tool-handlers.ts` attaches the registry's
descriptors to their handlers:

1. the registry module validates the descriptors at import (`validateToolDescriptors`);
2. `createToolHandlers()` builds one handler per descriptor, importing each
   `src/mcp/tools/<name>/handler.ts` lazily;
3. the MCP server (`src/mcp/server.ts`) lists and dispatches the same registry;
4. the CLI's `bb tool <name> --args '<json>'` runs the same handler.

The registry is the single list behind the MCP listing, the CLI gateway and
the generated documentation.


## What is not a tool (dead names and modes)

- **Test intelligence is a mode family, not a tool.** `test_mapping`, `test_gaps`,
  `test_impact` and `test_quality` are `bb_analyze` modes. The pre-0.3.0 per-mode names
  `bb_test_quality` and `bb_test_suggestions` were retired into `bb_analyze` and are not
  registered; the suggestions engine behind the old name is internal and never exposed.
- **The other retired names** (`bb_select`, `bb_relationships`, `bb_refresh`, `bb_write`,
  `bb_update`, `bb_insert`, `bb_delete`, `bb_refactor`) are dead 0.2.x spellings. They
  return `unknown tool`; `docs/website/TOOLS.md` keeps the replacement table and
  `RETIRED_GHOST_TOOL_NAMES` in `src/cli/onboard.ts` exists so gates can prove they stay gone.
- **The number is fixed by the registry, not by prose.** The generated catalogs
  (`docs/data/public-tools.json`, `docs/tools/*.md`, `website/src/data/tools.generated.ts`)
  are derived from the descriptors; `script/verify-doc-tool-surface.ts` fails the docs when a
  current page mentions a non-tool `bb_*` name outside a retired/dead/legacy marker, when a
  "N tools" claim does not equal the registry count, or when a catalog parameter/mode list
  drifts from the registry.

`src/mcp/tool-handlers.ts` is the assembler: it binds each registered public tool
name to one handler module, `src/mcp/tools/<tool>/handler.ts`. `createToolHandlers()`
verifies a one-to-one mapping:

- Every registered descriptor has a handler.
- No handler exists without a public descriptor.

`src/mcp/server.ts` is now a protocol adapter. It:

1. Lists tools derived from `toMcpToolList()`.
2. Resolves the matching descriptor and handler.
3. Applies the descriptor's `requiresIndex` policy.
4. Invokes the handler and normalizes uncaught failures.

The server does not maintain a second registry or a name-based conditional dispatch chain.

## Serializable Metadata

`serializeToolMetadata()` returns registry metadata as JSON without importing handler code or MCP transport state. `TOOL_DESCRIPTORS` and the serializer are exported from the package root.

This is the source for the generated documentation: `docs/data/public-tools.json` is emitted from the registry, and per-tool pages live under `docs/tools/`.

## Version Source

`src/version.ts` reads the package version once and exports `BACKBENCHER_BRAIN_VERSION`. The CLI, MCP server, and package root use this value. Version changes therefore begin in `package.json` rather than separate CLI and server literals.

## Compatibility Boundary

The current public surface exposes exactly sixteen descriptors. Compatibility
aliases were removed before the first public release (0.1.0); the historical
migration guide is retained in the archive, and `aliases` is empty in the
`0.3.0` public surface — the internal pre-public numbering this table was
written against.

## Internal Engine Layout

The tool handlers are thin adapters over modules in `src/intelligence/`:

| Module | Responsibility |
| --- | --- |
| `contracts.ts` | Shared source, search, graph, and statistics DTOs |
| `search/symbol-search.ts` | Symbol search and freshness flags (`bb_search`) |
| `analysis/project-stats.ts` | Project aggregates (`bb_analyze` `stats`) |
| `graph/graph-engine.ts` | Traversal and impact (`bb_graph`, `bb_impact`) |
| `testing/*` | Test intelligence (`bb_analyze` test modes) |

Each tool's handler lives at `src/mcp/tools/<name>/handler.ts` with its
descriptor beside it; the shared registry and adapter code live in `src/mcp/`.
