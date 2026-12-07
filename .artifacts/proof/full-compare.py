import sqlite3, glob, sys

def open_ro(d):
    db = glob.glob(f"{d}/projects/*/brain.db")
    if not db: sys.exit(f"no store in {d}")
    c = sqlite3.connect(f"file:{db[0]}?mode=ro", uri=True); c.execute("PRAGMA query_only=1"); return c

def q(c, s):
    try: return c.execute(s).fetchone()[0]
    except Exception: return None

def dup(c, where):
    return q(c, f"""SELECT count(*) FROM (SELECT count(*) n FROM brain_relationship r
      JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
      WHERE r.relationship_type='contains' AND r.source_symbol_id IS NOT NULL
        AND r.target_symbol_id IS NOT NULL AND {where}
      GROUP BY r.source_symbol_id,r.target_symbol_id,r.relationship_type,r.line_number HAVING n>1)""")

M = [
 ("INDEX", [
   ("relationships", "SELECT count(*) FROM brain_relationship"),
   ("files", "SELECT count(*) FROM brain_file"),
   ("symbols", "SELECT count(*) FROM brain_symbol"),
 ]),
 ("RESOLUTION", [
   ("bound", "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL"),
   ("unresolved", "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NULL"),
   ("contains dangling", "SELECT count(*) FROM brain_relationship WHERE relationship_type='contains' AND target_symbol_id IS NULL"),
   ("dup contains (json)", None),
   ("dup contains (code)", None),
 ]),
 ("ENRICHMENT", [
   ("context NOT NULL", "SELECT count(*) FROM brain_relationship WHERE context IS NOT NULL"),
   ("bindingBasis", "SELECT count(*) FROM brain_relationship WHERE metadata LIKE '%bindingBasis%'"),
   ("bindingPolicy", "SELECT count(*) FROM brain_relationship WHERE metadata LIKE '%bindingPolicy%'"),
   ("withdrawn named", "SELECT count(*) FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy') LIKE 'withdrawn-%'"),
   ("declared external", "SELECT count(*) FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy')='declared-external-import'"),
   ("isExternalTarget", "SELECT count(*) FROM brain_relationship WHERE json_extract(metadata,'$.isExternalTarget')=1"),
 ]),
 ("EMBEDDINGS", [
   ("vectors", "SELECT count(*) FROM brain_semantic_embedding"),
 ]),
 ("INTEGRITY", [
   ("CONTRADICTORY (null tgt + basis)", "SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NULL AND json_extract(metadata,'$.bindingBasis') IS NOT NULL"),
 ]),
 ("CROSS-LANG", [
   ("flagged", "SELECT count(*) FROM brain_relationship WHERE is_cross_language=1"),
 ]),
]

pairs = sys.argv[1:]
cols = [open_ro(p) for p in pairs]
names = ["v0.2.4", "HEAD-unfixed", "HEAD-fixed"][:len(cols)]
print("  " + f"{'':34}" + "".join(f"{n:>15}" for n in names))
print("  " + "-"*34 + "-"*(15*len(names)))
for dom, metrics in M:
    print(f"  [{dom}]")
    for label, sql in metrics:
        if sql is None:
            vals = [dup(c, "f.relative_path LIKE '%.json'") if "(json)" in label else dup(c, "f.relative_path NOT LIKE '%.json'") for c in cols]
        else:
            vals = [q(c, sql) for c in cols]
        cells = "".join(f"{v:>15,}" if isinstance(v,int) else f"{'n/a':>15}" for v in vals)
        print(f"    {label:32}{cells}")
