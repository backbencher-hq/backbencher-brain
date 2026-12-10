# SOLIDITY — WHOLE-POPULATION WRONG RATE

**Request id `B-13`.** One of three languages (`scala`, `solidity`, `r`) the owner named that §21 declared
complete while holding **no wrong-rate at all**. This document is the first measurement.

**Date:** 2026-12-10 · **Corpus:** OpenZeppelin contracts (`.corpus3/solidity-oz`, 457 `.sol`) ·
**Store:** `.tmp-un3/solidity/…/brain.db` — `status=complete`, 899 files, 16,128 symbols, 96,427 edges.

**Result: 34 WRONG of 26,579 decided = 0.128%.** UNVERIFIABLE 383 (1.42%), never counted as OK.

| type | resolved | OK | WRONG | UNVER | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| uses | 9,166 | 9,166 | 0 | 0 | 9,166 | 0.000% |
| contains | 7,698 | 7,543 | 0 | 155 | 7,543 | 0.000% |
| calls | 6,507 | 6,473 | **34** | 0 | 6,507 | **0.523%** |
| references | 1,597 | 1,434 | 0 | 163 | 1,434 | 0.000% |
| exports | 601 | 601 | 0 | 0 | 601 | 0.000% |
| overrides | 571 | 571 | 0 | 0 | 571 | 0.000% |
| extends | 538 | 473 | 0 | 65 | 473 | 0.000% |
| decorates | 132 | 132 | 0 | 0 | 132 | 0.000% |
| implements | 104 | 104 | 0 | 0 | 104 | 0.000% |
| instantiates | 48 | 48 | 0 | 0 | 48 | 0.000% |
| **TOTAL** | **26,962** | **26,545** | **34** | **383** | **26,579** | **0.128%** |

The whole rate is **one class on one type**: `calls` rows bound to a state variable that has no getter.

---

## 1. Solidity is not a name-presence language, and that is the whole difficulty

A `calls` row is right only when the target is **invocable**. What is invocable was measured from the
corpus rather than assumed, because three callable shapes here are not functions at all:

```solidity
error OutOfRangeAccess();          // invoked as  revert OutOfRangeAccess()
event Transfer(address indexed);   // invoked as  emit Transfer(...)
uint256 public x;                  // invoked as  x()  -- the compiler synthesises a getter
```

and two shapes that LOOK callable are not:

```solidity
uint256 x;                         // no getter: x() is a compile error
Memory.Slice slice = input.asSlice();   // a local holding a value
```

So the discriminator is a **classifier over the target's declaration line**, not over `symbol_type`.
That distinction is load-bearing: the store labels every `error` declaration `symbol_type='type'`, so a
checker keyed on `symbol_type` would have called **587 correct rows WRONG**.

---

## 2. The checker was wrong first — six times

This is the campaign's most repeated finding and it held again. Every defect below was found by
inspecting the checker's own output, not by reasoning.

| # | defect | rows mis-scored | fix |
|---|---|---:|---|
| 1 | required `(` to follow the name directly | **50** | Solidity writes `f{value: x}(...)` and `.m{value: v}(...)`; `{` is a call, and the options block sits between name and `(` |
| 2 | read only `line_start` of the target's declaration | **330** | declarations wrap (`function state(\n uint256 proposalId\n) public view virtual override(...)`); the whole span is read |
| 3 | `overrides` branch sat AFTER the generic name-on-line gate | **171** | an override row names a **supertype**, not a member; the gate always fired first, so the rule was dead code that still printed a number |
| 4 | classifier rejected array types | **66** | `address[] public actors;` is a public state var with a getter; the pattern required a scalar type |
| 5 | `public` detection split on a bare `=` | **~30** | a mapping contains `=>`; `mapping(address => uint256) public bal` was scored non-public |
| 6 | `exports` pattern list omitted `constant` | **6** | `uint256 constant VALIDATION_SUCCESS = 0;` declares a symbol |
| 7 | `extends`/`implements` tested only for the keyword | unbounded | it asked "is there a supertype here", not "is **THIS** the supertype" — the swift lane's defect exactly |
| 8 | the span fallback accepted a name **anywhere** in a 40-line body | unbounded | a verdict that survives removal of its own cited evidence is not a measurement of that evidence |

