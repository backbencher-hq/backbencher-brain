#!/usr/bin/env python3
"""DART LANE — what is IN the gap, using the SHARED taxonomy (never a hand-written prefix list).

Prints the gap by (kind, policy, receiverCause) and proves the two instruments agree:
positive and negated forms of the SAME predicate must partition the unresolved population.
"""
import sqlite3, subprocess, sys, collections
DB = sys.argv[1] if len(sys.argv) > 1 else (
    ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db")
TS = ('import { byDesignPolicySql } from "./src/ast/binding-policy-taxonomy";'
      'process.stdout.write(byDesignPolicySql("json_extract(r.metadata, \'$.bindingPolicy\')"))')
pred = subprocess.run(["node_modules/.bin/tsx", "-e", TS], capture_output=True, text=True).stdout.strip()
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
proj = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

S = """FROM brain_relationship r
 JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file f ON f.id=ss.file_id
 WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'"""
U = S + " AND r.target_symbol_id IS NULL"
# `IS 1` / `IS NOT 1`, never `= 1` under NOT: json_extract returns NULL for an absent key,
# and `NOT (NULL = 1)` is NULL, so a negated `= 1` silently DROPS every row with no such key.
# That is the same SQL-NULL trap the shared taxonomy documents, met here a second time.
EXT = "json_extract(r.metadata,'$.isExternalTarget') IS 1"

unres = db.execute(f"SELECT COUNT(*) {U}", (proj,)).fetchone()[0]
ext   = db.execute(f"SELECT COUNT(*) {U} AND {EXT}", (proj,)).fetchone()[0]
byd   = db.execute(f"SELECT COUNT(*) {U} AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1 AND {pred}", (proj,)).fetchone()[0]
gap   = db.execute(f"SELECT COUNT(*) {U} AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1 AND NOT ({pred})", (proj,)).fetchone()[0]
print(f"unresolved {unres:,} = external {ext:,} + by_design {byd:,} + GAP {gap:,}")
print(f"PARTITION CHECK: {ext+byd+gap:,} {'PASS' if ext+byd+gap==unres else 'FAIL'}\n")

q = f"""SELECT r.relationship_type, COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'(none)'),
        COALESCE(json_extract(r.metadata,'$.receiverCause'),'-'), COUNT(*)
        {U} AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1 AND NOT ({pred}) GROUP BY 1,2,3 ORDER BY 4 DESC"""
rows = db.execute(q, (proj,)).fetchall()
print(f"{'kind':<14}{'policy':<44}{'receiverCause':<27}{'rows':>8}")
print("-" * 93)
for t, pol, rc, c in rows[:22]:
    print(f"{t:<14}{pol:<44}{rc:<27}{c:>8,}")
bypol = collections.Counter(); bykind = collections.Counter()
for t, pol, rc, c in rows: bypol[pol] += c; bykind[t] += c
print("\nGAP by policy:")
for p, c in bypol.most_common(): print(f"  {p:<46}{c:>8,}")
print("GAP by kind:")
for t, c in bykind.most_common(): print(f"  {t:<46}{c:>8,}")
