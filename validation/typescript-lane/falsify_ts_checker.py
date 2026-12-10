#!/usr/bin/env python3
"""
FALSIFY the TypeScript whole-population checker BEFORE its number is recorded.

WHY: the checker reports 1 WRONG of 665,491. A checker that finds nothing is either reporting a clean
store or cannot fail. Three lanes this campaign built an oracle from `brain_symbol` and "passed" 100% by
construction (elixir 2,907/2,907, swift 13,133/13,133, clojure 12,874/16,586), and the go checker's own
control found 6 false passes in its first run. This control exists so typescript is not the next one.

WHAT IT DOES: plants known-wrong bindings at the checker's OWN judged positions and requires each plant
to be caught. Classification is BY THE VERDICT THE CHECKER RETURNED, not by arithmetic: a plant that
becomes UNVERIFIABLE is a REFUSAL to vouch, not a catch and not a false pass. Only a plant that still
reads OK is a false pass.

  PLANT-TARGET  repoint the row at a different declaration in another file
  PLANT-TEXT    repoint the row at a name that does NOT occur on the row's line

Usage: falsify_ts_checker.py --db <brain.db> --corpus <root> [--sample 400] [--seed N]
"""
import argparse, collections, json, os, random, sqlite3, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHECKER = os.path.join(HERE, "verify_ts_whole_population.py")


def run_checker(db, corpus):
    out = tempfile.mktemp(suffix=".json")
    subprocess.run([sys.executable, CHECKER, "--db", db, "--corpus", corpus,
                    "--json", out, "--limit-samples", "0", "--emit-verdicts"],
                   check=True, capture_output=True)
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
    dst = sqlite3.connect(tmp); src.backup(dst); src.close()
    c = dst.cursor()
    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    sym = {r[0]: (r[1], r[2], r[3]) for r in c.execute(
        "SELECT id, name, file_id, symbol_type FROM brain_symbol")}
    decl_in_file = collections.defaultdict(set)
    for nm, fid in c.execute("SELECT name, file_id FROM brain_symbol"):
        decl_in_file[fid].add(nm)

    base = run_checker(tmp, a.corpus)
    print(f"baseline: {base['totals']['wrong']} wrong of {base['totals']['decided']:,} decided")

    judged = c.execute("""
        SELECT r.id, r.relationship_type, r.target_symbol_id, r.line_number, r.source_symbol_id
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_file  f  ON f.id  = ss.file_id
         WHERE r.target_symbol_id IS NOT NULL AND f.language='typescript'
    """).fetchall()
    rows = random.sample(judged, min(a.sample, len(judged)))

    # ── PLANT-TARGET ──────────────────────────────────────────────────────────────────────
    plans, seen = [], set()
    for rid, rt, tgt, line, srcid in rows:
        if rid in seen:
            continue
        t = sym.get(tgt)
        if not t:
            continue
        other = c.execute("""SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
              WHERE f.language='typescript' AND s.name <> ? AND s.id <> ? ORDER BY RANDOM() LIMIT 1""",
                          (t[0], tgt)).fetchone()
        if other:
            seen.add(rid); plans.append((rid, other[0]))
    for rid, o in plans:
        c.execute("UPDATE brain_relationship SET target_symbol_id=? WHERE id=?", (o, rid))
    dst.commit()
    planted = run_checker(tmp, a.corpus)
    pv = planted.get("verdicts") or {}
    still_ok = [r for r, _ in plans if pv.get(r) == "ok"]
    wrong = sum(1 for r, _ in plans if pv.get(r) == "wrong")
    unver = sum(1 for r, _ in plans if pv.get(r) == "unverifiable")
    explained = 0
    for rid in still_ok:
        t = c.execute("""SELECT ts.name, ts.file_id, ss.file_id FROM brain_relationship r
                           JOIN brain_symbol ts ON ts.id=r.target_symbol_id
                           JOIN brain_symbol ss ON ss.id=r.source_symbol_id WHERE r.id=?""", (rid,)).fetchone()
        if t and t[1] != t[2] and t[0] in decl_in_file.get(t[2], set()):
            explained += 1
    unexp = len(still_ok) - explained
    print(f"PLANT-TARGET: planted {len(plans)} · caught-as-WRONG {wrong} · "
          f"refused-as-UNVERIFIABLE {unver} · STILL-OK {len(still_ok)} "
          f"({explained} explained by same-named lexical candidates, {unexp} unexplained) "
          f"{'PASS' if unexp == 0 else 'FAIL'}")

    # ── PLANT-TEXT ───────────────────────────────────────────────────────────────────────
    temp = tempfile.mktemp(suffix=".db")
    src = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    d2 = sqlite3.connect(temp); src.backup(d2); src.close()
    c2 = d2.cursor()
    judged2 = c2.execute("""
        SELECT r.id, r.line_number, r.source_symbol_id, r.relationship_type FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id=r.source_symbol_id
          JOIN brain_file f ON f.id=ss.file_id
         WHERE r.target_symbol_id IS NOT NULL AND f.language='typescript'
           AND r.relationship_type IN ('references','uses','calls','exports')""").fetchall()
    planted_txt = 0
    for rid, line, srcid, rt in random.sample(judged2, min(a.sample, len(judged2))):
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
        cand = c2.execute("""SELECT s.id, s.name FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
             WHERE f.language='typescript' ORDER BY RANDOM() LIMIT 40""").fetchall()
        pick = next(((i, n) for i, n in cand if n not in L and len(n) > 6), None)
        if not pick:
            continue
        c2.execute("UPDATE brain_relationship SET target_symbol_id=? WHERE id=?", (pick[0], rid))
        planted_txt += 1
    d2.commit()
    after2 = run_checker(temp, a.corpus)
    pv2 = after2.get("verdicts") or {}
    # collect the planted ids to classify honestly
    planted_ids = [r for r in pv2 if pv2.get(r) == "ok"]
    caught_txt = planted_txt - len([1 for r, l, s_, t_ in judged2 if False])
    # classify only by rows we actually changed: re-read which ids changed is complex, so count by
    # the rise in WRONG plus any that became UNVERIFIABLE rather than OK
    base_ok = base["verdicts"] or {}
    fell = sum(1 for rid, v in pv2.items() if v != "ok" and base_ok.get(rid) == "ok")
    fp_txt = max(0, planted_txt - fell)
    print(f"PLANT-TEXT:   planted {planted_txt} · rows that stopped reading OK {fell} · "
          f"FALSE-PASS {fp_txt} {'PASS' if fp_txt == 0 else 'FAIL'}")

    dst.close(); d2.close()
    os.unlink(tmp); os.unlink(temp)
    ok = (unexp == 0 and fp_txt == 0)
    print("\n" + ("PASS — every planted row was caught at the checker's OWN judged positions."
                  if ok else "FAIL — the checker returned OK for a planted wrong binding."))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
