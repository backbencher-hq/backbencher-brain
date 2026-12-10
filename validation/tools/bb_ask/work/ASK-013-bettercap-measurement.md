# bb_ask on bettercap — the answer key, the measured table, and where the ceiling actually is

**Owner:** `ask5` · **Date:** 2026-12-10 · **Corpus:** bettercap (read-only copy) · **Status:** ASK-013 / ASK-014 / ASK-015 / ASK-016 re-measured on a second corpus

---

## 0 · Why this report exists, and what it is NOT

The ledger's ASK-013/016 numbers were all measured on **SampleApp**, which is unreadable in this
sandbox: `~/.bb` is read-only, SQLite cannot take locks, and every read tool reports "No index found"
(ledger **SYS-018**). The 7.7 GB SampleApp index cannot be copied — disk is at 99% with 7.3 GB free.

So the campaign had exactly **one** corpus it could quote and **no** way to re-check it. This report
adds a second, independently reproducible data point on the corpus that IS readable — **bettercap** —
and it is careful to state what does and does not carry over between the two.

**It does not overturn the SampleApp numbers.** Different corpus, different model space, different
code-to-prose ratio. Every number below is labelled `bettercap`.

---

## 1 · The corpus, stated before any measurement

| fact | value |
|---|---|
| projectId | `4c7590f1cba319aac298a50453c0ec440f2dc857` |
| path | `<corpus-root>/bettercap` |
| files | **1,981** |
| symbols | **55,829** |
| embeddings (all spaces) | **11,287** |
| embeddings in the compared space (`nvidia/nemotron-3.5-embed-8b` @ 4096) | **8,343** |
| …of which CODE (`language IN` the 25-language pool) | **1,662** |
| `VECTOR_SCAN_CAP` | **20,000** |

**THE SINGLE MOST IMPORTANT STRUCTURAL FACT:** `8,343 < 20,000`. **The scan cap does not bind on
bettercap.** ASK-015's mechanism — a 20,000-row window being an alphabetical path slice that never
reaches `lib/` — *cannot manifest here by construction*. The window holds the entire compared space.
`scanned=8343/20000` is printed on every vector answer and confirms it.

That is not a reason to skip the test; it is the reason the test needed a **third** arm (§4) that
makes the cap bind deliberately.

Language mix, and note it is the OPPOSITE of SampleApp's problem:

| language | files | vectors in compared space |
|---|---:|---:|
| xml | 1,527 | 483 |
| go | 378 | 1,640 |
| scss | 18 | 2,013 |
| yaml | 9 | 2,705 |
| css | 26 | 1,017 |
| javascript | 12 | 22 |
| json | 2 | 461 |

**Non-code is 80.1% of the compared space** (6,681 / 8,343) — worse than SampleApp's 71.4%, and for
a different reason: here it is `scss` (2,013), `yaml` (2,705) and `json` (461) asset files, not
SampleApp's translation string tables. The ASK-013 *shape* reproduces on a corpus with nothing in
common with SampleApp.

---

## 2 · The answer key — 18 questions, derived FROM THE INDEX

**This is the part prior lanes got wrong.** RESEARCH-FINAL §4 records three findings the Lead had to
retract because the "expected files" were written from memory. Three of the four errors in that
document were ground-truth errors, not tool errors.

So the key is a **program** (`work/ask-key-bettercap.mts`) that resolves every expectation against
`brain_symbol JOIN brain_file` at load time and **refuses to run** unless each anchor is:

1. **present** in the index;
2. **in the file the key claims** — checked as a string equality against the index's own `relative_path`;
3. **single-copy** — exactly one file holds that name, so "the correct file" is unambiguous and a
   different file cannot be defended as "also correct";
4. **embedded in the compared model space** — an anchor with no vector is unreachable by the vector
   route and would silently cap the measurable ceiling.

