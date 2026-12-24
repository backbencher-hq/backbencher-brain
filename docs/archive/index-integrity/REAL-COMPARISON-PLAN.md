# REAL COMPARISON PLAN — 0.2.4 (released) vs HEAD (unreleased fixes)

**Owner's requirement:** for *every* fix, in *every* domain — index, enrichment, embeddings,
cross-language — the "before" (0.2.4, the latest official release) and "after" (the fixes in this
tree, not yet released) must be measured, not narrated. Only the owner releases.

**Status of this page:** the harness is BUILT and PROVEN on two real corpora (TypeScript + F#).
The full-corpus sweep is NOT yet run. Figures below marked *measured* are real; the rest is cost
arithmetic and is labelled as such.

---

## 1. The method that was already proven wrong, twice

**"Compare the installed 0.2.4 to HEAD."** Impossible as stated. The global `bb` is a symlink to
this checkout (`~/.nvm/…/node_modules/@backbencher/brain -> …/backbencher-brain`) and executes
`dist/`, built from HEAD. It prints `0.2.4` only because `package.json:3` was never bumped across
**781 commits**. So there is no installed unfixed binary — and every command in the campaign that
called itself "before" was silently running the after.

**"Run the proofs against the old tree."** Also wrong. The `script/xl/*.mts` proofs import
`../../src/…` relative to their own file, so running them from inside a 0.2.4 tree executes HEAD
code. A green result there is a false differential.

## 2. The method that works — proven, not proposed

| step | how | measured cost |
|---|---|---|
| baseline | `.cmp/v024` — byte-exact export of tag `v0.2.4` | verified: 17,570/17,570 files, **0** content mismatches vs each blob sha |
| dependencies | `package-lock.json` **identical** in both trees → **symlink** `node_modules` | **0 bytes** added, 400 MB and ~10 min saved on a 98%-full disk |
| unfixed binary | `npx tsup` inside `.cmp/v024` | **3 seconds** |
| proof it is really pre-fix | it embeds with `local-word-vectors-v3 (50d)` — the fallback HEAD deleted | ✔ |
| the measurement | index the **same corpus** with both binaries, then `COUNT` each domain | **45 s** (lodash) |

The harness is `.artifacts/ab.sh` (`build` / `pair <corpus>` / `diff <corpus>`) and
`.artifacts/ab-diff.py` (the four-domain table).

### Three traps it encodes, each of which produced a wrong number before it was caught

1. **`/tmp` is a per-call tmpfs in this sandbox.** A store written to `/tmp` in one bash call is
   gone in the next. Every data dir must live under the workspace.
2. **Embedding config lives in `$BB_DATA_DIR/config.json`, not `~/.bb/config.json`.** Without the
   copy, HEAD reports "no embedding key" and writes **0 vectors** — which reads exactly like an
   embeddings regression and is not one. (I hit this; it cost a full re-index.)
3. **The project id is derived from the project PATH.** `bb stats` against two different data dirs
   silently compares two different stores. Always pass the same project dir.

## 3. What the differential already shows (lodash, TS, 76 files / 3,576 symbols)

| domain | metric | 0.2.4 | HEAD | delta |
|---|---|---:|---:|---:|
| index | relationships | 54,807 | 54,587 | **−220** |
| resolution | bound | 380 | 2,501 | **+2,121 (6.6×)** |
| resolution | contains dangling | 2,284 | 6 | **−2,278** |
| resolution | dup rel groups | 0 (all) / 0 (bound) | 52 / 52 | **+52 (new class)** |
| enrichment | `context` present | **0 (0.0%)** | **9,070 (16.6%)** | **+9,070** |
| enrichment | `bindingBasis` | 0 | 13,441 | +13,441 |
| enrichment | `bindingPolicy` | 3,054 | 713 | −2,341 |
| embeddings | usable vectors | 1,961 | 2,030 | +69 |
| cross-language | flagged / with mechanism | 0 / 0 | 0 / 0 | no population |

And on **F# (Argu, 45 files)** the same shape reproduces independently: relationships 5,715 →
5,267, `context` 0 → 5,164, `bindingBasis` 0 → 1,256, dup groups 903 → 545, `contains` dangling
197 → 0. **The enrichment and resolution improvements are real and reproduce across languages.**

### The one thing that went the other way, stated precisely

`bindingPolicy` −2,341 and `bindingBasis` +13,441 are **not** a rename: in 0.2.4 the policy labels
were `refused-non-code-target-language` ×2,553 · `refused-external-claim` ×428 ·
`refused-cross-language-leaf` ×73 — the L-2 refusal. HEAD writes **no** refusal tag on those rows
and instead binds **2,097 of 2,103** contains edges (was 39 of 2,323). So the −2,341 is the refusal
being *replaced by a correct binding*, which is the fix working.

**But HEAD introduces 52 duplicate `contains` groups that 0.2.4 does not have** (0.2.4: 0 bound
duplicates). Sample: `devDependencies → async`, line 33 twice — one row with
`endpoints: null`, one with `endpoints: "qualified_path"`, `fullPath: "package.devDependencies.async"`.
**This is the exact defect L-4 was filed against and marked FIXED**, reappearing in a new writer
path opened up by L-2's fix. It is fixture-invisible (`verify-l4-duplicate-containment` passes
because it plants its own duplicate) and only appears on a real corpus. **This is a new OPEN row.**

