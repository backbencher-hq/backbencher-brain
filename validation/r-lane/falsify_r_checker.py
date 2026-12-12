#!/usr/bin/env python3
"""
FALSIFICATION for the r whole-population checker.

The campaign's rule (#6 in the objective, learned in 10 of 11 lanes): A PER-ROW CHECKER MUST BE
FALSIFIED BEFORE ITS NUMBER IS RECORDED. A checker that has only ever printed 0.1% has not been
shown to be able to print anything else.

This does that in BOTH directions, because the two failure modes are opposite:

  PLANT-TARGET  take rows the checker called OK and repoint them at a KNOWN-WRONG declaration of the
                same name. Every one must become WRONG. A checker that still says OK cannot see a
                binding defect at all — that is the swift lane's defect (it asked "does this name
                exist in this file" instead of "is anything of that name callable").

  PLANT-TEXT    take rows the checker called OK and corrupt the SOURCE the verdict was read from, so
                the evidence no longer supports the row. Every one must stop reading OK. A checker
                that still says OK is not reading the source at all — that is the elixir lane's
                defect (2,907/2,907, an oracle built from the store it was judging).

  CONTROL-OPEN  a clean re-read must return the ORIGINAL verdicts, so the plants — not the harness —
                are what moved the number.

A plant that lands on UNVERIFIABLE is a REFUSAL, not a catch, and is counted separately: the java
lane's control once reported 151 false passes by scoring a refusal as a catch.

Usage:
  python3 falsify_r_checker.py --db <brain.db> --corpus .corpus3/r-oz [--n 200]
"""
import argparse, collections, importlib.util, json, os, random, re, sqlite3, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))


def m_bare(name):
    """Strip the generator's `()` signature suffix — the SOURCE never writes it."""
    if name.endswith("()"):
        return name[:-2]
    i = name.find("(")
    return name[:i] if i > 0 else name