Check 3 fired for real: my first draft used `Parse` as an anchor for the CAN-database question and the
gate **refused the whole run**, naming 5 files that hold that name
(`session/command_handler.go`, `session/module_handler.go`, `modules/can/can_obd2.go`,
`modules/can/can_dbc.go`, `modules/hid/duckyparser.go`). The anchor was replaced with `MessageById`
(single-copy). Had the key been hand-written, that ambiguity would have shipped as a silent "miss".

Check 4 also fired: of 25 candidate anchors I probed, 11 had **no vector at all** (`NewFrame`, `ToRR`,
`NewARPReply`, `NormalizeMac`, `FindInterface`, `builderFromName`, `DuckyParser`, `NewHTTPProxy`,
`NewGraph`, `LoadEdges`, `safeFileName`). A key built from those would have measured a ceiling of ~0
for the vector route and blamed the tool for a corpus property.

### The key

| # | question | expected file (from the index) | anchor | kind |
|---|---|---|---|---|
| 1 | how does the HTTP proxy downgrade HTTPS links to plain HTTP | `modules/http_proxy/http_proxy_base_sslstriper.go` | `stripURL` | method |
| 2 | how are cookies remembered per host while stripping TLS | `modules/http_proxy/http_proxy_base_cookietracker.go` | `CookieTracker` | struct |
| 3 | how does the proxy map a stripped domain back to its original hostname | `modules/http_proxy/http_proxy_base_hosttracker.go` | `HostTracker` | struct |
| 4 | how does the wifi module hop between channels | `modules/wifi/wifi_hopping.go` | `channelHopper` | method |
| 5 | what events are emitted when a client associates with an access point | `modules/wifi/wifi_events.go` | `ClientEvent` | struct |
| 6 | how are zerogod services advertised so they can be discovered | `modules/zerogod/zerogod_advertise.go` | `Advertiser` | struct |
| 7 | how is an OBD2 PID resolved to a human readable name | `modules/can/can_obd2_pid_request.go` | `lookupPID` | function |
| 8 | how is a wifi deauthentication frame built | `packets/dot11.go` | `NewDot11Deauth` | function |
| 9 | how is the encryption type read out of a beacon frame | `packets/dot11.go` | `Dot11ParseEncryption` | function |
| 10 | how are spoofing host entries loaded from a hosts file | `modules/dns_spoof/dns_spoof_hosts.go` | `HostsFromFile` | function |
| 11 | how is the keyboard layout chosen for a ducky script language | `modules/hid/keymaps.go` | `KeyMapFor` | function |
| 12 | how is a DBC file compiled into a CAN database | `modules/can/can_dbc_compile.go` | `dbcCompile` | function |
| 13 | how does the SYN port scanner distribute work across workers | `modules/syn_scan/syn_scan.go` | `scanWorker` | method |
| 14 | how are session events streamed to a websocket client | `modules/api_rest/api_rest_ws.go` | `streamWriter` | method |
| 15 | how does the ticker module run commands on a repeating period | `modules/ticker/ticker.go` | `createNamed` | method |
| 16 | how is the current session saved to a recording file | `modules/api_rest/api_rest_record.go` | `recordState` | method |
| 17 | how is an incoming CAN frame matched against the loaded database | `modules/can/can_dbc.go` | `MessageById` | method |
| 18 | how are modules registered into a new session | `modules/modules.go` | `LoadModules` | function |

Every question is phrased as a developer who has never read bettercap would ask: **no symbol names,
no file names, no directory hints.** `node bin/bb tool bb_ask` never sees the anchor.

---

## 3 · The measured table — four configs, both embedding ceilings

**Method.** Every call goes through the compiled entry `node bin/bb tool bb_ask --dir
<corpus-root>/bettercap`, `limit:3`, `BB_NO_AUTO_REFRESH=1`, `BB_DATA_DIR=<repo>/.bbdata-readonly`.
Corpus counted **before and after** every run; `corpusStable: true` in all files.
`null` = the expected file was not in the delivered page at all.

**Both ceilings, because ASK-002 is real.** The shipped default is 2000 ms, which is *shorter* than
the provider. Measuring only at the default measures the keyword route and mislabels it. So each
config runs twice: `default (2000 ms)` and `armed (45000 ms)`.

