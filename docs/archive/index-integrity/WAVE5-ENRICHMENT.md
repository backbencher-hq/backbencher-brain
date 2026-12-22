# WAVE-5 — Relationship enrichment & relationship semantics

Measured against `backbencher-brain` at commit `731b84149`, project
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, 2026-12-04. Read-only hunt.

Every number below came from one immutable snapshot taken in a single streaming pass
(`/tmp/en_rows2.jsonl`, **526,705 rows**, sha256 prefix `37b8043849578a9c`), and every
script was run **twice** with byte-identical output (`diff -q` → no output). The DB was
never copied and never written:
`sqlite3.connect('file:…/brain.db?mode=ro', uri=True)` + `PRAGMA query_only=ON`.

Caveat stated up front: the live store was under the lead's concurrent reindex during
this lane. An earlier snapshot of mine (`/tmp/en_rows.jsonl`, 536,088 rows) was taken
before the store moved; **all numbers below are from the later 526,705-row snapshot**, and
the earlier one is only quoted where the difference is the point. The two behavioural
defects are additionally proven on **purpose-built fixtures** with a throwaway
`BB_DATA_DIR` under `/tmp`, removed after each run.

Files read: `src/brain/brain-relationship-enrichment.ts` (all 1,475 lines),
`src/lsp/enrichment.ts` (the real reader), `src/brain/semantic/embedding-spaces.ts`
(the caller named in the brief), and the enrichment call sites in
`src/ast/parallel-indexer.ts`.

---

## Manuscript

