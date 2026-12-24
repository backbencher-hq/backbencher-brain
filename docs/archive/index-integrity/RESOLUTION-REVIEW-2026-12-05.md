# RESOLUTION REVIEW — the top 15 analyzers, and what is actually unresolved

**Reviewer report. No source was changed to produce this page.** Every number is a query over the
live reference store and a read of the tree at HEAD `e75a1ddf3`; the commands are listed at the end
so each figure can be re-derived, and the one caveat that changes how a reader must use the table
(store vintage, §6) is stated before the numbers rather than after.

---

## 1. Definition — what "top 15" measures here

An analyzer's job on the relationship graph is two-sided: it **emits** edges, and the resolver
**binds** each edge to exactly one declaration. The unresolved population is the work. So lanes are
ranked by **unresolved referential edges** (`calls` · `uses` · `references` · `instantiates`) — i.e.
name-lookup edges the resolver had to make a decision about and did not.

**`contains` is excluded from the ranking and counted separately.** It is same-file structure, not a
name lookup, and it is not analyzer-recoverable: the endpoint exists but the resolver never saw it as
a competitive vote (L-2's writer scopes the non-code guard `AND relationship_type <> 'contains'`).
Ranking by `contains` volume would put JSON and Markdown — formats with no resolution semantics —
above TypeScript, which is exactly the misreading this review exists to prevent.

Two populations are counted and they reconcile exactly:

| population | rows |
| --- | --- |
| symbol-level edges (source is a symbol) | 526,961 |
| file-level edges (source is a file) | 248,965 |
| **total relationships** | **775,926** |

`bound` = `target_symbol_id IS NOT NULL` · `external` = declared outside the corpus
(`metadata.isExternalTarget = 1`) · `unresolved` = neither. The three sum to the total, measured.

---

## 2. THE TOP 15

**Work volume** = unresolved *referential* edges. The right-hand columns are what the reviewer
would attack first: how many of those edges name a symbol that exists in this store under **exactly
one** name (`repairable`), how many name one of 2+ competing declarations (`ambiguous`), and how
many name nothing in the store (`absent` — usually stdlib, a builtin, or a foreign library).

| # | lane | edges emitted | bound | external | **unresolved** | unres % | of which `contains` | **referential** | repairable (unique name) | ambiguous (2+ decls) | absent (no symbol) |
| --: | --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| 1 | **typescript** | 617,870 | 174,742 | 84,999 | **358,129** | 58.0% | 68 | **358,059** | **30,501** | 240,891 | 83,226 |
| 2 | **javascript** | 13,523 | 1,551 | 1,485 | **10,487** | 77.5% | 0 | **10,486** | 538 | 5,824 | 3,987 |
| 3 | **graphql** | 12,524 | 8,436 | 0 | **4,088** | 32.6% | 0 | **4,088** | 1 | 23 | 4,064 |
| 4 | **bash** | 7,776 | 5,574 | 0 | **2,202** | 28.3% | 0 | **2,202** | 109 | 1,239 | 854 |
| 5 | **python** | 2,619 | 643 | 733 | **1,243** | 47.5% | 0 | **1,243** | 156 | 590 | 493 |
| 6 | **markdown** | 25,300 | 3 | 0 | **25,297** | 100.0% | 24,839 | **458** | **268** | 15 | 175 |
| 7 | **java** | 791 | 223 | 220 | **348** | 44.0% | 0 | **345** | 20 | 67 | 256 |
| 8 | **lua** | 579 | 337 | 0 | **242** | 41.8% | 76 | **166** | 6 | 73 | 87 |
| 9 | **rust** | 98 | 39 | 0 | **59** | 60.2% | 0 | **58** | 2 | 27 | 25 |
| 10 | **groovy** | 70 | 20 | 0 | **50** | 71.4% | 0 | **50** | 4 | 18 | 25 |
| 11 | **c** | 454 | 415 | 0 | **39** | 8.6% | 0 | **39** | 0 | 11 | 28 |
| 12 | **r** | 72 | 33 | 0 | **39** | 54.2% | 0 | **39** | 6 | 8 | 25 |
| 13 | **csharp** | 175 | 130 | 0 | **45** | 25.7% | 0 | **34** | 0 | 2 | 22 |
| 14 | **scala** | 78 | 49 | 0 | **29** | 37.2% | 0 | **29** | 1 | 1 | 26 |
| 15 | **cpp** | 27 | 12 | 0 | **15** | 55.6% | 0 | **15** | 0 | 2 | 8 |

Lanes 16–20, same columns, so the cut at 15 is visible rather than implied: `php` 14 → 12
referential (1 repairable) · `ruby` 13 → 12 (1) · `tsx` 12 → 11 (0) · `haskell` 12 → 10 (1) ·
`go` 11 → 7 (1).

**The fleet total, reconciled:** 775,926 edges = 495,658 unresolved + 192,811 bound + 87,457
external. The unresolved population splits **118,032 `contains`** + **373,947 referential** +
**3,612 other types** (imports / exports / extends / overrides / implements). The 373,947 splits
**31,626 repairable** + **248,831 ambiguous** + **93,482 absent** (8 rows unclassified).

### The skew, stated plainly

**96.1% of the whole unresolved population is TypeScript plus three format lanes.**
TypeScript alone is 358,059 of 495,658 unresolved (72.2%); with JSON (92,193), Markdown (25,297)
and YAML (787) it is 96.1%. Every other analyzer in the store shares **19,252 rows (3.9%)**, and
**40 of the 51 lanes carry fewer than 50 unresolved referential edges each.** On the referential
axis alone — the one that is actually analyzer work — TypeScript is 358,059 of 373,947 (**95.8%**).

The 15 above is therefore *not* fifteen comparable problems. It is **one large lane (TypeScript,
72%), three format lanes whose numbers are structural rather than referential, and eleven small
lanes** where the per-lane ceiling is a few hundred.

---

## 3. The half nobody ranks: edges that ARE bound and may be bound WRONG

This is the "resolved but not correct / ambiguous" part of the mission, and it is the better-sized
prize. A bound edge carries `metadata.bindingBasis`; bases `r2-bare-name`, `r3-suffix-global`,
`ambiguous-name-only` and `name-only` are **arbitrary picks among competitors by construction** —
the writer's tie-break, not a proved binding. A second, independent signal is that the target name
has 2+ declarations in this store at all.

| | bound referential edges | target name is ambiguous | resolved through a weak basis | **either** |
| --- | --: | --: | --: | --: |
| fleet (symbol-level **and** file-level) | **176,900** | **131,402 (74.3%)** | 11,815 (6.7%) | **141,745 (80.1%)** |

TypeScript accounts for 123,569 of those 131,402 ambiguous-target bindings; bash is the worst by
fraction (4,475 of 5,574 = 80.4%) and lua next (261 of 281 = 99.6% of a small population). This
dwarfs the "repairable" unresolved population (**31,626**): auditing the already-bound ambiguous
rows is **4.2×** the size of repairing every uniquely-named unresolved edge in the fleet. **The
bound side is where the rows are.**

Two caveats a reader must have:

- **A property-shaped edge is not a wrong binding.** `n.namedChild`, `n.childForFieldName` are
  ~10k of TypeScript's repairable set and ~87% of them are resolved by the **structural** pass
  (same-file, no basis recorded), where the receiver resolves from the AST — not the arbitrary
  `i13-ranked` name-rank. Only **733** of TypeScript's ambiguous-target bindings are method-form
  calls; the rest are direct names, and a direct name with a unique declaration has no competitor
  to pick wrong. The 141,745 figure is an **upper bound** on "possibly wrong", not a defect count.
- **The weak-basis column understates itself in this store.** `i13-ranked` records **0** ambiguous
  targets out of 27,709 bound rows, and `r2-bare-name` records **0** out of 14,923 — measured,
  those two bases *should* be the ambiguous ones. The independent name census found the ambiguity
  the basis label does not admit. That inconsistency is evidence the store predates the latest
  resolution changes (§6).

---

## 4. The 15, restated by what the work actually is

| lane | real headroom | the concrete finding **and its falsifier** |
| --- | --- | --- |
| typescript | **30,501** unique-name edges; **123,569** bound edges target an ambiguous name | 30,501 of its 358,059 referential edges name a symbol that is declared **exactly once** in this store (11,861 inside `src/`, 17,171 inside `script/`). **Falsifier:** take 20 of them in one file and re-run the resolver; a binding that does not reproduce is not headroom. Also: **61,676** of those bound edges recorded *no basis at all*, so their binding cannot be audited even in principle until a basis is written. |
| javascript | 538 unique-name; **1,076 of 1,182** bound referential edges target an ambiguous name (91.0%) | Edges are **77.5% unresolved**; 2,237 rows carry no basis at all, so its numbers are not comparable with TypeScript's. |
| graphql | **~0** | 4,064 of 4,088 unresolved name something absent from the store, over 20 files. **No analyzer work is available here**; its 8,436 bound edges (67.4% of the lane) are its actual product. |
| bash | 109 unique-name; 4,475 of 5,574 bound rows target an ambiguous name | The largest *fraction* of questionable bindings in the fleet (80.4%) — a binding-policy problem, not a resolution-volume one. |
| python | 156 unique-name; **494 of 643** bound referential edges target an ambiguous name (83.8%) | 733 external + 590 ambiguous + 493 absent leaves 156 genuine. |
| java | 20 unique-name; **194 of 211** bound referential edges target an ambiguous name (91.9%) | 220 declared external; a small population (791 edges). |
| rust | 2 / 27 ambiguous / 25 absent | Nothing to recover: 59 unresolved over 98 edges. |
| groovy | 4 / 18 ambiguous / 25 absent | 70 edges total. |
| markdown | **268 unique-name** of 458 referential | Its 25,297 headline is **24,839 `contains`** — structural, not a lookup. 268 repairable rows in 615 files is the only real work. |
| c | 0 | 8.6% unresolved, 415/454 bound. Healthy. |
| r | 6 / 8 / 25 | 72 edges. |
| csharp | 0 / 2 / 22 | 25.7% unresolved; nothing repairable. |
| scala | 1 | 49/78 bound. |
| lua | 6 unique + 73 ambiguous + 87 absent | **280 of its 281 bound referential edges (99.6%)** are questionable — 261 ambiguous targets, 46 weak-basis (both counted). The worst binding quality in the fleet. |
| cpp | 0 | 12/27 bound. |

---

## 5. The one claim this store CANNOT verify: L-2 containment

The board marks L-2 fixed at `35a5e9547` (*"containment is structure, so the non-code guard cannot
apply to it"*). **The source change is real and unambiguous.**
`git show 35a5e9547 -- src/ast/parallel-indexer.ts` scopes the refusal clause
`AND relationship_type <> 'contains'`, and `grep -rn refused-non-code-target-language src/` returns
**exactly one writer** — the fix is in HEAD and it is the only thing that writes that tag.

**The live store cannot confirm it, and the reason matters more than the number.** The store was
written at **2026-12-04 22:03Z**, eighteen hours *before* the fix landed at **2026-12-05 16:32**.
So the 117,897 rows below are pre-fix data, not evidence of a live defect:

```
refused-non-code-target-language   117,897      (json 92,076 · markdown 24,832 · ...)
refused-external-claim                  24
refused-cross-language-leaf              4
(blank)                                131
```

That is 118,032 of the type's 153,733 rows dangling — the exact 76.8% L-2 was filed against, in a
store that predates the fix. **A re-index is the only thing that can decide it**, and until then the
honest state is "fixed in source, unverified in the population". The trap this review avoids by
saying so: quoting a number from a store that predates the change is how a fixed defect gets
reopened as a phantom — and the reverse, how a live one gets closed. The fixture proof
(`npx tsx script/xl/verify-l2-containment.mts`) is necessary and not sufficient; the population
proof is a re-index plus the same query.

**A second finding does survive the vintage caveat.** The refusal is written by
`applyP02BindingGates`, but `contains` rows also carry a competing `bindingPolicy` and 131 rows carry
**none at all**. A row refused before that gate can keep a stale tag, so the tag alone is not a
complete account of why an edge dangles. That is a producer-ordering question, not a store-age one.

## 6. What a reader must not skip

**Store vintage.** The live store was written *before* the Dec-5 resolution wave:
`brain_index_status.generatedAt` = **2026-12-04 22:03Z** (runs list shows a single-worker post-pass;
the full 7,477-file arm ran at 20:42Z). Every figure in §2–§5 is therefore a measurement of the
resolver **as it was**, not as HEAD is. R166 already established that the wave produced **+0.0%
resolution on 7 of 8 lanes and +1.0% on java as an arm-population artifact**, so the ranking
survives; but any lane claiming headroom must re-measure after a fresh index. The one thing a
re-index cannot fix is the next item, which is a writer defect, not data drift.

**Metadata is internally inconsistent, at scale.** Measured on the live store:

| contradiction | rows |
| --- | --: |
| bound (target resolved) **and** no `bindingBasis` | **118,694** |
| unresolved (no target) **and** carries a `bindingBasis` | **249,823** |
| declared external **and** carries a `bindingBasis` | **47,242** |
| unresolved and carries a `bindingPolicy` | 159,995 |
| declared external and carries a `bindingPolicy` | 31,142 |

An edge cannot be both unresolved and basis-labelled; a bound edge cannot lack the basis that bound
it. **Any audit that filters on `bindingBasis` — including the one in §3 — is filtering a column
that 40% of rows are wrong about.** This is the single highest-value *record* defect this review
found, because it silently corrupts every other analysis anyone builds on the graph. It also means
§3's ambiguity counts were computed from the independent name census, **not** from the basis label —
and they disagree with it: `i13-ranked` and `r2-bare-name` admit **zero** ambiguous targets, while
the census finds 131,402 across the bound referential population.

---

## 7. What I would order, in this order

1. **Re-index, then re-measure.** ~1 hour of wall clock. Nothing else can be trusted until the
   store matches HEAD — and it decides whether L-2 (§5) is done or merely claimed.
2. **Fix the basis/resolution metadata contradiction** (**249,823** unresolved-but-labelled +
   **118,694** bound-but-unlabelled). It is a writer bug with a per-row falsifier, and it blocks
   every downstream audit.
3. **TypeScript: the 30,501 unique-name edges.** Largest provable headroom in the fleet by a
   factor of 57 over the next lane (30,501 vs javascript's 538). Take `src/` first: 58,755 of TypeScript's unresolved referential
   rows originate there (11,861 of the 30,501 repairable ones), against 17,171 repairable in
   `script/` scratch — the product is the smaller, safer half and should not queue behind scratch.
4. **Audit the bound side, not the unbound side (131,402 ambiguous-target bindings).** Same
   measurement investment, **4.2×** the rows, and it is where "resolved but not correct" actually
   lives. Start with bash (80.4% of its bound referential edges target an ambiguous name) and lua
   (99.6% of 281), the two worst binding-quality lanes; TypeScript carries the volume (123,569).
5. **Decline the format lanes in writing.** JSON, YAML, TOML, SCSS, CSS, HTML, Svelte,
   benchmarks/: their unresolved population is `contains` structure and absent names — 0
   repairable edges, 0 analyzer work. Declining them with the measurement on the page is the honest
   outcome; ranking them #3 and #4 is how a wave spends a week for zero edges.

---

## 8. Re-derivation

Store: `<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db` — **open
read-only**, per the campaign's DB rule. [resolution-ranking-2026-12-05.tsv](../../index-integrity/measurements/resolution-ranking-2026-12-05.tsv) carries the machine-readable
per-lane columns behind §2 (one row per language: emitted / bound / external / unresolved / % /
`contains` / referential / repairable / ambiguous / absent / weak-basis). Nothing in this page is a
projection or an estimate; each figure is a `GROUP BY` over `brain_relationship`.

- The 495,658 / 192,811 / 87,457 partition and the 118,032 / 373,947 / 3,612 unresolved split are
  single passes including the 248,965 file-level rows (attributed to a language by prefixing the
  ROW ID's own `:rel:file:<path>:` segment, never by a join on a name).
- The `repairable` / `ambiguous` / `absent` columns join the target name against a
  `SELECT name, count(*) … GROUP BY name` census of **65,547** declared names (13,968 of them
  ambiguous). A name resolved to a unique declaration is "repairable"; 8 rows in the whole
  population matched no bucket and are declared rather than dropped.
- The 176,900 bound-referential / 131,402 ambiguous-target figures were run **twice, serially**, and
  returned identical results. The 118,032 unresolved `contains` rows reconcile against the
  `bindingPolicy` labels to a 24-row difference: 117,897 refused + 131 blank + 4 cross-language = **118,032
  exactly**, and the separate 24 `refused-external-claim` rows are *declared external*, so they sit
  in the 87,457 external population rather than in the unresolved one. Every row is accounted for.

**Falsifiers, named so the next round can fail this page rather than believe it.** For §5:
`npx tsx script/xl/verify-l2-containment.mts` proves the fixture; a fresh `bb index` plus the same
`refused-*` query proves the population. For §2's repairable column: take 20 of the 30,501 and open
the cited source lines — a name that is unique in the store but whose call site plainly refers to
something else is *not* headroom, and that check needs the source, not another store query. For
§3's ambiguity counts: `bb_graph` with `relationshipTypes: ['calls']` on one symbol shows the bound
edges, but it reads this same pre-wave store, so it confirms the reading and **cannot** confirm the
population — only a re-index can do that.
