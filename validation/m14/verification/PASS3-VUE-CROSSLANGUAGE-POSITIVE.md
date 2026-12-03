# vue cross-language — a **POSITIVE** result: the SFC seam preserves the line, the offset, and the flag

The last open item on vue, and the one with no prior measurement. Modelled on the svelte probe that produced the
wave's first positive result. Built as `script/m14/vue3-crosslanguage-seam.ts`, run through the **production**
indexer (`indexProjectParallel`) on a real two-file `.vue` project.

```
PASS  1a. a <script>-originated `calls` edge lands on the line the call is written on (7)
PASS  1b. a second call on a DIFFERENT line lands on ITS line (8) — 1a cannot pass by luck
PASS  1c. the seam RECORDS the offset it applied (sfcLineOffset 3; script opens on line 4)
PASS  1d. CONTROL — (stored line 7 − sfcLineOffset 3) = 4, the delegate's own script-relative line
PASS  2.  CONTROL — 2 same-file row(s) read is_cross_language=0, so the flag is DERIVED not hardwired
PASS  3.  the seam's rows carry the CONTAINER language (vue), so a consumer can tell where they were written
NOTE  4.  the CSS census is empty — see below; not scored
VERDICT: PASS — 0 failures
```

**So vue's `<script>`-originated edges survive the seam with their file line, their provenance offset, and a
DERIVED cross-language flag.** This is the second positive cross-language result of the wave (svelte, then julia's
`ffi` spelling, now vue).

## ★ The probe had to be fixed THREE times before it could fail

Every one of these is a trap this campaign has already recorded somewhere, and the probe fell into all three:

1. **`sfcLineOffset` was 0**, because the fixture put `<script>` on line 1. **A zero offset cannot test a
   shift** — assertion 1d would have passed vacuously. *This is the exact "a check that could not fail" trap the
   svelte lane found in its own seam probe.* Fixed by adding a leading comment block, and 1d now **FAILS on a
   zero offset** rather than passing.
2. **The database path was guessed** (`<project>/.bb/brain.db`, then `~/.bb/...`). Both wrong: the production path
   honours **`BB_DATA_DIR`** (`bb-data-dir.ts:11`) and stores under `<BB_DATA_DIR>/projects/<id>/brain.db`.
   **A probe that cannot find the database reports an environment fault as a measurement failure.** It also could
   never have worked here — the sandbox refuses `~/.bb`.
3. **The CSS census was counted by one spelling** (`.%`), which does not match how this lane stores selectors, so
   it read zero and would have "proved" a zero from an empty population.

## Item 4 is a NOTE, not a pass, and the reason matters

The probe project genuinely contains `<style>` blocks in both files. The stored symbol table holds **exactly six
names — `Child`, `Parent`, `doubled`, `helper`, `sharedValue`, `tripled` — and not one selector.**

**So there is no "CSS facts lost at the seam": vue's `<style>` block produces no SYMBOL channel for them to be
lost from at all.** That is a property of the symbol side, not of the seam, and **a zero against an empty census
proves nothing** — which is why it is recorded as a note and not scored. The two zeros that cannot be told apart
are exactly what this campaign has refused to conflate twice already.

**Open follow-up, named and not inflated:** whether a vue `<style>` block is *supposed* to publish selector
symbols is a separate question about the symbol channel, not about this seam. Nothing in the four lanes' fixtures
requires it, so it is not a defect claim — it is an unasked question, and it is written down as one.
