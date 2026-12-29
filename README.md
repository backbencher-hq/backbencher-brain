# Backbencher Brain (`bb`)

<p align="center">
  <a href="https://backbencher.cc">
    <img src="https://raw.githubusercontent.com/backbencher-hq/backbencher-brain/main/assets/brand/trace-badge.png"
         width="88" height="88" alt="Backbencher Brain" />
  </a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@backbencher/brain"><img src="https://img.shields.io/npm/v/@backbencher%2Fbrain.svg" alt="npm version"></a>
  <a href="https://github.com/backbencher-hq/backbencher-brain/actions/workflows/ci.yml"><img src="https://github.com/backbencher-hq/backbencher-brain/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/backbencher-hq/backbencher-brain/blob/main/LICENSE"><img src="https://img.shields.io/github/license/backbencher-hq/backbencher-brain.svg" alt="MIT license"></a>
  <a href="https://glama.ai/mcp/servers/backbencher-hq/backbencher-brain"><img src="https://glama.ai/mcp/servers/backbencher-hq/backbencher-brain/badges/score.svg" alt="Glama MCP server"></a>
</p>

`bb` is a local-first code-intelligence tool: it parses a repository with
Tree-sitter, stores the facts it finds (symbols, call sites, relationships,
cross-language bridges, embeddings) in one SQLite database per project, and
answers questions from that index — through an MCP server for agents, a CLI
for people and scripts, and an LSP server for editors.

It is not an editor and not a cloud service. It runs on your machine, reads
your source, and returns indexed facts with an explicit statement of how far
each answer can be trusted.

## What it is, and what problem it solves

Most AI coding agents find symbols by searching text. Text search can tell you
where a name appears; it cannot tell you what the name *is*, which declaration
an occurrence refers to, what calls it, what it calls, or what breaks if it
changes — that information lives in the parse tree, not in the text.

`bb` builds and keeps that structural view:

- **Symbols** — names, types, parameters, return types, docstrings, source
  boundaries, complexity, ownership and gravity, parsed from source with
  Tree-sitter.
- **Relationships** — a call is a stored edge with a call site, a relationship
  type and a confidence, not a matching line. Fourteen relationship types are
  emitted across 50 language analyzers.
- **Evidence** — every edge carries an evidence tier (`structural`,
  `import_based`, `usage_contextual`, `reference_qualified`, `inferred`), so
  a caller can tell a resolved call from a name coincidence.
- **Freshness** — every answer declares `fresh`, `stale` or `missing` against
  the files currently on disk, and reads can refresh stale files within a
  declared budget.
- **Cross-language bridges** — contract hand-offs (HTTP routes, platform
  channels, FFI, subprocess, generated code, message/schema contracts, imports)
  are stored on a bridge plane of their own (`brain_bridge_fact` +
  `brain_bridge_link`) and paired across language families, never as synthetic
  call edges; the resolved cross-language rows stay in `brain_relationship`.
  `bb_cross_language` reads both planes for a symbol, `bb bridges` reports a
  project's bridges and stack-cluster coverage, and `bb_graph`/`bb_impact` take
  `includeBridges: true` to traverse them.

The intended result is simple: an agent or an editor asks "what breaks if I
change this?" or "who calls this?" and gets an answer from the index, with the
facts, their provenance and their limits, instead of opening files to work it
out by hand.

## Before and after: "what breaks if I change this?"

Two files, indexed once:

```bash
mkdir demo && cd demo
cat > shop.ts <<'TS'
export function priceWithTax(n: number): number {
  return n * 1.2
}
TS
cat > cart.ts <<'TS'
import { priceWithTax } from "./shop"
export function cartTotal(xs: number[]): number {
  return xs.reduce((sum, n) => sum + priceWithTax(n), 0)
}
TS
bb index .
```

**Text search** returns three lines, and the reader has to decide which are
definitions, which are imports and which are calls:

```console
$ grep -rn priceWithTax .
./shop.ts:1:export function priceWithTax(n: number): number {
./cart.ts:1:import { priceWithTax } from "./shop"
./cart.ts:3:  return xs.reduce((sum, n) => sum + priceWithTax(n), 0)
```

**bb** returns the call graph: the declaration, the callers, the call sites,
and the evidence behind each edge.