def load_mod():
    spec = importlib.util.spec_from_file_location(
        "v", os.path.join(HERE, "verify_r_whole_population.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def run(mod, db_path, corpus, rows_override=None):
    """Execute the checker's own verdict loop and return {row_id: verdict}.

    This does NOT reimplement the rules. It imports them, so a plant that fools the checker fools
    this control too — which is the point: an independent reimplementation would pass while the real
    instrument was blind.
    """
    import io, contextlib
    out = tempfile.NamedTemporaryFile(suffix=".json", delete=False)
    out.close()
    argv = ["verify", "--db", db_path, "--corpus", corpus, "--json", out.name, "--emit-verdicts"]
    old = sys.argv
    sys.argv = argv
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            mod.main()
    finally:
        sys.argv = old
    d = json.load(open(out.name))
    os.unlink(out.name)
    return d["verdicts"] or {}, d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--n", type=int, default=200)
    ap.add_argument("--seed", type=int, default=20261210)
    ap.add_argument("--json")
    a = ap.parse_args()

    mod = load_mod()
    random.seed(a.seed)

    # ── 1. the honest baseline ────────────────────────────────────────────────────────────────────
    base, base_doc = run(mod, a.db, a.corpus)
    tot = base_doc["totals"]
    print(f"BASELINE : {tot['wrong']} WRONG of {tot['decided']:,} decided"
          f" ({tot['wrongRateOfDecided']*100:.4f}%), {tot['unverifiable']} unverifiable")
    ok_ids = [k for k, v in base.items() if v == "ok"]
    if len(ok_ids) < a.n:
        print(f"REFUSED — only {len(ok_ids)} OK rows, need {a.n}")
        return 2

    # ── 2. PLANT-TARGET — repoint OK rows at a DIFFERENT-NAMED declaration ──────────────────────
    #
    # THE FIRST VERSION OF THIS PLANT WAS WRONG AND REPORTED 129 FALSE PASSES ON A CORRECT CHECKER.
    # It repointed each row at a same-named declaration in ANOTHER FILE. But 5,100 of 9,166 `uses`
    # rows, 3,944 of 7,698 `contains` rows and 2,805 of 6,507 `calls` rows have their target name
    # declared in more than one file, and for those types the checker's entire contract is NAME
    # PRESENCE. A same-name plant preserves the only evidence the test reads, so "still OK" was the
    # checker behaving correctly — the plant was not a defect.
    #
    # The real defect signature is a binding to a declaration whose NAME IS NOT THE ONE THE SOURCE
    # USES. That is what the java lane's `Joiner.size` case was. So the plant repoints at a symbol
    # with a DIFFERENT name, which is exactly the class a name-based checker exists to catch.
    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()
    rows = c.execute("""
        SELECT r.id, r.target_symbol_id, r.relationship_type
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_file  f  ON f.id  = ss.file_id
         WHERE r.target_symbol_id IS NOT NULL AND f.language = 'r'
    """).fetchall()

    # A pool of real symbols to repoint at, preferring ones whose name does NOT occur in the source
    # line (those are the strongest plants: no level of name matching can absolve them).
    pool = c.execute("SELECT id, name FROM brain_symbol ORDER BY id").fetchall()
    usable = [r for r in rows if r[0] in base and base[r[0]] == "ok"]
    random.shuffle(usable)
    random.shuffle(pool)

    plant_target = []          # (row_id, wrong_target, planted_name)
    pi = 0
    for rid, tgt, rt in usable:
        if len(plant_target) >= a.n:
            break
        trow = c.execute("SELECT name FROM brain_symbol WHERE id = ?", (tgt,)).fetchone()
        line = c.execute("""SELECT r.line_number, f.relative_path FROM brain_relationship r
                 JOIN brain_symbol ss ON ss.id = r.source_symbol_id
                 JOIN brain_file f ON f.id = ss.file_id WHERE r.id = ?""", (rid,)).fetchone()
        if not trow or not line or not line[0] or not line[1]:
            continue
        orig = m_bare(trow[0])
        # THE PLANTED NAME MUST NOT OCCUR ON THE SOURCE LINE.
        #
        # A name-presence test cannot distinguish a binding to `to` when the line genuinely contains
        # the word `to`. Planting such a name would measure an ambiguity of the corpus, not a defect
        # of the checker. The first version did exactly that and reported 6 "false passes" that were
        # plants pointing at one- and two-character tokens (`i`, `d`, `to`, `data`).
        try:
            src_lines = open(os.path.join(a.corpus, line[1]), encoding="utf-8",
                             errors="replace").read().splitlines()
            src_line = src_lines[line[0] - 1] if line[0] <= len(src_lines) else ""
        except OSError:
            continue
        while pi < len(pool):
            cand_id, cand_name = pool[pi]
            pi += 1
            if cand_id == tgt or m_bare(cand_name) == orig:
                continue
            # THE BOUNDARY MUST BE THE CHECKER'S OWN, OR THE PLANT IS INVALID.
            #
            # This filter exists to reject plants whose name already occurs on the source line —
            # such a plant would measure an ambiguity of the corpus, not a defect of the checker.
            # It previously used `(?<![A-Za-z0-9_$]) ... (?![A-Za-z0-9_$])`, which treats `$` as part
            # of an identifier. The checker's `occurrences()` uses `[A-Za-z0-9_.]` and does NOT: for
            # it, `x$breaks` DOES contain the name `x` (as a `$` member access).
            #
            # The asymmetry produced a false FALSIFICATION FAILURE. Planting the name `x` on
            # `R/bin.R:32` (`n <- length(x$breaks)`) passed the filter — the filter believed `x` was
            # absent, because the next character is `$` — yet the checker correctly reported the name
            # present and kept the row OK. Measured: 1 survivor of 200 on the post-guard store, and
            # the PRE-FIX checker behaves identically, so the backtick fix is not implicated. The
            # defect is latent and only surfaced once the population shrank to 820 rows (the
            # round-1 store drew a plant set that happened not to contain such a pair).
            #
            # Fixed by copying the checker's boundary verbatim, so the two cannot disagree.
            if re.search(r"(?<![A-Za-z0-9_.])" + re.escape(m_bare(cand_name)) + r"(?![A-Za-z0-9_.])",
                         src_line):
                continue                     # would be a legitimate name match; not a defect
            plant_target.append((rid, cand_id, cand_name))
            break
        if pi >= len(pool):
            break
    c.close()

    print(f"PLANT-TARGET: {len(plant_target)} OK rows repointed at a DIFFERENT-NAMED declaration "
          f"(the defect signature a name test exists to catch)")

    tmp = tempfile.mkdtemp()
    plant_db = os.path.join(tmp, "brain.db")
    # A byte copy, then UPDATE — never a write to the measured store.
    import shutil
    shutil.copy2(a.db, plant_db)
    w = sqlite3.connect(plant_db)
    w.executemany("UPDATE brain_relationship SET target_symbol_id = ? WHERE id = ?",
                  [(newt, rid) for rid, newt, _nm in plant_target])
    w.commit()
    w.close()

    pt_verdicts, _ = run(mod, plant_db, a.corpus)
    caught = sum(1 for rid, _t, _n in plant_target if pt_verdicts.get(rid) == "wrong")
    refused = sum(1 for rid, _t, _n in plant_target if pt_verdicts.get(rid) == "unverifiable")
    passed = sum(1 for rid, _t, _n in plant_target if pt_verdicts.get(rid) == "ok")
    print(f"  caught-as-WRONG        : {caught}/{len(plant_target)}")
    print(f"  refused-as-UNVERIFIABLE: {refused}  (a refusal to vouch — neither catch nor pass)")
    print(f"  STILL-OK               : {passed}  <- every one of these is a FALSE PASS")
    for rid, _t, _n in plant_target:
        if pt_verdicts.get(rid) == "ok":
            rt = next((r[2] for r in rows if r[0] == rid), "?")
            print(f"      survivor: {rid}  type={rt}  planted={_n}")
    target_ok = passed == 0 and caught > 0

    # ── 3. PLANT-TEXT — corrupt the SOURCE the verdict was read from ────────────────────────────
    #
    # The store is untouched; the corpus copy's source lines are emptied. A checker that reads source
    # must stop calling those rows OK. A checker reading only the store keeps saying OK.
    corpus_copy = os.path.join(tmp, "corpus")
    if os.path.exists(corpus_copy):
        shutil.rmtree(corpus_copy)
    shutil.copytree(a.corpus, corpus_copy)

    # Pick OK rows and blank the exact line each verdict was read from.
    #
    # ONLY rows whose verdict actually READS THE ROW'S LINE are eligible. Three exclusions, each
    # measured rather than assumed:
    #
    #   contains    decided by the owner link in the STORE and never opens the source, so blanking a
    #               line cannot and should not move it.
    #   overrides   decided by the supertype clause on the DECLARATION line or the ENCLOSING CONTRACT's
    #               header — not by the row's line. Blanking the row's line leaves the header intact and
    #               the verdict correctly unchanged; the first version counted those 6 as false passes.
    #   implements  decided by the SOURCE SYMBOL'S OWN NAME (`generic.class <- function(...)`), read
    #               from brain_symbol, not from the row's line. Nine rows survived for exactly this
    #               reason, and they are correct non-reads, not false passes.
    #
    # A control must plant into the evidence path the check uses, or it measures nothing.
    SOURCE_DECIDED = {"calls", "uses", "references", "imports", "extends",
                      "exports", "decorates", "instantiates"}
    txt_plant = []
    for rid, tgt, rt in usable:
        if len(txt_plant) >= a.n:
            break
        if rt not in SOURCE_DECIDED:
            continue
        row = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True).execute(
            """SELECT r.line_number, f.relative_path FROM brain_relationship r
                 JOIN brain_symbol ss ON ss.id = r.source_symbol_id
                 JOIN brain_file f ON f.id = ss.file_id WHERE r.id = ?""", (rid,)).fetchone()
        if not row or not row[0] or not row[1]:
            continue
        txt_plant.append((rid, row[1], row[0]))
    for _rid, rel, line in txt_plant:
        p = os.path.join(corpus_copy, rel)
        try:
            ls = open(p, encoding="utf-8", errors="replace").read().splitlines()
        except OSError:
            continue
        if 1 <= line <= len(ls):
            ls[line - 1] = "// planted: evidence removed"
        open(p, "w", encoding="utf-8").write("\n".join(ls))

    pt2, _ = run(mod, a.db, corpus_copy)
    stopped = sum(1 for rid, _, _ in txt_plant if pt2.get(rid) != "ok")
    still = sum(1 for rid, _, _ in txt_plant if pt2.get(rid) == "ok")
    print(f"\nPLANT-TEXT  : {len(txt_plant)} OK rows whose evidence line was blanked in a corpus copy")
    print(f"  stopped reading OK : {stopped}/{len(txt_plant)}")
    print(f"  STILL-OK           : {still}  <- every one of these is a FALSE PASS")
    for rid, rel, ln in txt_plant:
        if pt2.get(rid) == "ok":
            rt = next((r[2] for r in rows if r[0] == rid), "?")
            print(f"      survivor: {rid}  type={rt}  at {rel}:{ln}")
    text_ok = still == 0 and stopped > 0

    # ── 4. CONTROL-OPEN — the unplanted run must reproduce the baseline ─────────────────────────
    again, _ = run(mod, a.db, a.corpus)
    same = sum(1 for k, v in base.items() if again.get(k) == v)
    print(f"\nCONTROL-OPEN: {same}/{len(base)} verdicts reproduce exactly on an unplanted re-read")
    ctrl_ok = same == len(base)

    shutil.rmtree(tmp, ignore_errors=True)

    passed_all = target_ok and text_ok and ctrl_ok
    print()
    print("=" * 78)
    print(f"FALSIFICATION: {'PASS' if passed_all else 'FAIL'}  "
          f"(target={'PASS' if target_ok else 'FAIL'}, "
          f"text={'PASS' if text_ok else 'FAIL'}, "
          f"control={'PASS' if ctrl_ok else 'FAIL'})")
    print("=" * 78)

    if a.json:
        json.dump({"baseline": {"wrong": tot["wrong"], "decided": tot["decided"],
                                "rate": tot["wrongRateOfDecided"]},
                   "plantTarget": {"n": len(plant_target), "caught": caught,
                                   "refused": refused, "falsePasses": passed},
                   "plantText": {"n": len(txt_plant), "stopped": stopped,
                                 "falsePasses": still},
                   "controlOpen": {"matched": same, "of": len(base)},
                   "pass": passed_all}, open(a.json, "w"), indent=1)
        print(f"json -> {a.json}")
    return 0 if passed_all else 1


if __name__ == "__main__":
    sys.exit(main())