## 4. The plan — four waves, each produces a gate and a table

Every wave writes `validation/ab/<wave>.json` + a markdown table, and every *row* of the final
report carries: id · before-value · after-value · the command · the corpus · PASS/FAIL/NO-POPULATION.

**Wave A — build the facts (no interpretation).**
Run `pair` + `diff` over a **language-stratified** corpus set, not just TS. The catalog is far
better than `.corpus`: `~/bb_tests/repositories` holds **199 repos / 9.1 GB** spanning F#, Go,
Rust, C#, Java, Kotlin, Python, Ruby, PHP, C/C++, SQL, Julia, Clojure, Bash, GraphQL, Markdown…

Proposed set (sized so the whole wave is minutes, not hours):

| class | corpus | files | measured/est. |
|---|---|---:|---|
| TS (the 95.8% of unresolved referential) | `.corpus/lodash` | 189 | **45 s/side ✔ measured** |
| F# | `bb_tests/repositories/Argu` | 101 | **14 s/side ✔ measured** |
| Go | `bb_tests/repositories/caddy` | 723 | est. ~40 s |
| multi-language real product | `bb_tests/repositories/duckdb` | 16,249 | est. 6–10 min/side |
| Markdown/JSON (structural, not referential) | `.corpus/vue` | 563 | est. ~20 s |

**Wave B — classify every board row, four-way.** For each of the 51 rows, run its `accept_cmd` on
**both** trees. Four outcomes, and only the first is a release claim:
`DISCRIMINATING` (fails on 0.2.4, passes on HEAD) · `NON-DISCRIMINATING` (passes on both — proves
nothing) · `NOT-IN-0.2.4` (the defect never shipped; the row is real internal work, wrong verdict
class) · `INVERTED` (the proof certifies the defect's presence).
Already decided at this level: **DT-1 INVERTED**, **NEW-1 NOT-IN-0.2.4**, **DW-3 NOT-IN-0.2.4**,
**SC-5 NON-DISCRIMINATING**, **RV-A-1 DISCRIMINATING** (corrupt index: 0.2.4 `files 0`, exit **0**;
HEAD `UNREADABLE`, exit **1**).

**Wave C — the population claims that only a store can answer.** Every row whose claim is
"X of Y rows are wrong" gets a store query run against *both* stores: RV-A-2/A-3 (unreadable vectors
counted as usable), SEM-2 (6 sites), EN-2/EN-3/EN-4 (context/confidence coverage), SC-16 (visibility
fabrication), L-2 (containment), RV-B-1/B-3 (bridge rows), SC-10 (fabricated `api_contract_path`).
**Wave A already gives these for free** — the pairs are built.

**Wave D — the regression ledger.** Everything HEAD does worse, named. Currently one entry
(the 52 duplicate `contains` groups) plus the open question of the −220 relationships, which must be
resolved to "expected (refusals replaced by bindings)" or filed.

## 5. What I will NOT do, and why

- **I will not run all 199 repos.** It is ~3–6 h of CPU on a machine already at load 5 with 4 GB
  available RAM. Stratified coverage answers the question; exhaustive coverage answers it slowly.
- **I will not treat a green `accept_cmd` as verification.** That is precisely how 11 rows were
  wrongly marked FIXED last session.
- **I will not touch `src/`.** This is a verification wave. The 52-duplicate finding gets filed as
  a row for you to decide, not silently patched.
- **I will not bump the version or tag.** Release is yours.

## 6. Deliverable

`docs/index-integrity/RELEASE-EVIDENCE-<corpus>.md` — one section per domain, one row per fix, each
with before/after numbers, the corpus, and the command. Plus a single honest verdict per row:
**PROVEN AGAINST 0.2.4** / **PROVEN FIXTURE-ONLY** / **NOT MEASURABLE** / **REGRESSION**.

## 7. Open decisions for the owner

1. **Corpus set** — accept the 5-class set above (≈15 min), or go broader (all 199, hours)?
2. **The 52 duplicate `contains` groups** — file as a new OPEN row now, or investigate fully first?
3. **The 4 non-discriminating/inverted proofs** — fix them inside this wave (so the release record
   is clean) or file them and keep verification read-only?
