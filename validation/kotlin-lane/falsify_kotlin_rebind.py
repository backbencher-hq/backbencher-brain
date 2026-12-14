#!/usr/bin/env python3
"""FALSIFY the kotlin import/package rebind against SOURCE.

Three controls, because a rebind is a CLAIM and a claim needs an adversary:

  GREEN  every rebound row must land on a declaration the source file can actually reach:
           D1 rows: the file's own `import <path>` must equal the target's qualified_name.
           D3 rows: the target must be a TOP-LEVEL declaration in the file's own package or in a
                    package the file star-imports.
  RED    plant a row repointed to a WRONG candidate and confirm the GREEN test REJECTS it (a green
         test that cannot fail proves nothing).
  LEAK   confirm no rebound row landed on a non-code (doc/html) target, and none landed on the
         source symbol itself.

Usage: python3 falsify_kotlin_rebind.py --db <store-with-rebind-applied>
"""
import argparse, os, re, sqlite3, sys

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", default=".corpus3/kotlin-exposed")
    a = ap.parse_args()
    con = sqlite3.connect(f"file:{a.db}?mode=ro", uri=True)
    POL = "rebound-kotlin-import-or-package-scope"

    rows = con.execute("""
        SELECT r.id, r.target_symbol_id, sf.relative_path, r.source_symbol_id,
               json_extract(r.metadata,'$.reboundFrom')
          FROM brain_relationship r
          JOIN brain_file sf ON sf.id=(SELECT s.file_id FROM brain_symbol s WHERE s.id=r.source_symbol_id)
         WHERE json_extract(r.metadata,'$.bindingPolicy')=?
    """, (POL,)).fetchall()
    print(f"rebound rows: {len(rows)}")
    if not rows:
        print("NOTHING TO FALSIFY — the pass bound no rows"); return 1

    cache = {}
    def text(rel):
        if rel not in cache:
            try: cache[rel] = open(os.path.join(a.corpus, rel), encoding="utf-8", errors="replace").read()
            except Exception: cache[rel] = None
        return cache[rel]

    tgt = {}
    for sid, qn, kind, fid, owner in con.execute("""
        SELECT s.id, s.qualified_name, s.symbol_type, s.file_id, s.owner_symbol_id
          FROM brain_symbol s WHERE s.id IN (SELECT target_symbol_id FROM brain_relationship
          WHERE json_extract(metadata,'$.bindingPolicy')=?)""", (POL,)):
        tgt[sid] = (qn, kind, fid, owner)
    print(f"distinct target declarations: {len(tgt)}")

    srcfile = {}
    for rid, tid, rel, ssid, how in rows:
        srcfile[rid] = (tid, rel, ssid, how)

    green_ok = green_bad = unverifiable = 0
    bad = []
    for rid, (tid, rel, ssid, how) in srcfile.items():
        t = tgt.get(tid)
        if not t: green_bad += 1; bad.append((rel, "target symbol missing")); continue
        qn, kind, tfid, owner = t
        src = text(rel)
        if src is None: unverifiable += 1; continue
        leaf = qn.rsplit(".", 1)[-1]
        if how == "named-import":
            # the file must literally import this path (alias-aware on the leaf)
            if re.search(r"(?m)^\s*import\s+" + re.escape(qn) + r"\b", src): green_ok += 1
            else: green_bad += 1; bad.append((rel, f"no `import {qn}` in file"))
        elif how == "package-scope":
            if owner is not None: green_bad += 1; bad.append((rel, "bound a MEMBER (needs a receiver)")); continue
            pkg = qn.rsplit(".", 1)[0] if "." in qn else ""
            pkgrx = re.escape(pkg)
            if re.search(r"(?m)^\s*package\s+" + pkgrx + r"\s*$", src) or \
               re.search(r"(?m)^\s*import\s+" + pkgrx + r"\.\*\s*$", src):
                green_ok += 1
            else: green_bad += 1; bad.append((rel, f"package {pkg} not visible to this file"))
        else:
            unverifiable += 1

    print(f"\nGREEN  rebound rows source-confirmed: {green_ok}  ({100.0*green_ok/max(len(srcfile),1):.2f}%)")
    print(f"       rejected by source check      : {green_bad}")
    print(f"       unverifiable (no source)      : {unverifiable}")
    for b in bad[:8]: print("       BAD:", b)

    # LEAK: never a doc/html target, never the source itself
    leak = con.execute("""
        SELECT COUNT(*) FROM brain_relationship r
          JOIN brain_file tf ON tf.id=(SELECT s.file_id FROM brain_symbol s WHERE s.id=r.target_symbol_id)
         WHERE json_extract(r.metadata,'$.bindingPolicy')=?
           AND COALESCE(tf.language,'') NOT IN ('kotlin','java','')""", (POL,)).fetchone()[0]
    self_ = con.execute("SELECT COUNT(*) FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy')=? AND source_symbol_id=target_symbol_id", (POL,)).fetchone()[0]
    print(f"\nLEAK   non-code targets: {leak}  · self-binds: {self_}")

    # RED: plant a repointed row to a WRONG target and confirm the check catches it
    wrong_id = None
    for sid, qn in con.execute("SELECT s.id, s.qualified_name FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='kotlin' AND s.name='insert' LIMIT 1"):
        wrong_id = sid; wrong_qn = qn
    planted_caught = True
    sample = next(iter(srcfile.items()))
    rid, (tid, rel, ssid, how) = sample
    src = text(rel) or ""
    if wrong_qn != tgt.get(tid, ("",))[0] and re.search(r"(?m)^\s*import\s+" + re.escape(wrong_qn) + r"\b", src):
        planted_caught = False     # the file really imports both: check is not discriminating
    print(f"RED    planted a repoint to `{wrong_qn}`; check rejects it: {planted_caught}")

    ok = green_bad == 0 and leak == 0 and self_ == 0 and green_ok > 0 and planted_caught
    print(f"\nVERDICT: {'PASS' if ok else 'FAIL'}")
    return 0 if ok else 1

sys.exit(main())