Before these fixes the checker reported **2.600%**. After: **0.128%**. The instrument was 20× wrong
before the store was touched.

---

## 3. Falsification — PASS, and it failed twice on the way

`falsify_solidity_checker.py` — the campaign's rule #6: a per-row checker must be falsified before its
number is recorded. It runs **both** arms, because the failure modes are opposite.

| arm | what it proves | result |
|---|---|---|
| **PLANT-TARGET** | 200 OK rows repointed at a different-named declaration — the defect a name test exists to catch | **136 caught as WRONG, 64 refused as UNVERIFIABLE, 0 false passes** |
| **PLANT-TEXT** | 200 OK rows whose cited evidence line was blanked in a corpus copy | **200/200 stopped reading OK, 0 false passes** |
| **CONTROL-OPEN** | unplanted re-read must reproduce the baseline | **26,962/26,962 verdicts identical** |

```
FALSIFICATION: PASS  (target=PASS, text=PASS, control=PASS)
```

### The control was wrong twice, and both times it said so

1. **First version planted a SAME-NAME declaration in another file** and reported 129 false passes.
   But 5,100 of 9,166 `uses` rows have their target name declared in more than one file, and for those
   types the checker's entire contract is name presence. A same-name plant **preserves the only
   evidence the test reads**, so "still OK" was correct behaviour. The plant, not the checker, was the
   defect.
2. **First text plant included `contains` and `overrides` rows.** `contains` is decided by the owner
   link in the store and never opens the source; `overrides` is decided by the contract header, not the
   row's line. Blanking a line cannot move either. Those 110 "false passes" were correct non-reads.

Both are recorded because a control that has only ever passed is not a control. **This is the fourth
instrument in this campaign that was itself the broken instrument.**

---

## 4. The 34 real defects — one class, named

`calls` rows bound to a **state variable with no getter**. The correct target exists in every case
audited; the binding landed on a same-named storage slot instead.

```
GovernorVotesSuperQuorumFraction.sol:104   uint256 quorumNumerator = quorumNumerator();
     bound to  a LOCAL `quorumNumerator` declared on that very line
     correct   GovernorVotesQuorumFraction.sol:41  function quorumNumerator()

GovernorCountingFractional.sol:64          return usedVotes(proposalId, account) > 0;
     bound to  mapping(address voter => uint256) usedVotes;   (line 43, no getter)
     correct   line 71  function usedVotes(...)

AccessManager.sol:230, :563, :749          Time.timestamp()
     bound to  contracts/mocks/BlockHeaderMock.sol:24  uint256 timestamp;   <- NOT in this file
     correct   contracts/utils/types/Time.sol:26  function timestamp()
```

The `Time.timestamp()` case is the sharpest: a **contracts/** source is bound to a declaration in a
**mock test file** that happens to share the name. That is a wrong binding by any reading, and it is
invisible to every name-presence test because the name is present.

### Still open

- **Fixing these 34 is not done here.** This is a measurement. The guard that would refuse a `calls`
  row whose target declaration is a non-public state variable belongs in `parallel-indexer.ts`, which is
  lead-only, and needs its own before/after population.
- **`uses` is 100% by construction.** 9,166 of 9,166 read OK because the test is name presence and the
  name is always there. That is a **limitation of the instrument**, not a claim that all 9,166 are
  correctly bound. Recorded so the 0.000% cannot be read as a correctness result.

---

## 5. Reproduce

```bash
python3 validation/solidity-lane/verify_solidity_whole_population.py \
  --db .tmp-un3/solidity/projects/6b3253974092a12e1af624d99066b9d5f2154159/brain.db \
  --corpus .corpus3/solidity-oz --json validation/solidity-lane/results.json

python3 validation/solidity-lane/falsify_solidity_checker.py \
  --db .tmp-un3/solidity/projects/6b3253974092a12e1af624d99066b9d5f2154159/brain.db \
  --corpus .corpus3/solidity-oz --n 200 \
  --json validation/solidity-lane/FALSIFICATION.json    # exit 0 = PASS
```
