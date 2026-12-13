#!/usr/bin/env python3
"""SAME-POPULATION comparison: did the corpus widening close the rows the plan predicted?

The two stores have DIFFERENT populations (454,075 vs 755,304 dart edges), so comparing
absolute GAP totals would credit the widening for resolving rows AND blame it for new
unresolved rows the new files brought with them. That is the classic denominator mistake.

So this measures the SAME rows in both stores: edges whose SOURCE file was already in the
original corpus (the `packages/flutter` package). Those rows existed before and after, so the
delta on them is exactly the effect of widening the corpus underneath them.
"""
import sqlite3, subprocess, sys, collections
OLD = ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db"
NEW = ".tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db"
TS = ('import { byDesignPolicySql } from "./src/ast/binding-policy-taxonomy";'
      'process.stdout.write(byDesignPolicySql("json_extract(r.metadata, \'$.bindingPolicy\')"))')
pred = subprocess.run(["node_modules/.bin/tsx", "-e", TS], capture_output=True, text=True).stdout.strip()

def census(db, scope_sql, params):
    """(kind, edges, resolved, external, by_design) for the rows matching scope_sql."""
    return db.execute(f"""
      SELECT r.relationship_type, COUNT(*),
             SUM(r.target_symbol_id IS NOT NULL),
             SUM(CASE WHEN r.target_symbol_id IS NULL
                       AND json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 1
                      WHEN r.target_symbol_id IS NULL
                       AND json_extract(r.metadata,'$.isExternalTarget')=1 THEN 1 ELSE 0 END),
             SUM(CASE WHEN r.target_symbol_id IS NULL
                       AND json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 0
                      WHEN r.target_symbol_id IS NULL
                       AND json_extract(r.metadata,'$.isExternalTarget')=1 THEN 0
                      WHEN {pred} THEN 1 ELSE 0 END)
        FROM brain_relationship r
        JOIN brain_symbol ss ON ss.id=r.source_symbol_id
        JOIN brain_file f ON f.id=ss.file_id
       WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' {scope_sql}
       GROUP BY 1""", params).fetchall()

# THE SAME POPULATION IN BOTH STORES: source file inside the original `packages/flutter` package.
# Old store paths are already root-relative ('lib/...'); the new store is checkout-relative.
OLD_SCOPE = ""
NEW_SCOPE = "AND f.relative_path LIKE 'packages/flutter/%'"

o = sqlite3.connect(f"file:{OLD}?mode=ro", uri=True); o.execute("PRAGMA query_only=1")
n = sqlite3.connect(f"file:{NEW}?mode=ro", uri=True); n.execute("PRAGMA query_only=1")
opid = o.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]
npid = n.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

before = {r[0]: r[1:] for r in census(o, OLD_SCOPE, (opid,))}
after  = {r[0]: r[1:] for r in census(n, NEW_SCOPE, (npid,))}

def pct(a, b): return f"{a/b*100:5.1f}" if b else "  0.0"
print("SAME POPULATION: dart edges whose SOURCE file is in packages/flutter/**\n")
print(f"{'kind':<13}{'edges':>9}{'  before GAP':>13}{'  after GAP':>12}{'   delta':>9}{'  before cov%':>14}{'  after cov%':>13}")
print("-" * 76)
TB = collections.Counter(); TA = collections.Counter()
for k in sorted(set(before) | set(after), key=lambda x: -(before.get(x, (0,))[0])):
    b = before.get(k, (0, 0, 0, 0)); a = after.get(k, (0, 0, 0, 0))
    gb = b[0]-b[1]-b[2]-b[3]; ga = a[0]-a[1]-a[2]-a[3]
    TB.update({"e": b[0], "r": b[1], "x": b[2], "d": b[3], "g": gb})
    TA.update({"e": a[0], "r": a[1], "x": a[2], "d": a[3], "g": ga})
    print(f"{k:<13}{b[0]:>9,}{gb:>13,}{ga:>12,}{ga-gb:>+9,}{pct(b[1],b[0]-b[2]):>14}{pct(a[1],a[0]-a[2]):>13}")
print("-" * 76)
print(f"{'TOTAL':<13}{TB['e']:>9,}{TB['g']:>13,}{TA['g']:>12,}{TA['g']-TB['g']:>+9,}{pct(TB['r'],TB['e']-TB['x']):>14}{pct(TA['r'],TA['e']-TA['x']):>13}")
print(f"\n  resolved  before {TB['r']:,} -> after {TA['r']:,}   ({TA['r']-TB['r']:+,})")
print(f"  GAP       before {TB['g']:,} -> after {TA['g']:,}   ({TA['g']-TB['g']:+,})")
for lbl, T in (("before", TB), ("after", TA)):
    s = T['r']+T['x']+T['d']+T['g']
    print(f"  contract {lbl}: {T['r']:,}+{T['x']:,}+{T['d']:,}+{T['g']:,} = {s:,}  {'PASS' if s==T['e'] else 'FAIL'}")
