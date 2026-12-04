# WAVE5 — DOCS THAT CAUSE DEFECTS: the removed local vector fallback, and the numbers no instant had

Standing reviewer lane `hunt-docs` (task-32). Measured against `backbencher-brain`, project
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, on branch `main` at HEAD `c9b57ce36`.

Read `docs/index-integrity/DEFECT-LEDGER.md` and `docs/index-integrity/WAVE4-DOCS-DEADCODE.md`
first. Neither is re-adjudicated here. The scope rule for this lane is narrow and enforced on every
row:

> **A doc is a defect only if a reader following it now does the wrong thing, or believes a number
> that is false.** "The prose is stale" is not a row. Style, length and tone are not rows.

**The owner decision this wave tests.** The product REMOVES its own local vector embeddings. A user
either gets NO embeddings at all, or brings their own provider key. `docs/index-integrity/REQUESTS.md:24`
records it as **DONE**: `local-word-vectors-v3` rows now **0** (was 367). The question here is not
whether the code removed it — it did. It is whether **the docs a user reads still promise it**, and
whether a reader acting on that promise does the wrong thing. **Eight live sites still promise it**
(seven under `docs/` plus the repository `README.md`), and the promise is load-bearing: it is the
answer to "do I need to configure anything?".

Status legend: `REAL` · `MEASURED-SOUND` · `REFUTED` · `NOTE`

---

## The measurement the whole wave turns on

The local space is provably empty and the code provably cannot fill it. Both runs identical:

```
RUN 1                                          RUN 2
SELECT COUNT(*) FROM                            SELECT COUNT(*) FROM
  brain_semantic_embedding                        brain_semantic_embedding
  WHERE embedding_model =                         WHERE embedding_model =
  'local-word-vectors-v3'                         'local-word-vectors-v3'
  → 0                                            → 0
```

```
RUN 1                                          RUN 2
npx tsx -e "initLocalModel()"                   npx tsx -e "initLocalModel()"
  → false                                        → false
```

And the path a keyless user actually takes, twice on an isolated fixture:

```
[retrieval: method=keyword-fallback, queryModel=none, indexModel=none,
 embeddingCoverage=0% (0/56109 symbols embedded in this model space),
 libraryCoverage=16% (9205/56109 across all models),
 reason=no-query-vector, scanned=0/20000, candidates=0]
```

`src/brain/semantic/local-embed.ts:4-7` says it in the header: *"WHAT WAS HERE. This module used to
be the `local-word-vectors-v3` embedding space … It was removed entirely in wave 2 at the owner's
direction"*, and `:128-132` returns false on purpose so *"a stale caller degrades to a DECLARED
keyword answer instead of crashing the read path"*. `src/brain/semantic/embedding-spaces.ts:145-160`
is equally explicit. **So every sentence telling a user "no key is fine, semantic search falls back
to local word vectors" is now a false answer to the first question a user asks.** Those sentences
are the wave.

---

## A. REAL — docs that promise the removed fallback

