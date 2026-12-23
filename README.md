# Backbencher Brain (`bb`)

<p align="center">
  <a href="https://backbencher.cc"><img src="https://backbencher.cc/web-app-manifest-512x512.png" width="88" alt="bb logo" /></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@backbencher/brain"><img src="https://img.shields.io/npm/v/@backbencher%2Fbrain.svg" alt="npm version"></a>
  <a href="https://github.com/backbencher-hq/backbencher-brain/actions/workflows/ci.yml"><img src="https://github.com/backbencher-hq/backbencher-brain/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/backbencher-hq/backbencher-brain/blob/main/LICENSE"><img src="https://img.shields.io/github/license/backbencher-hq/backbencher-brain.svg" alt="MIT license"></a>
  <a href="https://glama.ai/mcp/servers/backbencher-hq/backbencher-brain"><img src="https://glama.ai/mcp/servers/backbencher-hq/backbencher-brain/badges/score.svg" alt="Glama MCP server"></a>
</p>

## The problem: grep cannot tell you what a symbol is

Ask an agent "what breaks if I change `priceWithTax`?" and it greps. Grep returns
three lines: the declaration, the import, and the call. It cannot say which file
*defines* the symbol, which file *calls* it, or what sits downstream, because
those facts are not in the text. So the agent opens all three files and works it
out by hand. On a real repository that hand-work is the cost: reconstructing a
call graph that a parser could have stored once.

## What bb does

`bb` parses the repository with **Tree-sitter** (**50 language analyzers**), writes
the result into one SQLite database per project, and answers from those stored
facts instead of from text matching. A call is a stored edge with a call site, a
relationship type and a confidence — not a line that happened to match. It is
local-first and runtime-agnostic (Node and Bun), with no telemetry, no server and
no account required.

Every answer declares how much to trust it: `fresh`, `stale` or `missing`, checked
against the files on disk. When the index cannot resolve an edge it says so
(`declaredAbsent`, with a reason and a count of the unbound edges) rather than
returning an empty set that reads as "nothing depends on this."

## Who it is for

**Agents.** `bb mcp` is an MCP server over stdio with **16 tools** — `bb_search`,
`bb_graph`, `bb_impact`, `bb_ask`, `bb_edit`, `bb_index` and the rest. Your agent
stops reading files to reconstruct structure. Works with any stdio MCP host:
Claude Code, Claude Desktop, Cursor, VS Code, Zed, opencode.

**IDE users.** The same index powers an LSP 3.18 server (`dist/lsp/server.js`,
shipped in the npm package): hover with evidence tier and staleness,
go-to-definition, references, document and workspace symbols, call hierarchy, and
`bb/impact`. Integrations ship for the VS Code family (VS Code, Cursor,
Antigravity), Zed, Helix and JetBrains via LSP4IJ. It is deliberately not a
completion or diagnostics engine — navigation and evidence only.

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

**Before — grep.** Three lines, and the reader has to decide which are
definitions, which are imports and which are calls:

```console
$ grep -rn priceWithTax .
./shop.ts:1:export function priceWithTax(n: number): number {
./cart.ts:1:import { priceWithTax } from "./shop"
./cart.ts:3:  return xs.reduce((sum, n) => sum + priceWithTax(n), 0)
```

**After — one call to the index.** The dependent, its call site, the relationship
and the evidence tier, with the answer's own completeness and freshness declared:

```console
$ bb tool bb_impact --args '{"symbol":"priceWithTax"}'
{
  "summary": {
    "symbol": "priceWithTax",
    "totalCountIfKnown": 1,
    "directCount": 1,
    "truncated": false,
    "freshness": {
      "fresh": 2,
      "stale": 0,
      "missing": 0,
      "staleRatio": 0,
      "mode": "complete",
      "remediation": ""
    }
  },
  "impact": [
    {
      "name": "cartTotal",
      "file": "cart.ts",
      "line": 3,
      "relationshipType": "calls",
      "confidence": 0.9,
      "tier": "usage_contextual",
      "isCrossLanguage": false,
      "depth": 0,
      "stale": false
    }
  ]
}
```

(Rows are elided here for width, not flattened: the real response carries them at
`data.impact[]`, and each row adds `id`, `rowId`, `callSite` and the per-edge
provenance. The `summary` block is reproduced verbatim.)

