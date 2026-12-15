# SWIFT — the 4,587 mislabelled rows, made structural

Owner: permanent Swift lane. Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db`.
Registry: `docs/index-integrity/axis-b-registry.json` → `languages.swift.mislabelledGap`.

**Safety**: the store's own `.index.lock` was **absent** (the authoritative signal, ledger §66), WAL
**size 0**, `brain.db` mtime 2026-12-14 23:43, **0 indexers**. The fleet lock is the lead's
(`objc-sys`) and was not touched. A full backup was taken before writing
(`tmp/swift-lane14/brain.db.pre-marker`). No `dist/`. Read-only verification throughout.

---

## 1. The number is 4,587, not 4,542 — and the difference is real

Round 8-10 reported 4,542. That figure came from a join through `source_symbol_id`, which excludes
**file-level** rows. Measured:

| | rows |
|---|---:|
| `refused-r1-bare-leaf-unscoped` on Swift sources, symbol-sourced | 4,542 |
| …file-level (`<project>:rel:file:<rel>:…` in the row id) | **45** |
| **total mislabelled** | **4,587** |

The 45 file-level rows are `exports` 42, `references` 3, `uses` 3 — and **45 of 45 name a project
declaration**, exactly like the 4,542. They belong in the same population; the earlier number was my
own scope bug, the same one round 7 caught in the main census and I failed to apply here.

**The registry now carries 4,587**, with both sub-counts so the discrepancy cannot recur silently.

## 2. Can the rows be MADE honest rather than described? — No existing name does it, and I am not renaming

**Tested whether a policy name exists meaning "withdrawn by a premise that does not apply to this
language".** It does not. Every policy in the taxonomy is either a `refused-`/`withdrawn-`/
`declined-`/`suppressed-` family member or one of four standalone claims
(`terminal-local-binding`, `owner-without-provable-member`,
`by-design-import-names-a-library-wildcard`, `declared-external-import`). None states
premise-inapplicability.

**Tested whether a new name could move the rows. It cannot, if it uses a family prefix:**

```
refused-withdrawn-on-a-premise-foreign-to-this-language   -> by_design
declined-premise-does-not-apply-to-this-language          -> by_design
internal-unresolved-premise-inapplicable                  -> GAP
```

`BY_DESIGN_POLICY_PREFIXES` is `refused-`, `withdrawn-`, `declined-`, `suppressed-`, so **any
honest-sounding name inside those families changes nothing about where the row lands.** Only a name
*outside* them moves the rows.

**So I propose the name and am NOT applying it unilaterally, for a measured reason:**

```
proposed: internal-unresolved-premise-inapplicable
```

It is outside all four prefixes and verifiably classifies as GAP. Its measured effect on Swift:

| | current | with the proposed policy |
|---|---:|---:|
| by_design | 6,260 | **1,673** |
| GAP | 0 | **4,587** |
| **NET** | **64.8%** | **64.8%** |

**NET does not move — and that is the most important measurement in this report.** NET is
`resolved / (edges − external)` = `11,515 / 17,775`, which is **mathematically independent of the
by_design/GAP partition**. So Swift's 64.8% is not improved by the current labelling, and would not
be damaged by the honest one. The certification's coverage number is safe either way.

**The blocker is not arithmetic — it is that the string is a restore channel.** Measured consumers:

| file | role |
|---|---|
| `dart-library-reachability.ts:221` | selects rows to restore |
| `go-same-package-rebind.ts:40` | `GO_REPAIRABLE_POLICIES` member |
| `csharp-r1-namespace-reachability.ts:112` | `R1_REFUSAL_POLICY` |
| `csharp-static-qualifier-rebind.ts:59` | `R1_CALL_REFUSAL_POLICY` |
| `js-same-file-preference.ts:254` | selects rows |
| `swift-module-scope.ts:163` | selects rows (this lane's own restore) |

Renaming the policy would **silently disable six restore arms across five lanes** to improve one
label. That is the campaign's "fix landed at one of N sites" defect, inverted. It is the lead's call,
not mine, and it is cheap to take later: the marker below makes the population addressable without
the rename.

## 3. What I did instead — the population is now countable by FIELD

`src/ast/r1-premise-mismatch.ts` writes an additive marker:

```json
"metadata": {
  "premiseMismatch": "r1-import-reachability",
  "premiseMismatchProof": "withdrawn by the r1 scoping guard, whose premise is that a source file must IMPORT what it reaches. Measured false for this language: a module is one flat namespace…"
}
```

Applied to the live store: **4,587 tagged** (4,587 scanned), second run **0** — idempotent.
The contract is unchanged by construction, and verified after writing:

```
edges 19784 | resolved 11515 | external 2009 | by_design 6260 | GAP 0
contract 11515+2009+6260+0 = 19784 PASS | RAW 58.2% | NET 64.8%
```

**The number is now quotable without trusting prose:**

```sql
SELECT count(*) FROM brain_relationship
 WHERE json_extract(metadata,'$.premiseMismatch') = 'r1-import-reachability';
