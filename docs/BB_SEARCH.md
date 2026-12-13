<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the hand-written reference for bb_search: the four modes, every
  option and its mode scope, the output shapes, the declared bounds, the staleness
  behaviour, and the verification commands that prove them.
WHO IT IS FOR — callers of bb_search through any MCP host, the CLI (`bb tool bb_search`),
  and the owner maintaining the search engines.
EDIT TOGETHER WHEN THIS CHANGES — src/mcp/tools/bb_search/{descriptor,handler}.ts,
  src/intelligence/search/{symbol,content,regex}-search.ts, regex-scan-worker.ts,
  script/tool-docs/curation/bb_search.ts, docs/tools/bb_search.md (generated),
  script/verify-search-modes.ts, script/m13/verify-search-*.ts.
-->

# bb_search Reference

`bb_search` retrieves indexed code and, in `mode:"file"`, reads one indexed file's
current source. Symbol/content/symbol modes query the indexed `brain_symbol` /
`brain_file` tables; file mode is the deliberate source-retrieval exception.

> **Semantic mode: NONE.** `bb_search` has **no** semantic/vector mode. Its modes
> are `symbols` / `content` / `symbol` / `file` — all lexical or exact. Semantic
> (vector) retrieval is **`bb_ask`-only**. `regex:true` routes `symbols` mode
> through a bounded name-pattern scan; it is still lexical.

## Modes

| Mode | Engine | What it searches | Ranking |
| --- | --- | --- | --- |
| `symbols` (default) | `symbol-search.ts` | Indexed symbol **names**, with exact/prefix/substring phases | relevance, production-before-tests, complexity, path, name |
| `symbol` | `ASTEngine.findSymbol` | One exact indexed symbol's record(s), with byte bounds and the source slice those bounds name | exact name, optional `filePath` disambiguation |
| `content` | `content-search.ts` | Indexed symbol corpus: name + qualified name + **docstring + stored bounded body** | name-weight phrase hits, or the terms route (bm25 when the maintenance trigram index exists) |
| `file` | handler | One indexed project-relative file's current source | exact path |
| `regex` | `regex-search.ts` via `regex:true` | Indexed symbol names matched against a JS `RegExp` source | production-before-tests, complexity, path, name |

`regex` is reachable only through `symbols` mode with `regex: true`. `symbol` mode
**pages**: an omitted `limit` is a declared default page of 15 (`pageLimit`, with
`pageLimitIsDefault: true`), and `truncated`/`truncationReason: "page-limit"`/
`nextOffset` say whether that page is the whole match set; `totalMatches` always
names the true set size. `file` mode requires an indexed project-relative
`filePath`. Empty queries, path escapes and unindexed file paths are refused at
the public boundary.

## Options (and which modes honour them)

An option a mode does not honour is REFUSED with a message naming that mode's
accepted set — never silently ignored.

| Option | Type | Default | Modes | Behaviour |
| --- | --- | --- | --- | --- |
| `mode` | `"symbols" \| "content" \| "symbol" \| "file"` | `symbols` | all | retrieval mode |
| `query` | string | — | symbols, content, symbol | search term; in symbol mode an alias for `symbolName`; a `RegExp` source when `regex:true` |
| `symbolName` | string | — | symbol | exact symbol name |
| `filePath` | string | — | symbol, file | symbol disambiguation; file-mode target (project-relative) |
| `limit` | number | 15 | symbols, content, symbol | page size, 0–2000; `0` returns no rows, `>2000` is refused (never clamped); symbol mode without `limit` uses a declared default page of 15 (`pageLimitIsDefault:true`) — `totalMatches` still names the whole set |
| `offset` | number | 0 | symbols, content, symbol | pagination offset (symbol mode with `limit`) |
| `language` | string | — | symbols, content | case-insensitive filter against the indexed language vocabulary; an unknown value is an error naming the vocabulary |
| `symbolKind` | string | — | symbols, content | case-insensitive filter against the indexed `symbol_type` vocabulary; an unknown value is an error |
| `includeContent` | boolean | false | symbols | attach a snippet per result (engine cap 12 lines; the symbols text renderer shows 8) |
| `exact` | boolean | false | symbols | whole-name match only; obeys `caseSensitive`; cannot be combined with `regex` |
| `caseSensitive` | boolean | false | symbols | case-sensitive matching across exact, prefix and substring phases (byte-exact for ASCII and for names containing non-ASCII); default folds every Unicode case pair |
| `regex` | boolean | false | symbols | treat `query` as a JavaScript `RegExp` source matched against names |
| `refresh` | boolean | auto | symbols, content, symbol | `false` opts out of the bounded inline auto-refresh of stale files; `file` never auto-refreshes and refuses this option |

## Output

**`symbols`** is text: one line per match — `name [kind] file:line (language)` plus
`[STALE]` and a snippet when requested — followed by a machine-readable match-set
line:

```
[match-set] searchMode=symbols totalMatches=25 returned=5 truncated=false staleCount=0
```