Grep and `bb` are looking at the same two files. The difference is that `bb`
already knows one line is a call site and one is a definition, it reports the
freshness of both files, and it declares `truncated: false` so a reader can tell
a complete answer from the first page of a budgeted one.

---

## Install

Backbencher ships as an npm package. Node.js 18 or newer is the only requirement.

```bash
npm install -g @backbencher/brain
bb --version
```

The package is the primary and version-exact path — it is what `bb upgrade` reports as the install command.

### Installer scripts (alternative)

On Linux, macOS and Windows the `install.sh` / `install.ps1` installers are also available. They **prefer
npm** and only fall back to a checksum-verified GitHub release binary when npm is not available.

**Linux and macOS**

```bash
curl -fsSL https://backbencher.cc/install.sh | bash
```

**Windows PowerShell**

```powershell
irm https://backbencher.cc/install.ps1 | iex
```

When the scripts fall back to a release binary they install it to `~/.local/bin` (`%USERPROFILE%\.local\bin`
on Windows); add that directory to your `PATH`.

### Pin a release

```bash
npm install -g @backbencher/brain@0.1.4
# or with the installer scripts:
VERSION=0.1.0 curl -fsSL https://backbencher.cc/install.sh | bash
```

### From source (contributors)

The compiled `dist/` path runs under Node (better-sqlite3); the source path runs under Bun (`bun:sqlite`)
and is what the analyzer gates use:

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

`bb` is a foreground CLI and a stdio MCP server. There is no daemon, no systemd unit and no background
service to install.

How the pieces fit:

```
source ──▶ Tree-sitter AST index (SQLite, one db per project) ──▶ graph / search / evidence
                                                                        │
                                            bb CLI · MCP server · LSP server · library
```

The index stores symbols, relationships (including cross-language edges), complexity, framework and
security-flow inputs, and optional embeddings. Embeddings are model-labeled per row, and `bb_ask`
never compares across vector spaces: rows written by a different model are not searched until
`bb index --force` re-embeds them, and the answer says so instead of returning a mixed index as if
it were one space.

- **Docs index:** [`docs/README.md`](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/README.md)
- **Indexing guide:** [`docs/indexing/README.md`](docs/indexing/README.md)
- **Analyzers:** one canonical page per language — [`docs/analyzers/README.md`](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/analyzers/README.md)
- **Tools:** [`docs/tools/`](docs/tools/) (generated from the tool registry)

---

## Quick start

```bash
# 1. Index a project (runs in parallel; safe to re-run — only changed files are parsed)
bb index ~/my-project

# 2. Search the index
bb search "calculateTotal" --dir ~/my-project

# 3. Index counts, health and freshness
bb stats ~/my-project
bb health ~/my-project

# 4. Semantic retrieval is OPTIONAL and needs a provider.
#    With no provider configured, no vectors are written and bb_ask answers from
#    keyword search over the FTS index — a supported mode, clearly labelled.
bb setup   # optional: configure an embedding provider
bb tool bb_ask --dir ~/my-project --args '{"query":"how does request authentication flow?"}'
```

No embedding provider is required to use `bb`. Without one, `bb index` writes no vectors and
`bb_ask` answers from the full-text index with lexical matches, reporting `similarity` as `null`
and naming the route as `keyword-fallback`. `bb doctor` prints the mode it is in and how to add a
provider. There is no local embedding model in the product: the built-in 50-dimension word-vector
fallback was removed because it covered 0.17% of the index while presenting itself as semantic
search, so a keyword answer is now declared as a keyword answer instead.

`bb index` reports what it actually did — files parsed, skipped and unchanged, symbols and relationships,
how long each phase took, and the final index health. The first run on a large repository takes minutes;
later runs only parse changed files. `bb index --force` rebuilds from scratch, and `bb index --changed`
does an incremental pass. The complete mode/flag matrix and every failure mode are in the
[indexing guide](docs/indexing/README.md).

---

## Linux notes

Linux-specific operational details, because this is the platform most installs run on:

- **Where data lives.** `~/.bb/projects/<sha1-of-realpath>/brain.db` (one database per indexed project),
  with the WASM parser cache under `~/.bb/wasm`. `bb projects` lists every project with its database path,
  size, counts and last index time; `bb projects --remove <id>` deletes one (`--force` skips the
  confirmation).