| id | defect | evidence | status | request |
|---|---|---|---|---|
| EN-T1 | **`inferredAt` is stamped with the PASS clock, not the declared INPUT clock. `computed.inputVersions.stamp` is always `undefined`, so `?? now` fires on every row — the field the module advertises as the provenance that makes a stale value detectable records when the pass ran, not when its inputs moved.** `stamp` IS computed at `:672` and IS handed to `ComputedEnrichment` at `:729` — but as a **top-level** field. `inputVersions` (`:666-668`) is a separate map holding only `layer`, `criticality`, `frequency`. `mergeMetadata` persists the map at `:545` and then derives the timestamp at `:553` from `computed.inputVersions.stamp`, a key that map provably never receives. `tsc` is silent because `inputVersions` is typed `Record<string, string \| number>` (`:446`) — an index signature makes `.stamp` a legal `string \| number \| undefined`, so the `?? now` fallback type-checks while being the only branch ever taken. **This is F1's own defect, still standing**: F1 verified the *re-run frequency* (9 distinct stamps) and never checked which clock the stamp names. | **Snapshot (526,705 rows):** `inputVersions` carrying a `stamp` key = **0 of 526,705**. Distinct `inferredAt` = **20**, top1 = 515,473 = **97.87%**. **Counterfactual on the same snapshot:** if the stamp were the declared input clock, **298 of 526,689** measurable rows (0.057%) would read STALE by `enrichmentIsStale`; 526,391 fresh; 16 carry no input version. Rows where `inferredAt >` the source symbol's own `time_updated` = **526,705 of 526,705 (100%)** — the stamp is always newer than every input it claims to describe. **Controlled fixture `/tmp/enproof4/iv.mts` + `/tmp/enproof5/iv2.mts`** (one `calls` edge, one source, one target, throwaway DB): pass 1 → `inferredAt=1796367122203`, `inputVersions.layer="src:1000,tgt:1000"`. **Control:** move the target's `layer` `core→db` → `enriched=1 unchanged=0`, `context` correctly moves `ui→core` → `ui→db`. **The defect:** move **only** the target's `time_updated` to `9999999999999` (a genuine input-clock move; every derived VALUE unchanged) → **`enriched=0 unchanged=1`** and the stored `inputVersions.layer` still reads `src:1000,tgt:1000` — it names the PRE-move input. So the pass re-runs correctly on a value change; it is specifically the *version* that never tracks. **Decided by:** `src/brain/brain-relationship-enrichment.ts:553` (read), `:545` (map written), `:666-668` (map built), `:672` (stamp computed), `:446` (type with index signature), `:449` (stamp declared). | **REAL** | RQ-EN-1. One term at `:553`: `meta.inferredAt = computed.stamp ?? now`. Then `inputVersions` becomes the provenance map its comment claims. Requires a full re-stamp (`bb index --post`) because every stored `inferredAt` today names the wrong clock — the 20 stamps must be recomputed, not patched in place. |
| EN-T2 | **`inferPattern` never reads `target_external`, so unresolved `calls` edges whose stored target NAME carries a segment the matcher's own vocabulary declares are left `pattern: null`. The projection at `:836` selects `target_external` explicitly — the comment at `:832-835` says it was ADDED for exactly this reason — and the value is then discarded: the call site at `:674-681` passes `target_name: row.target_name \|\| ""` for every row, and `inferPattern`'s parameter type at `:1093-1100` has no `target_external` field, so there is no path by which the projected name can reach the matcher.** | **Snapshot:** unresolved `calls` = **227,958**; of those, `target_external` segment-bearing = **2,869**; already carrying a pattern = **161**; **MISSED = 2,708**. Re-deriving through the real precedence with `target_external` coalesced in: **+2,670 rows gain a pattern** (factory_consumer 1,352 · observer 1,293 · callback 21 · delegate 3 · event_handler 1) → **2,280 → 4,950 (0.43% → 0.94%)**. The commit `cae9ea653` claims the coalesce lifts the population to **5,048** (measured on the then-larger store); the 2-row gap is store drift, and the mechanism reproduces. The 161 rows that DO carry a pattern on an unresolved target are those whose **SOURCE** name matched — which is why the gap is invisible unless the split is by which arm fired. Verbatim samples: `…:src/bus.ts:publishSafe:6:emit:calls:7` (`emit`) → `null`; `…:compilerNames:18:createSourceFile:calls:21` (`create`) → `null`; `…:waitForExit:…:on:calls` (`on`) → `null`. **Decided by:** call site `:674-681`, signature `:1093-1100`, projection `:832-836`. | **REAL** | RQ-EN-2. One line at `:678`: `target_name: (row.target_name \|\| row.target_external \|\| "")`. Projection, vocabulary and the null-means-unmeasured contract are all already right — only the wiring is missing. |
| EN-T3 | **`role` is a function of `relationship_type` alone and is asserted on edges whose target does not resolve — 99.42% of those rows carry a `context` column one column over saying the target is an unresolved external name.** `inferRole` (`:1307-1334`) branches on `relationship_type` (plus `target_type` for `instantiates`) and never consults `target_resolved_id` — unlike `inferContext` (`:1237-1255`), which does. So the same row states both `role: "consumer"` and `context: "…of an unresolved external name…"`. The role is not a fabricated measurement — it is a *type-level* claim ("a calls edge makes the source a consumer") stored as if it were *per-edge* provenance. | **Snapshot:** `role` populated = **371,067**; on edges whose `target_symbol_id` resolves to no symbol = **279,983 = 75.4%**. Of those, the row's **own** `context` column reads "unresolved" on **278,354 = 99.42%**. Composition: `calls`/consumer 227,780 · `uses`/consumer 32,433 · `references`/consumer 18,222 · `instantiates`/producer 1,228 · `calls`/decorator 178 · `imports`/consumer 91 · `extends`/inheritor 43 · `implements`/implementor 5 · `overrides`/inheritor 3. All values are inside the declared union (0 out-of-vocabulary), so nothing is fabricated. **Decided by:** `:1307-1334` (no `target_resolved_id` term) vs `:1237-1255` (has it). | **REAL** (semantics, not fabrication) | RQ-EN-3. State the contract explicitly and then apply it uniformly: either (a) `role` is type-level and the reader must label it as such, or (b) `role` is absent when the target does not resolve, matching the K4 law `frequency`/`criticality` already follow at `:644-656`. Option (b) is the one consistent with this file's own "unmeasured is absent" rule. |
| EN-T5 | **`UNCLASSIFIED_LAYER` and `LAYER_RANK` are declared constants with zero runtime readers, so the "unclassified" state the file documents is unreachable in both code and store.** `layerFlow` (`:599`) uses only `UNRESOLVED_TARGET` and folds an undetermined source layer into `core` via `\|\| "core"`. | **Whole-repo grep:** `UNCLASSIFIED_LAYER` = **1 hit** (its own definition, `:179`); `LAYER_RANK` = **1 hit** (its own definition, `:184`). Neither appears in any executor, reader, test or fixture. **Store corroboration (live read-only query, its own population, not the snapshot):** `brain_symbol.layer` = `core` 214,995 · `test` 760 · `db` 67 · `service` 27 · **`unclassified` 0** of 215,849 symbols; and on the snapshot the EDGE source layer (what `:599` actually reads) = `core` 525,534 · `test` 935 · `db` 149 · `service` 87 of 526,705 rows. The declared state is never written on either axis. **Decided by:** `:179`, `:184`, `:599`. | **REAL** (dead declaration) — low severity | RQ-EN-5. Either delete both (they are dead) or wire `UNCLASSIFIED_LAYER` into the fallback at `:599`, so an undetermined layer stops being asserted as `core` — the same K4 lie the header says it removed for `unresolved`. |
| EN-T4 | **The low `pattern` rate is a denominator/reporting defect, not an inference defect.** Every name arm in `inferPattern` is gated on `rt === "calls"`; the only other arms are structural (`implements`→adapter on `target_type`, `overrides`→override, `instantiates`→di_injection). `contains`/`references`/`uses`/`exports`/`imports`/`extends`/`decorates`/`mixes_in`/`renders` have no arm, so their pattern is `null` by construction. | **Snapshot, pattern rows per type:** `implements` **74/81 = 91.36%** · `overrides` **51/51 = 100.00%** · `calls` **2,155/263,889 = 0.82%** · every other type **0** — `contains` 0/155,478 · `references` 0/55,679 · `uses` 0/48,727 · `instantiates` 0/2,466 · `exports` 0/144 · `imports` 0/91 · `extends` 0/83 · `decorates` 0/9 · `mixes_in` 0/5 · `renders` 0/2. The three near-100% types are exactly the three that fire on relationship type rather than a name. | **MEASURED-SOUND as an inference defect** — no pattern is claimed where none was earned. | RQ-EN-4. Report the rate against its **eligible** denominator (`calls` + `implements` + `overrides`), and declare the other types as "no pattern vocabulary" rather than 0%. |
| EN-T6 | **No fabricated patterns.** Every name-based pattern row's deciding segment appears on a stored endpoint name. Recorded so the fix budget does not go here. | Name-based pattern rows (structural arms excluded) = **2,155**; deciding segment absent from both endpoint names = **0**. The **74** structural `implements`→adapter rows are correctly decided by `target_type ∈ {interface,trait,protocol}` (**74 of 74** match). `context` prefixed with `${source}→${target}` = **0 rows**, so the "restated name" trap stayed closed. | MEASURED-SOUND | — |
| EN-T7 | **`src/brain/semantic/embedding-spaces.ts` reads no enrichment at all**, contrary to this lane's brief. It is a pure embedding-space selector over `brain_semantic_embedding` counts and imports nothing from the enrichment module. | Whole file read (241 lines) + `grep -n "enrich\|pattern\|role\|criticality\|layerFlow\|metadata"` = **0 hits**. The real enrichment reader is `src/lsp/enrichment.ts` (`parseEnrichment` / `describeEnrichment`), which is where EN-T1 and EN-T3 become visible to a caller. | MEASURED-SOUND (the named caller does not read enrichment) | — |
| EN-T8 | **The T1 follow-up skip-guard fix holds in both directions.** A row whose metadata is unchanged but whose `context` COLUMN is NULL is re-enriched; a second pass over a fully-correct graph writes nothing. | Controlled fixture `/tmp/enproof2/skip.mts`: (a) enrich one `calls` edge → `context` written; (b) force `context = NULL`, metadata byte-identical, re-run → **`enriched=1 unchanged=0`**, context repopulated; (c) run again unchanged → **`enriched=0 unchanged=1`**. Both properties hold simultaneously. | MEASURED-SOUND | — |
| EN-T9 | **The pattern vocabulary is complete and `di_injection`'s absence is a declared structural zero.** All 8 declared values are representable; 7 are observed and `di_injection` is 0 for the documented reason (it needs a target `symbol_type` of interface/trait/abstract/protocol, which the indexer's vocabulary does not produce). | `callback` 1,036 · `factory_consumer` 652 · `adapter` 261 · `observer` 160 · `event_handler` 76 · `override` 51 · `delegate` 44 · `di_injection` **0**. Not fabricated from a name, and not a silent gap. | MEASURED-SOUND | — |
| EN-T10 | **Cross-checked and NOT a new defect: 2,827 rows carry `criticality`/`frequency` while `target_symbol_id IS NULL` — the K4 law's exact shape — but this is the K11 delete-orphan class, already in the ledger.** Proven to be repairable by a full pass and *not* by the bounded one, which is K11's stated mechanism. | Fixture `/tmp/enproof6/del.mts`: enrich → `crit=low, freq=one_of_1`. `DELETE` the target (FK `ON DELETE SET NULL` detaches `target_symbol_id`) → derived value **survives** (`crit=low`). **Full** `enrichRelationships` → **cleared** (`undefined`), `context` rewrites to "…whose target is not in the index". Fixture `/tmp/enproof7/scope.mts`: same setup, **bounded** pass over a `sourceSymbolIds` scope → the violation survives untouched. Snapshot: **2,827** rows. Their `inputVersions` still names the pre-delete in-degree (e.g. `calls:187:decl`) and their `inferredAt` reads **fresh** on 2,827 of 2,827. | **NOT NEW — same class as ledger K11** (delete leaves derived data behind; bounded path does not recompute). Reported as a cross-check, not a claim. | — |

