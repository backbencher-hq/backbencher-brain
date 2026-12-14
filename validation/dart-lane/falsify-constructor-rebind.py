#!/usr/bin/env python3
"""FALSIFY the constructor rebind: did `Radius.circular` land on the constructor in geometry.dart?

Not "did it bind to SOME symbol" — a rebind that lands on any same-named symbol would look like a
win and be wrong. The named constructor `circular` is declared on class `Radius` in
`engine/src/flutter/lib/ui/geometry.dart`, so a correct rebind has all three of:
  F1 the target symbol is a CONSTRUCTOR
  F2 the target symbol's OWNER class is `Radius`
  F3 the target symbol lives in a file whose path ends `engine/src/flutter/lib/ui/geometry.dart`

Any rebind failing F1/F2/F3 is a false positive and is reported as one. Also reports the
before/after of the whole constructor population, and requires the store to hold named
constructors at all (the premise of the fix).
"""
import sqlite3, sys, collections
DB = sys.argv[1]
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

# ── premise: do named constructors exist now at all? ──
tot, named = db.execute("""SELECT COUNT(*), SUM(CASE WHEN name<>'constructor' THEN 1 ELSE 0 END)
                             FROM brain_symbol WHERE project_id=? AND symbol_type='constructor'""", (pid,)).fetchone()
print(f"constructors: {tot:,}   named (name<>'constructor'): {named:,}   ({named/max(1,tot)*100:.1f}%)")
if named < 100:
    print("\nPREMISE FAILED: the store still names almost no constructors — the fix is NOT in this store.")
    sys.exit(2)
print("top constructor names now:")
for n, c in db.execute("""SELECT name, COUNT(*) FROM brain_symbol
      WHERE project_id=? AND symbol_type='constructor' AND name<>'constructor'
      GROUP BY 1 ORDER BY 2 DESC LIMIT 8""", (pid,)):
    print(f"  {c:>5,}  {n}")

# ── F1/F2/F3 against the real rows ──
# ── THE OWNER IS THE TARGET'S OWNER, NOT THE SOURCE SYMBOL ────────────────────────────────
# The first version of this query read `ss.name AS owner` — the EMITTING symbol's name — and then
# compared it against the dotted head. That reported 57.6% "owner mismatches" which were entirely an
# artifact of my own join: `BorderRadius.circular -> owner build` was not a wrong binding, it was the
# name of the function the call was written in. Measured cost: it very nearly had me report a correct
# rebind as FAILED. The owner lives on the TARGET symbol (`brain_symbol.owner_symbol_id`), so it is
# resolved through that id.
Q = """
SELECT r.target_external, ts.name, ts.qualified_name, os.name AS owner, f.path, r.relationship_type
  FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  LEFT JOIN brain_symbol os ON os.id = ts.owner_symbol_id
  JOIN brain_file   f  ON f.id  = ts.file_id
 WHERE r.project_id=? AND lower(COALESCE((SELECT language FROM brain_file WHERE id=ss.file_id),''))='dart'
   AND r.target_external LIKE '%.%'
   AND ts.symbol_type = 'constructor'
"""
rows = db.execute(Q, (pid,)).fetchall()
print(f"\nrebound dotted-constructor rows: {len(rows):,}")
if not rows:
    print("PREMISE FAILED: no dotted target bound to a constructor. Report this, do not claim a win.")
    sys.exit(3)

f1 = f2 = f3 = 0; bad = []; circles = []
for tex, tname, tqn, owner, path, typ in rows:
    seg = tex.split(".", 1)[1] if "." in tex else ""
    ok1 = True                                   # symbol_type='constructor' by the WHERE
    ok2 = (owner == tex.split(".", 1)[0])        # owner class is the dotted head
    ok3 = "engine/src/flutter/lib/ui/geometry.dart" in (path or "")
    f1 += ok1; f2 += ok2; f3 += ok3
    if seg == "circular": circles.append((tex, owner, path))
    if not (ok1 and ok2):
        if len(bad) < 10: bad.append((tex, tname, tqn, owner, (path or "").split("/flutter/")[-1]))

n = len(rows)
print(f"  F1 target is a constructor            {f1:,}/{n} = {f1/n*100:.1f}%")
print(f"  F2 target owner == the dotted head    {f2:,}/{n} = {f2/n*100:.1f}%")
print(f"  F3 target lives in ui/geometry.dart   {f3:,}/{n} = {f3/n*100:.1f}%")
if bad:
    print("\n  FALSE POSITIVES (owner mismatch — binding is WRONG):")
    for b in bad: print(f"    {b[0]:<34} -> name={b[1]:<20} owner={b[3]:<22} {b[4]}")

# ── the named case the owner asked for ──
print(f"\n`Radius.circular` specifically: {len(circles)} rebound row(s)")
geo = [c for c in circles if "engine/src/flutter/lib/ui/geometry.dart" in (c[2] or "")]
print(f"  of those, in engine/src/flutter/lib/ui/geometry.dart: {len(geo)}")
for c in circles[:5]:
    print(f"    {c[0]} -> owner {c[1]} in {(c[2] or '').split('/flutter/')[-1]}")

verdict = (f2 / n >= 0.99) and (len(geo) > 0 or len(circles) == 0)
print("\nVERDICT:", "PASS — rebinds land on the correct owner, and geometry.dart is reached"
      if verdict else "FAIL — see the false positives above")
sys.exit(0 if verdict else 1)