```console
$ bb tool bb_graph --dir . --args '{"symbol":"priceWithTax"}'
# callers: cart.ts -> cartTotal, call site line 3, tier structural, fresh
```

The same facts are what `bb_impact` walks when you ask what depends on a
symbol, and what the editor hover shows when you hover over a name.

## What it analyses

One indexer feeds three front-ends (CLI, MCP, LSP). The facts it stores:

| Layer | What it covers |
| --- | --- |
| **Languages** | 50 language analyzers; 53 detected language names (extensions, basenames, shebangs, content sniffing for `.h`/`.m`) |
| **Grammars** | Vendored Tree-sitter WASM grammars, pinned by digest; the engine runs under Node and Bun |
| **Structure** | Symbols with parameters, return types, visibility, docstrings, byte ranges, line ranges and qualified names |
| **Relationships** | 14 emitted kinds: `calls`, `extends`, `implements`, `uses`, `imports`, `exports`, `contains`, `references`, `overrides`, `instantiates`, `decorates`, `renders`, `mixes_in`, `part_of` |
| **Cross-language** | A bridge plane (`brain_bridge_fact` + `brain_bridge_link`) for HTTP, platform-channel, FFI/ABI, subprocess, generated-code, message and schema contracts, paired across language clusters; resolved cross-language rows stay ordinary edges |
| **Indexing** | Parallel, incremental (`--changed`), resumable (`--resume`), file-scoped (`--file`), bounded post-pass for changed files, full rebuild (`--force`) |
| **Search** | Lexical search over symbols/content (FTS5) and optional semantic search over embeddings; hybrid ranking in `bb_ask` |
| **Analysis** | Callers/callees graph, impact, complexity, coupling, inventory, test-linkage, patterns (dead code, orphans), security leads, documentation generation, migration planning |
| **Editing** | `bb_edit` — the only write surface: validated, atomic, rollback-capable, reindexes what it changes |
| **Health** | Index consistency, freshness, embedding coverage, file/symbol/relationship counts — with declared bounds and a three-state verdict |
| **IDE** | LSP 3.18 server: hover, definition, references, symbols, call hierarchy, `bb/impact`, graph panel for the VS Code family |

### The relationship matrix

Every language lane is scored over the full **14 emitted relationship values**.
The matrix — which of the 14 kinds each of the 50 lanes implements, which are
ruled inapplicable, and where the residual gaps are — is published at
[`validation/m14/verification/LANGUAGE-MATRIX-EXTENDED.md`](validation/m14/verification/LANGUAGE-MATRIX-EXTENDED.md).
It is generated from the analyzer sources and checked against the coverage
arbiter, so it cannot drift silently. A cell is either implemented (E / E·U)
or ruled (X / Z); a lane's residuals are named rather than averaged away.

The 50 supported languages:

Bash, C, C#, C++, Clean, Clojure, CSS, Dart, Elixir, Erlang, F#, Go, GraphQL,
Groovy, Haskell, HCL, HTML, Java, JavaScript, JSON, Julia, Kotlin, Lua, Make,
Markdown, MATLAB, Nim, Objective-C, Perl, PHP, PowerShell, Protobuf, Python, R,
Ruby, Rust, Scala, SCSS, Solidity, SQL, Svelte, Swift, TOML, TypeScript, VB,
VBA, Vue, XML, YAML, Zig.

Each analyzer has one canonical page under
[`docs/analyzers/`](docs/analyzers/README.md) — symbol contract, relationship
ontology, supported and unsupported constructs, differential evidence,
mutation evidence and declared limits.

## What it does not do

Honesty about the boundary is part of the product:

- **Not a compiler or type checker.** Relationships are parse-tree facts plus
  resolution heuristics; `binding_quality` and the evidence tier record how
  much a given edge is trusted.
- **No completion, diagnostics, rename or code actions** in the LSP server.
  The editor surface is navigation and evidence only; the graph webview is
  VS Code-family only.
- **Security is a lead generator, not a scanner.** `bb_security` reports
  same-symbol lexical source→sink candidates for manual validation; it does
  not prove exploitability and does not do cross-symbol data-flow.
- **`bb_search` is lexical by design** — it has no semantic mode. Semantic
  ranking lives in `bb_ask` and is optional.
- **Embeddings are remote-only.** There is no local embedding model; without
  a configured provider, `bb_ask` answers from keyword search and says so.
