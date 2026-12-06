# rust — round 8: clause 6 built for all 14 kinds, and clause 3 verified exact (2026-12-05)

Lane: `analyzer/RUST-final`. Population: 2,532 `.rs` files over 9 repositories, whole populated in
one arm (`index=no`). Two whole-population runs, both `degraded: 0 · failed: 0`, byte-identical on
every measured line (the only diffs are the engine's `/tmp` wasm paths and its timestamps).

## 1. `__byKind` — clause 6, all 14 kinds

`count` is each kind's **measured edge count** (TABLE 1, column `edges`) — NOT its residual. The two
quantities are different and both are required: the cause block prices the residual (sums to
140,489), `__byKind` enumerates the population (sums to 327,761).

`expressibility.verdict` is `produced` for all 14 — for the three at zero that is **a measured zero of
an implemented emitter**, not a ruling. The grammar verdict column is what the gate's own refuter
says; `UNREFUTED` is not proof.

| kind | count | verdict | grammar refuter | witness nodes |
| --- | ---: | --- | --- | --- |
| calls | 180,486 | produced | REFUTED | `call_expression`, `macro_invocation` |
| uses | 27,717 | produced | REFUTED | 18, incl. `reference_expression`, `reference_type`, `_use_clause` |
| contains | 22,503 | produced | REFUTED | 21, incl. `block`, `declaration_list`, `field_declaration_list` |
| imports | 13,495 | produced | UNREFUTED | — |
| references | 39,278 | produced | REFUTED | 10, incl. `identifier`, `field_identifier`, `type_identifier` |
| exports | 6,183 | produced | UNREFUTED | — |
| extends | 30 | produced | UNREFUTED | — |
| implements | 1,901 | produced | UNREFUTED | — |
| overrides | 2,910 | produced | REFUTED | `visibility_modifier`, `function_modifiers` |
| instantiates | 6,149 | produced | UNREFUTED | — |
| decorates | 15,930 | produced | REFUTED | `attribute`, `attribute_item`, `inner_attribute_item` |
| renders | **0** | produced | UNREFUTED | — |
| mixes_in | 11,176 | produced | REFUTED | `trait`, `trait_bounds`, `trait_bound`, `trait_item` |
| part_of | 3 | produced | REFUTED | `source_file` |

Sum of counts: **327,761 = the fleet edge total, EXACT.** The generator refuses if it does not close.

### The zero kind, decided on evidence — and it is NOT a ruling

`renders` is the only zero. The task brief listed `mixes_in`, `part_of`, `renders` and `decorates` as
the usual zero-edge suspects and asked me to check each honestly. **Three of the four are not zero at
all**, and the fourth is a corpus absence with a positive fixture:

| suspect | the brief's worry | measured |
| --- | --- | --- |
| `mixes_in` | "rust has traits; a trait used as a mixin is exactly the construct" | **11,176 edges.** The emitter is `#[derive(...)]`, one row per derive ARGUMENT. The census counts **11,176 derive args over 32 distinct traits** — EXACT agreement between construct count and emission |
| `part_of` | "does a unit include another's scope?" | **3 edges** = the census's **3** string-literal `include!` sites. Exact. `mod x;` is deliberately excluded (fleet ruling L-2026-10-21-06) |
| `decorates` | "`#[derive]` and attribute macros ARE decorator-like" | **15,930 edges.** This is the opposite of java's R154 gap: it is the third-largest kind. The census's 16,195 outer attribute sites feed it |
| `renders` | "likely genuinely notExpressible" | **0 edges, and it is corpus absence, not language absence** — see below |

**`renders` is a corpus-absence zero, and I did not rule it `notExpressible`.** The emitter exists
(`real-rust-analyzer.ts:6091-6160`), and two fixtures pin it at exact counts
(`rust/renders-component-tag` expects 1; `rust/renders-component-order` expects 2 and pins the two
2026-11-20 defects). The census reports `render_macro_invocations: 0` over all 2,532 files and 0 of 9
`Cargo.toml` files name leptos/yew/dioxus/maud/askama. Rust can say it — `view! { <Button/> }` parses
as a real `macro_invocation` whose token tree carries the tag identifiers, which is exactly how the
emitter reads it. So the honest state is `produced`, measured zero. This is csharp's class.

**The refuter did not fire on `renders`, and that is UNREFUTED, not proof.** Its candidate spellings
(`element`, `tag`, `markup`, `component`, `template`, `jsx`) do not appear among the rust grammar's
327 distinct node names — but the construct lives in a `macro_invocation` token tree, which is a name
the candidate list does not carry. A miss is a gap in the candidate list, not evidence of absence.

### The one gap-shaped observation, reported rather than ruled

`imports`, `exports`, `extends`, `implements` and `instantiates` are all **UNREFUTED** by the
refuter, and all five are **produced with non-zero counts**. No lane-level gap exists here, but the
refuter is blind to them: rust's grammar calls an import a `use_declaration` and an implementation an
`impl_item`, and neither spelling contains `import`/`include`/`export`/`implements`/`new`. **A
`notExpressible` claim on any of the five would have passed the gate's refuter unchecked.** None is
claimed — but the honest reading is that the refuter's coverage of this grammar is partial, and a
future lane must not read UNREFUTED as permission.

## 2. Clause 3 — the sum is EXACT, and the over-price is 0

The gate's own definition is `clause3Target = ambDecl + unresolved` (`incoming-gate.ts:4208`), computed
from this declaration's own `closure` blocks:

| quantity | value |
| --- | ---: |
| `Σ closure.ambDecl` | 110,152 |
| `Σ closure.unresolved` | 30,337 |
| **`ambDecl + unresolved` (the target)** | **140,489** |
| **declared cause counts over the matching population** | **140,489** |
| **over-price** | **0** |

**Rust does not have the defect R157 found on c and cpp.** Their over-price equalled `bindOK` exactly.
Rust's `bindOK` is **9,899** — if any of it were folded into a cause the over-price would have been
9,899, not 0. It is not folded: the cause counts are read from `ambDecl + unresolved` only, and
`bindOK` stays in the closure where it is a verified OUTCOME rather than a cause.

The gate's own verdict line, over the whole population:
`15 declared ruling(s) cover 140489 of the 140489-edge residual`.

## 3. Gate verdicts, before and after

| clause | before (`rust-arm-2026-11-28-final.log`) | after (run1 = run2) |
| --- | --- | --- |
| 1 | FAIL — 140,489 ambiguous/unresolved | FAIL — 140,489 ambiguous/unresolved (unchanged) |
| 2 | ok — but "no edge carries a declared cause" | ok — no covered claim REFUTED |
| 3 | ok — **"no declared cause carries a count, so there is nothing to rule"** | ok — **15 rulings cover 140,489 of 140,489** |
| 4 | ok | ok |
| 6 | **ABSENT** | **ok — 14 of 14: 13 non-zero, 1 measured zero, 0 not-expressible** |

Clause 1 still fails. **That is correct and I am not claiming otherwise:** clause 1 asks that every
edge resolve, and 140,489 do not. Clauses 3 and 6 are the honesty clauses — they ask that the
residual be *priced* and that no kind be *silent*, not that it be zero. Rust now answers both.

The "before" clause-3 line is worth reading twice: it said **ok** while ruling nothing. That is the
vacuous pass `clause3Check` was written to end, and it was reading a declaration whose 14 kind rulings
carried counts in the CAUSE namespace — so this is not only a missing-`__byKind` story, it is a
clause-3 line that was green over an unread declaration.

## 4. Controls — and one that could NOT fail, which I removed rather than shipped

| control | mutant | result |
| --- | --- | --- |
| A | `__byKind.calls.count` set to the RESIDUAL (112,877) instead of the edge count | **REFUSED (6)** — "count 112877 != the arm's edge count 180486" |
| B | a cause ruling given the KIND count (the reverse erlang state) | **REFUSED (6)** — "sum to 327761 != the fleet TOTAL's residual 140489" |
| C | a per-type row's terms no longer summing to its edges | **REFUSED (5)** — "calls terms 180486 != edges 180493" |
| D | `__byKind.calls.count` set to 1 against the shipped declaration | **clause 6 FAILS** — "states count 1, but this run MEASURED 180486" |
| E | one kind deleted from `__byKind` | **does NOT fail, correctly** — the gate falls back to the bare cause key for that kind, which also carries a count. Deleting is not a way to short-circuit clause 6 |

**⚠ A GUARD I WROTE AND THEN REMOVED.** I added a refusal for "the kind counts do not exceed the
residual" (clause 3's R116 invariant). Then I derived whether it could ever fire: each kind's residual
is a **subset** of its edges, so `Σ residual ≤ Σ edges` always holds, and the closure assertions in
the same file already force `Σ edges == the fleet total`. The guard could therefore be true only when
**every edge is unresolved**. Writing it would have been a guard that cannot fail — the exact html
defect clause 6's own comments record. It is removed, and the comment at that site states the
derivation instead. The assertion that CAN fail is the one above it (`RULED_SUM !== BYKIND_SUM`,
control B), which is the only way this declaration's shape can reach the erlang state.

## 5. What I could NOT fix, and the falsifier for each

| item | state | why it stands |
| --- | --- | --- |
| `renders` 0 edges | **corpus absence, not fixed** | the construct does not occur in 2,532 files (census: 0 render macros, 0 UI-framework manifests). Emission is fixture-pinned at 1 and 2. Closing it needs a corpus that carries `view!`/`html!`/`rsx!`, not an analyzer change |
| clause 1's 140,489 | **not fixed, not attempted** | this is the resolution work R140/R149 measured and REFUTED as a blanket fix. A suppressed wrong edge and a suppressed right edge both read `unresolved` (R149), so the resolve column cannot price a fix. Untouched deliberately |
| `calls` 180,486 / 52,694 resolved | **not fixed** | the residual is method leaves whose receiver type a per-file analyzer cannot know. R140 proved sealing the owner key is a NET LOSS in all six arms |
| the refuter's blind spot | **reported, not fixable from this lane** | `KIND_CANDIDATES` is the gate's table, shared by 50 lanes. Widening it would change every lane's clause-6 verdict — a Lead decision, not a lane edit |
| `c`'s owner channel | **UNMEASURED, left unmeasured** | 0 `owner` rows in 5,002 files; control C4 correctly refused to report that as a clean zero |

## 6. Instruments and artefacts

| file | what it does |
| --- | --- |
| `script/m14/rust-bykind-refuter.ts` | runs the grammar refuter for all 14 kinds, **lifting `KIND_CANDIDATES` out of the gate's own source at run time** so there is no second copy (R134) |
| `script/m14/rust-declaration.ts` | now writes `causeRulings.__byKind` derived from the arm's TABLE 1, and refuses if any invariant fails: a kind count ≠ the arm's edge count (control A), the kind sum ≠ the fleet total, the cause sum ≠ the fleet residual (control B), the cause sum = the kind sum, a non-full population string, or an incomplete expressibility ruling |
| `script/m14/rust-clause-verify.ts` | runs the gate's OWN `clause3Check` / `clause6Check` against the shipped declaration with no arm, so "clause 3 ok / clause 6 ok" is checkable in seconds instead of a 10-minute run. It lifts the predicates from the gate's own **transpiled** source, so there is no second copy (R134) |
| `validation/m14/measurements/rust-r8/clause-verify.json` | that verifier's output: `clause3 target 140489 · declaredRuled 140489 · over-price 0`, `clause6 ok · 14 produced · 0 not-expressible · 0 refuted · 0 unruled` |
| `validation/m14/measurements/rust-r8/bykind-refuter.json` | the refuter's verdict for all 14 kinds, with every witness node named |
| `validation/m14/measurements/rust-r8/run1.log`, `run2.log` | two whole-population runs, `degraded:0 / failed:0`, identical TABLE 1 |
| `validation/m14/measurements/rust-r8/extended-census.json` | construct census over the same population |

**The `__byKind` counts are TABLE 1's own column 0, so they are exact to the invariant the gate
checks (:3846). The arm they come from is whole-population with `degraded: 0` on its own record, and
the two fresh runs above reproduce its TABLE 1 line for line.**