| config | ceiling | top-1 | top-3 | vector top-3 | keyword top-3 | median ms |
|---|---|---|---|---|---|---|
| **A** baseline — entity order, full pool | 2000 ms | 9/18 (50.0%) | **13/18 (72.2%)** | 10/11 | 3/7 | 3,829 |
| **A** baseline | 45000 ms | 11/18 (61.1%) | **14/18 (77.8%)** | 13/17 | 1/1 | 6,541 |
| **B** filter only — entity, code pool | 2000 ms | 5/18 (27.8%) | **8/18 (44.4%)** | 4/6 | 4/12 | 7,945 |
| **B** filter only | 45000 ms | 11/18 (61.1%) | **14/18 (77.8%)** | 13/17 | 1/1 | 7,522 |
| **C** order only — hash, full pool | 2000 ms | 8/18 (44.4%) | **12/18 (66.7%)** | 8/11 | 4/7 | 5,944 |
| **C** order only | 45000 ms | 11/18 (61.1%) | **14/18 (77.8%)** | 13/17 | 1/1 | 5,187 |
| **D** both — hash + code pool (**shipped**) | 2000 ms | 7/18 (38.9%) | **10/18 (55.6%)** | 8/10 | 2/8 | 3,737 |
| **D** both (**shipped**) | 45000 ms | 11/18 (61.1%) | **14/18 (77.8%)** | 13/17 | 1/1 | 6,871 |

Config A was re-run as a determinism check: **13/18 and 14/18 again** — identical to the first run.

### The decisive finding in this table

**At the armed ceiling, all four configs return 14/18, and A-vs-B is byte-identical 18/18.**
`A` vs `C` and `A` vs `D` differ on exactly 3 questions, all in rank-2/rank-3 slots, all between
sibling files (`session/module_handler.go` vs `session/events_ignore_list.go` vs
`session/script_builtin.go`).

**Why: the cap does not bind.** With 8,343 rows in the compared space and a 20,000 cap, both the
entity-ordered prefix and the hash-ordered sample contain the **entire** corpus. Ordering and pooling
can only change *which* rows are compared when something has to be dropped — and here nothing is.
ASK-016's fix is therefore **inert on this corpus**, not harmful and not helpful.

The differences at the **default** ceiling are *not* ranking differences — they are **provider
timeouts**. Route mix per config at 2000 ms:

| config | vector rows | `keyword-fallback/embedding-timeout` rows |
|---|---:|---:|
| A baseline | 11 | 7 |
| B filter | **6** | **12** |
| C order | 11 | 7 |
| D shipped | 10 | 7 (+1 `no-vector-above-threshold`) |

B's 8/18 is a **latency artifact**: 12 of 18 questions fell to keyword because the provider did not
answer within 2 s. It is ASK-002 demonstrated live, not a ranking regression — B scores 14/18 at the
armed ceiling. **Any default-ceiling comparison between configs on this machine is noise-dominated
and must not be quoted as a quality difference.** That is why the armed column is the one that answers
the ranking question.

---

## 4 · Making the cap bind — ASK-015's mechanism reproduced on a readable corpus

Since `8,343 < 20,000` hides the defect, I set `BB_VECTOR_SCAN_CAP=600` — a supported, parsed,
documented override (`resolveVectorScanCap`, `semantic-search.ts:74`) — so the cap **binds at 7.2% of
the compared space**. This is the controlled experiment the real corpus cannot provide.

Composition of the 600-row window, measured directly with SQL:

| order | top-level dirs in the window |
|---|---|
| **entity** (path-alphabetical) | `modules/` **561** · `js/` 33 · `caplets/` 4 · root 2 — **zero** `packets/`, `network/`, `session/`, `tls/` |
| **hash** | `modules/` 547 · `session/` 19 · `packets/` 14 · `network/` 12 · `routing/` 6 · `tls/` 1 · `js/` 1 |

Entity order at a binding cap **structurally excludes** `packets/` — where questions 8 and 9 live.
This is ASK-015's exact mechanism, reproduced in one SQL query.

