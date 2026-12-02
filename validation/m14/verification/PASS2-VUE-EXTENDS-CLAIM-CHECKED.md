# vue's "extends is COMPARED WITH NO TRUTH and every run exits 6" — checked, and it does not reproduce

The vue lane reported, as a lane-level finding:

> *"`extends` is COMPARED WITH NO TRUTH (7 comparable, 0 truth) on both repos and **every run exits 6 on it** —
> an UNDECLARED truth gap, pre-existing, not caused by me. vue has 7 real `extends` edges and no oracle."*

**I put that in the pass-2 ledger as an open item. It is not one.** Re-run by the Lead at HEAD, both repos:

```
  --lang vue --repo vue-core    --sample 40   EXIT=0   covered=96  (100%) MISSING=0 unexplained=0
  --lang vue --repo element-plus --sample 60  EXIT=0   (no extends row in the verdict at all)
```

**Neither run exits 6, and neither reports an `extends` truth gap.** The `extends` label IS admitted for vue
(`differential.ts:27503` lists `"extends"` unconditionally in the compared set), and the harness exits 0 on both.

## What this means, and the rule it belongs to

**The claim was made from a run whose sample or repo it does not name, and I recorded it without reproducing it.**
That is the same error as the malformed `--lang=` invocation earlier in this pass: **a tool's exit code and its
verdict line are claims about a specific invocation, and a claim without its invocation cannot be checked.**

**The correct discipline, which I did not apply:** before recording a lane finding as an open item, **re-run the
exact command the lane names, or ask what it was.** Two of my six pass-2 errors were of this shape and both
involved vue.

## State

- **vue `extends` is NOT an open item.** No exit-6, no scoreboard row, both repos.
- **If a real `extends` truth gap exists, it needs the invocation that shows it** — and then it is a finding.
- **The `renders` = 129 MISSING on element-plus IS real and IS the documented registry-name seam** (pass 1 §3,
  the `el-` prefix registry): those are globally-registered components with no local import, so a per-file
  analyzer correctly cannot resolve them. That one stands and is a floor.
