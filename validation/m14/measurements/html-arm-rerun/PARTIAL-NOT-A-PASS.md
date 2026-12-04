# html arm re-run — PARTIAL, NOT A PASS

The html lane died mid-run. What survived is ONE progress line:

```
2000/8879 parsed (0 failed, 0 degraded) 626s
```

## What this DOES establish

- html's whole population is **8,879 files** (the lane's own count, from the runner).
- At **2000/8879 the run had 0 failed and 0 degraded** — so the first 23% is clean.
- A full pass at that rate is **~46 minutes**, which is why the lane outlived its slot.

## What this does NOT establish

- **NOT clause 3.** The residual is only meaningful at the WHOLE population, and this stopped at
  2000 of 8879. **A 2000-file slice is not the population** — the same partial-vs-whole confusion
  that made the strided 543,851 look like a green.
- Nothing about html's 6 uncounted rulings. They are still `count=None` on all 6.

## THE RULE THIS FILE EXISTS TO KEEP

**This is not a number to quote.** It is a named incomplete run, recorded so the next turn does not
read the empty `whole-1.txt` as "the arm ran and found nothing".
