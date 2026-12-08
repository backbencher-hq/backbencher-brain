"""SPECIFICITY TEST — the other half of falsification.

A checker that calls EVERYTHING wrong also "catches" a seeded wrong row. So: take rows the verifier
calls OK, PROVE the OK is deserved by finding the actual source text, and confirm a known-notchanged
control row still reads OK. If OK rows cannot be justified from the source, the OK verdict is noise.
"""
import sqlite3, json, os, collections
import os
DB, ROOT = os.environ["FDB"], os.environ["FROOT"]
c = sqlite3.connect(f'file:{DB}?mode=ro', uri=True); c.row_factory = sqlite3.Row
files = {r["relative_path"] for r in c.execute("SELECT relative_path FROM brain_file")}
import re, sys
sys.path.insert(0, "<corpus-root>/mcp/backbencher-brain/validation/js-lane")
exec(open("<corpus-root>/mcp/backbencher-brain/validation/js-lane/verify_resolved.py").read().split("rows = c.execute")[0].replace('DB = sys.argv[1]','DB = DB').replace('CORPUS = sys.argv[2] if len(sys.argv) > 2 else None','CORPUS = None').replace('ROOTS = [p for p in (sys.argv[3] if len(sys.argv) > 3 else None,) if p]','ROOTS = [ROOT]'))
checked = 0; justified = 0; unjust = []
for r in c.execute("""SELECT r.id, r.relationship_type t, r.target_symbol_id tsid, r.target_external te,
       r.line_number ln, r.metadata md, r.source_symbol_id ssid
   FROM brain_relationship r WHERE r.target_symbol_id IS NOT NULL LIMIT 4000"""):
    v, why = check(r)
    if v != "OK": continue
    checked += 1
    tgt = sym.get(r["tsid"])
    src = row_source_file(r["id"], files)
    lines = source_lines(src) if src else None
    if lines and r["ln"] and 0 < r["ln"] <= len(lines) and tgt and tgt[0] in lines[r["ln"]-1]:
        justified += 1
    elif checked <= 5:
        unjust.append((src, r["ln"], tgt[0] if tgt else "?", why))
print(f"OK rows sampled={checked}  justified by the actual source line={justified} ({100*justified/(checked or 1):.1f}%)")
for u in unjust: print("  UNJUSTIFIED:", u)