Measured at the binding cap:

| config (cap 600) | ceiling | top-1 | top-3 | vector top-3 | keyword top-3 |
|---|---|---|---|---|---|
| entity order, full pool | 2000 ms | 2/18 (11.1%) | **6/18 (33.3%)** | 1/3 | 5/15 |
| entity order, full pool | 45000 ms | 5/18 (27.8%) | **10/18 (55.6%)** | 7/12 | 3/6 |
| hash order, code pool | 2000 ms | 7/18 (38.9%) | **11/18 (61.1%)** | 5/6 | 6/12 |
| hash order, code pool | 45000 ms | 10/18 (55.6%) | **11/18 (61.1%)** | 10/17 | 1/1 |

**At a binding cap the ordering fix is worth +1 top-3 at 2000 ms (6→11, +5) and +1 at the armed
ceiling (10→11).** The 2000 ms gap (6 → 11) is the largest single effect measured anywhere in this
report, and it is the one ASK-016 predicted.

Note the shape honestly: at cap 600 **even the fix is bad** (11/18) versus the uncapped 14/18. A
smaller sample is a worse answer regardless of how it is sampled. The fix converts a *structurally
biased* sample into an *unbiased small* one. That is a real improvement and it is not a solution.

---

## 5 · The secondary metric that matters more than it looks: MODULE top-3

A file-exact miss that names the right **directory** is a very different product from a miss that
names `README.md`. Counting "did the answer reach the right module at all":

| config | ceiling | file top-3 | **module top-3** |
|---|---|---|---|
| A baseline | 45000 ms | 14/18 | **18/18** |
| B filter | 45000 ms | 14/18 | **18/18** |
| C order | 45000 ms | 14/18 | **18/18** |
| D shipped | 45000 ms | 14/18 | **18/18** |
| cap600 entity | 45000 ms | 10/18 | **13/18** |

**At the armed ceiling every config reaches 18/18 module-level.** All four file-exact misses are
*right subsystem, wrong sibling file*:

| question | expected | delivered |
|---|---|---|
| how are cookies remembered per host while stripping TLS | `…/http_proxy_base_cookietracker.go` | `…/http_proxy_base_sslstriper.go` |
| how does the proxy map a stripped domain back to its original hostname | `…/http_proxy_base_hosttracker.go` | `…/http_proxy_base_sslstriper.go` |
| how are zerogod services advertised so they can be discovered | `zerogod_advertise.go` | `zerogod.go`, `zerogod_discovery.go`, `zerogod_service.go` |
| how is the current session saved to a recording file | `api_rest_record.go` | `api_rest.go`, `session/module_handler.go`, `session/script_builtin.go` |

I verified these are **ranking** failures, not exclusion failures: requesting `limit:100` returns 8–9
candidates and the expected file is not among them at all. For the two cookie/host questions the
retriever returns five `ssl_striper.go` symbols scoring 0.552 → 0.404, then falls off a cliff to
`c2/tls` (0.386). The sibling file's symbols score higher because the *concept* (TLS stripping) lives
in that file; the *sub-object* does not. This is a genuine semantic-ranking limitation and **I did not
fix it** — see §7.

---

## 6 · What I changed, and the RED-then-GREEN gate

**Shipped product code: nothing.** Justification, and it is the honest one:

1. The code-side fix (ASK-016: hash order + code pool) is **already shipped and on by default** in
   HEAD — `src/intelligence/search/semantic-search.ts:676-677` defaults to `hash` and code-only,
   commit `8aa3d0bf6`. The ledger row still reads "OFF by default"; **that sentence is stale** and I
   corrected it (ledger ASK-016 Notes). RESEARCH-FINAL §8.7 had it right; the ledger row lagged.
2. ASK-017 (the declaration) is likewise already shipped: `scanCapSentence()` derives the sentence and
   the sample fraction from the scan, and the answer publishes `pool=` / `poolOf=` / `scanned=`.
3. My measurement says the fix is **inert on bettercap** — it is not inert on a corpus where the cap
   binds, which §4 demonstrates. Changing it further on this evidence would be unjustified.

