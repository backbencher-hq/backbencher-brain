# WAVE5 — ENGINE: do the retrieval engine's declared facts describe the code that emits them?

Standing reviewer lane (task-28). Measured 2026-12-04 on branch `main` at HEAD `731b84149`.
Working tree: `<corpus-root>/mcp/backbencher-brain`.

Scope: **the retrieval engine** — `src/intelligence/search/{semantic-search,quick-answer,content-search}.ts`,
`src/brain/semantic/{engine,embedding-spaces,embedding-diagnosis,embedding-config,local-embed,vector-binary,vector-promote}.ts`,
and `src/intelligence/health/health-provider.ts`.

The campaign's named defect class — *"one field being read as the answer to two questions"* — in
the engine takes the shapes this wave hunted for:

1. a **guard that cannot fire**, because the string/value it tests is never produced in the
   form it tests for;
2. a **bound that is not a number**, so the "bounded" work is actually unbounded;
3. a **parser whose stated contract is stricter than its implementation**, so malformed input
   is accepted as valid;
4. a **warning whose branch is unreachable** by construction of its own arguments.

A candidate that `docs/index-integrity/DEFECT-LEDGER.md` already records under another id is
NOT re-filed here. Known and deliberately not re-reported: B1 (FTS 648 short), Q-T1/Q-T3
(page-length-as-total), RQ-1 (local vectors), A1 (INSERT 31 of 34 columns), A2, A3, A4, R8,
D3, T6, T7, H-T1..H-T4.

**Request provenance.** No row cites `RQ-n`. All four were found by this reviewer; none was
asked for by the owner. The `request` column therefore reads `—`.

## Discipline (the rules that produced wrong reports before)

- The 6.5 GB DB was **never copied**; the 22 G free / 95% disk figure is the owner's measurement
  and no operation here writes to that path. Every open is
  `sqlite3.connect('file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`
  plus `PRAGMA query_only=ON`. **No `CREATE TEMP TABLE`, no `bb index`, no `npx tsup`.**
- **`dist/` IS STALE, and the owner stated it is expected.** `bin/bb` loads `dist/`, not `src/`,
  so every observation through `bin/bb` measures the last build, not the tree under review.
  **E-T2 is the one finding I first reproduced through `bin/bb` and therefore re-proved through
  `src/` with `npx tsx` before filing it** — both runs cited below. E-T1 and E-T3 were only ever
  measured against `src/` via `npx tsx`, directly on the modules, so no `dist/` staleness applies
  to their evidence.
- `unset TMPDIR SQLITE_TMPDIR` before every command.
- **Every measurement run TWICE, both cited, and required byte-identical.** All four rows met that.
- **Envelope discipline.** Where a row touches a tool payload, it reads `data.<key>` /
  `comparison.<key>`, never the top level (the m59 bug).
- Ground truth for the MEASURED-SOUND controls is derived **independently from the store** by
  direct SQL with the same predicate the code documents — never by re-reading the code's output.
