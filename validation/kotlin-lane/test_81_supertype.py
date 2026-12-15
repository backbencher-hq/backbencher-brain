#!/usr/bin/env python3
"""THE 81: receivers whose STATIC type does not declare the member. Does a super_types walk find
exactly one declaration?

The lead's question, tested rather than argued. For each of the 81:
  1. resolve the static receiver type (from the field's return_type)
  2. walk super_types transitively
  3. count declarations of the called member across that hierarchy
     - exactly 1 -> DECIDABLE
     - 0 or >1  -> stays refused, named

Also honest about a limit: super_types carries NAMES, so a hierarchy walk can only follow types the
store has also indexed by that name. Cycles are guarded.
"""
import sqlite3, collections, re

DB = ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db"
con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)

sym = {}
for sid, nm, kind, own, rt, st in con.execute("""SELECT s.id,s.name,s.symbol_type,s.owner_symbol_id,s.return_type,s.super_types
    FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='kotlin'"""):
    sups = []
    if st and st.strip() not in ("", "[]"):
        try:
            import json as _j
            sups = [str(x) for x in _j.loads(st)]
        except Exception:
            sups = []
    sym[sid] = (nm, kind, own, rt, sups)

# owner symbol id -> its name (the TYPE a member belongs to)
own_name = {}
for sid, (nm, kind, own, rt, sups) in sym.items():
    own_name[sid] = nm

# TYPE NAME -> {member name -> count}
members = collections.defaultdict(collections.Counter)
# TYPE NAME -> [supertype names]
supers = collections.defaultdict(list)
for sid, (nm, kind, own, rt, sups) in sym.items():
    if own and own in sym:
        members[sym[own][0]][nm] += 1
    if sups:
        supers[nm].extend(sups)

# (owner id, prop name) -> return_type   for the field lookup
prop_at = collections.defaultdict(dict)
for sid, (nm, kind, own, rt, sups) in sym.items():
    if own is not None and kind == "property":
        prop_at[own][nm] = rt

named = collections.defaultdict(set)
for fid, iname, as_ in con.execute("""SELECT i.file_id,i.imported_name,i.imported_as FROM brain_import i
    JOIN brain_file f ON f.id=i.file_id WHERE f.language='kotlin'"""):
    named[fid].add(as_ or iname)

def hierarchy(base):
    """Transitive supertype names of `base`, cycle-guarded, plus base itself."""
    seen, stack = set(), [base]
    while stack:
        t = stack.pop()
        if not t or t in seen: continue
        seen.add(t)
        for s in supers.get(t, []):
            b = re.split(r"[<>?,. ]", s)[0].strip()
            if b and b not in seen: stack.append(b)
    return seen

rows = con.execute("""SELECT r.target_external, ss.id, ss.owner_symbol_id, ss.file_id,
        json_extract(r.metadata,'$.kotlinCallExpression')
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE sf.language='kotlin'
     AND json_extract(r.metadata,'$.bindingPolicy')='refused-non-code-target-language'""").fetchall()

c = collections.Counter(); ex = collections.defaultdict(list)
for tgt, ssid, sowner, sfid, expr in rows:
    if not tgt: continue
    leaf = tgt.rsplit(".",1)[-1]
    if leaf in named.get(sfid, set()): continue
    e = str(expr or "")
    if not e or "." not in e or e.rsplit(".",1)[-1] != leaf: continue
    recv = e.rsplit(".",1)[0]
    if "(" in recv: continue
    root = re.split(r"[.\[(]", recv)[0].strip()

    fam, o = [], sowner
    while o and o in sym:
        fam.append(o); o = sym[o][2]
    hit = None
    for ow in fam:
        d = prop_at.get(ow)
        if d and root in d: hit = d[root]; break
    if hit is None: continue                     # local lane

    base = re.split(r"[<>?,]", hit)[0].strip()
    if not base or base not in members:
        continue                                  # not a project type -> not the 81
    if members[base].get(leaf, 0) != 0:
        continue                                  # the direct type DOES declare it (the 12)

    # this is the "type does not declare the member" population
    c["the 81 population (current)"] += 1
    hier = hierarchy(base)
    c["  hierarchy resolved to >=2 types" if len(hier) > 1 else "  hierarchy is base only (no supertypes indexed)"] += 1
    found = []
    for t in hier:
        n = members.get(t, {}).get(leaf, 0)
        found.extend([t] * n)
    if len(found) == 1:
        c["  DECIDABLE: supertype walk finds exactly one"] += 1
        ex["ok"].append((root, base, leaf, found[0]))
    elif len(found) == 0:
        c["  supertype walk finds NONE"] += 1
        ex["none"].append((root, base, leaf, len(hier)))
    else:
        c["  supertype walk finds SEVERAL"] += 1
        ex["many"].append((root, base, leaf, found[:4]))

print("THE 81 — supertype walk test (whole population):")
for k, v in c.most_common(): print(f"  {v:5d}  {k}")
print("\ndecidable examples:", ex["ok"][:8])
print("\nnone examples:", ex["none"][:4])
print("\nseveral examples:", ex["many"][:4])