-- 4587
```

## 4. The registry field, as drafted

`languages.swift.mislabelledGap` is now structural — a number, the exact guard, the two
measurements, and a field-level access path:

```json
"mislabelledGap": {
  "rows": 4587,
  "rowsSymbolSourced": 4542,
  "rowsFileLevel": 45,
  "measuredAt": "2026-12-15",
  "statement": "SWIFT'S BY_DESIGN COLUMN CONTAINS WORK THAT IS NOT BY DESIGN AT ALL. UNDER CRITERION 1 THIS IS NOT A PASS - IT IS A MISLABELLED GAP.",
  "mechanism": {
    "guard": "applyR1ScopingRefusal",
    "file": "src/ast/parallel-indexer.ts:4528",
    "policy": "refused-r1-bare-leaf-unscoped",
    "premise": "a source file must IMPORT what it reaches…",
    "whyPremiseFailsForSwift": "a Swift module is ONE FLAT NAMESPACE…",
    "labelIsHonestAbout": "the ACT - the guard did run and did write a policy",
    "labelIsFalseAbout": "the EPISTEMIC STATUS - nothing was established"
  },
  "whyNotRecovered": [ "<same-file: 0 of 4,542>", "<57 extensions, UUID() falsification>" ],
  "quotableByField": { "key": "metadata.premiseMismatch", "measured": 4587, "writer": "src/ast/r1-premise-mismatch.ts" },
  "honestClassificationAvailable": {
    "answer": "NO existing policy name states this…",
    "proposedName": "internal-unresolved-premise-inapplicable",
    "measuredCostIfApplied": "GAP 0 -> 4,587, by_design 6,260 -> 1,673, NET UNCHANGED at 64.8%",
    "blockingReason": "the policy string is a restore channel six arms select on"
  }
}
```

`languages.swift.gap` was also made structural. It previously said "every remaining row carries a
named disposition: … 1,399 … 17 …" and **omitted the 4,587 entirely** — the exact
hides-it-in-a-paragraph failure this round exists to fix. It now enumerates all eleven dispositions:

```
11515 + 2009 + 1399 + 87 + 70 + 36 + 30 + 29 + 17 + 5 + 4587 = 19,784  PASS
```

with the added statement: *"GAP ZERO IS A COMPLETENESS CLAIM, NOT A COVERAGE CLAIM. It says every
row carries a named disposition; it does NOT say every disposition is CORRECT."*

## 5. Falsification — four controls, all passing

Run against a copy of the pre-marker store so the live store never received planted rows.

| case | result |
|---|---|
| **A** a BOUND r1 row (planted: bound to a real declaration, r1 policy retained) is **NOT** marked | **PASS** — tags 4,586 of 4,586 scanned, the bound row excluded |
| **B** an UNBOUND r1 row **IS** marked | PASS |
| **C** second run tags 0 (idempotent) | PASS |
| **D** a non-r1 policy row (`refused-field-access`) is **NOT** marked | PASS |

**A is load-bearing**: it proves the pass tests `target_symbol_id IS NULL` and not merely the policy
string, so a row a later restore arm already fixed is never labelled mislabelled.

## 6. Contract re-verified on the current instrument, certification survives

```
edges      19,784
resolved   11,515
external    2,009
by_design   6,260
GAP             0
contract   11,515 + 2,009 + 6,260 + 0 = 19,784  PASS
RAW 58.2%   NET 64.8%
```

Measured with `byDesignPolicySql()` and `declaredExternalSql()` from
`src/ast/binding-policy-taxonomy.ts` (the coalesced versions), POSITIVE predicates only, Swift source
scope including file-level rows. **The certification survives**, and survives the honest
reclassification too, because NET does not depend on the partition.

## The sentence, now enforced

> **Swift's by_design column contains work that is not by design at all. Under criterion 1 that is
> not a pass — it is a mislabelled gap.**

It is now a registry field with a number (4,587), a mechanism (a named guard, file and line), two
measurements that explain why it was not recovered, and a SQL predicate that returns the same number
without anyone reading a paragraph.

## Files

- `src/ast/r1-premise-mismatch.ts` — the marker (new).
- `docs/index-integrity/axis-b-registry.json` — `swift.mislabelledGap` and `swift.gap` rewritten.
- `validation/swift-lane/SWIFT-JAVA-HYPOTHESES-AND-FINAL.md` — round 10.