- **Read-only home, containers, CI.** `BB_DATA_DIR` relocates the whole data directory, which is the
  supported way to run where `$HOME` is read-only or where you want the index next to the repo:

  ```bash
  BB_DATA_DIR=/abs/project/.bb-data bb index /abs/project
  BB_DATA_DIR=/abs/project/.bb-data bb mcp --dir /abs/project
  ```

- **No root, no service.** Everything runs as your user. Config written by `bb setup` is `0600`; API keys
  are never printed in full (`bb setup show` shows a truncated fingerprint). There is no daemon to start —
  the MCP server runs over stdio for as long as the host keeps it open.
- **WAL needs a writable filesystem.** The database uses SQLite WAL mode; it needs a filesystem where
  `brain.db` and its `-wal`/`-shm` files can be created and renamed. Network filesystems with broken POSIX
  locking are not a supported data directory.
- **Headless and SSH.** Indexing and the CLI work without a display or TTY. Live progress is a redrawing
  line on a TTY and rate-limited milestone lines in a pipe/log (with ETA), so `ssh host bb index … | tee`
  stays readable.
- **CPU and memory.** The parse pool uses `min(cpus - 1, 12)` workers; one run per project is enough.
  `bb index --concurrency <n>` (1–64) or `BB_INDEX_CONCURRENCY` pins the worker count for a machine where
  you want to leave headroom. Memory scales with the worker count and file size; very large files are
  capped by the discovery rules described in [`docs/indexing/discovery-matrix.md`](docs/indexing/discovery-matrix.md).
- **Updating and removing.**
  - npm install: `npm install -g @backbencher/brain@latest`; `bb upgrade` tells you whether a newer release
    exists and prints the exact command, but deliberately does not replace its own files;
  - installer scripts: re-run the installer (or prefix `VERSION=…` to pin);
  - remove the program with `npm rm -g backbencher-brain` (or delete the release binary); remove `~/.bb`
    (or your `BB_DATA_DIR`) to delete every index and the embedding config.
- **WSL.** Use the Linux installer inside the WSL distribution; the index lives on the Linux filesystem, so
  index projects from inside the distro rather than across `/mnt/c` when you care about speed.

---

## CLI

```bash
bb --help                 # every command
bb <command> --help       # per-command options
bb help <command>         # same, via the help command
```

| Command | Purpose |
| --- | --- |
| `bb index [dir]` | Build/refresh the index (modes: full, `--changed`, `--resume`, `--post`, `--skip-post-processing`, `--file`, `--exclude`, `--concurrency`, `--force`) |
| `bb search [query]` | Search the index: modes `symbols` (default), `content`, `symbol`, `file` |
| `bb stats [dir]` | Counts only (files/symbols/relationships/embeddings) and the database path |
| `bb status [dir]` | In-flight/last-run state and per-phase timings (discovery, parse, db flush) |
| `bb health [dir]` | Index health and file freshness |
| `bb projects` | Every indexed project: DB path, size, counts, last index (`--remove <id>`, `--force`) |
| `bb setup` | Interactive embedding-provider setup (key validated before saving, written `0600`) |
| `bb setup show` | Print effective embedding config (key as truncated fingerprint only, never the full key) |
| `bb doctor [--dir] [--fix]` | Read-only diagnosis of embedding setup and index consistency (`--fix` repairs config permissions only) |
| `bb upgrade` | Report whether a newer `bb` is published and print the install command |
| `bb onboard [dir]` | Write the generated bb-tools section into `<dir>/AGENTS.md` |
| `bb tool <name> --args '<json>'` | Run one public tool with JSON arguments (the MCP surface, scriptable) |
| `bb mcp [--dir]` | Start the MCP server over stdio |
| `bb version` | Print the version (same as `bb -v` / `bb --version`) |
| `bb -v` / `bb version` | Print the version (same as `bb --version`) |

Global flags: `--verbose` (debug logs, per-file worker/WASM lines), `--quiet` (warnings/errors only).
A mistyped command suggests the closest real one and points to `bb --help`. `bb <command> --help` is
authoritative for that command's options; `bb help <command>` is the same. `bb docter` suggests `doctor`).
The full manual ships with npm installs and is available as `man bb` after `npm install -g @backbencher/brain`.