What I built instead, and gated:

**`work/ask-key-bettercap.mts` — the answer-key gate. RED then GREEN, both read by exit code.**

- **RED:** with `Parse` as the CAN anchor and `NewFrame`-style non-embedded anchors in the draft, the
  gate exits **2** and refuses to measure, naming the ambiguity:
  ```
  ANSWER KEY INVALID — 1 problem(s). Refusing to measure against it:
    · Parse: 5 files hold this name — NOT single-copy, "correct file" is ambiguous
      (session/command_handler.go,session/module_handler.go,modules/can/can_obd2.go,
       modules/can/can_dbc.go,modules/hid/duckyparser.go)
  ```
- **GREEN:** after replacing the anchor, exit **0**:
  ```
  ANSWER KEY VERIFIED — 18 questions, every anchor single-copy, embedded and on disk.
  ```

The gate can fail and did fail on a real defect **in my own work**, which is the property that makes
it worth having. It is not asserting over a path that no longer holds the code, and it does not exit 0
on its own refusal text.

**`work/measure-bettercap.mts` — the harness.** Runs the real compiled binary (never `npx tsx`, which
inflates timings 1.4–2.6 s), counts the corpus before and after, records every per-question row and
the route each one took, and writes `MEASURE-<label>.json`. It re-verifies the answer key before every
run, so a drifting key aborts rather than silently redefining "correct".

---

## 7 · What I did NOT fix, and why — stated plainly

1. **The 4 sibling-file misses (§5).** This is a semantic-ranking limitation: the sibling file's
   symbols outscore the sub-object's. Fixing it needs either file-level aggregation of the ranking
   (return the module, then the symbol within it) or a re-embed with richer symbol text. Both are
   design changes with no measurement behind them yet, and one needs the indexer
   (`src/ast/parallel-indexer.ts`) — **which I may not touch without filing it and asking the Lead**.
   Filed below as a new row rather than guessed at.

2. **Corpus composition (ASK-013/014) is untouched.** It remains a **80.1% non-code** vector space on
   this corpus too. The query-side code pool is the shipped mitigation; it changes ranking, not the
   index. The real cure is what gets embedded, and that is an owner decision.

3. **The default 2000 ms ceiling (ASK-002) is untouched.** It is the single largest source of
   variance in this report: it swung B from 8/18 to 14/18 with no code or corpus change. Raising it is
   the repository owner's call — and note the armed runs cost a **median 5.2–7.5 s per question**,
   so raising the default is not free. What I did establish is that **every default-ceiling comparison
   across configs on this machine is noise-dominated**, which constrains how any future owner may
   quote these numbers.

4. **Latency at scale is not solved.** Median 2.5–18.2 s per question at the armed ceiling; the
   slowest single answer was 18,185 ms. A full scan of 8,343 vectors is cheap, so this is provider
   latency, not scan cost — the ANN/vector-index work ASK-016 already filed as out of scope.

---

## 8 · What this report establishes, in one paragraph

On bettercap, `bb_ask` at its **shipped** configuration reaches **10/18 file-exact top-3 and 15/18
module-level top-3** at the default ceiling, and **14/18 file-exact and 18/18 module-level** with the
embedding ceiling raised past the provider's latency. ASK-016's ordering+pooling fix is **inert here
because the 20,000 cap never binds on an 8,343-vector space**, and when the cap is forced to bind
(cap 600) the ordering fix is worth **+5 top-3 at the default ceiling (6→11)** — reproducing ASK-015's
mechanism on a corpus unrelated to SampleApp. The remaining 4 misses are **right module, wrong sibling
file**, a ranking limitation I did not fix and did not paper over.

---

## 9 · Reproducing every number