---

## The two defects that matter

**EN-T1 is the important one.** This is the third member of the "column populated but
carrying the wrong fact" family the ledger already tracks, and it survived F1 because F1
measured *how often* the pass re-ran and never checked *which clock* the stamp names.
`computed.inputVersions.stamp` reads a key the pass never puts in that map, so `?? now`
fires on every row. The proof is not that the distribution looks odd — it is that the
stored map has **0** `stamp` keys across 526,705 rows, that `inferredAt` is newer than
every source symbol's own `time_updated` on 100% of rows, and that a fixture moving a
target's `time_updated` by four orders of magnitude leaves the stored provenance naming
the old value while reporting `enriched=0 unchanged=1`. The contrast is what makes it
decisive: moving the target's `layer` instead *does* re-enrich and *does* rewrite the
context, so the pass is healthy — the provenance is not.

**EN-T2 is the wiring T1's commit says it landed.** Its message states the projection
omitted `target_external` so the name arms ran on a NULL `target_name`, and that selecting
it "lifts the population to 5,048". The projection *was* added at `:836` — and the value
is then dropped, because the call site passes `target_name` and the parameter type has no
field for `target_external`. Measured today: **2,708** segment-bearing unresolved `calls`
edges keep `pattern: null`, and the ceiling re-derives to **4,950** on this store. One line
of plumbing, not an algorithm.

