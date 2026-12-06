# GO — round 8: feeding `metadata.owner` — STOPPED, the blocker is in the CONSUMER (headline: do not ship the seal)

**Direct answer to the brief's (d): STOP.** Feeding `metadata.owner` on `uses` rows today would
**cost 1,936 resolved rows and buy 37**. The re-pricing problem is in the **consumer**, not the
producer — exactly the case the brief said to stop on. Nothing was written to the analyzer.

Whole-repo `caddy` (361/361), analyzer `70779863d249171a`, self-test PASS, parse failures 0,
degraded 0. No whole-population run.

---

## The headline in one table

Every non-external `uses` row on caddy (**8,134**), under three states:

| state | resolved | ambDeclOnly | ambBoth | unresolved |
| --- | --- | --- | --- | --- |
| **today** (no owner) | **4,506** | 1,270 | 615 | 1,743 |
| **seal alone** (owner emitted, consumer as shipped) | **2,570** | 1,201 | 574 | 3,789 |
| **seal + consumer accepts `struct`** | **4,156** | 1,201 | 574 | 2,203 |

| movement | rows |
| --- | --- |
| **LOSS** resolved → non-resolved, seal alone | **1,936** |
| **LOSS** resolved → non-resolved, seal + struct | **387** |
| **GAIN** non-resolved → resolved, seal + struct | **37** |

**The seal alone is a net loss of 1,936 rows.** Even with the consumer fixed it is a net loss of 350.

## Why — a DECLINE is not a fall-through

`classifyEdge` (`script/m14/incoming-rule.ts:2311`) treats a **declined** owner as authoritative in
the negative direction: it returns `unresolved` and **does not fall back to the name model**. That
is correct and deliberate — production's `claimOwnerCarryingTargets` WITHDRAWS the name binding for
every `calls`/`uses` row carrying `metadata.owner`, so a row the channel declines is NULL in the
store and the name count must not pretend otherwise.

So an owner value the channel cannot bind is **worse than no owner at all**: the row loses the
binding it had.

## The root cause: the consumer's class-like set excludes Go's `struct`

| | value |
| --- | --- |
| `OWNER_CLASS_LIKE` (`script/m14/owner-channel.ts:57`) | `class`, `interface`, `trait`, `enum` |
| `CLASS_LIKE` (`src/ast/member-owner-resolution.ts:69`) | `class`, `interface`, `trait`, `enum` |
| Go publishes a struct as | **`struct`** |

Measured directly on the real function:

```
ownerChannelVerdict(pools, {owner:"serverOptions", target:"TrustedProxiesRaw"})
  pools as built by the gate          -> {"outcome":"declined","reason":"ownerAbsent"}
  same pool with struct -> class      -> {"outcome":"resolved","reason":"direct"}
```

`ownerAbsent` is the wrong verdict and it is the expensive one: the struct **is** present, with the
member, in the row's own file. The gate reports the owner as absent because its kind filter cannot
see a Go type.

## (a) What owner each row SHOULD carry — classified, not guessed

| receiver story | rows | owner it should carry |
| --- | --- | --- |
| method receiver `func (h *T)` | **2,063** | `T` — **structurally exact**, from Go's own clause |
| package qualifier `pprof.Index` | 1,308 | **none** — a package is not a class-like owner |
| locals/params with a stated type | ~500 | the type, **but only where the file states it** |
| bare identifier (no receiver) | 1,524 | **none** — no receiver exists |
| unknown receiver type | ~3,490 | **none** — emit nothing; silence is the contract |

The 2,063 receiver-clause rows are the only high-confidence class, and they are where the 1,586
ceiling came from in the isolated run. **The ceiling is real but is not reachable through this
consumer.**

## (b) The measured ceiling, under a FIXED consumer

| consumer | owner channel resolves |
| --- | --- |
| **as shipped** (`struct` not class-like) | **0 of 2,063** |
| **with `struct` admitted** | **1,586 of 2,063** |

So the key is worth **1,586 bindings** — but only after the consumer change, and the net figure
above (37 gain / 387 loss) shows those bindings are largely **not** new resolutions: they are rows
the name model already answered, re-answered differently.

## (c) Negative controls — all four discriminate

| # | case | verdict |
| --- | --- | --- |
| C1 | owner present, declares the member | `resolved` / `direct` |
| C2 | owner **absent** from the project | **`declined` / `ownerAbsent`** ✓ does not bind |
| C3 | owner present, member names nothing | **`declined` / `noMember`** ✓ does not silently pass |
| C4 | owner present, target of the wrong kind | **`declined` / `noMember`** ✓ |

The controls are sound. They prove the channel works — which is exactly why the 1,936 loss in the
table above is a real number and not a broken probe.

## What must happen instead, in order

1. **Consumer first.** Admit `struct` to `OWNER_CLASS_LIKE` (`owner-channel.ts:57`) **and** to
   `CLASS_LIKE` (`member-owner-resolution.ts:69`), with the same measurement. That is a
   **fleet-wide** file: `SymbolKind.Struct` is published by **12 analyzers** (c, cpp, csharp, elixir,
   erlang, fsharp, go, nim, objective-c, rust, solidity, swift), so the change must be measured
   against those lanes before it ships — this lane does not own it.
2. **Then** the producer seal, and only the 2,063 receiver-clause rows, never the unknowns.
3. **Re-measure the 387 loss** — those are rows where a *correct* owner exists but the channel's
   answer differs from the name model's. That residue is the real question and it is not this key.

**Shipped this round: nothing.** The analyzer was not modified. A seal that costs 1,936 and buys 37
is not a fix, and reporting it as one would be the same table-improvement this lane has refused
three times.

## Falsifiers

| claim | run that would refute it |
| --- | --- |
| the seal is a net loss as shipped | emit it and re-run the gate: if `uses` resolved does not fall from 4,506, this is wrong |
| `struct` is the sole consumer blocker | admit `struct`; if a Go owner still declines `ownerAbsent`, the blocker is elsewhere |
| the ceiling is 1,586 | any run where the owner channel binds more than 1,586 of 2,063 receiver-clause rows |
| the 387 loss survives a correct consumer | re-measure after step 1; if it drops to 0, the loss was consumer-only and the seal becomes safe |

## Commands

```bash
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
npx tsx validation/m14/go/go-r8-owner-derivation.ts   # (a) receiver-story census
npx tsx validation/m14/go/go-r8-owner-ceiling.ts      # (b) ceiling, shipped vs fixed consumer
npx tsx validation/m14/go/go-r8-owner-net-effect.ts   # the net table + losses
npx tsx validation/m14/go/go-r8-owner-controls.ts     # (c) the four controls
```