Example outputs are honest by construction: `bb status` shows the actual per-phase timings, `bb health`
reports a *sample* for freshness (and says so), and a run that stored fewer files than it discovered
reports the index as incomplete rather than exit 0 in silence.

### Help and manual

`bb <command> --help` shows that command's options. `bb help <command>` is the same.
The full manual ships with npm installs and is available as `man bb` after `npm install -g @backbencher/brain`.

### Fingerprint-only and permissions-only claims (M32)

`bb setup show` prints the key as its last-4 fingerprint only, never the full key.
`bb doctor --fix` mutates exactly one thing: file permissions of embedding config files to `0600`.

key as last-4 fingerprint only, never the full key

---

## MCP server and agent hosts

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

VS Code workspace (`<project>/.vscode/mcp.json`):

```json
{
  "servers": {
    "bb-brain": {
      "type": "stdio",
      "command": "bb",
      "cwd": "${workspaceFolder}",
      "args": ["mcp", "--dir", "${workspaceFolder}"],
      "env": { "BB_DATA_DIR": "${workspaceFolder}/.bb-data" }
    }
  }
}
```

When the CLI is installed globally, `command` is just `bb`. From a source checkout, use the absolute path
to `bin/bb` (Node) or `bun run src/mcp/server.ts` (Bun) — see the
[MCP, CLI and Indexer Guide](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/MCP_CLI_INDEXER_GUIDE.md) for host setup for Claude Code, Cursor, Zed and
opencode, plus the stdout-safety and stdio lifecycle rules.

`bb onboard <project>` writes a generated “use the bb tools” section into that project's `AGENTS.md` so an
agent host discovers the tools without being told. The section is generated from the registry (it cannot
name a tool that does not exist) and is idempotent.

### The sixteen public tools

`bb_search`, `bb_ask`, `bb_analyze`, `bb_patterns`, `bb_security`, `bb_doc`, `bb_visualize`, `bb_migrate`,
`bb_edit`, `bb_health`, `bb_index`, `bb_graph`, `bb_impact`, `bb_cross_language`, `bb_annotate`,
`bb_annotations`.