---

## Measurement errors of my own (recorded)

The ledger has published three wrong numbers from this same confusion, and I hit it twice
before the numbers above were final. Neither survives into the table; both are stated
because a re-derivation that silently repairs itself is the same "instrument that cannot
fail" problem as the defects.

1. **Fabrication false positive.** My first check read the deciding name off the *unresolved
   target text* for all arms and reported "74 of 2,262 fabricated". The 74 are the
   `implements`→adapter arm, which decides on `target_type`, not on a name — correct by
   design. Fixed by excluding structural arms → **0**.
2. **Counterfactual that did not run.** My first stamp counterfactual read a column (`rtu`)
   the dump did not carry, so the script threw instead of answering; a second cut printed
   `0/526,705` for the wrong reason. The quoted **298 of 526,689** is from the corrected
   pass. The earlier figures are withdrawn.

A third correction: I initially stated `dist/` was stale against `src/`. It is **not** —
see the build note below.

---

## Build note

`src` fixes are invisible to `bin/bb` until `npx tsup` rebuilds `dist/` (the lead owns that
run). On this checkout `dist/` is **current**: `dist/brain-relationship-enrichment-4FZ3SPXO.js`
is dated 2026-12-04 01:16, newer than the `src/` file's 2026-12-03 22:39, and it carries
both the `storedContext` skip term (**2** hits) and the `inputVersions.stamp` misreference
(**1** hit) — i.e. built from exactly the source measured here. The consequence is for the
fix, not the hunt: **EN-T1 is live in the shipped artifact**, so a `src/` fix stays
invisible to `bin/bb` until the next rebuild, and the rebuild must happen before the
0 → N re-stamp can be re-measured through the CLI.