- **Some platforms/editors are blocked rather than claimed.** The verified
  capability matrix is [`docs/m27/FORK-CAPABILITY-MATRIX.md`](docs/m27/FORK-CAPABILITY-MATRIX.md)
  (VS Code family and Neovim verified; Zed/Helix/JetBrains config-level;
  Cursor/Windsurf/macOS/Windows legs declared blocked with reasons).

## Who it is for

- **AI coding agents** — `bb mcp` is a stdio MCP server; the agent stops
  reading files to reconstruct structure and asks the index instead. Works
  with any stdio MCP host: Claude Code, Claude Desktop, Cursor, VS Code, Zed,
  opencode.
- **Developers in an editor** — the LSP server serves hover with evidence
  tier and staleness, go-to-definition, references, document and workspace
  symbols, call hierarchy and `bb/impact`, plus a graph/impact panel in the
  VS Code family. Integrations ship for VS Code, Cursor, Antigravity, Zed,
  Helix and JetBrains (LSP4IJ).
- **People and scripts** — the CLI exposes the same tools and the index
  lifecycle: index, search, stats, health, status, projects, doctor.
- **Teams that care where their code goes** — everything is local: one
  SQLite file per project, no account, no telemetry, no server. The only
  network calls are the embedding provider you configure and the update check
  in `bb upgrade`.

## Install

Backbencher ships as an npm package. Node.js 18 or newer is the only requirement.

```bash
npm install -g @backbencher/brain
bb --version
```

### Installer scripts (alternative)

On Linux, macOS and Windows the `install.sh` / `install.ps1` installers are
also available. They **prefer npm** and only fall back to a checksum-verified
GitHub release binary when npm is not available.

```bash
# Linux and macOS
curl -fsSL https://backbencher.cc/install.sh | bash
```

```powershell
# Windows PowerShell
irm https://backbencher.cc/install.ps1 | iex
```

When the scripts fall back to a release binary they install it to
`~/.local/bin` (`%USERPROFILE%\.local\bin` on Windows); add that directory to
your `PATH`.

### Pin a release

```bash
npm install -g @backbencher/brain@0.2.5
# or with the installer scripts:
VERSION=0.2.5 curl -fsSL https://backbencher.cc/install.sh | bash
```

### From source (contributors)

The compiled `dist/` path runs under Node (better-sqlite3); the source path
runs under Bun (`bun:sqlite`) and is what the analyzer gates use:

```bash
git clone https://github.com/backbencher-hq/backbencher-brain.git
cd backbencher-brain
npm ci
npm run build
node bin/bb --help
# or, without a build, under Bun:
bun src/cli/index.ts --help
```

### Requirements

