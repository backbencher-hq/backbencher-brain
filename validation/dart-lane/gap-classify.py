#!/usr/bin/env python3
"""CLASSIFY the dart GAP on the WHOLE population, and run the decisive "is it findable?" test.

Shape tells you what a resolver NEEDS. Only the join against brain_symbol tells you whether there
is anything to FIND. Both are reported, per name shape.
"""
import sqlite3, subprocess, sys, collections
DB = sys.argv[1]
TS = ('import { byDesignPolicySql } from "./src/ast/binding-policy-taxonomy";'
      'process.stdout.write(byDesignPolicySql("json_extract(r.metadata, \'$.bindingPolicy\')"))')
pred = subprocess.run(["node_modules/.bin/tsx","-e",TS],capture_output=True,text=True).stdout.strip()
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

GAP_WHERE = f"""r.project_id=? AND lower(COALESCE(f.language,''))='dart'
  AND r.target_symbol_id IS NULL
  AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1
  AND json_extract(r.metadata,'$.bindingPolicy') IS NULL"""
rows = db.execute(f"""
  SELECT r.target_external, r.relationship_type
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id=r.source_symbol_id
    JOIN brain_file f ON f.id=ss.file_id
   WHERE {GAP_WHERE}""", (pid,)).fetchall()
N = len(rows)
print(f"DART GAP (NULL bindingPolicy, not external): {N:,}\n")

def shape(t):
    if t is None or t == "": return "empty"
    if "." in t: return "dotted (Class.member)" if t.split(".")[0][:1].isupper() else "dotted (other)"
    if ":" in t: return "colon specifier"
    return "bare name"

# the decisive test: does a stored symbol carry the LEAF?
syms = set(n for (n,) in db.execute("SELECT DISTINCT name FROM brain_symbol"))
syms_lower = set(n.lower() for n in syms)
by = collections.Counter(); test = collections.Counter()
for tex, typ in rows:
    sh = shape(tex)
    by[sh] += 1
    leaf = (tex or "").split(".")[-1]
    if leaf and "." not in (tex or ""): leaf = tex or ""
    if leaf in syms or (leaf and leaf.lower() in syms_lower):
        test[(sh, "leaf PRESENT as a symbol")] += 1
    else:
        test[(sh, "leaf ABSENT from every symbol")] += 1

print(f"{'shape':<26}{'rows':>8}{'share':>8}{'leaf present':>15}{'leaf absent':>13}")
print("-"*72)
for sh, c in by.most_common():
    p = test.get((sh,"leaf PRESENT as a symbol"),0)
    a = test.get((sh,"leaf ABSENT from every symbol"),0)
    print(f"{sh:<26}{c:>8,}{c/N*100:>7.1f}%{p:>15,}{a:>13,}")
tp = sum(v for (k,x),v in test.items() if x=="leaf PRESENT as a symbol")
ta = sum(v for (k,x),v in test.items() if x=="leaf ABSENT from every symbol")
print("-"*72)
print(f"{'TOTAL':<26}{N:>8,}{100.0:>7.1f}%{tp:>15,}{ta:>13,}")
print(f"\nDECISIVE: {tp:,} of {N:,} ({tp/N*100:.1f}%) have their leaf name declared SOMEWHERE in the store")
print(f"          {ta:,} of {N:,} ({ta/N*100:.1f}%) name nothing any symbol declares")

print("\ntop 12 gap targets:")
for tex, c in collections.Counter(t for t,_ in rows).most_common(12):
    leaf = tex.split(".")[-1] if "." in tex else tex
    print(f"  {c:>6,}  {tex:<42} leaf {'PRESENT' if leaf in syms else 'ABSENT'}")
