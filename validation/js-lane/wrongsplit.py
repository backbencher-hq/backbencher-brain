"""THE WRONG POPULATION, SPLIT BY PROVABILITY — the subset that matters most is the one where a
CORRECT answer existed and was not chosen. That is not a coverage gap; it is a resolvable row
resolved wrongly, and the gate's own header calls those out (collRes / tie-break picks).

  A) SAME-FILE ANSWER AVAILABLE  the name is declared in the source file itself, yet the row bound
                                 to a declaration elsewhere. Unarguable: the same-file declaration is
                                 the only candidate a lexical scope can mean.
  B) OTHER ANSWER REACHABLE      a reachable declaration exists elsewhere in the project, and the
                                 chosen one is outside the import graph.
  C) NO ANSWER AT ALL            no reachable declaration of the name; the binding is unreachable
                                 from the caller by construction.
RECEIPT: A+B+C must equal the WRONG total.
"""
import sqlite3, sys, json, collections
sys.argv = [sys.argv[0], sys.argv[1], sys.argv[2], sys.argv[3]]
exec(open('<corpus-root>/mcp/backbencher-brain/validation/js-lane/verify_resolved.py').read().split('rows = c.execute')[0])

stat = collections.Counter(); samples = collections.defaultdict(list)
for r in c.execute("""SELECT r.id, r.relationship_type t, r.target_symbol_id tsid, r.target_external te,
       r.line_number ln, r.metadata md, r.source_symbol_id ssid
   FROM brain_relationship r WHERE r.target_symbol_id IS NOT NULL"""):
    v, why = check(r)
    if v != "WRONG": continue
    tgt = sym.get(r["tsid"]); tname = tgt[0]
    src = row_source_file(r["id"], files)
    t = r["t"]
    if t == "contains":
        stat["contains: structural/decorative name not on its own line"] += 1
        continue
    same = src in decl_of.get(tname, set())
    alt = _reachable_declarations(src, tname) - {file_path.get(tgt[1])}
    if same:
        k = "A same-file declaration existed and was not chosen"
    elif alt:
        k = "B a reachable declaration existed and was not chosen"
    else:
        k = "C no reachable declaration of the name (unreachable binding)"
    stat[k] += 1
    if len(samples[k]) < 4:
        samples[k].append(f"{src}:{r['ln']} {tname!r} -> bound {file_path.get(tgt[1])}")
wrong_total = sum(v for k, v in stat.items())
print(f"[receipt] WRONG total = {wrong_total}")
for k, v in stat.most_common():
    print(f"  {v:6d}  {k}")
    for s in samples[k]: print(f"           {s}")
