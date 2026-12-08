#!/usr/bin/env python3
"""GO LANE — the QUALIFIED vs BARE split of the `isStdlib` population.

THE QUESTION THE SPLIT ANSWERS. Go marks a stdlib claim with `metadata.isStdlib`, but the
store's `target_basis` generated column reads ONLY `$.isExternalTarget`, so every isStdlib
row reads `unresolved`. Promoting the key wholesale was ruled against because a project can
legitimately declare its own `T`, `Errorf`, `Context` — and `isStdlib` names the NAME'S
ORIGIN, not "my file cannot see this". Rising above that: `pkg.Leaf` where `pkg` is a stdlib
import OF THIS FILE cannot be the project's `Leaf`, because Go resolves the qualifier to the
imported package. That shape is refutable by the file's own import list, so it is safe.

This instrument reports the split that bounds the legitimate win:
  QUALIFIED  the row carries a `pkg.Leaf` text whose `pkg` is an import of the calling file
             whose resolved path equals (or prefixes) the row's own `stdlibPath`.
  BARE       no such expression — so the only evidence is the leaf name, and the claim is
             NOT refutable this way (the ruled-against population).

Every row is additionally tested for REFUTABILITY: does the project declare a symbol of that
name at all? A qualified row is unrefutable regardless (different scope); a bare row is
refuted when the corpus bears the name, which is exactly the population the ruling protects.

USAGE python3 stdlib-split.py <brain.db> [--json]
Read-only.
"""
import sqlite3, sys, json, collections

def main():
    dbpath = sys.argv[1]
    as_json = "--json" in sys.argv
    db = sqlite3.connect('file:' + dbpath + '?mode=ro', uri=True)
    c = db.cursor()
    imps = collections.defaultdict(dict)
    for fid, ias, ip, ie in c.execute(
            "SELECT file_id, imported_as, import_path, is_external FROM brain_import"):
        q = ias or (ip.split('/')[-1] if ip else '')
        if q:
            imps[fid][q] = (ip, ie)
    symf = {r[0]: r[1] for r in c.execute("SELECT id, file_id FROM brain_symbol")}
    declared = set(r[0] for r in c.execute("SELECT DISTINCT name FROM brain_symbol"))

    rows = c.execute("""SELECT r.relationship_type, r.target_external,
          json_extract(r.metadata,'$.stdlibPath'),
          json_extract(r.metadata,'$.callExpression'),
          json_extract(r.metadata,'$.selectorText'),
          json_extract(r.metadata,'$.qualifiedType'),
          r.source_symbol_id
        FROM brain_relationship r
        WHERE json_extract(r.metadata,'$.isStdlib')=1
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1""").fetchall()

    split = collections.Counter()
    refutable = collections.Counter()
    types = collections.Counter()
    for rt, te, sp, ce, se, qt, src in rows:
        fid = symf.get(src)
        d = imps.get(fid, {}) if fid else {}
        qualified = False
        for expr in (ce, se, qt):
            if not isinstance(expr, str) or expr.count('.') != 1:
                # a DEEP chain (pkg.Sub.Field) is not a direct package member; a multi-dot
                # text is not a package qualifier either. Both are excluded, as the
                # analyzer's goReferenceShape excludes them.
                continue
            q = expr.split('.')[0]
            hit = d.get(q)
            if hit and hit[1] == 1 and sp and (hit[0] == sp or hit[0].startswith(sp + '/')):
                qualified = True
                break
        kind = "qualified" if qualified else "bare"
        split[(rt, kind)] += 1
        types[rt] += 1
        if te and te in declared:
            refutable[(rt, kind)] += 1

    out = {
        "db": dbpath,
        "population": len(rows),
        "byRelationshipType": dict(types),
        "split": {f"{k[0]}|{k[1]}": v for k, v in sorted(split.items())},
        "totals": {
            "qualified": sum(v for k, v in split.items() if k[1] == "qualified"),
            "bare": sum(v for k, v in split.items() if k[1] == "bare"),
        },
        "refutableByProjectName": {
            "qualified": sum(v for k, v in refutable.items() if k[1] == "qualified"),
            "bare": sum(v for k, v in refutable.items() if k[1] == "bare"),
        },
    }
    if as_json:
        print(json.dumps(out, indent=2))
        return
    print(f"population (isStdlib, unbound, no isExternalTarget): {out['population']}")
    print(f"  by type: {out['byRelationshipType']}")
    print()
    print(f"  QUALIFIED by a stdlib import of the same file : {out['totals']['qualified']}")
    print(f"  BARE (leaf-name evidence only)                : {out['totals']['bare']}")
    print()
    print(f"  refutable by a project name — QUALIFIED : {out['refutableByProjectName']['qualified']}"
          "   (a qualified row cannot be the project's declaration: different scope)")
    print(f"  refutable by a project name — BARE      : {out['refutableByProjectName']['bare']}"
          "   (the population the ruling protects)")

if __name__ == '__main__':
    main()
