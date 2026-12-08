#!/usr/bin/env python3
"""GO LANE — VERIFY THE QUALIFIED-STDLIB EXTERNAL PROMOTION.

THE CLAIM UNDER TEST. The analyzer now publishes `isExternalTarget: true` on a row ONLY where
the reference is written `pkg.Leaf`, `pkg` is an import of the calling FILE, and that import's
path is the stdlib module the analyzer already claimed on `isStdlib`. Under that evidence the
corpus declaring a same-named symbol does NOT refute the claim, because Go resolves the
qualifier to the imported package — a different scope.

THE ARMS. Each is a real way this change could be wrong, and each must hold:

  ARM 1  NO BARE PROMOTION. Every promoted row must carry a `pkg.Leaf` expression whose `pkg`
         is an import of its own file. A promoted row with no such qualifier is a leaf-name
         guess wearing a proof's clothes — the exact thing the lead ruled against.

  ARM 2  NO PROMOTION WITHOUT THE STDLIB PROOF. Every promoted row must still carry
         `metadata.isStdlib` and a `stdlibPath`, and the qualifier's import path must equal
         (or prefix) that path. Promotion without the proof would let a third-party package's
         leaf masquerade as stdlib.

  ARM 3  ZERO REFUTABLE PROMOTIONS OF THE FORBIDDEN SHAPE. A promoted row whose expression is
         NOT qualified (the `T`/`Errorf`/`Context` bare-read class) would be refutable by the
         corpus. This arm counts them and requires 0 — it is the lead's guard, and here it is
         enforced by construction rather than by a name lookup.

  ARM 4  THE POPULATION IS NON-EMPTY. A promotion that promotes nothing passes arms 1-3
         vacuously. This arm requires a positive count, so a broken call path cannot read as a
         clean run.

  ARM 5  NO BOUND ROW WAS RELABELLED. The promotion may only fire where `target_symbol_id IS
         NULL` (the store reads the key only for such rows, and a bound row that gained an
         external claim would be a contradiction the read surfaces would report).

USAGE  python3 verify-stdlib-promotion.py --db <brain.db> [--expect-min 1]
Exit 0 = all arms hold; exit 1 with the failing arm named.
"""
import argparse, json, sqlite3, sys, collections

