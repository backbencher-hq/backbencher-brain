LEDGER ROWS FOR THE LEAD TO LAND — bb_index §2.11 (round-2 independent sweep, 2026-12-12)

WHY THE LEAD MUST LAND THESE: docs/TOOLS-LEDGER.md carries ANOTHER LANE's uncommitted
XLNG-014 rewrite in this checkout. Staging that file from this lane would repeat SYS-023
(one lane's commit sweeping a sibling's unstaged work). Verified before writing this file:
`git diff docs/TOOLS-LEDGER.md | grep -c "IDX-"` -> **0**, i.e. none of the working-tree
ledger changes are mine, and the only failing row in the ledger checker is theirs:

  npx tsx script/tools/verify-ledger.ts
  FAIL — 1 row(s) do not have exactly 6 cells:
    line 1286  XLNG-014  has 7
  exit 1

So the ledger is RED in this checkout for a reason OUTSIDE this lane. Land the two rows
below once XLNG-014 is repaired (or alongside it), then the checker returns to PASS.

Header line for §2.11 changes from "LANE CLOSED 2026-12-09" to:

### 2.11 · `bb_index` — code `IDX` — **REOPENED 2026-12-11 (independent sweep, gate 5)**

**22 rows: IDX-001..020 terminal; IDX-021 and IDX-022 FIXED 2026-12-12 by the round-2
independent sweep, each closed by a RED-before-GREEN planted mutant.** The sweep re-measured
the five properties a WRITE tool is judged on — atomicity, write-then-read, refusal honesty,
idempotence, and report completeness — and found no defect in those; it found two defects in
what the answer SAYS. Gate `BB INDEX: PASS — 48/48`, exit 0 (was 41 checks before the sweep:
seven new assertions, both new rows RED-proven). Evidence:
`validation/tools/bb_index/evidence/SWEEP2-round2.out`.

--- ROW IDX-021 (append to the §2.11 table) ---

| IDX-021 | medium | **THE REPORT ECHOED THE CALLER'S OWN SPELLING AND CONTRADICTED ITS DESCRIPTOR — and `errorDetail.file` was machine-absolute, so the one field a caller reads when a file FAILS could not be matched against the rest of the answer.** The descriptor has always promised `Paths in the report are PROJECT-RELATIVE, so the same request returns the same bytes on any machine`. Measured FALSE in two fields: `path` was a verbatim echo of the argument, so ONE file answered three different values depending only on how it was spelled — `{"path":"src/real.ts"}`, `{"path":"./src/real.ts"}`, `{"path":"/home/…/src/real.ts"}` — and `errorDetail[].file` carried the indexer's absolute path even when the caller passed a relative one (`{"file":"/…/src/broken.ts","error":"EACCES: permission denied, open '/…/src/broken.ts'"}`). Why it matters rather than being tidiness: the promise exists so a caller can correlate a report entry with an index key, and a path echo makes the report's own identity field depend on request syntax — the §0.8b "two derivations of one fact" shape, where the answer's `path` and the store's `relative_path` were two spellings nothing reconciled | `src/mcp/tools/bb_index/handler.ts` (all three mode answers + both `errorDetail` projections) | **FIXED 2026-12-12** — ONE derivation, `projectRelative(projectPath, p)`, used by file, dir and post modes and by `projectRelativeErrors()` for `errorDetail`, so the report and the store key cannot drift apart. A path outside the project is returned UNCHANGED rather than re-spelled, because containment is a refusal decision and re-spelling it here would hide it from the branch that names it | **VERIFIED — RED (planted mutant):** `python3 validation/tools/bb_index/work/mutate.py apply M12-report-path-echo` restores the raw echo, then `npx tsx validation/tools/bb_index/verify-bb-index.ts` → exit **1**, 2 FAIL, `the same file reports ONE project-relative path under every spelling — got ["src/one.ts","./src/one.ts","/home/…/src/one.ts"]`. **GREEN (fix restored):** same gate → exit **0**, **43/43**, both IDX-021 checks ok. The assertion compares THREE spellings, not one, so an echo cannot satisfy it |

--- ROW IDX-022 (append after IDX-021) ---

