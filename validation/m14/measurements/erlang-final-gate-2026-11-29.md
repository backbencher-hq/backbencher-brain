# erlang — whole-population incoming gate, 2026-11-29

**This is a SINGLE-POPULATION verdict, not a per-repository sum.** One process walked the
whole admitted set in one run: `population: 4465 parsed of 4465 sampled (corpus has 4465
.erl,hrl files across 3 repos)` with `index=no`, and the dump is UNTRUNCATED (`356,674`
`DUMP` rows against a `356,672`-row residual, no `DUMP TRUNCATED` marker anywhere in the
file). A per-repo arm must never be read as this, and this one is not one.

| what | value |
|---|---|
| command | `BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories BB_DUMP_LIMIT=400000 npx tsx script/m14/incoming-gate.ts erlang erl,hrl 0 --dump` |
| artifact | `erlang-final-gate-2026-11-29.txt` (44 MiB, 356,912 lines) |
| admitted / parsed | 4,465 / 4,465 (otp · rebar3 · elixir) |
| extensions | `.erl`, `.hrl` — the caller's argument, and the router's ONE table agrees |
| resolution scope | PER PROJECT (production's scope) |
| edges measured | 1,028,011 |
| resolved | 671,337 |
| amb(decl) | 90,942 |
| unresolved | 265,730 |
| extOK / ext? / extFAIL | 2 / 0 / 0 |
| bindOK / bind? / bindFAIL | 0 / 0 / 0 |
| causeOK / causeFAIL | 0 / 0 |
| instrument self-test | PASS (control fired) |

## The verdict, and what it means

```
VERDICT: FAIL — CLAUSE 1 (every edge resolves, or carries a claim the project verifies) FAILS
  clause 1 FAIL — 356,672 ambiguous/unresolved + 0 refuted + 0 unreachable claims
  clause 2 ok   — every ambiguous/unresolved edge classified by a NAMED cause, with a measured count
  clause 3 ok   — each cause fixed over the SAME population, or ruled with a RUN FALSIFIER
  clause 4 ok   — extFAIL / bindFAIL / causeFAIL = 0
```

**Clause 1 is the wall and it is the lane's real remaining work**: 90,942 ambiguous + 265,730
unresolved of 1,028,011 edges. Clause 4 being 0 is the load-bearing half — the lane makes no
claim the project refutes and marks nothing as a binding it cannot spell. Clauses 2 and 3 read
`ok` for a reason that is NOT an achievement: no edge carries a declared cause yet, so there is
nothing to classify and nothing to rule. **The next item is to make clause 2 true by
construction** — partition the 356,672-row residual into named classes with counts, using
`script/m14/erlang-cause-census.ts` over THIS artifact.

## Reading it

- `TABLE 1` (line ~356,712) is the per-type closure in production's scope. The eleven terms
  close exactly: `resolved + amb(decl) + unresolved + extOK + ext? + extFAIL + bindOK + bind? +
  bindFAIL + causeOK + causeFAIL = edges`. `collRes` (123,617) and `amb(kind)` (67,094) are
  SUBSETS printed beside their parents and are never added.
- `TABLE 2` (line ~356,776) is the same edges under the POOLED corpus key space. It is not the
  verdict's scope and is kept only because every earlier figure in this programme was measured
  that way; the difference between the two tables is the corpus's name collisions, not
  resolution as production performs it.
- The `DUMP` block lists every non-resolved edge, one TSV row each:
  `DUMP · label · outcome · target · srcFile:line · claimKind · bindReason · reasonCode`.

## Superseded

`erlang-gate-whole-2026-10-23.log` (cited by the doc and the spec, and never present in this
tree) is superseded by this artifact. The 2026-10-23 run reported the same total shape
(1,023,190 edges / 667,137 resolved / 90,324 amb / 265,727 unresolved); this run measures
1,028,011 / 671,337 / 90,942 / 265,730. **The population is the same 4,465 admitted files; the
delta is the analyzer and the projection, not the corpus** — the analyzer digest recorded in
`validation/m14/instruments/erlang/incoming-declaration.json` is `sha256:ab4d553cd9ea86a4`
while the analyzer at HEAD hashes differently, so the two runs are not the same bytes and
their difference must not be read as a corpus effect.
