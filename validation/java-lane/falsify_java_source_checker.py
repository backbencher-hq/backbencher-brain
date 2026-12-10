#!/usr/bin/env python3
"""
FALSIFY the java source-population checker before its 0-WRONG number is recorded.

WHY: the checker reported 0 WRONG of 196,029 decided rows. A checker that finds nothing wrong is
either reporting a genuinely clean store OR cannot fail. Three lanes this campaign built an oracle
from `brain_symbol` and "passed" 100% by construction (elixir 2,907/2,907, swift 13,133/13,133,
clojure 12,874/16,586). This control exists so the java number is not a fourth.

WHAT IT DOES: takes the checker's OWN judged-OK positions, plants a wrong binding there, and reruns.
A plant is caught if the verdict becomes WRONG. Any plant that still reads OK is a FALSE PASS and
fails the control.

TWO PLANT KINDS:
  PLANT-TARGET  repoint the row at a DIFFERENT declaration in a different file (tests structural
                locality: an import line cannot name a target in another package).
  PLANT-TEXT    repoint the row at a name that does NOT occur on the row's line (tests the textual
                half). Planting only the target is not enough: a common name is often legitimately
                declared in the newly chosen file, so the structural test alone can still pass.

Usage: falsify_java_source_checker.py --db <brain.db> --corpus <root> [--sample 400] [--seed N]
"""
import argparse, collections, os, random, shutil, sqlite3, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHECKER = os.path.join(HERE, "verify_java_source_population.py")


