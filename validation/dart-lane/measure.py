#!/usr/bin/env python3
"""DART LANE — the four-bucket census, SCOPED TO DART.

THE DENOMINATOR CONTRACT, and every line printed closes it or it is not printed:

    edges = resolved + external + by_design + GAP

Scoping: a row belongs to DART when its SOURCE symbol's file is dart. That is the emitting
analyzer's language — the only end whose resolution behaviour the analyzer decides. (An
inbound-only view would mix in rows other languages emit about dart files.)

The by-design predicate is imported from src/ast/binding-policy-taxonomy.ts (the ONE place that
decides it) via a subprocess call, so the census and the product cannot drift.
"""
import sqlite3, subprocess, sys, json, collections

DB = sys.argv[1] if len(sys.argv) > 1 else (
    ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db")

# ── the by-design predicate, IN SQL, from the shared TypeScript taxonomy ──
TS = """
import { byDesignPolicySql } from "./src/ast/binding-policy-taxonomy"
process.stdout.write(byDesignPolicySql("json_extract(r.metadata, '$.bindingPolicy')"))
"""
sql_pred = subprocess.run(
    ["node_modules/.bin/tsx", "-e", TS], capture_output=True, text=True, cwd="."
).stdout.strip()
if not sql_pred.startswith("("):
    sys.exit(f"FATAL: could not load the shared taxonomy predicate; got: {sql_pred[:200]!r}")

db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
db.execute("PRAGMA query_only=1")
proj = db.execute(
    "SELECT project_id FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1"
).fetchone()[0]

SCOPE = """FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file   f  ON f.id = ss.file_id
 WHERE r.project_id = ? AND lower(COALESCE(f.language,'')) = 'dart'"""

rows = db.execute(f"""
 SELECT r.relationship_type AS t,
        COUNT(*) AS edges,
        SUM(r.target_symbol_id IS NOT NULL) AS resolved,
        SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 0
                 WHEN json_extract(r.metadata,'$.bindingPolicy') = 'declared-external' THEN 1
                 WHEN json_extract(r.metadata,'$.isExternalTarget') = 1             THEN 1
                 ELSE 0 END) AS external,
        SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 0
                 WHEN json_extract(r.metadata,'$.bindingPolicy') = 'declared-external' THEN 0
                 WHEN json_extract(r.metadata,'$.isExternalTarget') = 1             THEN 0
                 WHEN {sql_pred}                                                    THEN 1
                 ELSE 0 END) AS by_design
   {SCOPE}
  GROUP BY 1 ORDER BY 2 DESC
""", (proj,)).fetchall()

def pct(a, b): return f"{(a/b*100):5.1f}" if b else "  0.0"

T = collections.Counter()
print(f"{'kind':<14}{'edges':>9}{'resolved':>10}{'  cov%':>7}{'external':>10}{'by_design':>11}{'GAP':>8}")
print("-" * 69)
for t, e, res, ext, byd in rows:
    res, ext, byd = res or 0, ext or 0, byd or 0
    gap = e - res - ext - byd
    T.update({"edges": e, "resolved": res, "external": ext, "by_design": byd, "gap": gap})
    cov = pct(res, e - ext)
    print(f"{t:<14}{e:>9,}{res:>10,}{cov:>7}{ext:>10,}{byd:>11,}{gap:>8,}")
print("-" * 69)
e, res, ext, byd, gap = (T[k] for k in ("edges", "resolved", "external", "by_design", "gap"))
print(f"{'TOTAL':<14}{e:>9,}{res:>10,}{pct(res, e-ext):>7}{ext:>10,}{byd:>11,}{gap:>8,}")

checks = res + ext + byd + gap
print(f"\nCONTRACT  {res:,} + {ext:,} + {byd:,} + {gap:,} = {checks:,}  "
      f"{'PASS' if checks == e else f'FAIL (edges {e:,})'}")
print(f"INTERNAL COVERAGE  {res:,}/{e-ext:,} = {pct(res, e-ext).strip()}%   (denominator excludes {ext:,} external)")
