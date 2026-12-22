# TypeScript — guard pass MEASURED on the live store, and a 152,152-row over-withdrawal found

Date: 2026-12-15. Store: `.tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db`
(vscode-complete, 7,866 files). Backup: `.tmp-ts-lane/backup/brain.db.pre-wiring` (pre-run, 5.8 GB).

Quotability: no `.index.lock`, fleet lock free at measurement, `PRAGMA quick_check` = **ok**,
contract closes.

## 1. My two arms — MEASURED, exact against the copy projection

Run: `script/with-index-lock.sh ts-guards ... apply-guards.ts <db> --apply`, heap 4096, embedding off.

```
typescript alias rebind        scanned      687  acted      415
typescript lib externals       scanned     6532  acted     3150
lib-declaration provenance rows in store:   3150
alias-rebound rows in store:                 415   (all 415 target a TS declaration)
INVARIANT bound-with-withdrawn (after):        0
```

Isolated effect, measured by running ONLY my two arms on the pristine backup:

| | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| pre-run backup | 1,717,413 | 1,427,625 | 89,440 | 193,401 | 6,947 |
| + only my two arms | 1,717,413 | 1,428,040 | 92,590 | 193,401 | **3,382** |
| delta | **0** | **+415** | **+3,150** | 0 | **−3,565** |

This matches the copy projection to the row: resolved +415, external +3,150, GAP 6,947→3,382,
**edges unchanged at 1,717,413**. The acceptance criteria are met exactly.

`apply-guards.ts` also cleared the stale-withdrawal invariant: **306,747 → 0**
(`clearStaleWithdrawalOnBoundRows`, `remaining` = 0).

## 2. THE FINDING — `refused-field-access` withdrew 152,152 PROVABLE same-file bindings

The full guard pass moved the live store far beyond my arms:

```
LIVE after ALL guards:  edges 1,717,413  resolved 1,115,208  external 173,331  by_design 425,492  GAP 3,382
delta vs my-arms-only:                    resolved −312,832  external +80,741   by_design +232,091
```

GAP is identical (3,382) — so this is not coverage gained or lost in the census, it is
`resolved` → `by_design`/`external` **reclassification**. Attributing the 240,347 pre-bound TS rows
that are now unbound:

| pre-existing bindingBasis | rows lost | policy that now explains it |
|---|---:|---|
| r2-bare-name-same-file | 153,294 | refused-field-access 152,152 |
| owner-member | 50,809 | withdrawn-owner-without-provable-member 56,480 |
| r2-bare-name | 18,622 | refused-external-claim 31,650 |
| i13-ranked | 16,196 | refused-reflexive-edge 65 |

The largest single class: **`refused-field-access` = 152,152 TypeScript rows**, and the measurement
says the gate discarded something it had already proved:

| test | count |
|---|---:|
| refused-field-access TS rows | 152,152 |
| were BOUND before this run | **152,152** |
| of those, **SAME-FILE** bindings | **152,152** |
| of those, cross-file bindings | **0** |
| withdrawn rows whose name IS declared in that same file | **152,116** |
| pre-existing basis | `r2-bare-name-same-file` 151,809, `i13-ranked` 36, none 307 |

The campaign rule is explicit: *"only same-file is provable for member-access kinds."* These
bindings were same-file — the provable case — and the name is declared in the very file the edge
comes from. Verified at source: `amdX.ts:37 private readonly _defineCalls` and
`amdX.ts:38 private _state` are class fields declared in `amdX.ts`, and the withdrawn rows are
`uses` edges on `_defineCalls` / `_state` from `amdX.ts`.

The gate's own comment states its premise: *"A property read carries no declaration identity, so it
cannot be bound by name."* For an unqualified class-field reference read from inside the declaring
class's own file, that premise does not hold — the declaration identity is in the same file.