`totalMatches` is the size of the ranked match set the page was cut from;
`returned` is the page; `truncated` is true when a bound cut the answer, and
`truncationReason` names which (`candidate-cap:<phase>`, `noise-filter`,
`page-limit`). Those are different facts and the line keeps them apart: a
`page-limit` means there is more of the SAME set to page through, while a
candidate cap means matches were never transferred.

When a **candidate cap** fires the count is a **floor**, not a total, and the
field is renamed to say so:

```
[match-set] searchMode=symbols totalMatchesAtLeast=29667 returned=2000 truncated=true ... totalMatchesComplete=false
```

The candidate budget scales with `offset + limit`, so a capped count moves with
the page (`limit:2000` → 29,667 rows vs `offset:19000` → 80,937 on the same
index). It is labelled rather than replaced because computing the true size means
scanning the whole corpus on every page — the cost the cap exists to avoid. A cap
is the **only** thing that makes the number a floor: the noise filter drops rows
the query matched from an otherwise complete set, so that case keeps an exact
count with a `noise-filter` reason.

**`content`** is JSON:

- `searchMode: "content"`, `query`, `total` (match set), `returned` (page),
  `truncated`, optional `truncationReason`, and the PAGE bound declared apart
  from the scan bound: `pageCut` (true when this page is not the whole match set)
  and `nextOffset` (the offset that continues it, `null` at the end). `truncated`
  is true when EITHER bound fired; `pageCut` answers "is there more of this set",
  which `truncated` alone could not (a short page used to carry
  `truncated: false` beside `total: 4, returned: 1`)
- `matchMode`: `phrase` when the query appeared verbatim, `terms` when nothing
  matched verbatim and the query's content words were matched instead
- `termMatch`: on the terms route, `{ queryTerms, topMatched }` — the words that
  carried the best hit
- `bodyCoverage`: `{ withBody, symbols, ratio }` — how much of the corpus has a
  searchable stored body. A project indexed before bodies were stored reports
  `withBody: 0`, so "nothing matched" is distinguishable from "nothing could match"
- `staleCount` / `freshCount` / `pageStaleCount` (page-local, compatibility alias
  included) and a `freshness` block
- `results[]` rows: `file`, `fileId`, `line`, `column`, `context`, `symbolName`,
  `symbolType`, `language`, `matchType: "content"`, `snippet`, `complexity`,
  `stale`, `_relevance`

**`symbol`** is JSON: `matches[]` with `id`, `fileId`, `absolutePath`,
`name`, `symbolType`, `lineStart`, `byteStart`, `byteEnd`, `language`,
`relativePath`, `stale`, `source` and `sourceTruncated`; plus `found`,
`totalMatches` (the TRUE match-set size), `returned` (this page), `pageLimit` and
`pageLimitIsDefault` (the bound that actually applied, and whether it was ours),
`truncated`/`truncationReason`, `nextOffset`, and a `freshness` block.

`symbol` mode **pages**. An omitted `limit` used to mean "the complete match set",
which for a common name is an unbounded answer — a symbol declared 7,839 times
came back as a 4.4 MiB payload in 15 s. The default is now a declared page of 15,
and a caller who wants more passes `limit` (the door still refuses above 2,000).
Two independent bounds apply and are named separately: the page limit
(`truncationReason: "page-limit"`) and a serialized-payload ceiling
(`"payload-byte-cap"`, with `payloadChars`/`payloadMaxChars` reported). `offset`
is honoured whether or not `limit` is given. The exact-symbol mode returns the symbol's SOURCE, not only
its record: `source` is the bytes between the indexed `byteStart`/`byteEnd`,
bounded to 2,000 characters, and `sourceTruncated` declares any cut (the bound,
or a file shorter than the indexed span). `sourceUnavailable` names why the
slice could not be read when that happens. A caller that asked for the exact
symbol no longer needs `file` mode (which returns the whole file, up to 100,000
characters) to see its body.

**`fileId` identity.** Every mode reports a file as the indexed file-row id
`<projectId>:<relativePath>` — the same value `content` and `file` modes report —
so a consumer can join the modes on one identity. `symbol` mode separately
publishes the machine path as `absolutePath`; no mode's `fileId` is a filesystem
path. `symbols` mode is text and has no `fileId` field.

**`file`** is JSON: `searchMode: "file"`, project-relative `file`, indexed
`fileId`, `language`, current `content`, `contentLength`, `truncated` (hard
100,000-character cap on the returned content), `totalMatches: 1`, `stale`, and a
file-scoped `freshness` block.

## Contents vs freshness

`file` mode reads current bytes from disk for an indexed path and compares them
with the indexed hash, so its `stale` flag is a measured comparison. The other
modes search the index; their rows carry `stale: true` when the file changed or
disappeared after indexing. `symbol` mode's `source` slice is read from the
current file at the INDEXED byte bounds: when the row is `stale` those bytes may
no longer belong to the indexed symbol, and the `stale` flag is what says so. Stale/missing files are flagged, never dropped, and
the freshness block's remediation names the manual repair (`bb index --changed`,
or `bb index --file "<file>"` for file scope).

