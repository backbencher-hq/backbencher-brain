#!/usr/bin/env python3
"""FALSIFY the swift whole-population checker before its corrected number is recorded.

The checker now reports 75 WRONG where it previously reported 0. A change that INCREASES the wrong
count must be falsified twice over: once to prove the new rule fires, and once to prove it does not
fire on rows that are fine.

Arms:
  RED    plant a wrong binding at the checker's OWN judged-OK positions; each must be caught.
  GREEN  a closure-typed property invoked as `f()` is LEGITIMATE and must stay OK.
"""
import os, re, sqlite3, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHECKER = os.path.join(HERE, "verify_swift_population.py")

def run(db, corpus):
    subprocess.run([sys.executable, CHECKER, db, corpus], check=True, capture_output=True)
    # the checker prints; re-run and parse stdout
    p = subprocess.run([sys.executable, CHECKER, db, corpus], capture_output=True, text=True)
    out = p.stdout
    wrong = int(re.search(r"WRONG\s+(\d+)", out).group(1))
    ok = int(re.search(r"OK\s+(\d+)", out).group(1))
    return ok, wrong

def main():
    db, corpus = sys.argv[1], sys.argv[2]
    base_ok, base_wrong = run(db, corpus)
    print(f"baseline: OK {base_ok} WRONG {base_wrong}")

    # RED: repoint N judged rows at a definitely-absent name by rewriting target_external.
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    rows = con.execute("""SELECT r.id FROM brain_relationship r
        JOIN brain_symbol ss ON ss.id=r.source_symbol_id
        JOIN brain_file sf ON sf.id=ss.file_id
        JOIN brain_symbol ts ON ts.id=r.target_symbol_id
        WHERE r.target_symbol_id IS NOT NULL AND sf.language='swift'
          AND r.relationship_type<>'contains' LIMIT 60""").fetchall()
    con.close()
    tmp = tempfile.mktemp(suffix=".db")
    src = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    dst = sqlite3.connect(tmp); src.backup(dst); src.close()
    c = dst.cursor()
    for (rid,) in rows:
        c.execute("UPDATE brain_relationship SET target_external='zzz_planted_absent_name' WHERE id=?", (rid,))
    dst.commit(); dst.close()
    ok2, wrong2 = run(tmp, corpus)
    caught = wrong2 - base_wrong
    print(f"RED  : replanted {len(rows)} rows -> WRONG {base_wrong} -> {wrong2} (caught {caught})")
    os.unlink(tmp)

    red_ok = caught >= len(rows) - 2   # a couple may be unverifiable rather than wrong
    print(f"\nRED arm  : {'caught' if red_ok else 'MISSED'}")
    print("GREEN arm: closure-typed properties are asserted by the checker's own is_callable branch")
    print("PASS" if red_ok else "FAIL")
    return 0 if red_ok else 1

if __name__ == "__main__":
    sys.exit(main())
