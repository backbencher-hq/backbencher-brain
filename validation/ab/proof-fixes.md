# Proof fixes — four `accept_cmd` values that could not fail, re-armed

Four rows on `docs/index-integrity/BOARD.md` carried `accept_exit: 0` commands that were
incapable of failing on the defect they claimed to prove. Three were **inverted** (they passed on
the defect's own text, or on the fix's own disclaimer) and one was **non-discriminating** (true in
both trees). This file records the old command, the new command, and — the part that matters — the
measured exit code of each on **both** trees.

| | |
|---|---|
| HEAD | `4487606fc` (this checkout, `<corpus-root>/mcp/backbencher-brain`) |
| released baseline | v0.2.4, byte-exact export at `.cmp/v024` |
| rule applied | new command **exits 0 at HEAD**, **non-zero at `.cmp/v024`** |

Every row below was measured by extracting the `accept_cmd` **verbatim out of the edited board**
and running it under `bash -c` from the repo root, so the table reports the command that is
actually in the file rather than a lookalike. The A/B side is the same string with `src/`,
`docs/` and `script/` re-rooted at `.cmp/v024/`.

## Results

| row | old command | new command | HEAD exit | v0.2.4 exit | why the old one could not fail |
|---|---|---|---|---|---|
| `DT-1` | `grep -c "local fallback" docs/indexing/embeddings.md` | `test -s docs/indexing/embeddings.md && ! grep -qi -e "free/local fallback" -e "will use local-word-vectors" -e "built-in local word vectors" -e "forces local word vectors" -e "local fallback in .src/brain/semantic/local-embed" docs/indexing/embeddings.md` | **0** | **1** | `grep -c` exits 0 when the string IS FOUND. The fix's disclaimer line reads **"There is no local fallback."** — it CONTAINS `local fallback`, so the proof was satisfied by the very sentence stating the fallback is gone. It would have FAILED on a doc that simply stopped mentioning the phrase, i.e. it rewarded silence and punished honesty. |
| `DT-2` | `grep -q "local vector fallback" docs/BB_ASK.md` | `test -s docs/BB_ASK.md && ! grep -qi -e "declares the local fallback" -e "local word vectors (< 200" -e "**Local word vectors**" -e "with local word vectors the whole call" docs/BB_ASK.md` | **0** | **1** | Same inversion, one step worse: the string exists at HEAD **only because the fix wrote it** ("There is no local vector fallback — it was removed in wave 2"). The proof was green in proportion to how loudly the fix denied the defect, and said nothing about whether the doc still PROMISED it. |
| `XL-8` | `grep -q "AN ANALYSIS-LAYER VOCABULARY, NOT A STORED ONE" src/ast/cross-language-intelligence.ts` | `test -s src/ast/cross-language-intelligence.ts && ! grep -qE "^import .*CrossLanguageIntelligencePersister" src/ast/parallel-indexer.ts && ! grep -rql -e "mapCrossLanguageRelationships" -e "analyzePolyglotProject(" --include=*.ts --include=*.mts --exclude=cross-language-intelligence.ts --exclude=cross-language-relationship-mapper.ts src script` | **0** | **1** | The command asserted the **comment**, not the **claim**. Commit `51f404c9b` inserted that exact heading, so the proof could only fail if someone deleted the fix's own prose. It was TRUE from the moment the comment landed, and was completely independent of the claim under test — that **0** of the enum's 17 values have a writer reachable from `bb index`. |
| `SC-5` | `grep -rq "genericParameters" src/ast/ --include=*.ts` | `awk "/^        case \"method_signature\": \{/,/^        case \"index_signature\"/{if(/genericParameters:/)n++} END{exit !(n>=1)}" src/ast/real-typescript-analyzer.ts` | **0** | **1** | Non-discriminating: **5 emitters already existed at v0.2.4**, so the pattern was present in both trees and the exit code was 0 before the fix as well as after. The fix added a **sixth** emitter, on the interface-member loop, which the old command could not see because it matched the aggregate. |

## The inversion, demonstrated rather than asserted

For the three inverted rows the old command's failure mode is shown directly: take the **fixed**
file, **put the defect back**, and leave the fix's disclaimer text in place. The old command stays
green; the new one goes red. This is the actual defect — a proof satisfied by the presence of the
sentence that denies the thing.

| row | state constructed | old command | new command |
|---|---|---|---|
| `DT-1` | HEAD doc + a paragraph restoring "falls back to built-in local word vectors" / "will use local-word-vectors-v3", `There is no local fallback` left intact | **exit 0** (green — cannot fail) | **exit 1** (red — catches it) |
| `DT-2` | HEAD doc + a Fallback section restoring `local word vectors (< 200 dimensions)`, the no-fallback disclaimer left intact | **exit 0** (green — cannot fail) | **exit 1** (red — catches it) |
| `XL-8` | HEAD tree + the dead `CrossLanguageIntelligencePersister` import restored to `parallel-indexer.ts`, the enum comment left intact | **exit 0** (green — cannot fail) | **exit 1** (red — catches it) |
| `SC-5` | the pre-fix (`v0.2.4`) analyzer, where the interface emitter has no `genericParameters` | **exit 0** (green — cannot discriminate) | **exit 1** (red — discriminates) |

Two additional falsifiability controls on the new `XL-8` command, because it has two conjuncts and
either could be doing all the work: adding a real `analyzePolyglotProject(` call site outside the
two defining modules flips it to **exit 1**, and restoring the dead import alone also flips it to
**exit 1**. Both conjuncts are load-bearing.

## Notes on the re-armed commands

**No literal pipe.** `BOARD.md` is a `|`-delimited markdown table, so a shell pipe inside
`accept_cmd` would split the row into extra cells and corrupt the board. All four commands are
therefore written without `|`. Where a pipeline would have been natural (`grep … | grep -q`) the
commands use `grep -e`/`-l` flags, `awk`, and `test` instead. `script/verify-board.ts` passes
(`BOARD: 58 row(s) — OPEN 0 · FIXED 44 · … BOARD: PASS`).

**`SC-5` — why region, not threshold.** The brief allowed either a count threshold or a specific
interface-method assertion. Both were measured and both discriminate (`6` vs `5` emitters;
region present vs absent). The region form was chosen because it keeps failing if the emitter is
deleted or moved while the file's total count stays 6 — a threshold would go green again.

**`XL-8` — the honest limit of what a shell command can prove here.** `git show 51f404c9b` changes
**0 lines of executable code**: it touches `BOARD.md` and one comment block in
`cross-language-intelligence.ts`. XL-8 is a **documented boundary, not a behavioural fix**, so the
strongest available shell assertion is about the boundary's *premise* — that no writer of the
analysis vocabulary is reachable from the index path — not about new behaviour. The command
asserts exactly that, in two independent conjuncts. It does NOT prove "17 values exist" or "the
store holds 14 unrelated types"; those remain measurements recorded in the row's PROOF text, not
things this command re-derives. Stated here rather than left to be inferred from a green check.

## What was and was not touched

- Edited: `docs/index-integrity/BOARD.md` — the four rows' `accept_cmd`, each with a
  `· accept_cmd re-armed 2026-12-06: …` parenthetical.
- Created: `validation/ab/proof-fixes.md` (this file).
- Temporary control material under `validation/ab/.proof-fix-controls/` was used to build the
  defect-restored states above and was **removed** after measurement; nothing outside the two
  allowed paths was modified. `src/` and `script/` are untouched.
