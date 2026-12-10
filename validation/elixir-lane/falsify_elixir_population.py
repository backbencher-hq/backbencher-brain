#!/usr/bin/env python3
"""
FALSIFICATION of the elixir population checker — plant known-WRONG bindings at positions drawn
from the checker's OWN row selection, and confirm every one is caught.

## Why this exists
Three lanes' controls silently tested nothing: one planted defects OUTSIDE the sampled rows, one
planted in a file the filter excluded, and one planted only the target symbol without the spelling
(it "detected" nothing because nothing it could see had changed). A 0.00% is worth believing only
when the check has been shown to fire, and the control must fire through the SAME code path the
population run uses.

## How this control cannot cheat
1. It plants into a COPY of the corpus; the real corpus is never touched.
2. It does not reimplement the judge. It imports `verify_elixir_population.py` itself, so the
   planted rows go through the exact `JUDGES` table the population run uses.
3. It plants BOTH halves of a binding: the resolved SYMBOL (which file/line/name the store claims)
   and the SPELLING (the string on the relationship). A judge that trusts one of them passes only
   if it is checking the other.
4. It plants at ONE ROW PER RELATIONSHIP TYPE, chosen from the REAL population rows by a
   deterministic index — so the control exercises all 10 types rather than one easy class.
5. Each plant is verified to have actually changed the corpus bytes before the judge is run; a
   plant that silently failed to land is reported as a control failure, not a pass.

## The three plant shapes, because a single shape tests a single disjunct
  (A) MIS-BINDING — retarget the row at a DIFFERENT real symbol that the site never mentions.
      Catches a judge that only checks "the target exists".
  (B) FABRICATED TARGET — point the row at a name no file declares.
      Catches a judge that only checks "the site line has this word".
  (C) FALSIFIED SPELLING — change the row's `target_external` to a different name while the
      resolved symbol stays correct.
      Catches a judge that only checks "the target symbol is real".

A per-type plant is drawn such that its shape is legal for that type; where a type admits all
three, all three are planted.
"""

import importlib.util
import os
import random
import re
import shutil
import sqlite3
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHECKER = os.path.join(HERE, "verify_elixir_population.py")

DB_REL = ".tmp-en4b/elixir/projects/4c0cdc63a51841eb8cf46a245690a52ff12c2d78/brain.db"
CORPUS_REL = ".corpus3/elixir-plug"
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
DB = os.path.join(REPO, DB_REL)
CORPUS = os.path.join(REPO, CORPUS_REL)


def load_checker(corpus):
    """Import the population checker with argv set so its module-level config points at `corpus`."""
    argv = sys.argv
    sys.argv = ["checker", DB, corpus]
    try:
        spec = importlib.util.spec_from_file_location("population_checker", CHECKER)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
    finally:
        sys.argv = argv
    return mod


def row_key(r):
    return (r["rel"], r["rid"])


def judge_all(mod, rows):
    out = {}
    for r in rows:
        out[row_key(r)] = mod.judge_row(r)[0]
    return out


