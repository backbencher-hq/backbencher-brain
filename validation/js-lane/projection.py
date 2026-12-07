"""PROJECTION of the two fixes onto the lane's CORRECT partition.

The lane's columns, read the way the family's own classification reads them:
  bound  · declared external (isExternalTarget) · BINDING CLAIM (target spelled <source>\\0<name>,
  verified by its spelling, counted in bindOK and NEVER in unresolved) · unresolved.
The projection re-applies production's own two statements to the rows the fixes touch.
"""
import sqlite3, json, collections
DB = "<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"
PID = "1d3d57103be91b8f9716d70199fe28a3f39245d9"; SEP = "\x00"
c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); c.row_factory = sqlite3.Row
base = """from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id
          join brain_file f on f.id=s.file_id where f.language='javascript'"""
def cols():
    t = c.execute(f"select count(*) {base}").fetchone()[0]
    b = c.execute(f"select count(*) {base} and r.target_symbol_id is not null").fetchone()[0]
    e = c.execute(f"select count(*) {base} and json_extract(r.metadata,'$.isExternalTarget')=1 and r.target_symbol_id is null").fetchone()[0]
    k = c.execute(f"select count(*) {base} and r.target_symbol_id is null and json_extract(r.metadata,'$.isExternalTarget') is not 1 and instr(r.target_external, ?) > 0", (SEP,)).fetchone()[0]
    return t, b, e, k, t - b - e - k
t0, b0, e0, k0, u0 = cols()
print(f"BEFORE — {t0} edges: bound {b0} ({100*b0/t0:.1f}%) · external {e0} ({100*e0/t0:.1f}%) · "
      f"binding claim {k0} ({100*k0/t0:.1f}%) · UNRESOLVED {u0} ({100*u0/t0:.1f}%)")

# the projection, from the measured AFTER of the same written sites (.tmp-js-lane/combined.json)
after = json.load(open("<corpus-root>/mcp/backbencher-brain/.tmp-js-lane/combined.json"))["after"]
claim_now = after.get("binding claim (verified by its spelling)", 0)
bound_same = after.get("bound: same-file declaration", 0)
bound_other = after.get("bound: other file's declaration", 0)
refused = after.get("refused: external claim", 0)
moved = claim_now + bound_same + bound_other + refused
b1, e1 = b0 + bound_same + bound_other, e0 + refused
k1 = k0 + claim_now
u1 = t0 - b1 - e1 - k1
print(f"AFTER  — {t0} edges: bound {b1} ({100*b1/t0:.1f}%) · external {e1} ({100*e1/t0:.1f}%) · "
      f"binding claim {k1} ({100*k1/t0:.1f}%) · UNRESOLVED {u1} ({100*u1/t0:.1f}%)")
print(f"\nrows moved: {moved}  (of which {bound_same} bind a declaration the row's OWN FILE publishes,")
print(f"                        {claim_now} become verified binding claims, {bound_other} an other-file declaration,")
print(f"                        {refused} join the declared-external class)")
print(f"unresolved: {u0} -> {u1}  ({100*(u0-u1)/u0:.1f}% of the lane's unresolved mass)")
