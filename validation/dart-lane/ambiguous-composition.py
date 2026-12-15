#!/usr/bin/env python3
"""COMPOSITION OF THE AMBIGUOUS ROWS — the number that decides whether (a') is a real fix.

`applyDartLibraryReachabilityRestore` restores a withdrawn row only when the target name has
exactly ONE declaration in the PROJECT. On the wide corpus that fails for 25,202 of 26,721 rows,
so the pass recovered 63.

The proposed `(a')` relaxes that to: unique among REACHABLE declarations, grouped by (name, owner),
accepting only when exactly one OWNER-CLASS exists. That is worth building ONLY if the ambiguity is
mostly the SAME declaration reached by several paths (re-export duplicates), and worthless if it is
DIFFERENT declarations that merely share a name — in the latter case no owner grouping can tell us
which one the source meant, and the honest answer is to leave the rows withdrawn.

So this measures, for every ambiguous row, the declaration set of its target name:
  SAME-OWNER     every declaration is a member of the SAME owner class (or all are top-level
                 with the same name) -> (a') can bind it provably
  DIFFERENT-OWNER two or more owner classes -> genuinely ambiguous, (a') cannot help
  BOTH           multiple owners AND multiple same-owner duplicates -> still DIFFERENT-OWNER for
                 the decision, because more than one owner exists

Also applies the REACHABILITY filter, because (a') only ever looks at reachable declarations: an
ambiguous row whose reachable set collapses to one owner is restorable even when the PROJECT has
many declarations. That is the entire point, so it is measured both ways.
"""
import sqlite3, sys, collections
DB = sys.argv[1]
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

# declarations by name, with their owner (owner_symbol_id -> owner name)
decls = collections.defaultdict(list)
for sid, name, owner in db.execute("""SELECT s.id, s.name, o.name
        FROM brain_symbol s LEFT JOIN brain_symbol o ON o.id = s.owner_symbol_id
       WHERE s.project_id = ? AND s.name IS NOT NULL AND s.name <> ''""", (pid,)):
    decls[name].append((sid, owner))

# module -> file, and the import/export graph, same as the shipped oracle
modfile = {s: f for s, f in db.execute(
    "SELECT id, file_id FROM brain_symbol WHERE project_id=? AND symbol_type='module'", (pid,))}
def edges(t):
    g = collections.defaultdict(set)
    for s, tg in db.execute("""SELECT source_symbol_id, target_symbol_id FROM brain_relationship
          WHERE project_id=? AND relationship_type=? AND target_symbol_id IS NOT NULL""", (pid, t)):
        a, b = modfile.get(s), modfile.get(tg)
        if a and b and a != b: g[a].add(b)
    return g
imp, exp = edges("imports"), edges("exports")
cc, rc_ = {}, {}
def clo(f):
    if f in cc: return cc[f]
    seen, st = set(), list(exp.get(f, ()))
    while st:
        c = st.pop()
        if c in seen: continue
        seen.add(c); st.extend(exp.get(c, ()))
    cc[f] = seen; return seen
def reach(src):
    if src in rc_: return rc_[src]
    out = set()
    for m in imp.get(src, ()): out.add(m); out |= clo(m)
    rc_[src] = out; return out

rows = db.execute("""SELECT r.target_external, ss.file_id
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file f ON f.id = ss.file_id
      WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'""", (pid,)).fetchall()

# files that declare each symbol id, so reachability can be tested per declaration
sy_file = {sid: f for sid, f in db.execute(
    "SELECT id, file_id FROM brain_symbol WHERE project_id=?", (pid,))}

proj_owner = collections.Counter()   # PROject-wide view
reach_owner = collections.Counter()  # reachability-filtered view (what (a') would see)
n_amb = 0
for name, sf in rows:
    cands = decls.get(name, [])
    if len(cands) != 1:
        n_amb += 1
        owners = set(o for _sid, o in cands)
        if len(owners) <= 1: proj_owner["SAME-OWNER"] += 1
        else: proj_owner["DIFFERENT-OWNER"] += 1
        # (a') view: only declarations whose FILE is reachable from the source
        r = reach(sf)
        inscope = [(sid, o) for sid, o in cands if sy_file.get(sid) in r]
        rown = set(o for _sid, o in inscope)
        if not inscope: reach_owner["NO reachable declaration"] += 1
        elif len(rown) <= 1: reach_owner["SAME-OWNER (restorable by (a'))"] += 1
        else: reach_owner["DIFFERENT-OWNER"] += 1

print(f"ambiguous rows (name has != 1 declaration in project): {n_amb:,}\n")
print("PROJECT-WIDE view (the current, too-strict test):")
for k, v in proj_owner.most_common(): print(f"  {k:<40}{v:>9,}  ({v/n_amb*100:.1f}%)")
print("\nREACHABILITY-FILTERED view (what (a') would actually see):")
for k, v in reach_owner.most_common(): print(f"  {k:<40}{v:>9,}  ({v/n_amb*100:.1f}%)")
