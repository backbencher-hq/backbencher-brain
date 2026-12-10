# PATT-021 — Step 4: the tool vs grep on the question the tool claims to answer

Date: 2026-12-10. Index: SampleApp `7baab08f` (5,744 files / 263,272 symbols, 981,393
relationships, 8.16 GB + 2.56 GB WAL). `BB_NO_AUTO_REFRESH=1` throughout. SampleApp
was never reindexed.

## The question

**"Which functions/classes defined under `lib/` are dead — declared and never used?"**

That is `bb_patterns scope=orphaned`'s stated product. Grep can be asked the same
question without any index: enumerate the declarations, then count textual references
to each name across `lib/`, keeping the ones mentioned only at their own declaration.

## Wall clock — the tool wins decisively

| method | wall clock |
|---|---|
| **grep** (define pass + per-symbol reference pass, 3,873 names) | **240,083 ms (4m 0s)** |
| **tool**, `scope=orphaned limit:500 timeBudgetMs:0` | **35,023 ms** |
| tool, same call at `limit:20` (the default page) | ~9,000 ms |

The tool is **6.9× faster** than the grep it replaces at `limit:500`, and ~27× faster
at its default page size. The earlier `26,476 ms` figure this lane started from is now
**35.0 s at limit:500 / 9.0 s at limit:20** — the difference is page size, not a
regression: `limit:500` builds 500 findings, `limit:20` builds 20.

**Verdict on wall clock: the tool wins, and by a wide margin.** Grep is not a
replacement for this tool on latency.

## Correctness — the tool LOSES, and this is a defect

The two sets were compared name-by-name over `lib/`:

| | count |
|---|---|
| tool `lib/` orphan rows (page of 500) | 169 |
| grep dead declarations | 1,873 |
| **both** | 62 |
| tool-only (tool says dead, grep sees a mention) | **103** |
| grep-only (tool never reported) | 1,811 |

The 1,811 grep-only row is largely a SET-SIZE artifact and is declared as such: the
tool's page was capped at 500 of a 5,302 census, and my grep define-regex did not
match `class` declarations at all, so class names could not appear in both sets by
construction. **That half of the comparison is not evidence either way** and is not
used below.

The 103 tool-only rows ARE evidence, because each is a finding the tool emitted as
orphaned. Verified by hand against the source:

**63 of 103 (61%) have a real use site beyond their own declaration.** Examples:

| finding | tool says | source says |
|---|---|---|
| `_AccessSkeleton` | orphaned | instantiated at `lib/ui/screens/mms/inbox_access_screen.dart:111` |
| `_AdManagementView` | orphaned | instantiated 4× at `lib/ui/screens/ads/ad_management_screen.dart:40,46,52` |
| `_CloseButton` | orphaned | 5 textual mentions in `lib/` |
| `_ContentCardsGrid` | orphaned | 3 textual mentions in `lib/` |
| `AdPurchaseValidating` | orphaned | declared and used in `ad_purchase_state.dart` |

A representative sample of 20 measured mention counts: 15 of 20 had `mentions >= 2`.

The remaining 40 are genuine true positives (`CategoryFilter`, `AIDescriptionService`
— declared and never referenced outside their own file).

**Verdict on correctness: grep is right and the tool is wrong on 63 of 103 checkable
findings.** This meets the criterion the brief set — *"if grep beats the tool on both
wall clock and correctness, that is a defect you must file"* — on the correctness half
only, and the defect is filed below.

## The mechanism (measured, not guessed)

The dominant class is **same-file usage**: a private widget (`_AccessSkeleton`,
`_AdManagementView`, `_CloseButton`) declared and instantiated in the SAME Dart file.
The orphan engine's clearing channels are:

- `usageChannels` — resolved relationship edges;
- `nameChannel` — `target_external` name matches, gated on the name being declared
  exactly once;

and neither resolves a Dart same-file instantiation in this index. The engine's own
`[call-resolution: …]` line already reports dart at 49.4%, so roughly half of the
references in the language are unresolved — the same population.

This is not a new defect class; it is the mechanism PATT-016's `[call-resolution]`
line was added to let a reader discount. What is new is the measurement that the
unresolved half lands disproportionately on **private same-file widgets**, which is
the most common Flutter idiom.

## Filed as a defect (not fixed here)

**PATT-021** — filed in the ledger. NOT fixed in this lane, for three reasons stated
plainly:

1. The fix belongs to the ANALYZER (resolve same-file constructor invocation to the
   declared class), not to the patterns engine. A patterns-side heuristic that
   matched a name inside its own file would be exactly the "mention must be
   executable" test PATT-012 is already blocked on for lacking approval.
2. It is a cross-scope write: `src/ast/**` analyzer internals.
3. The honest mitigation already exists and is already shipped: the
   `[call-resolution]` line reports dart at 49.4%, so a reader is told the census
   rests on a language where half the references are unresolved.

## Reproduce

```bash
cd <corpus-root>/mcp/backbencher-brain
BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_patterns/work/patt021-tool-dead2.mts
# -> validation/tools/bb_patterns/work/patt021/tool-dead.txt   (169 names, 35 s)

# grep, ~4 minutes, writes grep-defined.txt / grep-dead.txt into the same dir
```

Evidence: `validation/tools/bb_patterns/work/patt021/` — `tool-dead.txt`,
`tool-meta.json`, `grep-defined.txt`, `grep-dead.txt`, `tool-only.txt`,
`sample-tool-only.txt`.
