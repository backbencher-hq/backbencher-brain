#!/usr/bin/env python3
"""SOUNDNESS PROBE for the scala checker's DECLARATION verdicts.

QUESTION (the lead's): does the checker accept a RECEIVER as the declared name — the exact bug my
Kotlin falsifier had, where `fun String.unquoted()` was read as declaring `String`?

This does NOT edit the scala lane's files. It reimplements the checker's decision points VERBATIM and
adds ONE thing: for every row the checker marks OK as a DECLARATION, ask whether the only occurrence
of the target on that line is a dot-access (i.e. `X.name`) — in which case the line declares `X`'s
member `name`, not `name` itself, and the "declares-target" claim is unsupported.
"""
import sqlite3, collections, re, os, sys

DB = sys.argv[1] if len(sys.argv) > 1 else ".tmp-scala-lane/projects/2db92933446c333326f1705578bf334f4982f562/brain.db"
CORPUS = sys.argv[2] if len(sys.argv) > 2 else ".corpus3/scala-scalatra"
IDENT_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")

def bare_name(name):
    if name.endswith("()"): return name[:-2]
    i = name.find("(")
    return name[:i] if i > 0 else name

def occurrences(line, name):
    out = []
    for m in re.finditer(r"(?<![A-Za-z0-9_$])" + re.escape(name) + r"(?![A-Za-z0-9_$])", line):
        rest = line[m.end():].lstrip()
        prev = line[:m.start()].rstrip()
        lead = IDENT_RE.findall(prev)
        out.append({"kind": "dot-access" if prev.endswith(".") else "bare",
                    "prevWord": lead[-1] if lead else ""})
    return out

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
proj = con.execute("SELECT project_id FROM brain_file LIMIT 1").fetchone()[0]
rows = con.execute("""SELECT r.id, r.relationship_type, ts.name, r.line_number,
        json_extract(r.metadata,'$.bindingPolicy')
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id
  JOIN brain_file  sf ON sf.id=ss.file_id
  JOIN brain_symbol ts ON ts.id=r.target_symbol_id
  WHERE r.project_id=? AND sf.language='scala' AND r.target_symbol_id IS NOT NULL""",(proj,)).fetchall()
src_of = {}
for rid, rt, tname, line, pol in rows:
    src_of.setdefault((rid,), None)
srcrel = {}
for rid, rel in con.execute("""SELECT r.id, sf.relative_path FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
  WHERE r.project_id=? AND sf.language='scala'""",(proj,)):
    srcrel[rid]=rel
cache={}
def lines_of(rel):
    if rel not in cache:
        p=os.path.join(CORPUS, rel)
        try: cache[rel]=open(p,encoding="utf-8",errors="replace").read().splitlines()
        except Exception: cache[rel]=None
    return cache[rel]

checked=0; unsupported=0; samples=[]
for rid, rt, tname, line, pol in rows:
    if rt not in ("overrides","exports"): continue
    rel=srcrel.get(rid); ls=lines_of(rel) if rel else None
    if not ls or not line or line>len(ls): continue
    L=ls[line-1]
    if not L.strip(): continue
    # reproduce the checker's OK conditions for these two kinds
    ok=False
    if rt=="overrides" and re.search(r"\boverride\b",L) and occurrences(L,tname): ok=True
    if rt=="exports" and re.search(r"\b(?:def|val|var|class|trait|object|type|case\s+class|case\s+object)\s+"+re.escape(tname)+r"\b",L): ok=True
    if not ok: continue
    checked+=1
    occ=occurrences(L,tname)
    # Is EVERY occurrence a dot-access? then the name is only ever a MEMBER of something else here.
    if occ and all(o["kind"]=="dot-access" for o in occ):
        unsupported+=1
        if len(samples)<12: samples.append((rt,tname,rel,line,L.strip()[:90],[o["prevWord"] for o in occ]))
print(f"rows the checker decides as a DECLARATION: {checked}")
print(f"  ... where the target appears ONLY as a dot-access receiver: {unsupported}")
for s in samples: print("   ", s)
