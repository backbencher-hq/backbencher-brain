"""THE FLOW-GAP POPULATION — bounded and receipted, no rebuild.

Counts how much of a store's unresolved `imports` population is explained by modules that could not
be parsed at all (Flow-typed `.js`, which tree-sitter-javascript rejects and for which no Flow grammar
is installed).

MATCH ON THE SPECIFIER'S LAST PATH SEGMENT, not by resolving relative paths. React imports its own
packages through aliases (`react-server/src/ReactFlightServer`), so a relative-only matcher finds 10
of 89 importing files — a projection that silently yields a smaller set, this lane's recurring bug.
"""
import sqlite3, sys, collections

db, project_id = sys.argv[1], sys.argv[2]
basenames = set(sys.argv[3:]) or {"ReactFlightClient", "ReactFizzServer",
                                  "ReactFlightServer", "ReactFizzConfigDOM"}
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True); c.row_factory = sqlite3.Row

files = {r["relative_path"]: r["id"] for r in c.execute("SELECT id, relative_path FROM brain_file")}
fid = {v: k for k, v in files.items()}

def target_of(spec):
    if not spec: return None
    tail = spec.rstrip("/").split("/")[-1]
    return tail if tail in basenames else None

imp = collections.defaultdict(set); unres = collections.Counter(); res = collections.Counter()
for r in c.execute("SELECT file_id f, import_path p, resolved_symbol_id rs FROM brain_import"):
    own = fid.get(r["f"])
    t = target_of(r["p"] or "") if own else None
    if not t: continue
    imp[t].add(own)
    (unres if r["rs"] is None else res)[t] += 1

allimp = set()
for s in imp.values(): allimp |= s
print(f"[receipt] distinct files importing an unparseable module: {len(allimp)}")
for t in sorted(basenames):
    print(f"  {t:22} importers={len(imp[t]):3d}  unresolved={unres[t]:4d}  resolved={res[t]:4d}")

tot = c.execute("SELECT COUNT(*) c FROM brain_relationship WHERE relationship_type='imports'").fetchone()["c"]
un = c.execute("SELECT COUNT(*) c FROM brain_relationship WHERE relationship_type='imports' "
               "AND target_symbol_id IS NULL").fetchone()["c"]
n = sum(unres.values())
print(f"\n[receipt] imports rows: total={tot} unresolved={un} ({100*un/tot:.1f}%)")
print(f"[receipt] attributable to the unparseable modules: {n}")
print(f"[receipt] share of unresolved imports: {100*n/un:.1f}%")
assert n <= un, "RECEIPT FAILED: attributable rows exceed the unresolved total"
