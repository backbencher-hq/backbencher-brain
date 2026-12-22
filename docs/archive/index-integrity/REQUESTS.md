# Owner requests — the durable index

Measured against `backbencher-brain`, project `1d3d57103be91b8f9716d70199fe28a3f39245d9`.

**Why this file exists.** A defect ledger records what is WRONG. It cannot answer "what did the
owner ask for, and is it done?" — that question was asked and could not be answered without
committing archaeology, because the requests lived in one frozen plan file and their outcomes
lived in four ledgers, joined by nothing. This file is that join.

**The rule.** Every request gets an id (`RQ-n`). Every ledger row that serves it cites it in its
`request` column. A row with no `request` is untraceable and is a defect in the record, not in
the code.

**Provenance.** Where a request came from the owner verbatim, its text is quoted. Where it was
derived from a measured defect, the measurement is cited instead. A request is never written
here from memory — it names the commit or command that established it.

---

## The register

| id | request (owner's words where available) | source | status | evidence of status |
|---|---|---|---|---|
| **RQ-1** | "remove our own vector embeddings" — remove `local-word-vectors-v3` entirely; it covers 367 of 214,235 symbols (0.17%) and answers anyway when the provider times out | commit `69cb4343e`, `WAVE-2-PLAN.md:8` | **DONE** | `local-word-vectors-v3` rows now **0** (was 367). Measured 2026-12-03, live store |
| **RQ-2** | the CLI must "expose three honest states — semantic / keyword-only / no-key"; "no key" is a supported mode, not an error | commit `69cb4343e`, `WAVE-2-PLAN.md:12` | **DONE** | `src/setup/doctor.ts:403,419,433` · `src/setup/embedding-setup.ts:427`; gate-proven |
| **RQ-3** | cross-language "as deep as possible, as many languages to as many languages as possible, proven on REAL repositories", remove the fake bindings | commit `69cb4343e`, `WAVE-2-PLAN.md:15` | **PARTIAL — the honest weak point** | marked edges **18** of 783,725; real hand-offs that exist **1,191**; 4 bridges landed with 21/21 fixtures RED but live population near-empty |
| **RQ-4** | "one language can only have one lane and that's it"; ONE PERMANENT teammate per language, never fork a lane; no mass-spawning | owner standing rule, in `MEMORY.md` (2026-10-20) | **IN FORCE — a standing rule, not a finite task** | ownership table at `WAVE-2-PLAN.md:37-45` names 5 agents with disjoint write scopes and a lead-only hot file. **NOT verifiable from disk:** the live slot count and roster size are session state, and this turn failed to trace the "31 entries" figure to any file — so it is not claimed here |
| **RQ-5** | drive remediation to "zero open defects in waves", each fix carrying old-vs-fixed evidence committed to git; the lead verifies every claim independently and rejects unproven ones | this session's goal `goal-ee2cb51d`, revision 13 | **PARTIAL** | Wave 1 closed at 0 OPEN of 128; **6 real defects still open** (W14, W22–W26) |
| **RQ-6** | "add request id, so that even after compaction we know what we are actually up to" | this session, 2026-12-03 | **DONE** | this file, plus the `request` column added to all four ledgers |
| **RQ-8** | "what i want is real comparision … I want the index, enrichment, embeddings, cross language, each and every fix, before vs after the fixes, where before means the latest official release 0.2.4 while after means the changes that are here done as fixes" | owner, 2026-12-06 | **PARTIAL** | harness proven (`.cmp/v024` byte-exact; `dist` builds in 3 s); 2 of 5 corpora measured (lodash TS, Argu F#) before the disk filled. **9 of 50 board rows proven fixed relative to the release** (`validation/ab/wave-b-row-classification.md`); `docs/index-integrity/FLAGS-INDEX.md` carries the rest |
| **RQ-9** | "if there are still issues, they be flagged, and added to the wave with the request ides in the index file" | owner, 2026-12-06 | **DONE** | `docs/index-integrity/FLAGS-INDEX.md` — 14 flagged issues (AB-1…AB-14), each with evidence, file:line and a request id. AB-6 withdrawn after re-measurement |
| **RQ-10** | "only i will release when the fixes are verified" | owner, 2026-12-06 | **IN FORCE** | release is owner-only; this wave changed no `src/`, no version, no tag |
| **RQ-7** | "nothing at all must go unverified" — every claim re-measured, a claim that cannot be reproduced is rejected, not repeated | this session's goal + owner instruction | **IN FORCE** | the run-it-twice rule recorded in `WAVE1-NEW-DEFECTS.md`. Three corrections are on disk as proof the rule bites: `70c052627` (W20 was my arithmetic, not a defect), `16ff165b7` (vector count read mid-reindex), and the D2/D3 denominator errors caught this turn before publication |

---

## How a status is decided

A request is **DONE** only when a command re-run in a quiet window produces its stated number
twice. It is **PARTIAL** when the mechanism landed but the live population does not yet show it —
and the gap is stated as a number, never a vague "in progress". It is **REFUTED** when the
request rested on a measurement that does not reproduce; then the refutation is written down,
because a request correctly withdrawn is a result and deleting it is how the same ask returns.

## What is NOT a request

A defect found by the standing reviewers is not an owner request. Those live in the ledgers with
`request` = `—` and a department. Conflating the two is how a 21-row table reads as 70 owner
demands.

---

## The one gap this file does not close

RQ-3 is the only request whose status rests on a fixture rather than on the live index. The four
bridges are implemented and their 21 fixtures go RED, but the shipped store marks **18** of the
**1,191** real hand-offs. Until that number moves, RQ-3 is PARTIAL no matter how green the gates
are. This is stated here, in the file that outlives the turn, precisely so it cannot be quietly
forgotten again.
