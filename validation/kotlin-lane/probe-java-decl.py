#!/usr/bin/env python3
"""Does the JAVA checker's DECL_PATS decide an `exports` row on a NON-declaration?

DECL_PATS[2] is `\\b{e}\\s*[(=;]` — ANY occurrence of the name followed by `(`. On the line
`Result r = Pair.of(a, b);` that pattern MATCHES for the name `Pair`, and on `override val r = Foo.bar()`
it matches for `bar`. So the test accepts a CALL or a MEMBER ACCESS as a declaration.

This measures how often that loose pattern is the one that decides a live `exports` verdict, using the
java checker's own regexes verbatim, and reports the population it could over-accept.
"""
import sqlite3, re, os, sys
DB = sys.argv[1]
CORPUS = sys.argv[2]
DECL_PATS = (
    r"\b(?:class|interface|enum|record|@interface)\s+{e}\b",
    r"\b(?:void|int|long|double|float|boolean|char|byte|short|[A-Z][\w$.<>\[\], ?]*)\s+{e}\s*[(=;,]",
    r"\b{e}\s*[(=;]",
)
con=sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
proj=con.execute("SELECT project_id FROM brain_file LIMIT 1").fetchone()[0]
rows=con.execute("""SELECT r.id, ts.name, r.line_number, sf.relative_path
 FROM brain_relationship r
 JOIN brain_symbol ss ON ss.id=r.source_symbol_id
 JOIN brain_file sf ON sf.id=ss.file_id
 JOIN brain_symbol ts ON ts.id=r.target_symbol_id
 WHERE r.project_id=? AND sf.language='java' AND r.relationship_type='exports'""",(proj,)).fetchall()
cache={}
def lines_of(rel):
    if rel not in cache:
        try: cache[rel]=open(os.path.join(CORPUS,rel),encoding="utf-8",errors="replace").read().splitlines()
        except Exception: cache[rel]=None
    return cache[rel]
bystrict=0; byLooseOnly=0; undecided=0; samples=[]
for rid,tname,line,rel in rows:
    ls=lines_of(rel) if rel else None
    if not ls or not line or line>len(ls): undecided+=1; continue
    L=ls[line-1]
    strict = any(re.search(p.format(e=re.escape(tname)),L) for p in DECL_PATS[:2])
    loose  = bool(re.search(DECL_PATS[2].format(e=re.escape(tname)),L))
    if strict: bystrict+=1
    elif loose:
        byLooseOnly+=1
        if len(samples)<10: samples.append((tname,rel,line,L.strip()[:90]))
    else: undecided+=1
print(f"java exports rows: {len(rows)}")
print(f"  decided by a REAL declaration pattern : {bystrict}")
print(f"  decided ONLY by `name(` (loose)      : {byLooseOnly}   <-- a call/member read as a declaration")
print(f"  undecided                            : {undecided}")
for s in samples: print("   ",s)