Read tools answer from the index and declare staleness; `bb_edit` is the only advertised mutation surface
and confines itself to the project, validates ASTs, writes atomically and reindexes. Key
[`docs/data/public-tools.json`](docs/data/public-tools.json) is the machine-readable contract (schemas,
defaults, examples, returns, errors, limitations, performance, safety and evidence guidance); the generated
human reference is [`docs/tools/`](docs/tools/). `bb --help` lists exactly these sixteen; the legacy tool
names retired before the first public release are documented in
[MCP_TOOL_MIGRATION.md](https://github.com/backbencher-hq/backbencher-brain/blob/main/archive/docs-pre-consolidation/MCP_TOOL_MIGRATION.md).

---

## Embedding providers (optional)

`bb` indexes without any provider; embeddings power `bb_ask`'s semantic ranking and nothing else. `bb_search` is lexical by design — it has no semantic mode, and no documentation should claim one.
When you want them:

- **`bb setup`** opens an interactive wizard: it validates the key against the provider, then writes
  the config with mode `0600`. The wizard prompts only once per provider and can be re-run any time.
- **`bb setup show`** prints the effective configuration and where each value came from, with the key
reduced to its last-4
fingerprint only — never the full key.
- **`bb doctor`** is read-only diagnosis of the embedding setup and index consistency; `bb doctor --fix`
  mutates exactly one thing: config file permissions back to `0600`.

Vectors are model-labeled and the ask path never compares across vector spaces: after adding a model,
run `bb index --force` to re-embed, or those rows are reported as not searchable instead of being
silently mixed. See EMBEDDINGS.md for the full provider list, precedence rules (env > `~/.bb/config.json`
> `bb.json`) and the `--force` behaviour.

## Language support

**50 languages**, all in discovery, parsing, relationship extraction and the cross-language
graph. Every one of the 14 relationship types is implemented or ruled inapplicable per lane,
and each lane's residuals are published — see the
[closure matrix](validation/m14/verification/LANGUAGE-MATRIX-EXTENDED.md):

Bash, C, C#, C++, Clean, Clojure, CSS, Dart, Elixir, Erlang, F#, Go, GraphQL, Groovy, Haskell, HCL, HTML,
Java, JavaScript, JSON, Julia, Kotlin, Lua, Make, Markdown, MATLAB, Nim, Objective-C, Perl, PHP, PowerShell,
Protobuf, Python, R, Ruby, Rust, Scala, SCSS, Solidity, SQL, Svelte, Swift, TOML, TypeScript, VB, VBA,
Vue, XML, YAML, Zig.

Each **analyzer** has exactly one canonical documentation page —
[`docs/analyzers/README.md`](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/analyzers/README.md) indexes all fifty —
covering its symbol contract, relationship ontology, supported/unsupported constructs, regex inventory,
complexity envelope, differential ground truth, corpus validation, mutation evidence and declared
limitations. That page is measured by `script/m14/verify-analyzer-docs.ts`; the implementation for
`<name>` is `src/ast/real-<name>-analyzer.ts` (`make` lives in `real-makefile-analyzer.ts`).

## Analyzer certification (second lanes)

Beyond the fifty shipped analyzers, ten second-lane analyzers have been worked against a
seven-criterion certification standard. **Seven are certified DONE (7 of 7): protobuf, lua,
graphql, clojure, php, scala and erlang.** julia, solidity and objective-c are 6 of 7 — the
criteria they do not meet are named in the table. The criteria:

1. **Contract closes on a lead re-run** — `denominator.ts` exits 0: the resolution buckets sum and both arms agree.
2. **Coverage printed, every excluded file reasoned** — both the RAW and net-of-external ratios on one line; every external row carries an `externalReason`, every `by_design` row a `bindingPolicy`.
3. **UNEXPLAINED = 0, or every remaining row named** — each gap row has a name and a mechanism to a file.
4. **Wrong-rate on ≥500 decided rows, with the falsification triad** — a measured wrong-rate plus the registry's three falsification arms (plant-target repoint, plant-text blank evidence, control-open clean re-read); an oracle's measurement strata alone are not the triad (LEDGER D11/D12/D21).
5. **No regex added** — the fix adds no regex construct (`no-regex-gate.sh`), counting lane helpers (D23).
6. **A mutant fails when the fix is reverted** — the falsifier is observed RED on revert, GREEN on restore.
7. **Docs match the code** — `docs/analyzers/<lang>.md` carries the measured state, not an earlier claim.

| analyzer | criteria met | audit |
|---|---|---|
| protobuf | 7 of 7 | [DONE-AUDIT.md](validation/second-lanes/protobuf/DONE-AUDIT.md) |
| graphql | 7 of 7 | [DONE-AUDIT.md](validation/second-lanes/graphql/DONE-AUDIT.md) |
| solidity | 6 of 7 — criterion 2 NOT MET (1,141 of 1,285 external rows unreasoned; 68 naming a project-declared target) | [DONE-AUDIT.md](validation/second-lanes/solidity/DONE-AUDIT.md) |
| lua | 7 of 7 | [DONE-AUDIT.md](validation/second-lanes/lua/DONE-AUDIT.md) |
| php | 7 of 7 | [DONE-AUDIT.md](validation/second-lanes/php/DONE-AUDIT.md) |
| clojure | 7 of 7 | [DONE-AUDIT.md](validation/second-lanes/clojure/DONE-AUDIT.md) |
| erlang | 7 of 7 | [DONE-AUDIT.md](validation/second-lanes/erlang/DONE-AUDIT.md) |
| scala | 7 of 7 — criterion 4 MET (16,367 decided / 1,586 wrong / 9.690% + D12 triad PASS); 182 wrongly bound rows remain open defect 4 | [DONE-AUDIT.md](validation/second-lanes/scala/DONE-AUDIT.md) |
| julia | 6 of 7 — criterion 3 NOT MET (7,855 unexplained); criterion 4 MET via D26 triad | [DONE-AUDIT.md](validation/second-lanes/julia/DONE-AUDIT.md) |
| objective-c | 6 of 7 — criterion 4 NOT MET (clang header oracle covers one edge class, no per-row verdict, reads no store) | [DONE-AUDIT.md](validation/second-lanes/objective-c/DONE-AUDIT.md) |

Where a contributor should start: most of the remaining shortfall is **not** analyzer work. The
shared indexer passes carry six defects (plus 4b) proven across six documents, each with its own
falsifier — see [PROPOSAL-indexer-plumbing.md](docs/second-lanes/PROPOSAL-indexer-plumbing.md) for
the per-defect files and row counts and
[APPLY-ALL-README.md](docs/second-lanes/APPLY-ALL-README.md) for the one consolidated patch
(`docs/second-lanes/APPLY-ALL-indexer-plumbing.patch`, **not applied**). Defect 2 is one call and
unlocks clojure's qualified calls; defect 4b moves ~5,475 erlang rows. The narrative history is
[LEDGER.md](docs/second-lanes/LEDGER.md) §1.50–§1.76; the store-vs-corpus cross-check is
[REGRESSION-AUDIT.md](validation/second-lanes/REGRESSION-AUDIT.md).

**This table is an index, not the authority.** The **per-lane `DONE-AUDIT.md` is the
authority**, not this README; where this table and an audit disagree, the audit wins. The full
per-criterion grid is [`docs/second-lanes/DONE-AUDIT.md`](docs/second-lanes/DONE-AUDIT.md), with
the short index in [`docs/second-lanes/INDEX.md`](docs/second-lanes/INDEX.md).

## Editor and IDE

The same index powers an LSP 3.18 server — `dist/lsp/server.js --stdio`, shipped in the npm
package — and four editor integrations under [`ide/`](https://github.com/backbencher-hq/backbencher-brain/tree/main/ide):

- **VS Code family** (VS Code, Cursor, Antigravity): the `bb_lsp-vscode` extension (one VSIX)
  provides hover with evidence tier and staleness, go-to-definition, references, document
  symbols, workspace symbols and call hierarchy.
- **Zed**, **Helix** and **JetBrains** (via LSP4IJ): manifests and configuration templates that
  point the editor at the same server.

They are complements to your editor's own language servers, by declared design: **no completion,
no diagnostics, no rename** — navigation, graph and evidence only
([honesty contract](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/IDE-HONESTY-CONTRACT.md)).
The server serves **52 languages**, declared in one place —
[`src/lsp/launch_languages.ts`](src/lsp/launch_languages.ts). A file outside that set receives a
declared not-indexed answer, never a guess. Three of the 52 ride an existing analyzer rather than
adding one: TSX is served by the TypeScript analyzer, Sass by the CSS analyzer, and Terraform by the
HCL analyzer. `.m` is ambiguous between MATLAB and Objective-C and is resolved by content, not by
extension.

Claim levels are per feature and per editor. The two that matter for reading this table are:

- **I1 (protocol-verified)** — the feature passes the reference LSP client harness
  (`script/m24/lsp_harness.ts`) against a seeded fixture index, with positive and negative cases,
  within the declared latency budget. This is the level every shipped language carries.
- **I3/I4 (editor- and fork-verified)** — a recorded run in a pinned editor build. I3 is verified for
  VS Code only (`validation/m26/results/X1.json`, 50/50); Neovim is blocked on a missing binary,
  and JetBrains, Zed and Helix hold I2 wire-level verification. A level is never inherited: an
  editor without a pinned run is not claimed. Per-editor status is in
  [`ide/README.md`](ide/README.md) and [`docs/m27/FORK-CAPABILITY-MATRIX.md`](docs/m27/FORK-CAPABILITY-MATRIX.md).

Per-request-ID claim levels are in
[`docs/m24/TOOL-DOC.md`](docs/m24/TOOL-DOC.md).

---

## Embeddings (optional)

The `bb_ask` tool (and semantic search) uses embeddings. With no provider configured, no vectors are
written and `bb_ask` answers from the full-text index (`brain_symbol_content_fts`, built over every
indexed symbol) with lexical matches, reporting `similarity` as `null` rather than a number. This is
the supported **keyword-only** mode, not a degraded install: `bb doctor` reports it as
`KEYWORD-ONLY mode`, and `bb health` reports the embedding coverage actually present. There is no
local embedding fallback — the built-in 50-dimension word-vector space was removed because it
covered 0.17% of symbols while presenting itself as semantic search.

`bb setup` starts from your API key: it detects the
provider from the key, lists the embedding models that key can actually use, lets you pick one (or type a
model id by hand), and validates the selection with one live `/embeddings` call before saving the config
`0600`. NVIDIA NIM's free, rate-limited tier is the built-in path; OpenRouter currently lists no embedding
models, so a custom endpoint plus a manual model id is its escape hatch. Skipping is remembered, and
`bb setup` / `bb setup reset` change or remove the choice later. A model change is reconciled on the next
`bb index`: stored symbols are re-embedded in place with the new model (no re-parse), and old vectors are
replaced; `bb index --force` remains the full-rebuild path. Vectors from different models or dimensions are
never compared. The full guide,
precedence rules and every `BB_EMBEDDING_*` variable are in [EMBEDDINGS.md](EMBEDDINGS.md) and
[`docs/indexing/embeddings.md`](docs/indexing/embeddings.md).

The only network calls the product makes are the embedding provider you configure and the update check in
`bb upgrade`. Your source code is never uploaded, and there is no telemetry.

---

## Documentation map

| Document | Read it for |
| --- | --- |
| [`docs/README.md`](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/README.md) | the documentation index (start here if not sure) |
| [`docs/indexing/README.md`](docs/indexing/README.md) | the flag matrix, what each indexing mode does, how to read a run's report |
| [`docs/indexing/resume.md`](docs/indexing/resume.md) | interrupt/checkpoint/resume and the `skipped-unchanged` trap |
| [`docs/indexing/performance.md`](docs/indexing/performance.md) | measured timings, why a big repo takes time, what is **not** measured |
| [`docs/indexing/troubleshooting.md`](docs/indexing/troubleshooting.md) | worker-pool failures and other common errors |
| [`docs/indexing/environment-variables.md`](docs/indexing/environment-variables.md) | every `BB_*` variable and whether it is a user knob |
| [`docs/indexing/discovery-matrix.md`](docs/indexing/discovery-matrix.md) | exactly what is scanned (and what is not), case by case |
| [`docs/ARCHITECTURE.md`](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/ARCHITECTURE.md) | module layout, evidence and mutation contracts |
| [`docs/GRAPH_ENGINE.md`](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/GRAPH_ENGINE.md) | what each relationship edge means and how it is resolved |
| [`docs/tools/`](docs/tools/) | the generated per-tool reference (schemas, examples, errors, limits) |
| [`docs/analyzers/README.md`](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/analyzers/README.md) | the 50 analyzer pages |
| [`docs/MCP_CLI_INDEXER_GUIDE.md`](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/MCP_CLI_INDEXER_GUIDE.md) | the end-to-end operational lifecycle (CLI/MCP parity, host setup, evidence semantics) |
| [`EMBEDDINGS.md`](EMBEDDINGS.md) | the shipped embedding setup guide |
| [`CHANGELOG.md`](CHANGELOG.md) | release history and removed aliases |
| `man bb` | the CLI manual, installed with the npm package |

---

## Architecture and verification

`src/ast/` parses languages into the evidence substrate; `src/storage/` persists canonical `brain_*` tables
in a per-project SQLite database; `src/intelligence/` contains the search, semantic, graph, analysis,
pattern, security, documentation, visualization, migration, edit and health engines; `src/mcp/` and
`src/cli/` are thin adapters over the same registry and handlers. Read-only tools never refresh implicitly.
`bb_edit` is the only advertised mutation surface. See [ARCHITECTURE.md](https://github.com/backbencher-hq/backbencher-brain/blob/main/docs/ARCHITECTURE.md).

The engine and indexer suites run under both runtimes — Node (compiled `dist/`, better-sqlite3) and Bun
(`src/`, `bun:sqlite`):

```bash
npm run build
npx tsx script/verify-engine.ts       # parser surface
npx tsx script/verify-index.ts        # indexer, store, resume, health
npx tsx script/verify-embed.ts        # embeddings
npx tsx script/verify-cli-surface.ts  # CLI surface
npm test                              # engine + schema + tool registry + public surface
npm run docs:verify                   # generated tool docs and documentation truth
npm run verify                        # deep product-truth tier (read-only, parallel)
npm run verify:pr                     # the fast PR/CI bar (35 gates)
```

Documentation numbers are enforced rather than remembered: the indexing pages are gated against `src/`,
the per-tool references are generated from the registry, each analyzer page is measured against its
template, and `script/m14/verify-doc-truth-emissions.ts` fails when an analyzer page contradicts the
analyzer's emitted relationships.

---

MIT licensed. Repository: [github.com/backbencher-hq/backbencher-brain](https://github.com/backbencher-hq/backbencher-brain).