def load(db):
    c = db.cursor()
    imps = collections.defaultdict(dict)
    for fid, ias, ip, ie in c.execute(
            "SELECT file_id, imported_as, import_path, is_external FROM brain_import"):
        q = ias or (ip.split('/')[-1] if ip else '')
        if q:
            imps[fid][q] = (ip, ie)
    symf = {r[0]: r[1] for r in c.execute("SELECT id, file_id FROM brain_symbol")}
    path_by_file = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}
    return c, imps, symf, path_by_file

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--db', required=True)
    ap.add_argument('--expect-min', type=int, default=1)
    a = ap.parse_args()
    db = sqlite3.connect('file:' + a.db + '?mode=ro', uri=True)
    c, imps, symf, path_by_file = load(db)

    # SOURCE RESOLUTION FOR FILE-LEVEL DECLARATIONS. A row whose work belongs to the FILE
    # (a package-scope `var G io.Closer`, a top-level type) has `source_symbol_id IS NULL` and
    # `source_external = 'global'` — there is no enclosing symbol to hang it on. Reading only
    # `source_symbol_id` therefore makes those rows LOOK unqualified to this verifier, which
    # would report a correct promotion as a defect. The row id embeds the file path
    # (`<project>:rel:file:<path>:<name>:<type>:<line>`), so the path is recovered from it and
    # the file's imports are looked up by path. Measured on the 219-file draw: exactly 3 of
    # 1,653 promotions are file-level, all of them genuinely qualified (`io.Closer`).
    imp_by_path = {}
    for fid, ias, ip, ie in c.execute(
            "SELECT file_id, imported_as, import_path, is_external FROM brain_import"):
        rel = path_by_file.get(fid)
        if rel is None:
            continue
        q = ias or (ip.split('/')[-1] if ip else '')
        if q:
            imp_by_path.setdefault(rel, {})[q] = (ip, ie)

    rows = c.execute("""SELECT r.id, r.relationship_type, r.target_external,
          json_extract(r.metadata,'$.isStdlib'),
          json_extract(r.metadata,'$.stdlibPath'),
          json_extract(r.metadata,'$.externalReason'),
          json_extract(r.metadata,'$.callExpression'),
          json_extract(r.metadata,'$.selectorText'),
          json_extract(r.metadata,'$.qualifiedType'),
          r.source_symbol_id,
          r.target_symbol_id,
          r.source_external
        FROM brain_relationship r
        WHERE json_extract(r.metadata,'$.externalReason') = 'stdlib-qualified-import'""").fetchall()

    promoted = len(rows)
    bare = []            # ARM 1
    unproven = []        # ARM 2
    bound = []           # ARM 5
    by_type = collections.Counter()
    for rid, rt, te, isstd, sp, reason, ce, se, qt, src, tgt, src_ext in rows:
        by_type[rt] += 1
        if tgt is not None:
            bound.append(rid)
        fid = symf.get(src)
        d = imps.get(fid, {}) if fid else {}
        if not d and src_ext == "global":
            # File-level row: recover the path from the id and use that file's imports.
            # `<project>:rel:file:<path>:<name>:<type>:<line>` — the path is everything
            # between the `:rel:file:` marker and the last three colon-separated fields.
            marker = ":rel:file:"
            at = rid.find(marker)
            if at >= 0:
                rest = rid[at + len(marker):]
                field_parts = rest.split(":")
                if len(field_parts) >= 4:
                    d = imp_by_path.get(":".join(field_parts[:-3]), {})
        ok_qual = None
        for expr in (ce, se, qt):
            if not isinstance(expr, str) or expr.count('.') != 1:
                continue
            q = expr.split('.')[0]
            hit = d.get(q)
            if hit:
                ok_qual = (q, hit[0], hit[1])
                break
        if ok_qual is None:
            bare.append((rid, te, reason))
            continue
        if isstd != 1 or not sp:
            unproven.append((rid, te, ok_qual))
            continue
        q, path, external = ok_qual
        if not (path == sp or path.startswith(sp + '/')):
            unproven.append((rid, te, (q, path, sp)))
            continue
        if external != 1:
            unproven.append((rid, te, (q, path, 'not-external')))

    print(f"promoted rows (externalReason=stdlib-qualified-import): {promoted}")
    print(f"  by relationship type: {dict(by_type)}")
    print()
    print(f"ARM 1  promoted WITHOUT a pkg.Leaf qualifier from its own import : {len(bare)}")
    print(f"ARM 2  promoted WITHOUT the matching stdlib proof                 : {len(unproven)}")
    print(f"ARM 3  refutable bare-shaped promotions (must be 0, == ARM 1)    : {len(bare)}")
    print(f"ARM 4  population is non-empty (>= {a.expect_min})                        : {promoted >= a.expect_min}")
    print(f"ARM 5  already-bound rows relabelled external                    : {len(bound)}")

    fails = []
    if bare:
        fails.append(f"ARM 1 FAILED: {len(bare)} promoted rows have no qualifying pkg.Leaf proof; "
                     f"sample {bare[:3]}")
    if unproven:
        fails.append(f"ARM 2 FAILED: {len(unproven)} promoted rows lack the matching stdlib proof; "
                     f"sample {unproven[:3]}")
    if promoted < a.expect_min:
        fails.append(f"ARM 4 FAILED: only {promoted} promoted rows (expected >= {a.expect_min}) — "
                     "the promotion is vacuous")
    if bound:
        fails.append(f"ARM 5 FAILED: {len(bound)} already-bound rows were relabelled external")

    if fails:
        print()
        for f in fails:
            print("  ✗ " + f)
        return 1
    print("\n  ✓ all arms hold")
    return 0

if __name__ == '__main__':
    sys.exit(main())
