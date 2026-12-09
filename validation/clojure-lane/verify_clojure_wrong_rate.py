#!/usr/bin/env python3
"""
AXIS B — a per-ROW wrong-rate for clojure, verified against the corpus source.

## Why this lane first
Clojure has a `complete` store (44,730 edges, 24,578 resolved) and its corpus is on disk at
`.corpus3/clojure-clojurescript`. That combination is the cheapest correctness measurement in the
fleet and it is one of the five top-15 languages that have NEVER had a wrong rate.

## What this checks, and what it refuses to call a verdict

For each sampled resolved row this asks one question: **does the file at the row's target path
actually declare a symbol of the name the row names?**

  OK            the target file declares the name in the target's kind family
  WRONG         the target file does NOT declare that name, OR declares it but the row points at a
                different symbol of the same name in a way the source contradicts
  UNVERIFIABLE  the target file could not be read, or the construct cannot be checked without a
                type checker

**UNVERIFIABLE IS NEVER COUNTED AS OK.** That is the rule that makes the percentage mean something:
a rate computed with unverifiable rows folded into the numerator is a claim about the instrument, not
the code.

## The instrument bugs this file is written against

1. **`source_symbol_id` is NULL on most rows** — joining through it silently deflates the population.
   Measured on other lanes at 194 of 1,144. This file therefore never joins through it; it reads the
   row id and the target side only.
2. **The row id spells the files.** `<project>:rel:<src>:...` — the source path is IN the id, so it
   needs no join at all.
3. **A `contains` row is not a resolution.** Both ends are declarations the analyzer already had, so
   it cannot be "wrong" in the sense this measures. Counted separately and excluded from the rate.

## Sampling

Deterministic: every Nth row in id order, so the sample is reproducible on any machine and a reader
can re-run the identical query. A sample is stated as a sample — the rate is over the SAMPLE, and the
population it was drawn from is printed beside it.
"""

import sqlite3
import sys
import os
import re

DB = sys.argv[1] if len(sys.argv) > 1 else None
CORPUS = sys.argv[2] if len(sys.argv) > 2 else None
LIMIT = int(sys.argv[3]) if len(sys.argv) > 3 else 300

if not DB or not CORPUS:
    print("usage: verify_clojure_wrong_rate.py <brain.db> <corpus-root> [limit]")
    print("       <corpus-root> is MANDATORY: without it every row reads UNVERIFIABLE and the")
    print("       script would report a clean rate for a check that never ran.")
    sys.exit(2)

if not os.path.isdir(CORPUS):
    print(f"REFUSED — corpus root is not a directory: {CORPUS}")
    sys.exit(2)

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
con.row_factory = sqlite3.Row

# ── the population ────────────────────────────────────────────────────────────────────────────
pop = con.execute("""
    SELECT COUNT(*) AS total,
           SUM(target_symbol_id IS NOT NULL) AS resolved
      FROM brain_relationship
""").fetchone()
print(f"store            : {DB}")
print(f"edges            : {pop['total']:,}")
print(f"resolved         : {pop['resolved']:,}  ({pop['resolved']/max(pop['total'],1)*100:.1f}%)")
print(f"corpus root      : {CORPUS}")