| | |
| --- | --- |
| OS / arch | Linux x64 & arm64, macOS x64 & arm64, Windows x64 & arm64 (WSL: use the Linux path) |
| npm install | Node.js **>= 18** (better-sqlite3 native module; prebuilt binaries are used automatically) |
| Installer scripts | npm on `PATH`, or a published release binary whose sha256 verifies against the release's `checksums.txt` |
| Build from source | Node >= 18, `npm ci`, `npm run build`; Bun optional for the source/dev path |
| Network | none for indexing; only the embedding provider you configure and the `bb upgrade` check |
| Disk | one SQLite database per project under `~/.bb` (see [Linux notes](#linux-notes) and [performance](docs/indexing/performance.md)) |

`bb` is a foreground CLI and a stdio MCP server. There is no daemon, no
systemd unit and no background service to install.

## Quick start

```bash
# 1. Index a project (parallel; safe to re-run — only changed files are parsed)
bb index ~/my-project

# 2. Search the index
bb search "calculateTotal" --dir ~/my-project

# 3. Index counts, health and freshness
bb stats ~/my-project
bb health ~/my-project

# 4. Optional: configure an embedding provider for semantic ranking
bb setup
bb tool bb_ask --dir ~/my-project --args '{"query":"how does request authentication flow?"}'
```

No embedding provider is required to use `bb`. Without one, `bb index` writes
no vectors and `bb_ask` answers from the full-text index with lexical matches,
reporting `similarity` as `null` and naming the route as `keyword-fallback`.
`bb doctor` prints the mode it is in and how to add a provider.

`bb index` reports what it actually did — files parsed, skipped and unchanged,
symbols and relationships, how long each phase took, and the final index
health. The first run on a large repository takes minutes; later runs parse
only changed files. `bb index --force` rebuilds from scratch, and
`bb index --changed` runs the bounded incremental pass.

## How it works

```
source ──▶ Tree-sitter AST (WASM) ──▶ per-project SQLite index ──▶ answers
                                        │
              bb CLI · MCP server · LSP server · library
```

### Parsing and analysis

- **Tree-sitter WASM** grammars are vendored and pinned by digest.
- **50 language analyzers** emit the 14 relationship kinds and the per-symbol
  facts; the router accepts 53 language names and folds a few aliases
  (`tsx`, `sass`, `terraform`) onto existing analyzers.
- A **worker pool** (forked processes) parses files in parallel; the parent
  owns SQLite. Concurrency defaults to `min(cpus − 1, 12)` and is capped at 64.
- Discovery honours `.gitignore` and `.bbignore`, skips heavy directories, and
  applies size tiers (full AST up to 1 MB, structural fallback up to 5 MB,
  larger files skipped and declared).

### Indexing

A full index runs post-processing in phases: relationship resolution, cross-
language bridging, enrichment (role, layer, criticality, frequency, framework
and test signals, stamped `inferredAt`), gravity scoring, security leads,
project health, integrity, embedding vector blobs, import lane, FTS5 content
index and planner `ANALYZE`. A failed phase marks the index `partial` rather
than silently claiming completeness.

Incremental runs (`--changed`, `--resume`, `--file`) use a **bounded pass**:
an in-edge snapshot repairs edges that pointed into changed files, and
resolution, enrichment and gravity are scoped to the touched symbols. A
delete-only run purges the removed file's rows and re-resolves its edges.

### Evidence and freshness

- Every relationship has an **evidence tier**:
  `structural`, `import_based`, `usage_contextual`, `reference_qualified`,
  `inferred` — plus a declared `unknown` when a symbol has no rows. A row
  whose binding is name-only or whose bridge mechanism is name resolution is
  forced to `inferred`; a `structural` edge needs confidence at least `0.7`.
- Every stored row also carries its **`metadata.bindingBasis`** (qualified,
  same-file, bare name, suffix) and a generated `binding_quality` column, so
  "which occurrence is this edge from" is auditable.
- **Freshness** is a SHA-256 of the file contents (16 hex chars) with an
  mtime+size fast path. Statuses are `fresh`, `stale`, `missing`, with the
  reason recorded. Reads can auto-refresh stale files within a declared
  budget (25 files, 2 MiB, 15 s) and say when they did — or why they declined.
- **Declared bounds**: caps on rows, depth, edges, scans and wall-clock
  budgets are reported (`truncated`, `truncationReason`, `nextOffset`,
  `declaredAbsent`, `payloadBytes`) instead of being silently applied. A
  metric the engine could not compute is reported as unavailable, not as 0.

### Embeddings and search

- Embeddings come from an **OpenAI-compatible provider** you configure;
  there is no local embedding model in the product (the old 50-dimension
  word-vector fallback covered 0.17 % of an index while presenting itself as
  semantic search, so it was removed and keyword answers are now labelled as
  keyword answers).
- Providers and precedence: `BB_EMBEDDING_BASE_URL` / `_API_KEY` / `_MODEL`
  env vars, then `BB_CONFIG_FILE`, then `./bb.json`, then
  `~/.bb/config.json` (written `0600` by `bb setup`).

  - `bb setup` validates the key before saving it and **prompts only once**,
    remembering a skip (the `set` prompt never repeats once answered).
  - `bb setup show` prints the effective configuration with the key as a
    fingerprint (last-4 of the key; the key itself is never printed).

The key rule: `bb setup show` prints the key as a
last-4
fingerprint only — never the full key.
  - `bb doctor --fix` **mutates exactly one thing** — it repairs config file
    permissions back to `0600`; it never rewrites your key.

  See EMBEDDINGS.md for the provider list, precedence rules and `--force` behaviour.
- Vectors are model-labelled and stored as float32 blobs; `bb_ask` never compares across vector spaces.
  A model change leaves old vectors in their own space; run `bb index --force` after adding a model
  to re-embed the whole project in the new space (`bb index` alone re-embeds only missing symbols).
- `bb_ask` probes in order: index state, exact aggregates, exact-name match,
  semantic vector search, lexical fallback. It reports which route answered
  and why, and returns `similarity: null` when no similarity was computed.
- Content search uses a persistent FTS5 trigram index
  (`brain_symbol_content_fts`); if FTS5 is unavailable the search falls back
  to SQL over name, qualified name, docstring and stored body.

## The MCP server and agent hosts

Start the server for a project:

```bash
bb mcp --dir /abs/path/to/project
```

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "bb-brain": {
      "command": "bb",
      "args": ["mcp", "--dir", "/abs/path/to/project"]
    }
  }
}
```

VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "bb-brain": {
      "type": "stdio",
      "command": "bb",
      "args": ["mcp", "--dir", "${workspaceFolder}"]
    }
  }
}
```

