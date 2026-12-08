"""TASK 1 — `export default X` emits target `'default'` while the row CARRIES the real local name.

THE QUESTION, in two parts:
  (a) how many unresolved `exports` rows carry a `defaultExportLocalName` that some declaration
      answers?  [a measurement]
  (b) would binding it be UNREFUTABLE?  The local name must be declared in the SAME FILE, and must
      name a symbol the store already has. A local name that resolves only in ANOTHER file is the
      arbitrary-twin guess this campaign forbids.

RECEIPT: every count below is printed beside the store's own exports total.
"""
import sqlite3, sys, json, collections
db = sys.argv[1]; label = sys.argv[2] if len(sys.argv) > 2 else db
c = sqlite3.connect(f'file:{db}?mode=ro', uri=True); c.row_factory = sqlite3.Row

exports_total = c.execute("SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='exports'").fetchone()[0]
unres = c.execute("""SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='exports'
   AND target_symbol_id IS NULL AND json_extract(metadata,'$.isExternalTarget') IS NOT 1""").fetchone()[0]

# symbols declared per file, so "same file" is answerable without a join through relationship rows
by_file = collections.defaultdict(set)
by_name = collections.defaultdict(set)
for r in c.execute("SELECT s.name, s.file_id, f.relative_path FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id"):
    by_file[r["relative_path"]].add(r["name"])
    by_name[r["name"]].add(r["relative_path"])

# a row's own file, from its id (`<project>:rel:file:<path>:<target>:<type>:<line>`)
import re
ROW_FILE = re.compile(r"^[0-9a-f]+:rel:file:(.+?):[^:]*:[a-z_]+:\d+$")

stat = collections.Counter()
same_file = other_file = nowhere = 0
samples = []
for r in c.execute("""SELECT id, target_external te, metadata md FROM brain_relationship
   WHERE relationship_type='exports' AND target_symbol_id IS NULL
     AND json_extract(metadata,'$.isExternalTarget') IS NOT 1"""):
    md = json.loads(r["md"] or "{}")
    local = md.get("defaultExportLocalName") or md.get("localName")
    if not local:
        stat["no local name in metadata"] += 1
        continue
    m = ROW_FILE.match(r["id"] or "")
    own = m.group(1) if m else None
    if own and local in by_file.get(own, set()):
        same_file += 1
        if len(samples) < 5: samples.append((own, local, r["te"]))
    elif by_name.get(local):
        other_file += 1
        stat["local name declared ONLY in another file (arbitrary twin)"] += 1
    else:
        nowhere += 1
        stat["local name declared nowhere"] += 1

print(f"=== {label}")
print(f"[receipt] exports total={exports_total}  unresolved={unres}  (rows examined={unres})")
print(f"  UNREFUTABLE CANDIDATE (local name declared in the SAME file): {same_file}")
print(f"  REFUSED — other-file only (arbitrary twin):                  {other_file}")
print(f"  local name declared nowhere:                                 {nowhere}")
for k, v in stat.most_common(): print(f"  {v:5d}  {k}")
if samples:
    print("  same-file examples:")
    for own, local, te in samples: print(f"    {own}: target={te!r} local={local!r}")