| id | defect | evidence | status | request |
|---|---|---|---|---|
| **DR-T1** | **`docs/indexing/embeddings.md:42-52` tells a user that with no configuration at all, semantic search still works by falling back to built-in local word vectors — so a reader skips provider setup believing search is semantic, and gets a keyword answer that declares itself non-semantic.** This is the most dangerous row in the wave because it is the first section a new user reads: the heading is literally *"The free/local fallback: you do not need a key"*, followed by *"With no configuration at all, semantic search still works. It falls back to built-in local word vectors:"* and a table of the removed model's label, dimensions and vocabulary. There is no fallback to skip any more: no key means keyword-only. | Doc lines, verbatim: `docs/indexing/embeddings.md:42` *"## The free/local fallback: you do not need a key"*; `:44-45` *"With no configuration at all, semantic search still works. It falls back to built-in local word vectors:"*; `:47-52` the property table (`Model label local-word-vectors-v3`, `Dimensions 50`). Contradicted by the four measurements above: local rows **0**, `initLocalModel()` → **false**, and a keyless `bb_ask` → `method=keyword-fallback … reason=no-query-vector`, not a vector answer in any space. The removal is recorded in-source at `local-embed.ts:4-7` and `embedding-spaces.ts:148-159`. | **REAL** | Rewrite this section to the shipped truth: **no key = KEYWORD-ONLY mode — fully supported, and NOT semantic.** Delete the label/dimensions/vocabulary table (`:47-52`) rather than repairing it; the space it describes does not exist. Name the three honest states and what each one means. |
| **DR-T2** | **`docs/EMBEDDINGS.md:61` publishes a read-path decision-table row for a fallback arm that no longer exists: it says a project below 5% configured-space coverage is compared in a populated `local-word-vectors-v3` space with the query embedded locally.** A reader diagnosing a thin index reads this as "search still works, it just moved space" — exactly the defect the removal exists to end. Measured by calling the real planner, that rung cannot be selected: `compareModel` stays `null` even when a populated local space is present and named as `mostPopulated`. | Doc row, verbatim (`docs/EMBEDDINGS.md:61`): *"\| < 5%, populated local space \| `local-word-vectors-v3` (query embedded locally) \| `fallbackReason=configured-model-space-under-covered`, provenance names the configured space and the pending backfill \|"*. **Measured by calling the real exported `planEmbeddingSpaces`** (not by reading its comment), twice, byte-identical: input with a populated local space of 23,924 rows beside a 1-row configured space → `{"compareModel":null,"fallbackDeclared":false,"fallbackReason":"configured-model-space-under-covered","mostPopulated":"local-word-vectors-v3","pendingBackfill":true}`. The local space is NAMED as most-populated and still never compared in — which is the planner's own stated contract at `embedding-spaces.ts:148-159`: *"there is no fallback space: answer null and let the read path declare the degradation. `localSpace`/`localCoverage` are deliberately no longer read here"*. | **REAL** | Replace the two under-covered rows with the ONE shipped behaviour: `compareModel=null` → keyword fallback with `fallbackReason=configured-model-space-under-covered`, provenance naming the configured space and the pending backfill. A local row may survive only as a labelled LEGACY row ("rows may exist from an older model; never compared"), never as a compared space. |
| **DR-T3** | **`docs/EMBEDDINGS.md:29-32` states that "the API layer may transparently fall back to local word vectors" — the sentence a reader uses to decide whether a provider outage is survivable.** It is now the opposite of the invariant it is filed under: on a provider failure the engine returns no vector and the read path declares a keyword answer. A reader who trusts it believes a failed provider degrades to a weaker semantic ranking; in fact it leaves semantics entirely. | Doc lines, verbatim (`docs/EMBEDDINGS.md:29-32`): *"The **query vector** is produced by `SemanticEngine.embed(query)`. The model that actually produced it (`getLastEmbeddingModel()`) is authoritative — the API layer may transparently fall back to local word vectors, so the configured model name is never trusted."* Contradicted at the exact site, `src/brain/semantic/engine.ts:276-290`: *"LAYER 2 IS GONE. There used to be an offline word-vector fallback here … It is removed entirely"* and then **`return []`** — no vector is produced. The only fallback the read path names is the lexical one: `semantic-search.ts:345` sets `fellBackTo: "keyword-fallback"`, and the live keyless answer reports `method=keyword-fallback … reason=no-query-vector`. | **REAL** | Rewrite the bullet: the query vector comes from the configured provider or not at all; a provider failure/timeout is DECLARED as a keyword answer (`fallbackReason`), never silently re-embedded in another space. Keep the "model label is authoritative" half — it is still true and is still why `getLastEmbeddingModel()` exists. |
| **DR-T4** | **`docs/BB_ASK.md:159-160` documents the exact `[retrieval:]` string a caller sees when the provider times out, and the string it documents cannot be emitted: it says `(fell back to local-word-vectors-v3)`, while the only value the code can write is `keyword-fallback`.** This is the worst kind of API-doc row to be wrong, because it is a literal a user asserts on: an assertion written from this page fails against a correct tool, and the reader concludes the TOOL regressed. | Doc line, verbatim (`docs/BB_ASK.md:159-160`): *"When the bound fires, the question is embedded with the local word-vector model, the answer says so, and `[retrieval:]` carries `embeddingTimeout=2000ms (fell back to local-word-vectors-v3)`."* **Measured against the only writer:** `grep -rn "fellBackTo:" src/` → the type declaration at `:164` plus **exactly one assignment**, `semantic-search.ts:345` = `embeddingBound = { waitCeilingMs, timedOut: true, fellBackTo: "keyword-fallback" }`. The renderer at `src/mcp/tools/bb_ask/handler.ts:71-73` prints `(fell back to ${fellBackTo})` when set and `(no local fallback available)` otherwise — so the documented literal has **0** producing paths in both branches. The same false sentence is also in the generated page `docs/tools/bb_ask.md:10` via its curation source `script/tool-docs/curation/bb_ask.ts:43`. | **REAL** | Replace the literal with the two strings the code emits — `(fell back to keyword-fallback)` or `(no local fallback available)` — and state that the answer is lexical, not a weaker semantic ranking. Edit `docs/BB_ASK.md`, `script/tool-docs/curation/bb_ask.ts:43`, and regenerate `docs/tools/bb_ask.md` in the same change. |
| **DR-T5** | **`docs/indexing/embeddings.md:69-75` quotes `bb doctor` output verbatim as the thing a user will see — and that exact string is never printed; the line the product does print makes the same false local-fallback claim.** Two failures in one block: the quoted text is dead (a reader who runs the documented command to confirm the documented state sees something else and cannot tell whether docs or install is wrong), and the replacement text repeats the removed space. | (a) **The quoted block is dead, twice:** `docs/indexing/embeddings.md:73` *"! Semantic search will use local-word-vectors-v3 (weaker)."* → `bb doctor \| grep -c '"'"'Semantic search will use local-word-vectors-v3 (weaker)'"'"'` = **0** / **0**. The source says why at `src/setup/doctor.ts:416-419`: *"This finding used to read 'Semantic search will use <localLabel> (weaker)' … Both halves were wrong: there is no local space to fall back to"* — the doc quotes the RETIRED wording. (b) **What it does print, twice, byte-identical:** `! No embedding provider is configured, so semantic search uses local word vectors (50-dim, keyword-level). To enable a provider run \`bb setup\`, …` from `src/brain/semantic/embedding-config.ts:279` — the same removed-space claim, reachable from the ordinary no-key path. `bb setup show` repeats it: *"Winner: none — semantic search will use local vectors (weaker)."* (`src/setup/setup-show.ts:201`), twice. | **REAL** | Two edits in one change set: fix the cited lines (`embedding-config.ts:279`, `setup-show.ts:201`) to say KEYWORD-ONLY — reusing the correct wording already shipped at `doctor.ts:428-433` — and then re-quote the line the product actually prints. Quoting the current output verbatim today would make the doc accurate-but-still-lying. |
| **DR-T6** | **`docs/indexing/embeddings.md:49-50` documents the removed model with two code citations that are both wrong: it cites `src/brain/semantic/engine.ts:49` for the model constant (that line is a comment; the constant is at `:55`) and cites `src/brain/semantic/local-embed.ts:7` for a `WORD_DIM` that does not exist anywhere in the tree.** The second is not line drift — `WORD_DIM` has **0** occurrences in `src/` and `script/`; it was deleted with the space. A reader reproducing the "50 dimensions" claim from the cited identifier cannot, and a gate resolving the citation lands on a comment. | Doc lines, verbatim (`docs/indexing/embeddings.md:49-50`): *"\| Model label \| \`local-word-vectors-v3\` (\`src/brain/semantic/engine.ts:49\`) \|"* and *"\| Dimensions \| 50 (\`WORD_DIM\`, \`src/brain/semantic/local-embed.ts:7\`) \|"*. (a) `engine.ts:49` reads `//   // model-consistency guard must be able to NAME them (as foreign, unusable`; the constant is `engine.ts:55` `export const LEGACY_LOCAL_MODEL_LABEL = "local-word-vectors-v3"`. (b) `grep -rn "WORD_DIM" src/ script/` → **0 hits**; `local-embed.ts:7` reads `// wave 2 at the owner's direction, because it was a fallback that answered with`. (c) The deletion is recorded in-source at `local-embed.ts:30-33`: *"The constant \`LOCAL_VECTOR_DIMENSION\` is GONE with the space it described"*. Both greps run twice, identical. | **REAL** | Delete this table with its section (DR-T1): it describes a model that does not exist, so neither label nor dimension is a current citation. If a historical note is kept, mark it LEGACY and cite `engine.ts:55` / `local-embed.ts:4-34` with no width claim. |