`bb onboard <project>` writes a generated "use the bb tools" section into that
project's `AGENTS.md` so an agent host discovers the tools without being told.
The section is generated from the registry (it cannot name a tool that does
not exist), and is idempotent. `bb onboard --check` reports drift and exits
non-zero.

### The sixteen public tools

| Tool | Answer it gives | Mutates |
| --- | --- | --- |
| `bb_search` | find a symbol, exact source, or a file — `symbols` / `content` / `symbol` / `file` | no |
| `bb_ask` | question-answering with evidence: aggregates, exact name, semantic, lexical fallback | no |
| `bb_graph` | callers/callees for a symbol, depth-bounded, with per-edge evidence tier | no |
| `bb_impact` | what breaks if a symbol changes — reverse dependencies with a declared budget | no |
| `bb_cross_language` | stored cross-language facts for a symbol (candidate vs evidenced) | no |
| `bb_analyze` | typed modes: `dependencies`, `stats`, `complexity`, `test_mapping`, `test_gaps`, `test_impact`, `test_quality` | no |
| `bb_patterns` | dead code, orphans, framework and anti-pattern findings | no |
| `bb_security` | lexical source→sink leads (a lead generator, not a vulnerability scanner) | no |
| `bb_doc` | cited documentation for a symbol/file/module/feature/api, markdown or json | no |
| `bb_visualize` | dependency/architecture graph — text, json or self-contained html | no |
| `bb_migrate` | a cross-language migration plan with ordering and unsupported mappings | no |
| `bb_health` | is the index complete, fresh and healthy — three-state verdict | `refresh` / `force` only |
| `bb_index` | reindex a file or directory | **yes** |
| `bb_edit` | change source: write, update, insert, delete, refactor, batch — preview, validate, rollback, reindex | **yes** |
| `bb_annotate` | write an agent-authored note on a symbol | **yes** |
| `bb_annotations` | read notes back — all, or one symbol's | no |

Key [`docs/data/public-tools.json`](docs/data/public-tools.json) is the
machine-readable contract (schemas, defaults, examples, returns, errors,
limitations, performance, safety and evidence guidance); the generated human
reference is [`docs/tools/`](docs/tools/). `bb --help` lists exactly these
sixteen; legacy tool names retired before the first public release are
documented in `MCP_TOOL_MIGRATION.md` in the archive.

A closed form of the answer contract, shared by all read tools: a freshness
envelope `{fresh, stale, missing, staleRatio, mode, remediation}` (remediation
empty when fresh, otherwise naming the reindex command), a payload bound with
`truncated`/`truncationReason`, and a `project` provenance stamp. Read
handlers auto-refresh stale files within budget; they never silently hide a
missing fact.

## The CLI

```bash
bb --help                 # every command
bb <command> --help       # per-command options
bb help <command>         # same, via the help command
```

| Command | Purpose |
| --- | --- |
| `bb index [dir]` | Build/refresh the index (`--changed`, `--resume`, `--post`, `--skip-post-processing`, `--file`, `--exclude`, `--concurrency`, `--force`) |
| `bb search [query]` | Search the index: modes `symbols` (default), `content`, `symbol`, `file` |
| `bb stats [dir]` | Counts only (files/symbols/relationships/embeddings) and the database path |
| `bb status [dir]` | In-flight/last-run state and per-phase timings |
| `bb health [dir]` | Index health and file freshness |
| `bb projects` | Every indexed project: DB path, size, counts, last index (`--remove <id>`, `--force`) |
| `bb setup` | Interactive embedding-provider setup (key validated before saving, written `0600`) |
| `bb setup show` | Print effective embedding config (key reduced to a last-4 fingerprint) |
| `bb doctor [--dir] [--fix]` | Read-only diagnosis of embedding setup and index consistency (`--fix` mutates exactly one thing: config permissions to `0600`) |
| `bb upgrade` | Report whether a newer `bb` is published and print the install command |
| `bb onboard [dir]` | Write the generated bb-tools section into `<dir>/AGENTS.md` |
| `bb tool <name> --args '<json>'` | Run one public tool with JSON arguments (the MCP surface, scriptable) |
| `bb mcp [--dir]` | Start the MCP server over stdio |
| `bb prune [--apply]` | Remove dead columns that a legacy index still carries (dry by default) |
| `bb -v` / `bb version` | Print the version (same as `bb --version`) |

