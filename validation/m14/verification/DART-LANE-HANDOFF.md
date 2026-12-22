# HANDOFF — the languages this lane previously owned

Scope changed 2026-12-09: this lane is **dart only**. Everything below is handed off intact.
Nothing is dropped; each row names the store, its status, and the last trustworthy number with the
commit that produced it.

## Stores and status (read 2026-12-09, no indexer alive)

| language | store | status | resolved rows |
|---|---|---|---:|
| elixir | `.tmp-un3/elixir` | **complete** | 4,062 |
| ruby | `.tmp-un3/ruby` | **complete** | 9,281 |
| swift | `.tmp-un8/swift` | **complete** | 13,133 |
| clojure | `.tmp-un3/clojure` | **complete** | 24,578 |
| solidity | `.tmp-un3/solidity` | **complete** | 35,885 |
| scala | `.tmp-un5/scala` | **complete** | 7,689 |
| rust | `.tmp-sa/rust` | **complete** | 20,608 |
| kotlin | `.tmp-un3/kotlin` | `partial` | 275,956 — **do not publish a rate** |
| r | (deleted; see below) | — | — |

## Last trustworthy wrong-rates, with their instrument and commit

All four were measured with `.tmp-un8/verify_resolved.py`, a per-row instrument built from
`validation/js-lane/verify_resolved.py`. Every resolved row was examined (the receipt asserts
`examined == resolved`); verdicts are OK / WRONG / UNVERIFIABLE and UNVERIFIABLE is never folded
into OK.

| language | store status | OK | WRONG | UNVERIFIABLE | **wrong rate** |
|---|---|---:|---:|---:|---|
| elixir | complete | 4,043 | **1** | 18 | **1 / 4,062 = 0.02%** |
| ruby | complete | 5,235 | **0** | 4,046 | **0 / 9,281 = 0.00%** |
| swift | complete | 12,762 | **0** | 371 | **0 / 13,133 = 0.00%** |

Instrument commit: the instrument and the eight checker bugs I fixed in it are described in
`.tmp-un8/verify_resolved.py`'s own comments; the round-9 evidence is in
`validation/m14/verification/SMALL-LANGS-STATE.md` (commit `41473132d`).

**A CAVEAT THAT MUST TRAVEL WITH THESE NUMBERS.** They are LOW because most rows are
UNVERIFIABLE, not because the stores are clean. Ruby's 4,046 unverifiable rows are 44% of its
resolved population: Ruby dispatches at runtime, so absence of a require path proves nothing and I
deliberately return UNVERIFIABLE rather than WRONG. The honest reading is "0 wrong among the rows
a file-based instrument can decide", NOT "the ruby store is correct".

## The checker bugs I found and fixed (so the next lane does not rediscover them)

1. Qualified name at a declaration — `defmodule MyPlug` inside `Plug.LoggerTest` declares
   `Plug.LoggerTest.MyPlug`; the line carries only the leaf. Called 61 correct rows WRONG.
2. Same for `instantiates` — `raise RequestTooLargeError`, `%Conn{}`: 51 rows.
3. Elixir `__MODULE__` constructs the enclosing module and never spells it.
4. Elixir alias — `alias Plug.Conn` makes `Conn.Utils.x` the written form of `Plug.Conn.Utils.x`.
5. Swift initialisers are stored as `constructor` and spelled `init` (148 rows).
6. Swift `self.init(...)` constructs the ENCLOSING type; the enclosing declaration carries
   modifiers (`open class`, `final class`) that a naive keyword test misses.
7. Ruby implicit-receiver `new` inside a class constructs that class; Ruby's class name is read
   from the source, not the file path.
8. `contains` — a name may be declared more than once, so the row's line is not necessarily the
   symbol's `line_start`.

## R

The R store was deleted during scope handoff (`.tmp-un7/r`). Re-index
`.corpus3/r-ggplot2`; the last published figures were resolved 19,500 of 24,959 with
`status=partial` (the relationships phase completed, the derived tail did not), so no rate was ever
published for R and none should be until a store reaches `complete`.

## Open items this lane identified and did NOT fix (lead-owned files)

- `parallel-indexer.ts` / `import-resolution.ts`: the `strict-absent` fall-through is implemented in
  `incoming-rule.ts:2145` and in the store writer (commit `640c4d273`), and I confirmed on every
  store that the population is **clojure-only** (18,635 rows; rust 7,702, scala 1,402, r 2,718,
  elixir 1,013, ruby 485, swift 1,615, dart 458 all have ZERO refused by
  `refused-external-claim`).
- The proposed r1 fall-through rule is **refused on measurement**: scala's 990 strict-absent rows
  caught by r1 name only `String`/`Int`/`Boolean`/`Long`/`Byte`/`Double`/`Float` — types whose sole
  project declaration is a swagger `DataType` value — and rust's 1,664 are `Ok`/`Some`/`Result`/
  `Debug` prelude variants. It would create ~2,654 false bindings for zero measured gain.
