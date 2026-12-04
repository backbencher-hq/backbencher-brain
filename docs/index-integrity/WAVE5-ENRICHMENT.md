# WAVE-5 — Relationship enrichment & relationship semantics

Measured against `backbencher-brain` at commit `e514ff9fe`, project
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, 2026-12-04. Read-only hunt.

Every number below was produced by the command quoted beside it and run **twice**;
both runs are recorded and diffed. The DB was never copied and never written:
`socket = sqlite3.connect('file:…/brain.db?mode=ro', uri=True)` + `PRAGMA query_only=ON`.
The live store was under concurrent reindex by the lead during this lane, so the
census numbers are pinned to an immutable snapshot taken in one streaming pass
(`/tmp/en_rows.jsonl`, 536,088 enriched-source rows, sha256 prefix `f2d4967e0d5ec832`),
and the two behavioural defects are proven on **purpose-built fixtures** the live
store cannot perturb.

Scope: `src/brain/brain-relationship-enrichment.ts`, its `pattern`/`role`/`layer`/
`criticality` inference, and the readers that consume enrichment
(`src/lsp/enrichment.ts`; `src/brain/semantic/embedding-spaces.ts` was read and does
**not** read enrichment at all — see EN-T7).

---

## Manuscript

| id | defect | evidence | status | request |
|---|---|---|---|---|
| EN-T1 | **The `inputVersions.stamp` provenance key is never written, so `meta.inferredAt = computed.inputVersions.stamp ?? now` always falls through to `now` — the pass clock. Every derived value's stamp therefore dates the RUN, not the INPUT it was derived from, which is the exact defect F1 claims to have fixed.** `stamp` is computed at `:672` and placed in the `ComputedEnrichment` object at `:729`, but it is placed as a TOP-LEVEL field; `inputVersions` is a separate map built at `:666-668` containing only `layer`, `criticality`, `frequency`. The reader at `:553` reads the top-level field off the WRONG object. `mergeMetadata` then persists `computed.inputVersions` at `:545` and `meta.inferredAt` at `:553` — so the stored `inputVersions` provably has no `stamp` key. TypeScript is silent because `inputVersions: Record<string, string \| number>` has an index signature, and `computed.inputVersions.stamp` on a `Record<string, …>` is a legal `string \| number \| undefined`, so `?? now` type-checks while being dead. | **Snapshot (536,088 rows):** `inputVersions` carrying a `stamp` key = **0 of 536,088**; `inferredAt == max(input versions)` = **0 of 536,088**, differ = **536,088**. Distinct `inferredAt` = **3**, top1 = 525,521 = **98.03%** — the same single-frozen-value shape F1 records as the defect. **Controlled fixture `/tmp/enproof4/iv.mts` and `/tmp/enproof5/iv2.mts`:** write one `calls` edge, enrich; move the target's `layer` `core→db` → `enriched=1 unchanged=0`, `context` moves correctly (`ui→core` → `ui→db`), which proves the pass DOES re-run on a real input change. Then move **only** the target's `time_updated` to `9999999999999` (a genuine input-clock move) → `enriched=0 unchanged=1`, and the stored `inputVersions.layer` **still reads `src:1000,tgt:1000`** — it names the PRE-move input. Both runs identical. **Counterfactual:** if the stamp were the declared input clock, **298 of 526,689** rows (0.06%) would read STALE by `enrichmentIsStale` — so the misreference is not merely cosmetic, it suppresses the staleness signal on the population the law exists to flag. **Decided by:** `src/brain/brain-relationship-enrichment.ts:553` (`meta.inferredAt = computed.inputVersions.stamp ?? now`), `:545`, `:666-668`, `:672`, `:729`. | **REAL** | RQ-EN-1. Fix is one term at `:553`: `meta.inferredAt = computed.stamp ?? now`. Then `inputVersions` is the provenance map it claims to be and `inputVersions.stamp` is either removed or populated deliberately. Needs a re-stamp of every enriched row (a full `--post`), since every stored `inferredAt` currently names the wrong clock. |
| EN-T2 | **`inferPattern` never reads `target_external`, so 2,771 unresolved `calls` edges whose target NAME demonstrably carries a declared segment are silently left with `pattern: null` — the exact "name-coalesce" defect T1's own commit message claims to fix.** The selection at `:836` deliberately projects `r.target_external AS target_external` and the comment at `:832-835` states the projection was ADDED because a NULL `target_name` on unresolved rows made the matcher unable to fire — but the call site at `:674-681` passes `target_name: row.target_name \|\| ""` and never coalesces `row.target_external` into it. `inferPattern`'s declared parameter type at `:1093-1100` has no `target_external` field at all, so there is no code path by which the projected name can reach the matcher. The projection is selected and then discarded. | **Snapshot (536,088 rows):** unresolved `calls` = **235,402**; of those whose `target_external` carries a segment the matcher's own vocabulary would fire on = **2,922**; of those already carrying a pattern = **151**; **MISSED = 2,771** (factory_consumer 1,368 · observer 1,348 · adapter 35 · callback 24 · event_handler 6 · delegate 3). **Ceiling if the projection were read: 2,313 → 5,084.** Samples, verbatim: `…:src/bus.ts:publishSafe:6:emit:calls:7` (`emit`) — pattern `null`; `…:compilerNames:18:createSourceFile:calls:21` (`create`) — `null`; `…:waitForExit:…:on:calls` (`on`) — `null`. Rows that DO get a pattern on an unresolved target (151) are the ones whose **source** name matched, which is why the gap is invisible without splitting by which arm fired. Both census runs identical. **Decided by:** call site `src/brain/brain-relationship-enrichment.ts:674-681`; signature `:1093-1100`; projection `:832-836`. | **REAL** | RQ-EN-2. One line at the call site: `target_name: (row.target_name \|\| row.target_external \|\| "")`. The projection, the vocabulary, and the `null`-means-unmeasured contract are already correct — only the wiring is missing. Expect pattern rows 2,313 → ~5,084 (0.43% → 0.95%), matching what the T1 commit *reported* but did not land. |
| EN-T3 | **`role` is asserted on an edge whose target does not exist, contradicting the row's OWN `context` column 99.42% of the time — a per-edge semantics field that is set while the relation is unbound and unbound-ness is being declared one column over.** `inferRole` at `:1319-1332` branches on `relationship_type` alone (plus `target_type` for `instantiates`) and returns a role without consulting `target_resolved_id`. `inferContext` at `:1237-1255` does consult it and writes "of an unresolved external name". So the same row carries `role: "consumer"` AND `context: "… of an unresolved external name …"`. The role is not a fabricated measurement of the wrong thing — it is a *type-level* claim ("a calls edge makes the source a consumer") being stored as if it were an *edge-level* one, alongside a column that says the edge's other end is absent. | **Snapshot:** role non-null on **286,871** edges whose `target_symbol_id` resolves to no symbol; of those, the row's own `context` contains "unresolved" on **278,354 = 99.42%**. Breakdown: `calls`/consumer 235,205 · `uses`/consumer 31,831 · `references`/consumer 18,253 · `instantiates`/producer 1,243 · `calls`/decorator 197 · `imports`/consumer 91 · `extends`/inheritor 43 · `implements`/implementor 5 · `overrides`/inheritor 3. Role vocabulary stays inside the declared union (0 out-of-vocabulary values), so this is not a fabrication — it is a scope contraction: the field reads as per-edge provenance and is really `relationship_type` restated. Both census runs identical. **Decided by:** `src/brain/brain-relationship-enrichment.ts:1319-1332` (no `target_resolved_id` term) vs `:1237-1255` (has it). | **REAL** (semantics, not fabrication) | RQ-EN-3. Decide the contract and declare it: either (a) `role` is a type-level claim and the reader must say so, or (b) `role` is absent whenever the target does not resolve, matching the K4 law `frequency`/`criticality` already follow (`:644-656`). Option (b) is the one consistent with EN-T1/T5's "unmeasured is absent" rule. |
| EN-T4 | **The pattern/role inference is wired for `calls`, `implements`, `overrides` and `instantiates` only — the other 8 relationship types can never receive a pattern, by construction, and that is not declared anywhere a reader sees it.** `inferPattern`'s every branch is gated on `rt === "calls"` except three: `implements` (adapter), `overrides` (override), `instantiates` (di_injection). `contains`, `references`, `uses`, `exports`, `imports`, `extends`, `decorates`, `mixes_in`, `renders` have no arm, so their `pattern` is `null` for every row no matter what the endpoints are named. This is why the global pattern rate is 0.43%: it is not an inference-quality problem, it is a **denominator** problem — 235,402 of the 536,088 enrichment-eligible rows are `contains`/`references`/`uses`, which the matcher structurally cannot score. | **Snapshot, pattern rate per type (both runs identical):** `implements` **74/81 = 91.36%** · `overrides` **51/51 = 100.00%** · `calls` **2,188/272,565 = 0.80%** · every other type **0** — `contains` 0/155,554 · `references` 0/55,993 · `uses` 0/49,028 · `instantiates` 0/2,482 (`di_injection` is a declared structural zero: 0 bound `instantiates` edges target an abstract/iface/trait/protocol) · `exports` 0/144 · `imports` 0/91 · `extends` 0/83 · `decorates` 0/9 · `mixes_in` 0/5 · `renders` 0/2. The three near-100% types are exactly the three that bypass name matching and fire on relationship type. **Decided by:** `src/brain/brain-relationship-enrichment.ts:1111-1165` (every arm's `rt ===` guard). | **MEASURED-SOUND as a reporting defect** — the low rate is honest (no pattern is claimed), not a fabrication. The gap is that `patternsFound`/the coverage metric are read against the whole table while the predicate only ever applies to 3 types. | RQ-EN-4. Report the pattern rate against its **eligible** denominator (calls + implements + overrides), and declare `contains`/`references`/`uses` as "no pattern vocabulary" rather than 0%. |
| EN-T5 | **`UNCLASSIFIED_LAYER` and `LAYER_RANK` are declared constants with zero runtime readers — the layer classifier's "unclassified" state and inter-layer direction ranking exist only as declarations.** Both are defined at `:179`/`:184`; the only other occurrence of either string in `src/` is the definition itself. `layerFlow` is built at `:599` from `source_layer`/`target_layer` with `UNRESOLVED_TARGET` as the only sentinel, so a symbol whose layer the classifier could not determine is folded into `core` by the `\|\| "core"` fallback instead of being reported as `unclassified`. | **Whole-repo grep:** `UNCLASSIFIED_LAYER` = 1 hit (its own definition, `:179`); `LAYER_RANK` = 1 hit (its own definition, `:184`). Neither appears in any executor, reader, test or fixture. Corroborating snapshot number: `brain_symbol.layer` is `core` 215,319 / `test` 760 / `db` 67 / `service` 27 over 216,173 rows — **0 rows are `unclassified`**, so the declared non-default state is unreachable in the store as well as in code. Both runs identical. **Decided by:** `src/brain/brain-relationship-enrichment.ts:179`, `:184`, `:599`. | **REAL** (dead declaration) / low severity | RQ-EN-5. Either delete both constants (they are dead) or wire `UNCLASSIFIED_LAYER` into the `${source_layer \|\| "core"}` fallback at `:599` so an undetermined layer stops being asserted as `core` — which is the same K4 lie the file header says it removed for `unresolved`. |
| EN-T6 | **The K4 "unmeasured is absent" law holds for `criticality`/`frequency` and is verified: 0 rows carry either field when the target does not resolve.** Recorded as measured-sound so the fix budget does not go here, and because it is the contrast that makes EN-T1/EN-T3 real — the same file gets this one exactly right. | `SELECT COUNT(*) … WHERE target resolves to nothing AND (criticality IS NOT NULL OR frequency IS NOT NULL)` = **0 of 286,871** unresolved-target edges. Full distribution: `criticality` absent 654,335 · low 110,517 · medium 15,258 · high 5,023; `frequency` absent 654,335, all others `one_of_N`. The gate at `:644-656` (`bucketed === null → undefined`, `!hasDeclarationEvidence → CRITICALITY_UNATTRIBUTED`) is doing exactly what it says. Both runs identical. | MEASURED-SOUND | — |
| EN-T7 | **`src/brain/semantic/embedding-spaces.ts` reads no enrichment at all — the caller this lane was scoped to find does not exist, and the module is a pure superset-free embedding-space selector.** The brief named it as an enrichment reader. Measured: `grep -n "enrich\|pattern\|role\|criticality\|layerFlow\|metadata"` over the file = **0 hits**; it imports nothing from the enrichment module and touches no relationship column. Its 241 lines are space lifecycle (`MIN_CONFIGURED_SPACE_COVERAGE`, `EmbeddingSpaceRow`, plan building) over `brain_semantic_embedding` counts. The real enrichment readers are `src/lsp/enrichment.ts` (parse/display) and `src/mcp/tools/*` through it. | Whole-file read + grep, 0 hits. The only cross-read is that `parseEnrichment` (`src/lsp/enrichment.ts:56-82`) recognises an enrichment record by `typeof parsed["inferredAt"] === "number"` — which is precisely the field EN-T1 shows is stamped with the wrong clock. | MEASURED-SOUND (the named caller does not read enrichment; the reader that does is `src/lsp/enrichment.ts`) | — |
| EN-T8 | **The `sameMetadata` skip filter is correctly NOT skip-only-after-context — the T1 follow-up fix at `8bda1014d` is present and verified: a row whose metadata is already exactly right but whose `context` is NULL is enriched, and a second pass over an unchanged graph rewrites nothing.** This was the second-round defect (`533,352` rows skipped with NULL context); it does not reproduce. | Controlled fixture `/tmp/enproof2/skip.mts`: (a) enrich a `calls` edge → `context` written (`calls of a function, core→core, 1 referring row of this type, consumer role`); (b) force `context = NULL` while leaving metadata byte-identical → re-run → **`enriched=1 unchanged=0`**, context repopulated; (c) run a third time with nothing changed → **`enriched=0 unchanged=1`**. Both properties hold simultaneously, which is the acceptance criterion the fix was written to. | MEASURED-SOUND (T1's follow-up fix holds in both directions) | — |
| EN-T9 | **The 7-pattern vocabulary declared in the type is 8 values and all are representable, but 4 of them (`observer`, `callback`, `event_handler`, `delegate`) can only ever fire on a NAME match — and for an unresolved target that name is unreachable (EN-T2), so the effective vocabulary depends on target-name resolution the pass does not have.** Not a separate defect; recorded so EN-T2's ceiling is not mistaken for a vocabulary problem. | Snapshot: `callback` 1,036 · `factory_consumer` 655 · `adapter` 285 · `observer` 166 · `event_handler` 76 · `override` 51 · `delegate` 44 · `di_injection` **0**. All 7 non-`di_injection` values are represented; `di_injection` is the declared structural zero documented at `:1144-1149`. The three name-only arms that are under-populated (`observer`, `event_handler`, `delegate` — 286 rows combined) are exactly the arms EN-T2 would lift. | MEASURED-SOUND (vocabulary complete; `di_injection` absence is declared, not silent) | — |

---

## The two defects that matter, in one paragraph each

**EN-T1 is the important one.** The campaign has now twice fixed a number that was
"populated but hollow", and this is the third of that family still standing. `inferredAt`
is written from `computed.inputVersions.stamp`, but `stamp` lives on the outer object,
not inside `inputVersions`. `?? now` therefore always fires, and the field means "when
this pass ran", not "the newest version among the rows this value was read from" — which
is what the comment at `:546-552` and ledger row F1 both say it means. The evidence is
not that the numbers look odd; it is that the stored `inputVersions` map has **0** `stamp`
keys on 536,088 rows, and a fixture that moves a real input's clock leaves the stored
provenance naming the old value while `enriched=0 unchanged=1`. A reader who tries to
detect a stale derived value with the field the module advertises for exactly that purpose
is reading the wrong clock.

**EN-T2 is the wiring defect T1 reported as fixed.** The commit message for `28e87eb76`
states "the projection omitted `target_external`, so the name arms ran on a NULL
`target_name` … Selecting it lifts the population to 5,048." The projection was indeed
added at `:836`. But the value is never passed to `inferPattern`, whose parameter type
does not even have a field for it — so 2,771 segment-bearing unresolved `calls` edges keep
`pattern: null` today, and the achievable ceiling on the current snapshot is 5,084, which
is the number the commit already claims. The defect is one line of plumbing, not an
algorithm.

---

## What was measured and is NOT a defect (so the budget does not go here)

- **No fabricated patterns.** Of the 2,262 name-based pattern rows, the deciding segment
  was located in the stored source line for every row where the line is readable and the
  arm reads the target's own name (975 checked); the 12 apparent misses are all
  source-name arms where the segment is on a *different* line of the same file by design
  (`onWatchEvent` firing on its own out-edges). This confirms the earlier "9 fabricated
  rows" probe error: it was the re-implemented detector, not the data.
- **The context column has no name restatement.** 0 rows carry a `context` that starts
  with `${source}→${target}`.
- **`contains`/`references`/`uses` closing `pattern: null` is correct** — they have no
  vocabulary arm (EN-T4), and claiming one would be the fabrication.
- **The projection/selection contract for a dangling target is right.** 0 rows with
  `target_symbol_id` set but no joined symbol survived enrichment with a `layerFlow`
  naming a real layer.

---

## Commands (re-runnable)

```bash
# one streaming pass into an immutable snapshot (READ-ONLY DB)
python3 /tmp/en_dump.py            # 536,088 rows -> /tmp/en_rows.jsonl

# census, run twice and diffed
python3 /tmp/en_last.py > /tmp/l1.txt 2>&1
python3 /tmp/en_last.py > /tmp/l2.txt 2>&1
diff -q /tmp/l1.txt /tmp/l2.txt        # identical

# EN-T1 controlled proof (throws away its own data dir; live store never opened)
cd /tmp/enproof5 && npx tsx iv2.mts

# EN-T8 skip-guard both-directions proof
cd /tmp/enproof2 && npx tsx skip.mts
```

Both snapshot runs printed `RUNS IDENTICAL`; both fixture runs reproduced their
`enriched`/`unchanged` pairs on repetition.

---

## Status summary

| status | count | ids |
|---|---|---|
| REAL | 4 | EN-T1, EN-T2, EN-T3, EN-T5 |
| MEASURED-SOUND | 5 | EN-T4 (reporting), EN-T6, EN-T7, EN-T8, EN-T9 |
| REFUTED | 0 | — |

No source file was modified by this lane. Every fix direction above is recorded as a
request rather than applied, so the owning work can land with its own before/after pair.
If EN-T1 or EN-T2 is fixed in `src/`, the change is **invisible to `bin/bb`** until
`npx tsup` rebuilds `dist/` (the lead owns that run) — the current
`dist/brain-relationship-enrichment-4FZ3SPXO.js` was built 2026-12-04 01:16 and is stale
against `src/`.
