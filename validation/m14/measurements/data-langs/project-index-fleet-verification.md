# Project-index fleet verification (data-languages lane)

Verifies `6b3df2b36` ("index: resolve the project-index wasm from the layout that
actually runs") from the callers that consume the index, and audits the three
parallel tables that must all carry a language before its index is real.

Store used: isolated `BB_DATA_DIR=.tmp-data-langs/bb-data`. The main `~/.bb` store
was NOT measured (it holds zero relationships after a failed forced reindex).
Binary: `node bin/bb`, i.e. the `dist/` layout the fix targets.

## 1. Does the project index build for `.scss`? YES.

Corpus: 60 `.scss` + 6 `.css` files from bootstrap (66 total).

    [INFO] [parallel-indexer] project index built {"ext":".scss","files":60,"types":34}

Pre-fix this line never fired. Falsifier, the exact pre-fix expression:

    repoRoot = dist/../..
      -> <corpus-root>/mcp
      -> <corpus-root>/mcp/wasm/tree-sitter-scss.wasm = MISS
    post-fix first-that-exists
      -> <corpus-root>/mcp/backbencher-brain/wasm/tree-sitter-scss.wasm = HIT

## 2. Is it the SCSS spec, or the Solidity fallback? SCSS.

Built the same 60 files through `buildProjectIndexFromDisk` twice and compared:

| spec | typeKinds | symbolNames | members | sample types |
|---|---|---|---|---|
| `SCSS_DECLARATION_SPEC` | 34 `{module:34}` | 69 | 35 | `_accordion.scss`, `_alert.scss`, ... |
| `SOLIDITY_DECLARATION_SPEC` (control) | 0 | 0 | 0 | (none) |

Production logged `types: 34`. SCSS yields 34, Solidity yields 0, so the production
number can only be the SCSS spec. The `.scss`-indexed-with-Solidity defect the file's
comments record is NOT present at this commit.

## 3. L-2b (`da9ddcf2d`) re-verified on a real corpus: holds, and is not vacuous.

| measure | value |
|---|---|
| non-`contains` edges with a non-code-language target | 215 |
| ...of those, same-file | 215 |
| same-file non-code edges still refused | **0** |
| cross-file non-code edges still refused (the guard) | 57 |
| of those 57, actually same-file (a leak) | **0** |

So the exemption is live (215 same-file edges survive) and the guard still guards
(57 cross-file refusals, none of them a same-file leak). Canonical unresolved on this
corpus: 0.

## 4. Three-table audit: TWO live asymmetries (`java`, `javascript`)

An index needs three entries keyed by the same language: `PROJECT_INDEX_EXTENSIONS`
(the extension), `wasmByLang` (the grammar), `specByLang` (the rules). The loop skips
a language when its wasm is missing, and falls back to Solidity when its spec is
missing.

| language | ext entry | wasm | spec | verdict |
|---|---|---|---|---|
| clojure/cpp/dart/fsharp/protobuf/python/ruby/scss/solidity/typescript | yes | yes | yes | ok |
| **java** | yes | **NO** | yes | index never built; `JAVA_DECLARATION_SPEC` is dead code |
| **javascript** | yes | **NO** | yes | index never built; `JAVASCRIPT_DECLARATION_SPEC` is dead code |

Both verified twice: by direct inspection of the two blocks (no `java:`/`javascript:`
key in `wasmByLang`), and empirically — indexing a 3-file `.java` corpus and a 3-file
`.js` corpus emits every other log line but never `project index built`.

Impact is asymmetric between the two:

* **java is the real defect.** `real-java-analyzer.ts` reads `projectIndex` 61 times.
  The spec exists, the wasm exists (`wasm/tree-sitter-java.wasm`), the extension is in
  the table — only the `wasmByLang` entry is absent, so every one of those 61 reads
  has always been `undefined`. One line fixes it.
* **javascript is mostly latent.** `real-javascript-analyzer.ts` reads `projectIndex`
  twice, and `.js` is in `CLAIM_ONLY_INDEX_EXTENSIONS`, which already builds only on a
  whole-tree walk. Lower value, but it is the same missing entry.

Note this is the MIRROR of the `.scss`/`.groovy` defect the file warns about twice:
those were extension-without-spec (wrong rules); these are extension-and-spec-without-
wasm (no index at all). The file's own rule — "a lane is wired when BOTH halves
exist" — needs a third half, because a spec with no grammar is equally inert.