### Help and manual

Every command has its own help, the CLI suggests the closest command on a
typo, and a manual page ships with the npm package:

- `bb --help` lists every command; `bb <command> --help` shows that command's
  options; `bb help <command>` does the same through the help command.
- A mistyped command suggests the closest real one (`bb docter` suggests `doctor`).
- Installed with npm (`npm install -g @backbencher/brain`), the full manual is
  available as `man bb`. The same content is in
  [`docs/MCP_CLI_INDEXER_GUIDE.md`](docs/MCP_CLI_INDEXER_GUIDE.md) and the shipped `man bb` page.

Global flags: `--verbose` (debug logs) and `--quiet` (warnings/errors only). The
full manual ships with npm installs and is available as `man bb` after
`npm install -g @backbencher/brain`.

## Embedding providers (optional)

`bb` indexes without any provider; embeddings power `bb_ask`'s semantic ranking
and nothing else. When you want them:

- **`bb setup`** opens an interactive wizard: it validates the key against the
  provider, then writes the config with mode `0600`.
- **`bb setup show`** prints the effective configuration and where each value
  came from, with the key reduced to its last-4 fingerprint.
- **`bb doctor`** is read-only diagnosis of the embedding setup and index
  consistency; `bb doctor --fix` mutates exactly one thing: config file
  permissions back to `0600`.

See [EMBEDDINGS.md](EMBEDDINGS.md) for the provider list, precedence rules and
the `--force` behaviour.

## Editor and IDE

The same index powers an **LSP 3.18 server** (`dist/lsp/server.js`, shipped in
the npm package), over stdio, rooted at one workspace (`--dir`).

**What the server implements:** `hover`, `definition`, `references`,
`documentHighlight`, `documentSymbol`, `workspace/symbol`,
`prepareCallHierarchy` + incoming/outgoing calls, and the private requests
`bb/graph`, `bb/impact` and `bb/staleness`, plus a server→client `bb/absence`
notice. Advertisement is gated on registration.

**What it deliberately does not implement:** completion, diagnostics, rename,
code actions, and `documentSync`/`did*` handlers — freshness is a filesystem
watch with a 300 ms debounce. It is single-root by design.