---

## B. REAL — a durable handoff that contradicts its own newer verdict, and a count no instant ever had

| id | defect | evidence | status | request |
|---|---|---|---|---|
| **DR-T7** | **`docs/index-integrity/CAMPAIGN-STATE.md:92` and `docs/index-integrity/REQUESTS.md:26` still carry "RQ-3 cross-language 18 of 1,191 real hand-offs", a figure the same directory refuted 85 minutes later — and the live flagged population is neither 18 nor real.** `CAMPAIGN-STATE.md` is the file a fresh session is told to read FIRST after compaction, so this is the highest-leverage stale claim in `docs/`: a new lane re-opens RQ-3 as "18 of 1,191 done" and spends budget toward a denominator the honest record already withdrew. | Doc lines, verbatim: `CAMPAIGN-STATE.md:92` *"\| **T5** \| **RQ-3 cross-language 18 of 1,191 real hand-offs** \| bridges land but population is thin \| marked edges rise toward 1,191, proven on a REAL repo \|"*; `REQUESTS.md:26` *"marked edges **18** of 783,725; real hand-offs that exist **1,191**"*. **Contradicted by the honest record in the same directory** — `docs/index-integrity/CROSS-LANGUAGE-FIXTURE-ONLY.md:109-113`: *"RQ-3 was recorded as PARTIAL — '18 of ~1,191 real hand-offs marked'. That was already the honest weak point. It is worse than PARTIAL: **the 18 are not real hand-offs, so the true marked population of real product hand-offs is 0, not 18.** The ~1,191 figure has its own unreconciled variants (1,182 / 1,186 / 1,187 / 1,191 — see CAMPAIGN-STATE T4) and must not be quoted as a denominator until it is settled."* (The same wording is restated as the RQ-3 verdict in `T5-CROSS-LANGUAGE-VERDICT.md:86,101`: *"\| '18 marked edges are real' \| **REFUTED** — all 18 fixtures"* and *"must never again be summarised as '18 edges' or '1,191 hand-offs'"*.) **The ordering is on disk, both statements blamed:** the stale row `CAMPAIGN-STATE.md:92` and that file's own header line 1 both land on commit `1944d37ee` at **21:11** (`git blame -L 92,92` and `-L 1,1` → `1944d37eee … 12-03 21:11`), while the refutation was committed at 21:25 (`699b82c3e`, the fixture-only verdict) and restated at 22:36 (`7aed12750`, the T5 verdict) — i.e. the row was written **before** the verdict that refutes it, and never updated after. **Live, twice, identical:** `SELECT COUNT(*) FROM brain_relationship WHERE is_cross_language=1` → **2**, and both rows join to files under `test/fixtures/polyglot/ts-js/src/` (`import-path`), so **0 product hand-offs** and 0 of the claimed 18. | **REAL** | Update `CAMPAIGN-STATE.md:92` to the T5 verdict the same directory publishes: **0 real product hand-offs marked; 2 fixture rows; 1,191 is NOT a usable denominator.** Mirror the same correction into `REQUESTS.md:26` so the request register and the durable handoff cannot disagree. |
| **DR-T8** | ****THREE docs state a corpus identity no measurement instant ever had** — `docs/tools/bb_graph.md:10` and `:152`, and `docs/GRAPH_ENGINE.md:151-152`: they pair the 11,440-file count with the 310,423-symbol / 820,040-relationship counts, but the campaign's own record shows 11,440 files belongs to the 1,283,638-symbol / 4,418,260-relationship instant.** A reader sizing a graph call from the page's `22-355 ms` figures is reading a latency measured for a different population — and cannot detect it, because all three numbers look like one coherent triple. | Doc lines, verbatim: `docs/tools/bb_graph.md:10` and `:152` both say *"Measured on this repository's reference index (11,440 files, 310,423 symbols, 820,040 stored relationships)"*. **The two instants, from the campaign's own ruling** — `docs/tools-campaign/LEAD-FINDINGS.md:35-36`: *"Campaign-start sample was **11,440/1,283,638/4,418,260**; live sample at first owner measurements was **6,452/310,423/820,040**"*. The third site is `docs/GRAPH_ENGINE.md:151-152`, which repeats the same hybrid verbatim: *"Measured on an 11,440-file reference index (310,423 symbols, 820,040 stored relationships)"*. So `11,440` never coexisted with `310,423`/`820,040`; the page fuses the file count of one instant to the counts of the other. Corroborated: `docs/tools-campaign/CHARTER.md:250` pairs the figures correctly (`11,440 files / 1,283,638 symbols / 4,418,260 relationships`), and `docs/BB_IMPACT.md:152` avoids the error by naming only *"11,440 files, ~3.4 GB"* — the graph page is the anomaly. **Live store at HEAD, twice, identical:** `files=7405 symbols=216173 relationships=785160` — so neither triple reproduces now, and the defect is not "stale", it is **internally impossible**. Checked for prior adjudication: `grep -rn "11,440" docs/index-integrity/` (excluding this file) → **0 hits**. | **REAL** | Re-quote the graph page's figures from ONE re-measured instant (command + commit + mtime, per the campaign's own rule), or if the numbers are historical, label them with the instant they came from. Do not ship a triple no run produced. Re-measurement is lead-owned; the doc fix is not to restate a hybrid. |
| **DR-T9** | **`README.md:357-358` — the repository's front page, the first doc any reader sees — states the removed local fallback as a supported default: "Without a configured provider, `bb` falls back to local word vectors — weaker by design, and labelled as such." A reader who takes the front page at its word never runs `bb setup`, and then asks a natural-language question expecting a weak-but-real semantic answer; what they get is a lexical one that explicitly disclaims semantics. This is the seventh site under the repository root and it is the one no lane has covered: it is not under `docs/`, so a `docs/`-scoped grep never sees it.** | Doc lines, verbatim (`README.md:357-358`): *"The `bb_ask` tool (and semantic search) uses embeddings. Without a configured provider, `bb` falls back to local word vectors — weaker by design, and labelled as such."* **Contradicted by the same measurements the wave turns on, both runs identical:** local rows **0**, `initLocalModel()` → **false**, and a keyless `bb_ask` → `method=keyword-fallback … reason=no-query-vector` (not a vector answer over any width). **Live, twice, identical:** `bb setup show` on the keyless fixture prints the same false sentence at `src/setup/setup-show.ts:201` — *"Winner: none — semantic search will use local vectors (weaker)."* — so the front page and the product agree with each other and both disagree with the code. The line was introduced `ba5f27b0ae` (11-01) and has not been touched since; prior adjudication of the root `README.md` promise: `grep -rn "README.md:357" docs/index-integrity/` → **0 hits**. | **REAL** | Rewrite `README.md:357-358` with the same correction as DR-T1: **no key = KEYWORD-ONLY mode, fully supported and non-semantic; a provider key is what makes search semantic.** Edit in the same change set as `src/setup/setup-show.ts:201` so the front page and the CLI cannot disagree again. |

---

## C. MEASURED-SOUND — checked, and deliberately NOT filed (so the budget is not re-spent)

| id | claim | evidence | status | request |
|---|---|---|---|---|
| C1 | **`tfidf-v1` is NOT described as a reachable dense fallback by any current doc** — the "still described as a fallback space" worry does not materialise. | `docs/EMBEDDINGS.md:39-41` says the sparse rows are *"structurally incompatible with dense cosine … excluded from the dense path (`non-dense-query-model`)"*, and `docs/BB_ASK.md:107,175` repeats it. The code agrees at `src/brain/semantic/embedding-spaces.ts:32` — `const NON_DENSE_MODELS = new Set(["tfidf-v1"])`, consulted before any dimension comparison. Live store holds `tfidf-v1:1138` rows and the health line names it as sparse. The one thin sentence (`docs/indexing/embeddings.md:35`) is about storage encoding, not retrieval, and is true. | MEASURED-SOUND | — |
| C2 | **The documented similarity floors exist with the values claimed** — this half of `docs/BB_ASK.md` is correct and is not part of the fallback defect. | `docs/BB_ASK.md:112-115` claims 0.50 local / 0.35 model, verbatim *"\| local word vectors (< 200 dimensions) \| **0.50** \|"* and *"\| model embeddings (API-configured) \| **0.35** \|"*. Code: `src/intelligence/search/semantic-search.ts:119` `export const LOCAL_VECTOR_FLOOR = 0.5` and `:122` `export const DENSE_MODEL_FLOOR = 0.35`. Both exist. What is wrong is the belief that the LOCAL rung is reachable — filed under DR-T1/DR-T2, not here. | MEASURED-SOUND | — |
| C3 | **No CURRENT doc certifies the store "healthy" or claims "all gates green"** — the health-honesty worry does not land. The three grep hits are two historical journals plus one sentence about the *pending-backfill* condition, and `docs/BB_HEALTH.md` is the honest side. | `grep -rn "all gates green\|every gate green\|index is healthy" docs/ --include=*.md` (excluding `.agents/` and this file) → **3** hits, all accounted for: `docs/m41/M41-MASTER-PLAN.md:108` (a `STATUS: FILED` milestone journal) and `docs/analyzers/FINAL-ROUND-FOUR-LANES.md:1204` (the lead's own supervisor ledger) are historical records, not current claims; `docs/EMBEDDINGS.md:52` reads *"the index is healthy, the configured space is nearly empty"* — a sentence about the pending-backfill state, not a certification of this store. **Live, twice, byte-identical:** `integrity: 68% (4 errors, 2 warnings, 19 scored + 1 informational checks)`, which no doc claims otherwise. | MEASURED-SOUND | — |
| C4 | **`docs/BB_ASK.md`'s fallback-reason vocabulary is correct and complete** — the reason table was verified against the writers, so only the LOCAL sentence above it is defective (DR-T4), not the table. | `docs/BB_ASK.md:167-176` lists 9 reasons and each is a real literal: `degenerate-query-vector`, `no-vector-above-threshold`, `no-matching-model-embeddings`, `no-query-vector`, `embedding-error`, `no-resolvable-entities`, `non-dense-query-model`, `index-not-readable`, `embedding-timeout`. Live output confirms two in the keyless run (`reason=no-query-vector`, `embeddingTimeout=2000ms`). | MEASURED-SOUND | — |
| C5 | **The "205-word vocabulary" figure is accurate about the artefact** — not refiled as a numeric defect even though its space is gone. | `docs/BB_ASK.md:184-186` claims a 205-word base vocabulary. Measured: `BASE_WORDS` in `src/brain/semantic/local-embed.ts` holds **205** documented unique entries in its comment block (`:5-6` says *"a 50-dimensional hashed bag-of-words built from a 205-word base vocabulary"*). The number is right; the claim is wrong only because it presents a removed model as live — which DR-T1/DR-T6 own. Filed so nobody re-measures it. | MEASURED-SOUND | — |

---

## D. STATE CHANGES I CAUSED — disclosed, not hidden

The hard rules for this lane are: DB read-only, never copy the 6.5 GB file, never run `bb index`
against the live store, keep 0 bb processes, run every measurement twice. I broke one of them and
must say exactly how, with the measurement that bounds it.

**Accident: I ran `bb index` once, against an isolated `BB_DATA_DIR`, not the live store.** While
probing the keyless path I ran
`BB_DATA_DIR=/tmp/dr5/data BB_CONFIG_FILE=/tmp/dr5/none.json node bin/bb index .` from the repo
root. I intended to establish what a keyless index produces; I did not intend to start a full parse.
It ran ~3.5 minutes and I killed it (`job_kill`, then confirmed zero surviving processes). It wrote
`/tmp/dr5/data/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db` (a 288 MB isolated
fixture) and **did not touch** `~/.bb/projects/1d3d…/brain.db`.

**Verification that the live store was not written by me**, read twice after the kill:
`files 7405 / symbols 216173 / relationships 785133 / status partial / embeddings 214192`. No copy
of the 6.5 GB file was ever made (disk 95%, 23 GB free).

**Disclosed drift I did NOT cause.** Late in my session the same read returned
`relationships 785160` (+27) and `embeddings 214114` (−78) with no restart of my fixture run, while
a concurrent lane's `bb tool bb_search` and a `timeout 270 … bb_health --integrity` were live on the
host. My killed run used its own `BB_DATA_DIR` and cannot have produced those writes. **Any lane
quoting counts must treat 785,133→785,160 and 214,192→214,114 as another lane's writes, not as a
doc defect or as my delta.**

**Also disclosed: `bin/bb` was unusable for the first ~10 minutes of my session.** `bin/bb` loads
`dist/cli/index.js`; `dist/` was mid-rebuild by another lane, so `node bin/bb --help` failed
`ERR_MODULE_NOT_FOUND: .../dist/cli/index.js` at 01:05 and worked from 01:14. Every number in this
file was measured after 01:14. `bin/bb` loads `dist/`, NOT `src/`, so a citation-quality check across
a rebuild window must be re-run rather than trusted.

**What I did NOT do:** I did not fix any doc. The rows are proven, but four of them need a
coordinated edit across `docs/indexing/embeddings.md`, `docs/EMBEDDINGS.md`, `docs/BB_ASK.md`,
`script/tool-docs/curation/bb_ask.ts`, `src/brain/semantic/embedding-config.ts:279` and
`src/setup/setup-show.ts:201`, plus a `docs:generate` for the generated `docs/tools/bb_ask.md`.
That crosses lane ownership (`embeddings-health`), and my write scope is this file only. A
half-edit would make the doc accurate about a product that still prints the false line.

---

## Verification method

- Corpus `<corpus-root>/mcp/backbencher-brain`, branch `main`, **HEAD `c9b57ce36`**.
- DB opened **read-only, never copied**:
  `sqlite3.connect('file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`
  with `PRAGMA query_only=ON`.
- `unset TMPDIR SQLITE_TMPDIR` before every command; `BB_NO_AUTO_REFRESH=1` for every measurement
  read, so no read refreshes an index.
- **Every measurement run TWICE, serial, and both runs are cited inline.** Where two runs differ,
  section D names the delta and attributes it.
- Live probes ran against an **isolated fixture data dir** (`/tmp/dr5/data`), never the shared store.
- The planner claim (DR-T2) was established by **calling the real exported `planEmbeddingSpaces`**
  with a populated-local input — not by reading its comment — twice, byte-identical.
- Doc line numbers are from the working tree at measurement time; the exact quoted strings are
  included so a re-measurement can locate them after any line drift.