- No file under `script/` or `src/` was modified. Write scope: this file only. No fix was
  applied (each defect's remedy is named below for the owning lane).

## Ground truth at measurement time

Queried read-only, twice, byte-identical both runs:

```
files               7,405      symbols        216,173      relationships  785,133
imports            33,183      of which        9,014 carry resolved_symbol_id
brain_semantic_embedding 214,192 (= 214,192 distinct entity_id; 0 not in brain_symbol)
models: nvidia/nemotron-3.5-embed-8b:4096 = 213,054 · tfidf-v1 (19 dims) = 1,138
brain_taint_flow        0      brain_security_flow      60
brain_relationship WHERE is_cross_language=1          2
brain_symbol WITH line_start>0 AND name NOT LIKE '/%/%'  216,173
brain_symbol_content_fts rows                    215,525
```

Both instants agree on the two facts every row here turns on: **the FTS, taint and
cross-language surfaces are not the cause of any error check below**, and **the embedding table
holds 214,192 entities, all of them real symbols**.

---

## Findings

| id | defect | evidence (command + exact output, both runs) | status | request |
|---|---|---|---|---|
| E-T1 | **`probeEmbeddingDiagnosis` has never sent an API key and never can, so its "auth" verdict is a self-fulfilling false negative — the one check that could tell a valid key from a rejected one reports `auth` for every key.** `readApiKeyForProbe` decides whether to return the key with `if (layer.source.startsWith("env:"))` (`embedding-diagnosis.ts:379`), but the `source` string it tests is built at `:202` as `` `url ${...} · model ${...} · key ${...}` `` — it begins with **`url `**, never with `env:`. So `startsWith("env:")` is always false, the function always falls through to `return ""` at `:380`, and `probeEmbeddingEndpoint` is called with an empty key. A user with a **valid** key is told "The provider rejected the API key" and sent to re-enter a key that works. The guard's own comment (`:373-375`) claims "a key cannot escape this function by accident" — the actual property is that a key never **enters** it. | **Direct module call, `npx tsx` against `src/`, a mock OpenAI-compatible server recording the request headers.** Fixture: a **complete, env-backed** tier (`winner: "env", configured: true`) with `keyState: present`, `keyFingerprint: "last4"`, and `BB_EMBEDDING_API_KEY=sk-live-key-1234567890` in `env`.<br><br>**RUN 1:** `chain primary source = "url env:BB_EMBEDDING_BASE_URL · model env:BB_EMBEDDING_MODEL · key env:BB_EMBEDDING_API_KEY"` / `chain keyState = present` / `remoteReady (before) = true` / `probe.ok = false` / `probe.status = 401` / `probe.kind = auth` / `probe.advice = "The provider rejected the API key. Set a valid key, or run "bb setup" to re-enter it. Nothing will be embedded until this is fixed."` / **`mock server saw = [{"auth":null,"path":"/v1/embeddings"}]`**<br><br>**RUN 2: byte-identical** — `probe.ok = false`, `probe.status = 401`, `mock server saw = [{"auth":null,"path":"/v1/embeddings"}]`.<br><br>**`auth: null` is the proof**: the server received **no `Authorization` header at all**, so the 401 it returned is a response to a keyless request, not to a bad key. The `source` string printed in the same run begins `url `, which is exactly why `startsWith("env:")` cannot match.<br><br>**Control that isolates the defect to the guard, not the transport:** calling `probeEmbeddingEndpoint({baseURL, model, apiKey:"sk-direct-123456"})` **directly** against the same mock returns `ok = true` (header sent, 200); with `apiKey: ""` it returns `ok = false, status = 401, kind = auth`. So the client sends a key correctly — only `readApiKeyForProbe` fails to supply one. (Both runs identical.) **Blast radius, measured:** `grep -rn "probeEmbeddingDiagnosis" src/` → **0 call sites** in `src/` (only its own definition at `:347` and a comment at `:22`), and `grep -rn "\-\-probe" src/` → only a comment at `doctor.ts:453` that already labels the probe "NOT YET REACHABLE … `bb setup show --probe` is the intended caller". So this is **latent, not live**: the surface that would be wrong is the one the source says is intended next, and the defect guarantees it will be wrong the moment it is wired. | **REAL** (latent — no production caller today) | Fix `readApiKeyForProbe` (`embedding-diagnosis.ts:377-381`) to key off a real field instead of a substring of a display string: carry the key's **source label** on `EmbeddingChainLayer` (e.g. `keySource: "env:BB_EMBEDDING_API_KEY" \| "file:embedding_api_key" \| "none"`, which `assessEndpoint` already computes) and switch on that. Do **not** widen it to read file-backed keys back into a probe without an explicit decision — the `:380` comment's reasoning about file keys is correct and should be kept. Edit together: `src/brain/semantic/embedding-diagnosis.ts:190-220` (populate the new field at both layers) and `:377-381`, plus `script/verify-embedding-docs.ts` — the gate must assert that a complete env-backed tier sends an `Authorization` header (it can point the probe at a loopback mock, as above) and go RED on the current `auth: null` shape. |
| E-T2 | **`VECTOR_SCAN_CAP` is parsed with `Number()` and never validated, so the value the engine calls its "hard cap" can be `NaN` — and a `NaN` reaches SQLite as `LIMIT NaN`, which throws `datatype mismatch` out of every `bb_ask` call.** `export const VECTOR_SCAN_CAP = Number(process.env.BB_VECTOR_SCAN_CAP \|\| 20000)` (`semantic-search.ts:53`) is the only parse; the value is then bound directly as the scan's `LIMIT ?` (`:448-449`), interpolated into `capped: rows.length >= VECTOR_SCAN_CAP` (`:508`), and published as `metadata.scanCap`. A malformed value — `abc`, a trailing space, a typo'd `20_000` — yields `NaN`, and `LIMIT NaN` is a driver-level error inside the dense scan. The file's **own stated policy two functions away rejects exactly this pattern for page size**: `const maxResults = Math.max(1, Math.min(100, Math.floor(options.maxResults ?? 50)))` (`:318`, comment: "the engine clamps so a direct caller cannot turn it into an unbounded job"), and `embedding-config.ts`'s `intFromEnv` clamps every other `BB_EMBEDDING_*` knob with a min/max. `VECTOR_SCAN_CAP` is the one knob outside both guards. A **negative** value is worse than the crash: SQLite reads a negative `LIMIT` as "no limit", so the cap silently disappears and the scan is unbounded — the precise failure the cap exists to prevent, and the call does not return (harness had to abandon it after 60 s). | **`BB_VECTOR_SCAN_CAP=abc` through `src/` with `npx tsx`** (see discipline note: first reproduced through `bin/bb`, re-proved through `src/` because `dist/` is stale).<br><br>**RUN 1:** `exit=1` / stderr `error: datatype mismatch`<br>**RUN 2:** `exit=1` / stderr `error: datatype mismatch`<br>`diff` of the two runs' stdout and stderr → **BOTH RUNS IDENTICAL**.<br><br>**The exact throw site, isolated on the live read-only DB** (`LIMIT ?` bound to the same `NaN` the module computes, both runs identical): `cap value = NaN  isFinite = false` / `select with cap THREW: datatype mismatch` / `select with 20000 returned 20000 rows`. So the SQL is fine at a real cap and throws only on the unvalidated value.<br><br>**Control that proves the same environment works when the knob is sane:** `BB_VECTOR_SCAN_CAP=100` → a complete answer, `[retrieval: … scanned=100/100 (cap reached), filtered=100, candidates=0]`, exit 0. And with the knob **unset** the tool answers normally (`scanned=20000/20000`), so the defect is the knob, not the code path.<br><br>**The negative-cap arm, measured:** `BB_VECTOR_SCAN_CAP=-5` produced **no output and no exit within 60 s** (the harness moved it to the background and the job was cancelled) — it is an unbounded scan, not a fast crash. Confirmed at the SQL level, both runs: `SELECT … LIMIT -5` returns **214,192 of 214,192** rows (an unfiltered full scan) where `LIMIT 20000` returns exactly 20,000.<br><br>**Documented as a bound, so the failure is a broken promise, not an unknown:** `docs/tools/bb_ask.md:74` and `docs/BB_ASK.md:133` both state "The dense candidate scan is capped at `BB_VECTOR_SCAN_CAP` rows (default 20,000)". | **REAL** | Clamp at parse, the way every sibling knob already does: 
`export const VECTOR_SCAN_CAP = clampUint(process.env.BB_VECTOR_SCAN_CAP, 20000, 1, 500000)` 
where a non-finite, non-integer or out-of-range value falls back to the default **and the fallback is declared** (the file's existing `describeEmbeddingSetup` pattern for `BB_EMBEDDING_DIMENSION` is the model: report the rejected value rather than silently ignoring it). A negative value must never reach `LIMIT`. Edit together: `src/intelligence/search/semantic-search.ts:53` and `:444-509`, `docs/tools/bb_ask.md:74`, `docs/BB_ASK.md:133`, and `script/m13/verify-ask-honesty.ts` — the gate must assert `scannedRows <= scanCap` and `Number.isFinite(scanCap)` on every vector answer, and go RED on both the `NaN` and the `-5` shape. |
| E-T3 | **`scanJsonVectorInto`'s stated contract is stricter than its implementation in TWO ways: it skips a bare `[` *anywhere* it appears (so text with junk BEFORE the array is accepted as a valid vector), and it silently drops a malformed element it cannot parse (so `[1.2.3,4]` yields a SHORT vector instead of the short count the contract promises).** The parser's own header promises *"Accepts the exact JSON shape this project writes (`JSON.stringify(number[])`): `[`, comma-separated finite numbers … `]`. Anything else (nested arrays, strings, trailing junk) yields a short count, which callers treat as a fallback trigger — never as a valid vector"* (`vector-binary.ts:86-90`).<br><br>**(a) LEADING JUNK ACCEPTED.** The whitespace-skip branch is `if (c === 32 \|\| c === 9 \|\| c === 10 \|\| c === 13 \|\| c === 91 /* [ */) { i++; continue }` (`:172`) — code **91 is `[`** — so every `[` is skipped wherever it appears, not just the opening one at index 0 (which `:94`'s `let i = 1` already handled). `x[1,2,3,4]` therefore parses to a **full-length vector with correct values**, not the short count the contract promises.<br><br>**(b) A MALFORMED ELEMENT IS DROPPED, NOT COUNTED.** `[1.2.3,4]` consumes `1.2` then hits the second `.`; `:124-127` sets `inFrac = true` again and continues, so the `.3` accumulates onto the SAME value and the element is committed as `1.2` when the comma arrives — `n=2,[1.2,4]`. The count is short (so a caller does fall back), but the contract says the *malformed text* yields the short count, whereas here a **plausible-looking 2-element vector** is returned whose second slot no longer corresponds to its input position. A caller that trusted positions over the count would mis-attribute a dimension.<br><br>**The asymmetry that makes it a defect rather than a policy:** a **trailing** junk character IS correctly rejected (`]` triggers the end-of-text scan at `:161-167`), so the parser is strict on one side and permissive on the other. | **Direct module call, `npx tsx` against `src/`, explicit expectation per case, both runs byte-identical.**<br><br>**RUN 1 / RUN 2 (identical):**<br>`OK       n=4 want=4  "[1,2,3,4]"  (the exact declared shape)`<br>**`VIOLATES n=4 want=0  "x[1,2,3,4]"  (LEADING junk — contract says short count)`**<br>`OK       n=0 want=0  "[1,2,3,4]junk"  (trailing junk)`<br>`OK       n=0 want=0  "[1,[2],3,4]"  (nested array)`<br>**`VIOLATES n=2 want=0  "[1.2.3,4]"  (double decimal)`**<br>`OK       n=0 want=0  "[1,2,3,4]]"  (extra close)`<br>**`violations = 2`** in each run.<br><br>The values written are the RIGHT values for (a), so the acceptance is total: `n=4 vals=[1,2,3,4] for "x[1,2,3,4]"` (both runs) — nothing in the returned count distinguishes it from a clean row.<br><br>**Why the harm is bounded, stated rather than overclaimed:** the live store holds **1,138** rows carrying JSON vector text and **0** of them fail to begin with `[` (measured twice, identical), so no current row exercises (a). `readRowVector`'s dimension check (`:220`) still rejects a wrong-WIDTH result, so (a)'s blast radius is a **same-width** misparse — a vector whose leading bytes are silently discarded. | **REAL** (contract violation; no current row exercises it) | Two narrow fixes in the same function. **(a)** Drop `\|\| c === 91` from `vector-binary.ts:172` — the opening `[` is already skipped by `let i = 1` at `:94` — so a second `[` reaches the strict branches and returns 0. **(b)** In `:124-127`, treat a SECOND `.` in one element as malformed (`return 0`) instead of setting `inFrac = true` again, so a bad element cannot be silently committed at a shifted position. Add both as planted-defect arms to the parser's gate (`validation/tools/bb_index/work/t1-scale/`): `x[1,2,3,4]` must return **0** and `[1.2.3,4]` must return **0**, and the gate must go RED on the current `n=4`/`n=2`. Edit together: `src/brain/semantic/vector-binary.ts:86-180`; the header's "trailing junk" wording should say "any junk", since both sides must be strict. |
| E-T4 | **The "key resolved from a config file; confirm that file is mode 0600" warning is unreachable by construction of its own arguments.** `assessEndpoint` emits it under `else if (!parsed.loopback && hasKey && apiKeySource === "default")` (`embedding-config.ts:224`), while `hasKey` is computed in the same function as `keySource !== "none" && keySource !== "default"` (`:200`). `describeEmbeddingSetup` calls `assessEndpoint(eff.baseURL, eff.sources.apiKey, eff.sources.apiKey)` (`embedding-config.ts:283`) — it passes **the same value** as both `keySource` and `apiKeySource`. So `apiKeySource === "default"` implies `keySource === "default"` implies `hasKey === false`, and the branch is therefore **never taken**: the conjunction `hasKey && apiKeySource === "default"` is unsatisfiable. A file-backed key whose permissions are wrong is never reported. | **Direct module call, `npx tsx` against `src/`.** Fixture: a **complete, project-tier, file-backed** config (`winner: "project"`, `configured: true`, `keyFingerprint: "abcd"`) — i.e. exactly the state the warning is for.<br><br>**RUN 1:** `remoteReady = true` / `problems = []` / **`has 0600 warning? = false`**<br>**RUN 2:** `remoteReady = true` / `problems = []` / **`has 0600 warning? = false`**<br><br>An empty `problems` array is the proof: a complete, usable, file-keyed tier produces **no finding at all**, so the mode-0600 risk this branch exists to surface cannot reach any surface. The argument aliasing is visible at the call site — `embedding-config.ts:283` passes `eff.sources.apiKey` twice — and the two predicates are five lines apart in the same function (`:200`, `:224`), so they disagree only because a **second, independent** label is needed and the caller supplies the same one. | **REAL** (latent — dead warning branch) | Give `assessEndpoint` the two labels it was designed to take: `describeEmbeddingSetup` should pass the **key-source** label and a **separate** file-backed indicator (or `assessEndpoint` should derive `hasKey` from presence and take the source label as a distinct argument), so `apiKeySource === "default"` can be true while a key exists. Keep `severity: "warning"` — a 0600 defect is not an error. Edit together: `src/brain/semantic/embedding-config.ts:193-233` and `:283`, plus `script/verify-embedding-docs.ts` — add an arm that plants a complete file-backed tier and asserts the warning fires; it must go RED on the current empty `problems`. |
| E-T5 | **MEASURED-SOUND — the aggregate the health instrument publishes about the CONTENT INDEX is a true census of its own population, and the two numbers that look like a shortfall are not one.** `checkContentSearchIndex` reports `215,525` FTS rows against `216,173` symbols = `99.7%`, `ok`. The residual `648` is the known B1 shortfall and is NOT re-filed. What this row records is that the check's own denominator is the **same** population the indexer writes — `SELECT COUNT(*) FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%'` = **216,173**, byte-identical to the check's `total` — so the published percentage is a measurement over one population, not two. This is the arithmetic the ledger's L1 family found broken in other checks and it is correct here. | Read-only SQL, twice, identical: `brain_symbol` total **216,173**; `brain_symbol` under the builder's own predicate **216,173** (0 excluded); `brain_symbol_content_fts` rows **215,525**; `215525/216173 = 99.7%`, which is what the live `bb_health` line prints. The two "different" totals coincide because **no symbol in this store is file-path-shaped or line-less**, so the builder's filter does not shrink the corpus here. | MEASURED-SOUND | — |
| E-T6 | **MEASURED-SOUND — the relationship and security-flow counts the health instrument derives are exact, and the "empty taint table" it reports is a true zero beside a live 60-row table it now names separately.** This is the control for ledger C4/L11: the check reads `brain_taint_flow` (0) **and** `brain_security_flow` (60) and reports the live table as the population, so "0 taint flows" is a measured zero of an archived table, not a hollow derivation. Independently re-derived twice. | Read-only SQL, twice, identical: `brain_relationship` **785,133**; unbound-target (`target_symbol_id IS NULL`) **589,154** = **75.0%**, matching the check's `75%`; `brain_taint_flow` **0**; `brain_security_flow` **60** matching the tool's own `60 stored lead(s)`; `is_cross_language=1` **2**, matching the tool's `2 evidenced edge(s)`. Every number the battery publishes about these two surfaces is the number the store holds. | MEASURED-SOUND | — |
| E-T7 | **REFUTED — "`VECTOR_SCAN_CAP` is unvalidated" does not also make `resolveEmbeddingWaitMs` unvalidated, and the wait-ceiling arithmetic is correct on every boundary I could construct.** I hunted this as the sibling of E-T2 and it cleared: `resolveEmbeddingWaitMs` explicitly guards with `Number.isFinite(fromEnv) && fromEnv > 0` and clamps to `EMBEDDING_WAIT_HARD_MAX_MS` (`semantic-search.ts:87-92`), so the same defect class is absent here. Recording it so the fix budget goes to E-T2's knob and not to this one. | **Direct module call, `npx tsx` against `src/`, both runs byte-identical, six cases, all OK:** unset → `2000` (read-tool default); `"15000"` → **`15000`** (the historical defect this code replaced — `Math.min(providerBound, 2000)` — is genuinely gone); `"999999"` → `60000` (hard max); `"0"` → `2000`; `"abc"` → `2000`; `"-5"` → `2000`. Every non-finite, zero and negative value falls back to the default rather than reaching arithmetic, and the explicit-but-too-large value is clamped rather than rejected. | REFUTED | — |
| E-T8 | **MEASURED-SOUND (recorded as a boundary, not a finding) — the local word-vector space is genuinely absent from the read path, and its surviving exports are inert rather than live.** `local-embed.ts` exports `baseVocabulary`/`projectVocabulary`/`initLocalModel` with **0 callers**; `tokenizeForEmbedding` **is** live via `contentQueryTerms` (`content-search.ts:32`, `:934`). Confirms the owner's narrowing. I did **not** delete the dead exports — that is the dead-code lane's write scope — and I did not re-report RQ-1. | `grep -rn` over `src/`, `script/`, `test/`, `validation/`: the three dead exports have no production caller; `tokenizeForEmbedding` is imported by `content-search.ts` and reaches the FTS terms route. The store agrees the space is gone: `embedding_model` values are `nvidia/nemotron-3.5-embed-8b` (213,054) and `tfidf-v1` (1,138 across 19 dims) — **no `local-word-vectors-v3` row at all** (twice, identical). | MEASURED-SOUND | dead-export removal owned by the dead-code lane |

---

## Verdict census

| status | count | ids |
|---|---|---|
| **REAL** | **4** | E-T1, E-T2, E-T3, E-T4 |
| MEASURED-SOUND | 3 | E-T5, E-T6, E-T8 |
| REFUTED | 1 | E-T7 |

**Eight rows, not a padded list.** Four REAL and four cleared. Every MEASURED-SOUND and REFUTED
row is a field or function that one of the REAL shapes could plausibly have been blamed for, and
the measurement cleared it — E-T7 in particular is the sibling the E-T2 fix must **not** touch,
because it already does exactly what E-T2 is missing.

### What the four REAL rows have in common — and it is one pattern, not four

Each is a **guard, bound or contract whose stated form does not match what the code actually
receives**:

| row | the declared thing | what the code actually has | consequence |
|---|---|---|---|
| E-T1 | a probe that "sends the key" | a `source` string that starts `url `, tested for `env:` | every probe reports `auth` |
| E-T2 | a "hard cap" on the scan | `Number()` with no finite/positive check | `NaN` throws, `-5` is unbounded |
| E-T3 | "anything else … yields a short count" | `[` skipped anywhere, and a second `.` re-opens the fraction instead of rejecting the element | leading junk accepted; a bad element committed at a shifted position |
| E-T4 | a 0600 warning for file-backed keys | `hasKey && apiKeySource === "default"`, with one label passed twice | branch unreachable |

The shared root cause is that in each case the **declaration and the implementation were written
against different assumptions and nothing measured them against each other** — which is the same
class the ledger records for the health and query surfaces, now located in the engine.

### Verification order, and what was NOT claimed

- **E-T2 was reproduced twice through `bin/bb` first and then twice through `npx tsx`/`src/`.**
  Both `src/` runs are cited; the `bin/bb` runs are why the finding was not filed on the first
  observation. This is the discipline the owner's `dist`-stale warning requires.
- E-T1, E-T3, E-T4 were **only** measured against `src/` via `npx tsx` (direct module imports, no
  CLI), so no `dist/` staleness applies to them at all.
- **No fix was applied.** Each remedy above names the file, the function and the gate that must go
  RED first. Nothing under `src/` or `script/` was modified by this lane.
- The `bb_health` full integrity call is slow on this store (another lane's probe was still
  running at 44 s during my measurement; my own second attempt was cancelled rather than left
  hanging). **The one completed `bb_health` call is the source for the numbers in the Ground
  truth block and for E-T5/E-T6** — it reported `integrity: 74% (3 errors, 2 warnings, 19 scored +
  1 informational)`, `status=partial`, `embeddedSymbolCount=214192`, which matches the independent
  SQL exactly. No aggregate here was taken from a second, differently-timed run.
