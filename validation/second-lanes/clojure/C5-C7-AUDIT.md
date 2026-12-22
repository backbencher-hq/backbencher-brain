# clojure — criteria 5 and 7, re-measured at this HEAD

**Lane:** clojure (second-lanes) · **Audited:** 2026-12-14 · **HEAD:** `70b9c34c9` (analyzer at `d770943d8`)
**Method:** every number below is produced here, from the committed file / the store on this machine — not quoted.
**Scope:** this audit judges ONLY criteria 5 and 7. Criteria 1,2,3,4,6 are accounted for by the lead.

---

## 1. Criterion 5 — no regex added: **NOT MET (1 construct added)**

Clean point = **`ea1742a11`** ("no-regex: remove the five regex literals from the scala/clojure/julia/erlang/fsharp
analyzers", 2026-12-08) — the commit that left this analyzer at its post-paydown state.

Regex literals, counted by scanning the file itself (comment lines excluded):

| tree | count | sites |
|---|---:|---|
| `ea1742a11` (clean point) | 1 | `/^[A-Z]/` — the CLJ-D71 alias-table class test |
| HEAD | **2** | `/^[A-Z]/` (same line, unchanged) + **`/[\[\]\s]/`** |

**The one ADDED construct:**

| | |
|---|---|
| literal | `/[\[\]\s]/.test(libName)` |
| file:line | `src/ast/real-clojure-analyzer.ts:1383` |
| commit | **`6416c2ab3`** (2026-12-13, "r: the GO runbook and the fourth test…") — one `+` line in its diff |
| context | the CLJ-D87-C libspec SHAPE guard: `if (/[\[\]\s]/.test(libName) \|\| libName.includes(":")) return` |
| verdict | **an addition under any reading of the criterion.** It is a *shape* test, and the lane already owns a character-scan spelling of it (`isPublishableName`), so it is removable without a behaviour argument. |

**Commits after the clean point, diffed for added regex constructs** (`git show <c> --unified=0`, added lines only):

| commit | regex constructs added |
|---|---:|
| `e9a5ba933` | 0 |
| `6416c2ab3` | **1** (`/[\[\]\s]/`) |
| `1ef99e5bd` | 0 |
| `4843eaa23` | 0 |
| `d770943d8` | 0 |
| **total** | **1** |

`src/ast/clojure-qualified-binding.ts`: **0**. `git diff ea1742a11..HEAD` removes no regex and adds only the line above.

### The instrument the page cited does not support its claim

`docs/analyzers/clojure.md` §Regex inventory said **"None."** and cited `validation/m12/results/regex-census.json`.
That artifact is **stale and, at this HEAD, unreachable by its own methodology**:
`generatedAt 2026-12-10T02:38:17Z` · `describes: HEAD blobs` · `totalRegexUsages: 0` · `analyzersScanned: 50`.
`real-clojure-analyzer.ts` **does** match the census's own file filter (`^real-.+-analyzer\.ts$`), the census is
AST-based (tree-sitter walk for `regex` nodes), and yet it records **0** — while the file carries **2** literals.
Probable cause, declared as probable and not proven: the file contains **2 NUL bytes** inside comment text
(offsets 229275 / 229323 — the `<caller>\0<name>` spelling of CLJ-D73), which is parser-fatal input for a
tree-sitter scan. Either way the artifact's zero is not evidence, and the page may not lean on it.

---

## 2. Criterion 7 — `docs/analyzers/clojure.md` matches the code: **NOT MET → MET after this audit's fixes**

### (a) Does the page document CLJ-D98 and CLJ-D99 and their keys? — **NO, before; YES now**

Both fixes are in the code (`real-clojure-analyzer.ts:3922` CLJ-D98, `:4816` CLJ-D99) and both census keys are real
(`contains-undeclared-container`, `imported-class-heritage` in `validation/second-lanes/clojure/p1-census.ts:61`),
but the page carried **neither ruling name, neither census key**: the correctness-wave table stopped at **CLJ-D97**,
and the `contains` ontology row still described the pre-D98 rule ("owner → owned symbol by `ownerName`" — no
declared-container requirement).

Fixed: the wave table now carries a CLJ-D98 row and a CLJ-D99 row, with the measured population and the key each
one names; the `contains` / `implements` / `instantiates` ontology rows now state the post-fix rule.

### (b) Does the page still say `uses` resolves 0 of 2,724, stated as CORRECT? — **YES, and it was kept**

The §`uses` section already carried the CLJ-EX6 ruling ("Zero resolved is the true state, not a resolver defect")
and its 50-row decision table. LEDGER §1.53 establishes exactly this. Kept as correct; one thing **added** so the
two rulings cannot be read as one: **CLJ-D99 did NOT touch `uses`** — it extended the same per-file proof to
`implements`/`instantiates` *because* CLJ-EX6 was measured on `uses` and written only there. The section also now
records that the store has since read `uses` at **2,724 edges / 0 resolved** (the count moved with the corpus, the
ruling did not).

### (c) Does the page claim a GAP number the store contradicts? — **the page claimed NO gap number at all; two other numbers were stale**

- `458` / `502` / `211` — **absent from the page** (grepped: 0 hits each). No stale gap number to correct. §Regex
  inventory and §`uses` were the two places the fresh numbers were missing, and the fresh arm is now stated from
  the committed artifact `p1-census-after.txt` / `70b9c34c9`: **GAP 458 → 306**, census closes, UNEXPLAINED 0.
- **Fixture count was stale in two places**: header said **89**, evidence map said **89**; `ls` measures **90**
  expectation files, and the page's own §Corpus validation already said 90. Both corrected to 90.
- Live-store cross-check (declared, because it is NOT the quoted population): the working tree's
  `.tmp-s2-clj-restore` store reads **GAP 593** over 44,603 edges (`uses` 3,257, `contains` 7,991 — corpus drift),
  so the page quotes the **corpus-recorded** arm (382 files, 42,602 edges) and says so rather than mixing trees.

### Documents/edits made

| edit | why |
|---|---|
| §Regex inventory rewritten: 2 literals named with site + adding commit, census artifact's staleness stated, `/[\[\]\s]/` named as the addition | the old **"None."** was false against the file |
| CLJ-D98 + CLJ-D99 rows added to the correctness-wave table | (a) |
| `contains` / `implements` / `instantiates` ontology rows updated | (a) |
| §`uses` — added the CLJ-D99-does-not-touch-`uses` note and the current 2,724/0 reading | (b) |
| fixture count 89 → 90 (header + evidence map) | (c) |
| "the arm after CLJ-D98/D99" paragraph added (GAP 458 → 306, coverage 54.2 % RAW / 85.0 % net) | the page carried no post-fix arm |

---

## 3. Verdicts

| # | criterion | verdict | basis |
|---|---|---|---|
| 5 | no regex added | **NOT MET** | **1** construct added after the clean point `ea1742a11`: `/[\[\]\s]/.test(libName)`, `real-clojure-analyzer.ts:1383`, commit `6416c2ab3`. Removable via the lane's existing `isPublishableName` scan. (The second literal, `/^[A-Z]/`, is pre-policy and present at the clean point → not an addition.) |
| 7 | docs match code | **MET after this audit** | 6 edits; the two named contradictions were the missing CLJ-D98/D99 documentation (incl. their census keys) and the stale 89 fixture count; the §Regex "None." claim was false against the code and is corrected. `uses` 0-of-2,724 was already stated as correct and was kept. |

**Criterion 5's fix is deliberately NOT made here** — write scope for this task is `docs/analyzers/clojure.md` and
`validation/second-lanes/clojure/**`, and `src/` is excluded by instruction. The named construct is ready to remove.

---

## 4. Addendum 2026-12-15 — this audit was written BEFORE the re-index, and two of its readings are now stale

The lead's standing rule is that a document is a claim with a timestamp. Re-measured against the current store
(`.tmp-s2-clj-restore/projects/5dbb05e1…/brain.db`, 382 files, 44,603 relationships) at HEAD `6c289f40d`:

- **Criterion 5 is now MET.** §1/§3 said NOT MET on the one added construct `/[\[\]\s]/.test(libName)` at
  `real-clojure-analyzer.ts:1383`. Commit **`6c289f40d`** removed it and the guard now reads
  `if (!isPublishableName(libName) || libName.includes(":")) return` — exactly the "removable via the lane's
  existing `isPublishableName` scan" remedy this audit named. A full literal scan of the current file finds
  **1** regex literal (`/^[A-Z]/`, L3384, present at the clean point `ea1742a11`), i.e. **0 constructs added
  after the clean point**.
- **The live-store cross-check in §(c) is stale.** That line read GAP **593** over 44,603 edges with `uses`
  3,257 and `contains` 7,991 — a pre-re-index store. The same store path now reads **GAP 306** over 44,603
  edges (`calls` 289 · `uses` 8 · `instantiates` 6 · `contains` 3), i.e. `uses` 2,724 · `contains` 6,987, and
  the P1 census closes at 306 with 0 unexplained. The 593 reading is superseded, not contradicted: it was a
  store indexed before CLJ-D98/D99 were applied to it.

Still true, re-verified: `uses` is 0-of-2,724 resolved and that is the CORRECT answer (LEDGER §1.53); the page
documents CLJ-D98 / CLJ-D99 and their census keys; wrong-bound 485 · audited violations 1 (`wrongTotal` 485,
`totalViolations` 1 in the committed artifacts).
