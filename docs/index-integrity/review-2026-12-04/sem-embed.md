# SEM-EMBED — is the local-embedding removal and the three-state contract actually complete?

Review date: 2026-12-04 · Lane: sem-embed · Repo: `<corpus-root>/mcp/backbencher-brain` @ `main` (HEAD `825c16031`)
Live index (read-only, never opened for write):
`file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1`

**STATUS: complete**

---

## 1. Verdict

1. **The removal succeeded in `src/` and in the data — and fails at the two surfaces a user actually touches.** No code path constructs, writes or compares a local-space vector; `local-word-vectors-v3` rows are **0**. But `bb doctor` on a keyless install prints the retired claim *"semantic search uses local word vectors (50-dim, keyword-level)"* and exits **1**, and the `bb_ask` tool descriptor still promises *"a capped local 50-dimension fallback runs"*.
2. **State 3 (no-key = supported mode, not an error) is refuted at the exit-code level.** `doctor.ts:298` still emits `no-config` at `severity: "fail"`, so `healthy` is false and `cli/index.ts:1447` sets `process.exitCode = 1` — measured `rc=1` on a keyless fixture, while the same report says *"Keyword-only mode is fully supported — nothing is broken."*
3. **`tfidf-v1` is not a retrieval space at all.** It is written on every keyless run (20,135 rows, `vector_dimension` = the symbol's distinct-token count, 1–28), excluded from every read path, and counted as "embeddings" in the `bb index` headline — so 66% of the number the summary prints is unreachable.
4. **`local-embed.ts` is 54 of 131 lines dead (41%)**, and the comment that justifies keeping `BASE_WORDS` is factually wrong: `contentQueryTerms` uses its own `QUESTION_FRAME_WORDS`, never `baseVocabulary()`.
5. **The docs are stale where they matter most, and a live gate keeps them that way**: `script/verify-embedding-docs.ts:219-223` *asserts* that `EMBEDDINGS.md` names the local label and shows a query against it, so the gate enforces documentation of a space that no longer exists.

---

## 2. What is genuinely DONE, with evidence

Each claim below was re-measured in this lane; the command is quoted so it can be re-run.

### 2.1 No local-space vector is constructed anywhere in `src/`

`src/brain/semantic/local-embed.ts` is 131 lines and its only executable export used by product code is the tokenizer. The vector constructor (`wordVector`), the dimension constant and the vocabulary builder are gone:

```
$ grep -rn 'LOCAL_VECTOR_DIMENSION' src script test dist
src/brain/semantic/local-embed.ts:31   (comment: "The constant `LOCAL_VECTOR_DIMENSION` is GONE")
src/brain/semantic/embedding-diagnosis.ts:477 (comment)
→ 0 live definitions
$ grep -rl 'wordVector' src
→ only parallel-indexer.ts:3501 (a comment referring to it)
```

`engine.ts:8-11` states the module imports **nothing** from `local-embed`, and that is true — `grep -n 'local-embed' src/brain/semantic/engine.ts` matches only comments.

### 2.2 `engine.embed()` / `embedMany()` have no fallback layer and return `[]`

- `src/brain/semantic/engine.ts:276-290` — LAYER 2 removed; `embed()` returns `[]` when no provider produced a vector.
- `src/brain/semantic/engine.ts:556-566` — same for `embedMany()`; `opts.allowLocalFallback === false` short-circuits at `:554`.
- `engine.ts:95-97` — `getLastEmbeddingModel()` returns `"none"`, not a local label, so no reader can filter to a local space by accident.

### 2.3 The read path declares a keyword answer instead of a fake similarity

`src/intelligence/search/semantic-search.ts`:

| line | behaviour |
|---|---|
| `:311-330` | `localQueryVector()` removed; the tombstone states the measurement |
| `:365-380` | provider timeout → `embeddingBound.fellBackTo = "keyword-fallback"` → `keywordFallback(... "embedding-timeout")` |
| `:383-389` | empty `queryVector` → `"no-query-vector"` → keyword fallback |
| `:399-406` | all-zero vector → `"degenerate-query-vector"` → keyword fallback |
| `:443-462` | `planEmbeddingSpaces()` no longer has a local arm; `configuredModel === null` → `compareModel = null` |

`embedding-spaces.ts:111-117` and `:132-161` delete the `localSpace`/`localCoverage` arm outright, and `:27-28` keeps `tfidf-v1` out of dense cosine.

### 2.4 The data-level removal is complete

```
$ sqlite3 "file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1" \
    "SELECT COUNT(*) FROM brain_semantic_embedding WHERE embedding_model LIKE '%local%';"
0
```

The reconcile/cleanup path is still guarded so old indexes converge: `parallel-indexer.ts:9783-9798` deletes rows labelled `SemanticEngine.LEGACY_LOCAL_MODEL_LABEL` and logs *"embeddings: removed N row(s) of the retired local-word-vectors-v3 space"*.

### 2.5 The two label constants are correctly narrowed

- `engine.ts:55` `LEGACY_LOCAL_MODEL_LABEL = "local-word-vectors-v3"` — the string must survive, because old indexes hold rows under it and the consistency guard has to *name* them. This is correct, not residue.
- `engine.ts:56-62` `LOCAL_MODEL_LABEL` is a `@deprecated` alias. Its only remaining reason to exist is the doc gate (see SEM-11).

### 2.6 `bb index` progress no longer pretends the parse bar is the whole run

`src/cli/index-progress.ts:23-45` documents the fix and the code matches: the parse ETA is labelled as the parse ETA, and the derived half is an honest indeterminate `[k/10] <name> (elapsed Ns)` spinner (`:338-356`) with no fabricated number. `emitPhaseLine` (`:166-169`) switches the display when the indexer announces a phase.

---

## 2b. Trace census — every surviving trace, classified

Search set: `local-word-vectors`, `LOCAL_MODEL_LABEL`, `LEGACY_LOCAL_MODEL_LABEL`, `local-embed`, `initLocalModel`, `baseVocabulary`, `projectVocabulary`, `tokenizeForEmbedding`, `LOCAL_VECTOR_DIMENSION`, `tfidf-v1`, `local/tfidf`, `50-dim`.

```
$ for d in src script test validation dist docs README.md EMBEDDINGS.md package.json; do
    grep -rlE '<set above>' "$d" | wc -l; done
  src: 21   script: 29   test: 1   validation: 110   dist: 7
  docs: 60  README.md: 0  EMBEDDINGS.md: 1  package.json: 0
```

Classification key: **(a)** live code that still runs · **(b)** comment/history only · **(c)** dead export nothing imports · **(d)** stale built artifact in `dist/` · **(e)** doc claim that is now false.

### `src/` — 21 files, all classified

| class | files | notes |
|---|---|---|
| **(a) live code** | `semantic/engine.ts` (no-local guards `:95-97`, `:102-116`, `:276-290`, `:556-566`); `semantic/embedding-spaces.ts` (`NON_DENSE_MODELS:32`, null-`compareModel` `:132-161`); `intelligence/search/semantic-search.ts:146,160,357-462,509`; `intelligence/search/content-search.ts:32,945` (the **only** real `tokenizeForEmbedding` caller); `ast/parallel-indexer.ts` (tfidf write `:3703-3721`, legacy delete `:9783-9798`, exclusions `:10289,10336`); `setup/doctor.ts:382-386` (legacy rows named); `cli/index-progress.ts:733-780` (verdict, no percentage) | 10 files |
| **(b) comment / history only** | `brain/semantic/embedding-spaces.ts` (tombstones `:111-117`, `:132-161`); `semantic/embedding-diagnosis.ts:139-148,238,436-447,477-483`; `semantic/openai-embed.ts:630`; `brain/schema-ddl.ts:443`; `brain/semantic/vector-binary.ts:26`; `setup/embedding-setup.ts:426-430`; `setup/setup-wizard.ts:483-487`; `ast/parallel-indexer.ts` (many, e.g. `:2797,3162,3501,3535,3594,9783-9791`); `intelligence/health/health-provider.ts:1023-1028` | 9 files |
| **(c) dead export, nothing imports** | `brain/semantic/local-embed.ts:103-131` (`baseVocabulary`, `projectVocabulary`, `initLocalModel`) + `:44-70` (`BASE_WORDS`); `engine.ts:56-62` (`LOCAL_MODEL_LABEL` alias); `intelligence/search/semantic-search.ts:146` (`LOCAL_VECTOR_FLOOR`) | 3 files (see §4) |
| **(d) stale dist** | — (src is correct; see `dist/` row below) | 0 |
| **(e) false doc claim** | `mcp/tools/bb_ask/descriptor.ts:28` (*"capped local 50-dimension fallback runs"*); `intelligence/health/health-provider.ts:2083` (*"not configured (local/tfidf fallback)"*); `config/config.ts:29` (*"callers should use the local/tfidf fallback"*) | 3 files |

### `dist/` — 7 files, two distinct problems

| class | file | what it holds |
|---|---|---|
| **(a) correct build** | `dist/chunk-2WCXLIUH.js` | `SemanticEngine2.LEGACY_LOCAL_MODEL_LABEL = "local-word-vectors-v3"` — same as source, correct |
| **(b) correct build** | `dist/chunk-S3ODLJLC.js`, `dist/chunk-MMATBBUC.js:251716` | comments only (`wordVector` reference in a comment; the constructor itself is absent) |
| **(d) STALE** | **`dist/chunk-HEGDCJIK.js:121`** | ships `"…semantic search uses local word vectors (50-dim, keyword-level)…"` — the pre-fix string. **This is the string `bb doctor` printed in the live run (SEM-2).** |
| **(d) STALE** | `dist/chunk-GTXX2J2D.js`, `dist/chunk-J6KEIJPJ.js`, `dist/doctor-DGP7PUGD.js` | carry `local-word-vectors` / `50-dim` strings from the same pre-fix build |

No `dist/` file contains the corrected sentence *"KEYWORD search over the local index"* (`grep -c 'KEYWORD search over the local index' dist/*.js` → 0 matches with a non-zero count), which is the clean proof that the whole bundle predates `154318525`.

### `test/` — 1 file, 0 false assertions about the space

`test/cli-surface/behaviour.ts:121-131,154-162` asserts the doctor exit code and that the *"No embedding configuration"* string disappears once a provider is configured. It never asserts anything about the local space — but it **does encode SEM-1**: `:121` requires `bb doctor` to exit non-zero when no embedding config exists.

### `script/` — 29 files, split into three roles

| role | count | examples |
|---|---|---|
| gate that pins the removal (good) | 8 | `m19/verify-fallback-scale.ts:143` (tfidf excluded from cosine); `m13/verify-ask-integration.ts:131`, `m13/verify-ask-adversarial.ts:113`; `verify-semantic.ts:118`; `m18/verify-edge-cases.ts:150-156`; `a3-relationship-enrichment/verify-embedding-integrity.ts`; `verify-embedding-storage.ts`; `verify-embedding-lifecycle.ts` |
| gate that **enforces the stale docs** | **1** | **`verify-embedding-docs.ts:96,219-223`** — requires `EMBEDDINGS.md` to name the local label and show a query against it (SEM-6) |
| gate/fixture mentioning `tfidf-v1` or `local-word-vectors` only as data | 20 | `m30/*`, `m32/verify-doctor.ts`, `bench/*`, `verify-untyped-index-path.ts:92` (a typing-debt list, §4.4), `verify-index-report-truth.ts` |

### `docs/` — 60 files: 3 live false, the rest historical

| class | files |
|---|---|
| **(e) false claim, live user-facing** | `docs/tools/bb_ask.md:10,70,73` (SEM-4); `docs/data/public-tools.json:154,219` (mirrors the descriptor, SEM-3); `docs/index-integrity/CAMPAIGN-STATE.md:27` (SEM-10) |
| **(e) false claim, live** | `EMBEDDINGS.md:50,83,248,274,278-279,296,302,328,357-358` (SEM-5) |
| **(b) correctly-marked history** | `docs/index-integrity/WAVE5-DOCS.md:71-72,94`, `WAVE-2-PLAN.md:66`, `DEFECT-LEDGER.md:71,798`, `docs/m30/M30-MASTER-PLAN.md:13`, `docs/benchmarks/*` — these describe measurements taken before the removal and say so |
| **(b) evidence logs** | the remaining ~45 files under `docs/*/evidence/`, `docs/bb-bettercap-*/` — recorded output, deliberately not rewritten |

`README.md` and `package.json`: **0** matches for the whole search set. The removal did not leave a trace in either.

---

## 3. DEFECTS

Severity: **blocks-release** = a user sees a false claim or a wrong exit code in the shipped path; **should-fix** = correct code, stale or contradictory surface; **cosmetic** = comment/name residue with no behavioural effect.

### SEM-1 — `bb doctor` exits 1 on a keyless install, while declaring that mode supported

| | |
|---|---|
| **Where** | `src/setup/doctor.ts:294-303` (`no-config`, `severity: "fail"`), consumed by `src/cli/index.ts:1447` |
| **What is wrong** | The removal rewrote the no-key finding as `semantic-degraded` at `severity: "info"` (`doctor.ts:424-434`, message *"Keyword-only mode is fully supported — nothing is broken."*) — but the older `no-config` finding three blocks above it is still `severity: "fail"`. Both fire on the same install. `healthy = !findings.some(f => f.severity === "fail")` (`doctor.ts:569`), and the CLI turns that into `process.exitCode = 1` (`index.ts:1447`). So the product tells the user the supported mode is fine and then fails the process. |
| **Measurement** | `node --input-type=module -e "const {runCli}=await import('./dist/cli/index.js'); await runCli(['doctor','--dir','<fixture>']); console.log('exitCode=',process.exitCode)"` → prints both `✗ No embedding configuration.` **and** `· KEYWORD-ONLY mode … fully supported — nothing is broken.`, then `exitCode= 1`. Against a fixture with one `a.ts` and an empty `BB_DATA_DIR`. |
| **Severity** | **blocks-release** (state 3 of the contract is refuted: no-key is documented as supported and graded as a failure) |

### SEM-2 — The shipped `dist/` still prints the retired local-vector claim

| | |
|---|---|
| **Where** | `dist/chunk-HEGDCJIK.js:121` — `"...so semantic search uses local word vectors (50-dim, keyword-level)..."` |
| **What is wrong** | The source was fixed (`src/brain/semantic/embedding-config.ts:277-279` now says *"semantic search answers from KEYWORD search over the local index (no vectors are used). This is a supported mode, not an error."*), commit `154318525` at `2026-12-04T14:00`. The built bundle is `2026-12-04T01:16` and still carries the pre-fix string. `dist/` is gitignored (`.gitignore:5`) but `package.json` `files` ships `dist/`, and `main` is `./dist/index.js` — so the artifact an `npx @backbencher/brain` user runs is the stale one. |
| **Measurement** | `grep -rl 'local word vectors (50-dim' src` → **0** files; `grep -rl 'local word vectors (50-dim' dist` → **1** file. Reproduced live: the `bb doctor` run above prints that exact sentence between the two correct ones. Build mtime `2026-12-04T01:16` < source mtime `2026-12-04T13:59`; `find src -name '*.ts' -newer dist/index.js \| wc -l` = **26**. |
| **Severity** | **blocks-release** for a published tarball; `prepack`/`prepublishOnly` rebuild (`package.json` scripts), so it is not reachable through `npm publish` — but the on-disk `dist/` is what every local `bb` invocation uses today. |

### SEM-3 — The `bb_ask` tool contract promises a local 50-dimension fallback that does not exist

| | |
|---|---|
| **Where** | `src/mcp/tools/bb_ask/descriptor.ts:28`; mirrored in `docs/data/public-tools.json:154` and `docs/tools/bb_ask.md:10` |
| **What is wrong** | The descriptor text says route (3) reports *"whether the provider embedding timed out (**then a capped local 50-dimension fallback runs**)"*. After the removal a timeout routes to `keywordFallback` (`semantic-search.ts:365-380`) — there is no local fallback and no 50-dimension anything. This string is the tool description an agent host reads to decide how to interpret `bb_ask`, so it advertises a capability the product cannot fill. |
| **Measurement** | `grep -c 'capped local 50-dimension fallback runs' src/mcp/tools/bb_ask/descriptor.ts docs/data/public-tools.json docs/tools/bb_ask.md` → **1 / 1 / 1**. Contrast with the code: `semantic-search.ts:378` sets `fellBackTo: "keyword-fallback"` and `:381` `fallbackReason` `"embedding-timeout"`. |
| **Severity** | **blocks-release** (an agent-facing contract that is false) |

### SEM-4 — `docs/tools/bb_ask.md:70` documents the removed model as current behaviour

| | |
|---|---|
| **Where** | `docs/tools/bb_ask.md:70`, and again at `:73` |
| **What is wrong** | *"Local word vectors are a 205-word programming vocabulary plus the project's own vocabulary hashed into 50 dimensions"* (`:70`) and *"the question is embedded with the local word-vector model … an identifier-shaped query whose tokens are all absent produces a zero vector, reported as `reason=degenerate-query-vector`"* (`:73`). Both describe machinery that no longer exists. `degenerate-query-vector` is still a real reason code (`semantic-search.ts:399-406`) but it can now only be produced by a provider returning an all-zero vector; the stated cause (local model, 50-element zero vector) is gone. |
| **Measurement** | `sed -n '70p;73p' docs/tools/bb_ask.md`; `grep -rn 'local word vector' src/intelligence/search/semantic-search.ts` → 0 live uses (comments only). |
| **Severity** | **should-fix** |

### SEM-5 — `EMBEDDINGS.md` still documents the local space as a live fallback layer (9 sites)

| | |
|---|---|
| **Where** | `EMBEDDINGS.md:50`, `:83`, `:248`, `:274`, `:278-279`, `:296`, `:302`, `:328`, `:357-358` |
| **What is wrong** | The fallback chain is presented as four layers where layer 4 is *"Local word vectors (`local-word-vectors-v3`, 50-dimensional) — always available, offline, and the reason the chain has no dead end"* (`:278-279`). To the owner's exact point, this is the doc that says the chain cannot dead-end — and after the removal it does (it ends in a declared keyword answer). `:328` *"No key configured? The index falls back to local word vectors"* and `:357-358` *"Without any embedding key, semantic search uses **local word vectors (`local-word-vectors-v3`, keyword-level matching)**"* are the direct false claims; `:50` even quotes the retired `bb setup` skip guidance verbatim. |
| **Measurement** | `grep -n 'local word vectors\|local-word-vectors\|50-dim' EMBEDDINGS.md` → 11 hits over 9 lines. `grep -rn 'local-word-vectors' src/brain/semantic/embedding-setup.ts` shows the replacement text (*"Skipped — bb runs in KEYWORD-ONLY mode…"*, `:412`) that `:50` should quote. |
| **Severity** | **blocks-release** (the primary user-facing embeddings document is wrong where it matters most) |

### SEM-6 — A live gate *enforces* the stale docs and keeps a deprecated alias alive

| | |
|---|---|
| **Where** | `script/verify-embedding-docs.ts:96`, `:219-223`; alias at `src/brain/semantic/engine.ts:62` |
| **What is wrong** | The gate requires that `EMBEDDINGS.md` **names the local label** (`:221`), that it **shows a query against the local vectors by that label** (`:223`), and that the label matches `/LOCAL_MODEL_LABEL\s*=\s*"([^"]+)"/` in `engine.ts` (`:96`). So the documented contract is "the docs must describe the removed space", and `engine.ts:62`'s `@deprecated LOCAL_MODEL_LABEL` alias cannot be deleted because the gate's regex targets that exact spelling. Fixing SEM-5 therefore requires fixing this gate in the same change set — otherwise the doc gate fails. |
| **Measurement** | `grep -n 'LOCAL_LABEL' script/verify-embedding-docs.ts` → `:96` reads the label out of `engine.ts` by regex; `:221-223` assert `EMBEDDINGS.includes(LOCAL_LABEL)` and a `WHERE embedding_model = 'local-word-vectors…'` query. `grep -rn 'LOCAL_MODEL_LABEL' src` → only the definition at `engine.ts:62` (no product caller). |
| **Severity** | **should-fix** (it is the mechanism that would re-introduce SEM-5 after a manual fix) |

### SEM-7 — `bb index` reports `tfidf-v1` rows in the same "embeddings" number as real vectors

| | |
|---|---|
| **Where** | `src/cli/index.ts:555` (`emb`), `:661` (headline `... ${emb} embeddings ...`), `:1045-1055` (`bb stats`) |
| **What is wrong** | The count is `SELECT COUNT(*) FROM brain_semantic_embedding` with no model filter, so a keyless run prints a large "embeddings" number that is **entirely `tfidf-v1` sparse token lists, which no read path consumes**. That is the same class of defect the removal exists to end: a number that looks like vector coverage and is not. The honest accounting exists elsewhere in the same file (`index-progress.ts:736-780` prints a *verdict* instead of a percentage) — the headline and `bb stats` were not changed to match. |
| **Measurement** | Live index: `SELECT COUNT(*) FROM brain_semantic_embedding` → **30,508**; of those `tfidf-v1` → **20,135** = **66.0%**. Dense rows (`embedding_model != 'tfidf-v1'`) → **10,373**. So on this index the headline "embeddings" overstates usable vectors by 2.94×. |
| **Severity** | **should-fix** |

### SEM-8 — `local-embed.ts` is mostly dead, and its justification for `BASE_WORDS` is false

| | |
|---|---|
| **Where** | `src/brain/semantic/local-embed.ts:44-70` (`BASE_WORDS`, 205 entries / 27 lines), `:103-113` (`baseVocabulary`), `:115-120` (`projectVocabulary`), `:122-131` (`initLocalModel`), and the doc comment at `:81-86` |
| **What is wrong** | Three exported functions survive with **zero callers**, and the comment defending `BASE_WORDS` is wrong: `:82-86` claims the list is *"retained ONLY as the stopword / common-identifier set that `contentQueryTerms` consults"*, but `contentQueryTerms` (`src/intelligence/search/content-search.ts:943-952`) consults `QUESTION_FRAME_WORDS`, defined independently at `content-search.ts:865`. `baseVocabulary()` is never called by anyone. The file's own header says *"The SHARED TOKENIZER. That is all this file is now"* — which is untrue of the file as written. Note the task brief's premise that `initLocalModel`/`baseVocabulary`/`projectVocabulary` are "still defined and unused" is **confirmed**, but this is *not* the `wordVector`/dimension dead code the removal was supposed to delete; that part is genuinely gone. |
| **Measurement** | `grep -rn 'baseVocabulary\|projectVocabulary\|initLocalModel' src script test ide` excluding `local-embed.ts` → **0 hits**. `grep -n 'baseVocabulary' src/intelligence/search/content-search.ts` → **0 hits**. `BASE_WORDS` = 205 unique entries (python count over `:44-70`). Dead line count in the ledger below. |
| **Severity** | **cosmetic** (dead but harmless) — with the comment defect being should-fix, because it asserts a dependency that does not exist |

### SEM-9 — `tfidf-v1` rows are written on every keyless run and read by nothing

| | |
|---|---|
| **Where** | write: `src/ast/parallel-indexer.ts:3703-3721`; exclusions at `semantic-search.ts:160`, `:509`, `embedding-spaces.ts:32`, `parallel-indexer.ts:10289` |
| **What is wrong** | When the provider returns no vectors, every symbol still gets a `tfidf-v1` row with `vector_dimension = tokens.length` (the count of distinct indexed tokens for that symbol). No read path can ever consume it: `semantic-search.ts:509` skips it (`if (!vec) continue`), `embedding-spaces.ts:32` marks it non-dense, and the reconcile pass excludes it (`parallel-indexer.ts:10289`). So it is a write-only table that inflates counts (SEM-7) and index size. It is **not** the keyword fallback — the real fallback is `KeywordSearch`/FTS (`brain_symbol_content_fts`), an independent code path. `engine.ts:560-565` calls this "routing to the TF-IDF fallback", which overstates it. |
| **Measurement** | `SELECT embedding_model, vector_dimension, COUNT(*) ... GROUP BY 1,2` → 25 `tfidf-v1` dimension buckets, `vector_dimension` 1..28, **20,135** rows total; e.g. `vector_dimension=28` has `length(embedding_vector)=1335` characters of JSON `[{"token":"npx","weight":0.0259…},…]`. Confirms the number is the stored token count, not a vector width. |
| **Severity** | **should-fix** (dead writes + a misleading count; also 66% of the "embeddings" headline) |

### SEM-10 — `CAMPAIGN-STATE.md:27` claims 99.8873% vector coverage; the true figure is 14.0%

| | |
|---|---|
| **Where** | `docs/index-integrity/CAMPAIGN-STATE.md:27` — `\| indexer \| vectors \| **215,282 = 99.8873%** (243 uncovered) \| by design, W7 \|` |
| **What is wrong** | Read as *dense semantic coverage* the claim is false by a wide margin, and after this removal it must be read that way: the only vector space that can ever answer a semantic query is the configured provider's. On the live index that is `nvidia/nemotron-3.5-embed-8b@4096` with **10,373** distinct symbols of **217,481** = **4.77%**; 95.2% of symbols have no comparable vector. Counting every row (including the unreadable `tfidf-v1` channel, SEM-9) gives **14.03%**. The 99.8873% figure is a pre-removal FTS-era measurement that counted the local space as coverage. |
| **Measurement** | `SELECT COUNT(*) FROM brain_symbol` → **217,481**; `SELECT COUNT(DISTINCT entity_id) FROM brain_semantic_embedding WHERE embedding_model != 'tfidf-v1'` → **10,373** → `10373/217481*100 = 4.7696%`. All rows: `30508/217481 = 14.03%`. The doc's own number implies `217481*0.998873 = 217,236` rows, i.e. it is **186,863 rows** and **85.1 percentage points** away from reality. |
| **Severity** | **should-fix** (a campaign-status document that a reader will use to judge the embeddings half of the product) |

### SEM-11 — Two more live surfaces still call the no-key state a "local/tfidf fallback"

| | |
|---|---|
| **Where** | `src/intelligence/health/health-provider.ts:2083`; `src/config/config.ts:29` |
| **What is wrong** | `bb health --verbose` prints `embedding config: not configured (local/tfidf fallback)` — naming a space that no longer exists, in the one surface a user checks *after* being told by `bb doctor` that they are in keyword-only mode. `config.ts:29` carries the same instruction to future code: `/** False when neither model nor baseURL was set … callers should use the local/tfidf fallback. */`. The health string is byte-pinned by `script/m40/verify-a8-config.ts` (per the comment at `:2076-2078`), so the fix must update the gate too. |
| **Measurement** | `grep -rn 'local/tfidf fallback' src` → `health-provider.ts:2083`, `config.ts:29`. `grep -rn 'local/tfidf fallback' dist` → 1 file (same stale build as SEM-2). |
| **Severity** | **should-fix** |

### SEM-12 — `LOCAL_VECTOR_FLOOR` is a dead export with a misleading name

| | |
|---|---|
| **Where** | `src/intelligence/search/semantic-search.ts:146` |
| **What is wrong** | `export const LOCAL_VECTOR_FLOOR = 0.5` has **zero readers** — the width-inference that used it was deleted (`:513-520` says so). The tombstone argues it documents historical stored thresholds; that is a defensible reason to keep the *number* in a measurement record, but not to keep it as an `export` from the live search module, where a future caller can import it as a policy. |
| **Measurement** | `grep -rn 'LOCAL_VECTOR_FLOOR' src script test` → **1** hit: the definition. |
| **Severity** | **cosmetic** |

### SEM-13 — Residual local-space comments in the live read path

| | |
|---|---|
| **Where** | `semantic-search.ts:399-405` (*"the local word-vector model returns a 50-element zero vector"*), `:153-158`, `:334`; `local-embed.ts:72-87` |
| **What is wrong** | These describe a constructor that cannot run. `:402` asserts a cause for `degenerate-query-vector` that only applied to the removed model. Harmless to behaviour, but it is the class of comment a future maintainer will trust. |
| **Measurement** | `grep -n 'local word-vector\|50-element' src/intelligence/search/semantic-search.ts` → `:402`, plus tombstone blocks. |
| **Severity** | **cosmetic** |

---

### SEM-14 — `dbFlushMs` is 60% of the run and is not one of the 10 declared phases

| | |
|---|---|
| **Where** | `src/cli/index-progress.ts:84-100` (`POST_PHASES`, 10 steps); recorded timing `dbFlushMs` in `brain_index_status.performance_stats` |
| **What is wrong** | The ETA fix declares ten derived phases and drives `[k/10]` from the indexer's own narration. `dbFlushMs` — the single largest recorded phase on the real run — belongs to none of them, so the spinner has no step to show for it and the closing table has no row. A run that is DB-bound still sits at the end of the parse bar with an indeterminate spinner for as long as the flush takes, which is the same user-visible symptom as the original complaint, just reached through a different phase. |
| **Measurement** | Stored run: `dbFlushMs = 1,943,039` vs `totalWallMs = 3,224,479` → **60.3%**. `parseMs + dbFlushMs = 3,667,466` = **113.7%** of `totalWallMs`, so flush overlaps parse; it is not attributable to any `POST_PHASES` entry (`grep -n 'dbFlush' src/cli/index-progress.ts` → **0**). |
| **Severity** | **should-fix** |

### SEM-15 — The "index holds N embedding models" warning can never clear, and its advice cannot work

| | |
|---|---|
| **Where** | `src/cli/index.ts:711-719` |
| **What is wrong** | The branch fires on `embModels.length > 1` where `embModels` is a `GROUP BY embedding_model, vector_dimension` over **all** rows including `tfidf-v1`. On any run where the provider was unavailable for even one batch, `tfidf-v1` rows exist and the count is ≥ 2, so the warning prints *"bb_ask searches only one, so the rest are ignored"* and advises *"rerun `bb index` to continue converting the remaining symbols (no re-parse)"*. The reconcile pass explicitly **excludes** `tfidf-v1` from its work queue (`parallel-indexer.ts:10289`: `embedding_model != 'tfidf-v1'`), so re-running cannot remove those rows and the warning is permanent. The same unfiltered grouping also makes `bb index`'s "N embedding models" line describe 25 *dimension buckets* of the sparse channel as if they were separate models. |
| **Measurement** | Live index `SELECT embedding_model, vector_dimension, COUNT(*) … GROUP BY 1,2` → **26** `(embedding_model, vector_dimension)` groups over **2** models: `nvidia/nemotron-3.5-embed-8b` ×1 and `tfidf-v1` ×**25** dimension buckets spanning 1..28. The warning therefore always reports a mixed index. Excluded from reconcile at `parallel-indexer.ts:10289`. |
| **Severity** | **should-fix** |

## 4. Dead code ledger

Rule used: **dead** = an export or a `const`/function that no file in `src/`, `script/`, `test/` or `ide/` reads (evidence command given per row), plus the comment block that exists only to justify it. Line counts are inclusive spans in the file as it stands.

### 4.1 `src/brain/semantic/local-embed.ts` — 54 of 131 lines (41%) unreachable

| item | file:lines | lines | evidence it is unreachable |
|---|---|---|---|
| `BASE_WORDS` (205-entry vocabulary array) | `local-embed.ts:44-70` | 27 | read only by `baseVocabulary()` (`:111`), which has no callers |
| `baseVocabulary()` | `local-embed.ts:103-113` | 11 | `grep -rn 'baseVocabulary' src script test ide \| grep -v local-embed.ts` → **0**. Its own doc comment (`:82-86`) claims `contentQueryTerms` consults it; it does not — `content-search.ts:943-952` uses `QUESTION_FRAME_WORDS` (`content-search.ts:865`). |
| `projectVocabulary()` | `local-embed.ts:115-120` | 6 | `grep -rn 'projectVocabulary' src script test ide \| grep -v local-embed.ts` → **0**. Its body only calls `baseVocabulary()`. |
| `initLocalModel()` | `local-embed.ts:122-131` | 10 | `grep -rn 'initLocalModel' src script test ide \| grep -v local-embed.ts` → **0**. It is a `Promise<boolean>` that always returns `false`; nothing probes it. |
| **subtotal** | | **54** | |

Surviving live export: `tokenizeForEmbedding` (`:88-101`, 14 lines) — one real caller, `src/intelligence/search/content-search.ts:32` (`import`) and `:945` (`for (const t of tokenizeForEmbedding(query))`). That import is why the module cannot simply be deleted; the function could be moved to `content-search.ts` and the other 54 lines deleted.

### 4.2 Other dead exports caused by the removal

| item | file:line | lines | evidence |
|---|---|---|---|
| `LOCAL_VECTOR_FLOOR` | `src/intelligence/search/semantic-search.ts:146` | 1 | only occurrence in `src script test`; the width-inference that used it was deleted at `:513-520` |
| `LOCAL_MODEL_LABEL` (deprecated alias) | `src/brain/semantic/engine.ts:56-62` | 7 | `grep -rn 'LOCAL_MODEL_LABEL' src` → definition only. Kept alive **solely** by the doc gate's regex `script/verify-embedding-docs.ts:96` (SEM-6); no product code reads it |

### 4.3 TOTALS

| | lines |
|---|---|
| `local-embed.ts` dead (vocabulary + 3 exports + their doc blocks) | **54** |
| `LOCAL_VECTOR_FLOOR` | **1** |
| `LOCAL_MODEL_LABEL` alias | **7** |
| **TOTAL dead code attributable to the removal** | **62** lines |

Not counted as dead, deliberately: the tombstone/`@deprecated` narrative blocks (`engine.ts:37-62`, `semantic-search.ts:309-330`, `embedding-spaces.ts:111-117`, `:132-161`). They are the audit trail the owner asked for and they describe measurements, not capability. Removing them would destroy the evidence that the removal happened and why.

### 4.4 What `script/verify-untyped-index-path.ts:92` means about `local-embed.ts`

It means **nothing about whether the file is dead**. `script/verify-untyped-index-path.ts:86-97` is a hardcoded `FILES` list of the *ten index-path files that used to carry `@ts-nocheck`*; `local-embed.ts` is entry 5 of 10. The gate asserts (a) no `@ts-nocheck` directive remains in each listed file, (b) `tsconfig.json` includes `src/**/*.ts` so they are genuinely type-checked, and (c) planting a type error in one of the persister files is caught by `tsc`. `local-embed.ts` appears because it once suppressed the typechecker, **not** because it is imported, reachable or live. Its listing is a typing-debt register, not a usage graph — reading it as a caller would be exactly the wrong inference.

---

## 5. The three-state contract

The code that decides the state is `embeddingChainVerdict()` (`src/brain/semantic/embedding-diagnosis.ts:448-472`) for the *verdict string*, and `planEmbeddingSpaces()` (`embedding-spaces.ts:100-192`) + `semanticVectorSearch()` (`semantic-search.ts:347+`) for *whether a vector answer is possible*. Those two are not the same decision, and that gap is where the contract leaks.

| # | state | code path | exact user-visible string | exercised by a test/gate? |
|---|---|---|---|---|
| **1** | **semantic** — provider configured and answering | `engine.ts:249-271` (`embed()` → `embedOpenAICompatible`); `isolatedModel`/`getLastEmbeddingModel()` → provider model; `semantic-search.ts:474-495` scans `embedding_model = queryModel AND vector_dimension = dimension`; `embedding-diagnosis.ts:450` returns `"remote ready"` | `bb setup show` → `Chain: remote ready` (`setup-show.ts:211`); `bb index` summary → `semantic  remote ready` (`index.ts:770-780` → `index-progress.ts:819-827`) | **yes**, indirectly: `script/m50/verify-vector-blobs.ts:238` asserts `metadata.method === "vector"`; `script/m18/verify-coverage.ts:101` asserts the cross-model fallback. No gate asserts the `"remote ready"` string itself (`grep -rn 'remote ready' script test` → **0**). |
| **2** | **keyword-only, provider failing / no usable vectors** — three distinct sub-cases, all reached through `keywordFallback()` | (a) timeout → `semantic-search.ts:365-380` reason `embedding-timeout`; (b) provider error → `:383-389` reason `embedding-error`; (c) no usable vector → `:391-397` `no-query-vector`; (d) configured space under-covered / no matching rows → `:495-500` `no-matching-model-embeddings`; (e) `tfidf-v1` or non-dense query model → `:407-414` `non-dense-query-model`; (f) zero vector → `:398-406` `degenerate-query-vector` | `fellBackTo: "keyword-fallback"` (`:378`); `index-progress.ts:819-827` prints `semantic  keyword-only (…)`; `embedding-diagnosis.ts:465-470` returns `keyword-only (provider timed out)` / `(provider rejected the key)` / `(endpoint or model name not found)` / `(provider not reachable)` | **yes**, well covered: `script/m19/verify-fallback-scale.ts:83,99,143`, `script/m13/verify-ask-integration.ts:131`, `script/m13/verify-ask-adversarial.ts:113`, `script/m18/verify-edge-cases.ts:150-156`, `script/verify-semantic.ts:118`, `script/verify-evidence-governance.ts:42` |
| **3** | **no-key (supported mode, not an error)** | `engine.ts:107-116` `isEmbeddingAvailable()` → `isEmbeddingConfigured()` false → `_embeddingAvailable = false`; `embed()`/`embedMany()` return `[]` immediately (`:246`, `:489`); `embedding-spaces.ts:133-144` `configuredModel === null` → `compareModel = null`; `semantic-search.ts:391-397` → `keywordFallback(… "no-query-vector")`; **verdict** `embedding-diagnosis.ts:470` | `bb setup` skip → *"Skipped — bb runs in KEYWORD-ONLY mode, which is fully supported…"* (`embedding-setup.ts:412`); `bb doctor` → *"KEYWORD-ONLY mode: … Keyword-only mode is fully supported — nothing is broken."* (`doctor.ts:424-434`, `severity: "info"`); `bb index` → `semantic  keyword-only (no key) — fully supported; run bb setup to add one` (`index-progress.ts:750-752`) | **partially, and the part that IS tested asserts the wrong thing.** `script/m32/verify-doctor.ts:88-91` requires `no-config` at `severity === "fail"` **and** `r.healthy === false` — i.e. the gate locks in the violation of state 3 described in SEM-1. `test/cli-surface/behaviour.ts:121-131` likewise asserts `bb doctor` exits non-zero when no embedding config exists. **No test asserts that the no-key state is healthy/supported.** |

### 5.1 State 3 is REFUTED as shipped

Three independent surfaces disagree on the same install (reproduced in one `bb doctor` run, see SEM-1):
- `doctor.ts:298` → `✗ No embedding configuration.` / `Fix: bb setup` / **fail**
- `doctor.ts:429` → `· KEYWORD-ONLY mode: … fully supported — nothing is broken.` / **info**
- `index.ts:1447` → `process.exitCode = 1`

So the intended end state "no-key is a SUPPORTED mode and not an error" is **not** what a user or a CI job observes. It is a **fail** with a non-zero exit code. Fixing it is a one-line severity change **plus** the two gates above, which currently encode the opposite.

### 5.2 A state claimed but not enforced: "under-covered configured space"

`planEmbeddingSpaces()` decides `compareModel` (`embedding-spaces.ts:132-161`) and honours `MIN_CONFIGURED_SPACE_COVERAGE = 0.05` (`:41`). Probed directly with this index's real numbers:

```
$ npx tsx <probe calling planEmbeddingSpaces({configuredModel:"nvidia/nemotron-3.5-embed-8b",
    symbolCount:217481, spaces:[{...entities:10373},{tfidf...}]})>
{ "floor": 0.05, "configuredCoverage": 0.0477, "compareModel": null,
  "configuredSpaceUsable": false, "pendingBackfill": true,
  "fallbackDeclared": false, "fallbackReason": "configured-model-space-under-covered" }
```

The planner says **no vector answer is permitted** (coverage 4.77% < 5% floor). But `semanticVectorSearch()` never reads `spacePlan.compareModel`: `grep -n 'spacePlan' semantic-search.ts` → `:442`, `:446`, `:452` only. `:452` uses it for `pendingBackfillNote`, and the scan that actually runs (`:474-495`) filters `embedding_model = queryModel` and returns vector results whenever **any** rows match. So on this index the read path will answer semantically at 4.77% coverage while the planner's declared floor says it should not. This is not the old 0.17% defect (4.77% is 28× better and the rows are real model vectors), but the floor is declared and not enforced — the same "declares one thing, does another" shape the removal was meant to end.

---

## 6. `bb index` audit

Measured against the owner's real concern — *"what happens when the user runs `bb index`"* — using the two most recent runs recorded in this index (`brain_index_status.performance_stats`), the live code, and one live CLI invocation of the built binary.

### 6.0 The real run's phase split (stored accounting, not an estimate)

```
$ sqlite3 "file:…brain.db?mode=ro&immutable=1" "SELECT performance_stats FROM brain_index_status LIMIT 1;"
run 1: {"discoveryMs":2295,"workerStartupMs":1406,"parseMs":1724427,"dbFlushMs":1943039,
        "finalAccountingMs":2990,"postProcessingMs":1487858,"totalWallMs":3224479, …}
run 2: {"discoveryMs":43400,"workerStartupMs":1383,"parseMs":27699,"dbFlushMs":6906,
        "finalAccountingMs":365}     ← no postProcessingMs, no totalWallMs
```

| phase | ms | share of `totalWallMs` |
|---|---|---|
| `parseMs` | 1,724,427 | 53.5% |
| `dbFlushMs` | 1,943,039 | 60.3% |
| `postProcessingMs` | 1,487,858 | 46.1% |
| `totalWallMs` | 3,224,479 | 100% |

Note `parseMs + dbFlushMs = 3,667,466` = **113.7%** of `totalWallMs`, so these phases overlap (flush runs while parsing). What matters for the complaint is the last row: **46.1% of the command ran after the parse loop**, which is the window the old bar called "finishing".

### (d) Progress/ETA — the known complaint is **FIXED in `src/`, partly fixed in behaviour**

- `index-progress.ts:23-45` states the defect and the fix: the parse ETA is emitted and **labelled as the parse ETA** (`formatEta`, `:358-363`, returns `"finishing"` only once `filesDone`), and after parsing the display becomes an **indeterminate** `[k/10] <name> (elapsed Ns)` spinner (`renderPhaseLine`, `:338-356`) with **no fabricated number**. That is the correct call: the cost of enrichment/gravity/taint/health depends on graph shape and provider latency, not on file count.
- Coverage of phases: `POST_PHASES` (`:84-100`) declares **10** steps and `POST_PHASE_STEPS` is used as the `[k/N]` denominator. The mapping to recorded timings is 10 steps → **11** recorded keys (step 1 records both `relationships` and `crossLanguage`), which the code declares explicitly at `:85-88`.
- **Gap:** `stats.phases` (`postProcessingMs`) is a single recorded total. The ten steps are narrated by the *indexer's own log lines* (`phaseFromLine`, `:143-160`), not by per-step timings the summary could cross-check. So the spinner can name the current phase but the closing table cannot attribute ms per phase — a user still cannot see *which* of the ten steps ate the 46%.
- **Second gap (SEM-14 below):** `dbFlushMs` (60.3% here) is **not one of the 10 declared phases**. It is where "100% / finishing" for a long time can still come from on a DB-bound corpus.

### (a) NO embeddings key — what actually happens

1. `maybeRunEmbeddingSetup()` (`cli/index.ts:87-88` → `embedding-setup.ts:581-594`): if `--no-setup` → reason `"flag"`; if no config and **not a TTY** → prints one line, *"note: no embedding key — semantic search will answer from keyword search (no vectors). Setup: bb setup"*, and continues (`:586-591`). On a TTY it runs the interactive wizard.
2. The indexer **still collects a `semanticBatch` for every symbol** (`parallel-indexer.ts:5393-5401`: `if (symbol.snippet && symbol.snippet.length > 0) semanticBatch.push({...})`) with **no check of whether embeddings are configured** — `grep -n 'isEmbeddingConfigured\|embeddingDisabled' parallel-indexer.ts` → **0** hits in this path.
3. It is then queued (`:6764-6769`) and drained by `drainBackgroundEmbeddings()`.
4. In the drain, `SemanticEngine.embedMany()` returns `[]` immediately (`engine.ts:489`: `if (_checked && !_embeddingAvailable) return []`), the chunk throws *"embedding provider returned no vectors"* (`parallel-indexer.ts:3541`), and **every symbol is written as a `tfidf-v1` row** (`:3703-3721`).
5. `bb index` then waits for the queue (`cli/index.ts:446-490`) and prints the headline with the total row count.

**So: it does not hang and it does warn — but it does a full pass of wasted work per run**: build the batch, attempt the provider path, fail per 250-item chunk, tokenize every symbol, and write ~1 row per symbol that nothing can read. This is the mechanism that produced 20,135 `tfidf-v1` rows in this index. On a 7,477-file / 217k-symbol repo that is the dominant *write* cost of the embedding half for zero retrieval benefit.

### (b) Flags after the removal

| flag | state |
|---|---|
| `--no-setup` | **works and is wired correctly.** `cli/index.ts:1379-1389` documents and fixes the Commander-negation trap (`--no-setup` sets `opts.setup = false`; `opts.noSetup` is never set by a parse), and passes `noSetup: opts.setup === false`. The `opts.noSetup === true` read at `cmdIndex` is fed correctly by that one caller. |
| `--force`, `--changed`, `--resume`, `--post`, `--skip-post-processing`, `--file`, `--import` | Coherent: one whitelist, `LEGAL[]` at `cli/index.ts:104-121`, and **any** combination not on the list is rejected pre-run with an actionable message (`:118-121`). No embedding flag is part of the whitelist, so the removal did not leave a dangling option. |
| embedding-specific flags | **none exist** on `bb index` — provider config is env/`bb setup` only. Correct after the removal; nothing to clean up. |
| `bb setup`, `bb setup reset`, `bb setup show` | `:1394-1432`; `reset` prints *"Run \`bb setup\` to configure embeddings again, or \`bb index --force\` to rebuild without them."* — that advice is now **wrong**: `--force` no longer changes the embedding outcome (there is no local space to fall back to), it only re-parses. |

### (c) Does the closing summary report embeddings honestly when there are none?

**Mostly yes, and the percentage was correctly removed** — `index-progress.ts:733-780` prints a *verdict* (`semantic  keyword-only (no key) — fully supported…`) and a `vectors` row describing what the table holds, with an explicit comment saying a coverage percentage is never printed because it would grade a space the product cannot fill. That is exactly the intent.

**But the headline is not honest (SEM-7):** `cli/index.ts:555` reads `SELECT COUNT(*) FROM brain_semantic_embedding` and `:661` prints it as `... N embeddings ...`, with no model filter. On this index that prints **30,508** where the dense/usable count is **10,373** — and on a keyless run it would print a large number that is **100% `tfidf-v1`**, i.e. zero usable vectors. `bb stats` (`:1045-1055`) reports the same unfiltered number. The honest accounting exists three files away and was not applied to the two surfaces a user actually reads.

### (e) Any path still printing an embedding promise it cannot keep

| surface | text | status |
|---|---|---|
| `cli/index.ts:699-700` | `embeddings incomplete: …` / `semantic search is degraded — run \`bb doctor\` …` | reachable but only when a provider **is** configured; fine |
| `cli/index.ts:713-719` | `⚠ index holds N embedding models — bb_ask searches only one…` | **now fires on this index** because `tfidf-v1` is counted as a model: it will report "2 embedding models" and advise *"rerun `bb index` to continue converting the remaining symbols (no re-parse)"* — advice that cannot work, because the "second model" is the `tfidf-v1` channel, not an unconverted provider space. This warning will never clear. |
| `cli/index.ts:1419` | `bb index --force to rebuild without them` | false promise (see (b)) |
| `index-progress.ts` `semantic` row | verdict string | correct |
| `bb_ask` descriptor | *"a capped local 50-dimension fallback runs"* | **false** (SEM-3) |

---

## 7. `tfidf-v1` explained — what the 1..28 number is, and why the space is vestigial

### 7.1 The number is a TOKEN COUNT, not a vector width

`vector_dimension` for a `tfidf-v1` row is written from `tokens.length` (`src/ast/parallel-indexer.ts:3719`):

```ts
const tokens = tokenizeCodeForEmbedding(item.snippet, item.name)      // :3710
tfidfInsert.run(…, "tfidf-v1", JSON.stringify(tokens), tokens.length, …)  // :3717-3721
```

`tokenizeCodeForEmbedding` (`parallel-indexer.ts:924-940`) splits the symbol **name** on camelCase/`_`/`-`/`.` and adds the words of the **first 500 characters of the snippet**, then keeps those longer than one character. The result is a list of `{token, weight}` pairs, deduplicated, with weights summing to 1.

So `vector_dimension` = **how many distinct tokens that symbol's own name+snippet contributed**. It is a property of the *input text*, not of any embedding space. That is why it varies 1..28 and why the distribution is a power law (most symbols have a handful of distinct words; a 500-character snippet of dense code yields up to 28):

```
$ sqlite3 … "SELECT vector_dimension, COUNT(*) FROM brain_semantic_embedding
             WHERE embedding_model='tfidf-v1' GROUP BY 1 ORDER BY 2 DESC;"
dim=1:2177  2:1788  4:1576  9:1497  8:1431  11:1398  3:1396  5:1396  7:1381
10:1361  6:1342  12:1130  13:807  14:593  15:426  16:187  17:123  18:51
19:30  20:18  21:11  22:9  23:5  24:1  28:1        → 20,135 rows
$ sqlite3 … "SELECT vector_dimension, json_array_length(embedding_vector)
             FROM brain_semantic_embedding WHERE embedding_model='tfidf-v1' LIMIT 5;"
15|15   9|9   10|10   16|16   18|18
```

The second query is the proof: the stored JSON array length **equals** `vector_dimension` in every sampled row. Padding to a fixed width, or hashing into a fixed space (the way the removed local model did at 50 dims), would make these two numbers disagree. They agree, so the column is honestly describing "a sparse list of N weighted tokens" and nothing else.

### 7.2 Is it a retrieval space? No.

`tfidf-v1` rows are **write-only**:

| path | behaviour |
|---|---|
| `semantic-search.ts:509` | `if (!vec) continue // tfidf/sparse/malformed or dimension mismatch` — a sparse token list cannot satisfy `readRowVector(blob, vector, dimension)`, so it is skipped |
| `semantic-search.ts:160` / `embedding-spaces.ts:32` | listed in `NON_DENSE_MODELS`, so it can never be a comparison or fallback space |
| `parallel-indexer.ts:10289`, `:10336` | the blob-promotion and reconcile passes exclude `embedding_model != 'tfidf-v1'` |
| `script/m19/verify-fallback-scale.ts:143` | a gate asserts they are excluded from dense cosine (`fallbackReason === "no-matching-model-embeddings"`) |

`grep -rni 'tfidf' src --include='*.ts'` returns **27** hits across 9 files, and every one of them is either the write site, an exclusion, or a comment. **There is no read path that consumes these rows.** They are not the keyword fallback: the keyword fallback is `KeywordSearch` over `brain_symbol_content_fts` (the FTS5 table, present in this index as `brain_symbol_content_fts` + its 5 shadow tables), a completely separate mechanism that never touches `brain_semantic_embedding`.

### 7.3 Its role in the fallback chain, after the removal

**None.** The intended chain is now: provider vector → (timeout / failure / no key) → declared keyword answer over FTS. `tfidf-v1` is a third arm that (a) is never read, (b) is not FTS, and (c) exists only because `engine.embedMany()` returning `[]` is treated as a batch failure that must land *somewhere* (`parallel-indexer.ts:3533-3541`).

Two consequences worth separate tracking:
1. **Index bloat + false accounting**: 20,135 of 30,508 rows (66.0%) are unreachable, and `bb index`'s headline counts them as "embeddings" (SEM-7).
2. **It is the reason SEM-15 never clears**: `tfidf-v1` is a second `embedding_model` value, so the mixed-model warning fires on every index that ever had a provider hiccup.

`engine.ts:560-565` describes this as *"routes to the TF-IDF fallback (`tfidf-v1`, a sparse token list, never fed to dense cosine) with honest `fallback`/`failed` counters"*. The parenthetical is accurate; calling it a "fallback" is the overstatement — a fallback that no reader can query is a counter, not an answer path.

---

## 8. What I could NOT verify, and why

1. **Whether the published npm tarball is stale.** `dist/` is gitignored (`.gitignore:5`) and `prepack`/`prepublishOnly` rebuild it (`package.json`: `npm run build && npm run verify:dist && …`). So the stale bundle documented as SEM-2 is reachable through a **local** `bb` invocation from this checkout, **not** provably through `npm publish`. I did not install or publish anything, so I cannot state what the registry currently serves. The on-disk `dist/` at `2026-12-04T01:16` is the artifact available to me and it is stale relative to `src/` (`find src -name '*.ts' -newer dist/index.js | wc -l` = **26** files).
2. **A real end-to-end keyless `bb index` run.** Prohibited by this lane (no `bb index`, no `dist` rebuild). §6(a) is therefore derived from the code path (`parallel-indexer.ts:5393-5401` → `:6764-6769` → `:3533-3541` → `:3703-3721`) plus the observable outcome of that path in this index (20,135 `tfidf-v1` rows), **not** from a timed run showing the wasted wall-clock. The *quantity* of waste (how many minutes the keyless embedding half costs) is unmeasured.
3. **Whether per-phase ms can be attributed to each of the 10 derived steps.** The stored accounting holds only `postProcessingMs` as one total; the individual `relationships/enrichment/gravity/taint/health/integrity/vectorBlobs/importLane/contentFts/analyze` timings are logged during the run but not persisted (`brain_index_status.performance_stats` has no sub-phase object). I cannot say which step dominates the 46.1%.
4. **The FTS symbol count quoted throughout the code (214,122 of 214,235 = 99.9%).** The live index's own `brain_symbol` count is **217,481**, not 214,235, so that string is a frozen measurement from an earlier index. I could not run `SELECT COUNT(*) FROM brain_symbol_content_fts` because this Node's bundled SQLite reports `no such module: fts5` — the FTS5 module is loaded by bb's own runtime, not by the `sqlite3` CLI available here. Every user-facing string that quotes 214,122/214,235 (at least `doctor.ts:431`, `embedding-setup.ts:412`, `embedding-diagnosis.ts:443`, `semantic-search.ts:376`) is therefore **stale by 3,246 symbols** but I could not measure the correct replacement number from the write-protected index.
5. **Empirical behaviour of states 1 and 2 against a live provider.** No embedding key is available to this lane and network calls are prohibited, so state 1 (`"remote ready"`) and state 2's provider-failure sub-cases are evidenced from code and from existing gates (`script/m19/verify-fallback-scale.ts`, `script/m13/*`), not from a run I executed.
6. **`script/verify-embedding-docs.ts` produces a FAIL, and running it modified a tracked artifact.** When I ran it to check the doc gate, it wrote `validation/embedding/results/EMBDOCS.json` (now shown as ` M` by `git status`). Result: `checks: 55/57 passed, verdict FAIL — mutant "the false unconditional retry claim returns outside the quoted message" survived`. That failure is **pre-existing and unrelated to the removal** (it concerns the retry claim, not the local space), but it means the doc gate is red at HEAD and I could not use its verdict as clean evidence. The artifact modification was a side effect of running a read-only-intended gate; I did not revert it (reverting would be a git write I am not permitted).
7. **`bb index --force` / `bb setup reset` advice correctness (SEM-15, §6(b)).** I verified from code that the reconcile pass cannot remove `tfidf-v1` rows, but I did not run either command, so I cannot show the warning persisting across two runs — only that nothing in the code path can clear it.