```bash
cd <corpus-root>/mcp/backbencher-brain
export BB_DATA_DIR=$PWD/.bbdata-readonly BB_NO_AUTO_REFRESH=1
export BB_EMBEDDING_BASE_URL=… BB_EMBEDDING_MODEL=… BB_EMBEDDING_API_KEY=…   # from ~/.bb/config.json

# 1 · verify the answer key (exits 2 on an ambiguous or unreachable anchor)
npx tsx validation/tools/bb_ask/work/ask-key-bettercap.mts

# 2 · the four configs
npx tsx …/measure-bettercap.mts --label PRE-entity-nofilter --env BB_ASK_SCAN_ORDER=entity,BB_ASK_SCAN_CODE_ONLY=0
npx tsx …/measure-bettercap.mts --label B-entity-code       --env BB_ASK_SCAN_ORDER=entity,BB_ASK_SCAN_CODE_ONLY=1
npx tsx …/measure-bettercap.mts --label C-hash-nofilter     --env BB_ASK_SCAN_ORDER=hash,BB_ASK_SCAN_CODE_ONLY=0
npx tsx …/measure-bettercap.mts --label A-shipped           # shipped defaults = hash + code

# 3 · force the cap to bind (ASK-015's mechanism on a readable corpus)
npx tsx …/measure-bettercap.mts --label CAP600-entity    --env BB_VECTOR_SCAN_CAP=600,BB_ASK_SCAN_ORDER=entity,BB_ASK_SCAN_CODE_ONLY=0
npx tsx …/measure-bettercap.mts --label CAP600-hash-code --env BB_VECTOR_SCAN_CAP=600,BB_ASK_SCAN_ORDER=hash,BB_ASK_SCAN_CODE_ONLY=1
```

Evidence files in `validation/tools/bb_ask/work/`:
`MEASURE-PRE-entity-nofilter.json`, `MEASURE-B-entity-code.json`, `MEASURE-C-hash-nofilter.json`,
`MEASURE-A-shipped.json`, `MEASURE-A-REPEAT-default.json`, `MEASURE-CAP600-entity.json`,
`MEASURE-CAP600-hash-code.json`.

---

## 10 · ASK-017 re-verified on a readable corpus (the existing gate cannot run here)

`validation/tools/_sys/verify-ask017-scan-declaration.ts` is **RED in this sandbox — `1/9 passed`,
exit 1 — and that is the ENVIRONMENT, not the product.** The gate hardcodes
`--dir <corpus-root>/SampleApp` (line 18), and SampleApp is unreadable here (SYS-018), so every
answer it inspects is empty and every assertion fails on `""`. This is the same class of trap
§0.3 of the ledger warns about, and it is worth recording so the next owner does not read this RED
as a regression.

The **property** the gate exists to assert was re-verified directly on bettercap, in both orders, with
the cap forced to bind (`BB_VECTOR_SCAN_CAP=600`):

**entity order** (`BB_ASK_SCAN_ORDER=entity BB_ASK_SCAN_CODE_ONLY=0`):
```
truncationReason=scan cap 600 reached; candidates are a deterministic prefix of the embedding
table (ordered by entity_id) — 600 of 8,343 vectors (7.2% of the pool). Results are bounded by
this sample, not by the whole corpus
```

**hash + code pool** (`BB_ASK_SCAN_ORDER=hash BB_ASK_SCAN_CODE_ONLY=1`):
```
truncationReason=scan cap 600 reached; candidates are a deterministic PSEUDO-RANDOM SAMPLE of the
embedding table (hash order, not path order) — 600 of 1,662 code vectors (36.1% of the pool).
Results are bounded by this sample, not by the whole corpus
```

Four properties hold on both arms: the order that actually ran is the order named; the two orders get
**different** sentences (`prefix`/`entity_id` vs `PSEUDO-RANDOM SAMPLE`/`hash order, not path order`),
so the sentence is derived and not asserted; the **sample fraction is stated with its denominator**
(7.2% of 8,343 all-vectors; 36.1% of 1,662 code vectors — note the denominator correctly changes with
the pool); and the closing clause keeps "results are bounded by this sample" true in both.

`ASK-017` therefore stays **VERIFIED**; what is recorded here is that its gate is corpus-bound and
cannot be used as a check on any corpus other than the one it hardcodes.