---

## What was measured and is NOT a defect

- **No pattern fabrication** (EN-T6): 2,155 name-based rows, 0 with the deciding segment
  absent from a stored endpoint name; 0 prefixed-context rows.
- **`criticality`/`frequency` absent for unresolved targets in the steady state** — the
  only 2,827 exceptions are K11 delete-orphans (EN-T10), repairable by a full pass.
- **The skip guard is correct in both directions** (EN-T8).
- **The pattern vocabulary is complete** (EN-T9); the low observed rate is its eligible
  denominator (EN-T4).
- **`embedding-spaces.ts` is not an enrichment reader** (EN-T7).

---

## Status summary

| status | count | ids |
|---|---|---|
| REAL | 4 | EN-T1, EN-T2, EN-T3, EN-T5 |
| MEASURED-SOUND | 5 | EN-T4, EN-T6, EN-T7, EN-T8, EN-T9 |
| NOT NEW (cross-checked, ledger K11) | 1 | EN-T10 |
| REFUTED | 0 | — |

**No `src/` file was modified by this lane.** Write scope was this document only, the DB
was opened read-only throughout, and a re-stamp fix (EN-T1) is unmeasurable from a
read-only handle anyway — it needs a write pass over the whole table. Both fixes are
one-liners whose before/after is stated above, so the owning work can land them with its
own numbers and its own `npx tsup`.

## Commands (re-runnable)

```bash
# immutable snapshot, one streaming pass, READ-ONLY DB
python3 /tmp/en_snap2.py                     # 526,705 rows -> /tmp/en_rows2.jsonl

# census (run twice, diffed -> identical)
python3 /tmp/en_all.py > /tmp/a1.txt 2>&1
python3 /tmp/en_all.py > /tmp/a2.txt 2>&1
diff -q /tmp/a1.txt /tmp/a2.txt

# EN-T1 counterfactual (298 / 526,689 would read STALE)
python3 /tmp/en_link.py > /tmp/g1.txt 2>&1
python3 /tmp/en_link.py > /tmp/g2.txt 2>&1

# EN-T10 delete-orphan proof: full pass clears, bounded pass does not
cd /tmp/enproof6 && npx tsx del.mts
cd /tmp/enproof7 && npx tsx scope.mts

# EN-T8 skip guard, both directions
cd /tmp/enproof2 && npx tsx skip.mts

# EN-T1 controlled proof (control: layer move; defect: time_updated move)
cd /tmp/enproof4 && npx tsx iv.mts
cd /tmp/enproof5 && npx tsx iv2.mts
```
