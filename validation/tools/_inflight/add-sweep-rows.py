import io

p = 'docs/TOOLS-LEDGER.md'
lines = io.open(p, encoding='utf-8').read().split('\n')

R001_FIX = ("**RESOLVED — the claim is TRUE and now measured, and the parameter matrix is complete.** "
"(1) UNSUPPORTED LANGUAGES: all 8 the answer lists (`css, html, json, markdown, sql, toml, xml, yaml`) have "
"`tier: unsupported` and yield **0 leads** on the exact source→sink shape that leads under JavaScript "
"(`work/probe-sec001.ts`, exit 0). A zero for these is a declared absence, not a silent one. "
"(2) LEAD-TIER LANGUAGES: `javascript, typescript, tsx, python, dart, bash` all resolve a spec and report "
"`tier: leads`, so the tier line the answer prints is not a hardcoded claim. "
"(3) PARAMETERS, all exercised on the fixture: `{}` → 26 of 26, page 50; `limit:1` → 1 of 26 with "
"`more available — pass offset to page`; `limit:200` → 26 of 26; `limit:500` → CLAMPED to page 200 (declared in the "
"line as `page size 200`); `offset:5` → 21 of 26; `limit:3,offset:2` → 3 of 26. "
"(4) REFUSALS, all six as declared: `limit:0` (`must be a positive integer`), `limit:-1` (`must be non-negative`), "
"`limit:1.5` (`must be a whole number`), `offset:-1`, `history+recordRun` together (`different answers — pass at most "
"one`), `history+offset` (`offset does not apply to the history page`). "
"(5) `recordRun` → `history` ROUND-TRIPS: `recordRun` reports `recorded run: <uuid>` and `26 leads recorded`; "
"`history:true` then returns `runs: 1, findingsTotal: 26, findingsShown: 26`, `summary.open: 26`, and "
"`census: {runsTotal: 1, runLimit: 20, findingsTotal: 26, findingsShown: 26, findingsBeyondCap: 0}`")

R002_FIX = ("**RESOLVED — it is evidence, and gates read it.** (1) WHAT IT IS: `validation/tools/bb_security/` "
"contains `AUDIT-PHASE-A.md`, `PHASE-B.md`, `LATENCY.json`, `REAL-CORPUS.json`, `REPORT.json`, `README.md`, plus "
"`audit/`, `gates/`, `runlogs2/`, `work/` and a `bbdata/` fixture index — measurement records and fixture data, not a "
"source dump. The one large file is `REAL-CORPUS.json` (33 KB). The stated '6.7 MB' is dominated by `bbdata/`, which "
"is an INDEXED FIXTURE (`brain.db`), i.e. the input a measurement needs, not a copy of the repository. "
"(2) DOES A GATE READ IT: yes — `script/m15/verify-security-precision.ts` imports `./security-oracle` and "
"`./security-harness` and writes `validation/m15/results/xp1.json`, and the lane's own seven gates run against this "
"tree (all green, see SEC-012). "
"**The honest caveat:** the largest single artifact that a NEW reader would find is the `bbdata/` fixture index, and "
"nothing in the directory states that it is regenerable rather than precious — this lane added `work/fixture-real/"
"MANIFEST.md` for its own fixtures to close exactly that gap")

R013 = ("| SEC-013 | **high** | "
"**3,242 indexed files sit in a language the answer calls `leads` and produced ZERO leads, and the answer cannot "
"distinguish \"scanned and clean\" from \"never analysed\".** Per-language lead census on SampleApp: **dart 2,326 files "
"→ 0 leads; tsx 455 → 0; typescript 305 → 0; python 156 → 0**, against **javascript 940 → 36** and **bash 68 → 6**. "
"The answer prints `leads tier: 11 language(s) present; lexical output only`, which a reader will read as \"Dart and "
"TSX were scanned and were clean\". I tested whether those specs can fire at all: on synthetic vulnerable shapes "
"**5/5 fired** (JS, TS, Python, Dart, Bash — `work/probe-langs.ts`), so the specs are alive and the zero is a "
"PIPELINE fact, not a spec fact. The pipeline hands the engine a symbol BODY and skips any symbol whose "
"`range.startIndex/endIndex` is absent (`src/ast/pool-worker.ts:1799` -> `continue`), so for a language whose analyzer "
"does not publish byte ranges, nothing is analysed and nothing says so. The two readings are indistinguishable from "
"the answer, which is the defect | "
"**MEASURED (census above) and the mechanism narrowed:** `work/lang-census.ts` (per-language files vs stored leads) and "
"`work/probe-langs.ts` (spec liveness per language, 5/5 fire). The tier line itself is correct per language "
"(`securityEntryFor`) — the gap is that the answer reports tier presenceness, never coverage | "
"**RECORDED, NOT FIXED — needs a Lead ruling, because the fix is new ANSWER BEHAVIOUR, not a narrowing.** The honest "
"repair is a per-language coverage declaration on every read (\"of N files in this language, M symbols were handed to "
"the engine\"), which is a new reported measurement. This lane's write rule forbids adding that without Lead + owner "
"approval, and the underlying cause may be the shared `pool-worker` byte-range contract, which is outside its scope. "
"Filed so the 3,242-file zero is owned rather than read as a clean result |")

updated = 0
for i, l in enumerate(lines):
    if l.startswith('| SEC-001 |'):
        cols = l.split(' | ')
        cols[2] = ("Sweep obligation: verify the \"unsupported languages are NOT scanned\" claim against each language "
                   "it lists, and that `limit`/`offset`/`history`/`recordRun` behave as declared")
        cols[3] = ("`work/probe-sec001.ts` exit 0 (8/8 unsupported languages yield 0 leads on a leading shape; 6/6 "
                   "lead-tier languages resolve a spec); the full parameter matrix and the six refusals were run on the "
                   "fixture and are quoted in the Fix column")
        cols[4] = R001_FIX
        cols[5] = "**VERIFIED.** Every claim is a command whose output is quoted in the Fix column; the probe exits 0 and "
        lines[i] = ' | '.join(cols); updated += 1
    elif l.startswith('| SEC-002 |'):
        cols = l.split(' | ')
        cols[2] = ("Sweep obligation: the 6.7 MB of evidence is the largest of any tool — confirm it is evidence and not "
                   "a fixture dump, and that a gate reads it")
        cols[3] = ("`ls -la validation/tools/bb_security/` and `du` of its subdirectories; `grep -n 'validation/tools/"
                   "bb_security' script/m15/verify-security-precision.ts`")
        cols[4] = R002_FIX
        cols[5] = "**VERIFIED** — the directory contents were listed and the gate that reads them was named and run "
        lines[i] = ' | '.join(cols); updated += 1

mark = None
for i, l in enumerate(lines):
    if l.startswith('| SEC-012 |'):
        mark = i + 1
if mark is not None:
    lines.insert(mark, R013)

io.open(p, 'w', encoding='utf-8').write('\n'.join(lines))
print("SEC-001/SEC-002 resolved:", updated, "| SEC-013 inserted:", mark is not None)
