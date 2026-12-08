"""THE CONTRADICTION CLASS — rows that SAY the receiver could not be typed, yet are BOUND anyway.

A row carrying `bindReason: receiver-not-typable` (or `receiver-type-unknown`) asserts, in its own
metadata, that the analyzer could not determine the receiver's type. If such a row ALSO has
target_symbol_id set, the binding was made by the NAME MODEL — the exact "resolved by name alone"
class this campaign forbids. This measures whether that happens and on what shape.
RECEIPT: bound+typed-reason must reconcile against the store's own bound total.
"""
import sqlite3, sys, json, re, collections
c = sqlite3.connect(f'file:{sys.argv[1]}?mode=ro', uri=True); c.row_factory = sqlite3.Row
bound_total = c.execute("SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='calls' AND target_symbol_id IS NOT NULL").fetchone()[0]
TYPE_REASONS = {"receiver-type-unknown", "receiver-not-typable", "receiver-type-ambiguous"}
hit = collections.Counter(); samples = collections.defaultdict(list)
rowfile = re.compile(r"^[0-9a-f]+:rel:file:(.+?):[^:]*:[a-z_]+:\d+$")
for r in c.execute("""SELECT id, target_external te, metadata md, line_number ln FROM brain_relationship
   WHERE relationship_type='calls' AND target_symbol_id IS NOT NULL"""):
    md = json.loads(r["md"] or "{}")
    why = md.get("bindReason")
    if why not in TYPE_REASONS: continue
    hit[why] += 1
    if len(samples[why]) < 4:
        m = rowfile.match(r["id"] or "")
        samples[why].append(f"{m.group(1) if m else '?'}:{r['ln']} target={r['te']!r}")
print(f"[receipt] bound calls={bound_total}")
tot = sum(hit.values())
print(f"  BOUND despite a 'receiver could not be typed' reason: {tot}")
for k, v in hit.most_common():
    print(f"    {v:6d}  {k}")
    for s in samples[k]: print(f"            {s}")
