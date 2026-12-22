# Is arm-H dead code in production, or does it win rows r2 does not reach?

**Answer: arm-H wins ZERO rows in production, on two corpora. It is a strict subset of
`r2-bare-name-same-file` by construction. Its 46/46 result only appears under a mutant
that withdraws r2's bindings first.**

Measured on the current binary (`8440203a7`), stores re-indexed from scratch, both corpora
in isolated stores. No Withdrawals were applied when measuring marginal — the store is
exactly what a fresh `bb index` leaves behind.

## The measurement

`resolveMarkdownStructuralReferents` skips rows already bound (`alreadyBound`), so what it
reports as `boundByHeading` / `boundByFileIdentity` on a pristine store IS its marginal
contribution in production.

| corpus | md files | referential | bound before | **arm-P new** | **arm-H new** | already bound |
|---|---:|---:|---:|---:|---:|---:|
| chartjs | 143 | 673 | 47 | **402** | **0** | 47 |
| socket.io | 79 | 1,589 | 138 | **3** | **0** | 138 |

## Why arm-H cannot win — the predicate containment, measured

Both arms are same-file name matches. The difference is only in what they accept:

```
r2   (r2-bare-name-same-file): target_external = c.name AND c.file_id = src.file_id
                               — ANY symbol kind
arm-H                        : target_external = h.name AND h.file_id = src.file_id
                               AND h.symbol_type = 'type'
                               AND count(same name, same file) = 1
```

arm-H adds two constraints to r2's predicate and relaxes none, so **every row arm-H can
bind is a row r2 can bind**. Verified directly rather than argued:

| corpus | references rows | arm-H eligible | r2 bindable | **arm-H eligible but r2 CANNOT bind** |
|---|---:|---:|---:|---:|
| chartjs | 46 | 46 | 46 | **0** |
| socket.io | 138 | 126 | 138 | **0** |

The socket.io row is the interesting one: 12 rows are r2-bindable but NOT arm-H-eligible
(the name is declared more than once in the file, or is not a `type`), so arm-H is not just
a subset — it is a *strict* subset that can only lose rows, never win them.

## The 46/46 was real, but it was never coverage

Withdrawing r2's bindings makes arm-H bind 46/46 — correct, 0 violations. That measures
that arm-H's *predicate is right*, which is worth knowing. It does not measure that arm-H
*adds* anything, and in production it adds nothing, because the earlier pass already bound
every row it could have.

## arm-P is the opposite, and that is the load-bearing result

| corpus | arm-P eligible | r2 could also bind | **arm-P only (r2 cannot reach)** |
|---|---:|---:|---:|
| chartjs | 403 | 1 | **402** |
| socket.io | 3 | 0 | **3** |

arm-P exists for exactly the rows no name-matching arm can reach: the target is a `module`
symbol whose *name is a path*, and no other lane declares paths as names. 402 of 403 on
chartjs. That is why the MD-G7 root fix mattered — it moved arm-P from 0 to 402.

## Recommendation

- **arm-P: keep.** It is the arm that carries the finding; it binds 402 rows no other
  strategy reaches.
- **arm-H: keep, but do not claim it as coverage.** Two honest options, in preference
  order:
  1. **Keep it as a documented backstop** with this measurement attached, stating plainly
     that r2 binds its population first and it fires only where r2 is absent or refused.
     It costs one set-based UPDATE and is correct when it does fire — for instance in the
     bounded/refresh path where r2 may not have run for an untouched file.
  2. **Delete it** if the fleet prefers fewer mechanisms. Nothing in either corpus would
     change: 0 rows.
- **Do not report 46 as coverage in any summary.** Under production data the correct
  number for arm-H is **0 marginal rows**, and the 46 belongs to `r2-bare-name-same-file`.

## Second finding, larger than the question asked

**The resolver only runs in `runBoundedPostProcessing`, never on a full index.** A full
`bb index` calls `resolveRelationships` (line 7426), which does not call
`resolveMarkdownStructuralReferents`; the call site at line 11960 sits inside
`runBoundedPostProcessing`. Consequences measured here:

- A full index leaves arm-P at **0** — the 402 bindings measured above come from calling
  the resolver directly, which is what the bounded path does.
- An incremental index of one markdown file also left arm-P at 0 in my run.

So on the current binary the MD-G7 fix reaches the store only if the bounded path runs and
its predicates fire. Anyone relying on `bb index <dir>` for a fresh store should not expect
the 402 — I measured that it is not there. **Whoever owns `parallel-indexer.ts` should
decide whether the arm belongs in `resolveRelationships` too.** I did not edit that file
(lead-only), and I am flagging it rather than leaving it implied by my earlier number.

## Reproduce

```
BB_DATA_DIR=$PWD/.tmp-md-lane/bb-data  ./bin/bb index .tmp-md-lane/corpus  --force
BB_DATA_DIR=$PWD/.tmp-md-lane/bb-data2 ./bin/bb index .tmp-md-lane/corpus2 --force
npx tsx .tmp-md-lane/armP_marginal.mts <store> <projectId>
python3 .tmp-md-lane/subset_proof.py <store>     # arm-H containment
python3 .tmp-md-lane/armP_vs_r2.py   <store>     # arm-P marginal vs r2
```