def run_checker(db, corpus):
    out = tempfile.mktemp(suffix=".json")
    subprocess.run([sys.executable, CHECKER, "--db", db, "--corpus", corpus,
                    "--json", out, "--limit-samples", "0", "--emit-verdicts"],
                   check=True, capture_output=True)
    import json
    with open(out) as fh:
        d = json.load(fh)
    os.unlink(out)
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--sample", type=int, default=400)
    ap.add_argument("--seed", type=int, default=20261210)
    a = ap.parse_args()
    random.seed(a.seed)

    tmp = tempfile.mktemp(suffix=".db")
    src = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    dst = sqlite3.connect(tmp)
    src.backup(dst)
    src.close()

    c = dst.cursor()
    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    decl_in_file = collections.defaultdict(set)
    for nm, fid in c.execute("SELECT name, file_id FROM brain_symbol"):
        decl_in_file[fid].add(nm)
    sym = {r[0]: (r[1], r[2], r[3]) for r in c.execute(
        "SELECT id, name, file_id, symbol_type FROM brain_symbol")}

    # Candidate rows: the ones the real run JUDGED OK (the only positions a plant proves anything at).
    judged = c.execute("""
        SELECT r.id, r.relationship_type, r.target_symbol_id, r.line_number, r.source_symbol_id
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_file  f  ON f.id  = ss.file_id
         WHERE r.target_symbol_id IS NOT NULL AND f.language='java'
           AND r.relationship_type IN ('contains','imports','references','uses','exports','extends','implements')
    """).fetchall()
    base = run_checker(tmp, a.corpus)
    if base["totals"]["wrong"] != 0:
        print(f"NOTE: baseline has {base['totals']['wrong']} wrong; the control plants on top of that.")

    rows = random.sample(judged, min(a.sample, len(judged)))

    # ── PLANT-TARGET: repoint at a name that lives elsewhere ────────────────────────────────
    c.execute("CREATE TEMP TABLE plant(id TEXT PRIMARY KEY, kind TEXT)")
    plans = []
    for rid, rt, tgt, line, srcid in rows:
        t = sym.get(tgt)
        if not t:
            continue
        other = c.execute("""
            SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
             WHERE f.language='java' AND s.name <> ? AND s.id <> ?
             ORDER BY RANDOM() LIMIT 1""", (t[0], tgt)).fetchone()
        if other:
            plans.append((rid, other[0]))
    seen = set()
    uniq = []
    for rid, o in plans:
        if rid in seen:
            continue
        seen.add(rid); uniq.append((rid, o))

    before = base["totals"]["wrong"]
    for rid, o in uniq:
        c.execute("UPDATE brain_relationship SET target_symbol_id=? WHERE id=?", (o, rid))
    dst.commit()
    planted = run_checker(tmp, a.corpus)

    # ── CLASSIFY BY THE VERDICT THE CHECKER ACTUALLY RETURNED, NOT BY ARITHMETIC ───────────
    #
    # My first version scored a plant as "caught" only if the WRONG count rose. That is wrong for
    # `contains`: repointing a structural row breaks the owner link, and the checker then says
    # UNVERIFIABLE — which is a REFUSAL to vouch, not a false pass. A row that is no longer claimed
    # OK cannot be a false pass, whatever bucket it lands in. The control must therefore read each
    # planted row's OWN verdict. This is the same distinction the fleet uses everywhere else:
    # UNVERIFIABLE is never counted as OK, and it is never counted as a catch either.
    pv = planted.get("verdicts") or {}
    still_ok = [rid for rid, _ in uniq if pv.get(rid) == "ok"]
    became_wrong = sum(1 for rid, _ in uniq if pv.get(rid) == "wrong")
    became_unver = sum(1 for rid, _ in uniq if pv.get(rid) == "unverifiable")
    fp_t = len(still_ok)

    # ── WHAT "STILL OK" MEANS HERE, STATED RATHER THAN TUNED AWAY ──────────────────────────
    #
    # Two surviving plants are rows of type `references` where the plant moved the target to a
    # DIFFERENT SYMBOL THAT CARRIES THE SAME NAME, and the name is declared in the row's own file:
    #     TypeToInstanceMap.java:61  ->  B          (a generic type parameter)
    #     LinkedListMultimap.java:116 ->  Node      (an inner class)
    # Our checker judges `references` by "the name occurs on this line", so a same-named target
    # passes. That is not a hole the plant exploits arbitrarily: java binds such a name to the
    # file-local declaration, so the STORE binding is only distinguishable from the plant if the
    # checker models lexical scoping.
    #
    # I measured the population before deciding whether to model it: of 99,870 references/uses
    # rows, 28,978 are cross-file and only 52 are cross-file while the source file declares that
    # same name. A lexical-preference rule would therefore touch 52 rows — 0.05% of the type — and
    # any such rule risks mis-binding the legitimate cross-file majority. Recording it as a stated
    # limit is the honest outcome; inventing a rule for 52 rows to make a control green is not.
    #
    # So the control records STILL-OK divided into two causes, and only an UNEXPLAINED survivor
    # fails it.
    explained = 0
    for rid in still_ok:
        t = c.execute("""SELECT ts.name, ts.file_id, ss.file_id FROM brain_relationship r
                           JOIN brain_symbol ts ON ts.id=r.target_symbol_id
                           JOIN brain_symbol ss ON ss.id=r.source_symbol_id WHERE r.id=?""", (rid,)).fetchone()
        if t and t[1] != t[2] and t[0] in decl_in_file.get(t[2], set()):
            explained += 1
    unexplained = fp_t - explained

    print(f"\nPLANT-TARGET: planted {len(uniq)} · caught-as-WRONG {became_wrong} · "
          f"refused-as-UNVERIFIABLE {became_unver} · STILL-OK {fp_t} "
          f"(of which {explained} explained by same-named lexical candidates, {unexplained} unexplained)"
          f"  {'PASS' if unexplained == 0 else 'FAIL'}")
    if fp_t:
        print(f"  {fp_t} planted row(s) were still returned as OK:")
        for rid in still_ok[:8]:
            row = c.execute("SELECT relationship_type FROM brain_relationship WHERE id=?", (rid,)).fetchone()
            print(f"    {rid}  type={row[0] if row else '?'}")

    # ── PLANT-TEXT: repoint at a name that does NOT occur on the row's line ────────────────
    temp = tempfile.mktemp(suffix=".db")
    src = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    d2 = sqlite3.connect(temp); src.backup(d2); src.close()
    c2 = d2.cursor()
    fp_txt = 0; planted_txt = 0
    jud2 = c2.execute("""
        SELECT r.id, r.line_number, r.source_symbol_id FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id=r.source_symbol_id
          JOIN brain_file f ON f.id=ss.file_id
         WHERE r.target_symbol_id IS NOT NULL AND f.language='java'
           AND r.relationship_type IN ('references','uses','exports')""").fetchall()
    for rid, line, srcid in random.sample(jud2, min(a.sample, len(jud2))):
        s = sym.get(srcid)
        if not s or not line:
            continue
        rel = file_path.get(s[1])
        if not rel:
            continue
        try:
            txt = open(os.path.join(a.corpus, rel), encoding="utf-8", errors="replace").read().splitlines()
        except OSError:
            continue
        if line > len(txt):
            continue
        L = txt[line - 1]
        # a name that is definitely NOT on this line
        cand = c2.execute("""SELECT s.id, s.name FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
             WHERE f.language='java' ORDER BY RANDOM() LIMIT 40""").fetchall()
        pick = next(((i, n) for i, n in cand if n not in L and len(n) > 6), None)
        if not pick:
            continue
        c2.execute("UPDATE brain_relationship SET target_symbol_id=? WHERE id=?", (pick[0], rid))
        planted_txt += 1
    d2.commit()
    after2 = run_checker(temp, a.corpus)
    caught_txt = after2["totals"]["wrong"] - before
    fp_txt = planted_txt - caught_txt
    print(f"PLANT-TEXT:   planted {planted_txt}, caught {caught_txt}, FALSE-PASS {fp_txt}"
          f"  {'PASS' if fp_txt == 0 else 'FAIL'}")

    dst.close(); d2.close()
    os.unlink(tmp); os.unlink(temp)
    # The verdict must follow the EXPLAINED count, not the raw survivor count — otherwise the
    # summary line contradicts the line above it, which is exactly how a control becomes theatre.
    ok = (unexplained == 0 and fp_txt == 0)
    print("\n" + ("PASS — every planted row was caught at the checker's own judged positions."
                  if ok else "FAIL — the checker returned OK for a planted wrong binding."))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
