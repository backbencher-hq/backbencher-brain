#!/usr/bin/env python3
"""GO LANE — verify every promoted stdlib claim AGAINST THE SOURCE FILE, not the store.

WHY SOURCE AND NOT THE STORE. Every arm in verify-stdlib-promotion.py checks the store against
ITSELF: metadata against metadata, plus a join back to brain_import which the same run wrote. A
claim can be internally consistent and still be about a line that does not exist. This reads the
actual `.go` file at the promoted row's recorded line and requires the QUALIFIED TEXT the row
claims to appear there. That is the only check that can catch a row whose line number or
expression was invented downstream.

THE RULE, stated so a failure is interpretable: for a promoted row naming `pkg.Leaf` at line L of
file F, the text of F at line L (or within a 2-line window, because a call may be wrapped) must
contain `pkg.Leaf`. Anything else is a claim the source does not support.

USAGE python3 verify-promotion-at-source.py --db <brain.db> --corpus <dir> [--sample N]
Exit 0 when every checked row is confirmed by its source line; exit 1 otherwise.
"""
import argparse, json, os, re, sqlite3, sys

def row_file_path(rid):
    """Recover the repository-relative path from a relationship id.

    The id is `<project>:rel:file:<path>:<name>:<type>:<line>` for a symbol row and
    `<project>:rel:<project>:rel:file:<path>:...` in the doubly-prefixed form; the path is the
    text between `:rel:file:` and the LAST three colon-separated fields.
    """
    marker = ":rel:file:"
    at = rid.rfind(marker)
    if at < 0:
        return None
    rest = rid[at + len(marker):]
    parts = rest.split(":")
    if len(parts) < 4:
        return None
    return ":".join(parts[:-3])

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--sample", type=int, default=0, help="0 = check every row")
    a = ap.parse_args()
    db = sqlite3.connect("file:" + a.db + "?mode=ro", uri=True)
    c = db.cursor()
    rows = c.execute("""SELECT r.id, r.target_external, r.line_number,
          json_extract(r.metadata,'$.callExpression'),
          json_extract(r.metadata,'$.qualifiedType'),
          json_extract(r.metadata,'$.selectorText'),
          r.source_symbol_id, r.source_external
        FROM brain_relationship r
        WHERE json_extract(r.metadata,'$.externalReason') = 'stdlib-qualified-import'""").fetchall()
    if a.sample and len(rows) > a.sample:
        rows = rows[: a.sample]
    srcfile = {r[0]: r[1] for r in c.execute("SELECT id, file_id FROM brain_symbol")}
    path_by_file = {r[0]: r[1] for r in c.execute("SELECT id, relative_path FROM brain_file")}

    checked = confirmed = nosource = noline = 0
    bad = []
    for rid, te, line, ce, qt, se, src, src_ext in rows:
        # the path: from the id when file-level, else from the source symbol's file
        path = row_file_path(rid) if src_ext == "global" or src is None else path_by_file.get(srcfile.get(src, ""))
        if not path:
            nosource += 1
            continue
        # `row_file_path` on a symbol-bearing id yields the SYMBOL part; prefer the file table.
        if src is not None:
            cand = path_by_file.get(srcfile.get(src, ""))
            if cand:
                path = cand
        full = os.path.join(a.corpus, path)
        if not os.path.isfile(full):
            nosource += 1
            continue
        expr = ce or qt or se
        if not isinstance(expr, str) or expr.count(".") != 1:
            bad.append((rid, "non-qualified expression", expr))
            continue
        if not isinstance(line, int) or line <= 0:
            noline += 1
            continue
        try:
            with open(full, encoding="utf8", errors="replace") as fh:
                lines = fh.readlines()
        except Exception:
            nosource += 1
            continue
        checked += 1
        window = "".join(lines[max(0, line - 2): line + 1])
        # The qualifier and leaf must BOTH appear, as a dotted pair, in the window.
        pat = re.escape(expr)
        if re.search(pat, window):
            confirmed += 1
        else:
            bad.append((rid, f"line {line} does not contain {expr!r}", path))

    print(f"promoted rows examined : {len(rows)}")
    print(f"  source line checked  : {checked}")
    print(f"  confirmed at source  : {confirmed}")
    print(f"  no source file found : {nosource}")
    print(f"  no line number       : {noline}")
    print(f"  NOT confirmed        : {len(bad)}")
    if bad:
        print()
        for b in bad[:10]:
            print("  ✗", b)
        return 1
    if checked == 0:
        print("\n  ✗ VACUOUS: no row could be checked against source")
        return 1
    if confirmed != checked:
        return 1
    print("\n  ✓ every checked promotion is confirmed by its own source line")
    return 0

if __name__ == "__main__":
    sys.exit(main())
