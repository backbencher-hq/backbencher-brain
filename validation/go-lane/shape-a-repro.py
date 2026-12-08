#!/usr/bin/env python3
"""SHAPE A REPRODUCTION — a stdlib-qualified reference bound to a project symbol.

WHY THE LEAD'S QUERY COULD NOT FIND THESE. The obvious query filters on the metadata the
analyzer publishes when it CLAIMS a stdlib target:

    WHERE json_extract(metadata,'$.isStdlib')=1 AND target_symbol_id IS NOT NULL

That population is empty BY CONSTRUCTION, not because the defect is absent. `isStdlib` /
`stdlibPath` are written only on rows the analyzer decided were UNRESOLVED; when a row binds to a
project symbol the analyzer never publishes the claim, so the metadata that would let a store
query find the defect is exactly the metadata that is missing.

THE EVIDENCE IS IN THE SOURCE LINE, NOT THE STORE. A Shape A row is identified by reading the
line the row points at: it must write `q.Leaf`, `q` must be an import of that file, that import
must be a STDLIB path (no dot in its first segment), and the bound target must be a project
symbol. The qualifier then names a package OUTSIDE the project, so no project declaration can be
what the line means — the binding is wrong regardless of what the metadata says.

USAGE  python3 shape-a-repro.py --db <brain.db> --corpus <dir> [--all]
Exit 0 always (this is a census, not a gate); prints the rows.
"""
import argparse, collections, os, re, sqlite3, sys

IDENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


def stdlib_path(p):
    return bool(p) and "." not in p.split("/")[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--all", action="store_true")
    a = ap.parse_args()
    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()

    file_path = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    fid_by_path = {v: k for k, v in file_path.items()}
    sym = {r[0]: (r[1], r[2], r[3], r[4]) for r in
           c.execute("SELECT id, name, file_id, line_start, symbol_type FROM brain_symbol")}
    imps = collections.defaultdict(dict)
    for fid, ias, ip, ie in c.execute(
            "SELECT file_id, imported_as, import_path, is_external FROM brain_import"):
        q = ias or (ip.split("/")[-1] if ip else "")
        if q:
            imps[fid][q] = (ip, ie)

    resolved = c.execute(
        "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL").fetchone()[0]
    rows = c.execute("""
        SELECT id, relationship_type, source_symbol_id, line_number, target_symbol_id,
               json_extract(metadata,'$.qualifiedType'),
               json_extract(metadata,'$.callExpression'),
               json_extract(metadata,'$.selectorText')
        FROM brain_relationship
        WHERE target_symbol_id IS NOT NULL
          AND relationship_type IN ('references','uses','instantiates','calls')
    """).fetchall()

    found, unreadable, no_source = [], 0, 0
    for rid, rt, src_id, line, tgt_id, qt, ce, se in rows:
        t = sym.get(tgt_id)
        if not t:
            continue
        tn, tfid, tline, tkind = t
        src_path = file_path.get(sym[src_id][1]) if src_id in sym else None
        if not src_path:
            if src_id is None:
                marker = ":rel:file:"
                at = rid.rfind(marker)
                if at >= 0:
                    parts = rid[at + len(marker):].split(":")
                    if len(parts) >= 4:
                        src_path = ":".join(parts[:-3])
            if not src_path:
                no_source += 1
                continue
        fid = fid_by_path.get(src_path)
        d = imps.get(fid, {})
        try:
            with open(os.path.join(a.corpus, src_path), encoding="utf8", errors="replace") as fh:
                lines = fh.readlines()
        except Exception:
            unreadable += 1
            continue
        if not isinstance(line, int) or not (0 < line <= len(lines)):
            continue
        s = lines[line - 1]
        # Prefer the recorded expression; fall back to any q.Leaf on the line.
        cands = [e for e in (qt, ce, se) if isinstance(e, str) and e]
        if not cands:
            for m in re.finditer(r"\b([A-Za-z_][A-Za-z0-9_]*)\." + re.escape(tn) + r"\b", s):
                cands.append(m.group(0))
        for expr in cands:
            if expr.count(".") != 1:
                continue
            q, leaf = expr.split(".")
            if leaf != tn:
                continue
            hit = d.get(q)
            if not hit or hit[1] != 1 or not stdlib_path(hit[0]):
                continue
            found.append({
                "row": rid, "type": rt, "src": f"{src_path}:{line}",
                "wrote": expr, "stdlibImport": hit[0],
                "boundTo": tn, "boundKind": tkind,
                "boundIn": f"{file_path.get(tfid)}:{tline}",
                "line": s.strip()[:150],
            })
            break

    print(f"store  : {a.db}")
    print(f"corpus : {a.corpus}")
    print()
    print("RECEIPT")
    print(f"  resolved rows (target_symbol_id set)        : {resolved:,}")
    print(f"  rows scanned for Shape A                    : {len(rows):,}")
    print(f"  rows whose source file could not be located : {no_source:,}")
    print(f"  rows whose source file was unreadable       : {unreadable:,}")
    print()
    print("THE QUERY THAT DOES NOT FIND THEM (empty by construction, not by absence):")
    empty = c.execute("""SELECT count(*) FROM brain_relationship
        WHERE json_extract(metadata,'$.isStdlib')=1 AND target_symbol_id IS NOT NULL""").fetchone()[0]
    print(f"  isStdlib=1 AND target bound : {empty}")
    print("  (isStdlib is published only on rows the analyzer left UNRESOLVED; a bound row")
    print("   never carries it, so store-side filtering cannot see this defect at all.)")
    print()
    print(f"SHAPE A COUNT: {len(found)}")
    by = collections.Counter(f["type"] for f in found)
    print(f"  by type: {dict(by)}")
    print()
    for f in (found if a.all else found[:12]):
        print(f"  [{f['type']}] {f['src']}")
        print(f"     wrote : {f['wrote']}   (qualifier imports {f['stdlibImport']} — STDLIB)")
        print(f"     bound : {f['boundTo']} ({f['boundKind']}) in {f['boundIn']}")
        print(f"     line  : {f['line']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
