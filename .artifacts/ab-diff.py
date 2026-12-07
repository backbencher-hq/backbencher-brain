#!/usr/bin/env python3
"""ab-diff.py — the four-domain before/after table for one corpus.

"before" = v0.2.4 (released, unfixed).  "after" = HEAD (unreleased fixes).

Every row is a direct COUNT over the store each version built from the SAME corpus. Nothing is
inferred and nothing is carried over from the board: the board's claims are re-derived here or
they are not reported.
"""
import sqlite3, sys, os, glob

DOMAINS = [
    ("index", [
        ("files",                "SELECT count(*) FROM brain_file"),
        ("symbols",              "SELECT count(*) FROM brain_symbol"),
        ("relationships",        "SELECT count(*) FROM brain_relationship"),
        ("imports",              "SELECT count(*) FROM brain_import"),
    ]),
    ("resolution", [
        ("bound",                "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL"),
        ("unresolved",           "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NULL"),
        ("calls",                "SELECT count(*) FROM brain_relationship WHERE relationship_type='calls'"),
        ("calls bound",          "SELECT count(*) FROM brain_relationship WHERE relationship_type='calls' AND target_symbol_id IS NOT NULL"),
        ("contains",             "SELECT count(*) FROM brain_relationship WHERE relationship_type='contains'"),
        ("contains dangling",    "SELECT count(*) FROM brain_relationship WHERE relationship_type='contains' AND target_symbol_id IS NULL"),
        ("dup rel groups",       """SELECT count(*) FROM (SELECT count(*) n FROM brain_relationship
                                     WHERE source_symbol_id IS NOT NULL AND target_symbol_id IS NOT NULL
                                     GROUP BY source_symbol_id,target_symbol_id,relationship_type,line_number
                                     HAVING n>1)"""),
    ]),
    ("enrichment", [
        ("context NOT NULL",     "SELECT count(*) FROM brain_relationship WHERE context IS NOT NULL"),
        ("bindingBasis",         "SELECT count(*) FROM brain_relationship WHERE metadata LIKE '%bindingBasis%'"),
        ("bindingPolicy",        "SELECT count(*) FROM brain_relationship WHERE metadata LIKE '%bindingPolicy%'"),
        ("isExternalTarget",     "SELECT count(*) FROM brain_relationship WHERE metadata LIKE '%isExternalTarget%'"),
        ("confidence=0.9",       "SELECT count(*) FROM brain_relationship WHERE confidence=0.9"),
        ("distinct confidence",  "SELECT count(DISTINCT confidence) FROM brain_relationship"),
    ]),
    ("embeddings", [
        ("embedding rows",       "SELECT count(*) FROM brain_semantic_embedding"),
        ("with blob",            "SELECT count(*) FROM brain_semantic_embedding WHERE embedding_blob IS NOT NULL"),
    ]),
    ("cross-language", [
        ("flagged rels",         "SELECT count(*) FROM brain_relationship WHERE is_cross_language=1"),
        ("with mechanism",       "SELECT count(*) FROM brain_relationship WHERE is_cross_language=1 AND bridge_mechanism IS NOT NULL"),
    ]),
]


def open_ro(datadir):
    dbs = glob.glob(os.path.join(datadir, "projects", "*", "brain.db"))
    if not dbs:
        sys.exit(f"no store under {datadir}")
    c = sqlite3.connect(f"file:{dbs[0]}?mode=ro", uri=True, timeout=30)
    c.execute("PRAGMA query_only=1")
    return c


def q(c, sql):
    try:
        return c.execute(sql).fetchone()[0]
    except Exception as e:
        return f"ERR({str(e)[:28]})"


def main():
    before, after = sys.argv[1], sys.argv[2]
    cb, ca = open_ro(before), open_ro(after)
    print(f"before = v0.2.4 (released)   {before}")
    print(f"after  = HEAD   (unreleased) {after}\n")
    print(f"{'':22} {'before':>12} {'after':>12} {'delta':>12}")
    print("-" * 62)
    for domain, metrics in DOMAINS:
        print(f"[{domain}]")
        for label, sql in metrics:
            b, a = q(cb, sql), q(ca, sql)
            if isinstance(b, int) and isinstance(a, int):
                d = a - b
                mark = "" if d == 0 else ("  <<<" if d < 0 else "  >>>")
                print(f"  {label:20} {b:12,} {a:12,} {d:+12,}{mark}")
            else:
                print(f"  {label:20} {str(b):>12} {str(a):>12}")
        print()


if __name__ == "__main__":
    main()