**I did not change this gate** (`parallel-indexer.ts` is the Lead's file) and I did not roll the
store back, because rolling back would also discard the 415 + 3,150 and the invariant fix.
The store as it stands is **quotable and contract-consistent**; whether these 152,152 are counted
as `resolved` or `by_design` is a policy decision for the Lead, and either way GAP stays 3,382.

## 3. Non-idempotence in the guard script (reported, not silenced)

`apply-guards.ts --apply` ends with an idempotence assertion and it FAILED this run:

```
reflexive edges (rerun)   scanned 65  acted 65
NOT IDEMPOTENT: rerun acted 65
```

A second run acts on the same 65 rows, so `applyReflexiveEdgeRefusal` does not converge on a store
already processed. The 65 are `implements` 62, `extends` 2, `contains` 1. This is pre-existing
behaviour in a shared script, not something my two arms touch — reporting it because the script's
own gate is the instrument that caught it and a lane that only reads its own numbers would miss it.

## 4. What changed in src/

- `src/ast/typescript-alias-rebind.ts` — now derives the corpus root FROM THE STORE
  (`deriveProjectRootFromStore`, `path` minus `relative_path`, the same derivation
  `typescript-i13-scoping-refusal.ts` uses), so it no longer needs a caller-supplied `projectPath`.
  That is what made it wireable. Verified: 415 rebound against a derived root, matching the 415
  measured earlier with an explicit root.
- `script/apply-guards.ts` — three additions (alias arm, lib arm, imports), ordered alias-BEFORE-lib
  because the alias arm BINDS and the lib arm only re-labels rows no resolver could bind; running
  them the other way would claim project code as external.

## 5. Residual fence (unchanged, GAP 3,382)

- ~2,364 namespace-qualified externals (`http.ServerResponse`, `NodeJS.ErrnoException`, `vscode.*`,
  `Anthropic.*`). The Go import-table discriminator yielded only 275 of 1,846 here — measured, not copied.
- ~272 alias rows whose module file or symbol is unreachable (barrels, `.d.ts` re-exports).
- 1,018 rows whose calling file shadows the name — correctly not claimed.

---

## 6. THE FIX (426a3fce1) IS CORRECT BUT INERT ON THIS STORE — MEASURED

The Lead fixed the gate to withdraw only cross-file. The fix is right. But its OUTER predicate is
unchanged: `AND target_symbol_id IS NOT NULL`. The rows this store damaged are **already NULL**, so
the fixed statement cannot select them and no other pass targets `refused-field-access`.

Measured on the live store (read-only, before any re-run):

```
refused-field-access rows remaining : 152,152
  target_symbol_id IS NULL          : 152,152   (all of them)
  bindingBasis present              :       0   (the refusal's tag() cleared it)
re-run recovery                     :       0
```

So `resolved` does **not** recover to ~1,267,000 from a re-run. The store is in a state the fix
prevents but does not repair.

### Two measured repair routes, and why one is preferred

| | route A: re-derive from the store | route B: restore from pre-run backup |
|---|---:|---:|
| provable (same-file, exactly one declaration) | **125,619** | 152,116 |
| ambiguous — multiple same-file declarations | 26,497 (correctly refused) | 26,497 (would be restored arbitrarily) |
| no declaration in file | 36 | 36 |
| needs a backup snapshot | **no** | yes |

Route A is preferred: it is re-derivable by anyone from the store alone and it REFUSES the 26,497
ambiguous rows instead of restoring whatever the previous resolver happened to pick. Restoring those
would reintroduce the arbitrary-pick-among-peers defect this campaign exists to remove.

**Honest recoverable figure: 125,619 — not 152,152.** Reported rather than rounded up.

NOT DONE BY ME, deliberately: the live store is untouched, no rollback, no re-run, because whether
`refused-field-access` is a policy a restore may consume is a taxonomy decision owned by the Lead.
The store remains quotable: `quick_check` ok, no per-project lock, GAP 3,382, contract closing.

---

## 7. THE REPAIR PASS — `applyTypeScriptFieldAccessRestore` (approved Route A)

Policy consumed: `refused-field-access` + `target_symbol_id IS NULL` + exactly one same-file
declaration. Nothing else. Written in `src/ast/typescript-field-access-restore.ts`, wired into
`apply-guards.ts` AFTER `applyP02BindingGates` (the gate is what writes the policy, so the repair can
only see the rows afterwards).

### Falsification — all six cases, with negative controls

| case | assertion | result |
|---|---|---|
| 0 | restored + ambiguous + none == scanned | **152,152 == 152,152 PASS** |
| 1 | **rerun restores 0** (explicit idempotence proof) | **PASS** |
| 2 | a row with TWO same-file declarations stays refused | **STILL REFUSED** (`constructor`) |
| 3 | restored targets land in the SAME file | **200 sampled, 0 cross-file PASS** |
| 4 | a row with NO same-file declaration stays refused | **STILL REFUSED** |
| 5 | a row with a DIFFERENT policy is untouched | **UNTOUCHED** |

Measured on a copy of the current store:

```
scanned 152,152 · restored 125,619 · keptAmbiguous 26,497 · keptNoDeclaration 36
refused-field-access remaining: 26,533
```

This matches the Lead's acceptance exactly: restored **125,619**, remaining **26,533**.

### The 26,497 ambiguous rows, classified as requested

Their existence is a finding in its own right: **the old resolver was picking among multiple
same-named same-file declarations** — the arbitrary-pick defect class, stated as a number.
Candidate declaration kinds across the ambiguous population: property 79,151 · constant 14,029 ·
method 902 · enum_member 640 · function 558 · variable 174 · constructor 38 · class 29.

Classified by whether the row's own coordinates select one:

| discriminator | rows | status |
|---|---:|---|
| use-site is INSIDE exactly one declaration's span | 531 | provable by span |
| exactly one PRECEDING declaration (order) | 7,160 | provable by order |
| several tie / unresolvable | **18,806** | stays refused |
| no line recorded | 0 | — |

So a further **7,691** could be settled by a coordinate rule. They are NOT included in this pass,
deliberately: the approved scope is *exactly one declaration*, and a proximity/span rule is a
different (weaker) kind of proof that deserves its own approval rather than being smuggled in under
this one. The 18,806 genuinely cannot be settled and stay refused and named.

---

## 8. MEASURED RESULT ON THE LIVE STORE (post-restore)

Run under the fleet mutex, heap 4096, embedding off. `COMMAND_EXIT=0`, script's own idempotence
assertion: **IDEMPOTENT: rerun acted 0**.

```
typescript field-access restore   scanned 152,152   acted 125,619
refused-field-access remaining:                    26,533
bound-with-withdrawn invariant:                         0
```

Census, both arms of the canonical instrument:

| | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| before this run | 1,717,413 | 1,115,208 | 173,331 | 425,492 | 3,382 |
| **after restore** | **1,717,413** | **1,239,512** | **173,331** | **301,188** | **3,382** |
| delta | **0** | **+124,304** | 0 | −124,304 | **0** |

Arithmetic closes exactly against the pass log:

```
previous resolved        1,115,208
+ restored                +125,619
- withdrawn by the SEPARATE `override self-edge` pass (-1,315, `overrides` rows)
=                         1,239,512   == measured, exact
```

The −1,315 is a DIFFERENT pass acting in the same run (`override self-edge` scanned 1,315, acted
1,315; the `overrides` kind is exactly 9,510 → 8,195). It is not my restore losing rows.

**GAP is unchanged at 3,382** — this is a `resolved` correction, NOT a coverage win. Reported in
those terms as instructed. The 26,533 remaining is the 26,497 ambiguous + 36 with no declaration.

Store quotable: no per-project lock, fleet lock free at measurement, `quick_check` ok, contract closes.