| IDX-022 | medium | **DIR MODE ANSWERED IN TWO DIFFERENT SHAPES — and `unchanged` was a BOOLEAN in one arm and a NUMBER in the other, so a consumer comparing it to a count got a truth value.** The settled-tree early-exit arm and the changed-tree arm are different code paths through the SAME mode, and IDX-009's fix landed on the changed-tree arm only, so this is IDX-009's exact defect recurring on the branch it never checked. Measured before the fix: settled `{keys:9, unchanged:true (bool), derived ABSENT, walCheckpointed ABSENT}` against changed `{keys:12, unchanged:0 (int), declined/skipped/derived/walCheckpointed present}`. Two separate harms: the missing `declined`/`skipped` counters are UNCONDITIONAL fields of the documented vocabulary, and a caller could not tell whether the derived pass ran (it does not, with no candidates) because `derived` was absent rather than declared — a declared absence must say so | `src/mcp/tools/bb_index/handler.ts` (dir-mode early-exit arm) | **FIXED 2026-12-12** — the settled arm publishes the same counters (`declined:0`, `skipped:0` included) and the same DECLARED defaults file mode uses (`walCheckpointed:false`, `derived:{pass:"deferred",…}`). `unchanged` is now a count in both arms; with no candidate set the honest count is 0 and `candidates:0` carries "nothing to do" | **VERIFIED — RED (planted mutant, run against the FINAL assertion):** `python3 validation/tools/bb_index/work/mutate.py apply M13-dir-two-shapes` → `npx tsx validation/tools/bb_index/verify-bb-index.ts` → exit **1**, 2 FAIL: `the settled and changed dir answers carry the SAME counter key set — settled=[…,deleted,derived,…,unchanged,walCheckpointed] moved=[…,declined,deleted,derived,…,skipped,unchanged,walCheckpointed]` and ``unchanged` is the SAME type in both dir arms — settled=boolean moved=number`. **GREEN (fix restored):** exit **0**, **48/48**. **The RED itself had to be corrected and both runs are recorded:** the FIRST RED was caught by the precondition (`both dir arms report a settled/changed answer to compare — settled=3`) while the three invariant checks passed VACUOUSLY with the mutant planted — the campaign's "gate that cannot fail" shape reappearing inside a new check. The precondition now drains with a warm-up reindex and requires `candidates===0` before comparing, and the RED was re-proven against the final assertion before GREEN was claimed |

--- SWEEP SUMMARY TEXT (for the §2.11 prose block) ---

The round-2 independent sweep measured the five properties that decide whether a WRITE tool
is safe, and found NO defect in any of them:

- **Atomicity** — SIGKILL fired the instant the WAL grew (proving the kill lands mid-write,
  not in the parse phase): `quick_check ok`, **0 orphan symbol rows**, and the surviving store
  was the OLD complete image, never a subset carrying the previous run's `complete`. A later
  full run restored the reference exactly `{files:120, symbols:1560, rels:4440}`. 7/7 GREEN.
- **Write-then-read** — with `BB_NO_AUTO_REFRESH=1` (so the READER cannot do the work for it),
  a new file written to disk and `bb_index`-ed answered `no results` before the write and
  `afterWrite2 [function] src/afterWrite2.ts:1` after it. The write is visible to its own readers.
- **Refusal honesty** — `../` traversal, absolute-elsewhere, foreign directory, a **symlink
  inside the project pointing out** (the decisive shape a lexical `startsWith` check fails),
  a FILE passed to `mode=post`, and a nonexistent path each refuse BY NAME, quoting both the
  resolved path and the project root. `mode=post` on an empty dir runs the project-wide phases
  and reports per-phase outcomes rather than claiming a file census it never made.
- **Idempotence** — BOTH descriptor-promised no-op reasons are reachable and DISTINCT:
  "nothing changed: 1 file(s) already match the index (mtime, size and sha256 agree)" and
  "1 file(s) hold nothing the indexer extracts (the extension is not one this indexer parses)".
- **Accounting** — `indexed`/`partial`/`no-op` all produced live; `errorDetail` names file AND
  message (measured by a `chmod 000` file); a deleted file is counted `deleted:1` by dir mode
  and refused "no such path" by file mode.

Gates: `BB INDEX: PASS — 48/48` exit 0 · `MCP VERIFY: ALL PASS` exit 0 ·
`LEDGER: PASS` (blocked by XLNG-014, see above) · `REGEX POLICY: PASS` exit 0 ·
`TOOL DOCS: PASS --only bb_index` exit 0 · `npx tsc --noEmit` — this lane's files **0 errors**
(the one repo error is `src/lsp/cross_language_hover.ts(679,28) TS2339 'candidateFacts'`,
another lane's uncommitted file) · `verify-dist-freshness.ts` PASS before every measurement.

--- ONE CROSS-SCOPE REQUEST (do not apply from this lane) ---

`script/tool-docs/curation/bb_index.ts` (the Lead's scope) still says, in `returns`:

    "For mode=dir, `candidates` … and `unchanged: true` when the tree is settled"

That is the stale half of IDX-022. It should read `unchanged: 0` with the settled-tree
answer carrying the same counters and declared `derived`/`walCheckpointed` defaults as the
changed-tree answer. The doc gate (`TOOL DOCS: PASS --only bb_index`) is currently GREEN
over this line, so it is not caught by any gate — flagging it rather than editing it.