**Hover** shows the signature and type with provenance, the doc comment, the
usage count, the `evidence:` tier, connected and usages (the stored call-site
line when confirmed; otherwise the declaration with an explicit "not the call
site" caveat, and a count of omitted rows), containment, available actions
(`Open in graph`, `Impact analysis`, `Call hierarchy`), cross-language facts
from stored rows only (a name-only binding is labelled `[candidate: …]`), and
an explicit `⚠ stale` line when the cited file changed.

**Editors**, from [docs/m27/FORK-CAPABILITY-MATRIX.md](docs/m27/FORK-CAPABILITY-MATRIX.md):

| Editor | How it is wired | Verified level |
| --- | --- | --- |
| VS Code, Cursor, Antigravity | Extension `bb_lsp-vscode` (LSP client, graph/hub/impact/status webviews, commands, status bar) | VS Code **I3**, Antigravity **I4** |
| Neovim | `vim.lsp.start` config (`script/m27/nvim-adapter.md`) | **I3** (headless) |
| Zed | `ide/zed/bb-lsp` extension | **I2** (config + wire capabilities; editor leg blocked) |
| Helix | `ide/helix/languages.toml` stanza | **I2** |
| JetBrains | LSP4IJ template `ide/lsp4ij/bb-lsp/template.json` | **I2** |
| Cursor extension / Windsurf | — | **blocked** (recorded reasons) |

The graph webview is part of the VS Code-family extension; other editors get
the LSP surface (hover, definition, references, symbols, call hierarchy,
staleness). MCP and LSP answers come from the same engines and evidence
tiers; the documented union check proves identical answers on the shared
fixture.

Claim levels are per feature and per editor, and are never inherited:

- **I1 (protocol-verified)** — the feature passes the reference LSP client
  harness against a seeded fixture index, with positive and negative cases,
  within the declared latency budget; every shipped language carries this.
- **I3/I4 (editor- and fork-verified)** — a recorded run in a pinned editor
  build. I3 is verified for VS Code only (`validation/m26/results/X1.json`, 50/50);
  Neovim is blocked on a missing binary, and JetBrains, Zed and Helix hold I2
  wire-level verification. An editor without a pinned run is not claimed.

Per-editor status is in [`ide/README.md`](ide/README.md) and
[`docs/m27/FORK-CAPABILITY-MATRIX.md`](docs/m27/FORK-CAPABILITY-MATRIX.md).

## Language support

**50 languages**, all in discovery, parsing, relationship extraction and the
cross-language graph. Every one of the 14 relationship types is implemented
or ruled inapplicable per lane, and each lane's residuals are published — see
the [language × relationship matrix](validation/m14/verification/LANGUAGE-MATRIX-EXTENDED.md).

Each **analyzer** has exactly one canonical documentation page —
[`docs/analyzers/README.md`](docs/analyzers/README.md) indexes all fifty —
covering its symbol contract, relationship ontology, supported and unsupported
constructs, regex inventory, complexity envelope, differential ground truth,
corpus validation, mutation evidence and declared limitations. The
implementation for `<name>` is `src/ast/real-<name>-analyzer.ts` (`make` lives
in `real-makefile-analyzer.ts`).

## Data on disk

Everything is a single SQLite database per project — no daemon, no cache
server:

```text
<data-dir>/projects/<sha1-of-project-realpath>/brain.db
<data-dir>/wasm/            # Tree-sitter WASM cache
<data-dir>/config.json      # optional embedding provider (mode 0600)
```

The data directory is `~/.bb` by default, or `BB_DATA_DIR` when set (for
read-only home directories, containers and CI). `bb projects` lists every
indexed project with its database path, size and counts; `bb projects --remove
<id>` deletes one; deleting the data directory deletes all indexes and the
embedding config. The database uses SQLite WAL mode and needs a writable
filesystem with working POSIX locking.

The main tables are `brain_file`, `brain_symbol`, `brain_relationship`,
`brain_import`, `brain_index_status`, `brain_project_health`,
`brain_security_flow`, `brain_semantic_embedding`, `brain_annotation`,
`brain_project_meta` and the `brain_analysis_*` run/finding/occurrence tables;
content search lives in the FTS5 trigram table `brain_symbol_content_fts`.

## Linux notes

- **Where data lives.** `~/.bb/projects/<sha1-of-realpath>/brain.db`, with the
  WASM parser cache under `~/.bb/wasm`.
- **Read-only home, containers, CI.** `BB_DATA_DIR` relocates the whole data
  directory:

  ```bash
  BB_DATA_DIR=/abs/project/.bb-data bb index /abs/project
  BB_DATA_DIR=/abs/project/.bb-data bb mcp --dir /abs/project
  ```

- **No root, no service.** Everything runs as your user. Config written by
  `bb setup` is `0600`; API keys are never printed in full.
- **Headless and SSH.** Indexing and the CLI work without a display or TTY.
- **CPU and memory.** The parse pool uses `min(cpus - 1, 12)` workers;
  `bb index --concurrency <n>` (1–64) or `BB_INDEX_CONCURRENCY` pins the
  worker count. Very large files are capped by the discovery rules in
  [`docs/indexing/discovery-matrix.md`](docs/indexing/discovery-matrix.md).
- **Updating and removing.** `npm install -g @backbencher/brain@latest`;
  re-run installers to update; `npm rm -g backbencher-brain` (or delete the
  release binary) to remove the program; delete `~/.bb` (or your
  `BB_DATA_DIR`) to delete every index.
- **WSL.** Use the Linux installer inside the distribution; keep the index on
  the Linux filesystem rather than across `/mnt/c` when speed matters.

## Verification

The repository proves its claims with an executable gate corpus rather than
prose. `npm run verify` is a tiered, read-only, parallel run over the gate
registry (`script/verify/gates.json`, 383 gates):

```bash
npm run build
npm test                  # engine + schema + registry + public surface + xl + orphans
npm run docs:verify       # generated tool docs and documentation truth
npm run verify:pr         # the fast PR/CI bar (35 gates)
npm run verify            # deep product-truth tier (273 gates, read-only)
npm run verify:release    # full release audit: + governance, closure, evidence
npm run verify:corpus     # corpus-dependent gates (needs external checkouts)
npm run evidence:update   # the single evidence writer
```

Every verification run snapshots `validation/` first and restores any file a
gate wrote, so a run never dirties the tree; evidence is written only through
`npm run evidence:update`. Freshness of evidence is a content fingerprint over
a gate's declared inputs, not the commit it was written at, so unrelated
commits do not invalidate records and a changed input does.

Documentation numbers are enforced rather than remembered: the indexing pages
are gated against `src/`, each tool reference is generated from the registry,
each analyzer page is measured against its template, and
`script/m14/verify-doc-truth-emissions.ts` fails when an analyzer page
contradicts the relationships the analyzer emits.

## Documentation map

| Document | Read it for |
| --- | --- |
| [`docs/README.md`](docs/README.md) | the documentation index (start here if not sure) |
| [`docs/indexing/README.md`](docs/indexing/README.md) | the flag matrix, what each indexing mode does, how to read a run's report |
| [`docs/indexing/resume.md`](docs/indexing/resume.md) | interrupt/checkpoint/resume and the `skipped-unchanged` trap |
| [`docs/indexing/performance.md`](docs/indexing/performance.md) | measured timings, why a big repo takes time, what is **not** measured |
| [`docs/indexing/troubleshooting.md`](docs/indexing/troubleshooting.md) | worker-pool failures and other common errors |
| [`docs/indexing/environment-variables.md`](docs/indexing/environment-variables.md) | every `BB_*` variable and whether it is a user knob |
| [`docs/indexing/discovery-matrix.md`](docs/indexing/discovery-matrix.md) | exactly what is scanned (and what is not) |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | module layout, evidence and mutation contracts |
| [`docs/GRAPH_ENGINE.md`](docs/GRAPH_ENGINE.md) | what each relationship edge means and how it is resolved |
| [`validation/m14/verification/LANGUAGE-MATRIX-EXTENDED.md`](validation/m14/verification/LANGUAGE-MATRIX-EXTENDED.md) | the 14 relationship types × 50 language lanes matrix |
| [`docs/tools/`](docs/tools/) | the generated per-tool reference (schemas, examples, errors, limits) |
| [`docs/analyzers/README.md`](docs/analyzers/README.md) | the 50 analyzer pages |
| [`docs/MCP_CLI_INDEXER_GUIDE.md`](docs/MCP_CLI_INDEXER_GUIDE.md) | the end-to-end operational lifecycle (CLI/MCP parity, host setup, evidence semantics) |
| [`docs/m27/FORK-CAPABILITY-MATRIX.md`](docs/m27/FORK-CAPABILITY-MATRIX.md) | which editors are wired and at what verified level |
| [`ide/README.md`](ide/README.md) | editor integration layout |
| [`EMBEDDINGS.md`](EMBEDDINGS.md) | the shipped embedding setup guide |
| [`CHANGELOG.md`](CHANGELOG.md) | release history and removed aliases |
| `man bb` | the CLI manual, installed with the npm package |

---

## Architecture and verification (contributors)

`src/ast/` parses languages into the evidence substrate; `src/brain/` persists
the canonical `brain_*` tables in a per-project SQLite database; `src/intelligence/`
contains the search, semantic, graph, analysis, pattern, security,
documentation, visualization, migration, edit and health engines; `src/mcp/`
and `src/cli/` are thin adapters over the same registry and handlers. Read-only
tools never refresh implicitly; `bb_edit` is the only advertised mutation
surface. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

The engine and indexer suites run under both runtimes — Node (compiled
`dist/`, better-sqlite3) and Bun (`src/`, `bun:sqlite`). The verification
entry points are listed under [Verification](#verification) above; the gate
registry is `script/verify/gates.json` and the runner is
`script/verify/run.ts`.

---

MIT licensed. Repository: [github.com/backbencher-hq/backbencher-brain](https://github.com/backbencher-hq/backbencher-brain).
