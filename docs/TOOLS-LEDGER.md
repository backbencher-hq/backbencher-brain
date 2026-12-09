<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the permanent, append-only ledger of every defect in the sixteen public
bb MCP tools: one section per tool, one row per defect, with a stable request id, the evidence
that proved it, whether it is fixed, and how the fix was verified.

IT IS FOLLOWED FOREVER. It is the durable state of this campaign: read it before touching a tool,
update your own tool's rows, never renumber or delete a row. If a session is compacted, this file
and the goal are the handoff — not the chat transcript.

HOW TO USE IT — an owner finds its tool's section, works top-down by severity, and moves a row
OPEN → IN PROGRESS → FIXED → VERIFIED. Only the row owner edits its rows; the Lead edits §0–§2
and the systemic section.

EDIT TOGETHER WHEN THIS CHANGES — docs/tools-campaign/CHARTER.md (the definition of done),
docs/tools-campaign/LEAD-FINDINGS.md (cross-cutting rulings), docs/TOOLS-REVIEW-2026-12-08.md
(the evidence pass that produced the seed rows).
-->

# TOOLS CAMPAIGN — DEFECT LEDGER

Seeded 2026-12-08 from a read-only review of all sixteen tools. Every seed row is backed by a
command the Lead ran or a `file:line` the Lead read; rows that came from an owner report alone are
marked `owner-reported` in **Evidence** and must be re-proved before being closed.

---

## 0 · Standing rules (read this first)

### 0.1 · Slots — exactly four, always filled

> **BREACH RECORDED 2026-12-08.** The one-owner rule held as policy but was VIOLATED three times in
> one hour, by the Lead: unreliable "failed" notices caused replacements to be launched while the
> incumbent was still writing (`bb_search`, `bb_patterns`, `bb_cross_language`). Consequences: one
> file stopped compiling under two writers, one commit swept in another lane's unverified work
> (`15cf0b568`), and the §1.2 slot table was rewritten to declare a live owner stale. No work was
> lost, but this was avoidable. The rule below is the enforcement: verify death before relaunching.

There are **sixteen** tools. There are **four** slots.

- One slot = one open **tool lane** = one permanent owner agent working one tool.
- **A slot may only be freed when its tool is TRULY DONE (§0.2).** No tool is "done enough".
- When a slot frees, the **next tool in §1.3 order** opens immediately in that same slot. The
  count stays at four. It never becomes three because a lane finished, and never five because
  work is interesting.
- **A blocked lane still holds its slot** until it is done or the owner explicitly parks it
  (§0.5). Otherwise "blocked" silently becomes a hidden fifth slot.
- One tool, one owner, for the whole campaign. A tool never gets a second owner; revisit the
  same teammate for follow-ups.
- No two lanes on the same tool.

### 0.2 · When a tool is TRULY DONE

All five must hold. Anything less is not done.

1. Every row in its §2 section is `VERIFIED` or `WONTFIX` with a recorded owner ruling.
2. The tool's full **mode × meaningful-option matrix** was executed and each answer carries its
   evidence fields, declared bounds and declared absence.
3. The **real MCP stdio door** was exercised end to end (one success, one refusal) — not just the
   CLI and not just the handler in-process.
4. Every per-tool gate was shown **red on a planted mutant** before being shown green.
5. The owner's **own independent sweep** (§0.4) found nothing new, or what it found is filed here.

### 0.3 · Verification is mandatory — a fix is not a fix until it is proved

Every row must move `FIXED → VERIFIED` through a check that **could have failed**:

- State the command and its exit code, before and after.
- Prefer a check that goes **red on the pre-fix code** (git stash a copy, or run against the old
  `dist/`) over one that is merely green after.
- A gate that passes on its own refusal text, exits 0 on failure, or asserts over a path that no
  longer holds the code is a **gate defect** — file it as its own row.
- "I read the code and it looks right" is not verification. It is an investigation note.
- If a claim cannot be proved by a command whose exit code you read, record `unknown`. Never
  "probably fine".

### 0.4 · Owner freedom — hunt beyond this ledger

This ledger is a floor, not a ceiling. Each owner is expected to find defects that are **not**
listed here. Nobody has reviewed the engine layer in depth for most tools; assume there is more.

An owner may and should investigate any mode, any option combination, any engine path, any doc
claim, and any gate inside its tool's scope — without asking first. File what it finds as the next
free request id in its own section. That is the point of a permanent owner: the knowledge
accumulates in one person and one section.

An owner writes **only** inside its own scope (§0.6). A cross-scope need is requested from the
Lead; it is never applied by the requesting owner.

### 0.5 · Parking

A lane that cannot progress on a real blocker (missing corpus, external API, a competing lane's
unlanded change) is **parked** by the Lead, and its slot refills. The reason is written in the
row's **Notes**. Parking is a Lead decision and is recorded — it is not the owner going quiet.

### 0.6 · Scope and safety

- **No destructive git, ever.** No `checkout`, `restore`, `reset`, `clean`, branch switches, or
  push. Other agents are writing in this checkout concurrently.
- Commit only your own paths, `git add <paths>` never `-A`, owner-authored message, no agent
  trailers, no binary artifacts.
- Never run the indexer against the shared workspace index. Write tools (`bb_edit`, `bb_index`,
  `bb_annotate`) run only against fixtures the owner creates, with `BB_DATA_DIR` pointed there.
- Set `BB_NO_AUTO_REFRESH=1` for every measurement read.
- **`/tmp` is wiped on this machine.** Put fixtures under the workspace, not `/tmp`.
- Never touch `.backbencher-agent/` or `ide/` — read-only, separate repos.

### 0.7 · Regex is not recommended

The policy is AST over text. A new regex in tool code is a defect unless it is unavoidable, listed
with a reason in `validation/tools/regex-allowlist.json`, and accompanied by an edge-case test.
Existing uses are frozen debt (`validation/tools/regex-baseline.json`) to be paid down, not
extended. Two rows below already break this (`SRCH-005`, plus the `bb_edit` history of a regex
pruner that corrupted source). Prefer `startsWith`/`split`/index routing over a pattern.

### 0.8 · Status vocabulary

| Status | Means |
|---|---|
| `OPEN` | Known and proved, not started |
| `IN PROGRESS` | An owner is working it now |
| `FIXED` | Code changed, not yet proved |
| `VERIFIED` | Fix proved by a check that could have failed (§0.3) |
| `INVESTIGATE` | Suspected, not yet proved — must become a defect or be closed with a reason |
| `BLOCKED` | A named external blocker; still holds its slot (§0.5) |
| `WONTFIX` | Owner ruling recorded in Notes, with the reason |

### 0.8b · A fix must correct the FACT, not only the sentence

Learned from ASK-003 (2026-12-08). One owner fixed the answer's prose to name a single cause;
the machine-readable JSON still carried `embeddingCoverage: {0, 262865, 0}` — a measured-looking
0% over a corpus nothing had compared. The prose said "not applicable", the facts said "0%".
**A fix that corrects the sentence but not the fact is half a fix**, and the fact is the half
machines read. When a row is "stated wrongly", check every representation of it (text, JSON,
hover, ledger) before claiming the row is done.

The mirror rule: never let two consumers re-derive the same fact independently. Publish one
`measured`-style flag and have every surface key on it (`quick-answer.ts:745-749` is the model).

### 0.9 · The MCP stdio door — how to prove done-criterion #3

The CLI is **not** the MCP door, and in-process handler calls are not either. An owner proves
criterion #3 like this:

```bash
cd <corpus-root>/mcp/backbencher-brain
export BB_DATA_DIR=<corpus-root>/mcp/backbencher-brain/validation/tools/<tool>/bbdata
mkdir -p "$BB_DATA_DIR"
bun run script/verify-mcp.ts        # must end: MCP VERIFY: ALL PASS
```

`script/verify-mcp.ts` spawns a real `bb mcp` over stdio, does the `initialize` handshake,
calls `tools/list` (asserting the 16-tool surface), then calls real tools — including a
**refusal** case — and prints `MCP VERIFY: ALL PASS` only on success. See `SYS-007`: without a
writable `BB_DATA_DIR` it dies with `EROFS` and looks like a tool failure; that is the
environment, not the tool.

For a per-tool success+refusal capture, the same transport is available from
`@modelcontextprotocol/sdk/client` — `script/test-live-mcp.ts` and `script/verify-mcp-e2e.ts` are
working examples. Capture both answers in your section's evidence, not in the transcript.

### 0.10 · Request ids are permanent

`<TOOLCODE>-<NNN>`, e.g. `XLNG-002`. Ids are **never** renumbered, reused or deleted — not when a
lower id closes, not after a compaction. A new defect takes the next free number in its section.

---

## 1 · The sixteen tools, the four slots, and the order

### 1.1 · Tool index

| Code | Tool | Mutability | Seed rows | Section |
|---|---|---|---|---|
| `SRCH` | `bb_search` | read | 6 | §2.1 |
| `ASK` | `bb_ask` | read | 6 | §2.2 |
| `HLTH` | `bb_health` | read | 8 | §2.3 |
| `PATT` | `bb_patterns` | read | 6 | §2.4 |
| `SEC` | `bb_security` | read | 0 + sweep | §2.5 |
| `VIZ` | `bb_visualize` | read | 6 | §2.6 |
| `MIG` | `bb_migrate` | read | 0 + sweep | §2.7 |
| `ANLZ` | `bb_analyze` | read | 6 | §2.8 |
| `DOC` | `bb_doc` | read | 0 + sweep | §2.9 |
| `EDIT` | `bb_edit` | write | 0 + sweep | §2.10 |
| `IDX` | `bb_index` | write | 0 + sweep | §2.11 |
| `GRPH` | `bb_graph` | read | 4 | §2.12 |
| `IMP` | `bb_impact` | read | 0 + sweep | §2.13 |
| `XLNG` | `bb_cross_language` | read | 7 | §2.14 |
| `ANNT` | `bb_annotate` | write | 0 + sweep | §2.15 |
| `ANNS` | `bb_annotations` | read | 0 + sweep | §2.16 |
| `SYS` | systemic (all tools) | — | 6 | §3 |

`0 + sweep` means the smoke/contract pass found no contradicting behaviour **and the deep review
has not run yet**. Those tools are not "fine" — they are unexamined. Every one of them opens its
own section with a sweep obligation.

### 1.2 · The four slots — LIVE STATE (update this table whenever a lane opens or closes)

| Slot | Tool | Owner agent | State | Next in queue if this frees |
|---|---|---|---|---|
| 1 | `GRPH` `bb_graph` | `deep-graph` | ACTIVE — **GRPH-007 VERIFIED** (name ambiguity: one of N copies now declares its scope; 222-copy `dispose` proven RED→GREEN through the real MCP door). Next: **GRPH-006** (evidenceTier null on 79/79), then GRPH-002/004/003 and the deep matrix | HLTH |
| 2 | `HLTH` `bb_health` | `deep-health` | ACTIVE — HLTH-001 (conditional `healthy`), then the fixture matrix and DB cross-checks | PATT |
| 3 | `PATT` `bb_patterns` | `deep-patterns` | ACTIVE — **precision audit** of the 5,784 candidates; PATT-001 at 13.9 s, PATT-007 budget overrun | ASK |
| 4 | `ASK` `bb_ask` | `deep-ask` | ACTIVE — ASK-009 dead coverage floor, the embedding-coverage plan, and the grep hit-rate table | ANLZ |

**THE OWNER'S STANDARD (2026-12-09), which overrides any "done" claim:** two lanes closed is not
progress if the answers underneath are thin. This campaign is **not** defect-triage — it is deep
per-tool work: every parameter exercised, multi-language proof, answer quality measured against
grep, latency at scale, with the aim of tools that compete with Cursor/Sourcegraph rather than
tools that are merely honest about being weak. **QUALITY BEFORE THROUGHPUT.** A tool is done when
its *answers* are good, not when its disclosed defects are closed.

**OWNERSHIP RULE (learned the hard way 2026-12-08):** a "failed before finishing" notice does NOT
prove an agent stopped — one agent kept writing six minutes after its death notice, while its
replacement read the same files. **Before relaunching a lane, prove the incumbent is dead**: check
the mtimes of the files in its scope twice, a few seconds apart. If they move, the agent is ALIVE
and keeps its tool; the replacement stands down. A lost-edit race is far worse than a wasted spawn.

**Lane count must read 4.** If a lane dies, relaunch a replacement on the SAME tool (the tool keeps
its owner slot; the campaign does not lose a slot to an agent crash). Only a TRULY DONE tool frees
its slot for the next queue entry.

**Lesson recorded 2026-12-08:** four lanes were killed mid-flight and lost all unrecorded work
because they planned to report only at the end. Two (SRCH-001, ASK-004) survived only because they
had already written evidence to `validation/`. **Every owner must update this ledger after each
single row they move, not once at the end** — the ledger is the durable state, the transcript is not.

### 1.3 · Ready queue — the order a freed slot takes

Ranked by blast radius (how wrong the answer is × how many callers hit it). The next open tool is
always the top of this list that is not already in a slot.

1. `GRPH` `bb_graph` — false truncation on nearly every answer
2. `HLTH` `bb_health` — `healthy` is conditional; completeness contradicts itself
3. `VIZ` `bb_visualize` — truncation counts are self-referential; paging loses rows
4. `ANLZ` `bb_analyze` — published example cannot run; undeclared depth
5. `IMP` `bb_impact`
6. `DOC` `bb_doc`
7. `SEC` `bb_security`
8. `MIG` `bb_migrate`
9. `EDIT` `bb_edit` (re-review: shared helpers changed under it)
10. `IDX` `bb_index`
11. `ANNT` `bb_annotate`
12. `ANNS` `bb_annotations`

Order may be re-ranked by the Lead as evidence arrives; the *count* of four may not change.

---

## 2 · Per-tool sections

Column meanings: **Sev** = critical/high/medium/low · **Evidence** = the command that reproduced
it or the `file:line` that holds it · **Fixed** = status per §0.8 · **Verified by** = the check
that proves the fix (§0.3).

### 2.1 · `bb_search` — code `SRCH` — **LANE CLOSED 2026-12-08**