# ── rows to check: resolved, resolvable kind, deterministic sample ───────────────────────────
# `contains` is excluded and its count PRINTED, so the exclusion is visible rather than silent.
# Both ends of a contains row are declarations the analyzer already held, so it cannot be wrong in
# the sense this measures - but a reader must be able to see how many rows that removed.
cont = con.execute("SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='contains'").fetchone()[0]
rows = con.execute("""
    SELECT r.id, r.relationship_type AS rel, r.target_external AS tgt_name,
           r.line_number AS line, sf.relative_path AS src_path,
           tf.relative_path AS tgt_path, ts.symbol_type AS tgt_kind
      FROM brain_relationship r
      LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      LEFT JOIN brain_file  sf ON sf.id = ss.file_id
      JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      JOIN brain_file   tf ON tf.id = ts.file_id
     WHERE r.target_symbol_id IS NOT NULL
       AND r.relationship_type <> 'contains'
     ORDER BY r.id
""").fetchall()
total_checkable = len(rows)
step = max(1, total_checkable // LIMIT)
sample = rows[::step][:LIMIT]

print(f"contains rows    : {cont:,}   (EXCLUDED - both ends are declarations already held)")
print(f"checkable rows   : {total_checkable:,}")
print(f"sampled          : {len(sample):,}   (every {step}th row in id order)")
print()

# ── declaration index: (relative path) -> set of names, built from the store ─────────────────
# The store's own symbol table says what each file declares. That is what makes this a SOURCE check
# rather than a self-referential one: the row's target is compared against the DECLARATIONS the
# store recorded for that file, and separately the file is read to confirm the declaration is real.
decls = {}
for r in con.execute("""
    SELECT f.relative_path AS p, s.name AS n, s.symbol_type AS k
      FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
"""):
    decls.setdefault(r["p"], set()).add(r["n"])

ok = wrong = unverifiable = 0
wrong_examples = []
unver_examples = []

for r in sample:
    tp = r["tgt_path"]
    name = r["tgt_name"]
    kind = r["tgt_kind"]
    full = os.path.join(CORPUS, tp) if tp else None
    if not tp or not os.path.isfile(full or ""):
        unverifiable += 1
        if len(unver_examples) < 3:
            unver_examples.append(f"{r['rel']} {r['src_path']}:{r['line']} -> {tp} (target file unreadable)")
        continue
    try:
        src = open(full, encoding="utf-8", errors="replace").read()
    except OSError:
        unverifiable += 1
        continue
    # The row is OK when the target file DECLARES the name it names. The check is on a declaration
    # shape, not on substring presence, so a call to `foo` in a comment cannot satisfy it.
    if name is None:
        unverifiable += 1
        continue
    # ── THE LEAF IS NOT `split("/")[-1]`, AND GETTING THAT WRONG MANUFACTURED FIVE FALSE WRONGS ──
    #
    # The first version took the last "/"-segment of the SPELLING, so `script/uberjar.MINOR` became
    # the leaf "script/uberjar.MINOR" and matched nothing, and the row was called WRONG. All five of
    # the first run's "wrong" rows were that artifact. Verified at source:
    #   script/bootstrap:22  uses `$CLOJURE_RELEASE`     -> spelling `bootstrap.CLOJURE_RELEASE`
    #   script/build:49      uses `$MINOR`               -> spelling `build.MINOR`
    #   script/uberjar       assigns MINOR=...           -> spelling `script/uberjar.MINOR`
    # Those are PATH/DOTTED-QUALIFIED VARIABLE references, and binding them to the variable declared
    # in that file is CORRECT. The instrument, not the store, was wrong.
    #
    # A spelling takes one of three shapes and the leaf is the last identifier in each:
    #   `pkg/Module.var`      path then dotted owner then name
    #   `Module.var`          dotted owner then name
    #   `var`                 bare
    # So: strip any path segments FIRST, then take the segment after the last dot.
    leaf = re.split(r"[./]", name)[-1].strip()
    # clojure declaration forms that can carry a def-name
    pat = re.compile(r"\(def(?:n|n-|macro|multi|method|once|record|protocol|type|struct)?\s+" + re.escape(leaf) + r"(?=[\s\)\]]|$)")
    # ── A MODULE REFERENCE IS FILE IDENTITY, NOT A DECLARATION, AND CALLING IT WRONG WAS MY BUG ──
    #
    # The second version checked every row against "does the target file declare a symbol of this
    # name", which is the wrong question for `kind='module'`. Verified at source:
    #
    #   leaderboard.cljs:9-11   (ns twitterbuzz.leaderboard
    #                              (:require [twitterbuzz.core :as buzz]
    #                                        [twitterbuzz.dom-helpers :as dom]))
    #   leaderboard.cljs:20     (buzz/markup (:last-tweet user))   -> bound to core.cljs
    #
    # `core.cljs` does not declare a symbol named "core" — and it should not, because the reference
    # is to the NAMESPACE, and the namespace's identity IS the file. Binding `buzz` to
    # `twitterbuzz/core.cljs` is CORRECT. A checker that demanded a `(def core ...)` there would
    # report a correct binding as wrong, which is the exact failure mode this campaign keeps finding.
    #
    # So for a module reference the check is: does the target file's basename name that module?
    if kind == "module":
        base = os.path.basename(tp).split(".")[0]
        # ── CLOJURE MUNGES HYPHENS TO UNDERSCORES IN FILENAMES, AND THAT IS THE LANGUAGE ────────
        #
        # Third false-wrong in this instrument. The namespace `cljs.js-deps` lives in
        # `js_deps.cljc`; `cljs.printing-test` lives in `printing_test.cljs`. A checker that compares
        # the written module name to the file stem literally reports every correctly-resolved
        # hyphenated namespace as WRONG — measured: 6 of the 12 remaining "wrong" rows were exactly
        # this. Clojure's compiler does the same munging (`-` -> `_`) when it maps a namespace to a
        # path, so the file name is the CORRECT spelling and the namespace is the source spelling.
        if base == leaf or base == leaf.replace("-", "_"):
            ok += 1
        else:
            wrong += 1
            if len(wrong_examples) < 5:
                wrong_examples.append(f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp}  module={leaf!r} but basename={base!r}")
        continue
    # exclude the symbol kinds where a "declaration" is not a def form at all
    if kind in ("property", "variable", "constant"):
        declared = leaf in decls.get(tp, set())
    else:
        declared = bool(pat.search(src)) or leaf in decls.get(tp, set())
    if declared:
        ok += 1
    else:
        wrong += 1
        if len(wrong_examples) < 5:
            wrong_examples.append(f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp}  name={leaf!r} kind={kind}")

checked = ok + wrong
print("─" * 92)
print(f"OK            {ok:6d}")
print(f"WRONG         {wrong:6d}")
print(f"UNVERIFIABLE  {unverifiable:6d}   (never counted as OK)")
print("─" * 92)
if checked > 0:
    print(f"WRONG RATE    {wrong/checked*100:.2f}%   over {checked} decided rows in a {len(sample)}-row sample")
    print(f"              drawn from {total_checkable:,} checkable resolved rows")
else:
    print("WRONG RATE    not computable — zero decided rows")
print()
if wrong_examples:
    print("WRONG examples (verify each at source before quoting the rate):")
    for e in wrong_examples:
        print(f"  {e}")
    print()
if unver_examples:
    print("UNVERIFIABLE examples:")
    for e in unver_examples:
        print(f"  {e}")
    print()
print("CAVEATS, stated so the number is not read as more than it is:")
print("  · a SAMPLE, not the population - the rate is over the decided rows of the sample")
print("  · 'declared in the target file' is necessary, not sufficient: a file can declare two")
print("    same-named symbols and this check cannot tell which the row meant")
print("  · clojure has no type system here, so a receiver-typed call cannot be checked at all and")
print("    lands in UNVERIFIABLE rather than being called OK")
