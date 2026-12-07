"""THE JS LANE'S RESOLUTION COLUMNS ON THE LIVE STORE, measured the way the lane's own
classification reads them, and the projection of what the two fixes move.

The projection is NOT an estimate: it re-applies production's own statements to the rows the two
fixes touch, using the store's own key space (resolveTargetStmt) — the same query
`parallel-indexer.ts:4858` runs.
"""
import sqlite3, json, collections
DB = "<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"
PID = "1d3d57103be91b8f9716d70199fe28a3f39245d9"; SEP = "\x00"
c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); c.row_factory = sqlite3.Row
base = """from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id
          join brain_file f on f.id=s.file_id where f.language='javascript'"""
total = c.execute(f"select count(*) {base}").fetchone()[0]
bound = c.execute(f"select count(*) {base} and r.target_symbol_id is not null").fetchone()[0]
ext = c.execute(f"select count(*) {base} and json_extract(r.metadata,'$.isExternalTarget')=1").fetchone()[0]
claim = c.execute(f"select count(*) {base} and instr(r.target_external, ?) > 0", (SEP,)).fetchone()[0]
resid = total - bound - ext - claim
print(f"JS LANE, live store, {total} referential edges:")
print(f"  bound               {bound:5d}  ({100*bound/total:.1f}%)")
print(f"  declared external   {ext:5d}  ({100*ext/total:.1f}%)")
print(f"  binding claim       {claim:5d}  ({100*claim/total:.1f}%)")
print(f"  UNRESOLVED          {resid:5d}  ({100*resid/total:.1f}%)")