`symbols`, `content` and `symbol` auto-refresh the stale files they touch within a
bounded budget (25 files / 2 MiB by default) before answering and declare the
decision in `autoRefresh`; `BB_NO_AUTO_REFRESH=1` or `refresh:false` disables it.
`file` mode never auto-refreshes — its remediation says so and names the manual
command, because it does not accept `refresh`.

## Bounds and failure modes

- Candidate caps scale with the page and are reported as `truncated` with a
  `truncationReason`; a short page is never presented as a complete one, and a
  capped count is labelled `totalMatchesAtLeast` rather than presented as exact.
- A PAGE cut is its own declared bound in every paging mode (`page-limit`, plus
  `pageCut`/`nextOffset` in `content` and `nextOffset` in `symbol`/`symbols`), so
  "there is more of this set" is readable without inferring it from a reason
  string. A genuinely empty match set still says `no results`; an empty PAGE over
  a non-empty set says so and names the count.
- Content scans are bounded by phase caps on large corpora; a capped phase sets
  `truncated`. The match rule is the documented four fields (name, qualified
  name, docstring, stored body) on BOTH the classic and the bounded path — a name
  hit never suppresses the body phase, so a body-only word is reachable whether
  or not a symbol name also matched (SRCH-011).
- Regex matching scans at most 20,000 candidate names and runs under a 2,000 ms
  matching budget enforced by terminating the worker. A cut scan returns a
  declared bounded answer ("this is NOT a complete answer"), never a silent empty
  page, and its count is a FLOOR — `totalMatchesAtLeast` with
  `totalMatchesComplete:false` — so a match that sorted past the cap cannot read
  as an unqualified miss (SRCH-012). Worker startup is not charged to the
  matching budget.
- `symbol` mode with a `filePath` the index does not contain is a named refusal
  (`filePath is not indexed: <path>`), not an empty success — an unknown file and
  a file with no such symbol are different answers.
- An invalid pattern raises a named `InvalidRegexError` (through MCP: `isError`
  with `invalid regex "<pattern>": <reason>`), before the index is opened.
- `exact` + `regex` is refused; `limit > 2000` is refused; unknown
  `language`/`symbolKind` values are refused with the indexed vocabulary.
- A content read never creates schema in the index database. The durable trigram
  search index, when present, is built by maintenance; the ranking table a query
  needs lives in the connection's temp schema.

## Determinism

Ranking is computed over the full candidate set collected from the query phases,
then sorted with a locale-independent tie-break and paginated. Regex results are
deterministic for the same pattern and corpus; a worker that cannot start runs the
same matching loop inline and declares `unisolated-scan`.

## Verification

```bash
# The two gates this tool owns. `bounds-gate.ts` asserts what a match COUNT means
# (SRCH-002/003/004/006/008/009); `contract-gate.ts` asserts the three mode
# contracts a second sweep measured (SRCH-011/012/013) on BOTH content paths — the
# giant corpus is required for SRCH-011/012, which a small fixture cannot reach.
BB_DATA_DIR=$PWD/validation/tools/bb_search/bbdata BB_NO_AUTO_REFRESH=1 \
  npx tsx validation/tools/bb_search/work/bounds-gate.ts \
  $PWD/validation/tools/bb_search/work/project-cap $PWD/validation/tools/bb_search/work/project
BB_DATA_DIR=$PWD/validation/tools/bb_search/bbdata BB_NO_AUTO_REFRESH=1 \
  npx tsx validation/tools/bb_search/work/contract-gate.ts \
  $PWD/validation/tools/bb_search/work/project "" <corpus-root>/bettercap $PWD/.bbdata-readonly
BB_DATA_DIR=$PWD/validation/tools/bb_search/bbdata BB_NO_AUTO_REFRESH=1 \
  bun --preload ./validation/tools/bb_search/work/harness-redirect.ts ./script/verify-search-modes.ts
BB_DATA_DIR=$PWD/validation/tools/bb_search/bbdata BB_NO_AUTO_REFRESH=1 \
  bun --preload ./validation/tools/bb_search/work/harness-redirect.ts ./script/m13/verify-search-honesty.ts
BB_DATA_DIR=$PWD/validation/tools/bb_search/bbdata BB_NO_AUTO_REFRESH=1 \
  BB_CORPUS_ROOT=<corpus-root> \
  bun --preload ./validation/tools/bb_search/work/harness-redirect.ts ./script/m13/verify-search-corpus.ts
bun --preload ./validation/tools/bb_search/work/harness-redirect.ts ./script/m13/verify-search-docs.ts
npx tsx validation/tools/bb_search/work/regex-edge-tests.ts
npx tsx script/tools/verify-regex-policy.ts
npx tsx script/verify-tool-docs.ts --only bb_search
```

`script/m13/verify-search-e2e.ts` exercises both transports (compiled CLI and a
real MCP stdio session) and `script/m15/verify-search-complete.ts` is the
behavioural gate; both pass the parent environment through to spawned servers so
`BB_DATA_DIR` reaches them.

## Migration from bb_select

`bb_select` was removed from the public surface. Exact single-symbol retrieval is
`mode:"symbol"`; exact file retrieval is `mode:"file"` with `filePath`.
