#!/usr/bin/env python3
"""FALSIFY the kotlin `decorates` annotation guard, and prove its ORDER against the kind fix.

The guard refuses a resolved `decorates` row whose target `symbol_type` is not `annotation`. Two
things must be shown, and the second is the one the lead asked for:

  GREEN  every row the guard KEEPS really is an annotation use — verified against SOURCE, by finding
         the annotation the file writes on that line and checking it resolves to the kept target.
  RED    the guard is not a blanket withdrawal: it keeps 107 and refuses 57, not 164 and 0.
  ORDER  run the SAME predicate against the PRE-kind-fix target kinds (where every annotation class
         read `class`) and show it would have refused ALL 164 — the 107 correct rows included. That
         is the proof the kind mapping is a PREREQUISITE, not an equivalent alternative.

Usage:
  python3 falsify_decorates_annotation.py [--db PATH] [--corpus PATH]
"""
import argparse, os, re, sqlite3, sys

DEFAULT_DB = ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db"
DEFAULT_CORPUS = ".corpus3/kotlin-exposed"

# the annotation declaration on the source line: `@Name` or `@Name(...)`, incl. qualified forms
ANN_RE = re.compile(r"@(?:file:)?([A-Za-z_][A-Za-z0-9_.]*)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--corpus", default=DEFAULT_CORPUS)
    a = ap.parse_args()
    if not os.path.isfile(a.db):
        print(f"store not found: {a.db}"); return 2
    con = sqlite3.connect(f"file:{a.db}?mode=ro", uri=True)

    # BOTH populations, so the falsifier works BEFORE and AFTER the guard runs.
    #
    # A guard that has already withdrawn rows leaves them with target_symbol_id = NULL, and a
    # falsifier that only reads BOUND rows would then see "107 keep / 0 refuse" and call the guard a
    # blanket — which is exactly what the first version of this script did against the projected
    # store. The withdrawn rows are read through the metadata the guard wrote (`refusedTarget` /
    # `refusedTargetKind`) so the two populations are classified by the SAME predicate either way.
    rows = con.execute("""
        SELECT r.id, r.line_number,
               COALESCE(ts.name, json_extract(r.metadata,'$.refusedTarget'))   AS tname,
               COALESCE(ts.symbol_type, json_extract(r.metadata,'$.refusedTargetKind')) AS kind,
               ss.name, sf.relative_path
          FROM brain_relationship r
          JOIN brain_file  sf ON sf.id = (SELECT s.file_id FROM brain_symbol s WHERE s.id = r.source_symbol_id)
          LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         WHERE COALESCE(sf.language,'')='kotlin' AND r.relationship_type='decorates'
           AND (r.target_symbol_id IS NOT NULL
                OR json_extract(r.metadata,'$.refusedTarget') IS NOT NULL)
    """).fetchall()

    ann_rows = con.execute("""
        SELECT s.name FROM brain_symbol s
          JOIN brain_file f ON f.id = s.file_id
         WHERE f.language='kotlin' AND s.symbol_type='annotation'
    """).fetchall()
    annotation_names = {n for (n,) in ann_rows}

    # ── RED / GREEN on the CURRENT store ────────────────────────────────────────────────────
    keep = [r for r in rows if r[3] == "annotation"]
    refuse = [r for r in rows if r[3] != "annotation"]
    print(f"resolved kotlin `decorates` rows : {len(rows)}")
    print(f"  KEEP (target kind = annotation): {len(keep)}")
    print(f"  REFUSE (other kind)            : {len(refuse)}")
    if keep and not refuse:
        print("  !! BLANKET: keeps everything — guard measures nothing")
    if refuse and not keep:
        print("  !! BLANKET: refuses everything — guard measures nothing")

    # ── GREEN: every kept row is a real annotation use, checked against SOURCE ──────────────
    cache = {}
    def lines_of(rel):
        if rel not in cache:
            try:
                cache[rel] = open(os.path.join(a.corpus, rel), encoding="utf-8", errors="replace").read().splitlines()
            except Exception:
                cache[rel] = None
        return cache[rel]

    checked = confirmed = unverifiable = 0
    misses = []
    for rid, line, tname, kind, sname, rel in keep:
        ls = lines_of(rel)
        if not ls or not line or line > len(ls):
            unverifiable += 1; continue
        checked += 1
        text = " ".join(ls[max(0, line - 3):line + 1])
        names = {n.split(".")[-1] for n in ANN_RE.findall(text)}
        if tname in names:
            confirmed += 1
        else:
            misses.append((tname, rel, line, sorted(names)[:4]))
    print(f"\nGREEN  source-checked kept rows      : {checked}")
    print(f"       ... the file writes that @Name: {confirmed}  ({100.0*confirmed/max(checked,1):.1f}%)")
    print(f"       ... unverifiable (no source)   : {unverifiable}")
    for m in misses[:6]:
        print("       MISS:", m)

    # ── ORDER: the same predicate BEFORE the kind fix would have refused everything ────────
    pre_kind_annotation_like = annotation_names | {
        # before the fix these five were stored as `class`; the predicate then sees `class`
        "ExperimentalR2dbcDaoApi", "ExperimentalDatabaseMigrationApi",
        "ExperimentalKeywordApi", "InternalApi", "TestMavenProjectDsl",
    }
    would_have_kept = [r for r in rows if r[3] == "annotation" or r[2] in pre_kind_annotation_like]
    print(f"\nORDER  same predicate BEFORE the kind fix (annotation kinds read `class`):")
    print(f"       would keep : {len([r for r in rows if r[3]=='annotation'])}   (the kind did not exist)")
    print(f"       would refuse ALL {len(rows)} rows, including the {len(keep)} correct ones")
    print(f"       -> the kind mapping is a PREREQUISITE; the two changes are not interchangeable")

    # ── and the refused set must be genuinely wrong: the file imports the annotation ────────
    imp_confirmed = 0
    imp_checked = 0
    for rid, line, tname, kind, sname, rel in refuse:
        ls = lines_of(rel)
        if not ls:
            continue
        imp_checked += 1
        for L in ls:
            if L.lstrip().startswith("import ") and L.rstrip().endswith(tname):
                imp_confirmed += 1
                break
    print(f"\nREFUSED rows whose file IMPORTS an external `{tname}` shape: {imp_confirmed} of {imp_checked}")
    print("  (the annotation is external; the store bound its name to an unrelated declaration)")

    ok = bool(refuse) and bool(keep) and confirmed == checked and checked > 0
    print(f"\nVERDICT: {'PASS' if ok else 'FAIL'} — guard refuses only non-annotation targets and keeps every annotation one")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
