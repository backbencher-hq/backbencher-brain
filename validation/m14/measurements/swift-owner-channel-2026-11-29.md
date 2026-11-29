# The owner channel and Swift — measured, and why it is currently inert

## What was claimed, and what is true

The receiver-typing commit (`1c749c69d`) said, in the analyzer's own comment:

> ADDITIVE METADATA ONLY … No target spelling changes, so this CANNOT move a resolution or ambiguity
> count by itself.

**That claim was asserted, not measured, and it is false.** The gate reads the key:

```
script/m14/incoming-gate.ts:2073
  const ownerVerdict = e.owner !== null && (e.label === "calls" || e.label === "uses")
    ? ownerChannelVerdict(ownerPools.get(e.repo) ?? EMPTY_OWNER_POOLS, …)
```

and the gate's own comment states the rule: *"For those rows the channel is AUTHORITATIVE: the store
withdraws the name binding, so a name-count outcome is not what production holds — it is what production
deliberately discarded."* A row carrying an owner stops being counted by the name model entirely. The
comment has been corrected.

## 0. CORRECTION — the duckdb 45-file run was a SAMPLE ARTIFACT, and this page says so first

The Lead caught this and is right. The run below parsed **45 of 45** files — the whole of duckdb — but
the owner channel's pools are built **only from the files the run parsed**
(`incoming-gate.ts:1646-1658`: `projectOwnerRecords` is collected inside the per-file loop, with the
comment *"Collected in the same loop as the name key spaces so a symbol can never be counted in one and
missing from the other"*). So a 45-file run has a 45-file symbol table, and `ownerChannelVerdict` declines
`ownerAbsent` whenever the owner's type sits outside it. The gate discloses this bias itself at `:3759`:
*"SAMPLE, NOT POPULATION: … A stride sample truncates each project's symbol table too."*

**So `ownerAbsent 118 of 137` is substantially the sample missing the owner, not production declining
it.** The duckdb numbers are retained below because they are what that run measured and deleting a
measurement destroys evidence — but they are NOT the lane's answer, and the whole-repository measurement
in §2 supersedes them.

**What the 45-file run DID establish, and it survives:** the channel is authoritative and it moves counts
in BOTH directions. That one fact was the reason for the measurement and it does not depend on the
population size.

## 1. THE WHOLE-REPOSITORY ANSWER — `--repo=swift-nio`, 554 of 554 files

This supersedes §1 and it is the lane's answer. Whole repository, no stride, no sample: the pools hold
swift-nio's entire symbol table, so `ownerAbsent` can no longer be an artifact of a truncated pool.

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts swift swift 0 --repo=swift-nio
→ population: 554 parsed of 554 sampled (corpus has 554 .swift files across 1 repos)
artifact: validation/m14/measurements/swift-owner-channel-swiftnio-2026-11-29.txt
```

| | count |
| --- | --- |
| rows that carried `metadata.owner` | **6,905** |
| **resolved** by the channel | **0** |
| **declined** | **6,905** |
| · `noMember` | **3,406 (49.3%)** |
| · `ownerAbsent` | **3,288 (47.6%)** |
| · `ownerAmbiguous` | **211 (3.1%)** |
| rows the name model called ambiguous/unresolved that the channel RESOLVES | **0** |
| rows the channel DECLINED **whose name would have resolved** | **1,583** |

**`ownerAbsent` did NOT go to near-zero.** It is 47.6% of the declines on a whole repository, which
means the sample explanation was only PART of the story — a second, larger cause is real. And the
biggest single decline reason is now `noMember` (49.3%), not `ownerAbsent`.

**And the direction is wrong.** 0 rows improved; **1,583 rows that the name model had resolved are now
`unresolved`**, because the channel is authoritative and declines them. On swift-nio the shipped channel
is a **-1,583 row regression in `resolved`** with no compensating gain. That is the measured answer to
the question, and it is the opposite of the win the channel was expected to be.

## 2. Two causes, both named

### 3a. The class-like set excludes Swift's dominant owner kinds (accounts for `ownerAbsent`)

`script/m14/owner-channel.ts:57`:

```ts
export const OWNER_CLASS_LIKE: ReadonlySet<string> = new Set(["class", "interface", "trait", "enum"])
```

`buildOwnerProjectPools` skips every record whose kind is not in that set (`:114`), so those
declarations never enter `classLikeByName` — and `ownerChannelVerdict` then declines `ownerAbsent`
because the name is genuinely not in the pool. **`struct`, `actor` and `extension` are absent.**

Measured symbol kinds, first 45 files of duckdb through the production parser:

| kind | symbols | in `OWNER_CLASS_LIKE`? |
| --- | --- | --- |
| `extension` | **124** | ❌ |
| `struct` | **49** | ❌ |
| `class` | 20 | ✅ |
| `enum` | 15 | ✅ |
| `interface` | 2 | ✅ |

**173 of 210 type declarations (82.4%) are kinds the channel cannot see.** Swift's `extension` case is
the sharpest: an extension is where a type's members are most often declared (124 in 45 duckdb files,
its largest single kind), so the owners the channel drops are the ones most likely to hold the members
being looked for.

### 3b. The member-side kind filter is too narrow (accounts for `noMember`, the larger share)

`OWNER_FILTER_KINDS` (`:63-66`) admits for `calls` only `{function, method, constructor}`. Swift
publishes a method as `method` and a member function reached through an extension also as `method`, so
this looks right — but Swift's `instantiates`-shaped member calls and its `constructor`-spelled
initialisers are where the residue sits. `noMember` at 3,406 of 6,905 means the owner was FOUND and the
member still was not in its pool, which is a different wall from `ownerAbsent` and needs its own probe.
**This is the larger of the two causes and it was not visible at 45 files.**

## 3. The sample run — `--repo=duckdb`, 45 files (SUPERSEDED, kept as evidence)

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts swift swift 0 --repo=duckdb
```

| | value |
| --- | --- |
| rows that carried `metadata.owner` | **137** |
| of those, **resolved** by the channel | **0** |
| **declined** | **137** |
| · `ownerAbsent` | **118** |
| · `noMember` | **19** |
| rows the name model called ambiguous/unresolved that the channel RESOLVES | **0** |
| rows the channel DECLINED **whose name would have resolved** | **80** |

**The channel as shipped is not a win — it is a LOSS, and on the whole repository it is a large one
(§1: 1,583 rows).** Rows previously resolved by name are now `unresolved`, because the channel is
authoritative and it declines them, and production holds them NULL. That is the correct reading of the
rule, and it is why the naive "owner present ⇒ resolved" reading would have inflated the rate exactly as
the bare-leaf overrides spelling hid a uniform miss.

## 4. The first cause in detail — Swift's owner kinds

`script/m14/owner-channel.ts:57`:

```ts
export const OWNER_CLASS_LIKE: ReadonlySet<string> = new Set(["class", "interface", "trait", "enum"])
```

`buildOwnerProjectPools` skips every record whose kind is not in that set (`:114`), so those
declarations never enter `classLikeByName`. **`struct`, `actor` and `extension` are absent** — and for
Swift those are the dominant owner forms. Measured over duckdb's tracked `.swift` files:

```
$ grep -rhE '^(public |internal |…)?(struct|class|enum|actor|extension|protocol) [A-Za-z_]' --include=*.swift . \
    | sed -E 's/.*(struct|class|enum|actor|extension|protocol) .*/\1/' | sort | uniq -c
     19 class
      3 enum
    121 extension
      2 protocol
     25 struct
```

**121 extensions and 25 structs to 19 classes** — so ~88% of this repository's type declarations are
kinds the owner channel cannot see. That is the whole of `ownerAbsent 118`. Swift's `extension` case is
the sharpest: an extension is where a type's methods are most often declared, and it is exactly the kind
the channel drops.

The second cause, `noMember 19`, is the mirror defect on the member side: `MEMBER_FILTER_KINDS` maps
`calls -> {function, method, constructor}` and `uses -> {function, method, property, constant,
enum_member}`, and Swift's `property`/`enum_member` spellings match, so this is a small residue rather
than a class-wide gap.

## 5. What this means, and what is NOT mine to do

1. **The channel is not yet a resolution lever for Swift.** Shipping the owner made 80 rows worse and
   0 better on this run, and the reason is a filter in a Lead-owned file — `script/m14/owner-channel.ts`
   is not in this lane's write scope.
2. **The fix is one set.** Adding `"struct"`, `"actor"` and `"extension"` to `OWNER_CLASS_LIKE` would let
   the pool see ~88% of Swift's type declarations. It is a SHARED file (php/dart/etc. also read it), so
   the change needs a fleet-wide re-measure, not a lane edit — **reported to the Lead, not made**.
3. **Until then the honest statement about receiver typing is:** the analyzer now RECORDS the receiver's
   type on 137 of duckdb's 1,935 call/use rows, and the gate's authoritative owner channel turns that
   into 137 declinations and 80 lost name resolutions. **The channel is a prerequisite that is currently
   net-negative, not a win**, and this page says so with the numbers rather than shipping a claim.
4. **The correct end state is not "owner ⇒ resolved".** A declined row must read `unresolved` — production
   withdrew the binding — and the arm's `resolved` must not be inflated by counting an owner's presence
   as an answer.

## 6. The falsifier

Re-run the same command after `OWNER_CLASS_LIKE` carries Swift's kinds. If the channel is the real
lever, `ownerAbsent` falls sharply and `resolved` rises; if it stays at 0, the cause is not the filter
and this page is wrong about where the wall is. Either outcome is a measurement; the current
"cannot move counts" sentence was not.