All nine rows are terminal (8 VERIFIED + SRCH-007 WONTFIX with a recorded ruling). Independently
confirmed by the Lead at HEAD: `npx tsc --noEmit` exit 0; `symbol` mode bounded (4,718,956 →
**9,816** bytes default, `limit:5` → 3,206); `content` mode declares its page cut
(`truncated:true, pageCut:true, nextOffset:1`); `bb_ask`'s lexical bound unregressed
(`totalMatches=5553`).

Handler `src/mcp/tools/bb_search/handler.ts` · engine `src/intelligence/search/` · docs
`docs/BB_SEARCH.md` · evidence `validation/tools/bb_search/`

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| SRCH-001 | high | Regex mode returns a **false "no results"** for a matching regex; the 2 s budget was armed at worker `online`, before the worker's static imports evaluate. **FIXED:** the budget now starts on the worker's own `ready` handshake (posted by the module that owns the match loop), and a worker that never reports ready is an isolation failure, not a timeout | `regex-scan-worker.ts` (+54/−20) | `validation/tools/bb_search/audit/regex-determinism-RED-prefix.json` = **10/10 runs failed** (pre-fix); `regex-determinism-GREEN1.json` = **0/10 failed**, `totalMatches` stable at 2; `npx tsc --noEmit` exit 0 | VERIFIED |
| SRCH-002 | medium | `symbols.totalMatches` is a **lower bound that moves with the page**, not the match-set size. **FIXED (decision: DECLARE THE FLOOR, do not invent a count):** computing the true size means scanning the whole corpus on every page, which is the cost the candidate cap exists to avoid. The number is now labelled by what it is — a candidate cap sets `totalMatchesAtLeast` and the wire line prints `totalMatchesAtLeast=N … totalMatchesComplete=false`, so no consumer can quote a floor as an exact total. A cap is the ONLY thing that makes it a floor: the noise filter removes rows the query matched from an otherwise complete set, so that case keeps an exact count and a `noise-filter` reason only | reproduced on the SampleApp index (read-only): query `a`, `limit:2000` → `totalMatches=29667`, `offset:19000` → `80937`, same index, same run | **RED:** `audit/srch-002-sampleapp-a.json` — the two page shapes disagree 29,667 vs 80,937 with no floor marker. **GREEN:** `audit/srch-002-GREEN-sampleapp.json` — `[match-set] … totalMatchesAtLeast=29667 … totalMatchesComplete=false` for both page shapes, and an uncapped query still prints plain `totalMatches=351 … ` with no floor label (`audit/srch-gate-GREEN-HEAD.json` check 4). Gate: `bounds-gate.ts` 15/15 (`audit/srch-gate-GREEN-HEAD.json`). **The gate is proved able to fail:** removing the floor label from `symbol-search.ts` → `BOUNDS GATE: FAIL`, check 1 red (`audit/srch-gate-RED-A.json`, exit 1) | VERIFIED |
| SRCH-003 | medium | `offset` is **silently ignored** in `symbol` mode when `limit` is omitted — accepted by the door, never applied. **MODE SETTLED:** the defect is in **`symbol`** (singular), not `symbols`; `symbols` mode always honoured `offset` (it has a default page of 15). The row text said `symbols` and its reproduction used `symbols`, where the bug never lived — the code that dropped it was `pageLimit === null ? matches : matches.slice(...)`, a **symbol**-mode branch. **FIXED by HONOURING, not refusing:** SRCH-008 gives `symbol` mode a default page, so `offset` alone now walks real pages | `handler.ts:294-295` pre-fix; `symbols` mode measured clean (`offset:100` → different rows) | **RED (planted mutant, this repo's accepted method):** restoring pre-fix `explicitLimit === null ? matches : …` makes `symbol{"symbolName":"title","offset":100}` return **845 rows from line 428 — identical to the baseline**, i.e. offset ignored (`audit/srch003-RED-mutant.json`). **GREEN:** restored source → baseline `first line=428`, `offset:100` → **`first line=74`** (a different page), `nextOffset:115`; `offset:100,limit:5` → 5 rows from line 74, `nextOffset:105` (`audit/srch003-GREEN.json`). `npx tsc --noEmit` exit 0. The mutant was reverted from a saved copy and the tree re-checked (`MUTANT` count 0) | VERIFIED |
| SRCH-004 | medium | `symbol` mode with a `filePath` present in no index row is an **undocumented empty success** with directory-scope freshness, where `file` mode refuses. **FIXED:** the scope is resolved ONCE before the rerunnable pass; a `filePath` the index does not contain is a named refusal (`filePath is not indexed: …`) with `isError: true`, matching `mode=file`'s behaviour | `handler.ts:250,262-265,337` pre-fix | **RED:** pre-fix, `{"mode":"symbol","symbolName":"anything","filePath":"src/does-not-exist.ts"}` returned `isError:false`, `found:false`, `totalMatches:0` **with a fabricated `missing:1` freshness row** (`audit/srch-probe-1.json`). **GREEN:** same call through the real MCP stdio door → `isError:true`, `bb_search mode=symbol: filePath is not indexed: src/does-not-exist.ts …` and **no** freshness block (`audit/srch-fixes-2.json`). Gate: `bounds-gate.ts` check 9; re-planting the fall-through makes it `BOUNDS GATE: FAIL`, check 9 red (`audit/srch-gate-RED-mutant3.json`, exit 1) | VERIFIED |
| SRCH-005 | medium | Adds a **new regex** (`handler.ts:303` `.replace(/^\/+/, "")`) absent from the allowlist and baseline — violates §0.7. **FIXED:** replaced with a `stripLeadingSlashes()` helper (`while (p.startsWith("/")) p = p.slice(1)`) — lexical, no backtracking, and exact for every input the pattern handled | `npx tsx script/tools/verify-regex-policy.ts` names this line pre-fix | **RED:** `npx tsx script/tools/verify-regex-policy.ts` → exit **1**, `FAIL — new regex use not in the allowlist` naming `src/mcp/tools/bb_search/handler.ts:303 [literal] /^\/+/`; captured in `validation/tools/bb_search/audit/regex-policy-RED-before-srch005.txt`. **GREEN:** same command → **zero** `bb_search/handler.ts` rows, new-regex count **814 → 813** (`regex-policy-GREEN-after-srch005.txt`); behaviour unchanged through the real MCP stdio door (`audit/srch005-gate-GREEN.json`: `symbol` mode `fileId` = `<projectId>:src/app.ts`, scoped lookup still resolves); 16/16 equivalence cases incl. `""`/`"/"`/`"///"`, rooted and Windows-shaped paths (`work/srch005-equivalence.ts` → `EQUIVALENT`, exit 0) | VERIFIED |
| SRCH-006 | low | `limit:0` prints `no results for "…"` while the next line reports `totalMatches=2500` — the prose reads as absence. **FIXED:** an empty PAGE over a non-empty match set is stated as a page, not as absence — `no rows on this page for "…" — N matches exist; pass a smaller offset or a non-zero limit to see them`, and `no results` is reserved for a genuinely empty match set | `handler.ts:428-430` pre-fix | **RED:** pre-fix, `{"query":"pagedSymbol","limit":0}` → `no results for "pagedSymbol"` beside `totalMatches=25` (`audit/srch-probe-1.json`). **GREEN:** same call → `no rows on this page for "pagedSymbol" — 25 matches exist; …` (`audit/srch-fixes-2.json`). A genuinely empty query still says `no results` (`symbols.exact_nomatch` → `no results for "zzzz"`, 0 matches), so the absence prose was not deleted — it was made true. Gate: `bounds-gate.ts` check 8; re-planting the absence prose makes it `BOUNDS GATE: FAIL`, check 8 red (`audit/srch-gate-RED-mutant2.json`, exit 1) | VERIFIED |
| SRCH-007 | — | Sweep obligation: `symbol` mode's hardcoded `truncated:false` (`handler.ts:333`) may be a false promise if `ASTEngine.findSymbol` itself caps its array. **CLOSED — NOT A DEFECT:** `findSymbol` applies no `LIMIT` and no `.slice()` to its result array; it returns every matching row. Measured on the SampleApp index: for the five commonest names (`title` 7839, `path` 7835, `d` 7793, `fill` 5881, `description` 5025 rows) the engine's `matches.length` **equalled the index row count exactly in 5/5 cases** — a cap could not survive that. `truncated:false` with no `limit` is therefore a TRUE promise: the answer really is the complete match set | `engine.ts:2880-3043` (no `limit(`/`.slice(` on the result path; the only `.all()` is unfiltered) | `work/srch007-truncation.ts` → verdict `NO-CAP`, exit 0, all five counts equal (`audit/srch007-measurement.json`). The obligation this row carried is discharged by the NEW defect it uncovered — SRCH-008 below | WONTFIX |
| SRCH-008 | high | **`symbol` mode had no response-size bound and no page size**: with no `limit` it returned the COMPLETE match set, so a common symbol name was an unbounded payload — true flag (`truncated:false`), unusable answer. **FIXED:** an omitted `limit` is now a declared default page (`SYMBOL_DEFAULT_PAGE = 15`), plus an independent serialized-payload ceiling (`SYMBOL_PAYLOAD_MAX_CHARS = 512,000`) and two distinct cut reasons; `truncated` tells the truth about the default, `totalMatches` still reports the true set size, `pageLimit`/`pageLimitIsDefault` let a caller read back the bound that applied. A caller who wants more passes an explicit `limit` (door-bounded at 2000) | pre-fix on the SampleApp index: `{"mode":"symbol","symbolName":"title"}` → **4.44 MiB**, **15.4 s**, `returned=7839`, `truncated=false`; `limit:5` → 3.2 KB, 260 ms. `handler.ts:293-295` (`pageLimit === null ? matches : …`) | **RED:** `audit/srch007-measurement.json` — 4,718,956 bytes / 15.4 s / `returned=7839` / `truncated=false`. **GREEN** (real MCP stdio door, `audit/srch008-evidence.json`): default → **9,857 bytes, 15 rows**, `totalMatches=7839`, `truncated=true`, `truncationReason=page-limit`, `pageLimit=15`, `pageLimitIsDefault=true`, `nextOffset=15`; `limit:5` → 3,247 bytes, 5 rows; `offset:100` → `nextOffset=115`. **Byte ceiling:** `limit:2000` → `returned=845`, `truncationReason=page-limit,payload-byte-cap`, declared `payloadChars=511,780` ≤ cap **512,000**, delivered **508,864** — the declared bound now BRACKETS the delivered bytes (it under-counted twice before being measured against the real enriched row: compact formatting shipped 686,543 under a declared 512,000, then 613,422 under a declared 511,856; the fix was to enrich first, then measure). `bb_search`'s four published examples pass `npx tsx script/verify-tool-examples.ts`; `npx tsc --noEmit` exit 0 | VERIFIED |
| SRCH-009 | medium | **`content` mode never declares a PAGE cut.** The engine's `truncated` answers "was the SCAN bounded"; it said nothing about the page, so a short page carried `truncated:false` — the exact reading the flag exists to prevent. Measured at the door before the fix: `{"mode":"content","query":"handle","limit":1}` → `total:4, returned:1, truncated:false` | `handler.ts` content-mode envelope (page bound absent); `searchContent` returns `truncated` for the candidate cap only | **RED:** `audit/srch-sweep-2.json` — `content.truncated_flag` → `total=4 returned=1 truncated=False`. **GREEN:** `audit/srch-009-GREEN.json` — same call → `total=4 returned=1 truncated=True truncationReason=page-limit pageCut=True nextOffset=1`; the whole set → `pageCut:false, nextOffset:null`; `offset:40` past the end → `returned:0, pageCut:false` with `total:4`. Declared as two separable facts (`truncated` = any cut, `pageCut`/`nextOffset` = the page specifically) so a pager and a reader each get the one they need. The engine's own `truncated` is untouched, so **`bb_ask`'s lexical-fallback bound is unchanged** — confirmed: `script/m13/verify-ask-honesty.ts` A7 32/32 exit 0 after this change. Gate: `bounds-gate.ts` checks 13–15; re-planting the pre-fix flag makes it `BOUNDS GATE: FAIL`, check 13 red (`audit/srch-gate-RED-B.json`, exit 1) | VERIFIED |

### 2.2 · `bb_ask` — code `ASK`

Handler `src/mcp/tools/bb_ask/handler.ts` · engine `src/intelligence/search/` (semantic),
`src/brain/semantic/` · docs `docs/BB_ASK.md`, `docs/EMBEDDINGS.md` · evidence
`validation/tools/bb_ask/`

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| ASK-001 | high | The semantic route **can never run** on this store: the configured model tag holds 146 of 262,865 vectors (0.06%), under the 5% floor, so `compareModel = null`. **PREMISE CORRECTED — see ASK-009.** The store facts in this row are right (146 :free-adjacent / 6584 `:free` / 262,865 symbols), but the conclusion is not: `compareModel` is computed and **never read by the search path**, so the floor blocks nothing and the vector route DOES run and compare those 146 rows. The real defect is a dead guard (ASK-009), not an impossible route. Row kept and un-renumbered so the wrong premise stays visible | `semantic-search.ts:460-472`, `embedding-spaces.ts:41,133-141`; `SELECT embedding_model,COUNT(*) …` → `:free` 6584 / bare 146 | SUPERSEDED BY ASK-009 | n/a — see ASK-009 for the corrected defect and its measurement |
| ASK-002 | high | The default 2 s wait ceiling is **shorter than the provider**, so the route is nondeterministic call to call. **DECLARATION SIDE IMPLEMENTED (default unchanged — that is the repository owner's call).** Measured: 5 identical calls on the same store at the default ceiling produced **two different routes** — `keyword-fallback/embedding-timeout` (measured:false) and `keyword-fallback/no-vector-above-threshold` (measured:true, 146 rows compared). Both are now declared: `docs/BB_ASK.md` states the route is not stable while the provider is slower than the ceiling, names both observed reasons, and says raising `BB_EMBEDDING_TIMEOUT_MS` past the measured latency is what makes it deterministic. Separately the **reach gap** was closed: on `no-vector-above-threshold` the answer said "no close match in the embedded part of the index" while only 146 of 262,865 symbols (0.056%) were embedded — a verdict about 0.06% of the corpus, presented as a verdict on the query. The answer now names the reach, both numbers, and the remedy, rounded **down** (an earlier pass printed 0.056% as "0.10%", a 2x overstatement of the thing being disclosed) | `semantic-search.ts:93`; measured provider latency 5.2–6.0 s | **Route instability measured:** `validation/tools/bb_ask/evidence/ASK-002-route-stability.json` → `distinctRoutes: [keyword-fallback/embedding-timeout, keyword-fallback/no-vector-above-threshold]`, `nondeterministic: true` over 5 runs. **Reach disclosure GREEN:** SampleApp answer line 2 now reads `the vector route could only compare 146 of 262,865 indexed symbols (0.056%) … not about the whole corpus; the lexical matches below cover the whole corpus` — `…/ASK-002-answer-GREEN.txt`. **RED** (disclosure removed): `verify-ask-honesty` → exit **1**, `A7: KNOWN-GAP (31/32)`, `FAIL: reach: a small compared share is DISCLOSED…` — `…/ASK-002-reach-RED.txt`; **GREEN:** exit **0**, `A7: VERIFIED (32/32 passed, 12 negatives)` — `…/ASK-002-honesty-GREEN.txt`. Docs/contract/provenance gates all green (54/54, 27/27, 30/30); `npx tsc --noEmit` exit 0 | VERIFIED (declaration side) |
| ASK-003 | high | **Misattributed cause**: "coverage too low" is printed when *nothing was compared* (the timeout arm passes `queryModel=null, dimension=0`). **FIXED (two layers, same defect).** (a) *ANSWER TEXT:* `fallbackCause()` gives ONE cause per fallback reason and never mentions coverage when nothing was compared; the blanket "(coverage too low)" sentence is gone. (b) *MACHINE-READABLE FACTS — the residual this row stayed open for:* the timeout arm still published `embeddingCoverage:{embedded:0, symbols:262865, ratio:0}`, i.e. a **measured-looking 0%** of a 262,865-symbol corpus on a path where no comparison ran. `SemanticComparison.measured` now records whether a model was actually resolved (`measureCounts` → `model !== null`), and `retrievalFacts()` publishes `embeddingCoverage` **only when `measured` is true** — absent, never `0`. The handler prints `embeddingCoverage=not-applicable (no vector comparison ran)` for the absence, so the text and the facts cannot disagree. `fallbackComparedVectors` stays as the reason→class taxonomy (gates/docs read it) and its consumer-side re-derivation was removed from the handler | `semantic-search.ts:381-395,179-184`, `quick-answer.ts:845-852` | **RED (pre-fix publish behaviour re-planted):** timeout arm publishes `embeddingCoverage:{embedded:0, symbols:262865, ratio:0}` beside `measured:false` — `validation/tools/bb_ask/evidence/ASK-003-facts-RED-unconditional.json`. **GREEN:** same forced-timeout arm now publishes **`embeddingCoverageKeyPresent:false`**, `measured:false`, with `libraryCoverage` (a real count) intact — `…/ASK-003-facts-GREEN-timeout.json`; the positive arm (provider allowed 60 s) publishes `measured:true`, `embeddingCoverage:{146,262865,…}` — `…/ASK-003-facts-GREEN-vector.json`, proving the absence is not just "coverage never published". Text: `…/ASK-003-text-GREEN-timeout.txt` → `embeddingCoverage=not-applicable (no vector comparison ran)`. Gate that ASSERTED the defect (`verify-ask-provenance` demanded `embeddingCoverage` on every retrieval answer) rewritten to "present iff `measured`": **RED** on the old assertion → `A2: KNOWN-GAP (27/28)`, **GREEN** after → `A2: VERIFIED (30/30 passed, 5 negatives)` (`…/ASK-003-gate-provenance-{RED,GREEN}.txt`). `verify-ask-contract` `A1: VERIFIED (27/27, 15 negatives)`; `npx tsc --noEmit` exit 0 | VERIFIED |
| ASK-004 | high | **False match set**: the lexical fallback reported `totalMatches=0` where the corpus holds 5,553 matches — the vector candidate count was passed as the bound. **FIXED:** `keywordFallback` now carries the lexical engine's own measured match set (`SemanticSearchFacts.lexicalMatchSet`, captured before the `.map()` that dropped it), and `quick-answer.ts` binds the answer to the ROUTE's own match set; an unknown lexical count is absent, never `0` | `semantic-search.ts:216,844`; `quick-answer.ts:941-975` | source-level handler call on the SampleApp index: `[bounds: returned=2, **totalMatches=5553**, truncated=true, truncationReason=the keyword match set was capped by the lexical engine's own bound; 5553 match(es) were ranked…]` — was `totalMatches=0`; `npx tsc --noEmit` exit 0 | VERIFIED |
| ASK-005 | medium | Code and docs disagree about the fallback: docs claim the question is embedded "with the local word-vector model", which was **deleted**; two gates are green asserting opposite sentences. **FIXED:** `docs/BB_ASK.md` now states that a timeout embeds **nothing** and answers on the keyword/FTS path (the deleted 50-dim space is named only as deleted); the non-discriminative section no longer claims "the local model is a bag of words"; the `min(2 s, BB_EMBEDDING_TIMEOUT_MS)` arithmetic — which cannot describe an env that `RAISES` the bound to 60 s — is gone from both places it appeared; and the `verify-ask-docs.ts` G-claim `205-word`/`50 dimensions` (green against deleted code) was replaced by a claim that a timeout embeds nothing and the question goes to keyword/FTS | `docs/BB_ASK.md:156-160` vs `local-embed.ts:1-38`; `script/m13/verify-ask-docs.ts:93-98` | **RED (pre-fix sentences planted back):** `npx tsx script/m13/verify-ask-docs.ts` → exit **1**, `A6: KNOWN-GAP (51/52 passed)`, `FAIL: guide: states the local word-vector space is gone and a timeout embeds nothing` — `validation/tools/bb_ask/evidence/ASK-005-docs-RED-planted-mutant.txt`. **GREEN (fix restored):** exit **0**, `A6: VERIFIED (52/52 passed, 4 negatives)` — `…/ASK-005-docs-GREEN-restored.txt`. `npx tsc --noEmit` exit **0** — `…/ASK-005-tsc.txt` | VERIFIED |
| ASK-006 | medium | Degradation is **lossy**, not just unranked: generic-term queries return 5,553 rows ranked by nothing, and ASK-004 then hides that they exist. `embedding-timeout` is absent from the docs' reason table. **FIXED (reason-table half):** the guide's table listed 8 reasons while `keywordFallback` can emit **9** — `embedding-timeout` was the missing one, so the most common degradation had no documented meaning or remedy. It is now the first row, and says the thing that matters: nothing was compared AND nothing was embedded, the cause is provider latency not coverage, so the remedy is a longer bound or a faster provider — never a re-embed. The table also now states the `measured:false` rule (coverage absent, never 0%). A gate asserts the CODE's emittable reason set against the GUIDE's table, so a new reason cannot ship undocumented | former `docs/BB_ASK.md:180-186` vs `semantic-search.ts` 9 `keywordFallback` reasons; gate line was absent | **RED** (the `embedding-timeout` row removed, reproducing the shipped state): `npx tsx script/m13/verify-ask-docs.ts` → exit **1**, `A6: KNOWN-GAP (52/54)`, `FAIL: guide: every fallback reason the engine can emit is in the reason table undocumented: embedding-timeout` — `validation/tools/bb_ask/evidence/ASK-006-docs-RED.txt`. **GREEN:** exit **0**, `A6: VERIFIED (54/54 passed, 5 negatives)`, `9 reasons documented` — `…/ASK-006-docs-GREEN.txt`. (The lossy-ranking observation is a separate property, carried by ASK-004/ASK-007's documented behaviour.) | VERIFIED |
| ASK-007 | — | Confirmed **not** a defect: "there is no local fallback model" is truthful (the space was deliberately removed). Do not "fix" this message into a promise | `local-embed.ts:1-38`, `descriptor.ts:28` | WONTFIX | n/a — recorded so nobody re-opens it |
| ASK-008 | high | **A gate that could not pass in ANY state.** `verify-ask-honesty` asserts six VECTOR-path properties (a real `similarity` number, an identical-body fixture being non-discriminative, a capped page declaring its cap) but built its fixture with no provider, so the route was always `keyword-fallback / no-query-vector` and the assertions ran against a lexical answer that cannot have those properties. It sat at **23/30** permanently — not a red defect that would ever clear, but a stuck one, which hides a real regression just as well. **FIXED:** the gate now supplies a loopback OpenAI-compatible `/embeddings` stub (the same fixture `script/verify-embed.ts` uses — deterministic, local, no key) so the vector path actually runs; and the mixed-model fixture's synthetic foreign rows were inserted WITHOUT `embedding_blob`, which the coverage counters require (`SEM-2`), so the "mixed" index held one readable row and `library > comparable` was unreachable | `script/m13/verify-ask-honesty.ts` fixture setup; failures observed at `A7: KNOWN-GAP (23/30)` | **RED** (fix reverted to the shipped fixture): exit **1**, `A7: KNOWN-GAP (23/30 passed, 12 negatives)`, 7 FAILs — `validation/tools/bb_ask/evidence/ASK-008-honesty-RED.txt`. **GREEN:** exit **0**, `A7: VERIFIED (30/30 passed, 12 negatives)` — `…/ASK-008-honesty-GREEN.txt`. Every previously-stuck assertion now passes on the route it names, and the gate can still go red (the RED run proves it) | VERIFIED |
| ASK-009 | high | **The coverage floor was a dead enforcement point.** `planEmbeddingSpaces()` computes `compareModel = null` for a configured space under the 5% floor — the value the guide describes as the guard — but **nothing in the search path read it**: the scan is gated by `queryModel`/`dimension` from the embedding call, never by the floor, so `compareModel` had no consumer outside health. The vector route therefore RAN on a space the floor had just declared unusable. **FIXED (make the guard real — decided over removal because the gate protects against two named harms, not merely tidiness):** the plan's verdict is now consulted BEFORE any embedding row is read, and an under-covered space routes to a **new reason, `configured-space-under-covered`**, which reports the measured coverage, states that the vector route was deliberately not run, and names an unfinished backfill as the cause. The old behaviour leaked the floor's decision into the answer as `no-vector-above-threshold` — a documented verdict on the *QUERY* ("vectors WERE compared and none cleared the floor") printed for a corpus 99.94% unexamined; that reason is now reachable only when the space was usable. The gate `verify-ask-009-floor-enforced.ts` asserts the plan's verdict on the measured SampleApp shape, a **negative control** (a space at/above the floor is still compared in, so the gate cannot be satisfied by refusing everything), and that the search path reads the verdict before the scan | `embedding-spaces.ts:132-165`; `semantic-search.ts` scan gating; `quick-answer.ts` cause table | **RED (the shipped defect re-planted — 20-line enforcement block removed):** live answer returns `reason=no-vector-above-threshold, scanned=146/20000, filtered=146` over a `configuredCoverage=0.000555` space — the exact pre-fix line, proving the scan ran despite the floor — `validation/tools/bb_ask/evidence/ASK-009-RED-floor-ignored.txt`. `verify-ask-009-floor-enforced` → **FAIL (3/16 failed)**: `the search path reads compareModel before the scan`, `the reason names the measured coverage and the floor`, `the declared unknown names the remedy as a backfill`. **GREEN (fix restored):** exit **0**, `16/16 passed`, and the live answer now reads `reason=configured-space-under-covered, scanned=0/20000` with the prose `the configured embedding space covers only 146 of 262,907 indexed symbols (0.056%), which is under the 5% floor … The vector route was therefore NOT run … The cause is an unfinished embedding backfill` — `…/ASK-009-GREEN-floor-enforced.txt`. Regression gates re-run: `verify-ask-contract` **A1: VERIFIED (27/27)**, `verify-ask-honesty` **A7: VERIFIED (32/32)**, `verify-ask-provenance` **A2: VERIFIED (30/30)**, `verify-ask-discrimination-declared` **PASS (12/12)**; `npx tsc --noEmit` shows **no error in either touched file**. `docs/BB_ASK.md` reason table updated (10 reasons, new row + the corrected meaning of `no-vector-above-threshold`) | VERIFIED |
| ASK-010 | medium | **A query with no words at all returns confident "matches".** `!!!`, `???` and `...` have zero content terms (`contentQueryTerms` strips them), so `deferPhrase` is false and the *literal substring* phase runs with the punctuation as a needle — and it matches inside **docstrings and source text**, not names. `!!!` returned 4 symbols (all `code_block` from markdown evidence files), `...` returned **2,558**. None of them is a name match; the answer presents them as "Closest matches… for your query" with no statement that the needle was literal punctuation. The word-emptiness is the defect: a query that contributes no term cannot have a *content* match, and the reader is given a ranked-looking list rather than a declared absence | `content-search.ts:466` (`deferPhrase`), `:958-976` (phrase phase matches `docstring`/`sourceText`); `quick-answer.ts` note selection | **RED:** `query="!!!"` → `[bounds: returned=4, totalMatches=4, truncated=false]`, sources are `[function] code_block` in `.copilot-tools/**/*.md`; `query="..."` → `totalMatches=2558` — `validation/tools/bb_ask/evidence/ASK-010-RED-punctuation.txt`. Contrast: whitespace-only `"   "` IS handled correctly (`returned=0, totalMatches=0`, "couldn't find") | OPEN |
| ASK-011 | medium | **The exact-name answer was labelled as a search result.** `exactNameResult` prefixed every exact lookup with `Closest matches from the AST index for your query (search results, not a verified answer):` — the LEXICAL framing — immediately above the sentence "matched by NAME, not by similarity — this is an exact lookup" and a `confidence: 0.9 (exact name lookup, not a similarity claim)` line. One answer, two contradictory descriptions of its own route. **FIXED:** the header now reads `Exact name match in the AST index (\`<name>\`, a <type>):`, so the header, the body sentence and the confidence kind all describe the same route | `quick-answer.ts:820` | **RED:** `query="function"` → first line `Closest matches from the AST index … (search results, not a verified answer):`, body two lines later `Matched by NAME, not by similarity — this is an exact lookup` — `validation/tools/bb_ask/evidence/ASK-011-exactname.txt`. **GREEN:** first line now `Exact name match in the AST index (\`function\`, a property):`. Gates after: `verify-ask-provenance` `A2: VERIFIED (30/30)`, `verify-ask-contract` `A1: VERIFIED (27/27)`, `verify-ask-honesty` `A7: VERIFIED (32/32)` — `…/ASK-011-*.txt` | VERIFIED |

### 2.3 · `bb_health` — code `HLTH`

Handler `src/mcp/tools/bb_health/handler.ts` · engine `src/intelligence/health/`,
`src/brain/brain-index-health.ts`, `src/brain/freshness.ts` · docs `docs/BB_HEALTH.md`

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| HLTH-001 | high | **[Lead-authorised 2026-12-09: owner may edit `script/m64/verify-wire.ts` and `script/m64/verify-coverage-and-partial.ts`, which assert the pre-fix boolean contract and must move to the tri-state. Those two files only.]** **`healthy` is conditional**: it is derived from a verdict that only exists when `integrity:true` was passed; otherwise it is `true`. The descriptor promises the rule unconditionally | `handler.ts:123-124` (then); `deriveHealthStatus`/`healthyBooleanFor` in `brain-index-health.ts` (now) | **FIXED — `healthy` is `boolean \| null` where `null` = UNDETERMINED, with `healthStatus: "healthy"\|"unhealthy"\|"undetermined"` always present** and `deriveHealthStatus` the one expression all three readers use (tool result, footer, header line); the descriptor states the tri-state. FIX was committed at `e2a8135f3` with rows left open by the lane that died; this owner proved it and updated the two authorised gates, which still asserted the OLD contract (`typeof healthy === "boolean"`, `=== true` on a clean index — i.e. they asserted the defect and could not go red in the direction that mattered). Both gates now assert the **PAIR**, so neither a permanently-null bug nor the restored `true` fallback can pass | **RED (pre-fix fallback re-planted in the handler): `<wbr>`gate 1 `verify-wire` → exit **1**, `H64e: KNOWN-GAP (42/44)`, FAIL `the tool RESULT carries the three-state health pair` (`healthy=true healthStatus="undetermined"`) + FAIL the `HLTH-001` negative — `validation/tools/bb_health/evidence/hlth001-wire-RED-planted-mutant.log`; gate 2 `verify-coverage-and-partial` → exit **1**, `H64b: KNOWN-GAP (58/62)`, 4 FAILs incl. `a default call reports UNDETERMINED` and `a clean-cheap-path store in history mode declines to certify` — `…/hlth001-coverage-RED-planted-mutant.log`. **GREEN (restored):** gate 1 exit **0** `H64e: VERIFIED (44/44, 7 negatives)`; gate 2 exit **0** `H64b: VERIFIED (62/62, 6 negatives)` — `…/hlth001-{wire,coverage}-GREEN.log`. **CLI exit decision checked:** default call → `healthStatus=undetermined`, exit **0** — correct, the text says `ABSENCE of a verdict, not a pass` and the result carries `null`, so nothing reads as a certified store; the exit decision is `warnings.some(severity==="error")`, so `undetermined` cannot be mistaken for a pass. That same expression is why **`--integrity` prints `health: UNHEALTHY` and still exits 0** — filed as **HLTH-009** | VERIFIED (see `validation/tools/bb_health/evidence/HLTH-001-MEASUREMENT.md`) |
| HLTH-002 | high | A store with **22,565 of 36,985 indexed files gone from disk** still reads `healthy:true` and only warns; deleted-from-disk is a warning, so neither the boolean nor the exit code moves | `{freshness:"complete"}` on the large store; `brain-index-health.ts:222` | OPEN | |
| HLTH-003 | high | `isIncomplete` **contradicts the report's own `derivedStatus`**: it is `indexShortfall !== null`, ignoring the deliberate-skip distinction computed ~250 lines earlier, so a fully explained skip prints "INCOMPLETE" beside "this is not a lost write" | `health-provider.ts:1747` vs `:1532,492`; SampleApp shape reproduced on a fixture | OPEN | |
| HLTH-004 | medium | **Point estimate printed as a number**: `~0 of 36985 estimated` from a 200-file sample beside a census of `97 of 36985`; docs call the same figure "a lower bound". Sampling itself is sound (hash-ranked); the rendering is not | `health-provider.ts:1975-1977`; `docs/BB_HEALTH.md:102`, `freshness.ts:194-239` | OPEN | |
| HLTH-005 | medium | `SYNTAX_ERRORS` is the **one unbounded line** in the default report — 523 paths on a single `warning:`, while stale lists are capped | `health-provider.ts:1411` vs `renderFileList` `:2144` | OPEN | |
| HLTH-006 | low | `indexingErrors` names nothing in text mode; names exist only in JSON | `health-provider.ts:1683` | OPEN | |
| HLTH-007 | low | `sampleSize` bounds are enforced at the validator but **not the handler**: `sampleSize:0` is accepted and answers `0 of 0` | `tool-validation.ts:148-153` vs `createToolHandlers().bb_health({sampleSize:0})` | OPEN | |
| HLTH-008 | low | Descriptor names `integrity.structuralVoids[].producerFailed` as the rule; the handler never reads `structuralVoids` (grep: zero hits) and derives from `verdict` | `descriptor.ts:30` vs `handler.ts` | OPEN | |
| HLTH-009 | high | **The CLI exit code reads a different population than the verdict.** `cmdHealth` ends with `if (report.warnings.some(w => w.severity === "error")) process.exitCode = 1`, but the integrity battery's findings are CHECKS, not warnings. Measured on the live 7,773-file store: `bb health <dir> --integrity` prints **`health: UNHEALTHY`** (63%, 5 errors) while **exiting 0** — `verdict: broken`, `healthStatus: unhealthy`, 5 error-severity checks (Files Missing from Disk, Embedding Coverage, Relationship Phase Outcome, Import Resolution, Index Completeness), **zero error-severity warnings**. A script that gates on the exit code of the tool whose job is "may I trust this index?" is told yes by a call that just printed UNHEALTHY. This is the same class as HLTH-001 — two channels that were never wired to one predicate — one layer up in the CLI | `src/cli/index.ts:1288`; measured `validation/tools/bb_health/evidence/hlth001-exit-probe.json` (`cliWouldExit1:false` beside `verdict:"broken"`, 5 `errorSeverityChecks`) | OPEN | |

### 2.4 · `bb_patterns` — code `PATT`

Handler `src/mcp/tools/bb_patterns/handler.ts` · engine `src/intelligence/patterns/` · docs
`docs/BB_PATTERNS.md` · evidence `validation/tools/bb_patterns/LATENCY.json`

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| PATT-001 | critical | **`limit` does not bound the scan.** The census forces 7 aggregate scans + 4 full-table JS loads before `sort`/`slice`; a 2-row page costs 53–89 s and crosses the 90 s client timeout. **MEASURED ROOT CAUSE (2026-12-08): the defect is NOT a missing index.** Every statement already `SEARCH`es an index — there is no `SCAN brain_relationship` — but none can use `brain_rel_pattern_cover_idx`, whose leading columns are `(project_id, relationship_type)` while the statements group on `target_symbol_id` or filter `target_external`, so each row needs a random heap lookup. Warm profile of one 34.2 s pass: Q2 used+incoming **13,655 ms**, Q3 externals `DISTINCT` **9,844 ms**, Q1 refusal counters **9,244 ms**, Q6 referencedFiles 3-way join **7,514 ms** = 89 % of the scan; plus 262,865 symbol rows loaded to JS (2,648 ms). Naming the covering index and re-shaping the group-by key measures Q1 11,777→**1,416 ms**, Q2 13,655→**2,554 ms**, Q3 9,844→**4,571 ms**, Q6 8,263→**1,773 ms**. Per-candidate probing was tested and REJECTED: 24.8 s for the 20,626 eligible ids, worse than the aggregate it would replace. **2026-12-09: the refusal gate was also folded into the `used` scan** — two reductions over the same rows under the same predicate — which measured 6,172→**3,172 ms** on interleaved medians (4 rounds, round 0 discarded); proved equal first (33,897 used ids both ways, 0 diffs either direction, identical incoming/external sets, 0 refusal diffs). Two leads were tested and REFUTED so nobody repeats them: `r.is_cross_file = 1` as a replacement for the `s`-join in referencedFiles returns **756 extra files** (it accepts rows with no source) and is **7× slower** (2,283→16,079 ms), and a single-pass symbol→file map costs more than the joins it replaces (13.7 s vs 6.4 s) | `orphans.ts:1203-1206`; `validation/tools/bb_patterns/PATT-001-MEASUREMENT.md`; `validation/tools/bb_patterns/raw/patt001-{phase-profile-before.json,plans-before.txt,engine-before.json}`; bench scripts `validation/tools/bb_patterns/work/{profile-patt001,explain-patt001,bench-variants,bench-probe}.mts` | IN PROGRESS | Pre-fix **126.4 s wall / 45.1 s CPU** (`limit:2`, SampleApp). Now **13.9 s default / 14.4 s unbudgeted**, complete census 5,784, byte-identical findings (SHA-256 `a5efe619…` over 11 MB, pre vs post). Still ~3× the 5,000 ms budget on this host (load average 17.9) — **OPEN, and the measured floor is recorded** in `validation/tools/bb_patterns/work/PATT-001-FLOOR.md`: what 5 s needs is a single pass over the usage rows carrying all channels at once, which is blocked on `brain_symbol.file_id` not being a relationship column (loading the 262,865-row symbol→file map costs 7.1 s, which is why it was removed earlier). That is a schema decision, not a lane rewrite. |
| PATT-002 | high | **No time budget anywhere** — no path can return a declared partial census. **FIXED, but two residual defects found (filed as PATT-007):** `timeBudgetMs` is now an engine option, checked between phases, returning `summary.budget{timeBudgetMs,exhausted,phasesCompleted,phasesSkipped}` with `provenance.truncated`/`sampled` and a limitation naming the phases that never ran; the handler wires it with a 20,000 ms default and renders an explicit `[scan-budget: …]` line. **The residual is that the ceiling does not bound the WORK: a 1,500 ms budget returned after 24.5 s**, and the skipped-suppression path INFLATED the census from 5,784 to 22,845 (a wrong number, not a short one) | `orphans.ts:374-418,1351-1382,1424-1429`; `handler.ts:68,105-118,345,388,452-461`; `validation/tools/bb_patterns/work/patt002-budget-check.mts` | FIXED | Budget fires and declares partiality — `[scan-budget: PARTIAL — the 1500 ms ceiling fired … Ran: none. Did NOT run: refusalCounters, usageChannels, nameChannel, fileCoverage, …]`; `timeBudgetMs:0` → `[scan-budget: complete — no clock bound was requested]`. The 24.5 s overrun and census inflation are carried by **PATT-007**. **Fabrication guard, measured before it was added:** a skipped CLEARING channel does not merely reduce coverage, it invents candidates — when `fileCoverage`/`referencedFiles` were skipped the file-candidate count went **1,940 → 2,242** (302 fabricated), because every file whose consumer lived in the skipped channel reads as unreferenced. The candidate loops now do not run at all unless every clearing channel completed, and the report carries `candidatesAttempted` plus `clearingChannelsMissing`, so a partial answer states that NO candidate set was produced instead of printing a wrong one. **Default ceiling corrected 20,000 ms → 60,000 ms** after a 20,000 ms default produced `[scan: 0 orphan candidate(s) AT LEAST]` on ordinary calls whose honest cost is 12.8–18.2 s: a ceiling that fires on a normal call converts a complete census into a stated sample, which is the failure mode it was meant to prevent |
| PATT-003 | high | **Doc states a passing number its own evidence file calls a failure**: docs say "p50 3,504 / p95 3,506 ms — inside the 5,000 ms budget"; `LATENCY.json` T2 says `FAIL: 33.7 s process CPU against a 5,000 ms budget`. **FURTHER: the quoted 3,504 ms appears in NO artifact.** `T2-BASELINE.json` `results[bb_patterns]` reads **p50 2,771 / p95 2,786**; `LATENCY.json.leadBaseline` reads 3,504 only because that block was hand-copied from the doc. All "passing" rows were also measured on a **different index** (3,885,883,392 B / 6,452 files) than the page describes, and the live reference index is now 2,543,947,776 B / 7,773 files / 938,554 relationships | `docs/BB_PATTERNS.md:200-206` vs `validation/tools/bb_patterns/LATENCY.json`; `validation/release/T2-BASELINE.json` `results[]`; `validation/tools/bb_patterns/raw/patt003-t2-phase-profile-2026-12-08.json` | **FIXED** — the section is rewritten as "T2 is NOT inside the budget — the measured truth", quoting `LATENCY.json`'s own `FAIL`/85,240 ms/33,730 ms row, naming the two contradictory artifacts and the index-identity mismatch, and publishing this lane's measured 22,965 ms `limit:2` figure with the 28.5 s warm statement profile | Doc now states the measured failure and cites the artifact that proves it; the stale "3,504 inside budget" sentence is gone (`grep -n "3,504" docs/BB_PATTERNS.md` → no match). **VERIFIED by** the gate added in PATT-004, which asserts the doc's T2 verdict agrees with `LATENCY.json`'s — shown RED on the planted old sentence |
| PATT-004 | high | **Every gate is blind to scale**: all fixtures are 5–13 symbols, so an O(rows×7) scan is instant and the gates are green by construction. **FIXED:** `script/m13/verify-patterns-scale.ts` generates a production-shaped fixture (160 modules / 1,600 callables / **960 orphan candidates**), indexes it under its own `BB_DATA_DIR`, and asserts the properties the old gates could not see: the `limit:500`/`limit:2` cost RATIO (machine-independent, so it does not encode this host's speed), a census that must not move with the page size, a small ceiling that must return early AND declare that no candidate set was produced, a ceiling of 0 that must not read as partial, and three out-of-range refusals | `script/m13/verify-patterns-orphans.ts:95` (5-file fixtures, unchanged); new gate `script/m13/verify-patterns-scale.ts` | **FIXED** | Green: `P4: VERIFIED (10/10 passed, 6 negatives)`, exit 0. **Shown RED on two planted mutants before green:** ceiling ignored (`timeBudgetMs = 0`) → **exit 1**, P4d+P4e FAIL; census follows the page (`candidatesTotal: page.length`) → **exit 1**, P4a+P4c FAIL. The gate counts negatives through `harness.negative()` rather than tagging the label by hand, because the first draft printed `[negative: …]` inside a check name while the summary read `0 negatives` — the same accounting lie the gate exists to catch |
| PATT-005 | medium | `partialParseFiles` runs a per-call `SCAN` + correlated `EXISTS` over all files — a second full `brain_file` pass after the engine's own. **FIXED:** `parseCompleteness` also ran FOUR passes, one of them a correlated `EXISTS` probe over the symbol table per file; all four are reductions over the same file rows so they are now ONE aggregate (`SUM(CASE …)` per signal), with the correlated `EXISTS` evaluated once per file instead of twice | `handler.ts:238-257` (then) / the single aggregate (now); measured 2.94 s → **0.654 s** on the 5,711-file index | FIXED | Numbers identical between the shapes on the reference index: `totalFiles 5710, syntaxErrorFiles 251, extentsBeyondLineCount 0, incompleteFiles 251` from both the four-pass and the one-pass form |
| PATT-007 | high | **`timeBudgetMs` does not bound work — it only stops starting new phases.** A 1,500 ms budget returned after **11.99 s** (8× over). The declaration is honest (`UNSCANNED — NO candidate set was produced`) and the census is NOT inflated in the current tree, but a caller who sets a budget to bound a tool call is still blocked for 8× that. The clock is checked BETWEEN phases and never inside one, which is the same limitation `bb_graph`'s `timeBudgetMs` documents | **Lead-verified 2026-12-09:** `bb_patterns --args '{"scope":"orphaned","limit":2,"timeBudgetMs":1500}'` → **11.99 s wall**, headline `UNSCANNED`, `census is a SAMPLE … Ran: none`; baseline with no budget = `5784 found`. The earlier census-inflation (5,784→22,845) reported by the previous owner is **no longer reproducible** — the correctness guard now prevents it | OPEN | |
| PATT-00
| PATT-008 | high | **The `REFUSED EVIDENCE` disclosure is unreachable and the doc promises it anyway.** `orphans.ts:1442` skips every symbol that has refused usage rows (`if (rejectedFor.has(sym.id)) { suppressed.usageUnresolved++; continue }`), so the value passed as `rejected` at `:1448` is ALWAYS `undefined` and the `REFUSED EVIDENCE` evidence entry and the "N row(s) … were excluded as unverified" limitation can never fire. `docs/BB_PATTERNS.md:86` states the opposite — "a candidate whose rows were refused carries a `REFUSED EVIDENCE` entry in its engine-report evidence naming the reasons". Found by `script/m64/verify-patterns-evidence-gate.ts` G6/G6b, which have been red since the suppression landed and were read as a fixture problem | `orphans.ts:1442,1448`; `docs/BB_PATTERNS.md:86`; gate `script/m64/verify-patterns-evidence-gate.ts` G6, G6b, G13 | **Doc arm FIXED** — `docs/BB_PATTERNS.md` now states the rule in force (a symbol with refused rows is suppressed as `usageUnresolved` and counted, never published with a caveat) instead of promising a disclosure the engine cannot emit. **Dead-code arm FIXED** — the `rejected` field is removed from the candidate record and from `buildSymbolFinding`, so the unreachable branch cannot be re-wired by mistake. `rejectedFor` itself is kept: the suppression test is what it is for, and the per-symbol row/reason detail it also accumulated is now declared as written-but-unread rather than left looking load-bearing | **VERIFIED** — the doc/gate disagreement is gone: `script/m64/verify-patterns-evidence-gate.ts` G6/G6b/G13 assert the suppression rule and pass 45/45, `script/m64/verify-gate-selftest.ts` proves that gate still goes red on all 8 mutations (`M64.P2: PASS (8/8)`), and the `REFUSED EVIDENCE` claim no longer appears anywhere in `docs/BB_PATTERNS.md` |
| PATT-009 | medium | **`dist/` is one build behind `src/` for this tool**, so the schema a real MCP client is served advertises `timeBudgetMs` default **20000** while the source says **60000** (the value raised after a 20,000 ms default was measured firing on ordinary calls — PATT-002). Not a source defect: `dist/` is the integration artifact and rebuilding it on a tree another lane is editing is out of this lane's scope. But it means a client served over stdio right now still carries the too-tight default | `dist/chunk-BDTZPJ6C.js` contains `timeBudgetMs: 2e4`; `src/mcp/tools/bb_patterns/descriptor.ts:78` says `default: 60000`; `src/mcp/tools/bb_patterns/handler.ts:75` says `60_000`. Measured over the real stdio door by `validation/tools/bb_patterns/work/mcp-door.mts` | OPEN | **NOT FIXABLE IN THIS LANE** — needs `npm run build` at integration. The door test asserts the advertised value against `src/` and names a mismatch `STALE dist/`, so it cannot pass silently |
6 | low | Loads all 262,865 symbol rows into JS for ambiguity, but ambiguity is consumed over a 58,723-row set | `orphans.ts:807` vs `:648-654` | OPEN | |

### 2.5 · `bb_security` — code `SEC`

Handler `src/mcp/tools/bb_security/handler.ts` · docs `docs/BB_SECURITY.md` · evidence
`validation/tools/bb_security/` (6.7 MB, the largest)

**Smoke pass:** correctly declares itself lexical token co-occurrence, not data flow and not a
vulnerability finding; names the 39 lead-tier vs 14 unsupported analyzers; refuses nothing it
should accept. **Deep review not yet run.**

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| SEC-001 | — | Sweep obligation: verify the "unsupported languages are NOT scanned" claim against each language it lists, and that `limit`/`offset`/`history`/`recordRun` behave as declared | unmeasured | INVESTIGATE | |
| SEC-002 | — | Sweep obligation: the 6.7 MB of evidence is the largest of any tool — confirm it is evidence and not a fixture dump, and that a gate reads it | unmeasured | INVESTIGATE | |

### 2.6 · `bb_visualize` — code `VIZ`

Handler `src/mcp/tools/bb_visualize/handler.ts` · engine
`src/intelligence/visualization/visualization-engine.ts` · docs `docs/BB_VISUALIZE.md`

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| VIZ-001 | high | **`originalNodes`/`originalLinks` are a function of `maxNodes`**, not "what reached the projection": the projection is built from `fetchLimit = offset + maxNodes*2` and the counts are read off that window | `visualization-engine.ts:540,752,754`; `originalNodes` = 6/18/94/392/784 for `maxNodes` 3/10/50/200/400 | OPEN | |
| VIZ-002 | high | **Page order is unstable**: `maxNodes` changes which nodes survive, so `offset` does not walk one order — page k+1 need not continue page k | `:540`, `:754`; `offset:120,maxNodes:10` vs `maxNodes:20` diverge at index 4 | OPEN | |
| VIZ-003 | high | **Paging loses rows**: `moreRowsExist` is gated on the *fetch* being full, so the answer declares `nextOffset:null` ("last page") while a later offset still returns nodes | `:850,856`; `offset:15` → "last page", `offset:20` → 2 more nodes | OPEN | |
| VIZ-004 | medium | After the byte-budget cut the summary and `considered` describe a payload that was **not delivered** — `returnedNodes:200` vs `data.nodes.length:88`, and the cursor then skips the undelivered 112 | `handler.ts:219` (`boundedResult` with no `onTruncate`) | OPEN | |
| VIZ-005 | low | Page numbering is arithmetic, not measured (`Math.floor(offset/maxNodes)+1`) | `:906` | OPEN | |
| VIZ-006 | medium | `totalNodesAvailable` **ignores the noise filter and exclusions**, so it is not "what the scope and filters match" — 262,865 in every project call | `:795` → `countAvailableSymbols` `:434-481`; `excludePatterns` cut `originalNodes` to 7 while the total stayed 262,865 | OPEN | |
| VIZ-007 | — | Confirmed clean: read-only (db+WAL sha256 identical), `[INFO]` on stderr only, HTML fully self-contained (0 external refs), absent targets declared with `absenceNote` | — | WONTFIX | n/a — don't re-litigate |

### 2.7 · `bb_migrate` — code `MIG`

Handler `src/mcp/tools/bb_migrate/handler.ts` · engine `src/intelligence/migration/` · docs
`docs/BB_MIGRATE.md`

**Smoke pass:** an unknown target language is refused **honestly** (`unsupported-target`,
`NO PLANS WERE PRODUCED`, exit 0) — verified, not a defect. Effort methodology is labelled
uncalibrated. **Deep review not yet run.**

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| MIG-001 | — | Sweep obligation: verify the effort figures against the charged-edge counts, and that `paths`/`symbolIds`/`symbolNames` union rather than replace (the descriptor claims union) | unmeasured | INVESTIGATE | |
| MIG-002 | — | Sweep obligation: an ambiguous symbol name must be refused with candidate ids, never silently resolved to one copy | unmeasured | INVESTIGATE | |

### 2.8 · `bb_analyze` — code `ANLZ`

Handler `src/mcp/tools/bb_analyze/handler.ts` · descriptor `descriptor.ts` · docs
`docs/BB_ANALYZE.md`, `docs/BB_TEST_INTEL.md`, `docs/BB_TEST_QUALITY.md`

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| ANLZ-001 | medium | **The shipped example cannot run**: the descriptor and the generated docs advertise `{"mode":"impact","target":"handleRequest","limit":50}` and the tool refuses it. The descriptor contradicts its own prose in the same file | `descriptor.ts:37`; `bb tool bb_analyze --args '{"mode":"impact","target":"dispose","limit":50}'` → *"limit does not apply to this mode"* | OPEN | |
| ANLZ-002 | medium | **Callers depth is hardcoded 3 and undeclared**, while `bb_graph` defaults to 5 — same engine, same index, different answers (195 vs 238 for `dispose`) | `handler.ts:230`; no `maxDepth` in schema or `defaults`; `bb_graph` `descriptor.ts:82` → 5 | OPEN | |
| ANLZ-003 | medium | Scoped `test_quality` answers `totalFiles:0` and **never echoes the scope** — indistinguishable from a project with no tests | `{"mode":"test_quality","filePath":"lib/bloc","limit":3}`; `dependencies` echoes `summary.scope`, this does not | OPEN | |
| ANLZ-004 | low | Dead `getAnalysisHistory`/`executeAnalysis` import; docs correctly say this tool reads no history, so the import is stale and misleads a reader | `handler.ts:33`; `docs/BB_ANALYSIS_HISTORY.md:29`; masked by `noUnusedLocals:false` | OPEN | |
| ANLZ-005 | low | Unreachable `args.includeTests` read — not in `allowed` or the schema, so validation rejects it first; the engine can never be told to include tests | `handler.ts:376` vs `:58` | OPEN | |
| ANLZ-006 | low | `test_impact`'s not-found answer **omits keys the found answer always carries** (`unvalidatedLinks`, `unvalidatedByReason`), breaking the handler's own "key set must not change with the result" rule | `test-intel.ts:1007` vs `handler.ts:250` | OPEN | |
| ANLZ-007 | — | Confirmed **not** defects: `stats` is exactly accurate (5710/262865/980916, matches sqlite and `bb stats`); callers agree with `bb_graph` **at the same depth**; `avgComplexity` 1.227 is real but diluted (function/method-only avg 3.43, max 483); test-link validation is real (3748 `cross-package-unreachable`) | — | WONTFIX | n/a — recorded so nobody "fixes" a true number |

### 2.9 · `bb_doc` — code `DOC`

Handler `src/mcp/tools/bb_doc/handler.ts` · docs `docs/BB_DOC.md`, `docs/BB_DOC_REFERENCE.md`

**Smoke pass:** all 7 modes (`symbol`, `file`, `module`, `feature`, `api`, `project`, `coverage`)
return cited, bounded documents with a freshness block and an honest "no indexed evidence for
Tests". **Deep review not yet run.**

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| DOC-001 | — | Sweep obligation: every citation must resolve to a real `file:line`, and `maxTokens` must be enforced on the payload the caller receives (the contract claims `estimatedTokens*4 >= sent`) | unmeasured | INVESTIGATE | |
| DOC-002 | — | Sweep obligation: a `module` target matching no indexed file must be **refused by name**, not answered with project-wide facts | unmeasured | INVESTIGATE | |

### 2.10 · `bb_edit` — code `EDIT`

Handler `src/mcp/tools/bb_edit/handler.ts` · engine `src/intelligence/edit/`,
`src/ast/brain-surgical-patcher.ts` · docs `docs/BB_EDIT.md`

**Smoke pass (verified by the Lead):** `dryRun` writes nothing (md5 unchanged); the enemy cases
all refuse correctly — nonexistent symbol, invalid `newName`, and a batch naming the same file
twice each return a named error with `refusedBeforeWriting:true`; a real `update` lands and
auto-reindexes. A prior campaign recorded this lane as first-finished. **Re-review required
because the shared helpers under it changed (§3 SYS-006).**

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| EDIT-001 | — | Re-review obligation: re-run the lane's 20 gates + 7 probes against the current tree, since `src/ast/` changed after the lane closed | unmeasured | INVESTIGATE | |
| EDIT-002 | — | Re-review obligation: confirm the AST-only pruning rule still holds — every non-TS/JS language must be byte-identical and DECLARED skipped, never regex-pruned | unmeasured | INVESTIGATE | |

### 2.11 · `bb_index` — code `IDX`

Handler `src/mcp/tools/bb_index/handler.ts` · docs `docs/indexing/**`

**Smoke pass (verified by the Lead):** refuses a missing `path`, an out-of-project path (`no such
path`), and `mode:post` on a file, each with a named reason; a no-op dir reindex reports
`outcome:"no-op"` with the reason. **Deep review not yet run.**

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| IDX-001 | — | Sweep obligation: a symlink inside the project pointing out of it must be refused, and `path` must resolve through realpath on both sides | unmeasured | INVESTIGATE | |
| IDX-002 | — | Sweep obligation: `skipped` vs `unchanged` vs `declined` must be counted separately and never summed into "missing" | unmeasured | INVESTIGATE | |

### 2.12 · `bb_graph` — code `GRPH`

Handler `src/mcp/tools/bb_graph/handler.ts` · engine `src/intelligence/graph/graph-engine.ts` ·
docs `docs/BB_GRAPH.md`, `docs/GRAPH_ENGINE.md`

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| GRPH-001 | high | **False truncation**: `caller-depth-cap-reached` fires whenever any unvisited child exists at the boundary — implied by the cap being in force — so an answer with nothing cut declares itself truncated. `_processPayment` has **3** stored incoming rows and answers `truncated:true` | `graph-engine.ts:1256-1262`; `_onSubmit` returns 25 callers at both `maxDepth:2` and `:3`, `truncated:true` both times | **FIXED — the fact was moved, not the sentence (§0.8b).** The cap branch is reached ONLY at `depth = maxDepth - 1`, so every child it declines to expand sits at `maxDepth` — OUTSIDE the depth asked for. The walk therefore withholds **nothing** in scope, so `truncated` was false on a complete answer. The condition is real and is **published in the channel that means it**: `summary.depthCapped` (a property of the QUESTION, exactly like `filterNarrowed`) beside `maxDepth`/`maxDepthReached` in all three summary shapes, while `truncated`/`truncationReasons` keep one meaning — "a declared bound withheld evidence inside the requested scope". Both arms changed (callers + callees). Nothing was deleted: `depthCapped: true` still says "the store continues past the cap, raise maxDepth". `graph-engine.ts:1288-1306` / `:1515-1532`; type `contracts.ts:492-503` | **RED (planted pre-fix mutant — the campaign's accepted method, and it re-applies deterministically):** `python3 validation/tools/bb_graph/audit/apply-mutant.py apply` restores the shipped `noteReason(...)` calls, then `work-grph001-red.ts` → exit **1**, `contradicting:1, verdict:RED` (`audit/grph001-RED-mutant.json`); the GATE also goes red → `GRAPH: 2 FAILURES`, exit **1**, both new assertions reporting `truncated=true reasons=["callee-depth-cap-reached"]`. **GREEN (fix restored, md5 `a6970d3…`):** same prover → exit **0**, `contradicting:0, verdict:GREEN`: `_onSubmit` **25** callers at `maxDepth:2` **and** `:3` with `truncated:false` on both and `depthCappedPublished:true`; `_processPayment` 2→41 callers across `maxDepth:1`/`:2`, `truncated:false`, `depthCapped:true` (`audit/grph001-GREEN-after.json`, pre-fix `audit/grph001-RED-before.json`). **Mirror case still truncates** (the fix is not "false everywhere"): `maxEdges:1` → `truncated:true, reasons=["total-edge-limit"]`. **Gate defect fixed as part of this row** (§0.2 #4): `script/verify-graph.ts:261` asserted `truncated=false` on ONE depth of ONE small symbol and never ran `maxDepth:1` — the gap that let this ship. The gate now proves its fixture is deeper than `maxDepth:1` (not vacuous), that an exhausted walk declares no truncation, that the cap publishes `depthCapped` and NOT a truncation, and the `maxEdges:1` mirror. `GRAPH: PASS` (34 ok), exit **0**; `npx tsc --noEmit` exit **0**. Docs corrected in all three reader-visible surfaces (`docs/tools/bb_graph.md`, `script/tool-docs/curation/bb_graph.ts`, regenerated page) | VERIFIED |
| GRPH-002 | medium | **Unknown `relationshipTypes` accepted and echoed as searched**, so an empty answer reads as "no such edges" instead of "that kind does not exist" | `graph-engine.ts:840`; `{"relationshipTypes":["knex"]}` → `totalCallers:0, filterReason:"relationshipTypes:knex"` | OPEN | |
| GRPH-003 | low | Depth numbering (`root = 0`, deepest = `maxDepth-1`) is stated only in `bb_impact`'s doc, not this tool's | `docs/tools/bb_impact.md:84` vs `docs/tools/bb_graph.md:102` | OPEN | |
| GRPH-004 | low | No qualified-name resolution (`Class.method` → not found); `qualified_name` is indexed and unused | `:1597-1700,1644-1646` | OPEN | |
| GRPH-007 | **critical** | **SILENT DISAMBIGUATION — `bb_graph` picks ONE of N same-named symbols and answers as if it were the whole set.** `{"symbol":"dispose"}` resolves to `_dev/m95_3000_visual_matrix.dart:dispose:167` and reports `totalCallers: 54`, with **no indication anywhere in the summary that 222 symbols share that name**. The index holds **323** `calls` rows targeting some `dispose`; grep finds **634** `.dispose()` call sites. The reader is told "54 callers" — a 6x undercount presented as a fact. **`bb_impact` gets this RIGHT on the same index**: `data.rootMatch = {"requested":"dispose","via":"exact","nameMatches":222}`. So the campaign's own tools disagree about whether ambiguity must be declared, and the graph is the one that hides it. This is the single most damaging answer-quality defect found so far: an agent asking "what breaks if I change dispose" gets 54 of 323 dependents with no warning | **Lead-measured 2026-12-09 (SampleApp):** `SELECT COUNT(*) FROM brain_symbol WHERE name='dispose'` → **222**; `bb_graph dispose` → `_dev/m95_3000_visual_matrix.dart:dispose:167`, `totalCallers: 54`, and `summary` contains **no** `rootMatch`/`candidates`/`ambiguous` key (46 keys checked); `bb_impact dispose` → `nameMatches: 222`. Ambiguity is systemic: **12,909 duplicated names covering 227,257 symbols**, of which **2,412 names have >10 copies** | OPEN | |
| GRPH-006 | medium | **RETITLED 2026-12-09 — my original claim was WRONG and is corrected here rather than deleted.** What I filed: "`evidenceTier` is null on every row and absent from the engine, so the promised tier is empty." That reading was wrong: `bb_graph` emits the tier under the field name **`tier`** (not `evidenceTier`), and it is fully populated — `dispose` callers → `usage_contextual: 53, structural: 1`; `_handleDeepLink` → `inferred: 1, structural: 1`. My `grep -n evidenceTier` searched the wrong identifier and found nothing, and I reported the absence as a defect without checking whether the CONCEPT was present. The real, smaller defect: the tier is **carried straight from the stored `evidence_class` column** and never derived — `brain_relationship.evidence_class` holds `usage_contextual` 517,319 · **EMPTY 286,541** · `structural` 124,541 · `import_based` 25,740 · `inferred` 21,040 · `reference_qualified` 5,702 — so **286,541 edges (29%) have no evidence class at all**, and a row whose class is empty has no tier. The shared ladder in `src/lsp/evidence_tier.ts` (`classifyTier`/`mechanismTier`) is not consulted by the graph at all | **Lead-measured 2026-12-09:** `tier` present and populated (counts above); `SELECT evidence_class, COUNT(*) FROM brain_relationship GROUP BY 1` → 286,541 rows with an EMPTY class; `grep -n evidence_tier src/intelligence/graph/graph-engine.ts` → no import. The fix is to derive a tier through the ONE existing ladder where the stored class is empty, never to add a second rule | OPEN | |
| GRPH-007 | critical | **A name that matches N stored symbols answers as ONE of them and says nothing** — `bb_graph` resolved `dispose` to 1 of **222** stored `dispose` symbols on the SampleApp index and reported `totalCallers: 242` (the store held 930 incoming rows of the searched kinds across the copies) with **no field anywhere** declaring the scope, while `bb_impact` on the same index published `nameMatches: 222` and `bb_doc` said "union of 199 indexed symbols: their claims are not interchangeable". The tool most trusted for "who calls this" was the one that hid its scope. Scale: **12,909 duplicated names covering 227,257 symbols** on that index, 2,412 names with >10 copies | **Lead-filed 2026-12-09** (SYS-010): `{"symbol":"dispose"}` → `totalCallers: 54` with 46 summary keys and no `rootMatch`/`candidates`/`ambiguous`; `SELECT COUNT(*) WHERE name='dispose'` → 222; 397 `calls` rows target some `dispose`; `rg '\.dispose\('` → 634 sites | **FIXED — the scope is declared, the aggregation rule is named, and the copies are COUNTED (never unioned).** Three fields, in `bb_impact`'s vocabulary rather than a second one: `summary.rootMatch {requested, via, nameMatches, picked{id,name,file,line}, disambiguatedBy}` (same shape `bb_impact` publishes under the same name), `summary.scope {aggregation: "single-copy", ambiguousCrossCopies}`, `summary.crossCopy {nameMatches, copiesMeasured, copiesMeasuredCapped, callersAcrossCopies, pickedCallers, pickedRank}`. **Policy: (a) — the picked copy is reported and the ambiguity is declared loudly; the edge sets are NEVER unioned across same-named symbols, because separately-declared symbols in different files are not one dependent set and summing them would present a symbol that does not exist.** `file` names a specific copy (`disambiguatedBy: "file"`). Cost: two queries per answer (one indexed equality + one bounded GROUP BY over the same searched kinds), measured **+10–40 ms** on a 3.4 GB index — `dispose` 222/222 copies measured in 9.0 ms aggregate. A name past the 500-copy bound (measured: `title`, 7,839 copies) declares `copiesMeasuredCapped: true` so its totals read as FLOORS. The provenance `unknowns` repeats the ambiguity for agents that read only that channel. `contracts.ts:458-527` (`GraphRootMatch`), `graph-engine.ts` (`countRootDeclarations`, `countCrossCopyRows`, `graphTraversal`), `handler.ts:216-240,308-330` | **RED (planted pre-fix mutant, deterministic, re-applies):** `python3 validation/tools/bb_graph/audit/apply-mutant-grph007.py apply` suppresses the declaration, then `work-grph007.ts` → exit **1**, `contradicting:6` (`audit/grph007-RED-mutant.log`); the GATE also goes red → `GRAPH: 3 FAILURES`, exit **1**. **GREEN (fix restored):** same prover → exit **0**, **13/13 ok**, `contradicting:0` (`audit/grph007-GREEN-after.log`): `dispose` → `nameMatches:222, copiesMeasured:222, callersAcrossCopies:930, pickedCallers:55, pickedRank:1`; `file:"_dev/m95_3001_attachment_visual_matrix.dart"` → resolves to that copy with `disambiguatedBy:"file"` and still `nameMatches:222`; a UNIQUE name (`#adminIdentity`) → `nameMatches:1, ambiguousCrossCopies:false, disambiguatedBy:null` (the declaration does not cry wolf). **GATE:** `BB_DATA_DIR=validation/tools/bb_graph/bbdata bun run script/verify-graph.ts` → `GRAPH: PASS` (40 ok, **6 new GRPH-007 assertions**), exit **0**; mutant → exit **1**. **REAL MCP stdio door** (`npx tsx src/cli/index.ts mcp`, tools/call): publishes `rootMatch{nameMatches:47,...}` + `scope.aggregation:"single-copy"` + `crossCopy` on bb's own 322k-symbol index. `npx tsc --noEmit` exit **0**; `verify-tool-docs --only bb_graph` → `TOOL DOCS: PASS`. Latency: `audit/lat-grph007.ts` — `dispose` 183 ms / `title` 253 ms / unique name 14.8 ms median | VERIFIED |
| GRPH-005 | — | Confirmed **not** defects: `maxDepthReached:0` is correct (root = depth 0); `edgeLimit` works (`instance` 5/50/500 → 5/50/500); `callersIfUncapped` is emitted (1039); no mutation; `direction` really skips the other walk | — | WONTFIX | n/a — don't re-open |

### 2.13 · `bb_impact` — code `IMP`

Handler `src/mcp/tools/bb_impact/handler.ts` · engine `src/lsp/impact.ts` ·
`src/intelligence/analysis/impact.ts` · docs `docs/BB_IMPACT.md`

**Smoke pass (Lead verified — this one is a model of the contract):** a zero result is **declared**,
not implied: `absenceDeclaration: {declaredAbsent:true, reason:"excluded-by-relationship-filter"}`
with the count of the 3 rows it did not count. `data.rule` names the relationship types actually
searched. `limit`/`file` follow the LSP twin. **Deep review not yet run.**

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| IMP-001 | — | Sweep obligation: verify the byte budget and the time ceilings (`totalTimeCeilingMs` 2965 / `walkTimeCeilingMs` 1500) are enforced, and that `timeBudgetExhausted` appears when they fire | unmeasured | INVESTIGATE | |
| IMP-002 | — | Sweep obligation: confirm `file` disambiguation refuses a hint naming another copy rather than relabelling to it | unmeasured | INVESTIGATE | |

### 2.14 · `bb_cross_language` — code `XLNG` — **LANE CLOSED 2026-12-09**

All eight rows VERIFIED. Gate `validation/tools/bb_cross_language/verify-cross-language.ts` →
`VERIFIED (48/48 passed, 8/8 mutants caught)`, exit 0. MCP door: `MCP VERIFY: ALL PASS`.
Lead-verified independently: an evidenced `import-path` row now answers `factCount:1` with
`tier:import_based, candidate:false`; the resolver folds case (`SETUPSTRIPEROUTES` →
`setupStripeRoutes`) and resolves owned members (`indexes.indexes[0]` → `indexes[0]`); one call
fell from **91–120 s to 19.4 s**.

Handler `src/mcp/tools/bb_cross_language/handler.ts` · engine
`src/lsp/cross_language_hover.ts`, `src/lsp/evidence_tier.ts` · docs
`docs/BB_CROSS_LANGUAGE.md`

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| XLNG-001 | critical | **An evidenced row is hidden as a "spelling collision"**: the fact filter reads the call site from `metadata.line`, which this indexer never writes (it writes `line_number`), so an `import-path` row is dropped and reported `factCount:0` | `cross_language_hover.ts:587-592`, `evidence_tier.ts:254-264`; flagged rows **4**, with `metadata.line` **0** | **Lead-verified 2026-12-09:** `_test_query_router_integration` → `storedRowCount:1, factCount:1`, `tier=import_based, candidate=False, bridge=import-path, bridgeMechanism=import-path` on a stored row whose `bindingBasis` is the stale `name-only`. Two derivations now agree. | VERIFIED |
| XLNG-002 | critical | **Exact-name-only resolver** — no qualified name, no case fold, no containment ladder. Three tools, three resolvers; this is the weakest. **FIXED:** the handler now calls the engine's own `resolveCrossLanguageName` ladder (exact → case-folded → qualified → member-of-owned → containment) instead of keeping a second, exact-only existence query. The RESOLVED spelling is what every downstream query keys on, and the payload publishes `resolvedName` + `resolution {match, approximate, candidates, otherNames}` so a near-miss can never read as an exact hit. Free-text notes say `'<resolved>' (asked as '<asked>')` rather than naming a symbol the facts are not about | `handler.ts:196-238`; `cross_language_hover.ts:821-948` (ladder, already existed and was never called); `Class.method` and wrong-case both "not found" while `bb_search` resolves them | **RED:** `BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/xlng002-resolver.ts` → exit **1**, **6/12**; `SETUPSTRIPEROUTES` → `not found — declared error`, `indexes.indexes[0]` → `not found` (`audit/xlng002-RED-before.txt`). **GREEN:** same command → exit **0**, **12/12**; `SETUPSTRIPEROUTES` → `resolvedName=setupStripeRoutes match=case-folded approximate=true`; `indexes.indexes[0]` → `resolvedName=indexes[0] match=member-of-owned`; a genuinely absent name still refuses and now names **all five accepted forms**; exact hits still report `match: "exact"`. Lane gate `verify-cross-language.ts` **48/48, 8/8 mutants**; `npx tsc --noEmit` exit **0** | VERIFIED |
| XLNG-003 | high | **Unusable at scale**: 91–120 s per call because a project-wide scan of 980,916 relationship rows runs on every call. **FIXED:** the per-symbol statement in `boundaryGapDeclaration` is now index-backed — it resolves the name to its copy ids first (`brain_sym_proj_name_idx`) and seeks the two directions separately (`brain_rel_source_idx` / `brain_rel_target_cross_idx`) with `UNION` so a self-edge is still counted once. `EXPLAIN QUERY PLAN` no longer starts with `SCAN r`. Row-set equality is asserted on a NON-ZERO answer (`AnalyticsDashboard`: 9 = 9) and on `main`/`ViewsChart`/an absent name, so a fast-but-wrong rewrite fails the gate | `handler.ts:76-135` (`boundaryGapDeclaration`, +48/−9); measured `run_probe` 120.12 s, `_val` 91.35 s pre-fix | **RED:** pre-fix plan `SCAN r` first (bound params, reference store); raw statement 43.4 s on `main` (82,203 source rows) and **49.5 s** on a name with *no* rows — a full scan to answer "0"; end-to-end handler `ms=6716` (`AnalyticsDashboard`), `ms=9313` (`main`), `ms=7348` (`build`); gate run against the pre-fix statement → exit **1**, `the symbol-scoped statement is not in handler.ts` (`audit/xlng003-RED-before.txt`). **GREEN:** `BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/xlng003-latency.ts` → exit **0**, **15/15**, `XLNG-003: GREEN`; statement **gross 4656.8 ms → 2.1 ms** on the same question (measured in-gate), end-to-end handler **3406–4421 ms**; plan now `SEARCH brain_symbol USING INDEX brain_sym_proj_name_type_idx … brain_rel_source_idx … brain_rel_target_cross_idx`, no `SCAN r`; equality `9=9`, `0=0` on three more names; `npx tsc --noEmit` exit **0** (with a concurrent lane's unrelated WIP excluded) | VERIFIED |
| XLNG-004 | high | **"Not found" is not honest**: "no such symbol" and "your name form is not accepted" are byte-identical, in a message that boasts "declared error, not an empty set". **FIXED** by the XLNG-002 fix: a name that misses is now distinguishable from a name form the tool does not accept, because the ladder TRIES the accepted forms and the refusal **names them** — exact bare name, any case, a stored qualified name (`Owner.member` / `module.Symbol`), `Owner.member` through a stored ownership edge, and containment. A refusal is now reached only after all five were attempted | `handler.ts:206-213`; compare `zzzNoSuchSymbolXyzQqq99` (refused, all five forms named) with `SETUPSTRIPEROUTES` / `indexes.indexes[0]` (both now resolve, so they are no longer misreported as absent) | **RED:** pre-fix, `SETUPSTRIPEROUTES` and `indexes.indexes[0]` returned the *same* `not found` sentence as `zzzNoSuchSymbolXyzQqq99` — captured in `audit/xlng002-RED-before.txt` (checks R2/R5 fail on exactly that identity). **GREEN:** `xlng002-resolver.ts` checks R7 (absent name still refuses) + R2/R5 (name forms resolve) → exit **0**, 12/12; the refusal text now enumerates the five accepted forms (`audit/xlng004-accepted-forms.txt`) | VERIFIED |
| XLNG-005 | medium | `availability.projectFlaggedEdges` is **not reconciled** with the store, so one answer can say 4 flagged edges beside `storedRowCount:1`. **FIXED:** the field now reports the **store's own count** (`COUNT(*) … is_cross_language = 1`), and the phase record's claim rides beside it as `phaseRecordFlaggedEdges` with `phaseRecordDisagrees` + a `reconciliation` sentence. The store is the authority because that is what the facts are drawn from; the record describes an earlier or different run | `handler.ts:286-320`; phase meta cached in `brain_project_meta` | **RED:** seeded store holding ONE flagged row with a phase record claiming **4** → `reported=4 store=1` (check A7), `phaseRecordFlaggedEdges=undefined` — `audit/xlng005-006-RED-before.txt`, exit **1**, 3/9. **GREEN:** same command → exit **0**, **9/9**; reported count is the store's `1`, `phaseRecordFlaggedEdges: 4` and `phaseRecordDisagrees: true` name the disagreement. On the real store the two agree (`4`/`4`, `phaseRecordDisagrees: false`) and the answer says so | VERIFIED |
| XLNG-006 | medium | **Reads observe a store mutating underneath them** with no staleness/consistency declaration (flagged rows observed swinging 4→1→4). **FIXED:** the answer now carries a `consistency` block that declares what the read IS (`readTransaction`: one connection, no write of this tool's own between the counts) and **when** the counts describe the store (`observedStoreWriteAt` = the store's own `MAX(time_updated)` over flagged rows, ISO in the note), plus the statement that a concurrent indexer may have moved it since | two read-only sqlite reads ~9 min apart; `time_updated` 2026-12-09T02:29Z | **RED:** `consistency=undefined` on every answer — `audit/xlng005-006-RED-before.txt` checks A4/A5, exit **1**. **GREEN:** `xlng005-006-availability.ts` exit **0**, 9/9; the real store reports `observedStoreWriteAt: 1796783364000` (`2026-12-09T02:29:24.000Z`) with the note naming the moment. Gate A5 asserts a number-or-null is always present, so the declaration cannot silently disappear | VERIFIED |
| XLNG-007 | medium | The drop note reads a stale `metadata.bindingBasis` and calls a row with a stored `bridge_mechanism` a "spelling collision"; the writer stores the site as `metadata.bridgeEvidence.line`, which the reader never checks. **FIXED — two halves, both re-proved.** (a) the call-site reader takes `line_number` / `metadata.line` / `bridgeEvidence.line` / `bridgeEvidence.declaredAtLine` (landed `49618e5ac`); (b) the drop rule now uses the SAME `isCandidateRow()` the tier uses, so a row whose stored record NAMES a bridge is never dropped or counted as a name-only candidate — that half was still red until XLNG-008, which is why this row was re-tested rather than closed on inspection | `handler.ts:403` (note text), `evidence_tier.ts:401-430` (`crossLanguageCallSite`), `cross_language_hover.ts:602-616` (drop rule) | **RED:** with the pre-XLNG-008 drop rule restored (`bindingBasis === "name-only" \|\| bridge_mechanism === "name-resolution"`), `npx tsx validation/tools/bb_cross_language/work/xlng007-drop-note.ts` → exit **1**, **4/8**; the `import-path` + `name-only` row was **dropped** (`facts=r-be-line`, it is absent) and `nameOnlyCandidateCount=2` counted it as a collision (D1/D2/D4/D5 fail). **GREEN:** with `isCandidateRow()` → exit **0**, **8/8**; the same row is emitted with `tier=import_based candidate=false`, the genuine collision is still dropped, and the `bridgeEvidence.line` half still resolves to `callSiteLine=77` (D7/D8) | VERIFIED |
| XLNG-008 | high | **XLNG-001 is now self-contradictory**: the same fact is emitted as `"tier":"import_based", "candidate":true`, and the hover renders *"calls into javascript via import-path — import_based … [candidate: name-only binding, not an interop edge]"*. `candidate` is derived at TWO sites from `bindingBasis` ALONE, never consulting the mechanism that now wins the tier — `cross_language_hover.ts:637` and `:116`. The drop-rule and the tier-rule disagree by construction. **FIXED:** one derivation — `isCandidateRow()` in `evidence_tier.ts` — reads the SAME `mechanismTier()` table the tier reads: a mechanism that evidences a bridge clears the candidate flag, otherwise `bindingBasis: name-only` or `bridgeMechanism: name-resolution` still makes it a candidate. Both former call sites (`factFromRow`'s drop rule and emitted `candidate`, and `factsFromRows`' hover projection) now delegate; no consumer re-derives it (§0.8b) | `src/lsp/evidence_tier.ts` `isCandidateRow()` (+44); `cross_language_hover.ts:116` and `:609` now call it, local rules deleted | **RED:** `BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/xlng008-candidate-parity.ts` → exit **1**, **5/16 checks passed / 11 failed**, incl. `H3` rendering the contradictory note and `A4` naming the offending real fact `import-path/import_based` (captured `validation/tools/bb_cross_language/audit/xlng008-RED-before.txt`). **GREEN:** same command → exit **0**, **16/16**, `XLNG-008: GREEN`. Parity on the REAL stored row: `probe-xlng-hover-parity.ts` → hover `- calls into javascript via import-path — import_based (confidence 0.5)` with **no** candidate note, agent `tier=import_based candidate=false`, `AGREE on candidate? true`. No regression: lane gate `verify-cross-language.ts` → **GATE: VERIFIED (48/48 passed, 8/8 mutants caught)** incl. G13a–G13e call-site rule and the mirror case H4/H5 (a bare name match is STILL a candidate, so the concept was not deleted); `npx tsc --noEmit` exit 0 | VERIFIED |
| XLNG-009 | — | Confirmed **not** a defect: `limit` is refused (not clamped) at 0, 1001 and 2.5 | `handler.ts:158-160`; re-confirmed at the MCP door (`limit:0` → `isError`), and through the CLI (`0`/`1001`/`2.5` all refused) | WONTFIX | re-confirmed at the door, `audit/XLNG-mcp-door.txt` D8 |
| XLNG-010 | — | **Sweep finding, filed and closed as not-a-defect:** an alias conflict (`symbol` + `target` with different values) is silently ignored when the handler is called **in-process**, because alias resolution lives in `src/mcp/tool-validation.ts` and a direct handler call bypasses it. Not reachable from any real door: the CLI refuses it (`error: bb_cross_language: symbol and target are aliases with different values … pass one`, exit 1) and the MCP door refuses it (D9). Recorded because "the handler's contract is looser than the door's" is true of every tool and must not be mistaken for a `bb_cross_language` defect | in-process `h.bb_cross_language({symbol,target})` → answered; `npx tsx src/cli/index.ts tool bb_cross_language --args '{"symbol":"classifyTier","target":"differentName"}'` → exit **1** refused; MCP door D9 → refused | WONTFIX | CLI exit 1 + door D9 (`audit/XLNG-mcp-door.txt`) |
| XLNG-011 | — | **Sweep finding, closed:** the payload's count invariant holds — `storedRowCount` equals `factCount + unpairableRowCount + excludedAssetRowCount + collapsedRowCount + nameOnlyCandidateCount`, so no row can vanish between "stored" and every named exclusion. Measured on the reference store's one flagged row: `1 == 1` | reference store, `_test_query_router_integration` | WONTFIX | `work/xlng005-006-availability.ts` A-series + the in-process invariant sweep recorded in §0 evidence; no drift after XLNG-008 changed the candidate rule |

### 2.15 · `bb_annotate` — code `ANNT`

Handler `src/mcp/tools/bb_annotate/handler.ts` · store `src/brain/annotation-store.ts` · docs
`docs/BB_ANNOTATE.md`

**Smoke pass (Lead verified):** stores with correct provenance (`author_class: agent`,
`tool_identity: bb_annotate(mcp)`), returns a real id, updates in place on re-annotation.
**Deep review not yet run.**

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| ANNT-001 | — | Sweep obligation: the declared bounds (body 2000, symbol 500, path 1024 chars) must be **refused, never truncated**; confirm each | unmeasured | INVESTIGATE | |
| ANNT-002 | — | Sweep obligation: `surfacing.editor` must be measured honestly — a note on a name indexed only in another file must report `editor:false` with the reason | unmeasured | INVESTIGATE | |

### 2.16 · `bb_annotations` — code `ANNS`

Handler `src/mcp/tools/bb_annotations/handler.ts` · store `src/brain/annotation-store.ts` · docs
`docs/BB_ANNOTATIONS.md`

**Smoke pass (Lead verified):** round-trip works; name-level vs path-level filtering behaves
(`includeNameLevel` matters only with `path` and no `symbol`); `symbolIndexed` flips correctly with
the resolved project root. **Deep review not yet run.**

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| ANNS-001 | — | Sweep obligation: `truncated`/`totalCountIfKnown` must fire on a real limit cut, and `limit` 1–200 must be refused outside range rather than clamped | unmeasured | INVESTIGATE | |
| ANNS-002 | — | Sweep obligation: a path filter must not silently mix in name-level notes unless `includeNameLevel` is set | unmeasured | INVESTIGATE | |

---

## 3 · Systemic (Lead-owned, slot 0)

These block whole classes of tool work. The Lead owns them; they are not a tool lane.

| ID | Sev | Issue | Evidence | Fixed | Verified by |
|---|---|---|---|---|---|
| SYS-001 | critical | **A stale MCP process makes every tool fail at once.** After a `dist/` rebuild, a long-lived MCP session holds pre-rebuild module paths: `Cannot find module '.../dist/symbol-search-ZGS2HCI5.js'`. The same call via CLI succeeds. **This is the #1 reason the surface looks dead.** MEASURED 2026-12-08: `dist/` is internally consistent (159 files, 0 unresolvable real imports) and a **freshly spawned** `bb mcp` answers correctly (16 tools listed, `bb_search` → `_processPayment`), so this is an OPERATIONAL stale-process fault, not a code fault. Fix = restart the host's MCP session after any rebuild. | `dist/` rebuilt 20:45/22:30 containing `symbol-search-PKSAUWIU.js`; live MCP calls fail on `-ZGS2HCI5`; fresh stdio handshake passes | OPEN | |
| SYS-002 | high | **Gates assert presence, not values** (`Array.isArray(examples)`, `typeof === "object"`, source-text `includes`) — how ANLZ-001 and HLTH-001 ship green | `verify-tool-registry.ts:103`, `verify-analyze-deep.ts` N8, `verify-search-honesty.ts:86-117` | OPEN | |
| SYS-003 | high | **No gate executed a documented example.** The published example set is generated from the descriptor and never run. **FIXED 2026-12-08:** `script/verify-tool-examples.ts` now runs every `documentation.examples` entry through the real MCP argument validation and the real handler, and exits non-zero on any refusal/empty answer. Mutating tools and `<placeholder>` examples are DECLARED skipped, never counted as passes. | first run: **40 passed, 7 failed, 7 skipped** (fixture lacked the named symbols, so it was re-run on a vocabulary-matched fixture); second run: **45 passed, 2 failed, 1 placeholder, 7 skipped**; final: **45 passed, 1 failed (ANLZ-001), 8 declared-skipped** → exit 1 | FIXED | RED on ANLZ-001 by design — it cannot go green until the `bb_analyze` lane lands. The red IS the proof the gate can fail; it caught a defect that 155 green gates never touched |
| SYS-004 | high | **Gates run on fixtures too small to contain the defect** (patterns: 5–13 symbols; no gate sweeps `maxNodes`, no gate tries `maxDepth:1`) | PATT-004, VIZ-001/003, GRPH-001 | OPEN | |
| SYS-005 | medium | **The evidence file that caught it is not a gate**: `bb_patterns/LATENCY.json` T2 says FAIL; nothing asserts it, and the doc quotes a pass | PATT-003 | OPEN | |
| SYS-006 | medium | **The tree is edited concurrently** (`src/ast/` changed 21:57–22:14 during the review). A `dist/` rebuild must happen on a settled tree or campaign work compiles against a half-finished analyzer | `git status`, mtimes | OPEN | |
| SYS-007 | high | **Per-tool gates and the MCP gate silently depend on an undeclared writable `BB_DATA_DIR`.** Every gate that indexes a fixture dies with `EROFS/ENOENT … ~/.bb/projects/<id>` in a sandboxed HOME. Confirmed by an owner on `verify-ask-honesty`, `verify-ask-contract` and `verify-ask-provenance` (all die without it, all run with it), in addition to `verify-mcp.ts`. `script/verify-mcp.ts` indexes a fixture under `~/.bb`, so in a sandboxed HOME it dies with `EROFS: mkdir '~/.bb/projects/<id>'` and the whole gate is "red" for a reason that has nothing to do with the tool surface. With `BB_DATA_DIR` pointed at a writable dir it passes **ALL**. A gate whose pass depends on an undeclared env var will be read as a tool failure by every owner | without env → `EROFS … acquireIndexLock`; `BB_DATA_DIR=<writable> bun run script/verify-mcp.ts` → `MCP VERIFY: ALL PASS` (16 tools, `bb_search`/`bb_health`/`bb_analyze`/`bb_ask` all ok) | OPEN | |
| SYS-011 | **critical** | **Setting `BB_DATA_DIR` silently disables ALL semantic embedding, and nothing says so.** `hasEmbeddingConfig()` (`src/setup/setup-wizard.ts:129-137`) reads the provider config from `bbDataDir()/config.json`, and `bbDataDir()` (`src/util/bb-data-dir.ts:10`) IS `BB_DATA_DIR` when that variable is set. `BB_DATA_DIR` is the documented override "for sandboxes, CI, VS Code extension hosts that hide ~/.bb across processes" — so in exactly the environments bb recommends it, the global key becomes invisible, `maybeRunEmbeddingSetup` prints "note: no embedding key", and the drain logs `background semantic embedding failed {"error":"embedding provider returned no vectors"}`. Indexing then reports `0 embeddings` and every semantic tool falls back to keyword search. **This is the true cause of the 2.6% coverage baseline** — not a slow backfill. Proof pair on the same fixture: with `BB_DATA_DIR` unset → embeddings work; with `BB_DATA_DIR` set and no `config.json` inside → `no embedding key` / `0 embeddings`; with `BB_DATA_DIR` set AND `config.json` copied into it → `✓ embeddings: re-embedded 1/1 pending symbols`. The fix: resolve the provider config from a documented precedence (env → HOME config → BB_DATA_DIR config → project), never from BB_DATA_DIR ALONE, and make the "no key" note name BB_DATA_DIR as the reason when that is what hid it | **Lead-measured 2026-12-09** on a workspace fixture: `BB_DATA_DIR=<ws> npx tsx src/cli/index.ts index .` → 4 occurrences of `no embedding key`/`no vectors`, `0 embeddings`. `cp ~/.bb/config.json <ws>/config.json` and re-run → `re-embedded 1/1 pending symbols`. Also measured: the provider itself is HEALTHY — `SemanticEngine.embedMany([...])` → 2 vectors, 4096 dims, 2.7 s. And the raw provider 400 `'input_type' parameter is required for asymmetric models` only appears when called without `input_type`; the engine passes it correctly (`engine.ts:693`), so that is NOT a product defect | OPEN | |
| SYS-010 | **critical** | **FOUR TOOLS ANSWER "the callers of `dispose`" FOUR DIFFERENT WAYS on the same index, and only two of them say why.** Same symbol, same DB, no ambiguity declared anywhere in the graph answer. A user cannot tell which number is the answer, and a refactor driven by the smallest one ships broken | **Lead-measured 2026-12-09 (SampleApp; `dispose` has 222 indexed symbols, 323 `calls` rows targeting some `dispose`, 634 `.dispose()` call sites in grep):** `bb_graph` → **54** callers, **silently picked 1 of 222**, no ambiguity key in 46 summary keys. `bb_analyze callers` → **197** total (`exact: 54`, `rootCandidates: 221`, `rootMatch: "exact"`). `bb_doc` → **"union of 199 indexed symbols"**, explicitly declaring "their claims are not interchangeable". `bb_impact` → `nameMatches: 222` declared. So: two tools declare the ambiguity (`bb_impact`, `bb_doc`), one declares a candidate count but not its aggregation (`bb_analyze`), and one hides it entirely (`bb_graph`). There is no shared resolution contract | OPEN | |
| SYS-009 | high | **The regex policy gate is red repo-wide, so it cannot be read as a per-tool signal.** It reports `2 VIOLATION GROUP(S) — 26 allowlisted, 62 frozen debt, 813 new, 14 baseline rows now paid`, spread across at least `src/brain/database.ts`, `src/brain/semantic/engine.ts`, `src/intelligence/patterns/orphans.ts`, `src/intelligence/security/rebuild/**` (13+ files) — plus a STALE ALLOWLIST ROW for `src/intelligence/testing/quality.ts` that no longer matches a real use. Charter §7 makes "no new regex" a per-tool rule, but a tool owner cannot prove compliance through this gate: the exit code is 1 no matter what their tool does. Owners are currently reduced to grepping their own file out of the output | `npx tsx script/tools/verify-regex-policy.ts` → exit 1; `grep -c bb_search` in its output → **0** (proving bb_search is clean while the gate is still red). NOTE the "813 new" number is baseline drift across the whole repo, not 813 new uses this campaign | OPEN | |
| SYS-008 | medium | The **MCP stdio door harness that every owner must use** (done-criterion #3) has no standard invocation documented in the charter; it exists as `script/verify-mcp.ts` and needs the `BB_DATA_DIR` + fixture recipe. Until documented, owners will claim criterion #3 from the CLI | this round's discovery | OPEN | |

---

## 4 · Change log

| Date | Change |
|---|---|
| 2026-12-08 | Ledger created. Seed rows from the read-only review (`docs/TOOLS-REVIEW-2026-12-08.md`): 16 tools, 4 slots, 79 row ids. |
| 2026-12-08 | **SYS-003 FIXED** — `script/verify-tool-examples.ts` executes every published example; `npm run verify:tool-examples`. It is RED on ANLZ-001 by design. Added SYS-007 (MCP gate needs an undeclared writable `BB_DATA_DIR`) and SYS-008 (the MCP door recipe was undocumented; now ledger §0.9). |
| 2026-12-08 | **SRCH-001 VERIFIED** — regex budget now arms on the worker's `ready` handshake; 10/10 pre-fix failures → 0/10. **ASK-004 VERIFIED** — lexical fallback now reports the corpus's real match set (`totalMatches` 0 → 5553). |
| 2026-12-08 | Four lanes were killed mid-flight. SRCH-001 and ASK-004 survived because their evidence was already on disk; the other two lanes lost everything. Relaunched all four on the same tools; §1.2 is now a live slot table and owners must checkpoint after every row. |
| 2026-12-08 | **"Failed" notices are unreliable — two incumbents were still ALIVE and writing** when their replacements started, producing three duplicate-writer collisions in one hour. Ruling: prove an incumbent is dead by sampling its scope's mtimes twice, seconds apart, BEFORE relaunching; a moving file means the agent lives and keeps its tool. Recorded in §1.2. |
| 2026-12-09 | **bb_cross_language MCP stdio door proven (§0.2 #3, §0.9).** `work/mcp-door-xlng.ts` spawns the SOURCE entry through tsx (not `bin/bb`, whose `dist/` is stale), does the initialize handshake, and calls `bb_cross_language` over the wire against a fixture indexed into the lane's own `bbdata`: **10/10**, one success + three refusals (absent name, `limit:0`, alias conflict). The success case observes the XLNG-002 `resolution` block, the XLNG-005 reconciled `availability`, and the XLNG-006 `consistency` block **on the wire** — so the fixes are live on the door an agent actually uses. Evidence `audit/XLNG-mcp-door.txt`. XLNG-009 re-confirmed at the door; XLNG-010 (alias conflict bypassable only in-process) and XLNG-011 (count invariant holds) filed and closed by the sweep. |
| 2026-12-09 | **XLNG-005 + XLNG-006 VERIFIED** — `availability.projectFlaggedEdges` now reports the STORE's count with the phase record's claim beside it (`phaseRecordFlaggedEdges`, `phaseRecordDisagrees`, `reconciliation`), so an answer can no longer say 4 beside a store holding 1 without naming the disagreement. The read also declares its own consistency: `consistency {readTransaction, observedStoreWriteAt, note}`. Red-first gate 3/9 → 9/9. |
| 2026-12-09 | **XLNG-007 VERIFIED** — both halves proved, not assumed. The `bridgeEvidence.line` half already held; the drop-not-a-candidate half was STILL RED until XLNG-008, and reverting the drop rule to its pre-XLNG-008 form reproduces it (4/8, the import-path row dropped and counted as a collision). With `isCandidateRow()` shared by the drop rule and the tier: 8/8. |
| 2026-12-09 | **XLNG-002 + XLNG-004 VERIFIED** — `bb_cross_language` now resolves through the engine's own ladder (exact → case-fold → qualified → member-of-owned → containment) instead of a second exact-only query, and publishes `resolvedName` + `resolution.match/approximate` so a near-miss cannot read as an exact hit. "Not found" now names all five accepted forms and is reachable only after all five miss. Red-first gate 6/12 → 12/12. |
| 2026-12-09 | **XLNG-003 VERIFIED** — `bb_cross_language`'s per-symbol boundary probe no longer scans the whole relationship table: it resolves copy ids first and seeks both directions, `SCAN r` → index seeks. Statement cost 4656.8 ms → 2.1 ms on the same question; end-to-end handler 6716–9313 ms → 3406–4421 ms. The gate asserts row-set equality on a NON-ZERO answer, so a fast-but-wrong rewrite cannot pass. |
| 2026-12-08 | **XLNG-008 VERIFIED** — `bb_cross_language` no longer contradicts itself: `candidate` is now derived by `isCandidateRow()` in `evidence_tier.ts` from the SAME mechanism table that wins the tier, and both former call sites delegate to it. Red-first proof `work/xlng008-candidate-parity.ts` was 5/16 (exit 1) before and 16/16 (exit 0) after; the real stored row now renders `import_based` with `candidate=false` on both the hover and the agent projection. |
| 2026-12-08 | **1,120 stranded insertions reconciled and committed** in four per-tool commits (`8ad2ba207` search, `49618e5ac` cross-language, `1759002ee` ask, `c8a282259` patterns WIP). One real defect this exposed: at HEAD, `SRCH-002`'s handler read `totalMatchesAtLeast` while nothing set it and nothing declared it — dead code that compiled only because the receiver is `any` (`tsc` cannot catch it). |
| 2026-12-08 | **PATT-001 is NOT fixed** — measured from source at **77.8 s** for `limit:2` against a 5,000 ms budget. The committed work reorders the census onto covering indexes (Q1 11,777→1,416 ms etc.) but the row stays OPEN. Recorded rather than claimed. |
| 2026-12-09 | **GRPH-007 VERIFIED — `bb_graph` now declares its own scope.** A bare name resolved to one of N stored symbols and answered as if that were the whole set: `dispose` on the SampleApp index = 1 of **222** copies, `totalCallers: 242` against 930 incoming rows across the copies, with no declaration in the payload — while `bb_impact` (`nameMatches: 222`) and `bb_doc` (union, "not interchangeable") both said so on the same index. The answer now publishes `rootMatch`/`scope`/`crossCopy` in `bb_impact`'s vocabulary, **counts** the copies rather than unioning them (summing unrelated same-named declarations would be a different lie), and names the picked copy so `file` can re-ask. Proven RED→GREEN through the prover AND the gate AND the real MCP stdio door; the 500-copy measurement bound is declared as a floor (`title`, 7,839 copies). |
| 2026-12-09 | **GRPH-001 VERIFIED, and a false-VERIFIED corrected.** A cross-language commit (`f50ef1608`) wrote this row as `VERIFIED` with a "Lead-verified" claim while the engine change existed only in an uncommitted working tree — it observed `truncated:false` and recorded a fix that was not yet in git. The row is now backed by a committed fix, a committed mutant that re-applies the shipped behaviour deterministically (`audit/apply-mutant.py`), and RED/GREEN exit codes. No code was wrong; the RECORD was premature. |
| 2026-12-08 | **XLNG-008 filed**: XLNG-001 is now self-contradictory — the fact is emitted `tier:import_based` (mechanism now wins) while `candidate:true` still calls it a spelling collision, because `candidate` is derived independently from `bindingBasis` at two sites. Found read-only by a stand-down owner. |