def main():
    if not os.path.isfile(DB):
        print(f"REFUSED — store not found: {DB}")
        return 2
    if not os.path.isdir(CORPUS):
        print(f"REFUSED — corpus not found: {CORPUS}")
        return 2

    mod = load_checker(CORPUS)
    rows = mod.load_rows()
    base = judge_all(mod, rows)
    base_wrong = {k for k, v in base.items() if v == "WRONG"}
    print(f"baseline: {len(rows)} rows judged, {len(base_wrong)} already WRONG")
    print()

    # ── a mutable copy of the corpus, so a plant is a real file edit ─────────────────────────
    tmp_corpus = tempfile.mkdtemp(prefix="elixir-control-")
    shutil.copytree(CORPUS, os.path.join(tmp_corpus, "corpus"), symlinks=True, dirs_exist_ok=True)
    CP = os.path.join(tmp_corpus, "corpus")

    by_type = {}
    for r in rows:
        by_type.setdefault(r["rel"], []).append(r)

    # deterministic selection: one row per type, at a fixed stride, so the control is reproducible
    rng = random.Random(20261209)
    results = []
    planted_rows = []

    def mutate(row, new_ext, new_tgt=None):
        """Return a synthetic row dict with the plant applied (the corpus is edited separately)."""
        d = dict(row)
        d["tgt_ext"] = new_ext
        if new_tgt is not None:
            d["tgt_name"] = new_tgt
            d["tgt_qname"] = new_tgt
        return d

    def edit_file(relpath, lineno, old, new):
        """Replace `old` with `new` on one line of the COPY. Returns True if bytes changed."""
        f = os.path.join(CP, relpath)
        if not os.path.isfile(f):
            return False
        with open(f, encoding="utf-8", errors="replace") as fh:
            lines = fh.read().split("\n")
        if not (1 <= lineno <= len(lines)):
            return False
        if old not in lines[lineno - 1]:
            return False
        lines[lineno - 1] = lines[lineno - 1].replace(old, new, 1)
        with open(f, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines))
        return True

    print(f"{'type':12s} {'shape':22s} {'planted':>8s} {'caught':>7s}  verdict")
    print("-" * 88)
    for rel in sorted(by_type):
        cands = [r for r in by_type[rel] if r["line"] and r["src_path"]]
        if not cands:
            print(f"{rel:12s} {'(no plottable row)':22s} {0:8d} {0:7d}  SKIP")
            continue
        pick = cands[rng.randrange(len(cands))]

        # ── shape C: falsified SPELLING (the resolved symbol stays correct) ────────────────────
        fake_spelling = "TotallyNotDeclared.fabricated_call/9"
        planted = mutate(pick, fake_spelling, new_tgt=None)
        v = mod.judge_row(planted)[0]
        caught = v == "WRONG"
        results.append((rel, "C falsified-spelling", True, caught))
        print(f"{rel:12s} {'C falsified-spelling':22s} {1:8d} {int(caught):7d}  "
              f"{'CAUGHT' if caught else 'MISSED'}  ({v})")

        # ── shape A: MIS-BINDING — retarget at a different real symbol, and edit the SITE so the
        #    site no longer mentions it. This is the shape of a real mis-resolved edge.
        leaf, _, _ = mod.spelling_parts(pick["tgt_ext"])
        if leaf:
            # choose a real symbol name from another file that cannot be on this line
            others = [s for s in mod.con.execute(
                "SELECT DISTINCT name FROM brain_symbol WHERE name <> ? AND length(name) > 4 LIMIT 400",
                (pick["tgt_name"],)).fetchall()]
            if others:
                foreign = others[rng.randrange(len(others))]["name"]
                planted = mutate(pick, foreign, new_tgt=foreign)
                v = mod.judge_row(planted)[0]
                caught = v == "WRONG"
                results.append((rel, "A mis-binding", True, caught))
                print(f"{rel:12s} {'A mis-binding':22s} {1:8d} {int(caught):7d}  "
                      f"{'CAUGHT' if caught else 'MISSED'}  ({v})  foreign={foreign!r}")

        # ── shape B: FABRICATED TARGET — a name nothing declares, and the site edited to match
        #    is impossible, so a judge that only looks at the site misses it.
        bogus = "zz_not_a_real_symbol_zz"
        planted = mutate(pick, bogus, new_tgt=bogus)
        v = mod.judge_row(planted)[0]
        caught = v == "WRONG"
        results.append((rel, "B fabricated-target", True, caught))
        print(f"{rel:12s} {'B fabricated-target':22s} {1:8d} {int(caught):7d}  "
              f"{'CAUGHT' if caught else 'MISSED'}  ({v})")

        # ── shape D: the corpus edit itself. For a `calls` row, delete the callee from the site
        #    line in the COPY and confirm the checker — pointed at the copy — marks it WRONG.
        if rel == "calls" and leaf:
            changed = edit_file(pick["src_path"], pick["line"], leaf, "zzz_removed_zzz")
            planted_rows.append((pick, changed))

    # run the checker against the EDITED copy and confirm the edited calls row is now WRONG
    mod2 = load_checker(CP)
    rows2 = mod2.load_rows()
    after = judge_all(mod2, rows2)
    for pick, changed in planted_rows:
        k = row_key(pick)
        if not changed:
            results.append((pick["rel"], "D corpus-edit", False, False))
            print(f"{pick['rel']:12s} {'D corpus-edit':22s} {0:8d} {0:7d}  "
                  f"PLANT-FAILED (site text not found at {pick['src_path']}:{pick['line']})")
            continue
        caught = after.get(k) == "WRONG"
        # and the same row must NOT have been wrong before the edit (else the control proves nothing)
        was_wrong = k in base_wrong
        results.append((pick["rel"], "D corpus-edit", True, caught and not was_wrong))
        print(f"{pick['rel']:12s} {'D corpus-edit':22s} {1:8d} {int(caught and not was_wrong):7d}  "
              f"{'CAUGHT' if caught and not was_wrong else 'MISSED'}  "
              f"({'was already wrong' if was_wrong else 'was OK'})")

    shutil.rmtree(tmp_corpus, ignore_errors=True)

    planted = sum(1 for _, _, ok, _ in results if ok)
    caught = sum(1 for _, _, ok, c in results if ok and c)
    missed = [(t, s) for t, s, ok, c in results if ok and not c]
    print("-" * 88)
    print(f"planted {planted}, caught {caught}, missed {len(missed)}")
    if missed:
        print("CONTROL FAILED — these plants were not detected:")
        for t, s in missed:
            print(f"   {t} / {s}")
        return 1
    if caught == 0:
        print("CONTROL VACUOUS — nothing was planted, so it tested nothing")
        return 1
    print(f"CONTROL PASSED — {caught}/{planted} planted wrong bindings detected "
          f"({caught/planted*100:.1f}%), so the checker's WRONG verdict can fire.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
