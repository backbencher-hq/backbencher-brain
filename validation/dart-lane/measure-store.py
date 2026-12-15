#!/usr/bin/env python3
"""Four-bucket census for ANY dart store, using the SHARED taxonomy (never a hand-written list).

    edges = resolved + external + by_design + GAP
"""
import sqlite3, subprocess, sys, collections
DB = sys.argv[1]
TS = ('import { byDesignPolicySql } from "./src/ast/binding-policy-taxonomy";'
      'process.stdout.write(byDesignPolicySql("json_extract(r.metadata, \'$.bindingPolicy\')"))')
pred = subprocess.run(["node_modules/.bin/tsx", "-e", TS], capture_output=True, text=True).stdout.strip()
if not pred.startswith("("): sys.exit(f"FATAL predicate: {pred[:200]!r}")

db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
proj = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]
st = db.execute("SELECT status,total_files,indexed_files,total_symbols,total_relationships FROM brain_index_status WHERE project_id=?", (proj,)).fetchone()

# ── A RESOLVED ROW IS NEVER BY-DESIGN. THE GUARD IS NOT OPTIONAL ─────────────────────────────
# This CASE had no `target_symbol_id IS NULL` guard on its by-design branch, so a row that a later
# pass RE-RESOLVED while leaving a stale `refused-` policy in metadata was counted as BOTH resolved
# and by-design. Measured on the dart store: 62,444 resolved rows carried a stale refused- policy
# (refused-r1-bare-leaf-unscoped 26,658, refused-cross-language-leaf 18,866,
# refused-non-code-target-language 7,918, ...). The census then reported a NEGATIVE GAP of -39,012,
# which is arithmetically impossible and is the only reason the bug was caught: the contract still
# "closed" because the double-count sat on both sides of it.
rows = db.execute(f"""
 SELECT r.relationship_type,
        COUNT(*),
        SUM(r.target_symbol_id IS NOT NULL),
        SUM(CASE WHEN r.target_symbol_id IS NULL
                  AND json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 1
                 WHEN r.target_symbol_id IS NULL
                  AND json_extract(r.metadata,'$.isExternalTarget')=1 THEN 1 ELSE 0 END),
        SUM(CASE WHEN r.target_symbol_id IS NULL
                  AND json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 0
                 WHEN r.target_symbol_id IS NULL
                  AND json_extract(r.metadata,'$.isExternalTarget')=1 THEN 0
                 WHEN r.target_symbol_id IS NULL AND ({pred}) THEN 1 ELSE 0 END)
   FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id=r.source_symbol_id
   JOIN brain_file f ON f.id=ss.file_id
  WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'
  GROUP BY 1 ORDER BY 2 DESC""", (proj,)).fetchall()

print(f"store {DB.split('/')[-2][:8]}  status={st[0]}  files={st[2]}/{st[1]}  symbols={st[3]:,}  rels={st[4]:,}\n")
def pct(a,b): return f"{a/b*100:5.1f}" if b else "  0.0"
print(f"{'kind':<14}{'edges':>10}{'resolved':>10}{'  cov%':>7}{'external':>10}{'by_design':>11}{'GAP':>9}")
print("-"*72)
T=collections.Counter()
for t,e,res,ext,byd in rows:
    res,ext,byd = res or 0,ext or 0,byd or 0
    gap=e-res-ext-byd
    T.update({"e":e,"r":res,"x":ext,"d":byd,"g":gap})
    print(f"{t:<14}{e:>10,}{res:>10,}{pct(res,e-ext):>7}{ext:>10,}{byd:>11,}{gap:>9,}")
print("-"*72)
print(f"{'TOTAL':<14}{T['e']:>10,}{T['r']:>10,}{pct(T['r'],T['e']-T['x']):>7}{T['x']:>10,}{T['d']:>11,}{T['g']:>9,}")
s=T['r']+T['x']+T['d']+T['g']
verdict = "PASS" if s == T['e'] else ("FAIL vs edges " + format(T['e'], ","))
print(f"\nCONTRACT {T['r']:,} + {T['x']:,} + {T['d']:,} + {T['g']:,} = {s:,}  {verdict}")
print(f"INTERNAL COVERAGE {T['r']:,}/{T['e']-T['x']:,} = {pct(T['r'],T['e']-T['x']).strip()}%")
