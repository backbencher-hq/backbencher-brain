# CAMPAIGN RESUME STATE — updated after the 2026-12-11 disk outage

## THE OUTAGE, AND WHAT IT TAUGHT

Disk hit 100% (3.0 GB free on a 460 GB volume) and then `/tmp` was deleted, which
broke **every subprocess spawn** — `bash`, `grep`, `glob`, `terminal_open`, all of
it — with `ENOENT: mkdtemp '/tmp/dsh-subprocess-launch-XXXXXX'`. `read` and `write`
kept working, so no durable state was lost, but no agent could run a command.

Recovery: the host recreated `/tmp`; free space is now ~94 GB (the owner freed it).

**The durable lesson: disk headroom is a precondition for verification, not a
nuisance.** During the campaign the largest single consumer was
`validation/tools/bb_patterns/work/frozen/` — a 3.2 GB frozen index copy — plus
`frozen/projects/*/brain.db`. It was NOT deleted, because it is the only reachable
SampleApp-derived store and is not regenerable here. That was the right call: 3.2 GB
of irreplaceable evidence outranks a comfortable `df`.

## STATE AT RECOVERY (verified by command, not remembered)

- HEAD had advanced with another campaign's commits; nothing was lost.
- `npx tsx script/tools/verify-ledger.ts` → **PASS, 227 rows**, every one 6 cells,
  ids unique, every row carries a status.
- `npx tsx script/tools/verify-regex-policy.ts` → **exit 0**.
- `npx tsx script/verify-mcp.ts` → **MCP VERIFY: ALL PASS**, exit 0.
- `npx tsc --noEmit` → 2 errors, BOTH in
  `src/intelligence/visualization/visualization-engine.ts` (ask-lead's in-flight
  VIZ-011 work: `noiseExcluded` used before declaration). Not a repo-wide defect.

## CLOSED THIS SESSION (committed)

- **GRPH-011** — `script/m59/verify-call-cap-honesty.ts` fixture could not satisfy
  its own precondition. It only wrote call sites, so the "default-filter check is
  non-vacuous" assertion could never pass: `stored kinds=["calls"]`, 22/24, exit 1,
  reported as if the PRODUCT were wrong. Now seeds a TypeScript `implements` —
  chosen because `extends` with methods also emits inherited-member edges and broke
  a sibling count identity. That break exposed a second real fact: `bb_graph`
  attributes a MEMBER's edge to its OWNER class, so an un-narrowed answer can
  legitimately return MORE rows than the store holds edges pointing at the target
  (measured 5 vs 4). The invariant is `>=`, not `===`.
  **m59: 22/24 → 23/24.** Commit `3cc5092d9`.
  The remaining failure, `raiseable: edgeLimit=1000 returns EVERY site`, fails
  identically at HEAD — it is **GRPH-012**, a separate defect.

## OPEN AND ASSIGNED

| row | owner | state |
|---|---|---|
| GRPH-012 | `grph-lead` | fan-out budget fails to make counts floors; ruled A (handler fix); instrumented in m59 |
| VIZ-011 | `ask-lead` | paging unit mismatch; scope granted for `visualization-engine.ts`; mid-edit |
| PATT-001 / PATT-020 | `patt-lead` | close as WONTFIX-WITH-DECLARATION (flat scaling law, corpus unreachable) |
| DOC sweep | `doc-lead` | citation-resolvability census + maxTokens proof |
| IDX sweep | `idx-lead` | atomicity, refusal honesty, idempotence, write-then-read |
| SEC-013 | unassigned | ruled APPROVED to build (per-language coverage declaration) |
| ASK-018 | owner | BLOCKED on opening `src/ast/parallel-indexer.ts` |

## LEDGER WRITE IS HELD

My GRPH-011 row update is written to `docs/TOOLS-LEDGER.md` but **uncommitted**,
because doc-lead has in-flight edits to §2.9 in the same file. Committing would
sweep another lane's work into my commit — the exact harm §0.6 forbids. Land my
ledger write after doc-lead commits.

## TOOLING ADDED THIS SESSION

`script/tools/verify-ledger.ts` — the ONE canonical ledger parser. Four lanes plus
the Lead hand-rolled their own and three reported corruption that did not exist.
Two OPPOSITE traps: an escaped `\|` is legal cell CONTENT (naive `split("|")`
over-counts), and a pipe with no space after it is still a boundary
(`split(" | ")` under-counts). It also encodes that the table has TWO legal verdict
placements (140 rows use `Verified by`, 44 use `Fixed`) and warns when a row stops
at FIXED without a terminal verdict.
